import re
import uuid
from collections import defaultdict
from datetime import datetime, timezone
from typing import Annotated

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from supabase import Client

from app.core.config import get_settings
from app.core.supabase import AuthenticatedUser, get_current_user, get_user_client
from app.schemas.health import (
    NON_DIAGNOSTIC_DISCLAIMER,
    BulkVerifyRequest,
    BulkVerifyResponse,
    CreateReminderRequest,
    CreateReminderResponse,
    ExportSummaryRequest,
    ExportSummaryResponse,
    HealthMeasurementOut,
    HealthRecordDetailResponse,
    HealthRecordListResponse,
    HealthRecordSummary,
    HealthTrendsResponse,
    HealthUploadResponse,
    MeasurementUpdateRequest,
    MeasurementUpdateResponse,
    OverallReportStatus,
    TrendMetricItem,
    TrendMetricsResponse,
    TrendPointOut,
)
from app.services.health_extraction import run_health_extraction
from app.services.document_extraction import is_legacy_health_document

router = APIRouter(prefix="/api/health", tags=["Health Records"])

ALLOWED_MIME_TYPES = {"application/pdf", "image/jpeg", "image/png"}


def _sanitize_filename(filename: str | None) -> str:
    base = (filename or "report.pdf").split("/")[-1].split("\\")[-1]
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base).strip("._")
    return cleaned or "report.pdf"


def _normalize_profile_id(family_profile_id: str | None) -> str | None:
    if family_profile_id is None:
        return None
    stripped = family_profile_id.strip()
    if not stripped or stripped.lower() == "self":
        return None
    return stripped


def _verify_profile_ownership(
    client: Client,
    owner_user_id: str,
    family_profile_id: str | None,
) -> str:
    """Return patient_name ('Self' or full_name) after verifying profile ownership."""
    if family_profile_id is None:
        return "Self"

    res = (
        client.table("family_profiles")
        .select("id, full_name, owner_user_id")
        .eq("id", family_profile_id)
        .eq("owner_user_id", owner_user_id)
        .limit(1)
        .execute()
    )
    rows = res.data or []
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Family profile not found for this user.",
        )
    return str(rows[0].get("full_name") or "Family Member")


def _compute_overall_status(
    processing_status: str,
    measurements: list[dict],
) -> tuple[OverallReportStatus, int]:
    pending_count = sum(1 for m in measurements if m.get("review_status") == "pending")
    if processing_status in ("uploaded", "processing"):
        return "processing", pending_count
    if processing_status == "failed":
        return "failed", pending_count
    if pending_count > 0:
        return "pending", pending_count
    return "verified", 0


def _primary_record_date(doc: dict, measurements: list[dict]) -> str:
    dates = sorted(str(m["measured_on"]) for m in measurements if m.get("measured_on"))
    if dates:
        return dates[0]
    uploaded_at = doc.get("uploaded_at")
    return str(uploaded_at)[:10] if uploaded_at else ""


def _health_documents(client: Client, owner_user_id: str, columns: str = "*"):
    # The Vault and health module share the same private documents table.
    return client.table("documents").select(columns).eq("owner_user_id", owner_user_id).or_(
        f"storage_path.like.{owner_user_id}/health/%,document_type.eq.Health"
    )


def _get_owned_document(client: Client, owner_user_id: str, document_id: str) -> dict:
    res = (
        _health_documents(client, owner_user_id)
        .eq("id", document_id)
        .limit(1)
        .execute()
    )
    rows = res.data or []
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Health record not found.",
        )
    return rows[0]


