import { describe, expect, it } from 'vitest';
import { parseSpeedXTrackingPage } from '@/lib/services/parsers/speedx';

const number = 'SPXGEG000000000001';
const shipment = {
  trackingNumber: number,
  events: [
    { eventDescription: 'Out for Delivery', ts: '2026-11-29T19:19:48.000Z', timeZone: 'America/Los_Angeles', location: 'Spokane, WA' },
    { eventDescription: 'Delivered', ts: '2026-11-30T03:05:00.000Z', timeZone: 'America/Los_Angeles', city: 'Spokane', state: 'WA', remark: 'Front porch' },
    null,
  ],
};

const page = [
  '1:I["chunk.js"]',
  '12:' + JSON.stringify(['$', 'section', null, { children: ['$', '$L15', null, { data: shipment }] }]),
].join('\n');

describe('parseSpeedXTrackingPage', () => {
  it('returns the matching scans newest first, preserving event-local dates and delivery notes', () => {
    const result = parseSpeedXTrackingPage(page, number);
    expect(result.summary).toBe('Delivered. Front porch');
    expect(result.events).toHaveLength(2);
    expect(result.events[0]).toEqual({
      status: 'Delivered', detail: 'Delivered. Front porch', location: 'Spokane, WA',
      date: 'November 29, 2026', time: '7:05:00 PM PST',
    });
    expect(result.events[1].status).toBe('Out for Delivery');
  });

  it('keeps a dated scan in UTC when the carrier supplies an unknown time zone', () => {
    const data = {
      trackingNumber: number,
      events: [{ description: 'In transit', ts: '2026-11-30T03:05:00Z', timeZone: 'Unknown' }],
    };
    const result = parseSpeedXTrackingPage('1:' + JSON.stringify({ data }), number);
    expect(result.events[0]).toMatchObject({ date: 'November 30, 2026', time: '3:05:00 AM UTC' });
  });

  it('ignores unrelated shipments, missing results, and malformed records', () => {
    for (const input of [page, '0:{"notFound":true}', '0:{"trackingNumber":"SPX","events":']) {
      expect(parseSpeedXTrackingPage(input, 'SPXOTHER123456')).toEqual({
        trackingNumber: 'SPXOTHER123456', summary: '', events: [],
      });
    }
  });
});
