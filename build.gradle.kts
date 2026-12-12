plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.google.devtools.ksp) apply false
}

// Ensure ephemeral container instances always have ~/.android/debug.keystore seeded from rootProject debug.keystore
val userAndroidDebugKeystore = file("${System.getProperty("user.home")}/.android/debug.keystore")
val rootDebugKeystore = rootProject.file("debug.keystore")
if (!userAndroidDebugKeystore.exists() && rootDebugKeystore.exists()) {
    userAndroidDebugKeystore.parentFile?.mkdirs()
    rootDebugKeystore.copyTo(userAndroidDebugKeystore, overwrite = false)
}
