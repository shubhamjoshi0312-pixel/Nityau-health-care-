export const ADMIN_DASHBOARD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

export const ADMIN_DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>NityaAyu Healthcare — Admin Operations Dashboard</title>
  <link rel="stylesheet" href="/admin/styles.css" />
  <script src="/admin/app.js" defer></script>
</head>
<body>
  <header class="topbar">
    <div class="topbar-brand">
      <span class="brand-badge">NityaAyu</span>
      <div>
        <h1 class="topbar-title">Clinical &amp; Home-Care Operations</h1>
        <p class="topbar-subtitle">Phase 10B Same-Origin Admin Web Foundation</p>
      </div>
    </div>
    <div id="session-bar" class="session-bar hidden">
      <div class="session-identity">
        <span id="session-user-name" class="session-name"></span>
        <span id="session-user-role" class="role-badge"></span>
      </div>
      <button type="button" id="refresh-current-btn" class="btn btn-secondary">Refresh</button>
      <button type="button" id="logout-btn" class="btn btn-danger">Sign Out</button>
    </div>
  </header>

  <main class="container">
    <div id="global-status-banner" class="status-banner hidden" role="status" aria-live="polite"></div>

    <!-- SCREEN 1: ADMIN LOGIN -->
    <section id="login-view" class="card login-card" aria-labelledby="login-heading">
      <h2 id="login-heading" class="section-title">Admin Operations Sign In</h2>
      <p class="section-note">
        Authorized for <strong>SUPER_ADMIN</strong>, <strong>OPERATIONS_ADMIN</strong>,
        <strong>CLINICAL_ADMIN</strong>, and <strong>SUPPORT_ADMIN</strong> accounts only.
        Authentication uses HttpOnly SameSite=Strict session cookies and CSRF double-submit protection.
      </p>
      <form id="login-form" novalidate>
        <div class="form-group">
          <label for="login-mobile">10-Digit Mobile Number</label>
          <input
            id="login-mobile"
            name="mobile"
            type="tel"
            inputmode="numeric"
            maxlength="10"
            autocomplete="username"
            placeholder="e.g. 9876543210"
            required
          />
        </div>
        <div class="form-group">
          <label for="login-password">Password</label>
          <input
            id="login-password"
            name="password"
            type="password"
            autocomplete="current-password"
            placeholder="Minimum 8 characters"
            required
          />
        </div>
        <div id="login-error" class="inline-alert inline-alert-error hidden" role="alert"></div>
        <button type="submit" id="login-submit-btn" class="btn btn-primary btn-block">
          Sign In to Admin Console
        </button>
      </form>
    </section>

    <!-- AUTHENTICATED APPLICATION SHELL -->
    <div id="app-shell" class="hidden">
      <nav class="nav-tabs" aria-label="Admin Operations Navigation">
        <button type="button" class="nav-tab active" data-screen="overview">1. Overview</button>
        <button type="button" class="nav-tab" data-screen="bookings">2. Booking Queue</button>
        <button type="button" class="nav-tab" data-screen="booking-detail">3. Booking &amp; Dispatch</button>
        <button type="button" class="nav-tab" data-screen="users">4. User Directory</button>
        <button type="button" id="nav-tab-audit" class="nav-tab" data-screen="audit-logs">5. Audit Logs</button>
      </nav>

      <!-- SCREEN 2: OVERVIEW -->
      <section id="screen-overview" class="screen-panel" aria-labelledby="overview-heading">
        <div class="section-header">
          <div>
            <h2 id="overview-heading" class="section-title">Real-Time Operations Overview</h2>
            <p class="section-note">
              Displays live totals and recent records strictly from implemented Phase 10A/health endpoints.
            </p>
          </div>
        </div>
        <div id="overview-metrics" class="metrics-grid"></div>
        <div class="card">
          <h3 class="subsection-title">Recent Home-Care Bookings (Latest 5)</h3>
          <div id="overview-recent-bookings" class="table-responsive"></div>
        </div>
      </section>

      <!-- SCREEN 3: HOME-CARE BOOKING QUEUE -->
      <section id="screen-bookings" class="screen-panel hidden" aria-labelledby="bookings-heading">
        <div class="section-header">
          <div>
            <h2 id="bookings-heading" class="section-title">Home-Care Booking Queue</h2>
            <p class="section-note">Bounded pagination (limit/offset) and validated operational filters.</p>
          </div>
        </div>

        <form id="bookings-filter-form" class="card filter-grid" novalidate>
          <div class="form-group">
            <label for="filter-booking-status">Status</label>
            <select id="filter-booking-status" name="status">
              <option value="">All Statuses</option>
              <option value="PENDING_ASSIGNMENT">PENDING_ASSIGNMENT</option>
              <option value="ASSIGNED">ASSIGNED</option>
              <option value="IN_PROGRESS">IN_PROGRESS</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
          <div class="form-group">
            <label for="filter-booking-service">Service Type</label>
            <select id="filter-booking-service" name="serviceType">
              <option value="">All Services</option>
              <option value="GDA">GDA</option>
              <option value="STAFF_NURSE">STAFF_NURSE</option>
              <option value="CRITICAL_CARE_NURSE">CRITICAL_CARE_NURSE</option>
              <option value="ICU_NURSE">ICU_NURSE</option>
              <option value="PHYSIOTHERAPY">PHYSIOTHERAPY</option>
            </select>
          </div>
          <div class="form-group">
            <label for="filter-booking-shift">Shift Type</label>
            <select id="filter-booking-shift" name="shiftType">
              <option value="">All Shifts</option>
              <option value="MORNING">MORNING</option>
              <option value="AFTERNOON">AFTERNOON</option>
              <option value="NIGHT">NIGHT</option>
            </select>
          </div>
          <div class="form-group">
            <label for="filter-booking-date">Service Date (YYYY-MM-DD)</label>
            <input id="filter-booking-date" name="serviceDate" type="date" />
          </div>
          <div class="form-group">
            <label for="filter-booking-pincode">Pincode (6 digits)</label>
            <input id="filter-booking-pincode" name="pincode" type="text" inputmode="numeric" maxlength="6" placeholder="321611" />
          </div>
          <div class="form-group">
            <label for="filter-booking-limit">Page Size</label>
            <select id="filter-booking-limit" name="limit">
              <option value="10">10 per page</option>
              <option value="20" selected>20 per page</option>
              <option value="50">50 per page</option>
            </select>
          </div>
          <div class="filter-actions">
            <button type="submit" class="btn btn-primary">Apply Filters</button>
            <button type="button" id="reset-booking-filters-btn" class="btn btn-secondary">Reset</button>
          </div>
        </form>

        <div id="bookings-filter-error" class="inline-alert inline-alert-error hidden" role="alert"></div>

        <div class="card">
          <div id="bookings-list-container" class="table-responsive"></div>
          <div class="pagination-bar">
            <button type="button" id="bookings-prev-btn" class="btn btn-secondary">Previous</button>
            <span id="bookings-page-info" class="pagination-info">Page 1</span>
            <button type="button" id="bookings-next-btn" class="btn btn-secondary">Next</button>
          </div>
        </div>
      </section>

      <!-- SCREEN 4: BOOKING DETAIL & DISPATCH WORKFLOW -->
      <section id="screen-booking-detail" class="screen-panel hidden" aria-labelledby="booking-detail-heading">
        <div class="section-header">
          <div>
            <h2 id="booking-detail-heading" class="section-title">Booking Detail &amp; Staff Dispatch</h2>
            <p class="section-note">Inspect full booking record, evaluate eligible staff candidates, and dispatch assignments.</p>
          </div>
        </div>

        <form id="booking-lookup-form" class="card lookup-bar" novalidate>
          <div class="form-group lookup-input-group">
            <label for="lookup-booking-id">Booking UUID</label>
            <input id="lookup-booking-id" type="text" placeholder="Enter Booking UUID or select from Queue" required />
          </div>
          <button type="submit" class="btn btn-primary">Load Booking</button>
        </form>

        <div id="booking-detail-feedback" class="inline-alert hidden" role="status"></div>
        <div id="booking-detail-content" class="detail-grid"></div>
      </section>

      <!-- SCREEN 5: USER DIRECTORY & ACCOUNT STATUS MANAGEMENT -->
      <section id="screen-users" class="screen-panel hidden" aria-labelledby="users-heading">
        <div class="section-header">
          <div>
            <h2 id="users-heading" class="section-title">User Directory &amp; Status Governance</h2>
            <p class="section-note">Inspect accounts and perform audited status transitions.</p>
          </div>
        </div>

        <!-- SUPER_ADMIN ONLY: Create User Form -->
        <div id="create-user-card" class="card hidden">
          <h3 class="subsection-title">Provision Staff / Admin Account (SUPER_ADMIN Only)</h3>
          <form id="create-user-form" class="filter-grid" novalidate>
            <div class="form-group">
              <label for="new-user-name">Full Name</label>
              <input id="new-user-name" type="text" placeholder="Full Name" required />
            </div>
            <div class="form-group">
              <label for="new-user-mobile">10-Digit Mobile</label>
              <input id="new-user-mobile" type="tel" inputmode="numeric" maxlength="10" placeholder="9876543210" required />
            </div>
            <div class="form-group">
              <label for="new-user-role">Role</label>
              <select id="new-user-role" required>
                <option value="OPERATIONS_ADMIN">OPERATIONS_ADMIN</option>
                <option value="CLINICAL_ADMIN">CLINICAL_ADMIN</option>
                <option value="SUPPORT_ADMIN">SUPPORT_ADMIN</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                <option value="STAFF_NURSE">STAFF_NURSE</option>
                <option value="GDA">GDA</option>
                <option value="CRITICAL_CARE_NURSE">CRITICAL_CARE_NURSE</option>
                <option value="ICU_NURSE">ICU_NURSE</option>
                <option value="DOCTOR">DOCTOR</option>
                <option value="PHYSIOTHERAPIST">PHYSIOTHERAPIST</option>
                <option value="PATIENT">PATIENT</option>
              </select>
            </div>
            <div class="form-group">
              <label for="new-user-password">Initial Password</label>
              <input id="new-user-password" type="password" placeholder="Min 8 characters" required />
            </div>
            <div class="filter-actions">
              <button type="submit" class="btn btn-primary">Create Account</button>
            </div>
          </form>
          <div id="create-user-feedback" class="inline-alert hidden" role="status"></div>
        </div>

        <form id="users-filter-form" class="card filter-grid" novalidate>
          <div class="form-group">
            <label for="filter-user-role">Role</label>
            <select id="filter-user-role">
              <option value="">All Roles</option>
              <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              <option value="OPERATIONS_ADMIN">OPERATIONS_ADMIN</option>
              <option value="CLINICAL_ADMIN">CLINICAL_ADMIN</option>
              <option value="SUPPORT_ADMIN">SUPPORT_ADMIN</option>
              <option value="STAFF_NURSE">STAFF_NURSE</option>
              <option value="GDA">GDA</option>
              <option value="CRITICAL_CARE_NURSE">CRITICAL_CARE_NURSE</option>
              <option value="ICU_NURSE">ICU_NURSE</option>
              <option value="DOCTOR">DOCTOR</option>
              <option value="PHYSIOTHERAPIST">PHYSIOTHERAPIST</option>
              <option value="PATIENT">PATIENT</option>
            </select>
          </div>
          <div class="form-group">
            <label for="filter-user-active">Account Status</label>
            <select id="filter-user-active">
              <option value="">All Accounts</option>
              <option value="true">Active Only</option>
              <option value="false">Inactive / Suspended</option>
            </select>
          </div>
          <div class="form-group">
            <label for="filter-user-limit">Page Size</label>
            <select id="filter-user-limit">
              <option value="10">10 per page</option>
              <option value="20" selected>20 per page</option>
              <option value="50">50 per page</option>
            </select>
          </div>
          <div class="filter-actions">
            <button type="submit" class="btn btn-primary">Filter Users</button>
            <button type="button" id="reset-user-filters-btn" class="btn btn-secondary">Reset</button>
          </div>
        </form>

        <div id="users-status-feedback" class="inline-alert hidden" role="status"></div>

        <div class="card">
          <div id="users-list-container" class="table-responsive"></div>
          <div class="pagination-bar">
            <button type="button" id="users-prev-btn" class="btn btn-secondary">Previous</button>
            <span id="users-page-info" class="pagination-info">Page 1</span>
            <button type="button" id="users-next-btn" class="btn btn-secondary">Next</button>
          </div>
        </div>
      </section>

      <!-- SCREEN 6: AUDIT-LOG VIEWER -->
      <section id="screen-audit-logs" class="screen-panel hidden" aria-labelledby="audit-heading">
        <div class="section-header">
          <div>
            <h2 id="audit-heading" class="section-title">Immutable Security &amp; Governance Audit Logs</h2>
            <p class="section-note">Restricted to SUPER_ADMIN, OPERATIONS_ADMIN, and CLINICAL_ADMIN.</p>
          </div>
        </div>

        <form id="audit-filter-form" class="card filter-grid" novalidate>
          <div class="form-group">
            <label for="filter-audit-action">Action</label>
            <input id="filter-audit-action" type="text" maxlength="120" placeholder="e.g. USER_STATUS_CHANGED" />
          </div>
          <div class="form-group">
            <label for="filter-audit-resource">Resource Type</label>
            <input id="filter-audit-resource" type="text" maxlength="120" placeholder="e.g. User, HomeCareBooking" />
          </div>
          <div class="form-group">
            <label for="filter-audit-actor">Actor ID</label>
            <input id="filter-audit-actor" type="text" placeholder="Optional Actor ID" />
          </div>
          <div class="form-group">
            <label for="filter-audit-target">Resource ID</label>
            <input id="filter-audit-target" type="text" placeholder="Optional Resource ID" />
          </div>
          <div class="form-group">
            <label for="filter-audit-limit">Page Size</label>
            <select id="filter-audit-limit">
              <option value="10">10 per page</option>
              <option value="20" selected>20 per page</option>
              <option value="50">50 per page</option>
            </select>
          </div>
          <div class="filter-actions">
            <button type="submit" class="btn btn-primary">Filter Audit Logs</button>
            <button type="button" id="reset-audit-filters-btn" class="btn btn-secondary">Reset</button>
          </div>
        </form>

        <div id="audit-feedback" class="inline-alert hidden" role="status"></div>

        <div class="card">
          <div id="audit-list-container" class="table-responsive"></div>
          <div class="pagination-bar">
            <button type="button" id="audit-prev-btn" class="btn btn-secondary">Previous</button>
            <span id="audit-page-info" class="pagination-info">Page 1</span>
            <button type="button" id="audit-next-btn" class="btn btn-secondary">Next</button>
          </div>
        </div>
      </section>
    </div>
  </main>
