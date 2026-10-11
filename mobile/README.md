# NityaAyu Healthcare — Mobile Applications (Flutter Foundation)
**Brand: NityaAyu (नित्यायु)**

Yeh directory NityaAyu Healthcare platform ke do mobile applications contain karti hai:
1. **Patient App** (`mobile/patient_app/`): Patients aur unke parivaar ke liye application.
2. **Staff App** (`mobile/staff_app/`): Staff Nurses, GDA / Caregivers, aur Critical Care / ICU Nurses ke liye role-adaptive clinical mobile console.

---

## 1. Required Software / Prerequisites

In applications ko run karne ke liye aapke system me yeh tools hone chahiye:

| Tool | Minimum Version | Download Link |
|---|---|---|
| **Flutter SDK** | `>= 3.16.0` (Dart `>= 3.2.0`) | [https://flutter.dev/docs/get-started/install](https://flutter.dev/docs/get-started/install) |
| **Android Studio / Xcode** | Latest | [https://developer.android.com/studio](https://developer.android.com/studio) |
| **VS Code** (Optional) | Latest with Flutter Extension | [https://code.visualstudio.com/](https://code.visualstudio.com/) |

System check command:
```bash
flutter doctor -v
```

---

## 2. Project Architecture & Folder Structure

Dono apps clean **Feature-First Architecture** follow karti hain:

```
mobile/
├── patient_app/                  # Patient & Caretaker Mobile App
│   ├── lib/
│   │   ├── main.dart             # App Entry Point & Env Initializer
│   │   ├── app.dart              # MaterialApp.router + Theme Configuration
│   │   ├── core/
│   │   │   ├── config/           # Base URL & Environment Config (Dev, Staging, Prod)
│   │   │   ├── constants/        # API endpoints, Multilingual Strings (English & Hindi)
│   │   │   ├── errors/           # ApiException & Failure models
│   │   │   ├── network/          # Dio ApiClient & AuthInterceptor
│   │   │   ├── routing/          # GoRouter with Auth Guards
│   │   │   ├── storage/          # FlutterSecureStorage Token abstraction
│   │   │   ├── theme/            # Material 3 Healthcare Design System (Teal & Navy)
│   │   │   ├── utils/            # Indian Mobile & OTP Validators
│   │   │   └── widgets/          # PrimaryButton, CustomTextField, Loading, ErrorCard
│   │   └── features/
│   │       ├── auth/             # OTP Login, Verification, Riverpod AuthNotifier
│   │       └── shell/            # Patient AppShell (Home, Care, Health, Family, Profile)
│   └── test/                     # Unit & Widget tests
│
└── staff_app/                    # Single Role-Adaptive Healthcare Staff App
    ├── lib/                      # Core infrastructure identical to Patient App
    │   └── features/
    │       ├── auth/             # Staff OTP Login with Professional Role Selector
    │       └── shell/            # Dynamic Shell adapting to Staff Nurse, GDA, or ICU Nurse
    └── test/                     # Role mapping & Unit tests
```

---

## 3. Dependencies Installation

Dono folders me alag-alag dependencies install karein:

### Patient App:
```bash
cd mobile/patient_app
flutter pub get
```

### Staff App:
```bash
cd mobile/staff_app
flutter pub get
```

---

## 4. How to Run Applications (Kaise Chalayein)

### A. Patient App Chalana:
```bash
cd mobile/patient_app

# Development mode (Android Emulator loopback to backend at 10.0.2.2:4000):
flutter run

# Agar physical phone par test kar rahe hain, apne PC ka local IP address provide karein:
flutter run --dart-define=API_BASE_URL=http://192.168.1.100:4000/api/v1
```

### B. Staff App Chalana:
```bash
cd mobile/staff_app
flutter run
```

Staff App login screen par aapko apna role select karne ka option milega:
- **Staff Nurse**: Dashboard, Patients/Care, Tasks, Notifications, Profile
- **GDA / Caregiver**: Dashboard, Care, Tasks, Notifications, Profile
- **Critical Care / ICU Nurse**: Dashboard, Patients, Clinical Tasks, Vitals, Notifications, Profile

Navigation bar dynamically authenticated role ke mutabik badal jaata hai.

---

## 5. How to Run Automated Tests

Unit tests run karne ke liye:

### Patient App Tests:
```bash
cd mobile/patient_app
flutter test
```

### Staff App Tests:
```bash
cd mobile/staff_app
flutter test
```

---

## 6. Environment & API URL Configuration

API base URL hardcode nahi kiya gaya hai. Yeh `core/config/env_config.dart` se aata hai:

- **Local Development**: `http://10.0.2.2:4000/api/v1` (Android Emulator default)
- **Staging**: `https://staging-api.nityaayu.health/api/v1`
- **Production**: `https://api.nityaayu.health/api/v1`

Production build banate waqt:
```bash
flutter build apk --release --dart-define=API_BASE_URL=https://api.nityaayu.health/api/v1
```

---

## 7. Security Notes (Suraksha Niyam)

1. **Tokens Storage**: Access token aur Refresh token kabhi bhi plain text SharedPreferences me save nahi hote. Dono apps `flutter_secure_storage` (Android Keystore / iOS Keychain) use karti hain.
2. **Zero Sensitive Logging**: Dio network interceptors sensitive data (OTP, Bearer tokens, passwords) ko log nahi karte.
3. **Frontend Role Checks vs Backend Security**: Staff App ka role-adaptive UI sirf user interface convenience ke liye hai. Real security backend RBAC middleware (`requireRole`) par depend karti hai.
4. **No Secrets in Code**: Koi bhi API keys, payment secrets, ya database passwords client code me add nahi kiye gaye hain.

---

## 8. What is Intentionally NOT Implemented in Step 2

Yeh foundation step hai. Nimn modules future phases me add honge:
- Live Home-care nurse booking & payment checkout
- Live Vitals recording & critical-care ICU charting
- Doctor teleconsultation & video calling
- Diagnostic lab sample dispatch & report viewer
- Medicine prescription ordering & pharmacy delivery
- Emergency SOS backend escalation queue
- Offline encrypted SQLite database sync engine
