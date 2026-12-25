// Planer-Logik (Etappe 2): Aufgaben sortieren, Eingabezeile lesen,
// Zeitblöcke erkennen und den Tag automatisch einplanen. Reine Funktionen.
import * as z from "./zeit.js";

export const PRIOS = ["", "niedrig", "mittel", "wichtig", "dringend"]; // 1 bis 4, ohne Angabe gilt mittel
export const MARK_RE = /\[planer:([A-Za-z0-9_-]{4,64})\]/;
export const DONE = "✓ ";
/** Standard-Planungszeit in Minuten: 08:00 bis 22:00 (einzige Quelle, auch für die Einstellungen). */
export const WORK = { start: 480, end: 1320 };

/** Kennung, die einen Termin als Zeitblock einer Aufgabe ausweist. */
export const marker = (taskId) => `[planer:${taskId}]`;
export const blockDescription = (task) =>
  `Zeitblock aus dem Planer${task.note ? "\n\n" + String(task.note).slice(0, 2000) : ""}\n\n${marker(task.id)}`;
export const blockSummary = (title, done) => (done ? DONE : "") + stripDone(title);
export const stripDone = (s) => String(s ?? "").replace(/^✓\s*/, "");

/** Aufgaben-Kennung aus einem Google-Termin (Beschreibung), sonst null. */
export function taskIdOf(rawEvent) {
  const m = MARK_RE.exec(String(rawEvent?.description ?? ""));
  return m ? m[1] : null;
}

/** Zeitblöcke in den geladenen Terminen: Map Aufgaben-Kennung -> Termin (normiert). */
export function findBlocks(events) {
  const out = new Map();
  for (const e of events) {
    const id = taskIdOf(e.raw);
    if (id && !out.has(id)) out.set(id, e);
  }
  return out;
}

/**
 * Eingabezeile lesen: "Bericht schreiben 45m !2 morgen" ->
 * {title, durMin, prio, due}. Dauer als 30m, 1h, 1h30, 1,5h oder [30m];
 * Priorität als !1 bis !4 (niedrig bis dringend) oder ! bis !!!!; Fälligkeit als heute, morgen,
 * übermorgen oder TT.MM.
 */
export function parseQuick(text, todayKey) {
  let t = ` ${String(text ?? "")} `;
  let durMin = null, prio = 0, due = null;
  t = t.replace(/\s\[?(\d+(?:[.,]\d+)?)\s*h(?:\s*(\d{1,2})\s*m?)?\]?(?=\s)/i, (_, h, m) => { durMin = Math.round(parseFloat(h.replace(",", ".")) * 60) + (m ? +m : 0); return " "; });
  if (durMin == null) t = t.replace(/\s\[?(\d{1,3})\s*(?:m|min)\]?(?=\s)/i, (_, m) => { durMin = +m; return " "; });
  t = t.replace(/\s!([1-4])(?=\s)/, (_, p) => { prio = +p; return " "; });
  if (!prio) t = t.replace(/\s(!{1,4})(?=\s)/, (_, p) => { prio = p.length; return " "; });
  const words = [...t.matchAll(/\s(heute|morgen|übermorgen)(?=\s)/gi)];
  if (words.length) {
    const m = words.at(-1), k = m[1].toLowerCase();
    due = z.addDays(todayKey, k === "heute" ? 0 : k === "morgen" ? 1 : 2);
    t = t.slice(0, m.index) + " " + t.slice(m.index + m[0].length);
  }
  // Datum nur mit Punkt dahinter („3.12.“) oder mit Jahr, und nur wenn es den Tag gibt („Raum 2.14“ bleibt Text)
  if (!due) t = t.replace(/\s(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4})?)(?=\s)/, (all, d, m, y) => {
    let year = y ? +y : +todayKey.slice(0, 4);
    if (year < 100) year += 2000;
    const real = (yy) => { const dt = new Date(Date.UTC(yy, +m - 1, +d)); return dt.getUTCMonth() === +m - 1 && dt.getUTCDate() === +d; };
    if (!real(year)) return all;
    let k = z.keyOf(year, +m, +d);
    if (!y && z.diffDays(todayKey, k) < -31) { if (!real(year + 1)) return all; k = z.keyOf(year + 1, +m, +d); }
    due = k;
    return " ";
  });
  const title = t.replace(/\s+/g, " ").trim();
  return { title, durMin: durMin && durMin > 0 && durMin <= 24 * 60 ? durMin : null, prio, due };
}

