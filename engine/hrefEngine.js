'use strict';
/**
 * engine/hrefEngine.js
 * ─────────────────────────────────────────────────────────────────
 *  ReferTrack — Business Logic Engine
 *  All reference lifecycle operations, status transitions, audit
 *  logging, and notification triggering live here.
 *  Route handlers must NEVER duplicate this logic — call these
 *  functions instead.
 * ─────────────────────────────────────────────────────────────────
 */

const db = require('../config/db');

// ══════════════════════════════════════════════════════════════════
//  IDENTIFIER GENERATORS
// ══════════════════════════════════════════════════════════════════

/**
 * Generate a unique patient unique ID (PAT-XXXXX).
 * Retries on collision — safe for concurrent requests.
 * @returns {Promise<string>}
 */
async function generatePatientUniqueId() {
  let isUnique = false;
  let uniqueId = '';
  while (!isUnique) {
    const n = Math.floor(10000 + Math.random() * 90000);
    uniqueId = `PAT-${n}`;
    const [rows] = await db.query(
      'SELECT id FROM patients WHERE patient_unique_id = ?',
      [uniqueId]
    );
    if (rows.length === 0) isUnique = true;
  }
  return uniqueId;
}

/**
 * Generate a unique reference number (REF-XXXXXX).
 * @returns {Promise<string>}
 */
async function generateReferenceNumber() {
  let isUnique = false;
  let refNum = '';
  while (!isUnique) {
    const n = Math.floor(100000 + Math.random() * 900000);
    refNum = `REF-${n}`;
    const [rows] = await db.query(
      'SELECT id FROM references_table WHERE reference_number = ?',
      [refNum]
    );
    if (rows.length === 0) isUnique = true;
  }
  return refNum;
}

// ══════════════════════════════════════════════════════════════════
//  REFERENCE LIFECYCLE
// ══════════════════════════════════════════════════════════════════

/**
 * Create a new reference record.
 * Side-effects (within a single transaction):
 *   1. INSERT into references_table  (status = 'Pending')
 *   2. INSERT into reference_status_log  (initial audit entry)
 *   3. Trigger in-app notification to all specialists in the
 *      destination department
 *
 * @param {object} data
 * @param {number} data.patient_id
 * @param {number} data.created_by_user_id
 * @param {number} data.source_department_id
 * @param {number} data.destination_department_id
 * @param {string} data.reason
 * @param {string} [data.notes]
 * @param {string} [data.priority='Routine']
 * @returns {Promise<{referenceId: number, referenceNumber: string}>}
 */
