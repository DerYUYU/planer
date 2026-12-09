import { test } from "node:test";
import assert from "node:assert/strict";
import * as pf from "../src/postfach.js";

const PLANS = [
  { id: "pwz4d412iv2", name: "Bewerbungen", buckets: [{ id: "bneugef0912", name: "Neu gefunden" }, { id: "b2", name: "Beworben" }, { id: "bnichtb0912", name: "Nicht beworben" }] },
  { id: "pwa5f4m608d", name: "Allgemeine To-dos", buckets: [{ id: "b9", name: "To do" }] },
];
const auftrag = (x = {}) => ({
  version: 1, kennung: "jobboerse:neu:12345", aktion: "karte_anlegen", plan: "pwz4d412iv2", spalte: "bneugef0912",
  titel: "Werkstudent Daten (Firma A)", notiz: "Note 2, unbefristet", faellig: "2026-12-12", prio: 3,
  links: [{ title: "Anzeige", url: "https://jobs.example/12345" }], checkliste: ["Anzeige lesen", "Anschreiben prüfen", "Abschicken"], ...x,
});
const nachricht = (a, betreff) => ({ betreff: betreff ?? `${pf.BETREFF} ${a.kennung}`, text: JSON.stringify(a) });
const pruefe = (x, betreff) => pf.pruefeNachricht(nachricht(auftrag(x), betreff), PLANS);

// ---------- Prüfen ----------
test("Postfach: gültiger Auftrag wird übernommen, Spalte per ID", () => {
  const r = pruefe();
  assert.equal(r.ok, true, r.fehler);
  assert.deepEqual(r.auftrag, {
    kennung: "jobboerse:neu:12345", plan: "pwz4d412iv2", bucket: "bneugef0912", titel: "Werkstudent Daten (Firma A)", notiz: "Note 2, unbefristet",
    faellig: "2026-12-12", prio: 3, links: [{ title: "Anzeige", url: "https://jobs.example/12345" }], checkliste: ["Anzeige lesen", "Anschreiben prüfen", "Abschicken"],
  });
});

test("Postfach: Spalte auch per Name, Groß- und Kleinschreibung egal; Prio 0 wird Mittel; leere Felder erlaubt", () => {
  const r = pruefe({ spalte: "  neu GEFUNDEN ", prio: 0, faellig: null, notiz: undefined, links: undefined, checkliste: [] });
  assert.equal(r.ok, true, r.fehler);
  assert.equal(r.auftrag.bucket, "bneugef0912");
  assert.equal(r.auftrag.prio, 2);
  assert.equal(r.auftrag.faellig, null);
  assert.equal(r.auftrag.notiz, "");
  assert.deepEqual(r.auftrag.links, []);
  assert.equal(pruefe({ prio: undefined }).auftrag.prio, 2);
});

test("Postfach: Text mit Leerzeilen und Zeilenumbruch am Ende geht", () => {
  const r = pf.pruefeNachricht({ betreff: `${pf.BETREFF} jobboerse:neu:12345`, text: "\r\n" + JSON.stringify(auftrag(), null, 2) + "\r\n\r\n" }, PLANS);
  assert.equal(r.ok, true, r.fehler);
});

