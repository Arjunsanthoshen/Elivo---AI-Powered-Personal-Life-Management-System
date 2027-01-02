package com.elivo.autofill.probe

import com.elivo.autofill.AutofillCryptoStore

sealed class CanonicalFieldMatch {
  data class Matched(val canonicalField: String, val isSensitive: Boolean) : CanonicalFieldMatch()
  data class Ambiguous(val reason: String) : CanonicalFieldMatch()
  data class Forbidden(val reason: String) : CanonicalFieldMatch()
  data class Unknown(val reason: String) : CanonicalFieldMatch()
}

data class SupportedProfileField(
  val canonicalField: String,
  val displayLabel: String,
  val isSensitive: Boolean,
)

/**
 * Maps detected form question labels to Elivo's canonical profile field keys.
 *
 * Reuses AutofillCryptoStore for sensitive and forbidden field definitions so
 * security rules remain centralized in one place.
 */
object FormLabelToProfileMapper {
  private const val MAX_LABEL_LENGTH = 80

  private val POSTAL_REGEX = Regex("""\b(?:pin\s*code|pincode|postal\s*code|post\s*code|postcode|zip\s*code|zip)\b""")
  private val FORBIDDEN_REGEX = Regex(
    """\b(?:password|passwd|passcode|otp|one[\s-]*time[\s-]*code|verification\s*code|security\s*code|cvv|cvc|ccv|card\s*number|credit\s*card|debit\s*card|expir(?:y|ation)|upi\s*pin|mpin|atm\s*pin|login\s*pin|enter\s*pin|app\s*pin|secret\s*pin|bank\s*account|account\s*number|routing\s*number|ifsc|iban|swift|bic|secret|access\s*token|refresh\s*token)\b""",
  )
  private val BARE_PIN_REGEX = Regex("""\bpin\b""")

  private val VAGUE_LABELS = setOf(
    "number", "no", "id", "id number", "id no", "document", "document number",
    "document id", "code", "value", "answer", "your answer", "details", "info",
    "information", "other", "notes", "note", "comments", "comment", "description",
    "text", "input", "field", "enter here", "type here", "reference", "ref",
  )

  private val UNSUPPORTED_SUBFIELD_REGEX = Regex(
    """\b(?:first\s*name|given\s*name|middle\s*name|middle\s*initial|last\s*name|surname|family\s*name|address\s*(?:line\s*)?2|apartment|apt|suite|company|organi[sz]ation|username|user\s*id|website|url|age|work\s*(?:phone|email)|office\s*(?:phone|email)|fax|emergency\s*contact|ip\s*address|mac\s*address|voicemail|voice\s*mail)\b""",
  )

  private val MULTI_FIELD_SEPARATOR_REGEX = Regex("""\s(?:/|or|and|&)\s|(?:/|&)""")

  private val FIELD_RULES: List<Pair<String, Regex>> = listOf(
    // Sensitive identity documents (explicit names only; never inferred from vague "id"/"number")
    "aadhaar_number" to Regex("""\b(?:aadhaar|aadhar)(?:\s*(?:card|number|no))?\b|\buidai\b|\buid\s*(?:number|no)\b"""),
    "pan_number" to Regex("""\b(?:pan(?:\s*card)?(?:\s*(?:number|no))?|permanent\s*account\s*number)\b"""),
    "passport_number" to Regex("""\bpassport(?:\s*(?:number|no))?\b"""),
    "driving_licence_number" to Regex("""\b(?:driving\s*licen[cs]e|driver'?s?\s*licen[cs]e|dl\s*(?:number|no))(?:\s*(?:number|no))?\b"""),
    "voter_id_number" to Regex("""\b(?:voter\s*id|epic)(?:\s*(?:number|no))?\b"""),
    "residence_permit_number" to Regex("""\b(?:residence\s*permit|resident\s*permit|visa\s*(?:number|no))(?:\s*(?:number|no))?\b"""),

    // Core contact & personal
    "email" to Regex("""\b(?:e[\s-]?mail)(?:\s*address)?\b"""),
    "phone" to Regex("""\b(?:phone|mobile|cell|telephone)(?:\s*(?:number|no))?\b|\bcontact\s*(?:number|no)\b"""),
    "date_of_birth" to Regex("""\b(?:date\s*of\s*birth|dob|birth\s*date|birthday)\b"""),
    "place_of_birth" to Regex("""\b(?:place\s*of\s*birth|birth\s*place|birthplace)\b"""),
    "gender" to Regex("""\b(?:gender|sex)\b"""),
    "blood_group" to Regex("""\b(?:blood\s*group|blood\s*type)\b"""),
    "nationality" to Regex("""\b(?:nationality|citizenship)\b"""),

    // Education
    "graduation_date" to Regex("""\b(?:graduation\s*date|passing\s*date|year\s*of\s*passing|completion\s*date)\b"""),
    "institution" to Regex("""\b(?:college|university|institution|school)(?:\s*name)?\b"""),
    "degree" to Regex("""\b(?:degree|qualification|course|education|program)\b"""),

    // Address / location
    "postal_code" to POSTAL_REGEX,
    "city" to Regex("""\b(?:city|town|village|vtc)\b"""),
    "state" to Regex("""\b(?:state|province|region)\b"""),
    "country" to Regex("""\b(?:country|nation)\b"""),
    "address_line" to Regex("""\b(?:street|residential|permanent|mailing|home)?\s*address(?:\s*line(?:\s*1)?)?\b"""),

    // Full name (generic fallback suppressed when institution/school/college name matched)
    "full_name" to Regex("""\b(?:full|applicant|candidate|your|person|legal)?\s*name\b"""),
  )

