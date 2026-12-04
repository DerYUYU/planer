// Mail-Modul des Planers: Bausteine der Oberfläche ohne Zustand (Elemente, Symbole, Menüs,
// entschärfte HTML-Mails). Alle Symbole sind eigene Strichzeichnungen im Raster 24.
import * as L from "./logik.js";

export const ICONS = {
  menu: "M4 7h16M4 12h16M4 17h16",
  back: "M19 12H5M11 6l-6 6 6 6",
  prev: "M15 18l-6-6 6-6",
  next: "M9 6l6 6-6 6",
  down: "M6 9l6 6 6-6",
  caret: "M8 10l4 4 4-4",
  reply: "M9 14L4 9l5-5M4 9h10a6 6 0 016 6v3",
  replyAll: "M7 14L2 9l5-5M12 14L7 9l5-5M7 9h7a6 6 0 016 6v3",
  forward: "M15 14l5-5-5-5M20 9H10a6 6 0 00-6 6v3",
  archive: "M3 4h18v4H3zM5 8v12h14V8M12 11v6M9 14l3 3 3-3",
  unarchive: "M3 4h18v4H3zM5 8v12h14V8M12 17v-6M9 14l3-3 3 3",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  restore: "M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5",
  spam: "M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3zM12 7.5v5.5M12 16.4v.1",
  label: "M3 12V4h8l10 10-8 8L3 12zM7.5 7.5h.01",
  tag: "M3 12V4h8l10 10-8 8L3 12zM7.5 7.5h.01",
  labelFill: "M4 5h11.5l4.5 7-4.5 7H4z",
  move: "M3 6h6l2 2h10v11H3zM10 13.5h6M13.5 11l2.5 2.5-2.5 2.5",
  unread: "M4 6h16v12H4zM4 7l8 6 8-6",
  read: "M4 10l8-6 8 6v10H4zM4 10l8 6 8-6",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z",
  important: "M4 5h11.5l4.5 7-4.5 7H4l4.5-7z",
  inbox: "M4 5h16v14H4zM4 13h4.5l1.2 2.5h4.6l1.2-2.5H20",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3.5 2",
  send: "M4 4l17 8-17 8 3-8zM7 12h8",
  draft: "M6 3h8l4 4v14H6zM14 3v4h4",
  allmail: "M3 9h18v11H3zM3 10l9 6 9-6M6 6h12M8 3h8",
  people: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 11a3 3 0 100-6M17.5 14.2a5.5 5.5 0 014 5.8",
  info: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v6M12 7.5v.1",
  forum: "M4 4h12v9H9l-5 4zM8 16v1h7l5 4V8h-2",
  more: "M12 5.5v.1M12 12v.1M12 18.5v.1",
  check: "M5 12.5l4.5 4.5L19 7.5",
  tune: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5",
  task: "M9 11l3 3 8-8M20 12v7a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1h11",
  event: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  open: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5",
  refresh: "M20 11a8 8 0 10-2.3 5.7M20 4v7h-7",
  pen: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
  clip: "M21 11l-8.5 8.5a5 5 0 01-7-7L14 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L15 7",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4",
  close: "M6 6l12 12M18 6L6 18",
  min: "M6 18h12",
  max: "M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5",
  shrink: "M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5",
  popout: "M14 4h6v6M20 4l-8 8M11 6H5v13h13v-6",
  help: "M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.3M12 17v.1",
  keys: "M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M8 14h8",
};

/** Element bauen. Text kommt nur über text oder als Kind-Zeichenkette hinein, nie als HTML. */
export function h(tag, props, ...kids) {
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

export function icon(name, cls = "") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("class", `pm-i${cls ? " " + cls : ""}`);
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", ICONS[name] || "");
  s.append(p);
  return s;
}

const quiet = (fn) => (e) => { try { Promise.resolve(fn(e)).catch(() => { /* Hinweis zeigt die Aktion selbst */ }); } catch { /* ebenso */ } };

/** Runder Symbolknopf mit Namen für Tooltip und Vorleser. */
export const iconBtn = (name, label, onclick, extra = {}) => h("button", { type: "button", class: "pm-ib", title: label, "aria-label": label, onclick: quiet(onclick), ...extra }, icon(name));

/** Textknopf mit Symbol davor. */
export const textBtn = (name, label, onclick, extra = {}) => h("button", { type: "button", class: "pm-btn ghost", onclick: quiet(onclick), ...extra }, name ? icon(name) : null, h("span", { text: label }));

export const textWithLinks = (text) => L.linkify(text).map((p) => (p.t === "link" ? h("a", { href: p.v, target: "_blank", rel: "noopener noreferrer" }, p.v) : p.v));

/** Label-Chip in der Farbe aus Gmail; ohne Farbe ruhig grau. */
export function labelChip(l, onRemove) {
  const c = h("span", { class: "chip lbl", title: l.name, text: l.name });
  if (l.bg) { c.style.setProperty("--lc", l.bg); c.style.setProperty("--lf", l.fg || "#ffffff"); c.classList.add("has-c"); }
  if (onRemove) c.append(h("button", { type: "button", class: "chip-x", title: `Label ${l.name} entfernen`, "aria-label": `Label ${l.name} entfernen`, onclick: quiet((e) => { e.stopPropagation(); return onRemove(l); }) }, icon("close")));
  return c;
}

/** Avatar-Kreis mit Anfangsbuchstabe, Farbton fest je Absender. */
export function avatar(name, key) {
  const a = h("span", { class: "pm-av", "aria-hidden": "true", text: (String(name || "?").trim().charAt(0) || "?").toUpperCase() });
  a.style.setProperty("--av", L.avatarTone(key || name));
  return a;
}

