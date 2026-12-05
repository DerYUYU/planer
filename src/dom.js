// Kleine Helfer für die Oberfläche des Planers: Elemente bauen, Symbole,
// Aufklappmenüs und Rückfragen. Texte aus Speicher und Verbindungen kommen
// hier nur als Textknoten in die Seite, nie als HTML.

const SVGNS = "http://www.w3.org/2000/svg";
const ICONS = {
  plus: "M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z",
  close: "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
  more: "M6 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm12 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  play: "M8 5v14l11-7z",
  stop: "M6 6h12v12H6z",
  pause: "M6 5h4v14H6zm8 0h4v14h-4z",
  check: "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z",
  left: "M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z",
  right: "M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z",
  down: "M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z",
  up: "M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z",
  search: "M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z",
  filter: "M10 18h4v-2h-4zM3 6v2h18V6zm3 7h12v-2H6z",
  cal: "M7 2h2v2h6V2h2v2h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2zm-2 7v10h14V9zm2 2h4v4H7z",
  note: "M4 5h16v2H4zm0 4h16v2H4zm0 4h16v2H4zm0 4h10v2H4z",
  clip: "M16.5 6v11.5a4 4 0 0 1-8 0V5a2.5 2.5 0 0 1 5 0v10.5a1 1 0 0 1-2 0V6H10v9.5a2.5 2.5 0 0 0 5 0V5a4 4 0 0 0-8 0v12.5a5.5 5.5 0 0 0 11 0V6z",
  talk: "M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm0 14H6l-2 2V4h16z",
  list: "M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 16H5V5h14zM17.99 9l-1.41-1.42-6.59 6.59-2.58-2.57-1.42 1.41 4 3.99z",
  trash: "M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z",
  edit: "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z",
  arrowUp: "m4 12 1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8z",
  arrowDown: "m20 12-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8z",
  bang: "M10 3h4v12h-4zm2 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  bell: "M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1z",
  sun: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11 1h2v3h-2zm0 19h2v3h-2zM1 11h3v2H1zm19 0h3v2h-3zM4.2 5.6l1.4-1.4 2.1 2.1-1.4 1.4zm12.1 12.1 1.4-1.4 2.1 2.1-1.4 1.4zM4.2 18.4l2.1-2.1 1.4 1.4-2.1 2.1zM16.3 6.3l2.1-2.1 1.4 1.4-2.1 2.1z",
  tasks: "M22 5.18 10.59 16.6l-4.24-4.24 1.41-1.41 2.83 2.83 10-10zM19.79 10.22A8 8 0 1 1 16.28 5.25l1.44-1.44A10 10 0 1 0 21.4 8.61z",
  board: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm2 4v10h2V7zm4 0v5h2V7zm4 0v8h2V7z",
  table: "M3 5h18v14H3zm2 2v3h14V7zm0 5v2h5v-2zm7 0v2h7v-2zm-7 4v1h5v-1zm7 0v1h7v-1z",
  chart: "M5 9.2h3V19H5zM10.6 5h2.8v14h-2.8zm5.6 8H19v6h-2.8z",
  grip: "M9 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6-12a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  link: "M3.9 12A3.1 3.1 0 0 1 7 8.9h4V7H7a5 5 0 0 0 0 10h4v-1.9H7A3.1 3.1 0 0 1 3.9 12zM8 13h8v-2H8zm9-6h-4v1.9h4a3.1 3.1 0 0 1 0 6.2h-4V17h4a5 5 0 0 0 0-10z",
  menu: "M3 18h18v-2H3zm0-5h18v-2H3zm0-7v2h18V6z",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z",
  half: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2v16a8 8 0 0 1 0-16z",
  home: "M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z",
  flag: "M14.4 6 14 4H5v17h2v-7h5.6l.4 2h7V6z",
  open: "M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3z",
  mail: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 3.2V17h14V8.2l-7 4.7zM6.4 7l5.6 3.7L17.6 7z",
};

/** Symbol als SVG (24er Raster, Farbe vom Text). */
export function ico(name, size = 18) {
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("width", size); s.setAttribute("height", size);
  s.setAttribute("fill", "currentColor"); s.setAttribute("fill-rule", "evenodd"); s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(SVGNS, "path");
  p.setAttribute("d", ICONS[name] || ICONS.more);
  s.append(p);
  return s;
}

/**
 * Element bauen: h("button", {class: "btn", onclick: f, data: {id}}, "Text", kind).
 * Zeichenketten unter den Kindern werden Textknoten.
 */
export function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  let late = null;
  for (const [key, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (key === "class") n.className = v;
    else if (key === "text") n.textContent = v;
    else if (key === "style") for (const [p, x] of Object.entries(v)) n.style.setProperty(p, x);
    else if (key === "data") for (const [p, x] of Object.entries(v)) n.dataset[p] = x;
    else if (key.startsWith("on")) n.addEventListener(key.slice(2), v);
    else if (key === "value" || key === "checked") (late ||= {})[key] = v;
    else if (v === true) n.setAttribute(key, "");
    else n.setAttribute(key, String(v));
  }
  for (const c of kids.flat(3)) if (c != null && c !== false) n.append(c);
  if (late) for (const [key, v] of Object.entries(late)) n[key] = v;
  return n;
}

/** Auswahlfeld aus [wert, text]-Paaren. */
export function select(attrs, options, value) {
  return h("select", { ...attrs, value: String(value ?? "") }, options.map(([v, t]) => h("option", { value: String(v) }, t)));
}