/** Rang für Sortierung und Einplanen: überfällig und heute zuerst, dann Priorität, dann Fälligkeit. */
export function rank(task, dayKey) {
  const d = task.due;
  const bucket = !d ? 1 : z.diffDays(dayKey, d) <= 0 ? 0 : 2;
  return [bucket, -(task.prio || 0), d ? z.diffDays(dayKey, d) : 9999, task.createdAt || 0];
}
const cmp = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; };

/** Feste Listen aus der Fälligkeit (Tage ab heute). */
export const FIXED = [["ueberfaellig", "Überfällig"], ["heute", "Heute"], ["morgen", "Morgen"], ["bald", "Bald"]];
export function inList(t, list, dayKey) {
  if (!list || list === "*") return true;
  const d = t.due ? z.diffDays(dayKey, t.due) : null;
  if (list === "ueberfaellig") return !t.done && d != null && d < 0;
  if (list === "heute") return d === 0;
  if (list === "morgen") return d === 1;
  if (list === "bald") return d != null && d >= 2 && d <= 7;
  if (list === "spaeter") return d != null && d > 7;
  if (list === "ohne") return d == null;
  return (t.list || "eingang") === list;
}

/** Sortierte und gefilterte Aufgabenliste. */
export function sortTasks(tasks, { by = "faellig", dayKey, query = "", showDone = false, list = null } = {}) {
  const q = String(query).trim().toLowerCase();
  const out = tasks.filter((t) => (showDone || !t.done)
    && inList(t, list, dayKey)
    && (!q || `${t.title} ${t.note || ""}`.toLowerCase().includes(q)));
  const key = {
    faellig: (t) => [t.done ? 1 : 0, ...rank(t, dayKey)],
    prio: (t) => [t.done ? 1 : 0, -(t.prio || 0), t.due ? z.diffDays(dayKey, t.due) : 9999, t.createdAt || 0],
    neu: (t) => [t.done ? 1 : 0, -(t.createdAt || 0)],
    titel: (t) => [t.done ? 1 : 0, String(t.title).toLowerCase()],
  }[by] || ((t) => rank(t, dayKey));
  return out.map((t) => ({ t, k: key(t) })).sort((a, b) => cmp(a.k, b.k)).map((x) => x.t);
}

/** Freie Lücken eines Tages in der Arbeitszeit (Minuten), ab jetzt, ohne belegte Zeiten. */
export function freeSlots({ dayKey, nowMs, busy, workStart = WORK.start, workEnd = WORK.end, step = 15 }) {
  let from = z.wallToMs(dayKey, workStart);
  const to = z.wallToMs(dayKey, workEnd);
  if (nowMs > from) {
    // „jetzt“ als Wanduhr, damit die Umstellungstage stimmen
    const m = nowMs >= z.wallToMs(z.addDays(dayKey, 1), 0) ? 1440 : Math.ceil(z.wallMinutes(nowMs) / step) * step;
    from = Math.max(from, z.wallToMs(dayKey, Math.min(m, 1440)));
  }
  if (from >= to) return [];
  const bs = busy.filter((b) => b.endMs > from && b.startMs < to).map((b) => [Math.max(b.startMs, from), Math.min(b.endMs, to)]).sort((a, b) => a[0] - b[0]);
  const out = [];
  let cur = from;
  for (const [s, e] of bs) {
    if (s > cur) out.push({ startMs: cur, endMs: s });
    cur = Math.max(cur, e);
  }
  if (cur < to) out.push({ startMs: cur, endMs: to });
  return out.filter((s) => s.endMs - s.startMs >= step * 6e4);
}

/** Frames (wiederkehrende Zeitfenster) an einem Tag: [{id, startMs, endMs}]. days: 0 = Montag. */
export function frameWindows(frames, dayKey) {
  const wd = z.weekday(dayKey);
  return (frames || []).filter((f) => f && Array.isArray(f.days) && f.days.includes(wd) && f.end > f.start)
    .map((f) => ({ id: f.id, startMs: z.wallToMs(dayKey, f.start), endMs: z.wallToMs(dayKey, f.end) }));
}

