// Erzeugt die Bilder der README (docs/*.png) mit ausgedachten Beispieldaten (tests/showcase-daten.js).
// Startet den Prüfserver selbst (Port 8795) und den Testbrowser ohne Fenster (nie Edge oder den
// Browser des Nutzers; anderer Browser über PRUEF_BROWSER), nimmt die Ansichten mit 1440 × 900 und
// Gerätefaktor 2 auf (Rohbilder in scratch/showcase-roh) und setzt sie mit tests/showcase-rahmen.html
// in gestaltete Bilder. Server und Browser werden am Ende immer beendet.
// Aufruf: node tests/showcase.mjs [nur-roh|nur-rahmen]
import { spawn, execSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const PORT = 8795, base = `http://127.0.0.1:${PORT}`;
const raw = join(root, "scratch/showcase-roh"), docs = join(root, "docs");
const mode = process.argv[2] || "alles";
const BROWSER = process.env.PRUEF_BROWSER || join(process.env.LOCALAPPDATA || "", "ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-win64/chrome-headless-shell.exe");
if (!existsSync(BROWSER)) { console.error("Testbrowser fehlt: " + BROWSER); process.exit(1); }
mkdirSync(raw, { recursive: true }); mkdirSync(docs, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const kill = (p) => { try { execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: "ignore" }); } catch { /* schon weg */ } };
const server = spawn(process.execPath, [join(root, "tests/serve.mjs"), String(PORT)], { stdio: "ignore" });
const dbg = 9300 + Math.floor(Math.random() * 500);
const prof = join(raw, "profil-" + Date.now());
const browser = spawn(BROWSER, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${dbg}`, `--user-data-dir=${prof}`, "--window-size=1440,900", "about:blank"], { stdio: "ignore" });

let ws, seq = 0;
const pending = new Map(), errors = [];
const send = (method, params = {}) => new Promise((res) => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
const size = (width, height, deviceScaleFactor) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: false });
const save = async (file) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(file, Buffer.from(r.data, "base64")); };
const load = async (url, ms = 1500) => { await send("Page.navigate", { url }); await wait(ms); };
const key = (k, code, vk, modifiers = 0) => send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers });

async function rohbilder() {
  await size(1440, 900, 2);
  await load(`${base}/showcase.html`, 2500);
  const shot = async (name) => { await js("document.activeElement?.blur()"); await wait(400); await save(join(raw, name + ".png")); console.log("roh", name); };
  // Kalender-Woche, ab 7 Uhr
  await js("document.querySelector('.wk-scroll').scrollTop = 7 * 100 - 8"); await wait(300);
  await shot("kalender");
  // Befehlszeile über dem Kalender
  await key("k", "KeyK", 75, 2); await wait(400);
  await send("Input.insertText", { text: "kap" }); await wait(500);
  await save(join(raw, "befehlszeile.png")); console.log("roh befehlszeile");
  await key("Escape", "Escape", 27); await wait(300);
  await js("document.querySelector('.pb-eingabe') && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"); await wait(200);
  // Planer
  await js("document.getElementById('a-planer').click()"); await wait(700);
  // Übersicht und Board mit eingeklappter Navigation (sonst werden Plannamen und die Spalte „Erledigt“ abgeschnitten)
  await js("document.getElementById('b-fold').click()"); await wait(300);
  await js("document.getElementById('ps-hub').click()"); await wait(700);
  await shot("uebersicht");
  await js("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Masterarbeit')).click()"); await wait(700);
  await js("document.getElementById('pl-menu').click()"); await wait(400);
  await shot("board");
  await js("document.getElementById('pl-menu').click()"); await wait(300);
  await js("document.getElementById('b-fold').click()"); await wait(300);
  await js("document.getElementById('ps-tag').click()"); await wait(900);
  await shot("meintag");
  await js("document.getElementById('ps-meine').click()"); await wait(700);
  await shot("aufgaben");
  // Mail
  await js("document.getElementById('a-mail').click()"); await wait(2500);
  await shot("mail");
}

// Gestaltete Bilder: [Datei, sichtbare Höhe der Ansicht in CSS-Pixeln (oben zugeschnitten, ohne leere Flächen)].
// Einzelbilder 1560 CSS-Pixel breit (Fenster 1440 plus Rand), Faktor 1.5; Titelbild 1600 × 900, also 2400 × 1350.
const RAHMEN = [["kalender", 900], ["board", 640], ["meintag", 900], ["uebersicht", 560], ["aufgaben", 900], ["mail", 560], ["befehlszeile", 900]];
async function rahmen() {
  for (const [name, crop] of [["hero", 0], ...RAHMEN]) {
    const [w, h] = name === "hero" ? [1600, 900] : [1560, 60 + 34 + crop + 2 + 60];
    await size(w, h, 1.5);
    await load(`${base}/tests/showcase-rahmen.html?v=${name}&crop=${crop}`, 300);
    await js("Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r; }))])");
    await wait(400);
    const file = join(docs, name + ".png");
    await save(file);
    console.log("bild", name, Math.round(statSync(file).size / 1024) + " KB");
  }
}

try {
  let target;
  for (let i = 0; i < 150 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${dbg}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* startet noch */ }
    if (!target) await wait(150);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result || {}); pending.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error") errors.push(d.params.entry.text + " " + (d.params.entry.url || ""));
  });
  await send("Runtime.enable"); await send("Log.enable"); await send("Page.enable");
  await send("Emulation.setTimezoneOverride", { timezoneId: "Europe/Berlin" });
  await send("Emulation.setLocaleOverride", { locale: "de-DE" });
  if (mode !== "nur-rahmen") await rohbilder();
  if (mode !== "nur-roh") await rahmen();
  if (errors.length) console.log("Fehler im Browser:\n" + errors.join("\n"));
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { /* egal */ }
  kill(browser); kill(server);
  await wait(300);
  try { rmSync(prof, { recursive: true, force: true }); } catch { /* egal */ }
}
