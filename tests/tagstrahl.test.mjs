import { test } from "node:test";
import assert from "node:assert/strict";
import * as t from "../src/tagstrahl.js";

const M = 6e4, H = 60 * M;
const D = Date.UTC(2026, 11, 6); // Tagesbeginn (beliebiger fester Zeitpunkt)
const at = (h, m = 0) => D + h * H + m * M;
const win = { dayStartMs: D, dayEndMs: D + 24 * H, workStartMs: at(8), workEndMs: at(22) };

test("Raster: mindestens Planungszeit, sonst erster bis letzter Eintrag auf halbe Stunden", () => {
  assert.deepEqual(t.dayWindow([], win), { fromMs: at(8), toMs: at(22) });
  assert.deepEqual(t.dayWindow([{ startMs: at(6, 40), endMs: at(7, 10) }, { startMs: at(22, 5), endMs: at(23, 10) }], win), { fromMs: at(6, 30), toMs: at(23, 30) });
  // über Mitternacht hinaus begrenzt, andere Tage zählen nicht
  assert.deepEqual(t.dayWindow([{ startMs: at(23), endMs: at(26) }, { startMs: at(-5), endMs: at(-4) }], win), { fromMs: at(8), toMs: D + 24 * H });
});

test("Raster: volle Stunden im Bereich", () => {
  assert.deepEqual(t.hourMarks(at(12, 30), at(15), D), [at(13), at(14), at(15)]);
});

test("Blocklage: Höhe proportional, Mindesthöhe, Überlappung nebeneinander", () => {
  const xs = t.layoutDay([
    { id: "a", startMs: at(13), endMs: at(14) },
    { id: "b", startMs: at(13, 30), endMs: at(14, 30) },
    { id: "c", startMs: at(15), endMs: at(15, 5) },
    { id: "weg", startMs: at(3), endMs: at(4) },
  ], { fromMs: at(12), toMs: at(18), pxPerMin: 1.2, minPx: 16 });
  assert.deepEqual(xs.map((x) => [x.id, x.top, x.height, x.lane, x.lanes, x.min]), [
    ["a", 72, 72, 0, 2, 60], ["b", 108, 72, 1, 2, 60], ["c", 216, 16, 0, 1, 5]]);
  // abgeschnitten am Rand
  const [y] = t.layoutDay([{ startMs: at(11), endMs: at(12, 30) }], { fromMs: at(12), toMs: at(18), pxPerMin: 1 });
  assert.deepEqual([y.top, y.height, y.min], [0, 30, 30]);
  // nacheinander statt nebeneinander
  assert.deepEqual(t.layoutDay([{ startMs: at(9), endMs: at(10) }, { startMs: at(10), endMs: at(11) }], { fromMs: at(8), toMs: at(12), pxPerMin: 1 }).map((x) => x.lanes), [1, 1]);
});

test("Lücken: nur ab 30 Minuten, Überlappungen zusammengefasst", () => {
  const g = t.freeGaps([{ startMs: at(13), endMs: at(14) }, { startMs: at(13, 30), endMs: at(15) }, { startMs: at(15, 20), endMs: at(16) }], { fromMs: at(12), toMs: at(18) });
  assert.deepEqual(g.map((x) => [x.startMs, x.endMs, x.min]), [[at(12), at(13), 60], [at(16), at(18), 120]]);
  assert.deepEqual(t.freeGaps([], { fromMs: at(8), toMs: at(8, 20) }), []);
  assert.equal(t.gapLabel(60), "frei · 1 Std");
  assert.equal(t.gapLabel(90), "frei · 1 Std 30 Min");
  assert.equal(t.gapLabel(45), "frei · 45 Min");
});

test("Jetzt dran: laufender Timer oben, dann laufender Block, dann Fokus-Reihenfolge; ohne heute Als Erstes", () => {
  const blocks = [{ id: "b1", startMs: at(14), endMs: at(15) }, { id: "b2", startMs: at(15, 30), endMs: at(16) }, { id: "fertig", startMs: at(14), endMs: at(15), done: true }];
  const q = t.heroQueue({ blocks, runningId: "tm", queueIds: ["b1", "x", "tm", "zu"], nowMs: at(14, 35), isOpen: (id) => id !== "zu" });
  assert.deepEqual(q, [{ id: "tm", kind: "laeuft", untilMs: null, run: true }, { id: "b1", kind: "jetzt", untilMs: at(15) }, { id: "x", kind: "next", untilMs: null }]);
  // läuft der Timer der Karte im laufenden Block, bleibt „bis …“ erhalten
  assert.deepEqual(t.heroQueue({ blocks, runningId: "b1", queueIds: ["x"], nowMs: at(14, 35) })[0], { id: "b1", kind: "jetzt", untilMs: at(15), run: true });
  // erledigte laufende Karte zählt nicht
  assert.equal(t.heroQueue({ blocks, runningId: "zu", queueIds: [], nowMs: at(14, 35), isOpen: (id) => id !== "zu" })[0].id, "b1");
  assert.deepEqual(t.heroQueue({ blocks, queueIds: ["x"], nowMs: at(13) }).map((x) => [x.id, x.kind]), [["x", "next"]]);
  assert.deepEqual(t.heroQueue({ blocks, runningId: "tm", queueIds: ["x", "b1"], nowMs: at(14, 35), isToday: false }).map((x) => [x.id, x.kind]), [["b1", "first"], ["b2", "first"], ["x", "first"]]);
});

