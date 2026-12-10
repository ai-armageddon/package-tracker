import { Telegraf, Context } from 'telegraf';
import { message } from 'telegraf/filters';
import { prisma } from '@/lib/db/prisma';
import { Prisma } from '@prisma/client';
import type { TrackingResult } from '@/lib/services/tracking-types';
import { checkTracking } from '@/lib/services/usps';
import { checkAndSaveTrackingItem } from '@/lib/services/tracking';
import {
  CARRIER_CONFIG,
  isUspsInternationalTrackingNumber,
  normalizeTrackingNumber,
  resolveCarrier,
} from '@/lib/services/carriers';
import type { Carrier } from '@/lib/services/carriers';
import {
  carrierBadge,
  escapeHtml,
  findClosestPackage,
  formatBatchNotificationMessage,
  formatLatestEventSummary,
  formatStatusBar,
  formatStatusUpdateMessage,
  getCommandArgs,
  hasUspsTrackingData,
  parseAddCommand,
  parseCommandName,
  splitPackageRefs,
  suggestCommand,
  trackingLink,
  type StatusUpdate,
} from '@/lib/services/telegram-commands';

const globalForTelegram = globalThis as typeof globalThis & {
  packageTrackerBot?: Telegraf;
  packageTrackerBotLaunching?: boolean;
};

let bot: Telegraf | null = globalForTelegram.packageTrackerBot ?? null;
let chatId: string | null = null;

type AddState =
  | { step: 'awaiting_carrier'; trackingNumber: string }
  | {
      step: 'awaiting_title_yn';
      trackingNumber: string;
      carrier: Carrier;
    }
  | {
      step: 'awaiting_title';
      trackingNumber: string;
      carrier: Carrier;
    };

type EditState =
  | { step: 'awaiting_title'; itemId: string; trackingNumber: string; oldTitle: string | null };

const addSessions = new Map<string, AddState>();
const editSessions = new Map<string, EditState>();

function launchBotWithRetry(instance: Telegraf, attempt = 1) {
  globalForTelegram.packageTrackerBotLaunching = true;
  instance
    .launch(() => {
      console.log('Telegram bot started (polling mode)');
    })
    .catch((err) => {
      const delayMs = Math.min(60_000, 5_000 * attempt);
      console.error(
        `Telegram bot failed to start; retrying in ${Math.round(delayMs / 1000)}s:`,
        err,
      );
      setTimeout(() => launchBotWithRetry(instance, attempt + 1), delayMs);
    });
}

function getBot(): Telegraf {
  if (!bot) throw new Error('Bot not started. Call startBot() first.');
  return bot;
}

function getChatId(): string {
  if (!chatId) {
    const cid = process.env.TELEGRAM_CHAT_ID;
    if (!cid) throw new Error('TELEGRAM_CHAT_ID not configured');
    chatId = cid;
  }
  return chatId;
}

// Serialize initial lookups for each carrier so concurrent adds can share a
// configured browser profile safely while other carriers start immediately.
const carrierLookups = new Map<Carrier, Promise<void>>();

function queueLookup<T>(carrier: Carrier, lookup: () => Promise<T>): Promise<T> {
  const previous = carrierLookups.get(carrier) ?? Promise.resolve();
  const result = previous.then(lookup);
  const tail = result.then(() => {}, () => {});
  carrierLookups.set(carrier, tail);
  void tail.then(() => {
    if (carrierLookups.get(carrier) === tail) carrierLookups.delete(carrier);
  });
  return result;
}

async function verifyUspsInternationalHandoff(
  trackingNumber: string
): Promise<TrackingResult | null> {
  try {
    const result = (await checkTracking([trackingNumber]))[0];
    return hasUspsTrackingData(result) ? result : null;
  } catch (err) {
    console.error(`[verifyUspsInternationalHandoff] USPS ${trackingNumber} failed:`, err);
    return null;
  }
}

