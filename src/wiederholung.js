// Wiederholungen feiner (Entwurf Quest-Idee 21): Regeln für Kalender-Serien (RRULE)
// und für wiederkehrende Karten (Wochentage, „x-mal pro Woche, Tag egal“). Reine Funktionen.
import * as z from "./zeit.js";

/** Kürzel der Wochentage in RRULE, Index wie z.weekday (Mo = 0). */
export const WD = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
export const WD_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export const FREQS = [["DAILY", "Tag", "Tage"], ["WEEKLY", "Woche", "Wochen"], ["MONTHLY", "Monat", "Monate"], ["YEARLY", "Jahr", "Jahre"]];

const ymd = (key) => key.replaceAll("-", "");
const keyOfYmd = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
const cleanDays = (days) => [...new Set((days || []).filter((d) => Number.isInteger(d) && d >= 0 && d < 7))].sort((a, b) => a - b);

/**
 * Regel als Text für Google: { freq, interval, days, until, count }.
 * until ist ein Tagesschlüssel (einschließlich); bei Terminen mit Uhrzeit als UTC-Ende des Tages.
 */
export function buildRule(r, allDay = false) {
  const freq = FREQS.some(([f]) => f === r?.freq) ? r.freq : "WEEKLY";
  const parts = [`FREQ=${freq}`];
  const n = Math.floor(+r?.interval || 1);
  if (n > 1) parts.push(`INTERVAL=${Math.min(n, 99)}`);
  const days = cleanDays(r?.days);
  if (freq === "WEEKLY" && days.length) parts.push(`BYDAY=${days.map((d) => WD[d]).join(",")}`);
  if (r?.until && /^\d{4}-\d{2}-\d{2}$/.test(r.until)) parts.push(`UNTIL=${ymd(r.until)}${allDay ? "" : "T235959Z"}`);
  else if (+r?.count > 0) parts.push(`COUNT=${Math.min(Math.floor(+r.count), 999)}`);
  return "RRULE:" + parts.join(";");
}

/** Text einer Regel zurück in { freq, interval, days, until, count }; null, wenn es keine RRULE ist. */
export function parseRule(text) {
  const m = /^RRULE:(.*)$/i.exec(String(text ?? "").trim());
  if (!m) return null;
  const o = Object.fromEntries(m[1].split(";").map((x) => x.split("=")).filter((x) => x.length === 2).map(([a, b]) => [a.toUpperCase(), b.toUpperCase()]));
  if (!o.FREQ) return null;
  return {
    freq: o.FREQ, interval: +o.INTERVAL || 1,
    days: o.BYDAY ? cleanDays(o.BYDAY.split(",").map((d) => WD.indexOf(d.replace(/^[+-]?\d+/, "")))) : [],
    until: o.UNTIL ? keyOfYmd(o.UNTIL) : null, count: +o.COUNT || null,
  };
}

/** Kurzer deutscher Text unter dem Feld, z. B. „Alle 2 Wochen am Mo, Mi, bis 31.12.2026“. */
export function ruleText(r) {
  if (!r) return "";
  const f = FREQS.find(([x]) => x === r.freq) || FREQS[1];
  const n = r.interval > 1 ? r.interval : 1;
  const unit = n > 1 ? `Alle ${n} ${f[2]}` : f[0] === "DAILY" ? "Täglich" : f[0] === "WEEKLY" ? "Jede Woche" : f[0] === "MONTHLY" ? "Jeden Monat" : "Jedes Jahr";
  const days = cleanDays(r.days);
  const dayText = r.freq === "WEEKLY" && days.length ? (days.join() === "0,1,2,3,4" ? " an Arbeitstagen" : ` am ${days.map((d) => WD_SHORT[d]).join(", ")}`) : "";
  const end = r.until ? `, bis ${r.until.split("-").reverse().join(".")}` : r.count ? `, ${r.count}-mal` : "";
  return unit + dayText + end;
}

/**
 * „Diese und künftige“: alte Serie endet am Tag vor key, die neue beginnt bei key.
 * Gibt { old, next } als Regeltexte zurück. Mit COUNT läuft die neue Serie ohne Ende weiter
 * (die schon vergangenen Male kennt nur Google), mit UNTIL behält sie das Ende.
 */
export function splitRule(text, key, allDay = false) {
  const r = parseRule(text);
  if (!r) return null;
  const old = buildRule({ ...r, until: z.addDays(key, -1), count: null }, allDay);
  const next = buildRule({ ...r, count: null, until: r.until && r.until >= key ? r.until : null }, allDay);
  return { old, next };
}

// ---------- Wiederkehrende Karten ----------
/** Nächster Tag nach key, der auf einen der Wochentage fällt (Mo = 0). null ohne Tage. */
export function nextOnDays(key, days) {
  const d = cleanDays(days);
  if (!d.length) return null;
  for (let i = 1; i <= 7; i++) { const k = z.addDays(key, i); if (d.includes(z.weekday(k))) return k; }
  return null;
}

/** Sonntag der Woche von key: Fälligkeit bei „x-mal pro Woche, Tag egal“. */
export const weekEnd = (key) => z.addDays(z.weekStart(key), 6);

/**
 * Folge bei „x-mal pro Woche“: aus der erledigten Runde (1..n) und dem Fällig-Sonntag
 * die nächste Runde und Fälligkeit. Ist die Woche vorbei, beginnt Runde 1 in der Woche von heute.
 */
export function perWeekNext(round, perWeek, due, today) {
  const n = Math.max(1, Math.min(14, Math.floor(+perWeek || 1)));
  const r = Math.max(1, Math.floor(+round || 1));
  const thisWeek = weekEnd(today);
  if (!due || due < z.weekStart(today)) return { round: 1, due: thisWeek };
  if (r < n) return { round: r + 1, due };
  return { round: 1, due: z.addDays(weekEnd(due), 7) };
}

/** Anzeige an der Karte: „Runde 2 von 3 diese Woche“. */
export const perWeekText = (round, perWeek) => `Diese Woche: ${Math.max(1, round || 1)} von ${Math.max(1, perWeek || 1)}`;
