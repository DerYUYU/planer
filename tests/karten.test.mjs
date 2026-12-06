import { test } from "node:test";
import assert from "node:assert/strict";
import * as k from "../src/karten.js";

const T = "2026-12-04"; // Freitag
const card = (id, x = {}) => k.normCard({ id, title: id, plan: "p1", bucket: "b1", order: 0, createdAt: 0, ...x });
const plan = { id: "p1", name: "Plan", buckets: [{ id: "b1", name: "To do" }, { id: "b2", name: "Läuft", color: "#3e8ee8" }, { id: "b3", name: "Fertig" }], labels: { 4: "Kunde" } };

test("Migration: Aufgaben aus Etappe 2 landen ohne Verlust im Plan Eingang", () => {
  const tasks = [
    { id: "t1", title: "Erste", note: "Notiz", durMin: 45, due: "2026-12-05", prio: 3, list: "eingang", done: false, createdAt: 10, block: { calId: "c", eventId: "e", startMs: 1, endMs: 2 }, source: { kind: "mail", link: "https://mail.example/1" } },
    { id: "t2", title: "Zweite", prio: 0, list: "larbeit", done: true, doneAt: 99, createdAt: 30 },
    { id: "t3", title: "Dritte", prio: 1, list: "larbeit", createdAt: 20 },
    { id: "t4", title: "Liste gibt es nicht mehr", prio: 2, list: "weg", createdAt: 5 },
  ];
  const meta = { lists: [{ id: "larbeit", name: "Arbeit" }, { id: "lleer", name: "Leer" }], settings: { workStart: 540 }, frames: [{ id: "f1", name: "Fokus", days: [0], start: 540, end: 600, filter: { list: "larbeit", minPrio: 2 } }, { id: "f2", name: "Frei", days: [1], start: 1, end: 2 }] };
  const r = k.migrate(tasks, meta, 1234);
  assert.equal(r.changed, true);
  assert.equal(r.meta.schema, 2);
  assert.deepEqual(r.meta.settings, meta.settings);
  assert.deepEqual(r.meta.lists, meta.lists); // alte Listen bleiben stehen
  assert.equal(r.meta.plans.length, 1);
  const p = r.meta.plans[0];
  assert.deepEqual([p.id, p.name, p.createdAt], ["eingang", "Eingang", 1234]);
  assert.deepEqual(p.buckets, [{ id: "b-eingang", name: "To do" }, { id: "b-larbeit", name: "Arbeit" }, { id: "b-lleer", name: "Leer" }]);
  assert.equal(r.tasks.length, 4);
  const by = Object.fromEntries(r.tasks.map((t) => [t.id, t]));
  // jedes alte Feld ist noch da
  for (const t of tasks) for (const [key, v] of Object.entries(t)) if (key !== "prio") assert.deepEqual(by[t.id][key], v, `${t.id}.${key}`);
  assert.deepEqual(r.tasks.map((t) => [t.id, t.plan, t.bucket, t.progress, t.prio, t.prioV1]), [
    ["t4", "eingang", "b-eingang", 0, 2, 2], ["t1", "eingang", "b-eingang", 0, 3, 3], ["t3", "eingang", "b-larbeit", 0, 1, 1], ["t2", "eingang", "b-larbeit", 2, 2, 0],
  ]);
  // Reihenfolge je Spalte nach Anlagezeit
  assert.ok(by.t4.order < by.t1.order && by.t3.order < by.t2.order);
  // Frame-Filter zeigt jetzt auf Plan und Spalte
  assert.deepEqual(r.meta.frames[0].filter, { minPrio: 2, plan: "eingang", bucket: "b-larbeit" });
  assert.deepEqual(r.meta.frames[1], meta.frames[1]);
  // zweiter Lauf ändert nichts mehr
  const again = k.migrate(r.tasks, r.meta, 9999);
  assert.deepEqual([again.changed, again.tasks.length], [false, 0]);
  assert.equal(again.meta, r.meta);
});

test("Migration: ohne Aufgaben entsteht kein Plan", () => {
  const r = k.migrate([], { lists: [{ id: "l1", name: "Arbeit" }] }, 1);
  assert.equal(r.changed, true);
  assert.deepEqual(r.meta.plans, []);
  assert.equal(r.meta.schema, 2);
  assert.deepEqual(k.migrate([], undefined, 1).meta, { plans: [], schema: 2 });
  assert.equal(k.migrate([], r.meta, 1).changed, false);
});

test("Migration: späte Aufgabe ohne Plan kommt hinter die vorhandenen Karten", () => {
  const meta = { schema: 2, plans: [{ id: "eingang", name: "Posteingang", buckets: [{ id: "b-eingang", name: "Umbenannt" }] }, { id: "p2", name: "Anderer", buckets: [{ id: "x", name: "To do" }] }], lists: [{ id: "l1", name: "Alt" }] };
  const tasks = [{ id: "a", plan: "eingang", bucket: "b-eingang", order: 4096 }, { id: "b", plan: "p2", bucket: "x", order: 1 }, { id: "neu", title: "vom anderen Gerät", createdAt: 7 }];
  const r = k.migrate(tasks, meta, 5);
  assert.deepEqual(r.tasks.map((t) => [t.id, t.plan, t.bucket, t.order]), [["neu", "eingang", "b-eingang", 4096 + k.ORDER_STEP]]);
  assert.deepEqual(r.meta.plans[0].buckets, meta.plans[0].buckets); // umbenannte Spalte bleibt, keine alte Liste kommt zurück
  assert.equal(r.meta.plans.length, 2);
});

test("Karte normieren: fehlende Felder, Fortschritt und erledigt bleiben im Takt", () => {
  const c = k.normCard({ id: "x", title: 5, done: true, labels: [1, 1, 99, "a"], checklist: [{ id: "c", text: 1, done: 1 }, null], due: "morgen", prio: 9 });
  assert.deepEqual([c.title, c.progress, c.done, c.prio, c.due, c.labels], ["5", 2, true, 2, null, [1]]);
  assert.deepEqual(c.checklist, [{ id: "c", text: "1", done: true }]);
  assert.equal(k.normCard({ id: "y", progress: 1, done: true }).done, false);
  assert.deepEqual(k.checkCount(k.normCard({ id: "z", checklist: [{ id: "1", done: true }, { id: "2" }, { id: "3" }] })), [1, 3]);
});

test("Ziehen: Platz zwischen Nachbarn, an den Rändern und in leerer Spalte", () => {
  const col = [card("a", { order: 1024 }), card("b", { order: 2048 }), card("c", { order: 3072 })];
  const x = card("x", { bucket: "b2", order: 500 });
  assert.deepEqual(k.placeCard([], x, 0, { bucket: "b1" }), [{ id: "x", order: 1024, bucket: "b1" }]);
  assert.deepEqual(k.placeCard(col, x, 0), [{ id: "x", order: 0 }]);
  assert.deepEqual(k.placeCard(col, x, 1), [{ id: "x", order: 1536 }]);
  assert.deepEqual(k.placeCard(col, x, 3), [{ id: "x", order: 4096 }]);
  assert.deepEqual(k.placeCard(col, x, 99), [{ id: "x", order: 4096 }]);
  // innerhalb der Spalte: die bewegte Karte zählt beim Index nicht mit
  assert.deepEqual(k.placeCard(col, col[0], 2), [{ id: "a", order: 4096 }]);
  assert.deepEqual(k.placeCard(col, col[2], 0), [{ id: "c", order: 0 }]);
  assert.deepEqual(k.placeCard(col, col[1], 1), [{ id: "b", order: 2048 }]);
  // nach dem Ablegen stimmt die Reihenfolge
  const after = (list, moved, index) => {
    const ch = new Map(k.placeCard(list, moved, index).map((p) => [p.id, p]));
    const all = [...list.filter((c) => c.id !== moved.id), moved].map((c) => ({ ...c, ...(ch.get(c.id) || {}) }));
    return all.sort(k.byOrder).map((c) => c.id).join("");
  };
  assert.equal(after(col, x, 1), "axbc");
  assert.equal(after(col, col[0], 2), "bca");
  assert.equal(after(col, col[2], 1), "acb");
});

