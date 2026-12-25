// Bedienprüfung der Demo im Playwright-Testbrowser ohne Fenster (nie Edge oder der Browser des Nutzers): Tasten, Maus, Fotos.
// Aufruf: node src/befehle/test/bedienung.mjs [ausgabeordner] [basis-url]   (ohne Adresse startet das Skript den Prüfserver selbst)
import { spawn, execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { BROWSER, devPort, pruefserver } from "../../../tests/browser-hilfe.mjs";

const out = resolve(process.argv[2] || join(tmpdir(), "planer-befehle")); // absolut, sonst legt der Browser das Profil nicht an
const srv = process.argv[3] ? null : await pruefserver();
const base = process.argv[3] || srv.base;
mkdirSync(out, { recursive: true });
const prof = join(out, "profil-" + Date.now());
const edge = spawn(BROWSER, ["--headless=new", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${prof}`, "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
const stop = () => { try { execSync(`taskkill /PID ${edge.pid} /T /F`, { stdio: "ignore" }); } catch { /* schon weg */ } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let ws, seq = 0;
const pending = new Map();
const errors = [];
const send = (method, params = {}) => new Promise((res) => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) errors.push("Prüfskript: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).split("\n")[0] + " bei " + expr.slice(0, 160)); // nie still schlucken
  return r.result?.value;
};
const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, name + ".png"), Buffer.from(r.data, "base64")); };
const KEYS = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Tab: 9, F10: 121, Home: 36, End: 35, k: 75, "/": 191 };
async function taste(key, mod = 0) {
  const p = { key, code: key.length === 1 ? (key === "/" ? "Slash" : "Key" + key.toUpperCase()) : key, windowsVirtualKeyCode: KEYS[key] ?? key.toUpperCase().charCodeAt(0), modifiers: mod };
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...p });
  if (key.length === 1 && !(mod & 2)) await send("Input.dispatchKeyEvent", { type: "char", ...p, text: key });
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...p });
  await wait(60);
}
const tippe = async (text) => { await send("Input.insertText", { text }); await wait(80); };
const maus = async (type, x, y, button = "left") => send("Input.dispatchMouseEvent", { type, x, y, button, buttons: type === "mouseReleased" ? 0 : button === "right" ? 2 : 1, clickCount: 1 });
const klick = async (x, y, button = "left") => { await maus("mouseMoved", x, y, "none"); await maus("mousePressed", x, y, button); await maus("mouseReleased", x, y, button); await wait(150); };
const box = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const offen = () => js("!document.querySelector('.pb-schicht').hidden");
const zeilen = () => js("[...document.querySelectorAll('.pb-zeile')].map((z) => z.querySelector('.pb-titel').textContent + (z.querySelector('.pb-unter') ? ' | ' + z.querySelector('.pb-unter').textContent : ''))");
const gruppen = () => js("[...document.querySelectorAll('.pb-gkopf')].map((g) => g.textContent)");
const aktiv = () => js("document.querySelector('.pb-zeile[aria-selected=true] .pb-titel')?.textContent ?? null");
const letzteMeldung = () => js("document.querySelector('#log li')?.textContent ?? ''");
const menues = () => js("[...document.querySelectorAll('.pb-menue')].map((m) => { const r = m.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, titel: [...m.querySelectorAll('.pb-mtitel')].map((x) => x.textContent) }; })");
const fokusTitel = () => js("document.activeElement?.querySelector?.('.pb-mtitel')?.textContent ?? document.activeElement?.className ?? null");
const check = [];
const ok = (name, cond, info = "") => check.push(`${cond ? "OK  " : "FEHL"} ${name}${info ? " | " + info : ""}`);
const imFenster = (m, w, h) => m.l >= 0 && m.t >= 0 && m.r <= w && m.b <= h;

try {
  let target;
  for (let i = 0; i < 40 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${devPort(prof)}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* startet noch */ }
    if (!target) await wait(150);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result || {}); pending.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push(d.params.args.map((a) => a.value ?? a.description).join(" "));
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error") errors.push(d.params.entry.text + " " + (d.params.entry.url || ""));
  });
  await send("Runtime.enable"); await send("Log.enable"); await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `${base}/src/befehle/demo.html` });
  await wait(1500);
  await shot("1-demo");

  // --- Befehlszeile ---
  await taste("k", 2);
  await wait(150);
  ok("Strg+K öffnet die Befehlszeile", await offen());
  ok("Fokus in der Eingabe", await js("document.activeElement.classList.contains('pb-eingabe')"));
  const g0 = await gruppen();
  ok("Gruppen in fester Reihenfolge", g0.join(",") === "Navigation,Kalender,Planer,Mail,Einstellungen", g0.join(","));
  const fb = await box(".pb-fenster");
  ok("Schwebt oben in der Mitte", Math.abs(fb.x + fb.w / 2 - 720) < 2 && fb.y < 200 && fb.y > 40, JSON.stringify(fb));
  const look = await js("(() => { const f = getComputedStyle(document.querySelector('.pb-fenster')); const s = getComputedStyle(document.querySelector('.pb-zeile[aria-selected=true]')); return { bg: f.backgroundColor, sel: s.boxShadow }; })()");
  ok("Dunkles Fenster, Violett für die Auswahl", look.bg === "rgb(23, 23, 28)" && look.sel.includes("167, 139, 250"), JSON.stringify(look));
  ok("Tastenkürzel rechts angezeigt", (await js("document.querySelectorAll('.pb-zeile .pb-tasten kbd').length")) >= 10);
  await shot("2-befehlszeile-leer");
  await tippe("wcohe");
  ok("Tippfehler „wcohe“ findet die Wochenansicht", (await aktiv()) === "Wochenansicht", (await zeilen()).join(" / "));
  await taste("Enter");
  ok("Enter führt aus und schließt", !(await offen()) && (await letzteMeldung()).includes("Wochenansicht"));
  await taste("k", 2);
  const g1 = await gruppen();
  ok("Zuletzt genutzt steht oben", g1[0] === "Zuletzt" && (await zeilen())[0] === "Wochenansicht", g1.join(","));
  await tippe("einst");
  await taste("ArrowDown");
  const a1 = await aktiv();
  await taste("ArrowUp");
  ok("Pfeiltasten wählen", a1 !== (await aktiv()), a1);
  await taste("Escape");
  ok("Esc schließt", !(await offen()));

  // natürliche Eingabe
  await taste("/", 2);
  ok("Strg+/ öffnet ebenfalls", await offen());
  await tippe("morgen 15 Uhr Zahnarzt 1h");
  await wait(250);
  const z1 = await zeilen();
  ok("Natürliche Eingabe: Termin oben mit Vorschau", z1[0]?.startsWith("Neuer Termin: Zahnarzt | morgen,") && z1[0].includes("15:00 bis 16:00"), z1.slice(0, 3).join(" / "));
  ok("Alternative als Aufgabe darunter", z1[1]?.startsWith("Neue Aufgabe: Zahnarzt"), z1[1]);
  await shot("3-natuerlich-termin");
  await taste("Enter");
  ok("Termin wird angelegt (Objekt im Protokoll)", (await letzteMeldung()).includes("\"start\"") && (await letzteMeldung()).includes("T15:00:00"), (await letzteMeldung()).slice(0, 160));
  await taste("k", 2);
  await tippe("Aufgabe Bericht 45m !2 morgen");
  await wait(200);
  ok("Aufgabe mit Dauer, Priorität und Fälligkeit", (await zeilen())[0]?.includes("Neue Aufgabe: Bericht | fällig morgen") && (await zeilen())[0]?.includes("45 Min. · Priorität 2"), (await zeilen())[0]);
  await shot("4-natuerlich-aufgabe");
  await taste("Enter");
  ok("Karte erscheint im Board", await js("[...document.querySelectorAll('.karte b')].some((b) => b.textContent === 'Bericht')"));

  // springen
  await taste("k", 2);
  await tippe("KW 51");
  ok("KW 51: Gehe zu", (await zeilen())[0]?.startsWith("Gehe zu "), (await zeilen())[0]);
  await taste("Enter");
  ok("Kalender springt", (await letzteMeldung()).includes("springt zu"), await letzteMeldung());
  await taste("k", 2);
  await tippe("gehe zu 24.12.");
  ok("„gehe zu 24.12.“", (await zeilen())[0]?.includes("24. Dez."), (await zeilen())[0]);
  await taste("Escape");

  // Suche über Termine, Karten, Mails
  await taste("k", 2);
  await tippe("zahn");
  await wait(400);
  const g2 = await gruppen();
  ok("Suche liefert Termine als eigene Gruppe", g2.includes("Termine") && (await zeilen()).some((z) => z.startsWith("Zahnarzt Dr. Weber")), g2.join(","));
  await send("Input.insertText", { text: "" });
  await js("(() => { const i = document.querySelector('.pb-eingabe'); i.value = 'kartons'; i.dispatchEvent(new Event('input')); })()");
  await wait(400);
  ok("Suche findet Karten", (await gruppen()).includes("Karten"), (await zeilen()).join(" / "));
  await js("(() => { const i = document.querySelector('.pb-eingabe'); i.value = 'kuche'; i.dispatchEvent(new Event('input')); })()");
  await wait(400);
  ok("Suche findet Mails ohne Umlaut", (await gruppen()).includes("Mails") || (await zeilen()).some((z) => z.includes("Küche")), (await zeilen()).join(" / "));
  await shot("5-suche");
  await js("(() => { const i = document.querySelector('.pb-eingabe'); i.value = 'umzugskartons bestelen'; i.dispatchEvent(new Event('input')); })()");
  await wait(400);
  const aKarte = await aktiv();
  await taste("Enter");
  ok("Treffer öffnet und fokussiert", (await letzteMeldung()).includes("Karte öffnen") && (await js("document.activeElement.dataset.id")) === "k1", `${aKarte} | ${await letzteMeldung()}`);

  // Klick daneben schließt, Fokus kommt zurück
  await js("document.getElementById('oeffnen').focus()");
  await taste("k", 2);
  await klick(30, 860);
  ok("Klick daneben schließt", !(await offen()));
  ok("Fokus zurück auf dem Auslöser", (await js("document.activeElement.id")) === "oeffnen");

  // --- Rechtsklick-Menüs ---
  const t2 = await box('[data-id="t2"]');
  await klick(t2.x + 30, t2.y + 12, "right");
  await wait(100);
  let m = await menues();
  ok("Rechtsklick auf Termin öffnet Menü an der Maus", m.length === 1 && Math.abs(m[0].l - (t2.x + 30)) < 2 && Math.abs(m[0].t - (t2.y + 12)) < 2, JSON.stringify(m[0] ?? null).slice(0, 160));
  await shot("6-menue-termin");
  const vb = await box('.pb-mz[aria-haspopup] .pb-mtitel');
  await maus("mouseMoved", vb.x + 10, vb.y + 6, "none");
  await wait(350);
  m = await menues();
  ok("Untermenü öffnet beim Überfahren", m.length === 2 && m[1].titel.includes("15 Minuten später") && m[1].l >= m[0].r - 14, JSON.stringify(m.map((x) => [x.l, x.r])));
  await shot("7-untermenue");
  await taste("ArrowRight");
  ok("Pfeil rechts setzt Fokus ins Untermenü", (await fokusTitel()) === "15 Minuten später", await fokusTitel());
  await taste("ArrowLeft");
  ok("Pfeil links schließt das Untermenü", (await menues()).length === 1 && (await fokusTitel()) === "Verschieben", await fokusTitel());
  await taste("ArrowRight");
  await taste("Enter");
  ok("Enter im Untermenü führt aus", (await letzteMeldung()).startsWith("+15 Min.") && (await menues()).length === 0, await letzteMeldung());

  // Tastatur: Umschalt+F10 am fokussierten Termin, deaktivierte überspringen
  await js("document.querySelector('[data-id=\"t2\"]').focus()");
  await taste("F10", 8);
  await wait(120);
  m = await menues();
  ok("Umschalt+F10 öffnet Menü am Element, erster Eintrag aktiv", m.length === 1 && (await fokusTitel()) === "Öffnen", await fokusTitel());
  const reihe = [];
  for (let i = 0; i < 8; i++) { await taste("ArrowDown"); reihe.push(await fokusTitel()); }
  ok("Pfeil unten überspringt deaktivierte und Trenner, läuft herum", !reihe.includes("Meet-Link kopieren") && !reihe.includes("Als erledigt markieren") && reihe.includes("Löschen") && reihe.includes("Öffnen"), reihe.join(" > "));
  await taste("l");
  ok("Buchstabe springt zum Eintrag", (await fokusTitel()) === "Löschen", await fokusTitel());
  await taste("Escape");
  ok("Esc schließt, Fokus zurück am Termin", (await menues()).length === 0 && (await js("document.activeElement.dataset.id")) === "t2");

  // leere Zeit, Karte, Spalte, Mail; Ränder
  const r = await box("#raster");
  await klick(r.x + r.w / 2, r.y + 2.5 * 48 + 30, "right");
  m = await menues();
  ok("Menü freie Zeit", m[0]?.titel[0]?.startsWith("Neuer Termin um"), m[0]?.titel.join(", "));
  await klick(700, 880);
  ok("Klick daneben schließt das Menü", (await menues()).length === 0);
  const k = await box('[data-id="k3"]');
  await klick(k.x + 20, k.y + 10, "right");
  ok("Menü Karte", (await menues())[0]?.titel.includes("Zeit im Kalender blocken"));
  await shot("8-menue-karte");
  await taste("Escape");
  const s = await box('[data-ctx="spalte"]');
  await klick(s.x + 10, s.y + 10, "right");
  ok("Menü Spalte", (await menues())[0]?.titel.includes("Spalte löschen"));
  await taste("Escape");
  const ml = await box('[data-id="m4"]');
  await klick(ml.x + ml.w - 4, ml.y + ml.h - 4, "right");
  m = await menues();
  ok("Menü Mail bleibt im Fenster (rechts unten)", m.length === 1 && imFenster(m[0], 1440, 900), JSON.stringify(m[0]).slice(0, 120));
  await taste("Escape");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 520, deviceScaleFactor: 1, mobile: false });
  await wait(200);
  // Menü über die Schnittstelle an den Rand legen
  await js(`(async () => { window.__m = (await import('${base}/src/befehle/befehle.js')).kontextmenue({ x: 1435, y: 515 }, [{ titel: 'Eins' }, { titel: 'Zwei', untermenue: [{ titel: 'A' }, { titel: 'B' }, { titel: 'C' }] }, '-', { titel: 'Drei' }]); })()`);
  await taste("ArrowDown"); await taste("ArrowDown"); await taste("ArrowRight");
  m = await menues();
  ok("Am Rand: Menü und Untermenü klappen nach links und oben", m.length === 2 && m.every((x) => imFenster(x, 1440, 520)) && m[1].r <= m[0].l + 12, JSON.stringify(m.map((x) => [x.l, x.t, x.r, x.b])));
  await shot("9-menue-rand");
  await taste("Escape"); await taste("Escape");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // hell und schmal
  await js("document.getElementById('thema').value = 'light'; document.getElementById('thema').dispatchEvent(new Event('change'))");
  await taste("k", 2);
  await tippe("Fr 10:30 Telefonat 30m");
  await wait(250);
  await shot("10-hell");
  await taste("Escape");
  await js("document.getElementById('thema').value = 'dark'; document.getElementById('thema').dispatchEvent(new Event('change'))");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  await wait(300);
  await taste("k", 2);
  await tippe("neu");
  await wait(200);
  const fs = await box(".pb-fenster");
  ok("Schmal (390 px): Fenster passt", fs.x >= 0 && fs.x + fs.w <= 390, JSON.stringify(fs));
  await shot("11-schmal");
  await taste("Escape");
  const errs = errors.filter((x) => !String(x).includes("favicon.ico"));
  ok("Keine Fehler in der Konsole", errs.length === 0, errs.join(" || ").slice(0, 600));
} catch (e) {
  check.push("ABBRUCH " + (e?.stack || e));
} finally {
  writeFileSync(join(out, "ergebnis.txt"), check.join("\n") + "\n");
  console.log(check.join("\n"));
  try { ws?.close(); } catch { /* egal */ }
  stop(); srv?.ende();
  process.exit(check.some((c) => !c.startsWith("OK")) ? 1 : 0);
}
