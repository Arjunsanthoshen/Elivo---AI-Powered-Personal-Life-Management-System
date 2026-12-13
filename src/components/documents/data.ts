export const filters = ['All', 'Personal', 'Finance', 'Health'] as const;
export type Filter = (typeof filters)[number];
export const groups = {
  Insurance: 'Finance',
  Education: 'Personal',
  Personal: 'Personal',
  Finance: 'Finance',
  Health: 'Health',
} as const;
export type Category = keyof typeof groups;
export const categories = Object.keys(groups) as Category[];
export const sample = {
  'Policy name': 'Health Secure Plus',
  Issuer: 'Nova Life Insurance',
  'Renewal date': 'Mar 15, 2027',
};
export type Details = typeof sample;
export type VaultFile = {
  id: string;
  name: string;
  category: Category;
  size: string;
  details?: Partial<Details> & { City?: string };
  sections: string[][];
};
export const policy: VaultFile = {
  id: 'policy',
  name: 'Insurance Policy.pdf',
  category: 'Insurance',
  size: '1.8 MB',
  sections: [
    ['Policy Overview', 'Coverage Details', 'Terms & Conditions'],
    ['Benefits', 'Claims Procedure', 'Contact Information'],
  ],
};
export const initialFiles: VaultFile[] = [
  {
    id: 'degree',
    name: 'Degree Certificate.pdf',
    category: 'Education',
    size: '2.4 MB',
    sections: [['Graduate', 'Degree Awarded', 'Certification']],
  },
  policy,
  {
    id: 'medical',
    name: 'Medical Report.pdf',
    category: 'Health',
    size: '976 KB',
    sections: [
      ['Patient Summary', 'Test Results', 'Recommendations'],
      ['Follow-up', 'Notes', 'Signature'],
    ],
  },
  {
    id: 'rental',
    name: 'Rental_Agreement.pdf',
    details: { City: 'Thrissur' },
    category: 'Personal',
    size: '1.2 MB',
    sections: [
      ['City', 'Parties', 'Property Details', 'Lease Period'],
      ['Payment', 'Conditions', 'Signatures'],
    ],
  },
  {
    id: 'fee',
    name: 'Fee_Slip.pdf',
    category: 'Education',
    size: '260 KB',
    sections: [['Tuition Fee', 'Amount', 'Payment Deadline']],
  },
  {
    id: 'lease',
    name: 'Lease_Agreement.pdf',
    category: 'Personal',
    size: '940 KB',
    sections: [['Tenant', 'Lease Period', 'Renewal']],
  },
  {
    id: 'employment',
    name: 'Employment_Letter.pdf',
    category: 'Personal',
    size: '520 KB',
    details: { City: 'Kochi' },
    sections: [['City']],
  },
];
export const sources = {
  scan: { label: 'Scan document', file: policy },
  choose: { label: 'Choose file', file: { ...policy, name: 'Life Policy.pdf', size: '1.5 MB' } },
};
export type Source = keyof typeof sources;
