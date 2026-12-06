// Nachsichtige Logbuch-Regeln für die Zeiteinträge der Karten (timeLog: [{start, end}] in ms).
// Reine Funktionen ohne DOM, getestet in tests/logbuch.test.mjs.

const MIN = 6e4;
export const PAUSE_MIN = 10; // kürzere Pausen zwischen zwei Einträgen derselben Karte verschmelzen
export const FORGOT_MIN = 180; // ein Timer, der länger läuft, gilt als womöglich vergessen

const ok = (e) => e && Number.isFinite(e.start) && Number.isFinite(e.end) && e.end > e.start;

/** Einträge sortieren und Pausen unter gapMin Minuten (auch Überlappungen) zu einem Eintrag verschmelzen. */
export function mergeLog(log, gapMin = PAUSE_MIN) {
  const xs = (Array.isArray(log) ? log : []).filter(ok).map((e) => ({ start: e.start, end: e.end })).sort((a, b) => a.start - b.start);
  const out = [];
  for (const e of xs) {
    const last = out[out.length - 1];
    if (last && e.start - last.end < gapMin * MIN) last.end = Math.max(last.end, e.end);
    else out.push(e);
  }
  return out;
}

/** Zeitraum nur in der Vergangenheit: endet er nach nowMs, rückt er (mit gleicher Dauer) davor. Mindestens 1 Minute lang. */
export function clampPast(start, end, nowMs) {
  let s = Math.min(start, end), e = Math.max(start, end);
  if (e - s < MIN) e = s + MIN;
  if (e > nowMs) { s -= e - nowMs; e = nowMs; }
  return { start: s, end: e };
}

/** Eintrag nachtragen: in die Vergangenheit gerückt und mit Nachbarn verschmolzen. */
export const addEntry = (log, start, end, nowMs) => mergeLog([...(log || []), clampPast(start, end, nowMs)]);

/** Eintrag i um dMs verschieben (nur in die Vergangenheit), danach verschmelzen. */
export function moveEntry(log, i, dMs, nowMs) {
  const xs = mergeLog(log), e = xs[i];
  if (!e) return xs;
  return mergeLog([...xs.slice(0, i), clampPast(e.start + dMs, e.end + dMs, nowMs), ...xs.slice(i + 1)]);
}

/** Ende von Eintrag i neu setzen: höchstens nowMs, mindestens 1 Minute nach Beginn. */
export function setEntryEnd(log, i, endMs, nowMs) {
  const xs = mergeLog(log), e = xs[i];
  if (!e) return xs;
  return mergeLog([...xs.slice(0, i), { start: e.start, end: Math.max(e.start + MIN, Math.min(endMs, nowMs)) }, ...xs.slice(i + 1)]);
}

/** Eintrag i entfernen. Ergebnis {log, entry}. */
export function takeEntry(log, i) {
  const xs = mergeLog(log);
  return { log: xs.filter((_, j) => j !== i), entry: xs[i] || null };
}

/** Eintrag i von Karte from an Karte to geben. Ergebnis [{id, patch}] oder [] (gleiche Karte, kein Eintrag). */
export function reassign(from, i, to) {
  if (!from || !to || from.id === to.id) return [];
  const { log, entry } = takeEntry(from.timeLog, i);
  if (!entry) return [];
  return [{ id: from.id, patch: { timeLog: log } }, { id: to.id, patch: { timeLog: mergeLog([...(to.timeLog || []), entry]) } }];
}

/** Vergessenen Timer kürzen: beendet den Lauf bei endMs (zwischen Start + 1 Min. und jetzt). */
export function shortenRunning(card, endMs, nowMs) {
  const r = card?.runningSince;
  if (!Number.isFinite(r) || r <= 0) return null;
  const end = Math.max(r + MIN, Math.min(endMs, nowMs));
  return { timeLog: mergeLog([...(card.timeLog || []), { start: r, end }]), runningSince: null };
}

/** Läuft der Timer länger als maxMin Minuten? Dann Vorschlag: Ende nach geplanter Dauer (sonst 60 Min.). */
export function forgotten(card, nowMs, maxMin = FORGOT_MIN) {
  const r = card?.runningSince;
  if (!Number.isFinite(r) || r <= 0 || nowMs - r < maxMin * MIN) return null;
  const dur = card.durMin > 0 ? card.durMin : 60;
  return { min: Math.floor((nowMs - r) / MIN), suggestEnd: Math.min(nowMs, r + dur * MIN) };
}

/**
 * Einträge aller Karten im Zeitraum [fromMs, toMs) für die Logbuch-Spur, Pausen schon verschmolzen.
 * Ein laufender Timer erscheint als Eintrag bis nowMs (running). Ergebnis [{id, i, start, end, running}] nach Beginn.
 * i ist die Stelle im verschmolzenen Log der Karte (für moveEntry, setEntryEnd, reassign).
 */
export function dayEntries(cards, { fromMs, toMs, nowMs }) {
  const out = [];
  for (const c of cards || []) {
    mergeLog(c.timeLog).forEach((e, i) => { if (e.end > fromMs && e.start < toMs) out.push({ id: c.id, i, start: e.start, end: e.end, running: false }); });
    const r = c.runningSince;
    if (Number.isFinite(r) && r > 0 && nowMs > r && nowMs > fromMs && r < toMs) out.push({ id: c.id, i: -1, start: r, end: nowMs, running: true });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Minuten auf step runden (Ziehen im Logbuch). */
export const snapMs = (ms, step = 5) => Math.round(ms / (step * MIN)) * step * MIN;
