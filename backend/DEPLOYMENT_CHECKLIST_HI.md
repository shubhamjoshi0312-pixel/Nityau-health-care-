# नित्याआयु हेल्थकेयर (NityaAyu Healthcare) — स्टेजिंग डिप्लॉयमेंट और मोबाइल स्मोक-टेस्ट मार्गदर्शिका (टोडाभीम पायलट)

> **दस्तावेज़ की स्थिति (Phase 11C — Read-Only Guide)**:
> - **लक्षित क्षेत्र**: टोडाभीम (Todabhim), राजस्थान — प्रारंभिक आंतरिक परीक्षण (Initial Internal Pilot)।
> - **लक्षित उपयोगकर्ता**: शुरुआती (Beginner-friendly) मार्गदर्शिका, विशेष रूप से उन उपयोगकर्ताओं के लिए जो मुख्य रूप से **Android फ़ोन** का उपयोग करते हैं।
> - **प्रारंभिक बजट**: ₹0 (मुफ्त टियर विकल्पों की सीमाओं और जोखिमों सहित)।
> - **महत्वपूर्ण स्पष्टीकरण**: यह दस्तावेज़ केवल एक चरण-दर-चरण मार्गदर्शिका है। इस फ़ाइल को बनाते समय किसी भी क्लाउड सर्वर, डेटाबेस या लाइव सेवा पर कोई बदलाव या डिप्लॉयमेंट नहीं किया गया है, और न ही इसे किसी लाइव बाहरी सेवा पर स्वतंत्र रूप से चलाकर देखा गया है।

---

## ⚠️ अनिवार्य सुरक्षा नियम (शुरू करने से पहले अवश्य पढ़ें)

1. **चैट में कभी भी गुप्त जानकारी (Secrets) पेस्ट न करें**:
   - अपना डेटाबेस पासवर्ड (`DATABASE_URL`), `JWT_ACCESS_SECRET`, `ADMIN_BOOTSTRAP_TOKEN`, एडमिन पासवर्ड, या Android कीस्टोर (`.jks`) पासवर्ड **कभी भी किसी AI चैट, WhatsApp या ईमेल में पेस्ट न करें**।
2. **ऑटोमेटेड टेस्ट पास होने का अर्थ "प्रोडक्शन-रेडी" नहीं है**:
   - GitHub Actions में ऑटोमेटेड टेस्ट पास होना भी **यह नहीं** दर्शाता कि ऐप वास्तविक मरीज़ों के इलाज के लिए तैयार है। नवीनतम सफल CI रन और टेस्ट संख्या हमेशा GitHub Actions से जाँचें; इस दस्तावेज़ में टेस्ट संख्या स्थायी रूप से न लिखें। वास्तविक मरीज़ों पर उपयोग से पहले भौतिक फ़ोन परीक्षण, डेटा बैकअप व्यवस्था, कानूनी/गोपनीयता समीक्षा और क्लिनिकल सत्यापन अनिवार्य है।
3. **रिलीज़ APK के लिए कभी भी Debug Key का उपयोग न करें**:
   - आंतरिक टेस्टिंग के लिए `app-debug.apk` का उपयोग करें। बाहरी लोगों को बाँटने वाले रिलीज़ APK को कभी भी `debug.keystore` से साइन न करें।

---

## 1. स्टेजिंग (Staging) बनाम प्रोडक्शन (Production) क्या है?

शुरुआती उपयोगकर्ताओं के लिए इन दोनों का अंतर समझना बहुत ज़रूरी है:

| बिंदु | **1. स्टेजिंग / आंतरिक पायलट (Staging)** | **2. प्रोडक्शन (Production)** |
| :--- | :--- | :--- |
| **उद्देश्य** | असली मरीज़ों को जोड़ने से पहले आपके अपने फ़ोन और आपकी छोटी टीम (2–5 लोग) द्वारा ऐप और सर्वर की पूरी जाँच करना। | वास्तविक मरीज़ों, नर्सों और क्लिनिकल स्टाफ द्वारा दैनिक स्वास्थ्य सेवाओं के लिए उपयोग। |
| **डेटा किसका होता है?** | केवल नकली/परीक्षण डेटा (Test Data) या टीम के सदस्यों का टेस्ट अकाउंट। | वास्तविक मरीज़ों का संवेदनशील स्वास्थ्य और व्यक्तिगत डेटा। |
| **खर्च और होस्टिंग** | ₹0 के मुफ्त टियर (जैसे Render Free + Neon Free) पर चलाया जा सकता है। | पेड, 24×7 ऑलवेज-ऑन सर्वर, ऑटोमैटिक डेली डेटाबेस बैकअप और अलर्टिंग अनिवार्य। |
| **त्रुटि का प्रभाव** | यदि सर्वर सो जाए या रीसेट करना पड़े, तो किसी वास्तविक मरीज़ को नुकसान नहीं होता। | सर्वर बंद होने या डेटा खोने पर मरीज़ की देखभाल और कानूनी सुरक्षा प्रभावित हो सकती है। |

> **नियम**: टोडाभीम पायलट की शुरुआत हमेशा **Staging (`NODE_ENV=staging`)** के रूप में ही करें।

---

## 2. हर जोखिम भरे कदम से पहले "रुकें और जाँचें" (Stop-and-Ask-for-Help Checkpoints)

नीचे दिए गए किसी भी कार्य को करने से पहले रुकें और यदि कोई संदेह हो तो किसी विश्वसनीय डेवलपर से पुष्टि करें:

