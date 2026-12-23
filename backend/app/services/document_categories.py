"""Local, one-time Vault category assignment from saved classification results."""
import math

from app.services.document_intelligence import CLASSIFICATION_FIELD, PARENT_FIELD
from app.services.rule_intelligence.catalog import DOCUMENT_RULES

# Both the pending state and the final uncategorised value are displayed as
# Uncategorised. Only the pending value permits automatic assignment.
PENDING_CATEGORY = "auto_pending"
UNCATEGORISED = "Uncategorised"
VAULT_CATEGORIES = frozenset({"Personal", "Finance", "Health", "Insurance", "Education", "Other", UNCATEGORISED})
MIN_CATEGORY_CONFIDENCE = 0.80

CATEGORY_BY_TYPE = {
    "identity_document": "Personal",
    "personal_document": "Personal",
    "education_certificate": "Education",
    "mark_sheet": "Education",
    "invoice": "Finance",
    "receipt": "Finance",
    "bank_statement": "Finance",
    "tax_document": "Finance",
    "utility_bill": "Finance",
    "medical_report": "Health",
    "insurance_policy": "Insurance",
    "contract": "Other",
    "travel_ticket": "Other",
}


def category_for_classification(classification: dict) -> str:
    """Use the classifier's broad type and confidence, including abstentions."""
    confidence = classification.get("confidence_score")
    # Supabase numeric values may be returned as numbers or numeric strings.
    if confidence is None or isinstance(confidence, bool):
        return UNCATEGORISED
    try:
        score = float(confidence)
    except (TypeError, ValueError, OverflowError):
        return UNCATEGORISED
    if (not math.isfinite(score) or not MIN_CATEGORY_CONFIDENCE <= score <= 1
            or classification.get("review_status") == "dismissed"):
        return UNCATEGORISED
    document_type = classification.get("field_value")
    if not isinstance(document_type, str):
        return UNCATEGORISED
    parent = next((rule.parent for rule in DOCUMENT_RULES if rule.name == document_type and rule.parent), document_type)
    return CATEGORY_BY_TYPE.get(parent, UNCATEGORISED)


def assign_pending_category(client, document: dict, fields: list[dict]) -> None:
    """Persist the category only while this exact owner-scoped file is pending.

    Explicit categories (including manually selected Uncategorised) are final.
    A retry can use saved classification fields after an interrupted write.
    """
    if document.get("document_type") != PENDING_CATEGORY:
        return
    classification = next((row for row in fields if row.get("field_name") == PARENT_FIELD), None)
    if classification is None:
        classification = next((row for row in fields if row.get("field_name") == CLASSIFICATION_FIELD), None)
    if classification is None:
        raise ValueError("A saved classification is required before assigning the Vault category.")
    category = category_for_classification(classification)
    (client.table("documents").update({"document_type": category})
     .eq("id", document["id"]).eq("owner_user_id", document["owner_user_id"])
     .eq("storage_path", document["storage_path"]).eq("document_type", PENDING_CATEGORY)
     .execute())
    # An empty update means another request already assigned the category or
    # the owner corrected it manually. In both cases the newer value wins.
