import { formatDisplayDate, normalizeDate, parseDisplayDate, parseIsoDate, todayIsoLocal } from '@/lib/date';

export const PENDING_CATEGORY = 'auto_pending';
export const UNCATEGORISED = 'Uncategorised';
export const categories = ['Personal', 'Finance', 'Health', 'Insurance', 'Education', 'Other', UNCATEGORISED] as const;
export type Category = (typeof categories)[number];
export const filters = ['All', ...categories] as const;
export type Filter = (typeof filters)[number];
export const primaryFilters = ['All', 'Personal', 'Finance'] as const;
export type PrimaryFilter = (typeof primaryFilters)[number];
export const sorts = ['Newest first', 'Oldest first', 'Title A–Z', 'Largest first'] as const;
export type Sort = (typeof sorts)[number];
export const mimeExtensions = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png',
  'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif',
} as const;
export type SupportedMime = keyof typeof mimeExtensions;
// Match the health backend's default upload limit and bound memory use on mobile.
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const acceptedMimeTypes = Object.keys(mimeExtensions) as SupportedMime[];
export type DocumentRow = {
  id: string; owner_user_id: string; family_profile_id: string | null;
  title: string; document_type: string; storage_path: string; mime_type: string;
  file_size_bytes: number | null; processing_status: string; uploaded_at: string; updated_at: string;
};
export type VaultFile = DocumentRow & { name: string; category: string; size: string };
export type DocumentDraft = { title: string; category?: string; mimeType: SupportedMime; familyProfileId?: string };
export type ReviewStatus = 'pending' | 'verified' | 'dismissed';
export type DocumentField = {
  id: string; document_id: string; field_name: string; field_value: string;
  normalized_value: string | null; confidence_score: number | null; page_number: number | null;
  review_status: string;
};
const acronyms: Record<string, string> = {
  id: 'ID', pan: 'PAN', gst: 'GST', gstin: 'GSTIN', cgst: 'CGST', sgst: 'SGST', igst: 'IGST',
  tan: 'TAN', tin: 'TIN', vat: 'VAT', ifsc: 'IFSC', iban: 'IBAN', swift: 'SWIFT', micr: 'MICR',
  epic: 'EPIC', vid: 'VID', uhid: 'UHID', utr: 'UTR', gpa: 'GPA', cgpa: 'CGPA', sgpa: 'SGPA',
  hba1c: 'HbA1c', hdl: 'HDL', ldl: 'LDL', tsh: 'TSH', wbc: 'WBC', rbc: 'RBC',
  ocr: 'OCR', dob: 'DOB',
};

function readableIdentifier(identifier: string) {
  return identifier.split(/[_\s]+/).filter(Boolean).map((word, index) => {
    const lower = word.toLowerCase();
    return (Object.prototype.hasOwnProperty.call(acronyms, lower) ? acronyms[lower] : undefined) ?? (index > 0 && ['of', 'and', 'to', 'for', 'by', 'in'].includes(lower)
      ? lower : lower.charAt(0).toUpperCase() + lower.slice(1));
  }).join(' ');
}

const documentTypeIds = [
  'identity_document', 'education_certificate', 'mark_sheet', 'invoice', 'receipt', 'bank_statement',
  'travel_ticket', 'bus_ticket', 'train_ticket', 'flight_ticket', 'medical_report', 'insurance_policy', 'utility_bill', 'tax_document', 'contract', 'personal_document', 'other',
  'driving_licence', 'aadhaar', 'pan_card', 'passport', 'voter_id', 'residence_permit',
  'admit_card', 'degree_certificate', 'diploma_certificate', 'provisional_certificate', 'transfer_certificate', 'bonafide_certificate',
  'board_mark_sheet', 'academic_transcript', 'semester_grade_card', 'school_report_card',
  'tax_invoice', 'proforma_invoice', 'commercial_invoice', 'payment_receipt', 'sales_receipt', 'fee_receipt', 'rent_receipt',
  'bank_passbook', 'bank_balance_certificate', 'bank_account_details',
  'lab_report', 'discharge_summary', 'prescription', 'diagnostic_report', 'health_checkup',
  'health_insurance_policy', 'motor_insurance_policy', 'life_insurance_policy',
  'electricity_bill', 'water_bill', 'gas_bill', 'telephone_bill',
  'form_16', 'income_tax_return', 'tax_assessment', 'tax_certificate',
  'employment_agreement', 'lease_agreement', 'service_agreement', 'offer_letter',
  'birth_certificate', 'application_form', 'resume', 'appointment_letter',
] as const;

