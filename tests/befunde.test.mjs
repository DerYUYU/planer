// Befunde der Prüfung vom 20.12.2026, soweit sie reine Logik sind. Alle Daten ausgedacht.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as z from "../src/zeit.js";
import * as p from "../src/planer.js";
import * as k from "../src/karten.js";
import * as lb from "../src/logbuch.js";
import { weekReview } from "../src/rueckblick.js";
import { mergeWert, felderFuer, openStore } from "../src/speicher.js";
import { leseEingabe } from "../src/befehle/logik.js";

const T = "2026-12-04"; // Freitag
const at = (key, min) => z.wallToMs(key, min);
const plan = { id: "p1", name: "Sport", buckets: [{ id: "b1", name: "To do" }, { id: "b2", name: "Erledigt" }], labels: {} };
const card = (id, x = {}) => k.normCard({ id, title: id, plan: "p1", bucket: "b1", order: 0, createdAt: 0, ...x });

test("W3: Folgekarte erbt weder Zeiten noch Plantag und steht nicht in „Erledigt“", () => {
  const c = card("a", { repeat: "daily", due: T, bucket: "b2", fromBucket: "b1", progress: 2, doneAt: at(T, 600), timeLog: [{ start: at(T, 540), end: at(T, 570) }], spentMin: 30, runningSince: 5, myDay: T, wichtig: T, discarded: true, discardReason: "x" });
  const n = k.normCard(k.nextCard(c, "n", 1, T, plan));
  assert.equal(n.bucket, "b1");
  assert.deepEqual(n.timeLog, []);
  for (const f of ["spentMin", "runningSince", "myDay", "wichtig", "fromBucket", "doneAt", "block"]) assert.equal(n[f], null, f);
  assert.equal(n.discarded, false);
  assert.equal(n.due, "2026-12-05");
  assert.equal(k.autoPlannable(n, plan), true);
  assert.equal(k.weekProgress([c, n].map((x) => ({ ...x, discarded: false })), "stunden", T).done, 30);
});
test("W3: gibt es die alte Spalte nicht mehr, nimmt die Folgekarte die erste offene Spalte", () => {
  const c = card("a", { repeat: "daily", due: T, bucket: "b2", fromBucket: "weg", progress: 2 });
  assert.equal(k.nextCard(c, "n", 1, T, plan).bucket, "b1");
  assert.equal(k.nextCard({ ...c, bucket: "b1", fromBucket: null }, "n", 1, T, plan).bucket, "b1");
});

test("S1: nur „Ziel:“ mit Doppelpunkt macht eine Zielkarte", () => {
  for (const t of ["Ziel: 10 km", " ziel : Abgabe"]) assert.equal(k.isGoalCard(card("a", { title: t }), plan), true, t);
  for (const t of ["Ziel-Vereinbarung unterschreiben", "Ziel – Abgabe", "Zielgerade"]) assert.equal(k.isGoalCard(card("a", { title: t }), plan), false, t);
});

