import { describe, expect, it } from 'vitest';
import {
  normalizeUpsTrackingNumber,
  parseUpsJsonResponse,
  parseUpsRenderedText,
} from '@/lib/services/parsers/ups';
import { readFixture, readJsonFixture } from '../helpers/fixtures';

describe('normalizeUpsTrackingNumber', () => {
  it('removes whitespace and upper-cases but keeps other characters', () => {
    expect(normalizeUpsTrackingNumber(' 1z 999 aa1 0123456784 ')).toBe('1Z999AA10123456784');
    expect(normalizeUpsTrackingNumber('1Z-999')).toBe('1Z-999');
  });
});

describe('parseUpsJsonResponse', () => {
  it('maps a delivered GetStatus payload to newest-first events', () => {
    const payload = readJsonFixture('ups/get-status-delivered.json');
    const result = parseUpsJsonResponse(payload, '1Z999AA10123456784');

    expect(result).not.toBeNull();
    expect(result!.summary).toBe('Delivered');
    expect(result!.events.map((event) => [event.status, event.date, event.time])).toEqual([
      ['Delivered', '10/20/2026', '2:15 PM'],
      ['Out For Delivery Today', '10/20/2026', '8:41 AM'],
      ['Out for Delivery', '10/20/2026', ''],
      ['Arrived at Facility', '10/19/2026', '11:02 PM'],
      ['Departed from Facility', '10/19/2026', '3:45 PM'],
      ['In Transit', '10/19/2026', ''],
      ['Label Created', '10/18/2026', ''],
    ]);
  });

  it('weaves dated milestones into the timeline and dedupes the one matching the current scan', () => {
    const payload = readJsonFixture('ups/get-status-delivered.json');
    const { events } = parseUpsJsonResponse(payload, '1Z999AA10123456784')!;

    // The current "Delivered" milestone carries the same moment and location as
    // the delivered scan, so it collapses into one event.
    expect(events.filter((event) => event.status === 'Delivered')).toHaveLength(1);
    // Completed milestones only know their date, so they sort after that day's scans.
    expect(events.filter((event) => event.time === '').map((event) => event.status)).toEqual([
      'Out for Delivery',
      'In Transit',
      'Label Created',
    ]);
  });

  it('normalizes UPS time strings and keeps activity descriptions as details', () => {
    const payload = readJsonFixture('ups/get-status-delivered.json');
    const { events } = parseUpsJsonResponse(payload, '1Z999AA10123456784')!;

    expect(events[0]).toEqual({
      status: 'Delivered',
      detail: 'Delivered',
      location: 'SAN FRANCISCO, CA, US',
      date: '10/20/2026',
      time: '2:15 PM',
    });
    expect(events[3].detail).toBe('Package arrived at a UPS facility');
    expect(events[4].location).toBe('LOS ANGELES, CA, US');
  });

  it('merges the current milestone into the matching scan and adds the estimated delivery', () => {
    const payload = readJsonFixture('ups/get-status-in-transit.json');
    const result = parseUpsJsonResponse(payload, '1Z999AA10123456785')!;

    expect(result.summary).toBe('In Transit');
    expect(result.events.map((event) => event.status)).toEqual([
      'In Transit',
      'Departed from Facility',
      'Shipper created a label, UPS has not received the package yet.',
      'Label Created',
    ]);
    // The current milestone replaces the scan that happened at the same moment
    // and inherits that scan's description plus the estimated delivery window.
    expect(result.events[0]).toEqual({
      status: 'In Transit',
      detail: 'Arrived at Facility — Estimated delivery Thursday, October 22 by 7:00 P.M.',
      location: 'OAKLAND, CA, US',
      date: '10/19/2026',
      time: '11:02 PM',
    });
    expect(result.events[1]).toMatchObject({
      status: 'Departed from Facility',
      location: 'LOS ANGELES, CA, US',
      time: '3:45 PM',
    });
    expect(result.events[2]).toMatchObject({ date: '10/18/2026', time: '6:30 PM', location: 'United States' });
    expect(result.events[3]).toMatchObject({ date: '10/18/2026', time: '', location: '' });
  });

  it('drops future milestones that have no date, time, or location yet', () => {
    const payload = readJsonFixture('ups/get-status-in-transit.json');
    const { events } = parseUpsJsonResponse(payload, '1Z999AA10123456785')!;

    expect(events.map((event) => event.status)).not.toContain('Out for Delivery');
    expect(events.map((event) => event.status)).not.toContain('Delivered');
  });

  it('reports a temporary outage instead of events when UPS returns an error text', () => {
    const payload = readJsonFixture('ups/get-status-unavailable.json');

    expect(parseUpsJsonResponse(payload, '1Z999AA10123456786')).toEqual({
      trackingNumber: '1Z999AA10123456786',
      summary: 'UPS tracking temporarily unavailable',
      events: [],
    });
  });

  it('returns null when the payload has no tracking detail', () => {
    expect(parseUpsJsonResponse({ statusCode: '200', trackDetails: [] }, '1Z999AA10123456784')).toBeNull();
    expect(parseUpsJsonResponse(null, '1Z999AA10123456784')).toBeNull();
    expect(parseUpsJsonResponse('not json', '1Z999AA10123456784')).toBeNull();
  });

  it('finds tracking details nested under unknown wrapper keys', () => {
    const payload = {
      response: {
        shipments: [
          {
            trackingNumber: '1Z 999 AA1 0123 4567 84',
            packageStatusDescription: 'Out For Delivery',
          },
        ],
      },
    };

    const result = parseUpsJsonResponse(payload, '1Z999AA10123456784')!;
    expect(result.summary).toBe('Out For Delivery');
    expect(result.events).toEqual([
      { status: 'Out For Delivery', detail: 'Out For Delivery', location: '', date: '', time: '' },
    ]);
  });
});