const documentTypeLabels: Record<string, string> = Object.fromEntries(
  documentTypeIds.map(id => [id, readableIdentifier(id)]),
);
documentTypeLabels.other = 'Other Document';

export const DOCUMENT_ANALYSIS_VERSION_FIELD = 'document_analysis_version';
export const DOCUMENT_REVIEW_RECEIPT_FIELD = 'document_review_receipt';
const isClassification = (fieldName: string) => ['document_classification', 'document_parent_classification', 'document_subtype'].includes(fieldName);

export function expiredStatusLabel(expiryDate?: string, today = todayIsoLocal()): string | undefined {
  if (!expiryDate || !parseIsoDate(expiryDate) || expiryDate >= today) return undefined;
  return `Expired on ${formatDisplayDate(expiryDate)}`;
}

export function isDateDocumentField(fieldName: string, value?: string | null) {
  return fieldName === 'date_of_birth' || fieldName === 'deadline' || /(?:^|_)(date|until)$/.test(fieldName) || Boolean(value && parseIsoDate(value));
}

export function formatDocumentFieldLabel(fieldName: string) {
  if (fieldName === 'document_classification') return 'Document Type';
  if (fieldName === 'email') return 'Contact Email';
  if (fieldName === 'document_parent_classification') return 'Document Category';
  if (fieldName === 'document_subtype') return 'Document Type';
  return fieldName.split(':').map(readableIdentifier).join(' · ');
}

export function formatDocumentFieldValue(fieldName: string, value: string) {
  if (!isClassification(fieldName)) return value;
  const lower = value.toLowerCase();
  return (Object.prototype.hasOwnProperty.call(documentTypeLabels, lower) ? documentTypeLabels[lower] : undefined)
    ?? (/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(value) ? readableIdentifier(value) : value);
}

export function documentFieldsForReview(fields: DocumentField[]): DocumentField[] {
  const publicFields = fields.filter(field => ![DOCUMENT_ANALYSIS_VERSION_FIELD, DOCUMENT_REVIEW_RECEIPT_FIELD].includes(field.field_name));
  const classification = publicFields.find(field => field.field_name === 'document_classification');
  const subtype = publicFields.find(field => field.field_name === 'document_subtype');
  const parent = publicFields.find(field => field.field_name === 'document_parent_classification');
  const value = (field?: DocumentField) => (field?.normalized_value ?? field?.field_value)?.trim();
  const parentValue = value(parent);
  const subtypeValue = value(subtype);
  const classificationValue = value(classification);

  // Show only the single most specific document type (e.g., Driving Licence)
  // and hide redundant internal broad classifications (e.g., identity_document).
  // All rows remain preserved in Supabase for backend categorization & history.
  let primaryType: DocumentField | undefined;
  if (
    subtype &&
    (!classification ||
      (parentValue && classificationValue === parentValue && subtypeValue !== parentValue) ||
      (subtypeValue === classificationValue && subtype.review_status !== 'pending' && classification.review_status === 'pending'))
  ) {
    primaryType = subtype;
  } else {
    primaryType = classification ?? subtype ?? parent;
  }

  const otherFields = publicFields.filter(field => !isClassification(field.field_name));
  return primaryType ? [primaryType, ...otherFields] : otherFields;
}

export function documentReviewInitialValue(field: DocumentField) {
  const raw = field.normalized_value ?? field.field_value;
  if (isClassification(field.field_name)) return formatDocumentFieldValue(field.field_name, raw);
  if (isDateDocumentField(field.field_name, raw)) {
    return formatDisplayDate(raw, raw);
  }
  return raw;
}

