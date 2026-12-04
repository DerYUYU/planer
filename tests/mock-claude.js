// Nur für lokale Prüfungen: ersetzt window.claude durch eine Attrappe mit
// ausgedachten Kalendern und Terminen. Wird nicht veröffentlicht.
(() => {
  if (location.search.includes("hell")) document.documentElement.dataset.theme = "light";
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
  const mcp = {
    async callTool(server, tool, input) { log.push({ tool, input }); await new Promise((r) => setTimeout(r, 50)); return answer(tools[tool](input || {})); },
    watchTool(server, tool, input, handler) { const w = { tool, input, handler }; watchers.add(w); setTimeout(() => handler({ type: "data", result: answer(tools[tool](input)) }), 30); return () => watchers.delete(w); },
    async invalidate() { for (const w of watchers) w.handler({ type: "data", result: answer(tools[w.tool](w.input)) }); },
  };
  window.claude = { use: async (name) => (name === "mcp" ? mcp : name === "desktop" ? { install: { state: async () => "available", request: async () => "installed" } } : null) };
})();
