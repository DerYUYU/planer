// Weitere Ansichten eines Plans (Etappe 4): Raster, Zeitplan und Diagramme.
export function initViews(P) {
  const { T, z, k, h, ico, select, popover, ctx } = P;
  const { S, fmtD } = ctx;
  const visible = (plan) => P.cardsOf(plan.id).filter((c) => !k.isGoalCard(c, plan) && k.matchFilter(c, T.filter, S.today));

  // ---------- Raster ----------
  const COLS = [["title", "Titel", "c-title"], ["bucket", "Spalte", "c-sel"], ["progress", "Fortschritt", "c-sel"], ["prio", "Priorität", "c-sel"], ["start", "Start", "c-date"], ["due", "Fällig", "c-date"], [null, "Labels", "c-lab"], ["check", "Checkliste", "c-num"]];
  P.views.raster = (body, plan) => {
    const cards = k.sortGrid(visible(plan), T.sort.field, T.sort.dir, plan);
    const head = h("tr", {}, h("th", { class: "c-chk" }, h("span", { class: "sr", text: "Erledigt" })), COLS.map(([f, name, cls]) => {
      const on = T.sort.field === f;
      return h("th", { class: cls, "aria-sort": on ? (T.sort.dir > 0 ? "ascending" : "descending") : null }, f ? h("button", { type: "button", id: "gs-" + f, onclick: () => {
        T.sort = on ? (T.sort.dir > 0 ? { field: f, dir: -1 } : { field: "order", dir: 1 }) : { field: f, dir: 1 };
        P.renderBody();
      } }, name, on ? ico(T.sort.dir > 0 ? "up" : "down", 14) : null) : h("span", { style: { padding: "4px 8px", display: "inline-block" }, text: name }));
    }), h("th", { class: "c-open" }));
    const rows = cards.map((c) => {
      const set = (x) => P.patchCard(c.id, x);
      const fk = (n) => `g:${c.id}:${n}`;
      return h("tr", { class: c.done ? "done" : "", data: { id: c.id } },
        h("td", { class: "c-chk" }, P.checkBtn(c)),
        h("td", { class: "g-title" }, h("input", { type: "text", maxlength: "500", value: c.title, "aria-label": "Titel", data: { fk: fk("t") },
          onchange: (ev) => { const v = ev.target.value.trim(); if (v) set({ title: v }); else ev.target.value = c.title; },
          onkeydown: (ev) => { if (ev.key === "Enter") ev.target.blur(); } })),
        h("td", {}, select({ "aria-label": "Spalte", data: { fk: fk("b") }, onchange: (ev) => {
          const last = P.cardsOf(plan.id).filter((x) => x.bucket === ev.target.value).reduce((m, x) => Math.max(m, x.order), 0);
          set({ bucket: ev.target.value, order: last + k.ORDER_STEP });
        } }, plan.buckets.map((b) => [b.id, b.name]), plan.buckets.some((b) => b.id === c.bucket) ? c.bucket : plan.buckets[0]?.id)),
        h("td", {}, select({ "aria-label": "Fortschritt", data: { fk: fk("p") }, onchange: (ev) => set({ progress: +ev.target.value }) }, k.PROGRESS.map((n, i) => [i, n]), c.progress)),
        h("td", {}, select({ "aria-label": "Priorität", data: { fk: fk("r") }, onchange: (ev) => set({ prio: +ev.target.value }) }, k.PRIO_ORDER.map((v) => [v, k.PRIOS[v]]), c.prio)),
        h("td", {}, h("input", { type: "date", value: c.start || "", "aria-label": "Start", data: { fk: fk("s") }, onchange: (ev) => set({ start: ev.target.value || null }) })),
        h("td", { class: k.isLate(c, S.today) ? "late" : "" }, h("input", { type: "date", value: c.due || "", "aria-label": "Fällig", data: { fk: fk("d") }, onchange: (ev) => set({ due: ev.target.value || null }) })),
        h("td", { class: "c-lab" }, labelCell(plan, c)),
        h("td", { class: "c-num", text: c.checklist.length ? `${k.checkCount(c)[0]}/${c.checklist.length}` : "" }),
        h("td", { class: "c-open" }, P.timerBtn(c), h("button", { type: "button", class: "ib sm", "aria-label": `Karte ${c.title} öffnen`, title: "Öffnen", onclick: () => P.openCard(c.id) }, ico("open", 16))));
    });
    const add = h("input", { type: "text", id: "grid-add", maxlength: "500", placeholder: "Karte hinzufügen", "aria-label": "Karte hinzufügen", data: { fk: "grid-add" },
      onkeydown: (ev) => {
        if (ev.key !== "Enter") return;
        const q = P.p.parseQuick(ev.target.value, S.today);
        ev.target.value = "";
        if (q.title) P.createCard({ ...q, plan: plan.id, bucket: plan.buckets[0]?.id, prio: q.prio || 2 });
      } });
    body.append(h("div", { class: "grid-wrap", data: { sk: "grid" } }, h("table", { class: "kgrid" },
      h("thead", {}, head),
      h("tbody", {}, rows.length ? rows : h("tr", {}, h("td", { colspan: "10", class: "g-empty", text: k.filterCount(T.filter) || T.filter.q ? "Keine Karte passt zum Filter." : "Noch keine Karten in diesem Plan." }))),
      h("tfoot", {}, h("tr", {}, h("td", {}), h("td", { colspan: "9" }, add))))));
  };
  function labelCell(plan, c) {
    const btn = h("button", { type: "button", class: "chipbtn", "aria-label": "Labels ändern", title: "Labels ändern", style: { border: c.labels.length ? "0" : null, padding: c.labels.length ? "0" : null },
      onclick: () => popover(btn, (box) => box.append(h("h3", { text: "Labels" }), P.labelList(() => P.plan(plan.id), c.id)), { cls: "labs", onClose: () => P.render() }) },
    c.labels.length ? h("span", { class: "klabs" }, c.labels.map((i) => P.labelChip(plan, i))) : ico("plus", 14));
    return btn;
  }

  // ---------- Zeitplan ----------
  P.views.zeitplan = (body, plan) => {
    const sc = T.sched;
    const month = sc.mode === "monat";
    const from = month ? z.weekStart(z.monthStart(sc.anchor)) : z.weekStart(sc.anchor);
    const weeks = month ? 6 : 1;
    const step = (dir) => { sc.anchor = month ? z.addMonths(z.monthStart(sc.anchor), dir) : z.addDays(sc.anchor, 7 * dir); P.renderBody(); };
    const title = month ? fmtD(sc.anchor, { month: "long", year: "numeric" })
      : `${fmtD(from, { day: "numeric", month: "short" })} – ${fmtD(z.addDays(from, 6), { day: "numeric", month: "short", year: "numeric" })}`;
    const bar = h("div", { class: "zp-bar" },
      h("button", { type: "button", class: "btn sm", id: "zp-today", onclick: () => { sc.anchor = S.today; P.renderBody(); } }, "Heute"),
      h("button", { type: "button", class: "ib", id: "zp-prev", "aria-label": "Zurück", onclick: () => step(-1) }, ico("left", 20)),
      h("button", { type: "button", class: "ib", id: "zp-next", "aria-label": "Weiter", onclick: () => step(1) }, ico("right", 20)),
      h("span", { class: "title", text: title }),
      h("div", { class: "seg", role: "group", "aria-label": "Zeitraum" }, [["monat", "Monat"], ["woche", "Woche"]].map(([v, n]) => h("button", { type: "button", id: "zp-" + v, "aria-pressed": String(sc.mode === v), onclick: () => { sc.mode = v; P.renderBody(); } }, n))));
    const cards = visible(plan);
    const grid = h("div", { class: "zp-grid " + (month ? "month" : "week"), data: { from, weeks: String(weeks) } });
    for (let i = 0; i < weeks * 7; i++) {
      const key = z.addDays(from, i);
      grid.append(h("div", { class: "zc" + (month && key.slice(0, 7) !== sc.anchor.slice(0, 7) ? " out" : "") + (key === S.today ? " today" : ""), data: { k: key } }, h("span", { class: "d", text: String(+key.slice(8)) })));
    }
    const side = h("aside", { class: "zp-side", "aria-label": "Karten ohne Datum" });
    const undated = cards.filter((c) => !c.start && !c.due && !c.done).sort(k.byOrder);
    side.append(h("h3", {}, "Ohne Datum", h("span", { text: String(undated.length) })),
      h("p", { text: "Auf einen Tag ziehen, um ein Fälligkeitsdatum zu setzen." }),
      h("ul", { class: "zp-list" }, undated.map((c) => h("li", { class: "zitem", tabindex: "0", data: { id: c.id }, style: { "--c": bucketColor(plan, c) }, text: c.title || "(Ohne Titel)" }))));
    body.append(h("div", { class: "zp" }, bar,
      h("div", { class: "zp-cal" }, h("div", { class: "zp-head" }, ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((d) => h("span", { text: d }))), grid), side));
    // Balken erst nach dem Einhängen setzen, dann sind die Größen bekannt
    const rowH = grid.clientHeight / weeks, schmal = grid.clientWidth < 560;
    const lane = 26;
    const fit = month ? Math.max(1, Math.floor((rowH - 34) / lane)) : 99;
    for (let w = 0; w < weeks; w++) {
      const a = z.addDays(from, w * 7);
      const items = k.scheduleRow(cards, a, 7);
      const lanes = z.packLanes(items);
      const maxLane = Math.max(-1, ...lanes.values());
      const cap = maxLane + 1 <= fit ? fit : fit - 1;
      const more = new Array(7).fill(0);
      for (const it of items) {
        const l = lanes.get(it.id);
        if (l >= cap) { for (let d = it.from; d <= it.to; d++) more[d]++; continue; }
        const c = it.card;
        grid.append(h("div", { class: "zchip" + (k.isLate(c, S.today) ? " late" : "") + (c.done ? " done" : "") + (it.cutL ? " cutl" : "") + (it.cutR ? " cutr" : ""), tabindex: "0", data: { id: c.id }, title: c.title,
          style: { "--c": bucketColor(plan, c), left: `calc(${(it.from / 7) * 100}% + 3px)`, width: `calc(${((it.to - it.from + 1) / 7) * 100}% - 7px)`, top: `${w * rowH + 34 + l * lane}px` },
          text: c.title || "(Ohne Titel)" }));
      }
      more.forEach((n, d) => {
        if (!n) return;
        const key = z.addDays(a, d);
        const b = h("button", { type: "button", class: "zmore", text: schmal ? "+" + n : `${n} weitere`, "aria-label": `${n} weitere am ${fmtD(key, { day: "numeric", month: "long" })}`, style: { left: `calc(${(d / 7) * 100}% + 3px)`, width: `calc(${100 / 7}% - 7px)`, top: `${w * rowH + 34 + cap * lane}px` },
          onclick: () => popover(b, (box) => {
            box.append(h("h3", { text: fmtD(key, { weekday: "long", day: "numeric", month: "long" }) }));
            for (const c of cards.filter((x) => { const s = k.cardSpan(x); return s && z.diffDays(s.from, key) >= 0 && z.diffDays(key, s.to) >= 0; }))
              box.append(h("button", { type: "button", class: "pop-item", onclick: () => P.openCard(c.id) }, h("i", { class: "pdot", style: { "--c": bucketColor(plan, c) } }), h("span", { text: c.title || "(Ohne Titel)" })));
          }) });
        grid.append(b);
      });
    }
  };
  const bucketColor = (plan, c) => plan.buckets.find((b) => b.id === c.bucket)?.color || plan.color;

  // Ziehen im Zeitplan: Balken auf einen anderen Tag, Karten aus der Liste auf einen Tag, Balken zurück in die Liste
  let zd = null;
  const bodyEl = document.getElementById("pl-body");
  const dayAt = (x, y) => {
    const grid = bodyEl.querySelector(".zp-grid");
    if (!grid) return null;
    const r = grid.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    const weeks = +grid.dataset.weeks;
    const col = Math.min(6, Math.floor((x - r.left) / (r.width / 7))), row = Math.min(weeks - 1, Math.floor((y - r.top) / (r.height / weeks)));
    return z.addDays(grid.dataset.from, row * 7 + col);
  };
  bodyEl.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || T.route.view !== "zeitplan" || T.route.kind !== "plan") return;
    const n = ev.target.closest(".zchip, .zitem");
    if (!n) return;
    const card = P.card(n.dataset.id);
    if (!card) return;
    const span = k.cardSpan(card);
    const at = dayAt(ev.clientX, ev.clientY);
    zd = { pid: ev.pointerId, n, id: card.id, x0: ev.clientX, y0: ev.clientY, moved: false, fromSide: n.classList.contains("zitem"), grab: span && at ? Math.max(0, z.diffDays(span.from, at)) : 0 };
    T.drag = zd;
    bodyEl.setPointerCapture(ev.pointerId);
  });
  bodyEl.addEventListener("pointermove", (ev) => {
    if (!zd || zd.pid !== ev.pointerId) return;
    if (!zd.moved && Math.hypot(ev.clientX - zd.x0, ev.clientY - zd.y0) < 5) return;
    if (!zd.moved) {
      zd.moved = true;
      zd.ghost = h("div", { class: "tghost", text: zd.n.textContent });
      document.body.append(zd.ghost);
      zd.n.classList.add("dragging");
    }
    zd.ghost.style.left = `${ev.clientX + 12}px`; zd.ghost.style.top = `${ev.clientY + 8}px`;
    for (const c of bodyEl.querySelectorAll(".zc.drop, .zp-side.drop")) c.classList.remove("drop");
    const key = dayAt(ev.clientX, ev.clientY);
    zd.target = key ? { key } : document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".zp-side") ? { side: true } : null;
    if (key) {
      const card = P.card(zd.id);
      const span = card && k.cardSpan(card);
      const len = span && !zd.fromSide ? z.diffDays(span.from, span.to) : 0;
      const start = z.addDays(key, -zd.grab);
      for (let i = 0; i <= len; i++) bodyEl.querySelector(`.zc[data-k="${z.addDays(start, i)}"]`)?.classList.add("drop");
    } else if (zd.target?.side) bodyEl.querySelector(".zp-side")?.classList.add("drop");
  });
  const endZ = (ev, cancel) => {
    if (!zd || zd.pid !== ev.pointerId) return;
    const d = zd;
    zd = null; T.drag = null;
    try { bodyEl.releasePointerCapture(ev.pointerId); } catch { /* frei */ }
    d.ghost?.remove();
    const card = P.card(d.id);
    if (!cancel && card) {
      if (!d.moved) P.openCard(card.id);
      else if (d.target?.key) P.patchCard(card.id, d.fromSide ? { due: d.target.key } : k.dropOnDay(card, d.target.key, d.grab));
      else if (d.target?.side && !d.fromSide) P.patchCard(card.id, { start: null, due: null });
    }
    T.pending = false;
    P.render();
  };
  bodyEl.addEventListener("pointerup", (ev) => endZ(ev, false));
  bodyEl.addEventListener("pointercancel", (ev) => endZ(ev, true));
  bodyEl.addEventListener("keydown", (ev) => {
    const n = ev.target.closest?.(".zchip, .zitem");
    if (n && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); P.openCard(n.dataset.id); }
  });

  // ---------- Diagramme ----------
  const STATUS = [["Nicht begonnen", "s0"], ["In Arbeit", "s1"], ["Überfällig", "s3"], ["Erledigt", "s2"]];
  P.views.diagramme = (body, plan) => {
    const st = k.stats(visible(plan), plan, S.today);
    const box = h("div", { class: "charts", data: { sk: "charts" } });
    // Stand als Ring
    const R = 54, C = 2 * Math.PI * R;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 140 140"); svg.setAttribute("width", "150"); svg.setAttribute("height", "150"); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `Stand: ${st.total} Karten, ${st.counts[2]} erledigt`);
    const circle = (cls, len, off) => {
      const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("cx", "70"); c.setAttribute("cy", "70"); c.setAttribute("r", String(R)); c.setAttribute("fill", "none"); c.setAttribute("stroke-width", "16");
      c.setAttribute("class", cls); c.style.stroke = "var(--s)";
      c.setAttribute("stroke-dasharray", `${len} ${C - len}`); c.setAttribute("stroke-dashoffset", String(-off)); c.setAttribute("transform", "rotate(-90 70 70)");
      return c;
    };
    if (!st.total) svg.append(circle("s0", C, 0));
    let off = 0;
    st.status.forEach((n, i) => { if (!n) return; const len = (n / st.total) * C; svg.append(circle(STATUS[i][1], Math.max(0, len - 1.5), off)); off += len; });
    const txt = (y, cls, s) => { const t = document.createElementNS("http://www.w3.org/2000/svg", "text"); t.setAttribute("x", "70"); t.setAttribute("y", String(y)); t.setAttribute("text-anchor", "middle"); t.setAttribute("class", cls); t.textContent = s; return t; };
    svg.append(txt(74, "mid", String(st.total)), txt(92, "sub", st.total === 1 ? "Karte" : "Karten"));
    box.append(chart("Stand", `${st.total ? Math.round((st.counts[2] / st.total) * 100) : 0} % erledigt`, h("div", { class: "donut" }, svg,
      h("ul", { class: "legend" }, STATUS.map(([n, cls], i) => h("li", { class: cls }, h("i", {}), h("span", { text: n }), h("b", { text: String(st.status[i]) })))))));
    // Überfällig
    box.append(chart("Überfällig", "", h("div", {},
      h("div", { class: "bignum" + (st.late ? " bad" : "") }, String(st.late), h("small", { text: st.late === 1 ? "Karte über der Frist" : "Karten über der Frist" })),
      st.lateCards.length ? h("ul", { class: "mlist", style: { marginTop: "12px" } }, st.lateCards.slice(0, 6).map((c) => h("li", { class: "mrow", tabindex: "0", data: { id: c.id }, onclick: () => P.openCard(c.id) },
        P.checkBtn(c), h("span", { class: "kt", text: c.title || "(Ohne Titel)" }), h("span", { class: "where", text: P.dueText(c.due) })))) : h("p", { class: "none", text: "Alles im Plan." }))));
    // je Spalte und je Priorität
    const bars = (groups, withColor) => {
      if (!groups.some((g) => g.total)) return h("p", { class: "none", text: "Noch keine Karten." });
      const max = Math.max(1, ...groups.map((g) => g.total));
      return h("div", { class: "bars" }, groups.flatMap((g) => [
        h("span", { class: "nm", title: g.name }, withColor && g.color ? h("i", { class: "pdot", style: { "--c": g.color } }) : null, h("span", { text: g.name })),
        h("span", { class: "track", style: { width: `${Math.max(2, (g.total / max) * 100)}%` }, title: `${g.counts[0]} nicht begonnen, ${g.counts[1]} in Arbeit, ${g.counts[2]} erledigt` },
          [0, 1, 2].map((i) => (g.counts[i] ? h("i", { class: ["s0", "s1", "s2"][i], style: { flex: String(g.counts[i]) } }) : null))),
        h("span", { class: "val" }, h("b", { text: String(g.total) }), g.late ? [" · ", h("span", { class: "late", text: `${g.late} überfällig` })] : null),
      ]));
    };
    box.append(chart("Nach Spalte", "nicht begonnen, in Arbeit, erledigt", bars(st.buckets, true)), chart("Nach Priorität", "", bars(st.prios, false)));
    body.append(box);
  };
  const chart = (title, sub, content) => h("section", { class: "chart" }, h("h3", {}, h("span", { text: title }), sub ? h("small", { text: sub }) : null), content);
}