/** Passt eine Karte zum Filter eines Frames (Plan, Spalte, Mindest-Priorität, Höchstdauer)? */
export function taskFits(task, frame) {
  const f = frame?.filter || {};
  if (f.plan && task.plan !== f.plan) return false;
  if (f.bucket && task.bucket !== f.bucket) return false;
  if (f.minPrio && (task.prio || 0) < f.minPrio) return false;
  if (f.maxDur && (task.durMin || 0) > f.maxDur) return false;
  return true;
}

/** Freie Lücken an Frame-Grenzen teilen und mit der Frame-Kennung versehen (null = außerhalb). */
export function tagSlots(slots, wins) {
  const out = [];
  for (const s of slots) {
    const cuts = new Set([s.startMs, s.endMs]);
    for (const w of wins) for (const c of [w.startMs, w.endMs]) if (c > s.startMs && c < s.endMs) cuts.add(c);
    const pts = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i < pts.length - 1; i++) {
      const w = wins.find((x) => x.startMs <= pts[i] && x.endMs >= pts[i + 1]);
      out.push({ startMs: pts[i], endMs: pts[i + 1], fid: w ? w.id : null });
    }
  }
  return out;
}

/**
 * Tag automatisch einplanen: offene, nicht eingeplante Aufgaben nach Rang in
 * die erste passende Lücke. Große Aufgaben werden nicht geteilt.
 * Ergebnis: {plan: [{taskId, startMs, endMs}], rest: [taskId]}.
 */
export function planDay({ dayKey, ...rest }) {
  return planDays({ dayKeys: [dayKey], ...rest });
}

/** Luft beim automatischen Einplanen: höchstens maxRunMin Minuten am Stück (Standard 90), danach mindestens runGap Minuten frei. */
export const AUTO = { maxRunMin: 90, runGap: 30 };

/** Planlänge einer Aufgabe in Millisekunden: Schätzung mal Aufschlag, auf das Raster aufgerundet. Der Block wird so lang angelegt. */
export const planDur = (t, defaultMin = 30, buffer = 0, step = 15) => Math.ceil(((t.durMin || defaultMin) * (1 + buffer)) / step) * step * 6e4;

/**
 * Mehrere Tage einplanen. Je Tag gehen die offenen Aufgaben nach Rang in die
 * freien Lücken, passende Aufgaben bevorzugt in ihre Frames. pause: Minuten
 * Abstand nach jedem Block. split: große Aufgaben dürfen in Teile von mindestens
 * minChunk Minuten zerfallen, auch über mehrere Tage. Später Fälliges kommt nur
 * dran, wenn es im Zeitraum fällig ist oder mindestens „wichtig“ ist.
 * needDur: nur Aufgaben mit eigener Dauer (durMin > 0), die anderen stehen in noDur.
 * maxDay: höchstens so viele Minuten plant der Vorschlag je Tag ein (0 = ohne
 * Grenze); vorhandene Termine zählen nicht mit. Was nicht mehr darunter passt,
 * kommt am nächsten Tag dran. maxRunMin: höchstens so viele Minuten
 * Zeitblöcke am Stück (0 = ohne Grenze; blocks: schon vorhandene eigene Zeitblöcke zählen mit), gemessen vom Anfang des ersten bis
 * zum Ende des letzten Blocks; als am Stück gilt ein Abstand unter runGap Minuten, die
 * Pause zählt also mit hinein. Längere Aufgaben werden mit split in Teile bis zu dieser
 * Länge zerlegt (Teile mindestens minChunk Minuten).
 * tier(task, dayKey): optionale Stufe je Tag, kleinere zuerst, vor dem Rang (etwa Wichtigste, dann Zielarbeit).
 * Ergebnis: {plan: [{taskId, startMs, endMs, frameId, part, dayKey}], rest: [taskId], noDur: [taskId]}.
 */
