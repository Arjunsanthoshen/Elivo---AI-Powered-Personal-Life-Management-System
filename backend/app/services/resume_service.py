import io
import json
import logging
import re
import time
from datetime import datetime
from typing import Any
from xml.sax.saxutils import escape

from docx import Document as DocxDocument
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor
from fastapi import HTTPException, status
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    HRFlowable,
    Image as RLImage,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.core.config import get_settings
from app.schemas.resume import (
    DEFAULT_SECTION_ORDER,
    GeminiKeywordMatchPayload,
    GeminiResumeDraftPayload,
    KeywordMatchResponse,
    ResumeContent,
    ResumeSectionKey,
    ResumeSourceDataResponse,
    SourceItem,
    TemplateId,
)

logger = logging.getLogger(__name__)

_ISO_DATE_RE = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")
_COMPACT_RANGE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\s*[-–—]+\s*(\d{4}-\d{2}-\d{2})\b")

KEYWORD_MATCH_PROMPT = """You are an ATS resume keyword analyzer.
Extract the core technical/role requirements from the job description and compare them STRICTLY against the user's selected resume items.
Return valid JSON matching the schema with:
- matched_keywords: list of keywords from the job description clearly present in the selected resume items
- missing_keywords: list of { "keyword": string, "suggested_section": string } for important JD keywords absent from the selected items
Keep lists concise (max 15 total keywords). Do not invent facts."""

RESUME_DRAFT_PROMPT = """You are an expert ATS resume writer.
Draft a tailored, concise resume specifically targeted at the given target_role using ONLY the provided selected source records and contact details.
STRICT GROUNDING & ROLE-TAILORING RULES:
1. NEVER invent employers, degrees, institutions, projects, dates, certifications, metrics, or skills not present in the provided source records.
2. Preserve exact institution names, degrees, organizations, project names, and dates.
3. Summary: write 2-3 concise, impact-oriented lines specifically positioning the candidate for target_role (and the optional job description if provided).
4. Skills: keep all relevant skills from the user's selected records, but reorder and prioritise them so the skills most directly relevant to target_role appear first. Do not add any skills not present in the source data.
5. Internships & Projects: reframe existing bullet points to emphasize the responsibilities, tools, and outcomes most relevant to target_role (for example, highlighting UI/React work for Frontend Developer vs. API/SQL work for Backend Developer), strictly grounded in the source data without fabricating metrics or facts.
6. Return valid JSON matching the schema, plus 1-3 short actionable improvement tips in "tips"."""


def format_human_date_range(raw: str) -> str:
    """Convert raw ISO dates (e.g., 2024-05-15-2024-07-31) to 'May 2024 – Jul 2024'."""
    text = (raw or "").strip()
    if not text:
        return ""

    def _fmt_iso(iso_str: str) -> str:
        try:
            dt = datetime.strptime(iso_str, "%Y-%m-%d")
            return dt.strftime("%b %Y")
        except ValueError:
            return iso_str

    text = _COMPACT_RANGE_RE.sub(
        lambda m: f"{_fmt_iso(m.group(1))} \u2013 {_fmt_iso(m.group(2))}",
        text,
    )
    text = _ISO_DATE_RE.sub(lambda m: _fmt_iso(m.group(0)), text)
    return text


def _call_gemini_json(
    prompt: str,
    *,
    temperature: float = 0.1,
    response_schema: Any = None,
) -> str:
    settings = get_settings()
    if not settings.gemini_api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GEMINI_API_KEY is not configured on the backend",
        )

    client = genai.Client(api_key=settings.gemini_api_key)
    max_attempts = 3
    last_error: Exception | None = None

    config_kwargs: dict[str, Any] = {
        "response_mime_type": "application/json",
        "temperature": temperature,
    }
    if response_schema is not None:
        config_kwargs["response_schema"] = response_schema

    for attempt in range(max_attempts):
        try:
            response = client.models.generate_content(
                model=settings.gemini_model,
                contents=[prompt],
                config=types.GenerateContentConfig(**config_kwargs),
            )
            raw_text = (response.text or "").strip()
            if not raw_text:
                raise ValueError("Gemini returned an empty response")
            return raw_text
        except genai_errors.APIError as exc:
            last_error = exc
            if exc.code == 503 and attempt < max_attempts - 1:
                time.sleep(1.5 * (attempt + 1))
                continue
            logger.exception("Gemini API error during resume operation")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE
                if exc.code == 503
                else status.HTTP_502_BAD_GATEWAY,
                detail="Resume AI service is temporarily unavailable. Please retry.",
            ) from exc
        except Exception as exc:
            last_error = exc
            logger.exception("Unexpected error calling Gemini for resume")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Resume AI processing failed. Please retry.",
            ) from exc

    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=f"Resume AI service unavailable: {last_error}",
    )


