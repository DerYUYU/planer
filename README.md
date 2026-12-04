# Planer

Eigener Planer und Kalender (Artefakt, als Desktop-App installierbar): Google Kalender, Planer, Gmail.
Aufbau nach dem Vorbild von Morgen, eigenes Design.
Struktur-Entwurf: Pane-Sitzung Sonstiges, plans/planer-kalender/struktur.html

## Aufbau

- `index.html`: Seite mit Layout und Gestaltung (Symbolleiste, Seitenleiste, Kalender, Detailbereich rechts).
- `src/app.js`: Bedienung, Verbindung „Google Calendar“ über die Capability `mcp`, Installation über `desktop`.
- `src/zeit.js`: reine Logik (Zeitzone Europe/Berlin, Raster, Überlappungen, Ziehen), getestet in Node.
- `src/mail/`: Mail-Modul (eigener Worker, Pane planer-mail), wird mit `mountMail(container, {...})` eingehängt.
- `tests/`: `npm test` für die Logik; `node tests/serve.mjs 8781` plus `node tests/browser-check.mjs <ordner>` für die Bedienprüfung mit ausgedachten Daten (`tests/mock-claude.js`).

## Veröffentlichen

Artefakt „Planer“ (claude-artifacts, privat). Veröffentlicht werden nur `index.html` und `src/**` (ohne Tests und Demo-Seiten).
