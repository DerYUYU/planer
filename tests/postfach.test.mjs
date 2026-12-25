import { test } from "node:test";
import assert from "node:assert/strict";
import * as pf from "../src/postfach.js";
import { openStore } from "../src/speicher.js";

const ICH = "ich@beispiel.example";
const PLANS = [
  { id: "pwz4d412iv2", name: "Bewerbungen", buckets: [{ id: "bneugef0912", name: "Neu gefunden" }, { id: "b2", name: "Beworben" }, { id: "berl", name: "Erledigt" }, { id: "bnichtb0912", name: "Nicht beworben" }] },
  { id: "pwa5f4m608d", name: "Allgemeine To-dos", buckets: [{ id: "b9", name: "To do" }] },
];
const auftrag = (x = {}) => ({
  version: 1, kennung: "jobboerse:neu:12345", aktion: "karte_anlegen", plan: "pwz4d412iv2", spalte: "bneugef0912",
  titel: "Werkstudent Daten (Firma A)", notiz: "Note 2, unbefristet", faellig: "2026-12-12", prio: 3,
  links: [{ title: "Anzeige", url: "https://jobs.example/12345" }], checkliste: ["Anzeige lesen", "Anschreiben prüfen", "Abschicken"], ...x,
});
const nachricht = (a, betreff, kopf = {}) => ({ betreff: betreff ?? `${pf.BETREFF} ${a.kennung}`, text: JSON.stringify(a), von: ICH, an: [ICH], ...kopf });
const pruefe = (x, betreff, kopf) => pf.pruefeNachricht(nachricht(auftrag(x), betreff, kopf), PLANS);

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
  assert.equal(pruefe({ spalte: "bnichtb0912" }).auftrag.bucket, "bnichtb0912");
});

test("Postfach: Text mit Leerzeilen und Zeilenumbruch am Ende geht", () => {
  const r = pf.pruefeNachricht({ betreff: `${pf.BETREFF} jobboerse:neu:12345`, text: "\r\n" + JSON.stringify(auftrag(), null, 2) + "\r\n\r\n", von: ICH, an: [ICH] }, PLANS);
  assert.equal(r.ok, true, r.fehler);
});

test("Postfach: streng, jeder Verstoß ist ein Fehler", () => {
  const faelle = [
    [{ version: 2 }, /Version/], [{ version: "1" }, /Version/], [{ aktion: "karte_aendern" }, /Aktion/],
    [{ plan: undefined }, /Plan fehlt/], [{ plan: "gibtsnicht" }, /Plan/], [{ spalte: "" }, /Spalte fehlt/], [{ spalte: "b9" }, /Spalte/],
    [{ titel: "" }, /Titel fehlt/], [{ titel: "   " }, /Titel fehlt/], [{ titel: "x".repeat(201) }, /200/],
    [{ notiz: 5 }, /Notiz/], [{ notiz: "x".repeat(5001) }, /Notiz/],
    [{ faellig: "2026-02-30" }, /Fälligkeit/], [{ faellig: "12.12.2026" }, /Fälligkeit/], [{ faellig: "2026-12-12T00:00:00+01:00" }, /Fälligkeit/], [{ faellig: 20261212 }, /Fälligkeit/],
    [{ prio: 5 }, /Priorität/], [{ prio: 1.5 }, /Priorität/], [{ prio: "3" }, /Priorität/],
    [{ links: [{ title: "x", url: "http://jobs.example/1" }] }, /https/], [{ links: [{ url: "javascript:alert(1)" }] }, /https/], [{ links: [{ url: "data:text/html,<script>1</script>" }] }, /https/],
    [{ links: [{ url: "https://nutzer:pw@jobs.example/" }] }, /https/], [{ links: "https://jobs.example" }, /Liste/], [{ links: ["https://jobs.example"] }, /https/],
    [{ links: Array.from({ length: 21 }, (_, i) => ({ url: "https://jobs.example/" + i })) }, /20/],
    [{ checkliste: "Anzeige lesen" }, /Liste/], [{ checkliste: [""] }, /Checkliste/], [{ checkliste: [3] }, /Checkliste/],
    [{ kennung: "" }, /Kennung/], [{ kennung: "a\nb" }, /Kennung/], [{ kennung: "k".repeat(201) }, /Kennung/],
  ];
  for (const [x, re] of faelle) {
    const r = pruefe(x);
    assert.equal(r.ok, false, JSON.stringify(x));
    assert.match(r.fehler, re, JSON.stringify(x));
  }
  assert.match(pruefe({}, "[planer-postfach] andere:kennung").fehler, /Betreff passt nicht/);
  assert.match(pruefe({}, "Re: hallo").fehler, /Betreff beginnt nicht/);
  assert.match(pruefe({}, "Re: [planer-postfach] jobboerse:neu:12345").fehler, /Betreff beginnt nicht/);
  for (const text of ["", "kein json", "[1,2]", "null", '{"version":1', "x".repeat(50001)]) assert.equal(pf.pruefeNachricht({ betreff: "[planer-postfach] k", text, von: ICH, an: [ICH] }, PLANS).ok, false, text.slice(0, 20));
  // abgeschnittener Text (Mail zu lang für den Connector) wird nie eine halbe Karte
  const ganz = JSON.stringify(auftrag({ notiz: "x".repeat(3000) }));
  assert.match(pf.pruefeNachricht({ betreff: "[planer-postfach] jobboerse:neu:12345", text: ganz.slice(0, 2000), von: ICH, an: [ICH] }, PLANS).fehler, /abgeschnitten/);
});

