package com.elivo.autofill

import android.app.assist.AssistStructure
import android.os.Build
import android.os.SystemClock
import android.text.InputType
import android.util.Log
import android.view.View
import android.view.autofill.AutofillId
import java.net.URI
import java.util.LinkedHashMap
import java.util.Locale

data class MatchedFormField(
  val autofillId: AutofillId,
  val canonicalField: String,
  val isSensitive: Boolean,
)

/**
 * Inspects Android AssistStructure nodes and maps editable form fields to
 * Elivo's canonical profile field keys.
 *
 * Strictly skips passwords, OTPs, login PINs, and payment card fields.
 */
object AutofillFieldMatcher {
  private const val LOG_TAG = "ElivoAutofill"
  private const val GOOGLE_FORMS_DOMAIN = "docs.google.com"
  private const val GOOGLE_FORMS_FORM_NAME = "mG61Hd"
  private val GOOGLE_FORMS_PATH_REGEX = Regex(
    """^/forms/(?:u/\d+/)?d/(?:e/)?[A-Za-z0-9_-]+(?:/(?:viewform|formResponse))?/?$""",
  )
  private const val HINT_CACHE_TTL_MS = 5L * 60L * 1000L
  private const val MAX_HINT_CACHE_ENTRIES = 64
  private const val MAX_LOGGED_NODES = 120
  private const val MAX_NON_EDITABLE_TEXT_SAMPLES = 30
  private const val NEARBY_SIBLING_WINDOW = 2
  private val GENERIC_GOOGLE_FORMS_LABELS = setOf(
    "your answer",
    "short answer text",
    "long answer text",
    "your answer text",
    "answer",
    "enter your answer",
    "type your answer",
    "untitled question",
    "question",
    "other",
  )
  private val EDITABLE_HTML_TAGS = setOf("input", "textarea", "select")
  private val SAFE_HTML_ATTRS = setOf(
    "type", "name", "id", "placeholder", "autocomplete", "aria-label",
    "aria-labelledby", "aria-describedby", "title", "role", "inputmode",
  )
  // Diagnostic-only list of Chromium Android Autofill HtmlInfo keys (never fed into collectSignals).
  private val CHROME_METADATA_HTML_ATTRS = listOf(
    "label",
    "ua-autofill-hints",
    "computed-autofill-hints",
    "crowdsourcing-autofill-hints",
    "crowdsourcing-predictions-autofill-hints",
    "visibility",
    "maxlength",
  )

  private val EXCLUDED_INPUT_KEYWORDS = listOf(
    "password", "passwd", "passcode", "otp", "verification code",
    "cvv", "cvc", "ccv", "card number", "credit card", "debit card",
    "expiry", "expiration", "upi pin", "mpin", "atm pin", "security code",
  )

  private val POSTAL_HINT_REGEX = Regex("""\b(pin\s*code|pincode|postal\s*code|postal|zip\s*code|zip)\b""")
  private val LOGIN_PIN_REGEX = Regex("""\b(login\s*pin|enter\s*pin|app\s*pin|secret\s*pin|pin)\b""")
  private val VOICEMAIL_REGEX = Regex("""voice[\s_-]*mail""")
  private val PHONE_EXCLUDE_REGEX = Regex("""(?:\b(?:fax|emergency)\b|(?:work|office)[\s_-]*(?:phone|phon|tel|mob|cell|num|no))""")
  private val ADDRESS_EXCLUDE_REGEX = Regex("""(?:addr(?:ess)?[\s_-]*(?:line[\s_-]*)?2\b|\b(?:ip|mac)[\s_-]*addr(?:ess)?\b)""")

  private val W3C_IGNORED_PREFIXES = setOf("shipping", "billing", "home")
  private val W3C_UNMAPPED_TOKENS = setOf(
    "given-name", "additional-name", "family-name", "address-line2", "address-line3",
    "username", "url", "organization", "current-password", "new-password", "one-time-code",
  )

  private val CHROME_SEMANTIC_HINT_ALLOWLIST = mapOf(
    "NAME_FULL" to "full_name",
    "EMAIL_ADDRESS" to "email",
    "PHONE_HOME_CITY_AND_NUMBER" to "phone",
    "PHONE_HOME_WHOLE_NUMBER" to "phone",
    "ADDRESS_HOME_STREET_ADDRESS" to "address_line",
    "ADDRESS_HOME_LINE1" to "address_line",
    "ADDRESS_HOME_CITY" to "city",
    "ADDRESS_HOME_STATE" to "state",
    "ADDRESS_HOME_ZIP" to "postal_code",
    "ADDRESS_HOME_COUNTRY" to "country",
  )

  private val FIELD_RULES: List<Pair<String, Regex>> = listOf(
    // Sensitive identity documents (matched first so specific ID labels never degrade to generic text)
    "aadhaar_number" to Regex("""\b(aadhaar|aadhar|uidai|uid\s*no|uid\s*number)\b"""),
    "pan_number" to Regex("""\b(pan\s*card|pan\s*no|pan\s*number|permanent\s*account\s*number|pan)\b"""),
    "passport_number" to Regex("""\b(passport\s*no|passport\s*number|passport)\b"""),
    "driving_licence_number" to Regex("""\b(driving\s*licen[cs]e|driver'?s?\s*licen[cs]e|dl\s*no|dl\s*number)\b"""),
    "voter_id_number" to Regex("""\b(voter\s*id|epic\s*no|epic\s*number|elector'?s?\s*photo)\b"""),
    "residence_permit_number" to Regex("""\b(residence\s*permit|resident\s*permit|visa\s*number)\b"""),

    // Core contact & personal (specific compound labels before generic "name")
    "email" to Regex("""(?:e[\s_-]?mail)(?:[\s_-]*(?:adr|addr|address))?(?![a-z])"""),
    "phone" to Regex("""(?:\d|home|cell|mob(?:ile)?|tel(?:ephone)?)[\s_-]*(?:phone|phon|mobile|cell|telephone)\b|\b(?:phone|mobile|cell|telephone|tel|contact[\s_-]*(?:no|number))\b"""),
    "date_of_birth" to Regex("""\b(date\s*of\s*birth|dob|birth\s*date|birthday|born)\b"""),
    "place_of_birth" to Regex("""(?:place[\s_-]*of[\s_-]*birth|birth[\s_-]*(?:place|pl))\b"""),
    "gender" to Regex("""\b(gender|sex)\b"""),
    "blood_group" to Regex("""\b(blood\s*group|blood\s*type)\b"""),
    "nationality" to Regex("""\b(nationality|citizenship)\b"""),

    // Education (before generic "name" so "school name" / "college name" map to institution)
    "graduation_date" to Regex("""\b(graduation\s*date|passing\s*date|year\s*of\s*passing|completion\s*date)\b"""),
    "institution" to Regex("""\b(college|university|institution|school\s*name|school)\b"""),
    "degree" to Regex("""\b(degree|qualification|course|education|program)\b"""),

    // Postal / address
    "postal_code" to POSTAL_HINT_REGEX,
    "city" to Regex("""\b(city|town|village|vtc)\b"""),
    "state" to Regex("""(?:^|[\s_-]|\d|adr|addr|res|home|mail(?:ing)?|bill(?:ing)?|ship(?:ping)?)state(?:$|[\s_-]|\d)|\b(?:province|region)\b"""),
    "country" to Regex("""\b(country|nation)\b"""),
    "address_line" to Regex("""(?:street[\s_-]*addr(?:ess)?|residential[\s_-]*addr(?:ess)?|permanent[\s_-]*addr(?:ess)?|mailing[\s_-]*addr(?:ess)?|addr(?:ess)?[\s_-]*(?:line[\s_-]*)?1|\baddress(?:[\s_-]*line)?\b)"""),

    // Full name (generic fallback after compound labels; never splits first/last names)
    "full_name" to Regex("""(?:full[\s_-]*name|applicant[\s_-]*name|candidate[\s_-]*name|your[\s_-]*name|person[\s_-]*name|\bname\b)"""),
  )

