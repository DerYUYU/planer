// Befehlszeile (Strg+K, Strg+/) und Rechtsklick-Menüs des Planers, Bedienung wie Morgen.
//
// Schnittstelle
//   mountBefehle({ befehle, suche, theme, anlegen, springen })
//     befehle   Liste oder Funktion, die eine Liste liefert (wird bei jedem Öffnen neu gelesen):
//               { id, titel, gruppe, kuerzel?, untertitel?, stichworte?, symbol?, sichtbar?, ausfuehren() }
//               gruppe: "Navigation" | "Kalender" | "Planer" | "Mail" | "Einstellungen" (andere folgen dahinter)
//               kuerzel: Anzeige rechts, z. B. "Strg+K", "G", "G dann M". Die Taste selbst registriert die Seite.
//               sichtbar: false oder () => boolean blendet den Befehl aus (z. B. „Termin löschen“ ohne offenen Termin).
//               symbol: Name aus SYMBOLE oder ein SVG-Pfad (24er-Raster, Strich).
//     suche     (text, { signal }) => Treffer[] | Promise<Treffer[]>, optional. Kommt ab 2 Zeichen, entprellt.
//               Treffer: { titel, untertitel?, gruppe ("Termine", "Karten", "Mails"), symbol?, ausfuehren() }
//               Für die Unschärfe: filtere(liste, text, titelVon) aus logik.js.
//     theme     "dark" | "light" | null (wie die Seite) | { acc: "#a78bfa", ... } als CSS-Variablen
//     anlegen   (objekt) => void, optional. Natürliche Eingabe: objekt aus leseEingabe (logik.js),
//               { art: "termin"|"aufgabe", titel, start, ende, dauer, prio, faellig, ganztags, startMs, endeMs }.
//               Ohne anlegen gibt es keine Zeilen „Neuer Termin: …“.
//     projekte  () => [{ id, name }], optional. „#plan“ am Anfang oder Ende der Eingabe wählt den Plan
//               (objekt.projekt), beim Tippen von „#…“ stehen passende Pläne zum Ergänzen oben.
//     springen  (tag "JJJJ-MM-TT") => void, optional. „morgen“, „12.12.“, „KW 51“, „gehe zu Fr“.
//   Rückgabe: { oeffnen(text?), schliessen(), istOffen(), setzeBefehle(liste), setzeTheme(theme), destroy() }
//
//   kontextmenue(ereignis, eintraege, { theme }?)
//     ereignis   contextmenu-Ereignis (Maus oder Kontextmenütaste), ein Element (Menü darunter) oder { x, y }.
//     eintraege  [{ titel, ausfuehren?(), kuerzel?, symbol?, deaktiviert?, gefahr?, haken?, untermenue? }, "-", …]
//                "-" ist ein Trenner. untermenue: Liste oder () => Liste. haken: true/false zeigt ein Häkchen.
//   Rückgabe: { schliessen() } oder null bei leerer Liste.
//
// Sicherheit: Titel und Treffer kommen nur per textContent in die Seite.

import * as L from "./logik.js";

export { leseEingabe, leseSprung, filtere, beschreibe } from "./logik.js";

/** Symbole als SVG-Pfade im 24er-Raster (Strich, keine Füllung). */
export const SYMBOLE = {
  navigation: "M5 12h14M13 6l6 6-6 6",
  kalender: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  termin: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15h6",
  planer: "M4 4h6v16H4zM14 4h6v10h-6z",
  karte: "M5 4h14v16H5zM9 9h6M9 13h4",
  aufgabe: "M9 11l3 3 8-8M20 12v7a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1h11",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  einstellungen: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14 3h-4l-.4 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 000 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2L10 21h4l.4-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z",
  suche: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4",
  springen: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M10 15h5M13 13l2 2-2 2",
  plus: "M12 5v14M5 12h14",
  bearbeiten: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
  loeschen: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  kopieren: "M8 8h12v12H8zM4 16V4h12",
  farbe: "M12 21a9 9 0 110-18c5 0 9 3.6 9 8 0 2.8-2.2 4-4.5 4H14a2 2 0 00-1.4 3.4A1.5 1.5 0 0112 21zM7.5 11h.01M10 7.5h.01M14 7.5h.01M16.5 11h.01",
  verschieben: "M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20",
  erledigt: "M5 12l5 5L20 7",
  link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
  archiv: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  antworten: "M9 14L4 9l5-5M4 9h10a6 6 0 016 6v3",
  uhr: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2",
  flagge: "M5 21V4h11l-2 4 2 4H5",
  stern: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z",
  pfeil: "M9 6l6 6-6 6",
};
const GRUPPENSYMBOL = { Navigation: "navigation", Kalender: "kalender", Planer: "planer", Mail: "mail", Einstellungen: "einstellungen", Termine: "termin", Karten: "karte", Aufgaben: "aufgabe", Mails: "mail", Springen: "springen", Anlegen: "plus" };
const ZULETZT = "planer.befehle.zuletzt.v1";
const SVGNS = "http://www.w3.org/2000/svg";

