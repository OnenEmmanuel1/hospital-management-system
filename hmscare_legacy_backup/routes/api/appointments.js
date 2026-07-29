const express = require('express');
const router = express.Router();
const db = require('../../config/db');
const { requireLogin, requireRoles } = require('../../middleware/auth');
const { checkSchedulingConflict, suggestAlternativeSlots, generateAppointmentReference, getQueuePosition } = require('../../engine/hmsEngine');
const { logActivity } = require('../../middleware/audit');

router.use(requireLogin);

// GET /api/appointments - Get all appointments (with patient/doctor info)
router.get('/', async (req, res) => {
  const user = req.session.user;

  try {
    let query = `
      SELECT a.*, p.name as patient_name, p.patient_unique_id, u.name as doctor_name
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id
      JOIN users u ON a.doctor_id = u.id
    `;
    const params = [];

    if (user.role === 'patient') {
      query += ' WHERE a.patient_id = ?';
      params.push(user.patient_id);
    } else if (user.role === 'doctor_nurse') {
      query += ' WHERE a.doctor_id = ?';
      params.push(user.id);
    }

    query += ' ORDER BY a.scheduled_at DESC';

    const [rows] = await db.query(query, params);
    
    const appointmentsWithQueue = [];
    for (const app of rows) {
      let queuePos = 0;
      if (app.status !== 'Cancelled') {
        queuePos = await getQueuePosition(app.doctor_id, app.scheduled_at);
      }
      appointmentsWithQueue.push({
        ...app,
        queue_position: queuePos
      });
    }

    res.json(appointmentsWithQueue);
  } catch (error) {
    console.error('Error fetching appointments:', error);
    res.status(500).json({ error: 'Failed to retrieve appointments.' });
  }
});

// POST /api/appointments - Book an appointment
router.post('/', async (req, res) => {
  const user = req.session.user;
  let { patient_id, doctor_id, scheduled_at } = req.body;

  if (user.role === 'patient') {
    patient_id = user.patient_id;
  }

  if (!patient_id || !doctor_id || !scheduled_at) {
    return res.status(400).json({ error: 'Patient ID, Doctor ID, and scheduled date/time are required.' });
  }

  try {
    // 1. Verify patient is registered
    const [patientRows] = await db.query('SELECT id, name FROM patients WHERE id = ? OR patient_unique_id = ?', [patient_id, patient_id]);
    if (patientRows.length === 0) {
      return res.status(400).json({ error: 'Patient is not registered. Please register the patient first.', unregistered: true });
    }
    const verifiedPatientId = patientRows[0].id;
    const patientName = patientRows[0].name;

    // Verify doctor is a valid doctor_nurse
    const [doctorRows] = await db.query("SELECT id, name FROM users WHERE id = ? AND role = 'doctor_nurse'", [doctor_id]);
    if (doctorRows.length === 0) {
      return res.status(400).json({ error: 'Selected doctor is invalid or not active.' });
    }
    const doctorName = doctorRows[0].name;

    // 2. Conflict checks
    const isConflict = await checkSchedulingConflict(doctor_id, scheduled_at);
    if (isConflict) {
      const suggestions = await suggestAlternativeSlots(doctor_id, scheduled_at);
      return res.status(409).json({
        error: 'Scheduling Conflict: The selected doctor already has an appointment within a 30-minute window of this time slot.',
        suggestions
      });
    }

    // 3. Generate reference number
    const referenceNumber = await generateAppointmentReference();

    // Patients book with "Pending" status, Staff/Admins book with "Confirmed"
    const initialStatus = (user.role === 'patient') ? 'Pending' : 'Confirmed';

    // 4. Insert appointment
    const [result] = await db.query(
      'INSERT INTO appointments (patient_id, doctor_id, scheduled_at, status, reference_number) VALUES (?, ?, ?, ?, ?)',
      [verifiedPatientId, doctor_id, scheduled_at, initialStatus, referenceNumber]
    );
    const newAppointmentId = result.insertId;

    // 5. Calculate position in doctor queue
    const queuePosition = await getQueuePosition(doctor_id, scheduled_at);

    // 6. Send in-app notifications
    // Notify doctor
    await db.query(
      'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
      [doctor_id, `New appointment ${referenceNumber} scheduled with patient ${patientName} on ${new Date(scheduled_at).toLocaleString()}. Queue position: #${queuePosition}`]
    );
    
    // Notify patient (if user login exists)
    const [patientUserRows] = await db.query('SELECT id FROM users WHERE patient_id = ?', [verifiedPatientId]);
    if (patientUserRows.length > 0) {
      const patientUserId = patientUserRows[0].id;
      await db.query(
        'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
        [patientUserId, `Your appointment ${referenceNumber} with Dr. ${doctorName} has been booked for ${new Date(scheduled_at).toLocaleString()}. Status: ${initialStatus}`]
      );
    }

    // 7. Log booking activity
    await logActivity(user.id, `Booked Appointment (ID: ${newAppointmentId}) for Patient ID ${verifiedPatientId}`, 'appointments', newAppointmentId);

    res.status(201).json({
      message: 'Appointment scheduled successfully.',
      appointmentId: newAppointmentId,
      reference_number: referenceNumber,
      status: initialStatus,
      queue_position: queuePosition
    });
  } catch (error) {
    console.error('Error booking appointment:', error);
    res.status(500).json({ error: 'Failed to book appointment.' });
  }
});

