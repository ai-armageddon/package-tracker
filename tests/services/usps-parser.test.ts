import { describe, expect, it } from 'vitest';
import { parseUspsTrackingText } from '@/lib/services/parsers/usps';
import { readFixture } from '../helpers/fixtures';

describe('parseUspsTrackingText', () => {
  it('extracts the latest update and the full timeline from a delivered page', () => {
    const page = readFixture('usps/delivered.txt');
    const result = parseUspsTrackingText(page, '9400111899223456789012');

    expect(result.description).toBe(
      'Your item was delivered in or at the mailbox at 2:15 pm on October 20, 2026 in SAN FRANCISCO, CA 94110.',
    );
    expect(result.events.map((event) => event.status)).toEqual([
      'Delivered',
      'Out for Delivery',
      'Arrived at Post Office',
      'Departed USPS Regional Facility',
      'Arrived at USPS Regional Facility',
      'Accepted at USPS Origin Facility',
    ]);
  });

  it('attaches date, time, and location to each timeline event', () => {
    const page = readFixture('usps/delivered.txt');
    const { events } = parseUspsTrackingText(page, '9400111899223456789012');

    expect(events[0]).toMatchObject({
      status: 'Delivered',
      location: 'SAN FRANCISCO, CA 94110',
      date: 'October 20, 2026',
      time: '2:15 pm',
    });
    expect(events[3]).toMatchObject({
      status: 'Departed USPS Regional Facility',
      location: 'SAN FRANCISCO CA DISTRIBUTION CENTER',
      date: 'October 19, 2026',
      time: '11:47 pm',
    });
    expect(events[5]).toMatchObject({
      location: 'LOS ANGELES, CA 90012',
      date: 'October 18, 2026',
      time: '4:36 pm',
    });
  });

  it('uses the latest update sentence as the detail of the newest event only', () => {
    const page = readFixture('usps/delivered.txt');
    const { events, description } = parseUspsTrackingText(page, '9400111899223456789012');

    expect(events[0].detail).toBe(description);
    expect(events[1].detail).toBe('Out for Delivery — SAN FRANCISCO, CA 94110');
    expect(events[2].detail).toBe('Arrived at Post Office — SAN FRANCISCO, CA 94110');
  });

  it('parses pre-shipment pages where the label was created but USPS is awaiting the item', () => {
    const page = readFixture('usps/awaiting-item.txt');
    const result = parseUspsTrackingText(page, '9405511899223456789013');

    expect(result.description).toMatch(/^A shipping label has been prepared for your item/);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      status: 'Shipping Label Created, USPS Awaiting Item',
      detail: result.description,
      location: 'OAKLAND, CA 94612',
      date: 'October 19, 2026',
      time: '9:12 am',
    });
  });

  it('falls back to a single event built from the summary when no timeline is rendered', () => {
    const page = readFixture('usps/shipping-partner-summary-only.txt');
    const result = parseUspsTrackingText(page, '9261290312345678901234');

    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toEqual({
      status: 'Arrived Shipping Partner Facility',
      detail: result.description,
      location: 'CITY OF INDUSTRY, CA 91748',
      date: 'October 18, 2026',
      time: '11:36 PM',
    });
  });

  it('returns no description and no events for a status-not-available page', () => {
    const page = readFixture('usps/not-found.txt');
    const result = parseUspsTrackingText(page, '9400111899223456789999');

    expect(result).toEqual({ description: '', events: [] });
  });

  it('ignores the tracking number and copy controls inside the latest update block', () => {
    const page = [
      'Latest Update',
      'Tracking Number:',
      '9400111899223456789012',
      'Copy Add to Informed Delivery',
      'Your item departed our USPS facility in SAN FRANCISCO CA DISTRIBUTION CENTER on October 19, 2026 at 11:47 pm.',
      'See All Tracking History',
      'What Do USPS Tracking Statuses Mean?',
    ].join('\n');

    const result = parseUspsTrackingText(page, '9400111899223456789012');
    expect(result.description).toBe(
      'Your item departed our USPS facility in SAN FRANCISCO CA DISTRIBUTION CENTER on October 19, 2026 at 11:47 pm.',
    );
  });
});
