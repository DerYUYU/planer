import { test } from "node:test";
import assert from "node:assert/strict";
import * as z from "../src/zeit.js";

test("Tage rechnen über Monats- und Jahresgrenzen", () => {
  assert.equal(z.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(z.addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(z.diffDays("2026-03-28", "2026-03-30"), 2);
  assert.equal(z.weekday("2026-12-04"), 4); // Freitag
  assert.equal(z.weekStart("2026-12-06"), "2026-11-30"); // Sonntag gehört zur Woche ab Montag
  assert.equal(z.addMonths("2026-12-15", 1), "2027-01-01");
  assert.equal(z.addMonths("2026-01-31", -1), "2025-12-01");
});

test("Kalenderwochen nach ISO", () => {
  assert.equal(z.isoWeek("2026-12-04"), 49);
  assert.equal(z.isoWeek("2026-01-01"), 1);
  assert.equal(z.isoWeek("2027-01-01"), 53); // 2026 hat 53 Wochen
  assert.equal(z.isoWeek("2027-01-04"), 1);
  assert.equal(z.isoWeek("2021-01-03"), 53);
});

test("Berliner Wanduhr unabhängig von der Zone des Rechners", () => {
  const winter = Date.parse("2026-12-04T15:30:00+01:00");
  assert.equal(z.dayKey(winter), "2026-12-04");
  assert.equal(z.wallMinutes(winter), 15 * 60 + 30);
  assert.equal(z.offsetMin(winter), 60);
  const sommer = Date.parse("2026-07-01T23:30:00+02:00");
  assert.equal(z.dayKey(sommer), "2026-07-01");
  assert.equal(z.offsetMin(sommer), 120);
  assert.equal(z.wallToMs("2026-12-04", 15 * 60 + 30), winter);
  assert.equal(z.wallToMs("2026-07-01", 23 * 60 + 30), sommer);
  assert.equal(z.isoLocal(winter), "2026-12-04T15:30:00");
  // Termin aus Amsterdam-Zeitzone (gleiche Regeln) bleibt gleich
  assert.equal(z.hhmm(Date.parse("2026-12-06T18:00:00+01:00")), "18:00");
});

test("Sommerzeit: Umstellung im März und Oktober 2026", () => {
  // 29.03.2026: 02:00 -> 03:00, der Tag hat 23 Stunden
  const a = z.wallToMs("2026-03-29", 0), b = z.wallToMs("2026-03-30", 0);
  assert.equal((b - a) / 36e5, 23);
  assert.equal(z.isoLocal(z.wallToMs("2026-03-29", 3 * 60)), "2026-03-29T03:00:00");
  assert.equal(z.isoLocal(z.wallToMs("2026-03-29", 1 * 60 + 45)), "2026-03-29T01:45:00");
  // 25.10.2026: 03:00 -> 02:00, der Tag hat 25 Stunden
  const c = z.wallToMs("2026-10-25", 0), d = z.wallToMs("2026-10-26", 0);
  assert.equal((d - c) / 36e5, 25);
  // Verschieben über die Umstellung: 10:00 bleibt 10:00 Wanduhr, Dauer bleibt
  const e = z.normEvent({ id: "x", start: { dateTime: "2026-03-28T10:00:00+01:00" }, end: { dateTime: "2026-03-28T11:30:00+01:00" } }, "k");
  const m = z.moveTimed(e, 1, 0);
  assert.equal(z.isoLocal(m.startMs), "2026-03-29T10:00:00");
  assert.equal(z.isoLocal(m.endMs), "2026-03-29T11:30:00");
  assert.equal(m.endMs - m.startMs, 90 * 6e4);
});

test("Termine normalisieren: ganztägig, zeitgebunden, mehrtägig", () => {
  const ft = z.normEvent({ id: "f", summary: "Heiligabend", start: { date: "2026-12-24" }, end: { date: "2026-12-25" } }, "fei");
  assert.equal(ft.allDay, true);
  assert.equal(ft.top, true);
  assert.equal(ft.startKey, "2026-12-24");
  assert.equal(ft.endKey, "2026-12-25");
  const t = z.normEvent({ id: "t", summary: "Call", start: { dateTime: "2026-12-04T15:30:00+01:00" }, end: { dateTime: "2026-12-04T16:00:00+01:00" } }, "p");
  assert.equal(t.top, false);
  assert.equal(t.startKey, "2026-12-04");
  assert.equal(t.endKey, "2026-12-05");
  assert.equal(t.key, "p|t");
  const nacht = z.normEvent({ id: "n", start: { dateTime: "2026-12-04T22:00:00+01:00" }, end: { dateTime: "2026-12-05T02:00:00+01:00" } }, "p");
  assert.deepEqual(z.daySegment(nacht, "2026-12-04"), { from: 22 * 60, to: 1440 });
  assert.deepEqual(z.daySegment(nacht, "2026-12-05"), { from: 0, to: 120 });
  assert.equal(z.daySegment(nacht, "2026-12-06"), null);
  const lang = z.normEvent({ id: "l", start: { dateTime: "2026-12-04T10:00:00+01:00" }, end: { dateTime: "2026-12-06T10:00:00+01:00" } }, "p");
  assert.equal(lang.top, true); // 24 Stunden und mehr: oben
  const null0 = z.normEvent({ id: "0", start: { dateTime: "2026-12-04T09:00:00+01:00" }, end: { dateTime: "2026-12-04T09:00:00+01:00" } }, "p");
  assert.deepEqual(z.daySegment(null0, "2026-12-04"), { from: 540, to: 540 });
  const mitternacht = z.normEvent({ id: "m", start: { dateTime: "2026-12-04T23:00:00+01:00" }, end: { dateTime: "2026-12-05T00:00:00+01:00" } }, "p");
  assert.equal(mitternacht.endKey, "2026-12-05");
  assert.equal(z.daySegment(mitternacht, "2026-12-05"), null);
});

test("Überlappungen: Spalten wie in Google Kalender", () => {
  const r = z.layoutColumns([
    { id: "a", from: 540, to: 600 },
    { id: "b", from: 570, to: 630 },
    { id: "c", from: 600, to: 660 },
    { id: "d", from: 720, to: 780 },
  ]);
  assert.deepEqual(r.get("a"), { col: 0, cols: 2, span: 1 });
  assert.deepEqual(r.get("b"), { col: 1, cols: 2, span: 1 });
  assert.deepEqual(r.get("c"), { col: 0, cols: 2, span: 1 });
  assert.deepEqual(r.get("d"), { col: 0, cols: 1, span: 1 });
  // drei gleichzeitig, der dritte endet früh: der erste darf nicht breiter werden
  const s = z.layoutColumns([
    { id: "x", from: 0, to: 120 }, { id: "y", from: 0, to: 60 }, { id: "w", from: 60, to: 120 }, { id: "v", from: 0, to: 30 },
  ]);
  assert.equal(s.get("x").cols, 3);
  // Spalte rechts frei: Termin wird breiter
  const t = z.layoutColumns([
    { id: "p", from: 0, to: 120 }, { id: "q", from: 0, to: 30 }, { id: "r", from: 0, to: 30 }, { id: "u", from: 60, to: 90 },
  ]);
  assert.equal(t.get("u").cols, 3);
  assert.equal(t.get("u").span, 2);
});

test("Kurze Termine hintereinander stehen untereinander in einer Spalte", () => {
  const all1 = (r) => [...r.values()].every((v) => v.col === 0 && v.cols === 1 && v.span === 1);
  const fuenf = Array.from({ length: 28 }, (_, i) => ({ id: "f" + i, from: 840 + 5 * i, to: 845 + 5 * i }));
  assert.ok(all1(z.layoutColumns(fuenf)), "28 × 5 Minuten");
  const fuenfzehn = Array.from({ length: 28 }, (_, i) => ({ id: "q" + i, from: 840 + 15 * i, to: 855 + 15 * i }));
  assert.ok(all1(z.layoutColumns(fuenfzehn)), "28 × 15 Minuten");
  assert.ok(all1(z.layoutColumns([{ id: "k1", from: 600, to: 605 }, { id: "k2", from: 610, to: 615 }])), "mit Lücke");
  // echte Überschneidung: zwei Spalten
  const u = z.layoutColumns([{ id: "a", from: 600, to: 615 }, { id: "b", from: 610, to: 625 }]);
  assert.deepEqual([u.get("a"), u.get("b")], [{ col: 0, cols: 2, span: 1 }, { col: 1, cols: 2, span: 1 }]);
  // Mischfall: langer Termin links, kurze hintereinander alle in der zweiten Spalte, danach wieder volle Breite
  const m = z.layoutColumns([
    { id: "lang", from: 840, to: 900 }, { id: "s1", from: 840, to: 845 }, { id: "s2", from: 845, to: 850 }, { id: "s3", from: 850, to: 865 },
    { id: "s4", from: 865, to: 880 }, { id: "nach", from: 900, to: 905 }, { id: "nach2", from: 905, to: 920 },
  ]);
  assert.deepEqual(m.get("lang"), { col: 0, cols: 2, span: 1 });
  for (const id of ["s1", "s2", "s3", "s4"]) assert.deepEqual(m.get(id), { col: 1, cols: 2, span: 1 }, id);
  for (const id of ["nach", "nach2"]) assert.deepEqual(m.get(id), { col: 0, cols: 1, span: 1 }, id);
});

test("Bahnen für mehrtägige Balken", () => {
  const r = z.packLanes([
    { id: "a", from: 0, to: 2 }, { id: "b", from: 1, to: 1 }, { id: "c", from: 3, to: 4 }, { id: "d", from: 2, to: 3 },
  ]);
  assert.equal(r.get("a"), 0);
  assert.equal(r.get("b"), 1);
  assert.equal(r.get("c"), 0);
  assert.equal(r.get("d"), 1);
});

test("Ziehen: Bereich, Größe ändern, Eingaben für Google", () => {
  assert.deepEqual(z.dragRange(545, 610), { from: 540, to: 615 });
  assert.deepEqual(z.dragRange(610, 545), { from: 540, to: 615 });
  assert.deepEqual(z.dragRange(600, 602), { from: 600, to: 615 });
  assert.deepEqual(z.dragRange(1430, 1450), { from: 1425, to: 1440 });
  const e = z.normEvent({ id: "e", start: { dateTime: "2026-12-04T09:00:00+01:00" }, end: { dateTime: "2026-12-04T10:00:00+01:00" } }, "p");
  const r = z.resizeTimed(e, "2026-12-04", 9 * 60);
  assert.equal(r.endMs - r.startMs, 15 * 6e4); // nie kürzer als 15 Minuten
  const r2 = z.resizeTimed(e, "2026-12-04", 11 * 60 + 30);
  assert.deepEqual(z.timedInput(r2.startMs, r2.endMs), { startTime: "2026-12-04T09:00:00", endTime: "2026-12-04T11:30:00", timeZone: "Europe/Berlin" });
  const m = z.moveTimed(e, -1, 23 * 60); // auf den Vortag, dann 23 Stunden später = gleicher Tag 08:00
  assert.equal(z.isoLocal(m.startMs), "2026-12-04T08:00:00");
  const ueber = z.moveTimed(e, 0, 15 * 60); // über Mitternacht hinaus
  assert.equal(z.isoLocal(ueber.startMs), "2026-12-05T00:00:00");
  const ad = z.normEvent({ id: "g", start: { date: "2026-12-24" }, end: { date: "2026-12-26" } }, "p");
  assert.deepEqual(z.moveAllDay(ad, 2), { startKey: "2026-12-26", endKey: "2026-12-28" });
  assert.deepEqual(z.allDayInput("2026-12-24", "2026-12-26"), { startTime: "2026-12-24T00:00:00", endTime: "2026-12-26T00:00:00", timeZone: "Europe/Berlin", allDay: true });
});

test("Sichtbereich je Ansicht", () => {
  assert.deepEqual(z.viewRange("woche", "2026-12-04"), { from: "2026-11-30", days: 7 });
  assert.deepEqual(z.viewRange("tag", "2026-12-04"), { from: "2026-12-04", days: 1 });
  assert.deepEqual(z.viewRange("monat", "2026-12-04"), { from: "2026-11-30", days: 42 });
  assert.deepEqual(z.viewRange("t3", "2026-12-04"), { from: "2026-12-04", days: 3 });
  assert.deepEqual(z.viewRange("agenda", "2026-12-04"), { from: "2026-12-04", days: 14 });
  assert.deepEqual(z.viewRange("monat", "2027-02-10"), { from: "2027-02-01", days: 42 });
});

test("Zoomstufen: nächste, vorige, Grenzen, Wiederherstellen", () => {
  assert.equal(z.zoomStufe(100, 1), 130);
  assert.equal(z.zoomStufe(100, -1), 80);
  assert.equal(z.zoomStufe(160, 1), 160);
  assert.equal(z.zoomStufe(40, -1), 40);
  assert.equal(z.zoomStufe(100, 0), 100);
  assert.equal(z.zoomStufe(77, 1), 130); // unbekannt: vom Standard aus
  assert.equal(z.zoomAusPref({ zoom: 60 }), 60);
  assert.equal(z.zoomAusPref({ zoom: 75 }), 100);
  assert.equal(z.zoomAusPref({}), 100);
  assert.equal(z.zoomAusPref(undefined), 100);
});

test("Tagesgrenze für Nachtarbeit: vor dem Tagesbeginn zählt der Vortag", () => {
  const at = (key, hhmm) => { const [h, m] = hhmm.split(":").map(Number); return z.wallToMs(key, h * 60 + m); };
  assert.equal(z.planDayKey(at("2026-12-06", "01:30")), "2026-12-06"); // Standard Mitternacht
  assert.equal(z.planDayKey(at("2026-12-06", "01:30"), 240), "2026-12-05");
  assert.equal(z.planDayKey(at("2026-12-06", "03:59"), 240), "2026-12-05");
  assert.equal(z.planDayKey(at("2026-12-06", "04:00"), 240), "2026-12-06");
  assert.equal(z.planDayKey(at("2027-01-01", "02:00"), 240), "2026-12-31"); // über die Jahresgrenze
  assert.equal(z.planDayKey(at("2026-12-06", "01:30"), 9999), "2026-12-05"); // höchstens 06:00
  assert.equal(z.planDayKey(at("2026-12-06", "07:00"), 9999), "2026-12-06");
  const b = z.planDayBounds("2026-12-05", 240);
  assert.equal(z.isoLocal(b.startMs), "2026-12-05T04:00:00");
  assert.equal(z.isoLocal(b.endMs), "2026-12-06T04:00:00");
  assert.equal(z.planDayBounds("2026-12-05").startMs, z.wallToMs("2026-12-05", 0));
  const s = z.planDayBounds("2026-03-28", 240); // Umstellung auf Sommerzeit in der Nacht: 23 Stunden
  assert.equal((s.endMs - s.startMs) / 36e5, 23);
});
