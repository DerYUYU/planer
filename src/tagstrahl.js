// Mein Tag als Zeitstrahl: reine Rechenlogik ohne DOM (Raster, Blocklage, freie Lücken, „Jetzt dran“, „Als Nächstes“).
// Alle Zeiten in Millisekunden; die Ansicht rechnet Uhrzeiten und Planungszeit vorher in Zeitpunkte um.

const MIN = 6e4;

/**
 * Sichtbarer Bereich des Rasters: vom ersten bis zum letzten Eintrag, mindestens die Planungszeit,
 * auf volle halbe Stunden (ab Tagesbeginn) gerundet und auf den Tag begrenzt.
 * items: [{startMs, endMs}] (ganztägige vorher weglassen). Ergebnis {fromMs, toMs}.
 */
export function dayWindow(items, { dayStartMs, dayEndMs, workStartMs, workEndMs, stepMin = 30 }) {
  let from = Math.min(workStartMs, workEndMs), to = Math.max(workStartMs, workEndMs);
  for (const x of items || []) {
    if (!(x.endMs > dayStartMs && x.startMs < dayEndMs)) continue;
    from = Math.min(from, x.startMs); to = Math.max(to, x.endMs);
  }
  const step = stepMin * MIN;
  from = dayStartMs + Math.floor((from - dayStartMs) / step) * step;
  to = dayStartMs + Math.ceil((to - dayStartMs) / step) * step;
  return { fromMs: Math.max(dayStartMs, from), toMs: Math.min(dayEndMs, to) };
}

/** Volle Stunden im Bereich (als Zeitpunkte ab Tagesbeginn), für die Linien und Beschriftungen des Rasters. */
export function hourMarks(fromMs, toMs, dayStartMs) {
  const out = [], hr = 60 * MIN;
  for (let t = dayStartMs + Math.ceil((fromMs - dayStartMs) / hr) * hr; t <= toMs; t += hr) out.push(t);
  return out;
}

/**
 * Lage der Blöcke im Raster: top und height in Pixeln, überlappende Einträge nebeneinander (lane von lanes).
 * Einträge außerhalb des Bereichs fallen weg; jeder Block ist mindestens minPx hoch.
 * Ergebnis: dieselben Einträge (sortiert nach Beginn) mit {top, height, lane, lanes, min} ergänzt.
 */
export function layoutDay(items, { fromMs, toMs, pxPerMin, minPx = 16 }) {
  const xs = (items || []).filter((x) => x.endMs > fromMs && x.startMs < toMs)
    .map((x, i) => ({ x, i, s: Math.max(x.startMs, fromMs), e: Math.min(x.endMs, toMs) }))
    .sort((a, b) => a.s - b.s || b.e - a.e || a.i - b.i);
  const out = [];
  let group = [], ends = [], groupEnd = -Infinity;
  const flush = () => { for (const g of group) g.lanes = ends.length; group = []; ends = []; };
  for (const it of xs) {
    if (it.s >= groupEnd) { flush(); groupEnd = -Infinity; }
    let lane = ends.findIndex((e) => e <= it.s);
    if (lane < 0) lane = ends.length;
    ends[lane] = it.e;
    groupEnd = Math.max(groupEnd, it.e);
    const top = Math.round((it.s - fromMs) / MIN * pxPerMin);
    const r = { ...it.x, top, height: Math.max(minPx, Math.round((it.e - fromMs) / MIN * pxPerMin) - top), lane, lanes: 1, min: Math.round((it.e - it.s) / MIN) };
    group.push(r); out.push(r);
  }
  flush();
  return out;
}

/**
 * Freie Lücken ab minMin Minuten zwischen fromMs und toMs, die von keinem Eintrag belegt sind.
 * items: [{startMs, endMs}]. Ergebnis [{startMs, endMs, min}].
 */
