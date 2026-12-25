"""Conservative validators. Never infer a missing date component or currency."""
import re
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from .deadlines import WEEKDAY_PREFIX


@dataclass(frozen=True)
class Normalized:
    value: str | None
    note: str | None = None


CURRENCIES = r"USD|INR|EUR|GBP|JPY|CAD|AUD|CHF|AED|SGD|NZD|ZAR|CNY|HKD|SEK|NOK|DKK|BRL|MXN|PKR|BDT|LKR"
CURRENCY_SYMBOLS = {"₹": "INR", "€": "EUR", "£": "GBP", "US$": "USD"}
EMAIL = r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+"
LOCATION_FIELDS = frozenset({
    "city", "district", "taluk", "state", "country",
    "locality", "landmark", "post_office", "house", "street",
    "place_of_birth", "place_of_issue", "place_of_supply", "branch",
    "constituency", "polling_station",
    "boarding_point", "dropping_point", "journey_origin", "destination",
})
ADDRESS_FIELDS = frozenset({
    "address_line", "permanent_address", "current_address", "mailing_address",
})
_LOCATION_EDGE_CHARS = " \t\n\r:;|,،、"


def strip_location_punctuation(value: str) -> str:
    """Trim surrounding whitespace and stray edge punctuation while keeping internal commas."""
    return value.strip(_LOCATION_EDGE_CHARS)


def clean(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).split())


def normalize_date(value: str) -> Normalized | None:
    value = re.sub(r"(?<=\d)(?:st|nd|rd|th)\b", "", value, flags=re.I)
    value = value.replace(",", " ")
    value = clean(value)
    value = re.sub(rf"^{WEEKDAY_PREFIX}", "", value, flags=re.I)
    value = re.sub(r"\bsept\.?\b", "Sep", value, flags=re.I)
    match = re.fullmatch(r"(\d{1,2})[./-](\d{1,2})[./-](\d{4})", value)
    if match:
        first, second, year = map(int, match.groups())
        try:
            # Standardise numeric day-first (Indian DD-MM-YYYY / DD/MM/YYYY / DD.MM.YYYY).
            return Normalized(date(year, second, first).isoformat())
        except ValueError:
            if first <= 12 and second > 12:
                try:
                    date(year, first, second)
                    return Normalized(None, "Ambiguous numeric date order")
                except ValueError:
                    return None
            return None
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%Y.%m.%d", "%d %B %Y", "%d %b %Y",
                "%B %d %Y", "%b %d %Y", "%d-%b-%Y", "%d-%B-%Y", "%d/%b/%Y", "%d.%b.%Y"):
        try:
            return Normalized(datetime.strptime(value, fmt).date().isoformat())
        except ValueError:
            continue
    return None


def currency(value: str) -> str | None:
    value = value.strip()
    if value.upper() in CURRENCIES.split("|"):
        return value.upper()
    return CURRENCY_SYMBOLS.get(value.upper())


def decimal_string(value: str) -> str:
    # Preserve every digit, including amounts larger than Decimal context precision.
    number = format(Decimal(value), "f")
    return number.rstrip("0").rstrip(".") if "." in number else number


def money_parts(value: str) -> tuple[str, str | None] | None:
    # Currency tokens may occur before or after the number. A bare $ is ambiguous.
    match = re.fullmatch(rf"(?:(US\$|Rs\.?|[$₹€£¥]|{CURRENCIES})\s*)?"
                         r"(-?\d[\d,. ]*)(?:\s*(CR|DR))?"
                         rf"(?:\s*(US\$|Rs\.?|[$₹€£¥]|{CURRENCIES}))?", value, re.I)
    if not match:
        return None
    prefix, amount, direction, suffix = match.groups()
    if prefix and suffix and prefix.upper() != suffix.upper():
        return None
    unit = prefix or suffix
    amount = amount.strip()
    # Western and Indian digit grouping; a decimal comma is accepted only
    # when the separator has one or two following digits.
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+,\d{1,2}", amount):
        amount = amount.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"-?\d+,\d{1,2}", amount):
        amount = amount.replace(",", ".")
    elif re.fullmatch(r"-?(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?: \d{3})+)(?:\.\d{1,2})?", amount):
        amount = amount.replace(",", "").replace(" ", "")
    else:
        return None
    if direction and direction.upper() == "DR" and not amount.startswith("-"):
        amount = "-" + amount
    number = decimal_string(amount)
    return number, (currency(unit) if unit else None)


