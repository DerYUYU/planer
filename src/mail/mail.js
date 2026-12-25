// Mail-Modul des Planers: Gmail über die claude.ai-Verbindung „Gmail“, im Aufbau der
// Gmail-Weboberfläche (linke Spalte mit Labels, Suche, Werkzeugleiste, Reiter, Liste, Verlauf,
// schwebendes Schreiben), in den Farben des Planers.
//
// Schnittstelle
//   mountMail(container, { gmail, sample, onCreateTask, onCreateEvent, taskLabel, theme, markReadOnOpen })
//     gmail          Hülle um die Gmail-Werkzeuge, am einfachsten gmailHulle(await claude.use("mcp")).
//                    Form: { callTool(tool, input, opts), watchTool(tool, input, handler, opts), invalidate?(tool) }
//                    null: das Modul zeigt einen Hinweis statt Fehlern.
//     sample         await claude.use("sample") oder null (dann keine KI-Knöpfe).
//     onCreateTask   (task) => Promise|void. task = { title, notes, source }
//     taskLabel      Beschriftung des Knopfes dazu, Standard „Aufgabe“ (Etappe 4: „Als Karte anlegen“).
//     onCreateEvent  (event) => Promise|void. event = { title, description, suggestedStart:{date,time}|null, durationMin, source }
//                    source = { kind:"gmail", threadId, messageId, url, subject, from, date }  (Verweis zurück zur Mail)
//     theme          "light" | "dark" | null (Seite entscheidet) | { acc:"#a78bfa", ... } als CSS-Variablen
//   Rückgabe: { openThread(threadId), compose(prefill), refresh(), focusSearch(), setTheme(theme), destroy() }
//
// Dateien: mail.js (Gerüst, Liste, Aktionen, Tasten), verlauf.js (Verlauf lesen), schreiben.js
// (Schreibfenster), teile.js (Bausteine), logik.js (reine Logik, in Node getestet), mail.css.
//
// Sicherheit: Werte aus Gmail und von der KI kommen nur per textContent in die Seite. HTML-Mails nur
// entschärft in einem iframe ohne Skripte, mit eigener CSP; externe Bilder erst auf Klick.
// Gesendet wird nur auf Klick, mit sichtbarer Empfängerzeile. Die KI schreibt nur in das Textfeld.
// Endgültiges Löschen gibt es nicht (nur Papierkorb mit Rückgängig).

import * as L from "./logik.js";
import { h, icon, iconBtn, textBtn, labelChip, attChip, popMenu, extLink } from "./teile.js";
import { createReader } from "./verlauf.js";
import { createComposer } from "./schreiben.js";
import { createOrder } from "./ordnen.js";

export function gmailHulle(mcp, server = "Gmail") {
  if (!mcp) return null;
  return {
    server,
    callTool: (tool, input, opts) => mcp.callTool(server, tool, input, opts),
    watchTool: (tool, input, handler, opts) => mcp.watchTool(server, tool, input, handler, opts),
    invalidate: (tool) => { try { return Promise.resolve(mcp.invalidate?.(server, tool)).catch(() => {}); } catch { return Promise.resolve(); } },
  };
}

const PAGE = 50;
const UI_KEY = "planer.mail.ansicht.v1";
const SPAM_URL = "https://mail.google.com/mail/u/0/#spam";

let cssLoaded = false;
function loadCss() {
  if (cssLoaded || document.querySelector("link[data-planer-mail]")) return;
  cssLoaded = true;
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = new URL("./mail.css", import.meta.url).href;
  l.dataset.planerMail = "";
  document.head.append(l);
}
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ohne Speicher */ } },
};
const todayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: L.TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now());

