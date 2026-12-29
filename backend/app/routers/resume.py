import re
from typing import Any, cast

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.core.config import get_settings
from app.core.supabase import AuthenticatedUser, get_current_user, get_user_client
from app.schemas.resume import (
    DEFAULT_SECTION_ORDER,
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
    TemplateId,
)
from app.services.resume_service import (
    collect_selected_items,
    format_human_date_range,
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

_CATEGORY_TO_SECTION: dict[str, ResumeSectionKey] = {
    "education": "education",
    "skill": "skills",
    "skills": "skills",
    "project": "projects",
    "projects": "projects",
    "internship": "internships",
    "internships": "internships",
    "experience": "internships",
    "work": "internships",
    "certification": "certifications_achievements",
    "certifications": "certifications_achievements",
    "achievement": "certifications_achievements",
    "achievements": "certifications_achievements",
    "certifications_achievements": "certifications_achievements",
}


def _format_date_range(start_date: Any, end_date: Any) -> str:
    start = str(start_date or "").strip()
    end = str(end_date or "").strip()
    if start and end:
        return format_human_date_range(f"{start} - {end}")
    return format_human_date_range(start or end)


def _split_details(description: Any) -> list[str]:
    if not description:
        return []
    lines: list[str] = []
    for raw_line in str(description).splitlines():
        cleaned = raw_line.strip().lstrip("-•").strip()
        if cleaned:
            lines.append(cleaned)
    return lines


def _profile_item_to_source_item(row: dict[str, Any], section: ResumeSectionKey) -> SourceItem:
    value = str(row.get("value") or "").strip()
    label = str(row.get("label") or "").strip()
    organization = str(row.get("organization") or "").strip()

    if section == "projects":
        title = label or value or "Untitled Project"
        subtitle = " | ".join(
            part
            for part in (
                value if value and value.lower() != title.lower() else "",
                organization if organization and organization.lower() != title.lower() else "",
            )
            if part
        )
    elif section == "internships":
        title = value or label or "Intern"
        subtitle = organization or (label if value and label and label.lower() != value.lower() else "")
    else:
        title = value or label or "Untitled"
        subtitle = organization or (label if value and label and label.lower() != value.lower() else "")

    return SourceItem(
        id=str(row["id"]),
        section=section,
        title=title,
        subtitle=subtitle,
        date_range=_format_date_range(row.get("start_date"), row.get("end_date")),
        details=_split_details(row.get("description")),
    )


def _load_user_source_data(user: AuthenticatedUser) -> ResumeSourceDataResponse:
    client = get_user_client(user.access_token)

    profile_res = (
        client.table("profiles")
        .select("user_id,full_name,phone,city,state,country")
        .eq("user_id", user.id)
        .limit(1)
        .execute()
    )
    profile_rows = cast(list[dict[str, Any]], profile_res.data or [])
    profile_row = profile_rows[0] if profile_rows else {}

    items_res = (
        client.table("profile_items")
        .select("id,category,label,value,organization,start_date,end_date,description,created_at")
        .eq("owner_user_id", user.id)
        .order("created_at")
        .execute()
    )
    item_rows = cast(list[dict[str, Any]], items_res.data or [])

    grouped: dict[ResumeSectionKey, list[SourceItem]] = {key: [] for key in _SECTION_KEYS}
    linkedin_url = ""
    github_url = ""

    for row in item_rows:
        category = str(row.get("category") or "").strip().lower()
        label = str(row.get("label") or "").strip().lower()
        value = str(row.get("value") or "").strip()

        if not linkedin_url and ("linkedin" in category or "linkedin" in label) and value:
            linkedin_url = value
        if not github_url and ("github" in category or "github" in label) and value:
            github_url = value

        section = _CATEGORY_TO_SECTION.get(category)
        if section:
            grouped[section].append(_profile_item_to_source_item(row, section))

    location_parts = [
        str(profile_row.get("city") or "").strip(),
        str(profile_row.get("state") or "").strip(),
        str(profile_row.get("country") or "").strip(),
    ]
    contact = ResumeContact(
        full_name=str(profile_row.get("full_name") or ""),
        email=user.email or "",
        phone=str(profile_row.get("phone") or ""),
        linkedin_url=linkedin_url,
        github_url=github_url,
        location=", ".join(part for part in location_parts if part),
        photo_storage_path=None,
    )

    return ResumeSourceDataResponse(
        contact=contact,
        education=grouped["education"],
        skills=grouped["skills"],
        projects=grouped["projects"],
        internships=grouped["internships"],
        certifications_achievements=grouped["certifications_achievements"],
    )


def _normalize_template_id(raw_template: Any) -> TemplateId:
    value = str(raw_template or "ats_safe").strip().lower().replace("-", "_").replace(" ", "_")
    if value in ("ats_safe", "modern", "professional"):
        return cast(TemplateId, value)
    return "ats_safe"


def _normalize_section_order(raw_order: Any) -> list[ResumeSectionKey]:
    seen: set[ResumeSectionKey] = set()
    ordered: list[ResumeSectionKey] = []
    if isinstance(raw_order, list):
        for entry in raw_order:
            if entry in _SECTION_KEYS and entry not in seen:
                key = cast(ResumeSectionKey, entry)
                seen.add(key)
                ordered.append(key)
    for key in DEFAULT_SECTION_ORDER:
        if key not in seen:
            ordered.append(key)
    return ordered


def _row_to_version_out(row: dict[str, Any]) -> ResumeVersionOut:
    raw_content = row.get("generated_content") or {}
    content = ResumeContent.model_validate(raw_content)
    raw_match = row.get("jd_keyword_match")
    jd_match = KeywordMatchResponse.model_validate(raw_match) if isinstance(raw_match, dict) else None
    selected_ids = row.get("selected_item_ids") or []
    section_order = _normalize_section_order(
        raw_content.get("section_order") if isinstance(raw_content, dict) else None
    )
    tips = (
        raw_content.get("tips")
        if isinstance(raw_content, dict) and isinstance(raw_content.get("tips"), list)
        else []
    )

    return ResumeVersionOut(
        id=str(row["id"]),
        owner_user_id=str(row["owner_user_id"]),
        version_label=str(row.get("title") or "Resume"),
        target_role=str(row.get("target_role") or ""),
        job_description=row.get("job_description"),
        template_id=_normalize_template_id(row.get("template_name")),
        include_photo=bool(row.get("include_photo", False)),
        selected_item_ids=[str(item_id) for item_id in selected_ids],
        section_order=section_order,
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
            client.table("resumes")
            .select("id")
            .eq("owner_user_id", user.id)
            .execute()
        )
        next_num = len(existing_res.data or []) + 1
        version_label = f"v{next_num} {payload.target_role.strip()}"[:120]

    content_payload = content.model_dump(mode="json")
    content_payload["tips"] = tips
    content_payload["section_order"] = _normalize_section_order(payload.section_order)

    insert_payload = {
        "owner_user_id": user.id,
        "title": version_label,
        "template_name": payload.template_id,
        "target_role": payload.target_role.strip(),
        "job_description": payload.job_description.strip() if payload.job_description else None,
        "include_photo": False if payload.template_id == "ats_safe" else payload.include_photo,
        "selected_item_ids": payload.selected_item_ids,
        "generated_content": content_payload,
        "jd_keyword_match": jd_match.model_dump(mode="json"),
        "status": "generated",
    }

    res = client.table("resumes").insert(insert_payload).execute()
    rows = cast(list[dict[str, Any]], res.data or [])
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save resume version",
        )
    return _row_to_version_out(rows[0])


