import { describe, expect, it } from 'vitest';
import { parseYanwenTrackingResponse } from '@/lib/services/parsers/yanwen';
import { readJsonFixture } from '../helpers/fixtures';

const TRACKING_NUMBER = 'YWE00001663075732';

describe('parseYanwenTrackingResponse', () => {
  it('selects the matching shipment and orders events newest first', () => {
    const payload = readJsonFixture('yanwen/delivered.json');
    const result = parseYanwenTrackingResponse(payload, TRACKING_NUMBER);

    expect(result.trackingNumber).toBe(TRACKING_NUMBER);
    expect(result.summary).toBe('Delivered, left in mailbox');
    expect(result.events.map((event) => event.status)).toEqual([
      'Delivered',
      'Departed from Shenzhen sorting center',
      'Shipment information received',
      'Alert',
    ]);
  });

  it('maps terminal and problem categories to fixed statuses but keeps the message as detail', () => {
    const payload = readJsonFixture('yanwen/delivered.json');
    const { events } = parseYanwenTrackingResponse(payload, TRACKING_NUMBER);

    expect(events[0]).toMatchObject({ status: 'Delivered', detail: 'Delivered, left in mailbox' });
    expect(events[3]).toMatchObject({ status: 'Alert', detail: 'Alert' });
  });

  it("renders each event in the event's own UTC offset", () => {
    const payload = readJsonFixture('yanwen/delivered.json');
    const { events } = parseYanwenTrackingResponse(payload, TRACKING_NUMBER);

    // 2026-10-21T20:05Z shown in -07:00
    expect(events[0]).toMatchObject({ date: 'October 21, 2026', time: '1:05:00 PM' });
    // 2026-10-19T01:30Z shown in +08:00
    expect(events[1]).toMatchObject({ date: 'October 19, 2026', time: '9:30:00 AM' });
    expect(events[2]).toMatchObject({ date: 'October 18, 2026', time: '6:00:00 PM' });
    // No offset supplied: falls back to the process time zone (UTC under test)
    expect(events[3]).toMatchObject({ date: 'October 18, 2026', time: '2:00:00 AM' });
  });

  it('joins city, state, and country into the location and tolerates a missing location', () => {
    const payload = readJsonFixture('yanwen/delivered.json');
    const { events } = parseYanwenTrackingResponse(payload, TRACKING_NUMBER);

    expect(events[0].location).toBe('San Francisco, CA, US');
    expect(events[1].location).toBe('Shenzhen, Guangdong, CN');
    expect(events[2].location).toBe('');
  });

  it('only returns events for the requested number in a batched response', () => {
    const payload = readJsonFixture('yanwen/delivered.json');

    const other = parseYanwenTrackingResponse(payload, 'ywe-00001663075733');
    expect(other.events).toHaveLength(1);
    expect(other.events[0].detail).toBe('Other parcel');

    const missing = parseYanwenTrackingResponse(payload, 'YWE00000000000000');
    expect(missing).toEqual({ trackingNumber: 'YWE00000000000000', summary: '', events: [] });
  });

  it('returns an empty result for non-array payloads', () => {
    for (const payload of [null, {}, 'error', 42]) {
      expect(parseYanwenTrackingResponse(payload, TRACKING_NUMBER)).toEqual({
        trackingNumber: TRACKING_NUMBER,
        summary: '',
        events: [],
      });
    }
  });
});
