# NityaAyu Healthcare — Backend REST API Foundation (Step 1)
**Brand: NityaAyu (नित्यायु)**

Welcome to the backend foundation for NityaAyu Healthcare. This service provides the core REST API engine built with **Node.js**, **Express**, **TypeScript**, **PostgreSQL**, and **Prisma ORM**.

---

## 1. Required Software

Before running this service, ensure the following software is installed on your machine:

| Software | Minimum Version | Download Link / Guide |
|---|---|---|
| **Node.js** | `v20.x` or `v22.x` (LTS) | [https://nodejs.org](https://nodejs.org) |
| **npm** | `v10.x` | Included with Node.js |
| **PostgreSQL** | `15.x` or `16.x` | [https://www.postgresql.org/download/](https://www.postgresql.org/download/) |
| **Redis** (Optional for Dev) | `7.x` | [https://redis.io](https://redis.io) |

Verify installation in your terminal:
```bash
node -v
npm -v
psql --version
```

---

## 2. Installation

Navigate to the `backend/` directory and install project dependencies:

```bash
cd backend
npm install
```

---

## 3. Environment Setup

1. Copy the template `.env.example` file to create your local `.env`:
   ```bash
   cp .env.example .env
   ```

2. Review `.env` and verify the basic defaults:
   - `PORT=4000`
   - `NODE_ENV=development`
   - `JWT_ACCESS_SECRET` (A 32+ character random secret)
   - `JWT_REFRESH_SECRET` (A 32+ character random secret)
   - `SMS_PROVIDER_MODE=mock` (Keeps SMS in development mock mode)

> **Important Security Rule:** Never commit the `.env` file or paste production secrets into public code repositories.

---

## 4. PostgreSQL Setup

1. Start your local PostgreSQL server:
   - On macOS (Homebrew): `brew services start postgresql`
   - On Linux (systemd): `sudo systemctl start postgresql`
   - On Docker:
     ```bash
     docker run --name nityaayu-postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=nityaayu_dev -p 5432:5432 -d postgres:16-alpine
     ```

2. Ensure the database `nityaayu_dev` exists:
   ```bash
   createdb -U postgres nityaayu_dev
   ```

3. Update `DATABASE_URL` in your `.env` file if your local credentials differ:
   ```env
   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/nityaayu_dev?schema=public"
   ```

---

## 5. Prisma Commands

Generate Prisma client types and apply the database schema:

1. **Generate Prisma Client:**
   ```bash
   npm run prisma:generate
   ```

2. **Apply Initial Database Migration:**
   ```bash
   npm run prisma:migrate -- --name init_mvp_foundation
   ```

3. **Open Visual Database Studio (Optional):**
   ```bash
   npm run prisma:studio
   ```

---

## 6. How to Start the Development Server

Run the development server with live reload:

```bash
npm run dev
```

The server starts at `http://localhost:4000`.

*Note:* If PostgreSQL is not yet running on your machine, the server will start gracefully in **degraded development mode**, allowing you to test endpoints and logic while clearly logging the database status.

---

## 7. How to Run Automated Tests

Run the comprehensive automated test suite (health checks, validation, OTP security, and authorization foundation):

```bash
npm test
```

---

## 8. Health Check and Discovery URLs

| Purpose | Method | URL |
|---|---|---|
| **System Health Check** | `GET` | `http://localhost:4000/health` |
| **API Information & Module Map** | `GET` | `http://localhost:4000/api/v1` |
| **Request OTP** | `POST` | `http://localhost:4000/api/v1/auth/request-otp` |
| **Verify OTP** | `POST` | `http://localhost:4000/api/v1/auth/verify-otp` |

### Testing with `curl`:

**Request an OTP:**
```bash
curl -X POST http://localhost:4000/api/v1/auth/request-otp \
  -H "Content-Type: application/json" \
  -d '{"mobile": "9876543210"}'
```

**Verify an OTP:**
```bash
curl -X POST http://localhost:4000/api/v1/auth/verify-otp \
  -H "Content-Type: application/json" \
  -d '{"mobile": "9876543210", "otp": "YOUR_RECEIVED_OTP"}'
```

---

## 9. Current Implemented Modules (Step 1 Foundation)

- [x] **HTTP Foundation:** Express.js + TypeScript + Helmet + CORS + JSON body parser.
- [x] **Observability & Reliability:** Request ID tracing (`X-Request-Id`), structured JSON logger, centralized error handling.
- [x] **Environment Validation:** Strict Zod validation on all configuration parameters.
- [x] **Database MVP Schema:** PostgreSQL + Prisma models (`User`, `Patient`, `Professional`, `Booking`, `VitalRecord`, `AuditLog`).
- [x] **Authentication Core:**
  - Secure random 6-digit OTP generation (`crypto.randomInt`).
  - Mobile-salted HMAC-SHA256 OTP hashing (plain OTP is never stored).
  - Attempt limits (max 3), expiration TTL (300s), and resend cooldown (60s).
  - Immediate OTP consumption upon verification.
  - Safe development-only SMS mock adapter.
  - Short-lived Access JWT (15m) + Rotating Refresh JWT (7d).
- [x] **Authorization Foundation:** Reusable RBAC middleware (`requireRole`) for all 15 system roles.
- [x] **Automated Test Suite:** Health checks, OTP validation, rate-limits, and RBAC authorization coverage.

---

## 10. What is NOT Implemented Yet (Planned Future Steps)

The following modules belong to future phases and are intentionally deferred:

- [ ] Flutter Mobile Applications (Patient App & Staff App).
- [ ] Next.js Web Portals (Admin, Doctor, Lab, Pharmacy, Hospital, Delivery).
- [ ] Razorpay payment order and webhook signature processing.
- [ ] Critical-Care ICU charting (GCS, CPOT, ventilator parameters, fluid balance).
- [ ] Doctor structured orders and Telemedicine video consultation.
- [ ] Full Diagnostic Laboratory order dispatch and report upload.
- [ ] Pharmacy prescription fulfillment and medicine delivery routing.
- [ ] NityaAyu Blood Connect donor coordination network.
- [ ] External production telecom DLT SMS gateway integration.
- [ ] Production cloud infrastructure (TLS 1.3, AES-256 volume encryption, WAF, mTLS).
