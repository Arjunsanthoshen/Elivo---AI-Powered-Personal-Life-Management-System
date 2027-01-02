/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const probeKtPath = path.join(
  root,
  'modules/elivo-autofill/android/src/main/java/com/elivo/autofill/probe/ElivoAccessibilityProbeService.kt',
);
const probeLogPath = path.join(root, 'google-forms-a11y-probe.log');

/**
 * Mirrors GoogleFormsLabelMapper in ElivoAccessibilityProbeService.kt for fast
 * local regression checks against real captured Chrome trees and edge cases.
 * (Kotlin compilation itself still requires Gradle/Android/EAS because
 * kotlinc/java are unavailable in this environment.)
 */
const EXCLUDED_LABELS = new Set([
  'your answer',
  'required',
  'not shared',
  'draft saved',
  'switch account',
  'clear form',
  'submit',
  'contact form owner',
  'terms of service',
  'privacy policy',
  'report',
  'forms',
  'never submit passwords through google forms.',
  'does this form look suspicious?',
  'this content is neither created nor endorsed by google.',
  'this content is neither created nor endorsed by google. -',
]);

const REQUIRED_MARKER_TEXT = '*';
const VERTICAL_OVERLAP_TOLERANCE_PX = 8;
const MIN_MAX_VERTICAL_GAP_PX = 350;
const MAX_GAP_INPUT_HEIGHT_MULTIPLIER = 4;
const AMBIGUOUS_PRECEDING_GAP_PX = 160;
const MAX_MARKER_HORIZONTAL_GAP_PX = 100;
const MAX_MARKER_WRAPPED_VERTICAL_GAP_PX = 48;
const CHROME_VIEW_ID_PREFIX = 'com.android.chrome:id/';
const LETTER_REGEX = /[A-Za-z]/;
const EMAIL_REGEX = /\S+@\S+\.\S+/;

function hasPositiveArea(n) {
  return n.right > n.left && n.bottom > n.top;
}

function isMeaningfulLabelText(raw) {
  const text = (raw || '').trim();
  if (text.length < 2 || text.length > 80) return false;
  if (!LETTER_REGEX.test(text)) return false;
  if (EMAIL_REGEX.test(text)) return false;
  if (EXCLUDED_LABELS.has(text.toLowerCase())) return false;
  if (text.endsWith('.') && text.split(/\s+/).length >= 6) return false;
  return true;
}

function isCandidateEditableInput(n) {
  if (!n.insideWebView) return false;
  if (!n.isEditable || n.isPassword) return false;
  if (!n.className.includes('EditText')) return false;
  if (n.viewId.startsWith(CHROME_VIEW_ID_PREFIX)) return false;
  return n.isVisible && hasPositiveArea(n);
}

function isValidWebViewTextView(n) {
  if (!n.insideWebView) return false;
  if (n.isEditable || n.isPassword) return false;
  if (n.className !== 'android.widget.TextView') return false;
  if (n.viewId.startsWith(CHROME_VIEW_ID_PREFIX)) return false;
  return n.isVisible && hasPositiveArea(n);
}

function isCandidateLabelTextView(n) {
  if (!isValidWebViewTextView(n)) return false;
  return isMeaningfulLabelText(n.safeText);
}

function isCandidateRequiredMarker(n) {
  if (!isValidWebViewTextView(n)) return false;
  return (n.safeText || '').trim() === REQUIRED_MARKER_TEXT;
}

