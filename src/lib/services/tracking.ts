import { prisma } from '@/lib/db/prisma';
import { parseEventDate } from '@/lib/services/event-dates';
import { isCarrier, type Carrier } from '@/lib/services/carriers';
import { checkFedExTracking } from '@/lib/services/fedex';
import { checkUpsTracking } from '@/lib/services/ups';
import { checkUniUniTracking } from '@/lib/services/uniuni';
import { checkSpeedXTracking } from '@/lib/services/speedx';
import { checkYanwenTracking } from '@/lib/services/yanwen';
import type { TrackingResult } from '@/lib/services/tracking-types';
import { checkTracking } from '@/lib/services/usps';

type TrackingItemRef = {
  id: string;
  trackingNumber: string;
  carrier: string;
};

export function getTrackingScraper(carrier: Carrier) {
  if (carrier === 'FedEx') return checkFedExTracking;
  if (carrier === 'UPS') return checkUpsTracking;
  if (carrier === 'UniUni') return checkUniUniTracking;
  if (carrier === 'Yanwen') return checkYanwenTracking;
  if (carrier === 'SpeedX') return checkSpeedXTracking;
  return checkTracking;
}

export async function checkAndSaveTrackingItem(
  item: TrackingItemRef,
  prefetched?: TrackingResult,
): Promise<TrackingResult | null> {
  const carrier = isCarrier(item.carrier) ? item.carrier : 'USPS';
  const scraper = getTrackingScraper(carrier);
  const result = prefetched ?? (await scraper([item.trackingNumber]))[0] ?? null;

  if (!result || result.events.length === 0) return result;

  const latest = result.events[0];

  await prisma.trackingItem.update({
    where: { id: item.id },
    data: {
      lastStatus: latest.status,
      lastDetail: latest.detail,
      lastLocation: latest.location || null,
      lastStatusDate: parseEventDate(latest.date),
    },
  });

  for (const event of result.events) {
    const exists = await prisma.statusHistory.findFirst({
      where: {
        trackingItemId: item.id,
        eventDate: event.date,
        eventTime: event.time,
        status: event.status,
      },
    });

    if (!exists) {
      await prisma.statusHistory.create({
        data: {
          trackingItemId: item.id,
          status: event.status,
          detail: event.detail,
          location: event.location || null,
          eventDate: event.date,
          eventTime: event.time,
        },
      });
    }
  }

  return result;
}
