// Logik der Befehlszeile und der Rechtsklick-Menüs. Reine Funktionen ohne DOM,
// damit sie in Node getestet werden können (src/befehle/test/logik.test.mjs).
// Zeiten sind Wanduhr Europe/Berlin, Tage sind Schlüssel "JJJJ-MM-TT" (wie in
// src/zeit.js; hier eigenständig, damit das Modul ohne den Rest des Planers läuft).

export const TZ = "Europe/Berlin";
/** Feste Reihenfolge der Gruppen in der Befehlszeile; andere Gruppen folgen dahinter. */
export const GRUPPEN = ["Navigation", "Kalender", "Planer", "Mail", "Einstellungen"];

// ---------- Text falten und unscharf vergleichen ----------

/**
 * Klein, ohne Umlautpunkte und Akzente, ß als ss. `map[i]` ist die Stelle im
 * Original, aus der das i-te gefaltete Zeichen stammt (für das Hervorheben).
 */
export function falte(text) {
  const s = String(text ?? "");
  let n = "";
  const map = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i].toLowerCase().replace("ß", "ss").normalize("NFD").replace(/[̀-ͯ]/g, "");
    for (const ch of c) { n += ch; map.push(i); }
  }
  return { n, map };
}

function feld(text) {
  const f = falte(text);
  f.w = [...f.n.matchAll(/[a-z0-9]+/g)].map((m) => ({ von: m.index, w: m[0] }));
  return f;
}

/** Suchwörter einer Eingabe (gefaltet). */
export const suchwoerter = (text) => falte(text).n.split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Abstand nach Damerau und Levenshtein: Einfügen, Löschen, Ersetzen und
 * Vertauschen zweier Nachbarn zählen je 1. Bricht ab, sobald `max` überschritten ist.
 */
export function abstand(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let vor2 = null;
  let vor = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const akt = [i];
    let min = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(vor[j] + 1, akt[j - 1] + 1, vor[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (vor2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, vor2[j - 2] + 1);
      akt[j] = v;
      if (v < min) min = v;
    }
    if (min > max) return max + 1;
    vor2 = vor;
    vor = akt;
  }
  return vor[b.length];
}

const reihe = (von, len) => Array.from({ length: len }, (_, i) => von + i);
const sortiert = (s) => [...s].sort().join("");

/**
 * Wie gut passt ein Suchwort zu einem Feld? Stufen: Textanfang 100, Wortanfang
 * um 85, mitten im Text 70, Tippfehler 55 oder 45, Buchstaben in Reihenfolge
 * 20 bis 50. Ergebnis { p, idx } (idx: getroffene Stellen im gefalteten Text) oder null.
 */
function passt(q, f) {
  if (f.n.startsWith(q)) return { p: 100, idx: reihe(0, q.length) };
  for (let i = 0; i < f.w.length; i++) {
    if (f.w[i].w.startsWith(q)) return { p: 86 - Math.min(i, 6), idx: reihe(f.w[i].von, q.length) };
  }
  // Anfangsbuchstaben aufeinanderfolgender Wörter ("nt" für "Neuer Termin")
  if (q.length >= 2) {
    for (let i = 0; i + q.length <= f.w.length; i++) {
      if ([...q].every((ch, j) => f.w[i + j].w[0] === ch)) return { p: 78, idx: [...q].map((_, j) => f.w[i + j].von) };
    }
  }
  const at = f.n.indexOf(q);
  if (at >= 0) return { p: 70, idx: reihe(at, q.length) };

  let best = null;
  const L = q.length;
  // Tippfehler: gegen Wortanfänge ähnlicher Länge. 4 bis 7 Zeichen dürfen 1 Fehler
  // haben, ab 8 Zeichen 2. Bei 3 Zeichen zählt nur ein Buchstabendreher.
  const erlaubt = L >= 8 ? 2 : L >= 4 ? 1 : 0;
  if (L >= 3) {
    for (const x of f.w) {
      for (const len of new Set([L, L + 1, L - 1].map((l) => Math.min(l, x.w.length)))) {
        const teil = x.w.slice(0, len);
        const d = abstand(q, teil, Math.max(erlaubt, 1));
        const ok = erlaubt ? d <= erlaubt : d === 1 && len === L && sortiert(teil) === sortiert(q);
        if (ok && (!best || 65 - d * 10 > best.p)) best = { p: 65 - d * 10, idx: reihe(x.von, len) };
      }
    }
  }
  if (best) return best;

  // Buchstaben in Reihenfolge ("wans" in "Wochenansicht", "nt" in "Neuer Termin"),
  // Start an einem Wortanfang.
  if (L >= 2) {
    const anfang = new Set(f.w.map((x) => x.von));
    for (const x of f.w) {
      if (x.w[0] !== q[0]) continue;
      const idx = [];
      let pos = x.von;
      for (const ch of q) {
        const i = f.n.indexOf(ch, pos);
        if (i < 0) { idx.length = 0; break; }
        idx.push(i);
        pos = i + 1;
      }
      if (!idx.length) continue;
      let p = 30;
      for (let i = 1; i < idx.length; i++) {
        if (idx[i] === idx[i - 1] + 1) p += 3;
        if (anfang.has(idx[i])) p += 6;
      }
      p -= (idx.at(-1) - idx[0] + 1 - L) * 0.6;
      if (p < 12) continue;
      p = Math.max(20, Math.min(50, p));
      if (!best || p > best.p) best = { p, idx };
    }
  }
  return best;
}

