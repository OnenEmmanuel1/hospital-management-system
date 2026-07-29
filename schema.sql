-- ============================================================
--  ReferTrack — Hospital Reference Management System
--  Schema v1.0  (MySQL 8+)
--  Run this file first, then seed.sql
-- ============================================================

CREATE DATABASE IF NOT EXISTS refertrack
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE refertrack;

-- ──────────────────────────────────────────────
-- Drop in dependency order (child tables first)
-- ──────────────────────────────────────────────
DROP TABLE IF EXISTS session_audit_log;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS documents;
DROP TABLE IF EXISTS reference_status_log;
DROP TABLE IF EXISTS references_table;
DROP TABLE IF EXISTS patients;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS departments;

-- ──────────────────────────────────────────────
-- 1. DEPARTMENTS
-- ──────────────────────────────────────────────
CREATE TABLE departments (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(100) NOT NULL UNIQUE,
    description VARCHAR(255) NULL,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ──────────────────────────────────────────────
-- 2. USERS  (staff — patients are NOT login actors)
-- ──────────────────────────────────────────────
CREATE TABLE users (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role          ENUM('admin','doctor','receptionist','specialist') NOT NULL,
    department_id INT NULL,
    is_active     BOOLEAN DEFAULT TRUE,
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ──────────────────────────────────────────────
-- 3. PATIENTS  (data subjects — no login)
-- ──────────────────────────────────────────────
CREATE TABLE patients (
    id               INT AUTO_INCREMENT PRIMARY KEY,
    patient_unique_id VARCHAR(20) NOT NULL UNIQUE,
    name             VARCHAR(100) NOT NULL,
    dob              DATE NOT NULL,
    gender           ENUM('Male','Female','Other') NOT NULL,
    contact_info     VARCHAR(150) NOT NULL,
    address          TEXT NOT NULL,
    registered_by    INT NULL,          -- user_id of receptionist/doctor
    created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (registered_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ──────────────────────────────────────────────
-- 4. REFERENCES_TABLE  (core referral record)
-- ──────────────────────────────────────────────
CREATE TABLE references_table (
    id                       INT AUTO_INCREMENT PRIMARY KEY,
    reference_number         VARCHAR(20) NOT NULL UNIQUE,
    patient_id               INT NOT NULL,
    created_by_user_id       INT NOT NULL,          -- doctor who initiated
    source_department_id     INT NOT NULL,
    destination_department_id INT NOT NULL,
    reason                   TEXT NOT NULL,
    notes                    TEXT NULL,
    current_status           ENUM('Pending','InProgress','Resolved','Rejected')
                             NOT NULL DEFAULT 'Pending',
    priority                 ENUM('Routine','Urgent','Emergency') NOT NULL DEFAULT 'Routine',
    created_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at               TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (patient_id)               REFERENCES patients(id)    ON DELETE CASCADE,
    FOREIGN KEY (created_by_user_id)       REFERENCES users(id)       ON DELETE RESTRICT,
    FOREIGN KEY (source_department_id)     REFERENCES departments(id) ON DELETE RESTRICT,
    FOREIGN KEY (destination_department_id) REFERENCES departments(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ──────────────────────────────────────────────
-- 5. REFERENCE_STATUS_LOG  (append-only audit trail)
-- ──────────────────────────────────────────────
CREATE TABLE reference_status_log (
    id                INT AUTO_INCREMENT PRIMARY KEY,
    reference_id      INT NOT NULL,
    status            ENUM('Pending','InProgress','Resolved','Rejected') NOT NULL,
    changed_by_user_id INT NOT NULL,
    notes             TEXT NULL,
    changed_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (reference_id)       REFERENCES references_table(id) ON DELETE CASCADE,
    FOREIGN KEY (changed_by_user_id) REFERENCES users(id)            ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ──────────────────────────────────────────────
-- 6. DOCUMENTS  (supporting clinical files)
-- ──────────────────────────────────────────────
CREATE TABLE documents (
    id                 INT AUTO_INCREMENT PRIMARY KEY,
    reference_id       INT NOT NULL,
    original_filename  VARCHAR(255) NOT NULL,
    storage_filename   VARCHAR(255) NOT NULL,   -- multer disk filename (UUID-based)
    storage_path       VARCHAR(500) NOT NULL,   -- relative path on server disk
    mimetype           VARCHAR(100) NULL,
    file_size_bytes    INT NULL,
    uploaded_by_user_id INT NOT NULL,
    uploaded_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (reference_id)        REFERENCES references_table(id) ON DELETE CASCADE,
    FOREIGN KEY (uploaded_by_user_id) REFERENCES users(id)            ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ──────────────────────────────────────────────
-- 7. NOTIFICATIONS  (in-app, per user)
-- ──────────────────────────────────────────────
CREATE TABLE notifications (
    id           INT AUTO_INCREMENT PRIMARY KEY,
    user_id      INT NOT NULL,
    reference_id INT NULL,          -- which referral this pertains to (nullable)
    message      TEXT NOT NULL,
    is_read      BOOLEAN DEFAULT FALSE,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id)      REFERENCES users(id)            ON DELETE CASCADE,
    FOREIGN KEY (reference_id) REFERENCES references_table(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ──────────────────────────────────────────────
-- 8. SESSION_AUDIT_LOG  (login/logout events)
-- ──────────────────────────────────────────────
CREATE TABLE session_audit_log (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    user_id    INT NULL,               -- null on failed login (unknown user)
    email      VARCHAR(150) NOT NULL,
    outcome    ENUM('success','failed') NOT NULL,
    ip_address VARCHAR(45) NULL,
    user_agent VARCHAR(300) NULL,
    logged_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ──────────────────────────────────────────────
-- Useful indexes for query performance
-- ──────────────────────────────────────────────
CREATE INDEX idx_ref_status       ON references_table(current_status);
CREATE INDEX idx_ref_dest_dept    ON references_table(destination_department_id);
CREATE INDEX idx_ref_created_by   ON references_table(created_by_user_id);
CREATE INDEX idx_ref_patient      ON references_table(patient_id);
CREATE INDEX idx_log_reference_id ON reference_status_log(reference_id);
CREATE INDEX idx_notif_user       ON notifications(user_id, is_read);
CREATE INDEX idx_doc_reference    ON documents(reference_id);
