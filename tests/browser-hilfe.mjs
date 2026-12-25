// Gemeinsame Helfer der Browser-Tests: Prüfserver und Playwright-Testbrowser ohne Fenster starten
// (nie Edge oder den Browser des Nutzers), Seite über das DevTools-Protokoll bedienen, Ergebnis sammeln.
// Anderer Browser über PRUEF_BROWSER. Alle Daten der Tests sind ausgedacht.
import { spawn, execSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

export const BROWSER = process.env.PRUEF_BROWSER || join(process.env.LOCALAPPDATA || "", "ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-win64/chrome-headless-shell.exe");
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const PLB = "data/users/pruefer/planer";
/** Freien DevTools-Port lesen, den der Browser mit --remote-debugging-port=0 selbst gewählt hat (wirft, solange er startet). */
export const devPort = (prof) => readFileSync(join(prof, "DevToolsActivePort"), "utf8").split("\n")[0];
const kill = (p) => { try { execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: "ignore" }); } catch { /* schon weg */ } };
const root = fileURLToPath(new URL("..", import.meta.url)); // anderen Stand prüfen: PRUEF_WURZEL (liest serve.mjs)

/** Prüfserver auf freiem Port starten: {base, ende}. */
export async function pruefserver() {
  if (!existsSync(BROWSER)) { console.error("Testbrowser fehlt: " + BROWSER); process.exit(1); }
  const proc = spawn(process.execPath, [join(root, "tests/serve.mjs"), "0"], { stdio: ["ignore", "pipe", "ignore"] }); // 0: freier Port
  const base = await new Promise((r, nein) => {
    const t = setTimeout(() => nein(new Error("Prüfserver antwortet nicht")), 15000);
    proc.stdout.once("data", (d) => { clearTimeout(t); r(String(d).match(/http:\/\/[\d.:]+/)[0]); });
    proc.once("exit", (code) => { clearTimeout(t); nein(new Error("Prüfserver beendet, Code " + code)); });
  }).catch((e) => { kill(proc); throw e; });
  return { base, ende: () => kill(proc) };
}

/** Läuft in der Seite vor allem anderen und merkt sich, was noch aussteht: Zeitgeber, Abrufe, Änderungen am Dokument. */
export const RUHE = `(() => {
  const st = setTimeout, ct = clearTimeout, jetzt = () => performance.now(), offen = new Map(), R = window.__ruhe = { letzte: jetzt(), netz: 0 };
  window.setTimeout = (f, ms = 0, ...a) => { const id = st(() => { offen.delete(id); R.letzte = jetzt(); typeof f === "function" ? f(...a) : (0, eval)(f); }, ms); offen.set(id, jetzt() + (+ms || 0)); return id; };
  window.clearTimeout = (id) => { offen.delete(id); ct(id); };
  const holen = window.fetch; window.fetch = (...a) => { R.netz++; return holen(...a).finally(() => { R.netz--; R.letzte = jetzt(); }); };
  new MutationObserver(() => { R.letzte = jetzt(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  R.still = (rest) => document.readyState === "complete" && !R.netz && jetzt() - R.letzte > 120 && ![...offen.values()].some((t) => t < jetzt() + rest)
    && !document.getAnimations().some((x) => x.playState === "running" && x.effect?.getComputedTiming().endTime !== Infinity);
})()`;
/** Warten, bis die Seite ruhig ist (nichts steht in der Wartezeit noch aus), höchstens ms. js: Ausdruck in der Seite auswerten. */
export async function ruhig(js, ms) {
  const ende = Date.now() + ms;
  await wait(Math.min(ms, 60));
  while (Date.now() < ende) {
    if (await js(`window.__ruhe ? window.__ruhe.still(${ende - Date.now()}) : false`)) return;
    await wait(Math.min(40, Math.max(0, ende - Date.now())));
  }
}

