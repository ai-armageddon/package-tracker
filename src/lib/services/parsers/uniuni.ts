import { normalizeTrackingNumber } from '../carriers';
import type { TrackingEvent, TrackingResult } from '../tracking-types';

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

function formatTimestamp(value: unknown): { date: string; time: string } {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return { date: '', time: '' };

  const parsed = new Date(numeric * 1000);
  if (Number.isNaN(parsed.getTime())) return { date: '', time: '' };

  return {
    date: parsed.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }),
    time: parsed.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }),
  };
}

function parseEvent(value: unknown): TrackingEvent | null {
  if (!isRecord(value)) return null;

  const status = readString(value, 'code', 'description_en', 'pathInfo');
  if (!status) return null;

  const detail = readString(value, 'pathInfo', 'description_en', 'code') || status;
  const location = readString(value, 'pathAddress', 'pathAddr');
  const { date, time } = formatTimestamp(value.pathTime);

  return { status, detail, location, date, time };
}

export function parseUniUniTrackingResponse(
  payload: unknown,
  trackingNumber: string,
): TrackingResult {
  const emptyResult: TrackingResult = {
    trackingNumber,
    summary: '',
    events: [],
  };

  if (!isRecord(payload) || !isRecord(payload.data)) return emptyResult;

  const shipments = Array.isArray(payload.data.valid_tno)
    ? payload.data.valid_tno.filter(isRecord)
    : [];
  const normalized = normalizeTrackingNumber(trackingNumber);
  const shipment =
    shipments.find(
      (candidate) =>
        normalizeTrackingNumber(readString(candidate, 'tno')) === normalized,
    ) ?? shipments[0];

  if (!shipment) {
    return {
      ...emptyResult,
      summary: readString(payload, 'ret_msg'),
    };
  }

  const events = (Array.isArray(shipment.spath_list) ? shipment.spath_list : [])
    .map(parseEvent)
    .filter((event): event is TrackingEvent => Boolean(event))
    .sort((left, right) => {
      const leftTime = Date.parse(`${left.date} ${left.time}`) || 0;
      const rightTime = Date.parse(`${right.date} ${right.time}`) || 0;
      return rightTime - leftTime;
    });

  return {
    trackingNumber,
    summary: events[0]?.detail || readString(shipment, 'state') || '',
    events,
  };
}