test("Postfach: nur Mails an sich selbst (Absender gleich dem einzigen Empfänger)", () => {
  assert.equal(pruefe({}, undefined, { von: "Yilcay <ICH@Beispiel.example>", an: ["ich@beispiel.example"] }).ok, true);
  assert.equal(pruefe({}, undefined, { von: ICH, an: [`"Ich" <${ICH}>`] }).ok, true);
  const nein = [
    { von: "fremd@anders.example" }, { von: "fremd@anders.example", an: ["fremd@anders.example", ICH] }, { von: undefined }, { von: "" }, { von: "kein absender" },
    { an: [] }, { an: undefined }, { an: [ICH, "zweiter@anders.example"] }, { an: `${ICH}, fremd@anders.example` }, { an: [`${ICH}, fremd@anders.example`] },
    { von: `${ICH}@fremd.example` }, { von: `Ich <${ICH}> <fremd@anders.example>` },
  ];
  for (const kopf of nein) {
    const r = pruefe({}, undefined, kopf);
    assert.equal(r.ok, false, JSON.stringify(kopf));
    assert.match(r.fehler, /Absender/, JSON.stringify(kopf));
  }
  assert.equal(pf.adresse("  Name <A@B.example> "), "a@b.example");
  assert.equal(pf.adresse("a@b.example"), "a@b.example");
  assert.equal(pf.adresse("a@b.example, c@d.example"), "");
  assert.equal(pf.adresse(null), "");
});

test("Postfach: Titel und Checkliste einzeilig ohne Steuerzeichen, Notiz behält Umbrüche; Spalte „Erledigt“ geht nicht", () => {
  const r = pruefe({ titel: "  Werkstudent\r\n\tDaten\u0000 \u001b[31mrot ", notiz: "Zeile 1\r\nZeile 2\u0007\n\tein", checkliste: [" Anzeige\nlesen "], links: [{ title: "An\nzeige", url: "https://jobs.example/1" }] });
  assert.equal(r.ok, true, r.fehler);
  assert.equal(r.auftrag.titel, "Werkstudent Daten [31mrot");
  assert.equal(r.auftrag.notiz, "Zeile 1\nZeile 2\n\tein");
  assert.deepEqual(r.auftrag.checkliste, ["Anzeige lesen"]);
  assert.equal(r.auftrag.links[0].title, "An zeige");
  assert.match(pruefe({ spalte: "Erledigt" }).fehler, /Erledigt/);
  assert.match(pruefe({ spalte: "berl" }).fehler, /Erledigt/);
  // fremder Text in der Fehlermeldung bleibt kurz und einzeilig
  assert.equal(pruefe({ plan: "x".repeat(500) + "\n<b>" }).fehler.length < 120, true);
});

test("Postfach: Linktitel fehlt, wird „Link“; Adresse wird normalisiert", () => {
  const r = pruefe({ links: [{ url: "https://Jobs.Example/a b" }] });
  assert.deepEqual(r.auftrag.links, [{ title: "Link", url: "https://jobs.example/a%20b" }]);
  assert.equal(pf.httpsUrl("https://x.example/"), "https://x.example/");
  assert.equal(pf.httpsUrl(" https://x.example/\n"), "https://x.example/");
  assert.equal(pf.httpsUrl("ftp://x.example/"), null);
  assert.equal(pf.httpsUrl("HTTPS://x.example/a"), "https://x.example/a");
  assert.equal(pf.httpsUrl("https://"), null);
  assert.equal(pf.httpsUrl(42), null);
});

// ---------- Karte ----------
test("Postfach: Karten-ID hängt nur an der Kennung", async () => {
  const a = await pf.kartenId("jobboerse:neu:12345"), b = await pf.kartenId("jobboerse:neu:12345"), c = await pf.kartenId("jobboerse:neu:12346");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^tpf[0-9a-f]{20}$/);
});

test("Postfach: Karte am Ende der Spalte, mit Kennung, Links und Checkliste; Fälligkeit bleibt der Tag aus dem Auftrag", () => {
  const a = pruefe().auftrag;
  const cards = [{ id: "x1", plan: "pwz4d412iv2", bucket: "bneugef0912", order: 5000 }, { id: "x2", plan: "pwz4d412iv2", bucket: "b2", order: 9000 }];
  const c = pf.karteAusAuftrag(a, { id: "tpfabc", cards, jetzt: 1234 });
  assert.equal(c.order, 5000 + 1024);
  assert.equal(c.postfachKennung, "jobboerse:neu:12345");
  assert.deepEqual(c.source, { kind: "postfach", kennung: "jobboerse:neu:12345" });
  assert.deepEqual([c.title, c.note, c.plan, c.bucket, c.due, c.prio, c.createdAt, c.done, c.progress], ["Werkstudent Daten (Firma A)", "Note 2, unbefristet", "pwz4d412iv2", "bneugef0912", "2026-12-12", 3, 1234, false, 0]);
  assert.deepEqual(c.links, [{ id: "tpfabcl0", title: "Anzeige", url: "https://jobs.example/12345" }]);
  assert.deepEqual(c.checklist.map((x) => [x.id, x.text, x.done]), [["tpfabcc0", "Anzeige lesen", false], ["tpfabcc1", "Anschreiben prüfen", false], ["tpfabcc2", "Abschicken", false]]);
  // der Tag ist ein Schlüssel ohne Uhrzeit: kein Verrutschen um Mitternacht, in keiner Zeitzone und an keinem Zeitumstellungstag
  for (const tag of ["2026-01-01", "2026-03-29", "2026-10-25", "2026-12-31", "2028-02-29"]) assert.equal(pf.karteAusAuftrag(pruefe({ faellig: tag }).auftrag, { id: "t" }).due, tag);
});

