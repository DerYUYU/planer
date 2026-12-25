// Nur für die Aufnahmen der README (tests/showcase.mjs): ersetzt window.claude durch eine
// Attrappe mit ausgedachten, aufgeräumten Beispieldaten. Alle Personen, Adressen und
// Inhalte sind erfunden; Mails nur unter example.org. Wird nicht veröffentlicht.
// Die Uhr steht fest auf Mittwoch, 9. Dezember 2026, 11:40 Uhr (Berlin) und läuft von dort weiter.
(() => {
  // ---------- Feste Uhrzeit ----------
  const ZIEL = Date.parse("2026-12-09T11:40:00+01:00");
  const RealDate = Date, OFF = ZIEL - RealDate.now();
  class FesteZeit extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + OFF); }
    static now() { return RealDate.now() + OFF; }
  }
  window.Date = FesteZeit;

  // Anzeige: dunkel, Violett, Woche, Meine Aufgaben als Board; Mail- und Board-Zustand frisch
  localStorage.clear();
  localStorage.setItem("planer.v1", JSON.stringify({ theme: "dunkel", accent: "violett", view: "woche", area: "kalender", mineView: "board", ...(window.__mockMorgen ? {} : { morgenAm: "2026-12-09" }) }));

  const pad = (n) => String(n).padStart(2, "0");
  const MO = Date.UTC(2026, 11, 7); // Montag der Woche
  const day = (i) => new RealDate(MO + i * 864e5).toISOString().slice(0, 10);
  const iso = (i, h, m = 0) => `${day(i)}T${pad(h)}:${pad(m)}:00+01:00`;
  const ms = (i, h, m = 0) => Date.parse(iso(i, h, m));
  const NOW = ZIEL;

  // ---------- Kalender ----------
  const ICH = "mara@example.org";
  const cals = [
    { id: ICH, summary: "Mara Lindqvist", timeZone: "Europe/Berlin", primary: true },
    { id: "c_arbeit7f3@group.calendar.google.com", summary: "Arbeit", timeZone: "Europe/Berlin" },
  ];
  const [P, A] = cals.map((c) => c.id);
  let n = 0;
  const ev = (cal, summary, s, e, extra = {}) => ({ cal, id: "e" + (++n), summary, start: s.length > 10 ? { dateTime: s } : { date: s }, end: e.length > 10 ? { dateTime: e } : { date: e },
    organizer: { self: true }, htmlLink: "https://calendar.google.com/", status: "confirmed", ...extra });
  const events = [
    // Montag
    ev(P, "Laufen am Fluss", iso(0, 7, 15), iso(0, 8, 15)),
    ev(A, "Wochenstart Team", iso(0, 9), iso(0, 9, 45), { attendees: [{ email: ICH, self: true, responseStatus: "accepted" }, { email: "kai@example.org" }, { email: "nora@example.org" }] }),
    ev(P, "Mittag mit Jonas", iso(0, 12, 30), iso(0, 13, 30), { location: "Mensa am Campus" }),
    ev(A, "Sprint-Planung Relaunch", iso(0, 14), iso(0, 15, 30)),
    // Dienstag
    ev(P, "Kolloquium Informatik", iso(1, 10), iso(1, 11, 30), { location: "Raum 2.14" }),
    ev(P, "Krafttraining", iso(1, 12, 30), iso(1, 13, 30)),
    ev(A, "Design-Review Startseite", iso(1, 14), iso(1, 15)),
    // Mittwoch (heute)
    ev(P, "Yoga", iso(2, 7, 15), iso(2, 8)),
    ev(A, "Stand-up", iso(2, 9), iso(2, 9, 30)),
    ev(P, "Sprechstunde Betreuung", iso(2, 9, 45), iso(2, 10, 30), { location: "Institut, Raum 3.07" }),
    ev(P, "Mittagspause", iso(2, 12, 45), iso(2, 13, 30)),
    ev(A, "Abstimmung Texte", iso(2, 16), iso(2, 16, 45)),
    // Donnerstag
    ev(P, "Laufen am Fluss", iso(3, 7, 15), iso(3, 8)),
    ev(A, "Kunden-Call Relaunch", iso(3, 11, 30), iso(3, 12, 30), { attendees: [{ email: ICH, self: true, responseStatus: "accepted" }, { email: "kunde@example.org" }] }),
    ev(P, "Buchclub", iso(3, 18), iso(3, 19, 30), { location: "Café am Markt" }),
    ev(P, "Geburtstag Lea", day(3), day(4)),
    // Freitag
    ev(A, "Stand-up", iso(4, 9), iso(4, 9, 30)),
    ev(P, "Krafttraining", iso(4, 12, 30), iso(4, 13, 30)),
    ev(A, "Sprint-Retro", iso(4, 15), iso(4, 16)),
    // Wochenende
    ev(P, "Möbel abholen", iso(5, 10), iso(5, 12), { location: "Lager Nord" }),
    ev(P, "Kaffee mit Lea", iso(5, 15), iso(5, 16, 30)),
    ev(P, "Langer Lauf", iso(6, 9), iso(6, 10, 30)),
    ev(P, "Umzug: Kartons packen", day(5), day(7)),
  ];

  // ---------- Planer ----------
  const PL = "data/users/mara/planer";
  const plans = [
    { id: "ma", name: "Masterarbeit", color: "#a78bfa", createdAt: ms(-40, 9), weekGoal: { kind: "stunden", value: 12 },
      buckets: [{ id: "ma-r", name: "Recherche" }, { id: "ma-s", name: "Schreiben" }, { id: "ma-u", name: "Überarbeiten" }, { id: "ma-e", name: "Erledigt" }],
      labels: { 5: "Kapitel", 4: "Literatur", 13: "Betreuung" } },
    { id: "web", name: "Website-Relaunch", color: "#3e8ee8", createdAt: ms(-30, 9), weekGoal: { kind: "anzahl", value: 6 },
      buckets: [{ id: "web-b", name: "Backlog" }, { id: "web-i", name: "In Arbeit" }, { id: "web-r", name: "Review" }, { id: "web-e", name: "Erledigt" }],
      labels: { 4: "Frontend", 7: "Design", 13: "Inhalt" } },
    { id: "fit", name: "Fitness", color: "#46a758", createdAt: ms(-60, 9), weekGoal: { kind: "anzahl", value: 4 },
      buckets: [{ id: "fit-p", name: "Geplant" }, { id: "fit-r", name: "Routine" }, { id: "fit-e", name: "Erledigt" }],
      labels: { 3: "Laufen", 1: "Kraft", 8: "Beweglichkeit" } },
    { id: "umz", name: "Umzug", color: "#f08a24", createdAt: ms(-20, 9),
      buckets: [{ id: "umz-t", name: "Zu erledigen" }, { id: "umz-w", name: "Wartet auf Antwort" }, { id: "umz-e", name: "Erledigt" }],
      labels: { 13: "Behörde", 4: "Wohnung" } },
    { id: "les", name: "Lesen", color: "#e2b93b", createdAt: ms(-90, 9),
      buckets: [{ id: "les-s", name: "Stapel" }, { id: "les-g", name: "Lese gerade" }, { id: "les-e", name: "Gelesen" }],
      labels: { 2: "Buchclub", 5: "Fachbuch" } },
  ];
  const docs = { [PL]: { schema: 2, plans, frames: [], lists: [], settings: {} } };
  let ord = 0, ck = 0;
  const list = (items) => items.map((x) => ({ id: "ck" + (++ck), text: x.replace(/^\+ /, ""), done: x.startsWith("+ ") }));
  const card = (id, plan, bucket, title, o = {}) => {
    const done = o.progress === 2;
    docs[`${PL}/tasks/${id}`] = { title, plan, bucket, order: (++ord) * 1024, progress: 0, prio: 2, done, labels: [], checklist: [], links: [], comments: [],
      createdAt: ms(-10, 9) + ord * 6e5, note: "", ...o, ...(o.checklist ? { checklist: list(o.checklist) } : {}) };
  };
  const block = (cardId, i, h1, m1, h2, m2) => {
    const e = ev(P, docs[`${PL}/tasks/${cardId}`].title, iso(i, h1, m1), iso(i, h2, m2), { description: `Zeitblock aus dem Planer [planer:${cardId}]`, colorId: "2" });
    events.push(e);
    docs[`${PL}/tasks/${cardId}`].block = { calId: P, eventId: e.id, startMs: ms(i, h1, m1), endMs: ms(i, h2, m2), at: ms(i - 1, 18) };
  };
  const log = (...r) => r.map(([i, h1, m1, h2, m2]) => ({ start: ms(i, h1, m1), end: ms(i, h2, m2) }));

  // Masterarbeit
  card("mast1", "ma", "ma-s", "Kapitel 3: Methodik schreiben", { progress: 1, prio: 3, due: day(2), durMin: 90, labels: [5], showChecklist: true,
    note: "Aufbau wie im Exposé, Interviews als Hauptquelle. Abschnitt 3.4 nach der Sprechstunde anpassen.",
    checklist: ["+ Forschungsdesign", "+ Auswahl der Interviews", "+ Leitfaden beschreiben", "Auswertung nach Kategorien", "Grenzen der Methode"],
    timeLog: log([0, 10, 0, 12, 0], [1, 8, 0, 9, 30], [2, 10, 40, 11, 5]), runningSince: NOW - 34 * 6e4 });
  card("mast2", "ma", "ma-r", "Interviews transkribieren", { progress: 1, prio: 3, due: day(1), durMin: 60, labels: [4], showChecklist: true,
    checklist: ["+ Interview 1", "+ Interview 2", "+ Interview 3", "+ Interview 4", "Interview 5", "Interview 6"], timeLog: log([0, 16, 0, 17, 30]) });
  card("mast3", "ma", "ma-r", "Literaturliste aktualisieren", { prio: 1, due: day(4), durMin: 30, labels: [4] });
  card("mast4", "ma", "ma-s", "Ergebnisse auswerten", { prio: 3, due: day(3), durMin: 120, labels: [5], checklist: ["Kategorien zählen", "Zitate auswählen", "Tabelle 4.1"] });
  card("mast5", "ma", "ma-u", "Feedback der Betreuung einarbeiten", { prio: 4, due: day(4), durMin: 120, labels: [13], checklist: ["+ Anmerkungen sortieren", "Kapitel 2 kürzen", "Begriffe vereinheitlichen"] });
  card("mast6", "ma", "ma-u", "Abbildungen vereinheitlichen", { prio: 1, due: day(11), durMin: 45 });
  card("mast10", "ma", "ma-s", "Kapitel 4: Diskussion gliedern", { prio: 2, durMin: 60, labels: [5] });
  card("mast7", "ma", "ma-e", "Exposé final abgeben", { progress: 2, prio: 4, due: day(0), doneAt: ms(0, 15, 40), spentMin: 50, labels: [13] });
  card("mast8", "ma", "ma-e", "Forschungsfrage schärfen", { progress: 2, prio: 3, doneAt: ms(-3, 11), spentMin: 90 });
  card("mast9", "ma", "ma-e", "Zitierstil festlegen", { progress: 2, prio: 1, doneAt: ms(-5, 14), spentMin: 20, labels: [4] });
  block("mast1", 2, 10, 45, 12, 30);
  block("mast4", 3, 9, 0, 11, 0);
  block("mast5", 4, 10, 0, 12, 0);
  block("mast2", 0, 16, 0, 17, 30);

  // Website-Relaunch
  card("web1", "web", "web-i", "Navigation umsetzen", { progress: 1, prio: 3, due: day(2), durMin: 90, labels: [4], showChecklist: true,
    checklist: ["+ Menüstruktur", "+ Mobile Ansicht", "Tastaturbedienung", "Aktiven Punkt markieren"] });
  card("web5", "web", "web-i", "Kontaktformular barrierefrei machen", { progress: 1, prio: 4, due: day(1), durMin: 60, labels: [4], checklist: ["+ Labels an allen Feldern", "Fehlermeldungen vorlesen", "Fokus nach dem Senden"] });
  card("web2", "web", "web-r", "Startseite: Hero-Bereich", { progress: 1, prio: 2, due: day(3), durMin: 45, labels: [7] });
  card("web10", "web", "web-r", "Weiterleitungen alter URLs", { progress: 1, prio: 3, due: day(4), durMin: 30, labels: [4] });
  card("web3", "web", "web-b", "Bilder komprimieren und als WebP ausliefern", { prio: 2, due: day(5), durMin: 60, labels: [4] });
  card("web4", "web", "web-b", "Texte für „Über uns“", { prio: 1, due: day(9), durMin: 90, labels: [13], checklist: ["Entwurf", "Abstimmung", "Korrektur"] });
  card("web6", "web", "web-b", "Ladezeiten vorher und nachher vergleichen", { prio: 1, durMin: 30 });
  card("web7", "web", "web-e", "Farbpalette abstimmen", { progress: 2, prio: 2, doneAt: ms(0, 11, 20), spentMin: 45, labels: [7] });
  card("web8", "web", "web-e", "Seitenstruktur festlegen", { progress: 2, prio: 3, doneAt: ms(1, 16, 10), spentMin: 60, labels: [13] });
  card("web9", "web", "web-e", "Testumgebung einrichten", { progress: 2, prio: 2, doneAt: ms(1, 17, 30), spentMin: 40, labels: [4] });
  block("web1", 2, 14, 0, 15, 30);
  block("web2", 3, 14, 0, 14, 45);

  // Fitness
  card("fit1", "fit", "fit-e", "Laufen 5 km", { progress: 2, doneAt: ms(0, 8, 15), labels: [3] });
  card("fit2", "fit", "fit-e", "Krafttraining Oberkörper", { progress: 2, doneAt: ms(1, 13, 30), labels: [1] });
  card("fit3", "fit", "fit-e", "Yoga am Morgen", { progress: 2, doneAt: ms(2, 8, 0), labels: [8] });
  card("fit4", "fit", "fit-p", "Laufen 8 km", { prio: 2, due: day(3), durMin: 45, labels: [3] });
  card("fit5", "fit", "fit-p", "Krafttraining Beine", { prio: 2, due: day(4), durMin: 60, labels: [1] });
  card("fit6", "fit", "fit-p", "Langer Lauf 12 km", { prio: 1, due: day(6), durMin: 90, labels: [3] });
  card("fit7", "fit", "fit-r", "Dehnen nach dem Schreibtag", { prio: 1, durMin: 15, labels: [8], myDay: day(2) });
  card("fit8", "fit", "fit-r", "Trainingsplan für Januar", { prio: 2, due: day(13), durMin: 30, checklist: ["Ziele festlegen", "Laufwochen eintragen"] });

  // Umzug
  card("umz4", "umz", "umz-t", "Internet für die neue Wohnung bestellen", { prio: 4, due: day(2), durMin: 20, labels: [4] });
  card("umz1", "umz", "umz-w", "Umzugsfirma bestätigen", { progress: 1, prio: 3, due: day(3), durMin: 15, checklist: ["+ Drei Angebote", "+ Angebot gewählt", "Termin 19.12. bestätigen"] });
  card("umz2", "umz", "umz-t", "Kartons packen: Bücher", { prio: 2, due: day(5), durMin: 120, checklist: ["+ Regal Flur", "Regal Wohnzimmer", "Schreibtisch", "Beschriften"] });
  card("umz3", "umz", "umz-t", "Nachsendeauftrag stellen", { prio: 2, due: day(8), durMin: 15, labels: [13] });
  card("umz5", "umz", "umz-t", "Wohnungsübergabe vorbereiten", { prio: 3, due: day(11), durMin: 60, labels: [4], checklist: ["Zählerstände notieren", "Löcher spachteln", "Schlüssel zählen"] });
  card("umz6", "umz", "umz-t", "Ummelden beim Bürgeramt", { prio: 2, due: day(16), durMin: 45, labels: [13] });
  card("umz7", "umz", "umz-e", "Kartons besorgen", { progress: 2, doneAt: ms(-2, 17) });
  card("umz8", "umz", "umz-e", "Mietvertrag unterschreiben", { progress: 2, prio: 4, doneAt: ms(-6, 12) });

  // Lesen
  card("les1", "les", "les-g", "Buchclub: Kapitel 6 bis 9", { progress: 1, prio: 2, due: day(3), durMin: 60, labels: [2] });
  card("les2", "les", "les-g", "Methodenbuch Interviews, Teil 2", { progress: 1, prio: 2, due: day(8), durMin: 45, labels: [5] });
  card("les3", "les", "les-s", "Essays über Stadtplanung", { prio: 1, labels: [] });
  card("les4", "les", "les-s", "Sachbuch über Schlaf", { prio: 1 });
  card("les5", "les", "les-e", "Roman für die Bahnfahrt", { progress: 2, doneAt: ms(-1, 21) });
  card("les6", "les", "les-e", "Kurzgeschichten, Band 1", { progress: 2, doneAt: ms(-8, 20) });

  // ---------- Speicher (db) ----------
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const store = { docs };
  const subs = new Set();
  const fire = () => { for (const f of subs) setTimeout(f, 0); };
  const listen = (f) => { subs.add(f); setTimeout(f, 20); return () => subs.delete(f); };
  const md = { fromCache: false, hasPendingWrites: false };
  const docRef = (path) => ({
    onSnapshot: (cb) => listen(() => cb({ exists: path in store.docs, data: () => clone(store.docs[path]), metadata: md })),
    async set(v) { store.docs[path] = clone(v); fire(); },
    async delete() { delete store.docs[path]; fire(); },
    collection: (name) => colRef(path + "/" + name),
  });
  const colRef = (path) => ({
    doc: (id) => docRef(path + "/" + id),
    onSnapshot: (cb) => listen(() => cb({ docs: Object.keys(store.docs).filter((k) => k.startsWith(path + "/") && !k.slice(path.length + 1).includes("/")).map((k) => ({ id: k.slice(path.length + 1), data: () => clone(store.docs[k]) })), metadata: md })),
  });
  window.__db = store;

  // ---------- Mail ----------
  const LABELS = [
    { labelId: "Label_ma", name: "Masterarbeit", color: { backgroundColor: "#a479e2", textColor: "#ffffff" } },
    { labelId: "Label_web", name: "Arbeit", color: { backgroundColor: "#4a86e8", textColor: "#ffffff" } },
    { labelId: "Label_umz", name: "Umzug", color: { backgroundColor: "#ffad47", textColor: "#ffffff" } },
    { labelId: "Label_re", name: "Rechnungen", color: { backgroundColor: "#16a766", textColor: "#ffffff" } },
  ];
  const h = 3600e3;
  const M = (id, from, subject, text, ago, labels) => ({ id, from, subject, text, t: NOW - ago, labels: ["INBOX", ...labels] });
  const MAILS = [
    M("t1", "Dr. Ines Halvorsen <ines.halvorsen@example.org>", "Rückmeldung zu Kapitel 3", "Hallo Mara,\n\ndanke für den Entwurf. Die Auswahl der Interviews ist gut begründet; bei 3.4 würde ich die Grenzen der Methode deutlicher machen. Lass uns das am Freitag kurz besprechen.\n\nViele Grüße\nInes", 0.4 * h, ["UNREAD", "Label_ma"]),
    M("t2", "Kai Okafor <kai@example.org>", "Navigation: zwei Varianten zum Anschauen", "Hi Mara, ich habe zwei Varianten für das mobile Menü gebaut, Links im Ticket. Welche gefällt dir besser?", 1.3 * h, ["UNREAD", "Label_web"]),
    M("t3", "Hausverwaltung Ahornweg <verwaltung@example.org>", "Übergabetermin für Ihre Wohnung", "Guten Tag Frau Lindqvist,\n\nwir schlagen für die Übergabe den 18.12. um 10:00 Uhr vor. Bitte bestätigen Sie kurz.\n\nMit freundlichen Grüßen", 3.2 * h, ["UNREAD", "Label_umz"]),
    M("t4", "Nora Weiland <nora@example.org>", "Texte für „Über uns“ – erster Entwurf", "Anbei der erste Entwurf. Ich bin gespannt, was du denkst!", 5 * h, ["Label_web"]),
    M("t5", "Jonas Brandt <jonas@example.org>", "Montag wieder Mensa?", "Gleiche Zeit wie diese Woche? Ich bring die Bücher mit, die du ausleihen wolltest.", 20 * h, []),
    M("t6", "Lea Sommer <lea@example.org>", "Buchclub Donnerstag", "Wir lesen bis Kapitel 9. Ich reserviere den Tisch am Fenster, 18 Uhr.", 23 * h, []),
    M("t7", "Umzüge Mitte <angebot@example.org>", "Ihr Angebot für den 19. Dezember", "Vielen Dank für Ihre Anfrage. Im Anhang finden Sie unser Angebot für zwei Personen und einen Transporter.", 27 * h, ["Label_umz"]),
    M("t8", "Laufgruppe am Fluss <laufen@example.org>", "Sonntag 9 Uhr: langer Lauf", "Treffpunkt wie immer an der Brücke. Tempo locker, 12 km.", 30 * h, []),
    M("t9", "Stadtwerke <kundenservice@example.org>", "Ihre Abschlussrechnung", "Ihre Abschlussrechnung für die alte Wohnung steht im Kundenportal bereit.", 44 * h, ["Label_re", "CATEGORY_UPDATES"]),
    M("t10", "Universitätsbibliothek <bibliothek@example.org>", "Leihfrist endet am 14.12.", "Zwei Medien sind bald fällig. Sie können sie online verlängern.", 50 * h, ["CATEGORY_UPDATES"]),
    M("t11", "Fachschaft Informatik <fachschaft@example.org>", "Kolloquium: Programm im Dezember", "Die Vorträge im Dezember stehen fest, alle Termine im Anhang.", 70 * h, ["CATEGORY_UPDATES"]),
    M("t12", "Buchhandlung am Eck <news@example.org>", "Neuerscheinungen im Dezember", "Unsere Empfehlungen für die Feiertage.", 80 * h, ["CATEGORY_PROMOTIONS"]),
    M("t13", "Webspace Hosting <rechnung@example.org>", "Rechnung Dezember", "Ihre Rechnung für Dezember ist da.", 96 * h, ["Label_re", "CATEGORY_UPDATES"]),
  ];
  const addr = (f) => f.match(/<(.+)>/)[1], name = (f) => f.split(" <")[0];
  const gmsg = (m, full) => ({ id: m.id + "m", threadId: m.id, sender: addr(m.from), toRecipients: [ICH], ccRecipients: [], addressDisplayNames: [{ displayName: name(m.from), emailAddress: addr(m.from) }, { displayName: "Mara Lindqvist", emailAddress: ICH }],
    labelIds: m.labels, viewUrl: "https://mail.google.com/mail/u/0/#inbox/" + m.id, date: new RealDate(m.t).toISOString(), internalDate: String(m.t), subject: m.subject, snippet: m.text.replace(/\s+/g, " ").slice(0, 120),
    ...(full ? { plaintextBody: m.text } : {}) });
  // Kleine Suche: in:inbox, category:x, -category:x, is:unread, label:"x"; alles andere leer
  const match = (m, q) => {
    q = String(q || "");
    if (/in:(sent|drafts|trash|spam)|is:starred|has:attachment/.test(q)) return false;
    for (const [, neg, c] of q.matchAll(/(-?)category:(\w+)/g)) { const has = m.labels.includes("CATEGORY_" + c.toUpperCase()); if (neg ? has : !has) return false; }
    if (/is:unread/.test(q) && !m.labels.includes("UNREAD")) return false;
    const lb = q.match(/label:"([^"]+)"/); if (lb && !m.labels.includes(LABELS.find((l) => l.name === lb[1])?.labelId)) return false;
    return true;
  };
  const gmail = {
    search_threads: (i) => { const list = MAILS.filter((m) => match(m, i.query)); return { threads: list.map((m) => ({ id: m.id, messageCount: 1, messages: [gmsg(m, false)] })), resultCountEstimate: String(list.length) }; },
    get_thread: (i) => { const m = MAILS.find((x) => x.id === i.threadId); return { id: m.id, messageCount: 1, messages: [gmsg(m, true)], viewUrl: "https://mail.google.com/mail/u/0/#inbox/" + m.id }; },
    get_message: (i) => gmsg(MAILS.find((x) => x.id + "m" === i.messageId), true),
    list_labels: () => ({ labels: [{ labelId: "INBOX", labelType: "SYSTEM", name: "INBOX" },
      ...["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_UPDATES"].map((id) => ({ labelId: id, labelType: "SYSTEM", name: id, threadsTotal: MAILS.filter((m) => m.labels.includes(id)).length, threadsUnread: 0 })),
      ...LABELS.map((l) => ({ ...l, labelType: "USER" }))] }),
    list_drafts: () => ({}),
    label_thread: () => ({}), unlabel_thread: () => ({}),
  };

  // ---------- Verbindungen ----------
  const answer = (payload) => ({ content: [{ type: "text", text: JSON.stringify(payload) }], payload });
  const tools = {
    list_calendars: () => ({ calendars: cals }),
    list_events: (i) => ({ accessRole: "owner", events: events.filter((e) => e.cal === i.calendarId && (e.start.dateTime || e.start.date) < i.endTime && (e.end.dateTime || e.end.date) > i.startTime) }),
    get_event: (i) => ({ event: events.find((x) => x.id === i.eventId) }),
    create_event: (i) => { // für tests/demo-gif.mjs: neue Termine bleiben nach dem Neuladen sichtbar
      const t = (x) => (i.allDay ? x.slice(0, 10) : x + "+01:00");
      events.push(ev(i.calendarId, i.summary, t(i.startTime), t(i.endTime))); return i;
    }, update_event: (i) => i, delete_event: () => ({}), respond_to_event: () => ({}),
  };
  const watchers = new Set();
  const mcp = {
    async callTool(server, tool, input) {
      await new Promise((r) => setTimeout(r, 20));
      const src = server === "Gmail" ? gmail : tools;
      if (!src[tool]) throw { code: "not_in_manifest", message: tool };
      return answer(src[tool](input || {}));
    },
    watchTool(server, tool, input, handler) {
      const src = server === "Gmail" ? gmail : tools;
      const w = { tool, input, handler, src }; watchers.add(w);
      setTimeout(() => handler({ type: "data", result: answer(src[tool](input)) }), 20);
      return () => watchers.delete(w);
    },
    async invalidate() { for (const w of watchers) w.handler({ type: "data", result: answer(w.src[w.tool](w.input)) }); },
  };
  const desk = { install: { state: async () => "installed", request: async () => "installed" } };
  const caps = { mcp, desktop: desk, db: { doc: docRef }, user: { id: async () => "mara" } };
  window.claude = { use: async (nm) => caps[nm] ?? null };
})();
