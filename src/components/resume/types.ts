export type TemplateId = 'ats_safe' | 'modern' | 'professional';
export type ExportFormat = 'pdf' | 'docx';
export type ResumeSectionKey =
  | 'education'
  | 'skills'
  | 'projects'
  | 'internships'
  | 'certifications_achievements';

export const DEFAULT_SECTION_ORDER: ResumeSectionKey[] = [
  'education',
  'skills',
  'projects',
  'internships',
  'certifications_achievements',
];

export type ResumeContact = {
  full_name: string;
  email: string;
  phone: string;
  linkedin_url: string;
  github_url: string;
  location: string;
  photo_storage_path?: string | null;
};

export type SourceItem = {
  id: string;
  section: ResumeSectionKey;
  title: string;
  subtitle: string;
  date_range: string;
  details: string[];
};

export type ResumeSourceData = {
  contact: ResumeContact;
  education: SourceItem[];
  skills: SourceItem[];
  projects: SourceItem[];
  internships: SourceItem[];
  certifications_achievements: SourceItem[];
};

export type MissingKeyword = {
  keyword: string;
  suggested_section: string;
};

export type KeywordMatchResult = {
  skipped: boolean;
  matched_keywords: string[];
  missing_keywords: MissingKeyword[];
  match_count: number;
  total_keywords: number;
};

export type ResumeEducationEntry = {
  degree: string;
  institution: string;
  date_range: string;
  details: string;
};

export type ResumeExperienceEntry = {
  role: string;
  organization: string;
  date_range: string;
  bullets: string[];
};

export type ResumeProjectEntry = {
  name: string;
  tech_stack: string;
  date_range: string;
  bullets: string[];
};

export type ResumeContent = {
  contact: ResumeContact;
  summary: string;
  skills: string[];
  education: ResumeEducationEntry[];
  internships: ResumeExperienceEntry[];
  projects: ResumeProjectEntry[];
  certifications_achievements: string[];
};

export type ResumeVersionOut = {
  id: string;
  owner_user_id: string;
  version_label: string;
  target_role: string;
  job_description: string | null;
  template_id: TemplateId;
  include_photo: boolean;
  selected_item_ids: string[];
  section_order: ResumeSectionKey[];
  content: ResumeContent;
  jd_keyword_match: KeywordMatchResult | null;
  tips: string[];
  created_at: string | null;
  updated_at: string | null;
};

export type ResumeVersionSummary = {
  id: string;
  version_label: string;
  target_role: string;
  template_id: TemplateId;
  include_photo: boolean;
  created_at: string | null;
  updated_at: string | null;
};
