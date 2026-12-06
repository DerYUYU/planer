// Erzeugt das Demo-GIF der README (docs/demo.gif) mit den ausgedachten Beispieldaten (tests/showcase-daten.js).
// Startet den Prüfserver selbst (Port 8796) und den Testbrowser ohne Fenster (nie Edge oder den Browser des
// Nutzers; anderer Browser über PRUEF_BROWSER), spielt einen Ablauf durch (Befehlszeile legt einen Termin an,
// Mein Tag, Karte im Board ziehen, Mail, Übersicht) und nimmt ihn per CDP-Screencast auf (Rohbilder in
// scratch/demo-roh). Danach setzt ffmpeg die Bilder in den Rahmen von tests/showcase-rahmen.html und baut in zwei
// Durchläufen (palettegen, paletteuse) das GIF. Mauszeiger und Tastenanzeige sind nur auf der Showcase-Seite
// eingeblendet. Server und Browser werden am Ende immer beendet.
// Aufruf: node tests/demo-gif.mjs [nur-roh|nur-gif]
import { spawn, execSync, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const PORT = 8796, base = `http://127.0.0.1:${PORT}`;
const raw = join(root, "scratch/demo-roh"), docs = join(root, "docs");
const mode = process.argv[2] || "alles";
const BROWSER = process.env.PRUEF_BROWSER || join(process.env.LOCALAPPDATA || "", "ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-win64/chrome-headless-shell.exe");
if (!existsSync(BROWSER)) { console.error("Testbrowser fehlt: " + BROWSER); process.exit(1); }

// Ansicht 1280 × 780 CSS-Pixel; im GIF als Fenster mit Rand, 960 Pixel breit, 12 Bilder pro Sekunde
const VW = 1280, VH = 780, PAD = 26, GIF_W = 960, FPS = 12;
const TEMPO = 1.25; // Wiedergabe etwas schneller als aufgenommen (die CDP-Aufrufe bremsen den Ablauf)
const TITEL = { kalender: "Calendar · Week", befehl: "Command bar (Ctrl+K)", meintag: "Planner · My Day", board: "Planner · Board",
  mail: "Mail · Inbox", uebersicht: "Planner · Overview" };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const kill = (p) => { try { execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: "ignore" }); } catch { /* schon weg */ } };

let ws, seq = 0, t0 = 0;
const pending = new Map(), errors = [], frames = [], marks = [];
const send = (method, params = {}) => new Promise((res) => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
const mark = (view) => marks.push({ t: Date.now() / 1000, view });

// ---------- Eingaben ----------
const key = (k, code, vk, modifiers = 0, text) => send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers, ...(text ? { text } : {}) });
const keyUp = (k, code, vk) => send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
// Tastenanzeige unten rechts („Ctrl K“, „Enter“, englisch wie die README), gezeichnet auf der Showcase-Seite
const kbd = (txt) => js(`window.__demo.kbd(${JSON.stringify(txt)})`);
async function strgK() {
  await kbd("Ctrl K"); await wait(250);
  await key("k", "KeyK", 75, 2); await keyUp("k", "KeyK", 75);
  await wait(450);
}
async function tippe(text, ms = 55) {
  for (const ch of text) { await send("Input.insertText", { text: ch }); await wait(ch === " " ? ms + 30 : ms); }
}
async function enter() {
  await kbd("Enter"); await wait(250);
  await key("Enter", "Enter", 13, 0, "\r"); await keyUp("Enter", "Enter", 13);
}
// gezeichneter Mauszeiger, folgt den echten Mausereignissen
const mouse = (type, x, y, buttons = 0) => send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1 });
let cur = { x: VW - 160, y: VH - 120 };
async function zeigerZu(x, y, ms = 600, buttons = 0) {
  const steps = Math.max(2, Math.round(ms / 45)), a = { ...cur };
  for (let i = 1; i <= steps; i++) {
    const p = i / steps, e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    cur = { x: a.x + (x - a.x) * e, y: a.y + (y - a.y) * e };
    await js(`window.__demo.zeiger(${cur.x}, ${cur.y}, ${buttons ? 1 : 0})`);
    await mouse("mouseMoved", cur.x, cur.y, buttons);
    await wait(ms / steps - 12);
  }
}
async function klick(x, y) {
  await zeigerZu(x, y, 550); await wait(120);
  await js(`window.__demo.zeiger(${x}, ${y}, 1)`); await mouse("mousePressed", x, y, 1); await wait(110);
  await mouse("mouseReleased", x, y, 0); await js(`window.__demo.zeiger(${x}, ${y}, 0)`);
}
const mitte = (expr) => js(`(() => { const n = ${expr}; if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, w: r.width, h: r.height }; })()`);

