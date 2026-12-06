// Logbuch-Ebene im Kalender: erfasste Zeit (timeLog der Karten) als Blöcke je Tag,
// dazu Tagessumme und wie weit ein geplanter Zeitblock tatsächlich bearbeitet wurde.
// Reine Funktionen ohne DOM und ohne Zeitzone: Tagesgrenzen kommen als ms herein.

const ok = (v) => Number.isFinite(v) && v > 0;

/**
 * Erfasste Läufe aller Karten, auf einen Tag zugeschnitten.
 * cards: [{id, title, plan, timeLog:[{start,end}], runningSince}]; ein laufender Timer zählt bis `now`.
 * Ergebnis: [{id, title, plan, startMs, endMs, running}] nach Beginn sortiert, nur mit Dauer > 0.
 */
export function dayEntries(cards, { dayStartMs, dayEndMs, now = null }) {
  const out = [];
  for (const c of cards || []) {
    if (!c || typeof c !== "object") continue;
    const runs = (Array.isArray(c.timeLog) ? c.timeLog : [])
      .filter((e) => e && ok(e.start) && ok(e.end) && e.end > e.start)
      .map((e) => ({ start: e.start, end: e.end, running: false }));
    if (ok(c.runningSince) && now != null && now > c.runningSince) runs.push({ start: c.runningSince, end: now, running: true });
    for (const r of runs) {
      const a = Math.max(r.start, dayStartMs), b = Math.min(r.end, dayEndMs);
      if (b > a) out.push({ id: c.id, title: String(c.title || "(Ohne Titel)"), plan: c.plan ?? null, startMs: a, endMs: b, running: r.running });
    }
  }
  return out.sort((x, y) => x.startMs - y.startMs || x.endMs - y.endMs);
}

/** Summe der Einträge in ganzen Minuten (überlappende Läufe verschiedener Karten zählen einzeln). */
export const sumMin = (entries) => Math.round((entries || []).reduce((m, e) => m + (e.endMs - e.startMs), 0) / 6e4);

/** Tagessumme kurz: „45 Min.“, „2 Std.“, „1:30 Std.“; 0 ergibt "". */
export function sumText(min) {
  if (!(min > 0)) return "";
  if (min < 60) return `${min} Min.`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}:${String(m).padStart(2, "0")} Std.` : `${h} Std.`;
}

/**
 * Anteil (0 bis 1) eines geplanten Blocks, in dem für dieselbe Karte Zeit erfasst wurde.
 * block: {startMs, endMs}; entries: Einträge dieser Karte (überlappende werden zusammengelegt).
 */
export function coverage(block, entries) {
  const len = block.endMs - block.startMs;
  if (!(len > 0)) return 0;
  const parts = (entries || [])
    .map((e) => [Math.max(e.startMs, block.startMs), Math.min(e.endMs, block.endMs)])
    .filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let sum = 0, end = -Infinity;
  for (const [a, b] of parts) {
    if (b <= end) continue;
    sum += b - Math.max(a, end);
    end = b;
  }
  return Math.min(1, sum / len);
}

/**
 * Bewertung eines geplanten Blocks für die Anzeige: "offen" (liegt noch nicht ganz in der Vergangenheit
 * und hat keine Zeit), "ja" (mindestens die Hälfte erfasst), "teil" (etwas erfasst), "nein" (vorbei, nichts erfasst).
 */
export function blockState(block, entries, now) {
  const c = coverage(block, entries);
  if (c >= 0.5) return "ja";
  if (c > 0) return "teil";
  return block.endMs <= now ? "nein" : "offen";
}
