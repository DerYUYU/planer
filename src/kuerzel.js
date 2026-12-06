// Einbuchstabige Kürzel: reine Hilfen ohne DOM, getestet in tests/kuerzel.test.mjs

export const BEREICHE = ["kalender", "planer", "mail"];

/**
 * Alt+1, Alt+2, Alt+3 wechseln zu Kalender, Planer, Mail.
 * Die blanken Ziffern sind schon vergeben (Kalender: 2 bis 9 Tage, Planer: 1 bis 4 Ansichten),
 * darum mit Alt. Geprüft wird ev.code, damit Tastaturbelegung und Ziffernblock egal sind.
 * Gibt den Bereich zurück oder null.
 */
export function bereichsTaste(ev) {
  if (!ev || !ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return null;
  const m = /^(?:Digit|Numpad)([1-3])$/.exec(String(ev.code || "")) || /^([1-3])$/.exec(String(ev.key || ""));
  return m ? BEREICHE[+m[1] - 1] : null;
}

/** Strg+Enter (Mac: Cmd+Enter), ohne Alt und Umschalt: Karte abschließen. */
export function istAbschliessen(ev) {
  return !!ev && ev.key === "Enter" && !!(ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey;
}
