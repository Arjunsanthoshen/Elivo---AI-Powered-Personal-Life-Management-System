import re
from typing import Any, cast

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.core.config import get_settings
from app.core.supabase import AuthenticatedUser, get_current_user, get_user_client
from app.schemas.resume import (
    ExportFormat,
    KeywordMatchRequest,
    KeywordMatchResponse,
    ResumeContact,
    ResumeContent,
    ResumeGenerateRequest,
    ResumeSectionKey,
    ResumeSourceDataResponse,
    ResumeVersionListResponse,
    ResumeVersionOut,
    ResumeVersionSummary,
    ResumeVersionUpdateRequest,
    SourceItem,
)
from app.services.resume_service import (
    collect_selected_items,
    generate_resume_with_gemini,
    match_keywords_with_gemini,
    render_resume_docx,
    render_resume_pdf,
)

router = APIRouter(prefix="/api/resume", tags=["Resume Builder"])

_SECTION_KEYS: tuple[ResumeSectionKey, ...] = (
    "education",
    "skills",
    "projects",
    "internships",
    "certifications_achievements",
)


def _parse_section_items(raw_items: Any, section: ResumeSectionKey) -> list[SourceItem]:
    if not isinstance(raw_items, list):
        return []
    parsed: list[SourceItem] = []
    for idx, entry in enumerate(raw_items):
        if isinstance(entry, dict):
            item_data = {
                "id": str(entry.get("id") or f"{section}_{idx + 1}"),
                "section": section,
                "title": str(entry.get("title") or entry.get("name") or entry.get("degree") or "Untitled").strip(),
                "subtitle": str(entry.get("subtitle") or entry.get("organization") or entry.get("institution") or "").strip(),
                "date_range": str(entry.get("date_range") or "").strip(),
                "details": [str(d).strip() for d in (entry.get("details") or []) if str(d).strip()]
                if isinstance(entry.get("details"), list)
                else [],
            }
            parsed.append(SourceItem.model_validate(item_data))
        elif isinstance(entry, str) and entry.strip():
            parsed.append(
                SourceItem(
                    id=f"{section}_{idx + 1}",
                    section=section,
                    title=entry.strip(),
                )
            )
    return parsed


def _profile_row_to_source_data(row: dict[str, Any] | None, user_email: str | None) -> ResumeSourceDataResponse:
    if not row:
        return ResumeSourceDataResponse(contact=ResumeContact(email=user_email or ""))

    contact = ResumeContact(
        full_name=str(row.get("full_name") or ""),
        email=str(row.get("email") or user_email or ""),
        phone=str(row.get("phone") or ""),
        linkedin_url=str(row.get("linkedin_url") or ""),
        github_url=str(row.get("github_url") or ""),
        location=str(row.get("location") or ""),
        photo_storage_path=row.get("photo_storage_path"),
    )
    return ResumeSourceDataResponse(
        contact=contact,
        education=_parse_section_items(row.get("education"), "education"),
        skills=_parse_section_items(row.get("skills"), "skills"),
        projects=_parse_section_items(row.get("projects"), "projects"),
        internships=_parse_section_items(row.get("internships"), "internships"),
        certifications_achievements=_parse_section_items(
            row.get("certifications_achievements"), "certifications_achievements"
        ),
    )


def _load_user_source_data(user: AuthenticatedUser) -> ResumeSourceDataResponse:
    client = get_user_client(user.access_token)
    res = (
        client.table("resume_profiles")
        .select("*")
        .eq("owner_user_id", user.id)
        .limit(1)
        .execute()
    )
    rows = cast(list[dict[str, Any]], res.data or [])
    return _profile_row_to_source_data(rows[0] if rows else None, user.email)


def _row_to_version_out(row: dict[str, Any]) -> ResumeVersionOut:
    raw_content = row.get("content") or {}
    content = ResumeContent.model_validate(raw_content)
    raw_match = row.get("jd_keyword_match")
    jd_match = KeywordMatchResponse.model_validate(raw_match) if isinstance(raw_match, dict) else None
    selected_ids = row.get("selected_item_ids") or []
    tips = raw_content.get("tips") if isinstance(raw_content, dict) and isinstance(raw_content.get("tips"), list) else []

    return ResumeVersionOut(
        id=str(row["id"]),
        owner_user_id=str(row["owner_user_id"]),
        version_label=str(row["version_label"]),
        target_role=str(row["target_role"]),
        job_description=row.get("job_description"),
        template_id=row.get("template_id") or "ats_safe",
        include_photo=bool(row.get("include_photo", False)),
        selected_item_ids=[str(item_id) for item_id in selected_ids],
        content=content,
        jd_keyword_match=jd_match,
        tips=[str(tip) for tip in tips],
        created_at=row.get("created_at"),
        updated_at=row.get("updated_at"),
    )