let cssDa = false;
function ladeCss() {
  if (cssDa || document.querySelector("link[data-planer-befehle]")) return;
  cssDa = true;
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = new URL("./befehle.css", import.meta.url).href;
  l.dataset.planerBefehle = "";
  document.head.append(l);
}

function h(tag, props, ...kinder) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kinder.flat()) if (k != null && k !== false) n.append(k);
  return n;
}

function symbol(name) {
  const d = SYMBOLE[name] ?? (/^[Mm]/.test(name || "") ? name : null);
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("class", "pb-sym");
  if (d) {
    const p = document.createElementNS(SVGNS, "path");
    p.setAttribute("d", d);
    s.append(p);
  }
  return s;
}

function tasten(kuerzel) {
  const teile = L.kuerzelTeile(kuerzel);
  if (!teile.length) return null;
  return h("span", { class: "pb-tasten", "aria-label": `Tastenkürzel ${kuerzel}` }, teile.map((t) => (t.taste ? h("kbd", { text: t.taste }) : h("span", { text: t.text }))));
}

function titelMitTreffern(titel, stellen) {
  return L.stuecke(titel, stellen).map((s) => (s.treffer ? h("mark", { text: s.text }) : document.createTextNode(s.text)));
}

/** theme auf ein Element legen: Farbschema oder eigene Variablen. */
function wendeThemeAn(el, theme) {
  el.style.removeProperty("color-scheme");
  for (const k of [...el.style]) if (k.startsWith("--")) el.style.removeProperty(k);
  if (theme === "light" || theme === "dark") el.style.colorScheme = theme;
  else if (theme && typeof theme === "object") {
    for (const [k, v] of Object.entries(theme)) {
      if (k === "colorScheme" || k === "color-scheme") el.style.colorScheme = v;
      else el.style.setProperty(k.startsWith("--") ? k : `--${k}`, String(v));
    }
  }
}

const sicher = (fn, ...args) => {
  try { return Promise.resolve(fn?.(...args)).catch((e) => console.error("Befehl fehlgeschlagen", e)); } catch (e) { console.error("Befehl fehlgeschlagen", e); return Promise.resolve(); }
};

let menueTheme = null;

// ---------- Befehlszeile ----------

