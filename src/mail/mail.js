// Mail-Modul des Planers (Etappe 3): Gmail über die claude.ai-Verbindung „Gmail“.
//
// Schnittstelle
//   mountMail(container, { gmail, sample, onCreateTask, onCreateEvent, theme, markReadOnOpen })
//     gmail          Hülle um die Gmail-Werkzeuge, am einfachsten gmailHulle(await claude.use("mcp")).
//                    Form: { callTool(tool, input, opts), watchTool(tool, input, handler, opts), invalidate?(tool) }
//                    null: das Modul zeigt einen Hinweis statt Fehlern.
//     sample         await claude.use("sample") oder null (dann keine KI-Knöpfe).
//     onCreateTask   (task) => Promise|void. task = { title, notes, source }
//     onCreateEvent  (event) => Promise|void. event = { title, description, suggestedStart:{date,time}|null, durationMin, source }
//                    source = { kind:"gmail", threadId, messageId, url, subject, from, date }  (Verweis zurück zur Mail)
//     theme          "light" | "dark" | null (Seite entscheidet) | { acc:"#2f5fd0", ... } als CSS-Variablen
//   Rückgabe: { openThread(threadId), compose(prefill), refresh(), focusSearch(), setTheme(theme), destroy() }
//
// Sicherheit: Werte aus Gmail und von der KI kommen nur per textContent in die Seite. HTML-Mails nur
// entschärft in einem iframe ohne Skripte, mit eigener CSP; externe Bilder erst auf Klick.
// Gesendet wird nur auf Klick, mit sichtbarer Empfängerzeile. Die KI schreibt nur in das Textfeld.
// Endgültiges Löschen gibt es nicht (nur Papierkorb mit Rückgängig).

import * as L from "./logik.js";

export function gmailHulle(mcp, server = "Gmail") {
  if (!mcp) return null;
  return {
    server,
    callTool: (tool, input, opts) => mcp.callTool(server, tool, input, opts),
    watchTool: (tool, input, handler, opts) => mcp.watchTool(server, tool, input, handler, opts),
    invalidate: (tool) => { try { return Promise.resolve(mcp.invalidate?.(server, tool)).catch(() => {}); } catch { return Promise.resolve(); } },
  };
}

const PAGE = 25;
const TRIAGE_KEY = "planer.mail.triage.v1";
const ICONS = {
  back: "M15 18l-6-6 6-6",
  reply: "M9 14L4 9l5-5M4 9h10a6 6 0 016 6v3",
  replyAll: "M7 14L2 9l5-5M12 14L7 9l5-5M7 9h7a6 6 0 016 6v3",
  forward: "M15 14l5-5-5-5M20 9H10a6 6 0 00-6 6v3",
  archive: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  restore: "M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5",
  label: "M3 12V4h8l10 10-8 8L3 12zM7.5 7.5h.01",
  unread: "M4 6h16v12H4zM4 7l8 6 8-6",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z",
  task: "M9 11l3 3 8-8M20 12v7a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1h11",
  event: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  open: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5",
  refresh: "M20 11a8 8 0 10-2.3 5.7M20 4v7h-7",
  pen: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
  clip: "M21 11l-8.5 8.5a5 5 0 01-7-7L14 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L15 7",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4",
  close: "M6 6l12 12M18 6L6 18",
};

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

function h(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) n.append(c instanceof Node ? c : String(c));
  return n;
}
const icon = (name) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("class", "pm-i");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", ICONS[name] || "");
  s.append(p);
  return s;
};
const iconBtn = (name, label, onclick, extra = {}) => h("button", { type: "button", class: "pm-ib", title: label, "aria-label": label, onclick: (e) => { Promise.resolve(onclick(e)).catch(() => { /* Hinweis zeigt write() */ }); }, ...extra }, icon(name));
const textWithLinks = (text) => L.linkify(text).map((p) => (p.t === "link" ? h("a", { href: p.v, target: "_blank", rel: "noopener noreferrer" }, p.v) : p.v));
const todayKey = () => { const p = new Intl.DateTimeFormat("en-CA", { timeZone: L.TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now()); return p; };

// ---------- HTML-Mails entschärfen ----------
const REMOTE = /<img[^>]+src\s*=\s*["']?\s*https?:|url\(\s*["']?\s*https?:|background\s*=\s*["']?\s*https?:/i;
function safeHtmlDoc(html, allowImages) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  doc.querySelectorAll("script,iframe,frame,frameset,object,embed,applet,form,input,button,textarea,select,option,base,meta,link,noscript,template,audio,video,source,track,portal").forEach((n) => n.remove());
  for (const el of doc.querySelectorAll("*")) {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith("on") || ["srcdoc", "formaction", "ping", "http-equiv", "srcset", "data"].includes(n)) el.removeAttribute(a.name);
      else if (["href", "xlink:href", "action", "src", "background", "poster", "lowsrc", "dynsrc"].includes(n) && /^\s*(javascript|vbscript|data:text)/i.test(a.value)) el.removeAttribute(a.name);
    }
    if (el.tagName === "A") {
      const href = el.getAttribute("href") || "";
      if (/^\s*(https:|mailto:)/i.test(href)) { el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener noreferrer"); }
      else el.removeAttribute("href");
    }
  }
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src ${allowImages ? "https: data:" : "data:"}; font-src data:; form-action 'none'`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>html{color-scheme:light}body{margin:0;padding:14px;font:15px/1.5 system-ui,"Segoe UI",sans-serif;color:#1f1f1f;background:#fff;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%!important}</style></head><body>${doc.body ? doc.body.innerHTML : ""}</body></html>`;
}