export function freeGaps(items, { fromMs, toMs, minMin = 30 }) {
  const busy = (items || []).filter((x) => x.endMs > fromMs && x.startMs < toMs).map((x) => [Math.max(x.startMs, fromMs), Math.min(x.endMs, toMs)]).sort((a, b) => a[0] - b[0]);
  const out = [];
  let t = fromMs;
  const push = (a, b) => { const m = Math.floor((b - a) / MIN); if (m >= minMin) out.push({ startMs: a, endMs: b, min: m }); };
  for (const [s, e] of busy) { if (s > t) push(t, s); t = Math.max(t, e); }
  if (toMs > t) push(t, toMs);
  return out;
}

/** Beschriftung einer Lücke: „frei · 1 Std“, „frei · 1 Std 30 Min“, „frei · 45 Min“. */
export function gapLabel(min) {
  const m = Math.max(0, Math.round(min));
  const hh = Math.floor(m / 60), mm = m % 60;
  return "frei · " + (hh ? `${hh} Std${mm ? ` ${mm} Min` : ""}` : `${mm} Min`);
}

/**
 * Reihenfolge für „Jetzt dran“: zuerst die Karte mit laufendem Timer (run = true; kind „jetzt“ mit Blockende,
 * wenn ihr Block gerade läuft, sonst „laeuft“), dann die Karte, deren Block gerade läuft (kind „jetzt“,
 * untilMs = Blockende), dann die Fokus-Reihenfolge („next“). Ohne heutigen Tag
 * nur die Blöcke des Tages nach Beginn und danach die Reihenfolge, alles als „first“ (Als Erstes).
 * Liegt der Block einer Karte erst später, kommt sie nicht vor einer Karte mit früherem Block („Als Nächstes“ nennt immer
 * den frühesten); Karten ohne Block behalten ihren Platz.
 * blocks: [{id, startMs, endMs, done}] (Kartenblöcke des Tages); isOpen(id) filtert erledigte Karten. Jede Karte einmal.
 */
export function heroQueue({ blocks = [], runningId = null, queueIds = [], nowMs, isToday = true, isOpen = () => true }) {
  const out = [], seen = new Set();
  const add = (id, kind, untilMs = null, run = false) => { if (id && !seen.has(id) && isOpen(id)) { seen.add(id); out.push(run ? { id, kind, untilMs, run } : { id, kind, untilMs }); } };
  const bl = blocks.filter((b) => !b.done).sort((a, b) => a.startMs - b.startMs);
  if (isToday) {
    const live = bl.filter((b) => b.startMs <= nowMs && nowMs < b.endMs);
    const mine = runningId ? live.find((b) => b.id === runningId) : null;
    add(runningId, mine ? "jetzt" : "laeuft", mine ? mine.endMs : null, true);
    for (const b of live) add(b.id, "jetzt", b.endMs);
  } else for (const b of bl) add(b.id, "first");
  const spaeter = new Map(); // Karte → Beginn ihres nächsten Blocks, solange keiner läuft
  for (const b of bl) if (b.startMs > nowMs && !spaeter.has(b.id) && !seen.has(b.id) && isOpen(b.id)) spaeter.set(b.id, b.startMs); // nur Karten, die noch einen Platz bekommen
  const nachZeit = queueIds.filter((id) => spaeter.has(id)).sort((a, b) => spaeter.get(a) - spaeter.get(b));
  for (const id of queueIds.map((x) => (spaeter.has(x) ? nachZeit.shift() : x))) add(id, isToday ? "next" : "first");
  return out;
}

/**
 * Angezeigter Eintrag nach „Später“: der erste, der nicht übersprungen ist. Sind alle übersprungen,
 * beginnt die Runde von vorn (reset = true, die Ansicht leert dann ihre Liste). Leere Liste: item null.
 * Die Karte mit laufendem Timer (run) bleibt immer oben, „Später“ überspringt sie nicht.
 */