- 🛑 **चेकपॉइंट 1 (बिलिंग / क्रेडिट कार्ड)**: यदि कोई वेबसाइट (Render, Neon, Supabase आदि) आपसे क्रेडिट कार्ड या बैंक विवरण माँगे, तो **तुरंत रुकें**। मुफ्त प्लान (Free Tier) चुनते समय सुनिश्चित करें कि मासिक शुल्क `$0` लिखा हो।
- 🛑 **चेकपॉइंट 2 (डेटाबेस माइग्रेशन)**: `prisma migrate deploy` चलाने से पहले 100% सुनिश्चित करें कि `DATABASE_URL` आपके नए खाली स्टेजिंग डेटाबेस का ही है—किसी पुराने या प्रोडक्शन डेटाबेस का नहीं।
- 🛑 **चेकपॉइंट 3 (प्रथम `SUPER_ADMIN` बूटस्ट्रैप)**: पहला सुपर-एडमिन अकाउंट बनते ही सर्वर सेटिंग से `ADMIN_BOOTSTRAP_TOKEN` को तुरंत हटाएँ।
- 🛑 **चेकपॉइंट 4 (APK वितरण)**: जब तक समर्पित प्रोडक्शन कीस्टोर (`.jks`) से साइन न हो और क्लिनिकल/कानूनी समीक्षा पूरी न हो, तब तक APK को आम मरीज़ों के साथ साझा न करें।

---

## 3. रिपॉजिटरी और एनवायरनमेंट वेरिएबल्स (Environment Variables) की सटीक जाँच

स्रोत कोड (`backend/src/config/env.ts`, `backend/.env.example`, `backend/src/modules/admin/admin.service.ts` और `app/build.gradle.kts`) से सत्यापित सटीक नाम नीचे दिए गए हैं। **अक्षरों के छोटे-बड़े रूप (Case-Sensitivity) और स्पेलिंग में कोई बदलाव न करें**:

### A. बैकएंड सर्वर (`backend`) के एनवायरनमेंट वेरिएबल्स

| वेरिएबल का सटीक नाम | स्टेजिंग के लिए अनुशंसित मान (उदाहरण) | कोड के अनुसार नियम और अनिवार्यता (`backend/src/config/env.ts`) |
| :--- | :--- | :--- |
| `NODE_ENV` | `staging` | अनिवार्य। इसे `staging` या `production` रखने पर सभी सुरक्षा जाँचें सक्रिय हो जाती हैं। |
| `NODE_VERSION` | `22` | क्लाउड होस्ट (जैसे Render) पर Node.js 22 (`>=22.6.0`) चुनें ताकि `backend/scripts/build.mjs` का बिल्ट-इन TypeScript ट्रांसफ़ॉर्म (`stripTypeScriptTypes`) बिना अतिरिक्त टाइप पैकेजों के काम करे। |
| `PORT` | `4000` (या क्लाउड द्वारा प्रदत्त) | वैकल्पिक (डिफ़ॉल्ट `4000`; Render अपने आप `PORT` सेट करता है)। |
| `DATABASE_URL` | `postgresql://<user>:<pass>@<host>:5432/<dbname>?sslmode=require` | **अनिवार्य**। `postgresql://` या `postgres://` से शुरू होना चाहिए और अंत में `?sslmode=require` होना चाहिए। |
| `JWT_ACCESS_SECRET` | *(कम से कम 32 अक्षरों की रैंडम स्ट्रिंग)* | **अनिवार्य**। ध्यान दें: इसका नाम `JWT_SECRET` **नहीं** है, बल्कि **`JWT_ACCESS_SECRET`** है। यह कम से कम 32 बाइट्स (32+ अक्षर) लंबा होना चाहिए और `changeme` या `secret` जैसा प्लेसहोल्डर नहीं हो सकता। |
| `MARKETPLACE_FIELD_ENCRYPTION_KEY` | *(JWT से अलग, कम से कम 32 बाइट्स की रैंडम सीक्रेट वैल्यू)* | **स्टेजिंग/प्रोडक्शन में अनिवार्य**। मरीज के पते, क्लिनिकल नोट्स, पार्टनर लाइसेंस और payout विवरण के AES-256-GCM एन्क्रिप्शन के लिए। इसे JWT key से अलग रखें, Secret Manager में सुरक्षित रखें और बिना re-encryption योजना के कभी न बदलें। उदाहरण जनरेट करने के लिए `openssl rand -base64 48` चलाएँ; वास्तविक सीक्रेट चैट या GitHub में न डालें। |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | वैकल्पिक (डिफ़ॉल्ट `15m` = 15 मिनट)। |
| `JWT_ISSUER` | `nityaayu-healthcare-api` | वैकल्पिक (डिफ़ॉल्ट `nityaayu-healthcare-api`)। |
| `JWT_AUDIENCE` | `nityaayu-healthcare-client` | वैकल्पिक (डिफ़ॉल्ट `nityaayu-healthcare-client`)। |
| `TRUST_PROXY_HOPS` | `1` | क्लाउड होस्टिंग (जैसे Render) के लिए **`1`** रखें ताकि रेट-लिमिटर को उपयोगकर्ता का सही IP मिले (`0` से `2` के बीच पूर्णांक मान्य)। |
| `AUTH_RATE_LIMIT_WINDOW_MS` | `900000` | वैकल्पिक (डिफ़ॉल्ट `900000` ms = 15 मिनट)। |
| `AUTH_RATE_LIMIT_MAX_ATTEMPTS` | `10` | वैकल्पिक (डिफ़ॉल्ट 15 मिनट में अधिकतम `10` प्रयास)। |
| `SMS_OTP_PROVIDER` | `DISABLED` | **अनिवार्य सुरक्षा नियम**: `staging`/`production` में इसे `TEST_HARNESS` रखना सख़्त वर्जित है (सर्वर स्टार्ट नहीं होगा)। जब तक असली DLT SMS गेटवे न हो, इसे `DISABLED` रखें। |
| `ABDM_GATEWAY_ENV` | `SANDBOX_DISABLED` | वैकल्पिक (डिफ़ॉल्ट `SANDBOX_DISABLED`)। |
| `ADMIN_BOOTSTRAP_TOKEN` | *(कम से कम 32 अक्षरों का रैंडम टोकन, केवल पहले एडमिन के निर्माण तक)* | वैकल्पिक। केवल पहला `SUPER_ADMIN` बनाने के लिए आवश्यक (32+ अक्षर, बिना `placeholder` या `changeme` शब्द के)। पहला एडमिन बनते ही इसे हटा दें। |

