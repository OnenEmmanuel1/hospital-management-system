const db = require('../config/db');

/**
 * Logs an administrative or clinical activity to the audit_logs table.
 * @param {number} userId - ID of the user performing the action
 * @param {string} action - Description of the action (e.g. 'Register Patient', 'View Records')
 * @param {string|null} targetType - The table/module affected (e.g. 'patients', 'billing')
 * @param {number|null} targetId - The ID of the specific target row
 */
async function logActivity(userId, action, targetType = null, targetId = null) {
  try {
    const query = `
      INSERT INTO audit_logs (user_id, action, target_type, target_id)
      VALUES (?, ?, ?, ?)
    `;
    await db.query(query, [userId, action, targetType, targetId]);
  } catch (error) {
    console.error('Failed to write audit log:', error.message);
  }
}

module.exports = {
  logActivity
};
