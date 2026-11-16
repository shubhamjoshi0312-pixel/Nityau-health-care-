package com.example.data.remote

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.util.Base64
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/**
 * Immutable representation of an authenticated patient/staff session stored inside
 * a single authenticated-encrypted (AES/GCM/NoPadding) payload.
 *
 * [toString] is intentionally redacted so accidental string conversion never exposes
 * the raw JWT access token or user mobile number in logs or crash reports.
 */
data class PersistedAuthSession(
  val accessToken: String,
  val expiresIn: String,
  val user: RemoteAuthenticatedUser,
  val savedAtEpochMs: Long
) {
  fun toRemoteAuthSession(): RemoteAuthSession =
    RemoteAuthSession(
      user = user,
      accessToken = accessToken,
      expiresIn = expiresIn
    )

  override fun toString(): String =
    "PersistedAuthSession(userId=${user.id}, role=${user.role}, accessToken=[REDACTED_JWT], savedAtEpochMs=$savedAtEpochMs)"
}

/**
 * Encapsulates a single AES-GCM encryption output consisting of a 12-byte (96-bit) IV
 * and the ciphertext combined with its 128-bit (16-byte) authentication tag.
 */
class CiphertextEnvelope(
  iv: ByteArray,
  ciphertextWithTag: ByteArray
) {
  val iv: ByteArray = iv.copyOf()
  val ciphertextWithTag: ByteArray = ciphertextWithTag.copyOf()

  init {
    require(this.iv.size == SecureSessionTokenStore.GCM_IV_LENGTH_BYTES) {
      "AES-GCM IV must be exactly ${SecureSessionTokenStore.GCM_IV_LENGTH_BYTES} bytes"
    }
    require(this.ciphertextWithTag.size > SecureSessionTokenStore.GCM_TAG_LENGTH_BYTES) {
      "AES-GCM ciphertext must include payload and ${SecureSessionTokenStore.GCM_TAG_LENGTH_BITS}-bit authentication tag"
    }
  }

  override fun toString(): String =
    "CiphertextEnvelope(ivBytes=${iv.size}, ciphertextBytes=${ciphertextWithTag.size})"
}

/**
 * Abstraction for the underlying AES/GCM/NoPadding cipher engine.
 * Production code uses [AndroidKeystoreSessionCipherEngine] backed by hardware/TEE AndroidKeyStore.
 * Unit tests in `src/test` provide a separate JVM JCE test cipher implementation.
 */
interface SessionCipherEngine {
  @Throws(GeneralSecurityException::class)
  fun encrypt(plaintext: ByteArray, aad: ByteArray): CiphertextEnvelope

  @Throws(GeneralSecurityException::class)
  fun decrypt(envelope: CiphertextEnvelope, aad: ByteArray): ByteArray

  fun resetKeyOnCorruption()
}

/**
 * Minimal key-value storage abstraction for encrypted session records.
 */
interface SessionKeyValueBackingStore {
  fun readRaw(key: String): String?
  fun writeRaw(key: String, value: String)
  fun removeRaw(key: String)
}

/**
 * Production [SessionKeyValueBackingStore] backed by private Android [SharedPreferences].
 * Only AES-GCM encrypted envelopes are ever written to this store.
 */
class SharedPreferencesSessionBackingStore(
  context: Context,
  prefsFileName: String = DEFAULT_PREFS_FILE_NAME
) : SessionKeyValueBackingStore {

  private val prefs: SharedPreferences =
    context.applicationContext.getSharedPreferences(prefsFileName, Context.MODE_PRIVATE)

  override fun readRaw(key: String): String? = prefs.getString(key, null)

  override fun writeRaw(key: String, value: String) {
    prefs.edit().putString(key, value).commit()
  }

  override fun removeRaw(key: String) {
    prefs.edit().remove(key).commit()
  }

  companion object {
    const val DEFAULT_PREFS_FILE_NAME = "nitya_ayu_secure_session_store"
  }
}

/**
 * Production [SessionCipherEngine] backed exclusively by the Android Keystore system
 * (`AndroidKeyStore`) using `AES/GCM/NoPadding` with a 256-bit non-exportable secret key,
 * randomized 12-byte IV per encryption enforced by Keystore, and a 128-bit authentication tag.
 */
