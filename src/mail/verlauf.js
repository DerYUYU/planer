// Mail-Modul des Planers: einen Verlauf lesen wie in Gmail. Betreff groß mit Label-Chips,
// Nachrichten als aufklappbare Karten (Avatar, Absender, Adresse, Zeit, Antworten, Menü),
// darunter Antworten, Allen antworten, Weiterleiten oder das Schreibfeld im Verlauf.
import * as L from "./logik.js";
import { h, icon, iconBtn, textBtn, textWithLinks, labelChip, avatar, popMenu, safeHtmlDoc, REMOTE, extLink } from "./teile.js";

export function createReader(ctx) {
  const { S, gmail, readEl, layer } = ctx;

  function render(top) {
    if (!S.openId) { readEl.replaceChildren(); return; }
    const keep = top ? 0 : readEl.scrollTop;
    const t = ctx.current();
    if (S.openErr) {
      readEl.replaceChildren(h("div", { class: "pm-empty" }, h("p", { class: "bad", text: L.errorText(S.openErr) }), h("button", { type: "button", class: "pm-btn ghost", text: "Noch einmal", onclick: () => ctx.openThread(S.openId, true) })));
      return;
    }
    const id = S.openId;
    const grp = ctx.order.group(S.open || t);
    const star = !!t?.labels?.includes("STARRED");
    const labels = (t?.labels || []).map(ctx.labelById).filter(Boolean);
    const url = L.safeUrl(t?.url);
    const head = h("header", { class: "pm-rhead" },
      h("h2", { text: t?.subject || (t ? "(kein Betreff)" : "Wird geladen") }),
      h("span", { class: "chips" },
        S.open ? h("button", { type: "button", class: `chip grp g-${grp || "keine"}`, title: "Gruppe ändern", "aria-haspopup": "menu", onclick: (e) => groupMenu(e.currentTarget) }, h("span", { text: grp ? L.GROUPS[grp] : "Ohne Gruppe" }), icon("caret")) : null,
        t?.labels?.includes("INBOX") ? labelChip({ name: "Posteingang" }, () => ctx.act.archive([id])) : null,
        labels.map((l) => labelChip(l, () => ctx.act.applyLabel([id], l, false)))),
      h("span", { class: "grow" }),
      iconBtn("star", star ? "Markiert. Markierung entfernen (S)" : "Markieren (S)", () => ctx.act.setStar([id], !star), { class: `pm-ib pm-st${star ? " on" : ""}`, "aria-pressed": String(star) }),
      url ? h("a", { class: "pm-ib", href: url, target: "_blank", rel: "noopener noreferrer", title: "In Gmail öffnen", "aria-label": "In Gmail öffnen" }, icon("open")) : null);
    const parts = [head];
    const sum = S.summary.get(id);
    if (sum) parts.push(h("div", { class: "pm-sum" }, h("div", { class: "pm-sumh" }, icon("spark"), h("b", { text: "Zusammenfassung der KI" }), sum.busy ? h("span", { class: "pm-mute", text: " schreibt …" }) : null, iconBtn("close", "Zusammenfassung schließen", () => { S.summary.delete(id); render(); }, { class: "pm-ib sm" })), h("p", { class: "pm-pre", text: sum.text || "Denkt nach …" })));
    const sugg = suggestion(id);
    if (sugg) parts.push(sugg);
    if (!S.open) parts.push(h("div", { class: "pm-empty" }, h("p", { class: "pm-mute", text: "Mail wird geladen." })));
    else {
      const msgs = S.open.messages;
      parts.push(h("div", { class: "pm-msgs" }, msgs.map((m, i) => message(m, i === msgs.length - 1 || !!m.unread))));
      const inline = ctx.composer.inlineEl(id);
      parts.push(inline || h("div", { class: "pm-quick" },
        textBtn("reply", "Antworten", () => ctx.composer.reply("reply"), { title: "Antworten (R)" }),
        textBtn("replyAll", "Allen antworten", () => ctx.composer.reply("replyAll"), { title: "Allen antworten (A)" }),
        textBtn("forward", "Weiterleiten", () => ctx.composer.reply("forward"), { title: "Weiterleiten (F)" })));
    }
    readEl.replaceChildren(h("div", { class: "pm-thread" }, parts));
    readEl.scrollTop = keep;
  }

  // ---------- Dauerhafte Ordnung: Gruppe und bereitliegender Antwortentwurf ----------
  function groupMenu(anchor) {
    const t = S.open;
    if (!t) return;
    const g = ctx.order.group(t);
    popMenu(layer, anchor, Object.entries(L.GROUPS).map(([k, n]) => ({ label: n, checked: g === k, run: () => ctx.order.setGroup(t, k) })), { label: "Gruppe", title: "Gruppe (bleibt bis zur nächsten Nachricht)" });
  }
  function suggestion(id) {
    const t = S.open;
    if (!t || t.id !== id || ctx.composer.inlineEl(id)) return null;
    const draft = ctx.order.draftFor(t);
    const busy = ctx.order.drafting(id);
    if (!draft && !(S.sample && ctx.order.group(t) === "antwort")) return null;
    const headRow = h("div", { class: "pm-sumh" }, icon("spark"), h("b", { text: draft ? "Antwortentwurf der KI liegt bereit" : "Antwort nötig" }), busy ? h("span", { class: "pm-mute", text: " schreibt …" }) : null);
    if (!draft) {
      return h("div", { class: "pm-sum pm-sugg" }, headRow,
        busy ? h("p", { class: "pm-mute", text: "Der Entwurf wird geschrieben und liegt gleich hier bereit." })
          : h("div", { class: "pm-row" }, textBtn("spark", "Antwortentwurf schreiben lassen", () => ctx.order.makeDraft(t), { class: "pm-btn ghost sm" })));
    }
    return h("div", { class: "pm-sum pm-sugg" }, headRow,
      h("p", { class: "pm-pre clamp", text: draft }),
      h("div", { class: "pm-row" },
        textBtn("reply", "Übernehmen und bearbeiten", () => ctx.composer.reply("reply", null, draft), { class: "pm-btn sm", title: "Öffnet die Antwort mit diesem Text. Gesendet wird erst auf deinen Klick." }),
        S.sample ? textBtn("refresh", "Neu schreiben", () => ctx.order.makeDraft(t), { class: "pm-btn ghost sm", disabled: busy }) : null,
        textBtn("close", "Verwerfen", () => ctx.order.clearDraft(t), { class: "pm-btn ghost sm" })),
      h("p", { class: "pm-mute pm-sugg-n", text: "Liegt nur im Planer, nicht in Gmail." }));
  }

  function message(m, expandDefault) {
    const ui = S.msgUi.get(m.id) || { open: !!expandDefault, quoted: false, details: false, html: null, showHtml: false, images: false, loadingHtml: false };
    S.msgUi.set(m.id, ui);
    const who = m.from.name || m.from.email || "Unbekannt";
    const art = h("article", { class: `pm-msg${ui.open ? " open" : ""}`, "data-mid": m.id, tabindex: "-1" });
    const again = () => { const n = message(m); art.replaceWith(n); return n; };
    const toggle = () => { ui.open = !ui.open; again(); };
    const stop = (fn) => (e) => { e.stopPropagation(); return fn(e); };
    const head = h("div", { class: "pm-mhead", role: "button", tabindex: "0", "aria-expanded": String(ui.open), "aria-label": `Nachricht von ${who}, ${L.msgDate(m.date)}`,
      onclick: (e) => { if (!e.target.closest("button,a")) toggle(); },
      onkeydown: (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === head) { e.preventDefault(); e.stopPropagation(); toggle(); } } },
      avatar(who, m.from.email || who),
      h("div", { class: "pm-mwho" },
        h("div", { class: "l1" }, h("b", { text: who }), m.from.name && m.from.email && ui.open ? h("span", { class: "addr", text: `<${m.from.email}>` }) : null),
        ui.open
          ? h("div", { class: "l2" }, h("button", { type: "button", class: "pm-toline", "aria-expanded": String(ui.details), title: "Details anzeigen", onclick: stop(() => { ui.details = !ui.details; again(); }) }, h("span", { text: L.toLine(m, S.me) || "ohne Empfänger" }), icon("caret")))
          : h("div", { class: "l2 snip", text: m.snippet || "" })),
      m.attachments.length && !ui.open ? h("span", { class: "clipi", title: "Hat Anhang" }, icon("clip")) : null,
      h("span", { class: "date", title: L.longDate(m.date), text: L.msgDate(m.date) }),
      ui.open ? [iconBtn("reply", "Antworten", stop(() => ctx.composer.reply("reply", m))), iconBtn("more", "Mehr", stop((e) => msgMenu(e.currentTarget, m, ui, again)), { "aria-haspopup": "menu" })] : null);
    art.append(head);
    if (!ui.open) return art;
    if (ui.details) {
      const line = (k, v) => (v ? [h("dt", { text: k }), h("dd", { text: v })] : null);
      art.append(h("dl", { class: "pm-mdet" },
        line("Von:", m.from.name ? `${m.from.name} <${m.from.email}>` : m.from.email), line("An:", m.to.join(", ")), line("Cc:", m.cc.join(", ")), line("Bcc:", m.bcc.join(", ")),
        line("Datum:", L.longDate(m.date)), line("Betreff:", m.subject || S.open?.subject || "")));
    }
    if (ui.showHtml) {
      if (ui.loadingHtml) art.append(h("p", { class: "pm-mute pm-mbody", text: "Originalansicht wird geladen." }));
      else if (ui.html) {
        const remote = REMOTE.test(ui.html);
        const frame = h("iframe", { class: "pm-frame", title: `Mail von ${who}`, sandbox: "allow-same-origin allow-popups allow-popups-to-escape-sandbox", referrerpolicy: "no-referrer" });
        frame.srcdoc = safeHtmlDoc(ui.html);
        frame.addEventListener("load", () => fitFrame(frame));
        // Das Artefakt lädt keine Bilder aus dem Netz (nur data: und blob:). Dafür laden auch keine Zählpixel.
        art.append(h("div", { class: "pm-row pm-mlinks" },
          h("button", { type: "button", class: "pm-link", text: "Als Text anzeigen", onclick: () => { ui.showHtml = false; again(); } }),
          remote ? h("span", { class: "pm-mute", text: "Externe Bilder zeigt der Planer nicht." }) : null,
          remote ? extLink(m.url || S.open?.url, "In Gmail ansehen") : null), frame);
      } else art.append(h("div", { class: "pm-row pm-mlinks" }, h("span", { class: "pm-mute", text: "Diese Mail hat keine HTML-Fassung." }), h("button", { type: "button", class: "pm-link", text: "Als Text anzeigen", onclick: () => { ui.showHtml = false; again(); } })));
    } else {
      const { main, quoted } = L.splitQuoted(m.text ?? m.snippet ?? "");
      art.append(h("div", { class: "pm-text" }, textWithLinks(main || "(kein Text)")));
      if (quoted) art.append(h("button", { type: "button", class: "pm-dots", title: ui.quoted ? "Zitierten Text ausblenden" : "Zitierten Text anzeigen", "aria-label": ui.quoted ? "Zitierten Text ausblenden" : "Zitierten Text anzeigen", "aria-expanded": String(ui.quoted), onclick: () => { ui.quoted = !ui.quoted; again(); } }, icon("more")));
      if (quoted && ui.quoted) art.append(h("div", { class: "pm-text pm-quote" }, textWithLinks(quoted)));
      art.append(h("div", { class: "pm-row pm-mlinks" }, h("button", { type: "button", class: "pm-link", text: "Originalansicht (HTML, entschärft)", onclick: () => showHtml(m, again) })));
    }
    if (m.attachments.length) {
      art.append(h("div", { class: "pm-atth", text: m.attachments.length === 1 ? "Ein Anhang" : `${m.attachments.length} Anhänge` }),
        h("ul", { class: "pm-att", "aria-label": "Anhänge" }, m.attachments.map((a) =>
          h("li", { class: `k-${L.attKind(a.name, a.mime)}` }, icon("file"), h("span", { class: "nm", title: a.name, text: a.name }), h("span", { class: "pm-mute ty", text: (a.mime.split("/").pop() || "").toUpperCase().slice(0, 8) }),
            h("button", { type: "button", class: "pm-link", text: "Herunterladen", onclick: (e) => download(m, a, e.currentTarget) })))));
    }
    return art;
  }

  function msgMenu(anchor, m, ui, again) {
    const url = L.safeUrl(m.url);
    popMenu(layer, anchor, [
      { label: "Antworten", icon: "reply", run: () => ctx.composer.reply("reply", m) },
      { label: "Allen antworten", icon: "replyAll", run: () => ctx.composer.reply("replyAll", m) },
      { label: "Weiterleiten", icon: "forward", run: () => ctx.composer.reply("forward", m) },
      "sep",
      ui.showHtml ? { label: "Als Text anzeigen", icon: "draft", run: () => { ui.showHtml = false; again(); } } : { label: "Originalansicht (HTML, entschärft)", icon: "draft", run: () => showHtml(m, again) },
      { label: "Als ungelesen markieren", icon: "unread", run: () => ctx.act.setRead([S.openId], false) },
      url ? { label: "In Gmail öffnen", icon: "open", href: url } : null,
    ], { label: "Nachricht", alignRight: true });
  }

  function fitFrame(frame) {
    try {
      const d = frame.contentDocument;
      const fit = () => { frame.style.height = `${Math.min(Math.max(d.documentElement.scrollHeight, 120), 6000)}px`; };
      fit();
      d.querySelectorAll("img").forEach((img) => img.addEventListener("load", fit));
    } catch { frame.style.height = "60vh"; }
  }
  async function showHtml(m, again) {
    const ui = S.msgUi.get(m.id);
    ui.showHtml = true;
    if (ui.html == null) {
      ui.loadingHtml = true;
      again();
      try {
        const r = await gmail.callTool("get_message", { messageId: m.id, messageFormat: "FULL_CONTENT" });
        ui.html = typeof r.payload?.htmlBody === "string" ? r.payload.htmlBody : "";
      } catch (e) { ui.showHtml = false; ctx.setNote(L.errorText(e), "bad"); }
      ui.loadingHtml = false;
    }
    const el = readEl.querySelector(`[data-mid="${CSS.escape(m.id)}"]`);
    if (el) el.replaceWith(message(m));
  }
  async function download(m, a, btn) {
    const url = L.safeUrl(m.url || S.open?.url);
    const gmailLink = url ? { label: "In Gmail öffnen", href: url } : undefined;
    btn.disabled = true;
    btn.textContent = "Lädt …";
    const reset = () => { btn.textContent = "Herunterladen"; btn.disabled = false; };
    let blob;
    try {
      // Seiten dürfen download_gmail_attachment nicht nutzen: ganze Mail roh holen und den Anhang herausschneiden.
      // Laut Beschreibung geht RAW nur bei einfachen Mails, im echten Test ging es auch mit Anhang. Schlägt es fehl, führt der Hinweis zu Gmail.
      const r = await gmail.callTool("get_message", { messageId: m.id, messageFormat: "RAW" });
      const f = L.rawAttachment(r?.payload, a);
      if (f.error) throw { code: f.error === "zu_gross" ? "zu_gross" : "raw", message: f.error === "nicht_gefunden" ? "Der Anhang steckt nicht in der Rohfassung der Mail." : "Gmail hat keine Rohfassung geliefert." };
      blob = new Blob([f.bytes], { type: a.mime || f.mimeType || "application/octet-stream" });
    } catch (e) {
      reset();
      const big = e?.code === "zu_gross" || /size|large|limit|groß|exceed/i.test(String(e?.message || ""));
      const text = big ? "Der Anhang ist zu groß für den Planer (über etwa 4 MB)." : e?.code === "raw" ? String(e.message) : e?.code === "tool_error" ? "Gmail gibt diesen Anhang hier nicht heraus." : L.errorText(e);
      ctx.setNote(`${text} Öffne ihn in Gmail.`, "bad", gmailLink);
      return;
    }
    const dl = await ctx.downloads();
    if (dl) {
      // Im Artefakt speichert nur die Capability downloads; die Ansicht fragt meist noch einmal nach.
      try {
        await dl.save({ filename: a.name, data: blob });
        btn.textContent = "Gespeichert";
        setTimeout(reset, 4000);
      } catch (e) {
        reset();
        const c = e?.code;
        if (c === "declined") return;
        const ext = (a.name.match(/\.([^.]{1,8})$/) || [])[1] || "";
        const text = c === "rejected_extension" || c === "extension_not_enabled" ? `Dateien vom Typ ${ext ? "." + ext.toLowerCase() : "ohne Endung"} kann der Planer nicht speichern.`
          : c === "rate_limited" ? "Es ist schon eine Speichern-Frage offen. Kurz warten und noch einmal."
          : c === "host_unavailable" ? "Diese App kann keine Dateien speichern. Im Browser oder am Rechner geht es."
          : "Speichern geht in dieser Ansicht nicht.";
        ctx.setNote(c === "rate_limited" ? text : `${text} Öffne den Anhang in Gmail.`, "bad", c === "rate_limited" ? undefined : gmailLink);
      }
      return;
    }
    // Ohne downloads (lokale Prüfung, Capability noch nicht deklariert): Download des Browsers.
    // Im Artefakt kommt so nichts an, darum steht der Weg zu Gmail gleich daneben.
    const href = URL.createObjectURL(blob);
    const link = h("a", { href, download: a.name });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
    reset();
    ctx.setNote(`„${a.name}“ an den Browser übergeben. Kommt nichts an, öffne den Anhang in Gmail.`, "", gmailLink);
  }

  // ---------- KI: Zusammenfassung ----------
  async function summarize() {
    const t = S.open;
    if (!S.sample || !t) return;
    const id = t.id;
    const entry = { text: "", busy: true };
    S.summary.set(id, entry);
    render(true);
    const out = () => { const p = readEl.querySelector(".pm-sum .pm-pre"); if (p && S.openId === id) p.textContent = entry.text || "Denkt nach …"; };
    try {
      const r = await S.sample(L.summaryPrompt(t.subject, t.messages), { modelTier: "quick", onText: ({ text }) => { entry.text = text; out(); } });
      entry.text = r.text;
    } catch (e) { S.summary.delete(id); ctx.aiError(e); }
    entry.busy = false;
    if (S.openId === id) render();
  }

  /** N und P: zur nächsten oder vorigen Nachricht springen und sie aufklappen. */
  function focusMsg(d) {
    const list = [...readEl.querySelectorAll(".pm-msg")];
    if (!list.length) return;
    let i = list.findIndex((n) => n.contains(document.activeElement));
    i = i < 0 ? (d > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, i + d));
    const m = S.open?.messages.find((x) => x.id === list[i].dataset.mid);
    let el = list[i];
    if (m && !S.msgUi.get(m.id)?.open) { S.msgUi.get(m.id).open = true; const n = message(m); el.replaceWith(n); el = n; }
    el.querySelector(".pm-mhead")?.focus();
    el.scrollIntoView?.({ block: "nearest" });
  }

  return { render, summarize, focusMsg, destroy: () => {} };
}
