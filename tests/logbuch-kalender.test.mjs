import { test } from "node:test";
import assert from "node:assert/strict";
import * as l from "../src/logbuch.js";

const M = 6e4, H = 60 * M;
const D = Date.UTC(2026, 11, 6);
const at = (h, m = 0) => D + h * H + m * M;
const day = { dayStartMs: D, dayEndMs: D + 24 * H };

test("Einträge: auf den Tag zugeschnitten, kaputte fallen weg, sortiert", () => {
  const cards = [
    { id: "a", title: "A", plan: "p1", timeLog: [{ start: at(14), end: at(15) }, { start: at(-2), end: at(1) }, { start: at(9), end: at(9) }, null] },
    { id: "b", title: "", timeLog: [{ start: at(10), end: at(10, 30) }, { start: at(25), end: at(26) }] },
  ];
  const e = l.calendarEntries(cards, day);
  assert.deepEqual(e.map((x) => [x.id, x.startMs, x.endMs]), [["a", at(0), at(1)], ["b", at(10), at(10, 30)], ["a", at(14), at(15)]]);
  assert.equal(e[1].title, "(Ohne Titel)");
  assert.equal(e[0].plan, "p1");
});

test("Einträge: laufender Timer zählt bis jetzt und ist markiert", () => {
  const e = l.calendarEntries([{ id: "a", runningSince: at(11) }], { ...day, now: at(11, 20) });
  assert.equal(e.length, 1);
  assert.equal(e[0].running, true);
  assert.equal(e[0].endMs, at(11, 20));
  assert.equal(l.calendarEntries([{ id: "a", runningSince: at(11) }], day).length, 0);
});

test("Summe und Text", () => {
  assert.equal(l.sumMin([{ startMs: at(8), endMs: at(9, 30) }, { startMs: at(10), endMs: at(10, 15) }]), 105);
  assert.equal(l.sumText(0), "");
  assert.equal(l.sumText(45), "45 Min.");
  assert.equal(l.sumText(120), "2 Std.");
  assert.equal(l.sumText(105), "1:45 Std.");
});

test("Abdeckung eines Blocks: Überlappungen zählen einmal, außerhalb nicht", () => {
  const b = { startMs: at(9), endMs: at(10) };
  assert.equal(l.coverage(b, []), 0);
  assert.equal(l.coverage(b, [{ startMs: at(8), endMs: at(9, 30) }]), 0.5);
  assert.equal(l.coverage(b, [{ startMs: at(9), endMs: at(9, 30) }, { startMs: at(9, 15), endMs: at(9, 45) }]), 0.75);
  assert.equal(l.coverage(b, [{ startMs: at(7), endMs: at(12) }]), 1);
  assert.equal(l.coverage({ startMs: at(9), endMs: at(9) }, [{ startMs: at(7), endMs: at(12) }]), 0);
});

test("Bewertung eines Blocks", () => {
  const b = { startMs: at(9), endMs: at(10) };
  assert.equal(l.blockState(b, [{ startMs: at(9), endMs: at(9, 40) }], at(12)), "ja");
  assert.equal(l.blockState(b, [{ startMs: at(9), endMs: at(9, 10) }], at(12)), "teil");
  assert.equal(l.blockState(b, [], at(12)), "nein");
  assert.equal(l.blockState(b, [], at(9, 30)), "offen");
});
