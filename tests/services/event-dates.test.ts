import { describe, expect, it } from 'vitest';
import { parseEventDate, toIsoDay } from '@/lib/services/event-dates';

describe('parseEventDate', () => {
  it('parses the date formats carriers render', () => {
    expect(parseEventDate('October 20, 2026')?.toISOString()).toBe('2026-10-20T00:00:00.000Z');
    expect(parseEventDate('10/20/2026')?.toISOString()).toBe('2026-10-20T00:00:00.000Z');
    expect(parseEventDate('Tuesday, October 20, 2026')?.toISOString()).toBe('2026-10-20T00:00:00.000Z');
  });

  it('returns null instead of an Invalid Date for empty or unparseable input', () => {
    expect(parseEventDate('')).toBeNull();
    expect(parseEventDate(null)).toBeNull();
    expect(parseEventDate(undefined)).toBeNull();
    expect(parseEventDate('Tracking number not found')).toBeNull();
    expect(parseEventDate('by end of day')).toBeNull();
  });
});

describe('toIsoDay', () => {
  it('reduces scraped and stored dates to a calendar day', () => {
    expect(toIsoDay('October 20, 2026')).toBe('2026-10-20');
    expect(toIsoDay('10/20/2026')).toBe('2026-10-20');
    expect(toIsoDay(new Date(Date.UTC(2026, 9, 20, 23, 59)))).toBe('2026-10-20');
  });

  it('returns an empty day for missing or unparseable dates instead of throwing', () => {
    expect(toIsoDay('')).toBe('');
    expect(toIsoDay(null)).toBe('');
    expect(toIsoDay(undefined)).toBe('');
    expect(toIsoDay('Tracking number not found')).toBe('');
    expect(toIsoDay(new Date('nonsense'))).toBe('');
  });
});
