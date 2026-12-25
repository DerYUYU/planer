// Wochenrückblick (Quest-Idee 8): erfasste Stunden je Tag und Plan, Vier-Wochen-Schnitt,
// erledigte Karten je Plan und eingehaltene Zeitblöcke. Oben reine Rechenfunktionen
// (getestet in tests/rueckblick.test.mjs), unten die Ansicht „Rückblick“ neben Mein Tag.
import * as z from "./zeit.js";
import * as lb from "./logbuch.js";

const MIN = 6e4;
export const NO_PLAN = ""; // Schlüssel für Zeit auf Karten ohne (bekannten) Plan

/** Erfasste Millisekunden je Plan im Zeitraum [fromMs, toMs), gerechnet wie das Wochenziel (lb.timeIn). */
export function planTime(cards, fromMs, toMs, now) {
  const out = new Map();
  for (const c of cards || []) {
    if (!c || typeof c !== "object") continue;
    const plan = typeof c.plan === "string" ? c.plan : NO_PLAN;
    const ms = lb.timeIn(c, fromMs, toMs, now);
    if (ms > 0) out.set(plan, (out.get(plan) || 0) + ms);
  }
  return out;
}

const toMin = (ms) => Math.round(ms / MIN);

/**
 * Rückblick der Woche ab Montag `week` (Berliner Zeit).
 * cards: Karten mit {id, title, plan, timeLog, runningSince, done, doneAt, discarded, block}
 * plans: [{id, name}] in Anzeigereihenfolge; activeIds: Pläne, die als aktiv gelten.
 * Ergebnis:
 *   days:   7 × {key, min, parts:[{plan, min}]} (parts in Planreihenfolge)
 *   plans:  [{id, min, avg4, done}] nur Pläne mit Zeit, Schnitt oder Erledigtem, nach Minuten absteigend
 *   total, avg4 (Schnitt der vier Wochen davor, ganze Minuten), activeMin, activeShare (0 bis 1)
 *   blocks: [{id, title, plan, startMs, endMs, state}] mit state "ja" | "teil" | "nein" | "offen"
 *   doneCards: [{id, title, plan, doneAt}] erledigte Karten der Woche, neueste zuerst; doneAvg4: Schnitt der vier Wochen davor
 *   kept, missed: Anzahl Blöcke "ja" bzw. "nein"/"teil" (nur vergangene zählen)
 */