test("Postfach: streng, jeder Verstoß ist ein Fehler", () => {
  const faelle = [
    [{ version: 2 }, /Version/], [{ version: "1" }, /Version/], [{ aktion: "karte_aendern" }, /Aktion/],
    [{ plan: undefined }, /Plan fehlt/], [{ plan: "gibtsnicht" }, /Plan/], [{ spalte: "" }, /Spalte fehlt/], [{ spalte: "b9" }, /Spalte/],
    [{ titel: "" }, /Titel fehlt/], [{ titel: "   " }, /Titel fehlt/], [{ titel: "x".repeat(201) }, /200/],
    [{ notiz: 5 }, /Notiz/], [{ notiz: "x".repeat(5001) }, /Notiz/],
    [{ faellig: "2026-02-30" }, /Fälligkeit/], [{ faellig: "12.12.2026" }, /Fälligkeit/],
    [{ prio: 5 }, /Priorität/], [{ prio: 1.5 }, /Priorität/], [{ prio: "3" }, /Priorität/],
    [{ links: [{ title: "x", url: "http://jobs.example/1" }] }, /https/], [{ links: [{ url: "javascript:alert(1)" }] }, /https/],
    [{ links: [{ url: "https://nutzer:pw@jobs.example/" }] }, /https/], [{ links: "https://jobs.example" }, /Liste/],
    [{ links: Array.from({ length: 21 }, (_, i) => ({ url: "https://jobs.example/" + i })) }, /20/],
    [{ checkliste: "Anzeige lesen" }, /Liste/], [{ checkliste: [""] }, /Checkliste/], [{ checkliste: [3] }, /Checkliste/],
    [{ kennung: "" }, /Kennung/], [{ kennung: "a\nb" }, /Kennung/], [{ kennung: "k".repeat(201) }, /Kennung/],
  ];
  for (const [x, re] of faelle) {
    const r = pruefe(x);
    assert.equal(r.ok, false, JSON.stringify(x));
    assert.match(r.fehler, re, JSON.stringify(x));
  }
  assert.equal(pruefe({}, "[planer-postfach] andere:kennung").ok, false);
  assert.equal(pruefe({}, "Re: hallo").ok, false);
  for (const text of ["", "kein json", "[1,2]", "null", '{"version":1', "x".repeat(50001)]) assert.equal(pf.pruefeNachricht({ betreff: "[planer-postfach] k", text }, PLANS).ok, false, text.slice(0, 20));
  // ohne Kennung ist kein Abgleich mit dem Betreff möglich
  assert.equal(pf.pruefeNachricht({ text: JSON.stringify({ version: 1 }) }, PLANS).ok, false);
});

test("Postfach: Linktitel fehlt, wird „Link“; Adresse wird normalisiert", () => {
  const r = pruefe({ links: [{ url: "https://Jobs.Example/a b" }] });
  assert.deepEqual(r.auftrag.links, [{ title: "Link", url: "https://jobs.example/a%20b" }]);
  assert.equal(pf.httpsUrl("https://x.example/"), "https://x.example/");
  assert.equal(pf.httpsUrl("ftp://x.example/"), null);
  assert.equal(pf.httpsUrl(42), null);
});

// ---------- Karte ----------
test("Postfach: Karten-ID hängt nur an der Kennung", async () => {
  const a = await pf.kartenId("jobboerse:neu:12345"), b = await pf.kartenId("jobboerse:neu:12345"), c = await pf.kartenId("jobboerse:neu:12346");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^tpf[0-9a-f]{20}$/);
});

test("Postfach: Karte am Ende der Spalte, mit Kennung, Links und Checkliste", () => {
  const a = pruefe().auftrag;
  const cards = [{ id: "x1", plan: "pwz4d412iv2", bucket: "bneugef0912", order: 5000 }, { id: "x2", plan: "pwz4d412iv2", bucket: "b2", order: 9000 }];
  const c = pf.karteAusAuftrag(a, { id: "tpfabc", cards, jetzt: 1234 });
  assert.equal(c.order, 5000 + 1024);
  assert.equal(c.postfachKennung, "jobboerse:neu:12345");
  assert.deepEqual(c.source, { kind: "postfach", kennung: "jobboerse:neu:12345" });
  assert.deepEqual([c.title, c.note, c.plan, c.bucket, c.due, c.prio, c.createdAt, c.done, c.progress], ["Werkstudent Daten (Firma A)", "Note 2, unbefristet", "pwz4d412iv2", "bneugef0912", "2026-12-12", 3, 1234, false, 0]);
  assert.deepEqual(c.links, [{ id: "tpfabcl0", title: "Anzeige", url: "https://jobs.example/12345" }]);
  assert.deepEqual(c.checklist.map((x) => [x.id, x.text, x.done]), [["tpfabcc0", "Anzeige lesen", false], ["tpfabcc1", "Anschreiben prüfen", false], ["tpfabcc2", "Abschicken", false]]);
});

