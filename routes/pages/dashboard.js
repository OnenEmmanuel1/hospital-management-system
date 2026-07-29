'use strict';
/**
 * routes/pages/dashboard.js
 * All dashboard page-rendering routes for ReferTrack.
 * Business logic delegated to hrefEngine.js — routes only
 * fetch data and pass to EJS views.
 */

const express = require('express');
const router  = express.Router();
const db      = require('../../config/db');
const { requireLogin, requireRoles } = require('../../middleware/auth');
const {
  getStatusHistory,
  getDocumentsForReference,
  getUnreadNotificationCount,
  computeTurnaroundTime
} = require('../../engine/hrefEngine');

// All dashboard routes require login
router.use(requireLogin);

// ── Context builder ────────────────────────────────────────────────
async function ctx(req, activePage, extra = {}) {
  const unreadCount = await getUnreadNotificationCount(req.session.user.id);
  return {
    user:         req.session.user,
    activePage,
    error:        req.query.error   || null,
    success:      req.query.success || null,
    unreadCount,
    ...extra
  };
}

// ══════════════════════════════════════════════════════════════════
//  GET /dashboard  — Role-specific overview
// ══════════════════════════════════════════════════════════════════
router.get('/', async (req, res) => {
  const user = req.session.user;
  const role = user.role;

  try {
    let data = {};

    if (role === 'admin') {
      const [[{ total_refs }]]    = await db.query('SELECT COUNT(*) AS total_refs FROM references_table');
      const [[{ pending }]]       = await db.query("SELECT COUNT(*) AS pending FROM references_table WHERE current_status='Pending'");
      const [[{ in_progress }]]   = await db.query("SELECT COUNT(*) AS in_progress FROM references_table WHERE current_status='InProgress'");
      const [[{ resolved_today }]] = await db.query("SELECT COUNT(*) AS resolved_today FROM references_table WHERE current_status='Resolved' AND DATE(updated_at)=CURDATE()");
      const [[{ total_patients }]] = await db.query('SELECT COUNT(*) AS total_patients FROM patients');
      const [[{ total_users }]]    = await db.query('SELECT COUNT(*) AS total_users FROM users WHERE is_active=1');

      const [recentRefs] = await db.query(
        `SELECT rt.id, rt.reference_number, rt.current_status, rt.priority, rt.created_at,
                p.name AS patient_name,
                src.name AS source_dept, dst.name AS dest_dept
         FROM references_table rt
         JOIN patients    p   ON rt.patient_id = p.id
         JOIN departments src ON rt.source_department_id = src.id
         JOIN departments dst ON rt.destination_department_id = dst.id
         ORDER BY rt.created_at DESC LIMIT 8`
      );

      const [workload] = await db.query(
        `SELECT d.name AS department,
                COUNT(rt.id) AS total,
                SUM(rt.current_status='Pending') AS pending,
                SUM(rt.current_status='InProgress') AS in_progress,
                SUM(rt.current_status='Resolved') AS resolved
         FROM departments d
         LEFT JOIN references_table rt ON rt.destination_department_id = d.id
         GROUP BY d.id, d.name ORDER BY total DESC LIMIT 5`
      );

      data = { metrics: { total_refs, pending, in_progress, resolved_today, total_patients, total_users }, recentRefs, workload };

    } else if (role === 'doctor') {
      const [myRefs] = await db.query(
        `SELECT rt.id, rt.reference_number, rt.current_status, rt.priority, rt.created_at,
                p.name AS patient_name, dst.name AS dest_dept
         FROM references_table rt
         JOIN patients    p   ON rt.patient_id = p.id
         JOIN departments dst ON rt.destination_department_id = dst.id
         WHERE rt.created_by_user_id = ?
         ORDER BY rt.created_at DESC LIMIT 10`,
        [user.id]
      );
      const [[{ pending }]]    = await db.query("SELECT COUNT(*) AS pending FROM references_table WHERE created_by_user_id=? AND current_status='Pending'", [user.id]);
      const [[{ in_progress }]] = await db.query("SELECT COUNT(*) AS in_progress FROM references_table WHERE created_by_user_id=? AND current_status='InProgress'", [user.id]);
      const [[{ resolved }]]   = await db.query("SELECT COUNT(*) AS resolved FROM references_table WHERE created_by_user_id=? AND current_status='Resolved'", [user.id]);

      data = { myRefs, metrics: { pending, in_progress, resolved } };

    } else if (role === 'receptionist') {
      const [recentPatients] = await db.query(
        `SELECT p.*, u.name AS registered_by_name
         FROM patients p
         LEFT JOIN users u ON p.registered_by = u.id
         ORDER BY p.created_at DESC LIMIT 10`
      );
      const [[{ total_patients }]] = await db.query('SELECT COUNT(*) AS total_patients FROM patients');
      const [[{ today_count }]]    = await db.query('SELECT COUNT(*) AS today_count FROM patients WHERE DATE(created_at)=CURDATE()');

      data = { recentPatients, metrics: { total_patients, today_count } };

    } else if (role === 'specialist') {
      const deptId = user.department_id;
      const [assignedRefs] = await db.query(
        `SELECT rt.id, rt.reference_number, rt.current_status, rt.priority, rt.created_at,
                p.name AS patient_name,
                src.name AS source_dept,
                u.name AS referred_by
         FROM references_table rt
         JOIN patients    p   ON rt.patient_id = p.id
         JOIN departments src ON rt.source_department_id = src.id
         JOIN users       u   ON rt.created_by_user_id = u.id
         WHERE rt.destination_department_id = ?
         ORDER BY FIELD(rt.current_status,'Pending','InProgress','Resolved','Rejected'),
                  rt.created_at DESC
         LIMIT 15`,
        [deptId]
      );
      const [[{ pending }]]    = await db.query("SELECT COUNT(*) AS pending FROM references_table WHERE destination_department_id=? AND current_status='Pending'", [deptId]);
      const [[{ in_progress }]] = await db.query("SELECT COUNT(*) AS in_progress FROM references_table WHERE destination_department_id=? AND current_status='InProgress'", [deptId]);
      const [[{ resolved }]]   = await db.query("SELECT COUNT(*) AS resolved FROM references_table WHERE destination_department_id=? AND current_status='Resolved'", [deptId]);

      data = { assignedRefs, metrics: { pending, in_progress, resolved } };
    }

    return res.render('dashboard/overview', await ctx(req, 'overview', data));
  } catch (err) {
    console.error('Dashboard overview error:', err);
    return res.status(500).render('login', { error: 'Failed to load dashboard.', success: null });
  }
});