export function documentReviewDateError(field: DocumentField, displayedValue: string) {
  if (!isDateDocumentField(field.field_name, field.normalized_value ?? field.field_value)) return undefined;
  const trimmed = displayedValue.trim();
  if (!trimmed) return 'Required';
  return parseDisplayDate(trimmed) ? undefined : 'Use a valid date in DD-MM-YYYY format.';
}

export function documentReviewValue(field: DocumentField, displayedValue: string) {
  if (isDateDocumentField(field.field_name, field.normalized_value ?? field.field_value)) {
    return parseDisplayDate(displayedValue) ?? normalizeDate(displayedValue)?.value ?? displayedValue;
  }
  if (!isClassification(field.field_name)) return displayedValue;
  const previous = field.normalized_value ?? field.field_value;
  if (displayedValue.trim() === formatDocumentFieldValue(field.field_name, previous)) return previous;
  const lower = displayedValue.trim().toLowerCase();
  return Object.entries(documentTypeLabels).find(([id, label]) => id === lower || label.toLowerCase() === lower)?.[0] ?? displayedValue;
}

const FILENAME_EXT_PATTERN = /\.(?:pdf|jpe?g|png|webp|gif|heic|heif)$/i;
const AUTO_FILENAME_PATTERN = /^(?:img|dsc|pxl|scan|photo|doc|screenshot|whatsapp[\s_-]+image|document)[\s_-]*\d/i;
const OPAQUE_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$|^[0-9a-f]{16,}$/i;

export function isFilenameLikeTitle(title: string | null | undefined): boolean {
  const trimmed = title?.trim();
  if (!trimmed) return true;
  if (FILENAME_EXT_PATTERN.test(trimmed)) return true;
  if (AUTO_FILENAME_PATTERN.test(trimmed)) return true;
  if (OPAQUE_ID_PATTERN.test(trimmed)) return true;
  return false;
}

const TITLE_CONTEXT_PRIORITIES: Record<string, readonly string[]> = {
  invoice: ['vendor', 'seller_name', 'supplier_name', 'provider', 'invoice_number'],
  receipt: ['vendor', 'merchant', 'provider', 'landlord_name', 'receipt_number'],
  utility_bill: ['provider', 'vendor', 'biller', 'utility_bill_number', 'consumer_number'],
  bank_statement: ['bank_name', 'full_name', 'account_number'],
  tax_document: ['employer', 'issuer', 'full_name', 'assessment_year', 'financial_year'],
  education_certificate: ['degree', 'institution', 'school_name', 'full_name'],
  mark_sheet: ['institution', 'school_name', 'full_name', 'semester'],
  insurance_policy: ['insurer', 'provider', 'full_name', 'policy_number'],
  medical_report: ['hospital_name', 'laboratory_name', 'clinic_name', 'full_name'],
  contract: ['employer', 'company_name', 'landlord_name', 'tenant_name', 'full_name'],
  travel_ticket: ['destination', 'boarding_point'],
  identity_document: ['full_name'],
  personal_document: ['full_name'],
};

const TITLE_DATE_PRIORITIES = [
  'invoice_date', 'receipt_date', 'billing_date', 'statement_date', 'report_date',
  'issue_date', 'graduation_date', 'effective_date', 'expiry_date', 'journey_date',
] as const;

const DATED_TITLE_TYPES = new Set([
  'invoice', 'receipt', 'utility_bill', 'bank_statement', 'tax_document', 'medical_report', 'travel_ticket',
]);