function isMarkerAssociatedWithLabel(marker, label) {
  const labelHeight = label.bottom - label.top;
  const hasVerticalOverlap = Math.min(marker.bottom, label.bottom) > Math.max(marker.top, label.top);
  if (hasVerticalOverlap) {
    const maxHorizontalGap = Math.max(MAX_MARKER_HORIZONTAL_GAP_PX, labelHeight * 2);
    const gapAfterLabel = marker.left - label.right;
    return gapAfterLabel >= -VERTICAL_OVERLAP_TOLERANCE_PX && gapAfterLabel <= maxHorizontalGap;
  }
  const wrappedGap = marker.top - label.bottom;
  const maxWrappedGap = Math.max(MAX_MARKER_WRAPPED_VERTICAL_GAP_PX, labelHeight);
  const hasHorizontalOverlap = Math.min(marker.right, label.right) > Math.max(marker.left, label.left);
  return wrappedGap >= -VERTICAL_OVERLAP_TOLERANCE_PX &&
    wrappedGap <= maxWrappedGap &&
    hasHorizontalOverlap;
}

function hasValidLabelAboveInputBounds(label, input) {
  if (label.top >= input.top) return false;
  if (label.bottom > input.top + VERTICAL_OVERLAP_TOLERANCE_PX) return false;
  const inputHeight = input.bottom - input.top;
  const maxGap = Math.max(MIN_MAX_VERTICAL_GAP_PX, inputHeight * MAX_GAP_INPUT_HEIGHT_MULTIPLIER);
  if (input.top - label.bottom > maxGap) return false;
  return Math.min(label.right, input.right) > Math.max(label.left, input.left);
}

function hasAmbiguousPrecedingLabel(label, siblings, input) {
  const before = siblings.find(s => s.childIndex === label.childIndex - 1);
  if (!before) return false;
  if (!isCandidateLabelTextView(before)) return false;
  if (before.top >= label.top) return false;
  if (before.bottom > label.top + VERTICAL_OVERLAP_TOLERANCE_PX) return false;
  if (label.top - before.bottom > AMBIGUOUS_PRECEDING_GAP_PX) return false;
  return Math.min(before.right, input.right) > Math.max(before.left, input.left);
}

function evaluateMappings(snapshots) {
  const byParent = new Map();
  for (const s of snapshots) {
    if (!byParent.has(s.parentId)) byParent.set(s.parentId, []);
    byParent.get(s.parentId).push(s);
  }
  const usedLabelIds = new Set();
  const decisions = [];

  for (const node of snapshots) {
    if (!isCandidateEditableInput(node)) continue;
    const siblings = byParent.get(node.parentId) || [];
    const prevMatches = siblings.filter(s => s.childIndex === node.childIndex - 1);
    if (prevMatches.length !== 1) {
      decisions.push({
        type: 'unmapped',
        inputId: node.nodeId,
        reason: prevMatches.length === 0 ? 'no_preceding_sibling' : 'ambiguous_sibling_index',
      });
      continue;
    }
    const prev = prevMatches[0];
    let candidateLabel;
    let requiredMarker = null;

    if (isCandidateLabelTextView(prev)) {
      candidateLabel = prev;
    } else if (isCandidateRequiredMarker(prev)) {
      const labelMatches = siblings.filter(s => s.childIndex === node.childIndex - 2);
      if (labelMatches.length !== 1) {
        decisions.push({
          type: 'unmapped',
          inputId: node.nodeId,
          reason: labelMatches.length === 0 ? 'no_preceding_label_before_marker' : 'ambiguous_sibling_index',
        });
        continue;
      }
      candidateLabel = labelMatches[0];
      if (!isCandidateLabelTextView(candidateLabel)) {
        decisions.push({ type: 'unmapped', inputId: node.nodeId, reason: 'preceding_sibling_not_label' });
        continue;
      }
      requiredMarker = prev;
    } else {
      decisions.push({ type: 'unmapped', inputId: node.nodeId, reason: 'preceding_sibling_not_label' });
      continue;
    }

    if (usedLabelIds.has(candidateLabel.nodeId)) {
      decisions.push({ type: 'unmapped', inputId: node.nodeId, reason: 'label_already_used' });
      continue;
    }
    if (!hasValidLabelAboveInputBounds(candidateLabel, node)) {
      decisions.push({ type: 'unmapped', inputId: node.nodeId, reason: 'invalid_relative_bounds' });
      continue;
    }
    if (requiredMarker && (
      !hasValidLabelAboveInputBounds(requiredMarker, node) ||
      !isMarkerAssociatedWithLabel(requiredMarker, candidateLabel)
    )) {
      decisions.push({ type: 'unmapped', inputId: node.nodeId, reason: 'invalid_marker_bounds' });
      continue;
    }
    if (hasAmbiguousPrecedingLabel(candidateLabel, siblings, node)) {
      decisions.push({ type: 'unmapped', inputId: node.nodeId, reason: 'ambiguous_multiple_labels' });
      continue;
    }
    usedLabelIds.add(candidateLabel.nodeId);
    decisions.push({
      type: 'mapped',
      label: candidateLabel.safeText,
      labelId: candidateLabel.nodeId,
      inputId: node.nodeId,
      confidence: 'high',
    });
  }
  return decisions;
}

