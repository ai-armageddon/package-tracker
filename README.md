# Package Tracker

Track USPS, FedEx, UPS, UniUni, and Yanwen packages — get Telegram notifications when status changes. No API keys required.

## Features

- Track USPS, FedEx, UPS, UniUni, and Yanwen packages via web UI or Telegram bot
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

# Find your Telegram chat ID (send any message to your bot first)
./find-chat.sh
# Copy the chat ID into TELEGRAM_CHAT_ID in .env

# Start
npm run dev
```

Open http://localhost:3000 for the web UI, or message your bot on Telegram.

## Telegram Bot Commands

| Command | Description |
|---|---|
| `/list` | List all packages with index, status, carrier, and clickable tracking numbers |
| `/add <tracking> [title]` | Add a package (auto-detects carrier by format) |
| `/add usps\|fedex\|ups\|uniuni\|yanwen <tracking> [title]` | Add with explicit carrier |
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

No external API keys needed. The app uses Puppeteer with a stealth plugin to render carrier tracking pages like a real browser, then extracts status, location, and timeline events from the page. A 3-second cooldown between requests avoids triggering bot detection. FedEx headless checks are server-safe, but FedEx/Akamai may block them; local debugging can use `FEDEX_BROWSER_MODE=headful`, or a server can run headful Chromium under a virtual display such as Xvfb. UPS checks prefer an installed Chrome binary because UPS can reject bundled automation Chromium. UniUni checks capture the structured tracking response requested by its official tracking page. Yanwen checks call the same JSON endpoint its official tracking page uses directly, without launching a browser, batching up to 30 numbers per request. Each browser-based check opens Chrome once per carrier, processes all packages, then closes — keeping resource usage low.

## Supported Carriers

| Carrier | Tracking Number Format | Tracking URL |
|---|---|---|
| USPS | 20–22 digits | tools.usps.com |
| FedEx | 12+ digits or DT+12 digits | fedex.com |
| UPS | 1Z + 16 letters/digits, T + 10 digits, 9 digits, 12 digits, 18 digits, or MI package IDs | ups.com |
| UniUni | Commonly UUS + letters/digits; explicit selection accepts 8–40 letters/digits | uniuni.com |
| Yanwen | Commonly YWE + letters/digits; explicit selection accepts 8–40 letters/digits | yanwenexpress.com |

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

## Tech Stack

- Next.js 14 + TypeScript + Tailwind CSS
- Prisma + PostgreSQL
- Puppeteer + Stealth plugin (carrier page scraping)
- Telegraf (Telegram bot)
