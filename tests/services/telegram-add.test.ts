import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { Telegraf, Telegram } from 'telegraf';
import type { TrackingResult } from '@/lib/services/tracking-types';
import { startBot } from '@/lib/services/telegram';

const { create, check, verify } = vi.hoisted(() => ({
  create: vi.fn(),
  check: vi.fn(),
  verify: vi.fn(),
}));

vi.mock('@/lib/db/prisma', () => ({
  prisma: { trackingItem: { create, findFirst: async () => null, findMany: async () => [] } },
}));
vi.mock('@/lib/services/tracking', () => ({ checkAndSaveTrackingItem: check }));
vi.mock('@/lib/services/usps', () => ({ checkTracking: verify }));

const chat = { id: 17, type: 'private', first_name: 'Tester' } as const;
const messages: { id: number; text: string; replyTo?: number }[] = [];
let bot: Telegraf;
let nextId = 1;

async function send(text: string) {
  const id = nextId++;
  await bot.handleUpdate({
    update_id: id,
    message: {
      message_id: id, date: 0, chat, text,
      from: { id: chat.id, is_bot: false, first_name: chat.first_name },
      entities: text.startsWith('/')
        ? [{ type: 'bot_command', offset: 0, length: text.split(/\s/)[0].length }]
        : [],
    },
  });
}

beforeAll(() => {
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  vi.stubEnv('TELEGRAM_CHAT_ID', String(chat.id));
  const launch = vi.spyOn(Telegraf.prototype, 'launch').mockResolvedValue();
  startBot();
  bot = launch.mock.contexts[0] as Telegraf;
  bot.botInfo = {
    id: 1, is_bot: true, first_name: 'Bot', username: 'testbot',
    can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false,
  };
  vi.spyOn(Telegram.prototype, 'sendMessage').mockImplementation(async (_chat, content, options) => {
    const text = typeof content === 'string' ? content : content.text;
    const id = nextId++;
    messages.push({ id, text, replyTo: options?.reply_parameters?.message_id });
    return { message_id: id, date: 0, chat, text, from: bot.botInfo! };
  });
});

beforeEach(() => {
  messages.length = 0;
  create.mockReset().mockImplementation(async ({ data }) => ({ id: data.trackingNumber, ...data }));
  check.mockReset().mockResolvedValue(null);
  verify.mockReset();
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('accepts a second package while the first lookup is pending and replies to each receipt', async () => {
  let finish!: (value: TrackingResult) => void;
  check.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await send('/add fedex 123456789012 Camera');
  const first = messages[0];
  await send('/add SPX123456');
  await send('n');
  const second = messages.find(m => m.text.includes('SPX123456') && m.text.includes('background'))!;
  await vi.waitFor(() => expect(messages.find(m => m.replyTo === second.id)?.text).toContain('No tracking events'));
  expect(messages.some(m => m.replyTo === first.id)).toBe(false);
  finish({ trackingNumber: '123456789012', summary: '', events: [
    { status: 'Delivered', detail: '', location: '', date: '', time: '' },
  ] });
  await vi.waitFor(() => expect(messages.find(m => m.replyTo === first.id)?.text).toContain('Delivered'));
});

it('releases the title session while international verification is pending', async () => {
  let finish!: (value: TrackingResult[]) => void;
  verify.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await send('/add AA123456789CN');
  await send('yes');
  await send('Gift');
  await send('/add 123456789012');
  finish([]);
  await vi.waitFor(() => expect(messages.some(m => m.text.includes('USPS did not return tracking data'))).toBe(true));
  await send('n');
  await vi.waitFor(() => expect(messages.some(m => m.text.includes('✅ Added'))).toBe(true));
  expect(create.mock.calls.map(([args]) => args.data.trackingNumber)).toEqual(['123456789012']);
});
