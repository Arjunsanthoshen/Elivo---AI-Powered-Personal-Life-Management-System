export type ResumeSectionKey = 'education' | 'skills' | 'projects' | 'internships';

export const resumeSections: {
  key: ResumeSectionKey;
  title: string;
  icon: string;
  preview: string;
  detail: string[];
}[] = [
  {
    key: 'education',
    title: 'Education',
    icon: '\u{1F393}',
    preview: 'B.Tech in Computer Science\nRivermere Institute (2021 - 2025)',
    detail: ['B.Tech in Computer Science', 'Rivermere Institute', '2021 - 2025'],
  },
  {
    key: 'skills',
    title: 'Skills',
    icon: '</>',
    preview: 'Python, JavaScript, React, SQL',
    detail: ['Python', 'JavaScript', 'React', 'SQL'],
  },
  {
    key: 'projects',
    title: 'Projects',
    icon: '\u{25A4}',
    preview: 'CampusHub, TaskFlow',
    detail: ['CampusHub - A community hub for campus events and student groups.', 'TaskFlow - A focused task planning app for student teams.'],
  },
  {
    key: 'internships',
    title: 'Internships',
    icon: '\u{1F4BC}',
    preview: 'Software Intern at Cloudify\nSummer 2024',
    detail: ['Software Intern at Cloudify', 'Summer 2024'],
  },
];

export const defaultResumeSections: ResumeSectionKey[] = ['education', 'skills', 'projects', 'internships'];

export const resumeRoles = [
  'Software Engineer Intern',
  'Frontend Developer',
  'Product Designer',
  'Data Analyst',
  'Business Analyst',
];
