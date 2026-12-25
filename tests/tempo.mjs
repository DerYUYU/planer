// Tempo messen mit 200 ausgedachten Karten und 300 Terminen: Start und Ansichtswechsel.
// Gemessen wird im Playwright-Testbrowser ohne Fenster: Dauer des Zeichnens (synchron plus nächstes Bild).
// Aufruf: node tests/tempo.mjs   (gibt Millisekunden als Median aus, prüft nichts)
import { karte, laufen, seite, speicher, vorbereiten, wait } from "./browser-hilfe.mjs";

const NAMEN = ["Garten", "Umzug", "Fotobuch", "Sprachkurs"];
const plans = NAMEN.map((name, i) => ({ id: "p" + i, name, color: ["#3e8ee8", "#2bb7b3", "#e2b93b", "#a78bfa"][i], buckets: [{ id: `b${i}a`, name: "To do" }, { id: `b${i}b`, name: "In Arbeit" }, { id: `b${i}c`, name: "Erledigt" }], labels: { 0: "Draußen" }, createdAt: i }));
const pad = (n) => String(n).padStart(2, "0"), T0 = Date.now(), TAG = 864e5;
const key = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const karten = {};
for (let i = 0; i < 200; i++) {
  const p = i % 4, fertig = i % 5 === 0;
  karten["k" + i] = karte({ title: `Karte ${i} mit einem mittellangen Titel`, plan: "p" + p, bucket: `b${p}${fertig ? "c" : i % 3 ? "a" : "b"}`, order: i * 10, progress: fertig ? 2 : 0, done: fertig, doneAt: fertig ? T0 - (i % 40) * TAG : null,
    due: i % 2 ? key(T0 + ((i % 30) - 8) * TAG) : null, durMin: 30 + (i % 4) * 15, labels: i % 3 ? [] : [0], checklist: i % 4 ? [] : [{ id: "x1", text: "Schritt", done: false }],
    timeLog: i % 6 ? [] : [{ start: T0 - (i % 20) * TAG - 36e5, end: T0 - (i % 20) * TAG }], createdAt: T0 - i * 36e5 });
}
const extra = [];
for (let i = 0; i < 300; i++) { const s = new Date(T0 + ((i % 42) - 14) * TAG); s.setHours(7 + (i % 13), (i % 4) * 15, 0, 0); extra.push([`Termin ${i}`, s.toISOString(), new Date(+s + 45 * 6e4).toISOString()]); }

await laufen({
  tempo: async (base) => {
    const med = (l) => l.sort((a, b) => a - b)[Math.floor(l.length / 2)];
    const starts = [], mess = {};
    for (let r = 0; r < 3; r++) {
      const s = await seite(base, vorbereiten({ db: speicher({ schema: 2, plans, settings: {}, frames: [] }, karten), pref: { view: "woche", area: "kalender", postfachAus: true, rundgang: 1 }, skript: `window.__mockExtra = ${JSON.stringify(extra)};
        window.__start = 0; new MutationObserver((_, o) => { if (document.querySelectorAll(".ev").length > 20) { window.__start = performance.now(); o.disconnect(); } }).observe(document, { childList: true, subtree: true });` }), { warte: 1500 });
      try {
        starts.push(await s.js("Math.round(window.__start)"));
        const miss = async (name, tu) => { const ms = await s.js(`(async () => { const t = performance.now(); ${tu}; await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); return performance.now() - t; })()`); (mess[name] ??= []).push(ms); await wait(250); };
        for (let i = 0; i < 3; i++) {
          for (const v of ["monat", "agenda", "tag", "woche"]) await miss("Kalender " + v, `document.querySelector('#calview .seg button[data-v=${v}]').click()`);
          await miss("zum Planer", "document.getElementById('a-planer').click()");
          for (const id of ["ps-hub", "ps-tag", "ps-rueck", "ps-meine"]) await miss("Planer " + id.slice(3), `document.getElementById('${id}').click()`);
          await miss("Planer Board", "[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Garten')).click()");
          for (const v of ["raster", "zeitplan", "diagramme", "board"]) await miss("Planer " + v, `document.getElementById('pv-${v}').click()`);
          await miss("zum Kalender", "document.getElementById('a-kalender').click()");
        }
      } finally { s.ende(); }
    }
    console.log("Start bis Termine sichtbar:", med(starts), "ms", JSON.stringify(starts));
    for (const [n, l] of Object.entries(mess)) console.log(n.padEnd(22), med(l).toFixed(1), "ms");
  },
});