export function mountBefehle({ befehle = [], suche = null, theme = null, anlegen = null, springen = null, projekte = null } = {}) {
  ladeCss();
  let quelle = befehle;
  let thema = theme;
  menueTheme = theme;
  const nr = Math.random().toString(36).slice(2, 7);
  const lid = `pb-liste-${nr}`;

  const eingabe = h("input", {
    id: `pb-eingabe-${nr}`, class: "pb-eingabe", type: "text", autocomplete: "off", spellcheck: "false",
    role: "combobox", "aria-expanded": "true", "aria-controls": lid, "aria-autocomplete": "list",
    "aria-label": "Befehl, Suche oder neuer Termin",
    placeholder: anlegen ? "Befehl, Suche oder „morgen 15 Uhr Zahnarzt 1h“" : "Befehl oder Suche",
  });
  const liste = h("div", { id: lid, class: "pb-liste", role: "listbox", "aria-label": "Ergebnisse" });
  const status = h("div", { class: "pb-status", role: "status", "aria-live": "polite" });
  const fenster = h("div", { class: "pb-fenster", role: "dialog", "aria-modal": "true", "aria-label": "Befehlszeile" },
    h("div", { class: "pb-kopf" }, symbol("suche"), eingabe, h("kbd", { class: "pb-esc", text: "Esc" })),
    liste,
    h("div", { class: "pb-fuss" },
      h("span", {}, h("kbd", { text: "↑" }), h("kbd", { text: "↓" }), " wählen"),
      h("span", {}, h("kbd", { text: "Enter" }), " ausführen"),
      h("span", {}, h("kbd", { text: "Esc" }), " schließen"),
      anlegen ? h("span", { class: "pb-tipp", text: projekte ? "Neu: „Fr 10:30 Telefonat 30m“, „#plan Bericht 45m morgen“" : "Neu: „Fr 10:30 Telefonat 30m“, „Aufgabe Bericht !2 morgen“" }) : null),
    status);
  const schicht = h("div", { class: "pb-schicht", hidden: true }, fenster);
  document.body.append(schicht);
  wendeThemeAn(schicht, thema);

  const S = { offen: false, zeilen: [], aktiv: -1, zurueck: null, treffer: null, token: 0, timer: 0, abbruch: null, zuletzt: ladeZuletzt() };

  function ladeZuletzt() { try { const a = JSON.parse(localStorage.getItem(ZULETZT)); return Array.isArray(a) ? a.filter((x) => typeof x === "string") : []; } catch { return []; } }
  function speichereZuletzt() { try { localStorage.setItem(ZULETZT, JSON.stringify(S.zuletzt)); } catch { /* ohne Speicher */ } }

  const alle = () => {
    let l = [];
    try { l = typeof quelle === "function" ? quelle() : quelle; } catch (e) { console.error(e); }
    return (l || []).filter((b) => b && b.titel && b.sichtbar !== false && !(typeof b.sichtbar === "function" && !b.sichtbar()));
  };

  /** Abschnitte aus Befehlen, Treffern und natürlicher Eingabe. */
  function abschnitte(text) {
    const t = text.trim();
    const vorn = [], hinten = [];
    let erkannt = false;
    if (t && springen) {
      const sp = L.leseSprung(t);
      if (sp) { vorn.push({ gruppe: "Springen", zeilen: [{ art: "sprung", tag: sp.tag, titel: `Gehe zu ${L.tagText(sp.tag, L.tagVon(Date.now()))}`, symbol: "springen" }] }); erkannt = true; }
    }
    let plaene = [];
    if (t && anlegen && projekte && t.includes("#")) {
      try { plaene = (projekte() || []).filter((x) => x && x.id && x.name); } catch (e) { console.error(e); }
      const v = L.projektVorschlaege(text, plaene);
      if (v.length) vorn.push({ gruppe: "Pläne", zeilen: v.map((x) => ({ art: "ergaenze", text: x.text, titel: "#" + L.projektKurz(x.projekt.name), untertitel: `Plan „${x.projekt.name}“ · Enter ergänzt`, symbol: "planer" })) });
    }
    if (t && anlegen && !erkannt) {
      const w = L.leseWunsch(t);
      if (w) { vorn.push({ gruppe: "Anlegen", zeilen: [{ art: "neu", objekt: w, titel: `Wunsch notieren: ${w.titel}`, untertitel: "Karte im Plan „Planer-Wünsche“", symbol: "karte", kuerzel: "" }] }); erkannt = true; }
    }
    if (t && anlegen && !erkannt) {
      const pr = L.leseProjekt(t, plaene);
      const o = L.leseEingabe(pr.text);
      if (o?.titel) {
        const andere = L.leseEingabe(pr.text, { art: o.art === "termin" ? "aufgabe" : "termin" });
        const plan = pr.projekt ? { id: pr.projekt.id, name: pr.projekt.name } : null;
        const zeile = (x) => {
          if (plan && x.art !== "termin") x.projekt = plan;
          return { art: "neu", objekt: x, titel: `${x.art === "termin" ? "Neuer Termin" : "Neue Aufgabe"}: ${x.titel}`, untertitel: (x.projekt ? `Plan „${plan.name}“ · ` : "") + L.beschreibe(x), symbol: x.art === "termin" ? "termin" : "aufgabe", kuerzel: "" };
        };
        const zeilen = plan && o.art === "termin" ? [zeile(andere), zeile(o)] : [zeile(o), zeile(andere)]; // mit #plan zuerst die Karte
        if (o.erkannt.length || plan) vorn.push({ gruppe: "Anlegen", zeilen });
        else hinten.push({ gruppe: "Anlegen", zeilen });
      }
    }
    const teile = L.baueListe(alle(), t, { zuletzt: S.zuletzt }).map((g) => ({
      gruppe: g.gruppe,
      zeilen: g.eintraege.map((e) => ({ art: "befehl", befehl: e.befehl, titel: e.befehl.titel, stellen: e.stellen, untertitel: e.befehl.untertitel, kuerzel: e.befehl.kuerzel, symbol: e.befehl.symbol || GRUPPENSYMBOL[e.befehl.gruppe] })),
    }));
    const treffer = [];
    if (t && S.treffer?.text === t) {
      const nachGruppe = new Map();
      for (const x of S.treffer.liste) {
        if (!x?.titel) continue;
        const g = x.gruppe || "Treffer";
        if (!nachGruppe.has(g)) nachGruppe.set(g, []);
        nachGruppe.get(g).push({ art: "treffer", treffer: x, titel: String(x.titel), stellen: L.markiere(x.titel, t), untertitel: x.untertitel, symbol: x.symbol || GRUPPENSYMBOL[g] || "suche" });
      }
      for (const [gruppe, zeilen] of nachGruppe) treffer.push({ gruppe, zeilen });
    }
    return [...vorn, ...teile, ...treffer, ...hinten];
  }

  function zeichne({ behalte = false } = {}) {
    const alt = behalte && S.bewegt ? S.zeilen[S.aktiv] : null; // ohne eigene Wahl bleibt die Auswahl oben
    const teile = abschnitte(eingabe.value);
    S.zeilen = [];
    liste.replaceChildren();
    for (const [gi, g] of teile.entries()) {
      const kopfId = `pb-g-${nr}-${gi}`;
      const gruppe = h("div", { class: "pb-gruppe", role: "group", "aria-labelledby": kopfId }, h("div", { id: kopfId, class: "pb-gkopf", text: g.gruppe }));
      for (const z of g.zeilen) {
        const i = S.zeilen.length;
        z.el = h("div", { id: `pb-o-${nr}-${i}`, class: "pb-zeile", role: "option", "aria-selected": "false" },
          symbol(z.symbol),
          h("span", { class: "pb-text" }, h("span", { class: "pb-titel" }, titelMitTreffern(z.titel, z.stellen || [])), z.untertitel ? h("span", { class: "pb-unter", text: z.untertitel }) : null),
          tasten(z.kuerzel));
        z.el.addEventListener("pointermove", () => { if (S.aktiv !== i) { S.bewegt = true; setzeAktiv(i, false); } });
        z.el.addEventListener("click", () => waehle(i));
        gruppe.append(z.el);
        S.zeilen.push(z);
      }
      liste.append(gruppe);
    }
    if (!S.zeilen.length) liste.append(h("div", { class: "pb-leer", text: eingabe.value.trim() ? `Nichts passt zu „${eingabe.value.trim()}“.` : "Keine Befehle." }));
    let ziel = 0;
    if (alt) {
      const j = S.zeilen.findIndex((z) => (alt.befehl && z.befehl === alt.befehl) || (alt.treffer && z.treffer === alt.treffer) || (alt.art === z.art && alt.titel === z.titel));
      ziel = j >= 0 ? j : Math.min(S.aktiv, S.zeilen.length - 1);
    }
    S.aktiv = -1;
    setzeAktiv(S.zeilen.length ? ziel : -1, true);
    const n = S.zeilen.length;
    status.textContent = eingabe.value.trim() ? (n ? `${n} ${n === 1 ? "Ergebnis" : "Ergebnisse"}` : "Keine Ergebnisse") : "";
  }

  function setzeAktiv(i, rollen) {
    S.zeilen[S.aktiv]?.el.setAttribute("aria-selected", "false");
    S.aktiv = i;
    const z = S.zeilen[i];
    if (!z) { eingabe.removeAttribute("aria-activedescendant"); return; }
    z.el.setAttribute("aria-selected", "true");
    eingabe.setAttribute("aria-activedescendant", z.el.id);
    if (rollen) {
      if (i === 0) liste.scrollTop = 0;
      else z.el.scrollIntoView({ block: "nearest" });
    }
  }

  function waehle(i) {
    const z = S.zeilen[i];
    if (!z) return;
    if (z.art === "ergaenze") { eingabe.value = z.text; eingabe.focus(); eingabe.dispatchEvent(new Event("input")); return; }
    schliessen();
    if (z.art === "befehl") {
      S.zuletzt = L.merkeZuletzt(S.zuletzt, z.befehl.id);
      speichereZuletzt();
      sicher(() => z.befehl.ausfuehren?.());
    } else if (z.art === "treffer") sicher(() => z.treffer.ausfuehren?.());
    else if (z.art === "neu") sicher(anlegen, z.objekt);
    else if (z.art === "sprung") sicher(springen, z.tag);
  }

  function frageSuche() {
    clearTimeout(S.timer);
    S.abbruch?.abort();
    const t = eingabe.value.trim();
    if (!suche || t.length < 2) { S.treffer = null; return; }
    const token = ++S.token;
    S.timer = setTimeout(async () => {
      const ab = new AbortController();
      S.abbruch = ab;
      let ergebnis = [];
      try { ergebnis = (await suche(t, { signal: ab.signal })) || []; } catch (e) { if (!ab.signal.aborted) console.error("Suche fehlgeschlagen", e); return; }
      if (token !== S.token || !S.offen || ab.signal.aborted) return;
      S.treffer = { text: t, liste: Array.isArray(ergebnis) ? ergebnis : [] };
      zeichne({ behalte: true });
    }, 120);
  }

  eingabe.addEventListener("input", () => { S.bewegt = false; if (S.treffer && S.treffer.text !== eingabe.value.trim()) S.treffer = null; zeichne(); frageSuche(); });
  eingabe.addEventListener("keydown", (ev) => {
    if (ev.isComposing) return;
    const frei = S.zeilen.map(() => true);
    let fertig = true;
    if (ev.key === "ArrowDown" || (ev.key === "Tab" && !ev.shiftKey) || (ev.ctrlKey && ev.key === "n")) setzeAktiv(L.naechster(frei, S.aktiv, 1), true);
    else if (ev.key === "ArrowUp" || (ev.key === "Tab" && ev.shiftKey) || (ev.ctrlKey && ev.key === "p")) setzeAktiv(L.naechster(frei, S.aktiv, -1), true);
    else if (ev.key === "PageDown") setzeAktiv(Math.min(S.zeilen.length - 1, S.aktiv + 6), true);
    else if (ev.key === "PageUp") setzeAktiv(Math.max(0, S.aktiv - 6), true);
    else if (ev.key === "Enter") waehle(S.aktiv);
    else if (ev.key === "Escape") schliessen();
    else fertig = false;
    if (fertig) { ev.preventDefault(); if (ev.key !== "Enter" && ev.key !== "Escape") S.bewegt = true; }
    if (fertig || ev.key.length === 1 || ev.key === "Backspace" || ev.key === "Delete") ev.stopPropagation();
  });
  schicht.addEventListener("pointerdown", (ev) => { if (!fenster.contains(ev.target)) { ev.preventDefault(); schliessen(); } });
  fenster.addEventListener("keydown", (ev) => { if (ev.key === "Tab") ev.preventDefault(); });

  function oeffnen(text = "", { amEnde = false } = {}) {
    schliesseMenue();
    if (!S.offen) S.zurueck = document.activeElement;
    S.offen = true;
    schicht.hidden = false;
    eingabe.value = text;
    S.treffer = null;
    S.bewegt = false;
    zeichne();
    frageSuche();
    eingabe.focus({ preventScroll: true });
    if (amEnde) eingabe.setSelectionRange(text.length, text.length); // Vorsatz wie „Wunsch “ bleibt beim Tippen stehen
    else eingabe.select();
  }
  function schliessen() {
    if (!S.offen) return;
    S.offen = false;
    clearTimeout(S.timer);
    S.abbruch?.abort();
    schicht.hidden = true;
    const z = S.zurueck;
    S.zurueck = null;
    if (z?.isConnected && typeof z.focus === "function" && z !== document.body) z.focus({ preventScroll: true });
  }

  const tasteGlobal = (ev) => {
    if (!L.istOeffner(ev) || ev.isComposing) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (S.offen) schliessen();
    else oeffnen();
  };
  window.addEventListener("keydown", tasteGlobal, true);

  return {
    oeffnen,
    schliessen,
    istOffen: () => S.offen,
    setzeBefehle: (l) => { quelle = l; if (S.offen) zeichne({ behalte: true }); },
    setzeTheme: (t) => { thema = t; menueTheme = t; wendeThemeAn(schicht, t); },
    destroy: () => { schliessen(); window.removeEventListener("keydown", tasteGlobal, true); schicht.remove(); },
  };
}