  private class TraversalStats {
    var totalNodes: Int = 0
    var nodesWithAutofillId: Int = 0
    var loggedNodes: Int = 0
    var inputIndex: Int = 0
    var maxDepth: Int = 0
    var nonEditableTextCount: Int = 0
    var nonEditableTextSamplesLogged: Int = 0
    var extrasNodeCount: Int = 0
    var optionsNodeCount: Int = 0
    var webDomainNodeCount: Int = 0
    var focusedInputDumped: Boolean = false
    val htmlTagCounts = linkedMapOf<String, Int>()
    val allHtmlAttrKeys = linkedSetOf<String>()
    val allExtrasKeys = linkedSetOf<String>()
  }

  private fun sanitizeMeta(raw: CharSequence?): String? {
    val text = raw?.toString()?.replace(Regex("\\s+"), " ")?.trim()
    if (text.isNullOrEmpty()) return null
    return text.take(80)
  }

  private fun formatSafeHtmlAttrs(node: AssistStructure.ViewNode): String {
    val attrs = node.htmlInfo?.attributes ?: return "[]"
    val parts = attrs.mapNotNull { attr ->
      val key = attr.first?.lowercase() ?: return@mapNotNull null
      if (key !in SAFE_HTML_ATTRS) return@mapNotNull null
      val value = sanitizeMeta(attr.second) ?: ""
      "$key=$value"
    }
    return "[${parts.joinToString(", ")}]"
  }

  private fun formatChromeHtmlMeta(node: AssistStructure.ViewNode): String {
    val attrs = node.htmlInfo?.attributes ?: return "htmlInfo=null"
    val byKey = linkedMapOf<String, MutableList<String>>()
    for (attr in attrs) {
      val key = attr.first?.lowercase() ?: continue
      if (key == "autocomplete" || key in CHROME_METADATA_HTML_ATTRS) {
        val value = sanitizeMeta(attr.second) ?: ""
        byKey.getOrPut(key) { mutableListOf() }.add(value)
      }
    }
    val orderedKeys = listOf("autocomplete") + CHROME_METADATA_HTML_ATTRS
    val parts = orderedKeys.map { key ->
      val values = byKey[key]
      if (values == null) {
        "$key=<absent>"
      } else {
        "$key='${values.joinToString("|")}'"
      }
    }
    val hints = node.autofillHints?.joinToString(",") { sanitizeMeta(it) ?: "" } ?: ""
    return "autofillHints=[$hints] ${parts.joinToString(" ")}"
  }

  private fun logChromeHtmlMeta(marker: String, node: AssistStructure.ViewNode) {
    Log.i(LOG_TAG, "ChromeMeta[$marker] ${formatChromeHtmlMeta(node)}")
  }

  private fun isNonEditableNode(node: AssistStructure.ViewNode): Boolean {
    if (node.autofillType != View.AUTOFILL_TYPE_NONE) return false
    val tag = node.htmlInfo?.tag?.lowercase()
    if (tag != null && tag in EDITABLE_HTML_TAGS) return false
    val cls = node.className?.lowercase() ?: ""
    if (cls.contains("edittext")) return false
    return true
  }

  private fun getHtmlId(node: AssistStructure.ViewNode): String? {
    val attrs = node.htmlInfo?.attributes ?: return null
    val raw = attrs.firstOrNull { it.first?.equals("id", ignoreCase = true) == true }?.second
    return sanitizeMeta(raw)
  }

  private fun isRelevantForLogging(node: AssistStructure.ViewNode, hasStaticText: Boolean): Boolean {
    val hasHints = !node.autofillHints.isNullOrEmpty()
    val hasHtml = node.htmlInfo != null
    val hasTextType = node.autofillType != View.AUTOFILL_TYPE_NONE
    val hasInputType = node.inputType != 0
    val hasLabelMeta = node.hint != null || node.idEntry != null || node.contentDescription != null
    val isFocused = node.isFocused
    return isFocused || hasStaticText || hasHints || hasHtml || hasTextType || hasInputType || hasLabelMeta
  }

  private fun logNodeDiagnostics(
    node: AssistStructure.ViewNode,
    stats: TraversalStats,
    nonEditable: Boolean,
    staticText: String?,
    outcome: String? = null,
    autocompleteOff: Boolean = false,
  ) {
    if (stats.loggedNodes >= MAX_LOGGED_NODES) return
    stats.loggedNodes++
    val hints = node.autofillHints?.joinToString(",") { sanitizeMeta(it) ?: "" } ?: ""
    val htmlTag = sanitizeMeta(node.htmlInfo?.tag) ?: ""
    val htmlId = getHtmlId(node) ?: ""
    val htmlAttrs = formatSafeHtmlAttrs(node)
    val hint = sanitizeMeta(node.hint) ?: ""
    val idEntry = sanitizeMeta(node.idEntry) ?: ""
    val contentDesc = sanitizeMeta(node.contentDescription) ?: ""
    val cls = sanitizeMeta(node.className) ?: ""
    val inputTypeHex = "0x${node.inputType.toString(16)}"
    val optOutPart = if (autocompleteOff) " autocompleteOff=true" else ""
    val outcomePart = if (outcome != null) " outcome=$outcome" else ""
    val staticPart = if (nonEditable) {
      " htmlId='$htmlId' hasStaticText=${staticText != null} staticText='${staticText ?: ""}'"
    } else {
      " htmlId='$htmlId' hasStaticText=skipped_editable"
    }
    Log.i(
      LOG_TAG,
      "Node: class=$cls focused=${node.isFocused} autofillType=${node.autofillType} " +
        "hasAutofillId=${node.autofillId != null} inputType=${node.inputType}($inputTypeHex) " +
        "autofillHints=[$hints] htmlTag=$htmlTag htmlAttrs=$htmlAttrs " +
        "hint='$hint' idEntry='$idEntry' contentDesc='$contentDesc'$staticPart$optOutPart$outcomePart",
    )
  }

