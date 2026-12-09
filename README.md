# Planer

**A calendar, task planner and mail client in one dark workspace, built as a Claude artifact on top of Google Calendar and Gmail.**

![Planer: calendar week, My Day timeline and plan overview](docs/hero.png)

![Planer in action: command bar, My Day, board](docs/demo.gif)

<sub>Made-up sample data: an event created from the command bar, My Day, a card dragged on a board, the inbox and the overview.</sub>

The interface is in German. All screenshots use made-up sample data (see [`tests/showcase-daten.js`](tests/showcase-daten.js)).

## Features

### Calendar
![Calendar week view](docs/kalender.png)
A Google-Calendar-style week with day, 3-day, month and agenda views. You can drag events to move or resize them, and time blocks and due dates from the planner appear next to your events.

### Command bar (Ctrl+K)
![Command bar open over the calendar](docs/befehlszeile.png)
One search box for events, cards and commands. It also creates tasks and events from short input such as `Fr 10:30 Telefonat 30m`.

### Plans as boards
![Planner board of a plan](docs/board.png)
Plans work like Microsoft Planner: columns, labels, priorities, checklists, due dates and a timer per card, with grid, schedule and chart views.

### Overview
![Overview with project tiles](docs/uebersicht.png)
Active plans appear as large tiles with a progress ring, a weekly goal (hours or a number of cards), counts and the next card. Other plans appear as small tiles.

### My Day
![My Day timeline](docs/meintag.png)
Today as a timeline with events, time blocks, free gaps and a "now" line. Next to it are the current card with start/stop, done and later, the next items and the weekly goals.

### My Tasks
![My Tasks board by time](docs/aufgaben.png)
All open cards from every plan, sorted into Overdue, Today, Tomorrow, This week and Later. Dragging a card to another column sets its due date, and you can undo it.

### Mail
![Mail inbox](docs/mail.png)
A Gmail-style inbox with category tabs, colored labels, search and a reader. You can turn a mail into a card or an event. If the artifact may use Claude, it can also summarize threads and sort the inbox.

## How it works

- **Claude artifact.** Planer runs as an artifact on claude.ai and can also be installed as a desktop app. It has no server of its own and no build step: `index.html` plus plain ES modules in `src/`.
- **Google Calendar and Gmail** are reached through the claude.ai connectors (`mcp`). Planer reads and writes events and mail only through these connectors.
- **Your data.** Plans, cards and settings are stored privately in the artifact's storage (`db`, under `data/users/<id>/planer`). Without storage, they live only in memory until the page is closed.
- **Planner inbox.** Automated jobs cannot write to the artifact's storage, so they drop card requests as mails (one JSON object each) into the Gmail label `Planer/Eingang`. Planer picks them up on start and every 5 minutes while its window is visible, checks them strictly (subject prefix, a mail from you to yourself, https links only), creates the card and then moves the mail to the trash; invalid requests get the label `Planer/Fehler` and stay, and Settings show why. Existing cards are never changed. If Gmail refuses a step or wants your approval, Planer does not ask again on its own: it waits for the next start or for "Jetzt prüfen" in Settings (`src/postfach.js`).
- **Pure logic, separate from the DOM.** Time zones, the calendar grid, scheduling, cards, weekly goals, the My Day timeline, the time board, mail and command parsing are plain functions in `src/*.js` with Node tests.

## Project layout

| Path | What it holds |
| --- | --- |
| `index.html` | Layout, styles, artifact manifest |
| `src/app.js`, `src/zeit.js` | Calendar UI and its time logic (Europe/Berlin) |
| `src/board.js`, `src/karte.js`, `src/ansichten.js`, `src/karten.js` | Plans, board, card details, views, card logic |
| `src/meintag.js`, `src/tagstrahl.js`, `src/zeitboard.js` | My Day, My Tasks, overview |
| `src/planer.js`, `src/speicher.js` | Scheduling and storage |
| `src/postfach.js` | Planner inbox: card requests from Gmail |
| `src/befehle/` | Command bar and context menus |
| `src/mail/` | Mail module (loaded on first use) |
| `tests/` | Node tests, browser check, screenshot script |

## Tests

```sh
# Logic (Node 22 or newer, no dependencies)
node --test tests/*.test.mjs src/mail/test/*.test.mjs src/befehle/test/logik.test.mjs

# Browser check: the page with a fake window.claude (tests/mock-claude.js) in headless Chromium
node tests/serve.mjs 8781
node tests/browser-check.mjs out/check http://127.0.0.1:8781
```

The browser check runs Playwright's headless Chromium shell (set another path with `PRUEF_BROWSER`). It clicks and drags through all areas and saves screenshots to the output folder.

### Regenerating the screenshots

```sh
node tests/showcase.mjs
```

The script starts the test server on port 8795 and loads `/showcase.html`, which uses the sample data in `tests/showcase-daten.js` with the clock fixed at Wednesday, 9 December 2026, 11:40. It captures each view at 1440 × 900 (2× scale) and frames the captures with `tests/showcase-rahmen.html` into `docs/*.png`. `node tests/demo-gif.mjs` records the demo GIF the same way (port 8796, CDP screencast with a drawn pointer and key hints) and builds `docs/demo.gif` with two ffmpeg passes (`palettegen`, `paletteuse`); ffmpeg must be on the PATH.

## License

[MIT](LICENSE) © 2026 Yilcay Birinci
