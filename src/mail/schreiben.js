// Mail-Modul des Planers: Schreiben wie in Gmail. Neue Mails und Entwürfe als schwebendes
// Fenster unten rechts (minimieren, maximieren, schließen), Antworten und Weiterleiten als
// Schreibfeld im Verlauf, das sich in ein eigenes Fenster lösen lässt.
// Gesendet wird nur auf Klick oder Strg+Enter im Fenster, immer mit sichtbarer Empfängerzeile.
import * as L from "./logik.js";
import { h, icon, iconBtn, textWithLinks, avatar, attChip, popMenu } from "./teile.js";

const TITLES = { new: "Neue Nachricht", reply: "Antworten", replyAll: "Allen antworten", forward: "Weiterleiten", draft: "Entwurf" };
const MODE_ICON = { reply: "reply", replyAll: "replyAll", forward: "forward" };
const MAX_WINDOWS = 3;
const OFFEN_KEY = "planer.mail.offen.v1"; // ungesendete Texte, nur in diesem Browser, bis sie gesendet, gespeichert oder verworfen sind

export function createComposer(ctx) {
  const { S, gmail, dock, layer } = ctx;
  const wins = [];
  let inline = null, seq = 0;

  // ---------- Ungesendetes merken: übersteht Neuladen und Schließen ----------
  const lauf = Math.random().toString(36).slice(2, 10); // dieses Fenster; Einträge anderer Läufe bleiben unberührt
  let timer = 0, vorbei = false;
  const lies = () => { try { const v = JSON.parse(localStorage.getItem(OFFEN_KEY)); return Array.isArray(v) ? v.filter((x) => x && typeof x.key === "string" && typeof x.body === "string") : []; } catch { return []; } };
  const schreib = (v) => { try { if (v.length) localStorage.setItem(OFFEN_KEY, JSON.stringify(v)); else localStorage.removeItem(OFFEN_KEY); return true; } catch { return false; } };
  function merke() {
    clearTimeout(timer); timer = 0;
    if (vorbei) return;
    const text = (x) => String(x ?? "").slice(0, 100000);
    const eigene = [...wins, inline].filter((c) => c && c.dirty && (c.body.trim() || c.subject.trim() || c.to.trim() || c.files.length)).map((c) => ({
      key: `${lauf}-${c.n}`, at: Date.now(), mode: c.mode, to: c.to, cc: c.cc, bcc: c.bcc, subject: c.subject, body: text(c.body), sig: c.sig,
      draftId: c.draftId, threadId: c.threadId, messageId: c.messageId, orig: c.orig, remoteAtt: c.remoteAtt, dateien: c.files.map((f) => f.name),
      ref: c.ref ? { id: c.ref.id, from: c.ref.from, date: c.ref.date, text: text(c.ref.text ?? c.ref.snippet).slice(0, 20000) } : null }));
    const andere = lies().filter((x) => !x.key.startsWith(lauf + "-"));
    if (!schreib([...andere, ...eigene])) schreib([...andere, ...eigene.map((x) => ({ ...x, ref: null }))]); // Browser-Speicher voll: ohne Zitat
  }
  const merkeBald = () => { clearTimeout(timer); timer = setTimeout(merke, 400); };
  window.addEventListener("pagehide", merke);
  /** Beim Öffnen: Ungesendetes aus dem letzten Mal anbieten. Gelöscht wird nur auf Klick. */
  function anbieten() {
    const alt = lies().filter((x) => !x.key.startsWith(lauf + "-"));
    if (!alt.length) return;
    ctx.setNote(alt.length === 1 ? `Eine ungesendete Mail vom letzten Mal${alt[0].subject ? `: „${alt[0].subject.slice(0, 60)}“` : ""}.` : `${alt.length} ungesendete Mails vom letzten Mal.`, "", [
      { label: alt.length === 1 ? "Weiterschreiben" : "Öffnen", run: () => {
        ctx.setNote("");
        for (const x of alt) {
          const { key, at: _, dateien, ...pre } = x;
          if (wins.length >= MAX_WINDOWS) break; // der Rest bleibt gemerkt
          if (!open({ ...pre, dirty: true, remoteAtt: Array.isArray(x.remoteAtt) ? x.remoteAtt : [] })) break;
          schreib(lies().filter((y) => y.key !== key));
          if (dateien?.length) ctx.toast(`Anhänge bitte neu anhängen: ${dateien.join(", ").slice(0, 120)}`);
        }
        merke();
        const rest = lies().filter((y) => !y.key.startsWith(lauf + "-")).length;
        if (rest) anbieten();
      } },
      { label: "Verwerfen", run: async () => {
        if (!(await ctx.confirmBox(alt.length === 1 ? "Den ungesendeten Text endgültig verwerfen?" : `Alle ${alt.length} ungesendeten Texte endgültig verwerfen?`, "Verwerfen", true))) return;
        const weg = new Set(alt.map((x) => x.key));
        schreib(lies().filter((x) => !weg.has(x.key)));
        ctx.setNote("");
      } }]);
  }

  const isReply = (c) => c.mode === "reply" || c.mode === "replyAll";
  const alive = (c) => c === inline || wins.includes(c);
  const recipients = (c) => {
    const to = L.parseAddrList(c.to), cc = L.parseAddrList(c.cc), bcc = L.parseAddrList(c.bcc);
    return { to: to.ok, cc: cc.ok, bcc: bcc.ok, bad: [...to.bad, ...cc.bad, ...bcc.bad] };
  };

  // Stand der Felder, wie er in Gmail im Entwurf liegt (für Befund „geleerte Felder“).
  const snapshot = (c) => { const r = recipients(c); return { to: r.to, cc: r.cc, bcc: r.bcc, subject: c.subject, body: c.body }; };

  function make(pre) {
    const c = { n: ++seq, mode: "new", to: "", cc: "", bcc: "", subject: "", body: "", sig: pre?.mode !== "draft", draftId: null, threadId: null, messageId: null, ref: null,
      dirty: false, busy: false, ai: false, aiOpen: false, aiHint: "", prevBody: null, showCc: false, files: [], remoteAtt: [], min: false, max: false, inline: false, abort: null, orig: null, ...pre };
    c.showCc = c.showCc || !!(c.cc || c.bcc);
    if (c.draftId && !c.orig) c.orig = snapshot(c);
    c.el = h("section", { role: c.inline ? "group" : "dialog", "aria-label": TITLES[c.mode] || "Nachricht",
      onkeydown: (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); e.stopPropagation(); send(c); }
        else if (e.key === "Escape" && !layer.querySelector(".pm-pop,.pm-modal")) { e.preventDefault(); e.stopPropagation(); if (c.max) { c.max = false; paint(c); } else close(c); }
      },
      ondragover: (e) => { if (e.dataTransfer?.types?.includes("Files")) e.preventDefault(); },
      ondrop: (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); addFiles(c, e.dataTransfer.files); } } });
    paint(c);
    return c;
  }
  const focus = (c) => { (c.el.querySelector(c.to.trim() || c.inline ? "textarea" : "input") || c.el).focus?.(); };

  function preFor(mode, t, m) {
    if (mode === "forward") return { mode, threadId: t.id, messageId: m.id, subject: L.forwardSubject(t.subject || ""), to: "", cc: "", bcc: "", ref: m };
    const r = L.replyRecipients(m, S.me, mode === "replyAll");
    return { mode, threadId: t.id, messageId: m.id, subject: L.replySubject(t.subject || ""), to: r.to.join(", "), cc: r.cc.join(", "), bcc: "", ref: m };
  }

  // ---------- Öffnen, schließen ----------
  function open(pre = {}) {
    if (pre.draftId) {
      const ex = wins.find((w) => w.draftId === pre.draftId);
      if (ex) { ex.min = false; paint(ex); focus(ex); return ex; }
    }
    if (wins.length >= MAX_WINDOWS) { ctx.toast("Es sind schon drei Schreibfenster offen. Schließe erst eins."); return null; }
    const c = make({ mode: "new", ...pre, inline: false });
    wins.push(c);
    dock.append(c.el);
    focus(c);
    return c;
  }
  /** Antworten, allen antworten, weiterleiten: Schreibfeld unter dem Verlauf. msg: bestimmte Nachricht, sonst die letzte. */
  function reply(mode, msg, body) {
    const t = S.open;
    const m = msg || ctx.lastMsg(t);
    if (!t || !m) return;
    if (inline && inline.threadId === t.id) {
      Object.assign(inline, preFor(mode, t, m), { draftId: inline.mode === mode ? inline.draftId : null });
      inline.showCc = !!(inline.cc || inline.bcc);
      if (body != null) { if (inline.body.trim()) inline.prevBody = inline.body; inline.body = body; inline.dirty = true; }
      paint(inline);
    } else inline = make({ ...preFor(mode, t, m), inline: true, ...(body != null ? { body, dirty: true } : {}) });
    ctx.reader.render();
    inline.el.scrollIntoView?.({ block: "nearest" });
    focus(inline);
  }
  const inlineEl = (threadId) => (inline && inline.threadId === threadId ? inline.el : null);
  async function mayDrop(c) {
    if (!c.dirty) return true;
    const v = await ctx.confirmBox("Der Text ist noch nicht gesendet. Verwerfen?", "Verwerfen", true, c.mode !== "forward" ? "Als Entwurf speichern" : null);
    if (v === "alt") return saveDraft(c);
    return v === true;
  }
  function remove(c) {
    c.abort?.abort();
    if (c === inline) inline = null;
    const i = wins.indexOf(c);
    if (i >= 0) wins.splice(i, 1);
    c.el.remove();
    merke();
  }
  async function close(c) {
    if (!alive(c) || !(await mayDrop(c))) return false;
    const wasInline = c === inline;
    remove(c);
    if (wasInline && S.openId) ctx.reader.render();
    return true;
  }
  /** Vor dem Wechsel des Verlaufs: offenes Schreibfeld im Verlauf klären. false heißt bleiben. */
  async function leaveInline() { return inline ? close(inline) : true; }
  function escape() {
    if (!inline) return false;
    close(inline);
    return true;
  }
  function popOut(c) {
    if (c !== inline) return;
    if (wins.length >= MAX_WINDOWS) { ctx.toast("Es sind schon drei Schreibfenster offen. Schließe erst eins."); return; }
    inline = null;
    c.inline = false;
    wins.push(c);
    dock.append(c.el);
    paint(c);
    if (S.openId) ctx.reader.render();
    focus(c);
  }

  // ---------- Zeichnen ----------
  function paint(c) {
    merkeBald();
    const el = c.el;
    const fid = (k) => `pm-c${c.n}-${k}`;
    el.className = `pm-cw${c.inline ? " inline" : ""}${c.min ? " min" : ""}${c.max ? " max" : ""}`;
    const sendBtn = h("button", { type: "button", class: "pm-btn pm-sendb", title: "Senden (Strg+Enter)", onclick: () => send(c) });
    const lineEl = h("p", { class: "pm-recips" });
    const field = (key, label, extra) => {
      const inp = h("input", { id: fid(key), type: "text", inputmode: key === "subject" ? "text" : "email", value: c[key], autocomplete: "off", spellcheck: key === "subject" ? "true" : "false", oninput: () => { c[key] = inp.value; c.dirty = true; merkeBald(); updateSend(); if (key === "subject") { const t = el.querySelector(".pm-cw-h .t"); if (t) t.textContent = c.subject.trim() || TITLES[c.mode]; } } });
      return h("label", { class: "pm-field", for: fid(key) }, h("span", { text: label }), inp, extra || null);
    };
    const ta = h("textarea", { id: fid("body"), rows: c.inline ? "6" : "10", "aria-label": "Text der Nachricht", oninput: () => { c.body = ta.value; c.dirty = true; merkeBald(); } });
    ta.value = c.body;
    const fileIn = h("input", { type: "file", multiple: true, hidden: true, tabindex: "-1", "aria-hidden": "true", onchange: () => { addFiles(c, fileIn.files); } });

    const head = c.inline
      ? h("div", { class: "pm-cw-ih" },
        h("button", { type: "button", class: "pm-btn ghost sm", title: "Art der Antwort ändern", "aria-haspopup": "menu", onclick: (e) => modeMenu(e.currentTarget, c) }, icon(MODE_ICON[c.mode] || "reply"), h("span", { text: TITLES[c.mode] }), icon("caret")),
        h("span", { class: "grow" }),
        iconBtn("popout", "In eigenem Fenster öffnen", () => popOut(c), { class: "pm-ib sm" }))
      : h("header", { class: "pm-cw-h", onclick: (e) => { if (e.target.closest("button")) return; c.min = !c.min; if (c.min) c.max = false; paint(c); } },
        h("span", { class: "t", text: c.subject.trim() || TITLES[c.mode] || "Nachricht" }),
        iconBtn("min", c.min ? "Fenster wieder öffnen" : "Minimieren", () => { c.min = !c.min; if (c.min) c.max = false; paint(c); if (!c.min) focus(c); }, { class: "pm-ib sm" }),
        iconBtn(c.max ? "shrink" : "max", c.max ? "Verkleinern" : "Maximieren", () => { c.max = !c.max; c.min = false; paint(c); focus(c); }, { class: "pm-ib sm" }),
        iconBtn("close", "Schließen", () => close(c), { class: "pm-ib sm" }));

    const body = [
      field("to", "An", c.showCc ? null : h("button", { type: "button", class: "pm-link", text: "Cc Bcc", title: "Cc und Bcc hinzufügen", onclick: (e) => { e.preventDefault(); c.showCc = true; paint(c); el.querySelector(`#${fid("cc")}`)?.focus(); } })),
      c.showCc ? [field("cc", "Cc"), field("bcc", "Bcc")] : null,
      c.inline ? null : isReply(c) ? h("p", { class: "pm-subjline pm-mute", text: `Betreff: ${c.subject}` }) : field("subject", "Betreff"),
    ];
    if (S.sample && c.aiOpen) {
      const hint = h("input", { id: fid("hint"), type: "text", "aria-label": "Vorgabe für den KI-Entwurf", placeholder: c.mode === "new" || c.mode === "draft" ? "Worum soll es gehen?" : "Worauf soll die Antwort hinaus? (frei lassen geht auch)", value: c.aiHint || "", oninput: () => { c.aiHint = hint.value; } });
      body.push(h("div", { class: "pm-ai" },
        h("span", { class: "pm-ai-l" }, icon("spark"), h("span", { text: "KI-Entwurf" })), hint,
        h("div", { class: "pm-tones", role: "group", "aria-label": "Ton" }, Object.entries(L.TONES).map(([k, n]) => h("button", { type: "button", text: n, disabled: c.ai, onclick: () => aiDraft(c, k) }))),
        c.ai ? h("button", { type: "button", class: "pm-link", text: "Stopp", onclick: () => c.abort?.abort() }) : null,
        c.prevBody != null && !c.ai ? h("button", { type: "button", class: "pm-link", text: "Vorherigen Text zurückholen", onclick: () => { c.body = c.prevBody; c.prevBody = null; paint(c); } }) : null));
    }
    body.push(ta);
    if (c.ref) {
      const q = L.splitQuoted(c.ref.text ?? c.ref.snippet ?? "").main;
      body.push(h("details", { class: "pm-refq" }, h("summary", { text: c.mode === "forward" ? "Weitergeleitete Nachricht (wird mit ihren Anhängen angefügt)" : "Ursprüngliche Nachricht" }), h("div", { class: "pm-text pm-quote" }, `${c.ref.from.name || c.ref.from.email}, ${L.longDate(c.ref.date)}\n\n`, textWithLinks(q))));
    }
    if (c.files.length || c.remoteAtt.length) {
      body.push(h("div", { class: "pm-cw-att" },
        c.remoteAtt.map((name) => attChip(name, "", h("span", { class: "pm-mute sz", text: "aus Gmail" }))),
        c.files.map((f, i) => attChip(f.name, f.mime, [h("span", { class: "pm-mute sz", text: L.sizeText(f.size) }), iconBtn("close", `${f.name} entfernen`, () => { c.files.splice(i, 1); c.dirty = true; paint(c); }, { class: "pm-ib xs" })]))));
    }
    const foot = h("footer", { class: "pm-cw-f" },
      sendBtn,
      iconBtn("clip", "Dateien anhängen", () => fileIn.click(), { disabled: !!c.busy }), fileIn,
      S.sample ? iconBtn("spark", "KI-Entwurf", () => { c.aiOpen = !c.aiOpen; paint(c); if (c.aiOpen) el.querySelector(`#${fid("hint")}`)?.focus(); }, { class: `pm-ib${c.aiOpen ? " on" : ""}`, "aria-pressed": String(c.aiOpen) }) : null,
      c.mode !== "forward" ? iconBtn("draft", c.draftId ? "Entwurf aktualisieren" : "Als Entwurf speichern", () => saveDraft(c), { disabled: !!c.busy }) : null,
      iconBtn("more", "Weitere Optionen", (e) => popMenu(layer, e.currentTarget, [{ label: "Gmail-Signatur anhängen", checked: c.sig, run: () => { c.sig = !c.sig; } }], { label: "Optionen" }), { "aria-haspopup": "menu" }),
      h("span", { class: "grow" }),
      iconBtn("trash", "Entwurf verwerfen", () => close(c)));
    el.replaceChildren(head, h("div", { class: "pm-cw-b" }, body.flat(Infinity).filter(Boolean), lineEl), foot);

    function updateSend() {
      const r = recipients(c);
      lineEl.textContent = "";
      if (r.bad.length) lineEl.append(h("span", { class: "bad", text: `Ungültige Adresse: ${r.bad.join(", ")}` }));
      else if (!r.to.length && !r.cc.length && !r.bcc.length) lineEl.append(h("span", { class: "pm-mute", text: "Noch kein Empfänger." }));
      else lineEl.append(h("span", {}, h("span", { text: "Geht an: " }), h("b", { text: r.to.join(", ") || "niemand im An-Feld" }), r.cc.length ? h("span", { text: `  ·  Cc: ${r.cc.join(", ")}` }) : null, r.bcc.length ? h("span", { text: `  ·  Bcc: ${r.bcc.join(", ")}` }) : null));
      sendBtn.disabled = !(!r.bad.length && (r.to.length + r.cc.length + r.bcc.length) > 0 && !c.busy && !c.ai);
      sendBtn.textContent = c.busy === "send" ? "Wird gesendet …" : "Senden";
    }
    updateSend();
  }
  function modeMenu(anchor, c) {
    const t = S.open;
    if (!t || !c.ref) return;
    popMenu(layer, anchor, ["reply", "replyAll", "forward"].map((mode) => ({ label: TITLES[mode], icon: MODE_ICON[mode], checked: undefined, run: () => { const text = { body: c.body, dirty: c.dirty, files: c.files }; Object.assign(c, preFor(mode, t, c.ref), text, { draftId: null }); c.showCc = !!(c.cc || c.bcc); paint(c); focus(c); } })), { label: "Art der Antwort" });
  }

  // ---------- Anhänge ----------
  async function addFiles(c, list) {
    for (const f of [...list]) {
      const used = c.files.reduce((s, x) => s + x.size, 0);
      if (used + f.size > L.SEND_LIMIT) { ctx.setNote(`„${f.name}“ passt nicht mehr dazu. Aus dem Planer gehen Anhänge bis zusammen ${L.sizeText(L.SEND_LIMIT)}, größere Dateien hängst du in Gmail an.`, "bad"); continue; }
      try {
        c.files.push({ name: f.name, mime: f.type || "application/octet-stream", size: f.size, b64: L.bytesToB64(new Uint8Array(await f.arrayBuffer())) });
        c.dirty = true;
      } catch { ctx.setNote(`„${f.name}“ ließ sich nicht lesen.`, "bad"); }
    }
    if (alive(c)) paint(c);
  }
  const attachments = (c) => (c.files.length ? { attachments: c.files.map((f) => ({ filename: f.name, mimeType: f.mime, content: f.b64 })) } : {});
  /** Ein Entwurf aus Gmail mit Anhängen verliert sie, sobald er von hier geändert wird: vorher fragen. */
  async function okRemote(c) {
    if (!c.remoteAtt.length || !(c.dirty || c.files.length)) return true;
    const n = c.remoteAtt.length;
    return ctx.confirmBox(`Dieser Entwurf hat ${n === 1 ? "einen Anhang" : n + " Anhänge"} aus Gmail. Geändert geht er ohne ${n === 1 ? "diesen Anhang" : "diese Anhänge"} raus, weil der Planer sie nicht mitschicken kann. Unverändert sendest du ihn mit Anhang, oder du sendest ihn in Gmail. Trotzdem fortfahren?`, "Ohne Anhang fortfahren");
  }
  /** Plan für einen Entwurf: unverändert, aktualisieren oder als neue Mail (siehe L.draftPlan). */
  function planFor(c) {
    const cur = snapshot(c);
    return L.draftPlan({ draftId: c.draftId, changed: c.dirty || c.files.length > 0, cleared: L.clearedFields(c.orig, cur), remoteAtt: c.remoteAtt.length });
  }
  /** Antwort-Verknüpfung für eine neue Mail aus einem Entwurf. */
  function threading(c) {
    if (c.messageId && isReply(c)) return { replyToMessageId: c.messageId };
    if (c.mode === "draft" && c.threadId && /^(re|aw|antw)\s*:/i.test(c.subject.trim())) return { replyThreadId: c.threadId };
    return {};
  }

  // ---------- KI-Entwurf ----------
  async function aiDraft(c, tone) {
    if (!S.sample || c.ai) return;
    const t = c.threadId && S.open?.id === c.threadId ? S.open : null;
    if (c.body.trim()) c.prevBody = c.body;
    c.ai = true;
    c.abort = new AbortController();
    paint(c);
    const ta = () => c.el.querySelector("textarea");
    try {
      const prompt = L.replyPrompt({ tone, hint: c.aiHint, subject: t?.subject || c.subject, messages: c.mode === "new" || c.mode === "draft" ? [] : t?.messages || [], myName: S.myName, mode: c.mode === "draft" ? "new" : c.mode });
      const r = await S.sample(prompt, { modelTier: "default", signal: c.abort.signal, onText: ({ text }) => { c.body = text; const el = ta(); if (el) el.value = text; } });
      c.body = r.text;
      c.dirty = true;
    } catch (e) {
      // Abgelehnt: der Teiltext gilt als zurückgezogen, also den vorigen Text wiederherstellen (Stopp behält das Geschriebene).
      if (e?.code === "refused") { c.body = c.prevBody ?? ""; c.prevBody = null; }
      ctx.aiError(e);
    }
    c.ai = false;
    if (alive(c)) paint(c);
  }

  // ---------- Entwurf, Senden ----------
  async function saveDraft(c) {
    if (c.busy) return false;
    const r = recipients(c);
    if (r.bad.length) { ctx.setNote(`Ungültige Adresse: ${r.bad.join(", ")}`, "bad"); return false; }
    const plan = planFor(c);
    if (plan === "as-is") { ctx.toast("Der Entwurf ist unverändert in Gmail gespeichert."); return true; }
    if (!(await okRemote(c))) return false;
    c.busy = "draft";
    paint(c);
    let ok = false;
    try {
      const base = { to: r.to, cc: r.cc, bcc: r.bcc, subject: c.subject, body: c.body, ...attachments(c) };
      if (plan === "update") await ctx.write("update_draft", { draftId: c.draftId, ...base });
      else {
        // Neu anlegen: auch, wenn im Entwurf ein Feld geleert wurde (update_draft würde den alten Wert behalten).
        const input = { ...base, includeSignature: c.sig && !c.draftId };
        if (c.messageId && isReply(c)) input.replyToMessageId = c.messageId;
        const res = await ctx.write("create_draft", input);
        c.draftId = res.payload?.id ? String(res.payload.id) : null;
        c.remoteAtt = [];
      }
      c.orig = snapshot(c);
      c.dirty = false;
      ok = true;
      ctx.dirty();
      ctx.reloadDrafts();
      ctx.toast(plan === "fresh" ? "Als neuer Entwurf gespeichert. Der alte liegt noch in Gmail unter „Entwürfe“, weil sich geleerte Felder dort nicht leeren lassen." : "Als Entwurf in Gmail gespeichert.");
    } catch { /* Hinweis zeigt write() */ }
    c.busy = false;
    if (alive(c)) paint(c);
    return ok;
  }
  async function send(c) {
    if (c.busy || c.ai) return;
    const r = recipients(c);
    if (r.bad.length || !(r.to.length + r.cc.length + r.bcc.length)) return;
    if (!c.body.trim()) {
      if (isReply(c)) { ctx.setNote("Schreib zuerst einen Text für die Antwort."); c.el.querySelector("textarea")?.focus(); return; }
      if (c.mode !== "forward" && !(await ctx.confirmBox("Die Nachricht hat keinen Text. Trotzdem senden?", "Senden"))) return;
    }
    const plan = planFor(c);
    if (!(await okRemote(c))) return;
    c.busy = "send";
    paint(c);
    const sig = { includeSignature: c.sig };
    const att = attachments(c);
    let left = false;
    try {
      if (plan === "as-is") {
        // Unverändert: so senden, wie er in Gmail liegt (mit Anhängen und Formatierung).
        await ctx.write("send_message", { draftId: c.draftId });
      } else if (plan === "update") {
        // Kein Feld geleert: update_draft überschreibt alle gefüllten Felder, die Anhänge gibt der Planer neu mit.
        await ctx.write("update_draft", { draftId: c.draftId, to: r.to, cc: r.cc, bcc: r.bcc, subject: c.subject, body: c.body, ...att });
        await ctx.write("send_message", { draftId: c.draftId });
      } else if (plan === "fresh") {
        // Ein Feld wurde geleert: update_draft würde den alten Wert behalten. Darum als neue Mail mit genau den sichtbaren Feldern.
        await ctx.write("send_message", { to: r.to, cc: r.cc, bcc: r.bcc, subject: c.subject, body: c.body, includeSignature: c.mode === "draft" ? false : c.sig, ...threading(c), ...att });
        left = true;
      } else if (c.mode === "forward") {
        await ctx.write("forward", { messageId: c.messageId, to: r.to, cc: r.cc, bcc: r.bcc, forwardText: c.body, ...sig, ...att });
      } else if (isReply(c)) {
        // Empfänger immer ausdrücklich mitgeben: gesendet wird genau an die sichtbare Zeile.
        await ctx.write("reply", { messageId: c.messageId, body: c.body, to: r.to, cc: r.cc, bcc: r.bcc, replyAll: false, ...sig, ...att });
      } else {
        await ctx.write("send_message", { to: r.to, cc: r.cc, bcc: r.bcc, subject: c.subject, body: c.body, ...sig, ...att });
      }
      remove(c);
      ctx.dirty();
      ctx.toast(left ? "Nachricht gesendet. Der alte Entwurf liegt noch in Gmail unter „Entwürfe“, du kannst ihn dort löschen." : "Nachricht gesendet.");
      if (c.threadId && S.openId === c.threadId) { S.msgUi.clear(); ctx.openThread(c.threadId, true); }
      else ctx.reloadDrafts();
    } catch {
      // Ergebnis unklar (zum Beispiel Zeitüberschreitung): nicht selbst wiederholen.
      c.busy = false;
      if (alive(c)) paint(c);
      ctx.setNote("Senden hat nicht geklappt oder die Antwort blieb aus. Prüfe unter „Gesendet“, bevor du es noch einmal versuchst.", "bad");
    }
  }

  return {
    open, reply, inlineEl, leaveInline, escape, anbieten,
    refresh: () => { for (const c of [...wins, inline].filter(Boolean)) paint(c); },
    destroy: () => { merke(); vorbei = true; window.removeEventListener("pagehide", merke); for (const c of [...wins, inline].filter(Boolean)) { c.abort?.abort(); c.el.remove(); } wins.length = 0; inline = null; },
  };
}