async function addAndCheckPackage(trackingNumber: string, carrier: Carrier, title?: string) {
  const link = trackingLink(trackingNumber, carrier);
  const label = title ? `<b>${escapeHtml(title)}</b>\n${link}` : link;
  let verified: TrackingResult | undefined;
  if (carrier === 'USPS' && isUspsInternationalTrackingNumber(trackingNumber)) {
    const result = await queueLookup(carrier, () => verifyUspsInternationalHandoff(trackingNumber));
    if (!result) {
      return { added: false, status: 'USPS has no tracking data', message: `USPS did not return tracking data for ${link}. Check the number or try /add again later.` };
    }
    verified = result;
  }

  let item;
  try {
    item = await prisma.trackingItem.create({ data: { trackingNumber, carrier, title: title ?? null } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return { added: false, status: 'Already tracked', message: `${link} already exists.` };
    }
    console.error(`Failed to add ${carrier} ${trackingNumber}:`, err);
    return { added: false, status: 'Could not add package', message: `Could not add ${link}. Try /add again later.` };
  }

  let status;
  let detail;
  try {
    const result = verified
      ? await checkAndSaveTrackingItem(item, verified)
      : await queueLookup(carrier, () => checkAndSaveTrackingItem(item));
    const latest = result?.events[0];
    status = latest?.status || 'No tracking events available yet.';
    detail = latest ? formatLatestEventSummary(latest) : status;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
      return { added: false, status: 'Removed during lookup', message: `${link} was removed during the lookup.` };
    }
    console.error(`Initial ${carrier} lookup failed for ${trackingNumber}:`, err);
    status = 'Tracking lookup failed. You can retry with /check.';
    detail = status;
  }
  return { added: true, status, message: `✅ Added ${carrierBadge(carrier)} ${label}\n\n${detail}` };
}

async function submitAdd(ctx: Context, trackingNumber: string, carrier: Carrier, title?: string) {
  const receipt = await ctx.reply(
    `Checking ${trackingLink(trackingNumber, carrier)} in the background. You can add another package now.`,
    { parse_mode: 'HTML' }
  );
  void addAndCheckPackage(trackingNumber, carrier, title).then(async (result) => {
    await ctx.reply(result.message, {
      parse_mode: 'HTML',
      reply_parameters: { message_id: receipt.message_id, allow_sending_without_reply: true },
    });
    if (result.added) await handleList(ctx);
  }).catch((err) => console.error('Failed to send Telegram add result:', err));
}

async function handleAddBatch(ctx: Context, args: string) {
  const lines = args.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length) {
    await ctx.reply('Send /addbatch followed by one package per line. Each line takes an optional carrier, a tracking number, and an optional title.');
    return;
  }

  const receipt = await ctx.reply(`Checking ${lines.length} batch entries in the background. You can add more packages now.`);
  void finishAddBatch(ctx, lines, receipt.message_id).catch(err =>
    console.error('Failed to send Telegram batch add results:', err)
  );
}

async function finishAddBatch(ctx: Context, lines: string[], receiptId: number) {
  const seen = new Set<string>();
  const rows: string[] = [];
  let added = 0;
  for (const [index, line] of lines.entries()) {
    const row = index + 1;
    const entry = parseAddCommand(line);
    if (entry.kind !== 'ok') {
      rows.push(`${row}. Missing tracking number.`);
      continue;
    }
    const { carrier, trackingNumber, title } = entry;
    const numberLabel = trackingNumber.slice(0, 80);
    if (!carrier || !CARRIER_CONFIG[carrier].validate(trackingNumber)) {
      rows.push(`${row}. ${numberLabel} — ${carrier ? 'Invalid number for ' + carrier : 'Specify a carrier'}.`);
      continue;
    }
    const key = `${carrier}:${normalizeTrackingNumber(trackingNumber)}`;
    if (seen.has(key)) {
      rows.push(`${row}. ${numberLabel} — Repeated in this batch.`);
      continue;
    }
    seen.add(key);
    const result = await addAndCheckPackage(trackingNumber, carrier, title);
    if (result.added) added++;
    rows.push(`${row}. ${numberLabel} — ${result.status.slice(0, 250)}`);
  }

  let report = `Batch complete. Added ${added} of ${lines.length} packages.`;
  const reply = { reply_parameters: { message_id: receiptId, allow_sending_without_reply: true } };
  for (const row of rows) {
    if (report.length + row.length + 1 > 4096) {
      await ctx.reply(report, reply);
      report = row;
    } else {
      report += `\n${row}`;
    }
  }
  await ctx.reply(report, reply);
}

