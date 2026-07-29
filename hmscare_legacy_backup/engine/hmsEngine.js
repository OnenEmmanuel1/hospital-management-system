const db = require('../config/db');

/**
 * Generates a unique patient ID (e.g. PAT-12345) and ensures no collisions in DB.
 * @returns {Promise<string>}
 */
async function generatePatientUniqueId() {
  let isUnique = false;
  let uniqueId = '';
  
  while (!isUnique) {
    const randomNum = Math.floor(10000 + Math.random() * 90000); // 5 digit number
    uniqueId = `PAT-${randomNum}`;
    
    const [rows] = await db.query('SELECT id FROM patients WHERE patient_unique_id = ?', [uniqueId]);
    if (rows.length === 0) {
      isUnique = true;
    }
  }
  
  return uniqueId;
}

/**
 * Generates a unique appointment reference number (e.g. APT-123456) and ensures no collisions in DB.
 * @returns {Promise<string>}
 */
async function generateAppointmentReference() {
  let isUnique = false;
  let reference = '';
  
  while (!isUnique) {
    const randomNum = Math.floor(100000 + Math.random() * 900000); // 6 digit number
    reference = `APT-${randomNum}`;
    
    const [rows] = await db.query('SELECT id FROM appointments WHERE reference_number = ?', [reference]);
    if (rows.length === 0) {
      isUnique = true;
    }
  }
  
  return reference;
}

/**
 * Checks if a doctor has a scheduling conflict for a proposed appointment time.
 * Enforces a 30-minute buffer window for appointments.
 * @param {number} doctorId - ID of the doctor
 * @param {string|Date} scheduledAt - Proposed appointment date and time
 * @param {number|null} appointmentIdToExclude - Optional appointment ID to exclude
 * @returns {Promise<boolean>} - True if a conflict exists, false otherwise
 */
async function checkSchedulingConflict(doctorId, scheduledAt, appointmentIdToExclude = null) {
  const proposedTime = new Date(scheduledAt);
  
  let query = `
    SELECT id 
    FROM appointments 
    WHERE doctor_id = ? 
      AND status NOT IN ('Cancelled')
      AND ABS(TIMESTAMPDIFF(MINUTE, scheduled_at, ?)) < 30
  `;
  const params = [doctorId, proposedTime];

  if (appointmentIdToExclude) {
    query += ` AND id != ?`;
    params.push(appointmentIdToExclude);
  }

  const [rows] = await db.query(query, params);
  return rows.length > 0;
}

/**
 * Suggests alternative available slots for a doctor if the requested slot is taken.
 * Proposes the next 3 available 30-minute intervals around the requested time.
 * @param {number} doctorId - ID of the doctor
 * @param {string|Date} scheduledAt - Requested date and time
 * @returns {Promise<Array<string>>} - Array of formatted alternative DATETIME strings
 */
async function suggestAlternativeSlots(doctorId, scheduledAt) {
  const baseTime = new Date(scheduledAt);
  const suggestions = [];
  
  // Try intervals of 30, 60, 90, 120, -30, -60, -90 minutes
  const offsets = [30, -30, 60, -60, 90, -90, 120, -120, 150, -150];
  
  for (const offset of offsets) {
    const candidateTime = new Date(baseTime.getTime() + offset * 60 * 1000);
    
    // Only suggest active hours (e.g. 8:00 to 18:00) and future times
    const hours = candidateTime.getHours();
    if (hours < 8 || hours >= 18 || candidateTime.getTime() <= Date.now()) {
      continue;
    }
    
    // Format candidateTime to YYYY-MM-DD HH:MM:00 for MySQL
    const year = candidateTime.getFullYear();
    const month = String(candidateTime.getMonth() + 1).padStart(2, '0');
    const day = String(candidateTime.getDate()).padStart(2, '0');
    const hh = String(candidateTime.getHours()).padStart(2, '0');
    const mm = String(candidateTime.getMinutes()).padStart(2, '0');
    const formattedCandidate = `${year}-${month}-${day} ${hh}:${mm}:00`;
    
    const isConflict = await checkSchedulingConflict(doctorId, formattedCandidate);
    if (!isConflict) {
      suggestions.push(formattedCandidate);
      if (suggestions.length >= 3) {
        break;
      }
    }
  }
  
  return suggestions;
}

/**
 * Checks if a patient record already exists with matching name and DOB, OR contact info.
 * If duplicate exists, returns the full existing patient object to load instead.
 * @param {string} name - Patient name
 * @param {string} dob - Date of birth YYYY-MM-DD
 * @param {string} contactInfo - Email/Phone
 * @returns {Promise<object|null>} - Existing patient object or null
 */
async function checkDuplicatePatient(name, dob, contactInfo) {
  // Query to find match by (Name AND DOB) OR (contact_info)
  const query = `
    SELECT * 
    FROM patients 
    WHERE (LOWER(TRIM(name)) = LOWER(TRIM(?)) AND dob = ?)
       OR LOWER(TRIM(contact_info)) = LOWER(TRIM(?))
    LIMIT 1
  `;
  
  const [rows] = await db.query(query, [name, dob, contactInfo]);
  if (rows.length > 0) {
    return rows[0];
  }
  return null;
}

/**
 * Calculates the total cost for billing based on itemized services.
 * @param {Array<{description: string, cost: number}>} services - List of itemized services
 * @returns {{total: number, items: Array<{description: string, cost: number}>}}
 */
function calculateBilling(services) {
  if (!Array.isArray(services)) {
    throw new Error('Services list must be an array');
  }
  
  const items = services.map(srv => ({
    description: srv.description || 'General Service',
    cost: parseFloat(srv.cost) || 0
  }));

  const total = items.reduce((sum, item) => sum + item.cost, 0);
  return {
    total: parseFloat(total.toFixed(2)),
    items
  };
}

/**
 * Calculates a patient's daily queue rank for a given doctor session.
 * @param {number} doctorId
 * @param {string|Date} scheduledAt
 * @returns {Promise<number>}
 */
async function getQueuePosition(doctorId, scheduledAt) {
  const appointmentDate = new Date(scheduledAt);
  const year = appointmentDate.getFullYear();
  const month = String(appointmentDate.getMonth() + 1).padStart(2, '0');
  const day = String(appointmentDate.getDate()).padStart(2, '0');
  const dateString = `${year}-${month}-${day}`;

  const query = `
    SELECT id, scheduled_at 
    FROM appointments 
    WHERE doctor_id = ? 
      AND status NOT IN ('Cancelled')
      AND DATE(scheduled_at) = ?
    ORDER BY scheduled_at ASC, id ASC
  `;

  const [rows] = await db.query(query, [doctorId, dateString]);
  
  let position = 1;
  const targetTime = appointmentDate.getTime();

  for (let i = 0; i < rows.length; i++) {
    const rowTime = new Date(rows[i].scheduled_at).getTime();
    if (rowTime < targetTime) {
      position++;
    }
  }

  return position;
}

module.exports = {
  generatePatientUniqueId,
  generateAppointmentReference,
  checkSchedulingConflict,
  suggestAlternativeSlots,
  checkDuplicatePatient,
  calculateBilling,
  getQueuePosition
};
