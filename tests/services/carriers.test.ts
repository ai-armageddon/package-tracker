import { describe, expect, it } from 'vitest';
import {
  CARRIERS,
  CARRIER_CONFIG,
  detectCarrier,
  detectCarrierFromPartialInput,
  getCarrierTrackingUrl,
  isCarrier,
  isUspsInternationalTrackingNumber,
  normalizeTrackingNumber,
  resolveCarrier,
} from '@/lib/services/carriers';

describe('normalizeTrackingNumber', () => {
  it('strips whitespace and dashes and upper-cases', () => {
    expect(normalizeTrackingNumber('1z 999aa1-0123 4567 84')).toBe('1Z999AA10123456784');
    expect(normalizeTrackingNumber('  lz123456789us\n')).toBe('LZ123456789US');
  });

  it('returns an empty string for blank input', () => {
    expect(normalizeTrackingNumber('')).toBe('');
    expect(normalizeTrackingNumber(' - - ')).toBe('');
  });
});

describe('isCarrier', () => {
  it('accepts exactly the supported carrier names', () => {
    expect(CARRIERS).toEqual(['USPS', 'FedEx', 'UPS', 'UniUni', 'Yanwen', 'SpeedX']);
    for (const carrier of CARRIERS) expect(isCarrier(carrier)).toBe(true);
    expect(isCarrier('usps')).toBe(false);
    expect(isCarrier('DHL')).toBe(false);
  });
});

describe('isUspsInternationalTrackingNumber', () => {
  it('matches UPU style numbers after normalization', () => {
    expect(isUspsInternationalTrackingNumber('LZ123456789US')).toBe(true);
    expect(isUspsInternationalTrackingNumber('lz 123 456 789 us')).toBe(true);
  });

  it('rejects domestic numbers and near misses', () => {
    expect(isUspsInternationalTrackingNumber('9400111899223456789012')).toBe(false);
    expect(isUspsInternationalTrackingNumber('LZ12345678US')).toBe(false);
    expect(isUspsInternationalTrackingNumber('LZ123456789U')).toBe(false);
  });
});

describe('detectCarrier', () => {
  it.each([
    ['1Z999AA10123456784', 'UPS'],
    ['1z 999 aa1 0123 4567 84', 'UPS'],
    ['T1234567890', 'UPS'],
    ['123456789', 'UPS'],
    ['MI123456ABCDEF', 'UPS'],
    ['9400111899223456789012', 'USPS'],
    ['94001118992234567890', 'USPS'],
    ['LZ123456789US', 'USPS'],
    ['123456789012', 'FedEx'],
    ['123456789012345', 'FedEx'],
    ['123456789012345678', 'FedEx'],
    ['DT123456789012', 'FedEx'],
    ['UUS69U2480191264311', 'UniUni'],
    ['uus69u2480191264311', 'UniUni'],
    ['YWE00001663075732', 'Yanwen'],
    ['spxgeg-000000000001', 'SpeedX'],
  ])('detects %s as %s', (trackingNumber, carrier) => {
    expect(detectCarrier(trackingNumber)).toBe(carrier);
  });

  it('prefers USPS over FedEx for 20-22 digit numbers', () => {
    expect(detectCarrier('9'.repeat(20))).toBe('USPS');
    expect(detectCarrier('9'.repeat(22))).toBe('USPS');
    expect(detectCarrier('9'.repeat(19))).toBe('FedEx');
  });

  it('does not auto-detect ambiguous 12 and 18 digit numbers as UPS', () => {
    expect(detectCarrier('123456789012')).toBe('FedEx');
    expect(detectCarrier('123456789012345678')).toBe('FedEx');
  });

  it('only auto-detects UniUni and Yanwen by their prefixes', () => {
    expect(detectCarrier('YWE1234567')).toBeNull();
    expect(detectCarrier('YWE12345678')).toBe('Yanwen');
    expect(detectCarrier('UUS1234567')).toBeNull();
    expect(detectCarrier('UUS12345678')).toBe('UniUni');
  });

  it('returns null for unknown formats', () => {
    expect(detectCarrier('')).toBeNull();
    expect(detectCarrier('ABC')).toBeNull();
    expect(detectCarrier('SPX')).toBeNull();
    expect(detectCarrier('SPXGEG?123456')).toBeNull();
    expect(detectCarrier('12345')).toBeNull();
    expect(detectCarrier('1Z123')).toBeNull();
  });
});

describe('detectCarrierFromPartialInput', () => {
  it.each([
    ['UUS', 'UniUni'],
    ['uus69', 'UniUni'],
    ['YWE', 'Yanwen'],
    ['spx', 'SpeedX'],
    ['1Z', 'UPS'],
    ['1z 999', 'UPS'],
    ['T12', 'UPS'],
    ['MI', 'UPS'],
    ['123456789', 'UPS'],
  ])('recognizes the prefix %s while the user is still typing', (input, carrier) => {
    expect(detectCarrierFromPartialInput(input)).toBe(carrier);
  });

  it('prefers UPS for bare 12-digit numbers, unlike full-format detection', () => {
    expect(detectCarrierFromPartialInput('123456789012')).toBe('UPS');
    expect(detectCarrier('123456789012')).toBe('FedEx');
  });

  it('falls back to full-format detection for everything else', () => {
    expect(detectCarrierFromPartialInput('9400111899223456789012')).toBe('USPS');
    expect(detectCarrierFromPartialInput('DT123456789012')).toBe('FedEx');
    expect(detectCarrierFromPartialInput('LZ123456789US')).toBe('USPS');
    expect(detectCarrierFromPartialInput('94001')).toBeNull();
    expect(detectCarrierFromPartialInput('')).toBeNull();
    expect(detectCarrierFromPartialInput('  ')).toBeNull();
  });
});

