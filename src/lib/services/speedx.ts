import { CARRIER_CONFIG } from './carriers';
import { parseSpeedXTrackingPage } from './parsers/speedx';
import type { TrackingResult } from './tracking-types';

export async function checkSpeedXTracking(trackingNumbers: string[]): Promise<TrackingResult[]> {
  const results: TrackingResult[] = [];
  for (const trackingNumber of trackingNumbers) {
    if (results.length) await new Promise((resolve) => setTimeout(resolve, 3000));
    try {
      const url = new URL(CARRIER_CONFIG.SpeedX.trackingUrl(trackingNumber));
      url.searchParams.set('_rsc', '1');
      const response = await fetch(url, {
        headers: { RSC: '1' },
        cache: 'no-store',
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      results.push(parseSpeedXTrackingPage(await response.text(), trackingNumber));
    } catch (err) {
      console.error(`SpeedX tracking error for ${trackingNumber}:`, err);
      results.push({ trackingNumber, summary: '', events: [] });
    }
  }
  return results;
}
