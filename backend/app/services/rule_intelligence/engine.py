"""Deterministic, in-process classification and field extraction."""
from collections import defaultdict
from dataclasses import replace
from difflib import SequenceMatcher
from datetime import date
import re

from app.services.text_extraction import ExtractedPage, extract_pages
from .catalog import DOCUMENT_RULES, FIELD_RULES, LAB_ALIASES, DocumentRule, FieldRule
from .models import Analysis, Classification, Conflict, Field, Source
from .normalization import clean, money_parts, normalize

MAX_TEXT_CHARS = 1_000_000
MIN_CLASS_SCORE = 5
MIN_CLASS_MARGIN = 2
COLUMNS = re.compile(r"\s*\|\s*|\t+| {2,}")
SEPARATOR = r"\s*(?::|：|=|\s[-–—]\s)\s*"
SECTION = re.compile(r"^(?:bill(?:ed)? to|ship to|seller|supplier|vendor|merchant|customer|patient|applicant|account holder|doctor|employer|recipient|beneficiary)(?:\s+(?:details|information))?\s*:?$", re.I)
PARTY_FIELDS = {"full_name", "first_name", "last_name", "phone", "email", "address_line", "permanent_address", "current_address", "mailing_address", "city", "district", "state", "postal_code", "country"}


def source(page: ExtractedPage, evidence: str) -> Source:
    return Source(page.page_number, evidence, page.method)


def heading_candidates(line: str) -> tuple[str, ...]:
    """Titles can share a printed row with other columns or form qualifiers."""
    candidates = []
    for part in (line, *COLUMNS.split(line)):
        title = clean(part).strip(" :|")
        if title:
            candidates.append(title)
            # A bounded parenthetical suffix commonly indicates form number,
            # transport class, original/copy or a reporting period.
            bare = re.sub(r"\s+\([^()]{1,32}\)$", "", title)
            if bare != title:
                candidates.append(bare)
    return tuple(dict.fromkeys(candidates))


def corrected_headings(candidates: tuple[str, ...], method: str) -> tuple[str, ...]:
    if method == "digital":
        return ()
    return tuple(re.sub(r"(?<=[A-Za-z])[01](?=[A-Za-z])", lambda m: {"0": "O", "1": "I"}[m[0]], candidate)
                 for candidate in candidates if len(candidate) <= 60)


def score_rules(pages: list[ExtractedPage], rules: tuple[DocumentRule, ...]) -> tuple[dict[str, int], dict[str, tuple[Source, ...]], set[str]]:
    scores: dict[str, int] = {}
    citations: dict[str, tuple[Source, ...]] = {}
    heading_types: set[str] = set()
    prepared = []
    for page in pages:
        lines = []
        for line in page.text.splitlines():
            candidates = heading_candidates(line)
            corrected = corrected_headings(candidates, page.method)
            lines.append((line, candidates, corrected))
        prepared.append((page, lines))
    for rule in rules:
        matches = []
        score = 0
        for indicator in rule.indicators:
            if indicator.heading:
                pattern = re.compile(rf"(?:synthetic |sample |official |copy of )?(?:{indicator.pattern})(?:\s*[-–:]?\s*(?:original|copy|\d{{4}}))?", re.I)
            else:
                pattern = re.compile(rf"(?<!\w)(?:{indicator.pattern})(?!\w)", re.I)
            for page, lines in prepared:
                found = None
                weight = indicator.weight
                for line, candidates, corrected in lines:
                    if indicator.heading:
                        if any(pattern.fullmatch(candidate) for candidate in candidates):
                            found = line
                            break
                        if any(pattern.fullmatch(candidate) for candidate in corrected):
                            found = line
                            weight -= 1
                            break
                    elif pattern.search(line):
                        found = line
                        break
                if found is not None:
                    matches.append(source(page, found))
                    score += weight
                    if indicator.heading:
                        heading_types.add(rule.name)
                    break
        if score:
            scores[rule.name] = score
            citations[rule.name] = tuple(dict.fromkeys(matches))
    return scores, citations, heading_types


def rank_types(scores: dict[str, int], headings: set[str]) -> list[str]:
    ranked = sorted(scores, key=lambda name: -scores[name])
    explicit = [name for name in ranked if name in headings]
    return explicit or ranked


