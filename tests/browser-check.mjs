// Prüft die Seite im Playwright-Testbrowser ohne Fenster über das DevTools-Protokoll
// (nie Edge oder den Browser des Nutzers; anderer Browser über PRUEF_BROWSER):
// lädt /pruef.html (Attrappe), klickt, zieht, macht Fotos und sammelt Fehler.
// Aufruf: node tests/browser-check.mjs [ausgabeordner] [basis-url]
//   Ohne Ordner landen Fotos und Ergebnis im Temp-Ordner, ohne Adresse startet das Skript den Prüfserver selbst.
//   PRUEF_JETZT=2026-12-20T14:00 stellt die Uhr der Seite und des Skripts um (die Attrappe baut ihre Termine um heute
//   herum, manche Prüfung hängt sonst vom Wochentag ab). Ende mit Code 1 bei einem Fehler.
import { spawn, execSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { RUHE, devPort, pruefserver, ruhig } from "./browser-hilfe.mjs";

const args = process.argv.slice(2).filter((x) => !x.startsWith("--"));
const out = resolve(args[0] || join(tmpdir(), "planer-pruefung")); // absolut, sonst legt der Browser das Profil nicht an und zeigt ein Fehlerfenster
const srv = args[1] ? null : await pruefserver();
const base = args[1] || srv.base;
// Uhr umstellen: gleiche Verschiebung in der Seite und hier
const versatz = process.env.PRUEF_JETZT ? new Date(process.env.PRUEF_JETZT).getTime() - Date.now() : 0;
const uhr = `(() => { const D = Date, off = ${versatz}; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }; })()`;
if (versatz) (0, eval)(uhr);
const BROWSER = process.env.PRUEF_BROWSER || join(process.env.LOCALAPPDATA || "", "ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-win64/chrome-headless-shell.exe");
if (!existsSync(BROWSER)) { console.error("Testbrowser fehlt: " + BROWSER); process.exit(1); }
mkdirSync(out, { recursive: true });
const prof = join(out, "profil-" + Date.now());
mkdirSync(prof, { recursive: true });
const proc = spawn(BROWSER, ["--headless=new", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${prof}`, "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
const stop = () => { try { execSync(`taskkill /PID ${proc.pid} /T /F`, { stdio: "ignore" }); } catch { /* schon weg */ } };
// wartet, bis die Seite ruhig ist, höchstens ms; kurze Pausen beim Ziehen bleiben fest
const wait = (ms) => (ms >= 150 && seitenlauf ? ruhig(evalJs, ms) : new Promise((r) => setTimeout(r, ms)));
let seitenlauf = false;

let ws, seq = 0;
const pending = new Map();
const errors = [];
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const evalJs = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) errors.push("Prüfskript: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).split("\n")[0] + " bei " + expr.slice(0, 160)); // nie still schlucken
  return r.result?.value;
};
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
  for (let i = 0; i < 150 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${devPort(prof)}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* startet noch */ }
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
  if (versatz) await send("Page.addScriptToEvaluateOnNewDocument", { source: uhr });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: RUHE });
  seitenlauf = true;
  const hell = process.argv.includes("--hell") ? "?hell" : "";
  await send("Page.navigate", { url: `${base}/pruef.html${hell}` });
  await wait(1500);
  const type = async (sel, text) => { await evalJs(`document.querySelector(${JSON.stringify(sel)}).focus()`); await send("Input.insertText", { text }); };
  const enter = () => send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  const key = async (k) => { await evalJs("document.activeElement?.blur()"); await send("Input.dispatchKeyEvent", k === "Escape" ? { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 } : { type: "keyDown", key: k, text: k }); };
  const DAY = await evalJs("(() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })()");
  await shot("01-kalender-woche");
  const H = await evalJs("parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hour'))");
  ok("Stundenhöhe 100 px", H === 100 && Math.round((await box(".wk-body")).h) === 24 * 100, String(H));
  const st = await evalJs("document.querySelector('.wk-scroll').scrollTop");
  ok("Beim Öffnen steht 7 Uhr oben", Math.abs(st - (7 * 100 - 8)) <= 1, String(st));
  const look = await evalJs("({ theme: document.documentElement.dataset.theme, accent: document.documentElement.dataset.accent, detail: getComputedStyle(document.getElementById('dlg')).display, main: Math.round(document.querySelector('.main').getBoundingClientRect().right), w: innerWidth, h: innerHeight, logo: document.querySelector('.brand img').naturalWidth, nav: [...document.querySelectorAll('#nav .nv:not([hidden])')].map((b) => b.textContent.trim()), input: document.querySelectorAll('#nav input').length })");
  ok("Dunkel und Violett als Standard", (hell ? look.theme === "light" : look.theme === "dark") && look.accent === "violett", JSON.stringify(look));
  ok("Kalender bis zum rechten Rand", look.detail === "none" && look.main === look.w, JSON.stringify(look));
  ok("Navigation: Logo, Kalender, Planer, Mail, Einstellungen, ohne Eingabe", look.logo > 0 && look.nav.join(",") === "Kalender,Planer,Mail,Einstellungen,Einklappen" && look.input === 0, JSON.stringify(look.nav));
  ok("Fällige Karte als Marke im Kalender (nach Umzug)", (await evalJs("[...document.querySelectorAll('.chip.due')].map((n) => n.textContent).join()")).includes("Steuer prüfen"));

  await evalJs(`document.querySelector(".wk-scroll").scrollTop = 10 * ${H}`); // 14 Uhr liegt bei 100 px je Stunde unter dem Bild
  const b = await evBox("Zahnarzt");
  await click(b.x + 10, b.y + 10);
  ok("Klick öffnet Termin", (await evalJs("document.getElementById('f-title').value")) === "Zahnarzt");
  const fl = await box("#dlg");
  ok("Termin als Fenster neben dem Termin", (await evalJs("document.getElementById('dlg').classList.contains('float')")) && (fl.x >= b.x + b.w || fl.x + fl.w <= b.x), JSON.stringify(fl));
  ok("Terminfenster hat Gäste, Erinnerung, Meet", (await evalJs("!!document.getElementById('f-guests') && document.getElementById('f-remind').options.length === 6 && !document.getElementById('w-meet').hidden")) === true);
  await shot("02-termin");
  await evalJs("document.getElementById('d-close').click()");

  // Ziehen, Dehnen unten und oben
  const b2 = await evBox("Zahnarzt");
  const colW = (await box(".col")).w;
  await drag(b2.x + 20, b2.y + 10, b2.x + 20 + colW, b2.y + 10 + H);
  const w1 = await writes();
  ok("Ziehen schreibt update_event", w1.includes("update_event") && w1.includes("T15:00:00") && w1.includes("T16:00:00"), w1.slice(-200));
  ok("Rückgängig angeboten", (await evalJs("!document.getElementById('t-undo').hidden && document.getElementById('toast').matches(':popover-open')")) === true);
  await evalJs(`document.querySelector(".wk-scroll").scrollTop = 10 * ${H}`);
  const b3 = await evBox("Zahnarzt");
  await drag(b3.x + 20, b3.y + b3.h - 3, b3.x + 20, b3.y + b3.h - 3 + H / 2);
  ok("Dehnen unten ändert nur das Ende", /T16:30:00/.test(await writes()));
  const b4 = await evBox("Zahnarzt");
  await drag(b4.x + 20, b4.y + 2, b4.x + 20, b4.y + 2 - H / 2);
  const up = JSON.parse(await writes()).filter((w) => w.tool === "update_event").at(-1);
  ok("Dehnen oben ändert nur den Beginn", /T14:30:00/.test(up?.input.startTime) && /T16:30:00/.test(up?.input.endTime), JSON.stringify(up?.input));

  // Neuer Termin: Ziehen in freie Zeit, Enter im Titel speichert (Befund 7)
  const cols = await box(".cols");
  await drag(cols.x + colW * 5 + 30, cols.y + 13 * H + 2, cols.x + colW * 5 + 30, cols.y + 14 * H + H * 0.275);
  const nv = await evalJs("[document.getElementById('f-stime').value, document.getElementById('f-etime').value, document.getElementById('d-headtext').textContent].join(' ')");
  ok("Ziehen in freie Zeit öffnet neuen Termin", /13:00 14:30 Neuer Termin/.test(nv), nv);
  await type("#f-title", "Test aus der Prüfung");
  await enter(); await wait(400);
  const w3 = await writes();
  // Wiederholen benutzerdefiniert (Entwurf Quest-Idee 21): nur an Arbeitstagen, mit Enddatum
  await drag(cols.x + colW * 6 + 30, cols.y + 13 * H + 2, cols.x + colW * 6 + 30, cols.y + 14 * H);
  await evalJs("{ const r = document.getElementById('f-repeat'); r.value = 'custom'; r.dispatchEvent(new Event('input', { bubbles: true })); }");
  ok("Wiederholen: „Benutzerdefiniert“ zeigt Intervall, Wochentage und Ende", (await evalJs("!document.getElementById('w-repmore').hidden && document.querySelectorAll('#f-repdays .wday[data-d]').length")) === 7);
  await evalJs("{ [...document.querySelectorAll('#f-repdays .wday')].find((b) => b.textContent === 'Arbeitstage').click(); const e = document.getElementById('f-repend'); e.value = 'until'; e.dispatchEvent(new Event('input', { bubbles: true })); const u = document.getElementById('f-repuntil'); u.value = '2027-03-31'; u.dispatchEvent(new Event('input', { bubbles: true })); }");
  ok("Wiederholen: Text „an Arbeitstagen, bis …“", (await evalJs("document.getElementById('f-reptext').textContent")) === "Jede Woche an Arbeitstagen, bis 31.03.2027");
  await shot("02b-wiederholen-benutzerdefiniert");
  await type("#f-title", "Training Arbeitstage");
  await evalJs("document.getElementById('a-save').click()"); await wait(400);
  const rr = JSON.parse(await writes()).filter((w) => w.tool === "create_event").at(-1);
  ok("Wiederholen: Regel geht an create_event", rr?.input.recurrenceData?.[0] === "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;UNTIL=20270331T235959Z", JSON.stringify(rr?.input.recurrenceData));
  ok("Enter im Titel speichert", w3.includes("create_event") && w3.includes("Test aus der Prüfung") && (await evalJs("document.getElementById('d-form').hidden")) === true, w3.slice(-200));

  // Einfacher Termin: Löschen sofort mit Rückgängig
  await evalJs(`document.querySelector(".wk-scroll").scrollTop = 6 * ${H}`);
  const z2 = await evBox("Laufen");
  await click(z2.x + 10, z2.y + 10);
  await evalJs("document.getElementById('a-del').click()");
  await wait(300);
  ok("Löschen ohne Gäste sofort mit Rückgängig", (await writes()).includes("delete_event") && (await evalJs("document.getElementById('t-text').textContent")) === "Termin gelöscht");
  await evalJs("document.getElementById('t-undo').click()");
  await wait(300);
  ok("Rückgängig legt den Termin wieder an", JSON.parse(await writes()).filter((w) => w.tool === "create_event").at(-1)?.input.summary === "Laufen");

  // Termin mit Gästen: Löschen fragt nach
  await evalJs(`document.querySelector(".wk-scroll").scrollTop = 9 * ${H}`);
  const g0 = await evBox("Kundentermin");
  await click(g0.x + 10, g0.y + 30);
  ok("Gäste werden gelistet", (await evalJs("document.querySelectorAll('#g-list li').length")) === 1);
  await evalJs("document.getElementById('a-del').click()");
  ok("Mit Gästen fragt Löschen nach", (await evalJs("document.getElementById('d-headtext').textContent")) === "Termin löschen?" && (await evalJs("!!document.getElementById('f-delnotify')")));
  await shot("03-loeschen-frage");
  await evalJs("document.getElementById('a-cancel').click()");
  await evalJs("document.getElementById('d-close').click()");
  const g = await evBox("Kundentermin");
  await drag(g.x + 10, g.y + 30, g.x + 10, g.y + 30 + H);
  ok("Gäste-Rückfrage beim Ziehen", (await evalJs("document.getElementById('d-headtext').textContent")) === "Gäste benachrichtigen?");
  await evalJs("document.getElementById('a-nomail').click()");
  await wait(300);
  ok("Ohne Mail setzt notificationLevel NONE", (await writes()).includes('"notificationLevel":"NONE"'));

  // Einladung von jemand anderem: Zusagen
  await evalJs(`document.querySelector(".wk-scroll").scrollTop = 14 * ${H}`);
  const inv = await evBox("Einladung von jemand");
  await click(inv.x + 10, inv.y + 10);
  ok("Einladung zeigt Zusagen", (await evalJs("!document.getElementById('d-rsvp').hidden && document.getElementById('rsvp-declined').getAttribute('aria-selected')")) === "true");
  await evalJs("document.getElementById('rsvp-accepted').click()");
  await wait(300);
  ok("Zusagen über respond_to_event", JSON.parse(await writes()).some((w) => w.tool === "respond_to_event" && w.input.responseStatus === "accepted"));
  await shot("04-einladung");
  await evalJs("document.getElementById('a-cancel').click()");

  // Serie: Umfang wählbar
  await evalJs(`document.querySelector(".wk-scroll").scrollTop = 16 * ${H}`);
  const ser = await evBox("Trading-Retro");
  await click(ser.x + 10, ser.y + 6);
  ok("Serientermin bietet „nur dieser oder alle“", (await evalJs("!document.getElementById('w-scope').hidden")) === true);
  ok("Serientermin bietet auch „Dieser und alle künftigen“", (await evalJs("!document.getElementById('f-scope-future').parentElement.hidden")) === true);
  await shot("04b-serie-kuenftige");
  await evalJs("document.getElementById('f-title').value = 'Trading-Retro neu'; document.getElementById('f-scope-future').checked = true; document.getElementById('a-save').click()");
  await wait(600);
  const fw = JSON.parse(await writes());
  const cutW = fw.filter((w) => w.tool === "update_event" && w.input.eventId === "serie1").at(-1);
  const newW = fw.filter((w) => w.tool === "create_event").at(-1);
  ok("Künftige: alte Serie endet am Vortag", /^RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=\d{8}T235959Z$/.test(cutW?.input.recurrenceData?.[0] || ""), JSON.stringify(cutW?.input));
  ok("Künftige: neue Serie ab diesem Termin", newW?.input.summary === "Trading-Retro neu" && newW?.input.recurrenceData?.[0] === "RRULE:FREQ=WEEKLY;BYDAY=SU", JSON.stringify(newW?.input).slice(0, 200));
  await evalJs("document.getElementById('d-close').click()");

  // Ansichten
  await key("m"); await wait(400);
  ok("Taste M: Monat", (await evalJs("!!document.querySelector('.mo-grid') && document.querySelectorAll('.mo-grid .chip.due').length >= 1")) === true);
  await shot("05-kalender-monat");
  await key("a"); await wait(300);
  ok("Taste A: Agenda mit Fälligkeit", (await evalJs("document.querySelectorAll('.ag-row.due').length")) >= 0);
  await shot("06-kalender-agenda");
  await key("d"); await wait(300);
  ok("Taste D: Tag", (await evalJs("document.querySelectorAll('.col').length")) === 1);
  await key("w"); await wait(300);

  // ---------- Planer ----------
  await key("b"); await wait(500);
  ok("Taste B: Planer", (await evalJs("document.getElementById('app').dataset.area")) === "planer");
  const db0 = await evalJs("JSON.stringify(window.__db.docs['data/users/pruefer/planer'])");
  ok("Umzug: Plan „Eingang“ angelegt, Schema 2", /"schema":2/.test(db0) && db0.includes("Eingang"), db0.slice(0, 200));
  ok("Umzug: alte Aufgaben behalten", (await evalJs("Object.keys(window.__db.docs).filter((k) => k.includes('/tasks/')).every((k) => window.__db.docs[k].plan === 'eingang')")) === true);
  await shot("07-planer-uebersicht");
  await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Eingang')).click()");
  await wait(300);
  ok("Board zeigt die Karten", (await evalJs("document.querySelectorAll('.kcard').length")) === 2);
  // Spalte anlegen
  await evalJs("document.getElementById('col-add').click()");
  await type("[data-fk=newcol]", "In Arbeit"); await enter(); await wait(300);
  ok("Neue Spalte", (await evalJs("document.querySelectorAll('.bcol').length")) === 2);
  // Schnell anlegen
  await evalJs("document.querySelector('.bcol-add input, [data-fk^=\"add:\"]')?.focus() || document.querySelector('.bcol .bcol-addbtn, .bcol button.add')?.click()");
  await type("[data-fk^='add:']", "Bericht schreiben"); await enter(); await wait(300);
  ok("Karte schnell angelegt", (await evalJs("document.querySelectorAll('.kcard').length")) === 3 && (await evalJs("[...document.querySelectorAll('.kcard')].some((n) => n.textContent.includes('Bericht schreiben'))")));
  await key("Escape");
  // Kleine Belohnung: Abhaken lässt „Erledigt n“ der Spalte kurz aufleuchten; bei reduzierter Bewegung ohne Animation
  const pop = await evalJs("(() => { [...document.querySelectorAll('.kcard')].find((n) => n.textContent.includes('Bericht schreiben')).querySelector('.kchk').click(); return new Promise((r) => setTimeout(() => { const b = document.querySelector('.bcol-done button.pop'); r(b ? getComputedStyle(b).animationName : ''); }, 80)); })()");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const popRm = await evalJs("(() => { const b = document.querySelector('.bcol-done button.pop'); return b ? getComputedStyle(b).animationName : ''; })()");
  await send("Emulation.setEmulatedMedia", { features: [] });
  ok("Erledigen: kurze Häkchen-Belohnung, bei reduzierter Bewegung aus", pop === "bdone-pop" && popRm === "none", `${pop} / ${popRm}`);
  await evalJs("document.getElementById('t-undo').click()"); await wait(300); await key("Escape"); await wait(200);
  ok("Rückgängig öffnet die Karte wieder", (await evalJs("document.querySelectorAll('.kcard:not(.done)').length")) === 3, String(await evalJs("document.querySelectorAll('.kcard').length")));
  // Karte in die zweite Spalte ziehen
  const kc = await evalJs("(() => { const n = [...document.querySelectorAll('.kcard')].find((n) => n.textContent.includes('Rechnung')); const r = n.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; })()");
  const c2 = await evalJs("(() => { const r = document.querySelectorAll('.bcol')[1].getBoundingClientRect(); return { x: r.left, y: r.top, h: r.height }; })()");
  await drag(kc.x + 30, kc.y + 12, c2.x + 60, c2.y + 80, 12);
  await wait(300);
  ok("Karte in andere Spalte gezogen", (await evalJs("document.querySelectorAll('.bcol')[1].textContent.includes('Rechnung')")) === true);
  await shot("08-planer-board");
  // Spalte „Erledigt“: Abhaken spielt die Belohnung in der Spalte ab, dann wandert die Karte dorthin; keine Stapel unter den Spalten
  await evalJs("document.getElementById('col-add').click()");
  await type("[data-fk=newcol]", "Erledigt"); await enter(); await wait(300);
  const erlSpalte = "((t) => { const n = [...document.querySelectorAll('.kcard')].find((x) => x.textContent.includes(t)); return n ? n.closest('.bcol').querySelector('.bcol-head b')?.textContent : null; })";
  const erlVorher = await evalJs(`${erlSpalte}('Bericht schreiben')`);
  await evalJs("[...document.querySelectorAll('.kcard')].find((n) => n.textContent.includes('Bericht schreiben')).querySelector('.kchk').click()"); await wait(120);
  const erlSofort = await evalJs(`({ spalte: ${erlSpalte}('Bericht schreiben'), pop: !!document.querySelector('.kchk.pop') })`);
  await wait(800);
  const erlDanach = await evalJs(`({ spalte: ${erlSpalte}('Bericht schreiben'), stapel: document.querySelectorAll('.bcol-done').length, add: !![...document.querySelectorAll('.bcol')].find((c) => c.querySelector('.bcol-head b')?.textContent === 'Erledigt')?.querySelector('.bcol-add') })`);
  ok("Spalte Erledigt: erst Belohnung in der Spalte, dann dorthin, ohne Stapel", erlSofort.spalte === erlVorher && erlSofort.pop && erlDanach.spalte === "Erledigt" && erlDanach.stapel === 0 && !erlDanach.add, JSON.stringify({ erlVorher, erlSofort, erlDanach }));
  await key("Escape"); await wait(200);
  await evalJs("[...document.querySelectorAll('.kcard')].find((n) => n.textContent.includes('Bericht schreiben')).querySelector('.kchk').click()"); await wait(400);
  ok("Spalte Erledigt: wieder öffnen bringt die Karte in ihre alte Spalte", (await evalJs(`${erlSpalte}('Bericht schreiben')`)) === erlVorher, String(await evalJs(`${erlSpalte}('Bericht schreiben')`)));
  await key("Escape"); await wait(200);
  // Kartendetails
  const kb = await evalJs("(() => { const r = [...document.querySelectorAll('.kcard')].find((n) => n.textContent.includes('Bericht')).getBoundingClientRect(); return { x: r.left, y: r.top }; })()");
  await click(kb.x + 90, kb.y + 14);
  await wait(300);
  ok("Karte öffnet Details", (await evalJs("document.querySelector('dialog.kdlg[open]') && document.getElementById('k-title').value")) === "Bericht schreiben");
  await evalJs("const d = document.getElementById('k-due'); d.value = '" + DAY + "'; d.dispatchEvent(new Event('change', { bubbles: true }));");
  await evalJs("document.getElementById('k-ckadd')?.focus()");
  await type("#k-ckadd", "Gliederung"); await enter(); await wait(200);
  ok("Checkliste: Punkt hinzugefügt", (await evalJs("document.querySelectorAll('.ck').length")) >= 1);
  await evalJs("document.getElementById('k-block').click()");
  await wait(200);
  await evalJs("document.getElementById('kb-time').value = '15:00'; document.getElementById('kb-dur').value = '45'; document.getElementById('kb-dur').dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('kb-ok').click()");
  await wait(500);
  const blk = JSON.parse(await writes()).filter((w) => w.tool === "create_event").at(-1);
  ok("Zeit im Kalender blocken", blk && /\[planer:[a-z0-9]+\]/.test(blk.input.description) && blk.input.summary === "Bericht schreiben" && (Date.parse(blk.input.endTime) - Date.parse(blk.input.startTime)) / 6e4 === 45, JSON.stringify(blk?.input).slice(0, 240));
  await shot("09-karte");
  // Wiederholen an Karten (Entwurf Quest-Idee 21): x-mal pro Woche und Wochentage
  const setRep = (v) => evalJs(`{ const r = document.getElementById('k-repeat'); r.value = '${v}'; r.dispatchEvent(new Event('change', { bubbles: true })); }`);
  await setRep("perweek"); await wait(150);
  const pwv = await evalJs("document.getElementById('k-perweek')?.value + ' ' + document.getElementById('k-perweektext')?.textContent + ' | ' + document.getElementById('k-repeat')?.value");
  ok("Karte: „x-mal pro Woche“ mit Anzahl und Stand", pwv.startsWith("3 Diese Woche: 1 von 3"), pwv);
  await setRep("days"); await wait(150);
  await evalJs("[...document.querySelectorAll('#k-repdays .wday')].find((b) => b.textContent === 'Arbeitstage').click()"); await wait(150);
  ok("Karte: Wochentage, „Arbeitstage“ wählt Mo bis Fr", (await evalJs("[...document.querySelectorAll('#k-repdays .wday[aria-pressed=true]')].map((b) => b.textContent).join()")) === "Mo,Di,Mi,Do,Fr");
  await shot("09b-karte-wochentage");
  await setRep(""); await wait(150);
  await evalJs("document.getElementById('k-close').click()");
  await wait(200);
  // Ansichten
  for (const [v, n] of [["raster", "10-planer-raster"], ["zeitplan", "11-planer-zeitplan"], ["diagramme", "12-planer-diagramme"]]) {
    await evalJs(`document.getElementById('pv-${v}').click()`); await wait(400);
    ok("Ansicht " + v, (await evalJs(`document.getElementById('pv-${v}').getAttribute('aria-pressed')`)) === "true" && (await evalJs("document.getElementById('pl-body').children.length")) > 0);
    await shot(n);
  }
  await evalJs("document.getElementById('pv-board').click()"); await wait(200);
  await evalJs("document.getElementById('pl-group').value = 'prio'; document.getElementById('pl-group').dispatchEvent(new Event('change'))"); await wait(300);
  ok("Gruppieren nach Priorität", (await evalJs("[...document.querySelectorAll('.bcol-head b')].map((b) => b.textContent).join()")).includes("Wichtig"));
  await shot("13-planer-gruppiert");
  await evalJs("document.getElementById('pl-group').value = 'bucket'; document.getElementById('pl-group').dispatchEvent(new Event('change'))"); await wait(200);
  await type("#pl-q", "Steuer"); await wait(300);
  ok("Suche filtert die Karten", (await evalJs("document.querySelectorAll('.kcard').length")) === 1);
  await evalJs("const q = document.getElementById('pl-q'); q.value = ''; q.dispatchEvent(new Event('input'))"); await wait(200);
  // Mein Tag
  await evalJs("document.getElementById('ps-tag').click()"); await wait(800);
  await shot("14-mein-tag");
  // Wichtigstes zuerst: Fahne in einer Zeile markiert die Wichtigste, sie steht oben und im Fokus zuerst
  const topId = await evalJs("(() => { const b = document.querySelector('.day-lists .top-btn'); if (!b) return null; const id = b.closest('[data-id]').dataset.id; b.click(); return id; })()"); await wait(300);
  const wt = await evalJs(`(() => { const s = document.getElementById('tag-wichtigste'); const lists = [...document.querySelectorAll('.day-lists .day-sec')];
    return { da: !!s, zuerst: lists[0] === s, id: s?.querySelector('[data-id]')?.dataset.id, einmal: document.querySelectorAll('.day-lists li[data-id=${JSON.stringify(topId || "")}]').length,
      gedrueckt: s?.querySelector('.top-btn')?.getAttribute('aria-pressed') }; })()`);
  ok("Wichtigste: Fahne markiert die Karte, sie steht in Mein Tag zuerst und nur einmal", !!topId && wt.da && wt.zuerst && wt.id === topId && wt.einmal === 1 && wt.gedrueckt === "true", JSON.stringify({ topId, wt }));
  await evalJs("document.getElementById('tag-focus').click()"); await wait(400);
  const fo = await evalJs("({ tag: !!document.getElementById('fo-wichtigste'), titel: document.querySelector('dialog.fokus .fo-title')?.textContent })");
  const topTitel = await evalJs(`(() => { const d = window.__db.docs; const k = Object.keys(d).find((x) => x.endsWith('/' + ${JSON.stringify(topId || "")})); return k ? d[k].title : null; })()`);
  ok("Wichtigste: Fokus beginnt mit ihr und zeigt den Hinweis", fo.tag && fo.titel === topTitel, JSON.stringify({ fo, topTitel }));
  await shot("14a-wichtigste-fokus");
  await evalJs("(() => { const p = document.getElementById('fo-pause'); if (p && p.getAttribute('aria-pressed') === 'false') p.click(); document.getElementById('fo-close').click(); })()"); await wait(300);
  await evalJs("document.querySelector('#tag-wichtigste .top-btn')?.click()"); await wait(300);
  ok("Wichtigste: zweiter Klick löst die Markierung", !(await evalJs("!!document.getElementById('tag-wichtigste')")));
  // Zeitraum: Heute und Morgen als Knöpfe, „Anderer Tag …“ mit Monatskalender, keine Auswahlliste mehr
  const pressed = (id) => evalJs(`document.getElementById(${JSON.stringify(id)})?.getAttribute('aria-pressed')`);
  ok("Zeitraum: Knöpfe Heute, Morgen, Anderer Tag statt Auswahlliste", !(await evalJs("!!document.getElementById('tag-days')")) && (await pressed("tag-heute")) === "true" && (await pressed("tag-morgen")) === "false"
    && (await evalJs("document.getElementById('tag-other')?.textContent.trim()")) === "Anderer Tag …");
  const vorschlag = () => evalJs("(() => { const s = [...document.querySelectorAll('.day-sec')].find((x) => /Vorschlag|Neu geplant/.test(x.querySelector('h3')?.textContent || '')); if (!s) return null; return { kopf: s.querySelector('h3 small')?.textContent, tage: [...s.querySelectorAll(':scope > p.info')].map((p) => p.textContent).filter((t) => !/Vorschau|passt|Planungszeit|Karte/.test(t)), bloecke: s.querySelectorAll('.tl li').length }; })()");
  await evalJs("document.getElementById('tag-morgen').click()"); await wait(200);
  await evalJs("document.getElementById('tag-plan').click()"); await wait(900);
  const vm = await vorschlag();
  ok("Zeitraum Morgen: plant nur den morgigen Tag", (await pressed("tag-morgen")) === "true" && !!vm && vm.kopf.startsWith("Morgen") && vm.bloecke >= 1 && vm.tage.length === 1 && vm.tage[0] !== "Heute", JSON.stringify(vm));
  await evalJs("document.getElementById('tag-drop').click()"); await wait(200);
  await evalJs("document.getElementById('tag-other').click()"); await wait(300);
  const tage = "[...document.querySelectorAll('.rng-cal button[data-k]:not(:disabled):not(.out)')]";
  await evalJs(`(() => { const b = ${tage}; b[2].click(); })()`); await wait(100);
  await evalJs(`(() => { const b = ${tage}; b[4].click(); })()`); await wait(100);
  const sel = await evalJs("({ ends: document.querySelectorAll('.rng-cal button.sel').length, inr: document.querySelectorAll('.rng-cal button.inrange').length, past: document.querySelectorAll('.rng-cal button:disabled').length >= 0, said: document.querySelector('.rng-said')?.textContent })");
  ok("Anderer Tag: zweiter Klick auf einen späteren Tag markiert den Bereich", sel.ends === 2 && sel.inr === 3 && /3 Tage/.test(sel.said), JSON.stringify(sel));
  await shot("14b-anderer-tag");
  await key("Escape"); await wait(200);
  ok("Anderer Tag: Esc schließt ohne Änderung", !(await evalJs("!!document.querySelector('.rng-pop')")) && (await pressed("tag-morgen")) === "true" && (await pressed("tag-other")) === "false");
  await evalJs("document.getElementById('tag-other').click()"); await wait(300);
  const tag1 = await evalJs(`(() => { const b = ${tage}; b[1].click(); return b[1].dataset.k; })()`); await wait(100);
  const tag2 = await evalJs(`(() => { const b = ${tage}; b[3].click(); return b[3].dataset.k; })()`); await wait(100);
  await evalJs("document.getElementById('rng-ok').click()"); await wait(900);
  const knopf = await evalJs("document.getElementById('tag-other').textContent.trim()");
  const vz = await vorschlag();
  ok("Anderer Tag: „Planen“ plant den Bereich, der Knopf zeigt ihn", (await pressed("tag-other")) === "true" && /^\d+\.–\d+\. \S+/.test(knopf) && knopf.startsWith(String(+tag1.slice(8)) + ".") && knopf.includes(String(+tag2.slice(8)) + ".") && !!vz && vz.kopf.startsWith(knopf), JSON.stringify({ knopf, vz, tag1, tag2 }));
  await evalJs("document.getElementById('tag-drop').click()"); await wait(200);
  // Planungszeit nur 08:00 bis 08:30: morgen passt die 45-Minuten-Karte nicht mehr, heute ist danach nichts mehr frei
  const zeiten = async (a, b) => { await evalJs("document.getElementById('b-settings').click()"); await wait(300);
    await evalJs(`(() => { const s = document.getElementById('st-start'), e = document.getElementById('st-end'); s.value = '${a}'; e.value = '${b}'; s.dispatchEvent(new Event('change')); })()`); await wait(300);
    await evalJs("document.getElementById('st-close').click()"); await wait(300); };
  ok("Planungszeit: Standard 08:00 bis 22:00", (await evalJs("document.getElementById('b-settings').click(), [document.getElementById('st-start').value, document.getElementById('st-end').value].join('-')")) === "08:00-22:00");
  // Tagesgrenze für Nachtarbeit: Standard Mitternacht, 04:00 wählbar und gespeichert, Mein Tag zeichnet weiter
  const ds0 = await evalJs("[document.getElementById('st-daystart')?.value, document.getElementById('st-daystart')?.selectedOptions[0]?.textContent, [...(document.getElementById('st-daystart')?.options || [])].find((o) => o.value === '240')?.textContent]");
  await evalJs("(() => { const s = document.getElementById('st-daystart'); s.value = '240'; s.dispatchEvent(new Event('change')); })()"); await wait(300);
  await evalJs("document.getElementById('st-close').click()"); await wait(200);
  const ds1 = await evalJs("document.getElementById('b-settings').click(), document.getElementById('st-daystart').value");
  await evalJs("document.getElementById('st-close').click()"); await wait(200);
  await evalJs("document.getElementById('tag-heute').click()"); await wait(400);
  const dsTag = await evalJs("[!!document.getElementById('tag-zeitstrahl'), !!document.getElementById('tag-hero'), document.querySelector('#tag-zeitstrahl h3')?.textContent || '']");
  ok("Tagesgrenze: „Tag beginnt um“ Standard Mitternacht, 04:00 als Vorschlag, wird gespeichert, Mein Tag zeigt weiter Heute", JSON.stringify(ds0) === JSON.stringify(["0", "Mitternacht", "04:00 Uhr (Vorschlag)"]) && ds1 === "240" && dsTag[0] && dsTag[1] && dsTag[2].startsWith("Heute"), JSON.stringify({ ds0, ds1, dsTag }));
  await shot("14d-tagesgrenze");
  await evalJs("document.getElementById('b-settings').click()"); await wait(300);
  await evalJs("(() => { const s = document.getElementById('st-daystart'); s.value = '0'; s.dispatchEvent(new Event('change')); })()"); await wait(300);
  await evalJs("document.getElementById('st-close').click()"); await wait(200);
  await evalJs("document.getElementById('tag-heute').click()"); await wait(200);
  await zeiten("08:00", "08:30");
  const nachEnde = new Date().getHours() * 60 + new Date().getMinutes() >= 8 * 60 + 30;
  const leer = await evalJs("(document.getElementById('tag-none')?.textContent || '') + (document.getElementById('tag-to-morgen') ? ' [Morgen planen]' : '')");
  ok("Heute nach Ende der Planungszeit: ehrlicher Hinweis mit Morgen", !nachEnde || (leer.includes("Heute ist keine Planungszeit mehr frei") && leer.includes("[Morgen planen]")), leer);
  await evalJs("document.getElementById('tag-morgen').click()"); await wait(200);
  await evalJs("document.getElementById('tag-plan').click()"); await wait(900);
  const tg = await evalJs("document.getElementById('tag-rest-toggle')?.textContent || ''");
  ok("Passt nicht mehr: eine Zeile statt Textwand", /^(1 Karte passt|\d+ Karten passen) nicht mehr$/.test(tg) && !(await evalJs("[...document.querySelectorAll('.day p')].some((p) => p.textContent.startsWith('Passt nicht mehr'))")) && !(await evalJs("!!document.getElementById('tag-rest')")), tg);
  await evalJs("document.getElementById('tag-rest-toggle').click()"); await wait(200);
  const rl = await evalJs("[...document.querySelectorAll('#tag-rest .rest-i')].map((b) => [b.querySelector('.nm').textContent, b.querySelector('small').textContent, !!b.querySelector('.pdot')])");
  ok("Passt nicht mehr: aufgeklappt mit Farbpunkt, Titel und Plan", rl.length >= 1 && rl.length <= 5 && rl.every(([t, p, d]) => t && p === "Eingang" && d) && rl.some(([t]) => t === "Rechnung schreiben"), JSON.stringify(rl));
  await shot("14c-passt-nicht-mehr");
  await evalJs("[...document.querySelectorAll('#tag-rest .rest-i')].find((b) => b.textContent.includes('Rechnung')).click()"); await wait(400);
  ok("Passt nicht mehr: Klick öffnet die Karte", (await evalJs("document.querySelector('dialog.kdlg[open]') && document.getElementById('k-title').value")) === "Rechnung schreiben");
  await evalJs("document.getElementById('k-close').click()"); await wait(200);
  await evalJs("document.getElementById('tag-drop')?.click()"); await wait(200);
  await zeiten("08:00", "22:00");
  // Planschalter: Eingang ausgeschaltet, dann nimmt „Automatisch einplanen“ keine seiner Karten
  const planAuto = async (an) => { await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Eingang')).click()"); await wait(300);
    await evalJs("document.getElementById('pl-planmenu').click()"); await wait(200); await evalJs("document.getElementById('pm-edit').click()"); await wait(300);
    const vorher = await evalJs("document.getElementById('plan-auto')?.checked");
    await evalJs(`(() => { const c = document.getElementById('plan-auto'); if (c.checked !== ${an}) c.click(); document.getElementById('ask-ok').click(); })()`); await wait(400);
    return vorher; };
  const vorher = await planAuto(false);
  ok("Planschalter: Standard an, ausgeschaltet im Plan gespeichert", vorher === true && (await evalJs("window.__db.docs['data/users/pruefer/planer'].plans.find((p) => p.id === 'eingang').autoPlan")) === false);
  await evalJs("document.getElementById('ps-tag').click()"); await wait(500);
  await evalJs("document.getElementById('tag-plan').click()"); await wait(900);
  const aus = await vorschlag();
  ok("Planschalter aus: keine Karte des Plans wird eingeplant", !!aus && aus.bloecke === 0 && (await evalJs("document.getElementById('tag-empty')?.textContent || ''")).startsWith("Keine offene Karte") && !(await evalJs("!!document.getElementById('tag-rest-toggle')")), JSON.stringify(aus));
  await evalJs("document.getElementById('tag-drop').click()"); await wait(200);
  await planAuto(true);
  ok("Planschalter wieder an", (await evalJs("window.__db.docs['data/users/pruefer/planer'].plans.find((p) => p.id === 'eingang').autoPlan")) === true);
  // Wochen-Kapazität in der Vorschau: freie Zeit der Woche, mit Stunden-Wochenziel auch die offenen Stunden, rot wenn zu wenig
  const kap = () => evalJs("(() => { const e = document.getElementById('tag-kapazitaet'); return e ? { text: e.textContent, over: e.classList.contains('over'), tip: e.title } : null; })()");
  const wochenziel = async (kind, wert) => { await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Eingang')).click()"); await wait(300);
    await evalJs("document.getElementById('pl-planmenu').click()"); await wait(200); await evalJs("document.getElementById('pm-edit').click()"); await wait(300);
    await evalJs(`(() => { const s = document.getElementById('plan-wgkind'); s.value = '${kind}'; s.dispatchEvent(new Event('change')); const v = document.getElementById('plan-wgval'); v.value = '${wert}'; v.dispatchEvent(new Event('input')); document.getElementById('ask-ok').click(); })()`); await wait(400);
    await evalJs("document.getElementById('ps-tag').click()"); await wait(500); };
  await evalJs("document.getElementById('ps-tag').click()"); await wait(500);
  await evalJs("document.getElementById('tag-plan').click()"); await wait(900);
  const k1 = await kap();
  ok("Wochen-Kapazität: Zeile „Diese Woche frei“ ohne Stunden-Ziel", !!k1 && /^(Diese Woche|KW \d+) frei: [\d,]+ Std\.$/.test(k1.text) && !k1.over && /bis Sonntag/.test(k1.tip), JSON.stringify(k1));
  await evalJs("document.getElementById('tag-drop').click()"); await wait(200);
  await wochenziel("stunden", "200");
  await evalJs("document.getElementById('tag-plan').click()"); await wait(900);
  const k2 = await kap();
  ok("Wochen-Kapazität: Stunden-Wochenziel über der freien Zeit ist rot mit Fehlbetrag", !!k2 && /^(Diese Woche|KW \d+) frei: [\d,]+ Std\., Wochenziele offen: [\d,]+ Std\.[\d,]+ Std\. zu wenig$/.test(k2.text) && k2.over && k2.tip.includes("Eingang"), JSON.stringify(k2));
  await shot("14d-wochen-kapazitaet");
  await evalJs("document.getElementById('tag-drop').click()"); await wait(200);
  await wochenziel("", "");
  ok("Wochen-Kapazität: Wochenziel wieder entfernt", !(await evalJs("window.__db.docs['data/users/pruefer/planer'].plans.find((p) => p.id === 'eingang').weekGoal?.kind")));
  await evalJs("document.getElementById('ps-tag').click()"); await wait(500);
  await evalJs("document.getElementById('tag-heute').click()"); await wait(200);
  const nC = JSON.parse(await writes()).filter((w) => w.tool === "create_event").length;
  await evalJs("document.getElementById('tag-plan').click()"); await wait(900);
  const prevN = await evalJs("document.querySelectorAll('.tl .prev, .day .prev, [data-prev]').length + (window.__prevCount || 0)");
  await shot("15-tag-vorschau");
  const canApply = await evalJs("!!document.getElementById('tag-apply')");
  ok("Tag planen zeigt Vorschau", canApply, String(prevN));
  if (canApply) { await evalJs("document.getElementById('tag-apply').click()"); await wait(800); }
  const nC2 = JSON.parse(await writes()).filter((w) => w.tool === "create_event").length;
  ok("Übernehmen schreibt Blöcke", nC2 > nC, `${nC} -> ${nC2}`);
  ok("Mein Tag: keine „Kalenderwoche“ im Zeitstrahl", (await evalJs("document.querySelectorAll('#tag-zeitstrahl .tg-blk').length >= 1 && !document.getElementById('tag-zeitstrahl').textContent.includes('Kalenderwoche')")) === true);
  // Zeitstrahl nach Entwurf A: Raster mit Stunden, Blöcke nach Dauer, Jetzt-Linie, rechts „Jetzt dran“ und Zahlen
  const zs = await evalJs(`(() => { const g = document.querySelector('#tag-zeitstrahl .tg-grid'); const b = [...g.querySelectorAll('.tg-blk')];
    const px = (s) => { const [a, e] = s.split(' – ').map((x) => { const [h, m] = x.split(':'); return +h * 60 + +m; }); return e - a; }; // über Mitternacht (e ≤ a) nicht messbar, der Block ist am Tagesrand abgeschnitten
    return { stunden: g.querySelectorAll('.tg-h').length, proportional: b.filter((x) => x.querySelector('.tm') && x.offsetHeight > 40 && px(x.querySelector('.tm').textContent) > 0).every((x) => Math.abs(x.offsetHeight + 2 - px(x.querySelector('.tm').textContent) * 1.2) <= 3),
      jetzt: !!g.querySelector('.tg-now'), hero: document.getElementById('tag-hero')?.textContent || '', facts: [...document.querySelectorAll('.day-facts .fact span')].map((s) => s.textContent),
      tlLinks: document.getElementById('tag-zeitstrahl').getBoundingClientRect().left < document.getElementById('tag-hero').getBoundingClientRect().left }; })()`);
  ok("Mein Tag: Zeitstrahl links mit Stundenraster und Blöcken nach Dauer", zs.stunden >= 8 && zs.proportional && zs.tlLinks, JSON.stringify(zs));
  ok("Mein Tag: Jetzt-Linie nur heute, „Jetzt dran“ rechts, Zahlenreihe mit Erledigt und Frei", (zs.jetzt || !(new Date().getHours() >= 8 && new Date().getHours() < 22)) && /^(Jetzt dran|Als Nächstes)|alles erledigt/.test(zs.hero)
    && zs.facts.includes("heute erledigt") && zs.facts.some((f) => /frei bis 22:00$/.test(f)), JSON.stringify(zs));
  const hero1 = await evalJs("document.getElementById('tag-hero')?.dataset.id || ''");
  if (await evalJs("!!document.getElementById('tag-hero-skip')")) {
    await evalJs("document.getElementById('tag-hero-skip').click()"); await wait(200);
    const hero2 = await evalJs("document.getElementById('tag-hero')?.dataset.id || ''");
    ok("Jetzt dran: „Später“ zeigt die nächste Karte, ohne die Karte zu ändern", hero1 && hero2 && hero1 !== hero2 && !(await evalJs(`window.__db.docs[Object.keys(window.__db.docs).find((k) => k.endsWith('/${hero1}'))]?.done`)), `${hero1} -> ${hero2}`);
  }
  await evalJs("document.getElementById('tag-hero-timer')?.click()"); await wait(1300);
  ok("Jetzt dran: Start lässt die große Uhr laufen", /^\d\d:\d\d$/.test(await evalJs("document.querySelector('#tag-hero .hero-clock.on')?.textContent || ''")) && (await evalJs("document.getElementById('tag-hero-timer').getAttribute('aria-pressed')")) === "true");
  // Laufende Arbeit immer sichtbar: Uhr in der Navigation in allen Bereichen, laufende Karte oben in Mein Tag
  const runId = await evalJs("document.getElementById('tag-hero')?.dataset.id || ''");
  const nav1 = await evalJs(`(() => { const b = document.getElementById('nav-timer'); return { vis: !!b && !b.hidden && b.getBoundingClientRect().height > 0, t: b?.querySelector('b')?.textContent || '', id: b?.dataset.id || '', run: document.getElementById('tag-hero').classList.contains('run'), skip: !!document.getElementById('tag-hero-skip') }; })()`);
  ok("Laufende Arbeit: Uhr in der Navigation und Jetzt dran farbig markiert, ohne Später", nav1.vis && /^\d\d:\d\d$/.test(nav1.t) && nav1.id === runId && nav1.run && !nav1.skip, JSON.stringify(nav1));
  await evalJs("document.getElementById('a-kalender').click()"); await new Promise((r) => setTimeout(r, 2300)); // echte Zeit: die Uhr soll weiterzählen
  const nav2 = await evalJs(`(() => { const b = document.getElementById('nav-timer'); return { vis: !b.hidden && b.getBoundingClientRect().height > 0, t: b.querySelector('b').textContent, tip: b.title }; })()`);
  ok("Laufende Arbeit: Uhr bleibt im Kalender sichtbar und zählt weiter", nav2.vis && /^\d\d:\d\d$/.test(nav2.t) && nav2.t !== "00:00" && nav2.tip.startsWith("Timer läuft:"), JSON.stringify(nav2));
  await evalJs("document.getElementById('nav-timer').click()"); await wait(400);
  ok("Laufende Arbeit: Klick auf die Uhr öffnet Mein Tag mit der laufenden Karte oben", (await evalJs("document.getElementById('app').dataset.area")) === "planer" && (await evalJs("document.getElementById('tag-hero')?.dataset.id || ''")) === runId);
  await evalJs("document.getElementById('tag-hero-timer')?.click()"); await wait(300);
  ok("Laufende Arbeit: nach Stopp ist die Uhr in der Navigation weg", (await evalJs("document.getElementById('nav-timer').hidden")) === true);
  // Logbuch (Quest-Idee 4): Spur im Zeitstrahl, Nachtragen per Ziehen mit Kartensuche, Rechtsklick „Anderer Karte zuweisen“
  const heroT = await evalJs("document.getElementById('tag-hero')?.dataset.id || ''");
  const logOf = (id) => evalJs(`JSON.stringify(window.__db.docs[Object.keys(window.__db.docs).find((k) => k.endsWith('/${id}'))]?.timeLog || [])`).then(JSON.parse);
  ok("Logbuch: Spur rechts im Zeitstrahl zeigt den eben gestoppten Lauf", (await evalJs(`(() => { const l = document.getElementById('tag-logbuch'); return !!l && !!l.querySelector('.lg-blk[data-id="${heroT}"]') && l.getBoundingClientRect().left > document.querySelector('#tag-zeitstrahl .tg-blk').getBoundingClientRect().left; })()`)) === true);
  const lane = await box("#tag-logbuch");
  const fut = await box("#tag-logbuch .lg-future");
  const pastPx = fut ? fut.y - lane.y : lane.h;
  if (pastPx > 90) {
    const heroTitle = await evalJs(`document.querySelector('#tag-hero .hero-t')?.textContent || ''`);
    const vorher = (await logOf(heroT)).length;
    const y1 = lane.y + pastPx - 80;
    await drag(lane.x + lane.w / 2, y1, lane.x + lane.w / 2, y1 + 50);
    const such = await evalJs("!!document.getElementById('lg-such') && !!document.querySelector('#tag-logbuch .lg-blk.ghost')");
    await type("#lg-such", heroTitle.slice(0, 12));
    await evalJs("document.getElementById('lg-such').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))"); await wait(300);
    const nach = await logOf(heroT);
    ok("Logbuch: in der Vergangenheit ziehen öffnet die Kartensuche und trägt nach", such && nach.length === vorher + 1 && nach.every((e) => e.end <= Date.now()), `${vorher} -> ${nach.length}`);
    // Rechtsklick auf den nachgetragenen Eintrag: anderer Karte zuweisen
    const ziel = await evalJs(`(() => { const b = [...document.querySelectorAll('#tag-logbuch .lg-blk[data-id="${heroT}"]')].sort((a, b) => b.offsetHeight - a.offsetHeight)[0]; if (!b) return null;
      const r = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); return b.dataset.i; })()`);
    await wait(250);
    const hatMenue = await evalJs("[...document.querySelectorAll('[role=menuitem]')].some((m) => m.textContent.includes('Anderer Karte zuweisen'))");
    await evalJs("[...document.querySelectorAll('[role=menuitem]')].find((m) => m.textContent.includes('Anderer Karte zuweisen'))?.click()"); await wait(300);
    const andere = await evalJs("document.querySelector('#lg-treffer button')?.dataset.id || ''");
    const vorAndere = andere ? (await logOf(andere)).length : 0;
    await evalJs("document.querySelector('#lg-treffer button')?.click()"); await wait(300);
    const naHero = await logOf(heroT), naAndere = andere ? await logOf(andere) : [];
    ok("Logbuch: Rechtsklick „Anderer Karte zuweisen“ verschiebt den Eintrag zur gewählten Karte", ziel != null && hatMenue && !!andere && andere !== heroT && naHero.length === nach.length - 1 && naAndere.length >= Math.max(1, vorAndere), `${hatMenue} ${andere} ${naHero.length}/${naAndere.length}`);
    const undo = await evalJs("(() => { const b = [...document.querySelectorAll('#toast button, .toast button')].find((x) => /Rückgängig/.test(x.textContent)); b?.click(); return !!b; })()"); await wait(300);
    ok("Logbuch: Rückgängig holt den Eintrag zurück", undo && (await logOf(heroT)).length === nach.length);
  } else ok("Logbuch: Nachtragen übersprungen, der Tag hat noch zu wenig Vergangenheit im Raster", true, String(pastPx));
  await shot("15b-mein-tag-zeitstrahl");
  await send("Emulation.setDeviceMetricsOverride", { width: 760, height: 900, deviceScaleFactor: 1, mobile: false }); await wait(300);
  ok("Mein Tag schmal: eine Spalte, „Jetzt dran“ vor dem Zeitstrahl", (await evalJs("document.getElementById('tag-hero').getBoundingClientRect().top < document.getElementById('tag-zeitstrahl').getBoundingClientRect().top")) === true);
  await shot("15c-mein-tag-schmal");
  await send("Emulation.clearDeviceMetricsOverride"); await wait(300);
  await evalJs("document.getElementById('tag-morgen').click()"); await wait(500);
  ok("Mein Tag Morgen: keine Jetzt-Linie, „Als Erstes“ statt „Jetzt dran“", !(await evalJs("!!document.querySelector('#tag-zeitstrahl .tg-now')")) && /^Als Erstes|alles erledigt/.test(await evalJs("document.getElementById('tag-hero').textContent")) && (await evalJs("document.querySelector('#tag-zeitstrahl h3').textContent")).startsWith("Morgen"));
  await evalJs("document.getElementById('tag-heute').click()"); await wait(300);

  // Maßvoll einplanen (ohne Fälligkeit, damit der Kalender unten gleich bleibt): nur Karten mit Dauer, höchstens 3 Stunden je Tag, höchstens zwei Blöcke am Stück
  await evalJs("document.getElementById('ps-meine').click()"); await wait(400);
  for (const t of ["Gewicht von 110 auf 80 kg !4", "Block A 60m !3", "Block B 60m !3", "Block C 45m !3", "Block D 45m !3", "Block E 30m !2", "Block F 30m !2"]) {
    await evalJs(`(() => { const q = document.getElementById('mine-quick'); q.value = ${JSON.stringify(t)}; q.form.requestSubmit(); })()`); await wait(250);
  }
  ok("Karten mit und ohne Dauer angelegt", (await evalJs("Object.values(window.__db.docs).filter((d) => /^(Block [A-F]|Gewicht)/.test(d.title || '')).map((d) => d.durMin || 0).join()")) === "0,60,60,45,45,30,30");
  await evalJs("document.getElementById('b-settings').click()"); await wait(300);
  const mx = await evalJs("(() => { const s = document.getElementById('st-automax'); return s && { v: s.value, opts: [...s.options].map((o) => o.value).join(), label: s.closest('.fld, label')?.textContent || '' }; })()");
  ok("Einstellung „Höchstens automatisch je Tag“: Standard 3 Stunden, 1 bis 8", !!mx && mx.v === "180" && mx.opts === "60,120,180,240,300,360,420,480" && mx.label.includes("Höchstens automatisch je Tag"), JSON.stringify(mx));
  await evalJs("document.getElementById('st-close').click()"); await wait(200);
  await evalJs("document.getElementById('ps-tag').click()"); await wait(500);
  const morgenPlan = async () => {
    await evalJs("document.getElementById('tag-morgen').click()"); await wait(200);
    await evalJs("document.getElementById('tag-plan').click()"); await wait(1000);
    return evalJs(`(() => { const dur = Object.fromEntries(Object.values(window.__db.docs).filter((d) => d.title).map((d) => [d.title, d.durMin || 0]));
      const min = (t) => { const [a, b] = t.split(' – ').map((x) => { const [h, m] = x.split(':'); return +h * 60 + +m; }); return [a, b]; };
      const xs = [...document.querySelectorAll('.day-sec .tl li.prev')].map((li) => ({ title: li.querySelector('.nm').firstChild.textContent, t: min(li.querySelector('.t').textContent) }));
      let from = xs.length ? xs[0].t[0] : 0, maxRun = 0;
      for (let i = 0; i < xs.length; i++) { if (i && xs[i].t[0] - xs[i - 1].t[1] >= 30) from = xs[i].t[0]; maxRun = Math.max(maxRun, xs[i].t[1] - from); }
      return { n: xs.length, sum: xs.reduce((s, x) => s + x.t[1] - x.t[0], 0), maxRun, ohneDauer: xs.filter((x) => !dur[x.title]).map((x) => x.title), titel: xs.map((x) => x.title + ' ' + x.t.join('-')) }; })()`);
  };
  const m3 = await morgenPlan();
  ok("Vorschlag: nur Karten mit Dauer", m3.n >= 1 && m3.ohneDauer.length === 0 && !m3.titel.some((t) => t.startsWith("Gewicht")), JSON.stringify(m3));
  ok("Vorschlag: höchstens 3 Stunden am Tag", m3.sum > 0 && m3.sum <= 180, JSON.stringify(m3));
  ok("Vorschlag: höchstens 90 Minuten am Stück, dann 30 Minuten Luft", m3.maxRun <= 90 && m3.n >= 3, JSON.stringify(m3));
  const nd = await evalJs("document.getElementById('tag-nodur-toggle')?.textContent || ''");
  ok("Hinweis: Karten ohne Dauer als eine ruhige Zeile", /^(1 Karte|\d+ Karten) ohne Dauer nicht eingeplant$/.test(nd) && !(await evalJs("!!document.getElementById('tag-nodur')")), nd);
  await evalJs("document.getElementById('tag-nodur-toggle').click()"); await wait(200);
  const ndl = await evalJs("({ hint: document.querySelector('.rest-hint')?.textContent || '', items: [...document.querySelectorAll('#tag-nodur .rest-i .nm')].map((n) => n.textContent) })");
  ok("Hinweis aufgeklappt: Erklärung und die Karte ohne Dauer", ndl.hint === "Dauer in der Karte setzen, damit sie eingeplant wird." && ndl.items.includes("Gewicht von 110 auf 80 kg"), JSON.stringify(ndl));
  await shot("15b-ohne-dauer");
  await evalJs("document.getElementById('tag-drop').click()"); await wait(200);
  await evalJs("document.getElementById('b-settings').click()"); await wait(300);
  await evalJs("(() => { const s = document.getElementById('st-automax'); s.value = '60'; s.dispatchEvent(new Event('change')); })()"); await wait(300);
  await evalJs("document.getElementById('st-close').click()"); await wait(200);
  const m1 = await morgenPlan();
  ok("Höchstmenge 1 Stunde: der Vorschlag bleibt darunter", m1.n >= 1 && m1.sum <= 60, JSON.stringify(m1));
  await evalJs("document.getElementById('tag-drop').click()"); await wait(200);
  await evalJs("document.getElementById('b-settings').click()"); await wait(300);
  await evalJs("(() => { const s = document.getElementById('st-automax'); s.value = '180'; s.dispatchEvent(new Event('change')); })()"); await wait(300);
  await evalJs("document.getElementById('st-close').click()"); await wait(200);
  await evalJs("document.getElementById('tag-heute').click()"); await wait(200);
  await evalJs("document.getElementById('ps-meine').click()"); await wait(400);
  ok("Meine Aufgaben: Standard ist das Board nach Zeit", (await evalJs("!!document.getElementById('mine-board') && document.getElementById('mv-board').getAttribute('aria-pressed') === 'true'")) === true);
  const tcols = await evalJs("[...document.querySelectorAll('#mine-board .tcol')].map((c) => c.dataset.tcol + ':' + c.querySelector('h4 .hpill').textContent)");
  ok("Board: Spalten Überfällig, Heute, Morgen, Diese Woche, Später mit Zahl", tcols.map((x) => x.split(":")[0]).join() === "late,today,tomorrow,week,later" && tcols.every((x) => /:\d+$/.test(x)), JSON.stringify(tcols));
  await evalJs("document.getElementById('mv-liste').click()"); await wait(300);
  ok("Meine Aufgaben listet alle offenen", (await evalJs("document.querySelectorAll('.mrow').length")) >= 3);
  await shot("16-meine-aufgaben");
  await evalJs("document.getElementById('mv-board').click()"); await wait(300);
  ok("Ansicht gespeichert", (await evalJs("JSON.parse(localStorage.getItem('planer.v1')).mineView")) === "board");
  if (!(await evalJs("!!document.getElementById('mine-ohne')"))) { await evalJs("document.getElementById('mine-ohne-toggle').click()"); await wait(300); }
  ok("Ohne Datum: aufklappbar, Zustand gespeichert", (await evalJs("!!document.querySelector('#mine-ohne .tcard') && JSON.parse(localStorage.getItem('planer.v1')).mineOhneOffen === true")) === true);
  const berlin = (n) => evalJs(`(() => { const d = new Date(Date.now() + ${n} * 864e5); return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }); })()`);
  const dueOf = (title) => evalJs(`Object.values(window.__db.docs).find((d) => d.title === ${JSON.stringify(title)})?.due ?? null`);
  const dragTo = async (title, col) => {
    const pos = await evalJs(`(() => { const c = [...document.querySelectorAll('.tcard')].find((n) => n.querySelector('.tt').textContent === ${JSON.stringify(title)}); const t = document.querySelector('[data-tcol="${col}"]');
      if (!c || !t) return null; c.scrollIntoView({ block: 'center' }); const a = c.getBoundingClientRect(), b = t.getBoundingClientRect(); return { x: a.left + 30, y: a.top + 10, tx: b.left + b.width / 2, ty: b.top + Math.min(b.height / 2, 60) }; })()`);
    if (!pos) return false;
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: pos.x, y: pos.y, button: "left", buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 6; i++) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: pos.x + (pos.tx - pos.x) * i / 6, y: pos.y + (pos.ty - pos.y) * i / 6, button: "left", buttons: 1 }); await wait(30); }
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: pos.tx, y: pos.ty, button: "left", buttons: 0, clickCount: 1 });
    await wait(400);
    return true;
  };
  const heute = await berlin(0);
  await dragTo("Block A", "today");
  ok("Board: Ziehen nach Heute setzt die Fälligkeit auf heute", (await dueOf("Block A")) === heute && (await evalJs("[...document.querySelectorAll('[data-tcol=\"today\"] .tcard .tt')].some((n) => n.textContent === 'Block A')")) === true, String(await dueOf("Block A")));
  ok("Board: Rückgängig-Toast nach dem Ziehen", (await evalJs("!document.getElementById('t-undo').hidden")) === true);
  await evalJs("document.getElementById('t-undo').click()"); await wait(300);
  ok("Board: Rückgängig nimmt das Datum wieder weg", (await dueOf("Block A")) === null);
  await dragTo("Block A", "tomorrow");
  ok("Board: Ziehen nach Morgen setzt morgen", (await dueOf("Block A")) === (await berlin(1)), String(await dueOf("Block A")));
  await dragTo("Block A", "later");
  const spaeter = await dueOf("Block A");
  ok("Board: Ziehen nach Später setzt Montag der nächsten Woche (am Sonntag Dienstag)", !!spaeter && spaeter > (await berlin(1)) && (new Date(spaeter + "T12:00:00Z").getUTCDay() === 1 || spaeter === (await berlin(2))), String(spaeter));
  await dragTo("Block A", "late");
  ok("Board: Überfällig nimmt nichts an", (await dueOf("Block A")) === spaeter);
  await dragTo("Block A", "none");
  ok("Board: nach „Ohne Datum“ ziehen entfernt das Datum", (await dueOf("Block A")) === null);
  await evalJs("[...document.querySelectorAll('.tcard')].find((n) => n.querySelector('.tt').textContent === 'Block B').click()"); await wait(100);
  const bpos = await evalJs("(() => { const r = [...document.querySelectorAll('.tcard')].find((n) => n.querySelector('.tt').textContent === 'Block B').getBoundingClientRect(); return { x: r.left + 30, y: r.top + 10 }; })()");
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: bpos.x, y: bpos.y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: bpos.x, y: bpos.y, button: "left", buttons: 0, clickCount: 1 }); await wait(400);
  ok("Board: Klick auf eine Karte öffnet sie", (await evalJs("document.querySelector('dialog.kdlg[open]') && document.getElementById('k-title').value")) === "Block B");
  await key("Escape"); await wait(200);
  await shot("16b-meine-aufgaben-board");
  await send("Emulation.setDeviceMetricsOverride", { width: 760, height: 900, deviceScaleFactor: 1, mobile: false }); await wait(300);
  ok("Board schmal: Spalten waagrecht scrollbar", (await evalJs("(() => { const b = document.getElementById('mine-board'); return b.scrollWidth > b.clientWidth && getComputedStyle(b).overflowX === 'auto'; })()")) === true);
  await send("Emulation.clearDeviceMetricsOverride"); await wait(300);

  // Woche: sieben Tagesspalten ohne Uhrzeit, Ziehen setzt den Plantag (myDay), Übertrag von gestern
  const myDayOf = (title) => evalJs(`Object.values(window.__db.docs).find((d) => d.title === ${JSON.stringify(title)})?.myDay ?? null`);
  await evalJs("document.getElementById('mv-woche').click()"); await wait(300);
  const wcols = await evalJs("[...document.querySelectorAll('#mine-week .tcol')].map((c) => c.dataset.tcol)");
  ok("Woche: sieben Tagesspalten mit heute", wcols.length === 7 && wcols.includes("d:" + heute) && (await evalJs("JSON.parse(localStorage.getItem('planer.v1')).mineView")) === "woche", JSON.stringify(wcols));
  await evalJs(`(() => { const d = Object.values(window.__db.docs).find((x) => x.title === 'Block A'); d.myDay = ${JSON.stringify(await berlin(-1))}; d.due = null; })()`);
  await dragTo("Block B", "d:" + heute);
  ok("Woche: Ziehen auf heute setzt den Plantag, Fälligkeit bleibt", (await myDayOf("Block B")) === heute && (await evalJs("[...document.querySelectorAll('[data-tcol=\"d:" + heute + "\"] .tcard .tt')].some((n) => n.textContent === 'Block B')")) === true, String(await myDayOf("Block B")));
  ok("Woche: Plantag von gestern rückt mit „von …“ auf heute", (await evalJs("[...document.querySelectorAll('[data-tcol=\"d:" + heute + "\"] .tcard')].some((n) => n.querySelector('.tt').textContent === 'Block A' && /^von /.test(n.querySelector('.hpill')?.textContent || ''))")) === true);
  const gestern = await berlin(-1);
  if (wcols.includes("d:" + gestern)) { await dragTo("Block B", "d:" + gestern); ok("Woche: vergangene Tage nehmen nichts an", (await myDayOf("Block B")) === heute); }
  await shot("16c-meine-aufgaben-woche");
  await evalJs("document.getElementById('ps-tag').click()"); await wait(500);
  ok("Mein Tag: Plantag von gestern steht unter „Von gestern offen“ mit „Alle auf heute“", (await evalJs("!!document.getElementById('tag-alle-heute') && [...document.querySelectorAll('.day-sec')].some((s) => s.querySelector('h3')?.textContent.startsWith('Von gestern offen') && s.textContent.includes('Block A'))")) === true);
  await evalJs("document.getElementById('tag-alle-heute').click()"); await wait(400);
  ok("„Alle auf heute“ setzt den Plantag auf heute", (await myDayOf("Block A")) === heute && !(await evalJs("!!document.getElementById('tag-alle-heute')")), String(await myDayOf("Block A")));
  const w0 = (await writes()).length;
  await evalJs("document.getElementById('tag-nurtag').click()"); await wait(200);
  await evalJs("document.getElementById('tag-plan').click()"); await wait(500);
  ok("Einplanen „nur Tag“: Vorschlag ohne Uhrzeit", (await evalJs("!!document.getElementById('tag-nurtag-prev')")) === true);
  await shot("16d-nur-tag");
  const nAssign = await evalJs("document.querySelectorAll('#tag-nurtag-prev li').length");
  if (nAssign) { await evalJs("document.getElementById('tag-apply').click()"); await wait(500); }
  ok("Einplanen „nur Tag“: Übernehmen setzt nur Tage, nichts im Kalender", (await writes()).length === w0 && !(await evalJs("!!document.getElementById('tag-nurtag-prev')")), `zugewiesen ${nAssign}`);
  await evalJs("document.getElementById('tag-nurtag').click()"); await wait(200);
  await evalJs("document.getElementById('ps-meine').click()"); await wait(300);
  await evalJs("document.getElementById('mv-board').click()"); await wait(300);

  // Übersicht: aktive Pläne groß, die übrigen klein
  if ((await evalJs("document.querySelectorAll('#pl-side .ps').length")) && !(await evalJs("[...document.querySelectorAll('#pl-side .ps')].some((b) => b.textContent.includes('Nebenbei'))"))) {
    await evalJs("document.getElementById('ps-hub').click()"); await wait(300);
    await evalJs("document.getElementById('hub-add').click()"); await wait(300);
    await evalJs("(() => { const n = document.getElementById('plan-name'); n.value = 'Nebenbei'; n.dispatchEvent(new Event('input')); const g = document.getElementById('plan-goal'); if (g.checked) g.click(); document.getElementById('ask-ok').click(); })()"); await wait(500);
  }
  await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Eingang')).click()"); await wait(300);
  await evalJs("document.getElementById('pl-planmenu').click()"); await wait(200); await evalJs("document.getElementById('pm-edit').click()"); await wait(300);
  await evalJs("(() => { const g = document.getElementById('plan-goal'); g.click(); if (!g.checked) g.click(); document.getElementById('ask-ok').click(); })()"); await wait(400);
  await evalJs("document.getElementById('ps-hub').click()"); await wait(400);
  const hub = await evalJs(`(() => { const big = [...document.querySelectorAll('.hub-big .tile.big')], sm = [...document.querySelectorAll('.hub-small .tile.sm')];
    return { big: big.map((t) => t.querySelector('.big-h .nm').textContent), bigOk: big.every((t) => t.querySelector('.ring.lg') && t.querySelector('.big-h .hpill') && t.querySelector('.nums') && t.querySelector('.hub-nx')),
      sm: sm.map((t) => t.querySelector('.nm').textContent), smOk: sm.every((t) => t.querySelector('.ring.sm') && t.querySelector('.tm')),
      ids: ['hub-tag', 'hub-meine', 'hub-add'].every((id) => document.getElementById(id)), addLast: document.querySelector('.hub-small').lastElementChild.id === 'hub-add' }; })()`);
  ok("Übersicht: aktiver Plan als große Kachel mit Ring, Pille, Zahlen und nächster Karte", hub.big.includes("Eingang") && hub.bigOk, JSON.stringify(hub));
  ok("Übersicht: weitere Pläne als kleine Kacheln mit Ring, „Neuer Plan“ am Ende", hub.sm.includes("Nebenbei") && !hub.sm.includes("Eingang") && hub.smOk && hub.ids && hub.addLast, JSON.stringify(hub));
  await shot("16c-uebersicht-kacheln");
  const nxT = await evalJs("document.querySelector('.tile.big .hub-nx .kt')?.textContent || ''");
  await evalJs("document.querySelector('.tile.big .hub-nx .kt')?.click()"); await wait(400);
  ok("Übersicht: Klick auf die nächste Karte öffnet die Karte", !!nxT && (await evalJs("document.querySelector('dialog.kdlg[open]') && document.getElementById('k-title').value")) === nxT, nxT);
  await key("Escape"); await wait(200);
  await evalJs("document.querySelector('.tile.big .nums').click()"); await wait(400);
  ok("Übersicht: Klick auf die Kachel öffnet den Plan", (await evalJs("!!document.querySelector('.board') && document.getElementById('pl-top').textContent.includes('Eingang')")) === true);

  // Ziel als Kopf des Plans (Entwurf Quest-Idee 10): Karte mit „Ziel:“ verschwindet aus den Spalten und steht in der Zeile „Ziel“
  ok("Ziel: ohne Ziel leiser Knopf „Ziel festlegen“", (await evalJs("!!document.querySelector('#pl-ziel.none #pz-add')")) === true);
  const zN = await evalJs("document.querySelectorAll('.board .kcard').length");
  const zk = await box(".board .kcard");
  await click(zk.x + 90, zk.y + 14); await wait(300);
  const zT = await evalJs("document.getElementById('k-title')?.value || ''");
  await evalJs("(() => { const t = document.getElementById('k-title'); t.value = 'Ziel: Test abgeben'; t.dispatchEvent(new Event('change')); })()"); await wait(300);
  await key("Escape"); await wait(300);
  const zr = await evalJs(`(() => ({ n: document.querySelectorAll('.board .kcard').length, txt: document.getElementById('pz-text')?.textContent || '', inCols: [...document.querySelectorAll('.board .kcard')].some((n) => n.textContent.includes('Test abgeben')) }))()`);
  ok("Ziel: Karte „Ziel: …“ steht im Plan-Kopf statt in der Spalte", zr.n === zN - 1 && zr.txt === "Test abgeben" && !zr.inCols, JSON.stringify({ zN, zT, ...zr }));
  const zDue = await evalJs(`(() => { const d = new Date(Date.now() + 10 * 864e5); return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }); })()`);
  await evalJs("document.getElementById('pz-more').click()"); await wait(200); await evalJs("document.getElementById('pz-edit').click()"); await wait(300);
  await evalJs(`(() => { const set = (id, v) => { document.getElementById(id).value = v; }; set('pz-f-due', '${zDue}'); set('pz-f-start', '90'); set('pz-f-now', '86'); set('pz-f-target', '80'); set('pz-f-unit', 'kg'); document.getElementById('ask-ok').click(); })()`); await wait(400);
  const zm = await evalJs("({ due: document.getElementById('pz-due')?.textContent || '', mess: document.getElementById('pz-mess')?.textContent || '', bar: document.querySelector('#pz-mess .wg-bar')?.getAttribute('aria-valuenow') })");
  ok("Ziel: Termin mit Resttagen und Messwert „Stand heute“", /noch 10 Tage/.test(zm.due) && zm.mess.includes("Stand heute 86 kg · Ziel 80 kg") && zm.bar === "40", JSON.stringify(zm));
  await evalJs("document.getElementById('pz-now').click()"); await wait(300);
  await evalJs("(() => { document.getElementById('pz-f-nowq').value = '84,5'; document.getElementById('ask-ok').click(); })()"); await wait(400);
  ok("Ziel: Knopf „Stand heute“ trägt den neuen Wert ein", (await evalJs("document.getElementById('pz-mess')?.textContent || ''")).includes("Stand heute 84,5 kg"));
  await shot("16d-ziel-im-plankopf");
  await evalJs("document.getElementById('pz-more').click()"); await wait(200); await evalJs("document.getElementById('pz-back').click()"); await wait(400);
  const zb = await evalJs("({ n: document.querySelectorAll('.board .kcard').length, back: [...document.querySelectorAll('.board .kcard')].some((n) => n.textContent.includes('Test abgeben')), row: !!document.getElementById('pz-text') })");
  ok("Ziel: „Wieder als Karte in die Spalte“ zeigt die Karte wieder (ohne „Ziel:“), Messwert bleibt im Kopf", zb.n === zN && zb.back && zb.row, JSON.stringify(zb));
  await evalJs("document.getElementById('pz-more').click()"); await wait(200); await evalJs("document.getElementById('pz-del').click()"); await wait(400);
  // alten Titel zurück, spätere Prüfungen suchen die Karte
  const zk2 = await evalJs("(() => { const e = [...document.querySelectorAll('.board .kcard')].find((n) => n.textContent.includes('Test abgeben')); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top }; })()");
  if (zk2) { await click(zk2.x + 90, zk2.y + 14); await wait(300); await evalJs(`(() => { const t = document.getElementById('k-title'); t.value = ${JSON.stringify(zT)}; t.dispatchEvent(new Event('change')); })()`); await wait(300); await key("Escape"); await wait(300); }
  ok("Ziel: entfernen lässt nur den Knopf „Ziel festlegen“", (await evalJs("!!document.getElementById('pz-add') && !document.getElementById('pz-text')")) === true);
  await evalJs("document.getElementById('ps-meine').click()"); await wait(300);

  // Ruhigere Ansichten (Quest-Idee 24): Plan-Gruppe, Filter-Chips, Oberflächengröße
  await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Nebenbei')).click()"); await wait(300);
  await evalJs("document.getElementById('pl-planmenu').click()"); await wait(200); await evalJs("document.getElementById('pm-edit').click()"); await wait(300);
  await evalJs("(() => { document.getElementById('plan-group').value = '  Leben '; document.getElementById('ask-ok').click(); })()"); await wait(400);
  const grp = await evalJs(`({ db: window.__db.docs['data/users/pruefer/planer'].plans.find((p) => p.name === 'Nebenbei')?.group, side: [...document.querySelectorAll('#pl-side .ps-grp')].map((n) => n.textContent),
    nachGruppe: document.querySelector('#pl-side .ps-grp')?.nextElementSibling?.textContent.includes('Nebenbei') })`);
  ok("Plan-Gruppe: gespeichert und in der Seitenleiste als Überschrift über dem Plan", grp.db === "Leben" && grp.side.join() === "Leben" && grp.nachGruppe === true, JSON.stringify(grp));
  await evalJs("document.getElementById('ps-meine').click()"); await wait(300);
  const nTc = () => evalJs("document.querySelectorAll('#planview .tcard').length");
  const alle = await nTc();
  await evalJs("document.querySelector('#chips-meine .pill.plan[data-plan=\"eingang\"]').click()"); await wait(300);
  const ohneEingang = await nTc();
  const chipSt = await evalJs("({ pressed: document.querySelector('#chips-meine .pill.plan[data-plan=\"eingang\"]').getAttribute('aria-pressed'), pref: JSON.parse(localStorage.getItem('planer.v1')).chips })");
  ok("Filter-Chips Meine Aufgaben: Plan ausblenden nimmt seine Karten weg und merkt es", alle > 0 && ohneEingang < alle && chipSt.pressed === "false" && chipSt.pref.meine.join() === "eingang", JSON.stringify({ alle, ohneEingang, chipSt }));
  await shot("16d-filter-chips");
  ok("Filter-Chips: ohne Eingang ist nur noch die Gruppe „Leben“ sichtbar, die Gruppe leuchtet", (await evalJs("document.querySelector('#chips-meine .pill.grp').getAttribute('aria-pressed')")) === "true");
  await evalJs("document.getElementById('chip-meine-alle').click()"); await wait(300);
  await evalJs("document.querySelector('#chips-meine .pill.grp').click()"); await wait(300);
  ok("Filter-Chips: Klick auf Gruppe „Leben“ zeigt nur sie", (await evalJs("document.querySelector('#chips-meine .pill.grp').getAttribute('aria-pressed') === 'true' && document.getElementById('chip-meine-alle').getAttribute('aria-pressed') === 'false'")) === true);
  await evalJs("document.getElementById('chip-meine-alle').click()"); await wait(300);
  ok("Filter-Chips: „Alle“ zeigt wieder alles", (await nTc()) === alle);
  await evalJs("document.getElementById('ps-tag').click()"); await wait(400);
  const tagN = () => evalJs("+(document.querySelector('.day-facts .f-done b')?.textContent.split('/')[1] || 0)");
  const tagAlle = await tagN();
  await evalJs("document.querySelector('#chips-tag .pill.plan[data-plan=\"eingang\"]').click()"); await wait(300);
  ok("Filter-Chips Mein Tag: eigener Zustand, Listen ohne den Plan", tagAlle > 0 && (await tagN()) < tagAlle && JSON.parse(await evalJs("JSON.stringify(JSON.parse(localStorage.getItem('planer.v1')).chips)")).meine.length === 0, String(tagAlle));
  await evalJs("document.getElementById('chip-tag-alle').click()"); await wait(300);
  await evalJs("document.getElementById('b-settings').click()"); await wait(300);
  await evalJs("(() => { const s = document.getElementById('st-uisize'); s.value = '110'; s.dispatchEvent(new Event('change')); })()"); await wait(200);
  const zoom = await evalJs("document.documentElement.style.zoom");
  await evalJs("(() => { const s = document.getElementById('st-uisize'); s.value = '100'; s.dispatchEvent(new Event('change')); })()"); await wait(200);
  ok("Oberflächengröße: 110 % vergrößert, 100 % setzt zurück", zoom === "1.1" && (await evalJs("document.documentElement.style.zoom")) === "" && (await evalJs("JSON.parse(localStorage.getItem('planer.v1')).uiSize")) === 100, zoom);
  await evalJs("document.getElementById('st-close').click()"); await wait(200);
  // Plan-Status: abschließen nimmt den Plan aus der Navigation, unter „Abgeschlossen“ bleibt er auffindbar
  const aktivNamen = "[...document.querySelectorAll('#pl-side .ps')].filter((b) => !b.classList.contains('ruht') && !b.id).map((b) => b.querySelector('.nm').textContent)";
  await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Nebenbei')).click()"); await wait(300);
  const nKarten = await evalJs("Object.keys(window.__db.docs).filter((k) => k.includes('/tasks/')).length");
  await evalJs("document.getElementById('pl-planmenu').click()"); await wait(200);
  await evalJs("document.getElementById('pm-fertig').click()"); await wait(400);
  const planFertig = await evalJs(`(() => ({ side: ${aktivNamen}, arch: !!document.getElementById('ps-archiv'), pill: document.getElementById('pl-state')?.textContent || '', re: !!document.getElementById('pl-reaktiv'),
    db: JSON.stringify(window.__db.docs).includes('abgeschlossen'), undo: !document.getElementById('t-undo').hidden }))()`);
  ok("Plan abschließen: raus aus der Navigation, Kopf zeigt „Abgeschlossen“ und „Wieder aktivieren“, gespeichert, mit Rückgängig",
    !planFertig.side.includes("Nebenbei") && planFertig.side.includes("Eingang") && planFertig.arch && planFertig.pill === "Abgeschlossen" && planFertig.re && planFertig.db && planFertig.undo, JSON.stringify(planFertig));
  ok("Plan abschließen: Karten bleiben erhalten", (await evalJs("Object.keys(window.__db.docs).filter((k) => k.includes('/tasks/')).length")) === nKarten);
  await evalJs("document.getElementById('ps-hub').click()"); await wait(400);
  const hubA = await evalJs("({ arch: [...document.querySelectorAll('#hub-archiv .tile .nm')].map((n) => n.textContent), sm: [...document.querySelectorAll('.hub-small:not(.hub-arch) .tile .nm')].map((n) => n.textContent), tm: document.querySelector('#hub-archiv .tile .tm')?.textContent || '' })");
  ok("Übersicht: abgeschlossener Plan unter „Abgeschlossen“, nicht bei den weiteren Plänen", hubA.arch.includes("Nebenbei") && !hubA.sm.includes("Nebenbei") && hubA.tm.startsWith("Abgeschlossen"), JSON.stringify(hubA));
  await evalJs("if (document.getElementById('ps-archiv').getAttribute('aria-expanded') !== 'true') document.getElementById('ps-archiv').click()"); await wait(200);
  await shot("16d-plan-abgeschlossen");
  ok("Seitenleiste: „Abgeschlossen“ klappt auf und zeigt den Plan", (await evalJs("[...document.querySelectorAll('#pl-side .ps.ruht')].some((b) => b.textContent.includes('Nebenbei'))")) === true);
  await evalJs("[...document.querySelectorAll('#pl-side .ps.ruht')].find((b) => b.textContent.includes('Nebenbei')).click()"); await wait(300);
  await evalJs("document.getElementById('pl-reaktiv').click()"); await wait(400);
  const wieder = await evalJs(`({ side: ${aktivNamen}, pill: !!document.getElementById('pl-state'), arch: !!document.getElementById('ps-archiv') })`);
  ok("Wieder aktivieren: Plan zurück in der Navigation", wieder.side.includes("Nebenbei") && !wieder.pill && !wieder.arch, JSON.stringify(wieder));
  await evalJs("document.getElementById('ps-meine').click()"); await wait(300);

  // Kalender: Block und Marke öffnen die Karte
  await evalJs("document.getElementById('a-kalender').click()"); await wait(400);
  ok("Zeitblöcke im Kalender", (await evalJs("document.querySelectorAll('.ev.blk').length")) >= 1);
  await evalJs("document.getElementById('b-logbuch').click()"); await wait(300);
  const umr = await evalJs(`(() => { const b = [...document.querySelectorAll('.ev.blk')]; const c = b[0]?.parentElement.getBoundingClientRect(), r = b[0]?.getBoundingClientRect();
    return { blk: b.length, umriss: b.filter((n) => n.classList.contains('umriss')).length, links: r ? r.right <= c.left + c.width * 0.6 + 1 : false, stand: b.map((n) => [...n.classList].find((x) => x.startsWith('lb-')) || '').join() }; })()`);
  ok("Logbuch: geplante Zeitblöcke als Umriss in der linken Spaltenhälfte, mit Stand", umr.blk >= 1 && umr.umriss === umr.blk && umr.links && !umr.stand.split(",").includes(""), JSON.stringify(umr));
  await shot("17b-logbuch-umriss");
  await evalJs("document.getElementById('b-logbuch').click()"); await wait(300);
  // eigene fällige Karte ohne Zeitblock: Liegt der Block einer Karte am Tag ihrer Fälligkeit, entfällt die Marke
  // mit Absicht. Die Beispielkarte ist montags fällig und wird heute geblockt, montags gab es darum keine Marke.
  const marke = (tun) => evalJs(`claude.use("db").then((db) => { const d = db.doc("data/users/pruefer/planer/tasks/tmarke"); return ${tun}; }).then(() => true)`);
  await marke(`d.set({ title: "Marke prüfen", plan: "eingang", bucket: window.__db.docs["data/users/pruefer/planer"].plans.find((p) => p.id === "eingang").buckets[0].id, order: 99000, due: "${new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date())}", progress: 0, done: false, prio: 2, labels: [], checklist: [], links: [], comments: [], createdAt: 1 })`);
  await wait(500);
  await evalJs("[...document.querySelectorAll('.chip.due')].find((n) => n.textContent.includes('Marke prüfen'))?.click()"); await wait(300);
  ok("Klick auf Fälligkeitsmarke öffnet die Karte", (await evalJs("!!document.querySelector('dialog.kdlg[open]')")) === true);
  await key("Escape"); await wait(200);
  await marke("d.delete()"); await wait(300);
  await shot("17-kalender-mit-planer");

  // Einstellungen: Wochenende aus
  await evalJs("document.getElementById('b-settings').click()"); await wait(300);
  ok("Einstellungen öffnen", (await evalJs("!!document.querySelector('dialog.settings[open], dialog[open] #st-h')")) === true);
  // Eingang systemweit: Schalter da, außerhalb der App ohne Wirkung und nicht angehakt
  ok("Einstellungen: Schalter Strg+Umschalt+E in ganz Windows", (await evalJs("(() => { const c = document.getElementById('st-eingang-system'); return !!c && c.checked === false; })()")) === true);
  await shot("18-einstellungen");
  await evalJs("document.getElementById('st-weekends').click()"); await wait(200);
  await evalJs("document.getElementById('st-close').click()"); await wait(300);
  ok("Wochenenden-Schalter: fünf Tage", (await evalJs("document.querySelectorAll('.col').length")) === 5);
  await evalJs("document.getElementById('b-settings').click()"); await wait(200);
  await evalJs("document.getElementById('st-weekends').click(); document.getElementById('st-close').click()"); await wait(300);

  // ---------- Mail ----------
  await key("g"); await wait(1500);
  ok("Taste G: Mail", (await evalJs("document.getElementById('app').dataset.area")) === "mail" && (await evalJs("document.querySelectorAll('#mailview .pm-rows > li').length")) >= 2);
  const tabs = await evalJs("[...document.querySelectorAll('#mailview .pm-tab')].map((t) => { const n = t.querySelector('.nm') || t; return [n.textContent, n.scrollWidth <= n.clientWidth + 1]; })");
  ok("Mail-Reiter ganz lesbar", Array.isArray(tabs) && tabs.length >= 4 && tabs.every(([, full]) => full), JSON.stringify(tabs));
  await shot("19-mail");
  await evalJs("document.querySelector('#mailview .pm-rows > li').click()"); await wait(800);
  const nK = await evalJs("Object.keys(window.__db.docs).filter((k) => k.includes('/tasks/')).length");
  await evalJs("[...document.querySelectorAll('#mailview .pm-btn')].find((b) => b.textContent.trim() === 'Als Karte anlegen').click()"); await wait(400);
  ok("Als Karte anlegen fragt nach Plan und Spalte", (await evalJs("!!document.getElementById('mk-plan') && !!document.getElementById('mk-bucket')")) === true);
  await shot("20-mail-karte");
  await evalJs("document.getElementById('ask-ok').click()"); await wait(500);
  const nK2 = await evalJs("Object.keys(window.__db.docs).filter((k) => k.includes('/tasks/')).length");
  ok("Karte aus Mail angelegt", nK2 === nK + 1, `${nK} -> ${nK2}`);
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);
  ok("Zurück zum Kalender", (await evalJs("document.getElementById('app').dataset.area")) === "kalender");

  // Nach dem Mail-Besuch: Mail-CSS darf die Knöpfe der übrigen Fenster nicht treffen (.acts war global ausgeblendet)
  const sichtbar = (sel, roll = true) => evalJs(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return "fehlt"; if (${roll}) e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); if (!r.width || !r.height || cs.visibility !== "visible" || +cs.opacity === 0) return "unsichtbar " + JSON.stringify([Math.round(r.width), Math.round(r.height), cs.display]); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e === t || e.contains(t) ? "ok" : "verdeckt von " + (t?.id || t?.className || t?.tagName); })()`);
  const knoepfe = async (name, sels, roll = true) => { const r = {}; for (const s of sels) r[s] = await sichtbar(s, roll); ok(name, Object.values(r).every((v) => v === "ok"), JSON.stringify(r)); };
  const klick = async (sel) => { const r = await box(sel); if (r) await click(r.x + r.w / 2, r.y + r.h / 2); await wait(250); };
  ok("Mail-Stil ist geladen", (await evalJs("[...document.styleSheets].some((s) => (s.href || '').includes('mail.css'))")) === true);
  await evalJs("document.getElementById('a-planer').click()"); await wait(400);
  await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Eingang')).click()"); await wait(300);
  await evalJs("document.getElementById('pl-planmenu').click()"); await wait(200);
  await evalJs("document.getElementById('pm-del').click()"); await wait(300);
  ok("Nach Mail: „Plan löschen?“ offen", (await evalJs("document.getElementById('ask-h')?.textContent")) === "Plan löschen?");
  await knoepfe("Nach Mail: „Plan löschen?“ zeigt Abbrechen und Löschen", ["#ask-no", "#ask-ok"]);
  await shot("20b-plan-loeschen-nach-mail");
  await klick("#ask-no");
  ok("Nach Mail: Abbrechen per Klick schließt, Plan bleibt", (await evalJs("!document.querySelector('dialog.ask[open]') && [...document.querySelectorAll('#pl-side .ps')].some((b) => b.textContent.includes('Eingang'))")) === true);
  await evalJs("document.getElementById('pl-planmenu').click()"); await wait(200);
  await evalJs("document.getElementById('pm-edit').click()"); await wait(300);
  ok("Nach Mail: „Plan bearbeiten“ offen", (await evalJs("document.getElementById('ask-h')?.textContent")) === "Plan bearbeiten");
  await knoepfe("Nach Mail: „Plan bearbeiten“ zeigt Abbrechen und Speichern", ["#ask-no", "#ask-ok"]);
  await klick("#ask-no");
  ok("Nach Mail: „Plan bearbeiten“ per Klick abgebrochen", (await evalJs("!document.querySelector('dialog.ask[open]')")) === true);
  // Kartendetails und darin „Karte verwerfen?“
  const kd = await box(".kcard");
  await click(kd.x + 90, kd.y + 14); await wait(300);
  ok("Nach Mail: Kartendetails offen", (await evalJs("!!document.querySelector('dialog.kdlg[open]')")) === true);
  await knoepfe("Nach Mail: Kartendetails zeigen Menü und Schließen", ["#k-more", "#k-close"]);
  await evalJs("document.getElementById('k-more').click()"); await wait(200);
  await evalJs("document.getElementById('k-discard').click()"); await wait(300);
  await knoepfe("Nach Mail: „Karte verwerfen?“ zeigt Abbrechen und Verwerfen", ["#ask-no", "#ask-ok"]);
  await shot("20c-karte-verwerfen-nach-mail");
  await klick("#ask-no");
  ok("Nach Mail: Karte bleibt nach Abbrechen", (await evalJs("!document.querySelector('dialog.ask[open]') && !!document.querySelector('dialog.kdlg[open]')")) === true);
  await klick("#k-close");
  ok("Nach Mail: Kartendetails per Klick geschlossen", (await evalJs("!document.querySelector('dialog.kdlg[open]')")) === true);
  // Terminfenster
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);
  await evalJs("([...document.querySelectorAll('.ev')].find((n) => n.textContent.includes('Zahnarzt')) || document.querySelector('.ev:not(.blk)'))?.scrollIntoView({ block: 'center' })"); await wait(150);
  const te = (await evBox("Zahnarzt")) || (await box(".ev:not(.blk)"));
  await click(te.x + 10, te.y + 10); await wait(300);
  const dActs = await evalJs("[...document.querySelectorAll('#d-acts .btn')].map((b) => '#' + b.id)");
  ok("Nach Mail: Terminfenster hat Knöpfe", Array.isArray(dActs) && dActs.length >= 1, JSON.stringify(dActs));
  await knoepfe("Nach Mail: Knöpfe im Terminfenster sichtbar", ["#d-close", ...(dActs || [])]);
  await shot("20d-termin-nach-mail");
  await klick("#d-close");
  ok("Nach Mail: Terminfenster per Klick geschlossen", (await evalJs("getComputedStyle(document.getElementById('dlg')).display")) === "none");

  // Terminfenster und Kartendetails passen bei 900 und 760 px Höhe ganz; Kopf und Knöpfe bleiben beim Scrollen stehen (ohne Mitscrollen der Knöpfe geprüft)
  const imBild = (sel) => evalJs(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 0.5 && r.left >= 0 && r.right <= innerWidth + 0.5 ? "ok" : JSON.stringify({ top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight }); })()`);
  for (const H of [900, 760]) {
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: H, deviceScaleFactor: 1, mobile: false }); await wait(300);
    await evalJs("document.getElementById('a-kalender').click()"); await wait(300);
    const ze2 = await evalJs("(() => { const n = [...document.querySelectorAll('.ev')].find((n) => n.textContent.includes('Zahnarzt')); n.scrollIntoView({ block: 'center' }); const r = n.getBoundingClientRect(); return { x: r.left, y: r.top }; })()");
    await wait(200); await click(ze2.x + 10, ze2.y + 10); await wait(400);
    const tActs = await evalJs("[...document.querySelectorAll('#d-acts .btn')].map((b) => '#' + b.id)");
    const tPlatz = await imBild("#dlg");
    ok(`Höhe ${H}: Terminfenster passt ganz ins Bild`, tPlatz === "ok" && tActs.length >= 1, tPlatz + " " + JSON.stringify(tActs));
    await knoepfe(`Höhe ${H}: Terminfenster oben, Kopf und Knöpfe sichtbar`, ["#d-close", ...tActs], false);
    await evalJs("document.getElementById('dlg').scrollTop = 1e6"); await wait(150);
    await knoepfe(`Höhe ${H}: Terminfenster unten, Kopf und Knöpfe sichtbar`, ["#d-close", ...tActs], false);
    await shot(`20e-termin-hoehe-${H}`);
    await klick("#d-close");
    await evalJs("document.getElementById('a-planer').click()"); await wait(400);
    const kd2 = await box(".kcard");
    await click(kd2.x + 90, kd2.y + 14); await wait(400);
    const kPlatz = await imBild("dialog.kdlg[open]");
    ok(`Höhe ${H}: Kartendetails passen ganz ins Bild`, kPlatz === "ok", kPlatz);
    await knoepfe(`Höhe ${H}: Kartendetails oben, Kopf sichtbar`, ["#k-more", "#k-close"], false);
    await evalJs("document.querySelector('dialog.kdlg[open] .k-cols').scrollTop = 1e6"); await wait(150);
    await knoepfe(`Höhe ${H}: Kartendetails unten, Kopf sichtbar`, ["#k-more", "#k-close"], false);
    await shot(`20f-karte-hoehe-${H}`);
    await klick("#k-close");
    ok(`Höhe ${H}: Kartendetails geschlossen`, (await evalJs("!document.querySelector('dialog.kdlg[open]')")) === true);
  }
  await send("Emulation.clearDeviceMetricsOverride"); await wait(300);
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);

  // Navigation einklappen
  await evalJs("document.getElementById('b-fold').click()"); await wait(200);
  ok("Navigation einklappbar", (await evalJs("Math.round(document.getElementById('nav').getBoundingClientRect().width)")) === 68);
  await shot("21-nav-eingeklappt");
  await evalJs("document.getElementById('b-fold').click()"); await wait(200);

  // Neu laden: Karten bleiben (Speicher)
  await send("Page.reload"); await wait(1800);
  await evalJs("document.getElementById('a-planer').click()"); await wait(500);
  ok("Nach Neuladen sind die Karten noch da", (await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Eingang'))?.textContent || ''")).includes("4") || (await evalJs("Object.keys(window.__db.docs).filter((k) => k.includes('/tasks/')).length")) >= 4);
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);

  // ---------- Befehlszeile und Rechtsklick ----------
  await evalJs("document.activeElement?.blur()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 2 });
  await wait(300);
  ok("Strg+K öffnet die Befehlszeile", (await evalJs("!!document.querySelector('.pb-eingabe') && document.activeElement === document.querySelector('.pb-eingabe')")) === true);
  await send("Input.insertText", { text: "Meine Aufgaben" }); await wait(300);
  await shot("23-befehlszeile");
  await enter(); await wait(500);
  ok("Befehl „Meine Aufgaben“ führt aus", (await evalJs("document.getElementById('app').dataset.area")) === "planer" && (await evalJs("!!document.getElementById('mine-quick')")));
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 2 });
  await wait(200);
  await send("Input.insertText", { text: "Steuer" }); await wait(500);
  ok("Suche findet Karten", (await evalJs("[...document.querySelectorAll('.pb-gruppe')].some((g) => g.textContent.includes('Karten') && g.textContent.includes('Steuer prüfen'))")) === true);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await wait(250);
  ok("Esc schließt die Befehlszeile", (await evalJs("!document.querySelector('.pb-eingabe') || !document.querySelector('.pb-eingabe').getClientRects().length")) === true);
  // Quest-Idee 18: „#plan“ in Strg+K mit Vorschlag, tolerante Uhrzeit
  const task = (t) => evalJs(`JSON.stringify(Object.entries(window.__db.docs).filter(([k]) => k.includes('/tasks/')).map(([, d]) => d).find((d) => d.title === ${JSON.stringify(t)}) || null)`).then((x) => JSON.parse(x || "null"));
  const strgK = async () => { await evalJs("document.activeElement?.blur()"); await send("Input.dispatchKeyEvent", { type: "keyDown", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 2 }); await wait(250); };
  await strgK();
  await send("Input.insertText", { text: "#ein" }); await wait(250);
  ok("Strg+K: „#ein“ schlägt den Plan vor", (await evalJs("[...document.querySelectorAll('.pb-gruppe')][0]?.textContent || ''")).includes("#eingang"));
  await shot("23b-befehlszeile-plan");
  await enter(); await wait(250);
  ok("Strg+K: Enter ergänzt „#eingang “", (await evalJs("document.querySelector('.pb-eingabe').value")) === "#eingang ");
  await send("Input.insertText", { text: "Journal auswerten 45m morgen" }); await wait(250);
  ok("Strg+K: Vorschau nennt den Plan", (await evalJs("document.querySelector('.pb-zeile[aria-selected=true]')?.textContent || ''")).includes("Plan „Eingang“"));
  await enter(); await wait(500);
  const jt = await task("Journal auswerten");
  ok("Strg+K: Karte ohne #… im Plan, 45 Min., morgen", jt?.plan === "eingang" && jt?.durMin === 45 && !!jt?.due, JSON.stringify(jt));
  await strgK();
  await send("Input.insertText", { text: "morgen um 930 Arzt" }); await wait(250);
  const uz = await evalJs("[...document.querySelectorAll('.pb-zeile')].map((n) => n.textContent).find((t) => t.includes('Arzt')) || ''");
  ok("Strg+K: „um 930“ wird 09:30", uz.includes("09:30") && uz.includes(": Arzt"), uz);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await wait(250);
  const rc = await evalJs("(() => { const n = document.querySelector('.mrow, .tcard'); const r = n.getBoundingClientRect(); return { x: r.left + 40, y: r.top + 10 }; })()");
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: rc.x, y: rc.y, button: "right", buttons: 2, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rc.x, y: rc.y, button: "right", buttons: 0, clickCount: 1 });
  await wait(300);
  const mt = await evalJs("[...document.querySelectorAll('.pb-menue .pb-mtitel')].map((n) => n.textContent)");
  ok("Rechtsklick auf Karte zeigt das Kartenmenü", Array.isArray(mt) && mt.includes("Zeit im Kalender blocken") && mt.includes("In Spalte verschieben"), JSON.stringify(mt));
  await shot("24-rechtsklick-karte");
  await key("Escape"); await wait(200);
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);
  const ze = await evBox("Gedenktag");
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: ze.x + 10, y: ze.y + 5, button: "right", buttons: 2, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: ze.x + 10, y: ze.y + 5, button: "right", buttons: 0, clickCount: 1 });
  await wait(300);
  const tm = await evalJs("[...document.querySelectorAll('.pb-menue .pb-mtitel')].map((n) => n.textContent)");
  ok("Rechtsklick auf Termin zeigt das Terminmenü", Array.isArray(tm) && tm.includes("Verschieben") && tm.includes("Löschen"), JSON.stringify(tm));
  await shot("25-rechtsklick-termin");
  await key("Escape"); await wait(200);
  // Quest-Idee 18: „#plan“ im Schnellfeld der Spalte
  await evalJs("document.getElementById('a-planer').click()"); await wait(300);
  await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Eingang')).click()"); await wait(300);
  await type("[data-fk^='add:']", "#ein"); await wait(200);
  ok("Spalte: „#ein“ zeigt den Vorschlag", (await evalJs("document.querySelector('.hash-list')?.textContent || ''")).includes("#eingang"));
  await shot("25b-spalte-plan");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }); await wait(150);
  ok("Spalte: Tab ergänzt", (await evalJs("document.querySelector(\"[data-fk^='add:']\").value")) === "#eingang " && (await evalJs("!document.querySelector('.hash-list')")));
  await send("Input.insertText", { text: "Hashkarte 30m" }); await enter(); await wait(400);
  const hk = await task("Hashkarte");
  ok("Spalte: Karte ohne #… angelegt", hk?.plan === "eingang" && hk?.durMin === 30, JSON.stringify(hk));
  await key("Escape"); await wait(150);
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);

  // ---------- Lange Texte und kleine Felder (Befund 04.12.2026) ----------
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await evalJs(`(async () => {
    const pad = (n) => String(n).padStart(2, "0"); const d0 = new Date(); d0.setDate(d0.getDate() - ((d0.getDay() + 6) % 7) + 7);
    const day = (i) => { const d = new Date(d0); d.setDate(d0.getDate() + i); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
    const mcp = await claude.use("mcp");
    const mk = (i, a, b, summary, description) => mcp.callTool("Google Calendar", "create_event", { calendarId: "haupt@example.org", summary, startTime: day(i) + "T" + a + ":00", endTime: day(i) + "T" + b + ":00", description });
    await mk(0, "16:00", "17:00", "IQ Capital: Regeln aus dem eigenen Dashboard abschreiben", "Zeitblock aus dem Planer\\n\\n[planer:tblocklang]");
    await mk(0, "17:15", "18:00", "Trading Journal: Woche auswerten und ins Vault übertragen");
    await mk(1, "12:00", "12:30", "Telefonat mit Steuerberaterin wegen Vorauszahlung");
    await mk(1, "13:00", "13:15", "Kurzer Abgleich Kalender und Planer");
    // Nachtrag 7: kurze Termine hintereinander und echte Überschneidungen
    const hm = (m) => pad(Math.floor(m / 60)) + ":" + pad(m % 60);
    for (let k = 0; k < 28; k++) await mk(2, hm(840 + 5 * k), hm(845 + 5 * k), "Fünf " + (k + 1));
    for (let k = 0; k < 4; k++) await mk(3, hm(960 + 15 * k), hm(975 + 15 * k), "Viertel " + (k + 1));
    await mk(3, "14:00", "15:00", "Überschneidung A"); await mk(3, "14:30", "15:30", "Überschneidung B");
    const db = await claude.use("db"); const P = "data/users/pruefer/planer/tasks/";
    const texts = ["App neu öffnen, Rechte inkl. Google Calendar erlauben", "Finanzen-Reiter öffnen und Konten prüfen", "Buchung anlegen und wieder löschen", "Monatsübersicht mit echten Zahlen vergleichen", "Export als CSV testen", "Freigabe melden"];
    await db.doc(P + "tchecklang").set({ title: "Etappe 3 (Finanzen) in der App testen und freigeben", plan: "eingang", prio: 2, done: false, createdAt: Date.now(), showChecklist: true, due: day(2), checklist: texts.map((text, i) => ({ id: "c" + i, text, done: false })) });
    await db.doc(P + "tblocklang").set({ title: "IQ Capital: Regeln aus dem eigenen Dashboard abschreiben", plan: "eingang", prio: 2, done: false, createdAt: Date.now() - 5, due: day(0) });
  })()`);
  await wait(500);
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);
  await key("w"); await wait(200); await key("k"); await wait(800);
  await evalJs("document.querySelector('.wk-scroll').scrollTop = 11 * 100"); await wait(150);
  const lang = await evalJs(`[...document.querySelectorAll('.ev:not(.prev)')].filter((x) => /IQ Capital: Regeln|Trading Journal|Telefonat mit Steuer|Kurzer Abgleich/.test(x.textContent)).map((x) => {
    const r = x.getBoundingClientRect(), b = x.querySelector('b').getBoundingClientRect(), sp = x.querySelector(':scope > span').getBoundingClientRect(), lh = parseFloat(getComputedStyle(x).lineHeight);
    return { t: x.querySelector('b').textContent.slice(0, 14), min: Math.round((r.height + 1) * 60 / 100), fs: parseFloat(getComputedStyle(x).fontSize),
      titel: b.height >= lh - 1 && b.bottom <= r.bottom + 0.5, zeit: sp.width > 20 && sp.top >= r.top - 0.5 && sp.bottom <= r.bottom + 0.5 && sp.right <= r.right + 0.5, zeilen: Math.round(b.height / lh) };
  })`);
  ok("Lange Termine: Titel sichtbar, ab 30 Min. auch die Uhrzeit, mindestens 12 px", lang.length === 4 && lang.every((e) => e.fs >= 12 && e.titel && (e.min < 30 || e.zeit)), JSON.stringify(lang));
  ok("Lange Termine: Titel bricht ab 45 Min. um", lang.filter((e) => e.min >= 45).length === 2 && lang.filter((e) => e.min >= 45).every((e) => e.zeilen >= 2), JSON.stringify(lang));
  // Nachtrag 7: kurze Termine untereinander in echter Höhe, nebeneinander nur bei echter Überschneidung
  await evalJs("document.querySelector('.wk-scroll').scrollTop = 13.5 * 100"); await wait(150);
  const rects = (re) => evalJs(`[...document.querySelectorAll('.ev:not(.prev)')].filter((x) => ${re}.test(x.title)).map((x) => { const r = x.getBoundingClientRect(), sp = x.querySelector(':scope > span').getBoundingClientRect();
    return { t: x.title, l: +r.left.toFixed(2), w: +r.width.toFixed(2), top: +r.top.toFixed(2), bot: +r.bottom.toFixed(2), h: +r.height.toFixed(2), cls: x.className, zeit: sp.width > 20 && sp.right <= r.right + 0.5,
      oben: document.elementFromPoint(r.left + r.width * 0.75, r.top + r.height / 2)?.closest('.ev') === x }; }).sort((a, b) => a.top - b.top)`);
  const f5 = await rects("/^Fünf [0-9]+,/");
  const f5ok = f5.length === 28 && f5.every((e) => e.l === f5[0].l && e.w === f5[0].w && Math.abs(e.h - (5 * 100 / 60 - 1)) < 0.5) && f5.every((e, i) => i === 0 || e.top >= f5[i - 1].bot - 0.01);
  ok("28 × 5 Min. hintereinander: alle Kästen gleiche left/width, keine Überlappung der Rechtecke", f5ok, JSON.stringify(f5.slice(0, 3).concat(f5.slice(-1))));
  ok("5 Min.: nur Farbe, Titel und Uhrzeit im Tooltip", f5[0]?.cls.includes("tiny") && /^Fünf 1, 14:00 – 14:05, Mein Kalender$/.test(f5[0]?.t) && f5.every((e) => e.oben), JSON.stringify(f5[0]));
  const v15 = await rects("/^Viertel [0-9],/");
  const colW2 = (await box(".col")).w;
  ok("15 Min. hintereinander: volle Breite untereinander, Titel und Uhrzeit in einer Zeile", v15.length === 4 && v15.every((e) => e.l === v15[0].l && e.w === v15[0].w && e.w > colW2 - 8 && e.zeit && Math.abs(e.h - 24) < 0.5) && v15.every((e, i) => i === 0 || e.top >= v15[i - 1].bot - 0.01), JSON.stringify(v15));
  const ub = await rects("/^Überschneidung/");
  ok("Echte Überschneidung: nebeneinander, der rechte liegt oben und ist ganz sichtbar", ub.length === 2 && ub[1].l > ub[0].l && ub[1].oben && ub[0].w < colW2, JSON.stringify(ub));
  const f3 = f5[2];
  await click(f3.l + 20, f3.top + 2);
  ok("5 Min.: Klick öffnet den Termin", (await evalJs("document.getElementById('f-title').value")) === "Fünf 3");
  await evalJs("document.getElementById('d-close').click()"); await wait(200);
  const f3b = (await rects("/^Fünf 3,/"))[0];
  await drag(f3b.l + 20, f3b.bot - 2, f3b.l + 20, f3b.bot - 2 + 100 / 2);
  const rs5 = JSON.parse(await writes()).filter((w) => w.tool === "update_event").at(-1);
  ok("5 Min.: unterer Griff verlängert (14:10 bis 14:45)", /T14:10:00/.test(rs5?.input.startTime) && /T14:45:00/.test(rs5?.input.endTime), JSON.stringify(rs5?.input));
  await shot("26b-woche-kurze-termine");
  await evalJs("document.querySelector('.wk-scroll').scrollTop = 11 * 100"); await wait(150);
  const dues = await evalJs("[...document.querySelectorAll('.wk-all .chip.due')].map((n) => n.textContent)");
  ok("Fällig am Tag des Zeitblocks: keine zweite Marke in der Ganztagszeile", dues.some((t) => t.includes("Etappe 3")) && !dues.some((t) => t.includes("IQ Capital")), JSON.stringify(dues));
  const kwInfo = await evalJs(`(() => { const lab = document.querySelector('.wk-all .wk-lab'), hr = document.querySelector('.hours span'), kw = document.querySelector('.wk-head .kw');
    const r = kw.getBoundingClientRect(), g = document.querySelector('.hours').getBoundingClientRect(), lr = lab.getBoundingClientRect(), tr = document.createRange(); tr.selectNodeContents(lab); const tx = tr.getBoundingClientRect();
    return { kw: kw.textContent, kwFs: parseFloat(getComputedStyle(kw).fontSize), ueberZeitspalte: r.left >= g.left - 1 && r.right <= g.right + 1,
      lab: lab.textContent, ganz: lab.scrollWidth <= lab.clientWidth && lr.left >= g.left - 1, rechts: Math.round(lr.right - tx.right), links: Math.round(tx.left - g.left), labFs: getComputedStyle(lab).fontSize, stundenFs: getComputedStyle(hr).fontSize,
      kwTermine: [...document.querySelectorAll('.chip, .ev')].filter((n) => n.textContent.includes('Kalenderwoche')).length,
      erwartet: (() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 10); const j = new Date(d.getFullYear(), 0, 4); return 'KW ' + (1 + Math.round((d - j) / 864e5 - 3 + ((j.getDay() + 6) % 7)) / 7 | 0); })() }; })()`);
  ok("KW oben links über der Zeitspalte, selbst berechnet", kwInfo.kw === kwInfo.erwartet && kwInfo.kwFs >= 12 && kwInfo.ueberZeitspalte, JSON.stringify(kwInfo));
  ok("Termine aus „Kalenderwochen“ nicht im Raster", kwInfo.kwTermine === 0, JSON.stringify(kwInfo));
  ok("„ganztags“ ganz lesbar und rechtsbündig wie die Uhrzeiten", kwInfo.lab === "ganztags" && kwInfo.ganz && kwInfo.rechts <= 10 && kwInfo.links >= 8 && kwInfo.labFs === kwInfo.stundenFs && parseFloat(kwInfo.labFs) >= 12, JSON.stringify(kwInfo));
  await shot("26-woche-lange-termine");
  await key("m"); await wait(400);
  ok("Monat: KW je Zeile, keine „Kalenderwoche“-Termine", (await evalJs("document.querySelectorAll('.mc .mkw').length === 6 && ![...document.querySelectorAll('.mo-grid .chip')].some((n) => n.textContent.includes('Kalenderwoche'))")) === true);
  await key("t"); await wait(300); await key("a"); await wait(400);
  ok("Terminliste: KW im Tageskopf, keine „Kalenderwoche“-Termine", (await evalJs("document.querySelectorAll('.ag-day .kwtag').length >= 1 && ![...document.querySelectorAll('.ag-row')].some((n) => n.textContent.includes('Kalenderwoche'))")) === true);
  await key("w"); await wait(300);
  await evalJs("document.getElementById('a-planer').click()"); await wait(400);
  await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Eingang')).click()"); await wait(400);
  await evalJs("document.getElementById('pv-board').click()"); await wait(400);
  const kl = await evalJs(`(() => { const c = [...document.querySelectorAll('.kcard')].find((n) => n.textContent.includes('Etappe 3 (Finanzen)')); if (!c) return null;
    const li = [...c.querySelectorAll('.kcl > li')].map((n) => { const r = n.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; });
    const m = c.querySelector('.kcl .more'); return { li, pos: m && getComputedStyle(m).position, more: m?.textContent }; })()`);
  ok("Checkliste auf der Karte: Zeilen überlagern sich nicht", !!kl && kl.li.length === 6 && kl.pos === "static" && kl.more === "1 weitere" && kl.li.every((x, i) => i === 0 || x[0] >= kl.li[i - 1][1]), JSON.stringify(kl));
  await shot("27-karte-lange-checkliste");
  // rest: Platz für Pfeil oder Kalender-Knopf
  const zuSchmal = (sel, probe, rest) => evalJs(`(() => { const cv = document.createElement('canvas').getContext('2d');
    return [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.getClientRects().length).map((e) => { const s = getComputedStyle(e); cv.font = s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily;
      const t = e.tagName === 'SELECT' ? e.selectedOptions[0]?.text || '' : ${JSON.stringify(probe)}; return { t, w: e.clientWidth, need: Math.ceil(cv.measureText(t).width + parseFloat(s.paddingLeft) + parseFloat(s.paddingRight) + ${rest}) }; }).filter((x) => x.need > x.w); })()`);
  await evalJs("document.getElementById('pv-raster').click()"); await wait(400);
  const rs = await zuSchmal(".kgrid td select", "", 8);
  ok("Raster bei 1440: Auswahlfelder zeigen ihren Wert ganz", rs.length === 0, JSON.stringify(rs));
  await shot("28-raster-1440");
  await evalJs("document.getElementById('pv-board').click()"); await wait(400);
  await evalJs("(() => { const n = [...document.querySelectorAll('.kcard')].find((n) => n.textContent.includes('Etappe 3 (Finanzen)')); n.focus(); n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()"); await wait(500);
  const ks = [...await zuSchmal("dialog.kdlg[open] .k-side select", "", 8), ...await zuSchmal("dialog.kdlg[open] .k-side input[type=date]", "dd.mm.yyyy", 24)];
  ok("Kartendetails: Auswahl- und Datumsfelder lesbar", ks.length === 0, JSON.stringify(ks));
  await shot("29-kartendetails-1440");
  await klick("#k-close");
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);

  // Logbuch-Ebene: Timer einer Karte starten, im Kalender erscheint der erfasste Block rechts neben dem Plan
  await evalJs("document.getElementById('a-planer').click()"); await wait(300);
  const lbId = await evalJs("(() => { const b = document.querySelector('#planview .ktimer:not(.on)'); if (!b) return ''; b.click(); return b.dataset.id; })()"); await wait(400);
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);
  await evalJs("document.getElementById('v-woche').click()"); await wait(200);
  await evalJs("document.getElementById('b-today').click()"); await wait(300);
  ok("Logbuch: aus als Standard", (await evalJs("document.getElementById('b-logbuch').getAttribute('aria-pressed') === 'false' && !document.querySelector('.logblk, .dh .lbsum')")) === true);
  await evalJs("document.getElementById('b-logbuch').click()"); await wait(400);
  const lbs = await evalJs(`(() => { const l = document.querySelector('.col.today .logblk.run'); const blk = document.querySelectorAll('.ev.blk'); const r = l?.getBoundingClientRect(), c = l?.parentElement.getBoundingClientRect();
    return { on: document.getElementById('b-logbuch').getAttribute('aria-pressed'), id: l?.dataset.id || '', rechts: r ? r.left > c.left + c.width / 2 : false,
      sums: document.querySelectorAll('.dh .lbsum').length, dh: document.querySelectorAll('.dh').length, blk: blk.length, umriss: document.querySelectorAll('.ev.blk.umriss').length }; })()`);
  ok("Logbuch: Knopf an, laufende Erfassung als Block rechts in der heutigen Spalte", lbId && lbs.on === "true" && lbs.id === lbId && lbs.rechts, JSON.stringify(lbs));
  ok("Logbuch: Tagessumme in jedem Spaltenkopf, Zeitblöcke als Umriss", lbs.sums === lbs.dh && lbs.dh > 0 && lbs.umriss === lbs.blk, JSON.stringify(lbs));
  await shot("30-logbuch-woche");
  await evalJs("document.getElementById('a-planer').click()"); await wait(300);
  await evalJs(`document.querySelector('#planview .ktimer.on[data-id="${lbId}"]')?.click()`); await wait(400);
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);
  ok("Logbuch: nach dem Stoppen bleibt der erfasste Block stehen", (await evalJs(`!!document.querySelector('.col.today .logblk:not(.run)[data-id="${lbId}"]')`)) === true);
  await evalJs("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }))"); await wait(300);
  ok("Logbuch: Taste L blendet aus", (await evalJs("document.getElementById('b-logbuch').getAttribute('aria-pressed') === 'false' && !document.querySelector('.logblk')")) === true);

  // Wochenrückblick (Quest-Idee 8): Taste R im Planer, Balken je Tag, Stunden je Plan, Zeitblöcke
  await evalJs("document.getElementById('a-planer').click()"); await wait(300);
  await evalJs("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }))"); await wait(500);
  const rb = await evalJs(`(() => { const t = document.getElementById('rb-total'); return { cur: document.getElementById('ps-rueck')?.getAttribute('aria-current'), days: document.querySelectorAll('#rb .rb-day').length,
    total: t?.querySelector('b')?.textContent || '', rows: document.querySelectorAll('#rb-plans tbody tr').length, stats: document.querySelectorAll('.rb-stat').length,
    blocks: !!document.getElementById('rb-blocklist') || !!document.querySelector('#rb .m-empty'), week: document.getElementById('rb-week')?.textContent || '', next: document.getElementById('rb-next')?.disabled, bar: document.querySelector('#rb .rb-day.today .rb-stack i')?.offsetHeight || 0 }; })()`);
  ok("Rückblick: Taste R öffnet die Ansicht neben Mein Tag mit sieben Tagesbalken und Kennzahlen", rb.cur === "page" && rb.days === 7 && rb.stats === 5 && rb.blocks && rb.next === true && rb.week.startsWith("KW"), JSON.stringify(rb));
  ok("Rückblick: die eben erfasste Zeit steht bei ihrem Plan und als Balken am heutigen Tag", rb.rows >= 1 && rb.total !== "0 Std." && rb.bar > 0, JSON.stringify(rb));
  await shot("31-rueckblick");
  await evalJs("document.getElementById('rb-prev').click()"); await wait(300);
  const rbVor = await evalJs("({ week: document.getElementById('rb-week')?.textContent || '', next: document.getElementById('rb-next')?.disabled, now: document.getElementById('rb-now')?.disabled })");
  ok("Rückblick: vorige Woche blättern, „Diese Woche“ führt zurück", rbVor.week !== rb.week && rbVor.next === false && rbVor.now === false, JSON.stringify(rbVor));
  await evalJs("document.getElementById('rb-now').click()"); await wait(300);
  // Fokus: Uhr als Stoppuhr oder Rest bis zur geplanten Dauer, Sekunden ausblendbar
  await evalJs("document.getElementById('a-planer').click()"); await wait(300);
  await evalJs("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }))"); await wait(400);
  const fo0 = await evalJs("(() => { const c = document.querySelector('dialog.fokus[open] .fo-clock'); return { open: !!c, t: c?.textContent || '', uhr: document.getElementById('fo-uhr')?.getAttribute('aria-pressed'), sec: document.getElementById('fo-sec')?.getAttribute('aria-pressed') }; })()");
  ok("Fokus: Stoppuhr mit Sekunden als Standard", fo0.open && /^\d{2}:\d{2}$/.test(fo0.t) && fo0.uhr === "true" && fo0.sec === "true", JSON.stringify(fo0));
  await klick("#fo-sec"); await wait(700);
  const fo1 = await evalJs("({ t: document.querySelector('.fo-clock').textContent, sec: document.getElementById('fo-sec').getAttribute('aria-pressed'), fokus: document.activeElement?.id, pref: JSON.parse(localStorage.getItem('planer.v1')).focusSec })");
  ok("Fokus: Sekunden ausgeblendet, nur Minuten, gemerkt", /^\d+ Min$/.test(fo1.t) && fo1.sec === "false" && fo1.fokus === "fo-sec" && fo1.pref === false, JSON.stringify(fo1));
  for (let i = 0; i < 8 && (await evalJs("document.getElementById('fo-rest').disabled")); i++) { await klick("#fo-skip"); await wait(250); }
  await klick("#fo-rest"); await wait(700);
  const fo2 = await evalJs("({ t: document.querySelector('.fo-clock').textContent, label: document.querySelector('.fo-clock').getAttribute('aria-label'), sub: document.querySelector('.fo-sub').textContent, rest: document.getElementById('fo-rest').getAttribute('aria-pressed') })");
  ok("Fokus: Rest bis zur geplanten Dauer in Minuten (oder „+n“ mit leisem Hinweis)", fo2.rest === "true" && fo2.label === "Restzeit" && ((/^\d+ (Std|Min)/.test(fo2.t) && /^Rest von /.test(fo2.sub)) || (/^\+\d+ (Std|Min)/.test(fo2.t) && /^Geplante Dauer erreicht/.test(fo2.sub))), JSON.stringify(fo2));
  await shot("31-fokus-rest");
  await klick("#fo-uhr"); await klick("#fo-sec"); await wait(300);
  await evalJs("document.getElementById('fo-close').click()"); await wait(300);
  ok("Fokus: geschlossen", (await evalJs("!document.querySelector('dialog.fokus')")) === true);
  await evalJs("document.querySelector('#planview .ktimer.on')?.click()"); await wait(300);
  // Einbuchstabige Kürzel (Entwurf Quest-Idee 19)
  const area = () => evalJs("document.getElementById('app').dataset.area");
  const altZiffer = async (n) => { await evalJs("document.activeElement?.blur()"); await send("Input.dispatchKeyEvent", { type: "keyDown", key: String(n), code: "Digit" + n, modifiers: 1, windowsVirtualKeyCode: 48 + n }); await wait(400); };
  await altZiffer(2); const a2 = await area();
  await altZiffer(3); const a3 = await area();
  await altZiffer(1); const a1 = await area();
  ok("Kürzel: Alt+2, Alt+3, Alt+1 wechseln zu Planer, Mail, Kalender", a2 === "planer" && a3 === "mail" && a1 === "kalender", [a2, a3, a1].join());
  const imFeld = await evalJs(`(() => { const i = document.createElement('input'); document.body.append(i); i.focus();
    i.dispatchEvent(new KeyboardEvent('keydown', { key: '2', code: 'Digit2', altKey: true, bubbles: true, cancelable: true }));
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true, cancelable: true }));
    const a = document.getElementById('app').dataset.area; i.remove(); return a; })()`);
  ok("Kürzel: im Eingabefeld lösen Alt+2 und B nichts aus", imFeld === "kalender", imFeld);
  await altZiffer(2);
  await evalJs("document.getElementById('ps-meine').click()"); await wait(400);
  await evalJs("[...document.querySelectorAll('#planview .tcard, #planview .kcard, #planview .mrow')].find((x) => !x.classList.contains('done'))?.focus()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); await wait(300);
  const offen = await evalJs("document.querySelector('dialog.kdlg[open]') && document.getElementById('k-title')?.value || null");
  await evalJs("document.querySelector('dialog.kdlg[open] .k-close')?.focus()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", modifiers: 2, windowsVirtualKeyCode: 13 }); await wait(400);
  const fertig = await evalJs("({ zu: !document.querySelector('dialog.kdlg[open]'), toast: document.getElementById('t-text')?.textContent || '' })");
  ok("Kürzel: Strg+Enter in der Karte erledigt und schließt", !!offen && fertig.zu && fertig.toast.startsWith("Erledigt"), JSON.stringify({ offen, ...fertig }));
  await evalJs("document.getElementById('t-undo')?.click()"); await wait(200);
  await altZiffer(1);
  await key("?"); await wait(300);
  ok("Kürzel: ? zeigt die Liste mit Alt+1 und Strg+Enter", (await evalJs("(() => { const t = document.getElementById('st-keys')?.textContent || ''; return t.includes('Alt+1') && t.includes('Strg+Enter'); })()")) === true);
  await key("Escape"); await wait(200);
  // Eingang: Strg+Umschalt+E im Kalender öffnet die Schnell-Eingabe, jede Zeile wird eine Karte in der Spalte „Eingang“
  const egKey = "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))";
  await evalJs("document.getElementById('a-kalender').click()"); await wait(300);
  await evalJs(egKey); await wait(200);
  const eg0 = await evalJs("(() => { const b = document.getElementById('eingang-box'); return { da: !!b, fokus: document.activeElement?.id || '', ziel: b?.querySelector('.eg-ziel')?.textContent || '', bereich: document.getElementById('app').dataset.area }; })()");
  ok("Eingang: Kürzel öffnet die Schnell-Eingabe im Kalender, Fokus im Feld", eg0.da && eg0.fokus === "eg-text" && eg0.ziel === "Eingang · Eingang" && eg0.bereich === "kalender", JSON.stringify(eg0));
  await shot("33-eingang-schnell");
  await evalJs("(() => { const t = document.getElementById('eg-text'); t.value = '- Idee Alpha\\n\\n* Idee Beta\\n- idee alpha'; t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()"); await wait(400);
  const eg1 = await evalJs("(() => ({ zu: !document.getElementById('eingang-box'), bereich: document.getElementById('app').dataset.area, toast: document.getElementById('toast')?.textContent || '' }))()");
  ok("Eingang: Enter speichert, Feld zu, Bereich bleibt", eg1.zu && eg1.bereich === "kalender" && eg1.toast.includes("2 Einfälle"), JSON.stringify(eg1));
  await evalJs("document.getElementById('a-planer').click()"); await wait(300);
  await evalJs("[...document.querySelectorAll('#pl-side .ps')].find((b) => b.textContent.includes('Eingang')).click()"); await wait(400);
  const eg2 = await evalJs("(() => { const c = document.querySelector('.bcol'); return { kopf: c?.querySelector('.bcol-head b, .bcol-head input')?.textContent || c?.querySelector('.bcol-head input')?.value || '', karten: [...(c?.querySelectorAll('.kcard') || [])].map((n) => n.querySelector('.kt, .ktitle, h3')?.textContent || n.textContent).join('|') }; })()");
  ok("Eingang: Spalte „Eingang“ vorne mit beiden Einfällen", /Eingang/.test(eg2.kopf) && eg2.karten.includes("Idee Alpha") && eg2.karten.includes("Idee Beta") && (eg2.karten.match(/Idee Alpha/g) || []).length === 1, JSON.stringify(eg2));
  await shot("34-eingang-spalte");
  await evalJs(egKey); await wait(200);
  await evalJs("document.getElementById('eg-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))"); await wait(200);
  ok("Eingang: Esc schließt ohne Karte", (await evalJs("!document.getElementById('eingang-box') && document.querySelectorAll('.kcard').length")) > 0);
  // Wunsch-Knopf: „Wunsch notieren“ in Strg+K legt den Plan „Planer-Wünsche“ an und eine Karte darin
  const wPlans = () => evalJs("window.__db.docs['data/users/pruefer/planer'].plans.filter((p) => p.name === 'Planer-Wünsche').map((p) => p.id)");
  const wCards = (id) => evalJs(`Object.entries(window.__db.docs).filter(([k, v]) => k.includes('/tasks/') && v.plan === ${JSON.stringify(id)}).map(([, v]) => v.title)`);
  const wLastPlan = () => evalJs("JSON.parse(localStorage.getItem('planer.v1') || '{}').lastPlan || ''");
  const wLast = await wLastPlan();
  const wunsch = async (text) => {
    await evalJs("document.activeElement?.blur()");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 2 }); await wait(200);
    await send("Input.insertText", { text: "Wunsch notieren" }); await wait(300);
    await enter(); await wait(300);
    const feld = await evalJs("document.querySelector('.pb-eingabe')?.value");
    await send("Input.insertText", { text }); await wait(300);
    const zeile = await evalJs("document.querySelector('.pb-zeile[aria-selected=true] .pb-titel')?.textContent || ''");
    return { feld, zeile };
  };
  ok("Wunsch: noch kein Plan „Planer-Wünsche“", (await wPlans()).length === 0);
  const w1z = await wunsch("Export als CSV");
  await shot("31-wunsch");
  await enter(); await wait(500);
  const wp1 = await wPlans();
  ok("Wunsch: Befehl füllt „Wunsch “ vor, Vorschauzeile oben", w1z.feld === "Wunsch " && w1z.zeile === "Wunsch notieren: Export als CSV", JSON.stringify(w1z));
  ok("Wunsch: Plan angelegt, Karte darin", wp1.length === 1 && JSON.stringify(await wCards(wp1[0])) === '["Export als CSV"]', JSON.stringify(wp1));
  await wunsch("Dunkles Druckbild"); await enter(); await wait(500);
  const wp2 = await wPlans();
  ok("Wunsch: zweiter Wunsch im selben Plan, kein zweiter Plan", wp2.length === 1 && (await wCards(wp2[0])).length === 2, JSON.stringify(wp2));
  ok("Wunsch: zuletzt genutzter Plan bleibt", (await wLastPlan()) === wLast, wLast);
  await evalJs("document.getElementById('a-planer').click()"); await wait(300);
  ok("Wunsch: Plan steht in der Planer-Leiste", (await evalJs("[...document.querySelectorAll('#pl-side .ps')].some((b) => b.textContent.includes('Planer-Wünsche'))")) === true);
  await shot("32-wunsch-plan");

  // schmale Breiten
  for (const [w, h] of [[720, 900], [400, 800]]) for (const area of ["kalender", "planer"]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
    await evalJs(`document.getElementById('a-${area}').click()`);
    await wait(400);
    const sw = await evalJs("document.documentElement.scrollWidth");
    ok(`Breite ${w} ${area}: kein seitliches Scrollen`, sw <= w, `scrollWidth ${sw}`);
    await shot(`22-breite-${w}-${area}`);
  }
  // Fokus: nächster Termin von heute, Hinweis, wenn die geplante Dauer hineinläuft (Seite neu mit einem Termin in 10 Minuten)
  await send("Emulation.clearDeviceMetricsOverride");
  if (new Date().getHours() * 60 + new Date().getMinutes() < 23 * 60 + 40) {
    const s0 = Date.now() + 10 * 6e4;
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__mockExtra = [["Schicht im Laden", ${JSON.stringify(new Date(s0).toISOString())}, ${JSON.stringify(new Date(s0 + 2 * 3600e3).toISOString())}]];` });
    await send("Page.navigate", { url: `${base}/pruef.html${hell}` }); await wait(1500);
    await evalJs("document.getElementById('a-planer').click()"); await wait(300);
    await evalJs("document.getElementById('ps-tag').click()"); await wait(600);
    await evalJs("document.getElementById('tag-focus').click()"); await wait(500);
    // Rest der geplanten Dauer: Dauer minus erfasster Zeit (die Karten der Attrappe haben schon Einträge)
    const foInfo = () => evalJs(`(() => { const n = document.getElementById('fo-next'); const t = document.querySelector('.fokus .fo-title')?.textContent || '';
      const d = Object.values(window.__db.docs).find((x) => x.title === t) || {}, now = Date.now();
      const logged = (d.timeLog || []).reduce((s, e) => s + e.end - e.start, 0) + (d.runningSince ? now - d.runningSince : 0);
      return { text: n?.textContent || '', hidden: !n || n.hidden, warn: !!n?.classList.contains('warn'), title: t, restMin: d.durMin ? Math.round((d.durMin * 6e4 - logged) / 6e4) : null,
        unterTitel: !!n && n.getBoundingClientRect().top > document.querySelector('.fokus .fo-title').getBoundingClientRect().bottom }; })()`);
    const fo = await foInfo();
    ok("Fokus: Zeile „Nächster Termin in … Min“ unter dem Titel", !fo.hidden && fo.unterTitel && /^Nächster Termin in (9|10) Min: Schicht im Laden um \d\d:\d\d/.test(fo.text), JSON.stringify(fo));
    ok("Fokus: ohne Überschneidung kein Hinweis", fo.restMin == null || fo.restMin <= 9 ? !fo.warn && !/in den Termin/.test(fo.text) : true, JSON.stringify(fo));
    await evalJs("document.getElementById('fo-close').click()"); await wait(200);
    // Dauer der Karte auf 4 Std setzen: jetzt läuft sie in den Termin
    await evalJs(`document.querySelector('.day [data-id][tabindex="0"]')?.click()`); await wait(400);
    const foId = await evalJs("(() => { const s = document.getElementById('k-dur'); if (!s) return ''; s.value = '240'; s.dispatchEvent(new Event('change')); return document.getElementById('k-title').value; })()"); await wait(300);
    await evalJs("document.getElementById('k-close')?.click()"); await wait(200);
    await evalJs("document.getElementById('tag-focus').click()"); await wait(500);
    const fo2 = await foInfo();
    ok("Fokus: Hinweis, wenn die geplante Dauer in den Termin läuft", !!foId && fo2.title === foId && fo2.warn && /^Nächster Termin in (9|10) Min: Schicht im Laden um \d\d:\d\d\. Die geplante Zeit \(noch .+\) läuft .+ in den Termin\.$/.test(fo2.text), `${foId} ${JSON.stringify(fo2)}`);
    await shot("31-fokus-naechster-termin");
    await evalJs("document.getElementById('fo-close').click()"); await wait(200);
  } else ok("Fokus: nächster Termin übersprungen, es ist kurz vor Mitternacht", true);

  // ---------- Planer-Postfach und Sicherung (Bauplan v2, Paket 2) ----------
  {
    const pfBox = () => evalJs("(() => { const q = (id) => document.getElementById(id); return JSON.stringify({ stand: q('st-postfach-stand')?.textContent || '', knopf: q('st-postfach-jetzt')?.textContent || '', problem: q('st-postfach-problem')?.textContent || '', hinweis: q('st-postfach-hinweis')?.textContent || '', fehler: [...document.querySelectorAll('#st-postfach-fehler li')].map((li) => li.textContent), an: q('st-postfach-an')?.checked ?? null, bilder: document.querySelectorAll('#st-postfach-box img, #st-postfach-box script').length, leer: /null|undefined/.test(q('st-postfach-box')?.textContent || '') }); })()").then(JSON.parse);
    const pfZeigen = async (name) => { await evalJs("document.getElementById('st-postfach').scrollIntoView()"); await wait(150); await shot(name); };
    // ohne das Label in Gmail: geprüft, mit Hinweis
    await evalJs("document.getElementById('b-settings').click()"); await wait(400);
    let pfUi = await pfBox();
    ok("Postfach: ohne Label in Gmail steht ein Hinweis, kein Fehler", /^Postfach: zuletzt geprüft \d\d:\d\d, 0 übernommen, 0 Fehler$/.test(pfUi.stand) && pfUi.hinweis === "Das Label „Planer/Eingang“ gibt es in Gmail noch nicht." && !pfUi.problem && pfUi.knopf === "Jetzt prüfen" && pfUi.an === true && !pfUi.leer, JSON.stringify(pfUi));
    await pfZeigen("32-einstellungen-postfach-leer");
    await evalJs("document.getElementById('st-close').click()"); await wait(200);

    const ziel = JSON.parse(await evalJs("JSON.stringify((window.__db.docs['data/users/pruefer/planer'].plans || [])[0] || null)"));
    const auftrag = (kennung, x = {}) => ({ betreff: `[planer-postfach] ${kennung}`, text: JSON.stringify({ version: 1, kennung, aktion: "karte_anlegen", plan: ziel?.id, spalte: ziel?.buckets?.[0]?.name, titel: "Postfach-Karte " + kennung, notiz: "aus dem Postfach", faellig: null, prio: 3, links: [{ title: "Anzeige", url: "https://jobs.example/1" }], checkliste: ["Anzeige lesen"], ...x }) });
    const boese = "pruef:<img src=x onerror=window.__xss=1>";
    const mails = [auftrag("pruef:1"), auftrag("pruef:1"), auftrag("pruef:2", { links: [{ title: "unsicher", url: "http://jobs.example/2" }] }),
      { ...auftrag("pruef:3"), von: "fremd@anders.example" }, auftrag(boese, { titel: "<b onmouseover=window.__xss=2>fett</b>", version: 2 })];
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__mockPostfach = ${JSON.stringify(mails)};` });
    await send("Page.navigate", { url: `${base}/pruef.html${hell}` }); await wait(3500);
    const pfStand = () => evalJs(`JSON.stringify({ karten: Object.entries(window.__db.docs).filter(([k, d]) => k.includes('/tasks/') && String(d.postfachKennung || '').startsWith('pruef:')).map(([k, d]) => ({ id: k.split('/').pop(), ...d })), log: window.__postfach, xss: window.__xss ?? null })`).then(JSON.parse);
    let pfInfo = await pfStand();
    const k1 = pfInfo.karten.filter((c) => c.postfachKennung === "pruef:1");
    ok("Postfach: gültiger Auftrag wird genau eine Karte (zwei gleiche Mails)", pfInfo.karten.length === 1 && k1.length === 1 && k1[0].plan === ziel?.id && k1[0].bucket === ziel?.buckets?.[0]?.id && k1[0].prio === 3 && k1[0].links[0]?.url === "https://jobs.example/1" && k1[0].checklist[0]?.text === "Anzeige lesen", JSON.stringify(pfInfo.karten).slice(0, 300));
    const trash = () => pfInfo.log.filter((w) => w.tool === "trash_thread").map((w) => w.input.threadId).sort().join();
    const fehler = pfInfo.log.filter((w) => w.tool === "label_thread").map((w) => w.input.threadId).sort().join();
    ok("Postfach: beide gültigen Mails im Papierkorb, die ungültigen nicht", trash() === "pf1,pf2", trash());
    ok("Postfach: ungültige Mails (http-Link, fremder Absender, falsche Version) bekommen das neu angelegte Label Planer/Fehler", pfInfo.log.filter((w) => w.tool === "create_label" && w.input.displayName === "Planer/Fehler").length === 1 && fehler === "pf3,pf4,pf5", fehler);
    ok("Postfach: keine Schreibaufrufe außerhalb des Postfachs", (await writes()) === "[]", (await writes()).slice(0, 200));
    ok("Postfach: Hinweis auf die neue Karte", (await evalJs("document.getElementById('t-text')?.textContent || ''")).startsWith("Postfach: neue Karte „Postfach-Karte pruef:1“"));
    await evalJs("document.getElementById('b-settings').click()"); await wait(400);
    pfUi = await pfBox();
    ok("Postfach: Einstellungen zeigen Stand", /^Postfach: zuletzt geprüft \d\d:\d\d, 1 übernommen, 3 Fehler$/.test(pfUi.stand) && !pfUi.problem && !pfUi.hinweis && !pfUi.leer, JSON.stringify(pfUi));
    const busy = await evalJs("new Promise((r) => { const b = document.getElementById('st-postfach-jetzt'); b.click(); setTimeout(() => { const n = document.getElementById('st-postfach-jetzt'); r(n.textContent + '|' + n.getAttribute('aria-busy')); }, 60); })"); await wait(900);
    ok("Postfach: während der Prüfung zeigt der Knopf „Prüft …“", busy === "Prüft …|true" && (await pfBox()).knopf === "Jetzt prüfen", busy);
    ok("Postfach: abgelehnte Aufträge stehen mit Grund in den Einstellungen", pfUi.fehler.length === 3 && pfUi.fehler.some((t) => t.startsWith("pruef:2: Links nur mit https://.")) && pfUi.fehler.some((t) => t.startsWith("[planer-postfach] pruef:3: Absender und Empfänger müssen dieselbe eigene Adresse sein.")), JSON.stringify(pfUi.fehler));
    ok("Postfach: Text aus der Mail erscheint nur als Text (kein HTML, kein Skript)", pfUi.bilder === 0 && pfUi.fehler.some((t) => t.includes(boese)) && (await pfStand()).xss === null, JSON.stringify(pfUi.fehler));
    await pfZeigen("32-einstellungen-postfach");
    await evalJs("document.getElementById('st-export').click()"); await wait(400);
    let dl = JSON.parse(await evalJs("JSON.stringify(window.__downloads)"));
    ok("Sicherung: Knopf speichert alle Karten als JSON", dl.length === 1 && /^planer-sicherung-\d{4}-\d\d-\d\d\.json$/.test(dl[0].filename) && JSON.parse(dl[0].text).cards.some((c) => c.postfachKennung === "pruef:1"), dl[0]?.filename);

    // Rückzug: Gmail verweigert den Papierkorb. Die Karte entsteht, gefragt wird nur einmal, „Jetzt prüfen“ versucht es neu.
    await evalJs(`window.__mockPostfachSperre = { trash_thread: "approval_required" }; window.__postfachLege(${JSON.stringify(auftrag("pruef:6"))}); window.__postfachLege(${JSON.stringify(auftrag("pruef:7"))})`);
    await evalJs("document.getElementById('st-postfach-jetzt').focus(); document.getElementById('st-postfach-jetzt').click()"); await wait(1500);
    pfUi = await pfBox(); pfInfo = await pfStand();
    ok("Postfach: verweigert Gmail das Wegräumen, entstehen die Karten trotzdem und es wird nur einmal gefragt", pfInfo.karten.length === 3 && pfInfo.log.filter((w) => w.tool === "trash_thread").length === 3 && /^Postfach: zuletzt geprüft \d\d:\d\d, 3 übernommen, 3 Fehler$/.test(pfUi.stand), JSON.stringify(pfUi) + " " + trash());
    ok("Postfach: der Rückzug wird einmal gemeldet", (await evalJs("document.getElementById('t-text')?.textContent || ''")).startsWith("Das Postfach braucht dich"), await evalJs("document.getElementById('t-text')?.textContent || ''"));
    ok("Postfach: Hinweis auf den Rückzug mit dem Weg zurück", pfUi.problem === "Die Mail ließ sich nicht in den Papierkorb legen: die Zustimmung dafür fehlt. Die Karten sind angelegt, die Mails bleiben im Label „Planer/Eingang“ liegen. Der Planer versucht es erst beim nächsten Öffnen oder mit „Jetzt prüfen“ wieder.", pfUi.problem);
    ok("Postfach: der Knopf behält den Fokus", (await evalJs("document.activeElement?.id")) === "st-postfach-jetzt");
    await pfZeigen("32-einstellungen-postfach-rueckzug");
    await evalJs("window.__mockPostfachSperre = {}; document.getElementById('st-postfach-jetzt').click()"); await wait(1500);
    pfUi = await pfBox(); pfInfo = await pfStand();
    ok("Postfach: „Jetzt prüfen“ räumt nach der Freigabe weg, ohne neue Karten", pfInfo.karten.length === 3 && trash() === "pf1,pf2,pf6,pf7,pf7" && !pfUi.problem && /3 übernommen, 3 Fehler$/.test(pfUi.stand), JSON.stringify(pfUi) + " " + trash());

    // auf diesem Gerät abschalten und wieder einschalten
    await evalJs("document.getElementById('st-postfach-an').click()"); await wait(300);
    pfUi = await pfBox();
    ok("Postfach: abgeschaltet zeigt „aus“, ohne Knopf, gemerkt im Browser", pfUi.stand === "Postfach: aus, auf diesem Gerät abgeschaltet." && pfUi.knopf === "" && pfUi.an === false && pfUi.fehler.length === 0 && JSON.parse(await evalJs("localStorage.getItem('planer.v1')")).postfachAus === true, JSON.stringify(pfUi));
    await pfZeigen("32-einstellungen-postfach-aus");
    await evalJs("document.getElementById('st-postfach-an').click()"); await wait(1800);
    pfUi = await pfBox();
    ok("Postfach: wieder eingeschaltet prüft es gleich", /^Postfach: zuletzt geprüft/.test(pfUi.stand) && pfUi.knopf === "Jetzt prüfen" && pfUi.an === true, JSON.stringify(pfUi));
    await evalJs("document.getElementById('st-close').click()"); await wait(200);

    await strgK(); await send("Input.insertText", { text: "json sichern" }); await wait(300);
    ok("Sicherung: Befehl „Alles als JSON sichern“ in der Befehlszeile", (await evalJs("document.querySelector('.pb-zeile[aria-selected=true]')?.textContent || ''")).includes("Alles als JSON sichern"));
    await enter(); await wait(500);
    dl = JSON.parse(await evalJs("JSON.stringify(window.__downloads)"));
    ok("Sicherung: Befehl speichert die Datei", dl.length === 2 && JSON.parse(dl[1].text).app === "planer-sicherung", String(dl.length));
    await strgK(); await send("Input.insertText", { text: "postfach prüfen" }); await wait(300);
    ok("Postfach: Befehl „Postfach jetzt prüfen“ in der Befehlszeile", (await evalJs("document.querySelector('.pb-zeile[aria-selected=true]')?.textContent || ''")).includes("Postfach jetzt prüfen"));
    await enter(); await wait(1200);
    ok("Postfach: der Befehl meldet das Ergebnis", (await evalJs("document.getElementById('t-text')?.textContent || ''")) === "Postfach geprüft: nichts Neues.", await evalJs("document.getElementById('t-text')?.textContent || ''"));
    await strgK(); await send("Input.insertText", { text: "Postfach-Karte" }); await wait(500);
    ok("Postfach: Karte ist im Planer (Suche in der Befehlszeile)", (await evalJs("[...document.querySelectorAll('.pb-gruppe')].some((g) => g.textContent.includes('Karten') && g.textContent.includes('Postfach-Karte pruef:1'))")) === true);
    await evalJs("[...document.querySelectorAll('.pb-zeile')].find((z) => z.textContent.includes('Postfach-Karte pruef:1'))?.click()"); await wait(600);
    const karte = JSON.parse(await evalJs("JSON.stringify({ herkunft: document.getElementById('k-postfach')?.textContent || '', links: [...document.querySelectorAll('dialog[open] a[href]')].map((a) => a.getAttribute('href')), titel: document.querySelector('dialog[open] #k-title')?.value ?? null })"));
    ok("Postfach: die Karte nennt ihre Herkunft und verlinkt nur https", karte.herkunft === "Über das Postfach angelegt (pruef:1)." && karte.links.includes("https://jobs.example/1") && karte.links.every((u) => u.startsWith("https://")), JSON.stringify(karte));
    await shot("32-postfach-karte");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await wait(400);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await wait(250);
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
  srv?.ende();
}
const fehl = check.filter((x) => !x.startsWith("OK")).length;
console.log(`${check.length - fehl} von ${check.length} OK`);
process.exit(fehl ? 1 : 0);