test("Postfach: Anzeige in den Einstellungen, Uhrzeit in Europe/Berlin", () => {
  const jetzt = Date.UTC(2026, 11, 9, 13, 5);
  assert.equal(pf.standText(null), "Postfach: noch nicht geprüft");
  assert.equal(pf.standText({ laeuft: true }), "Postfach: wird geprüft …");
  assert.equal(pf.standText({ zuletzt: jetzt, uebernommen: 3, fehler: 1 }, jetzt), "Postfach: zuletzt geprüft 14:05, 3 übernommen, 1 Fehler");
  assert.equal(pf.standText({ zuletzt: jetzt, uebernommen: 3, fehler: 1, laeuft: true, problem: "steht in einer eigenen Zeile" }, jetzt), "Postfach: zuletzt geprüft 14:05, 3 übernommen, 1 Fehler");
  assert.equal(pf.standText({ zuletzt: jetzt - 864e5, uebernommen: 0, fehler: 0 }, jetzt), "Postfach: zuletzt geprüft 08.12. 14:05, 0 übernommen, 0 Fehler");
  assert.equal(pf.standText({ aus: "weil die Karten in dieser Ansicht nicht gespeichert werden." }), "Postfach: aus, weil die Karten in dieser Ansicht nicht gespeichert werden.");
  // 23:30 UTC am 30.06. ist in Berlin (Sommerzeit) schon der 01.07. 01:30
  const sommer = Date.UTC(2026, 5, 30, 23, 30);
  assert.equal(pf.zeitText(sommer, sommer), "01:30");
  assert.equal(pf.zeitText(sommer, sommer + 23 * 3600e3), "01.07. 01:30");
  assert.equal(pf.zeitText(sommer - 2 * 3600e3, sommer), "30.06. 23:30");
});

test("Postfach: gemerkter Stand wird in feste Form gebracht", () => {
  assert.deepEqual(pf.leseStand(null), { zuletzt: null, uebernommen: 0, fehler: 0, liste: [] });
  assert.deepEqual(pf.leseStand("kaputt"), { zuletzt: null, uebernommen: 0, fehler: 0, liste: [] });
  const s = pf.leseStand({ zuletzt: "gestern", uebernommen: -3, fehler: 2.9, problem: "alt", aus: "x", liste: [{ id: "t1", wer: "a\nb", grund: "<b>g</b>", zeit: 5 }, { wer: "ohne id" }, "x", ...Array.from({ length: 30 }, (_, i) => ({ id: "n" + i }))] });
  assert.deepEqual([s.zuletzt, s.uebernommen, s.fehler, s.problem, s.aus], [null, 0, 2, undefined, undefined]);
  assert.equal(s.liste.length, pf.GRENZEN.liste);
  assert.deepEqual(s.liste[0], { id: "t1", wer: "a b", grund: "<b>g</b>", zeit: 5 });
});

// ---------- Abholen mit nachgebauter Gmail-Antwort ----------
/**
 * Gmail-Attrappe wie der claude.ai-Connector: Antworten mit .payload; Verläufe mit Labels und Papierkorb.
 * kaputt: {tool: fehler} lässt ein Werkzeug mit diesem Fehler ablehnen (änderbar über g.kaputt).
 */