type ResolveResult =
  | { item: Awaited<ReturnType<typeof prisma.trackingItem.findUnique>>; suggestion?: never }
  | { error: string; suggestion?: string };

async function resolveTrackingRef(ref: string): Promise<ResolveResult> {
  const trimmed = ref.trim();

  if (/^\d+$/.test(trimmed)) {
    const idx = parseInt(trimmed, 10) - 1;
    const items = await prisma.trackingItem.findMany({ orderBy: { createdAt: 'desc' } });
    if (idx < 0 || idx >= items.length) {
      return { error: `Package #${trimmed} not found (1–${items.length} available).` };
    }
    return { item: items[idx] };
  }

  const tn = trimmed.toUpperCase();
  const exactItem = await prisma.trackingItem.findFirst({
    where: { trackingNumber: tn },
  });
  if (exactItem) return { item: exactItem };

  const titleItem = await prisma.trackingItem.findFirst({ where: { title: trimmed } });
  if (titleItem) return { item: titleItem };

  const all = await prisma.trackingItem.findMany({
    select: { trackingNumber: true, title: true, carrier: true },
  });

  const bestMatch = findClosestPackage(trimmed, all);

  if (bestMatch) {
    return {
      error: `Not found: <code>${escapeHtml(trimmed)}</code>`,
      suggestion: `Did you mean ${bestMatch}?`,
    };
  }

  return { error: `Tracking number <code>${escapeHtml(tn)}</code> not found.` };
}

async function isAuthorized(ctx: Context): Promise<boolean> {
  const cid = String(ctx.chat?.id || '');
  const authorized = getChatId();
  if (cid !== authorized) {
    await ctx.reply('Unauthorized. This bot is private.');
    return false;
  }
  return true;
}

async function handleList(ctx: Context) {
  const items = await prisma.trackingItem.findMany({
    orderBy: { createdAt: 'desc' },
  });

  if (items.length === 0) {
    await ctx.reply('No packages tracked. Use /add to add one.');
    return;
  }

  const lines = items.map((item, i) => formatStatusBar(item, i));
  await ctx.reply(
    `📦 <b>Your Packages (${items.length})</b>\n\n${lines.join('\n\n')}\n\n<i>Click a tracking number to open tracking</i>`,
    { parse_mode: 'HTML' }
  );
}

