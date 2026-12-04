// Prüft die Seite in Edge ohne Fenster über das DevTools-Protokoll:
// lädt /pruef.html (Attrappe), klickt, zieht, macht Fotos und sammelt Fehler.
// Aufruf: node tests/browser-check.mjs <ausgabeordner> [basis-url]
import { spawn, execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
const base = process.argv[3] || "http://127.0.0.1:8781";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const port = 9300 + Math.floor(Math.random() * 500);
mkdirSync(out, { recursive: true });
const prof = join(out, "profil-" + Date.now());
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
const stop = () => { try { execSync(`taskkill /PID ${edge.pid} /T /F`, { stdio: "ignore" }); } catch { /* schon weg */ } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let ws, seq = 0;
const pending = new Map();
const errors = [];
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const evalJs = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, name + ".png"), Buffer.from(r.data, "base64")); };
const mouse = (type, x, y, buttons = 1) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
async function drag(x1, y1, x2, y2, steps = 8) {
  await mouse("mousePressed", x1, y1);
  for (let i = 1; i <= steps; i++) { await mouse("mouseMoved", x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps); await wait(20); }
  await mouse("mouseReleased", x2, y2, 0);
  await wait(250);
}
const click = (x, y) => drag(x, y, x, y, 1);
const box = (sel) => evalJs(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})][0]; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const evBox = (title) => evalJs(`(() => { const e = [...document.querySelectorAll(".ev, .chip")].find((n) => n.textContent.includes(${JSON.stringify(title)})); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const writes = () => evalJs("JSON.stringify(window.__writes.filter((w) => !w.tool.startsWith('list')))");
const check = [];
const ok = (name, cond, info = "") => { check.push(`${cond ? "OK  " : "FEHL"} ${name}${info ? " | " + info : ""}`); };

try {
  let target;
  for (let i = 0; i < 40 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* startet noch */ }
    if (!target) await wait(150);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id).res(d.result || {}); pending.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push(d.params.args.map((a) => a.value ?? a.description).join(" "));
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error") errors.push(d.params.entry.text + " " + (d.params.entry.url || ""));
  });
  await send("Runtime.enable"); await send("Log.enable"); await send("Page.enable");
  const hell = process.argv.includes("--hell") ? "?hell" : "";
  await send("Page.navigate", { url: `${base}/pruef.html${hell}` });
  await wait(1500);
  await shot("1-woche");

  // Termin anklicken: Detailbereich öffnet sich
  const H = await evalJs("parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hour'))");
  ok("Stundenhöhe 64 px", H === 64 && Math.round((await box(".wk-body")).h) === 24 * 64, String(H));
  const half = await evalJs("getComputedStyle(document.querySelector('.cols'), '::before').backgroundImage");
  ok("Halbe Stunden als feine Linie", /repeating-linear-gradient/.test(half) && half.includes("32px"), half.slice(0, 120));
  const st = await evalJs("document.querySelector('.wk-scroll').scrollTop");
  ok("Beim Öffnen steht 7 Uhr oben", Math.abs(st - (7 * 64 - 8)) <= 1, String(st));
  const look = await evalJs("({ theme: document.documentElement.dataset.theme, accent: document.documentElement.dataset.accent, acc: getComputedStyle(document.documentElement).getPropertyValue('--acc').trim(), detail: getComputedStyle(document.getElementById('dlg')).display, main: Math.round(document.querySelector('.main').getBoundingClientRect().right), w: innerWidth, h: innerHeight, logo: document.querySelector('.rail .logo').naturalWidth })");
  ok("Dunkel und Violett als Standard", (hell ? look.theme === "light" : look.theme === "dark") && look.accent === "violett", JSON.stringify(look));
  ok("Keine rechte Spalte: Kalender bis zum Rand", look.detail === "none" && look.main === look.w, JSON.stringify(look));
  ok("Logo in der Navigation", look.logo > 0, String(look.logo));
  const b = await evBox("Zahnarzt");
  ok("Termin sichtbar", !!b);
  await click(b.x + 10, b.y + 10);
  const title = await evalJs("document.getElementById('f-title').value");
  ok("Klick öffnet Details", title === "Zahnarzt", title);
  const fl = await box("#dlg");
  const over = !(fl.x >= b.x + b.w || fl.x + fl.w <= b.x || fl.y >= b.y + b.h || fl.y + fl.h <= b.y);
  ok("Details als Fenster neben dem Termin", (await evalJs("document.getElementById('dlg').classList.contains('float')")) && !over && fl.y + fl.h <= look.h + 1, JSON.stringify(fl));
  await shot("2-details");
  await evalJs("document.getElementById('d-close').click()");

  // Termin um eine Stunde nach unten und einen Tag nach rechts ziehen
  const b2 = await evBox("Zahnarzt");
  const colW = (await box(".col")).w;
  await drag(b2.x + 20, b2.y + 10, b2.x + 20 + colW, b2.y + 10 + H);
  const w1 = await writes();
  ok("Ziehen schreibt update_event", w1.includes("update_event") && w1.includes("T15:00:00") && w1.includes("T16:00:00"), w1);
  await wait(300);
  await shot("3-verschoben");

  // Länge ändern: unteren Rand eine halbe Stunde nach unten
  await evalJs(`document.querySelector(".wk-scroll").scrollTop = 10 * ${H}`);
  const b3 = await evBox("Zahnarzt");
  await drag(b3.x + 20, b3.y + b3.h - 3, b3.x + 20, b3.y + b3.h - 3 + H / 2);
  const w2 = await writes();
  ok("Dehnen ändert nur das Ende", /T16:30:00/.test(w2), w2.slice(-160));

  // In freier Zeit ziehen: neuer Termin mit Zeitbereich
  const cols = await box(".cols");
  const sc = await evalJs("document.querySelector('.wk-scroll').scrollTop");
  const yOf = (h) => cols.y + h * H;
  void sc;
  await drag(cols.x + colW * 5 + 30, yOf(13) + 2, cols.x + colW * 5 + 30, yOf(14) + 22);
  const nv = await evalJs("[document.getElementById('f-sdate').value, document.getElementById('f-stime').value, document.getElementById('f-etime').value, document.getElementById('d-headtext').textContent].join(' ')");
  ok("Ziehen in freie Zeit öffnet neuen Termin", /13:00 14:30 Neuer Termin/.test(nv), nv);
  await evalJs("document.getElementById('f-title').value = 'Test aus der Prüfung'; document.getElementById('a-save').click()");
  await wait(400);
  const w3 = await writes();
  ok("Speichern schreibt create_event", w3.includes("create_event") && w3.includes("Test aus der Prüfung") && w3.includes("Europe/Berlin"), w3.slice(-200));
  await shot("4-angelegt");

  // Termin mit Gästen ziehen: Rückfrage im Detailbereich
  const g = await evBox("Kundentermin");
  await drag(g.x + 10, g.y + 30, g.x + 10, g.y + 30 + H);
  const q = await evalJs("document.getElementById('d-headtext').textContent");
  ok("Gäste-Rückfrage erscheint", q === "Gäste benachrichtigen?", q);
  await evalJs("document.getElementById('a-nomail').click()");
  await wait(300);
  const w4 = await writes();
  ok("Ohne Mail setzt notificationLevel NONE", w4.includes('"notificationLevel":"NONE"'), w4.slice(-200));

  // Löschen nur nach Rückfrage
  await evalJs(`document.querySelector(".wk-scroll").scrollTop = 6 * ${H}`);
  const z2 = await evBox("Laufen");
  await click(z2.x + 10, z2.y + 10);
  await evalJs("document.getElementById('a-del').click()");
  const before = await writes();
  ok("Löschen fragt erst nach", !before.includes("delete_event") && (await evalJs("document.getElementById('d-headtext').textContent")) === "Termin löschen?");
  await shot("5-loeschen-frage");
  await evalJs("document.getElementById('a-delok').click()");
  await wait(300);
  ok("Bestätigt: delete_event", (await writes()).includes("delete_event"));

  // Nur-lesen-Termin lässt sich nicht ziehen
  const n = (await writes()).length;
  const f = await evBox("Gedenktag");
  await drag(f.x + 10, f.y + 5, f.x + 10 + colW, f.y + 5);
  ok("Feiertag bleibt unverändert", (await writes()).length === n);
  await evalJs("document.getElementById('d-close')?.click()");

  // Tastenkürzel und Ansichten
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "m", text: "m" });
  await wait(400);
  ok("Taste M: Monat", (await evalJs("!!document.querySelector('.mo-grid')")) === true);
  await shot("6-monat");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "d", text: "d" });
  await wait(400);
  ok("Taste D: Tag", (await evalJs("document.querySelectorAll('.col').length")) === 1);
  await shot("7-tag");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "w", text: "w" });
  await wait(300);

  // ---------- Etappe 2: Aufgaben ----------
  const type = async (sel, text) => { await evalJs(`document.querySelector(${JSON.stringify(sel)}).focus()`); await send("Input.insertText", { text }); };
  const enter = () => send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  await type("#t-quick", "Bericht schreiben 45m !2 heute");
  await enter(); await wait(300);
  await type("#t-quick", "Kurze Mail 15m");
  await enter(); await wait(300);
  const rows = await evalJs("[...document.querySelectorAll('#t-list .task')].map((n) => n.textContent)");
  ok("Eingabezeile legt Aufgaben an", rows.length === 2 && rows[0].includes("Bericht schreiben") && rows[0].includes("45 Min") && rows[0].includes("heute"), JSON.stringify(rows));
  // Aufgabe in den Kalender ziehen (Samstag 10:00)
  const tRow = await box("#t-list .task");
  const cols2 = await box(".cols");
  await evalJs(`document.querySelector('.wk-scroll').scrollTop = 8 * ${H}`);
  const cols3 = await box(".cols");
  void cols2;
  const tx = cols3.x + colW * 5 + 30, ty = cols3.y + 10 * H + 18 * (H / 60);
  await drag(tRow.x + 40, tRow.y + 10, tx, ty, 12);
  await wait(400);
  const w5 = await writes();
  const lastCreate = JSON.parse(w5).filter((w) => w.tool === "create_event").at(-1);
  ok("Ziehen in den Kalender legt Zeitblock an", lastCreate && /\[planer:t[0-9a-z]+\]/.test(lastCreate.input.description) && lastCreate.input.summary === "Bericht schreiben" && lastCreate.input.colorId === "2", JSON.stringify(lastCreate?.input).slice(0, 220));
  ok("Block dauert 45 Minuten", lastCreate && (Date.parse(lastCreate.input.endTime) - Date.parse(lastCreate.input.startTime)) / 6e4 === 45, `${lastCreate?.input.startTime} bis ${lastCreate?.input.endTime}`);
  await wait(300);
  ok("Aufgabe zeigt Einplanung", (await evalJs("document.querySelector('#t-list .task .plan')?.textContent || ''")).includes(":"));
  ok("Block erscheint im Kalender", (await evalJs("!!document.querySelector('.ev.blk')")) === true);
  await shot("9-block");
  // Abhaken: Block bekommt ✓
  await evalJs("[...document.querySelectorAll('#t-list .task')].find((n) => n.textContent.includes('Bericht')).querySelector('.tchk').click()");
  await wait(400);
  const up = JSON.parse(await writes()).filter((w) => w.tool === "update_event").at(-1);
  ok("Abhaken markiert den Block", up?.input.summary === "✓ Bericht schreiben", JSON.stringify(up?.input));
  // Block löschen nimmt die Aufgabe zurück
  await evalJs("document.getElementById('t-showdone').click()");
  const blk = await box(".ev.blk");
  await click(blk.x + 8, blk.y + 6);
  await evalJs("document.getElementById('a-del').click()");
  await evalJs("document.getElementById('a-delok').click()");
  await wait(500);
  ok("Block gelöscht: Aufgabe ohne Einplanung", (await evalJs("[...document.querySelectorAll('#t-list .task')].find((n) => n.textContent.includes('Bericht'))?.querySelector('.plan') == null")) === true);
  // Tag planen: Vorschau, dann übernehmen
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "p", text: "p" });
  await wait(300);
  await evalJs("document.getElementById('a-pauto').click()");
  await wait(400);
  const prevN = await evalJs("document.querySelectorAll('.ev.prev').length");
  const nCreate = JSON.parse(await writes()).filter((w) => w.tool === "create_event").length;
  ok("Automatisch einplanen zeigt Vorschau ohne zu schreiben", prevN >= 1, `${prevN} Vorschläge`);
  await shot("10-plan");
  await evalJs("document.getElementById('a-pyes').click()");
  await wait(600);
  const nCreate2 = JSON.parse(await writes()).filter((w) => w.tool === "create_event").length;
  ok("Übernehmen schreibt die Blöcke", nCreate2 === nCreate + prevN, `${nCreate} -> ${nCreate2}`);
  await shot("11-geplant");

  // ---------- Zusatz: feste Listen, Agenda, mehrere Tage, Frames ----------
  await type("#t-quick", "Steuer prüfen 30m gestern 01.12.");
  await enter(); await wait(300);
  await type("#t-quick", "Morgen anrufen 15m morgen");
  await enter(); await wait(300);
  const pills = await evalJs("[...document.querySelectorAll('#t-lists .pill')].map((b) => b.textContent)");
  ok("Feste Listen mit Zählern", pills.some((x) => /^Überfällig1$/.test(x)) && pills.some((x) => /^Morgen1$/.test(x)) && pills.includes("Bald"), JSON.stringify(pills));
  await evalJs("[...document.querySelectorAll('#t-lists .pill')].find((b) => b.textContent.startsWith('Morgen')).click()");
  await wait(200);
  const mrows = await evalJs("[...document.querySelectorAll('#t-list .task .ttl')].map((n) => n.textContent)");
  ok("Liste Morgen zeigt nur Fälliges von morgen", mrows.length === 1 && mrows[0] === "Morgen anrufen", JSON.stringify(mrows));
  await evalJs("[...document.querySelectorAll('#t-lists .pill')].find((b) => b.textContent === 'Alle').click()");
  await evalJs("document.activeElement.blur()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", text: "a" });
  await wait(400);
  const ag = await evalJs("({ days: document.querySelectorAll('.ag-day').length, rows: document.querySelectorAll('.ag-row').length, today: !!document.querySelector('.ag-day.today') })");
  ok("Taste A: Agenda", ag.days >= 1 && ag.rows >= 1 && ag.today, JSON.stringify(ag));
  await shot("12-agenda");
  await evalJs("document.querySelector('.ag-row').click()");
  await wait(200);
  ok("Agenda: Klick öffnet Termin", (await evalJs("!document.getElementById('d-form').hidden")) === true);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "3", text: "3" });
  await wait(400);
  ok("Taste 3: drei Tage", (await evalJs("document.querySelectorAll('.col').length")) === 3 && (await evalJs("document.getElementById('v-x').getAttribute('aria-pressed')")) === "true");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "w", text: "w" });
  await wait(300);
  // Frame anlegen: Fokus für die Liste Eingang an allen Tagen 08:00 bis 18:00
  await evalJs("document.getElementById('b-settings').click()");
  await wait(200);
  await evalJs("document.getElementById('st-addframe').click()");
  await wait(200);
  await type("#fr-name", "Fokus");
  await evalJs("document.querySelectorAll('.wdays input').forEach((c) => { c.checked = true; }); document.getElementById('fr-start').value = '08:00'; document.getElementById('fr-end').value = '18:00'; document.getElementById('fr-list').value = 'eingang';");
  await shot("13-frame");
  await evalJs("document.getElementById('a-frsave').click()");
  await wait(400);
  ok("Frame erscheint gestrichelt im Kalender", (await evalJs("document.querySelectorAll('.frame').length")) === 7);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "p", text: "p" });
  await wait(300);
  await evalJs("document.getElementById('a-pauto').click()");
  await wait(400);
  const inFrame = await evalJs("[...document.querySelectorAll('.plist li small')].map((n) => n.textContent)");
  ok("Einplanen nutzt den passenden Frame", inFrame.includes("Fokus"), JSON.stringify(inFrame));
  await shot("14-frame-plan");
  await evalJs("document.getElementById('a-pno').click()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await wait(200);

  // ---------- Etappe 3: Mail-Bereich ----------
  await evalJs("document.activeElement.blur()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "g", text: "g" });
  await wait(1500);
  const mail = await evalJs("({ on: document.getElementById('app').classList.contains('mailon'), rows: document.querySelectorAll('#mailview .pm-rows > li').length, cal: getComputedStyle(document.querySelector('.main')).display })");
  ok("Taste G: Mail-Bereich mit Liste", mail.on && mail.rows >= 2 && mail.cal === "none", JSON.stringify(mail));
  ok("Mail: Label als Chip vor dem Datum", (await evalJs("(() => { const c = document.querySelector('#mailview .pm-rows > li .r1 .chips .chip.lbl'); const d = c?.closest('.r1').querySelector('.date'); return !!c && c.textContent === 'Bewerbung' && c.getBoundingClientRect().right <= d.getBoundingClientRect().left; })()")) === true);
  await shot("15-mail");
  await evalJs("document.querySelector('#mailview .pm-rows > li').click()");
  await wait(800);
  const nTasks = await evalJs("document.querySelectorAll('#t-list .task').length");
  await evalJs("[...document.querySelectorAll('#mailview .pm-btn')].find((b) => b.textContent.trim() === 'Aufgabe').click()");
  await wait(500);
  const nTasks2 = await evalJs("document.querySelectorAll('#t-list .task').length");
  ok("Aus Mail eine Aufgabe", nTasks2 === nTasks + 1 && (await evalJs("[...document.querySelectorAll('#t-list .task')].some((n) => n.textContent.includes('aus Mail'))")), `${nTasks} -> ${nTasks2}`);
  // Anhang über get_message RAW (Download abgefangen, nichts landet auf der Platte)
  await evalJs(`window.__dl = []; URL.createObjectURL = (b) => { window.__dl.push({ size: b.size, type: b.type }); return "blob:pruef"; };
    const oc = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__dl.at(-1).name = this.download; return; } return oc.call(this); };
    [...document.querySelectorAll('#mailview button')].find((b) => b.textContent === 'Herunterladen').click();`);
  await wait(500);
  const dl = await evalJs("window.__dl");
  const rawCall = JSON.parse(await evalJs("JSON.stringify(window.__writes.filter((w) => w.tool === 'get_message').at(-1))"));
  ok("Anhang über get_message RAW", dl.length === 1 && dl[0].name === "Angebot.pdf" && dl[0].size === 15 && dl[0].type === "application/pdf" && rawCall?.input.messageFormat === "RAW", JSON.stringify({ dl, rawCall }));
  await evalJs("[...document.querySelectorAll('#mailview .pm-btn')].find((b) => b.textContent.trim() === 'Termin').click()");
  await wait(400);
  const evForm = await evalJs("({ open: !document.getElementById('d-form').hidden, title: document.getElementById('f-title').value, date: document.getElementById('f-sdate').value, time: document.getElementById('f-stime').value })");
  ok("Aus Mail ein Termin mit erkanntem Datum", evForm.open && evForm.title === "Termin für die Montage" && evForm.date === "2026-12-18" && evForm.time === "08:30", JSON.stringify(evForm));
  await shot("16-mail-termin");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await wait(200);
  const gw = JSON.parse(await writes()).filter((w) => w.server === "Gmail" && !["search_threads", "get_thread", "get_message", "list_labels", "list_drafts"].includes(w.tool)).map((w) => w.tool);
  ok("Mail: nur Gelesen-Markierung geschrieben", gw.every((t) => t === "unlabel_thread"), JSON.stringify(gw));
  await evalJs("document.getElementById('r-cal').click()");
  await wait(300);
  ok("Zurück zum Kalender", (await evalJs("getComputedStyle(document.querySelector('.main')).display")) !== "none");
  ok("Nach Mail bleibt die Scrollposition", (await evalJs("document.querySelector('.wk-scroll').scrollTop")) > 4 * H, String(await evalJs("document.querySelector('.wk-scroll').scrollTop")));

  // ---------- Umbau: Kürzel, Einstellungen, Aufgabe, weitere Ansichten ----------
  await evalJs("document.activeElement.blur()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "?", text: "?" });
  await wait(200);
  ok("Taste ?: Kürzel-Übersicht", (await evalJs("document.getElementById('keys').open")) === true);
  await shot("17-kuerzel");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await wait(150);
  await evalJs("document.getElementById('b-settings').click()");
  await wait(200);
  ok("Einstellungen als Schublade", (await evalJs("document.getElementById('dlg').classList.contains('drawer')")) === true);
  const acc0 = await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--acc').trim()");
  await evalJs("document.getElementById('st-acc-magenta').click()");
  await wait(100);
  const acc1 = await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--acc').trim()");
  ok("Akzentfarbe umschaltbar", acc0 !== acc1 && (await evalJs("document.documentElement.dataset.accent")) === "magenta", `${acc0} -> ${acc1}`);
  await shot("18-einstellungen-magenta");
  await evalJs("document.getElementById('st-acc-violett').click()");
  await evalJs("document.getElementById('st-theme').value = 'hell'; document.getElementById('st-theme').dispatchEvent(new Event('change'))");
  await wait(100);
  ok("Design hell umschaltbar", (await evalJs("document.documentElement.dataset.theme")) === "light");
  await evalJs(`document.getElementById('st-theme').value = '${hell ? "hell" : "dunkel"}'; document.getElementById('st-theme').dispatchEvent(new Event('change'))`);
  await shot("19-einstellungen");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await wait(150);
  const tli = await box("#t-list .task");
  await click(tli.x + 60, tli.y + 10);
  await wait(250);
  ok("Aufgabe öffnet als Fenster neben der Liste", (await evalJs("document.getElementById('dlg').classList.contains('float') && document.getElementById('dlg').getBoundingClientRect().left > " + (tli.x + tli.w - 2))) === true);
  await shot("20-aufgabe");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await evalJs("document.activeElement.blur()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "3", text: "3" });
  await wait(300);
  await shot("21-drei-tage");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "w", text: "w" });
  await wait(200);

  // schmale Breiten
  for (const [w, h] of [[720, 900], [400, 800]]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
    await wait(400);
    const sw = await evalJs("document.documentElement.scrollWidth");
    ok(`Breite ${w}: kein seitliches Scrollen`, sw <= w, `scrollWidth ${sw}`);
    await shot(`8-breite-${w}`);
  }
  const errs = errors.filter((x) => !String(x).includes("favicon.ico"));
  ok("Keine Fehler in der Konsole", errs.length === 0, errs.join(" || ").slice(0, 600));
} catch (e) {
  check.push("ABBRUCH " + (e?.stack || e));
} finally {
  writeFileSync(join(out, "ergebnis.txt"), check.join("\n") + "\n");
  console.log(check.join("\n"));
  try { ws?.close(); } catch { /* egal */ }
  stop();
}
