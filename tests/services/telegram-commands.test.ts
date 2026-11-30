import { describe, expect, it } from 'vitest';
import {
  KNOWN_COMMANDS,
  carrierBadge,
  escapeHtml,
  findClosestPackage,
  formatBatchNotificationMessage,
  formatLatestEventSummary,
  formatStatusBar,
  formatStatusUpdateMessage,
  getCommandArgs,
  hasUspsTrackingData,
  levenshtein,
  parseAddCommand,
  parseCommandName,
  splitPackageRefs,
  suggestCommand,
  trackingLink,
} from '@/lib/services/telegram-commands';

describe('escapeHtml', () => {
  it('escapes the characters Telegram HTML mode cares about', () => {
    expect(escapeHtml('<b>&</b>')).toBe('&lt;b&gt;&amp;&lt;/b&gt;');
    expect(escapeHtml('plain "quoted" text')).toBe('plain "quoted" text');
  });
});

describe('trackingLink', () => {
  it('links the escaped tracking number to the carrier page', () => {
    expect(trackingLink('1Z999AA10123456784', 'UPS')).toBe(
      '<a href="https://www.ups.com/track?track=yes&trackNums=1Z999AA10123456784&loc=en_US&requester=ST%2Ftrackdetails">1Z999AA10123456784</a>',
    );
    expect(trackingLink('a<b')).toContain('>a&lt;b</a>');
  });

  it('defaults to USPS for missing or unknown carriers', () => {
    expect(trackingLink('9400111899223456789012')).toContain('tools.usps.com/tracking/9400111899223456789012');
    expect(trackingLink('123', 'DHL')).toContain('tools.usps.com/tracking/123');
  });
});

describe('carrierBadge', () => {
  it('uses one color per carrier and blue for anything else', () => {
    expect(['USPS', 'FedEx', 'UPS', 'UniUni', 'Yanwen', 'SpeedX'].map(carrierBadge)).toEqual([
      '🔵',
      '🟣',
      '🟤',
      '🟠',
      '🟢',
      '⚡',
    ]);
    expect(carrierBadge('DHL')).toBe('🔵');
  });
});

describe('levenshtein', () => {
  it('counts single character edits', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('', 'abc')).toBe(3);
    expect(levenshtein('same', 'same')).toBe(0);
    expect(levenshtein('lsit', 'list')).toBe(2);
  });
});

describe('suggestCommand', () => {
  it.each([
    ['lsit', '/list'],
    ['lis', '/list'],
    ['LIST', '/list'],
    ['statsu', '/status'],
    ['remov', '/remove'],
    ['ad', '/add'],
    ['hlep', '/help'],
  ])('suggests %s -> %s', (input, expected) => {
    expect(suggestCommand(input)).toBe(expected);
  });

  it('returns null when nothing is within two edits', () => {
    expect(suggestCommand('xyz')).toBeNull();
    expect(suggestCommand('')).toBeNull();
    expect(suggestCommand('zzzzz')).toBeNull();
  });

  it('only suggests commands the bot actually handles', () => {
    expect(KNOWN_COMMANDS).toContain('packages');
    expect(suggestCommand('packag')).toBe('/packages');
  });
});

describe('parseCommandName / getCommandArgs', () => {
  it('normalizes the command token', () => {
    expect(parseCommandName('/lsit')).toBe('lsit');
    expect(parseCommandName('/List@PackageBot 1')).toBe('list');
    expect(parseCommandName('//add 123')).toBe('add');
  });

  it('returns the trimmed text after the command', () => {
    expect(getCommandArgs('/add 123 Birthday gift', 'add')).toBe('123 Birthday gift');
    expect(getCommandArgs('/add', 'add')).toBe('');
    expect(getCommandArgs('/status   2  ', 'status')).toBe('2');
  });
});