test("Ziehen: ohne Lücke wird die Spalte neu durchgezählt", () => {
  const tight = [card("a", { order: 1 }), card("b", { order: 1.0001 }), card("c", { order: 1.0002 })];
  const ch = k.placeCard(tight, card("x", { order: 77 }), 1, { bucket: "b1" });
  assert.deepEqual(ch, [{ id: "a", order: 1024 }, { id: "x", order: 2048, bucket: "b1" }, { id: "b", order: 3072 }, { id: "c", order: 4096 }]);
  // viele Male an dieselbe Stelle: die Reihenfolge bleibt eindeutig
  let list = [card("a", { order: 1024 }), card("b", { order: 2048 })];
  for (let i = 0; i < 60; i++) {
    const n = card("n" + i);
    const m = new Map(k.placeCard(list, n, 1).map((p) => [p.id, p]));
    list = [...list, n].map((c) => ({ ...c, ...(m.get(c.id) || {}) })).sort(k.byOrder);
    assert.equal(list[0].id, "a");
    assert.equal(list[1].id, "n" + i);
    assert.equal(new Set(list.map((c) => c.order)).size, list.length);
  }
});

test("Spalten umordnen", () => {
  assert.deepEqual(k.moveItem(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(k.moveItem(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(k.moveItem(["a", "b", "c"], 1, 99), ["a", "c", "b"]);
  assert.deepEqual(k.moveItem(["a", "b"], 5, 0), ["a", "b"]);
});

test("Gruppieren nach Spalte, Fortschritt, Priorität und Label", () => {
  const cards = [
    card("a", { order: 2, progress: 1, prio: 4, labels: [4, 7] }),
    card("b", { order: 1, bucket: "b2", prio: 1 }),
    card("c", { order: 3, bucket: "weg", progress: 2, labels: [4] }),
  ];
  const keys = (by) => k.groupCards(cards, plan, by, T).map((g) => `${g.title}:${g.cards.map((c) => c.id).join("")}`);
  assert.deepEqual(keys("bucket"), ["To do:ac", "Läuft:b", "Fertig:"]); // unbekannte Spalte landet in der ersten
  assert.deepEqual(keys("progress"), ["Nicht begonnen:b", "In Arbeit:a", "Erledigt:c"]);
  assert.deepEqual(keys("prio"), ["Dringend:a", "Wichtig:", "Mittel:c", "Niedrig:b"]);
  assert.deepEqual(keys("label"), ["Kunde:ac", "Limette:a", "Ohne Label:b"]);
  assert.equal(k.groupCards(cards, plan, "bucket", T)[1].color, "#3e8ee8");
  assert.equal(k.groupCards(cards, plan, "label", T)[0].color, k.LABEL_COLORS[4][0]);
});

test("Gruppieren nach Fälligkeit und Ablegen in einer Gruppe", () => {
  const due = (d) => card("k" + d, { due: d });
  const cards = ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-13", "2026-12-14", null].map(due);
  assert.deepEqual(k.groupCards(cards, plan, "due", T).map((g) => [g.key, g.cards.length]), [["late", 1], ["today", 1], ["tomorrow", 1], ["week", 1], ["next", 2], ["later", 1], ["none", 1]]);
  const c = card("x", { due: "2026-12-20", start: "2026-12-18", labels: [1, 2] });
  assert.deepEqual(k.dropPatch(c, "due", "later", "today", T), { due: T, start: T });
  assert.deepEqual(k.dropPatch(c, "due", "later", "week", T), { due: "2026-12-06", start: "2026-12-06" });
  assert.deepEqual(k.dropPatch(c, "due", "later", "next", T), { due: "2026-12-07", start: "2026-12-07" });
  assert.deepEqual(k.dropPatch(card("y", { due: T }), "due", "today", "later", T), { due: "2026-12-14" });
  assert.deepEqual(k.dropPatch(c, "due", "later", "none", T), { due: null });
  assert.equal(k.dropPatch(c, "due", "later", "late", T), null);
  // am Samstag ist in „Diese Woche“ kein Tag mehr frei, am Sonntag beginnt „Nächste Woche“ erst am Dienstag
  assert.equal(k.dropPatch(c, "due", "later", "week", "2026-12-05"), null);
  assert.deepEqual(k.dropPatch(card("z"), "due", "none", "next", "2026-12-06"), { due: "2026-12-08" });
  // jede abgelegte Karte landet wirklich in der Zielgruppe
  for (const day of ["2026-12-01", "2026-12-04", "2026-12-06", "2026-12-31"]) for (const [g] of k.DUE_GROUPS) {
    const p = k.dropPatch(card("q"), "due", "none", g, day);
    if (p) assert.equal(k.dueGroup({ ...card("q"), ...p }, day), g, `${day} ${g}`);
  }
  assert.deepEqual(k.dropPatch(c, "progress", "0", "2", T), { progress: 2 });
  assert.deepEqual(k.dropPatch(c, "prio", "2", "4", T), { prio: 4 });
  assert.deepEqual(k.dropPatch(c, "label", "1", "5", T), { labels: [2, 5] });
  assert.deepEqual(k.dropPatch(c, "label", "1", "2", T), { labels: [2] });
  assert.deepEqual(k.dropPatch(c, "label", "1", "none", T), { labels: [2] });
  assert.deepEqual(k.dropPatch(card("n"), "label", "none", "3", T), { labels: [3] });
  assert.deepEqual(k.dropPatch(c, "bucket", "b1", "b2", T), { bucket: "b2" });
});

test("Filter und Suche", () => {
  const cards = [
    card("a", { title: "Angebot schreiben", prio: 4, due: "2026-12-01", labels: [4], note: "für Kunde Meier" }),
    card("b", { title: "Rechnung", prio: 2, due: T, progress: 1, checklist: [{ id: "1", text: "Porto prüfen" }] }),
    card("c", { title: "Altes Angebot", prio: 4, due: "2026-12-01", progress: 2 }),
    card("d", { title: "Ohne alles", prio: 1 }),
  ];
  const ids = (f) => cards.filter((c) => k.matchFilter(c, { ...k.emptyFilter(), ...f }, T)).map((c) => c.id).join("");
  assert.equal(ids({}), "abcd");
  assert.equal(ids({ prios: [4] }), "ac");
  assert.equal(ids({ prios: [4, 2] }), "abc");
  assert.equal(ids({ progress: [0, 1] }), "abd");
  assert.equal(ids({ dues: ["late"] }), "a"); // erledigte Karten sind nicht überfällig
  assert.equal(ids({ dues: ["today", "none"] }), "bd");
  assert.equal(ids({ labels: [4] }), "a");
  assert.equal(ids({ labels: [-1] }), "bcd");
  assert.equal(ids({ labels: [4, -1] }), "abcd");
  assert.equal(ids({ prios: [4], progress: [0] }), "a");
  assert.equal(ids({ q: "angebot" }), "ac");
  assert.equal(ids({ q: "meier angebot" }), "a");
  assert.equal(ids({ q: "porto" }), "b");
  assert.equal(k.filterCount({ ...k.emptyFilter(), prios: [1, 2], dues: ["late"], q: "x" }), 3);
});

test("Raster sortieren: leere Werte unten, Richtung wechselbar", () => {
  const cards = [
    card("a", { title: "Zebra", order: 1, due: "2026-12-10", prio: 1 }),
    card("b", { title: "apfel", order: 2, bucket: "b2", prio: 4, start: "2026-12-01", checklist: [{ id: "1", done: true }, { id: "2" }] }),
    card("c", { title: "Mitte", order: 0, bucket: "b2", due: "2026-12-05", progress: 2 }),
  ];
  const ids = (f, d = 1) => k.sortGrid(cards, f, d, plan).map((c) => c.id).join("");
  assert.equal(ids("order"), "acb");
  assert.equal(ids("title"), "bca");
  assert.equal(ids("title", -1), "acb");
  assert.equal(ids("due"), "cab");
  assert.equal(ids("due", -1), "acb"); // ohne Datum bleibt unten
  assert.equal(ids("prio", -1), "bca");
  assert.equal(ids("progress", -1), "cab");
  assert.equal(ids("start"), "bca");
  assert.equal(ids("bucket", -1), "cba");
  assert.equal(ids("check"), "bca");
});

test("Zeitplan: Zeitraum, Zeile und Ziehen auf einen Tag", () => {
  assert.equal(k.cardSpan(card("a")), null);
  assert.deepEqual(k.cardSpan(card("a", { due: "2026-12-10" })), { from: "2026-12-10", to: "2026-12-10" });
  assert.deepEqual(k.cardSpan(card("a", { start: "2026-12-08" })), { from: "2026-12-08", to: "2026-12-08" });
  assert.deepEqual(k.cardSpan(card("a", { start: "2026-12-08", due: "2026-12-10" })), { from: "2026-12-08", to: "2026-12-10" });
  assert.deepEqual(k.cardSpan(card("a", { start: "2026-12-12", due: "2026-12-10" })), { from: "2026-12-10", to: "2026-12-10" });
  const cards = [
    card("a", { due: "2026-12-09" }),
    card("b", { start: "2026-12-05", due: "2026-12-08" }),  // beginnt vor der Woche
    card("c", { start: "2026-12-12", due: "2026-12-16" }),  // endet nach der Woche
    card("d", { due: "2026-12-20" }),                       // außerhalb
    card("e"),                                              // ohne Datum
  ];
  const row = k.scheduleRow(cards, "2026-12-07", 7);
  assert.deepEqual(row.map((r) => [r.id, r.from, r.to, r.cutL, r.cutR]), [["a", 2, 2, false, false], ["b", 0, 1, true, false], ["c", 5, 6, false, true]]);
  // Ziehen: ohne Datum wird fällig, mit Zeitraum wandern Start und Fällig gemeinsam
  assert.deepEqual(k.dropOnDay(cards[4], "2026-12-11"), { due: "2026-12-11" });
  assert.deepEqual(k.dropOnDay(cards[0], "2026-12-11"), { due: "2026-12-11" });
  assert.deepEqual(k.dropOnDay(cards[1], "2026-12-10"), { start: "2026-12-10", due: "2026-12-13" });
  assert.deepEqual(k.dropOnDay(cards[1], "2026-12-10", 2), { start: "2026-12-08", due: "2026-12-11" }); // am dritten Tag angefasst
  assert.deepEqual(k.dropOnDay(card("s", { start: "2026-12-08" }), "2026-12-01"), { start: "2026-12-01" });
  assert.deepEqual(k.dropOnDay(cards[1], "2026-12-05"), { start: "2026-12-05", due: "2026-12-08" });
});

test("Diagramme: Stand nach Fortschritt, Spalte, Priorität und überfällig", () => {
  const cards = [
    card("a", { due: "2026-12-01", prio: 4 }),                   // überfällig, nicht begonnen
    card("b", { due: "2026-12-02", progress: 1, bucket: "b2" }), // überfällig, in Arbeit
    card("c", { due: "2026-12-01", progress: 2, bucket: "b3" }), // erledigt zählt nicht als überfällig
    card("d", { progress: 1 }),
    card("e", { due: "2026-12-24", bucket: "b2", prio: 1 }),
  ];
  const s = k.stats(cards, plan, T);
  assert.equal(s.total, 5);
  assert.deepEqual(s.counts, [2, 2, 1]);
  assert.equal(s.late, 2);
  assert.deepEqual(s.lateCards.map((c) => c.id), ["a", "b"]);
  assert.deepEqual(s.status, [1, 1, 2, 1]);
  assert.equal(s.status.reduce((x, y) => x + y, 0), s.total);
  assert.deepEqual(s.buckets.map((b) => [b.name, b.total, b.counts, b.late]), [["To do", 2, [1, 1, 0], 1], ["Läuft", 2, [1, 1, 0], 1], ["Fertig", 1, [0, 0, 1], 0]]);
  assert.deepEqual(s.prios.map((p) => [p.name, p.total, p.late]), [["Dringend", 1, 1], ["Wichtig", 0, 0], ["Mittel", 3, 1], ["Niedrig", 1, 0]]);
  assert.deepEqual(k.stats([], plan, T).status, [0, 0, 0, 0]);
});

test("Wiederkehrende Karten: nächste Fälligkeit und Folgekarte", () => {
  assert.equal(k.nextDue("2026-01-31", "monthly"), "2026-02-28");
  assert.equal(k.nextDue("2026-12-04", "weekdays"), "2026-12-07");
  assert.equal(k.nextDue("2026-12-04", "weekly"), "2026-12-11");
  assert.equal(k.nextDue("2028-02-29", "yearly"), "2029-02-28");
  const card = k.normCard({ id: "x", title: "Wochenbericht", plan: "p", bucket: "b", order: 1024, due: "2026-12-04", start: "2026-12-02", repeat: "weekly", checklist: [{ id: "c1", text: "A", done: true }], done: true, progress: 2 });
  const n = k.nextCard(card, "y", 5, "2026-12-04");
  assert.equal(n.id, "y");
  assert.equal(n.due, "2026-12-11");
  assert.equal(n.start, "2026-12-09");
  assert.equal(n.done, false);
  assert.equal(n.checklist[0].done, false);
  assert.equal(k.nextCard({ ...card, repeat: "" }, "z", 5, "2026-12-04"), null);
});

test("Automatisch einplanen: Schalter je Plan, Standard nach Namen", () => {
  assert.equal(k.autoPlanOn({ name: "Bachelorarbeit" }), true);
  assert.equal(k.autoPlanOn({ name: "Bewerbungen" }), false);
  assert.equal(k.autoPlanOn({ name: " bücher " }), false);
  assert.equal(k.autoPlanOn({ name: "Bücher" }), false); // zerlegtes ü
  assert.equal(k.autoPlanOn({ name: "Bewerbungen", autoPlan: true }), true); // bewusst gesetzt geht vor
  assert.equal(k.autoPlanOn({ name: "Firma", autoPlan: false }), false);
  assert.equal(k.autoPlanOn({ name: "Firma", autoPlan: "ja" }), true); // kaputter Wert: Standard
});

test("Automatisch einplanen: Spalten Erledigt, Gelesen, Später, Irgendwann, Ideen bleiben draußen", () => {
  for (const n of ["Erledigt", "erledigt ✓", "Gelesen", "Später lesen", "SPÄTER", "Spaeter", "Irgendwann", "Ideen", "Ideensammlung"]) assert.equal(k.skipBucket(n), true, n);
  for (const n of ["To do", "In Arbeit", "Bald erledigt", "Neue Ideen", "", null]) assert.equal(k.skipBucket(n), false, String(n));
  const pl = { id: "p1", name: "Firma", buckets: [{ id: "b1", name: "To do" }, { id: "b2", name: "Erledigt" }, { id: "b3", name: "Ideen und Wünsche" }] };
  assert.equal(k.autoPlannable(card("a", { bucket: "b1" }), pl), true);
  assert.equal(k.autoPlannable(card("b", { bucket: "b2" }), pl), false);
  assert.equal(k.autoPlannable(card("c", { bucket: "b3" }), pl), false);
  assert.equal(k.autoPlannable(card("d", { bucket: "weg" }), pl), true); // unbekannte Spalte sperrt nicht
  assert.equal(k.autoPlannable(card("e", { bucket: "b1", progress: 2 }), pl), false); // erledigt
  assert.equal(k.autoPlannable(card("f", { bucket: "b1" }), { ...pl, name: "Bewerbungen" }), false);
  assert.equal(k.autoPlannable(card("g", { bucket: "b1" }), null), false); // Plan gibt es nicht
});

test("Plan-Status: aktiv, später, abgeschlossen; nicht aktive fallen aus Einplanen, Karten bleiben", () => {
  assert.equal(k.planState({}), "aktiv");
  assert.equal(k.planState({ status: "kaputt" }), "aktiv");
  assert.equal(k.planState({ status: "spaeter" }), "spaeter");
  assert.equal(k.planStateName({ status: "abgeschlossen" }), "Abgeschlossen");
  assert.equal(k.isOpenPlan(null), false);
  const pl = { id: "p1", name: "Firma", buckets: [{ id: "b1", name: "To do" }] };
  assert.equal(k.autoPlannable(card("a", { bucket: "b1" }), { ...pl, status: "spaeter" }), false);
  assert.equal(k.autoPlannable(card("a", { bucket: "b1" }), { ...pl, status: "abgeschlossen" }), false);
  assert.equal(k.autoPlannable(card("a", { bucket: "b1" }), { ...pl, status: "aktiv" }), true);
  // Status setzen: Feld kommt und geht, sonst bleibt alles
  const fertig = k.withPlanState(pl, "abgeschlossen", 50);
  assert.deepEqual(fertig, { ...pl, status: "abgeschlossen", statusAt: 50 });
  const wieder = k.withPlanState(fertig, "aktiv", 60);
  assert.equal("status" in wieder, false);
  assert.equal(wieder.statusAt, 60);
  assert.deepEqual(wieder.buckets, pl.buckets);
  assert.equal(k.withPlanState(pl, "aktiv", 70), pl); // schon aktiv: unverändert
  assert.equal(k.withPlanState(pl, "weg", 70), pl); // unbekannter Status
  // Trennen: später vor abgeschlossen, innerhalb zuletzt geänderte zuerst
  const ps = [{ id: "a" }, { id: "b", status: "abgeschlossen", statusAt: 1 }, { id: "c", status: "spaeter", statusAt: 1 }, { id: "d", status: "abgeschlossen", statusAt: 9 }, { id: "e", status: "aktiv" }];
  const s = k.splitPlanStates(ps);
  assert.deepEqual(s.aktiv.map((x) => x.id), ["a", "e"]);
  assert.deepEqual(s.ruhend.map((x) => x.id), ["c", "d", "b"]);
  assert.deepEqual(k.splitPlanStates(null), { aktiv: [], ruhend: [] });
  // Regel: höchstens drei aktive
  assert.equal(k.activeLimitText([{}, {}, {}, { status: "spaeter" }]), "");
  assert.match(k.activeLimitText([{}, {}, {}, {}]), /^4 Pläne sind aktiv\. Die Regel sind höchstens 3/);
});

test("Planungszeit: Standard 08:00 bis 22:00, alter ungewählter Standard rückt nach, Gewähltes bleibt", () => {
  assert.deepEqual([k.planSettings(undefined).workStart, k.planSettings(undefined).workEnd], [480, 1320]);
  // früher beim Speichern einer anderen Einstellung mitgeschrieben
  const alt = k.planSettings({ workStart: 480, workEnd: 1080, buffer: 0.2 });
  assert.deepEqual([alt.workStart, alt.workEnd, alt.buffer], [480, 1320, 0.2]);
  // bewusst 08:00 bis 18:00 gewählt (Merker) oder andere Zeiten: bleiben
  assert.deepEqual(((s) => [s.workStart, s.workEnd])(k.planSettings({ workStart: 480, workEnd: 1080, workSet: true })), [480, 1080]);
  assert.deepEqual(((s) => [s.workStart, s.workEnd])(k.planSettings({ workStart: 540, workEnd: 1080 })), [540, 1080]);
  assert.deepEqual(((s) => [s.workStart, s.workEnd])(k.planSettings({ workStart: 540 })), [540, 1320]);
  // Höchstmenge je Tag: Standard 3 Stunden, gesetzte bleibt
  assert.equal(k.planSettings(undefined).autoMax, 180);
  assert.equal(k.planSettings({ autoMax: 300 }).autoMax, 300);
  assert.equal(k.planSettings({ defDur: 45 }).defDur, 45);
});

test("Zielarbeit: Standard nach Namen, eigener Wert gewinnt", async () => {
  const k = await import("../src/karten.js");
  const assert = (await import("node:assert/strict")).default;
  assert.equal(k.zielarbeitOn({ name: "Bachelorarbeit" }), true);
  assert.equal(k.zielarbeitOn({ name: " Allgemeine To-dos " }), false);
  assert.equal(k.zielarbeitOn({ name: "Allgemeine To-dos", zielarbeit: true }), true);
  assert.equal(k.zielarbeitOn({ name: "X", zielarbeit: false }), false);
  assert.equal(k.zielarbeitOn(undefined), true);
});

test("Sonstiges: überfällig und heute fällig bleiben oben", async () => {
  const k = await import("../src/karten.js");
  const assert = (await import("node:assert/strict")).default;
  const plans = new Map([["a", { id: "a", name: "Ziel" }], ["b", { id: "b", name: "Allgemeine To-dos" }]]);
  const cards = [
    { id: 1, plan: "a" }, { id: 2, plan: "b" }, { id: 3, plan: "b", due: "2026-12-05" },
    { id: 4, plan: "b", due: "2026-12-06" }, { id: 5, plan: "b", due: "2026-12-09" },
  ];
  const r = k.splitSonstiges(cards, plans, "2026-12-06");
  assert.deepEqual(r.oben.map((c) => c.id), [1, 3, 4]);
  assert.deepEqual(r.sonstiges.map((c) => c.id), [2, 5]);
});

test("Gebrauchte Zeit: Normalisierung, alte Karten ohne Feld, Abfrage, Zeile", () => {
  assert.equal(card("a").spentMin, null);
  assert.equal(card("a", { spentMin: "70" }).spentMin, 70);
  assert.equal(card("a", { spentMin: -5 }).spentMin, null);
  assert.equal(card("a", { spentMin: 5000 }).spentMin, null);
  assert.equal(k.spentOk(""), null);
  assert.deepEqual(k.spentChoices(45), [45, 15, 30, 60, 90]);
  assert.deepEqual(k.spentChoices(30), [30, 15, 60, 90]);
  assert.deepEqual(k.spentChoices(null), [15, 30, 60, 90]);
  assert.equal(k.askSpent(card("a"), true), true);
  assert.equal(k.askSpent(card("a", { spentMin: 20 }), true), false);
  assert.equal(k.askSpent(card("a"), false), false);
  assert.equal(k.spentLine(card("a", { durMin: 45, spentMin: 70 })), "geplant 45 Min., gebraucht 70 Min. (+25)");
  assert.equal(k.spentLine(card("a", { durMin: 45, spentMin: 30 })), "geplant 45 Min., gebraucht 30 Min. (−15)");
  assert.equal(k.spentLine(card("a", { durMin: 45 })), "");
});

test("Zeiterfassung: Normalisierung, Summe, kaputte Einträge", () => {
  const c = card("a");
  assert.deepEqual(c.timeLog, []);
  assert.equal(c.runningSince, null);
  const d = card("a", { timeLog: [{ start: 1000, end: 61000 }, { start: 5, end: 5 }, { start: "x", end: 9 }, null, { start: 9e3, end: 1e3 }, 7], runningSince: "kaputt" });
  assert.deepEqual(d.timeLog, [{ start: 1000, end: 61000 }]);
  assert.equal(d.runningSince, null);
  assert.equal(k.loggedMs(d), 60000);
  assert.equal(k.loggedMs(card("a", { timeLog: "nix" })), 0);
  assert.equal(k.loggedMs(card("a", { timeLog: [{ start: 0, end: 5 }, { start: 10, end: 20 }], runningSince: 100 }), 160), 10 + 60);
  assert.equal(k.loggedMs(null), 0);
});

test("Zeiterfassung: Start, Stopp, Wechsel", () => {
  const a = card("a"), b = card("b");
  assert.deepEqual(k.toggleTimer([a, b], "a", 1000), [{ id: "a", patch: { runningSince: 1000 } }]);
  const a2 = { ...a, runningSince: 1000 };
  // Stopp trägt den Lauf ein
  assert.deepEqual(k.toggleTimer([a2, b], "a", 4000), [{ id: "a", patch: { timeLog: [{ start: 1000, end: 4000 }], runningSince: null } }]);
  // Start von b beendet a zuerst
  assert.deepEqual(k.toggleTimer([a2, b], "b", 4000), [{ id: "a", patch: { timeLog: [{ start: 1000, end: 4000 }], runningSince: null } }, { id: "b", patch: { runningSince: 4000 } }]);
  // Lauf ohne Dauer (Uhr zurück) wird nicht eingetragen
  assert.deepEqual(k.stopPatch(a2, 500), { timeLog: [], runningSince: null });
  assert.deepEqual(k.toggleTimer([a, b], "zz", 1), []);
  assert.deepEqual(k.toggleTimer([card("d", { done: true })], "d", 1), []);
  assert.equal(k.runningCard([a, a2, b]).id, "a");
  assert.equal(k.runningCard([a, b]), null);
});

test("Zeiterfassung: Abhaken setzt spentMin aus der Summe", () => {
  const run = card("a", { runningSince: 0 + 1000, timeLog: [{ start: 1, end: 1 + 20 * 6e4 }] });
  const p = k.finishPatch(run, 1000 + 10 * 6e4);
  assert.equal(p.runningSince, null);
  assert.equal(p.spentMin, 30);
  assert.equal(p.timeLog.length, 2);
  assert.equal(k.askSpent({ ...run, ...p }, true), false);
  // vorhandenes spentMin bleibt; ohne Einträge nichts gesetzt
  assert.equal(k.finishPatch(card("a", { spentMin: 5, timeLog: [{ start: 1, end: 6e5 }] }), 9).spentMin, undefined);
  assert.deepEqual(k.finishPatch(card("a"), 9), {});
  // kurzer Lauf (unter 30 s) wird trotzdem als 1 Min. eingetragen, damit keine Abfrage kommt
  assert.equal(k.finishPatch(card("a", { timeLog: [{ start: 1000, end: 11000 }] }), 20000).spentMin, 1);
  assert.equal(k.finishPatch(card("a", { runningSince: 1000 }), 6000).spentMin, 1);
});

test("Zeiterfassung: Anzeigetexte", () => {
  assert.equal(k.clockText(0), "00:00");
  assert.equal(k.clockText(65999), "01:05");
  assert.equal(k.clockText(3725000), "1:02:05");
  assert.equal(k.clockText(-5), "00:00");
  assert.equal(k.loggedText(0), "");
  assert.equal(k.loggedText(20000), "< 1 Min");
  assert.equal(k.loggedText(65 * 6e4), "1 Std 5 Min");
  assert.equal(k.loggedText(12 * 6e4), "12 Min");
});

test("Zeiterfassung: Sicherung nimmt timeLog und runningSince mit", async () => {
  const p = await import("../src/planer.js");
  const c = card("a", { timeLog: [{ start: 1000, end: 5000 }], runningSince: 9000 });
  const r = p.parseBackup(JSON.stringify(p.buildBackup({ cards: [c], meta: { plans: [{ id: "p1" }] }, now: 1 })));
  assert.equal(r.ok, true);
  const back = k.normCard(r.data.cards[0]);
  assert.deepEqual(back.timeLog, [{ start: 1000, end: 5000 }]);
  assert.equal(back.runningSince, 9000);
});

// ---------- Fokus-Warteschlange ----------
test("Fokus: Zeitblock heute zuerst nach Startzeit, dann Überfällig, Heute fällig, vorgemerkt, Sonstiges; erledigte fehlen", () => {
  const at = (h) => new Date(`${T}T${String(h).padStart(2, "0")}:00:00`).getTime();
  const cards = [
    card("sonst", { myDay: T }), card("vorg", { myDay: T }), card("heute", { due: T, order: 2 }), card("spaet", { due: "2026-12-01" }),
    card("b2", { due: T }), card("b1"), card("fertig", { due: T, progress: 2 }), card("egal", { due: "2027-01-01" }),
  ];
  const plans = new Map([["p1", { ...plan, zielarbeit: true }]]);
  const blocks = { b2: { startMs: at(14), endMs: at(15) }, b1: { startMs: at(9), endMs: at(10) } };
  const ids = (cs, ps = plans, bl = blocks) => k.focusQueue(cs, ps, T, (c) => bl[c.id] || null, at(8)).map((c) => c.id);
  assert.deepEqual(ids(cards), ["b1", "b2", "spaet", "heute", "sonst", "vorg"]);
  // Plan ohne Zielarbeit: vorgemerkte Karten kommen zuletzt (Sonstiges)
  const plans2 = new Map([["p1", { ...plan, zielarbeit: false }]]);
  assert.deepEqual(ids([card("v", { myDay: T }), card("u", { due: "2026-12-01" })], plans2, {}), ["u", "v"]);
  assert.deepEqual(ids([], plans), []);
  assert.deepEqual(ids([card("x", { progress: 2, myDay: T })], plans, {}), []);
});

test("Fokus: Block von gestern zählt nicht als heute, nächste Karte ohne die aktuelle", () => {
  const ms = new Date("2026-12-03T10:00:00").getTime();
  const c = card("alt", { myDay: T });
  assert.deepEqual(k.focusQueue([c], new Map([["p1", { ...plan, zielarbeit: true }]]), T, () => ({ startMs: ms, endMs: ms + 36e5 }), Date.now()).map((x) => x.id), ["alt"]);
  const q = [card("a"), card("b"), card("c")];
  assert.equal(k.focusNext(q, "a").id, "b");
  assert.equal(k.focusNext(q, "c").id, "a");
  assert.equal(k.focusNext([card("a")], "a"), null);
  assert.equal(k.focusNext([card("a"), card("b", { progress: 2 })], "a"), null);
  assert.equal(k.focusNext(q, "weg").id, "a");
});

// ---------- Wochenziel ----------
const ms = (key, h = 12) => z.wallToMs(key, h * 60);
import * as z from "../src/zeit.js";

test("Wochenschlüssel nach ISO, auch über den Jahreswechsel", () => {
  assert.equal(k.weekKey("2026-12-06"), "2026-W49"); // Sonntag
  assert.equal(k.weekKey("2026-11-30"), "2026-W49"); // Montag
  assert.equal(k.weekKey("2027-01-01"), "2026-W53");
  assert.equal(k.weekKey("2027-01-04"), "2027-W01");
  assert.equal(k.weekKey("2024-12-30"), "2025-W01");
});

test("Wochenziel: Überschreibung ersetzt nur den Wert dieser Woche", () => {
  const pl = { id: "p1", weekGoal: { kind: "stunden", value: 6 }, weekGoalOverrides: { "2026-W49": 3 } };
  assert.deepEqual(k.weekGoalFor(pl, "2026-12-04"), { kind: "stunden", value: 3, override: true });
  assert.deepEqual(k.weekGoalFor(pl, "2026-12-08"), { kind: "stunden", value: 6, override: false });
  assert.equal(k.weekGoalFor({ id: "p1" }, T), null);
  assert.equal(k.weekGoalFor({ weekGoal: { kind: "x", value: 3 } }, T), null);
  assert.equal(k.weekGoalFor({ weekGoal: { kind: "anzahl", value: 0 } }, T), null);
  assert.deepEqual(k.withWeekOverride({ "2026-W48": 2 }, T, "4,5"), { "2026-W48": 2, "2026-W49": 4.5 });
  assert.deepEqual(k.withWeekOverride({ "2026-W49": 2 }, T, ""), {});
});

test("Wochenfortschritt: Stunden aus timeLog der Woche, ersatzweise spentMin erledigter Karten", () => {
  const H = 36e5;
  const cards = [
    // Eintrag halb vor der Woche (Sonntag 23:00 bis Montag 01:00): nur die Stunde in der Woche zählt
    card("a", { timeLog: [{ start: z.wallToMs("2026-11-30", 0) - H, end: z.wallToMs("2026-11-30", 0) + H }, { start: ms("2026-12-02"), end: ms("2026-12-02") + 30 * 6e4 }] }),
    card("b", { progress: 2, doneAt: ms("2026-12-03"), spentMin: 60 }),
    card("c", { progress: 2, doneAt: ms("2026-11-27"), spentMin: 90 }), // letzte Woche
    card("d", { progress: 2, doneAt: ms("2026-12-04"), spentMin: 45, timeLog: [{ start: ms("2026-12-04"), end: ms("2026-12-04") + 15 * 6e4 }] }), // Einträge gehen vor
    card("e", { spentMin: 30 }), // nicht erledigt
  ];
  assert.deepEqual(k.weekProgress(cards, "stunden", "2026-12-06"), { kind: "stunden", done: 60 + 30 + 60 + 15 });
  assert.deepEqual(k.weekProgress(cards, "anzahl", "2026-12-06"), { kind: "anzahl", done: 2 });
  assert.equal(k.weekProgress(cards, "anzahl", "2026-12-07").done, 0); // nächste Woche
});

test("Wochenziel: Anzeige und Stand je Plan", () => {
  assert.deepEqual(k.goalText("stunden", 270, 6), { text: "4,5 von 6 Std.", frac: 0.75, reached: false });
  assert.deepEqual(k.goalText("anzahl", 4, 3), { text: "4 von 3", frac: 1, reached: true });
  const pl = { id: "p1", weekGoal: { kind: "anzahl", value: 3 } };
  const st = k.planGoalStatus(pl, [card("a", { progress: 2, doneAt: ms("2026-12-02") }), card("b", { plan: "p2", progress: 2, doneAt: ms("2026-12-02") }), card("c", { progress: 2, doneAt: ms("2026-12-03") })], T);
  assert.equal(st.text, "2 von 3");
  assert.equal(k.planGoalStatus({ id: "p1" }, [], T), null);
});

test("Wochen-Kapazität: verbleibende Tage ab heute bis Sonntag", () => {
  assert.deepEqual(k.capacityDays(T, T), ["2026-12-04", "2026-12-05", "2026-12-06"]); // Freitag bis Sonntag
  assert.deepEqual(k.capacityDays("2026-12-09", T), ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]); // nächste Woche ganz
  assert.deepEqual(k.capacityDays("2026-11-25", T), []); // vergangene Woche
});

test("Wochen-Kapazität: Tagesgrenze, offene Stunden-Ziele, Anzahl-Ziele zählen nicht", () => {
  const plans = [
    { id: "p1", name: "Masterarbeit", weekGoal: { kind: "stunden", value: 10 } },
    { id: "p2", name: "Sport", weekGoal: { kind: "stunden", value: 2 } },
    { id: "p3", name: "Bücher", weekGoal: { kind: "anzahl", value: 3 } },
    { id: "p4", name: "Ohne Ziel" },
  ];
  const cards = [
    card("a", { timeLog: [{ start: ms("2026-12-02"), end: ms("2026-12-02") + 3 * 36e5 }] }), // 3 Std. Masterarbeit erfasst
    card("b", { plan: "p2", timeLog: [{ start: ms("2026-12-01"), end: ms("2026-12-01") + 3 * 36e5 }] }), // Sport übererfüllt
    card("c", { timeLog: [{ start: ms("2026-11-25"), end: ms("2026-11-25") + 5 * 36e5 }] }), // letzte Woche
  ];
  // Freitag 5 Std. frei, Samstag 2 Std., Sonntag nichts: mit Grenze 3 Std. je Tag zählen 3 + 2
  const cap = k.weekCapacity({ freeByDay: [300, 120, 0], maxDay: 180, plans, cards, dayKey: T });
  assert.equal(cap.freeMin, 300);
  assert.deepEqual(cap.goals, [{ id: "p1", name: "Masterarbeit", min: 420 }, { id: "p2", name: "Sport", min: 0 }]);
  assert.equal(cap.goalMin, 420);
  assert.equal(cap.over, true);
  assert.equal(cap.shortMin, 120);
  assert.equal(k.capacityText(cap), "Diese Woche frei: 5 Std., Wochenziele offen: 7 Std.");
  // ohne Grenze zählt alles; ohne Stunden-Ziele nur die freie Zeit
  const free = k.weekCapacity({ freeByDay: [300, 125, -5], maxDay: 0, plans: [plans[2], plans[3]], cards, dayKey: T });
  assert.deepEqual([free.freeMin, free.goalMin, free.over], [425, 0, false]);
  assert.equal(k.capacityText(free, "KW 50"), "KW 50 frei: 7 Std.");
  assert.equal(k.hoursText(150), "2,5 Std.");
  assert.equal(k.hoursText(70), "1 Std.");
  assert.equal(k.hoursText(0), "0 Std.");
});

test("Heute erledigt: Tagesgrenze, offene und alte Karten ohne doneAt zählen nicht", () => {
  const at = (s) => z.wallToMs(s.slice(0, 10), +s.slice(11, 13) * 60 + +s.slice(14, 16));
  const cs = [
    card("a", { progress: 2, doneAt: at("2026-12-06 09:00") }),
    card("b", { progress: 2, doneAt: at("2026-12-06 23:59") }),
    card("c", { progress: 2, doneAt: at("2026-12-07 00:00") }),
    card("d", { progress: 2, doneAt: at("2026-12-05 23:59") }),
    card("e", { progress: 2 }), // alt, ohne doneAt
    card("f", { progress: 1, doneAt: at("2026-12-06 10:00") }),
  ];
  assert.deepEqual(k.doneOnDay(cs, "2026-12-06").map((c) => c.id), ["a", "b"]);
  assert.deepEqual(k.doneToday(cs, "2026-12-06").map((c) => c.id), ["b", "a"]);
  assert.deepEqual(k.doneOnDay(null, "2026-12-06"), []);
});

test("Häkchen im Kalender: nahe Zeitpunkte bekommen eigene Spuren", () => {
  assert.deepEqual(k.markLanes([60, 61, 62, 120, 130], 14), [0, 1, 2, 0, 1]);
  assert.deepEqual(k.markLanes([], 14), []);
});

// ---------- Verwerfen statt Löschen ----------
test("isEmptyCard: nur wirklich leere Karten", () => {
  assert.equal(k.isEmptyCard(card("a")), true);
  assert.equal(k.isEmptyCard(card("a", { note: "  \n " })), true);
  assert.equal(k.isEmptyCard(card("a", { note: "x" })), false);
  assert.equal(k.isEmptyCard(card("a", { checklist: [{ id: "1", text: "", done: false }] })), false);
  assert.equal(k.isEmptyCard(card("a", { comments: [{ id: "1", text: "t" }] })), false);
  assert.equal(k.isEmptyCard(card("a", { links: [{ id: "1", url: "https://x.de" }] })), false);
  assert.equal(k.isEmptyCard(card("a", { timeLog: [{ start: 1000, end: 2000 }] })), false);
  assert.equal(k.isEmptyCard(card("a", { runningSince: 5000 })), false);
  assert.equal(k.isEmptyCard(card("a", { spentMin: 20 })), false);
  assert.equal(k.isEmptyCard(null), true);
});

test("discardBucket: Spalte Erledigt ohne Groß/Klein, sonst bleibt die Karte", () => {
  const withDone = { ...plan, buckets: [...plan.buckets, { id: "b9", name: " ERLEDIGT " }] };
  assert.equal(k.doneBucketId(withDone), "b9");
  assert.equal(k.doneBucketId(plan), null);
  assert.equal(k.discardBucket(card("a", { bucket: "b2" }), withDone), "b9");
  assert.equal(k.discardBucket(card("a", { bucket: "b2" }), plan), "b2");
});

test("discardPatch: erledigt und verworfen, Grund gekürzt, ans Ende der Spalte Erledigt", () => {
  const withDone = { ...plan, buckets: [...plan.buckets, { id: "b9", name: "Erledigt" }] };
  const c = card("a", { bucket: "b2" }), other = card("o", { bucket: "b9", order: 3000 }), elsewhere = card("e", { bucket: "b9", plan: "p2", order: 9e6 });
  const pt = k.discardPatch(c, "  nicht mehr nötig ", withDone, [c, other, elsewhere], 777);
  assert.deepEqual(pt, { progress: 2, done: true, doneAt: 777, discarded: true, discardReason: "nicht mehr nötig", bucket: "b9", fromBucket: "b2", order: 3000 + k.ORDER_STEP });
  const stay = k.discardPatch(c, undefined, plan, [c], 1);
  assert.equal("bucket" in stay, false);
  assert.equal(stay.discardReason, "");
  assert.equal(k.discardPatch(c, "x".repeat(500), plan, [c], 1).discardReason.length, 300);
});

test("normCard: alte Karten ohne Felder, Verworfen nur bei erledigten Karten", () => {
  const old = card("a");
  assert.equal(old.discarded, false);
  assert.equal(old.discardReason, "");
  const d = card("b", { progress: 2, discarded: true, discardReason: "Grund" });
  assert.equal(d.discarded, true);
  assert.equal(d.discardReason, "Grund");
  assert.equal(card("c", { progress: 0, discarded: true, discardReason: "x" }).discarded, false);
});

test("Verworfene Karten zählen nicht im Wochenziel und nicht in Heute erledigt", () => {
  const at = Date.parse("2026-12-03T10:00:00Z");
  const ok = card("a", { progress: 2, doneAt: at, spentMin: 30 }), no = card("b", { progress: 2, doneAt: at, spentMin: 60, discarded: true });
  assert.equal(k.weekProgress([ok, no], "anzahl", T).done, 1);
  assert.equal(k.weekProgress([ok, no], "stunden", T).done, 30);
  assert.deepEqual(k.doneOnDay([ok, no], "2026-12-03").map((c) => c.id), ["a"]);
});

test("Fokus-Uhr: Stoppuhr oder Rest bis zur geplanten Dauer, Sekunden ausblendbar, leiser Hinweis", () => {
  const t0 = 1_000_000_000_000, c = { durMin: 30, timeLog: [{ start: t0, end: t0 + 10 * 6e4 + 20e3 }] }; // 10:20 erfasst
  assert.equal(k.minutesText(65), "1 Std 5 Min");
  assert.equal(k.minutesText(-3), "0 Min");
  // Stoppuhr wie bisher, ohne Sekunden abgerundet
  assert.deepEqual(k.focusClock(c, t0, {}), { rest: false, text: "10:20", label: "Erfasste Zeit", sub: "30 Min geplant", over: false, canRest: true });
  assert.equal(k.focusClock(c, t0, { sec: false }).text, "10 Min");
  // Rest: mit Sekunden genau, ohne Sekunden aufgerundet
  const r = k.focusClock(c, t0, { rest: true });
  assert.equal(r.text, "19:40"); assert.equal(r.label, "Restzeit"); assert.equal(r.sub, "Rest von 30 Min");
  assert.equal(k.focusClock(c, t0, { rest: true, sec: false }).text, "20 Min");
  // laufender Timer zählt mit; erreicht: „+n“, Hinweis mit Pausenvorschlag, kein Alarm
  const run = { ...c, runningSince: t0 + 20 * 6e4 };
  const o = k.focusClock(run, t0 + 45 * 6e4, { rest: true, sec: false }, 10);
  assert.equal(o.over, true); assert.equal(o.text, "+5 Min");
  assert.equal(o.sub, "Geplante Dauer erreicht · Vorschlag: 10 Min Pause");
  assert.equal(k.focusClock(run, t0 + 45 * 6e4, {}, 0).sub, "Geplante Dauer erreicht");
  assert.equal(k.focusClock(run, t0 + 45 * 6e4, {}).text, "35:20");
  // ohne Schätzung kein Rest-Modus
  const n = k.focusClock({ timeLog: c.timeLog }, t0, { rest: true, sec: false }, 10);
  assert.deepEqual([n.rest, n.canRest, n.text, n.sub, n.over], [false, false, "10 Min", "", false]);
});

test("Wichtigste: je Tag eine, Umschalten löst die alte, erledigte zählen nicht, Fokus zuerst", () => {
  const cs = [card("a", { wichtig: T }), card("b"), card("c", { wichtig: "2026-12-03" }), card("d", { progress: 2 })];
  assert.equal(k.topCard(cs, T).id, "a");
  assert.equal(k.topCard([card("a", { wichtig: T, progress: 2 })], T), null);
  assert.deepEqual(k.toggleTop(cs, "b", T), [{ id: "a", patch: { wichtig: null } }, { id: "b", patch: { wichtig: T } }]);
  assert.deepEqual(k.toggleTop(cs, "a", T), [{ id: "a", patch: { wichtig: null } }]);
  assert.deepEqual(k.toggleTop(cs, "d", T), []);
  assert.deepEqual(k.toggleTop(cs, "weg", T), []);
  const plans = new Map([["p1", { ...plan, zielarbeit: true }]]);
  const q = k.focusQueue([card("x", { due: "2026-12-01" }), card("w", { wichtig: T })], plans, T, () => null, Date.now());
  assert.deepEqual(q.map((c) => c.id), ["w", "x"]);
  // Folgekarte einer wiederkehrenden Wichtigsten ist nicht automatisch die Wichtigste
  assert.equal(k.nextCard(card("r", { wichtig: T, repeat: "daily", due: T }), "r2", 1, T).wichtig, null);
});

test("Einplan-Stufe: Wichtigste, dann Zielarbeit-Pläne in Rangfolge, dann der Rest", () => {
  const pl = [{ id: "p1", name: "Thesis" }, { id: "p2", name: "Allgemeine To-dos" }, { id: "p3", name: "Kurs", zielarbeit: true }];
  assert.equal(k.planTier(card("a", { plan: "p2", wichtig: T }), pl, T), 0);
  assert.equal(k.planTier(card("a", { plan: "p1" }), pl, T), 1);
  assert.equal(k.planTier(card("a", { plan: "p3" }), pl, T), 2);
  assert.equal(k.planTier(card("a", { plan: "p2" }), pl, T), 3);
  assert.equal(k.planTier(card("a", { plan: "p1", wichtig: "2026-12-03" }), pl, T), 1);
});

test("Heute erledigt mit Tagesgrenze: nach Mitternacht Erledigtes zählt zum Vortag", () => {
  const at = (key, min) => z.wallToMs(key, min);
  const cs = [
    { id: "abend", done: true, doneAt: at("2026-12-05", 22 * 60) },
    { id: "nacht", done: true, doneAt: at("2026-12-06", 90) },
    { id: "frueh", done: true, doneAt: at("2026-12-06", 5 * 60) },
  ];
  assert.deepEqual(k.doneOnDay(cs, "2026-12-05").map((c) => c.id), ["abend"]);
  assert.deepEqual(k.doneOnDay(cs, "2026-12-05", 240).map((c) => c.id), ["abend", "nacht"]);
  assert.deepEqual(k.doneToday(cs, "2026-12-06", 240).map((c) => c.id), ["frueh"]);
  assert.equal(k.planSettings({}).dayStart, 0);
  assert.equal(k.planSettings({ dayStart: 240 }).dayStart, 240);
});

test("planByName: Plan „Planer-Wünsche“ finden, sonst null", () => {
  const plans = [{ id: "p1", name: "Arbeit" }, { id: "p2", name: " planer-wünsche " }];
  assert.equal(k.WUNSCH_PLAN, "Planer-Wünsche");
  assert.equal(k.planByName(plans, k.WUNSCH_PLAN)?.id, "p2");
  assert.equal(k.planByName([{ id: "p1", name: "Arbeit" }], k.WUNSCH_PLAN), null);
  assert.equal(k.planByName(null, k.WUNSCH_PLAN), null);
  assert.equal(k.planByName(plans, "  "), null);
});

test("Kleine Belohnung: nur gerade eben erledigte Karten bekommen die Häkchen-Animation", () => {
  const d = card("a", { done: true, progress: 2, doneAt: 1000 });
  assert.equal(k.freshDone(d, 1000), 0);
  assert.equal(k.freshDone(d, 1000 + k.REWARD_MS - 1), k.REWARD_MS - 1);
  assert.equal(k.freshDone(d, 1000 + k.REWARD_MS), null); // vorbei
  assert.equal(k.freshDone(d, 999), null); // Uhr zurück: nichts
  assert.equal(k.freshDone(card("b", { doneAt: 1000 }), 1000), null); // offen
  assert.equal(k.freshDone(card("c", { done: true, doneAt: null }), 1000), null);
  assert.equal(k.freshDone(null, 1000), null);
  const list = [d, card("e", { done: true, doneAt: 1300 }), card("f", { done: true, doneAt: 1 })];
  assert.equal(k.freshestDone(list, 1400), 100);
  assert.equal(k.freshestDone(list, 5000), null);
  assert.equal(k.freshestDone([], 5000), null);
});

test("doneColumnPatch: abhaken wandert nach „Erledigt“, wieder öffnen zurück, Ziehen ändert den Status", () => {
  const plan = { id: "p1", buckets: [{ id: "b1", name: "To do" }, { id: "b2", name: "Doing" }, { id: "be", name: "Erledigt" }] };
  const cards = [{ id: "x", plan: "p1", bucket: "be", order: 3000 }];
  const c = { id: "c1", plan: "p1", bucket: "b2", done: false, order: 1000 };
  assert.deepEqual(k.doneColumnPatch(c, { progress: 2 }, plan, cards), { bucket: "be", fromBucket: "b2", order: 3000 + k.ORDER_STEP });
  const d = { ...c, bucket: "be", done: true, fromBucket: "b2" };
  assert.deepEqual(k.doneColumnPatch(d, { progress: 0 }, plan, cards), { bucket: "b2", fromBucket: null, order: k.ORDER_STEP });
  assert.equal(k.doneColumnPatch({ ...d, fromBucket: "weg" }, { progress: 1 }, plan, cards).bucket, "b1", "alte Spalte gelöscht: erste Spalte");
  assert.deepEqual(k.doneColumnPatch(c, { bucket: "be", order: 5 }, plan, cards), { progress: 2, fromBucket: "b2" });
  assert.deepEqual(k.doneColumnPatch(d, { bucket: "b1", order: 5 }, plan, cards), { progress: 0, fromBucket: null });
  assert.deepEqual(k.doneColumnPatch(c, { bucket: "b1" }, plan, cards), {}, "zwischen offenen Spalten nichts");
  assert.deepEqual(k.doneColumnPatch(c, { progress: 2, bucket: "be" }, plan, cards), {}, "Verwerfen setzt beides selbst");
  assert.deepEqual(k.doneColumnPatch(c, { progress: 2 }, { id: "p1", buckets: [{ id: "b1", name: "To do" }] }, cards), {}, "ohne Spalte „Erledigt“ bleibt alles");
  assert.deepEqual(k.doneColumnPatch(c, { title: "neu" }, plan, cards), {});
});

test("doneColumnGroups: Erledigtes nur in „Erledigt“, frisch Abgehaktes kurz in seiner Spalte", () => {
  const now = 1_000_000;
  const a = { id: "a", bucket: "b1", done: false, order: 1 };
  const alt = { id: "alt", bucket: "b1", done: true, doneAt: now - 1e6, order: 2 };
  const frisch = { id: "f", bucket: "be", fromBucket: "b1", done: true, doneAt: now - 100, order: 9 };
  const e = { id: "e", bucket: "be", done: true, doneAt: now - 1e6, order: 5 };
  const groups = [{ key: "b1", cards: [a, alt] }, { key: "be", cards: [e, frisch] }];
  const g = k.doneColumnGroups(groups, "be", now);
  assert.deepEqual(g[0].cards.map((c) => c.id), ["a", "f"]);
  assert.deepEqual(g[1].cards.map((c) => c.id), ["alt", "e"]);
  const spaeter = k.doneColumnGroups(groups, "be", now + 1000);
  assert.deepEqual(spaeter[0].cards.map((c) => c.id), ["a"]);
  assert.deepEqual(spaeter[1].cards.map((c) => c.id), ["alt", "e", "f"]);
  assert.equal(k.doneColumnGroups(groups, "fehlt", now), groups);
});
