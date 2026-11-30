import { normalizeTrackingNumber } from '../carriers';
import type { TrackingEvent, TrackingResult } from '../tracking-types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// The tracking page passes the full shipment as a component's data prop.
// Other components repeat the same events grouped by day.
function findShipmentEvents(value: unknown, trackingNumber: string): unknown[] | null {
  if (!Array.isArray(value) && !isRecord(value)) return null;
  if (isRecord(value) && isRecord(value.data)) {
    const shipment = value.data;
    if (
      normalizeTrackingNumber(readText(shipment.trackingNumber)) === trackingNumber &&
      Array.isArray(shipment.events)
    ) return shipment.events;
  }

  for (const child of Object.values(value)) {
    const events = findShipmentEvents(child, trackingNumber);
    if (events) return events;
  }
  return null;
}

function parseEvent(value: unknown): { timestamp: number; event: TrackingEvent } | null {
  if (!isRecord(value)) return null;
  const status = readText(value.eventDescription) || readText(value.description);
  const timestamp = Date.parse(readText(value.ts) || readText(value.localTs));
  if (!status || !Number.isFinite(timestamp)) return null;

  const instant = new Date(timestamp);
  let timeZone = readText(value.timeZone) || 'UTC';
  let date: string;
  try {
    date = instant.toLocaleDateString('en-US', { dateStyle: 'long', timeZone });
  } catch {
    timeZone = 'UTC';
    date = instant.toLocaleDateString('en-US', { dateStyle: 'long', timeZone });
  }
  const note = readText(value.remark) || readText(value.eventSupplementalInfo);
  const location = readText(value.location) ||
    [value.city, value.state].map(readText).filter(Boolean).join(', ');
  return {
    timestamp,
    event: {
      status,
      detail: note ? `${status}. ${note}` : status,
      location,
      date,
      time: instant.toLocaleTimeString('en-US', {
        hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short', timeZone,
      }),
    },
  };
}

export function parseSpeedXTrackingPage(page: string, trackingNumber: string): TrackingResult {
  const normalized = normalizeTrackingNumber(trackingNumber);
  // The public page's React Server Component stream contains newline-delimited
  // records. Only its JSON model records can contain shipment data.
  for (const line of page.split('\n')) {
    if (!line.includes('"trackingNumber"') || !line.includes('"events"')) continue;
    const model = line.slice(line.indexOf(':') + 1);
    let record: unknown;
    try {
      record = JSON.parse(model);
    } catch {
      continue;
    }
    const scans = findShipmentEvents(record, normalized);
    if (!scans) continue;

    const events = scans.map(parseEvent)
      .filter((scan) => scan !== null)
      .sort((left, right) => right.timestamp - left.timestamp)
      .map((scan) => scan.event);
    return { trackingNumber, summary: events[0]?.detail || '', events };
  }
  return { trackingNumber, summary: '', events: [] };
}
