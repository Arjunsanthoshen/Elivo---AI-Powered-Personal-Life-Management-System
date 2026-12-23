import { emailError } from '@/auth/validation';
import { parseDisplayDate, parseIsoDate, todayIsoLocal } from '@/lib/date';
import type { PredefinedSingletonField } from './reconciliation';
import type { EducationValues, ProfileField } from './service';

export const labels = {
  name: 'Full name',
  birthDate: 'Date of birth',
  gender: 'Gender',
  blood_group: 'Blood group',
  nationality: 'Nationality',
  place_of_birth: 'Place of birth',
  aadhaar_number: 'Aadhaar number',
  pan_number: 'PAN number',
  driving_licence_number: 'Driving licence number',
  passport_number: 'Passport number',
  voter_id_number: 'Voter ID number',
  residence_permit_number: 'Residence permit number',
  email: 'Account email',
  phone: 'Phone',
  address: 'Address',
  city: 'City',
  state: 'State / province',
  postalCode: 'Postal code',
  country: 'Country',
  degree: 'Education',
  institution: 'Institution',
  graduationDate: 'Graduation date',
};
export type Field = keyof typeof labels;
export const groups = {
  personal: ['name', 'birthDate', 'gender', 'blood_group', 'nationality', 'place_of_birth'],
  identity: ['aadhaar_number', 'pan_number', 'driving_licence_number', 'passport_number', 'voter_id_number', 'residence_permit_number'],
  contact: ['phone', 'address', 'city', 'state', 'postalCode', 'country'],
  education: ['degree', 'institution', 'graduationDate'],
} as const satisfies Record<string, readonly (ProfileField | PredefinedSingletonField | keyof EducationValues)[]>;

export function validate(field: Field, input: string, required = false) {
  const value = input.trim();
  if (!value) return required ? 'Enter a value.' : undefined;
  if (field === 'email') return emailError(value);
  if (field === 'phone' && (!/^\+?[\d ()-]+$/.test(value) || !/^\d{7,15}$/.test(value.replace(/\D/g, ''))))
    return 'Enter a phone number with 7 to 15 digits.';
  if (field === 'birthDate' || field === 'graduationDate') {
    const iso = parseDisplayDate(value);
    const parts = parseIsoDate(iso);
    if (!iso || !parts || parts.year < 1900 || (field === 'birthDate' && iso > todayIsoLocal()))
      return field === 'birthDate' ? 'Use a valid past date in DD-MM-YYYY format.' : 'Use a valid date in DD-MM-YYYY format.';
  }
  if (field === 'blood_group') {
    const compact = value.toUpperCase().replace(/\s+/g, '').replace('POSITIVE', '+').replace('NEGATIVE', '-');
    if (!/^(?:A|B|AB|O)[+-]$/.test(compact)) return 'Use a valid blood group (e.g. O+, A-, AB+).';
  }
  if (field === 'gender') {
    if (!/^(?:male|female|m|f|other|non-binary|nonbinary)$/i.test(value)) {
      return 'Use Male, Female, Other, or Non-binary.';
    }
  }
  if (field === 'aadhaar_number' && !/^[2-9]\d{11}$/.test(value.replace(/[\s-]+/g, ''))) {
    return 'Enter a valid 12-digit Aadhaar number.';
  }
  if (field === 'pan_number' && !/^[A-Za-z]{5}\d{4}[A-Za-z]$/.test(value.replace(/\s+/g, ''))) {
    return 'Enter a valid PAN (e.g. ABCDE1234F).';
  }
  if ((field === 'driving_licence_number' || field === 'passport_number' || field === 'voter_id_number' || field === 'residence_permit_number') &&
      (!/^[A-Za-z0-9][A-Za-z0-9./_\s-]{1,49}$/.test(value) || !/\d/.test(value))) {
    return 'Enter a valid document number.';
  }
  if ((field === 'name' || field === 'city') && !/\p{L}/u.test(value)) return 'Include at least one letter.';
}
