// Reine Rechenlogik für die Übersicht (Projekt-Kacheln) und das Board nach Zeit in Meine Aufgaben.
// Kein DOM, damit sich alles mit Node prüfen lässt.
import * as z from "./zeit.js";
import * as k from "./karten.js";

// ---------- Board nach Zeit ----------
/** Spalten des Boards: [Schlüssel, Titel]. */
export const TIME_COLS = [["late", "Überfällig"], ["today", "Heute"], ["tomorrow", "Morgen"], ["week", "Diese Woche"], ["later", "Später"]];

/** Spalte einer Karte: late, today, tomorrow, week, later oder none (ohne Datum). Erledigte Karten nach ihrem Datum. */
export function timeColumn(card, today) {
  if (!card?.due) return "none";
  const d = z.diffDays(today, card.due);
  if (d < 0) return "late";
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  return z.diffDays(z.weekStart(today), card.due) < 7 ? "week" : "later";
}

/**
 * Neue Fälligkeit beim Ablegen in einer Spalte: {due} oder null, wenn die Spalte nichts annimmt.
 * Heute, Morgen, Diese Woche = übermorgen (nur wenn noch in dieser Woche), Später = Montag der nächsten Woche (am Sonntag Dienstag, damit sie nicht in „Morgen“ landet),
 * none = Datum entfernen, Überfällig nimmt nichts an.
 */
export function dropDue(colKey, today) {
  if (colKey === "none") return { due: null };
  if (colKey === "today") return { due: today };
  if (colKey === "tomorrow") return { due: z.addDays(today, 1) };
  if (colKey === "week") {
    const key = z.addDays(today, 2);
    return z.diffDays(z.weekStart(today), key) < 7 ? { due: key } : null;
  }
  if (colKey === "later") {
    const mon = z.addDays(z.weekStart(today), 7);
    return { due: z.diffDays(today, mon) < 2 ? z.addDays(today, 2) : mon }; // Sonntag: Montag wäre „Morgen“, also Dienstag
  }
  return null;
}

/** Karten in die Spalten verteilen: {late: [...], today: [...], …, none: [...]}; innerhalb nach Datum, dann Priorität. */
export function timeBoard(cards, today) {
  const out = Object.fromEntries([...TIME_COLS.map(([key]) => key), "none"].map((key) => [key, []]));
  const sorted = [...cards].sort((a, b) => (!!a.done - !!b.done) || String(a.due || "").localeCompare(String(b.due || "")) || (b.prio || 0) - (a.prio || 0) || (a.order || 0) - (b.order || 0));
  for (const c of sorted) out[timeColumn(c, today)].push(c);
  return out;
}

// ---------- Übersicht ----------
/** Nächste Karte eines Plans: überfällig zuerst, dann nach Fälligkeit, dann nach Priorität; nur offene. */
export function nextCard(cards, today) {
  const rank = (c) => (c.due ? (z.diffDays(today, c.due) < 0 ? 0 : 1) : 2);
  const open = cards.filter((c) => !c.done);
  open.sort((a, b) => rank(a) - rank(b) || (a.due && b.due ? a.due.localeCompare(b.due) : 0) || (b.prio || 0) - (a.prio || 0) || (a.order || 0) - (b.order || 0));
  return open[0] || null;
}

/** Groß oben, wenn der Plan ausdrücklich als Zielarbeit zählt oder diese Woche ein Wochenziel hat. */
export const isActivePlan = (plan, today) => plan?.zielarbeit === true || !!k.weekGoalFor(plan, today);

/**
 * Pläne für „Aktiv“: ausdrücklich aktive (Zielarbeit oder Wochenziel). Gibt es keine, die bis zu drei Pläne
 * mit den meisten in den letzten 7 Tagen erledigten oder in den nächsten 7 Tagen fälligen Karten.
 * Ergebnis: {active, rest, auto} mit auto = true, wenn nach Bewegung gewählt wurde.
 */