def _selected_items_to_texts(selected: dict[str, list[SourceItem]]) -> list[str]:
    texts: list[str] = []
    for section in _SECTION_KEYS:
        for item in selected.get(section, []):
            parts = [item.title, item.subtitle, item.date_range, *item.details]
            texts.append(f"[{section}] " + " | ".join(p for p in parts if p))
    return texts


def _safe_filename(label: str, ext: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", label).strip("._") or "resume"
    return f"{cleaned}.{ext}"


@router.get("/source-data", response_model=ResumeSourceDataResponse)
def get_source_data(user: AuthenticatedUser = Depends(get_current_user)) -> ResumeSourceDataResponse:
    return _load_user_source_data(user)


@router.post("/match-keywords", response_model=KeywordMatchResponse)
def match_keywords(
    payload: KeywordMatchRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> KeywordMatchResponse:
    if not payload.job_description or not payload.job_description.strip():
        return KeywordMatchResponse(skipped=True)

    selected_texts = [t.strip() for t in payload.selected_texts if t.strip()]
    if not selected_texts and payload.selected_item_ids:
        source = _load_user_source_data(user)
        selected = collect_selected_items(source, payload.selected_item_ids)
        selected_texts = _selected_items_to_texts(selected)

    return match_keywords_with_gemini(
        target_role=payload.target_role.strip(),
        job_description=payload.job_description,
        selected_texts=selected_texts,
    )


@router.post("/generate", response_model=ResumeVersionOut, status_code=status.HTTP_201_CREATED)
def generate_resume(
    payload: ResumeGenerateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> ResumeVersionOut:
    source = _load_user_source_data(user)
    selected = collect_selected_items(source, payload.selected_item_ids)
    if not any(selected.values()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select at least one valid resume item from your profile before generating.",
        )

    content, tips = generate_resume_with_gemini(
        source=source,
        target_role=payload.target_role.strip(),
        job_description=payload.job_description,
        selected_item_ids=payload.selected_item_ids,
    )

    jd_match: KeywordMatchResponse
    if payload.job_description and payload.job_description.strip():
        jd_match = match_keywords_with_gemini(
            target_role=payload.target_role.strip(),
            job_description=payload.job_description,
            selected_texts=_selected_items_to_texts(selected),
        )
    else:
        jd_match = KeywordMatchResponse(skipped=True)

    client = get_user_client(user.access_token)
    version_label = (payload.version_label or "").strip()
    if not version_label:
        existing_res = (
            client.table("resume_versions")
            .select("id")
            .eq("owner_user_id", user.id)
            .execute()
        )
        next_num = len(existing_res.data or []) + 1
        version_label = f"v{next_num} {payload.target_role.strip()}"[:120]

    content_payload = content.model_dump(mode="json")
    content_payload["tips"] = tips

    insert_payload = {
        "owner_user_id": user.id,
        "version_label": version_label,
        "target_role": payload.target_role.strip(),
        "job_description": payload.job_description.strip() if payload.job_description else None,
        "template_id": payload.template_id,
        "include_photo": False if payload.template_id == "ats_safe" else payload.include_photo,
        "selected_item_ids": payload.selected_item_ids,
        "content": content_payload,
        "jd_keyword_match": jd_match.model_dump(mode="json"),
    }

    res = client.table("resume_versions").insert(insert_payload).execute()
    rows = cast(list[dict[str, Any]], res.data or [])
    if not rows:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to save resume version")
    return _row_to_version_out(rows[0])


@router.get("/versions", response_model=ResumeVersionListResponse)
def list_versions(user: AuthenticatedUser = Depends(get_current_user)) -> ResumeVersionListResponse:
    client = get_user_client(user.access_token)
    res = (
        client.table("resume_versions")
        .select("id, version_label, target_role, template_id, include_photo, created_at, updated_at")
        .eq("owner_user_id", user.id)
        .order("updated_at", desc=True)
        .execute()
    )
    rows = cast(list[dict[str, Any]], res.data or [])
    versions = [
        ResumeVersionSummary(
            id=str(row["id"]),
            version_label=str(row["version_label"]),
            target_role=str(row["target_role"]),
            template_id=row.get("template_id") or "ats_safe",
            include_photo=bool(row.get("include_photo", False)),
            created_at=row.get("created_at"),
            updated_at=row.get("updated_at"),
        )
        for row in rows
    ]
    return ResumeVersionListResponse(versions=versions)


def _get_owned_version_row(user: AuthenticatedUser, version_id: str) -> dict[str, Any]:
    client = get_user_client(user.access_token)
    res = (
        client.table("resume_versions")
        .select("*")
        .eq("id", version_id)
        .eq("owner_user_id", user.id)
        .limit(1)
        .execute()
    )
    rows = cast(list[dict[str, Any]], res.data or [])
    if not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume version not found")
    return rows[0]


@router.get("/versions/{version_id}", response_model=ResumeVersionOut)
def get_version(version_id: str, user: AuthenticatedUser = Depends(get_current_user)) -> ResumeVersionOut:
    return _row_to_version_out(_get_owned_version_row(user, version_id))


@router.patch("/versions/{version_id}", response_model=ResumeVersionOut)
def update_version(
    version_id: str,
    payload: ResumeVersionUpdateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> ResumeVersionOut:
    existing = _get_owned_version_row(user, version_id)
    update_fields: dict[str, Any] = {}

    if payload.version_label is not None:
        update_fields["version_label"] = payload.version_label.strip()
    if payload.template_id is not None:
        update_fields["template_id"] = payload.template_id
        if payload.template_id == "ats_safe":
            update_fields["include_photo"] = False
    if payload.include_photo is not None:
        effective_template = payload.template_id or existing.get("template_id") or "ats_safe"
        update_fields["include_photo"] = False if effective_template == "ats_safe" else payload.include_photo
    if payload.content is not None:
        content_payload = payload.content.model_dump(mode="json")
        existing_content = existing.get("content") or {}
        if isinstance(existing_content, dict) and isinstance(existing_content.get("tips"), list):
            content_payload["tips"] = existing_content["tips"]
        update_fields["content"] = content_payload

    if not update_fields:
        return _row_to_version_out(existing)

    client = get_user_client(user.access_token)
    res = (
        client.table("resume_versions")
        .update(update_fields)
        .eq("id", version_id)
        .eq("owner_user_id", user.id)
        .execute()
    )
    rows = cast(list[dict[str, Any]], res.data or [])
    if not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume version not found")
    return _row_to_version_out(rows[0])


@router.delete("/versions/{version_id}")
def delete_version(version_id: str, user: AuthenticatedUser = Depends(get_current_user)) -> dict[str, Any]:
    _get_owned_version_row(user, version_id)
    client = get_user_client(user.access_token)
    client.table("resume_versions").delete().eq("id", version_id).eq("owner_user_id", user.id).execute()
    return {"deleted": True, "id": version_id}


@router.get("/versions/{version_id}/export")
def export_version(
    version_id: str,
    format: ExportFormat = Query("pdf"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    version = _row_to_version_row(_get_owned_version_row(user, version_id))

    photo_bytes: bytes | None = None
    if (
        version.include_photo
        and version.template_id != "ats_safe"
        and version.content.contact.photo_storage_path
    ):
        try:
            client = get_user_client(user.access_token)
            settings = get_settings()
            photo_bytes = client.storage.from_(settings.supabase_documents_bucket).download(
                version.content.contact.photo_storage_path
            )
        except Exception:
            photo_bytes = None

    if format == "docx":
        file_bytes = render_resume_docx(
            version.content,
            template_id=version.template_id,
            include_photo=version.include_photo,
            photo_bytes=photo_bytes,
        )
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        filename = _safe_filename(version.version_label, "docx")
    else:
        file_bytes = render_resume_pdf(
            version.content,
            template_id=version.template_id,
            include_photo=version.include_photo,
            photo_bytes=photo_bytes,
        )
        media_type = "application/pdf"
        filename = _safe_filename(version.version_label, "pdf")

    return Response(
        content=file_bytes,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
