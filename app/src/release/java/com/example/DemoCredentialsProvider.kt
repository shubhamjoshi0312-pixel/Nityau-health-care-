package com.example

/**
 * RELEASE implementation of [DemoAuthProvider].
 *
 * Compiled exclusively into release builds. Strictly delegates to [ProductionDisabledAuthProvider]
 * so release artifacts can never authenticate using debug/demo credentials or fake OTPs.
 */
object DemoCredentialsProvider : DemoAuthProvider by ProductionDisabledAuthProvider