class AndroidKeystoreSessionCipherEngine(
  private val keyAlias: String = DEFAULT_KEY_ALIAS
) : SessionCipherEngine {

  @Synchronized
  override fun encrypt(plaintext: ByteArray, aad: ByteArray): CiphertextEnvelope {
    val secretKey = getOrCreateSecretKey()
    val cipher = Cipher.getInstance(SecureSessionTokenStore.AES_GCM_TRANSFORMATION)
    cipher.init(Cipher.ENCRYPT_MODE, secretKey)
    val generatedIv = cipher.iv
      ?: throw GeneralSecurityException("AndroidKeyStore cipher did not provide an IV")
    if (generatedIv.size != SecureSessionTokenStore.GCM_IV_LENGTH_BYTES) {
      throw GeneralSecurityException(
        "Unexpected IV length (${generatedIv.size}) from AndroidKeyStore"
      )
    }
    cipher.updateAAD(aad)
    val ciphertextWithTag = cipher.doFinal(plaintext)
    return CiphertextEnvelope(iv = generatedIv, ciphertextWithTag = ciphertextWithTag)
  }

  @Synchronized
  override fun decrypt(envelope: CiphertextEnvelope, aad: ByteArray): ByteArray {
    if (envelope.iv.size != SecureSessionTokenStore.GCM_IV_LENGTH_BYTES) {
      throw GeneralSecurityException("Invalid AES-GCM IV length")
    }
    val secretKey = getExistingSecretKey()
      ?: throw GeneralSecurityException("AndroidKeyStore secret key is missing for session decryption")
    val cipher = Cipher.getInstance(SecureSessionTokenStore.AES_GCM_TRANSFORMATION)
    val spec = GCMParameterSpec(SecureSessionTokenStore.GCM_TAG_LENGTH_BITS, envelope.iv)
    cipher.init(Cipher.DECRYPT_MODE, secretKey, spec)
    cipher.updateAAD(aad)
    return cipher.doFinal(envelope.ciphertextWithTag)
  }

  @Synchronized
  override fun resetKeyOnCorruption() {
    try {
      val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE_PROVIDER).apply { load(null) }
      if (keyStore.containsAlias(keyAlias)) {
        keyStore.deleteEntry(keyAlias)
      }
    } catch (_: Exception) {
      // Fail-closed: never log sensitive details or crash during key cleanup.
    }
  }

  private fun getExistingSecretKey(): SecretKey? {
    val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE_PROVIDER).apply { load(null) }
    val entry = keyStore.getEntry(keyAlias, null) as? KeyStore.SecretKeyEntry
    return entry?.secretKey
  }

  private fun getOrCreateSecretKey(): SecretKey {
    getExistingSecretKey()?.let { return it }
    val keyGenerator = KeyGenerator.getInstance(
      KeyProperties.KEY_ALGORITHM_AES,
      ANDROID_KEYSTORE_PROVIDER
    )
    val parameterSpec = KeyGenParameterSpec.Builder(
      keyAlias,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    )
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(SecureSessionTokenStore.AES_KEY_SIZE_BITS)
      .setRandomizedEncryptionRequired(true)
      .build()
    keyGenerator.init(parameterSpec)
    return keyGenerator.generateKey()
  }

  companion object {
    private const val ANDROID_KEYSTORE_PROVIDER = "AndroidKeyStore"
    const val DEFAULT_KEY_ALIAS = "nityaayu_session_aes_gcm_v1"
  }
}

/**
 * Contract for persisting, loading, and clearing the authenticated backend session.
 */
interface SessionTokenStore {
  fun saveSession(session: RemoteAuthSession, savedAtEpochMs: Long = System.currentTimeMillis()): Boolean
  fun loadSession(): PersistedAuthSession?
  fun clearSession()
  fun hasStoredSession(): Boolean
}

/**
 * Fail-closed encrypted store for the NityaAyu Healthcare patient/staff JWT session.
 *
 * Security Guarantees:
 * 1. Uses `AES/GCM/NoPadding` with a fresh random 12-byte IV and 128-bit authentication tag on every write.
 * 2. Stores the JWT accessToken and `RemoteAuthenticatedUser` metadata together in one authenticated JSON payload.
 * 3. Binds the envelope format version and storage key as Additional Authenticated Data (AAD).
 * 4. Never writes tokens, passwords, or decrypted payloads to logs.
 * 5. Performs fail-closed recovery: if stored data is malformed, truncated, or fails AEAD tag verification,
 *    the corrupted entry is immediately wiped and `null` is returned.
 */