export function weekReview(cards, plans, { week, now, activeIds = [], dayStart = 0 }) {
  const xs = (Array.isArray(cards) ? cards : []).filter((c) => c && typeof c === "object");
  const order = (Array.isArray(plans) ? plans : []).map((p) => p.id);
  const rank = (id) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  const known = (id) => (order.includes(id) ? id : NO_PLAN);
  const merge = (m) => { const o = new Map(); for (const [k, v] of m) o.set(known(k), (o.get(known(k)) || 0) + v); return o; };
  const ms = (key) => z.planDayBounds(key, dayStart).startMs; // „Tag beginnt um“ verschiebt Tage und Woche
  const from = ms(week), to = ms(z.addDays(week, 7));

  const days = [];
  for (let i = 0; i < 7; i++) {
    const key = z.addDays(week, i);
    const m = merge(planTime(xs, ms(key), ms(z.addDays(key, 1)), now));
    const parts = [...m].map(([plan, v]) => ({ plan, min: toMin(v) })).filter((p) => p.min > 0).sort((a, b) => rank(a.plan) - rank(b.plan));
    days.push({ key, min: parts.reduce((s, p) => s + p.min, 0), parts });
  }

  const cur = merge(planTime(xs, from, to, now));
  const prev = merge(planTime(xs, ms(z.addDays(week, -28)), from, now));
  const done = new Map();
  for (const c of xs) if (c.done && !c.discarded && Number.isFinite(c.doneAt) && c.doneAt >= from && c.doneAt < to) done.set(known(c.plan), (done.get(known(c.plan)) || 0) + 1);

  const fertig = xs.filter((c) => c.done && !c.discarded && Number.isFinite(c.doneAt));
  const doneCards = fertig.filter((c) => c.doneAt >= from && c.doneAt < to).sort((a, b) => b.doneAt - a.doneAt).map((c) => ({ id: c.id, title: String(c.title || "(Ohne Titel)"), plan: known(c.plan), doneAt: c.doneAt }));
  const doneAvg4 = fertig.filter((c) => c.doneAt >= ms(z.addDays(week, -28)) && c.doneAt < from).length / 4;

  const ids = new Set([...cur.keys(), ...prev.keys(), ...done.keys()]);
  const rows = [...ids].map((id) => ({ id, min: toMin(cur.get(id) || 0), avg4: toMin((prev.get(id) || 0) / 4), done: done.get(id) || 0 }))
    .filter((r) => r.min > 0 || r.avg4 > 0 || r.done > 0)
    .sort((a, b) => b.min - a.min || b.done - a.done || rank(a.id) - rank(b.id));

  const total = days.reduce((s, d) => s + d.min, 0);
  const act = new Set(activeIds);
  const activeMin = rows.filter((r) => act.has(r.id)).reduce((s, r) => s + r.min, 0);
  const avg4 = toMin([...prev.values()].reduce((s, v) => s + v, 0) / 4);

  const blocks = [];
  for (const c of xs) for (const b of [c.block, ...(Array.isArray(c.parts) ? c.parts : [])]) { // auch Teile einer geteilten Karte
    if (!b || !Number.isFinite(b.startMs) || !Number.isFinite(b.endMs) || b.endMs <= b.startMs || b.startMs >= to || b.endMs <= from) continue;
    const blk = { startMs: b.startMs, endMs: b.endMs };
    const state = lb.blockState(blk, lb.calendarEntries([c], { dayStartMs: b.startMs, dayEndMs: b.endMs, now }), now);
    blocks.push({ id: c.id, title: String(c.title || "(Ohne Titel)"), plan: known(c.plan), startMs: b.startMs, endMs: b.endMs, state });
  }
  blocks.sort((a, b) => a.startMs - b.startMs);
  const kept = blocks.filter((b) => b.state === "ja").length;
  const missed = blocks.filter((b) => b.state === "nein" || b.state === "teil").length;

  return { week, days, plans: rows, total, avg4, activeMin, activeShare: total ? activeMin / total : 0, blocks, kept, missed, doneCards, doneAvg4 };
}

/**
 * Jahres-Heatmap: erledigte Karten je Tag der letzten 53 Wochen bis zur laufenden.
 * Ergebnis {weeks: [{week, days: [{key, n, stufe}]}], total, tage, max}; stufe 0 bis 4, Tage nach heute n = null.
 * tage: Tage mit mindestens einer erledigten Karte.
 */
export function yearHeat(cards, { heute, dayStart = 0, wochen = 53 }) {
  const zahl = new Map();
  for (const c of Array.isArray(cards) ? cards : []) if (c?.done && !c.discarded && Number.isFinite(c.doneAt)) { const key = z.planDayKey(c.doneAt, dayStart); zahl.set(key, (zahl.get(key) || 0) + 1); }
  const ab = z.addDays(z.weekStart(heute), -7 * (wochen - 1));
  const alle = Array.from({ length: wochen * 7 }, (_, i) => { const key = z.addDays(ab, i); return { key, n: key > heute ? null : zahl.get(key) || 0 }; });
  const max = Math.max(0, ...alle.map((d) => d.n || 0));
  for (const d of alle) d.stufe = d.n ? Math.min(4, Math.ceil((d.n / Math.max(4, max)) * 4)) : 0; // unter vier am Tag zählt jede Karte eine Stufe
  return { weeks: Array.from({ length: wochen }, (_, i) => ({ week: alle[i * 7].key, days: alle.slice(i * 7, i * 7 + 7) })), total: alle.reduce((s, d) => s + (d.n || 0), 0), tage: alle.filter((d) => d.n).length, max };
}

