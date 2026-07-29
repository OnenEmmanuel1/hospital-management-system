const express = require('express');
const router = express.Router();
const db = require('../../config/db');
const { requireLogin, requireRoles } = require('../../middleware/auth');
const { logActivity } = require('../../middleware/audit');

router.use(requireLogin);

// POST /api/records - Create medical record (Doctor/Nurse only)
router.post('/', requireRoles('doctor_nurse'), async (req, res) => {
  const { patient_id, appointment_id, diagnosis, prescription, notes } = req.body;
  const doctorId = req.session.user.id;

  if (!patient_id || !diagnosis || !prescription) {
    return res.status(400).json({ error: 'Patient ID, diagnosis, and prescription are required.' });
  }

  try {
    // Verify patient exists
    const [patientRows] = await db.query('SELECT name FROM patients WHERE id = ?', [patient_id]);
    if (patientRows.length === 0) {
      return res.status(404).json({ error: 'Patient not found.' });
    }

    // Insert record (dispense_status defaults to 'pending')
    const [result] = await db.query(
      'INSERT INTO medical_records (patient_id, doctor_id, appointment_id, diagnosis, prescription, notes, dispense_status) VALUES (?, ?, ?, ?, ?, ?, "pending")',
      [patient_id, doctorId, appointment_id || null, diagnosis, prescription, notes || null]
    );
    const newRecordId = result.insertId;

    // Log the medical record addition
    await logActivity(
      doctorId, 
      `Wrote Medical Record (ID: ${newRecordId}) for Patient ${patientRows[0].name}`, 
      'medical_records', 
      newRecordId
    );

    // If tied to an appointment, automatically set that appointment status to "Completed"
    if (appointment_id) {
      await db.query('UPDATE appointments SET status = "Completed" WHERE id = ?', [appointment_id]);
      await logActivity(doctorId, `Completed Appointment ${appointment_id} via medical record entry`, 'appointments', appointment_id);
    }

    res.status(201).json({
      message: 'Medical record recorded successfully.',
      recordId: newRecordId
    });
  } catch (error) {
    console.error('Error creating medical record:', error);
    res.status(500).json({ error: 'Failed to record medical record.' });
  }
});

// GET /api/records/prescriptions - List electronic prescriptions (Pharmacist, Doctor, Admin)
router.get('/prescriptions', requireRoles('pharmacist', 'doctor_nurse', 'admin'), async (req, res) => {
  const status = req.query.status || 'pending'; // 'pending' or 'fulfilled' or 'all'
  
  try {
    let query = `
      SELECT mr.id, mr.diagnosis, mr.prescription, mr.notes, mr.dispense_status, mr.dispensed_at, mr.created_at,
             p.name as patient_name, p.patient_unique_id, p.dob as patient_dob,
             d.name as doctor_name
      FROM medical_records mr
      JOIN patients p ON mr.patient_id = p.id
      JOIN users d ON mr.doctor_id = d.id
    `;
    const params = [];

    if (status !== 'all') {
      query += ' WHERE mr.dispense_status = ?';
      params.push(status);
    }

    query += ' ORDER BY mr.created_at DESC';
    const [rows] = await db.query(query, params);
    res.json(rows);
  } catch (error) {
    console.error('Error fetching prescriptions:', error);
    res.status(500).json({ error: 'Failed to retrieve electronic prescriptions.' });
  }
});

// PUT /api/records/prescriptions/:id/dispense - Mark prescription as fulfilled (Pharmacist only)
router.put('/prescriptions/:id/dispense', requireRoles('pharmacist'), async (req, res) => {
  const recordId = parseInt(req.params.id);
  const pharmacistId = req.session.user.id;

  try {
    const [rows] = await db.query(
      'SELECT mr.*, p.name as patient_name FROM medical_records mr JOIN patients p ON mr.patient_id = p.id WHERE mr.id = ?',
      [recordId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Prescription record not found.' });
    }

    const record = rows[0];
    if (record.dispense_status === 'fulfilled') {
      return res.status(400).json({ error: 'Prescription has already been dispensed.' });
    }

    await db.query(
      'UPDATE medical_records SET dispense_status = "fulfilled", dispensed_at = NOW() WHERE id = ?',
      [recordId]
    );

    await logActivity(
      pharmacistId,
      `Dispensed medication for Patient ${record.patient_name} (Record ID: ${recordId})`,
      'medical_records',
      recordId
    );

    res.json({
      message: 'Prescription marked as dispensed successfully.',
      dispense_status: 'fulfilled',
      dispensed_at: new Date()
    });
  } catch (error) {
    console.error('Error dispensing prescription:', error);
    res.status(500).json({ error: 'Failed to update prescription status.' });
  }
});

// PUT /api/records/:id - Update existing medical record (Doctor only)
router.put('/:id', requireRoles('doctor_nurse'), async (req, res) => {
  const recordId = parseInt(req.params.id);
  const { diagnosis, prescription, notes } = req.body;
  const doctorId = req.session.user.id;

  if (!diagnosis || !prescription) {
    return res.status(400).json({ error: 'Diagnosis and prescription are required.' });
  }

  try {
    const [rows] = await db.query(
      'SELECT mr.*, p.name as patient_name FROM medical_records mr JOIN patients p ON mr.patient_id = p.id WHERE mr.id = ?',
      [recordId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Medical record not found.' });
    }

    const record = rows[0];
    if (record.doctor_id !== doctorId) {
      return res.status(403).json({ error: 'Access denied. You can only edit medical records you created.' });
    }

    await db.query(
      'UPDATE medical_records SET diagnosis = ?, prescription = ?, notes = ? WHERE id = ?',
      [diagnosis, prescription, notes || null, recordId]
    );

    await logActivity(
      doctorId,
      `Updated Medical Record (ID: ${recordId}) for Patient ${record.patient_name}`,
      'medical_records',
      recordId
    );

    res.json({ message: 'Medical record updated successfully.' });
  } catch (error) {
    console.error('Error updating medical record:', error);
    res.status(500).json({ error: 'Failed to update medical record.' });
  }
});

module.exports = router;
