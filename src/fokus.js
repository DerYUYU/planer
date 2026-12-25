// Fokus-Ansicht: Vollbild mit genau einer Karte aus der Warteschlange (Reihenfolge: karten.js focusQueue).
// Beim Öffnen und beim Weiterschalten läuft der Timer der aktuellen Karte. Esc schließt, ohne den Timer zu stoppen.
// Uhr umschaltbar: Stoppuhr oder Rest bis zur geplanten Dauer, Sekunden ausblendbar (Vorliebe im Browser, karten.js focusClock).
// Unter dem Titel steht der nächste Termin von heute; läuft die geplante Dauer hinein, wird die Zeile zum Hinweis.
import * as ts from "./tagstrahl.js";

export function initFocus(P) {
  const { T, k, h, ico, ctx, z, p, durText } = P;
  const { S, toast } = ctx;
  let cur = null; // {id, dlg, tick}

  const queue = () => k.focusQueue(P.cards(), new Map(P.plans().map((x) => [x.id, x])), P.heute(), (c) => P.blockOf(c));
  const running = (id) => { const c = P.card(id); return !!c && !c.done && !!c.runningSince; };
  const clockOpt = () => ({ rest: ctx.pref.focusRest === true, sec: ctx.pref.focusSec !== false });
  const clockNow = (c) => k.focusClock(c, Date.now(), clockOpt(), P.settings().pause || 0);
  const setPref = (x, sel) => { Object.assign(ctx.pref, x); ctx.savePref(true); draw(); cur.dlg.querySelector(sel)?.focus(); };
  const ensureRunning = (id) => { if (!running(id) && P.card(id) && !P.card(id).done) P.toggleTimer(id); };

  P.closeFocus = () => {
    if (!cur) return;
    clearInterval(cur.tick);
    const d = cur.dlg;
    cur = null;
    d.close(); d.remove();
  };

  P.openFocus = () => {
    if (cur) return;
    const q = queue();
    if (!q.length) { toast("Für heute ist alles erledigt"); return; }
    const dlg = h("dialog", { class: "fokus", "aria-label": "Fokus" });
    dlg.addEventListener("cancel", (ev) => { ev.preventDefault(); P.closeFocus(); });
    dlg.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); finish(); }
    });
    document.body.append(dlg);
    cur = { id: q[0].id, dlg, tick: setInterval(tickClock, 500) };
    ensureRunning(cur.id);
    draw();
    dlg.showModal();
    dlg.querySelector("#fo-done")?.focus();
  };

  function tickClock() {
    const el = cur?.dlg.querySelector(".fo-clock"), sub = cur?.dlg.querySelector(".fo-sub");
    const c = cur && P.card(cur.id);
    if (!el || !c) return;
    const u = clockNow(c);
    if (el.textContent !== u.text) el.textContent = u.text;
    el.classList.toggle("over", u.over);
    if (sub && sub.textContent !== u.sub) { sub.textContent = u.sub; sub.classList.toggle("over", u.over); }
    const nx = cur?.dlg.querySelector("#fo-next");
    if (nx && c) {
      const n = nextInfo(c);
      if (nx.textContent !== n.text) nx.textContent = n.text;
      nx.hidden = !n.text;
      nx.classList.toggle("warn", n.warn);
    }
  }

  /** Termine von heute: die für Mein Tag geladenen und die des Kalenders, ohne Doppelte. */
  function todayEvents() {
    const seen = new Set(), out = [];
    for (const e of [...(T.day?.key === P.heute() ? T.day.events || [] : []), ...ctx.allEvents()]) {
      const id = e.key || e.id;
      if (seen.has(id)) continue;
      seen.add(id); out.push(e);
    }
    return out;
  }
  /** Zeile „Nächster Termin in 40 Min“ und ob die geplante Dauer der Karte in diesen Termin läuft. */
  function nextInfo(card) {
    const now = Date.now();
    const planEndMs = ts.focusPlanEnd({ nowMs: now, durMin: card.durMin, loggedMs: k.loggedMs(card, now), block: P.blockOf(card) });
    const x = ts.focusNextEvent({ events: todayEvents(), nowMs: now, dayEndMs: z.planDayBounds(P.heute(), P.settings().dayStart || 0).endMs, planEndMs, isBlock: (e) => !!p.taskIdOf(e.raw) });
    if (!x) return { text: "", warn: false };
    const head = `Nächster Termin ${x.inMin < 1 ? "jetzt" : "in " + durText(x.inMin)}: ${x.title} um ${z.hhmm(x.startMs)}`;
    if (!x.overMin) return { text: head, warn: false };
    const rest = Math.max(1, Math.ceil((planEndMs - now) / 6e4));
    return { text: `${head}. Die geplante Zeit (noch ${durText(rest)}) läuft ${durText(x.overMin)} in den Termin.`, warn: true };
  }

  function go(next) {
    if (!next) { cur.id = null; draw(); return; }
    cur.id = next.id;
    ensureRunning(next.id);
    draw();
    cur.dlg.querySelector("#fo-done")?.focus();
  }
  function finish() {
    if (!cur?.id) return;
    const id = cur.id, next = k.focusNext(queue(), id);
    P.setProgress(id, 2); // mit Meldung und Rückgängig; beendet den Timer und trägt „Gebraucht“ nach
    go(next);
  }
  function skip() {
    if (!cur?.id) return;
    const id = cur.id, next = k.focusNext(queue(), id);
    if (!next) { toast("Keine weitere offene Karte"); return; }
    const c = P.card(id);
    if (c?.runningSince) P.toggleTimer(id);
    go(next);
  }

  function draw() {
    const d = cur.dlg;
    d.textContent = "";
    const card = cur.id && P.card(cur.id);
    const closeBtn = h("button", { type: "button", class: "ib", id: "fo-close", "aria-label": "Fokus schließen (Esc)", title: "Schließen (Esc), der Timer läuft weiter", onclick: P.closeFocus }, ico("close", 20));
    if (!card) {
      d.append(h("div", { class: "fo" }, h("div", { class: "fo-top" }, h("span", { class: "sp" }), closeBtn),
        h("div", { class: "fo-empty" }, h("p", { class: "fo-title", text: "Für heute ist alles erledigt" }), h("button", { type: "button", class: "btn pri", id: "fo-ok", onclick: P.closeFocus }, "Schließen"))));
      d.querySelector("#fo-ok").focus();
      return;
    }
    const plan = P.plan(card.plan);
    const pos = queue(), n = pos.length;
    const run = running(card.id);
    const body = h("div", { class: "fo-body" });
    if (card.checklist.length) {
      body.append(h("ul", { class: "fo-cl" }, card.checklist.map((x) => h("li", {}, h("label", {},
        h("input", { type: "checkbox", checked: x.done, "aria-label": x.text, onchange: (ev) => {
          const c = P.card(card.id);
          if (c) P.patchCard(c.id, { checklist: c.checklist.map((y) => (y.id === x.id ? { ...y, done: ev.target.checked } : y)) });
          draw();
          d.querySelector(`input[aria-label="${CSS.escape(x.text)}"]`)?.focus();
        } }), h("span", { text: x.text }))))));
    }
    if (card.note) body.append(h("p", { class: "fo-note", text: card.note }));
    const u = clockNow(card);
    d.append(h("div", { class: "fo" },
      h("div", { class: "fo-top" },
        plan ? h("span", { class: "fo-plan" }, h("i", { class: "pdot", style: { "--c": plan.color } }), plan.name) : null,
        card.wichtig === P.heute() ? h("span", { class: "fo-top-tag", id: "fo-wichtigste" }, ico("flag", 14), " Wichtigste heute") : null,
        h("span", { class: "sp" }), h("small", { class: "fo-count", text: `${n} offen` }), closeBtn),
      h("h2", { class: "fo-title", text: card.title || "(Ohne Titel)" }),
      nextLine(card),
      body,
      h("div", { class: "fo-clock" + (u.over ? " over" : ""), "aria-label": u.label, role: "timer", text: u.text }),
      h("p", { class: "fo-sub" + (u.over ? " over" : ""), role: "status", text: u.sub }),
      h("div", { class: "fo-mode" },
        h("div", { class: "seg", role: "group", "aria-label": "Uhr" },
          h("button", { type: "button", id: "fo-uhr", "aria-pressed": String(!u.rest), title: "Erfasste Zeit hochzählen", onclick: () => setPref({ focusRest: false }, "#fo-uhr") }, "Stoppuhr"),
          h("button", { type: "button", id: "fo-rest", "aria-pressed": String(u.rest), disabled: !u.canRest,
            title: u.canRest ? "Rest bis zur geplanten Dauer der Karte" : "Die Karte hat keine geschätzte Dauer", onclick: () => setPref({ focusRest: true }, "#fo-rest") }, "Rest")),
        h("button", { type: "button", class: "btn", id: "fo-sec", "aria-pressed": String(clockOpt().sec), title: "Sekunden zeigen oder nur Minuten", onclick: () => setPref({ focusSec: !clockOpt().sec }, "#fo-sec") }, "Sekunden")),
      h("div", { class: "fo-acts" },
        h("button", { type: "button", class: "btn", id: "fo-pause", "aria-pressed": String(!run), onclick: () => { P.toggleTimer(card.id); draw(); d.querySelector("#fo-pause")?.focus(); } },
          ico(run ? "pause" : "play", 18), run ? " Pause" : " Fortsetzen"),
        h("button", { type: "button", class: "btn pri", id: "fo-done", title: "Abhaken und weiter (Strg+Enter)", onclick: finish }, ico("check", 18), " Fertig"),
        h("button", { type: "button", class: "btn", id: "fo-skip", title: "Zur nächsten Karte, diese bleibt offen", disabled: !k.focusNext(pos, card.id), onclick: skip }, ico("right", 18), " Überspringen"))));
  }
  function nextLine(card) {
    const n = nextInfo(card);
    return h("p", { class: "fo-next" + (n.warn ? " warn" : ""), id: "fo-next", role: "status", hidden: !n.text, text: n.text });
  }
  void T;
}