// ---------- Rechtsklick-Menü ----------

let offenesMenue = null;
function schliesseMenue() { offenesMenue?.schliessen(); }

/** Punkt für das Menü: Mausposition, sonst unter dem Element (Kontextmenütaste, Umschalt+F10). */
function ankerVon(ereignis) {
  if (ereignis instanceof Element) { const r = ereignis.getBoundingClientRect(); return { x: r.left, y: r.bottom + 2, obenAb: r.top - 2, tastatur: true }; }
  if (ereignis && typeof ereignis.clientX === "number" && !(ereignis.clientX === 0 && ereignis.clientY === 0 && ereignis.button !== 2)) {
    return { x: ereignis.clientX, y: ereignis.clientY, tastatur: false };
  }
  if (ereignis && typeof ereignis.x === "number" && !(ereignis instanceof Event)) return { x: ereignis.x, y: ereignis.y, tastatur: !!ereignis.tastatur };
  const el = ereignis?.target instanceof Element ? ereignis.target : document.activeElement;
  if (el && el !== document.body) { const r = el.getBoundingClientRect(); return { x: r.left + Math.min(16, r.width / 2), y: r.bottom + 2, obenAb: r.top - 2, tastatur: true }; }
  return { x: innerWidth / 2, y: innerHeight / 3, tastatur: true };
}