test("Postfach: Anzeige in den Einstellungen", () => {
  const jetzt = Date.UTC(2026, 11, 9, 13, 5);
  assert.equal(pf.standText(null), "Postfach: noch nicht geprüft");
  assert.equal(pf.standText({ zuletzt: jetzt, uebernommen: 3, fehler: 1 }, jetzt), "Postfach: zuletzt geprüft 14:05, 3 übernommen, 1 Fehler");
  assert.equal(pf.standText({ zuletzt: jetzt - 864e5, uebernommen: 0, fehler: 0, problem: "Gmail ist nicht verbunden." }, jetzt), "Postfach: zuletzt geprüft 08.12. 14:05, 0 übernommen, 0 Fehler. Gmail ist nicht verbunden.");
  assert.equal(pf.standText({ aus: "weil die Karten in dieser Ansicht nicht gespeichert werden." }), "Postfach: aus, weil die Karten in dieser Ansicht nicht gespeichert werden.");
});

// ---------- Abholen mit nachgebauter Gmail-Antwort ----------
/** Gmail-Attrappe wie der claude.ai-Connector: Antworten mit .payload; Verläufe mit Labels und Papierkorb. */
function fakeGmail({ fehlerLabel = true, kaputt = {} } = {}) {
  const labels = [{ labelId: "INBOX", labelType: "SYSTEM", name: "INBOX" }, { labelId: "Label_7", labelType: "USER", name: "Planer/Eingang" }];
  if (fehlerLabel) labels.push({ labelId: "Label_8", labelType: "USER", name: "Planer/Fehler" });
  const threads = new Map();
  const calls = [];
  let n = 0;
  const g = {
    calls, threads, labels,
    lege(betreff, text, extra = {}) { const id = "th" + (++n); threads.set(id, { id, labels: ["Label_7"], trash: false, betreff, text, ...extra }); return id; },
    async call(tool, input) {
      calls.push({ tool, input });
      if (kaputt[tool]) throw kaputt[tool];
      const name = (id) => labels.find((l) => l.labelId === id)?.name;
      const p = {
        list_labels: () => ({ labels }),
        search_threads: () => {
          const q = input.query;
          assert.equal(q, "label:planer-eingang -label:planer-fehler");
          assert.equal(input.view, "THREAD_VIEW_IDS_ONLY");
          return { threads: [...threads.values()].filter((t) => !t.trash && t.labels.some((l) => name(l) === "Planer/Eingang") && !t.labels.some((l) => name(l) === "Planer/Fehler")).map((t) => ({ id: t.id })) };
        },
        get_thread: () => {
          const t = threads.get(input.threadId);
          assert.equal(input.messageFormat, "PLAIN_TEXT");
          return { id: t.id, messages: [{ id: t.id + "m", threadId: t.id, subject: t.betreff, plaintextBody: t.text, internalDate: "1765280000000", labelIds: t.labels }] };
        },
        label_thread: () => { const t = threads.get(input.threadId); for (const l of input.labelIds) if (!t.labels.includes(l)) t.labels.push(l); return {}; },
        trash_thread: () => { threads.get(input.threadId).trash = true; return {}; },
        create_label: () => { assert.equal(typeof input.displayName, "string"); labels.push({ labelId: "Label_99", labelType: "USER", name: input.displayName }); return { id: "Label_99", name: input.displayName }; },
      }[tool];
      if (!p) throw { code: "not_in_manifest" };
      return { content: [], payload: p() };
    },
  };
  return g;
}
/** Speicher wie im Planer: Karten-Map, schreibt erst nach einer Wartezeit. */
function fakePlaner({ bereit = true, schreibFehler = null } = {}) {
  const store = new Map();
  return {
    store,
    deps: (gmail, extra = {}) => ({
      gmail: gmail.call, bereit: () => bereit, plans: () => PLANS, cards: () => [...store.values()], jetzt: () => 1765290000000, sperre: (fn) => fn(),
      schreibe: async (c) => { await new Promise((r) => setTimeout(r, 5)); if (schreibFehler) throw schreibFehler; store.set(c.id, structuredClone(c)); },
      ...extra,
    }),
  };
}
const leg = (g, x = {}, betreff) => { const a = auftrag(x); return g.lege(betreff ?? `${pf.BETREFF} ${a.kennung}`, JSON.stringify(a)); };

