/**
 * Carrier pages give us dates as free text ("October 20, 2026", "10/20/2026",
 * sometimes nothing at all). These helpers turn them into values that are safe
 * to store and compare: an unparseable date behaves like a missing one instead
 * of throwing or producing an Invalid Date.
 */

/** Parses a scraped event date, or returns null when it is empty or unparseable. */
export function parseEventDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** The calendar day (YYYY-MM-DD, UTC) of a stored or scraped date, or '' when there is none. */
export function toIsoDay(value: string | Date | null | undefined): string {
  if (!value) return '';
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}
