import { test } from "node:test";
import assert from "node:assert/strict";
import * as w from "../src/wiederholung.js";
import * as k from "../src/karten.js";

test("buildRule: Wochentage, Intervall, Ende", () => {
  assert.equal(w.buildRule({ freq: "WEEKLY", days: [0, 1, 2, 3, 4] }), "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
  assert.equal(w.buildRule({ freq: "WEEKLY", interval: 2, days: [4, 0, 0], until: "2027-03-31" }), "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;UNTIL=20270331T235959Z");
  assert.equal(w.buildRule({ freq: "WEEKLY", until: "2027-03-31" }, true), "RRULE:FREQ=WEEKLY;UNTIL=20270331");
  assert.equal(w.buildRule({ freq: "DAILY", days: [1], count: 10 }), "RRULE:FREQ=DAILY;COUNT=10");
  assert.equal(w.buildRule({ freq: "QUATSCH", interval: 0 }), "RRULE:FREQ=WEEKLY");
});

test("parseRule und ruleText", () => {
  const r = w.parseRule("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20261231T235959Z");
  assert.deepEqual(r, { freq: "WEEKLY", interval: 2, days: [0, 2], until: "2026-12-31", count: null });
  assert.equal(w.ruleText(r), "Alle 2 Wochen am Mo, Mi, bis 31.12.2026");
  assert.equal(w.ruleText({ freq: "WEEKLY", interval: 1, days: [0, 1, 2, 3, 4] }), "Jede Woche an Arbeitstagen");
  assert.equal(w.ruleText({ freq: "DAILY", interval: 1, days: [], count: 5 }), "Täglich, 5-mal");
  assert.equal(w.parseRule("EXDATE:20261201"), null);
});

test("splitRule: alte Serie endet am Vortag, neue beginnt ab dem Termin", () => {
  assert.deepEqual(w.splitRule("RRULE:FREQ=WEEKLY;BYDAY=SU", "2026-12-13"), { old: "RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20261212T235959Z", next: "RRULE:FREQ=WEEKLY;BYDAY=SU" });
  // Ende bleibt, COUNT fällt weg
  assert.deepEqual(w.splitRule("RRULE:FREQ=DAILY;UNTIL=20270110", "2026-12-13", true), { old: "RRULE:FREQ=DAILY;UNTIL=20261212", next: "RRULE:FREQ=DAILY;UNTIL=20270110" });
  assert.equal(w.splitRule("RRULE:FREQ=DAILY;COUNT=20", "2026-12-13", true).next, "RRULE:FREQ=DAILY");
});

test("nextOnDays: nächster passender Wochentag", () => {
  assert.equal(w.nextOnDays("2026-12-04", [0, 2]), "2026-12-07"); // Fr → Mo
  assert.equal(w.nextOnDays("2026-12-07", [0, 2]), "2026-12-09"); // Mo → Mi
  assert.equal(w.nextOnDays("2026-12-07", [0]), "2026-12-14");
  assert.equal(w.nextOnDays("2026-12-07", []), null);
});

test("perWeekNext: dreimal pro Woche, Tag egal", () => {
  const T = "2026-12-02"; // Mittwoch, Sonntag ist der 06.12.
  assert.deepEqual(w.perWeekNext(1, 3, "2026-12-06", T), { round: 2, due: "2026-12-06" });
  assert.deepEqual(w.perWeekNext(3, 3, "2026-12-06", T), { round: 1, due: "2026-12-13" });
  // Woche verpasst: neu in der Woche von heute
  assert.deepEqual(w.perWeekNext(2, 3, "2026-11-22", T), { round: 1, due: "2026-12-06" });
  assert.equal(w.perWeekText(2, 3), "Diese Woche: 2 von 3");
});

test("nextCard: Karten mit Wochentagen und x-mal pro Woche", () => {
  const base = k.normCard({ id: "x", title: "Training", plan: "p", bucket: "b", order: 1024, done: true, progress: 2 });
  const d = k.nextCard({ ...base, repeat: "days", repeatDays: [0, 2, 4], due: "2026-12-04" }, "y", 1, "2026-12-04");
  assert.equal(d.due, "2026-12-07");
  const p1 = k.nextCard({ ...base, repeat: "perweek", perWeek: 3, round: 1, due: "2026-12-06" }, "y", 1, "2026-12-02");
  assert.equal(p1.due, "2026-12-06"); assert.equal(p1.round, 2);
  const p3 = k.nextCard({ ...base, repeat: "perweek", perWeek: 3, round: 3, due: "2026-12-06" }, "y", 1, "2026-12-04");
  assert.equal(p3.due, "2026-12-13"); assert.equal(p3.round, 1);
});
