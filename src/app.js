// Planer: Kalender über die claude.ai-Verbindung „Google Calendar“, dazu die Bereiche
// Planer (src/board.js) und Mail (src/mail/). Werte aus Verbindungen nur per textContent.
import * as z from "./zeit.js";
import * as p from "./planer.js";
import * as lb from "./logbuch.js";
import * as wh from "./wiederholung.js";
import { initPlaner } from "./board.js";
import * as nv from "./navverlauf.js";
import { bereichsTaste } from "./kuerzel.js";
import { uiSize } from "./planfilter.js";
import { mountBefehle, kontextmenue, filtere } from "./befehle/befehle.js";

const SERVER = "Google Calendar";
let HOUR = 100, PXMIN = HOUR / 60; // Stundenhöhe in px (Strg + Mausrad ändert sie, siehe setZoom)
const STEP = 15; // Raster beim Ziehen: 15 Minuten
function applyZoom(h) { HOUR = h; PXMIN = h / 60; document.documentElement.style.setProperty("--hour", `${h}px`); }
const PALETTE = [
  ["#039be5", "Pfau"], ["#0b8043", "Basilikum"], ["#7986cb", "Lavendel"], ["#f4511e", "Mandarine"],
  ["#8e24aa", "Weintraube"], ["#e67c73", "Flamingo"], ["#f6bf26", "Banane"], ["#33b679", "Salbei"],
  ["#3f51b5", "Heidelbeere"], ["#d50000", "Tomate"], ["#616161", "Graphit"], ["#795548", "Kakao"],
];
const EVCOL = { 1: "#7986cb", 2: "#33b679", 3: "#8e24aa", 4: "#e67c73", 5: "#f6bf26", 6: "#f4511e", 7: "#039be5", 8: "#616161", 9: "#3f51b5", 10: "#0b8043", 11: "#d50000" };
const DENY = new Set(["needs_reauth", "server_not_connected", "blocked_by_policy", "approval_required", "not_in_manifest", "not_granted", "capability_disabled", "capability_removed", "selection_required", "consent_required", "user_changed"]);
const EVENT_TYPES = ["DEFAULT", "OUT_OF_OFFICE", "FOCUS_TIME", "WORKING_LOCATION", "BIRTHDAY", "FROM_GMAIL"];
const REPEAT = { daily: "RRULE:FREQ=DAILY", weekdays: "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", weekly: "RRULE:FREQ=WEEKLY", monthly: "RRULE:FREQ=MONTHLY", yearly: "RRULE:FREQ=YEARLY" };
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const fgFor = (hex) => {
  const v = parseInt(hex.slice(1), 16), r = v >> 16 & 255, g = v >> 8 & 255, b = v & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.66 ? "#1f1f1f" : "#ffffff";
};
const fmtMerk = new Map(); // ein Formatierer je Muster: neu bauen kostet weit mehr als formatieren
const fmtFuer = (opts) => { const s = JSON.stringify(opts); let f = fmtMerk.get(s); if (!f) fmtMerk.set(s, f = new Intl.DateTimeFormat("de-DE", { ...opts, timeZone: "UTC" })); return f; };
const fmtD = (key, opts) => { const [y, m, d] = key.split("-").map(Number); return fmtFuer(opts).format(new Date(Date.UTC(y, m - 1, d))); };
const minOf = (hhmm) => { const [h, m] = String(hhmm || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };

// ---------- Vorlieben: im Browser für den schnellen Start, zusätzlich im Artefakt-Speicher ----------
const pref = (() => { try { return JSON.parse(localStorage.getItem("planer.v1")) || {}; } catch { return {}; } })();
// „Posteingang von selbst ordnen“ (KI) ist für neue Nutzer aus. Wer den Planer schon nutzt, behält sein Verhalten: der alte
// Schalter im Mail-Bereich, sonst an. Ein leerer Browser entscheidet erst, wenn der Speicher geladen ist (mailKiKlaeren).
if (typeof pref.mailKi !== "boolean" && !pref.mailKiOffen) {
  let alt = null, neu = true;
  try { neu = localStorage.getItem("planer.v1") == null; alt = JSON.parse(localStorage.getItem("planer.mail.ansicht.v1"))?.autoOrder; } catch { /* dann wie neu */ }
  if (typeof alt === "boolean") pref.mailKi = alt; else if (neu) pref.mailKiOffen = true; else pref.mailKi = true;
}
const VIEWS = /^(tag|woche|monat|agenda|t[2-9])$/;
const UI_KEYS = ["theme", "accent", "view", "ndays", "hidden", "colors", "weekends", "showDeclined", "showDue", "logbuch", "sets", "navSmall", "winFull", "planGroup", "chips", "uiSize", "mailKi", "arbeitAus", "morgen", "erinnern"];
// gehören zum Gerät (Ansicht, Größe, Fenster) und bleiben im Browser; die übrigen gleichen die Geräte ab
const DEVICE_KEYS = new Set(["view", "ndays", "navSmall", "winFull", "uiSize"]);
const SYNC_KEYS = UI_KEYS.filter((k) => !DEVICE_KEYS.has(k));
/** Geteilte Oberflächen-Einstellungen mit Zeitstempel, so wie sie im eigenen Dokument stehen. */
const uiShared = () => ({ ...Object.fromEntries(SYNC_KEYS.filter((k) => pref[k] !== undefined).map((k) => [k, pref[k]])), at: pref.uiAt || 0 });
const sharedSig = () => JSON.stringify(SYNC_KEYS.map((k) => pref[k]));
function cleanPref() {
  pref.view = VIEWS.test(pref.view || "") ? pref.view : "woche";
  pref.ndays = /^t[2-9]$/.test(pref.ndays || "") ? pref.ndays : "t3";
  pref.hidden = Array.isArray(pref.hidden) ? pref.hidden.filter((x) => typeof x === "string") : [];
  pref.colors = pref.colors && typeof pref.colors === "object" ? pref.colors : {};
  pref.theme = ["dunkel", "hell", "system"].includes(pref.theme) ? pref.theme : "dunkel";
  pref.accent = ["blau", "violett", "magenta"].includes(pref.accent) ? pref.accent : "violett";
  pref.sets = Array.isArray(pref.sets) ? pref.sets.filter((s) => s && typeof s.name === "string" && Array.isArray(s.hidden)) : [];
  pref.area = ["kalender", "planer", "mail"].includes(pref.area) ? pref.area : "kalender";
  pref.uiSize = uiSize(pref.uiSize);
  pref.chips = pref.chips && typeof pref.chips === "object" ? pref.chips : {};
  if (typeof pref.mailKi !== "boolean") delete pref.mailKi;
  delete pref.planDays; // feste Tageszahl gibt es nicht mehr, Zeitraum wird in Mein Tag gewählt
}
cleanPref();
applyZoom(z.zoomAusPref(pref));
const THEME = { dunkel: "dark", hell: "light", system: "system" };
function applyTheme() {
  const r = document.documentElement;
  r.dataset.theme = THEME[pref.theme];
  r.dataset.accent = pref.accent;
  r.style.zoom = pref.uiSize === 100 ? "" : String(pref.uiSize / 100); // Oberflächengröße
  const t = pref.theme === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : THEME[pref.theme];
  M?.api?.setTheme?.(t);
}
const M = { api: null, loading: null }; // Mail-Bereich
applyTheme();
let uiTimer = 0, uiSig = sharedSig();
// Letzter gemeinsamer Stand mit den anderen Geräten, je Schlüssel: Was davon abweicht, wurde hier geändert und ist noch nicht drüben.
const uiWert = (k) => JSON.stringify(pref[k]);
const uiBasis = { at: pref.uiAt || 0, werte: Object.fromEntries(SYNC_KEYS.map((k) => [k, uiWert(k)])) };
const uiOffen = () => SYNC_KEYS.some((k) => uiWert(k) !== uiBasis.werte[k]);
function uiSpaeter() { clearTimeout(uiTimer); uiTimer = setTimeout(() => planer?.saveUi(), 1500); }
function savePref(local) {
  try { localStorage.setItem("planer.v1", JSON.stringify(pref)); } catch { /* ohne Speicher geht es auch */ }
  if (local) return;
  const sig = sharedSig();
  if (sig === uiSig) return; // nur Werte des Geräts geändert: nichts abzugleichen
  uiSig = sig;
  pref.uiAt = Date.now();
  try { localStorage.setItem("planer.v1", JSON.stringify(pref)); } catch { /* egal */ }
  uiSpaeter();
}
/** Einstellungen aus dem Speicher übernehmen, wenn sie neuer sind als der letzte gemeinsame Stand. Was hier inzwischen
 *  geändert wurde, bleibt, außer dasselbe Feld wurde auf einem anderen Gerät später geändert. */
function applyUi(ui) {
  if (!(ui?.at > uiBasis.at)) return;
  const hierNeuer = (pref.uiAt || 0) > ui.at, behalten = new Map();
  for (const k of SYNC_KEYS) {
    // fehlt der Schlüssel drüben, bleibt eine eigene, noch nicht geschriebene Änderung als offen vermerkt
    if (ui[k] === undefined) { if (uiWert(k) !== uiBasis.werte[k]) behalten.set(k, uiBasis.werte[k]); continue; }
    const drueben = JSON.stringify(ui[k]), hier = uiWert(k) !== uiBasis.werte[k];
    // die KI-Wahl eines anderen Geräts gilt nur, solange hier noch keine getroffen ist
    if ((k === "mailKi" && typeof pref.mailKi === "boolean") || (hier && (hierNeuer || drueben === uiBasis.werte[k]))) { if (hier) behalten.set(k, drueben); } else pref[k] = ui[k];
  }
  cleanPref();
  uiBasis.at = ui.at;
  for (const k of SYNC_KEYS) uiBasis.werte[k] = behalten.has(k) ? behalten.get(k) : uiWert(k);
  // bleibt etwas von hier übrig, geht der gemeinsame Stand noch einmal hinaus, sonst hat ein laufender Zeitgeber nichts mehr zu tun
  if (uiOffen()) { pref.uiAt = Math.max(pref.uiAt || 0, ui.at + 1); uiSpaeter(); } else { pref.uiAt = ui.at; clearTimeout(uiTimer); }
  uiSig = sharedSig();
  savePref(true);
  applyTheme(); applyNav();
  syncWatches(); renderSide(); schedule(); // Ansicht und Größe gehören zum Gerät und springen nicht mit
}

// ---------- Zustand ----------
const S = {
  view: pref.view, anchor: z.dayKey(Date.now()), mini: null, area: pref.area, lastArea: pref.area === "mail" ? "kalender" : pref.area,
  mcp: null, conn: "pending", connErr: null,
  cals: [], access: {}, data: new Map(), watches: new Map(),
  drag: null, dirty: false, scrollTop: null, today: z.dayKey(Date.now()), preview: null,
};
const hidden = (id) => pref.hidden.includes(id);
const calColor = (id) => pref.colors[id] || PALETTE[Math.max(0, S.cals.findIndex((c) => c.id === id)) % PALETTE.length][0];
const evColor = (e) => EVCOL[e.raw?.colorId] || calColor(e.calId);
const writable = (calId) => ["owner", "writer"].includes(S.access[calId]);
const editable = (e) => writable(e.calId) && !["FROM_GMAIL", "BIRTHDAY", "WORKING_LOCATION"].includes(e.raw?.eventType)
  && (e.raw?.organizer?.self !== false || e.raw?.guestsCanModify === true);
const guestList = (e) => (e.raw?.attendees || []).filter((a) => a && !a.self && !a.resource && typeof a.email === "string");
const guests = (e) => guestList(e).length > 0;
const selfAtt = (e) => (e.raw?.attendees || []).find((a) => a?.self);
const declined = (e) => selfAtt(e)?.responseStatus === "declined";
const calName = (id) => String(S.cals.find((c) => c.id === id)?.summary ?? "Kalender");
/** Abonnierter Google-Kalender „Kalenderwochen“: die KW rechnet der Planer selbst und zeigt sie in der Ecke. */
const isWeekNumCal = (id) => /#weeknum@group\.v\.calendar\.google\.com$/.test(String(id));
/** Geladene Termine der sichtbaren Kalender. shown: so, wie sie gezeichnet werden (ohne abgesagte, wenn ausgeschaltet,
 *  ohne die Termine aus „Kalenderwochen“). */
const allEvents = (shown) => {
  const out = [];
  for (const c of S.cals) if (!hidden(c.id) && !(shown && isWeekNumCal(c.id))) for (const e of S.data.get(c.id)?.events || []) if (!shown || pref.showDeclined !== false || !declined(e)) out.push(e);
  return out;
};
const findEv = (key) => { const [calId] = key.split("|"); return (S.data.get(calId)?.events || []).find((e) => e.key === key); };
const isArea = (a) => S.area === a;

// ---------- Texte zu Fehlern ----------
function errText(e) {
  const c = e?.code || e;
  switch (c) {
    case "server_not_connected": return "Google Kalender ist in claude.ai nicht verbunden. Unter Einstellungen, Connectors Google Calendar hinzufügen.";
    case "needs_reauth": return "Die Verbindung zu Google Kalender ist abgelaufen. In claude.ai unter Einstellungen, Connectors neu verbinden.";
    case "selection_required": return "Es gibt mehrere Google-Kalender-Verbindungen. Bitte in claude.ai eine auswählen.";
    case "not_in_manifest": case "consent_required": return "Der Zugriff auf Google Kalender ist für diese Seite nicht erlaubt.";
    case "approval_required": return "Die Seite braucht deine Zustimmung zur Kalender-Verbindung.";
    case "blocked_by_policy": return "Deine Organisation erlaubt diese Verbindung nicht.";
    case "server_unavailable": return "Google Kalender antwortet gerade nicht. Gleich noch einmal versuchen.";
    case "user_changed": return "Das Konto wurde gewechselt. Bitte die Seite neu laden.";
    case "not_granted": case "capability_disabled": case "capability_removed": return "Diese Ansicht kann keine Verbindungen nutzen. Den Planer in der Claude-App oder auf claude.ai öffnen.";
    case "tool_error": return "Google hat abgelehnt: " + String(e?.message || "ohne Begründung").slice(0, 200);
    default: return "Fehler bei Google Kalender (" + String(c || "unbekannt") + ").";
  }
}

function banner(text, bad, action) {
  const b = $("banner");
  b.textContent = "";
  if (!text) { b.hidden = true; return; }
  b.hidden = false;
  b.className = bad ? "banner bad" : "banner";
  b.append(el("span", null, text));
  if (action) { const btn = el("button", "btn", action.label); btn.type = "button"; btn.onclick = action.run; b.append(btn); }
}

// Meldung unten: als Popover, damit sie auch über offenen Fenstern liegt
let toastTimer = 0;
const toastEl = $("toast");
/** Kasten über einem offenen Fenster: Alles außerhalb ist dort gesperrt, darum wandert er hinein und beim Schließen zurück. */
function nachOben(n, offen) {
  const d = [...document.querySelectorAll("dialog:modal")].at(-1), ort = d || document.body;
  if (n.parentNode === ort) return;
  ort.append(n);
  if (!d) return;
  const hin = (wo) => { const zeigen = offen(); wo.append(n); if (zeigen) try { n.showPopover(); } catch { n.hidden = false; } };
  // Fenster zeichnen sich neu und leeren sich dabei: dann gleich wieder hinein
  const wache = new MutationObserver(() => { if (!n.parentNode && n === toastEl) hin(d); });
  wache.observe(d, { childList: true });
  d.addEventListener("close", () => { wache.disconnect(); if (n.parentNode === d) hin(document.body); }, { once: true });
}
function toast(text, undo) {
  nachOben(toastEl, () => !!toastTimer);
  const t = toastEl, u = t.querySelector("#t-undo");
  t.querySelector("#t-text").textContent = text;
  u.hidden = !undo;
  u.onclick = () => { hideToast(); undo?.(); };
  try { if (t.matches(":popover-open")) t.hidePopover(); t.showPopover(); } catch { t.hidden = false; }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undo ? 10000 : 5000);
}
function hideToast() { const t = toastEl; clearTimeout(toastTimer); toastTimer = 0; try { t.hidePopover(); } catch { t.hidden = true; } }

// ---------- Verbindung und Daten ----------
let stopped = false;
async function loadCals(fresh) {
  if (!S.mcp || stopped) return;
  try {
    const r = await S.mcp.callTool(SERVER, "list_calendars", { pageSize: 250 },
      { cache: fresh ? { staleTime: 0, gcTime: 864e5, refresh: true } : { staleTime: 3e5, gcTime: 864e5 } });
    const list = (r.payload?.calendars || []).filter((c) => c && typeof c.id === "string");
    const rank = (c) => (c.id.includes("#") ? 2 : c.id.includes("@group.") ? 1 : 0);
    S.cals = list.sort((a, b) => rank(a) - rank(b));
    for (const c of S.cals) if (typeof c.accessRole === "string" && !S.access[c.id]) S.access[c.id] = c.accessRole;
    S.conn = "ok"; S.connErr = null;
    banner(S.cals.length ? "" : "Keine Kalender gefunden.");
  } catch (e) {
    if (e?.code === "user_changed") return stop();
    S.conn = "err"; S.connErr = e;
    const again = e?.code === "approval_required" || e?.code === "upstream_error";
    banner(errText(e), true, again || e?.retryable ? { label: "Erneut versuchen", run: () => loadCals(true) } : null);
  }
  renderSide(); syncWatches(); render();
}
/** Konto gewechselt: nichts mehr zeigen und keine Aufrufe mehr. */
function stop() {
  stopped = true;
  for (const w of S.watches.values()) w.unsub();
  S.watches.clear(); S.data.clear(); S.cals = [];
  banner(errText("user_changed"), true, { label: "Neu laden", run: () => location.reload() });
  renderSide(); render();
}