describe('parseUpsRenderedText', () => {
  it('builds events from the rendered progress table and the last-location banner', () => {
    const text = readFixture('ups/rendered-in-transit.txt');
    const result = parseUpsRenderedText(text, '1Z999AA10123456785');

    expect(result.summary).toBe('In Transit');
    expect(result.events).toHaveLength(4);
    expect(result.events[0]).toEqual({
      status: 'In Transit',
      detail: 'In Transit — Estimated delivery Thursday, October 22',
      location: 'OAKLAND, CA, US',
      date: '10/19/2026',
      time: '11:02 PM',
    });
    expect(result.events.slice(1)).toEqual([
      {
        status: 'Arrived at Facility',
        detail: 'Arrived at Facility',
        location: 'OAKLAND, CA, US',
        date: '10/19/2026',
        time: '11:02 PM',
      },
      {
        status: 'Departed from Facility',
        detail: 'Departed from Facility',
        location: 'LOS ANGELES, CA, US',
        date: '10/19/2026',
        time: '3:45 PM',
      },
      {
        status: 'Label Created',
        detail: 'Label Created',
        location: 'LOS ANGELES, CA, US',
        date: '10/18/2026',
        time: '6:30 PM',
      },
    ]);
  });

  it('turns a not-found page into a single explanatory event', () => {
    const text = readFixture('ups/rendered-not-found.txt');
    const result = parseUpsRenderedText(text, '1Z999AA10123456787');

    expect(result.events).toHaveLength(1);
    expect(result.events[0].status).toBe('Tracking number not found');
    expect(result.events[0].detail).toMatch(/could not locate the shipment details/i);
    expect(result.summary).toBe(result.events[0].detail);
  });

  it('reports a temporary outage for the UPS tracking error page', () => {
    const text = readFixture('ups/rendered-unavailable.txt');

    expect(parseUpsRenderedText(text, '1Z999AA10123456788')).toEqual({
      trackingNumber: '1Z999AA10123456788',
      summary: 'UPS tracking temporarily unavailable',
      events: [],
    });
  });

  it('returns Unknown with no events when the page has no recognizable content', () => {
    const result = parseUpsRenderedText('Tracking\nSign up\nLog in', '1Z999AA10123456789');
    expect(result).toEqual({ trackingNumber: '1Z999AA10123456789', summary: 'Unknown', events: [] });
  });
});
