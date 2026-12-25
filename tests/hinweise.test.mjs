import { test } from "node:test";
import assert from "node:assert/strict";
import { morgenDaten, zuErinnern } from "../src/hinweise.js";
import { yearHeat, weekReview } from "../src/rueckblick.js";
import { heroQueue } from "../src/tagstrahl.js";
import * as z from "../src/zeit.js";

const H = "2026-12-15", at = (m, key = H) => z.wallToMs(key, m);
const karte = (id, x = {}) => ({ id, title: id, plan: "p", done: false, prio: 2, order: 1, ...x });

test("Morgen-Übersicht: Termine, Wichtiges, Überfälliges", () => {
  const d = morgenDaten({ heute: H, nowMs: at(480), istBlock: (e) => e.blk, cards: [
    karte("spaet", { due: "2026-12-10" }), karte("dringend", { due: H, prio: 4 }), karte("normal", { due: H }), karte("top", { wichtig: H }), karte("fertig", { due: H, prio: 4, done: true }), karte("weg", { due: "2026-12-01", discarded: true })],
  events: [{ title: "B", startMs: at(600), endMs: at(660) }, { title: "Block", blk: true, startMs: at(700), endMs: at(720) }, { title: "vorbei", startMs: at(400), endMs: at(420) }, { title: "Tag", allDay: true, startMs: at(0), endMs: at(1440) },
    { title: "abgesagt", startMs: at(800), endMs: at(830), raw: { attendees: [{ self: true, responseStatus: "declined" }] } }] });
  assert.deepEqual(d.termine.map((x) => x.title), ["Tag", "B"]);
  assert.deepEqual(d.wichtig.map((c) => c.id), ["top", "dringend"]);
  assert.deepEqual(d.spaet.map((c) => c.id), ["spaet"]);
  assert.equal(d.heute, 2);
});
test("Morgen-Übersicht: alte Karten ohne neue Felder und leerer Tag", () => {
  assert.deepEqual(morgenDaten({ heute: H, nowMs: at(480), cards: [{ id: "alt", title: "alt" }, null] }), { termine: [], wichtig: [], spaet: [], heute: 0 });
});
test("Erinnerung: nur kurz vorher, einmal, abschaltbar", () => {
  const b = [{ id: "a", startMs: at(600), endMs: at(630) }];
  assert.equal(zuErinnern(b, at(594), 5).length, 0);
  assert.equal(zuErinnern(b, at(595), 5).length, 1);
  assert.equal(zuErinnern(b, at(600), 5).length, 0, "schon begonnen");
  assert.equal(zuErinnern(b, at(597), 5, new Set([`a@${at(600)}`])).length, 0);
  assert.equal(zuErinnern(b, at(597), 0).length, 0);
});
test("Jahres-Heatmap: 53 Wochen bis heute, Stufen und Tagesgrenze", () => {
  const c = (key, m) => ({ done: true, doneAt: at(m, key) });
  const r = yearHeat([c(H, 600), c(H, 700), c("2026-12-14", 60), c("2024-01-01", 60), { done: true }, { done: true, discarded: true, doneAt: at(600) }], { heute: H });
  assert.equal(r.weeks.length, 53);
  assert.equal(r.weeks[52].week, "2026-12-14");
  assert.deepEqual(r.weeks[52].days.map((d) => d.n), [1, 2, null, null, null, null, null]);
  assert.deepEqual([r.total, r.tage, r.max, r.weeks[52].days[1].stufe], [3, 2, 2, 2]);
  assert.equal(yearHeat([c("2026-12-14", 60)], { heute: H, dayStart: 240 }).weeks[51].days[6].n, 1, "01:00 zählt zum Vortag");
});
test("Rückblick: erledigte Karten der Woche und Teile geteilter Karten", () => {
  const r = weekReview([karte("a", { done: true, doneAt: at(600) }), karte("b", { done: true, doneAt: at(600, "2026-12-08") }),
    karte("c", { block: { startMs: at(480), endMs: at(540) }, parts: [{ startMs: at(600), endMs: at(660) }] })], [{ id: "p" }], { week: "2026-12-14", now: at(900) });
  assert.deepEqual(r.doneCards.map((x) => x.id), ["a"]);
  assert.equal(r.doneAvg4, 0.25);
  assert.equal(r.blocks.length, 2);
});
test("Als Nächstes: die Karte mit dem früheren Block zuerst, auch wenn die Wichtigste erst später dran ist", () => {
  const blocks = [{ id: "wichtigste", startMs: at(900), endMs: at(960) }, { id: "frueh", startMs: at(660), endMs: at(690) }];
  const q = heroQueue({ blocks, queueIds: ["wichtigste", "ohne", "frueh"], nowMs: at(600) });
  assert.deepEqual(q.map((x) => x.id), ["frueh", "ohne", "wichtigste"]);
  assert.deepEqual(heroQueue({ blocks: [], queueIds: ["wichtigste", "ohne"], nowMs: at(600) }).map((x) => x.id), ["wichtigste", "ohne"]);
});
test("Als Nächstes: die laufende Karte mit späterem Block verschiebt die übrigen nicht", () => {
  const blocks = [{ id: "laeuft", startMs: at(840), endMs: at(870) }, { id: "block", startMs: at(900), endMs: at(960) }];
  const q = heroQueue({ blocks, runningId: "laeuft", queueIds: ["block", "ohne", "laeuft"], nowMs: at(600) });
  assert.deepEqual(q.map((x) => x.id), ["laeuft", "block", "ohne"]);
});