export function pickHero(list, skipIds = []) {
  if (list[0]?.run) return { item: list[0], reset: false };
  const skip = new Set(skipIds);
  const item = list.find((x) => !skip.has(x.id));
  if (item) return { item, reset: false };
  return { item: list[0] || null, reset: list.length > 0 && skip.size > 0 };
}

/**
 * „Als Nächstes“: die nächsten n offenen Einträge, zuerst Kartenblöcke nach Uhrzeit, dann Termine nach Uhrzeit.
 * Vorbei ist, was vor nowMs endet. Je Karte nur ihr nächster Block; die Karte in „Jetzt dran“ (excludeId) fehlt.
 * blocks: [{id, startMs, endMs, done}], events: [{startMs, endMs, …}] ohne ganztägige.
 */
export function nextUp({ blocks = [], events = [], nowMs, excludeId = null, n = 3 }) {
  const seen = new Set(), bl = [];
  for (const b of [...blocks].sort((a, b) => a.startMs - b.startMs)) {
    if (b.done || b.endMs <= nowMs || b.id === excludeId || seen.has(b.id)) continue;
    seen.add(b.id); bl.push({ ...b, kind: "block" });
  }
  const ev = events.filter((e) => e.endMs > nowMs).sort((a, b) => a.startMs - b.startMs).map((e) => ({ ...e, kind: "event" }));
  return [...bl, ...ev].slice(0, n);
}

/**
 * Kleine Uhr in der Navigation: laufende Karte als {id, title, ms, text, label} oder null.
 * cards: alle Karten; nimmt die erste mit gültigem runningSince (wie runningCard), erledigte nicht.
 */
export function navClock(cards, nowMs, clockText) {
  const c = [...(cards || [])].find((x) => x && !x.done && Number.isFinite(x.runningSince) && x.runningSince > 0);
  if (!c) return null;
  const ms = Math.max(0, nowMs - c.runningSince), title = String(c.title || "") || "(Ohne Titel)", text = clockText(ms);
  return { id: c.id, title, ms, text, label: `Timer läuft: ${title} · ${text}` };
}

/**
 * Fokus: geplantes Ende der Arbeit an der Karte. Läuft gerade ihr Zeitblock, dessen Ende;
 * sonst jetzt plus die restliche geplante Dauer (durMin minus erfasste Zeit, nie unter jetzt).
 * Ohne Block und ohne Dauer: null (dann gibt es keinen Hinweis auf eine Überschneidung).
 */
export function focusPlanEnd({ nowMs, durMin = null, loggedMs = 0, block = null }) {
  if (block && block.startMs <= nowMs && block.endMs > nowMs) return block.endMs;
  if (!(durMin > 0)) return null;
  return nowMs + Math.max(0, durMin * MIN - Math.max(0, loggedMs || 0));
}

/**
 * Fokus: nächster Termin bis Tagesende. Weggelassen werden ganztägige, als „frei“ markierte,
 * abgelehnte, schon begonnene Termine und eigene Zeitblöcke (isBlock).
 * Ergebnis null oder {title, startMs, inMin, overMin}: inMin = ganze Minuten bis zum Beginn (aufgerundet),
 * overMin = so viele Minuten läuft das geplante Ende (planEndMs) in den Termin, sonst 0.
 */
export function focusNextEvent({ events = [], nowMs, dayEndMs, planEndMs = null, isBlock = () => false }) {
  const ok = (e) => !e.allDay && e.startMs >= nowMs && e.startMs < dayEndMs && !isBlock(e)
    && e.raw?.transparency !== "transparent"
    && !(e.raw?.attendees || []).some((a) => a?.self && a.responseStatus === "declined");
  const e = events.filter(ok).sort((a, b) => a.startMs - b.startMs)[0];
  if (!e) return null;
  const over = planEndMs != null && planEndMs > e.startMs ? Math.ceil((planEndMs - e.startMs) / MIN) : 0;
  return { title: e.title || "(Ohne Titel)", startMs: e.startMs, inMin: Math.ceil((e.startMs - nowMs) / MIN), overMin: over };
}