let openPop = null;
export function closePopover() { openPop?.close(); }
/**
 * Aufklappfeld an einem Knopf. build(box, close) füllt es. Liegt im offenen
 * Dialog, falls der Knopf dort sitzt, sonst im Dokument.
 */
export function popover(anchor, build, { cls = "", align = "left", onClose = null } = {}) {
  if (openPop?.anchor === anchor) { openPop.close(); return null; }
  openPop?.close();
  const box = h("div", { class: "pop " + cls, role: "dialog" });
  const host = anchor.closest("dialog") || document.body;
  const away = (ev) => { if (!box.contains(ev.target) && !anchor.contains(ev.target)) close(); };
  const key = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); ev.preventDefault(); close(); anchor.focus?.(); } };
  function close() {
    if (openPop?.box !== box) return;
    openPop = null;
    box.remove();
    document.removeEventListener("pointerdown", away, true);
    document.removeEventListener("keydown", key, true);
    anchor.setAttribute?.("aria-expanded", "false");
    onClose?.();
  }
  openPop = { anchor, box, close };
  build(box, close);
  host.append(box);
  const r = anchor.getBoundingClientRect(), w = box.offsetWidth, hgt = box.offsetHeight;
  let left = align === "right" ? r.right - w : r.left;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  let top = r.bottom + 6;
  if (top + hgt > innerHeight - 8) top = Math.max(8, r.top - hgt - 6);
  box.style.left = `${Math.round(left)}px`;
  box.style.top = `${Math.round(top)}px`;
  anchor.setAttribute?.("aria-expanded", "true");
  setTimeout(() => { document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", key, true); }, 0);
  (box.querySelector("[autofocus]") || box.querySelector("button, input, select"))?.focus();
  return { box, close };
}

/** Menü aus Einträgen [{label, icon, run, kind}] oder "sep". */
export function menu(anchor, items, opts) {
  return popover(anchor, (box, close) => {
    box.setAttribute("role", "menu");
    for (const it of items) {
      if (!it) continue;
      if (it === "sep") { box.append(h("hr", {})); continue; }
      box.append(h("button", { type: "button", class: "pop-item" + (it.kind ? " " + it.kind : ""), role: "menuitem", id: it.id, onclick: () => { close(); it.run(); } },
        it.icon ? ico(it.icon, 16) : null, h("span", { text: it.label })));
    }
  }, { cls: "pop-menu", ...opts });
}

/**
 * Rückfrage oder kleines Formular in einem Fenster der Seite (nie confirm oder prompt).
 * build(body) darf Felder einsetzen und eine Funktion zurückgeben, die beim
 * Bestätigen den Wert liefert (oder null, wenn die Eingabe noch nicht reicht).
 * Ergebnis: der Wert, true ohne Felder, null bei Abbruch.
 */
export function ask({ title, text, ok = "OK", kind = "pri", build }) {
  return new Promise((resolve) => {
    const body = h("div", { class: "ask-body" });
    if (text) body.append(h("p", { text }));
    const read = build ? build(body) : null;
    const err = h("p", { class: "err", role: "alert" });
    let done = false;
    const finish = (v) => { if (done) return; done = true; d.close(); d.remove(); resolve(v); };
    const okBtn = h("button", { type: "submit", class: "btn " + kind, id: "ask-ok" }, ok);
    const d = h("dialog", { class: "ask", "aria-labelledby": "ask-h" },
      h("form", { method: "dialog", novalidate: true, onsubmit: (ev) => {
        ev.preventDefault();
        const v = read ? read() : true;
        if (v == null) { err.textContent = "Bitte die Angaben ergänzen."; return; }
        finish(v);
      } },
      h("h2", { id: "ask-h", text: title }), body, err,
      h("div", { class: "acts" }, h("span", { class: "sp" }), h("button", { type: "button", class: "btn", id: "ask-no", onclick: () => finish(null) }, "Abbrechen"), okBtn)));
    d.addEventListener("cancel", (ev) => { ev.preventDefault(); finish(null); });
    d.addEventListener("click", (ev) => { if (ev.target === d && !build) finish(null); });
    document.body.append(d);
    d.showModal();
    (body.querySelector("input, select, textarea") || (kind === "warn" ? d.querySelector("#ask-no") : okBtn)).focus();
  });
}

/** Farbfelder als Auswahl. colors: [hex] oder [[hex, name]]. Ergebnis: {el, get}. */
export function swatches(colors, value, { none = false, name = "sw" } = {}) {
  let cur = value || (none ? "" : (colors[0]?.[0]?.length > 1 ? colors[0][0] : colors[0]));
  const box = h("div", { class: "swl", role: "radiogroup" });
  const list = colors.map((c) => (Array.isArray(c) ? c : [c, c]));
  if (none) list.unshift(["", "Ohne Farbe"]);
  for (const [hex, label] of list) {
    const b = h("button", { type: "button", class: "swb" + (hex ? "" : " none"), role: "radio", "aria-checked": String(hex === cur), "aria-label": label, title: label, style: hex ? { "--c": hex } : null, data: { v: hex },
      onclick: () => { cur = hex; for (const x of box.children) x.setAttribute("aria-checked", String(x.dataset.v === cur)); box.dispatchEvent(new Event("change", { bubbles: true })); } });
    b.dataset.name = name;
    box.append(b);
  }
  return { el: box, get: () => cur };
}