/**
 * Bewertet einen Befehl gegen die Suchwörter. Jedes Wort muss passen, im Titel
 * (volles Gewicht), in den Stichworten (0,8) oder im Gruppennamen (0,5).
 * Ergebnis { punkte, stellen } (stellen: Zeichen im Titel zum Hervorheben) oder null.
 */
export function bewerte(befehl, woerter) {
  const titel = feld(befehl.titel);
  const extra = feld([].concat(befehl.stichworte ?? []).join(" "));
  const gruppe = feld(befehl.gruppe);
  let summe = 0;
  const stellen = new Set();
  for (const q of woerter) {
    const t = passt(q, titel);
    const e = extra.n ? passt(q, extra) : null;
    const g = gruppe.n ? passt(q, gruppe) : null;
    const best = Math.max(t?.p ?? 0, (e?.p ?? 0) * 0.8, (g?.p ?? 0) * 0.5);
    if (!best) return null;
    summe += best;
    if (t && t.p >= best) for (const i of t.idx) stellen.add(titel.map[i]);
  }
  let punkte = summe / woerter.length;
  if (woerter.length > 1) {
    const ganz = woerter.join(" ");
    if (titel.n.startsWith(ganz)) punkte += 12;
    else if (titel.n.includes(ganz)) punkte += 8;
  }
  return { punkte, stellen: [...stellen].sort((a, b) => a - b) };
}

/** Stellen im Titel, die zur Eingabe passen (für Treffer der Suche). */
export function markiere(titel, text) {
  const f = feld(titel);
  const stellen = new Set();
  for (const q of suchwoerter(text)) {
    const t = passt(q, f);
    if (t && t.p >= 45) for (const i of t.idx) stellen.add(f.map[i]);
  }
  return [...stellen].sort((a, b) => a - b);
}

/** Zerlegt einen Titel in Stücke { text, treffer } entlang der getroffenen Stellen. */
export function stuecke(titel, stellen) {
  const s = String(titel ?? "");
  const set = new Set(stellen);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    const treffer = set.has(i);
    if (out.length && out.at(-1).treffer === treffer) out.at(-1).text += s[i];
    else out.push({ text: s[i], treffer });
  }
  return out;
}

/**
 * Unscharfe Suche in einer beliebigen Liste (Termine, Karten, Mails), beste
 * zuerst. Für die `suche` der Befehlszeile gedacht:
 *   filtere(termine, text, (t) => t.title).map((t) => ({ titel: t.title, gruppe: "Termine", ausfuehren: ... }))
 * `stichworteVon` liefert weiteren Text, der mit durchsucht wird (Ort, Notiz, Absender).
 */
export function filtere(liste, text, titelVon = (x) => x.titel, { max = 8, stichworteVon = null, ab = 45 } = {}) {
  const woerter = suchwoerter(text);
  if (!woerter.length) return [];
  const gut = [];
  (liste || []).forEach((x, i) => {
    const r = bewerte({ titel: titelVon(x), stichworte: stichworteVon?.(x) }, woerter);
    if (r && r.punkte >= ab) gut.push({ x, i, p: r.punkte });
  });
  return gut.sort((a, b) => b.p - a.p || a.i - b.i).slice(0, max).map((e) => e.x);
}

/** Zuletzt genutzte Befehle: neuester vorn, ohne Doppelte, höchstens `max`. */
export const merkeZuletzt = (liste, id, max = 8) => [id, ...(liste || []).filter((x) => x !== id)].slice(0, max);

/**
 * Baut die Abschnitte der Befehlszeile.
 * Ohne Eingabe: „Zuletzt“ (höchstens `maxZuletzt`), dann die Gruppen in fester
 * Reihenfolge. Mit Eingabe: nur passende Befehle, beste zuerst; die Gruppe mit
 * dem besten Treffer steht oben, zuletzt genutzte gewinnen bei ähnlicher Güte.
 * Ergebnis [{ gruppe, eintraege: [{ befehl, stellen, punkte }] }].
 */