class SecureSessionTokenStore(
  private val backingStore: SessionKeyValueBackingStore,
  private val cipherEngine: SessionCipherEngine
) : SessionTokenStore {

  constructor(context: Context) : this(
    backingStore = SharedPreferencesSessionBackingStore(context),
    cipherEngine = AndroidKeystoreSessionCipherEngine()
  )

  private val lock = Any()

  override fun saveSession(session: RemoteAuthSession, savedAtEpochMs: Long): Boolean =
    synchronized(lock) {
      val trimmedToken = session.accessToken.trim()
      if (trimmedToken.isEmpty() || session.user.id.isBlank() || session.user.mobile.isBlank()) {
        return false
      }
      return try {
        val plaintextBytes = serializePayload(session, trimmedToken, savedAtEpochMs)
        val envelope = cipherEngine.encrypt(plaintextBytes, ENVELOPE_AAD_BYTES)
        PlaintextByteWiper.wipe(plaintextBytes)
        val serializedRecord = encodeEnvelopeRecord(envelope)
        backingStore.writeRaw(STORAGE_KEY_ENCRYPTED_SESSION, serializedRecord)
        true
      } catch (_: KeyPermanentlyInvalidatedException) {
        // Key was invalidated by OS security change; reset key and retry once.
        cipherEngine.resetKeyOnCorruption()
        retrySaveOnceAfterKeyReset(session, trimmedToken, savedAtEpochMs)
      } catch (_: Exception) {
        backingStore.removeRaw(STORAGE_KEY_ENCRYPTED_SESSION)
        false
      }
    }

  override fun loadSession(): PersistedAuthSession? =
    synchronized(lock) {
      val rawRecord = backingStore.readRaw(STORAGE_KEY_ENCRYPTED_SESSION) ?: return null
      if (rawRecord.isBlank()) {
        backingStore.removeRaw(STORAGE_KEY_ENCRYPTED_SESSION)
        return null
      }

      val envelope = decodeEnvelopeRecord(rawRecord)
      if (envelope == null) {
        // Corrupted envelope framing/Base64/IV size -> fail-closed cleanup
        backingStore.removeRaw(STORAGE_KEY_ENCRYPTED_SESSION)
        return null
      }

      var decryptedBytes: ByteArray? = null
      return try {
        decryptedBytes = cipherEngine.decrypt(envelope, ENVELOPE_AAD_BYTES)
        val session = deserializePayload(decryptedBytes)
        if (session == null) {
          backingStore.removeRaw(STORAGE_KEY_ENCRYPTED_SESSION)
          null
        } else {
          session
        }
      } catch (_: AEADBadTagException) {
        // Authenticated encryption tag mismatch (tampered ciphertext, IV, or AAD) -> wipe stored entry
        backingStore.removeRaw(STORAGE_KEY_ENCRYPTED_SESSION)
        null
      } catch (_: KeyPermanentlyInvalidatedException) {
        backingStore.removeRaw(STORAGE_KEY_ENCRYPTED_SESSION)
        cipherEngine.resetKeyOnCorruption()
        null
      } catch (_: GeneralSecurityException) {
        backingStore.removeRaw(STORAGE_KEY_ENCRYPTED_SESSION)
        cipherEngine.resetKeyOnCorruption()
        null
      } catch (_: Exception) {
        backingStore.removeRaw(STORAGE_KEY_ENCRYPTED_SESSION)
        null
      } finally {
        decryptedBytes?.let { PlaintextByteWiper.wipe(it) }
      }
    }

  override fun clearSession() {
    synchronized(lock) {
      backingStore.removeRaw(STORAGE_KEY_ENCRYPTED_SESSION)
    }
  }

  override fun hasStoredSession(): Boolean =
    synchronized(lock) {
      !backingStore.readRaw(STORAGE_KEY_ENCRYPTED_SESSION).isNullOrBlank()
    }

  private fun retrySaveOnceAfterKeyReset(
    session: RemoteAuthSession,
    trimmedToken: String,
    savedAtEpochMs: Long
  ): Boolean {
    return try {
      val plaintextBytes = serializePayload(session, trimmedToken, savedAtEpochMs)
      val envelope = cipherEngine.encrypt(plaintextBytes, ENVELOPE_AAD_BYTES)
      PlaintextByteWiper.wipe(plaintextBytes)
      backingStore.writeRaw(STORAGE_KEY_ENCRYPTED_SESSION, encodeEnvelopeRecord(envelope))
      true
    } catch (_: Exception) {
      backingStore.removeRaw(STORAGE_KEY_ENCRYPTED_SESSION)
      false
    }
  }

  private fun encodeEnvelopeRecord(envelope: CiphertextEnvelope): String {
    val encoder = Base64.getEncoder().withoutPadding()
    val ivBase64 = encoder.encodeToString(envelope.iv)
    val ciphertextBase64 = encoder.encodeToString(envelope.ciphertextWithTag)
    return "$ENVELOPE_VERSION$ENVELOPE_DELIMITER$ivBase64$ENVELOPE_DELIMITER$ciphertextBase64"
  }

  private fun decodeEnvelopeRecord(rawRecord: String): CiphertextEnvelope? {
    val parts = rawRecord.split(ENVELOPE_DELIMITER)
    if (parts.size != 3) return null
    val version = parts[0]
    if (version != ENVELOPE_VERSION) return null

    val ivBase64 = parts[1]
    val ciphertextBase64 = parts[2]
    if (ivBase64.isBlank() || ciphertextBase64.isBlank()) return null

    return try {
      val decoder = Base64.getDecoder()
      val iv = decoder.decode(ivBase64)
      val ciphertextWithTag = decoder.decode(ciphertextBase64)
      if (iv.size != GCM_IV_LENGTH_BYTES || ciphertextWithTag.size <= GCM_TAG_LENGTH_BYTES) {
        null
      } else {
        CiphertextEnvelope(iv = iv, ciphertextWithTag = ciphertextWithTag)
      }
    } catch (_: IllegalArgumentException) {
      null
    }
  }

  private fun serializePayload(
    session: RemoteAuthSession,
    trimmedToken: String,
    savedAtEpochMs: Long
  ): ByteArray {
    val userJson = JSONObject().apply {
      put("id", session.user.id)
      put("mobile", session.user.mobile)
      put("role", session.user.role)
      if (session.user.fullName != null) {
        put("fullName", session.user.fullName)
      } else {
        put("fullName", JSONObject.NULL)
      }
      put("isActive", session.user.isActive)
      if (session.user.lastLoginAt != null) {
        put("lastLoginAt", session.user.lastLoginAt)
      } else {
        put("lastLoginAt", JSONObject.NULL)
      }
      put("createdAt", session.user.createdAt)
      put("updatedAt", session.user.updatedAt)
    }

    val root = JSONObject().apply {
      put("schemaVersion", PAYLOAD_SCHEMA_VERSION)
      put("accessToken", trimmedToken)
      put("expiresIn", session.expiresIn.ifBlank { "12h" })
      put("savedAtEpochMs", savedAtEpochMs)
      put("user", userJson)
    }
    return root.toString().toByteArray(Charsets.UTF_8)
  }

  private fun deserializePayload(decryptedBytes: ByteArray): PersistedAuthSession? {
    val jsonText = String(decryptedBytes, Charsets.UTF_8)
    val root = JSONObject(jsonText)
    val schemaVersion = root.optInt("schemaVersion", -1)
    if (schemaVersion != PAYLOAD_SCHEMA_VERSION) return null

    val accessToken = root.optString("accessToken", "").trim()
    val expiresIn = root.optString("expiresIn", "12h").trim()
    val savedAtEpochMs = root.optLong("savedAtEpochMs", 0L)
    val userObj = root.optJSONObject("user") ?: return null

    val userId = userObj.optString("id", "").trim()
    val mobile = userObj.optString("mobile", "").trim()
    val role = userObj.optString("role", "").trim()
    val isActive = userObj.optBoolean("isActive", true)

    if (accessToken.isEmpty() || userId.isEmpty() || mobile.isEmpty() || role.isEmpty() || !isActive) {
      return null
    }

    val fullName =
      if (userObj.isNull("fullName")) null
      else userObj.optString("fullName", "").takeIf { it.isNotBlank() }

    val lastLoginAt =
      if (userObj.isNull("lastLoginAt")) null
      else userObj.optString("lastLoginAt", "").takeIf { it.isNotBlank() }

    val user = RemoteAuthenticatedUser(
      id = userId,
      mobile = mobile,
      role = role,
      fullName = fullName,
      isActive = isActive,
      lastLoginAt = lastLoginAt,
      createdAt = userObj.optString("createdAt", ""),
      updatedAt = userObj.optString("updatedAt", "")
    )

    return PersistedAuthSession(
      accessToken = accessToken,
      expiresIn = expiresIn.ifEmpty { "12h" },
      user = user,
      savedAtEpochMs = savedAtEpochMs
    )
  }

  private object PlaintextByteWiper {
    fun wipe(bytes: ByteArray) {
      bytes.fill(0)
    }
  }

  companion object {
    const val AES_GCM_TRANSFORMATION = "AES/GCM/NoPadding"
    const val AES_KEY_SIZE_BITS = 256
    const val GCM_IV_LENGTH_BYTES = 12
    const val GCM_TAG_LENGTH_BITS = 128
    const val GCM_TAG_LENGTH_BYTES = GCM_TAG_LENGTH_BITS / 8

    const val STORAGE_KEY_ENCRYPTED_SESSION = "enc_auth_session_v1"
    private const val ENVELOPE_VERSION = "v1"
    private const val ENVELOPE_DELIMITER = ":"
    private const val PAYLOAD_SCHEMA_VERSION = 1

    private val ENVELOPE_AAD_BYTES =
      "nityaayu_auth_session_envelope_v1".toByteArray(Charsets.UTF_8)
  }
}
