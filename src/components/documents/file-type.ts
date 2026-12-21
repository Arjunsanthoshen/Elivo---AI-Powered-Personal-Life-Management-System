type FileKind = 'pdf' | 'word' | 'excel' | 'powerpoint' | 'image' | 'text' | 'unknown';
type FileType = { kind: FileKind; label: string };

const extensions: Record<string, FileType> = {
  pdf: { kind: 'pdf', label: 'PDF' },
  doc: { kind: 'word', label: 'DOC' },
  docx: { kind: 'word', label: 'DOCX' },
  xls: { kind: 'excel', label: 'XLS' },
  xlsx: { kind: 'excel', label: 'XLSX' },
  ppt: { kind: 'powerpoint', label: 'PPT' },
  pptx: { kind: 'powerpoint', label: 'PPTX' },
  jpg: { kind: 'image', label: 'JPG' },
  jpeg: { kind: 'image', label: 'JPEG' },
  png: { kind: 'image', label: 'PNG' },
  webp: { kind: 'image', label: 'WEBP' },
  gif: { kind: 'image', label: 'GIF' },
  heic: { kind: 'image', label: 'HEIC' },
  heif: { kind: 'image', label: 'HEIF' },
  txt: { kind: 'text', label: 'TXT' },
};

const mimeFormats = new Map<string, string>([
  ['application/pdf', 'pdf'], ['application/x-pdf', 'pdf'], ['text/pdf', 'pdf'], ['application/acrobat', 'pdf'],
  ['application/msword', 'doc'], ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  ['application/vnd.ms-excel', 'xls'], ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
  ['application/vnd.ms-powerpoint', 'ppt'], ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx'],
  ['image/jpeg', 'jpg'], ['image/jpg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'],
  ['image/gif', 'gif'], ['image/heic', 'heic'], ['image/heif', 'heif'], ['text/plain', 'txt'],
]);

export function fileType(mimeType?: string | null, name?: string, storagePath?: string): FileType {
  const mime = mimeType?.split(';')[0].trim().toLowerCase() ?? '';
  const format = mimeFormats.get(mime);
  if (format) return extensions[format];
  if (mime.startsWith('image/')) return { kind: 'image', label: 'IMG' };
  for (const filename of [storagePath, name]) {
    const extension = filename?.trim().match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
    if (extension && Object.hasOwn(extensions, extension)) return extensions[extension];
  }
  return { kind: 'unknown', label: 'FILE' };
}
