'use strict';
/**
 * routes/api/reports.js
 * Admin-only reporting endpoints.
 *
 * GET /api/reports/turnaround  — referral turnaround times
 * GET /api/reports/workload    — departmental workload (volume by dest dept)
 * GET /api/reports/patterns    — referral patterns (src → dest frequency)
 * GET /api/reports/export      — CSV export of all three datasets
 */

const express = require('express');
const router  = express.Router();
const db      = require('../../config/db');
const { requireLogin, requireRoles } = require('../../middleware/auth');
const { computeTurnaroundTime }      = require('../../engine/hrefEngine');

router.use(requireLogin, requireRoles('admin'));

// ── GET /api/reports/turnaround ───────────────────────────────────
router.get('/turnaround', async (req, res) => {
  try {
    // For each Resolved reference, find the created_at and resolved_at from status log
    const [rows] = await db.query(
      `SELECT
         rt.id,
         rt.reference_number,
         p.name  AS patient_name,
         src.name AS source_dept,
         dst.name AS dest_dept,
         rt.created_at,
         (SELECT rsl.changed_at
          FROM reference_status_log rsl
          WHERE rsl.reference_id = rt.id AND rsl.status = 'Resolved'
          ORDER BY rsl.changed_at DESC
          LIMIT 1) AS resolved_at
       FROM references_table rt
       JOIN patients    p   ON rt.patient_id = p.id
       JOIN departments src ON rt.source_department_id = src.id
       JOIN departments dst ON rt.destination_department_id = dst.id
       WHERE rt.current_status = 'Resolved'
       ORDER BY rt.created_at DESC`
    );

    const results = rows.map(r => ({
      ...r,
      turnaround: r.resolved_at
        ? computeTurnaroundTime(r.created_at, r.resolved_at)
        : 'N/A'
    }));

    return res.status(200).json({ data: results });
  } catch (err) {
    console.error('Turnaround report error:', err);
    return res.status(500).json({ error: 'Failed to generate turnaround report.' });
  }
});

// ── GET /api/reports/workload ──────────────────────────────────────
router.get('/workload', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT
         d.name AS department,
         COUNT(rt.id) AS total_referrals,
         SUM(rt.current_status = 'Pending')    AS pending,
         SUM(rt.current_status = 'InProgress') AS in_progress,
         SUM(rt.current_status = 'Resolved')   AS resolved,
         SUM(rt.current_status = 'Rejected')   AS rejected
       FROM departments d
       LEFT JOIN references_table rt ON rt.destination_department_id = d.id
       GROUP BY d.id, d.name
       ORDER BY total_referrals DESC`
    );
    return res.status(200).json({ data: rows });
  } catch (err) {
    console.error('Workload report error:', err);
    return res.status(500).json({ error: 'Failed to generate workload report.' });
  }
});

// ── GET /api/reports/patterns ──────────────────────────────────────
router.get('/patterns', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT
         src.name AS source_department,
         dst.name AS destination_department,
         COUNT(*) AS referral_count
       FROM references_table rt
       JOIN departments src ON rt.source_department_id = src.id
       JOIN departments dst ON rt.destination_department_id = dst.id
       GROUP BY src.id, dst.id
       ORDER BY referral_count DESC`
    );
    return res.status(200).json({ data: rows });
  } catch (err) {
    console.error('Pattern report error:', err);
    return res.status(500).json({ error: 'Failed to generate pattern report.' });
  }
});

// ── GET /api/reports/export ────────────────────────────────────────
router.get('/export', async (req, res) => {
  try {
    // Gather all three datasets
    const [turnaroundRows] = await db.query(
      `SELECT
         rt.reference_number,
         p.name AS patient_name,
         src.name AS source_dept,
         dst.name AS dest_dept,
         rt.current_status,
         rt.priority,
         rt.created_at,
         (SELECT rsl.changed_at
          FROM reference_status_log rsl
          WHERE rsl.reference_id = rt.id AND rsl.status = 'Resolved'
          ORDER BY rsl.changed_at DESC LIMIT 1) AS resolved_at
       FROM references_table rt
       JOIN patients    p   ON rt.patient_id = p.id
       JOIN departments src ON rt.source_department_id = src.id
       JOIN departments dst ON rt.destination_department_id = dst.id
       ORDER BY rt.created_at DESC`
    );

    const [workloadRows] = await db.query(
      `SELECT
         d.name AS department,
         COUNT(rt.id) AS total_referrals,
         SUM(rt.current_status = 'Pending')    AS pending,
         SUM(rt.current_status = 'InProgress') AS in_progress,
         SUM(rt.current_status = 'Resolved')   AS resolved,
         SUM(rt.current_status = 'Rejected')   AS rejected
       FROM departments d
       LEFT JOIN references_table rt ON rt.destination_department_id = d.id
       GROUP BY d.id, d.name
       ORDER BY total_referrals DESC`
    );

    const [patternRows] = await db.query(
      `SELECT
         src.name AS source_department,
         dst.name AS destination_department,
         COUNT(*) AS referral_count
       FROM references_table rt
       JOIN departments src ON rt.source_department_id = src.id
       JOIN departments dst ON rt.destination_department_id = dst.id
       GROUP BY src.id, dst.id
       ORDER BY referral_count DESC`
    );

    let csv = 'ReferTrack — Clinical Referral Report\n';
    csv += `Generated: ${new Date().toISOString()}\n\n`;

    // Section 1: All referrals + turnaround
    csv += '=== ALL REFERRALS ===\n';
    csv += 'Reference No,Patient,Source Dept,Destination Dept,Status,Priority,Created At,Resolved At,Turnaround\n';
    turnaroundRows.forEach(r => {
      const ta = r.resolved_at ? computeTurnaroundTime(r.created_at, r.resolved_at) : 'N/A';
      csv += `${r.reference_number},"${r.patient_name}","${r.source_dept}","${r.dest_dept}",${r.current_status},${r.priority},${new Date(r.created_at).toISOString()},${r.resolved_at ? new Date(r.resolved_at).toISOString() : 'N/A'},${ta}\n`;
    });

    csv += '\n=== DEPARTMENTAL WORKLOAD ===\n';
    csv += 'Department,Total Referrals,Pending,In Progress,Resolved,Rejected\n';
    workloadRows.forEach(r => {
      csv += `"${r.department}",${r.total_referrals},${r.pending},${r.in_progress},${r.resolved},${r.rejected}\n`;
    });

    csv += '\n=== REFERRAL PATTERNS (Source → Destination) ===\n';
    csv += 'Source Department,Destination Department,Referral Count\n';
    patternRows.forEach(r => {
      csv += `"${r.source_department}","${r.destination_department}",${r.referral_count}\n`;
    });

    const filename = `refertrack_report_${new Date().toISOString().split('T')[0]}.csv`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csv);
  } catch (err) {
    console.error('CSV export error:', err);
    return res.status(500).json({ error: 'CSV export failed.' });
  }
});

module.exports = router;
