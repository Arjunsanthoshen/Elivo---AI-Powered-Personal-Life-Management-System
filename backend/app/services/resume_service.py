import io
import json
import logging
import time
from typing import Any

from docx import Document as DocxDocument
from docx.shared import Inches, Pt, RGBColor
from fastapi import HTTPException, status
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image as RLImage
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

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

KEYWORD_MATCH_PROMPT = """You are an ATS resume keyword analyzer.
Extract the core technical/role requirements from the job description and compare them STRICTLY against the user's selected resume items.
Return strict JSON matching this exact schema:
{
  "matched_keywords": ["string"],
  "missing_keywords": [
    { "keyword": "string", "suggested_section": "Skills | Projects | Internships | Education | Certifications & Achievements" }
  ]
}
Rules:
- Only list a keyword in matched_keywords if it is genuinely supported by the user's selected items.
- Extract at most 12 high-signal keywords from the job description.
- Output valid JSON only, with no markdown fences or extra commentary."""

RESUME_DRAFT_PROMPT = """You are an honest, ATS-focused resume writer.
Draft resume sections using ONLY the provided user-selected records.
Return strict JSON matching this exact schema:
{
  "summary": "string",
  "skills": ["string"],
  "education": [
    { "degree": "string", "institution": "string", "date_range": "string", "details": "string" }
  ],
  "internships": [
    { "role": "string", "organization": "string", "date_range": "string", "bullets": ["string"] }
  ],
  "projects": [
    { "name": "string", "tech_stack": "string", "date_range": "string", "bullets": ["string"] }
  ],
  "certifications_achievements": ["string"],
  "tips": ["string"]
}
Strict Rules:
- NEVER invent employers, degrees, institutions, dates, project names, or certifications not present in the provided source records.
- Preserve exact institution names, degrees, company names, project names, and date ranges from the source records.
- Write a concise 2-3 line summary tailored to the target role (and job description if provided).
- Include 1-3 short actionable tips (e.g. suggesting adding measurable metrics to project bullets) without fabricating metrics.
- Output valid JSON only, with no markdown fences or extra commentary."""


def _call_gemini_json(prompt: str, *, temperature: float = 0.1) -> str:
    settings = get_settings()
    if not settings.gemini_api_key:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="GEMINI_API_KEY is not configured on the server.",
        )

    client = genai.Client(api_key=settings.gemini_api_key)
    last_exc: Exception | None = None

    for attempt in range(3):
        try:
            response = client.models.generate_content(
                model=settings.gemini_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=temperature,
                ),
            )
            raw = (response.text or "").strip()
            if not raw:
                raise ValueError("Gemini API returned an empty JSON response.")
            return raw
        except genai_errors.ServerError as exc:
            last_exc = exc
            if getattr(exc, "code", None) == 503 and attempt < 2:
                time.sleep(0.8 * (attempt + 1))
                continue
            logger.exception("Gemini server error during resume request")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="AI service is temporarily unavailable (503). Please retry shortly.",
            ) from exc
        except Exception as exc:
            logger.exception("Gemini failure during resume request")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"AI resume service failed: {exc}",
            ) from exc

    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=f"AI service unavailable after retries: {last_exc}",
    )


def match_keywords_with_gemini(
    *,
    target_role: str,
    job_description: str | None,
    selected_texts: list[str],
) -> KeywordMatchResponse:
    jd = (job_description or "").strip()
    if not jd:
        return KeywordMatchResponse(
            skipped=True,
            matched_keywords=[],
            missing_keywords=[],
            match_count=0,
            total_keywords=0,
        )

    prompt = (
        f"{KEYWORD_MATCH_PROMPT}\n\n"
        f"Target Role: {target_role.strip()}\n"
        f"Job Description:\n{jd}\n\n"
        f"User Selected Items:\n" + "\n".join(f"- {t}" for t in selected_texts)
    )
    raw = _call_gemini_json(prompt, temperature=0.0)
    try:
        parsed = GeminiKeywordMatchPayload.model_validate_json(raw)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Invalid keyword match response from AI: {exc}",
        ) from exc

    matched = len(parsed.matched_keywords)
    total = matched + len(parsed.missing_keywords)
    return KeywordMatchResponse(
        skipped=False,
        matched_keywords=parsed.matched_keywords,
        missing_keywords=parsed.missing_keywords,
        match_count=matched,
        total_keywords=total,
    )


