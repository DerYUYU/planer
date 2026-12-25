// Arbeitszeiten: wechselnde Zeiten je Wochentag (Muster) und je Datum (Ausnahme), als Ebene im Kalender und als
// belegte Zeit beim automatischen Einplanen. Reine Funktionen, getestet in tests/arbeit.test.mjs.
// Ablage in den Einstellungen: arbeit = {woche: {"0".."6": [von, bis] | null}, tage: {"2026-12-28": [von, bis] | "frei" | null}}
// in Minuten ab Mitternacht, 0 = Montag; bis ≤ von heißt über Mitternacht. null oder fehlend: es gilt das Muster.
import * as z from "./zeit.js";

const paar = (v) => (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isInteger(x) && x >= 0 && x <= 1440) && v[0] < 1440 && v[0] !== v[1] ? [v[0], v[1]] : null);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

/** Muster eines Wochentags: [von, bis] oder null. */
export const musterAm = (arbeit, dayKey) => paar(obj(arbeit?.woche)[z.weekday(dayKey)]);
/** Arbeitszeit eines Tages: [von, bis] oder null (frei). Eine Ausnahme am Datum geht dem Muster vor. */
export function arbeitAm(arbeit, dayKey) {
  const t = obj(arbeit?.tage)[dayKey];
  return t === "frei" ? null : paar(t) || musterAm(arbeit, dayKey);
}
/** Ist überhaupt etwas eingetragen? Ohne Einträge ändert sich im Planer nichts. */
export const hatArbeit = (arbeit) => Object.values(obj(arbeit?.woche)).some(paar) || Object.values(obj(arbeit?.tage)).some(paar);

/** Arbeitszeiten der Tage als Zeiträume [{dayKey, startMs, endMs}], samt der Schicht, die vom Vortag hereinragt. */
export function arbeitszeiten(arbeit, dayKeys) {
  if (!hatArbeit(arbeit) || !dayKeys.length) return [];
  const out = [], ab = z.wallToMs(dayKeys[0], 0);
  // auch der Vortag jedes Tages zählt, wenn er selbst nicht gezeigt wird (ausgeblendetes Wochenende, Monatsanfang):
  // eine Nachtschicht von dort reicht in den gezeigten Tag hinein
  const tage = new Set(dayKeys), keys = dayKeys.flatMap((x) => (tage.has(z.addDays(x, -1)) ? [x] : [z.addDays(x, -1), x]));
  for (const key of keys) {
    const v = arbeitAm(arbeit, key);
    if (!v) continue;
    const startMs = z.wallToMs(key, v[0]), endMs = v[1] > v[0] ? z.wallToMs(key, v[1]) : z.wallToMs(z.addDays(key, 1), v[1]);
    // nur was in einen gezeigten Tag reicht; ein Zeitraum ohne Dauer (Zeitumstellung) fällt weg
    if (endMs > startMs && (tage.has(key) ? endMs > ab : endMs > z.wallToMs(z.addDays(key, 1), 0))) out.push({ dayKey: key, startMs, endMs });
  }
  return out;
}

/**
 * Zeiten einer Woche eintragen, das Alte bleibt unverändert. zeilen: 7 × [von, bis] oder null (frei), ab montag.
 * muster = true: gelten ab jetzt jede Woche (Ausnahmen anderer Wochen bleiben), sonst nur an diesen sieben Tagen.
 */
export function setzeWoche(arbeit, montag, zeilen, muster = false) {
  const woche = { ...obj(arbeit?.woche) }, tage = { ...obj(arbeit?.tage) };
  zeilen.forEach((v, i) => {
    const key = z.addDays(montag, i);
    if (muster) woche[i] = paar(v);
    const m = paar(woche[i]), gleich = String(m) === String(paar(v));
    if (gleich) { if (key in tage) tage[key] = null; } else tage[key] = paar(v) || "frei";
  });
  return { woche, tage };
}
export const wocheVon = (arbeit, montag) => Array.from({ length: 7 }, (_, i) => arbeitAm(arbeit, z.addDays(montag, i)));

/** Stunden einer Woche in Minuten. */
export const wochenMin = (zeilen) => zeilen.reduce((s, v) => s + (v ? (v[1] > v[0] ? v[1] - v[0] : 1440 - v[0] + v[1]) : 0), 0);