function rangeInput(calId) {
  const { from, days } = z.viewRange(S.view, S.anchor);
  return { calendarId: calId, startTime: z.isoDay(from), endTime: z.isoDay(z.addDays(from, days)), timeZone: z.TZ, pageSize: 250, eventType: EVENT_TYPES };
}

function syncWatches() {
  if (!S.mcp || stopped) return;
  const { from, days } = z.viewRange(S.view, S.anchor);
  const sig = `${from}/${days}`;
  for (const [id, w] of S.watches) {
    if (w.sig !== sig || hidden(id) || !S.cals.some((c) => c.id === id)) { w.unsub(); S.watches.delete(id); }
  }
  for (const c of S.cals) {
    if (hidden(c.id) || S.watches.has(c.id)) continue;
    const input = rangeInput(c.id);
    const w = { sig, unsub: () => {} };
    S.watches.set(c.id, w);
    w.unsub = S.mcp.watchTool(SERVER, "list_events", input, (ev) => onEvents(c.id, sig, input, ev),
      { cache: { staleTime: 6e4, gcTime: 864e5 }, refetchInterval: 3e5 });
  }
}

const normAll = (items, calId) => {
  const out = [];
  for (const x of items) {
    if (!x || typeof x.id !== "string" || x.status === "cancelled" || !(x.start?.dateTime || x.start?.date)) continue;
    const e = z.normEvent(x, calId);
    if (Number.isFinite(e.startMs) && Number.isFinite(e.endMs)) out.push(e);
  }
  return out;
};

async function onEvents(calId, sig, input, ev) {
  if (S.watches.get(calId)?.sig !== sig) return;
  if (ev.type === "data") {
    const pl = ev.result?.payload || {};
    let items = Array.isArray(pl.events) ? pl.events : [];
    if (typeof pl.accessRole === "string") S.access[calId] = pl.accessRole;
    let token = pl.nextPageToken, guard = 0, partial = false;
    while (token && guard++ < 8) {
      try {
        const r = await S.mcp.callTool(SERVER, "list_events", { ...input, pageToken: token });
        items = items.concat(r.payload?.events || []);
        token = r.payload?.nextPageToken;
      } catch { partial = true; break; }
    }
    if (token) partial = true; // mehr als acht Seiten: als unvollständig merken (Befund 22)
    if (S.watches.get(calId)?.sig !== sig) return;
    S.data.set(calId, { events: normAll(items, calId), error: null, partial, sig, storedAt: ev.result?.cache?.storedAt || Date.now() });
  } else {
    const code = ev.error?.code || "upstream_error";
    if (code === "user_changed") return stop();
    const cur = S.data.get(calId) || { events: [] };
    S.data.set(calId, { events: DENY.has(code) ? [] : cur.events, error: code, sig: cur.sig, storedAt: cur.storedAt });
  }
  const errs = S.cals.filter((c) => !hidden(c.id)).map((c) => S.data.get(c.id)?.error).filter(Boolean);
  if (errs.length && errs.length === S.cals.filter((c) => !hidden(c.id)).length && errs.every((x) => x === errs[0])) {
    banner(errText(errs[0]), true, errs[0] === "approval_required"
      ? { label: "Zugriff erlauben", run: () => S.mcp.callTool(SERVER, "list_events", rangeInput(S.cals[0].id)).then(refresh, (e) => banner(errText(e), true)) }
      : { label: "Neu laden", run: () => refresh() });
  } else if (S.conn === "ok") banner("");
  renderSide();
  planer?.onEvents();
  schedule();
}

const refresh = () => S.mcp?.invalidate(SERVER, "list_events").catch(() => {});

/** Termine eines Zeitraums gezielt laden, unabhängig von der Ansicht (fürs Planen, Befund 5). */
async function rangeEvents(from, days) {
  // Beim Start ist die Kalenderliste noch unterwegs: darauf warten, sonst sähe der Tag leer aus und würde überplant
  for (let i = 0; i < 50 && S.mcp && !S.cals.length && S.conn !== "ok" && S.conn !== "err"; i++) await new Promise((r) => setTimeout(r, 200));
  if (!S.mcp || (!S.cals.length && S.conn !== "ok")) return { events: [], failed: true };
  let failed = false;
  // „Kalenderwochen“ hat nur Ganztagstermine, zeigt die KW selbst und belegt keine Zeit
  const lists = await Promise.all(S.cals.filter((c) => !hidden(c.id) && !isWeekNumCal(c.id)).map(async (c) => {
    const input = { calendarId: c.id, startTime: z.isoDay(from), endTime: z.isoDay(z.addDays(from, days)), timeZone: z.TZ, pageSize: 250 };
    try {
      let r = await S.mcp.callTool(SERVER, "list_events", input, { cache: { staleTime: 3e4, gcTime: 6e5 } });
      let items = r.payload?.events || [];
      for (let i = 0; r.payload?.nextPageToken && i < 4; i++) {
        r = await S.mcp.callTool(SERVER, "list_events", { ...input, pageToken: r.payload.nextPageToken });
        items = items.concat(r.payload?.events || []);
      }
      return normAll(items, c.id);
    } catch (e) { if (!DENY.has(e?.code)) failed = true; return []; }
  }));
  const events = lists.flat();
  // eben angelegte, noch nicht bestätigte Termine zählen mit
  const a = z.wallToMs(from, 0), b = z.wallToMs(z.addDays(from, days), 0);
  for (const e of allEvents()) if (e.saving && e.endMs > a && e.startMs < b && !events.some((x) => x.id === e.id)) events.push(e);
  return { events, failed };
}
/** Einen Termin gezielt nachsehen: gefunden, sicher weg oder unklar. */
async function lookupEvent(calId, eventId) {
  try {
    const r = await S.mcp.callTool(SERVER, "get_event", { calendarId: calId, eventId }, { cache: { staleTime: 0, gcTime: 6e4 } });
    const raw = r.payload?.event || r.payload;
    if (!raw || raw.status === "cancelled") return { state: "gone" };
    const e = normAll([raw], calId)[0];
    return e ? { state: "found", e } : { state: "unknown" };
  } catch (err) {
    if (err?.code === "tool_error" && /not.?found|404|deleted|gelöscht/i.test(String(err?.message || ""))) return { state: "gone" };
    return { state: "unknown" };
  }
}

// ---------- Schreiben ----------
function replaceLocal(old, raw) {
  const d = S.data.get(old.calId);
  if (!d) return null;
  const i = d.events.findIndex((x) => x.key === old.key);
  if (raw === null) { if (i >= 0) d.events.splice(i, 1); return null; }
  const n = z.normEvent(raw, old.calId);
  n.saving = true;
  if (i >= 0) d.events[i] = n; else d.events.push(n);
  return n;
}
const rawTimed = (e, s, t) => ({ ...e.raw, start: { dateTime: new Date(s).toISOString() }, end: { dateTime: new Date(t).toISOString() } });
const rawAllDay = (e, a, b) => ({ ...e.raw, start: { date: a }, end: { date: b } });

async function write(tool, input, okText, onFail, undo) {
  try {
    const res = await S.mcp.callTool(SERVER, tool, input);
    if (okText) toast(okText, undo);
    return res;
  } catch (err) {
    const c = err?.code;
    if (c === "user_changed") { stop(); return null; }
    if (c === "server_unavailable" || c === "upstream_error" || c === "cancelled") {
      toast("Unklar, ob Google die Änderung gespeichert hat. Die Ansicht wird neu geladen.");
    } else { onFail?.(); toast(errText(err)); }
    return null;
  } finally { refresh(); render(); }
}

/** Verschieben oder Länge ändern, mit Rückfrage zu Gästen und Rückgängig. */
async function commitMove(e, next) {
  const notify = guests(e) ? await askNotify(e) : undefined;
  if (notify === null) { render(); return; }
  const prev = e.allDay ? { startKey: e.startKey, endKey: e.endKey } : { startMs: e.startMs, endMs: e.endMs };
  const timeIn = e.allDay ? z.allDayInput(next.startKey, next.endKey) : z.timedInput(next.startMs, next.endMs);
  const input = { calendarId: e.calId, eventId: e.id, ...timeIn };
  if (notify !== undefined) input.notificationLevel = notify ? "ALL" : "NONE";
  const n = replaceLocal(e, e.allDay ? rawAllDay(e, next.startKey, next.endKey) : rawTimed(e, next.startMs, next.endMs));
  planer?.onEventMoved(e, next);
  render();
  const undo = () => {
    const cur = findEv(e.key) || n;
    if (cur) commitMoveDirect(cur, prev, notify);
  };
  await write("update_event", input, "Termin geändert", () => { replaceLocal(n || e, e.raw); planer?.onEventMoved(e, prev); }, undo);
}
async function commitMoveDirect(e, to, notify) {
  const timeIn = e.allDay ? z.allDayInput(to.startKey, to.endKey) : z.timedInput(to.startMs, to.endMs);
  const input = { calendarId: e.calId, eventId: e.id, ...timeIn };
  if (notify !== undefined) input.notificationLevel = notify ? "ALL" : "NONE";
  replaceLocal(e, e.allDay ? rawAllDay(e, to.startKey, to.endKey) : rawTimed(e, to.startMs, to.endMs));
  planer?.onEventMoved(e, to);
  render();
  await write("update_event", input, "Rückgängig gemacht", () => replaceLocal(e, e.raw));
}

// ---------- Darstellung ----------
let raf = 0;
function schedule() {
  if (S.drag) { S.dirty = true; return; }
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); });
}

/** Tage der Ansicht; in der Woche ohne Wochenende, wenn so eingestellt. */
function shownDays(from, days) {
  const all = Array.from({ length: days }, (_, i) => z.addDays(from, i));
  return S.view === "woche" && pref.weekends === false ? all.filter((k) => z.weekday(k) < 5) : all;
}

function render() {
  if (S.drag) { S.dirty = true; return; }
  for (const b of document.querySelectorAll("#calview .seg button")) b.setAttribute("aria-pressed", String(b.dataset.v === S.view || (b.dataset.v === "x" && /^t\d$/.test(S.view))));
  $("v-x").textContent = `${pref.ndays.slice(1)} Tage`;
  $("b-logbuch").setAttribute("aria-pressed", String(pref.logbuch === true));
  $("b-arbeit").hidden = !planer?.hatArbeit();
  $("b-arbeit").setAttribute("aria-pressed", String(!pref.arbeitAus));
  const { from, days } = z.viewRange(S.view, S.anchor);
  const t = $("title");
  t.textContent = ""; t.removeAttribute("title");
  if (S.view === "monat") t.append(fmtD(S.anchor, { month: "long", year: "numeric" }));
  else if (S.view === "tag") { // kurz, damit er neben den Knöpfen nicht abgeschnitten wird; ganz im Tooltip
    t.append(fmtD(S.anchor, { weekday: "short", day: "numeric", month: "long", ...(S.anchor.slice(0, 4) === S.today.slice(0, 4) ? {} : { year: "numeric" }) }));
    t.title = fmtD(S.anchor, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  else {
    const last = z.addDays(from, days - 1);
    const yr = (k) => (k.slice(0, 4) === S.today.slice(0, 4) ? {} : { year: "numeric" });
    t.append(from.slice(0, 7) === last.slice(0, 7) ? fmtD(from, { month: "long", year: "numeric" })
      : `${fmtD(from, { month: "short", ...(from.slice(0, 4) === last.slice(0, 4) ? {} : yr(from)) })} – ${fmtD(last, { month: "short", ...yr(last) })}`);
  }
  renderMini();
  if (!isArea("kalender")) return; // ausgeblendet nicht zeichnen, beim Wechsel wird nachgeholt
  const v = $("view");
  const keep = v.querySelector(".wk-scroll");
  if (keep && keep.clientHeight) S.scrollTop = keep.scrollTop;
  const fokus = v.contains(document.activeElement) ? document.activeElement.dataset.k : null; // Neuzeichnen soll die Tastatur nicht verlieren
  v.textContent = "";
  if (S.view === "monat") renderMonth(v, from);
  else if (S.view === "agenda") renderAgenda(v, from, days);
  else renderWeek(v, shownDays(from, days));
  if (fokus) v.querySelector(`[data-k="${CSS.escape(fokus)}"]:is(.ev,.chip,.ag-row,button)`)?.focus({ preventScroll: true });
}

function renderMini() {
  const m = S.mini || z.monthStart(S.anchor);
  $("m-title").textContent = fmtD(m, { month: "long", year: "numeric" });
  const g = $("m-grid");
  g.textContent = "";
  for (const w of ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]) g.append(el("span", null, w));
  const { from, days } = z.viewRange(S.view, S.anchor);
  const start = z.weekStart(m);
  for (let i = 0; i < 42; i++) {
    const k = z.addDays(start, i);
    const b = el("button", null, String(+k.slice(8)));
    b.type = "button";
    b.dataset.k = k;
    b.setAttribute("aria-label", fmtD(k, { weekday: "long", day: "numeric", month: "long" }));
    if (k.slice(0, 7) !== m.slice(0, 7)) b.classList.add("out");
    if (S.view !== "monat" && z.diffDays(from, k) >= 0 && z.diffDays(from, k) < days) b.classList.add("inrange");
    if (k === S.today) b.classList.add("today");
    g.append(b);
  }
}

function renderSide() {
  const ul = $("cal-list");
  ul.textContent = "";
  if (!S.cals.length) { ul.append(el("li", "ro", S.conn === "pending" ? "Wird geladen." : "Keine Kalender.")); renderSets(); return; }
  for (const c of S.cals) {
    const li = el("li");
    li.style.setProperty("--c", calColor(c.id));
    const lab = el("label");
    const cb = el("input");
    cb.type = "checkbox"; cb.checked = !hidden(c.id); cb.dataset.cal = c.id;
    cb.onchange = () => {
      pref.hidden = cb.checked ? pref.hidden.filter((x) => x !== c.id) : [...pref.hidden, c.id];
      savePref(); syncWatches(); renderSide(); render();
    };
    lab.append(cb, el("span", "box"), el("span", "nm", String(c.summary ?? c.id)));
    li.append(lab);
    const d = S.data.get(c.id);
    if (d?.error && !hidden(c.id)) {
      const w = el("button", "warn linkbtn", "Fehler, neu laden");
      w.type = "button"; w.title = errText(d.error);
      w.onclick = () => refresh();
      li.append(w);
    } else if (S.access[c.id] && !writable(c.id)) li.append(el("span", "ro", "nur lesen"));
    const sw = el("button", "sw");
    sw.type = "button";
    sw.setAttribute("aria-label", "Farbe für " + String(c.summary ?? "Kalender"));
    sw.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
    sw.onclick = (ev) => openPalette(c.id, ev.currentTarget);
    li.append(sw);
    ul.append(li);
  }
  const fresh = Math.min(...S.cals.filter((c) => !hidden(c.id)).map((c) => S.data.get(c.id)?.storedAt || Infinity));
  $("cal-fresh").textContent = Number.isFinite(fresh) ? `Stand ${new Intl.DateTimeFormat("de-DE", { timeStyle: "short", timeZone: z.TZ }).format(new Date(fresh))} Uhr` : "";
  renderSets();
}

/** Kalender-Sets: gespeicherte Auswahl sichtbarer Kalender. */
function renderSets() {
  const box = $("cal-sets");
  box.textContent = "";
  const sel = el("select");
  sel.id = "set-pick"; sel.setAttribute("aria-label", "Kalender-Set wählen");
  const cur = pref.sets.find((s) => s.hidden.length === pref.hidden.length && s.hidden.every((x) => pref.hidden.includes(x)));
  const o0 = el("option", null, pref.sets.length ? "Set wählen" : "Noch kein Set"); o0.value = ""; sel.append(o0);
  pref.sets.forEach((s, i) => { const o = el("option", null, s.name); o.value = String(i); sel.append(o); });
  sel.value = cur ? String(pref.sets.indexOf(cur)) : "";
  sel.disabled = !pref.sets.length;
  sel.onchange = () => { const s = pref.sets[+sel.value]; if (!s) return; pref.hidden = [...s.hidden]; savePref(); syncWatches(); renderSide(); render(); };
  const add = el("button", "linkbtn", "Als Set merken");
  add.type = "button"; add.id = "set-add";
  add.onclick = () => {
    const form = el("form", "set-form");
    const inp = el("input"); inp.type = "text"; inp.maxLength = 30; inp.placeholder = "Name, zum Beispiel Arbeit"; inp.setAttribute("aria-label", "Name des Sets"); inp.id = "set-name";
    form.append(inp);
    form.onsubmit = (ev) => { ev.preventDefault(); const n = inp.value.trim(); if (n) { pref.sets = [...pref.sets.filter((s) => s.name !== n), { name: n, hidden: [...pref.hidden] }]; savePref(); toast(`Set „${n}“ gemerkt`); } renderSets(); };
    inp.onblur = () => setTimeout(renderSets, 150);
    inp.onkeydown = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); renderSets(); } };
    add.replaceWith(form); inp.focus();
  };
  box.append(sel, add);
}

let palEl = null;
function closePalette() { palEl?.remove(); palEl = null; }
function openPalette(calId, anchorBtn) {
  closePalette();
  palEl = el("div", "pal");
  palEl.setAttribute("role", "dialog");
  palEl.setAttribute("aria-label", "Kalenderfarbe");
  for (const [hex, name] of PALETTE) {
    const b = el("button");
    b.type = "button"; b.style.background = hex; b.title = name; b.setAttribute("aria-label", name);
    b.setAttribute("aria-pressed", String(calColor(calId) === hex));
    b.onclick = () => { pref.colors[calId] = hex; savePref(); closePalette(); renderSide(); render(); };
    palEl.append(b);
  }
  document.body.append(palEl);
  const r = anchorBtn.getBoundingClientRect();
  palEl.style.left = Math.min(r.left, innerWidth - 230) + "px";
  palEl.style.top = Math.min(r.bottom + 4, innerHeight - 110) + "px";
  palEl.querySelector("button")?.focus();
}
document.addEventListener("pointerdown", (ev) => { if (palEl && !palEl.contains(ev.target) && !ev.target.closest(".sw")) closePalette(); });

