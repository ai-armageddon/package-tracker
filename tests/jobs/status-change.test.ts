import { describe, expect, it } from 'vitest';
import { buildStatusKey, decideStatusChange, isCheckDue, toIsoDay } from '@/jobs/status-change';

const event = (overrides: Partial<Parameters<typeof decideStatusChange>[1]> = {}) => ({
  status: 'In Transit',
  detail: 'Arrived at Facility',
  location: 'OAKLAND, CA, US',
  date: '10/19/2026',
  time: '11:02 PM',
  ...overrides,
});

describe('isCheckDue', () => {
  it('fires on every interval boundary of the hour', () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 9, 20, 14, minute, 30));

    expect([0, 15, 30, 45].map((m) => isCheckDue(15, at(m)))).toEqual([true, true, true, true]);
    expect([1, 7, 14, 16, 44, 59].map((m) => isCheckDue(15, at(m)))).toEqual([
      false, false, false, false, false, false,
    ]);
    expect(isCheckDue(60, at(0))).toBe(true);
    expect(isCheckDue(60, at(30))).toBe(false);
    expect(isCheckDue(1, at(37))).toBe(true);
  });
});

describe('toIsoDay / buildStatusKey', () => {
  it('reduces scraped and stored dates to a calendar day', () => {
    expect(toIsoDay('October 20, 2026')).toBe('2026-10-20');
    expect(toIsoDay('10/20/2026')).toBe('2026-10-20');
    expect(toIsoDay(new Date(Date.UTC(2026, 9, 20, 23, 59))).valueOf()).toBe('2026-10-20');
    expect(toIsoDay('')).toBe('');
    expect(toIsoDay(null)).toBe('');
    expect(toIsoDay(undefined)).toBe('');
  });

  it('joins status, detail, and day into one comparable key', () => {
    expect(buildStatusKey('Delivered', 'Left at door', '2026-10-20')).toBe(
      'Delivered|Left at door|2026-10-20',
    );
    expect(buildStatusKey(null, null, '')).toBe('null|null|');
  });
});

describe('decideStatusChange', () => {
  const stored = {
    lastStatus: 'In Transit',
    lastDetail: 'Arrived at Facility',
    lastStatusDate: new Date('2026-10-19T23:02:00Z'),
  };

  it('persists but does not notify the first status a package ever gets', () => {
    expect(
      decideStatusChange({ lastStatus: null, lastDetail: null, lastStatusDate: null }, event()),
    ).toEqual({ changed: true, shouldPersist: true, shouldNotify: false, shouldAutoDelete: false });
  });

  it('does nothing when status, detail, and day are unchanged', () => {
    expect(decideStatusChange(stored, event())).toEqual({
      changed: false,
      shouldPersist: false,
      shouldNotify: false,
      shouldAutoDelete: false,
    });
  });

  it('ignores the time of day and the date format when comparing', () => {
    expect(decideStatusChange(stored, event({ date: 'October 19, 2026', time: '8:00 AM' })).changed).toBe(false);
  });

  it('notifies when the detail changes under the same status', () => {
    const decision = decideStatusChange(stored, event({ detail: 'Departed from Facility' }));
    expect(decision).toMatchObject({ changed: true, shouldPersist: true, shouldNotify: true, shouldAutoDelete: false });
  });

  it('treats the same status on a new day as a change worth reporting', () => {
    const decision = decideStatusChange(stored, event({ date: '10/20/2026' }));
    expect(decision.shouldNotify).toBe(true);
  });

  it('flags delivered packages for auto-removal, whatever the exact wording', () => {
    expect(decideStatusChange(stored, event({ status: 'Delivered' })).shouldAutoDelete).toBe(true);
    expect(
      decideStatusChange(stored, event({ status: 'Delivered, Left with Individual' })).shouldAutoDelete,
    ).toBe(true);
    expect(decideStatusChange(stored, event({ status: 'Out for Delivery' })).shouldAutoDelete).toBe(false);
  });

  it('never auto-removes a package whose very first status is delivered', () => {
    const fresh = { lastStatus: null, lastDetail: null, lastStatusDate: null };
    const decision = decideStatusChange(fresh, event({ status: 'Delivered' }));
    expect(decision.shouldPersist).toBe(true);
    expect(decision.shouldNotify).toBe(false);
    expect(decision.shouldAutoDelete).toBe(false);
  });

  it('does not persist or notify an event without a status', () => {
    const decision = decideStatusChange(stored, event({ status: '' }));
    expect(decision.changed).toBe(true);
    expect(decision.shouldPersist).toBe(false);
    expect(decision.shouldNotify).toBe(false);
  });
});