  private val SUPPORTED_FIELD_ORDER: List<Pair<String, String>> = listOf(
    "full_name" to "Full Name",
    "email" to "Email",
    "phone" to "Phone",
    "date_of_birth" to "Date of Birth",
    "place_of_birth" to "Place of Birth",
    "gender" to "Gender",
    "blood_group" to "Blood Group",
    "nationality" to "Nationality",
    "address_line" to "Address",
    "city" to "City",
    "state" to "State",
    "postal_code" to "Postal Code",
    "country" to "Country",
    "institution" to "Institution",
    "degree" to "Degree",
    "graduation_date" to "Graduation Date",
    "aadhaar_number" to "Aadhaar Number",
    "pan_number" to "PAN Number",
    "passport_number" to "Passport Number",
    "driving_licence_number" to "Driving Licence Number",
    "voter_id_number" to "Voter ID Number",
    "residence_permit_number" to "Residence Permit Number",
  )

  private val SUPPORTED_FIELD_KEYS: Set<String> = SUPPORTED_FIELD_ORDER.map { it.first }.toSet()

  fun supportedProfileFields(): List<SupportedProfileField> {
    return SUPPORTED_FIELD_ORDER.map { (canonical, displayLabel) ->
      SupportedProfileField(
        canonicalField = canonical,
        displayLabel = displayLabel,
        isSensitive = AutofillCryptoStore.isSensitiveCanonicalField(canonical),
      )
    }
  }

  fun isSupportedCanonicalField(canonicalField: String): Boolean {
    return canonicalField in SUPPORTED_FIELD_KEYS &&
      !AutofillCryptoStore.isForbiddenField(canonicalField, canonicalField)
  }

  fun displayLabelFor(canonicalField: String): String {
    return SUPPORTED_FIELD_ORDER.firstOrNull { it.first == canonicalField }?.second
      ?: canonicalField.replace('_', ' ').replaceFirstChar { it.uppercase() }
  }

  fun normalizeFieldKey(rawLabel: String): String = normalizeLabel(rawLabel)

  fun mapLabel(rawLabel: String): CanonicalFieldMatch {
    val normalized = normalizeLabel(rawLabel)
    if (normalized.isEmpty() || normalized.length > MAX_LABEL_LENGTH) {
      return CanonicalFieldMatch.Unknown("empty_or_too_long")
    }
    // Reject descriptive sentences (6+ words ending with a period in the original text).
    val trimmed = rawLabel.trim()
    if (trimmed.endsWith('.') && trimmed.split(Regex("\\s+")).size >= 6) {
      return CanonicalFieldMatch.Unknown("descriptive_paragraph")
    }
    if (FORBIDDEN_REGEX.containsMatchIn(normalized) ||
      AutofillCryptoStore.isForbiddenField(normalized, trimmed) ||
      (BARE_PIN_REGEX.containsMatchIn(normalized) && !POSTAL_REGEX.containsMatchIn(normalized))
    ) {
      return CanonicalFieldMatch.Forbidden("forbidden_sensitive_field")
    }
    if (normalized in VAGUE_LABELS) {
      return CanonicalFieldMatch.Unknown("vague_label")
    }
    if (UNSUPPORTED_SUBFIELD_REGEX.containsMatchIn(normalized)) {
      return CanonicalFieldMatch.Unknown("unsupported_subfield")
    }

    val matchedCanonicals = linkedSetOf<String>()
    for ((canonical, regex) in FIELD_RULES) {
      if (regex.containsMatchIn(normalized)) {
        matchedCanonicals.add(canonical)
      }
    }

    // Disambiguate expected compound phrase overlaps:
    // - "email address" should map to email, not email + address_line
    // - "college name" / "school name" should map to institution, not institution + full_name
    // - "date of birth" / "place of birth" stay distinct (already non-overlapping)
    if ("email" in matchedCanonicals && !Regex("""\b(?:street|residential|permanent|mailing|home)\s*address\b""").containsMatchIn(normalized)) {
      if (!MULTI_FIELD_SEPARATOR_REGEX.containsMatchIn(normalized)) {
        matchedCanonicals.remove("address_line")
      }
    }
    if ("institution" in matchedCanonicals && !MULTI_FIELD_SEPARATOR_REGEX.containsMatchIn(normalized)) {
      matchedCanonicals.remove("full_name")
    }

    return when {
      matchedCanonicals.isEmpty() -> CanonicalFieldMatch.Unknown("no_rule_match")
      matchedCanonicals.size > 1 -> CanonicalFieldMatch.Ambiguous("multiple_canonical_matches")
      else -> {
        val canonical = matchedCanonicals.first()
        CanonicalFieldMatch.Matched(
          canonicalField = canonical,
          isSensitive = AutofillCryptoStore.isSensitiveCanonicalField(canonical),
        )
      }
    }
  }

  private fun normalizeLabel(raw: String): String {
    return raw
      .trim()
      .lowercase()
      .replace(Regex("""\s*[*:]+\s*$"""), "")
      .replace('_', ' ')
      .replace(Regex("""\s+"""), " ")
      .trim()
  }
}