function fakeGmail({ fehlerLabel = true, kaputt = {}, seite = 50 } = {}) {
  const labels = [{ labelId: "INBOX", labelType: "SYSTEM", name: "INBOX" }, { labelId: "Label_7", labelType: "USER", name: "Planer/Eingang" }];
  if (fehlerLabel) labels.push({ labelId: "Label_8", labelType: "USER", name: "Planer/Fehler" });
  const threads = new Map();
  const calls = [];
  let n = 0;
  const g = {
    calls, threads, labels, kaputt,
    zahl: (tool) => calls.filter((x) => x.tool === tool).length,
    lege(betreff, text, extra = {}) { const id = "th" + (++n); threads.set(id, { id, labels: ["Label_7"], trash: false, betreff, text, ...extra }); return id; },
    async call(tool, input) {
      calls.push({ tool, input });
      if (g.kaputt[tool]) throw g.kaputt[tool];
      const name = (id) => labels.find((l) => l.labelId === id)?.name;
      const p = {
        list_labels: () => ({ labels }),
        search_threads: () => {
          const mitFehler = labels.some((l) => l.name === "Planer/Fehler");
          assert.equal(input.query, mitFehler ? "label:planer-eingang -label:planer-fehler" : "label:planer-eingang");
          assert.equal(input.view, "THREAD_VIEW_IDS_ONLY");
          assert.equal(input.pageSize, 50);
          // neueste zuerst, wie Gmail
          const alle = [...threads.values()].filter((t) => !t.trash && t.labels.some((l) => name(l) === "Planer/Eingang") && !t.labels.some((l) => name(l) === "Planer/Fehler")).reverse();
          const ab = Number(input.pageToken || 0);
          return { threads: alle.slice(ab, ab + seite).map((t) => ({ id: t.id })), ...(ab + seite < alle.length ? { nextPageToken: String(ab + seite) } : {}) };
        },
        get_thread: () => {
          const t = threads.get(input.threadId);
          assert.equal(input.messageFormat, "PLAIN_TEXT");
          const msg = (x, i) => ({ id: `${t.id}m${i}`, threadId: t.id, sender: x.von ?? ICH, toRecipients: x.an ?? [ICH], subject: x.betreff, plaintextBody: x.text, internalDate: t.datum ?? "1765280000000", labelIds: x.fremd ? t.labels : ["SENT", ...t.labels] });
          return { id: t.id, messageCount: t.anzahl ?? 1 + (t.weitere || []).length, messages: [t, ...(t.weitere || [])].map(msg) };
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
const leg = (g, x = {}, betreff, extra) => { const a = auftrag(x); return g.lege(betreff ?? `${pf.BETREFF} ${a.kennung}`, JSON.stringify(a), extra); };
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

test("Abholen: gültiger Auftrag wird Karte, danach (nicht vorher) Papierkorb", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const th = leg(g);
  const neue = [];
  const box = pf.erstellePostfach(pl.deps(g, { onNeu: (k) => neue.push(...k) }));
  const st = await box.lauf();
  assert.equal(pl.store.size, 1);
  const c = [...pl.store.values()][0];
  assert.equal(c.id, await pf.kartenId("jobboerse:neu:12345"));
  assert.equal(c.postfachKennung, "jobboerse:neu:12345");
  assert.equal(c.createdAt, 1765280000000); // Zeit der Mail, in jedem Fenster gleich
  assert.equal(g.threads.get(th).trash, true);
  assert.deepEqual([st.uebernommen, st.fehler, st.zuletzt, st.problem, st.hinweis, st.pause, st.laeuft, st.neu], [1, 0, 1765290000000, "", "", "", false, 1]);
  assert.deepEqual(g.calls.map((x) => x.tool), ["list_labels", "search_threads", "get_thread", "trash_thread"]);
  assert.deepEqual(neue.map((k) => k.title), ["Werkstudent Daten (Firma A)"]);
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

test("Abholen: gibt es die Karte im Speicher schon (anderes Gerät war schneller), wird nichts überschrieben und nicht gezählt", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const th = leg(g);
  let versuche = 0;
  const st = await pf.erstellePostfach(pl.deps(g, { schreibe: async () => { versuche++; return false; } })).lauf();
  assert.equal(versuche, 1);
  assert.deepEqual([st.uebernommen, st.neu, st.problem], [0, 0, ""]);
  assert.equal(g.threads.get(th).trash, true);
});

test("Abholen: Ungültiges bekommt Planer/Fehler, bleibt liegen, wird nicht erneut gezählt und nennt den Grund", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const a = leg(g, { links: [{ url: "http://jobs.example/1" }] });
  const b = g.lege("[planer-postfach] x", "kein json");
  const c = leg(g, { kennung: "jobboerse:neu:2" });
  const d = leg(g, { kennung: "jobboerse:neu:3" }, undefined, { von: "fremd@anders.example" });
  const box = pf.erstellePostfach(pl.deps(g));
  let st = await box.lauf();
  assert.deepEqual([st.uebernommen, st.fehler], [1, 3]);
  for (const id of [a, b, d]) { assert.equal(g.threads.get(id).trash, false); assert.ok(g.threads.get(id).labels.includes("Label_8")); }
  assert.equal(g.threads.get(c).trash, true);
  assert.equal(pl.store.size, 1);
  assert.deepEqual(st.liste.map((x) => [x.id, x.wer, x.grund, x.zeit]).sort(), [
    [a, "jobboerse:neu:12345", "Links nur mit https://.", 1765290000000],
    [b, "[planer-postfach] x", "Der Text ist kein gültiges JSON-Objekt (vielleicht abgeschnitten).", 1765290000000],
    [d, "[planer-postfach] jobboerse:neu:3", "Absender und Empfänger müssen dieselbe eigene Adresse sein.", 1765290000000],
  ].sort());
  st = await box.lauf();
  assert.deepEqual([st.uebernommen, st.fehler], [1, 3]);
  assert.equal(g.zahl("get_thread"), 4);
});

test("Abholen: fehlt das Label Planer/Fehler, wird es angelegt und erst danach in der Suche ausgeschlossen", async () => {
  const g = fakeGmail({ fehlerLabel: false }), pl = fakePlaner();
  const th = leg(g, { version: 7 }), th2 = leg(g, { kennung: "k2", version: 7 });
  const box = pf.erstellePostfach(pl.deps(g));
  const st = await box.lauf();
  assert.deepEqual(g.calls.filter((x) => x.tool === "create_label").map((x) => x.input), [{ displayName: "Planer/Fehler" }]);
  assert.deepEqual(g.threads.get(th).labels, ["Label_7", "Label_99"]);
  assert.deepEqual(g.threads.get(th2).labels, ["Label_7", "Label_99"]);
  assert.equal(st.fehler, 2);
  await box.lauf(); // die Attrappe prüft dabei die Suche mit „-label:planer-fehler“
  assert.equal(g.zahl("get_thread"), 2);
});

test("Abholen: lässt sich das Label Planer/Fehler nicht anlegen, steht das da und der Planer versucht es seltener", async (t) => {
  const g = fakeGmail({ fehlerLabel: false }), pl = fakePlaner();
  g.kaputt.create_label = { code: "tool_error" };
  const th = leg(g, { version: 7 });
  leg(g, { kennung: "gut" });
  const box = pf.erstellePostfach(pl.deps(g));
  const st = await box.lauf();
  assert.deepEqual([st.uebernommen, st.fehler, st.pause], [1, 1, ""]); // der gültige Auftrag läuft trotzdem
  assert.equal(st.problem, "Das Label „Planer/Fehler“ ließ sich nicht anlegen.");
  assert.deepEqual(g.threads.get(th).labels, ["Label_7"]);
  t.after(() => box.stop());
  box.start(20);
  await warte(330); // 16 Takte, aber nur wenige Versuche
  box.stop();
  assert.ok(g.zahl("create_label") <= 5, String(g.zahl("create_label")));
  assert.equal(box.stand().fehler, 1);
  // gibt es das Label inzwischen (hier: Gmail meldet „gibt es schon“), wird es aus der Liste genommen
  g.labels.push({ labelId: "Label_8", labelType: "USER", name: "Planer/Fehler" });
  const st2 = await box.lauf({ vonHand: true });
  assert.deepEqual([st2.problem, st2.fehler], ["", 1]);
  assert.deepEqual(g.threads.get(th).labels, ["Label_7", "Label_8"]);
});

test("Abholen: die Karte trägt die Zeit der Mail, aber nie eine Zeit in der Zukunft", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  leg(g, { kennung: "morgen" }, undefined, { datum: "1765999999999" });
  leg(g, { kennung: "ohne" }, undefined, { datum: "kaputt" });
  await pf.erstellePostfach(pl.deps(g)).lauf();
  assert.deepEqual([...pl.store.values()].map((c) => c.createdAt), [1765290000000, 1765290000000]);
});

test("Abholen: schlägt das Schreiben fehl, bleibt die Mail liegen und der nächste Lauf holt sie", async () => {
  const g = fakeGmail(), pl = fakePlaner({ schreibFehler: { code: "quota_exceeded" } });
  const th = leg(g), th2 = leg(g, { kennung: "k2" });
  const deps = pl.deps(g);
  const box = pf.erstellePostfach(deps);
  let st = await box.lauf();
  assert.equal(g.threads.get(th).trash, false);
  assert.equal(pl.store.size, 0);
  assert.equal(st.uebernommen, 0);
  assert.match(st.problem, /nicht speichern \(quota_exceeded\)/);
  assert.equal(g.zahl("get_thread"), 1); // der Speicher schreibt nicht: die zweite Mail wird gar nicht erst angefasst
  assert.equal(g.zahl("trash_thread"), 0);
  const box2 = pf.erstellePostfach({ ...deps, schreibe: async (c) => pl.store.set(c.id, c) });
  st = await box2.lauf();
  assert.equal(g.threads.get(th).trash && g.threads.get(th2).trash, true);
  assert.equal(pl.store.size, 2);
  assert.equal(st.problem, "");
});

test("Abholen: antwortet der Speicher nicht, endet der Lauf nach der Frist und die Mail bleibt liegen", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const th = leg(g);
  const st = await pf.erstellePostfach(pl.deps(g, { schreibMs: 30, schreibe: () => new Promise(() => {}) })).lauf();
  assert.match(st.problem, /nicht speichern \(timeout\)/);
  assert.equal(g.threads.get(th).trash, false);
  assert.equal(st.laeuft, false);
});

test("Abholen: Gmail antwortet beim Wegräumen nicht, der nächste Lauf räumt nur noch weg", async () => {
  const g = fakeGmail({ kaputt: { trash_thread: { code: "server_unavailable", retryable: true } } }), pl = fakePlaner();
  const th = leg(g), th2 = leg(g, { kennung: "k2" });
  const box = pf.erstellePostfach(pl.deps(g));
  let st = await box.lauf();
  assert.equal(pl.store.size, 2); // beide Karten sind geschrieben, nur das Wegräumen fehlt
  assert.match(st.problem, /Papierkorb legen: Gmail antwortet gerade nicht\.$/);
  assert.equal(st.pause, "");
  assert.equal(st.uebernommen, 2);
  assert.equal(g.zahl("trash_thread"), 1); // nach dem ersten Fehlschlag in diesem Lauf kein zweiter Versuch
  g.kaputt = {};
  const first = structuredClone([...pl.store.values()]);
  st = await box.lauf();
  assert.deepEqual([...pl.store.values()], first);
  assert.equal(g.threads.get(th).trash && g.threads.get(th2).trash, true);
  assert.deepEqual([st.uebernommen, st.neu, st.problem], [2, 0, ""]); // nur weggeräumt, nicht noch einmal übernommen
  assert.equal(g.zahl("get_thread"), 2); // und nicht noch einmal gelesen
});

test("Rückzug: verweigert Gmail den Papierkorb, wird nicht wieder gefragt, Karten entstehen weiter; „Jetzt prüfen“ versucht es neu", async () => {
  const g = fakeGmail({ kaputt: { trash_thread: { code: "approval_required" } } }), pl = fakePlaner();
  const th = leg(g), th2 = leg(g, { kennung: "k2" });
  const box = pf.erstellePostfach(pl.deps(g));
  let st = await box.lauf();
  assert.equal(pl.store.size, 2);
  assert.equal(g.zahl("trash_thread"), 1); // eine Frage, keine zweite
  assert.equal(st.pause, "aufraeumen");
  assert.equal(st.problem, "Die Mail ließ sich nicht in den Papierkorb legen: die Zustimmung dafür fehlt. Die Karten sind angelegt, die Mails bleiben im Label „Planer/Eingang“ liegen. " + pf.SPAETER);
  // die nächsten Takte: neue Mail wird Karte, aber kein Papierkorb-Aufruf und kein erneutes Lesen der alten
  const th3 = leg(g, { kennung: "k3" });
  for (let i = 0; i < 3; i++) st = await box.lauf();
  assert.equal(pl.store.size, 3);
  assert.equal(g.zahl("trash_thread"), 1);
  assert.equal(g.zahl("get_thread"), 3);
  assert.deepEqual([st.uebernommen, st.pause], [3, "aufraeumen"]);
  // von Hand: Rückzug aufgehoben, alles wird weggeräumt, nichts doppelt
  g.kaputt = {};
  st = await box.lauf({ vonHand: true });
  assert.equal([th, th2, th3].every((id) => g.threads.get(id).trash), true);
  assert.equal(pl.store.size, 3);
  assert.deepEqual([st.uebernommen, st.pause, st.problem], [3, "", ""]);
});

test("Rückzug: Label Planer/Fehler nicht freigegeben, gültige Aufträge laufen weiter, Fehler zählen einmal (auch nach Neustart)", async () => {
  const g = fakeGmail({ fehlerLabel: false, kaputt: { create_label: { code: "not_in_manifest" } } }), pl = fakePlaner();
  const a = leg(g, { version: 7 }), b = leg(g, { kennung: "k2", version: 7 }), c = leg(g, { kennung: "k3" });
  let gespeichert = null;
  const speicher = { lesen: () => gespeichert, schreiben: (s) => { gespeichert = structuredClone(s); } };
  const box = pf.erstellePostfach(pl.deps(g, { speicher }));
  let st = await box.lauf();
  assert.deepEqual([st.uebernommen, st.fehler, st.pause], [1, 2, "aufraeumen"]);
  assert.equal(g.threads.get(c).trash, true);
  assert.equal(g.zahl("create_label"), 1);
  assert.equal(st.problem, "Das Label „Planer/Fehler“ ließ sich nicht setzen: Gmail ist für den Planer nicht freigegeben. Ungültige Aufträge bleiben im Label „Planer/Eingang“ liegen. " + pf.SPAETER);
  st = await box.lauf();
  assert.deepEqual([st.fehler, g.zahl("create_label"), g.zahl("get_thread")], [2, 1, 3]);
  // Neustart: dieselben Verläufe liegen noch da, werden einmal neu angesehen, aber nicht neu gezählt
  const box2 = pf.erstellePostfach(pl.deps(g, { speicher }));
  st = await box2.lauf();
  assert.deepEqual([st.fehler, st.liste.length, g.zahl("create_label")], [2, 2, 2]);
  // jetzt freigegeben: beim nächsten Prüfen von Hand bekommen beide das Label
  g.kaputt = {};
  st = await box2.lauf({ vonHand: true });
  assert.deepEqual([st.fehler, st.pause, st.problem], [2, "", ""]);
  for (const id of [a, b]) assert.deepEqual(g.threads.get(id).labels, ["Label_7", "Label_99"]);
});

test("Rückzug: Gmail nicht verbunden, der Takt ruft nicht wieder an; „Jetzt prüfen“ schon", async (t) => {
  const g = fakeGmail({ kaputt: { list_labels: { code: "needs_reauth" } } }), pl = fakePlaner();
  leg(g);
  const box = pf.erstellePostfach(pl.deps(g));
  t.after(() => box.stop());
  box.start(20);
  await warte(150);
  assert.equal(g.zahl("list_labels"), 1);
  let st = box.stand();
  assert.deepEqual([st.zuletzt, st.pause, st.problem], [null, "gmail", "Die Gmail-Verbindung ist abgelaufen. " + pf.SPAETER]);
  g.kaputt = {};
  st = await box.lauf({ vonHand: true });
  assert.deepEqual([st.uebernommen, st.pause, st.problem], [1, "", ""]);
  await warte(80); // danach läuft der Takt wieder
  box.stop();
  assert.ok(g.zahl("list_labels") >= 3, String(g.zahl("list_labels")));
});

test("Rückzug: antwortet Gmail nicht, wächst der Abstand (kein Anruf in jedem Takt)", async (t) => {
  const g = fakeGmail({ kaputt: { list_labels: { code: "server_unavailable", retryable: true } } }), pl = fakePlaner();
  const box = pf.erstellePostfach(pl.deps(g));
  t.after(() => box.stop());
  box.start(20);
  await warte(330); // 16 Takte: Versuche in Takt 1, 3, 7, 15 statt in jedem
  box.stop();
  const n = g.zahl("list_labels");
  assert.ok(n >= 3 && n <= 5, String(n));
  const st = box.stand();
  assert.deepEqual([st.pause, st.zuletzt], ["", null]);
  assert.equal(st.problem, "Gmail antwortet gerade nicht. Der Planer versucht es später wieder.");
});

test("Takt: im Hintergrund wird nicht geprüft, beim Zurückkehren einmal nachgeholt", async (t) => {
  const g = fakeGmail(), pl = fakePlaner();
  let sichtbar = false;
  const box = pf.erstellePostfach(pl.deps(g, { sichtbar: () => sichtbar }));
  t.after(() => box.stop());
  box.start(20);
  await warte(120);
  assert.equal(g.calls.length, 0);
  sichtbar = true;
  box.takt(); // wie beim Ereignis visibilitychange
  box.takt();
  await warte(10);
  box.stop();
  assert.equal(g.zahl("list_labels"), 1);
  await box.lauf();
  box.takt(); // nichts fällig: kein weiterer Aufruf
  await warte(10);
  assert.equal(g.zahl("list_labels"), 2);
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

test("Abholen: zwei Fenster teilen sich die Zähler, keines überschreibt die Zahlen des anderen", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  let gespeichert = null;
  const speicher = { lesen: () => gespeichert, schreiben: (s) => { gespeichert = structuredClone(s); } };
  const [a, b] = [pf.erstellePostfach(pl.deps(g, { speicher })), pf.erstellePostfach(pl.deps(g, { speicher }))];
  leg(g);
  await a.lauf();
  leg(g, { kennung: "k2" }); leg(g, { kennung: "k3", version: 9 });
  const st = await b.lauf(); // Fenster b hat den ersten Auftrag nie gesehen
  assert.deepEqual([st.uebernommen, st.fehler], [2, 1]);
  assert.deepEqual([(await a.lauf()).uebernommen, gespeichert.uebernommen, gespeichert.fehler], [2, 2, 1]);
});

test("Abholen: zweimal derselbe Auftrag in Gmail ergibt eine Karte", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const x = leg(g), y = leg(g);
  const st = await pf.erstellePostfach(pl.deps(g)).lauf();
  assert.equal(pl.store.size, 1);
  assert.equal(st.uebernommen, 1);
  assert.equal(g.threads.get(x).trash && g.threads.get(y).trash, true);
});

test("Abholen: Verlauf mit mehreren Nachrichten: alle gültig ergibt je Kennung eine Karte, sonst bleibt der ganze Verlauf liegen", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const a2 = auftrag({ kennung: "k2", titel: "Zweite" });
  const gut = leg(g, {}, undefined, { weitere: [{ betreff: "[planer-postfach] jobboerse:neu:12345", text: JSON.stringify(auftrag()) }, { betreff: "[planer-postfach] k2", text: JSON.stringify(a2) }] });
  const gemischt = leg(g, { kennung: "k3" }, undefined, { weitere: [{ betreff: "Re: [planer-postfach] k3", text: "Antwort von jemand anderem", von: "fremd@anders.example" }] });
  const gekuerzt = leg(g, { kennung: "k4" }, undefined, { anzahl: 7 });
  const st = await pf.erstellePostfach(pl.deps(g)).lauf();
  assert.deepEqual([...pl.store.values()].map((c) => c.postfachKennung).sort(), ["jobboerse:neu:12345", "k2"]);
  assert.equal(g.threads.get(gut).trash, true);
  for (const id of [gemischt, gekuerzt]) { assert.equal(g.threads.get(id).trash, false); assert.ok(g.threads.get(id).labels.includes("Label_8")); }
  assert.deepEqual([st.uebernommen, st.fehler], [2, 2]);
  assert.match(st.liste.find((x) => x.id === gemischt).grund, /Betreff beginnt nicht/);
  assert.match(st.liste.find((x) => x.id === gekuerzt).grund, /nicht vollständig/);
});

test("Abholen: sehr viele Mails im Label kommen über mehrere Seiten, in der Reihenfolge des Eingangs; der Rest folgt", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  for (let i = 0; i < 130; i++) leg(g, { kennung: "k" + i, titel: "Nr " + i });
  const box = pf.erstellePostfach(pl.deps(g, { schreibe: async (c) => { pl.store.set(c.id, structuredClone(c)); } }));
  let st = await box.lauf();
  assert.equal(pl.store.size, 100); // zwei Seiten je 50
  assert.equal(g.zahl("search_threads"), 2);
  assert.match(st.hinweis, /sehr viele/);
  st = await box.lauf();
  assert.equal(pl.store.size, 130);
  assert.deepEqual([st.uebernommen, st.hinweis], [130, ""]);
  assert.equal([...g.threads.values()].every((t) => t.trash), true);
  // in jedem Lauf ältere vor neueren: die Reihenfolge in der Spalte folgt dem Eingang
  const reihe = [...pl.store.values()].sort((x, y) => x.order - y.order).map((c) => +c.title.slice(3));
  assert.deepEqual(reihe.slice(0, 100), Array.from({ length: 100 }, (_, i) => i + 30));
  assert.deepEqual(reihe.slice(100), Array.from({ length: 30 }, (_, i) => i));
});

