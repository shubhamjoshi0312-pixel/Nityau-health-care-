# Secure doctor teleconsultation implementation

Status: implementation plan prepared; provider account and application integration are not yet active.

## Selected integration

Use 8x8 Jitsi as a Service (JaaS) rather than the public `meet.jit.si` rooms. The official JaaS documentation provides Android/iOS mobile SDK support and requires a per-participant JWT signed by the application backend. The Android SDK connects to `https://8x8.vc` and uses a room in the application's JaaS AppID namespace.

Official references:
- Mobile SDK setup: https://developer.8x8.com/jaas/docs/mobile-sdk-overview/
- JWT claims and signing: https://developer.8x8.com/jaas/docs/api-keys-jwt/
- API key handling: https://developer.8x8.com/jaas/docs/api-keys-overview/
- Current JaaS pricing/MAU FAQ: https://developer.8x8.com/jaas/docs/faq/

The provider currently documents a free Dev tier with 25 monthly active users. The same FAQ describes $0.99 per additional MAU, and paid plans are billed in USD. This must be treated as a usage-metered external service, not as permanently free. Do not upgrade, add a payment method, or incur charges without the owner's explicit approval. Disable recording, transcription, livestreaming, file upload, and other nonessential meeting features.

## Required NityaAyu call-access contract

A call must not be created from a patient-supplied room name or a public/static link. The backend must issue a short-lived JaaS JWT only after checking all of the following:

1. Caller has a valid NityaAyu authenticated session and active user account.
2. Booking exists and is a `TELECONSULTATION` booking.
3. Caller is either the patient who created that exact booking, or the DOCTOR account linked to that booking's partner profile.
4. Doctor's partner profile is owner-approved (`VERIFIED_APPROVED`), active, and belongs to the doctor caller.
5. Marketplace service-delivery consent for that patient and booking is still granted.
6. Booking is in an allowed confirmed/accepted/in-progress state and has not been cancelled or disputed.
7. Booking time is within a narrow join window. A future appointment must not expose an indefinitely reusable room token.
8. Payment/booking eligibility follows the final approved business rule; do not assume a manually submitted UTR is paid until Finance/Admin verifies it.

JWTs must be minted server-side with RS256 and the JaaS private key. Use an exact per-booking room name, the authenticated NityaAyu user ID, a role-derived display name, a doctor-only moderator claim, and a very short expiry (target five minutes). Never send the private key or long-lived provider credentials to Android or the browser. Do not log JWTs or include them in analytics.

## Required user experience

- Patient booking detail: show appointment time, doctor identity/verification status, call status, and a Join button only when the booking is eligible.
- Doctor workspace: show assigned teleconsultation appointments and a Join button only for the doctor's own booking.
- Both sides: camera/microphone permission handling, pre-join preview, mute/unmute, camera switch, reconnect state, leave-call action, and clear failure/retry messages.
- The website and Android app must call the same authenticated backend session endpoint.
- Do not show a working-video badge or claim the consultation is live until provider connection and two-party join are verified.

## Required verification before real patients

- Backend tests: patient can request only their own eligible booking; doctor can request only their assigned booking; unrelated patient/doctor, non-doctor partner, unapproved doctor, revoked consent, wrong service mode, cancelled/disputed/unpaid booking, and out-of-window requests are rejected.
- JWT tests: RS256 signature, correct AppID/key ID, exact room binding, participant ID, doctor-only moderator privilege, disabled recording/transcription, and expiry.
- Android and website integration tests using synthetic patient/doctor accounts.
- Verify both parties can join the same booking room, leave, reconnect, and cannot join another booking's room.
- Security/privacy review, provider terms/data-processing review, and operational escalation path before production use.

## Current blockers

- No JaaS AppID, API key ID, or private key has been provisioned for NityaAyu.
- No JaaS provider account/usage limit has been configured. No plan upgrade or payment method is approved.
- The current marketplace schema has booking and partner relations but no dedicated consultation lifecycle/session record or consultation note model.
- No call UI, Android SDK, website SDK, or secure session-token endpoint has been integrated yet.
- The current Render backend deployment is not configured to deploy the active feature branch. Do not change deployment branch or deploy until tests and release review pass.

## Safety rule

Until the blockers and verification above are complete, the existing `TELECONSULTATION` catalog item represents a booking request only. It must not be represented as a functioning in-app video consultation, and real patients must not be directed to a public reusable meeting room.
