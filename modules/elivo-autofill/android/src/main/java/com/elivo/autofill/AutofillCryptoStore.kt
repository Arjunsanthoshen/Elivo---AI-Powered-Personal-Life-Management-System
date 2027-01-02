package com.elivo.autofill

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class AutofillFieldRecord(
  val key: String,
  val canonicalField: String,
  val category: String,
  val label: String,
  val value: String,
  val sensitive: Boolean,
  val requiresDeviceAuth: Boolean,
)

data class AutofillSnapshot(
  val version: Int,
  val userId: String,
  val updatedAtMs: Long,
  val expiresAtMs: Long,
  val fields: List<AutofillFieldRecord>,
)

data class AutofillMetadata(
  val version: Int,
  val userId: String,
  val updatedAtMs: Long,
  val expiresAtMs: Long,
  val ordinaryCount: Int,
  val sensitiveCount: Int,
  val sensitiveKeys: List<String>,
  val sensitiveCanonicalFields: List<String>,
)

/**
 * Stores explicitly approved Elivo autofill snapshots encrypted with AES-256-GCM
 * keys kept in the Android Keystore. Ciphertext lives in noBackupFilesDir so
 * Android Auto Backup / device transfers never copy it.
 *
 * Ordinary and sensitive fields use separate keys and separate files so
 * ElivoAutofillService never decrypts sensitive identifiers in onFillRequest().
 */
object AutofillCryptoStore {
  const val SCHEMA_VERSION = 1
  const val SNAPSHOT_TTL_MS = 30L * 24L * 60L * 60L * 1000L // 30 days

  private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
  private const val ORDINARY_KEY_ALIAS = "elivo_autofill_ordinary_v1"
  private const val SENSITIVE_KEY_ALIAS = "elivo_autofill_sensitive_v1"
  private const val ORDINARY_FILE_NAME = "elivo_autofill_ordinary.enc"
  private const val SENSITIVE_FILE_NAME = "elivo_autofill_sensitive.enc"
  private const val METADATA_FILE_NAME = "elivo_autofill_meta.json"
  private const val GCM_IV_LENGTH = 12
  private const val GCM_TAG_BITS = 128
  private const val TRANSFORMATION = "AES/GCM/NoPadding"

  val SENSITIVE_FIELDS: Set<String> = setOf(
    "aadhaar_number",
    "pan_number",
    "passport_number",
    "driving_licence_number",
    "voter_id_number",
    "residence_permit_number",
  )

  private val FORBIDDEN_PATTERN = Regex(
    "(password|passwd|passcode|secret|otp|cvv|cvc|ccv|card_?number|credit_?card|debit_?card|upi_?pin|mpin|atm_?pin|access_?token|refresh_?token)",
    RegexOption.IGNORE_CASE,
  )

  fun isSensitiveCanonicalField(canonicalField: String): Boolean =
    SENSITIVE_FIELDS.contains(canonicalField.lowercase())

  fun isForbiddenField(canonicalField: String, label: String): Boolean =
    FORBIDDEN_PATTERN.containsMatchIn(canonicalField) || FORBIDDEN_PATTERN.containsMatchIn(label)

  private fun storageFile(context: Context, name: String): File =
    File(context.noBackupFilesDir, name)

  private fun getOrCreateKey(alias: String): SecretKey {
    val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
    val existing = keyStore.getKey(alias, null) as? SecretKey
    if (existing != null) return existing

    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
    val spec = KeyGenParameterSpec.Builder(
      alias,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
    )
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .setRandomizedEncryptionRequired(true)
      .build()
    generator.init(spec)
    return generator.generateKey()
  }

  private fun deleteKey(alias: String) {
    runCatching {
      val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
      if (keyStore.containsAlias(alias)) keyStore.deleteEntry(alias)
    }
  }

