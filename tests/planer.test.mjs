import { test } from "node:test";
import assert from "node:assert/strict";
import * as z from "../src/zeit.js";
import * as p from "../src/planer.js";

const T = "2026-12-04"; // Freitag
const at = (h, m = 0, key = T) => z.wallToMs(key, h * 60 + m);

test("Eingabezeile: Dauer, Priorität, Fälligkeit", () => {
  assert.deepEqual(p.parseQuick("Bericht schreiben 45m !2 morgen", T), { title: "Bericht schreiben", durMin: 45, prio: 2, due: "2026-12-05" });
  assert.deepEqual(p.parseQuick("Steuer [1h30] !!! 10.01.", T), { title: "Steuer", durMin: 90, prio: 3, due: "2027-01-10" });
  assert.deepEqual(p.parseQuick("Anruf 1,5h heute", T), { title: "Anruf", durMin: 90, prio: 0, due: "2026-12-04" });
  assert.deepEqual(p.parseQuick("Einfach nur Text", T), { title: "Einfach nur Text", durMin: null, prio: 0, due: null });
  assert.deepEqual(p.parseQuick("Mail an Herrn 2m", T).durMin, 2);
  assert.equal(p.parseQuick("Rechnung 30.11.2026", T).due, "2026-11-30");
  assert.equal(p.parseQuick("Wort mit h im Namen", T).title, "Wort mit h im Namen");
  assert.equal(p.parseQuick("Projekt 2h", T).durMin, 120);
  assert.deepEqual(p.parseQuick("Morgen anrufen 15m morgen", T), { title: "Morgen anrufen", durMin: 15, prio: 0, due: "2026-12-05" });
  assert.equal(p.parseQuick("Plan übermorgen", T).due, "2026-12-06");
  assert.equal(p.parseQuick("Eilt !4", T).prio, 4);
  assert.equal(p.parseQuick("Eilt !!!!", T).prio, 4);
});

test("Kennung im Termin erkennen und Titel abhaken", () => {
  const task = { id: "tabc123", title: "Bericht", note: "Teil 1" };
  const desc = p.blockDescription(task);
  assert.match(desc, /\[planer:tabc123\]$/);
  assert.equal(p.taskIdOf({ description: desc }), "tabc123");
  assert.equal(p.taskIdOf({ description: "nichts" }), null);
  assert.equal(p.taskIdOf({}), null);
  assert.equal(p.blockSummary("Bericht", true), "✓ Bericht");
  assert.equal(p.blockSummary("✓ Bericht", false), "Bericht");
  assert.equal(p.blockSummary("✓ Bericht", true), "✓ Bericht");
  const evs = [
    { key: "a", raw: { description: desc } },
    { key: "b", raw: { description: "x" } },
  ];
  assert.equal(p.findBlocks(evs).get("tabc123").key, "a");
});

test("Sortieren und Filtern", () => {
  const tasks = [
    { id: "1", title: "ohne Datum", prio: 0, createdAt: 1 },
    { id: "2", title: "überfällig", prio: 1, due: "2026-12-01", createdAt: 2 },
    { id: "3", title: "heute hoch", prio: 3, due: T, createdAt: 3 },
    { id: "4", title: "später", prio: 3, due: "2026-12-20", createdAt: 4 },
    { id: "5", title: "erledigt", done: true, createdAt: 5 },
    { id: "6", title: "Liste Arbeit", list: "arbeit", createdAt: 6 },
  ];
  assert.deepEqual(p.sortTasks(tasks, { dayKey: T, list: "*" }).map((t) => t.id), ["3", "2", "1", "6", "4"]);
  assert.deepEqual(p.sortTasks(tasks, { dayKey: T, list: "heute" }).map((t) => t.id), ["3"]);
  assert.deepEqual(p.sortTasks(tasks, { dayKey: T, list: "ueberfaellig" }).map((t) => t.id), ["2"]);
  assert.deepEqual(p.sortTasks([...tasks, { id: "7", due: "2026-12-05" }, { id: "8", due: "2026-12-11" }, { id: "9", due: "2026-12-12" }], { dayKey: T, list: "morgen" }).map((t) => t.id), ["7"]);
  assert.deepEqual(p.sortTasks([...tasks, { id: "7", due: "2026-12-05" }, { id: "8", due: "2026-12-11" }, { id: "9", due: "2026-12-12" }], { dayKey: T, list: "bald" }).map((t) => t.id), ["8"]);
  assert.deepEqual(p.sortTasks(tasks, { dayKey: T, list: "arbeit" }).map((t) => t.id), ["6"]);
  assert.deepEqual(p.sortTasks(tasks, { dayKey: T, list: "spaeter" }).map((t) => t.id), ["4"]);
  assert.deepEqual(p.sortTasks(tasks, { dayKey: T, list: "ohne" }).map((t) => t.id), ["1", "6"]);
  assert.deepEqual(p.sortTasks(tasks, { dayKey: T, list: "*", showDone: true }).map((t) => t.id).at(-1), "5");
  assert.deepEqual(p.sortTasks(tasks, { dayKey: T, list: "*", query: "HEUTE" }).map((t) => t.id), ["3"]);
  assert.deepEqual(p.sortTasks(tasks, { dayKey: T, list: "*", by: "neu" }).map((t) => t.id)[0], "6");
});