test("Abholen: nach „Jetzt prüfen“ wird ein früher abgelehnter Auftrag neu angesehen und verschwindet aus der Liste, wenn er jetzt gilt", async () => {
  const g = fakeGmail({ kaputt: { label_thread: { code: "approval_required" } } }), pl = fakePlaner();
  const plans = [{ ...PLANS[0], buckets: PLANS[0].buckets.slice(1) }]; // die Spalte „Neu gefunden“ fehlt noch
  const th = leg(g);
  const box = pf.erstellePostfach(pl.deps(g, { plans: () => plans }));
  let st = await box.lauf();
  assert.deepEqual([st.fehler, st.liste.length, pl.store.size], [1, 1, 0]);
  assert.match(st.liste[0].grund, /Spalte „bneugef0912“ gibt es im Plan nicht/);
  plans[0] = PLANS[0];
  st = await box.lauf(); // der Takt sieht den Verlauf nicht neu an
  assert.equal(pl.store.size, 0);
  st = await box.lauf({ vonHand: true });
  assert.deepEqual([st.fehler, st.liste.length, pl.store.size, st.uebernommen], [1, 0, 1, 1]);
  assert.equal(g.threads.get(th).trash, true);
});

test("Abholen: ohne bestätigten Speicher kein Gmail-Aufruf", async () => {
  const g = fakeGmail(), pl = fakePlaner({ bereit: false });
  leg(g);
  const box = pf.erstellePostfach(pl.deps(g));
  let st = await box.lauf();
  assert.equal(g.calls.length, 0);
  assert.equal(st.zuletzt, null);
  st = await box.lauf({ vonHand: true });
  assert.equal(g.calls.length, 0);
  assert.equal(st.hinweis, "Der Speicher ist noch nicht bereit.");
});