describe('parseAddCommand', () => {
  it('accepts an explicit carrier followed by the number and a free-text title', () => {
    expect(parseAddCommand('fedex 123456789012 Birthday gift for mom')).toEqual({
      kind: 'ok',
      carrier: 'FedEx',
      trackingNumber: '123456789012',
      title: 'Birthday gift for mom',
    });
  });

  it('upper-cases the tracking number and understands carrier shorthands', () => {
    expect(parseAddCommand('uus uus69u2480191264311')).toEqual({
      kind: 'ok',
      carrier: 'UniUni',
      trackingNumber: 'UUS69U2480191264311',
      title: undefined,
    });
    expect(parseAddCommand('yw ywe00001663075732')).toMatchObject({ carrier: 'Yanwen' });
  });

  it('detects the carrier from the number when none is given', () => {
    expect(parseAddCommand('1Z999AA10123456784')).toEqual({
      kind: 'ok',
      carrier: 'UPS',
      trackingNumber: '1Z999AA10123456784',
      title: undefined,
    });
    expect(parseAddCommand('9400111899223456789012 Gift')).toMatchObject({
      carrier: 'USPS',
      title: 'Gift',
    });
  });

  it('keeps the whole multi-word title when the carrier is auto-detected', () => {
    expect(parseAddCommand('9400111899223456789012 Birthday gift for mom')).toEqual({
      kind: 'ok',
      carrier: 'USPS',
      trackingNumber: '9400111899223456789012',
      title: 'Birthday gift for mom',
    });
  });

  it('returns a null carrier for unrecognized formats so the bot can ask', () => {
    expect(parseAddCommand('nope-number')).toEqual({
      kind: 'ok',
      carrier: null,
      trackingNumber: 'NOPE-NUMBER',
      title: undefined,
    });
  });

  it('asks for the number when only a carrier was given', () => {
    expect(parseAddCommand('ups')).toEqual({ kind: 'missing_tracking_number', carrier: 'UPS' });
  });

  it('rejects arguments that do not fit the grammar', () => {
    expect(parseAddCommand('fedex 123456789012 Gift\nfor mom')).toEqual({ kind: 'usage' });
  });
});

describe('splitPackageRefs', () => {
  it('accepts comma and space separated lists', () => {
    expect(splitPackageRefs('1,3')).toEqual(['1', '3']);
    expect(splitPackageRefs('2 3')).toEqual(['2', '3']);
    expect(splitPackageRefs(' 1, 2 ,3 ')).toEqual(['1', '2', '3']);
    expect(splitPackageRefs('')).toEqual([]);
  });
});

describe('formatStatusBar', () => {
  const base = {
    trackingNumber: '1Z999AA10123456784',
    carrier: 'UPS',
    title: null,
    lastStatus: null,
    lastStatusDate: null,
    lastLocation: null,
    active: true,
  };

  it('shows the number as the label when there is no title', () => {
    expect(formatStatusBar(base, 0)).toBe(
      '1. 🟤 <b>1Z999AA10123456784</b>\n   \n   No status yet',
    );
  });

  it('shows the title, a link, the pause marker, status, and location', () => {
    const line = formatStatusBar(
      {
        ...base,
        title: 'Shoes <new>',
        lastStatus: 'In Transit',
        lastLocation: 'OAKLAND, CA, US',
        active: false,
      },
      4,
    );

    expect(line).toContain('5. 🟤 <b>Shoes &lt;new&gt;</b> ⏸️');
    expect(line).toContain('<a href="https://www.ups.com/track');
    expect(line).toContain('In Transit — OAKLAND, CA, US');
  });
});

describe('hasUspsTrackingData', () => {
  it('treats events or a meaningful summary as data', () => {
    expect(hasUspsTrackingData(undefined)).toBe(false);
    expect(hasUspsTrackingData({ trackingNumber: 'x', summary: '', events: [] })).toBe(false);
    expect(hasUspsTrackingData({ trackingNumber: 'x', summary: 'Unknown', events: [] })).toBe(false);
    expect(hasUspsTrackingData({ trackingNumber: 'x', summary: ' status not available ', events: [] })).toBe(false);
    expect(hasUspsTrackingData({ trackingNumber: 'x', summary: 'Your item is in transit.', events: [] })).toBe(true);
    expect(
      hasUspsTrackingData({
        trackingNumber: 'x',
        summary: '',
        events: [{ status: 'Delivered', detail: '', location: '', date: '', time: '' }],
      }),
    ).toBe(true);
  });
});

