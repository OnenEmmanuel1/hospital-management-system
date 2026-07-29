const express = require('express');
const router = express.Router();
const db = require('../../config/db');
const { requireLogin, requireRoles } = require('../../middleware/auth');
const { calculateBilling } = require('../../engine/hmsEngine');
const { logActivity } = require('../../middleware/audit');

router.use(requireLogin);

// POST /api/billing - Generate itemized invoice (Admin only)
router.post('/', requireRoles('admin'), async (req, res) => {
  const { patient_id, appointment_id, services, confirm_payment } = req.body;
  const userId = req.session.user.id;

  if (!patient_id || !appointment_id) {
    return res.status(400).json({ error: 'Patient ID and Appointment ID are required.' });
  }

  try {
    // Determine final charges and total server-side
    let itemized = [];
    let total = 0;

    if (services && Array.isArray(services) && services.length > 0) {
      const calculation = calculateBilling(services);
      total = calculation.total;
      itemized = calculation.items;
    } else {
      return res.status(400).json({ error: 'Services list cannot be empty.' });
    }

    // Check if billing already exists for this appointment
    const [existing] = await db.query('SELECT id FROM billing WHERE appointment_id = ?', [appointment_id]);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'An invoice has already been generated for this appointment.' });
    }

    // Payment confirmation gate check
    const status = confirm_payment ? 'paid' : 'outstanding';
    const paidAt = confirm_payment ? new Date() : null;

    // Insert billing record
    const [result] = await db.query(
      'INSERT INTO billing (patient_id, appointment_id, itemized_charges, total_amount, status, paid_at) VALUES (?, ?, ?, ?, ?, ?)',
      [patient_id, appointment_id, JSON.stringify(itemized), total, status, paidAt]
    );

    const billingId = result.insertId;

    // Log the billing action
    await logActivity(
      userId,
      `Generated Invoice ID ${billingId} for Patient ${patient_id} totaling $${total}. Status: ${status}`,
      'billing',
      billingId
    );

    res.status(201).json({
      message: 'Invoice generated successfully.',
      billingId,
      total_amount: total,
      status,
      paid_at: paidAt
    });
  } catch (error) {
    console.error('Error generating invoice:', error);
    res.status(500).json({ error: 'Failed to generate invoice.' });
  }
});

// PUT /api/billing/:id/pay - Confirm payment (Admin only)
router.put('/:id/pay', requireRoles('admin'), async (req, res) => {
  const billingId = parseInt(req.params.id);
  const userId = req.session.user.id;

  try {
    const [rows] = await db.query('SELECT * FROM billing WHERE id = ?', [billingId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Invoice not found.' });
    }

    const bill = rows[0];
    if (bill.status === 'paid') {
      return res.status(400).json({ error: 'Invoice is already paid.' });
    }

    // Confirm payment and record paid_at timestamp
    await db.query(
      'UPDATE billing SET status = "paid", paid_at = NOW() WHERE id = ?',
      [billingId]
    );

    await logActivity(
      userId,
      `Confirmed payment for Invoice ${billingId} totaling $${bill.total_amount}`,
      'billing',
      billingId
    );

    res.json({
      message: 'Payment confirmed successfully. Receipt generated.',
      status: 'paid',
      paid_at: new Date()
    });
  } catch (error) {
    console.error('Error confirming payment:', error);
    res.status(500).json({ error: 'Failed to confirm payment.' });
  }
});

// GET /api/billing/report - Revenue analytics (Admin only)
router.get('/report', requireRoles('admin'), async (req, res) => {
  try {
    // Daily revenue summary
    const [dailyRows] = await db.query(`
      SELECT DATE(created_at) as date, SUM(total_amount) as revenue, COUNT(id) as invoices_count
      FROM billing
      WHERE status = 'paid'
      GROUP BY DATE(created_at)
      ORDER BY DATE(created_at) DESC
      LIMIT 30
    `);

    // Monthly revenue summary
    const [monthlyRows] = await db.query(`
      SELECT DATE_FORMAT(created_at, '%Y-%m') as month, SUM(total_amount) as revenue, COUNT(id) as invoices_count
      FROM billing
      WHERE status = 'paid'
      GROUP BY DATE_FORMAT(created_at, '%Y-%m')
      ORDER BY DATE_FORMAT(created_at, '%Y-%m') DESC
    `);

    // Total outstanding balance
    const [outstandingRow] = await db.query(`
      SELECT SUM(total_amount) as total_pending 
      FROM billing 
      WHERE status = 'outstanding'
    `);

    res.json({
      daily: dailyRows,
      monthly: monthlyRows,
      outstanding: outstandingRow[0].total_pending || 0
    });
  } catch (error) {
    console.error('Error generating financial reports:', error);
    res.status(500).json({ error: 'Failed to load financial reports.' });
  }
});

module.exports = router;
