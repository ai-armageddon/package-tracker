import { normalizeTrackingNumber } from './carriers';
import { parseYanwenTrackingResponse } from './parsers/yanwen';
import type { TrackingResult } from './tracking-types';

const TRACKING_API_URL = 'https://www.yanwenexpress.com/server';
// The official tracking page accepts at most 30 numbers per lookup.
const MAX_NUMBERS_PER_REQUEST = 30;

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
