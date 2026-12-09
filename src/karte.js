// Kartendetails (Etappe 4): großes Fenster mit allen Angaben einer Karte.
// Jede Änderung wird sofort gespeichert. Texte nur als Text in die Seite.
import { closePopover } from "./dom.js";
import { istAbschliessen } from "./kuerzel.js";
import * as w from "./wiederholung.js";

export function initCard(P) {
  const { T, z, p, k, h, ico, select, popover, menu, ask, field, durText, ctx } = P;
  const { S, fmtD, toast } = ctx;
  let cur = null; // {id, dlg, parts}

  /** Liste der 25 Labels eines Plans: Name ändern, bei einer Karte an- und abwählen. */
  P.labelList = (getPlan, cardId) => {
    const box = h("div", { class: "lab-list" });
    const draw = () => {
      const plan = getPlan();
      const card = cardId ? P.card(cardId) : null;
      box.textContent = "";
      k.LABEL_COLORS.forEach(([hex, name], i) => {
        const on = !!card?.labels.includes(i);
        const btn = h("button", { type: "button", "aria-pressed": String(on), "aria-label": `${k.labelName(plan, i)} ${on ? "abwählen" : "wählen"}`, style: { "--c": hex }, disabled: !card,
          onclick: () => { const c = P.card(cardId); if (!c) return; P.patchCard(c.id, { labels: on ? c.labels.filter((x) => x !== i) : [...c.labels, i].sort((a, b) => a - b) }); draw(); } }, ico("check", 14));
        const inp = h("input", { type: "text", maxlength: "40", placeholder: name, value: String(plan?.labels?.[i] || ""), "aria-label": `Name für Label ${name}`,
          onchange: (ev) => {
            const pl = getPlan();
            if (!pl) return;
            const labels = { ...pl.labels };
            const v = ev.target.value.trim();
            if (v) labels[i] = v; else delete labels[i];
            P.savePlan({ ...pl, labels });
          } });
        box.append(h("div", { class: "lab-row" }, btn, inp));
      });
    };
    draw();
    return box;
  };

  P.openCard = (id) => {
    const card = P.card(id);
    if (!card) { toast("Die Karte gibt es nicht mehr."); return; }
    close();
    closePopover();
    const dlg = h("dialog", { class: "kdlg", "aria-label": "Karte" });
    dlg.addEventListener("cancel", (ev) => { ev.preventDefault(); close(); });
    dlg.addEventListener("click", (ev) => { if (ev.target === dlg) close(); });
    // Strg+Enter: offene Eingaben sichern, Karte erledigen und schließen; in Textfeldern (Notiz, Kommentar) gilt ihre eigene Taste
    dlg.addEventListener("keydown", (ev) => {
      if (!istAbschliessen(ev) || ev.target.closest?.("textarea, [contenteditable]")) return;
      ev.preventDefault(); ev.stopPropagation();
      const kid = cur?.id;
      close();
      const c = kid && P.card(kid);
      if (c && !c.done) P.toggleDone(c);
    }, true);
    document.body.append(dlg);
    cur = { id, dlg };
    draw(true);
    dlg.showModal();
    if (!card.title) dlg.querySelector(".k-title")?.focus();
    else dlg.querySelector(".k-close")?.focus();
  };
  function close() {
    if (!cur) return;
    const d = cur.dlg;
    // offene Eingaben vor dem Schließen sichern
    for (const n of d.querySelectorAll("input, textarea")) if (n.value !== n.defaultValue && n.dataset.save) n.dispatchEvent(new Event("change"));
    cur = null;
    d.close(); d.remove();
    P.render();
  }
  P.closeCard = close;
  /** Nach Änderungen von außen (Speicher, Kalender) das offene Fenster auffrischen. */
  P.refreshCard = () => {
    if (!cur || cur.dlg.querySelector(".pop")) return;
    const a = document.activeElement;
    if (a && cur.dlg.contains(a) && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|url|date|time)$/.test(a.type)))) return;
    draw(false);
  };

  const patch = (x) => { const n = P.patchCard(cur.id, x); draw(false); return n; };

  function draw(first) {
    if (!cur) return;
    const card = P.card(cur.id);
    if (!card) { close(); return; }
    const plan = P.plan(card.plan);
    const d = cur.dlg;
    const keep = d.querySelector(".k-cols")?.scrollTop || 0;
    const fk = d.contains(document.activeElement) ? document.activeElement.id : null;
    d.textContent = "";
    d.style.setProperty("--c", plan?.color || "var(--acc)");

    // Kopf
    const title = h("input", { type: "text", class: "k-title", id: "k-title", maxlength: "500", value: card.title, placeholder: "Titel der Karte", "aria-label": "Titel", data: { save: "1" },
      onchange: (ev) => { const v = ev.target.value.trim(); if (v && v !== card.title) patch({ title: v }); else ev.target.value = card.title; },
      onkeydown: (ev) => { if (ev.key === "Enter") { ev.preventDefault(); ev.target.blur(); } } });
    const more = h("button", { type: "button", class: "ib", id: "k-more", "aria-label": "Weitere Aktionen", title: "Weitere Aktionen", onclick: () => menu(more, [
      { label: "Kopie anlegen", icon: "plus", id: "k-copy", run: () => { const c = P.createCard({ ...card, title: card.title + " (Kopie)", checklist: undefined }); if (c) { P.patchCard(c.id, { checklist: card.checklist.map((x) => ({ ...x, id: p.newId(), done: false })), labels: card.labels, links: card.links, showChecklist: card.showChecklist }); P.openCard(c.id); } } },
      { label: card.myDay === S.today ? "Aus Mein Tag nehmen" : "Zu Mein Tag", icon: "sun", id: "k-myday", run: () => patch({ myDay: card.myDay === S.today ? null : S.today }) },
      ...(card.done && card.wichtig !== S.today ? [] : [{ label: card.wichtig === S.today ? "Nicht mehr die Wichtigste" : "Wichtigste heute", icon: "flag", id: "k-top", run: () => { P.toggleTop?.(card.id); draw(false); } }]),
      ...(card.discarded && !k.isEmptyCard(card) ? [] : ["sep"]),
      ...(card.discarded ? [] : [{ label: "Karte verwerfen", icon: "trash", kind: "warn", id: "k-discard", run: async () => { if (await P.discardCard(card)) draw(false); } }]),
      ...(k.isEmptyCard(card) ? [{ label: "Karte löschen", icon: "trash", kind: "warn", id: "k-del", run: async () => { if (await P.deleteCard(card)) close(); } }] : []),
    ], { align: "right" }) }, ico("more", 20));
    d.append(h("header", { class: "k-head" }, P.checkBtn(card, 14), title, P.timerBtn(card, 18), more,
      h("button", { type: "button", class: "ib k-close", id: "k-close", "aria-label": "Schließen", title: "Schließen (Esc)", onclick: close }, ico("close", 20))));

    if (card.discarded) d.append(h("p", { class: "k-disc", id: "k-disc" }, h("b", { text: "Verworfen" }), card.discardReason ? ": " + card.discardReason : ". Zum Wieder öffnen den Haken oben links setzen."));
    const main = h("div", { class: "k-main" });
    const side = h("aside", { class: "k-side" });
    d.append(h("div", { class: "k-cols", data: { sk: "k" } }, main, side));

    // Labels
    const labs = h("div", { class: "k-labs" }, card.labels.map((i) => P.labelChip(plan, i)));
    const labBtn = h("button", { type: "button", class: "chipbtn", id: "k-labels", onclick: () => popover(labBtn, (box) => { box.append(h("h3", { text: "Labels" }), P.labelList(() => P.plan(card.plan), card.id)); }, { cls: "labs", onClose: () => setTimeout(() => P.refreshCard(), 0) }) }, ico("flag", 14), card.labels.length ? "Labels ändern" : "Label hinzufügen");
    labs.append(labBtn);
    main.append(sec("Labels", labs));

    // Notizen
    main.append(sec("Notizen", h("textarea", { id: "k-note", maxlength: "20000", placeholder: "Notizen zur Karte", value: card.note, data: { save: "1" },
      onchange: (ev) => { if (ev.target.value !== card.note) patch({ note: ev.target.value }); } })));

    // Checkliste
    const [cd, ct] = k.checkCount(card);
    const ck = h("ul", { class: "ck" });
    card.checklist.forEach((x, i) => {
      const setList = (list) => patch({ checklist: list });
      ck.append(h("li", { class: x.done ? "done" : "" },
        h("input", { type: "checkbox", checked: x.done, "aria-label": `${x.text} erledigt`, onchange: (ev) => setList(card.checklist.map((y) => (y.id === x.id ? { ...y, done: ev.target.checked } : y))) }),
        h("input", { type: "text", id: "ck-" + x.id, maxlength: "500", value: x.text, "aria-label": "Punkt der Checkliste", data: { save: "1" },
          onchange: (ev) => { const v = ev.target.value.trim(); setList(v ? card.checklist.map((y) => (y.id === x.id ? { ...y, text: v } : y)) : card.checklist.filter((y) => y.id !== x.id)); },
          onkeydown: (ev) => { if (ev.key === "Enter") { ev.preventDefault(); ev.target.blur(); } } }),
        h("span", { class: "acts2" },
          h("button", { type: "button", class: "ib xs", "aria-label": "Nach oben", title: "Nach oben", disabled: i === 0, onclick: () => setList(k.moveItem(card.checklist, i, i - 1)) }, ico("arrowUp", 14)),
          h("button", { type: "button", class: "ib xs", "aria-label": "Nach unten", title: "Nach unten", disabled: i === card.checklist.length - 1, onclick: () => setList(k.moveItem(card.checklist, i, i + 1)) }, ico("arrowDown", 14)),
          h("button", { type: "button", class: "ib xs", "aria-label": "Punkt löschen", title: "Löschen", onclick: () => setList(card.checklist.filter((y) => y.id !== x.id)) }, ico("close", 14)))));
    });
    const ckAdd = h("input", { type: "text", id: "k-ckadd", class: "ck-add", maxlength: "500", placeholder: "Punkt hinzufügen", "aria-label": "Punkt zur Checkliste hinzufügen",
      onkeydown: (ev) => {
        if (ev.key !== "Enter") return;
        ev.preventDefault();
        const v = ev.target.value.trim();
        if (!v) return;
        ev.target.value = "";
        const c = P.card(cur.id);
        P.patchCard(c.id, { checklist: [...c.checklist, { id: p.newId(), text: v, done: false }] });
        draw(false);
        cur.dlg.querySelector("#k-ckadd")?.focus();
      } });
    main.append(sec(ct ? `Checkliste ${cd}/${ct}` : "Checkliste", h("div", { class: "k-sec-body" },
      ct ? h("div", { class: "ck-bar" }, h("i", { style: { width: `${Math.round((cd / ct) * 100)}%` } })) : null, ck, ckAdd),
    h("label", {}, h("input", { type: "checkbox", id: "k-showck", checked: card.showChecklist, onchange: (ev) => patch({ showChecklist: ev.target.checked }) }), "Auf Karte anzeigen")));

    // Verweise
    const lk = h("ul", { class: "lk" }, card.links.map((x) => h("li", {}, ico("link", 16),
      /^https:\/\//.test(x.url) ? h("a", { href: x.url, target: "_blank", rel: "noopener noreferrer", text: x.title || x.url, title: x.url }) : h("span", { text: x.title || x.url }),
      h("button", { type: "button", class: "ib xs", "aria-label": "Verweis entfernen", title: "Entfernen", onclick: () => patch({ links: card.links.filter((y) => y.id !== x.id) }) }, ico("close", 14)))));
    const lUrl = h("input", { type: "url", id: "k-lurl", placeholder: "https://…", "aria-label": "Adresse des Verweises" });
    const lName = h("input", { type: "text", id: "k-lname", maxlength: "200", placeholder: "Name (frei)", "aria-label": "Name des Verweises" });
    const lErr = h("p", { class: "k-err" });
    const addLink = () => {
      const url = lUrl.value.trim();
      if (!/^https:\/\/[^\s]+$/.test(url)) { lErr.textContent = "Bitte eine Adresse mit https:// eingeben."; return; }
      patch({ links: [...card.links, { id: p.newId(), url, title: lName.value.trim() }] });
    };
    for (const n of [lUrl, lName]) n.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); addLink(); } };
    main.append(sec("Verweise und Anhänge", h("div", { class: "k-sec-body" }, lk,
      h("div", { class: "lk-add" }, lUrl, lName, h("button", { type: "button", class: "btn sm", id: "k-ladd", onclick: addLink }, "Hinzufügen")), lErr,
      h("p", { class: "info", text: "Anhänge als Verweis, zum Beispiel ein Link zu Google Drive oder zur Mail." }))));

    // Kommentare
    const cm = h("ul", { class: "cm" }, [...card.comments].reverse().map((x) => h("li", {},
      h("div", { class: "when" }, h("span", { text: new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: z.TZ }).format(new Date(x.at || 0)) }),
        h("button", { type: "button", class: "ib xs", "aria-label": "Kommentar löschen", title: "Löschen", onclick: () => patch({ comments: card.comments.filter((y) => y.id !== x.id) }) }, ico("close", 14))),
      h("p", { text: String(x.text ?? "") }))));
    const cmIn = h("textarea", { id: "k-cmadd", maxlength: "5000", placeholder: "Kommentar schreiben", "aria-label": "Neuer Kommentar" });
    const addCm = () => { const v = cmIn.value.trim(); if (!v) return; cmIn.value = ""; patch({ comments: [...card.comments, { id: p.newId(), text: v, at: Date.now() }] }); };
    cmIn.onkeydown = (ev) => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); addCm(); } };
    main.append(sec("Kommentare", h("div", { class: "k-sec-body" }, h("div", { class: "cm-add" }, cmIn, h("button", { type: "button", class: "btn sm", id: "k-cmbtn", onclick: addCm }, "Kommentieren")), cm)));

    // Seite: Plan, Spalte, Fortschritt, Priorität, Daten
    const plans = P.plans();
    const planSel = select({ id: "k-plan", onchange: (ev) => {
      const to = P.plan(ev.target.value);
      if (!to?.buckets.length) return;
      const last = P.cardsOf(to.id).filter((c) => c.bucket === to.buckets[0].id).reduce((m, c) => Math.max(m, c.order), 0);
      // Labels gehören zum Plan: beim Umzug behalten die Nummern ihre Farbe
      patch({ plan: to.id, bucket: to.buckets[0].id, order: last + k.ORDER_STEP });
    } }, plans.map((x) => [x.id, x.name]), card.plan);
    const bucketSel = select({ id: "k-bucket", onchange: (ev) => {
      const last = P.cardsOf(card.plan).filter((c) => c.bucket === ev.target.value).reduce((m, c) => Math.max(m, c.order), 0);
      patch({ bucket: ev.target.value, order: last + k.ORDER_STEP });
    } }, (plan?.buckets || []).map((b) => [b.id, b.name]), card.bucket);
    const progSel = select({ id: "k-progress", onchange: (ev) => patch({ progress: +ev.target.value }) }, k.PROGRESS.map((n, i) => [i, n]), card.progress);
    const prioSel = select({ id: "k-prio", onchange: (ev) => patch({ prio: +ev.target.value }) }, k.PRIO_ORDER.map((v) => [v, k.PRIOS[v]]), card.prio);
    const startIn = h("input", { type: "date", id: "k-start", value: card.start || "", onchange: (ev) => patch({ start: ev.target.value || null }) });
    const dueIn = h("input", { type: "date", id: "k-due", value: card.due || "", class: k.isLate(card, S.today) ? "late" : "", onchange: (ev) => patch({ due: ev.target.value || null }) });
    const repSel = select({ id: "k-repeat", onchange: (ev) => {
      const v = ev.target.value || null;
      const extra = {};
      // Wochentage: Tag der Fälligkeit (oder heute) vorbelegen; x-mal pro Woche: dreimal, fällig am Sonntag
      if (v === "days" && !card.repeatDays?.length) extra.repeatDays = [z.weekday(card.due || card.start || S.today)];
      if (v === "perweek") Object.assign(extra, { perWeek: card.perWeek || 3, round: 1, due: card.due || w.weekEnd(S.today) });
      patch({ repeat: v, ...extra });
    } }, k.REPEATS, card.repeat || "");
    const repDays = card.repeat === "days" ? h("div", { class: "wdays", id: "k-repdays", role: "group", "aria-label": "Wochentage" }, w.WD_SHORT.map((t, i) => {
      const on = (card.repeatDays || []).includes(i);
      return h("button", { type: "button", class: "wday", "aria-pressed": on ? "true" : "false", text: t, onclick: () => {
        const next = on ? card.repeatDays.filter((x) => x !== i) : [...(card.repeatDays || []), i].sort();
        if (next.length) patch({ repeatDays: next });
      } });
    }), h("button", { type: "button", class: "wday wide", text: "Arbeitstage", title: "Nur Montag bis Freitag", onclick: () => patch({ repeatDays: [0, 1, 2, 3, 4] }) })) : "";
    const perWeek = card.repeat === "perweek" ? h("div", { class: "row2" },
      field("Wie oft pro Woche", select({ id: "k-perweek", onchange: (ev) => patch({ perWeek: +ev.target.value, round: Math.min(card.round || 1, +ev.target.value) }) }, [1, 2, 3, 4, 5, 6, 7].map((n) => [n, n + "-mal"]), card.perWeek || 3)),
      h("p", { class: "info", id: "k-perweektext", text: w.perWeekText(card.round, card.perWeek) + ". Fällig bis Sonntag, der Tag ist egal." })) : "";
    const durSel = select({ id: "k-dur", onchange: (ev) => patch({ durMin: +ev.target.value || null }) }, [["", "ohne Schätzung"], ...[15, 30, 45, 60, 90, 120, 180, 240, 360, 480].map((m) => [m, durText(m)])], card.durMin || "");
    const spentIn = h("input", { type: "number", id: "k-spent", min: "1", max: "1440", step: "5", placeholder: "Min.", value: card.spentMin || "", onchange: (ev) => patch({ spentMin: k.spentOk(ev.target.value) }) });
    const sLine = k.spentLine(card);
    side.append(
      field("Plan", planSel), field("Spalte", bucketSel),
      h("div", { class: "row2" }, field("Fortschritt", progSel), field("Priorität", prioSel)),
      h("div", { class: "row2" }, field("Start", startIn), field("Fällig", dueIn)),
      field("Wiederholen", repSel), repDays, perWeek,
      card.repeat && !card.due && !card.start ? h("p", { class: "info", text: "Ohne Datum beginnt die Wiederholung beim Erledigen ab heute." }) : "",
      h("div", { class: "row2" }, field("Dauer (für das Einplanen)", durSel), field("Gebraucht (Min.)", spentIn)),
      sLine ? h("p", { class: "info", id: "k-spentline", text: sLine }) : "",
      h("p", { class: "info", id: "k-logged", text: "Erfasste Zeit: " + (k.loggedText(k.loggedMs(card)) || "keine") + (card.runningSince ? " (Timer läuft)" : "") }),
      h("hr", {}), blockSection(card),
    );
    const src = card.source;
    if (src?.kind === "mail") side.append(h("hr", {}), h("p", { class: "info" }, "Aus einer Mail angelegt. ", typeof src.link === "string" && src.link.startsWith("https://") ? h("a", { href: src.link, target: "_blank", rel: "noopener noreferrer", text: "In Gmail öffnen" }) : null));
    if (src?.kind === "postfach") side.append(h("hr", {}), h("p", { class: "info", id: "k-postfach", style: { "overflow-wrap": "anywhere" }, text: `Über das Postfach angelegt (${String(src.kennung ?? "").slice(0, 80)}).` }));
    side.append(h("p", { class: "info", text: `Angelegt ${card.createdAt ? new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: z.TZ }).format(new Date(card.createdAt)) : "früher"}${card.done && card.doneAt ? ", erledigt " + new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: z.TZ }).format(new Date(card.doneAt)) : ""}.` }));

    const cols = d.querySelector(".k-cols");
    if (!first) cols.scrollTop = keep;
    if (fk) d.querySelector("#" + CSS.escape(fk))?.focus({ preventScroll: true });
  }

  function sec(title, ...kids) {
    const [body, ...extra] = kids;
    return h("section", { class: "k-sec" }, h("h3", {}, h("span", { text: title }), h("span", { class: "sp" }), ...extra), body);
  }

  // Zeitblock im Kalender
  function blockSection(card) {
    const box = h("div", { class: "k-block" });
    const b = P.blockOf(card);
    const parts = Array.isArray(card.parts) ? card.parts : [];
    if (b) {
      const when = (x) => `${fmtD(z.dayKey(x.startMs), { weekday: "short", day: "numeric", month: "short" })}, ${z.hhmm(x.startMs)} – ${z.hhmm(x.endMs)}`;
      box.append(h("p", { class: "info" }, h("b", { text: "Im Kalender geblockt: " }), when(b)),
        ...parts.map((x) => h("p", { class: "info", text: "Weiterer Teil: " + when(x) })),
        h("div", { class: "row2" },
          h("button", { type: "button", class: "btn", id: "k-goblock", onclick: () => { close(); ctx.showEvent(z.dayKey(b.startMs), b.e?.key); } }, ico("cal", 16), "Zeigen"),
          h("button", { type: "button", class: "btn", id: "k-unblock", onclick: () => { P.removeBlock(card).then(() => draw(false)); } }, "Aus dem Kalender")));
      box.append(h("button", { type: "button", class: "btn", id: "k-reblock", onclick: () => openBlockForm(box, card, b) }, "Verschieben"));
      return box;
    }
    box.append(h("button", { type: "button", class: "btn pri", id: "k-block", onclick: () => openBlockForm(box, card, null) }, ico("clock", 16), "Zeit im Kalender blocken"));
    return box;
  }

  async function openBlockForm(box, card, existing) {
    box.textContent = "";
    const dur = existing ? Math.round((existing.endMs - existing.startMs) / 6e4) : card.durMin || P.settings().defDur || 30;
    const date = h("input", { type: "date", id: "kb-date" });
    const time = h("input", { type: "time", id: "kb-time", step: "900" });
    const len = select({ id: "kb-dur" }, [15, 30, 45, 60, 90, 120, 180, 240].map((m) => [m, durText(m)]), [15, 30, 45, 60, 90, 120, 180, 240].includes(dur) ? dur : 60);
    const err = h("p", { class: "k-err" });
    const note = h("p", { class: "info", text: "Suche die nächste freie Lücke." });
    box.append(h("div", { class: "row2" }, field("Tag", date), field("Uhrzeit", time)), field("Dauer", len), note, err,
      h("div", { class: "row2" },
        h("button", { type: "button", class: "btn", id: "kb-cancel", onclick: () => draw(false) }, "Abbrechen"),
        h("button", { type: "button", class: "btn pri", id: "kb-ok", onclick: async () => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value) || !/^\d{2}:\d{2}$/.test(time.value)) { err.textContent = "Bitte Tag und Uhrzeit angeben."; return; }
          const [hh, mm] = time.value.split(":").map(Number);
          const startMs = z.wallToMs(date.value, hh * 60 + mm);
          const c = P.card(card.id);
          if (!c) return;
          draw(false);
          await P.createBlock(c, startMs, +len.value);
          draw(false);
        } }, existing ? "Verschieben" : "Blocken")));
    const fill = (ms) => { date.value = z.dayKey(ms); time.value = z.hhmm(ms); };
    if (existing) { fill(existing.startMs); note.textContent = ""; return; }
    fill(z.wallToMs(S.today, Math.min(22 * 60, z.snapDown(z.wallMinutes(Date.now()), 15) + 15)));
    try {
      const slot = await P.suggestSlot(card, +len.value);
      if (!box.isConnected) return;
      if (slot) { fill(slot); note.textContent = "Vorschlag: die nächste freie Lücke in deiner Planungszeit."; }
      else note.textContent = "Heute und morgen ist keine Lücke frei. Bitte selbst eine Zeit wählen.";
    } catch { if (box.isConnected) note.textContent = "Die Termine ließen sich nicht prüfen. Bitte selbst eine Zeit wählen."; }
  }
  void ask; void T;
}
