// Ruhigere Ansichten (Entwurf Quest-Idee 24): Filter-Chips je Plan, Plan-Gruppen, Oberflächengröße.
// Reine Rechenlogik ohne DOM.

export const GROUP_MAX = 30;
/** Gruppenname bereinigen: Leerraum zusammenfassen, höchstens 30 Zeichen, sonst leer. */
export const normGroup = (v) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, GROUP_MAX);

/**
 * Pläne nach Gruppe ordnen: zuerst die Pläne ohne Gruppe (name ""), dann jede Gruppe
 * in der Reihenfolge, in der sie zuerst vorkommt. Groß- und Kleinschreibung zählt nicht.
 */
export function planGroups(plans) {
  const free = { name: "", plans: [] };
  const groups = new Map();
  for (const pl of plans || []) {
    const g = normGroup(pl?.group);
    if (!g) { free.plans.push(pl); continue; }
    const key = g.toLocaleLowerCase("de");
    if (!groups.has(key)) groups.set(key, { name: g, plans: [] });
    groups.get(key).plans.push(pl);
  }
  return [...(free.plans.length ? [free] : []), ...groups.values()];
}

/** Vorhandene Gruppennamen (für Vorschläge im Plan-Dialog), alphabetisch. */
export const groupNames = (plans) => planGroups(plans).filter((g) => g.name).map((g) => g.name).sort((a, b) => a.localeCompare(b, "de"));

/** Ausgeblendete Plan-IDs bereinigen: nur Texte, nur vorhandene Pläne, ohne Doppelte. */
export function cleanHidden(hidden, plans) {
  const ids = new Set((plans || []).map((x) => x.id));
  return [...new Set(Array.isArray(hidden) ? hidden : [])].filter((x) => typeof x === "string" && ids.has(x));
}

/** Karten ohne die ausgeblendeten Pläne. Karten ohne bekannten Plan bleiben sichtbar. */
export function filterCards(cards, hidden) {
  const off = new Set(hidden || []);
  return off.size ? cards.filter((c) => !off.has(c.plan)) : cards;
}

/** Einen Plan-Chip umschalten. */
export const toggleChip = (hidden, id) => ((hidden || []).includes(id) ? hidden.filter((x) => x !== id) : [...(hidden || []), id]);

const planIdsOf = (plans, group) => {
  const key = normGroup(group).toLocaleLowerCase("de");
  return plans.filter((x) => normGroup(x.group).toLocaleLowerCase("de") === key).map((x) => x.id);
};

/** Gruppe, die gerade allein sichtbar ist, sonst "". */
export function activeGroup(hidden, plans) {
  const off = new Set(hidden || []);
  if (!off.size) return "";
  for (const g of planGroups(plans)) {
    if (!g.name) continue;
    const ids = new Set(g.plans.map((x) => x.id));
    if (plans.every((x) => ids.has(x.id) !== off.has(x.id))) return g.name;
  }
  return "";
}

/** Gruppen-Chip: nur diese Gruppe zeigen; ist sie schon allein sichtbar, wieder alle zeigen. */
export function soloGroup(hidden, plans, group) {
  if (activeGroup(hidden, plans).toLocaleLowerCase("de") === normGroup(group).toLocaleLowerCase("de")) return [];
  const keep = new Set(planIdsOf(plans, group));
  return plans.filter((x) => !keep.has(x.id)).map((x) => x.id);
}

// ---------- Oberflächengröße ----------
export const UI_SIZES = [[90, "Klein (90 %)"], [100, "Normal (100 %)"], [110, "Groß (110 %)"], [125, "Sehr groß (125 %)"]];
/** Gespeicherte Größe prüfen; Unbekanntes wird 100. */
export const uiSize = (v) => (UI_SIZES.some(([s]) => s === Number(v)) ? Number(v) : 100);