test("S2: monatlich am 31. kommt nach dem Februar auf den 31. zurück", () => {
  let c = card("a", { repeat: "monthly", due: "2027-01-31" });
  const tage = [];
  for (let i = 0; i < 4; i++) { c = k.normCard(k.nextCard({ ...c, progress: 2, done: true }, "n" + i, 1, c.due, plan)); tage.push(c.due); }
  assert.deepEqual(tage, ["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
  // von Hand auf einen anderen Tag gelegt: der neue Tag gilt
  const v = k.nextCard({ ...card("b", { repeat: "monthly", due: "2027-02-15" }), repeatDay: 31 }, "n", 1, "2027-02-15", plan);
  assert.equal(v.due, "2027-03-15");
  assert.ok(!v.repeatDay);
  // jährlich am 29. Februar
  let j = k.nextCard(card("c", { repeat: "yearly", due: "2028-02-29" }), "n", 1, T, plan);
  for (let i = 0; i < 3; i++) j = k.nextCard(k.normCard(j), "m" + i, 1, T, plan);
  assert.equal(j.due, "2032-02-29");
});

test("S3: negative Minuten ergeben 00:00", () => {
  assert.equal(z.minToHhmm(-30), "00:00");
  assert.equal(z.minToHhmm(1440), "00:00");
  assert.equal(z.minToHhmm(615), "10:15");
});

test("S9: Sicherung mit unerlaubten Kennungen wird bereinigt", () => {
  const datei = (o) => JSON.stringify({ app: "planer-sicherung", version: 1, plans: [], cards: [], ...o });
  const r = p.parseBackup(datei({ plans: [{ id: "p1", name: "A" }, { id: "../../fremd", name: "B" }], cards: [{ id: "tabc123" }, { id: "a/b" }, { id: ".." }, { id: "x".repeat(200) }], frames: [{ id: "f 1" }] }));
  assert.deepEqual([r.ok, r.plans, r.cards, r.verworfen], [true, 1, 1, 5]);
  assert.deepEqual(r.data.cards.map((c) => c.id), ["tabc123"]);
});

test("S12: Befehlszeile kennt Priorität 1 bis 4 wie die Schnelleingabe", () => {
  const jetzt = Date.parse("2026-12-04T09:00:00Z");
  for (const [t, prio] of [["Aufgabe Steuer !4", 4], ["Aufgabe Steuer !!!!", 4], ["Aufgabe Steuer !1", 1]]) assert.equal(leseEingabe(t, { jetzt })?.prio, prio, t);
  assert.equal(p.parseQuick("Steuer !4", T).prio, 4);
});

test("S13: Rückblick und Wochenziel rechnen dieselben Stunden, mit „Tag beginnt um“", () => {
  const mo = "2026-12-07", ds = 240;
  const cs = [
    card("a", { timeLog: [{ start: at("2026-12-01", 600), end: at("2026-12-01", 630) }, { start: at("2026-12-01", 635), end: at("2026-12-01", 660) }] }), // 5 Min. Pause verschmilzt: 60
    card("b", { timeLog: [{ start: at(mo, 60), end: at(mo, 120) }] }), // Montag 01:00 zählt mit Tagesbeginn 04:00 zum Sonntag
    card("c", { progress: 2, doneAt: at(mo, 90), spentMin: 20 }), // ohne Logbuch: gebrauchte Zeit am Tag des Abhakens
  ];
  const now = at("2026-12-20", 0);
  for (const [week, dayStart, soll] of [["2026-11-30", 0, 60], ["2026-11-30", ds, 140], [mo, 0, 80], [mo, ds, 0]]) {
    assert.equal(k.weekProgress(cs, "stunden", week, { dayStart, now }).done, soll, `Ziel ${week} ${dayStart}`);
    assert.equal(weekReview(cs, [plan], { week, now, dayStart }).total, soll, `Rückblick ${week} ${dayStart}`);
  }
  assert.equal(k.weekProgress(cs, "anzahl", "2026-11-30", { dayStart: ds }).done, 1);
  assert.equal(weekReview(cs, [plan], { week: "2026-11-30", now, dayStart: ds }).plans[0].done, 1);
  assert.equal(lb.timeIn(card("d", { runningSince: at(mo, 600) }), at(mo, 0), at(mo, 1440), at(mo, 630)), 30 * 6e4);
});

test("Regel 90 Minuten: auch schon vorhandene Zeitblöcke zählen als am Stück", () => {
  const day = "2026-12-07", b = (a, e) => ({ startMs: at(day, a), endMs: at(day, e) });
  const run = (tasks, own, x = {}) => p.planDays({ dayKeys: [day], nowMs: at(day, 0), busy: own, blocks: own, tasks, workStart: 480, workEnd: 1320, needDur: true, split: true, ...p.AUTO, ...x }).plan.map((x2) => [z.wallMinutes(x2.startMs), z.wallMinutes(x2.endMs)]);
  // 08:00 bis 09:00 steht schon: 120 Minuten beginnen erst nach 30 Minuten Luft und höchstens 90 am Stück
  assert.deepEqual(run([{ id: "a", durMin: 120 }], [b(480, 540)]), [[540, 570], [600, 690]]);
  // langer eigener Block (120): direkt daneben kommt nichts, danach 30 Minuten frei
  assert.deepEqual(run([{ id: "a", durMin: 30 }], [b(480, 600)]), [[630, 660]]);
  // fremde Termine zählen nicht als eigene Arbeit am Stück
  assert.deepEqual(p.planDays({ dayKeys: [day], nowMs: at(day, 0), busy: [b(480, 600)], tasks: [{ id: "a", durMin: 30 }], workStart: 480, workEnd: 1320, ...p.AUTO }).plan.map((x) => z.wallMinutes(x.startMs)), [600]);
});

// ---------- W10: feldweise schreiben ----------
test("W10: Dreiwege-Abgleich behält fremde Änderungen", () => {
  const base = [{ id: "1", text: "a", done: false }, { id: "2", text: "b", done: false }, { id: "3", text: "c", done: false }];
  const hier = [{ id: "2", text: "b", done: true }, { id: "1", text: "a", done: false }]; // 3 gelöscht, 2 abgehakt, umsortiert
  const dort = [{ id: "1", text: "a neu", done: false }, { id: "2", text: "b", done: false }, { id: "3", text: "c", done: false }, { id: "4", text: "d", done: false }];
  assert.deepEqual(mergeWert(base, hier, dort), [{ id: "2", text: "b", done: true }, { id: "1", text: "a neu", done: false }, { id: "4", text: "d", done: false }]);
  assert.deepEqual(mergeWert({ a: 1, b: 1 }, { a: 2, b: 1 }, { a: 1, b: 5, c: 3 }), { a: 2, b: 5, c: 3 });
  assert.equal(mergeWert(1, 1, 7), 7);
  assert.equal(mergeWert(1, 2, 7), 2);
  assert.deepEqual(mergeWert([], [{ id: "1" }], undefined), [{ id: "1" }]);
});
test("W10: nur geänderte Felder, Zeitblock und Zeiten als Ganzes", () => {
  const alt = { id: "t", title: "a", due: null, block: { calId: "c", eventId: "e", startMs: 1, endMs: 2, at: 9 }, checklist: [] };
  const neu = { ...alt, due: T, block: { calId: "c", eventId: null, startMs: 5, endMs: 6 } };
  assert.deepEqual(felderFuer(alt, neu, { title: "fremd", due: null, block: alt.block, checklist: [] }), { due: T, block: { calId: "c", eventId: null, startMs: 5, endMs: 6 } });
});

/** Kleiner Speicher mit den Regeln von claude.ai: update braucht das Dokument und mischt Objekte. */
function attrappe({ mitUpdate = true, getFehler = null, fehltCode = "invalid_argument" } = {}) {
  const docs = {}, log = [], a = { stoer: null }; // a.stoer: (art) => Fehlercode oder null
  const misch = (a, b) => { const o = { ...a }; for (const [x, v] of Object.entries(b)) o[x] = v && typeof v === "object" && !Array.isArray(v) && o[x] && typeof o[x] === "object" && !Array.isArray(o[x]) ? misch(o[x], v) : v; return o; };
  const doc = (pfad) => ({
    async get() { const code = a.stoer?.("get"); if (getFehler || code) throw getFehler || { code }; return { exists: pfad in docs, data: () => structuredClone(docs[pfad]), metadata: { fromCache: false } }; },
    async set(v) { const code = a.stoer?.("set"); if (code) throw { code }; log.push(["set", pfad, v]); docs[pfad] = structuredClone(v); },
    ...(mitUpdate ? { async update(v) { const code = a.stoer?.("update"); if (code) throw { code }; log.push(["update", pfad, v]); if (!(pfad in docs)) throw { code: fehltCode }; docs[pfad] = misch(docs[pfad], structuredClone(v)); } } : {}),
    async delete() { delete docs[pfad]; },
    onSnapshot: () => () => {},
    collection: (n) => ({ doc: (id) => doc(`${pfad}/${n}/${id}`), onSnapshot: () => () => {} }),
  });
  const use = async (n) => ({ db: { doc }, user: { id: async () => "mara" } })[n] ?? null;
  return Object.assign(a, { docs, log, claude: { use } });
}
const KP = "data/users/mara/planer/tasks/t1", MP = "data/users/mara/planer";
for (const mitUpdate of [true, false]) {
  test(`W10: zweites Fenster ändert ein anderes Feld, nichts geht verloren (${mitUpdate ? "feldweise" : "frisch gelesen"})`, async () => {
    const a = attrappe({ mitUpdate }), s = await openStore(a.claude);
    const c = card("t1", { due: null, checklist: [{ id: "x", text: "Punkt", done: false }] });
    await s.putTask(c);
    a.docs[KP].note = "aus Fenster A"; a.docs[KP].checklist = [{ id: "x", text: "Punkt", done: true }]; // A hat inzwischen geschrieben
    await s.putTask({ ...c, due: T }, c); // B kennt den Stand von A noch nicht
    assert.equal(a.docs[KP].note, "aus Fenster A");
    assert.equal(a.docs[KP].checklist[0].done, true);
    assert.equal(a.docs[KP].due, T);
    assert.ok(!("id" in a.docs[KP]));
  });
}
test("W10: neuer Zeitblock übernimmt keine Reste des alten", async () => {
  const a = attrappe(), s = await openStore(a.claude);
  const c = card("t1", { block: { calId: "c", eventId: "alt", startMs: 1, endMs: 2, at: 3 } });
  await s.putTask(c);
  await s.putTask({ ...c, block: { calId: "c", startMs: 5, endMs: 6 } }, c);
  assert.deepEqual(a.docs[KP].block, { calId: "c", startMs: 5, endMs: 6 });
  await s.putTask({ ...c, block: null }, c);
  assert.equal(a.docs[KP].block, null);
});
test("W10: ohne Antwort beim Lesen wird trotzdem geschrieben, fehlt das Dokument, entsteht es ganz", async () => {
  const a = attrappe({ getFehler: { code: "unavailable" } }), s = await openStore(a.claude);
  const c = card("t1");
  await s.putTask({ ...c, due: T }, c);
  assert.equal(a.docs[KP].title, "t1");
  assert.equal(a.docs[KP].due, T);
});
test("W10: Pläne, Einstellungen und Frames überschreiben sich nicht gegenseitig", async () => {
  const a = attrappe(), s = await openStore(a.claude);
  const m0 = { schema: 2, plans: [{ id: "p1", name: "A", buckets: [{ id: "b1", name: "To do" }], goal: { text: "x" } }, { id: "p2", name: "B", buckets: [] }], settings: { buffer: 0, pause: 5 }, frames: [] };
  await s.setMeta(m0);
  // anderes Gerät: neue Spalte in p1, neuer Plan p3, andere Einstellung
  a.docs[MP] = { ...a.docs[MP], plans: [{ ...m0.plans[0], buckets: [{ id: "b1", name: "To do" }, { id: "b9", name: "Neu" }] }, m0.plans[1], { id: "p3", name: "C", buckets: [] }], settings: { buffer: 0, pause: 15 }, frames: [{ id: "f1" }] };
  const { goal: _, ...p1 } = m0.plans[0];
  await s.setMeta({ ...m0, plans: [{ ...p1, name: "A neu" }, m0.plans[1]], settings: { buffer: 0.1, pause: 5 } }, m0);
  const m = a.docs[MP];
  assert.deepEqual(m.plans.map((x) => x.id), ["p1", "p2", "p3"]);
  assert.equal(m.plans[0].name, "A neu");
  assert.equal(m.plans[0].buckets.length, 2);
  assert.ok(!("goal" in m.plans[0]));
  assert.deepEqual(m.settings, { buffer: 0.1, pause: 15 });
  assert.equal(m.frames.length, 1);
});
// ---------- Nachtrag 25.12.2026: nach einem gescheiterten Schreiben zählt der letzte bestätigte Stand ----------
const KAPUTT = () => "permission_denied"; // kein Aussetzer: wird nicht von selbst wiederholt
test("Gescheitert: neue Karte, geändert und zurückgeändert, entsteht trotzdem ganz", async () => {
  const a = attrappe(), s = await openStore(a.claude), c = card("t1");
  a.stoer = KAPUTT;
  await assert.rejects(s.putTask(c));
  await assert.rejects(s.putTask({ ...c, due: T }, c));
  a.stoer = null;
  await s.putTask(c, { ...c, due: T }); // wieder wie am Anfang: gegen den Stand im Fenster gäbe es nichts zu schreiben
  assert.equal(a.docs[KP]?.title, "t1");
  assert.equal(a.docs[KP].plan, "p1");
});
test("Gescheitert: zwei schnelle Änderungen, die erste scheitert, beide kommen an", async () => {
  const a = attrappe(), s = await openStore(a.claude), v0 = card("t1"), v1 = { ...v0, title: "B" }, v2 = { ...v1, progress: 2 };
  await s.putTask(v0);
  let n = 0;
  a.stoer = () => (n++ ? null : "permission_denied");
  const erst = s.putTask(v1, v0), dann = s.putTask(v2, v1);
  await assert.rejects(erst);
  await dann;
  assert.equal(a.docs[KP].title, "B");
  assert.equal(a.docs[KP].progress, 2);
});
test("Gescheitert: Karte gelöscht und wieder angelegt, der alte Stand zählt nicht mehr", async () => {
  const a = attrappe(), s = await openStore(a.claude), c = card("t1");
  await s.putTask(c);
  a.stoer = KAPUTT;
  await assert.rejects(s.putTask({ ...c, title: "B" }, c));
  a.stoer = null;
  await s.deleteTask("t1");
  assert.ok(!(KP in a.docs));
  await s.putTask(c); // Rückgängig legt die Karte wieder an
  assert.equal(a.docs[KP]?.title, "t1");
});
test("Gescheitert: Einstellung noch einmal speichern schreibt sie, obwohl sich im Fenster nichts mehr ändert", async () => {
  const a = attrappe(), s = await openStore(a.claude);
  const m0 = { schema: 2, plans: [{ id: "p1", name: "A", buckets: [] }], settings: { dayStart: 0 } }, m1 = { ...m0, settings: { dayStart: 240 } };
  await s.setMeta(m0);
  a.stoer = KAPUTT;
  await assert.rejects(s.setMeta(m1, m0));
  a.stoer = null;
  a.docs[MP].plans = [...a.docs[MP].plans, { id: "p2", name: "vom anderen Gerät", buckets: [] }];
  await s.setMeta(m1, m1);
  assert.equal(a.docs[MP].settings.dayStart, 240);
  assert.deepEqual(a.docs[MP].plans.map((x) => x.id), ["p1", "p2"]);
});
test("Zeitblock: was ein anderes Gerät ergänzt hat, mischt sich nicht halb hinein", async () => {
  const a = attrappe(), s = await openStore(a.claude);
  const c = card("t1", { block: { calId: "c", startMs: 1, endMs: 2 } });
  await s.putTask(c);
  a.docs[KP].block = { ...a.docs[KP].block, ganztags: true }; a.docs[KP].note = "vom anderen Gerät";
  await s.putTask({ ...c, block: { calId: "c", startMs: 5, endMs: 6 } }, c);
  assert.deepEqual(a.docs[KP].block, { calId: "c", startMs: 5, endMs: 6 });
  assert.equal(a.docs[KP].note, "vom anderen Gerät");
});
test("Ohne Antwort beim Lesen wird eine Liste nicht blind überschrieben, sondern später nachgeholt", async () => {
  const a = attrappe(), s = await openStore(a.claude);
  const c = card("t1", { checklist: [{ id: "a", text: "eins", done: false }] });
  await s.putTask(c);
  a.docs[KP].checklist = [...a.docs[KP].checklist, { id: "b", text: "vom anderen Gerät", done: false }];
  const neu = { ...c, checklist: [{ id: "a", text: "eins", done: true }] };
  a.stoer = (art) => (art === "get" ? "unavailable" : null);
  await assert.rejects(s.putTask(neu, c), (e) => e.code === "unavailable");
  assert.equal(a.docs[KP].checklist.length, 2);
  a.stoer = null;
  await s.putTask(neu, neu); // der Wiederholer im Brett kennt nur noch den Stand im Fenster
  assert.deepEqual(a.docs[KP].checklist.map((x) => [x.id, x.done]), [["a", true], ["b", false]]);
});
test("Fehlt das Dokument, entsteht es ganz, auch wenn der Speicher dafür not_found meldet", async () => {
  const a = attrappe({ fehltCode: "not_found" }), s = await openStore(a.claude), c = card("t1");
  await s.putTask({ ...c, due: T }, c);
  assert.equal(a.docs[KP]?.title, "t1");
  assert.equal(a.docs[KP].due, T);
});
test("Altes Format: Karte aus Etappe 2 bleibt lesbar und behält unbekannte Felder", async () => {
  const a = attrappe(), s = await openStore(a.claude);
  a.docs[KP] = { title: "Alt", list: "eingang", done: false, createdAt: 1, sonstwas: { a: 1 } };
  const alt = k.normCard({ ...a.docs[KP], id: "t1" });
  await s.putTask({ ...alt, title: "Neu" }, alt);
  assert.deepEqual(a.docs[KP], { title: "Neu", list: "eingang", done: false, createdAt: 1, sonstwas: { a: 1 } });
});