/** Skript vor dem Laden: Speicher (db), Einstellungen (pref) und Verhalten der Attrappe vorbereiten. */
export const vorbereiten = (o = {}) => `if (!sessionStorage.getItem("dv")) { sessionStorage.setItem("dv", "1"); localStorage.clear();
  ${o.db ? `localStorage.setItem("mockdb", ${JSON.stringify(JSON.stringify(o.db))});` : ""}
  ${o.pref ? `localStorage.setItem("planer.v1", ${JSON.stringify(JSON.stringify(o.pref))});` : ""} }
  window.__mockDbHalte = ${JSON.stringify(o.halte || [])}; window.__mockDbCache = ${JSON.stringify(o.cache || {})};
  ${o.skript || ""}`;

/** Karte mit allen Pflichtfeldern, Abweichungen in x. */
export const karte = (x) => ({ title: "Karte", note: "", plan: "pa", bucket: "ba1", order: 1000, progress: 0, done: false, prio: 2, labels: [], checklist: [], links: [], comments: [], createdAt: 3, ...x });
/** Inhalt des Speichers aus Meta und Karten {id: Karte}. */
export const speicher = (meta, karten = {}) => ({ docs: { [PLB]: meta, ...Object.fromEntries(Object.entries(karten).map(([id, c]) => [`${PLB}/tasks/${id}`, c])) } });

