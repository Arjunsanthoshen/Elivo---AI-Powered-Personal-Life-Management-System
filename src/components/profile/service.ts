import type { User } from '@supabase/supabase-js';
import { areDatesEqual } from '@/lib/date';
import { supabase } from '@/lib/supabase';

// These columns are from the live public.profiles and public.profile_items schema.
export const profileColumns = {
  name: 'full_name',
  birthDate: 'date_of_birth',
  phone: 'phone',
  address: 'address_line',
  city: 'city',
  state: 'state',
  postalCode: 'postal_code',
  country: 'country',
} as const;
export type ProfileField = keyof typeof profileColumns;
export type ProfileValues = Record<ProfileField, string>;
export type ProfilePatch = Partial<ProfileValues>;
export type Education = {
  id: string;
  label: string;
  value: string;
  organization: string | null;
  end_date: string | null;
};
export type EducationValues = { degree: string; institution: string; graduationDate: string };

const selection = 'user_id,full_name,date_of_birth,phone,address_line,city,state,postal_code,country';
const educationSelection = 'id,label,value,organization,end_date';
const educationCategory = 'education';

type ProfileRow = Record<(typeof profileColumns)[ProfileField], string | null>;

function fromRow(row: ProfileRow): ProfileValues {
  return Object.fromEntries(
    Object.entries(profileColumns).map(([field, column]) => [field, row[column] ?? '']),
  ) as ProfileValues;
}

async function readProfile(userId: string) {
  const { data, error } = await supabase.from('profiles').select(selection).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function loadProfile(user: User): Promise<ProfileValues> {
  const metadataName = user.user_metadata.full_name;
  const name = typeof metadataName === 'string' ? metadataName.trim() : '';
  let row = await readProfile(user.id);
  if (!row) {
    const { error } = await supabase.from('profiles').upsert(
      { user_id: user.id, ...(name && { full_name: name }) },
      { onConflict: 'user_id', ignoreDuplicates: true },
    );
    if (error) throw error;
    row = await readProfile(user.id);
  }
  if (!row) throw new Error('Profile is unavailable.');

  // Only initialize an empty name, including rows created by a registration trigger.
  // Compare the observed value so a concurrent edit cannot be overwritten.
  if (name && !row.full_name?.trim()) {
    const update = supabase.from('profiles').update({ full_name: name }).eq('user_id', user.id);
    const { error } = await (row.full_name === null
      ? update.is('full_name', null)
      : update.eq('full_name', row.full_name));
    if (error) throw error;
    row = await readProfile(user.id);
    if (!row) throw new Error('Profile is unavailable.');
  }
  return fromRow(row);
}

export async function updateProfile(userId: string, patch: ProfilePatch): Promise<ProfileValues> {
  const changes = Object.fromEntries(
    (Object.keys(patch) as ProfileField[]).map((field) => [profileColumns[field], patch[field]?.trim() || null]),
  );
  const { data, error } = await supabase.from('profiles').update(changes)
    .eq('user_id', userId).select(selection).single();
  if (error) throw error;
  return fromRow(data);
}

export async function loadEducation(userId: string): Promise<Education[]> {
  const { data, error } = await supabase.from('profile_items').select(educationSelection)
    .eq('owner_user_id', userId).eq('category', educationCategory).order('created_at');
  if (error) throw error;
  return data;
}

export async function saveEducation(userId: string, values: EducationValues, id?: string): Promise<Education> {
  const changes = {
    value: values.degree.trim(),
    organization: values.institution.trim() || null,
    end_date: values.graduationDate.trim() || null,
  };
  const query = id
    ? supabase.from('profile_items').update(changes).eq('id', id)
      .eq('owner_user_id', userId).eq('category', educationCategory)
    : supabase.from('profile_items').insert({
      ...changes, owner_user_id: userId, category: educationCategory, label: 'Degree',
    });
  const { data, error } = await query.select(educationSelection).single();
  if (error) throw error;
  return data;
}

export type DetectedSuggestion = {
  id: string;
  field: ProfileField;
  value: string;
  source: string;
  page?: number;
  confidence?: number;
};

// Compatibility reader for existing callers. Interactive review uses the authenticated
// reconciliation service, which compares trusted values and supports additional fields.
export async function loadSuggestions(userId: string): Promise<DetectedSuggestion[]> {
  const { data: fields, error } = await supabase.from('document_fields')
    .select('id,document_id,field_name,field_value,normalized_value,confidence_score,page_number')
    .eq('owner_user_id', userId).in('review_status', ['pending', 'verified'])
    .in('field_name', Object.values(profileColumns)).order('created_at', { ascending: false });
  if (error) throw error;
  if (!fields.length) return [];
  const { data: documents, error: documentError } = await supabase.from('documents')
    .select('id,title').eq('owner_user_id', userId).is('family_profile_id', null)
    .in('id', [...new Set(fields.map((field) => field.document_id))]);
  if (documentError) throw documentError;
  return fields.flatMap((row) => {
    const field = (Object.keys(profileColumns) as ProfileField[]).find((key) => profileColumns[key] === row.field_name);
    const source = documents.find((document) => document.id === row.document_id);
    // A local result with no normalized value needs clarification in document review.
    if (row.confidence_score != null && row.normalized_value == null) return [];
    const value = (row.normalized_value || row.field_value).trim();
    return field && source && value ? [{ id: row.id, field, value, source: source.title,
      ...(row.page_number != null && { page: row.page_number }),
      ...(row.confidence_score != null && { confidence: row.confidence_score }),
    }] : [];
  });
}

export function isSameProfileSuggestion(
  suggestion: Pick<DetectedSuggestion, 'field' | 'value'>,
  currentProfile: Partial<ProfileValues> | null | undefined,
): boolean {
  if (!currentProfile) return false;
  const current = currentProfile[suggestion.field];
  if (!current?.trim()) return false;
  if (suggestion.field === 'birthDate') {
    return areDatesEqual(suggestion.value, current);
  }
  return suggestion.value.trim() === current.trim();
}
