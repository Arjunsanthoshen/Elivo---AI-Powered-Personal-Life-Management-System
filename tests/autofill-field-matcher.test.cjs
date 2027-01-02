/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const matcherKtPath = path.join(
  root,
  'modules/elivo-autofill/android/src/main/java/com/elivo/autofill/AutofillFieldMatcher.kt',
);
const serviceKtPath = path.join(
  root,
  'modules/elivo-autofill/android/src/main/java/com/elivo/autofill/ElivoAutofillService.kt',
);
const freshLogPath = path.join(root, 'fresh-autofill.log');

/**
 * Mirrors AutofillFieldMatcher.kt opt-out, Chrome semantic hints,
 * Google Forms-only label fallback, and short-TTL AutofillId hint cache
 * for local regression tests and replay of fresh-autofill.log.
 * (Kotlin compilation still requires Gradle/Android/EAS because kotlinc/java
 * are unavailable in this environment.)
 */
const GOOGLE_FORMS_DOMAIN = 'docs.google.com';
const GOOGLE_FORMS_FORM_NAME = 'mG61Hd';
const HINT_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_HINT_CACHE_ENTRIES = 64;

const GENERIC_GOOGLE_FORMS_LABELS = new Set([
  'your answer',
  'short answer text',
  'long answer text',
  'your answer text',
  'answer',
  'enter your answer',
  'type your answer',
  'untitled question',
  'question',
  'other',
]);

const CHROME_ALLOWLIST = {
  NAME_FULL: 'full_name',
  EMAIL_ADDRESS: 'email',
  PHONE_HOME_CITY_AND_NUMBER: 'phone',
  PHONE_HOME_WHOLE_NUMBER: 'phone',
  ADDRESS_HOME_STREET_ADDRESS: 'address_line',
  ADDRESS_HOME_LINE1: 'address_line',
  ADDRESS_HOME_CITY: 'city',
  ADDRESS_HOME_STATE: 'state',
  ADDRESS_HOME_ZIP: 'postal_code',
  ADDRESS_HOME_COUNTRY: 'country',
};

const SENSITIVE_FIELDS = new Set([
  'aadhaar_number',
  'pan_number',
  'passport_number',
  'driving_licence_number',
  'voter_id_number',
  'residence_permit_number',
]);