// ══════════════════════════════════════════════════════════════════
//  GET /dashboard/patients
// ══════════════════════════════════════════════════════════════════
router.get('/patients', requireRoles('admin', 'doctor', 'receptionist'), async (req, res) => {
  try {
    const search = req.query.q || '';
    let query  = 'SELECT p.*, u.name AS registered_by_name FROM patients p LEFT JOIN users u ON p.registered_by = u.id';
    const params = [];

    if (search) {
      query += ' WHERE p.name LIKE ? OR p.patient_unique_id LIKE ? OR p.contact_info LIKE ?';
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    query += ' ORDER BY p.created_at DESC';
    const [patients] = await db.query(query, params);

    return res.render('dashboard/patients', await ctx(req, 'patients', { patients, search }));
  } catch (err) {
    console.error('Patients page error:', err);
    return res.redirect('/dashboard?error=Failed+to+load+patients');
  }
});

// ══════════════════════════════════════════════════════════════════
//  GET /dashboard/references  — all references (role-filtered)
// ══════════════════════════════════════════════════════════════════
router.get('/references', async (req, res) => {
  const user     = req.session.user;
  const role     = user.role;
  const statusFilter = req.query.status || '';

  try {
    let query = `
      SELECT rt.id, rt.reference_number, rt.current_status, rt.priority,
             rt.reason, rt.created_at,
             p.name  AS patient_name, p.patient_unique_id,
             src.name AS source_dept, dst.name AS dest_dept,
             creator.name AS created_by_name
      FROM references_table rt
      JOIN patients    p       ON rt.patient_id = p.id
      JOIN departments src     ON rt.source_department_id = src.id
      JOIN departments dst     ON rt.destination_department_id = dst.id
      JOIN users       creator ON rt.created_by_user_id = creator.id
      WHERE 1=1
    `;
    const params = [];

    // Role-based filtering
    if (role === 'doctor') {
      query += ' AND rt.created_by_user_id = ?';
      params.push(user.id);
    } else if (role === 'specialist') {
      query += ' AND rt.destination_department_id = ?';
      params.push(user.department_id);
    }
    // admin sees all; receptionist has read-only overview

    if (statusFilter) {
      query += ' AND rt.current_status = ?';
      params.push(statusFilter);
    }

    query += ' ORDER BY FIELD(rt.current_status,"Pending","InProgress","Resolved","Rejected"), rt.created_at DESC';
    const [references] = await db.query(query, params);

    const [departments] = await db.query('SELECT id, name FROM departments ORDER BY name');

    return res.render('dashboard/references', await ctx(req, 'references', {
      references,
      departments,
      statusFilter
    }));
  } catch (err) {
    console.error('References list error:', err);
    return res.redirect('/dashboard?error=Failed+to+load+references');
  }
});

// ══════════════════════════════════════════════════════════════════
//  GET /dashboard/references/new  — create reference form (doctor only)
// ══════════════════════════════════════════════════════════════════
router.get('/references/new', requireRoles('doctor', 'admin'), async (req, res) => {
  try {
    const [departments] = await db.query('SELECT id, name FROM departments ORDER BY name');
    const [patients]    = await db.query('SELECT id, patient_unique_id, name, dob, gender, contact_info FROM patients ORDER BY name LIMIT 200');

    return res.render('dashboard/reference-new', await ctx(req, 'references', {
      departments,
      patients,
      prefill_patient_id: req.query.patient_id || null
    }));
  } catch (err) {
    console.error('New reference page error:', err);
    return res.redirect('/dashboard/references?error=Failed+to+load+form');
  }
});

// ══════════════════════════════════════════════════════════════════
//  GET /dashboard/references/:id  — reference detail
// ══════════════════════════════════════════════════════════════════
router.get('/references/:id', async (req, res) => {
  const referenceId = parseInt(req.params.id, 10);
  const user        = req.session.user;

  try {
    const [refRows] = await db.query(
      `SELECT rt.*,
              p.name AS patient_name, p.dob AS patient_dob, p.gender AS patient_gender,
              p.contact_info AS patient_contact, p.patient_unique_id,
              src.name AS source_dept, dst.name AS dest_dept,
              creator.name AS created_by_name, creator.role AS created_by_role
       FROM references_table rt
       JOIN patients    p       ON rt.patient_id = p.id
       JOIN departments src     ON rt.source_department_id = src.id
       JOIN departments dst     ON rt.destination_department_id = dst.id
       JOIN users       creator ON rt.created_by_user_id = creator.id
       WHERE rt.id = ?`,
      [referenceId]
    );

    if (refRows.length === 0) {
      return res.redirect('/dashboard/references?error=Reference+not+found');
    }

    const reference = refRows[0];

    // ACL: role-based access check
    if (user.role === 'doctor'     && reference.created_by_user_id !== user.id) {
      return res.redirect('/dashboard/references?error=Access+denied');
    }
    if (user.role === 'specialist' && reference.destination_department_id !== user.department_id) {
      return res.redirect('/dashboard/references?error=Access+denied');
    }
    if (user.role === 'receptionist') {
      // Receptionist can view all references (read-only)
    }

    const statusHistory = await getStatusHistory(referenceId);
    const documents     = await getDocumentsForReference(referenceId);

    // Turnaround time if resolved
    let turnaround = null;
    if (reference.current_status === 'Resolved') {
      const resolvedEntry = [...statusHistory].reverse().find(e => e.status === 'Resolved');
      if (resolvedEntry) {
        turnaround = computeTurnaroundTime(reference.created_at, resolvedEntry.changed_at);
      }
    }

    return res.render('dashboard/reference-detail', await ctx(req, 'references', {
      reference,
      statusHistory,
      documents,
      turnaround,
      canAct: user.role === 'specialist' || user.role === 'admin'
    }));
  } catch (err) {
    console.error('Reference detail error:', err);
    return res.redirect('/dashboard/references?error=Failed+to+load+reference');
  }
});

// ══════════════════════════════════════════════════════════════════
//  GET /dashboard/users  — Admin user management
// ══════════════════════════════════════════════════════════════════
router.get('/users', requireRoles('admin'), async (req, res) => {
  try {
    const [users] = await db.query(
      `SELECT u.id, u.name, u.email, u.role, u.is_active, u.created_at,
              d.name AS department_name
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       ORDER BY u.role, u.name ASC`
    );
    const [departments] = await db.query('SELECT id, name FROM departments ORDER BY name');

    return res.render('dashboard/users', await ctx(req, 'users', { users, departments }));
  } catch (err) {
    console.error('Users management page error:', err);
    return res.redirect('/dashboard?error=Failed+to+load+users');
  }
});

// ══════════════════════════════════════════════════════════════════
//  GET /dashboard/reports  — Admin reports
// ══════════════════════════════════════════════════════════════════
router.get('/reports', requireRoles('admin'), async (req, res) => {
  try {
    // Turnaround report
    const [turnaroundData] = await db.query(
      `SELECT
         rt.id, rt.reference_number, rt.current_status, rt.created_at,
         p.name AS patient_name,
         src.name AS source_dept, dst.name AS dest_dept,
         (SELECT rsl.changed_at
          FROM reference_status_log rsl
          WHERE rsl.reference_id = rt.id AND rsl.status = 'Resolved'
          ORDER BY rsl.changed_at DESC LIMIT 1) AS resolved_at
       FROM references_table rt
       JOIN patients    p   ON rt.patient_id = p.id
       JOIN departments src ON rt.source_department_id = src.id
       JOIN departments dst ON rt.destination_department_id = dst.id
       WHERE rt.current_status = 'Resolved'
       ORDER BY rt.created_at DESC LIMIT 20`
    );
    const turnaround = turnaroundData.map(r => ({
      ...r,
      turnaround: r.resolved_at ? computeTurnaroundTime(r.created_at, r.resolved_at) : 'N/A'
    }));

    // Workload
    const [workload] = await db.query(
      `SELECT
         d.name AS department,
         COUNT(rt.id) AS total_referrals,
         SUM(rt.current_status='Pending')    AS pending,
         SUM(rt.current_status='InProgress') AS in_progress,
         SUM(rt.current_status='Resolved')   AS resolved,
         SUM(rt.current_status='Rejected')   AS rejected
       FROM departments d
       LEFT JOIN references_table rt ON rt.destination_department_id = d.id
       GROUP BY d.id, d.name
       ORDER BY total_referrals DESC`
    );

    // Patterns
    const [patterns] = await db.query(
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

    return res.render('dashboard/reports', await ctx(req, 'reports', {
      turnaround,
      workload,
      patterns
    }));
  } catch (err) {
    console.error('Reports page error:', err);
    return res.redirect('/dashboard?error=Failed+to+load+reports');
  }
});

module.exports = router;