/** Chip für einen Anhang (Liste und Schreiben). */
export function attChip(name, mime, extra) {
  const kind = L.attKind(name, mime);
  return h("span", { class: `pm-attc k-${kind}`, title: name }, icon("file"), h("span", { class: "nm", text: name }), extra || null);
}

/** Link nach draußen (Gmail, Webseiten): echtes <a>, das die Ansicht außerhalb der Seite öffnet. Nur https. */
export function extLink(url, label, cls = "pm-link", iconName) {
  const u = L.safeUrl(url);
  if (!u) return null;
  return h("a", { class: cls, href: u, target: "_blank", rel: "noopener noreferrer" }, iconName ? icon(iconName) : null, h("span", { text: label }));
}

/**
 * Aufklappmenü an einem Knopf. items: [{label, icon?, run, checked?, disabled?, hint?} | "sep" | Node].
 * Schließt bei Klick daneben, Esc oder nach der Wahl. Pfeiltasten wandern durch die Einträge.
 */
export function popMenu(layer, anchor, items, opts = {}) {
  layer.querySelector(".pm-pop")?.remove();
  const close = () => { pop.remove(); document.removeEventListener("pointerdown", outside, true); anchor?.setAttribute?.("aria-expanded", "false"); };
  const outside = (e) => { if (!pop.contains(e.target) && !anchor?.contains?.(e.target)) close(); };
  const pop = h("div", { class: `pm-pop${opts.wide ? " wide" : ""}`, role: opts.role || "menu", "aria-label": opts.label || "Menü", onkeydown: (e) => {
    if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); anchor?.focus?.(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const list = [...pop.querySelectorAll("button:not(:disabled),a[href],input,select")];
    const i = list.indexOf(document.activeElement);
    list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
    e.preventDefault();
  } });
  if (opts.title) pop.append(h("b", { class: "pm-pop-t", text: opts.title }));
  for (const it of items) {
    if (!it) continue;
    if (it === "sep") { pop.append(h("hr", {})); continue; }
    if (it instanceof Node) { pop.append(it); continue; }
    const dot = it.dot ? h("span", { class: "pm-dot" }) : null;
    dot?.style.setProperty("--lc", it.dot);
    const inner = [
      it.checked != null ? h("span", { class: `pm-tick${it.checked ? " on" : ""}` }, it.checked ? icon("check") : null) : it.icon ? icon(it.icon) : null,
      dot, h("span", { class: "pm-mi-l", text: it.label }), it.hint ? h("kbd", { text: it.hint }) : null];
    // Ziele außerhalb der Seite als echter Link: window.open geht in den meisten Ansichten des Artefakts nicht.
    pop.append(it.href
      ? h("a", { role: "menuitem", class: "pm-mi", href: it.href, target: "_blank", rel: "noopener noreferrer", onclick: () => close() }, inner)
      : h("button", { type: "button", role: "menuitem", class: "pm-mi", disabled: it.disabled, onclick: quiet(() => { if (!it.keep) close(); return it.run(); }) }, inner));
  }
  layer.append(pop);
  const host = layer.getBoundingClientRect();
  const r = anchor?.getBoundingClientRect?.() || { left: host.left + 40, right: host.left + 40, bottom: host.top + 40, top: host.top + 40 };
  const w = pop.offsetWidth, ht = pop.offsetHeight;
  let left = opts.alignRight ? r.right - host.left - w : r.left - host.left;
  left = Math.max(8, Math.min(left, host.width - w - 8));
  let top = r.bottom - host.top + 4;
  if (top + ht > host.height - 8) top = Math.max(8, r.top - host.top - ht - 4);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  anchor?.setAttribute?.("aria-expanded", "true");
  document.addEventListener("pointerdown", outside, true);
  if (opts.focus !== false) pop.querySelector(opts.focusSel || "button:not(:disabled),a[href],input")?.focus();
  return { el: pop, close };
}

// ---------- HTML-Mails entschärfen ----------
export const REMOTE = /<img[^>]+src\s*=\s*["']?\s*https?:|url\(\s*["']?\s*https?:|background\s*=\s*["']?\s*https?:/i;

/**
 * HTML einer Mail für ein iframe ohne Skripte: gefährliche Elemente und Attribute weg, eigene CSP.
 * Externe Bilder lädt das Artefakt ohnehin nicht (nur data: und blob:), das ist hier fest so: Zählpixel laden nie.
 */
export function safeHtmlDoc(html) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  doc.querySelectorAll("script,iframe,frame,frameset,object,embed,applet,form,input,button,textarea,select,option,base,meta,link,noscript,template,audio,video,source,track,portal,svg,math,map,area").forEach((n) => n.remove());
  for (const el of doc.querySelectorAll("*")) {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith("on") || ["srcdoc", "formaction", "ping", "http-equiv", "srcset", "data"].includes(n)) el.removeAttribute(a.name);
      else if (["action", "src", "background", "poster", "lowsrc", "dynsrc"].includes(n) && /^\s*(javascript|vbscript|data:text)/i.test(a.value)) el.removeAttribute(a.name);
      // Jeder Link, gleich an welchem Element: nur https und mailto bleiben.
      else if ((n === "href" || n.endsWith(":href")) && !/^\s*(https:|mailto:)/i.test(a.value)) el.removeAttribute(a.name);
    }
    if (el.hasAttribute("href")) { el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener noreferrer"); }
  }
  const csp = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>html{color-scheme:light}body{margin:0;padding:14px;font:15px/1.5 system-ui,"Segoe UI",sans-serif;color:#1f1f1f;background:#fff;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%!important}</style></head><body>${doc.body ? doc.body.innerHTML : ""}</body></html>`;
}
