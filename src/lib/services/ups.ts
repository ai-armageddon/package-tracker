import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import treeKill from 'tree-kill';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  normalizeUpsTrackingNumber,
  parseUpsJsonResponse,
  parseUpsRenderedText,
} from './parsers/ups';
import type { TrackingResult } from './tracking-types';

puppeteer.use(StealthPlugin());

const TRACK_URL = 'https://www.ups.com/track';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';

async function delay(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function clickVisibleByText(
  page: import('puppeteer').Page,
  pattern: RegExp
): Promise<boolean> {
  return page.evaluate(
    (source, flags) => {
      const matcher = new RegExp(source, flags);
      const normalizeButtonText = (value: string) =>
        value
          .replace(/\bkeyboard_arrow_(?:up|down|left|right)\b/gi, ' ')
          .replace(/\bexpand_(?:more|less)\b/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      const element = Array.from(
        document.querySelectorAll<HTMLElement>('button, a, [role="button"]')
      ).find((el) => {
        const labels = [
          normalizeButtonText(el.innerText || ''),
          normalizeButtonText(el.textContent || ''),
          normalizeButtonText(el.getAttribute('aria-label') || ''),
        ].filter(Boolean);
        if (!labels.some((label) => matcher.test(label))) return false;
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden'
        );
      });

      if (!element) return false;
      element.scrollIntoView({ block: 'center', inline: 'center' });
      element.click();
      return true;
    },
    pattern.source,
    pattern.flags
  );
}

async function expandUpsDetails(page: import('puppeteer').Page): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const alreadyExpanded = await page
      .evaluate(() => /package history|hide details/i.test(document.body.innerText || ''))
      .catch(() => false);
    if (alreadyExpanded) return true;

    const clicked = await clickVisibleByText(
      page,
      /^(view all shipping details|view detailed progress|show details|view details)$/i
    );
    if (!clicked) return false;

    await page
      .waitForFunction(() => /package history|hide details/i.test(document.body.innerText || ''), {
        timeout: 5000,
      })
      .catch(() => undefined);
  }

  return page
    .evaluate(() => /package history|hide details/i.test(document.body.innerText || ''))
    .catch(() => false);
}

async function submitTrackingFormIfNeeded(
  page: import('puppeteer').Page,
  trackingNumber: string
): Promise<boolean> {
  const input = await page.$('#stApp_trackingNumber, textarea[name="tracking_widget_input"]');
  if (!input) return false;

  const value = await input.evaluate((el) => (el as HTMLTextAreaElement).value || '');
  if (normalizeUpsTrackingNumber(value) === normalizeUpsTrackingNumber(trackingNumber)) return false;

  await input.click({ count: 3 });
  await page.keyboard.press('Backspace');
  await page.keyboard.type(trackingNumber, { delay: 25 });

  return page.evaluate(() => {
    const inputEl = document.querySelector('#stApp_trackingNumber');
    const inputTop = inputEl?.getBoundingClientRect().top ?? 0;
    const button = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((btn) => {
      const text = (btn.textContent || '').trim();
      const rect = btn.getBoundingClientRect();
      return (
        /^Track/i.test(text) &&
        !/Reference|Import|Other|Tracking$/i.test(text) &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.top > inputTop &&
        !btn.disabled
      );
    });

    if (!button) return false;
    button.click();
    return true;
  });
}

