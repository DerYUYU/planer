// Zeit- und Layout-Logik des Planers. Reine Funktionen, ohne DOM, damit sie
// in Node getestet werden können (tests/zeit.test.mjs).
// Alle Tage sind Schlüssel "JJJJ-MM-TT" in Europe/Berlin, Zeiten sind Minuten
// ab Mitternacht (Wanduhr Berlin) oder UTC-Millisekunden.

export const TZ = "Europe/Berlin";
const DAY = 864e5;

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

const pad = (n) => String(n).padStart(2, "0");

/** Wanduhr in Berlin zu einem Zeitpunkt. */
export function partsAt(ms) {
  const p = {};
  for (const x of fmt.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

export const keyOf = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
export const dayKey = (ms) => { const p = partsAt(ms); return keyOf(p.y, p.m, p.d); };
export const wallMinutes = (ms) => { const p = partsAt(ms); return p.h * 60 + p.mi; };

const keyParts = (key) => key.split("-").map(Number);
const keyUtc = (key) => { const [y, m, d] = keyParts(key); return Date.UTC(y, m - 1, d); };
const utcKey = (ms) => { const t = new Date(ms); return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };

export const addDays = (key, n) => utcKey(keyUtc(key) + n * DAY);
export const diffDays = (a, b) => Math.round((keyUtc(b) - keyUtc(a)) / DAY);
/** 0 = Montag … 6 = Sonntag */
export const weekday = (key) => (new Date(keyUtc(key)).getUTCDay() + 6) % 7;
export const weekStart = (key) => addDays(key, -weekday(key));
export const monthStart = (key) => key.slice(0, 8) + "01";
export const addMonths = (key, n) => {
  const [y, m] = keyParts(key);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, 1);
};

/** Versatz Berlin gegen UTC in Minuten zum Zeitpunkt ms (+60 oder +120). */
export function offsetMin(ms) {
  const p = partsAt(ms);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000) / 6e4);
}

/** Zeitpunkt zur Berliner Wanduhr (Tag, Minuten; Minuten dürfen über 1440 gehen). */
export function wallToMs(key, minutes = 0) {
  const naive = keyUtc(key) + minutes * 6e4;
  let ms = naive - offsetMin(naive) * 6e4;
  ms = naive - offsetMin(ms) * 6e4;
  return ms;
}

/** "JJJJ-MM-TTTHH:MM:00" ohne Versatz, Berliner Wanduhr. */
export function isoLocal(ms) {
  const p = partsAt(ms);
  return `${keyOf(p.y, p.m, p.d)}T${pad(p.h)}:${pad(p.mi)}:00`;
}
export const isoDay = (key) => `${key}T00:00:00`;

// ---------- Tagesgrenze für Nachtarbeit ----------
// „Tag beginnt um“ (Minuten ab Mitternacht, 0 bis 6 Uhr): was davor liegt, zählt zum Vortag.
const dayStartOk = (min) => Math.max(0, Math.min(360, Math.round(+min || 0)));
/** Tag, zu dem der Zeitpunkt ms gehört, wenn der Tag erst um dayStartMin beginnt. */
export function planDayKey(ms, dayStartMin = 0) {
  const ds = dayStartOk(dayStartMin), key = dayKey(ms);
  return ds && wallMinutes(ms) < ds ? addDays(key, -1) : key;
}
/** Beginn und Ende des Tages key bei Tagesbeginn dayStartMin: {startMs, endMs} (Ende = Beginn des Folgetags). */
export const planDayBounds = (key, dayStartMin = 0) => {
  const ds = dayStartOk(dayStartMin);
  return { startMs: wallToMs(key, ds), endMs: wallToMs(addDays(key, 1), ds) };
};

export const snap = (min, step = 15) => Math.round(min / step) * step;
export const snapDown = (min, step = 15) => Math.floor(min / step) * step;

/** ISO-Kalenderwoche. */
export function isoWeek(key) {
  const thu = addDays(key, 3 - weekday(key));
  const jan4 = thu.slice(0, 4) + "-01-04";
  return 1 + diffDays(weekStart(jan4), weekStart(key)) / 7;
}

/** Sichtbarer Bereich je Ansicht: erster Tag und Anzahl Tage. */
export function viewRange(view, anchor) {
  if (view === "tag") return { from: anchor, days: 1 };
  const n = /^t([1-9])$/.exec(view || "");
  if (n) return { from: anchor, days: +n[1] };
  if (view === "agenda") return { from: anchor, days: 14 };
  if (view === "monat") return { from: weekStart(monthStart(anchor)), days: 42 };
  return { from: weekStart(anchor), days: 7 };
}

/** Termin aus Google Kalender in die interne Form bringen. */
export function normEvent(ev, calId) {
  const allDayRaw = !!ev?.start?.date && !ev?.start?.dateTime;
  let startMs, endMs, startKey, endKey;
  if (allDayRaw) {
    startKey = ev.start.date;
    endKey = ev.end?.date || addDays(startKey, 1);
    if (diffDays(startKey, endKey) < 1) endKey = addDays(startKey, 1);
    startMs = wallToMs(startKey, 0);
    endMs = wallToMs(endKey, 0);
  } else {
    startMs = Date.parse(ev?.start?.dateTime);
    endMs = Date.parse(ev?.end?.dateTime ?? ev?.start?.dateTime);
    if (!(endMs >= startMs)) endMs = startMs;
    startKey = dayKey(startMs);
    endKey = addDays(dayKey(Math.max(startMs, endMs - 1)), 1);
  }
  const long = !allDayRaw && endMs - startMs >= DAY;
  return {
    key: `${calId}|${ev.id}`, id: ev.id, calId,
    title: String(ev.summary ?? ""),
    allDay: allDayRaw, top: allDayRaw || long,
    startMs, endMs, startKey, endKey, raw: ev,
  };
}