// Zeiger und Tastenanzeige, nur auf der Showcase-Seite (App-Code bleibt unverändert)
const OVERLAY = `(() => {
  const st = document.createElement("style");
  st.textContent = \`#demo-zeiger{position:fixed;left:0;top:0;width:30px;height:30px;z-index:2147483647;pointer-events:none;opacity:0;transition:opacity .25s;filter:drop-shadow(0 3px 6px rgba(0,0,0,.55))}
  #demo-zeiger.an{opacity:1}#demo-zeiger svg{transition:transform .1s;transform-origin:4px 3px}#demo-zeiger.druck svg{transform:scale(.86)}
  #demo-zeiger .ring{position:absolute;left:-14px;top:-14px;width:32px;height:32px;border-radius:50%;background:rgba(167,139,250,.45);opacity:0;transform:scale(.4);transition:opacity .15s,transform .15s}
  #demo-zeiger.druck .ring{opacity:1;transform:scale(1)}
  #demo-kbd{position:fixed;right:22px;bottom:22px;z-index:2147483647;pointer-events:none;display:flex;gap:6px;opacity:0;transform:translateY(6px);transition:opacity .2s,transform .2s}
  #demo-kbd.an{opacity:1;transform:none}
  #demo-kbd b{font:600 17px/1 Inter,system-ui,sans-serif;color:#fff;background:rgba(124,77,255,.92);border:1px solid rgba(255,255,255,.35);border-bottom-width:3px;border-radius:9px;padding:9px 13px;box-shadow:0 8px 24px rgba(0,0,0,.45)}\`;
  document.head.append(st);
  const z = document.createElement("div"); z.id = "demo-zeiger";
  z.innerHTML = '<span class="ring"></span><svg width="30" height="30" viewBox="0 0 30 30"><path d="M4 3 L4 24 L9.5 18.8 L13.4 27 L17.2 25.3 L13.4 17.3 L21 17.3 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const k = document.createElement("div"); k.id = "demo-kbd";
  document.body.append(z, k);
  let tk = 0;
  window.__demo = {
    zeiger(x, y, druck) { z.classList.add("an"); z.classList.toggle("druck", !!druck); z.style.transform = "translate(" + (x - 4) + "px," + (y - 3) + "px)"; },
    weg() { z.classList.remove("an", "druck"); },
    kbd(t) { k.innerHTML = t.split(" ").map((s) => "<b>" + s + "</b>").join(""); k.classList.add("an"); clearTimeout(tk); tk = setTimeout(() => k.classList.remove("an"), 900); },
  };
})()`;