describe('findClosestPackage', () => {
  const items = [
    { trackingNumber: '1Z999AA10123456784', title: 'Shoes', carrier: 'UPS' },
    { trackingNumber: '9400111899223456789012', title: null, carrier: 'USPS' },
    { trackingNumber: 'YWE00001663075732', title: 'Phone case', carrier: 'Yanwen' },
  ];

  it('matches a tracking number with a few typos and renders the title and link', () => {
    const match = findClosestPackage('1z999aa1012345678', items);
    expect(match).toContain('Shoes (');
    expect(match).toContain('1Z999AA10123456784</a>)');
  });

  it('matches a title case-insensitively', () => {
    expect(findClosestPackage('phone cas', items)).toContain('Phone case (');
    expect(findClosestPackage('SHOEZ', items)).toContain('Shoes (');
  });

  it('renders untitled packages as a bare link', () => {
    const match = findClosestPackage('940011189922345678901', items);
    expect(match).toMatch(/^<a href=".*">9400111899223456789012<\/a>$/);
  });

  it('returns null when nothing is close enough', () => {
    expect(findClosestPackage('completely different', items)).toBeNull();
    expect(findClosestPackage('x', [])).toBeNull();
  });
});

describe('message formatting', () => {
  const event = {
    status: 'Delivered',
    detail: 'Left at front door',
    location: 'SAN FRANCISCO, CA',
    date: '10/20/2026',
    time: '2:15 PM',
  };

  it('formatLatestEventSummary includes only the parts that exist', () => {
    expect(formatLatestEventSummary(event)).toBe(
      '📬 <b>Delivered</b>\n📋 Left at front door\n📍 SAN FRANCISCO, CA',
    );
    expect(formatLatestEventSummary({ ...event, detail: '', location: '' })).toBe('📬 <b>Delivered</b>');
  });

  it('formatStatusUpdateMessage renders a full single-package notification', () => {
    const message = formatStatusUpdateMessage({
      trackingNumber: '123456789012',
      title: 'Camera <lens>',
      carrier: 'FedEx',
      ...event,
    });

    expect(message.split('\n')).toEqual([
      '🟣 📦 <b>Camera &lt;lens&gt;</b>',
      '🔢 <a href="https://www.fedex.com/fedextrack/?trknbr=123456789012">123456789012</a>',
      '📬 <b>Delivered</b>',
      '📋 Left at front door',
      '📍 SAN FRANCISCO, CA',
      '🕐 10/20/2026 2:15 PM',
    ]);
  });

  it('formatStatusUpdateMessage drops empty detail, location, and timestamp lines', () => {
    const message = formatStatusUpdateMessage({
      trackingNumber: '123456789012',
      title: null,
      carrier: 'FedEx',
      status: 'In transit',
      detail: '',
      location: '',
      date: '10/20/2026',
      time: '',
    });

    expect(message.split('\n')).toEqual([
      '🟣 📦 <b>123456789012</b>',
      '🔢 <a href="https://www.fedex.com/fedextrack/?trknbr=123456789012">123456789012</a>',
      '📬 <b>In transit</b>',
    ]);
  });

  it('formatBatchNotificationMessage lists every update under a count header', () => {
    const message = formatBatchNotificationMessage([
      { trackingNumber: '1Z999AA10123456784', title: 'Shoes', carrier: 'UPS', ...event },
      { trackingNumber: '9400111899223456789012', title: null, ...event, status: 'Out for Delivery' },
    ]);

    expect(message.split('\n')).toEqual([
      '📬 <b>2 tracking updates</b>',
      '',
      '🟤 • <b>Shoes (1Z999AA10123456784)</b>: Delivered',
      '🔵 • <b>9400111899223456789012</b>: Out for Delivery',
    ]);
  });
});
