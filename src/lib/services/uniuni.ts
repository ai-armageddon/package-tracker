import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import treeKill from 'tree-kill';
import { normalizeTrackingNumber } from './carriers';
import { parseUniUniTrackingResponse } from './parsers/uniuni';
import type { TrackingResult } from './tracking-types';

puppeteer.use(StealthPlugin());

const TRACK_URL = 'https://www.uniuni.com/tracking/';
const TRACKING_RESPONSE_PATH = '/tracking/trackinguniuninew';

async function scrapePage(
  page: import('puppeteer').Page,
  trackingNumber: string,
): Promise<TrackingResult> {
  const normalized = normalizeTrackingNumber(trackingNumber);
  const responsePromise = page
    .waitForResponse(
      (response) => {
        if (!response.url().includes(TRACKING_RESPONSE_PATH)) return false;

        try {
          const requestedNumber = new URL(response.url()).searchParams.get('id') || '';
          return normalizeTrackingNumber(requestedNumber) === normalized;
        } catch {
          return false;
        }
      },
      { timeout: 30000 },
    )
    .catch(() => null);

  await page.goto(`${TRACK_URL}?no=${encodeURIComponent(normalized)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });

  const response = await responsePromise;
  if (!response) {
    throw new Error('UniUni tracking response was not received');
  }

  return parseUniUniTrackingResponse(await response.json(), normalized);
}

export async function checkUniUniTracking(
  trackingNumbers: string[],
): Promise<TrackingResult[]> {
  if (trackingNumbers.length === 0) return [];

  const browser = await puppeteer.launch({
    headless: process.env.UNIUNI_BROWSER_MODE !== 'headful',
    executablePath: process.env.UNIUNI_CHROME_PATH || undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  const results: TrackingResult[] = [];

  try {
    for (const trackingNumber of trackingNumbers) {
      const normalized = normalizeTrackingNumber(trackingNumber);
      const page = await browser.newPage();

      try {
        await page.setViewport({ width: 1280, height: 800 });
        results.push(await scrapePage(page, normalized));
      } catch (err) {
        console.error(`UniUni scrape error for ${normalized}:`, err);
        results.push({ trackingNumber: normalized, summary: '', events: [] });
      } finally {
        await page.close();
      }

      if (trackingNumbers.length > 1) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  } finally {
    const pid = browser.process()?.pid;
    await browser.close().catch(() => {});
    if (pid) {
      await new Promise<void>((resolve) => treeKill(pid, 'SIGKILL', () => resolve()));
    }
  }

  return results;
}
