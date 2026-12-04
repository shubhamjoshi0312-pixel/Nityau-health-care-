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

const ADMIN_BRAND_LOGO_DATA_URI = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAMAAADDpiTIAAAB8lBMVEX/////
/+7u/+7u7u7d7t3M3cy73cy7zMy7zLuqzLvu7t3M3d2Zu6qIqpl3qohmmYhV
iHdEiHdEiGZEd2Yzd1UzZlUiZlURZkQRVUQid1Uzd2Z3mYiIu6pmiHcAVTMA
VUQRZlVmmXeIqqoARDN3qpl3mZnd3d0iZkRVmYiqu6qqzKqIu5lVmXfM7sy7
3bsAZkSqu7vd7u4iVUSZzKqIzIhEqlV3u3eZzJlVqmZEmVXM3bvd7syIu4hE
qmYzmVVmqnczmURmu3eq3ap3u4hEmWYimVVmu4gimUT//93/7sz/7rv/3ar/
3Znu3Znu3YjuzIj/7t3uzHfuzGbuu2buu1XuzJkiiFUziFUiiETu/92q3btV
qncziEQzmWbuu3d3u5kRiETdu1XdqlVmqojdqkTdu2YRiFX/3bvd3czu3aru
3bsRd0QAiETdqmZEmXcAd0SIzJn/3YgRd1WIzKrdu3cAd1XuzKrM7t0ziGZE
qnfdmUQiiGYzmXcAiFX/7qqZzLv/zIgAZlUid2bMqkTMmUTMmTMzqlVVmWYi
d0QRmVVmqmbu//9VqlVEqkREmUSq3ZmZu5nM7rtVqoi73apViGZmqpmZu7uq
zMwziHcRVTNVd2aZqpkAdzMRdzOZqqoRiDMAiDNmiIhEd1URd2ZViIjMzMzI
nv7BAABUUklEQVR42u29i3/b1r0nCIIARVCg+JJJilIAOmT9EGUxriZNUjey
W8u1bMdxbCf0Q9eRYiWqU7piRrcea5L6eup7d9u5926322270512Zu/uzv85
54U3DnAOCJCSje8nsSmaAoHz+57f+b3O7whCihQpUqRIkSJFihQpUqRIkSJF
ihQpUqRIkSJFihQpUqRIkSJFihQpUqRIkSJFihQpUqRIkSJFihQpUqRIkSJF
ihQpUqRIkSJFihQpUqRIkSJFihQpUqRIkSJFihQpUqRIkSJFihQpUqRIkSJF
ihQpUqRIkSJFihQpUqRIkSJFihQpUqRIkSJFihQpUqRIkWIiyBxDGPcuimJW
kiQ5N5PP5xVFyedncjJ4owD+4fg+HecgvHkEEKVZeUZRi3OlcqVamz9RrzcA
mg2M+sL8fKtaLZcWi6qSl2clkYzWtG87brx5BMhmpRllafGtcqveaDY1At0X
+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
rwAAAABJRU5ErkJggg==
";

