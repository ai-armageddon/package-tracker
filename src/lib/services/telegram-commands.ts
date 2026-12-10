import {
  CARRIER_CONFIG,
  detectCarrier,
  resolveCarrier,
  type Carrier,
} from '@/lib/services/carriers';
import type { TrackingEvent, TrackingResult } from '@/lib/services/tracking-types';

/**
 * Pure helpers behind the Telegram bot: command parsing, fuzzy matching, and
 * HTML message formatting. Nothing here touches Telegraf or the database, so
 * it can be unit tested directly.
 */

export const KNOWN_COMMANDS = [
  'list',
  'add',
  'addbatch',
  'edit',
  'status',
  'remove',
  'pause',
  'resume',
  'check',
  'help',
  'start',
  'packages',
];

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function trackingLink(tn: string, carrier: string = 'USPS'): string {
  const config = CARRIER_CONFIG[carrier as Carrier] ?? CARRIER_CONFIG.USPS;
  return `<a href="${config.trackingUrl(tn)}">${escapeHtml(tn)}</a>`;
}

export function carrierBadge(carrier: string): string {
  if (carrier === 'FedEx') return '🟣';
  if (carrier === 'UPS') return '🟤';
  if (carrier === 'UniUni') return '🟠';
  if (carrier === 'Yanwen') return '🟢';
  if (carrier === 'SpeedX') return '⚡';
  return '🔵';
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

/** Suggests the closest known command (as `/name`) for a mistyped one, or null. */
export function suggestCommand(input: string): string | null {
  const lower = input.toLowerCase();
  let best: { cmd: string; dist: number } | null = null;

  for (const cmd of KNOWN_COMMANDS) {
    const dist = levenshtein(lower, cmd);
    if (dist <= 2 && (!best || dist < best.dist)) {
      best = { cmd, dist };
    }
  }

  if (best && best.dist <= 2) return `/${best.cmd}`;
  return null;
}

/** `/List@PackageBot 1` -> `list` */
export function parseCommandName(text: string): string {
  return text.split(/\s+/)[0].replace(/^\/+/, '').split('@')[0].toLowerCase();
}

/** Everything after `/<command>` in a message, trimmed. */
export function getCommandArgs(text: string, command: string): string {
  return text.replace(new RegExp(`^\\/${command}\\s*`), '').trim();
}

export type AddCommand =
  | { kind: 'usage' }
  | { kind: 'missing_tracking_number'; carrier: Carrier }
  | { kind: 'ok'; carrier: Carrier | null; trackingNumber: string; title?: string };

/**
 * Parses the arguments of `/add [carrier] <tracking> [title]`.
 * The first token is treated as a carrier when it matches a known carrier
 * keyword; otherwise it is the tracking number and the carrier is detected
 * from its format.
 */
export function parseAddCommand(args: string): AddCommand {
  const parts = args.match(/^(\S+)(?:\s+(\S+)(?:\s+(.+))?)?$/);
  if (!parts) return { kind: 'usage' };

  const first = parts[1].trim();
  const explicitCarrier = resolveCarrier(first.toLowerCase(), '');

  if (explicitCarrier) {
    if (!parts[2]) return { kind: 'missing_tracking_number', carrier: explicitCarrier };
    return {
      kind: 'ok',
      carrier: explicitCarrier,
      trackingNumber: parts[2].trim().toUpperCase(),
      title: parts[3]?.trim(),
    };
  }

  const trackingNumber = first.toUpperCase();
  const title = [parts[2], parts[3]].filter(Boolean).join(' ').trim();
  return {
    kind: 'ok',
    carrier: detectCarrier(trackingNumber),
    trackingNumber,
    title: title || undefined,
  };
}

/** `/remove 1,3` and `/remove 2 3` both address several packages. */
export function splitPackageRefs(ref: string): string[] {
  return ref.split(/[, ]+/).filter(Boolean);
}

export interface PackageSummary {
  trackingNumber: string;
  carrier: string;
  title: string | null;
  lastStatus: string | null;
  lastStatusDate: Date | null;
  lastLocation: string | null;
  active: boolean;
}

export function formatStatusBar(item: PackageSummary, index: number): string {
  const num = index + 1;
  const label = item.title || item.trackingNumber;
  const status = item.lastStatus || 'No status yet';
  const loc = item.lastLocation ? ` — ${item.lastLocation}` : '';
  const paused = item.active ? '' : ' ⏸️';
  const badge = carrierBadge(item.carrier);
  const tn = item.title ? ` ${trackingLink(item.trackingNumber, item.carrier)}` : '';
  return `${num}. ${badge} <b>${escapeHtml(label)}</b>${paused}\n   ${tn}\n   ${escapeHtml(status)}${escapeHtml(loc)}`;
}

export function hasUspsTrackingData(result: TrackingResult | undefined): result is TrackingResult {
  if (!result) return false;
  if (result.events.length > 0) return true;
  const summary = result.summary.trim();
  return Boolean(summary) && !/^(?:unknown|not found|status not available)$/i.test(summary);
}

/**
 * Finds the package whose tracking number or title is within three edits of
 * `ref` and returns it rendered as an HTML "did you mean" label, or null.
 */
export function findClosestPackage(
  ref: string,
  items: Array<{ trackingNumber: string; title: string | null; carrier: string }>,
): string | null {
  const trimmed = ref.trim();
  const tn = trimmed.toUpperCase();

  let bestMatch: string | null = null;
  let bestDist = Infinity;

  for (const p of items) {
    const tnDist = levenshtein(tn, p.trackingNumber);
    if (tnDist <= 3 && tnDist < bestDist) {
      bestDist = tnDist;
      bestMatch = p.title
        ? `${escapeHtml(p.title)} (${trackingLink(p.trackingNumber, p.carrier)})`
        : `${trackingLink(p.trackingNumber, p.carrier)}`;
    }
    if (p.title) {
      const titleDist = levenshtein(trimmed.toLowerCase(), p.title.toLowerCase());
      if (titleDist <= 3 && titleDist < bestDist) {
        bestDist = titleDist;
        bestMatch = `${escapeHtml(p.title)} (${trackingLink(p.trackingNumber, p.carrier)})`;
      }
    }
  }

  return bestMatch;
}

/** The status / detail / location lines shown right after a package is added or checked. */
export function formatLatestEventSummary(latest: TrackingEvent): string {
  const parts: string[] = [];
  parts.push(`📬 <b>${escapeHtml(latest.status)}</b>`);
  if (latest.detail) parts.push(`📋 ${escapeHtml(latest.detail)}`);
  if (latest.location) parts.push(`📍 ${escapeHtml(latest.location)}`);
  return parts.join('\n');
}

export interface StatusUpdate {
  trackingNumber: string;
  title: string | null;
  carrier?: string;
  status: string;
  detail: string;
  location: string;
  date: string;
  time: string;
}

export function formatStatusUpdateMessage(update: StatusUpdate & { carrier: string }): string {
  const { trackingNumber, title, carrier, status, detail, location, date, time } = update;
  const label = title || trackingNumber;
  const loc = location ? `📍 ${location}` : '';
  const when = date && time ? `🕐 ${date} ${time}` : '';
  const badge = carrierBadge(carrier);

  return [
    `${badge} 📦 <b>${escapeHtml(label)}</b>`,
    `🔢 ${trackingLink(trackingNumber, carrier)}`,
    `📬 <b>${escapeHtml(status)}</b>`,
    detail && `📋 ${escapeHtml(detail)}`,
    loc,
    when,
  ].filter(Boolean).join('\n');
}

export function formatBatchNotificationMessage(updates: StatusUpdate[]): string {
  const lines = updates.map((u) => {
    const label = u.title ? `${u.title} (${u.trackingNumber})` : u.trackingNumber;
    const badge = carrierBadge(u.carrier ?? 'USPS');
    return `${badge} • <b>${escapeHtml(label)}</b>: ${escapeHtml(u.status)}`;
  });

  return [`📬 <b>${updates.length} tracking updates</b>`, '', ...lines].join('\n');
}
