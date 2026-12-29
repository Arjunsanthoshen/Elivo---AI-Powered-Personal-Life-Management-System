import io
import json
import logging
import re
import time
from datetime import datetime
from typing import Any
from xml.sax.saxutils import escape

from docx import Document as DocxDocument
from docx.enum.text import WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor
from fastapi import HTTPException, status
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from PIL import Image as PILImage
from PIL import ImageDraw
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import (
    Flowable,
    Frame,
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


def _clean_link(url: str) -> str:
    cleaned = (url or "").strip()
    for prefix in ("https://", "http://"):
        if cleaned.lower().startswith(prefix):
            cleaned = cleaned[len(prefix) :]
    if cleaned.lower().startswith("www."):
        cleaned = cleaned[4:]
    return cleaned.rstrip("/")


def _spaced_label(text: str) -> str:
    return " ".join(list(text.upper()))


def _make_circular_photo_png(photo_bytes: bytes, size_px: int = 320) -> bytes | None:
    try:
        with PILImage.open(io.BytesIO(photo_bytes)) as img:
            img = img.convert("RGBA")
            w, h = img.size
            side = min(w, h)
            left = (w - side) // 2
            top = (h - side) // 2
            cropped = img.crop((left, top, left + side, top + side)).resize(
                (size_px, size_px), PILImage.Resampling.LANCZOS
            )
            mask = PILImage.new("L", (size_px, size_px), 0)
            draw = ImageDraw.Draw(mask)
            draw.ellipse((0, 0, size_px - 1, size_px - 1), fill=255)
            out = PILImage.new("RGBA", (size_px, size_px), (0, 0, 0, 0))
            out.paste(cropped, (0, 0), mask=mask)
            buf = io.BytesIO()
            out.save(buf, format="PNG")
            return buf.getvalue()
    except Exception:
        return None


def _draw_vector_icon(c: rl_canvas.Canvas, kind: str, cx: float, cy: float, size: float, color: colors.Color) -> None:
    c.saveState()
    c.setStrokeColor(color)
    c.setFillColor(color)
    c.setLineWidth(1.1)
    r = size * 0.5
    if kind == "phone":
        c.roundRect(cx - r * 0.45, cy - r * 0.72, r * 0.9, r * 1.44, r * 0.2, stroke=1, fill=0)
        c.line(cx - r * 0.18, cy - r * 0.48, cx + r * 0.18, cy - r * 0.48)
    elif kind == "email":
        c.rect(cx - r * 0.75, cy - r * 0.5, r * 1.5, r * 1.0, stroke=1, fill=0)
        c.line(cx - r * 0.75, cy + r * 0.5, cx, cy - r * 0.05)
        c.line(cx + r * 0.75, cy + r * 0.5, cx, cy - r * 0.05)
    elif kind == "location":
        c.circle(cx, cy + r * 0.18, r * 0.42, stroke=1, fill=0)
        c.circle(cx, cy + r * 0.18, r * 0.15, stroke=0, fill=1)
        c.line(cx - r * 0.32, cy - r * 0.08, cx, cy - r * 0.72)
        c.line(cx + r * 0.32, cy - r * 0.08, cx, cy - r * 0.72)
    elif kind == "link":
        c.circle(cx, cy, r * 0.68, stroke=1, fill=0)
        c.line(cx - r * 0.68, cy, cx + r * 0.68, cy)
        c.ellipse(cx - r * 0.32, cy - r * 0.68, cx + r * 0.32, cy + r * 0.68, stroke=1, fill=0)
    elif kind == "person":
        c.circle(cx, cy + r * 0.28, r * 0.28, stroke=0, fill=1)
        c.wedge(cx - r * 0.52, cy - r * 0.68, cx + r * 0.52, cy + r * 0.12, 0, 180, stroke=0, fill=1)
    elif kind == "briefcase":
        c.rect(cx - r * 0.55, cy - r * 0.42, r * 1.1, r * 0.72, stroke=0, fill=1)
        c.rect(cx - r * 0.25, cy + r * 0.3, r * 0.5, r * 0.22, stroke=1, fill=0)
    elif kind == "projects":
        c.rect(cx - r * 0.52, cy - r * 0.48, r * 1.04, r * 0.96, stroke=1, fill=0)
        c.line(cx - r * 0.52, cy + r * 0.15, cx + r * 0.52, cy + r * 0.15)
    elif kind == "education":
        p = c.beginPath()
        p.moveTo(cx, cy + r * 0.55)
        p.lineTo(cx + r * 0.68, cy + r * 0.12)
        p.lineTo(cx, cy - r * 0.25)
        p.lineTo(cx - r * 0.68, cy + r * 0.12)
        p.close()
        c.drawPath(p, stroke=0, fill=1)
        c.line(cx + r * 0.55, cy + r * 0.08, cx + r * 0.55, cy - r * 0.45)
    c.restoreState()


class _SidebarContactRow(Flowable):
    def __init__(self, icon_kind: str, text: str, style: ParagraphStyle, width: float) -> None:
        super().__init__()
        self.icon_kind = icon_kind
        self.para = _p(text, style)
        self.avail_w = width
        self.icon_col = 18.0
        _, self.para_h = self.para.wrap(width - self.icon_col, 500)
        self.width = width
        self.height = max(14.0, self.para_h)

    def wrap(self, availWidth: float, availHeight: float) -> tuple[float, float]:
        _, self.para_h = self.para.wrap(availWidth - self.icon_col, availHeight)
        self.width = availWidth
        self.height = max(14.0, self.para_h)
        return self.width, self.height

    def draw(self) -> None:
        _draw_vector_icon(
            self.canv,
            self.icon_kind,
            7.0,
            self.height - 7.0,
            9.5,
            colors.HexColor("#2F3B4A"),
        )
        self.para.drawOn(self.canv, self.icon_col, self.height - self.para_h)


class _TimelineHeadingFlowable(Flowable):
    def __init__(self, title: str, icon_kind: str, width: float, heading_style: ParagraphStyle) -> None:
        super().__init__()
        self.title = title
        self.icon_kind = icon_kind
        self.width = width
        self.gutter_w = 26.0
        self.para = _p(_spaced_label(title), heading_style)
        _, self.para_h = self.para.wrap(width - self.gutter_w, 100)
        self.height = max(22.0, self.para_h + 7.0)

    def wrap(self, availWidth: float, availHeight: float) -> tuple[float, float]:
        self.width = availWidth
        _, self.para_h = self.para.wrap(availWidth - self.gutter_w, availHeight)
        self.height = max(22.0, self.para_h + 7.0)
        return self.width, self.height

    def draw(self) -> None:
        c = self.canv
        cx = 9.0
        cy = self.height - 9.0
        c.saveState()
        c.setFillColor(colors.HexColor("#2F3B4A"))
        c.circle(cx, cy, 9.0, stroke=0, fill=1)
        _draw_vector_icon(c, self.icon_kind, cx, cy, 9.5, colors.white)
        # Timeline stem down from bottom of badge
        c.setStrokeColor(colors.HexColor("#6C7A89"))
        c.setLineWidth(0.75)
        c.line(cx, cy - 9.0, cx, 0)
        # Heading text + full-width rule
        self.para.drawOn(c, self.gutter_w, self.height - self.para_h - 1.0)
        c.setStrokeColor(colors.HexColor("#6C7A89"))
        c.setLineWidth(0.75)
        c.line(self.gutter_w, self.height - self.para_h - 5.0, self.width, self.height - self.para_h - 5.0)
        c.restoreState()


class _TimelineEntryFlowable(Flowable):
    def __init__(
        self,
        inner_flowables: list[Flowable],
        width: float,
        *,
        draw_node: bool = True,
        draw_line_below: bool = True,
        bottom_pad: float = 12.0,
    ) -> None:
        super().__init__()
        self.inner = inner_flowables
        self.width = width
        self.gutter_w = 26.0
        self.draw_node = draw_node
        self.draw_line_below = draw_line_below
        self.bottom_pad = bottom_pad
        self._measure(width)

    def _measure(self, width: float) -> None:
        content_w = max(60.0, width - self.gutter_w)
        total_h = 0.0
        self._heights: list[float] = []
        for f in self.inner:
            _, h = f.wrap(content_w, 1000)
            self._heights.append(h)
            total_h += h
        self.content_h = total_h
        self.height = total_h + self.bottom_pad

    def wrap(self, availWidth: float, availHeight: float) -> tuple[float, float]:
        self.width = availWidth
        self._measure(availWidth)
        return self.width, self.height

    def draw(self) -> None:
        c = self.canv
        cx = 9.0
        node_y = self.height - 6.5
        c.saveState()
        c.setStrokeColor(colors.HexColor("#6C7A89"))
        c.setLineWidth(0.75)
        if self.draw_line_below:
            c.line(cx, self.height, cx, 0)
        else:
            c.line(cx, self.height, cx, node_y)

        if self.draw_node:
            c.setFillColor(colors.white)
            c.setStrokeColor(colors.HexColor("#2F3B4A"))
            c.setLineWidth(1.0)
            c.circle(cx, node_y, 2.7, stroke=1, fill=1)
        c.restoreState()

        y = self.height
        for f, h in zip(self.inner, self._heights):
            y -= h
            f.drawOn(c, self.gutter_w, y)


def _render_professional_pdf(
    content: ResumeContent,
    *,
    include_photo: bool,
    photo_bytes: bytes | None,
    ordered: list[ResumeSectionKey],
    target_role: str,
) -> bytes:
    buf = io.BytesIO()
    page_w, page_h = A4  # 595.27 x 841.89 pt
    sidebar_w = round(page_w * 0.32, 2)  # ~190.49 pt
    main_x = sidebar_w
    main_w = page_w - sidebar_w
    banner_h = 136.0
    banner_color = colors.HexColor("#2F3B4A")
    sidebar_color = colors.HexColor("#EAECEE")
    ink = colors.HexColor("#0F172A")
    body_ink = colors.HexColor("#1E293B")
    muted = colors.HexColor("#475569")
    rule_color = colors.HexColor("#6C7A89")

    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(content.contact.full_name or "Elivo Resume")

    circular_png = _make_circular_photo_png(photo_bytes) if (include_photo and photo_bytes) else None
    has_photo = circular_png is not None

    def draw_page_chrome(is_first_page: bool) -> None:
        c.saveState()
        # Full-height left sidebar background
        c.setFillColor(sidebar_color)
        c.rect(0, 0, sidebar_w, page_h, stroke=0, fill=1)
        if is_first_page:
            # Full-width top dark slate banner
            c.setFillColor(banner_color)
            c.rect(0, page_h - banner_h, page_w, banner_h, stroke=0, fill=1)

            name_x = main_x + 26.0 if has_photo else 32.0
            max_name_w = page_w - name_x - 28.0
            name_text = (content.contact.full_name or "CANDIDATE NAME").upper()
            name_style = ParagraphStyle(
                "BannerName",
                fontName="Helvetica-Bold",
                fontSize=23,
                leading=27,
                textColor=colors.white,
            )
            name_p = _p(name_text, name_style)
            _, name_h = name_p.wrap(max_name_w, 80)

            role_text = target_role.strip().upper()
            role_h = 14.0 if role_text else 0.0

            total_header_h = name_h + (role_h + 6.0 if role_text else 0.0)
            name_y = page_h - (banner_h - total_header_h) / 2.0 - name_h
            name_p.drawOn(c, name_x, name_y)
            if role_text:
                role_y = name_y - 16.0
                text_obj = c.beginText(name_x, role_y)
                text_obj.setFont("Helvetica", 11)
                text_obj.setFillColor(colors.HexColor("#DCE4EC"))
                text_obj.setCharSpace(1.6)
                text_obj.setWordSpace(3.5)
                text_obj.textLine(role_text)
                text_obj.setCharSpace(0)
                text_obj.setWordSpace(0)
                c.drawText(text_obj)

            if circular_png is not None:
                photo_d = 104.0
                photo_cx = sidebar_w / 2.0
                photo_cy = page_h - banner_h + 14.0
                c.setFillColor(colors.white)
                c.circle(photo_cx, photo_cy, photo_d / 2.0 + 4.0, stroke=0, fill=1)
                c.drawImage(
                    ImageReader(io.BytesIO(circular_png)),
                    photo_cx - photo_d / 2.0,
                    photo_cy - photo_d / 2.0,
                    width=photo_d,
                    height=photo_d,
                    mask="auto",
                )
        c.restoreState()

    styles = getSampleStyleSheet()
    side_heading = ParagraphStyle(
        "ProSideHead",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=10.5,
        leading=13,
        textColor=banner_color,
        spaceBefore=0,
        spaceAfter=4,
    )
    side_body = ParagraphStyle(
        "ProSideBody",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8.8,
        leading=12.5,
        textColor=colors.HexColor("#2C3A47"),
        spaceAfter=3,
    )
    side_bullet = ParagraphStyle(
        "ProSideBullet",
        parent=side_body,
        fontSize=9.0,
        leading=14.0,
        leftIndent=10,
        firstLineIndent=-8,
        spaceAfter=3,
    )

    main_heading = ParagraphStyle(
        "ProMainHead",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=11,
        leading=14,
        textColor=banner_color,
    )
    main_title = ParagraphStyle(
        "ProMainTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=10,
        leading=13.5,
        textColor=ink,
    )
    main_date = ParagraphStyle(
        "ProMainDate",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8.8,
        leading=13.5,
        alignment=TA_RIGHT,
        textColor=muted,
    )
    main_sub = ParagraphStyle(
        "ProMainSub",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=13.5,
        textColor=colors.HexColor("#334155"),
        spaceBefore=1,
        spaceAfter=4,
    )
    main_body = ParagraphStyle(
        "ProMainBody",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=14.2,
        textColor=body_ink,
        spaceAfter=4,
    )
    main_bullet = ParagraphStyle(
        "ProMainBullet",
        parent=main_body,
        leftIndent=11,
        firstLineIndent=-8,
        spaceAfter=4,
    )

    side_pad_x = 22.0
    side_inner_w = sidebar_w - side_pad_x * 2
    side_flow: list[Flowable] = []

    contact = content.contact
    contact_items: list[tuple[str, str]] = []
    if contact.phone.strip():
        contact_items.append(("phone", contact.phone.strip()))
    if contact.email.strip():
        contact_items.append(("email", contact.email.strip()))
    if contact.location.strip():
        contact_items.append(("location", contact.location.strip()))
    if contact.linkedin_url.strip():
        contact_items.append(("link", _clean_link(contact.linkedin_url)))
    if contact.github_url.strip():
        contact_items.append(("link", _clean_link(contact.github_url)))

    if contact_items:
        side_flow.append(_p(_spaced_label("CONTACT"), side_heading))
        side_flow.append(HRFlowable(width="100%", thickness=0.75, color=rule_color, spaceBefore=0, spaceAfter=9))
        for icon_kind, val in contact_items:
            side_flow.append(_SidebarContactRow(icon_kind, val, side_body, side_inner_w))
            side_flow.append(Spacer(1, 7))
        side_flow.append(Spacer(1, 12))

    for key in ordered:
        if key == "skills" and content.skills:
            side_flow.append(_p(_spaced_label("SKILLS"), side_heading))
            side_flow.append(HRFlowable(width="100%", thickness=0.75, color=rule_color, spaceBefore=0, spaceAfter=8))
            for skill in content.skills:
                side_flow.append(_p(f"\u2022  {skill}", side_bullet))
            side_flow.append(Spacer(1, 16))
        elif key == "certifications_achievements" and content.certifications_achievements:
            side_flow.append(_p(_spaced_label("CERTIFICATIONS"), side_heading))
            side_flow.append(HRFlowable(width="100%", thickness=0.75, color=rule_color, spaceBefore=0, spaceAfter=8))
            for cert in content.certifications_achievements:
                side_flow.append(_p(f"\u2022  {cert}", side_bullet))
                side_flow.append(Spacer(1, 2))
            side_flow.append(Spacer(1, 14))

    main_pad_l = 26.0
    main_pad_r = 28.0
    main_inner_w = main_w - main_pad_l - main_pad_r
    entry_content_w = main_inner_w - 26.0
    main_flow: list[Flowable] = []

    def make_header_row(left_text: str, right_text: str) -> Table:
        date_w = 104.0 if right_text else 0.0
        title_w = entry_content_w - date_w
        row_cells = [[_p(left_text, main_title), _p(right_text, main_date)]] if right_text else [[_p(left_text, main_title)]]
        col_widths = [title_w, date_w] if right_text else [entry_content_w]
        tbl = Table(row_cells, colWidths=col_widths)
        tbl.setStyle(
            TableStyle(
                [
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                    ("TOPPADDING", (0, 0), (-1, -1), 0),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ]
            )
        )
        return tbl

    if content.summary.strip():
        main_flow.append(_TimelineHeadingFlowable("SUMMARY", "person", main_inner_w, main_heading))
        main_flow.append(
            _TimelineEntryFlowable(
                [_p(content.summary.strip(), main_body)],
                main_inner_w,
                draw_node=True,
                draw_line_below=False,
                bottom_pad=18.0,
            )
        )

    for key in ordered:
        if key == "internships" and content.internships:
            main_flow.append(_TimelineHeadingFlowable("INTERNSHIPS", "briefcase", main_inner_w, main_heading))
            for idx, exp in enumerate(content.internships):
                is_last = idx == len(content.internships) - 1
                inner: list[Flowable] = [
                    make_header_row(
                        exp.organization or exp.role,
                        format_human_date_range(exp.date_range),
                    )
                ]
                if exp.organization and exp.role:
                    inner.append(_p(exp.role, main_sub))
                for b in exp.bullets:
                    inner.append(_p(f"\u2022  {b}", main_bullet))
                main_flow.append(
                    _TimelineEntryFlowable(
                        inner,
                        main_inner_w,
                        draw_node=True,
                        draw_line_below=not is_last,
                        bottom_pad=18.0 if is_last else 12.0,
                    )
                )
        elif key == "projects" and content.projects:
            main_flow.append(_TimelineHeadingFlowable("PROJECTS", "projects", main_inner_w, main_heading))
            for idx, proj in enumerate(content.projects):
                is_last = idx == len(content.projects) - 1
                inner = [
                    make_header_row(
                        proj.name,
                        format_human_date_range(proj.date_range),
                    )
                ]
                if proj.tech_stack:
                    inner.append(_p(proj.tech_stack, main_sub))
                for b in proj.bullets:
                    inner.append(_p(f"\u2022  {b}", main_bullet))
                main_flow.append(
                    _TimelineEntryFlowable(
                        inner,
                        main_inner_w,
                        draw_node=True,
                        draw_line_below=not is_last,
                        bottom_pad=18.0 if is_last else 12.0,
                    )
                )
        elif key == "education" and content.education:
            main_flow.append(_TimelineHeadingFlowable("EDUCATION", "education", main_inner_w, main_heading))
            for idx, edu in enumerate(content.education):
                is_last = idx == len(content.education) - 1
                inner = [
                    make_header_row(
                        edu.degree,
                        format_human_date_range(edu.date_range),
                    )
                ]
                if edu.institution:
                    inner.append(_p(edu.institution, main_sub))
                if edu.details:
                    inner.append(_p(edu.details, main_body))
                main_flow.append(
                    _TimelineEntryFlowable(
                        inner,
                        main_inner_w,
                        draw_node=True,
                        draw_line_below=not is_last,
                        bottom_pad=18.0 if is_last else 12.0,
                    )
                )

    page_num = 1
    while side_flow or main_flow:
        draw_page_chrome(is_first_page=(page_num == 1))
        if page_num == 1:
            side_top_h = page_h - banner_h - (58.0 if has_photo else 24.0)
            main_top_h = page_h - banner_h - 24.0
        else:
            side_top_h = page_h - 24.0
            main_top_h = page_h - 24.0

        if side_flow:
            s_frame = Frame(
                0,
                22.0,
                sidebar_w,
                max(60.0, side_top_h - 22.0),
                leftPadding=side_pad_x,
                rightPadding=side_pad_x,
                topPadding=0,
                bottomPadding=0,
            )
            s_frame.addFromList(side_flow, c)

        if main_flow:
            m_frame = Frame(
                main_x,
                22.0,
                main_w,
                max(60.0, main_top_h - 22.0),
                leftPadding=main_pad_l,
                rightPadding=main_pad_r,
                topPadding=0,
                bottomPadding=0,
            )
            m_frame.addFromList(main_flow, c)

        if side_flow or main_flow:
            c.showPage()
            page_num += 1

    c.save()
    return buf.getvalue()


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
        return _render_professional_pdf(
            content,
            include_photo=include_photo,
            photo_bytes=photo_bytes,
            ordered=ordered,
            target_role=target_role,
        )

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
        # Top dark slate banner
        banner = doc.add_table(rows=1, cols=1)
        b_cell = banner.rows[0].cells[0]
        b_cell.width = Inches(6.9)
        _shade_docx_cell(b_cell, "2F3B4A")
        _set_docx_cell_margins(b_cell, 180, 180, 220, 220)
        p_name = b_cell.paragraphs[0]
        r_name = p_name.add_run((content.contact.full_name or "Candidate Name").upper())
        r_name.bold = True
        r_name.font.size = Pt(20)
        r_name.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        if target_role.strip():
            p_role = b_cell.add_paragraph()
            r_role = p_role.add_run(target_role.strip().upper())
            r_role.font.size = Pt(10.5)
            r_role.font.color.rgb = RGBColor(0xDC, 0xE4, 0xEC)

        table = doc.add_table(rows=1, cols=2)
        table.autofit = False
        left_cell, right_cell = table.rows[0].cells
        left_cell.width = Inches(2.2)
        right_cell.width = Inches(4.7)
        _shade_docx_cell(left_cell, "EAECEE")
        _set_docx_cell_margins(left_cell, 180, 180, 180, 160)
        _set_docx_cell_margins(right_cell, 180, 180, 220, 140)

        left_cell.paragraphs[0].text = ""
        right_cell.paragraphs[0].text = ""

        if include_photo and photo_bytes:
            try:
                p_img = left_cell.paragraphs[0]
                p_img.add_run().add_picture(io.BytesIO(photo_bytes), width=Inches(1.0))
            except Exception:
                pass

        c = content.contact
        contact_lines = [
            p.strip()
            for p in (
                c.phone,
                c.email,
                c.location,
                _clean_link(c.linkedin_url),
                _clean_link(c.github_url),
            )
            if p and p.strip()
        ]
        if contact_lines:
            p_ch = left_cell.add_paragraph()
            r_ch = p_ch.add_run("C O N T A C T")
            r_ch.bold = True
            r_ch.font.size = Pt(10)
            r_ch.font.color.rgb = RGBColor(0x2F, 0x3B, 0x4A)
            _set_docx_bottom_border(p_ch, "6C7A89")
            for line in contact_lines:
                p_c = left_cell.add_paragraph()
                p_c.paragraph_format.space_after = Pt(4)
                r_c = p_c.add_run(line)
                r_c.font.size = Pt(9)
                r_c.font.color.rgb = RGBColor(0x2C, 0x3A, 0x47)

        for key in ordered:
            if key == "skills" and content.skills:
                p_sh = left_cell.add_paragraph()
                p_sh.paragraph_format.space_before = Pt(10)
                r_sh = p_sh.add_run("S K I L L S")
                r_sh.bold = True
                r_sh.font.size = Pt(10)
                r_sh.font.color.rgb = RGBColor(0x2F, 0x3B, 0x4A)
                _set_docx_bottom_border(p_sh, "6C7A89")
                for skill in content.skills:
                    p_sk = left_cell.add_paragraph()
                    p_sk.paragraph_format.space_after = Pt(3)
                    r_sk = p_sk.add_run(f"\u2022  {skill}")
                    r_sk.font.size = Pt(9)
                    r_sk.font.color.rgb = RGBColor(0x2C, 0x3A, 0x47)
            elif key == "certifications_achievements" and content.certifications_achievements:
                _append_docx_section(
                    left_cell,
                    key,
                    content,
                    heading_color=RGBColor(0x2F, 0x3B, 0x4A),
                    border_hex="6C7A89",
                    text_color=RGBColor(0x2C, 0x3A, 0x47),
                    bullet_style_name=None,
                )

        def add_pro_main_heading(label: str, first: bool = False) -> None:
            p_h = right_cell.paragraphs[0] if first else right_cell.add_paragraph()
            if not first:
                p_h.paragraph_format.space_before = Pt(12)
            r_h = p_h.add_run(_spaced_label(label))
            r_h.bold = True
            r_h.font.size = Pt(10.5)
            r_h.font.color.rgb = RGBColor(0x2F, 0x3B, 0x4A)
            _set_docx_bottom_border(p_h, "6C7A89")

        def add_pro_entry_row(left_text: str, right_text: str) -> None:
            p_e = right_cell.add_paragraph()
            p_e.paragraph_format.space_before = Pt(6)
            p_e.paragraph_format.space_after = Pt(2)
            p_e.paragraph_format.tab_stops.add_tab_stop(Inches(4.3), WD_TAB_ALIGNMENT.RIGHT)
            r_l = p_e.add_run(left_text)
            r_l.bold = True
            r_l.font.size = Pt(10)
            r_l.font.color.rgb = ink
            if right_text:
                r_r = p_e.add_run(f"\t{right_text}")
                r_r.font.size = Pt(9)
                r_r.font.color.rgb = muted

        first_section = True
        if content.summary.strip():
            add_pro_main_heading("SUMMARY", first=first_section)
            first_section = False
            p_sum = right_cell.add_paragraph()
            p_sum.paragraph_format.line_spacing = 1.25
            r_sum = p_sum.add_run(content.summary.strip())
            r_sum.font.size = Pt(9.5)
            r_sum.font.color.rgb = ink

        for key in ordered:
            if key == "internships" and content.internships:
                add_pro_main_heading("INTERNSHIPS", first=first_section)
                first_section = False
                for exp in content.internships:
                    add_pro_entry_row(exp.organization or exp.role, format_human_date_range(exp.date_range))
                    if exp.organization and exp.role:
                        p_sub = right_cell.add_paragraph()
                        p_sub.paragraph_format.space_after = Pt(2)
                        r_sub = p_sub.add_run(exp.role)
                        r_sub.font.size = Pt(9.5)
                        r_sub.font.color.rgb = muted
                    for b in exp.bullets:
                        p_b = right_cell.add_paragraph()
                        p_b.paragraph_format.space_after = Pt(3)
                        p_b.paragraph_format.left_indent = Inches(0.15)
                        r_b = p_b.add_run(f"\u2022  {b}")
                        r_b.font.size = Pt(9.5)
                        r_b.font.color.rgb = ink
            elif key == "projects" and content.projects:
                add_pro_main_heading("PROJECTS", first=first_section)
                first_section = False
                for proj in content.projects:
                    add_pro_entry_row(proj.name, format_human_date_range(proj.date_range))
                    if proj.tech_stack:
                        p_sub = right_cell.add_paragraph()
                        p_sub.paragraph_format.space_after = Pt(2)
                        r_sub = p_sub.add_run(proj.tech_stack)
                        r_sub.font.size = Pt(9.5)
                        r_sub.font.color.rgb = muted
                    for b in proj.bullets:
                        p_b = right_cell.add_paragraph()
                        p_b.paragraph_format.space_after = Pt(3)
                        p_b.paragraph_format.left_indent = Inches(0.15)
                        r_b = p_b.add_run(f"\u2022  {b}")
                        r_b.font.size = Pt(9.5)
                        r_b.font.color.rgb = ink
            elif key == "education" and content.education:
                add_pro_main_heading("EDUCATION", first=first_section)
                first_section = False
                for edu in content.education:
                    add_pro_entry_row(edu.degree, format_human_date_range(edu.date_range))
                    if edu.institution:
                        p_sub = right_cell.add_paragraph()
                        p_sub.paragraph_format.space_after = Pt(2)
                        r_sub = p_sub.add_run(edu.institution)
                        r_sub.font.size = Pt(9.5)
                        r_sub.font.color.rgb = muted
                    if edu.details:
                        p_d = right_cell.add_paragraph()
                        r_d = p_d.add_run(edu.details)
                        r_d.font.size = Pt(9.5)
                        r_d.font.color.rgb = ink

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
