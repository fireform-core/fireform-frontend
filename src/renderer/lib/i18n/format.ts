const CALENDAR_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const NAIVE_DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/

/**
 * Parse a date-only ISO string (YYYY-MM-DD) as a local calendar date so it does not
 * shift across timezone boundaries west of UTC. Returns null for non-calendar strings
 * or invalid dates (such as 2027-02-31).
 */
export function parseCalendarDate(value: string): Date | null {
  const match = CALENDAR_DATE_RE.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  return date
}

function parseDateValue(
  value: string | Date | null | undefined,
  allowCalendarDate: boolean
): { date: Date | null; rawString?: string } {
  if (value === null || value === undefined) return { date: null }
  if (value instanceof Date) {
    return { date: Number.isNaN(value.getTime()) ? null : value }
  }
  const trimmed = value.trim()
  if (!trimmed) return { date: null }
  if (allowCalendarDate && CALENDAR_DATE_RE.test(trimmed)) {
    return { date: parseCalendarDate(trimmed), rawString: value }
  }
  const date = new Date(trimmed)
  return { date: Number.isNaN(date.getTime()) ? null : date, rawString: value }
}

/**
 * Format a calendar date or timestamp as a numeric regional date (e.g. DD/MM/YYYY for
 * hi-IN/es-ES/ca-ES/fr-FR/pt-BR, YYYY/MM/DD for zh-CN, system default for en).
 */
export function formatDate(
  value: string | Date | null | undefined,
  locale?: string,
  fallback = '—'
): string {
  const { date, rawString } = parseDateValue(value, true)
  if (!date) return rawString !== undefined && rawString.trim() ? rawString : fallback
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

/**
 * Format a timestamp with a localized medium month name and regional time convention,
 * preserving UTC timestamp semantics.
 */
export function formatDateTime(
  value: string | Date | null | undefined,
  locale?: string,
  fallback = '—'
): string {
  const { date, rawString } = parseDateValue(value, false)
  if (!date) return rawString !== undefined && rawString.trim() ? rawString : fallback
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

/**
 * Format a naive wall-clock ISO date-time (such as Open-Meteo hourly timestamps without
 * a Z or UTC offset) while preserving its exact calendar and clock components across
 * browser timezone and DST boundaries. Explicit Z/offset timestamps delegate to formatDateTime.
 */
export function formatLocalDateTime(
  value: string | Date | null | undefined,
  locale?: string,
  fallback = '—'
): string {
  if (typeof value !== 'string') return formatDateTime(value, locale, fallback)
  const trimmed = value.trim()
  if (!trimmed) return fallback
  const match = NAIVE_DATE_TIME_RE.exec(trimmed)
  if (!match) return formatDateTime(value, locale, fallback)

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] ? Number(match[6]) : 0

  const utcDate = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day ||
    utcDate.getUTCHours() !== hour ||
    utcDate.getUTCMinutes() !== minute ||
    utcDate.getUTCSeconds() !== second
  ) {
    return value
  }

  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(utcDate)
}

/**
 * Format a timestamp's time component using the locale's regional time convention.
 */
export function formatTime(
  value: string | Date | null | undefined,
  locale?: string,
  fallback = '—'
): string {
  const { date, rawString } = parseDateValue(value, false)
  if (!date) return rawString !== undefined && rawString.trim() ? rawString : fallback
  return new Intl.DateTimeFormat(locale, {
    timeStyle: 'medium',
  }).format(date)
}

/**
 * Format a 0-indexed month (0 = January .. 11 = December) using Intl so scripts with
 * combining marks (such as Devanagari) are never truncated mid-grapheme.
 */
export function formatShortMonth(monthIndex: number, locale?: string): string {
  if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) return ''
  return new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2024, monthIndex, 1))
}

/**
 * Format a compact day/month label for chart axes using the active regional locale.
 */
export function formatShortDate(
  value: string | Date | null | undefined,
  locale?: string,
  fallback = '—'
): string {
  const { date, rawString } = parseDateValue(value, true)
  if (!date) return rawString !== undefined && rawString.trim() ? rawString : fallback
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
  }).format(date)
}

/**
 * Format a finite number using the active regional locale (system default when undefined).
 */
export function formatNumber(value: number, locale?: string): string {
  if (!Number.isFinite(value)) return String(value)
  return new Intl.NumberFormat(locale).format(value)
}