### B. Android ऐप (`app/build.gradle.kts`) का बिल्ड वेरिएबल

| वेरिएबल का सटीक नाम | स्टेजिंग के लिए मान (उदाहरण) | नियम (`NityaAyuBackendClient.kt`) |
| :--- | :--- | :--- |
| `NITYAAYU_API_BASE_URL` | `https://<आपकी-सर्विस-का-नाम>.onrender.com` | बाहरी सर्वर के लिए **`https://`** से शुरू होना अनिवार्य है। अंत में `/` लगाने की आवश्यकता नहीं है। खाली छोड़ने पर ऐप ऑफ़लाइन मोड (`LOCAL_OFFLINE_DEV`) में रहता है। |

---

## 4. होस्टिंग और PostgreSQL डेटाबेस विकल्पों की तुलना (₹0 प्रारंभिक बजट)

*(आधिकारिक प्रदाता दस्तावेज़ों की जाँच तिथि: **23 अक्टूबर 2026** — सभी मूल्य और सीमाएँ प्रदाताओं द्वारा भविष्य में बदली जा सकती हैं; भारतीय रुपये में दिए गए आँकड़े **अनुमानित (Estimates)** हैं)*

### विकल्प 1 (अनुशंसित ₹0 स्टेजिंग संयोजन): Render Free Web Service + Neon Free PostgreSQL
1. **Render Free Web Service (Node.js बैकएंड के लिए)**:
   - **लागत**: $0 / माह (₹0)।
   - **क्षमता**: 512 MB RAM, 0.1 CPU, प्रति माह 750 मुफ्त इंस्टेंस घंटे।
   - **स्लीप / कोल्ड-स्टार्ट सीमा**: यदि **15 मिनट** तक कोई रिक्वेस्ट नहीं आती, तो सर्वर सो जाता (spin down) है। अगली रिक्वेस्ट आने पर इसे जागने में **लगभग 50 से 60 सेकंड** लगते हैं।
2. **Neon Free Plan (PostgreSQL डेटाबेस के लिए)**:
   - **लागत**: $0 / माह (₹0, क्रेडिट कार्ड की आवश्यकता नहीं)।
   - **क्षमता**: प्रति प्रोजेक्ट **1 GB स्टोरेज**, 100 CU-hours प्रति माह कम्प्यूट।
   - **स्लीप सीमा**: 5 मिनट निष्क्रिय रहने पर डेटाबेस सस्पेंड होता है और रिक्वेस्ट आने पर **~1–3 सेकंड** में जाग जाता है।
   - **क्यों चुनें**: Render के खुद के मुफ्त PostgreSQL के विपरीत, Neon का मुफ्त डेटाबेस 30 दिन बाद डिलीट नहीं होता।

### विकल्प 2 (वैकल्पिक ₹0 संयोजन): Render Free Web Service + Supabase Free PostgreSQL
1. **Supabase Free Plan (PostgreSQL डेटाबेस के लिए)**:
   - **लागत**: $0 / माह (₹0)।
   - **क्षमता**: **500 MB डेटाबेस स्टोरेज**, 5 GB डेटाबेस Egress बैंडविड्थ, अधिकतम 2 सक्रिय मुफ्त प्रोजेक्ट।
   - **7-दिन का Auto-Pause जोखिम**: यदि लगातार **7 दिनों** तक डेटाबेस का उपयोग नहीं होता, तो Supabase प्रोजेक्ट को **पॉज़ (Pause)** कर देता है। पॉज़ होने पर ऐप काम नहीं करेगा और आपको Supabase डैशबोर्ड में लॉगिन करके मैन्युअल रूप से "Restore/Unpause" दबाना होगा।

### ⚠️ चेतावनी: Render का खुद का Free PostgreSQL क्यों न चुनें?
- Render.com का मुफ्त PostgreSQL डेटाबेस बनने के **30 दिन बाद समाप्त (Expire)** हो जाता है और 14 दिन के ग्रेस पीरियड के बाद **सारा डेटा स्थायी रूप से डिलीट कर दिया जाता है**। इसलिए मुफ्त पायलट में डेटाबेस के लिए Neon या Supabase का उपयोग करें।