const SUBTYPE_PARENT_MAP: Record<string, string> = {
  bus_ticket: 'travel_ticket', train_ticket: 'travel_ticket', flight_ticket: 'travel_ticket',
  driving_licence: 'identity_document', aadhaar: 'identity_document', pan_card: 'identity_document',
  passport: 'identity_document', voter_id: 'identity_document', residence_permit: 'identity_document',
  admit_card: 'education_certificate', degree_certificate: 'education_certificate', diploma_certificate: 'education_certificate',
  provisional_certificate: 'education_certificate', transfer_certificate: 'education_certificate',
  bonafide_certificate: 'education_certificate',
  board_mark_sheet: 'mark_sheet', academic_transcript: 'mark_sheet',
  semester_grade_card: 'mark_sheet', school_report_card: 'mark_sheet',
  tax_invoice: 'invoice', proforma_invoice: 'invoice', commercial_invoice: 'invoice',
  payment_receipt: 'receipt', sales_receipt: 'receipt', fee_receipt: 'receipt', rent_receipt: 'receipt',
  bank_passbook: 'bank_statement', bank_balance_certificate: 'bank_statement', bank_account_details: 'bank_statement',
  lab_report: 'medical_report', discharge_summary: 'medical_report', prescription: 'medical_report',
  diagnostic_report: 'medical_report', health_checkup: 'medical_report',
  health_insurance_policy: 'insurance_policy', motor_insurance_policy: 'insurance_policy', life_insurance_policy: 'insurance_policy',
  electricity_bill: 'utility_bill', water_bill: 'utility_bill', gas_bill: 'utility_bill', telephone_bill: 'utility_bill',
  form_16: 'tax_document', income_tax_return: 'tax_document', tax_assessment: 'tax_document', tax_certificate: 'tax_document',
  employment_agreement: 'contract', lease_agreement: 'contract', service_agreement: 'contract', offer_letter: 'contract',
  birth_certificate: 'personal_document', application_form: 'personal_document', resume: 'personal_document', appointment_letter: 'personal_document',
};

function reliableTravelLocation(value?: string): string | undefined {
  const text = value?.trim().replace(/\s+/g, ' ');
  if (!text || text.length > 120 || text.split(' ').length > 12 || !/\p{L}/u.test(text)) return undefined;
  if (/\b(?:free travel|allowed only|travel is|travel are|permitted|not valid|valid only|valid for|please|must|should|shall|cannot|will be|subject to|terms and conditions|learn more|know more|visit our|no refund|cancellation|eligible|ticket is|tickets are|proof of|passengers? (?:are|must|should))\b|https?:\/\/|www\.|[!?;]/i.test(text)) return undefined;
  return text;
}

function filenameTypeHint(filename?: string): string | undefined {
  if (!filename || !FILENAME_EXT_PATTERN.test(filename)) return undefined;
  const stem = filename.replace(FILENAME_EXT_PATTERN, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/[_\-.]+/g, ' ');
  if (/\b(?:admit\s*card|hall\s*ticket)\b/i.test(stem)) return 'admit_card';
  return [...documentTypeIds].sort((a, b) => b.length - a.length)
    .find(type => new RegExp(`\\b${type.replace(/_/g, '\\s*')}\\b`, 'i').test(stem));
}

