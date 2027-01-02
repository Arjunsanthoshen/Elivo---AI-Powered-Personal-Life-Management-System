/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const probeDir = path.join(root, 'modules/elivo-autofill/android/src/main/java/com/elivo/autofill/probe');

const SENSITIVE_FIELDS = new Set([
  'aadhaar_number',
  'pan_number',
  'passport_number',
  'driving_licence_number',
  'voter_id_number',
  'residence_permit_number',
]);

const FORBIDDEN_PATTERN = /(password|passwd|passcode|secret|otp|cvv|cvc|ccv|card_?number|credit_?card|debit_?card|upi_?pin|mpin|atm_?pin|access_?token|refresh_?token)/i;
const POSTAL_REGEX = /\b(?:pin\s*code|pincode|postal\s*code|post\s*code|postcode|zip\s*code|zip)\b/;
const FORBIDDEN_REGEX = /\b(?:password|passwd|passcode|otp|one[\s-]*time[\s-]*code|verification\s*code|security\s*code|cvv|cvc|ccv|card\s*number|credit\s*card|debit\s*card|expir(?:y|ation)|upi\s*pin|mpin|atm\s*pin|login\s*pin|enter\s*pin|app\s*pin|secret\s*pin|bank\s*account|account\s*number|routing\s*number|ifsc|iban|swift|bic|secret|access\s*token|refresh\s*token)\b/;
const BARE_PIN_REGEX = /\bpin\b/;
const VAGUE_LABELS = new Set([
  'number', 'no', 'id', 'id number', 'id no', 'document', 'document number',
  'document id', 'code', 'value', 'answer', 'your answer', 'details', 'info',
  'information', 'other', 'notes', 'note', 'comments', 'comment', 'description',
  'text', 'input', 'field', 'enter here', 'type here', 'reference', 'ref',
]);
const UNSUPPORTED_SUBFIELD_REGEX = /\b(?:first\s*name|given\s*name|middle\s*name|middle\s*initial|last\s*name|surname|family\s*name|address\s*(?:line\s*)?2|apartment|apt|suite|company|organi[sz]ation|username|user\s*id|website|url|age|work\s*(?:phone|email)|office\s*(?:phone|email)|fax|emergency\s*contact|ip\s*address|mac\s*address|voicemail|voice\s*mail)\b/;
const MULTI_FIELD_SEPARATOR_REGEX = /\s(?:\/|or|and|&)\s|(?:\/|&)/;