def collect_selected_items(
    source: ResumeSourceDataResponse,
    selected_ids: list[str],
) -> dict[str, list[SourceItem]]:
    id_set = set(selected_ids)
    return {
        "education": [i for i in source.education if not id_set or i.id in id_set],
        "skills": [i for i in source.skills if not id_set or i.id in id_set],
        "projects": [i for i in source.projects if not id_set or i.id in id_set],
        "internships": [i for i in source.internships if not id_set or i.id in id_set],
        "certifications_achievements": [
            i for i in source.certifications_achievements if not id_set or i.id in id_set
        ],
    }


def generate_resume_with_gemini(
    *,
    source: ResumeSourceDataResponse,
    target_role: str,
    job_description: str | None,
    selected_item_ids: list[str],
) -> tuple[ResumeContent, list[str]]:
    grouped = collect_selected_items(source, selected_item_ids)
    serialized_records = {
        section: [item.model_dump() for item in items]
        for section, items in grouped.items()
    }

    jd_block = f"\nTarget Job Description:\n{job_description.strip()}\n" if job_description else ""
    prompt = (
        f"{RESUME_DRAFT_PROMPT}\n\n"
        f"Target Role: {target_role.strip()}\n"
        f"{jd_block}"
        f"Selected Source Records (JSON):\n{json.dumps(serialized_records, ensure_ascii=False)}"
    )
    raw = _call_gemini_json(prompt, temperature=0.1)
    try:
        draft = GeminiResumeDraftPayload.model_validate_json(raw)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Invalid resume draft response from AI: {exc}",
        ) from exc

    content = ResumeContent(
        contact=source.contact,
        summary=draft.summary,
        skills=draft.skills,
        education=draft.education,
        internships=draft.internships,
        projects=draft.projects,
        certifications_achievements=draft.certifications_achievements,
    )
    return content, draft.tips


def _format_contact_line(content: ResumeContent) -> str:
    c = content.contact
    parts = [p.strip() for p in [c.email, c.phone, c.location, c.linkedin_url, c.github_url] if p and p.strip()]
    return " | ".join(parts)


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