def match_keywords_with_gemini(
    *,
    target_role: str,
    job_description: str | None,
    selected_texts: list[str],
) -> KeywordMatchResponse:
    jd = (job_description or "").strip()
    if not jd:
        return KeywordMatchResponse(skipped=True)

    prompt = (
        f"{KEYWORD_MATCH_PROMPT}\n\n"
        f"Target Role: {target_role}\n"
        f"Job Description:\n{jd}\n\n"
        f"Selected Resume Records:\n" + "\n".join(f"- {item}" for item in selected_texts)
    )

    raw_text = _call_gemini_json(
        prompt,
        temperature=0.1,
        response_schema=GeminiKeywordMatchPayload,
    )
    try:
        parsed = GeminiKeywordMatchPayload.model_validate_json(raw_text)
    except Exception as exc:
        logger.warning("Failed to parse Gemini keyword match JSON: %s", raw_text)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to parse keyword match output from AI.",
        ) from exc

    matched = [k.strip() for k in parsed.matched_keywords if k.strip()]
    missing = [m for m in parsed.missing_keywords if m.keyword.strip()]
    total = len(matched) + len(missing)

    return KeywordMatchResponse(
        skipped=False,
        matched_keywords=matched,
        missing_keywords=missing,
        match_count=len(matched),
        total_keywords=total,
    )


def collect_selected_items(
    source: ResumeSourceDataResponse,
    selected_ids: list[str],
) -> dict[str, list[SourceItem]]:
    id_set = set(selected_ids)
    return {
        "education": [item for item in source.education if item.id in id_set],
        "skills": [item for item in source.skills if item.id in id_set],
        "projects": [item for item in source.projects if item.id in id_set],
        "internships": [item for item in source.internships if item.id in id_set],
        "certifications_achievements": [
            item for item in source.certifications_achievements if item.id in id_set
        ],
    }


def _normalize_gemini_draft_json(raw_text: str) -> dict[str, Any]:
    data = json.loads(raw_text)
    if not isinstance(data, dict):
        return {}

    raw_internships = data.get("internships") or data.get("experience") or []
    internships: list[dict[str, Any]] = []
    if isinstance(raw_internships, list):
        for entry in raw_internships:
            if isinstance(entry, dict):
                bullets = entry.get("bullets") or entry.get("details") or []
                if isinstance(bullets, str):
                    bullets = [bullets]
                internships.append(
                    {
                        "role": str(entry.get("role") or entry.get("title") or "").strip(),
                        "organization": str(
                            entry.get("organization") or entry.get("company") or ""
                        ).strip(),
                        "date_range": str(entry.get("date_range") or "").strip(),
                        "bullets": [str(b).strip() for b in bullets if str(b).strip()],
                    }
                )

    raw_projects = data.get("projects") or []
    projects: list[dict[str, Any]] = []
    if isinstance(raw_projects, list):
        for entry in raw_projects:
            if isinstance(entry, dict):
                bullets = entry.get("bullets") or entry.get("details") or []
                if isinstance(bullets, str):
                    bullets = [bullets]
                projects.append(
                    {
                        "name": str(entry.get("name") or entry.get("title") or "").strip(),
                        "tech_stack": str(
                            entry.get("tech_stack") or entry.get("subtitle") or ""
                        ).strip(),
                        "date_range": str(entry.get("date_range") or "").strip(),
                        "bullets": [str(b).strip() for b in bullets if str(b).strip()],
                    }
                )

    raw_edu = data.get("education") or []
    education: list[dict[str, Any]] = []
    if isinstance(raw_edu, list):
        for entry in raw_edu:
            if isinstance(entry, dict):
                details_val = entry.get("details") or ""
                if isinstance(details_val, list):
                    details_val = "; ".join(str(d).strip() for d in details_val if str(d).strip())
                education.append(
                    {
                        "degree": str(entry.get("degree") or entry.get("title") or "").strip(),
                        "institution": str(
                            entry.get("institution") or entry.get("organization") or ""
                        ).strip(),
                        "date_range": str(entry.get("date_range") or "").strip(),
                        "details": str(details_val).strip(),
                    }
                )

    raw_certs = data.get("certifications_achievements") or data.get("certifications") or []
    certs: list[str] = []
    if isinstance(raw_certs, list):
        for entry in raw_certs:
            if isinstance(entry, str) and entry.strip():
                certs.append(entry.strip())
            elif isinstance(entry, dict):
                name = str(entry.get("name") or entry.get("title") or "").strip()
                issuer = str(entry.get("issuer") or entry.get("organization") or "").strip()
                date_range = str(entry.get("date_range") or "").strip()
                label = " — ".join(p for p in (name, issuer) if p)
                if date_range:
                    label = f"{label} ({date_range})" if label else date_range
                if label:
                    certs.append(label)

    raw_skills = data.get("skills") or []
    skills = [str(s).strip() for s in raw_skills if str(s).strip()] if isinstance(raw_skills, list) else []

    raw_tips = data.get("tips") or []
    tips = [str(t).strip() for t in raw_tips if str(t).strip()] if isinstance(raw_tips, list) else []

    return {
        "summary": str(data.get("summary") or "").strip(),
        "skills": skills,
        "education": education,
        "internships": internships,
        "projects": projects,
        "certifications_achievements": certs,
        "tips": tips,
    }


