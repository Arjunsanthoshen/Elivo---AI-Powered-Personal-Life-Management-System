"""Focused deterministic parsers for Indian identity and vehicle documents.

These parsers supplement the shared label extractor with document-specific
formats and OCR layouts. They return observations only; normalization,
confidence adjustment, provenance, conflict resolution and review remain in
the existing rule engine.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
import re
from typing import Iterable

from app.services.text_extraction import ExtractedPage
from .normalization import ADDRESS_FIELDS, LOCATION_FIELDS, strip_location_punctuation


@dataclass(frozen=True)
class IndianObservation:
    field_name: str
    kind: str
    label: str
    value: str
    evidence: str
    confidence: float = 0.86
    qualifier: str | None = None
    transformed: bool = False


@dataclass(frozen=True)
class LabelRule:
    field_name: str
    kind: str
    aliases: tuple[str, ...]


def _rules(*items: tuple[str, str, str]) -> tuple[LabelRule, ...]:
    return tuple(LabelRule(name, kind, tuple(alias.strip() for alias in aliases.split("|")))
                 for name, kind, aliases in items)


AADHAAR_LABELS = _rules(
    ("full_name", "name", "name|नाम"),
    ("date_of_birth", "date", "date of birth/dob|date of birth / dob|dob/date of birth|dob / date of birth|जन्म तिथि/dob|जन्म तिथि / dob|date of birth|dob|जन्म तिथि|जन्म तारीख"),
    ("year_of_birth", "year", "year of birth|yob|जन्म वर्ष"),
    ("gender", "gender", "gender|sex|लिंग"),
    ("address_line", "address", "address|पता"),
    ("care_of", "text", "care of|c/o|s/o|d/o|w/o|guardian|पिता का नाम|पति का नाम"),
    ("house", "text", "house|house no|house number|building|मकान|भवन"),
    ("street", "text", "street|road|lane|gali|मार्ग|सड़क"),
    ("landmark", "text", "landmark|निशान"),
    ("locality", "text", "locality|area|मोहल्ला|इलाका"),
    ("city", "text", "vtc|village/town/city|village|town|city|ग्राम|शहर"),
    ("taluk", "text", "sub district|sub-district|subdistrict|taluk|taluka|tehsil|तहसील"),
    ("district", "text", "district|जिला"),
    ("state", "text", "state|राज्य"),
    ("country", "text", "country|देश"),
    ("postal_code", "pin", "pin|pin code|pincode|postal code|डाक कोड"),
    ("post_office", "text", "post office|post-office|p.o.|डाकघर"),
)

VOTER_LABELS = _rules(
    ("full_name", "name", "name|elector name|निर्वाचक का नाम|मतदाता का नाम"),
    ("date_of_birth", "date", "date of birth|dob|जन्म तिथि"),
    ("age", "age", "age|उम्र|आयु"),
    ("gender", "gender", "gender|sex|लिंग"),
    ("address_line", "address", "address|पता"),
    ("relative_name", "name", "relative's name|relative name"),
    ("father_name", "name", "father's name|father name|निर्वाचक के पिता का नाम|पिता का नाम"),
    ("mother_name", "name", "mother's name|mother name|माता का नाम"),
    ("spouse_name", "name", "husband's name|husband name|पति का नाम"),
    ("relationship", "text", "relationship|relation|relationship type|सम्बन्ध|संबंध"),
    ("constituency", "text", "assembly constituency|parliamentary constituency|constituency|विधानसभा निर्वाचन क्षेत्र"),
    ("polling_station", "text", "polling station|polling station name|मतदान केंद्र"),
)

DL_LABELS = _rules(
    ("first_issue_date", "date", "first issue date|initial issue date|date of first issue|initial issue"),
    ("organ_donor", "text", "organ donor|organ donation|organ donor status"),
    ("guardian_name", "name", "guardian|guardian name|relative name"),
    ("emergency_contact", "phone", "emergency contact|emergency phone|emergency number"),
    ("badge_number", "identifier", "badge number|badge no|badge id"),
    ("badge_valid_until", "date", "badge validity|badge valid until|badge expiry"),
)

RC_LABELS = _rules(
    ("vehicle_registration_number", "identifier", "registration number|registration no|vehicle registration number|vehicle registration no|registration mark|regn no|regn. no|reg no|r.c. no|पंजीकरण संख्या"),
    ("vehicle_owner_name", "name", "owner name|registered owner|owner|name of owner|मालिक का नाम"),
    ("registration_date", "date", "registration date|date of registration"),
    ("vehicle_class", "text", "vehicle class|class of vehicle|class of vehicle (cov)|class"),
    ("manufacturer", "text", "maker|manufacturer|maker's name|makers name|mfr"),
    ("vehicle_model", "text", "model|model name|maker model"),
    ("fuel_type", "text", "fuel|fuel type"),
    ("vehicle_colour", "text", "colour|color|vehicle colour|vehicle color"),
    ("engine_number", "identifier", "engine number|engine no|motor number|इंजन नंबर"),
    ("chassis_number", "identifier", "chassis number|chassis no|frame number|चेसिस नंबर"),
    ("seating_capacity", "number", "seating capacity|seats including driver"),
    ("insurance_valid_until", "date", "insurance valid up to|insurance validity|insurance expiry|insurance upto"),
    ("fitness_valid_until", "date", "fitness valid up to|fitness validity|fitness expiry|fitness upto"),
    ("hypothecation", "text", "hypothecation|financier|financed by"),
)


def _label_pattern(rules: Iterable[LabelRule]) -> re.Pattern[str]:
    aliases = sorted({alias for rule in rules for alias in rule.aliases}, key=lambda value: (-len(value), value))
    # A label must end at a real token boundary. For OCR that drops colons,
    # whitespace can still separate a label and value, but prose such as
    # "Name is printed ..." or "Address of ..." is not a field row.
    return re.compile(
        r"(?i)^\s*(?P<label>" + "|".join(re.escape(alias) for alias in aliases) +
        r")(?=$|\s|[:：=])"
        r"(?!\s+(?:is|are|was|were|of|for|with|in|on|at|and|from|to|"
        r"must|should|shall|may|might|can|could|will|would|has|have|had|do|does|did|not)\b)"
        r"(?:\s*[:：=]\s*|\s+[-–—]\s+|\s+)?(?P<value>.*?)\s*$"
    )


def _matches_label(line: str, rules: Iterable[LabelRule]) -> bool:
    return bool(_label_pattern(rules).fullmatch(line))


def _labelled(page: ExtractedPage, rules: tuple[LabelRule, ...]) -> list[IndianObservation]:
    pattern = _label_pattern(rules)
    observations = []
    lines = page.text.splitlines()
    for index, line in enumerate(lines):
        match = pattern.fullmatch(line)
        if not match:
            continue
        value = match["value"].strip(" \t:：=|;")
        end = index
        if not value:
            next_index = index + 1
            while next_index < len(lines) and not lines[next_index].strip():
                next_index += 1
            if next_index < len(lines) and not _matches_label(lines[next_index], rules):
                value = lines[next_index].strip()
                end = next_index
        rule = next((rule for rule in rules if match["label"].casefold() in {alias.casefold() for alias in rule.aliases}), None)
        if rule and (rule.field_name in LOCATION_FIELDS or rule.field_name in ADDRESS_FIELDS or rule.kind in {"location", "address"}):
            value = strip_location_punctuation(value)
        if rule and value:
            observations.append(IndianObservation(rule.field_name, rule.kind, match["label"], value,
                                                  "\n".join(lines[index:end + 1]), 0.84 if page.method != "digital" else 0.90))
    return observations


_AADHAAR_DOB_GENDER_LINE = re.compile(
    r"(?i)^\s*(?:date\s+of\s+birth\s*/\s*dob|dob\s*/\s*date\s+of\s+birth|जन्म\s+तिथि\s*/\s*dob|"
    r"date\s+of\s+birth|birth\s+date|birthdate|dob|d\.o\.b\.?|d0b|year\s+of\s+birth|yob|"
    r"gender|sex|जन्म\s+तिथि|जन्म\s+तारीख|जन्म\s+वर्ष|लिंग)"
    r"(?=$|\s|[:：=])"
)
_AADHAAR_CARE_OF_PREFIX = re.compile(
    r"(?i)^\s*(?:care\s+of|c\s*/\s*o|s\s*/\s*o|d\s*/\s*o|w\s*/\s*o|guardian|पिता\s+का\s+नाम|पति\s+का\s+नाम)"
    r"(?:\s*[:：=]\s*|\s+[-–—]\s+|\s+)"
)
_AADHAAR_NON_ADDRESS_LINE = re.compile(
    r"(?i)^\s*(?:"
    r"(?:(?:x{4}|\*{4}|•{4})[ -]?){2}\d{4}\s*$|"
    r"[2-9](?:[\s-]?\d){11}\s*$|"
    r"vid\b|"
    r"government\s+of\s+india\b|"
    r"unique\s+identification\b|"
    r"uidai\b|"
    r"(?:e-)?aadhaar\b|"
    r"help@uidai|www\.uidai|1947\s*$|"
    r"(?:male|female|transgender|पुरुष|महिला|अन्य)\s*$|"
    r"(?:signature|authorized\s+signatory|remarks|instructions|photo|declaration|terms\s+and\s+conditions|page\s+\d+|मेरा\s+आधार|आधार)\s*$|"
    r"[A-Za-z][A-Za-z\s/().-]{1,35}[:：=]"
    r")"
)
_AADHAAR_ADDRESS_SHAPE = re.compile(
    r"\d|,|\b(?:road|street|lane|avenue|floor|flat|house|block|sector|district|nagar|city|state|country|po|p\.o\.|pin|taluk|post)\b",
    re.I,
)
_CARE_OF_NAME_SUFFIXES = {"jr", "sr", "ii", "iii", "iv"}


def split_aadhaar_care_of(raw: str) -> tuple[str, str | None]:
    text = raw.strip(" \t:：=|;")
    if "," not in text:
        return text, None
    first, rest = text.split(",", 1)
    name = first.strip(" \t:：=|;")
    tail = rest.strip(" \t:：=|;")
    if not name or not tail or tail.rstrip(".").casefold() in _CARE_OF_NAME_SUFFIXES:
        return text, None
    return name, tail


def _is_aadhaar_address_line(line: str, rules: tuple[LabelRule, ...]) -> bool:
    stripped = line.strip()
    if not stripped:
        return False
    if _matches_label(stripped, rules):
        return False
    if _AADHAAR_DOB_GENDER_LINE.match(stripped) or _AADHAAR_CARE_OF_PREFIX.match(stripped):
        return False
    return not bool(_AADHAAR_NON_ADDRESS_LINE.match(stripped))


def _collect_aadhaar_address_lines(
    lines: list[str],
    start: int,
    rules: tuple[LabelRule, ...],
    *,
    limit: int = 3,
    require_shape_from_first: bool = False,
) -> tuple[list[str], int]:
    collected: list[str] = []
    end = start - 1
    while start + len(collected) < len(lines) and len(collected) < limit:
        idx = start + len(collected)
        candidate = lines[idx].strip()
        if not candidate or not _is_aadhaar_address_line(candidate, rules):
            break
        if (require_shape_from_first or collected) and not _AADHAAR_ADDRESS_SHAPE.search(candidate):
            break
        collected.append(candidate)
        end = idx
    return collected, end


def clean_aadhaar_address(value: str) -> str | None:
    """Strip DOB/YOB/gender and care-of lines/prefixes from an Aadhaar address value.

    Returns a contiguous substring of the input so grounding checks remain valid.
    """
    kept: list[str] = []
    started = False
    for raw_line in value.splitlines():
        stripped = raw_line.strip()
        if not started:
            if not stripped or _AADHAAR_DOB_GENDER_LINE.match(stripped):
                continue
            co_match = _AADHAAR_CARE_OF_PREFIX.match(stripped)
            if co_match:
                _, tail = split_aadhaar_care_of(stripped[co_match.end():])
                if tail and not _AADHAAR_DOB_GENDER_LINE.match(tail) and not _AADHAAR_CARE_OF_PREFIX.match(tail):
                    kept.append(tail)
                    started = True
                continue
            kept.append(raw_line)
            started = True
        else:
            if not stripped or _AADHAAR_DOB_GENDER_LINE.match(stripped) or _AADHAAR_CARE_OF_PREFIX.match(stripped):
                break
            kept.append(raw_line)
    cleaned = strip_location_punctuation("\n".join(kept))
    return cleaned or None


def parse_aadhaar(page: ExtractedPage) -> list[IndianObservation]:
    pattern = _label_pattern(AADHAAR_LABELS)
    confidence = 0.84 if page.method != "digital" else 0.90
    lines = page.text.splitlines()
    output: list[IndianObservation] = []
    has_address = False
    for index, line in enumerate(lines):
        match = pattern.fullmatch(line)
        if match:
            label = match["label"]
            value = match["value"].strip(" \t:：=|;")
            rule = next((r for r in AADHAAR_LABELS if label.casefold() in {a.casefold() for a in r.aliases}), None)
            if rule and rule.field_name == "care_of":
                if value:
                    co_name, addr_tail = split_aadhaar_care_of(value)
                    if co_name:
                        output.append(IndianObservation("care_of", "text", label, co_name, line, confidence))
                    if not has_address:
                        if addr_tail:
                            cleaned_tail = clean_aadhaar_address(addr_tail)
                            if cleaned_tail:
                                extra, end = _collect_aadhaar_address_lines(
                                    lines, index + 1, AADHAAR_LABELS, limit=2, require_shape_from_first=True
                                )
                                addr_val = "\n".join([cleaned_tail, *extra])
                                evidence = "\n".join(lines[index:(end + 1 if extra else index + 1)])
                                output.append(IndianObservation("address_line", "address", "Address", addr_val, evidence, confidence))
                                has_address = True
                        else:
                            addr_lines, end = _collect_aadhaar_address_lines(
                                lines, index + 1, AADHAAR_LABELS, limit=3, require_shape_from_first=True
                            )
                            if addr_lines:
                                evidence = "\n".join(lines[index:end + 1])
                                output.append(IndianObservation("address_line", "address", "Address",
                                                                "\n".join(addr_lines), evidence, confidence))
                                has_address = True
                else:
                    next_index = index + 1
                    while next_index < len(lines) and not lines[next_index].strip():
                        next_index += 1
                    if next_index < len(lines) and not _matches_label(lines[next_index], AADHAAR_LABELS):
                        raw_next = lines[next_index].strip()
                        co_name, addr_tail = split_aadhaar_care_of(raw_next)
                        if co_name:
                            output.append(IndianObservation("care_of", "text", label, co_name,
                                                            "\n".join(lines[index:next_index + 1]), confidence))
                        if not has_address:
                            if addr_tail:
                                cleaned_tail = clean_aadhaar_address(addr_tail)
                                if cleaned_tail:
                                    extra, end = _collect_aadhaar_address_lines(
                                        lines, next_index + 1, AADHAAR_LABELS, limit=2, require_shape_from_first=True
                                    )
                                    addr_val = "\n".join([cleaned_tail, *extra])
                                    evidence = "\n".join(lines[index:(end + 1 if extra else next_index + 1)])
                                    output.append(IndianObservation("address_line", "address", "Address", addr_val, evidence, confidence))
                                    has_address = True
                            else:
                                addr_lines, end = _collect_aadhaar_address_lines(
                                    lines, next_index + 1, AADHAAR_LABELS, limit=3, require_shape_from_first=True
                                )
                                if addr_lines:
                                    evidence = "\n".join(lines[next_index:end + 1])
                                    output.append(IndianObservation("address_line", "address", "Address",
                                                                    "\n".join(addr_lines), evidence, confidence))
                                    has_address = True
                continue
            if rule and rule.field_name == "address_line":
                if value:
                    co_match = _AADHAAR_CARE_OF_PREFIX.match(value)
                    if co_match:
                        co_name, addr_tail = split_aadhaar_care_of(value[co_match.end():])
                        if co_name:
                            output.append(IndianObservation("care_of", "text", "C/O", co_name, line, confidence))
                        cleaned_tail = clean_aadhaar_address(addr_tail) if addr_tail else None
                        extra, end = _collect_aadhaar_address_lines(
                            lines,
                            index + 1,
                            AADHAAR_LABELS,
                            limit=2 if cleaned_tail else 3,
                            require_shape_from_first=bool(cleaned_tail),
                        )
                        parts = [p for p in (cleaned_tail, *extra) if p]
                        if parts:
                            evidence = "\n".join(lines[index:(end + 1 if extra else index + 1)])
                            output.append(IndianObservation("address_line", "address", label,
                                                            "\n".join(parts), evidence, confidence))
                            has_address = True
                    elif _AADHAAR_DOB_GENDER_LINE.match(value):
                        pass
                    else:
                        cleaned_val = clean_aadhaar_address(value)
                        if cleaned_val:
                            extra, end = _collect_aadhaar_address_lines(
                                lines, index + 1, AADHAAR_LABELS, limit=2, require_shape_from_first=True
                            )
                            addr_val = "\n".join([cleaned_val, *extra])
                            evidence = "\n".join(lines[index:(end + 1 if extra else index + 1)])
                            output.append(IndianObservation("address_line", "address", label, addr_val, evidence, confidence))
                            has_address = True
                else:
                    next_index = index + 1
                    while next_index < len(lines) and not lines[next_index].strip():
                        next_index += 1
                    if next_index < len(lines) and _is_aadhaar_address_line(lines[next_index], AADHAAR_LABELS):
                        addr_lines, end = _collect_aadhaar_address_lines(
                            lines, next_index, AADHAAR_LABELS, limit=3, require_shape_from_first=False
                        )
                        if addr_lines:
                            evidence = "\n".join(lines[index:end + 1])
                            output.append(IndianObservation("address_line", "address", label,
                                                            "\n".join(addr_lines), evidence, confidence))
                            has_address = True
                continue
            end = index
            if not value:
                next_index = index + 1
                while next_index < len(lines) and not lines[next_index].strip():
                    next_index += 1
                if next_index < len(lines) and not _matches_label(lines[next_index], AADHAAR_LABELS):
                    value = lines[next_index].strip()
                    end = next_index
            if rule and (rule.field_name in LOCATION_FIELDS or rule.field_name in ADDRESS_FIELDS or rule.kind in {"location", "address"}):
                value = strip_location_punctuation(value)
            if rule and value:
                output.append(IndianObservation(rule.field_name, rule.kind, label, value,
                                                "\n".join(lines[index:end + 1]), confidence))
    for line in page.text.splitlines():
        value = line.strip()
        masked = re.fullmatch(r"(?i)(?:(?:x{4}|\*{4}|•{4})[ -]?){2}\d{4}", value)
        if masked:
            output.append(IndianObservation("masked_aadhaar_number", "text", "Aadhaar number", value, line, 0.9))
        digits = re.fullmatch(r"[2-9](?:[\s-]?\d){11}", value)
        if digits:
            output.append(IndianObservation("aadhaar_number", "aadhaar", "Aadhaar number", value, line, 0.88))
    return output


def parse_pan(page: ExtractedPage) -> list[IndianObservation]:
    output = []
    for line in page.text.splitlines():
        value = line.strip()
        compact = re.sub(r"[\s./-]+", "", value).upper()
        if re.fullmatch(r"[A-Z]{5}\d{4}[A-Z]", compact) and len(value) <= 24:
            output.append(IndianObservation("pan_number", "pan", "PAN", value, line, 0.88))
    return output


def parse_driving_licence(page: ExtractedPage) -> list[IndianObservation]:
    output = _labelled(page, DL_LABELS)
    lines = page.text.splitlines()
    # DL tables commonly pair a vehicle class with its first-issue date.
    class_date = re.compile(r"^\s*([A-Z][A-Z0-9-]{1,9})\s+(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}-\d{2}-\d{2})\s*$", re.I)
    for line in lines:
        match = class_date.fullmatch(line)
        if match:
            output.append(IndianObservation("vehicle_class_issue_date", "date", "Class issue date", match[2],
                                            line, 0.78, match[1].upper()))
    return output


def parse_voter_id(page: ExtractedPage) -> list[IndianObservation]:
    return _labelled(page, VOTER_LABELS)


def _mrz_check(value: str) -> str:
    weights = (7, 3, 1)
    total = 0
    for index, char in enumerate(value):
        if char == "<":
            number = 0
        elif char.isdigit():
            number = int(char)
        elif "A" <= char <= "Z":
            number = ord(char) - 55
        else:
            raise ValueError("Invalid MRZ character")
        total += number * weights[index % 3]
    return str(total % 10)


def _mrz_date(value: str, *, birth: bool) -> str | None:
    if not re.fullmatch(r"\d{6}", value):
        return None
    yy, month, day = int(value[:2]), int(value[2:4]), int(value[4:6])
    current_yy = date.today().year % 100
    year = (2000 + yy if yy <= current_yy else 1900 + yy) if birth else (2000 + yy if yy < 80 else 1900 + yy)
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def parse_passport(page: ExtractedPage) -> list[IndianObservation]:
    lines = page.text.splitlines()
    output = []
    for index, raw in enumerate(lines[:-1]):
        first = re.sub(r"\s", "", raw).upper()
        second = re.sub(r"\s", "", lines[index + 1]).upper()
        if not first.startswith("P<") or len(first) != 44 or len(second) != 44:
            continue
        if not re.fullmatch(r"P<[A-Z]{3}[A-Z<]{39}", first) or not re.fullmatch(r"[A-Z0-9<]{44}", second):
            continue
        document_number = second[:9]
        birth = second[13:19]
        expiry = second[21:27]
        checks_valid = (
            second[9] == _mrz_check(document_number)
            and second[19] == _mrz_check(birth)
            and second[27] == _mrz_check(expiry)
            and second[43] == _mrz_check(second[:10] + second[13:20] + second[21:43])
        )
        if not checks_valid:
            continue
        evidence = raw + "\n" + lines[index + 1]
        name_part = first[5:].split("<<", 1)
        surname = name_part[0].replace("<", " ").strip()
        given = name_part[1].replace("<", " ").strip() if len(name_part) > 1 else ""
        values = [
            ("passport_number", "identifier", "Passport No", document_number.replace("<", "")),
            ("country_code", "text", "Country Code", first[2:5]),
            ("nationality", "text", "Nationality", second[10:13]),
            ("gender", "gender", "Gender", second[20]),
            ("last_name", "name", "Surname", surname),
            ("first_name", "name", "Given Names", given),
        ]
        birth_iso = _mrz_date(birth, birth=True)
        expiry_iso = _mrz_date(expiry, birth=False)
        if birth_iso:
            values.append(("date_of_birth", "date", "Date of Birth", birth_iso))
        if expiry_iso:
            values.append(("expiry_date", "date", "Date of Expiry", expiry_iso))
        for name, kind, label, value in values:
            if value:
                output.append(IndianObservation(name, kind, label, value, evidence, 0.94,
                                                transformed=name in {"first_name", "last_name", "date_of_birth", "expiry_date"}))
    return output


def parse_vehicle_registration(page: ExtractedPage) -> list[IndianObservation]:
    return _labelled(page, RC_LABELS)


PARSERS = {
    "aadhaar": parse_aadhaar,
    "pan_card": parse_pan,
    "driving_licence": parse_driving_licence,
    "voter_id": parse_voter_id,
    "passport": parse_passport,
    "vehicle_registration_certificate": parse_vehicle_registration,
}


def parse_indian_document(subtype: str | None, page: ExtractedPage) -> list[IndianObservation]:
    parser = PARSERS.get(subtype or "")
    return parser(page) if parser else []