### भविष्य के संभावित खर्च (जब आप मुफ्त टियर से पेड प्लान पर जाएँगे)
- **शुरुआती आंतरिक पायलट (विकल्प 1 या 2)**: **₹0 / माह**।
- **यदि भविष्य में 24×7 बिना स्लीप वाले बेसिक पेड प्लान पर अपग्रेड करें (अनुमानित लागत)**:
  - Render Starter Web Service (~$7/माह) + बेसिक पेड PostgreSQL (~$6 से $19/माह) = लगभग **$13 से $26 प्रति माह**।
  - भारतीय रुपये में अनुमान (₹84–₹87 प्रति USD विनिमय दर के अनुसार): **लगभग ₹1,100 से ₹2,250 प्रति माह**, जिस पर **18% GST और बैंक विदेशी मुद्रा शुल्क (Forex Markup 2%–3.5%)** अतिरिक्त लग सकता है (कुल अनुमानित **₹1,350 से ₹2,750 प्रति माह**)।

---

## 5. सुरक्षित डेटाबेस सेटअप और माइग्रेशन क्रम (Safe Database Setup & Migration Order)

> 🛑 **सख़्त चेतावनी (Warning)**:
> कभी भी किसी अज्ञात या प्रोडक्शन डेटाबेस पर बिना जाँच के माइग्रेशन न चलाएँ। माइग्रेशन चलाने से पहले हमेशा पुष्टि करें कि आपका `DATABASE_URL` केवल आपके नए पायलट/स्टेजिंग डेटाबेस की ओर इशारा कर रहा है।

### नियम A: Direct Connection बनाम Connection Pooler (`backend/.env.example`)
- Neon या Supabase अक्सर दो तरह के URL देते हैं:
  1. **Pooled URL** (जिसमें `-pooler` लिखा हो या पोर्ट `6543` हो) — यह सामान्य ऐप रनटाइम के लिए होता है।
  2. **Direct URL** (पोर्ट `5432`, बिना `-pooler` के) — **`npm run migrate:deploy` (`prisma migrate deploy`) चलाने के लिए Direct URL आवश्यक है** ताकि Prisma सुरक्षित रूप से एडवाइजरी लॉक (Advisory Lock) ले सके।
- दोनों URL के अंत में `?sslmode=require` लगा होना चाहिए।

### नियम B: माइग्रेशन से पहले चलने वाली Read-Only Preflight SQL क्वेरी (सभी 4 माइग्रेशन)
रिपॉजिटरी में कुल चार (4) माइग्रेशन फ़ोल्डर हैं:
1. `backend/prisma/migrations/20261022000000_phase8b_real_backend_foundation/migration.sql` (22 मुख्य तालिकाएँ और 19 Enums)
2. `backend/prisma/migrations/20261023000000_phase10e_postgres_concurrency_indexes/migration.sql` (`HomeCareAssignment` पर दो आंशिक यूनिक इंडेक्स)
3. `backend/prisma/migrations/20261115000000_cp4_homecare_booking_active_unique_index/migration.sql` (`HomeCareBooking` पर सक्रिय बुकिंग आंशिक यूनिक इंडेक्स `HomeCareBooking_active_patient_date_shift_service_key`)
4. `backend/prisma/migrations/20261119000000_cp45_partner_service_marketplace/migration.sql` (`CREATE EXTENSION IF NOT EXISTS btree_gist;`, 6 पार्टनर मार्केटप्लेस तालिकाएँ, और GiST ओवरलैप एक्सक्लूज़न बाधाएँ)

यदि डेटाबेस बिल्कुल नया और खाली है (जैसे नया Neon PostgreSQL डेटाबेस), तो `btree_gist` उपलब्ध होने पर चारों माइग्रेशन एक साथ चल जाएँगे। माइग्रेशन चलाने से पहले अपने डेटाबेस के SQL Editor में नीचे दी गई **Read-Only SELECT** क्वेरी चलाकर जाँच सकते हैं (या `Manual Staging Prisma Migration` GitHub Action यह जाँच अपने आप Fail-Closed रूप में करता है):

```sql
-- 0. जाँचें कि PostgreSQL सर्वर पर btree_gist एक्सटेंशन उपलब्ध है (1 पंक्ति मिलनी चाहिए):
SELECT name, default_version
FROM pg_available_extensions
WHERE name = 'btree_gist';

-- 1. (यदि HomeCareAssignment टेबल पहले से मौजूद है) जाँचें कि किसी bookingId पर एक से अधिक सक्रिय असाइनमेंट न हों:
SELECT "bookingId", COUNT(*) AS active_count
FROM "HomeCareAssignment"
WHERE "status" IN ('OFFERED', 'ACCEPTED', 'IN_PROGRESS')
GROUP BY "bookingId"
HAVING COUNT(*) > 1;

-- 2. (यदि HomeCareAssignment टेबल पहले से मौजूद है) जाँचें कि किसी availabilityId पर एक से अधिक सक्रिय असाइनमेंट न हों:
SELECT "availabilityId", COUNT(*) AS active_count
FROM "HomeCareAssignment"
WHERE "status" IN ('OFFERED', 'ACCEPTED', 'IN_PROGRESS')
GROUP BY "availabilityId"
HAVING COUNT(*) > 1;

-- 3. (यदि HomeCareBooking टेबल पहले से मौजूद है) जाँचें कि एक ही मरीज़/तारीख/शिफ्ट/सेवा के लिए एक से अधिक सक्रिय बुकिंग न हों:
SELECT "patientUserId", "serviceDate", "shiftType", "serviceType", COUNT(*) AS active_count
FROM "HomeCareBooking"
WHERE "status" IN ('PENDING_ASSIGNMENT', 'ASSIGNED', 'IN_PROGRESS')
GROUP BY "patientUserId", "serviceDate", "shiftType", "serviceType"
HAVING COUNT(*) > 1;
```