async function handleAdd(ctx: Context, args: string) {
  // Parse: [/add] [carrier] <tracking> [title]
  // carrier can be: usps, fedex, ups, uniuni, yanwen, speedx, spx, f, u, fx, uus, ywe
  // If first token is a known carrier keyword, use it; otherwise treat as tracking number
  const parsed = parseAddCommand(args);
  if (parsed.kind === 'usage') {
    await ctx.reply(
      'Usage: /add &lt;tracking_number&gt; [title]\nOr: /add usps|fedex|ups|uniuni|yanwen|speedx &lt;tracking_number&gt; [title]\nExample: /add 9400100000000000\nExample: /add fedex 123456789012\nExample: /add ups 1Z9999999999999999\nExample: /add uniuni UUS69U2480191264311\nExample: /add yanwen YWE00001663075732',
      { parse_mode: 'HTML' }
    );
    return;
  }

  if (parsed.kind === 'missing_tracking_number') {
    await ctx.reply(
      'Usage: /add usps|fedex|ups|uniuni|yanwen|speedx &lt;tracking_number&gt; [title]',
      { parse_mode: 'HTML' }
    );
    return;
  }

  const { carrier, trackingNumber, title: maybeTitle } = parsed;

  if (!carrier) {
    addSessions.set(String(ctx.chat!.id), { step: 'awaiting_carrier', trackingNumber });
    await ctx.reply(
      `Could not auto-detect carrier for <code>${escapeHtml(trackingNumber)}</code>. Reply with <b>USPS</b>, <b>FedEx</b>, <b>UPS</b>, <b>UniUni</b>, <b>Yanwen</b>, or <b>SpeedX</b>:`,
      { parse_mode: 'HTML' }
    );
    return;
  }

  if (!CARRIER_CONFIG[carrier].validate(trackingNumber)) {
    await ctx.reply(
      `Invalid ${carrier} tracking number format.\nUSPS: 20–22 digits or international AA123456789AA\nFedEx: 12+ digits or DT+12 digits\nUPS: 1Z + 16 letters/digits\nUniUni: 8–40 letters/digits (commonly starts with UUS)\nYanwen: 8–40 letters/digits (commonly starts with YWE)\nSpeedX: SPX followed by letters or digits`,
      { parse_mode: 'HTML' }
    );
    return;
  }

  const existing = await prisma.trackingItem.findFirst({
    where: { trackingNumber, carrier },
  });

  if (existing) {
    await ctx.reply(
      `${carrierBadge(carrier)} ${trackingLink(trackingNumber, carrier)} already exists.`,
      { parse_mode: 'HTML' }
    );
    return;
  }

  if (maybeTitle) {
    await submitAdd(ctx, trackingNumber, carrier, maybeTitle);
    return;
  }

  addSessions.set(String(ctx.chat!.id), {
    step: 'awaiting_title_yn',
    trackingNumber,
    carrier,
  });
  await ctx.reply(
    `${carrierBadge(carrier)} ${trackingLink(trackingNumber, carrier)} — Add a title? (Y/N)`,
    { parse_mode: 'HTML' }
  );
}

async function handleAddState(ctx: Context, text: string): Promise<boolean> {
  const cid = String(ctx.chat!.id);
  const session = addSessions.get(cid);
  if (!session) return false;

  if (session.step === 'awaiting_carrier') {
    const carrier = resolveCarrier(text.trim(), '');
    if (!carrier) {
      await ctx.reply('Please reply with <b>USPS</b>, <b>FedEx</b>, <b>UPS</b>, <b>UniUni</b>, <b>Yanwen</b>, or <b>SpeedX</b>.', { parse_mode: 'HTML' });
      return true;
    }
    if (!CARRIER_CONFIG[carrier].validate(session.trackingNumber)) {
      addSessions.delete(cid);
      await ctx.reply(
        `Invalid ${carrier} tracking number: <code>${escapeHtml(session.trackingNumber)}</code>`,
        { parse_mode: 'HTML' }
      );
      return true;
    }

    addSessions.set(cid, {
      step: 'awaiting_title_yn',
      trackingNumber: session.trackingNumber,
      carrier,
    });
    await ctx.reply(
      `${carrierBadge(carrier)} ${trackingLink(session.trackingNumber, carrier)} — Add a title? (Y/N)`,
      { parse_mode: 'HTML' }
    );
    return true;
  }

  if (session.step === 'awaiting_title_yn') {
    const answer = text.trim().toLowerCase();
    if (answer === 'y' || answer === 'yes') {
      addSessions.set(cid, {
        step: 'awaiting_title',
        trackingNumber: session.trackingNumber,
        carrier: session.carrier,
      });
      await ctx.reply('Enter title:');
      return true;
    }
    if (answer === 'n' || answer === 'no') {
      addSessions.delete(cid);
      await submitAdd(ctx, session.trackingNumber, session.carrier);
      return true;
    }
    await ctx.reply('Please answer Y or N. Add a title?');
    return true;
  }

  if (session.step === 'awaiting_title') {
    addSessions.delete(cid);
    await submitAdd(ctx, session.trackingNumber, session.carrier, text.trim() || undefined);
    return true;
  }

  return false;
}