export function baueListe(befehle, text, { zuletzt = [], gruppen = GRUPPEN, maxZuletzt = 5 } = {}) {
  const woerter = suchwoerter(text);
  const rang = new Map(zuletzt.map((id, i) => [id, i]));
  const nameVon = (b) => b.gruppe || "Weitere";
  const teile = new Map();
  const lege = (g, e) => { if (!teile.has(g)) teile.set(g, []); teile.get(g).push(e); };

  if (!woerter.length) {
    const zl = befehle.filter((b) => rang.has(b.id)).sort((a, b) => rang.get(a.id) - rang.get(b.id)).slice(0, maxZuletzt);
    const drin = new Set(zl);
    const fest = gruppen.filter((g) => befehle.some((b) => nameVon(b) === g && !drin.has(b)));
    for (const g of fest) teile.set(g, []);
    for (const b of befehle) if (!drin.has(b)) lege(nameVon(b), { befehl: b, stellen: [], punkte: 0 });
    const out = [...teile].map(([gruppe, eintraege]) => ({ gruppe, eintraege }));
    if (zl.length) out.unshift({ gruppe: "Zuletzt", eintraege: zl.map((b) => ({ befehl: b, stellen: [], punkte: 0 })) });
    return out;
  }

  const gut = [];
  befehle.forEach((b, i) => {
    const r = bewerte(b, woerter);
    if (r) gut.push({ befehl: b, stellen: r.stellen, punkte: r.punkte + (rang.has(b.id) ? Math.max(1, 6 - rang.get(b.id)) : 0), i });
  });
  gut.sort((a, b) => b.punkte - a.punkte || a.i - b.i);
  for (const e of gut) lege(nameVon(e.befehl), { befehl: e.befehl, stellen: e.stellen, punkte: e.punkte });
  return [...teile].map(([gruppe, eintraege]) => ({ gruppe, eintraege }));
}

/** "Strg+K" -> [{ taste: "Strg" }, { taste: "K" }]; Wörter wie "dann" bleiben Text. */
export function kuerzelTeile(kuerzel) {
  const out = [];
  for (const teil of String(kuerzel ?? "").trim().split(/\s+/).filter(Boolean)) {
    if (/^(dann|oder|,)$/i.test(teil)) { out.push({ text: teil }); continue; }
    for (const t of teil === "+" ? ["+"] : teil.split("+").filter(Boolean)) out.push({ taste: t });
  }
  return out;
}

/** Öffnet dieses Tastenereignis die Befehlszeile? Strg+K oder Strg+/ (am Mac auch Cmd). */
export function istOeffner(ev) {
  if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return false;
  const k = String(ev.key || "").toLowerCase();
  return (k === "k" && !ev.shiftKey) || k === "/" || ev.code === "NumpadDivide";
}

// ---------- Menüs: Platz und Tastatur ----------

/**
 * Platz für ein Menü der Größe b × h am Punkt (x, y) in einem Fenster fb × fh.
 * Klappt nach links oder oben, wenn rechts oder unten kein Platz ist, und hält
 * `rand` Abstand zum Fensterrand. `obenAb`: Unterkante beim Klappen nach oben
 * (für Menüs, die an einem Knopf hängen).
 */
export function platziere(x, y, b, h, fb, fh, { rand = 8, obenAb = y } = {}) {
  let left = x + b + rand > fb ? x - b : x;
  let top = y + h + rand > fh ? obenAb - h : y;
  left = Math.max(rand, Math.min(left, fb - b - rand));
  top = Math.max(rand, Math.min(top, fh - h - rand));
  return { left: Math.round(left), top: Math.round(top) };
}

/** Platz für ein Untermenü neben seinem Eintrag (Rechteck r): rechts, sonst links. */
export function platziereUnter(r, b, h, fb, fh, { rand = 8, ueber = 4 } = {}) {
  let left = r.right - ueber;
  let seite = "rechts";
  if (left + b + rand > fb && r.left - b + ueber >= rand) { left = r.left - b + ueber; seite = "links"; }
  left = Math.max(rand, Math.min(left, fb - b - rand));
  const top = Math.max(rand, Math.min(r.top - 6, fh - h - rand));
  return { left: Math.round(left), top: Math.round(top), seite };
}

/**
 * Nächster wählbarer Eintrag. `frei[i]` sagt, ob Eintrag i wählbar ist; `von`
 * ist der aktuelle (-1: keiner), `schritt` +1 oder -1. Läuft am Ende herum.
 */
export function naechster(frei, von, schritt) {
  const n = frei.length;
  for (let i = 1; i <= n; i++) {
    const j = von < 0 ? (schritt > 0 ? i - 1 : n - i) : (((von + schritt * i) % n) + n) % n;
    if (frei[j]) return j;
  }
  return -1;
}

/** Räumt Menüeinträge auf: leere weg, Trenner nicht am Rand und nicht doppelt. */
export function raeumeEintraege(eintraege) {
  const istTrenner = (e) => e === "-" || e?.trenner === true;
  const out = [];
  for (const e of eintraege || []) {
    if (!e) continue;
    if (istTrenner(e)) { if (out.length && !istTrenner(out.at(-1))) out.push({ trenner: true }); continue; }
    out.push(e);
  }
  if (out.length && istTrenner(out.at(-1))) out.pop();
  return out;
}

// ---------- Zeit (Berlin) ----------

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const pad = (n) => String(n).padStart(2, "0");
const DAY = 864e5;

