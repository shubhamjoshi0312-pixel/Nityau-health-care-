# NityaAyu Patient Website

This folder contains the first patient-facing website foundation for NityaAyu Healthcare.

## Current page

- `index.html` — bilingual Hindi/English public information page.
- `assets/nityaayu-healthcare-mark.svg` — approved NityaAyu brand mark used in the header, hero and browser tab.

## Preview locally

No build tools are required for this static page. From the repository root, open `website/patient/index.html` in a modern browser, or run a local static server:

```powershell
cd website/patient
python -m http.server 8080
```

Then open `http://localhost:8080`.

## Current scope and limitations

This is an information-only foundation, not a production booking portal.

- It does not collect patient details, health information, passwords or payment data.
- It does not claim that any provider, doctor, laboratory, medicine or equipment is currently available.
- It does not connect to the production API or create bookings.
- Live registration, authentication, patient dashboard, booking and booking status must be implemented only after the production API, HTTPS, privacy controls and partner availability are verified.
- Do not add personal payment credentials, secrets, API keys or patient data to this folder or Git.

## Pre-release QA checklist

- [ ] Check layout at 360px, 390px, 768px and desktop widths.
- [ ] Check Hindi and English switching for all page text.
- [ ] Check keyboard navigation, visible focus and mobile menu.
- [ ] Check browser console and network requests for errors.
- [ ] Confirm the logo and favicon load from the deployed path.
- [ ] Confirm emergency wording and service availability statements are accurate.
- [ ] Complete legal review and publish approved Privacy Policy, Terms, grievance contact and business details.
- [ ] Connect only to the approved HTTPS production API after security review.
- [ ] Test registration and bookings end-to-end with test accounts before enabling real users.
- [ ] Complete hosting, DNS, SSL, backup, monitoring and rollback setup before public launch.

## Deployment note

No hosting provider, deployment target, production API URL or DNS configuration is selected by this change. Do not deploy this folder as a live healthcare booking service until the remaining release checks are complete.
