import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildBulkProblemRows,
  countNonEmptyLines,
  formatRelativeTime,
  getBulkSummary,
  getFileExtension,
  looksLikeTrackingPaste,
  validateBulkFile,
  validateBulkFileText,
} from '@/components/home/utils';

describe('looksLikeTrackingPaste', () => {
  it.each([
    '1Z999AA10123456784',
    '1z 999 aa1 0123 4567 84',
    '9400 1118 9922 3456 7890 12',
    'DT 123456789012',
    'T1234567890',
    'uus69u2480191264311',
    'YWE00001663075732',
    'MI123456ABCDEF',
    '[{"trackingNumber":"1Z999AA10123456784"}]',
    '{"packages":[]}',
  ])('recognizes %s', (text) => {
    expect(looksLikeTrackingPaste(text)).toBe(true);
  });

  it.each(['', '   ', 'hello world', '12345', 'meeting at 10:30', '[{"a":1}]', '{"x":"y"}'])(
    'ignores %j',
    (text) => {
      expect(looksLikeTrackingPaste(text)).toBe(false);
    },
  );
});

describe('getFileExtension', () => {
  it('returns the lower-cased last extension or an empty string', () => {
    expect(getFileExtension('list.JSON')).toBe('.json');
    expect(getFileExtension('archive.tar.gz')).toBe('.gz');
    expect(getFileExtension('noext')).toBe('');
  });
});

describe('validateBulkFile', () => {
  it('accepts small .txt and .json files', () => {
    expect(validateBulkFile(new File(['1Z999AA10123456784'], 'numbers.txt'))).toBeNull();
    expect(validateBulkFile(new File(['[]'], 'numbers.JSON'))).toBeNull();
  });

  it('rejects other extensions, empty files, and files over 1 MB', () => {
    expect(validateBulkFile(new File(['a,b'], 'numbers.csv'))).toBe('Use a .txt or .json file.');
    expect(validateBulkFile(new File([], 'numbers.txt'))).toBe('File is empty.');
    expect(validateBulkFile(new File([new Uint8Array(1024 * 1024 + 1)], 'big.txt'))).toBe(
      'File is too large. Keep imports under 1 MB.',
    );
  });
});

describe('validateBulkFileText', () => {
  const txt = new File(['x'], 'numbers.txt');
  const json = new File(['x'], 'numbers.json');

  it('rejects blank or binary-looking content', () => {
    expect(validateBulkFileText(txt, '   \n')).toBe('File is empty.');
    expect(validateBulkFileText(txt, 'abc\u0000def')).toBe('File does not look like text.');
  });

  it('requires valid JSON only for .json files', () => {
    expect(validateBulkFileText(json, '{"not": json')).toBe('JSON file is not valid.');
    expect(validateBulkFileText(json, '["1Z999AA10123456784"]')).toBeNull();
    expect(validateBulkFileText(txt, '{"not": json')).toBeNull();
  });
});

describe('formatRelativeTime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-21T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses human friendly buckets for recent timestamps', () => {
    expect(formatRelativeTime('2026-10-21T11:59:40Z')).toBe('just now');
    expect(formatRelativeTime('2026-10-21T11:55:00Z')).toBe('5 minutes ago');
    expect(formatRelativeTime('2026-10-21T09:00:00Z')).toBe('3 hours ago');
    expect(formatRelativeTime('2026-10-20T11:00:00Z')).toBe('yesterday');
    expect(formatRelativeTime('2026-10-19T11:00:00Z')).toBe('2 days ago');
  });

  it('falls back to a plain date after a month', () => {
    const text = formatRelativeTime('2026-09-01T12:00:00Z');
    expect(text).not.toMatch(/ago/);
    expect(text).toBe(new Date('2026-09-01T12:00:00Z').toLocaleDateString());
  });
});

describe('getBulkSummary / buildBulkProblemRows / countNonEmptyLines', () => {
  const response = {
    imported: 2,
    skipped: 1,
    failed: 3,
    parseIssues: [
      { row: 9, message: 'Missing tracking number', raw: ',,,' },
      { row: 10, message: 'Invalid JSON format' },
    ],
    results: [
      { row: 1, status: 'created' as const, trackingNumber: '1Z999AA10123456784', carrier: 'UPS' },
      { row: 2, status: 'skipped' as const, trackingNumber: '9400111899223456789012', carrier: 'USPS', error: 'Tracking number already exists for this carrier' },
      { row: 3, status: 'failed' as const, trackingNumber: 'NOPE', carrier: null, error: 'Invalid USPS tracking number format' },
      { row: 4, status: 'failed' as const, trackingNumber: 'ALSO-NOPE', carrier: null },
      { row: 5, status: 'created' as const, trackingNumber: 'YWE00001663075732', carrier: 'Yanwen' },
    ],
  };

  it('summarizes counts and omits zero buckets', () => {
    expect(getBulkSummary(response)).toBe('Imported 2, Skipped 1, Needs review 3');
    expect(getBulkSummary({ ...response, imported: 0, skipped: 0, failed: 0 })).toBe(
      'No tracking numbers imported',
    );
    expect(getBulkSummary({ ...response, skipped: 0, failed: 0 })).toBe('Imported 2');
  });

  it('lists skipped and failed rows before parse issues, falling back to the number when there is no error', () => {
    expect(buildBulkProblemRows(response)).toEqual([
      { key: 'result-2-9400111899223456789012', row: 2, label: 'Skipped', detail: 'Tracking number already exists for this carrier' },
      { key: 'result-3-NOPE', row: 3, label: 'Failed', detail: 'Invalid USPS tracking number format' },
      { key: 'result-4-ALSO-NOPE', row: 4, label: 'Failed', detail: 'ALSO-NOPE' },
      { key: 'issue-9-Missing tracking number', row: 9, label: 'Parse', detail: 'Missing tracking number' },
      { key: 'issue-10-Invalid JSON format', row: 10, label: 'Parse', detail: 'Invalid JSON format' },
    ]);
    expect(buildBulkProblemRows(null)).toEqual([]);
  });

  it('caps the problem list at six rows', () => {
    const many = {
      ...response,
      results: Array.from({ length: 10 }, (_, i) => ({
        row: i + 1,
        status: 'failed' as const,
        trackingNumber: `X${i}`,
        carrier: null,
      })),
    };
    expect(buildBulkProblemRows(many)).toHaveLength(6);
  });

  it('counts only lines with content', () => {
    expect(countNonEmptyLines('')).toBe(0);
    expect(countNonEmptyLines('a\n\n  \r\nb\n')).toBe(2);
  });
});