test("Freie Lücken: Arbeitszeit, jetzt, belegte Zeiten", () => {
  const busy = [{ startMs: at(9), endMs: at(10) }, { startMs: at(9, 30), endMs: at(11) }, { startMs: at(14), endMs: at(15) }];
  const s = p.freeSlots({ dayKey: T, nowMs: at(7), busy, workEnd: 1080 });
  assert.deepEqual(s.map((x) => [z.hhmm(x.startMs), z.hhmm(x.endMs)]), [["08:00", "09:00"], ["11:00", "14:00"], ["15:00", "18:00"]]);
  const s2 = p.freeSlots({ dayKey: T, nowMs: at(11, 7), busy, workEnd: 1080 });
  assert.equal(z.hhmm(s2[0].startMs), "11:15"); // ab jetzt, auf 15 Minuten aufgerundet
  assert.deepEqual(p.freeSlots({ dayKey: T, nowMs: at(19), busy, workEnd: 1080 }), []);
});

test("Tag automatisch einplanen", () => {
  const busy = [{ startMs: at(9), endMs: at(12) }];
  const tasks = [
    { id: "a", title: "lang", durMin: 120, prio: 1, due: T, createdAt: 1 },
    { id: "b", title: "kurz hoch", durMin: 30, prio: 3, createdAt: 2 },
    { id: "c", title: "überfällig", durMin: 45, prio: 0, due: "2026-12-01", createdAt: 3 },
    { id: "d", title: "schon geplant", durMin: 30, blocked: true, createdAt: 4 },
    { id: "e", title: "erledigt", done: true, createdAt: 5 },
    { id: "f", title: "riesig", durMin: 600, prio: 3, due: T, createdAt: 6 },
    { id: "g", title: "später mittel", durMin: 30, prio: 2, due: "2026-12-20", createdAt: 7 },
  ];
  const r = p.planDay({ dayKey: T, nowMs: at(7), busy, tasks, workEnd: 1080 });
  const show = r.plan.map((x) => `${x.taskId} ${z.hhmm(x.startMs)}-${z.hhmm(x.endMs)}`);
  // f (heute, hoch) passt nicht; a (heute) braucht 2 Stunden: 12-14; c (überfällig) 08:00; b: Rest 08:45-09:00 zu kurz, also 14:00
  assert.deepEqual(show, ["c 08:00-08:45", "a 12:00-14:00", "b 14:00-14:30"]);
  assert.deepEqual(r.rest, ["f"]);
  // später Fälliges kommt erst ab „wichtig“ in den Tag
  const r3 = p.planDay({ dayKey: T, nowMs: at(7), busy: [], tasks: [{ id: "h", durMin: 30, prio: 3, due: "2026-12-20" }, { id: "i", durMin: 30, prio: 2, due: "2026-12-20" }] });
  assert.deepEqual(r3.plan.map((x) => x.taskId), ["h"]);
  // Aufschlag von 20 % wird auf 15 Minuten aufgerundet
  const r2 = p.planDay({ dayKey: T, nowMs: at(7), busy: [], tasks: [{ id: "x", durMin: 50, prio: 3 }], buffer: 0.2 });
  assert.equal((r2.plan[0].endMs - r2.plan[0].startMs) / 6e4, 60);
});