@router.get("/records", response_model=HealthRecordListResponse)
def list_health_records(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    family_profile_id: Annotated[str | None, Query()] = None,
    search: Annotated[str | None, Query()] = None,
) -> HealthRecordListResponse:
    client = get_user_client(user.access_token)
    profile_id = _normalize_profile_id(family_profile_id)
    patient_name = _verify_profile_ownership(client, user.id, profile_id)

    query = _health_documents(client, user.id)
    if profile_id is None:
        query = query.is_("family_profile_id", "null")
    else:
        query = query.eq("family_profile_id", profile_id)

    docs_res = query.execute()
    docs = docs_res.data or []

    if search and search.strip():
        needle = search.strip().lower()
        docs = [
            d
            for d in docs
            if needle in str(d.get("title", "")).lower()
            or needle in str(d.get("document_type", "")).lower()
        ]

    if not docs:
        return HealthRecordListResponse(records=[])

    doc_ids = [str(d["id"]) for d in docs]
    meas_res = (
        client.table("health_measurements")
        .select("id, source_document_id, measured_on, review_status")
        .eq("owner_user_id", user.id)
        .in_("source_document_id", doc_ids)
        .execute()
    )
    meas_by_doc: dict[str, list[dict]] = defaultdict(list)
    for row in meas_res.data or []:
        meas_by_doc[str(row["source_document_id"])].append(row)

    summaries: list[HealthRecordSummary] = []
    for doc in docs:
        doc_id = str(doc["id"])
        linked = meas_by_doc.get(doc_id, [])
        overall_status, pending_count = _compute_overall_status(
            str(doc.get("processing_status", "uploaded")),
            linked,
        )
        record_date = _primary_record_date(doc, linked)
        summaries.append(
            HealthRecordSummary(
                id=doc_id,
                family_profile_id=doc.get("family_profile_id"),
                patient_name=patient_name,
                title=str(doc.get("title", "")),
                document_type=str(doc.get("document_type", "")),
                mime_type=str(doc.get("mime_type", "application/pdf")),
                file_size_bytes=int(doc.get("file_size_bytes") or 0),
                processing_status=doc.get("processing_status", "uploaded"),
                status=overall_status,
                pending_count=pending_count,
                total_measurements=len(linked),
                record_date=record_date,
                uploaded_at=doc.get("uploaded_at"),
            )
        )

    summaries.sort(key=lambda item: item.record_date or "", reverse=True)
    return HealthRecordListResponse(records=summaries)


@router.post(
    "/records/upload",
    response_model=HealthUploadResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def upload_health_record(
    background_tasks: BackgroundTasks,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    file: Annotated[UploadFile, File(...)],
    title: Annotated[str, Form(min_length=1, max_length=200)],
    document_type: Annotated[str, Form(min_length=1, max_length=80)],
    family_profile_id: Annotated[str | None, Form()] = None,
) -> HealthUploadResponse:
    settings = get_settings()
    mime_type = (file.content_type or "").lower()
    if mime_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file type. Upload PDF, JPEG, or PNG.",
        )

    file_bytes = await file.read()
    file_size = len(file_bytes)
    if file_size == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )
    if file_size > settings.max_upload_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File exceeds maximum allowed size of {settings.max_upload_bytes} bytes.",
        )

    client = get_user_client(user.access_token)
    profile_id = _normalize_profile_id(family_profile_id)
    _verify_profile_ownership(client, user.id, profile_id)

    safe_name = _sanitize_filename(file.filename)
    storage_path = f"{user.id}/health/{uuid.uuid4()}-{safe_name}"

    try:
        client.storage.from_(settings.supabase_health_bucket).upload(
            path=storage_path,
            file=file_bytes,
            file_options={"content-type": mime_type, "upsert": "false"},
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to upload file to storage.",
        ) from exc

    doc_payload = {
        "owner_user_id": user.id,
        "family_profile_id": profile_id,
        "title": title.strip(),
        "document_type": document_type.strip(),
        "storage_path": storage_path,
        "mime_type": mime_type,
        "file_size_bytes": file_size,
        "processing_status": "uploaded",
    }

    try:
        insert_res = client.table("documents").insert(doc_payload).execute()
        created = (insert_res.data or [None])[0]
        if not created:
            raise RuntimeError("No document row returned from database.")
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to create document record.",
        ) from exc

    document_id = str(created["id"])
    background_tasks.add_task(
        run_health_extraction,
        document_id=document_id,
        owner_user_id=user.id,
        storage_path=storage_path,
        mime_type=mime_type,
    )

    return HealthUploadResponse(
        id=document_id,
        family_profile_id=created.get("family_profile_id"),
        title=str(created["title"]),
        document_type=str(created["document_type"]),
        storage_path=str(created["storage_path"]),
        mime_type=str(created["mime_type"]),
        file_size_bytes=int(created["file_size_bytes"]),
        processing_status=created["processing_status"],
        uploaded_at=created.get("uploaded_at"),
    )