export function planDays({ dayKeys, nowMs, busy, blocks = [], tasks, workStart = WORK.start, workEnd = WORK.end, step = 15, defaultMin = 30, buffer = 0, frames = [], pause = 0, split = false, minChunk = 30, needDur = false, maxDay = 0, maxRunMin = 0, runGap = 30, tier = null }) {
  const last = dayKeys[dayKeys.length - 1];
  const left = new Map();
  const seen = new Set();
  const plan = [];
  const open = tasks.filter((t) => !t.done && !t.blocked);
  const hasDur = (t) => t.durMin > 0;
  const pool = needDur ? open.filter(hasDur) : open;
  const gap = pause * 6e4, minMs = Math.max(step, minChunk) * 6e4, stepMs = step * 6e4;
  /** Hält der neue Block [a, b) die Grenze in Minuten am Stück ein? */
  const runOk = (a, b) => {
    if (!maxRunMin) return true;
    // nur die Kette um den neuen Block zählt: ein alter, zu langer Block woanders sperrt nicht den ganzen Tag
    let from = a, to = b;
    for (let mehr = true; mehr;) {
      mehr = false;
      for (const x of [...blocks, ...plan]) {
        if (x.endMs <= from - runGap * 6e4 || x.startMs >= to + runGap * 6e4 || (x.startMs >= from && x.endMs <= to)) continue;
        from = Math.min(from, x.startMs); to = Math.max(to, x.endMs); mehr = true;
      }
    }
    return to - from <= maxRunMin * 6e4;
  };
  /** Nächster Startpunkt zum Probieren: ein Raster weiter oder genau dann, wenn die Luft nach einem Block reicht. */
  const next = (a) => [...blocks, ...plan].reduce((m, x) => (x.endMs + runGap * 6e4 > a && x.endMs + runGap * 6e4 < m ? x.endMs + runGap * 6e4 : m), a + stepMs);
  for (const dayKey of dayKeys) {
    const slots = tagSlots(freeSlots({ dayKey, nowMs, busy, workStart, workEnd, step }), frameWindows(frames, dayKey));
    let used = 0; // an diesem Tag schon eingeplant (ms)
    const cap = () => (maxDay > 0 ? Math.max(0, Math.floor((maxDay * 6e4 - used) / stepMs) * stepMs) : Infinity);
    const todo = pool.filter((t) => left.get(t.id) !== 0)
      .map((t) => ({ t, k: rank(t, dayKey), s: tier ? tier(t, dayKey) : 0 }))
      .filter((x) => x.k[0] !== 2 || (x.t.prio || 0) >= 3 || z.diffDays(x.t.due, last) >= 0)
      .sort((a, b) => a.s - b.s || cmp(a.k, b.k)).map((x) => x.t);
    for (const t of todo) {
      seen.add(t.id);
      let need = left.get(t.id) ?? planDur(t, defaultMin, buffer, step);
      const fits = new Set(frames.filter((f) => taskFits(t, f)).map((f) => f.id));
      const passt = (x) => (x.fid && fits.has(x.fid) ? 0 : x.fid ? 2 : 1);
      const order = () => slots.filter((x) => x.endMs - x.startMs >= stepMs).sort((a, b) => passt(a) - passt(b) || a.startMs - b.startMs);
      /** Frühester Platz in der Lücke s für einen Block von lo bis hi: {a, len} oder null. Kein Rest unter minChunk, nicht zu viele am Stück. */
      const fit = (s, hi, lo) => {
        for (let a = s.startMs; a + lo <= s.endMs; a = next(a)) {
          for (let len = Math.min(hi, Math.floor((s.endMs - a) / stepMs) * stepMs); len >= lo; len -= stepMs)
            if ((len === need || need - len >= minMs) && runOk(a, a + len)) return { a, len };
        }
        return null;
      };
      const put = (s, a, len) => {
        const part = plan.filter((x) => x.taskId === t.id).length;
        plan.push({ taskId: t.id, startMs: a, endMs: a + len, frameId: s.fid && fits.has(s.fid) ? s.fid : null, part, dayKey });
        // was vor dem Block frei bleibt, bleibt eine Lücke (mit Pause bis zum Block)
        if (a - gap - s.startMs >= stepMs) slots.push({ startMs: s.startMs, endMs: a - gap, fid: s.fid });
        s.startMs = a + len + gap;
        need -= len; used += len;
      };
      let spot = null;
      if (need <= cap()) for (const s of order()) { const f = fit(s, need, need); if (f) { spot = { s, ...f }; break; } }
      if (spot) put(spot.s, spot.a, spot.len);
      else if (split && need >= 2 * minMs) {
        // mehrmals durch die Lücken: derselbe Tag kann nach der Pause einen weiteren Teil aufnehmen
        for (let again = true; again && need > 0 && cap() >= minMs;) {
          again = false;
          for (const s of order()) {
            const f = fit(s, Math.min(need, cap()), minMs); // kein winziger Rest
            if (f) { put(s, f.a, f.len); again = true; break; }
          }
        }
      }
      left.set(t.id, need);
    }
  }
  plan.sort((a, b) => a.startMs - b.startMs);
  return { plan, rest: [...seen].filter((id) => left.get(id) > 0), noDur: needDur ? open.filter((t) => !hasDur(t)).map((t) => t.id) : [] };
}