test("Später: nächster nicht übersprungener Eintrag, am Ende wieder von vorn", () => {
  const l = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(t.pickHero(l, []), { item: { id: "a" }, reset: false });
  assert.deepEqual(t.pickHero(l, ["a"]), { item: { id: "b" }, reset: false });
  assert.deepEqual(t.pickHero(l, ["a", "b"]), { item: { id: "a" }, reset: true });
  assert.deepEqual(t.pickHero([], ["a"]), { item: null, reset: false });
});

test("Später überspringt die Karte mit laufendem Timer nicht", () => {
  const l = [{ id: "a", run: true }, { id: "b" }];
  assert.deepEqual(t.pickHero(l, ["a"]), { item: l[0], reset: false });
  assert.deepEqual(t.pickHero(l, ["a", "b"]), { item: l[0], reset: false });
});

test("Uhr in der Navigation: laufende Karte mit Zeit, sonst nichts", () => {
  const ct = (ms) => String(Math.floor(ms / 1000));
  assert.equal(t.navClock([], at(10), ct), null);
  assert.equal(t.navClock([{ id: "a", runningSince: null }, { id: "b", runningSince: at(9), done: true }, { id: "c", runningSince: "x" }], at(10), ct), null);
  assert.deepEqual(t.navClock([{ id: "a" }, { id: "b", title: "Bericht", runningSince: at(9, 59) }], at(10), ct), { id: "b", title: "Bericht", ms: 60000, text: "60", label: "Timer läuft: Bericht · 60" });
  assert.equal(t.navClock([{ id: "c", title: "", runningSince: at(11) }], at(10), ct).ms, 0);
  assert.equal(t.navClock([{ id: "c", runningSince: at(9) }], at(10), ct).title, "(Ohne Titel)");
});

test("Als Nächstes: Blöcke nach Uhrzeit, dann Termine, höchstens drei, ohne Vorbei und ohne Jetzt-dran-Karte", () => {
  const r = t.nextUp({
    blocks: [{ id: "k2", startMs: at(16), endMs: at(17) }, { id: "k1", startMs: at(15, 30), endMs: at(15, 45) }, { id: "alt", startMs: at(9), endMs: at(10) }, { id: "hero", startMs: at(15), endMs: at(16) }, { id: "k1", startMs: at(18), endMs: at(19) }, { id: "z", startMs: at(17), endMs: at(18), done: true }],
    events: [{ title: "Training", startMs: at(15), endMs: at(16) }, { title: "Später", startMs: at(20), endMs: at(21) }],
    nowMs: at(14, 35), excludeId: "hero" });
  assert.deepEqual(r.map((x) => x.id || x.title), ["k1", "k2", "Training"]);
  assert.deepEqual(r.map((x) => x.kind), ["block", "block", "event"]);
});

test("Fokus: geplantes Ende aus laufendem Block, sonst aus der restlichen Dauer", () => {
  assert.equal(t.focusPlanEnd({ nowMs: at(14), block: { startMs: at(13, 30), endMs: at(14, 45) }, durMin: 120 }), at(14, 45));
  // Block noch nicht begonnen: zählt die Dauer
  assert.equal(t.focusPlanEnd({ nowMs: at(14), block: { startMs: at(16), endMs: at(17) }, durMin: 60, loggedMs: 15 * M }), at(14, 45));
  assert.equal(t.focusPlanEnd({ nowMs: at(14), durMin: 30, loggedMs: 50 * M }), at(14)); // schon überzogen
  assert.equal(t.focusPlanEnd({ nowMs: at(14), durMin: null }), null);
});

test("Fokus: nächster Termin heute, ohne ganztägige, freie, abgelehnte, begonnene und eigene Blöcke", () => {
  const events = [
    { title: "Läuft schon", startMs: at(13, 30), endMs: at(15) },
    { title: "Urlaub", startMs: D, endMs: D + 24 * H, allDay: true },
    { title: "Frei", startMs: at(14, 10), endMs: at(15), raw: { transparency: "transparent" } },
    { title: "Abgelehnt", startMs: at(14, 15), endMs: at(15), raw: { attendees: [{ self: true, responseStatus: "declined" }] } },
    { title: "Block", startMs: at(14, 20), endMs: at(15), blk: true },
    { title: "Schicht", startMs: at(14, 40), endMs: at(18) },
    { title: "Morgen", startMs: at(25), endMs: at(26) },
  ];
  const base = { events, nowMs: at(14), dayEndMs: D + 24 * H, isBlock: (e) => !!e.blk };
  assert.deepEqual(t.focusNextEvent(base), { title: "Schicht", startMs: at(14, 40), inMin: 40, overMin: 0 });
  assert.equal(t.focusNextEvent({ ...base, planEndMs: at(14, 40) }).overMin, 0); // endet genau zum Beginn
  assert.equal(t.focusNextEvent({ ...base, planEndMs: at(14, 55) }).overMin, 15);
  assert.equal(t.focusNextEvent({ ...base, nowMs: at(14, 39, 0) + 30e3 }).inMin, 1); // aufgerundet
  assert.equal(t.focusNextEvent({ ...base, nowMs: at(19) }), null); // nur noch morgen
});
