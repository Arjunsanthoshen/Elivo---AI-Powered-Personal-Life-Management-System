"""Shared rules for grounded event and deadline candidates."""

DEADLINE_LABELS = {
    "expiry_date": "Expiry",
    "non_transport_valid_until": "Non-transport Licence Expiry",
    "transport_valid_until": "Transport Licence Expiry",
    "insurance_valid_until": "Insurance Expiry",
    "fitness_valid_until": "Fitness Expiry",
    "due_date": "Payment Due",
    "deadline": "Submission Deadline",
    "renewal_date": "Renewal",
    "journey_date": "Journey",
    "appointment_date": "Appointment",
    "joining_date": "Joining Date",
    "effective_date": "Start Date",
    "end_date": "End Date",
    "exam_date": "Exam",
    "event_date": "Event",
}

EXPIRY_FIELDS = frozenset({"expiry_date", "non_transport_valid_until", "transport_valid_until", "insurance_valid_until", "fitness_valid_until"})

# Full dates with an explicit year only. Numeric ambiguity remains the
# normalizer's responsibility.
WEEKDAY_PREFIX = r"(?:(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\.?,?\s+)"
DATE_PATTERN = rf"(?:{WEEKDAY_PREFIX})?(?:\d{{4}}[./-]\d{{1,2}}[./-]\d{{1,2}}|\d{{1,2}}[./-]\d{{1,2}}[./-]\d{{4}}|\d{{1,2}}(?:st|nd|rd|th)?[ ./-]+[A-Za-z]{{3,9}}[ ,./-]+\d{{4}}|[A-Za-z]{{3,9}}\s+\d{{1,2}}(?:st|nd|rd|th)?[,]?\s+\d{{4}})"
TIME_PATTERN = r"\d{1,2}[:.]\d{2}(?:\s*[AP]\.?M\.?)?(?:\s*(?:hrs?|hours?))?"
# Explicit activity words permit contextual date extraction on unfamiliar forms.
EVENT_CONTEXT = r"(?<!\w)(?:appointment|interview|meeting|workshop|webinar|conference|training|seminar|hearing|exam(?:ination)?|assessment|vaccination|checkup|consultation|delivery|event|session|reservation|ceremony|orientation|registration|submission|renewal|payment|journey)(?!\w)"
HISTORICAL_CONTEXT = r"(?<!\w)(?:date of birth|birth date|birthday|dob|born on|issue date|issued on|date of issue|invoice date|bill date|billing date|receipt date|paid on|payment date|booking date|booked on|reported on|report date|created on|created at|printed on|signed on|admitted on|discharged on|collected on|submitted on|completed on|graduation date|registration date|transaction date|statement date|last updated|as of|copyright|held on|occurred on|attended on|previous appointment|last renewal|payment received|cancelled on|canceled on)"
