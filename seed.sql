-- ============================================================
--  ReferTrack — Seed Data
--  Run AFTER schema.sql
-- ============================================================

USE refertrack;

-- ──────────────────────────────────────────────
-- 1. DEPARTMENTS  (at least three per spec)
-- ──────────────────────────────────────────────
INSERT INTO departments (id, name, description) VALUES
(1, 'General Medicine',   'General outpatient and inpatient consultations'),
(2, 'Cardiology',         'Heart and cardiovascular system specialist unit'),
(3, 'Orthopedics',        'Bone, joint, and musculoskeletal conditions'),
(4, 'Neurology',          'Brain, spine, and nervous system unit'),
(5, 'Administration',     'Hospital administration and management');

-- ──────────────────────────────────────────────
-- 2. USERS  (one admin, two doctors, one receptionist, two specialists)
-- Password hashes (bcrypt, cost 10):
--   admin123   → $2b$10$g5ih5yYE7QU/Cf2MHwjOqerdJ0/1Ya441Ttoc1rST5SXhjB4TOwkK
--   doctor123  → $2b$10$RYi.gTibTyusVWY1dIySVeD0.DyrWRzqpv5woJwz3Ycl0yyfUhcme
--   recep123   → $2b$10$wDs0ikg6qm9t6Z3JwXlshuIS8v2EeQ7Hi.x/EmOdtywpBhrWvJD8y
--   spec123    → $2b$10$awemwpP2.UJSOhnwYRulY.q0ualIJj1CKhb7ynFRfQWrNAtQ9viy.
-- ──────────────────────────────────────────────
INSERT INTO users (id, name, email, password_hash, role, department_id, is_active) VALUES
-- Admin
(1, 'System Administrator',  'admin@refertrack.com',
    '$2b$10$g5ih5yYE7QU/Cf2MHwjOqerdJ0/1Ya441Ttoc1rST5SXhjB4TOwkK',
    'admin', 5, TRUE),

-- Doctors (General Medicine)
(2, 'Dr. Ali Hassan',        'dr.ali@refertrack.com',
    '$2b$10$RYi.gTibTyusVWY1dIySVeD0.DyrWRzqpv5woJwz3Ycl0yyfUhcme',
    'doctor', 1, TRUE),
(3, 'Dr. Chen Wei',          'dr.chen@refertrack.com',
    '$2b$10$RYi.gTibTyusVWY1dIySVeD0.DyrWRzqpv5woJwz3Ycl0yyfUhcme',
    'doctor', 1, TRUE),

-- Receptionist
(4, 'Mary Afolabi',          'reception@refertrack.com',
    '$2b$10$wDs0ikg6qm9t6Z3JwXlshuIS8v2EeQ7Hi.x/EmOdtywpBhrWvJD8y',
    'receptionist', 5, TRUE),

-- Specialists
(5, 'Dr. James Okafor',      'cardio@refertrack.com',
    '$2b$10$awemwpP2.UJSOhnwYRulY.q0ualIJj1CKhb7ynFRfQWrNAtQ9viy.',
    'specialist', 2, TRUE),
(6, 'Dr. Priya Nair',        'ortho@refertrack.com',
    '$2b$10$awemwpP2.UJSOhnwYRulY.q0ualIJj1CKhb7ynFRfQWrNAtQ9viy.',
    'specialist', 3, TRUE);

-- ──────────────────────────────────────────────
-- 3. PATIENTS  (three sample patients)
-- ──────────────────────────────────────────────
INSERT INTO patients (id, patient_unique_id, name, dob, gender, contact_info, address, registered_by) VALUES
(1, 'PAT-10001', 'John Doe',       '1985-05-15', 'Male',   'john.doe@mail.com',    '12 Oak Lane, Metro City',   4),
(2, 'PAT-10002', 'Jane Smith',     '1990-08-22', 'Female', 'jane.smith@mail.com',  '45 Elm Road, Metro City',   4),
(3, 'PAT-10003', 'Robert Mensah',  '1972-11-03', 'Male',   'r.mensah@mail.com',    '78 Pine Ave, Metro City',   4);

-- ──────────────────────────────────────────────
-- 4. REFERENCES_TABLE
-- ref #1 — Resolved (has full status history)
-- ref #2 — InProgress
-- ref #3 — Pending
-- ──────────────────────────────────────────────
INSERT INTO references_table
    (id, reference_number, patient_id, created_by_user_id, source_department_id,
     destination_department_id, reason, notes, current_status, priority, created_at)
VALUES
-- Reference 1: Resolved (full history)
(1, 'REF-100001', 1, 2, 1, 2,
 'Patient presents with chest pain, palpitations, and elevated BP. Requesting cardiac evaluation.',
 'Patient has family history of coronary artery disease. BP recorded at 155/95.',
 'Resolved', 'Urgent',
 DATE_SUB(NOW(), INTERVAL 7 DAY)),

-- Reference 2: InProgress
(2, 'REF-100002', 2, 3, 1, 3,
 'Persistent right knee pain after minor fall. X-ray inconclusive. Requesting orthopedic review.',
 'Patient reports pain score 7/10. No obvious fracture on X-ray but soft-tissue injury suspected.',
 'InProgress', 'Routine',
 DATE_SUB(NOW(), INTERVAL 3 DAY)),

