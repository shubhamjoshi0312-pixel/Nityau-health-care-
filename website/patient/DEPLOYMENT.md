# NityaAyu Patient Website — Deployment Guide

## Status

The patient website is currently a static, information-only page in `website/patient/`.
This guide is preparation only: it does not enable hosting, change DNS, issue certificates,
or publish the site. The website pull request must be reviewed and merged before deployment.

## Before choosing a host

- Keep the first public version static and free-tier where practical.
- Confirm the selected host supports a custom domain, HTTPS, and deployment from this repository.
- Check the host's current free-tier limits and terms before connecting the domain.
- Do not buy a plan, add a payment method, or enable a paid add-on without the owner's approval.
- Do not add patient forms, login, booking, payment, analytics trackers, API keys, or patient data as part of this static deployment.

## Deployment sequence

1. Review and merge the patient website pull request into the intended production branch.
2. Choose a static hosting provider (for example, GitHub Pages or Cloudflare Pages) only after checking its current custom-domain and free-tier requirements.
3. Configure the provider to publish the repository's `website/patient/` directory. This site has no build step or package installation.
4. Use the host's own dashboard instructions to obtain the exact DNS records required for the custom domain. Do not guess or reuse DNS values from tutorials.
5. In GoDaddy DNS, add only the records supplied by the selected host. Preserve unrelated mail and domain-verification records.
6. Enable the host's HTTPS certificate and wait until the provider confirms it is active.
7. Set the canonical domain to `https://nityaayu.co.in/` and configure the host's preferred redirect between the root domain and any `www` alias.
8. After DNS and HTTPS are active, verify the live page and the checks below.

## Post-deployment verification

- [ ] `https://nityaayu.co.in/` loads without a certificate warning.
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

- Approve the hosting provider and any spending (default: no paid activation).
- Confirm the production domain variant and DNS changes before they are made.
- Approve the final legal entity, address, grievance contact, Privacy Policy, and Terms.
- Explicitly approve public deployment after reviewing the final preview.

## Local checks

From the repository root:

```powershell
python website/patient/tests/smoke_test.py
```
