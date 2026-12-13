const documents = require('@/assets/images/dashboard/documents.png');
const calendar = require('@/assets/images/dashboard/calendar.png');
const finance = require('@/assets/images/dashboard/finance.png');

export const summaries = [
  { label: 'Documents', value: '128', icon: documents },
  { label: 'Reminders', value: '7', icon: calendar },
  { label: 'Expenses', value: '₹12,450', icon: finance },
];

export const modules = [
  { label: 'Documents', icon: require('@/assets/images/dashboard/file.png') },
  { label: 'Journal', icon: require('@/assets/images/dashboard/journal.png') },
  { label: 'Finance', icon: finance },
  { label: 'Health', icon: require('@/assets/images/dashboard/health.png') },
  { label: 'Family', icon: require('@/assets/images/dashboard/family.png') },
  { label: 'Resume', icon: require('@/assets/images/dashboard/resume.png') },
  { label: 'Chatbot', icon: require('@/assets/images/dashboard/chat.png') },
  { label: 'Goals', icon: require('@/assets/images/dashboard/goals.png') },
] as const;

export const reminder = {
  label: 'Reminder: Doctor Appointment',
  time: 'Tomorrow, 10:00 AM',
  icon: calendar,
};

export const activities = [
  { label: 'Added “Aadhaar Card.pdf”', time: 'Today, 9:42 AM', icon: documents },
  { label: 'Recorded expense: ₹1,200', time: 'Today, 8:15 AM', icon: require('@/assets/images/dashboard/rupee.png') },
  reminder,
];
