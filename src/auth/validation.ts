export function emailError(input: string, allowDemo = false) {
  const email = input.trim();
  if (!email) return 'Enter your email address.';
  if (allowDemo && email === 'demo') return;

  const [name, domain, ...extra] = email.split('@');
  if (
    extra.length ||
    !name ||
    !domain ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(name) ||
    name.startsWith('.') ||
    name.endsWith('.') ||
    name.includes('..') ||
    !domain.includes('.') ||
    !domain.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(part))
  ) {
    return 'Enter a valid email address, such as name@example.com.';
  }
}

export function registrationErrors(values: {
  name: string;
  email: string;
  password: string;
  confirm: string;
  accepted: boolean;
}) {
  const { name, email, password, confirm, accepted } = values;
  return {
    name: name.trim() ? undefined : 'Enter your full name.',
    email: emailError(email),
    password: !password.trim()
      ? 'Enter a password.'
      : password.length < 8
        ? 'Use at least 8 characters.'
        : undefined,
    confirm: !confirm
      ? 'Confirm your password.'
      : confirm !== password
        ? 'Passwords do not match.'
        : undefined,
    accepted: accepted ? undefined : 'Accept the terms and privacy policy to continue.',
  };
}
