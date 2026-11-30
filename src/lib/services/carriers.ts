export const CARRIERS = ["USPS", "FedEx", "UPS", "UniUni", "Yanwen", "SpeedX"] as const;
export type Carrier = (typeof CARRIERS)[number];

export function normalizeTrackingNumber(tn: string): string {
  return tn.replace(/[\s-]+/g, "").toUpperCase();
}

export function isCarrier(value: string): value is Carrier {
  return CARRIERS.includes(value as Carrier);
}

export function isUspsInternationalTrackingNumber(tn: string): boolean {
  const cleaned = normalizeTrackingNumber(tn);
  return /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(cleaned);
}

function isUpsTrackingNumber(tn: string): boolean {
  const cleaned = normalizeTrackingNumber(tn);
  return (
    /^1Z[0-9A-Z]{16}$/.test(cleaned) ||
    /^T\d{10}$/.test(cleaned) ||
    /^\d{9}$/.test(cleaned) ||
    /^\d{12}$/.test(cleaned) ||
    /^\d{18}$/.test(cleaned) ||
    /^MI\d{6}[0-9A-Z]{1,22}$/.test(cleaned)
  );
}

function isDistinctUpsTrackingNumber(tn: string): boolean {
  const cleaned = normalizeTrackingNumber(tn);
  return (
    /^1Z[0-9A-Z]{16}$/.test(cleaned) ||
    /^T\d{10}$/.test(cleaned) ||
    /^\d{9}$/.test(cleaned) ||
    /^MI\d{6}[0-9A-Z]{1,22}$/.test(cleaned)
  );
}

export interface CarrierConfig {
  name: string;
  trackingUrl: (tn: string) => string;
  homeUrl: string;
  favicon: string;
  validate: (tn: string) => boolean;
}

export const CARRIER_CONFIG: Record<Carrier, CarrierConfig> = {
  USPS: {
    name: "USPS",
    trackingUrl: (tn) =>
      `https://tools.usps.com/tracking/${encodeURIComponent(tn)}`,
    homeUrl: "https://www.usps.com",
    favicon: "https://www.usps.com/favicon.ico",
    validate: (tn) => {
      const cleaned = normalizeTrackingNumber(tn);
      return (
        /^\d{20,22}$/.test(cleaned) ||
        isUspsInternationalTrackingNumber(cleaned)
      );
    },
  },
  FedEx: {
    name: "FedEx",
    trackingUrl: (tn) =>
      `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(tn)}`,
    homeUrl: "https://www.fedex.com",
    favicon: "https://www.fedex.com/favicon.ico",
    validate: (tn) => {
      const cleaned = normalizeTrackingNumber(tn);
      return /^\d{12,22}$/.test(cleaned) || /^DT\d{12}$/.test(cleaned);
    },
  },
  UPS: {
    name: "UPS",
    trackingUrl: (tn) =>
      `https://www.ups.com/track?track=yes&trackNums=${encodeURIComponent(tn)}&loc=en_US&requester=ST%2Ftrackdetails`,
    homeUrl: "https://www.ups.com",
    favicon: "https://www.ups.com/favicon.ico",
    validate: isUpsTrackingNumber,
  },
  UniUni: {
    name: "UniUni",
    trackingUrl: (tn) =>
      `https://www.uniuni.com/tracking/?no=${encodeURIComponent(tn)}`,
    homeUrl: "https://www.uniuni.com",
    favicon: "https://www.uniuni.com/favicon.ico",
    // UniUni does not publish one fixed tracking-number format. Keep explicit
    // selection permissive while auto-detection below stays prefix-based.
    validate: (tn) => /^[0-9A-Z]{8,40}$/.test(normalizeTrackingNumber(tn)),
  },
  SpeedX: {
    name: "SpeedX",
    trackingUrl: (tn) =>
      `https://tracking.speedx.io/${encodeURIComponent(normalizeTrackingNumber(tn))}`,
    homeUrl: "https://speedx.io",
    favicon: "https://tracking.speedx.io/logo.svg",
    validate: (tn) => /^SPX[0-9A-Z]+$/.test(normalizeTrackingNumber(tn)),
  },
  Yanwen: {
    name: "Yanwen",
    trackingUrl: (tn) =>
      `https://www.yanwenexpress.com/tracking.html?label=${encodeURIComponent(tn)}`,
    homeUrl: "https://www.yanwenexpress.com",
    favicon: "https://www.yanwenexpress.com/favicon.ico",
    // Yanwen also issues UPU-style numbers that overlap USPS international
    // formats, so only the YWE prefix is auto-detected below.
    validate: (tn) => /^[0-9A-Z]{8,40}$/.test(normalizeTrackingNumber(tn)),
  },
};

export function detectCarrier(tn: string): Carrier | null {
  const cleaned = normalizeTrackingNumber(tn);
  if (/^UUS[0-9A-Z]{8,37}$/.test(cleaned)) return "UniUni";
  if (/^YWE[0-9A-Z]{8,27}$/.test(cleaned)) return "Yanwen";
  if (CARRIER_CONFIG.SpeedX.validate(cleaned)) return "SpeedX";
  if (isDistinctUpsTrackingNumber(cleaned)) return "UPS";
  if (CARRIER_CONFIG.USPS.validate(cleaned)) return "USPS";
  if (CARRIER_CONFIG.FedEx.validate(cleaned)) return "FedEx";
  return null;
}

/**
 * Prefix-aware detection for input that may still be incomplete (typed into the
 * web form) or loosely formatted. Unlike detectCarrier(), bare 12-digit numbers
 * resolve to UPS here. Falls back to full-format detection.
 */
export function detectCarrierFromPartialInput(tn: string): Carrier | null {
  const cleaned = normalizeTrackingNumber(tn);
  if (!cleaned) return null;
  if (cleaned === "SPX") return "SpeedX";

  if (/^UUS[0-9A-Z]{0,37}$/.test(cleaned)) {
    return "UniUni";
  }

  if (/^YWE[0-9A-Z]{0,27}$/.test(cleaned)) {
    return "Yanwen";
  }

  if (
    /^1Z[0-9A-Z]{0,16}$/.test(cleaned) ||
    /^T\d{0,10}$/.test(cleaned) ||
    /^\d{9}$/.test(cleaned) ||
    /^\d{12}$/.test(cleaned) ||
    /^MI[0-9A-Z]{0,28}$/.test(cleaned)
  ) {
    return "UPS";
  }

  return detectCarrier(cleaned);
}

export function resolveCarrier(
  carrierHint: string | null,
  tn: string,
): Carrier | null {
  const hint = carrierHint?.trim().toLowerCase();
  if (hint === "usps" || hint === "u") return "USPS";
  if (hint === "fedex" || hint === "f" || hint === "fx") return "FedEx";
  if (hint === "ups" || hint === "u.p.s.") return "UPS";
  if (hint === "uniuni" || hint === "uni uni" || hint === "uni" || hint === "uus") {
    return "UniUni";
  }
  if (hint === "yanwen" || hint === "yanwen express" || hint === "ywe" || hint === "yw") {
    return "Yanwen";
  }
  if (hint === "speedx" || hint === "spx") return "SpeedX";
  return detectCarrier(tn);
}

export function getCarrierTrackingUrl(carrier: string, tn: string): string {
  const knownCarrier = isCarrier(carrier) ? carrier : "USPS";
  return CARRIER_CONFIG[knownCarrier].trackingUrl(tn);
}
