plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.google.devtools.ksp)
}

// Production release signing is opt-in and must use owner-managed CI secrets.
// Debug credentials remain isolated to the debug build type only.
val releaseStoreFile = System.getenv("RELEASE_STORE_FILE")?.trim()?.takeIf { it.isNotEmpty() }
val releaseStorePassword = System.getenv("RELEASE_STORE_PASSWORD")?.takeIf { it.isNotEmpty() }
val releaseKeyAlias = System.getenv("RELEASE_KEY_ALIAS")?.trim()?.takeIf { it.isNotEmpty() }
val releaseKeyPassword = System.getenv("RELEASE_KEY_PASSWORD")?.takeIf { it.isNotEmpty() }
val hasReleaseSigning = listOf(
    releaseStoreFile,
    releaseStorePassword,
    releaseKeyAlias,
    releaseKeyPassword
).all { it != null }

gradle.taskGraph.whenReady {
    val releaseArtifactRequested = allTasks.any {
        it.name == "assembleRelease" || it.name == "bundleRelease"
    }
    if (releaseArtifactRequested && !hasReleaseSigning) {
        throw GradleException(
            "Production release signing is not configured. Set RELEASE_STORE_FILE, " +
                "RELEASE_STORE_PASSWORD, RELEASE_KEY_ALIAS and RELEASE_KEY_PASSWORD " +
                "as protected CI secrets. Debug keystore signing is never allowed for release."
        )
    }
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
        // Always register the named config because the release build type
        // references it during Gradle configuration, even for debug-only tasks.
        // Actual release tasks are blocked above unless all dedicated secrets exist.
        create("release") {
            if (hasReleaseSigning) {
                storeFile = file(releaseStoreFile!!)
                storePassword = releaseStorePassword!!
                keyAlias = releaseKeyAlias!!
                keyPassword = releaseKeyPassword!!
            }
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
