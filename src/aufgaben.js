// Planer, Etappe 2: Aufgaben in der Seitenleiste, Zeitblöcke im Kalender,
// „Tag planen“ und Einstellungen. Wird von app.js mit initTasks(ctx) gestartet.
// Texte aus Speicher und Kalender kommen nur per textContent in die Seite.
import * as z from "./zeit.js";
import * as p from "./planer.js";
import { openStore } from "./speicher.js";

const DURS = [15, 30, 45, 60, 90, 120, 180, 240];
const FCOLS = [["#7986cb", "Lavendel"], ["#33b679", "Salbei"], ["#f6bf26", "Gelb"], ["#f4511e", "Mandarine"], ["#039be5", "Pfau"], ["#8e24aa", "Traube"], ["#616161", "Graphit"]];
const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const durText = (m) => (m >= 60 ? `${Math.floor(m / 60)} Std${m % 60 ? " " + (m % 60) + " Min" : ""}` : `${m} Min`);

export function initTasks(ctx) {
  const { S, el, fmtD, toast, $ } = ctx;
  const T = {
    store: null, tasks: new Map(), meta: {}, loaded: false, note: "",
    list: ctx.pref.taskList || "*", sort: ctx.pref.taskSort || "faellig", query: "", showDone: false,
    drag: null, plan: null,
  };
  const settings = () => ({ workStart: 480, workEnd: 1080, buffer: 0, defDur: 30, blockCal: "", ...(T.meta.settings || {}) });
  const lists = () => (Array.isArray(T.meta.lists) ? T.meta.lists : []).filter((l) => l && typeof l.id === "string");
  const frames = () => (Array.isArray(T.meta.frames) ? T.meta.frames : []).filter((f) => f && typeof f.id === "string" && Array.isArray(f.days));
  const fColor = (c) => (FCOLS.some(([v]) => v === c) ? c : FCOLS[0][0]);

  // ---------- Speicher ----------
  async function start() {
    T.store = await openStore(window.claude);
    T.note = T.store.note;
    let timer = setTimeout(() => { if (!T.loaded) { T.note = "Die Aufgaben lassen sich gerade nicht laden."; renderTasks(); } }, 10000);
    T.store.onTasks((list, meta) => {
      T.tasks = new Map(list.filter((t) => t && typeof t.id === "string").map((t) => [t.id, t]));
      if (!meta?.fromCache) { T.loaded = true; clearTimeout(timer); timer = 0; if (T.store.kind === "db") T.note = ""; }
      T.loaded = true;
      renderTasks(); ctx.schedule();
    }, (e) => { T.note = "Aufgaben: Speicher nicht erreichbar (" + String(e?.code || "Fehler") + ")."; renderTasks(); });
    T.store.onMeta((m) => { T.meta = m || {}; renderTasks(); ctx.schedule(); }, () => {});
  }
  const saveTask = (t) => {
    T.tasks.set(t.id, t);
    renderTasks(); ctx.schedule();
    return T.store.putTask(t).catch((e) => toast(e?.code === "quota_exceeded" ? "Speicher voll: bitte erledigte Aufgaben löschen." : "Aufgabe nicht gespeichert (" + String(e?.code || "Fehler") + ")."));
  };
  const saveMeta = (m) => { T.meta = m; renderTasks(); return T.store.setMeta(m).catch(() => toast("Einstellungen nicht gespeichert.")); };

  function createTask(init) {
    const t = {
      id: p.newId(), title: String(init.title || "").slice(0, 500) || "(Ohne Titel)", note: String(init.note || "").slice(0, 5000),
      durMin: init.durMin || null, due: init.due || null, prio: init.prio || 0,
      list: init.list || (lists().some((l) => l.id === T.list) ? T.list : "eingang"),
      done: false, createdAt: Date.now(), block: null,
    };
    if (init.source && typeof init.source === "object") t.source = init.source;
    saveTask(t);
    return t;
  }

  // ---------- Zeitblöcke ----------
  const blocks = () => p.findBlocks(ctx.allEvents(true));
  function blockCal() {
    const set = settings().blockCal;
    if (set && S.cals.some((c) => c.id === set)) return set;
    const pl = S.cals.find((c) => String(c.summary ?? "").trim().toLowerCase() === "planer");
    if (pl) return pl.id;
    const main = S.cals.find((c) => ctx.writable(c.id) && !c.id.includes("#") && !c.id.includes("@group."))
      || S.cals.find((c) => ctx.writable(c.id)) || S.cals.find((c) => !c.id.includes("#"));
    return main?.id || "";
  }
  const ownBlockCal = () => String(S.cals.find((c) => c.id === blockCal())?.summary ?? "").trim().toLowerCase() === "planer";

  async function createBlock(task, startMs) {
    if (!S.mcp) { toast("Keine Verbindung zu Google Kalender."); return; }
    const calId = blockCal();
    if (!calId) { toast("Kein Kalender zum Einplanen gefunden."); return; }
    const dur = (task.durMin || settings().defDur || 30) * 6e4;
    const endMs = startMs + dur;
    const input = { calendarId: calId, summary: p.blockSummary(task.title, task.done), description: p.blockDescription(task), ...z.timedInput(startMs, endMs) };
    if (!ownBlockCal()) input.colorId = "2";
    const fake = ctx.addLocalEvent(calId, { id: "neu-" + task.id, summary: input.summary, description: input.description, colorId: input.colorId, organizer: { self: true }, start: { dateTime: new Date(startMs).toISOString() }, end: { dateTime: new Date(endMs).toISOString() } });
    const t = { ...task, block: { calId, eventId: null, startMs, endMs, at: Date.now() } };
    saveTask(t);
    const res = await ctx.write("create_event", input, `Eingeplant: ${fmtD(z.dayKey(startMs), { weekday: "short" })} ${z.hhmm(startMs)}`, () => {
      ctx.removeLocalEvent(fake);
      saveTask({ ...T.tasks.get(task.id), block: null });
    });
    const id = res?.payload?.id;
    if (typeof id === "string" && T.tasks.get(task.id)?.block) saveTask({ ...T.tasks.get(task.id), block: { ...T.tasks.get(task.id).block, eventId: id } });
  }

  async function removeBlock(task, ev) {
    const e = ev || blocks().get(task.id);
    saveTask({ ...task, block: null });
    if (!e) return;
    ctx.removeLocalEvent(e);
    await ctx.write("delete_event", { calendarId: e.calId, eventId: e.id }, "Aus dem Kalender genommen");
  }

  /** Aufruf aus app.js, wenn ein Termin gelöscht wurde. */
  function onEventDeleted(e) {
    const id = p.taskIdOf(e.raw);
    const t = id && T.tasks.get(id);
    if (t?.block) saveTask({ ...t, block: null });
  }

  /** Aufruf aus app.js nach neuen Kalenderdaten: verschwundene Blöcke zurück in die Liste. */
  function onEvents() {
    if (!T.loaded || !S.mcp) return;
    const map = blocks();
    const { from, days } = z.viewRange(S.view, S.anchor);
    const a = z.wallToMs(from, 0), b = z.wallToMs(z.addDays(from, days), 0);
    for (const t of T.tasks.values()) {
      const bl = t.block;
      if (!bl || map.has(t.id)) continue;
      const d = S.data.get(bl.calId);
      if (!d || d.error || d.sig !== `${from}/${days}` || Date.now() - (bl.at || 0) < 90000) continue;
      if (bl.startMs >= a && bl.startMs < b) saveTask({ ...t, block: null });
    }
    renderTasks();
  }

  async function toggleDone(task) {
    const done = !task.done;
    saveTask({ ...task, done, doneAt: done ? Date.now() : null });
    const e = blocks().get(task.id);
    if (e && ctx.editable(e) && S.mcp) {
      await ctx.write("update_event", { calendarId: e.calId, eventId: e.id, summary: p.blockSummary(task.title, done) }, done ? "Erledigt" : "Wieder offen");
    } else toast(done ? "Erledigt" : "Wieder offen", () => toggleDone({ ...task, done }));
  }

  // ---------- Liste in der Seitenleiste ----------
  const slot = $("aufgaben");
  slot.hidden = false;
  slot.innerHTML = `
    <div class="t-head"><b>Aufgaben</b><span class="t-count" id="t-count"></span>
      <button type="button" class="ib sm" id="t-plan" title="Tag planen (P)" aria-label="Tag planen"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7 2h2v2h6V2h2v2h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2zm-2 7v10h14V9zm4.6 8.4-3-3 1.4-1.4 1.6 1.6 4.6-4.6 1.4 1.4z"/></svg></button></div>
    <div class="t-lists" id="t-lists" role="tablist" aria-label="Listen"></div>
    <form class="t-add" id="t-addform"><input type="text" id="t-quick" placeholder="Aufgabe hinzufügen, z. B. Bericht 45m !2 morgen" aria-label="Neue Aufgabe" maxlength="500" autocomplete="off"></form>
    <div class="t-tools"><input type="search" id="t-search" placeholder="Suchen" aria-label="Aufgaben suchen">
      <select id="t-sort" aria-label="Sortieren"><option value="faellig">Fälligkeit</option><option value="prio">Priorität</option><option value="neu">Neueste</option><option value="titel">Titel</option></select>
      <label class="t-done"><input type="checkbox" id="t-showdone"> Erledigte</label></div>
    <p class="t-note" id="t-note" hidden></p>
    <ul class="t-list" id="t-list" aria-label="Aufgaben"></ul>`;
  $("t-sort").value = T.sort;
  $("t-sort").onchange = () => { T.sort = $("t-sort").value; ctx.pref.taskSort = T.sort; ctx.savePref(); renderTasks(); };
  $("t-search").oninput = () => { T.query = $("t-search").value; renderTasks(); };
  $("t-showdone").onchange = () => { T.showDone = $("t-showdone").checked; renderTasks(); };
  $("t-plan").onclick = () => openPlan();
  $("t-addform").onsubmit = (ev) => {
    ev.preventDefault();
    const q = p.parseQuick($("t-quick").value, S.today);
    if (!q.title) return;
    createTask({ ...q, due: q.due || ({ heute: S.today, morgen: z.addDays(S.today, 1) }[T.list] || null) });
    $("t-quick").value = "";
  };

  function renderLists() {
    const box = $("t-lists");
    box.textContent = "";
    const all = [["*", "Alle"], ...p.FIXED, ["eingang", "Eingang"], ...lists().map((l) => [l.id, String(l.name ?? "Liste")])];
    if (!all.some(([id]) => id === T.list)) T.list = "*";
    const open = [...T.tasks.values()].filter((t) => !t.done);
    for (const [id, name] of all) {
      const fixed = p.FIXED.some(([f]) => f === id);
      const n = fixed ? open.filter((t) => p.inList(t, id, S.today)).length : 0;
      if (id === "ueberfaellig" && !n && T.list !== id) continue;
      const b = el("button", "pill" + (id === "ueberfaellig" ? " late" : ""), name);
      if (n) b.append(el("span", "pn", String(n)));
      b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(id === T.list));
      b.onclick = () => { T.list = id; ctx.pref.taskList = id; ctx.savePref(); renderTasks(); };
      box.append(b);
    }
    const add = el("button", "pill add", "+ Liste");
    add.type = "button"; add.title = "Neue Liste";
    add.onclick = () => {
      const f = el("form", "pill-form");
      const i = el("input"); i.type = "text"; i.maxLength = 60; i.placeholder = "Name der Liste"; i.setAttribute("aria-label", "Name der neuen Liste");
      f.append(i);
      f.onsubmit = (ev) => {
        ev.preventDefault();
        const name = i.value.trim();
        if (name) { const l = { id: p.newId(), name }; saveMeta({ ...T.meta, lists: [...lists(), l] }); T.list = l.id; }
        renderTasks();
      };
      i.onblur = () => setTimeout(renderTasks, 150);
      add.replaceWith(f); i.focus();
    };
    box.append(add);
  }

  function renderTasks() {
    renderLists();
    const note = $("t-note");
    note.hidden = !T.note; note.textContent = T.note;
    const ul = $("t-list");
    ul.textContent = "";
    const all = [...T.tasks.values()];
    const map = blocks();
    const shown = p.sortTasks(all, { by: T.sort, dayKey: S.today, query: T.query, showDone: T.showDone, list: T.list });
    $("t-count").textContent = String(all.filter((t) => !t.done).length || "");
    if (!T.loaded) { ul.append(el("li", "t-empty", "Wird geladen.")); return; }
    if (!shown.length) { ul.append(el("li", "t-empty", T.query ? "Nichts gefunden." : "Keine offenen Aufgaben. Oben eintippen und Enter drücken.")); return; }
    for (const t of shown) {
      const li = el("li", "task" + (t.done ? " done" : ""));
      li.dataset.id = t.id;
      li.tabIndex = 0;
      const chk = el("button", "tchk");
      chk.type = "button";
      chk.setAttribute("aria-label", t.done ? "Wieder öffnen" : "Erledigt");
      chk.setAttribute("aria-pressed", String(!!t.done));
      chk.onclick = (ev) => { ev.stopPropagation(); toggleDone(t); };
      const body = el("div", "tbody");
      body.append(el("span", "ttl", t.title || "(Ohne Titel)"));
      const meta = el("span", "tmeta");
      if (t.prio) meta.append(el("span", "prio p" + t.prio, "!".repeat(t.prio)));
      if (t.due) {
        const d = z.diffDays(S.today, t.due);
        meta.append(el("span", "due" + (d < 0 && !t.done ? " late" : d === 0 ? " today" : ""), d === 0 ? "heute" : d === 1 ? "morgen" : d === -1 ? "gestern" : fmtD(t.due, { day: "numeric", month: "short" })));
      }
      if (t.durMin) meta.append(el("span", null, durText(t.durMin)));
      const be = map.get(t.id);
      const bs = be ? be.startMs : t.block?.startMs;
      if (bs) meta.append(el("span", "plan", `${fmtD(z.dayKey(bs), { weekday: "short" }).replace(".", "")} ${z.hhmm(bs)}`));
      if (t.source?.kind === "mail") meta.append(el("span", null, "aus Mail"));
      body.append(meta);
      li.append(chk, body);
      ul.append(li);
    }
  }

  // Ziehen aus der Liste in den Kalender
  $("t-list").addEventListener("pointerdown", (ev) => {
    const li = ev.target.closest(".task");
    if (!li || ev.button !== 0 || ev.target.closest(".tchk")) return;
    const t = T.tasks.get(li.dataset.id);
    if (!t) return;
    T.drag = { t, id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, moved: false, li, target: null };
    li.setPointerCapture(ev.pointerId);
  });
  $("t-list").addEventListener("pointermove", (ev) => {
    const d = T.drag;
    if (!d || d.id !== ev.pointerId) return;
    if (!d.moved && Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 6) return;
    if (!d.moved) {
      d.moved = true;
      d.ghost = el("div", "tghost", d.t.title || "(Ohne Titel)");
      document.body.append(d.ghost);
      d.li.classList.add("dragging");
    }
    d.ghost.style.left = `${ev.clientX + 12}px`;
    d.ghost.style.top = `${ev.clientY + 8}px`;
    clearMark(d);
    d.target = null;
    const hit = document.elementFromPoint(ev.clientX, ev.clientY);
    const col = hit?.closest(".col");
    const cell = hit?.closest(".mc") || null;
    const allcell = hit?.closest(".alls");
    const { from } = z.viewRange(S.view, S.anchor);
    if (col) {
      const r = col.getBoundingClientRect();
      const dur = d.t.durMin || settings().defDur || 30;
      const m = Math.max(0, Math.min(1440 - dur, z.snap((ev.clientY - r.top) / ctx.PXMIN - dur / 2, 15)));
      const key = z.addDays(from, +col.dataset.i);
      d.target = { kind: "time", startMs: z.wallToMs(key, m) };
      d.mark = el("div", "sel-new", `${z.minToHhmm(m)} – ${z.minToHhmm(m + dur)}`);
      d.mark.style.top = `${m * ctx.PXMIN}px`;
      d.mark.style.height = `${Math.max(dur * ctx.PXMIN, 14)}px`;
      col.append(d.mark);
    } else if (cell || allcell) {
      let key;
      if (cell) key = z.addDays(from, +cell.dataset.i);
      else { const r = allcell.getBoundingClientRect(); const n = z.viewRange(S.view, S.anchor).days; key = z.addDays(from, Math.min(n - 1, Math.max(0, Math.floor((ev.clientX - r.left) / (r.width / n))))); }
      d.target = { kind: "due", key };
      (cell || allcell).classList.add("droptarget");
      d.markEl = cell || allcell;
    }
  });
  function clearMark(d) { d.mark?.remove(); d.mark = null; d.markEl?.classList.remove("droptarget"); d.markEl = null; }
  function endTaskDrag(ev, cancel) {
    const d = T.drag;
    if (!d || d.id !== ev.pointerId) return;
    T.drag = null;
    clearMark(d); d.ghost?.remove(); d.li.classList.remove("dragging");
    if (cancel) return;
    if (!d.moved) { ctx.anchorTo(d.li.getBoundingClientRect()); openTask(d.t); return; }
    if (d.target?.kind === "time") createBlock(d.t, d.target.startMs);
    else if (d.target?.kind === "due") { saveTask({ ...d.t, due: d.target.key }); toast(`Fällig: ${fmtD(d.target.key, { weekday: "short", day: "numeric", month: "short" })}`); }
  }
  $("t-list").addEventListener("pointerup", (ev) => endTaskDrag(ev, false));
  $("t-list").addEventListener("pointercancel", (ev) => endTaskDrag(ev, true));
  $("t-list").addEventListener("keydown", (ev) => {
    const li = ev.target.closest(".task");
    if (!li) return;
    const t = T.tasks.get(li.dataset.id);
    if (ev.key === "Enter") { ev.preventDefault(); openTask(t); }
    else if (ev.key === " ") { ev.preventDefault(); toggleDone(t); }
  });

  // ---------- Aufgabe im Detailbereich ----------
  function openTask(task) {
    const P = ctx.panel;
    P.open({ mode: "task", taskId: task.id }, "Aufgabe", "#33b679");
    const box = P.body();
    box.textContent = "";
    const field = (label, input) => { const l = el("label", "fld"); l.append(el("span", null, label), input); return l; };
    const title = el("input"); title.type = "text"; title.id = "tk-title"; title.maxLength = 500; title.value = task.title;
    title.className = "big"; title.setAttribute("aria-label", "Titel");
    const note = el("textarea"); note.id = "tk-note"; note.value = task.note || ""; note.maxLength = 5000;
    const list = el("select"); list.id = "tk-list";
    for (const [id, name] of [["eingang", "Eingang"], ...lists().map((l) => [l.id, String(l.name ?? "Liste")])]) { const o = el("option", null, name); o.value = id; list.append(o); }
    list.value = task.list || "eingang";
    const dur = el("select"); dur.id = "tk-dur";
    { const o = el("option", null, "ohne Angabe"); o.value = ""; dur.append(o); }
    for (const m of new Set([...DURS, ...(task.durMin ? [task.durMin] : [])])) { const o = el("option", null, durText(m)); o.value = String(m); dur.append(o); }
    dur.value = task.durMin ? String(task.durMin) : "";
    const due = el("input"); due.type = "date"; due.id = "tk-due"; due.value = task.due || "";
    const prio = el("select"); prio.id = "tk-prio";
    p.PRIOS.forEach((n, i) => { const o = el("option", null, n); o.value = String(i); prio.append(o); });
    prio.value = String(task.prio || 0);
    const row1 = el("div", "row"), row2 = el("div", "row");
    row1.append(field("Dauer", dur), field("Fällig", due));
    row2.append(field("Priorität", prio), field("Liste", list));
    box.append(title, field("Notiz", note), row1, row2);
    const e = blocks().get(task.id);
    const info = el("p", "info");
    if (e || task.block) {
      const s = e ? e.startMs : task.block.startMs, en = e ? e.endMs : task.block.endMs;
      info.append(`Eingeplant: ${fmtD(z.dayKey(s), { weekday: "long", day: "numeric", month: "long" })}, ${z.hhmm(s)} – ${z.hhmm(en)}. `);
      const go = el("button", "linkbtn", "Im Kalender zeigen");
      go.type = "button"; go.onclick = () => ctx.goTo(z.dayKey(s));
      info.append(go);
    } else info.append("Zum Einplanen in den Kalender ziehen oder unten „Einplanen“ drücken.");
    if (task.source?.kind === "mail" && typeof task.source.link === "string" && task.source.link.startsWith("https://")) {
      const a = el("a", null, " Zur Mail"); a.href = task.source.link; a.target = "_blank"; a.rel = "noopener"; info.append(a);
    }
    box.append(info);
    const cur = () => T.tasks.get(task.id) || task;
    const commit = () => {
      const t = cur();
      const next = { ...t, title: title.value.trim() || "(Ohne Titel)", note: note.value, list: list.value, durMin: dur.value ? +dur.value : null, due: due.value || null, prio: +prio.value };
      if (JSON.stringify(next) === JSON.stringify(t)) return;
      saveTask(next);
      const be = blocks().get(t.id);
      if (be && next.title !== t.title && ctx.editable(be)) ctx.write("update_event", { calendarId: be.calId, eventId: be.id, summary: p.blockSummary(next.title, next.done) }, "Gespeichert");
    };
    for (const i of [title, note, list, dur, due, prio]) i.addEventListener("change", commit);
    const planned = !!(e || task.block);
    P.actions([
      { label: "Löschen", id: "a-tdel", run: () => confirmTaskDelete(cur()) }, "sp",
      planned ? { label: "Aus dem Kalender", id: "a-tunplan", run: () => { commit(); removeBlock(cur()); P.close(); } }
        : { label: "Einplanen", id: "a-tplan", run: () => { commit(); planOne(cur()); P.close(); } },
      { label: cur().done ? "Wieder öffnen" : "Erledigt", id: "a-tdone", kind: "pri", run: () => { commit(); toggleDone(cur()); P.close(); } },
    ]);
    title.focus();
  }

  function confirmTaskDelete(task) {
    const P = ctx.panel;
    P.open({ mode: "task", taskId: task.id }, "Aufgabe löschen?", "#33b679");
    const box = P.body();
    box.textContent = "";
    box.append(el("p", null, `„${task.title}“ wird gelöscht.`));
    const e = blocks().get(task.id);
    let cb = null;
    if (e) {
      const l = el("label", "chk"); cb = el("input"); cb.type = "checkbox"; cb.checked = true; cb.id = "tk-delblock";
      l.append(cb, " Zeitblock im Kalender auch löschen"); box.append(l);
    }
    P.actions(["sp", { label: "Abbrechen", id: "a-cancel", run: () => openTask(task) }, { label: "Löschen", id: "a-tdelok", kind: "warn", run: async () => {
      P.close();
      T.tasks.delete(task.id); renderTasks();
      await T.store.deleteTask(task.id).catch(() => toast("Löschen nicht gespeichert."));
      if (e && cb?.checked) { ctx.removeLocalEvent(e); await ctx.write("delete_event", { calendarId: e.calId, eventId: e.id }, "Aufgabe und Zeitblock gelöscht"); }
      else toast("Aufgabe gelöscht");
    } }]);
  }

  /** Eine Aufgabe in die nächste freie Lücke (heute, sonst morgen). */
  function planOne(task) {
    const st = settings();
    for (const key of [S.today, z.addDays(S.today, 1)]) {
      const busy = p.busyFrom(ctx.allEvents(true).filter((e) => e.endMs > z.wallToMs(key, 0) && e.startMs < z.wallToMs(z.addDays(key, 1), 0)));
      const r = p.planDay({ dayKey: key, nowMs: Date.now(), busy, tasks: [{ ...task, blocked: false, done: false, due: task.due || key, prio: Math.max(task.prio || 0, 2) }], workStart: st.workStart, workEnd: st.workEnd, defaultMin: st.defDur, buffer: st.buffer, frames: frames() });
      if (r.plan.length) { createBlock(task, r.plan[0].startMs); ctx.goTo(key); return; }
    }
    toast("Heute und morgen ist keine passende Lücke frei.");
  }

  // ---------- Tag planen ----------
  function planDayKey() { return S.view === "tag" ? S.anchor : S.today; }
  function openPlan() {
    const P = ctx.panel;
    const key = planDayKey();
    const st = settings();
    P.open({ mode: "plan" }, "Tag planen", "#2f5fd0");
    const box = P.body();
    box.textContent = "";
    const events = ctx.allEvents(true).filter((e) => e.endMs > z.wallToMs(key, 0) && e.startMs < z.wallToMs(z.addDays(key, 1), 0));
    const busy = p.busyFrom(events);
    const free = p.freeSlots({ dayKey: key, nowMs: Date.now(), busy, workStart: st.workStart, workEnd: st.workEnd });
    const freeMin = free.reduce((s, x) => s + (x.endMs - x.startMs) / 6e4, 0);
    const map = blocks();
    const open = [...T.tasks.values()].map((t) => ({ ...t, blocked: !!(map.has(t.id) || t.block) }));
    const due = p.sortTasks(open.filter((t) => !t.blocked), { dayKey: key, list: "*" });
    box.append(el("p", "when", fmtD(key, { weekday: "long", day: "numeric", month: "long" })));
    const facts = el("dl", "facts");
    const fact = (k, v) => { facts.append(el("dt", null, k), el("dd", null, v)); };
    fact("Termine", String(events.filter((e) => !e.allDay).length));
    fact("Freie Zeit", `${durText(Math.round(freeMin))} (${z.minToHhmm(st.workStart)} bis ${z.minToHhmm(st.workEnd)})`);
    fact("Offen", `${due.length} Aufgaben, ${due.filter((t) => t.due && z.diffDays(key, t.due) <= 0).length} fällig`);
    box.append(facts);
    const ul = el("ul", "plist");
    if (T.plan?.key === key) {
      for (const x of T.plan.plan) {
        const li = el("li");
        const fr = x.frameId && frames().find((f) => f.id === x.frameId);
        li.append(el("b", null, `${z.hhmm(x.startMs)} – ${z.hhmm(x.endMs)}`), el("span", null, T.tasks.get(x.taskId)?.title || ""));
        if (fr) li.append(el("small", null, String(fr.name ?? "")));
        ul.append(li);
      }
      if (!T.plan.plan.length) ul.append(el("li", "t-empty", "Nichts passt in die freie Zeit."));
      if (T.plan.rest.length) box.append(ul, el("p", "info", `Passt nicht mehr: ${T.plan.rest.map((id) => T.tasks.get(id)?.title).filter(Boolean).join(", ")}`));
      else box.append(ul);
      box.append(el("p", "info", "Vorschau gestrichelt im Kalender. Erst „Übernehmen“ schreibt in Google Kalender."));
      P.actions([{ label: "Verwerfen", id: "a-pno", run: () => { setPlan(null); openPlan(); } }, "sp", { label: `Übernehmen (${T.plan.plan.length})`, id: "a-pyes", kind: "pri", run: applyPlan }]);
    } else {
      for (const t of due.slice(0, 8)) {
        const li = el("li");
        li.append(el("b", null, t.durMin ? durText(t.durMin) : "–"), el("span", null, t.title));
        ul.append(li);
      }
      if (!due.length) ul.append(el("li", "t-empty", "Keine offenen Aufgaben ohne Zeitblock."));
      box.append(ul, el("p", "info", "Legt offene Aufgaben nach Fälligkeit und Priorität in die freien Lücken, passende Aufgaben bevorzugt in ihre Frames. Ausgeblendete Kalender zählen nicht als belegt."));
      P.actions(["sp", { label: "Automatisch einplanen", id: "a-pauto", kind: "pri", run: () => {
        const r = p.planDay({ dayKey: key, nowMs: Date.now(), busy, tasks: open, workStart: st.workStart, workEnd: st.workEnd, defaultMin: st.defDur, buffer: st.buffer, frames: frames() });
        setPlan({ key, ...r });
        ctx.goTo(key);
        openPlan();
      } }]);
    }
  }
  function setPlan(plan) {
    T.plan = plan;
    S.preview = plan ? plan.plan.map((x) => ({ ...x, title: T.tasks.get(x.taskId)?.title || "" })) : null;
    ctx.schedule();
  }
  async function applyPlan() {
    const plan = T.plan;
    setPlan(null);
    ctx.panel.close();
    for (const x of plan?.plan || []) {
      const t = T.tasks.get(x.taskId);
      if (t && !t.block) await createBlock(t, x.startMs);
    }
  }

  // ---------- Einstellungen ----------
  function openSettings() {
    const P = ctx.panel;
    P.open({ mode: "settings" }, "Einstellungen", "#5f6368");
    const box = P.body();
    box.textContent = "";
    const st = settings();
    const field = (label, input) => { const l = el("label", "fld"); l.append(el("span", null, label), input); return l; };
    // Darstellung: nur in diesem Gerät gespeichert, damit beim Start nichts aufblitzt
    box.append(el("h3", "sec", "Darstellung"));
    const theme = el("select"); theme.id = "st-theme";
    for (const [v, n] of [["dunkel", "Dunkel"], ["hell", "Hell"], ["system", "Wie das System"]]) { const o = el("option", null, n); o.value = v; theme.append(o); }
    theme.value = ctx.pref.theme;
    theme.onchange = () => { ctx.pref.theme = theme.value; ctx.savePref(); ctx.applyTheme(); };
    const acc = el("div", "swatches"); acc.setAttribute("role", "radiogroup"); acc.setAttribute("aria-label", "Akzentfarbe");
    for (const [v, n] of [["violett", "Violett"], ["blau", "Blau"], ["magenta", "Magenta"]]) {
      const l = el("label", "accsw accsw-" + v); const r = el("input"); r.type = "radio"; r.name = "st-accent"; r.value = v; r.id = "st-acc-" + v; r.checked = ctx.pref.accent === v;
      r.onchange = () => { ctx.pref.accent = v; ctx.savePref(); ctx.applyTheme(); };
      l.append(r, el("i"), el("span", null, n)); acc.append(l);
    }
    const accF = el("div", "fld"); accF.append(el("span", null, "Akzentfarbe"), acc);
    box.append(field("Design", theme), accF, el("h3", "sec", "Planen"));
    const cal = el("select"); cal.id = "st-cal";
    { const o = el("option", null, "Automatisch (Kalender „Planer“, sonst Hauptkalender)"); o.value = ""; cal.append(o); }
    for (const c of S.cals.filter((c) => ctx.writable(c.id) || !c.id.includes("#"))) { const o = el("option", null, String(c.summary ?? c.id)); o.value = c.id; cal.append(o); }
    cal.value = st.blockCal || "";
    const ws = el("input"); ws.type = "time"; ws.step = 900; ws.id = "st-start"; ws.value = z.minToHhmm(st.workStart);
    const we = el("input"); we.type = "time"; we.step = 900; we.id = "st-end"; we.value = z.minToHhmm(st.workEnd);
    const buf = el("select"); buf.id = "st-buffer";
    for (const [v, n] of [["0", "kein Aufschlag"], ["0.1", "10 %"], ["0.2", "20 %, wie bei Morgen"]]) { const o = el("option", null, n); o.value = v; buf.append(o); }
    buf.value = String(st.buffer || 0);
    const dd = el("select"); dd.id = "st-dur";
    for (const m of [15, 30, 45, 60]) { const o = el("option", null, durText(m)); o.value = String(m); dd.append(o); }
    dd.value = String(st.defDur || 30);
    const row = el("div", "row"); row.append(field("Arbeitszeit ab", ws), field("bis", we));
    box.append(field("Kalender für Zeitblöcke", cal), el("p", "info", `Jetzt: ${String(S.cals.find((c) => c.id === blockCal())?.summary ?? "keiner")}. Blöcke im Hauptkalender bekommen die Farbe Salbei.`), row, field("Aufschlag auf Schätzungen", buf), field("Dauer ohne Angabe", dd));
    const lh = el("h3", "sec", "Eigene Listen");
    box.append(lh);
    const ul = el("ul", "plist");
    for (const l of lists()) {
      const li = el("li");
      const del = el("button", "linkbtn", "entfernen"); del.type = "button";
      del.onclick = () => {
        for (const t of T.tasks.values()) if (t.list === l.id) saveTask({ ...t, list: "eingang" });
        saveMeta({ ...T.meta, lists: lists().filter((x) => x.id !== l.id) });
        openSettings();
      };
      li.append(el("span", null, String(l.name ?? "")), del);
      ul.append(li);
    }
    if (!lists().length) ul.append(el("li", "t-empty", "Noch keine. In der Aufgabenleiste mit „+ Liste“ anlegen."));
    box.append(ul, el("h3", "sec", "Frames"), el("p", "info", "Wiederkehrende Zeitfenster für „Automatisch einplanen“."));
    const fl = el("ul", "plist");
    for (const f of frames()) {
      const li = el("li");
      const dot = el("i", "fdot"); dot.style.setProperty("--f", fColor(f.color));
      const ed = el("button", "linkbtn", "ändern"); ed.type = "button"; ed.onclick = () => openFrame(f);
      li.append(dot, el("span", null, `${String(f.name ?? "Frame")}: ${f.days.map((d) => WD[d]).join(", ")}, ${z.minToHhmm(f.start)} – ${z.minToHhmm(f.end)}`), ed);
      fl.append(li);
    }
    if (!frames().length) fl.append(el("li", "t-empty", "Noch keine Frames."));
    const addF = el("button", "btn", "+ Frame"); addF.type = "button"; addF.id = "st-addframe";
    addF.onclick = () => openFrame(null);
    addF.classList.add("self-start");
    box.append(fl, addF);
    box.append(el("p", "info", T.store?.kind === "db" ? "Aufgaben sind privat in deinem Artefakt-Speicher gesichert." : T.note));
    const save = () => {
      const a = minOfTime(ws.value), b = minOfTime(we.value);
      saveMeta({ ...T.meta, settings: { ...st, blockCal: cal.value, workStart: a, workEnd: Math.max(b, a + 15), buffer: +buf.value, defDur: +dd.value } });
    };
    for (const i of [cal, ws, we, buf, dd]) i.addEventListener("change", save);
    P.actions(["sp", { label: "Schließen", id: "a-cancel", kind: "pri", run: P.close }]);
  }
  function openFrame(frame) {
    const P = ctx.panel;
    const f = frame || { id: p.newId(), name: "", color: FCOLS[0][0], days: [0, 1, 2, 3, 4], start: 540, end: 720, filter: {} };
    P.open({ mode: "frame" }, frame ? "Frame ändern" : "Neuer Frame", fColor(f.color));
    const box = P.body();
    box.textContent = "";
    const field = (label, input) => { const l = el("label", "fld"); l.append(el("span", null, label), input); return l; };
    const name = el("input"); name.type = "text"; name.id = "fr-name"; name.maxLength = 40; name.placeholder = "zum Beispiel Fokus"; name.value = String(f.name ?? "");
    const col = el("select"); col.id = "fr-color";
    for (const [v, n] of FCOLS) { const o = el("option", null, n); o.value = v; col.append(o); }
    col.value = fColor(f.color);
    const days = el("div", "wdays");
    days.setAttribute("role", "group"); days.setAttribute("aria-label", "Wochentage");
    WD.forEach((n, i) => {
      const l = el("label", "wd"); const c = el("input"); c.type = "checkbox"; c.value = String(i); c.checked = f.days.includes(i);
      l.append(c, el("span", null, n)); days.append(l);
    });
    const st = el("input"); st.type = "time"; st.step = 900; st.id = "fr-start"; st.value = z.minToHhmm(f.start);
    const en = el("input"); en.type = "time"; en.step = 900; en.id = "fr-end"; en.value = z.minToHhmm(f.end);
    const fl = el("select"); fl.id = "fr-list";
    for (const [v, n] of [["", "alle Listen"], ["eingang", "Eingang"], ...lists().map((l) => [l.id, String(l.name ?? "Liste")])]) { const o = el("option", null, n); o.value = v; fl.append(o); }
    fl.value = f.filter?.list || "";
    const fp = el("select"); fp.id = "fr-prio";
    for (const [v, n] of [["0", "jede"], ["1", "ab niedrig"], ["2", "ab mittel"], ["3", "nur hoch"]]) { const o = el("option", null, n); o.value = v; fp.append(o); }
    fp.value = String(f.filter?.minPrio || 0);
    const fd = el("select"); fd.id = "fr-dur";
    { const o = el("option", null, "jede Dauer"); o.value = ""; fd.append(o); }
    for (const m of [15, 30, 60, 90, 120]) { const o = el("option", null, "bis " + durText(m)); o.value = String(m); fd.append(o); }
    fd.value = f.filter?.maxDur ? String(f.filter.maxDur) : "";
    const r1 = el("div", "row"), r2 = el("div", "row"), r3 = el("div", "row");
    r1.append(field("Name", name), field("Farbe", col));
    r2.append(field("von", st), field("bis", en));
    r3.append(field("Liste", fl), field("Priorität", fp));
    box.append(r1, field("Wochentage", days), r2, r3, field("Dauer", fd), el("p", "info", "Frames sind nur im Planer gespeichert und erscheinen gestrichelt im Kalender. Passende Aufgaben landen beim automatischen Einplanen zuerst hier."));
    const err = el("p", "t-note"); err.hidden = true; box.append(err);
    const others = frames().filter((x) => x.id !== f.id);
    P.actions([
      frame ? { label: "Entfernen", id: "a-frdel", run: () => { saveMeta({ ...T.meta, frames: others }); ctx.schedule(); openSettings(); } } : "sp",
      ...(frame ? ["sp"] : []),
      { label: "Abbrechen", id: "a-cancel", run: () => openSettings() },
      { label: "Speichern", id: "a-frsave", kind: "pri", run: () => {
        const a = minOfTime(st.value), b = minOfTime(en.value);
        const ds = [...days.querySelectorAll("input:checked")].map((c) => +c.value);
        if (!name.value.trim() || b <= a || !ds.length) { err.hidden = false; err.textContent = "Bitte Name, mindestens einen Wochentag und ein Ende nach dem Beginn angeben."; return; }
        const filter = {};
        if (fl.value) filter.list = fl.value;
        if (+fp.value) filter.minPrio = +fp.value;
        if (fd.value) filter.maxDur = +fd.value;
        saveMeta({ ...T.meta, frames: [...others, { id: f.id, name: name.value.trim(), color: col.value, days: ds, start: a, end: b, filter }] });
        ctx.schedule();
        openSettings();
      } },
    ]);
    name.focus();
  }
  const minOfTime = (v) => { const [h, m] = String(v || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };

  /** Infozeile im Detailbereich eines Termins, der ein Zeitblock ist. */
  function blockInfo(e) {
    const id = p.taskIdOf(e.raw);
    const t = id && T.tasks.get(id);
    if (!id) return null;
    const f = el("p", "info");
    if (!t) { f.append("Zeitblock einer Aufgabe, die es nicht mehr gibt."); return f; }
    f.append(`Zeitblock für „${t.title}“. `);
    const b = el("button", "linkbtn", "Aufgabe öffnen"); b.type = "button"; b.onclick = () => openTask(t);
    const d = el("button", "linkbtn", t.done ? "Wieder öffnen" : "Als erledigt markieren"); d.type = "button";
    d.onclick = () => { toggleDone(t); ctx.panel.close(); };
    f.append(b, " · ", d);
    return f;
  }

  start();
  renderTasks();
  return {
    frameWindows: (key) => p.frameWindows(frames(), key).map((w) => { const f = frames().find((x) => x.id === w.id); return { ...w, name: String(f?.name ?? ""), color: fColor(f?.color) }; }),
    renderTasks, onEvents, onEventDeleted, blockInfo, openPlan, openSettings, createTask, openTask,
    isDone: (e) => { const id = p.taskIdOf(e.raw); return !!(id && T.tasks.get(id)?.done); },
    isBlock: (e) => !!p.taskIdOf(e.raw),
    focusQuick: () => { $("t-quick").focus(); },
  };
}