const FIELD_RULES = [
  ['aadhaar_number', /\b(?:aadhaar|aadhar)(?:\s*(?:card|number|no))?\b|\buidai\b|\buid\s*(?:number|no)\b/],
  ['pan_number', /\b(?:pan(?:\s*card)?(?:\s*(?:number|no))?|permanent\s*account\s*number)\b/],
  ['passport_number', /\bpassport(?:\s*(?:number|no))?\b/],
  ['driving_licence_number', /\b(?:driving\s*licen[cs]e|driver'?s?\s*licen[cs]e|dl\s*(?:number|no))(?:\s*(?:number|no))?\b/],
  ['voter_id_number', /\b(?:voter\s*id|epic)(?:\s*(?:number|no))?\b/],
  ['residence_permit_number', /\b(?:residence\s*permit|resident\s*permit|visa\s*(?:number|no))(?:\s*(?:number|no))?\b/],
  ['email', /\b(?:e[\s-]?mail)(?:\s*address)?\b/],
  ['phone', /\b(?:phone|mobile|cell|telephone)(?:\s*(?:number|no))?\b|\bcontact\s*(?:number|no)\b/],
  ['date_of_birth', /\b(?:date\s*of\s*birth|dob|birth\s*date|birthday)\b/],
  ['place_of_birth', /\b(?:place\s*of\s*birth|birth\s*place|birthplace)\b/],
  ['gender', /\b(?:gender|sex)\b/],
  ['blood_group', /\b(?:blood\s*group|blood\s*type)\b/],
  ['nationality', /\b(?:nationality|citizenship)\b/],
  ['graduation_date', /\b(?:graduation\s*date|passing\s*date|year\s*of\s*passing|completion\s*date)\b/],
  ['institution', /\b(?:college|university|institution|school)(?:\s*name)?\b/],
  ['degree', /\b(?:degree|qualification|course|education|program)\b/],
  ['postal_code', POSTAL_REGEX],
  ['city', /\b(?:city|town|village|vtc)\b/],
  ['state', /\b(?:state|province|region)\b/],
  ['country', /\b(?:country|nation)\b/],
  ['address_line', /\b(?:street|residential|permanent|mailing|home)?\s*address(?:\s*line(?:\s*1)?)?\b/],
  ['full_name', /\b(?:full|applicant|candidate|your|person|legal)?\s*name\b/],
];

const GOOGLE_FORMS_FOOTER_INDICATORS = new Set([
  'never submit passwords through google forms.',
  'this content is neither created nor endorsed by google.',
  'this content is neither created nor endorsed by google. -',
  'does this form look suspicious?',
]);

function mapLabel(rawLabel) {
  const normalized = (rawLabel || '')
    .trim()
    .toLowerCase()
    .replace(/\s*[*:]+\s*$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized || normalized.length > 80) return { type: 'unknown', reason: 'empty_or_too_long' };
  const trimmed = (rawLabel || '').trim();
  if (trimmed.endsWith('.') && trimmed.split(/\s+/).length >= 6) return { type: 'unknown', reason: 'descriptive_paragraph' };
  if (
    FORBIDDEN_REGEX.test(normalized) ||
    FORBIDDEN_PATTERN.test(normalized) ||
    FORBIDDEN_PATTERN.test(trimmed) ||
    (BARE_PIN_REGEX.test(normalized) && !POSTAL_REGEX.test(normalized))
  ) {
    return { type: 'forbidden', reason: 'forbidden_sensitive_field' };
  }
  if (VAGUE_LABELS.has(normalized)) return { type: 'unknown', reason: 'vague_label' };
  if (UNSUPPORTED_SUBFIELD_REGEX.test(normalized)) return { type: 'unknown', reason: 'unsupported_subfield' };

  const matched = new Set();
  for (const [canonical, regex] of FIELD_RULES) {
    if (regex.test(normalized)) matched.add(canonical);
  }
  if (
    matched.has('email') &&
    !/\b(?:street|residential|permanent|mailing|home)\s*address\b/.test(normalized) &&
    !MULTI_FIELD_SEPARATOR_REGEX.test(normalized)
  ) {
    matched.delete('address_line');
  }
  if (matched.has('institution') && !MULTI_FIELD_SEPARATOR_REGEX.test(normalized)) {
    matched.delete('full_name');
  }

  if (matched.size === 0) return { type: 'unknown', reason: 'no_rule_match' };
  if (matched.size > 1) return { type: 'ambiguous', reason: 'multiple_canonical_matches' };
  const canonical = [...matched][0];
  return { type: 'matched', canonicalField: canonical, isSensitive: SENSITIVE_FIELDS.has(canonical) };
}

const GOOGLE_FORMS_PATH_REGEX = /^\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[A-Za-z0-9_-]+(?:\/(?:viewform|formResponse))?\/?$/;

function detectOptOutStatus(nonEditableTexts, explicitAllowed, isVerifiedGoogleFormsPage = false) {
  if (explicitAllowed || isVerifiedGoogleFormsPage) return 'ALLOWED';
  if (nonEditableTexts.some(t => GOOGLE_FORMS_FOOTER_INDICATORS.has(t.trim().toLowerCase()))) {
    return 'EXPLICIT_OPT_OUT';
  }
  return 'UNKNOWN_AMBIGUOUS';
}

function classifyChromeUrlBar(rawUrlText) {
  if (typeof rawUrlText !== 'string') return 'UNKNOWN';
  const trimmed = rawUrlText.trim();
  if (!trimmed) return 'UNKNOWN';
  if (/[\s@\\]/.test(trimmed)) return 'NON_FORMS_OR_OTHER_HOST';
  let candidate;
  if (/^https?:\/\//i.test(trimmed)) candidate = trimmed;
  else if (trimmed.includes('://')) return 'NON_FORMS_OR_OTHER_HOST';
  else candidate = `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.username || parsed.password) return 'NON_FORMS_OR_OTHER_HOST';
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'NON_FORMS_OR_OTHER_HOST';
    if (parsed.port) {
      if (parsed.protocol === 'https:' && parsed.port !== '443') return 'NON_FORMS_OR_OTHER_HOST';
      if (parsed.protocol === 'http:' && parsed.port !== '80') return 'NON_FORMS_OR_OTHER_HOST';
    }
    if ((parsed.hostname || '').toLowerCase() !== 'docs.google.com') return 'NON_FORMS_OR_OTHER_HOST';
    // Match raw path (before URL normalization strips "..")
    const afterHost = candidate.replace(/^https?:\/\/[^/?#]+/i, '');
    const rawPath = afterHost.split(/[?#]/)[0] || '';
    const lowerPath = rawPath.toLowerCase();
    if (lowerPath.includes('..') || lowerPath.includes('%2e') || lowerPath.includes('%2f')) {
      return 'NON_FORMS_OR_OTHER_HOST';
    }
    return GOOGLE_FORMS_PATH_REGEX.test(rawPath) ? 'GOOGLE_FORMS' : 'NON_FORMS_OR_OTHER_HOST';
  } catch {
    return 'NON_FORMS_OR_OTHER_HOST';
  }
}

function classifyCandidate({ inputId, detectedLabel, match, supportsSetText, ordinaryValues, enabledSensitiveFields, hasProfileSnapshot }) {
  if (match.type === 'forbidden') return { inputId, detectedLabel, status: 'FORBIDDEN', ordinaryPreviewValue: null };
  if (match.type === 'ambiguous') return { inputId, detectedLabel, status: 'AMBIGUOUS', ordinaryPreviewValue: null };
  if (match.type === 'unknown') return { inputId, detectedLabel, status: 'UNKNOWN', ordinaryPreviewValue: null };
  if (!hasProfileSnapshot) return { inputId, detectedLabel, canonicalField: match.canonicalField, status: 'MISSING_VALUE', ordinaryPreviewValue: null };
  if (match.isSensitive) {
    const enabled = enabledSensitiveFields.has(match.canonicalField);
    return {
      inputId,
      detectedLabel,
      canonicalField: match.canonicalField,
      status: enabled ? 'LOCKED_REQUIRES_AUTH' : 'PERMISSION_DISABLED',
      ordinaryPreviewValue: null,
      isSensitive: true,
    };
  }
  const entry = ordinaryValues.get(match.canonicalField);
  if (!entry) return { inputId, detectedLabel, canonicalField: match.canonicalField, status: 'MISSING_VALUE', ordinaryPreviewValue: null };
  return {
    inputId,
    detectedLabel,
    canonicalField: match.canonicalField,
    status: supportsSetText ? 'READY' : 'UNSUPPORTED_ACTION',
    ordinaryPreviewValue: entry[1],
    isSensitive: false,
  };
}

function executeConfirmedFill(optOutStatus, approvedEntries, nodeExecutor) {
  if (optOutStatus !== 'ALLOWED') {
    return approvedEntries.map(([inputId, canonical]) => ({ inputId, canonical, outcome: 'OPT_OUT_BLOCKED' }));
  }
  return approvedEntries.map(([inputId, canonical, value]) => ({
    inputId,
    canonical,
    outcome: nodeExecutor(inputId, value),
  }));
}

test('maps explicit labels to canonical profile fields and marks sensitive identifiers', () => {
  const cases = [
    ['Full name', 'full_name', false],
    ['Full name *', 'full_name', false],
    ['Email', 'email', false],
    ['Email address', 'email', false],
    ['Phone number', 'phone', false],
    ['Date of birth', 'date_of_birth', false],
    ['Address', 'address_line', false],
    ['Residential address', 'address_line', false],
    ['PIN code', 'postal_code', false],
    ['City', 'city', false],
    ['State', 'state', false],
    ['Country', 'country', false],
    ['College name', 'institution', false],
    ['PAN number', 'pan_number', true],
    ['Aadhaar number', 'aadhaar_number', true],
    ['Passport number', 'passport_number', true],
    ['Driving licence number', 'driving_licence_number', true],
    ['Voter ID', 'voter_id_number', true],
  ];

  for (const [label, canonical, sensitive] of cases) {
    assert.deepEqual(mapLabel(label), { type: 'matched', canonicalField: canonical, isSensitive: sensitive }, label);
  }
});

test('rejects unknown, vague, descriptive, ambiguous, unsupported-subfield, and forbidden labels', () => {
  assert.equal(mapLabel('Email or phone').type, 'ambiguous');
  assert.equal(mapLabel('PAN / Aadhaar').type, 'ambiguous');
  assert.equal(mapLabel('City / State').type, 'ambiguous');
  assert.equal(mapLabel('ID number').type, 'unknown');
  assert.equal(mapLabel('Number').type, 'unknown');
  assert.equal(mapLabel('Your answer').type, 'unknown');
  assert.equal(mapLabel('First name').type, 'unknown');
  assert.equal(mapLabel('Address line 2').type, 'unknown');
  assert.equal(mapLabel('Form to test browser autofill capabilities with standard and personal fields.').type, 'unknown');
  assert.equal(mapLabel('Password').type, 'forbidden');
  assert.equal(mapLabel('Enter OTP').type, 'forbidden');
  assert.equal(mapLabel('CVV').type, 'forbidden');
  assert.equal(mapLabel('Credit card number').type, 'forbidden');
  assert.equal(mapLabel('Bank account number').type, 'forbidden');
  assert.equal(mapLabel('PIN').type, 'forbidden');
  assert.equal(mapLabel('Statement').type, 'unknown');
  assert.equal(mapLabel('Status').type, 'unknown');
});

test('enforces permissions, sensitive auth locking, missing values, and unsupported ACTION_SET_TEXT', () => {
  const ordinaryValues = new Map([
    ['full_name', ['Full Name', 'Test User']],
    ['email', ['Email', 'test@example.com']],
  ]);
  const enabledSensitive = new Set(['pan_number']);

  assert.equal(
    classifyCandidate({ inputId: 1, detectedLabel: 'Full name', match: mapLabel('Full name'), supportsSetText: true, ordinaryValues, enabledSensitiveFields: enabledSensitive, hasProfileSnapshot: true }).status,
    'READY',
  );
  // Missing value (or ordinary field disabled in permissions so omitted from snapshot)
  assert.equal(
    classifyCandidate({ inputId: 2, detectedLabel: 'Phone number', match: mapLabel('Phone number'), supportsSetText: true, ordinaryValues, enabledSensitiveFields: enabledSensitive, hasProfileSnapshot: true }).status,
    'MISSING_VALUE',
  );
  // Sensitive enabled -> LOCKED_REQUIRES_AUTH with null preview value
  const panItem = classifyCandidate({ inputId: 3, detectedLabel: 'PAN number', match: mapLabel('PAN number'), supportsSetText: true, ordinaryValues, enabledSensitiveFields: enabledSensitive, hasProfileSnapshot: true });
  assert.equal(panItem.status, 'LOCKED_REQUIRES_AUTH');
  assert.equal(panItem.ordinaryPreviewValue, null);
  // Sensitive disabled -> PERMISSION_DISABLED
  assert.equal(
    classifyCandidate({ inputId: 4, detectedLabel: 'Aadhaar number', match: mapLabel('Aadhaar number'), supportsSetText: true, ordinaryValues, enabledSensitiveFields: enabledSensitive, hasProfileSnapshot: true }).status,
    'PERMISSION_DISABLED',
  );
  // Unsupported ACTION_SET_TEXT
  assert.equal(
    classifyCandidate({ inputId: 5, detectedLabel: 'Email', match: mapLabel('Email'), supportsSetText: false, ordinaryValues, enabledSensitiveFields: enabledSensitive, hasProfileSnapshot: true }).status,
    'UNSUPPORTED_ACTION',
  );
});

test('enforces fail-closed opt-out policy and handles partial filling failures independently', () => {
  // Google Forms footer triggers EXPLICIT_OPT_OUT
  assert.equal(detectOptOutStatus(['Never submit passwords through Google Forms.'], false), 'EXPLICIT_OPT_OUT');
  // Unknown Chrome page defaults to UNKNOWN_AMBIGUOUS (never assumes permission)
  assert.equal(detectOptOutStatus(['Random heading'], false), 'UNKNOWN_AMBIGUOUS');

  // Blocked when EXPLICIT_OPT_OUT or UNKNOWN_AMBIGUOUS
  const approved = [
    [22, 'full_name', 'Test User'],
    [24, 'email', 'test@example.com'],
    [26, 'phone', '9999999999'],
  ];
  let calls = 0;
  const blocked = executeConfirmedFill('EXPLICIT_OPT_OUT', approved, () => { calls++; return 'FILLED'; });
  assert.equal(calls, 0);
  assert.ok(blocked.every(r => r.outcome === 'OPT_OUT_BLOCKED'));

  const ambiguousBlocked = executeConfirmedFill('UNKNOWN_AMBIGUOUS', approved, () => { calls++; return 'FILLED'; });
  assert.equal(calls, 0);
  assert.ok(ambiguousBlocked.every(r => r.outcome === 'OPT_OUT_BLOCKED'));

  // Partial failure isolation when explicitly ALLOWED
  const partial = executeConfirmedFill('ALLOWED', approved, (inputId) => {
    if (inputId === 24) return 'UNSUPPORTED_ACTION';
    if (inputId === 26) return 'FAILED';
    return 'FILLED';
  });
  assert.deepEqual(partial.map(r => r.outcome), ['FILLED', 'UNSUPPORTED_ACTION', 'FAILED']);
});

test('assisted fill Kotlin files reuse AutofillCryptoStore, gate sensitive decryption on BiometricPrompt, and never log values', () => {
  const mapperKt = fs.readFileSync(path.join(probeDir, 'FormLabelToProfileMapper.kt'), 'utf8');
  const coordKt = fs.readFileSync(path.join(probeDir, 'AssistedFillCoordinator.kt'), 'utf8');
  const activityKt = fs.readFileSync(path.join(probeDir, 'AssistedFillActivity.kt'), 'utf8');
  const tileKt = fs.readFileSync(path.join(probeDir, 'ElivoFormFillTileService.kt'), 'utf8');
  const serviceKt = fs.readFileSync(path.join(probeDir, 'ElivoAccessibilityProbeService.kt'), 'utf8');

  assert.match(mapperKt, /AutofillCryptoStore\.isSensitiveCanonicalField/);
  assert.match(mapperKt, /AutofillCryptoStore\.isForbiddenField/);
  assert.match(coordKt, /AutofillCryptoStore\.readMetadata/);
  assert.match(coordKt, /AutofillCryptoStore\.loadOrdinarySnapshot/);
  assert.doesNotMatch(coordKt, /loadSensitiveSnapshot/);
  assert.match(coordKt, /session\.preview\.optOutStatus != OptOutStatus\.ALLOWED/);
  assert.match(activityKt, /BiometricPrompt/);
  assert.match(activityKt, /onAuthenticationSucceeded[\s\S]*loadSensitiveSnapshot/);
  assert.match(activityKt, /EXTRA_IS_SENSITIVE/);
  assert.match(tileKt, /TileService/);
  assert.match(tileKt, /Log\.i\(\s*LOG_TAG,\s*"Tile onClick:/);
  assert.match(tileKt, /if \(isLocked\)/);
  assert.match(tileKt, /service\.requestDirectFillFromTile\(applicationContext\)/);
  assert.match(tileKt, /if \(!dismissed\)/);
  assert.match(tileKt, /EXTRA_COLLAPSE_ONLY/);
  assert.match(tileKt, /FLAG_ACTIVITY_MULTIPLE_TASK/);
  assert.match(tileKt, /FLAG_ACTIVITY_NO_ANIMATION/);
  assert.match(activityKt, /const val EXTRA_COLLAPSE_ONLY =/);
  assert.match(activityKt, /if \(intent\.getBooleanExtra\(EXTRA_COLLAPSE_ONLY, false\)\)/);
  assert.match(activityKt, /overrideActivityTransition\(OVERRIDE_TRANSITION_OPEN, 0, 0\)/);
  assert.doesNotMatch(tileKt, /Open a form in Chrome/);
  assert.match(tileKt, /PendingIntent\.FLAG_IMMUTABLE or PendingIntent\.FLAG_UPDATE_CURRENT/);
  assert.match(tileKt, /startActivityAndCollapse\(pending\)/);
  assert.match(tileKt, /EXTRA_ERROR_MESSAGE/);
  assert.doesNotMatch(tileKt, /Toast\.makeText/);
  assert.match(tileKt, /fun executeDirectFill|Tile onClick: requestDirectFillFromTile failed/);
  assert.match(coordKt, /fun executeDirectFill\(/);
  assert.match(coordKt, /sensitiveSkipped\+\+/);
  assert.match(serviceKt, /fun findChromeRootWindow\(/);
  assert.match(serviceKt, /PENDING_FILL_TTL_MS = 4000L/);
  assert.match(serviceKt, /fun requestDirectFillFromTile\(appContext: Context\): Boolean/);
  assert.match(serviceKt, /lastActivePkg=\$lastPkg/);
  assert.match(serviceKt, /GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE/);
  assert.doesNotMatch(serviceKt, /GLOBAL_ACTION_BACK/);
  assert.match(serviceKt, /AccessibilityWindowInfo\.TYPE_APPLICATION/);
  assert.match(serviceKt, /ACTION_SET_TEXT/);
  assert.match(serviceKt, /ACTION_FOCUS/);
  assert.match(serviceKt, /class PendingDirectFillTracker/);
  assert.match(serviceKt, /fun schedulePendingFillRetry\(/);
  assert.match(serviceKt, /fun handlePendingFillRetryTick\(/);
  assert.doesNotMatch(serviceKt, /immediate_no_dismiss/);
  assert.doesNotMatch(serviceKt, /Thread\.sleep/);
  assert.match(serviceKt, /mainHandler\.removeCallbacks/);
  assert.match(serviceKt, /fun startAutoScrollTraversal\(/);
  assert.match(serviceKt, /fun scrollChromeFormForward\(/);
  assert.match(serviceKt, /ACTION_SCROLL_FORWARD/);
  assert.match(serviceKt, /cancelActiveAutoScroll\(\)/);
  assert.match(serviceKt, /run\.clearSecrets\(\)/);
  assert.match(coordKt, /fun applyManualMappingOverride\(/);
  assert.match(coordKt, /fun beginAutoScrollRun\(/);
  assert.match(coordKt, /fun processAutoScrollViewport\(/);
  assert.match(coordKt, /metadata\.userId != activeSession\?\.preview\?\.expectedUserId/);
  assert.match(coordKt, /verifiedGoogleFormsPage/);
  assert.match(coordKt, /GoogleFormsUrlCheck\.GOOGLE_FORMS/);
  assert.match(coordKt, /executeDirectFill[\s\S]*detectOptOutStatus\([\s\S]*isVerifiedGoogleFormsPage =/);
  assert.match(serviceKt, /fun inspectChromeUrlBar\(/);
  assert.match(serviceKt, /com\.android\.chrome:id\/url_bar/);
  assert.match(serviceKt, /AutofillFieldMatcher\.classifyChromeUrlBar/);
  assert.match(serviceKt, /!node\.isFocused && !node\.isPassword/);
  assert.match(serviceKt, /optOutStatus=\$\{summary\.optOutStatus\}/);
  assert.match(activityKt, /EXTRA_SUMMARY_TITLE/);
  assert.match(activityKt, /AlertDialog/);
  assert.match(activityKt, /Skip this field/);
  assert.match(activityKt, /Auto-scroll to fill remaining fields/);
  assert.match(activityKt, /if \(isFinishing && !isCollapseOnly && !isAutoScrollHandoff\)/);
  assert.match(activityKt, /if \(item\.status != CandidateStatus\.FORBIDDEN\)/);
  assert.doesNotMatch(serviceKt, /ACTION_CLICK|Log\.[idwev]\([^)]*value/);
  assert.doesNotMatch(coordKt, /Log\./);
  assert.doesNotMatch(activityKt, /Log\./);
});

test('accessibility service lifecycle uses identity-guarded cleanup and distinguishes disabled vs reconnecting', () => {
  const serviceKt = fs.readFileSync(path.join(probeDir, 'ElivoAccessibilityProbeService.kt'), 'utf8');
  const tileKt = fs.readFileSync(path.join(probeDir, 'ElivoFormFillTileService.kt'), 'utf8');

  // Identity-guarded cleanup & lifecycle identity logs
  assert.match(serviceKt, /fun registerActiveInstance\(/);
  assert.match(serviceKt, /fun unregisterActiveInstance\(/);
  assert.match(serviceKt, /activeRef\?\.get\(\) === instance/);
  assert.match(serviceKt, /if \(wasActive\)\s*\{\s*AssistedFillCoordinator\.clearSession\(\)/);
  assert.match(serviceKt, /Probe connected \(id=\$\{System\.identityHashCode\(this\)\}/);
  assert.match(serviceKt, /Probe unbound \(id=\$\{System\.identityHashCode\(this\)\}/);
  assert.match(serviceKt, /Probe destroyed \(id=\$\{System\.identityHashCode\(this\)\}/);

  // Real system-enabled check (AccessibilityManager + Settings.Secure fallback)
  assert.match(serviceKt, /fun isEnabledInSystemSettings\(/);
  assert.match(serviceKt, /getEnabledAccessibilityServiceList\(/);
  assert.match(serviceKt, /Settings\.Secure\.ENABLED_ACCESSIBILITY_SERVICES/);

  // Tile distinguishes disabled vs enabled-but-reconnecting without authorizing fill from system-enabled alone
  assert.match(tileKt, /MSG_SERVICE_DISABLED/);
  assert.match(tileKt, /MSG_SERVICE_RECONNECTING/);
  assert.match(tileKt, /resolveUnavailableMessage\(enabledInSystem\)/);
  assert.match(tileKt, /isEnabledInSystemSettings\(this\)/);
  assert.match(tileKt, /if \(service == null\)[\s\S]*return\s*\}/);

  // Simulate old instance teardown after newer instance connected
  let active = null;
  let sessionCleared = 0;
  const register = inst => { active = inst; };
  const unregister = inst => {
    if (active === inst) {
      active = null;
      sessionCleared++;
      return true;
    }
    return false;
  };
  const oldInst = { id: 1 };
  const newInst = { id: 2 };
  register(oldInst);
  register(newInst);
  assert.equal(unregister(oldInst), false);
  assert.equal(active, newInst);
  assert.equal(sessionCleared, 0);
  assert.equal(unregister(newInst), true);
  assert.equal(active, null);
  assert.equal(sessionCleared, 1);

  // Simulate message selection
  const resolveMsg = enabled => (enabled ? 'reconnecting' : 'disabled');
  assert.equal(resolveMsg(false), 'disabled');
  assert.equal(resolveMsg(true), 'reconnecting');
});

test('PendingDirectFillTracker handles failed dismissal retry, timeout, duplicate execution, and superseding token', () => {
  // Mirrors PendingDirectFillTracker in ElivoAccessibilityProbeService.kt.
  function createTracker() {
    let expiresAtMs = 0;
    let token = 0;
    return {
      arm(nowMs, ttlMs = 4000) {
        token += 1;
        expiresAtMs = nowMs + ttlMs;
        return token;
      },
      isExpired(nowMs) {
        return expiresAtMs > 0 && nowMs > expiresAtMs;
      },
      isActive(nowMs, expectedToken = null) {
        if (expiresAtMs === 0 || nowMs > expiresAtMs) return false;
        if (expectedToken !== null && token !== expectedToken) return false;
        return true;
      },
      tryConsume(nowMs, expectedToken = null) {
        if (!this.isActive(nowMs, expectedToken)) return false;
        expiresAtMs = 0;
        return true;
      },
      cancel() {
        expiresAtMs = 0;
      },
    };
  }

  const tracker = createTracker();
  // Failed dismissShade at t=0: stays active while com.android.systemui is visible
  const t1 = tracker.arm(1000, 4000);
  assert.equal(tracker.isActive(1250, t1), true);
  assert.equal(tracker.isActive(2000, t1), true);
  // Chrome becomes active at t=2250 -> executes once
  assert.equal(tracker.tryConsume(2250, t1), true);
  // Duplicate event / retry tick -> blocked
  assert.equal(tracker.tryConsume(2300, t1), false);
  assert.equal(tracker.isActive(2300, t1), false);

  // Timeout after TTL expires
  const t2 = tracker.arm(5000, 4000);
  assert.equal(tracker.isExpired(9000), false);
  assert.equal(tracker.isExpired(9001), true);
  assert.equal(tracker.tryConsume(9001, t2), false);

  // Superseding request prevents stale callback from consuming the new request
  const oldToken = tracker.arm(10000, 4000);
  const newToken = tracker.arm(10500, 4000);
  assert.equal(tracker.tryConsume(10750, oldToken), false);
  assert.equal(tracker.isActive(10750, newToken), true);
  assert.equal(tracker.tryConsume(11000, newToken), true);

  // Cancel clears pending request (e.g. other app active / service unbind)
  const t3 = tracker.arm(12000, 4000);
  tracker.cancel();
  assert.equal(tracker.isActive(12100, t3), false);
  assert.equal(tracker.tryConsume(12100, t3), false);
});

test('direct fill populates permitted ordinary fields, skips sensitive/missing/forbidden, and handles partial failures', () => {
  const ordinaryValues = new Map([
    ['full_name', ['Full Name', 'Test User']],
    ['email', ['Email', 'test@example.com']],
    ['city', ['City', 'Kochi']],
  ]);
  const mappedFields = [
    { inputId: 22, label: 'Full name *' },
    { inputId: 24, label: 'Email' },
    { inputId: 26, label: 'Phone number' }, // missing / disabled in ordinary snapshot
    { inputId: 28, label: 'City' }, // simulates ACTION_SET_TEXT failure
    { inputId: 30, label: 'PAN number' }, // sensitive -> must skip without decrypting
    { inputId: 32, label: 'Password' }, // forbidden -> must skip
    { inputId: 34, label: 'Email or phone' }, // ambiguous -> must skip
  ];

  const inserted = [];
  let sensitiveSkipped = 0;
  let missingOrDisabled = 0;
  let skippedOther = 0;
  let filled = 0;
  let failed = 0;
  let unsupported = 0;

  for (const field of mappedFields) {
    const match = mapLabel(field.label);
    if (match.type !== 'matched') {
      skippedOther++;
      continue;
    }
    if (match.isSensitive) {
      sensitiveSkipped++;
      continue;
    }
    const entry = ordinaryValues.get(match.canonicalField);
    if (!entry) {
      missingOrDisabled++;
      continue;
    }
    const outcome = field.inputId === 28 ? 'UNSUPPORTED_ACTION' : 'FILLED';
    inserted.push([field.inputId, match.canonicalField, outcome]);
    if (outcome === 'FILLED') filled++;
    else if (outcome === 'UNSUPPORTED_ACTION') unsupported++;
    else failed++;
  }

  assert.deepEqual(inserted, [
    [22, 'full_name', 'FILLED'],
    [24, 'email', 'FILLED'],
    [28, 'city', 'UNSUPPORTED_ACTION'],
  ]);
  assert.equal(filled, 2);
  assert.equal(unsupported, 1);
  assert.equal(failed, 0);
  assert.equal(missingOrDisabled, 1);
  assert.equal(sensitiveSkipped, 1);
  assert.equal(skippedOther, 2);
});

test('manual field-mapping correction applies session-only and revalidates security restrictions', () => {
  const SUPPORTED = new Set([
    'full_name', 'email', 'phone', 'date_of_birth', 'place_of_birth', 'gender',
    'blood_group', 'nationality', 'address_line', 'city', 'state', 'postal_code',
    'country', 'institution', 'degree', 'graduation_date', 'aadhaar_number',
    'pan_number', 'passport_number', 'driving_licence_number', 'voter_id_number',
    'residence_permit_number',
  ]);
  const ordinaryValues = new Map([
    ['full_name', ['Full Name', 'Test User']],
    ['email', ['Email', 'test@example.com']],
  ]);
  const enabledSensitive = new Set(['pan_number']);

  function applyOverride(session, inputId, newCanonical) {
    if (!session || session.expired) return null;
    const idx = session.items.findIndex(item => item.inputId === inputId);
    if (idx < 0) return null;
    const existing = session.items[idx];
    if (existing.status === 'FORBIDDEN' || mapLabel(existing.detectedLabel).type === 'forbidden') return null;

    let updatedItem;
    if (newCanonical === null) {
      updatedItem = {
        ...existing,
        canonicalField: null,
        profileLabel: null,
        ordinaryPreviewValue: null,
        isSensitive: false,
        status: 'SKIPPED_BY_USER',
        isManuallyOverridden: true,
      };
    } else {
      if (!SUPPORTED.has(newCanonical)) return null;
      const isSensitive = SENSITIVE_FIELDS.has(newCanonical);
      updatedItem = {
        ...classifyCandidate({
          inputId: existing.inputId,
          detectedLabel: existing.detectedLabel,
          match: { type: 'matched', canonicalField: newCanonical, isSensitive },
          supportsSetText: existing.supportsSetText,
          ordinaryValues,
          enabledSensitiveFields: enabledSensitive,
          hasProfileSnapshot: true,
        }),
        isManuallyOverridden: true,
      };
    }
    session.overrides.set(existing.detectedLabel.toLowerCase(), newCanonical);
    session.items[idx] = updatedItem;
    return session;
  }

  const session = {
    expired: false,
    overrides: new Map(),
    items: [
      { inputId: 1, detectedLabel: 'Applicant Details', status: 'UNKNOWN', supportsSetText: true, canonicalField: null, ordinaryPreviewValue: null, isSensitive: false },
      { inputId: 2, detectedLabel: 'Tax Ref', status: 'UNKNOWN', supportsSetText: true, canonicalField: null, ordinaryPreviewValue: null, isSensitive: false },
      { inputId: 3, detectedLabel: 'Password', status: 'FORBIDDEN', supportsSetText: true, canonicalField: null, ordinaryPreviewValue: null, isSensitive: false },
      { inputId: 4, detectedLabel: 'Email', status: 'READY', supportsSetText: true, canonicalField: 'email', ordinaryPreviewValue: 'test@example.com', isSensitive: false },
    ],
  };

  assert.ok(applyOverride(session, 1, 'full_name'));
  assert.equal(session.items[0].status, 'READY');
  assert.equal(session.items[0].canonicalField, 'full_name');
  assert.equal(session.items[0].isManuallyOverridden, true);

  assert.ok(applyOverride(session, 2, 'pan_number'));
  assert.equal(session.items[1].status, 'LOCKED_REQUIRES_AUTH');
  assert.equal(session.items[1].ordinaryPreviewValue, null);
  assert.equal(session.items[1].isSensitive, true);

  assert.ok(applyOverride(session, 2, 'aadhaar_number'));
  assert.equal(session.items[1].status, 'PERMISSION_DISABLED');
  assert.equal(session.items[1].ordinaryPreviewValue, null);

  assert.ok(applyOverride(session, 2, 'phone'));
  assert.equal(session.items[1].status, 'MISSING_VALUE');

  assert.ok(applyOverride(session, 4, null));
  assert.equal(session.items[3].status, 'SKIPPED_BY_USER');
  assert.equal(session.items[3].canonicalField, null);
  assert.equal(session.items[3].ordinaryPreviewValue, null);

  assert.equal(applyOverride(session, 3, 'full_name'), null);
  assert.equal(applyOverride(session, 1, 'password'), null);
  assert.equal(applyOverride({ ...session, expired: true }, 1, 'email'), null);
});

test('auto-scroll traversal deduplicates fields, verifies scroll progress, respects security/expiry, and summarizes', () => {
  const MAX_NO_PROGRESS_STEPS = 2;
  const MAX_AUTO_SCROLL_STEPS = 12;

  function computeSignature(fieldsWithTop, texts) {
    return `F:${fieldsWithTop.slice(0, 20).map(([k, t]) => `${k}@${Math.trunc(t / 8)}`).join('|')};;T:${texts.slice(0, 12).map(s => s.trim().slice(0, 32)).join('|')}`;
  }

  function evalProgress(prev, curr, noProgressCount) {
    if (prev === null || curr !== prev) return 'PROGRESSED';
    return noProgressCount + 1 >= MAX_NO_PROGRESS_STEPS ? 'STOP_NO_PROGRESS' : 'NO_PROGRESS_RETRY';
  }

  const ordinary = new Map([
    ['full_name', 'Test User'],
    ['email', 'test@example.com'],
    ['city', 'Kochi'],
  ]);
  const viewports = [
    {
      optOut: 'ALLOWED',
      fields: [{ id: 1, label: 'Full name *', top: 200 }, { id: 2, label: 'Email', top: 450 }],
      texts: ['Page 1'],
    },
    {
      optOut: 'ALLOWED',
      fields: [
        { id: 2, label: 'Email', top: 120 },
        { id: 3, label: 'City', top: 360 },
        { id: 4, label: 'PAN number', top: 600 },
        { id: 5, label: 'Password', top: 820 },
      ],
      texts: ['Page 2'],
    },
    {
      optOut: 'ALLOWED',
      fields: [{ id: 3, label: 'City', top: 360 }],
      texts: ['Page 2'],
    },
    {
      optOut: 'ALLOWED',
      fields: [{ id: 3, label: 'City', top: 360 }],
      texts: ['Page 2'],
    },
    {
      optOut: 'ALLOWED',
      fields: [{ id: 3, label: 'City', top: 360 }],
      texts: ['Page 2'],
    },
  ];

  const processed = new Set();
  const filledIds = [];
  let filled = 0;
  let skipped = 0;
  let failed = 0;
  let sensitiveSkipped = 0;
  let noProgress = 0;
  let prevSig = null;
  let steps = 0;
  let stopReason = 'max_steps';

  for (const vp of viewports) {
    if (vp.optOut === 'EXPLICIT_OPT_OUT') { stopReason = 'opt_out_blocked'; break; }
    for (const f of vp.fields) {
      const key = f.label.toLowerCase().replace(/\s*[*:]+\s*$/, '').trim();
      if (processed.has(key)) continue;
      processed.add(key);
      const match = mapLabel(f.label);
      if (match.type !== 'matched') { skipped++; continue; }
      if (match.isSensitive) { skipped++; sensitiveSkipped++; continue; }
      const val = ordinary.get(match.canonicalField);
      if (!val) { skipped++; continue; }
      filledIds.push(f.id);
      filled++;
    }
    const sig = computeSignature(vp.fields.map(f => [f.label.toLowerCase(), f.top]), vp.texts);
    const decision = evalProgress(prevSig, sig, noProgress);
    if (decision === 'STOP_NO_PROGRESS') { stopReason = 'end_of_form'; break; }
    noProgress = decision === 'NO_PROGRESS_RETRY' ? noProgress + 1 : 0;
    prevSig = sig;
    if (steps >= MAX_AUTO_SCROLL_STEPS) { stopReason = 'max_steps'; break; }
    steps++;
  }

  assert.deepEqual(filledIds, [1, 2, 3]);
  assert.equal(filled, 3);
  assert.equal(skipped, 2);
  assert.equal(sensitiveSkipped, 1);
  assert.equal(failed, 0);
  assert.equal(stopReason, 'end_of_form');
  assert.equal(evalProgress('A', 'A', 0), 'NO_PROGRESS_RETRY');
  assert.equal(evalProgress('A', 'A', 1), 'STOP_NO_PROGRESS');
  assert.equal(evalProgress('A', 'B', 1), 'PROGRESSED');

  // Opt-out detected on a later scrolled viewport halts immediately
  const optOutViewports = [{ optOut: 'EXPLICIT_OPT_OUT' }];
  let optOutStop = 'none';
  for (const vp of optOutViewports) {
    if (vp.optOut === 'EXPLICIT_OPT_OUT') { optOutStop = 'opt_out_blocked'; break; }
  }
  assert.equal(optOutStop, 'opt_out_blocked');
});

test('Google Forms exact URL/path is exempt while Docs, Sheets, Slides, bare host, and other sites fail closed', () => {
  const footer = ['Never submit passwords through Google Forms.'];

  // Real Google Forms URLs -> GOOGLE_FORMS -> ALLOWED (even with footer text)
  for (const formsUrl of [
    'docs.google.com/forms/d/e/1FAIpQLScAbc_123/viewform',
    'https://docs.google.com/forms/d/e/1FAIpQLScAbc_123/viewform?usp=sf_link',
    'https://DOCS.GOOGLE.COM/forms/u/0/d/e/1FAIpQLScAbc_123/viewform',
    'docs.google.com/forms/d/1abc123_XYZ/viewform',
    'docs.google.com/forms/d/e/1FAIpQLScAbc_123/formResponse',
  ]) {
    const check = classifyChromeUrlBar(formsUrl);
    assert.equal(check, 'GOOGLE_FORMS', `expected GOOGLE_FORMS for ${formsUrl}`);
    assert.equal(detectOptOutStatus(footer, false, check === 'GOOGLE_FORMS'), 'ALLOWED');
  }

  // Other docs.google.com products (Docs, Sheets, Slides, Drawings, Forms editor/home),
  // bare docs.google.com, lookalikes, traversal tricks, and other Google/third-party sites -> BLOCKED
  for (const blockedUrl of [
    'docs.google.com',
    'https://docs.google.com/',
    'https://docs.google.com/document/d/1abc123/edit',
    'docs.google.com/document/u/0/d/1abc123/edit',
    'https://docs.google.com/spreadsheets/d/1abc123/edit',
    'docs.google.com/spreadsheets/u/0/',
    'https://docs.google.com/presentation/d/1abc123/edit',
    'https://docs.google.com/drawings/d/1abc123/edit',
    'https://docs.google.com/forms/',
    'https://docs.google.com/forms/u/0/',
    'https://docs.google.com/forms/d/1abc123/edit',
    'https://docs.google.com/forms-other/d/1abc123/viewform',
    'https://docs.google.com/document/../forms/d/1abc123/viewform',
    'https://docs.google.com/forms%2f..%2fdocument/d/1abc123/edit',
    'https://docs.google.com/document/d/1abc123?next=/forms/d/1/viewform',
    'https://sub.docs.google.com/forms/d/e/1FAIpQLSc/viewform',
    'https://docs.google.com.evil.com/forms/d/e/1FAIpQLSc/viewform',
    'https://accounts.google.com/ServiceLogin',
    'https://mail.google.com/mail/u/0/',
    'https://drive.google.com/drive/my-drive',
    'https://example.com/forms/d/e/1FAIpQLSc/viewform',
    'docs.google.com@evil.com/forms/d/e/1FAIpQLSc/viewform',
    'https://docs.google.com\\@evil.com/forms/d/e/1FAIpQLSc/viewform',
    'https://docs.google.com:8443/forms/d/e/1FAIpQLSc/viewform',
    'javascript:alert(1)',
    'docs.google.com/forms search',
  ]) {
    const check = classifyChromeUrlBar(blockedUrl);
    assert.equal(check, 'NON_FORMS_OR_OTHER_HOST', `expected NON_FORMS_OR_OTHER_HOST for ${blockedUrl}`);
    assert.equal(detectOptOutStatus(footer, false, check === 'GOOGLE_FORMS'), 'EXPLICIT_OPT_OUT', blockedUrl);
    assert.equal(detectOptOutStatus([], false, check === 'GOOGLE_FORMS'), 'UNKNOWN_AMBIGUOUS', blockedUrl);
  }

  // Missing / blank url_bar -> UNKNOWN -> fail closed initially; allowed during scroll only if session verified
  assert.equal(classifyChromeUrlBar(null), 'UNKNOWN');
  assert.equal(classifyChromeUrlBar(''), 'UNKNOWN');
  assert.equal(detectOptOutStatus(footer, false, false), 'EXPLICIT_OPT_OUT');
  assert.equal(detectOptOutStatus([], false, false), 'UNKNOWN_AMBIGUOUS');

  function checkAutoScrollUrlBar(urlBarCheck, sessionVerifiedGoogleForms) {
    if (urlBarCheck === 'GOOGLE_FORMS') return null;
    if (urlBarCheck === 'NON_FORMS_OR_OTHER_HOST') return 'opt_out_blocked';
    return sessionVerifiedGoogleForms ? null : 'opt_out_blocked';
  }
  assert.equal(checkAutoScrollUrlBar('GOOGLE_FORMS', true), null);
  assert.equal(checkAutoScrollUrlBar('UNKNOWN', true), null);
  assert.equal(checkAutoScrollUrlBar('UNKNOWN', false), 'opt_out_blocked');
  assert.equal(checkAutoScrollUrlBar('NON_FORMS_OR_OTHER_HOST', true), 'opt_out_blocked');

  // Direct fill allows verified Google Forms with footer text and blocks Docs/Sheets/Slides
  const directOnForms = executeConfirmedFill(
    detectOptOutStatus(footer, false, classifyChromeUrlBar('docs.google.com/forms/d/e/1FAIpQLSc/viewform') === 'GOOGLE_FORMS'),
    [[1, 'full_name', 'Test User']],
    () => 'FILLED',
  );
  assert.deepEqual(directOnForms, [{ inputId: 1, canonical: 'full_name', outcome: 'FILLED' }]);
  const directOnDocs = executeConfirmedFill(
    detectOptOutStatus(footer, false, classifyChromeUrlBar('docs.google.com/document/d/1abc/edit') === 'GOOGLE_FORMS'),
    [[1, 'full_name', 'Test User']],
    () => 'FILLED',
  );
  assert.deepEqual(directOnDocs, [{ inputId: 1, canonical: 'full_name', outcome: 'OPT_OUT_BLOCKED' }]);
});