</body>
</html>
`;

export const ADMIN_DASHBOARD_CSS = `:root {
  --bg-page: #f4f7f9;
  --bg-surface: #ffffff;
  --text-primary: #0f172a;
  --text-secondary: #475569;
  --border-color: #cbd5e1;
  --brand-primary: #0f766e;
  --brand-primary-hover: #115e59;
  --danger: #b91c1c;
  --danger-bg: #fef2f2;
  --warning-bg: #fffbeb;
  --warning-text: #92400e;
  --success-bg: #f0fdf4;
  --success-text: #166534;
  --info-bg: #eff6ff;
  --info-text: #1e40af;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background-color: var(--bg-page);
  color: var(--text-primary);
  line-height: 1.5;
}

.hidden {
  display: none !important;
}

.topbar {
  background-color: var(--bg-surface);
  border-bottom: 1px solid var(--border-color);
  padding: 0.875rem 1.25rem;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}

.topbar-brand {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.brand-badge {
  background-color: var(--brand-primary);
  color: #ffffff;
  font-weight: 700;
  padding: 0.35rem 0.65rem;
  border-radius: 0.375rem;
  font-size: 0.875rem;
}

.topbar-title {
  margin: 0;
  font-size: 1.125rem;
}

.topbar-subtitle {
  margin: 0;
  font-size: 0.75rem;
  color: var(--text-secondary);
}

.session-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.65rem;
}

