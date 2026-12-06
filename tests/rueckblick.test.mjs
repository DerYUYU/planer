import test from "node:test";
import assert from "node:assert/strict";
import * as z from "../src/zeit.js";
import * as rb from "../src/rueckblick.js";

const M = 6e4;
const WEEK = "2026-11-30"; // Montag
const at = (key, hh, mm = 0) => z.wallToMs(key, hh * 60 + mm);
const log = (key, h1, h2) => ({ start: at(key, h1), end: at(key, h2) });
const plans = [{ id: "a", name: "Masterarbeit" }, { id: "b", name: "Web" }];
const NOW = at("2026-12-03", 15); // Donnerstag 15 Uhr

test("Rückblick: Stunden je Tag und Plan, gestapelt in Planreihenfolge", () => {
  const cards = [
    { id: "1", plan: "b", timeLog: [log("2026-11-30", 9, 10)] },
    { id: "2", plan: "a", timeLog: [log("2026-11-30", 10, 12), log("2026-12-02", 8, 9)] },
  ];
  const r = rb.weekReview(cards, plans, { week: WEEK, now: NOW });
  assert.equal(r.days.length, 7);
  assert.deepEqual(r.days[0], { key: "2026-11-30", min: 180, parts: [{ plan: "a", min: 120 }, { plan: "b", min: 60 }] });
  assert.equal(r.days[1].min, 0);
  assert.equal(r.days[2].min, 60);
  assert.equal(r.total, 240);
  assert.deepEqual(r.plans.map((p) => [p.id, p.min]), [["a", 180], ["b", 60]]);
});

test("Rückblick: Einträge über Mitternacht und Wochengrenze werden zugeschnitten", () => {
  const cards = [{ id: "1", plan: "a", timeLog: [{ start: at("2026-11-29", 23), end: at("2026-11-30", 1) }, { start: at("2026-12-01", 23), end: at("2026-12-02", 2) }] }];
  const r = rb.weekReview(cards, plans, { week: WEEK, now: NOW });
  assert.equal(r.days[0].min, 60, "nur die Stunde ab Montag 0 Uhr");
  assert.equal(r.days[1].min, 60);
  assert.equal(r.days[2].min, 120);
  assert.equal(r.total, 240);
});

test("Rückblick: laufender Timer zählt bis jetzt, Zukunft nicht", () => {
  const cards = [{ id: "1", plan: "a", runningSince: NOW - 30 * M, timeLog: [] }];
  const r = rb.weekReview(cards, plans, { week: WEEK, now: NOW });
  assert.equal(r.days[3].min, 30);
  assert.equal(rb.weekReview(cards, plans, { week: z.addDays(WEEK, 7), now: NOW }).total, 0);
});

test("Rückblick: Vier-Wochen-Schnitt gesamt und je Plan aus den vier Wochen davor", () => {
  const cards = [
    { id: "1", plan: "a", timeLog: [log("2026-11-02", 8, 12), log("2026-11-23", 8, 12), log("2026-10-26", 8, 16)] }, // 26.10. liegt vor dem Fenster
    { id: "2", plan: "b", timeLog: [log("2026-11-10", 8, 10)] },
  ];
  const r = rb.weekReview(cards, plans, { week: WEEK, now: NOW });
  assert.equal(r.avg4, (8 + 2) * 60 / 4);
  assert.deepEqual(r.plans.map((p) => [p.id, p.min, p.avg4]), [["a", 0, 120], ["b", 0, 30]]);
});

test("Rückblick: erledigte Karten je Plan, verworfene und andere Wochen zählen nicht", () => {
  const cards = [
    { id: "1", plan: "a", done: true, doneAt: at("2026-12-01", 10) },
    { id: "2", plan: "a", done: true, doneAt: at("2026-12-06", 23, 59) },
    { id: "3", plan: "a", done: true, doneAt: at("2026-12-07", 0) },
    { id: "4", plan: "b", done: true, doneAt: at("2026-12-01", 10), discarded: true },
    { id: "5", plan: "weg", done: true, doneAt: at("2026-12-02", 10) },
  ];
  const r = rb.weekReview(cards, plans, { week: WEEK, now: NOW });
  assert.deepEqual(r.plans.map((p) => [p.id, p.done]), [["a", 2], [rb.NO_PLAN, 1]], "unbekannter Plan landet bei „Ohne Plan“");
});

test("Rückblick: Anteil aktiver Pläne", () => {
  const cards = [{ id: "1", plan: "a", timeLog: [log("2026-12-01", 8, 11)] }, { id: "2", plan: "b", timeLog: [log("2026-12-01", 11, 12)] }];
  const r = rb.weekReview(cards, plans, { week: WEEK, now: NOW, activeIds: ["a"] });
  assert.equal(r.activeMin, 180);
  assert.equal(r.activeShare, 0.75);
  assert.equal(rb.weekReview([], plans, { week: WEEK, now: NOW }).activeShare, 0);
});

test("Rückblick: Zeitblöcke der Woche mit Stand", () => {
  const blk = (key, h1, h2) => ({ startMs: at(key, h1), endMs: at(key, h2) });
  const cards = [
    { id: "ja", plan: "a", title: "Kapitel 2", block: blk("2026-12-01", 9, 11), timeLog: [log("2026-12-01", 9, 10)] },
    { id: "teil", plan: "a", block: blk("2026-12-02", 9, 11), timeLog: [{ start: at("2026-12-02", 9), end: at("2026-12-02", 9, 30) }] },
    { id: "nein", plan: "b", block: blk("2026-11-30", 14, 15), timeLog: [] },
    { id: "offen", plan: "b", block: blk("2026-12-04", 9, 10) },
    { id: "alt", plan: "b", block: blk("2026-11-20", 9, 10) },
    { id: "kaputt", plan: "b", block: { startMs: 5, endMs: 2 } },
  ];
  const r = rb.weekReview(cards, plans, { week: WEEK, now: NOW });
  assert.deepEqual(r.blocks.map((b) => [b.id, b.state]), [["nein", "nein"], ["ja", "ja"], ["teil", "teil"], ["offen", "offen"]]);
  assert.equal(r.blocks[1].title, "Kapitel 2");
  assert.equal(r.blocks[0].title, "(Ohne Titel)");
  assert.equal(r.kept, 1);
  assert.equal(r.missed, 2);
});

test("Rückblick: Unsinn in den Daten bricht nichts", () => {
  const r = rb.weekReview([null, 3, { id: "x", timeLog: "nix", block: null }], null, { week: WEEK, now: NOW });
  assert.equal(r.total, 0);
  assert.deepEqual(r.plans, []);
  assert.deepEqual(r.blocks, []);
});

test("Rückblick: Stunden kurz", () => {
  assert.equal(rb.hours(0), "0");
  assert.equal(rb.hours(90), "1,5");
  assert.equal(rb.hours(45), "0,8");
  assert.equal(rb.hours(120), "2");
});
