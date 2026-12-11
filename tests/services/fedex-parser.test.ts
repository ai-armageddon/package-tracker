import { describe, expect, it } from 'vitest';
import { parseFedExTrackingText } from '@/lib/services/parsers/fedex';
import { readFixture } from '../helpers/fixtures';

describe('parseFedExTrackingText', () => {
  it('reads the travel history of a delivered shipment newest first', () => {
    const result = parseFedExTrackingText(readFixture('fedex/delivered.txt'));

    expect(result.blocked).toBeUndefined();
    expect(result.description).toBe('Your package has been delivered.');
    expect(result.events.map((event) => [event.status, event.date, event.time, event.location])).toEqual([
      ['Delivered', '10/20/2026', '2:15 PM', 'SAN FRANCISCO, CA'],
      ['On FedEx vehicle for delivery', '10/20/2026', '8:02 AM', 'SAN FRANCISCO, CA'],
      ['At local FedEx facility', '10/20/2026', '5:31 AM', 'SAN FRANCISCO, CA'],
      ['Departed FedEx location', '10/19/2026', '11:48 PM', 'OAKLAND, CA'],
      ['Arrived at FedEx location', '10/19/2026', '7:16 PM', 'OAKLAND, CA'],
      ['Picked up', '10/18/2026', '4:05 PM', 'LOS ANGELES, CA'],
    ]);
  });

  it('uses the page summary as the detail for every travel history event', () => {
    const result = parseFedExTrackingText(readFixture('fedex/delivered.txt'));
    expect(new Set(result.events.map((event) => event.detail))).toEqual(
      new Set(['Your package has been delivered.']),
    );
  });

  it('reports an unknown tracking number as a single not-found event', () => {
    const result = parseFedExTrackingText(readFixture('fedex/not-found.txt'));

    expect(result.description).toBe(
      "We can't find that tracking number. Please check the number or contact the sender",
    );
    expect(result.events).toEqual([
      {
        status: 'Tracking number not found',
        detail: result.description,
        location: '',
        date: '',
        time: '',
      },
    ]);
  });

  it('still drops page chrome that merely mentions a tracking number', () => {
    const result = parseFedExTrackingText('Enter your tracking number\nTRACKING ID\n123456789012');
    expect(result.description).toBe('');
    expect(result.events).toEqual([]);
  });

  it('flags anti-bot and access denied pages instead of parsing them', () => {
    expect(parseFedExTrackingText(readFixture('fedex/blocked.txt'))).toEqual({
      description: '',
      events: [],
      blocked: true,
    });
  });

  it('builds one event from the summary sentence when there is no travel history', () => {
    const result = parseFedExTrackingText(readFixture('fedex/picked-up-summary-only.txt'));

    expect(result.description).toBe('Picked up on October 19, 2026 at 3:12 PM in LOS ANGELES, CA.');
    expect(result.events).toEqual([
      {
        status: 'Picked up',
        detail: result.description,
        location: 'LOS ANGELES, CA',
        date: 'October 19, 2026',
        time: '3:12 PM',
      },
    ]);
  });

  it('returns nothing useful for an empty page', () => {
    expect(parseFedExTrackingText('')).toEqual({ description: '', events: [] });
  });

  it('reads the dated delivery card when no travel history is visible', () => {
    const card = readFixture('fedex/delivered-summary-only.txt');
    const result = parseFedExTrackingText(card + '\n' + card);
    expect(result.events).toEqual([{
      status: 'Delivered', detail: 'Delivered Thursday', date: '12/10/2026',
      time: '12:38 PM', location: '',
    }]);
  });

  it('keeps the delivery card ahead of older scans and prefers a detailed delivery scan', () => {
    const card = readFixture('fedex/delivered-summary-only.txt').replace('Signed for by: J.SMITH\n', '');
    const history = '\nTravel history\n12/10/2026\n8:02 AM\nOut for delivery\nREDMOND, WA';
    expect(parseFedExTrackingText(card + history).events.map(event => event.status))
      .toEqual(['Delivered', 'Out for delivery']);
    const expanded = card + history + '\n12:38 PM\nDelivered\nREDMOND, WA';
    const events = parseFedExTrackingText(expanded).events;
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ status: 'Delivered', location: 'REDMOND, WA', time: '12:38 PM' });
  });
});