function evTimeText(e, seg, key) {
  if (e.allDay) return "ganztägig";
  const a = z.hhmm(e.startMs), b = z.hhmm(e.endMs);
  if (seg && seg.from === 0 && e.startKey !== key) return seg.to === 1440 ? "ganzer Tag" : "bis " + b;
  if (seg && seg.to === 1440 && z.dayKey(e.endMs) !== key) return "ab " + a;
  return a === b ? a : `${a} – ${b}`;
}

function paintEv(n, e) {
  const c = evColor(e);
  n.style.setProperty("--c", c);
  n.style.setProperty("--fg", fgFor(c));
  n.dataset.k = e.key;
  if (!editable(e)) n.classList.add("ro");
  if (declined(e)) n.classList.add("declined");
  if (e.saving) n.classList.add("saving");
  if (D?.e?.key === e.key) n.classList.add("sel");
  if (planer?.isBlock(e)) { n.classList.add("blk"); if (planer.isDone(e)) n.classList.add("done"); }
  if (e.endMs <= Date.now()) n.classList.add("past");
  n.title = (e.title || "(Ohne Titel)") + ", " + calName(e.calId);
  alsKnopf(n);
}
/** Gezeichnete Kästen (Termin, Häkchen) mit der Tastatur erreichbar machen; Enter und Leertaste öffnen sie. */
function alsKnopf(n) { if (n.tagName === "BUTTON") return; n.tabIndex = 0; n.setAttribute("role", "button"); }
/** Fälligkeitsmarke einer Karte im Kalender. */
/** Kleines rundes Häkchen für eine erledigte Karte (Tag, Woche, Monat); Klick öffnet die Karte. */
function doneMark(m) {
  const d = el("div", "donemark");
  d.style.setProperty("--c", m.color);
  d.title = `${m.title}, erledigt ${z.hhmm(m.ms)} (Klick öffnet die Karte)`;
  d.dataset.id = m.id;
  alsKnopf(d); d.setAttribute("aria-label", d.title);
  d.onclick = (ev) => { ev.stopPropagation(); setArea("planer"); planer?.showCard(m.id); };
  d.innerHTML = '<svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="currentColor"/></svg>';
  return d;
}
function dueChip(c, cls) {
  const n = el("button", "chip due" + (c.late ? " late" : "") + (cls ? " " + cls : ""), c.title);
  n.type = "button";
  n.dataset.card = c.id;
  n.style.setProperty("--c", c.color);
  n.title = `Fällig: ${c.title}${c.plan ? " (" + c.plan + ")" : ""}`;
  return n;
}
const dueCards = (from, days) => (pref.showDue === false ? [] : planer?.dueCards(from, days) || []);

/** Höhe eines Terminblocks: so hoch wie die Dauer, 1 px Abstand zum nächsten, keine Mindesthöhe. */
const evH = (from, to) => Math.max(1, (to - from) * PXMIN - 1);
/** Terminblock nach Höhe einrichten (12 px Schrift, 14 px Zeile, 1 px Rahmen): ab zwei Zeilen
 *  bricht der Titel um und die Uhrzeit steht in der letzten Zeile, was übrig bleibt
 *  (höchstens 3 px) wird Abstand oben. Darunter Titel und Uhrzeit in einer Zeile, der Titel zuerst
 *  (Rückgabe true). Unter 16 px nur der Titel in kleiner Schrift, unter 12 px nur die Farbe;
 *  Titel und Uhrzeit stehen dann im Tooltip. */
function fitEv(box, h) {
  box.classList.remove("short", "mini", "tiny");
  box.style.paddingTop = "";
  if (h < 12) { box.classList.add("tiny"); return false; }
  if (h < 16) { box.classList.add("short", "mini"); return false; }
  const lines = Math.floor((h - 2) / 14);
  if (lines < 2) { box.classList.add("short"); return true; }
  box.style.setProperty("--tl", lines - 1);
  box.style.paddingTop = `${Math.min(3, h - 2 - lines * 14)}px`;
  return false;
}

/** Logbuch-Ebene an (nur Tag, mehrere Tage, Woche; braucht den Planer). */
const logOn = () => pref.logbuch === true && !!planer?.logDay;
function toggleArbeit() { pref.arbeitAus = !pref.arbeitAus; savePref(); render(); toast(pref.arbeitAus ? "Arbeitszeiten ausgeblendet. Beim Einplanen bleiben sie frei." : "Arbeitszeiten eingeblendet"); }
function toggleLogbuch() { pref.logbuch = !(pref.logbuch === true); savePref(); render(); toast(pref.logbuch ? "Logbuch eingeblendet" : "Logbuch ausgeblendet"); }

function renderWeek(v, days) {
  const n = days.length;
  const AZ = pref.arbeitAus ? [] : planer?.arbeitszeiten(days) || [];
  const LB = logOn() ? new Map(days.map((k) => [k, planer.logDay(k)])) : null;
  const wk = el("div", "wk");
  wk.style.setProperty("--n", n);
  const head = el("div", "wk-head");
  const w1 = z.isoWeek(days[0]), w2 = z.isoWeek(days[days.length - 1]);
  head.append(el("div", "kw", w1 === w2 ? `KW ${w1}` : `KW ${w1}–${w2}`));
  days.forEach((k) => {
    const b = el("button", "dh" + (k === S.today ? " today" : ""));
    b.type = "button"; b.dataset.k = k;
    b.setAttribute("aria-label", fmtD(k, { weekday: "long", day: "numeric", month: "long" }) + ", Tagesansicht");
    b.append(el("span", "wd", fmtD(k, { weekday: "short" }).replace(".", "")), el("span", "dn", String(+k.slice(8))));
    if (LB) {
      const L0 = LB.get(k), sum = lb.sumText(L0.sum) || (L0.entries.length ? "< 1 Min." : "");
      const s = el("span", "lbsum", sum);
      s.title = sum ? `Erfasst an diesem Tag: ${sum}` : "An diesem Tag nichts erfasst";
      b.append(s);
      b.setAttribute("aria-label", b.getAttribute("aria-label") + (sum ? `, erfasst ${sum}` : ""));
    }
    head.append(b);
  });
  const all = el("div", "wk-all");
  all.append(el("div", "wk-lab", "ganztags"));
  const alls = el("div", "alls");
  alls.style.setProperty("--n", n);
  for (let i = 0; i < n; i++) alls.append(el("div", "cell"));
  all.append(alls);

  const events = allEvents(true);
  const idx = new Map(days.map((k, i) => [k, i]));
  const first = days[0], last = days[n - 1];
  // Spanne in Spaltennummern (ohne Wochenende können Tage fehlen)
  const colRange = (a, b) => {
    let from = -1, to = -1;
    days.forEach((k, i) => { if (z.diffDays(a, k) >= 0 && z.diffDays(k, b) >= 0) { if (from < 0) from = i; to = i; } });
    return from < 0 ? null : { from, to };
  };
  const tops = [];
  for (const e of events) {
    if (!e.top || z.diffDays(first, e.endKey) <= 0 || z.diffDays(e.startKey, last) < 0) continue;
    const r = colRange(e.startKey, z.addDays(e.endKey, -1));
    if (r) tops.push({ e, id: e.key, ...r, order: e.startMs });
  }
  for (const c of dueCards(first, z.diffDays(first, last) + 1)) if (idx.has(c.due)) tops.push({ c, id: "due:" + c.id, from: idx.get(c.due), to: idx.get(c.due), order: 1e15 });
  const lanes = z.packLanes(tops);
  let maxLane = -1;
  for (const t of tops) {
    const lane = lanes.get(t.id);
    maxLane = Math.max(maxLane, lane);
    let c;
    if (t.c) c = dueChip(t.c);
    else { c = el("div", "chip", t.e.title || "(Ohne Titel)"); paintEv(c, t.e); }
    c.style.left = `calc(${(t.from / n) * 100}% + 2px)`;
    c.style.width = `calc(${((t.to - t.from + 1) / n) * 100}% - 5px)`;
    c.style.top = `${3 + lane * 24}px`;
    c.dataset.from = t.from;
    alls.append(c);
  }
  alls.style.minHeight = `${Math.max(28, (maxLane + 1) * 24 + 6)}px`;

  const sc = el("div", "wk-scroll");
  const body = el("div", "wk-body");
  const hours = el("div", "hours");
  hours.title = "Strg + Mausrad: zoomen";
  for (let h = 1; h < 24; h++) { const s = el("span", null, z.minToHhmm(h * 60)); s.style.top = `${h * HOUR}px`; hours.append(s); }
  const cols = el("div", "cols");
  cols.style.setProperty("--n", n);
  days.forEach((k, i) => {
    const col = el("div", "col" + (k === S.today ? " today" : ""));
    col.dataset.i = i; col.dataset.k = k;
    const segs = [];
    for (const e of events) {
      if (e.top) continue;
      const s = z.daySegment(e, k);
      // Termine ohne Dauer (Beginn = Ende) zeigt das Raster wie 15 Minuten, sonst wären sie unsichtbar
      if (s) segs.push({ e, id: e.key, from: s.from, to: s.to > s.from ? s.to : Math.min(1440, s.from + 15), seg: s });
    }
    const lay = z.layoutColumns(segs);
    for (const s of segs) {
      const L = lay.get(s.id);
      const box = el("div", "ev");
      paintEv(box, s.e);
      box.title = `${s.e.title || "(Ohne Titel)"}, ${evTimeText(s.e, s.seg, k)}, ${calName(s.e.calId)}`;
      const h = evH(s.from, s.to);
      // breiter als die eigene Spalte, wie in Google Kalender: spätere Spalten liegen darüber
      const span = L.col + L.span < L.cols ? Math.min(L.cols - L.col, L.span * 1.7) : L.span;
      // mit Logbuch: geplante Termine links (58 %), die erfassten Blöcke rechts daneben
      const W = LB ? 0.58 : 1;
      box.style.top = `${s.from * PXMIN + 1}px`;
      box.style.height = `${h}px`;
      box.style.left = `calc(${(L.col / L.cols) * 100 * W}% + 1px)`;
      box.style.width = `calc(${(span / L.cols) * 100 * W}% - ${L.col + span < L.cols ? 0 : 6}px)`;
      if (LB && box.classList.contains("blk")) {
        const st = planer.logState?.(s.e);
        box.classList.add("umriss");
        if (st) { box.classList.add("lb-" + st); box.title += { ja: ", fand statt", teil: ", teilweise erfasst", nein: ", nichts erfasst", offen: "" }[st]; }
      }
      if (L.cols > 1) box.style.zIndex = String(1 + L.col);
      const one = fitEv(box, h);
      box.append(el("b", null, (s.e.title || "(Ohne Titel)") + (one ? "," : "")), el("span", null, evTimeText(s.e, s.seg, k)));
      const endsHere = s.to === 1440 ? z.wallToMs(z.addDays(k, 1), 0) >= s.e.endMs : true;
      if (editable(s.e) && s.e.startKey === k && s.seg.from > 0) box.append(el("div", "grip gtop"));
      if (editable(s.e) && endsHere) box.append(el("div", "grip"));
      box.dataset.i = i;
      col.append(box);
    }
    for (const w of planer?.frameWindows(k) || []) {
      const a = z.wallMinutes(w.startMs), b = z.dayKey(w.endMs - 1) === k ? z.wallMinutes(w.endMs - 1) + 1 : 1440;
      const fr = el("div", "frame");
      fr.style.top = `${a * PXMIN}px`; fr.style.height = `${(b - a) * PXMIN}px`;
      fr.style.setProperty("--f", w.color);
      fr.append(el("span", null, w.name));
      col.prepend(fr);
    }
    for (const x of AZ) {
      const sg = z.daySegment(x, k);
      if (!sg) continue;
      const az = el("div", "arbeit");
      az.style.top = `${sg.from * PXMIN}px`; az.style.height = `${(sg.to - sg.from) * PXMIN}px`;
      az.append(el("span", null, `Arbeit ${z.hhmm(x.startMs)} – ${z.hhmm(x.endMs)}`));
      col.prepend(az);
    }
    for (const x of S.preview || []) {
      const sg = z.daySegment(x, k);
      if (!sg) continue;
      const pv = el("div", "ev prev");
      pv.style.top = `${sg.from * PXMIN + 1}px`;
      const ph = evH(sg.from, sg.to > sg.from ? sg.to : Math.min(1440, sg.from + 15));
      pv.style.height = `${ph}px`;
      pv.style.left = "1px"; pv.style.width = "calc(100% - 6px)";
      const one = fitEv(pv, ph);
      pv.append(el("b", null, (x.title || "(Ohne Titel)") + (one ? "," : "")), el("span", null, `${z.hhmm(x.startMs)} – ${z.hhmm(x.endMs)}`));
      col.append(pv);
    }
    for (const m of planer?.doneMarks?.(k, PXMIN) || []) {
      const d = doneMark(m);
      d.style.top = `${z.wallMinutes(m.ms) * PXMIN - 7}px`;
      d.style.right = `${3 + m.lane * 14}px`;
      col.append(d);
    }
    for (const x of LB?.get(k).entries || []) {
      const a = z.wallMinutes(x.startMs), b = z.dayKey(x.endMs - 1) === k ? z.wallMinutes(x.endMs - 1) + 1 : 1440;
      const lbx = el("button", "logblk" + (x.running ? " run" : ""), b - a >= 20 ? x.title : "");
      lbx.type = "button";
      lbx.dataset.id = x.id;
      lbx.style.top = `${a * PXMIN + 1}px`;
      lbx.style.height = `${Math.max(3, (b - a) * PXMIN - 1)}px`;
      lbx.style.setProperty("--c", x.color);
      if (x.color.startsWith("#")) lbx.style.setProperty("--fg", fgFor(x.color));
      lbx.title = `Erfasst: ${x.title}${x.plan ? " (" + x.plan + ")" : ""}, ${z.hhmm(x.startMs)} – ${x.running ? "läuft" : z.hhmm(x.endMs)} (Klick öffnet die Karte)`;
      lbx.setAttribute("aria-label", lbx.title);
      lbx.onclick = (ev) => { ev.stopPropagation(); setArea("planer"); planer?.showCard(x.id); };
      col.append(lbx);
    }
    if (k === S.today) { const now = el("div", "now"); now.style.top = `${z.wallMinutes(Date.now()) * PXMIN}px`; col.append(now); }
    cols.append(col);
  });
  body.append(hours, cols);
  sc.append(body);
  wk.append(head, all, sc);
  v.append(wk);
  sc.scrollTop = S.scrollTop ?? 7 * HOUR - 8; // beim Öffnen steht etwa 7 Uhr oben
  sc.onscroll = () => { if (sc.clientHeight) S.scrollTop = sc.scrollTop; };
}

/** Strg + Mausrad im Zeitraster: Stundenhöhe stufenweise ändern, die Uhrzeit unter dem Zeiger bleibt stehen. */
function setZoom(ev, sc) {
  const next = z.zoomStufe(HOUR, ev.deltaY < 0 ? 1 : -1);
  if (next === HOUR) return;
  const off = ev.clientY - sc.getBoundingClientRect().top;
  const min = (sc.scrollTop + off) / PXMIN;
  applyZoom(next);
  pref.zoom = next; savePref(true);
  S.scrollTop = Math.max(0, min * PXMIN - off);
  const keepTop = S.scrollTop;
  render();
  const n = document.querySelector(".wk-scroll");
  if (n) { n.scrollTop = keepTop; S.scrollTop = n.scrollTop; }
}
document.addEventListener("wheel", (ev) => {
  if (!ev.ctrlKey || S.drag) return;
  const sc = ev.target.closest?.(".wk-scroll");
  if (!sc || !ev.deltaY) return; // außerhalb des Kalenders zoomt der Browser wie gewohnt
  ev.preventDefault();
  setZoom(ev, sc);
}, { passive: false });