test("Abholen: gültiger Auftrag wird Karte, danach (nicht vorher) Papierkorb", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const th = leg(g);
  const box = pf.erstellePostfach(pl.deps(g));
  const st = await box.lauf();
  assert.equal(pl.store.size, 1);
  const c = [...pl.store.values()][0];
  assert.equal(c.id, await pf.kartenId("jobboerse:neu:12345"));
  assert.equal(c.postfachKennung, "jobboerse:neu:12345");
  assert.equal(c.createdAt, 1765280000000); // Zeit der Mail, in jedem Fenster gleich
  assert.equal(g.threads.get(th).trash, true);
  assert.deepEqual([st.uebernommen, st.fehler, st.zuletzt, st.problem], [1, 0, 1765290000000, ""]);
  assert.deepEqual(g.calls.map((x) => x.tool), ["list_labels", "search_threads", "get_thread", "trash_thread"]);
});

test("Abholen: Karte mit gleicher Kennung gibt es schon, nur wegräumen und nichts ändern", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  pl.store.set("talt", { id: "talt", title: "von Hand geändert", postfachKennung: "jobboerse:neu:12345" });
  const th = leg(g);
  const st = await pf.erstellePostfach(pl.deps(g)).lauf();
  assert.equal(pl.store.size, 1);
  assert.equal(pl.store.get("talt").title, "von Hand geändert");
  assert.equal(g.threads.get(th).trash, true);
  assert.equal(st.uebernommen, 0);
});

test("Abholen: Ungültiges bekommt Planer/Fehler, bleibt liegen und wird nicht erneut gezählt", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const a = leg(g, { links: [{ url: "http://jobs.example/1" }] });
  const b = g.lege("[planer-postfach] x", "kein json");
  const c = leg(g, { kennung: "jobboerse:neu:2" });
  const box = pf.erstellePostfach(pl.deps(g));
  let st = await box.lauf();
  assert.deepEqual([st.uebernommen, st.fehler], [1, 2]);
  for (const id of [a, b]) { assert.equal(g.threads.get(id).trash, false); assert.ok(g.threads.get(id).labels.includes("Label_8")); }
  assert.equal(g.threads.get(c).trash, true);
  assert.equal(pl.store.size, 1);
  st = await box.lauf();
  assert.deepEqual([st.uebernommen, st.fehler], [1, 2]);
  assert.equal(g.calls.filter((x) => x.tool === "get_thread").length, 3);
});

test("Abholen: fehlt das Label Planer/Fehler, wird es angelegt", async () => {
  const g = fakeGmail({ fehlerLabel: false }), pl = fakePlaner();
  const th = leg(g, { version: 7 });
  const st = await pf.erstellePostfach(pl.deps(g)).lauf();
  assert.deepEqual(g.calls.find((x) => x.tool === "create_label").input, { displayName: "Planer/Fehler" });
  assert.deepEqual(g.threads.get(th).labels, ["Label_7", "Label_99"]);
  assert.equal(st.fehler, 1);
});

test("Abholen: schlägt das Schreiben fehl, bleibt die Mail liegen und der nächste Lauf holt sie", async () => {
  const g = fakeGmail(), pl = fakePlaner({ schreibFehler: { code: "quota_exceeded" } });
  const th = leg(g);
  const deps = pl.deps(g);
  const box = pf.erstellePostfach(deps);
  let st = await box.lauf();
  assert.equal(g.threads.get(th).trash, false);
  assert.equal(pl.store.size, 0);
  assert.equal(st.uebernommen, 0);
  assert.match(st.problem, /nicht speichern \(quota_exceeded\)/);
  const box2 = pf.erstellePostfach({ ...deps, schreibe: async (c) => pl.store.set(c.id, c) });
  st = await box2.lauf();
  assert.equal(g.threads.get(th).trash, true);
  assert.equal(pl.store.size, 1);
  assert.equal(st.problem, "");
});

test("Abholen: schlägt der Papierkorb fehl, räumt der nächste Lauf nur noch weg", async () => {
  const g = fakeGmail({ kaputt: { trash_thread: { code: "tool_error" } } }), pl = fakePlaner();
  const th = leg(g);
  const st = await pf.erstellePostfach(pl.deps(g)).lauf();
  assert.equal(pl.store.size, 1);
  assert.match(st.problem, /tool_error/);
  assert.equal(st.uebernommen, 1); // die Karte ist geschrieben, nur das Wegräumen fehlt
  const g2 = { ...g, call: async (tool, input) => (tool === "trash_thread" ? (g.threads.get(input.threadId).trash = true, { payload: {} }) : g.call(tool, input)) };
  const first = [...pl.store.values()][0];
  const st2 = await pf.erstellePostfach(pl.deps(g2)).lauf();
  assert.equal(pl.store.size, 1);
  assert.deepEqual([...pl.store.values()][0], first);
  assert.equal(g.threads.get(th).trash, true);
  assert.equal(st2.uebernommen, 0); // nur weggeräumt, nicht noch einmal übernommen
});