.session-identity {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.session-name {
  font-weight: 600;
  font-size: 0.875rem;
}

.role-badge {
  background-color: var(--info-bg);
  color: var(--info-text);
  font-size: 0.75rem;
  font-weight: 700;
  padding: 0.2rem 0.5rem;
  border-radius: 999px;
}

.container {
  max-width: 1280px;
  margin: 0 auto;
  padding: 1.25rem;
}

.card {
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  padding: 1.25rem;
  margin-bottom: 1.25rem;
}

.login-card {
  max-width: 460px;
  margin: 2.5rem auto;
}

.section-title {
  margin: 0 0 0.35rem 0;
  font-size: 1.25rem;
}

.subsection-title {
  margin: 0 0 0.75rem 0;
  font-size: 1rem;
}

.section-note {
  margin: 0 0 1rem 0;
  font-size: 0.875rem;
  color: var(--text-secondary);
}

.nav-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 1.25rem;
}

.nav-tab {
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  color: var(--text-primary);
  padding: 0.6rem 1rem;
  border-radius: 0.375rem;
  font-weight: 600;
  font-size: 0.875rem;
  cursor: pointer;
  min-height: 44px;
}

.nav-tab.active {
  background-color: var(--brand-primary);
  border-color: var(--brand-primary);
  color: #ffffff;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin-bottom: 0.85rem;
}

.form-group label {
  font-size: 0.8125rem;
  font-weight: 600;
}

.form-group input,
.form-group select {
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--border-color);
  border-radius: 0.375rem;
  font-size: 0.875rem;
  min-height: 42px;
}

.filter-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 0.85rem;
  align-items: end;
}

.filter-actions {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  margin-bottom: 0.85rem;
}

.lookup-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: flex-end;
}

.lookup-input-group {
  flex: 1 1 280px;
  margin-bottom: 0;
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.55rem 1rem;
  border-radius: 0.375rem;
  font-size: 0.875rem;
  font-weight: 600;
  border: 1px solid transparent;
  cursor: pointer;
  min-height: 42px;
}

.btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.btn-primary {
  background-color: var(--brand-primary);
  color: #ffffff;
}

.btn-primary:hover:not(:disabled) {
  background-color: var(--brand-primary-hover);
}

.btn-secondary {
  background-color: #f8fafc;
  border-color: var(--border-color);
  color: var(--text-primary);
}

.btn-danger {
  background-color: var(--danger);
  color: #ffffff;
}

.btn-block {
  width: 100%;
}

.status-banner,
.inline-alert {
  padding: 0.75rem 1rem;
  border-radius: 0.375rem;
  margin-bottom: 1rem;
  font-size: 0.875rem;
  font-weight: 500;
}

.inline-alert-error,
.status-banner-error {
  background-color: var(--danger-bg);
  color: var(--danger);
  border: 1px solid #fecaca;
}

.inline-alert-warning,
.status-banner-warning {
  background-color: var(--warning-bg);
  color: var(--warning-text);
  border: 1px solid #fde68a;
}

.inline-alert-success,
.status-banner-success {
  background-color: var(--success-bg);
  color: var(--success-text);
  border: 1px solid #bbf7d0;
}

.inline-alert-info,
.status-banner-info {
  background-color: var(--info-bg);
  color: var(--info-text);
  border: 1px solid #bfdbfe;
}

.metrics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 1rem;
  margin-bottom: 1.25rem;
}

.metric-card {
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  padding: 1rem;
}