@router.post(
    "/records/{document_id}/retry-extraction",
    status_code=status.HTTP_202_ACCEPTED,
)
def retry_health_extraction(
    document_id: str,
    background_tasks: BackgroundTasks,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, str]:
    client = get_user_client(user.access_token)
    doc = _get_owned_document(client, user.id, document_id)
    if not is_legacy_health_document(doc):
        raise HTTPException(409, "Retry this document from Document Vault.")
    if doc.get("processing_status") != "failed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only documents with processing_status='failed' can be retried.",
        )

    background_tasks.add_task(
        run_health_extraction,
        document_id=str(doc["id"]),
        owner_user_id=user.id,
        storage_path=str(doc["storage_path"]),
        mime_type=str(doc["mime_type"]),
    )
    return {"document_id": str(doc["id"]), "processing_status": "processing"}


@router.get("/records/{document_id}", response_model=HealthRecordDetailResponse)
def get_health_record_detail(
    document_id: str,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> HealthRecordDetailResponse:
    settings = get_settings()
    client = get_user_client(user.access_token)
    doc = _get_owned_document(client, user.id, document_id)
    patient_name = _verify_profile_ownership(client, user.id, doc.get("family_profile_id"))

    meas_res = (
        client.table("health_measurements")
        .select("*")
        .eq("owner_user_id", user.id)
        .eq("source_document_id", document_id)
        .order("measured_on", desc=False)
        .execute()
    )
    meas_rows = meas_res.data or []
    overall_status, pending_count = _compute_overall_status(
        str(doc.get("processing_status", "uploaded")),
        meas_rows,
    )

    signed_url: str | None = None
    try:
        signed_res = client.storage.from_(settings.supabase_health_bucket).create_signed_url(
            str(doc["storage_path"]),
            300,
        )
        if isinstance(signed_res, dict):
            signed_url = signed_res.get("signedURL") or signed_res.get("signedUrl")
    except Exception:
        signed_url = None

    return HealthRecordDetailResponse(
        id=str(doc["id"]),
        family_profile_id=doc.get("family_profile_id"),
        patient_name=patient_name,
        title=str(doc.get("title", "")),
        document_type=str(doc.get("document_type", "")),
        storage_path=str(doc.get("storage_path", "")),
        mime_type=str(doc.get("mime_type", "application/pdf")),
        file_size_bytes=int(doc.get("file_size_bytes") or 0),
        processing_status=doc.get("processing_status", "uploaded"),
        status=overall_status,
        pending_count=pending_count,
        signed_url=signed_url,
        uploaded_at=doc.get("uploaded_at"),
        updated_at=doc.get("updated_at"),
        measurements=[HealthMeasurementOut.model_validate(row) for row in meas_rows],
    )


@router.patch("/measurements/{measurement_id}", response_model=MeasurementUpdateResponse)
def update_health_measurement(
    measurement_id: str,
    body: MeasurementUpdateRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> MeasurementUpdateResponse:
    client = get_user_client(user.access_token)
    existing_res = (
        client.table("health_measurements")
        .select("*")
        .eq("id", measurement_id)
        .eq("owner_user_id", user.id)
        .limit(1)
        .execute()
    )
    existing_rows = existing_res.data or []
    if not existing_rows:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Measurement not found.",
        )

    patch = body.model_dump(exclude_unset=True)
    if "measured_on" in patch and patch["measured_on"] is not None:
        patch["measured_on"] = patch["measured_on"].isoformat()

    if not patch:
        updated_row = existing_rows[0]
    else:
        update_res = (
            client.table("health_measurements")
            .update(patch)
            .eq("id", measurement_id)
            .eq("owner_user_id", user.id)
            .execute()
        )
        updated_row = (update_res.data or existing_rows)[0]

    document_id = str(updated_row["source_document_id"])
    doc_meas_res = (
        client.table("health_measurements")
        .select("review_status")
        .eq("owner_user_id", user.id)
        .eq("source_document_id", document_id)
        .execute()
    )
    pending_count = sum(
        1 for row in (doc_meas_res.data or []) if row.get("review_status") == "pending"
    )

    return MeasurementUpdateResponse(
        measurement=HealthMeasurementOut.model_validate(updated_row),
        pending_count=pending_count,
    )


@router.patch("/records/{document_id}/verify", response_model=BulkVerifyResponse)
def verify_document_measurements(
    document_id: str,
    body: BulkVerifyRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> BulkVerifyResponse:
    client = get_user_client(user.access_token)
    _get_owned_document(client, user.id, document_id)

    query = (
        client.table("health_measurements")
        .update({"review_status": body.review_status})
        .eq("owner_user_id", user.id)
        .eq("source_document_id", document_id)
    )
    if body.measurement_ids:
        query = query.in_("id", body.measurement_ids)
    updated_res = query.execute()
    updated_count = len(updated_res.data or [])

    all_res = (
        client.table("health_measurements")
        .select("*")
        .eq("owner_user_id", user.id)
        .eq("source_document_id", document_id)
        .order("measured_on", desc=False)
        .execute()
    )
    all_rows = all_res.data or []
    pending_count = sum(1 for row in all_rows if row.get("review_status") == "pending")

    return BulkVerifyResponse(
        document_id=document_id,
        updated_count=updated_count,
        pending_count=pending_count,
        measurements=[HealthMeasurementOut.model_validate(row) for row in all_rows],
    )


def _fetch_profile_document_ids(
    client: Client,
    owner_user_id: str,
    profile_id: str | None,
) -> list[str]:
    query = _health_documents(client, owner_user_id, "id")
    if profile_id is None:
        query = query.is_("family_profile_id", "null")
    else:
        query = query.eq("family_profile_id", profile_id)
    res = query.execute()
    return [str(row["id"]) for row in (res.data or [])]


@router.get("/trends/metrics", response_model=TrendMetricsResponse)
def list_trend_metrics(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    family_profile_id: Annotated[str | None, Query()] = None,
) -> TrendMetricsResponse:
    client = get_user_client(user.access_token)
    profile_id = _normalize_profile_id(family_profile_id)
    _verify_profile_ownership(client, user.id, profile_id)

    doc_ids = _fetch_profile_document_ids(client, user.id, profile_id)
    if not doc_ids:
        return TrendMetricsResponse(metrics=[])

    meas_res = (
        client.table("health_measurements")
        .select("measurement_name, unit, numeric_value")
        .eq("owner_user_id", user.id)
        .in_("source_document_id", doc_ids)
        .not_.is_("numeric_value", "null")
        .execute()
    )

    counts: dict[tuple[str, str], int] = defaultdict(int)
    for row in meas_res.data or []:
        if row.get("numeric_value") is None:
            continue
        name = str(row["measurement_name"]).strip()
        unit = str(row.get("unit") or "").strip()
        counts[(name, unit)] += 1

    metrics = [
        TrendMetricItem(measurement_name=name, unit=unit, count=count)
        for (name, unit), count in sorted(counts.items(), key=lambda kv: kv[0][0].lower())
    ]
    return TrendMetricsResponse(metrics=metrics)


@router.get("/trends", response_model=HealthTrendsResponse)
def get_health_trends(
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    measurement_name: Annotated[str, Query(min_length=1)],
    unit: Annotated[str, Query()],
    family_profile_id: Annotated[str | None, Query()] = None,
    verified_only: Annotated[bool, Query()] = True,
) -> HealthTrendsResponse:
    client = get_user_client(user.access_token)
    profile_id = _normalize_profile_id(family_profile_id)
    _verify_profile_ownership(client, user.id, profile_id)

    doc_ids = _fetch_profile_document_ids(client, user.id, profile_id)
    if not doc_ids:
        return HealthTrendsResponse(
            measurement_name=measurement_name,
            unit=unit,
            family_profile_id=profile_id,
            points=[],
        )

    query = (
        client.table("health_measurements")
        .select("id, measured_on, numeric_value, unit, review_status, source_document_id")
        .eq("owner_user_id", user.id)
        .eq("measurement_name", measurement_name)
        .in_("source_document_id", doc_ids)
        .not_.is_("numeric_value", "null")
        .not_.is_("measured_on", "null")
        .order("measured_on", desc=False)
    )
    if unit:
        query = query.eq("unit", unit)
    if verified_only:
        query = query.eq("review_status", "verified")

    res = query.execute()
    points = [
        TrendPointOut(
            id=str(row["id"]),
            measured_on=row["measured_on"],
            numeric_value=float(row["numeric_value"]),
            unit=str(row.get("unit") or unit),
            review_status=row["review_status"],
            source_document_id=str(row["source_document_id"]),
        )
        for row in (res.data or [])
        if row.get("numeric_value") is not None and row.get("measured_on") is not None
    ]

    return HealthTrendsResponse(
        measurement_name=measurement_name,
        unit=unit,
        family_profile_id=profile_id,
        points=points,
    )


@router.post("/export-summary", response_model=ExportSummaryResponse)
def export_health_summary(
    body: ExportSummaryRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> ExportSummaryResponse:
    client = get_user_client(user.access_token)
    profile_id = _normalize_profile_id(body.family_profile_id)
    patient_name = _verify_profile_ownership(client, user.id, profile_id)

    doc_query = _health_documents(client, user.id)
    if profile_id is None:
        doc_query = doc_query.is_("family_profile_id", "null")
    else:
        doc_query = doc_query.eq("family_profile_id", profile_id)
    if body.document_ids:
        doc_query = doc_query.in_("id", body.document_ids)

    docs = doc_query.execute().data or []
    doc_ids = [str(d["id"]) for d in docs]

    verified_rows: list[dict] = []
    if doc_ids:
        meas_query = (
            client.table("health_measurements")
            .select("*")
            .eq("owner_user_id", user.id)
            .eq("review_status", "verified")
            .in_("source_document_id", doc_ids)
            .order("measured_on", desc=False)
        )
        if body.measurement_names:
            meas_query = meas_query.in_("measurement_name", body.measurement_names)
        verified_rows = meas_query.execute().data or []

    meas_by_doc: dict[str, list[dict]] = defaultdict(list)
    for row in verified_rows:
        meas_by_doc[str(row["source_document_id"])].append(row)

    summaries = [
        HealthRecordSummary(
            id=str(doc["id"]),
            family_profile_id=doc.get("family_profile_id"),
            patient_name=patient_name,
            title=str(doc.get("title", "")),
            document_type=str(doc.get("document_type", "")),
            mime_type=str(doc.get("mime_type", "application/pdf")),
            file_size_bytes=int(doc.get("file_size_bytes") or 0),
            processing_status=doc.get("processing_status", "completed"),
            status="verified",
            pending_count=0,
            total_measurements=len(meas_by_doc.get(str(doc["id"]), [])),
            record_date=_primary_record_date(doc, meas_by_doc.get(str(doc["id"]), [])),
            uploaded_at=doc.get("uploaded_at"),
        )
        for doc in docs
    ]

    lines = [
        f"# Elivo Health Summary — {patient_name}",
        f"> **{NON_DIAGNOSTIC_DISCLAIMER}**",
        "",
        f"Documents included: {len(summaries)} | Verified measurements: {len(verified_rows)}",
        "",
    ]
    for row in verified_rows:
        val = (
            f"{row['numeric_value']} {row.get('unit') or ''}".strip()
            if row.get("numeric_value") is not None
            else str(row.get("text_value") or "—")
        )
        lines.append(
            f"- **{row['measurement_name']}**: {val} ({row.get('measured_on') or 'Date N/A'})"
        )

    return ExportSummaryResponse(
        patient_name=patient_name,
        generated_at=datetime.now(timezone.utc),
        total_documents=len(summaries),
        total_verified_measurements=len(verified_rows),
        markdown_summary="\n".join(lines),
        records=summaries,
        measurements=[HealthMeasurementOut.model_validate(r) for r in verified_rows],
    )


@router.post(
    "/records/{document_id}/reminders",
    response_model=CreateReminderResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_reminder_from_record(
    document_id: str,
    body: CreateReminderRequest,
    user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> CreateReminderResponse:
    client = get_user_client(user.access_token)
    doc = _get_owned_document(client, user.id, document_id)

    payload = {
        "owner_user_id": user.id,
        "family_profile_id": doc.get("family_profile_id"),
        "source_document_id": document_id,
        "title": body.title.strip(),
        "due_at": body.due_at.isoformat(),
        "notes": body.notes,
    }
    res = client.table("reminders").insert(payload).execute()
    created = (res.data or [None])[0]
    if not created:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to create reminder.",
        )

    return CreateReminderResponse(
        id=str(created["id"]),
        title=str(created["title"]),
        due_at=created["due_at"],
        source_document_id=str(created["source_document_id"]),
        family_profile_id=created.get("family_profile_id"),
    )