const FIELD_RULES = [
  ['aadhaar_number', /\b(aadhaar|aadhar|uidai|uid\s*no|uid\s*number)\b/],
  ['pan_number', /\b(pan\s*card|pan\s*no|pan\s*number|permanent\s*account\s*number|pan)\b/],
  ['passport_number', /\b(passport\s*no|passport\s*number|passport)\b/],
  ['driving_licence_number', /\b(driving\s*licen[cs]e|driver'?s?\s*licen[cs]e|dl\s*no|dl\s*number)\b/],
  ['voter_id_number', /\b(voter\s*id|epic\s*no|epic\s*number|elector'?s?\s*photo)\b/],
  ['residence_permit_number', /\b(residence\s*permit|resident\s*permit|visa\s*number)\b/],
  ['email', /(?:e[\s_-]?mail)(?:[\s_-]*(?:adr|addr|address))?(?![a-z])/],
  ['phone', /(?:\d|home|cell|mob(?:ile)?|tel(?:ephone)?)[\s_-]*(?:phone|phon|mobile|cell|telephone)\b|\b(?:phone|mobile|cell|telephone|tel|contact[\s_-]*(?:no|number))\b/],
  ['date_of_birth', /\b(date\s*of\s*birth|dob|birth\s*date|birthday|born)\b/],
  ['place_of_birth', /(?:place[\s_-]*of[\s_-]*birth|birth[\s_-]*(?:place|pl))\b/],
  ['gender', /\b(gender|sex)\b/],
  ['blood_group', /\b(blood\s*group|blood\s*type)\b/],
  ['nationality', /\b(nationality|citizenship)\b/],
  ['graduation_date', /\b(graduation\s*date|passing\s*date|year\s*of\s*passing|completion\s*date)\b/],
  ['institution', /\b(college|university|institution|school\s*name|school)\b/],
  ['degree', /\b(degree|qualification|course|education|program)\b/],
  ['postal_code', /\b(pin\s*code|pincode|postal\s*code|postal|zip\s*code|zip)\b/],
  ['city', /\b(city|town|village|vtc)\b/],
  ['state', /(?:^|[\s_-]|\d|adr|addr|res|home|mail(?:ing)?|bill(?:ing)?|ship(?:ping)?)state(?:$|[\s_-]|\d)|\b(?:province|region)\b/],
  ['country', /\b(country|nation)\b/],
  ['address_line', /(?:street[\s_-]*addr(?:ess)?|residential[\s_-]*addr(?:ess)?|permanent[\s_-]*addr(?:ess)?|mailing[\s_-]*addr(?:ess)?|addr(?:ess)?[\s_-]*(?:line[\s_-]*)?1|\baddress(?:[\s_-]*line)?\b)/],
  ['full_name', /(?:full[\s_-]*name|applicant[\s_-]*name|candidate[\s_-]*name|your[\s_-]*name|person[\s_-]*name|\bname\b)/],
];

const W3C_IGNORED_PREFIXES = new Set(['shipping', 'billing', 'home']);
const W3C_UNMAPPED_TOKENS = new Set([
  'given-name', 'additional-name', 'family-name', 'address-line2', 'address-line3',
  'username', 'url', 'organization', 'current-password', 'new-password', 'one-time-code',
]);
const EXCLUDED_KEYWORDS = [
  'password', 'passwd', 'passcode', 'otp', 'verification code',
  'cvv', 'cvc', 'ccv', 'card number', 'credit card', 'debit card',
  'expiry', 'expiration', 'upi pin', 'mpin', 'atm pin', 'security code',
];
const POSTAL_HINT_REGEX = /\b(pin\s*code|pincode|postal\s*code|postal|zip\s*code|zip)\b/;
const LOGIN_PIN_REGEX = /\b(login\s*pin|enter\s*pin|app\s*pin|secret\s*pin|pin)\b/;
const VOICEMAIL_REGEX = /voice[\s_-]*mail/;
const PHONE_EXCLUDE_REGEX = /(?:\b(?:fax|emergency)\b|(?:work|office)[\s_-]*(?:phone|phon|tel|mob|cell|num|no))/;
const ADDRESS_EXCLUDE_REGEX = /(?:addr(?:ess)?[\s_-]*(?:line[\s_-]*)?2\b|\b(?:ip|mac)[\s_-]*addr(?:ess)?\b)/;

function isGoogleFormsDomain(webDomain, formName = '') {
  return (
    typeof webDomain === 'string' &&
    webDomain.trim().toLowerCase() === GOOGLE_FORMS_DOMAIN &&
    formName === GOOGLE_FORMS_FORM_NAME
  );
}

function collectSignals(node) {
  const parts = [];
  if (node.hint) parts.push(node.hint);
  if (node.idEntry) parts.push(node.idEntry.replace(/[_-]/g, ' '));
  if (node.contentDescription) parts.push(node.contentDescription);
  for (const h of node.autofillHints || []) parts.push(h);
  for (const [k, v] of Object.entries(node.htmlAttrs || {})) {
    if (['name', 'id', 'placeholder', 'autocomplete', 'aria-label', 'title'].includes(k.toLowerCase()) && v) {
      parts.push(v.replace(/[_-]/g, ' '));
    }
  }
  return parts.join(' ').toLowerCase();
}

function isExcludedText(text) {
  const lower = text.toLowerCase();
  if (EXCLUDED_KEYWORDS.some(k => lower.includes(k))) return true;
  if (LOGIN_PIN_REGEX.test(lower) && !POSTAL_HINT_REGEX.test(lower)) return true;
  return false;
}

function isExcluded(node) {
  const hints = (node.autofillHints || []).map(h => h.toLowerCase());
  if (hints.some(h => h.includes('password') || h.includes('creditcard') || h.includes('otp') || h.includes('cvv'))) {
    return true;
  }
  return isExcludedText(collectSignals(node));
}

function hasExplicitOptOut(node) {
  for (const raw of node.autofillHints || []) {
    if (raw.trim().toLowerCase().split(/\s+/).includes('off')) return true;
  }
  for (const [k, v] of Object.entries(node.htmlAttrs || {})) {
    if (k.toLowerCase() === 'autocomplete' && (v || '').trim().toLowerCase().split(/\s+/).includes('off')) {
      return true;
    }
  }
  return false;
}

function normalizeAutocompleteToken(raw) {
  const tokens = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < tokens.length && (tokens[i].startsWith('section-') || W3C_IGNORED_PREFIXES.has(tokens[i]))) i++;
  return i < tokens.length ? tokens.slice(i).join(' ') : '';
}

function hasConflictingSecurityHint(node) {
  for (const raw of node.autofillHints || []) {
    const token = normalizeAutocompleteToken(raw);
    if (
      token.startsWith('cc-') ||
      token === 'current-password' ||
      token === 'new-password' ||
      token === 'one-time-code'
    ) {
      return true;
    }
  }
  const attrs = node.htmlAttrs || {};
  for (const rawAttr of [attrs['computed-autofill-hints'], attrs['ua-autofill-hints']]) {
    if (!rawAttr || !rawAttr.trim()) continue;
    const tokens = rawAttr.toUpperCase().split(/[\s,;]+/).filter(Boolean);
    if (tokens.some(t =>
      t.startsWith('PASSWORD') ||
      t.startsWith('CREDIT_CARD') ||
      t.startsWith('ONE_TIME_CODE') ||
      t.startsWith('UPI') ||
      t.startsWith('IBAN'),
    )) {
      return true;
    }
  }
  return false;
}

function resolveChromeHint(node, skipEmail, skipPhone, skipAddress) {
  const attrs = node.htmlAttrs || {};
  const computed = (attrs['computed-autofill-hints'] || '').trim();
  const effective = (!computed || computed.toUpperCase() === 'UNKNOWN_TYPE')
    ? (attrs['ua-autofill-hints'] || '').trim()
    : computed;
  if (!effective) return [false, null];
  const token = effective.toUpperCase();
  if (token.includes(',') || token.includes(' ') || token.includes(';')) return [false, null];
  if (
    token.startsWith('PASSWORD') ||
    token.startsWith('CREDIT_CARD') ||
    token.startsWith('ONE_TIME_CODE') ||
    token.startsWith('UPI') ||
    token.startsWith('IBAN')
  ) {
    return [true, null];
  }
  const canonical = CHROME_ALLOWLIST[token];
  if (!canonical) return [false, null];
  if (canonical === 'email' && skipEmail) return [true, null];
  if (canonical === 'phone' && skipPhone) return [true, null];
  if (canonical === 'address_line' && skipAddress) return [true, null];
  return [true, canonical];
}

function normalizeGoogleFormsLabel(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim().replace(/\s*\*+$/, '').trim();
  return cleaned.length >= 2 ? cleaned : null;
}

function isGenericGoogleFormsLabel(normalized) {
  const stripped = normalized.toLowerCase().replace(/^[^\w\s]+|[^\w\s]+$/g, '').replace(/^[_\s]+|[_\s]+$/g, '').trim();
  return !stripped || GENERIC_GOOGLE_FORMS_LABELS.has(stripped);
}

function matchGoogleFormsLabel(node, signals) {
  const rawLabel = (node.htmlAttrs || {}).label;
  const normalized = normalizeGoogleFormsLabel(rawLabel);
  if (!normalized || isGenericGoogleFormsLabel(normalized)) return { status: 'no_match' };
  if (isExcludedText(normalized)) return { status: 'blocked', reason: 'excluded_label' };
  const lower = normalized.toLowerCase();
  const combined = `${signals} ${lower}`;
  const skipEmail = VOICEMAIL_REGEX.test(combined);
  const skipPhone = PHONE_EXCLUDE_REGEX.test(combined);
  const skipAddress = ADDRESS_EXCLUDE_REGEX.test(combined);
  for (const [canonical, regex] of FIELD_RULES) {
    if (canonical === 'email' && skipEmail) continue;
    if (canonical === 'phone' && skipPhone) continue;
    if (canonical === 'address_line' && skipAddress) continue;
    if (regex.test(lower)) return { status: 'matched', canonical, source: 'gforms_label' };
  }
  return { status: 'no_match' };
}

function createHintCache() {
  const map = new Map();
  const logs = [];
  function prune(nowMs) {
    for (const [k, v] of map.entries()) {
      if (nowMs - v.cachedAtMs >= HINT_CACHE_TTL_MS) map.delete(k);
    }
  }
  function makeKey(node) {
    if (!isGoogleFormsDomain(node.webDomain, node.formName)) return null;
    if (!node.activityComponent || !node.formAutofillId || !node.autofillId) return null;
    if (!node.formChildCount || node.formChildCount <= 0) return null;
    const formName = (node.formName || '').trim().toLowerCase();
    const formId = (node.formId || '').trim().toLowerCase();
    if (!formName && !formId) return null;
    return JSON.stringify([
      GOOGLE_FORMS_DOMAIN,
      node.activityComponent,
      formName,
      formId,
      node.formChildCount,
      node.formAutofillId,
      node.autofillId,
    ]);
  }
  return {
    map,
    logs,
    size: () => map.size,
    clear(reason = 'manual') {
      const cleared = map.size;
      map.clear();
      if (cleared > 0) logs.push(`CLEAR:${reason}:${cleared}`);
    },
    store(key, canonical, nowMs) {
      prune(nowMs);
      if (map.has(key)) map.delete(key);
      map.set(key, { canonical, cachedAtMs: nowMs });
      while (map.size > MAX_HINT_CACHE_ENTRIES) {
        const oldest = map.keys().next().value;
        map.delete(oldest);
      }
      logs.push(`STORE:${canonical}`);
    },
    evict(key, reason) {
      if (!key) return;
      const existed = map.delete(key);
      logs.push(`REJECT:${reason}:evicted=${existed}`);
    },
    lookup(key, skipEmail, skipPhone, skipAddress, nowMs) {
      if (!key) {
        logs.push('REJECT:insufficient_form_context');
        return null;
      }
      const raw = map.get(key);
      if (raw && nowMs - raw.cachedAtMs >= HINT_CACHE_TTL_MS) {
        map.delete(key);
        prune(nowMs);
        logs.push('EXPIRED');
        return null;
      }
      prune(nowMs);
      const entry = map.get(key);
      if (!entry) {
        logs.push('MISS');
        return null;
      }
      // LRU refresh
      map.delete(key);
      map.set(key, entry);
      if (entry.canonical === 'email' && skipEmail) {
        map.delete(key);
        logs.push('REJECT:skip_email');
        return null;
      }
      if (entry.canonical === 'phone' && skipPhone) {
        map.delete(key);
        logs.push('REJECT:skip_phone');
        return null;
      }
      if (entry.canonical === 'address_line' && skipAddress) {
        map.delete(key);
        logs.push('REJECT:skip_address');
        return null;
      }
      logs.push(`HIT:${entry.canonical}`);
      return entry.canonical;
    },
    makeKey,
  };
}

function evaluateNode(node, options = {}) {
  const cache = options.cache || null;
  const nowMs = options.nowMs ?? 0;
  const isGoogleForms = isGoogleFormsDomain(node.webDomain, node.formName);
  const cacheKey = isGoogleForms && cache ? cache.makeKey(node) : null;
  const autocompleteOff = hasExplicitOptOut(node);

  if (isExcluded(node)) {
    if (isGoogleForms && cache) cache.evict(cacheKey, 'excluded_input');
    return { outcome: 'excluded', autocompleteOff, isSensitive: false };
  }
  if (autocompleteOff && !isGoogleForms) {
    return { outcome: 'opted_out', autocompleteOff, isSensitive: false };
  }
  if (hasConflictingSecurityHint(node)) {
    if (isGoogleForms && cache) cache.evict(cacheKey, 'conflicting_security_hint');
    return { outcome: 'no_rule_match', autocompleteOff, isSensitive: false };
  }

  const signals = collectSignals(node);
  const skipEmail = VOICEMAIL_REGEX.test(signals);
  const skipPhone = PHONE_EXCLUDE_REGEX.test(signals);
  const skipAddress = ADDRESS_EXCLUDE_REGEX.test(signals);

  let primary = { status: 'no_match' };
  for (const raw of node.autofillHints || []) {
    const token = normalizeAutocompleteToken(raw);
    if (!token) continue;
    if (token.startsWith('cc-') || W3C_UNMAPPED_TOKENS.has(token) || token === 'work tel' || token === 'work tel-national') {
      primary = { status: 'blocked', reason: 'w3c_unmapped_or_payment' };
      break;
    }
    if (['email', 'emailaddress'].includes(token)) {
      primary = skipEmail ? { status: 'blocked', reason: 'skip_email' } : { status: 'matched', canonical: 'email', source: 'explicit_hint' };
      break;
    }
    if (['phone', 'tel', 'tel-national'].includes(token)) {
      primary = skipPhone ? { status: 'blocked', reason: 'skip_phone' } : { status: 'matched', canonical: 'phone', source: 'explicit_hint' };
      break;
    }
    if (['name', 'personname'].includes(token)) {
      primary = { status: 'matched', canonical: 'full_name', source: 'explicit_hint' };
      break;
    }
    if (['streetaddress', 'postaladdress', 'street-address', 'address-line1'].includes(token)) {
      primary = skipAddress ? { status: 'blocked', reason: 'skip_address' } : { status: 'matched', canonical: 'address_line', source: 'explicit_hint' };
      break;
    }
    if (['postalcode', 'postal-code'].includes(token)) {
      primary = { status: 'matched', canonical: 'postal_code', source: 'explicit_hint' };
      break;
    }
    if (['addresslocality', 'address-level2'].includes(token)) {
      primary = { status: 'matched', canonical: 'city', source: 'explicit_hint' };
      break;
    }
    if (['addressregion', 'address-level1'].includes(token)) {
      primary = { status: 'matched', canonical: 'state', source: 'explicit_hint' };
      break;
    }
    if (['addresscountry', 'country', 'country-name'].includes(token)) {
      primary = { status: 'matched', canonical: 'country', source: 'explicit_hint' };
      break;
    }
    if (['birthdate', 'birthdatefull', 'bday'].includes(token)) {
      primary = { status: 'matched', canonical: 'date_of_birth', source: 'explicit_hint' };
      break;
    }
    if (['gender', 'sex'].includes(token)) {
      primary = { status: 'matched', canonical: 'gender', source: 'explicit_hint' };
      break;
    }
  }

  if (primary.status === 'no_match') {
    const [handled, canonical] = resolveChromeHint(node, skipEmail, skipPhone, skipAddress);
    if (handled) {
      primary = canonical
        ? { status: 'matched', canonical, source: 'chrome_semantic' }
        : { status: 'blocked', reason: 'chrome_blocked_or_excluded' };
    }
  }

  if (primary.status === 'matched') {
    if (isGoogleForms && cache && cacheKey && (primary.source === 'chrome_semantic' || primary.source === 'explicit_hint')) {
      cache.store(cacheKey, primary.canonical, nowMs);
    }
    return {
      outcome: `matched:${primary.canonical}`,
      autocompleteOff,
      isSensitive: SENSITIVE_FIELDS.has(primary.canonical),
      source: primary.source,
    };
  }
  if (primary.status === 'blocked') {
    if (isGoogleForms && cache) cache.evict(cacheKey, primary.reason);
    return { outcome: 'no_rule_match', autocompleteOff, isSensitive: false };
  }

  if (isGoogleForms) {
    const labelResult = matchGoogleFormsLabel(node, signals);
    if (labelResult.status === 'matched') {
      return {
        outcome: `matched:${labelResult.canonical}`,
        autocompleteOff,
        isSensitive: SENSITIVE_FIELDS.has(labelResult.canonical),
        source: 'gforms_label',
      };
    }
    if (labelResult.status === 'blocked') {
      if (cache) cache.evict(cacheKey, labelResult.reason);
      return { outcome: 'excluded', autocompleteOff, isSensitive: false };
    }
    if (cache) {
      const cached = cache.lookup(cacheKey, skipEmail, skipPhone, skipAddress, nowMs);
      if (cached) {
        return {
          outcome: `matched:${cached}`,
          autocompleteOff,
          isSensitive: SENSITIVE_FIELDS.has(cached),
          source: 'gforms_cache',
        };
      }
    }
  }

  return { outcome: 'no_rule_match', autocompleteOff, isSensitive: false };
}

function gformsNode(overrides = {}) {
  return {
    webDomain: 'docs.google.com',
    activityComponent: 'com.android.chrome/org.chromium.chrome.browser.ChromeTabbedActivity',
    formName: 'mG61Hd',
    formId: '',
    formChildCount: 10,
    formAutofillId: 'form@1',
    autofillId: 'input@1',
    autofillHints: ['off'],
    htmlAttrs: {
      label: 'Your answer',
      'computed-autofill-hints': 'UNKNOWN_TYPE',
      'ua-autofill-hints': '',
    },
    ...overrides,
  };
}

test('AutofillFieldMatcher.kt & ElivoAutofillService.kt enforce exact docs.google.com exception, opt-out restoration, and safe hint cache', () => {
  const kt = fs.readFileSync(matcherKtPath, 'utf8');
  const serviceKt = fs.readFileSync(serviceKtPath, 'utf8');

  // Exact Google Forms exception (docs.google.com + <form name="mG61Hd">) + global opt-out restoration
  assert.match(kt, /GOOGLE_FORMS_DOMAIN = "docs\.google\.com"/);
  assert.match(kt, /GOOGLE_FORMS_FORM_NAME = "mG61Hd"/);
  assert.match(kt, /GOOGLE_FORMS_PATH_REGEX = Regex\(/);
  assert.match(kt, /internal fun isExactGoogleFormsDomain\(/);
  assert.match(kt, /private fun isGoogleFormsFormContext\(/);
  assert.match(kt, /formName == GOOGLE_FORMS_FORM_NAME/);
  assert.match(kt, /internal fun classifyChromeUrlBar\(/);
  assert.match(kt, /equals\(GOOGLE_FORMS_DOMAIN, ignoreCase = true\)/);
  assert.match(kt, /else if \(autocompleteOff && !isGoogleForms\)[\s\S]*outcome = "opted_out"/);

  // Cache constants, bounds, monotonic clock, and metadata-null clearing
  assert.match(kt, /HINT_CACHE_TTL_MS = 5L \* 60L \* 1000L/);
  assert.match(kt, /MAX_HINT_CACHE_ENTRIES = 64/);
  assert.match(kt, /LinkedHashMap<HintCacheKey, HintCacheEntry>/);
  assert.match(kt, /override fun removeEldestEntry/);
  assert.match(kt, /SystemClock\.elapsedRealtime\(\)/);
  assert.match(kt, /fun clearHintCache\(reason: String = "manual"\)/);
  assert.match(serviceKt, /if \(metadata == null\) \{[\s\S]*AutofillFieldMatcher\.clearHintCache\(reason = "missing_metadata"\)/);

  // Cache diagnostics (no profile values or disk persistence)
  for (const marker of ['HintCache: CLEAR', ': STORE ', ': HIT ', ': MISS ', ': EXPIRED ', ': REJECT ', 'formIdStableMatch=', 'priorEntriesForForm=', 'insufficient_form_context']) {
    assert.ok(kt.includes(marker), `missing cache diagnostic marker: ${marker}`);
  }
  assert.doesNotMatch(kt, /SharedPreferences|openFileOutput|autofillValue/);

  // Security & sensitive-field routing unchanged
  assert.match(kt, /AutofillCryptoStore\.isSensitiveCanonicalField\(/);
  assert.match(kt, /hasConflictingSecurityHint\(node\)/);
  assert.match(serviceKt, /val sensitiveMetaSet = metadata\.sensitiveCanonicalFields\.toSet\(\)/);
  assert.match(serviceKt, /ElivoAutofillAuthActivity/);
});

test('restores opted_out blocking on non-Google domains and allows only exact docs.google.com', () => {
  for (const domain of ['localhost', 'example.com', 'docs.google.com.evil.com', 'sub.docs.google.com', 'accounts.google.com', '']) {
    assert.deepEqual(
      evaluateNode({
        webDomain: domain,
        autofillHints: ['off'],
        htmlAttrs: { name: 'f3', id: 'f3', 'computed-autofill-hints': 'PHONE_HOME_CITY_AND_NUMBER', 'ua-autofill-hints': 'PHONE_HOME_CITY_AND_NUMBER' },
      }),
      { outcome: 'opted_out', autocompleteOff: true, isSensitive: false },
      `expected opted_out for domain=${domain}`,
    );
  }

  for (const domain of ['docs.google.com', 'DOCS.GOOGLE.COM']) {
    assert.equal(
      evaluateNode(gformsNode({
        webDomain: domain,
        htmlAttrs: { label: 'Your answer', 'computed-autofill-hints': 'NAME_FULL', 'ua-autofill-hints': 'NAME_FULL' },
      })).outcome,
      'matched:full_name',
    );
  }

  // Non-Forms pages on docs.google.com (Docs/Sheets/Slides) lack <form name="mG61Hd"> -> remain opted_out
  for (const nonFormsFormName of ['', 'docs_editor', 'sheets_form', 'slides_input']) {
    assert.deepEqual(
      evaluateNode(gformsNode({
        webDomain: 'docs.google.com',
        formName: nonFormsFormName,
        htmlAttrs: { label: 'Full name', 'computed-autofill-hints': 'NAME_FULL' },
      })),
      { outcome: 'opted_out', autocompleteOff: true, isSensitive: false },
      `expected opted_out for docs.google.com formName=${nonFormsFormName}`,
    );
  }

  // Third-party host spoofing <form name="mG61Hd"> -> still opted_out
  assert.deepEqual(
    evaluateNode(gformsNode({
      webDomain: 'evil.example',
      formName: 'mG61Hd',
      htmlAttrs: { label: 'Full name', 'computed-autofill-hints': 'NAME_FULL' },
    })),
    { outcome: 'opted_out', autocompleteOff: true, isSensitive: false },
  );

  // Absent and on autocomplete still work normally on non-Google domains
  assert.equal(
    evaluateNode({ webDomain: 'localhost', autofillHints: [], htmlAttrs: { name: 'f1', 'computed-autofill-hints': 'NAME_FULL' } }).outcome,
    'matched:full_name',
  );
  assert.equal(
    evaluateNode({ webDomain: 'localhost', autofillHints: ['on'], htmlAttrs: { name: 'f2', 'computed-autofill-hints': 'EMAIL_ADDRESS' } }).outcome,
    'matched:email',
  );
});

test('replays ChromeMeta lines from captured fresh-autofill.log with localhost f3 as opted_out', () => {
  assert.ok(fs.existsSync(freshLogPath), 'fresh-autofill.log should exist');
  const lines = fs.readFileSync(freshLogPath, 'utf8').split(/\r?\n/);
  const re = /ChromeMeta\[input#(\d+):[^\]]+\] autofillHints=\[([^\]]*)\] autocomplete=([^ ]+) label='[^']*' ua-autofill-hints='([^']*)' computed-autofill-hints='([^']*)'/;

  const seen = [];
  for (const line of lines) {
    const m = line.match(re);
    if (!m) continue;
    const hints = m[2] ? m[2].split(',').map(s => s.trim()).filter(Boolean) : [];
    const result = evaluateNode({
      webDomain: 'localhost',
      autofillHints: hints,
      htmlAttrs: {
        'ua-autofill-hints': m[4],
        'computed-autofill-hints': m[5],
      },
    });
    seen.push([Number(m[1]), result.outcome, result.autocompleteOff]);
  }

  assert.ok(seen.length >= 6, `expected >= 6 ChromeMeta entries across requests, got ${seen.length}`);
  assert.deepEqual(seen.slice(0, 3), [
    [1, 'matched:full_name', false],
    [2, 'matched:email', false],
    [3, 'opted_out', true],
  ]);
  assert.deepEqual(seen.slice(3, 6), [
    [1, 'matched:full_name', false],
    [2, 'matched:email', false],
    [3, 'opted_out', true],
  ]);
});

test('Google Forms label fallback rejects generic placeholders and matches descriptive labels', () => {
  for (const generic of ['', '   ', 'Your answer', 'Your answer *', 'Short answer text', 'Long answer text', 'Answer', 'Untitled question', 'Question', 'Other', '?']) {
    assert.equal(
      evaluateNode(gformsNode({ htmlAttrs: { label: generic, 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome,
      'no_rule_match',
      `expected generic label rejected: ${JSON.stringify(generic)}`,
    );
  }

  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'Full name', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'matched:full_name');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'Full name *', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'matched:full_name');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'Email address', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'matched:email');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'Phone number', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'matched:phone');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'City', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'matched:city');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'Postal code', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'matched:postal_code');

  // Sensitive fields remain marked sensitive for device-auth gating
  const pan = evaluateNode(gformsNode({ htmlAttrs: { label: 'PAN number', 'computed-autofill-hints': 'UNKNOWN_TYPE' } }));
  assert.deepEqual({ outcome: pan.outcome, isSensitive: pan.isSensitive }, { outcome: 'matched:pan_number', isSensitive: true });
  const aadhaar = evaluateNode(gformsNode({ htmlAttrs: { label: 'Aadhaar number *', 'computed-autofill-hints': 'UNKNOWN_TYPE' } }));
  assert.deepEqual({ outcome: aadhaar.outcome, isSensitive: aadhaar.isSensitive }, { outcome: 'matched:aadhaar_number', isSensitive: true });

  // Excluded and unsafe labels are blocked on Google Forms too
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'Enter your password', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'excluded');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'Verification code', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'excluded');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'Work phone', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'no_rule_match');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'Address line 2', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'no_rule_match');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { label: 'Voicemail email', 'computed-autofill-hints': 'UNKNOWN_TYPE' } })).outcome, 'no_rule_match');

  // Non-Google domains do NOT use HtmlInfo label fallback
  assert.equal(
    evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { label: 'Full name', 'computed-autofill-hints': 'UNKNOWN_TYPE' } }).outcome,
    'no_rule_match',
  );
});

