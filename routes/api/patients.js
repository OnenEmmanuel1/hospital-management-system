'use strict';
/**
 * routes/api/patients.js
 * POST /api/patients        — register new patient (receptionist, admin, doctor)
 * GET  /api/patients/search — search patients (authenticated users)
 * GET  /api/patients/:id    — get single patient
 */

const express = require('express');
const router  = express.Router();
const db      = require('../../config/db');
const { requireLogin, requireRoles } = require('../../middleware/auth');
const { generatePatientUniqueId }    = require('../../engine/hrefEngine');

// ── POST /api/patients ────────────────────────────────────────────
router.post('/', requireLogin, requireRoles('receptionist', 'admin', 'doctor'), async (req, res) => {
  const { name, dob, gender, contact_info, address } = req.body;

  if (!name || !dob || !gender || !contact_info || !address) {
    return res.status(400).json({
      error: 'name, dob, gender, contact_info, and address are all required.'
    });
  }

  const validGenders = ['Male', 'Female', 'Other'];
  if (!validGenders.includes(gender)) {
    return res.status(400).json({ error: 'gender must be Male, Female, or Other.' });
  }

  try {
    // Duplicate check: same name+DOB or same contact_info
    const [existing] = await db.query(
      `SELECT id, patient_unique_id, name FROM patients
       WHERE (LOWER(TRIM(name)) = LOWER(TRIM(?)) AND dob = ?)
          OR LOWER(TRIM(contact_info)) = LOWER(TRIM(?))
       LIMIT 1`,
      [name, dob, contact_info]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        error:   'A patient with these details already exists.',
        patient: { id: existing[0].id, patient_unique_id: existing[0].patient_unique_id, name: existing[0].name }
      });
    }

    const uniqueId = await generatePatientUniqueId();

    const [result] = await db.query(
      `INSERT INTO patients (patient_unique_id, name, dob, gender, contact_info, address, registered_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [uniqueId, name.trim(), dob, gender, contact_info.trim(), address.trim(), req.session.user.id]
    );

    return res.status(201).json({
      message:          'Patient registered successfully.',
      patient_id:       result.insertId,
      patient_unique_id: uniqueId
    });
  } catch (err) {
    console.error('Patient registration error:', err);
    return res.status(500).json({ error: 'Failed to register patient.' });
  }
});

// ── GET /api/patients/search ──────────────────────────────────────
router.get('/search', requireLogin, async (req, res) => {
  const { q } = req.query;
  if (!q || q.trim().length < 2) {
    return res.status(400).json({ error: 'Query must be at least 2 characters.' });
  }

  try {
    const like = `%${q.trim()}%`;
    const [rows] = await db.query(
      `SELECT id, patient_unique_id, name, dob, gender, contact_info, address
       FROM patients
       WHERE name LIKE ? OR patient_unique_id LIKE ? OR contact_info LIKE ?
       ORDER BY name ASC
       LIMIT 20`,
      [like, like, like]
    );
    return res.status(200).json({ patients: rows });
  } catch (err) {
    console.error('Patient search error:', err);
    return res.status(500).json({ error: 'Search failed.' });
  }
});

// ── GET /api/patients/:id ─────────────────────────────────────────
router.get('/:id', requireLogin, async (req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT id, patient_unique_id, name, dob, gender, contact_info, address, created_at FROM patients WHERE id = ?',
      [parseInt(req.params.id, 10)]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Patient not found.' });
    }
    return res.status(200).json({ patient: rows[0] });
  } catch (err) {
    console.error('Patient fetch error:', err);
    return res.status(500).json({ error: 'Failed to fetch patient.' });
  }
});

module.exports = router;