def generate_resume_with_gemini(
    *,
    source: ResumeSourceDataResponse,
    target_role: str,
    job_description: str | None,
    selected_item_ids: list[str],
) -> tuple[ResumeContent, list[str]]:
    selected = collect_selected_items(source, selected_item_ids)
    jd = (job_description or "").strip()

    prompt = (
        f"{RESUME_DRAFT_PROMPT}\n\n"
        f"Target Role: {target_role}\n"
        f"Job Description: {jd or 'Not provided'}\n\n"
        f"Selected Source Data (JSON):\n"
        f"{json.dumps({k: [item.model_dump() for item in v] for k, v in selected.items()}, indent=2)}"
    )

    raw_text = _call_gemini_json(
        prompt,
        temperature=0.2,
        response_schema=GeminiResumeDraftPayload,
    )
    try:
        draft = GeminiResumeDraftPayload.model_validate(_normalize_gemini_draft_json(raw_text))
    except Exception as exc:
        logger.warning("Failed to parse Gemini resume draft JSON: %s", raw_text)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to parse generated resume from AI.",
        ) from exc

    content = ResumeContent(
        contact=source.contact,
        summary=draft.summary.strip(),
        skills=draft.skills,
        education=draft.education,
        internships=draft.internships,
        projects=draft.projects,
        certifications_achievements=draft.certifications_achievements,
    )
    tips = [tip.strip() for tip in draft.tips if tip.strip()][:3]
    return content, tips


def _format_contact_line(content: ResumeContent) -> str:
    c = content.contact
    parts = [c.email, c.phone, c.linkedin_url, c.github_url, c.location]
    return " | ".join(p.strip() for p in parts if p and p.strip())


def _ordered_sections(section_order: list[ResumeSectionKey] | None) -> list[ResumeSectionKey]:
    seen: set[ResumeSectionKey] = set()
    ordered: list[ResumeSectionKey] = []
    for key in section_order or []:
        if key in DEFAULT_SECTION_ORDER and key not in seen:
            seen.add(key)
            ordered.append(key)
    for key in DEFAULT_SECTION_ORDER:
        if key not in seen:
            ordered.append(key)
    return ordered


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(escape(text), style)