- **अपेक्षित परिणाम**: क्वेरी #0 में `btree_gist` दिखना चाहिए, और क्वेरी #1, #2, #3 का परिणाम **`0 rows` (शून्य पंक्तियाँ)** होना चाहिए।
- यदि डुप्लिकेट क्वेरी में `0 rows` से अधिक कुछ भी दिखे, तो **रुकें (Stop)**—बिना समीक्षा के माइग्रेशन न चलाएँ।

### नियम C: Prisma `5.22.0` बिल्ड, जनरेट और सुरक्षित माइग्रेशन नियम (`backend/package.json` एवं `backend/scripts/build.mjs` से सत्यापित)
`backend/package.json` और `backend/package-lock.json` में `@prisma/client` और `prisma` CLI दोनों को सटीक संस्करण **`5.22.0`** पर पिन (Pin) किया गया है, तथा `backend/scripts/build.mjs` हर बिल्ड के दौरान स्वचालित रूप से `prisma generate --schema ./prisma/schema.prisma` और `tsc -p tsconfig.build.json` चलाता है।

क्लाउड होस्ट (जैसे Render) पर `backend` डायरेक्टरी के लिए सेटिंग्स:
- **रूट डायरेक्टरी (Root Directory)**: `backend`
- **सामान्य बिल्ड कमांड (Standard Build Command — इसमें कभी भी `migrate:deploy` शामिल न करें)**:
  ```bash
  npm ci --include=dev && npm run build
  ```
  *(नोट: `--include=dev` यह सुनिश्चित करता है कि यदि होस्ट पर `NODE_ENV=production` सेट है, तब भी `typescript` और `@types/*` पैकेज बिल्ड के समय उपलब्ध रहें, और `npm run build` स्वयं `prisma generate` तथा `tsc` चलाएगा।)*
- **सर्वर स्टार्ट कमांड (Start Command)**:
  ```bash
  npm start
  ```
  *(यह `node dist/server.js` चलाता है)*

#### 📱 केवल Android फ़ोन उपयोगकर्ता के लिए माइग्रेशन (`migrate:deploy`) चलाने की सुरक्षित विधि
Render के **Free Web Service** प्लान में वेब डैशबोर्ड पर इंटरैक्टिव टर्मिनल (`Render Shell`) उपलब्ध **नहीं** होता।

- **चेतावनी — वेब-सर्विस Build Command में माइग्रेशन कभी न जोड़ें**:
  - वेब-सर्विस की Build Command में `npm run migrate:deploy` (अस्थायी रूप से भी) **कभी न डालें**। हर बार कोड पुश होने, ऑटो-रीडिप्लॉय होने या बिल्ड रीट्राई होने पर माइग्रेशन अपने आप चल सकता है, जो Pooled कनेक्शन पर हैंग हो सकता है या किसी गलत डेटाबेस को प्रभावित कर सकता है।
- **सुरक्षित तरीके**:
  1. **तरीका 1 (कंप्यूटर या विश्वसनीय डेवलपर द्वारा)**: कंप्यूटर से स्टेजिंग के Direct `DATABASE_URL` (पोर्ट `5432`, बिना `-pooler` के) पर केवल एक बार यह कमांड चलाएँ:
     ```bash
     npm --prefix backend run migrate:deploy
     ```
  2. **तरीका 2 (Android फ़ोन के ब्राउज़र से)**: अपने निजी GitHub रिपॉजिटरी में एक मैन्युअल वन-ऑफ़ GitHub Actions वर्कफ़्लो (`workflow_dispatch`) का उपयोग करें जिसे आप फ़ोन के ब्राउज़र से केवल तब बटन दबाकर चलाएँ जब माइग्रेशन करना हो।

---

## 6. सर्वर हेल्थ और रेडीनेस एंडपॉइंट्स की जाँच (`backend/src/app.ts`)

सर्वर चालू होने के बाद अपने Android फ़ोन के Chrome ब्राउज़र में नीचे दिए गए दोनों URL खोलकर जाँचें:

1. **लिवनेस जाँच (Liveness Healthcheck)**:
   - **URL**: `GET https://<आपका-सर्वर>.onrender.com/api/v1/health`
   - **अपेक्षित उत्तर (`200 OK`)**:
     ```json
     {
       "success": true,
       "data": {
         "status": "ok",
         "service": "nityaayu-clinical-backend"
       }
     }
     ```
2. **डेटाबेस रेडीनेस जाँच (Database Readiness Healthcheck)**:
   - **URL**: `GET https://<आपका-सर्वर>.onrender.com/api/v1/health/ready`
   - **अपेक्षित उत्तर (`200 OK` — जब PostgreSQL सफलतापूर्वक जुड़ा हो)**:
     ```json
     {
       "success": true,
       "data": {
         "status": "ready",
         "service": "nityaayu-clinical-backend",
         "database": "connected"
       }
     }
     ```
   - यदि यहाँ `503 SERVICE_UNAVAILABLE` मिले, तो इसका अर्थ है कि सर्वर डेटाबेस से कनेक्ट नहीं हो पा रहा है (`DATABASE_URL` या SSL सेटिंग जाँचें)।

---

## 7. प्रथम `SUPER_ADMIN` अकाउंट बनाने (Bootstrap) की सुरक्षित प्रक्रिया

स्रोत कोड (`backend/src/modules/admin/admin.routes.ts` और `admin.service.ts`) के अनुसार, सुरक्षा कारणों से कोई भी सामान्य व्यक्ति अपने आप एडमिन अकाउंट रजिस्टर नहीं कर सकता। पहला `SUPER_ADMIN` बनाने की प्रक्रिया नीचे दी गई है:

