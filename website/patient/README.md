# AYUVDWAR Patient Website

This folder contains the first patient-facing website foundation for AYUVDWAR Healthcare.

## Current page

- `index.html` — bilingual Hindi/English public information page with canonical-domain and social-sharing metadata.
- `portal.html` — bilingual patient portal design preview. Its legacy login/registration and booking controls are permanently disabled; setting an API URL cannot activate this page. Production authentication and bookings must be implemented in the main AYUVDWAR application with the secure same-origin refresh flow.
- `robots.txt` and `sitemap.xml` — basic search-engine discovery files for `https://nityaayu.co.in/`.
- `assets/ayuvdwar-healthcare-mark.svg` — approved AYUVDWAR brand mark used in the header, hero and browser tab.
- `API_INTEGRATION.md` — backend routes and security gates verified from source inspection.
- `DEPLOYMENT.md` — hosting, GoDaddy DNS, HTTPS and post-deployment checklist; preparation only, no live configuration.
- `tests/smoke_test.py` — dependency-free static checks for IDs, local assets, in-page links, bilingual keys and accessibility hooks.
- `.github/workflows/patient-website-smoke.yml` — GitHub Actions check that runs the smoke test for website changes.

## Preview locally

No build tools are required for this static page. From the repository root, open `website/patient/index.html` in a modern browser, or run a local static server:

```powershell
cd website/patient
python -m http.server 8080
```

Then open `http://localhost:8080`.

Run the static smoke checks from the repository root:

```powershell
python website/patient/tests/smoke_test.py
```

## Current scope and limitations

This is an information-only foundation, not a production booking portal. The patient portal page is a UI preview only; its credential fields are deliberately disabled and it does not submit patient data.

- It does not collect patient details, health information, passwords or payment data.
- It does not claim that any provider, doctor, laboratory, medicine or equipment is currently available.
- It does not connect to the production API or create bookings.
- Live registration, authentication, patient dashboard, booking and booking status must be implemented only after the production API, HTTPS, privacy controls and partner availability are verified.
- Do not add personal payment credentials, secrets, API keys or patient data to this folder or Git.

## Pre-release QA checklist

- [ ] Check layout at 360px, 390px, 768px and desktop widths.
- [ ] Check Hindi and English switching for all page text.
- [ ] Check keyboard navigation, visible focus and mobile menu (including Escape to close).
- [ ] Check reduced-motion behavior and language-switcher accessible labels.
- [ ] Run `python website/patient/tests/smoke_test.py` and resolve any failures.
- [ ] Check browser console and network requests for errors.
- [ ] Confirm the logo and favicon load from the deployed path.
- [ ] Confirm the deployed canonical URL, `robots.txt` and `sitemap.xml` all resolve on `https://nityaayu.co.in/` after DNS and HTTPS are configured.
- [ ] Confirm emergency wording and service availability statements are accurate.
- [ ] Complete legal review and publish approved Privacy Policy, Terms, grievance contact and business details.
- [ ] Connect only to the approved HTTPS production API after security review.
- [ ] Test registration and bookings end-to-end with test accounts before enabling real users.
- [ ] Complete hosting, DNS, SSL, backup, monitoring and rollback setup before public launch.

## Deployment

Follow [DEPLOYMENT.md](DEPLOYMENT.md) for the controlled hosting and custom-domain sequence. No provider is selected and no DNS or hosting configuration is changed by this repository work. Do not deploy the information page as a live healthcare booking service until the required release checks are complete.
