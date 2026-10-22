import type { TrackingEvent } from '@/lib/services/tracking-types';

/** The last status the database remembers for a package. */
export interface StoredStatus {
  lastStatus: string | null;
  lastDetail: string | null;
  lastStatusDate: Date | null;
}

export interface StatusChangeDecision {
  /** The newest scraped event differs from what is stored. */
  changed: boolean;
  /** Persist the new status and timeline: a change with a non-empty status. */
  shouldPersist: boolean;
  /** Notify the user: only for changes on packages that already had a status. */
  shouldNotify: boolean;
  /** Stop tracking after notifying because the package was delivered. */
  shouldAutoDelete: boolean;
}

/** True when a scheduler tick lands on an interval boundary (e.g. :00, :15, :30, :45). */
export function isCheckDue(intervalMinutes: number, now: Date = new Date()): boolean {
  return now.getMinutes() % intervalMinutes === 0;
}

/** The calendar day (YYYY-MM-DD, UTC) of a stored or scraped date, or '' when there is none. */
export function toIsoDay(value: string | Date | null | undefined): string {
  return value ? new Date(value).toISOString().slice(0, 10) : '';
}

export function buildStatusKey(status: string | null, detail: string | null, isoDay: string): string {
  return `${status}|${detail}|${isoDay}`;
}

/**
 * Compares the newest scraped event with the stored status. Status, detail,
 * and the event's calendar day all have to match for the package to count as
 * unchanged, so a repeated "In Transit" on a new day is still reported.
 */
export function decideStatusChange(stored: StoredStatus, latest: TrackingEvent): StatusChangeDecision {
  const eventKey = buildStatusKey(latest.status, latest.detail, toIsoDay(latest.date));
  const currentKey = buildStatusKey(stored.lastStatus, stored.lastDetail, toIsoDay(stored.lastStatusDate));

  const hadPriorStatus = Boolean(stored.lastStatus);
  const changed = eventKey !== currentKey;
  const shouldPersist = changed && Boolean(latest.status);
  const shouldNotify = hadPriorStatus && shouldPersist;

  return {
    changed,
    shouldPersist,
    shouldNotify,
    shouldAutoDelete: shouldNotify && /delivered/i.test(latest.status),
  };
}
