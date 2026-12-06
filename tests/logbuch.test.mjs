import test from "node:test";
import assert from "node:assert/strict";
import * as lg from "../src/logbuch.js";

const M = 6e4;
const e = (a, b) => ({ start: a * M, end: b * M });

test("Logbuch: Pausen unter 10 Min. verschmelzen, längere bleiben", () => {
  assert.deepEqual(lg.mergeLog([e(30, 40), e(0, 20), e(49, 60)]), [e(0, 20), e(30, 60)]);
  assert.deepEqual(lg.mergeLog([e(0, 20), e(29, 40)]), [e(0, 40)]);
  assert.deepEqual(lg.mergeLog([e(0, 20), e(30, 40)]), [e(0, 20), e(30, 40)], "genau 10 Min. Pause bleibt getrennt");
  assert.deepEqual(lg.mergeLog([e(0, 50), e(10, 20)]), [e(0, 50)], "Überlappung verschmilzt");
  assert.deepEqual(lg.mergeLog([e(5, 5), null, { start: "x", end: 3 }]), []);
  assert.deepEqual(lg.mergeLog("nix"), []);
});

test("Logbuch: nur in der Vergangenheit", () => {
  assert.deepEqual(lg.clampPast(50 * M, 80 * M, 60 * M), e(30, 60));
  assert.deepEqual(lg.clampPast(20 * M, 10 * M, 60 * M), e(10, 20), "Richtung egal");
  assert.deepEqual(lg.clampPast(10 * M, 10 * M, 60 * M), e(10, 11), "mindestens 1 Minute");
  assert.deepEqual(lg.moveEntry([e(0, 20), e(100, 120)], 0, 200 * M, 145 * M), [e(100, 145)], "verschoben, vor jetzt gerückt und verschmolzen");
  assert.deepEqual(lg.moveEntry([e(0, 20)], 5, M, 99 * M), [e(0, 20)]);
});

test("Logbuch: nachtragen und Ende setzen", () => {
  assert.deepEqual(lg.addEntry([e(0, 20)], 25 * M, 40 * M, 99 * M), [e(0, 40)]);
  assert.deepEqual(lg.addEntry([], 90 * M, 120 * M, 100 * M), [e(70, 100)]);
  assert.deepEqual(lg.setEntryEnd([e(0, 20)], 0, 500 * M, 60 * M), [e(0, 60)]);
  assert.deepEqual(lg.setEntryEnd([e(0, 20)], 0, -5, 60 * M), [e(0, 1)]);
});

test("Logbuch: Eintrag einer anderen Karte zuweisen", () => {
  const a = { id: "a", timeLog: [e(0, 20), e(60, 80)] }, b = { id: "b", timeLog: [e(85, 90)] };
  assert.deepEqual(lg.reassign(a, 1, b), [{ id: "a", patch: { timeLog: [e(0, 20)] } }, { id: "b", patch: { timeLog: [e(60, 90)] } }]);
  assert.deepEqual(lg.reassign(a, 0, a), []);
  assert.deepEqual(lg.reassign(a, 7, b), []);
});

test("Logbuch: vergessenen Timer erkennen und kürzen", () => {
  const c = { id: "a", runningSince: 100 * M, durMin: 45, timeLog: [e(0, 95)] };
  assert.equal(lg.forgotten(c, 200 * M), null);
  assert.deepEqual(lg.forgotten(c, 400 * M), { min: 300, suggestEnd: 145 * M });
  assert.equal(lg.forgotten({ runningSince: 0 }, 400 * M), null);
  assert.deepEqual(lg.forgotten({ runningSince: M }, 300 * M).suggestEnd, 61 * M, "ohne Dauer 60 Min.");
  assert.deepEqual(lg.shortenRunning(c, 130 * M, 400 * M), { timeLog: [e(0, 130)], runningSince: null }, "Pause unter 10 Min. verschmilzt");
  assert.deepEqual(lg.shortenRunning(c, 999 * M, 400 * M).timeLog, [e(0, 400)]);
  assert.deepEqual(lg.shortenRunning(c, 0, 400 * M).timeLog, [e(0, 101)]);
  assert.equal(lg.shortenRunning({ id: "x" }, 5, 9), null);
});

test("Logbuch: Einträge eines Tages mit laufendem Timer", () => {
  const cards = [{ id: "a", timeLog: [e(0, 20), e(25, 30), e(500, 510)] }, { id: "b", timeLog: [], runningSince: 40 * M }];
  assert.deepEqual(lg.dayEntries(cards, { fromMs: 10 * M, toMs: 400 * M, nowMs: 60 * M }), [
    { id: "a", i: 0, start: 0, end: 30 * M, running: false },
    { id: "b", i: -1, start: 40 * M, end: 60 * M, running: true },
  ]);
  assert.equal(lg.snapMs(7 * M + 2e4), 5 * M);
  assert.equal(lg.snapMs(8 * M), 10 * M);
});