def supported_winner(ranked: list[str], scores: dict[str, int]) -> str | None:
    if not ranked:
        return None
    best = scores[ranked[0]]
    second = scores[ranked[1]] if len(ranked) > 1 else 0
    return ranked[0] if best >= MIN_CLASS_SCORE and best - second >= MIN_CLASS_MARGIN else None


def classification_confidence(winner: str, ranked: list[str], scores: dict[str, int], citations: tuple[Source, ...]) -> float:
    best = scores[winner]
    second = scores[ranked[1]] if len(ranked) > 1 else 0
    confidence = round(min(0.98, 0.52 + best * 0.025 + min(best - second, 8) * 0.025), 2)
    if all(citation.method != "digital" for citation in citations):
        confidence = round(confidence - 0.05, 2)
    return confidence


def classify(pages: list[ExtractedPage], rules: tuple[DocumentRule, ...] = DOCUMENT_RULES) -> Classification:
    scores, citations, headings = score_rules(pages, rules)
    parents = {rule.name for rule in rules if not rule.parent}
    parent_scores = {name: score for name, score in scores.items() if name in parents}
    parent_sources = {name: citations[name] for name in parent_scores}
    parent_headings = headings & parents
    # Take the strongest parent or child evidence instead of summing similar
    # indicators across subtypes. A category with many children cannot win just
    # because it has more rules, and a distinctive subtype title supports its parent.
    for rule in rules:
        if not rule.parent or rule.parent not in parents or rule.name not in scores:
            continue
        parent = rule.parent
        if rule.name in headings:
            parent_headings.add(parent)
        if scores[rule.name] > parent_scores.get(parent, 0):
            parent_scores[parent] = scores[rule.name]
            parent_sources[parent] = citations[rule.name]
    ranked = rank_types(parent_scores, parent_headings)
    specific = [name for name in ranked if name != "personal_document" and parent_scores[name] >= MIN_CLASS_SCORE]
    if specific:
        ranked = specific
    winner = supported_winner(ranked, parent_scores)
    if not winner:
        evidence = tuple(dict.fromkeys(s for name in ranked[:2] for s in parent_sources[name]))
        return Classification("other", 0.0, evidence, parent_scores)
    confidence = classification_confidence(winner, ranked, parent_scores, parent_sources[winner])
    subtype_scores = {rule.name: scores[rule.name] for rule in rules if rule.parent == winner and rule.name in scores}
    subtype_ranked = rank_types(subtype_scores, headings)
    # Distinct explicit subtype titles can indicate a combined file. Keep the
    # parent category rather than assigning generic labels to the wrong identity.
    detected = None if len(set(subtype_scores) & headings) > 1 else supported_winner(subtype_ranked, subtype_scores)
    if not detected:
        return Classification(winner, confidence, parent_sources[winner], parent_scores, subtype_scores=subtype_scores)
    subtype_sources = citations[detected]
    return Classification(winner, confidence, parent_sources[winner], parent_scores, detected,
                          classification_confidence(detected, subtype_ranked, subtype_scores, subtype_sources),
                          subtype_sources, subtype_scores)


def alias_key(value: str) -> str:
    return re.sub(r"[^\w]+", " ", value.casefold()).strip()


def alias_pattern(alias: str) -> str:
    return r"\s+".join(re.escape(part) for part in alias.split()) + r"\.?"


