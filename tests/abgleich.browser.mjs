// Browser-Tests zum Abgleich der Oberflächen-Einstellungen zwischen Geräten und zur Warteschlange der Einfälle
// (Nachtrag vom 25.12.2026), mit ausgedachten Daten.
// Aufruf: node tests/abgleich.browser.mjs [name …]   (startet Prüfserver und Testbrowser selbst)
import { laufen, seite, vorbereiten, karte, speicher, wait, PLB } from "./browser-hilfe.mjs";

const UI = PLB + "/ui/oberflaeche";
const plan = { id: "pa", name: "Garten", color: "#3e8ee8", buckets: [{ id: "ba1", name: "To do" }], labels: {}, createdAt: 1 };
const meta = (x = {}) => ({ schema: 2, plans: [plan], settings: {}, frames: [], ...x });
const alles = (m, ui) => { const d = speicher(m, { karte1: karte({}) }); if (ui) d.docs[UI] = ui; return d; };
const pref = { area: "kalender", mailKi: false, morgen: false };
const uiIm = async (s) => JSON.parse(await s.js(`JSON.stringify(window.__db.docs[${JSON.stringify(UI)}] ?? null)`));
const stelle = async (s, id, wert) => {
  await s.js("document.getElementById('b-settings').click()"); await wait(250);
  await s.js(`(() => { const x = document.getElementById(${JSON.stringify(id)}); if (x.type === "checkbox") x.checked = ${JSON.stringify(wert)}; else x.value = ${JSON.stringify(wert)}; x.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await s.js("document.getElementById('st-close').click()");
};
/** Schreiben eines anderen Geräts, mit Meldung an dieses Fenster. */
const fremd = (s, ui) => s.js(`claude.use("db").then((db) => db.doc(${JSON.stringify(UI)}).set(${JSON.stringify(ui)}))`);
const farben = { "ich@beispiel.example": "#d50000" };

await laufen({
  // Einfall wartet, die App startet ohne Datenspeicher: er darf nicht im Arbeitsspeicher verschwinden
  ohneSpeicher: async (base, ok) => {
    const s = await seite(base, `window.__db = {}; localStorage.setItem("planer.eingangWarte", '["Idee von gestern"]');`, { pfad: "ohne.html", warte: 2000 });
    ok("Einfall wartet weiter auf den Datenspeicher", /Idee von gestern/.test(await s.js("localStorage.getItem('planer.eingangWarte')") || ""));
    s.ende();
  },
  // Browser-Speicher voll: der zweite Einfall liegt nur im Fenster und muss trotzdem ankommen
  voll: async (base, ok) => {
    const s = await seite(base, vorbereiten({ db: alles(meta()), pref, halte: [PLB], skript: `localStorage.setItem("planer.eingangWarte", '["Idee eins"]');
      const alt = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "planer.eingangWarte") throw new DOMException("voll", "QuotaExceededError"); return alt.call(this, k, v); };` }));
    await s.taste("E", 2 | 8); await wait(200);
    await s.tippe("#eg-text", "Idee zwei"); await s.taste("Enter"); await wait(300);
    await s.js("window.__mockDbFrei()"); await wait(1500);
    const t = (await s.karten()).map((c) => c.title);
    ok("beide Einfälle sind Karten", t.includes("Idee eins") && t.includes("Idee zwei"), t.join());
    s.ende();
  },
  // Änderung vor dem bestätigten Stand, danach kommt ein neuerer Stand eines anderen Geräts
  aelter: async (base, ok) => {
    const s = await seite(base, vorbereiten({ db: alles(meta(), { theme: "dunkel", accent: "violett", at: 1000 }), pref: { ...pref, uiAt: 1000 }, halte: [UI] }));
    await stelle(s, "st-theme", "system"); await wait(1900);
    await s.js(`window.__db.docs[${JSON.stringify(UI)}] = { theme: "hell", accent: "blau", colors: ${JSON.stringify(farben)}, at: Date.now() + 1000 }`);
    await s.js("window.__mockDbFrei()"); await wait(2500);
    const ui = await uiIm(s);
    ok("neuerer Stand des anderen Geräts bleibt", ui.theme === "hell" && ui.accent === "blau" && ui.colors?.["ich@beispiel.example"] === "#d50000", JSON.stringify(ui));
    s.ende();
  },
  // Nachtrag: kurz nach einer eigenen Änderung kommt ein Stand, dem dieser Schlüssel fehlt; die Änderung muss trotzdem hinaus
  fehlt: async (base, ok) => {
    const s = await seite(base, vorbereiten({ db: alles(meta(), { theme: "dunkel", accent: "violett", at: 1000 }), pref: { ...pref, uiAt: 1000 } }), { warte: 1500 });
    await stelle(s, "st-theme", "hell");
    await fremd(s, { accent: "blau", at: Date.now() + 1000 }); await wait(3000);
    const ui = await uiIm(s);
    ok("eigene Änderung ist geschrieben, die fremde bleibt", ui.theme === "hell" && ui.accent === "blau", JSON.stringify(ui));
    s.ende();
  },
  // Neues Gerät: eine frühe Änderung darf die vorhandenen Einstellungen nicht durch Vorgaben ersetzen
  neuesGeraet: async (base, ok) => {
    const s = await seite(base, vorbereiten({ db: alles(meta(), { theme: "dunkel", accent: "blau", colors: farben, weekends: false, at: 5000 }), pref, halte: [UI] }));
    await stelle(s, "st-theme", "hell"); await wait(1900);
    await s.js("window.__mockDbFrei()"); await wait(2500);
    const ui = await uiIm(s);
    ok("frühe Änderung kommt dazu, der Rest bleibt", ui.theme === "hell" && ui.accent === "blau" && ui.weekends === false && ui.colors?.["ich@beispiel.example"] === "#d50000", JSON.stringify(ui));
    ok("gilt auch im Fenster", (await s.js("document.documentElement.dataset.accent")) === "blau" && (await s.js("document.documentElement.dataset.theme")) === "light");
    s.ende();
  },
  // Umzug aus dem alten Feld meta.ui, während die Pläne noch laden
  umzug: async (base, ok) => {
    const s = await seite(base, vorbereiten({ db: alles(meta({ ui: { theme: "dunkel", accent: "blau", colors: farben, at: 5000 } })), pref, halte: [PLB] }));
    await stelle(s, "st-theme", "hell"); await wait(1900);
    await s.js("window.__mockDbFrei()"); await wait(2500);
    const ui = await uiIm(s);
    ok("altes Feld und frühe Änderung landen im eigenen Dokument", ui?.theme === "hell" && ui.accent === "blau" && ui.colors?.["ich@beispiel.example"] === "#d50000", JSON.stringify(ui));
    s.ende();
  },
  // Laufender Zeitgeber nach einem neueren Stand: schreibt nichts Altes mehr
  zeitgeber: async (base, ok) => {
    const s = await seite(base, vorbereiten({ db: alles(meta(), { theme: "dunkel", accent: "violett", at: 1000 }), pref: { ...pref, uiAt: 1000 } }));
    await stelle(s, "st-theme", "hell"); await wait(200);
    await fremd(s, { theme: "system", accent: "violett", at: Date.now() + 1000 }); await wait(300);
    // noch unterwegs: das andere Gerät hat schon wieder geschrieben, dieses Fenster weiß es noch nicht
    await s.js(`window.__db.docs[${JSON.stringify(UI)}] = { theme: "dunkel", accent: "magenta", at: Date.now() + 5000 }`); await wait(2200);
    const ui = await uiIm(s);
    ok("alter Zeitgeber überschreibt nichts", ui.accent === "magenta" && ui.theme === "dunkel", JSON.stringify(ui));
    s.ende();
  },
  // Zwei Geräte ändern Verschiedenes: beides bleibt, und es wird nicht endlos hin und her geschrieben
  beide: async (base, ok) => {
    const s = await seite(base, vorbereiten({ db: alles(meta(), { theme: "dunkel", accent: "violett", at: 1000 }), pref: { ...pref, uiAt: 1000 }, skript: "window.__n = 0; window.__mockDbStoerung = (art, pfad) => { if (pfad.endsWith('/ui/oberflaeche')) window.__n++; return null; };" }));
    await stelle(s, "st-theme", "hell"); await wait(200);
    await fremd(s, { theme: "dunkel", accent: "blau", at: Date.now() + 1000 }); await wait(4000);
    const ui = await uiIm(s);
    ok("beide Änderungen bleiben", ui.theme === "hell" && ui.accent === "blau", JSON.stringify(ui));
    ok("höchstens ein eigenes Schreiben", (await s.js("window.__n")) === 2, String(await s.js("window.__n")));
    ok("keine Seitenfehler", !s.fehler.length, s.fehler.join());
    s.ende();
  },
});