1. **चरण 1**: अपने होस्टिंग डैशबोर्ड (जैसे Render Environment Variables) में अस्थायी रूप से `ADMIN_BOOTSTRAP_TOKEN` सेट करें (कम से कम 32 रैंडम अक्षर; इसमें `placeholder` या `changeme` शब्द न लिखें)।
2. **चरण 2**: `POST https://<आपका-सर्वर>.onrender.com/api/v1/admin/bootstrap` पर एक बार रिक्वेस्ट भेजें:
   - **Headers**:
     - `Content-Type: application/json`
     - `X-Admin-Bootstrap-Token: <आपका-ADMIN_BOOTSTRAP_TOKEN>`
   - **JSON Body** (`bootstrapSuperAdminSchema` के अनुसार):
     ```json
     {
       "mobile": "98XXXXXXXX",
       "password": "<कम-से-कम-8-अक्षरों-का-मजबूत-पासवर्ड>",
       "fullName": "Pilot Super Admin"
     }
     ```
3. **चरण 3**: सफल होने पर सर्वर `201 Created` लौटाएगा। इसके बाद डेटाबेस में एक `SUPER_ADMIN` मौजूद होने के कारण यह एंडपॉइंट हमेशा के लिए लॉक (`409 CONFLICT`) हो जाता है।
4. **चरण 4 (अनिवार्य सुरक्षा नियम)**: बूटस्ट्रैप सफल होते ही अपने होस्टिंग डैशबोर्ड के Environment Variables से **`ADMIN_BOOTSTRAP_TOKEN` को तुरंत हटा (Delete कर) दें**। इससे यह एंडपॉइंट कोड और डेटाबेस दोनों स्तरों पर बंद हो जाता है।
5. **चरण 5 (`/admin` वेब डैशबोर्ड लॉगिन)**:
   - अब अपने फ़ोन के ब्राउज़र में `https://<आपका-सर्वर>.onrender.com/admin` खोलें।
   - अपने `SUPER_ADMIN` मोबाइल नंबर और पासवर्ड से लॉगिन करें।
   - वहाँ **"4. User Directory"** टैब में जाकर आप नर्स (`STAFF_NURSE`), `GDA`, या `OPERATIONS_ADMIN` के अकाउंट बना सकते हैं।

---

## 8. सही HTTPS बैकएंड URL के साथ Android Debug APK बनाना (`app/build.gradle.kts` से सत्यापित)

`app/build.gradle.kts` (लाइन 22–25) में `NITYAAYU_API_BASE_URL` को **केवल Gradle Property (`-PNITYAAYU_API_BASE_URL=...`) या सिस्टम एनवायरनमेंट वेरिएबल (`System.getenv("NITYAAYU_API_BASE_URL")`)** से पढ़ा जाता है।

> ⚠️ **महत्वपूर्ण तकनीकी नियम (`.env` बनाम Gradle Property)**:
> `app/build.gradle.kts` में `secrets-gradle-plugin` प्लगइन नहीं लगा है, इसलिए Gradle अपने आप `.env` फ़ाइल से `NITYAAYU_API_BASE_URL` **नहीं** पढ़ता। यदि आप केवल `.env` फ़ाइल में URL लिखेंगे और Gradle प्रॉपर्टी या सिस्टम एनवायरनमेंट वेरिएबल पास नहीं करेंगे, तो `BuildConfig.NITYAAYU_API_BASE_URL` खाली (`""`) रह जाएगा और APK ऑफ़लाइन मोड (`LOCAL_OFFLINE_DEV`) में ही बनेगा।

1. **Gradle Property द्वारा APK बनाने की सटीक कमांड (अनुशंसित)**:
   ```bash
   gradle :app:assembleDebug -PNITYAAYU_API_BASE_URL=https://<आपका-सर्वर>.onrender.com
   ```
2. **सिस्टम एनवायरनमेंट वेरिएबल द्वारा APK बनाने की कमांड (वैकल्पिक)**:
   ```bash
   NITYAAYU_API_BASE_URL=https://<आपका-सर्वर>.onrender.com gradle :app:assembleDebug
   ```
3. **APK फ़ाइल का स्थान**:
   - `app/build/outputs/apk/debug/app-debug.apk`
4. **महत्वपूर्ण जाँच**:
   - जब आप फ़ोन पर ऐप खोलेंगे, तो कनेक्शन बैनर पर **"Connected to Verified NityaAyu Backend Server"** दिखना चाहिए (न कि "Local Offline Development Mode")।

---

## 9. वास्तविक Android फ़ोन पर स्मोक-टेस्ट चेकलिस्ट (Physical-Phone Smoke-Test Checklist)

अपने Android फ़ोन पर `app-debug.apk` इंस्टॉल करने के बाद नीचे दिए गए क्रम में एक-एक करके जाँच करें:

- [ ] **1. भाषा बदलाव (Hindi / English Toggle)**:
  - ऐप के शीर्ष बार में हिंदी (`अ`) और अंग्रेजी (`A`) बटन दबाकर देखें कि सभी संदेश दोनों भाषाओं में स्पष्ट दिख रहे हैं।
- [ ] **2. नया मरीज़ पंजीकरण (Patient Registration — `POST /api/v1/auth/register`)**:
  - `AuthScreen` पर "Register" टैब चुनें, नाम, 10-अंकीय मोबाइल नंबर और पासवर्ड (8+ अक्षर) डालकर रजिस्टर करें।
  - पुष्टि करें कि आप सीधे `PatientPortalScreen` में लॉगिन हो गए हैं।
