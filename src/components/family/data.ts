export type FamilyMember = {
  id: string;
  name: string;
  relationship: string;
  birthday?: string;
};

export type FamilyDocument = {
  id: string;
  title: string;
  subtitle: string;
  detail: string;
};

export type FamilyDate = {
  id: string;
  memberId: string;
  title: string;
  date: string;
};

export type FamilyReminder = {
  id: string;
  title: string;
  date: string;
  icon: string;
};

export const relationships = [
  'Self', 'Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister',
  'Grandfather', 'Grandmother', 'Other',
];

export const initialMembers: FamilyMember[] = [];

export const initialDates: FamilyDate[] = [];

export const documentsByMember: Record<string, FamilyDocument[]> = {
  'ravi-rao': [
    { id: 'ravi-id', title: 'ID Document', subtitle: 'Identity • Sample', detail: 'Mock family profile document for demonstration.' },
    { id: 'ravi-school', title: 'School Certificate', subtitle: 'Education • Sample', detail: 'Mock school certificate entry for demonstration.' },
    { id: 'ravi-vaccine', title: 'Vaccination Record', subtitle: 'Health • Sample', detail: 'Mock vaccination record entry for demonstration.' },
  ],
  'anika-rao': [
    { id: 'anika-id', title: 'ID Document', subtitle: 'Identity • Sample', detail: 'Mock family profile document for demonstration.' },
    { id: 'anika-insurance', title: 'Insurance Summary', subtitle: 'Insurance • Sample', detail: 'Mock insurance document entry for demonstration.' },
  ],
};

export const healthByMember: Record<string, { title: string; details: string[] }[]> = {
  'ravi-rao': [
    { title: 'Growth Information', details: ['Height: Sample entry', 'Weight: Sample entry'] },
    { title: 'Vaccination History', details: ['Routine immunization • Sample entry', 'Booster • Sample entry'] },
    { title: 'Allergies', details: ['No entries recorded in this demo'] },
  ],
  'anika-rao': [
    { title: 'Growth Information', details: ['No sample entries available'] },
    { title: 'Vaccination History', details: ['No sample entries available'] },
    { title: 'Allergies', details: ['No entries recorded in this demo'] },
  ],
};

export const remindersByMember: Record<string, FamilyReminder[]> = {
  'ravi-rao': [
    { id: 'ravi-booster', title: 'Vaccination (Booster)', date: 'Sat, Apr 20, 10:00 AM', icon: '＋' },
    { id: 'ravi-school-checkup', title: 'School Annual Checkup', date: 'Wed, May 15, 9:00 AM', icon: '▦' },
  ],
  'anika-rao': [
    { id: 'anika-checkup', title: 'Annual Checkup', date: 'Fri, Jun 14, 9:30 AM', icon: '♡' },
  ],
};

export function memberAge(birthday?: string) {
  if (!birthday) return null;
  const [year, month, day] = birthday.split('-').map(Number);
  const now = new Date();
  let age = now.getFullYear() - year;
  if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) age -= 1;
  return age >= 0 ? age : null;
}

export function formatFamilyDate(value: string) {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('');
}
