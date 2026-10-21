import type { TrackingEvent, TrackingResult } from './usps';

const TRACKING_API_URL = 'https://www.yanwenexpress.com/server';
// The official tracking page accepts at most 30 numbers per lookup.
const MAX_NUMBERS_PER_REQUEST = 30;

// Yanwen reports a coarse category per event. Terminal and problem categories
// get fixed labels so delivered/attention detection works regardless of the
// event message wording ("Deliverd" is Yanwen's own spelling).
const CATEGORY_STATUS: Record<string, string> = {
  deliverd: 'Delivered',
  delivered: 'Delivered',
  returned: 'Returned',
  alert: 'Alert',
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readString(record: JsonRecord, ...keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number') return String(value);
  }
  return '';
}

function normalizeTrackingNumber(value: string): string {
  return value.replace(/[\s-]+/g, '').toUpperCase();
}

function parseOffsetMinutes(timeZone: string): number | null {
  const match = timeZone.match(/^([+-])(\d{2}):?(\d{2})$/);
  if (!match) return null;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === '-' ? -minutes : minutes;
}

// Format in the event's own UTC offset, matching what Yanwen's page shows.
function formatTimestamp(
  value: unknown,
  timeZone: string,
): { date: string; time: string } {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return { date: '', time: '' };

  const offsetMinutes = parseOffsetMinutes(timeZone);
  const parsed = new Date(numeric + (offsetMinutes ?? 0) * 60000);
  if (Number.isNaN(parsed.getTime())) return { date: '', time: '' };

  const zone = offsetMinutes === null ? undefined : 'UTC';
  return {
    date: parsed.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: zone,
    }),
    time: parsed.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZone: zone,
    }),
  };
}

function formatLocation(value: unknown): string {
  if (!isRecord(value)) return '';
  return ['city', 'state', 'country']
    .map((key) => readString(value, key))
    .filter(Boolean)
    .join(', ');
}

function parseEvent(value: JsonRecord): TrackingEvent | null {
  const message = readString(value, 'message');
  const category = readString(value, 'category');
  const status = CATEGORY_STATUS[category.toLowerCase()] || message || category;
  if (!status) return null;

  const { date, time } = formatTimestamp(value.timestamp, readString(value, 'timeZone'));

  return {
    status,
    detail: message || status,
    location: formatLocation(value.location),
    date,
    time,
  };
}

export function parseYanwenTrackingResponse(
  payload: unknown,
  trackingNumber: string,
): TrackingResult {
  const normalized = normalizeTrackingNumber(trackingNumber);
  const shipments = Array.isArray(payload) ? payload.filter(isRecord) : [];
  const shipment = shipments.find(
    (candidate) =>
      normalizeTrackingNumber(readString(candidate, 'expressCode')) === normalized,
  );

  const events = (Array.isArray(shipment?.events) ? shipment.events : [])
    .filter(isRecord)
    .sort((left, right) => (Number(right.timestamp) || 0) - (Number(left.timestamp) || 0))
    .map(parseEvent)
    .filter((event): event is TrackingEvent => Boolean(event));

  return {
    trackingNumber,
    summary: events[0]?.detail || '',
    events,
  };
}

async function fetchTrackingBatch(trackingNumbers: string[]): Promise<unknown> {
  const label = trackingNumbers.map(encodeURIComponent).join(',');
  const response = await fetch(`${TRACKING_API_URL}?label=${label}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    throw new Error(`Yanwen tracking request failed with HTTP ${response.status}`);
  }

  return response.json();
}

export async function checkYanwenTracking(
  trackingNumbers: string[],
): Promise<TrackingResult[]> {
  const normalizedNumbers = trackingNumbers.map(normalizeTrackingNumber);
  const results: TrackingResult[] = [];

  for (let start = 0; start < normalizedNumbers.length; start += MAX_NUMBERS_PER_REQUEST) {
    const batch = normalizedNumbers.slice(start, start + MAX_NUMBERS_PER_REQUEST);

    if (start > 0) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }

    try {
      const payload = await fetchTrackingBatch(batch);
      for (const trackingNumber of batch) {
        results.push(parseYanwenTrackingResponse(payload, trackingNumber));
      }
    } catch (err) {
      console.error(`Yanwen tracking error for ${batch.join(', ')}:`, err);
      for (const trackingNumber of batch) {
        results.push({ trackingNumber, summary: '', events: [] });
      }
    }
  }

  return results;
}