def _append_pdf_section(
    story: list[Any],
    section_key: ResumeSectionKey,
    content: ResumeContent,
    *,
    heading_style: ParagraphStyle,
    item_title_style: ParagraphStyle,
    body_style: ParagraphStyle,
    bullet_style: ParagraphStyle,
    divider_color: colors.Color,
    divider_thickness: float = 0.75,
) -> None:
    def add_heading(label: str) -> None:
        story.append(_p(label, heading_style))
        story.append(
            HRFlowable(
                width="100%",
                thickness=divider_thickness,
                color=divider_color,
                spaceBefore=1,
                spaceAfter=4,
            )
        )

    if section_key == "skills" and content.skills:
        add_heading("SKILLS")
        story.append(_p(", ".join(content.skills), body_style))
    elif section_key == "education" and content.education:
        add_heading("EDUCATION")
        for edu in content.education:
            header = f"{edu.degree} | {edu.institution}" if edu.institution else edu.degree
            date_str = format_human_date_range(edu.date_range)
            if date_str:
                header += f" ({date_str})"
            story.append(_p(header, item_title_style))
            if edu.details:
                story.append(_p(edu.details, body_style))
    elif section_key == "internships" and content.internships:
        add_heading("INTERNSHIPS")
        for exp in content.internships:
            header = f"{exp.role} | {exp.organization}" if exp.organization else exp.role
            date_str = format_human_date_range(exp.date_range)
            if date_str:
                header += f" ({date_str})"
            story.append(_p(header, item_title_style))
            for bullet in exp.bullets:
                story.append(_p(f"\u2022 {bullet}", bullet_style))
    elif section_key == "projects" and content.projects:
        add_heading("PROJECTS")
        for proj in content.projects:
            header = proj.name
            if proj.tech_stack:
                header += f" | {proj.tech_stack}"
            date_str = format_human_date_range(proj.date_range)
            if date_str:
                header += f" ({date_str})"
            story.append(_p(header, item_title_style))
            for bullet in proj.bullets:
                story.append(_p(f"\u2022 {bullet}", bullet_style))
    elif section_key == "certifications_achievements" and content.certifications_achievements:
        add_heading("CERTIFICATIONS & ACHIEVEMENTS")
        for cert in content.certifications_achievements:
            story.append(_p(f"\u2022 {cert}", bullet_style))


