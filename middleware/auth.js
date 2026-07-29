'use strict';
/**
 * middleware/auth.js
 * ──────────────────────────────────────────────────────────────
 *  ReferTrack — Authentication & Role-Based Access Control
 *  Roles: admin | doctor | receptionist | specialist
 * ──────────────────────────────────────────────────────────────
 */

/**
 * Determine if request expects a JSON response (API call) or HTML page.
 */
function isApiRequest(req) {
  return (
    req.originalUrl.startsWith('/api') ||
    req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json'))
  );
}

/**
 * Require an active session. Redirect to /login for page requests,
 * return 401 JSON for API requests.
 */
function requireLogin(req, res, next) {
  if (req.session && req.session.user) {
    return next();
  }
  if (isApiRequest(req)) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  return res.redirect('/login');
}

/**
 * Restrict to one or more roles.
 * Usage: requireRoles('admin', 'doctor')
 * Role names are case-insensitive.
 */
function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      if (isApiRequest(req)) {
        return res.status(401).json({ error: 'Authentication required. Please log in.' });
      }
      return res.redirect('/login');
    }

    const userRole        = (req.session.user.role || '').toLowerCase();
    const normalizedAllow = allowedRoles.map(r => r.toLowerCase());

    if (normalizedAllow.includes(userRole)) {
      return next();
    }

    if (isApiRequest(req)) {
      return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
    }

    return res.redirect('/dashboard?error=unauthorized');
  };
}

module.exports = { requireLogin, requireRoles, isApiRequest };