async function handleEdit(ctx: Context, ref: string) {
  if (!ref) {
    const items = await prisma.trackingItem.findMany({ orderBy: { createdAt: 'desc' } });
    if (items.length === 0) {
      await ctx.reply('No packages to edit.');
      return;
    }
    const lines = items.map((item, i) => {
      const title = item.title || '(no title)';
      return `${i + 1}. ${carrierBadge(item.carrier)} <b>${escapeHtml(title)}</b> — ${trackingLink(item.trackingNumber, item.carrier)}`;
    });
    await ctx.reply(
      `Which package do you want to edit?\n\n${lines.join('\n')}\n\n<i>Reply with the number or tracking code</i>`,
      { parse_mode: 'HTML' }
    );
    editSessions.set(String(ctx.chat!.id), {
      step: 'awaiting_title',
      itemId: '',
      trackingNumber: '',
      oldTitle: null,
    });
    return;
  }

  const resolved = await resolveTrackingRef(ref);
  if ('error' in resolved) {
    const msg = resolved.suggestion
      ? `${resolved.error}. ${resolved.suggestion}`
      : resolved.error;
    await ctx.reply(msg, { parse_mode: 'HTML' });
    return;
  }

  const item = resolved.item!;
  editSessions.set(String(ctx.chat!.id), {
    step: 'awaiting_title',
    itemId: item.id,
    trackingNumber: item.trackingNumber,
    oldTitle: item.title,
  });

  const current = item.title ? `Current title: <b>${escapeHtml(item.title)}</b>` : 'No title set';
  await ctx.reply(
    `${current}\nEnter new title (or <code>-</code> to clear):`,
    { parse_mode: 'HTML' }
  );
}

async function handleEditState(ctx: Context, text: string): Promise<boolean> {
  const cid = String(ctx.chat!.id);
  const session = editSessions.get(cid);
  if (!session) return false;

  if (!session.itemId) {
    const resolved = await resolveTrackingRef(text);
    if ('error' in resolved) {
      const msg = resolved.suggestion
        ? `${resolved.error}. ${resolved.suggestion}`
        : resolved.error;
      await ctx.reply(msg, { parse_mode: 'HTML' });
      return true;
    }
    const item = resolved.item!;
    editSessions.set(cid, {
      step: 'awaiting_title',
      itemId: item.id,
      trackingNumber: item.trackingNumber,
      oldTitle: item.title,
    });
    const current = item.title ? `Current title: <b>${escapeHtml(item.title)}</b>` : 'No title set';
    await ctx.reply(
      `${current}\nEnter new title (or <code>-</code> to clear):`,
      { parse_mode: 'HTML' }
    );
    return true;
  }

  editSessions.delete(cid);

  const newTitle = text.trim();
  if (newTitle === '-') {
    await prisma.trackingItem.update({
      where: { id: session.itemId },
      data: { title: null },
    });
    const item = await prisma.trackingItem.findUnique({ where: { id: session.itemId } });
    await ctx.reply(
      `Title cleared for ${trackingLink(session.trackingNumber, item?.carrier ?? 'USPS')}`,
      { parse_mode: 'HTML' }
    );
    return true;
  }

  await prisma.trackingItem.update({
    where: { id: session.itemId },
    data: { title: newTitle },
  });
  const item = await prisma.trackingItem.findUnique({ where: { id: session.itemId } });
  await ctx.reply(
    `✅ Title updated: <b>${escapeHtml(newTitle)}</b>\n${trackingLink(session.trackingNumber, item?.carrier ?? 'USPS')}`,
    { parse_mode: 'HTML' }
  );
  return true;
}

async function handleRemove(ctx: Context, ref: string) {
  const refs = splitPackageRefs(ref);
  if (refs.length === 0) {
    await ctx.reply('Usage: /remove &lt;number or tracking_number&gt;\nAccept multiple: /remove 1,3 or /remove 2 3');
    return;
  }

  const removed: string[] = [];
  const errors: string[] = [];

  for (const r of refs) {
    const resolved = await resolveTrackingRef(r);
    if ('error' in resolved) {
      errors.push(resolved.error);
      continue;
    }
    const item = resolved.item!;
    await prisma.trackingItem.delete({ where: { id: item.id } });
    removed.push(item.title || item.trackingNumber);
  }

  if (removed.length > 0) {
    await ctx.reply(
      `🗑️ Removed: <b>${removed.map((l) => escapeHtml(l)).join(', ')}</b>`,
      { parse_mode: 'HTML' }
    );
  }
  if (errors.length > 0) {
    await ctx.reply(errors.join('\n'), { parse_mode: 'HTML' });
  }

  await handleList(ctx);
}

