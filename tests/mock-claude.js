// Nur für lokale Prüfungen: ersetzt window.claude durch eine Attrappe mit
// ausgedachten Kalendern und Terminen. Wird nicht veröffentlicht.
(() => {
  try { const p = JSON.parse(localStorage.getItem("planer.v1") || "{}"); p.theme = location.search.includes("hell") ? "hell" : "dunkel"; localStorage.setItem("planer.v1", JSON.stringify(p)); } catch { /* egal */ }
// Morgen-Übersicht gilt als heute schon gesehen, außer eine Prüfung will sie sehen (window.__mockMorgen)
if (!window.__mockMorgen) { const v = JSON.parse(localStorage.getItem("planer.v1") || "{}"); v.morgenAm = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date()); localStorage.setItem("planer.v1", JSON.stringify(v)); }
  const pad = (n) => String(n).padStart(2, "0");
  const today = new Date();
  const mon = new Date(today); mon.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const day = (i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const t = (i, h, m = 0) => `${day(i)}T${pad(h)}:${pad(m)}:00+01:00`;
  const cals = [
    { id: "haupt@example.org", summary: "Mein Kalender", timeZone: "Europe/Berlin" },
    { id: "arbeit@group.calendar.google.com", summary: "Arbeit", timeZone: "Europe/Berlin" },
    { id: "de.german#holiday@group.v.calendar.google.com", summary: "Feiertage in Deutschland", timeZone: "Europe/Berlin" },
    { id: "e_2_de#weeknum@group.v.calendar.google.com", summary: "Kalenderwochen", timeZone: "Europe/Berlin" },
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
    // Hauptereignis der Serie (liegt vier Wochen zurück), für „Dieser und alle künftigen“
    { ...ev(cals[0].id, "Trading-Retro", t(-22, 18), t(-22, 18, 45), { recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU"] }), id: "serie1" },
    ev(cals[0].id, "Nachtschicht", t(3, 22), t(4, 2)),
    ev(cals[0].id, "Urlaub", day(4), day(7)),
    ev(cals[2].id, "Gedenktag", day(5), day(6)),
    ev(cals[0].id, "Einladung von jemand anderem", t(4, 16), t(4, 17), { organizer: { self: false }, attendees: [{ email: "x@example.org", self: true, responseStatus: "declined" }] }),
  ];
  // Zusätzliche Termine einer einzelnen Prüfung (window.__mockExtra: [[Titel, Beginn-ISO, Ende-ISO, Kennung?, Beschreibung?]])
  // mehr: { cal: Nummer des Kalenders, ...weitere Felder des Termins }
  for (const [title, s, e, id, description, { cal = 0, ...mehr } = {}] of window.__mockExtra || []) events.push(ev(cals[cal].id, title, s, e, { ...(id ? { id, organizer: { self: true } } : {}), ...(description ? { description } : {}), ...mehr }));
  // Abonnierter Kalender „Kalenderwochen“ wie bei Google: ein Ganztagstermin je Woche (soll im Raster nicht erscheinen)
  const kw = (i) => { const d = new Date(mon); d.setDate(mon.getDate() + i + 3); const j = new Date(d.getFullYear(), 0, 4); return 1 + Math.round((d - j) / 864e5 - 3 + ((j.getDay() + 6) % 7)) / 7 | 0; };
  for (let w = -7; w <= 35; w += 7) events.push(ev(cals[3].id, `Kalenderwoche ${kw(w)} ${day(w).slice(0, 4)}`, day(w), day(w + 7), { organizer: { self: false } }));
  const log = (window.__writes = []);
  const answer = (payload) => ({ content: [{ type: "text", text: JSON.stringify(payload) }], payload });
  const tools = {
    list_calendars: () => ({ calendars: cals }),
    list_events: (i) => ({ accessRole: i.calendarId.includes("#") ? "reader" : "owner", events: events.filter((e) => e.cal === i.calendarId && (e.start.dateTime || e.start.date) < i.endTime && (e.end.dateTime || e.end.date) > i.startTime) }),
    create_event: (i) => { const zone = (s) => { const o = -new Date(s).getTimezoneOffset(); return s + (o < 0 ? "-" : "+") + pad(Math.floor(Math.abs(o) / 60)) + ":" + pad(Math.abs(o) % 60); }; const e = ev(i.calendarId, i.summary, i.allDay ? i.startTime.slice(0, 10) : zone(i.startTime), i.allDay ? i.endTime.slice(0, 10) : zone(i.endTime), { description: i.description, colorId: i.colorId, organizer: { self: true }, ...(i.recurrenceData ? { recurrence: i.recurrenceData, recurringEventId: "s" + n } : {}), ...(i.addGoogleMeetUrl ? { hangoutLink: "https://meet.example/neu" } : {}) }); events.push(e); return e; },
    get_event: (i) => { const e = events.find((x) => x.id === i.eventId && x.cal === i.calendarId); if (!e) throw { code: "tool_error", message: "Not Found" }; return { event: e }; },
    respond_to_event: (i) => { const e = events.find((x) => x.id === i.eventId); const me = e?.attendees?.find((a) => a.self); if (me) me.responseStatus = i.responseStatus; return e; },
    update_event: (i) => { const e = events.find((x) => x.id === i.eventId); if (i.description !== undefined) e.description = i.description; if (i.location !== undefined) e.location = i.location; if (i.startTime) { e.start = i.allDay ? { date: i.startTime.slice(0, 10) } : { dateTime: i.startTime + "+01:00" }; e.end = i.allDay ? { date: i.endTime.slice(0, 10) } : { dateTime: i.endTime + "+01:00" }; } if (i.summary) e.summary = i.summary; if (i.recurrenceData) e.recurrence = i.recurrenceData; return e; },
    delete_event: (i) => { const k = events.findIndex((x) => x.id === i.eventId); events.splice(k, 1); return {}; },
  };
  const watchers = new Set();
  // Speicher (db) als Attrappe im localStorage, mit zwei Aufgaben im alten Format für den Umzug
  const DBK = "mockdb", clone = (o) => JSON.parse(JSON.stringify(o));
  const PLB = "data/users/pruefer/planer";
  const store = JSON.parse(localStorage.getItem(DBK) || "null") || { docs: {
    [PLB]: { lists: [{ id: "eingang", name: "Eingang" }], frames: [] },
    [PLB + "/tasks/talt1"]: { title: "Steuer prüfen", list: "eingang", due: day(0), durMin: 30, prio: 3, done: false, createdAt: Date.now() - 864e5, note: "Belege sammeln" },
    [PLB + "/tasks/talt2"]: { title: "Rechnung schreiben", list: "eingang", durMin: 45, prio: 2, done: false, createdAt: Date.now() - 2 * 864e5 },
  } };
  const subs = new Set();
  const persist = () => localStorage.setItem(DBK, JSON.stringify(store));
  const fire = () => { for (const f of subs) setTimeout(f, 0); };
  const listen = (f) => { subs.add(f); setTimeout(f, 20); return () => subs.delete(f); };
  const md = { fromCache: false, hasPendingWrites: false };
  // Langsamer Speicher (window.__mockDbHalte: [Pfad eines Dokuments]): der bestätigte Stand kommt erst nach
  // window.__mockDbFrei(). window.__mockDbCache: {Pfad: Daten} liefert vorher einen alten Stand mit fromCache true.
  const halte = new Set(window.__mockDbHalte || []), gehalten = [];
  window.__mockDbFrei = () => { halte.clear(); for (const f of gehalten.splice(0)) f(); };
  // Störung beim Schreiben (window.__mockDbStoerung: (art, pfad) => Fehlercode oder null)
  const stoer = (art, path) => { const code = window.__mockDbStoerung?.(art, path); if (code) throw { code }; };
  const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const misch = (a, b) => { const o = { ...a }; for (const [x, v] of Object.entries(b)) o[x] = istObj(v) && istObj(o[x]) ? misch(o[x], v) : v; return o; };
  const docRef = (path) => ({
    onSnapshot: (cb, err) => {
      if (window.__metaFehler && path === PLB) { setTimeout(() => err?.({ code: "unavailable" }), 20); return () => {}; } // Pläne nicht erreichbar
      const send = () => cb({ exists: path in store.docs, data: () => clone(store.docs[path]), metadata: md });
      if (!halte.has(path)) return listen(send);
      const alt = window.__mockDbCache?.[path];
      let aus = null, ab = false, frei = false;
      if (alt !== undefined) setTimeout(() => { if (!ab && !frei) cb({ exists: alt !== null, data: () => clone(alt), metadata: { fromCache: true, hasPendingWrites: false } }); }, 20);
      gehalten.push(() => { frei = true; if (!ab) aus = listen(send); });
      return () => { ab = true; aus?.(); };
    },
    async get() { return { exists: path in store.docs, data: () => clone(store.docs[path]), metadata: md }; },
    async set(v) { await new Promise((r) => setTimeout(r, 10)); stoer("set", path); store.docs[path] = clone(v); persist(); fire(); },
    // wie bei claude.ai: braucht das Dokument, mischt Objekte, ersetzt Listen
    ...(window.__mockDbOhneUpdate ? {} : { async update(v) { await new Promise((r) => setTimeout(r, 10)); stoer("update", path); if (!(path in store.docs)) throw { code: "invalid_argument" }; store.docs[path] = misch(store.docs[path], clone(v)); persist(); fire(); } }),
    async delete() { stoer("delete", path); delete store.docs[path]; persist(); fire(); },
    collection: (name) => colRef(path + "/" + name),
  });
  const colRef = (path) => ({
    doc: (id) => docRef(path + "/" + id),
    onSnapshot: (cb) => listen(() => cb({ docs: Object.keys(store.docs).filter((k) => k.startsWith(path + "/") && !k.slice(path.length + 1).includes("/")).map((k) => ({ id: k.slice(path.length + 1), data: () => clone(store.docs[k]) })), metadata: md })),
  });
  window.__db = store;
  // Ausgedachte Mails (keine echten Daten)
  const ICH = "ich@beispiel.example";
  const MAILS = [
    { id: "g1", from: "Lena Probe <lena@werkstatt.example>", subject: "Termin für die Montage", text: "Hallo,\n\nkönnen wir die Montage am 18.12.2026 um 08:30 machen?\n\nLena", t: Date.now() - 2 * 3600e3, labels: ["INBOX", "UNREAD", "Label_1"] },
    { id: "g2", from: "Newsletter Bohne <news@bohne.example>", subject: "Neue Sorten im Dezember", text: "Jetzt probieren.", t: Date.now() - 30 * 3600e3, labels: ["INBOX"] },
  ];
  const gmsg = (m, full) => ({ id: m.id + "m", threadId: m.id, sender: m.from.match(/<(.+)>/)[1], toRecipients: [ICH], ccRecipients: [], addressDisplayNames: [{ displayName: m.from.split(" <")[0], emailAddress: m.from.match(/<(.+)>/)[1] }], labelIds: m.labels, viewUrl: "https://mail.google.com/mail/u/0/#inbox/" + m.id, date: new Date(m.t).toISOString(), internalDate: String(m.t), subject: m.subject, snippet: m.text.slice(0, 80), ...(full ? { plaintextBody: m.text, ...(m.id === "g1" ? { attachments: [{ id: "a1", filename: "Angebot.pdf", mimeType: "application/pdf", partId: "1" }] } : {}) } : {}) });
  // Planer-Postfach (window.__mockPostfach: [{betreff, text, von?, an?}]): eigene Verläufe im Label „Planer/Eingang“,
  // Aufrufe dafür landen in window.__postfach statt in window.__writes.
  // window.__mockPostfachSperre = {trash_thread: "approval_required"}: dieses Werkzeug lehnt mit dem Code ab.
  const PF = (window.__mockPostfach || []).map((m, i) => ({ id: "pf" + (i + 1), labels: ["Label_PE"], trash: false, ...m }));
  window.__postfachLege = (m) => { PF.push({ id: "pf" + (PF.length + 1), labels: ["Label_PE"], trash: false, ...m }); return PF[PF.length - 1].id; }; // später eine weitere Mail einlegen
  const pfLabels = [{ labelId: "Label_PE", labelType: "USER", name: "Planer/Eingang" }];
  const pfLog = (window.__postfach = []);
  const pfCall = (tool, input) => (tool === "search_threads" && /label:planer-eingang/.test(input?.query || "")) || (input?.threadId && PF.some((t) => t.id === input.threadId)) || tool === "create_label";
  const pfName = (id) => pfLabels.find((l) => l.labelId === id)?.name;
  const gmail = {
    search_threads: (i) => /label:planer-eingang/.test(i?.query || "")
      ? { threads: PF.filter((t) => !t.trash && !t.labels.some((l) => pfName(l) === "Planer/Fehler")).map((t) => ({ id: t.id })) }
      : ({ threads: MAILS.map((m) => ({ id: m.id, messageCount: 1, messages: [gmsg(m, false)] })), resultCountEstimate: String(MAILS.length) }),
    get_thread: (i) => { const p = PF.find((t) => t.id === i.threadId); if (p) return { id: p.id, messageCount: 1, messages: [{ id: p.id + "m", threadId: p.id, sender: p.von ?? ICH, toRecipients: p.an ?? [ICH], subject: p.betreff, plaintextBody: p.text, internalDate: String(Date.now()), labelIds: ["SENT", ...p.labels] }] };
      const m = MAILS.find((x) => x.id === i.threadId); return { id: m.id, messageCount: 1, messages: [gmsg(m, true)], viewUrl: "https://mail.google.com/mail/u/0/#inbox/" + m.id }; },
    get_message: (i) => {
      const m = MAILS.find((x) => x.id + "m" === i.messageId);
      if (i.messageFormat !== "RAW") return gmsg(m, true);
      const N = "\r\n";
      const mime = ["MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="b"', "", "--b", "Content-Type: text/plain", "", "Text", "--b",
        'Content-Type: application/pdf; name="Angebot.pdf"', 'Content-Disposition: attachment; filename="Angebot.pdf"', "Content-Transfer-Encoding: base64", "", btoa("%PDF-ausgedacht"), "--b--", ""].join(N);
      return { id: m.id + "m", raw: btoa(mime).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") };
    },
    list_labels: () => ({ labels: [{ labelId: "INBOX", labelType: "SYSTEM", name: "INBOX" }, ...["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_UPDATES"].map((id) => ({ labelId: id, labelType: "SYSTEM", name: id, threadsTotal: 3, threadsUnread: 1 })), { labelId: "Label_1", labelType: "USER", name: "Bewerbung", color: { backgroundColor: "#a479e2", textColor: "#ffffff" } }, ...(PF.length ? pfLabels : [])] }),
    list_drafts: () => ({}), send_message: () => ({ id: "gesendet1" }),
    label_thread: (i) => { const p = PF.find((t) => t.id === i.threadId); if (p) p.labels.push(...i.labelIds); return {}; }, unlabel_thread: () => ({}),
    trash_thread: (i) => { const p = PF.find((t) => t.id === i.threadId); if (p) p.trash = true; return {}; },
    create_label: (i) => { const l = { labelId: "Label_PF" + pfLabels.length, labelType: "USER", name: i.displayName }; pfLabels.push(l); return l; },
  };
  const mcp = {
    async callTool(server, tool, input) {
      (server === "Gmail" && pfCall(tool, input) ? pfLog : log).push({ server, tool, input }); await new Promise((r) => setTimeout(r, 50));
      if (server === "Gmail") { const f = gmail[tool], nein = pfCall(tool, input) && window.__mockPostfachSperre?.[tool]; if (nein) throw { code: nein, message: tool }; if (!f) throw { code: "not_in_manifest", message: tool }; return answer(f(input || {})); }
      if (!tools[tool]) throw { code: "not_in_manifest", message: tool };
      // Störung (window.__mockGoogle: (tool, input) => {code, trotzdem} oder null); trotzdem: Google führt es aus, nur die Antwort fehlt
      const st = window.__mockGoogle?.(tool, input);
      if (st && !st.trotzdem) throw { code: st.code, message: tool };
      const erg = tools[tool](input || {});
      if (st) throw { code: st.code, message: tool };
      return answer(erg);
    },
    watchTool(server, tool, input, handler) {
      const src = server === "Gmail" ? gmail : tools;
      const w = { tool, input, handler, src }; watchers.add(w);
      setTimeout(() => handler({ type: "data", result: answer(src[tool](input)) }), 30);
      return () => watchers.delete(w);
    },
    async invalidate() { for (const w of watchers) w.handler({ type: "data", result: answer(w.src[w.tool](w.input)) }); },
  };
  const desk = { install: { state: async () => "available", request: async () => "installed" } };
  // Datei speichern (downloads): merkt sich Name und Inhalt in window.__downloads
  const dls = (window.__downloads = []);
  const downloads = { async save({ filename, data }) { dls.push({ filename, text: await data.text() }); } };
  const caps = { mcp, desktop: desk, db: { doc: docRef }, user: { id: async () => "pruefer" }, downloads };
  window.claude = { use: async (name) => caps[name] ?? null };
})();