  private fun encryptToFile(file: File, alias: String, plaintext: ByteArray) {
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey(alias))
    val iv = cipher.iv
    val ciphertext = cipher.doFinal(plaintext)
    val tmp = File(file.parentFile, "${file.name}.tmp")
    tmp.outputStream().use { out ->
      out.write(iv.size)
      out.write(iv)
      out.write(ciphertext)
      out.flush()
    }
    if (!tmp.renameTo(file)) {
      file.writeBytes(tmp.readBytes())
      tmp.delete()
    }
  }

  private fun decryptFromFile(file: File, alias: String): ByteArray? {
    if (!file.exists()) return null
    return try {
      val blob = file.readBytes()
      if (blob.size <= 1 + GCM_IV_LENGTH) {
        file.delete()
        return null
      }
      val ivLen = blob[0].toInt() and 0xff
      if (ivLen != GCM_IV_LENGTH || blob.size <= 1 + ivLen) {
        file.delete()
        return null
      }
      val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
      val key = keyStore.getKey(alias, null) as? SecretKey ?: return null
      val iv = blob.copyOfRange(1, 1 + ivLen)
      val ciphertext = blob.copyOfRange(1 + ivLen, blob.size)
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
      cipher.doFinal(ciphertext)
    } catch (_: Exception) {
      // Fail closed on corruption, key invalidation, or tampering.
      runCatching { file.delete() }
      null
    }
  }

  @Synchronized
  fun saveSnapshot(context: Context, payloadJson: String): AutofillMetadata {
    val root = JSONObject(payloadJson)
    val version = root.optInt("version", -1)
    require(version == SCHEMA_VERSION) { "Unsupported autofill snapshot version." }

    val userId = root.optString("userId", "").trim()
    require(userId.isNotEmpty()) { "Missing userId for autofill snapshot." }

    val rawFields = root.optJSONArray("fields") ?: JSONArray()
    val ordinary = mutableListOf<AutofillFieldRecord>()
    val sensitive = mutableListOf<AutofillFieldRecord>()

    for (i in 0 until rawFields.length()) {
      val obj = rawFields.optJSONObject(i) ?: continue
      val key = obj.optString("key", "").trim()
      val canonical = obj.optString("canonicalField", "").trim().lowercase()
      val category = obj.optString("category", "").trim().lowercase()
      val label = obj.optString("label", "").trim()
      val value = obj.optString("value", "").trim()
      if (key.isEmpty() || canonical.isEmpty() || value.isEmpty()) continue
      if (category == "history" || key.startsWith("history.")) continue
      if (isForbiddenField(canonical, label)) continue

      val isSensitive = isSensitiveCanonicalField(canonical) || obj.optBoolean("sensitive", false)
      val record = AutofillFieldRecord(
        key = key,
        canonicalField = canonical,
        category = category,
        label = label.ifEmpty { canonical },
        value = value,
        sensitive = isSensitive,
        requiresDeviceAuth = isSensitive,
      )
      if (isSensitive) {
        sensitive.add(record)
      } else {
        ordinary.add(record)
      }
    }

    val nowMs = System.currentTimeMillis()
    val expiresAtMs = nowMs + SNAPSHOT_TTL_MS

    val ordinaryFile = storageFile(context, ORDINARY_FILE_NAME)
    if (ordinary.isEmpty()) {
      ordinaryFile.delete()
      deleteKey(ORDINARY_KEY_ALIAS)
    } else {
      encryptToFile(
        ordinaryFile,
        ORDINARY_KEY_ALIAS,
        serializeSnapshot(userId, nowMs, expiresAtMs, ordinary),
      )
    }

    val sensitiveFile = storageFile(context, SENSITIVE_FILE_NAME)
    if (sensitive.isEmpty()) {
      sensitiveFile.delete()
      deleteKey(SENSITIVE_KEY_ALIAS)
    } else {
      encryptToFile(
        sensitiveFile,
        SENSITIVE_KEY_ALIAS,
        serializeSnapshot(userId, nowMs, expiresAtMs, sensitive),
      )
    }

    val metadata = AutofillMetadata(
      version = SCHEMA_VERSION,
      userId = userId,
      updatedAtMs = nowMs,
      expiresAtMs = expiresAtMs,
      ordinaryCount = ordinary.size,
      sensitiveCount = sensitive.size,
      sensitiveKeys = sensitive.map { it.key },
      sensitiveCanonicalFields = sensitive.map { it.canonicalField }.distinct(),
    )
    writeMetadata(context, metadata)
    return metadata
  }

  private fun serializeSnapshot(
    userId: String,
    updatedAtMs: Long,
    expiresAtMs: Long,
    fields: List<AutofillFieldRecord>,
  ): ByteArray {
    val array = JSONArray()
    for (field in fields) {
      array.put(
        JSONObject()
          .put("key", field.key)
          .put("canonicalField", field.canonicalField)
          .put("category", field.category)
          .put("label", field.label)
          .put("value", field.value)
          .put("sensitive", field.sensitive)
          .put("requiresDeviceAuth", field.requiresDeviceAuth),
      )
    }
    return JSONObject()
      .put("version", SCHEMA_VERSION)
      .put("userId", userId)
      .put("updatedAtMs", updatedAtMs)
      .put("expiresAtMs", expiresAtMs)
      .put("fields", array)
      .toString()
      .toByteArray(Charsets.UTF_8)
  }

  private fun deserializeSnapshot(plaintext: ByteArray?, expectedSensitive: Boolean): AutofillSnapshot? {
    if (plaintext == null) return null
    return try {
      val root = JSONObject(String(plaintext, Charsets.UTF_8))
      if (root.optInt("version", -1) != SCHEMA_VERSION) return null
      val userId = root.optString("userId", "").trim()
      val updatedAtMs = root.optLong("updatedAtMs", 0L)
      val expiresAtMs = root.optLong("expiresAtMs", 0L)
      if (userId.isEmpty() || expiresAtMs <= System.currentTimeMillis()) return null

      val rawFields = root.optJSONArray("fields") ?: JSONArray()
      val parsed = mutableListOf<AutofillFieldRecord>()
      for (i in 0 until rawFields.length()) {
        val obj = rawFields.optJSONObject(i) ?: continue
        val key = obj.optString("key", "").trim()
        val canonical = obj.optString("canonicalField", "").trim().lowercase()
        val category = obj.optString("category", "").trim().lowercase()
        val label = obj.optString("label", "").trim()
        val value = obj.optString("value", "").trim()
        if (key.isEmpty() || canonical.isEmpty() || value.isEmpty()) continue
        if (isForbiddenField(canonical, label)) continue
        val isSensitive = isSensitiveCanonicalField(canonical) || obj.optBoolean("sensitive", false)
        // Enforce separation even if a blob were somehow swapped.
        if (isSensitive != expectedSensitive) continue
        parsed.add(
          AutofillFieldRecord(
            key = key,
            canonicalField = canonical,
            category = category,
            label = label.ifEmpty { canonical },
            value = value,
            sensitive = isSensitive,
            requiresDeviceAuth = isSensitive,
          ),
        )
      }
      AutofillSnapshot(SCHEMA_VERSION, userId, updatedAtMs, expiresAtMs, parsed)
    } catch (_: Exception) {
      null
    } finally {
      plaintext.fill(0)
    }
  }

  private fun writeMetadata(context: Context, metadata: AutofillMetadata) {
    val json = JSONObject()
      .put("version", metadata.version)
      .put("userId", metadata.userId)
      .put("updatedAtMs", metadata.updatedAtMs)
      .put("expiresAtMs", metadata.expiresAtMs)
      .put("ordinaryCount", metadata.ordinaryCount)
      .put("sensitiveCount", metadata.sensitiveCount)
      .put("sensitiveKeys", JSONArray(metadata.sensitiveKeys))
      .put("sensitiveCanonicalFields", JSONArray(metadata.sensitiveCanonicalFields))
    storageFile(context, METADATA_FILE_NAME).writeText(json.toString(), Charsets.UTF_8)
  }

  @Synchronized
  fun readMetadata(context: Context): AutofillMetadata? {
    val file = storageFile(context, METADATA_FILE_NAME)
    if (!file.exists()) return null
    return try {
      val root = JSONObject(file.readText(Charsets.UTF_8))
      val version = root.optInt("version", -1)
      val expiresAtMs = root.optLong("expiresAtMs", 0L)
      val userId = root.optString("userId", "").trim()
      if (version != SCHEMA_VERSION || userId.isEmpty() || expiresAtMs <= System.currentTimeMillis()) {
        clearAll(context)
        return null
      }
      val keys = mutableListOf<String>()
      val rawKeys = root.optJSONArray("sensitiveKeys") ?: JSONArray()
      for (i in 0 until rawKeys.length()) {
        val k = rawKeys.optString(i, "").trim()
        if (k.isNotEmpty()) keys.add(k)
      }
      val canonicals = mutableListOf<String>()
      val rawCanonicals = root.optJSONArray("sensitiveCanonicalFields") ?: JSONArray()
      for (i in 0 until rawCanonicals.length()) {
        val c = rawCanonicals.optString(i, "").trim().lowercase()
        if (c.isNotEmpty()) canonicals.add(c)
      }
      AutofillMetadata(
        version = version,
        userId = userId,
        updatedAtMs = root.optLong("updatedAtMs", 0L),
        expiresAtMs = expiresAtMs,
        ordinaryCount = root.optInt("ordinaryCount", 0),
        sensitiveCount = root.optInt("sensitiveCount", 0),
        sensitiveKeys = keys,
        sensitiveCanonicalFields = canonicals,
      )
    } catch (_: Exception) {
      clearAll(context)
      null
    }
  }

  @Synchronized
  fun loadOrdinarySnapshot(context: Context): AutofillSnapshot? {
    val meta = readMetadata(context) ?: return null
    val snapshot = deserializeSnapshot(
      decryptFromFile(storageFile(context, ORDINARY_FILE_NAME), ORDINARY_KEY_ALIAS),
      expectedSensitive = false,
    )
    if (snapshot == null || snapshot.userId != meta.userId) return null
    return snapshot
  }

  /**
   * Call ONLY from ElivoAutofillAuthActivity after BiometricPrompt succeeds.
   */
  @Synchronized
  fun loadSensitiveSnapshot(context: Context): AutofillSnapshot? {
    val meta = readMetadata(context) ?: return null
    val snapshot = deserializeSnapshot(
      decryptFromFile(storageFile(context, SENSITIVE_FILE_NAME), SENSITIVE_KEY_ALIAS),
      expectedSensitive = true,
    )
    if (snapshot == null || snapshot.userId != meta.userId) return null
    return snapshot
  }

  @Synchronized
  fun clearAll(context: Context) {
    runCatching { storageFile(context, ORDINARY_FILE_NAME).delete() }
    runCatching { storageFile(context, SENSITIVE_FILE_NAME).delete() }
    runCatching { storageFile(context, METADATA_FILE_NAME).delete() }
    deleteKey(ORDINARY_KEY_ALIAS)
    deleteKey(SENSITIVE_KEY_ALIAS)
  }
}