describe('resolveCarrier', () => {
  it.each([
    ['usps', 'USPS'],
    ['u', 'USPS'],
    ['fedex', 'FedEx'],
    ['f', 'FedEx'],
    ['fx', 'FedEx'],
    ['ups', 'UPS'],
    ['u.p.s.', 'UPS'],
    ['uniuni', 'UniUni'],
    ['uni uni', 'UniUni'],
    ['uni', 'UniUni'],
    ['uus', 'UniUni'],
    ['yanwen', 'Yanwen'],
    ['yanwen express', 'Yanwen'],
    ['ywe', 'Yanwen'],
    ['yw', 'Yanwen'],
    ['speedx', 'SpeedX'],
    ['SPX', 'SpeedX'],
  ])('maps the hint %s to %s', (hint, carrier) => {
    expect(resolveCarrier(hint, '')).toBe(carrier);
  });

  it('ignores case and surrounding whitespace in hints', () => {
    expect(resolveCarrier('  FedEx ', '')).toBe('FedEx');
    expect(resolveCarrier('UPS', '')).toBe('UPS');
  });

  it('falls back to format detection when the hint is unknown or missing', () => {
    expect(resolveCarrier('dhl', '1Z999AA10123456784')).toBe('UPS');
    expect(resolveCarrier(null, '9400111899223456789012')).toBe('USPS');
    expect(resolveCarrier('', 'YWE00001663075732')).toBe('Yanwen');
    expect(resolveCarrier('dhl', 'nope')).toBeNull();
  });
});

describe('CARRIER_CONFIG validation', () => {
  it('validates USPS domestic and international formats', () => {
    const { validate } = CARRIER_CONFIG.USPS;
    expect(validate('9400111899223456789012')).toBe(true);
    expect(validate('9'.repeat(20))).toBe(true);
    expect(validate('9'.repeat(19))).toBe(false);
    expect(validate('9'.repeat(23))).toBe(false);
    expect(validate('LZ123456789US')).toBe(true);
  });

  it('validates FedEx door tags and numeric formats', () => {
    const { validate } = CARRIER_CONFIG.FedEx;
    expect(validate('123456789012')).toBe(true);
    expect(validate('1234 5678 9012')).toBe(true);
    expect(validate('DT123456789012')).toBe(true);
    expect(validate('12345678901')).toBe(false);
    expect(validate('DT12345678901')).toBe(false);
  });

  it('accepts every documented UPS format when the carrier is explicit', () => {
    const { validate } = CARRIER_CONFIG.UPS;
    expect(validate('1Z999AA10123456784')).toBe(true);
    expect(validate('T1234567890')).toBe(true);
    expect(validate('123456789')).toBe(true);
    expect(validate('123456789012')).toBe(true);
    expect(validate('123456789012345678')).toBe(true);
    expect(validate('MI123456ABCDEF')).toBe(true);
    expect(validate('1Z999AA1012345678')).toBe(false);
    expect(validate('12345678901')).toBe(false);
  });

  it('keeps UniUni and Yanwen permissive for explicit selection', () => {
    for (const carrier of ['UniUni', 'Yanwen'] as const) {
      const { validate } = CARRIER_CONFIG[carrier];
      expect(validate('ABCD1234')).toBe(true);
      expect(validate('abcd-1234')).toBe(true);
      expect(validate('A'.repeat(40))).toBe(true);
      expect(validate('ABCD123')).toBe(false);
      expect(validate('A'.repeat(41))).toBe(false);
      expect(validate('ABCD_1234')).toBe(false);
    }
  });
});

describe('tracking URLs', () => {
  it('builds carrier specific tracking links with the number encoded', () => {
    expect(CARRIER_CONFIG.USPS.trackingUrl('9400111899223456789012')).toBe(
      'https://tools.usps.com/tracking/9400111899223456789012',
    );
    expect(CARRIER_CONFIG.FedEx.trackingUrl('123456789012')).toContain('trknbr=123456789012');
    expect(CARRIER_CONFIG.UPS.trackingUrl('1Z999AA10123456784')).toContain(
      'trackNums=1Z999AA10123456784',
    );
    expect(CARRIER_CONFIG.UniUni.trackingUrl('UUS69U2480191264311')).toContain(
      'no=UUS69U2480191264311',
    );
    expect(CARRIER_CONFIG.Yanwen.trackingUrl('YWE00001663075732')).toContain(
      'label=YWE00001663075732',
    );
    expect(getCarrierTrackingUrl('SpeedX', 'spxgeg-000000000001')).toBe(
      'https://tracking.speedx.io/SPXGEG000000000001',
    );
    expect(CARRIER_CONFIG.USPS.trackingUrl('a b&c')).toBe(
      'https://tools.usps.com/tracking/a%20b%26c',
    );
  });

  it('falls back to USPS for unknown carrier names', () => {
    expect(getCarrierTrackingUrl('UPS', '1Z999AA10123456784')).toBe(
      CARRIER_CONFIG.UPS.trackingUrl('1Z999AA10123456784'),
    );
    expect(getCarrierTrackingUrl('DHL', '123')).toBe(CARRIER_CONFIG.USPS.trackingUrl('123'));
  });
});
