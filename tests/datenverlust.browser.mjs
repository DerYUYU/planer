// Browser-Tests gegen Datenverlust im Meta-Dokument (Pläne, Einstellungen, Frames), mit ausgedachten Daten:
// K1: Speicher antwortet beim Start langsam, ein Einfall aus dem Eingang darf nichts überschreiben.
// Startet den Prüfserver und den Playwright-Testbrowser ohne Fenster selbst (nie Edge oder den Browser des Nutzers).
// Aufruf: node tests/datenverlust.browser.mjs [k1]   (ohne Angabe alle; Ende mit Code 1 bei einem Fehler)
import { spawn, execSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const BROWSER = process.env.PRUEF_BROWSER || join(process.env.LOCALAPPDATA || "", "ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-win64/chrome-headless-shell.exe");
if (!existsSync(BROWSER)) { console.error("Testbrowser fehlt: " + BROWSER); process.exit(1); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const kill = (p) => { try { execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: "ignore" }); } catch { /* schon weg */ } };
const nur = process.argv[2];

// ---------- ausgedachte Daten ----------
const PLB = "data/users/pruefer/planer";
const planA = { id: "pa", name: "Garten", color: "#3e8ee8", buckets: [{ id: "ba1", name: "To do" }, { id: "ba2", name: "Neue Spalte vom PC" }], labels: {}, createdAt: 1 };
const planB = { id: "pb", name: "Umzug", color: "#2bb7b3", buckets: [{ id: "bb1", name: "To do" }], labels: {}, createdAt: 2 };
const frame = { id: "f1", name: "Vormittag", color: "#7986cb", days: [0, 1, 2, 3, 4], start: 540, end: 720, filter: {} };
const metaNeu = { schema: 2, plans: [planA, planB], settings: { workStart: "07:30" }, frames: [frame] };
const karte = { title: "Beet umgraben", plan: "pa", bucket: "ba1", order: 1000, progress: 0, done: false, prio: 2, labels: [], checklist: [], links: [], comments: [], createdAt: 3 };
const docs = (meta, extra = {}) => ({ docs: { [PLB]: meta, [PLB + "/tasks/tk1"]: karte, ...extra } });

// ---------- Prüfserver und Browser ----------
const root = fileURLToPath(new URL("..", import.meta.url));
const sport = 8900 + Math.floor(Math.random() * 300);
const server = spawn(process.execPath, [join(root, "tests/serve.mjs"), String(sport)], { stdio: "ignore" });
const base = `http://127.0.0.1:${sport}`;

async function seite(vorher) {
  const port = 9300 + Math.floor(Math.random() * 500);
  const prof = mkdtempSync(join(tmpdir(), "planer-dv-"));
  const proc = spawn(BROWSER, ["--headless=new", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
  let target;
  for (let i = 0; i < 150 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* startet noch */ }
    if (!target) await wait(150);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let seq = 0;
  const pending = new Map(), fehler = [];
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result || {}); pending.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") fehler.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
  });
  const send = (method, params = {}) => new Promise((res) => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
  await send("Runtime.enable"); await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: vorher });
  await send("Page.navigate", { url: `${base}/pruef.html` });
  for (let i = 0; i < 100 && !(await js("!!window.__db && document.readyState === 'complete'")); i++) await wait(100);
  await wait(1000);
  const ende = () => { try { ws.close(); } catch { /* egal */ } kill(proc); try { rmSync(prof, { recursive: true, force: true }); } catch { /* gesperrt */ } };
  return { send, js, fehler, ende };
}
const vorbereiten = (o) => `if (!sessionStorage.getItem("dv")) { sessionStorage.setItem("dv", "1"); localStorage.clear();
  ${o.db ? `localStorage.setItem("mockdb", ${JSON.stringify(JSON.stringify(o.db))});` : ""}
  ${o.pref ? `localStorage.setItem("planer.v1", ${JSON.stringify(JSON.stringify(o.pref))});` : ""} }
  window.__mockDbHalte = ${JSON.stringify(o.halte || [])}; window.__mockDbCache = ${JSON.stringify(o.cache || {})};`;

const ergebnis = [];
const ok = (name, cond, info = "") => ergebnis.push(`${cond ? "OK  " : "FEHL"} ${name}${info ? " | " + info : ""}`);
const metaIm = (s) => s.js(`JSON.stringify(window.__db.docs[${JSON.stringify(PLB)}])`).then((x) => JSON.parse(x || "null"));
const heil = (m) => !!m && m.plans?.length >= 2 && m.plans.find((p) => p.id === "pa")?.buckets?.length === 2 && m.settings?.workStart === "07:30" && m.frames?.length === 1;

async function k1() {
  const s = await seite(vorbereiten({ db: docs(metaNeu), halte: [PLB] }));
  try {
    // Speicher hat noch nicht geantwortet: Einfall über Strg+Umschalt+E
    await s.send("Input.dispatchKeyEvent", { type: "keyDown", key: "E", code: "KeyE", modifiers: 2 | 8, windowsVirtualKeyCode: 69 });
    await wait(200);
    ok("K1 Eingang öffnet beim Laden", await s.js("!!document.getElementById('eg-text')"));
    await s.js("document.getElementById('eg-text').focus()");
    await s.send("Input.insertText", { text: "Idee beim Hochfahren" });
    await s.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await wait(1000);
    const vorher = await metaIm(s);
    ok("K1 Meta vor dem Laden unverändert", heil(vorher) && vorher.plans.length === 2, JSON.stringify(vorher)?.slice(0, 200));
    ok("K1 Hinweis „Der Planer lädt noch“", /lädt noch/.test(await s.js("document.getElementById('t-text').textContent")), await s.js("document.getElementById('t-text').textContent"));
    // Stand kommt an: Einfall wird nachgeholt
    await s.js("window.__mockDbFrei()");
    await wait(1500);
    const nach = await metaIm(s);
    const eg = nach?.plans?.find((p) => p.name === "Eingang");
    const karten = JSON.parse(await s.js(`JSON.stringify(Object.entries(window.__db.docs).filter(([k]) => k.startsWith(${JSON.stringify(PLB + "/tasks/")})).map(([, v]) => v))`));
    const neu = karten.find((c) => c.title === "Idee beim Hochfahren");
    ok("K1 Nach dem Laden: alte Pläne, Einstellungen, Frames da", heil(nach), JSON.stringify(nach)?.slice(0, 200));
    ok("K1 Nach dem Laden: Einfall als Karte im Plan „Eingang“", !!eg && neu?.plan === eg.id, JSON.stringify({ eg: eg?.id, neu: neu?.plan }));
    ok("K1 Warteschlange leer", !(await s.js("localStorage.getItem('planer.eingangWarte')")));
    ok("K1 keine Skriptfehler", !s.fehler.length, s.fehler.join(" / ").slice(0, 200));
  } finally { s.ende(); }
}

try {
  await wait(400);
  if (!nur || nur === "k1") await k1();
} catch (e) {
  ergebnis.push("FEHL Ablauf | " + (e?.stack || e));
} finally {
  kill(server);
}
console.log(ergebnis.join("\n"));
const fehl = ergebnis.filter((x) => x.startsWith("FEHL")).length;
console.log(`${ergebnis.length - fehl} von ${ergebnis.length} OK`);
process.exit(fehl ? 1 : 0);