def render_resume_pdf(
    content: ResumeContent,
    *,
    template_id: TemplateId,
    include_photo: bool,
    photo_bytes: bytes | None = None,
    section_order: list[ResumeSectionKey] | None = None,
) -> bytes:
    """Render saved/edited resume content to PDF via ReportLab."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=15 * mm,
        bottomMargin=15 * mm,
        title=content.contact.full_name or "Elivo Resume",
    )

    is_ats = template_id == "ats_safe"
    accent = colors.HexColor("#0F172A") if is_ats else colors.HexColor("#0F766E")
    ink = colors.HexColor("#0F172A")
    muted = colors.HexColor("#475569")

    styles = getSampleStyleSheet()
    name_style = ParagraphStyle(
        "Name",
        parent=styles["Title"],
        fontName="Helvetica-Bold",
        fontSize=18,
        leading=22,
        alignment=0,
        textColor=ink,
        spaceAfter=2,
    )
    contact_style = ParagraphStyle(
        "Contact",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.2,
        leading=12.5,
        textColor=muted,
        spaceAfter=10,
    )
    heading_style = ParagraphStyle(
        "SectionHeading",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=11,
        leading=14,
        textColor=accent,
        spaceBefore=9,
        spaceAfter=4,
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
        leading=13,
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

    if include_photo and not is_ats and photo_bytes:
        try:
            story.append(RLImage(io.BytesIO(photo_bytes), width=22 * mm, height=22 * mm))
            story.append(Spacer(1, 4))
        except Exception:
            pass

    story.append(Paragraph(content.contact.full_name or "Candidate Name", name_style))
    contact_line = _format_contact_line(content)
    if contact_line:
        story.append(Paragraph(contact_line, contact_style))

    if content.summary.strip():
        story.append(Paragraph("SUMMARY", heading_style))
        story.append(Paragraph(content.summary.strip(), body_style))

    for section_key in _ordered_sections(section_order):
        if section_key == "skills" and content.skills:
            story.append(Paragraph("SKILLS", heading_style))
            story.append(Paragraph(", ".join(content.skills), body_style))
        elif section_key == "education" and content.education:
            story.append(Paragraph("EDUCATION", heading_style))
            for edu in content.education:
                header = f"{edu.degree} — {edu.institution}"
                if edu.date_range:
                    header += f" ({edu.date_range})"
                story.append(Paragraph(header, item_title_style))
                if edu.details:
                    story.append(Paragraph(edu.details, body_style))
        elif section_key == "internships" and content.internships:
            story.append(Paragraph("INTERNSHIPS", heading_style))
            for exp in content.internships:
                header = f"{exp.role} — {exp.organization}"
                if exp.date_range:
                    header += f" ({exp.date_range})"
                story.append(Paragraph(header, item_title_style))
                for bullet in exp.bullets:
                    story.append(Paragraph(f"• {bullet}", bullet_style))
        elif section_key == "projects" and content.projects:
            story.append(Paragraph("PROJECTS", heading_style))
            for proj in content.projects:
                header = proj.name
                if proj.tech_stack:
                    header += f" | {proj.tech_stack}"
                if proj.date_range:
                    header += f" ({proj.date_range})"
                story.append(Paragraph(header, item_title_style))
                for bullet in proj.bullets:
                    story.append(Paragraph(f"• {bullet}", bullet_style))
        elif section_key == "certifications_achievements" and content.certifications_achievements:
            story.append(Paragraph("CERTIFICATIONS & ACHIEVEMENTS", heading_style))
            for cert in content.certifications_achievements:
                story.append(Paragraph(f"• {cert}", bullet_style))

    doc.build(story)
    return buf.getvalue()


def render_resume_docx(
    content: ResumeContent,
    *,
    template_id: TemplateId,
    include_photo: bool,
    photo_bytes: bytes | None = None,
    section_order: list[ResumeSectionKey] | None = None,
) -> bytes:
    """Render saved/edited resume content to an editable ATS-friendly DOCX."""
    doc = DocxDocument()
    is_ats = template_id == "ats_safe"
    accent_rgb = RGBColor(0x0F, 0x17, 0x2A) if is_ats else RGBColor(0x0F, 0x76, 0x6E)

    if include_photo and not is_ats and photo_bytes:
        try:
            doc.add_picture(io.BytesIO(photo_bytes), width=Inches(1.0))
        except Exception:
            pass

    title_p = doc.add_paragraph()
    title_run = title_p.add_run(content.contact.full_name or "Candidate Name")
    title_run.bold = True
    title_run.font.size = Pt(18)
    title_run.font.color.rgb = RGBColor(0x0F, 0x17, 0x2A)

    contact_line = _format_contact_line(content)
    if contact_line:
        c_p = doc.add_paragraph(contact_line)
        c_p.runs[0].font.size = Pt(9.5)
        c_p.runs[0].font.color.rgb = RGBColor(0x47, 0x55, 0x69)

    def add_section_heading(label: str) -> None:
        p = doc.add_paragraph()
        run = p.add_run(label)
        run.bold = True
        run.font.size = Pt(11)
        run.font.color.rgb = accent_rgb

    if content.summary.strip():
        add_section_heading("SUMMARY")
        doc.add_paragraph(content.summary.strip())

    for section_key in _ordered_sections(section_order):
        if section_key == "skills" and content.skills:
            add_section_heading("SKILLS")
            doc.add_paragraph(", ".join(content.skills))
        elif section_key == "education" and content.education:
            add_section_heading("EDUCATION")
            for edu in content.education:
                header = f"{edu.degree} — {edu.institution}"
                if edu.date_range:
                    header += f" ({edu.date_range})"
                p = doc.add_paragraph()
                r = p.add_run(header)
                r.bold = True
                if edu.details:
                    doc.add_paragraph(edu.details)
        elif section_key == "internships" and content.internships:
            add_section_heading("INTERNSHIPS")
            for exp in content.internships:
                header = f"{exp.role} — {exp.organization}"
                if exp.date_range:
                    header += f" ({exp.date_range})"
                p = doc.add_paragraph()
                r = p.add_run(header)
                r.bold = True
                for bullet in exp.bullets:
                    doc.add_paragraph(bullet, style="List Bullet")
        elif section_key == "projects" and content.projects:
            add_section_heading("PROJECTS")
            for proj in content.projects:
                header = proj.name
                if proj.tech_stack:
                    header += f" | {proj.tech_stack}"
                if proj.date_range:
                    header += f" ({proj.date_range})"
                p = doc.add_paragraph()
                r = p.add_run(header)
                r.bold = True
                for bullet in proj.bullets:
                    doc.add_paragraph(bullet, style="List Bullet")
        elif section_key == "certifications_achievements" and content.certifications_achievements:
            add_section_heading("CERTIFICATIONS & ACHIEVEMENTS")
            for cert in content.certifications_achievements:
                doc.add_paragraph(cert, style="List Bullet")

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