function renderMonth(v, from) {
  const mo = el("div", "mo");
  const head = el("div", "mo-head");
  for (const w of ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]) head.append(el("div", null, w));
  const grid = el("div", "mo-grid");
  const month = S.anchor.slice(0, 7);
  for (let i = 0; i < 42; i++) {
    const k = z.addDays(from, i);
    const c = el("div", "mc" + (k.slice(0, 7) !== month ? " out" : "") + (k === S.today ? " today" : ""));
    c.dataset.i = i;
    const d = el("button", "d", String(+k.slice(8)));
    d.type = "button"; d.dataset.k = k;
    d.setAttribute("aria-label", fmtD(k, { weekday: "long", day: "numeric", month: "long" }) + ", Tagesansicht");
    c.append(d);
    if (i % 7 === 0) c.append(el("span", "mkw", "KW " + z.isoWeek(k)));
    // Erledigtes oben rechts im Tag: bis zu drei Häkchen, dahinter die Anzahl der übrigen
    const fertig = planer?.doneMarks?.(k) || [];
    if (fertig.length) {
      const box = el("div", "mdone");
      box.append(...fertig.slice(0, fertig.length > 3 ? 2 : 3).map(doneMark));
      if (fertig.length > 3) { const r = el("span", null, `+${fertig.length - 2}`); r.title = fertig.slice(2).map((m) => m.title).join("\n"); box.append(r); }
      c.append(box);
    }
    grid.append(c);
  }
  mo.append(head, grid);
  v.append(mo);
  const rowH = grid.clientHeight / 6, schmal = grid.clientWidth < 560;
  const fit = Math.max(1, Math.floor((rowH - 34) / 22));
  const events = allEvents(true);
  const due = dueCards(from, 42);
  for (let r = 0; r < 6; r++) {
    const a = z.addDays(from, r * 7), b = z.addDays(a, 6);
    const items = events.filter((e) => (e.top ? z.diffDays(a, e.endKey) > 0 && z.diffDays(e.startKey, b) >= 0
      : z.diffDays(a, e.startKey) >= 0 && z.diffDays(e.startKey, b) >= 0))
      .map((e) => ({ e, id: e.key, from: Math.max(0, z.diffDays(a, e.startKey)), to: e.top ? Math.min(6, z.diffDays(a, e.endKey) - 1) : z.diffDays(a, e.startKey), order: e.top ? -1e15 + e.startMs : e.startMs }));
    for (const c of due) { const d = z.diffDays(a, c.due); if (d >= 0 && d < 7) items.push({ c, id: "due:" + c.id, from: d, to: d, order: -5e14 }); }
    const lanes = z.packLanes(items);
    const maxLane = Math.max(-1, ...lanes.values());
    const cap = maxLane + 1 <= fit ? fit : fit - 1;
    const hiddenPer = new Array(7).fill(0);
    for (const it of items) {
      const lane = lanes.get(it.id);
      if (lane >= cap) { for (let d = it.from; d <= it.to; d++) hiddenPer[d]++; continue; }
      let c;
      if (it.c) c = dueChip(it.c);
      else {
        c = el("div", "chip" + (it.e.top ? "" : " timed"));
        paintEv(c, it.e);
        c.textContent = it.e.top ? (it.e.title || "(Ohne Titel)") : `${z.hhmm(it.e.startMs)} ${it.e.title || "(Ohne Titel)"}`;
      }
      c.style.left = `calc(${(it.from / 7) * 100}% + 3px)`;
      c.style.width = `calc(${((it.to - it.from + 1) / 7) * 100}% - 7px)`;
      c.style.top = `${r * rowH + 32 + lane * 22}px`;
      c.dataset.from = r * 7 + it.from;
      grid.append(c);
    }
    hiddenPer.forEach((cnt, d) => {
      if (!cnt) return;
      const m = el("button", "mmore", schmal ? "+" + cnt : `${cnt} weitere`);
      m.setAttribute("aria-label", `${cnt} weitere am ${fmtD(z.addDays(a, d), { day: "numeric", month: "long" })}`);
      m.type = "button"; m.dataset.k = z.addDays(a, d);
      m.style.left = `calc(${(d / 7) * 100}% + 3px)`;
      m.style.width = `calc(${100 / 7}% - 7px)`;
      m.style.top = `${r * rowH + 32 + cap * 22}px`;
      grid.append(m);
    });
  }
}

// ---------- Ziehen und Klicken im Raster ----------
const view = $("view");
const colAt = (x, box, n) => Math.min(n - 1, Math.max(0, Math.floor((x - box.left) / (box.width / n))));
const minAt = (y, box) => Math.min(1440, Math.max(0, (y - box.top) / PXMIN));
const keyOfCol = (d, i) => d.keys?.[i] ?? z.addDays(d.from, i);

view.addEventListener("pointerdown", (ev) => {
  if (ev.button !== 0) return;
  if (ev.target.closest("button, .donemark")) return;
  const { from, days } = z.viewRange(S.view, S.anchor);
  const box = ev.target.closest(".ev"), chip = ev.target.closest(".chip");
  const cols = ev.target.closest(".cols"), alls = ev.target.closest(".alls"), grid = ev.target.closest(".mo-grid");
  const d = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, moved: false, from, days };
  if (box) {
    if (box.classList.contains("prev")) return;
    const e = findEv(box.dataset.k);
    if (!e) return;
    d.e = e; d.el = box; d.area = box.closest(".cols");
    d.kind = !editable(e) ? "click" : ev.target.classList.contains("gtop") ? "resizeTop" : ev.target.classList.contains("grip") ? "resize" : "move";
    d.i0 = +box.dataset.i;
  } else if (chip) {
    const e = findEv(chip.dataset.k);
    if (!e) return;
    d.e = e; d.el = chip; d.area = chip.closest(".alls, .mo-grid");
    d.kind = editable(e) ? "shift" : "click";
  } else if (cols) {
    d.kind = "create"; d.area = cols;
  } else if (alls || grid) {
    d.kind = "createDay"; d.area = alls || grid;
  } else return;
  d.rect = d.area.getBoundingClientRect();
  d.month = !!d.area.closest(".mo-grid") || d.area.classList.contains("mo-grid");
  d.keys = d.month ? null : [...view.querySelectorAll(".col")].map((c) => c.dataset.k);
  if (d.keys && !d.keys.length) d.keys = null;
  d.n = d.month ? 7 : d.keys?.length || days;
  if (d.kind === "create") { d.ci = colAt(ev.clientX, d.rect, d.n); d.m0 = minAt(ev.clientY, d.rect); }
  if (d.kind === "createDay" || d.kind === "shift") d.c0 = cellAt(ev.clientX, ev.clientY, d);
  S.drag = d;
  view.setPointerCapture(ev.pointerId);
  ev.preventDefault();
});

function cellAt(x, y, d) {
  const r = d.area.getBoundingClientRect();
  const c = colAt(x, r, d.n);
  if (!d.month) return c;
  const row = Math.min(5, Math.max(0, Math.floor((y - r.top) / (r.height / 6))));
  return row * 7 + c;
}

function autoScroll(y) {
  const sc = view.querySelector(".wk-scroll");
  if (!sc) return;
  const r = sc.getBoundingClientRect();
  if (y < r.top + 28) sc.scrollTop -= 14; else if (y > r.bottom - 28) sc.scrollTop += 14;
}

view.addEventListener("pointermove", (ev) => {
  const d = S.drag;
  if (!d || ev.pointerId !== d.id) return;
  if (!d.moved && Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 5) return;
  d.moved = true;
  if (d.kind === "click") return;
  const rect = d.area.getBoundingClientRect();
  if (d.kind === "create") {
    autoScroll(ev.clientY);
    const r = z.dragRange(d.m0, minAt(ev.clientY, rect), STEP);
    d.range = r;
    if (!d.ghost) { d.ghost = el("div", "sel-new"); d.area.children[d.ci].append(d.ghost); }
    d.ghost.style.top = `${r.from * PXMIN}px`;
    d.ghost.style.height = `${Math.max((r.to - r.from) * PXMIN, 12)}px`;
    d.ghost.textContent = `${z.minToHhmm(r.from)} – ${z.minToHhmm(r.to)}`;
  } else if (d.kind === "move" || d.kind === "resize" || d.kind === "resizeTop") {
    autoScroll(ev.clientY);
    const ci = colAt(ev.clientX, rect, d.n);
    let next;
    if (d.kind === "move") {
      const dMin = z.snap((ev.clientY - d.y0 + (rect.top - d.rect.top) * -1) / PXMIN, STEP);
      next = z.moveTimed(d.e, z.diffDays(keyOfCol(d, d.i0), keyOfCol(d, ci)), dMin);
    } else if (d.kind === "resize") {
      const key = keyOfCol(d, ci);
      next = z.resizeTimed(d.e, z.diffDays(d.e.startKey, key) >= 0 ? key : d.e.startKey, z.snap(minAt(ev.clientY, rect), STEP), STEP);
    } else {
      // oberen Rand ziehen: Beginn ändern, Ende bleibt
      const start = z.wallToMs(d.e.startKey, z.snap(minAt(ev.clientY, rect), STEP));
      next = { startMs: Math.min(start, d.e.endMs - STEP * 6e4), endMs: d.e.endMs };
    }
    d.next = next;
    drawMoveGhost(d, next);
  } else if (d.kind === "shift" || d.kind === "createDay") {
    const c = cellAt(ev.clientX, ev.clientY, d);
    d.c1 = c;
    if (d.kind === "shift") {
      const dd = d.month ? c - d.c0 : z.diffDays(keyOfCol(d, d.c0), keyOfCol(d, c));
      d.next = dd === 0 ? null : d.e.allDay ? z.moveAllDay(d.e, dd) : z.moveTimed(d.e, dd, 0);
      if (d.month) {
        const dx = (c % 7 - d.c0 % 7) * (rect.width / 7), dy = (Math.floor(c / 7) - Math.floor(d.c0 / 7)) * (rect.height / 6);
        d.el.style.transform = `translate(${dx}px, ${dy}px)`;
      } else d.el.style.transform = `translate(${(c - d.c0) * (rect.width / d.n)}px, 0)`;
      d.el.classList.add("ghost");
    } else {
      markDays(d, Math.min(d.c0, c), Math.max(d.c0, c));
    }
  }
});

function drawMoveGhost(d, next) {
  const startKey = z.dayKey(next.startMs);
  const k = d.kind === "resize" ? z.dayKey(Math.max(next.startMs, next.endMs - 1)) : startKey;
  const col = [...d.area.children].find((c) => c.dataset.k === k);
  if (!d.ghost) { d.ghost = d.el.cloneNode(true); d.ghost.classList.add("ghost"); d.ghost.querySelectorAll(".grip").forEach((g) => g.remove()); d.el.style.opacity = ".35"; }
  if (!col) { d.ghost.remove(); return; }
  const seg = z.daySegment({ startMs: next.startMs, endMs: next.endMs }, k) || { from: 0, to: 0 };
  d.ghost.style.left = "1px";
  d.ghost.style.width = "calc(100% - 6px)";
  d.ghost.style.top = `${seg.from * PXMIN + 1}px`;
  const gh = evH(seg.from, seg.to);
  d.ghost.style.height = `${gh}px`;
  const one = fitEv(d.ghost, gh), b = d.ghost.querySelector("b");
  if (b) b.textContent = b.textContent.replace(/,$/, "") + (one ? "," : "");
  const t = d.ghost.querySelector("span");
  if (t) t.textContent = `${z.hhmm(next.startMs)} – ${z.hhmm(next.endMs)}`;
  if (d.ghost.parentNode !== col) col.append(d.ghost);
}

function markDays(d, a, b) {
  d.area.querySelectorAll(".mark").forEach((m) => m.remove());
  for (let c = a; c <= b; c++) {
    const m = el("div", "sel-new");
    if (d.month) {
      const cell = d.area.children[c];
      m.style.inset = "2px"; cell?.append(m);
    } else {
      m.style.top = "2px"; m.style.bottom = "2px";
      m.style.left = `calc(${(c / d.n) * 100}% + 2px)`; m.style.right = "auto"; m.style.width = `calc(${100 / d.n}% - 4px)`;
      d.area.append(m);
    }
    m.classList.add("mark");
  }
}

function endDrag(ev, cancel) {
  const d = S.drag;
  if (!d || ev.pointerId !== d.id) return;
  anchorTo(d.el?.isConnected ? d.el.getBoundingClientRect() : { left: ev.clientX - 30, right: ev.clientX + 30, top: ev.clientY - 20, bottom: ev.clientY + 20 });
  S.drag = null;
  try { view.releasePointerCapture(ev.pointerId); } catch { /* schon frei */ }
  if (cancel) { render(); return; }
  const dayKey = (i) => (d.month ? z.addDays(d.from, i) : keyOfCol(d, i));
  if (!d.moved) {
    if (d.e) {
      render();
      oeffneTermin(d.e);
      return;
    }
    if (d.kind === "create") {
      const m = z.snapDown(d.m0, 30);
      const key = dayKey(d.ci);
      render();
      openNew({ allDay: false, startMs: z.wallToMs(key, m), endMs: z.wallToMs(key, m + 60) });
      return;
    }
    if (d.kind === "createDay") {
      const key = dayKey(d.c0);
      render();
      openNew({ allDay: true, startKey: key, endKey: z.addDays(key, 1) });
      return;
    }
  }
  if (d.kind === "create" && d.range) {
    const key = dayKey(d.ci);
    render();
    openNew({ allDay: false, startMs: z.wallToMs(key, d.range.from), endMs: z.wallToMs(key, d.range.to) });
    return;
  }
  if (d.kind === "createDay" && d.c1 != null) {
    const a = Math.min(d.c0, d.c1), b = Math.max(d.c0, d.c1);
    render();
    openNew({ allDay: true, startKey: dayKey(a), endKey: z.addDays(dayKey(b), 1) });
    return;
  }
  if (["move", "resize", "resizeTop", "shift"].includes(d.kind) && d.next) {
    const same = d.e.allDay ? d.next.startKey === d.e.startKey && d.next.endKey === d.e.endKey : d.next.startMs === d.e.startMs && d.next.endMs === d.e.endMs;
    if (!same) { commitMove(d.e, d.next); return; }
  }
  render();
}
view.addEventListener("pointerup", (ev) => endDrag(ev, false));
view.addEventListener("pointercancel", (ev) => endDrag(ev, true));
view.addEventListener("lostpointercapture", (ev) => { if (S.drag && ev.pointerId === S.drag.id) endDrag(ev, true); });
/** Termin öffnen wie mit einem Klick: ein Zeitblock öffnet seine Karte. */
function oeffneTermin(e) {
  const cardId = planer?.cardOfEvent(e);
  if (cardId) { anchorAt = null; planer.openCard(cardId); } else openEvent(e);
}
view.addEventListener("keydown", (ev) => {
  const n = ev.target;
  if ((ev.key !== "Enter" && ev.key !== " ") || ev.ctrlKey || ev.metaKey || ev.altKey || n.getAttribute?.("role") !== "button") return;
  const e = n.dataset.k && findEv(n.dataset.k);
  if (!e && !n.classList.contains("donemark")) return;
  ev.preventDefault(); ev.stopPropagation();
  if (!e) { n.click(); return; }
  anchorTo(n.getBoundingClientRect()); oeffneTermin(e);
});
view.addEventListener("click", (ev) => {
  const due = ev.target.closest(".due");
  if (due?.dataset.card) { planer?.openCard(due.dataset.card); return; }
  const b = ev.target.closest(".dh, .d, .mmore");
  if (b?.dataset.k) { S.anchor = b.dataset.k; setView("tag"); }
});

// ---------- Termin-Fenster ----------
const dlg = $("dlg");
// Wo das Fenster erscheinen soll: neben dem zuletzt angeklickten Termin, sonst als Schublade rechts.
let anchorAt = null;
const anchorTo = (r) => { anchorAt = r ? { r, t: Date.now() } : null; };
function placePanel(keep) {
  const a = anchorAt && Date.now() - anchorAt.t < 600 ? anchorAt.r : null;
  anchorAt = null;
  if (!a && keep) return fitPanel();
  const float = !!a && innerWidth > 700;
  dlg.classList.toggle("float", float);
  dlg.classList.toggle("drawer", !float);
  if (!float) { dlg.style.left = dlg.style.top = dlg.style.width = ""; return; }
  const W = Math.min(420, innerWidth - 16);
  let left = a.right + 10;
  if (left + W > innerWidth - 8) left = a.left - 10 - W;
  if (left < 8) left = Math.max(8, innerWidth - W - 8);
  dlg.style.width = `${W}px`;
  dlg.style.left = `${Math.round(left)}px`;
  dlg.style.top = `${Math.round(Math.max(8, a.top - 8))}px`;
  fitPanel();
}
function fitPanel() {
  if (!dlg.classList.contains("float")) return;
  requestAnimationFrame(() => {
    const h = dlg.offsetHeight, top = parseFloat(dlg.style.top) || 8;
    if (top + h > innerHeight - 8) dlg.style.top = `${Math.max(8, innerHeight - 8 - h)}px`;
  });
}
addEventListener("resize", () => { if (isOpen()) { anchorAt = null; dlg.classList.remove("float"); dlg.classList.add("drawer"); dlg.style.left = dlg.style.top = dlg.style.width = ""; } });
// Klick daneben schließt Ansichten ohne Eingaben; Formulare schließen nur über Esc, X oder Abbrechen.
document.addEventListener("pointerdown", (ev) => {
  if (!isOpen() || dlg.contains(ev.target) || ev.target.closest("#toast, dialog, .pal")) return;
  if (D?.resolve || D?.mode === "new" || D?.mode === "edit") return;
  closeDialog();
}, true);
let D = null; // {mode, e?, resolve?, marker?, removed?}

function setTimeFields(allDay) {
  $("w-stime").hidden = allDay; $("w-etime").hidden = allDay;
}
$("f-allday").onchange = () => setTimeFields($("f-allday").checked);
$("f-sdate").onchange = () => {
  if (!D?.lastS) return;
  const delta = z.diffDays(D.lastS, $("f-sdate").value || D.lastS);
  if ($("f-edate").value) $("f-edate").value = z.addDays($("f-edate").value, delta);
  D.lastS = $("f-sdate").value || D.lastS;
};
// Enter in Titel oder Ort speichert (Befund 7)
for (const id of ["f-title", "f-loc", "f-guests"]) $(id).addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && !ev.isComposing && (D?.mode === "new" || D?.mode === "edit")) { ev.preventDefault(); save(); }
});
$("f-guests").addEventListener("input", () => { if (D?.mode === "new") $("w-notify").hidden = !$("f-guests").value.trim(); });

function fillCalSelect(selected, lock) {
  const s = $("f-cal");
  s.textContent = "";
  let list = S.cals.filter((c) => writable(c.id));
  if (!list.length) list = S.cals.filter((c) => !c.id.includes("#"));
  if (lock) list = S.cals.filter((c) => c.id === selected);
  else if (selected && !list.some((c) => c.id === selected)) list = [...S.cals.filter((c) => c.id === selected), ...list];
  for (const c of list) { const o = el("option", null, String(c.summary ?? c.id)); o.value = c.id; s.append(o); }
  s.value = list.some((c) => c.id === selected) ? selected : list[0]?.id ?? "";
  s.disabled = !!lock;
  s.style.setProperty("--c", calColor(s.value));
}