def render_resume_pdf(
    content: ResumeContent,
    *,
    template_id: TemplateId,
    include_photo: bool,
    photo_bytes: bytes | None = None,
    section_order: list[ResumeSectionKey] | None = None,
    target_role: str = "",
) -> bytes:
    """Render saved/edited resume content to PDF via ReportLab with 3 distinct templates."""
    buf = io.BytesIO()
    styles = getSampleStyleSheet()
    ordered = _ordered_sections(section_order)

    if template_id == "professional":
        doc = SimpleDocTemplate(
            buf,
            pagesize=A4,
            leftMargin=12 * mm,
            rightMargin=12 * mm,
            topMargin=12 * mm,
            bottomMargin=12 * mm,
            title=content.contact.full_name or "Elivo Resume",
        )
        sidebar_bg = colors.HexColor("#0F3D3E")
        sidebar_rule = colors.HexColor("#2DD4BF")
        main_accent = colors.HexColor("#0F766E")
        ink = colors.HexColor("#0F172A")
        muted = colors.HexColor("#475569")
        divider = colors.HexColor("#CBD5E1")

        side_heading = ParagraphStyle(
            "SideHeading",
            parent=styles["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=9.5,
            leading=12,
            textColor=colors.HexColor("#99F6E4"),
            spaceBefore=8,
            spaceAfter=2,
        )
        side_item_title = ParagraphStyle(
            "SideItemTitle",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=8.8,
            leading=11.5,
            textColor=colors.white,
            spaceAfter=1,
        )
        side_body = ParagraphStyle(
            "SideBody",
            parent=styles["Normal"],
            fontName="Helvetica",
            fontSize=8.5,
            leading=11.5,
            textColor=colors.HexColor("#E2E8F0"),
            spaceAfter=3,
        )
        side_bullet = ParagraphStyle(
            "SideBullet",
            parent=side_body,
            leftIndent=8,
            spaceAfter=2,
        )

        main_name = ParagraphStyle(
            "ProName",
            parent=styles["Title"],
            fontName="Helvetica-Bold",
            fontSize=19,
            leading=23,
            alignment=0,
            textColor=ink,
            spaceAfter=2,
        )
        main_role = ParagraphStyle(
            "ProRole",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=10.5,
            leading=13,
            textColor=main_accent,
            spaceAfter=8,
        )
        main_heading = ParagraphStyle(
            "ProHeading",
            parent=styles["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=10.5,
            leading=13,
            textColor=main_accent,
            spaceBefore=8,
            spaceAfter=2,
        )
        main_item_title = ParagraphStyle(
            "ProItemTitle",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=9.8,
            leading=13,
            textColor=ink,
            spaceAfter=1,
        )
        main_body = ParagraphStyle(
            "ProBody",
            parent=styles["Normal"],
            fontName="Helvetica",
            fontSize=9.2,
            leading=12.8,
            textColor=ink,
            spaceAfter=3,
        )
        main_bullet = ParagraphStyle(
            "ProBullet",
            parent=main_body,
            leftIndent=10,
            spaceAfter=2,
        )

        left_flow: list[Any] = []
        if include_photo and photo_bytes:
            try:
                left_flow.append(RLImage(io.BytesIO(photo_bytes), width=24 * mm, height=24 * mm))
                left_flow.append(Spacer(1, 6))
            except Exception:
                pass

        c = content.contact
        contact_lines = [p.strip() for p in (c.email, c.phone, c.location, c.linkedin_url, c.github_url) if p and p.strip()]
        if contact_lines:
            left_flow.append(_p("CONTACT", side_heading))
            left_flow.append(HRFlowable(width="100%", thickness=0.6, color=sidebar_rule, spaceBefore=1, spaceAfter=4))
            for line in contact_lines:
                left_flow.append(_p(line, side_body))

        sidebar_keys: set[ResumeSectionKey] = {"skills", "education", "certifications_achievements"}
        for key in ordered:
            if key in sidebar_keys:
                _append_pdf_section(
                    left_flow,
                    key,
                    content,
                    heading_style=side_heading,
                    item_title_style=side_item_title,
                    body_style=side_body,
                    bullet_style=side_bullet,
                    divider_color=sidebar_rule,
                    divider_thickness=0.6,
                )

        right_flow: list[Any] = [_p(content.contact.full_name or "Candidate Name", main_name)]
        if target_role.strip():
            right_flow.append(_p(target_role.strip(), main_role))

        if content.summary.strip():
            right_flow.append(_p("SUMMARY", main_heading))
            right_flow.append(HRFlowable(width="100%", thickness=0.85, color=main_accent, spaceBefore=1, spaceAfter=4))
            right_flow.append(_p(content.summary.strip(), main_body))

        main_keys: set[ResumeSectionKey] = {"internships", "projects"}
        for key in ordered:
            if key in main_keys:
                _append_pdf_section(
                    right_flow,
                    key,
                    content,
                    heading_style=main_heading,
                    item_title_style=main_item_title,
                    body_style=main_body,
                    bullet_style=main_bullet,
                    divider_color=divider,
                    divider_thickness=0.75,
                )

        layout_table = Table(
            [[left_flow, right_flow]],
            colWidths=[60 * mm, 126 * mm],
        )
        layout_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (0, -1), sidebar_bg),
                    ("BACKGROUND", (1, 0), (1, -1), colors.white),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (0, -1), 10),
                    ("RIGHTPADDING", (0, 0), (0, -1), 10),
                    ("TOPPADDING", (0, 0), (-1, -1), 12),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 12),
                    ("LEFTPADDING", (1, 0), (1, -1), 14),
                    ("RIGHTPADDING", (1, 0), (1, -1), 6),
                ]
            )
        )
        doc.build([layout_table])
        return buf.getvalue()

    # Single-column templates: ats_safe vs modern
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=15 * mm,
        bottomMargin=15 * mm,
        title=content.contact.full_name or "Elivo Resume",
    )

    is_modern = template_id == "modern"
    ink = colors.HexColor("#0F172A")
    muted = colors.HexColor("#475569")
    accent = colors.HexColor("#0F766E") if is_modern else ink
    divider_color = colors.HexColor("#0D9488") if is_modern else colors.HexColor("#CBD5E1")

    name_style = ParagraphStyle(
        "Name",
        parent=styles["Title"],
        fontName="Helvetica-Bold",
        fontSize=19 if is_modern else 18,
        leading=23,
        alignment=0,
        textColor=colors.white if is_modern else ink,
        spaceAfter=2,
    )
    role_style = ParagraphStyle(
        "Role",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=10.5,
        leading=13,
        textColor=colors.HexColor("#CCFBF1") if is_modern else muted,
        spaceAfter=3,
    )
    contact_style = ParagraphStyle(
        "Contact",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.2,
        leading=12.5,
        textColor=colors.HexColor("#E2E8F0") if is_modern else muted,
        spaceAfter=0 if is_modern else 8,
    )
    heading_style = ParagraphStyle(
        "SectionHeading",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=11,
        leading=14,
        textColor=accent,
        spaceBefore=10 if is_modern else 8,
        spaceAfter=2,
    )
    item_title_style = ParagraphStyle(
        "ItemTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=10,
        leading=13,
        textColor=ink,
        spaceAfter=1,
    )
    body_style = ParagraphStyle(
        "Body",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=13.5 if is_modern else 13,
        textColor=ink,
        spaceAfter=3,
    )
    bullet_style = ParagraphStyle(
        "Bullet",
        parent=body_style,
        leftIndent=12,
        spaceAfter=2,
    )

    story: list[Any] = []
    contact_line = _format_contact_line(content)

    if is_modern:
        banner_flow: list[Any] = [_p(content.contact.full_name or "Candidate Name", name_style)]
        if target_role.strip():
            banner_flow.append(_p(target_role.strip(), role_style))
        if contact_line:
            banner_flow.append(_p(contact_line, contact_style))

        if include_photo and photo_bytes:
            try:
                img = RLImage(io.BytesIO(photo_bytes), width=20 * mm, height=20 * mm)
                banner = Table([[banner_flow, img]], colWidths=[152 * mm, 26 * mm])
            except Exception:
                banner = Table([[banner_flow]], colWidths=[178 * mm])
        else:
            banner = Table([[banner_flow]], colWidths=[178 * mm])

        banner.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#0F766E")),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 12),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                    ("TOPPADDING", (0, 0), (-1, -1), 10),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
                ]
            )
        )
        story.append(banner)
        story.append(Spacer(1, 6))
    else:
        story.append(_p(content.contact.full_name or "Candidate Name", name_style))
        if target_role.strip():
            story.append(_p(target_role.strip(), role_style))
        if contact_line:
            story.append(_p(contact_line, contact_style))

    if content.summary.strip():
        story.append(_p("SUMMARY", heading_style))
        story.append(
            HRFlowable(
                width="100%",
                thickness=1.1 if is_modern else 0.75,
                color=divider_color,
                spaceBefore=1,
                spaceAfter=4,
            )
        )
        if is_modern:
            summary_box = Table([[_p(content.summary.strip(), body_style)]], colWidths=[178 * mm])
            summary_box.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#ECFDFB")),
                        ("LINEBEFORE", (0, 0), (0, -1), 3, colors.HexColor("#0D9488")),
                        ("LEFTPADDING", (0, 0), (-1, -1), 10),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                        ("TOPPADDING", (0, 0), (-1, -1), 6),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ]
                )
            )
            story.append(summary_box)
        else:
            story.append(_p(content.summary.strip(), body_style))

    for section_key in ordered:
        _append_pdf_section(
            story,
            section_key,
            content,
            heading_style=heading_style,
            item_title_style=item_title_style,
            body_style=body_style,
            bullet_style=bullet_style,
            divider_color=divider_color,
            divider_thickness=1.1 if is_modern else 0.75,
        )

    doc.build(story)
    return buf.getvalue()