// PUT /api/appointments/:id - Reschedule or update status (Confirm, Cancel, Complete)
router.put('/:id', async (req, res) => {
  const appointmentId = parseInt(req.params.id);
  const user = req.session.user;
  const { scheduled_at, status, doctor_id } = req.body;

  try {
    const [rows] = await db.query('SELECT * FROM appointments WHERE id = ?', [appointmentId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Appointment not found.' });
    }

    const app = rows[0];

    // Enforce ACL: Patient can only modify their own appointment
    if (user.role === 'patient' && app.patient_id !== user.patient_id) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    if (app.status === 'Completed' || app.status === 'Cancelled') {
      return res.status(400).json({ error: 'Terminal state error: Completed or Cancelled appointments cannot be updated.' });
    }

    // Role-based status transition checks
    if (status) {
      if (user.role === 'patient' && status !== 'Cancelled') {
        return res.status(403).json({ error: 'Permissions error: Patients can only transition appointments to Cancelled status.' });
      }
      
      if (status === 'Completed') {
        if (user.role !== 'doctor_nurse' && user.role !== 'admin') {
          return res.status(403).json({ error: 'Permissions error: Only clinical staff can set appointments to Completed.' });
        }
        if (app.status === 'Pending') {
          return res.status(400).json({ error: 'Workflow error: Cannot jump directly from Pending to Completed without being Confirmed.' });
        }
      }
    }

    let targetDoctorId = doctor_id || app.doctor_id;
    let targetScheduledAt = scheduled_at || app.scheduled_at;
    let targetStatus = status || app.status;

    // If changing time or doctor, do conflict check
    if (scheduled_at || doctor_id) {
      const isConflict = await checkSchedulingConflict(targetDoctorId, targetScheduledAt, appointmentId);
      if (isConflict) {
        const suggestions = await suggestAlternativeSlots(targetDoctorId, targetScheduledAt);
        return res.status(409).json({
          error: 'Scheduling Conflict: The doctor is already booked within a 30-minute window of the new time slot.',
          suggestions
        });
      }
    }

    await db.query(
      'UPDATE appointments SET doctor_id = ?, scheduled_at = ?, status = ? WHERE id = ?',
      [targetDoctorId, targetScheduledAt, targetStatus, appointmentId]
    );

    const queuePosition = (targetStatus !== 'Cancelled') ? await getQueuePosition(targetDoctorId, targetScheduledAt) : 0;

    await logActivity(
      user.id,
      `Updated Appointment ${appointmentId} to status: ${targetStatus}`,
      'appointments',
      appointmentId
    );

    res.json({
      message: 'Appointment updated successfully.',
      status: targetStatus,
      queue_position: queuePosition
    });
  } catch (error) {
    console.error('Error updating appointment:', error);
    res.status(500).json({ error: 'Failed to update appointment.' });
  }
});

module.exports = router;
