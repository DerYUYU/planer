// Einstellungen (Etappe 4): Darstellung, Kalender, Planen, Frames, App und Tastenkürzel.
// Planen und Frames liegen im Artefakt-Speicher, die Darstellung zusätzlich im Browser.
import { UI_SIZES } from "./planfilter.js";
import { zeitText } from "./postfach.js";
import * as az from "./arbeit.js";
import { ERINNERN } from "./hinweise.js";
const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const WDL = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
export const KEYS = [
  ["Alt+1 Alt+2 Alt+3", "Kalender, Planer, Mail"], ["G", "Mail und zuletzt genutzter Bereich"], ["B", "Planer und Kalender wechseln"], ["T", "Heute"], ["D W M A", "Tag, Woche, Monat, Agenda"],
  ["X, 2 bis 9", "Mehrere Tage"], ["L", "Logbuch im Kalender ein- und ausblenden"], ["← →", "Zurück, weiter"], ["N", "Neuer Termin, im Planer neue Karte"], ["Q", "Neue Karte"], ["Strg+Umschalt+E", "Einfall in den Eingang (Allgemeine To-dos), jede Zeile eine Karte; in der App auf Wunsch in ganz Windows"],
  ["P", "Automatisch einplanen (gewählter Zeitraum)"], ["F", "Fokus-Ansicht, auch aus dem Kalender"], ["Strg+Enter", "In Karte und Fokus: erledigt und weiter"], ["1 bis 4", "Im Plan: Board, Raster, Zeitplan, Diagramme"], ["/", "Im Planer suchen"],
  ["Entf", "Gewählten Termin löschen"], ["Esc", "Fenster schließen, die Karte speichert dabei"], ["?", "Diese Übersicht"],
];