test("Abholen: prüft gerade ein anderes Fenster, sagt „Jetzt prüfen“ das", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  const st = await pf.erstellePostfach(pl.deps(g, { sperre: () => null })).lauf({ vonHand: true });
  assert.equal(g.calls.length, 0);
  assert.equal(st.hinweis, "Ein anderes Fenster des Planers prüft gerade.");
});

test("Abholen: ohne Label Planer/Eingang nur „geprüft“ mit Hinweis, keine Suche, und seltener nachsehen", async (t) => {
  const g = fakeGmail(), pl = fakePlaner();
  const [eingang] = g.labels.splice(1, 1);
  const box = pf.erstellePostfach(pl.deps(g));
  const st = await box.lauf();
  assert.deepEqual(g.calls.map((x) => x.tool), ["list_labels"]);
  assert.equal(st.zuletzt, 1765290000000);
  assert.equal(st.hinweis, "Das Label „Planer/Eingang“ gibt es in Gmail noch nicht.");
  assert.deepEqual([st.problem, st.pause], ["", ""]);
  t.after(() => box.stop());
  box.start(20);
  await warte(330); // 16 Takte, aber nur wenige Blicke nach Gmail
  box.stop();
  assert.ok(g.zahl("list_labels") <= 6, String(g.zahl("list_labels")));
  // sobald es das Label gibt und Post darin liegt, geht es im normalen Takt weiter
  g.labels.push(eingang); leg(g);
  assert.equal((await box.lauf({ vonHand: true })).uebernommen, 1);
});

