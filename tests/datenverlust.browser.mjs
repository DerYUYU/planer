// Browser-Tests gegen Datenverlust im Meta-Dokument (Pläne, Einstellungen, Frames), mit ausgedachten Daten:
// K1: Speicher antwortet beim Start langsam, ein Einfall aus dem Eingang darf nichts überschreiben.
// K2: Gerät zeigt einen alten Stand aus dem Zwischenspeicher, ein Ansichtswechsel darf ihn nicht zurückschreiben.
// Startet den Prüfserver und den Playwright-Testbrowser ohne Fenster selbst (nie Edge oder den Browser des Nutzers).
// Aufruf: node tests/datenverlust.browser.mjs [k1|k2]   (ohne Angabe beide; Ende mit Code 1 bei einem Fehler)
import { laufen, seite, vorbereiten, wait } from "./browser-hilfe.mjs";

// ---------- ausgedachte Daten ----------
const PLB = "data/users/pruefer/planer";
const planA = { id: "pa", name: "Garten", color: "#3e8ee8", buckets: [{ id: "ba1", name: "To do" }, { id: "ba2", name: "Neue Spalte vom PC" }], labels: {}, createdAt: 1 };
const planB = { id: "pb", name: "Umzug", color: "#2bb7b3", buckets: [{ id: "bb1", name: "To do" }], labels: {}, createdAt: 2 };
const frame = { id: "f1", name: "Vormittag", color: "#7986cb", days: [0, 1, 2, 3, 4], start: 540, end: 720, filter: {} };
const metaNeu = { schema: 2, plans: [planA, planB], settings: { workStart: "07:30" }, frames: [frame] };
const karte = { title: "Beet umgraben", plan: "pa", bucket: "ba1", order: 1000, progress: 0, done: false, prio: 2, labels: [], checklist: [], links: [], comments: [], createdAt: 3 };
const docs = (meta, extra = {}) => ({ docs: { [PLB]: meta, [PLB + "/tasks/tk1"]: karte, ...extra } });

const metaIm = (s) => s.js(`JSON.stringify(window.__db.docs[${JSON.stringify(PLB)}])`).then((x) => JSON.parse(x || "null"));
const heil = (m) => !!m && m.plans?.length >= 2 && m.plans.find((p) => p.id === "pa")?.buckets?.length === 2 && m.settings?.workStart === "07:30" && m.frames?.length === 1;

async function k1(base, ok) {
  const s = await seite(base, vorbereiten({ db: docs(metaNeu), halte: [PLB] }));
  try {
    // Speicher hat noch nicht geantwortet: Einfall über Strg+Umschalt+E
    await s.send("Input.dispatchKeyEvent", { type: "keyDown", key: "E", code: "KeyE", modifiers: 2 | 8, windowsVirtualKeyCode: 69 });
    await wait(200);
    ok("Eingang öffnet beim Laden", await s.js("!!document.getElementById('eg-text')"));
    await s.js("document.getElementById('eg-text').focus()");
    await s.send("Input.insertText", { text: "Idee beim Hochfahren" });
    await s.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await wait(1000);
    const vorher = await metaIm(s);
    ok("Meta vor dem Laden unverändert", heil(vorher) && vorher.plans.length === 2, JSON.stringify(vorher)?.slice(0, 200));
    ok("Hinweis „Der Planer lädt noch“", /lädt noch/.test(await s.js("document.getElementById('t-text').textContent")), await s.js("document.getElementById('t-text').textContent"));
    // Stand kommt an: Einfall wird nachgeholt
    await s.js("window.__mockDbFrei()");
    await wait(1500);
    const nach = await metaIm(s);
    const eg = nach?.plans?.find((p) => p.name === "Eingang");
    const karten = JSON.parse(await s.js(`JSON.stringify(Object.entries(window.__db.docs).filter(([k]) => k.startsWith(${JSON.stringify(PLB + "/tasks/")})).map(([, v]) => v))`));
    const neu = karten.find((c) => c.title === "Idee beim Hochfahren");
    ok("Nach dem Laden: alte Pläne, Einstellungen, Frames da", heil(nach), JSON.stringify(nach)?.slice(0, 200));
    ok("Nach dem Laden: Einfall als Karte im Plan „Eingang“", !!eg && neu?.plan === eg.id, JSON.stringify({ eg: eg?.id, neu: neu?.plan }));
    ok("Warteschlange leer", !(await s.js("localStorage.getItem('planer.eingangWarte')")));
    ok("keine Skriptfehler", !s.fehler.length, s.fehler.join(" / ").slice(0, 200));
  } finally { s.ende(); }
}