test("Belegt: frei markierte und abgelehnte Termine zählen nicht", () => {
  const evs = [
    { allDay: false, startMs: 1, endMs: 2, raw: {} },
    { allDay: false, startMs: 3, endMs: 4, raw: { transparency: "transparent" } },
    { allDay: true, startMs: 5, endMs: 6, raw: {} },
    { allDay: false, startMs: 7, endMs: 8, raw: { attendees: [{ self: true, responseStatus: "declined" }] } },
  ];
  assert.deepEqual(p.busyFrom(evs), [{ startMs: 1, endMs: 2 }]);
});

test("Kennungen sind gültige Pfadteile", () => {
  const id = p.newId();
  assert.match(id, /^t[0-9a-z]{10}$/);
  assert.notEqual(id, p.newId());
});

test("Frames: Fenster, Filter und bevorzugtes Einplanen", () => {
  const frames = [
    { id: "fokus", name: "Fokus", days: [4], start: 9 * 60, end: 11 * 60, filter: { plan: "arbeit" } },
    { id: "kurz", name: "Verwaltung", days: [0, 1, 2, 3, 4], start: 14 * 60, end: 15 * 60, filter: { maxDur: 30 } },
    { id: "sa", name: "Samstag", days: [5], start: 600, end: 700 },
  ];
  assert.deepEqual(p.frameWindows(frames, T).map((w) => [w.id, z.hhmm(w.startMs), z.hhmm(w.endMs)]), [["fokus", "09:00", "11:00"], ["kurz", "14:00", "15:00"]]);
  assert.equal(p.taskFits({ plan: "arbeit", durMin: 90 }, frames[0]), true);
  assert.equal(p.taskFits({ plan: "arbeit", bucket: "b1" }, { filter: { plan: "arbeit", bucket: "b2" } }), false);
  assert.equal(p.taskFits({ plan: "arbeit", bucket: "b2" }, { filter: { plan: "arbeit", bucket: "b2" } }), true);
  assert.equal(p.taskFits({ durMin: 90 }, frames[0]), false);
  assert.equal(p.taskFits({ durMin: 45 }, frames[1]), false);
  assert.equal(p.taskFits({ prio: 1 }, { filter: { minPrio: 2 } }), false);
  const tags = p.tagSlots([{ startMs: at(8), endMs: at(12) }], p.frameWindows(frames, T));
  assert.deepEqual(tags.map((x) => [z.hhmm(x.startMs), x.fid]), [["08:00", null], ["09:00", "fokus"], ["11:00", null]]);
  const tasks = [
    { id: "a", title: "Arbeit lang", plan: "arbeit", durMin: 60, prio: 3, createdAt: 1 },
    { id: "b", title: "Kurz", durMin: 15, prio: 2, createdAt: 2 },
    { id: "c", title: "Privat", durMin: 45, prio: 1, createdAt: 3 },
  ];
  const r = p.planDay({ dayKey: T, nowMs: at(7), busy: [], tasks, frames });
  const show = Object.fromEntries(r.plan.map((x) => [x.taskId, `${z.hhmm(x.startMs)} ${x.frameId || "-"}`]));
  assert.equal(show.a, "09:00 fokus"); // passender Frame zuerst
  assert.equal(show.b, "14:00 kurz");  // kurze Aufgabe in die Verwaltung
  assert.equal(show.c, "08:00 -");     // ohne passenden Frame lieber außerhalb der Frames
});

test("Mehrere Tage planen: Pause, Teilen, später Fälliges", () => {
  const d1 = "2026-12-07", d2 = "2026-12-08";
  const now = z.wallToMs(d1, 7 * 60);
  const busy = [{ startMs: z.wallToMs(d1, 9 * 60), endMs: z.wallToMs(d1, 17 * 60) }];
  const tasks = [
    { id: "a", durMin: 60, prio: 3, due: d1 },
    { id: "b", durMin: 30, prio: 2, due: d2 },
    { id: "c", durMin: 30, prio: 1, due: "2026-12-20" },
  ];
  const r = p.planDays({ dayKeys: [d1, d2], nowMs: now, busy, tasks, workStart: 480, workEnd: 1080, pause: 15 });
  const a = r.plan.find((x) => x.taskId === "a"), b = r.plan.find((x) => x.taskId === "b");
  assert.equal(z.hhmm(a.startMs), "08:00");
  assert.equal(z.hhmm(a.endMs), "09:00");
  assert.ok(b.startMs >= a.endMs + 15 * 6e4, "Pause nach dem Block");
  assert.ok(!r.plan.some((x) => x.taskId === "c"), "spät fällig und niedrig: nicht eingeplant");

  const big = [{ id: "g", durMin: 120, prio: 4, due: d1 }];
  const ohne = p.planDays({ dayKeys: [d1], nowMs: now, busy, tasks: big, workStart: 480, workEnd: 1080 });
  assert.equal(ohne.plan.length, 0, "ohne Teilen passt die große Aufgabe nicht");
  const geteilt = p.planDays({ dayKeys: [d1, d2], nowMs: now, busy, tasks: big, workStart: 480, workEnd: 1080, split: true, minChunk: 30 });
  const sum = geteilt.plan.filter((x) => x.taskId === "g").reduce((s, x) => s + (x.endMs - x.startMs), 0);
  assert.equal(sum, 120 * 6e4, "Teile ergeben zusammen die ganze Dauer");
  assert.ok(geteilt.plan.length >= 2);
});