test("Abholen: Stand bleibt über Neustarts erhalten, gleichzeitige Aufrufe teilen einen Lauf, die Anzeige hört mit", async () => {
  const g = fakeGmail(), pl = fakePlaner();
  let gespeichert = { zuletzt: 1, uebernommen: 4, fehler: 2, problem: "" };
  const speicher = { lesen: () => gespeichert, schreiben: (s) => { gespeichert = s; } };
  const gemeldet = [];
  leg(g);
  const box = pf.erstellePostfach(pl.deps(g, { speicher, onStand: (s) => gemeldet.push(s.laeuft) }));
  const [r1, r2] = await Promise.all([box.lauf(), box.lauf()]);
  assert.equal(r1, r2);
  assert.equal(g.zahl("list_labels"), 1);
  assert.deepEqual([gespeichert.uebernommen, gespeichert.fehler], [5, 2]);
  assert.deepEqual(Object.keys(gespeichert).sort(), ["fehler", "liste", "uebernommen", "zuletzt"]); // Probleme und Rückzug gelten nur für diese Sitzung
  assert.deepEqual(gemeldet, [true, false]);
  assert.equal(pf.erstellePostfach(pl.deps(g, { speicher })).stand().uebernommen, 5);
});

test("Abholen: start prüft sofort, wenn bereit, und dann im Takt; stop hält an; aus und wieder an", async (t) => {
  const g = fakeGmail(), pl = fakePlaner();
  const box = pf.erstellePostfach(pl.deps(g));
  t.after(() => box.stop());
  box.start(40);
  await warte(1150);
  box.stop();
  const n = g.zahl("list_labels");
  assert.ok(n >= 3, String(n));
  await warte(120);
  assert.equal(g.zahl("list_labels"), n);
  box.aus("auf diesem Gerät abgeschaltet.");
  assert.equal(pf.standText(box.stand()), "Postfach: aus, auf diesem Gerät abgeschaltet.");
  box.takt();
  await warte(20);
  assert.equal(g.zahl("list_labels"), n);
  t.after(() => box.stop());
  box.start(40);
  assert.match(pf.standText(box.stand()), /^Postfach: zuletzt geprüft/);
  await warte(100);
  box.stop();
  assert.ok(g.zahl("list_labels") > n);
});

