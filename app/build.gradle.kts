plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.google.devtools.ksp)
}

android {
    namespace = "com.example"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.aistudio.nityaayu.healthcare"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // Public API base URL configuration (empty = Local Offline Development Mode;
        // never sends patient data to any external or fake server when unconfigured).
        // Precedence:
        // 1. NITYAAYU_API_BASE_URL Gradle property
        // 2. NITYAAYU_API_BASE_URL environment variable
        // 3. NITYAAYU_BACKEND_BASE_URL Gradle property
        // 4. NITYAAYU_BACKEND_BASE_URL environment variable
        // 5. Empty string ("") for local offline development
        val configuredApiBaseUrl = listOfNotNull(
            (project.findProperty("NITYAAYU_API_BASE_URL") as? String)?.trim(),
            System.getenv("NITYAAYU_API_BASE_URL")?.trim(),
            (project.findProperty("NITYAAYU_BACKEND_BASE_URL") as? String)?.trim(),
            System.getenv("NITYAAYU_BACKEND_BASE_URL")?.trim()
        ).firstOrNull { it.isNotEmpty() } ?: ""
        buildConfigField("String", "NITYAAYU_API_BASE_URL", "\"${configuredApiBaseUrl.replace("\"", "")}\"")
        
        // Central medical-record vault remains disabled until private cloud storage,
        // partner access controls, and production operational checks are complete.
        val medicalRecordsEnabled = listOfNotNull(
            (project.findProperty("ENABLE_MEDICAL_RECORDS") as? String)?.trim(),
            System.getenv("ENABLE_MEDICAL_RECORDS")?.trim()
        ).firstOrNull { it.isNotEmpty() }?.toBooleanStrictOrNull() ?: false
        buildConfigField("boolean", "ENABLE_MEDICAL_RECORDS", medicalRecordsEnabled.toString())
    }

    // =========================================================================
    // RELEASE SIGNING & MINIFICATION SAFETY DOCUMENTATION (Phase 6F)
    // - In the cloud preview container, the template signingConfigs block below
    //   must remain structurally intact for container compatibility.
    // - At runtime, ReleaseSigningAudit inspects the X.509 signing certificate
    //   and flags any non-debug build signed with CN=Android Debug as a
    //   RELEASE SIGNING BLOCKER so debug-signed artifacts can never silently pass
    //   as production releases.
    // - For external production release builds, supply a dedicated release keystore
    //   via CI/CD environment variables (never commit keystores or passwords):
    //     RELEASE_STORE_FILE, RELEASE_STORE_PASSWORD,
    //     RELEASE_KEY_ALIAS, RELEASE_KEY_PASSWORD
    // - R8 minification (isMinifyEnabled = false) is intentionally kept off
    //   until full hardware QA is completed against app/proguard-rules.pro.
    // =========================================================================
   signingConfigs {
    getByName("debug") {
        storeFile = file("${System.getProperty("user.home")}/.android/debug.keystore")
        storePassword = "android"
        keyAlias = "androiddebugkey"
        keyPassword = "android"
    }
    create("release") {
        storeFile = rootProject.file("debug.keystore")
        storePassword = "android"
        keyAlias = "androiddebugkey"
        keyPassword = "android"
    }
}

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.getByName("release")
        }
        debug {
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            all {
                // Robolectric 4.16.1 fetches Android framework jars at test runtime.
                // Use Google's Maven Central mirror to avoid intermittent Central rate limits in CI.
                it.systemProperty(
                    "robolectric.dependency.repo.url",
                    "https://maven-central.storage-download.googleapis.com/maven2/"
                )
                it.systemProperty("robolectric.dependency.repo.id", "google-maven-central")
            }
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.core)
    implementation(libs.androidx.compose.material.icons.extended)

    implementation(libs.coil.compose)

    // Room Database Local Persistence (Phase 6A)
    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)

    // Jetpack Preferences DataStore (Phase 6C)
    implementation(libs.androidx.datastore.preferences)

    testImplementation(libs.junit)
    testImplementation(libs.androidx.junit)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.core)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(platform(libs.androidx.compose.bom))
    testImplementation(libs.androidx.compose.ui.test.junit4)

    debugImplementation(libs.androidx.compose.ui.tooling)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
}
