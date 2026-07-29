'use strict';
/**
 * routes/api/notifications.js
 * GET   /api/notifications          — fetch unread notifications
 * PATCH /api/notifications/:id/read — mark a notification read
 * PATCH /api/notifications/read-all — mark all read
 */

const express = require('express');
const router  = express.Router();
const db      = require('../../config/db');
const { requireLogin } = require('../../middleware/auth');

router.use(requireLogin);

// ── GET /api/notifications ────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT n.id, n.message, n.is_read, n.created_at, n.reference_id,
              rt.reference_number
       FROM notifications n
       LEFT JOIN references_table rt ON n.reference_id = rt.id
       WHERE n.user_id = ?
       ORDER BY n.created_at DESC
       LIMIT 30`,
      [req.session.user.id]
    );

    const unreadCount = rows.filter(r => !r.is_read).length;
    return res.status(200).json({ notifications: rows, unread_count: unreadCount });
  } catch (err) {
    console.error('Notification fetch error:', err);
    return res.status(500).json({ error: 'Failed to fetch notifications.' });
  }
});

// ── PATCH /api/notifications/read-all ────────────────────────────
router.patch('/read-all', async (req, res) => {
  try {
    await db.query(
      'UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0',
      [req.session.user.id]
    );
    return res.status(200).json({ message: 'All notifications marked as read.' });
  } catch (err) {
    console.error('Mark all read error:', err);
    return res.status(500).json({ error: 'Failed to mark notifications as read.' });
  }
});

// ── PATCH /api/notifications/:id/read ─────────────────────────────
router.patch('/:id/read', async (req, res) => {
  try {
    await db.query(
      'UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?',
      [parseInt(req.params.id, 10), req.session.user.id]
    );
    return res.status(200).json({ message: 'Notification marked as read.' });
  } catch (err) {
    console.error('Mark read error:', err);
    return res.status(500).json({ error: 'Failed to update notification.' });
  }
});

module.exports = router;
