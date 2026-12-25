// Karten-Logik des Planers (Etappe 4): Pläne, Spalten, Karten und ihre Ansichten.
// Reine Funktionen ohne DOM, getestet in tests/karten.test.mjs.
import * as z from "./zeit.js";
import * as w from "./wiederholung.js";
import * as lb from "./logbuch.js";
import { WORK as PLAN_WORK } from "./planer.js";

export const PROGRESS = ["Nicht begonnen", "In Arbeit", "Erledigt"];
export const PRIOS = ["", "Niedrig", "Mittel", "Wichtig", "Dringend"]; // 1 bis 4
export const PRIO_ORDER = [4, 3, 2, 1];
export const GROUPS = [["bucket", "Spalte"], ["progress", "Fortschritt"], ["due", "Fälligkeit"], ["prio", "Priorität"], ["label", "Label"]];
export const DUE_GROUPS = [["late", "Überfällig"], ["today", "Heute"], ["tomorrow", "Morgen"], ["week", "Diese Woche"], ["next", "Nächste Woche"], ["later", "Später"], ["none", "Ohne Datum"]];
/** 25 feste Label-Farben je Plan, jede benennbar. Karten merken sich die Nummer. */
export const LABEL_COLORS = [
  ["#e36bb0", "Rosa"], ["#e5484d", "Rot"], ["#e2b93b", "Gelb"], ["#46a758", "Grün"], ["#3e8ee8", "Blau"],
  ["#8e6fe0", "Violett"], ["#b0794a", "Bronze"], ["#9bc53d", "Limette"], ["#2bb7b3", "Aqua"], ["#8b8d98", "Grau"],
  ["#b9bbc6", "Silber"], ["#8d5a3c", "Braun"], ["#c2255c", "Cranberry"], ["#f08a24", "Orange"], ["#f4a48a", "Pfirsich"],
  ["#e8a400", "Ringelblume"], ["#86d98f", "Hellgrün"], ["#1f7a4d", "Dunkelgrün"], ["#12857a", "Petrol"], ["#7cc4f2", "Hellblau"],
  ["#2b55b8", "Dunkelblau"], ["#b7a6f0", "Lavendel"], ["#93408e", "Pflaume"], ["#cfd2d9", "Hellgrau"], ["#565a66", "Dunkelgrau"],
];
export const PLAN_COLORS = ["#a78bfa", "#3e8ee8", "#2bb7b3", "#46a758", "#e2b93b", "#f08a24", "#e5484d", "#e36bb0", "#8b8d98"];
export const EINGANG = "eingang";
/** Plan für Wünsche an den Planer selbst (Befehl „Wunsch notieren“). */
export const WUNSCH_PLAN = "Planer-Wünsche";
/** Plan nach Namen finden, ohne Rücksicht auf Groß- und Kleinschreibung und Leerraum am Rand. */
export function planByName(plans, name) {
  const n = String(name ?? "").trim().toLowerCase();
  return n ? arr(plans).find((p) => String(p?.name ?? "").trim().toLowerCase() === n) || null : null;
}
export const ORDER_STEP = 1024;

const arr = (x) => (Array.isArray(x) ? x : []);
const dayOk = (k) => (typeof k === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k) ? k : null);
const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);

/** Karte aus dem Speicher in die feste Form bringen (fehlende Felder ergänzen, nichts wegwerfen). */
export function normCard(t) {
  const progress = [0, 1, 2].includes(t.progress) ? t.progress : t.done ? 2 : 0;
  return {
    ...t,
    title: String(t.title ?? ""), note: String(t.note ?? ""),
    plan: typeof t.plan === "string" ? t.plan : null, bucket: typeof t.bucket === "string" ? t.bucket : null,
    order: Number.isFinite(t.order) ? t.order : (t.createdAt || 0),
    progress, done: progress === 2,
    prio: [1, 2, 3, 4].includes(t.prio) ? t.prio : 2,
    start: dayOk(t.start), due: dayOk(t.due),
    labels: [...new Set(arr(t.labels).filter((i) => Number.isInteger(i) && i >= 0 && i < LABEL_COLORS.length))],
    checklist: arr(t.checklist).filter((x) => x && typeof x.id === "string").map((x) => ({ id: x.id, text: String(x.text ?? ""), done: !!x.done })),
    links: arr(t.links).filter((x) => x && typeof x.id === "string" && typeof x.url === "string"),
    comments: arr(t.comments).filter((x) => x && typeof x.id === "string"),
    showChecklist: !!t.showChecklist,
    spentMin: spentOk(t.spentMin),
    timeLog: cleanLog(t.timeLog), runningSince: msOk(t.runningSince),
    discarded: progress === 2 && t.discarded === true, discardReason: progress === 2 && t.discarded === true ? String(t.discardReason ?? "").slice(0, 300) : "",
  };
}

/** Gebrauchte Minuten: ganze Zahl 1 bis 1440, sonst null (nicht erfasst). */
export function spentOk(v) {
  if (v === "" || v == null) return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 && n <= 1440 ? n : null;
}

/** Schnellknöpfe der Abfrage: geplante Dauer (falls vorhanden) zuerst, dann 15/30/60/90 ohne Doppelte. */
export const spentChoices = (durMin) => [...new Set([spentOk(durMin), 15, 30, 60, 90].filter(Boolean))];

/** Soll beim Abhaken nachgefragt werden? Nur beim Wechsel auf erledigt und ohne erfasste Zeit. */
export const askSpent = (card, becomesDone) => !!becomesDone && spentOk(card?.spentMin) == null;

/** Zeile „geplant 45 Min., gebraucht 70 Min. (+25)“, leer wenn eines fehlt. */
export function spentLine(card) {
  const a = spentOk(card?.durMin), b = spentOk(card?.spentMin);
  if (!a || !b) return "";
  const d = b - a;
  return `geplant ${a} Min., gebraucht ${b} Min. (${d > 0 ? "+" : d < 0 ? "−" : "±"}${Math.abs(d)})`;
}

export const labelName = (plan, i) => String(plan?.labels?.[i] || LABEL_COLORS[i]?.[1] || "Label");
export const checkCount = (c) => [c.checklist.filter((x) => x.done).length, c.checklist.length];
export const isLate = (c, today) => !c.done && !!c.due && z.diffDays(today, c.due) < 0;

// ---------- Migration aus Etappe 2 ----------
const PRIO_V1 = [2, 1, 2, 3]; // keine, niedrig, mittel, hoch -> Mittel, Niedrig, Mittel, Wichtig

/**
 * Aufgaben aus Etappe 2 (ohne Plan) in den Plan „Eingang“ übernehmen. Der Plan
 * entsteht nur, wenn es solche Aufgaben gibt. Eigene Listen werden Spalten.
 * Kennungen sind fest, damit zwei Geräte dasselbe Ergebnis schreiben.
 * Ergebnis: {meta, tasks (nur geänderte), changed}.
 */