def _set_docx_bottom_border(paragraph: Any, color_hex: str) -> None:
    p_pr = paragraph._p.get_or_add_pPr()
    p_bdr = parse_xml(
        f'<w:pBdr {nsdecls("w")}><w:bottom w:val="single" w:sz="6" w:space="2" w:color="{color_hex}"/></w:pBdr>'
    )
    p_pr.append(p_bdr)


def _shade_docx_cell(cell: Any, fill_hex: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex}"/>')
    tc_pr.append(shd)


def _set_docx_cell_margins(cell: Any, top: int = 120, bottom: int = 120, left: int = 160, right: int = 160) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_mar = OxmlElement("w:tcMar")
    for side, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tc_mar.append(node)
    tc_pr.append(tc_mar)


def _append_docx_section(
    container: Any,
    section_key: ResumeSectionKey,
    content: ResumeContent,
    *,
    heading_color: RGBColor,
    border_hex: str,
    text_color: RGBColor,
    bullet_style_name: str | None = "List Bullet",
) -> None:
    def add_heading(label: str) -> None:
        p = container.add_paragraph()
        run = p.add_run(label)
        run.bold = True
        run.font.size = Pt(10.5)
        run.font.color.rgb = heading_color
        _set_docx_bottom_border(p, border_hex)

    def add_text(text: str, *, bold: bool = False, bullet: bool = False) -> None:
        if bullet and bullet_style_name:
            try:
                p = container.add_paragraph(style=bullet_style_name)
                r = p.add_run(text)
            except KeyError:
                p = container.add_paragraph()
                r = p.add_run(f"\u2022 {text}")
        else:
            p = container.add_paragraph()
            r = p.add_run(f"\u2022 {text}" if bullet else text)
        r.bold = bold
        r.font.size = Pt(9.5)
        r.font.color.rgb = text_color

    if section_key == "skills" and content.skills:
        add_heading("SKILLS")
        add_text(", ".join(content.skills))
    elif section_key == "education" and content.education:
        add_heading("EDUCATION")
        for edu in content.education:
            header = f"{edu.degree} | {edu.institution}" if edu.institution else edu.degree
            date_str = format_human_date_range(edu.date_range)
            if date_str:
                header += f" ({date_str})"
            add_text(header, bold=True)
            if edu.details:
                add_text(edu.details)
    elif section_key == "internships" and content.internships:
        add_heading("INTERNSHIPS")
        for exp in content.internships:
            header = f"{exp.role} | {exp.organization}" if exp.organization else exp.role
            date_str = format_human_date_range(exp.date_range)
            if date_str:
                header += f" ({date_str})"
            add_text(header, bold=True)
            for bullet in exp.bullets:
                add_text(bullet, bullet=True)
    elif section_key == "projects" and content.projects:
        add_heading("PROJECTS")
        for proj in content.projects:
            header = proj.name
            if proj.tech_stack:
                header += f" | {proj.tech_stack}"
            date_str = format_human_date_range(proj.date_range)
            if date_str:
                header += f" ({date_str})"
            add_text(header, bold=True)
            for bullet in proj.bullets:
                add_text(bullet, bullet=True)
    elif section_key == "certifications_achievements" and content.certifications_achievements:
        add_heading("CERTIFICATIONS & ACHIEVEMENTS")
        for cert in content.certifications_achievements:
            add_text(cert, bullet=True)


