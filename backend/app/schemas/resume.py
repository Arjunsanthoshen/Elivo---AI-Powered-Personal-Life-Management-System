from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

TemplateId = Literal["ats_safe", "modern", "professional"]
ExportFormat = Literal["pdf", "docx"]
ResumeSectionKey = Literal[
    "education",
    "skills",
    "projects",
    "internships",
    "certifications_achievements",
]

DEFAULT_SECTION_ORDER: list[ResumeSectionKey] = [
    "education",
    "skills",
    "projects",
    "internships",
    "certifications_achievements",
]


class ResumeContact(BaseModel):
    full_name: str = ""
    email: str = ""
    phone: str = ""
    linkedin_url: str = ""
    github_url: str = ""
    location: str = ""
    photo_storage_path: str | None = None


class SourceItem(BaseModel):
    id: str = Field(min_length=1, max_length=120)
    section: ResumeSectionKey
    title: str = Field(min_length=1, max_length=200)
    subtitle: str = ""
    date_range: str = ""
    details: list[str] = Field(default_factory=list)


class ResumeSourceDataResponse(BaseModel):
    contact: ResumeContact
    education: list[SourceItem] = Field(default_factory=list)
    skills: list[SourceItem] = Field(default_factory=list)
    projects: list[SourceItem] = Field(default_factory=list)
    internships: list[SourceItem] = Field(default_factory=list)
    certifications_achievements: list[SourceItem] = Field(default_factory=list)


class MissingKeyword(BaseModel):
    keyword: str
    suggested_section: str = "Skills"


class KeywordMatchRequest(BaseModel):
    target_role: str = Field(min_length=1, max_length=160)
    job_description: str | None = None
    selected_item_ids: list[str] = Field(default_factory=list)
    selected_texts: list[str] = Field(default_factory=list)


class KeywordMatchResponse(BaseModel):
    skipped: bool = False
    matched_keywords: list[str] = Field(default_factory=list)
    missing_keywords: list[MissingKeyword] = Field(default_factory=list)
    match_count: int = 0
    total_keywords: int = 0


class GeminiKeywordMatchPayload(BaseModel):
    matched_keywords: list[str] = Field(default_factory=list)
    missing_keywords: list[MissingKeyword] = Field(default_factory=list)


class ResumeEducationEntry(BaseModel):
    degree: str
    institution: str
    date_range: str = ""
    details: str = ""


class ResumeExperienceEntry(BaseModel):
    role: str
    organization: str
    date_range: str = ""
    bullets: list[str] = Field(default_factory=list)


class ResumeProjectEntry(BaseModel):
    name: str
    tech_stack: str = ""
    date_range: str = ""
    bullets: list[str] = Field(default_factory=list)


class ResumeContent(BaseModel):
    contact: ResumeContact = Field(default_factory=ResumeContact)
    summary: str = ""
    skills: list[str] = Field(default_factory=list)
    education: list[ResumeEducationEntry] = Field(default_factory=list)
    internships: list[ResumeExperienceEntry] = Field(default_factory=list)
    projects: list[ResumeProjectEntry] = Field(default_factory=list)
    certifications_achievements: list[str] = Field(default_factory=list)


class GeminiResumeDraftPayload(BaseModel):
    summary: str = ""
    skills: list[str] = Field(default_factory=list)
    education: list[ResumeEducationEntry] = Field(default_factory=list)
    internships: list[ResumeExperienceEntry] = Field(default_factory=list)
    projects: list[ResumeProjectEntry] = Field(default_factory=list)
    certifications_achievements: list[str] = Field(default_factory=list)
    tips: list[str] = Field(default_factory=list)


class ResumeGenerateRequest(BaseModel):
    target_role: str = Field(min_length=1, max_length=160)
    job_description: str | None = None
    template_id: TemplateId = "ats_safe"
    include_photo: bool = False
    selected_item_ids: list[str] = Field(default_factory=list)
    section_order: list[ResumeSectionKey] = Field(default_factory=lambda: list(DEFAULT_SECTION_ORDER))
    version_label: str | None = Field(default=None, max_length=120)


class ResumeVersionSummary(BaseModel):
    id: str
    version_label: str
    target_role: str
    template_id: TemplateId
    include_photo: bool
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ResumeVersionListResponse(BaseModel):
    versions: list[ResumeVersionSummary]


class ResumeVersionOut(BaseModel):
    id: str
    owner_user_id: str
    version_label: str
    target_role: str
    job_description: str | None = None
    template_id: TemplateId
    include_photo: bool
    selected_item_ids: list[str] = Field(default_factory=list)
    section_order: list[ResumeSectionKey] = Field(default_factory=lambda: list(DEFAULT_SECTION_ORDER))
    content: ResumeContent
    jd_keyword_match: KeywordMatchResponse | None = None
    tips: list[str] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ResumeVersionUpdateRequest(BaseModel):
    version_label: str | None = Field(default=None, min_length=1, max_length=120)
    template_id: TemplateId | None = None
    include_photo: bool | None = None
    section_order: list[ResumeSectionKey] | None = None
    content: ResumeContent | None = None