async function createReference(data) {
  const {
    patient_id,
    created_by_user_id,
    source_department_id,
    destination_department_id,
    reason,
    notes = null,
    priority = 'Routine'
  } = data;

  const referenceNumber = await generateReferenceNumber();
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    // 1. Insert reference record
    const [refResult] = await conn.query(
      `INSERT INTO references_table
         (reference_number, patient_id, created_by_user_id,
          source_department_id, destination_department_id,
          reason, notes, current_status, priority)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`,
      [referenceNumber, patient_id, created_by_user_id,
       source_department_id, destination_department_id,
       reason, notes, priority]
    );
    const referenceId = refResult.insertId;

    // 2. Append initial status log
    await conn.query(
      `INSERT INTO reference_status_log
         (reference_id, status, changed_by_user_id, notes)
       VALUES (?, 'Pending', ?, ?)`,
      [referenceId, created_by_user_id, 'Reference created and submitted.']
    );

    // 3. Notify specialists in destination department + admin users
    const [destDept] = await conn.query(
      'SELECT name FROM departments WHERE id = ?',
      [destination_department_id]
    );
    const [patientRow] = await conn.query(
      'SELECT name FROM patients WHERE id = ?',
      [patient_id]
    );
    const deptName   = destDept[0]?.name  || 'Unknown Department';
    const patName    = patientRow[0]?.name || 'Unknown Patient';
    const priorityLabel = priority;

    const message = `New referral ${referenceNumber} assigned to ${deptName} — Patient: ${patName}. Priority: ${priorityLabel}.`;

    const [recipients] = await conn.query(
      `SELECT id FROM users
       WHERE (department_id = ? AND role = 'specialist' AND is_active = 1)
          OR (role = 'admin' AND is_active = 1)`,
      [destination_department_id]
    );

    for (const recipient of recipients) {
      await conn.query(
        `INSERT INTO notifications (user_id, reference_id, message)
         VALUES (?, ?, ?)`,
        [recipient.id, referenceId, message]
      );
    }

    await conn.commit();
    return { referenceId, referenceNumber };

  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Update a reference's current_status.
 * RULE: Never overwrite history — always APPEND a new row to
 *       reference_status_log.
 * Also notifies the creating doctor of the status change.
 *
 * @param {number} referenceId
 * @param {string} newStatus  — 'Pending'|'InProgress'|'Resolved'|'Rejected'
 * @param {number} changedByUserId
 * @param {string} [notes]
 * @returns {Promise<void>}
 */
async function updateReferenceStatus(referenceId, newStatus, changedByUserId, notes = null) {
  const allowed = ['Pending', 'InProgress', 'Resolved', 'Rejected'];
  if (!allowed.includes(newStatus)) {
    throw new Error(`Invalid status: ${newStatus}`);
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // Fetch current reference for validation + notification data
    const [refRows] = await conn.query(
      `SELECT rt.*, p.name as patient_name,
              u.name as creator_name, u.id as creator_id,
              dd.name as dest_dept_name
       FROM references_table rt
       JOIN patients p   ON rt.patient_id = p.id
       JOIN users u      ON rt.created_by_user_id = u.id
       JOIN departments dd ON rt.destination_department_id = dd.id
       WHERE rt.id = ?`,
      [referenceId]
    );
    if (refRows.length === 0) throw new Error('Reference not found.');
    const ref = refRows[0];

    // 1. Update current_status on the reference record
    await conn.query(
      'UPDATE references_table SET current_status = ? WHERE id = ?',
      [newStatus, referenceId]
    );

    // 2. Append new status log entry (NEVER overwrite)
    await conn.query(
      `INSERT INTO reference_status_log
         (reference_id, status, changed_by_user_id, notes)
       VALUES (?, ?, ?, ?)`,
      [referenceId, newStatus, changedByUserId, notes]
    );

    // 3. Notify the original doctor about the status change
    const notifMsg = `Referral ${ref.reference_number} for ${ref.patient_name} has been marked ${newStatus} by ${ref.dest_dept_name}.`;
    if (ref.creator_id !== changedByUserId) {
      await conn.query(
        `INSERT INTO notifications (user_id, reference_id, message)
         VALUES (?, ?, ?)`,
        [ref.creator_id, referenceId, notifMsg]
      );
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// ══════════════════════════════════════════════════════════════════
//  QUERY HELPERS
// ══════════════════════════════════════════════════════════════════

/**
 * Fetch the full, ordered status history for a reference.
 * @param {number} referenceId
 * @returns {Promise<Array>}
 */
async function getStatusHistory(referenceId) {
  const [rows] = await db.query(
    `SELECT rsl.*, u.name as changed_by_name, u.role as changed_by_role
     FROM reference_status_log rsl
     JOIN users u ON rsl.changed_by_user_id = u.id
     WHERE rsl.reference_id = ?
     ORDER BY rsl.changed_at ASC`,
    [referenceId]
  );
  return rows;
}

/**
 * Fetch documents for a reference (does NOT enforce ACL — use canAccessDocument first).
 * @param {number} referenceId
 * @returns {Promise<Array>}
 */
async function getDocumentsForReference(referenceId) {
  const [rows] = await db.query(
    `SELECT d.*, u.name as uploader_name
     FROM documents d
     JOIN users u ON d.uploaded_by_user_id = u.id
     WHERE d.reference_id = ?
     ORDER BY d.uploaded_at DESC`,
    [referenceId]
  );
  return rows;
}

/**
 * Document access control check.
 * Allowed: creating doctor, specialist in dest dept, admin.
 * @param {number} documentId
 * @param {number} userId
 * @param {string} userRole
 * @param {number} [userDeptId]
 * @returns {Promise<boolean>}
 */
async function canAccessDocument(documentId, userId, userRole, userDeptId = null) {
  if (userRole === 'admin') return true;

  const [rows] = await db.query(
    `SELECT rt.created_by_user_id, rt.destination_department_id
     FROM documents d
     JOIN references_table rt ON d.reference_id = rt.id
     WHERE d.id = ?`,
    [documentId]
  );
  if (rows.length === 0) return false;

  const ref = rows[0];
  if (userRole === 'doctor'     && ref.created_by_user_id === userId)    return true;
  if (userRole === 'specialist' && ref.destination_department_id === userDeptId) return true;
  return false;
}

// ══════════════════════════════════════════════════════════════════
//  NOTIFICATIONS
// ══════════════════════════════════════════════════════════════════

/**
 * Trigger a custom in-app notification to a specific user.
 * @param {number} userId
 * @param {string} message
 * @param {number|null} referenceId
 * @returns {Promise<void>}
 */
async function triggerNotification(userId, message, referenceId = null) {
  await db.query(
    `INSERT INTO notifications (user_id, reference_id, message)
     VALUES (?, ?, ?)`,
    [userId, referenceId, message]
  );
}

/**
 * Get unread notification count for a user.
 * @param {number} userId
 * @returns {Promise<number>}
 */
async function getUnreadNotificationCount(userId) {
  const [rows] = await db.query(
    'SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0',
    [userId]
  );
  return rows[0]?.cnt || 0;
}

// ══════════════════════════════════════════════════════════════════
//  SESSION AUDIT
// ══════════════════════════════════════════════════════════════════

/**
 * Log a login/logout event to session_audit_log.
 * @param {number|null} userId   — null for failed logins with unknown email
 * @param {string}      email
 * @param {'success'|'failed'} outcome
 * @param {string}      [ip]
 * @param {string}      [userAgent]
 * @returns {Promise<void>}
 */
async function logSessionEvent(userId, email, outcome, ip = null, userAgent = null) {
  await db.query(
    `INSERT INTO session_audit_log (user_id, email, outcome, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?)`,
    [userId || null, email, outcome, ip, userAgent]
  );
}

// ══════════════════════════════════════════════════════════════════
//  REPORTING HELPERS
// ══════════════════════════════════════════════════════════════════

/**
 * Compute turnaround time from Pending creation to Resolved timestamp.
 * @param {Date|string} createdAt
 * @param {Date|string} resolvedAt
 * @returns {string}  Human-readable string e.g. "2 days 4 hours"
 */
function computeTurnaroundTime(createdAt, resolvedAt) {
  const start = new Date(createdAt);
  const end   = new Date(resolvedAt);
  let diff = Math.max(0, end.getTime() - start.getTime()); // ms

  const days    = Math.floor(diff / (1000 * 60 * 60 * 24));
  diff -= days * (1000 * 60 * 60 * 24);
  const hours   = Math.floor(diff / (1000 * 60 * 60));
  diff -= hours * (1000 * 60 * 60);
  const minutes = Math.floor(diff / (1000 * 60));

  const parts = [];
  if (days)    parts.push(`${days}d`);
  if (hours)   parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  return parts.length > 0 ? parts.join(' ') : '< 1m';
}

/**
 * Check if a patient lookup query finds an existing record.
 * @param {string} query — name or patient_unique_id fragment
 * @returns {Promise<Array>}
 */
async function searchPatients(query) {
  const like = `%${query}%`;
  const [rows] = await db.query(
    `SELECT id, patient_unique_id, name, dob, gender, contact_info
     FROM patients
     WHERE name LIKE ? OR patient_unique_id LIKE ? OR contact_info LIKE ?
     ORDER BY name ASC
     LIMIT 20`,
    [like, like, like]
  );
  return rows;
}

// ══════════════════════════════════════════════════════════════════
//  EXPORTS
// ══════════════════════════════════════════════════════════════════
module.exports = {
  generatePatientUniqueId,
  generateReferenceNumber,
  createReference,
  updateReferenceStatus,
  getStatusHistory,
  getDocumentsForReference,
  canAccessDocument,
  triggerNotification,
  getUnreadNotificationCount,
  logSessionEvent,
  computeTurnaroundTime,
  searchPatients
};