test('Google Forms hint cache handles hit, miss, expiry, capacity, form context, and clear', () => {
  const cache = createHintCache();

  // Request 7828-like: semantic hints populate cache
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@1', htmlAttrs: { label: 'Your answer', 'computed-autofill-hints': 'NAME_FULL' } }), { cache, nowMs: 1000 }).outcome, 'matched:full_name');
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@2', htmlAttrs: { label: 'Your answer', 'computed-autofill-hints': 'EMAIL_ADDRESS' } }), { cache, nowMs: 1000 }).outcome, 'matched:email');
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@3', htmlAttrs: { label: 'Your answer', 'computed-autofill-hints': 'ADDRESS_HOME_CITY' } }), { cache, nowMs: 1000 }).outcome, 'matched:city');
  assert.equal(cache.size(), 3);

  // Request 7830-like (14s later): UNKNOWN_TYPE hits cache for same AutofillId & form context
  const hit = evaluateNode(gformsNode({ autofillId: 'in@1' }), { cache, nowMs: 15000 });
  assert.equal(hit.outcome, 'matched:full_name');
  assert.equal(hit.source, 'gforms_cache');

  // Different AutofillId misses (no positional guessing)
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@99' }), { cache, nowMs: 15000 }).outcome, 'no_rule_match');

  // Different form context (childCount / formAutofillId) misses; non-Google-Forms formName stays opted_out
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@1', formChildCount: 8 }), { cache, nowMs: 15000 }).outcome, 'no_rule_match');
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@1', formAutofillId: 'form@2' }), { cache, nowMs: 15000 }).outcome, 'no_rule_match');
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@1', formName: 'otherForm' }), { cache, nowMs: 15000 }).outcome, 'opted_out');
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@1', formName: '', formId: '' }), { cache, nowMs: 15000 }).outcome, 'opted_out');

  // Missing activityComponent on a Google Form rejects cache lookup safely
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@1', activityComponent: '' }), { cache, nowMs: 15000 }).outcome, 'no_rule_match');
  assert.ok(cache.logs.includes('REJECT:insufficient_form_context'));

  // TTL expiry at exactly 5 minutes
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@2' }), { cache, nowMs: 1000 + HINT_CACHE_TTL_MS }).outcome, 'no_rule_match');
  assert.ok(cache.logs.includes('EXPIRED'));

  // Clear when metadata becomes null
  cache.clear('missing_metadata');
  assert.equal(cache.size(), 0);
  assert.equal(evaluateNode(gformsNode({ autofillId: 'in@1' }), { cache, nowMs: 15000 }).outcome, 'no_rule_match');

  // Capacity bound at 64 entries (oldest evicted)
  for (let i = 0; i < 70; i++) {
    evaluateNode(gformsNode({ autofillId: `cap@${i}`, htmlAttrs: { label: 'Your answer', 'computed-autofill-hints': 'NAME_FULL' } }), { cache, nowMs: 20000 + i });
  }
  assert.equal(cache.size(), MAX_HINT_CACHE_ENTRIES);
  assert.equal(evaluateNode(gformsNode({ autofillId: 'cap@0' }), { cache, nowMs: 21000 }).outcome, 'no_rule_match');
  assert.equal(evaluateNode(gformsNode({ autofillId: 'cap@69' }), { cache, nowMs: 21000 }).outcome, 'matched:full_name');
});

