import { test } from "node:test";
import assert from "node:assert/strict";
import * as b from "../src/zeitboard.js";

// 2026-12-09 ist ein Mittwoch, Woche Mo 07.12. bis So 13.12.
const MI = "2026-12-09", SA = "2026-12-12", SO = "2026-12-13";

test("Spalte nach Fälligkeit", () => {
  const col = (due, today = MI) => b.timeColumn({ due }, today);
  assert.equal(col(null), "none");
  assert.equal(col("2026-12-08"), "late");
  assert.equal(col(MI), "today");
  assert.equal(col("2026-12-10"), "tomorrow");
  assert.equal(col("2026-12-11"), "week");
  assert.equal(col(SO), "week");
  assert.equal(col("2026-12-14"), "later");
  assert.equal(col("2027-01-05"), "later");
  // erledigte Karten nach ihrem Datum
  assert.equal(b.timeColumn({ due: MI, done: true }, MI), "today");
  // Sonntag: Montag ist morgen, nicht später
  assert.equal(col("2026-12-14", SO), "tomorrow");
});

test("Ziehen setzt die Fälligkeit", () => {
  assert.deepEqual(b.dropDue("today", MI), { due: MI });
  assert.deepEqual(b.dropDue("tomorrow", MI), { due: "2026-12-10" });
  assert.deepEqual(b.dropDue("week", MI), { due: "2026-12-11" });
  assert.deepEqual(b.dropDue("later", MI), { due: "2026-12-14" });
  assert.deepEqual(b.dropDue("none", MI), { due: null });
  assert.equal(b.dropDue("late", MI), null);
  assert.equal(b.dropDue("quatsch", MI), null);
  // Freitag: übermorgen ist Sonntag, noch diese Woche
  assert.deepEqual(b.dropDue("week", "2026-12-11"), { due: SO });
  // Samstag und Sonntag: „Diese Woche“ hat keinen Tag nach morgen mehr
  assert.equal(b.dropDue("week", SA), null);
  assert.equal(b.dropDue("week", SO), null);
  assert.deepEqual(b.dropDue("later", SO), { due: "2026-12-15" });
  assert.deepEqual(b.dropDue("later", SA), { due: "2026-12-14" });
  for (const day of [SA, SO]) assert.equal(b.timeColumn(b.dropDue("later", day), day), "later");
  // abgelegte Karte landet in der Spalte, in die sie gezogen wurde
  for (const key of ["today", "tomorrow", "week", "later"]) assert.equal(b.timeColumn(b.dropDue(key, MI), MI), key);
});

test("Board verteilt Karten, offene vor erledigten, dann Datum und Priorität", () => {
  const cards = [
    { id: "a", due: "2026-12-11", prio: 2 }, { id: "b", due: "2026-12-11", prio: 4 }, { id: "c", due: "2026-12-01" },
    { id: "d" }, { id: "e", due: MI, done: true }, { id: "f", due: MI }, { id: "g", due: "2026-12-10" }, { id: "h", due: "2026-12-20" },
  ];
  const g = b.timeBoard(cards, MI);
  const ids = (key) => g[key].map((c) => c.id).join();
  assert.equal(ids("late"), "c");
  assert.equal(ids("today"), "f,e");
  assert.equal(ids("tomorrow"), "g");
  assert.equal(ids("week"), "b,a");
  assert.equal(ids("later"), "h");
  assert.equal(ids("none"), "d");
});

test("Nächste Karte: überfällig, dann fällig, dann Priorität", () => {
  assert.equal(b.nextCard([], MI), null);
  const cs = [{ id: "x", prio: 4 }, { id: "y", due: "2026-12-20", prio: 1 }, { id: "z", due: "2026-12-10" }, { id: "w", due: "2026-12-05" }, { id: "v", due: "2026-12-01", done: true }];
  assert.equal(b.nextCard(cs, MI).id, "w");
  assert.equal(b.nextCard(cs.filter((c) => c.id !== "w"), MI).id, "z");
  assert.equal(b.nextCard([{ id: "x", prio: 2 }, { id: "q", prio: 4 }], MI).id, "q");
  assert.equal(b.nextCard([{ id: "x", done: true }], MI), null);
});

test("Aktive Pläne: Zielarbeit ausdrücklich oder Wochenziel", () => {
  assert.equal(b.isActivePlan({ id: "p", name: "Fitness" }, MI), false);
  assert.equal(b.isActivePlan({ id: "p", zielarbeit: true }, MI), true);
  assert.equal(b.isActivePlan({ id: "p", zielarbeit: false, weekGoal: { kind: "anzahl", value: 3 } }, MI), true);
  assert.equal(b.isActivePlan({ id: "p", weekGoal: { kind: "stunden", value: "" } }, MI), false);
});

test("Kachel-Zahlen mit und ohne Wochenziel", () => {
  const MS = Date.UTC(2026, 11, 8, 10); // Dienstag dieser Woche
  const cards = [
    { id: "1", plan: "p", due: "2026-12-01" }, { id: "2", plan: "p", due: "2026-12-15" }, { id: "3", plan: "p", due: "2026-12-10" },
    { id: "4", plan: "p", done: true, doneAt: MS, spentMin: 90 }, { id: "5", plan: "p", done: true, doneAt: Date.UTC(2026, 10, 1) }, { id: "6", plan: "q" },
  ];
  const s = b.planStats({ id: "p" }, cards, MI);
  assert.equal(s.open, 3); assert.equal(s.late, 1); assert.equal(s.total, 5); assert.equal(s.doneWeek, 1);
  assert.equal(s.goal, null); assert.equal(s.pill, "3 offen"); assert.equal(s.ring, "2 / 5"); assert.equal(s.frac, 0.4);
  assert.equal(s.next.id, "1"); assert.equal(s.nextDue, "2026-12-10");
  const h = b.planStats({ id: "p", weekGoal: { kind: "stunden", value: 6 } }, cards, MI);
  assert.equal(h.pill, "1,5 / 6 Std"); assert.equal(h.ring, "25 %"); assert.equal(h.frac, 0.25);
  const n = b.planStats({ id: "p", weekGoal: { kind: "anzahl", value: 3 } }, cards, MI);
  assert.equal(n.pill, "1 / 3");
  assert.equal(b.planStats({ id: "leer" }, cards, MI).ring, "0 / 0");
});

test("pickActive: ausdrücklich aktive zuerst, sonst die mit der meisten Bewegung", () => {
  const P = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }, { id: "e" }];
  const C = [{ plan: "b", due: MI }, { plan: "b", due: "2026-12-10" }, { plan: "c", due: "2026-12-30" }, { plan: "d", due: "2026-12-11" }, { plan: "e", due: MI }, { plan: "e", due: MI }, { plan: "e", due: MI }, { plan: "a", due: MI, discarded: true }];
  const r = b.pickActive(P, C, MI);
  assert.equal(r.auto, true);
  assert.deepEqual(r.active.map((x) => x.id), ["e", "b", "d"]);
  assert.deepEqual(r.rest.map((x) => x.id), ["a", "c"]);
  const r2 = b.pickActive([{ id: "a", zielarbeit: true }, { id: "b" }], C, MI);
  assert.equal(r2.auto, false);
  assert.deepEqual(r2.active.map((x) => x.id), ["a"]);
});
