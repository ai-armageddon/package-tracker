# Package Tracker

[![CI](https://github.com/ai-armageddon/package-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/ai-armageddon/package-tracker/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

Track USPS, FedEx, UPS, UniUni, Yanwen, and SpeedX packages — get Telegram notifications when status changes. No API keys required.

## Features

- Track USPS, FedEx, UPS, UniUni, Yanwen, and SpeedX packages via web UI or Telegram bot
- Auto-detect carrier from tracking number format, including common UPS formats like `1Z...`, `T` + 10 digits, 9 digits, and 12 digits
- Automatic status checks on a configurable interval (default: 15 min)
- Telegram notifications only when a package's status actually changes — no duplicate pings
- Fuzzy matching on commands (`/lsit` → suggests `/list`) and tracking numbers/names
- Clickable tracking numbers in Telegram — tap to open the carrier's tracking page
- Web UI with carrier-specific gradient cards, status history timeline, and direct tracking links
- Pause/resume individual packages, edit titles, inline notes

## Quick Start

### Prerequisites

- Node.js 22+
- PostgreSQL
- [Telegram Bot Token](https://t.me/botfather)

### Setup

```bash
git clone https://github.com/ai-armageddon/package-tracker.git
cd package-tracker
npm install

# Create database
createdb package_tracker

# Configure
cp .env.example .env
# Fill in: DATABASE_URL, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID

# Setup database
npx prisma db push

# Find your Telegram chat ID: message your bot once, then open
#   https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/getUpdates
# and copy the "chat" -> "id" value into TELEGRAM_CHAT_ID in .env

# Start
npm run dev
```

Open http://localhost:3000 for the web UI, or message your bot on Telegram.

## Telegram Bot Commands

| Command | Description |
|---|---|
| `/list` | List all packages with index, status, carrier, and clickable tracking numbers |
| `/add <tracking> [title]` | Add a package (auto-detects carrier by format) |
| `/add usps\|fedex\|ups\|uniuni\|yanwen\|speedx <tracking> [title]` | Add with explicit carrier |
| `/addbatch` | Add one package per line using `[carrier] <tracking> [title]` |
| `/edit [number or tracking]` | Change a package title (shows package list if no arg) |
| `/status <number or tracking>` | Get detailed status + recent history |
| `/remove <number or tracking>` | Remove a package |
| `/pause <number or tracking>` | Pause tracking for a package |
| `/resume <number or tracking>` | Resume tracking for a package |
| `/check` | Force check all packages now + auto-list results |

Use numbers from `/list` (e.g. `/status 1`) or partial names — fuzzy matching finds the closest match if you mistype.

## Environment Variables

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `TELEGRAM_BOT_TOKEN` | Telegram bot token from BotFather |
| `TELEGRAM_CHAT_ID` | Your Telegram chat ID |
| `PACKAGE_TRACKER_USERNAME` | Web UI username (default: `admin`) |
| `PACKAGE_TRACKER_PASSWORD` | Web UI password (default: `pass`) |
| `PACKAGE_TRACKER_SESSION_SECRET` | Secret used to sign the login cookie; set a long random value in production |
| `CHECK_INTERVAL_MINUTES` | Status check interval (default: 15) |
| `RUN_INITIAL_TRACKING_CHECK` | Set to `true` to check packages immediately on app startup; defaults to `false` |
| `FEDEX_BROWSER_MODE` | `headless` for server-safe checks, or `headful` for local debugging/virtual displays |
| `FEDEX_HEADFUL_FALLBACK` | Set to `true` to retry suspicious headless FedEx responses in visible-browser mode |
| `UPS_CHROME_PATH` | Optional path to an installed Chrome binary; UPS auto-detects common local Chrome paths |
| `UPS_BROWSER_MODE` | `headless` by default, or `headful` for local UPS debugging |
| `UPS_BROWSER_USER_DATA_DIR` | Optional Chrome profile directory for UPS checks; blank uses a temporary profile |
| `UNIUNI_CHROME_PATH` | Optional path to Chrome for UniUni checks; blank uses Puppeteer's detected browser |
| `UNIUNI_BROWSER_MODE` | `headless` by default, or `headful` for local UniUni debugging |

## How Tracking Works

No external API keys needed. The app uses Puppeteer with a stealth plugin to render carrier tracking pages like a real browser, then extracts status, location, and timeline events from the page. A 3-second cooldown between requests avoids triggering bot detection. FedEx headless checks are server-safe, but FedEx/Akamai may block them; local debugging can use `FEDEX_BROWSER_MODE=headful`, or a server can run headful Chromium under a virtual display such as Xvfb. UPS checks prefer an installed Chrome binary because UPS can reject bundled automation Chromium. UniUni checks capture the structured tracking response requested by its official tracking page. Yanwen checks call the same JSON endpoint its official tracking page uses directly, without launching a browser, batching up to 30 numbers per request. SpeedX checks read the timeline directly from the public tracking page. Each browser-based check opens Chrome once per carrier, processes all packages, then closes — keeping resource usage low.

## Supported Carriers

| Carrier | Tracking Number Format | Tracking URL |
|---|---|---|
| USPS | 20–22 digits | tools.usps.com |
| FedEx | 12+ digits or DT+12 digits | fedex.com |
| UPS | 1Z + 16 letters/digits, T + 10 digits, 9 digits, 12 digits, 18 digits, or MI package IDs | ups.com |
| UniUni | Commonly UUS + letters/digits; explicit selection accepts 8–40 letters/digits | uniuni.com |
| Yanwen | Commonly YWE + letters/digits; explicit selection accepts 8–40 letters/digits | yanwenexpress.com |
| SpeedX | SPX followed by letters or digits | tracking.speedx.io |

## UPS Support

UPS tracking is now built into the app and works the same way as USPS and FedEx in both the web UI and Telegram bot.

- Auto-detects common UPS formats, including `1Z...`, `T` + 10 digits, 9 digits, 12 digits, 18 digits, and `MI` package IDs
- Supports explicit carrier selection with `/add ups <tracking> [title]`
- Opens the official UPS tracking page for clickable links and package details

## UniUni Support

- Auto-detects tracking numbers that begin with `UUS`
- Supports explicit carrier selection with `/add uniuni <tracking> [title]`
- Captures status, location, date, time, and tracking history from UniUni's official tracking page

## Yanwen Support

- Auto-detects tracking numbers that begin with `YWE`
- Supports explicit carrier selection with `/add yanwen <tracking> [title]` for other Yanwen formats
- Captures status, location, date, time, and tracking history from Yanwen Express's official tracking endpoint, with event times shown in each event's local time zone

## SpeedX Support

Enter an `SPX` tracking number in the web UI or use `/add speedx <tracking> [title]` in Telegram. Both the web UI and Telegram auto-detect SpeedX when you enter the tracking number alone.

Manual and scheduled checks retrieve scan history from the public tracking page, including each scan’s status, location, and local time. SpeedX requires no API key or browser setup.

## Development

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server: web UI, API, the scheduled checker, and the Telegram bot |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` | `tsc --noEmit` over the app and the tests |
| `npm test` | Run the Vitest suite once (`npm run test:watch` for watch mode) |
| `npm run db:push` / `npm run db:migrate` / `npm run db:studio` | Prisma schema sync, migrations, and data browser |

### Tests

Each carrier integration is split in two. `src/lib/services/<carrier>.ts` drives Puppeteer (or `fetch` for Yanwen and SpeedX) and captures the page text or JSON; `src/lib/services/parsers/<carrier>.ts` turns that capture into the shared `TrackingResult` model. The parsers have no browser dependency, so the suite in `tests/` runs them against fixtures in `tests/fixtures/` that cover delivered, in-transit, pre-shipment, summary-only, not-found, outage, and anti-bot pages.

The same suite covers carrier auto-detection and validation, bulk import parsing, Telegram command parsing and message formatting, the status-change rules that decide when a notification is sent, and the web UI's import helpers. Nothing in it touches the network or a database.

CI runs typecheck, tests, and `next build` on Node 22 and 24 for every push and pull request.

### Project layout

```
src/app/               Next.js routes: web UI, /api/trackings, read-only /api/v1, auth
src/components/home/   Home page pieces: add form, bulk import panel and hook, package cards
src/jobs/              Scheduled tracking check and the status-change rules it applies
src/lib/services/      Carrier scrapers, parsers/, carrier detection, Telegram bot, bulk import parsing
prisma/                Database schema
tests/                 Vitest suites and carrier fixtures
docs/decisions/        Architecture decision records
```

## Tech Stack

- Next.js 14 + TypeScript + Tailwind CSS
- Prisma + PostgreSQL
- Puppeteer + Stealth plugin (carrier page scraping)
- Telegraf (Telegram bot)
- Vitest (unit tests; no browser or database needed)

## License

[MIT](LICENSE)
