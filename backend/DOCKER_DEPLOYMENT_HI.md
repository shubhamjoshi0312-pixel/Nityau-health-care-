# NityaAyu Backend — Docker Staging Preparation (Hindi)

यह दस्तावेज़ केवल तैयारी और स्थानीय/CI जाँच के लिए है। इसे पढ़ने या Docker image बनाने से कोई cloud service, billing या live deployment चालू नहीं होता।

## 1. Docker image बनाना

Windows PowerShell या Linux terminal में repository के अंदर:

```bash
cd backend
docker build -t nityaayu-backend:staging .
```

यह image multi-stage build इस्तेमाल करती है। इसमें source compile होता है और runtime image में development dependencies नहीं रखी जातीं। `.env`, local `node_modules`, tests और Git metadata Docker build context से बाहर रखे गए हैं।

## 2. चलाने से पहले जरूरी सुरक्षित settings

Live या staging server पर secrets केवल hosting platform के Secret/Environment settings में डालें। GitHub files, Dockerfile, chat, screenshots या APK में secrets न रखें।

जरूरी values (उदाहरण नाम):
- `NODE_ENV=staging`
- `PORT=4000`
- `DATABASE_URL` — staging PostgreSQL का सुरक्षित TLS connection
- `JWT_ACCESS_SECRET` — कम-से-कम 32 random bytes; placeholder नहीं
- `TRUST_PROXY_HOPS` — hosting proxy के अनुसार; बिना पुष्टि 1 न रखें
- `SMS_OTP_PROVIDER=DISABLED` जब तक वास्तविक DLT-approved SMS provider configure न हो

`TEST_HARNESS` staging/production में अनुमति नहीं है। असली मरीज डेटा तब तक न डालें जब तक कानूनी, गोपनीयता, clinical, backup और security review पूरी न हो।

## 3. Database migration अलग और नियंत्रित कदम है

Container start होते ही migration अपने-आप नहीं चलती। इससे अनचाहा schema change रोकने में मदद मिलती है।

Staging database की पहचान और backup की पुष्टि के बाद ही one-off command चलाएँ:

```bash
npm run migrate:status
npm run migrate:deploy
```

Migration के लिए direct PostgreSQL connection उपयोग करें; production database पर बिना backup/approval कोई migration न चलाएँ। `migrate reset`, `db push --force-reset` या production seeding न चलाएँ।

## 4. Health checks

- Liveness: `GET /api/v1/health`
- Database readiness: `GET /api/v1/health/ready`

Readiness endpoint 503 दे तो service को live traffic के लिए ready न मानें।

## 5. Android app और website

- Android production build के लिए dedicated release keystore और release secrets जरूरी हैं। CI का debug APK केवल internal testing artifact है।
- GitHub की मौजूदा `nityaayu-repair` branch में अभी `website/` source folder नहीं है। Website deploy करने से पहले उसका approved React source code इस repository में जोड़ना और अलग से build/test करना जरूरी है।
- कोई DNS, domain, paid hosting या public deployment इस guide से नहीं किया जाता।

## 6. Production से पहले अनिवार्य बाकी काम

- Live PostgreSQL का isolated staging test, backup/restore drill और migration checksum review
- SMS DLT provider, HTTPS domain, rate limits, monitoring और alerting
- Legal entity/contact/grievance details और published Terms/Privacy URLs
- Release keystore, API URL configuration, device QA और Play release checks
- Real partner onboarding, clinical workflow validation और data-protection review
