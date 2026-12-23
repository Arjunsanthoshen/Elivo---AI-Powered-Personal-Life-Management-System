import type { VaultFile } from '@/components/documents/data';
import { formatDisplayDate, parseIsoDate } from '@/lib/date';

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
  const parts = parseIsoDate(birthday);
  if (!parts) return null;
  const now = new Date();
  let age = now.getFullYear() - parts.year;
  if (now.getMonth() + 1 < parts.month || (now.getMonth() + 1 === parts.month && now.getDate() < parts.day)) age -= 1;
  return age >= 0 ? age : null;
}

export function formatFamilyDate(value: string) {
  return formatDisplayDate(value, value);
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('');
}

/** The synced birthday is authoritative, and local events remain independent. */
export function datesForSyncedMember(dates: FamilyDate[], id: string, member?: FamilyMember) {
  const scoped = dates.filter(item => item.memberId === id);
  if (!member) return scoped;
  const automaticId = `date-${id}`;
  return [...scoped.filter(item => item.id !== automaticId), ...(member.birthday ? [{ id: automaticId, memberId: id, title: 'Birthday', date: member.birthday }] : [])];
}
