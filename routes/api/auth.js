'use strict';
/**
 * routes/api/auth.js
 * POST /api/auth/login
 * POST /api/auth/logout
 */

const express = require('express');
const router  = express.Router();
const bcrypt  = require('bcrypt');
const db      = require('../../config/db');
const { logSessionEvent } = require('../../engine/hrefEngine');

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const ip        = req.ip || req.socket?.remoteAddress || null;
  const userAgent = req.headers['user-agent'] || null;

  try {
    const [rows] = await db.query(
      'SELECT * FROM users WHERE email = ? AND is_active = 1 LIMIT 1',
      [email.trim().toLowerCase()]
    );

    if (rows.length === 0) {
      await logSessionEvent(null, email, 'failed', ip, userAgent);
      return res.status(401).json({ error: 'Invalid credentials. Please try again.' });
    }

    const user  = rows[0];
    const match = await bcrypt.compare(password, user.password_hash);

    if (!match) {
      await logSessionEvent(user.id, email, 'failed', ip, userAgent);
      return res.status(401).json({ error: 'Invalid credentials. Please try again.' });
    }

    // Fetch department name for session
    let departmentName = null;
    if (user.department_id) {
      const [deptRows] = await db.query(
        'SELECT name FROM departments WHERE id = ?',
        [user.department_id]
      );
      departmentName = deptRows[0]?.name || null;
    }

    // Store minimal user info in session
    req.session.user = {
      id:             user.id,
      name:           user.name,
      email:          user.email,
      role:           user.role,
      department_id:  user.department_id,
      department_name: departmentName
    };

    await logSessionEvent(user.id, email, 'success', ip, userAgent);

    return res.status(200).json({ message: 'Login successful.', role: user.role });

  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Server error. Please try again.' });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    return res.status(200).json({ message: 'Logged out.' });
  });
});

module.exports = router;