function teileAt(ms) {
  const p = {};
  for (const x of fmt.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}
const keyOf = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const keyUtc = (key) => { const [y, m, d] = key.split("-").map(Number); return Date.UTC(y, m - 1, d); };
const utcKey = (ms) => { const t = new Date(ms); return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
/** Tag in Berlin zu einem Zeitpunkt. */
export const tagVon = (ms) => { const p = teileAt(ms); return keyOf(p.y, p.m, p.d); };
export const addTage = (key, n) => utcKey(keyUtc(key) + n * DAY);
const diffTage = (a, b) => Math.round((keyUtc(b) - keyUtc(a)) / DAY);
/** 0 = Montag … 6 = Sonntag */
const wochentag = (key) => (new Date(keyUtc(key)).getUTCDay() + 6) % 7;
const gueltig = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && new Date(Date.UTC(y, m - 1, d)).getUTCMonth() === m - 1;
function addMonate(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const letzter = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, Math.min(d, letzter));
}
function versatzMin(ms) {
  const p = teileAt(ms);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000) / 6e4);
}
/** Zeitpunkt zur Berliner Wanduhr (Tag, Minuten ab Mitternacht; Minuten dürfen über 1440 gehen). */
export function wandZuMs(key, minuten = 0) {
  const naiv = keyUtc(key) + minuten * 6e4;
  const ms = naiv - versatzMin(naiv) * 6e4;
  return naiv - versatzMin(ms) * 6e4;
}
/** "JJJJ-MM-TTTHH:MM:00" ohne Versatz, Berliner Wanduhr. */
export function isoLokal(ms) {
  const p = teileAt(ms);
  return `${keyOf(p.y, p.m, p.d)}T${pad(p.h)}:${pad(p.mi)}:00`;
}

// ---------- Natürliche Eingabe ----------

const WT = { mo: 0, montag: 0, di: 1, dienstag: 1, mi: 2, mittwoch: 2, do: 3, donnerstag: 3, fr: 4, freitag: 4, sa: 5, samstag: 5, sonnabend: 5, so: 6, sonntag: 6 };
const MONAT = { jan: 1, januar: 1, feb: 2, februar: 2, mrz: 3, "mär": 3, "märz": 3, maerz: 3, apr: 4, april: 4, mai: 5, jun: 6, juni: 6, jul: 7, juli: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, dez: 12, dezember: 12 };
const ZAHL = { ein: 1, eine: 1, einem: 1, einer: 1, zwei: 2, drei: 3 };
const zahl = (t) => ZAHL[t.toLowerCase()] ?? +t;

const VOR = "(?<=\\s)", NACH = "(?=[\\s,;:])";
const TAGLANG = "montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag";
const TAGKURZ = "mo|di|mi|do|fr|sa|so";
const TAG = `${TAGLANG}|${TAGKURZ}`;
const MON = "januar|februar|märz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember|jan|feb|mrz|mär|apr|jun|jul|aug|sept|sep|okt|nov|dez";
const VORWORT = "(?:(?:am|den|dem|zum|bis|vom) )?";
const re = (quelle) => new RegExp(quelle, "gi");

const R = {
  wort: /^ (?:neue[rs]? )?(aufgabe|todo|to-do|karte|termin|ereignis)(?: ?:)? (?=\S)/i,
  prioZahl: /(?<=\s)!([1-3])(?=\s)/,
  prioZeichen: /(?<=\s)(!{1,3})(?=\s)/,
  inZeit: new RegExp(`${VOR}in (\\d{1,3}|einer|zwei|drei) ?(stunden?|std\\.?|h|minuten?|min\\.?|m)${NACH}`, "i"),
  dauerH: re(`${VOR}\\[?(\\d{1,2}(?:[.,]\\d{1,2})?) ?(?:h|std\\.?|stunden?)(?:(\\d{1,2})| ?(\\d{1,2}) ?(?:m|min\\.?|minuten?))?\\]?${NACH}`),
  dauerM: re(`${VOR}\\[?(\\d{1,3}) ?(?:m|min\\.?|minuten?)\\]?${NACH}`),
  relTag: re(`${VOR}(heute|morgen|(?:ü|ue)bermorgen)${NACH}`),
  inTagen: re(`${VOR}in (\\d{1,3}|einem|einer|zwei|drei) (tag(?:en|e)?|wochen?|monat(?:en|e)?)${NACH}`),
  naechsteWoche: re(`${VOR}(?:(${TAG})\\.? )?(?:nächste|naechste|kommende) woche(?: (?:am )?(${TAG})\\.?)?${NACH}`),
  tagLang: re(`${VOR}(?:(?:am|an|diesen|kommenden|nächsten|naechsten) )?(${TAGLANG})${NACH}`),
  tagKurz: re(`${VOR}(am )?(${TAGKURZ})(\\.)?${NACH}`),
  datum: re(`${VOR}(?:(?:${TAG})\\.?,? )?${VORWORT}(\\d{1,2})\\.(\\d{1,2})(?:\\.(\\d{4}|\\d{2}))?\\.?(?! ?uhr)${NACH}`),
  datumMonat: re(`${VOR}(?:(?:${TAG})\\.?,? )?${VORWORT}(\\d{1,2})\\.? ?(${MON})\\.?(?: (20\\d{2}))?${NACH}`),
  iso: re(`${VOR}(\\d{4})-(\\d{2})-(\\d{2})${NACH}`),
  zeitNah: /^ (?:um |ab |gegen )?\d{1,2}(?::\d{2}|\.\d{2} ?uhr| ?uhr| ?(?:-|–|bis) ?\d)/i,
  bereich: re(`${VOR}(von )?(?:um |ab )?(\\d{1,2})(?:([:.])(\\d{2}))?( ?uhr)? ?(?:-|–|bis) ?(\\d{1,2})(?:([:.])(\\d{2}))?( ?uhr)?${NACH}`),
  zeitDoppelpunkt: re(`${VOR}(?:um |ab |gegen )?(\\d{1,2}):(\\d{2})(?: ?uhr)?${NACH}`),
  zeitUhr: re(`${VOR}(?:um |ab |gegen )?(\\d{1,2})(?:\\.(\\d{2}))? ?uhr${NACH}`),
  zeitUm: re(`${VOR}um (\\d{1,2})${NACH}`),
  zeitPunkt: re(`${VOR}(\\d{1,2})\\.(\\d{2})${NACH}`),
  // "um 930", "930 Uhr", "0930": ohne Trenner nur mit um/ab/gegen, mit Uhr oder mit führender Null
  zeitKompakt: re(`${VOR}(?:(um|ab|gegen) )?(\\d{3,4})( ?uhr)?${NACH}`),
};

