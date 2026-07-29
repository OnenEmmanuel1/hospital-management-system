'use strict';
/**
 * smoke_test.js — ReferTrack
 * Quick verification that all modules load without errors and
 * route structure is as expected.
 *
 * Run: node smoke_test.js
 * (Does NOT require a running MySQL — tests module loading only)
 */

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failed++;
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}

// ──────────────────────────────────────────────
console.log('\n═══ ReferTrack Smoke Tests ═══\n');

// 1. Engine module loads
console.log('[ Engine ]');
test('hrefEngine.js loads without errors', () => {
  const engine = require('./engine/hrefEngine');
  assert(typeof engine.createReference        === 'function', 'createReference not exported');
  assert(typeof engine.updateReferenceStatus  === 'function', 'updateReferenceStatus not exported');
  assert(typeof engine.getStatusHistory       === 'function', 'getStatusHistory not exported');
  assert(typeof engine.getDocumentsForReference === 'function', 'getDocumentsForReference not exported');
  assert(typeof engine.canAccessDocument      === 'function', 'canAccessDocument not exported');
  assert(typeof engine.triggerNotification    === 'function', 'triggerNotification not exported');
  assert(typeof engine.logSessionEvent        === 'function', 'logSessionEvent not exported');
  assert(typeof engine.computeTurnaroundTime  === 'function', 'computeTurnaroundTime not exported');
  assert(typeof engine.generateReferenceNumber === 'function', 'generateReferenceNumber not exported');
  assert(typeof engine.generatePatientUniqueId === 'function', 'generatePatientUniqueId not exported');
  assert(typeof engine.searchPatients         === 'function', 'searchPatients not exported');
  assert(typeof engine.getUnreadNotificationCount === 'function', 'getUnreadNotificationCount not exported');
});

// 2. Turnaround time computation
console.log('\n[ Business Logic ]');
test('computeTurnaroundTime — 2 days 5 hours', () => {
  const { computeTurnaroundTime } = require('./engine/hrefEngine');
  const start = new Date('2026-01-01T10:00:00Z');
  const end   = new Date('2026-01-03T15:30:00Z');
  const result = computeTurnaroundTime(start, end);
  assert(result.includes('2d'), `Expected "2d" in "${result}"`);
  assert(result.includes('5h'), `Expected "5h" in "${result}"`);
});

test('computeTurnaroundTime — same time = "< 1m"', () => {
  const { computeTurnaroundTime } = require('./engine/hrefEngine');
  const d = new Date();
  const result = computeTurnaroundTime(d, d);
  assert(result === '< 1m', `Expected "< 1m", got "${result}"`);
});

// 3. Middleware loads
console.log('\n[ Middleware ]');
test('auth middleware exports requireLogin and requireRoles', () => {
  const auth = require('./middleware/auth');
  assert(typeof auth.requireLogin  === 'function', 'requireLogin missing');
  assert(typeof auth.requireRoles  === 'function', 'requireRoles missing');
  assert(typeof auth.isApiRequest  === 'function', 'isApiRequest missing');
});

test('requireRoles returns middleware function', () => {
  const { requireRoles } = require('./middleware/auth');
  const mw = requireRoles('admin', 'doctor');
  assert(typeof mw === 'function', 'Expected a middleware function');
});

// 4. API routes load
console.log('\n[ API Routes ]');
const apiRoutes = [
  ['routes/api/auth',          '/api/auth'],
  ['routes/api/references',    '/api/references'],
  ['routes/api/patients',      '/api/patients'],
  ['routes/api/users',         '/api/users'],
  ['routes/api/notifications', '/api/notifications'],
  ['routes/api/reports',       '/api/reports'],
];

apiRoutes.forEach(([mod, path]) => {
  test(`${path} router loads`, () => {
    const router = require(`./${mod}`);
    assert(router && typeof router === 'function', `${mod} did not export an Express router`);
  });
});

// 5. Page routes load
console.log('\n[ Page Routes ]');
const pageRoutes = [
  ['routes/pages/auth',      '/'],
  ['routes/pages/dashboard', '/dashboard'],
];

pageRoutes.forEach(([mod, path]) => {
  test(`${path} page router loads`, () => {
    const router = require(`./${mod}`);
    assert(router && typeof router === 'function', `${mod} did not export an Express router`);
  });
});

// 6. Views directory structure
console.log('\n[ Views ]');
const fs   = require('fs');
const path = require('path');

const expectedViews = [
  'views/login.ejs',
  'views/partials/header.ejs',
  'views/partials/footer.ejs',
  'views/partials/sidebar.ejs',
  'views/partials/navbar.ejs',
  'views/partials/status-pill.ejs',
  'views/dashboard/overview.ejs',
  'views/dashboard/patients.ejs',
  'views/dashboard/references.ejs',
  'views/dashboard/reference-detail.ejs',
  'views/dashboard/reference-new.ejs',
  'views/dashboard/users.ejs',
  'views/dashboard/reports.ejs',
];

expectedViews.forEach(viewPath => {
  test(`${viewPath} exists`, () => {
    const full = path.join(__dirname, viewPath);
    assert(fs.existsSync(full), `View file not found: ${viewPath}`);
  });
});

// 7. SQL files exist and are non-empty
console.log('\n[ SQL Files ]');
['schema.sql', 'seed.sql'].forEach(file => {
  test(`${file} exists and is non-empty`, () => {
    const full = path.join(__dirname, file);
    assert(fs.existsSync(full), `${file} not found`);
    const size = fs.statSync(full).size;
    assert(size > 100, `${file} seems too small (${size} bytes)`);
  });
});

// 8. Schema has required tables
test('schema.sql contains all 8 required tables', () => {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const tables = ['departments', 'users', 'patients', 'references_table',
                  'reference_status_log', 'documents', 'notifications', 'session_audit_log'];
  tables.forEach(t => assert(sql.includes(t), `Table "${t}" missing from schema.sql`));
});

// 9. Seed has all roles
test('seed.sql seeds all four roles', () => {
  const sql = fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8');
  ['admin', 'doctor', 'receptionist', 'specialist'].forEach(role => {
    assert(sql.includes(`'${role}'`), `Role "${role}" not found in seed.sql`);
  });
});

// 10. CSS and JS public assets
console.log('\n[ Static Assets ]');
test('public/css/href-style.css exists', () => {
  assert(fs.existsSync(path.join(__dirname, 'public/css/href-style.css')), 'CSS file missing');
});
test('public/js/href-app.js exists', () => {
  assert(fs.existsSync(path.join(__dirname, 'public/js/href-app.js')), 'JS file missing');
});
test('CSS uses href-* prefix (not hms-*)', () => {
  const css = fs.readFileSync(path.join(__dirname, 'public/css/href-style.css'), 'utf8');
  assert(css.includes('.href-'), 'CSS does not contain href-* classes');
  assert(!css.includes('linear-gradient') && !css.includes('radial-gradient'), 'CSS contains gradients (not allowed)');
});
test('CSS contains all 4 status colors', () => {
  const css = fs.readFileSync(path.join(__dirname, 'public/css/href-style.css'), 'utf8');
  ['href-status-Pending', 'href-status-InProgress', 'href-status-Resolved', 'href-status-Rejected'].forEach(cls => {
    assert(css.includes(cls), `Status class "${cls}" missing from CSS`);
  });
});

// ──────────────────────────────────────────────
console.log(`\n═══ Results: ${passed} passed · ${failed} failed ═══\n`);
if (failed > 0) process.exit(1);