export function suggestDocumentTitle(fields: DocumentField[], filename?: string): string | null {
  const usable = fields.filter(
    field => ![DOCUMENT_ANALYSIS_VERSION_FIELD, DOCUMENT_REVIEW_RECEIPT_FIELD].includes(field.field_name) && field.review_status !== 'dismissed',
  );
  if (!usable.length) return null;

  const valueOf = (name: string) => {
    const row = usable.find(field => field.field_name === name);
    const val = (row?.normalized_value ?? row?.field_value)?.trim();
    return val || undefined;
  };

  const classified = valueOf('document_subtype') ?? valueOf('document_classification');
  const hasContent = usable.some(field => !isClassification(field.field_name) && !!valueOf(field.field_name));
  // A recognised filename can clarify a generic title suggestion, but cannot
  // replace a specific classification from the actual document.
  const rawType = (!classified || ['other', 'personal_document'].includes(classified)) && hasContent
    ? filenameTypeHint(filename) ?? classified : classified;
  const rawParent = (rawType ? SUBTYPE_PARENT_MAP[rawType.toLowerCase()] : undefined)
    ?? valueOf('document_parent_classification')
    ?? rawType;
  const typeLabel = rawType && rawType.toLowerCase() !== 'other'
    ? formatDocumentFieldValue('document_classification', rawType)
    : undefined;

  if (rawParent === 'travel_ticket' || rawType === 'travel_ticket') {
    const type = typeLabel ?? 'Travel Ticket';
    const boarding = reliableTravelLocation(valueOf('boarding_point')) ?? reliableTravelLocation(valueOf('journey_origin'));
    const destination = reliableTravelLocation(valueOf('destination')) ?? reliableTravelLocation(valueOf('dropping_point'));
    const key = (location: string) => location.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const context = boarding && destination
      ? (key(boarding) === key(destination) ? destination : `${boarding} to ${destination}`)
      : destination ? `to ${destination}` : boarding ? `from ${boarding}` : undefined;
    const title = context ? `${type} — ${context}` : type;
    return title.length > 120 ? title.slice(0, 119).trimEnd() + '…' : title;
  }
  if (rawType === 'admit_card') {
    const context = valueOf('exam_name') ?? valueOf('institution');
    const title = context ? `Admit Card — ${context}` : 'Admit Card';
    return title.length > 120 ? title.slice(0, 119).trimEnd() + '…' : title;
  }

  const priorityKeys = [
    ...(rawParent ? (TITLE_CONTEXT_PRIORITIES[rawParent.toLowerCase()] ?? []) : []),
    'vendor', 'institution', 'bank_name', 'insurer', 'full_name',
  ];
  let context: string | undefined;
  for (const key of priorityKeys) {
    const candidate = valueOf(key);
    if (candidate && candidate.toLowerCase() !== typeLabel?.toLowerCase()) {
      context = candidate;
      break;
    }
  }

  let datePart: string | undefined;
  if (rawParent && DATED_TITLE_TYPES.has(rawParent.toLowerCase())) {
    for (const key of TITLE_DATE_PRIORITIES) {
      const candidate = valueOf(key);
      if (candidate) {
        const formatted = formatDisplayDate(candidate);
        if (formatted) { datePart = formatted; break; }
      }
    }
  }

  const parts: string[] = [];
  if (typeLabel) parts.push(typeLabel);
  if (context) parts.push(context);
  if (!parts.length && !datePart) return null;

  let title = parts.join(' — ');
  if (datePart) title = title ? `${title} (${datePart})` : datePart;
  title = title.replace(/\s+/g, ' ').trim();
  return title.length > 120 ? title.slice(0, 119).trimEnd() + '…' : title;
}

export function formatSize(bytes?: number | null) {
  if (bytes == null) return 'Size unavailable';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}