/** Belegte Zeiten aus Terminen: zeitgebunden, nicht abgelehnt, nicht als „frei“ markiert. */
export function busyFrom(events) {
  return events.filter((e) => !e.allDay && e.raw?.transparency !== "transparent"
    && !(e.raw?.attendees || []).some((a) => a?.self && a.responseStatus === "declined"))
    .map((e) => ({ startMs: e.startMs, endMs: e.endMs }));
}

/** Neue Kennung für Aufgaben (Buchstaben und Ziffern). */
export function newId() {
  const a = new Uint8Array(10);
  globalThis.crypto.getRandomValues(a);
  return "t" + Array.from(a, (b) => (b % 36).toString(36)).join("");
}

// ---------- Zeitraum zum Einplanen ----------
/** Höchstens so viele Tage auf einmal. */
export const MAX_RANGE = 31;
/** Tage von from bis to (beide eingeschlossen, höchstens MAX_RANGE). */
export function rangeKeys(from, to) {
  const n = Math.min(MAX_RANGE, Math.max(1, z.diffDays(from, to) + 1));
  return Array.from({ length: n }, (_, i) => z.addDays(from, i));
}
/** Zeitraum {kind: heute|morgen|tage, from, to} als feste Tage; ein vergangener Bereich rückt auf heute. */
export function resolveRange(range, today) {
  if (range?.kind === "morgen") { const t = z.addDays(today, 1); return { kind: "morgen", from: t, to: t }; }
  if (range?.kind === "tage" && range.from && range.to && z.diffDays(today, range.to) >= 0) {
    const from = z.diffDays(today, range.from) < 0 ? today : range.from;
    return { kind: "tage", from, to: rangeKeys(from, range.to).at(-1) };
  }
  return { kind: "heute", from: today, to: today };
}
/** Klick im Monatskalender: ein später Tag nach einem einzelnen ergibt den Bereich, sonst beginnt die Wahl neu. */
export function pickRange(sel, key) {
  if (sel && sel.from === sel.to && z.diffDays(sel.from, key) > 0) return { from: sel.from, to: rangeKeys(sel.from, key).at(-1) };
  return { from: key, to: key };
}
/** Wichtigste zuerst: Priorität, dann Fälligkeit (ohne Datum zuletzt), dann Titel. */
export function byUrgency(a, b) {
  return (b.prio || 0) - (a.prio || 0)
    || (a.due ? (b.due ? (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) : -1) : b.due ? 1 : 0)
    || String(a.title ?? "").localeCompare(String(b.title ?? ""), "de");
}

// ---------- Datensicherung ----------
export const BACKUP_APP = "planer-sicherung";
export const BACKUP_VERSION = 1;
const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
/** Kennungen landen im Pfad des Speichers: nur Buchstaben, Ziffern, _ und -, wie beim Postfach und in den Zeitblöcken. */
const withId = (x) => isObj(x) && typeof x.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(x.id);

/** Dateiname der Sicherung: planer-sicherung-JJJJ-MM-TT.json (Ortszeit). */
export function backupFileName(date = new Date()) {
  const d = (n) => String(n).padStart(2, "0");
  return `${BACKUP_APP}-${date.getFullYear()}-${d(date.getMonth() + 1)}-${d(date.getDate())}.json`;
}

/** Sicherung als einfaches Objekt: alle Pläne, alle Karten (auch erledigte), Einstellungen, Frames und Oberfläche. */
export function buildBackup({ cards = [], meta = {}, ui = {}, now = Date.now() } = {}) {
  return {
    app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: new Date(now).toISOString(),
    plans: (Array.isArray(meta.plans) ? meta.plans : []).filter(withId),
    cards: cards.filter(withId),
    settings: isObj(meta.settings) ? meta.settings : {},
    frames: (Array.isArray(meta.frames) ? meta.frames : []).filter(withId),
    ui: isObj(ui) ? ui : {},
  };
}