// ---------- Speicher: Karte nur anlegen, wenn es sie noch nicht gibt ----------
test("Sperre: verweigert der Browser die Web Locks, läuft die Prüfung trotzdem, aber nie doppelt", async () => {
  let n = 0;
  const fn = async () => { n++; return "lief"; };
  assert.equal(await pf.webSperre(fn, null), "lief"); // keine Schnittstelle
  assert.equal(await pf.webSperre(fn, { request: async () => { throw new DOMException("nein", "SecurityError"); } }), "lief"); // verweigert
  assert.equal(await pf.webSperre(fn, { request: async (name, opt, cb) => { assert.deepEqual([name, opt], ["planer-postfach", { ifAvailable: true }]); return cb({}); } }), "lief"); // Sperre frei
  assert.equal(n, 3);
  assert.equal(await pf.webSperre(fn, { request: async (name, opt, cb) => cb(null) }), null); // ein anderes Fenster hält sie
  assert.equal(n, 3);
  // ein Fehler aus der Prüfung selbst wird nicht als „verweigert“ gelesen und die Prüfung nicht wiederholt
  let m = 0;
  await assert.rejects(pf.webSperre(async () => { m++; throw new Error("kaputt"); }, { request: async (name, opt, cb) => cb({}) }), /kaputt/);
  assert.equal(m, 1);
});

test("Speicher: createTask überschreibt nie eine vorhandene Karte, auch wenn das Fenster sie noch nicht kennt", async () => {
  const docs = new Map();
  const doc = (id) => ({
    get: async () => ({ exists: docs.has(id), data: () => docs.get(id) }),
    set: async (v) => { docs.set(id, v); },
    delete: async () => { docs.delete(id); },
  });
  const claude = { use: async (n) => (n === "user" ? { id: async () => "pruefer" } : { doc: () => ({ collection: () => ({ doc, onSnapshot: () => () => {} }), onSnapshot: () => () => {}, set: async () => {} }) }) };
  const store = await openStore(claude);
  assert.equal(store.kind, "db");
  assert.equal(await store.createTask({ id: "tpf1", title: "aus dem Postfach" }), true);
  assert.deepEqual(docs.get("tpf1"), { title: "aus dem Postfach" });
  docs.set("tpf1", { title: "auf dem Handy geändert" });
  assert.equal(await store.createTask({ id: "tpf1", title: "aus dem Postfach" }), false);
  assert.deepEqual(docs.get("tpf1"), { title: "auf dem Handy geändert" });
  // gleichzeitig aus zwei Aufrufen: nur der erste legt an
  assert.deepEqual(await Promise.all([store.createTask({ id: "tpf2", title: "A" }), store.createTask({ id: "tpf2", title: "B" })]), [true, false]);
  assert.equal(docs.get("tpf2").title, "A");
  // antwortet die Abfrage nicht, wird trotzdem angelegt (der Planer hat vorher schon im bestätigten Stand nachgesehen)
  const kaputt = await openStore({ use: async (n) => (n === "user" ? { id: async () => "pruefer" } : { doc: () => ({ collection: () => ({ doc: (id) => ({ ...doc(id), get: async () => { throw { code: "unavailable" }; } }) }) }) }) });
  assert.equal(await kaputt.createTask({ id: "tpf3", title: "C" }), true);
  assert.equal(docs.get("tpf3").title, "C");
  const mem = await openStore(null);
  assert.deepEqual([await mem.createTask({ id: "a" }), await mem.createTask({ id: "a" })], [true, false]);
});

test("Postfach: ohne Label „Gesendet“ wird nichts angelegt (gefälschter Absender)", () => {
  assert.equal(pruefe({}, undefined, { labels: ["INBOX", "SENT", "Label_1"] }).ok, true);
  assert.equal(pruefe({}, undefined, { labels: undefined }).ok, true); // Gmail liefert keine Labels mit: wie bisher
  const r = pruefe({}, undefined, { labels: ["INBOX", "Label_1"] });
  assert.equal(r.ok, false);
  assert.match(r.fehler, /nicht aus dem eigenen Konto/);
});