// ---------- Ablauf ----------
async function ablauf() {
  await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `${base}/showcase.html` }); await wait(2500);
  await js(OVERLAY);
  // Navigation eingeklappt (sonst ist das Board zu schmal), Kalender ab 8 Uhr
  await js("document.getElementById('b-fold').click()"); await wait(300);
  await js("document.querySelector('.wk-scroll').scrollTop = 8 * 100 - 8"); await wait(300);
  await js("document.activeElement?.blur()"); await wait(300);
  if (!(await js("!!document.querySelector('.wk-scroll')"))) throw new Error("Kalender nicht geladen");

  // Aufnahme starten
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.method !== "Page.screencastFrame") return;
    const file = join(raw, `f${String(frames.length).padStart(4, "0")}.png`);
    writeFileSync(file, Buffer.from(d.params.data, "base64"));
    frames.push({ t: d.params.metadata.timestamp, file });
    send("Page.screencastFrameAck", { sessionId: d.params.sessionId });
  });
  await send("Page.startScreencast", { format: "png", maxWidth: VW, maxHeight: VH, everyNthFrame: 1 });
  await wait(200);
  t0 = Date.now() / 1000; mark("kalender");
  await wait(1500);

  // 1. Termin über die Befehlszeile
  mark("befehl");
  await strgK();
  await tippe("Fr 9:30 Telefonat 30m");
  await wait(700);
  await enter();
  await wait(300); mark("kalender");
  await wait(1800);
  const neu = await js("[...document.querySelectorAll('.ev')].some((n) => n.textContent.includes('Telefonat'))");
  if (!neu) errors.push("Neuer Termin „Telefonat“ ist nicht im Kalender zu sehen");

  // 2. Mein Tag
  await strgK(); mark("befehl");
  await tippe("mein tag"); await wait(350);
  await enter(); await wait(250); mark("meintag");
  await wait(2300);

  // 3. Board „Masterarbeit“, Karte in die nächste Spalte ziehen
  await strgK(); mark("befehl");
  await tippe("master"); await wait(350);
  await enter(); await wait(250); mark("board");
  await js("document.getElementById('pl-side')?.offsetParent && document.getElementById('pl-menu').click()");
  await wait(700);
  const karte = await mitte("[...document.querySelectorAll('.kcard')].find((n) => n.textContent.includes('Interviews transkribieren'))");
  const ziel = await mitte("[...document.querySelectorAll('.bcol')].find((n) => n.textContent.includes('Schreiben'))");
  if (!karte || !ziel) throw new Error("Karte oder Spalte nicht gefunden");
  const sx = karte.l + 60, sy = karte.t + 16;
  await zeigerZu(sx, sy, 550); await wait(150);
  await js(`window.__demo.zeiger(${sx}, ${sy}, 1)`); await mouse("mousePressed", sx, sy, 1); await wait(150);
  await zeigerZu(ziel.l + 70, ziel.t + 130, 850, 1); await wait(150);
  await mouse("mouseReleased", cur.x, cur.y, 0); await js(`window.__demo.zeiger(${cur.x}, ${cur.y}, 0)`);
  await wait(400);
  await zeigerZu(cur.x + 120, cur.y + 160, 400);
  await js("window.__demo.weg()"); await mouse("mouseMoved", VW - 4, VH - 4); await wait(700);
  const gezogen = await js("[...document.querySelectorAll('.bcol')].find((n) => n.textContent.includes('Schreiben'))?.textContent.includes('Interviews transkribieren')");
  if (!gezogen) errors.push("Karte ist nicht in „Schreiben“ gelandet");

  // 4. Mail kurz zeigen
  await strgK(); mark("befehl");
  await tippe("mail"); await wait(300);
  await enter(); await wait(250); mark("mail");
  await wait(1800);

  // 5. Übersicht, ruhiges Ende
  const planer = await mitte("document.getElementById('a-planer')");
  await klick(planer.x, planer.y); await wait(250); mark("uebersicht");
  await wait(450);
  const sichtbar = "(() => { const n = document.getElementById('ps-hub'); if (!n) return false; const r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })()";
  if (!(await js(sichtbar))) {
    const m = await mitte("document.getElementById('pl-menu')"); await klick(m.x, m.y); await wait(600);
  }
  if (!(await js(sichtbar))) throw new Error("Übersicht in der Leiste nicht erreichbar");
  const hub = await mitte("document.getElementById('ps-hub')");
  await klick(hub.x, hub.y); await wait(500);
  // Leiste wieder zu, damit die Kacheln breiter werden
  const zu = await mitte("document.getElementById('pl-menu')"); await klick(zu.x, zu.y); await wait(250);
  await zeigerZu(cur.x + 260, cur.y + 300, 500);
  await js("window.__demo.weg()"); await mouse("mouseMoved", VW - 4, VH - 4);
  await wait(3300);
  if (!(await js("!!document.querySelector('.hub-go')"))) errors.push("Übersicht nicht geöffnet");
  await send("Page.stopScreencast");
  await wait(300);
  const t1 = Date.now() / 1000;
  writeFileSync(join(raw, "aufnahme.json"), JSON.stringify({ t0, t1, frames, marks }, null, 1));
  console.log(`Aufnahme: ${frames.length} Bilder, ${(t1 - t0).toFixed(1)} s`);
}

// ---------- Hintergründe je Ansicht (Fenster mit Titel) ----------
async function hintergruende() {
  const W = VW + 2 * PAD + 2, H = PAD + 34 + VH + PAD;
  const dsf = GIF_W / W;
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: dsf, mobile: false });
  let lage;
  for (const [view, t] of Object.entries(TITEL)) {
    await send("Page.navigate", { url: `${base}/tests/showcase-rahmen.html?v=demo&w=${VW}&h=${VH}&pad=${PAD}&t=${encodeURIComponent(t)}` });
    await wait(300);
    await js("document.fonts.ready");
    await wait(300);
    lage = await js("(() => { const r = document.querySelector('.shot').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()");
    const r = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(raw, `bg-${view}.png`), Buffer.from(r.data, "base64"));
  }
  return { x: Math.round(lage.x * dsf), y: Math.round(lage.y * dsf), w: Math.round(lage.w * dsf), h: Math.round(lage.h * dsf) };
}