  private fun getHtmlAttrKeys(node: AssistStructure.ViewNode): List<String> {
    val attrs = node.htmlInfo?.attributes ?: return emptyList()
    return attrs.mapNotNull { attr ->
      attr.first?.lowercase()?.takeIf { it.isNotBlank() }
    }.distinct()
  }

  private fun getExtrasKeys(node: AssistStructure.ViewNode): List<String> {
    val extras = node.extras ?: return emptyList()
    return extras.keySet().map { it.take(60) }.sorted()
  }

  private fun logDeepNodeSnapshot(
    label: String,
    node: AssistStructure.ViewNode,
    depth: Int,
  ) {
    val nonEditable = isNonEditableNode(node)
    val cls = sanitizeMeta(node.className) ?: ""
    val htmlTag = sanitizeMeta(node.htmlInfo?.tag) ?: ""
    val htmlAttrs = formatSafeHtmlAttrs(node)
    val attrKeys = getHtmlAttrKeys(node).joinToString(",")
    val extrasKeys = getExtrasKeys(node).joinToString(",")
    val hints = node.autofillHints?.joinToString(",") { sanitizeMeta(it) ?: "" } ?: ""
    val hint = sanitizeMeta(node.hint) ?: ""
    val hintIdEntry = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      sanitizeMeta(node.hintIdEntry) ?: ""
    } else {
      ""
    }
    val idEntry = sanitizeMeta(node.idEntry) ?: ""
    val idPackage = sanitizeMeta(node.idPackage) ?: ""
    val idType = sanitizeMeta(node.idType) ?: ""
    val desc = sanitizeMeta(node.contentDescription) ?: ""
    val webDomain = sanitizeMeta(node.webDomain) ?: ""
    val webScheme = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      sanitizeMeta(node.webScheme) ?: ""
    } else {
      ""
    }
    val optionsCount = node.autofillOptions?.size ?: 0
    val staticPart = if (nonEditable) {
      val txt = sanitizeMeta(node.text)
      "hasStaticText=${txt != null} staticText='${txt ?: ""}'"
    } else {
      "hasStaticText=skipped_editable"
    }
    Log.i(
      LOG_TAG,
      "Deep[$label] depth=$depth class=$cls focused=${node.isFocused} " +
        "autofillType=${node.autofillType} hasAutofillId=${node.autofillId != null} " +
        "inputType=${node.inputType}(0x${node.inputType.toString(16)}) autofillHints=[$hints] " +
        "htmlTag=$htmlTag allHtmlAttrKeys=[$attrKeys] htmlAttrs=$htmlAttrs " +
        "hint='$hint' hintIdEntry='$hintIdEntry' idEntry='$idEntry' idPkg='$idPackage' idType='$idType' " +
        "contentDesc='$desc' webDomain='$webDomain' webScheme='$webScheme' " +
        "childCount=${node.childCount} extrasKeys=[$extrasKeys] optionsCount=$optionsCount " +
        "visibility=${node.visibility} enabled=${node.isEnabled} focusable=${node.isFocusable} " +
        "clickable=${node.isClickable} assistBlocked=${node.isAssistBlocked} $staticPart",
    )
  }

  private fun logAncestorChain(
    marker: String,
    ancestors: List<AssistStructure.ViewNode>,
    focusedNode: AssistStructure.ViewNode,
  ) {
    for ((depth, ancestor) in ancestors.withIndex()) {
      logDeepNodeSnapshot("$marker:ancestor#$depth", ancestor, depth)
    }
    logDeepNodeSnapshot("$marker:target", focusedNode, ancestors.size)
  }

  private data class HintCacheKey(
    val webDomain: String,
    val activityComponent: String,
    val formName: String,
    val formId: String,
    val formChildCount: Int,
    val formAutofillId: AutofillId,
    val autofillId: AutofillId,
  )

  private data class HintCacheEntry(
    val canonicalField: String,
    val cachedAtMs: Long,
  )

  private sealed class MatchResult {
    data class Matched(val canonicalField: String, val source: String) : MatchResult()
    data class Blocked(val reason: String) : MatchResult()
    object NoMatch : MatchResult()
  }

  private val hintCacheLock = Any()
  private val googleFormsHintCache = object : LinkedHashMap<HintCacheKey, HintCacheEntry>(
    MAX_HINT_CACHE_ENTRIES,
    0.75f,
    true,
  ) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<HintCacheKey, HintCacheEntry>?): Boolean {
      return size > MAX_HINT_CACHE_ENTRIES
    }
  }

  fun clearHintCache(reason: String = "manual") {
    val cleared: Int
    synchronized(hintCacheLock) {
      cleared = googleFormsHintCache.size
      googleFormsHintCache.clear()
    }
    if (cleared > 0) {
      Log.i(LOG_TAG, "HintCache: CLEAR clearedEntries=$cleared reason=$reason")
    }
  }

  internal enum class GoogleFormsUrlCheck {
    GOOGLE_FORMS,
    NON_FORMS_OR_OTHER_HOST,
    UNKNOWN,
  }

  internal fun isExactGoogleFormsDomain(webDomain: String?): Boolean {
    return webDomain?.trim()?.equals(GOOGLE_FORMS_DOMAIN, ignoreCase = true) == true
  }

  private fun isGoogleFormsFormContext(
    effectiveWebDomain: String?,
    ancestors: List<AssistStructure.ViewNode>,
  ): Boolean {
    if (!isExactGoogleFormsDomain(effectiveWebDomain)) return false
    val formNode = ancestors.asReversed().firstOrNull {
      it.htmlInfo?.tag?.equals("form", ignoreCase = true) == true
    } ?: return false
    val formName = getHtmlAttrValue(formNode, "name")?.trim().orEmpty()
    return formName == GOOGLE_FORMS_FORM_NAME
  }

  /**
   * Classifies Chrome's address bar text strictly without storing or logging
   * the URL/path. Only exact host docs.google.com with a verified Google Forms
   * path (/forms/d/... or /forms/u/<n>/d/...) returns GOOGLE_FORMS.
   *
   * Bare docs.google.com, Docs (/document/...), Sheets (/spreadsheets/...),
   * Slides (/presentation/...), Drawings (/drawings/...), Forms editor/home,
   * traversal tricks, userinfo spoofing, and other hosts return
   * NON_FORMS_OR_OTHER_HOST.
   */
  internal fun classifyChromeUrlBar(rawUrlText: String?): GoogleFormsUrlCheck {
    val trimmed = rawUrlText?.trim() ?: return GoogleFormsUrlCheck.UNKNOWN
    if (trimmed.isEmpty()) return GoogleFormsUrlCheck.UNKNOWN
    if (trimmed.any { it.isWhitespace() || it == '@' || it == '\\' }) {
      return GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
    }
    val candidate = when {
      trimmed.startsWith("https://", ignoreCase = true) ||
        trimmed.startsWith("http://", ignoreCase = true) -> trimmed
      trimmed.contains("://") -> return GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
      else -> "https://$trimmed"
    }
    return try {
      val uri = URI(candidate)
      if (uri.userInfo != null) return GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
      val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
      if (scheme != "http" && scheme != "https") return GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
      if (scheme == "https" && uri.port != -1 && uri.port != 443) return GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
      if (scheme == "http" && uri.port != -1 && uri.port != 80) return GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
      val host = uri.host?.trim()?.lowercase(Locale.ROOT) ?: return GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
      if (host != GOOGLE_FORMS_DOMAIN) return GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
      val rawPath = uri.rawPath.orEmpty()
      val lowerPath = rawPath.lowercase(Locale.ROOT)
      if (lowerPath.contains("..") || lowerPath.contains("%2e") || lowerPath.contains("%2f")) {
        return GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
      }
      if (GOOGLE_FORMS_PATH_REGEX.matches(rawPath)) {
        GoogleFormsUrlCheck.GOOGLE_FORMS
      } else {
        GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
      }
    } catch (_: Exception) {
      GoogleFormsUrlCheck.NON_FORMS_OR_OTHER_HOST
    }
  }

  private fun resolveEffectiveWebDomain(
    node: AssistStructure.ViewNode,
    ancestors: List<AssistStructure.ViewNode>,
  ): String? {
    node.webDomain?.trim()?.takeIf { it.isNotEmpty() }?.let { return it.lowercase(Locale.ROOT) }
    for (ancestor in ancestors.asReversed()) {
      ancestor.webDomain?.trim()?.takeIf { it.isNotEmpty() }?.let { return it.lowercase(Locale.ROOT) }
    }
    return null
  }

  private fun buildGoogleFormsCacheKey(
    effectiveWebDomain: String?,
    activityComponent: String,
    ancestors: List<AssistStructure.ViewNode>,
    autofillId: AutofillId,
  ): HintCacheKey? {
    if (!isGoogleFormsFormContext(effectiveWebDomain, ancestors)) return null
    if (activityComponent.isBlank()) return null
    val formNode = ancestors.asReversed().firstOrNull {
      it.htmlInfo?.tag?.equals("form", ignoreCase = true) == true
    } ?: return null
    val formAutofillId = formNode.autofillId ?: return null
    if (formNode.childCount <= 0) return null
    val formName = sanitizeMeta(getHtmlAttrValue(formNode, "name"))?.lowercase(Locale.ROOT).orEmpty()
    val formId = sanitizeMeta(getHtmlAttrValue(formNode, "id"))?.lowercase(Locale.ROOT).orEmpty()
    if (formName.isEmpty() && formId.isEmpty()) return null
    return HintCacheKey(
      webDomain = GOOGLE_FORMS_DOMAIN,
      activityComponent = activityComponent,
      formName = formName,
      formId = formId,
      formChildCount = formNode.childCount,
      formAutofillId = formAutofillId,
      autofillId = autofillId,
    )
  }

  private fun safeIdToken(id: AutofillId): String {
    return id.toString().replace(Regex("\\s+"), "_").take(60)
  }

  private fun pruneExpiredCacheEntriesLocked(nowMs: Long) {
    val iterator = googleFormsHintCache.entries.iterator()
    while (iterator.hasNext()) {
      val entry = iterator.next()
      if (nowMs - entry.value.cachedAtMs >= HINT_CACHE_TTL_MS) {
        iterator.remove()
      }
    }
  }

  private fun cacheGoogleFormsHint(
    inputLabel: String,
    key: HintCacheKey,
    canonicalField: String,
    nowMs: Long,
  ) {
    val sizeAfter: Int
    synchronized(hintCacheLock) {
      pruneExpiredCacheEntriesLocked(nowMs)
      googleFormsHintCache[key] = HintCacheEntry(canonicalField = canonicalField, cachedAtMs = nowMs)
      sizeAfter = googleFormsHintCache.size
    }
    Log.i(
      LOG_TAG,
      "HintCache[$inputLabel]: STORE canonical=$canonicalField cacheSize=$sizeAfter " +
        "formName='${key.formName}' childCount=${key.formChildCount} " +
        "formId='${safeIdToken(key.formAutofillId)}' inputId='${safeIdToken(key.autofillId)}'",
    )
  }

  private fun evictGoogleFormsHint(
    inputLabel: String,
    key: HintCacheKey?,
    reason: String,
  ) {
    if (key == null) return
    val removed: Boolean
    synchronized(hintCacheLock) {
      removed = googleFormsHintCache.remove(key) != null
    }
    Log.i(
      LOG_TAG,
      "HintCache[$inputLabel]: REJECT reason=$reason evicted=$removed " +
        "formName='${key.formName}' childCount=${key.formChildCount} " +
        "formId='${safeIdToken(key.formAutofillId)}' inputId='${safeIdToken(key.autofillId)}'",
    )
  }

  private fun lookupGoogleFormsHint(
    inputLabel: String,
    key: HintCacheKey,
    skipEmail: Boolean,
    skipPhone: Boolean,
    skipAddress: Boolean,
    nowMs: Long,
  ): String? {
    var expiredAgeMs: Long? = null
    var formIdStableMatch = false
    var priorEntriesForForm = 0
    val hitEntry: HintCacheEntry?

    synchronized(hintCacheLock) {
      val raw = googleFormsHintCache[key]
      if (raw != null && nowMs - raw.cachedAtMs >= HINT_CACHE_TTL_MS) {
        expiredAgeMs = nowMs - raw.cachedAtMs
        googleFormsHintCache.remove(key)
      }
      pruneExpiredCacheEntriesLocked(nowMs)
      hitEntry = googleFormsHintCache[key]
      if (hitEntry == null) {
        for (existingKey in googleFormsHintCache.keys) {
          if (
            existingKey.webDomain == key.webDomain &&
            existingKey.activityComponent == key.activityComponent &&
            existingKey.formName == key.formName &&
            existingKey.formId == key.formId &&
            existingKey.formChildCount == key.formChildCount
          ) {
            priorEntriesForForm++
            if (existingKey.formAutofillId == key.formAutofillId) {
              formIdStableMatch = true
            }
          }
        }
      }
    }

    if (expiredAgeMs != null) {
      Log.i(
        LOG_TAG,
        "HintCache[$inputLabel]: EXPIRED ageMs=$expiredAgeMs formName='${key.formName}' " +
          "childCount=${key.formChildCount} formId='${safeIdToken(key.formAutofillId)}' " +
          "inputId='${safeIdToken(key.autofillId)}'",
      )
      return null
    }
    if (hitEntry == null) {
      Log.i(
        LOG_TAG,
        "HintCache[$inputLabel]: MISS reason=not_found formName='${key.formName}' " +
          "childCount=${key.formChildCount} formId='${safeIdToken(key.formAutofillId)}' " +
          "inputId='${safeIdToken(key.autofillId)}' formIdStableMatch=$formIdStableMatch " +
          "priorEntriesForForm=$priorEntriesForForm",
      )
      return null
    }

    val canonical = hitEntry.canonicalField
    val ageMs = nowMs - hitEntry.cachedAtMs
    val rejectReason = when {
      canonical == "email" && skipEmail -> "skip_email"
      canonical == "phone" && skipPhone -> "skip_phone"
      canonical == "address_line" && skipAddress -> "skip_address"
      else -> null
    }
    if (rejectReason != null) {
      evictGoogleFormsHint(inputLabel, key, rejectReason)
      return null
    }

    Log.i(
      LOG_TAG,
      "HintCache[$inputLabel]: HIT canonical=$canonical ageMs=$ageMs formName='${key.formName}' " +
        "childCount=${key.formChildCount} formId='${safeIdToken(key.formAutofillId)}' " +
        "inputId='${safeIdToken(key.autofillId)}'",
    )
    return canonical
  }

  private fun normalizeGoogleFormsLabel(rawLabel: String?): String? {
    val collapsed = rawLabel?.replace(Regex("\\s+"), " ")?.trim() ?: return null
    val cleaned = collapsed.replace(Regex("""\s*\*+$"""), "").trim()
    if (cleaned.length < 2) return null
    return cleaned
  }

  private fun isGenericGoogleFormsLabel(normalizedLabel: String): Boolean {
    val stripped = normalizedLabel.lowercase(Locale.ROOT)
      .replace(Regex("""^[\p{Punct}\s]+|[\p{Punct}\s]+$"""), "")
      .trim()
    return stripped.isEmpty() || stripped in GENERIC_GOOGLE_FORMS_LABELS
  }

  private fun isExcludedText(text: String): Boolean {
    val lower = text.lowercase(Locale.ROOT)
    if (EXCLUDED_INPUT_KEYWORDS.any { lower.contains(it) }) return true
    if (LOGIN_PIN_REGEX.containsMatchIn(lower) && !POSTAL_HINT_REGEX.containsMatchIn(lower)) {
      return true
    }
    return false
  }

  private fun hasConflictingSecurityHint(node: AssistStructure.ViewNode): Boolean {
    for (rawHint in node.autofillHints.orEmpty()) {
      val token = normalizeAutocompleteToken(rawHint)
      if (
        token.startsWith("cc-") ||
        token == "current-password" ||
        token == "new-password" ||
        token == "one-time-code"
      ) {
        return true
      }
    }
    val hintAttrs = listOf(
      getHtmlAttrValue(node, "computed-autofill-hints"),
      getHtmlAttrValue(node, "ua-autofill-hints"),
    )
    for (rawAttr in hintAttrs) {
      if (rawAttr.isNullOrBlank()) continue
      val tokens = rawAttr.uppercase(Locale.ROOT).split(Regex("""[\s,;]+""")).filter { it.isNotEmpty() }
      if (
        tokens.any { token ->
          token.startsWith("PASSWORD") ||
            token.startsWith("CREDIT_CARD") ||
            token.startsWith("ONE_TIME_CODE") ||
            token.startsWith("UPI") ||
            token.startsWith("IBAN")
        }
      ) {
        return true
      }
    }
    return false
  }

  private fun matchGoogleFormsLabel(
    node: AssistStructure.ViewNode,
    signals: String,
  ): MatchResult {
    val normalized = normalizeGoogleFormsLabel(getHtmlAttrValue(node, "label")) ?: return MatchResult.NoMatch
    if (isGenericGoogleFormsLabel(normalized)) return MatchResult.NoMatch
    if (isExcludedText(normalized)) return MatchResult.Blocked("excluded_label")

    val lowerLabel = normalized.lowercase(Locale.ROOT)
    val combined = "$signals $lowerLabel"
    val skipEmail = VOICEMAIL_REGEX.containsMatchIn(combined)
    val skipPhone = PHONE_EXCLUDE_REGEX.containsMatchIn(combined)
    val skipAddress = ADDRESS_EXCLUDE_REGEX.containsMatchIn(combined)

    for ((canonical, regex) in FIELD_RULES) {
      if (canonical == "email" && skipEmail) continue
      if (canonical == "phone" && skipPhone) continue
      if (canonical == "address_line" && skipAddress) continue
      if (regex.containsMatchIn(lowerLabel)) {
        return MatchResult.Matched(canonical, "gforms_label")
      }
    }
    return MatchResult.NoMatch
  }

  fun findMatchingFields(structure: AssistStructure): List<MatchedFormField> {
    val results = mutableListOf<MatchedFormField>()
    val seen = mutableSetOf<AutofillId>()
    val stats = TraversalStats()
    val component = sanitizeMeta(structure.activityComponent?.flattenToShortString()) ?: ""
    Log.i(
      LOG_TAG,
      "AssistStructure traversal started: windowCount=${structure.windowNodeCount} " +
        "isHome=${structure.isHomeActivity} activity='$component'",
    )
    for (i in 0 until structure.windowNodeCount) {
      val window = structure.getWindowNodeAt(i)
      Log.i(
        LOG_TAG,
        "AssistStructure window[$i]: left=${window.left} top=${window.top} " +
          "width=${window.width} height=${window.height} hasRoot=${window.rootViewNode != null}",
      )
      val root = window.rootViewNode ?: continue
      traverse(
        node = root,
        out = results,
        seen = seen,
        stats = stats,
        windowIndex = i,
        ancestors = emptyList(),
        childIndex = -1,
        activityComponent = component,
      )
    }
    val tagSummary = stats.htmlTagCounts.entries.joinToString(",") { "${it.key}=${it.value}" }
    Log.i(
      LOG_TAG,
      "AssistStructure summary: totalNodes=${stats.totalNodes} " +
        "nodesWithAutofillId=${stats.nodesWithAutofillId} maxDepth=${stats.maxDepth} " +
        "matched=${results.size} loggedNodes=${stats.loggedNodes} " +
        "nonEditableTextNodes=${stats.nonEditableTextCount} " +
        "nonEditableTextSamplesLogged=${stats.nonEditableTextSamplesLogged} " +
        "extrasNodes=${stats.extrasNodeCount} optionsNodes=${stats.optionsNodeCount} " +
        "webDomainNodes=${stats.webDomainNodeCount} htmlTags={$tagSummary} " +
        "allHtmlAttrKeys=[${stats.allHtmlAttrKeys.joinToString(",")}] " +
        "allExtrasKeys=[${stats.allExtrasKeys.joinToString(",")}]",
    )
    return results
  }

  private fun logInputContext(
    marker: String,
    parent: AssistStructure.ViewNode?,
    childIndex: Int,
  ) {
    if (parent == null) {
      Log.i(LOG_TAG, "InputContext[$marker]: parent=null")
      return
    }
    val parentCls = sanitizeMeta(parent.className) ?: ""
    val parentTag = sanitizeMeta(parent.htmlInfo?.tag) ?: ""
    val parentAttrs = formatSafeHtmlAttrs(parent)
    val parentIdEntry = sanitizeMeta(parent.idEntry) ?: ""
    val parentDesc = sanitizeMeta(parent.contentDescription) ?: ""
    val parentNonEditable = isNonEditableNode(parent)
    val parentStaticPart = if (parentNonEditable) {
      val txt = sanitizeMeta(parent.text)
      " hasStaticText=${txt != null} staticText='${txt ?: ""}'"
    } else {
      " hasStaticText=skipped_editable"
    }
    Log.i(
      LOG_TAG,
      "InputContext[$marker] parent: class=$parentCls htmlTag=$parentTag htmlAttrs=$parentAttrs " +
        "idEntry='$parentIdEntry' contentDesc='$parentDesc' childCount=${parent.childCount} childIndex=$childIndex$parentStaticPart",
    )

    val start = (childIndex - NEARBY_SIBLING_WINDOW).coerceAtLeast(0)
    val end = (childIndex + NEARBY_SIBLING_WINDOW).coerceAtMost(parent.childCount - 1)
    for (idx in start..end) {
      if (idx == childIndex) continue
      val sibling = parent.getChildAt(idx) ?: continue
      val offset = idx - childIndex
      val sibCls = sanitizeMeta(sibling.className) ?: ""
      val sibTag = sanitizeMeta(sibling.htmlInfo?.tag) ?: ""
      val sibIdEntry = sanitizeMeta(sibling.idEntry) ?: ""
      val sibDesc = sanitizeMeta(sibling.contentDescription) ?: ""
      val sibNonEditable = isNonEditableNode(sibling)
      val sibStaticPart = if (sibNonEditable) {
        val txt = sanitizeMeta(sibling.text)
        " hasStaticText=${txt != null} staticText='${txt ?: ""}'"
      } else {
        " hasStaticText=skipped_editable"
      }
      Log.i(
        LOG_TAG,
        "InputContext[$marker] sibling(offset=$offset,idx=$idx): class=$sibCls htmlTag=$sibTag " +
          "idEntry='$sibIdEntry' contentDesc='$sibDesc' childCount=${sibling.childCount}$sibStaticPart",
      )
    }
  }

  private fun traverse(
    node: AssistStructure.ViewNode,
    out: MutableList<MatchedFormField>,
    seen: MutableSet<AutofillId>,
    stats: TraversalStats,
    windowIndex: Int,
    ancestors: List<AssistStructure.ViewNode>,
    childIndex: Int,
    activityComponent: String,
  ) {
    stats.totalNodes++
    val depth = ancestors.size
    if (depth > stats.maxDepth) stats.maxDepth = depth
    val parent = ancestors.lastOrNull()

    node.htmlInfo?.tag?.lowercase()?.takeIf { it.isNotBlank() }?.let { tag ->
      stats.htmlTagCounts[tag] = (stats.htmlTagCounts[tag] ?: 0) + 1
    }
    stats.allHtmlAttrKeys.addAll(getHtmlAttrKeys(node))
    val extrasKeys = getExtrasKeys(node)
    if (extrasKeys.isNotEmpty()) {
      stats.extrasNodeCount++
      stats.allExtrasKeys.addAll(extrasKeys)
    }
    if ((node.autofillOptions?.size ?: 0) > 0) stats.optionsNodeCount++
    if (!node.webDomain.isNullOrBlank()) stats.webDomainNodeCount++

    val autofillId = node.autofillId
    if (autofillId != null) {
      stats.nodesWithAutofillId++
    }
    var outcome: String? = null
    var autocompleteOff = false
    if (autofillId != null && node.autofillType == View.AUTOFILL_TYPE_TEXT && seen.add(autofillId)) {
      val effectiveWebDomain = resolveEffectiveWebDomain(node, ancestors)
      val isGoogleForms = isGoogleFormsFormContext(effectiveWebDomain, ancestors)
      val cacheKey = if (isGoogleForms) {
        buildGoogleFormsCacheKey(effectiveWebDomain, activityComponent, ancestors, autofillId)
      } else {
        null
      }
      val inputLabel = "input#${stats.inputIndex + 1}"
      val nowMs = SystemClock.elapsedRealtime()
      autocompleteOff = hasExplicitAutofillOptOut(node)

      if (isExcludedInput(node)) {
        if (isGoogleForms) evictGoogleFormsHint(inputLabel, cacheKey, "excluded_input")
        outcome = "excluded"
      } else if (autocompleteOff && !isGoogleForms) {
        outcome = "opted_out"
      } else if (hasConflictingSecurityHint(node)) {
        if (isGoogleForms) evictGoogleFormsHint(inputLabel, cacheKey, "conflicting_security_hint")
        outcome = "no_rule_match"
      } else {
        val signals = collectSignals(node)
        val skipEmail = VOICEMAIL_REGEX.containsMatchIn(signals)
        val skipPhone = PHONE_EXCLUDE_REGEX.containsMatchIn(signals)
        val skipAddress = ADDRESS_EXCLUDE_REGEX.containsMatchIn(signals)
        val primaryResult = matchNodeDetailed(node, signals, skipEmail, skipPhone, skipAddress)

        when (primaryResult) {
          is MatchResult.Matched -> {
            if (isGoogleForms && cacheKey != null && (
                primaryResult.source == "chrome_semantic" || primaryResult.source == "explicit_hint"
                )
            ) {
              cacheGoogleFormsHint(inputLabel, cacheKey, primaryResult.canonicalField, nowMs)
            }
            outcome = "matched:${primaryResult.canonicalField}"
            out.add(
              MatchedFormField(
                autofillId = autofillId,
                canonicalField = primaryResult.canonicalField,
                isSensitive = AutofillCryptoStore.isSensitiveCanonicalField(primaryResult.canonicalField),
              ),
            )
          }

          is MatchResult.Blocked -> {
            if (isGoogleForms) evictGoogleFormsHint(inputLabel, cacheKey, primaryResult.reason)
            outcome = "no_rule_match"
          }

          MatchResult.NoMatch -> {
            if (isGoogleForms) {
              val labelResult = matchGoogleFormsLabel(node, signals)
              when (labelResult) {
                is MatchResult.Matched -> {
                  outcome = "matched:${labelResult.canonicalField}"
                  out.add(
                    MatchedFormField(
                      autofillId = autofillId,
                      canonicalField = labelResult.canonicalField,
                      isSensitive = AutofillCryptoStore.isSensitiveCanonicalField(labelResult.canonicalField),
                    ),
                  )
                }

                is MatchResult.Blocked -> {
                  evictGoogleFormsHint(inputLabel, cacheKey, labelResult.reason)
                  outcome = "excluded"
                }

                MatchResult.NoMatch -> {
                  val cachedCanonical = if (cacheKey == null) {
                    Log.i(
                      LOG_TAG,
                      "HintCache[$inputLabel]: REJECT reason=insufficient_form_context " +
                        "domain='${effectiveWebDomain ?: ""}' inputId='${safeIdToken(autofillId)}'",
                    )
                    null
                  } else {
                    lookupGoogleFormsHint(inputLabel, cacheKey, skipEmail, skipPhone, skipAddress, nowMs)
                  }
                  if (cachedCanonical != null) {
                    outcome = "matched:$cachedCanonical"
                    out.add(
                      MatchedFormField(
                        autofillId = autofillId,
                        canonicalField = cachedCanonical,
                        isSensitive = AutofillCryptoStore.isSensitiveCanonicalField(cachedCanonical),
                      ),
                    )
                  } else {
                    outcome = "no_rule_match"
                  }
                }
              }
            } else {
              outcome = "no_rule_match"
            }
          }
        }
      }
    }
    val nonEditable = isNonEditableNode(node)
    val staticText = if (nonEditable) sanitizeMeta(node.text) else null
    if (nonEditable && staticText != null) {
      stats.nonEditableTextCount++
      if (stats.nonEditableTextSamplesLogged < MAX_NON_EDITABLE_TEXT_SAMPLES) {
        stats.nonEditableTextSamplesLogged++
        val htmlTag = sanitizeMeta(node.htmlInfo?.tag) ?: ""
        val htmlId = getHtmlId(node) ?: ""
        val cls = sanitizeMeta(node.className) ?: ""
        Log.i(
          LOG_TAG,
          "StaticTextSample[${stats.nonEditableTextSamplesLogged}] win=$windowIndex depth=$depth " +
            "class=$cls htmlTag=$htmlTag htmlId='$htmlId' text='$staticText'",
        )
      }
    }
    if (outcome != null || isRelevantForLogging(node, staticText != null)) {
      logNodeDiagnostics(node, stats, nonEditable, staticText, outcome, autocompleteOff)
    }
    if (outcome != null) {
      val marker = "input#${++stats.inputIndex}:$outcome"
      logChromeHtmlMeta(marker, node)
      logInputContext(marker, parent, childIndex)
      // Dump complete safe metadata + full ancestor chain for the focused input
      // (or the first evaluated input if none is marked focused).
      if (node.isFocused || (!stats.focusedInputDumped && stats.inputIndex == 1)) {
        if (node.isFocused) stats.focusedInputDumped = true
        logAncestorChain(marker, ancestors, node)
      }
    }
    val nextAncestors = ancestors + node
    for (i in 0 until node.childCount) {
      val child = node.getChildAt(i) ?: continue
      traverse(child, out, seen, stats, windowIndex, nextAncestors, i, activityComponent)
    }
  }

  private fun isExcludedInput(node: AssistStructure.ViewNode): Boolean {
    val inputType = node.inputType
    val klass = inputType and InputType.TYPE_MASK_CLASS
    val variation = inputType and InputType.TYPE_MASK_VARIATION
    if (klass == InputType.TYPE_CLASS_TEXT && (
        variation == InputType.TYPE_TEXT_VARIATION_PASSWORD
          || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
          || variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
        )
    ) {
      return true
    }
    if (klass == InputType.TYPE_CLASS_NUMBER && variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD) {
      return true
    }

    val hints = node.autofillHints.orEmpty().map { it.lowercase() }
    if (hints.any { it.contains("password") || it.contains("creditcard") || it.contains("otp") || it.contains("cvv") }) {
      return true
    }

    val signals = collectSignals(node)
    return isExcludedText(signals)
  }

  private fun normalizeAutocompleteToken(rawHint: String): String {
    val tokens = rawHint.trim().lowercase().split(Regex("""\s+""")).filter { it.isNotEmpty() }
    var index = 0
    while (index < tokens.size && (tokens[index].startsWith("section-") || tokens[index] in W3C_IGNORED_PREFIXES)) {
      index++
    }
    return if (index < tokens.size) tokens.subList(index, tokens.size).joinToString(" ") else ""
  }

  private fun hasExplicitAutofillOptOut(node: AssistStructure.ViewNode): Boolean {
    for (rawHint in node.autofillHints.orEmpty()) {
      val tokens = rawHint.trim().lowercase(Locale.ROOT).split(Regex("""\s+"""))
      if (tokens.any { it == "off" }) return true
    }
    node.htmlInfo?.attributes?.forEach { attr ->
      val key = attr.first?.lowercase(Locale.ROOT) ?: return@forEach
      if (key == "autocomplete") {
        val tokens = attr.second.orEmpty().trim().lowercase(Locale.ROOT).split(Regex("""\s+"""))
        if (tokens.any { it == "off" }) return true
      }
    }
    return false
  }

  private fun getHtmlAttrValue(node: AssistStructure.ViewNode, targetKey: String): String? {
    val attrs = node.htmlInfo?.attributes ?: return null
    return attrs.firstOrNull { it.first?.equals(targetKey, ignoreCase = true) == true }?.second
  }

  private fun resolveChromeSemanticHint(
    node: AssistStructure.ViewNode,
    skipEmail: Boolean,
    skipPhone: Boolean,
    skipAddress: Boolean,
  ): Pair<Boolean, String?> {
    val computedRaw = getHtmlAttrValue(node, "computed-autofill-hints")?.trim().orEmpty()
    val effectiveRaw = if (computedRaw.isEmpty() || computedRaw.equals("UNKNOWN_TYPE", ignoreCase = true)) {
      getHtmlAttrValue(node, "ua-autofill-hints")?.trim().orEmpty()
    } else {
      computedRaw
    }
    if (effectiveRaw.isEmpty()) return false to null

    val token = effectiveRaw.uppercase(Locale.ROOT)
    // Never map ambiguous multi-token Chrome hint strings.
    if (token.contains(',') || token.contains(' ') || token.contains(';')) return false to null

    // Block sensitive/excluded Chrome hint categories outright.
    if (
      token.startsWith("PASSWORD") ||
      token.startsWith("CREDIT_CARD") ||
      token.startsWith("ONE_TIME_CODE") ||
      token.startsWith("UPI") ||
      token.startsWith("IBAN")
    ) {
      return true to null
    }

    val canonical = CHROME_SEMANTIC_HINT_ALLOWLIST[token] ?: return false to null
    if (canonical == "email" && skipEmail) return true to null
    if (canonical == "phone" && skipPhone) return true to null
    if (canonical == "address_line" && skipAddress) return true to null
    return true to canonical
  }

  private fun matchNodeDetailed(
    node: AssistStructure.ViewNode,
    signals: String,
    skipEmail: Boolean,
    skipPhone: Boolean,
    skipAddress: Boolean,
  ): MatchResult {
    // 1. Prefer explicit Android Autofill hints and W3C autocomplete tokens.
    for (rawHint in node.autofillHints.orEmpty()) {
      val token = normalizeAutocompleteToken(rawHint)
      if (token.isEmpty()) continue
      if (token.startsWith("cc-") || token in W3C_UNMAPPED_TOKENS) {
        return MatchResult.Blocked("w3c_unmapped_or_payment")
      }
      if (token == "work tel" || token == "work tel-national") {
        return MatchResult.Blocked("work_tel_excluded")
      }
      when (token) {
        View.AUTOFILL_HINT_EMAIL_ADDRESS, "email", "emailaddress" ->
          return if (!skipEmail) MatchResult.Matched("email", "explicit_hint") else MatchResult.Blocked("skip_email")
        View.AUTOFILL_HINT_PHONE, "phone", "tel", "tel-national" ->
          return if (!skipPhone) MatchResult.Matched("phone", "explicit_hint") else MatchResult.Blocked("skip_phone")
        View.AUTOFILL_HINT_NAME, "name", "personname" ->
          return MatchResult.Matched("full_name", "explicit_hint")
        View.AUTOFILL_HINT_POSTAL_ADDRESS, "streetaddress", "postaladdress", "street-address", "address-line1" ->
          return if (!skipAddress) MatchResult.Matched("address_line", "explicit_hint") else MatchResult.Blocked("skip_address")
        View.AUTOFILL_HINT_POSTAL_CODE, "postalcode", "postal-code" ->
          return MatchResult.Matched("postal_code", "explicit_hint")
        "addresslocality", "address-level2" ->
          return MatchResult.Matched("city", "explicit_hint")
        "addressregion", "address-level1" ->
          return MatchResult.Matched("state", "explicit_hint")
        "addresscountry", "country", "country-name" ->
          return MatchResult.Matched("country", "explicit_hint")
        "birthdate", "birthdatefull", "bday" ->
          return MatchResult.Matched("date_of_birth", "explicit_hint")
        "gender", "sex" ->
          return MatchResult.Matched("gender", "explicit_hint")
      }
    }

    // 2. Use Chromium's explicit allowlisted semantic hints (computed first, ua fallback only if missing/blank/UNKNOWN_TYPE).
    val (chromeHandled, chromeCanonical) = resolveChromeSemanticHint(node, skipEmail, skipPhone, skipAddress)
    if (chromeHandled) {
      return if (chromeCanonical != null) {
        MatchResult.Matched(chromeCanonical, "chrome_semantic")
      } else {
        MatchResult.Blocked("chrome_blocked_or_excluded")
      }
    }

    // 3. Fallback to inputType variations for email / phone.
    val inputType = node.inputType
    val klass = inputType and InputType.TYPE_MASK_CLASS
    val variation = inputType and InputType.TYPE_MASK_VARIATION
    if (klass == InputType.TYPE_CLASS_TEXT && (
        variation == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
          || variation == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS
        )
    ) {
      return if (!skipEmail) MatchResult.Matched("email", "input_type") else MatchResult.Blocked("skip_email")
    }
    if (klass == InputType.TYPE_CLASS_PHONE && !skipPhone) {
      return MatchResult.Matched("phone", "input_type")
    }

    // 4. Match normalized label / hint / idEntry / HTML metadata against rules.
    if (signals.isBlank()) return MatchResult.NoMatch
    for ((canonical, regex) in FIELD_RULES) {
      if (canonical == "email" && skipEmail) continue
      if (canonical == "phone" && skipPhone) continue
      if (canonical == "address_line" && skipAddress) continue
      if (regex.containsMatchIn(signals)) return MatchResult.Matched(canonical, "field_rules")
    }
    return MatchResult.NoMatch
  }

  private fun collectSignals(node: AssistStructure.ViewNode): String {
    val parts = mutableListOf<String>()
    node.hint?.toString()?.let { parts.add(it) }
    node.idEntry?.let { parts.add(it.replace('_', ' ').replace('-', ' ')) }
    node.contentDescription?.toString()?.let { parts.add(it) }
    node.autofillHints?.forEach { parts.add(it) }
    node.htmlInfo?.attributes?.forEach { attr ->
      val key = attr.first?.lowercase() ?: return@forEach
      if (key in setOf("name", "id", "placeholder", "autocomplete", "aria-label", "title")) {
        attr.second?.let { parts.add(it.replace('_', ' ').replace('-', ' ')) }
      }
    }
    return parts.joinToString(" ").lowercase()
  }
}