/** Teil eines zeitgebundenen Termins an einem Tag: Minuten von, bis. */
export function daySegment(e, key) {
  const a = wallToMs(key, 0), b = wallToMs(addDays(key, 1), 0);
  if (e.endMs <= a || e.startMs >= b) {
    if (!(e.startMs === e.endMs && e.startMs >= a && e.startMs < b)) return null;
  }
  const from = e.startMs <= a ? 0 : wallMinutes(e.startMs);
  const to = e.endMs >= b ? 1440 : wallMinutes(e.endMs);
  return { from, to: Math.max(to, from) };
}

/**
 * Spalten für überlappende Termine eines Tages, wie in Google Kalender.
 * items: [{id, from, to}] in Minuten. Es zählt die echte Länge: Termine direkt hintereinander
 * stehen untereinander in einer Spalte, egal wie kurz; nebeneinander nur bei echter Überschneidung.
 * Ergebnis: Map id -> {col, cols, span}.
 */
export function layoutColumns(items) {
  const list = items.map((x) => ({ ...x, end: x.to }))
    .sort((p, q) => p.from - q.from || q.end - p.end);
  const out = new Map();
  let cluster = [], cols = [], clusterEnd = -1;
  const flush = () => {
    for (const it of cluster) {
      let span = 1;
      for (let c = it.col + 1; c < cols.length; c++) {
        if (cluster.some((o) => o.col === c && o.from < it.end && it.from < o.end)) break;
        span++;
      }
      out.set(it.id, { col: it.col, cols: cols.length, span });
    }
    cluster = []; cols = []; clusterEnd = -1;
  };
  for (const it of list) {
    if (cluster.length && it.from >= clusterEnd) flush();
    let c = cols.findIndex((end) => end <= it.from);
    if (c < 0) { c = cols.length; cols.push(it.end); } else cols[c] = it.end;
    it.col = c;
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.end);
  }
  flush();
  return out;
}

/** Bahnen für mehrtägige Balken. items: [{id, from, to, order?}] Tagesindex inklusive. */
export function packLanes(items) {
  const list = [...items].sort((p, q) => p.from - q.from || (q.to - q.from) - (p.to - p.from) || (p.order ?? 0) - (q.order ?? 0));
  const lanes = [];
  const out = new Map();
  for (const it of list) {
    let l = lanes.findIndex((last) => last < it.from);
    if (l < 0) { l = lanes.length; lanes.push(it.to); } else lanes[l] = it.to;
    out.set(it.id, l);
  }
  return out;
}

/** Termin verschieben: um Tage und Minuten, Dauer bleibt gleich. */
export function moveTimed(e, dDays, dMin) {
  const p = partsAt(e.startMs);
  const start = wallToMs(addDays(keyOf(p.y, p.m, p.d), dDays), p.h * 60 + p.mi + dMin);
  return { startMs: start, endMs: start + (e.endMs - e.startMs) };
}

/** Ganztägigen Termin um Tage verschieben. */
export const moveAllDay = (e, dDays) => ({ startKey: addDays(e.startKey, dDays), endKey: addDays(e.endKey, dDays) });

/** Ende ziehen: neues Ende als Tag und Minuten, mindestens step nach Beginn. */
export function resizeTimed(e, key, minutes, step = 15) {
  const end = wallToMs(key, minutes);
  return { startMs: e.startMs, endMs: Math.max(end, e.startMs + step * 6e4) };
}

/** Bereich aus Ziehen in freier Zeit: zwei Minutenwerte, gerastert, mindestens step. */
export function dragRange(a, b, step = 15) {
  let from = snapDown(Math.min(a, b), step);
  let to = Math.ceil(Math.max(a, b) / step) * step;
  if (to - from < step) to = from + step;
  from = Math.max(0, from); to = Math.min(1440, to);
  return { from, to };
}

/** Eingaben für create_event und update_event (Zeiten ohne Versatz, Zone Berlin). */
export function timedInput(startMs, endMs) {
  return { startTime: isoLocal(startMs), endTime: isoLocal(endMs), timeZone: TZ };
}
export function allDayInput(startKey, endKey) {
  return { startTime: isoDay(startKey), endTime: isoDay(endKey), timeZone: TZ, allDay: true };
}

export const hhmm = (ms) => { const p = partsAt(ms); return `${pad(p.h)}:${pad(p.mi)}`; };
export const minToHhmm = (min) => { const m = Math.max(0, min); return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`; };

// ---------- Zoom der Kalenderansicht (Stundenhöhe in px) ----------
export const ZOOM_STUFEN = [40, 60, 80, 100, 130, 160];
export const ZOOM_STANDARD = 100;
/** Gemerkte Stufe aus den Vorlieben; ungültige Werte ergeben den Standard. */
export const zoomAusPref = (pref) => (ZOOM_STUFEN.includes(pref?.zoom) ? pref.zoom : ZOOM_STANDARD);
/** Nächste Stufe: dir > 0 größer, dir < 0 kleiner; an den Grenzen bleibt es stehen. Unbekannte Werte starten beim Standard. */
export function zoomStufe(aktuell, dir) {
  let i = ZOOM_STUFEN.indexOf(aktuell);
  if (i < 0) i = ZOOM_STUFEN.indexOf(ZOOM_STANDARD);
  return ZOOM_STUFEN[Math.min(ZOOM_STUFEN.length - 1, Math.max(0, i + (dir > 0 ? 1 : dir < 0 ? -1 : 0)))];
}