- [ ] **3. मरीज़ प्रोफ़ाइल सेव और सर्वर सिंक (2-चरणीय प्रक्रिया — `GET` और `PATCH /api/v1/patient/profile`)**:
  - **चरण 3A (लोकल प्रोफ़ाइल सेव करना)**: `PatientPortalScreen` के **"Local Patient Profile"** कार्ड में ब्लड ग्रुप (जैसे `O+`), शहर (`Todabhim` / `Karauli`), पिनकोड (6 अंक, जैसे `321611`) और एलर्जी भरकर पहले लोकल प्रोफ़ाइल सेव बटन दबाएँ।
  - **चरण 3B (सर्वर पर सिंक करना)**: इसके बाद नीचे **"Server-Backed Home-Care & Profile Sync"** कार्ड में जाकर **"Sync Local Profile to Server (लोकल प्रोफ़ाइल सर्वर पर सिंक करें)"** बटन दबाएँ।
  - पुष्टि करें कि `PATCH /api/v1/patient/profile` सफल होता है और सर्वर द्वारा जनरेट किया गया `patientId` (`NA-...`) स्क्रीन पर दिखता है।
- [ ] **4. होम-केयर बुकिंग बनाना (`POST /api/v1/patient/home-care/bookings`)**:
  - "Request Home-Care Nursing Visit" बटन दबाएँ।
  - सेवा का प्रकार (`STAFF_NURSE` / `GDA` / `PHYSIOTHERAPY`), शिफ्ट (`MORNING` / `AFTERNOON` / `NIGHT`), भविष्य की तारीख (`YYYY-MM-DD`), पता, शहर और 6-अंकीय पिनकोड भरकर सबमिट करें।
  - पुष्टि करें कि सर्वर से बुकिंग रेफरेंस (`NA-HC-...`) और स्थिति `PENDING_ASSIGNMENT` प्राप्त होती है।
- [ ] **5. बुकिंग सूची देखना (`GET /api/v1/patient/home-care/bookings`)**:
  - रिफ्रेश बटन दबाकर पुष्टि करें कि आपकी बुकिंग सूची में दिख रही है।
- [ ] **6. बुकिंग रद्द करना (`POST /api/v1/patient/home-care/bookings/:id/cancel`)**:
  - बुकिंग कार्ड पर "Cancel Booking (बुकिंग रद्द करें)" बटन दबाएँ और पुष्टि करें कि स्थिति `CANCELLED` हो जाती है।
- [ ] **7. लॉगआउट और पुनः लॉगिन (`POST /api/v1/auth/logout` एवं `POST /api/v1/auth/login`)**:
  - लॉगआउट बटन दबाएँ और फिर उसी मोबाइल नंबर व पासवर्ड से दोबारा लॉगिन करें। पुष्टि करें कि आपका प्रोफ़ाइल और बुकिंग डेटा सर्वर से सुरक्षित वापस लोड होता है।
- [ ] **8. भुगतान webhook secret की जाँच**:
  - जिस payment provider का webhook चालू हो, उसके लिए अलग MARKETPLACE_WEBHOOK_SECRET_<PROVIDER> कम-से-कम 32 random bytes का secret रखें।
  - Production/staging में JWT secret या साझा fallback secret का उपयोग न करें।
  - Secret को केवल hosting secret manager में रखें; GitHub, .env.example, चैट या logs में वास्तविक मान न डालें।

- [ ] **9. सेशन समाप्ति (Session Expiry — 15 मिनट बाद)**:
  - `JWT_ACCESS_EXPIRES_IN` डिफ़ॉल्ट रूप से `15m` है। 15 मिनट बाद जब टोकन समाप्त हो जाए, तो रिफ्रेश करने पर ऐप को सुरक्षित रूप से `401` पकड़कर **"पुनः लॉगिन करें (Sign In Again)"** स्क्रीन दिखानी चाहिए।

---

## 10. वर्तमान सीमाएँ (Limitations — वास्तविक मरीज़ों पर उपयोग से पहले अनिवार्य सावधानियाँ)

1. **आपातकालीन सेवा (Emergency Services) नहीं है**:
   - यह ऐप **108 एम्बुलेंस या अस्पताल की इमरजेंसी का विकल्प नहीं है**। किसी भी आपातकालीन स्थिति में तुरंत अस्पताल या 108 पर कॉल करें।
2. **SMS OTP अभी बंद है (`SMS_OTP_PROVIDER=DISABLED`)**:
   - जब तक DLT पंजीकृत SMS गेटवे नहीं जोड़ा जाता, तब तक:
     - मरीज़ **SMS OTP से लॉगिन नहीं कर सकते** (केवल मोबाइल + पासवर्ड लॉगिन काम करेगा)।
     - स्टाफ पोर्टल में होम-केयर शिफ्ट शुरू/समाप्त करने का **Shift Start/End OTP काम नहीं करेगा** (`503 SERVICE_UNAVAILABLE` संदेश दिखेगा)।
3. **डेटा बैकअप की सीमा**:
   - मुफ्त PostgreSQL टियर (Neon Free / Supabase Free) में ऑटोमैटिक डेली बैकअप शामिल नहीं है।
4. **मॉनिटरिंग और इन-मेमोरी रेट-लिमिटिंग**:
   - सर्वर डाउन होने पर अपने आप SMS/फ़ोन अलर्ट भेजने की सुविधा अभी नहीं जुड़ी है।
   - `AuthRateLimiter` सर्वर की मेमोरी में चलता है और सर्वर रीस्टार्ट होने पर रीसेट हो जाता है।
