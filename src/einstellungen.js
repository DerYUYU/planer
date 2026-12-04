// Einstellungen (Etappe 4): Darstellung, Kalender, Planen, Frames, App und Tastenkürzel.
// Planen und Frames liegen im Artefakt-Speicher, die Darstellung zusätzlich im Browser.
const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export const KEYS = [
  ["G", "Mail und zuletzt genutzter Bereich"], ["B", "Planer und Kalender wechseln"], ["T", "Heute"], ["D W M A", "Tag, Woche, Monat, Agenda"],
  ["X, 2 bis 9", "Mehrere Tage"], ["← →", "Zurück, weiter"], ["N", "Neuer Termin, im Planer neue Karte"], ["Q", "Neue Karte"],
  ["P", "Automatisch einplanen (gewählter Zeitraum)"], ["1 bis 4", "Im Plan: Board, Raster, Zeitplan, Diagramme"], ["/", "Im Planer suchen"],
  ["Entf", "Gewählten Termin löschen"], ["Esc", "Fenster schließen"], ["?", "Diese Übersicht"],
];

export function initSettings(P) {
  const { T, z, k, h, select, ask, field, durText, FCOLS, ctx } = P;
  const { S } = ctx;
  let dlg = null;

  P.openSettings = (section) => {
    dlg?.remove();
    dlg = h("dialog", { class: "kdlg settings", "aria-labelledby": "st-h" });
    dlg.addEventListener("cancel", (ev) => { ev.preventDefault(); close(); });
    dlg.addEventListener("click", (ev) => { if (ev.target === dlg) close(); });
    document.body.append(dlg);
    draw();
    dlg.showModal();
    if (section) dlg.querySelector(`#st-${section}`)?.scrollIntoView();
  };
  P.redrawSettings = () => { if (dlg?.open) draw(); };
  function close() { dlg?.close(); dlg?.remove(); dlg = null; }

  function draw() {
    const keep = dlg.querySelector(".st-body")?.scrollTop || 0;
    dlg.textContent = "";
    const st = P.settings();
    // nur Geändertes schreiben: Standardwerte bleiben Standard, auch wenn er sich später ändert
    const save = (x) => P.saveMeta({ ...T.meta, settings: { ...(T.meta.settings || {}), ...x } });
    const pref = ctx.pref;
    const body = h("div", { class: "st-body k-main" });
    dlg.append(h("header", { class: "k-head" }, h("h2", { id: "st-h", class: "k-title", style: { border: "0" }, text: "Einstellungen" }),
      h("button", { type: "button", class: "ib", id: "st-close", "aria-label": "Schließen", onclick: close }, P.ico("close", 20))), h("div", { class: "k-cols st-cols" }, body));
    const sec = (id, title, ...kids) => body.append(h("section", { class: "k-sec", id: "st-" + id }, h("h3", { text: title }), ...kids));

    // Darstellung
    const acc = h("div", { class: "swatches", role: "radiogroup", "aria-label": "Akzentfarbe" }, [["violett", "Violett"], ["blau", "Blau"], ["magenta", "Magenta"]].map(([v, n]) =>
      h("label", { class: "accsw accsw-" + v }, h("input", { type: "radio", name: "st-accent", id: "st-acc-" + v, checked: pref.accent === v, onchange: () => { pref.accent = v; ctx.savePref(); ctx.applyTheme(); } }), h("i", {}), h("span", { text: n }))));
    sec("look", "Darstellung",
      field("Design", select({ id: "st-theme", onchange: (ev) => { pref.theme = ev.target.value; ctx.savePref(); ctx.applyTheme(); } }, [["dunkel", "Dunkel"], ["hell", "Hell"], ["system", "Wie das System"]], pref.theme)),
      h("div", { class: "fld" }, h("span", { text: "Akzentfarbe" }), acc),
      chk("st-navsmall", "Navigation links eingeklappt (nur Symbole)", !!pref.navSmall, (v) => { pref.navSmall = v; ctx.savePref(); ctx.applyNav(); }));

    // Kalender
    sec("cal", "Kalender",
      chk("st-weekends", "Wochenenden in der Woche zeigen", pref.weekends !== false, (v) => { pref.weekends = v; ctx.savePref(); ctx.render(); }),
      chk("st-declined", "Abgesagte Termine zeigen", pref.showDeclined !== false, (v) => { pref.showDeclined = v; ctx.savePref(); ctx.render(); }),
      chk("st-due", "Fällige Karten im Kalender zeigen", pref.showDue !== false, (v) => { pref.showDue = v; ctx.savePref(); ctx.render(); }),
      h("div", { class: "fld" }, h("span", { text: "Kalender-Sets" }),
        h("ul", { class: "plist" }, (pref.sets || []).length ? pref.sets.map((s, i) => h("li", {}, h("span", { text: `${s.name}: ${S.cals.filter((c) => !s.hidden.includes(c.id)).length} Kalender` }),
          h("button", { type: "button", class: "linkbtn", onclick: () => { pref.sets = pref.sets.filter((_, j) => j !== i); ctx.savePref(); draw(); } }, "entfernen"))) : h("li", { class: "t-empty", text: "Noch keine. In der Kalenderliste mit „Als Set merken“ anlegen." }))));

    // Planen
    const cal = select({ id: "st-cal", onchange: (ev) => save({ blockCal: ev.target.value }) },
      [["", "Automatisch (Kalender „Planer“, sonst Hauptkalender)"], ...S.cals.filter((c) => ctx.writable(c.id) || !c.id.includes("#")).map((c) => [c.id, String(c.summary ?? c.id)])], st.blockCal || "");
    const ws = h("input", { type: "time", step: "900", id: "st-start", value: z.minToHhmm(st.workStart) });
    const we = h("input", { type: "time", step: "900", id: "st-end", value: z.minToHhmm(st.workEnd) });
    const hours = () => { const a = minOf(ws.value), b = minOf(we.value); save({ workStart: a, workEnd: Math.max(b, a + 15), workSet: true }); };
    ws.onchange = hours; we.onchange = hours;
    sec("plan", "Planen",
      field("Kalender für Zeitblöcke", cal),
      h("p", { class: "info", text: `Jetzt: ${String(S.cals.find((c) => c.id === P.blockCal())?.summary ?? "keiner")}. Blöcke im Hauptkalender bekommen die Farbe Salbei.` }),
      h("div", { class: "row" }, field("Planungszeit ab", ws), field("bis", we)),
      h("p", { class: "info", text: `Gilt jeden Tag. Standard ${z.minToHhmm(k.WORK.start)} bis ${z.minToHhmm(k.WORK.end)}.` }),
      h("div", { class: "row" },
        field("Aufschlag auf Schätzungen", select({ id: "st-buffer", onchange: (ev) => save({ buffer: +ev.target.value }) }, [["0", "kein Aufschlag"], ["0.1", "10 %"], ["0.2", "20 %"], ["0.3", "30 %"]], String(st.buffer || 0))),
        field("Dauer ohne Angabe beim Blocken", select({ id: "st-dur", onchange: (ev) => save({ defDur: +ev.target.value }) }, [15, 30, 45, 60].map((m) => [m, durText(m)]), st.defDur || 30))),
      h("p", { class: "info", text: "Der Block im Kalender wird so lang angelegt wie in der Vorschau, also mit Aufschlag. Automatisch eingeplant werden nur Karten mit eigener Dauer." }),
      field("Höchstens automatisch je Tag", select({ id: "st-automax", onchange: (ev) => save({ autoMax: +ev.target.value }) }, [1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n * 60, n === 1 ? "1 Stunde" : `${n} Stunden`]), st.autoMax || k.AUTO_MAX)),
      h("p", { class: "info", text: `Zählt nur, was der Vorschlag selbst einplant, keine vorhandenen Termine. Was nicht mehr passt, kommt auf den nächsten Tag. Standard ${k.AUTO_MAX / 60} Stunden.` }),
      field("Pause nach jedem Block", select({ id: "st-pause", onchange: (ev) => save({ pause: +ev.target.value }) }, [[0, "keine"], [5, "5 Min"], [10, "10 Min"], [15, "15 Min"]], st.pause || 0)),
      chk("st-split", "Große Aufgaben teilen (Teile ab 30 Minuten, auch über mehrere Tage)", !!st.split, (v) => save({ split: v })));

    // Frames
    const fl = h("ul", { class: "plist" }, P.frames().map((f) => h("li", {}, h("i", { class: "fdot", style: { "--f": P.fColor(f.color) } }),
      h("span", { text: `${String(f.name ?? "Frame")}: ${f.days.map((d) => WD[d]).join(", ")}, ${z.minToHhmm(f.start)} – ${z.minToHhmm(f.end)}${f.filter?.plan ? ", " + (P.plan(f.filter.plan)?.name || "Plan") : ""}` }),
      h("button", { type: "button", class: "linkbtn", onclick: () => editFrame(f) }, "ändern"))));
    if (!P.frames().length) fl.append(h("li", { class: "t-empty", text: "Noch keine Frames." }));
    sec("frames", "Frames", h("p", { class: "info", text: "Wiederkehrende Zeitfenster, zum Beispiel Fokus am Vormittag. Passende Karten landen beim automatischen Einplanen zuerst hier, im Kalender erscheinen sie gestrichelt." }),
      fl, h("button", { type: "button", class: "btn self-start", id: "st-addframe", onclick: () => editFrame(null) }, "Frame hinzufügen"));

    // App
    const app = h("div", { class: "k-sec-body" });
    ctx.installButton(app);
    sec("app", "App",
      chk("st-winfull", "Beim Öffnen der installierten App die ganze Bildschirmfläche nutzen", pref.winFull !== false, (v) => { pref.winFull = v; ctx.savePref(); if (v) ctx.fitWindow(); }),
      app,
      h("p", { class: "info", text: T.store?.kind === "db" ? "Karten, Pläne und diese Einstellungen sind privat in deinem Artefakt-Speicher gesichert." : T.note || "" }));

    // Tasten
    sec("keys", "Tastenkürzel", h("dl", { class: "hint" }, KEYS.flatMap(([kk, d]) => [h("dt", {}, kk.split(" ").map((x) => h("kbd", { text: x }))), h("dd", { text: d })])));
    body.parentNode.scrollTop = keep;
  }

  function chk(id, label, value, on) {
    return h("label", { class: "chk" }, h("input", { type: "checkbox", id, checked: value, onchange: (ev) => on(ev.target.checked) }), label);
  }
  const minOf = (v) => { const [a, b] = String(v || "0:0").split(":").map(Number); return (a || 0) * 60 + (b || 0); };

  function editFrame(frame) {
    const f = frame || { id: P.p.newId(), name: "", color: FCOLS[0][0], days: [0, 1, 2, 3, 4], start: 540, end: 720, filter: {} };
    ask({ title: frame ? "Frame ändern" : "Neuer Frame", ok: "Speichern", build: (box) => {
      const name = h("input", { type: "text", id: "fr-name", maxlength: "40", placeholder: "zum Beispiel Fokus", value: String(f.name ?? "") });
      const col = select({ id: "fr-color" }, FCOLS, P.fColor(f.color));
      const days = h("div", { class: "wdays", role: "group", "aria-label": "Wochentage" }, WD.map((n, i) => h("label", { class: "wd" }, h("input", { type: "checkbox", value: String(i), checked: f.days.includes(i) }), h("span", { text: n }))));
      const a = h("input", { type: "time", step: "900", id: "fr-start", value: z.minToHhmm(f.start) });
      const b = h("input", { type: "time", step: "900", id: "fr-end", value: z.minToHhmm(f.end) });
      const plans = P.plans();
      const planSel = select({ id: "fr-plan" }, [["", "alle Pläne"], ...plans.map((x) => [x.id, x.name])], f.filter?.plan || "");
      const prio = select({ id: "fr-prio" }, [["0", "jede"], ["2", "ab mittel"], ["3", "ab wichtig"], ["4", "nur dringend"]], String(f.filter?.minPrio || 0));
      const dur = select({ id: "fr-dur" }, [["", "jede Dauer"], ...[15, 30, 60, 90, 120].map((m) => [m, "bis " + durText(m)])], f.filter?.maxDur || "");
      box.classList.add("custom");
      box.append(h("div", { class: "row" }, field("Name", name), field("Farbe", col)), field("Wochentage", days), h("div", { class: "row" }, field("von", a), field("bis", b)),
        h("div", { class: "row" }, field("Plan", planSel), field("Priorität", prio)), field("Dauer", dur));
      if (frame) box.append(h("button", { type: "button", class: "linkbtn self-start", id: "fr-del", onclick: () => {
        P.saveMeta({ ...T.meta, frames: P.frames().filter((x) => x.id !== f.id) });
        box.closest("dialog").querySelector("#ask-no").click();
      } }, "Frame entfernen"));
      return () => {
        const s = minOf(a.value), e = minOf(b.value);
        const ds = [...days.querySelectorAll("input:checked")].map((c) => +c.value);
        if (!name.value.trim() || e <= s || !ds.length) return null;
        const filter = {};
        if (planSel.value) filter.plan = planSel.value;
        if (+prio.value) filter.minPrio = +prio.value;
        if (dur.value) filter.maxDur = +dur.value;
        return { id: f.id, name: name.value.trim(), color: col.value, days: ds, start: s, end: e, filter };
      };
    } }).then((v) => {
      if (v) P.saveMeta({ ...T.meta, frames: [...P.frames().filter((x) => x.id !== v.id), v] });
      if (dlg) draw();
    });
  }
  void k;
}