export function kontextmenue(ereignis, eintraege, { theme } = {}) {
  if (ereignis instanceof Event) ereignis.preventDefault();
  schliesseMenue();
  const liste = L.raeumeEintraege(typeof eintraege === "function" ? eintraege() : eintraege);
  if (!liste.length) return null;
  ladeCss();
  const anker = ankerVon(ereignis);
  const schicht = h("div", { class: "pb-menueschicht" });
  wendeThemeAn(schicht, theme === undefined ? menueTheme : theme);
  document.body.append(schicht);
  const M = { ebenen: [], zurueck: document.activeElement, timer: 0, zu: false };

  const ebeneVon = (el) => M.ebenen.findIndex((e) => e.el.contains(el));
  const frei = (e) => e.eintraege.map((x) => !x.trenner && !x.deaktiviert);

  function baue(eintraege, tiefe) {
    const el = h("div", { class: "pb-menue", role: "menu", tabindex: "-1", "aria-orientation": "vertical" });
    const e = { el, eintraege, items: [], aktiv: -1 };
    eintraege.forEach((x, i) => {
      if (x.trenner) { el.append(h("div", { class: "pb-trenner", role: "separator" })); e.items.push(null); return; }
      const unter = !!x.untermenue;
      const rolle = typeof x.haken === "boolean" ? "menuitemcheckbox" : "menuitem";
      const item = h("div", {
        class: `pb-mz${x.gefahr ? " gefahr" : ""}`, role: rolle, tabindex: "-1",
        "aria-disabled": x.deaktiviert ? "true" : null, "aria-haspopup": unter ? "menu" : null, "aria-expanded": unter ? "false" : null,
        "aria-checked": rolle === "menuitemcheckbox" ? String(x.haken) : null,
      },
      typeof x.haken === "boolean" ? h("span", { class: "pb-haken" }, x.haken ? symbol("erledigt") : null) : symbol(x.symbol),
      h("span", { class: "pb-mtitel", text: String(x.titel ?? "") }),
      unter ? symbol("pfeil") : tasten(x.kuerzel));
      item.addEventListener("pointermove", () => {
        if (e.aktiv !== i || document.activeElement !== item) setzeAktiv(tiefe, i, true, false);
        clearTimeout(M.timer);
        M.timer = setTimeout(() => { if (M.zu) return; if (unter && !x.deaktiviert) oeffneUnter(tiefe, i, false); else schliesseAb(tiefe + 1); }, 140);
      });
      item.addEventListener("click", (ev) => { ev.stopPropagation(); aktiviere(tiefe, i, false); });
      el.append(item);
      e.items.push(item);
    });
    el.addEventListener("pointerenter", () => { clearTimeout(M.timer); M.timer = 0; const elt = M.ebenen[tiefe - 1]; if (elt) markiereOffen(tiefe - 1); });
    el.addEventListener("contextmenu", (ev) => ev.preventDefault());
    schicht.append(el);
    M.ebenen[tiefe] = e;
    return e;
  }
  function markiereOffen(tiefe) { const e = M.ebenen[tiefe]; if (e && e.aktiv >= 0) e.items[e.aktiv]?.classList.add("offen"); }

  function setzeAktiv(tiefe, i, fokus = true, zuUnter = true) {
    const e = M.ebenen[tiefe];
    if (!e) return;
    e.items[e.aktiv]?.classList.remove("aktiv", "offen");
    e.aktiv = i;
    const item = e.items[i];
    if (zuUnter) schliesseAb(tiefe + 1);
    if (!item) { if (fokus) e.el.focus({ preventScroll: true }); return; }
    item.classList.add("aktiv");
    if (fokus) item.focus({ preventScroll: true });
    item.scrollIntoView?.({ block: "nearest" });
  }

  function schliesseAb(tiefe) {
    while (M.ebenen.length > tiefe) {
      const e = M.ebenen.pop();
      e.el.remove();
      const elt = M.ebenen[M.ebenen.length - 1];
      const item = elt?.items[elt.aktiv];
      if (item) { item.classList.remove("offen"); if (item.hasAttribute("aria-expanded")) item.setAttribute("aria-expanded", "false"); }
    }
  }

  function oeffneUnter(tiefe, i, fokusErstes) {
    const e = M.ebenen[tiefe];
    const x = e?.eintraege[i];
    if (!x?.untermenue || x.deaktiviert) return;
    if (M.ebenen[tiefe + 1]?.von === i) { if (fokusErstes) setzeAktiv(tiefe + 1, L.naechster(frei(M.ebenen[tiefe + 1]), -1, 1)); return; }
    schliesseAb(tiefe + 1);
    let unter = [];
    try { unter = L.raeumeEintraege(typeof x.untermenue === "function" ? x.untermenue() : x.untermenue); } catch (err) { console.error(err); }
    if (!unter.length) return;
    const neu = baue(unter, tiefe + 1);
    neu.von = i;
    const item = e.items[i];
    item.setAttribute("aria-expanded", "true");
    item.classList.add("offen");
    const r = item.getBoundingClientRect();
    const p = L.platziereUnter(r, neu.el.offsetWidth, neu.el.offsetHeight, innerWidth, innerHeight); // offset*: ohne die Einblend-Skalierung
    Object.assign(neu.el.style, { left: `${p.left}px`, top: `${p.top}px` });
    if (fokusErstes) setzeAktiv(tiefe + 1, L.naechster(frei(neu), -1, 1));
  }

  function aktiviere(tiefe, i, tastatur) {
    const x = M.ebenen[tiefe]?.eintraege[i];
    if (!x || x.trenner || x.deaktiviert) return;
    if (x.untermenue) { oeffneUnter(tiefe, i, true); return; }
    schliessen(true);
    sicher(() => x.ausfuehren?.());
    void tastatur;
  }

  function schliessen(fokusZurueck = false) {
    if (M.zu) return;
    M.zu = true;
    clearTimeout(M.timer);
    document.removeEventListener("pointerdown", aussen, true);
    window.removeEventListener("blur", zuOhne);
    window.removeEventListener("resize", zuOhne);
    document.removeEventListener("scroll", beimScrollen, true);
    const drin = schicht.contains(document.activeElement);
    schicht.remove();
    if (offenesMenue === api) offenesMenue = null;
    const z = M.zurueck;
    if ((fokusZurueck || drin) && z?.isConnected && typeof z.focus === "function" && z !== document.body) z.focus({ preventScroll: true });
  }
  const zuOhne = () => schliessen(false);
  const aussen = (ev) => { if (!schicht.contains(ev.target)) schliessen(false); };
  const beimScrollen = (ev) => { if (!(ev.target instanceof Node && schicht.contains(ev.target))) schliessen(false); };

  schicht.addEventListener("keydown", (ev) => {
    const tiefe = Math.max(0, ebeneVon(document.activeElement));
    const e = M.ebenen[tiefe];
    let fertig = true;
    if (ev.key === "ArrowDown") setzeAktiv(tiefe, L.naechster(frei(e), e.aktiv, 1));
    else if (ev.key === "ArrowUp") setzeAktiv(tiefe, L.naechster(frei(e), e.aktiv, -1));
    else if (ev.key === "Home") setzeAktiv(tiefe, L.naechster(frei(e), -1, 1));
    else if (ev.key === "End") setzeAktiv(tiefe, L.naechster(frei(e), -1, -1));
    else if (ev.key === "ArrowRight") oeffneUnter(tiefe, e.aktiv, true);
    else if ((ev.key === "ArrowLeft" || ev.key === "Escape") && tiefe > 0) { schliesseAb(tiefe); setzeAktiv(tiefe - 1, M.ebenen[tiefe - 1].aktiv, true, false); }
    else if (ev.key === "Escape") schliessen(true);
    else if (ev.key === "Enter" || ev.key === " ") { if (e.aktiv >= 0) aktiviere(tiefe, e.aktiv, true); }
    else if (ev.key === "Tab") schliessen(true);
    else if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      // Tippen springt zum nächsten Eintrag mit diesem Anfangsbuchstaben
      const b = L.falte(ev.key).n;
      const f = frei(e);
      const n = e.eintraege.length;
      for (let k = 1; k <= n; k++) {
        const j = (e.aktiv + k + n) % n;
        if (f[j] && L.falte(e.eintraege[j].titel).n.startsWith(b)) { setzeAktiv(tiefe, j); break; }
      }
    } else fertig = false;
    if (fertig) { ev.preventDefault(); ev.stopPropagation(); }
  });

  const api = { schliessen: () => schliessen(true) };
  offenesMenue = api;

  const wurzel = baue(liste, 0);
  const p = L.platziere(anker.x, anker.y, wurzel.el.offsetWidth, wurzel.el.offsetHeight, innerWidth, innerHeight, { obenAb: anker.obenAb ?? anker.y });
  Object.assign(wurzel.el.style, { left: `${p.left}px`, top: `${p.top}px` });
  if (anker.tastatur) setzeAktiv(0, L.naechster(frei(wurzel), -1, 1));
  else wurzel.el.focus({ preventScroll: true });

  // erst nach diesem Ereignis lauschen, sonst schließt der auslösende Klick das Menü gleich wieder
  setTimeout(() => {
    if (M.zu) return;
    document.addEventListener("pointerdown", aussen, true);
    window.addEventListener("blur", zuOhne);
    window.addEventListener("resize", zuOhne);
    document.addEventListener("scroll", beimScrollen, true);
  }, 0);
  return api;
}

/** Schließt ein offenes Rechtsklick-Menü (z. B. beim Wechsel des Bereichs). */
export const schliesseKontextmenue = schliesseMenue;
