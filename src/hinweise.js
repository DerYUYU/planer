// Ruhige Hinweise im offenen Planer: Morgen-Übersicht beim ersten Öffnen am Tag und Erinnerung kurz vor einem Zeitblock.
// Beides sind Kästen in der Seite, keine System-Meldungen: keine Berechtigung, nichts läuft bei geschlossenem Planer.
// Oben reine Funktionen (getestet in tests/hinweise.test.mjs), unten die Anzeige.
import * as z from "./zeit.js";
import * as k from "./karten.js";

const MIN = 6e4;
export const ERINNERN = 5; // Minuten vor dem Zeitblock, solange nichts anderes eingestellt ist

/**
 * Inhalt der Morgen-Übersicht: {termine: [{title, startMs, allDay}], wichtig: [Karte], spaet: [Karte], heute: Anzahl heute fälliger}.
 * events: Termine des Tages (abgesagte und eigene Zeitblöcke über istBlock weggelassen); wichtig: die Wichtigste des Tages,
 * dann heute Fälliges oder Vorgemerktes ab Priorität „wichtig“.
 */
export function morgenDaten({ cards, plans = new Map(), events = [], heute, nowMs, istBlock = () => false }) {
  const offen = cards.filter((c) => c && !c.done && !c.discarded && !k.isGoalCard(c, plans.get(c.plan)));
  const ab = (e) => (e.raw?.attendees || []).some((a) => a?.self && a.responseStatus === "declined");
  const termine = events.filter((e) => !istBlock(e) && !ab(e) && (e.allDay || e.endMs > nowMs))
    .sort((a, b) => !!b.allDay - !!a.allDay || a.startMs - b.startMs).map((e) => ({ title: e.title || "(Ohne Titel)", startMs: e.startMs, allDay: !!e.allDay }));
  const top = k.topCard(offen, heute), spaet = offen.filter((c) => k.isLate(c, heute)).sort(k.byOrder);
  const wichtig = [...(top ? [top] : []), ...offen.filter((c) => c !== top && (c.due === heute || c.myDay === heute) && (c.prio || 0) >= 3).sort((a, b) => b.prio - a.prio || k.byOrder(a, b))];
  return { termine, wichtig, spaet, heute: offen.filter((c) => c.due === heute).length };
}

/** Zeitblöcke, an die jetzt zu erinnern ist: Beginn in höchstens min Minuten. bloecke: [{id, startMs, endMs}], gezeigt: Set der Schlüssel. */
export function zuErinnern(bloecke, nowMs, min, gezeigt = new Set()) {
  if (!(min > 0)) return [];
  return bloecke.filter((b) => nowMs < b.startMs && b.startMs - nowMs <= min * MIN && !gezeigt.has(`${b.id}@${b.startMs}`)).sort((a, b) => a.startMs - b.startMs);
}