test('conflicting security hints and exclusions block and evict cached entries', () => {
  const scenarios = [
    { name: 'password computed hint', node: { htmlAttrs: { label: 'Your answer', 'computed-autofill-hints': 'PASSWORD' } }, expected: 'no_rule_match' },
    { name: 'ua OTP hint', node: { htmlAttrs: { label: 'Your answer', 'computed-autofill-hints': 'UNKNOWN_TYPE', 'ua-autofill-hints': 'ONE_TIME_CODE' } }, expected: 'no_rule_match' },
    { name: 'mixed multi-token password hint', node: { htmlAttrs: { label: 'Your answer', 'computed-autofill-hints': 'NAME_FULL,PASSWORD' } }, expected: 'no_rule_match' },
    { name: 'credit card autocomplete', node: { autofillHints: ['off', 'cc-number'] }, expected: 'no_rule_match' },
    { name: 'otp field name', node: { htmlAttrs: { name: 'otp', label: 'Your answer', 'computed-autofill-hints': 'UNKNOWN_TYPE' } }, expected: 'excluded' },
    { name: 'password label', node: { htmlAttrs: { label: 'Password', 'computed-autofill-hints': 'UNKNOWN_TYPE' } }, expected: 'excluded' },
  ];

  for (const s of scenarios) {
    const cache = createHintCache();
    assert.equal(
      evaluateNode(gformsNode({ autofillId: 'sec@1', htmlAttrs: { label: 'Your answer', 'computed-autofill-hints': 'NAME_FULL' } }), { cache, nowMs: 1000 }).outcome,
      'matched:full_name',
    );
    assert.equal(
      evaluateNode(gformsNode({ autofillId: 'sec@1', ...s.node }), { cache, nowMs: 2000 }).outcome,
      s.expected,
      s.name,
    );
    // Entry must also have been evicted so a clean UNKNOWN_TYPE retry misses
    assert.equal(
      evaluateNode(gformsNode({ autofillId: 'sec@1' }), { cache, nowMs: 3000 }).outcome,
      'no_rule_match',
      `${s.name} should evict cache`,
    );
  }
});

