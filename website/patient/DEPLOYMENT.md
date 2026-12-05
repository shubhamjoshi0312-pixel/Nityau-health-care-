# NityaAyu Patient Website — Deployment Guide

## Status

The patient website is a static, information-only page in `website/patient/`. The website source and manual GitHub Pages workflow are now present on `main`.
The site is not considered live until the repository's Pages settings are configured and a
manual deployment completes successfully.

## Free hosting path: GitHub Pages

The repository is public, so GitHub Pages is a suitable no-cost static-hosting candidate.
The prepared workflow publishes only the static `website/patient/` directory and has a
manual `workflow_dispatch` trigger. It does not publish on every push or pull request.

Before using it:

1. In GitHub repository Settings → Pages, set the build/deployment source to **GitHub Actions**. This setting may require repository administrator access.
2. Open Actions → **Deploy NityaAyu patient website to GitHub Pages** → Run workflow.
3. Select `main` and run the workflow to publish the static information website.
4. Wait for both build and deploy jobs to finish, then open the GitHub Pages-provided URL and test it on a phone and computer.
5. Add the custom domain `nityaayu.co.in` in Pages settings only after confirming the exact DNS instructions shown by GitHub.
6. In GoDaddy DNS, add only the records supplied by GitHub. Do not guess or reuse DNS values from tutorials; preserve unrelated mail and domain-verification records.
7. Enable/verify HTTPS in Pages settings. Do not announce the custom domain until its certificate is active.

GitHub Pages serves static files only. It does not host the NityaAyu backend, database, admin portal,
authentication, bookings, or payment processing.

## Other free-hosting options

Cloudflare Pages may also be considered if its current free-tier limits and custom-domain terms
meet the project needs. Do not connect a payment method or activate paid add-ons without approval.

## Safety and cost limits

- Do not buy a plan, add a payment method, or enable a paid add-on without the owner's approval.
- Do not change DNS before the selected host supplies exact records and the owner approves the change.
- Do not add patient forms, login, booking, payment, analytics trackers, API keys, or patient data to this static deployment.
- No public deployment is performed automatically by the prepared workflow.

## Post-deployment verification

- [ ] `https://nityaayu.co.in/` loads without a certificate warning after custom-domain setup.
- [ ] The page works at phone and desktop widths.
- [ ] Hindi/English switching, mobile navigation, keyboard focus, and Escape-to-close work.
- [ ] The approved logo, favicon, and all local assets load without 404 errors.
- [ ] `https://nityaayu.co.in/robots.txt` loads and references the sitemap.
- [ ] `https://nityaayu.co.in/sitemap.xml` loads and lists the canonical homepage.
- [ ] The page source has the canonical URL and expected social metadata.
- [ ] Browser console and network panel show no unexpected errors.
- [ ] The booking-unavailable notice is visible and no patient data is collected.
- [ ] The host's deployment and rollback process is documented.

## Healthcare launch boundary

A successful static website deployment is not approval to accept patients or health information.
Keep online registration, patient accounts, appointment booking, sample collection requests,
medicine orders, payments, and all health-data collection disabled until the production API,
authentication, authorization, CSRF protections, privacy/legal notices, backups, monitoring,
partner verification, and end-to-end security testing have been completed.

Do not expose administrative routes or secrets in the public website. Do not integrate a
personal payment account as the NityaAyu business payment gateway.

## Owner decisions still required

- GitHub Pages is the selected free static-hosting path; public publication is still a separate deployment action.
- Confirm the production domain variant and DNS changes before they are made.
- Approve the final legal entity, address, grievance contact, Privacy Policy, and Terms.
- Explicitly approve public deployment after reviewing the final preview.

## Local checks

From the repository root:

```powershell
python website/patient/tests/smoke_test.py
```