export function pickActive(plans, cards, today) {
  const exp = plans.filter((pl) => isActivePlan(pl, today));
  if (exp.length) return { active: exp, rest: plans.filter((pl) => !exp.includes(pl)), auto: false };
  const score = (pl) => cards.filter((c) => c.plan === pl.id && !c.discarded && (
    c.done ? Number.isFinite(c.doneAt) && Math.abs(z.diffDays(today, z.dayKey(c.doneAt))) <= 7 : !!c.due && z.diffDays(today, c.due) <= 7)).length;
  const top = plans.map((pl, i) => ({ pl, i, n: score(pl) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 3).map((x) => x.pl);
  return { active: top, rest: plans.filter((pl) => !top.includes(pl)), auto: true };
}

const deNum = (n) => String(Math.round(n * 10) / 10).replace(".", ",");

/** Kurzform des Wochenziels für die Pille: „2 / 6 Std“ oder „1 / 3“. */
export const goalPill = (g) => (g.kind === "stunden" ? `${deNum(g.done / 60)} / ${deNum(g.value)} Std` : `${deNum(g.done)} / ${deNum(g.value)}`);

/**
 * Zahlen einer Plan-Kachel. cards: alle Karten (werden auf den Plan beschränkt).
 * {open, late, total, doneWeek, goal, frac, pill, ring, next, nextDue}
 */
export function planStats(plan, cards, today, opt) {
  const cs = cards.filter((c) => c.plan === plan.id);
  const open = cs.filter((c) => !c.done);
  const late = open.filter((c) => k.isLate(c, today)).length;
  const doneWeek = k.weekProgress(cs, "anzahl", today, opt).done;
  const goal = k.planGoalStatus(plan, cs, today, opt);
  const doneN = cs.length - open.length;
  const frac = goal ? goal.frac : cs.length ? doneN / cs.length : 0;
  const upcoming = open.map((c) => c.due).filter((d) => d && z.diffDays(today, d) >= 0).sort();
  return {
    open: open.length, late, total: cs.length, doneWeek, goal, frac,
    pill: goal ? goalPill(goal) : `${open.length} offen`,
    ring: goal ? `${Math.round(frac * 100)} %` : `${doneN} / ${cs.length}`,
    next: nextCard(cs, today), nextDue: upcoming[0] || null,
  };
}

// ---------- Wochenbrett (Tagesliste ohne Uhrzeit) ----------
/**
 * Plantag einer Karte im Wochenbrett: {day, from}. Plantag ist myDay, sonst die Fälligkeit.
 * Offene Karten mit vergangenem Plantag rücken auf heute (automatischer Übertrag), from ist dann der alte Tag.
 * day = null: ohne Tag.
 */
export function weekPlace(card, today) {
  const day = card?.myDay || card?.due || null;
  if (!day) return { day: null, from: null };
  if (!card.done && z.diffDays(day, today) > 0) return { day: today, from: day };
  return { day, from: null };
}

/** Sieben Tage ab from (Montag): {keys, days: {key: [...]}, none: [...]}; Karten außerhalb der Woche fehlen. */
export function weekBoard(cards, from, today) {
  const keys = Array.from({ length: 7 }, (_, i) => z.addDays(from, i));
  const days = Object.fromEntries(keys.map((key) => [key, []]));
  const none = [];
  const sorted = [...cards].sort((a, b) => (!!a.done - !!b.done) || (b.prio || 0) - (a.prio || 0) || String(a.due || "~").localeCompare(String(b.due || "~")) || (a.order || 0) - (b.order || 0));
  for (const c of sorted) {
    const { day } = weekPlace(c, today);
    if (!day) none.push(c);
    else if (days[day]) days[day].push(c);
  }
  return { keys, days, none };
}

/** Ablegen im Wochenbrett: {myDay} oder null. "none" entfernt den Plantag, vergangene Tage nehmen nichts an. Die Fälligkeit bleibt. */
export function weekDrop(key, today) {
  if (key === "none") return { myDay: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key)) || z.diffDays(today, key) < 0) return null;
  return { myDay: key };
}

/** „Von gestern offen“ ohne Block: offen, mit Plantag vor heute. */
export const carriedOver = (card, today) => !card.done && !!card.myDay && z.diffDays(card.myDay, today) > 0;
