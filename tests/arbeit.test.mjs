import { test } from "node:test";
import assert from "node:assert/strict";
import * as a from "../src/arbeit.js";
import * as p from "../src/planer.js";
import * as z from "../src/zeit.js";

const MO = "2026-12-14"; // Montag
const frueh = [540, 1020], nacht = [1320, 360];
const leer = [null, null, null, null, null, null, null];

test("Arbeitszeiten: ohne Einträge ändert sich nichts, kaputte Werte zählen nicht", () => {
  for (const x of [undefined, null, {}, { woche: {}, tage: {} }, { woche: { 0: [5] }, tage: { [MO]: ["a", 3] } }, { woche: [[540, 1020]] }]) {
    assert.equal(a.hatArbeit(x), false);
    assert.deepEqual(a.arbeitszeiten(x, [MO]), []);
  }
});
test("Arbeitszeiten: Muster je Woche, Ausnahme am Tag geht vor, frei bleibt frei", () => {
  let x = a.setzeWoche(null, MO, [frueh, frueh, null, null, null, null, null], true);
  assert.deepEqual(a.arbeitAm(x, "2027-02-01"), frueh);
  x = a.setzeWoche(x, MO, [null, frueh, [600, 900], null, null, null, null]);
  assert.equal(a.arbeitAm(x, MO), null);
  assert.deepEqual(a.arbeitAm(x, "2026-12-16"), [600, 900]);
  assert.deepEqual(a.arbeitAm(x, "2026-12-21"), frueh, "nächste Woche gilt weiter das Muster");
  assert.equal(x.tage["2026-12-15"], undefined, "gleich dem Muster: keine Ausnahme");
  const y = a.setzeWoche(x, MO, [frueh, frueh, null, null, null, null, null]);
  assert.deepEqual(a.arbeitAm(y, MO), frueh);
  assert.equal(a.arbeitAm(x, MO), null, "das Alte bleibt unverändert");
});
test("Arbeitszeiten: neues Muster gilt auch in der gezeigten Woche, Ausnahmen anderer Wochen bleiben", () => {
  const x = a.setzeWoche(null, "2026-12-21", [[600, 700], ...leer.slice(1)]);
  const y = a.setzeWoche(x, MO, [frueh, ...leer.slice(1)], true);
  assert.deepEqual(a.wocheVon(y, MO), [frueh, ...leer.slice(1)]);
  assert.deepEqual(a.arbeitAm(y, "2026-12-21"), [600, 700]);
});
test("Arbeitszeiten: Nachtschicht reicht in den nächsten Tag, auch vom Tag davor", () => {
  const x = a.setzeWoche(null, MO, [nacht, ...leer.slice(1)]);
  assert.deepEqual(a.arbeitszeiten(x, ["2026-12-15"]), [{ dayKey: MO, startMs: z.wallToMs(MO, 1320), endMs: z.wallToMs("2026-12-15", 360) }]);
  assert.equal(a.wochenMin(a.wocheVon(x, MO)), 480);
  const um0 = a.setzeWoche(null, MO, [[1080, 0], ...leer.slice(1)]);
  assert.deepEqual(a.arbeitszeiten(um0, ["2026-12-15"]), [], "bis Mitternacht ragt nicht in den nächsten Tag");
  assert.equal(a.arbeitszeiten(um0, [MO])[0].endMs, z.wallToMs("2026-12-15", 0));
});
test("Automatisch einplanen lässt Arbeitszeiten frei; ohne sie gleiches Ergebnis wie bisher", () => {
  const tasks = [{ id: "x", title: "x", durMin: 60, prio: 3 }], opt = { dayKeys: [MO], nowMs: z.wallToMs(MO, 0), tasks, ...p.AUTO };
  const mit = p.planDays({ ...opt, busy: a.arbeitszeiten(a.setzeWoche(null, MO, [frueh, ...leer.slice(1)]), [MO]) });
  assert.ok(mit.plan.every((b) => b.endMs <= z.wallToMs(MO, 540) || b.startMs >= z.wallToMs(MO, 1020)));
  const voll = p.planDays({ ...opt, busy: a.arbeitszeiten(a.setzeWoche(null, MO, [[420, 1335], ...leer.slice(1)]), [MO]) });
  assert.deepEqual(voll.rest, ["x"]);
  assert.deepEqual(p.planDays({ ...opt, busy: a.arbeitszeiten(null, [MO]) }), p.planDays({ ...opt, busy: [] }));
});

// ---------- Nachtrag 25.12.2026 ----------
test("Arbeitszeiten: Nachtschicht vom ausgeblendeten Sonntag reicht in den Montag der zweiten Woche", () => {
  const arbeit = { woche: { 6: nacht }, tage: {} }; // Sonntag 22:00 bis Montag 06:00
  const wochentage = (mo) => [0, 1, 2, 3, 4].map((i) => z.addDays(mo, i));
  const r = a.arbeitszeiten(arbeit, [...wochentage(MO), ...wochentage(z.addDays(MO, 7))]);
  assert.deepEqual(r.map((x) => x.dayKey), [z.addDays(MO, -1), z.addDays(MO, 6)]);
  assert.equal(r[1].endMs, z.wallToMs(z.addDays(MO, 7), 360));
  // ein Sonntag, dessen Schicht am selben Tag endet, gehört nicht dazu
  assert.deepEqual(a.arbeitszeiten({ woche: { 6: frueh }, tage: {} }, wochentage(z.addDays(MO, 7))), []);
});
test("Arbeitszeiten: kein Zeitraum läuft rückwärts, auch nicht in der Nacht der Zeitumstellung", () => {
  for (const tag of ["2026-03-29", "2026-10-25", "2027-03-28"]) {
    for (const v of [[150, 180], [120, 150], [90, 210], [1380, 150], [150, 1380]]) {
      for (const x of a.arbeitszeiten({ woche: {}, tage: { [tag]: v } }, [tag, z.addDays(tag, 1)])) assert.ok(x.endMs > x.startMs, `${tag} ${v}`);
    }
  }
});