const minuten = (h, mi = 0) => (+h <= 23 && +mi <= 59 ? +h * 60 + +mi : null);

/**
 * Wunsch für den Planer: „Wunsch Dunkles Druckbild“, „Wunsch: …“ oder „Wunsch notieren …“.
 * Ergebnis { art: "wunsch", titel } oder null (anderes erstes Wort oder kein Text danach).
 * Datum, Uhrzeit und Priorität bleiben Teil des Titels, ein Wunsch ist eine Notiz.
 */
export function leseWunsch(text) {
  const roh = String(text ?? "").replace(/\s+/g, " ").trim();
  const m = /^wunsch(?=$|[\s:–-])[\s:–-]*(?:notieren\b[\s:–-]*)?(.*)$/i.exec(roh);
  const titel = m ? m[1].trim() : "";
  return titel ? { art: "wunsch", titel } : null;
}

/**
 * Liest eine Zeile wie „morgen 15 Uhr Zahnarzt 1h“, „Fr 10:30 Telefonat 30m“
 * oder „Aufgabe Bericht 45m !2 morgen“.
 *
 * Ergebnis (null bei leerer Eingabe):
 *   art       "termin" | "aufgabe"
 *   titel     Rest der Zeile ohne die erkannten Angaben
 *   start     Termin mit Uhrzeit: "JJJJ-MM-TTTHH:MM:00" (Wanduhr Berlin);
 *             ganztägig: "JJJJ-MM-TT"; Aufgabe: nur, wenn eine Uhrzeit dabei war
 *   ende      wie start; ganztägig der Folgetag (Ende ausschließlich, wie im Kalender)
 *   dauer     Minuten. Termin: Länge (ohne Angabe 60), ganztägig null. Aufgabe: nur wie eingegeben
 *   prio      0 bis 3 (!1 bis !3 oder !, !!, !!!)
 *   faellig   Aufgabe: "JJJJ-MM-TT" oder null. Termin: null
 *   ganztags  true bei Termin mit Datum ohne Uhrzeit
 *   startMs, endeMs   dieselben Zeitpunkte als UTC-Millisekunden (oder null)
 *   erkannt   was gefunden wurde: "wort", "prio", "zeit", "dauer", "datum"
 *
 * Art ohne Vorgabe: Wort am Anfang (Aufgabe, Todo, Karte, Termin) entscheidet,
 * sonst Priorität -> Aufgabe, Uhrzeit -> Termin, nur Dauer -> Aufgabe,
 * nur Datum -> ganztägiger Termin, sonst Aufgabe. `art` erzwingt eine Art.
 */