.metric-label {
  font-size: 0.8125rem;
  color: var(--text-secondary);
  margin: 0 0 0.35rem 0;
}

.metric-value {
  font-size: 1.5rem;
  font-weight: 700;
  margin: 0;
}

.table-responsive {
  width: 100%;
  overflow-x: auto;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.84rem;
}

.data-table th,
.data-table td {
  border-bottom: 1px solid var(--border-color);
  padding: 0.65rem 0.5rem;
  text-align: left;
  vertical-align: top;
}

.data-table th {
  background-color: #f8fafc;
  font-weight: 600;
  color: var(--text-secondary);
}

.pagination-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 1rem;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.pagination-info {
  font-size: 0.875rem;
  color: var(--text-secondary);
  font-weight: 600;
}

.detail-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(310px, 1fr));
  gap: 1rem;
}

.kv-list {
  margin: 0;
  display: grid;
  grid-template-columns: 140px 1fr;
  gap: 0.4rem 0.75rem;
  font-size: 0.85rem;
}

.kv-list dt {
  font-weight: 600;
  color: var(--text-secondary);
}

.kv-list dd {
  margin: 0;
  word-break: break-word;
}

.status-pill {
  display: inline-block;
  padding: 0.15rem 0.5rem;
  border-radius: 0.25rem;
  font-size: 0.75rem;
  font-weight: 700;
  background-color: #e2e8f0;
  color: #1e293b;
}

.empty-state {
  padding: 1.5rem;
  text-align: center;
  color: var(--text-secondary);
  font-size: 0.9rem;
}