function showPanel(which) {
  $("d-edit").hidden = which !== "edit";
  $("d-view").hidden = which !== "view";
  $("d-confirm").hidden = which !== "confirm";
}

function actions(list) {
  const a = $("d-acts");
  a.textContent = "";
  for (const x of list) {
    if (x === "sp") { a.append(el("span", "sp")); continue; }
    const b = el("button", "btn" + (x.kind ? " " + x.kind : ""), x.label);
    b.type = "button"; b.id = x.id;
    b.onclick = x.run;
    a.append(b);
  }
}

function headDot(color) { dlg.querySelector("h2 .dot").style.setProperty("--c", color); }

function infoFor(e) {
  const p = $("d-info");
  p.textContent = "";
  const bits = [];
  if (e && !editable(e)) bits.push(writable(e.calId) ? "Diesen Termin hat jemand anderes angelegt, hier nur lesen." : "Dieser Kalender ist nur zum Lesen freigegeben.");
  if (e?.raw?.recurringEventId && !editable(e)) bits.push("Teil einer Serie.");
  if (e && planer?.orphanInfo(e)) bits.push(planer.orphanInfo(e));
  if (bits.length) p.append(bits.join(" ") + " ");
  const cardId = e && planer?.cardOfEvent(e);
  if (cardId) {
    const b = el("button", "linkbtn", "Karte öffnen"); b.type = "button"; b.id = "d-opencard";
    b.onclick = () => { closeDialog(); planer.openCard(cardId); };
    p.append("Zeitblock einer Karte. ", b, " ");
  }
  const meet = e?.raw?.hangoutLink;
  if (typeof meet === "string" && meet.startsWith("https://")) { const a = el("a", null, "Google Meet beitreten"); a.href = meet; a.target = "_blank"; a.rel = "noopener noreferrer"; p.append(a, " · "); }
  const link = e?.raw?.htmlLink;
  if (typeof link === "string" && link.startsWith("https://")) {
    const a = el("a", null, "In Google Kalender öffnen");
    a.href = link; a.target = "_blank"; a.rel = "noopener noreferrer";
    p.append(a);
  }
}

/** Zu- und Absagen für Einladungen anderer. */
function rsvpRow(e) {
  const box = $("d-rsvp");
  box.textContent = "";
  const me = selfAtt(e);
  box.hidden = !me || e.raw?.organizer?.self !== false;
  if (box.hidden) return;
  box.append(el("span", null, "Teilnehmen?"));
  for (const [v, n] of [["accepted", "Ja"], ["tentative", "Vielleicht"], ["declined", "Nein"]]) {
    const b = el("button", "pill", n);
    b.type = "button"; b.id = "rsvp-" + v;
    b.setAttribute("aria-selected", String(me.responseStatus === v));
    b.onclick = async () => {
      const raw = { ...e.raw, attendees: e.raw.attendees.map((a) => (a.self ? { ...a, responseStatus: v } : a)) };
      const n2 = replaceLocal(e, raw);
      if (n2 && D) D.e = n2;
      for (const x of box.querySelectorAll(".pill")) x.setAttribute("aria-selected", String(x.id === "rsvp-" + v));
      render();
      await write("respond_to_event", { calendarId: e.calId, eventId: e.id, responseStatus: v }, v === "accepted" ? "Zugesagt" : v === "declined" ? "Abgesagt" : "Mit Vielleicht geantwortet", () => replaceLocal(n2 || e, e.raw));
    };
    box.append(b);
  }
}

const isOpen = () => !$("d-form").hidden;
function openDialog() {
  $("d-err").textContent = "";
  const was = !dlg.classList.contains("idle");
  $("d-form").hidden = false;
  dlg.classList.remove("idle");
  placePanel(was);
  schedule();
}

const REMIND = [["std", "Wie im Kalender eingestellt"], ["0", "Keine Erinnerung"], ["10", "10 Minuten vorher"], ["30", "30 Minuten vorher"], ["60", "1 Stunde vorher"], ["1440", "1 Tag vorher"]];
function fillRemind(e) {
  const s = $("f-remind");
  if (!s.options.length) for (const [v, n] of REMIND) { const o = el("option", null, n); o.value = v; s.append(o); }
  const r = e?.raw?.reminders;
  let v = "std";
  if (r && r.useDefault === false) {
    const o = (r.overrides || []).find((x) => x.method === "popup") || r.overrides?.[0];
    v = !o ? "0" : REMIND.some(([x]) => x === String(o.minutes)) ? String(o.minutes) : "std";
  }
  s.value = v;
  return v;
}
function remindInput(v) {
  if (v === "std") return { useDefaultReminders: true };
  if (v === "0") return { useDefaultReminders: false };
  return { overrideReminders: [{ method: "popup", minutes: +v }] };
}
/**
 * Angaben eines Termins für eine Kopie (Duplizieren, Kalenderwechsel, Rückgängig nach dem Löschen): Ort, Text, Farbe,
 * Sichtbarkeit, „frei“ statt „beschäftigt“, Erinnerungen und ein neuer Meet-Link. Gäste nicht: Google würde sie neu einladen.
 */
function copyFields(raw) {
  const x = {};
  for (const k of ["location", "description", "colorId"]) if (raw?.[k]) x[k] = raw[k];
  if (raw?.visibility && raw.visibility !== "default") x.visibility = raw.visibility;
  if (raw?.transparency === "transparent") x.availability = "AVAILABILITY_FREE";
  const r = raw?.reminders;
  if (r && r.useDefault !== true) {
    const o = (Array.isArray(r.overrides) ? r.overrides : []).filter((v) => v && typeof v.method === "string" && Number.isFinite(v.minutes)).map((v) => ({ method: v.method, minutes: v.minutes }));
    if (o.length) x.overrideReminders = o; else if (r.useDefault === false) x.useDefaultReminders = false;
  }
  if (typeof raw?.hangoutLink === "string") x.addGoogleMeetUrl = true;
  return x;
}
/** Erinnerung aus dem Formular in eine Kopie: ersetzt die übernommene ganz. */
function setRemind(input, v) { delete input.overrideReminders; delete input.useDefaultReminders; Object.assign(input, remindInput(v)); }
function fillGuests(e) {
  const ul = $("g-list");
  ul.textContent = "";
  const list = e ? guestList(e) : [];
  const STAT = { accepted: "zugesagt", declined: "abgesagt", tentative: "vielleicht", needsAction: "offen" };
  for (const a of list) {
    const li = el("li");
    li.append(el("span", "nm", String(a.displayName || a.email)), el("small", null, STAT[a.responseStatus] || ""));
    if (e && editable(e) && e.raw?.organizer?.self !== false) {
      const x = el("button", "linkbtn", "entfernen"); x.type = "button";
      x.onclick = () => { D.removed = [...(D.removed || []), a.email]; li.remove(); };
      li.append(x);
    }
    ul.append(li);
  }
  ul.hidden = !list.length;
}

function openNew(init) {
  if (!isArea("kalender") && !isArea("mail")) setArea("kalender");
  D = { mode: "new", lastS: null };
  $("d-headtext").textContent = "Neuer Termin";
  showPanel("edit");
  $("f-title").value = ""; $("f-loc").value = ""; $("f-desc").value = ""; $("f-guests").value = "";
  fillCalSelect(pref.lastCal, false);
  headDot(calColor($("f-cal").value));
  $("f-cal").onchange = () => headDot(calColor($("f-cal").value));
  fillTimes(init);
  $("f-repeat").value = ""; $("w-repeat").hidden = false; $("w-scope").hidden = true;
  fillRep($("f-sdate").value || z.dayKey(Date.now()));
  fillGuests(null); fillRemind(null);
  $("f-meet").checked = false; $("w-meet").hidden = false;
  $("w-notify").hidden = true; $("f-notify").checked = true; $("w-notify").lastChild.textContent = " Einladungen per Mail senden";
  $("d-rsvp").hidden = true;
  $("d-info").textContent = "";
  actions(["sp", { label: "Abbrechen", id: "a-cancel", run: closeDialog }, { label: "Speichern", id: "a-save", kind: "pri", run: save }]);
  openDialog();
  $("f-title").focus();
}

function fillTimes(t) {
  $("f-allday").checked = !!t.allDay;
  setTimeFields(!!t.allDay);
  if (t.allDay) {
    $("f-sdate").value = t.startKey; $("f-edate").value = z.addDays(t.endKey, -1);
    $("f-stime").value = "09:00"; $("f-etime").value = "10:00";
  } else {
    $("f-sdate").value = z.dayKey(t.startMs); $("f-stime").value = z.hhmm(t.startMs);
    $("f-edate").value = z.dayKey(t.endMs); $("f-etime").value = z.hhmm(t.endMs);
  }
  D.lastS = $("f-sdate").value;
}

function openEvent(e) {
  if (!editable(e)) return openView(e);
  D = { mode: "edit", e, lastS: null, removed: [] };
  $("d-headtext").textContent = "Termin bearbeiten";
  showPanel("edit");
  headDot(evColor(e));
  $("f-title").value = e.title;
  $("f-loc").value = String(e.raw?.location ?? "");
  // Kennung eines Zeitblocks nicht zum Löschen anbieten, beim Speichern wieder anhängen (Befund 27)
  const desc = String(e.raw?.description ?? "");
  const mk = p.MARK_RE.exec(desc);
  D.marker = mk ? mk[0] : null;
  $("f-desc").value = mk ? desc.replace(mk[0], "").replace(/\s+$/, "") : desc;
  D.desc0 = $("f-desc").value;
  // Kalender wechseln nur ohne Gäste und ohne Serie (geht als Kopie und Löschen)
  const canMove = !guests(e) && !e.raw?.recurringEventId && !e.raw?.recurrence;
  fillCalSelect(e.calId, !canMove);
  $("f-cal").onchange = () => headDot(calColor($("f-cal").value));
  fillTimes(e.allDay ? { allDay: true, startKey: e.startKey, endKey: e.endKey } : { allDay: false, startMs: e.startMs, endMs: e.endMs });
  $("w-repeat").hidden = true;
  $("w-scope").hidden = !e.raw?.recurringEventId;
  $("w-repmore").hidden = true;
  $("f-scope-one").checked = true;
  $("f-scope-future").parentElement.hidden = guests(e);
  $("f-guests").value = "";
  fillGuests(e);
  D.remind0 = fillRemind(e);
  $("w-meet").hidden = !!e.raw?.hangoutLink; $("f-meet").checked = false;
  $("w-notify").hidden = !guests(e);
  $("w-notify").lastChild.textContent = " Gäste per Mail benachrichtigen";
  $("f-notify").checked = true;
  rsvpRow(e);
  infoFor(e);
  actions([{ label: "Löschen", id: "a-del", run: () => confirmDelete(e) }, "sp", { label: "Abbrechen", id: "a-cancel", run: closeDialog }, { label: "Speichern", id: "a-save", kind: "pri", run: save }]);
  openDialog();
  dlg.focus({ preventScroll: true }); // damit Entf und Tab im Fenster gelten
}

function openView(e) {
  D = { mode: "view", e };
  $("d-headtext").textContent = e.title || "(Ohne Titel)";
  headDot(evColor(e));
  showPanel("view");
  const v = $("d-view");
  v.textContent = "";
  const when = e.allDay
    ? (z.diffDays(e.startKey, e.endKey) > 1 ? `${fmtD(e.startKey, { weekday: "short", day: "numeric", month: "long" })} bis ${fmtD(z.addDays(e.endKey, -1), { weekday: "short", day: "numeric", month: "long", year: "numeric" })}` : fmtD(e.startKey, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))
    : `${fmtD(e.startKey, { weekday: "long", day: "numeric", month: "long" })}, ${z.hhmm(e.startMs)} – ${z.hhmm(e.endMs)}`;
  v.append(el("p", "when", when), el("p", "info", calName(e.calId)));
  if (e.raw?.location) v.append(el("p", null, String(e.raw.location)));
  if (e.raw?.description) {
    const tmp = new DOMParser().parseFromString(String(e.raw.description), "text/html");
    for (const br of tmp.querySelectorAll("br")) br.replaceWith("\n");
    v.append(el("p", "info", (tmp.body.textContent || "").replace(p.MARK_RE, "").trim().slice(0, 2000)));
  }
  const gl = guestList(e);
  if (gl.length) v.append(el("p", "info", `${gl.length} ${gl.length === 1 ? "Gast" : "Gäste"}: ${gl.slice(0, 8).map((a) => String(a.displayName || a.email)).join(", ")}${gl.length > 8 ? " und weitere" : ""}`));
  rsvpRow(e);
  infoFor(e);
  actions(["sp", { label: "Schließen", id: "a-cancel", kind: "pri", run: closeDialog }]);
  openDialog();
}

function closeDialog() {
  if (D?.resolve) { const r = D.resolve; D.resolve = null; r(null); }
  D = null;
  $("d-form").hidden = true;
  dlg.classList.add("idle");
  schedule();
}
$("d-close").onclick = closeDialog;
$("d-form").addEventListener("submit", (ev) => { ev.preventDefault(); if (D?.mode === "new" || D?.mode === "edit") save(); });

// ---------- Wiederholen: benutzerdefiniert (Entwurf Quest-Idee 21) ----------
function readRep() {
  const end = $("f-repend").value;
  return {
    freq: $("f-repfreq").value, interval: +$("f-repint").value || 1,
    days: [...$("f-repdays").querySelectorAll(".wday[data-d]")].filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => +b.dataset.d),
    until: end === "until" ? $("f-repuntil").value || null : null, count: end === "count" ? +$("f-repcount").value || null : null,
  };
}
function drawRep() {
  const custom = $("f-repeat").value === "custom";
  $("w-repmore").hidden = !custom;
  if (!custom) return;
  const end = $("f-repend").value;
  $("f-repuntil").hidden = end !== "until"; $("f-repcount").hidden = $("f-repcountu").hidden = end !== "count";
  $("f-repdays").hidden = $("f-repfreq").value !== "WEEKLY";
  $("f-reptext").textContent = wh.ruleText(readRep());
}
function fillRep(startKey) {
  const box = $("f-repdays");
  box.textContent = "";
  const wd = z.weekday(startKey);
  wh.WD_SHORT.forEach((t, i) => {
    const b = el("button", "wday", t); b.type = "button"; b.dataset.d = i; b.setAttribute("aria-pressed", String(i === wd));
    b.onclick = () => { b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); drawRep(); };
    box.append(b);
  });
  const work = el("button", "wday wide", "Arbeitstage"); work.type = "button"; work.title = "Nur Montag bis Freitag";
  work.onclick = () => { for (const b of box.querySelectorAll(".wday[data-d]")) b.setAttribute("aria-pressed", String(+b.dataset.d < 5)); drawRep(); };
  box.append(work);
  $("f-repint").value = "1"; $("f-repfreq").value = "WEEKLY"; $("f-repend").value = ""; $("f-repuntil").value = ""; $("f-repcount").value = "10";
  drawRep();
}
for (const id of ["f-repeat", "f-repfreq", "f-repend", "f-repint", "f-repuntil", "f-repcount"]) $(id).addEventListener("input", drawRep);

/** „Dieser und alle künftigen“: alte Serie vor diesem Termin beenden, ab hier eine neue anlegen. */
async function saveFuture(e, f, timeIn, title, loc, desc, remind, extra = {}) {
  const D0 = D; // Angaben des Fensters, das gleich geschlossen wird
  let master = null;
  try {
    const r = await S.mcp.callTool(SERVER, "get_event", { calendarId: e.calId, eventId: e.raw.recurringEventId }, { cache: { staleTime: 0, gcTime: 6e4 } });
    master = r.payload?.event || r.payload;
  } catch { /* unten */ }
  const lines = Array.isArray(master?.recurrence) ? master.recurrence : [];
  const rule = lines.find((x) => /^RRULE:/i.test(x));
  const key = e.allDay ? e.startKey : z.dayKey(e.startMs);
  const mStart = master?.start?.date || String(master?.start?.dateTime || "").slice(0, 10);
  if (!rule) { toast("Die Regel der Serie ließ sich nicht lesen. Bitte in Google Kalender ändern."); return; }
  if (mStart && mStart >= key) { $("d-err").textContent = "Das ist der erste Termin der Serie. Bitte „Alle Termine der Serie“ wählen."; return; }
  const cut = wh.splitRule(rule, key, e.allDay);
  closeDialog();
  const serie = { calendarId: e.calId, eventId: master.id || e.raw.recurringEventId };
  const tag = fmtD(key, { day: "numeric", month: "long" });
  let nein = false; // Google hat sicher abgelehnt (sonst ist ein fehlendes Ergebnis nur unklar)
  const res = await write("update_event", { ...serie, recurrenceData: lines.map((x) => (x === rule ? cut.old : x)) }, null, () => { nein = true; });
  if (nein) return;
  let back = res?.payload?.event || res?.payload;
  if (!res) { // ohne Antwort: nachsehen, ob die Serie schon gekürzt ist
    try {
      const r = await S.mcp.callTool(SERVER, "get_event", serie, { cache: { staleTime: 0, gcTime: 6e4 } });
      back = r.payload?.event || r.payload;
    } catch { back = null; }
    if (!Array.isArray(back?.recurrence)) { toast(`Unklar, ob die Serie jetzt vor dem ${tag} endet. Bitte in Google Kalender nachsehen.`); return; }
  }
  // nur weiter, wenn Google die gekürzte Regel bestätigt; sonst gäbe es doppelte Termine
  if (Array.isArray(back?.recurrence) && !back.recurrence.includes(cut.old)) { toast(res ? "Google hat die Serie nicht gekürzt. Bitte in Google Kalender ändern." : "Die Serie ist unverändert. Bitte noch einmal versuchen."); return; }
  const input = { calendarId: e.calId, summary: title || "(Ohne Titel)", ...timeIn, recurrenceData: [cut.next] };
  Object.assign(input, copyFields(master), extra);
  delete input.location; delete input.description;
  if (loc) input.location = loc;
  if (desc.trim()) input.description = desc;
  if (remind !== D0.remind0) setRemind(input, remind);
  if (await write("create_event", input, "Ab diesem Termin geändert", () => { nein = true; })) return;
  // Die alte Serie ist gekürzt, die neue fehlt vielleicht: nachsehen und sonst die alte Regel zurückschreiben
  if (!nein) {
    // am ersten Tag der neuen Serie suchen (er kann verschoben sein), und nur im selben Kalender zur selben Zeit:
    // eine andere Serie mit gleichem Titel darf nicht als die neue gelten, sonst fehlten alle künftigen Termine
    const r = await rangeEvents(f.allDay ? f.startKey : z.dayKey(f.startMs), 1);
    const da = r.events.some((x) => x.calId === e.calId && x.raw?.recurringEventId && x.raw.recurringEventId !== serie.eventId && (x.title || "(Ohne Titel)") === input.summary
      && !!x.allDay === !!f.allDay && (f.allDay ? x.startKey === f.startKey : Math.abs(x.startMs - f.startMs) < 6e4));
    if (da) { toast("Ab diesem Termin geändert"); return; }
    if (r.failed) { toast(`Unklar, ob die neue Serie ab ${tag} angelegt ist. Bitte in Google Kalender nachsehen; „Rückgängig“ stellt die alte Serie wieder her.`, zurueck); return; }
  }
  await zurueck();
  async function zurueck() {
    if (await write("update_event", { ...serie, recurrenceData: lines }, null)) toast("Die neue Serie ließ sich nicht anlegen. Die alte Serie ist unverändert wiederhergestellt.");
    else toast(`Achtung: Die Serie endet jetzt vor dem ${tag}, die neue fehlt. „Rückgängig“ versucht es noch einmal, sonst bitte in Google Kalender prüfen.`, zurueck);
  }
}