-- Reference 3: Pending (just created)
(3, 'REF-100003', 3, 2, 1, 4,
 'Recurrent severe headaches and visual disturbances over 2 weeks. Requesting neurological assessment.',
 'Patient had one episode of transient blurred vision. No prior neurological history.',
 'Pending', 'Urgent',
 DATE_SUB(NOW(), INTERVAL 1 DAY));

-- ──────────────────────────────────────────────
-- 5. REFERENCE_STATUS_LOG  (append-only — full history for ref #1)
-- ──────────────────────────────────────────────
INSERT INTO reference_status_log
    (id, reference_id, status, changed_by_user_id, notes, changed_at)
VALUES
-- Reference 1 full lifecycle
(1,  1, 'Pending',    2, 'Reference created and submitted to Cardiology.',
     DATE_SUB(NOW(), INTERVAL 7 DAY)),
(2,  1, 'InProgress', 5, 'Cardiologist has reviewed referral and called patient for ECG.',
     DATE_SUB(NOW(), INTERVAL 5 DAY)),
(3,  1, 'Resolved',   5, 'ECG and stress test completed. Diagnosed stable angina. Prescription issued. Patient discharged back to GP.',
     DATE_SUB(NOW(), INTERVAL 2 DAY)),

-- Reference 2 lifecycle
(4,  2, 'Pending',    3, 'Reference created and submitted to Orthopedics.',
     DATE_SUB(NOW(), INTERVAL 3 DAY)),
(5,  2, 'InProgress', 6, 'Orthopedic team reviewed case. MRI scan scheduled.',
     DATE_SUB(NOW(), INTERVAL 1 DAY)),

-- Reference 3 initial
(6,  3, 'Pending',    2, 'Reference created and submitted to Neurology.',
     DATE_SUB(NOW(), INTERVAL 1 DAY));

-- ──────────────────────────────────────────────
-- 6. DOCUMENTS  (tied to reference #1)
-- ──────────────────────────────────────────────
INSERT INTO documents
    (id, reference_id, original_filename, storage_filename, storage_path,
     mimetype, file_size_bytes, uploaded_by_user_id, uploaded_at)
VALUES
(1, 1, 'ecg_report_john_doe.pdf',
    'seed-ecg-report-001.pdf',
    'uploads/seed-ecg-report-001.pdf',
    'application/pdf', 204800, 5,
    DATE_SUB(NOW(), INTERVAL 2 DAY)),

(2, 1, 'blood_pressure_chart.pdf',
    'seed-bp-chart-001.pdf',
    'uploads/seed-bp-chart-001.pdf',
    'application/pdf', 102400, 2,
    DATE_SUB(NOW(), INTERVAL 7 DAY));

-- ──────────────────────────────────────────────
-- 7. NOTIFICATIONS  (unread notifications for specialists)
-- ──────────────────────────────────────────────
INSERT INTO notifications (id, user_id, reference_id, message, is_read, created_at) VALUES
-- Cardiology specialist notified of ref #1 (now resolved/read)
(1, 5, 1,
 'New referral REF-100001 assigned to Cardiology — Patient: John Doe. Priority: Urgent.',
 TRUE,  DATE_SUB(NOW(), INTERVAL 7 DAY)),

-- Orthopedics specialist notified of ref #2 (unread)
(2, 6, 2,
 'New referral REF-100002 assigned to Orthopedics — Patient: Jane Smith. Priority: Routine.',
 FALSE, DATE_SUB(NOW(), INTERVAL 3 DAY)),

-- Neurology (no specialist user in seed — notify admin as fallback)
(3, 1, 3,
 'New referral REF-100003 requires attention in Neurology — Patient: Robert Mensah. Priority: Urgent.',
 FALSE, DATE_SUB(NOW(), INTERVAL 1 DAY)),

-- Doctor notified that ref #1 is resolved
(4, 2, 1,
 'Referral REF-100001 for John Doe has been marked Resolved by Cardiology.',
 FALSE, DATE_SUB(NOW(), INTERVAL 2 DAY));

-- ──────────────────────────────────────────────
-- 8. SESSION_AUDIT_LOG  (sample login events)
-- ──────────────────────────────────────────────
INSERT INTO session_audit_log (user_id, email, outcome, ip_address, logged_at) VALUES
(1, 'admin@refertrack.com',     'success', '127.0.0.1', DATE_SUB(NOW(), INTERVAL 8 DAY)),
(2, 'dr.ali@refertrack.com',    'success', '127.0.0.1', DATE_SUB(NOW(), INTERVAL 7 DAY)),
(NULL, 'unknown@mail.com',      'failed',  '127.0.0.1', DATE_SUB(NOW(), INTERVAL 6 DAY)),
(3, 'dr.chen@refertrack.com',   'success', '127.0.0.1', DATE_SUB(NOW(), INTERVAL 3 DAY)),
(4, 'reception@refertrack.com', 'success', '127.0.0.1', DATE_SUB(NOW(), INTERVAL 2 DAY)),
(5, 'cardio@refertrack.com',    'success', '127.0.0.1', DATE_SUB(NOW(), INTERVAL 1 DAY));
