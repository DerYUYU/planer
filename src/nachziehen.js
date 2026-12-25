// Verpasste Zeitblöcke nachziehen: vergangene Blöcke offener Karten finden und auf freie Zeit legen.
// Reine Funktionen, getestet in tests/nachziehen.test.mjs; Vorschau und Übernehmen stehen in meintag.js. Nie von selbst.
import * as p from "./planer.js";
import * as lb from "./logbuch.js";

const MIN = 6e4;

/**
 * Verpasste Blöcke offener Karten: [{id, cardId, calId, eventId, startMs, endMs, durMin, teil}], älteste zuerst.
 * Nicht dabei: Karten mit einem Block, der noch läuft oder kommt (schon neu geplant), Karten mit laufendem Timer
 * und Blöcke, in denen die Zeit schon gearbeitet wurde. War es ein Teil davon, bleibt nur der Rest (auf 15 Minuten gerundet).
 * blockOf(card): Hauptblock {startMs, endMs, calId, eventId} oder null; teil: Stelle in card.parts, sonst null.
 */
export function verpasst(cards, nowMs, blockOf = (c) => c.block) {
  const out = [];
  for (const c of cards) {
    if (!c || c.done || c.discarded || c.runningSince) continue;
    const ok = (b) => b && Number.isFinite(b.startMs) && b.endMs > b.startMs;
    // Teile zuerst: ist der Hauptblock derselbe Termin wie ein Teil, zählt die Stelle des Teils
    const alle = [...(Array.isArray(c.parts) ? c.parts : []).map((x, i) => [x, i]), [blockOf(c), null]].filter(([b]) => ok(b));
    if (!alle.length || alle.some(([b]) => b.endMs > nowMs)) continue;
    const da = new Set();
    for (const [b, teil] of alle) {
      if (!b.eventId || !b.calId || da.has(b.eventId)) continue;
      da.add(b.eventId);
      const rest = (b.endMs - b.startMs - lb.timeIn(c, b.startMs, b.endMs, nowMs)) / MIN;
      if (rest < 5) continue; // so gut wie ganz gearbeitet
      out.push({ id: `${c.id}#${b.eventId}`, cardId: c.id, calId: b.calId, eventId: b.eventId, startMs: b.startMs, endMs: b.endMs, durMin: Math.ceil(rest / 15) * 15, teil });
    }
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}

/**
 * Freie Plätze für verpasste Blöcke: Ergebnis {plan: [{id, startMs, endMs}], rest: [id]}. Es gelten dieselben Regeln wie beim
 * automatischen Einplanen (opt: dayKeys, nowMs, busy, blocks, workStart, workEnd, pause, maxDay, frames). Blöcke, die schon
 * länger waren als am Stück erlaubt, behalten ihre Länge und bekommen danach einen eigenen Platz.
 */
export function nachziehPlan(items, cardOf, opt) {
  const last = opt.dayKeys[opt.dayKeys.length - 1];
  const auf = (x) => { const c = cardOf(x.cardId) || {}; return { ...c, id: x.id, durMin: x.durMin, done: false, blocked: false, due: c.due && c.due <= last ? c.due : null }; };
  const grenze = p.AUTO.maxRunMin;
  const plan = [], rest = [];
  const runde = (xs, extra) => {
    if (!xs.length) return;
    const r = p.planDays({ ...opt, ...p.AUTO, ...extra, buffer: 0, split: false, needDur: true, tasks: xs.map(auf),
      busy: [...opt.busy, ...plan], blocks: [...(opt.blocks || []), ...plan] });
    plan.push(...r.plan.map((x) => ({ id: x.taskId, startMs: x.startMs, endMs: x.endMs }))); rest.push(...r.rest);
  };
  runde(items.filter((x) => x.durMin <= grenze), {});
  for (const x of items.filter((y) => y.durMin > grenze)) runde([x], { maxRunMin: x.durMin, maxDay: Math.max(opt.maxDay || 0, x.durMin) });
  return { plan: plan.sort((a, b) => a.startMs - b.startMs), rest };
}