function readForm() {
  const allDay = $("f-allday").checked;
  const sd = $("f-sdate").value, ed = $("f-edate").value || sd;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sd) || !/^\d{4}-\d{2}-\d{2}$/.test(ed)) return { err: "Bitte ein gültiges Datum eingeben." };
  if (allDay) {
    if (z.diffDays(sd, ed) < 0) return { err: "Das Ende liegt vor dem Beginn." };
    return { allDay, startKey: sd, endKey: z.addDays(ed, 1) };
  }
  const st = $("f-stime").value, et = $("f-etime").value;
  if (!st || !et) return { err: "Bitte Uhrzeiten eingeben." };
  const startMs = z.wallToMs(sd, minOf(st)), endMs = z.wallToMs(ed, minOf(et));
  if (endMs < startMs) return { err: "Das Ende liegt vor dem Beginn." };
  return { allDay, startMs, endMs };
}
function readGuests() {
  const list = $("f-guests").value.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  const bad = list.find((x) => !EMAIL.test(x));
  return bad ? { err: `„${bad}“ ist keine gültige Mail-Adresse.` } : { list: [...new Set(list)] };
}

async function save() {
  if (!D || !S.mcp) { $("d-err").textContent = "Keine Verbindung zu Google Kalender."; return; }
  const f = readForm();
  if (f.err) { $("d-err").textContent = f.err; return; }
  const g = readGuests();
  if (g.err) { $("d-err").textContent = g.err; return; }
  const title = $("f-title").value.trim();
  const loc = $("f-loc").value.trim();
  let desc = $("f-desc").value;
  const timeIn = f.allDay ? z.allDayInput(f.startKey, f.endKey) : z.timedInput(f.startMs, f.endMs);
  const remind = $("f-remind").value;
  if (D.mode === "new") {
    const calId = $("f-cal").value;
    const input = { calendarId: calId, summary: title || "(Ohne Titel)", ...timeIn };
    if (loc) input.location = loc;
    if (desc.trim()) input.description = desc;
    const rep = $("f-repeat").value;
    if (REPEAT[rep]) input.recurrenceData = [REPEAT[rep]];
    if (rep === "custom") input.recurrenceData = [wh.buildRule(readRep(), f.allDay)];
    if (g.list.length) { input.attendees = g.list.map((email) => ({ email })); input.notificationLevel = $("f-notify").checked ? "ALL" : "NONE"; }
    if ($("f-meet").checked) input.addGoogleMeetUrl = true;
    if (remind !== "std") Object.assign(input, remindInput(remind));
    pref.lastCal = calId; savePref(true);
    closeDialog();
    const raw = { id: "neu-" + Date.now(), summary: input.summary, organizer: { self: true }, ...(f.allDay ? { start: { date: f.startKey }, end: { date: f.endKey } } : { start: { dateTime: new Date(f.startMs).toISOString() }, end: { dateTime: new Date(f.endMs).toISOString() } }) };
    const n = addLocalEvent(calId, raw);
    render();
    await write("create_event", input, rep ? "Serie angelegt" : "Termin angelegt", () => replaceLocal(n, null));
    return;
  }
  const e = D.e;
  if (D.marker && !desc.includes(D.marker)) desc = desc.replace(/\s+$/, "") + "\n\n" + D.marker;
  const descChanged = $("f-desc").value !== D.desc0;
  const all = !$("w-scope").hidden && $("f-scope-all").checked;
  const timeChanged = f.allDay !== e.allDay || (f.allDay ? f.startKey !== e.startKey || f.endKey !== e.endKey : f.startMs !== e.startMs || f.endMs !== e.endMs);
  const calTo = $("f-cal").value;
  // im Fenster neu eingetragene Gäste und Meet-Link, wenn dabei ein neuer Termin entsteht
  const neuDazu = { ...(g.list.length ? { attendees: g.list.map((email) => ({ email })), notificationLevel: $("f-notify").checked ? "ALL" : "NONE" } : {}), ...($("f-meet").checked ? { addGoogleMeetUrl: true } : {}) };
  if (!$("w-scope").hidden && $("f-scope-future").checked) { await saveFuture(e, f, timeIn, title, loc, desc, remind, neuDazu); return; }
  if (all && timeChanged) { $("d-err").textContent = "Die Zeit lässt sich hier nur für diesen einen Termin ändern. Für die ganze Serie bitte in Google Kalender."; return; }
  // in einen anderen Kalender: als Kopie anlegen und den alten löschen
  if (calTo && calTo !== e.calId) {
    const input = { calendarId: calTo, summary: title || "(Ohne Titel)", ...timeIn, ...copyFields(e.raw), ...neuDazu };
    delete input.location; delete input.description;
    if (loc) input.location = loc;
    if (desc.trim()) input.description = desc;
    if (remind !== D.remind0) setRemind(input, remind);
    closeDialog();
    replaceLocal(e, null);
    addLocalEvent(calTo, { ...e.raw, id: "neu-" + Date.now(), summary: input.summary });
    render();
    const ok = await write("create_event", input, null, () => { const d = S.data.get(e.calId); d?.events.push(e); });
    if (ok) await write("delete_event", { calendarId: e.calId, eventId: e.id }, `Nach „${calName(calTo)}“ verschoben${e.raw?.hangoutLink ? ", mit neuem Meet-Link" : ""}`);
    return;
  }
  const input = { calendarId: e.calId, eventId: all ? e.raw.recurringEventId : e.id };
  if (title !== e.title) input.summary = title || "(Ohne Titel)";
  if (loc !== String(e.raw?.location ?? "").trim()) input.location = loc;
  if (descChanged) input.description = desc;
  if (timeChanged) { Object.assign(input, timeIn); if (!f.allDay && e.allDay) input.allDay = false; }
  if (remind !== D.remind0) Object.assign(input, remindInput(remind));
  if (g.list.length) input.addedAttendees = g.list.map((email) => ({ email }));
  if (D.removed?.length) input.removedAttendeeEmails = D.removed;
  if ($("f-meet").checked) input.addGoogleMeetUrl = true;
  if (Object.keys(input).length === 2) { closeDialog(); return; }
  if (guests(e) || g.list.length) input.notificationLevel = $("f-notify").checked ? "ALL" : "NONE";
  closeDialog();
  const raw = { ...e.raw, summary: input.summary ?? e.raw.summary, location: input.location ?? e.raw.location, description: input.description ?? e.raw.description };
  if (timeChanged) Object.assign(raw, f.allDay ? { start: { date: f.startKey }, end: { date: f.endKey } } : { start: { dateTime: new Date(f.startMs).toISOString() }, end: { dateTime: new Date(f.endMs).toISOString() } });
  const n = all ? null : replaceLocal(e, raw);
  if (timeChanged && !f.allDay) planer?.onEventMoved(e, { startMs: f.startMs, endMs: f.endMs });
  render();
  await write("update_event", input, all ? "Serie gespeichert" : "Termin gespeichert", () => { if (n) replaceLocal(n, e.raw); });
}

/** Löschen: einfache Termine sofort mit Rückgängig, Serien und Termine mit Gästen nach Rückfrage. */
function confirmDelete(e) {
  const series = !!e.raw?.recurringEventId;
  if (!series && !guests(e)) { deleteNow(e, { calendarId: e.calId, eventId: e.id }, true); return; }
  D = { mode: "confirm", e };
  $("d-headtext").textContent = "Termin löschen?";
  showPanel("confirm");
  const c = $("d-confirm");
  c.textContent = "";
  c.append(el("p", null, `„${e.title || "(Ohne Titel)"}“ wird aus Google Kalender gelöscht.`));
  let one = null;
  if (series) {
    const mk = (id, text, on) => { const l = el("label", "chk"); const r = el("input"); r.type = "radio"; r.name = "delscope"; r.id = id; r.checked = on; l.append(r, " " + text); c.append(l); return r; };
    one = mk("f-delone", "Nur diesen Termin", true);
    mk("f-delall", "Alle Termine der Serie", false);
  }
  let cb = null;
  if (guests(e)) {
    const l = el("label", "chk");
    cb = el("input"); cb.type = "checkbox"; cb.checked = true; cb.id = "f-delnotify";
    l.append(cb, " Gäste per Mail benachrichtigen");
    c.append(l);
  }
  $("d-info").textContent = "";
  $("d-rsvp").hidden = true;
  actions(["sp", { label: "Abbrechen", id: "a-cancel", run: () => openEvent(e) }, { label: "Löschen", id: "a-delok", kind: "warn", run: () => {
    const input = { calendarId: e.calId, eventId: series && !one.checked ? e.raw.recurringEventId : e.id };
    if (cb) input.notificationLevel = cb.checked ? "ALL" : "NONE";
    deleteNow(e, input, false);
  } }]);
  openDialog();
  $("a-cancel")?.focus();
}
async function deleteNow(e, input, undoable) {
  closeDialog();
  const raw = e.raw;
  replaceLocal(e, null);
  render();
  planer?.onEventDeleted(e);
  const undo = undoable ? () => {
    const again = { calendarId: e.calId, summary: raw.summary || "(Ohne Titel)", ...(e.allDay ? z.allDayInput(e.startKey, e.endKey) : z.timedInput(e.startMs, e.endMs)), ...copyFields(raw) };
    addLocalEvent(e.calId, { ...raw, id: "neu-" + Date.now() });
    write("create_event", again, raw.hangoutLink ? "Wiederhergestellt, mit neuem Meet-Link" : "Wiederhergestellt");
  } : null;
  await write("delete_event", input, input.eventId === e.id ? "Termin gelöscht" : "Serie gelöscht", () => { const d = S.data.get(e.calId); d?.events.push(z.normEvent(raw, e.calId)); }, undo);
}

/** Fragt bei Terminen mit Gästen, ob Google Mails schicken soll. true, false oder null (abbrechen). */
function askNotify(e) {
  return new Promise((resolve) => {
    D = { mode: "confirm", e, resolve };
    $("d-headtext").textContent = "Gäste benachrichtigen?";
    headDot(evColor(e));
    showPanel("confirm");
    const c = $("d-confirm");
    c.textContent = "";
    c.append(el("p", null, `„${e.title || "(Ohne Titel)"}“ hat Gäste. Soll Google ihnen die Änderung per Mail schicken?`));
    $("d-info").textContent = "";
    $("d-rsvp").hidden = true;
    const done = (v) => { const r = D?.resolve; if (D) D.resolve = null; closeDialog(); r?.(v); };
    actions([{ label: "Abbrechen", id: "a-cancel", run: () => done(null) }, "sp", { label: "Ohne Mail", id: "a-nomail", run: () => done(false) }, { label: "Mit Mail an Gäste", id: "a-mail", kind: "pri", run: () => done(true) }]);
    openDialog();
  });
}

// ---------- Agenda ----------
function renderAgenda(v, from, days) {
  const box = el("div", "ag");
  const events = allEvents(true);
  const due = dueCards(from, days);
  let any = false, lastWeek = 0;
  for (let i = 0; i < days; i++) {
    const k = z.addDays(from, i);
    const a = z.wallToMs(k, 0), b = z.wallToMs(z.addDays(k, 1), 0);
    const list = events.filter((e) => (e.allDay ? z.diffDays(e.startKey, k) >= 0 && z.diffDays(k, e.endKey) > 0 : e.startMs < b && e.endMs > a))
      .sort((x, y) => (y.allDay - x.allDay) || x.startMs - y.startMs || String(x.title).localeCompare(String(y.title)));
    const dd = due.filter((c) => c.due === k);
    const fertig = planer?.doneMarks?.(k) || [];
    if (!list.length && !dd.length && !fertig.length && k !== S.today) continue;
    any = true;
    const day = el("section", "ag-day" + (k === S.today ? " today" : ""));
    const h = el("h3");
    h.append(el("span", "dn", String(+k.slice(8))), el("span", null, `${fmtD(k, { weekday: "long" })}, ${fmtD(k, { month: "long" })}`));
    if (k === S.today) h.append(el("span", "tag", "Heute"));
    if (z.isoWeek(k) !== lastWeek) { lastWeek = z.isoWeek(k); h.append(el("span", "kwtag", "KW " + lastWeek)); }
    day.append(h);
    if (!list.length && !dd.length && !fertig.length) day.append(el("p", "ag-none", "Keine Termine"));
    for (const c of dd) {
      const r = el("button", "ag-row due" + (c.late ? " late" : ""));
      r.type = "button"; r.dataset.card = c.id;
      r.style.setProperty("--c", c.color);
      r.append(el("span", "ag-time", "fällig"), el("span", "dot"), el("span", "ag-title", c.title), el("span", "ag-cal", c.plan));
      day.append(r);
    }
    for (const e of list) {
      const r = el("button", "ag-row");
      r.type = "button";
      paintEv(r, e);
      const when = e.allDay ? "ganztags" : `${z.diffDays(k, z.dayKey(e.startMs)) < 0 ? "ab Vortag" : z.hhmm(e.startMs)} – ${z.diffDays(k, z.dayKey(e.endMs - 1)) > 0 ? "Folgetag" : z.hhmm(e.endMs)}`;
      r.append(el("span", "ag-time", when), el("span", "dot"), el("span", "ag-title", e.title || "(Ohne Titel)"), el("span", "ag-cal", calName(e.calId)));
      day.append(r);
    }
    for (const m of fertig) {
      const r = el("button", "ag-row due fertig");
      r.type = "button"; r.dataset.card = m.id;
      r.style.setProperty("--c", m.color);
      const h2 = doneMark(m); h2.onclick = null; h2.title = "";
      r.append(el("span", "ag-time", `erledigt ${z.hhmm(m.ms)}`), h2, el("span", "ag-title", m.title), el("span", "ag-cal", m.plan));
      day.append(r);
    }
    box.append(day);
  }
  if (!any) box.append(el("p", "ag-none", "Keine Termine in den nächsten zwei Wochen."));
  v.append(box);
}
view.addEventListener("click", (ev) => {
  const r = ev.target.closest(".ag-row:not(.due)");
  const e = r && findEv(r.dataset.k);
  if (!e) return;
  const cardId = planer?.cardOfEvent(e);
  if (cardId) planer.openCard(cardId);
  else { anchorTo(r.querySelector(".ag-title").getBoundingClientRect()); openEvent(e); }
});

// ---------- Steuerung ----------
function setView(v) {
  if (v === "x") v = pref.ndays;
  if (/^t[2-9]$/.test(v)) pref.ndays = v;
  if (v === "t1") v = "tag";
  if ((S.view === "monat" || S.view === "agenda") && v !== S.view) S.scrollTop = null;
  S.view = v; pref.view = v; savePref();
  S.mini = null;
  syncWatches(); render(); merke();
}
function step(dir) {
  const n = z.viewRange(S.view, S.anchor).days;
  S.anchor = S.view === "monat" ? z.addMonths(S.anchor, dir) : z.addDays(S.anchor, dir * (S.view === "agenda" ? 7 : n));
  S.mini = null;
  syncWatches(); render(); merke();
}
for (const b of document.querySelectorAll("#calview .seg button")) b.onclick = () => setView(b.dataset.v);
$("b-today").onclick = () => { S.anchor = S.today; S.mini = null; S.scrollTop = null; syncWatches(); render(); merke(); };
$("b-prev").onclick = () => step(-1);
$("b-next").onclick = () => step(1);
$("b-reload").onclick = () => { loadCals(true); refresh(); };
$("b-menu").onclick = () => {
  const a = $("calview");
  if (matchMedia("(max-width: 900px)").matches) a.classList.toggle("sideopen"); else { a.classList.toggle("noside"); pref.calSide = a.classList.contains("noside") ? 0 : 1; savePref(true); }
};
if (pref.calSide === 0) $("calview").classList.add("noside");
$("b-new").onclick = () => {
  const now = Date.now(), m = Math.min(22 * 60, z.snapDown(z.wallMinutes(now), 30) + 30);
  // heute, wenn sichtbar, sonst der erste sichtbare Tag (Befund 35)
  const { from, days } = z.viewRange(S.view, S.anchor);
  const seen = z.diffDays(from, S.today) >= 0 && z.diffDays(from, S.today) < days;
  const key = S.view === "tag" ? S.anchor : seen ? S.today : S.view === "monat" ? S.anchor : from;
  openNew({ allDay: false, startMs: z.wallToMs(key, m), endMs: z.wallToMs(key, m + 60) });
};
$("m-prev").onclick = () => { S.mini = z.addMonths(S.mini || S.anchor, -1); renderMini(); };
$("m-next").onclick = () => { S.mini = z.addMonths(S.mini || S.anchor, 1); renderMini(); };
$("m-grid").addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b?.dataset.k) return;
  S.anchor = b.dataset.k; S.mini = z.monthStart(b.dataset.k);
  if (matchMedia("(max-width: 900px)").matches) $("calview").classList.remove("sideopen");
  syncWatches(); render(); merke();
});