export const ADMIN_DASHBOARD_HTML = `<!DOCTYPE html>`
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
      <img class="brand-badge" src="${ADMIN_BRAND_LOGO_DATA_URI}" alt="NityaAyu Healthcare logo" width="52" height="52" />
      <div>
        <h1 class="topbar-title">Healthcare Service Operations | स्वास्थ्य सेवा संचालन</h1>
        <p class="topbar-subtitle">NityaAyu Admin • केवल अधिकृत स्टाफ के लिए</p>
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
        <button type="button" id="nav-tab-bookings" class="nav-tab" data-screen="bookings">2. Booking Queue</button>
        <button type="button" id="nav-tab-booking-detail" class="nav-tab" data-screen="booking-detail">3. Booking &amp; Dispatch</button>
        <button type="button" id="nav-tab-users" class="nav-tab" data-screen="users">4. User Directory</button>
        <button type="button" id="nav-tab-audit" class="nav-tab" data-screen="audit-logs">5. Audit Logs</button>
        <button type="button" id="nav-tab-marketplace" class="nav-tab" data-screen="marketplace">6. Marketplace Operations</button>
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

      <!-- SCREEN 7: PARTNER MARKETPLACE OPERATIONS -->
      <section id="screen-marketplace" class="screen-panel hidden" aria-labelledby="marketplace-heading">
        <div class="section-header">
          <div>
            <h2 id="marketplace-heading" class="section-title">Partner Marketplace Governance &amp; Financial Operations</h2>
            <p class="section-note">
              Role-restricted views for Partner Verification, Partner Suspension, Manual UTR Payment Verification,
              Refund Requests, Payout Requests, and Financial Audit Governance. FINANCE_ADMIN is strictly blocked from clinical details.
            </p>
          </div>
        </div>

        <div id="marketplace-feedback" class="inline-alert hidden" role="status"></div>

        <!-- 7A. Partner Verification & Suspension (SUPER_ADMIN, OPERATIONS_ADMIN, CLINICAL_ADMIN) -->
        <div id="marketplace-partners-card" class="card">
          <h3 class="subsection-title">1. Partner Verification &amp; Suspension Queue</h3>
          <p class="section-note">Authorized for SUPER_ADMIN, OPERATIONS_ADMIN, and CLINICAL_ADMIN.</p>
          <div id="marketplace-partners-container" class="table-responsive"></div>
        </div>

        <!-- 7B. Service Catalog Approval (SUPER_ADMIN, OPERATIONS_ADMIN, CLINICAL_ADMIN) -->
        <div id="marketplace-services-card" class="card">
          <h3 class="subsection-title">2. Partner Service Catalog Approval Queue</h3>
          <div id="marketplace-services-container" class="table-responsive"></div>
        </div>

        <!-- 7C. Manual UTR Payment Verification (SUPER_ADMIN, FINANCE_ADMIN) -->
        <div id="marketplace-payments-card" class="card">
          <h3 class="subsection-title">3. Manual UTR Payment Verification Queue</h3>
          <p class="section-note">
            Authorized for SUPER_ADMIN and FINANCE_ADMIN. Bookings remain PAYMENT_PENDING_VERIFICATION until verified here.
          </p>
          <div id="marketplace-payments-container" class="table-responsive"></div>
        </div>

        <!-- 7D. Refund Requests & Reserve Top-Up (SUPER_ADMIN, FINANCE_ADMIN) -->
        <div id="marketplace-refunds-card" class="card">
          <h3 class="subsection-title">4. Refund Requests &amp; Platform Reserve Account</h3>
          <div id="marketplace-reserve-summary" class="metrics-grid"></div>
          <div id="marketplace-refunds-container" class="table-responsive"></div>
        </div>

        <!-- 7E. Payout Requests & Settlement Release (SUPER_ADMIN, FINANCE_ADMIN) -->
        <div id="marketplace-payouts-card" class="card">
          <div class="pagination-bar">
            <h3 class="subsection-title">5. Partner Payout Requests &amp; Mature Settlement Release</h3>
            <button type="button" id="release-mature-settlements-btn" class="btn btn-secondary">
              Release Mature Settlements (24h Window)
            </button>
          </div>
          <div id="marketplace-payouts-container" class="table-responsive"></div>
        </div>
      </section>
    </div>
  </main>
</body>
</html>
`;

export const ADMIN_DASHBOARD_CSS = `:root {
  --bg-page: #f7f8f3;
  --bg-surface: #ffffff;
  --text-primary: #0f241f;
  --text-secondary: #4b635d;
  --border-color: #d9e3de;
  --brand-primary: #075b49;
  --brand-primary-hover: #06483b;
  --brand-accent: #d7b66d;
  --brand-soft: #e6f4f0;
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
  font-family: "Noto Sans Devanagari", "Noto Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background-color: var(--bg-page);
  color: var(--text-primary);
  line-height: 1.5;
}

.hidden {
  display: none !important;
}

.topbar {
  background-color: var(--bg-surface);
  border-bottom: 2px solid var(--brand-accent);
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
  display: block;
  flex: 0 0 52px;
  width: 52px;
  height: 52px;
  object-fit: contain;
  padding: 3px;
  background: #f7f8f3;
  border: 1px solid var(--brand-accent);
  border-radius: 50%;
}

