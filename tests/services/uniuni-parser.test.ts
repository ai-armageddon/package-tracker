import { describe, expect, it } from 'vitest';
import { parseUniUniTrackingResponse } from '@/lib/services/parsers/uniuni';
import { readJsonFixture } from '../helpers/fixtures';

const TRACKING_NUMBER = 'UUS69U2480191264311';

describe('parseUniUniTrackingResponse', () => {
  it('selects the requested shipment and sorts its events newest first', () => {
    const payload = readJsonFixture('uniuni/delivered.json');
    const result = parseUniUniTrackingResponse(payload, TRACKING_NUMBER);

    expect(result.trackingNumber).toBe(TRACKING_NUMBER);
    expect(result.summary).toBe('Package delivered. Left at front door.');
    expect(result.events.map((event) => event.status)).toEqual([
      'Delivered',
      'Out for Delivery',
      'In Transit',
    ]);
  });

  it('formats unix-second timestamps as long dates and 12-hour times', () => {
    const payload = readJsonFixture('uniuni/delivered.json');
    const { events } = parseUniUniTrackingResponse(payload, TRACKING_NUMBER);

    expect(events[0]).toEqual({
      status: 'Delivered',
      detail: 'Package delivered. Left at front door.',
      location: 'San Francisco, CA',
      date: 'October 20, 2026',
      time: '2:15:00 PM',
    });
    expect(events[1]).toMatchObject({ date: 'October 20, 2026', time: '7:40:00 AM' });
    expect(events[2]).toMatchObject({
      location: 'Oakland, CA',
      date: 'October 19, 2026',
      time: '10:05:00 PM',
    });
  });

  it('drops path entries without any status text', () => {
    const payload = readJsonFixture('uniuni/delivered.json');
    const { events } = parseUniUniTrackingResponse(payload, TRACKING_NUMBER);
    expect(events).toHaveLength(3);
  });

  it('matches the tracking number case- and dash-insensitively', () => {
    const payload = readJsonFixture('uniuni/delivered.json');
    const result = parseUniUniTrackingResponse(payload, 'uus69u-2480191264399');

    expect(result.events).toHaveLength(1);
    expect(result.events[0].detail).toBe('Other parcel');
  });

  it('returns the API message as the summary when no shipment matched', () => {
    const payload = { ret_msg: 'No tracking information found', data: { valid_tno: [], invalid_tno: ['UUS000'] } };

    expect(parseUniUniTrackingResponse(payload, 'UUS000')).toEqual({
      trackingNumber: 'UUS000',
      summary: 'No tracking information found',
      events: [],
    });
  });

  it('returns an empty result for malformed payloads', () => {
    for (const payload of [null, undefined, 'nope', {}, { data: null }, { data: 'x' }]) {
      expect(parseUniUniTrackingResponse(payload, TRACKING_NUMBER)).toEqual({
        trackingNumber: TRACKING_NUMBER,
        summary: '',
        events: [],
      });
    }
  });
});
