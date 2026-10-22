import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import treeKill from 'tree-kill';
import * as fs from 'fs';
import * as path from 'path';
import { parseFedExTrackingText } from './parsers/fedex';
import type { TrackingResult } from './tracking-types';

puppeteer.use(StealthPlugin());

const TRACK_URL = 'https://www.fedex.com/fedextrack';
const DEBUG_DIR = '/tmp/fedex-debug';
const TRACKING_INPUT_SELECTOR =
  'input[id^="tracking_number_"], textarea[id^="tracking_number_"], input[name="trackingNumber"], textarea[name="trackingNumber"]';
const FEDEX_USER_AGENT =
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
      const isVisible = (el: Element) => {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden'
        );
      };

      const element = Array.from(
        document.querySelectorAll<HTMLElement>('button, a')
      ).find((el) => matcher.test((el.textContent || '').trim()) && isVisible(el));

      if (!element) return false;
      element.click();
      return true;
    },
    pattern.source,
    pattern.flags
  );
}

async function waitForVisibleTrackingInput(page: import('puppeteer').Page) {
  await page.waitForFunction(
    (selector) => {
      const isVisible = (el: Element) => {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          !(el as HTMLInputElement).disabled
        );
      };

      return Array.from(document.querySelectorAll(selector)).some(isVisible);
    },
    { timeout: 15000 },
    TRACKING_INPUT_SELECTOR
  );

  const inputs = await page.$$(TRACKING_INPUT_SELECTOR);
  for (const input of inputs) {
    const box = await input.boundingBox();
    const isUsable = await input.evaluate((el) => {
      const type = (el.getAttribute('type') || '').toLowerCase();
      return type !== 'hidden' && !(el as HTMLInputElement).disabled;
    });
    if (box && isUsable) return input;
  }

  throw new Error('FedEx tracking input was not visible');
}

async function submitTrackingForm(page: import('puppeteer').Page): Promise<boolean> {
  return page.evaluate(() => {
    const isVisible = (el: Element) => {
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden'
      );
    };

    const button = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[type="submit"], button')
    ).find((btn) => {
      const text = (btn.textContent || '').trim();
      return /^track$/i.test(text) && isVisible(btn) && !btn.disabled;
    });

    if (!button) return false;
    button.click();
    return true;
  });
}

function shouldRetryHeadful(result: TrackingResult): boolean {
  if (result.events.length === 0) return true;
  return result.events.some((event) => event.status === 'Tracking number not found');
}