export function initSettings(P) {
  const { T, z, k, p, h, select, ask, field, durText, FCOLS, ctx } = P;
  const { S, fmtD } = ctx;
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
      field("Oberflächengröße", select({ id: "st-uisize", onchange: (ev) => { pref.uiSize = +ev.target.value; ctx.savePref(); ctx.applyTheme(); } }, UI_SIZES, pref.uiSize || 100)),
      h("p", { class: "info", text: "Vergrößert oder verkleinert Schrift, Knöpfe und Abstände in der ganzen App. Gilt auf diesem Gerät und wird mit den übrigen Einstellungen gesichert." }),
      chk("st-navsmall", "Navigation links eingeklappt (nur Symbole)", !!pref.navSmall, (v) => { pref.navSmall = v; ctx.savePref(); ctx.applyNav(); }));

    // Kalender
    sec("kalender", "Kalender",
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
    const hours = () => {
      const a = minOf(ws.value), b = minOf(we.value);
      if (!ws.value || !we.value || b < a + 15) {
        ctx.toast("Das Ende der Planungszeit muss nach dem Beginn liegen. Es gilt weiter die alte Zeit.");
        const jetzt = P.settings(); // der gespeicherte Stand, nicht der vom Öffnen des Fensters
        ws.value = z.minToHhmm(jetzt.workStart); we.value = z.minToHhmm(jetzt.workEnd);
        return;
      }
      save({ workStart: a, workEnd: b, workSet: true });
    };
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
      chk("st-split", "Große Aufgaben teilen (Teile ab 30 Minuten, auch über mehrere Tage)", !!st.split, (v) => save({ split: v })),
      field("Tag beginnt um", select({ id: "st-daystart", onchange: (ev) => save({ dayStart: +ev.target.value }) }, [0, 1, 2, 3, 4, 5, 6].map((n) => [n * 60, n ? `${z.minToHhmm(n * 60)} Uhr${n === 4 ? " (Vorschlag)" : ""}` : "Mitternacht"]), st.dayStart || 0)),
      h("p", { class: "info", id: "st-daystart-info", text: "Für Nachtarbeit: Was vor dieser Uhrzeit liegt, zählt in Mein Tag noch zum Vortag, auch bei „Von gestern offen“ und „Heute erledigt“. Der Kalender bleibt bei Mitternacht." }));

    // Arbeitszeiten
    const wo = az.wocheVon(st.arbeit, z.weekStart(S.today));
    sec("arbeit", "Arbeitszeiten",
      h("p", { class: "info", text: "Für wechselnde Schichten: je Woche und je Tag eintragen. „Automatisch einplanen“ legt nichts in diese Zeiten. Ohne Einträge ändert sich nichts." }),
      az.hatArbeit(st.arbeit) ? h("p", { id: "st-arbeit-stand", text: `Diese Woche: ${wo.map((v, i) => (v ? `${WD[i]} ${zeit(v)}` : "")).filter(Boolean).join(", ") || "frei"}` }) : null,
      h("button", { type: "button", class: "btn self-start", id: "st-arbeit-edit", onclick: () => P.arbeitBearbeiten() }, "Arbeitszeiten eintragen …"),
      az.hatArbeit(st.arbeit) ? chk("st-arbeit-zeigen", "Im Kalender zeigen", !pref.arbeitAus, (v) => { pref.arbeitAus = !v; ctx.savePref(); ctx.render(); }) : null);

    // Hinweise
    sec("hinweise", "Hinweise",
      chk("st-morgen", "Morgen-Übersicht beim ersten Öffnen am Tag", pref.morgen !== false, (v) => { pref.morgen = v; ctx.savePref(); }),
      field("Erinnerung vor einem Zeitblock", select({ id: "st-erinnern", onchange: (ev) => { pref.erinnern = +ev.target.value; ctx.savePref(); } }, [[0, "aus"], [5, "5 Minuten vorher"], [10, "10 Minuten vorher"], [15, "15 Minuten vorher"]], pref.erinnern ?? ERINNERN)),
      h("p", { class: "info", text: "Beides erscheint nur im offenen Planer, nie als Meldung von Windows." }));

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
      chk("st-winfull", "Installierte App maximiert öffnen (ganze Bildschirmfläche ohne Taskleiste)", pref.winFull !== false, (v) => { pref.winFull = v; ctx.savePref(); if (v) ctx.fitWindow(); }),
      chk("st-eingang-system", "Strg+Umschalt+E in ganz Windows: Einfall in den Eingang, auch wenn der Planer im Hintergrund ist", !!pref.eingangSystem && P.eingangSystemAn(), async (v) => {
        if (!v) { pref.eingangSystem = false; ctx.savePref(); await P.eingangSystemAus(); ctx.toast("Aus. Im Planer selbst geht Strg+Umschalt+E weiter."); return; }
        const r = await P.eingangSystem(true);
        pref.eingangSystem = r === "granted"; ctx.savePref();
        ctx.toast({ granted: "An: Strg+Umschalt+E notiert ab jetzt aus jedem Programm.", denied: "Die Erlaubnis für Kürzel ist abgelehnt. Im Fenster Berechtigungen kannst du sie einschalten.",
          busy: "Strg+Umschalt+E ist schon von einem anderen Programm belegt.", prompt: "Die Erlaubnis wurde nicht erteilt." }[r] || "Das geht nur in der installierten Planer-App.");
        if (r === "denied") P.eingangSystemRechte();
        if (r !== "granted") draw();
      }),
      app,
      h("p", { class: "info", text: T.store?.kind === "db" ? "Karten, Pläne und diese Einstellungen sind privat in deinem Artefakt-Speicher gesichert." : T.note || "" }));

    // Postfach
    const pf = h("div", { class: "k-sec-body", id: "st-postfach-box" });
    fillPostfach(pf);
    sec("postfach", "Postfach", pf,
      h("p", { class: "info", text: "Automatische Läufe legen Karten als Mail in das Gmail-Label „Planer/Eingang“. Der Planer holt sie beim Öffnen und alle 5 Minuten ab, solange sein Fenster zu sehen ist, und legt die Mail danach in den Papierkorb. Ungültige Aufträge bekommen das Label „Planer/Fehler“ und bleiben liegen." }));

    // Mail und KI: klar sagen, was an das Modell geht
    sec("ki", "Mail und KI",
      chk("st-mailki", "Posteingang von selbst ordnen (KI)", pref.mailKi === true, (v) => ctx.setMailKi(v)),
      h("p", { class: "info", id: "st-mailki-info", text: "Eingeschaltet gehen Absender, Betreff und Anriss neuer Mails (höchstens 40 auf einmal) an das KI-Modell von Claude, das sie einordnet. Bei „Antwort nötig“ geht der ganze Verlauf mit, damit ein Antwortentwurf entsteht. Gesendet wird nie von selbst. Ausgeschaltet geht nur etwas an das Modell, wenn du im Mail-Bereich selbst eine KI-Taste drückst." }));

    // Datensicherung
    const fileIn = h("input", { type: "file", id: "st-import-file", accept: ".json,application/json", hidden: true, onchange: () => importFile(fileIn) });
    sec("backup", "Datensicherung",
      h("p", { class: "info", text: "Die Sicherung enthält alle Pläne, alle Karten (auch erledigte) und die Einstellungen. Sie bleibt auf deinem Gerät und wird nirgends hin gesendet." }),
      h("div", { class: "row" },
        h("button", { type: "button", class: "btn", id: "st-export", onclick: exportBackup }, "Sicherung exportieren"),
        h("button", { type: "button", class: "btn", id: "st-import", onclick: () => fileIn.click() }, "Sicherung importieren"), fileIn),
      T.store?.kind === "db" ? h("button", { type: "button", class: "btn self-start", id: "st-platz", onclick: () => P.platzSchaffen() }, "Platz schaffen …") : null,
      h("p", { class: "info", text: "Beim Importieren wird hinzugefügt und bei gleicher Kennung überschrieben. Vorhandene Karten und Pläne, die nicht in der Datei stehen, bleiben erhalten." }));

    // Tasten
    sec("keys", "Tastenkürzel", h("dl", { class: "hint" }, KEYS.flatMap(([kk, d]) => [h("dt", {}, kk.split(" ").map((x) => h("kbd", { text: x }))), h("dd", { text: d })])));
    body.parentNode.scrollTop = keep;
  }

  /** Stand des Postfachs. Wird bei jeder Änderung neu gefüllt, ohne die übrigen Einstellungen neu zu zeichnen. */
  function fillPostfach(box) {
    const s = P.postfachStand(), an = !!s && !s.aus;
    const fokus = box.contains(document.activeElement) ? document.activeElement.id : "";
    // replaceChildren würde aus null den Text „null“ machen, daher erst filtern
    box.replaceChildren(...[
      h("div", { class: "st-pf" },
        h("p", { class: `st-pf-stand${an ? "" : " aus"}`, id: "st-postfach-stand", text: P.postfachText() }),
        an ? h("button", { type: "button", class: "btn sm", id: "st-postfach-jetzt", "aria-busy": s.laeuft ? "true" : null, onclick: () => P.postfachPruefen() }, s.laeuft ? "Prüft …" : "Jetzt prüfen") : null),
      an && s.problem ? h("p", { class: "info st-pf-bad", id: "st-postfach-problem", text: s.problem }) : null,
      an && s.hinweis ? h("p", { class: "info", id: "st-postfach-hinweis", text: s.hinweis }) : null,
      an && s.liste.length ? h("div", { class: "fld" }, h("span", { text: "Zuletzt abgelehnt (liegt in Gmail unter „Planer/Fehler“)" }),
        h("ul", { class: "plist", id: "st-postfach-fehler" }, s.liste.slice(0, 5).map((x) => h("li", {}, h("span", { text: `${x.wer}: ${x.grund}` }), x.zeit ? h("small", { text: zeitText(x.zeit) }) : null)))) : null,
      // nur Text aus der Mail: kommt allein über textContent in die Seite
      s && P.postfachAn && T.store?.kind !== "memory" ? h("label", { class: "chk" }, h("input", { type: "checkbox", id: "st-postfach-an", checked: !ctx.pref.postfachAus, onchange: (ev) => P.postfachAn(ev.target.checked) }), "Aufträge auf diesem Gerät abholen") : null,
    ].filter(Boolean));
    if (fokus) document.getElementById(fokus)?.focus();
  }
  P.zeigePostfach = () => { const box = dlg?.querySelector("#st-postfach-box"); if (box) fillPostfach(box); };

  const zeit = (v) => `${z.minToHhmm(v[0])}–${z.minToHhmm(v[1] % 1440)}`;
  /** Arbeitszeiten einer Woche eintragen, mit Blättern; gespeichert wird alles zusammen beim Übernehmen. */
  P.arbeitBearbeiten = async (montag) => {
    const alt = P.arbeit();
    let neu = alt, mo = montag || z.weekStart(S.today);
    const ok = await ask({ title: "Arbeitszeiten", ok: "Übernehmen", build: (box) => {
      const titel = h("b", { id: "az-woche", "aria-live": "polite" }), summe = h("span", { class: "info", id: "az-summe" }), fehler = h("p", { class: "err", role: "alert", id: "az-fehler" });
      const muster = h("input", { type: "checkbox", id: "az-muster" });
      const felder = WD.map((n, i) => ["von", "bis"].map((w) => h("input", { type: "time", step: "900", id: `az-${i}-${w}`, "aria-label": `${WDL[i]} ${w}`, oninput: () => rechne() })));
      const lies = () => felder.map(([a, b]) => (!a.value && !b.value ? null : a.value && b.value && a.value !== b.value ? [minOf(a.value), minOf(b.value)] : undefined));
      const rechne = () => { const v = lies(); summe.textContent = v.includes(undefined) ? "" : `${durText(az.wochenMin(v)) || "0 Min"} in dieser Woche`; };
      const fuelle = (v) => { felder.forEach(([a, b], i) => { a.value = v[i] ? z.minToHhmm(v[i][0]) : ""; b.value = v[i] ? z.minToHhmm(v[i][1] % 1440) : ""; }); rechne(); };
      const merke = () => {
        const v = lies(), i = v.indexOf(undefined);
        fehler.textContent = i < 0 ? "" : `${WDL[i]}: bitte Beginn und Ende eintragen, oder beides leer lassen.`;
        if (i >= 0) return false;
        if (muster.checked || String(v.map(String)) !== String(az.wocheVon(neu, mo).map(String))) neu = az.setzeWoche(neu, mo, v, muster.checked);
        muster.checked = false;
        return true;
      };
      const zeige = () => { titel.textContent = `KW ${z.isoWeek(mo)} · ${fmtD(mo, { day: "numeric", month: "short" })} – ${fmtD(z.addDays(mo, 6), { day: "numeric", month: "short" })}`;
        tage.forEach((n, i) => { n.textContent = `${WD[i]} ${+z.addDays(mo, i).slice(8)}.`; }); fuelle(az.wocheVon(neu, mo)); };
      const geh = (n) => { if (merke()) { mo = z.addDays(mo, 7 * n); zeige(); } };
      const tage = WD.map(() => h("span", { class: "az-t" }));
      box.append(h("div", { class: "az-nav" }, h("button", { type: "button", class: "ib", id: "az-prev", "aria-label": "Vorige Woche", onclick: () => geh(-1) }, P.ico("left", 20)), titel, h("button", { type: "button", class: "ib", id: "az-next", "aria-label": "Nächste Woche", onclick: () => geh(1) }, P.ico("right", 20))),
        h("div", { class: "az-g" }, felder.flatMap(([a, b], i) => [tage[i], a, h("span", { text: "bis" }), b, h("button", { type: "button", class: "ib sm", "aria-label": `${WDL[i]} frei`, title: "Frei", onclick: () => { a.value = b.value = ""; rechne(); } }, P.ico("close", 16))])),
        h("div", { class: "row" }, h("button", { type: "button", class: "btn sm", id: "az-vor", onclick: () => fuelle(az.wocheVon(neu, z.addDays(mo, -7))) }, "Wie Vorwoche"), summe),
        h("label", { class: "chk" }, muster, "Gilt ab jetzt jede Woche so (einzelne Tage bleiben änderbar)"),
        h("p", { class: "info", text: "Leer heißt frei. Ein Ende vor dem Beginn geht über Mitternacht." }), fehler);
      zeige();
      return () => (merke() ? true : null);
    } });
    if (!ok || neu === alt) return;
    const setz = (a) => P.saveMeta({ ...T.meta, settings: { ...(T.meta.settings || {}), arbeit: a } });
    if (await setz(neu)) { ctx.toast("Arbeitszeiten gespeichert", () => setz(alt || { woche: {}, tage: {} })); ctx.render(); if (dlg) draw(); }
  };

  P.exportBackup = () => exportBackup();
  /** Speicher voll: Sicherung anbieten, dann erledigte Karten löschen, aber nur gewählte Gruppen und nach einer zweiten Rückfrage. */
  P.platzSchaffen = async () => {
    const offen = P.offeneKarten();
    let gesichert = false;
    const v = await ask({ title: offen ? "Speicher voll" : "Platz schaffen", ok: "Weiter", build: (box) => {
      const stand = h("span", { class: "info", id: "pz-stand", role: "status" });
      const wahl = h("div", { class: "k-sec-body", role: "radiogroup", "aria-label": "Welche Karten löschen?" }, k.platzGruppen(P.cards(), P.plans(), Date.now()).map((g) =>
        h("label", { class: "chk" }, h("input", { type: "radio", name: "pz-gruppe", id: "pz-g-" + g.id, value: g.id, disabled: !g.ids.length }), `${g.name} (${g.ids.length})`)));
      box.append(...[
        offen ? h("p", { text: `${offen === 1 ? "Eine Karte konnte" : `${offen} Karten konnten`} nicht gespeichert werden, weil der Speicher voll ist. Ihr neuer Stand bleibt hier sichtbar, solange das Fenster offen ist.` }) : null,
        h("p", { class: "info", text: "Der Planer löscht nie von selbst. Speichere zuerst eine Sicherung und wähle dann, welche erledigten Karten gehen dürfen. Offene Karten sind nie dabei." }),
        h("div", { class: "row" }, h("button", { type: "button", class: "btn", id: "pz-sichern", onclick: async () => { const e = await exportBackup(); gesichert = e === true || gesichert; stand.textContent = e === "ablage" ? "Nur in der Zwischenablage: bitte erst in eine Datei einfügen." : gesichert ? "Sicherung gespeichert." : ""; } }, "Sicherung speichern"), stand),
        wahl].filter(Boolean));
      return () => { const w = wahl.querySelector("input:checked")?.value; return w ? { gruppe: w } : null; };
    } });
    if (!v) return;
    const g = k.platzGruppen(P.cards(), P.plans(), Date.now()).find((x) => x.id === v.gruppe), n = g?.ids.length; // die Gruppe kann inzwischen leer oder weg sein
    if (!n) return;
    const wort = (x) => (x === 1 ? "1 Karte" : `${x} Karten`);
    if (!(await ask({ title: `${wort(n)} endgültig löschen?`, kind: "warn", ok: "Endgültig löschen",
      text: `${g.name}: ${wort(n)} mit Notizen, Checklisten und erfassten Zeiten. Das lässt sich nicht rückgängig machen.${gesichert ? "" : " Du hast gerade keine Sicherung gespeichert."}` }))) return;
    const weg = await P.loescheKarten(g.ids);
    const rest = await P.nachschreiben();
    ctx.toast(`${wort(weg)} gelöscht${weg < n ? `, ${n - weg} nicht` : ""}.${offen ? (rest ? ` ${wort(rest)} noch nicht gespeichert.` : " Alles gespeichert.") : ""}`);
    if (dlg) draw();
  };
  async function exportBackup() {
    const json = JSON.stringify(p.buildBackup({ cards: P.cards(), meta: T.meta, ui: ctx.uiSnapshot() }), null, 2);
    const name = p.backupFileName(new Date());
    let dl = null;
    try { dl = await window.claude?.use?.("downloads"); } catch { dl = null; }
    if (dl?.save) {
      try {
        await dl.save({ filename: name, data: new Blob([json], { type: "application/json" }) });
        ctx.toast("Sicherung gespeichert");
        return true;
      } catch (e) {
        if (e?.code === "declined") return false;
        ctx.toast(e?.code === "rate_limited" ? "Es ist schon eine Speichern-Frage offen. Kurz warten und noch einmal." : "Speichern geht in dieser Ansicht nicht.");
      }
      return false;
    }
    // Rückfall ohne downloads: in die Zwischenablage
    try { await navigator.clipboard.writeText(json); ctx.toast("Speichern nicht möglich. Die Sicherung liegt in der Zwischenablage, bitte in eine Datei einfügen."); return "ablage"; /* noch keine Datei: zählt nicht als gespeichert */ }
    catch { ctx.toast("Weder Speichern noch Zwischenablage möglich."); return false; }
  }

  async function importFile(input) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > 25e6) { ctx.toast("Die Datei ist zu groß für eine Sicherung."); return; }
    let text;
    try { text = await file.text(); } catch { ctx.toast("Die Datei lässt sich nicht lesen."); return; }
    const r = p.parseBackup(text);
    if (!r.ok) { ctx.toast(r.error); return; }
    const stand = r.stand ? new Date(r.stand).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "unbekannt";
    const yes = await ask({ title: "Sicherung einspielen?", ok: "Einspielen",
      text: `${r.plans} ${r.plans === 1 ? "Plan" : "Pläne"}, ${r.cards} ${r.cards === 1 ? "Karte" : "Karten"}, Stand ${stand}. Gleiche Einträge werden überschrieben, nichts wird gelöscht.${r.verworfen ? ` ${r.verworfen === 1 ? "Ein Eintrag" : `${r.verworfen} Einträge`} mit ungültiger Kennung ${r.verworfen === 1 ? "bleibt" : "bleiben"} außen vor.` : ""}` });
    if (!yes) return;
    // erst mit bestätigtem Stand: die Sicherung wird in den geladenen Stand gemischt
    if (!T.sure) { ctx.toast("Der Planer lädt noch. Bitte gleich noch einmal einspielen."); return; }
    const m = p.mergeBackup(r.data, T.meta);
    // Einstellungen der Oberfläche liegen in meta.ui; die Sicherung enthält sie getrennt
    if (!(await P.saveMeta(m.meta))) return;
    let fehlt = 0;
    for (let i = 0; i < m.cards.length; i += 10) {
      if (i) ctx.toast(`Sicherung wird eingespielt: ${i} von ${m.cards.length} Karten`);
      fehlt += (await Promise.all(m.cards.slice(i, i + 10).map((c) => P.putCardRaw(c)))).filter((x) => !x).length;
    }
    ctx.importUi(m.ui);
    ctx.toast(`Eingespielt: ${r.plans} ${r.plans === 1 ? "Plan" : "Pläne"}, ${m.cards.length - fehlt} von ${m.cards.length} Karten.${fehlt ? ` ${fehlt} noch nicht gespeichert, der Planer versucht es weiter.` : ""}`);
    if (dlg) draw();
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
}