async function handleStatus(ctx: Context, ref: string) {
  const resolved = await resolveTrackingRef(ref);
  if ('error' in resolved) {
    const msg = resolved.suggestion
      ? `${resolved.error}. ${resolved.suggestion}`
      : resolved.error;
    await ctx.reply(msg, { parse_mode: 'HTML' });
    return;
  }

  const item = resolved.item!;
  const withHistory = await prisma.trackingItem.findUnique({
    where: { id: item.id },
    include: { statusHistory: { orderBy: [{ eventDate: 'desc' }, { eventTime: 'desc' }], take: 5 } },
  });

  if (!withHistory) {
    await ctx.reply('Package not found.');
    return;
  }

  const badge = carrierBadge(withHistory.carrier);
  const label = withHistory.title || withHistory.trackingNumber;
  const paused = withHistory.active ? '' : ' (paused)';
  let msg = `${badge} 📦 <b>${escapeHtml(label)}</b>${paused}\n🔢 ${trackingLink(withHistory.trackingNumber, withHistory.carrier)}\n\n`;

  if (withHistory.lastStatus) {
    msg += `📬 <b>${escapeHtml(withHistory.lastStatus)}</b>\n`;
    if (withHistory.lastDetail) msg += `📋 ${escapeHtml(withHistory.lastDetail)}\n`;
    if (withHistory.lastLocation) msg += `📍 ${escapeHtml(withHistory.lastLocation)}\n`;
    if (withHistory.lastStatusDate) {
      msg += `🕐 ${withHistory.lastStatusDate.toLocaleDateString()} ${withHistory.lastStatusDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}\n`;
    }
  } else {
    msg += 'No status available yet.\n';
  }

  if (withHistory.statusHistory.length > 0) {
    msg += '\n<b>Recent History:</b>\n';
    for (const h of withHistory.statusHistory) {
      msg += `• ${escapeHtml(h.status)} — ${h.eventDate} ${h.eventTime}\n`;
    }
  }

  await ctx.reply(msg, { parse_mode: 'HTML' });
}

async function handlePause(ctx: Context, ref: string, pause: boolean) {
  const resolved = await resolveTrackingRef(ref);
  if ('error' in resolved) {
    const msg = resolved.suggestion
      ? `${resolved.error}. ${resolved.suggestion}`
      : resolved.error;
    await ctx.reply(msg, { parse_mode: 'HTML' });
    return;
  }

  const item = resolved.item!;
  await prisma.trackingItem.update({ where: { id: item.id }, data: { active: !pause } });
  const label = item.title || item.trackingNumber;
  const action = pause ? 'paused' : 'resumed';
  await ctx.reply(`⏸️ <b>${escapeHtml(label)}</b> ${action}.`, { parse_mode: 'HTML' });
}