async function scrapePage(
  page: import('puppeteer').Page,
  trackingNumber: string
): Promise<TrackingResult> {
  const url = `${TRACK_URL}/`;
  console.log(`[FedEx] Navigating to: ${url}`);
  let sawTrackingApiHtmlResponse = false;
  const responseHandler = (response: import('puppeteer').HTTPResponse) => {
    if (!response.url().includes('api.fedex.com/track/v2/shipments')) return;
    const contentType = response.headers()['content-type'] || '';
    if (/text\/html/i.test(contentType)) {
      sawTrackingApiHtmlResponse = true;
    }
  };
  page.on('response', responseHandler);

  try {
    await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });

    await delay(4000);
    await clickVisibleByText(page, /^(accept all cookies|reject optional cookies)$/i);

    const openedForm = await clickVisibleByText(page, /^track another shipment$/i);
    if (openedForm) await delay(1500);

    const trackingInput = await waitForVisibleTrackingInput(page);
    await trackingInput.click({ count: 3 });
    await page.keyboard.press('Backspace');
    await page.keyboard.type(trackingNumber, { delay: 25 });

    try {
      await page.waitForFunction(
        () =>
          Array.from(document.querySelectorAll<HTMLButtonElement>('button[type="submit"], button')).some(
            (btn) => {
              const rect = btn.getBoundingClientRect();
              return (
                /^track$/i.test((btn.textContent || '').trim()) &&
                rect.width > 0 &&
                rect.height > 0 &&
                !btn.disabled
              );
            }
          ),
        { timeout: 10000 }
      );
    } catch {
      console.warn('[FedEx] Track button did not become enabled before submit');
    }

    const submitted = await submitTrackingForm(page);
    if (!submitted) {
      await page.keyboard.press('Enter');
    }

    await Promise.race([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null),
      page
        .waitForFunction(
          (tn) => {
            const text = document.body.innerText || '';
            return (
              text.includes(tn) ||
              /travel history|shipment facts|we can.t find|delivery details|status details|delivered|in transit|out for delivery|delivery exception/i.test(
                text
              )
            );
          },
          { timeout: 30000 },
          trackingNumber
        )
        .catch(() => null),
    ]);

    await delay(3000);
    const preExpandText = await page.evaluate(() => document.body.innerText || '');
    const expandedDetails = await clickVisibleByText(page, /^view more details$/i);
    if (expandedDetails) await delay(2000);

    const bodyText = await page.evaluate(() => document.body.innerText);
    const textContent = await page.evaluate(() => document.body.textContent || '');
    const combinedText = [preExpandText, bodyText].filter(Boolean).join('\n');
    const finalText = combinedText.trim().length > 100 ? combinedText : textContent;

    console.log(`[FedEx] Text length: innerText=${bodyText.length}, textContent=${textContent.length}`);
    console.log(`[FedEx] Text preview (first 800 chars):\n${finalText.substring(0, 800)}`);

    // Save debug snapshot
    try {
      if (!fs.existsSync(DEBUG_DIR)) fs.mkdirSync(DEBUG_DIR, { recursive: true });
      const snapshot = {
        url: page.url(),
        timestamp: new Date().toISOString(),
        innerTextLength: bodyText.length,
        textContentLength: textContent.length,
        text: finalText,
      };
      const baseName = `${trackingNumber}-${Date.now()}`;
      const jsonFile = path.join(DEBUG_DIR, `${baseName}.json`);
      const screenshotFile = path.join(DEBUG_DIR, `${baseName}.png`);
      const htmlFile = path.join(DEBUG_DIR, `${baseName}.html`);

      fs.writeFileSync(jsonFile, JSON.stringify(snapshot, null, 2));
      await page.screenshot({ path: screenshotFile, fullPage: true });
      const html = await page.content();
      fs.writeFileSync(htmlFile, html);

      console.log(`[FedEx] Debug files saved:`);
      console.log(`[FedEx]   Screenshot: ${screenshotFile}`);
      console.log(`[FedEx]   JSON:      ${jsonFile}`);
      console.log(`[FedEx]   HTML:      ${htmlFile}`);
    } catch (e) {
      console.warn('[FedEx] Could not save debug snapshot:', e);
    }

    const data = parseFedExTrackingText(finalText);

    const result = {
      trackingNumber,
      summary: data.description || data.events[0]?.detail || data.events[0]?.status || 'Unknown',
      events: data.events,
    };
    const renderedRealTrackingPage =
      finalText.includes(trackingNumber) &&
      /tracking id|travel history|shipment facts|delivery details/i.test(finalText);

    if (sawTrackingApiHtmlResponse && !renderedRealTrackingPage && shouldRetryHeadful(result)) {
      console.warn('[FedEx] Tracking API returned HTML; likely anti-bot response.');
      return { trackingNumber, summary: 'FedEx anti-bot response', events: [] };
    }

    return result;
  } finally {
    page.off('response', responseHandler);
  }
}

async function launchFedExBrowser(headless: boolean) {
  return puppeteer.launch({
    headless,
    executablePath: '/usr/bin/google-chrome',
    defaultViewport: headless ? undefined : null,
    args: [
      ...(headless ? ['--no-sandbox', '--disable-setuid-sandbox'] : []),
      '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled',
      '--disable-features=IsolateOrigins,site-per-process',
      '--lang=en-US,en',
      '--window-size=1365,900',
    ],
  });
}

async function scrapeNumbers(
  trackingNumbers: string[],
  headless: boolean
): Promise<TrackingResult[]> {
  const browser = await launchFedExBrowser(headless);

  const results: TrackingResult[] = [];

  try {
    for (const tn of trackingNumbers) {
      const page = await browser.newPage();
      try {
        await page.setViewport({ width: 1365, height: 900 });
        await page.setUserAgent(FEDEX_USER_AGENT);
        await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
        const result = await scrapePage(page, tn);
        results.push(result);
      } catch (err: any) {
        console.error(`FedEx scrape error for ${tn}:`, err.message);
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
  }

  return results;
}

export async function checkFedExTracking(
  trackingNumbers: string[]
): Promise<TrackingResult[]> {
  if (trackingNumbers.length === 0) return [];

  const browserMode = process.env.FEDEX_BROWSER_MODE?.toLowerCase();
  const preferHeadful =
    browserMode === 'headful' || process.env.FEDEX_HEADLESS === 'false';
  const headfulFallback = process.env.FEDEX_HEADFUL_FALLBACK === 'true';
  const results = await scrapeNumbers(trackingNumbers, !preferHeadful);
  const retryNumbers = headfulFallback && !preferHeadful
    ? results.filter(shouldRetryHeadful).map((result) => result.trackingNumber)
    : [];

  if (retryNumbers.length === 0) return results;

  try {
    console.warn(`[FedEx] Retrying ${retryNumbers.length} package(s) in visible browser mode.`);
    const retryResults = await scrapeNumbers(retryNumbers, false);
    for (const retryResult of retryResults) {
      const index = results.findIndex(
        (result) => result.trackingNumber === retryResult.trackingNumber
      );
      if (index >= 0) results[index] = retryResult;
    }
  } catch (err: any) {
    console.error('[FedEx] Visible browser retry failed:', err.message);
  }

  return results;
}
