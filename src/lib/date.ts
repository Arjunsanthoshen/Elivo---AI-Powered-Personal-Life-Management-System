const DAY_MS = 86_400_000;

export type DateParts = {
  year: number;
  month: number;
  day: number;
};

export type NormalizedDate = {
  value: string | null;
  note?: string;
};

const MONTH_NAMES: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) return 0;
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1 || year > 9999 || month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

export function formatIsoParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function formatDisplayParts(year: number, month: number, day: number): string {
  return `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${String(year).padStart(4, '0')}`;
}

export function parseIsoDate(value: string | null | undefined): DateParts | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return isValidCalendarDate(year, month, day) ? { year, month, day } : null;
}

/**
 * Parse a manual user-entered date in DD-MM-YYYY format and return ISO YYYY-MM-DD.
 * Rejects non-DD-MM-YYYY formats (such as YYYY-MM-DD, 2-digit years, or invalid calendar dates).
 */
export function parseDisplayDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  return isValidCalendarDate(year, month, day) ? formatIsoParts(year, month, day) : null;
}

/**
 * Normalize an extracted or user-supplied date string to ISO YYYY-MM-DD.
 * Matches backend rule_intelligence.normalization.normalize_date semantics:
 * - Accepts Indian DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY
 * - Accepts ISO YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD
 * - Accepts named month formats (e.g. 17 December 2026, Dec 17 2026)
 * - Flags US-only numeric order (e.g. 11/18/2026) as ambiguous
 */
export function normalizeDate(raw: string | null | undefined): NormalizedDate | null {
  if (!raw) return null;
  const cleaned = raw
    .normalize('NFKC')
    .replace(/(?<=\d)(?:st|nd|rd|th)\b/gi, '')
    .replace(/,/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\.?\s+/i, '');
  if (!cleaned) return null;

  const numericMatch = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(cleaned);
  if (numericMatch) {
    const first = Number(numericMatch[1]);
    const second = Number(numericMatch[2]);
    const year = Number(numericMatch[3]);
    if (isValidCalendarDate(year, second, first)) {
      return { value: formatIsoParts(year, second, first) };
    }
    if (first <= 12 && second > 12 && isValidCalendarDate(year, first, second)) {
      return { value: null, note: 'Ambiguous numeric date order' };
    }
    return null;
  }

  const isoMatch = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/.exec(cleaned);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    return isValidCalendarDate(year, month, day) ? { value: formatIsoParts(year, month, day) } : null;
  }

  const dmyTextMatch = /^(\d{1,2})[\s./-]+([A-Za-z]+)[\s./-]+(\d{4})$/.exec(cleaned);
  if (dmyTextMatch) {
    const day = Number(dmyTextMatch[1]);
    const month = MONTH_NAMES[dmyTextMatch[2].toLowerCase()];
    const year = Number(dmyTextMatch[3]);
    return month && isValidCalendarDate(year, month, day) ? { value: formatIsoParts(year, month, day) } : null;
  }

  const mdyTextMatch = /^([A-Za-z]+)\s+(\d{1,2})\s+(\d{4})$/.exec(cleaned);
  if (mdyTextMatch) {
    const month = MONTH_NAMES[mdyTextMatch[1].toLowerCase()];
    const day = Number(mdyTextMatch[2]);
    const year = Number(mdyTextMatch[3]);
    return month && isValidCalendarDate(year, month, day) ? { value: formatIsoParts(year, month, day) } : null;
  }

  return null;
}

export function formatDisplayDate(value: string | null | undefined, fallback = ''): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;

  const isoParts = parseIsoDate(trimmed);
  if (isoParts) {
    return formatDisplayParts(isoParts.year, isoParts.month, isoParts.day);
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && trimmed.includes('T')) {
    return displayFromLocalDate(parsed);
  }

  const normalized = normalizeDate(trimmed);
  if (normalized?.value) {
    const parts = parseIsoDate(normalized.value);
    if (parts) return formatDisplayParts(parts.year, parts.month, parts.day);
  }

  return fallback;
}

export function formatDayNumber(day: number): string {
  const date = new Date(day * DAY_MS);
  return formatDisplayParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function isoFromLocalDate(date = new Date()): string {
  return formatIsoParts(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function displayFromLocalDate(date = new Date()): string {
  return formatDisplayParts(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function todayIsoLocal(): string {
  return isoFromLocalDate(new Date());
}

export function todayDisplayLocal(): string {
  return displayFromLocalDate(new Date());
}

export function shiftIsoDate(dateIso: string, deltaDays: number): string {
  const parts = parseIsoDate(dateIso);
  if (!parts) return dateIso;
  const utc = Date.UTC(parts.year, parts.month - 1, parts.day) + deltaDays * DAY_MS;
  const shifted = new Date(utc);
  return formatIsoParts(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

export function areDatesEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  const normA = normalizeDate(a)?.value;
  const normB = normalizeDate(b)?.value;
  return Boolean(normA && normB && normA === normB);
}

/** Preserve the selected local calendar day and clock time with its UTC offset. */
export function localDateTimeWithOffset(day: string, time: string): string | null {
  const parts = parseIsoDate(day);
  const match = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!parts || !match) return null;
  const hour = Number(match[1]), minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  const local = new Date(0);
  local.setFullYear(parts.year, parts.month - 1, parts.day);
  local.setHours(hour, minute, 0, 0);
  if (local.getFullYear() !== parts.year || local.getMonth() !== parts.month - 1 || local.getDate() !== parts.day
    || local.getHours() !== hour || local.getMinutes() !== minute) return null;
  const offset = -local.getTimezoneOffset();
  const sign = offset < 0 ? '-' : '+';
  const absolute = Math.abs(offset);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${day}T${pad(hour)}:${pad(minute)}:00${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`;
}