export function migrate(tasks, meta, now = 0) {
  const m = meta && typeof meta === "object" ? meta : {};
  const legacy = arr(tasks).filter((t) => t && !t.plan);
  if (!legacy.length && m.schema >= 2) return { meta: m, tasks: [], changed: false };
  const first = !(m.schema >= 2);
  const plans = arr(m.plans).filter((p) => p && typeof p.id === "string").map((p) => ({ ...p, buckets: arr(p.buckets).map((b) => ({ ...b })) }));
  const out = [];
  const next = { ...m, plans, schema: 2 };
  if (legacy.length) {
    let plan = plans.find((p) => p.id === EINGANG);
    if (!plan) { plan = { id: EINGANG, name: "Eingang", color: PLAN_COLORS[0], buckets: [], labels: {}, createdAt: now }; plans.push(plan); }
    const lists = arr(m.lists).filter((l) => l && typeof l.id === "string");
    const listOf = (t) => (lists.some((l) => l.id === t.list) ? t.list : "eingang");
    const need = new Set(legacy.map(listOf));
    for (const [id, name] of [["eingang", "To do"], ...lists.map((l) => [l.id, String(l.name ?? "Liste")])]) {
      if ((first || need.has(id) || !plan.buckets.length) && !plan.buckets.some((b) => b.id === "b-" + id)) plan.buckets.push({ id: "b-" + id, name });
    }
    const last = new Map();
    for (const c of arr(tasks)) if (c && c.plan === plan.id && Number.isFinite(c.order)) last.set(c.bucket, Math.max(last.get(c.bucket) ?? 0, c.order));
    for (const t of [...legacy].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || cmp(String(a.id), String(b.id)))) {
      const bucket = "b-" + listOf(t);
      const order = (last.get(bucket) ?? 0) + ORDER_STEP;
      last.set(bucket, order);
      out.push({ ...t, plan: plan.id, bucket, order, progress: t.done ? 2 : 0, done: !!t.done, prio: PRIO_V1[t.prio || 0] ?? 2, prioV1: t.prio || 0, labels: [], checklist: [], links: [], comments: [] });
    }
    if (first) {
      next.frames = arr(m.frames).map((f) => {
        if (!f?.filter?.list) return f;
        const { list, ...rest } = f.filter;
        return { ...f, filter: { ...rest, plan: plan.id, bucket: "b-" + (lists.some((l) => l.id === list) ? list : "eingang") } };
      });
    }
  }
  return { meta: next, tasks: out, changed: true };
}

// ---------- Reihenfolge beim Ziehen ----------
export const byOrder = (a, b) => a.order - b.order || (a.createdAt || 0) - (b.createdAt || 0) || cmp(String(a.id), String(b.id));

/** Platz zwischen zwei Nachbarn; null heißt Rand der Spalte. */
export function orderBetween(prev, next) {
  if (prev == null && next == null) return ORDER_STEP;
  if (prev == null) return next - ORDER_STEP;
  if (next == null) return prev + ORDER_STEP;
  return (prev + next) / 2;
}

/**
 * Karte an Stelle index in eine Liste legen (list: Karten der Zielspalte, die
 * bewegte Karte darf enthalten sein und zählt beim Index nicht mit).
 * Ergebnis: Änderungen [{id, order, ...extra}], meist nur für die bewegte Karte.
 */
export function placeCard(list, card, index, extra = {}) {
  const others = list.filter((c) => c.id !== card.id).sort(byOrder);
  const i = Math.max(0, Math.min(Math.round(index), others.length));
  const prev = others[i - 1]?.order ?? null, next = others[i]?.order ?? null;
  if (prev != null && next != null && next - prev < 1e-3) {
    // kein Platz mehr zwischen den Nachbarn: die Spalte neu durchzählen
    const seq = [...others.slice(0, i), card, ...others.slice(i)];
    return seq.map((c, n) => ({ id: c.id, order: (n + 1) * ORDER_STEP, ...(c.id === card.id ? extra : {}) }))
      .filter((x, n) => x.id === card.id || seq[n].order !== x.order);
  }
  return [{ id: card.id, order: orderBetween(prev, next), ...extra }];
}

/** Element in einem Array von Stelle from nach Stelle to schieben (to zählt ohne das Element). */
export function moveItem(list, from, to) {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, x);
  return out;
}

// ---------- Gruppieren ----------
const dueSort = (today) => (a, b) => (a.due ? z.diffDays(today, a.due) : 1e6) - (b.due ? z.diffDays(today, b.due) : 1e6) || b.prio - a.prio || byOrder(a, b);

export function dueGroup(card, today) {
  if (!card.due) return "none";
  const d = z.diffDays(today, card.due);
  if (d < 0) return "late";
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  const w = z.diffDays(z.weekStart(today), card.due);
  return w < 7 ? "week" : w < 14 ? "next" : "later";
}

/** Karten eines Plans in Gruppen: [{key, title, color, cards}]. by: bucket, progress, due, prio, label. */
export function groupCards(cards, plan, by, today) {
  const sorted = [...cards].sort(by === "bucket" ? byOrder : dueSort(today));
  const mk = (key, title, color, test) => ({ key: String(key), title, color: color || null, cards: sorted.filter(test) });
  if (by === "progress") return PROGRESS.map((n, i) => mk(i, n, null, (c) => c.progress === i));
  if (by === "prio") return PRIO_ORDER.map((p) => mk(p, PRIOS[p], null, (c) => c.prio === p));
  if (by === "due") return DUE_GROUPS.map(([k, n]) => mk(k, n, null, (c) => dueGroup(c, today) === k));
  if (by === "label") {
    const used = new Set(cards.flatMap((c) => c.labels));
    for (const k of Object.keys(plan?.labels || {})) if (plan.labels[k] && LABEL_COLORS[+k]) used.add(+k);
    return [...[...used].sort((a, b) => a - b).map((i) => mk(i, labelName(plan, i), LABEL_COLORS[i][0], (c) => c.labels.includes(i))),
      mk("none", "Ohne Label", null, (c) => !c.labels.length)];
  }
  const buckets = arr(plan?.buckets);
  const ids = new Set(buckets.map((b) => b.id));
  return buckets.map((b, i) => mk(b.id, String(b.name ?? "Spalte"), b.color, (c) => c.bucket === b.id || (i === 0 && !ids.has(c.bucket))));
}

/** Was sich ändert, wenn eine Karte in eine andere Gruppe gezogen wird. null: dort nicht ablegbar. */
export function dropPatch(card, by, fromKey, toKey, today) {
  if (by === "progress") return { progress: +toKey };
  if (by === "prio") return { prio: +toKey };
  if (by === "due") {
    if (toKey === "none") return { due: null };
    const ws = z.weekStart(today);
    let key = { today, tomorrow: z.addDays(today, 1), week: z.addDays(ws, 6), next: z.addDays(ws, 7), later: z.addDays(ws, 14) }[toKey];
    if (!key) return null;
    if (toKey === "next" && z.diffDays(today, key) < 2) key = z.addDays(key, 1);
    if (dueGroup({ due: key }, today) !== toKey) return null; // „Diese Woche“ hat am Wochenende keinen freien Tag mehr
    return { due: key, ...(card.start && z.diffDays(card.start, key) < 0 ? { start: key } : {}) };
  }
  if (by === "label") {
    let labels = card.labels.filter((i) => String(i) !== String(fromKey));
    if (toKey !== "none" && !labels.includes(+toKey)) labels = [...labels, +toKey];
    return { labels };
  }
  return { bucket: toKey };
}

// ---------- Filter und Suche ----------
export const emptyFilter = () => ({ q: "", labels: [], prios: [], dues: [], progress: [] });
export const filterCount = (f) => f.labels.length + f.prios.length + f.dues.length + f.progress.length;

