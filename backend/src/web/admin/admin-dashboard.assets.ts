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
  <title>AYUVDWAR Healthcare — Admin Operations Dashboard</title>
  <link rel="stylesheet" href="/admin/styles.css" />
  <script src="/admin/app.js" defer></script>
</head>
<body>
  <header class="topbar">
    <div class="topbar-brand">
      <span class="brand-badge">AYUVDWAR</span>
      <div>
        <h1 class="topbar-title">Clinical &amp; Home-Care Operations</h1>
        <p class="topbar-subtitle">Secure Operations Console · Role-based access · Audited actions</p>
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
        <strong>FINANCE_ADMIN</strong>, <strong>CLINICAL_ADMIN</strong>, and <strong>SUPPORT_ADMIN</strong> accounts only.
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
        <button type="button" id="nav-tab-privacy" class="nav-tab" data-screen="privacy">7. Privacy &amp; Data Rights</button>
        <button type="button" id="nav-tab-storage" class="nav-tab hidden" data-screen="storage">8. Medical File Storage</button>
      </nav>

      <!-- SCREEN 8: SUPER ADMIN PRIVATE MEDICAL STORAGE -->
      <section id="screen-storage" class="screen-panel hidden" aria-labelledby="storage-heading">
        <div class="section-header">
          <div>
            <h2 id="storage-heading" class="section-title">Private Medical File Storage</h2>
            <p class="section-note">SUPER_ADMIN only. Connect the owner-controlled Google Drive account used for encrypted private patient reports. Tokens remain server-side.</p>
          </div>
        </div>
        <div id="storage-feedback" class="inline-alert hidden" role="status"></div>
        <div class="card">
          <h3 class="subsection-title">Google Drive Connection Status</h3>
          <p id="storage-status-label" class="section-note">Loading connection status…</p>
          <div id="storage-status-details" class="detail-grid"></div>
          <div class="filter-actions">
            <button type="button" id="storage-refresh-btn" class="btn btn-secondary">Refresh Status</button>
            <button type="button" id="storage-connect-btn" class="btn btn-primary">Connect Owner Google Drive</button>
          </div>
          <p class="section-note">Connection requires Google OAuth credentials configured by the owner in Render. Do not paste Google secrets into this dashboard or chat. Uploads remain unavailable until the status reports READY.</p>
        </div>
      </section>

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
        <div id="overview-partner-kyc-card" class="card hidden">
          <h3 class="subsection-title">Pending Partner KYC Verification</h3>
          <p id="overview-partner-kyc-summary" class="section-note">Loading partner verification requests…</p>
          <button type="button" id="overview-open-partner-kyc" class="btn btn-primary">
            Open Partner Verification Queue
          </button>
        </div>
        <div id="overview-recent-card" class="card">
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
          <h3 class="subsection-title">Provision Staff / Admin Account (SUPER_ADMIN Only; no additional SUPER_ADMIN accounts)</h3>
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
                <option value="FINANCE_ADMIN">FINANCE_ADMIN</option>
                <option value="CLINICAL_ADMIN">CLINICAL_ADMIN</option>
                <option value="SUPPORT_ADMIN">SUPPORT_ADMIN</option>
                <option value="STAFF_NURSE">STAFF_NURSE</option>
                <option value="GDA">GDA</option>
                <option value="CRITICAL_CARE_NURSE">CRITICAL_CARE_NURSE</option>
                <option value="ICU_NURSE">ICU_NURSE</option>
                <option value="DOCTOR">DOCTOR</option>
                <option value="PHYSIOTHERAPIST">PHYSIOTHERAPIST</option>
                <option value="PHLEBOTOMIST">PHLEBOTOMIST</option>
                <option value="LAB">LAB</option>
                <option value="PHARMACY">PHARMACY</option>
                <option value="DELIVERY">DELIVERY</option>
                <option value="HOSPITAL">HOSPITAL</option>
                <option value="PATIENT">PATIENT</option>
              </select>
            </div>
            <p class="section-note">Provider roles create a login account only. The provider must complete their profile and pass Owner KYC approval before marketplace services can go live.</p>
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
              <option value="PHLEBOTOMIST">PHLEBOTOMIST</option>
              <option value="LAB">LAB</option>
              <option value="PHARMACY">PHARMACY</option>
              <option value="DELIVERY">DELIVERY</option>
              <option value="HOSPITAL">HOSPITAL</option>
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

      <!-- SCREEN 8: PRIVACY, DPDP & DATA RIGHTS OPERATIONS -->
      <section id="screen-privacy" class="screen-panel hidden" aria-labelledby="privacy-heading">
        <div class="section-header">
          <div>
            <h2 id="privacy-heading" class="section-title">Privacy, DPDP &amp; Data Rights / गोपनीयता प्रबंधन</h2>
            <p class="section-note">Restricted to SUPER_ADMIN and OPERATIONS_ADMIN. Finance roles cannot view patient privacy or clinical records.</p>
          </div>
          <button type="button" id="privacy-refresh-btn" class="btn btn-secondary">Refresh Queue</button>
        </div>
        <div id="privacy-feedback" class="inline-alert hidden" role="status"></div>
        <div class="card">
          <h3 class="subsection-title">Patient Account Requests / खाता निष्क्रिय या हटाने के अनुरोध</h3>
          <p class="section-note">Approval can deactivate an account or irreversibly anonymize personal identifiers. Review retention blockers before deciding.</p>
          <div id="privacy-account-requests-container" class="table-responsive"></div>
        </div>
        <div class="card">
          <h3 class="subsection-title">Privacy Grievances / गोपनीयता शिकायतें</h3>
          <p class="section-note">Record review progress and resolution notes. Every decision is appended to the audit trail.</p>
          <div id="privacy-grievances-container" class="table-responsive"></div>
        </div>
        <div class="card">
          <h3 class="subsection-title">Data Rights Requests / डेटा अधिकार अनुरोध</h3>
          <p class="section-note">Read-only history of portability, correction and erasure requests. Completed requests are shown with their recorded outcome.</p>
          <div id="privacy-data-rights-container" class="table-responsive"></div>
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
          <p class="section-note">Partner records are reviewable by Operations and Clinical Admin. Only SUPER_ADMIN (AYUVDWAR Owner) can approve or suspend a partner.</p>
          <div id="marketplace-partners-container" class="table-responsive"></div>
        </div>

        <div id="collector-approvals-card" class="card hidden">
          <h3 class="subsection-title">Lab Collector Enrollment Requests</h3>
          <p class="section-note">Review collector requests submitted by verified laboratories. Only active phlebotomist accounts can be approved.</p>
          <div id="collector-approvals-container" class="table-responsive"></div>
        </div>

        <div id="partner-credential-review-card" class="card hidden">
          <h3 class="subsection-title">Partner Licence &amp; Credential Evidence (Owner only)</h3>
          <p class="section-note">Private partner documents. Only the Super Admin can inspect, download, approve, reject, or request changes.</p>
          <div id="partner-credential-review-feedback" class="inline-alert hidden" role="status"></div>
          <div id="partner-credential-review-container" class="table-responsive"></div>
        </div>

        <!-- 7B. Service Catalog Approval (SUPER_ADMIN, OPERATIONS_ADMIN, CLINICAL_ADMIN) -->
        <div id="marketplace-services-card" class="card">
          <h3 class="subsection-title">2. Partner Service Catalog Approval Queue</h3>
          <div id="marketplace-services-container" class="table-responsive"></div>
        </div>
        <div id="marketplace-lab-tests-card" class="card">
          <h3 class="subsection-title">3. Lab Test Selection Review Queue</h3>
          <p class="section-note">Only submitted lab tests appear here. Approval requires a verified lab, a valid partner-entered price and duration. Approval publishes the test to the patient catalog.</p>
          <div id="marketplace-lab-tests-container" class="table-responsive"></div>
        </div>
        <div id="marketplace-disputes-card" class="card hidden">
          <h3 class="subsection-title">3. Service Disputes &amp; Support Resolution</h3>
          <p class="section-note">Queue overview only. Case descriptions are encrypted at rest and are not exposed in this list; resolution controls remain unavailable until a dedicated, audited case-detail view is implemented.</p>
          <div id="marketplace-disputes-container" class="table-responsive"></div>
        </div>
        <div id="marketplace-recoveries-card" class="card hidden">
          <h3 class="subsection-title">4. Partner Recovery Ledger (Read-only)</h3>
          <p class="section-note">Outstanding recovery balances for Finance and Owner review. Repayment, waiver and deductions require separate controlled workflows.</p>
          <div id="marketplace-recoveries-container" class="table-responsive"></div>
        </div>

        <!-- 7C. Manual UTR Payment Verification (SUPER_ADMIN, FINANCE_ADMIN) -->
        <div id="marketplace-payout-accounts-card" class="card hidden">
          <h3 class="subsection-title">5. Partner Bank Account Verification</h3>
          <p class="section-note">Verify beneficiary details before partner payouts. Only masked destination details are displayed.</p>
          <div id="marketplace-payout-accounts-container" class="table-responsive"></div>
        </div>
        <div id="marketplace-payments-card" class="card">
          <div class="section-heading-row">
            <h3 class="subsection-title">6. Pending UPI Payments <span id="marketplace-payments-pending-count" class="status-pill">0 pending</span></h3>
            <button type="button" id="marketplace-payments-refresh" class="btn btn-outline">Refresh payments</button>
          </div>
          <p class="section-note">
            New payment references appear here for Finance/Admin review. Confirm payment only after matching the reference with the bank statement. This page never marks a payment successful automatically.
          </p>
          <div id="marketplace-payments-container" class="table-responsive"></div>
          <div class="section-heading-row" style="margin-top:18px">
            <h4 class="subsection-title">Admin payment alerts <span id="admin-payment-alert-count" class="status-pill">0 unread</span></h4>
            <button type="button" id="admin-payment-alerts-refresh" class="btn btn-outline">Refresh alerts</button>
          </div>
          <div id="admin-payment-alerts-container" class="table-responsive"></div>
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

