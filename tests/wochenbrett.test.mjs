import { test } from "node:test";
import assert from "node:assert/strict";
import * as b from "../src/zeitboard.js";
import * as p from "../src/planer.js";

// 2026-12-09 ist ein Mittwoch, Woche Mo 07.12. bis So 13.12.
const MO = "2026-12-07", DI = "2026-12-08", MI = "2026-12-09", DO = "2026-12-10", FR = "2026-12-11";

test("Plantag: myDay vor Fälligkeit, Vergangenes rückt auf heute", () => {
  assert.deepEqual(b.weekPlace({}, MI), { day: null, from: null });
  assert.deepEqual(b.weekPlace({ due: FR }, MI), { day: FR, from: null });
  assert.deepEqual(b.weekPlace({ due: FR, myDay: DO }, MI), { day: DO, from: null });
  assert.deepEqual(b.weekPlace({ myDay: MO }, MI), { day: MI, from: MO });
  assert.deepEqual(b.weekPlace({ due: DI }, MI), { day: MI, from: DI });
  // erledigte bleiben an ihrem Tag
  assert.deepEqual(b.weekPlace({ myDay: MO, done: true }, MI), { day: MO, from: null });
});

test("Wochenbrett: sieben Spalten, Übertrag nach heute, ohne Tag", () => {
  const cards = [
    { id: "a", myDay: DO }, { id: "b", myDay: MO }, { id: "c" }, { id: "d", due: "2026-12-20" },
    { id: "e", myDay: MO, done: true }, { id: "f", myDay: MI, prio: 4 },
  ];
  const w = b.weekBoard(cards, MO, MI);
  assert.equal(w.keys.length, 7);
  assert.equal(w.keys[6], "2026-12-13");
  assert.deepEqual(w.days[MI].map((c) => c.id), ["f", "b"]);
  assert.deepEqual(w.days[DO].map((c) => c.id), ["a"]);
  assert.deepEqual(w.days[MO].map((c) => c.id), ["e"]);
  assert.deepEqual(w.none.map((c) => c.id), ["c"]);
  // Karte außerhalb der Woche fehlt
  assert.ok(!Object.values(w.days).flat().some((c) => c.id === "d"));
});

test("Ablegen im Wochenbrett", () => {
  assert.deepEqual(b.weekDrop(DO, MI), { myDay: DO });
  assert.deepEqual(b.weekDrop(MI, MI), { myDay: MI });
  assert.equal(b.weekDrop(DI, MI), null);
  assert.deepEqual(b.weekDrop("none", MI), { myDay: null });
  assert.equal(b.weekDrop("today", MI), null);
});

test("Von gestern offen ohne Block", () => {
  assert.equal(b.carriedOver({ myDay: DI }, MI), true);
  assert.equal(b.carriedOver({ myDay: MI }, MI), false);
  assert.equal(b.carriedOver({ myDay: DI, done: true }, MI), false);
  assert.equal(b.carriedOver({ due: DI }, MI), false);
});

test("Nur Tage zuweisen: nach Rang, Tagesgrenze, vorhandene Plantage zählen", () => {
  const tasks = [
    { id: "x", durMin: 60, prio: 2 },
    { id: "y", durMin: 90, prio: 4 },
    { id: "z", durMin: 60, prio: 2, myDay: DO }, // schon im Zeitraum, belegt Donnerstag
    { id: "w", prio: 2, done: true },
    { id: "v", durMin: 30, prio: 2, blocked: true },
    { id: "u", durMin: 30, prio: 2, myDay: DI }, // von gestern, wird neu verteilt
  ];
  const r = p.assignDays({ dayKeys: [MI, DO], tasks, maxDay: 120, defaultMin: 30 });
  assert.deepEqual(r.assign.map((x) => [x.taskId, x.dayKey]), [["y", MI], ["x", DO], ["u", MI]]);
  assert.deepEqual(r.rest, []);
  const tight = p.assignDays({ dayKeys: [MI], tasks: [{ id: "a", durMin: 60 }, { id: "b", durMin: 90 }, { id: "c", durMin: 300 }], maxDay: 120 });
  assert.deepEqual(tight.assign.map((x) => x.taskId), ["a"]);
  assert.deepEqual(tight.rest, ["b", "c"]);
  // eine große Aufgabe bekommt einen leeren Tag
  assert.deepEqual(p.assignDays({ dayKeys: [MI], tasks: [{ id: "c", durMin: 300 }], maxDay: 120 }).assign.map((x) => x.taskId), ["c"]);
  // später Fälliges mit mittlerer Priorität bleibt draußen
  assert.deepEqual(p.assignDays({ dayKeys: [MI], tasks: [{ id: "s", due: "2026-12-30", prio: 2 }] }).assign, []);
});

test("Fokus-Warteschlange: Plantag von gestern zählt als „Von gestern offen“", async () => {
  const k = await import("../src/karten.js");
  const plans = new Map([["p", { id: "p", zielarbeit: true }]]);
  const q = k.focusQueue([{ id: "a", plan: "p", myDay: MI }, { id: "b", plan: "p", myDay: DI }, { id: "c", plan: "p", myDay: DO }], plans, MI);
  assert.deepEqual(q.map((c) => c.id), ["b", "a"]);
});
