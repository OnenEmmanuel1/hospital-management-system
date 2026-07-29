'use strict';
require('dotenv').config();

const express  = require('express');
const session  = require('express-session');
const path     = require('path');
const multer   = require('multer');
const fs       = require('fs');

const app  = express();
const PORT = process.env.PORT || 3000;

// ══════════════════════════════════════════════════════════════════
//  Upload directory setup
// ══════════════════════════════════════════════════════════════════
const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.join(__dirname, 'uploads');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// Multer — disk storage, UUID-based filenames, 10 MB limit
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename:    (_req, file, cb) => {
    const ext      = path.extname(file.originalname);
    const safeName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    cb(null, safeName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('File type not allowed. Accepted: PDF, JPEG, PNG, WEBP, DOC, DOCX'));
    }
  }
});

// Make the multer instance available to route handlers via app.locals
app.locals.upload = upload;

// ══════════════════════════════════════════════════════════════════
//  View engine
// ══════════════════════════════════════════════════════════════════
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ══════════════════════════════════════════════════════════════════
//  Core middleware
// ══════════════════════════════════════════════════════════════════
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Serve uploaded files (authenticated access only — see reference API for download ACL)
// app.use('/uploads', express.static(UPLOAD_DIR));

// ══════════════════════════════════════════════════════════════════
//  Session
// ══════════════════════════════════════════════════════════════════
app.use(session({
  secret:            process.env.SESSION_SECRET || 'refertrack_fallback_secret_change_in_production',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    secure:  false,                    // true if HTTPS in production
    maxAge:  24 * 60 * 60 * 1000      // 24 h
  }
}));

// Global session helper — makes `user` available in all EJS views
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  next();
});

// ══════════════════════════════════════════════════════════════════
//  Page (HTML-rendering) routes
// ══════════════════════════════════════════════════════════════════
const pageAuthRouter      = require('./routes/pages/auth');
const pageDashboardRouter = require('./routes/pages/dashboard');

app.use('/',          pageAuthRouter);
app.use('/dashboard', pageDashboardRouter);

// ══════════════════════════════════════════════════════════════════
//  JSON API routes
// ══════════════════════════════════════════════════════════════════
const apiAuthRouter          = require('./routes/api/auth');
const apiReferencesRouter    = require('./routes/api/references');
const apiPatientsRouter      = require('./routes/api/patients');
const apiUsersRouter         = require('./routes/api/users');
const apiNotificationsRouter = require('./routes/api/notifications');
const apiReportsRouter       = require('./routes/api/reports');

app.use('/api/auth',          apiAuthRouter);
app.use('/api/references',    apiReferencesRouter);
app.use('/api/patients',      apiPatientsRouter);
app.use('/api/users',         apiUsersRouter);
app.use('/api/notifications', apiNotificationsRouter);
app.use('/api/reports',       apiReportsRouter);

// ══════════════════════════════════════════════════════════════════
//  404 catch-all
// ══════════════════════════════════════════════════════════════════
app.use((req, res) => {
  if (req.originalUrl.startsWith('/api')) {
    return res.status(404).json({ error: 'Endpoint not found.' });
  }
  return res.status(404).render('login', {
    error:   'Page not found.',
    success: null
  });
});

// ══════════════════════════════════════════════════════════════════
//  Global error handler
// ══════════════════════════════════════════════════════════════════
app.use((err, req, res, _next) => {
  console.error('Unhandled error:', err);
  if (req.originalUrl.startsWith('/api')) {
    return res.status(500).json({ error: 'Internal server error.' });
  }
  return res.status(500).render('login', {
    error:   'An unexpected server error occurred.',
    success: null
  });
});

// ══════════════════════════════════════════════════════════════════
//  Start
// ══════════════════════════════════════════════════════════════════
app.listen(PORT, () => {
  console.log(`\n  ╔═══════════════════════════════════════╗`);
  console.log(`  ║  ReferTrack is running on port ${PORT}   ║`);
  console.log(`  ║  http://localhost:${PORT}                 ║`);
  console.log(`  ╚═══════════════════════════════════════╝\n`);
});

module.exports = app; // for smoke tests
