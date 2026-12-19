package com.example.data.preferences

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.*
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap

// Application-scoped single DataStore instance
val Context.appPreferencesDataStore: DataStore<Preferences> by preferencesDataStore(name = "nitya_ayu_user_preferences")

data class AppUserPreferences(
  val isHindi: Boolean = true,
  val preferredLocale: String = "hi-IN",
  val largeFontMode: Boolean = false,
  val audioAlertsEnabled: Boolean = true,
  val customBackendUrl: String = ""
)

/**
 * Versioned, timestamped legal document acceptance record scoped to a specific
 * role and account identifier (or device first-launch scope).
 */
data class LegalAcceptanceRecord(
  val scopeKey: String,
  val acceptedTermsVersion: String,
  val acceptedPrivacyVersion: String,
  val acceptedAtIso: String,
  val isAccepted: Boolean
)

/**
 * Granular point-of-use contextual consent record scoped to a specific role and account identifier.
 */
data class ContextualConsentStateRecord(
  val scopeKey: String,
  val purposeKey: String,
  val isGranted: Boolean,
  val consentVersion: String,
  val updatedAtIso: String
)

class AppPreferencesRepository(
  private val dataStore: DataStore<Preferences>,
  private val appContext: Context? = null
) {

  companion object {
    val PREF_IS_HINDI = booleanPreferencesKey("pref_is_hindi")
    val PREF_PREFERRED_LOCALE = stringPreferencesKey("pref_preferred_locale")
    val PREF_LARGE_FONT_MODE = booleanPreferencesKey("pref_large_font_mode")
    val PREF_AUDIO_ALERTS = booleanPreferencesKey("pref_audio_alerts_enabled")
    val PREF_CUSTOM_BACKEND_URL = stringPreferencesKey("pref_custom_backend_url")

    private const val PREFS_RUNTIME_SERVER_CONFIG = "nityaayu_runtime_server_config"
    private const val KEY_RUNTIME_BACKEND_URL = "runtime_backend_base_url_v1"

    const val SCOPE_FIRST_LAUNCH_DEVICE = "device_first_launch"
    const val GUEST_READONLY_SCOPE = "guest_readonly_preview"

    // Thread-safe mirror used for immediate synchronous validation in UI & tests while persisted in DataStore
    private val legalAcceptanceCache = ConcurrentHashMap<String, LegalAcceptanceRecord>()
    private val contextualConsentCache = ConcurrentHashMap<String, ContextualConsentStateRecord>()

    fun patientScopeKey(patientIdentifier: String): String {
      val clean = patientIdentifier.trim().ifBlank { "anonymous_patient" }
      return if (clean == GUEST_READONLY_SCOPE || clean.startsWith("guest")) {
        GUEST_READONLY_SCOPE
      } else {
        "patient:$clean"
      }
    }

    fun partnerScopeKey(staffMobile: String, role: String): String {
      val cleanMobile = staffMobile.trim().ifBlank { "unknown_partner" }
      val cleanRole = role.trim().uppercase().ifBlank { "STAFF" }
      return "partner:$cleanRole:$cleanMobile"
    }

    fun isGuestScope(scopeKey: String): Boolean {
      val normalized = scopeKey.trim().lowercase()
      return normalized == GUEST_READONLY_SCOPE || normalized.startsWith("guest")
    }

    fun resetInMemoryConsentCachesForTesting() {
      legalAcceptanceCache.clear()
      contextualConsentCache.clear()
    }

    @Volatile
    private var INSTANCE: AppPreferencesRepository? = null

    fun getInstance(context: Context): AppPreferencesRepository {
      val appCtx = context.applicationContext
      runCatching {
        val prefs = appCtx.getSharedPreferences(PREFS_RUNTIME_SERVER_CONFIG, Context.MODE_PRIVATE)
        val savedUrl = prefs.getString(KEY_RUNTIME_BACKEND_URL, null)?.trim().orEmpty()
        if (
          savedUrl.isNotEmpty() &&
          !com.example.data.remote.NityaAyuBackendClient.sharedInstance.isBackendConfigured &&
          com.example.data.remote.NityaAyuBackendClient.isVerifiedBackendBaseUrl(savedUrl)
        ) {
          com.example.data.remote.NityaAyuBackendClient.sharedInstance =
            com.example.data.remote.NityaAyuBackendClient(configuredBaseUrl = savedUrl)
        }
      }
      return INSTANCE ?: synchronized(this) {
        INSTANCE ?: AppPreferencesRepository(appCtx.appPreferencesDataStore, appCtx).also {
          INSTANCE = it
        }
      }
    }
  }

  private fun legalTermsVersionKey(scopeKey: String) = stringPreferencesKey("legal_terms_ver_$scopeKey")
  private fun legalPrivacyVersionKey(scopeKey: String) = stringPreferencesKey("legal_privacy_ver_$scopeKey")
  private fun legalAcceptedAtKey(scopeKey: String) = stringPreferencesKey("legal_accepted_at_$scopeKey")
  private fun legalIsAcceptedKey(scopeKey: String) = booleanPreferencesKey("legal_accepted_flag_$scopeKey")

  private fun contextualGrantedKey(scopeKey: String, purposeKey: String) =
    booleanPreferencesKey("ctx_consent_granted_${scopeKey}_$purposeKey")
  private fun contextualVersionKey(scopeKey: String, purposeKey: String) =
    stringPreferencesKey("ctx_consent_ver_${scopeKey}_$purposeKey")
  private fun contextualUpdatedAtKey(scopeKey: String, purposeKey: String) =
    stringPreferencesKey("ctx_consent_ts_${scopeKey}_$purposeKey")

  val preferencesFlow: Flow<AppUserPreferences> = dataStore.data
    .catch { exception ->
      if (exception is IOException) {
        emit(emptyPreferences())
      } else {
        throw exception
      }
    }
    .map { preferences ->
      val preferredLocale = preferences[PREF_PREFERRED_LOCALE]
        ?: if (preferences[PREF_IS_HINDI] ?: true) "hi-IN" else "en-IN"
      AppUserPreferences(
        isHindi = preferredLocale == "hi-IN",
        preferredLocale = preferredLocale,
        largeFontMode = preferences[PREF_LARGE_FONT_MODE] ?: false,
        audioAlertsEnabled = preferences[PREF_AUDIO_ALERTS] ?: true,
        customBackendUrl = preferences[PREF_CUSTOM_BACKEND_URL] ?: ""
      )
    }

  fun getSavedBackendServerUrl(): String {
    val ctx = appContext ?: return ""
    return runCatching {
      val prefs = ctx.getSharedPreferences(PREFS_RUNTIME_SERVER_CONFIG, Context.MODE_PRIVATE)
      prefs.getString(KEY_RUNTIME_BACKEND_URL, null)?.trim().orEmpty()
    }.getOrDefault("")
  }

  suspend fun setCustomBackendUrl(rawUrl: String): Boolean {
    val cleanUrl = rawUrl.trim().trimEnd('/')
    if (cleanUrl.isNotEmpty() && !com.example.data.remote.NityaAyuBackendClient.isVerifiedBackendBaseUrl(cleanUrl)) {
      return false
    }
    val effectiveUrl = cleanUrl.ifEmpty { com.example.data.remote.NityaAyuBackendClient.resolveDefaultBaseUrl() }
    com.example.data.remote.NityaAyuBackendClient.sharedInstance =
      com.example.data.remote.NityaAyuBackendClient(configuredBaseUrl = effectiveUrl)
    appContext?.let { ctx ->
      runCatching {
        val prefs = ctx.getSharedPreferences(PREFS_RUNTIME_SERVER_CONFIG, Context.MODE_PRIVATE)
        if (cleanUrl.isEmpty()) {
          prefs.edit().remove(KEY_RUNTIME_BACKEND_URL).commit()
        } else {
          prefs.edit().putString(KEY_RUNTIME_BACKEND_URL, cleanUrl).commit()
        }
      }
    }
    dataStore.edit { preferences ->
      preferences[PREF_CUSTOM_BACKEND_URL] = cleanUrl
    }
    return true
  }

  suspend fun setLanguage(isHindi: Boolean) {
    setPreferredLocale(if (isHindi) "hi-IN" else "en-IN")
  }

  /** Persists a locale code while retaining the legacy Hindi/English UI flag. */
  suspend fun setPreferredLocale(locale: String) {
    val supportedLocales = setOf(
      "hi-IN", "en-IN", "hi-Latn-IN", "mr-IN", "gu-IN", "ta-IN", "te-IN", "bn-IN", "pa-IN"
    )
    require(locale in supportedLocales) { "Unsupported language selection" }
    dataStore.edit { preferences ->
      preferences[PREF_PREFERRED_LOCALE] = locale
      preferences[PREF_IS_HINDI] = locale == "hi-IN"
    }
  }

  suspend fun setLargeFontMode(enabled: Boolean) {
    dataStore.edit { preferences ->
      preferences[PREF_LARGE_FONT_MODE] = enabled
    }
  }

  suspend fun setAudioAlertsEnabled(enabled: Boolean) {
    dataStore.edit { preferences ->
      preferences[PREF_AUDIO_ALERTS] = enabled
    }
  }

  /**
   * Records explicit acceptance of Terms & Conditions and Privacy Policy for a specific scope.
   * Guest read-only scopes never persist personal data consent records.
   */
  suspend fun recordLegalAcceptance(
    scopeKey: String,
    termsVersion: String,
    privacyVersion: String,
    acceptedAtIso: String
  ): LegalAcceptanceRecord? {
    val cleanScope = scopeKey.trim()
    if (cleanScope.isEmpty() || isGuestScope(cleanScope)) {
      return null
    }
    val record = LegalAcceptanceRecord(
      scopeKey = cleanScope,
      acceptedTermsVersion = termsVersion.trim(),
      acceptedPrivacyVersion = privacyVersion.trim(),
      acceptedAtIso = acceptedAtIso.trim(),
      isAccepted = true
    )
    legalAcceptanceCache[cleanScope] = record
    dataStore.edit { prefs ->
      prefs[legalTermsVersionKey(cleanScope)] = record.acceptedTermsVersion
      prefs[legalPrivacyVersionKey(cleanScope)] = record.acceptedPrivacyVersion
      prefs[legalAcceptedAtKey(cleanScope)] = record.acceptedAtIso
      prefs[legalIsAcceptedKey(cleanScope)] = true
    }
    return record
  }

  /**
   * Explicitly records a decline/rejection by clearing any acceptance for the scope.
   * Declining never marks a user as having consented.
   */
  suspend fun recordLegalDecline(scopeKey: String) {
    val cleanScope = scopeKey.trim()
    if (cleanScope.isEmpty()) return
    legalAcceptanceCache.remove(cleanScope)
    dataStore.edit { prefs ->
      prefs.remove(legalTermsVersionKey(cleanScope))
      prefs.remove(legalPrivacyVersionKey(cleanScope))
      prefs.remove(legalAcceptedAtKey(cleanScope))
      prefs[legalIsAcceptedKey(cleanScope)] = false
    }
  }

  fun getLegalAcceptanceRecord(scopeKey: String): LegalAcceptanceRecord? {
    val cleanScope = scopeKey.trim()
    if (cleanScope.isEmpty() || isGuestScope(cleanScope)) return null
    return legalAcceptanceCache[cleanScope]?.takeIf { it.isAccepted }
  }

  /**
   * Returns true ONLY if the scope has explicitly accepted BOTH the exact required
   * Terms version and Privacy Policy version. If a material policy update changes
   * either version string, this returns false so renewed acceptance is requested.
   */
  fun hasAcceptedRequiredLegalVersions(
    scopeKey: String,
    requiredTermsVersion: String,
    requiredPrivacyVersion: String
  ): Boolean {
    val record = getLegalAcceptanceRecord(scopeKey) ?: return false
    return record.isAccepted &&
      record.acceptedTermsVersion == requiredTermsVersion.trim() &&
      record.acceptedPrivacyVersion == requiredPrivacyVersion.trim() &&
      record.acceptedAtIso.isNotBlank()
  }

  /**
   * Records a single purpose-specific contextual consent grant or withdrawal for a scope.
   * Never records personal health consent for guest read-only preview sessions.
   */
  suspend fun recordContextualConsent(
    scopeKey: String,
    purposeKey: String,
    isGranted: Boolean,
    consentVersion: String,
    updatedAtIso: String
  ): ContextualConsentStateRecord? {
    val cleanScope = scopeKey.trim()
    val cleanPurpose = purposeKey.trim()
    if (cleanScope.isEmpty() || cleanPurpose.isEmpty() || isGuestScope(cleanScope)) {
      return null
    }
    val compositeKey = "$cleanScope::$cleanPurpose"
    val record = ContextualConsentStateRecord(
      scopeKey = cleanScope,
      purposeKey = cleanPurpose,
      isGranted = isGranted,
      consentVersion = consentVersion.trim(),
      updatedAtIso = updatedAtIso.trim()
    )
    contextualConsentCache[compositeKey] = record
    dataStore.edit { prefs ->
      prefs[contextualGrantedKey(cleanScope, cleanPurpose)] = isGranted
      prefs[contextualVersionKey(cleanScope, cleanPurpose)] = record.consentVersion
      prefs[contextualUpdatedAtKey(cleanScope, cleanPurpose)] = record.updatedAtIso
    }
    return record
  }

  fun getContextualConsentRecord(scopeKey: String, purposeKey: String): ContextualConsentStateRecord? {
    val cleanScope = scopeKey.trim()
    val cleanPurpose = purposeKey.trim()
    if (cleanScope.isEmpty() || cleanPurpose.isEmpty() || isGuestScope(cleanScope)) {
      return null
    }
    return contextualConsentCache["$cleanScope::$cleanPurpose"]
  }

  fun isContextualConsentGranted(
    scopeKey: String,
    purposeKey: String,
    requiredVersion: String? = null
  ): Boolean {
    val record = getContextualConsentRecord(scopeKey, purposeKey) ?: return false
    if (!record.isGranted) return false
    if (!requiredVersion.isNullOrBlank() && record.consentVersion != requiredVersion.trim()) {
      return false
    }
    return true
  }
}
