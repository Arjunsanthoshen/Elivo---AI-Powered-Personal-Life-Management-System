export const documents = require('@/assets/images/dashboard/documents.png');
export const calendar = require('@/assets/images/dashboard/calendar.png');
export const finance = require('@/assets/images/dashboard/finance.png');

export const modules = [
  {
    label: 'Documents',
    icon: require('@/assets/images/dashboard/file.png'),
    description: 'Store and manage important documents.',
  },
  {
    label: 'Journal',
    icon: require('@/assets/images/dashboard/journal.png'),
    description: 'Write, reflect, and track your daily life.',
  },
  { label: 'Finance', icon: finance, description: 'Track expenses and budgets.' },
  {
    label: 'Health',
    icon: require('@/assets/images/dashboard/health.png'),
    description: 'Log health data and medical records.',
  },
  {
    label: 'Lifestyle Guidance',
    icon: 'heart',
    description: 'Track daily habits and improve your lifestyle.',
  },
  {
    label: 'Food & Calories',
    icon: 'food',
    description: 'Analyze meals and track daily calories.',
  },
  {
    label: 'Family',
    icon: require('@/assets/images/dashboard/family.png'),
    description: 'Manage family information and tasks.',
  },
  {
    label: 'Resume',
    icon: require('@/assets/images/dashboard/resume.png'),
    description: 'Create and maintain your resume.',
  },
  {
    label: 'Autofill',
    icon: 'bolt',
    description: 'Fill out forms using your saved details.',
  },
  {
    label: 'Chatbot',
    icon: require('@/assets/images/dashboard/chat.png'),
    description: 'Get AI assistance for your daily life.',
  },
] as const;
export const goals = { label: 'Goals', icon: require('@/assets/images/dashboard/goals.png') };

export const ADMIN_AVATAR_INDEX = 3;
export const ADMIN_AVATAR_CODE = '$';

export const avatars = [
  require('@/assets/images/dashboard/avatar.png'),
  require('@/assets/images/dashboard/leaves.png'),
  require('@/assets/images/elivo.png'),
  require('@/assets/images/dashboard/admin-avatar.png'),
];
export const languages = ['English (India)', 'हिन्दी', 'മലയാളം', 'தமிழ்'];