async function k2(base, ok) {
  // altes Gerät: Zwischenspeicher kennt die neue Spalte, die Arbeitszeit und den Frame noch nicht
  const alt = { schema: 2, plans: [{ ...planA, buckets: [planA.buckets[0]] }, planB], settings: {}, frames: [], ui: { theme: "dunkel", at: 1000 } };
  const s = await seite(base, vorbereiten({ db: docs({ ...metaNeu, ui: { theme: "dunkel", at: 1000 } }), halte: [PLB], cache: { [PLB]: alt } }));
  try {
    // nur die Ansicht wechseln (Monat), dann das Design (Hell)
    await s.js("document.querySelector('#calview .seg button[data-v=monat]').click()");
    await wait(2200);
    const m1 = await metaIm(s);
    ok("Ansichtswechsel schreibt keinen alten Stand", heil(m1), JSON.stringify(m1)?.slice(0, 200));
    await s.js("document.getElementById('b-settings').click()");
    await wait(300);
    await s.js("(() => { const x = document.getElementById('st-theme'); x.value = 'hell'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
    await wait(2200);
    const m2 = await metaIm(s);
    ok("Design ändern schreibt keinen alten Stand", heil(m2), JSON.stringify(m2)?.slice(0, 200));
    await s.js("window.__mockDbFrei()");
    await wait(1500);
    const m3 = await metaIm(s);
    const ui = JSON.parse(await s.js(`JSON.stringify(Object.entries(window.__db.docs).filter(([k]) => k.startsWith(${JSON.stringify(PLB + "/ui/")})).map(([, v]) => v))`));
    ok("Nach dem Laden: Pläne, Einstellungen, Frames vom PC da", heil(m3), JSON.stringify(m3)?.slice(0, 200));
    ok("Design steht im eigenen Dokument, ohne Geräte-Werte", ui.length === 1 && ui[0].theme === "hell" && ui[0].view === undefined && ui[0].uiSize === undefined, JSON.stringify(ui));
    ok("keine Skriptfehler", !s.fehler.length, s.fehler.join(" / ").slice(0, 200));
  } finally { s.ende(); }
  // Umzug: Oberflächen-Einstellungen im alten Feld meta.ui landen ohne Verlust im eigenen Dokument
  const u = await seite(base, vorbereiten({ db: docs({ ...metaNeu, ui: { theme: "hell", accent: "blau", weekends: false, view: "monat", at: 5000 } }) }));
  try {
    await wait(800);
    const ui = JSON.parse(await u.js(`JSON.stringify(Object.entries(window.__db.docs).filter(([k]) => k.startsWith(${JSON.stringify(PLB + "/ui/")})).map(([, v]) => v))`));
    const look = await u.js("({ theme: document.documentElement.dataset.theme, accent: document.documentElement.dataset.accent })");
    ok("Umzug: altes ui gilt auf dem Gerät", look.theme === "light" && look.accent === "blau", JSON.stringify(look));
    ok("Umzug: altes ui im eigenen Dokument", ui.length === 1 && ui[0].theme === "hell" && ui[0].accent === "blau" && ui[0].weekends === false && ui[0].at >= 5000, JSON.stringify(ui));
    ok("Umzug: Meta unverändert", heil(await metaIm(u)));
    ok("Umzug: keine Skriptfehler", !u.fehler.length, u.fehler.join(" / ").slice(0, 200));
  } finally { u.ende(); }
}

// ---------- Feinschliff vom 25.12.2026: alter Datenstand, Umzug, Löschen mit zwei Fenstern ----------
const aufPlan = { area: "planer", planRoute: { kind: "plan", id: "pa", view: "board" }, morgen: false };
const TK = (id) => `${PLB}/tasks/${id}`;
const alles = (s) => s.js(`JSON.stringify(Object.fromEntries(Object.entries(window.__db.docs).filter(([k]) => k === ${JSON.stringify(PLB)} || k.startsWith(${JSON.stringify(PLB + "/tasks/")})).sort()))`);
const kartenIm = (s) => s.js(`JSON.stringify(Object.fromEntries(Object.entries(window.__db.docs).filter(([k]) => k.startsWith(${JSON.stringify(PLB + "/tasks/")})).map(([k, v]) => [k.split("/").pop(), v])))`).then(JSON.parse);
/** Schreiben eines anderen Geräts, mit Meldung an dieses Fenster. */
const fremd = (s, pfad, felder) => s.js(`claude.use("db").then((db) => db.doc(${JSON.stringify(pfad)}).update(${JSON.stringify(felder)}))`);
const ZAEHLE = "window.__schreibt = []; window.__mockDbStoerung = (art, pfad) => { window.__schreibt.push(art + ' ' + pfad); return null; };";
const menue = async (s, sel, ...texte) => { await s.rechts(sel); await wait(200); for (const t of texte) await s.klick(".pb-mz", t); };

// Erster Start der neuen Version mit einem Stand, wie ihn v1.11.2 hinterlässt: nichts davon darf sich ändern
async function altstand(base, ok) {
  const jetzt = Date.now(), H = 3600e3;
  const plaene = [
    { id: "pa", name: "Garten", color: "#3e8ee8", group: "Leben", buckets: [{ id: "ba1", name: "To do" }, { id: "ba2", name: "In Arbeit" }, { id: "be", name: "Erledigt" }], labels: { 3: "Eilig" }, createdAt: 1, autoPlan: true, zielarbeit: true, weekGoal: { kind: "stunden", value: 4 }, goal: { text: "Beet fertig" } },
    { id: "pb", name: "Umzug", color: "#2bb7b3", buckets: [{ id: "bb1", name: "To do" }], labels: {}, createdAt: 2, state: "spaeter" },
    { id: "pe", name: "Eingang", color: "#8e24aa", buckets: [{ id: "be1", name: "To do" }], labels: {}, createdAt: 3 },
  ];
  const meta = { schema: 2, plans: plaene, settings: { workStart: "07:30", workEnd: "17:00", unbekannt: "bleibt" }, frames: [frame], ui: { theme: "dunkel", accent: "violett", at: 1000 }, fremd: { a: 1 } };
  const karten = {
    [TK("a1")]: { ...karte, note: "Spaten holen", checklist: [{ id: "c1", text: "Spaten", done: true }, { id: "c2", text: "Handschuhe", done: false }], comments: [{ id: "k1", text: "Boden ist hart", at: jetzt - 50 * H }], links: [{ id: "l1", url: "https://beispiel.example/beet", title: "Anleitung" }], labels: [3] },
    [TK("a2")]: { ...karte, title: "Hecke schneiden", durMin: 60, block: { startMs: jetzt - 26 * H, endMs: jetzt - 25 * H, calId: "primary", eventId: "ev-alt-1" }, parts: [{ startMs: jetzt - 24 * H, endMs: jetzt - 23 * H, calId: "primary", eventId: "ev-alt-2" }] },
    [TK("a3")]: { ...karte, title: "Rasen mähen", bucket: "ba2", progress: 1, runningSince: jetzt - 2 * H, timeLog: [{ start: jetzt - 30 * H, end: jetzt - 29 * H }], spentMin: 60 },
    [TK("a4")]: { ...karte, title: "Laub rechen", bucket: "be", fromBucket: "ba1", progress: 2, done: true, doneAt: jetzt - 40 * H, spentMin: 45 },
    [TK("a5")]: { ...karte, title: "Teich anlegen", bucket: "be", fromBucket: "ba1", progress: 2, done: true, doneAt: jetzt - 90 * H, discarded: true, discardReason: "zu teuer" },
    [TK("a6")]: { ...karte, title: "Blumen gießen", due: "2026-01-05", myDay: "2026-01-05", repeat: { every: 1, unit: "week" }, prio: 4 },
    [TK("a7")]: { title: "Nur das Nötigste", plan: "pb", bucket: "bb1", fremdesFeld: { x: 1 } },
    [TK("a8")]: { ...karte, title: "Antwort an die Gärtnerei", plan: "pe", bucket: "be1", source: { kind: "mail", threadId: "th-1", von: "gaertnerei@beispiel.example" } },
  };
  const s = await seite(base, vorbereiten({ db: { docs: { [PLB]: meta, ...karten, [PLB + "/ui/oberflaeche"]: { theme: "dunkel", accent: "violett", at: 1000 } } }, skript: ZAEHLE }), { warte: 300 });
  try {
    const vorher = await alles(s);
    await wait(3500); // Start, Morgen-Übersicht, Erinnerung, Abgleich mit dem Kalender
    await s.js("document.getElementById('a-planer').click()"); await wait(400);
    await s.js("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Garten'))?.click()"); await wait(600);
    const schreibt = JSON.parse(await s.js("JSON.stringify(window.__schreibt)")).filter((x) => !x.endsWith("/ui/oberflaeche"));
    ok("Alter Stand: Pläne, Einstellungen und Karten bleiben Zeichen für Zeichen gleich", (await alles(s)) === vorher);
    ok("Alter Stand: kein Schreiben auf Pläne oder Karten", !schreibt.length, schreibt.join(", "));
    ok("Alter Stand: alle Karten sind zu sehen", (await s.js("document.querySelectorAll('.kcard').length")) >= 4, String(await s.js("document.querySelectorAll('.kcard').length")));
    ok("Alter Stand: keine Skriptfehler", !s.fehler.length, s.fehler.join(" / ").slice(0, 300));
  } finally { s.ende(); }
}

// Umzug alter Aufgaben ohne Plan: nur die Änderung geht hinaus, was ein anderes Gerät inzwischen ergänzt hat, bleibt
async function umzugAlt(base, ok) {
  const s = await seite(base, vorbereiten({ db: docs(metaNeu, { [TK("talt")]: { title: "Alte Aufgabe", list: "eingang", prio: 2, done: false, createdAt: 5 } }), halte: [PLB], pref: { morgen: false } }));
  try {
    await s.js(`window.__db.docs[${JSON.stringify(TK("talt"))}].note = "Notiz vom anderen Gerät"`); // dieses Fenster kennt sie noch nicht
    await s.js("window.__mockDbFrei()"); await wait(1500);
    const c = (await kartenIm(s)).talt, m = await metaIm(s);
    ok("Umzug: alte Aufgabe liegt in einem Plan", !!c?.plan && m.plans.some((p) => p.id === c.plan), JSON.stringify(c));
    ok("Umzug: Notiz des anderen Geräts bleibt", c?.note === "Notiz vom anderen Gerät", JSON.stringify(c));
    ok("Umzug: Pläne, Einstellungen, Frames bleiben", heil(m), JSON.stringify(m)?.slice(0, 200));
    ok("Umzug: keine Skriptfehler", !s.fehler.length, s.fehler.join(" / ").slice(0, 200));
  } finally { s.ende(); }
}

// Löschen, während ein anderes Fenster dieselben Karten ändert
async function loeschen(base, ok) {
  const leer = { ...karte, title: "Leere Karte" }, voll = { ...karte, title: "Mit Notiz", note: "wichtig" };
  const s = await seite(base, vorbereiten({ db: docs(metaNeu, { [TK("leer")]: leer, [TK("t2")]: voll }), pref: aufPlan }));
  try {
    // leere Karte: Rückfrage offen, das andere Fenster schreibt eine Notiz hinein
    await menue(s, ".kcard[data-id='leer']", "Löschen");
    ok("Karte löschen: Rückfrage offen", (await s.text("#ask-h")) === "Karte löschen?", String(await s.text("#ask-h")));
    await fremd(s, TK("leer"), { note: "Notiz vom anderen Fenster" }); await wait(300);
    await s.klick("#ask-ok"); await wait(500);
    ok("Karte löschen: Karte mit neuem Inhalt bleibt", (await kartenIm(s)).leer?.note === "Notiz vom anderen Fenster", JSON.stringify((await kartenIm(s)).leer || null));
    // Plan löschen: Rückfrage offen, das andere Fenster zieht eine Karte in einen anderen Plan
    await s.klick("#pl-planmenu"); await s.klick("#pm-del");
    ok("Plan löschen: Rückfrage nennt Karten mit Inhalt und bietet die Sicherung an", /haben Notizen/.test(await s.text("dialog.ask .ask-body")) && (await s.js("!!document.getElementById('pl-sichern')")), String(await s.text("dialog.ask .ask-body")));
    await fremd(s, TK("t2"), { plan: "pb", bucket: "bb1" }); await wait(300);
    await s.klick("#ask-ok"); await wait(900);
    const k = await kartenIm(s), m = await metaIm(s);
    ok("Plan löschen: umgezogene Karte bleibt", k.t2?.plan === "pb" && k.t2.note === "wichtig", JSON.stringify(k.t2 || null));
    ok("Plan löschen: Plan und seine übrigen Karten sind weg", !m.plans.some((p) => p.id === "pa") && !k.tk1 && !k.leer, JSON.stringify({ plaene: m.plans.map((p) => p.id), karten: Object.keys(k) }));
    ok("Plan löschen: der andere Plan, Einstellungen und Frames bleiben", m.plans.some((p) => p.id === "pb") && m.settings?.workStart === "07:30" && m.frames?.length === 1);
    ok("Löschen: keine Skriptfehler", !s.fehler.length, s.fehler.join(" / ").slice(0, 200));
  } finally { s.ende(); }
  // Lässt sich eine Karte nicht löschen, bleibt der Plan stehen, sonst wäre sie unsichtbar
  const f = await seite(base, vorbereiten({ db: docs(metaNeu, { [TK("t2")]: voll }), pref: aufPlan, skript: `window.__mockDbStoerung = (art, pfad) => (art === "delete" && pfad.endsWith("/t2") ? "unavailable" : null);` }));
  try {
    await f.klick("#pl-planmenu"); await f.klick("#pm-del"); await f.klick("#ask-ok"); await wait(900);
    const k = await kartenIm(f), m = await metaIm(f);
    ok("Plan löschen mit Störung: Plan und Karte bleiben", m.plans.some((p) => p.id === "pa") && !!k.t2, JSON.stringify({ plaene: m.plans.map((p) => p.id), karten: Object.keys(k) }));
    ok("Plan löschen mit Störung: Meldung", /Plan bleibt stehen/.test(await f.toast()), await f.toast());
  } finally { f.ende(); }
}

// Scheitert das Speichern einer Einstellung, bleibt sie im Fenster stehen und wird nachgeschrieben. Was ein anderes
// Gerät inzwischen an den Plänen geändert hat, bleibt dabei erhalten (Nachtrag 25.12.2026).
async function nachholen(base, ok) {
  const s = await seite(base, vorbereiten({ db: docs(metaNeu), pref: aufPlan,
    skript: `window.__stoer = true; window.__mockDbStoerung = (art, pfad) => (window.__stoer && pfad === ${JSON.stringify(PLB)} ? "permission_denied" : null);` }), { warte: 1200 });
  try {
    await s.js("document.getElementById('b-settings').click()"); await wait(300);
    await s.js(`(() => { const x = document.getElementById("st-dur"); x.value = "45"; x.dispatchEvent(new Event("change", { bubbles: true })); })()`); await wait(700);
    ok("Einstellung mit Störung: steht noch nicht im Speicher, mit Meldung", (await metaIm(s)).settings.defDur == null && /versucht es weiter/.test(await s.toast()), await s.toast());
    await s.js("document.getElementById('st-close').click()");
    const planC = { id: "pc", name: "Vom anderen Gerät", color: "#2bb7b3", buckets: [{ id: "bc1", name: "To do" }], labels: {}, createdAt: 5 };
    await s.js(`window.__stoer = false; claude.use("db").then((db) => db.doc(${JSON.stringify(PLB)}).update({ plans: ${JSON.stringify([planA, planB, planC])} }))`); await wait(500);
    ok("Einstellung mit Störung: Hinweis, dass noch etwas offen ist", /Pläne oder Einstellungen sind noch nicht gespeichert/.test(await s.js("document.body.innerText")));
    await s.js("window.dispatchEvent(new Event('online'))"); await wait(900);
    const m = await metaIm(s);
    ok("Einstellung wird nachgeschrieben", m.settings?.defDur === 45 && m.settings?.workStart === "07:30", JSON.stringify(m.settings));
    ok("Plan des anderen Geräts bleibt dabei erhalten", m.plans.length === 3 && m.frames?.length === 1, JSON.stringify(m.plans.map((p) => p.id)));
    ok("Hinweis ist wieder weg", !/Pläne oder Einstellungen sind noch nicht gespeichert/.test(await s.js("document.body.innerText")));
    ok("Nachschreiben: keine Skriptfehler", !s.fehler.length, s.fehler.join(" / ").slice(0, 200));
  } finally { s.ende(); }
}

await laufen({ k1, k2, altstand, umzugAlt, loeschen, nachholen });
