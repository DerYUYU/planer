// Mein Tag und Meine Aufgaben (Etappe 4) über alle Pläne, dazu „Automatisch einplanen“
// für heute, morgen oder einen Zeitraum aus dem Monatskalender.
// Geplant wird mit den Terminen, die für die Zieltage gezielt geladen werden,
// nicht mit dem, was der Kalender gerade zeigt (Befund 5).
export function initMine(P) {
  const { T, z, p, k, h, ico, select, popover, durText, ctx } = P;
  const { S, fmtD, toast } = ctx;
  // T.day: {key, events, loading, error}; T.dayPlan: {keys, plan, rest, at, range, pool, freeMin}
  // T.range: {kind: heute|morgen|tage, from, to}, nur für diese Sitzung
  const range = () => p.resolveRange(T.range, S.today);
  const short = (key) => fmtD(key, { day: "numeric", month: "short" });
  /** Zeitraum lesbar: „Heute“, „Morgen“, „Mo., 7. Dez.“, „7.–12. Dez.“ */
  const rangeText = (rg) => {
    if (rg.from === rg.to) return rg.from === S.today ? "Heute" : rg.from === z.addDays(S.today, 1) ? "Morgen" : fmtD(rg.from, { weekday: "short", day: "numeric", month: "short" });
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
    const n = 1;
    if (!force && T.day.key === S.today && T.day.n === n && Date.now() - (T.day.at || 0) < 60000) return;
    const seq = ++loadSeq;
    T.day.loading = true;
    ctx.rangeEvents(S.today, n).then((r) => {
      if (seq !== loadSeq) return;
      T.day = { key: S.today, n, events: r.events, failed: r.failed, loading: false, at: Date.now() };
      P.render();
    }, () => { if (seq === loadSeq) { T.day = { key: S.today, n, events: [], failed: true, loading: false, at: Date.now() }; P.render(); } });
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
    h("button", { type: "button", class: "btn", id: "tag-focus", title: "Fokus: eine Karte nach der anderen (F)", onclick: () => P.openFocus() }, ico("play", 16), " Fokus"),
    h("button", { type: "button", class: "btn pri", id: "tag-plan", title: `Automatisch einplanen: ${rangeText(rg)} (P)`, onclick: () => P.planDayNow() }, ico("clock", 16), " Automatisch einplanen"));
  };

  /** Kleiner Monatskalender: erster Klick ein Tag, zweiter Klick auf einen späteren Tag der Bereich. */
  function pickDays(anchor) {
    const cur = range();
    let sel = cur.kind === "tage" ? { from: cur.from, to: cur.to } : null;
    let month = z.monthStart(sel?.from || S.today);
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
          const past = z.diffDays(S.today, key) < 0;
          const inSel = sel && z.diffDays(sel.from, key) >= 0 && z.diffDays(key, sel.to) >= 0;
          const end = sel && (key === sel.from || key === sel.to);
          grid.append(h("button", { type: "button", data: { k: key }, disabled: past,
            class: [key.slice(0, 7) !== month.slice(0, 7) ? "out" : "", inSel ? "inrange" : "", end ? "sel" : "", key === S.today ? "rng-today" : ""].join(" "),
            "aria-pressed": String(!!inSel), "aria-label": fmtD(key, { weekday: "long", day: "numeric", month: "long" }),
            onclick: () => { sel = p.pickRange(sel, key); draw(); } }, String(+key.slice(8))));
        }
        said.textContent = sel ? `${rangeText(sel)}${sel.from !== sel.to ? `, ${dayCount(sel)} Tage` : ""}. ${sel.from === sel.to ? "Ein späterer Tag macht daraus einen Zeitraum." : ""}` : "Tag wählen. Ein zweiter, späterer Tag wählt den Zeitraum bis dahin.";
        okBtn.disabled = !sel;
        prev.disabled = month <= z.monthStart(S.today);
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
    if (!S.mcp) { toast("Keine Verbindung zu Google Kalender."); return; }
    const rg = range();
    const keys = p.rangeKeys(rg.from, rg.to);
    const n = keys.length;
    const st = settings();
    T.dayPlan = { busy: true, keys, range: rg };
    T.restOpen = false; T.restAll = false; T.nodurOpen = false; T.nodurAll = false;
    P.render();
    let r;
    try { r = await ctx.rangeEvents(rg.from, n); } catch { r = { events: [], failed: true }; }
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
    const busy = p.busyFrom(r.events.filter((e) => !movable.has(e.id)));
    const freeMin = keys.reduce((sum, key) => sum + p.freeSlots({ dayKey: key, nowMs: Date.now(), busy, workStart: st.workStart, workEnd: st.workEnd })
      .reduce((s2, x) => s2 + (x.endMs - x.startMs) / 6e4, 0), 0);
    const res = p.planDays({ dayKeys: keys, nowMs: Date.now(), busy, tasks: cards, workStart: st.workStart, workEnd: st.workEnd, defaultMin: st.defDur, buffer: st.buffer, frames: P.frames(), pause: st.pause || 0, split: !!st.split, minChunk: 30, needDur: true, maxDay: st.autoMax || k.AUTO_MAX, ...p.AUTO });
    T.dayPlan = { keys, plan: res.plan, rest: res.rest, noDur: res.noDur, at: Date.now(), replan: !!replan, range: rg, pool: cards.filter((c) => !c.blocked).length, freeMin };
    if (rg.from === S.today) T.day = { key: S.today, n: 1, events: r.events.filter((e) => e.startMs < z.wallToMs(z.addDays(S.today, 1), 0)), failed: false, loading: false, at: Date.now() };
    ctx.setPreview(res.plan.map((x) => ({ ...x, title: P.card(x.taskId)?.title || "" })));
    P.render();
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
  P.views.tag = (body) => {
    if (T.day.key !== S.today) P.loadDay(false);
    const all = P.cards();
    const open = all.filter((c) => !c.done);
    const late = open.filter((c) => k.isLate(c, S.today)).sort(k.byOrder);
    const today = open.filter((c) => c.due === S.today);
    const mine = all.filter((c) => c.myDay === S.today && c.due !== S.today && !k.isLate(c, S.today));
    // Unerledigtes von gestern: Block ist vorbei, Karte noch offen
    const missed = open.filter((c) => { const b = P.blockOf(c); return b && b.endMs <= Date.now() && z.diffDays(z.dayKey(b.startMs), S.today) > 0 && !late.includes(c) && !today.includes(c); });
    const events = (T.day.key === S.today ? T.day.events : ctx.allEvents()).filter((e) => e.endMs > z.wallToMs(S.today, 0) && e.startMs < z.wallToMs(z.addDays(S.today, 1), 0));
    const st = settings();
    const free = p.freeSlots({ dayKey: S.today, nowMs: Date.now(), busy: p.busyFrom(events), workStart: st.workStart, workEnd: st.workEnd });
    const freeMin = free.reduce((s, x) => s + (x.endMs - x.startMs) / 6e4, 0);
    const box = h("div", { class: "day", data: { sk: "day" } });
    const fact = (v, label, bad) => h("div", { class: "fact" + (bad ? " bad" : "") }, h("b", { text: v }), h("span", { text: label }));
    box.append(h("div", { class: "day-facts" },
      fact(String(events.filter((e) => !e.allDay && !p.taskIdOf(e.raw)).length), "Termine heute"),
      fact(durText(Math.round(freeMin)) , `frei bis ${z.minToHhmm(st.workEnd)}`),
      fact(String(today.length), "heute fällig"),
      fact(String(late.length), "überfällig", late.length > 0)));

    const left = h("div", {});
    const list = (title, cards, cls, hint) => {
      if (!cards.length) return;
      left.append(h("section", { class: "day-sec" }, h("h3", { class: cls }, title, h("small", { text: String(cards.length) })), hint ? h("p", { class: "info", text: hint }) : null,
        h("ul", { class: "mlist" }, cards.map((c) => row(c, { myDay: true })))));
    };
    if (T.dayPlan?.plan) left.append(previewBox());
    else if (T.dayPlan?.busy) left.append(h("p", { class: "info", text: "Termine werden geladen und der Vorschlag berechnet." }));
    else if (range().kind === "heute" && !free.length && T.day.key === S.today && !T.day.loading) left.append(noTimeToday(st));
    list("Überfällig", late, "late");
    list("Heute fällig", today);
    // Karten aus Plänen ohne „Zählt als Zielarbeit“ eingeklappt darunter; überfällig und heute fällig bleiben oben
    const plansById = new Map(P.plans().map((x) => [x.id, x]));
    const mineSplit = k.splitSonstiges(mine, plansById, S.today);
    const missedSplit = k.splitSonstiges(missed, plansById, S.today);
    const sonstiges = [...missedSplit.sonstiges, ...mineSplit.sonstiges];
    list("Von gestern offen", missedSplit.oben, "", "Der Block ist vorbei, die Karte noch offen. „Automatisch einplanen“ schlägt sie wieder vor.");
    list("Für heute vorgemerkt", mineSplit.oben);
    if (sonstiges.length) {
      const open = !!ctx.pref.sonstigesOffen;
      left.append(h("section", { class: "day-sec day-more" },
        h("h3", {}, h("button", { type: "button", class: "btn", id: "tag-sonstiges", "aria-expanded": String(open),
          onclick: () => { ctx.pref.sonstigesOffen = !open; ctx.savePref(true); P.render(); } }, ico(open ? "down" : "right", 16), ` Sonstiges (${sonstiges.length})`)),
        open ? h("ul", { class: "mlist" }, sonstiges.map((c) => row(c, { myDay: true }))) : null));
    }
    const doneList = k.doneToday(P.cards(), S.today);
    if (doneList.length) {
      const open = !!ctx.pref.erledigtOffen;
      left.append(h("section", { class: "day-sec day-more day-done", id: "tag-erledigt" },
        h("h3", {}, h("button", { type: "button", class: "btn", id: "tag-erledigt-toggle", "aria-expanded": String(open),
          onclick: () => { ctx.pref.erledigtOffen = !open; ctx.savePref(true); P.render(); } }, ico(open ? "down" : "right", 16), ` Heute erledigt (${doneList.length})`)),
        open ? h("ul", { class: "mlist done-l" }, doneList.map((c) => {
          const pl = P.plan(c.plan);
          return h("li", { class: "mrow done dn-row", tabindex: "0", data: { id: c.id }, onclick: (ev) => { if (!ev.target.closest("button, input, label")) P.openCard(c.id); } },
            P.checkBtn(c),
            h("span", { class: "kt", text: c.title || "(Ohne Titel)" }),
            h("span", { class: "where", title: pl?.name || "" }, h("i", { class: "pdot", style: { "--c": pl?.color || "var(--acc)" } }), `${z.hhmm(c.doneAt)}${pl ? " · " + pl.name : ""}`));
        })) : null));
    }
    const goals = P.plans().map((x) => ({ plan: x, st: k.planGoalStatus(x, P.cards(), S.today) })).filter((x) => x.st);
    if (goals.length) left.append(h("section", { class: "day-sec day-goals", id: "tag-wgoals" }, h("h3", {}, "Wochenziele", h("small", { text: `KW ${z.isoWeek(S.today)}` })),
      h("ul", { class: "mlist wg-list" }, goals.map(({ plan, st }) => h("li", { class: "wgoal" + (st.reached ? " ok" : "") },
        h("i", { class: "pdot", style: { "--c": plan.color } }), h("span", { class: "nm", text: plan.name }),
        h("span", { class: "wg-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(st.frac * 100)) }, h("i", { style: { width: `${Math.round(st.frac * 100)}%` } })),
        h("span", { class: "wg-txt", text: st.text }))))));
    if (!left.children.length) left.append(h("p", { class: "m-empty", text: "Für heute ist nichts fällig. Karten mit dem Sonnensymbol in Meine Aufgaben merkst du für heute vor." }));
    if (!T.dayPlan) left.append(h("div", { class: "day-acts" },
      h("button", { type: "button", class: "btn", id: "tag-replan", title: "Eigene Blöcke ab jetzt neu verteilen, etwa nach einem neuen Termin", onclick: () => P.planDayNow(true) }, "Neu planen")));

    // rechts: der Tag als Zeitleiste mit Terminen, Blöcken und Vorschlag
    const right = h("div", {});
    const items = [];
    for (const e of events) {
      const id = p.taskIdOf(e.raw);
      const c = id ? P.card(id) : null;
      items.push({ startMs: e.allDay ? -1 : e.startMs, endMs: e.endMs, allDay: e.allDay, title: c?.title || e.title || "(Ohne Titel)", color: c ? P.plan(c.plan)?.color || "var(--acc)" : ctx.evColor(e), card: c, blk: !!id, done: !!c?.done });
    }
    for (const x of T.dayPlan?.plan || []) if (x.dayKey === S.today) items.push({ startMs: x.startMs, endMs: x.endMs, title: P.card(x.taskId)?.title || "", color: "#33b679", prev: true, card: P.card(x.taskId) });
    items.sort((a, b) => a.startMs - b.startMs);
    right.append(h("h3", {}, "Heute", h("small", { text: T.day.loading ? "lädt" : T.day.failed ? "nicht alle Kalender geladen" : "" })),
      h("ul", { class: "tl" }, items.length ? items.map((x) => h("li", { class: [x.card ? "card" : "", x.blk ? "blk" : "", x.prev ? "prev" : "", !x.allDay && x.endMs <= Date.now() ? "past" : "", x.done ? "done" : ""].join(" "), style: { "--c": x.color },
        onclick: x.card ? () => P.openCard(x.card.id) : null, tabindex: x.card ? "0" : null, data: x.card ? { id: x.card.id } : null },
      h("span", { class: "t", text: x.allDay ? "ganztags" : `${z.hhmm(x.startMs)} – ${z.hhmm(x.endMs)}` }), h("i", { class: "dot" }),
      h("span", { class: "nm" }, x.title, x.prev ? h("small", { text: "Vorschlag" }) : x.blk ? h("small", { text: "Block" }) : null))) : h("li", { class: "info", text: "Heute keine Termine." })));
    box.append(left, right);
    body.append(box);
  };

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

  function previewBox() {
    const d = T.dayPlan;
    const byDay = new Map();
    for (const x of d.plan) (byDay.get(x.dayKey) || byDay.set(x.dayKey, []).get(x.dayKey)).push(x);
    const sec = h("section", { class: "day-sec" }, h("h3", {}, d.replan ? "Neu geplant" : "Vorschlag", h("small", { text: `${rangeText(d.range)} · ${d.plan.length} ${d.plan.length === 1 ? "Block" : "Blöcke"}` })));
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
      sec.append(h("p", { class: "info", style: { margin: "8px 0 2px", fontWeight: "600" }, text: key === S.today ? "Heute" : fmtD(key, { weekday: "long", day: "numeric", month: "short" }) }),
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
    const target = plans.some((x) => x.id === my.plan) ? my.plan : plans[0].id;
    const quick = h("input", { type: "text", id: "mine-quick", maxlength: "500", placeholder: "Neue Karte, zum Beispiel: Bericht schreiben 45m !3 morgen", "aria-label": "Neue Karte", autocomplete: "off", data: { fk: "mine-quick" } });
    box.append(h("form", { class: "mine-add", onsubmit: (ev) => {
      ev.preventDefault();
      const q = p.parseQuick(quick.value, S.today);
      quick.value = "";
      if (!q.title) return;
      const due = q.due || ({ heute: S.today, morgen: z.addDays(S.today, 1) }[my.list] ?? null);
      P.createCard({ ...q, due, prio: q.prio || 2, plan: target });
    } }, quick, select({ id: "mine-plan", "aria-label": "Plan für neue Karten", onchange: (ev) => { my.plan = ev.target.value; } }, plans.map((x) => [x.id, x.name]), target)));
    box.append(h("div", { class: "mine-tools" },
      LISTS.map(([v, n]) => h("button", { type: "button", class: "pill", "aria-selected": String(my.list === v), id: "ml-" + v, onclick: () => { my.list = v; P.renderBody(); } }, n,
        v !== "*" ? h("span", { class: "pn", text: String(P.cards().filter((c) => !c.done && p.inList(c, v, S.today)).length) }) : null)),
      h("span", { class: "sp" }),
      select({ id: "mine-sort", "aria-label": "Sortieren", onchange: (ev) => { my.sort = ev.target.value; P.renderBody(); } }, [["faellig", "nach Fälligkeit"], ["prio", "nach Priorität"], ["neu", "neueste zuerst"], ["titel", "nach Titel"]], my.sort),
      h("label", { class: "chk" }, h("input", { type: "checkbox", id: "mine-done", checked: my.done, onchange: (ev) => { my.done = ev.target.checked; P.renderBody(); } }), "Erledigte")));
    const cards = P.cards().filter((c) => k.matchFilter(c, T.filter, S.today));
    const sorted = p.sortTasks(cards, { by: my.sort, dayKey: S.today, showDone: my.done, list: my.list === "*" ? null : my.list });
    if (my.list === "*" && my.sort === "faellig") {
      for (const [v, n] of LISTS.slice(1)) {
        const part = sorted.filter((c) => (c.done ? v === "ohne" && !c.due || p.inList({ ...c, done: false }, v, S.today) : p.inList(c, v, S.today)));
        if (!part.length) continue;
        box.append(h("h3", { class: "day-h", style: { margin: "10px 0 0", fontSize: "13px", color: v === "ueberfaellig" ? "var(--bad)" : "var(--mute)" }, text: `${n} · ${part.length}` }),
          h("ul", { class: "mlist" }, part.map((c) => row(c, { where: true, sun: true }))));
      }
    } else box.append(h("ul", { class: "mlist" }, sorted.map((c) => row(c, { where: true, sun: true }))));
    if (!sorted.length) box.append(h("p", { class: "m-empty", text: k.filterCount(T.filter) || T.filter.q ? "Keine Karte passt zum Filter." : "Hier ist nichts offen." }));
    body.append(box);
  };

  function row(c, { where = true, sun = false, myDay = false } = {}) {
    const plan = P.plan(c.plan);
    const bucket = plan?.buckets.find((b) => b.id === c.bucket);
    const acts = h("span", { class: "side-act" });
    if (sun || myDay) {
      const on = c.myDay === S.today;
      acts.append(h("button", { type: "button", class: "ib sm", "aria-pressed": String(on), "aria-label": on ? "Aus Mein Tag nehmen" : "Für heute vormerken", title: on ? "Aus Mein Tag nehmen" : "Für heute vormerken",
        style: on ? { color: "var(--acc)" } : null, onclick: (ev) => { ev.stopPropagation(); P.patchCard(c.id, { myDay: on ? null : S.today }); } }, ico("sun", 16)));
    }
    if (!c.done && !futureBlock(c)) acts.append(h("button", { type: "button", class: "ib sm", "aria-label": "Zeit im Kalender blocken", title: "Einplanen in die nächste freie Lücke", onclick: async (ev) => {
      ev.stopPropagation();
      const slot = await P.suggestSlot(c).catch(() => null);
      if (slot) await P.createBlock(P.card(c.id) || c, slot, (c.durMin || P.settings().defDur || 30) * (1 + (P.settings().buffer || 0)));
      else toast("Heute und morgen ist keine passende Lücke frei.");
    } }, ico("clock", 16)));
    return h("li", { class: "mrow" + (c.done ? " done" : ""), tabindex: "0", data: { id: c.id }, onclick: (ev) => { if (!ev.target.closest("button, input, label")) P.openCard(c.id); } },
      P.checkBtn(c),
      h("span", { class: "kt", text: c.title || "(Ohne Titel)" }),
      h("span", { style: { display: "flex", gap: "8px", alignItems: "center" } },
        P.timerBtn(c), where && plan ? h("span", { class: "where", title: `${plan.name} · ${bucket?.name || ""}` }, h("i", { class: "pdot", style: { "--c": plan.color } }), `${plan.name}${bucket ? " · " + bucket.name : ""}`) : null, acts),
      P.metaRow(c));
  }
  void T;
}
