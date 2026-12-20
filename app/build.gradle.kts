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

        // Public API base URL configuration precedence:
        // 1. NITYAAYU_API_BASE_URL Gradle property
        // 2. NITYAAYU_API_BASE_URL environment variable
        // 3. NITYAAYU_BACKEND_BASE_URL Gradle property
        // 4. NITYAAYU_BACKEND_BASE_URL environment variable
        // 5. Build-type default:
        //    - release: https://api.nityaayu.co.in (online production ready out of the box)
        //    - debug:   "" (local offline development mode unless explicitly overridden)
        val configuredApiBaseUrl = listOfNotNull(
            (project.findProperty("NITYAAYU_API_BASE_URL") as? String)?.trim(),
            System.getenv("NITYAAYU_API_BASE_URL")?.trim(),
            (project.findProperty("NITYAAYU_BACKEND_BASE_URL") as? String)?.trim(),
            System.getenv("NITYAAYU_BACKEND_BASE_URL")?.trim()
        ).firstOrNull { it.isNotEmpty() } ?: ""
        val cleanConfiguredApiBaseUrl = configuredApiBaseUrl.replace("\"", "")
        buildConfigField("String", "NITYAAYU_API_BASE_URL", "\"$cleanConfiguredApiBaseUrl\"")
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
        // Release builds must use a dedicated private keystore supplied by CI.
        // Never fall back to the publicly known Android debug certificate.
        val releaseStorePath = System.getenv("RELEASE_STORE_FILE")?.trim().orEmpty()
        val releaseStorePassword = System.getenv("RELEASE_STORE_PASSWORD")?.trim().orEmpty()
        val releaseKeyAlias = System.getenv("RELEASE_KEY_ALIAS")?.trim().orEmpty()
        val releaseKeyPassword = System.getenv("RELEASE_KEY_PASSWORD")?.trim().orEmpty()
        if (releaseStorePath.isNotEmpty()) storeFile = file(releaseStorePath)
        if (releaseStorePassword.isNotEmpty()) storePassword = releaseStorePassword
        if (releaseKeyAlias.isNotEmpty()) keyAlias = releaseKeyAlias
        if (releaseKeyPassword.isNotEmpty()) keyPassword = releaseKeyPassword
    }
}

    buildTypes {
        release {
            val releaseApiBaseUrl = listOfNotNull(
                (project.findProperty("NITYAAYU_API_BASE_URL") as? String)?.trim(),
                System.getenv("NITYAAYU_API_BASE_URL")?.trim(),
                (project.findProperty("NITYAAYU_BACKEND_BASE_URL") as? String)?.trim(),
                System.getenv("NITYAAYU_BACKEND_BASE_URL")?.trim()
            ).firstOrNull { it.isNotEmpty() } ?: "https://api.nityaayu.co.in"
            buildConfigField("String", "NITYAAYU_API_BASE_URL", "\"${releaseApiBaseUrl.replace("\"", "")}\"")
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

// Fail during Gradle configuration, before AGP's release dependency graph
// (including lintVitalAnalyzeRelease) can run. This keeps the safety check
// deterministic even on memory-constrained CI runners. Debug builds are unaffected.
val releaseSigningTasksRequested = gradle.startParameter.taskNames.any { requestedTask ->
    requestedTask.substringAfterLast(':') in setOf("assembleRelease", "validateSigningRelease")
}
if (releaseSigningTasksRequested) {
    val requiredReleaseSigningSecrets = listOf(
        "RELEASE_STORE_FILE",
        "RELEASE_STORE_PASSWORD",
        "RELEASE_KEY_ALIAS",
        "RELEASE_KEY_PASSWORD"
    )
    val missingReleaseSigningSecrets = requiredReleaseSigningSecrets.filter {
        System.getenv(it).isNullOrBlank()
    }
    if (missingReleaseSigningSecrets.isNotEmpty()) {
        throw GradleException(
            "Release signing is blocked: configure dedicated CI secrets: ${missingReleaseSigningSecrets.joinToString()}"
        )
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