// ---------- Verlauf: Maustasten Zurück/Vor, Alt+Pfeil ----------
// Eigener Verlauf im Speicher (kein history.pushState: im iframe gehört der Browser-Verlauf der Elternseite).
const verlauf = nv.neuerVerlauf();
let stelleWieder = false; // beim Wiederherstellen entsteht kein neuer Eintrag
/** Aktuellen Zustand (Bereich, Kalender-Ansicht und -Datum, Planer-Weg) im Verlauf merken. */
let merkeGeplant = false;
function merke() {
  if (stelleWieder || !S.area || merkeGeplant) return;
  // mehrere Änderungen im selben Schritt (etwa Bereich, dann Planer-Weg) ergeben einen Eintrag
  merkeGeplant = true;
  queueMicrotask(() => { merkeGeplant = false; if (!stelleWieder && S.area) nv.merke(verlauf, { area: S.area, view: S.view, anchor: S.anchor, route: planer?.route?.() ?? null }); });
}
function stelleWiederHer(e) {
  stelleWieder = true;
  try {
    S.view = e.view; S.anchor = e.anchor; S.mini = null; S.scrollTop = null;
    if (e.route) planer?.restoreRoute?.(e.route);
    setArea(e.area);
    if (isArea("kalender")) { syncWatches(); render(); }
  } finally { stelleWieder = false; }
}
/** Zurück (dir < 0) oder Vor (dir > 0). Ein offener Dialog, die Fokus-Ansicht oder die Palette schließt zuerst, wie Escape. */
function navigiere(dir) {
  const dlgs = document.querySelectorAll("dialog[open]");
  if (dlgs.length) {
    const d = dlgs[dlgs.length - 1];
    // alle Dialoge des Planers schließen über ihr „cancel“-Ereignis (Karte, Fokus, ask, Einstellungen)
    if (d.dispatchEvent(new Event("cancel", { cancelable: true }))) { if (isOpen()) closeDialog(); else d.close(); }
    return;
  }
  if (isOpen()) { closeDialog(); return; }
  if (palEl) { closePalette(); return; }
  const e = dir < 0 ? nv.zurueck(verlauf) : nv.vor(verlauf);
  if (e) stelleWiederHer(e);
}
const seitentaste = (ev) => ev.button === 3 || ev.button === 4;
for (const t of ["mousedown", "pointerdown", "mouseup", "pointerup", "auxclick"]) {
  window.addEventListener(t, (ev) => {
    if (!seitentaste(ev)) return;
    ev.preventDefault(); // sonst navigiert der Browser die Elternseite
    // ausgelöst wird einmal beim Loslassen, über pointerup: preventDefault auf pointerdown
    // unterdrückt in Chromium die Ereignisse mousedown/mouseup ganz (am echten Gerät gemessen)
    if (t === "pointerup") navigiere(ev.button === 3 ? -1 : 1);
  }, true);
}
// Maus-Programme, die die Seitentasten als Tastatur-Taste „Browser zurück/vor“ senden
window.addEventListener("keydown", (ev) => {
  if (ev.key !== "BrowserBack" && ev.key !== "BrowserForward") return;
  ev.preventDefault();
  navigiere(ev.key === "BrowserBack" ? -1 : 1);
}, true);
window.addEventListener("keydown", (ev) => {
  if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight")) return;
  if (ev.target.closest?.("input, textarea, select, [contenteditable]")) return;
  ev.preventDefault();
  navigiere(ev.key === "ArrowLeft" ? -1 : 1);
}, true);

// ---------- Bereiche: Kalender, Planer, Mail ----------
function setArea(a) {
  if (!["kalender", "planer", "mail"].includes(a) || (a === S.area && $("app").dataset.area === a)) return;
  if (S.area !== "mail") S.lastArea = S.area;
  S.area = a; pref.area = a; savePref(true);
  $("app").dataset.area = a;
  for (const b of document.querySelectorAll(".nv[data-area]")) b.setAttribute("aria-current", b.dataset.area === a ? "page" : "false");
  // ein offenes Termin-Fenster gehört zum Kalender: beim Wechsel schließen (Befund 12)
  if (a !== "kalender" && isOpen() && D?.mode !== "new") closeDialog();
  closePalette();
  if (a === "mail" && !M.api && !M.loading) M.loading = mountMailView();
  if (a === "kalender") {
    render();
    const sc = document.querySelector(".wk-scroll");
    if (sc && S.scrollTop != null) sc.scrollTop = S.scrollTop;
  }
  if (a === "planer") planer?.show();
  merke();
}
for (const b of document.querySelectorAll(".nv[data-area]")) b.onclick = () => setArea(b.dataset.area);
function applyNav() { $("app").classList.toggle("navsmall", !!pref.navSmall); $("b-fold").setAttribute("aria-label", pref.navSmall ? "Navigation ausklappen" : "Navigation einklappen"); $("b-fold").title = pref.navSmall ? "Ausklappen" : "Einklappen"; }
$("b-fold").onclick = () => { pref.navSmall = !pref.navSmall; savePref(); applyNav(); };
$("b-settings").onclick = () => planer?.openSettings();
$("b-logbuch").onclick = () => toggleLogbuch();
$("b-arbeit").onclick = () => toggleArbeit();
applyNav();

document.addEventListener("keydown", (ev) => {
  if (document.querySelector("dialog[open]")) return; // offene Fenster regeln ihre Tasten selbst
  if (ev.key === "Escape") {
    if (palEl) closePalette();
    else if (S.drag) { const d = S.drag; S.drag = null; try { view.releasePointerCapture(d.id); } catch { /* frei */ } render(); }
    else if (isOpen()) closeDialog();
    else if (isArea("mail")) return; // das Mail-Modul hat eigene Esc-Schritte
    else { $("calview").classList.remove("sideopen"); $("planview").classList.remove("sideopen"); }
    if (isArea("mail")) ev.stopImmediatePropagation();
    return;
  }
  if (ev.target.closest("input, textarea, select, [contenteditable]")) return;
  const ziel = bereichsTaste(ev); // Alt+1 bis Alt+3: Kalender, Planer, Mail
  if (ziel) { ev.preventDefault(); ev.stopImmediatePropagation(); setArea(ziel); return; }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const k = ev.key.toLowerCase();
  if (k === "g") { ev.preventDefault(); setArea(isArea("mail") ? S.lastArea : "mail"); return; }
  if (ev.key === "?" && !isArea("mail")) { ev.preventDefault(); planer?.openSettings("keys"); return; }
  if (isArea("mail")) return; // im Mail-Bereich gelten die Tasten des Mail-Moduls
  if (k === "b") { ev.preventDefault(); setArea(isArea("planer") ? "kalender" : "planer"); return; }
  if (isArea("planer")) { if (planer?.key(ev)) ev.preventDefault(); return; }
  if (k === "delete" && D?.mode === "edit" && D.e && dlg.contains(document.activeElement)) confirmDelete(D.e); // nur im Terminfenster
  else if (k === "t") $("b-today").click();
  else if (k === "d") setView("tag");
  else if (k === "w") setView("woche");
  else if (k === "m") setView("monat");
  else if (k === "a") setView("agenda");
  else if (k === "x") setView("x");
  else if (/^[1-9]$/.test(k)) setView("t" + k);
  else if (k === "arrowleft" || k === "j") step(-1);
  else if (k === "arrowright" || k === "k") step(1);
  else if (k === "c" || k === "n") $("b-new").click();
  else if (k === "q") { setArea("planer"); planer?.focusQuick(); }
  else if (k === "p") { setArea("planer"); planer?.planDay(); }
  else if (k === "f") { setArea("planer"); planer?.key(ev); } // Fokus auch aus dem Kalender
  else if (k === "l") toggleLogbuch();
  else return;
  ev.preventDefault();
});
const ro = new ResizeObserver(() => { if (S.view === "monat" && isArea("kalender")) schedule(); });
ro.observe($("view"));
setInterval(() => {
  const t = z.dayKey(Date.now());
  if (t !== S.today) { S.today = t; schedule(); planer?.show?.(); return; }
  const n = view.querySelector(".now");
  if (n) n.style.top = `${z.wallMinutes(Date.now()) * PXMIN}px`;
}, 30000);

// ---------- App-Fenster und Installation ----------
let desktop = null;
/** App-Symbol: das Logo (logo.svg) als PNG für die Desktop-App. */
async function drawIcon() {
  const img = new Image();
  img.src = new URL("../logo.svg", import.meta.url).href;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  c.getContext("2d").drawImage(img, 0, 0, 512, 512);
  return c.toDataURL("image/png");
}
/**
 * Fenster der installierten App auf die ganze Arbeitsfläche legen (Taskleiste bleibt frei), so dass es
 * aussieht wie maximiert. Die desktop-API kennt kein „maximieren“, nur setBounds. Unter Windows zählt zum
 * Fenster links, rechts und unten ein unsichtbarer Rand von 7 px; ohne ihn einzurechnen bliebe dort ein Spalt.
 */
async function fitWindow() {
  if (!desktop?.window?.setBounds || pref.winFull === false) return;
  const sc = window.screen || {};
  const rand = /Windows/.test(navigator.userAgent) ? 7 : 0;
  const x = Number.isFinite(sc.availLeft) ? sc.availLeft : 0, y = Number.isFinite(sc.availTop) ? sc.availTop : 0;
  const b = { x: x - rand, y, width: sc.availWidth + 2 * rand, height: sc.availHeight + rand };
  if (!(sc.availWidth > 0 && sc.availHeight > 0)) return;
  try {
    const cur = await desktop.window.getBounds();
    if (Math.abs(cur.width - b.width) < 8 && Math.abs(cur.height - b.height) < 8 && Math.abs(cur.x - b.x) < 8 && Math.abs(cur.y - b.y) < 8) return;
    await desktop.window.setBounds(b);
  } catch { /* versteckt oder nicht erlaubt: beim nächsten Sichtbarwerden noch einmal */ }
}
async function setupDesktop() {
  try { desktop = await claude.use("desktop"); } catch { desktop = null; }
  if (desktop?.app) {
    drawIcon().then((png) => desktop.app.dock?.setIcon(png)).catch(() => {});
    fitWindow();
    // beim Installieren ist das Fenster erst versteckt: sobald es sichtbar ist, noch einmal
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") fitWindow(); });
  }
}
/** Knopf zum Installieren oder Öffnen der App, für die Einstellungen. */
async function installButton(box) {
  if (desktop?.app) { box.append(el("p", "info", "Der Planer läuft als App.")); return; }
  let state = null;
  try { state = await desktop?.install?.state(); } catch { state = null; }
  const open = state === "installed" && desktop?.install?.open;
  if (state !== "available" && !open) { box.append(el("p", "info", "Als App installieren geht aus der Claude-Desktop-App heraus.")); return; }
  const b = el("button", "btn self-start" + (open ? "" : " pri"), open ? "App öffnen" : "Als App installieren");
  b.type = "button"; b.id = "st-install";
  b.onclick = () => desktop.install[open ? "open" : "request"]().then(() => {}, () => {});
  box.append(b);
}

// ---------- Planer ----------
function addLocalEvent(calId, raw) {
  const d = S.data.get(calId) || { events: [] };
  const n = z.normEvent(raw, calId); n.saving = true;
  d.events.push(n); S.data.set(calId, d); schedule();
  return n;
}
/** Oberflächen-Einstellungen für die Datensicherung. */
const uiSnapshot = () => Object.fromEntries(UI_KEYS.filter((k) => pref[k] !== undefined).map((k) => [k, pref[k]]));
/** Oberflächen-Einstellungen aus einer Sicherung übernehmen (nur bekannte Schlüssel). */
function importUi(ui) {
  for (const k of UI_KEYS) if (ui && ui[k] !== undefined) pref[k] = ui[k];
  cleanPref();
  savePref();
  applyTheme(); applyNav();
  S.view = pref.view;
  syncWatches(); renderSide(); schedule();
}
/** „Posteingang von selbst ordnen“ ein- oder ausschalten (Einstellungen und Menü im Mail-Bereich). */
function setMailKi(an) { pref.mailKi = an; delete pref.mailKiOffen; savePref(); M.api?.setAutoOrder(an); }
/** Leerer Browser, Speicher geladen: Wer schon Pläne hat, behält das bisherige Verhalten; für neue Nutzer bleibt es aus. */
function mailKiKlaeren(bestand) { if (pref.mailKiOffen) setMailKi(typeof pref.mailKi === "boolean" ? pref.mailKi : bestand); }
const ctx = {
  setMailKi, mailKiKlaeren, nachOben, S, el, fmtD, toast, $, pref, savePref, uiSnapshot, uiShared, uiOffen, importUi, setArea, schedule, render, writable, editable, get PXMIN() { return PXMIN; }, applyTheme, applyNav, applyUi, anchorTo, evColor, isArea,
  merke: () => merke(), allEvents: () => allEvents(), rangeEvents, lookupEvent, fitWindow, installButton,
  dayEvents: (key) => rangeEvents(key, 1).then((r) => { if (r.failed) throw new Error("teilweise nicht geladen"); return r.events; }),
  isHidden: (calId) => hidden(calId),
  covers: (calId, ms) => { const d = S.data.get(calId); if (!d?.sig) return false; const [from, days] = d.sig.split("/"); return ms >= z.wallToMs(from, 0) && ms < z.wallToMs(z.addDays(from, +days), 0); },
  write: (tool, input, okText, onFail, undo) => write(tool, input, okText, onFail, undo),
  addLocalEvent,
  removeLocalEvent(e) { replaceLocal(e, null); schedule(); },
  moveLocalEvent(e, s, t) { replaceLocal(e, rawTimed(e, s, t)); schedule(); },
  setPreview(list) { S.preview = list; schedule(); },
  /** Kalender zeigen, zum Tag springen und, wenn bekannt, den Termin öffnen. */
  showEvent(key, evKey) {
    setArea("kalender");
    const { from, days } = z.viewRange(S.view, S.anchor);
    if (S.view === "monat" || S.view === "agenda" || z.diffDays(from, key) < 0 || z.diffDays(from, key) >= days) { S.anchor = key; if (S.view === "monat" || S.view === "agenda") S.view = "woche"; }
    S.scrollTop = null; S.mini = null;
    syncWatches(); render(); merke();
    const e = evKey && findEv(evKey);
    if (e) openEvent(e);
  },
};
let planer = null;

// ---------- Mail (Modul unter src/mail/) ----------
async function mountMailView() {
  const box = $("mailview");
  box.textContent = "";
  box.append(el("p", null, "Mail wird geladen."));
  try {
    const mod = await import("./mail/mail.js");
    let sample = null;
    try { sample = (await window.claude?.use?.("sample")) || null; } catch { sample = null; }
    M.api = mod.mountMail(box, {
      gmail: mod.gmailHulle(S.mcp),
      sample,
      taskLabel: "Als Karte anlegen",
      theme: pref.theme === "system" ? undefined : THEME[pref.theme],
      autoOrder: pref.mailKi === true, onAutoOrder: setMailKi,
      // „Als Karte anlegen“ fragt nach Plan und Spalte
      onCreateTask: (t) => {
        if (!planer) throw new Error("Der Planer ist noch nicht bereit");
        return planer.createFromMail(t);
      },
      onCreateEvent: (e) => {
        const dur = Math.max(15, Math.min(24 * 60, +e?.durationMin || 60));
        const hint = e?.suggestedStart;
        let init;
        if (hint && /^\d{4}-\d{2}-\d{2}$/.test(hint.date || "")) {
          init = hint.time ? { allDay: false, startMs: z.wallToMs(hint.date, minOf(hint.time)), endMs: z.wallToMs(hint.date, minOf(hint.time) + dur) }
            : { allDay: true, startKey: hint.date, endKey: z.addDays(hint.date, 1) };
        } else {
          const m = z.snapDown(z.wallMinutes(Date.now()), 30) + 30;
          init = { allDay: false, startMs: z.wallToMs(S.today, m), endMs: z.wallToMs(S.today, m + dur) };
        }
        openNew(init);
        $("f-title").value = String(e?.title ?? "").slice(0, 500);
        $("f-desc").value = String(e?.description ?? "").slice(0, 4000);
        $("f-title").focus();
      },
    });
  } catch (err) {
    console.error(err);
    box.textContent = "";
    box.append(el("p", null, "Der Mail-Bereich ließ sich nicht laden."));
  } finally { M.loading = null; }
}

