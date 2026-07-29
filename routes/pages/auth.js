'use strict';
/**
 * routes/pages/auth.js
 * GET /        → redirect to /login
 * GET /login   → render login page
 * GET /logout  → destroy session and redirect
 */

const express = require('express');
const router  = express.Router();

// Landing → login
router.get('/', (req, res) => {
  if (req.session && req.session.user) {
    return res.redirect('/dashboard');
  }
  return res.redirect('/login');
});

// Login page
router.get('/login', (req, res) => {
  if (req.session && req.session.user) {
    return res.redirect('/dashboard');
  }
  return res.render('login', {
    error:   req.query.error   || null,
    success: req.query.success || null
  });
});

// Logout
router.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    return res.redirect('/login?success=You+have+been+logged+out+successfully.');
  });
});

module.exports = router;
