// Nur für lokale Prüfungen: ersetzt window.claude durch eine Attrappe mit
// ausgedachten Kalendern und Terminen. Wird nicht veröffentlicht.
(() => {
  try { const p = JSON.parse(localStorage.getItem("planer.v1") || "{}"); p.theme = location.search.includes("hell") ? "hell" : "dunkel"; localStorage.setItem("planer.v1", JSON.stringify(p)); } catch { /* egal */ }
  const pad = (n) => String(n).padStart(2, "0");
  const today = new Date();
  const mon = new Date(today); mon.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const day = (i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const t = (i, h, m = 0) => `${day(i)}T${pad(h)}:${pad(m)}:00+01:00`;
  const cals = [
    { id: "haupt@example.org", summary: "Mein Kalender", timeZone: "Europe/Berlin" },
    { id: "arbeit@group.calendar.google.com", summary: "Arbeit", timeZone: "Europe/Berlin" },
    { id: "de.german#holiday@group.v.calendar.google.com", summary: "Feiertage in Deutschland", timeZone: "Europe/Berlin" },
  ];
  let n = 0;
  const ev = (cal, summary, s, e, extra = {}) => ({ cal, id: "m" + (++n), summary, start: s.length > 10 ? { dateTime: s } : { date: s }, end: e.length > 10 ? { dateTime: e } : { date: e }, organizer: { self: cal !== cals[2].id }, htmlLink: "https://calendar.google.com/", status: "confirmed", ...extra });
  const events = [
    ev(cals[0].id, "Laufen", t(0, 7), t(0, 8)),
    ev(cals[1].id, "Wochenplanung", t(0, 9), t(0, 10)),
    ev(cals[1].id, "Bewerbung Firma A", t(0, 9, 30), t(0, 11)),
    ev(cals[0].id, "Zahnarzt", t(1, 14), t(1, 15), { location: "Hauptstraße 1" }),
    ev(cals[1].id, "Kundentermin mit Gästen", t(2, 10), t(2, 11, 30), { attendees: [{ email: "a@example.org", self: true }, { email: "b@example.org" }] }),
    ev(cals[1].id, "Kurz", t(2, 10, 15), t(2, 10, 30)),
    ev(cals[1].id, "Parallel", t(2, 10, 0), t(2, 12, 0)),
    ev(cals[0].id, "Trading-Retro", t(6, 18), t(6, 18, 45), { recurringEventId: "serie1" }),
    ev(cals[0].id, "Nachtschicht", t(3, 22), t(4, 2)),
    ev(cals[0].id, "Urlaub", day(4), day(7)),
    ev(cals[2].id, "Gedenktag", day(5), day(6)),
    ev(cals[0].id, "Einladung von jemand anderem", t(4, 16), t(4, 17), { organizer: { self: false }, attendees: [{ email: "x@example.org", self: true, responseStatus: "declined" }] }),
  ];
  const log = (window.__writes = []);
  const answer = (payload) => ({ content: [{ type: "text", text: JSON.stringify(payload) }], payload });
  const tools = {
    list_calendars: () => ({ calendars: cals }),
    list_events: (i) => ({ accessRole: i.calendarId.includes("#") ? "reader" : "owner", events: events.filter((e) => e.cal === i.calendarId && (e.start.dateTime || e.start.date) < i.endTime && (e.end.dateTime || e.end.date) > i.startTime) }),
    create_event: (i) => { const e = ev(i.calendarId, i.summary, i.allDay ? i.startTime.slice(0, 10) : i.startTime + "+01:00", i.allDay ? i.endTime.slice(0, 10) : i.endTime + "+01:00", { description: i.description, colorId: i.colorId, organizer: { self: true } }); events.push(e); return e; },
    update_event: (i) => { const e = events.find((x) => x.id === i.eventId); if (i.startTime) { e.start = i.allDay ? { date: i.startTime.slice(0, 10) } : { dateTime: i.startTime + "+01:00" }; e.end = i.allDay ? { date: i.endTime.slice(0, 10) } : { dateTime: i.endTime + "+01:00" }; } if (i.summary) e.summary = i.summary; return e; },
    delete_event: (i) => { const k = events.findIndex((x) => x.id === i.eventId); events.splice(k, 1); return {}; },
  };
  const watchers = new Set();
  // Ausgedachte Mails (keine echten Daten)
  const ICH = "ich@beispiel.example";
  const MAILS = [
    { id: "g1", from: "Lena Probe <lena@werkstatt.example>", subject: "Termin für die Montage", text: "Hallo,\n\nkönnen wir die Montage am 18.12.2026 um 08:30 machen?\n\nLena", t: Date.now() - 2 * 3600e3, labels: ["INBOX", "UNREAD", "Label_1"] },
    { id: "g2", from: "Newsletter Bohne <news@bohne.example>", subject: "Neue Sorten im Dezember", text: "Jetzt probieren.", t: Date.now() - 30 * 3600e3, labels: ["INBOX"] },
  ];
  const gmsg = (m, full) => ({ id: m.id + "m", threadId: m.id, sender: m.from.match(/<(.+)>/)[1], toRecipients: [ICH], ccRecipients: [], addressDisplayNames: [{ displayName: m.from.split(" <")[0], emailAddress: m.from.match(/<(.+)>/)[1] }], labelIds: m.labels, viewUrl: "https://mail.google.com/mail/u/0/#inbox/" + m.id, date: new Date(m.t).toISOString(), internalDate: String(m.t), subject: m.subject, snippet: m.text.slice(0, 80), ...(full ? { plaintextBody: m.text, ...(m.id === "g1" ? { attachments: [{ id: "a1", filename: "Angebot.pdf", mimeType: "application/pdf", partId: "1" }] } : {}) } : {}) });
  const gmail = {
    search_threads: () => ({ threads: MAILS.map((m) => ({ id: m.id, messageCount: 1, messages: [gmsg(m, false)] })), resultCountEstimate: String(MAILS.length) }),
    get_thread: (i) => { const m = MAILS.find((x) => x.id === i.threadId); return { id: m.id, messageCount: 1, messages: [gmsg(m, true)], viewUrl: "https://mail.google.com/mail/u/0/#inbox/" + m.id }; },
    get_message: (i) => {
      const m = MAILS.find((x) => x.id + "m" === i.messageId);
      if (i.messageFormat !== "RAW") return gmsg(m, true);
      const N = "\r\n";
      const mime = ["MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="b"', "", "--b", "Content-Type: text/plain", "", "Text", "--b",
        'Content-Type: application/pdf; name="Angebot.pdf"', 'Content-Disposition: attachment; filename="Angebot.pdf"', "Content-Transfer-Encoding: base64", "", btoa("%PDF-ausgedacht"), "--b--", ""].join(N);
      return { id: m.id + "m", raw: btoa(mime).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") };
    },
    list_labels: () => ({ labels: [{ labelId: "INBOX", labelType: "SYSTEM", name: "INBOX" }, { labelId: "Label_1", labelType: "USER", name: "Bewerbung", color: { backgroundColor: "#a479e2", textColor: "#ffffff" } }] }),
    list_drafts: () => ({}),
    label_thread: () => ({}), unlabel_thread: () => ({}),
  };
  const mcp = {
    async callTool(server, tool, input) {
      log.push({ server, tool, input }); await new Promise((r) => setTimeout(r, 50));
      if (server === "Gmail") { const f = gmail[tool]; if (!f) throw { code: "not_in_manifest", message: tool }; return answer(f(input || {})); }
      return answer(tools[tool](input || {}));
    },
    watchTool(server, tool, input, handler) {
      const src = server === "Gmail" ? gmail : tools;
      const w = { tool, input, handler, src }; watchers.add(w);
      setTimeout(() => handler({ type: "data", result: answer(src[tool](input)) }), 30);
      return () => watchers.delete(w);
    },
    async invalidate() { for (const w of watchers) w.handler({ type: "data", result: answer(w.src[w.tool](w.input)) }); },
  };
  window.claude = { use: async (name) => (name === "mcp" ? mcp : name === "desktop" ? { install: { state: async () => "available", request: async () => "installed" } } : null) };
})();
