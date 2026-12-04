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
    val releaseStoreFilePath = providers.gradleProperty("RELEASE_STORE_FILE")
        .orElse(providers.environmentVariable("RELEASE_STORE_FILE"))
    val releaseStorePasswordValue = providers.gradleProperty("RELEASE_STORE_PASSWORD")
        .orElse(providers.environmentVariable("RELEASE_STORE_PASSWORD"))
    val releaseKeyAliasValue = providers.gradleProperty("RELEASE_KEY_ALIAS")
        .orElse(providers.environmentVariable("RELEASE_KEY_ALIAS"))
    val releaseKeyPasswordValue = providers.gradleProperty("RELEASE_KEY_PASSWORD")
        .orElse(providers.environmentVariable("RELEASE_KEY_PASSWORD"))

    signingConfigs {
        getByName("debug") {
            storeFile = file("${System.getProperty("user.home")}/.android/debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
        create("release") {
            // Release signing is owner-controlled. Never fall back to the debug keystore.
            val storePath = releaseStoreFilePath.orNull
            val storePass = releaseStorePasswordValue.orNull
            val alias = releaseKeyAliasValue.orNull
            val keyPass = releaseKeyPasswordValue.orNull
            if (!storePath.isNullOrBlank() && !storePass.isNullOrBlank() &&
                !alias.isNullOrBlank() && !keyPass.isNullOrBlank()) {
                storeFile = file(storePath)
                storePassword = storePass
                keyAlias = alias
                keyPassword = keyPass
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
            signingConfig = signingConfigs.getByName("release")
        }
        debug {
            signingConfig = signingConfigs.getByName("debug")
        }
    }


    // Fail closed when someone requests a release APK/AAB without a dedicated owner key.
    tasks.configureEach {
        if (name == "packageRelease") {
            doFirst {
                val storePath = releaseStoreFilePath.orNull
                val credentials = listOf(
                    storePath,
                    releaseStorePasswordValue.orNull,
                    releaseKeyAliasValue.orNull,
                    releaseKeyPasswordValue.orNull
                )
                if (credentials.any { it.isNullOrBlank() } ||
                    storePath.isNullOrBlank() || !project.file(storePath).isFile) {
                    throw GradleException(
                        "Release packaging blocked: configure RELEASE_STORE_FILE, " +
                            "RELEASE_STORE_PASSWORD, RELEASE_KEY_ALIAS and RELEASE_KEY_PASSWORD " +
                            "with a dedicated production keystore. Debug signing is never used for release."
                    )
                }
            }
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
