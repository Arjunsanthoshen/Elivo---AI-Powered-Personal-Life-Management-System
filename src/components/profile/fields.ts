import { emailError } from '@/auth/validation';
import type { EducationValues, ProfileField } from './service';

export const labels = {
  name: 'Full name',
  birthDate: 'Date of birth',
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
  personal: ['name', 'birthDate'],
  contact: ['phone', 'address', 'city', 'state', 'postalCode', 'country'],
  education: ['degree', 'institution', 'graduationDate'],
} as const satisfies Record<string, readonly (ProfileField | keyof EducationValues)[]>;

export function validate(field: Field, input: string, required = false) {
  const value = input.trim();
  if (!value) return required ? 'Enter a value.' : undefined;
  if (field === 'email') return emailError(value);
  if (field === 'phone' && (!/^\+?[\d ()-]+$/.test(value) || !/^\d{7,15}$/.test(value.replace(/\D/g, ''))))
    return 'Enter a phone number with 7 to 15 digits.';
  if (field === 'birthDate' || field === 'graduationDate') {
    const date = new Date(value + 'T00:00:00');
    const [y, m, d] = value.split('-').map(Number);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || y < 1900 || date.getFullYear() !== y ||
      date.getMonth() !== m - 1 || date.getDate() !== d || (field === 'birthDate' && date > new Date()))
      return field === 'birthDate' ? 'Use a valid past date in YYYY-MM-DD format.' : 'Use a valid date in YYYY-MM-DD format.';
  }
  if ((field === 'name' || field === 'city') && !/\p{L}/u.test(value)) return 'Include at least one letter.';
}
