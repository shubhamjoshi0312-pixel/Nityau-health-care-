# AYUVDWAR Brand Migration Checklist

This checklist tracks the controlled transition of visible product branding from NityaAyu to AYUVDWAR. The purchased domain `nityaayu.co.in` is intentionally retained as requested.

## Completed in this branch

- [x] Rename the React website crest component file and exported component to `AyuvdwarCrest`.
- [x] Update the public website, navigation and footer to use the renamed crest component.
- [x] Update the homepage regional map labels to AYUVDWAR.
- [x] Update website Privacy, Home-Care, Booking, Medical Records and Partner Onboarding page brand labels.
- [x] Update the separate static patient website's visible brand references and switch it to `ayuvdwar-healthcare-mark.svg`.
- [x] Update the patient-site smoke test to validate the new AYUVDWAR asset path.
- [x] Update Android launcher display name to AYUVDWAR.
- [x] Update visible Android sign-in, patient portal, dashboard and voice-assistant brand labels to AYUVDWAR.
- [x] Add a GitHub Actions workflow for website build, backend build/tests and Android debug APK build.

## Intentionally preserved pending compatibility review

- [ ] Android `applicationId` (`com.aistudio.nityaayu.healthcare`) and Kotlin namespace/package. Changing these can make Android treat the renamed app as a different installed application and can affect updates, local data, app links and signing.
- [ ] Backend/API configuration keys such as `NITYAAYU_API_BASE_URL`, database identifiers, existing table names, auth/session identifiers, Room database identity and secure token storage keys. Rename only through a backwards-compatible migration plan.
- [ ] Internal Kotlin class names, test tags and repository/client identifiers. These are not user-facing brand labels and broad replacement can break security and tests.

## Pending approval / legal review

- [ ] Replace Android PNG wordmark/emblem assets after the final AYUVDWAR logo artwork is approved. The old artwork is not silently overwritten by a text-only change.
- [ ] Review and version the Android consent/terms text in `CentralizedConsentManager.kt`; legal copy must not be changed without a deliberate consent-version update and legal review.
- [ ] Confirm the legal operating entity, registered address, grievance contact, public legal URLs and approved Terms/Privacy content before production.
- [ ] Complete trademark and domain strategy review. Retaining the current domain does not establish trademark rights.

## Validation status

- Website typecheck and production build: passed in GitHub Actions for the branch.
- Backend Prisma client generation, TypeScript build and tests: passed in GitHub Actions for the branch.
- Separate patient website smoke checks: passed in GitHub Actions for the branch.
- Android debug APK build: pending final GitHub Actions result. Earlier workflow attempts failed in SDK setup; the new workflow now installs the Android platform using the runner's SDK manager directly.
- No production deployment, DNS change, live database migration or PR merge is performed by this checklist.