/** Stunden kurz für Achsen und Zahlen: 0 → „0“, 90 → „1,5“, 45 → „0,8“. */
export const hours = (min) => String(Math.round((min / 60) * 10) / 10).replace(".", ",");

// ---------- Ansicht ----------
const STATE = { ja: ["eingehalten", "ok"], teil: ["teilweise", "part"], nein: ["verpasst", "miss"], offen: ["steht noch an", "open"] };

export function initReview(P) {
  const { T, h, ico, ctx, z: zz } = P;
  const { fmtD } = ctx;
  T.rueck = { week: null }; // null: die laufende Woche (nach „Tag beginnt um“), bis jemand blättert
  const heute = () => P.heute();
  const woche = () => T.rueck.week || zz.weekStart(heute());
  const step = (n) => { const w = zz.addDays(woche(), 7 * n); T.rueck.week = w === zz.weekStart(heute()) ? null : w; P.top().dataset.sig = ""; P.render(); };

  P.views.rueckSig = () => woche();
  P.views.rueckTop = (top) => {
    const w = woche(), thisWeek = w === zz.weekStart(heute());
    top.append(
      h("button", { type: "button", class: "btn sm", id: "rb-now", disabled: thisWeek, onclick: () => { T.rueck.week = null; P.top().dataset.sig = ""; P.render(); } }, "Diese Woche"),
      h("button", { type: "button", class: "ib", id: "rb-prev", "aria-label": "Vorige Woche", title: "Vorige Woche", onclick: () => step(-1) }, ico("left", 20)),
      h("button", { type: "button", class: "ib", id: "rb-next", "aria-label": "Nächste Woche", title: "Nächste Woche", disabled: thisWeek, onclick: () => step(1) }, ico("right", 20)));
  };
  P.views.rueckTitle = () => {
    const w = woche();
    return `KW ${zz.isoWeek(w)} · ${fmtD(w, { day: "numeric", month: "short" })} – ${fmtD(zz.addDays(w, 6), { day: "numeric", month: "short", year: "numeric" })}`;
  };

  P.views.rueck = (body) => {
    const plans = P.plans();
    const active = P.activePlans().map((p) => p.id);
    const r = weekReview(P.cards(), plans, { week: woche(), now: Date.now(), activeIds: active, dayStart: P.settings().dayStart || 0 });
    const pl = (id) => P.plan(id);
    const color = (id) => pl(id)?.color || "var(--mute)";
    const name = (id) => pl(id)?.name || "Ohne Plan";
    const box = h("div", { class: "rb", id: "rb" });

    // Kennzahlen
    const diff = r.total - r.avg4;
    const stat = (id, big, label, sub) => h("div", { class: "rb-stat", id }, h("b", { text: big }), h("span", { text: label }), sub ? h("small", { text: sub }) : null);
    const pastBlocks = r.kept + r.missed;
    box.append(h("div", { class: "rb-stats" },
      stat("rb-total", hours(r.total) + " Std.", "erfasst", r.avg4 || r.total ? `${diff >= 0 ? "+" : "−"}${hours(Math.abs(diff))} Std. zum Vier-Wochen-Schnitt` : ""),
      stat("rb-avg", hours(r.avg4) + " Std.", "Schnitt der vier Wochen davor"),
      stat("rb-active", r.total ? Math.round(r.activeShare * 100) + " %" : "–", "in aktiven Plänen", r.total ? `${hours(r.activeMin)} von ${hours(r.total)} Std.` : ""),
      stat("rb-blocks", pastBlocks ? `${r.kept} von ${pastBlocks}` : "–", "Zeitblöcke eingehalten", r.blocks.length - pastBlocks ? `${r.blocks.length - pastBlocks} stehen noch an` : ""),
      stat("rb-done", String(r.doneCards.length), r.doneCards.length === 1 ? "Karte erledigt" : "Karten erledigt", r.doneAvg4 || r.doneCards.length ? `Schnitt der vier Wochen davor: ${String(Math.round(r.doneAvg4 * 10) / 10).replace(".", ",")}` : "")));

    // Balken je Tag, gestapelt nach Plan; die gestrichelte Linie ist der Tagesschnitt der vier Wochen davor
    const perDay = r.avg4 / 7;
    const top = Math.max(60, ...r.days.map((d) => d.min), perDay);
    const bars = h("div", { class: "rb-days", role: "list", "aria-label": "Erfasste Stunden je Tag" });
    for (const d of r.days) {
      const label = `${fmtD(d.key, { weekday: "long" })}: ${hours(d.min)} Std.` + (d.parts.length ? " (" + d.parts.map((p) => `${name(p.plan)} ${hours(p.min)}`).join(", ") + ")" : "");
      bars.append(h("div", { class: "rb-day" + (d.key === heute() ? " today" : "") + (d.key > heute() ? " future" : ""), role: "listitem", title: label, "aria-label": label, data: { k: d.key } },
        h("span", { class: "rb-v", text: d.min ? hours(d.min) : "" }),
        h("div", { class: "rb-col" }, h("div", { class: "rb-stack", style: { height: `${(d.min / top) * 100}%` } },
          d.parts.map((p) => h("i", { style: { "flex-grow": String(p.min), background: color(p.plan) } }))),
          perDay ? h("hr", { class: "rb-avgline", style: { bottom: `${(perDay / top) * 100}%` } }) : null),
        h("span", { class: "rb-d", text: fmtD(d.key, { weekday: "short" }) })));
    }
    box.append(h("section", { class: "rb-card" }, h("h3", {}, "Stunden je Tag", perDay ? h("small", { text: `Linie: Tagesschnitt der vier Wochen davor (${hours(perDay)} Std.)` }) : null), bars));

    // Stunden und erledigte Karten je Plan
    const maxMin = Math.max(1, ...r.plans.map((x) => Math.max(x.min, x.avg4)));
    const rows = r.plans.map((x) => h("tr", { data: { plan: x.id } },
      h("td", { class: "rb-pn" }, h("i", { class: "pdot", style: { "--c": color(x.id) } }), h("span", { text: name(x.id) }), active.includes(x.id) ? h("span", { class: "rb-act", text: "aktiv" }) : null),
      h("td", { class: "rb-bar" }, h("span", { class: "rb-track" }, h("i", { style: { width: `${(x.min / maxMin) * 100}%`, background: color(x.id) } }),
        x.avg4 ? h("b", { class: "rb-mark", title: `Schnitt ${hours(x.avg4)} Std.`, style: { left: `${(x.avg4 / maxMin) * 100}%` } }) : null)),
      h("td", { class: "rb-n", text: hours(x.min) }),
      h("td", { class: "rb-n mute", text: hours(x.avg4) }),
      h("td", { class: "rb-n", text: String(x.done) })));
    box.append(h("section", { class: "rb-card" }, h("h3", { text: "Je Plan" }),
      rows.length ? h("table", { class: "rb-tab", id: "rb-plans" },
        h("thead", {}, h("tr", {}, h("th", { text: "Plan" }), h("th", { class: "rb-bar" }, h("span", { class: "sr", text: "Balken" })), h("th", { class: "rb-n", text: "Std." }), h("th", { class: "rb-n", text: "Schnitt" }), h("th", { class: "rb-n", text: "Erledigt" }))),
        h("tbody", {}, rows))
        : h("p", { class: "m-empty", text: "In dieser Woche ist noch keine Zeit erfasst und keine Karte erledigt." })));

    // Zeitblöcke der Woche
    box.append(h("section", { class: "rb-card" }, h("h3", { text: "Zeitblöcke" }),
      r.blocks.length ? h("ul", { class: "rb-blocks", id: "rb-blocklist" }, r.blocks.map((b) => {
        const [txt, cls] = STATE[b.state];
        return h("li", { data: { card: b.id, state: b.state } },
          h("span", { class: "rb-when", text: `${fmtD(zz.dayKey(b.startMs), { weekday: "short", day: "numeric", month: "numeric" })} ${zz.hhmm(b.startMs)}–${zz.hhmm(b.endMs)}` }),
          h("i", { class: "pdot", style: { "--c": color(b.plan) } }),
          h("button", { type: "button", class: "linkbtn rb-t", title: "Karte öffnen", onclick: () => P.openCard(b.id), text: b.title }),
          h("span", { class: "rb-st " + cls, text: txt }));
      }))
        : h("p", { class: "m-empty", text: "Keine Zeitblöcke in dieser Woche." })));

    // Erledigte Karten der Woche
    if (r.doneCards.length) {
      const MAX = 8, alle = T.rueck.alle === r.week;
      box.append(h("section", { class: "rb-card" }, h("h3", { text: "Erledigt" }),
        h("ul", { class: "rb-blocks", id: "rb-donelist" }, r.doneCards.slice(0, alle ? undefined : MAX).map((c) => h("li", { data: { card: c.id } },
          h("span", { class: "rb-when", text: `${fmtD(zz.dayKey(c.doneAt), { weekday: "short", day: "numeric", month: "numeric" })} ${zz.hhmm(c.doneAt)}` }),
          h("i", { class: "pdot", style: { "--c": color(c.plan) } }), h("button", { type: "button", class: "linkbtn rb-t", title: "Karte öffnen", onclick: () => P.openCard(c.id), text: c.title }), h("span", { class: "rb-st", text: name(c.plan) })))),
        r.doneCards.length > MAX ? h("button", { type: "button", class: "btn sm", id: "rb-done-alle", "aria-expanded": String(alle), onclick: () => { T.rueck.alle = alle ? null : r.week; P.renderBody(); } }, alle ? "Weniger zeigen" : `Alle ${r.doneCards.length} zeigen`) : null));
    }

    // Jahr: jede Spalte eine Woche, Klick öffnet sie
    const jahr = yearHeat(P.cards(), { heute: heute(), dayStart: P.settings().dayStart || 0 });
    let monat = "";
    box.append(h("section", { class: "rb-card rb-jahr" }, h("h3", {}, "Das Jahr", h("small", { text: `${jahr.total} ${jahr.total === 1 ? "Karte" : "Karten"} erledigt, an ${jahr.tage} ${jahr.tage === 1 ? "Tag" : "Tagen"}` })),
      h("div", { class: "rb-heat", id: "rb-heat", role: "group", "aria-label": "Erledigte Karten je Tag, eine Spalte je Woche", data: { sk: "rb-heat" } },
        jahr.weeks.map((w, i) => {
          const m = fmtD(w.week, { month: "short" }), neu = m !== monat && i < jahr.weeks.length - 2; if (m !== monat) monat = m;
          const n = w.days.reduce((s, d) => s + (d.n || 0), 0);
          return h("button", { type: "button", class: "rb-w" + (w.week === r.week ? " on" : ""), data: { w: w.week }, "aria-label": `KW ${zz.isoWeek(w.week)}, ab ${fmtD(w.week, { day: "numeric", month: "long", year: "numeric" })}: ${n} erledigt`, "aria-pressed": String(w.week === r.week),
            onclick: () => { T.rueck.week = w.week === zz.weekStart(heute()) ? null : w.week; P.top().dataset.sig = ""; P.render(); } },
          h("span", { class: "rb-m", text: neu ? m : "" }), w.days.map((d) => h("i", { class: d.n == null ? "leer" : "s" + d.stufe, title: d.n == null ? null : `${fmtD(d.key, { weekday: "short", day: "numeric", month: "long" })}: ${d.n} erledigt` })));
        })),
      h("p", { class: "rb-leg", "aria-hidden": "true" }, "weniger ", [0, 1, 2, 3, 4].map((s) => h("i", { class: "s" + s })), " mehr")));
    body.append(box);
  };
}
