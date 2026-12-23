import type { Education } from '@/components/profile/service';
import { formatDisplayDate } from '@/lib/date';

export type ResumeSectionKey = 'education' | 'skills' | 'projects' | 'internships';
export type ResumeEntry = { title: string; detail?: string; date?: string };
export type ResumeSection = { key: ResumeSectionKey; title: string; icon: string; entries: ResumeEntry[] };

export function getResumeSections(education: Education[] = []): ResumeSection[] {
  return [
    { key: 'education', title: 'Education', icon: '\u{1F393}', entries: education.filter(item => item.value.trim()).map(item => ({ title: item.value, detail: item.organization ?? undefined, date: item.end_date ? formatDisplayDate(item.end_date, item.end_date) : undefined })) },
    { key: 'skills', title: 'Skills', icon: '</>', entries: [] },
    { key: 'projects', title: 'Projects', icon: '\u{25A4}', entries: [] },
    { key: 'internships', title: 'Internships', icon: '\u{1F4BC}', entries: [] },
  ];
}

export const defaultResumeSections: ResumeSectionKey[] = ['education', 'skills', 'projects', 'internships'];

export const resumeRoles = [
  'Software Engineer Intern',
  'Frontend Developer',
  'Product Designer',
  'Data Analyst',
  'Business Analyst',
];

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

export function buildResumeHtml(name: string, role: string, sections: ResumeSection[]) {
  const sectionHtml = sections.filter(section => section.entries.length).map(section => `<section><h2>${escapeHtml(section.title)}</h2>${section.entries.map(entry => `<p><strong>${escapeHtml(entry.title)}</strong>${entry.detail ? `<br>${escapeHtml(entry.detail)}` : ''}${entry.date ? ` <span class="date">${escapeHtml(entry.date)}</span>` : ''}</p>`).join('')}</section>`).join('');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    @page { size: A4; margin: 18mm; } body { font-family: Arial, sans-serif; color: #0f172a; font-size: 11pt; line-height: 1.5; }
    header { border-bottom: 3px solid #0d9488; padding-bottom: 12px; margin-bottom: 22px; } h1 { font-size: 24pt; margin: 0; } .role { color: #64748b; }
    h2 { font-size: 13pt; margin: 20px 0 6px; } p { margin: 4px 0 10px; color: #334155; } .date { float: right; color: #64748b; }
  </style></head><body><header><h1>${escapeHtml(name)}</h1><div class="role">${escapeHtml(role)}</div></header>${sectionHtml}</body></html>`;
}