class Extractor:
    def __init__(self, classification: Classification, rules: tuple[FieldRule, ...], document_rules: tuple[DocumentRule, ...]):
        self.classification = classification.document_type
        self.subtype = classification.subtype
        self.subtype_sources = classification.subtype_sources
        self.aliases: dict[str, FieldRule] = {}
        # Generic aliases remain available. Category-specific aliases override
        # them, followed by subtype-specific aliases with the highest precedence.
        scopes = [None, self.classification]
        if self.subtype:
            scopes.append(self.subtype)
        for scope in scopes:
            for rule in rules:
                if (scope is None and not rule.types) or (scope is not None and scope in rule.types):
                    self.aliases.update({alias_key(alias): rule for alias in rule.aliases})
        # Even inactive labels bound values, so a vendor address cannot absorb
        # a bank account label or a subsequently unsupported field.
        all_aliases = sorted({alias for rule in rules for alias in rule.aliases}, key=lambda alias: (-len(alias), alias))
        expression = "|".join(alias_pattern(alias) for alias in all_aliases)
        self.explicit = re.compile(rf"(?<![\w/])(?P<label>{expression}){SEPARATOR}", re.I)
        self.prefix = re.compile(rf"^(?P<label>{expression})(?:\s+|$)", re.I)
        self.all_keys = {alias_key(alias) for alias in all_aliases}
        headings = [indicator.pattern for rule in document_rules for indicator in rule.indicators if indicator.heading]
        self.heading = re.compile("|".join(f"(?:{pattern})" for pattern in headings), re.I)
        self.candidates: list[Field] = []
        self.fuzzy_cache: dict[str, tuple[FieldRule | None, bool]] = {}
        self.section_evidence: str | None = None

    def lookup(self, label: str, fuzzy: bool = False) -> tuple[FieldRule | None, bool]:
        key = alias_key(label)
        if key in self.all_keys:
            return self.aliases.get(key), False
        if not fuzzy or len(key) < 5 or len(key) > 40 or len(key.split()) > 6:
            return None, False
        if key in self.fuzzy_cache:
            return self.fuzzy_cache[key]
        if len(self.fuzzy_cache) >= 1024:
            return None, False
        result = self.fuzzy_lookup(key)
        self.fuzzy_cache[key] = result
        return result

    def fuzzy_lookup(self, key: str) -> tuple[FieldRule | None, bool]:
        # Match only isolated labels; short words and near ties are unsafe.
        scores = []
        for alias in self.aliases:
            if abs(len(alias) - len(key)) > 2 or len(alias) < 5:
                continue
            matcher = SequenceMatcher(None, key, alias)
            if matcher.quick_ratio() >= 0.76:
                scores.append((matcher.ratio(), alias))
        scores.sort(reverse=True)
        if not scores or scores[0][0] < 0.82:
            return None, False
        best, alias = scores[0]
        rule = self.aliases[alias]
        if any(score >= best - 0.06 and self.aliases[other].name != rule.name for score, other in scores[1:]):
            return None, False
        return rule, True

    def add(self, rule: FieldRule, value: str, page: ExtractedPage, evidence: str,
            confidence: float, section: str | None = None, qualifier: str | None = None,
            header: str | None = None) -> None:
        value = value.strip(" \t\n:;|")
        if not value or value not in evidence:
            return
        validation = normalize(rule.kind, value)
        if validation is None:
            return
        name = rule.name
        if name == "date_of_birth" and validation.value and date.fromisoformat(validation.value) > date.today():
            return
        if section and name in PARTY_FIELDS:
            if section in {"patient", "applicant", "account holder"}:
                pass
            elif name == "full_name" and section in {"seller", "supplier", "vendor", "merchant"}:
                name = "vendor"
            elif name == "full_name" and section in {"customer", "bill to"}:
                name = "customer_name"
            elif name == "full_name" and section == "doctor":
                name = "doctor_name"
            else:
                name = section.replace(" ", "_") + "_" + name
        if name == "gstin" and section in {"seller", "supplier", "vendor", "merchant"}:
            name = "supplier_gstin"
        elif name == "gstin" and section in {"customer", "bill to", "billed to", "recipient"}:
            name = "customer_gstin"
        if page.method != "digital":
            confidence -= 0.07
        if validation.note:
            confidence -= 0.15
        citation = (source(page, evidence),)
        if header:
            citation += (source(page, header),)
        if name != rule.name and self.section_evidence:
            citation += (source(page, self.section_evidence),)
        parts = money_parts(clean(value)) if rule.kind == "money" else None
        code = parts[1] if parts else None
        self.candidates.append(Field(name, value, validation.value, round(confidence, 2), citation, qualifier, validation.note, code))
        if code:
            # Preserve the actual currency token as evidence for normalization.
            token = re.search(r"US\$|₹|€|£|\b[A-Za-z]{3}\b", value, re.I)
            if token:
                self.candidates.append(Field("currency", token.group(), code, round(confidence - 0.02, 2), citation))

    def boundary(self, line: str) -> bool:
        return bool(self.explicit.search(line) or self.prefix.match(line.strip()) or SECTION.fullmatch(line.strip())
                    or self.heading.fullmatch(line.strip())
                    or re.match(r"^.{1,40}[:：=]", line.strip()) or re.fullmatch(r"[-_=*\s]+", line))

    def columns(self, lines: list[str], index: int, page: ExtractedPage, section: str | None) -> int:
        """Handle aligned label/value columns, header rows, and result tables."""
        line = lines[index]
        cells = [cell.strip() for cell in COLUMNS.split(line.strip()) if cell.strip()]
        if len(cells) < 2:
            return 0
        labels = [self.lookup(cell.rstrip(":"))[0] for cell in cells]
        if all(labels) and index + 1 < len(lines):
            values = [cell.strip() for cell in COLUMNS.split(lines[index + 1].strip()) if cell.strip()]
            if len(values) == len(cells) and not self.boundary(lines[index + 1]):
                evidence = "\n".join(lines[index:index + 2])
                for rule, value in zip(labels, values):
                    if rule:
                        self.add(rule, value, page, evidence, 0.88, section)
                return 2
        if len(cells) % 2 == 0 and all(labels[::2]) and not any(labels[1::2]):
            for rule, value in zip(labels[::2], cells[1::2]):
                if rule:
                    self.add(rule, value, page, line, 0.89, section)
            return 1
        return 0

    def stacked_columns(self, lines: list[str], index: int, page: ExtractedPage, section: str | None) -> int:
        """Recover OCR that emits adjacent column labels before all values."""
        labels = []
        for line in lines[index:index + 6]:
            rule, _ = self.lookup(line.strip().rstrip(":"))
            if not rule:
                break
            labels.append(rule)
        count = len(labels)
        if count < 2 or len({rule.name for rule in labels}) != count:
            return 0
        values = lines[index + count:index + count * 2]
        if len(values) != count or any(self.boundary(value) for value in values):
            return 0
        if all(rule.kind in {"text", "name", "address"} for rule in labels):
            return 0
        if not all(normalize(rule.kind, value) for rule, value in zip(labels, values)):
            return 0
        evidence = "\n".join(lines[index:index + count * 2])
        for rule, value in zip(labels, values):
            self.add(rule, value, page, evidence, 0.81, section)
        return count * 2

    def observation_table(self, lines: list[str], index: int, page: ExtractedPage) -> int:
        cells = [alias_key(cell) for cell in COLUMNS.split(lines[index].strip())]
        if len(cells) < 2:
            return 0
        education = self.classification == "mark_sheet" and cells[0] in {"subject", "subject name", "course", "course name", "paper"}
        medical = self.classification == "medical_report" and cells[0] in {"test", "test name", "investigation", "parameter", "analyte"}
        if not education and not medical:
            return 0
        columns = {"marks obtained": "subject_marks", "marks": "subject_marks", "score": "subject_marks", "maximum marks": "subject_maximum_marks",
                   "max marks": "subject_maximum_marks", "grade": "subject_grade", "credits": "subject_credits", "credit hours": "subject_credits", "result": "lab_result", "value": "lab_result", "observed value": "lab_result"}
        applicable = {i: columns[cell] for i, cell in enumerate(cells) if cell in columns and (columns[cell].startswith("subject_") if education else columns[cell] == "lab_result")}
        if not applicable:
            return 0
        unit_index = next((i for i, cell in enumerate(cells) if cell in {"unit", "units"}), None)
        range_index = next((i for i, cell in enumerate(cells) if cell in {"reference range", "normal range", "reference interval", "reference values"}), None)
        consumed = 1
        for row in lines[index + 1:]:
            values = [cell.strip() for cell in COLUMNS.split(row.strip())]
            if len(values) != len(cells) or self.boundary(row) or not values[0] or not any(c.isalpha() for c in values[0]):
                break
            if re.match(r"^(?:total|aggregate|overall|remarks)\b", values[0], re.I):
                break
            for column, name in applicable.items():
                kind = "lab_result" if medical else "number" if name != "subject_grade" else "text"
                evidence = row
                qualifier = lab_qualifier(values[0]) if medical else values[0]
                self.add(FieldRule(name, (), kind), values[column], page, evidence, 0.88, qualifier=qualifier, header=lines[index])
                if medical and unit_index is not None:
                    self.add(FieldRule("lab_unit", (), "text"), values[unit_index], page, evidence, 0.88, qualifier=qualifier, header=lines[index])
                if medical and range_index is not None:
                    self.add(FieldRule("lab_reference_range", (), "text"), values[range_index], page, evidence, 0.88, qualifier=qualifier, header=lines[index])
            consumed += 1
        return consumed if consumed > 1 else 0

    def extract_page(self, page: ExtractedPage) -> None:
        lines = page.text.splitlines()
        section = None
        self.section_evidence = None
        index = 0
        while index < len(lines):
            line = lines[index]
            stripped = line.strip()
            if not stripped:
                index += 1
                continue
            heading = SECTION.fullmatch(stripped)
            if heading:
                self.section_evidence = line
                section = heading[0].rstrip(":").casefold().strip()
                section = re.sub(r"\s+(?:details|information)$", "", section)
                index += 1
                continue
            consumed = self.observation_table(lines, index, page) or self.columns(lines, index, page, section) or self.stacked_columns(lines, index, page, section)
            if consumed:
                index += consumed
                continue
            matches = list(self.explicit.finditer(line))
            first_prefix = line[:matches[0].start()] if matches else ""
            headings = heading_candidates(first_prefix)
            if matches and (not first_prefix.strip() or
                            (re.search(r"(?: {2,}|\t|\|)\s*$", first_prefix) and
                             any(self.heading.fullmatch(candidate) for candidate in (*headings, *corrected_headings(headings, page.method))))):
                for position, match in enumerate(matches):
                    rule, _ = self.lookup(match["label"])
                    if not rule:
                        continue
                    end = matches[position + 1].start() if position + 1 < len(matches) else len(line)
                    value = line[match.end():end].strip(" \t|;")
                    if not value or (rule.multiline and len(matches) == 1):
                        extra, next_index = self.continuation(lines, index, rule, value)
                        if extra:
                            evidence = "\n".join(lines[index:next_index])
                            raw = evidence[match.end():].strip(" \t\n:;|")
                            self.add(rule, raw, page, evidence, 0.88, section)
                            index = next_index - 1
                            continue
                    self.add(rule, value, page, line, 0.96, section)
                index += 1
                continue
            # OCR labels with a typo, or a label separated from its value by a line.
            split = re.match(rf"^(.{{1,40}}?){SEPARATOR}(.*)$", stripped)
            label = split[1] if split else stripped
            rule, fuzzy = self.lookup(label, fuzzy=bool(split) or (page.method != "digital" and index + 1 < len(lines) and bool(lines[index + 1].strip())))
            if rule:
                value = split[2] if split else ""
                if value:
                    self.add(rule, value, page, line, 0.77 if fuzzy else 0.94, section)
                else:
                    extra, next_index = self.continuation(lines, index, rule, "")
                    if extra:
                        self.add(rule, extra, page, "\n".join(lines[index:next_index]), 0.73 if fuzzy else 0.87, section)
                        index = next_index - 1
            else:
                prefix = self.prefix.match(stripped)
                if prefix:
                    rule, _ = self.lookup(prefix["label"])
                    # Without a delimiter, only tightly validated values are safe.
                    if rule and rule.kind not in {"text", "name", "address"}:
                        self.add(rule, stripped[prefix.end():], page, line, 0.82, section)
            index += 1
        self.contextual(page)

    def continuation(self, lines: list[str], start: int, rule: FieldRule, value: str) -> tuple[str, int]:
        end = start + 1
        limit = 3 if rule.multiline else 1
        while end < len(lines) and end <= start + limit:
            line = lines[end].strip()
            if not line or self.boundary(line) or re.fullmatch(r"(?:signature|authorized signatory|remarks|instructions|photo|declaration|terms and conditions|page \d+)", line, re.I):
                break
            # Address continuation must look like address text. A bare name or
            # unrelated heading after a populated address is not a safe add-on.
            if rule.multiline and (value or end > start + 1) and not re.search(r"\d|,|\b(?:road|street|lane|avenue|floor|flat|block|sector|district|nagar|city|state|country)\b", line, re.I):
                break
            if not rule.multiline and normalize(rule.kind, line) is None:
                break
            end += 1
        return "\n".join(lines[start + 1:end]).strip(), end

    def contextual(self, page: ExtractedPage) -> None:
        if self.classification == "education_certificate":
            # Certificate prose varies, but this grammatical construction
            # explicitly identifies the award recipient and qualification.
            pattern = re.compile(r"\b(?:certify that|certifies that)\s+(?P<name>[^\d:;]{2,100}?)\s+(?:has been awarded|has successfully completed|has completed)\s+(?:the (?:degree|course) of\s+)?(?P<degree>[^\n.;]{2,120})", re.I)
            for match in pattern.finditer(page.text):
                self.add(FieldRule("full_name", (), "name"), match["name"], page, match[0], 0.82)
                self.add(FieldRule("degree", ()), match["degree"], page, match[0], 0.80)
        if self.subtype in {"aadhaar", "pan_card", "voter_id"}:
            # Only accept standalone fixed-format identifiers with a matching
            # subtype citation on the same page. Do not guess a number's role.
            standalone = {
                "aadhaar": ("aadhaar_number", "aadhaar", r"[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}"),
                "pan_card": ("pan_number", "pan", r"[A-Z]{5}\d{4}[A-Z]"),
                "voter_id": ("voter_id_number", "identifier", r"[A-Z]{3}\d{7}"),
            }
            name, kind, pattern = standalone[self.subtype]
            header = next((citation.evidence for citation in self.subtype_sources if citation.page_number == page.page_number), None)
            if header:
                for line in page.text.splitlines():
                    if re.fullmatch(pattern, line.strip(), re.I):
                        self.add(FieldRule(name, (), kind), line.strip(), page, line, 0.86, header=header)
        if self.classification == "medical_report":
            for line in page.text.splitlines():
                for name, aliases in LAB_ALIASES.items():
                    pattern = "|".join(re.escape(alias) for alias in sorted(aliases, key=len, reverse=True))
                    match = re.fullmatch(rf"\s*(?:{pattern})\s*(?::|=)\s*(.+?)\s*", line, re.I)
                    if match:
                        self.add(FieldRule("lab_result", (), "lab_result"), match[1], page, line, 0.93, qualifier=name)