def render_resume_docx(
    content: ResumeContent,
    *,
    template_id: TemplateId,
    include_photo: bool,
    photo_bytes: bytes | None = None,
    section_order: list[ResumeSectionKey] | None = None,
    target_role: str = "",
) -> bytes:
    """Render saved/edited resume content to an editable DOCX matching the 3 templates."""
    doc = DocxDocument()
    ordered = _ordered_sections(section_order)
    ink = RGBColor(0x0F, 0x17, 0x2A)
    muted = RGBColor(0x47, 0x55, 0x69)

    if template_id == "professional":
        table = doc.add_table(rows=1, cols=2)
        table.autofit = False
        left_cell, right_cell = table.rows[0].cells
        left_cell.width = Inches(2.2)
        right_cell.width = Inches(4.5)
        _shade_docx_cell(left_cell, "0F3D3E")
        _set_docx_cell_margins(left_cell, 160, 160, 160, 160)
        _set_docx_cell_margins(right_cell, 160, 160, 200, 120)

        # Clear default empty paragraphs in cells
        left_cell.paragraphs[0].text = ""
        right_cell.paragraphs[0].text = ""

        if include_photo and photo_bytes:
            try:
                p_img = left_cell.paragraphs[0]
                p_img.add_run().add_picture(io.BytesIO(photo_bytes), width=Inches(0.95))
            except Exception:
                pass

        c = content.contact
        contact_lines = [p.strip() for p in (c.email, c.phone, c.location, c.linkedin_url, c.github_url) if p and p.strip()]
        if contact_lines:
            p_ch = left_cell.add_paragraph()
            r_ch = p_ch.add_run("CONTACT")
            r_ch.bold = True
            r_ch.font.size = Pt(10)
            r_ch.font.color.rgb = RGBColor(0x99, 0xF6, 0xE4)
            _set_docx_bottom_border(p_ch, "2DD4BF")
            for line in contact_lines:
                p_c = left_cell.add_paragraph()
                r_c = p_c.add_run(line)
                r_c.font.size = Pt(9)
                r_c.font.color.rgb = RGBColor(0xE2, 0xE8, 0xF0)

        for key in ordered:
            if key in ("skills", "education", "certifications_achievements"):
                _append_docx_section(
                    left_cell,
                    key,
                    content,
                    heading_color=RGBColor(0x99, 0xF6, 0xE4),
                    border_hex="2DD4BF",
                    text_color=RGBColor(0xFF, 0xFF, 0xFF),
                    bullet_style_name=None,
                )

        p_name = right_cell.paragraphs[0]
        r_name = p_name.add_run(content.contact.full_name or "Candidate Name")
        r_name.bold = True
        r_name.font.size = Pt(18)
        r_name.font.color.rgb = ink

        if target_role.strip():
            p_role = right_cell.add_paragraph()
            r_role = p_role.add_run(target_role.strip())
            r_role.bold = True
            r_role.font.size = Pt(10.5)
            r_role.font.color.rgb = RGBColor(0x0F, 0x76, 0x6E)

        if content.summary.strip():
            p_sum_h = right_cell.add_paragraph()
            r_sum_h = p_sum_h.add_run("SUMMARY")
            r_sum_h.bold = True
            r_sum_h.font.size = Pt(10.5)
            r_sum_h.font.color.rgb = RGBColor(0x0F, 0x76, 0x6E)
            _set_docx_bottom_border(p_sum_h, "0D9488")
            p_sum = right_cell.add_paragraph()
            r_sum = p_sum.add_run(content.summary.strip())
            r_sum.font.size = Pt(9.5)
            r_sum.font.color.rgb = ink

        for key in ordered:
            if key in ("internships", "projects"):
                _append_docx_section(
                    right_cell,
                    key,
                    content,
                    heading_color=RGBColor(0x0F, 0x76, 0x6E),
                    border_hex="CBD5E1",
                    text_color=ink,
                    bullet_style_name=None,
                )

        buf = io.BytesIO()
        doc.save(buf)
        return buf.getvalue()

    is_modern = template_id == "modern"
    accent_rgb = RGBColor(0x0F, 0x76, 0x6E) if is_modern else ink
    border_hex = "0D9488" if is_modern else "CBD5E1"
    contact_line = _format_contact_line(content)

    if is_modern:
        banner = doc.add_table(rows=1, cols=1)
        cell = banner.rows[0].cells[0]
        cell.width = Inches(6.7)
        _shade_docx_cell(cell, "0F766E")
        _set_docx_cell_margins(cell, 140, 140, 180, 180)
        p_n = cell.paragraphs[0]
        r_n = p_n.add_run(content.contact.full_name or "Candidate Name")
        r_n.bold = True
        r_n.font.size = Pt(18)
        r_n.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        if target_role.strip():
            p_r = cell.add_paragraph()
            r_r = p_r.add_run(target_role.strip())
            r_r.bold = True
            r_r.font.size = Pt(10.5)
            r_r.font.color.rgb = RGBColor(0xCC, 0xFB, 0xF1)
        if contact_line:
            p_c = cell.add_paragraph()
            r_c = p_c.add_run(contact_line)
            r_c.font.size = Pt(9.2)
            r_c.font.color.rgb = RGBColor(0xE2, 0xE8, 0xF0)
    else:
        title_p = doc.add_paragraph()
        title_run = title_p.add_run(content.contact.full_name or "Candidate Name")
        title_run.bold = True
        title_run.font.size = Pt(18)
        title_run.font.color.rgb = ink
        if target_role.strip():
            r_p = doc.add_paragraph()
            r_run = r_p.add_run(target_role.strip())
            r_run.bold = True
            r_run.font.size = Pt(10.5)
            r_run.font.color.rgb = muted
        if contact_line:
            c_p = doc.add_paragraph(contact_line)
            c_p.runs[0].font.size = Pt(9.5)
            c_p.runs[0].font.color.rgb = muted

    if content.summary.strip():
        p_sum_h = doc.add_paragraph()
        r_sum_h = p_sum_h.add_run("SUMMARY")
        r_sum_h.bold = True
        r_sum_h.font.size = Pt(10.5)
        r_sum_h.font.color.rgb = accent_rgb
        _set_docx_bottom_border(p_sum_h, border_hex)
        p_sum = doc.add_paragraph(content.summary.strip())
        p_sum.runs[0].font.size = Pt(9.5)
        p_sum.runs[0].font.color.rgb = ink

    for section_key in ordered:
        _append_docx_section(
            doc,
            section_key,
            content,
            heading_color=accent_rgb,
            border_hex=border_hex,
            text_color=ink,
        )

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