function makeNode(overrides) {
  return {
    nodeId: 0,
    parentId: 12,
    childIndex: 0,
    depth: 11,
    className: 'android.widget.TextView',
    viewId: '',
    isEditable: false,
    isPassword: false,
    isVisible: true,
    insideWebView: true,
    left: 142,
    top: 500,
    right: 400,
    bottom: 566,
    safeText: '',
    ...overrides,
  };
}

function parseDumpFromLog(dumpNumber) {
  const raw = fs.readFileSync(probeLogPath, 'utf8');
  const startMarker = `=== DUMP #${dumpNumber} START`;
  const endMarker = `=== DUMP #${dumpNumber} SUMMARY`;
  const lines = raw.split(/\r?\n/);
  let inside = false;
  const nodes = [];
  const lineRe =
    /Node\[d=\d+ id=(\d+) p=(-?\d+) idx=(\d+) depth=(\d+)\] cls=([^ ]*) pkg=[^ ]* viewId='([^']*)' editable=(true|false) pwd=(true|false) vis=(true|false).*?bounds=\[(\d+),(\d+),(\d+),(\d+)\].*?text=(<skipped_editable>|'(.*)')$/;

  for (const line of lines) {
    if (line.includes(startMarker)) {
      inside = true;
      continue;
    }
    if (inside && line.includes(endMarker)) break;
    if (!inside || !line.includes('Node[')) continue;
    const m = line.match(lineRe);
    if (!m) continue;
    nodes.push({
      nodeId: Number(m[1]),
      parentId: Number(m[2]),
      childIndex: Number(m[3]),
      depth: Number(m[4]),
      className: m[5],
      viewId: m[6],
      isEditable: m[7] === 'true',
      isPassword: m[8] === 'true',
      isVisible: m[9] === 'true',
      left: Number(m[10]),
      top: Number(m[11]),
      right: Number(m[12]),
      bottom: Number(m[13]),
      safeText: m[14] === '<skipped_editable>' ? '' : m[15],
      insideWebView: false,
    });
  }

  const byId = new Map(nodes.map(n => [n.nodeId, n]));
  for (const n of nodes) {
    let cur = byId.get(n.parentId);
    while (cur) {
      if (cur.className === 'android.webkit.WebView') {
        n.insideWebView = true;
        break;
      }
      cur = byId.get(cur.parentId);
    }
  }
  return nodes;
}

