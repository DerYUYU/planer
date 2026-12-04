# Planer

Eigener Planer und Kalender (Artefakt, als Desktop-App installierbar): Google Kalender, Planer, Gmail.
Aufbau nach dem Vorbild von Morgen, eigenes Design.
Struktur-Entwurf: Pane-Sitzung Sonstiges, plans/planer-kalender/struktur.html

## Aufbau

- `index.html`: Seite mit Layout und Gestaltung (Symbolleiste, Seitenleiste, Kalender; Details als schwebendes Fenster oder Schublade, Kürzel auf Taste ?). Dunkel mit Akzent Violett als Standard, hell und die Akzente Blau und Magenta in den Einstellungen.
- `logo.svg`: App-Symbol (Favicon, Navigation, Symbol der Desktop-App).
- `src/app.js`: Bedienung, Verbindung „Google Calendar“ über die Capability `mcp`, Installation über `desktop`.
- `src/zeit.js`: reine Logik (Zeitzone Europe/Berlin, Raster, Überlappungen, Ziehen, Ansichten), getestet in Node.
- `src/planer.js`: reine Planer-Logik (Eingabezeile, feste Listen, Frames, freie Zeit, automatisch einplanen, Kennung `[planer:<id>]` in Zeitblöcken).
- `src/speicher.js`: Aufgaben, Listen, Frames und Einstellungen privat über die Capability `db` (`data/users/<id>/planer`), ohne `db` nur im Arbeitsspeicher.
- `src/aufgaben.js`: Aufgabenleiste, Zeitblöcke, „Tag planen“, Frames und Einstellungen.
- `src/mail/`: Mail-Modul (Pane planer-mail), in `app.js` per `import()` erst beim ersten Öffnen geladen (Taste G), Verbindung „Gmail“ und KI über `sample`.
- `tests/`: `npm test` für die Logik (`node --test src/mail/test/*.test.mjs` für das Mail-Modul); `node tests/serve.mjs 8782` plus `node tests/browser-check.mjs <ordner>` für die Bedienprüfung mit ausgedachten Daten (`tests/mock-claude.js`).

## Veröffentlichen

Artefakt „Planer“ (claude-artifacts, privat). Veröffentlicht werden nur `index.html` und `src/**` (ohne Tests und Demo-Seiten).
Deklariert: `desktop`, `db`, `user`, `sample` und `mcp` mit „Google Calendar“ (5 Werkzeuge) und „Gmail“ (14 Werkzeuge). `download_gmail_attachment` ist für Seiten gesperrt; Anhänge holt das Mail-Modul über `get_message` mit `messageFormat: "RAW"` (bis etwa 4 MB, darüber Hinweis mit Link zu Gmail).
