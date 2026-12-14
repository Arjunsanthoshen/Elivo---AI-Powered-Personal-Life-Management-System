import { emailError } from '@/auth/validation';
import { degree, identity } from '@/components/documents/data';

export const labels = {
  name: 'Full name',
  birthDate: 'Date of birth',
  gender: 'Gender',
  email: 'Email',
  phone: 'Phone',
  address: 'Address',
  city: 'City',
  degree: 'Education',
  institution: 'Institution',
  year: 'Graduation year',
};
export type Field = keyof typeof labels;
export const groups = {
  personal: ['name', 'birthDate', 'gender'],
  contact: ['email', 'phone', 'address', 'city'],
  education: ['degree', 'institution', 'year'],
  detected: ['city', 'degree'],
} as const satisfies Record<string, readonly Field[]>;

export const suggestions = {
  city: {
    source: identity,
    value: identity.details.City,
    choices: [identity.details.City, 'Kochi', 'Thrissur', 'Chennai'],
  },
  degree: {
    source: degree,
    value: degree.details['Degree Awarded'],
    choices: [
      degree.details['Degree Awarded'],
      'B.Sc in Mathematics',
      'Bachelor of Commerce',
      'MBA',
    ],
  },
};

export function validate(field: Field, input: string) {
  const value = input.trim();
  if (!value) return 'Enter a value.';
  if (field === 'email') return emailError(value);
  if (
    (field === 'phone' && !/^\+?[\d ()-]+$/.test(value)) ||
    (field === 'phone' && !/^\d{7,15}$/.test(value.replace(/\D/g, '')))
  )
    return 'Enter a phone number with 7 to 15 digits.';
  if (field === 'birthDate') {
    const date = new Date(value + 'T00:00:00');
    const [y, m, d] = value.split('-').map(Number);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      y < 1900 ||
      date.getFullYear() !== y ||
      date.getMonth() !== m - 1 ||
      date.getDate() !== d ||
      date > new Date()
    )
      return 'Use a valid past date in YYYY-MM-DD format.';
  }
  if (
    field === 'year' &&
    (!/^\d{4}$/.test(value) ||
      Number(value) < 1900 ||
      Number(value) > new Date().getFullYear() + 10)
  )
    return (
      'Enter a four-digit graduation year from 1900 to ' + (new Date().getFullYear() + 10) + '.'
    );
  if ((field === 'name' || field === 'city') && !/\p{L}/u.test(value))
    return 'Include at least one letter.';
}