export function initHinweise(P) {
  const { T, h, ico, ctx, p, durText } = P;
  const { S, pref, fmtD } = ctx;

  // ---------- Morgen-Übersicht ----------
  let kasten = null, laeuft = false;
  const draussen = (ev) => { if (kasten && !kasten.contains(ev.target)) zu(); };
  const taste = (ev) => { if (ev.key === "Escape" && kasten && !document.querySelector("dialog[open]")) { ev.stopPropagation(); ev.preventDefault(); zu(); } };
  function zu() {
    if (!kasten) return;
    kasten.remove(); kasten = null;
    document.removeEventListener("pointerdown", draussen, true); document.removeEventListener("keydown", taste, true);
  }
  /** Beim ersten Öffnen am Tag, frühestens ab 4 Uhr, damit niemand nachts um eins begrüßt wird. */
  P.morgenPruefen = () => {
    if (pref.morgen === false || !T.sure || laeuft || kasten || pref.morgenAm === P.heute() || document.visibilityState === "hidden") return;
    if (z.wallMinutes(Date.now()) < 240 || (!P.plans().length && !T.cards.size)) return;
    if (document.querySelector("dialog[open]")) return;
    P.morgenZeigen();
  };
  P.morgenZeigen = async () => {
    laeuft = true;
    const tag = P.heute();
    // kurz auf die Verbindung zum Kalender warten; ohne sie kommt die Übersicht trotzdem
    for (let i = 0; i < 20 && !S.mcp && S.conn !== "err"; i++) await new Promise((r) => setTimeout(r, 200));
    let r = null;
    try { if (S.mcp) r = await ctx.rangeEvents(tag, 1); } catch { r = null; }
    laeuft = false;
    if (document.querySelector("dialog[open]")) return; // inzwischen anderes zu tun: beim nächsten Mal
    pref.morgenAm = tag; ctx.savePref(true);
    zu();
    const now = Date.now(), st = P.settings(), events = r && !r.failed ? r.events : null;
    const d = morgenDaten({ cards: P.cards(), plans: new Map(P.plans().map((x) => [x.id, x])), events: events || [], heute: tag, nowMs: now, istBlock: (e) => !!p.taskIdOf(e.raw) });
    const frei = events ? p.freeSlots({ dayKey: tag, nowMs: now, busy: P.belegt(events, [tag]), workStart: st.workStart, workEnd: st.workEnd }).reduce((s, x) => s + (x.endMs - x.startMs) / MIN, 0) : null;
    const offen = P.verpasst().length, MAX = 4;
    const karte = (c) => h("li", {}, h("button", { type: "button", class: "mo-k", onclick: () => { zu(); P.openCard(c.id); } }, h("i", { class: "pdot", style: { "--c": P.plan(c.plan)?.color || "var(--acc)" } }), h("span", { text: c.title || "(Ohne Titel)" })));
    const mehr = (n) => (n > 0 ? h("li", { class: "info", text: `und ${n} weitere` }) : null);
    const teil = (titel, cls, ...kids) => h("section", { class: cls || null }, h("h3", { text: titel }), ...kids);
    kasten = h("section", { class: "morgen", id: "morgen", role: "dialog", "aria-labelledby": "morgen-h", tabindex: "-1" },
      h("header", {}, h("h2", { id: "morgen-h" }, `Dein ${fmtD(tag, { weekday: "long" })}`, h("small", { text: fmtD(tag, { day: "numeric", month: "long" }) })),
        h("button", { type: "button", class: "ib", id: "morgen-zu", "aria-label": "Übersicht schließen", title: "Schließen (Esc)", onclick: zu }, ico("close", 18))),
      teil("Termine", "", events ? (d.termine.length ? h("ul", {}, d.termine.slice(0, MAX).map((e) => h("li", {}, h("span", { class: "t", text: e.allDay ? "ganztags" : z.hhmm(e.startMs) }), h("span", { text: e.title }))), mehr(d.termine.length - MAX))
        : h("p", { class: "info", text: "Keine Termine." })) : h("p", { class: "info", text: "Der Kalender ist gerade nicht erreichbar." })),
      d.wichtig.length ? teil("Wichtig", "", h("ul", {}, d.wichtig.slice(0, 3).map(karte), mehr(d.wichtig.length - 3))) : null,
      d.spaet.length ? teil(`Überfällig (${d.spaet.length})`, "spaet", h("ul", {}, d.spaet.slice(0, 3).map(karte), mehr(d.spaet.length - 3))) : null,
      h("p", { class: "mo-frei", id: "morgen-frei" }, [d.heute ? `${d.heute} heute fällig` : "Heute ist nichts fällig", frei == null ? "" : frei >= 15 ? `${durText(Math.round(frei))} frei bis ${z.minToHhmm(st.workEnd)}` : "keine Planungszeit mehr frei"].filter(Boolean).join(" · ")),
      h("div", { class: "mo-acts" },
        offen ? h("button", { type: "button", class: "btn", id: "morgen-nachziehen", onclick: () => { zu(); P.nachziehen(); } }, `${offen} ${offen === 1 ? "verpassten Block" : "verpasste Blöcke"} nachziehen`) : null,
        h("button", { type: "button", class: "btn pri", id: "morgen-tag", onclick: () => { zu(); ctx.setArea("planer"); P.planFor({ kind: "heute" }); P.go({ kind: "tag" }); } }, "Zu Mein Tag")),
      h("button", { type: "button", class: "linkbtn", id: "morgen-nie", onclick: () => { zu(); pref.morgen = false; ctx.savePref(); ctx.toast("Die Morgen-Übersicht ist aus. In den Einstellungen geht sie wieder an.", () => { pref.morgen = true; ctx.savePref(); }); } }, "Nicht mehr zeigen"));
    document.body.append(kasten);
    document.addEventListener("pointerdown", draussen, true); document.addEventListener("keydown", taste, true);
  };
  document.addEventListener("visibilitychange", () => P.morgenPruefen());

  // ---------- Erinnerung kurz vor einem Zeitblock ----------
  const gezeigt = new Set(), titel = document.title;
  let box = null, uhr = 0;
  const weg = () => { clearTimeout(uhr); box?.remove(); box = null; document.title = titel; };
  P.erinnern = () => {
    if (!T.sure) return;
    const now = Date.now(), min = pref.erinnern ?? ERINNERN;
    const bloecke = P.cards().filter((c) => !c.done && !c.runningSince).flatMap((c) => [P.blockOf(c), ...(c.parts || [])].filter((b) => b && Number.isFinite(b.startMs)).map((b) => ({ id: c.id, startMs: b.startMs, endMs: b.endMs })));
    const b = zuErinnern(bloecke, now, min, gezeigt)[0], c = b && P.card(b.id);
    if (!c) return;
    gezeigt.add(`${b.id}@${b.startMs}`);
    weg();
    const in_ = `In ${Math.max(1, Math.round((b.startMs - now) / MIN))} Min.`;
    box = h("div", { class: "erinnerung", id: "erinnerung", role: "status", popover: "manual", style: { "--c": P.plan(c.plan)?.color || "var(--acc)" } },
      h("i", { class: "pdot" }), h("div", { class: "er-t" }, h("b", { text: `${in_}: ${c.title || "(Ohne Titel)"}` }), h("small", { text: `${z.hhmm(b.startMs)} – ${z.hhmm(b.endMs)}` })),
      h("button", { type: "button", class: "btn sm", id: "er-start", title: "Den Timer jetzt starten", onclick: () => { weg(); if (!P.card(c.id)?.runningSince) P.toggleTimer(c.id); } }, "Starten"),
      h("button", { type: "button", class: "btn sm", id: "er-auf", onclick: () => { weg(); P.closeFocus?.(); P.openCard(c.id); } }, "Öffnen"),
      h("button", { type: "button", class: "ib sm", id: "er-zu", "aria-label": "Erinnerung schließen", onclick: weg }, ico("close", 16)));
    ctx.nachOben(box, () => !!box);
    try { box.showPopover(); } catch { box.removeAttribute("popover"); }
    if (document.visibilityState === "hidden") document.title = `${in_}: ${c.title}`; // im Hintergrund wenigstens am Reiter sichtbar
    uhr = setTimeout(weg, b.startMs - now + 5 * MIN);
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "hidden") document.title = titel; });
  setInterval(P.erinnern, 15000);
}