test('ElivoAccessibilityProbeService keeps read-only privacy guards and exact log format', () => {
  const kt = fs.readFileSync(probeKtPath, 'utf8');

  assert.match(kt, /LABEL_INPUT_MAPPING label=\\"\$\{escapeLogValue\(m\.label\)\}\\"/);
  assert.match(kt, /inputId=\$\{m\.inputId\} confidence=\$\{m\.confidence\}/);
  assert.match(kt, /safeNonEditableText = ""/);
  assert.doesNotMatch(kt, /ACTION_CLICK|autofillValue/);
  // performGlobalAction is allowed solely to dismiss the Quick Settings shade.
  assert.equal((kt.match(/performGlobalAction\(/g) || []).length, 1);
  assert.match(kt, /performGlobalAction\(GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE\)/);
  // performAction is allowed solely inside fillSingleNodeWithSetText (ACTION_SET_TEXT + optional ACTION_FOCUS retry)
  // and scrollChromeFormForward (ACTION_SCROLL_FORWARD).
  assert.match(kt, /fun fillSingleNodeWithSetText[\s\S]*node\.performAction\(AccessibilityNodeInfo\.ACTION_SET_TEXT/);
  assert.match(kt, /fun scrollChromeFormForward[\s\S]*target\.performAction\(AccessibilityNodeInfo\.ACTION_SCROLL_FORWARD\)/);
  assert.equal((kt.match(/performAction\(/g) || []).length, 4);
  assert.match(kt, /if \(!node\.insideWebView\) return false/);
  assert.match(kt, /if \(!node\.isEditable \|\| node\.isPassword\) return false/);
  assert.match(kt, /if \(!node\.isVisible \|\| !node\.hasPositiveArea\) return false/);
  assert.match(kt, /mapped=\$mappedCount/);
});

test('maps valid sibling pair and ignores unrelated boilerplate, descriptions, emails, and chrome UI', () => {
  const nodes = [
    makeNode({ nodeId: 13, childIndex: 0, safeText: 'Form to test browser autofill capabilities with standard and personal fields.', top: 100, bottom: 160 }),
    makeNode({ nodeId: 15, childIndex: 1, safeText: 'user@example.com', top: 200, bottom: 260 }),
    makeNode({ nodeId: 20, childIndex: 2, safeText: 'Not shared', top: 300, bottom: 360 }),
    makeNode({ nodeId: 21, childIndex: 3, safeText: 'Full name', top: 500, bottom: 566, right: 376 }),
    makeNode({ nodeId: 22, childIndex: 4, className: 'android.widget.EditText', isEditable: true, top: 669, bottom: 755, right: 1097 }),
    makeNode({ nodeId: 23, childIndex: 5, safeText: 'Your answer', top: 820, bottom: 880 }),
    makeNode({ nodeId: 24, childIndex: 6, className: 'android.widget.EditText', isEditable: true, top: 960, bottom: 1040, right: 1097 }),
    makeNode({ nodeId: 65, parentId: 60, childIndex: 2, className: 'android.widget.EditText', viewId: 'com.android.chrome:id/url_bar', isEditable: true, insideWebView: false, top: 130, bottom: 312, right: 739 }),
  ];

  const decisions = evaluateMappings(nodes);
  assert.deepEqual(decisions, [
    { type: 'mapped', label: 'Full name', labelId: 21, inputId: 22, confidence: 'high' },
    { type: 'unmapped', inputId: 24, reason: 'preceding_sibling_not_label' },
  ]);
});

test('excludes invisible nodes, zero-area nodes, password fields, and different-parent pairs', () => {
  const nodes = [
    // Invisible label
    makeNode({ nodeId: 1, childIndex: 0, safeText: 'City', isVisible: false, top: 400, bottom: 460 }),
    makeNode({ nodeId: 2, childIndex: 1, className: 'android.widget.EditText', isEditable: true, top: 560, bottom: 640, right: 1097 }),
    // Zero-height label
    makeNode({ nodeId: 3, childIndex: 2, safeText: 'State', top: 700, bottom: 700 }),
    makeNode({ nodeId: 4, childIndex: 3, className: 'android.widget.EditText', isEditable: true, top: 800, bottom: 880, right: 1097 }),
    // Invisible input (skipped before decision list)
    makeNode({ nodeId: 5, childIndex: 4, safeText: 'Country', top: 900, bottom: 960 }),
    makeNode({ nodeId: 6, childIndex: 5, className: 'android.widget.EditText', isEditable: true, isVisible: false, top: 1060, bottom: 1140, right: 1097 }),
    // Password input (skipped)
    makeNode({ nodeId: 7, childIndex: 6, safeText: 'Secret code', top: 1200, bottom: 1260 }),
    makeNode({ nodeId: 8, childIndex: 7, className: 'android.widget.EditText', isEditable: true, isPassword: true, top: 1360, bottom: 1440, right: 1097 }),
    // Different parent (must not pair)
    makeNode({ nodeId: 9, parentId: 99, childIndex: 0, safeText: 'Email', top: 1500, bottom: 1560 }),
    makeNode({ nodeId: 10, parentId: 100, childIndex: 1, className: 'android.widget.EditText', isEditable: true, top: 1660, bottom: 1740, right: 1097 }),
  ];

  const decisions = evaluateMappings(nodes);
  assert.deepEqual(decisions, [
    { type: 'unmapped', inputId: 2, reason: 'preceding_sibling_not_label' },
    { type: 'unmapped', inputId: 4, reason: 'preceding_sibling_not_label' },
    { type: 'unmapped', inputId: 10, reason: 'no_preceding_sibling' },
  ]);
});

test('rejects invalid bounds and ambiguous consecutive labels', () => {
  const nodes = [
    // Label below input
    makeNode({ nodeId: 1, childIndex: 0, safeText: 'Phone', top: 800, bottom: 860 }),
    makeNode({ nodeId: 2, childIndex: 1, className: 'android.widget.EditText', isEditable: true, top: 600, bottom: 680, right: 1097 }),
    // No horizontal overlap
    makeNode({ nodeId: 3, childIndex: 2, safeText: 'ZIP code', left: 50, right: 200, top: 900, bottom: 960 }),
    makeNode({ nodeId: 4, childIndex: 3, className: 'android.widget.EditText', isEditable: true, left: 500, right: 1097, top: 1050, bottom: 1130 }),
    // Two meaningful TextViews tightly stacked above one input (ambiguous)
    makeNode({ nodeId: 5, childIndex: 4, safeText: 'Contact section', top: 1200, bottom: 1260, right: 500 }),
    makeNode({ nodeId: 6, childIndex: 5, safeText: 'Primary phone', top: 1300, bottom: 1360, right: 500 }),
    makeNode({ nodeId: 7, childIndex: 6, className: 'android.widget.EditText', isEditable: true, top: 1460, bottom: 1540, right: 1097 }),
    // Duplicate childIndex (ambiguous)
    makeNode({ nodeId: 8, childIndex: 7, safeText: 'City', top: 1600, bottom: 1660 }),
    makeNode({ nodeId: 9, childIndex: 7, safeText: 'Town', top: 1600, bottom: 1660 }),
    makeNode({ nodeId: 10, childIndex: 8, className: 'android.widget.EditText', isEditable: true, top: 1760, bottom: 1840, right: 1097 }),
  ];

  const decisions = evaluateMappings(nodes);
  assert.deepEqual(decisions, [
    { type: 'unmapped', inputId: 2, reason: 'invalid_relative_bounds' },
    { type: 'unmapped', inputId: 4, reason: 'invalid_relative_bounds' },
    { type: 'unmapped', inputId: 7, reason: 'ambiguous_multiple_labels' },
    { type: 'unmapped', inputId: 10, reason: 'ambiguous_sibling_index' },
  ]);
});

test('handles standalone required marker (*) fallback safely and rejects invalid or ambiguous cases', () => {
  const nodes = [
    // Valid Layout Test 2 case: Full name (idx=7) -> * (idx=8) -> EditText (inputId=23, idx=9)
    makeNode({ nodeId: 21, childIndex: 7, safeText: 'Full name', left: 122, right: 376, top: 500, bottom: 566 }),
    makeNode({ nodeId: 22, childIndex: 8, safeText: '*', left: 388, right: 416, top: 500, bottom: 566 }),
    makeNode({ nodeId: 23, childIndex: 9, className: 'android.widget.EditText', isEditable: true, left: 122, right: 1077, top: 669, bottom: 755 }),

    // Normal Email -> EditText remains unchanged
    makeNode({ nodeId: 24, childIndex: 10, safeText: 'Email', left: 122, right: 257, top: 900, bottom: 966 }),
    makeNode({ nodeId: 25, childIndex: 11, className: 'android.widget.EditText', isEditable: true, left: 122, right: 1077, top: 1069, bottom: 1155 }),

    // Description -> EditText must not map
    makeNode({ nodeId: 26, childIndex: 12, safeText: 'Form to test browser autofill capabilities with standard and personal fields.', left: 122, right: 1004, top: 1300, bottom: 1420 }),
    makeNode({ nodeId: 27, childIndex: 13, className: 'android.widget.EditText', isEditable: true, left: 122, right: 1077, top: 1500, bottom: 1586 }),

    // Multiple intervening nodes (label -> * -> * -> EditText) must reject
    makeNode({ nodeId: 28, childIndex: 14, safeText: 'Phone number', left: 122, right: 469, top: 1700, bottom: 1766 }),
    makeNode({ nodeId: 29, childIndex: 15, safeText: '*', left: 480, right: 508, top: 1700, bottom: 1766 }),
    makeNode({ nodeId: 30, childIndex: 16, safeText: '*', left: 516, right: 544, top: 1700, bottom: 1766 }),
    makeNode({ nodeId: 31, childIndex: 17, className: 'android.widget.EditText', isEditable: true, left: 122, right: 1077, top: 1869, bottom: 1955 }),

    // Hidden marker -> must reject (do not skip invisible marker)
    makeNode({ nodeId: 32, childIndex: 18, safeText: 'City', left: 122, right: 218, top: 2100, bottom: 2166 }),
    makeNode({ nodeId: 33, childIndex: 19, safeText: '*', isVisible: false, left: 230, right: 258, top: 2100, bottom: 2166 }),
    makeNode({ nodeId: 34, childIndex: 20, className: 'android.widget.EditText', isEditable: true, left: 122, right: 1077, top: 2269, bottom: 2355 }),

    // Hidden label before visible marker -> must reject
    makeNode({ nodeId: 35, childIndex: 21, safeText: 'State', isVisible: false, left: 122, right: 247, top: 2500, bottom: 2566 }),
    makeNode({ nodeId: 36, childIndex: 22, safeText: '*', left: 260, right: 288, top: 2500, bottom: 2566 }),
    makeNode({ nodeId: 37, childIndex: 23, className: 'android.widget.EditText', isEditable: true, left: 122, right: 1077, top: 2669, bottom: 2755 }),

    // Ambiguous adjacent labels before marker -> must reject
    makeNode({ nodeId: 38, childIndex: 24, safeText: 'Identity section', left: 122, right: 480, top: 2900, bottom: 2966 }),
    makeNode({ nodeId: 39, childIndex: 25, safeText: 'PAN number', left: 122, right: 422, top: 3000, bottom: 3066 }),
    makeNode({ nodeId: 40, childIndex: 26, safeText: '*', left: 434, right: 462, top: 3000, bottom: 3066 }),
    makeNode({ nodeId: 41, childIndex: 27, className: 'android.widget.EditText', isEditable: true, left: 122, right: 1077, top: 3169, bottom: 3255 }),

    // Marker geometrically detached from label (belongs elsewhere) -> must reject
    makeNode({ nodeId: 42, childIndex: 28, safeText: 'Country', left: 122, right: 310, top: 3400, bottom: 3466 }),
    makeNode({ nodeId: 43, childIndex: 29, safeText: '*', left: 980, right: 1008, top: 3400, bottom: 3466 }),
    makeNode({ nodeId: 44, childIndex: 30, className: 'android.widget.EditText', isEditable: true, left: 122, right: 1077, top: 3569, bottom: 3655 }),

    // Wrapped marker directly underneath a long label -> valid
    makeNode({ nodeId: 45, childIndex: 31, safeText: 'Residential address line', left: 122, right: 1050, top: 3800, bottom: 3866 }),
    makeNode({ nodeId: 46, childIndex: 32, safeText: '*', left: 122, right: 150, top: 3872, bottom: 3928 }),
    makeNode({ nodeId: 47, childIndex: 33, className: 'android.widget.EditText', isEditable: true, left: 122, right: 1077, top: 4030, bottom: 4116 }),

    // Different parent label before marker -> must reject
    makeNode({ nodeId: 48, parentId: 99, childIndex: 34, safeText: 'Aadhaar number', left: 122, right: 500, top: 4300, bottom: 4366 }),
    makeNode({ nodeId: 49, childIndex: 35, safeText: '*', left: 512, right: 540, top: 4300, bottom: 4366 }),
    makeNode({ nodeId: 50, childIndex: 36, className: 'android.widget.EditText', isEditable: true, left: 122, right: 1077, top: 4469, bottom: 4555 }),
  ];

  const decisions = evaluateMappings(nodes);
  assert.deepEqual(decisions, [
    { type: 'mapped', label: 'Full name', labelId: 21, inputId: 23, confidence: 'high' },
    { type: 'mapped', label: 'Email', labelId: 24, inputId: 25, confidence: 'high' },
    { type: 'unmapped', inputId: 27, reason: 'preceding_sibling_not_label' },
    { type: 'unmapped', inputId: 31, reason: 'preceding_sibling_not_label' },
    { type: 'unmapped', inputId: 34, reason: 'preceding_sibling_not_label' },
    { type: 'unmapped', inputId: 37, reason: 'preceding_sibling_not_label' },
    { type: 'unmapped', inputId: 41, reason: 'ambiguous_multiple_labels' },
    { type: 'unmapped', inputId: 44, reason: 'invalid_marker_bounds' },
    { type: 'mapped', label: 'Residential address line', labelId: 45, inputId: 47, confidence: 'high' },
    { type: 'unmapped', inputId: 50, reason: 'no_preceding_label_before_marker' },
  ]);
});

test('ElivoAccessibilityProbeService keeps required-marker fallback strictly scoped and private', () => {
  const kt = fs.readFileSync(probeKtPath, 'utf8');

  assert.match(kt, /private const val REQUIRED_MARKER_TEXT = "\*"/);
  assert.match(kt, /node\.childIndex - 2/);
  assert.match(kt, /isCandidateRequiredMarker\(prev\)/);
  assert.match(kt, /isMarkerAssociatedWithLabel\(requiredMarker, candidateLabel\)/);
  assert.match(kt, /no_preceding_label_before_marker/);
  assert.match(kt, /invalid_marker_bounds/);
});

test('replays captured google-forms-a11y-probe.log dumps #15 and #24 accurately', () => {
  assert.ok(fs.existsSync(probeLogPath), 'google-forms-a11y-probe.log should exist');

  const dump15 = parseDumpFromLog(15);
  const mapped15 = evaluateMappings(dump15).filter(d => d.type === 'mapped');
  assert.deepEqual(
    mapped15.map(m => ({ label: m.label, inputId: m.inputId, confidence: m.confidence })),
    [
      { label: 'Full name', inputId: 22, confidence: 'high' },
      { label: 'Email', inputId: 24, confidence: 'high' },
    ],
  );

  const dump24 = parseDumpFromLog(24);
  const mapped24 = evaluateMappings(dump24).filter(d => d.type === 'mapped');
  assert.deepEqual(
    mapped24.map(m => ({ label: m.label, inputId: m.inputId, confidence: m.confidence })),
    [
      { label: 'Country', inputId: 33, confidence: 'high' },
      { label: 'PAN number', inputId: 35, confidence: 'high' },
      { label: 'Aadhaar number', inputId: 37, confidence: 'high' },
    ],
  );
});
