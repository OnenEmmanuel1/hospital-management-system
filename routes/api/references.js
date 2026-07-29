'use strict';
/**
 * routes/api/references.js
 * All reference lifecycle API endpoints.
 *
 * POST   /api/references                          — create reference (doctor)
 * PATCH  /api/references/:id/status               — update status (specialist/admin)
 * POST   /api/references/:id/documents            — upload document (multer)
 * GET    /api/references/:id/documents/:docId/download — download with ACL
 */

const express  = require('express');
const router   = express.Router();
const path     = require('path');
const fs       = require('fs');
const db       = require('../../config/db');
const { requireLogin, requireRoles } = require('../../middleware/auth');
const {
  createReference,
  updateReferenceStatus,
  getDocumentsForReference,
  canAccessDocument
} = require('../../engine/hrefEngine');

// Multer instance (configured in server.js and passed via app.locals)
function getUpload(req) {
  return req.app.locals.upload;
}

// ── POST /api/references ─────────────────────────────────────────
router.post('/', requireLogin, requireRoles('doctor', 'admin'), async (req, res) => {
  const {
    patient_id,
    source_department_id,
    destination_department_id,
    reason,
    notes,
    priority
  } = req.body;

  if (!patient_id || !source_department_id || !destination_department_id || !reason) {
    return res.status(400).json({ error: 'patient_id, source_department_id, destination_department_id, and reason are required.' });
  }

  try {
    // 1. Verify patient exists
    const [patientCheck] = await db.query('SELECT id FROM patients WHERE id = ?', [parseInt(patient_id, 10)]);
    if (patientCheck.length === 0) {
      return res.status(400).json({
        error: 'Patient record not found. Please register the patient first.',
        redirect: '/dashboard/patients'
      });
    }

    const result = await createReference({
      patient_id:               parseInt(patient_id, 10),
      created_by_user_id:       req.session.user.id,
      source_department_id:     parseInt(source_department_id, 10),
      destination_department_id: parseInt(destination_department_id, 10),
      reason:                   reason.trim(),
      notes:                    notes?.trim() || null,
      priority:                 priority || 'Routine'
    });

    return res.status(201).json({
      message:         'Reference created successfully.',
      reference_id:    result.referenceId,
      reference_number: result.referenceNumber
    });
  } catch (err) {
    console.error('Error creating reference:', err);
    return res.status(500).json({ error: 'Failed to create reference.' });
  }
});

// ── PATCH /api/references/:id/status ─────────────────────────────
router.patch('/:id/status', requireLogin, requireRoles('specialist', 'admin'), async (req, res) => {
  const referenceId = parseInt(req.params.id, 10);
  const { status, notes } = req.body;

  const allowedStatuses = ['Pending', 'InProgress', 'Resolved', 'Rejected'];
  if (!status || !allowedStatuses.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${allowedStatuses.join(', ')}` });
  }

  try {
    // Specialists may only act on references for their department
    if (req.session.user.role === 'specialist') {
      const [refRows] = await db.query(
        'SELECT destination_department_id FROM references_table WHERE id = ?',
        [referenceId]
      );
      if (refRows.length === 0) {
        return res.status(404).json({ error: 'Reference not found.' });
      }
      if (refRows[0].destination_department_id !== req.session.user.department_id) {
        return res.status(403).json({ error: 'You may only update references assigned to your department.' });
      }
    }

    await updateReferenceStatus(
      referenceId,
      status,
      req.session.user.id,
      notes?.trim() || null
    );

    return res.status(200).json({ message: `Reference status updated to ${status}.` });
  } catch (err) {
    console.error('Error updating reference status:', err);
    return res.status(500).json({ error: err.message || 'Failed to update status.' });
  }
});

// ── POST /api/references/:id/documents  (file upload) ─────────────
router.post('/:id/documents', requireLogin, requireRoles('doctor', 'specialist', 'admin'), (req, res, next) => {
  const upload = getUpload(req);
  upload.single('document')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'File upload failed.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const referenceId = parseInt(req.params.id, 10);

    try {
      // Verify reference exists and user can access it
      const [refRows] = await db.query(
        'SELECT id, destination_department_id, created_by_user_id FROM references_table WHERE id = ?',
        [referenceId]
      );
      if (refRows.length === 0) {
        return res.status(404).json({ error: 'Reference not found.' });
      }

      const ref  = refRows[0];
      const user = req.session.user;
      const role = user.role;

      // ACL: doctor must be creator, specialist must be in dest dept, admin always allowed
      if (role === 'doctor'     && ref.created_by_user_id !== user.id) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      if (role === 'specialist' && ref.destination_department_id !== user.department_id) {
        return res.status(403).json({ error: 'Access denied.' });
      }

      await db.query(
        `INSERT INTO documents
           (reference_id, original_filename, storage_filename, storage_path,
            mimetype, file_size_bytes, uploaded_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          referenceId,
          req.file.originalname,
          req.file.filename,
          req.file.path.replace(/\\/g, '/'),
          req.file.mimetype,
          req.file.size,
          user.id
        ]
      );

      return res.status(201).json({ message: 'Document uploaded successfully.', filename: req.file.originalname });
    } catch (dbErr) {
      console.error('Document DB error:', dbErr);
      return res.status(500).json({ error: 'Failed to save document record.' });
    }
  });
});

// ── GET /api/references/:id/documents/:docId/download ─────────────
router.get('/:id/documents/:docId/download', requireLogin, async (req, res) => {
  const docId = parseInt(req.params.docId, 10);
  const user  = req.session.user;

  try {
    const allowed = await canAccessDocument(docId, user.id, user.role, user.department_id);
    if (!allowed) {
      return res.status(403).json({ error: 'Access denied to this document.' });
    }

    const [docRows] = await db.query(
      'SELECT * FROM documents WHERE id = ?',
      [docId]
    );
    if (docRows.length === 0) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const doc  = docRows[0];
    const file = path.resolve(doc.storage_path);

    if (!fs.existsSync(file)) {
      return res.status(404).json({ error: 'File not found on server.' });
    }

    res.setHeader('Content-Disposition', `attachment; filename="${doc.original_filename}"`);
    if (doc.mimetype) res.setHeader('Content-Type', doc.mimetype);
    return res.sendFile(file);

  } catch (err) {
    console.error('Download error:', err);
    return res.status(500).json({ error: 'Download failed.' });
  }
});

module.exports = router;
