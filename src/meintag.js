// Mein Tag und Meine Aufgaben (Etappe 4) über alle Pläne, dazu „Automatisch einplanen“
// für heute, morgen oder einen Zeitraum aus dem Monatskalender.
// Geplant wird mit den Terminen, die für die Zieltage gezielt geladen werden,
// nicht mit dem, was der Kalender gerade zeigt (Befund 5).
import * as ts from "./tagstrahl.js";
import * as zb from "./zeitboard.js";
import * as lg from "./logbuch.js";
import * as pf from "./planfilter.js";
import { arbeitszeiten } from "./arbeit.js";
import { nachziehPlan, verpasst } from "./nachziehen.js";

export function initMine(P) {
  const { T, z, p, k, h, ico, select, popover, ask, durText, ctx } = P;
  const { S, fmtD, toast } = ctx;
  // T.day: {key, events, loading, error}; T.dayPlan: {keys, plan, rest, at, range, pool, freeMin}
  // T.range: {kind: heute|morgen|tage, from, to}, nur für diese Sitzung
  // „Heute“ in Mein Tag: mit Tagesgrenze aus den Einstellungen (Tag beginnt um …), Sitzungen nach Mitternacht zählen zum Vortag
  const dayStart = () => P.settings().dayStart || 0;
  const heute = () => P.heute();
  const range = () => p.resolveRange(T.range, heute());
  const short = (key) => fmtD(key, { day: "numeric", month: "short" });
  /** Zeitraum lesbar: „Heute“, „Morgen“, „Mo., 7. Dez.“, „7.–12. Dez.“ */
  const rangeText = (rg) => {
    if (rg.from === rg.to) return rg.from === heute() ? "Heute" : rg.from === z.addDays(heute(), 1) ? "Morgen" : fmtD(rg.from, { weekday: "short", day: "numeric", month: "short" });
    return rg.from.slice(0, 7) === rg.to.slice(0, 7) ? `${+rg.from.slice(8)}.–${short(rg.to)}` : `${short(rg.from)} – ${short(rg.to)}`;
  };
  const dayCount = (rg) => p.rangeKeys(rg.from, rg.to).length;
  /** Zeitraum wählen. Steht schon ein Vorschlag da, wird er für den neuen Zeitraum neu berechnet. */
  P.planFor = (r, now) => {
    const again = now || !!T.dayPlan;
    const replan = !!T.dayPlan?.replan;
    T.range = r;
    T.dayPlan = null; ctx.setPreview(null);
    if (again) P.planDayNow(replan); else P.render();
  };

  /** Termine von heute (und dem Planungszeitraum) gezielt laden. */
  let loadSeq = 0;
  P.loadDay = (force) => {
    if (!S.mcp || !ctx.isArea("planer") || T.route.kind !== "tag") return;
    const n = dayStart() ? 2 : 1; // mit späterer Tagesgrenze reicht der Tag in den nächsten Kalendertag
    const key = range().from; // der gezeigte Tag im Zeitstrahl
    if (!force && T.day.key === key && T.day.n === n && Date.now() - (T.day.at || 0) < 60000) return;
    const seq = ++loadSeq;
    T.day.loading = true;
    ctx.rangeEvents(key, n).then((r) => {
      if (seq !== loadSeq) return;
      T.day = { key, n, events: r.events, failed: r.failed, loading: false, at: Date.now() };
      P.render();
    }, () => { if (seq === loadSeq) { T.day = { key, n, events: [], failed: true, loading: false, at: Date.now() }; P.render(); } });
  };
  P.views.tagSig = () => JSON.stringify(range()) + (T.dayPlan ? "p" : "");

  P.views.tagTop = (top) => {
    const rg = range();
    const other = h("button", { type: "button", class: "tb" + (rg.kind === "tage" ? " on" : ""), id: "tag-other", "aria-haspopup": "dialog", "aria-pressed": String(rg.kind === "tage"),
      title: rg.kind === "tage" ? `Geplant wird ${rangeText(rg)} (${dayCount(rg)} ${dayCount(rg) === 1 ? "Tag" : "Tage"}). Klick wählt einen anderen Tag oder Zeitraum.` : "Einen anderen Tag oder Zeitraum wählen",
      onclick: () => pickDays(other) }, ico("cal", 16), rg.kind === "tage" ? rangeText(rg) : "Anderer Tag …");
    top.append(h("div", { class: "seg", role: "group", "aria-label": "Zeitraum zum Planen" },
      h("button", { type: "button", id: "tag-heute", "aria-pressed": String(rg.kind === "heute"), onclick: () => P.planFor({ kind: "heute" }) }, "Heute"),
      h("button", { type: "button", id: "tag-morgen", "aria-pressed": String(rg.kind === "morgen"), onclick: () => P.planFor({ kind: "morgen" }) }, "Morgen")),
    other,
    h("label", { class: "chk tag-nurtag", title: "„Automatisch einplanen“ setzt nur den Tag der Karte, ohne Kalenderblock und Uhrzeit" },
      h("input", { type: "checkbox", id: "tag-nurtag", checked: !!ctx.pref.planNurTag, onchange: (ev) => { ctx.pref.planNurTag = ev.target.checked; ctx.savePref(true); if (T.dayPlan) P.planFor(T.range || { kind: "heute" }, true); } }), "nur Tag"),
    h("button", { type: "button", class: "btn", id: "tag-focus", title: "Fokus: eine Karte nach der anderen (F)", onclick: () => P.openFocus() }, ico("play", 16), " Fokus"),
    h("button", { type: "button", class: "btn pri", id: "tag-plan", title: `Automatisch einplanen: ${rangeText(rg)} (P)`, onclick: () => P.planDayNow() }, ico("clock", 16), " Automatisch einplanen"));
  };

  /** Kleiner Monatskalender: erster Klick ein Tag, zweiter Klick auf einen späteren Tag der Bereich. */
  function pickDays(anchor) {
    const cur = range();
    let sel = cur.kind === "tage" ? { from: cur.from, to: cur.to } : null;
    let month = z.monthStart(sel?.from || heute());
    popover(anchor, (box, close) => {
      box.classList.add("rng-pop");
      const title = h("b", { class: "rng-m" });
      const grid = h("div", { class: "mgrid rng-cal", role: "grid", "aria-label": "Tage zum Planen" });
      const said = h("p", { class: "info rng-said", "aria-live": "polite" });
      const okBtn = h("button", { type: "button", class: "btn pri", id: "rng-ok", onclick: () => { close(); P.planFor({ kind: "tage", ...sel }, true); } }, "Planen");
      const draw = () => {
        title.textContent = fmtD(month, { month: "long", year: "numeric" });
        grid.textContent = "";
        for (const w of ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]) grid.append(h("span", { text: w }));
        const start = z.weekStart(month);
        for (let i = 0; i < 42; i++) {
          const key = z.addDays(start, i);
          const past = z.diffDays(heute(), key) < 0;
          const inSel = sel && z.diffDays(sel.from, key) >= 0 && z.diffDays(key, sel.to) >= 0;
          const end = sel && (key === sel.from || key === sel.to);
          grid.append(h("button", { type: "button", data: { k: key }, disabled: past,
            class: [key.slice(0, 7) !== month.slice(0, 7) ? "out" : "", inSel ? "inrange" : "", end ? "sel" : "", key === heute() ? "rng-today" : ""].join(" "),
            "aria-pressed": String(!!inSel), "aria-label": fmtD(key, { weekday: "long", day: "numeric", month: "long" }),
            onclick: () => { sel = p.pickRange(sel, key); draw(); } }, String(+key.slice(8))));
        }
        said.textContent = sel ? `${rangeText(sel)}${sel.from !== sel.to ? `, ${dayCount(sel)} Tage` : ""}. ${sel.from === sel.to ? "Ein späterer Tag macht daraus einen Zeitraum." : ""}` : "Tag wählen. Ein zweiter, späterer Tag wählt den Zeitraum bis dahin.";
        okBtn.disabled = !sel;
        prev.disabled = month <= z.monthStart(heute());
      };
      const step = (n) => h("button", { type: "button", class: "ib sm", id: n < 0 ? "rng-prev" : "rng-next", "aria-label": n < 0 ? "Voriger Monat" : "Nächster Monat",
        onclick: () => { month = z.addMonths(month, n); draw(); } }, ico(n < 0 ? "left" : "right", 18));
      const prev = step(-1);
      box.append(h("header", { class: "rng-head" }, prev, title, step(1)), grid, said, h("div", { class: "acts rng-acts" }, h("span", { class: "sp" }), h("button", { type: "button", class: "btn", onclick: () => { close(); anchor.focus(); } }, "Abbrechen"), okBtn));
      draw();
    }, { align: "right" });
  }

  // offene Karten, die (noch) keinen Block in der Zukunft haben
  const futureBlock = (c) => { const b = P.blockOf(c); return !!b && b.endMs > Date.now(); };
  const settings = () => P.settings();

  /** Vorschlag berechnen: offene Karten in die freien Lücken der nächsten Tage. */
  P.planDayNow = async (replan) => {
    if (ctx.pref.planNurTag && !replan) { planTagsOnly(); return; }
    if (!S.mcp) { toast("Keine Verbindung zu Google Kalender."); return; }
    const rg = range();
    const keys = p.rangeKeys(rg.from, rg.to);
    const n = keys.length;
    const st = settings();
    T.dayPlan = { busy: true, keys, range: rg };
    T.restOpen = false; T.restAll = false; T.nodurOpen = false; T.nodurAll = false;
    P.render();
    // Wochen-Kapazität: verbleibende Tage der Woche des ersten Planungstags; Termine dafür im selben Abruf mitladen
    const capKeys = k.capacityDays(rg.from, heute());
    const loadFrom = capKeys[0] && capKeys[0] < rg.from ? capKeys[0] : rg.from;
    const loadTo = capKeys.length && capKeys[capKeys.length - 1] > rg.to ? capKeys[capKeys.length - 1] : rg.to;
    let r;
    try { r = await ctx.rangeEvents(loadFrom, p.rangeKeys(loadFrom, loadTo).length); } catch { r = { events: [], failed: true }; }
    if (r.failed) { T.dayPlan = null; toast("Die Termine ließen sich nicht vollständig laden. Ohne sie wird nicht geplant."); P.render(); return; }
    // eigene Blöcke, die neu geplant werden dürfen, zählen nicht als belegt
    const movable = new Set();
    // nur Pläne mit „Automatisch einplanen“, ohne Spalten wie Erledigt oder Später
    const plans = new Map(P.plans().map((x) => [x.id, x]));
    const cards = P.cards().filter((c) => k.autoPlannable(c, plans.get(c.plan))).map((c) => {
      const b = P.blockOf(c);
      const later = b && b.startMs > Date.now() && !(c.parts || []).length;
      // nur Karten mit Dauer werden neu geplant; der Block einer Karte ohne Dauer bleibt und belegt seine Zeit
      if (replan && later && b.eventId && c.durMin > 0) movable.add(b.eventId);
      return { ...c, blocked: replan ? !!b && !later : futureBlock(c) };
    });
    const busy = P.belegt(r.events.filter((e) => !movable.has(e.id)), p.rangeKeys(loadFrom, loadTo));
    const dayFree = (key) => p.freeSlots({ dayKey: key, nowMs: Date.now(), busy, workStart: st.workStart, workEnd: st.workEnd })
      .reduce((s2, x) => s2 + (x.endMs - x.startMs) / 6e4, 0);
    const freeMin = keys.reduce((sum, key) => sum + dayFree(key), 0);
    const maxDay = st.autoMax || k.AUTO_MAX;
    const res = p.planDays({ dayKeys: keys, nowMs: Date.now(), busy, tasks: cards, blocks: p.busyFrom(r.events.filter((e) => !movable.has(e.id) && p.taskIdOf(e.raw))), workStart: st.workStart, workEnd: st.workEnd, defaultMin: st.defDur, buffer: st.buffer, frames: P.frames(), pause: st.pause || 0, split: !!st.split, minChunk: 30, needDur: true, maxDay, ...p.AUTO,
      tier: (t, key) => k.planTier(t, P.plans(), key) }); // Wichtigste, dann Zielarbeit-Pläne in Rangfolge
    const cap = capKeys.length ? { ...k.weekCapacity({ freeByDay: capKeys.map(dayFree), maxDay, plans: P.plans(), cards: P.cards(), dayKey: rg.from, ...P.wocheOpt() }), from: capKeys[0], days: capKeys.length } : null;
    T.dayPlan = { keys, plan: res.plan, rest: res.rest, noDur: res.noDur, at: Date.now(), replan: !!replan, range: rg, pool: cards.filter((c) => !c.blocked).length, freeMin, cap };
    T.day = { key: rg.from, n: 1, events: r.events.filter((e) => { const bd = z.planDayBounds(rg.from, dayStart()); return e.endMs > bd.startMs && e.startMs < bd.endMs; }), failed: false, loading: false, at: Date.now() };
    ctx.setPreview(res.plan.map((x) => ({ ...x, title: P.card(x.taskId)?.title || "" })));
    P.render();
  };
  // ---------- Verpasste Zeitblöcke nachziehen ----------
  P.verpasst = () => verpasst(P.cards(), Date.now(), P.blockOf);
  // nie zwei Läufe zugleich (Doppelklick): sonst gingen zwei Änderungen für denselben Block an den Kalender
  let zieht = false;
  P.nachziehen = async () => {
    if (zieht) return;
    zieht = true;
    try { await ziehe(); } finally { zieht = false; }
  };
  const ziehe = async () => {
    const xs = P.verpasst();
    if (!xs.length) { toast("Kein verpasster Zeitblock."); return; }
    if (!S.mcp) { toast("Keine Verbindung zu Google Kalender."); return; }
    const TAGE = 7, keys = p.rangeKeys(heute(), z.addDays(heute(), TAGE - 1)), st = settings();
    let r;
    try { r = await ctx.rangeEvents(keys[0], TAGE); } catch { r = { failed: true }; }
    if (r.failed) { toast("Die Termine ließen sich nicht vollständig laden. Ohne sie wird nichts verschoben."); return; }
    const at = Date.now(), alt = new Set(xs.map((x) => x.eventId));
    const events = r.events.filter((e) => !alt.has(e.id));
    const v = nachziehPlan(xs, P.card, { dayKeys: keys, nowMs: at, busy: P.belegt(events, keys), blocks: p.busyFrom(events.filter((e) => p.taskIdOf(e.raw))),
      workStart: st.workStart, workEnd: st.workEnd, frames: P.frames(), pause: st.pause || 0, maxDay: st.autoMax || k.AUTO_MAX });
    const von = new Map(xs.map((x) => [x.id, x]));
    const tag = (ms) => fmtD(z.dayKey(ms), { weekday: "short", day: "numeric", month: "numeric" });
    const wahl = await ask({ title: "Verpasste Blöcke nachziehen", ok: "Verschieben", build: (box) => {
      box.append(h("p", { class: "info", text: `Vorschlag für die nächsten ${TAGE} Tage. Verschoben werden nur die angehakten Blöcke, danach geht alles mit einem Rückgängig zurück.` }));
      const ul = h("ul", { class: "nz-l", id: "nz-liste" }, v.plan.map((x) => { const a = von.get(x.id), c = P.card(a.cardId);
        return h("li", {}, h("label", { class: "chk" }, h("input", { type: "checkbox", value: x.id, checked: true }), h("span", {}, h("b", { text: c?.title || "(Ohne Titel)" }), h("small", { text: `${tag(a.startMs)} ${z.hhmm(a.startMs)} → ${tag(x.startMs)} ${z.hhmm(x.startMs)} – ${z.hhmm(x.endMs)}` })))); }));
      box.append(ul);
      if (v.rest.length) box.append(h("p", { class: "info", id: "nz-rest", text: `Kein freier Platz für: ${v.rest.map((id) => P.card(von.get(id).cardId)?.title || "").join(", ")}` }));
      return () => { const ids = [...ul.querySelectorAll("input:checked")].map((n) => n.value); return ids.length ? ids : null; };
    } });
    if (!wahl) return;
    if (Date.now() - at > 10 * 6e4) { toast("Der Vorschlag war veraltet und wurde neu berechnet."); return ziehe(); }
    const fertig = [];
    let nicht = 0;
    for (const x of v.plan) if (wahl.includes(x.id)) {
      const a = von.get(x.id);
      if (await blockAuf(a, a, x)) fertig.push({ a, x }); else nicht++;
    }
    P.loadDay(true);
    const n = fertig.length;
    toast([n ? `${n} ${n === 1 ? "Block" : "Blöcke"} verschoben` : "", nicht ? `${nicht} nicht verschoben` : ""].filter(Boolean).join(", ") + ".", n ? async () => {
      let zurueck = 0;
      for (const { a, x } of fertig) if (await blockAuf(a, x, a)) zurueck++;
      P.loadDay(true);
      toast(zurueck === n ? "Zurückgelegt." : `${zurueck} von ${n} Blöcken zurückgelegt, die übrigen wurden inzwischen geändert.`);
    } : undefined);
  };
  /** Zeitblock a (Haupt- oder Teilblock einer Karte) von einer Zeit auf eine andere legen; nur, wenn er noch dort liegt. */
  async function blockAuf(a, von, nach) {
    const c = P.card(a.cardId), teil = a.teil != null;
    const cur = c && !c.done ? (teil ? (c.parts || []).find((y) => y.eventId === a.eventId) : P.blockOf(c)) : null;
    if (!cur || cur.eventId !== a.eventId || cur.startMs !== von.startMs) return false;
    const res = await ctx.write("update_event", { calendarId: a.calId, eventId: a.eventId, ...z.timedInput(nach.startMs, nach.endMs) }, null);
    if (!res) return false;
    const zeit = { startMs: nach.startMs, endMs: nach.endMs }, neu = P.card(a.cardId);
    if (!neu) return true;
    if (cur.e) ctx.moveLocalEvent(cur.e, nach.startMs, nach.endMs);
    if (teil) P.patchCard(neu.id, { parts: neu.parts.map((y) => (y.eventId === a.eventId ? { ...y, ...zeit } : y)) });
    else P.patchCard(neu.id, { block: { calId: a.calId, eventId: a.eventId, ...zeit, at: Date.now() } });
    return true;
  }
  /** „nur dem Tag zuweisen“: offene Karten ohne Uhrzeit auf die Tage verteilen, ohne Kalender. */
  function planTagsOnly() {
    const rg = range();
    const keys = p.rangeKeys(rg.from, rg.to);
    const st = settings();
    const plans = new Map(P.plans().map((x) => [x.id, x]));
    const cards = P.cards().filter((c) => k.autoPlannable(c, plans.get(c.plan))).map((c) => ({ ...c, blocked: futureBlock(c) }));
    const res = p.assignDays({ dayKeys: keys, tasks: cards, maxDay: st.autoMax || k.AUTO_MAX, defaultMin: st.defDur || 30 });
    T.restOpen = false; T.restAll = false;
    T.dayPlan = { tagOnly: true, keys, assign: res.assign, rest: res.rest, range: rg, pool: cards.filter((c) => !c.blocked).length, at: Date.now() };
    ctx.setPreview(null);
    P.render();
  }
  function applyTags() {
    const d = T.dayPlan;
    if (!d?.tagOnly) return;
    T.dayPlan = null;
    P.render();
    let n = 0;
    P.withUndo(() => `${n} ${n === 1 ? "Karte" : "Karten"} einem Tag zugewiesen`, () => { for (const x of d.assign) if (P.card(x.taskId) && P.patchCard(x.taskId, { myDay: x.dayKey })) n++; });
  }
  function tagPreviewBox() {
    const d = T.dayPlan;
    const sec = h("section", { class: "day-sec", id: "tag-nurtag-prev" }, h("h3", {}, "Vorschlag ohne Uhrzeit", h("small", { text: `${rangeText(d.range)} · ${d.assign.length} ${d.assign.length === 1 ? "Karte" : "Karten"}` })));
    if (!d.assign.length) sec.append(h("p", { class: "info", id: "tag-empty", text: !d.pool ? "Keine offene Karte zum Einplanen. Pläne ohne „Automatisch einplanen“ und Spalten wie Erledigt, Gelesen, Später, Irgendwann oder Ideen zählen nicht mit." : "Alle passenden Karten haben schon einen Tag, oder die Tage sind voll." }));
    for (const key of d.keys) {
      const xs = d.assign.filter((x) => x.dayKey === key);
      if (!xs.length) continue;
      const sum = xs.reduce((s, x) => s + x.min, 0);
      sec.append(h("p", { class: "info", style: { margin: "8px 0 2px", fontWeight: "600" }, text: `${key === heute() ? "Heute" : fmtD(key, { weekday: "long", day: "numeric", month: "short" })} · ${durText(sum)}` }),
        h("ul", { class: "tl" }, xs.map((x) => {
          const c = P.card(x.taskId);
          return h("li", { class: "prev card", style: { "--c": P.plan(c?.plan)?.color || "#33b679" }, onclick: () => P.openCard(x.taskId) },
            h("span", { class: "t", text: durText(x.min) }), h("i", { class: "dot" }), h("span", { class: "nm" }, c?.title || ""));
        })));
    }
    if (d.rest.length) sec.append(foldBox("rest", d.rest, (n) => (n === 1 ? "1 Karte passt nicht mehr" : `${n} Karten passen nicht mehr`)) || "");
    sec.append(h("p", { class: "info", text: "Nur der Tag wird gesetzt, kein Kalenderblock. Die Karten stehen an ihrem Tag unter „Für heute vorgemerkt“ und in Meine Aufgaben unter „Woche“." }),
      h("div", { class: "day-acts" },
        h("button", { type: "button", class: "btn", id: "tag-drop", onclick: dropPlan }, "Verwerfen"),
        h("button", { type: "button", class: "btn pri", id: "tag-apply", disabled: !d.assign.length, onclick: applyTags }, `Übernehmen (${d.assign.length})`)));
    return sec;
  }
  /** Karte als Wichtigste von heute setzen oder lösen (je Tag eine). */
  P.toggleTop = (id) => {
    const xs = k.toggleTop(P.cards(), id, heute());
    if (!xs.length) return;
    P.withUndo(() => (P.card(id)?.wichtig === heute() ? "Als Wichtigste für heute markiert." : "Nicht mehr die Wichtigste."), () => { for (const x of xs) P.patchCard(x.id, x.patch); });
  };
  function dropPlan() { T.dayPlan = null; ctx.setPreview(null); P.render(); }
  P.dropPlan = dropPlan;
  async function applyPlan() {
    const plan = T.dayPlan;
    // eine alte Vorschau nicht blind übernehmen (Befund 16)
    if (!plan?.plan || Date.now() - plan.at > 10 * 6e4) { toast("Der Vorschlag war veraltet und wurde neu berechnet."); await P.planDayNow(plan?.replan); return; }
    T.dayPlan = null; ctx.setPreview(null);
    P.render();
    let n = 0;
    for (const x of plan.plan) {
      const c = P.card(x.taskId);
      if (!c || c.done) continue;
      const dur = Math.round((x.endMs - x.startMs) / 6e4);
      if (x.part > 0) await P.addPart(c, x.startMs, x.endMs);
      else await P.createBlock(c, x.startMs, dur);
      n++;
    }
    if (n) toast(n === 1 ? "Ein Block eingeplant." : `${n} Blöcke eingeplant.`);
    P.loadDay(true);
  }

  // ---------- Mein Tag ----------
  // Links der Tag als Zeitstrahl, rechts „Jetzt dran“, „Als Nächstes“, Zahlen und die Listen ohne Uhrzeit.
  const PXMIN = 1.2; // Pixel je Minute im Zeitstrahl (72 je Stunde)
  let tlSeen = null; // Route und Tag des zuletzt gezeichneten Zeitstrahls: nur beim Öffnen zu „jetzt“ scrollen
  // große Uhr in „Jetzt dran“ jede Sekunde nachführen
  // an der eigenen Tagesgrenze (etwa 04:00) neu zeichnen; Mitternacht übernimmt schon app.js
  let shownDay = null;
  setInterval(() => { const d = heute(); if (shownDay && d !== shownDay && T.route?.kind === "tag") P.render(); shownDay = d; }, 30000);
  setInterval(() => { const now = Date.now(); for (const e of document.querySelectorAll(".hero-clock[data-since]")) { const t = k.clockText(now - Number(e.dataset.since)); if (e.textContent !== t) e.textContent = t; } }, 1000);
  const openOn = (id) => ({ onclick: (ev) => { if (!ev.target.closest("button, input, label")) P.openCard(id); }, onkeydown: (ev) => { if (ev.key === "Enter" && ev.target === ev.currentTarget) { ev.preventDefault(); P.openCard(id); } }, tabindex: "0", data: { id } });

  P.views.tag = (body) => {
    const rg = range();
    const dk = rg.from; // gezeigter Tag: heute, morgen oder der erste Tag des Zeitraums
    const isToday = dk === heute();
    if (T.day.key !== dk) P.loadDay(false);
    const now = Date.now();
    const { startMs: dayStartMs, endMs: dayEndMs } = z.planDayBounds(dk, dayStart());
    const all = P.cards();
    const open = all.filter((c) => !c.done);
    const plansById = new Map(P.plans().map((x) => [x.id, x]));
    const events = (T.day.key === dk ? T.day.events : ctx.allEvents()).filter((e) => e.endMs > dayStartMs && e.startMs < dayEndMs);
    const st = settings();
    const free = p.freeSlots({ dayKey: dk, nowMs: now, busy: P.belegt(events, [dk]), workStart: st.workStart, workEnd: st.workEnd });
    const freeMin = free.reduce((s, x) => s + (x.endMs - x.startMs) / 6e4, 0);

    // Einträge des Tages: Termine, Kartenblöcke und der Vorschlag
    const items = [], allDay = [];
    for (const e of events) {
      const id = p.taskIdOf(e.raw);
      const c = id ? P.card(id) : null;
      const x = { startMs: e.startMs, endMs: e.endMs, title: c?.title || e.title || "(Ohne Titel)", color: c ? P.plan(c.plan)?.color || "var(--acc)" : ctx.evColor(e), card: c, blk: !!id, done: !!c?.done };
      (e.allDay ? allDay : items).push(x);
    }
    for (const x of T.dayPlan?.plan || []) if (x.dayKey === dk) items.push({ startMs: x.startMs, endMs: x.endMs, title: P.card(x.taskId)?.title || "", color: "#33b679", prev: true, card: P.card(x.taskId) });
    for (const x of arbeitszeiten(P.arbeit(), [dk, z.addDays(dk, 1)])) if (x.endMs > dayStartMs && x.startMs < dayEndMs) items.push({ startMs: x.startMs, endMs: x.endMs, title: "Arbeit", color: "var(--mute)", arbeit: true });
    const cardBlocks = items.filter((x) => x.card && !x.prev).map((x) => ({ id: x.card.id, startMs: x.startMs, endMs: x.endMs, done: x.done }));
    const inLine = new Set(cardBlocks.filter((b) => !b.done).map((b) => b.id));

    // Filter-Chips: ausgeblendete Pläne fehlen in den Listen und in der Reihenfolge; der Zeitstrahl bleibt vollständig
    const shown = new Set(pf.filterCards(all, P.chipHidden("tag")).map((c) => c.id));
    const vis = (c) => shown.has(c.id);
    const queue = k.focusQueue(all, plansById, heute(), (c) => P.blockOf(c)).filter(vis);
    const box = h("div", { class: "day", data: { sk: "day-outer" } });
    const main = h("div", { class: "day-main", data: { sk: "day" } });
    const logs = lg.dayEntries(all, { fromMs: dayStartMs, toMs: dayEndMs, nowMs: now }).filter((x) => P.card(x.id));
    const tl = timeline({ dk, isToday, now, dayStartMs, dayEndMs, items, allDay, st, logs });
    box.append(main, tl);

    const chips = P.chipBar("tag");
    if (chips) main.append(chips);
    // Vorschlag oder Hinweis ganz oben rechts
    if (T.dayPlan?.tagOnly) main.append(tagPreviewBox());
    else if (T.dayPlan?.plan) main.append(previewBox());
    else if (T.dayPlan?.busy) main.append(h("p", { class: "info", text: "Termine werden geladen und der Vorschlag berechnet." }));
    else if (rg.kind === "heute" && !free.length && T.day.key === heute() && !T.day.loading) main.append(noTimeToday(st));

    // Jetzt dran
    const heroList = ts.heroQueue({ blocks: cardBlocks, runningId: k.runningCard(open)?.id || null, queueIds: queue.map((c) => c.id), nowMs: now, isToday, isOpen: (id) => !!P.card(id) && !P.card(id).done });
    const pick = ts.pickHero(heroList, T.heroSkip || []);
    if (pick.reset) T.heroSkip = [];
    main.append(hero(pick.item, heroList.length, cardBlocks, now));

    // Als Nächstes
    const nx = ts.nextUp({ blocks: cardBlocks, events: items.filter((x) => !x.card && !x.prev && !x.arbeit).map((x) => ({ ...x })), nowMs: isToday ? now : dayStartMs, excludeId: pick.item?.id || null });
    if (nx.length) main.append(h("section", { class: "day-next", id: "tag-next" }, h("h3", {}, "Als Nächstes"),
      h("ul", {}, nx.map((x) => {
        const c = x.kind === "block" ? P.card(x.id) : null;
        const color = c ? P.plan(c.plan)?.color || "var(--acc)" : x.color;
        return h("li", { class: c ? "card" : "", style: { "--c": color }, ...(c ? openOn(c.id) : {}) },
          h("span", { class: "t", text: z.hhmm(Math.max(x.startMs, dayStartMs)) }), h("i", { class: "pdot" }),
          h("span", { class: "nm", text: c?.title || x.title || "(Ohne Titel)" }), c ? P.timerBtn(c) : null);
      }))));

    // Zahlen: erledigt, frei, überfällig, Wochenziele
    const late = open.filter((c) => k.isLate(c, heute()) && vis(c)).sort(k.byOrder);
    const doneList = k.doneToday(all, heute(), dayStart()).filter(vis);
    const total = doneList.length + queue.length;
    const bar = (frac, color) => h("div", { class: "fact-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(frac * 100)), style: color ? { "--c": color } : null }, h("i", { style: { width: `${Math.round(frac * 100)}%` } }));
    const fact = (v, label, extra, cls = "") => h("div", { class: "fact " + cls }, h("b", { text: v }), h("span", { text: label }), extra || null);
    const goals = P.plans().map((x) => ({ plan: x, st: k.planGoalStatus(x, all, heute(), P.wocheOpt()) })).filter((x) => x.st);
    main.append(h("div", { class: "day-facts" },
      fact(`${doneList.length} / ${total}`, "heute erledigt", bar(total ? doneList.length / total : 0), "f-done"),
      fact(durText(Math.round(freeMin)), `${isToday ? "noch " : ""}frei bis ${z.minToHhmm(st.workEnd)}`, null, "f-free"),
      late.length ? fact(String(late.length), "überfällig", null, "bad") : null,
      goals.length ? goals.map(({ plan, st: g }) => fact(g.text, `${plan.name} · KW ${z.isoWeek(heute())}`, bar(g.frac, plan.color), "wgoal" + (g.reached ? " ok" : ""))) : null));

    // Listen ohne Uhrzeit; Karten mit Block im Zeitstrahl stehen dort und nicht noch einmal hier
    const lists = h("div", { class: "day-lists" });
    const notInLine = (c) => !inLine.has(c.id) && vis(c);
    const today = open.filter((c) => c.due === heute());
    const mine = open.filter((c) => c.myDay === heute() && c.due !== heute() && !k.isLate(c, heute()));
    // Unerledigtes von gestern: Block ist vorbei, Karte noch offen
    // dazu Karten, deren geplanter Tag (myDay) vorbei ist: sie rücken von selbst hierher
    const missed = open.filter((c) => { const b = P.blockOf(c); return ((b && b.endMs <= now && z.diffDays(z.planDayKey(b.startMs, dayStart()), heute()) > 0) || zb.carriedOver(c, heute())) && c.myDay !== heute() && !late.includes(c) && !today.includes(c); });
    // die Wichtigste des Tages ganz oben, auch wenn sie schon einen Block im Zeitstrahl hat
    const top = k.topCard(open, heute());
    if (top) lists.append(h("section", { class: "day-sec day-top", id: "tag-wichtigste" },
      h("h3", {}, ico("flag", 16), " Wichtigste heute"),
      h("ul", { class: "mlist" }, row(top, { myDay: true }))));
    const list = (title, cards, cls, hint, extra) => {
      cards = cards.filter((c) => notInLine(c) && c !== top);
      if (!cards.length) return;
      lists.append(h("section", { class: "day-sec" }, h("h3", { class: cls }, title, h("small", { text: String(cards.length) }), extra ? extra(cards) : null), hint ? h("p", { class: "info", text: hint }) : null,
        h("ul", { class: "mlist" }, cards.map((c) => row(c, { myDay: true })))));
    };
    // verpasste Zeitblöcke: nur anbieten, verschoben wird erst nach der Vorschau
    const nv = P.verpasst().length;
    if (nv && isToday) lists.append(h("section", { class: "day-sec day-verpasst", id: "tag-verpasst" }, h("p", { class: "info", text: `${nv === 1 ? "Ein vergangener Zeitblock ist" : `${nv} vergangene Zeitblöcke sind`} noch offen.` }),
      h("button", { type: "button", class: "btn sm", id: "tag-nachziehen", title: "Vorschau: auf freie Zeit der nächsten Tage legen", onclick: () => P.nachziehen() }, "Nachziehen …")));
    list("Überfällig", late, "late");
    list("Heute fällig", today);
    // Karten aus Plänen ohne „Zählt als Zielarbeit“ eingeklappt darunter; überfällig und heute fällig bleiben oben
    const mineSplit = k.splitSonstiges(mine, plansById, heute());
    const missedSplit = k.splitSonstiges(missed, plansById, heute());
    const sonstiges = [...missedSplit.sonstiges, ...mineSplit.sonstiges].filter((c) => notInLine(c) && c !== top);
    list("Von gestern offen", missedSplit.oben, "", "Block oder geplanter Tag ist vorbei, die Karte noch offen. „Automatisch einplanen“ schlägt sie wieder vor.", (cards) => allToToday(cards));
    list("Für heute vorgemerkt", mineSplit.oben);
    if (sonstiges.length) {
      const on = !!ctx.pref.sonstigesOffen;
      lists.append(h("section", { class: "day-sec day-more" },
        h("h3", {}, h("button", { type: "button", class: "btn", id: "tag-sonstiges", "aria-expanded": String(on),
          onclick: () => { ctx.pref.sonstigesOffen = !on; ctx.savePref(true); P.render(); } }, ico(on ? "down" : "right", 16), ` Sonstiges (${sonstiges.length})`)),
        on ? h("ul", { class: "mlist" }, sonstiges.map((c) => row(c, { myDay: true }))) : null));
    }
    if (doneList.length) {
      const on = !!ctx.pref.erledigtOffen;
      lists.append(h("section", { class: "day-sec day-more day-done", id: "tag-erledigt" },
        h("h3", {}, h("button", { type: "button", class: "btn", id: "tag-erledigt-toggle", "aria-expanded": String(on),
          onclick: () => { ctx.pref.erledigtOffen = !on; ctx.savePref(true); P.render(); } }, ico(on ? "down" : "right", 16), ` Heute erledigt (${doneList.length})`)),
        on ? h("ul", { class: "mlist done-l" }, doneList.map((c) => {
          const pl = P.plan(c.plan);
          return h("li", { class: "mrow done dn-row", tabindex: "0", data: { id: c.id }, onclick: (ev) => { if (!ev.target.closest("button, input, label")) P.openCard(c.id); } },
            P.checkBtn(c),
            h("span", { class: "kt", text: c.title || "(Ohne Titel)" }),
            h("span", { class: "where", title: pl?.name || "" }, h("i", { class: "pdot", style: { "--c": pl?.color || "var(--acc)" } }), `${z.hhmm(c.doneAt)}${pl ? " · " + pl.name : ""}`));
        })) : null));
    }
    if (!lists.children.length && !pick.item) lists.append(h("p", { class: "m-empty", text: "Für heute ist nichts fällig. Karten mit dem Sonnensymbol in Meine Aufgaben merkst du für heute vor." }));
    if (!T.dayPlan) lists.append(h("div", { class: "day-acts" },
      h("button", { type: "button", class: "btn", id: "tag-replan", title: "Eigene Blöcke ab jetzt neu verteilen, etwa nach einem neuen Termin", onclick: () => P.planDayNow(true) }, "Neu planen")));
    main.append(lists);
    body.append(box);

    // beim Öffnen (neue Route oder anderer Tag) den Zeitstrahl so scrollen, dass „jetzt“ sichtbar ist
    const fresh = !tlSeen || tlSeen.route !== T.route || tlSeen.dk !== dk;
    tlSeen = { route: T.route, dk };
    const nowLine = tl.querySelector(".tg-now");
    if (fresh) requestAnimationFrame(() => {
      if (!tl.isConnected || tl.scrollHeight <= tl.clientHeight) return;
      tl.scrollTop = nowLine ? Math.max(0, nowLine.offsetTop - tl.clientHeight / 3) : 0;
    });
  };

  /** Knopf „Alle auf heute“: setzt den Plantag aller Karten der Liste auf heute, mit Rückgängig. */
  function allToToday(cards) {
    return h("button", { type: "button", class: "btn sm day-h-act", id: "tag-alle-heute", title: "Alle diese Karten für heute vormerken", onclick: () => {
      P.withUndo(`${cards.length} ${cards.length === 1 ? "Karte" : "Karten"} auf heute`, () => { for (const c of cards) P.patchCard(c.id, { myDay: heute() }); });
    } }, "Alle auf heute");
  }

  /** Der Tag als Spalte: ganztägige Termine als Pillen, Stundenraster, Blöcke nach Dauer, freie Lücken, Jetzt-Linie. */
  function timeline({ dk, isToday, now, dayStartMs, dayEndMs, items, allDay, st, logs = [] }) {
    const workStartMs = z.wallToMs(dk, st.workStart), workEndMs = z.wallToMs(dk, st.workEnd);
    const { fromMs, toMs } = ts.dayWindow([...items, ...logs.map((x) => ({ startMs: x.start, endMs: x.end }))], { dayStartMs, dayEndMs, workStartMs, workEndMs });
    const px = (ms) => Math.round((ms - fromMs) / 6e4 * PXMIN);
    const grid = h("div", { class: "tg-grid lg-on", style: { height: `${px(toMs)}px` } });
    grid.append(logLane({ logs, fromMs, toMs, px, now, past: isToday ? now : dk < heute() ? toMs : fromMs }));
    for (const m of ts.hourMarks(fromMs, toMs, dayStartMs)) grid.append(h("span", { class: "tg-h", style: { top: `${px(m)}px` }, text: z.hhmm(m) }), h("i", { class: "tg-hl", style: { top: `${px(m)}px` } }));
    const gapFrom = Math.max(fromMs, workStartMs, isToday ? now : -Infinity), gapTo = Math.min(toMs, workEndMs);
    if (gapTo > gapFrom) for (const g of ts.freeGaps(items, { fromMs: gapFrom, toMs: gapTo })) {
      grid.append(h("div", { class: "tg-free", style: { top: `${px(g.startMs)}px`, height: `${px(g.endMs) - px(g.startMs)}px` }, text: ts.gapLabel(g.min) }));
    }
    for (const x of ts.layoutDay(items, { fromMs, toMs, pxPerMin: PXMIN })) {
      const tall = x.height >= 34;
      const when = `${z.hhmm(x.startMs)} – ${z.hhmm(x.endMs)}`;
      grid.append(h("div", { class: ["tg-blk", x.card ? "card" : "", x.blk ? "blk" : "", x.prev ? "prev" : "", x.arbeit ? "arb" : "", x.done ? "done" : "", x.endMs <= now ? "past" : "", tall ? "" : "short"].join(" "),
        style: { "--c": x.color, top: `${x.top}px`, height: `${x.height - 2}px`, left: `calc(${x.lane} * (100% - var(--lg, 0px)) / ${x.lanes})`, width: `calc((100% - var(--lg, 0px)) / ${x.lanes} - 2px)` },
        title: `${x.title} · ${when}${x.prev ? " · Vorschlag" : ""}`, ...(x.card ? openOn(x.card.id) : {}) },
      h("span", { class: "nm" }, x.title, x.prev ? h("small", { text: "Vorschlag" }) : null), tall ? h("span", { class: "tm", text: when }) : null));
    }
    if (isToday && now >= fromMs && now <= toMs) grid.append(h("div", { class: "tg-now", style: { top: `${px(now)}px` }, title: `jetzt ${z.hhmm(now)}` }));
    const head = isToday ? "Heute" : dk === z.addDays(heute(), 1) ? "Morgen" : fmtD(dk, { weekday: "long", day: "numeric", month: "short" });
    return h("section", { class: "day-tl", id: "tag-zeitstrahl", "aria-label": `Zeitstrahl ${head}`, data: { sk: "day-tl" } },
      h("h3", {}, head, h("small", { text: T.day.loading ? "lädt" : T.day.failed ? "nicht alle Kalender geladen" : "" })),
      allDay.length ? h("div", { class: "tg-allday" }, allDay.map((x) => h("span", { class: "tg-pill" + (x.card ? " card" : ""), style: { "--c": x.color }, title: x.title, ...(x.card ? openOn(x.card.id) : {}) }, h("i", { class: "pdot" }), x.title))) : null,
      grid);
  }

  // ---------- Logbuch: erfasste Zeit als schmale Spur rechts im Zeitstrahl ----------
  // Regeln: Pausen unter 10 Min. verschmelzen, Einträge nur in der Vergangenheit, vergessene Arbeit per Ziehen
  // nachtragen (mit Kartensuche), Rechtsklick „Anderer Karte zuweisen“, vergessenen Timer kürzen. Alles mit Rückgängig.
  const logToast = (msg, before) => toast(msg, () => { for (const [id, pt] of before) P.patchCard(id, pt); });
  const snapshot = (...ids) => ids.map((id) => [id, { timeLog: P.card(id)?.timeLog || [], runningSince: P.card(id)?.runningSince || null }]);
  const logApply = (patches, msg) => { const before = snapshot(...patches.map((x) => x.id)); for (const x of patches) P.patchCard(x.id, x.patch); logToast(msg, before); };
  const spanText = (a, b) => `${z.hhmm(a)} – ${z.hhmm(b)} · ${durText(Math.max(1, Math.round((b - a) / 6e4)))}`;

  /** Kartensuche im Aufklappfeld: Tippen filtert, Enter oder Klick wählt. */
  function pickCard(anchor, title, onPick, { exclude = null, onClose = null } = {}) {
    let picked = false;
    popover(anchor, (box, close) => {
      box.classList.add("lg-pick");
      const list = h("div", { class: "lg-hits", id: "lg-treffer", role: "listbox" });
      const hits = (q) => {
        const s = q.trim().toLowerCase();
        return P.cards().filter((c) => c.id !== exclude && (!s || (c.title || "").toLowerCase().includes(s)))
          .sort((a, b) => a.done - b.done || (b.myDay === heute()) - (a.myDay === heute()) || k.byOrder(a, b)).slice(0, 8);
      };
      const choose = (c) => { picked = true; close(); onPick(c); };
      const draw = () => {
        list.textContent = "";
        const xs = hits(input.value);
        for (const c of xs) list.append(h("button", { type: "button", class: "pop-item", role: "option", data: { id: c.id }, onclick: () => choose(c) },
          h("i", { class: "pdot", style: { "--c": P.plan(c.plan)?.color || "var(--acc)" } }), h("span", { text: c.title || "(Ohne Titel)" }), c.done ? h("small", { text: "erledigt" }) : null));
        if (!xs.length) list.append(h("p", { class: "info", text: "Keine Karte gefunden." }));
      };
      const input = h("input", { type: "search", id: "lg-such", placeholder: "Karte suchen …", "aria-label": "Karte suchen", autocomplete: "off", autofocus: true,
        oninput: draw, onkeydown: (ev) => { if (ev.key === "Enter") { ev.preventDefault(); const c = hits(input.value)[0]; if (c) choose(c); } } });
      box.append(h("b", { class: "lg-pick-t", text: title }), input, list);
      draw();
    }, { onClose: () => { if (!picked) onClose?.(); } });
  }

  function logLane({ logs, fromMs, toMs, px, now, past }) {
    const lane = h("div", { class: "tg-log", id: "tag-logbuch", "aria-label": "Logbuch: erfasste Zeit",
      title: "Logbuch: erfasste Zeit. In der Vergangenheit ziehen trägt vergessene Arbeit nach." }, h("span", { class: "lg-head", text: "Logbuch" }));
    if (past < toMs) lane.append(h("i", { class: "lg-future", style: { top: `${px(Math.max(past, fromMs))}px` }, title: "Nur die Vergangenheit lässt sich nachtragen" }));
    for (const x of logs) {
      const c = P.card(x.id);
      const top = px(Math.max(x.start, fromMs)), hgt = Math.max(6, px(Math.min(x.end, toMs)) - top);
      lane.append(h("div", { class: "lg-blk" + (x.running ? " run" : ""), tabindex: "0", data: { id: x.id, i: String(x.i) }, style: { "--c": P.plan(c.plan)?.color || "var(--acc)", top: `${top}px`, height: `${hgt}px` },
        title: `${c.title || "(Ohne Titel)"} · ${spanText(x.start, x.end)}${x.running ? " · läuft" : ""}\nZiehen verschiebt, unterer Rand ändert das Ende, Rechtsklick: Anderer Karte zuweisen`,
        onkeydown: (ev) => { if (ev.key === "Enter") P.openCard(x.id); } },
      hgt >= 18 ? h("span", { class: "nm", text: c.title || "(Ohne Titel)" }) : null, h("i", { class: "lg-end", "aria-hidden": "true" })));
    }
    const msAt = (y) => fromMs + (y - lane.getBoundingClientRect().top) / PXMIN * 6e4;
    lane.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      const blk = ev.target.closest(".lg-blk");
      const mode = ev.target.closest(".lg-end") ? "end" : blk ? "move" : "new";
      const t0 = msAt(ev.clientY), y0 = ev.clientY;
      if (mode === "new" && t0 >= Math.min(past, Date.now())) return;
      ev.preventDefault();
      const x = blk && logs.find((l) => l.id === blk.dataset.id && String(l.i) === blk.dataset.i);
      const top0 = blk ? parseFloat(blk.style.top) : 0, h0 = blk ? parseFloat(blk.style.height) : 0;
      const ghost = mode === "new" ? h("div", { class: "lg-blk ghost", style: { top: `${px(t0)}px`, height: "6px" } }) : null;
      if (ghost) lane.append(ghost);
      lane.setPointerCapture(ev.pointerId);
      const limit = Math.min(Date.now(), toMs), limitPx = px(limit);
      const onMove = (e2) => {
        const dy = e2.clientY - y0;
        if (mode === "move" && !x.running) blk.style.top = `${Math.min(top0 + dy, limitPx - h0)}px`;
        else if (mode === "end") blk.style.height = `${Math.max(6, Math.min(h0 + dy, limitPx - top0))}px`;
        else if (ghost) { const a = Math.min(e2.clientY, y0), b = Math.max(e2.clientY, y0); const ta = msAt(a), tb = Math.min(msAt(b), limit);
          ghost.style.top = `${px(ta)}px`; ghost.style.height = `${Math.max(6, px(tb) - px(ta))}px`; ghost.textContent = tb > ta ? spanText(lg.snapMs(ta), lg.snapMs(tb)) : ""; }
      };
      const onUp = (e2) => {
        lane.removeEventListener("pointermove", onMove); lane.removeEventListener("pointerup", onUp); lane.removeEventListener("pointercancel", onUp);
        const dy = e2.clientY - y0, nowMs = Date.now();
        if (e2.type === "pointercancel") { ghost?.remove(); P.renderBody(); return; }
        if (mode !== "new" && Math.abs(dy) < 4) { P.renderBody(); P.openCard(x.id); return; }
        if (mode === "new") {
          let a = lg.snapMs(Math.min(t0, msAt(e2.clientY))), b = lg.snapMs(Math.max(t0, msAt(e2.clientY)));
          if (b - a < 15 * 6e4) b = a + 30 * 6e4; // ein Klick trägt eine halbe Stunde nach
          const r = lg.clampPast(a, Math.min(b, limit), nowMs);
          ghost.style.top = `${px(r.start)}px`; ghost.style.height = `${px(r.end) - px(r.start)}px`; ghost.textContent = spanText(r.start, r.end);
          pickCard(ghost, `Nachtragen ${spanText(r.start, r.end)}`, (c) => {
            logApply([{ id: c.id, patch: { timeLog: lg.addEntry(P.card(c.id).timeLog, r.start, r.end, Date.now()) } }], `Nachgetragen: ${durText(Math.round((r.end - r.start) / 6e4))} · ${c.title || "(Ohne Titel)"}`);
          }, { onClose: () => ghost.remove() });
          return;
        }
        const c = P.card(x.id), dMs = lg.snapMs(dy / PXMIN * 6e4);
        if (!c || !dMs) { P.renderBody(); return; }
        if (mode === "end" && x.running) logApply([{ id: c.id, patch: lg.shortenRunning(c, lg.snapMs(x.end + dMs), nowMs) }], "Timer gekürzt und gestoppt");
        else if (mode === "end") logApply([{ id: c.id, patch: { timeLog: lg.setEntryEnd(c.timeLog, x.i, x.end + dMs, nowMs) } }], "Ende geändert");
        else if (!x.running) logApply([{ id: c.id, patch: { timeLog: lg.moveEntry(c.timeLog, x.i, dMs, nowMs) } }], "Eintrag verschoben");
        else P.renderBody();
      };
      lane.addEventListener("pointermove", onMove); lane.addEventListener("pointerup", onUp); lane.addEventListener("pointercancel", onUp);
    });
    return lane;
  }

  /** Rechtsklick auf einen Logbuch-Eintrag (über menuAt in board.js). */
  P.logMenu = (el) => {
    const c = P.card(el.dataset.id), i = Number(el.dataset.i), running = i < 0;
    if (!c) return null;
    const anchor = () => (el.isConnected ? el : document.getElementById("tag-logbuch") || document.body);
    const moveTo = (to) => {
      if (running) {
        if (to.done) { toast("Eine erledigte Karte bekommt keinen laufenden Timer."); return; }
        logApply([{ id: c.id, patch: { runningSince: null } }, { id: to.id, patch: { runningSince: c.runningSince } }], `Timer läuft jetzt für „${to.title || "(Ohne Titel)"}“`);
      } else logApply(lg.reassign(P.card(c.id), i, P.card(to.id)), `Zugewiesen: ${to.title || "(Ohne Titel)"}`);
    };
    return [
      { titel: "Anderer Karte zuweisen …", symbol: "karte", ausfuehren: () => pickCard(anchor(), "Eintrag zuweisen an", moveTo, { exclude: c.id }) },
      { titel: "Karte öffnen", symbol: "bearbeiten", ausfuehren: () => P.openCard(c.id) },
      "-",
      running ? { titel: "Timer stoppen", symbol: "uhr", ausfuehren: () => P.toggleTimer(c.id) }
        : { titel: "Eintrag löschen", symbol: "loeschen", gefahr: true, ausfuehren: () => logApply([{ id: c.id, patch: { timeLog: lg.takeEntry(c.timeLog, i).log } }], "Eintrag gelöscht") },
    ];
  };

  /** „Jetzt dran“: eine Karte groß mit Uhr, Start/Stopp, Fertig und Später. */
  function hero(item, n, cardBlocks, now) {
    const c = item && P.card(item.id);
    if (!c) return h("section", { class: "day-hero calm", id: "tag-hero" }, h("p", { text: "Für heute ist alles erledigt." }));
    const pl = P.plan(c.plan);
    const b = cardBlocks.filter((x) => x.id === c.id && !x.done && x.endMs > now).sort((a, b2) => a.startMs - b2.startMs)[0];
    const ab = b && b.startMs > now ? ` · ab ${z.hhmm(b.startMs)}` : "";
    const kopf = item.kind === "jetzt" ? `Jetzt dran · bis ${z.hhmm(item.untilMs)}` : item.kind === "laeuft" ? "Jetzt dran · Timer läuft" : item.kind === "first" ? "Als Erstes" + ab : "Als Nächstes" + ab;
    const run = k.runningCard([c]) ? c.runningSince : null;
    const prio = k.PRIOS[c.prio] || "";
    const fg = run ? lg.forgotten(c, now) : null; // Timer läuft verdächtig lange
    return h("section", { class: "day-hero" + (run ? " run" : ""), id: "tag-hero", style: { "--c": pl?.color || "var(--acc)" }, data: { id: c.id } },
      fg ? h("div", { class: "hero-warn", id: "tag-hero-vergessen", role: "status" },
        h("span", { text: `Der Timer läuft seit ${durText(fg.min)}. Vergessen?` }),
        h("button", { type: "button", class: "btn", id: "tag-hero-kuerzen", title: "Den Lauf beim geplanten Ende stoppen. Genauer: im Logbuch den unteren Rand ziehen.",
          onclick: () => logApply([{ id: c.id, patch: lg.shortenRunning(P.card(c.id), fg.suggestEnd, Date.now()) }], `Timer auf ${z.hhmm(fg.suggestEnd)} gekürzt`) }, `Bei ${z.hhmm(fg.suggestEnd)} beenden`)) : null,
      h("div", { class: "hero-k", text: kopf }),
      h("h3", {}, h("button", { type: "button", class: "hero-t", onclick: () => P.openCard(c.id), title: "Karte öffnen" }, c.title || "(Ohne Titel)")),
      h("div", { class: "hero-row" },
        pl ? h("span", { class: "hero-pill" }, h("i", { class: "pdot" }), `${pl.name}${prio ? " · " + prio : ""}`) : null,
        c.durMin > 0 ? h("span", { class: "hero-pill" }, `${durText(c.durMin)} geplant`) : null,
        h("span", { class: "hero-clock" + (run ? " on" : ""), data: run ? { since: String(run) } : null, "aria-label": run ? "Laufende Zeit" : "Timer steht", text: run ? k.clockText(now - run) : "00:00" })),
      h("div", { class: "hero-row hero-acts" },
        h("button", { type: "button", class: "btn" + (run ? "" : " pri"), id: "tag-hero-timer", "aria-pressed": String(!!run), onclick: () => P.toggleTimer(c.id) }, ico(run ? "stop" : "play", 16), run ? " Stopp" : " Start"),
        h("button", { type: "button", class: "btn", id: "tag-hero-done", onclick: () => P.toggleDone(c) }, ico("check", 16), " Fertig"),
        n > 1 && !item.run ? h("button", { type: "button", class: "btn", id: "tag-hero-skip", title: "Die nächste Karte zeigen (ändert nichts an der Karte)", onclick: () => { T.heroSkip = [...(T.heroSkip || []), c.id]; P.renderBody(); } }, "Später") : null));
  }

  /** Ehrlich sagen, dass heute nichts mehr frei ist, und auf morgen verweisen. */
  function noTimeToday(st) {
    return h("section", { class: "day-sec day-none", id: "tag-none" },
      h("p", { class: "info", text: `Heute ist keine Planungszeit mehr frei. Sie geht bis ${z.minToHhmm(st.workEnd)} Uhr.` }),
      h("div", { class: "day-acts" }, h("button", { type: "button", class: "btn", id: "tag-to-morgen", onclick: () => P.planFor({ kind: "morgen" }, true) }, "Morgen planen")));
  }

  /** Aufklappbare Zeile mit Karten, wichtigste zuerst, erst 5, dann alle.
   *  key: rest („passen nicht mehr“) oder nodur („ohne Dauer“), daraus Kennungen und Zustand. */
  function foldBox(key, ids, label, hint) {
    const cards = ids.map((id) => P.card(id)).filter(Boolean).sort(p.byUrgency);
    if (!cards.length) return null;
    const open = !!T[key + "Open"], MAX = 5;
    const shown = open ? (T[key + "All"] ? cards : cards.slice(0, MAX)) : [];
    const n = cards.length;
    return h("div", { class: "rest" },
      h("button", { type: "button", class: "rest-tg", id: `tag-${key}-toggle`, "aria-expanded": String(open), "aria-controls": `tag-${key}`, title: hint || null,
        onclick: () => { T[key + "Open"] = !open; T[key + "All"] = false; P.renderBody(); } }, ico(open ? "up" : "down", 16), label(n)),
      open && hint ? h("p", { class: "info rest-hint", text: hint }) : null,
      open ? h("ul", { class: "rest-l", id: `tag-${key}` }, shown.map((c) => {
        const pl = P.plan(c.plan);
        return h("li", {}, h("button", { type: "button", class: "rest-i", data: { id: c.id }, title: "Karte öffnen", onclick: () => P.openCard(c.id) },
          h("i", { class: "pdot", style: { "--c": pl?.color || "var(--acc)" } }), h("span", { class: "nm", text: c.title || "(Ohne Titel)" }), h("small", { text: pl?.name || "" })));
      })) : null,
      open && n > shown.length ? h("button", { type: "button", class: "linkbtn rest-more", id: `tag-${key}-more`, onclick: () => { T[key + "All"] = true; P.renderBody(); } }, `weitere anzeigen (${n - shown.length})`) : null);
  }
  const NODUR_HINT = "Dauer in der Karte setzen, damit sie eingeplant wird.";

  /** Zeile „Diese Woche frei: 14 Std., Wochenziele offen: 17 Std.“, rot mit Fehlbetrag, wenn die Ziele nicht in die freie Zeit passen. */
  function capLine(cap) {
    if (!cap) return null;
    const st = settings();
    const thisWeek = z.weekStart(cap.from) === z.weekStart(heute());
    const label = thisWeek ? "Diese Woche" : `KW ${z.isoWeek(cap.from)}`;
    const ab = cap.from === heute() ? "ab jetzt" : `ab ${fmtD(cap.from, { weekday: "long" })}`;
    const tip = `Freie Planungszeit ${ab} bis Sonntag (${cap.days} ${cap.days === 1 ? "Tag" : "Tage"}): ${z.minToHhmm(st.workStart)} bis ${z.minToHhmm(st.workEnd)} Uhr ohne Termine, je Tag höchstens ${durText(st.autoMax || k.AUTO_MAX)} wie beim Einplanen.`
      + (cap.goals.length ? `\nOffen: ${cap.goals.map((g) => `${g.name} ${k.hoursText(g.min)}`).join(", ")}; Wochenziele als Anzahl zählen nicht mit.` : "\nKein Plan hat ein Wochenziel in Stunden.");
    return h("div", { class: "wcap" + (cap.over ? " over" : ""), id: "tag-kapazitaet", title: tip, role: cap.over ? "status" : null },
      ico("clock", 14), h("span", { text: k.capacityText(cap, label) }),
      cap.over ? h("b", { text: `${k.hoursText(cap.shortMin)} zu wenig` }) : null);
  }

  function previewBox() {
    const d = T.dayPlan;
    const byDay = new Map();
    for (const x of d.plan) (byDay.get(x.dayKey) || byDay.set(x.dayKey, []).get(x.dayKey)).push(x);
    const sec = h("section", { class: "day-sec" }, h("h3", {}, d.replan ? "Neu geplant" : "Vorschlag", h("small", { text: `${rangeText(d.range)} · ${d.plan.length} ${d.plan.length === 1 ? "Block" : "Blöcke"}` })), capLine(d.cap));
    if (!d.plan.length) {
      const st = settings();
      const today = d.range.kind === "heute";
      sec.append(h("p", { class: "info", id: "tag-empty", text:
        d.freeMin <= 0 ? (today ? `Heute ist keine Planungszeit mehr frei. Sie geht bis ${z.minToHhmm(st.workEnd)} Uhr.` : "In diesem Zeitraum ist keine Planungszeit frei.")
          : !d.pool ? "Keine offene Karte zum Einplanen. Pläne ohne „Automatisch einplanen“ und Spalten wie Erledigt, Gelesen, Später, Irgendwann oder Ideen zählen nicht mit."
            : d.noDur?.length >= d.pool ? `Keine Karte hat eine Dauer, deshalb ist nichts eingeplant. ${NODUR_HINT}`
              : "Nichts passt in die freie Zeit." }));
      if (today && d.freeMin <= 0) sec.append(h("div", { class: "day-acts" }, h("button", { type: "button", class: "btn", id: "tag-to-morgen", onclick: () => P.planFor({ kind: "morgen" }, true) }, "Morgen planen")));
    }
    for (const [key, xs] of byDay) {
      sec.append(h("p", { class: "info", style: { margin: "8px 0 2px", fontWeight: "600" }, text: key === heute() ? "Heute" : fmtD(key, { weekday: "long", day: "numeric", month: "short" }) }),
        h("ul", { class: "tl" }, xs.map((x) => {
          const c = P.card(x.taskId);
          const fr = x.frameId && P.frames().find((f) => f.id === x.frameId);
          return h("li", { class: "prev card", style: { "--c": "#33b679" }, onclick: () => P.openCard(x.taskId) },
            h("span", { class: "t", text: `${z.hhmm(x.startMs)} – ${z.hhmm(x.endMs)}` }), h("i", { class: "dot" }),
            h("span", { class: "nm" }, c?.title || "", x.part > 0 ? h("small", { text: `Teil ${x.part + 1}` }) : null, fr ? h("small", { text: String(fr.name ?? "") }) : null));
        })));
    }
    if (d.rest.length) sec.append(foldBox("rest", d.rest, (n) => (n === 1 ? "1 Karte passt nicht mehr" : `${n} Karten passen nicht mehr`)) || "");
    if (d.noDur?.length) sec.append(foldBox("nodur", d.noDur, (n) => (n === 1 ? "1 Karte ohne Dauer nicht eingeplant" : `${n} Karten ohne Dauer nicht eingeplant`), NODUR_HINT) || "");
    sec.append(h("p", { class: "info", text: "Vorschau gestrichelt im Kalender. Erst „Übernehmen“ schreibt in Google Kalender." }),
      h("div", { class: "day-acts" },
        h("button", { type: "button", class: "btn", id: "tag-drop", onclick: dropPlan }, "Verwerfen"),
        h("button", { type: "button", class: "btn pri", id: "tag-apply", disabled: !d.plan.length, onclick: applyPlan }, `Übernehmen (${d.plan.length})`)));
    return sec;
  }

  // ---------- Meine Aufgaben ----------
  const LISTS = [["*", "Alle"], ["ueberfaellig", "Überfällig"], ["heute", "Heute"], ["morgen", "Morgen"], ["bald", "Bald"], ["spaeter", "Später"], ["ohne", "Ohne Datum"]];
  const mineView = () => (ctx.pref.mineView === "liste" || ctx.pref.mineView === "woche" ? ctx.pref.mineView : "board");
  P.views.meine = (body) => {
    const my = T.my;
    const plans = P.plans();
    const box = h("div", { class: "mine", data: { sk: "mine" } });
    if (!plans.length) {
      box.append(h("p", { class: "m-empty", text: "Noch kein Plan. Lege zuerst einen Plan an, dann erscheinen hier alle Karten aus allen Plänen." }),
        h("button", { type: "button", class: "btn pri self-start", onclick: () => P.editPlan(null) }, "Neuer Plan"));
      body.append(box);
      return;
    }
    const view = mineView(), board = view !== "liste", week = view === "woche";
    const target = plans.some((x) => x.id === my.plan) ? my.plan : plans[0].id;
    const quick = h("input", { type: "text", id: "mine-quick", maxlength: "500", placeholder: "Neue Karte, zum Beispiel: Bericht schreiben 45m !3 morgen", "aria-label": "Neue Karte", autocomplete: "off", data: { fk: "mine-quick" } });
    const setView = (v) => { if (v === view) return; ctx.pref.mineView = v; ctx.savePref(true); P.renderBody(); };
    box.append(h("div", { class: "mine-bar" }, h("form", { class: "mine-add", onsubmit: (ev) => {
      ev.preventDefault();
      const q = p.parseQuick(quick.value, heute());
      quick.value = "";
      if (!q.title) return;
      const due = q.due || (board ? null : ({ heute: heute(), morgen: z.addDays(heute(), 1) }[my.list] ?? null));
      P.createCard({ ...q, due, prio: q.prio || 2, plan: target });
    } }, quick, select({ id: "mine-plan", "aria-label": "Plan für neue Karten", onchange: (ev) => { my.plan = ev.target.value; } }, plans.map((x) => [x.id, x.name]), target)),
    h("div", { class: "seg", id: "mine-view", role: "group", "aria-label": "Ansicht" },
      h("button", { type: "button", id: "mv-liste", "aria-pressed": String(!board), onclick: () => setView("liste") }, "Liste"),
      h("button", { type: "button", id: "mv-board", "aria-pressed": String(board && !week), onclick: () => setView("board") }, "Board"),
      h("button", { type: "button", id: "mv-woche", "aria-pressed": String(week), title: "Eine Spalte je Tag, ohne Uhrzeit", onclick: () => setView("woche") }, "Woche"))));
    const chips = P.chipBar("meine");
    if (chips) box.append(chips);
    const hiddenPlans = P.chipHidden("meine");
    box.append(h("div", { class: "mine-tools" + (board ? " wide" : "") },
      board ? null : LISTS.map(([v, n]) => h("button", { type: "button", class: "pill", "aria-selected": String(my.list === v), id: "ml-" + v, onclick: () => { my.list = v; P.renderBody(); } }, n,
        v !== "*" ? h("span", { class: "pn", text: String(pf.filterCards(P.cards(), hiddenPlans).filter((c) => !c.done && p.inList(c, v, heute())).length) }) : null)),
      h("span", { class: "sp" }),
      board ? null : select({ id: "mine-sort", "aria-label": "Sortieren", onchange: (ev) => { my.sort = ev.target.value; P.renderBody(); } }, [["faellig", "nach Fälligkeit"], ["prio", "nach Priorität"], ["neu", "neueste zuerst"], ["titel", "nach Titel"]], my.sort),
      h("label", { class: "chk" }, h("input", { type: "checkbox", id: "mine-done", checked: my.done, onchange: (ev) => { my.done = ev.target.checked; P.renderBody(); } }), "Erledigte")));
    const cards = pf.filterCards(P.cards(), hiddenPlans).filter((c) => k.matchFilter(c, T.filter, heute()));
    if (week) { weekBoard(box, my.done ? cards : cards.filter((c) => !c.done)); body.append(box); return; }
    if (board) { timeBoard(box, my.done ? cards : cards.filter((c) => !c.done)); body.append(box); return; }
    const sorted = p.sortTasks(cards, { by: my.sort, dayKey: heute(), showDone: my.done, list: my.list === "*" ? null : my.list });
    if (my.list === "*" && my.sort === "faellig") {
      for (const [v, n] of LISTS.slice(1)) {
        const part = sorted.filter((c) => (c.done ? v === "ohne" && !c.due || p.inList({ ...c, done: false }, v, heute()) : p.inList(c, v, heute())));
        if (!part.length) continue;
        box.append(h("h3", { class: "day-h", style: { margin: "10px 0 0", fontSize: "13px", color: v === "ueberfaellig" ? "var(--bad)" : "var(--mute)" }, text: `${n} · ${part.length}` }),
          h("ul", { class: "mlist" }, part.map((c) => row(c, { where: true, sun: true }))));
      }
    } else box.append(h("ul", { class: "mlist" }, sorted.map((c) => row(c, { where: true, sun: true }))));
    if (!sorted.length) box.append(h("p", { class: "m-empty", text: k.filterCount(T.filter) || T.filter.q || hiddenPlans.length ? "Keine Karte passt zum Filter." : "Hier ist nichts offen." }));
    body.append(box);
  };

  // Board nach Zeit: Spalten Überfällig bis Später, darunter „Ohne Datum“. Ziehen setzt die Fälligkeit (board.js).
  const COL_ICON = { late: "⚠", today: "☀", tomorrow: "→", week: "📅", later: "🕓" };
  const DROP_HINT = { today: "hierher ziehen = heute", tomorrow: "hierher ziehen = morgen", week: "hierher ziehen = übermorgen", later: "hierher ziehen = nächste Woche" };
  function tcardPill(c, col) {
    const b = P.blockOf(c);
    const time = b && z.dayKey(b.startMs) === c.due ? z.hhmm(b.startMs) : "";
    const dur = c.durMin > 0 ? durText(c.durMin) : "";
    const day = !c.due ? "" : col === "week" ? fmtD(c.due, { weekday: "short" }).replace(".", "") : col === "late" || col === "later" ? fmtD(c.due, { day: "2-digit", month: "2-digit", ...(c.due.slice(0, 4) === heute().slice(0, 4) ? {} : { year: "2-digit" }) }) : "";
    const text = [day, time, dur].filter(Boolean).map((x) => x.replace(/ /g, "\u00a0")).join(" · "); // bricht nur an den Punkten um
    return text ? h("span", { class: "hpill" + (col === "late" && !c.done ? " bad" : ""), text }) : null;
  }
  function tcard(c, col) {
    const pl = P.plan(c.plan);
    return h("article", { class: "tcard" + (c.done ? " done" : ""), tabindex: "0", data: { id: c.id, card: c.id }, style: { "--c": pl?.color || "var(--acc)" }, title: pl ? pl.name : null },
      h("div", { class: "tt", text: c.title || "(Ohne Titel)" }),
      h("div", { class: "trow" }, tcardPill(c, col), h("span", { class: "sp" }), P.timerBtn(c)));
  }
  function timeBoard(box, cards) {
    const g = zb.timeBoard(cards, heute());
    const cols = h("div", { class: "tboard", id: "mine-board", data: { sk: "tboard" } });
    for (const [key, name] of zb.TIME_COLS) {
      const n = g[key].filter((c) => !c.done).length;
      const accepts = !!zb.dropDue(key, heute());
      cols.append(h("section", { class: "tcol" + (key === "late" ? " late" : "") + (accepts ? "" : " closed"), data: { tcol: key }, "aria-label": name },
        h("h4", {}, h("span", { "aria-hidden": "true", text: COL_ICON[key] }), name, h("span", { class: "hpill" + (key === "late" && n ? " bad" : ""), text: String(n) })),
        h("div", { class: "tcol-list", data: { sk: "tcol:" + key } }, g[key].map((c) => tcard(c, key)),
          accepts ? h("div", { class: "tdrop", text: DROP_HINT[key] }) : key === "week" ? h("div", { class: "tdrop off", text: "Diese Woche ist kein Tag nach morgen mehr frei." }) : null)));
    }
    const on = !!ctx.pref.mineOhneOffen, none = g.none;
    const nOpen = none.filter((c) => !c.done).length;
    box.append(cols, h("section", { class: "tnone" + (on ? " open" : ""), data: { tcol: "none" }, "aria-label": "Ohne Datum" },
      h("button", { type: "button", class: "tnone-tg", id: "mine-ohne-toggle", "aria-expanded": String(on), "aria-controls": "mine-ohne",
        onclick: () => { ctx.pref.mineOhneOffen = !on; ctx.savePref(true); P.renderBody(); } }, h("b", { text: `∅ Ohne Datum · ${nOpen}` }), h("span", { class: "sp" }), h("span", { class: "tm", text: on ? "zuklappen" : "aufklappen" }), ico(on ? "up" : "down", 16)),
      on ? h("div", { class: "tnone-list", id: "mine-ohne" }, none.length ? none.map((c) => tcard(c, "none")) : h("p", { class: "tm", text: "Keine Karte ohne Datum. Hierher ziehen entfernt das Datum." })) : null));
    if (!cards.length) box.append(h("p", { class: "m-empty", text: k.filterCount(T.filter) || T.filter.q || P.chipHidden("meine").length ? "Keine Karte passt zum Filter." : "Hier ist nichts offen." }));
  }

  // Wochenbrett: sieben Tagesspalten über alle Pläne. Ziehen setzt den Plantag (myDay), die Fälligkeit bleibt.
  // Offenes von vergangenen Tagen rückt von selbst auf heute.
  function wcard(c, col) {
    const pl = P.plan(c.plan);
    const { from } = zb.weekPlace(c, heute());
    const wd = (key) => fmtD(key, { weekday: "short" }).replace(".", "");
    const bits = [c.due && c.due !== col ? `Frist ${z.diffDays(heute(), c.due) < 7 && z.diffDays(heute(), c.due) >= 0 ? wd(c.due) : fmtD(c.due, { day: "2-digit", month: "2-digit" })}` : "", c.durMin > 0 ? durText(c.durMin) : ""].filter(Boolean).join(" · ");
    return h("article", { class: "tcard" + (c.done ? " done" : ""), tabindex: "0", data: { id: c.id, card: c.id }, style: { "--c": pl?.color || "var(--acc)" }, title: pl ? pl.name : null },
      h("div", { class: "tt", text: c.title || "(Ohne Titel)" }),
      h("div", { class: "trow" }, from ? h("span", { class: "hpill" + (k.isLate(c, heute()) ? " bad" : ""), title: "Automatisch übertragen", text: `von ${wd(from)}` }) : null,
        bits ? h("span", { class: "hpill", text: bits }) : null, h("span", { class: "sp" }), P.timerBtn(c)));
  }
  function weekBoard(box, cards) {
    const from = z.weekStart(T.my.week || heute());
    const w = zb.weekBoard(cards, from, heute());
    const step = (n) => { T.my.week = z.addDays(from, 7 * n); P.renderBody(); };
    box.append(h("div", { class: "zp-bar wk-bar" },
      h("button", { type: "button", class: "btn sm", id: "mw-today", onclick: () => { T.my.week = heute(); P.renderBody(); } }, "Heute"),
      h("button", { type: "button", class: "ib", id: "mw-prev", "aria-label": "Vorige Woche", onclick: () => step(-1) }, ico("left", 20)),
      h("button", { type: "button", class: "ib", id: "mw-next", "aria-label": "Nächste Woche", onclick: () => step(1) }, ico("right", 20)),
      h("span", { class: "title", text: `KW ${z.isoWeek(from)} · ${fmtD(from, { day: "numeric", month: "short" })} – ${fmtD(z.addDays(from, 6), { day: "numeric", month: "short" })}` }),
      h("span", { class: "tm", text: "Ziehen legt den Tag fest, ohne Uhrzeit. Offenes rückt von selbst auf heute." })));
    const cols = h("div", { class: "tboard wboard", id: "mine-week", data: { sk: "wboard" } });
    for (const key of w.keys) {
      const past = z.diffDays(key, heute()) > 0;
      const list = w.days[key];
      const n = list.filter((c) => !c.done).length;
      const min = list.filter((c) => !c.done).reduce((s, c) => s + (c.durMin || 0), 0);
      cols.append(h("section", { class: "tcol" + (past ? " closed past" : "") + (key === heute() ? " today" : ""), data: { tcol: "d:" + key }, "aria-label": fmtD(key, { weekday: "long", day: "numeric", month: "long" }) },
        h("h4", {}, fmtD(key, { weekday: "short", day: "numeric" }), h("span", { class: "hpill", text: String(n) }), min ? h("span", { class: "tm wsum", text: durText(min) }) : null),
        h("div", { class: "tcol-list", data: { sk: "wcol:" + key } }, list.map((c) => wcard(c, key)),
          past ? null : h("div", { class: "tdrop", text: key === heute() ? "hierher ziehen = heute" : "hierher ziehen = an diesem Tag" }))));
    }
    // ist das Fenster schmal, heute ins Bild holen
    requestAnimationFrame(() => {
      const t = cols.querySelector(".tcol.today");
      if (t && cols.scrollLeft === 0 && t.offsetLeft + t.offsetWidth > cols.clientWidth) cols.scrollLeft = t.offsetLeft - 8;
    });
    const on = !!ctx.pref.mineOhneOffen, none = w.none;
    const nOpen = none.filter((c) => !c.done).length;
    box.append(cols, h("section", { class: "tnone" + (on ? " open" : ""), data: { tcol: "d:none" }, "aria-label": "Ohne Tag" },
      h("button", { type: "button", class: "tnone-tg", id: "mine-ohne-toggle", "aria-expanded": String(on), "aria-controls": "mine-ohne",
        onclick: () => { ctx.pref.mineOhneOffen = !on; ctx.savePref(true); P.renderBody(); } }, h("b", { text: `∅ Ohne Tag · ${nOpen}` }), h("span", { class: "sp" }), h("span", { class: "tm", text: on ? "zuklappen" : "aufklappen" }), ico(on ? "up" : "down", 16)),
      on ? h("div", { class: "tnone-list", id: "mine-ohne" }, none.length ? none.map((c) => wcard(c, null)) : h("p", { class: "tm", text: "Keine Karte ohne Tag. Hierher ziehen nimmt den Tag weg, eine Frist bleibt." })) : null));
  }

  function row(c, { where = true, sun = false, myDay = false } = {}) {
    const plan = P.plan(c.plan);
    const bucket = plan?.buckets.find((b) => b.id === c.bucket);
    const acts = h("span", { class: "side-act" });
    if (sun || myDay) {
      const on = c.myDay === heute();
      acts.append(h("button", { type: "button", class: "ib sm", "aria-pressed": String(on), "aria-label": on ? "Aus Mein Tag nehmen" : "Für heute vormerken", title: on ? "Aus Mein Tag nehmen" : "Für heute vormerken",
        style: on ? { color: "var(--acc)" } : null, onclick: (ev) => { ev.stopPropagation(); P.patchCard(c.id, { myDay: on ? null : heute() }); } }, ico("sun", 16)));
    }
    if (myDay && !c.done) {
      const on = c.wichtig === heute();
      acts.append(h("button", { type: "button", class: "ib sm top-btn", "aria-pressed": String(on), "aria-label": on ? "Nicht mehr die Wichtigste" : "Als Wichtigste für heute markieren",
        title: on ? "Nicht mehr die Wichtigste" : "Als Wichtigste für heute markieren: steht im Fokus und hier zuerst, „Automatisch einplanen“ nimmt sie vor allen anderen",
        style: on ? { color: "var(--acc)" } : null, onclick: (ev) => { ev.stopPropagation(); P.toggleTop(c.id); } }, ico("flag", 16)));
    }
    if (!c.done && !futureBlock(c)) acts.append(h("button", { type: "button", class: "ib sm", "aria-label": "Zeit im Kalender blocken", title: "Einplanen in die nächste freie Lücke", onclick: async (ev) => {
      ev.stopPropagation();
      await P.blockSoon(c);
    } }, ico("clock", 16)));
    return h("li", { class: "mrow" + (c.done ? " done" : ""), tabindex: "0", data: { id: c.id }, onclick: (ev) => { if (!ev.target.closest("button, input, label")) P.openCard(c.id); } },
      P.checkBtn(c),
      h("span", { class: "kt", text: c.title || "(Ohne Titel)" }),
      h("span", { style: { display: "flex", gap: "8px", alignItems: "center" } },
        P.timerBtn(c), where && plan ? h("span", { class: "where", title: `${plan.name} · ${bucket?.name || ""}` }, h("i", { class: "pdot", style: { "--c": plan.color } }), `${plan.name}${bucket ? " · " + bucket.name : ""}`) : null, acts),
      P.metaRow(c));
  }
}