export function categoryLabel(value: string | null | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === PENDING_CATEGORY) return UNCATEGORISED;
  return categories.find(category => category.toLowerCase() === trimmed.toLowerCase()) ?? trimmed;
}
export function displayFile(row: DocumentRow): VaultFile {
  return { ...row, name: row.title, category: categoryLabel(row.document_type), size: formatSize(row.file_size_bytes) };
}
export function applyAssignedCategory(file: VaultFile, documentType?: string): VaultFile {
  // A delayed processing response must never replace a manual correction.
  if (file.document_type !== PENDING_CATEGORY || !documentType || documentType === PENDING_CATEGORY) return file;
  return { ...file, document_type: documentType, category: categoryLabel(documentType) };
}
export function documentDownloadName(file: VaultFile) {
  const extension = mimeExtensions[file.mime_type as SupportedMime] ?? 'file';
  const title = file.name.replace(/[<>:"/\\|?*]/g, '-').replace(/\p{Cc}/gu, '').trim().slice(0, 150).replace(/^[. ]+|[. ]+$/g, '') || 'Document';
  const suffix = title.split('.').pop()?.toLowerCase();
  return title.includes('.') && (suffix === extension || (extension === 'jpg' && suffix === 'jpeg')) ? title : `${title}.${extension}`;
}
export function groupFor(file: VaultFile): Category {
  const category = categoryLabel(file.document_type);
  const known = categories.find(value => value === category);
  if (known) return known;
  // Existing Health records can have a legacy medical document type in this
  // column. Explicit Vault categories take precedence over the storage path.
  if (file.storage_path.startsWith(`${file.owner_user_id}/health/`) || /health|medical|lab.report|prescription/i.test(category)) return 'Health';
  return 'Other';
}
export function categoryCounts(files: VaultFile[]): Record<Filter, number> {
  const counts = Object.fromEntries(filters.map(filter => [filter, 0])) as Record<Filter, number>;
  counts.All = files.length;
  for (const file of files) counts[groupFor(file)]++;
  return counts;
}
export function statusLabel(status: string) {
  return ({ uploaded: 'Uploaded', processing: 'Processing', completed: 'Processed', failed: 'Processing failed' } as Record<string, string>)[status] ?? status;
}
export function formatUploaded(date: string) {
  return formatDisplayDate(date, 'Date unavailable');
}
export function filterFiles(files: VaultFile[], search: string, filter: Filter, sort: Sort) {
  const query = search.trim().toLowerCase();
  return files.filter(file => (filter === 'All' || groupFor(file) === filter) &&
    [file.name, file.category, groupFor(file), file.mime_type, statusLabel(file.processing_status), formatUploaded(file.uploaded_at)].some(value => value.toLowerCase().includes(query)))
    .sort((a, b) => sort === 'Title A–Z' ? a.name.localeCompare(b.name) : sort === 'Largest first' ? (b.file_size_bytes ?? 0) - (a.file_size_bytes ?? 0) : sort === 'Oldest first' ? a.uploaded_at.localeCompare(b.uploaded_at) : b.uploaded_at.localeCompare(a.uploaded_at));
}
export function supportedMime(name: string, type?: string | null): SupportedMime | undefined {
  const reported = type?.split(';')[0].trim().toLowerCase();
  const extension = name.split('.').pop()?.toLowerCase();
  // Document providers may report a PDF as a download or generic binary. The
  // actual PDF header is checked by validateDocumentBytes before upload.
  if (extension === 'pdf' || reported === 'application/x-pdf' || reported === 'application/acrobat' || reported === 'text/pdf') return 'application/pdf';
  if (reported && acceptedMimeTypes.includes(reported as SupportedMime)) return reported as SupportedMime;
  if (reported && reported !== 'application/octet-stream' && reported !== 'binary/octet-stream' && reported !== 'image/jpg') return undefined;
  return extension === 'jpeg' || reported === 'image/jpg' ? 'image/jpeg' : acceptedMimeTypes.find(mime => mimeExtensions[mime] === extension);
}
export function validateFile(mime: SupportedMime | undefined, size: number) {
  if (!mime || !acceptedMimeTypes.includes(mime)) return 'Choose a PDF or supported image (JPEG, PNG, WebP, GIF, HEIC or HEIF).';
  if (!Number.isFinite(size) || size <= 0) return 'The selected file is empty or unavailable.';
  if (size > MAX_FILE_BYTES) return 'Choose a file no larger than 10 MB.';
}

export function validateDocumentBytes(mime: SupportedMime, buffer: ArrayBuffer) {
  const sizeIssue = validateFile(mime, buffer.byteLength);
  if (sizeIssue) return sizeIssue;
  const bytes = new Uint8Array(buffer);
  const text = String.fromCharCode(...bytes.slice(0, 1024));
  const valid = mime === 'application/pdf' ? text.includes('%PDF-')
    : mime === 'image/jpeg' ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    : mime === 'image/png' ? bytes[0] === 137 && text.slice(1, 4) === 'PNG' && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10
    : mime === 'image/gif' ? text.startsWith('GIF87a') || text.startsWith('GIF89a')
    : mime === 'image/webp' ? text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP'
    : text.slice(4, 8) === 'ftyp' && /heic|heix|hevc|hevx|mif1|msf1/.test(text.slice(8, 64));
  if (!valid) return 'The file content does not match the selected PDF or image type.';
}
