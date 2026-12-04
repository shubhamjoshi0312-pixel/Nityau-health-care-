val releaseStoreFile = System.getenv("RELEASE_STORE_FILE")?.takeIf { it.isNotBlank() }
val releaseStorePassword = System.getenv("RELEASE_STORE_PASSWORD")?.takeIf { it.isNotBlank() }
val releaseKeyAlias = System.getenv("RELEASE_KEY_ALIAS")?.takeIf { it.isNotBlank() }
val releaseKeyPassword = System.getenv("RELEASE_KEY_PASSWORD")?.takeIf { it.isNotBlank() }
val hasDedicatedReleaseSigning = listOf(
    releaseStoreFile,
    releaseStorePassword,
    releaseKeyAlias,
    releaseKeyPassword
).all { it != null }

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
        val configuredApiBaseUrl = (project.findProperty("NITYAAYU_API_BASE_URL") as? String)
            ?: System.getenv("NITYAAYU_API_BASE_URL")
            ?: ""
        buildConfigField("String", "NITYAAYU_API_BASE_URL", "\"${configuredApiBaseUrl.trim().replace("\"", "")}\"")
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
        // A release build must never silently inherit the debug keystore.
        // When all four dedicated release credentials are absent, Gradle leaves
        // this signing config unset; assembleRelease will therefore be unsigned
        // and cannot be mistaken for a Play Store-ready artifact.
        if (hasDedicatedReleaseSigning) {
            storeFile = rootProject.file(releaseStoreFile!!)
            storePassword = releaseStorePassword!!
            keyAlias = releaseKeyAlias!!
            keyPassword = releaseKeyPassword!!
        }
    }
}

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            // Do not fall back to debug signing when production credentials are absent.
            if (hasDedicatedReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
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