test('supports allowlist tokens, ua fallback only when computed missing/blank/UNKNOWN_TYPE, and safety exclusions', () => {
  for (const [token, expected] of Object.entries(CHROME_ALLOWLIST)) {
    assert.equal(evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { 'computed-autofill-hints': token } }).outcome, `matched:${expected}`);
  }

  assert.equal(evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { 'ua-autofill-hints': 'EMAIL_ADDRESS' } }).outcome, 'matched:email');
  assert.equal(evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { 'computed-autofill-hints': '   ', 'ua-autofill-hints': 'NAME_FULL' } }).outcome, 'matched:full_name');
  assert.equal(evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { 'computed-autofill-hints': 'UNKNOWN_TYPE', 'ua-autofill-hints': 'ADDRESS_HOME_CITY' } }).outcome, 'matched:city');

  assert.equal(evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { 'computed-autofill-hints': 'NAME_FIRST', 'ua-autofill-hints': 'NAME_FULL' } }).outcome, 'no_rule_match');
  assert.equal(evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { 'computed-autofill-hints': 'NO_SERVER_DATA', 'ua-autofill-hints': 'EMAIL_ADDRESS' } }).outcome, 'no_rule_match');

  for (const blocked of ['PASSWORD', 'CREDIT_CARD_NUMBER', 'ONE_TIME_CODE', 'UPI_VPA', 'IBAN_VALUE', 'NAME_FIRST', 'NAME_LAST', 'ADDRESS_HOME_LINE2', 'UNKNOWN_TYPE', 'NO_SERVER_DATA', 'NAME_FULL,EMAIL_ADDRESS']) {
    assert.equal(evaluateNode(gformsNode({ htmlAttrs: { 'computed-autofill-hints': blocked } })).outcome, 'no_rule_match', blocked);
  }

  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { name: 'password', 'computed-autofill-hints': 'NAME_FULL' } })).outcome, 'excluded');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { name: 'otp', 'computed-autofill-hints': 'PHONE_HOME_CITY_AND_NUMBER' } })).outcome, 'excluded');
  assert.equal(evaluateNode(gformsNode({ htmlAttrs: { name: 'credit_card_number', 'computed-autofill-hints': 'PHONE_HOME_CITY_AND_NUMBER' } })).outcome, 'excluded');

  assert.equal(evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { name: 'work_phone', 'computed-autofill-hints': 'PHONE_HOME_CITY_AND_NUMBER' } }).outcome, 'no_rule_match');
  assert.equal(evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { name: 'fax', 'computed-autofill-hints': 'PHONE_HOME_WHOLE_NUMBER' } }).outcome, 'no_rule_match');
  assert.equal(evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { name: 'voicemail', 'computed-autofill-hints': 'EMAIL_ADDRESS' } }).outcome, 'no_rule_match');
  assert.equal(evaluateNode({ webDomain: 'example.com', autofillHints: [], htmlAttrs: { name: 'address2', 'computed-autofill-hints': 'ADDRESS_HOME_LINE1' } }).outcome, 'no_rule_match');
});