/** Innerhalb einer Art gilt oder, zwischen den Arten und. labels: Nummern, -1 für ohne Label. */
export function matchFilter(card, f, today) {
  if (!f) return true;
  if (f.prios?.length && !f.prios.includes(card.prio)) return false;
  if (f.progress?.length && !f.progress.includes(card.progress)) return false;
  if (f.dues?.length) {
    const g = dueGroup(card, today);
    if (!f.dues.includes(g) || (g === "late" && card.done)) return false;
  }
  if (f.labels?.length && !f.labels.some((i) => (i === -1 ? !card.labels.length : card.labels.includes(i)))) return false;
  const q = String(f.q || "").trim().toLowerCase();
  if (q) {
    const hay = `${card.title}\n${card.note}\n${card.checklist.map((x) => x.text).join("\n")}`.toLowerCase();
    if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

// ---------- Raster ----------
/** Sortierung der Tabelle. field: order, title, bucket, progress, prio, start, due, check. Leere Werte stehen unten. */
export function sortGrid(cards, field, dir, plan) {
  const bi = new Map(arr(plan?.buckets).map((b, i) => [b.id, i]));
  const bidx = (c) => bi.get(c.bucket) ?? 0;
  if (field === "order" || !field) return [...cards].sort((a, b) => (bidx(a) - bidx(b) || byOrder(a, b)) * (dir < 0 ? -1 : 1));
  const val = {
    title: (c) => c.title.toLowerCase(), bucket: bidx, progress: (c) => c.progress, prio: (c) => c.prio,
    start: (c) => c.start, due: (c) => c.due,
    check: (c) => (c.checklist.length ? c.checklist.filter((x) => x.done).length / c.checklist.length : null),
  }[field] || (() => null);
  return [...cards].sort((a, b) => {
    const x = val(a), y = val(b);
    if (x == null || y == null) return (x == null) - (y == null) || byOrder(a, b);
    return cmp(x, y) * (dir < 0 ? -1 : 1) || byOrder(a, b);
  });
}

// ---------- Zeitplan ----------
/** Zeitraum einer Karte: von Start bis Fällig, sonst der eine Tag. null ohne Datum. */
export function cardSpan(card) {
  const a = card.start || card.due, b = card.due || card.start;
  if (!a) return null;
  return z.diffDays(a, b) < 0 ? { from: b, to: b } : { from: a, to: b };
}

/** Balken einer Zeile des Zeitplans ab Tag from über days Tage: [{id, card, from, to, order, cutL, cutR}]. */
export function scheduleRow(cards, from, days) {
  const out = [];
  for (const c of cards) {
    const s = cardSpan(c);
    if (!s) continue;
    const a = z.diffDays(from, s.from), b = z.diffDays(from, s.to);
    if (b < 0 || a >= days) continue;
    out.push({ id: c.id, card: c, from: Math.max(0, a), to: Math.min(days - 1, b), order: a, cutL: a < 0, cutR: b >= days });
  }
  return out;
}

/** Karte auf einen Tag ziehen. grab: am wievielten Tag des Balkens angefasst wurde. Start und Fällig wandern gemeinsam. */
export function dropOnDay(card, key, grab = 0) {
  const s = cardSpan(card);
  if (!s) return { due: key };
  const delta = z.diffDays(s.from, key) - grab;
  const patch = {};
  if (card.start) patch.start = z.addDays(card.start, delta);
  if (card.due) patch.due = z.addDays(card.due, delta);
  return patch;
}

// ---------- Wiederkehrende Karten ----------
export const REPEATS = [["", "Nicht wiederholen"], ["daily", "Täglich"], ["weekdays", "Werktags"], ["weekly", "Wöchentlich"], ["monthly", "Monatlich"], ["yearly", "Jährlich"], ["days", "An bestimmten Wochentagen"], ["perweek", "x-mal pro Woche, Tag egal"]];

/** Nächster Termin einer wiederkehrenden Karte nach dem Tag key. monthDay: gewünschter Monatstag (kurze Monate kürzen ihn). */
export function nextDue(key, repeat, monthDay = 0) {
  if (repeat === "daily") return z.addDays(key, 1);
  if (repeat === "weekdays") { let k = z.addDays(key, 1); while (z.weekday(k) > 4) k = z.addDays(k, 1); return k; }
  if (repeat === "weekly") return z.addDays(key, 7);
  if (repeat === "monthly" || repeat === "yearly") {
    const [y, m, d] = key.split("-").map(Number);
    const n = repeat === "monthly" ? { y: y + Math.floor(m / 12), m: (m % 12) + 1 } : { y: y + 1, m };
    const days = new Date(Date.UTC(n.y, n.m, 0)).getUTCDate();
    return z.keyOf(n.y, n.m, Math.min(Math.max(d, monthDay), days));
  }
  return null;
}

/**
 * Ursprünglicher Monatstag einer monatlichen oder jährlichen Karte: Der 31. wird im Februar zum 28. und kommt danach
 * zurück. Gilt nur, solange die Karte am gekürzten Monatsende liegt; von Hand verlegt zählt der neue Tag.
 */
function wishDay(card, key) {
  const d = +key.slice(8), last = z.addDays(key, 1).slice(8) === "01";
  return last && Number.isInteger(card.repeatDay) && card.repeatDay > d && card.repeatDay <= 31 ? card.repeatDay : d;
}
/**
 * Folgekarte, wenn eine wiederkehrende Karte erledigt wird: gleiche Angaben, Checkliste offen, Start und Fällig
 * um einen Schritt weiter, ohne Zeiten, Plantag und Erledigt-Angaben der alten. Sie steht in der Spalte, aus der
 * die alte Karte kam, nie in „Erledigt“. null ohne Wiederholung.
 */
export function nextCard(card, id, now, today, plan = null) {
  if (!card.repeat || !REPEATS.some(([v]) => v === card.repeat)) return null;
  const base = card.due || card.start || today;
  // x-mal pro Woche, Tag egal: fällig am Sonntag, Runde zählt mit
  const pw = card.repeat === "perweek" ? w.perWeekNext(card.round, card.perWeek, card.due, today) : null;
  const due = pw ? pw.due : card.repeat === "days" ? w.nextOnDays(base, card.repeatDays) || nextDue(base, "weekly") : nextDue(base, card.repeat, wishDay(card, base));
  const shift = z.diffDays(base, due);
  const erl = doneBucketId(plan), ids = arr(plan?.buckets).map((b) => b.id);
  const gut = (b) => b && b !== erl && (!plan || ids.includes(b));
  const bucket = [card.bucket, card.fromBucket].find(gut) || ids.find((b) => b !== erl) || card.fromBucket || card.bucket;
  const wd = card.repeat === "monthly" || card.repeat === "yearly" ? wishDay(card, base) : 0;
  return {
    ...card, id, createdAt: now, progress: 0, done: false, doneAt: null, block: null, parts: [], comments: [], wichtig: null,
    bucket, fromBucket: null, timeLog: [], spentMin: null, runningSince: null, myDay: null, discarded: false, discardReason: "",
    repeatDay: wd > +due.slice(8) ? wd : null,
    checklist: card.checklist.map((x) => ({ ...x, done: false })),
    due: card.due ? due : null, start: card.start ? z.addDays(card.start, shift) : null,
    ...(card.due || card.start ? {} : { due }),
    ...(pw ? { round: pw.round, due: pw.due, start: null } : {}),
    order: card.order + 0.5,
  };
}

// ---------- Diagramme ----------
/** Zahlen für die Diagramme eines Plans. counts: [nicht begonnen, in Arbeit, erledigt]. */
export function stats(cards, plan, today) {
  const count = (list) => { const n = [0, 0, 0]; for (const c of list) n[c.progress]++; return n; };
  const late = cards.filter((c) => isLate(c, today)).sort(dueSort(today));
  const groups = (by) => groupCards(cards, plan, by, today).map((g) => ({
    key: g.key, name: g.title, color: g.color, total: g.cards.length, counts: count(g.cards), late: g.cards.filter((c) => isLate(c, today)).length,
  }));
  const counts = count(cards);
  const lateBy = count(late);
  return {
    total: cards.length, counts, late: late.length, lateCards: late,
    // Stand wie bei Planner: pünktlich offen, pünktlich in Arbeit, überfällig, erledigt
    status: [counts[0] - lateBy[0], counts[1] - lateBy[1], late.length, counts[2]],
    buckets: groups("bucket"), prios: groups("prio"),
  };
}

// ---------- Automatisch einplanen ----------
const low = (s) => String(s ?? "").normalize("NFC").trim().toLocaleLowerCase("de");
/** Pläne, die ohne eigene Einstellung nicht automatisch eingeplant werden. */
export const NO_AUTO_PLANS = ["bewerbungen", "bücher"];
/** Schalter „Automatisch einplanen“ eines Plans; fehlt das Feld, gilt der Standard nach dem Namen. */
export const autoPlanOn = (plan) => (typeof plan?.autoPlan === "boolean" ? plan.autoPlan : !NO_AUTO_PLANS.includes(low(plan?.name)));
/** Pläne, die ohne eigene Einstellung nicht als Zielarbeit zählen. */
export const NO_GOAL_PLANS = ["allgemeine to-dos"];
/** Schalter „Zählt als Zielarbeit“ eines Plans; fehlt das Feld, gilt der Standard nach dem Namen. */
export const zielarbeitOn = (plan) => (typeof plan?.zielarbeit === "boolean" ? plan.zielarbeit : !NO_GOAL_PLANS.includes(low(plan?.name)));

// ---------- Eingang (Schnell-Eingabe, Braindump) ----------
/** Name des Plans und der Spalte, in die die Schnell-Eingabe schreibt. */
export const EINGANG_PLAN = "Allgemeine To-dos";
export const EINGANG_SPALTE = "Eingang";
/**
 * Ziel der Schnell-Eingabe: Plan „Allgemeine To-dos“, sonst der Plan „Eingang“.
 * Darin die Spalte „Eingang“; fehlt sie, kommt sie als erste Spalte dazu.
 * Ergebnis: {plan, bucket, buckets (neue Spaltenliste oder null)} oder null ohne passenden Plan.
 */
export function eingangZiel(plans, newBucketId = "b-eingang") {
  const list = arr(plans).filter((p) => p && typeof p.id === "string");
  const plan = list.find((p) => low(p.name) === low(EINGANG_PLAN)) || list.find((p) => p.id === EINGANG) || list.find((p) => low(p.name) === low(EINGANG_SPALTE));
  if (!plan) return null;
  const buckets = arr(plan.buckets);
  const hit = buckets.find((b) => low(b?.name) === low(EINGANG_SPALTE));
  if (hit) return { plan, bucket: hit.id, buckets: null };
  let id = newBucketId;
  while (buckets.some((b) => b?.id === id)) id += "x";
  return { plan, bucket: id, buckets: [{ id, name: EINGANG_SPALTE }, ...buckets] };
}
/**
 * Braindump: jede nicht leere Zeile wird eine Karte. Aufzählungszeichen („-“, „*“, „•“,
 * „1.“, „[ ]“) fallen weg, doppelte Zeilen zählen einmal, höchstens max Einträge.
 */
export function braindump(text, max = 50) {
  const out = [], seen = new Set();
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const t = raw.replace(/^\s*(?:[-*•–]\s+|\d+[.)]\s+|\[[ xX]?\]\s*)*/, "").replace(/\s+/g, " ").trim().slice(0, 500);
    if (!t || seen.has(low(t))) continue;
    seen.add(low(t)); out.push(t);
    if (out.length >= max) break;
  }
  return out;
}
/**
 * Mein Tag: Karten in „oben“ (Zielarbeit, überfällig oder heute fällig) und „sonstiges“ teilen.
 * plans ist eine Map id → Plan. Reihenfolge bleibt erhalten.
 */