async function handleCheckNow(ctx: Context, ref?: string) {
  if (ref) {
    const resolved = await resolveTrackingRef(ref);
    if ('error' in resolved) {
      const msg = resolved.suggestion
        ? `${resolved.error}. ${resolved.suggestion}`
        : resolved.error;
      await ctx.reply(msg, { parse_mode: 'HTML' });
      return;
    }

    const item = resolved.item!;
    const label = item.title || item.trackingNumber;
    await ctx.reply(`🔍 Checking <b>${escapeHtml(label)}</b>...`, { parse_mode: 'HTML' });

    try {
      await checkAndSaveTrackingItem(item).catch((err) => {
        console.error(`Tracking check failed for ${item.trackingNumber}:`, err);
      });
      const refreshed = await prisma.trackingItem.findUnique({ where: { id: item.id } });
      if (!refreshed) {
        await ctx.reply('Package not found after check.');
        return;
      }
      const badge = carrierBadge(refreshed.carrier);
      const status = refreshed.lastStatus || 'No status';
      const loc = refreshed.lastLocation ? `\n📍 ${escapeHtml(refreshed.lastLocation)}` : '';
      const detail = refreshed.lastDetail ? `\n📋 ${escapeHtml(refreshed.lastDetail)}` : '';
      await ctx.reply(
        `${badge} <b>${escapeHtml(refreshed.title || refreshed.trackingNumber)}</b>\n📬 ${escapeHtml(status)}${detail}${loc}`,
        { parse_mode: 'HTML' }
      );
    } catch (err: any) {
      await ctx.reply(`Error checking package: ${err.message}`);
    }
    return;
  }

  await ctx.reply('🔍 Checking all packages now...');
  try {
    const { runTrackingCheck } = await import('@/jobs/tracking-check');
    await runTrackingCheck();
    await handleList(ctx);
  } catch (err: any) {
    await ctx.reply(`Error: ${err.message}`);
  }
}