5. **क्लिनिकल और गोपनीयता सीमा**:
   - मरीज़ द्वारा दर्ज किए गए वाइटल्स और स्वास्थ्य विवरण `PATIENT_REPORTED` (स्व-रिपोर्टेड) हैं, डॉक्टर द्वारा सत्यापित नहीं।
   - वास्तविक मरीज़ों को जोड़ने से पहले भारतीय डेटा सुरक्षा कानून (DPDP Act 2023) और क्लिनिकल प्रोटोकॉल की विशेषज्ञ समीक्षा आवश्यक है।

---

## 11. समस्या निवारण (Troubleshooting)

| समस्या (Symptom) | संभावित कारण (Cause) | समाधान (Fix) |
| :--- | :--- | :--- |
| **ऐप में पहली बार बटन दबाने पर "Server timed out" आता है** | Render का मुफ्त सर्वर 15 मिनट बाद सो जाता है (~50–60 सेकंड कोल्ड-स्टार्ट), जबकि Android ऐप का रीड टाइमआउट 15 सेकंड है। | 30–45 सेकंड प्रतीक्षा करें और ऐप में **"पुनः प्रयास करें (Retry)"** दबाएँ। दूसरी कोशिश में सर्वर तुरंत जवाब देगा। |
| **`/api/v1/health/ready` पर `503 SERVICE_UNAVAILABLE` आता है** | PostgreSQL डेटाबेस सो रहा है, पॉज़ (Supabase 7-दिन) हो गया है, या `DATABASE_URL` गलत है। | Neon/Supabase डैशबोर्ड खोलकर देखें कि डेटाबेस Active है या नहीं, और पुष्टि करें कि `DATABASE_URL` के अंत में `?sslmode=require` लगा है। |
| **सर्वर स्टार्ट होते ही क्रैश हो जाता है (`Invalid or missing JWT_ACCESS_SECRET`)** | एनवायरनमेंट वेरिएबल का नाम गलत लिखा गया है (जैसे `JWT_SECRET`) या वह 32 अक्षरों से छोटा है। | वेरिएबल का नाम सटीक **`JWT_ACCESS_SECRET`** रखें और उसमें कम से कम 32 रैंडम अक्षर डालें। |
| **सर्वर क्रैश होता है (`TEST_HARNESS is strictly prohibited`)** | `NODE_ENV=staging` या `production` के साथ `SMS_OTP_PROVIDER=TEST_HARNESS` सेट कर दिया गया है। | `SMS_OTP_PROVIDER` को **`DISABLED`** पर सेट करें। |
| **ऐप हमेशा "Local Offline Development Mode" दिखाता है** | APK बनाते समय `NITYAAYU_API_BASE_URL` खाली छूट गया था, या उसमें `http://` (बिना `s` के) लिखा गया था। | `NityaAyuBackendClient` किसी भी रिमोट `http://` URL को अस्वीकार कर देता है। हमेशा वैध **`https://`** URL के साथ APK बनाएँ। |
| **ऐप के शीर्ष पर लाल रंग में `RELEASE SIGNING BLOCKER` दिखता है** | `Release` बिल्ड प्रकार (`assembleRelease`) को `debug.keystore` से साइन किया गया है। | आंतरिक परीक्षण के लिए `assembleDebug` (`app-debug.apk`) का उपयोग करें। रिलीज़ बिल्ड केवल समर्पित `.jks` प्रोडक्शन कीस्टोर से ही साइन करें। |

---

## 12. कौन-से काम Android फ़ोन से हो सकते हैं और किनके लिए कंप्यूटर/डेवलपर चाहिए?

### A. वे काम जो आप सीधे अपने Android फ़ोन से कर सकते हैं
- AI Studio से प्रोजेक्ट को अपने निजी GitHub अकाउंट में एक्सपोर्ट/सिंक करना।
- फ़ोन के Chrome ब्राउज़र से Render और Neon के डैशबोर्ड देखना, SQL Editor में Read-Only Duplicate-Check क्वेरी चलाना, और Environment Variables सेट करना।
- सेक्शन 5 (नियम C, तरीका 2) के अनुसार निजी GitHub रिपॉजिटरी के `Actions` टैब से नियंत्रित वन-ऑफ मैन्युअल (`workflow_dispatch`) माइग्रेशन जॉब चलाना (न कि Web Service के नियमित Build/Start कमांड में)।
- ब्राउज़र में `/api/v1/health` और `/api/v1/health/ready` खोलकर सर्वर की जाँच करना।
- ब्राउज़र में `/admin` खोलकर स्टाफ अकाउंट बनाना और होम-केयर बुकिंग क्यू (Booking Queue) प्रबंधित करना।
- अपने Android फ़ोन में `app-debug.apk` इंस्टॉल करके सेक्शन 9 की पूरी स्मोक-टेस्ट चेकलिस्ट चलाना।

### B. वे काम जिनके लिए कंप्यूटर या विश्वसनीय डेवलपर की मदद लगेगी
- पहली बार `POST /api/v1/admin/bootstrap` कॉल करते समय कस्टम हेडर `X-Admin-Bootstrap-Token` भेजना (कंप्यूटर पर `curl`/Postman से आसान है)।
- कंप्यूटर से सीधे `npm --prefix backend run migrate:deploy` चलाना (सेक्शन 5, नियम C, तरीका 1)।
- डेटाबेस का नियमित मैन्युअल बैकअप (`pg_dump`) कंप्यूटर में सुरक्षित डाउनलोड करना।
- बाहरी वितरण से पहले `keytool` से प्रोडक्शन `.jks` साइनिंग कीस्टोर बनाना और Signed Release APK तैयार करना।