export function splitSonstiges(cards, plans, today) {
  const oben = [], sonstiges = [];
  for (const c of cards) {
    const first = isLate(c, today) || c.due === today || zielarbeitOn(plans.get(c.plan));
    (first ? oben : sonstiges).push(c);
  }
  return { oben, sonstiges };
}
/** Spalten, deren Karten nie eingeplant werden (Anfang des Namens, Groß und klein egal). */
export const SKIP_BUCKETS = ["erledigt", "gelesen", "später", "spaeter", "irgendwann", "ideen"];
export const skipBucket = (name) => { const n = low(name); return SKIP_BUCKETS.some((s) => n.startsWith(s)); };
// ---------- Plan-Status: aktiv, später, abgeschlossen ----------
/** Status eines Plans: [Schlüssel, Name]. Fehlt das Feld, ist der Plan aktiv. */
export const PLAN_STATES = [["aktiv", "Aktiv"], ["spaeter", "Später"], ["abgeschlossen", "Abgeschlossen"]];
/** Regel: höchstens so viele aktive Pläne. */
export const MAX_ACTIVE = 3;
/** Status eines Plans; unbekannte oder fehlende Werte gelten als aktiv. */
export const planState = (plan) => (PLAN_STATES.some(([v]) => v === plan?.status) ? plan.status : "aktiv");
export const planStateName = (plan) => PLAN_STATES.find(([v]) => v === planState(plan))[1];
/** Aktive Pläne erscheinen in Navigation und Einplanen. */
export const isOpenPlan = (plan) => !!plan && planState(plan) === "aktiv";
/**
 * Pläne trennen: {aktiv, ruhend}. ruhend = später und abgeschlossen, zuerst die späteren,
 * innerhalb zuletzt geänderte zuerst (statusAt), sonst in der alten Reihenfolge.
 */
export function splitPlanStates(plans) {
  const aktiv = [], ruhend = [];
  for (const pl of arr(plans)) (isOpenPlan(pl) ? aktiv : ruhend).push(pl);
  const rank = (pl) => (planState(pl) === "spaeter" ? 0 : 1);
  ruhend.sort((a, b) => rank(a) - rank(b) || (Number(b.statusAt) || 0) - (Number(a.statusAt) || 0));
  return { aktiv, ruhend };
}
/** Plan mit neuem Status (aktiv entfernt das Feld wieder); unbekannter Status lässt den Plan unverändert. */
export function withPlanState(plan, state, now) {
  if (!PLAN_STATES.some(([v]) => v === state) || planState(plan) === state) return plan;
  const { status, statusAt, ...rest } = plan;
  return state === "aktiv" ? { ...rest, statusAt: now } : { ...rest, status: state, statusAt: now };
}
/** Hinweis, wenn mehr als MAX_ACTIVE Pläne aktiv sind; sonst leer. */
export function activeLimitText(plans) {
  const n = arr(plans).filter(isOpenPlan).length;
  return n > MAX_ACTIVE ? `${n} Pläne sind aktiv. Die Regel sind höchstens ${MAX_ACTIVE}: lege einen auf später oder schließe ihn ab.` : "";
}

/** Darf „Automatisch einplanen“ diese Karte nehmen? Karten ohne gültigen Plan oder aus nicht aktiven Plänen nicht. */
export function autoPlannable(card, plan) {
  if (!card || card.done || !plan || !isOpenPlan(plan) || !autoPlanOn(plan) || isGoalCard(card, plan)) return false;
  const b = (plan.buckets || []).find((x) => x.id === card.bucket);
  return !b || !skipBucket(b.name);
}

// ---------- Wichtigstes zuerst ----------
/** Die als „Wichtigste“ markierte offene Karte des Tages (Feld wichtig = Tag), sonst null. */
export const topCard = (cards, today) => [...cards].find((c) => c && !c.done && c.wichtig === today) || null;
/**
 * Karte als Wichtigste des Tages setzen oder lösen. Je Tag höchstens eine: eine andere
 * Wichtigste desselben Tages verliert die Markierung. Ergebnis: Liste {id, patch}.
 */