/** Datei prüfen: {ok, error, data, plans, cards, stand} (stand = ISO-Zeitpunkt oder null). */
export function parseBackup(text) {
  const bad = (error) => ({ ok: false, error });
  let d;
  try { d = JSON.parse(String(text)); } catch { return bad("Die Datei ist kein gültiges JSON."); }
  if (!isObj(d)) return bad("Die Datei enthält keine Sicherung.");
  if (d.app !== undefined && d.app !== BACKUP_APP) return bad("Die Datei stammt nicht aus dem Planer.");
  if (!Number.isInteger(d.version)) return bad("Das Versionsfeld fehlt.");
  if (d.version > BACKUP_VERSION) return bad("Die Sicherung ist neuer als diese Planer-Version.");
  if (!Array.isArray(d.plans) || !Array.isArray(d.cards)) return bad("Pläne oder Karten fehlen in der Datei.");
  const plans = d.plans.filter(withId), cards = d.cards.filter(withId);
  const verworfen = d.plans.length - plans.length + d.cards.length - cards.length + (Array.isArray(d.frames) ? d.frames.filter((x) => !withId(x)).length : 0);
  const t = Date.parse(d.exportedAt);
  return {
    ok: true, verworfen, plans: plans.length, cards: cards.length, stand: Number.isFinite(t) ? new Date(t).toISOString() : null,
    data: {
      plans, cards, frames: Array.isArray(d.frames) ? d.frames.filter(withId) : [],
      settings: isObj(d.settings) ? d.settings : {}, ui: isObj(d.ui) ? d.ui : {},
    },
  };
}

/**
 * Sicherung einspielen: fügt hinzu, überschreibt gleiche Kennungen, löscht nichts.
 * Gibt die neuen Metadaten und die zu schreibenden Karten zurück.
 */
export function mergeBackup(data, meta = {}) {
  const byId = (cur, add) => {
    const m = new Map((Array.isArray(cur) ? cur : []).filter((x) => isObj(x) && typeof x.id === "string").map((x) => [x.id, x]));
    for (const x of add) m.set(x.id, x);
    return [...m.values()];
  };
  const next = {
    ...meta,
    plans: byId(meta.plans, data.plans),
    frames: byId(meta.frames, data.frames),
    settings: { ...(isObj(meta.settings) ? meta.settings : {}), ...data.settings },
    schema: Math.max(2, meta.schema || 0),
  };
  return { meta: next, cards: data.cards, ui: data.ui };
}

// ---------- Nur Tage zuweisen ----------
/**
 * „Automatisch einplanen“ ohne Uhrzeit: offene Aufgaben nach Rang auf die Tage verteilen, je Tag
 * höchstens maxDay Minuten (Dauer, sonst defaultMin; 0 = ohne Grenze). Aufgaben mit Plantag (myDay)
 * im Zeitraum belegen ihren Tag und bleiben, solche mit späterem Plantag auch. Eine Aufgabe über maxDay
 * bekommt einen sonst leeren Tag. Später Fälliges nur, wenn im Zeitraum fällig oder mindestens „wichtig“.
 * Ergebnis: {assign: [{taskId, dayKey, min}], rest: [taskId]}.
 */
export function assignDays({ dayKeys, tasks, maxDay = 0, defaultMin = 30 }) {
  const first = dayKeys[0], last = dayKeys[dayKeys.length - 1];
  const len = (t) => (t.durMin > 0 ? t.durMin : defaultMin);
  const used = new Map(dayKeys.map((key) => [key, 0]));
  const open = tasks.filter((t) => !t.done && !t.blocked);
  for (const t of open) if (used.has(t.myDay)) used.set(t.myDay, used.get(t.myDay) + len(t));
  const todo = open.filter((t) => !t.myDay || z.diffDays(t.myDay, first) > 0)
    .map((t) => ({ t, k: rank(t, first) }))
    .filter((x) => x.k[0] !== 2 || (x.t.prio || 0) >= 3 || z.diffDays(x.t.due, last) >= 0)
    .sort((a, b) => cmp(a.k, b.k)).map((x) => x.t);
  const assign = [], rest = [];
  for (const t of todo) {
    const min = len(t);
    const day = dayKeys.find((key) => !maxDay || used.get(key) + min <= maxDay || used.get(key) === 0);
    if (!day) { rest.push(t.id); continue; }
    used.set(day, used.get(day) + min);
    assign.push({ taskId: t.id, dayKey: day, min });
  }
  return { assign, rest };
}