export function leseEingabe(text, { jetzt = Date.now(), art = null } = {}) {
  const roh = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!roh) return null;
  let s = ` ${roh} `;
  const erkannt = [];
  const schneide = (m) => { s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length).replace(/^[,;:]/, "")}`.replace(/ +/g, " "); };
  /** Erster Treffer von `r`, für den `wert` etwas liefert. */
  const erster = (r, wert) => {
    for (const m of s.matchAll(r)) { const w = wert(m); if (w != null) return { m, w }; }
    return null;
  };

  const heute = tagVon(jetzt);
  const jt = teileAt(jetzt);
  const jetztMin = jt.h * 60 + jt.mi;

  // Wort am Anfang
  let wort = null;
  let m = R.wort.exec(s);
  if (m) { wort = /termin|ereignis/i.test(m[1]) ? "termin" : "aufgabe"; s = ` ${s.slice(m[0].length)}`; erkannt.push("wort"); }

  // Priorität
  let prio = 0;
  m = R.prioZahl.exec(s) || R.prioZeichen.exec(s);
  if (m) { prio = /\d/.test(m[1]) ? +m[1] : m[1].length; schneide(m); erkannt.push("prio"); }

  // "in 2 Stunden", "in 30 min" (vor den Dauern, sonst wäre es eine Dauer)
  let inMs = null;
  m = R.inZeit.exec(s);
  if (m) { inMs = zahl(m[1]) * (/^(st|h)/i.test(m[2]) ? 36e5 : 6e4); schneide(m); }

  // Dauer (vor den Daten, damit "1.5 h" keine Datumsangabe wird)
  let dauer = null;
  const dauerOk = (min) => (min >= 1 && min <= 24 * 60 ? min : null);
  let f = erster(R.dauerH, (x) => dauerOk(Math.round(parseFloat(x[1].replace(",", ".")) * 60) + +(x[2] ?? x[3] ?? 0)))
    || erster(R.dauerM, (x) => dauerOk(+x[1]));
  if (f) { dauer = f.w; schneide(f.m); erkannt.push("dauer"); }

  // Datum: alle Arten sammeln, die früheste Stelle gewinnt (bei Gleichstand die längste)
  const jahrOhne = (mo, d) => {
    const y = +heute.slice(0, 4);
    if (!gueltig(y, mo, d)) return gueltig(y + 1, mo, d) ? keyOf(y + 1, mo, d) : null;
    const k = keyOf(y, mo, d);
    return diffTage(heute, k) < -31 ? keyOf(y + 1, mo, d) : k;
  };
  const kurzOk = (x) => {
    if (x[1] || x[3] || /^[A-ZÄÖÜ]/.test(x[2])) return true; // "am fr", "fr.", "Fr"
    const ende = x.index + x[0].length;
    if (x.index === 1 || ende === s.length - 1) return true; // erstes oder letztes Wort
    return R.zeitNah.test(s.slice(ende)); // "fr 10:30"
  };
  const kand = [
    erster(R.relTag, (x) => ({ tag: addTage(heute, { heute: 0, morgen: 1 }[x[1].toLowerCase()] ?? 2) })),
    erster(R.inTagen, (x) => {
      const n = zahl(x[1]);
      const e = x[2].toLowerCase();
      return { tag: e.startsWith("t") ? addTage(heute, n) : e.startsWith("w") ? addTage(heute, 7 * n) : addMonate(heute, n) };
    }),
    erster(R.naechsteWoche, (x) => ({ tag: addTage(heute, 7 - wochentag(heute) + (WT[(x[1] || x[2] || "mo").toLowerCase()] ?? 0)) })),
    erster(R.tagLang, (x) => ({ wt: WT[x[1].toLowerCase()] })),
    erster(R.tagKurz, (x) => (kurzOk(x) ? { wt: WT[x[2].toLowerCase()] } : null)),
    erster(R.datum, (x) => {
      const d = +x[1], mo = +x[2];
      if (!x[3]) { const k = jahrOhne(mo, d); return k ? { tag: k } : null; }
      const y = +x[3] < 100 ? 2000 + +x[3] : +x[3];
      return gueltig(y, mo, d) ? { tag: keyOf(y, mo, d) } : null;
    }),
    erster(R.datumMonat, (x) => {
      const d = +x[1], mo = MONAT[x[2].toLowerCase()];
      if (!x[3]) { const k = jahrOhne(mo, d); return k ? { tag: k } : null; }
      return gueltig(+x[3], mo, d) ? { tag: keyOf(+x[3], mo, d) } : null;
    }),
    erster(R.iso, (x) => (gueltig(+x[1], +x[2], +x[3]) ? { tag: keyOf(+x[1], +x[2], +x[3]) } : null)),
  ].filter(Boolean).sort((a, b) => a.m.index - b.m.index || b.m[0].length - a.m[0].length);
  const datum = kand[0]?.w ?? null;
  if (datum) { schneide(kand[0].m); erkannt.push("datum"); }

  // Uhrzeit: erst ein Bereich ("15-16 Uhr", "von 9 bis 10:30"), sonst eine einzelne Zeit
  let zeit = null;
  f = erster(R.bereich, (x) => {
    if (!(x[1] || x[5] || x[9] || x[3] === ":" || x[7] === ":")) return null; // "3-4 Leute" ist keine Zeit
    const von = minuten(x[2], x[4] ?? 0);
    let bis = x[6] === "24" && !+(x[8] ?? 0) ? 1440 : minuten(x[6], x[8] ?? 0);
    if (von == null || bis == null) return null;
    if (bis <= von) bis += bis + 720 > von && bis < 720 ? 720 : 1440; // "von 9 bis 5" meint 17 Uhr, "22-2 Uhr" den Folgetag
    return { von, bis };
  });
  if (!f) {
    f = [
      erster(R.zeitDoppelpunkt, (x) => minuten(x[1], x[2])),
      erster(R.zeitUhr, (x) => minuten(x[1], x[2] ?? 0)),
      erster(R.zeitUm, (x) => minuten(x[1])),
      erster(R.zeitPunkt, (x) => (gueltig(2024, +x[2], +x[1]) ? null : minuten(x[1], x[2]))), // "15.30", aber nicht "10.12"
      erster(R.zeitKompakt, (x) => (x[1] || x[3] || /^0\d{3}$/.test(x[2]) ? minuten(x[2].slice(0, -2), x[2].slice(-2)) : null)),
    ].filter(Boolean).sort((a, b) => a.m.index - b.m.index)[0];
    if (f) f = { m: f.m, w: { von: f.w, bis: null } };
  }
  if (f) { zeit = f.w; schneide(f.m); }

  // Tag festlegen
  let tag = null;
  if (datum?.tag) tag = datum.tag;
  else if (datum) {
    const d = (datum.wt - wochentag(heute) + 7) % 7;
    tag = addTage(heute, d === 0 ? (zeit && zeit.von > jetztMin ? 0 : 7) : d); // heute nur, wenn die Uhrzeit noch kommt
  }
  if (!zeit && inMs != null) {
    const t = Math.floor(jetzt / 6e4) * 6e4 + inMs;
    const p = teileAt(t);
    zeit = { von: p.h * 60 + p.mi, bis: null };
    tag ??= keyOf(p.y, p.m, p.d);
  }
  if (zeit) erkannt.push("zeit");
  if (zeit && !tag) tag = zeit.von > jetztMin ? heute : addTage(heute, 1);

  const titel = s.replace(/\s+/g, " ").trim().replace(/^[,;:\-–\s]+|[,;:\-–\s]+$/g, "");
  const a = art ?? wort ?? (prio ? "aufgabe" : zeit ? "termin" : dauer != null ? "aufgabe" : datum ? "termin" : "aufgabe");

  const o = { art: a, titel, start: null, ende: null, dauer, prio, faellig: null, ganztags: false, startMs: null, endeMs: null, erkannt };
  const block = () => {
    const bis = zeit.bis ?? zeit.von + (dauer ?? 60);
    o.startMs = wandZuMs(tag, zeit.von);
    o.endeMs = wandZuMs(tag, bis);
    o.start = isoLokal(o.startMs);
    o.ende = isoLokal(o.endeMs);
    return bis - zeit.von;
  };
  if (a === "termin") {
    if (!zeit && tag) {
      o.ganztags = true;
      o.start = tag;
      o.ende = addTage(tag, 1);
      o.startMs = wandZuMs(o.start);
      o.endeMs = wandZuMs(o.ende);
      o.dauer = null;
    } else {
      if (!zeit) { tag = heute; zeit = { von: Math.floor(jetztMin / 30) * 30 + 30, bis: null }; } // nächste halbe Stunde
      o.dauer = block();
    }
  } else {
    o.faellig = tag;
    if (zeit) { const lang = block(); if (o.dauer == null && zeit.bis != null) o.dauer = lang; }
  }
  return o;
}

// ---------- „#plan“ am Anfang oder Ende ----------

const planSchluessel = (name) => falte(name).n.replace(/[^a-z0-9]+/g, "");
/** Kurzname eines Plans hinter „#“: "Trading Journal" -> "trading-journal". */
export const projektKurz = (name) => falte(name).n.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Plan zu einem Wort hinter „#“: gleicher Name (ohne Groß, Leerzeichen, Umlautpunkte), sonst ein eindeutiger Anfang. */
export function findeProjekt(wort, projekte = []) {
  const k = planSchluessel(wort);
  if (!k) return null;
  const gleich = projekte.find((p) => planSchluessel(p.name) === k);
  if (gleich) return gleich;
  const anfang = projekte.filter((p) => planSchluessel(p.name).startsWith(k));
  return anfang.length === 1 ? anfang[0] : null;
}

const hashWoerter = (t) => {
  const w = t.split(" ");
  return [w[0]?.startsWith("#") ? { i: 0, wort: w[0].slice(1) } : null, w.length > 1 && w.at(-1).startsWith("#") ? { i: w.length - 1, wort: w.at(-1).slice(1) } : null].filter(Boolean);
};

/**
 * „#trading Journal auswerten 45m morgen“ -> { projekt: Plan „Trading“, text: "Journal auswerten 45m morgen" }.
 * Nur das erste oder letzte Wort zählt; ohne passenden Plan bleibt der Text, wie er ist (projekt null).
 * projekte: [{ id, name }].
 */
export function leseProjekt(text, projekte = []) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  for (const x of hashWoerter(t)) {
    const projekt = findeProjekt(x.wort, projekte);
    if (projekt) { const w = t.split(" "); w.splice(x.i, 1); return { projekt, text: w.join(" ") }; }
  }
  return { projekt: null, text: t };
}

/**
 * Vorschläge, während „#…“ getippt wird: das letzte Wort (solange kein Leerzeichen folgt),
 * sonst das erste. Pläne, deren Name so anfängt, vor denen, die es nur enthalten.
 * Ergebnis [{ projekt, text }]; text ist die Eingabe mit dem ergänzten Kurznamen.
 * Leer, wenn kein „#“-Wort da ist oder es schon genau einen Plan nennt.
 */
export function projektVorschlaege(text, projekte = [], max = 5) {
  const roh = String(text ?? "");
  const t = roh.replace(/\s+/g, " ").trimStart();
  const w = t.split(" ");
  const kand = hashWoerter(t.trimEnd());
  const x = (!/\s$/.test(roh) && kand.find((c) => c.i === w.length - 1)) || kand.find((c) => c.i === 0);
  if (!x) return [];
  const k = planSchluessel(x.wort);
  if (k && projekte.some((p) => planSchluessel(p.name) === k)) return [];
  const rang = (p) => { const s = planSchluessel(p.name); return !k || s.startsWith(k) ? 0 : s.includes(k) ? 1 : 2; };
  return projekte.filter((p) => rang(p) < 2).sort((a, b) => rang(a) - rang(b)).slice(0, max).map((projekt) => {
    const neu = [...w];
    neu[x.i] = "#" + projektKurz(projekt.name);
    const ende = x.i === t.trimEnd().split(" ").length - 1;
    return { projekt, text: neu.join(" ").trimEnd() + (ende ? " " : "") };
  });
}

const R_SPRUNG =/^(?:(?:gehe?|springe?) (?:zu|zum|auf) |zum? |datum |zeige )/i;
const R_KW = /^kw ?(\d{1,2})(?: (20\d{2}))?$/i;
const R_MONAT = new RegExp(`^(${MON})\\.?(?: (20\\d{2}))?$`, "i");

/**
 * Springen zu einem Datum: Die Eingabe ist nur eine Datumsangabe, auf Wunsch
 * mit „gehe zu“, „zu“ oder „springe zu“ davor. Versteht alles, was auch
 * leseEingabe als Datum liest (morgen, Fr, nächste Woche, 12.12., 5. Dezember,
 * in 2 Wochen), dazu „KW 51“ (Montag der Woche) und einen Monat („Januar“,
 * „Dez 2027“: der Erste). Ergebnis { tag: "JJJJ-MM-TT" } oder null.
 */
export function leseSprung(text, { jetzt = Date.now() } = {}) {
  const roh = String(text ?? "").replace(/\s+/g, " ").trim().replace(R_SPRUNG, "");
  if (!roh) return null;
  const heute = tagVon(jetzt);
  const jahr = +heute.slice(0, 4);
  let m = R_KW.exec(roh);
  if (m) {
    const y = +(m[2] ?? jahr);
    const jan4 = keyOf(y, 1, 4);
    const montag = addTage(jan4, -wochentag(jan4) + (+m[1] - 1) * 7);
    return +m[1] >= 1 && +addTage(montag, 3).slice(0, 4) === y ? { tag: montag } : null; // Donnerstag bestimmt das Jahr der Woche
  }
  m = R_MONAT.exec(roh);
  if (m) {
    const mo = MONAT[m[1].toLowerCase()];
    return { tag: keyOf(+(m[2] ?? (mo < +heute.slice(5, 7) ? jahr + 1 : jahr)), mo, 1) };
  }
  const o = leseEingabe(roh, { jetzt, art: "termin" });
  return o && !o.titel && o.ganztags && o.erkannt.length === 1 ? { tag: o.start } : null;
}

const WTK = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const MOK = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];

/** "morgen, Sa 5. Dez." (mit Jahr, wenn es nicht das laufende ist). */
export function tagText(key, heute) {
  const [y, m, d] = key.split("-").map(Number);
  const n = diffTage(heute, key);
  const rel = n === 0 ? "heute, " : n === 1 ? "morgen, " : n === 2 ? "übermorgen, " : "";
  return `${rel}${WTK[wochentag(key)]} ${d}. ${MOK[m - 1]}${y !== +heute.slice(0, 4) ? ` ${y}` : ""}`;
}
const uhr = (ms) => { const p = teileAt(ms); return `${pad(p.h)}:${pad(p.mi)}`; };
/** 90 -> "1 Std. 30 Min." */
export function dauerText(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return [h ? `${h} Std.` : "", m ? `${m} Min.` : ""].filter(Boolean).join(" ");
}

/** Eine Zeile, die sagt, was aus der Eingabe wird (Vorschau in der Befehlszeile). */
export function beschreibe(o, jetzt = Date.now()) {
  const heute = tagVon(jetzt);
  if (o.art === "termin") {
    if (o.ganztags) return `${tagText(o.start, heute)}, ganztägig`;
    const a = tagVon(o.startMs), b = tagVon(o.endeMs);
    return `${tagText(a, heute)}, ${uhr(o.startMs)} bis ${a === b ? "" : `${tagText(b, heute)}, `}${uhr(o.endeMs)}`;
  }
  const t = [];
  if (o.faellig) t.push(`fällig ${tagText(o.faellig, heute)}`);
  if (o.startMs != null) t.push(`${uhr(o.startMs)} bis ${uhr(o.endeMs)}`);
  if (o.dauer) t.push(dauerText(o.dauer));
  if (o.prio) t.push(`Priorität ${o.prio}`);
  return t.join(" · ") || "ohne Datum";
}