export function toggleTop(cards, id, today) {
  const all = [...cards], me = all.find((c) => c.id === id);
  if (!me) return [];
  if (me.wichtig === today) return [{ id, patch: { wichtig: null } }];
  if (me.done) return [];
  return [...all.filter((c) => c.id !== id && c.wichtig === today).map((c) => ({ id: c.id, patch: { wichtig: null } })), { id, patch: { wichtig: today } }];
}
/**
 * Stufe für „Automatisch einplanen“ (kleiner zuerst): 0 die Wichtigste des Tages,
 * dann Zielarbeit-Pläne in ihrer Rangfolge (Reihenfolge der Pläne), zuletzt die übrigen.
 * planList: Pläne in Rangfolge.
 */
export function planTier(card, planList, dayKey) {
  if (card?.wichtig === dayKey) return 0;
  const goals = (planList || []).filter((x) => zielarbeitOn(x));
  const i = goals.findIndex((x) => x.id === card?.plan);
  return i < 0 ? goals.length + 1 : i + 1;
}

// ---------- Einstellungen fürs Planen ----------
/** Standard-Planungszeit in Minuten, siehe planer.js. */
export const WORK = PLAN_WORK;
/** Standard: höchstens so viele Minuten plant „Automatisch einplanen“ je Tag ein. */
export const AUTO_MAX = 180;
/**
 * Einstellungen mit Standardwerten. Der alte Standard 08:00 bis 18:00 wurde
 * früher beim Speichern jeder anderen Einstellung mitgeschrieben; steht genau
 * er da und fehlt der Merker workSet, hat ihn niemand gewählt: dann gilt der
 * neue Standard. Bewusst gesetzte Zeiten (workSet oder andere Werte) bleiben.
 */
export function planSettings(raw) {
  const s = { workStart: WORK.start, workEnd: WORK.end, buffer: 0, defDur: 30, autoMax: AUTO_MAX, blockCal: "", dayStart: 0, ...(raw && typeof raw === "object" ? raw : {}) };
  if (!s.workSet && s.workStart === 480 && s.workEnd === 1080) { s.workStart = WORK.start; s.workEnd = WORK.end; }
  return s;
}

// ---------- Zeiterfassung (Timer je Karte, höchstens einer läuft) ----------
const msOk = (v) => (Number.isFinite(v) && v > 0 ? v : null);

/** Einträge {start,end} in ms bereinigen: nur endliche Zahlen mit end > start, nach Beginn sortiert. */
export const cleanLog = (log) => arr(log)
  .filter((e) => e && typeof e === "object" && msOk(e.start) && msOk(e.end) && e.end > e.start)
  .map((e) => ({ start: e.start, end: e.end })).sort((a, b) => a.start - b.start);

/** Summe der erfassten Zeit in ms (kaputte Einträge zählen nicht). Mit `now` zählt eine laufende Zeit mit. */
export function loggedMs(card, now = null) {
  let s = cleanLog(card?.timeLog).reduce((m, e) => m + (e.end - e.start), 0);
  const r = msOk(card?.runningSince);
  if (now != null && r && now > r) s += now - r;
  return s;
}

/** Änderung, die den Timer einer Karte beendet und den Lauf in timeLog einträgt (Lauf ohne Dauer fällt weg). */
export function stopPatch(card, now) {
  const r = msOk(card?.runningSince), log = cleanLog(card?.timeLog);
  return { timeLog: r && now > r ? [...log, { start: r, end: now }] : log, runningSince: null };
}

/** Karte mit laufendem Timer (die erste, falls Daten mehrere zeigen). */
export const runningCard = (cards) => [...cards].find((c) => msOk(c?.runningSince)) || null;

/**
 * Timer einer Karte umschalten. Ergebnis: Liste {id, patch}; läuft eine andere Karte, wird sie zuerst beendet.
 * Läuft diese Karte, wird sie beendet, sonst gestartet (nicht bei erledigten Karten).
 */
export function toggleTimer(cards, id, now) {
  const all = [...cards], me = all.find((c) => c.id === id);
  if (!me) return [];
  if (msOk(me.runningSince)) return [{ id, patch: stopPatch(me, now) }];
  if (me.done) return [];
  return [...all.filter((c) => c.id !== id && msOk(c.runningSince)).map((c) => ({ id: c.id, patch: stopPatch(c, now) })), { id, patch: { runningSince: now } }];
}

/** Beim Abhaken: laufenden Timer beenden; fehlt spentMin und gibt es erfasste Zeit, daraus setzen (ganze Minuten). */
export function finishPatch(card, now) {
  const p = msOk(card?.runningSince) ? stopPatch(card, now) : {};
  if (spentOk(card?.spentMin) == null) {
    const ms = loggedMs({ timeLog: p.timeLog ?? card?.timeLog });
    const m = ms > 0 ? spentOk(Math.min(1440, Math.max(1, Math.round(ms / 6e4)))) : null; // auch kurze Läufe zählen als 1 Min.
    if (m) p.spentMin = m;
  }
  return p;
}

/** Dauer der kleinen Häkchen-Belohnung beim Erledigen (ms). */
export const REWARD_MS = 600;
/** Gerade eben erledigt? Gibt das Alter in ms zurück (für eine negative Animationsverzögerung, damit ein
 *  erneutes Zeichnen die Animation nicht neu startet), sonst null. */
export function freshDone(card, now, ms = REWARD_MS) {
  if (!card?.done || !Number.isFinite(card.doneAt) || !Number.isFinite(now)) return null;
  const age = now - card.doneAt;
  return age >= 0 && age < ms ? age : null;
}
/** Jüngstes Alter unter frisch erledigten Karten (z. B. für den Knopf „Erledigt n“ einer Spalte), sonst null. */
export function freshestDone(cards, now, ms = REWARD_MS) {
  let best = null;
  for (const c of cards || []) { const a = freshDone(c, now, ms); if (a != null && (best == null || a < best)) best = a; }
  return best;
}