test("Eingabezeile nimmt nur gültige Daten an", () => {
  assert.equal(p.parseQuick("Rechnung 31.11.", "2026-12-04").due ?? null, null);
  assert.equal(p.parseQuick("Rechnung 24.12.", "2026-12-04").due, "2026-12-24");
});

test("Zeitraum: Heute, Morgen, Tage aus dem Monatskalender", () => {
  assert.deepEqual(p.resolveRange(null, T), { kind: "heute", from: T, to: T });
  assert.deepEqual(p.resolveRange({ kind: "morgen" }, T), { kind: "morgen", from: "2026-12-05", to: "2026-12-05" });
  assert.deepEqual(p.resolveRange({ kind: "tage", from: "2026-12-09", to: "2026-12-12" }, T), { kind: "tage", from: "2026-12-09", to: "2026-12-12" });
  // nach Mitternacht: Anfang in der Vergangenheit rückt auf heute, ganz vergangen wird heute
  assert.deepEqual(p.resolveRange({ kind: "tage", from: "2026-12-01", to: "2026-12-06" }, T), { kind: "tage", from: T, to: "2026-12-06" });
  assert.deepEqual(p.resolveRange({ kind: "tage", from: "2026-11-20", to: "2026-12-03" }, T), { kind: "heute", from: T, to: T });
  assert.deepEqual(p.rangeKeys("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.deepEqual(p.rangeKeys("2026-12-09", "2026-12-09"), ["2026-12-09"]);
  assert.equal(p.rangeKeys("2026-12-01", "2027-06-01").length, p.MAX_RANGE);
  // Klicks: Tag, späterer Tag = Bereich, danach beginnt die Wahl neu; früherer Tag beginnt neu
  let s = p.pickRange(null, "2026-12-09");
  assert.deepEqual(s, { from: "2026-12-09", to: "2026-12-09" });
  s = p.pickRange(s, "2026-12-12");
  assert.deepEqual(s, { from: "2026-12-09", to: "2026-12-12" });
  assert.deepEqual(p.pickRange(s, "2026-12-15"), { from: "2026-12-15", to: "2026-12-15" });
  assert.deepEqual(p.pickRange({ from: "2026-12-09", to: "2026-12-09" }, "2026-12-07"), { from: "2026-12-07", to: "2026-12-07" });
  assert.deepEqual(p.pickRange({ from: "2026-12-09", to: "2026-12-09" }, "2026-12-09"), { from: "2026-12-09", to: "2026-12-09" });
  assert.equal(p.rangeKeys(...Object.values(p.pickRange({ from: "2026-12-01", to: "2026-12-01" }, "2027-03-01"))).length, p.MAX_RANGE);
});

test("Zeitraum: Morgen plant nur morgen, nach Ende der Planungszeit ist heute nichts frei", () => {
  const tasks = [{ id: "a", durMin: 60, prio: 3 }];
  const r = p.planDays({ dayKeys: p.rangeKeys("2026-12-05", "2026-12-05"), nowMs: at(21, 30), busy: [], tasks, workStart: 480, workEnd: 1320 });
  assert.deepEqual(r.plan.map((x) => [x.dayKey, z.hhmm(x.startMs)]), [["2026-12-05", "08:00"]]);
  assert.deepEqual(p.freeSlots({ dayKey: T, nowMs: at(22, 5), busy: [], workStart: 480, workEnd: 1320 }), []);
  assert.equal(p.freeSlots({ dayKey: T, nowMs: at(18, 20), busy: [], workStart: 480, workEnd: 1320 }).length, 1);
});

test("Passt nicht mehr: wichtigste zuerst (Priorität, dann Fälligkeit)", () => {
  const xs = [{ title: "c", prio: 2, due: null }, { title: "b", prio: 4, due: "2026-12-09" }, { title: "a", prio: 4, due: "2026-12-05" }, { title: "d", prio: 2, due: "2026-12-04" }, { title: "e", prio: 1 }];
  assert.deepEqual([...xs].sort(p.byUrgency).map((x) => x.title), ["a", "b", "d", "c", "e"]);
});

test("Nur Karten mit Dauer: ohne Dauer bleibt draußen, auch über mehrere Tage", () => {
  const d1 = "2026-12-07", d2 = "2026-12-08";
  const tasks = [
    { id: "fit", title: "Gewicht von 110 auf 80 kg", prio: 4, due: d1 }, // keine Dauer
    { id: "null", durMin: null, prio: 3 },
    { id: "null0", durMin: 0, prio: 3 },
    { id: "mit", durMin: 45, prio: 2 },
    { id: "zu", durMin: 30, prio: 2, done: true },
  ];
  const r = p.planDays({ dayKeys: [d1, d2], nowMs: z.wallToMs(d1, 7 * 60), busy: [], tasks, workStart: 480, workEnd: 1320, defaultMin: 30, needDur: true });
  assert.deepEqual(r.plan.map((x) => x.taskId), ["mit"]);
  assert.equal(r.plan[0].endMs - r.plan[0].startMs, 45 * 6e4);
  assert.deepEqual(r.noDur.sort(), ["fit", "null", "null0"]);
  assert.deepEqual(r.rest, [], "ohne Dauer zählt nicht als „passt nicht mehr“");
  // ohne needDur (Blocken von Hand) gilt die Standarddauer weiter
  const hand = p.planDay({ dayKey: d1, nowMs: z.wallToMs(d1, 7 * 60), busy: [], tasks: [{ id: "fit", prio: 4, due: d1 }], workStart: 480, workEnd: 1320, defaultMin: 30 });
  assert.equal(hand.plan[0].endMs - hand.plan[0].startMs, 30 * 6e4);
  assert.deepEqual(hand.noDur, []);
});

test("Tageshöchstmenge: höchstens 3 Stunden je Tag, Rest auf den nächsten Tag, sonst passt nicht mehr", () => {
  const d1 = "2026-12-07", d2 = "2026-12-08";
  const now = z.wallToMs(d1, 7 * 60);
  // vorhandener langer Termin zählt nicht zur Grenze
  const busy = [{ startMs: z.wallToMs(d1, 12 * 60), endMs: z.wallToMs(d1, 17 * 60) }];
  const tasks = ["a", "b", "c", "d", "e", "f", "g"].map((id, i) => ({ id, durMin: 60, prio: 4 - (i % 3), createdAt: i }));
  const r = p.planDays({ dayKeys: [d1, d2], nowMs: now, busy, tasks, workStart: 480, workEnd: 1320, needDur: true, maxDay: 180 });
  const per = (key) => r.plan.filter((x) => x.dayKey === key).reduce((s, x) => s + (x.endMs - x.startMs) / 6e4, 0);
  assert.equal(per(d1), 180);
  assert.equal(per(d2), 180);
  assert.equal(r.rest.length, 1, "der siebte Block passt in keinen Tag mehr");
  // Reihenfolge nach Priorität: die wichtigsten zuerst, die unwichtigste bleibt übrig
  assert.equal(tasks.find((t) => t.id === r.rest[0]).prio, 2);
  // was nicht mehr unter die Grenze passt, rutscht weiter, kleinere passen noch
  const mix = [{ id: "gross", durMin: 150, prio: 4 }, { id: "mittel", durMin: 60, prio: 3 }, { id: "klein", durMin: 30, prio: 2 }];
  const m = p.planDays({ dayKeys: [d1, d2], nowMs: now, busy: [], tasks: mix, workStart: 480, workEnd: 1320, needDur: true, maxDay: 180 });
  assert.deepEqual(m.plan.map((x) => [x.taskId, x.dayKey]), [["gross", d1], ["klein", d1], ["mittel", d2]]);
  // länger als die Grenze: ohne Teilen nie, mit Teilen über die Tage
  const lang = [{ id: "lang", durMin: 240, prio: 4 }];
  assert.deepEqual(p.planDays({ dayKeys: [d1, d2], nowMs: now, busy: [], tasks: lang, workStart: 480, workEnd: 1320, needDur: true, maxDay: 180 }).rest, ["lang"]);
  const t = p.planDays({ dayKeys: [d1, d2], nowMs: now, busy: [], tasks: lang, workStart: 480, workEnd: 1320, needDur: true, maxDay: 180, split: true, minChunk: 30 });
  assert.deepEqual(t.plan.map((x) => [x.dayKey, (x.endMs - x.startMs) / 6e4]), [[d1, 180], [d2, 60]]);
  // ohne Grenze wie bisher alles an einem Tag
  assert.equal(p.planDays({ dayKeys: [d1], nowMs: now, busy, tasks, workStart: 480, workEnd: 1320 }).plan.length, 7);
});

test("Luft: höchstens 90 Minuten am Stück, dann 30 Minuten frei", () => {
  const d1 = "2026-12-07", d2 = "2026-12-08";
  const now = z.wallToMs(d1, 7 * 60);
  const five = ["a", "b", "c", "d", "e"].map((id, i) => ({ id, durMin: 30, prio: 3, createdAt: i }));
  const opt = { dayKeys: [d1], nowMs: now, busy: [], workStart: 480, workEnd: 1320, needDur: true, maxDay: 180, ...p.AUTO };
  const times = (r) => r.plan.map((x) => `${z.hhmm(x.startMs)}-${z.hhmm(x.endMs)}`);
  assert.equal(p.AUTO.maxRunMin, 90);
  // drei 30-Minuten-Karten passen am Stück, danach Luft
  assert.deepEqual(times(p.planDays({ ...opt, tasks: five.slice(0, 3) })), ["08:00-08:30", "08:30-09:00", "09:00-09:30"]);
  assert.deepEqual(times(p.planDays({ ...opt, tasks: five })), ["08:00-08:30", "08:30-09:00", "09:00-09:30", "10:00-10:30", "10:30-11:00"]);
  // zwei 60-Minuten-Karten nicht direkt hintereinander
  const zwei = [{ id: "x", durMin: 60, prio: 4 }, { id: "y", durMin: 60, prio: 3 }];
  assert.deepEqual(times(p.planDays({ ...opt, tasks: zwei })), ["08:00-09:00", "09:30-10:30"]);
  // 120 Minuten: in Teile bis 90 Minuten mit Pause dazwischen
  const lang = p.planDays({ ...opt, tasks: [{ id: "l", durMin: 120, prio: 4 }], split: true, minChunk: 30 });
  assert.deepEqual(times(lang), ["08:00-09:30", "10:00-10:30"]);
  // ohne Teilen bleibt sie liegen; mit minChunk 120 (keine Teilung möglich) ebenso
  assert.deepEqual(p.planDays({ ...opt, tasks: [{ id: "l", durMin: 120, prio: 4 }] }).rest, ["l"]);
  assert.deepEqual(p.planDays({ ...opt, tasks: [{ id: "l", durMin: 120, prio: 4 }], split: true, minChunk: 120 }).rest, ["l"]);
  // Tagesgrenze 3 Stunden gilt weiter
  const tag = p.planDays({ ...opt, tasks: [{ id: "l", durMin: 240, prio: 4 }], split: true, minChunk: 30, dayKeys: [d1, d2] });
  const sum = (k) => tag.plan.filter((x) => x.dayKey === k).reduce((n, x) => n + (x.endMs - x.startMs) / 6e4, 0);
  assert.deepEqual([sum(d1), sum(d2)], [180, 60]);
  // nie mehr als 90 Minuten am Stück, auch mit Pause und Termin
  const many = Array.from({ length: 6 }, (_, i) => ({ id: "m" + i, durMin: [60, 30, 45, 15, 30, 15][i], prio: 4 - (i % 2), createdAt: i }));
  const all = p.planDays({ ...opt, dayKeys: [d1, d2], tasks: many, pause: 5, busy: [{ startMs: z.wallToMs(d1, 9 * 60 + 40), endMs: z.wallToMs(d1, 11 * 60) }] });
  for (const key of [d1, d2]) {
    const xs = all.plan.filter((x) => x.dayKey === key);
    let from = 0;
    for (let i = 0; i < xs.length; i++) {
      if (!i || xs[i].startMs - xs[i - 1].endMs >= 30 * 6e4) from = xs[i].startMs;
      assert.ok(xs[i].endMs - from <= 90 * 6e4, `über 90 Minuten am ${key}: ${times({ plan: xs })}`);
    }
    assert.ok(xs.every((x, i) => !i || x.startMs >= xs[i - 1].endMs + 5 * 6e4), "Pause zwischen allen Blöcken");
  }
  assert.equal(all.plan.length + all.rest.length, 6);
  // ohne Grenze wie bisher dicht an dicht
  assert.deepEqual(times(p.planDays({ ...opt, maxRunMin: 0, tasks: five.slice(0, 3) })), ["08:00-08:30", "08:30-09:00", "09:00-09:30"]);
});

test("Datensicherung: Dateiname, Aufbau, Prüfung und Einspielen", () => {
  assert.equal(p.backupFileName(new Date(2026, 11, 6)), "planer-sicherung-2026-12-06.json");
  const meta = { plans: [{ id: "p1", name: "A" }, { id: "p2", name: "B" }], frames: [{ id: "f1" }], settings: { buffer: 0.1 }, schema: 2 };
  const cards = [{ id: "t1", title: "x", done: true }, { id: "t2", title: "y" }];
  const b = p.buildBackup({ cards, meta, ui: { theme: "hell" }, now: Date.UTC(2026, 11, 6, 10) });
  assert.equal(b.version, 1); assert.equal(b.exportedAt, "2026-12-06T10:00:00.000Z");
  assert.equal(b.cards.length, 2); assert.equal(b.plans.length, 2);
  const r = p.parseBackup(JSON.stringify(b));
  assert.equal(r.ok, true); assert.equal(r.plans, 2); assert.equal(r.cards, 2); assert.equal(r.stand, b.exportedAt);
  assert.equal(p.parseBackup("{kaputt").ok, false);
  assert.equal(p.parseBackup("[]").ok, false);
  assert.equal(p.parseBackup(JSON.stringify({ plans: [], cards: [] })).ok, false);
  assert.equal(p.parseBackup(JSON.stringify({ version: 1, plans: [] })).ok, false);
  assert.equal(p.parseBackup(JSON.stringify({ version: 99, plans: [], cards: [] })).ok, false);
  assert.equal(p.parseBackup(JSON.stringify({ app: "andere", version: 1, plans: [], cards: [] })).ok, false);
  // Einspielen: gleiche Kennung überschreiben, Vorhandenes bleibt
  const cur = { plans: [{ id: "p1", name: "alt" }, { id: "p9", name: "nur hier" }], settings: { pause: 5, buffer: 0 } };
  const m = p.mergeBackup(r.data, cur);
  assert.deepEqual(m.meta.plans.map((x) => [x.id, x.name]), [["p1", "A"], ["p9", "nur hier"], ["p2", "B"]]);
  assert.deepEqual(m.meta.settings, { pause: 5, buffer: 0.1 });
  assert.equal(m.meta.frames.length, 1); assert.equal(m.cards.length, 2);
  // alte Daten ohne Felder
  assert.equal(p.mergeBackup(r.data, {}).meta.plans.length, 2);
});

test("Datensicherung nimmt Verworfen-Felder mit", () => {
  const c = { id: "t1", title: "x", done: true, doneAt: 5, discarded: true, discardReason: "doppelt" };
  const r = p.parseBackup(JSON.stringify(p.buildBackup({ cards: [c], meta: { plans: [] } })));
  assert.deepEqual(r.data.cards[0], c);
});

test("planDays: tier geht vor Rang und Fälligkeit", () => {
  const tasks = [
    { id: "dringend", durMin: 60, prio: 4, due: T, createdAt: 1 },
    { id: "ziel", durMin: 60, prio: 2, createdAt: 2 },
    { id: "top", durMin: 60, prio: 1, createdAt: 3 },
  ];
  const tier = (t) => ({ top: 0, ziel: 1 })[t.id] ?? 2;
  const ohne = p.planDays({ dayKeys: [T], nowMs: at(7), busy: [], tasks, workStart: 480, workEnd: 1080, maxDay: 120 });
  assert.deepEqual(ohne.plan.map((x) => x.taskId), ["dringend", "ziel"]);
  const mit = p.planDays({ dayKeys: [T], nowMs: at(7), busy: [], tasks, workStart: 480, workEnd: 1080, maxDay: 120, tier });
  assert.deepEqual(mit.plan.map((x) => x.taskId), ["top", "ziel"]);
  assert.deepEqual(mit.rest, ["dringend"]);
});
