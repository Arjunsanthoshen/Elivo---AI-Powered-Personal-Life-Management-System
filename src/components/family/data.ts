import type { VaultFile } from '@/components/documents/data';

export type FamilyMember = {
  id: string;
  name: string;
  relationship: string;
  birthday?: string;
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
  detail: string;
};

export const relationships = [
  'Self', 'Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister',
  'Grandfather', 'Grandmother', 'Other',
];

export type PersistedFamily = { members: FamilyMember[]; dates: FamilyDate[] };

// Fixed identifiers of legacy demo profiles. Retain user-created dates and all other profiles.
const legacyDemoMemberIds = new Set(['anika-rao', 'ravi-rao']);
export function removeLegacyFamilyMocks<T extends Partial<PersistedFamily>>(stored: T): T {
  if (!Array.isArray(stored.members)) return stored;
  const members = stored.members.filter(member => !legacyDemoMemberIds.has(member.id));
  return members.length === stored.members.length ? stored : { ...stored, members };
}

export function filesForFamilyMember(files: VaultFile[], userId: string | undefined, memberId: string) {
  if (!userId) return [];
  return files.filter(file => file.owner_user_id === userId && file.family_profile_id === memberId);
}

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
