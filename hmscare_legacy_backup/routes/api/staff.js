const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const db = require('../../config/db');
const { requireLogin, requireRoles } = require('../../middleware/auth');
const { logActivity } = require('../../middleware/audit');

// Apply Admin restriction to all staff management routes
router.use(requireLogin);
router.use(requireRoles('admin'));

// GET /api/staff - Get list of staff accounts (excluding patients)
router.get('/', async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT id, name, email, role, is_active, created_at FROM users WHERE role != 'patient' ORDER BY id DESC"
    );
    res.json(rows);
  } catch (error) {
    console.error('Error fetching staff list:', error);
    res.status(500).json({ error: 'Failed to retrieve staff list.' });
  }
});

// POST /api/staff - Create new staff account
router.post('/', async (req, res) => {
  const { name, email, password, role } = req.body;

  if (!name || !email || !password || !role) {
    return res.status(400).json({ error: 'Name, email, password, and role are required.' });
  }

  const validRoles = ['admin', 'doctor_nurse', 'pharmacist'];
  const normalizedRole = role.toLowerCase();
  
  if (!validRoles.includes(normalizedRole)) {
    return res.status(400).json({ error: 'Invalid role specified. Must be admin, doctor_nurse, or pharmacist.' });
  }

  try {
    // Check if email already exists
    const [existing] = await db.query('SELECT id FROM users WHERE email = ?', [email.trim()]);
    if (existing.length > 0) {
      return res.status(400).json({ error: 'Email address is already in use.' });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);

    // Insert staff
    const [result] = await db.query(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [name.trim(), email.trim().toLowerCase(), passwordHash, normalizedRole]
    );

    const newStaffId = result.insertId;

    // Log administrative action
    await logActivity(req.session.user.id, `Created Staff Account: ${email}`, 'users', newStaffId);

    res.status(201).json({
      message: 'Staff account created successfully',
      staffId: newStaffId
    });
  } catch (error) {
    console.error('Error creating staff account:', error);
    res.status(500).json({ error: 'Failed to create staff account.' });
  }
});

// PUT /api/staff/:id/status - Toggle staff active status
router.put('/:id/status', async (req, res) => {
  const staffId = parseInt(req.params.id);
  const { is_active } = req.body; // should be boolean or 0/1

  if (is_active === undefined) {
    return res.status(400).json({ error: 'is_active status is required.' });
  }

  const activeVal = is_active ? 1 : 0;

  // Prevent admin from deactivating their own account
  if (staffId === req.session.user.id) {
    return res.status(400).json({ error: 'You cannot deactivate your own account.' });
  }

  try {
    // Check if staff exists
    const [rows] = await db.query('SELECT name, role FROM users WHERE id = ?', [staffId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Staff account not found.' });
    }

    // Update status
    await db.query('UPDATE users SET is_active = ? WHERE id = ?', [activeVal, staffId]);

    const statusText = activeVal ? 'Activated' : 'Deactivated';
    await logActivity(
      req.session.user.id,
      `${statusText} Staff Account for user ${rows[0].name} (${rows[0].role})`,
      'users',
      staffId
    );

    res.json({ message: `Staff account successfully ${statusText.toLowerCase()}.` });
  } catch (error) {
    console.error('Error toggling staff status:', error);
    res.status(500).json({ error: 'Failed to update staff account status.' });
  }
});

module.exports = router;