def location_key(value: str | None) -> str | None:
    """Reject instructions and prose while retaining a grounded place name."""
    if not value:
        return None
    value = clean(value)
    if len(value) > 120 or len(value.split()) > 12 or not any(c.isalpha() for c in value):
        return None
    if re.search(r"\b(?:free travel|allowed only|travel is|travel are|permitted|not valid|valid only|valid for|"
                 r"please|must|should|shall|cannot|will be|subject to|terms and conditions|learn more|know more|"
                 r"visit our|no refund|cancellation|eligible|ticket is|tickets are|proof of|passengers? (?:are|must|should))\b", value, re.I):
        return None
    if re.search(r"https?://|www\.|[!?;]|\b(?:is|are)\s+(?:allowed|required|provided)\b", value, re.I):
        return None
    return re.sub(r"[^\w]+", " ", value.casefold()).strip() or None


def normalize(kind: str, raw: str) -> Normalized | None:
    value = clean(raw).strip(" :;|")
    if kind in {"location", "address"}:
        value = strip_location_punctuation(value)
    if not value or len(value) > 500 or value.casefold() in {"n/a", "na", "none", "nil", "unknown", "not available", "-", "--", "tbd", "sample", "null"}:
        return None
    if kind == "date":
        return normalize_date(value)
    if kind == "time":
        match = re.fullmatch(r"(\d{1,2})[:.](\d{2})(?:\s*([AP]\.?M\.?))?(?:\s*(?:hrs?|hours?|IST|UTC|GMT))?", value, re.I)
        if not match and re.fullmatch(r"\d{4}(?:\s*(?:hrs?|hours?|IST|UTC|GMT))?", value, re.I):
            match = re.fullmatch(r"(\d{2})(\d{2})()(?:\s*(?:hrs?|hours?|IST|UTC|GMT))?", value, re.I)
        if not match:
            return None
        hour, minute = int(match[1]), int(match[2])
        meridiem = match[3]
        if minute > 59 or (meridiem and not 1 <= hour <= 12) or (not meridiem and hour > 23):
            return None
        if meridiem:
            hour = hour % 12 + (12 if meridiem.upper().startswith("P") else 0)
        return Normalized(f"{hour:02d}:{minute:02d}")
    if kind == "booking_ref":
        compact = re.sub(r"[- ]", "", value).upper()
        return Normalized(compact) if re.fullmatch(r"[A-Z0-9]{5,24}", compact) and len(value.split()) <= 2 else None
    if kind == "location":
        return Normalized(value) if location_key(value) else None

    if kind == "year":
        return Normalized(value) if re.fullmatch(r"(?:19|20)\d{2}", value) else None
    if kind == "name":
        if len(value) > 100 or len(value.split()) > 10 or not any(c.isalpha() for c in value):
            return None
        if not all(c.isalpha() or c in " .,'-’" or unicodedata.category(c).startswith("M") for c in value):
            return None
    elif kind == "email":
        if not re.fullmatch(EMAIL, value) or ".." in value:
            return None
        local, domain = value.rsplit("@", 1)
        if local.startswith(".") or local.endswith("."):
            return None
        return Normalized(f"{local}@{domain.lower()}")
    elif kind == "phone":
        digits = re.sub(r"\D", "", value)
        if not re.fullmatch(r"\+?[\d ()-]+", value) or not 7 <= len(digits) <= 15 or len(set(digits)) == 1:
            return None
        return Normalized(("+" if value.startswith("+") else "") + digits)
    elif kind in {"identifier", "account", "aadhaar", "pan", "ifsc", "iban", "swift", "routing", "gstin", "tan", "virtual_id"}:
        compact = re.sub(r"\s+", "", value).upper()
        patterns = {"identifier": r"[A-Z0-9][A-Z0-9./_-]{1,49}", "account": r"[0-9X*•-]{4,34}",
                    "aadhaar": r"[2-9]\d{11}", "virtual_id": r"\d{16}", "tan": r"[A-Z]{4}\d{5}[A-Z]",
                    "gstin": r"\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]", "pan": r"[A-Z]{5}\d{4}[A-Z]", "ifsc": r"[A-Z]{4}0[A-Z0-9]{6}",
                    "iban": r"[A-Z]{2}\d{2}[A-Z0-9]{11,30}", "swift": r"[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?", "routing": r"\d{9}"}
        if kind == "aadhaar":
            compact = compact.replace("-", "")
        if not re.fullmatch(patterns[kind], compact):
            return None
        if kind == "identifier" and not any(c.isdigit() for c in compact):
            return None
        if kind == "iban":
            digits = "".join(str(ord(c) - 55) if c.isalpha() else c for c in compact[4:] + compact[:4])
            if int(digits) % 97 != 1:
                return None
        return Normalized(compact)
    elif kind == "pin":
        return Normalized(value) if re.fullmatch(r"[1-9]\d{5}", value) else None
    elif kind == "postal":
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 -]{2,11}", value) or not any(c.isdigit() for c in value):
            return None
        return Normalized(value.upper())
    elif kind == "money":
        parts = money_parts(value)
        return Normalized(parts[0]) if parts else None
    elif kind == "currency":
        code = currency(value)
        return Normalized(code) if code else None
    elif kind in {"number", "gpa", "percentage", "age"}:
        match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(?:%|/\s*(\d+(?:\.\d+)?)|years?|yrs?)?", value, re.I)
        if not match:
            return None
        number, scale = match.groups()
        limit = {"gpa": 10, "percentage": 100, "age": 130}.get(kind)
        if (limit is not None and Decimal(number) > limit) or (scale and Decimal(number) > Decimal(scale)):
            return None
        return Normalized(decimal_string(number) + (f"/{scale}" if scale else ""))
    elif kind == "gender":
        mapping = {"m": "male", "f": "female", "male": "male", "female": "female",
                   "पुरुष": "male", "महिला": "female", "अन्य": "other",
                   "other": "other", "non-binary": "non-binary", "nonbinary": "non-binary"}
        result = mapping.get(value.casefold())
        return Normalized(result) if result else None
    elif kind == "blood_group":
        group = value.upper().replace(" ", "").replace("POSITIVE", "+").replace("NEGATIVE", "-")
        return Normalized(group) if re.fullmatch(r"(?:A|B|AB|O)[+-]", group) else None
    elif kind == "blood_pressure":
        match = re.fullmatch(r"(\d{2,3})\s*/\s*(\d{2,3})(?:\s*mmhg)?", value, re.I)
        return Normalized("/".join(match.groups())) if match and int(match[1]) > int(match[2]) else None
    elif kind == "lab_result":
        if value.casefold() in {"positive", "negative", "reactive", "non-reactive", "nonreactive", "detected", "not detected", "trace", "normal", "abnormal", "indeterminate"}:
            return Normalized(value.casefold())
        return normalize("measurement", value)
    elif kind == "measurement":
        if not re.fullmatch(r"[<>≤≥]?\s*-?\d+(?:[.,]\d+)?(?:\s*[\wµμ°%/^.*-]+(?:\s+[\wµμ°%/^.*-]+){0,2})?", value):
            return None
    elif kind == "address":
        if len(value) < 5 or not any(c.isalpha() for c in value):
            return None
    elif not any(c.isalnum() for c in value):
        return None
    return Normalized(value)
