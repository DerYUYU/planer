// Eigener Navigationsverlauf im Speicher (Maustasten Zurück/Vor, Alt+Pfeil).
// Reine Funktionen ohne DOM, getestet in tests/navverlauf.test.mjs.
// Ein Eintrag: { area, view, anchor, route }; route ist {kind, id?, view?} oder null.

export const MAX_EINTRAEGE = 50;

const routeGleich = (a, b) => (!a && !b) || (!!a && !!b && a.kind === b.kind && (a.id ?? null) === (b.id ?? null) && (a.view ?? null) === (b.view ?? null));

/** Zwei Einträge gleich? */
export const gleich = (a, b) => !!a && !!b && a.area === b.area && a.view === b.view && a.anchor === b.anchor && routeGleich(a.route, b.route);

/** Leerer Verlauf. */
export const neuerVerlauf = () => ({ liste: [], pos: -1 });

const kopie = (e) => ({ area: e.area, view: e.view, anchor: e.anchor, route: e.route ? { ...e.route } : null });

/** Eintrag merken. Gleich wie der aktuelle: nichts. Sonst wird der Vorwärts-Teil verworfen, am Ende angehängt, auf MAX gekappt. */
export function merke(v, eintrag) {
  if (gleich(v.liste[v.pos], eintrag)) return false;
  v.liste.splice(v.pos + 1);
  v.liste.push(kopie(eintrag));
  if (v.liste.length > MAX_EINTRAEGE) v.liste.splice(0, v.liste.length - MAX_EINTRAEGE);
  v.pos = v.liste.length - 1;
  return true;
}

export const kannZurueck = (v) => v.pos > 0;
export const kannVor = (v) => v.pos >= 0 && v.pos < v.liste.length - 1;

/** Einen Schritt zurück: liefert den Eintrag oder null an der Grenze. */
export function zurueck(v) { return kannZurueck(v) ? kopie(v.liste[--v.pos]) : null; }
/** Einen Schritt vor: liefert den Eintrag oder null an der Grenze. */
export function vor(v) { return kannVor(v) ? kopie(v.liste[++v.pos]) : null; }