// ---------- GIF mit ffmpeg ----------
function gif(lage) {
  const { t0, t1, frames, marks } = JSON.parse(readFileSync(join(raw, "aufnahme.json"), "utf8"));
  // Bildfolge mit Dauern (concat), ab t0; das erste Bild deckt den Anfang ab
  const fs = frames.filter((f, i) => i === 0 || f.t > frames[i - 1].t);
  let list = "ffconcat version 1.0\n";
  fs.forEach((f, i) => {
    const von = i === 0 ? t0 : Math.max(t0, f.t), bis = i + 1 < fs.length ? Math.max(t0, fs[i + 1].t) : t1;
    if (bis - von <= 0 && i + 1 < fs.length) return;
    list += `file '${f.file.replace(/\\/g, "/")}'\nduration ${Math.max(0.001, (bis - von) / TEMPO).toFixed(4)}\n`;
  });
  list += `file '${fs.at(-1).file.replace(/\\/g, "/")}'\n`;
  writeFileSync(join(raw, "bilder.txt"), list);
  // Titel je Abschnitt: Hintergrund wechselt mit den Marken
  const views = Object.keys(TITEL);
  const seg = marks.map((m, i) => ({ view: m.view, a: (m.t - t0) / TEMPO, b: ((marks[i + 1]?.t ?? t1) - t0) / TEMPO }));
  const inputs = ["-safe", "0", "-f", "concat", "-i", join(raw, "bilder.txt")];
  views.forEach((v) => inputs.push("-loop", "1", "-framerate", String(FPS), "-i", join(raw, `bg-${v}.png`)));
  const dauer = ((t1 - t0) / TEMPO).toFixed(2);
  let g = `[0:v]fps=${FPS},scale=${lage.w}:${lage.h}:flags=lanczos,setpts=PTS-STARTPTS[app];[1:v]trim=duration=${dauer},setpts=PTS-STARTPTS[b0];`;
  let last = "b0";
  views.forEach((v, i) => {
    if (i === 0) return;
    const en = seg.filter((s) => s.view === v).map((s) => `between(t,${s.a.toFixed(3)},${s.b.toFixed(3)})`).join("+");
    if (!en) return;
    g += `[${last}][${i + 1}:v]overlay=0:0:enable='${en}'[b${i}];`;
    last = "b" + i;
  });
  g += `[${last}][app]overlay=${lage.x}:${lage.y}:shortest=1,trim=duration=${dauer}`;
  const pal = join(raw, "palette.png"), out = join(docs, "demo.gif");
  const ff = (args) => execFileSync("ffmpeg", ["-y", "-v", "error", ...args], { stdio: "inherit" });
  ff([...inputs, "-filter_complex", g + ",palettegen=max_colors=192:stats_mode=diff", "-frames:v", "1", "-update", "1", pal]);
  ff([...inputs, "-i", pal, "-filter_complex", g + `[v];[v][${views.length + 1}:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, "-loop", "0", out]);
  console.log(`GIF: ${out}, ${dauer} s, ${(statSync(out).size / 1048576).toFixed(2)} MB`);
}

// ---------- Start ----------
let server, browser, prof;
try {
  if (mode !== "nur-gif") rmSync(raw, { recursive: true, force: true });
  mkdirSync(raw, { recursive: true }); mkdirSync(docs, { recursive: true });
  server = spawn(process.execPath, [join(root, "tests/serve.mjs"), String(PORT)], { stdio: "ignore" });
  const dbg = 9300 + Math.floor(Math.random() * 500);
  prof = join(root, "scratch/demo-profil-" + Date.now());
  browser = spawn(BROWSER, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${dbg}`, `--user-data-dir=${prof}`, `--window-size=${VW},${VH}`, "about:blank"], { stdio: "ignore" });
  let target;
  for (let i = 0; i < 150 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${dbg}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* startet noch */ }
    if (!target) await wait(150);
  }
  if (!target) throw new Error("Testbrowser antwortet nicht");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result || {}); pending.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error" && !/fonts\.g/.test(d.params.entry.url || "")) errors.push(d.params.entry.text + " " + (d.params.entry.url || ""));
  });
  await send("Runtime.enable"); await send("Log.enable"); await send("Page.enable");
  await send("Emulation.setTimezoneOverride", { timezoneId: "Europe/Berlin" });
  await send("Emulation.setLocaleOverride", { locale: "de-DE" });
  if (mode !== "nur-gif") await ablauf();
  if (mode !== "nur-roh") gif(await hintergruende());
  if (errors.length) { console.log("Fehler im Browser:\n" + errors.join("\n")); process.exitCode = 1; }
} catch (e) {
  console.error(e); process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { /* egal */ }
  if (browser) kill(browser);
  if (server) kill(server);
  await wait(300);
  try { if (prof) rmSync(prof, { recursive: true, force: true }); } catch { /* egal */ }
}