// ---------- Befehlszeile (Strg+K) und Rechtsklick-Menüs ----------
let bz = null;
/** Taste an das Mail-Modul weiterreichen (es hat keine eigene Schnittstelle für Antworten und Archivieren). */
const mailKey = (key, shiftKey = false) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));
const mailOpen = () => !!document.querySelector("#mailview .pm.reading");
const inCal = () => isArea("kalender");
function calCommands() {
  const V = [["tag", "Tagesansicht", "D"], ["woche", "Wochenansicht", "W"], ["monat", "Monatsansicht", "M"], ["agenda", "Agenda", "A"], ["x", "Mehrere Tage", "X"]];
  const go = (fn) => () => { setArea("kalender"); fn(); };
  const list = [
    { id: "n-kal", titel: "Zum Kalender", gruppe: "Navigation", symbol: "kalender", sichtbar: !inCal(), ausfuehren: () => setArea("kalender") },
    { id: "n-plan", titel: "Zum Planer", gruppe: "Navigation", kuerzel: "B", symbol: "planer", sichtbar: !isArea("planer"), ausfuehren: () => setArea("planer") },
    { id: "n-mail", titel: "Zur Mail", gruppe: "Navigation", kuerzel: "G", symbol: "mail", sichtbar: !isArea("mail") && !!S.mcp, ausfuehren: () => setArea("mail") },
    { id: "n-nav", titel: pref.navSmall ? "Navigation ausklappen" : "Navigation einklappen", gruppe: "Navigation", symbol: "navigation", ausfuehren: () => $("b-fold").click() },
    { id: "n-side", titel: "Linke Leiste ein- oder ausblenden", gruppe: "Navigation", symbol: "navigation", sichtbar: !isArea("mail"), ausfuehren: () => (isArea("planer") ? $("pl-menu") : $("b-menu"))?.click() },
    { id: "k-heute", titel: "Heute", gruppe: "Kalender", kuerzel: "T", symbol: "kalender", ausfuehren: go(() => $("b-today").click()) },
    ...V.map(([v, n, kz]) => ({ id: "k-" + v, titel: n, gruppe: "Kalender", kuerzel: kz, symbol: "kalender", sichtbar: !(inCal() && S.view === v), ausfuehren: go(() => setView(v)) })),
    { id: "k-zurueck", titel: "Zurück", gruppe: "Kalender", kuerzel: "←", symbol: "navigation", sichtbar: inCal(), ausfuehren: () => step(-1) },
    { id: "k-weiter", titel: "Weiter", gruppe: "Kalender", kuerzel: "→", symbol: "navigation", sichtbar: inCal(), ausfuehren: () => step(1) },
    { id: "k-neu", titel: "Neuer Termin", gruppe: "Kalender", kuerzel: "N", symbol: "termin", ausfuehren: go(() => $("b-new").click()) },
    { id: "k-datum", titel: "Zu Datum springen", gruppe: "Kalender", symbol: "springen", stichworte: ["gehe zu", "datum"], ausfuehren: () => setTimeout(() => bz?.oeffnen("gehe zu "), 0) },
    { id: "k-arbeit", titel: "Arbeitszeiten eintragen", gruppe: "Kalender", symbol: "kalender", stichworte: ["schicht", "dienst", "arbeit"], ausfuehren: () => planer?.arbeitBearbeiten(S.view === "monat" ? undefined : z.weekStart(S.anchor)) },
    { id: "k-logbuch", titel: pref.logbuch === true ? "Logbuch ausblenden" : "Logbuch einblenden (erfasste Zeit neben dem Plan)", gruppe: "Kalender", kuerzel: "L", symbol: "kalender", ausfuehren: go(() => toggleLogbuch()) },
    { id: "k-wochenende", titel: pref.weekends === false ? "Wochenenden zeigen" : "Wochenenden ausblenden", gruppe: "Kalender", symbol: "kalender", ausfuehren: go(() => { pref.weekends = pref.weekends === false; savePref(); render(); }) },
    ...S.cals.map((c) => ({ id: "k-cal-" + c.id, titel: `${hidden(c.id) ? "Kalender einblenden" : "Kalender ausblenden"}: ${String(c.summary ?? c.id)}`, gruppe: "Kalender", symbol: "kalender",
      ausfuehren: () => { pref.hidden = hidden(c.id) ? pref.hidden.filter((x) => x !== c.id) : [...pref.hidden, c.id]; savePref(); syncWatches(); renderSide(); render(); } })),
    { id: "k-loeschen", titel: "Termin löschen", gruppe: "Kalender", kuerzel: "Entf", symbol: "loeschen", sichtbar: D?.mode === "edit" && !!D.e, ausfuehren: () => D?.e && confirmDelete(D.e) },
    ...(planer?.commands(bz) || []),
    { id: "m-neu", titel: "Neue Mail schreiben", gruppe: "Mail", symbol: "mail", sichtbar: !!S.mcp, ausfuehren: async () => { setArea("mail"); await M.loading; M.api?.compose(); } },
    { id: "m-suche", titel: "In Mails suchen", gruppe: "Mail", kuerzel: "/", symbol: "suche", sichtbar: !!S.mcp, ausfuehren: async () => { setArea("mail"); await M.loading; M.api?.focusSearch(); } },
    { id: "m-neu-laden", titel: "Mails neu laden", gruppe: "Mail", symbol: "mail", sichtbar: isArea("mail"), ausfuehren: () => M.api?.refresh() },
    { id: "m-antworten", titel: "Antworten", gruppe: "Mail", kuerzel: "R", symbol: "antworten", sichtbar: isArea("mail") && mailOpen(), ausfuehren: () => mailKey("r") },
    { id: "m-archiv", titel: "Archivieren", gruppe: "Mail", kuerzel: "E", symbol: "archiv", sichtbar: isArea("mail") && mailOpen(), ausfuehren: () => mailKey("e") },
    { id: "m-karte", titel: "Als Karte anlegen", gruppe: "Mail", kuerzel: "Umschalt+T", symbol: "karte", sichtbar: isArea("mail") && mailOpen(), ausfuehren: () => mailKey("T", true) },
    { id: "m-termin", titel: "Als Termin anlegen", gruppe: "Mail", kuerzel: "Umschalt+M", symbol: "termin", sichtbar: isArea("mail") && mailOpen(), ausfuehren: () => mailKey("M", true) },
    ...[["dunkel", "Dunkles Design"], ["hell", "Helles Design"], ["system", "Design wie das System"]].map(([v, n]) => ({ id: "e-" + v, titel: n, gruppe: "Einstellungen", symbol: "einstellungen", sichtbar: pref.theme !== v, ausfuehren: () => { pref.theme = v; savePref(); applyTheme(); } })),
    ...[["violett", "Violett"], ["blau", "Blau"], ["magenta", "Magenta"]].map(([v, n]) => ({ id: "e-" + v, titel: "Akzentfarbe " + n, gruppe: "Einstellungen", symbol: "farbe", sichtbar: pref.accent !== v, ausfuehren: () => { pref.accent = v; savePref(); applyTheme(); } })),
    { id: "e-tasten", titel: "Tastenkürzel anzeigen", gruppe: "Einstellungen", kuerzel: "?", symbol: "einstellungen", ausfuehren: () => planer?.openSettings("keys") },
    { id: "e-offen", titel: "Einstellungen öffnen", gruppe: "Einstellungen", symbol: "einstellungen", ausfuehren: () => planer?.openSettings() },
    { id: "e-app", titel: "Als App installieren", gruppe: "Einstellungen", symbol: "einstellungen", sichtbar: !!desktop?.install?.request && !desktop?.app, ausfuehren: () => desktop.install.request().then(() => {}, () => {}) },
  ];
  return list.filter((b) => b.sichtbar !== false);
}
/** Suche über geladene Termine und alle Karten (Mails nicht, das wäre ein Gmail-Aufruf je Tastendruck). */
function searchAll(text) {
  const evs = filtere(allEvents(), text, (e) => e.title || "", { max: 8 }).map((e) => ({
    titel: e.title || "(Ohne Titel)", untertitel: `${fmtD(e.startKey, { weekday: "short", day: "numeric", month: "short" })}${e.allDay ? "" : ", " + z.hhmm(e.startMs)} · ${calName(e.calId)}`,
    gruppe: "Termine", ausfuehren: () => ctx.showEvent(e.startKey, e.key) }));
  return [...evs, ...(planer?.searchCards(text, filtere) || [])];
}
async function quickCreate(o) {
  if (o.art !== "termin") { planer?.quickCard(o); return; }
  const init = o.ganztags ? { allDay: true, startKey: o.start, endKey: o.ende || z.addDays(o.start, 1) }
    : o.startMs ? { allDay: false, startMs: o.startMs, endMs: o.endeMs || o.startMs + 36e5 } : null;
  if (!init || !o.titel || !S.mcp || !S.cals.some((c) => writable(c.id))) {
    // ohne Zeit oder Titel: Fenster „Neuer Termin“ vorbefüllt öffnen
    const now = z.snapDown(z.wallMinutes(Date.now()), 30) + 30;
    setArea("kalender");
    openNew(init || { allDay: false, startMs: z.wallToMs(S.today, now), endMs: z.wallToMs(S.today, now + (o.dauer || 60)) });
    $("f-title").value = String(o.titel || "");
    return;
  }
  const calId = writable(pref.lastCal) ? pref.lastCal : S.cals.find((c) => writable(c.id)).id;
  const input = { calendarId: calId, summary: o.titel, ...(init.allDay ? z.allDayInput(init.startKey, init.endKey) : z.timedInput(init.startMs, init.endMs)) };
  addLocalEvent(calId, { id: "neu-" + Date.now(), summary: o.titel, organizer: { self: true }, ...(init.allDay ? { start: { date: init.startKey }, end: { date: init.endKey } } : { start: { dateTime: new Date(init.startMs).toISOString() }, end: { dateTime: new Date(init.endMs).toISOString() } }) });
  const key = init.allDay ? init.startKey : z.dayKey(init.startMs);
  ctx.showEvent(key);
  await write("create_event", input, `Termin angelegt: ${fmtD(key, { weekday: "short", day: "numeric", month: "short" })}${init.allDay ? "" : ", " + z.hhmm(init.startMs)}`);
}
const MOVES = [["15 Minuten später", 15], ["1 Stunde später", 60], ["Auf morgen", 1440], ["Auf nächste Woche", 7 * 1440]];
function eventMenu(e) {
  const ed = editable(e), cardId = planer?.cardOfEvent(e), me = selfAtt(e), meet = e.raw?.hangoutLink;
  const shift = (min) => () => commitMove(e, e.allDay ? z.moveAllDay(e, Math.round(min / 1440)) : z.moveTimed(e, min >= 1440 ? min / 1440 : 0, min >= 1440 ? 0 : min));
  return [
    { titel: "Öffnen", symbol: "bearbeiten", kuerzel: "Enter", ausfuehren: () => openEvent(e) },
    cardId ? { titel: "Karte öffnen", symbol: "karte", ausfuehren: () => planer.openCard(cardId) } : null,
    { titel: "Duplizieren", symbol: "kopieren", deaktiviert: !ed || !!cardId, ausfuehren: () => {
      const len = e.endMs - e.startMs, s = e.allDay ? null : e.endMs;
      const input = { calendarId: e.calId, summary: e.title || "(Ohne Titel)", ...(e.allDay ? z.allDayInput(e.startKey, e.endKey) : z.timedInput(s, s + len)), ...copyFields(e.raw) };
      addLocalEvent(e.calId, { ...e.raw, id: "neu-" + Date.now(), ...(e.allDay ? {} : { start: { dateTime: new Date(s).toISOString() }, end: { dateTime: new Date(s + len).toISOString() } }) });
      write("create_event", input, "Kopie angelegt" + (e.raw?.hangoutLink ? ", mit neuem Meet-Link" : "") + (guests(e) ? ". Gäste sind nicht übernommen." : ""));
    } },
    { titel: "Verschieben", symbol: "verschieben", deaktiviert: !ed, untermenue: MOVES.filter(([, m]) => !e.allDay || m >= 1440).map(([n, m]) => ({ titel: n, ausfuehren: shift(m) })) },
    { titel: "Farbe", symbol: "farbe", deaktiviert: !ed, untermenue: () => [
      ...Object.entries(EVCOL).map(([id, hex]) => ({ titel: PALETTE.find(([x]) => x === hex)?.[1] || "Farbe " + id, haken: e.raw?.colorId === id, ausfuehren: () => setColor(e, id) }))] },
    me && e.raw?.organizer?.self === false ? { titel: "Zu- oder absagen", symbol: "erledigt", untermenue: [["accepted", "Ja"], ["tentative", "Vielleicht"], ["declined", "Nein"]].map(([v, n]) => ({ titel: n, haken: me.responseStatus === v,
      ausfuehren: () => { replaceLocal(e, { ...e.raw, attendees: e.raw.attendees.map((a) => (a.self ? { ...a, responseStatus: v } : a)) }); render(); write("respond_to_event", { calendarId: e.calId, eventId: e.id, responseStatus: v }, v === "accepted" ? "Zugesagt" : v === "declined" ? "Abgesagt" : "Mit Vielleicht geantwortet"); } })) } : null,
    { titel: "Meet-Link kopieren", symbol: "link", deaktiviert: typeof meet !== "string", ausfuehren: () => navigator.clipboard?.writeText(meet).then(() => toast("Meet-Link kopiert"), () => toast("Kopieren ging nicht.")) },
    "-",
    { titel: "Löschen", symbol: "loeschen", kuerzel: "Entf", gefahr: true, deaktiviert: !ed, ausfuehren: () => confirmDelete(e) },
  ].filter(Boolean);
}
function setColor(e, colorId) {
  replaceLocal(e, { ...e.raw, colorId });
  render();
  write("update_event", { calendarId: e.calId, eventId: e.id, colorId }, "Farbe geändert", () => replaceLocal(e, e.raw));
}
/** Rechtsklick in freie Zeit: Tag und Minute unter dem Zeiger. */
function emptyMenu(ev) {
  const cols = ev.target.closest(".cols"), alls = ev.target.closest(".alls"), mc = ev.target.closest(".mc");
  const { from } = z.viewRange(S.view, S.anchor);
  let key, min = null;
  if (cols) {
    const keys = [...cols.querySelectorAll(".col")].map((c) => c.dataset.k);
    const r = cols.getBoundingClientRect();
    key = keys[colAt(ev.clientX, r, keys.length)];
    min = Math.min(23 * 60 + 30, z.snapDown(minAt(ev.clientY, r), 30));
  } else if (alls) {
    const keys = [...view.querySelectorAll(".col")].map((c) => c.dataset.k);
    key = keys[colAt(ev.clientX, alls.getBoundingClientRect(), keys.length)];
  } else if (mc) key = z.addDays(from, +mc.dataset.i);
  if (!key) return null;
  const um = min == null ? "" : z.minToHhmm(min);
  const at = min == null ? null : z.wallToMs(key, min);
  const day = fmtD(key, { weekday: "short", day: "numeric", month: "short" });
  return [
    at != null ? { titel: `Neuer Termin um ${um}`, symbol: "plus", kuerzel: "N", ausfuehren: () => openNew({ allDay: false, startMs: at, endMs: at + 36e5 }) }
      : { titel: `Neuer ganztägiger Termin am ${day}`, symbol: "plus", ausfuehren: () => openNew({ allDay: true, startKey: key, endKey: z.addDays(key, 1) }) },
    at != null ? { titel: `Fokuszeit um ${um}`, symbol: "uhr", ausfuehren: () => { openNew({ allDay: false, startMs: at, endMs: at + 36e5 }); $("f-title").value = "Fokuszeit"; } } : null,
    { titel: at != null ? "Karte hier einplanen" : `Karte am ${day} fällig`, symbol: "karte", deaktiviert: !planer?.openCards().length, untermenue: () => (planer?.openCards() || []).map((c) => ({ titel: c.title,
      ausfuehren: () => (at != null ? planer.blockAt(c.id, at) : planer.quickDue?.(c.id, key)) })) },
    "-",
    { titel: "Gehe zu Datum …", symbol: "springen", ausfuehren: () => bz?.oeffnen("gehe zu ") },
  ].filter(Boolean);
}
document.addEventListener("contextmenu", (ev) => {
  if (ev.target.closest("input, textarea, [contenteditable], #mailview, a")) return; // dort das Menü des Browsers oder des Mail-Moduls
  let items = null;
  const due = ev.target.closest("[data-card]");
  if (due || ev.target.closest("#planview")) items = planer?.menuAt(ev.target);
  else if (ev.target.closest("#view")) {
    const n = ev.target.closest(".ev:not(.prev), .chip:not(.due), .ag-row:not(.due)");
    const e = n && findEv(n.dataset.k);
    items = e ? eventMenu(e) : emptyMenu(ev);
  }
  if (!items?.length) return;
  closePalette();
  kontextmenue(ev, items);
});

async function boot() {
  try { planer = initPlaner(ctx); } catch (e) { console.error(e); }
  try {
    bz = mountBefehle({ befehle: calCommands, suche: searchAll, anlegen: quickCreate, projekte: () => planer?.projekte?.() || [],
      springen: (key) => { setArea("kalender"); S.anchor = key; S.mini = null; if (S.view === "agenda") S.view = "woche"; syncWatches(); render(); merke(); } });
  } catch (e) { console.error(e); }
  const start = S.area;
  S.area = null;
  setArea(start === "mail" && window.claude?.use ? "kalender" : start); // Mail erst mit Verbindung
  renderSide();
  if (!window.claude?.use) {
    S.conn = "none";
    banner("Ohne Verbindung: Der Planer liest Google Kalender nur als claude.ai-Artefakt oder als App aus der Claude-Desktop-App.");
    return;
  }
  setupDesktop();
  let mcp = null;
  try { mcp = await claude.use("mcp"); } catch { mcp = null; }
  if (!mcp) {
    S.conn = "none";
    banner("Diese Ansicht kann keine Verbindungen nutzen. Den Planer in der Claude-Desktop-App oder auf claude.ai öffnen.");
    renderSide();
    return;
  }
  S.mcp = mcp;
  planer?.startePostfach?.((tool, input) => mcp.callTool("Gmail", tool, input));
  if (start === "mail") setArea("mail");
  await loadCals(false);
}
boot();