@media (max-width: 640px) {
  .topbar {
    flex-direction: column;
    align-items: flex-start;
  }
  .kv-list {
    grid-template-columns: 1fr;
  }
}
`;

export const ADMIN_DASHBOARD_CLIENT_JS = `(() => {
  'use strict';

  // Strictly in-memory session state. Never store tokens in localStorage or sessionStorage.
  const ALLOWED_ADMIN_ROLES = new Set([
    'SUPER_ADMIN',
    'OPERATIONS_ADMIN',
    'CLINICAL_ADMIN',
    'SUPPORT_ADMIN',
  ]);

  const state = {
    currentUser: null,
    activeScreen: 'overview',
    bookingsOffset: 0,
    usersOffset: 0,
    auditOffset: 0,
    selectedBookingId: '',
  };

  function getCsrfTokenFromCookie() {
    const raw = document.cookie || '';
    const parts = raw.split(';');
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = trimmed.slice(0, eqIdx).trim();
      if (name === 'nityaayu_csrf') {
        try {
          return decodeURIComponent(trimmed.slice(eqIdx + 1).trim());
        } catch {
          return trimmed.slice(eqIdx + 1).trim();
        }
      }
    }
    return null;
  }

  function getRoleCapabilities(role) {
    if (!ALLOWED_ADMIN_ROLES.has(role)) return null;
    return {
      canAccessDashboard: true,
      canViewBookings: true,
      canDispatchStaff: role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN',
      canViewUsers: role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN',
      canCreateUsers: role === 'SUPER_ADMIN',
      canUpdateUserStatus: role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN',
      canViewAuditLogs:
        role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN' || role === 'CLINICAL_ADMIN',
    };
  }

  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function el(tag, className, text) {
    const elem = document.createElement(tag);
    if (className) elem.className = className;
    if (text !== undefined && text !== null) {
      elem.textContent = String(text);
    }
    return elem;
  }

  function showBanner(message, variant) {
    const banner = document.getElementById('global-status-banner');
    if (!banner) return;
    banner.textContent = message || '';
    banner.className = 'status-banner status-banner-' + (variant || 'info');
    if (!message) {
      banner.classList.add('hidden');
    }
  }

  function showInlineAlert(elementId, message, variant) {
    const node = document.getElementById(elementId);
    if (!node) return;
    node.textContent = message || '';
    node.className = 'inline-alert inline-alert-' + (variant || 'info');
    if (!message) {
      node.classList.add('hidden');
    }
  }

  async function apiRequest(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = Object.assign({ Accept: 'application/json' }, options.headers || {});

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE') {
      const csrf = getCsrfTokenFromCookie();
      if (csrf) {
        headers['X-CSRF-Token'] = csrf;
      }
    }

    let response;
    try {
      response = await fetch(path, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        credentials: 'same-origin',
      });
    } catch {
      const offlineError = new Error('Network error: Unable to reach NityaAyu backend server.');
      offlineError.status = 0;
      throw offlineError;
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const apiMsg =
        payload && payload.error && payload.error.message
          ? payload.error.message
          : 'Request failed with HTTP ' + response.status;
      const err = new Error(apiMsg);
      err.status = response.status;
      err.code = payload && payload.error ? payload.error.code : 'HTTP_ERROR';
      err.details = payload && payload.error ? payload.error.details : undefined;
      if (response.status === 401 && !options.skipAuthRedirect) {
        handleUnauthorizedSession('Your session has expired or was revoked. Please sign in again.');
      }
      throw err;
    }

    return payload ? payload.data : null;
  }

  function handleUnauthorizedSession(reason) {
    state.currentUser = null;
    const loginView = document.getElementById('login-view');
    const appShell = document.getElementById('app-shell');
    const sessionBar = document.getElementById('session-bar');
    if (loginView) loginView.classList.remove('hidden');
    if (appShell) appShell.classList.add('hidden');
    if (sessionBar) sessionBar.classList.add('hidden');
    if (reason) {
      showInlineAlert('login-error', reason, 'error');
    }
  }

  function switchScreen(screenName) {
    state.activeScreen = screenName;
    const panels = {
      overview: document.getElementById('screen-overview'),
      bookings: document.getElementById('screen-bookings'),
      'booking-detail': document.getElementById('screen-booking-detail'),
      users: document.getElementById('screen-users'),
      'audit-logs': document.getElementById('screen-audit-logs'),
    };
    Object.keys(panels).forEach((key) => {
      if (panels[key]) {
        panels[key].classList.toggle('hidden', key !== screenName);
      }
    });

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-screen') === screenName);
    });

    showBanner('', 'info');
    if (screenName === 'overview') loadOverview();
    if (screenName === 'bookings') loadBookingsQueue(state.bookingsOffset);
    if (screenName === 'booking-detail' && state.selectedBookingId) {
      loadBookingDetail(state.selectedBookingId);
    }
    if (screenName === 'users') loadUsersDirectory(state.usersOffset);
    if (screenName === 'audit-logs') loadAuditLogs(state.auditOffset);
  }

  function applyRolePermissionsUI(user) {
    const caps = getRoleCapabilities(user.role);
    const createUserCard = document.getElementById('create-user-card');
    if (createUserCard) {
      createUserCard.classList.toggle('hidden', !caps || !caps.canCreateUsers);
    }
    const auditTab = document.getElementById('nav-tab-audit');
    if (auditTab) {
      auditTab.classList.toggle('hidden', !caps || !caps.canViewAuditLogs);
    }
  }

  async function loadOverview() {
    const metricsNode = document.getElementById('overview-metrics');
    const recentNode = document.getElementById('overview-recent-bookings');
    clearNode(metricsNode);
    clearNode(recentNode);
    metricsNode.appendChild(el('div', 'empty-state', 'Loading live operational summary...'));

    try {
      const caps = getRoleCapabilities(state.currentUser.role);
      const requests = [
        apiRequest('/api/v1/health'),
        apiRequest('/api/v1/admin/home-care/bookings?limit=5&offset=0'),
        apiRequest('/api/v1/admin/users?limit=5&offset=0'),
      ];
      if (caps && caps.canViewAuditLogs) {
        requests.push(apiRequest('/api/v1/admin/audit-logs?limit=5&offset=0'));
      }

      const [health, bookingsData, usersData, auditData] = await Promise.all(requests);
      clearNode(metricsNode);

      const cards = [
        {
          label: 'Backend Service Health',
          value: health && health.status === 'ok' ? 'ONLINE (OK)' : 'DEGRADED',
        },
        {
          label: 'Total Home-Care Bookings',
          value: bookingsData && bookingsData.pagination ? bookingsData.pagination.total : 0,
        },
        {
          label: 'Registered User Accounts',
          value: usersData && usersData.pagination ? usersData.pagination.total : 0,
        },
        {
          label: 'Recorded Audit Events',
          value:
            caps && caps.canViewAuditLogs && auditData && auditData.pagination
              ? auditData.pagination.total
              : 'Restricted by Role',
        },
      ];

      cards.forEach((item) => {
        const card = el('div', 'metric-card');
        card.appendChild(el('p', 'metric-label', item.label));
        card.appendChild(el('p', 'metric-value', item.value));
        metricsNode.appendChild(card);
      });

      renderBookingsTable(
        recentNode,
        bookingsData && Array.isArray(bookingsData.items) ? bookingsData.items : []
      );
    } catch (err) {
      clearNode(metricsNode);
      showBanner(err.message, err.status === 0 ? 'warning' : 'error');
    }
  }

  function renderBookingsTable(container, items) {
    clearNode(container);
    if (!items || items.length === 0) {
      container.appendChild(
        el('div', 'empty-state', 'No home-care bookings match the current filter criteria.')
      );
      return;
    }

    const table = el('table', 'data-table');
    const thead = el('thead');
    const headerRow = el('tr');
    ['Service Date', 'Service / Shift', 'Status', 'Patient', 'Location', 'Assignment', 'Action'].forEach(
      (heading) => headerRow.appendChild(el('th', '', heading))
    );
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = el('tbody');
    items.forEach((b) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', b.serviceDate ? String(b.serviceDate).slice(0, 10) : '-'));
      tr.appendChild(el('td', '', (b.serviceType || '-') + ' / ' + (b.shiftType || '-')));

      const statusTd = el('td');
      statusTd.appendChild(el('span', 'status-pill', b.status || '-'));
      tr.appendChild(statusTd);

      const patientText = b.patientSummary
        ? (b.patientSummary.fullName || 'Patient') + ' (' + (b.patientSummary.mobile || '-') + ')'
        : b.patientId || b.patientUserId || '-';
      tr.appendChild(el('td', '', patientText));
      const cityVal = (b.address && b.address.city) || b.city || '-';
      const pinVal = (b.address && b.address.pincode) || b.pincode || '-';
      tr.appendChild(el('td', '', cityVal + ' - ' + pinVal));

      const activeAssign =
        Array.isArray(b.assignments) && b.assignments.length > 0 ? b.assignments[0] : null;
      const assignText = activeAssign
        ? activeAssign.status + ' (Staff: ' + activeAssign.staffUserId + ')'
        : 'Unassigned';
      tr.appendChild(el('td', '', assignText));

      const actionTd = el('td');
      const inspectBtn = el('button', 'btn btn-secondary', 'Inspect / Dispatch');
      inspectBtn.type = 'button';
      inspectBtn.addEventListener('click', () => {
        state.selectedBookingId = b.id;
        const input = document.getElementById('lookup-booking-id');
        if (input) input.value = b.id;
        switchScreen('booking-detail');
      });
      actionTd.appendChild(inspectBtn);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  async function loadBookingsQueue(offset) {
    state.bookingsOffset = Math.max(0, offset);
    showInlineAlert('bookings-filter-error', '', 'info');
    const status = document.getElementById('filter-booking-status').value.trim();
    const serviceType = document.getElementById('filter-booking-service').value.trim();
    const shiftType = document.getElementById('filter-booking-shift').value.trim();
    const serviceDate = document.getElementById('filter-booking-date').value.trim();
    const pincode = document.getElementById('filter-booking-pincode').value.trim();
    const limit = Number(document.getElementById('filter-booking-limit').value || '20');

    if (pincode && !/^[1-9][0-9]{5}$/.test(pincode)) {
      showInlineAlert('bookings-filter-error', 'Pincode filter must be a 6-digit Indian pincode.', 'error');
      return;
    }

    const params = new URLSearchParams({ limit: String(limit), offset: String(state.bookingsOffset) });
    if (status) params.set('status', status);
    if (serviceType) params.set('serviceType', serviceType);
    if (shiftType) params.set('shiftType', shiftType);
    if (serviceDate) params.set('serviceDate', serviceDate);
    if (pincode) params.set('pincode', pincode);

    const container = document.getElementById('bookings-list-container');
    clearNode(container);
    container.appendChild(el('div', 'empty-state', 'Loading home-care booking queue...'));

    try {
      const data = await apiRequest('/api/v1/admin/home-care/bookings?' + params.toString());
      renderBookingsTable(container, data ? data.items : []);
      updatePaginationUI(
        data ? data.pagination : null,
        'bookings-page-info',
        'bookings-prev-btn',
        'bookings-next-btn'
      );
    } catch (err) {
      clearNode(container);
      showInlineAlert('bookings-filter-error', err.message, 'error');
    }
  }

  function updatePaginationUI(pagination, infoId, prevId, nextId) {
    const info = document.getElementById(infoId);
    const prev = document.getElementById(prevId);
    const next = document.getElementById(nextId);
    if (!pagination) return;
    const limit = Math.max(1, Number(pagination.limit) || 20);
    const offset = Math.max(0, Number(pagination.offset) || 0);
    const total = Math.max(0, Number(pagination.total) || 0);
    const currentPage = Math.floor(offset / limit) + 1;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    if (info) {
      info.textContent =
        'Page ' + currentPage + ' of ' + totalPages + ' (Total: ' + total + ')';
    }
    if (prev) prev.disabled = offset <= 0;
    if (next) next.disabled = offset + limit >= total;
  }

  async function loadBookingDetail(bookingId) {
    const container = document.getElementById('booking-detail-content');
    clearNode(container);
    showInlineAlert('booking-detail-feedback', '', 'info');
    if (!bookingId) return;

    container.appendChild(el('div', 'empty-state', 'Loading booking detail...'));
    try {
      const booking = await apiRequest(
        '/api/v1/admin/home-care/bookings/' + encodeURIComponent(bookingId)
      );
      clearNode(container);

      const summaryCard = el('div', 'card');
      summaryCard.appendChild(el('h3', 'subsection-title', 'Booking Record Details'));
      const dl = el('dl', 'kv-list');
      const pairs = [
        ['Booking ID', booking.id],
        ['Status', booking.status],
        ['Service Type', booking.serviceType],
        ['Shift Type', booking.shiftType],
        ['Service Date', booking.serviceDate ? String(booking.serviceDate).slice(0, 10) : '-'],
        [
          'Patient',
          booking.patientSummary
            ? (booking.patientSummary.fullName || 'Patient') +
              ' (' +
              (booking.patientSummary.mobile || '-') +
              ')'
            : booking.patientId || booking.patientUserId || '-',
        ],
        [
          'Address',
          ((booking.address && booking.address.line) || '-') +
            ', ' +
            ((booking.address && booking.address.city) || '-') +
            ' - ' +
            ((booking.address && booking.address.pincode) || '-'),
        ],
        ['Patient Notes', booking.patientNotes || 'None provided'],
        ['Care Requirements', booking.careRequirements || 'None provided'],
      ];
      pairs.forEach(([k, v]) => {
        dl.appendChild(el('dt', '', k));
        dl.appendChild(el('dd', '', v));
      });
      summaryCard.appendChild(dl);
      container.appendChild(summaryCard);

      const dispatchCard = el('div', 'card');
      dispatchCard.appendChild(el('h3', 'subsection-title', 'Staff Matching & Dispatch Workflow'));
      const caps = getRoleCapabilities(state.currentUser.role);

      if (!caps || !caps.canDispatchStaff) {
        dispatchCard.appendChild(
          el(
            'div',
            'inline-alert inline-alert-info',
            'Your role (' +
              state.currentUser.role +
              ') has read-only access to booking details. Staff matching and assignment dispatch require SUPER_ADMIN or OPERATIONS_ADMIN.'
          )
        );
      } else {
        const matchBtn = el('button', 'btn btn-secondary', 'Find Eligible Staff Candidates');
        matchBtn.type = 'button';
        const candidatesBox = el('div', 'table-responsive');
        matchBtn.addEventListener('click', async () => {
          clearNode(candidatesBox);
          candidatesBox.appendChild(el('div', 'empty-state', 'Querying eligible staff...'));
          try {
            const matchRes = await apiRequest(
              '/api/v1/staff/home-care/matching/' + encodeURIComponent(booking.id)
            );
            renderMatchingCandidates(candidatesBox, matchRes ? matchRes.candidates : []);
          } catch (err) {
            clearNode(candidatesBox);
            showInlineAlert('booking-detail-feedback', err.message, 'error');
          }
        });
        dispatchCard.appendChild(matchBtn);
        dispatchCard.appendChild(candidatesBox);

        const assignForm = el('form', '');
        assignForm.style.marginTop = '1rem';
        const staffGroup = el('div', 'form-group');
        staffGroup.appendChild(el('label', '', 'Staff User ID'));
        const staffInput = el('input', '');
        staffInput.type = 'text';
        staffInput.id = 'dispatch-staff-id-input';
        staffInput.placeholder = 'Select from candidates above or enter Staff User ID';
        staffInput.required = true;
        staffGroup.appendChild(staffInput);

        const availGroup = el('div', 'form-group');
        availGroup.appendChild(el('label', '', 'Staff Availability ID'));
        const availInput = el('input', '');
        availInput.type = 'text';
        availInput.id = 'dispatch-availability-id-input';
        availInput.placeholder = 'Select from candidates above or enter Availability ID';
        availInput.required = true;
        availGroup.appendChild(availInput);

        const submitAssignBtn = el('button', 'btn btn-primary', 'Assign Staff to Booking');
        submitAssignBtn.type = 'submit';
        assignForm.appendChild(staffGroup);
        assignForm.appendChild(availGroup);
        assignForm.appendChild(submitAssignBtn);

        assignForm.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const staffUserId = staffInput.value.trim();
          const availabilityId = availInput.value.trim();
          if (!staffUserId || !availabilityId) {
            showInlineAlert(
              'booking-detail-feedback',
              'Both Staff User ID and Availability ID are required.',
              'error'
            );
            return;
          }
          try {
            await apiRequest('/api/v1/staff/home-care/assignments', {
              method: 'POST',
              body: {
                bookingId: booking.id,
                staffUserId,
                availabilityId,
              },
            });
            showInlineAlert(
              'booking-detail-feedback',
              'Staff assignment dispatched and logged successfully.',
              'success'
            );
            await loadBookingDetail(booking.id);
          } catch (err) {
            showInlineAlert('booking-detail-feedback', err.message, 'error');
          }
        });

        dispatchCard.appendChild(assignForm);
      }

      container.appendChild(dispatchCard);
    } catch (err) {
      clearNode(container);
      showInlineAlert('booking-detail-feedback', err.message, 'error');
    }
  }

  function renderMatchingCandidates(container, candidates) {
    clearNode(container);
    if (!candidates || candidates.length === 0) {
      container.appendChild(
        el('div', 'empty-state', 'No eligible available staff candidates found for this shift/date.')
      );
      return;
    }
    const list = el('div', '');
    candidates.forEach((cand) => {
      const row = el('div', 'pagination-bar');
      const label =
        'Staff ID: ' +
        (cand.userId || '-') +
        ' — Service: ' +
        (cand.serviceType || '-') +
        ' (' +
        (cand.shiftType || '-') +
        ')';
      row.appendChild(el('span', '', label));
      const selectBtn = el('button', 'btn btn-secondary', 'Select Candidate');
      selectBtn.type = 'button';
      selectBtn.addEventListener('click', () => {
        const staffInput = document.getElementById('dispatch-staff-id-input');
        const availInput = document.getElementById('dispatch-availability-id-input');
        if (staffInput) staffInput.value = cand.userId || '';
        if (availInput) availInput.value = cand.id || '';
      });
      row.appendChild(selectBtn);
      list.appendChild(row);
    });
    container.appendChild(list);
  }

  async function loadUsersDirectory(offset) {
    state.usersOffset = Math.max(0, offset);
    showInlineAlert('users-status-feedback', '', 'info');
    const caps = getRoleCapabilities(state.currentUser.role);
    const container = document.getElementById('users-list-container');
    clearNode(container);

    if (!caps || !caps.canViewUsers) {
      showInlineAlert(
        'users-status-feedback',
        'Access denied: User directory requires SUPER_ADMIN or OPERATIONS_ADMIN role.',
        'error'
      );
      return;
    }

    const role = document.getElementById('filter-user-role').value.trim();
    const isActive = document.getElementById('filter-user-active').value.trim();
    const limit = Number(document.getElementById('filter-user-limit').value || '20');

    const params = new URLSearchParams({ limit: String(limit), offset: String(state.usersOffset) });
    if (role) params.set('role', role);
    if (isActive) params.set('isActive', isActive);

    container.appendChild(el('div', 'empty-state', 'Loading user directory...'));

    try {
      const data = await apiRequest('/api/v1/admin/users?' + params.toString());
      renderUsersTable(container, data ? data.items : []);
      updatePaginationUI(
        data ? data.pagination : null,
        'users-page-info',
        'users-prev-btn',
        'users-next-btn'
      );
    } catch (err) {
      clearNode(container);
      showInlineAlert('users-status-feedback', err.message, 'error');
    }
  }

  function renderUsersTable(container, items) {
    clearNode(container);
    if (!items || items.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No user accounts match the filter criteria.'));
      return;
    }

    const caps = getRoleCapabilities(state.currentUser.role);
    const table = el('table', 'data-table');
    const thead = el('thead');
    const trHead = el('tr');
    ['Full Name', 'Mobile', 'Role', 'Status', 'Created', 'Governance Action'].forEach((h) =>
      trHead.appendChild(el('th', '', h))
    );
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = el('tbody');
    items.forEach((u) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', u.fullName || '-'));
      tr.appendChild(el('td', '', u.mobile || '-'));
      tr.appendChild(el('td', '', u.role || '-'));
      tr.appendChild(el('td', '', u.isActive ? 'ACTIVE' : 'SUSPENDED'));
      tr.appendChild(el('td', '', u.createdAt ? String(u.createdAt).slice(0, 10) : '-'));

      const actionTd = el('td');
      const isSelf = state.currentUser && state.currentUser.id === u.id;
      const isRestrictedAdminTarget =
        ALLOWED_ADMIN_ROLES.has(u.role) && state.currentUser.role !== 'SUPER_ADMIN';

      if (!caps || !caps.canUpdateUserStatus) {
        actionTd.appendChild(el('span', 'section-note', 'Read-only'));
      } else if (isSelf) {
        actionTd.appendChild(el('span', 'section-note', 'Current Session (Protected)'));
      } else if (isRestrictedAdminTarget) {
        actionTd.appendChild(el('span', 'section-note', 'Admin Role Protected'));
      } else {
        const wrapper = el('div', 'lookup-bar');
        const reasonInput = el('input', '');
        reasonInput.type = 'text';
        reasonInput.placeholder = 'Audit reason (min 3 chars)';
        reasonInput.maxLength = 300;
        const toggleBtn = el(
          'button',
          u.isActive ? 'btn btn-danger' : 'btn btn-primary',
          u.isActive ? 'Deactivate' : 'Reactivate'
        );
        toggleBtn.type = 'button';
        toggleBtn.addEventListener('click', async () => {
          const reason = reasonInput.value.trim();
          if (reason.length < 3) {
            showInlineAlert(
              'users-status-feedback',
              'Please enter an audit reason of at least 3 characters before changing account status.',
              'error'
            );
            return;
          }
          try {
            await apiRequest('/api/v1/admin/users/' + encodeURIComponent(u.id) + '/status', {
              method: 'PATCH',
              body: { isActive: !u.isActive, reason },
            });
            showInlineAlert(
              'users-status-feedback',
              'Account status updated for ' + (u.fullName || u.mobile) + '.',
              'success'
            );
            await loadUsersDirectory(state.usersOffset);
          } catch (err) {
            showInlineAlert('users-status-feedback', err.message, 'error');
          }
        });
        wrapper.appendChild(reasonInput);
        wrapper.appendChild(toggleBtn);
        actionTd.appendChild(wrapper);
      }
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  async function loadAuditLogs(offset) {
    state.auditOffset = Math.max(0, offset);
    showInlineAlert('audit-feedback', '', 'info');
    const caps = getRoleCapabilities(state.currentUser.role);
    const container = document.getElementById('audit-list-container');
    clearNode(container);

    if (!caps || !caps.canViewAuditLogs) {
      showInlineAlert(
        'audit-feedback',
        'Access denied: Your role is not authorized to view security audit logs.',
        'error'
      );
      return;
    }

    const action = document.getElementById('filter-audit-action').value.trim();
    const resourceType = document.getElementById('filter-audit-resource').value.trim();
    const actorId = document.getElementById('filter-audit-actor').value.trim();
    const resourceId = document.getElementById('filter-audit-target').value.trim();
    const limit = Number(document.getElementById('filter-audit-limit').value || '20');

    const params = new URLSearchParams({ limit: String(limit), offset: String(state.auditOffset) });
    if (action) params.set('action', action);
    if (resourceType) params.set('resourceType', resourceType);
    if (actorId) params.set('actorId', actorId);
    if (resourceId) params.set('resourceId', resourceId);

    container.appendChild(el('div', 'empty-state', 'Loading immutable audit logs...'));
    try {
      const data = await apiRequest('/api/v1/admin/audit-logs?' + params.toString());
      renderAuditLogsTable(container, data ? data.items : []);
      updatePaginationUI(
        data ? data.pagination : null,
        'audit-page-info',
        'audit-prev-btn',
        'audit-next-btn'
      );
    } catch (err) {
      clearNode(container);
      showInlineAlert('audit-feedback', err.message, 'error');
    }
  }

  function renderAuditLogsTable(container, items) {
    clearNode(container);
    if (!items || items.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No audit log records match the filter criteria.'));
      return;
    }

    const table = el('table', 'data-table');
    const thead = el('thead');
    const trHead = el('tr');
    ['Timestamp', 'Action', 'Resource / ID', 'Actor ID', 'Sanitized Details'].forEach((h) =>
      trHead.appendChild(el('th', '', h))
    );
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = el('tbody');
    items.forEach((log) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', log.createdAt ? new Date(log.createdAt).toISOString() : '-'));
      tr.appendChild(el('td', '', log.action));
      tr.appendChild(
        el('td', '', (log.resourceType || '-') + (log.resourceId ? ' (' + log.resourceId + ')' : ''))
      );
      tr.appendChild(el('td', '', log.actorId || 'System'));
      tr.appendChild(el('td', '', log.details ? JSON.stringify(log.details) : '-'));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  async function establishSession(user) {
    if (!user || !ALLOWED_ADMIN_ROLES.has(user.role)) {
      try {
        await apiRequest('/api/v1/auth/logout', { method: 'POST', skipAuthRedirect: true });
      } catch {
        // Ignore logout cleanup errors
      }
      handleUnauthorizedSession(
        'Access denied: Account role (' +
          (user ? user.role : 'UNKNOWN') +
          ') is not permitted to access the Admin Operations Dashboard.'
      );
      return;
    }

    state.currentUser = user;
    document.getElementById('session-user-name').textContent =
      (user.fullName || 'Admin') + ' (' + (user.mobile || '-') + ')';
    document.getElementById('session-user-role').textContent = user.role;
    document.getElementById('login-view').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    document.getElementById('session-bar').classList.remove('hidden');
    applyRolePermissionsUI(user);
    switchScreen('overview');
  }

  function bindEventListeners() {
    const loginForm = document.getElementById('login-form');
    if (loginForm) {
      loginForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        showInlineAlert('login-error', '', 'info');
        const mobile = document.getElementById('login-mobile').value.trim();
        const password = document.getElementById('login-password').value;

        if (!/^[6-9][0-9]{9}$/.test(mobile)) {
          showInlineAlert('login-error', 'Please enter a valid 10-digit Indian mobile number.', 'error');
          return;
        }
        if (!password || password.length < 8) {
          showInlineAlert('login-error', 'Password must be at least 8 characters.', 'error');
          return;
        }

        const submitBtn = document.getElementById('login-submit-btn');
        submitBtn.disabled = true;
        try {
          const authData = await apiRequest('/api/v1/auth/login', {
            method: 'POST',
            body: { mobile, password },
            skipAuthRedirect: true,
          });
          document.getElementById('login-password').value = '';
          await establishSession(authData ? authData.user : null);
        } catch (err) {
          showInlineAlert('login-error', err.message, 'error');
        } finally {
          submitBtn.disabled = false;
        }
      });
    }

    document.getElementById('logout-btn').addEventListener('click', async () => {
      try {
        await apiRequest('/api/v1/auth/logout', { method: 'POST', skipAuthRedirect: true });
      } catch {
        // Always clear UI state even if network fails
      }
      handleUnauthorizedSession('You have been signed out and your session token has been revoked.');
    });

    document.getElementById('refresh-current-btn').addEventListener('click', () => {
      switchScreen(state.activeScreen);
    });

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const screen = btn.getAttribute('data-screen');
        if (screen) switchScreen(screen);
      });
    });

    // Bookings events
    document.getElementById('bookings-filter-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      loadBookingsQueue(0);
    });
    document.getElementById('reset-booking-filters-btn').addEventListener('click', () => {
      document.getElementById('bookings-filter-form').reset();
      loadBookingsQueue(0);
    });
    document.getElementById('bookings-prev-btn').addEventListener('click', () => {
      const limit = Number(document.getElementById('filter-booking-limit').value || '20');
      loadBookingsQueue(Math.max(0, state.bookingsOffset - limit));
    });
    document.getElementById('bookings-next-btn').addEventListener('click', () => {
      const limit = Number(document.getElementById('filter-booking-limit').value || '20');
      loadBookingsQueue(state.bookingsOffset + limit);
    });

    // Booking Detail Lookup
    document.getElementById('booking-lookup-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const id = document.getElementById('lookup-booking-id').value.trim();
      state.selectedBookingId = id;
      loadBookingDetail(id);
    });

    // Users events
    document.getElementById('users-filter-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      loadUsersDirectory(0);
    });
    document.getElementById('reset-user-filters-btn').addEventListener('click', () => {
      document.getElementById('users-filter-form').reset();
      loadUsersDirectory(0);
    });
    document.getElementById('users-prev-btn').addEventListener('click', () => {
      const limit = Number(document.getElementById('filter-user-limit').value || '20');
      loadUsersDirectory(Math.max(0, state.usersOffset - limit));
    });
    document.getElementById('users-next-btn').addEventListener('click', () => {
      const limit = Number(document.getElementById('filter-user-limit').value || '20');
      loadUsersDirectory(state.usersOffset + limit);
    });

    // Create User (SUPER_ADMIN)
    document.getElementById('create-user-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      showInlineAlert('create-user-feedback', '', 'info');
      const fullName = document.getElementById('new-user-name').value.trim();
      const mobile = document.getElementById('new-user-mobile').value.trim();
      const role = document.getElementById('new-user-role').value;
      const password = document.getElementById('new-user-password').value;

      try {
        await apiRequest('/api/v1/admin/users', {
          method: 'POST',
          body: { fullName, mobile, role, password },
        });
        document.getElementById('create-user-form').reset();
        showInlineAlert('create-user-feedback', 'User account created and audited.', 'success');
        await loadUsersDirectory(0);
      } catch (err) {
        showInlineAlert('create-user-feedback', err.message, 'error');
      }
    });

    // Audit Logs events
    document.getElementById('audit-filter-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      loadAuditLogs(0);
    });
    document.getElementById('reset-audit-filters-btn').addEventListener('click', () => {
      document.getElementById('audit-filter-form').reset();
      loadAuditLogs(0);
    });
    document.getElementById('audit-prev-btn').addEventListener('click', () => {
      const limit = Number(document.getElementById('filter-audit-limit').value || '20');
      loadAuditLogs(Math.max(0, state.auditOffset - limit));
    });
    document.getElementById('audit-next-btn').addEventListener('click', () => {
      const limit = Number(document.getElementById('filter-audit-limit').value || '20');
      loadAuditLogs(state.auditOffset + limit);
    });
  }

  async function init() {
    bindEventListeners();
    try {
      const me = await apiRequest('/api/v1/auth/me', { skipAuthRedirect: true });
      if (me && me.id) {
        await establishSession(me);
      }
    } catch {
      // Not currently signed in; stay on login screen
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
`;