test("Abholen: zwei offene Fenster gleichzeitig ergeben genau eine Karte", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  leg(g); leg(g, { kennung: "jobboerse:neu:7" });
  // beide Fenster sehen beim Start denselben (leeren) Stand und laufen parallel
  const [a, b] = [pf.erstellePostfach(pl.deps(g)), pf.erstellePostfach(pl.deps(g))];
  await Promise.all([a.lauf(), b.lauf()]);
  assert.equal(pl.store.size, 2);
  assert.deepEqual([...pl.store.values()].map((c) => c.postfachKennung).sort(), ["jobboerse:neu:12345", "jobboerse:neu:7"]);
  assert.equal([...g.threads.values()].every((t) => t.trash), true);
  // ein dritter Lauf findet nichts mehr
  const st = await a.lauf();
  assert.equal(pl.store.size, 2);
  assert.equal(st.neu, 0);
});

test("Abholen: zweimal derselbe Auftrag in Gmail ergibt eine Karte", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const x = leg(g), y = leg(g);
  const st = await pf.erstellePostfach(pl.deps(g)).lauf();
  assert.equal(pl.store.size, 1);
  assert.equal(st.uebernommen, 1);
  assert.equal(g.threads.get(x).trash && g.threads.get(y).trash, true);
});

test("Abholen: ohne bestätigten Speicher kein Gmail-Aufruf", async () => {
  const g = fakeGmail(), pl = fakePlaner({ bereit: false });
  leg(g);
  const st = await pf.erstellePostfach(pl.deps(g)).lauf();
  assert.equal(g.calls.length, 0);
  assert.equal(st.zuletzt, null);
});

test("Abholen: Gmail nicht verbunden gibt einen Hinweis statt eines Fehlers", async () => {
  const g = fakeGmail({ kaputt: { list_labels: { code: "server_not_connected" } } }), pl = fakePlaner();
  const st = await pf.erstellePostfach(pl.deps(g)).lauf();
  assert.equal(st.problem, "Gmail ist nicht verbunden.");
  assert.equal(st.zuletzt, null);
});

test("Abholen: ohne Label Planer/Eingang nur „geprüft“, keine Suche", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  g.labels.splice(1, 1);
  const st = await pf.erstellePostfach(pl.deps(g)).lauf();
  assert.deepEqual(g.calls.map((x) => x.tool), ["list_labels"]);
  assert.equal(st.zuletzt, 1765290000000);
});

test("Abholen: Stand bleibt über Neustarts erhalten, gleichzeitige Aufrufe teilen einen Lauf", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  let gespeichert = { zuletzt: 1, uebernommen: 4, fehler: 2, problem: "" };
  const speicher = { lesen: () => gespeichert, schreiben: (s) => { gespeichert = s; } };
  leg(g);
  const box = pf.erstellePostfach(pl.deps(g, { speicher }));
  const [r1, r2] = await Promise.all([box.lauf(), box.lauf()]);
  assert.equal(r1, r2);
  assert.equal(g.calls.filter((x) => x.tool === "list_labels").length, 1);
  assert.deepEqual([gespeichert.uebernommen, gespeichert.fehler], [5, 2]);
  assert.equal(pf.erstellePostfach(pl.deps(g, { speicher })).stand().uebernommen, 5);
});

test("Abholen: start prüft sofort, wenn bereit, und dann im Takt; stop hält an", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const box = pf.erstellePostfach(pl.deps(g));
  box.start(40);
  await new Promise((r) => setTimeout(r, 1150));
  box.stop();
  const n = g.calls.filter((x) => x.tool === "list_labels").length;
  assert.ok(n >= 3, String(n));
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(g.calls.filter((x) => x.tool === "list_labels").length, n);
});