/** Seite öffnen. o: {breite, hoehe, pfad, warte}. Ergebnis: Bedienung über DevTools. */
export async function seite(base, vorher, o = {}) {
  const prof = mkdtempSync(join(process.env.PANE_SCRATCH_DIR || tmpdir(), "planer-dv-"));
  const proc = spawn(BROWSER, ["--headless=new", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${prof}`, `--window-size=${o.breite || 1440},${o.hoehe || 900}`, "about:blank"], { stdio: "ignore" });
  const weg = () => { kill(proc); try { rmSync(prof, { recursive: true, force: true }); } catch { /* gesperrt */ } };
  try { return await oeffne(base, vorher, o, prof, weg); } catch (e) { weg(); throw e; } // nie einen Browser liegen lassen
}
async function oeffne(base, vorher, o, prof, weg) {
  let target;
  for (let i = 0; i < 150 && !target; i++) {
    try { const port = devPort(prof); target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* startet noch */ }
    if (!target) await wait(150);
  }
  if (!target) throw new Error("Testbrowser startet nicht");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, nein) => { ws.addEventListener("open", r); ws.addEventListener("error", () => nein(new Error("Keine Verbindung zum Testbrowser"))); });
  let seq = 0;
  const pending = new Map(), fehler = [], netz = [];
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    // meldet der Testbrowser einen Fehler (etwa „Execution context was destroyed“), wirft js() statt still nichts zu liefern
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d.error ? { exceptionDetails: { text: "Testbrowser: " + d.error.message } } : d.result || {}); pending.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") fehler.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
    if (d.method === "Network.requestWillBeSent") netz.push(d.params.request.url);
  });
  let zu = false;
  ws.addEventListener("close", () => { zu = true; for (const f of pending.values()) f({ exceptionDetails: { text: "Testbrowser ist weg" } }); pending.clear(); });
  const send = (method, params = {}) => zu ? Promise.reject(new Error("Testbrowser ist weg")) : new Promise((res) => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("Seite: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) + "\n  bei " + expr.slice(0, 200));
    return r.result?.value;
  };
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable");
  if (o.breite) await send("Emulation.setDeviceMetricsOverride", { width: o.breite, height: o.hoehe || 900, deviceScaleFactor: 1, mobile: false });
  if (vorher) await send("Page.addScriptToEvaluateOnNewDocument", { source: vorher });
  await send("Page.navigate", { url: `${base}/${o.pfad || "pruef.html"}` });
  let da = false;
  for (let i = 0; i < 100 && !da; i++) { da = await js("!!window.__db && document.readyState === 'complete'").catch(() => false); if (!da) await wait(100); }
  if (!da) throw new Error(`Seite lädt nicht: ${o.pfad || "pruef.html"}`);
  await wait(o.warte ?? 1000);
  const CODES = { Escape: 27, Enter: 13, Delete: 46, Backspace: 8, Tab: 9 };
  const ruecken = {
    send, js, fehler, netz,
    /** Taste drücken; mod: Bitmaske (1 Alt, 2 Strg, 8 Umschalt). */
    taste: async (key, mod = 0) => {
      const c = CODES[key], buchst = key.length === 1;
      const p = { key, code: buchst ? (/[a-z]/i.test(key) ? "Key" + key.toUpperCase() : undefined) : key, modifiers: mod, windowsVirtualKeyCode: c ?? key.toUpperCase().charCodeAt(0) };
      await send("Input.dispatchKeyEvent", { type: "keyDown", ...p, ...(key === "Enter" ? { text: "\r" } : buchst && !(mod & 3) ? { text: key } : {}) });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...p });
      await wait(120);
    },
    tippe: async (sel, text) => { await js(`document.querySelector(${JSON.stringify(sel)}).focus()`); await send("Input.insertText", { text }); },
    /** Klick per Skript auf das erste Element (sel) oder den ersten Knopf mit dem Text. */
    klick: async (sel, text) => {
      const da = await js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((n) => ${text ? `n.textContent.trim().includes(${JSON.stringify(text)})` : "true"}); if (!e) return false; e.click(); return true; })()`);
      if (!da) throw new Error(`Nicht gefunden: ${sel}${text ? " mit „" + text + "“" : ""}`);
      await wait(250);
    },
    text: (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`),
    toast: () => js("document.getElementById('t-text').textContent"),
    /** Rechtsklick mitten auf das Element. */
    rechts: async (sel) => { await js(`(() => { const n = document.querySelector(${JSON.stringify(sel)}), r = n.getBoundingClientRect(); n.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10, button: 2 })); })()`); await wait(200); },
    meta: () => js(`JSON.stringify(window.__db.docs[${JSON.stringify(PLB)}])`).then((x) => JSON.parse(x || "null")),
    karten: () => js(`JSON.stringify(Object.entries(window.__db.docs).filter(([k]) => k.startsWith(${JSON.stringify(PLB + "/tasks/")})).map(([k, v]) => ({ ...v, id: k.split("/").pop() })))`).then(JSON.parse),
    schreibt: () => js("JSON.stringify(window.__writes.filter((w) => !w.tool.startsWith('list')))").then(JSON.parse),
    foto: async (pfad) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(pfad, Buffer.from(r.data, "base64")); },
    ende: () => { try { ws.close(); } catch { /* egal */ } weg(); },
  };
  return ruecken;
}

/** Ergebnisliste: ok(name, bedingung, info) und schluss() mit Zusammenfassung und Endcode. */
export function pruefliste() {
  const erg = [];
  return {
    ok: (name, cond, info = "") => { const z = `${cond ? "OK  " : "FEHL"} ${name}${!cond && info ? " | " + info : ""}`; erg.push(z); console.log(z); },
    schluss: () => {
      const f = erg.filter((x) => x.startsWith("FEHL")).length;
      console.log(`${erg.length - f} von ${erg.length} OK`);
      process.exitCode = f ? 1 : 0;
      return f;
    },
  };
}

/** Prüfungen laufen lassen, höchstens PRUEF_NEBENEINANDER (4) zugleich, jede mit eigenem Browser und Profil:
 * {name: async (base, ok) => …}; einzelne über die Argumente wählbar. */
export async function laufen(pruefungen) {
  const nur = process.argv.slice(2).filter((x) => !x.startsWith("--"));
  const fremd = nur.filter((x) => !(x in pruefungen));
  if (fremd.length) { console.error(`FEHL Unbekannte Prüfung: ${fremd.join(", ")}. Es gibt: ${Object.keys(pruefungen).join(", ")}`); process.exit(1); }
  const liste = pruefliste(), srv = await pruefserver();
  try {
    const offen = Object.entries(pruefungen).filter(([name]) => !nur.length || nur.includes(name));
    const einer = async () => {
      for (let x; (x = offen.shift());) {
        const [name, fn] = x, erg = [];
        try { await fn(srv.base, (...a) => erg.push(a)); } catch (e) { erg.push(["Ablauf", false, String(e?.stack || e)]); }
        for (const [n, c, i] of erg) liste.ok(`${name}: ${n}`, c, i);
      }
    };
    await Promise.all(Array.from({ length: Number(process.env.PRUEF_NEBENEINANDER) || 4 }, einer));
  } finally { srv.ende(); }
  liste.schluss();
  setTimeout(() => process.exit(), 200);
}