@router.get("/versions", response_model=ResumeVersionListResponse)
def list_versions(user: AuthenticatedUser = Depends(get_current_user)) -> ResumeVersionListResponse:
    client = get_user_client(user.access_token)
    res = (
        client.table("resumes")
        .select("id, title, target_role, template_name, include_photo, created_at, updated_at")
        .eq("owner_user_id", user.id)
        .order("updated_at", desc=True)
        .execute()
    )
    rows = cast(list[dict[str, Any]], res.data or [])
    versions = [
        ResumeVersionSummary(
            id=str(row["id"]),
            version_label=str(row.get("title") or "Resume"),
            target_role=str(row.get("target_role") or ""),
            template_id=_normalize_template_id(row.get("template_name")),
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
        client.table("resumes")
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
        update_fields["title"] = payload.version_label.strip()
    if payload.template_id is not None:
        update_fields["template_name"] = payload.template_id
        if payload.template_id == "ats_safe":
            update_fields["include_photo"] = False
    if payload.include_photo is not None:
        effective_template = payload.template_id or _normalize_template_id(existing.get("template_name"))
        update_fields["include_photo"] = False if effective_template == "ats_safe" else payload.include_photo
    if payload.content is not None or payload.section_order is not None:
        existing_content = existing.get("generated_content") or {}
        if payload.content is not None:
            content_payload = payload.content.model_dump(mode="json")
        elif isinstance(existing_content, dict):
            content_payload = dict(existing_content)
        else:
            content_payload = {}

        if isinstance(existing_content, dict) and isinstance(existing_content.get("tips"), list):
            content_payload["tips"] = existing_content["tips"]

        if payload.section_order is not None:
            content_payload["section_order"] = _normalize_section_order(payload.section_order)
        elif isinstance(existing_content, dict) and "section_order" in existing_content:
            content_payload["section_order"] = _normalize_section_order(
                existing_content.get("section_order")
            )
        update_fields["generated_content"] = content_payload

    if not update_fields:
        return _row_to_version_out(existing)

    client = get_user_client(user.access_token)
    res = (
        client.table("resumes")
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
    client.table("resumes").delete().eq("id", version_id).eq("owner_user_id", user.id).execute()
    return {"deleted": True, "id": version_id}


@router.get("/versions/{version_id}/export")
def export_version(
    version_id: str,
    format: ExportFormat = Query("pdf"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    version = _row_to_version_out(_get_owned_version_row(user, version_id))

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
            section_order=version.section_order,
            target_role=version.target_role,
        )
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        filename = _safe_filename(version.version_label, "docx")
    else:
        file_bytes = render_resume_pdf(
            version.content,
            template_id=version.template_id,
            include_photo=version.include_photo,
            photo_bytes=photo_bytes,
            section_order=version.section_order,
            target_role=version.target_role,
        )
        media_type = "application/pdf"
        filename = _safe_filename(version.version_label, "pdf")

    return Response(
        content=file_bytes,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