button:focus-visible,
input:focus-visible,
select:focus-visible {
  outline: 3px solid #14b8a6;
  outline-offset: 2px;
}

.data-table th {
  position: sticky;
  top: 0;
  z-index: 1;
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


.admin-ai-widget { position: fixed; right: 18px; bottom: 18px; z-index: 3000; font-family: inherit; }
.admin-ai-panel { display: none; flex-direction: column; width: min(92vw, 360px); height: min(68vh, 500px); margin-bottom: 10px; overflow: hidden; color: #17352e; background: #fff; border: 1px solid #d8e7df; border-radius: 14px; box-shadow: 0 12px 38px rgba(0,0,0,.2); }
.admin-ai-panel.open { display: flex; }
.admin-ai-header { display: flex; align-items: center; justify-content: space-between; padding: 12px; color: #fff; background: #075B49; }
.admin-ai-close { border: 0; color: #fff; background: transparent; font-size: 22px; cursor: pointer; }
.admin-ai-chat { flex: 1; overflow-y: auto; padding: 12px; background: #f7faf8; font-size: 13px; white-space: pre-wrap; overflow-wrap: anywhere; }
.admin-ai-footer { padding: 10px; background: #fff; border-top: 1px solid #e1ebe5; }
.admin-ai-consent { display: flex; gap: 7px; align-items: flex-start; margin-bottom: 7px; font-size: 11px; line-height: 1.35; }
.admin-ai-input { width: 100%; box-sizing: border-box; resize: vertical; padding: 8px; border: 1px solid #cbdcd2; border-radius: 8px; font: inherit; }
.admin-ai-send { margin-top: 7px; }
.admin-ai-status { margin: 6px 0 0; color: #64766e; font-size: 11px; }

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
      canReviewMarketplacePartners:
        role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN' || role === 'CLINICAL_ADMIN',
      canApproveMarketplacePartners: role === 'SUPER_ADMIN',
      canVerifyMarketplaceServices:
        role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN' || role === 'CLINICAL_ADMIN',
      canResolveDisputes:
        role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN' || role === 'CLINICAL_ADMIN' || role === 'SUPPORT_ADMIN',
      canManageMarketplaceFinance: role === 'SUPER_ADMIN' || role === 'FINANCE_ADMIN',
      canViewPrivacyRequests: role === 'SUPER_ADMIN' || role === 'OPERATIONS_ADMIN',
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
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 75000);
    try {
      response = await fetch(path, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        credentials: 'same-origin',
        signal: controller.signal,
      });
    } catch (fetchError) {
      const timedOut = fetchError && fetchError.name === 'AbortError';
      const offlineError = new Error(
        timedOut
          ? 'The backend is taking too long to wake up. Please retry in a minute.'
          : 'Network error: Unable to reach AYUVDWAR backend server.'
      );
      offlineError.status = 0;
      throw offlineError;
    } finally {
      window.clearTimeout(timeoutId);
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
    const aiWidget = document.getElementById('admin-gemini-assistant');
    if (aiWidget) aiWidget.remove();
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
      privacy: document.getElementById('screen-privacy'),
      storage: document.getElementById('screen-storage'),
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
    if (screenName === 'privacy') loadPrivacyOperations();
    if (screenName === 'storage') loadMedicalStorageStatus();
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
    const marketplaceTab = document.getElementById('nav-tab-marketplace');
    if (marketplaceTab) {
      marketplaceTab.classList.toggle(
        'hidden',
        !caps || (!caps.canReviewMarketplacePartners && !caps.canManageMarketplaceFinance && !caps.canResolveDisputes)
      );
    }
    const storageTab = document.getElementById('nav-tab-storage');
    if (storageTab) storageTab.classList.toggle('hidden', !user || user.role !== 'SUPER_ADMIN');
    const privacyTab = document.getElementById('nav-tab-privacy');
    if (privacyTab) {
      privacyTab.classList.toggle('hidden', !caps || !caps.canViewPrivacyRequests);
    }
    const recentBookingsCard = document.getElementById('overview-recent-card');
    if (recentBookingsCard) {
      recentBookingsCard.classList.toggle('hidden', !caps || !caps.canViewBookings);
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
      partnersCard.classList.toggle('hidden', !caps || !caps.canReviewMarketplacePartners);
    }
    const servicesCard = document.getElementById('marketplace-services-card');
    if (servicesCard) {
      servicesCard.classList.toggle('hidden', !caps || !caps.canVerifyMarketplaceServices);
    }
    const paymentsCard = document.getElementById('marketplace-payments-card');
    if (paymentsCard) {
      paymentsCard.classList.toggle('hidden', !caps || !caps.canManageMarketplaceFinance);
    }
    const refundsCard = document.getElementById('marketplace-refunds-card');
    if (refundsCard) {
      refundsCard.classList.toggle('hidden', !caps || !caps.canManageMarketplaceFinance);
    }
    const payoutAccountsCard = document.getElementById('marketplace-payout-accounts-card');
    if (payoutAccountsCard) {
      payoutAccountsCard.classList.toggle('hidden', !caps || !caps.canManageMarketplaceFinance);
    }
    const payoutsCard = document.getElementById('marketplace-payouts-card');
    if (payoutsCard) {
      payoutsCard.classList.toggle('hidden', !caps || !caps.canManageMarketplaceFinance);
    }
    const disputesCard = document.getElementById('marketplace-disputes-card');
    if (disputesCard) {
      disputesCard.classList.toggle('hidden', !caps || !caps.canResolveDisputes);
    }
    const recoveriesCard = document.getElementById('marketplace-recoveries-card');
    if (recoveriesCard) {
      recoveriesCard.classList.toggle('hidden', !caps || !caps.canManageMarketplaceFinance);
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
      if (!caps || !caps.canAccessDashboard) {
        throw new Error('Your account is not authorized for the Admin Dashboard.');
      }

      // Request only datasets explicitly allowed for this role. Hiding a tab is not
      // an authorization boundary, and forbidden API calls must not be made at all.
      const [health, bookingsData, usersData, auditData, marketplaceData] = await Promise.all([
        apiRequest('/api/v1/health'),
        caps.canViewBookings
          ? apiRequest('/api/v1/admin/home-care/bookings?limit=5&offset=0')
          : Promise.resolve(null),
        caps.canViewUsers
          ? apiRequest('/api/v1/admin/users?limit=5&offset=0')
          : Promise.resolve(null),
        caps.canViewAuditLogs
          ? apiRequest('/api/v1/admin/audit-logs?limit=5&offset=0')
          : Promise.resolve(null),
        (caps.canReviewMarketplacePartners || caps.canManageMarketplaceFinance || caps.canResolveDisputes)
          ? apiRequest('/api/v1/admin/marketplace/overview')
          : Promise.resolve(null),
      ]);
      clearNode(metricsNode);

      const cards = [
        {
          label: 'Backend Service Health',
          value: health && health.status === 'ok' ? 'ONLINE (OK)' : 'DEGRADED',
        },
      ];
      if (caps.canViewBookings) {
        cards.push({
          label: 'Total Home-Care Bookings',
          value: bookingsData && bookingsData.pagination ? bookingsData.pagination.total : 0,
        });
      }
      if (caps.canViewUsers) {
        cards.push({
          label: 'Registered User Accounts',
          value: usersData && usersData.pagination ? usersData.pagination.total : 0,
        });
      }
      if (caps.canViewAuditLogs) {
        cards.push({
          label: 'Recorded Audit Events',
          value: auditData && auditData.pagination ? auditData.pagination.total : 0,
        });
      }
      const pendingPartnerCount = marketplaceData && Array.isArray(marketplaceData.partners)
        ? marketplaceData.partners.filter((partner) => partner.verificationStatus === 'PENDING_ADMIN_REVIEW').length
        : 0;
      if (caps.canReviewMarketplacePartners) {
        cards.push({
          label: 'Pending Partner KYC Requests',
          value: pendingPartnerCount,
        });
        const pendingServices = marketplaceData && Array.isArray(marketplaceData.services)
          ? marketplaceData.services.filter((item) => item.approvalStatus === 'PENDING_APPROVAL').length
          : 0;
        cards.push({ label: 'Service Catalogs Awaiting Review', value: pendingServices });
        const kycCard = document.getElementById('overview-partner-kyc-card');
        const kycSummary = document.getElementById('overview-partner-kyc-summary');
        if (kycCard) kycCard.classList.remove('hidden');
        if (kycSummary) {
          kycSummary.textContent = pendingPartnerCount > 0
            ? pendingPartnerCount + ' partner KYC request(s) are waiting for review. Open the queue to inspect each application.'
            : 'No partner KYC requests are currently waiting for review.';
        }
      }

      if (caps.canResolveDisputes) {
        const openDisputes = marketplaceData && Array.isArray(marketplaceData.disputes)
          ? marketplaceData.disputes.filter((item) => item.status === 'OPEN' || item.status === 'UNDER_ADMIN_REVIEW').length
          : 0;
        cards.push({ label: 'Open Service Disputes', value: openDisputes });
      }
      if (caps.canManageMarketplaceFinance && marketplaceData) {
        cards.push({ label: 'Payout Accounts Awaiting Verification', value: (marketplaceData.payoutAccounts || []).filter((item) => item.verificationStatus === 'PENDING_VERIFICATION').length });
        cards.push({ label: 'Payments Awaiting Verification', value: (marketplaceData.payments || []).filter((item) => item.verificationStatus === 'PENDING').length });
        cards.push({ label: 'Refund Requests', value: (marketplaceData.refunds || []).filter((item) => item.refundStatus === 'REFUND_REQUESTED').length });
        cards.push({ label: 'Partner Payout Requests', value: (marketplaceData.payoutRequests || []).filter((item) => item.payoutStatus === 'REQUESTED' || item.payoutStatus === 'APPROVED_PROCESSING').length });
      }
      cards.forEach((item) => {
        const card = el('div', 'metric-card');
        card.appendChild(el('p', 'metric-label', item.label));
        card.appendChild(el('p', 'metric-value', item.value));
        metricsNode.appendChild(card);
      });

      if (caps.canViewBookings) {
        renderBookingsTable(
          recentNode,
          bookingsData && Array.isArray(bookingsData.items) ? bookingsData.items : []
        );
      } else {
        clearNode(recentNode);
      }
    } catch (err) {
      clearNode(metricsNode);
      clearNode(recentNode);
      showBanner(err.message, err.status === 0 ? 'warning' : 'error');
    }
  }

  const openPartnerKycButton = document.getElementById('overview-open-partner-kyc');
  if (openPartnerKycButton) {
    openPartnerKycButton.addEventListener('click', () => switchScreen('marketplace'));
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

  function initAdminAiAssistant() {
    if (document.getElementById('admin-gemini-assistant')) return;
    const root = document.createElement('div');
    root.id = 'admin-gemini-assistant';
    root.className = 'admin-ai-widget';

    const panel = document.createElement('section');
    panel.className = 'admin-ai-panel';
    panel.setAttribute('aria-label', 'AYUVDWAR AI assistant');

    const header = document.createElement('div');
    header.className = 'admin-ai-header';
    const heading = document.createElement('strong');
    heading.textContent = 'AYUVDWAR AI Assistant';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'admin-ai-close';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close AI assistant');
    close.addEventListener('click', () => {
      panel.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    });
    header.append(heading, close);

    const chat = document.createElement('div');
    chat.className = 'admin-ai-chat';
    chat.textContent = 'Ask about AYUVDWAR operations and admin workflows. Do not enter patient names, contact details, medical records, passwords or OTPs.';

    const footer = document.createElement('div');
    footer.className = 'admin-ai-footer';
    const consentLabel = document.createElement('label');
    consentLabel.className = 'admin-ai-consent';
    const consent = document.createElement('input');
    consent.type = 'checkbox';
    const consentText = document.createElement('span');
    consentText.textContent = 'I agree that this message will be sent to Google Gemini to generate a reply. Do not include patient-identifying or clinical information.';
    consentLabel.append(consent, consentText);

    const input = document.createElement('textarea');
    input.rows = 2;
    input.maxLength = 4000;
    input.placeholder = 'Write your question…';
    input.className = 'admin-ai-input';
    const send = document.createElement('button');
    send.type = 'button';
    send.textContent = 'Send message';
    send.className = 'btn btn-primary btn-block admin-ai-send';
    const status = document.createElement('p');
    status.className = 'admin-ai-status';
    status.setAttribute('role', 'status');

    send.addEventListener('click', async () => {
      const message = input.value.trim();
      if (!message || !consent.checked || send.disabled) return;
      send.disabled = true;
      consent.checked = false;
      input.value = '';
      const userLine = document.createElement('p');
      userLine.textContent = 'You: ' + message;
      chat.appendChild(userLine);
      status.textContent = 'Preparing a reply…';
      try {
        const result = await apiRequest('/api/v1/ai/chat', {
          method: 'POST',
          body: { message, externalAiConsent: true },
        });
        const answerLine = document.createElement('p');
        answerLine.textContent = 'AYUVDWAR AI: ' + (result && result.answer ? result.answer : 'No response returned.');
        chat.appendChild(answerLine);
        status.textContent = 'AI-generated information. Not a substitute for professional judgement.';
      } catch (err) {
        status.textContent = err && err.message ? err.message : 'Unable to get a reply. Please try again.';
      } finally {
        send.disabled = false;
        chat.scrollTop = chat.scrollHeight;
      }
    });

    footer.append(consentLabel, input, send, status);
    panel.append(header, chat, footer);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.textContent = 'AI Assistant';
    toggle.className = 'btn btn-primary admin-ai-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.addEventListener('click', () => {
      const opening = !panel.classList.contains('open');
      panel.classList.toggle('open', opening);
      toggle.setAttribute('aria-expanded', opening ? 'true' : 'false');
    });
    root.append(panel, toggle);
    document.body.appendChild(root);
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
    initAdminAiAssistant();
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

    const storageRefresh = document.getElementById('storage-refresh-btn');
    if (storageRefresh) storageRefresh.addEventListener('click', () => loadMedicalStorageStatus());
    const storageConnect = document.getElementById('storage-connect-btn');
    if (storageConnect) storageConnect.addEventListener('click', async () => {
      if (!state.currentUser || state.currentUser.role !== 'SUPER_ADMIN') {
        showInlineAlert('storage-feedback', 'Only the active Super Admin can connect private medical storage.', 'error');
        return;
      }
      storageConnect.disabled = true;
      try {
        const result = await apiRequest('/api/v1/admin/storage/google-drive/auth-url', { method: 'POST' });
        const target = new URL(result && result.authorizationUrl ? result.authorizationUrl : '');
        if (target.origin !== 'https://accounts.google.com' || target.pathname !== '/o/oauth2/v2/auth') {
          throw new Error('The server returned an unexpected Google authorization destination.');
        }
        window.location.assign(target.toString());
      } catch (err) {
        showInlineAlert('storage-feedback', err.message, 'error');
        storageConnect.disabled = false;
      }
    });

    const privacyRefresh = document.getElementById('privacy-refresh-btn');
    if (privacyRefresh) privacyRefresh.addEventListener('click', () => loadPrivacyOperations());

    const adminAlertsRefresh = document.getElementById('admin-payment-alerts-refresh');
    if (adminAlertsRefresh) adminAlertsRefresh.addEventListener('click', () => loadAdminPaymentAlerts());

    const paymentsRefresh = document.getElementById('marketplace-payments-refresh');
    if (paymentsRefresh) paymentsRefresh.addEventListener('click', async () => {
      if (!state.currentUser || !['SUPER_ADMIN', 'FINANCE_ADMIN'].includes(state.currentUser.role)) {
        showInlineAlert('marketplace-feedback', 'इस काम की अनुमति आपके खाते में नहीं है।', 'error');
        return;
      }
      paymentsRefresh.disabled = true;
      try {
        await loadMarketplaceOperations();
      } finally {
        paymentsRefresh.disabled = false;
      }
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
        if (!window.confirm('Release only settlements that have completed the configured 24-hour maturity window? This changes payout eligibility; it does not transfer money.')) return;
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

  async function loadMedicalStorageStatus() {
    const feedback = document.getElementById('storage-feedback');
    const label = document.getElementById('storage-status-label');
    const details = document.getElementById('storage-status-details');
    const connectButton = document.getElementById('storage-connect-btn');
    if (!state.currentUser || state.currentUser.role !== 'SUPER_ADMIN') {
      showInlineAlert('storage-feedback', 'Access denied: private medical storage is restricted to SUPER_ADMIN.', 'error');
      return;
    }
    clearNode(details);
    if (label) label.textContent = 'Checking private storage configuration…';
    if (connectButton) connectButton.disabled = true;
    showInlineAlert('storage-feedback', '', 'info');
    try {
      const status = await apiRequest('/api/v1/admin/storage/google-drive/status');
      const rows = [
        ['Connection', status.status || 'UNKNOWN'],
        ['Ready for patient uploads', status.isReadyForUploads ? 'YES' : 'NO'],
        ['OAuth credentials configured', status.isConfiguredInEnv ? 'YES' : 'NO'],
        ['Token encryption key configured', status.hasEncryptionKeyConfigured ? 'YES' : 'NO'],
        ['Connected Google account', status.connectedAccountEmail || 'Not connected'],
        ['Private folder', status.rootFolderName || 'AYUVDWAR Medical Reports'],
        ['Last connection time', status.connectedAt ? new Date(status.connectedAt).toLocaleString() : '—'],
        ['Upload failures recorded', String(status.uploadFailureCount || 0)],
      ];
      rows.forEach(([name, value]) => {
        const item = el('div', 'card');
        item.appendChild(el('strong', '', name));
        item.appendChild(el('p', 'section-note', value));
        details.appendChild(item);
      });
      if (label) {
        label.textContent = status.isReadyForUploads
          ? 'Private storage is connected and reports can be uploaded.'
          : 'Private storage is not ready. Patient uploads must remain disabled until every required check passes.';
      }
      if (connectButton) {
        connectButton.disabled = !status.isConfiguredInEnv || !status.hasEncryptionKeyConfigured || status.isReadyForUploads;
        connectButton.textContent = status.isReadyForUploads ? 'Google Drive Connected' : 'Connect Owner Google Drive';
      }
      if (!status.isConfiguredInEnv || !status.hasEncryptionKeyConfigured) {
        showInlineAlert('storage-feedback', 'Server setup is incomplete. Configure the required Google OAuth credentials and token encryption key in Render before connecting.', 'error');
      } else if (status.isReadyForUploads) {
        showInlineAlert('storage-feedback', 'Connection verified by the backend. A real file upload/download smoke test is still required before public launch.', 'success');
      } else {
        showInlineAlert('storage-feedback', 'Server configuration is present, but the Super Admin Google Drive authorization is not complete.', 'info');
      }
    } catch (err) {
      if (label) label.textContent = 'Unable to read storage status.';
      showInlineAlert('storage-feedback', err.message, 'error');
      if (connectButton) connectButton.disabled = true;
    }
  }

  async function loadPrivacyOperations() {
    const caps = getRoleCapabilities(state.currentUser && state.currentUser.role);
    const accountBox = document.getElementById('privacy-account-requests-container');
    const grievanceBox = document.getElementById('privacy-grievances-container');
    const dataRightsBox = document.getElementById('privacy-data-rights-container');
    [accountBox, grievanceBox, dataRightsBox].forEach(clearNode);
    if (!caps || !caps.canViewPrivacyRequests) {
      showInlineAlert('privacy-feedback', 'Access denied: privacy queues are restricted to SUPER_ADMIN and OPERATIONS_ADMIN.', 'error');
      return;
    }
    showInlineAlert('privacy-feedback', 'Loading privacy and data-rights queues…', 'info');
    try {
      const data = await apiRequest('/api/v1/admin/privacy/overview');
      const accounts = Array.isArray(data && data.accountLifecycleRequests) ? data.accountLifecycleRequests : [];
      const grievances = Array.isArray(data && data.grievances) ? data.grievances : [];
      const rights = Array.isArray(data && data.dataRightsRequests) ? data.dataRightsRequests : [];

      if (!accounts.length) {
        accountBox.appendChild(el('div', 'empty-state', 'No patient account requests found.'));
      } else {
        const table = el('table', 'data-table');
        const head = el('thead');
        const hr = el('tr');
        ['Reference', 'Patient', 'Request', 'Status', 'Reason / Retention', 'Decision', 'Review Notes', 'Action'].forEach(x => hr.appendChild(el('th', '', x)));
        head.appendChild(hr); table.appendChild(head);
        const body = el('tbody');
        accounts.forEach(item => {
          const tr = el('tr');
          tr.appendChild(el('td', '', item.referenceId || '-'));
          tr.appendChild(el('td', '', item.patientId || item.patientUserId || '-'));
          tr.appendChild(el('td', '', item.requestType || '-'));
          tr.appendChild(el('td', '', item.status || '-'));
          const blockers = item.retentionSummary && Array.isArray(item.retentionSummary.activeBlockerReasons)
            ? item.retentionSummary.activeBlockerReasons.join('; ')
            : '';
          tr.appendChild(el('td', '', [item.reason || '', blockers].filter(Boolean).join(' | ') || '-'));
          const decisionCell = el('td');
          const decision = el('select');
          [['PLACE_ON_HOLD','Place on hold'],['REJECT','Reject'],['APPROVE','Approve']].forEach(([v,l]) => {
            const option = el('option'); option.value = v; option.textContent = l; decision.appendChild(option);
          });
          decisionCell.appendChild(decision); tr.appendChild(decisionCell);
          const notesCell = el('td');
          const notes = el('input'); notes.type = 'text'; notes.maxLength = 500; notes.placeholder = 'Required review reason (min 5 chars)'; notesCell.appendChild(notes); tr.appendChild(notesCell);
          const actionCell = el('td');
          const action = el('button', 'btn btn-primary', 'Submit review'); action.type = 'button';
          action.addEventListener('click', async () => {
            const reviewNotes = notes.value.trim();
            if (reviewNotes.length < 5) { showInlineAlert('privacy-feedback', 'Please enter at least 5 characters of review notes.', 'error'); notes.focus(); return; }
            if (decision.value === 'APPROVE' && !window.confirm('Warning: approval may deactivate this account or permanently anonymize personal identifiers. Confirm only after checking retention blockers. Continue?')) return;
            action.disabled = true;
            try {
              await apiRequest('/api/v1/admin/privacy/account-requests/' + encodeURIComponent(item.referenceId || item.requestId) + '/review', {
                method: 'POST', body: { decision: decision.value, reviewNotes }
              });
              showInlineAlert('privacy-feedback', 'Account request review saved successfully.', 'success');
              await loadPrivacyOperations();
            } catch (err) {
              showInlineAlert('privacy-feedback', err.message, 'error');
              action.disabled = false;
            }
          });
          actionCell.appendChild(action); tr.appendChild(actionCell); body.appendChild(tr);
        });
        table.appendChild(body); accountBox.appendChild(table);
      }

      if (!grievances.length) {
        grievanceBox.appendChild(el('div', 'empty-state', 'No privacy grievances found.'));
      } else {
        const table = el('table', 'data-table');
        const head = el('thead'); const hr = el('tr');
        ['Reference', 'Category', 'Subject / Description', 'Status', 'Resolution Notes', 'Action'].forEach(x => hr.appendChild(el('th', '', x)));
        head.appendChild(hr); table.appendChild(head);
        const body = el('tbody');
        grievances.forEach(item => {
          const tr = el('tr');
          tr.appendChild(el('td', '', item.referenceId || '-'));
          tr.appendChild(el('td', '', item.category || '-'));
          tr.appendChild(el('td', '', (item.subject || '-') + ' — ' + (item.description || '')));
          tr.appendChild(el('td', '', item.status || '-'));
          const notesCell = el('td');
          const notes = el('input'); notes.type = 'text'; notes.maxLength = 500; notes.placeholder = 'Required notes (min 5 chars)'; notes.value = item.resolutionNotes || ''; notesCell.appendChild(notes); tr.appendChild(notesCell);
          const actionCell = el('td');
          const status = el('select');
          [['IN_REVIEW','Mark in review'],['RESOLVED','Resolve']].forEach(([v,l]) => { const option = el('option'); option.value = v; option.textContent = l; status.appendChild(option); });
          status.value = item.status === 'RESOLVED' ? 'RESOLVED' : 'IN_REVIEW';
          actionCell.appendChild(status);
          const action = el('button', 'btn btn-primary', 'Save'); action.type = 'button';
          action.disabled = item.status === 'RESOLVED';
          action.addEventListener('click', async () => {
            const resolutionNotes = notes.value.trim();
            if (resolutionNotes.length < 5) { showInlineAlert('privacy-feedback', 'Please enter at least 5 characters of resolution notes.', 'error'); notes.focus(); return; }
            action.disabled = true;
            try {
              await apiRequest('/api/v1/admin/privacy/grievances/' + encodeURIComponent(item.referenceId || item.grievanceId) + '/review', {
                method: 'POST', body: { status: status.value, resolutionNotes }
              });
              showInlineAlert('privacy-feedback', 'Privacy grievance updated successfully.', 'success');
              await loadPrivacyOperations();
            } catch (err) {
              showInlineAlert('privacy-feedback', err.message, 'error');
              action.disabled = false;
            }
          });
          actionCell.appendChild(action); tr.appendChild(actionCell); body.appendChild(tr);
        });
        table.appendChild(body); grievanceBox.appendChild(table);
      }

      if (!rights.length) {
        dataRightsBox.appendChild(el('div', 'empty-state', 'No data-rights requests found.'));
      } else {
        const table = el('table', 'data-table');
        const head = el('thead'); const hr = el('tr');
        ['Reference', 'Patient', 'Request Type', 'Status', 'Requested Fields', 'Outcome', 'Updated'].forEach(x => hr.appendChild(el('th', '', x)));
        head.appendChild(hr); table.appendChild(head);
        const body = el('tbody');
        rights.forEach(item => {
          const tr = el('tr');
          [item.referenceId || '-', item.patientUserId || '-', item.requestType || '-', item.status || '-', Array.isArray(item.targetFields) ? item.targetFields.join(', ') : '-', item.resolutionNotes || '-', item.updatedAt || item.createdAt || '-'].forEach(value => tr.appendChild(el('td', '', value)));
          body.appendChild(tr);
        });
        table.appendChild(body); dataRightsBox.appendChild(table);
      }
      showInlineAlert('privacy-feedback', 'Privacy queues loaded. Changes are recorded in the audit log.', 'success');
    } catch (err) {
      showInlineAlert('privacy-feedback', err.message, 'error');
    }
  }

  function formatPaiseAsInr(paise) {
    const num = Number(paise || 0);
    return 'INR ' + (num / 100).toFixed(2) + ' (' + num + ' paise)';
  }

  async function loadCollectorApprovalQueue() {
    const card = document.getElementById('collector-approvals-card');
    const container = document.getElementById('collector-approvals-container');
    const role = state.currentUser && state.currentUser.role;
    if (!card || !container || !['SUPER_ADMIN', 'OPERATIONS_ADMIN'].includes(role)) {
      if (card) card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');
    clearNode(container);
    try {
      const result = await apiRequest('/api/v1/admin/lab-staff/pending');
      const items = Array.isArray(result) ? result : [];
      if (!items.length) {
        container.appendChild(el('div', 'empty-state', 'No lab collector requests are waiting for approval.'));
        return;
      }
      const table = el('table', 'data-table');
      const head = el('thead');
      const header = el('tr');
      ['Collector', 'Registered mobile', 'Laboratory', 'City', 'Requested', 'Action'].forEach((label) => header.appendChild(el('th', '', label)));
      head.appendChild(header);
      table.appendChild(head);
      const body = el('tbody');
      items.forEach((item) => {
        const row = el('tr');
        row.appendChild(el('td', '', item.collectorName || '-'));
        row.appendChild(el('td', '', item.collectorMobile || '-'));
        row.appendChild(el('td', '', item.labName || '-'));
        row.appendChild(el('td', '', item.labCity || '-'));
        row.appendChild(el('td', '', item.requestedAt ? new Date(item.requestedAt).toLocaleString('en-IN') : '-'));
        const actions = el('td');
        const approve = el('button', 'btn btn-primary', 'Approve');
        approve.type = 'button';
        approve.addEventListener('click', async () => {
          approve.disabled = true;
          try {
            await apiRequest('/api/v1/admin/lab-staff/' + encodeURIComponent(item.id) + '/approval', {
              method: 'PATCH', body: { approved: true },
            });
            showInlineAlert('marketplace-feedback', 'Collector approved. The laboratory can now assign this collector.', 'success');
            await loadCollectorApprovalQueue();
          } catch {
            approve.disabled = false;
            showInlineAlert('marketplace-feedback', 'Could not approve this collector. Refresh and try again.', 'error');
          }
        });
        const reject = el('button', 'btn btn-danger', 'Decline');
        reject.type = 'button';
        reject.addEventListener('click', async () => {
          reject.disabled = true;
          try {
            await apiRequest('/api/v1/admin/lab-staff/' + encodeURIComponent(item.id) + '/approval', {
              method: 'PATCH', body: { approved: false },
            });
            showInlineAlert('marketplace-feedback', 'Collector request declined.', 'warning');
            await loadCollectorApprovalQueue();
          } catch {
            reject.disabled = false;
            showInlineAlert('marketplace-feedback', 'Could not update this request. Refresh and try again.', 'error');
          }
        });
        actions.appendChild(approve);
        actions.appendChild(reject);
        row.appendChild(actions);
        body.appendChild(row);
      });
      table.appendChild(body);
      container.appendChild(table);
    } catch {
      showInlineAlert('marketplace-feedback', 'Could not load collector requests. Please try again.', 'error');
    }
  }

  async function loadAdminPaymentAlerts() {
    const container = document.getElementById('admin-payment-alerts-container');
    const count = document.getElementById('admin-payment-alert-count');
    if (!container || !state.currentUser || !['SUPER_ADMIN', 'FINANCE_ADMIN', 'OPERATIONS_ADMIN'].includes(state.currentUser.role)) return;
    clearNode(container);
    try {
      const result = await apiRequest('/api/v1/admin/notifications?limit=20');
      const items = result && Array.isArray(result.items) ? result.items : [];
      if (count) count.textContent = (result && Number(result.unreadCount) || 0) + ' unread';
      if (!items.length) {
        container.appendChild(el('div', 'empty-state', 'No new admin alerts.'));
        return;
      }
      items.forEach((item) => {
        const row = el('div', 'notification-row');
        const copy = el('div', 'notification-copy');
        copy.appendChild(el('strong', '', item.titleHi || item.titleEn || 'Payment alert'));
        copy.appendChild(el('p', 'section-note', item.bodyHi || item.bodyEn || 'A payment needs review.'));
        copy.appendChild(el('small', 'muted', new Date(item.createdAt).toLocaleString()));
        row.appendChild(copy);
        if (!item.readAt) {
          const read = el('button', 'btn btn-outline', 'Mark read');
          read.type = 'button';
          read.addEventListener('click', async () => {
            read.disabled = true;
            try {
              await apiRequest('/api/v1/admin/notifications/' + encodeURIComponent(item.id) + '/read', { method: 'PATCH' });
              await loadAdminPaymentAlerts();
            } catch (error) {
              read.disabled = false;
              showInlineAlert('marketplace-feedback', error.message || 'Could not update alert.', 'error');
            }
          });
          row.appendChild(read);
        }
        container.appendChild(row);
      });
    } catch (error) {
      container.appendChild(el('div', 'empty-state', 'Admin alerts could not be loaded. Please refresh.'));
    }
  }

  async function loadMarketplaceOperations() {
    showInlineAlert('marketplace-feedback', '', 'info');
    const partnersBox = document.getElementById('marketplace-partners-container');
    const servicesBox = document.getElementById('marketplace-services-container');
    const paymentsBox = document.getElementById('marketplace-payments-container');
    const refundsBox = document.getElementById('marketplace-refunds-container');
    const reserveBox = document.getElementById('marketplace-reserve-summary');
    const payoutsBox = document.getElementById('marketplace-payouts-container');
    const disputesBox = document.getElementById('marketplace-disputes-container');
    const recoveriesBox = document.getElementById('marketplace-recoveries-container');
    const payoutAccountsBox = document.getElementById('marketplace-payout-accounts-container');
    const labTestsBox = document.getElementById('marketplace-lab-tests-container');
    const pendingPaymentsCount = document.getElementById('marketplace-payments-pending-count');

    clearNode(labTestsBox);
    clearNode(partnersBox);
    clearNode(servicesBox);
    clearNode(paymentsBox);
    clearNode(refundsBox);
    clearNode(reserveBox);
    clearNode(payoutsBox);
    clearNode(disputesBox);
    clearNode(recoveriesBox);
    clearNode(payoutAccountsBox);

    try {
      const caps = getRoleCapabilities(state.currentUser.role);
      const data = await apiRequest('/api/v1/admin/marketplace/overview');
      if (caps && caps.canReviewMarketplacePartners) {
        renderMarketplacePartnersTable(
          partnersBox,
          data ? data.partners : [],
          caps.canApproveMarketplacePartners
        );
      }
      if (caps && caps.canVerifyMarketplaceServices) {
        renderMarketplaceServicesTable(servicesBox, data ? data.services : []);
      }
      if (caps && caps.canReviewMarketplacePartners) {
        const labSelections = await apiRequest('/api/v1/admin/marketplace/lab-test-selections');
        renderMarketplaceLabTestSelections(labTestsBox, labSelections);
      }
      if (state.currentUser && state.currentUser.role === 'SUPER_ADMIN') {
        await loadPartnerCredentialReviewQueue();
      } else {
        const credentialCard = document.getElementById('partner-credential-review-card');
        if (credentialCard) credentialCard.classList.add('hidden');
      }
      if (caps && caps.canResolveDisputes) {
        renderMarketplaceDisputesTable(disputesBox, data ? data.disputes : []);
      }
      if (caps && caps.canManageMarketplaceFinance) {
        await loadAdminPaymentAlerts();
        renderMarketplacePayoutAccountsTable(payoutAccountsBox, data ? data.payoutAccounts : []);
        renderMarketplaceRecoveriesTable(recoveriesBox, data ? data.recoveries : []);
        const paymentRows = data && Array.isArray(data.payments) ? data.payments : [];
        const pendingCount = paymentRows.filter((payment) => payment.verificationStatus === 'PENDING').length;
        if (pendingPaymentsCount) pendingPaymentsCount.textContent = pendingCount + ' pending';
        renderMarketplacePaymentsTable(paymentsBox, paymentRows);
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

  async function loadPartnerCredentialReviewQueue() {
    const card = document.getElementById('partner-credential-review-card');
    const container = document.getElementById('partner-credential-review-container');
    if (!card || !container || !state.currentUser || state.currentUser.role !== 'SUPER_ADMIN') return;
    card.classList.remove('hidden');
    clearNode(container);
    try {
      const result = await apiRequest('/api/v1/admin/partner-credentials?status=PENDING_REVIEW');
      renderPartnerCredentialReviewQueue(container, result && Array.isArray(result.items) ? result.items : []);
    } catch (err) {
      showInlineAlert('partner-credential-review-feedback', err.message, 'error');
    }
  }

  function renderPartnerCredentialReviewQueue(container, items) {
    clearNode(container);
    showInlineAlert('partner-credential-review-feedback', '', 'info');
    if (!items.length) {
      container.appendChild(el('div', 'empty-state', 'No partner credential documents are waiting for review.'));
      return;
    }
    const table = el('table', 'data-table');
    const head = el('thead');
    const header = el('tr');
    ['Partner', 'Category', 'Document', 'Expiry', 'Uploaded', 'Action'].forEach(label => header.appendChild(el('th', '', label)));
    head.appendChild(header); table.appendChild(head);
    const body = el('tbody');
    items.forEach(doc => {
      const row = el('tr');
      const profile = doc.partnerProfile || {};
      row.appendChild(el('td', '', profile.displayName || profile.userId || profile.id || 'Partner'));
      row.appendChild(el('td', '', profile.partnerCategory || '-'));
      const fileCell = el('td');
      fileCell.appendChild(el('div', '', doc.credentialType || '-'));
      fileCell.appendChild(el('small', '', (doc.safeFileName || 'Document') + ' · ' + (doc.mimeType || '') + ' · ' + Math.ceil(Number(doc.fileSizeBytes || 0) / 1024) + ' KB'));
      row.appendChild(fileCell);
      row.appendChild(el('td', '', doc.expiresAt ? new Date(doc.expiresAt).toLocaleDateString() : '—'));
      row.appendChild(el('td', '', doc.createdAt ? new Date(doc.createdAt).toLocaleString() : '—'));
      const actions = el('td');
      const download = el('button', 'btn btn-outline', 'View / Download');
      download.type = 'button';
      download.addEventListener('click', async () => {
        try {
          const response = await fetch('/api/v1/admin/partner-credentials/' + encodeURIComponent(doc.id) + '/download', { method: 'GET', credentials: 'same-origin', headers: { Accept: 'application/octet-stream' } });
          if (!response.ok) throw new Error('Document download failed (' + response.status + ').');
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = doc.safeFileName || 'partner-credential';
          document.body.appendChild(link); link.click(); link.remove();
          URL.revokeObjectURL(url);
        } catch (err) {
          showInlineAlert('partner-credential-review-feedback', err.message || 'Document download failed.', 'error');
        }
      });
      actions.appendChild(download);
      const approve = el('button', 'btn btn-primary', 'Approve');
      approve.type = 'button';
      approve.addEventListener('click', async () => {
        if (!window.confirm('Approve this partner credential document?')) return;
        try {
          await apiRequest('/api/v1/admin/partner-credentials/' + encodeURIComponent(doc.id) + '/review', { method: 'POST', body: { decision: 'APPROVED' } });
          showInlineAlert('partner-credential-review-feedback', 'Credential approved. The partner can see the updated status.', 'success');
          await loadPartnerCredentialReviewQueue();
        } catch (err) { showInlineAlert('partner-credential-review-feedback', err.message, 'error'); }
      });
      actions.appendChild(approve);
      const changes = el('button', 'btn btn-outline', 'Request changes');
      changes.type = 'button';
      changes.addEventListener('click', async () => {
        const reason = (window.prompt('Explain which document or detail must be corrected (at least 5 characters).') || '').trim();
        if (reason.length < 5) return;
        try {
          await apiRequest('/api/v1/admin/partner-credentials/' + encodeURIComponent(doc.id) + '/review', { method: 'POST', body: { decision: 'CHANGES_REQUESTED', reason } });
          showInlineAlert('partner-credential-review-feedback', 'Changes requested. The reason is recorded and visible to the partner.', 'warning');
          await loadPartnerCredentialReviewQueue();
        } catch (err) { showInlineAlert('partner-credential-review-feedback', err.message, 'error'); }
      });
      actions.appendChild(changes);
      const reject = el('button', 'btn btn-danger', 'Reject');
      reject.type = 'button';
      reject.addEventListener('click', async () => {
        const reason = (window.prompt('Enter the rejection reason (at least 5 characters).') || '').trim();
        if (reason.length < 5) return;
        if (!window.confirm('Reject this credential document? The partner will see the reason.')) return;
        try {
          await apiRequest('/api/v1/admin/partner-credentials/' + encodeURIComponent(doc.id) + '/review', { method: 'POST', body: { decision: 'REJECTED', reason } });
          showInlineAlert('partner-credential-review-feedback', 'Credential rejected with reason recorded.', 'warning');
          await loadPartnerCredentialReviewQueue();
        } catch (err) { showInlineAlert('partner-credential-review-feedback', err.message, 'error'); }
      });
      actions.appendChild(reject);
      row.appendChild(actions); body.appendChild(row);
    });
    table.appendChild(body); container.appendChild(table);
  }

  function renderMarketplaceLabTestSelections(container, selections) {
    clearNode(container);
    const items = Array.isArray(selections) ? selections : [];
    if (!items.length) {
      container.appendChild(el('div', 'empty-state', 'No lab test selections are awaiting review.'));
      return;
    }
    const table = el('table', 'data-table');
    const head = el('thead');
    const header = el('tr');
    ['Laboratory', 'Test', 'Specimen', 'Partner price', 'Duration', 'Submitted', 'Action'].forEach((label) => header.appendChild(el('th', '', label)));
    head.appendChild(header);
    table.appendChild(head);
    const body = el('tbody');
    items.forEach((item) => {
      const row = el('tr');
      const partner = item.partnerProfile || {};
      row.appendChild(el('td', '', (partner.displayName || 'Laboratory') + ' · ' + (partner.serviceCity || '-')));
      row.appendChild(el('td', '', (item.title || item.serviceCode || '-') + (item.titleHindi ? ' / ' + item.titleHindi : '')));
      row.appendChild(el('td', '', item.specimen || '-'));
      row.appendChild(el('td', '', item.basePricePaise == null ? 'Not set' : formatPaiseAsInr(item.basePricePaise)));
      row.appendChild(el('td', '', item.durationMinutes == null ? 'Not set' : String(item.durationMinutes) + ' min'));
      row.appendChild(el('td', '', item.submittedAt ? new Date(item.submittedAt).toLocaleString() : '-'));
      const action = el('td');
      const approve = el('button', 'btn btn-primary', 'Approve');
      approve.type = 'button';
      approve.disabled = !(partner.verificationStatus === 'VERIFIED_APPROVED' && Number(item.basePricePaise) >= 100 && Number(item.durationMinutes) >= 10);
      approve.title = approve.disabled ? 'Verified lab, price >= ₹1 and duration >= 10 minutes are required.' : 'Approve and publish this test';
      approve.addEventListener('click', async () => {
        if (!window.confirm('Approve this lab test and publish it in the patient catalog?')) return;
        approve.disabled = true;
        try {
          await apiRequest('/api/v1/admin/marketplace/lab-test-selections/' + encodeURIComponent(item.id) + '/review', {
            method: 'PATCH',
            body: { decision: 'APPROVE' },
          });
          showInlineAlert('marketplace-feedback', 'Lab test approved and published.', 'success');
          await loadMarketplaceOperations();
        } catch (err) {
          showInlineAlert('marketplace-feedback', err.message, 'error');
          approve.disabled = false;
        }
      });
      const reject = el('button', 'btn btn-secondary', 'Reject');
      reject.type = 'button';
      reject.addEventListener('click', async () => {
        const reason = window.prompt('Reason for rejection (required):');
        if (!reason || reason.trim().length < 3) return;
        reject.disabled = true;
        try {
          await apiRequest('/api/v1/admin/marketplace/lab-test-selections/' + encodeURIComponent(item.id) + '/review', {
            method: 'PATCH',
            body: { decision: 'REJECT', rejectionReason: reason.trim() },
          });
          showInlineAlert('marketplace-feedback', 'Lab test selection rejected.', 'success');
          await loadMarketplaceOperations();
        } catch (err) {
          showInlineAlert('marketplace-feedback', err.message, 'error');
          reject.disabled = false;
        }
      });
      action.appendChild(approve);
      action.appendChild(reject);
      row.appendChild(action);
      body.appendChild(row);
    });
    table.appendChild(body);
    container.appendChild(table);
  }

  function renderMarketplaceDisputesTable(container, disputes) {
    clearNode(container);
    const pending = (disputes || []).filter((item) => item.status === 'OPEN' || item.status === 'UNDER_ADMIN_REVIEW');
    if (!pending.length) {
      container.appendChild(el('div', 'empty-state', 'No open service disputes require attention.'));
      return;
    }
    const table = el('table', 'data-table');
    const head = el('thead');
    const row = el('tr');
    ['Ticket ID', 'Booking ID', 'Category', 'Status', 'Raised', 'Next Step'].forEach((label) => row.appendChild(el('th', '', label)));
    head.appendChild(row);
    table.appendChild(head);
    const body = el('tbody');
    pending.forEach((ticket) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', ticket.id));
      tr.appendChild(el('td', '', ticket.bookingId));
      tr.appendChild(el('td', '', ticket.category || '-'));
      tr.appendChild(el('td', '', ticket.status || '-'));
      tr.appendChild(el('td', '', ticket.createdAt ? new Date(ticket.createdAt).toLocaleString() : '-'));
      tr.appendChild(el('td', '', 'Case detail view required before resolution'));
      body.appendChild(tr);
    });
    table.appendChild(body);
    container.appendChild(table);
  }

  function renderMarketplacePayoutAccountsTable(container, accounts) {
    clearNode(container);
    const pending = (accounts || []).filter((account) => account.verificationStatus === 'PENDING_VERIFICATION');
    if (!pending.length) {
      container.appendChild(el('div', 'empty-state', 'No partner bank accounts are awaiting verification.'));
      return;
    }
    const table = el('table', 'data-table');
    const head = el('thead');
    const row = el('tr');
    ['Payout Account ID', 'Partner Profile', 'Beneficiary', 'Masked Destination', 'Method', 'Status', 'Action'].forEach((label) => row.appendChild(el('th', '', label)));
    head.appendChild(row);
    table.appendChild(head);
    const body = el('tbody');
    pending.forEach((account) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', account.id));
      tr.appendChild(el('td', '', account.partnerProfileId || '-'));
      tr.appendChild(el('td', '', account.beneficiaryName || '-'));
      tr.appendChild(el('td', '', account.maskedDestination || '-'));
      tr.appendChild(el('td', '', account.payoutMethod || '-'));
      tr.appendChild(el('td', '', account.verificationStatus || '-'));
      const action = el('td');
      const verify = el('button', 'btn btn-primary', 'Verify Account');
      verify.type = 'button';
      verify.addEventListener('click', async () => {
        if (!window.confirm('Confirm that the beneficiary name and masked bank destination have been independently checked against the partner documents/bank proof?')) return;
        try {
          await apiRequest('/api/v1/admin/marketplace/payout-accounts/' + encodeURIComponent(account.id) + '/verify', {
            method: 'PATCH',
            body: { verificationStatus: 'VERIFIED' },
          });
          showInlineAlert('marketplace-feedback', 'Partner payout account verified.', 'success');
          await loadMarketplaceOperations();
        } catch (err) {
          showInlineAlert('marketplace-feedback', err.message, 'error');
        }
      });
      const reject = el('button', 'btn btn-danger', 'Reject Account');
      reject.type = 'button';
      reject.addEventListener('click', async () => {
        if (!window.confirm('Reject this partner payout account? The partner will need to submit corrected details.')) return;
        try {
          await apiRequest('/api/v1/admin/marketplace/payout-accounts/' + encodeURIComponent(account.id) + '/verify', {
            method: 'PATCH',
            body: { verificationStatus: 'REJECTED' },
          });
          showInlineAlert('marketplace-feedback', 'Partner payout account rejected.', 'warning');
          await loadMarketplaceOperations();
        } catch (err) {
          showInlineAlert('marketplace-feedback', err.message, 'error');
        }
      });
      action.appendChild(verify);
      action.appendChild(reject);
      tr.appendChild(action);
      body.appendChild(tr);
    });
    table.appendChild(body);
    container.appendChild(table);
  }

  function renderMarketplaceRecoveriesTable(container, recoveries) {
    clearNode(container);
    const pending = (recoveries || []).filter((item) =>
      item.recoveryStatus === 'PENDING_DEDUCTION' ||
      item.recoveryStatus === 'PARTIALLY_RECOVERED' ||
      item.recoveryStatus === 'DISPUTED_BY_PARTNER'
    );
    if (!pending.length) {
      container.appendChild(el('div', 'empty-state', 'No outstanding partner recovery entries.'));
      return;
    }
    const table = el('table', 'data-table');
    const head = el('thead');
    const row = el('tr');
    ['Recovery ID', 'Partner Profile', 'Total', 'Recovered', 'Remaining', 'Status'].forEach((label) => row.appendChild(el('th', '', label)));
    head.appendChild(row);
    table.appendChild(head);
    const body = el('tbody');
    pending.forEach((item) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', item.id));
      tr.appendChild(el('td', '', item.partnerProfileId || '-'));
      tr.appendChild(el('td', '', formatPaiseAsInr(item.totalRecoveryAmountPaise)));
      tr.appendChild(el('td', '', formatPaiseAsInr(item.recoveredAmountPaise)));
      tr.appendChild(el('td', '', formatPaiseAsInr(item.remainingAmountPaise)));
      tr.appendChild(el('td', '', item.recoveryStatus || '-'));
      body.appendChild(tr);
    });
    table.appendChild(body);
    container.appendChild(table);
  }

  function renderMarketplacePartnersTable(container, partners, canApprovePartners) {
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
    const orderedPartners = partners.slice().sort((a, b) => {
      const aPending = a.verificationStatus === 'PENDING_ADMIN_REVIEW' ? 1 : 0;
      const bPending = b.verificationStatus === 'PENDING_ADMIN_REVIEW' ? 1 : 0;
      return bPending - aPending;
    });
    orderedPartners.forEach((p) => {
      const tr = el('tr');
      tr.appendChild(el('td', '', p.displayName || '-'));
      tr.appendChild(el('td', '', p.partnerCategory || '-'));
      tr.appendChild(el('td', '', (p.licenseNumberMasked || p.registrationNumberMasked || '-') + ' (' + (p.licenseAuthority || '-') + ')'));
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
        const reason = window.prompt('Enter the reason for suspending this partner (minimum 3 characters).');
        if (!reason || reason.trim().length < 3) return;
        if (!window.confirm('Suspend this partner and remove public listing?')) return;
        try {
          await apiRequest('/api/v1/admin/marketplace/partners/' + encodeURIComponent(p.id) + '/verify', {
            method: 'PATCH',
            body: {
              verificationStatus: 'SUSPENDED',
              rejectionReason: reason.trim(),
              isPubliclyListed: false,
            },
          });
          showInlineAlert('marketplace-feedback', 'Partner suspended: ' + p.displayName, 'warning');
          await loadMarketplaceOperations();
        } catch (err) {
          showInlineAlert('marketplace-feedback', err.message, 'error');
        }
      });

      if (canApprovePartners) {
        bar.appendChild(approveBtn);
        bar.appendChild(suspendBtn);
      } else {
        actionTd.appendChild(
          el('span', 'status-pill', 'Owner approval required')
        );
      }
      if (canApprovePartners) actionTd.appendChild(bar);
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
        if (!window.confirm('Approve this partner service catalog item?')) return;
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
      if (s.approvalStatus === 'PENDING_APPROVAL') {
        actTd.appendChild(appBtn);
        const rejectServiceBtn = el('button', 'btn btn-danger', 'Reject Service');
        rejectServiceBtn.type = 'button';
        rejectServiceBtn.addEventListener('click', async () => {
          const reason = window.prompt('Enter the reason for rejecting this service (minimum 3 characters).');
          if (!reason || reason.trim().length < 3) return;
          if (!window.confirm('Reject this service catalog item?')) return;
          try {
            await apiRequest('/api/v1/admin/marketplace/services/' + encodeURIComponent(s.id) + '/approve', {
              method: 'PATCH',
              body: { approvalStatus: 'REJECTED', rejectionReason: reason.trim() },
            });
            showInlineAlert('marketplace-feedback', 'Service catalog item rejected.', 'warning');
            await loadMarketplaceOperations();
          } catch (err) {
            showInlineAlert('marketplace-feedback', err.message, 'error');
          }
        });
        actTd.appendChild(rejectServiceBtn);
      } else {
        actTd.appendChild(el('span', 'section-note', 'No action required'));
      }
      tr.appendChild(actTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  function renderMarketplacePaymentsTable(container, payments) {
    clearNode(container);
    if (!payments || payments.length === 0) {
      container.appendChild(el('div', 'empty-state', 'No payments are waiting for verification.'));
      return;
    }
    const table = el('table', 'data-table');
    const thead = el('thead');
    const trHead = el('tr');
    ['Payment ID', 'Booking ID', 'Payment method', 'Payment reference', 'Amount', 'Status', 'Finance Action'].forEach((h) =>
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
      if (pay.verificationStatus === 'PENDING') {
        const bar = el('div', 'lookup-bar');
        const verifyBtn = el('button', 'btn btn-primary', 'Verify UTR (PAID)');
        verifyBtn.type = 'button';
        verifyBtn.addEventListener('click', async () => {
          if (!window.confirm('Confirm that this UTR has been independently matched against the bank statement/provider record?')) return;
          try {
            await apiRequest('/api/v1/admin/marketplace/payments/' + encodeURIComponent(pay.id) + '/verify', {
              method: 'POST',
              body: {
                decision: 'VERIFY',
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
          const rejectionReason = (window.prompt('Enter the reason for rejecting this payment (minimum 3 characters).') || '').trim();
          if (rejectionReason.length < 3) {
            showInlineAlert('marketplace-feedback', 'A rejection reason of at least 3 characters is required.', 'error');
            return;
          }
          if (!window.confirm('Reject this payment and cancel its booking?')) return;
          try {
            await apiRequest('/api/v1/admin/marketplace/payments/' + encodeURIComponent(pay.id) + '/verify', {
              method: 'POST',
              body: {
                decision: 'REJECT',
                rejectionReason,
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
        const procBtn = el('button', 'btn btn-primary', 'Start Refund Processing');
        procBtn.type = 'button';
        procBtn.addEventListener('click', async () => {
          try {
            const reason = window.prompt('Enter the refund approval reason (minimum 5 characters).');
            if (!reason || reason.trim().length < 5) return;
            if (!window.confirm('Start refund processing for ' + formatPaiseAsInr(r.requestedAmountPaise) + '? This does not confirm that money has been transferred.')) return;
            await apiRequest('/api/v1/admin/marketplace/refunds/' + encodeURIComponent(r.id) + '/process', {
              method: 'POST',
              body: {
                action: 'INITIATE_PROCESSING',
                approvedAmountPaise: r.requestedAmountPaise,
                allocationMode: 'PROPORTIONAL',
                reason: reason.trim(),
              },
            });
            showInlineAlert('marketplace-feedback', 'Refund moved to processing. After the bank/provider transfer, record its real UTR to confirm disbursement.', 'success');
            await loadMarketplaceOperations();
          } catch (err) {
            showInlineAlert('marketplace-feedback', err.message, 'error');
          }
        });
        actTd.appendChild(procBtn);
        const rejectBtn = el('button', 'btn btn-danger', 'Reject Request');
        rejectBtn.type = 'button';
        rejectBtn.addEventListener('click', async () => {
          const reason = window.prompt('Enter the refund rejection reason (minimum 3 characters).');
          if (!reason || reason.trim().length < 3) return;
          if (!window.confirm('Reject this refund request?')) return;
          try {
            await apiRequest('/api/v1/admin/marketplace/refunds/' + encodeURIComponent(r.id) + '/process', {
              method: 'POST',
              body: { action: 'REJECT_REFUND', reason: reason.trim() },
            });
            showInlineAlert('marketplace-feedback', 'Refund request rejected with reason recorded.', 'warning');
            await loadMarketplaceOperations();
          } catch (err) {
            showInlineAlert('marketplace-feedback', err.message, 'error');
          }
        });
        actTd.appendChild(rejectBtn);
      } else if (r.refundStatus === 'REFUND_PROCESSING') {
        const confirmBtn = el('button', 'btn btn-primary', 'Confirm Bank Transfer');
        confirmBtn.type = 'button';
        confirmBtn.addEventListener('click', async () => {
          const utr = (window.prompt('Enter the actual bank/provider refund UTR. Do not enter a placeholder.') || '').trim().toUpperCase();
          if (!/^[A-Z0-9]{6,64}$/.test(utr)) {
            showInlineAlert('marketplace-feedback', 'A valid actual refund UTR is required.', 'error');
            return;
          }
          const reason = window.prompt('Enter reconciliation note (minimum 3 characters).');
          if (!reason || reason.trim().length < 3) return;
          if (!window.confirm('Confirm that the refund transfer has actually completed and the UTR matches the bank/provider record?')) return;
          try {
            await apiRequest('/api/v1/admin/marketplace/refunds/' + encodeURIComponent(r.id) + '/process', {
              method: 'POST',
              body: { action: 'CONFIRM_DISBURSED', disbursementReferenceUtr: utr, reason: reason.trim() },
            });
            showInlineAlert('marketplace-feedback', 'Refund disbursement reconciled.', 'success');
            await loadMarketplaceOperations();
          } catch (err) {
            showInlineAlert('marketplace-feedback', err.message, 'error');
          }
        });
        actTd.appendChild(confirmBtn);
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
          const bankReferenceUtr = (window.prompt('Enter the actual bank UTR for this payout. Do not enter a placeholder.') || '').trim().toUpperCase();
          if (!/^[A-Z0-9]{6,64}$/.test(bankReferenceUtr)) {
            showInlineAlert('marketplace-feedback', 'A valid actual bank UTR is required.', 'error');
            return;
          }
          if (!window.confirm('Confirm the payout has actually been transferred to the partner bank account?')) return;
          try {
            await apiRequest('/api/v1/admin/marketplace/payout-requests/' + encodeURIComponent(pr.id) + '/settle', {
              method: 'POST',
              body: {
                decision: 'SETTLE',
                bankReferenceUtr,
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
    } catch (err) {
      // A 401 simply means there is no active admin session. Network failures,
      // including a sleeping free-tier backend, should be visible and retryable.
      if (err && err.status === 0) {
        showInlineAlert('login-error', err.message, 'error');
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
`;