.topbar-title {
  margin: 0;
  font-size: 1.125rem;
  color: var(--brand-primary);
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
    'FINANCE_ADMIN',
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
    const isFinanceOnly = role === 'FINANCE_ADMIN';
    return {
      canAccessDashboard: true,
      canViewBookings: !isFinanceOnly,
      canDispatchStaff: role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN',
      canViewUsers: role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN',
      canCreateUsers: role === 'SUPER_ADMIN',
      canUpdateUserStatus: role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN',
      canViewAuditLogs:
        role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN' || role === 'CLINICAL_ADMIN',
      canVerifyMarketplacePartners:
        role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN' || role === 'CLINICAL_ADMIN',
      canManageMarketplaceFinance: role === 'SUPER_ADMIN' || role === 'FINANCE_ADMIN',
      canViewClinicalDetails: !isFinanceOnly,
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
      marketplace: document.getElementById('screen-marketplace'),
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
    if (screenName === 'marketplace') loadMarketplaceOperations();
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
    const bookingsTab = document.getElementById('nav-tab-bookings');
    if (bookingsTab) {
      bookingsTab.classList.toggle('hidden', !caps || !caps.canViewBookings);
    }
    const bookingDetailTab = document.getElementById('nav-tab-booking-detail');
    if (bookingDetailTab) {
      bookingDetailTab.classList.toggle('hidden', !caps || !caps.canViewClinicalDetails);
    }
    const usersTab = document.getElementById('nav-tab-users');
    if (usersTab) {
      usersTab.classList.toggle('hidden', !caps || !caps.canViewUsers);
    }
    const partnersCard = document.getElementById('marketplace-partners-card');
    if (partnersCard) {
      partnersCard.classList.toggle('hidden', !caps || !caps.canVerifyMarketplacePartners);
    }
    const servicesCard = document.getElementById('marketplace-services-card');
    if (servicesCard) {
      servicesCard.classList.toggle('hidden', !caps || !caps.canVerifyMarketplacePartners);
    }
    const paymentsCard = document.getElementById('marketplace-payments-card');
    if (paymentsCard) {
      paymentsCard.classList.toggle('hidden', !caps || !caps.canManageMarketplaceFinance);
    }
    const refundsCard = document.getElementById('marketplace-refunds-card');
    if (refundsCard) {
      refundsCard.classList.toggle('hidden', !caps || !caps.canManageMarketplaceFinance);
    }
    const payoutsCard = document.getElementById('marketplace-payouts-card');
    if (payoutsCard) {
      payoutsCard.classList.toggle('hidden', !caps || !caps.canManageMarketplaceFinance);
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

    const releaseMatureBtn = document.getElementById('release-mature-settlements-btn');
    if (releaseMatureBtn) {
      releaseMatureBtn.addEventListener('click', async () => {
        try {
          const res = await apiRequest('/api/v1/admin/marketplace/settlements/release-mature', {
            method: 'POST',
          });
          showInlineAlert(
            'marketplace-feedback',
            'Released ' + (res && res.releasedCount !== undefined ? res.releasedCount : 0) + ' mature settlements.',
            'success'
          );
          await loadMarketplaceOperations();
        } catch (err) {
          showInlineAlert('marketplace-feedback', err.message, 'error');
        }
      });
    }
  }

  function formatPaiseAsInr(paise) {
    const num = Number(paise || 0);
    return 'INR ' + (num / 100).toFixed(2) + ' (' + num + ' paise)';
  }

  async function loadMarketplaceOperations() {
    showInlineAlert('marketplace-feedback', '', 'info');
    const partnersBox = document.getElementById('marketplace-partners-container');
    const servicesBox = document.getElementById('marketplace-services-container');
    const paymentsBox = document.getElementById('marketplace-payments-container');
    const refundsBox = document.getElementById('marketplace-refunds-container');
    const reserveBox = document.getElementById('marketplace-reserve-summary');
    const payoutsBox = document.getElementById('marketplace-payouts-container');

    clearNode(partnersBox);
    clearNode(servicesBox);
    clearNode(paymentsBox);
    clearNode(refundsBox);
    clearNode(reserveBox);
    clearNode(payoutsBox);

    try {
      const data = await apiRequest('/api/v1/admin/marketplace/overview');
      const caps = getRoleCapabilities(state.currentUser.role);
      if (caps && caps.canVerifyMarketplacePartners) {
        renderMarketplacePartnersTable(partnersBox, data ? data.partners : []);
        renderMarketplaceServicesTable(servicesBox, data ? data.services : []);
      }
      if (caps && caps.canManageMarketplaceFinance) {
        renderMarketplacePaymentsTable(paymentsBox, data ? data.payments : []);
        renderMarketplaceReserveAndRefunds(
          reserveBox,
          refundsBox,
          data ? data.reserveAccount : null,
          data ? data.refunds : []
        );
        renderMarketplacePayoutsTable(payoutsBox, data ? data.payoutRequests : []);
      }
    } catch (err) {
      showInlineAlert('marketplace-feedback', err.message, 'error');
    }
  }

  function renderMarketplacePartnersTable(container, partners) {
    clearNode(container);
    if (!partners || partners.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No partner profiles registered yet.'));
      return;
    }
    const table = el('table', 'data-table');
    const thead = el('thead');
    const trHead = el('tr');
    ['Display Name', 'Category', 'Registration / Authority', 'Location', 'Verification Status', 'Actions'].forEach(
      (h) => trHead.appendChild(el('th', '', h))
    );
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = el('tbody');
    partners.forEach((p) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', p.displayName || '-'));
      tr.appendChild(el('td', '', p.partnerCategory || '-'));
      tr.appendChild(el('td', '', (p.registrationNumber || '-') + ' (' + (p.licenseAuthority || '-') + ')'));
      tr.appendChild(el('td', '', (p.serviceCity || '-') + ' - ' + (p.servicePincode || '-')));
      const statusTd = el('td');
      statusTd.appendChild(el('span', 'status-pill', p.verificationStatus || '-'));
      tr.appendChild(statusTd);

      const actionTd = el('td');
      const bar = el('div', 'lookup-bar');
      const approveBtn = el('button', 'btn btn-primary', 'Verify & Approve');
      approveBtn.type = 'button';
      approveBtn.addEventListener('click', async () => {
        try {
          await apiRequest('/api/v1/admin/marketplace/partners/' + encodeURIComponent(p.id) + '/verify', {
            method: 'PATCH',
            body: { verificationStatus: 'VERIFIED_APPROVED', isPubliclyListed: true },
          });
          showInlineAlert('marketplace-feedback', 'Partner verified and approved: ' + p.displayName, 'success');
          await loadMarketplaceOperations();
        } catch (err) {
          showInlineAlert('marketplace-feedback', err.message, 'error');
        }
      });

      const suspendBtn = el('button', 'btn btn-danger', 'Suspend Partner');
      suspendBtn.type = 'button';
      suspendBtn.addEventListener('click', async () => {
        try {
          await apiRequest('/api/v1/admin/marketplace/partners/' + encodeURIComponent(p.id) + '/verify', {
            method: 'PATCH',
            body: {
              verificationStatus: 'SUSPENDED',
              rejectionOrSuspensionReason: 'Suspended by Admin via Marketplace Governance Console',
              isPubliclyListed: false,
            },
          });
          showInlineAlert('marketplace-feedback', 'Partner suspended: ' + p.displayName, 'warning');
          await loadMarketplaceOperations();
        } catch (err) {
          showInlineAlert('marketplace-feedback', err.message, 'error');
        }
      });

      bar.appendChild(approveBtn);
      bar.appendChild(suspendBtn);
      actionTd.appendChild(bar);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  function renderMarketplaceServicesTable(container, services) {
    clearNode(container);
    if (!services || services.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No partner service catalog items found.'));
      return;
    }
    const table = el('table', 'data-table');
    const thead = el('thead');
    const trHead = el('tr');
    ['Service Code', 'Title (EN / HI)', 'Delivery Mode', 'Base Price', 'Home Visit Fee', 'Status', 'Action'].forEach(
      (h) => trHead.appendChild(el('th', '', h))
    );
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = el('tbody');
    services.forEach((s) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', s.serviceCode || '-'));
      tr.appendChild(el('td', '', (s.serviceNameEn || '-') + ' / ' + (s.serviceNameHi || '-')));
      tr.appendChild(el('td', '', s.deliveryMode || '-'));
      tr.appendChild(el('td', '', formatPaiseAsInr(s.basePricePaise)));
      tr.appendChild(el('td', '', formatPaiseAsInr(s.homeVisitFeePaise)));
      const stTd = el('td');
      stTd.appendChild(el('span', 'status-pill', s.approvalStatus || '-'));
      tr.appendChild(stTd);

      const actTd = el('td');
      const appBtn = el('button', 'btn btn-primary', 'Approve Service');
      appBtn.type = 'button';
      appBtn.addEventListener('click', async () => {
        try {
          await apiRequest('/api/v1/admin/marketplace/services/' + encodeURIComponent(s.id) + '/approve', {
            method: 'PATCH',
            body: { approvalStatus: 'APPROVED' },
          });
          showInlineAlert('marketplace-feedback', 'Approved service catalog item: ' + s.serviceCode, 'success');
          await loadMarketplaceOperations();
        } catch (err) {
          showInlineAlert('marketplace-feedback', err.message, 'error');
        }
      });
      actTd.appendChild(appBtn);
      tr.appendChild(actTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  function renderMarketplacePaymentsTable(container, payments) {
    clearNode(container);
    if (!payments || payments.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No manual UTR or gateway payment records pending verification.'));
      return;
    }
    const table = el('table', 'data-table');
    const thead = el('thead');
    const trHead = el('tr');
    ['Payment ID', 'Booking ID', 'Channel', 'UTR / Reference', 'Amount', 'Status', 'Finance Action'].forEach((h) =>
      trHead.appendChild(el('th', '', h))
    );
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = el('tbody');
    payments.forEach((pay) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', pay.id));
      tr.appendChild(el('td', '', pay.bookingId));
      tr.appendChild(el('td', '', pay.paymentChannel || '-'));
      tr.appendChild(el('td', '', pay.utrOrBankReference || pay.gatewayPaymentId || '-'));
      tr.appendChild(el('td', '', formatPaiseAsInr(pay.amountPaise)));
      const stTd = el('td');
      stTd.appendChild(el('span', 'status-pill', pay.verificationStatus || '-'));
      tr.appendChild(stTd);

      const actTd = el('td');
      if (pay.verificationStatus === 'PAYMENT_PENDING_VERIFICATION') {
        const bar = el('div', 'lookup-bar');
        const verifyBtn = el('button', 'btn btn-primary', 'Verify UTR (PAID)');
        verifyBtn.type = 'button';
        verifyBtn.addEventListener('click', async () => {
          try {
            await apiRequest('/api/v1/admin/marketplace/payments/' + encodeURIComponent(pay.id) + '/verify', {
              method: 'POST',
              body: {
                verificationStatus: 'VERIFIED_SUCCESS',
                verificationNotes: 'Manual UTR verified against bank statement by Finance Admin',
              },
            });
            showInlineAlert('marketplace-feedback', 'Manual UTR payment verified as PAID.', 'success');
            await loadMarketplaceOperations();
          } catch (err) {
            showInlineAlert('marketplace-feedback', err.message, 'error');
          }
        });

        const rejectBtn = el('button', 'btn btn-danger', 'Reject UTR');
        rejectBtn.type = 'button';
        rejectBtn.addEventListener('click', async () => {
          try {
            await apiRequest('/api/v1/admin/marketplace/payments/' + encodeURIComponent(pay.id) + '/verify', {
              method: 'POST',
              body: {
                verificationStatus: 'VERIFICATION_REJECTED',
                verificationNotes: 'UTR reference mismatch or not received in bank statement',
              },
            });
            showInlineAlert('marketplace-feedback', 'Manual UTR payment rejected.', 'warning');
            await loadMarketplaceOperations();
          } catch (err) {
            showInlineAlert('marketplace-feedback', err.message, 'error');
          }
        });

        bar.appendChild(verifyBtn);
        bar.appendChild(rejectBtn);
        actTd.appendChild(bar);
      } else {
        actTd.appendChild(el('span', 'section-note', 'Completed'));
      }
      tr.appendChild(actTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  function renderMarketplaceReserveAndRefunds(reserveBox, refundsBox, reserve, refunds) {
    clearNode(reserveBox);
    clearNode(refundsBox);
    if (reserve) {
      const card = el('div', 'metric-card');
      card.appendChild(el('p', 'metric-label', 'Platform Refund Reserve Available Balance'));
      card.appendChild(el('p', 'metric-value', formatPaiseAsInr(reserve.availableBalancePaise)));
      reserveBox.appendChild(card);
    }
    if (!refunds || refunds.length === 0) {
      refundsBox.appendChild(el('div', 'empty-state', 'No marketplace refund requests found.'));
      return;
    }
    const table = el('table', 'data-table');
    const thead = el('thead');
    const trHead = el('tr');
    ['Refund ID', 'Booking ID', 'Requested Amount', 'Status', 'Reason', 'Finance Action'].forEach((h) =>
      trHead.appendChild(el('th', '', h))
    );
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = el('tbody');
    refunds.forEach((r) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', r.id));
      tr.appendChild(el('td', '', r.bookingId));
      tr.appendChild(el('td', '', formatPaiseAsInr(r.requestedAmountPaise)));
      const stTd = el('td');
      stTd.appendChild(el('span', 'status-pill', r.refundStatus || '-'));
      tr.appendChild(stTd);
      tr.appendChild(el('td', '', r.reason || '-'));

      const actTd = el('td');
      if (r.refundStatus === 'REFUND_REQUESTED') {
        const procBtn = el('button', 'btn btn-primary', 'Approve & Process Refund');
        procBtn.type = 'button';
        procBtn.addEventListener('click', async () => {
          try {
            await apiRequest('/api/v1/admin/marketplace/refunds/' + encodeURIComponent(r.id) + '/process', {
              method: 'POST',
              body: {
                refundStatus: 'REFUND_COMPLETED',
                approvedAmountPaise: r.requestedAmountPaise,
                allocationMode: 'PROPORTIONAL_REVERSAL',
                externalRefundUtr: 'UTRREF' + Date.now(),
              },
            });
            showInlineAlert('marketplace-feedback', 'Refund processed and ledger updated.', 'success');
            await loadMarketplaceOperations();
          } catch (err) {
            showInlineAlert('marketplace-feedback', err.message, 'error');
          }
        });
        actTd.appendChild(procBtn);
      } else {
        actTd.appendChild(el('span', 'section-note', r.refundStatus || '-'));
      }
      tr.appendChild(actTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    refundsBox.appendChild(table);
  }

  function renderMarketplacePayoutsTable(container, payouts) {
    clearNode(container);
    if (!payouts || payouts.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No partner payout requests found.'));
      return;
    }
    const table = el('table', 'data-table');
    const thead = el('thead');
    const trHead = el('tr');
    ['Payout ID', 'Partner Profile ID', 'Gross Eligible', 'Recovery Deducted', 'Net Disbursed', 'Status', 'Action'].forEach(
      (h) => trHead.appendChild(el('th', '', h))
    );
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = el('tbody');
    payouts.forEach((pr) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', pr.id));
      tr.appendChild(el('td', '', pr.partnerProfileId));
      tr.appendChild(el('td', '', formatPaiseAsInr(pr.grossEligiblePaise)));
      tr.appendChild(el('td', '', formatPaiseAsInr(pr.recoveryDeductedPaise)));
      tr.appendChild(el('td', '', formatPaiseAsInr(pr.netDisbursedPaise)));
      const stTd = el('td');
      stTd.appendChild(el('span', 'status-pill', pr.payoutStatus || '-'));
      tr.appendChild(stTd);

      const actTd = el('td');
      if (pr.payoutStatus === 'REQUESTED' || pr.payoutStatus === 'APPROVED_PROCESSING') {
        const settleBtn = el('button', 'btn btn-primary', 'Mark Settled (UTR)');
        settleBtn.type = 'button';
        settleBtn.addEventListener('click', async () => {
          try {
            await apiRequest('/api/v1/admin/marketplace/payout-requests/' + encodeURIComponent(pr.id) + '/settle', {
              method: 'POST',
              body: {
                payoutStatus: 'SETTLED_PAID',
                bankUtrReference: 'UTRSET' + Date.now(),
              },
            });
            showInlineAlert('marketplace-feedback', 'Partner payout marked SETTLED_PAID.', 'success');
            await loadMarketplaceOperations();
          } catch (err) {
            showInlineAlert('marketplace-feedback', err.message, 'error');
          }
        });
        actTd.appendChild(settleBtn);
      } else {
        actTd.appendChild(el('span', 'section-note', pr.bankUtrReference || pr.payoutStatus || '-'));
      }
      tr.appendChild(actTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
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