async function scrapePage(
  page: import('puppeteer').Page,
  trackingNumber: string
): Promise<TrackingResult> {
  const jsonPayloads: unknown[] = [];
  let sawNoContentStatus = false;

  const debug = process.env.UPS_DEBUG === 'true';

  const responseHandler = async (response: import('puppeteer').HTTPResponse) => {
    const url = response.url();
    const method = response.request().method();
    if (debug && (url.includes('/track') || url.includes('/Track'))) {
      console.log(`[UPS DEBUG] ${method} ${response.status()} ${url}`);
    }
    if (!url.includes('/track/api/Track/GetStatus') && !url.includes('/track/api/Track/GetStatusExt')) return;
    if (method !== 'POST') return;

    if (response.status() === 204) {
      sawNoContentStatus = true;
      return;
    }

    const contentType = response.headers()['content-type'] || '';
    if (!/json/i.test(contentType)) return;

    try {
      const json = await response.json();
      if (debug) console.log(`[UPS DEBUG] JSON payload for ${trackingNumber}:\n`, JSON.stringify(json, null, 2).slice(0, 4000));
      jsonPayloads.push(json);
    } catch {
      // Ignore malformed or unavailable response bodies; rendered text parsing is next.
    }
  };

  page.on('response', responseHandler);

  const parseCapturedPayloads = (): TrackingResult | null => {
    for (const payload of jsonPayloads) {
      const parsed = parseUpsJsonResponse(payload, trackingNumber);
      if (parsed && parsed.events.length > 0) return parsed;
    }
    return null;
  };

  const dismissConsent = async () => {
    await clickVisibleByText(
      page,
      /^(allow all|accept all cookies|accept all|essential cookies only|i agree|got it)$/i
    );
  };

  try {
    const url = `${TRACK_URL}?track=yes&trackNums=${encodeURIComponent(trackingNumber)}&loc=en_US&requester=ST%2Ftrackdetails`;

    // The UPS SPA occasionally returns a 204 (anti-bot) or fails to fire the
    // GetStatus call on the first load. Reload a couple of times before giving up.
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (attempt === 1) {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      } else {
        sawNoContentStatus = false;
        if (debug) console.log(`[UPS DEBUG] Reload attempt ${attempt} for ${trackingNumber}`);
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      }

      // Accept cookie consent up front — on a fresh profile the consent gate can
      // block the GetStatus API from firing at all.
      await dismissConsent();
      await waitForUpsResult(page, jsonPayloads, trackingNumber);
      await dismissConsent();
      await expandUpsDetails(page);

      const parsed = parseCapturedPayloads();
      if (parsed) return parsed;

      // Got JSON but it had no events (genuine "no info yet"), stop retrying.
      if (jsonPayloads.length > 0 && !sawNoContentStatus) break;
    }

    const submitted = await submitTrackingFormIfNeeded(page, trackingNumber);
    if (submitted) await waitForUpsResult(page, jsonPayloads, trackingNumber);
    await expandUpsDetails(page);

    const parsedAfterSubmit = parseCapturedPayloads();
    if (parsedAfterSubmit) return parsedAfterSubmit;

    const text = await page.evaluate(() => document.body.innerText || '');
    if (debug) console.log(`[UPS DEBUG] Rendered text for ${trackingNumber} (first 2000 chars):\n`, text.slice(0, 2000));
    const parsedText = parseUpsRenderedText(text, trackingNumber);

    if (parsedText.events.length === 0) {
      console.warn(
        `[UPS] No events for ${trackingNumber} ` +
          `(jsonPayloads=${jsonPayloads.length}, noContent204=${sawNoContentStatus}). ` +
          `Likely anti-bot block or slow load.`
      );
    }

    if (parsedText.events.length > 0 || !sawNoContentStatus) return parsedText;
    return {
      trackingNumber,
      summary: 'UPS tracking temporarily unavailable',
      events: [],
    };
  } finally {
    page.off('response', responseHandler);
  }
}

async function waitForUpsResult(
  page: import('puppeteer').Page,
  jsonPayloads: unknown[],
  trackingNumber: string,
  timeoutMs = 25000
) {
  const started = Date.now();
  const normalized = normalizeUpsTrackingNumber(trackingNumber);

  while (Date.now() - started < timeoutMs) {
    if (jsonPayloads.some((payload) => parseUpsJsonResponse(payload, trackingNumber)?.events.length)) {
      return;
    }

    const hasResult = await page
      .evaluate((tn) => {
        const text = document.body.innerText || '';
        const hasTrackingContent =
          text.includes('Tracking Details') ||
          text.includes('Shipment Progress') ||
          text.includes('Package Progress') ||
          text.includes('Tracking Results') ||
          /delivered/i.test(text) ||
          /out for delivery/i.test(text) ||
          /in transit/i.test(text);
        return hasTrackingContent && text.toUpperCase().includes(tn);
      }, normalized)
      .catch(() => false);

    if (hasResult) return;
    await delay(500);
  }
}

function findChromeExecutable(): string | undefined {
  const configured = process.env.UPS_CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  const candidates = [
    configured,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean) as string[];

  return candidates.find((candidate) => fs.existsSync(candidate));
}

export async function checkUpsTracking(
  trackingNumbers: string[]
): Promise<TrackingResult[]> {
  if (trackingNumbers.length === 0) return [];

  const chromeExecutable = findChromeExecutable();
  const tempProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'package-tracker-ups-'));
  const browser = await puppeteer.launch({
    executablePath: chromeExecutable,
    headless: process.env.UPS_BROWSER_MODE === 'headful' ? false : true,
    userDataDir: process.env.UPS_BROWSER_USER_DATA_DIR || tempProfileDir,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled',
      '--lang=en-US,en',
      '--window-size=1365,900',
    ],
  });

  const results: TrackingResult[] = [];

  try {
    for (const tn of trackingNumbers) {
      const page = await browser.newPage();
      try {
        await page.setViewport({ width: 1365, height: 900 });
        if (!chromeExecutable) {
          await page.setUserAgent(USER_AGENT);
        }
        await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
        const result = await scrapePage(page, tn);
        results.push(result);
      } catch (err: any) {
        console.error(`UPS scrape error for ${tn}:`, err.message);
        results.push({ trackingNumber: tn, summary: '', events: [] });
      } finally {
        await page.close();
      }
      await delay(3000);
    }
  } finally {
    const pid = browser.process()?.pid;
    await browser.close().catch(() => {});
    if (pid) {
      await new Promise<void>((resolve) => treeKill(pid, 'SIGKILL', () => resolve()));
    }
    if (!process.env.UPS_BROWSER_USER_DATA_DIR) {
      fs.rmSync(tempProfileDir, { recursive: true, force: true });
    }
  }

  return results;
}