export function startBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.warn('TELEGRAM_BOT_TOKEN not configured. Bot not started.');
    return;
  }

  if (globalForTelegram.packageTrackerBot || globalForTelegram.packageTrackerBotLaunching) {
    bot = globalForTelegram.packageTrackerBot ?? bot;
    return;
  }

  bot = new Telegraf(token);
  globalForTelegram.packageTrackerBot = bot;

  bot.use(async (ctx, next) => {
    if (!(await isAuthorized(ctx))) return;
    await next();
  });

  bot.start(async (ctx) => {
    await ctx.reply(
      'Welcome to Package Tracking Bot!\n\n' +
        'Supports USPS, FedEx, UPS, UniUni, Yanwen, and SpeedX.\n\n' +
        'Commands:\n' +
        '/list — List all packages (numbered)\n' +
        '/add &lt;tracking&gt; [title] — Add a package (auto-detect carrier)\n' +
        '/add usps|fedex|ups|uniuni|yanwen|speedx &lt;tracking&gt; [title] — Add with explicit carrier\n' +
        '/addbatch — Add one package per line, with optional carrier and title\n' +
        '/edit [number or tracking] — Change a package title\n' +
        '/status &lt;number or tracking&gt; — Get detailed status\n' +
        '/remove &lt;number or tracking&gt; — Remove a package (multi: /remove 1,3)\n' +
        '/pause &lt;number or tracking&gt; — Pause tracking\n' +
        '/resume &lt;number or tracking&gt; — Resume tracking\n' +
        '/check [number or tracking] — Force check (all or one)\n\n' +
        'Tip: Use numbers from /list, e.g. /status 1',
      { parse_mode: 'HTML' },
    );
  });

  bot.command('list', (ctx) => handleList(ctx));
  bot.command('packages', (ctx) => handleList(ctx));

  bot.command('add', async (ctx) => {
    const args = getCommandArgs(ctx.message.text, 'add');
    if (!args) {
      await ctx.reply('Usage: /add &lt;tracking_number&gt; [title]\nOr: /add usps|fedex|ups|uniuni|yanwen|speedx &lt;tracking_number&gt; [title]');
      return;
    }
    await handleAdd(ctx, args);
  });

  bot.command('addbatch', (ctx) => handleAddBatch(ctx, ctx.payload));

  bot.command('remove', async (ctx) => {
    const args = getCommandArgs(ctx.message.text, 'remove');
    if (!args) {
      await ctx.reply('Usage: /remove &lt;number or tracking_number&gt;\nMultiple: /remove 1,3 or /remove 2 3');
      return;
    }
    await handleRemove(ctx, args);
  });

  bot.command('status', async (ctx) => {
    const args = getCommandArgs(ctx.message.text, 'status');
    if (!args) {
      await ctx.reply('Usage: /status &lt;number or tracking_number&gt;');
      return;
    }
    await handleStatus(ctx, args);
  });

  bot.command('pause', async (ctx) => {
    const args = getCommandArgs(ctx.message.text, 'pause');
    if (!args) {
      await ctx.reply('Usage: /pause &lt;number or tracking_number&gt;');
      return;
    }
    await handlePause(ctx, args, true);
  });

  bot.command('resume', async (ctx) => {
    const args = getCommandArgs(ctx.message.text, 'resume');
    if (!args) {
      await ctx.reply('Usage: /resume &lt;number or tracking_number&gt;');
      return;
    }
    await handlePause(ctx, args, false);
  });

  bot.command('check', async (ctx) => {
    const args = getCommandArgs(ctx.message.text, 'check');
    await handleCheckNow(ctx, args || undefined);
  });

  bot.command('edit', async (ctx) => {
    const args = getCommandArgs(ctx.message.text, 'edit');
    await handleEdit(ctx, args);
  });

  bot.command('help', (ctx) =>
    ctx.reply(
      'Commands:\n' +
        '/list — List all packages (numbered)\n' +
        '/add &lt;tracking&gt; [title] — Add a package (auto-detect)\n' +
        '/add usps|fedex|ups|uniuni|yanwen|speedx &lt;tracking&gt; [title] — Explicit carrier\n' +
        '/addbatch — Add one package per line, with optional carrier and title\n' +
        '/edit [number or tracking] — Change a package title\n' +
        '/status &lt;number or tracking&gt; — Get detailed status\n' +
        '/remove &lt;number or tracking&gt; — Remove a package (multi: /remove 1,3)\n' +
        '/pause &lt;number or tracking&gt; — Pause tracking\n' +
        '/resume &lt;number or tracking&gt; — Resume tracking\n' +
        '/check [number or tracking] — Force check (all or one)\n\n' +
        'Tip: Use numbers from /list, e.g. /status 1',
    ),
  );

  bot.on(message('text'), async (ctx) => {
    const text = ctx.message.text;

    if (text.startsWith('/')) {
      addSessions.delete(String(ctx.chat!.id));
      editSessions.delete(String(ctx.chat!.id));

      const cmdName = parseCommandName(text);
      const suggestion = suggestCommand(cmdName);
      if (suggestion) {
        await ctx.reply(`Unknown command. Did you mean <b>${suggestion}</b>?`, { parse_mode: 'HTML' });
      }
      return;
    }

    if (await handleAddState(ctx, text)) return;
    if (await handleEditState(ctx, text)) return;

    await ctx.reply(
      'Use commands:\n/list • /add • /edit • /status • /remove • /pause • /resume • /check',
    );
  });

  bot.catch((err: any) => {
    console.error('Telegram bot error:', err);
  });

  launchBotWithRetry(bot);

  process.once('SIGINT', () => { bot?.stop('SIGINT'); });
  process.once('SIGTERM', () => { bot?.stop('SIGTERM'); });
}

export async function sendStatusUpdate(
  trackingNumber: string,
  title: string | null,
  carrier: string,
  status: string,
  detail: string,
  location: string,
  date: string,
  time: string
) {
  const message = formatStatusUpdateMessage({
    trackingNumber,
    title,
    carrier,
    status,
    detail,
    location,
    date,
    time,
  });

  try {
    await getBot().telegram.sendMessage(getChatId(), message, { parse_mode: 'HTML' });
  } catch (err) {
    console.error('Failed to send Telegram notification:', err);
  }
}

export async function sendBatchNotification(updates: StatusUpdate[]) {
  if (updates.length === 0) return;

  if (updates.length === 1) {
    const u = updates[0];
    await sendStatusUpdate(u.trackingNumber, u.title, u.carrier ?? 'USPS', u.status, u.detail, u.location, u.date, u.time);
    return;
  }

  const message = formatBatchNotificationMessage(updates);

  try {
    await getBot().telegram.sendMessage(getChatId(), message, { parse_mode: 'HTML' });
  } catch (err) {
    console.error('Failed to send Telegram batch notification:', err);
  }
}
