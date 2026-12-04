# Planer

Eigener Planer und Kalender (Artefakt, als Desktop-App installierbar): Google Kalender, Planer, Gmail.
Aufbau nach dem Vorbild von Morgen, eigenes Design.
Struktur-Entwurf: Pane-Sitzung Sonstiges, plans/planer-kalender/struktur.html

## Aufbau

- `index.html`: Seite mit Layout und Gestaltung: links die Navigation (Kalender, Planer, Mail, Einstellungen, einklappbar), rechts der Bereich; Termin-Details als schwebendes Fenster oder Schublade. Dunkel mit Akzent Violett als Standard, hell und die Akzente Blau und Magenta in den Einstellungen.
- `logo.svg`: App-Symbol (Favicon, Navigation, Symbol der Desktop-App).
- `src/app.js`: Kalender (Ansichten, Ziehen, Terminfenster mit Serien, Gästen, Erinnerung, Zusagen, Löschen mit Rückgängig, Fälligkeitsmarken), Bereiche, Befehlszeile und Rechtsklick, Verbindung „Google Calendar“ über `mcp`, App-Fenster über `desktop`.
- `src/zeit.js`: reine Logik (Zeitzone Europe/Berlin, Raster, Überlappungen, Ziehen, Ansichten), getestet in Node.
- `src/planer.js`: reine Planungs-Logik (Eingabezeile, feste Listen, Frames, freie Zeit, Planen über mehrere Tage mit Teilen und Pausen, Kennung `[planer:<id>]` in Zeitblöcken).
- `src/karten.js`: reine Logik der Karten (Pläne, Spalten, Gruppierungen, Filter, Zeitplan, Umzug aus Etappe 2, Wiederholungen).
- `src/speicher.js`: Karten, Pläne, Frames und Einstellungen privat über die Capability `db` (`data/users/<id>/planer`), ohne `db` nur im Arbeitsspeicher.
- Planer wie Microsoft Planner: `src/board.js` (Pläne, Board, Zeitblöcke, Befehle), `src/karte.js` (Kartendetails), `src/ansichten.js` (Raster, Zeitplan, Diagramme), `src/meintag.js` (Mein Tag, Meine Aufgaben, Tag planen), `src/einstellungen.js`, `src/dom.js`, `src/planer.css`.
- `src/befehle/`: Befehlszeile (Strg+K) und Rechtsklick-Menüs (Pane planer-befehle).
- `src/mail/`: Mail-Modul im Gmail-Aufbau (Pane planer-mail), in `app.js` per `import()` erst beim ersten Öffnen geladen (Taste G), Verbindung „Gmail“, KI über `sample`, Anhänge über `downloads`.
- `tests/`: `npm test` für die Logik (dazu `node --test src/mail/test/*.test.mjs src/befehle/test/logik.test.mjs`); `node tests/serve.mjs 8782` plus `node tests/browser-check.mjs <ordner>` für die Bedienprüfung mit ausgedachten Daten (`tests/mock-claude.js`).

## Veröffentlichen

Artefakt „Planer“ (claude-artifacts, privat). Veröffentlicht werden nur `index.html` und `src/**` (ohne Tests und Demo-Seiten).
Deklariert: `desktop`, `db`, `user`, `sample`, `downloads` und `mcp` mit „Google Calendar“ (7 Werkzeuge, mit `get_event` und `respond_to_event`) und „Gmail“ (mit `mark_thread_spam` und `unmark_thread_spam`). `download_gmail_attachment` ist für Seiten gesperrt; Anhänge holt das Mail-Modul über `get_message` mit `messageFormat: "RAW"` (bis etwa 4 MB, darüber Hinweis mit Link zu Gmail).