export function mountMail(container, opts = {}) {
  loadCss();
  const gmail = opts.gmail || null;
  const ui = store.get(UI_KEY, {}) || {};
  const S = {
    view: { kind: "folder", id: "inbox" }, tab: "primary", tabs: [], tabNew: new Map(),
    page: 0, cursors: [null], seen: [], starts: [0], endAt: -1, skips: 0, hidden: [], threads: [], next: null, estimate: null, loading: false, listErr: null, storedAt: null,
    drafts: [], cursor: null, checked: new Set(),
    openId: null, open: null, openErr: null,
    me: new Set(), myName: "", labels: [], counts: new Map(),
    closed: new Set(Array.isArray(ui.closed) ? ui.closed : []), more: !!ui.more, navMin: !!ui.navMin,
    msgUi: new Map(), summary: new Map(),
    triageFilter: "alle", autoOrder: opts.autoOrder === true,
    att: new Map(), attIds: new Set(), undo: null,
    sample: typeof opts.sample === "function" ? opts.sample : null,
  };
  const markRead = opts.markReadOnOpen !== false;
  // Capability downloads: einmal anfragen, null heißt: nicht deklariert oder in dieser Ansicht nicht möglich.
  const downloadsP = "downloads" in opts ? Promise.resolve(opts.downloads || null) : Promise.resolve().then(() => window.claude?.use?.("downloads")).then((d) => d || null, () => null);
  const taskLabel = typeof opts.taskLabel === "string" && opts.taskLabel.trim() ? opts.taskLabel.trim() : "Aufgabe";
  const enriched = new Map();
  const hiddenInfo = new Map(); // Platzhalter je Id (Datum, Link), bleibt über Seiten und Neuladen
  let stopWatch = null, hiddenStop = false, hiddenGen = 0, lastWake = 0, readTimer = null, listGen = 0, enrichGen = 0, attGen = 0, tabGen = 0, toastTimer = null, renderQueued = false, starKey = 0;

  // ---------- Gerüst ----------
  const root = h("div", { class: `pm${S.navMin ? " navmin" : ""}`, tabindex: "-1" });
  const searchIn = h("input", { type: "search", id: "pm-search", class: "pm-search", placeholder: "In E-Mails suchen", "aria-label": "In E-Mails suchen", autocomplete: "off", spellcheck: "false", oninput: () => { searchClear.hidden = !searchIn.value; } });
  const searchClear = iconBtn("close", "Suche leeren", () => { searchIn.value = ""; searchClear.hidden = true; if (S.view.kind === "search") go({ kind: "folder", id: "inbox" }); searchIn.focus(); }, { class: "pm-ib sm", hidden: true });
  const searchOpt = iconBtn("tune", "Suchoptionen anzeigen", () => searchOptions(), { class: "pm-ib sm", "aria-haspopup": "dialog" });
  const searchForm = h("form", { class: "pm-searchf", role: "search", onsubmit: (e) => { e.preventDefault(); doSearch(searchIn.value); } },
    iconBtn("search", "Suchen", () => doSearch(searchIn.value), { class: "pm-ib sm" }), searchIn, searchClear, searchOpt);
  const top = h("div", { class: "pm-top" },
    iconBtn("menu", "Hauptmenü ein- und ausklappen", () => toggleNav()), searchForm,
    iconBtn("keys", "Tastenkürzel (?)", () => help()));
  const nav = h("nav", { class: "pm-nav", "aria-label": "Ordner und Labels" });
  const bar = h("div", { class: "pm-bar", role: "toolbar", "aria-label": "Aktionen" });
  const note = h("div", { class: "pm-note", role: "status", "aria-live": "polite" });
  const tabsEl = h("div", { class: "pm-tabs", role: "tablist", "aria-label": "Kategorien", hidden: true });
  const listEl = h("section", { class: "pm-list", "aria-label": "Mailliste" });
  const readEl = h("section", { class: "pm-read", "aria-label": "Verlauf lesen" });
  const content = h("div", { class: "pm-content" }, bar, note, tabsEl, listEl, readEl);
  const main = h("div", { class: "pm-main" }, nav, content);
  const dock = h("div", { class: "pm-dock" });
  const toastEl = h("div", { class: "pm-toast", role: "status", "aria-live": "polite", hidden: true });
  const layer = h("div", { class: "pm-layer" });
  root.append(top, main, dock, toastEl, layer);
  container.textContent = "";
  container.append(root);
  setTheme(opts.theme);

  const ctx = {
    S, gmail, opts, root, layer, dock, readEl, taskLabel,
    setNote, toast, confirmBox, write, dirty, schedule, renderBar,
    labelById: (id) => S.labels.find((l) => l.id === id) || null,
    lastMsg, current, learnMe, openThread, aiError,
    act: { setStar, applyLabel, setRead, archive: (ids) => archive(ids) },
    reloadDrafts: () => { if (isFolder("drafts")) loadDrafts(); },
    downloads: () => downloadsP,
    changed: () => { schedule(); if (S.openId) reader.render(); },
    reader: null, composer: null, order: null,
  };
  const reader = ctx.reader = createReader(ctx);
  const composer = ctx.composer = createComposer(ctx);
  const order = ctx.order = createOrder(ctx);

  if (!gmail) { renderOffline(); return api(); }

  renderNav();
  renderBar();
  S.loading = true;
  renderList();
  // Erst die Labels (Reiter, Zahlen), dann die Liste; hängt die Antwort, startet die Liste trotzdem.
  Promise.race([loadLabels(true), new Promise((r) => setTimeout(r, 2500))]).finally(() => startList());
  findMe();
  composer.anbieten();
  document.addEventListener("keydown", onKey);
  // Unsichtbar (Kalender gezeigt): Liste nicht mehr jede Minute abfragen, beim Zurückkommen wieder.
  const sizeWatch = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    if (!visible()) { if (stopWatch) { stopWatch(); stopWatch = null; hiddenStop = true; } }
    else if (hiddenStop) { hiddenStop = false; if (S.page === 0 && !isFolder("drafts") && !isFolder("spam")) watchList(listGen); }
  }) : null;
  sizeWatch?.observe(root);
  // Zurück im Fenster (Tab oder App wieder vorn): Liste sofort frisch holen statt bis zu einer Minute
  // zu warten. visibilitychange und focus kommen oft zusammen, darum höchstens alle 15 s.
  function wake() {
    if (document.visibilityState === "hidden" || !visible() || S.loading || isFolder("drafts") || isFolder("spam")) return;
    const now = Date.now();
    if (now - lastWake < 15000) return;
    lastWake = now;
    const gen = listGen;
    Promise.resolve(gmail.invalidate?.("search_threads")).finally(() => {
      if (gen !== listGen) return;
      if (S.page === 0) watchList(gen); else fetchPage(gen);
    });
  }
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("focus", wake);

  // ---------- Hilfen ----------
  function api() {
    return {
      openThread: (id) => { if (gmail && id) openThread(String(id)); },
      compose: (pre) => gmail && composer.open({ mode: "new", ...(pre || {}) }),
      refresh: () => gmail && refresh(),
      focusSearch: () => searchIn.focus(),
      setTheme, setAutoOrder: (an) => { if (gmail) setAuto(an); },
      destroy: () => { stopWatch?.(); sizeWatch?.disconnect(); document.removeEventListener("visibilitychange", wake); window.removeEventListener("focus", wake); clearTimeout(readTimer); order.destroy(); listGen++; attGen++; enrichGen++; tabGen++; composer.destroy(); reader.destroy(); document.removeEventListener("keydown", onKey); root.remove(); },
    };
  }
  function setTheme(t) {
    root.removeAttribute("data-theme");
    root.style.colorScheme = "";
    if (t === "light" || t === "dark") { root.dataset.theme = t; root.style.colorScheme = t; }
    else if (t && typeof t === "object") for (const [k, v] of Object.entries(t)) if (/^[a-z][a-z0-9-]*$/.test(k) && typeof v === "string") root.style.setProperty(`--${k}`, v);
  }
  /** „Posteingang von selbst ordnen“ ein- oder ausschalten; gemerkt wird es im Planer (opts.onAutoOrder). */
  function setAuto(an) { if (S.autoOrder === an) return; S.autoOrder = an; if (an) order.auto(S.threads); renderList(); }
  function saveUi() { store.set(UI_KEY, { closed: [...S.closed], more: S.more, navMin: S.navMin }); }
  function visible() { return root.isConnected && root.getClientRects().length > 0; }
  function schedule() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; renderList(); }); }
  function setNote(text, kind = "", action) {
    note.textContent = "";
    note.className = `pm-note ${kind}`;
    if (!text) return;
    note.append(h("span", { text }));
    if (action?.href) note.append(extLink(action.href, action.label) || "");
    else if (action) for (const a of [action].flat()) note.append(h("button", { type: "button", class: "pm-link", onclick: a.run, text: a.label }));
    note.append(iconBtn("close", "Hinweis schließen", () => setNote(""), { class: "pm-ib sm" }));
  }
  function toast(text, undo) {
    clearTimeout(toastTimer);
    S.undo = undo || null;
    toastEl.textContent = "";
    toastEl.append(h("span", { text }));
    if (undo) toastEl.append(h("button", { type: "button", class: "pm-link", text: "Rückgängig", title: "Rückgängig (Z)", onclick: () => undoLast() }));
    toastEl.append(iconBtn("close", "Schließen", () => { toastEl.hidden = true; }, { class: "pm-ib sm" }));
    toastEl.hidden = false;
    toastTimer = setTimeout(() => { toastEl.hidden = true; S.undo = null; }, undo ? 12000 : 7000);
  }
  async function undoLast() {
    const undo = S.undo;
    if (!undo) return;
    S.undo = null;
    toastEl.hidden = true;
    try { await undo(); dirty(); refresh(); } catch (e) { setNote(L.errorText(e), "bad"); }
  }
  /** Rückfrage im Modul. Ergebnis true, false oder "alt" (dritter Knopf). */
  function confirmBox(text, okLabel, danger, altLabel) {
    return new Promise((resolve) => {
      const done = (v) => { box.remove(); resolve(v); };
      const ok = h("button", { type: "button", class: danger ? "pm-btn danger" : "pm-btn", text: okLabel, onclick: () => done(true) });
      const box = h("div", { class: "pm-modal", role: "dialog", "aria-modal": "true", onkeydown: (e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } } },
        h("div", { class: "pm-dialog" }, h("p", { text }), h("div", { class: "pm-row end" },
          h("button", { type: "button", class: "pm-btn ghost", text: "Abbrechen", onclick: () => done(false) }),
          altLabel ? h("button", { type: "button", class: "pm-btn ghost", text: altLabel, onclick: () => done("alt") }) : null, ok)));
      layer.append(box);
      ok.focus();
    });
  }
  async function write(tool, input) {
    try { return await gmail.callTool(tool, input); }
    catch (e) { setNote(L.errorText(e), "bad"); throw e; }
  }
  function dirty() { for (const t of ["search_threads", "get_thread", "list_labels"]) gmail.invalidate?.(t); loadLabels(); }
  function aiError(e) {
    if (["not_granted", "capability_disabled", "capability_removed", "sampling_disabled", "not_declared"].includes(e?.code)) { S.sample = null; renderBar(); reader.render(); composer.refresh(); setNote("Die KI-Hilfe ist in dieser Ansicht nicht verfügbar.", "bad"); return; }
    if (e?.code === "rate_limited") { setNote("Die KI ist gerade ausgelastet. Bitte kurz warten.", "bad"); return; }
    if (e?.name === "AbortError" || e?.code === "cancelled") return;
    if (e?.code === "refused") { setNote("Die KI hat diese Anfrage abgelehnt."); return; }
    setNote(`Die KI konnte nicht antworten${e?.code ? " (" + e.code + ")" : ""}.`, "bad");
  }
  function renderOffline() {
    top.hidden = true;
    main.replaceChildren(h("div", { class: "pm-empty big" },
      h("strong", { text: "Gmail ist nicht verbunden" }),
      h("p", { text: "Der Planer zeigt hier deinen Posteingang, sobald die Gmail-Verbindung in claude.ai eingerichtet und für diese App freigegeben ist." }),
      h("p", { class: "pm-mute", text: "In claude.ai: Einstellungen, Connectors, Gmail hinzufügen. Danach den Planer in der Claude-App öffnen." })));
  }

  // ---------- Linke Spalte ----------
  function isFolder(id) { return S.view.kind === "folder" && S.view.id === id; }
  function folder() { return S.view.kind === "folder" ? L.FOLDERS.find((f) => f.id === S.view.id) : null; }
  // Breit: Spalte auf Symbole verkleinern. Schmal: Spalte als Schublade über der Liste.
  function toggleNav() {
    if (root.clientWidth <= 760) { root.classList.toggle("navopen"); return; }
    S.navMin = !S.navMin; root.classList.toggle("navmin", S.navMin); saveUi();
  }
  function renderNav() {
    const folderItem = (f) => {
      const n = L.folderCount(f, S.counts);
      const cur = isFolder(f.id);
      return h("li", {}, h("button", { type: "button", class: `pm-nv${cur ? " cur" : ""}${n && f.count === "unread" ? " has" : ""}`, "aria-current": cur ? "page" : null, title: f.name, onclick: () => go({ kind: "folder", id: f.id }) },
        icon(f.icon), h("span", { class: "nm", text: f.name }), n ? h("span", { class: "ct", text: new Intl.NumberFormat("de-DE").format(n) }) : null));
    };
    const rows = L.flatLabels(L.labelTree(S.labels), S.closed);
    const labelItem = (r) => {
      const l = r.label;
      const cur = S.view.kind === "label" && S.view.id === l.id;
      const li = h("li", { class: "pm-nvl" },
        r.kids ? h("button", { type: "button", class: "pm-tw", "aria-expanded": String(r.open), title: r.open ? `${l.short} zuklappen` : `${l.short} aufklappen`, "aria-label": r.open ? `${l.short} zuklappen` : `${l.short} aufklappen`, onclick: () => { if (r.open) S.closed.add(l.id); else S.closed.delete(l.id); saveUi(); renderNav(); } }, icon(r.open ? "caret" : "next")) : null,
        h("button", { type: "button", class: `pm-nv${cur ? " cur" : ""}${l.unread ? " has" : ""}`, "aria-current": cur ? "page" : null, title: l.name, onclick: () => go({ kind: "label", id: l.id, name: l.name }) },
          icon("labelFill", "lbl"), h("span", { class: "nm", text: l.short }), l.unread ? h("span", { class: "ct", text: String(l.unread) }) : null));
      li.style.setProperty("--d", String(r.depth));
      if (l.bg) li.style.setProperty("--lc", l.bg);
      return li;
    };
    nav.replaceChildren(
      h("button", { type: "button", class: "pm-compose-btn", title: "Schreiben (C)", onclick: () => composer.open({ mode: "new" }) }, icon("pen"), h("span", { class: "nm", text: "Schreiben" })),
      h("ul", { class: "pm-navl" },
        L.FOLDERS.filter((f) => !f.more).map(folderItem),
        h("li", {}, h("button", { type: "button", class: "pm-nv", "aria-expanded": String(S.more), title: S.more ? "Weniger" : "Mehr", onclick: () => { S.more = !S.more; saveUi(); renderNav(); } }, icon(S.more ? "caret" : "down"), h("span", { class: "nm", text: S.more ? "Weniger" : "Mehr" }))),
        S.more || L.FOLDERS.some((f) => f.more && isFolder(f.id)) ? L.FOLDERS.filter((f) => f.more).map(folderItem) : null),
      h("div", { class: "pm-navh" }, h("span", { class: "nm", text: "Labels" })),
      rows.length ? h("ul", { class: "pm-navl labels" }, rows.map(labelItem)) : h("p", { class: "pm-navn nm", text: "Keine eigenen Labels. Labels legst du in Gmail an." }));
  }
  async function loadLabels(first) {
    try {
      const r = await gmail.callTool("list_labels", {}, { cache: { staleTime: 45000, gcTime: 3600000 } });
      S.labels = L.userLabels(r.payload);
      S.counts = L.systemCounts(r.payload);
      const tabs = L.inboxTabs(r.payload);
      const changed = tabs.map((t) => t.id).join() !== S.tabs.map((t) => t.id).join();
      S.tabs = tabs;
      if (!tabs.some((t) => t.id === S.tab)) S.tab = "primary";
      renderNav();
      if (first) return;
      if (changed && isFolder("inbox")) startList();
      else { renderBar(); renderTabs(); schedule(); if (S.openId) reader.render(); }
    } catch { /* Labels sind Zusatz; Fehler zeigt die Liste */ }
  }
  async function findMe() {
    try {
      // Nur Nachrichten mit Label SENT zählen; ein gesendeter Verlauf enthält auch fremde Nachrichten.
      const cache = { cache: { staleTime: 3600000, gcTime: 86400000 } };
      const r = await gmail.callTool("search_threads", { query: "in:sent", pageSize: 1, view: "THREAD_VIEW_IDS_ONLY" }, cache);
      const id = r.payload?.threads?.[0]?.id;
      if (!id) return;
      const t = await gmail.callTool("get_thread", { threadId: String(id), messageFormat: "METADATA_ONLY" }, cache);
      learnMe(L.normThread(t.payload));
      schedule();
    } catch { /* ohne eigene Adresse: Antworten an alle zeigt sie ggf. mit an */ }
  }
  function learnMe(thread) {
    for (const m of thread.messages) if (m.labels?.includes("SENT") && m.from.email) {
      S.me.add(m.from.email.toLowerCase());
      if (!S.myName && m.from.name) S.myName = m.from.name;
    }
  }

  // ---------- Ansicht wechseln, Suche ----------
  async function go(view) {
    if (!(await composer.leaveInline())) return;
    S.view = view; resetPages(); S.cursor = null; S.triageFilter = "alle";
    if (view.kind !== "search") { searchIn.value = ""; searchClear.hidden = true; }
    S.openId = null; S.open = null; S.openErr = null;
    root.classList.remove("reading");
    if (root.clientWidth < 760) { root.classList.remove("navopen"); }
    setNote("");
    renderNav();
    startList();
  }
  function doSearch(text) {
    const q = String(text || "").trim();
    layer.querySelector(".pm-pop")?.remove();
    go(q ? { kind: "search", q } : { kind: "folder", id: "inbox" });
  }
  function searchOptions() {
    const f = {};
    const field = (key, label) => { const inp = h("input", { type: "text", id: `pm-so-${key}`, autocomplete: "off", spellcheck: "false", oninput: () => { f[key] = inp.value; } }); return h("label", { class: "pm-field", for: `pm-so-${key}` }, h("span", { text: label }), inp); };
    const sel = (key, label, options) => { const s = h("select", { id: `pm-so-${key}`, onchange: () => { f[key] = s.value; } }, options.map(([v, t]) => h("option", { value: v, text: t }))); return h("label", { class: "pm-field", for: `pm-so-${key}` }, h("span", { text: label }), s); };
    const att = h("input", { type: "checkbox", id: "pm-so-att", onchange: () => { f.attachment = att.checked; } });
    const form = h("form", { class: "pm-so", onsubmit: (e) => { e.preventDefault(); const q = L.advancedQuery(f); searchIn.value = q; searchClear.hidden = !q; doSearch(q); } },
      field("from", "Von"), field("to", "An"), field("subject", "Betreff"), field("words", "Enthält die Wörter"), field("not", "Enthält nicht"),
      sel("within", "Zeitraum", [["", "beliebig"], ["1d", "1 Tag"], ["7d", "1 Woche"], ["1m", "1 Monat"], ["6m", "6 Monate"], ["1y", "1 Jahr"]]),
      sel("where", "Suchen in", [["", "Alle Nachrichten"], ["in:inbox", "Posteingang"], ["is:starred", "Markiert"], ["in:sent", "Gesendet"], ["is:unread", "Ungelesen"], ["in:trash", "Papierkorb"], ...S.labels.map((l) => [L.labelQuery(l.name), l.name])]),
      h("label", { class: "pm-check", for: "pm-so-att" }, att, h("span", { text: "Hat Anhang" })),
      h("p", { class: "pm-mute pm-so-h", text: "Im Suchfeld gehen auch die Gmail-Operatoren direkt, zum Beispiel from:anna has:attachment older_than:7d label:belege." }),
      h("div", { class: "pm-row end" }, h("button", { type: "submit", class: "pm-btn", text: "Suchen" })));
    popMenu(layer, searchForm, [form], { wide: true, role: "dialog", label: "Suchoptionen", alignRight: true, focusSel: "input" });
  }

  // ---------- Liste laden ----------
  function query() { return L.viewQuery(S.view, S.tab, S.tabs); }
  function listInput(view = "THREAD_VIEW_MINIMAL") {
    const c = S.cursors[S.page];
    const input = { query: L.pagedQuery(query(), c), pageSize: PAGE, view };
    if (L.wantsTrash(S.view)) input.includeTrash = true;
    if (c?.token) input.pageToken = c.token;
    return input;
  }
  // Seiten: cursors[n] ist { token } oder { before } (Ersatz, wenn Gmail keinen Token liefert), seen[n]
  // die Ids der Seite n (gegen Doppelte auf späteren Seiten), starts[n] ihre erste Nummer.
  function resetPages() { S.page = 0; S.cursors = [null]; S.seen = []; S.starts = [0]; S.endAt = -1; S.skips = 0; }
  function seenBefore() { const s = new Set(); for (let i = 0; i < S.page; i++) for (const id of S.seen[i] || []) s.add(id); return s; }
  function pageStart() { return S.starts[S.page] ?? S.page * PAGE; }
  function startList() {
    stopWatch?.(); stopWatch = null;
    const gen = ++listGen;
    S.threads = []; S.hidden = []; S.next = null; S.estimate = null; S.listErr = null; S.drafts = []; S.loading = true; S.checked.clear();
    renderBar(); renderTabs(); renderList();
    listEl.scrollTop = 0;
    if (isFolder("spam")) { S.loading = false; renderList(); return; }
    if (isFolder("drafts")) { loadDrafts(); return; }
    if (S.page === 0) watchList(gen);
    else fetchPage(gen);
    loadTabNew();
  }
  function watchList(gen) {
    stopWatch?.();
    hiddenStop = false;
    stopWatch = gmail.watchTool("search_threads", listInput(), (ev) => { if (gen === listGen) onList(ev); }, { refetchInterval: 60000, cache: { staleTime: 30000, gcTime: 600000 } });
  }
  function fetchPage(gen = listGen) {
    gmail.callTool("search_threads", listInput(), { cache: { staleTime: 30000, gcTime: 600000 } })
      .then((r) => { if (gen === listGen) onList({ type: "data", result: r }); }, (e) => { if (gen === listGen) onList({ type: "error", error: e }); });
  }
  function onList(ev) {
    S.loading = false;
    if (ev.type === "error") {
      S.listErr = ev.error;
      if (L.DENY.has(ev.error?.code)) S.threads = [];
      renderBar(); renderList();
      return;
    }
    const p = ev.result?.payload || {};
    const raw = (Array.isArray(p.threads) ? p.threads : []).map((t) => withExtra(L.normThread(t)));
    const before = seenBefore();
    S.threads = L.byNewest(raw.filter((t) => !before.has(t.id)));
    const token = p.nextPageToken || null;
    if (token) setNext({ token });
    else if (!S.next?.before) S.next = null;
    S.estimate = /^\d+$/.test(String(p.resultCountEstimate ?? "")) ? Number(p.resultCountEstimate) : null;
    S.storedAt = ev.result?.cache?.storedAt ?? Date.now();
    S.listErr = null;
    const ids = new Set(S.threads.map((t) => t.id));
    for (const id of [...S.checked]) if (!ids.has(id)) S.checked.delete(id);
    if (S.cursor && !ids.has(S.cursor)) S.cursor = null;
    for (const t of S.threads) learnMe(t);
    S.seen[S.page] = new Set([...S.threads.map((t) => t.id), ...S.hidden.map((x) => x.id)]);
    renderBar(); renderList();
    enrich();
    loadHidden(raw, token);
  }
  function setNext(c) {
    const old = S.cursors[S.page + 1];
    S.next = S.endAt === S.page ? null : c;
    if (!S.next) return;
    if (!old || old.token !== S.next.token || old.before !== S.next.before) S.cursors.length = S.page + 1;
    S.cursors[S.page + 1] = S.next;
  }
  // Dieselbe Suche nur mit Ids: was MINIMAL still weglässt, wird ein Platzhalter „Nur in Gmail lesbar“.
  // Fehlt der Token, zeigt die Zahl der Ids, ob die Seite voll ist (dann weiter mit before:).
  async function loadHidden(raw, token) {
    const gen = ++hiddenGen, lg = listGen;
    let ids = null;
    try {
      const r = await gmail.callTool("search_threads", listInput("THREAD_VIEW_IDS_ONLY"), { cache: { staleTime: 30000, gcTime: 600000 } });
      ids = Array.isArray(r.payload?.threads) ? r.payload.threads : [];
    } catch { /* ohne Platzhalter und ohne Ersatz-Blättern */ }
    if (gen !== hiddenGen || lg !== listGen) return;
    const before = seenBefore();
    const hid = ids ? L.hiddenIds(ids, raw.map((t) => t.id), before) : S.hidden.map((x) => x.id);
    if (!token && ids) setNext(L.nextCursor({ idCount: ids.length, pageSize: PAGE, oldest: L.oldestOf(raw), prev: S.cursors[S.page] }));
    // Seite ohne Neues (alles schon auf früheren Seiten): weiterblättern, sonst zurück und hier enden.
    if (S.page > 0 && !S.threads.length && !hid.length) {
      if (S.next && S.skips < 3) { S.skips++; S.cursors[S.page] = S.next; S.cursors.length = S.page + 1; startList(); return; }
      S.skips = 0; S.cursors.length = S.page; S.page--; S.endAt = S.page; startList(); return;
    }
    S.skips = 0;
    S.hidden = hid.map((id) => hiddenInfo.get(id) || L.hiddenEntry(id, null));
    S.seen[S.page] = new Set([...S.threads.map((t) => t.id), ...hid]);
    S.starts[S.page + 1] = pageStart() + S.threads.length + S.hidden.length;
    renderBar(); schedule();
    const todo = hid.filter((id) => !hiddenInfo.has(id)).slice(0, 20);
    let i = 0;
    const work = async () => {
      while (i < todo.length && gen === hiddenGen) {
        const id = todo[i++];
        try {
          const r = await gmail.callTool("get_thread", { threadId: id, messageFormat: "METADATA_ONLY" }, { cache: { staleTime: 300000, gcTime: 1800000 } });
          const e = L.hiddenEntry(id, r.payload);
          hiddenInfo.set(id, e);
          if (gen === hiddenGen) { S.hidden = S.hidden.map((x) => (x.id === id ? e : x)); schedule(); }
        } catch { /* Platzhalter bleibt ohne Datum am Ende */ }
      }
    };
    await Promise.all([work(), work(), work()]);
  }
  function withExtra(t) { const e = enriched.get(t.id); return !t.complete && e ? L.mergeThread(t, e) : t; }
  function shown() {
    if (S.triageFilter === "alle") return S.threads;
    return S.threads.filter((t) => order.group(t) === S.triageFilter);
  }
  function total() {
    if (S.view.kind === "label") { const l = ctx.labelById(S.view.id); if (l) return { n: l.total, exact: true }; }
    const f = folder();
    const c = f?.label ? S.counts.get(f.label) : null;
    if (c && !(f.id === "inbox" && S.tabs.length)) return { n: c.total, exact: true };
    return { n: S.estimate, exact: false };
  }
  function turnPage(d) {
    if (d > 0 ? !S.next : S.page === 0) return;
    if (d > 0) S.cursors[S.page + 1] = S.next;
    S.skips = 0;
    S.page += d;
    startList();
  }
  // Fehlen der Suche Datum, Vorschau oder Labels, holt das Modul sie je Verlauf nach (höchstens 4 gleichzeitig).
  async function enrich() {
    const todo = S.threads.filter((t) => !t.complete && !enriched.has(t.id)).map((t) => t.id);
    if (!todo.length) { afterEnrich(); return; }
    const gen = ++enrichGen;
    let i = 0;
    const work = async () => {
      while (i < todo.length && gen === enrichGen) {
        const id = todo[i++];
        try {
          const r = await gmail.callTool("get_thread", { threadId: id, messageFormat: "MINIMAL" }, { cache: { staleTime: 55000, gcTime: 600000 } });
          const full = L.normThread(r.payload);
          enriched.set(id, full);
          learnMe(full);
          S.threads = L.byNewest(S.threads.map((t) => (t.id === id ? L.mergeThread(t, full) : t)));
          schedule();
        } catch { /* bleibt ohne Zusatzfelder */ }
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    if (gen === enrichGen) afterEnrich();
  }
  // Erst mit vollständigen Verläufen ordnen: „Warte auf Antwort“ braucht die Labels der letzten Nachricht.
  function afterEnrich() {
    loadAttachments();
    if (orderHere() && S.page === 0) order.auto(S.threads);
  }
  // Die feste Ordnung gilt im Posteingang, bei Reitern nur in „Allgemein“ (die anderen ordnet Gmail schon).
  function orderHere() { return isFolder("inbox") && (!S.tabs.length || S.tab === "primary"); }
  // Die Suche nennt keine Anhänge: ein Aufruf findet die Verläufe mit Anhang im Zeitraum der Seite,
  // nur für diese holt das Modul die Dateinamen (höchstens 3 gleichzeitig, 20 je Seite).
  async function loadAttachments() {
    const list = S.threads.filter((t) => t.date != null);
    const q = list.length ? L.attachmentQuery(query(), Math.max(...list.map((t) => t.date)), Math.min(...list.map((t) => t.date))) : null;
    if (!q) return;
    const gen = ++attGen;
    try {
      const input = { query: q, pageSize: PAGE, view: "THREAD_VIEW_IDS_ONLY" };
      if (L.wantsTrash(S.view)) input.includeTrash = true;
      const r = await gmail.callTool("search_threads", input, { cache: { staleTime: 120000, gcTime: 600000 } });
      if (gen !== attGen) return;
      const found = new Set((r.payload?.threads || []).map((t) => String(t.id)));
      const todo = list.filter((t) => found.has(t.id)).map((t) => t.id);
      for (const id of todo) S.attIds.add(id);
      schedule();
      const open = todo.filter((id) => !S.att.has(id)).slice(0, 20);
      let i = 0;
      const work = async () => {
        while (i < open.length && gen === attGen) {
          const id = open[i++];
          try {
            const t = await gmail.callTool("get_thread", { threadId: id, messageFormat: "PLAIN_TEXT" }, { cache: { staleTime: 300000, gcTime: 1800000 } });
            S.att.set(id, L.normThread(t.payload).messages.flatMap((m) => m.attachments).filter((a) => a.name));
            schedule();
          } catch { /* Büroklammer bleibt ohne Namen */ }
        }
      };
      await Promise.all([work(), work(), work()]);
    } catch { /* Anhänge sind Zusatz */ }
  }
  // Zahl „neu“ je Reiter: ungelesene Verläufe im Posteingang der Kategorie.
  async function loadTabNew() {
    if (!S.tabs.length || !isFolder("inbox")) return;
    const gen = ++tabGen;
    await Promise.all(S.tabs.map(async (t) => {
      try {
        const r = await gmail.callTool("search_threads", { query: `${L.tabQuery(t.id, S.tabs)} is:unread`, pageSize: PAGE, view: "THREAD_VIEW_IDS_ONLY" }, { cache: { staleTime: 60000, gcTime: 600000 } });
        if (gen !== tabGen) return;
        const n = (r.payload?.threads || []).length;
        S.tabNew.set(t.id, r.payload?.nextPageToken ? `${n}+` : n);
      } catch { /* Reiter bleibt ohne Zahl */ }
    }));
    if (gen === tabGen) renderTabs();
  }
  async function loadDrafts() {
    const gen = listGen;
    try {
      const r = await gmail.callTool("list_drafts", { pageSize: PAGE, view: "DRAFT_VIEW_FULL" });
      if (gen !== listGen) return;
      S.drafts = (r.payload?.drafts || []).map((d) => ({ draftId: String(d.id || ""), msg: L.normMessage(d) }));
      S.listErr = null;
    } catch (e) { if (gen !== listGen) return; S.listErr = e; }
    S.loading = false;
    renderBar(); renderList();
  }
  function refresh() {
    enriched.clear();
    for (const t of ["search_threads", "get_thread", "list_labels"]) gmail.invalidate?.(t);
    loadLabels();
    if (S.openId) openThread(S.openId, true);
    else startList();
  }

  // ---------- Werkzeugleiste, Reiter ----------
  function sep() { return h("span", { class: "sep" }); }
  function targets() { return S.openId ? [S.openId] : S.checked.size ? [...S.checked] : S.cursor ? [S.cursor] : []; }
  function known(id) { return (S.open?.id === id ? S.open : null) || S.threads.find((t) => t.id === id) || null; }
  function renderBar() {
    if (S.openId) { renderReadBar(); return; }
    const list = isFolder("drafts") || isFolder("spam") ? [] : shown();
    const n = S.checked.size;
    const all = h("input", { type: "checkbox", "aria-label": "Alle auswählen", title: "Auswählen", disabled: !list.length, checked: n > 0 && n === list.length, onchange: () => select(all.checked ? "all" : "none") });
    all.indeterminate = n > 0 && n < list.length;
    const parts = [h("span", { class: "pm-selall" }, h("label", { class: "pm-cb" }, all),
      iconBtn("caret", "Auswahl: alle, keine, gelesen, ungelesen, markiert", (e) => selectMenu(e.currentTarget), { class: "pm-ib xs", disabled: !list.length, "aria-haspopup": "menu" }))];
    if (n) {
      const ids = [...S.checked];
      const inTrash = isFolder("trash");
      const anyUnread = ids.some((id) => known(id)?.unread);
      parts.push(
        inTrash ? iconBtn("restore", "Aus dem Papierkorb holen", () => untrash(ids)) : [iconBtn("archive", "Archivieren (E)", () => archive(ids)), iconBtn("spam", "Spam melden (!)", () => spam(ids)), iconBtn("trash", "Löschen (#)", () => trash(ids))],
        sep(),
        anyUnread ? iconBtn("read", "Als gelesen markieren (Umschalt+I)", () => setRead(ids, true)) : iconBtn("unread", "Als ungelesen markieren (Umschalt+U)", () => setRead(ids, false)),
        sep(),
        iconBtn("move", "Verschieben nach (V)", (e) => moveMenu(e.currentTarget, ids), { "aria-haspopup": "menu", "data-act": "move" }),
        iconBtn("label", "Labels (L)", (e) => labelMenu(e.currentTarget, ids), { "aria-haspopup": "menu", "data-act": "label" }),
        iconBtn("more", "Mehr (.)", (e) => moreMenu(e.currentTarget, ids), { "aria-haspopup": "menu", "data-act": "more" }),
        h("span", { class: "pm-seln", text: `${n} ausgewählt` }));
    } else {
      parts.push(iconBtn("refresh", "Aktualisieren (Umschalt+N)", () => refresh()),
        iconBtn("more", "Mehr (.)", (e) => moreMenu(e.currentTarget, []), { "aria-haspopup": "menu", "data-act": "more" }));
    }
    parts.push(h("span", { class: "grow" }));
    if (S.hidden.length && !isFolder("drafts")) parts.push(h("span", { class: "pm-hidn", title: "Die Gmail-Verbindung zeigt diese Verläufe ohne Inhalt (zum Beispiel Quittungen). Lesen kannst du sie in Gmail.", text: `${S.hidden.length} weitere nur in Gmail` }));
    const t = total();
    const count = isFolder("drafts") ? S.drafts.length : S.threads.length + S.hidden.length;
    parts.push(h("span", { class: "pm-pager", text: L.pageText(pageStart(), count, t.n, t.exact, !!S.next) }),
      iconBtn("prev", "Neuere", () => turnPage(-1), { disabled: S.page === 0 }),
      iconBtn("next", "Ältere", () => turnPage(1), { disabled: !S.next }));
    bar.replaceChildren(...parts.flat(Infinity).filter(Boolean));
  }
  function renderReadBar() {
    const id = S.openId;
    const t = current();
    const ids = [id];
    const inTrash = isFolder("trash") || !!t?.labels?.includes("TRASH");
    const inInbox = t?.labels ? t.labels.includes("INBOX") : isFolder("inbox");
    const list = shown();
    const idx = list.findIndex((x) => x.id === id);
    const tt = total();
    const parts = [
      iconBtn("back", "Zurück zur Liste (U)", () => closeReader()), sep(),
      inTrash ? iconBtn("restore", "Aus dem Papierkorb holen", () => untrash(ids))
        : [inInbox ? iconBtn("archive", "Archivieren (E)", () => archive(ids)) : iconBtn("unarchive", "In den Posteingang verschieben", () => toInbox(ids)),
          iconBtn("spam", "Spam melden (!)", () => spam(ids)), iconBtn("trash", "Löschen (#)", () => trash(ids))],
      sep(),
      iconBtn("unread", "Als ungelesen markieren (Umschalt+U)", () => setRead(ids, false)),
      sep(),
      iconBtn("move", "Verschieben nach (V)", (e) => moveMenu(e.currentTarget, ids), { "aria-haspopup": "menu", "data-act": "move" }),
      iconBtn("label", "Labels (L)", (e) => labelMenu(e.currentTarget, ids), { "aria-haspopup": "menu", "data-act": "label" }),
      iconBtn("more", "Mehr (.)", (e) => moreMenu(e.currentTarget, ids), { "aria-haspopup": "menu", "data-act": "more" }),
      h("span", { class: "grow" }),
      S.sample ? textBtn("spark", "Zusammenfassen", () => reader.summarize(), { class: "pm-btn ghost sm", title: "KI fasst den Verlauf zusammen (Umschalt+Z)" }) : null,
      opts.onCreateTask ? textBtn("task", taskLabel, () => toTask(), { class: "pm-btn ghost sm", title: `${taskLabel} aus dieser Mail (Umschalt+T)` }) : null,
      opts.onCreateEvent ? textBtn("event", "Termin", () => toEvent(), { class: "pm-btn ghost sm", title: "Termin aus dieser Mail (Umschalt+M)" }) : null,
      idx >= 0 ? h("span", { class: "pm-pager", text: `${new Intl.NumberFormat("de-DE").format(pageStart() + idx + 1)} von ${!S.next ? new Intl.NumberFormat("de-DE").format(pageStart() + list.length) : tt.exact && tt.n != null ? new Intl.NumberFormat("de-DE").format(Math.max(tt.n, pageStart() + list.length)) : "vielen"}` }) : null,
      idx >= 0 ? [iconBtn("prev", "Neuer (K)", () => step(-1), { disabled: idx <= 0 }), iconBtn("next", "Älter (J)", () => step(1), { disabled: idx >= list.length - 1 })] : null,
    ];
    bar.replaceChildren(...parts.flat(Infinity).filter(Boolean));
  }
  function renderTabs() {
    const on = S.tabs.length > 0 && isFolder("inbox") && !S.openId;
    tabsEl.hidden = !on;
    if (!on) return;
    tabsEl.replaceChildren(...S.tabs.map((t) => {
      const sel = S.tab === t.id;
      const n = S.tabNew.get(t.id);
      return h("button", { type: "button", role: "tab", class: "pm-tab", "aria-selected": String(sel), tabindex: sel ? "0" : "-1", onclick: () => { if (S.tab === t.id) return; S.tab = t.id; resetPages(); S.cursor = null; S.triageFilter = "alle"; startList(); } },
        icon(t.icon), h("span", { class: "nm", text: t.name }), n && !sel ? h("span", { class: "new", text: `${n} neu` }) : null);
    }));
  }
  function select(kind) {
    S.checked = new Set(L.selectIds(shown(), kind));
    renderBar(); renderList();
  }
  function selectMenu(anchor) {
    popMenu(layer, anchor, [["all", "Alle", "* A"], ["none", "Keine", "* N"], ["read", "Gelesen", "* R"], ["unread", "Ungelesen", "* U"], ["starred", "Markiert", "* S"], ["unstarred", "Nicht markiert", "* T"]].map(([k, label, hint]) => ({ label, hint, run: () => select(k) })), { label: "Auswahl" });
  }
  function moreMenu(anchor, ids) {
    if (!ids.length) {
      const unread = shown().filter((t) => t.unread).map((t) => t.id);
      popMenu(layer, anchor, [
        { label: "Alle auf dieser Seite als gelesen markieren", icon: "read", disabled: !unread.length, run: async () => { if (await confirmBox(`${unread.length} ungelesene Mails auf dieser Seite als gelesen markieren?`, "Als gelesen markieren")) setRead(unread, true); } },
        "sep",
        S.sample ? { label: "Posteingang von selbst ordnen (KI)", checked: S.autoOrder, run: () => { setAuto(!S.autoOrder); opts.onAutoOrder?.(S.autoOrder); } } : null,
        S.sample && orderHere() ? { label: "Jetzt neu ordnen", icon: "spark", hint: "⇧O", run: () => order.auto(S.threads, true) } : null,
        S.sample ? "sep" : null,
        { label: "Tastenkürzel", icon: "keys", hint: "?", run: () => help() },
      ], { label: "Mehr" });
      return;
    }
    const ts = ids.map(known).filter(Boolean);
    const anyStar = ts.some((t) => t.labels?.includes("STARRED")), anyImp = ts.some((t) => t.labels?.includes("IMPORTANT"));
    const url = S.openId ? L.safeUrl(current()?.url) : null;
    popMenu(layer, anchor, [
      S.openId ? null : { label: "Als gelesen markieren", icon: "read", hint: "⇧I", run: () => setRead(ids, true) },
      S.openId ? null : { label: "Als ungelesen markieren", icon: "unread", hint: "⇧U", run: () => setRead(ids, false) },
      { label: anyImp ? "Als nicht wichtig markieren" : "Als wichtig markieren", icon: "important", hint: anyImp ? "-" : "+", run: () => setImportant(ids, !anyImp) },
      { label: anyStar ? "Markierung entfernen" : "Markieren", icon: "star", hint: "S", run: () => setStar(ids, !anyStar) },
      url ? "sep" : null,
      url ? { label: "In Gmail öffnen", icon: "open", href: url } : null,
    ], { label: "Mehr", alignRight: false });
  }
  function moveMenu(anchor, ids) {
    const from = S.view.kind === "label" ? S.view.id : null;
    const items = S.labels.filter((l) => l.id !== from).map((l) => ({ label: l.name, dot: l.bg || "transparent", run: () => moveTo(ids, l) }));
    popMenu(layer, anchor, [...items, items.length ? "sep" : h("p", { class: "pm-mute pm-pop-n", text: "Keine eigenen Labels. Labels legst du in Gmail an." }),
      { label: "Posteingang", icon: "inbox", run: () => toInbox(ids) }], { label: "Verschieben nach", title: "Verschieben nach" });
  }
  function labelMenu(anchor, ids) {
    const ts = () => ids.map(known).filter(Boolean);
    const rows = S.labels.map((l) => {
      const has = ts().length > 0 && ts().every((t) => (t.labels || []).includes(l.id));
      const cb = h("input", { type: "checkbox", id: `pm-l-${l.id}`, checked: has });
      cb.addEventListener("change", async () => {
        cb.disabled = true;
        const ok = await applyLabel(ids, l, cb.checked);
        if (!ok) cb.checked = !cb.checked;
        cb.disabled = false;
      });
      const dot = h("span", { class: "pm-dot" });
      dot.style.setProperty("--lc", l.bg || "transparent");
      return h("label", { class: "pm-check", for: `pm-l-${l.id}` }, cb, dot, h("span", { text: l.name }));
    });
    popMenu(layer, anchor, [rows.length ? h("div", { class: "pm-pop-list" }, rows) : h("p", { class: "pm-mute pm-pop-n", text: "Keine eigenen Labels. Labels legst du in Gmail an." })], { label: "Labels", title: "Labels zuweisen", focusSel: "input" });
  }

  // ---------- Liste zeichnen ----------
  function renderList() {
    if (S.openId) return;
    const frag = [];
    if (isFolder("spam")) {
      const n = L.folderCount(folder(), S.counts);
      listEl.replaceChildren(h("div", { class: "pm-empty big" }, h("strong", { text: n ? `${n} Mails im Spam` : "Spam" }),
        h("p", { text: "Die Gmail-Verbindung zeigt Spam aus Sicherheitsgründen nicht an. Zum Durchsehen öffnest du den Ordner in Gmail." }),
        h("a", { class: "pm-btn ghost", href: SPAM_URL, target: "_blank", rel: "noopener noreferrer" }, icon("open"), h("span", { text: "Spam in Gmail öffnen" }))));
      return;
    }
    const drafts = isFolder("drafts");
    const counts = order.counts(S.threads);
    const any = Object.values(counts).some((n) => n > 0);
    // Feste Gruppen im Posteingang (dauerhaft geordnet); in anderen Ordnern nur, wenn schon eingeordnet.
    if (!drafts && S.threads.length && orderHere() && (S.sample || any)) {
      const busy = order.busy();
      frag.push(h("div", { class: "pm-seg", role: "group", "aria-label": "Gruppen" },
        [["alle", "Alle", S.threads.length], ...Object.entries(L.GROUPS).map(([k, n]) => [k, n, counts[k]])].map(([k, lbl, n]) =>
          h("button", { type: "button", "aria-pressed": String(S.triageFilter === k), class: `g-${k}`, onclick: () => { S.triageFilter = k; S.checked.clear(); S.cursor = null; renderBar(); renderList(); } },
            h("span", { text: lbl }), h("span", { class: "n", text: String(n) }))),
        h("span", { class: "grow" }),
        S.triageFilter === "werbung" && counts.werbung && !isFolder("trash") ? h("button", { type: "button", class: "pm-link", text: `Alle ${counts.werbung} archivieren`, onclick: archiveAds }) : null,
        busy ? h("span", { class: "pm-mute pm-seg-s", text: "KI ordnet …" }) : null,
        S.sample ? iconBtn("spark", "Jetzt neu ordnen (Umschalt+O). Deine eigene Wahl bleibt.", () => order.auto(S.threads, true), { class: "pm-ib sm", disabled: busy }) : null));
    }
    if (S.listErr) {
      const deny = L.DENY.has(S.listErr.code);
      frag.push(h("div", { class: `pm-empty ${deny ? "big" : ""}` }, h("p", { class: "bad", text: L.errorText(S.listErr) }), deny ? null : h("button", { type: "button", class: "pm-btn ghost", text: "Noch einmal laden", onclick: () => startList() })));
    }
    if (S.loading) frag.push(h("div", { class: "pm-empty" }, h("p", { class: "pm-mute", text: "Mails werden geladen." })));
    const ul = h("ul", { class: "pm-rows", "aria-label": "Mails" });
    if (drafts) {
      for (const d of S.drafts) ul.append(draftRow(d));
      if (!S.loading && !S.listErr && !S.drafts.length) frag.push(emptyHint("Du hast keine gespeicherten Entwürfe."));
    } else {
      const list = shown();
      // Platzhalter nur in „Alle“: die Gruppen ordnet die KI, und ohne Inhalt gibt es nichts zu ordnen.
      const rows = S.triageFilter === "alle" ? L.placeHidden(list, S.hidden) : list;
      for (const t of rows) ul.append(t.hidden ? hiddenRow(t) : row(t));
      if (!S.loading && !S.listErr && !rows.length) frag.push(emptyHint(S.view.kind === "search" ? "Keine Nachrichten entsprechen deiner Suche." : isFolder("inbox") ? (S.tabs.length && S.tab !== "primary" ? "In diesem Reiter liegt nichts." : "Der Posteingang ist leer.") : isFolder("snoozed") ? "Keine zurückgestellten Mails. Zurückstellen geht nur in Gmail selbst." : S.view.kind === "label" ? "Mit diesem Label gibt es keine Mails." : "Hier ist nichts."));
    }
    frag.push(ul);
    if (S.storedAt && !S.listErr && !drafts && (S.threads.length || S.hidden.length)) frag.push(h("p", { class: "pm-fresh", text: `Stand ${new Intl.DateTimeFormat("de-DE", { timeZone: L.TZ, hour: "2-digit", minute: "2-digit" }).format(S.storedAt)} Uhr${S.page === 0 ? ", aktualisiert sich jede Minute und beim Zurückkommen" : ""}` }));
    listEl.replaceChildren(...frag);
  }
  // Verlauf, den die Gmail-Verbindung ohne Inhalt liefert: nur Öffnen in Gmail, keine Aktionen.
  function hiddenRow(x) {
    return h("li", { class: "pm-row-item pm-hidden", "data-hidden": x.id, title: "Die Gmail-Verbindung zeigt diesen Verlauf nicht an (zum Beispiel Quittungen oder Sicherheitsmails). Lesen kannst du ihn in Gmail.", onclick: (e) => { if (!e.target.closest("a")) e.currentTarget.querySelector("a")?.click(); } },
      h("div", { class: "r1" },
        h("span", { class: "pm-hid-ic", "aria-hidden": "true" }, icon("info")),
        h("span", { class: "from", text: "Nur in Gmail lesbar" }),
        h("span", { class: "mid" }, h("span", { class: "snip", text: x.count > 1 ? `${x.count} Nachrichten, Inhalt nur in Gmail` : "Inhalt nur in Gmail" })),
        extLink(x.url, "In Gmail öffnen", "pm-link pm-hid-open", "open"),
        h("span", { class: "date", title: x.date != null ? L.longDate(x.date) : "", text: x.date != null ? L.listDate(x.date) : "" })));
  }
  function emptyHint(text) { return h("div", { class: "pm-empty" }, h("p", { class: "pm-mute", text })); }
  function rowLabels(t) {
    const own = (t.labels || []).map(ctx.labelById).filter((l) => l && !(S.view.kind === "label" && S.view.id === l.id));
    const chips = own.map((l) => labelChip(l));
    if (!isFolder("inbox") && t.labels?.includes("INBOX")) chips.unshift(h("span", { class: "chip lbl sys", text: "Posteingang" }));
    return chips;
  }
  function row(t) {
    const grp = order.group(t);
    const why = order.entry(t.id)?.why;
    const ready = !!order.draftFor(t);
    const star = !!t.labels?.includes("STARRED"), imp = !!t.labels?.includes("IMPORTANT");
    const checked = S.checked.has(t.id);
    const chips = rowLabels(t);
    const names = S.att.get(t.id);
    const inTrash = isFolder("trash");
    const stop = (fn) => (e) => { e.stopPropagation(); return fn(e); };
    const cb = h("input", { type: "checkbox", checked, "aria-label": `Auswählen: ${t.subject || "ohne Betreff"}`, onclick: (e) => e.stopPropagation(), onchange: () => { if (cb.checked) S.checked.add(t.id); else S.checked.delete(t.id); li.classList.toggle("checked", cb.checked); renderBar(); } });
    const li = h("li", { tabindex: "-1", class: `pm-row-item${t.unread ? " unread" : ""}${checked ? " checked" : ""}${S.cursor === t.id ? " cursor" : ""}`, "data-id": t.id, onclick: (e) => { if (e.target.closest("button,input,label,a")) return; S.cursor = t.id; openThread(t.id); } },
      h("div", { class: "r1" },
        h("label", { class: "pm-cb", onclick: (e) => e.stopPropagation() }, cb),
        iconBtn("star", star ? "Markiert. Markierung entfernen" : "Nicht markiert. Markieren", stop(() => setStar([t.id], !star)), { class: `pm-ib pm-st${star ? " on" : ""}`, "aria-pressed": String(star) }),
        iconBtn("important", imp ? "Wichtig. Als nicht wichtig markieren" : "Als wichtig markieren", stop(() => setImportant([t.id], !imp)), { class: `pm-ib pm-imp${imp ? " on" : ""}`, "aria-pressed": String(imp) }),
        h("span", { class: "from" },
          L.senderLine(t, S.me, isFolder("sent")).map((p, i) => [i ? ", " : null, h("span", { class: p.unread ? "b" : null, text: p.name || "…" })]),
          t.count > 1 ? h("span", { class: "cnt", text: String(t.count) }) : null),
        h("span", { class: "mid" },
          (grp || chips.length) ? h("span", { class: "chips" }, grp && S.triageFilter === "alle" && orderHere() ? h("span", { class: `chip grp g-${grp}`, title: why || L.GROUPS[grp], text: L.GROUPS[grp] }) : null, chips) : null,
          h("span", { class: "subj", text: t.subject || (t.subject === "" ? "(kein Betreff)" : "…") }),
          t.snippet ? [h("span", { class: "dash", text: " – " }), h("span", { class: "snip", text: t.snippet })] : null),
        ready ? h("span", { class: "rdy", title: "Antwortentwurf der KI liegt bereit" }, icon("pen")) : null,
        S.attIds.has(t.id) && !names?.length ? h("span", { class: "clipi", title: "Hat Anhang" }, icon("clip")) : null,
        h("span", { class: "date", title: L.longDate(t.date), text: L.listDate(t.date) }),
        h("span", { class: "acts" },
          inTrash ? iconBtn("restore", "Aus dem Papierkorb holen", stop(() => untrash([t.id])))
            : [t.labels?.includes("INBOX") || isFolder("inbox") ? iconBtn("archive", "Archivieren", stop(() => archive([t.id]))) : iconBtn("unarchive", "In den Posteingang verschieben", stop(() => toInbox([t.id]))),
              iconBtn("trash", "Löschen", stop(() => trash([t.id])))],
          t.unread ? iconBtn("read", "Als gelesen markieren", stop(() => setRead([t.id], true))) : iconBtn("unread", "Als ungelesen markieren", stop(() => setRead([t.id], false))))),
      names?.length ? h("div", { class: "r2" }, names.slice(0, 3).map((a) => attChip(a.name, a.mime)), names.length > 3 ? h("span", { class: "pm-attc more", text: `+${names.length - 3}` }) : null) : null);
    return li;
  }
  function draftRow(d) {
    const m = d.msg;
    const openIt = () => composer.open({ mode: "draft", draftId: d.draftId, to: m.to.join(", "), cc: m.cc.join(", "), bcc: m.bcc.join(", "), subject: m.subject || "", body: m.text || "", threadId: m.threadId, remoteAtt: m.attachments.map((a) => a.name) });
    return h("li", { tabindex: "-1", class: "pm-row-item draft", onclick: openIt },
      h("div", { class: "r1" },
        h("span", { class: "pm-cb" }), h("span", { class: "pm-st" }), h("span", { class: "pm-imp" }),
        h("span", { class: "from" }, h("span", { class: "draftw", text: "Entwurf" }), m.to.length ? `, an ${m.to.join(", ")}` : null),
        h("span", { class: "mid" }, h("span", { class: "subj", text: m.subject || "(kein Betreff)" }), m.snippet ? [h("span", { class: "dash", text: " – " }), h("span", { class: "snip", text: m.snippet })] : null),
        m.attachments.length ? h("span", { class: "clipi", title: "Hat Anhang" }, icon("clip")) : null,
        h("span", { class: "date", text: L.listDate(m.date) })));
  }

  // ---------- Lesen ----------
  function current() { return S.open || S.threads.find((t) => t.id === S.openId) || null; }
  function lastMsg(t) { return t?.last?.id ? t.last : t?.messages?.[t.messages.length - 1] || null; }
  function closeReader() {
    S.openId = null; S.open = null; S.openErr = null;
    root.classList.remove("reading");
    reader.render();
    renderBar(); renderTabs(); renderList();
    listEl.querySelector(".cursor")?.scrollIntoView?.({ block: "nearest" });
  }
  async function openThread(id, keepInline) {
    if (!keepInline && S.openId !== id && !(await composer.leaveInline())) return;
    const fresh = S.openId !== id;
    S.openId = id; S.openErr = null;
    if (fresh) S.open = null;
    S.cursor = id;
    root.classList.add("reading");
    layer.querySelector(".pm-pop")?.remove();
    renderBar(); renderTabs(); reader.render(fresh);
    try {
      const r = await gmail.callTool("get_thread", { threadId: id, messageFormat: "PLAIN_TEXT" });
      if (S.openId !== id) return;
      S.open = L.normThread(r.payload);
      learnMe(S.open);
      S.att.set(id, S.open.messages.flatMap((m) => m.attachments).filter((a) => a.name));
      renderBar(); reader.render(fresh);
      // Gelesen erst nach kurzer Lesezeit: beim schnellen Blättern mit J und K bleibt alles ungelesen.
      clearTimeout(readTimer);
      if (markRead && S.open.unread) readTimer = setTimeout(() => {
        if (S.openId !== id || !S.open?.unread) return;
        patchLabels(id, [], ["UNREAD"]);
        gmail.callTool("unlabel_thread", { threadId: id, labelIds: ["UNREAD"] }).then(() => { gmail.invalidate?.("search_threads"); gmail.invalidate?.("list_labels"); loadLabels(); }).catch(() => {});
      }, 1500);
    } catch (e) {
      if (S.openId !== id) return;
      S.openErr = e;
      reader.render();
    }
  }
  function step(d) {
    const list = shown();
    const i = list.findIndex((t) => t.id === S.openId);
    const nextT = list[i + d];
    if (i >= 0 && nextT) openThread(nextT.id);
  }
  function moveCursor(d) {
    const list = isFolder("drafts") ? [] : shown();
    if (!list.length) return;
    let i = list.findIndex((t) => t.id === S.cursor);
    i = i < 0 ? 0 : Math.min(list.length - 1, Math.max(0, i + d));
    S.cursor = list[i].id;
    for (const li of listEl.querySelectorAll(".pm-row-item")) li.classList.toggle("cursor", li.dataset.id === S.cursor);
    listEl.querySelector(".cursor")?.scrollIntoView?.({ block: "nearest" });
  }

  // ---------- Handeln ----------
  function addL(id, labelIds) { return gmail.callTool("label_thread", { threadId: id, labelIds }); }
  function remL(id, labelIds) { return gmail.callTool("unlabel_thread", { threadId: id, labelIds }); }
  function many(n, one, more) { return n === 1 ? one : `${n} ${more}`; }
  /** Führt einen Schritt je Verlauf aus, hält beim ersten Fehler an und meldet, wie weit es kam. */
  async function run(ids, stepFn) {
    const ok = [];
    for (const id of ids) {
      try { await stepFn(id); ok.push(id); }
      catch (e) {
        const text = e?.code === "not_in_manifest" ? "Dieser Schritt ist für die App noch nicht freigegeben." : L.errorText(e);
        setNote(ids.length > 1 ? `${ok.length} von ${ids.length} erledigt. ${text}` : text, "bad");
        break;
      }
    }
    return ok;
  }
  function patchLabels(id, add = [], rem = []) {
    const fix = (ls) => (ls == null ? ls : [...new Set([...ls.filter((x) => !rem.includes(x)), ...add])]);
    const unread = (v) => (add.includes("UNREAD") ? true : rem.includes("UNREAD") ? false : v);
    const fn = (t) => ({ ...t, labels: fix(t.labels ?? []), unread: unread(t.unread), messages: t.messages.map((m) => ({ ...m, labels: fix(m.labels), unread: unread(m.unread) })) });
    S.threads = S.threads.map((t) => (t.id === id ? fn(t) : t));
    if (enriched.has(id)) enriched.set(id, fn(enriched.get(id)));
    if (S.open?.id === id) S.open = fn(S.open);
  }
  function dropFromList(ids) {
    const gone = new Set(ids);
    const list = shown();
    const i = list.findIndex((t) => gone.has(t.id));
    const nextT = list.slice(i + 1).find((t) => !gone.has(t.id)) || list.slice(0, Math.max(i, 0)).reverse().find((t) => !gone.has(t.id)) || null;
    S.threads = S.threads.filter((t) => !gone.has(t.id));
    for (const id of ids) S.checked.delete(id);
    if (S.cursor && gone.has(S.cursor)) S.cursor = nextT?.id || null;
    if (S.openId && gone.has(S.openId)) closeReader();
    else { renderBar(); renderList(); }
    if (S.page > 0) fetchPage();
  }
  function after(ok, leaves) {
    if (!ok.length) return;
    dirty();
    if (leaves) dropFromList(ok);
    else { renderBar(); schedule(); if (S.openId) reader.render(); }
  }
  async function archive(ids) {
    const ok = await run(ids, (id) => remL(id, ["INBOX"]));
    for (const id of ok) patchLabels(id, [], ["INBOX"]);
    after(ok, isFolder("inbox"));
    if (ok.length) toast(many(ok.length, "Konversation archiviert.", "Konversationen archiviert."), async () => { for (const id of ok) await write("label_thread", { threadId: id, labelIds: ["INBOX"] }); });
  }
  async function toInbox(ids) {
    const ok = await run(ids, (id) => addL(id, ["INBOX"]));
    for (const id of ok) patchLabels(id, ["INBOX"]);
    after(ok, false);
    if (ok.length) toast(many(ok.length, "In den Posteingang verschoben.", "Konversationen in den Posteingang verschoben."), async () => { for (const id of ok) await write("unlabel_thread", { threadId: id, labelIds: ["INBOX"] }); });
  }
  async function trash(ids) {
    const wasInbox = new Map(ids.map((id) => [id, known(id)?.labels ? known(id).labels.includes("INBOX") : isFolder("inbox")]));
    const ok = await run(ids, (id) => gmail.callTool("trash_thread", { threadId: id }));
    after(ok, !isFolder("trash"));
    // untrash_thread legt nicht zurück in den Posteingang: das Label dafür setzt „Rückgängig“ selbst wieder.
    if (ok.length) toast(many(ok.length, "In den Papierkorb gelegt.", "Konversationen in den Papierkorb gelegt.") + " Gmail leert ihn nach 30 Tagen.", async () => {
      for (const id of ok) { await write("untrash_thread", { threadId: id }); if (wasInbox.get(id)) await write("label_thread", { threadId: id, labelIds: ["INBOX"] }); }
    });
  }
  async function untrash(ids) {
    const ok = await run(ids, (id) => gmail.callTool("untrash_thread", { threadId: id }));
    after(ok, isFolder("trash"));
    if (ok.length) toast(many(ok.length, "Aus dem Papierkorb geholt.", "Konversationen aus dem Papierkorb geholt."));
  }
  async function spam(ids) {
    const wasInbox = new Map(ids.map((id) => [id, !!known(id)?.labels?.includes("INBOX")]));
    const ok = await run(ids, (id) => gmail.callTool("mark_thread_spam", { threadId: id }));
    after(ok, true);
    if (ok.length) toast(many(ok.length, "Als Spam gemeldet.", "Konversationen als Spam gemeldet."), async () => {
      for (const id of ok) { await write("unmark_thread_spam", { threadId: id }); if (wasInbox.get(id)) await write("label_thread", { threadId: id, labelIds: ["INBOX"] }); }
    });
  }
  async function setRead(ids, read) {
    const ok = await run(ids, (id) => (read ? remL(id, ["UNREAD"]) : addL(id, ["UNREAD"])));
    for (const id of ok) patchLabels(id, read ? [] : ["UNREAD"], read ? ["UNREAD"] : []);
    if (!read && S.openId && ok.includes(S.openId)) { dirty(); closeReader(); toast("Als ungelesen markiert."); return ok.length > 0; }
    after(ok, false);
    return ok.length > 0;
  }
  async function setStar(ids, on) {
    const ok = await run(ids, (id) => (on ? addL(id, ["STARRED"]) : remL(id, ["STARRED"])));
    for (const id of ok) patchLabels(id, on ? ["STARRED"] : [], on ? [] : ["STARRED"]);
    after(ok, false);
  }
  async function setImportant(ids, on) {
    const ok = await run(ids, (id) => (on ? addL(id, ["IMPORTANT"]) : remL(id, ["IMPORTANT"])));
    for (const id of ok) patchLabels(id, on ? ["IMPORTANT"] : [], on ? [] : ["IMPORTANT"]);
    after(ok, false);
  }
  async function applyLabel(ids, l, on) {
    const ok = await run(ids, (id) => (on ? addL(id, [l.id]) : remL(id, [l.id])));
    for (const id of ok) patchLabels(id, on ? [l.id] : [], on ? [] : [l.id]);
    after(ok, !on && S.view.kind === "label" && S.view.id === l.id && !S.openId);
    return ok.length === ids.length;
  }
  /** Verschieben wie in Gmail: Ziel-Label dazu, aktuelle Ablage (Posteingang oder Label der Ansicht) weg. */
  async function moveTo(ids, l) {
    const from = S.view.kind === "label" ? S.view.id : "INBOX";
    const ok = await run(ids, async (id) => { await addL(id, [l.id]); if (known(id)?.labels?.includes(from) ?? true) await remL(id, [from]); });
    for (const id of ok) patchLabels(id, [l.id], [from]);
    after(ok, isFolder("inbox") || S.view.kind === "label");
    if (ok.length) toast(many(ok.length, `Verschoben nach ${l.name}.`, `Konversationen verschoben nach ${l.name}.`), async () => {
      for (const id of ok) { await write("label_thread", { threadId: id, labelIds: [from] }); await write("unlabel_thread", { threadId: id, labelIds: [l.id] }); }
    });
  }
  async function archiveAds() {
    const ids = S.threads.filter((t) => order.group(t) === "werbung" && (t.labels ? t.labels.includes("INBOX") : true)).map((t) => t.id);
    if (!ids.length) return;
    if (!(await confirmBox(`${ids.length} Mails, die die KI als Werbung eingeordnet hat, aus dem Posteingang archivieren? Sie bleiben unter „Alle Nachrichten“.`, "Archivieren"))) return;
    S.triageFilter = "alle";
    await archive(ids);
  }
  async function toTask() {
    const t = current();
    if (!t || !opts.onCreateTask) return;
    try { await opts.onCreateTask(L.makeTask(t, lastMsg(t))); toast(`${taskLabel === "Aufgabe" ? "Aufgabe angelegt" : "Angelegt"}.`); }
    catch (e) { setNote(`Das ließ sich nicht anlegen${e?.message ? ": " + e.message : "."}`, "bad"); }
  }
  async function toEvent() {
    const t = current();
    if (!t || !opts.onCreateEvent) return;
    try { await opts.onCreateEvent(L.makeEvent(t, lastMsg(t), todayKey())); }
    catch (e) { setNote(`Der Termin ließ sich nicht anlegen${e?.message ? ": " + e.message : "."}`, "bad"); }
  }

  // ---------- Tastenkürzel wie in Gmail ----------
  const KEYS = [
    ["Schreiben und suchen", [["C", "Schreiben"], ["/", "Suchen"], ["Strg+Enter", "Senden (im Schreibfenster)"], ["Esc", "Fenster oder Menü schließen"]]],
    ["Liste", [["J / K", "ältere, neuere Konversation"], ["Enter oder O", "öffnen"], ["X", "Konversation auswählen"], ["* dann A, N, R, U, S, T", "alle, keine, gelesene, ungelesene, markierte, nicht markierte auswählen"], ["Umschalt+N", "aktualisieren"], ["U", "zurück zur Liste"]]],
    ["Aktionen", [["E", "archivieren"], ["#", "löschen (Papierkorb)"], ["!", "Spam melden"], ["S", "markieren"], ["+ oder =", "als wichtig markieren"], ["-", "als nicht wichtig markieren"], ["Umschalt+I", "als gelesen"], ["Umschalt+U", "als ungelesen"], ["L", "Labels"], ["V", "verschieben nach"], [".", "weitere Aktionen"], ["Z", "letzte Aktion rückgängig"]]],
    ["Verlauf", [["R", "antworten"], ["A", "allen antworten"], ["F", "weiterleiten"], ["N / P", "nächste, vorige Nachricht"]]],
    ["Planer", [["Umschalt+T", `${taskLabel} aus Mail`], ["Umschalt+M", "Termin aus Mail"], ["Umschalt+Z", "KI fasst zusammen"], ["Umschalt+O", "Posteingang neu ordnen (KI)"], ["?", "diese Hilfe"]]],
  ];
  function help() {
    if (layer.querySelector(".pm-help")) { layer.querySelector(".pm-modal")?.remove(); return; }
    const box = h("div", { class: "pm-modal", role: "dialog", "aria-label": "Tastenkürzel", onclick: (e) => { if (e.target === box) box.remove(); } },
      h("div", { class: "pm-dialog pm-help" }, h("b", { text: "Tastenkürzel im Mail-Bereich (wie in Gmail)" }),
        h("div", { class: "pm-help-g" }, KEYS.map(([title, keys]) => h("section", {}, h("h3", { text: title }), h("dl", {}, keys.map(([k, v]) => [h("dt", { text: k }), h("dd", { text: v })]))))),
        h("p", { class: "pm-mute", text: "Nicht dabei: G und ein Buchstabe zum Springen (G wechselt im Planer den Bereich), Zurückstellen und Ignorieren (gibt die Verbindung nicht her)." }),
        h("div", { class: "pm-row end" }, h("button", { type: "button", class: "pm-btn ghost", text: "Schließen", onclick: () => box.remove() }))));
    layer.append(box);
    box.querySelector("button").focus();
  }
  function onKey(e) {
    if (!visible() || e.defaultPrevented || e.metaKey || e.altKey) return;
    const tg = e.target;
    const inField = tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName));
    if (e.ctrlKey) return;
    // Steht ein Fenster der Seite offen (etwa ein Termin), wirken die Mail-Tasten nicht: Entf träfe sonst die Mail.
    if ([...document.querySelectorAll('dialog[open],[role="dialog"],[aria-modal="true"]')].some((n) => !root.contains(n) && !n.hidden && n.getClientRects().length > 0)) return;
    if (tg && (e.key === "Enter" || e.key === " ") && /^(BUTTON|A|SUMMARY)$/.test(tg.tagName)) return;
    if (inField) {
      if (e.key === "Escape" && tg === searchIn) searchIn.blur();
      return;
    }
    if (layer.querySelector(".pm-modal,.pm-pop")) {
      if (e.key === "Escape") { layer.querySelector(".pm-modal,.pm-pop").remove(); e.preventDefault(); }
      return;
    }
    const k = e.key;
    const run2 = (fn) => { e.preventDefault(); Promise.resolve().then(fn).catch(() => {}); };
    if (starKey && Date.now() - starKey < 1500) {
      starKey = 0;
      const kind = { a: "all", n: "none", r: "read", u: "unread", s: "starred", t: "unstarred" }[k.toLowerCase()];
      if (kind && !S.openId) return run2(() => select(kind));
    }
    const has = !!S.openId;
    const ids = targets();
    const menuBtn = (name) => bar.querySelector(`[data-act="${name}"]`);
    switch (k) {
      case "*": starKey = Date.now(); return;
      case "j": case "ArrowDown": return run2(() => (has ? step(1) : moveCursor(1)));
      case "k": case "ArrowUp": return run2(() => (has ? step(-1) : moveCursor(-1)));
      case "Enter": case "o": if (S.cursor && !has) return run2(() => openThread(S.cursor)); return;
      case "u": if (has) return run2(() => closeReader()); return;
      case "Escape":
        if (composer.escape()) return e.preventDefault();
        if (has) return run2(() => closeReader());
        if (S.checked.size) return run2(() => select("none"));
        return;
      case "x": if (!has && S.cursor) return run2(() => { if (S.checked.has(S.cursor)) S.checked.delete(S.cursor); else S.checked.add(S.cursor); renderBar(); renderList(); }); return;
      case "e": if (ids.length && !isFolder("trash")) return run2(() => archive(ids)); return;
      case "#": case "Delete": if (ids.length && !isFolder("trash")) return run2(() => trash(ids)); return;
      case "!": if (ids.length) return run2(() => spam(ids)); return;
      case "s": if (ids.length) return run2(() => setStar(ids, !ids.every((id) => known(id)?.labels?.includes("STARRED")))); return;
      case "+": case "=": if (ids.length) return run2(() => setImportant(ids, true)); return;
      case "-": if (ids.length) return run2(() => setImportant(ids, false)); return;
      case "I": if (ids.length) return run2(() => setRead(ids, true)); return;
      case "U": if (ids.length) return run2(() => setRead(ids, false)); return;
      case "l": if (ids.length) return run2(() => labelMenu(menuBtn("label") || bar, ids)); return;
      case "v": if (ids.length) return run2(() => moveMenu(menuBtn("move") || bar, ids)); return;
      case ".": return run2(() => moreMenu(menuBtn("more") || bar, S.openId ? ids : [...S.checked]));
      case "z": if (S.undo) return run2(() => undoLast()); return;
      case "r": if (S.open) return run2(() => composer.reply("reply")); return;
      case "a": if (S.open) return run2(() => composer.reply("replyAll")); return;
      case "f": if (S.open) return run2(() => composer.reply("forward")); return;
      case "n": if (has) return run2(() => reader.focusMsg(1)); return;
      case "p": if (has) return run2(() => reader.focusMsg(-1)); return;
      case "c": return run2(() => composer.open({ mode: "new" }));
      case "/": return run2(() => searchIn.focus());
      case "N": return run2(() => refresh());
      case "T": if (has && opts.onCreateTask) return run2(() => toTask()); return;
      case "M": if (has && opts.onCreateEvent) return run2(() => toEvent()); return;
      case "Z": if (S.open && S.sample) return run2(() => reader.summarize()); return;
      case "O": if (S.sample && !has && orderHere()) return run2(() => order.auto(S.threads, true)); return;
      case "?": return run2(() => help());
    }
  }

  return api();
}
