import type { TrackingEvent } from '../tracking-types';

export interface FedExParsedPage {
  description: string;
  events: TrackingEvent[];
  /** True when the page is an anti-bot / access-denied challenge instead of tracking data. */
  blocked?: boolean;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

// The delivery card puts the status before its timestamp, in the opposite
// order to travel history. The scraper may capture the same card twice.
const deliveryCardPattern =
  /^[ \t]*(Delivered(?:\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))?)\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+at\s+(\d{1,2}:\d{2}\s*[ap]m)[ \t]*\r?$/gim;

/**
 * Parses the visible text of a FedEx tracking results page.
 *
 * `bodyText` is the page text captured by the scraper (pre-expansion text plus
 * the expanded travel history, or `textContent` when that is too short). The
 * function is pure so it can be unit tested without a browser.
 */
export function parseFedExTrackingText(bodyText: string): FedExParsedPage {
  // Detect if we're on a challenge/access denied page
  if (/access denied|blocked|permission denied|captcha|verify you are human|unusual traffic/i.test(bodyText)) {
    return { description: '', events: [], blocked: true };
  }

  const notFoundMatch = bodyText.match(/we can.t find that tracking number[^\n.]*(?:\.[^\n.]*)?/i);

  const descriptions = [
    'Your package has been delivered',
    'Your package is scheduled',
    'Your package is out for delivery',
    'Your package is in transit',
    'Your package is still',
    'Your package is at',
    'Delay',
    'Delivery exception',
    'Clearance delay',
    'Shipment information sent to FedEx',
    'Picked up',
    'In FedEx possession',
    'Tendered',
    'International shipment release',
    'Arrived at FedEx location',
    'Arrived at FedEx hub',
    'Departed FedEx location',
    'Departed FedEx hub',
    'Left FedEx origin facility',
    'At destination sort facility',
    'At local FedEx facility',
    'On FedEx vehicle for delivery',
    'Schedule delivery',
    'Delivery option requested',
    'Package available for',
  ];
  let description = '';
  if (notFoundMatch) {
    description = normalizeWhitespace(notFoundMatch[0]);
  }
  for (const prefix of descriptions) {
    if (description) break;
    const descMatch = bodyText.match(
      new RegExp(
        `(${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?\\.)`,
        'i'
      )
    );
    if (descMatch) {
      description = descMatch[0].trim();
      break;
    }
  }

  if (!description) {
    const lines = bodyText.split('\n').map((l: string) => l.trim()).filter(Boolean);
    for (let i = 0; i < Math.min(lines.length, 20); i++) {
      if (
        /delivered|in transit|out for delivery|picked up|exception|clearance delay/i.test(
          lines[i]
        )
      ) {
        description = lines[i].trim();
        break;
      }
    }
  }

  // Drop summaries that are really page chrome. The not-found message is kept
  // even though it mentions "tracking number", so it can become an event below.
  if (
    !notFoundMatch &&
    (description.length > 300 ||
      /travel history|shipment facts|tracking number|shipment overview/i.test(description))
  ) {
    description = '';
  }

  const knownStatuses = new Set([
    'Delivered',
    'Out for delivery',
    'In transit',
    'At local FedEx facility',
    'At destination sort facility',
    'Arrived at FedEx location',
    'Departed FedEx location',
    'Shipment information sent to FedEx',
    'Picked up',
    'In FedEx possession',
    'Tendered',
    'International shipment release',
    'Clearance delay',
    'Delivery exception',
    'On FedEx vehicle for delivery',
    'Delivery option requested',
    'Schedule delivery pending',
    'Left FedEx origin facility',
    'Arrived at FedEx hub',
    'Departed FedEx hub',
    'On the way',
    'We have your package',
    'At FedEx destination facility',
    'Package available for clearance',
    'Delay',
    'Operational delay',
    'Weather delay',
  ]);

  const dateRe =
    /^(?:[A-Z][a-z]{2,8}\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(\d{1,2}),\s+(\d{4})/i;
  const dateRe2 = /^(?:[A-Z][a-z]+,\s*)?(\d{1,2}\/\d{1,2}\/\d{2,4})/;
  const timeRe = /\d{1,2}:\d{2}\s*(?:AM|PM|am|pm)/;
  const locationRe =
    /^[A-Z][A-Z\s.'-]+,\s*[A-Z]{2}(?:\s+[A-Z]{2})?(?:\s+\d{5})?$|^[A-Z][A-Z\s.'-]+\s+[A-Z]{2}$/;
  const noiseRe =
    /^(travel history|shipment facts|local scan time|help|need help\?|track|tracking number|date or time|status|details|view more details|more options|get updates)$/i;

  const deliveryCard = [...bodyText.matchAll(deliveryCardPattern)][0];
  const lines = bodyText.replace(deliveryCardPattern, '')
    .split('\n')
    .map((l: string) => normalizeWhitespace(l))
    .filter(Boolean);

  const events: Array<{
    status: string;
    detail: string;
    location: string;
    date: string;
    time: string;
  }> = [];

  const isLikelyStatus = (line: string) =>
    knownStatuses.has(line) ||
    /shipment information|picked up|arrived|departed|left fedex|on the way|out for delivery|delivery|delay|exception|in transit|tendered|release|available/i.test(
      line
    );

  let currentDate = '';
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const shortDateMatch = line.match(dateRe2);
    const longDateMatch = line.match(dateRe);
    if (shortDateMatch || longDateMatch) {
      currentDate = shortDateMatch ? shortDateMatch[1] : line.replace(timeRe, '').trim();
      const sameLineTime = line.match(timeRe)?.[0]?.toUpperCase();
      if (!sameLineTime) continue;
    }

    if (!currentDate || !timeRe.test(line)) continue;

    const status = lines[lineIdx + 1] || '';
    if (!status || !isLikelyStatus(status) || noiseRe.test(status)) continue;

    const locationCandidate = lines[lineIdx + 2] || '';
    const location = locationRe.test(locationCandidate) ? locationCandidate : '';
    events.push({
      status,
      detail: description || status,
      location,
      date: currentDate,
      time: line.match(timeRe)?.[0]?.toUpperCase() || line,
    });
  }

  if (events.length === 0) {
    let i = 0;
    while (i < lines.length) {
      const dateMatch = lines[i].match(dateRe) || lines[i].match(dateRe2);
      if (!dateMatch) {
        i++;
        continue;
      }

      let date = lines[i].replace(timeRe, '').trim();
      let time = lines[i].match(timeRe)?.[0]?.toUpperCase() || '';
      let status = '';
      let location = '';

      if (i + 1 < lines.length && timeRe.test(lines[i + 1])) {
        time = lines[i + 1].trim();
        i++;
      }

      const nextIdx = i + 1;
      if (nextIdx < lines.length) {
        const candidate = lines[nextIdx];
        if (knownStatuses.has(candidate)) {
          status = candidate;
          i++;
          const locIdx = i + 1;
          if (
            locIdx < lines.length &&
            locationRe.test(lines[locIdx]) &&
            !knownStatuses.has(lines[locIdx]) &&
            !dateRe.test(lines[locIdx]) &&
            !dateRe2.test(lines[locIdx]) &&
            !timeRe.test(lines[locIdx])
          ) {
            location = lines[locIdx];
            i++;
          }
        } else if (
          locationRe.test(candidate) &&
          !knownStatuses.has(candidate) &&
          !dateRe.test(candidate) &&
          !dateRe2.test(candidate)
        ) {
          location = candidate;
          i++;
        }
      }

      if (!status && i >= 1) {
        const prev = lines[i - 1];
        const prevPrev = i >= 2 ? lines[i - 2] : '';

        if (knownStatuses.has(prev)) {
          status = prev;
        } else if (locationRe.test(prev) && knownStatuses.has(prevPrev)) {
          status = prevPrev;
          location = prev;
        }
      }

      if (status || location) {
        const detailLines: string[] = [];
        for (let detailIdx = i + 1; detailIdx < lines.length; detailIdx++) {
          const line = lines[detailIdx];
          if (dateRe.test(line) || dateRe2.test(line) || timeRe.test(line)) break;
          if (knownStatuses.has(line) || noiseRe.test(line)) break;
          if (location && line === location) continue;
          if (locationRe.test(line)) break;
          detailLines.push(line);
        }

        const detail =
          detailLines.length > 0 ? detailLines.join(' ') : description || status || 'Unknown';
        events.push({
          status: status || 'Unknown',
          detail,
          location,
          date: lines[i].match(dateRe2)?.[1] || date,
          time,
        });
      }

      i++;
    }
  }

  if (deliveryCard && !notFoundMatch && !events.some((event) => /^delivered$/i.test(event.status))) {
    description = normalizeWhitespace(deliveryCard[1]);
    events.push({
      status: 'Delivered',
      detail: description,
      location: '',
      date: deliveryCard[2],
      time: normalizeWhitespace(deliveryCard[3]).toUpperCase(),
    });
  }

  // Fallback: extract single event from description
  if (events.length === 0 && description) {
    if (/we can.t find that tracking number/i.test(description)) {
      events.push({
        status: 'Tracking number not found',
        detail: description,
        location: '',
        date: '',
        time: '',
      });
      return { description, events };
    }

    let d = '';
    let t = '';
    let loc = '';

    const fmt1 = description.match(
      /(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+(\d{4})\s+(?:at\s+)?(\d{1,2}:\d{2}\s*(?:AM|PM))/i
    );
    const fmt2 = description.match(
      /(?:as of|on)\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})/i
    );
    const fmt3 = description.match(
      /(\d{1,2}:\d{2}\s*(?:AM|PM))\s+(?:on\s+)?(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+(\d{4})/i
    );

    if (fmt1) {
      d = fmt1[1] + ' ' + fmt1[2] + ', ' + fmt1[3];
      t = fmt1[4].toUpperCase();
    } else if (fmt2) {
      d = fmt2[1] + ' ' + fmt2[2] + ', ' + fmt2[3];
    } else if (fmt3) {
      d = fmt3[2] + ' ' + fmt3[3] + ', ' + fmt3[4];
      t = fmt3[1].toUpperCase();
    } else {
      const dateMatch = description.match(
        /\d{1,2}\/\d{1,2}\/\d{4}/
      );
      if (dateMatch) d = dateMatch[0];
      const timeMatch = description.match(
        /\d{1,2}:\d{2}\s*(?:AM|PM)/i
      );
      if (timeMatch) t = timeMatch[0].toUpperCase();
    }

    const locMatch = description.match(
      /(?:in|at)\s+([A-Z][A-Z\s,]+(?:[A-Z]{2})?(?:\s+\d{5})?)(?:\.|$|\s+on)/i
    );
    if (locMatch) loc = locMatch[1].trim();

    if (d) {
      const statusMatch = description.match(
        /^(Your package|Delivery|Shipment|Delay|Clearance|Operational|Weather|International|In transit|Out for delivery|Picked up|Tendered)/i
      );
      const st = statusMatch ? statusMatch[0] : 'In transit';
      events.push({ status: st, detail: description, location: loc, date: d, time: t });
    }
  }

  const deduped = events.filter(
    (event, index, allEvents) =>
      index ===
      allEvents.findIndex(
        (other) =>
          other.status === event.status &&
          other.location === event.location &&
          other.date === event.date &&
          other.time === event.time
      )
  );

  deduped.sort((a, b) => {
    const aTime = Date.parse(`${a.date} ${a.time}`) || 0;
    const bTime = Date.parse(`${b.date} ${b.time}`) || 0;
    return bTime - aTime;
  });

  return { description, events: deduped };
}