/** Laufzeit als mm:ss (ab einer Stunde h:mm:ss). */
export function clockText(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000)), p2 = (n) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}` : `${p2(Math.floor(s / 60))}:${p2(s % 60)}`;
}

/** Summe als „1 Std 5 Min“ / „12 Min“ / „< 1 Min“, leer bei 0. */
export function loggedText(ms) {
  if (!(ms > 0)) return "";
  const m = Math.round(ms / 6e4);
  return m < 1 ? "< 1 Min" : m >= 60 ? `${Math.floor(m / 60)} Std${m % 60 ? " " + (m % 60) + " Min" : ""}` : `${m} Min`;
}

/** Ganze Minuten als „0 Min“ / „25 Min“ / „1 Std 5 Min“ (für Uhren ohne Sekunden). */
export function minutesText(min) {
  const m = Math.max(0, Math.floor(Number(min) || 0));
  return m >= 60 ? `${Math.floor(m / 60)} Std${m % 60 ? " " + (m % 60) + " Min" : ""}` : `${m} Min`;
}

/**
 * Uhr der Fokus-Ansicht. opt.rest: Rest bis zur geplanten Dauer (durMin) statt Stoppuhr, nur mit Schätzung;
 * opt.sec: Sekunden zeigen, sonst nur Minuten (Stoppuhr abgerundet, Rest aufgerundet, damit „0 Min“ erst am Ende steht).
 * Ist die geplante Dauer erreicht: over, Uhr im Rest-Modus als „+n Min“ und ein leiser Hinweis, mit
 * Pausenvorschlag aus der Einstellung „Pause nach jedem Block“ (pauseMin). Ergebnis: {rest, text, label, sub, over, canRest}.
 */
export function focusClock(card, now, opt = {}, pauseMin = 0) {
  const logged = loggedMs(card, now), dur = spentOk(card?.durMin), canRest = !!dur;
  const rest = !!opt.rest && canRest, sec = opt.sec !== false;
  const left = canRest ? dur * 6e4 - logged : null, over = canRest && left <= 0;
  let text;
  if (!rest) text = sec ? clockText(logged) : minutesText(logged / 6e4);
  else if (!over) text = sec ? clockText(Math.ceil(left / 1000) * 1000) : minutesText(Math.ceil(left / 6e4));
  else text = "+" + (sec ? clockText(-left) : minutesText(-left / 6e4));
  const p = Number.isFinite(pauseMin) && pauseMin > 0 ? Math.round(pauseMin) : 0;
  const sub = over ? "Geplante Dauer erreicht" + (p ? ` · Vorschlag: ${p} Min Pause` : "")
    : canRest ? (rest ? `Rest von ${minutesText(dur)}` : `${minutesText(dur)} geplant`) : "";
  return { rest, text, label: rest ? "Restzeit" : "Erfasste Zeit", sub, over, canRest };
}

// ---------- Fokus-Ansicht: Warteschlange ----------
/**
 * Reihenfolge der Fokus-Warteschlange (nur offene Karten, jede einmal): ganz vorn die Wichtigste des Tages (topCard),
 * dann Karten mit Zeitblock heute nach Startzeit,
 * dann wie in Mein Tag: Überfällig, Heute fällig, Von gestern offen, Für heute vorgemerkt, zuletzt Sonstiges.
 * plans: Map id → Plan; blockOf(card) → {startMs, endMs} oder null. Ergebnis: Liste von Karten.
 */
export function focusQueue(cards, plans, today, blockOf = () => null, now = Date.now()) {
  const all = [...cards].filter((c) => !isGoalCard(c, plans.get(c.plan))), open = all.filter((c) => !c.done);
  const blk = (c) => { const b = blockOf(c); return b && Number.isFinite(b.startMs) ? b : null; };
  const timed = open.filter((c) => { const b = blk(c); return b && z.dayKey(b.startMs) === today; }).sort((a, b) => blk(a).startMs - blk(b).startMs || byOrder(a, b));
  const late = open.filter((c) => isLate(c, today)).sort(byOrder);
  const due = open.filter((c) => c.due === today);
  // vorbei: Block an einem früheren Tag oder Plantag (myDay) vor heute
  const missed = open.filter((c) => { const b = blk(c); return ((b && b.endMs <= now && z.diffDays(z.dayKey(b.startMs), today) > 0) || (!!c.myDay && z.diffDays(c.myDay, today) > 0)) && c.myDay !== today && !late.includes(c) && !due.includes(c); });
  const mine = all.filter((c) => c.myDay === today && c.due !== today && !isLate(c, today) && !c.done);
  const m = splitSonstiges(mine, plans, today), ms = splitSonstiges(missed, plans, today);
  const seen = new Set(), out = [];
  const top = topCard(open, today);
  for (const c of [...(top ? [top] : []), ...timed, ...late, ...due, ...ms.oben, ...m.oben, ...ms.sonstiges, ...m.sonstiges]) if (!seen.has(c.id)) { seen.add(c.id); out.push(c); }
  return out;
}

/** Nächste Karte der Warteschlange nach `id` (Reihenfolge fest, am Ende wieder vorn, die Karte selbst nie); sonst null. */
export function focusNext(queue, id) {
  const list = queue.filter((c) => !c.done), i = list.findIndex((c) => c.id === id);
  const next = i < 0 ? list[0] : list[(i + 1) % list.length];
  return next && next.id !== id ? next : null;
}

// ---------- Wochenziel je Plan (Stunden oder Anzahl, je Woche überschreibbar) ----------
/** Schlüssel der ISO-Woche zu einem Tag, zum Beispiel „2026-W49“ (das Jahr ist das des Donnerstags der Woche). */
export function weekKey(dayKey) {
  const thu = z.addDays(dayKey, 3 - z.weekday(dayKey));
  return `${thu.slice(0, 4)}-W${String(z.isoWeek(dayKey)).padStart(2, "0")}`;
}

const goalNum = (v) => { const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v); return v !== "" && v != null && Number.isFinite(n) && n > 0 && n <= 1000 ? Math.round(n * 100) / 100 : null; };
export { goalNum as goalValue };

/** Wochenziel eines Plans für die Woche des Tages: {kind, value, override} oder null. Die Überschreibung ersetzt nur den Wert. */
export function weekGoalFor(plan, dayKey) {
  const g = plan?.weekGoal;
  if (!g || (g.kind !== "stunden" && g.kind !== "anzahl")) return null;
  const base = goalNum(g.value), ov = goalNum(plan?.weekGoalOverrides?.[weekKey(dayKey)]);
  const value = ov ?? base;
  return value == null ? null : { kind: g.kind, value, override: ov != null };
}

/** Überschreibungen bereinigen und die dieser Woche setzen oder (leerer Wert) entfernen. */
export function withWeekOverride(overrides, dayKey, value) {
  const o = { ...(overrides && typeof overrides === "object" ? overrides : {}) }, v = goalNum(value);
  if (v == null) delete o[weekKey(dayKey)]; else o[weekKey(dayKey)] = v;
  return o;
}

/**
 * Fortschritt der Woche (Montag bis Sonntag, Berliner Zeit) für Karten eines Plans.
 * Stunden: erfasste Zeit der Woche, gerechnet wie im Rückblick (lb.timeIn); mit now zählt ein laufender Timer mit.
 * Anzahl: in dieser Woche erledigte Karten. dayStart: „Tag beginnt um“ in Minuten, verschiebt die Wochengrenze mit.
 * Ergebnis {kind, done}: done in Minuten (Stunden) oder Stück.
 */
export function weekProgress(cards, kind, dayKey, { dayStart = 0, now = null } = {}) {
  const from = z.planDayBounds(z.weekStart(dayKey), dayStart).startMs, to = z.planDayBounds(z.addDays(z.weekStart(dayKey), 7), dayStart).startMs;
  const inWeek = (ms) => Number.isFinite(ms) && ms >= from && ms < to;
  let ms = 0, n = 0;
  for (const c of arr(cards)) {
    if (c.discarded) continue; // verworfene Karten zählen nicht
    if (kind === "anzahl") { if (c.done && inWeek(c.doneAt)) n++; } else ms += lb.timeIn(c, from, to, now);
  }
  return { kind, done: kind === "anzahl" ? n : Math.round(ms / 6e4) };
}

/** Zahl deutsch ohne überflüssige Nullen (4,5). */
const deNum = (n) => String(Math.round(n * 100) / 100).replace(".", ",");

/** Anzeige „4,5 von 6 Std.“ bzw. „2 von 3“ plus Anteil 0 bis 1 für den Balken. */
export function goalText(kind, done, value) {
  const d = kind === "stunden" ? done / 60 : done;
  return { text: kind === "stunden" ? `${deNum(d)} von ${deNum(value)} Std.` : `${deNum(d)} von ${deNum(value)}`, frac: value > 0 ? Math.min(1, d / value) : 0, reached: d >= value };
}

/** Stand des Wochenziels eines Plans oder null ohne Ziel: {kind, value, override, done, text, frac, reached}. */
export function planGoalStatus(plan, cards, dayKey, opt) {
  const g = weekGoalFor(plan, dayKey);
  if (!g) return null;
  const pr = weekProgress(arr(cards).filter((c) => c.plan === plan.id), g.kind, dayKey, opt);
  return { ...g, done: pr.done, ...goalText(g.kind, pr.done, g.value) };
}

// ---------- Wochen-Kapazität: freie Planungszeit gegen offene Stunden-Wochenziele ----------
/** Tage der Woche von dayKey, die noch zählen: ab heute (frühestens Montag) bis Sonntag; leer, wenn die Woche vorbei ist. */
export function capacityDays(dayKey, today) {
  const ws = z.weekStart(dayKey), out = [];
  for (let i = 0; i < 7; i++) { const d = z.addDays(ws, i); if (z.diffDays(today, d) >= 0) out.push(d); }
  return out;
}

/**
 * Kapazität der Woche von dayKey. freeByDay: freie Minuten je verbleibendem Tag (Termine und Planungszeit schon abgezogen);
 * je Tag zählt höchstens maxDay (Tagesgrenze von „Automatisch einplanen“, 0 = ohne Grenze).
 * Wochenziele: nur Pläne mit Stunden-Ziel, offen = Ziel minus diese Woche erfasste Zeit (Anzahl-Ziele haben keine Dauer).
 * Ergebnis {freeMin, goalMin, goals: [{id, name, min}], over, shortMin}.
 */
export function weekCapacity({ freeByDay, maxDay = AUTO_MAX, plans, cards, dayKey, dayStart = 0, now = null }) {
  const cap = maxDay > 0 ? maxDay : Infinity;
  const freeMin = Math.round(arr(freeByDay).reduce((s, m) => s + Math.max(0, Math.min(Number(m) || 0, cap)), 0));
  const goals = [];
  for (const pl of arr(plans)) {
    const g = weekGoalFor(pl, dayKey);
    if (g?.kind !== "stunden") continue;
    const done = weekProgress(arr(cards).filter((c) => c.plan === pl.id), "stunden", dayKey, { dayStart, now }).done;
    goals.push({ id: pl.id, name: pl.name || "", min: Math.max(0, Math.round(g.value * 60 - done)) });
  }
  const goalMin = goals.reduce((s, x) => s + x.min, 0);
  return { freeMin, goalMin, goals, over: goalMin > freeMin, shortMin: Math.max(0, goalMin - freeMin) };
}

/** Stunden auf halbe gerundet: „14 Std.“, „2,5 Std.“ */
export const hoursText = (min) => `${deNum(Math.round((Number(min) || 0) / 30) / 2)} Std.`;

/** Zeile „Diese Woche frei: 14 Std., Wochenziele offen: 17 Std.“; label ersetzt „Diese Woche“ (etwa „KW 51“). */
export function capacityText(cap, label = "Diese Woche") {
  return `${label} frei: ${hoursText(cap.freeMin)}` + (cap.goals.length ? `, Wochenziele offen: ${hoursText(cap.goalMin)}` : "");
}

/**
 * Karten, die am Tag dayKey erledigt wurden (Tagesgrenze über z.planDayKey von doneAt, Tag beginnt um
 * dayStartMin, Standard Mitternacht), älteste zuerst. Alte Karten ohne doneAt und offene Karten zählen nicht.
 */
export function doneOnDay(cards, dayKey, dayStartMin = 0) {
  const nah = Date.parse(dayKey); // grob vorsortieren, die Umrechnung nach Berliner Zeit ist teuer
  return arr(cards).filter((c) => c && c.done && !c.discarded && Number.isFinite(c.doneAt) && Math.abs(c.doneAt - nah) < 3 * 864e5 && z.planDayKey(c.doneAt, dayStartMin) === dayKey).sort((a, b) => a.doneAt - b.doneAt || String(a.id).localeCompare(String(b.id)));
}
/** Heute erledigt, neueste zuerst (für die Liste in Mein Tag). */
export const doneToday = (cards, today, dayStartMin = 0) => doneOnDay(cards, today, dayStartMin).reverse();
/**
 * Häkchen im Kalender nebeneinander legen: Eingabe aufsteigende Minuten (0 bis 1440), Ausgabe je Eintrag die
 * Spur 0, 1, 2 …; liegen zwei Häkchen näher als gap Minuten beieinander, bekommt das spätere die nächste freie Spur.
 */
export function markLanes(minutes, gap = 14) {
  const last = [];
  return arr(minutes).map((m) => {
    let l = last.findIndex((x) => m - x >= gap);
    if (l < 0) l = last.length;
    last[l] = m;
    return l;
  });
}

// ---------- Verwerfen statt Löschen ----------
/** Ist die Karte leer (nichts, was verloren ginge)? Nur dann darf sie endgültig gelöscht werden. */
export function isEmptyCard(card) {
  const c = card || {};
  return !String(c.note ?? "").trim() && !arr(c.checklist).length && !arr(c.comments).length && !arr(c.links).length
    && !arr(c.timeLog).length && !msOk(c.runningSince) && spentOk(c.spentMin) == null;
}

/** Spalte „Erledigt“ des Plans (Name ohne Groß/Klein verglichen) oder null. */
export const doneBucketId = (plan) => arr(plan?.buckets).find((b) => low(b?.name) === "erledigt")?.id ?? null;

/** Ziel-Spalte beim Verwerfen: „Erledigt“, falls es sie gibt, sonst bleibt die Karte, wo sie ist. */
export const discardBucket = (card, plan) => doneBucketId(plan) ?? card.bucket;

/**
 * Änderung für „Verwerfen“: erledigt (done, doneAt, progress 2), discarded, Grund (gekürzt, leer erlaubt),
 * Spalte „Erledigt“ ans Ende, falls vorhanden. cards: alle Karten (für die Reihenfolge).
 */
export function discardPatch(card, reason, plan, cards, now) {
  const bucket = discardBucket(card, plan);
  const patch = { progress: 2, done: true, doneAt: now, discarded: true, discardReason: String(reason ?? "").trim().slice(0, 300) };
  if (bucket !== card.bucket) {
    patch.bucket = bucket; patch.fromBucket = card.bucket;
    patch.order = arr(cards).filter((x) => x.plan === card.plan && x.bucket === bucket && x.id !== card.id).reduce((m, x) => Math.max(m, x.order), 0) + ORDER_STEP;
  }
  return patch;
}

// ---------- Spalte „Erledigt“ als einziger Ort für Fertiges ----------
// Hat ein Plan eine Spalte „Erledigt“, wandert eine abgehakte Karte dorthin (fromBucket merkt die alte Spalte)
// und beim Wiederöffnen zurück. Ziehen in die Spalte erledigt die Karte, Herausziehen öffnet sie wieder.
const endOrder = (cards, card, bucket) => arr(cards).filter((x) => x.plan === card.plan && x.bucket === bucket && x.id !== card.id).reduce((m, x) => Math.max(m, x.order), 0) + ORDER_STEP;
/** Zusätzliche Felder zu einer Kartenänderung (patch), damit Erledigt-Status und Spalte „Erledigt“ zusammenpassen; {} ohne solche Spalte. */
export function doneColumnPatch(card, patch, plan, cards) {
  const erl = doneBucketId(plan);
  if (!erl || !card || !patch) return {};
  const hasB = "bucket" in patch, hasP = "progress" in patch;
  if (hasB && !hasP) {
    if (patch.bucket === erl && !card.done) return { progress: 2, fromBucket: card.bucket !== erl ? card.bucket : (card.fromBucket ?? null) };
    if (patch.bucket !== erl && card.bucket === erl && card.done) return { progress: 0, fromBucket: null };
    return {};
  }
  if (!hasP || hasB) return {};
  const done = patch.progress === 2;
  if (done && !card.done && card.bucket !== erl) return { bucket: erl, fromBucket: card.bucket, order: endOrder(cards, card, erl) };
  if (!done && card.bucket === erl) {
    const ids = arr(plan.buckets).map((b) => b.id);
    const back = card.fromBucket && card.fromBucket !== erl && ids.includes(card.fromBucket) ? card.fromBucket : ids.find((id) => id !== erl);
    return back ? { bucket: back, fromBucket: null, order: endOrder(cards, card, back) } : {};
  }
  return {};
}
/**
 * Auswahl für „Platz schaffen“ bei vollem Speicher: Gruppen erledigter Karten [{id, name, ids}], nie offene und nie Zielkarten.
 * Gelöscht wird daraus nur nach ausdrücklicher Rückfrage.
 */
export function platzGruppen(cards, plans, now) {
  const byId = new Map(arr(plans).map((x) => [x.id, x]));
  const fertig = arr(cards).filter((c) => c?.done && !isGoalCard(c, byId.get(c.plan)));
  const alt = (tage) => fertig.filter((c) => msOk(c.doneAt) && now - c.doneAt > tage * 864e5);
  return [["verworfen", "Verworfene Karten", fertig.filter((c) => c.discarded)], ["jahr", "Erledigt vor mehr als einem Jahr", alt(365)],
    ["halb", "Erledigt vor mehr als sechs Monaten", alt(182)], ["quartal", "Erledigt vor mehr als drei Monaten", alt(91)], ["alle", "Alle erledigten und verworfenen Karten", fertig]]
    .map(([id, name, xs]) => ({ id, name, ids: xs.map((c) => c.id) }));
}
/** Änderung für den Umzug in einen anderen Plan: Erledigtes bleibt erledigt (Spalte „Erledigt“, falls es sie gibt), Offenes kommt in eine offene Spalte. */
export function planMove(card, plan, cards) {
  const erl = doneBucketId(plan), ids = arr(plan?.buckets).map((b) => b.id);
  const bucket = card.done && erl ? erl : ids.find((id) => id !== erl) ?? ids[0];
  if (!bucket) return null;
  return { plan: plan.id, bucket, progress: card.progress, fromBucket: null, order: endOrder(cards, { ...card, plan: plan.id }, bucket) };
}
/**
 * Spalten des Boards (nach Spalte gruppiert) mit Spalte „Erledigt“: Erledigtes aus anderen Spalten steht dort,
 * frisch Abgehaktes bleibt für die Belohnung noch kurz (ms) in seiner alten Spalte.
 */
export function doneColumnGroups(groups, erl, now, ms = REWARD_MS) {
  const list = arr(groups), g = list.find((x) => x.key === erl);
  if (!g) return list;
  const keys = new Set(list.map((x) => x.key));
  const stay = (c) => c.done && freshDone(c, now, ms) != null && c.fromBucket && c.fromBucket !== erl && keys.has(c.fromBucket);
  const moved = list.filter((x) => x.key !== erl).flatMap((x) => x.cards.filter((c) => c.done && !stay(c)));
  const back = g.cards.filter(stay);
  return list.map((x) => x.key === erl
    ? { ...x, cards: [...x.cards.filter((c) => !back.includes(c)), ...moved].sort(byOrder) }
    : { ...x, cards: [...x.cards.filter((c) => !moved.includes(c)), ...back.filter((c) => c.fromBucket === x.key)] });
}

// ---------- Ziel als Kopf des Plans (Entwurf Quest-Idee 10) ----------
// Ein Plan kann ein Ziel haben: plan.goal = {text, due, unit, start, now, target, cardId}. Zielkarten
// (cardId, Titel „Ziel: …“ oder Label „Ziel“) bleiben gespeichert, stehen aber nicht in den Spalten
// und werden nie automatisch eingeplant.
const GOAL_PREFIX = /^\s*ziel\s*:\s*/i; // nur mit Doppelpunkt: „Ziel-Vereinbarung“ ist eine normale Karte
/** Zahl für einen Messwert („84,5“, 84.5) oder null; anders als goalValue auch 0, negativ und groß. */
export const measureNum = (v) => { const n = typeof v === "string" ? Number(v.trim().replace(",", ".")) : Number(v); return v !== "" && v != null && Number.isFinite(n) && Math.abs(n) < 1e9 ? Math.round(n * 100) / 100 : null; };
/** Ist die Karte die Zielkarte ihres Plans? */
export function isGoalCard(card, plan) {
  if (!card || !plan) return false;
  if (plan.goal?.cardId && plan.goal.cardId === card.id) return true;
  if (GOAL_PREFIX.test(card.title || "")) return true;
  return arr(card.labels).some((i) => low(plan.labels?.[i]) === "ziel");
}
/** Titel ohne „Ziel:“ vorn. */
export const goalTitle = (title) => String(title || "").replace(GOAL_PREFIX, "").trim();
/** Änderung, die eine Zielkarte wieder zur normalen Karte macht: „Ziel:“ weg, Label „Ziel“ weg. */
export function unGoalPatch(card, plan) {
  return { title: goalTitle(card.title) || card.title, labels: arr(card.labels).filter((i) => low(plan?.labels?.[i]) !== "ziel") };
}
/** Zielkarten eines Plans, die eigene (cardId) zuerst, sonst offene vor erledigten, dann nach Reihenfolge. */
export function goalCards(plan, cards) {
  const id = plan?.goal?.cardId;
  return arr(cards).filter((c) => c.plan === plan?.id && isGoalCard(c, plan))
    .sort((a, b) => (b.id === id) - (a.id === id) || a.done - b.done || byOrder(a, b));
}
/** Text zur Frist: „heute“, „noch 1 Tag“, „noch 12 Tage“, „1 Tag drüber“, „5 Tage drüber“. */
export function goalDaysText(due, today) {
  const d = z.diffDays(today, due);
  if (d === 0) return "heute";
  const n = Math.abs(d);
  return d > 0 ? `noch ${n} ${n === 1 ? "Tag" : "Tage"}` : `${n} ${n === 1 ? "Tag" : "Tage"} drüber`;
}
/**
 * Messwert: {now, target, start, unit, frac, reached, text}. Ohne Start zählt der Weg ab 0;
 * mit Start auch abwärts (Gewicht 90 → 80). null, wenn Stand oder Zielwert fehlt.
 */
export function goalMeasure(g) {
  const now = measureNum(g?.now), target = measureNum(g?.target), start = measureNum(g?.start);
  if (now == null || target == null) return null;
  const from = start ?? 0, span = target - from;
  const frac = span === 0 ? (now === target ? 1 : 0) : Math.max(0, Math.min(1, (now - from) / span));
  const unit = String(g.unit || "").trim(), u = unit ? " " + unit : "";
  return { now, target, start, unit, frac, reached: span >= 0 ? now >= target : now <= target, text: `Stand heute ${deNum(now)}${u} · Ziel ${deNum(target)}${u}` };
}
/**
 * Ziel-Zeile eines Plans oder null ohne Ziel: {text, due, daysText, late, measure, card, hidden}.
 * Text und Termin aus plan.goal, sonst von der ersten Zielkarte. hidden: Zahl der ausgeblendeten Zielkarten.
 */
export function planGoal(plan, cards, today) {
  const g = plan?.goal && typeof plan.goal === "object" ? plan.goal : {};
  const list = goalCards(plan, cards), card = list[0] || null;
  const text = String(g.text || "").trim() || goalTitle(card?.title);
  const due = g.due || card?.due || null;
  const measure = goalMeasure(g);
  if (!text && !due && !measure) return null;
  return { text: text || "Ohne Titel", due, daysText: due ? goalDaysText(due, today) : "", late: !!due && z.diffDays(today, due) < 0 && !card?.done, measure, card, hidden: list.length };
}
/** plan.goal aus den Feldern des Dialogs; leeres Ziel ohne Karte ergibt null. */
export function goalFromForm(f, cardId = null) {
  const g = { text: String(f.text || "").trim(), due: /^\d{4}-\d{2}-\d{2}$/.test(f.due || "") ? f.due : null, unit: String(f.unit || "").trim().slice(0, 12),
    start: measureNum(f.start), now: measureNum(f.now), target: measureNum(f.target), cardId: cardId || null };
  return g.text || g.due || g.now != null || g.target != null || g.cardId ? g : null;
}
