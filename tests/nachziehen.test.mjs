import { test } from "node:test";
import assert from "node:assert/strict";
import { verpasst, nachziehPlan } from "../src/nachziehen.js";
import * as z from "../src/zeit.js";

const T0 = "2026-12-14", at = (key, m) => z.wallToMs(key, m), nun = at("2026-12-15", 600);
const blk = (key, von, bis, id = "e") => ({ calId: "c", eventId: id, startMs: at(key, von), endMs: at(key, bis) });
const karte = (id, x = {}) => ({ id, title: id, done: false, prio: 2, ...x });

test("Verpasst: nur vergangene Blöcke offener Karten", () => {
  const xs = verpasst([
    karte("a", { block: blk(T0, 600, 660, "a1") }), karte("fertig", { done: true, block: blk(T0, 600, 660) }), karte("kommt", { block: blk("2026-12-15", 700, 760) }),
    karte("laeuft", { block: blk("2026-12-15", 570, 630) }), karte("neu", { block: blk(T0, 600, 660), parts: [blk("2026-12-16", 600, 630, "n2")] }),
    karte("uhr", { block: blk(T0, 600, 660), runningSince: nun - 6e4 }), karte("weg", { discarded: true, block: blk(T0, 600, 660) }), karte("alt"), karte("ohneId", { block: { ...blk(T0, 600, 660), eventId: null } })], nun);
  assert.deepEqual(xs.map((x) => [x.id, x.durMin, x.teil]), [["a#a1", 60, null]]);
});
test("Verpasst: Teile einzeln, gearbeitete Zeit zählt ab", () => {
  const xs = verpasst([karte("a", { block: blk(T0, 600, 660, "a1"), parts: [blk(T0, 720, 780, "a2")], timeLog: [{ start: at(T0, 600), end: at(T0, 660) }, { start: at(T0, 720), end: at(T0, 740) }] })], nun);
  assert.deepEqual(xs.map((x) => [x.eventId, x.durMin, x.teil]), [["a2", 45, 0]]);
});
test("Verpasst: ist der Hauptblock derselbe Termin wie ein Teil, bleibt die Stelle des Teils erhalten", () => {
  const xs = verpasst([karte("a", { parts: [blk(T0, 720, 780, "a2")] })], nun, (c) => c.parts[0]);
  assert.deepEqual(xs.map((x) => [x.eventId, x.teil]), [["a2", 0]]);
});
const opt = { dayKeys: ["2026-12-15", "2026-12-16"], nowMs: nun, busy: [{ startMs: at("2026-12-15", 600), endMs: at("2026-12-15", 720) }], workStart: 480, workEnd: 1320, maxDay: 180 };
test("Nachziehen: auf freie Zeit, höchstens 90 Minuten am Stück, nie in die Vergangenheit", () => {
  const cards = new Map(["a", "b", "c"].map((id) => [id, karte(id, { due: id === "b" ? "2027-05-01" : null })]));
  const xs = verpasst([...cards.values()].map((c, i) => ({ ...c, block: blk(T0, 600 + i * 60, 660 + i * 60, c.id + "1") })), nun);
  const r = nachziehPlan(xs, (id) => cards.get(id), opt);
  assert.equal(r.plan.length, 3); assert.deepEqual(r.rest, []);
  for (const x of r.plan) assert.ok(x.startMs >= at("2026-12-15", 720));
  for (let i = 1; i < r.plan.length; i++) assert.ok(r.plan[i].startMs - r.plan[i - 1].endMs >= 30 * 6e4);
});
test("Nachziehen: ein eigener langer Block behält seine Länge; ohne Platz bleibt er stehen", () => {
  const xs = verpasst([karte("lang", { block: blk(T0, 600, 750, "l1") })], nun), c = () => karte("lang");
  const r = nachziehPlan(xs, c, opt);
  assert.equal((r.plan[0].endMs - r.plan[0].startMs) / 6e4, 150);
  const voll = nachziehPlan(xs, c, { ...opt, busy: [{ startMs: at("2026-12-15", 0), endMs: at("2026-12-17", 0) }] });
  assert.deepEqual([voll.plan, voll.rest], [[], ["lang#l1"]]);
});
