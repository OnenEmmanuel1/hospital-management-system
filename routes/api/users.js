'use strict';
/**
 * routes/api/users.js
 * Admin-only user management API.
 *
 * GET    /api/users          — list all staff
 * POST   /api/users          — create user
 * PATCH  /api/users/:id      — update user (name/dept/is_active)
 * DELETE /api/users/:id      — deactivate (soft-delete)
 */

const express = require('express');
const router  = express.Router();
const bcrypt  = require('bcrypt');
const db      = require('../../config/db');
const { requireLogin, requireRoles } = require('../../middleware/auth');

// All user management requires admin role
router.use(requireLogin, requireRoles('admin'));

// ── GET /api/users ─────────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT u.id, u.name, u.email, u.role, u.department_id,
              u.is_active, u.created_at, d.name as department_name
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       ORDER BY u.role, u.name ASC`
    );
    return res.status(200).json({ users: rows });
  } catch (err) {
    console.error('User list error:', err);
    return res.status(500).json({ error: 'Failed to fetch users.' });
  }
});

// ── POST /api/users ────────────────────────────────────────────────
router.post('/', async (req, res) => {
  const { name, email, password, role, department_id } = req.body;

  const validRoles = ['admin', 'doctor', 'receptionist', 'specialist'];
  if (!name || !email || !password || !role) {
    return res.status(400).json({ error: 'name, email, password, and role are required.' });
  }
  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: `role must be one of: ${validRoles.join(', ')}` });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  try {
    // Check email uniqueness
    const [existing] = await db.query('SELECT id FROM users WHERE email = ?', [email.trim().toLowerCase()]);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'A user with this email already exists.' });
    }

    const hash = await bcrypt.hash(password, 10);
    const [result] = await db.query(
      `INSERT INTO users (name, email, password_hash, role, department_id)
       VALUES (?, ?, ?, ?, ?)`,
      [name.trim(), email.trim().toLowerCase(), hash, role, department_id || null]
    );

    return res.status(201).json({ message: 'User created.', user_id: result.insertId });
  } catch (err) {
    console.error('User create error:', err);
    return res.status(500).json({ error: 'Failed to create user.' });
  }
});

// ── PATCH /api/users/:id ──────────────────────────────────────────
router.patch('/:id', async (req, res) => {
  const userId = parseInt(req.params.id, 10);
  const { name, department_id, is_active } = req.body;

  try {
    // Build dynamic SET clause
    const updates = [];
    const params  = [];

    if (name !== undefined)          { updates.push('name = ?');          params.push(name.trim()); }
    if (department_id !== undefined) { updates.push('department_id = ?'); params.push(department_id || null); }
    if (is_active !== undefined)     { updates.push('is_active = ?');     params.push(is_active ? 1 : 0); }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'Nothing to update.' });
    }

    params.push(userId);
    await db.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

    return res.status(200).json({ message: 'User updated.' });
  } catch (err) {
    console.error('User update error:', err);
    return res.status(500).json({ error: 'Failed to update user.' });
  }
});

module.exports = router;
