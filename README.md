# ReferTrack

**Hospital Reference (Referral) Management System**

A production-ready full-stack web application for managing clinical referrals across hospital departments. Built with Node.js + Express.js + EJS + MySQL.

---

## 🏗️ Architecture

- **Three-tier**: Presentation (EJS views) → Business Logic (engine/hrefEngine.js) → Data (MySQL)
- **Roles**: Admin · Doctor · Receptionist · Specialist
- **Pattern**: Route handlers are thin — all business logic lives in `engine/hrefEngine.js`

---

## 📁 Folder Structure

```
.
├── config/          # DB connection pool
├── engine/
│   └── hrefEngine.js     # All business logic (reference lifecycle, audit, notifications)
├── middleware/
│   ├── auth.js           # requireLogin, requireRoles
│   └── audit.js          # legacy audit middleware
├── public/
│   ├── css/href-style.css    # Flat design system (href-* prefix)
│   └── js/href-app.js        # Client-side JS (notifications, sidebar)
├── routes/
│   ├── api/              # JSON API routes
│   │   ├── auth.js
│   │   ├── references.js
│   │   ├── patients.js
│   │   ├── users.js
│   │   ├── notifications.js
│   │   └── reports.js
│   └── pages/            # HTML page-rendering routes
│       ├── auth.js
│       └── dashboard.js
├── uploads/              # Multer disk storage for documents
├── views/
│   ├── partials/
│   │   ├── header.ejs
│   │   ├── footer.ejs
│   │   ├── sidebar.ejs   # Role-aware navigation
│   │   ├── navbar.ejs    # Topbar with notification bell
│   │   └── status-pill.ejs
│   ├── login.ejs
│   └── dashboard/
│       ├── overview.ejs       # Role-specific dashboards
│       ├── patients.ejs
│       ├── references.ejs
│       ├── reference-detail.ejs
│       ├── reference-new.ejs
│       ├── users.ejs
│       └── reports.ejs
├── schema.sql        # Full database schema
├── seed.sql          # Demo data
├── server.js         # Express app entry point
├── package.json
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── smoke_test.js
```

---

## 🚀 Quick Start (Local)

### Prerequisites
- Node.js 18+
- MySQL 8.0+ running locally

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
```bash
cp .env.example .env
# Edit .env — set DB_PASSWORD, SESSION_SECRET
```

### 3. Set up the database
```bash
mysql -u root -p < schema.sql
mysql -u root -p < seed.sql
```

### 4. Run the app
```bash
npm start
# → http://localhost:3000
```

---

## 🐳 Docker Compose (recommended)

```bash
# Copy and configure
cp .env.example .env

# Start both services (MySQL + App)
docker compose up -d

# App will be available at http://localhost:3000
# MySQL will auto-initialise with schema.sql + seed.sql
```

---

## 🔑 Default Test Credentials

| Role | Email | Password |
|------|-------|----------|
| **Admin** | admin@refertrack.com | admin123 |
| **Doctor** | dr.ali@refertrack.com | doctor123 |
| **Doctor** | dr.chen@refertrack.com | doctor123 |
| **Receptionist** | reception@refertrack.com | recep123 |
| **Specialist** (Cardiology) | cardio@refertrack.com | spec123 |
| **Specialist** (Orthopedics) | ortho@refertrack.com | spec123 |

---

## 📋 Core Modules

| Module | Description |
|--------|-------------|
| **Authentication** | bcrypt login, express-session, session audit log |
| **Patient Management** | Registration, search, duplicate detection |
| **Reference Creation** | Doctor creates referral → status=Pending → notification sent |
| **Reference Tracking** | Specialists view/act on assigned referrals; doctors track their own |
| **Status Audit Log** | Append-only `reference_status_log` — full lifecycle history preserved |
| **Document Management** | multer disk upload; ACL-enforced download |
| **Notifications** | In-app alerts with 30-second polling; mark read/unread |
| **Reports** (Admin) | Turnaround time, departmental workload, referral patterns + CSV export |

---

## 🩺 Reference Status Flow

```
Pending → InProgress → Resolved
       ↘             ↗
        Rejected
```

Status changes are **always appended** to `reference_status_log` — the table is write-only (no updates). This provides a complete, tamper-evident audit trail.

---

## 🔒 Role Permissions Summary

| Page / Action | Admin | Doctor | Receptionist | Specialist |
|---|:---:|:---:|:---:|:---:|
| Register Patient | ✓ | ✓ | ✓ | — |
| View All Patients | ✓ | ✓ | ✓ | — |
| Create Referral | ✓ | ✓ | — | — |
| View All Referrals | ✓ | Own | Read-only | Own dept |
| Update Status | ✓ | — | — | Own dept |
| Upload Documents | ✓ | Own | — | Own dept |
| Download Documents | ✓ | Own | — | Own dept |
| Manage Users | ✓ | — | — | — |
| Reports & Export | ✓ | — | — | — |

---

## 🗄️ Database Schema

6 core tables + 2 supporting:

- `departments` — hospital departments
- `users` — staff accounts (4 roles)
- `patients` — data subjects (no login)
- `references_table` — the referral record
- `reference_status_log` — **append-only** audit trail
- `documents` — file metadata (disk storage via multer)
- `notifications` — in-app alerts per user
- `session_audit_log` — login/logout audit events