// ---------- Modul ----------
export function mountMail(container, opts = {}) {
  loadCss();
  const gmail = opts.gmail || null;
  let sample = typeof opts.sample === "function" ? opts.sample : null;
  const markRead = opts.markReadOnOpen !== false;

  const S = {
    folder: "inbox", label: null, q: "",
    threads: [], extra: [], next: null, loading: false, listErr: null, storedAt: null,
    drafts: [],
    sel: null, openId: null, open: null, openErr: null, reading: false,
    me: new Set(), myName: "", labels: [],
    msgUi: new Map(), summary: new Map(),
    triage: loadTriage(), triageFilter: "alle", triageBusy: false,
    compose: null,
  };
  const enriched = new Map();
  let stopWatch = null, enrichGen = 0, toastTimer = null, renderQueued = false, aiAbort = null;

  // Grundgerüst
  const root = h("div", { class: "pm", tabindex: "-1" });
  const folderSel = h("select", { class: "pm-sel", id: "pm-folder", "aria-label": "Ordner oder Label", onchange: () => setFolder(folderSel.value) });
  const searchIn = h("input", { type: "search", id: "pm-search", class: "pm-search", placeholder: "Mails suchen (Gmail-Suche)", "aria-label": "Mails suchen", autocomplete: "off" });
  const searchForm = h("form", { class: "pm-searchf", role: "search", onsubmit: (e) => { e.preventDefault(); S.q = searchIn.value; startList(); } }, icon("search"), searchIn);
  const triageBtn = h("button", { type: "button", class: "pm-btn ghost", title: "KI ordnet die Mails der Liste in Wichtig, Später und Werbung (Taste O)", onclick: () => triage() }, icon("spark"), h("span", { text: "Ordnen" }));
  const newBtn = h("button", { type: "button", class: "pm-btn", title: "Neue Mail (Taste C)", onclick: () => openCompose({ mode: "new" }) }, icon("pen"), h("span", { text: "Schreiben" }));
  const top = h("div", { class: "pm-top" }, folderSel, searchForm, iconBtn("refresh", "Neu laden", () => refresh()), triageBtn, newBtn);
  const note = h("div", { class: "pm-note", role: "status", "aria-live": "polite" });
  const listEl = h("section", { class: "pm-list", "aria-label": "Mailliste" });
  const readEl = h("section", { class: "pm-read", "aria-label": "Mail lesen" });
  const body = h("div", { class: "pm-body" }, listEl, readEl);
  const toastEl = h("div", { class: "pm-toast", role: "status", "aria-live": "polite", hidden: true });
  const layer = h("div", { class: "pm-layer" });
  root.append(top, note, body, toastEl, layer);
  container.textContent = "";
  container.append(root);
  setTheme(opts.theme);

  if (!gmail) { renderOffline(); return api(); }

  renderFolders();
  renderAi();
  startList();
  loadLabels();
  findMe();
  document.addEventListener("keydown", onKey);

  // ---------- Hilfen ----------
  function api() {
    return {
      openThread: (id) => { if (gmail && id) pick(String(id)); },
      compose: (pre) => gmail && openCompose({ mode: "new", ...(pre || {}) }),
      refresh: () => gmail && refresh(),
      focusSearch: () => searchIn.focus(),
      setTheme,
      destroy: () => { stopWatch?.(); aiAbort?.abort(); document.removeEventListener("keydown", onKey); root.remove(); },
    };
  }
  function setTheme(t) {
    root.removeAttribute("data-theme");
    root.style.colorScheme = "";
    if (t === "light" || t === "dark") { root.dataset.theme = t; root.style.colorScheme = t; }
    else if (t && typeof t === "object") for (const [k, v] of Object.entries(t)) if (/^[a-z][a-z0-9-]*$/.test(k) && typeof v === "string") root.style.setProperty(`--${k}`, v);
  }
  function loadTriage() { try { const o = JSON.parse(localStorage.getItem(TRIAGE_KEY)); return new Map(Array.isArray(o) ? o : []); } catch { return new Map(); } }
  function saveTriage() { try { localStorage.setItem(TRIAGE_KEY, JSON.stringify([...S.triage].slice(-500))); } catch { /* ohne Speicher */ } }
  function visible() { return root.isConnected && root.getClientRects().length > 0; }
  function schedule() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; renderList(); }); }
  function setNote(text, kind = "", action) {
    note.textContent = "";
    note.className = `pm-note ${kind}`;
    if (!text) return;
    note.append(h("span", { text }));
    if (action) note.append(h("button", { type: "button", class: "pm-link", onclick: action.run, text: action.label }));
    note.append(iconBtn("close", "Hinweis schließen", () => setNote("")));
  }
  function toast(text, undo) {
    clearTimeout(toastTimer);
    toastEl.textContent = "";
    toastEl.append(h("span", { text }));
    if (undo) toastEl.append(h("button", { type: "button", class: "pm-link", text: "Rückgängig", onclick: async () => { toastEl.hidden = true; try { await undo(); } catch (e) { setNote(L.errorText(e), "bad"); } } }));
    toastEl.hidden = false;
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 7000);
  }
  function confirmBox(text, okLabel, danger) {
    return new Promise((resolve) => {
      const done = (v) => { box.remove(); resolve(v); };
      const ok = h("button", { type: "button", class: danger ? "pm-btn danger" : "pm-btn", text: okLabel, onclick: () => done(true) });
      const box = h("div", { class: "pm-modal", role: "dialog", "aria-modal": "true", onkeydown: (e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } } },
        h("div", { class: "pm-dialog" }, h("p", { text }), h("div", { class: "pm-row end" }, h("button", { type: "button", class: "pm-btn ghost", text: "Abbrechen", onclick: () => done(false) }), ok)));
      layer.append(box);
      ok.focus();
    });
  }
  async function write(tool, input) {
    try { return await gmail.callTool(tool, input); }
    catch (e) { setNote(L.errorText(e), "bad"); throw e; }
  }
  const dirtyCaches = () => { gmail.invalidate?.("search_threads"); gmail.invalidate?.("get_thread"); };

  function renderOffline() {
    top.hidden = true;
    body.replaceChildren(h("div", { class: "pm-empty big" },
      h("strong", { text: "Gmail ist nicht verbunden" }),
      h("p", { text: "Der Planer zeigt hier deinen Posteingang, sobald die Gmail-Verbindung in claude.ai eingerichtet und für diese App freigegeben ist." }),
      h("p", { class: "pm-mute", text: "In claude.ai: Einstellungen, Connectors, Gmail hinzufügen. Danach den Planer in der Claude-App öffnen." })));
  }

  function renderAi() { triageBtn.hidden = !sample; }
  function aiError(e) {
    if (e?.code === "not_granted" || e?.code === "capability_disabled") { sample = null; renderAi(); renderReader(); setNote("Die KI-Hilfe ist in dieser Ansicht nicht verfügbar.", "bad"); return; }
    if (e?.code === "rate_limited") { setNote("Die KI ist gerade ausgelastet. Bitte kurz warten.", "bad"); return; }
    if (e?.name === "AbortError" || e?.code === "cancelled") return;
    setNote(`Die KI konnte nicht antworten${e?.code ? " (" + e.code + ")" : ""}.`, "bad");
  }

  // ---------- Ordner, Labels, eigene Adresse ----------
  function renderFolders() {
    const cur = S.label ? `label:${S.label.id}` : S.folder;
    folderSel.replaceChildren(
      ...L.FOLDERS.map((f) => h("option", { value: f.id, text: f.name })),
      S.labels.length ? h("optgroup", { label: "Labels" }, S.labels.map((l) => h("option", { value: `label:${l.id}`, text: l.name }))) : null,
    );
    folderSel.value = cur;
  }
  function setFolder(v) {
    if (v.startsWith("label:")) { S.label = S.labels.find((l) => l.id === v.slice(6)) || null; S.folder = "label"; }
    else { S.label = null; S.folder = v; }
    S.triageFilter = "alle";
    startList();
  }
  async function loadLabels() {
    try {
      const r = await gmail.callTool("list_labels", {}, { cache: { staleTime: 600000, gcTime: 3600000 } });
      S.labels = L.userLabels(r.payload);
      renderFolders();
      schedule();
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
    } catch { /* ohne eigene Adresse: Antworten an alle zeigt sie ggf. mit an */ }
  }
  function learnMe(thread) {
    for (const m of thread.messages) if (m.labels?.includes("SENT") && m.from.email) {
      S.me.add(m.from.email.toLowerCase());
      if (!S.myName && m.from.name) S.myName = m.from.name;
    }
  }

  // ---------- Liste ----------
  function query() { return L.buildQuery(S.folder, S.label?.name, S.q); }
  function startList() {
    stopWatch?.(); stopWatch = null;
    S.threads = []; S.extra = []; S.next = null; S.listErr = null; S.loading = true; S.drafts = [];
    renderList();
    if (S.folder === "drafts") { loadDrafts(); return; }
    const input = { query: query(), pageSize: PAGE, view: "THREAD_VIEW_MINIMAL" };
    if (S.folder === "trash") input.includeTrash = true;
    stopWatch = gmail.watchTool("search_threads", input, onList, { refetchInterval: 60000, cache: { staleTime: 30000, gcTime: 600000 } });
  }
  function onList(ev) {
    S.loading = false;
    if (ev.type === "error") {
      S.listErr = ev.error;
      if (L.DENY.has(ev.error?.code)) { S.threads = []; S.extra = []; }
      renderList();
      return;
    }
    const p = ev.result?.payload || {};
    S.threads = (Array.isArray(p.threads) ? p.threads : []).map((t) => withExtra(L.normThread(t)));
    if (!S.extra.length) S.next = p.nextPageToken || null;
    S.storedAt = ev.result?.cache?.storedAt ?? Date.now();
    S.listErr = null;
    renderList();
    enrich();
  }
  function withExtra(t) { const e = enriched.get(t.id); return !t.complete && e ? L.mergeThread(t, e) : t; }
  function allThreads() {
    const seen = new Set(), out = [];
    for (const t of [...S.threads, ...S.extra]) if (!seen.has(t.id)) { seen.add(t.id); out.push(t); }
    return out;
  }
  function shown() {
    const all = allThreads();
    if (S.triageFilter === "alle") return all;
    return all.filter((t) => S.triage.get(t.id)?.group === S.triageFilter);
  }
  async function more() {
    if (!S.next) return;
    const token = S.next;
    S.next = null; renderList();
    try {
      const input = { query: query(), pageSize: PAGE, view: "THREAD_VIEW_MINIMAL", pageToken: token };
      if (S.folder === "trash") input.includeTrash = true;
      const r = await gmail.callTool("search_threads", input);
      S.extra.push(...(r.payload?.threads || []).map((t) => withExtra(L.normThread(t))));
      S.next = r.payload?.nextPageToken || null;
      renderList();
      enrich();
    } catch (e) { S.next = token; setNote(L.errorText(e), "bad"); renderList(); }
  }
  // Fehlen der Suche Datum, Vorschau oder Labels, holt das Modul sie je Verlauf nach (höchstens 4 gleichzeitig).
  async function enrich() {
    const todo = allThreads().filter((t) => !t.complete && !enriched.has(t.id)).map((t) => t.id);
    if (!todo.length) return;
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
          patch(id, (t) => L.mergeThread(t, full));
        } catch { /* bleibt ohne Zusatzfelder */ }
      }
    };
    await Promise.all([work(), work(), work(), work()]);
  }
  function patch(id, fn) {
    S.threads = S.threads.map((t) => (t.id === id ? fn(t) : t));
    S.extra = S.extra.map((t) => (t.id === id ? fn(t) : t));
    if (enriched.has(id)) enriched.set(id, fn(enriched.get(id)));
    if (S.open?.id === id) S.open = { ...fn(S.open), messages: S.open.messages, last: S.open.last };
    schedule();
  }
  function dropFromList(id) {
    const list = shown();
    const idx = list.findIndex((t) => t.id === id);
    S.threads = S.threads.filter((t) => t.id !== id);
    S.extra = S.extra.filter((t) => t.id !== id);
    const next = list[idx + 1] || list[idx - 1] || null;
    if (S.openId === id) {
      if (next && wide()) { S.sel = next.id; openThread(next.id); }
      else closeReader();
    }
    schedule();
  }
  async function loadDrafts() {
    try {
      const input = { pageSize: PAGE, view: "DRAFT_VIEW_FULL" };
      if (S.q.trim()) input.query = S.q.trim();
      const r = await gmail.callTool("list_drafts", input);
      S.drafts = (r.payload?.drafts || []).map((d) => ({ draftId: String(d.id || ""), msg: L.normMessage(d) }));
      S.listErr = null;
    } catch (e) { S.listErr = e; }
    S.loading = false;
    renderList();
  }

  function renderList() {
    const frag = [];
    const counts = { wichtig: 0, spaeter: 0, werbung: 0 };
    const all = allThreads();
    for (const t of all) { const g = S.triage.get(t.id)?.group; if (g) counts[g]++; }
    if (S.folder !== "drafts" && (counts.wichtig + counts.spaeter + counts.werbung) > 0) {
      const seg = h("div", { class: "pm-seg", role: "tablist", "aria-label": "Vorschlag der KI" },
        [["alle", `Alle ${all.length}`], ...Object.entries(L.GROUPS).map(([k, n]) => [k, `${n} ${counts[k]}`])].map(([k, lbl]) =>
          h("button", { type: "button", role: "tab", "aria-selected": String(S.triageFilter === k), class: `g-${k}`, text: lbl, onclick: () => { S.triageFilter = k; renderList(); } })));
      frag.push(seg);
      if (S.triageFilter === "werbung" && counts.werbung && S.folder !== "trash") {
        frag.push(h("div", { class: "pm-hint" }, h("span", { text: "Vorschlag der KI. Nichts wurde verschoben." }), h("button", { type: "button", class: "pm-link", text: `Alle ${counts.werbung} archivieren`, onclick: archiveAds })));
      }
    }
    if (S.listErr) {
      const deny = L.DENY.has(S.listErr.code);
      frag.push(h("div", { class: `pm-empty ${deny ? "big" : ""}` }, h("p", { class: "bad", text: L.errorText(S.listErr) }), deny ? null : h("button", { type: "button", class: "pm-btn ghost", text: "Noch einmal laden", onclick: () => startList() })));
    }
    if (S.loading) frag.push(h("div", { class: "pm-empty" }, h("p", { class: "pm-mute", text: "Mails werden geladen." })));
    const ul = h("ul", { class: "pm-rows", role: "listbox", "aria-label": "Mails" });
    if (S.folder === "drafts") {
      for (const d of S.drafts) ul.append(draftRow(d));
      if (!S.loading && !S.listErr && !S.drafts.length) frag.push(h("div", { class: "pm-empty" }, h("p", { class: "pm-mute", text: "Keine Entwürfe." })));
    } else {
      const list = shown();
      for (const t of list) ul.append(row(t));
      if (!S.loading && !S.listErr && !list.length) frag.push(h("div", { class: "pm-empty" }, h("p", { class: "pm-mute", text: S.q ? "Keine Treffer." : S.folder === "inbox" ? "Der Posteingang ist leer." : "Hier ist nichts." })));
    }
    frag.push(ul);
    if (S.next) frag.push(h("button", { type: "button", class: "pm-btn ghost pm-more", text: "Weitere Mails laden", onclick: more }));
    if (S.storedAt && !S.listErr && S.folder !== "drafts") frag.push(h("p", { class: "pm-fresh", text: `Stand ${new Intl.DateTimeFormat("de-DE", { timeZone: L.TZ, hour: "2-digit", minute: "2-digit" }).format(S.storedAt)} Uhr, aktualisiert sich jede Minute` }));
    listEl.replaceChildren(...frag);
    const sel = listEl.querySelector(".sel");
    sel?.scrollIntoView?.({ block: "nearest" });
  }
  function row(t) {
    const tri = S.triage.get(t.id);
    const labels = (t.labels || []).map((id) => S.labels.find((l) => l.id === id)).filter(Boolean).slice(0, 2);
    const star = t.labels?.includes("STARRED");
    const li = h("li", { role: "option", tabindex: "-1", "aria-selected": String(S.sel === t.id), class: `pm-row-item${t.unread ? " unread" : ""}${S.sel === t.id ? " sel" : ""}`, "data-id": t.id, onclick: () => pick(t.id) },
      h("div", { class: "r1" },
        h("span", { class: "from", text: (t.senders.length ? t.senders.join(", ") : "…") }),
        t.count > 1 ? h("span", { class: "cnt", text: String(t.count) }) : null,
        h("span", { class: "date", text: L.listDate(t.date) })),
      h("div", { class: "subj", text: t.subject ?? "…" }),
      t.snippet ? h("div", { class: "snip", text: t.snippet }) : null,
      (tri || labels.length || star) ? h("div", { class: "chips" },
        star ? h("span", { class: "chip star", text: "Markiert" }) : null,
        tri ? h("span", { class: `chip g-${tri.group}`, title: tri.reason || "Vorschlag der KI", text: L.GROUPS[tri.group] }) : null,
        labels.map((l) => labelChip(l))) : null);
    return li;
  }
  function labelChip(l) {
    const c = h("span", { class: "chip lbl", text: l.name });
    if (l.bg) { c.style.background = l.bg; c.style.color = l.fg || "#fff"; c.style.borderColor = l.bg; }
    return c;
  }
  function draftRow(d) {
    const m = d.msg;
    return h("li", { role: "option", tabindex: "-1", class: "pm-row-item", onclick: () => openCompose({ mode: "draft", draftId: d.draftId, to: m.to.join(", "), cc: m.cc.join(", "), bcc: m.bcc.join(", "), subject: m.subject || "", body: m.text || "", threadId: m.threadId }) },
      h("div", { class: "r1" }, h("span", { class: "from draft", text: "Entwurf" }), h("span", { class: "from", text: m.to.length ? `an ${m.to.join(", ")}` : "ohne Empfänger" }), h("span", { class: "date", text: L.listDate(m.date) })),
      h("div", { class: "subj", text: m.subject || "(ohne Betreff)" }),
      m.snippet ? h("div", { class: "snip", text: m.snippet }) : null);
  }

  // ---------- Lesen ----------
  function wide() { return root.clientWidth >= 760; }
  function closeReader() {
    S.openId = null; S.open = null; S.reading = false;
    root.classList.remove("reading");
    renderReader();
    schedule();
  }
  async function openThread(id) {
    S.compose = null;
    S.openId = id; S.open = null; S.openErr = null; S.reading = true;
    root.classList.add("reading");
    renderReader();
    schedule();
    try {
      const r = await gmail.callTool("get_thread", { threadId: id, messageFormat: "PLAIN_TEXT" });
      if (S.openId !== id) return;
      S.open = L.normThread(r.payload);
      learnMe(S.open);
      renderReader();
      if (markRead && S.open.unread) {
        patch(id, (t) => ({ ...t, unread: false, labels: (t.labels || []).filter((x) => x !== "UNREAD") }));
        gmail.callTool("unlabel_thread", { threadId: id, labelIds: ["UNREAD"] }).then(() => gmail.invalidate?.("search_threads")).catch(() => {});
      }
    } catch (e) {
      if (S.openId !== id) return;
      S.openErr = e;
      renderReader();
    }
  }
  async function pick(id) {
    if (S.compose?.dirty && !(await confirmBox("Den Text verwerfen? Was nicht als Entwurf gespeichert ist, geht verloren.", "Verwerfen", true))) return;
    S.sel = id;
    openThread(id);
  }
  function current() { return S.open || allThreads().find((t) => t.id === S.openId) || null; }
  function lastMsg(t) { return t?.last?.id ? t.last : t?.messages?.[t.messages.length - 1] || null; }

  function renderReader() {
    if (S.compose) { renderCompose(); return; }
    if (!S.openId) {
      readEl.replaceChildren(h("div", { class: "pm-empty big" }, h("strong", { text: "Keine Mail geöffnet" }), h("p", { class: "pm-mute", text: "Wähle links eine Mail. Tasten: J und K blättern, E archiviert, R antwortet, ? zeigt alle Kürzel." })));
      return;
    }
    const t = current();
    const back = iconBtn("back", "Zurück zur Liste (U)", () => closeReader(), { class: "pm-ib pm-back" });
    if (S.openErr) {
      readEl.replaceChildren(h("div", { class: "pm-rhead" }, back), h("div", { class: "pm-empty" }, h("p", { class: "bad", text: L.errorText(S.openErr) }), h("button", { type: "button", class: "pm-btn ghost", text: "Noch einmal", onclick: () => openThread(S.openId) })));
      return;
    }
    const inTrash = S.folder === "trash" || t?.labels?.includes("TRASH");
    const inInbox = t?.labels ? t.labels.includes("INBOX") : S.folder === "inbox";
    const star = t?.labels?.includes("STARRED");
    const tools = h("div", { class: "pm-tools", role: "toolbar", "aria-label": "Aktionen" },
      iconBtn("reply", "Antworten (R)", () => replyMode("reply")),
      iconBtn("replyAll", "Allen antworten (A)", () => replyMode("replyAll")),
      iconBtn("forward", "Weiterleiten (F)", () => replyMode("forward")),
      h("span", { class: "sep" }),
      inTrash ? iconBtn("restore", "Aus dem Papierkorb holen", () => untrash())
        : [inInbox ? iconBtn("archive", "Archivieren (E)", () => archive()) : iconBtn("restore", "In den Posteingang", () => toInbox()),
          iconBtn("trash", "In den Papierkorb (#)", () => trash())],
      iconBtn("label", "Labels (L)", (e) => labelMenu(e.currentTarget)),
      iconBtn("unread", "Als ungelesen markieren (Umschalt+U)", () => markUnread()),
      iconBtn("star", star ? "Markierung entfernen (S)" : "Markieren (S)", () => toggleStar(), { "aria-pressed": String(!!star), class: `pm-ib${star ? " on" : ""}` }),
      h("span", { class: "sep" }),
      opts.onCreateTask ? h("button", { type: "button", class: "pm-btn ghost sm", title: "Aufgabe aus dieser Mail (T)", onclick: () => toTask() }, icon("task"), h("span", { text: "Aufgabe" })) : null,
      opts.onCreateEvent ? h("button", { type: "button", class: "pm-btn ghost sm", title: "Termin aus dieser Mail (M)", onclick: () => toEvent() }, icon("event"), h("span", { text: "Termin" })) : null,
      sample ? h("button", { type: "button", class: "pm-btn ghost sm", title: "KI fasst den Verlauf zusammen (Z)", onclick: () => summarize() }, icon("spark"), h("span", { text: "Zusammenfassen" })) : null,
      t?.url ? h("a", { class: "pm-ib", href: t.url, target: "_blank", rel: "noopener noreferrer", title: "In Gmail öffnen", "aria-label": "In Gmail öffnen" }, icon("open")) : null);
    const tri = S.triage.get(S.openId);
    const labels = (t?.labels || []).map((id) => S.labels.find((l) => l.id === id)).filter(Boolean);
    const head = h("div", { class: "pm-rhead" }, back,
      h("div", { class: "pm-rtitle" },
        h("h2", { text: t?.subject ?? "Wird geladen" }),
        (tri || labels.length) ? h("div", { class: "chips" }, tri ? h("span", { class: `chip g-${tri.group}`, title: tri.reason || "", text: `${L.GROUPS[tri.group]}${tri.reason ? ": " + tri.reason : ""}` }) : null, labels.map(labelChip)) : null));
    const parts = [head, tools];
    const sum = S.summary.get(S.openId);
    if (sum) parts.push(h("div", { class: "pm-sum" }, h("div", { class: "pm-sumh" }, icon("spark"), h("b", { text: "Zusammenfassung der KI" }), sum.busy ? h("span", { class: "pm-mute", text: " schreibt …" }) : null, iconBtn("close", "Zusammenfassung schließen", () => { S.summary.delete(S.openId); renderReader(); })), h("p", { class: "pm-pre", text: sum.text || "Denkt nach …" })));
    if (!S.open) parts.push(h("div", { class: "pm-empty" }, h("p", { class: "pm-mute", text: "Mail wird geladen." })));
    else {
      const list = h("div", { class: "pm-msgs" });
      const msgs = S.open.messages;
      msgs.forEach((m, i) => list.append(message(m, i === msgs.length - 1 || m.unread)));
      parts.push(list);
      parts.push(h("div", { class: "pm-row pm-quick" },
        h("button", { type: "button", class: "pm-btn ghost", onclick: () => replyMode("reply") }, icon("reply"), h("span", { text: "Antworten" })),
        h("button", { type: "button", class: "pm-btn ghost", onclick: () => replyMode("replyAll") }, icon("replyAll"), h("span", { text: "Allen antworten" })),
        h("button", { type: "button", class: "pm-btn ghost", onclick: () => replyMode("forward") }, icon("forward"), h("span", { text: "Weiterleiten" }))));
    }
    readEl.replaceChildren(...parts);
    readEl.scrollTop = 0;
  }

  function message(m, expandDefault) {
    const ui = S.msgUi.get(m.id) || { open: expandDefault, quoted: false, html: null, showHtml: false, images: false, loadingHtml: false };
    S.msgUi.set(m.id, ui);
    const who = m.from.name || m.from.email;
    const art = h("article", { class: `pm-msg${ui.open ? " open" : ""}` });
    const head = h("button", { type: "button", class: "pm-mhead", "aria-expanded": String(ui.open), onclick: () => { ui.open = !ui.open; art.replaceWith(message(m)); } },
      h("span", { class: "pm-av", "aria-hidden": "true", text: (who || "?").trim().charAt(0).toUpperCase() }),
      h("span", { class: "pm-mwho" }, h("b", { text: who }), m.from.name ? h("span", { class: "pm-mute", text: ` ${m.from.email}` }) : null),
      h("span", { class: "date", text: L.listDate(m.date) }));
    art.append(head);
    if (!ui.open) { art.append(h("div", { class: "snip", text: m.snippet || "" })); return art; }
    art.append(h("div", { class: "pm-mto pm-mute" },
      h("span", { text: `An: ${m.to.join(", ") || "nicht angegeben"}` }),
      m.cc.length ? h("span", { text: ` · Cc: ${m.cc.join(", ")}` }) : null,
      h("span", { text: ` · ${L.longDate(m.date)}` })));
    if (ui.showHtml) {
      if (ui.loadingHtml) art.append(h("p", { class: "pm-mute", text: "Originalansicht wird geladen." }));
      else if (ui.html) {
        const remote = REMOTE.test(ui.html);
        const frame = h("iframe", { class: "pm-frame", title: `Mail von ${who}`, sandbox: "allow-same-origin allow-popups allow-popups-to-escape-sandbox", referrerpolicy: "no-referrer" });
        frame.srcdoc = safeHtmlDoc(ui.html, ui.images);
        frame.addEventListener("load", () => fitFrame(frame));
        art.append(h("div", { class: "pm-row" },
          h("button", { type: "button", class: "pm-link", text: "Als Text anzeigen", onclick: () => { ui.showHtml = false; art.replaceWith(message(m)); } }),
          remote && !ui.images ? h("button", { type: "button", class: "pm-link", text: "Externe Bilder laden", title: "Der Absender sieht dann, dass du die Mail geöffnet hast.", onclick: () => { ui.images = true; art.replaceWith(message(m)); } }) : null,
          remote && !ui.images ? h("span", { class: "pm-mute", text: "Externe Bilder sind blockiert." }) : null), frame);
      } else art.append(h("div", { class: "pm-row pm-mlinks" }, h("span", { class: "pm-mute", text: "Diese Mail hat keine HTML-Fassung." }), h("button", { type: "button", class: "pm-link", text: "Als Text anzeigen", onclick: () => { ui.showHtml = false; art.replaceWith(message(m)); } })));
    } else {
      const { main, quoted } = L.splitQuoted(m.text ?? m.snippet ?? "");
      art.append(h("div", { class: "pm-text" }, textWithLinks(main || "(kein Text)")));
      if (quoted && ui.quoted) art.append(h("div", { class: "pm-text pm-quote" }, textWithLinks(quoted)));
      art.append(h("div", { class: "pm-row pm-mlinks" },
        quoted ? h("button", { type: "button", class: "pm-link", text: ui.quoted ? "Zitat ausblenden" : "Zitat anzeigen", onclick: () => { ui.quoted = !ui.quoted; art.replaceWith(message(m)); } }) : null,
        h("button", { type: "button", class: "pm-link", text: "Originalansicht (HTML, entschärft)", onclick: () => showHtml(m, art) })));
    }
    if (m.attachments.length) {
      art.append(h("ul", { class: "pm-att", "aria-label": "Anhänge" }, m.attachments.map((a) =>
        h("li", {}, icon("clip"), h("span", { class: "nm", text: a.name }), h("span", { class: "pm-mute", text: a.mime.split("/").pop() || "" }),
          h("button", { type: "button", class: "pm-link", text: "Herunterladen", onclick: (e) => download(m, a, e.currentTarget) })))));
    }
    return art;
  }
  function fitFrame(frame) {
    try {
      const d = frame.contentDocument;
      const fit = () => { frame.style.height = `${Math.min(Math.max(d.documentElement.scrollHeight, 120), 6000)}px`; };
      fit();
      d.querySelectorAll("img").forEach((img) => img.addEventListener("load", fit));
    } catch { frame.style.height = "60vh"; }
  }
  async function showHtml(m, art) {
    const ui = S.msgUi.get(m.id);
    ui.showHtml = true;
    if (ui.html == null) {
      ui.loadingHtml = true;
      art.replaceWith(art = message(m));
      try {
        const r = await gmail.callTool("get_message", { messageId: m.id, messageFormat: "FULL_CONTENT" });
        ui.html = typeof r.payload?.htmlBody === "string" ? r.payload.htmlBody : "";
      } catch (e) { ui.showHtml = false; setNote(L.errorText(e), "bad"); }
      ui.loadingHtml = false;
    }
    if (art.isConnected) art.replaceWith(message(m));
  }
  async function download(m, a, btn) {
    btn.disabled = true;
    btn.textContent = "Lädt …";
    try {
      const r = await gmail.callTool("download_gmail_attachment", { messageId: m.id, attachmentId: a.id, filename: a.name, mimeType: a.mime || undefined });
      const blob = blobFrom(r, a.mime);
      if (!blob) throw { code: "tool_error", message: "Die Verbindung hat keine Datei geliefert." };
      const url = URL.createObjectURL(blob);
      const link = h("a", { href: url, download: a.name });
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      btn.textContent = "Heruntergeladen";
    } catch (e) {
      btn.textContent = "Herunterladen";
      btn.disabled = false;
      setNote(`${L.errorText(e)} Den Anhang findest du auch über „In Gmail öffnen“.`, "bad");
    }
  }
  function blobFrom(r, mime) {
    const b64 = (data, type) => { const bin = atob(data); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: type || mime || "application/octet-stream" }); };
    for (const c of r?.content || []) {
      if (c.type === "image" && c.data) return b64(c.data, c.mimeType);
      if (c.type === "resource" && c.resource?.blob) return b64(c.resource.blob, c.resource.mimeType);
      if (c.type === "resource" && typeof c.resource?.text === "string") return new Blob([c.resource.text], { type: c.resource.mimeType || mime || "text/plain" });
    }
    const p = r?.payload;
    if (p && typeof p === "object" && typeof (p.data || p.content) === "string") return b64(p.data || p.content, p.mimeType);
    return null;
  }

  // ---------- Handeln ----------
  async function archive(id = S.openId) {
    if (!id) return;
    await write("unlabel_thread", { threadId: id, labelIds: ["INBOX"] });
    afterMove(id, "INBOX", false);
    toast("Archiviert.", async () => { await write("label_thread", { threadId: id, labelIds: ["INBOX"] }); dirtyCaches(); refresh(); });
  }
  async function toInbox(id = S.openId) {
    await write("label_thread", { threadId: id, labelIds: ["INBOX"] });
    patch(id, (t) => ({ ...t, labels: [...new Set([...(t.labels || []), "INBOX"])] }));
    dirtyCaches();
    toast("In den Posteingang verschoben.");
    renderReader();
  }
  async function trash(id = S.openId) {
    if (!id) return;
    await write("trash_thread", { threadId: id });
    afterMove(id, "TRASH", true);
    toast("In den Papierkorb gelegt. Gmail leert ihn nach 30 Tagen.", async () => { await write("untrash_thread", { threadId: id }); dirtyCaches(); refresh(); });
  }
  async function untrash(id = S.openId) {
    await write("untrash_thread", { threadId: id });
    dirtyCaches();
    if (S.folder === "trash") dropFromList(id); else refresh();
    toast("Aus dem Papierkorb geholt.");
  }
  function afterMove(id, label, isTrash) {
    dirtyCaches();
    const leaves = isTrash ? S.folder !== "trash" : ["inbox", "unread"].includes(S.folder);
    if (leaves) dropFromList(id);
    else patch(id, (t) => ({ ...t, labels: (t.labels || []).filter((x) => x !== label) }));
    if (!leaves && S.openId === id) renderReader();
  }
  async function markUnread(id = S.openId) {
    if (!id) return;
    await write("label_thread", { threadId: id, labelIds: ["UNREAD"] });
    patch(id, (t) => ({ ...t, unread: true, labels: [...new Set([...(t.labels || []), "UNREAD"])] }));
    dirtyCaches();
    closeReader();
    toast("Als ungelesen markiert.");
  }
  async function toggleStar(id = S.openId) {
    const t = allThreads().find((x) => x.id === id) || S.open;
    if (!t) return;
    const on = t.labels?.includes("STARRED");
    await write(on ? "unlabel_thread" : "label_thread", { threadId: id, labelIds: ["STARRED"] });
    patch(id, (x) => ({ ...x, labels: on ? (x.labels || []).filter((l) => l !== "STARRED") : [...new Set([...(x.labels || []), "STARRED"])] }));
    dirtyCaches();
    renderReader();
  }
  function labelMenu(anchor) {
    const id = S.openId;
    const t = current();
    if (!id || !t) return;
    layer.querySelector(".pm-pop")?.remove();
    const close = () => { pop.remove(); document.removeEventListener("pointerdown", outside, true); };
    const outside = (e) => { if (!pop.contains(e.target) && e.target !== anchor) close(); };
    const pop = h("div", { class: "pm-pop", role: "menu", "aria-label": "Labels", onkeydown: (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); anchor.focus(); } } },
      h("b", { text: "Labels" }),
      S.labels.length ? S.labels.map((l) => {
        const has = (t.labels || []).includes(l.id);
        const cb = h("input", { type: "checkbox", id: `pm-l-${l.id}`, checked: has });
        cb.addEventListener("change", async () => {
          cb.disabled = true;
          try {
            await write(cb.checked ? "label_thread" : "unlabel_thread", { threadId: id, labelIds: [l.id] });
            patch(id, (x) => ({ ...x, labels: cb.checked ? [...new Set([...(x.labels || []), l.id])] : (x.labels || []).filter((y) => y !== l.id) }));
            dirtyCaches();
          } catch { cb.checked = !cb.checked; }
          cb.disabled = false;
        });
        return h("label", { class: "pm-check", for: `pm-l-${l.id}` }, cb, h("span", { text: l.name }));
      }) : h("p", { class: "pm-mute", text: "Keine eigenen Labels. Labels legst du in Gmail an." }),
      h("button", { type: "button", class: "pm-btn ghost sm", text: "Fertig", onclick: () => { close(); renderReader(); } }));
    const r = anchor.getBoundingClientRect(), rr = root.getBoundingClientRect();
    pop.style.top = `${r.bottom - rr.top + 6}px`;
    pop.style.left = `${Math.max(8, Math.min(r.left - rr.left, rr.width - 260))}px`;
    layer.append(pop);
    document.addEventListener("pointerdown", outside, true);
    pop.querySelector("input,button")?.focus();
  }
  async function archiveAds() {
    const ids = allThreads().filter((t) => S.triage.get(t.id)?.group === "werbung" && (t.labels ? t.labels.includes("INBOX") : true)).map((t) => t.id);
    if (!ids.length) return;
    if (!(await confirmBox(`${ids.length} Mails, die die KI als Werbung eingeordnet hat, aus dem Posteingang archivieren? Sie bleiben unter „Alle Mails“.`, "Archivieren"))) return;
    const done = [];
    for (const id of ids) {
      try { await gmail.callTool("unlabel_thread", { threadId: id, labelIds: ["INBOX"] }); done.push(id); }
      catch (e) { setNote(`${done.length} von ${ids.length} archiviert. ${L.errorText(e)}`, "bad"); break; }
    }
    dirtyCaches();
    for (const id of done) dropFromList(id);
    S.triageFilter = "alle";
    toast(`${done.length} Mails archiviert.`, async () => {
      for (const id of done) await write("label_thread", { threadId: id, labelIds: ["INBOX"] });
      dirtyCaches(); refresh();
    });
  }
  async function toTask() {
    const t = current();
    if (!t || !opts.onCreateTask) return;
    try { await opts.onCreateTask(L.makeTask(t, lastMsg(t))); toast("Aufgabe angelegt."); }
    catch (e) { setNote(`Die Aufgabe ließ sich nicht anlegen${e?.message ? ": " + e.message : "."}`, "bad"); }
  }
  async function toEvent() {
    const t = current();
    if (!t || !opts.onCreateEvent) return;
    try { await opts.onCreateEvent(L.makeEvent(t, lastMsg(t), todayKey())); }
    catch (e) { setNote(`Der Termin ließ sich nicht anlegen${e?.message ? ": " + e.message : "."}`, "bad"); }
  }
  function refresh() {
    enriched.clear();
    dirtyCaches();
    startList();
    if (S.openId && !S.compose) openThread(S.openId);
  }

  // ---------- KI ----------
  async function summarize() {
    const t = S.open;
    if (!sample || !t) return;
    const id = t.id;
    const entry = { text: "", busy: true };
    S.summary.set(id, entry);
    renderReader();
    const out = () => { const p = readEl.querySelector(".pm-sum .pm-pre"); if (p && S.openId === id) p.textContent = entry.text || "Denkt nach …"; };
    try {
      const r = await sample(L.summaryPrompt(t.subject, t.messages), { modelTier: "quick", onText: ({ text }) => { entry.text = text; out(); } });
      entry.text = r.text;
    } catch (e) { S.summary.delete(id); aiError(e); }
    entry.busy = false;
    if (S.openId === id && !S.compose) renderReader();
  }
  async function triage() {
    if (!sample || S.triageBusy) return;
    const list = allThreads().filter((t) => t.subject != null || t.snippet != null).slice(0, 40);
    if (!list.length) { setNote("Keine Mails zum Ordnen in der Liste."); return; }
    S.triageBusy = true;
    triageBtn.disabled = true;
    triageBtn.lastChild.textContent = "Ordnet …";
    try {
      const prompt = L.triagePrompt(list);
      const v = typeof sample.json === "function" ? await sample.json(prompt, { modelTier: "quick" }) : (await sample(prompt, { modelTier: "quick" })).text;
      const res = L.parseTriage(v, list.map((t) => t.id));
      for (const [k, x] of res) S.triage.set(k, x);
      saveTriage();
      S.triageFilter = res.size ? "wichtig" : "alle";
      setNote(res.size ? `${res.size} Mails eingeordnet. Das ist nur ein Vorschlag, nichts wurde verschoben.` : "Die KI hat keine brauchbare Einordnung geliefert.");
      renderList();
      if (S.openId) renderReader();
    } catch (e) { aiError(e); }
    S.triageBusy = false;
    triageBtn.disabled = false;
    triageBtn.lastChild.textContent = "Ordnen";
  }

  // ---------- Schreiben ----------
  function replyMode(mode) {
    const t = S.open;
    const m = lastMsg(t);
    if (!t || !m) return;
    if (mode === "forward") {
      openCompose({ mode, threadId: t.id, messageId: m.id, subject: L.forwardSubject(t.subject || ""), to: "", ref: m });
      return;
    }
    const r = L.replyRecipients(m, S.me, mode === "replyAll");
    openCompose({ mode, threadId: t.id, messageId: m.id, subject: L.replySubject(t.subject || ""), to: r.to.join(", "), cc: r.cc.join(", "), ref: m });
  }
  function openCompose(pre) {
    S.compose = { mode: "new", to: "", cc: "", bcc: "", subject: "", body: "", sig: true, draftId: null, threadId: null, messageId: null, dirty: false, busy: false, ai: false, prevBody: null, showCc: false, ...pre };
    S.compose.showCc = S.compose.showCc || !!(S.compose.cc || S.compose.bcc);
    S.reading = true;
    root.classList.add("reading");
    renderCompose();
    readEl.querySelector(S.compose.to ? "textarea" : "#pm-to")?.focus();
  }
  async function closeCompose() {
    const c = S.compose;
    if (!c) return;
    if (c.dirty && !(await confirmBox("Den Text verwerfen? Was nicht als Entwurf gespeichert ist, geht verloren.", "Verwerfen", true))) return;
    aiAbort?.abort();
    S.compose = null;
    if (c.threadId && S.openId === c.threadId) renderReader();
    else if (S.openId) openThread(S.openId);
    else closeReader();
  }
  function recipients(c) {
    const to = L.parseAddrList(c.to), cc = L.parseAddrList(c.cc), bcc = L.parseAddrList(c.bcc);
    return { to: to.ok, cc: cc.ok, bcc: bcc.ok, bad: [...to.bad, ...cc.bad, ...bcc.bad] };
  }
  function renderCompose() {
    const c = S.compose;
    const titles = { new: "Neue Mail", reply: "Antworten", replyAll: "Allen antworten", forward: "Weiterleiten", draft: "Entwurf" };
    const field = (id, label, key, mode = "text") => {
      const inp = h("input", { id, type: "text", inputmode: mode, value: c[key], autocomplete: "off", spellcheck: key === "subject" ? "true" : "false", oninput: () => { c[key] = inp.value; c.dirty = true; updateSend(); } });
      return h("label", { class: "pm-field", for: id }, h("span", { text: label }), inp);
    };
    const ta = h("textarea", { id: "pm-body", rows: "12", "aria-label": "Text der Mail", oninput: () => { c.body = ta.value; c.dirty = true; } });
    ta.value = c.body;
    const sendBtn = h("button", { type: "button", class: "pm-btn", onclick: () => send() });
    const lineEl = h("p", { class: "pm-recips" });
    const sig = h("input", { type: "checkbox", id: "pm-sig", checked: c.sig, onchange: () => { c.sig = sig.checked; } });
    const parts = [
      h("div", { class: "pm-rhead" }, iconBtn("back", "Schließen", () => closeCompose(), { class: "pm-ib" }), h("div", { class: "pm-rtitle" }, h("h2", { text: titles[c.mode] || "Mail" }))),
      field("pm-to", "An", "to", "email"),
      c.showCc ? [field("pm-cc", "Cc", "cc", "email"), field("pm-bcc", "Bcc", "bcc", "email")] : h("button", { type: "button", class: "pm-link", text: "Cc und Bcc hinzufügen", onclick: () => { c.showCc = true; renderCompose(); } }),
      ["reply", "replyAll"].includes(c.mode) ? h("p", { class: "pm-mute pm-subjline", text: `Betreff: ${c.subject}` }) : field("pm-subject", "Betreff", "subject"),
    ];
    if (sample) {
      const hint = h("input", { id: "pm-ai-hint", type: "text", placeholder: c.mode === "new" ? "Worum soll es gehen?" : "Worauf soll die Antwort hinaus? (frei lassen geht auch)", value: c.aiHint || "", oninput: () => { c.aiHint = hint.value; } });
      parts.push(h("div", { class: "pm-ai" },
        h("span", { class: "pm-ai-l" }, icon("spark"), h("span", { text: "KI-Entwurf" })),
        hint,
        h("div", { class: "pm-seg sm", role: "group", "aria-label": "Ton" }, Object.entries(L.TONES).map(([k, n]) => h("button", { type: "button", text: n, disabled: c.ai, onclick: () => aiDraft(k) }))),
        c.ai ? h("button", { type: "button", class: "pm-link", text: "Stopp", onclick: () => aiAbort?.abort() }) : null,
        c.prevBody != null && !c.ai ? h("button", { type: "button", class: "pm-link", text: "Vorherigen Text zurückholen", onclick: () => { c.body = c.prevBody; c.prevBody = null; renderCompose(); } }) : null));
    }
    parts.push(ta);
    if (c.ref) {
      const q = L.splitQuoted(c.ref.text ?? c.ref.snippet ?? "").main;
      parts.push(h("details", { class: "pm-refq" }, h("summary", { text: c.mode === "forward" ? "Weitergeleitete Mail (wird mit Anhängen angefügt)" : "Ursprüngliche Nachricht" }), h("div", { class: "pm-text pm-quote" }, `${c.ref.from.name || c.ref.from.email}, ${L.longDate(c.ref.date)}\n\n`, textWithLinks(q))));
    }
    parts.push(h("div", { class: "pm-send" },
      lineEl,
      h("div", { class: "pm-row" },
        sendBtn,
        c.mode !== "forward" ? h("button", { type: "button", class: "pm-btn ghost", text: c.draftId ? "Entwurf aktualisieren" : "Als Entwurf speichern", disabled: c.busy, onclick: () => saveDraft() }) : null,
        h("label", { class: "pm-check", for: "pm-sig" }, sig, h("span", { text: "Gmail-Signatur anhängen" })),
        h("button", { type: "button", class: "pm-btn ghost", text: "Verwerfen", onclick: () => closeCompose() }))));
    readEl.replaceChildren(h("div", { class: "pm-compose" }, parts));
    function updateSend() {
      const r = recipients(c);
      lineEl.textContent = "";
      if (r.bad.length) lineEl.append(h("span", { class: "bad", text: `Ungültige Adresse: ${r.bad.join(", ")}` }));
      else if (!r.to.length && !r.cc.length && !r.bcc.length) lineEl.append(h("span", { class: "pm-mute", text: "Noch kein Empfänger." }));
      else lineEl.append(h("span", {}, h("span", { text: "Geht an: " }), h("b", { text: r.to.join(", ") || "niemand im An-Feld" }), r.cc.length ? h("span", { text: `  ·  Cc: ${r.cc.join(", ")}` }) : null, r.bcc.length ? h("span", { text: `  ·  Bcc: ${r.bcc.join(", ")}` }) : null));
      const ok = !r.bad.length && (r.to.length + r.cc.length + r.bcc.length) > 0 && !c.busy && !c.ai;
      sendBtn.disabled = !ok;
      sendBtn.textContent = c.busy === "send" ? "Wird gesendet …" : "Senden";
    }
    updateSend();
  }
  async function aiDraft(tone) {
    const c = S.compose;
    if (!sample || !c || c.ai) return;
    const t = c.threadId && S.open?.id === c.threadId ? S.open : null;
    if (c.body.trim()) c.prevBody = c.body;
    c.ai = true;
    aiAbort = new AbortController();
    renderCompose();
    const ta = () => readEl.querySelector("#pm-body");
    try {
      const prompt = L.replyPrompt({ tone, hint: c.aiHint, subject: t?.subject || c.subject, messages: c.mode === "new" || c.mode === "draft" ? [] : t?.messages || [], myName: S.myName, mode: c.mode === "draft" ? "new" : c.mode });
      const r = await sample(prompt, { modelTier: "default", signal: aiAbort.signal, onText: ({ text }) => { c.body = text; const el = ta(); if (el) el.value = text; } });
      c.body = r.text;
      c.dirty = true;
    } catch (e) { aiError(e); }
    c.ai = false;
    if (S.compose === c) renderCompose();
  }
  async function saveDraft() {
    const c = S.compose;
    if (!c || c.busy) return;
    const r = recipients(c);
    if (r.bad.length) { setNote(`Ungültige Adresse: ${r.bad.join(", ")}`, "bad"); return; }
    c.busy = "draft";
    renderCompose();
    try {
      const base = { to: r.to, cc: r.cc, bcc: r.bcc, subject: c.subject, body: c.body };
      if (c.draftId) await write("update_draft", { draftId: c.draftId, ...base });
      else {
        const input = { ...base, includeSignature: c.sig };
        if (c.messageId && ["reply", "replyAll"].includes(c.mode)) input.replyToMessageId = c.messageId;
        const res = await write("create_draft", input);
        c.draftId = res.payload?.id ? String(res.payload.id) : null;
      }
      c.dirty = false;
      toast("Als Entwurf in Gmail gespeichert.");
    } catch { /* Hinweis zeigt write() */ }
    c.busy = false;
    if (S.compose === c) renderCompose();
  }
  async function send() {
    const c = S.compose;
    if (!c || c.busy || c.ai) return;
    const r = recipients(c);
    if (r.bad.length || !(r.to.length + r.cc.length + r.bcc.length)) return;
    if (!c.body.trim() && c.mode !== "forward" && !(await confirmBox("Die Mail hat keinen Text. Trotzdem senden?", "Senden"))) return;
    c.busy = "send";
    renderCompose();
    const sig = { includeSignature: c.sig };
    try {
      if (c.draftId) {
        await write("update_draft", { draftId: c.draftId, to: r.to, cc: r.cc, bcc: r.bcc, subject: c.subject, body: c.body });
        await write("send_message", { draftId: c.draftId });
      } else if (c.mode === "forward") {
        await write("forward", { messageId: c.messageId, to: r.to, cc: r.cc, bcc: r.bcc, forwardText: c.body, ...sig });
      } else if (c.mode === "reply" || c.mode === "replyAll") {
        // Empfänger immer ausdrücklich mitgeben: gesendet wird genau an die sichtbare Zeile.
        await write("reply", { messageId: c.messageId, body: c.body, to: r.to, cc: r.cc, bcc: r.bcc, replyAll: false, ...sig });
      } else {
        await write("send_message", { to: r.to, cc: r.cc, bcc: r.bcc, subject: c.subject, body: c.body, ...sig });
      }
      S.compose = null;
      dirtyCaches();
      toast("Gesendet.");
      if (c.threadId) { S.msgUi.clear(); openThread(c.threadId); } else if (S.openId) openThread(S.openId); else closeReader();
      if (S.folder === "drafts") loadDrafts();
    } catch {
      // Ergebnis unklar (zum Beispiel Zeitüberschreitung): nicht selbst wiederholen.
      c.busy = false;
      if (S.compose === c) renderCompose();
      setNote("Senden hat nicht geklappt oder die Antwort blieb aus. Prüfe unter „Gesendet“, bevor du es noch einmal versuchst.", "bad");
    }
  }

  // ---------- Tastenkürzel ----------
  function help() {
    if (layer.querySelector(".pm-help")) { layer.querySelector(".pm-help").remove(); return; }
    const keys = [["J / K", "nächste, vorige Mail"], ["Enter oder O", "Mail öffnen"], ["U oder Esc", "zurück zur Liste"], ["E", "archivieren"], ["# oder Entf", "in den Papierkorb"], ["S", "markieren"], ["Umschalt+U", "als ungelesen"], ["L", "Labels"], ["R", "antworten"], ["A", "allen antworten"], ["F", "weiterleiten"], ["C", "neue Mail"], ["/", "suchen"], ["T", "Aufgabe aus Mail"], ["M", "Termin aus Mail"], ["Z", "KI-Zusammenfassung"], ["Umschalt+O", "KI ordnet die Liste"], ["?", "diese Hilfe"]];
    const box = h("div", { class: "pm-modal", role: "dialog", "aria-label": "Tastenkürzel", onclick: (e) => { if (e.target === box) box.remove(); } },
      h("div", { class: "pm-dialog pm-help" }, h("b", { text: "Tastenkürzel im Mail-Bereich" }), h("dl", {}, keys.map(([k, v]) => [h("dt", { text: k }), h("dd", { text: v })])), h("div", { class: "pm-row end" }, h("button", { type: "button", class: "pm-btn ghost", text: "Schließen", onclick: () => box.remove() }))));
    layer.append(box);
    box.querySelector("button").focus();
  }
  function move(d) {
    const list = S.folder === "drafts" ? [] : shown();
    if (!list.length) return;
    let i = list.findIndex((t) => t.id === S.sel);
    i = i < 0 ? 0 : Math.min(list.length - 1, Math.max(0, i + d));
    S.sel = list[i].id;
    if (wide() || S.reading) openThread(S.sel); else renderList();
  }
  function onKey(e) {
    if (!visible() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const tg = e.target;
    if (tg && (e.key === "Enter" || e.key === " ") && /^(BUTTON|A|SUMMARY)$/.test(tg.tagName)) return;
    if (tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName))) {
      if (e.key === "Escape" && tg === searchIn) { searchIn.blur(); }
      return;
    }
    if (layer.querySelector(".pm-modal,.pm-pop")) {
      if (e.key === "Escape") { layer.querySelector(".pm-modal,.pm-pop").remove(); e.preventDefault(); }
      return;
    }
    if (S.compose) { if (e.key === "Escape") { e.preventDefault(); closeCompose(); } return; }
    const k = e.key;
    const run = (fn) => { e.preventDefault(); Promise.resolve().then(fn).catch(() => {}); };
    const has = !!S.openId;
    switch (k) {
      case "j": case "ArrowDown": return run(() => move(1));
      case "k": case "ArrowUp": return run(() => move(-1));
      case "Enter": case "o": if (S.sel && !has) return run(() => openThread(S.sel)); return;
      case "u": case "Escape": if (has) return run(() => closeReader()); return;
      case "U": if (has) return run(() => markUnread()); return;
      case "e": if (has && S.folder !== "trash") return run(() => archive()); return;
      case "#": case "Delete": if (has && S.folder !== "trash") return run(() => trash()); return;
      case "s": if (has) return run(() => toggleStar()); return;
      case "l": if (has) return run(() => labelMenu(readEl.querySelector('[aria-label="Labels (L)"]') || readEl)); return;
      case "r": if (S.open) return run(() => replyMode("reply")); return;
      case "a": if (S.open) return run(() => replyMode("replyAll")); return;
      case "f": if (S.open) return run(() => replyMode("forward")); return;
      case "c": return run(() => openCompose({ mode: "new" }));
      case "/": return run(() => searchIn.focus());
      case "t": if (has && opts.onCreateTask) return run(() => toTask()); return;
      case "m": if (has && opts.onCreateEvent) return run(() => toEvent()); return;
      case "z": if (S.open && sample) return run(() => summarize()); return;
      case "O": if (sample) return run(() => triage()); return;
      case "?": return run(() => help());
    }
  }

  return api();
}