def lab_qualifier(value: str) -> str:
    key = alias_key(value)
    return next((name for name, aliases in LAB_ALIASES.items() if key in {alias_key(alias) for alias in aliases}), value)


def resolve(candidates: list[Field]) -> tuple[tuple[Field, ...], tuple[Conflict, ...]]:
    groups: dict[tuple[str, str | None], dict[tuple[str, str | None], Field]] = defaultdict(dict)
    currencies: dict[tuple[str, str], set[str]] = defaultdict(set)
    for candidate in candidates:
        if candidate.currency and candidate.normalized_value:
            currencies[(candidate.field_name, candidate.normalized_value)].add(candidate.currency)
    for candidate in candidates:
        qualifier = alias_key(candidate.qualifier) if candidate.qualifier else None
        values = groups[(candidate.field_name, qualifier)]
        value = clean(candidate.normalized_value or candidate.field_value).casefold()
        explicit_codes = currencies.get((candidate.field_name, candidate.normalized_value or ""), set())
        code = candidate.currency
        if not code and len(explicit_codes) == 1:
            # A repeated bare amount can be grouped with its only matching
            # explicit currency. Multiple explicit currencies remain conflicts.
            code = next(iter(explicit_codes))
        key = (value, code)
        prior = values.get(key)
        if prior:
            best = max((prior, candidate), key=lambda f: (bool(f.currency), f.confidence))
            sources = tuple(dict.fromkeys((*prior.sources, *candidate.sources)))
            values[key] = replace(best, sources=sources)
        else:
            values[key] = candidate
    fields = []
    conflicts = []
    for (name, qualifier), values in groups.items():
        if len(values) > 1:
            conflicts.append(Conflict(name, qualifier, tuple(values.values())))
        else:
            fields.append(next(iter(values.values())))
    return tuple(fields), tuple(conflicts)


def analyze_pages(pages: list[ExtractedPage], *, document_rules: tuple[DocumentRule, ...] = DOCUMENT_RULES,
                  field_rules: tuple[FieldRule, ...] = FIELD_RULES) -> Analysis:
    """Analyze local page text, including old extraction artifacts, without I/O."""
    if sum(len(page.text) for page in pages) > MAX_TEXT_CHARS:
        raise ValueError("Extracted text exceeds the local analysis limit.")
    if any(page.page_number < 1 for page in pages) or len({page.page_number for page in pages}) != len(pages):
        raise ValueError("Invalid or duplicate page references.")
    classification = classify(pages, document_rules)
    extractor = Extractor(classification, field_rules, document_rules)
    for page in pages:
        extractor.extract_page(page)
    fields, conflicts = resolve(extractor.candidates)
    return Analysis(classification, fields, conflicts)


def analyze_file(file_bytes: bytes, mime_type: str) -> Analysis:
    """Convenience entry point using Elivo's existing PDF and OCR extraction."""
    return analyze_pages(extract_pages(file_bytes, mime_type))
