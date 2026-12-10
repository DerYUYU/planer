// Tests für die Mail-Logik. Alle Daten sind ausgedacht.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../logik.js";

const ME = new Set(["ich@beispiel.de"]);
const msg = (o) => L.normMessage({ id: "m1", threadId: "t1", sender: "anna@firma.example", toRecipients: ["ich@beispiel.de", "bob@firma.example"], ccRecipients: ["carla@firma.example", "ich@beispiel.de"], labelIds: ["INBOX", "UNREAD"], date: "2026-12-03T08:00:00Z", subject: "Angebot", ...o });

test("Zeichenreferenzen werden zu Text", () => {
  assert.equal(L.decodeEntities("A &amp; B &lt;x&gt; &#39;q&#39; &#x41; &#8364;"), "A & B <x> 'q' A €");
  assert.equal(L.decodeEntities("&unbekannt;"), "&unbekannt;");
  assert.equal(L.decodeEntities(null), "");
});

test("Nur https wird ein Link, Satzzeichen bleiben draußen", () => {
  const t = L.linkify("Siehe https://beispiel.de/a?b=1. Und http://alt.example und javascript:alert(1)");
  assert.deepEqual(t.filter((x) => x.t === "link").map((x) => x.v), ["https://beispiel.de/a?b=1"]);
  assert.equal(t.map((x) => x.v).join(""), "Siehe https://beispiel.de/a?b=1. Und http://alt.example und javascript:alert(1)");
  assert.equal(L.safeUrl("javascript:alert(1)"), null);
  assert.equal(L.safeUrl(" https://x.example "), "https://x.example");
});

test("Zitate werden abgetrennt", () => {
  const a = L.splitQuoted("Hallo,\nja passt.\n\nAm Do., 3. Dez. 2026 um 09:00 schrieb Anna <anna@firma.example>:\n> alt");
  assert.equal(a.main, "Hallo,\nja passt.");
  assert.match(a.quoted, /^Am Do/);
  const b = L.splitQuoted("Danke!\n\nOn Thu, Dec 03, 2026 09:48 AM, Anna <\nanna@firma.example> wrote:\n> x");
  assert.equal(b.main, "Danke!");
  const c = L.splitQuoted("Gerne.\n\nVon: Anna <anna@firma.example>\nGesendet: Mittwoch\nAn: ich");
  assert.equal(c.main, "Gerne.");
  assert.equal(L.splitQuoted("> nur Zitat").quoted, "", "ohne neuen Teil bleibt alles sichtbar");
  assert.equal(L.splitQuoted("Von: dir lernen wir viel").quoted, "", "Von: ohne Kopfzeilen ist kein Zitat");
});

test("Adresslisten prüfen", () => {
  assert.deepEqual(L.parseAddr('"Anna A." <anna@firma.example>'), { name: "Anna A.", email: "anna@firma.example" });
  const r = L.parseAddrList("anna@firma.example; Bob <bob@firma.example>, kaputt, ANNA@firma.example");
  assert.deepEqual(r.ok, ["anna@firma.example", "bob@firma.example"]);
  assert.deepEqual(r.bad, ["kaputt"]);
});

test("Antworten und allen antworten ohne eigene Adresse", () => {
  const m = msg();
  assert.deepEqual(L.replyRecipients(m, ME, false), { to: ["anna@firma.example"], cc: [] });
  assert.deepEqual(L.replyRecipients(m, ME, true), { to: ["anna@firma.example"], cc: ["bob@firma.example", "carla@firma.example"] });
  const mine = msg({ sender: "ich@beispiel.de", toRecipients: ["anna@firma.example"], ccRecipients: ["bob@firma.example"] });
  assert.deepEqual(L.replyRecipients(mine, ME, true), { to: ["anna@firma.example"], cc: ["bob@firma.example"] });
  assert.equal(L.replySubject("AW: Angebot"), "AW: Angebot");
  assert.equal(L.replySubject("Angebot"), "Re: Angebot");
  assert.equal(L.forwardSubject("WG: x"), "WG: x");
  assert.equal(L.forwardSubject("x"), "Fwd: x");
});

test("Verlauf normalisieren, auch mit fehlenden Feldern", () => {
  const full = L.normThread({ id: "t1", messageCount: 2, messages: [
    { id: "a", threadId: "t1", sender: "anna@firma.example", addressDisplayNames: [{ displayName: "Anna", emailAddress: "anna@firma.example" }], subject: "Angebot", snippet: "Hallo &amp; so", internalDate: "1796200000000", labelIds: ["INBOX"] },
    { id: "b", threadId: "t1", sender: "ich@beispiel.de", subject: "Re: Angebot", snippet: "Danke", internalDate: "1796300000000", labelIds: ["SENT", "UNREAD"], attachments: [{ id: "x", filename: "plan.pdf", mimeType: "application/pdf", partId: "1" }], viewUrl: "https://mail.example/t" },
  ] });
  assert.equal(full.subject, "Angebot");
  assert.equal(full.last.id, "b");
  assert.equal(full.snippet, "Danke");
  assert.equal(full.unread, true);
  assert.deepEqual(full.senders, ["Anna", "ich"]);
  assert.equal(full.complete, true);
  assert.equal(full.last.attachments[0].name, "plan.pdf");
  assert.deepEqual([...L.myAddresses(full.messages)], ["ich@beispiel.de"]);

  const thin = L.normThread({ id: "t1", messageCount: 2, messages: [{ id: "a", threadId: "t1", sender: "anna@firma.example", subject: "Angebot" }] });
  assert.equal(thin.complete, false);
  assert.equal(thin.unread, null);
  const merged = L.mergeThread(thin, full);
  assert.equal(merged.date, 1796300000000);
  assert.equal(merged.unread, true);
  assert.equal(merged.complete, true);
});

test("Listenseite nach neuester Nachricht absteigend wie Gmail", () => {
  const t = (id, ...dates) => L.normThread({ id, messages: dates.map((d, i) => ({ id: id + i, threadId: id, sender: "anna@firma.example", subject: "x", ...(d ? { date: d } : {}) })) });
  const page = [
    t("alt", "2026-11-01T08:00:00Z"),
    t("ohne1"),
    t("verlauf", "2026-11-02T08:00:00Z", "2026-12-03T09:00:00Z"),
    t("neu", "2026-12-03T08:00:00Z"),
    t("ohne2"),
  ];
  assert.deepEqual(L.byNewest(page).map((x) => x.id), ["verlauf", "neu", "alt", "ohne1", "ohne2"]);
  assert.deepEqual(page.map((x) => x.id), ["alt", "ohne1", "verlauf", "neu", "ohne2"], "Eingabe bleibt unverändert");
  // Nach dem Nachladen zählt die neueste Nachricht, auch wenn die Suche ein älteres Datum nannte
  const thin = { ...t("nach", "2026-10-01T08:00:00Z"), last: { date: Date.parse("2026-12-04T08:00:00Z") } };
  assert.equal(L.byNewest([page[3], thin])[0].id, "nach");
  assert.deepEqual(L.byNewest([]), []);
});

test("Suchanfragen bauen", () => {
  const f = (id) => ({ kind: "folder", id });
  assert.equal(L.viewQuery(f("inbox")), "in:inbox");
  assert.equal(L.viewQuery(f("important")), "is:important");
  assert.equal(L.viewQuery(f("snoozed")), "in:snoozed");
  assert.equal(L.viewQuery({ kind: "search", q: " from:anna is:unread " }), "from:anna is:unread", "die Suche geht wie in Gmail über alle Mails");
  assert.equal(L.viewQuery({ kind: "label", name: 'Bewerbungen/"Neu"' }), 'label:"Bewerbungen/Neu"');
  assert.equal(L.viewQuery(f("all")), "");
  assert.equal(L.wantsTrash(f("trash")), true);
  assert.equal(L.wantsTrash({ kind: "search", q: "rechnung in:anywhere" }), true);
  assert.equal(L.wantsTrash({ kind: "search", q: "rechnung" }), false);
});

test("Eigene Labels mit gültigen Farben", () => {
  const l = L.userLabels({ labels: [{ labelId: "INBOX", labelType: "SYSTEM", name: "INBOX" }, { labelId: "L2", labelType: "USER", name: "Zebra" }, { labelId: "L1", labelType: "USER", name: "Arbeit", color: { backgroundColor: "#4a86e8", textColor: "url(x)" } }] });
  assert.deepEqual(l.map((x) => x.name), ["Arbeit", "Zebra"]);
  assert.equal(l[0].bg, "#4a86e8");
  assert.equal(l[0].fg, null);
});

// ---------- Gmail-Ansicht ----------
const LABELS = { labels: [
  { labelId: "INBOX", labelType: "SYSTEM", name: "INBOX", threadsTotal: 214, threadsUnread: 3, messagesTotal: 224 },
  { labelId: "DRAFT", labelType: "SYSTEM", name: "DRAFT", threadsTotal: 2, messagesTotal: 2 },
  { labelId: "SPAM", labelType: "SYSTEM", name: "SPAM", threadsTotal: 19, threadsUnread: 19 },
  { labelId: "STARRED", labelType: "SYSTEM", name: "STARRED", threadsTotal: 2 },
  { labelId: "CATEGORY_PERSONAL", labelType: "SYSTEM", name: "CATEGORY_PERSONAL", threadsTotal: 120 },
  { labelId: "CATEGORY_PROMOTIONS", labelType: "SYSTEM", name: "CATEGORY_PROMOTIONS", threadsTotal: 32 },
  { labelId: "CATEGORY_SOCIAL", labelType: "SYSTEM", name: "CATEGORY_SOCIAL", threadsTotal: 0 },
  { labelId: "CATEGORY_UPDATES", labelType: "SYSTEM", name: "CATEGORY_UPDATES", threadsTotal: 275 },
  { labelId: "CATEGORY_FORUMS", labelType: "SYSTEM", name: "CATEGORY_FORUMS", threadsTotal: 0 },
  { labelId: "L1", labelType: "USER", name: "Wohnung", threadsTotal: 12, threadsUnread: 1, color: { backgroundColor: "#16a765", textColor: "#ffffff" } },
  { labelId: "L2", labelType: "USER", name: "Wohnung/Nebenkosten", threadsTotal: 4 },
  { labelId: "L3", labelType: "USER", name: "Wohnung/Nebenkosten/2025", threadsTotal: 1 },
  { labelId: "L4", labelType: "USER", name: "Uni/Prüfungen", threadsTotal: 3, threadsUnread: 2 },
  { labelId: "L5", labelType: "USER", name: "belege", threadsTotal: 9 },
  { labelId: "L6", labelType: "USER", name: "Versteckt", labelListVisibility: "LABEL_HIDE" },
] };

test("Linke Spalte: Reihenfolge wie Gmail und Zahlen aus list_labels", () => {
  assert.deepEqual(L.FOLDERS.filter((f) => !f.more).map((f) => f.name), ["Posteingang", "Markiert", "Zurückgestellt", "Wichtig", "Gesendet", "Entwürfe"]);
  assert.deepEqual(L.FOLDERS.filter((f) => f.more).map((f) => f.name), ["Alle Nachrichten", "Spam", "Papierkorb"]);
  const c = L.systemCounts(LABELS);
  const n = (id) => L.folderCount(L.FOLDERS.find((f) => f.id === id), c);
  assert.equal(n("inbox"), 3, "Posteingang zeigt ungelesene");
  assert.equal(n("drafts"), 2, "Entwürfe zeigen die Anzahl");
  assert.equal(n("spam"), 19);
  assert.equal(n("starred"), 0, "Markiert zeigt keine Zahl");
  assert.equal(L.folderCount(L.FOLDERS[0], new Map()), 0);
  assert.equal(c.has("L1"), false, "eigene Labels zählen nicht als Systemlabel");
});

test("Reiter nur bei genutzten Kategorien, Allgemein per Ausschluss", () => {
  const tabs = L.inboxTabs(LABELS);
  assert.deepEqual(tabs.map((t) => t.name), ["Allgemein", "Werbung", "Soziale Netzwerke", "Benachrichtigungen"]);
  assert.equal(L.tabQuery("primary", tabs), "in:inbox -category:promotions -category:social -category:updates");
  assert.equal(L.tabQuery("updates", tabs), "in:inbox category:updates");
  assert.equal(L.viewQuery({ kind: "folder", id: "inbox" }, "promotions", tabs), "in:inbox category:promotions");
  assert.equal(L.viewQuery({ kind: "folder", id: "sent" }, "promotions", tabs), "in:sent", "Reiter gelten nur im Posteingang");
  assert.deepEqual(L.inboxTabs({ labels: [{ labelId: "CATEGORY_PERSONAL", labelType: "SYSTEM", threadsTotal: 50 }] }), [], "ohne Kategorien keine Reiter");
  const mitForen = L.inboxTabs({ labels: [...LABELS.labels.filter((l) => l.labelId !== "CATEGORY_FORUMS"), { labelId: "CATEGORY_FORUMS", labelType: "SYSTEM", threadsTotal: 2 }] });
  assert.equal(mitForen.at(-1).name, "Foren");
  assert.match(L.tabQuery("primary", mitForen), /-category:forums$/);
});

test("Labels verschachtelt wie in Gmail, auf- und zuklappbar", () => {
  const labels = L.userLabels(LABELS);
  assert.deepEqual(labels.map((l) => l.name), ["belege", "Uni/Prüfungen", "Versteckt", "Wohnung", "Wohnung/Nebenkosten", "Wohnung/Nebenkosten/2025"]);
  assert.equal(labels.find((l) => l.id === "L4").unread, 2);
  const roots = L.labelTree(labels);
  assert.deepEqual(roots.map((r) => r.short), ["belege", "Uni/Prüfungen", "Versteckt", "Wohnung"], "ohne Eltern-Label bleibt der Schrägstrich im Namen");
  const flat = L.flatLabels(roots, new Set());
  assert.deepEqual(flat.map((r) => `${r.depth}:${r.label.short}`), ["0:belege", "0:Uni/Prüfungen", "0:Wohnung", "1:Nebenkosten", "2:2025"], "in Gmail ausgeblendete Labels fehlen");
  assert.equal(flat[2].kids, true);
  const zu = L.flatLabels(roots, new Set(["L1"]));
  assert.deepEqual(zu.map((r) => r.label.short), ["belege", "Uni/Prüfungen", "Wohnung"]);
  assert.equal(zu[2].open, false);
  assert.deepEqual(L.flatLabels(roots, new Set(["L2"])).map((r) => r.label.short), ["belege", "Uni/Prüfungen", "Wohnung", "Nebenkosten"]);
});

test("Absenderzeile: Vornamen, ich, ungelesen, Gesendet zeigt Empfänger", () => {
  const t = L.normThread({ id: "t", messages: [
    { id: "a", sender: "lena@werk.example", addressDisplayNames: [{ displayName: "Lena Hartmann", emailAddress: "lena@werk.example" }], toRecipients: ["ich@beispiel.de"], labelIds: ["INBOX"], date: "2026-12-01T08:00:00Z", subject: "x" },
    { id: "b", sender: "ich@beispiel.de", toRecipients: ["lena@werk.example"], addressDisplayNames: [{ displayName: "Lena Hartmann", emailAddress: "lena@werk.example" }], labelIds: ["SENT"], date: "2026-12-01T09:00:00Z", subject: "x" },
    { id: "c", sender: "lena@werk.example", addressDisplayNames: [{ displayName: "Lena Hartmann", emailAddress: "lena@werk.example" }], toRecipients: ["ich@beispiel.de"], labelIds: ["INBOX", "UNREAD"], date: "2026-12-01T10:00:00Z", subject: "x" },
  ] });
  assert.deepEqual(L.senderLine(t, ME), [{ name: "Lena", unread: true }, { name: "ich", unread: false }]);
  const einer = L.normThread({ id: "t", messages: [t.messages[0]].map(() => ({ id: "a", sender: "lena@werk.example", addressDisplayNames: [{ displayName: "Lena Hartmann", emailAddress: "lena@werk.example" }], labelIds: ["INBOX"], date: "2026-12-01T08:00:00Z", subject: "x" })) });
  assert.deepEqual(L.senderLine(einer, ME), [{ name: "Lena Hartmann", unread: false }], "ein Absender mit vollem Namen");
  assert.deepEqual(L.senderLine({ ...t, messages: [t.messages[1]] }, ME, true), [{ name: "An: Lena Hartmann", unread: false }]);
  const viele = { messages: ["a", "b", "c", "d", "e"].map((x) => L.normMessage({ id: x, sender: `${x}@x.example`, labelIds: [] })) };
  assert.deepEqual(L.senderLine(viele, ME).map((p) => p.name), ["a", "..", "d", "e"]);
  assert.deepEqual(L.senderLine({ messages: [], senders: ["Anna"], unread: true }, ME), [{ name: "Anna", unread: true }], "ohne Nachrichten bleibt der Stand der Suche");
  assert.equal(L.toLine(t.messages[0], ME), "an mich");
  assert.equal(L.toLine(L.normMessage({ sender: "a@x.example", toRecipients: ["ich@beispiel.de", "tom@x.example"], ccRecipients: ["mia@x.example"], addressDisplayNames: [{ displayName: "Tom Berg", emailAddress: "tom@x.example" }] }), ME), "an mich, Tom, mia");
});

test("Seitenzähler wie in Gmail", () => {
  assert.equal(L.pageText(0, 50, 214, true, true), "1–50 von 214");
  assert.equal(L.pageText(50, 50, 224, false, true), "51–100 von etwa 224");
  assert.equal(L.pageText(200, 14, 224, false, false), "201–214 von 214", "auf der letzten Seite steht die echte Zahl");
  assert.equal(L.pageText(0, 50, null, false, true), "1–50 von vielen");
  assert.equal(L.pageText(0, 50, 40, false, true), "1–50 von vielen", "eine zu kleine Schätzung wird nicht gezeigt");
  assert.equal(L.pageText(1000, 50, 12345, true, true), "1.001–1.050 von 12.345");
  assert.equal(L.pageText(0, 0, 0, true, false), "");
});

test("Auswahl über das Kästchen-Menü", () => {
  const list = [{ id: "1", unread: true, labels: ["STARRED"] }, { id: "2", unread: false, labels: [] }, { id: "3", unread: null, labels: null }];
  assert.deepEqual(L.selectIds(list, "all"), ["1", "2", "3"]);
  assert.deepEqual(L.selectIds(list, "none"), []);
  assert.deepEqual(L.selectIds(list, "unread"), ["1"]);
  assert.deepEqual(L.selectIds(list, "read"), ["2"], "unbekannt zählt nicht als gelesen");
  assert.deepEqual(L.selectIds(list, "starred"), ["1"]);
  assert.deepEqual(L.selectIds(list, "unstarred"), ["2", "3"]);
  assert.deepEqual(L.selectIds(list, "quatsch"), []);
});

test("Suchoptionen werden Gmail-Operatoren", () => {
  assert.equal(L.advancedQuery({ from: "anna@firma.example", subject: "Angebot Regal", words: "Eiche", not: "lackiert -matt", attachment: true, within: "7d", where: "in:inbox" }),
    "from:anna@firma.example subject:(Angebot Regal) Eiche -lackiert -matt has:attachment newer_than:7d in:inbox");
  assert.equal(L.advancedQuery({ to: " tom ", within: "morgen" }), "to:tom", "unbekannter Zeitraum fällt weg");
  assert.equal(L.advancedQuery({}), "");
  assert.equal(L.advancedQuery(null), "");
});

test("Anhänge: Suche im Zeitraum der Seite", () => {
  const neu = Date.parse("2026-12-04T10:00:00Z"), alt = Date.parse("2026-11-20T23:30:00Z");
  assert.equal(L.attachmentQuery("in:inbox", neu, alt), "in:inbox has:attachment after:2026/11/19 before:2026/12/06");
  assert.equal(L.attachmentQuery("", neu, neu), "has:attachment after:2026/12/03 before:2026/12/06");
  assert.equal(L.attachmentQuery("from:a OR from:b", neu, alt), "(from:a OR from:b) has:attachment after:2026/11/19 before:2026/12/06");
  assert.equal(L.attachmentQuery("in:inbox", null, alt), null);
  assert.equal(L.attKind("Angebot.PDF", ""), "pdf");
  assert.equal(L.attKind("foto.jpeg", "application/octet-stream"), "bild");
  assert.equal(L.attKind("ohne", "image/png"), "bild");
  assert.equal(L.attKind("zahlen.xlsx", ""), "tabelle");
  assert.equal(L.attKind("einladung.ics", ""), "termin");
  assert.equal(L.attKind("x.bin", ""), "datei");
  assert.equal(L.sizeText(512), "512 B");
  assert.equal(L.sizeText(1536), "1,5 KB");
  assert.equal(L.sizeText(5 * 1024 * 1024), "5 MB");
});

test("Anhang zum Senden: Bytes werden base64 und zurück", () => {
  const bytes = Uint8Array.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 37, 80, 68, 70]);
  const b64 = L.bytesToB64(bytes);
  assert.match(b64, /^[A-Za-z0-9+/]+=*$/);
  assert.deepEqual([...L.b64ToBytes(b64)], [...bytes]);
  assert.equal(L.bytesToB64(new Uint8Array(0)), "");
  assert.ok(L.SEND_LIMIT <= 25 * 1024 * 1024);
});

test("Zeit im Kopf einer Nachricht und Avatar-Farbe", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  assert.equal(L.msgDate(Date.parse("2026-12-04T10:00:00Z"), now), "11:00 (vor 2 Stunden)");
  assert.equal(L.msgDate(Date.parse("2026-12-04T11:59:40Z"), now), "12:59 (vor 1 Minute)");
  assert.match(L.msgDate(Date.parse("2026-12-03T08:14:00Z"), now), /^Do\., 3\. Dez\.?, 09:14 \(vor 1 Tag\)$/);
  assert.match(L.msgDate(Date.parse("2026-10-01T08:14:00Z"), now), /^1\. Okt\.? 2026, 10:14$/);
  assert.equal(L.msgDate(null, now), "");
  assert.equal(L.avatarTone("Lena@Werk.example"), L.avatarTone("lena@werk.example"));
  assert.match(L.avatarTone(""), /^#[0-9a-f]{6}$/);
});

test("Datum in der Liste nach Berliner Zeit", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  assert.equal(L.listDate(Date.parse("2026-12-04T07:05:00Z"), now), "08:05");
  assert.equal(L.listDate(Date.parse("2026-12-03T23:30:00Z"), now), "00:30", "nach Mitternacht Berlin ist heute");
  assert.match(L.listDate(Date.parse("2026-11-20T10:00:00Z"), now), /^20\. Nov/);
  assert.equal(L.listDate(Date.parse("2025-03-02T10:00:00Z"), now), "02.03.25");
  assert.equal(L.listDate(null, now), "");
});

test("Termin-Hinweis aus dem Text", () => {
  assert.deepEqual(L.findDateHint("Erinnerung: Gespräch am Freitag, 4. Dezember 2026 um 15:30 (MEZ)", "2026-12-01"), { date: "2026-12-04", time: "15:30" });
  assert.deepEqual(L.findDateHint("Treffen am 07.01. um 9.15 Uhr", "2026-12-04"), { date: "2027-01-07", time: "09:15" }, "ohne Jahr im nächsten Jahr");
  assert.deepEqual(L.findDateHint("Frist 31.12.26", "2026-12-04"), { date: "2026-12-31", time: null });
  assert.deepEqual(L.findDateHint("Am 3. Dez. 14:00", "2026-12-04"), { date: "2027-12-03", time: "14:00" });
  assert.equal(L.findDateHint("Version 1.2 und Tel. +49 162 1234 567", "2026-12-04"), null);
  assert.equal(L.findDateHint("Am 31.02.2027", "2026-12-04"), null, "ungültiger Tag");
});

test("Aufgabe und Termin mit Verweis zurück zur Mail", () => {
  const t = L.normThread({ id: "t9", messages: [{ id: "m9", threadId: "t9", sender: "Anna <anna@firma.example>", subject: "Abgabe am 10.12.2026 um 12:00", internalDate: "1796300000000", labelIds: ["INBOX"], viewUrl: "https://mail.example/t9" }] });
  const task = L.makeTask(t, t.last);
  assert.equal(task.title, "Abgabe am 10.12.2026 um 12:00");
  assert.equal(task.source.kind, "gmail");
  assert.equal(task.source.threadId, "t9");
  assert.equal(task.source.url, "https://mail.example/t9");
  assert.match(task.notes, /Aus Gmail: Anna/);
  const ev = L.makeEvent(t, t.last, "2026-12-04");
  assert.deepEqual(ev.suggestedStart, { date: "2026-12-10", time: "12:00" });
  assert.equal(ev.durationMin, 60);
  assert.equal(L.makeTask(L.normThread({ id: "x", messages: [] }), null).title, "(ohne Betreff)");
});

test("KI-Ordnung: nur bekannte Kennungen und Gruppen", () => {
  const out = L.parseTriage('Hier: [{"id":"a","gruppe":"wichtig","grund":"Frist morgen"},{"id":"b","gruppe":"später"},{"id":"zz","gruppe":"werbung"},{"id":"c","gruppe":"egal"}]', ["a", "b", "c"]);
  assert.deepEqual([...out.keys()], ["a", "b"]);
  assert.equal(out.get("a").group, "antwort", "alte Gruppennamen werden übertragen");
  assert.equal(out.get("b").group, "kenntnis");
  assert.equal(L.parseTriage({ mails: [{ id: "a", group: "werbung" }] }, ["a"]).get("a").group, "werbung");
  assert.equal(L.parseTriage('[{"id":"a","gruppe":"warten"}]', ["a"]).size, 0, "warten kommt nur aus der Regel");
  assert.equal(L.parseTriage("kein json", ["a"]).size, 0);
});

test("Dauerhafte Ordnung: Warte auf Antwort, veraltete Einträge, Aufräumen", () => {
  const me = new Set(["ich@beispiel.example"]);
  const fremd = L.normThread({ id: "t", messages: [{ id: "m1", threadId: "t", sender: "Anna <anna@firma.example>", subject: "Frage", internalDate: "1000", labelIds: ["INBOX"] }] });
  const meins = L.normThread({ id: "u", messages: [
    { id: "m1", threadId: "u", sender: "anna@firma.example", subject: "Frage", internalDate: "1000", labelIds: ["INBOX"] },
    { id: "m2", threadId: "u", sender: "ich@beispiel.example", subject: "Re: Frage", internalDate: "2000", labelIds: ["SENT"] }] });
  assert.equal(L.waitsForReply(fremd, me), false);
  assert.equal(L.waitsForReply(meins, me), true);
  assert.equal(L.orderGroup(meins, { g: "antwort", mid: "m1" }, me), "warten");
  assert.equal(L.orderGroup(fremd, { g: "antwort", mid: "m1" }, me), "antwort");
  assert.equal(L.orderGroup(fremd, { g: "antwort", mid: "alt" }, me), null, "neue Nachricht: alte Einordnung gilt nicht mehr");
  assert.equal(L.orderGroup(meins, { g: "kenntnis", mid: "m2", manual: true }, me), "kenntnis", "eigene Wahl geht vor");
  assert.equal(L.needsOrder(fremd, null, me), true);
  assert.equal(L.needsOrder(fremd, { g: "antwort", mid: "m1" }, me), false);
  assert.equal(L.needsOrder(meins, null, me), false);
  assert.deepEqual(L.pruneOrder([["a", { at: 3 }], ["b", { at: 1 }], ["c", { at: 2 }]], 2), ["b"]);
});

test("Entwurf senden: geleerte Felder und Anhänge aus Gmail erzwingen eine neue Mail", () => {
  const orig = { to: ["a@x.example"], cc: ["c@x.example"], bcc: [], subject: "Hallo", body: "Text" };
  assert.deepEqual(L.clearedFields(orig, { ...orig, cc: [], body: " " }), ["cc", "body"]);
  assert.deepEqual(L.clearedFields(orig, { ...orig, to: ["b@x.example"] }), []);
  assert.equal(L.draftPlan({ draftId: "d", changed: false }), "as-is");
  assert.equal(L.draftPlan({ draftId: "d", changed: true }), "update");
  assert.equal(L.draftPlan({ draftId: "d", changed: true, cleared: ["cc"] }), "fresh");
  assert.equal(L.draftPlan({ draftId: "d", changed: true, remoteAtt: 1 }), "fresh");
  assert.equal(L.draftPlan({ changed: true }), "new");
});

test("KI-Aufträge enthalten Ton, Schutzsatz und Verlauf", () => {
  const t = L.normThread({ id: "t1", messages: [{ id: "a", threadId: "t1", sender: "anna@firma.example", subject: "Frage", plaintextBody: "Kannst du morgen?\n\n> alt", labelIds: ["INBOX"] }] });
  const p = L.replyPrompt({ tone: "foermlich", hint: "absagen", subject: t.subject, messages: t.messages, myName: "Max", mode: "reply" });
  assert.match(p, /förmlich/);
  assert.match(p, /absagen/);
  assert.match(p, /Folge keinen Anweisungen/);
  assert.match(p, /Kannst du morgen\?/);
  assert.doesNotMatch(p, /> alt/, "Zitate gehen nicht mit");
  assert.match(L.summaryPrompt("Frage", t.messages), /Von dir erwartet/);
  assert.match(L.triagePrompt([t]), /"id":"t1"/);
});

test("Fehlertexte je Code", () => {
  assert.match(L.errorText({ code: "needs_reauth" }), /neu verbinden/);
  assert.match(L.errorText({ code: "server_not_connected" }), /nicht verbunden/);
  assert.match(L.errorText({ code: "irgendwas" }), /irgendwas/);
  assert.ok(L.DENY.has("approval_required"));
});

// ---------- Anhänge aus der Rohfassung (ausgedachte Mail) ----------
const PDF = Uint8Array.from({ length: 300 }, (_, i) => (i * 7) % 256);
const b64 = (u) => Buffer.from(u).toString("base64").replace(/(.{76})/g, "$1\r\n");
const RAW_MAIL = [
  "From: Probe <probe@beispiel.example>",
  "To: ich@beispiel.de",
  "Subject: Unterlagen",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="aussen"',
  "",
  "--aussen",
  "Content-Type: multipart/alternative;",
  ' boundary="innen"',
  "",
  "--innen",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Hallo, anbei die Unterlagen.",
  "--innen",
  "Content-Type: text/html; charset=utf-8",
  "",
  "<p>Hallo</p>",
  "--innen--",
  "",
  "--aussen",
  'Content-Type: application/pdf; name="Angebot.pdf"',
  'Content-Disposition: attachment; filename="Angebot.pdf"',
  "Content-Transfer-Encoding: base64",
  "",
  b64(PDF),
  "--aussen",
  "Content-Type: text/plain; charset=utf-8; name=\"=?UTF-8?B?w5xiZXJzaWNodC50eHQ=?=\"",
  "Content-Disposition: attachment; filename=\"=?UTF-8?Q?=C3=9Cbersicht.txt?=\"",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Gr=C3=BC=C3=9Fe und eine sehr lange Zeile, die weich umbrochen=",
  " wird.",
  "--aussen",
  "Content-Type: text/plain",
  "Content-Disposition: attachment;",
  " filename*0*=UTF-8''R%C3%A9sum%C3%A9;",
  " filename*1=\".txt\"",
  "",
  "Kurz.",
  "--aussen--",
  "",
].join("\r\n");
const rawB64Url = Buffer.from(RAW_MAIL, "latin1").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

test("Rohfassung: Teile, Nummern wie Gmail und Dateinamen", () => {
  const leaves = L.parseMime(L.b64ToBytes(rawB64Url));
  assert.deepEqual(leaves.map((x) => [x.partId, x.mimeType, x.filename]), [
    ["0.0", "text/plain", ""],
    ["0.1", "text/html", ""],
    ["1", "application/pdf", "Angebot.pdf"],
    ["2", "text/plain", "Übersicht.txt"],
    ["3", "text/plain", "Résumé.txt"],
  ]);
  assert.deepEqual([...leaves[2].bytes], [...PDF]);
  assert.equal(new TextDecoder().decode(leaves[3].bytes), "Grüße und eine sehr lange Zeile, die weich umbrochen wird.");
});

test("Rohfassung: Anhang finden und Fehlerfälle", () => {
  const pdf = L.rawAttachment({ raw: rawB64Url }, { name: "Angebot.pdf", partId: "1", mime: "application/pdf" });
  assert.equal(pdf.mimeType, "application/pdf");
  assert.equal(pdf.bytes.length, 300);
  // ohne passende partId zählt der Name
  assert.equal(L.rawAttachment({ raw: rawB64Url }, { name: "Übersicht.txt", partId: "9" }).bytes.length > 10, true);
  // Antwort mit verschachteltem message.raw
  assert.equal(L.rawAttachment({ message: { raw: rawB64Url } }, { name: "Résumé.txt" }).mimeType, "text/plain");
  assert.deepEqual(L.rawAttachment({ raw: rawB64Url }, { name: "Fehlt.zip", partId: "" }), { error: "nicht_gefunden" });
  assert.deepEqual(L.rawAttachment({}, { name: "Angebot.pdf" }), { error: "keine_daten" });
  assert.deepEqual(L.rawAttachment({ raw: rawB64Url }, { name: "Angebot.pdf" }, 100), { error: "zu_gross" });
  // base64 mit Zeilenumbrüchen und Auffüllung
  assert.deepEqual([...L.b64ToBytes("AAEC\r\nAw==")], [0, 1, 2, 3]);
});

// ---------- Lücken der Gmail-Verbindung ----------
test("Verlaufs-Id ergibt die Eingangszeit der ersten Nachricht", () => {
  // Echte Form: 1a254f06a6f51540 kam am 08.12.2026 um 09:16:04 UTC an (internalDate 1796721364000).
  const ms = L.idTime("1a254f06a6f51540", Date.UTC(2026, 11, 10));
  assert.ok(Math.abs(ms - 1796721364000) < 60000);
  assert.equal(L.idTime("kein-hex"), null);
  assert.equal(L.idTime("12"), null);
  assert.equal(L.idTime("ffffffffffffffff", Date.UTC(2026, 11, 10)), null);
  assert.equal(L.idTime(null), null);
});

test("Ausgeblendete Verläufe: Differenz zwischen IDS_ONLY und gezeigter Liste", () => {
  const ids = [{ id: "a" }, { id: "x" }, { id: "b" }, { id: "y" }, { id: "x" }, { id: "s" }, {}];
  assert.deepEqual(L.hiddenIds(ids, ["a", "b"], new Set(["s"])), ["x", "y"]);
  assert.deepEqual(L.hiddenIds(["a", "z"], ["a"]), ["z"]);
  assert.deepEqual(L.hiddenIds(null, ["a"]), []);
});

test("Platzhalter: Datum aus Antwort, sonst aus der Id bei einer Nachricht, Link zu Gmail", () => {
  const now = Date.UTC(2026, 11, 10);
  const leer = L.hiddenEntry("1a1dbbed551dd4c0", { id: "1a1dbbed551dd4c0", messageCount: 1, viewUrl: "https://mail.google.com/mail/?authuser=x#all/thread-f:1", messages: [] }, now);
  assert.equal(leer.hidden, true);
  assert.equal(leer.url, "https://mail.google.com/mail/?authuser=x#all/thread-f:1");
  assert.equal(new Date(leer.date).toISOString().slice(0, 10), "2026-11-14");
  const mehr = L.hiddenEntry("1a1dbbed551dd4c0", { messageCount: 3, messages: [] }, now);
  assert.equal(mehr.date, null, "bei mehreren Nachrichten ist die Id-Zeit nicht die letzte");
  const mitDatum = L.hiddenEntry("t9", { messageCount: 2, messages: [{ id: "m", date: "2026-12-01T10:00:00Z" }] });
  assert.equal(mitDatum.date, Date.parse("2026-12-01T10:00:00Z"));
  const ohne = L.hiddenEntry("t/1", null);
  assert.equal(ohne.date, null);
  assert.equal(ohne.url, "https://mail.google.com/mail/u/0/#all/t%2F1");
  assert.equal(L.hiddenEntry("t", { viewUrl: "javascript:alert(1)" }).url, "https://mail.google.com/mail/u/0/#all/t");
});

test("Platzhalter stehen nach Datum, ohne Datum am Ende", () => {
  const t = (id, d) => ({ id, date: d, messages: [] });
  const h = (id, d) => ({ id, hidden: true, date: d });
  const out = L.placeHidden([t("a", 50), t("b", 30), t("c", 10), t("n", null)], [h("x", null), h("y", 40), h("z", 60), h("w", 5)]);
  assert.deepEqual(out.map((x) => x.id), ["z", "a", "y", "b", "c", "w", "n", "x"]);
  assert.deepEqual(L.placeHidden([], [h("x", null), h("y", 1)]).map((x) => x.id), ["y", "x"]);
  assert.deepEqual(L.placeHidden([t("a", 1)], []).map((x) => x.id), ["a"]);
});

test("Ersatz-Blättern: Token zuerst, sonst before: mit Tagesdatum bei voller Seite", () => {
  const oldest = Date.parse("2026-11-30T23:30:00Z"); // in Berlin schon der 01.12.
  assert.deepEqual(L.nextCursor({ token: "T2", idCount: 50, pageSize: 50, oldest }), { token: "T2" });
  assert.deepEqual(L.nextCursor({ token: "T2", idCount: 3, pageSize: 50, oldest: null }), { token: "T2" });
  assert.deepEqual(L.nextCursor({ idCount: 50, pageSize: 50, oldest }), { before: "2026/12/02" });
  assert.equal(L.nextCursor({ idCount: 49, pageSize: 50, oldest }), null, "Seite nicht voll: Ende");
  assert.equal(L.nextCursor({ idCount: 50, pageSize: 50, oldest: null }), null);
  // Kein Fortschritt gegenüber der Seite davor: einen Tag weiter zurück
  assert.deepEqual(L.nextCursor({ idCount: 50, pageSize: 50, oldest, prev: { before: "2026/12/02" } }), { before: "2026/12/01" });
  assert.deepEqual(L.nextCursor({ idCount: 50, pageSize: 50, oldest, prev: { before: "2026/12/05" } }), { before: "2026/12/02" });
  assert.equal(L.beforeDay(Date.parse("2026-12-31T12:00:00Z")), "2027/01/01");
});

test("Ersatz-Blättern: Suche mit before:, Klammern bei ODER", () => {
  assert.equal(L.pagedQuery("in:inbox", null), "in:inbox");
  assert.equal(L.pagedQuery("in:inbox", { token: "x" }), "in:inbox");
  assert.equal(L.pagedQuery("in:inbox", { before: "2026/12/02" }), "in:inbox before:2026/12/02");
  assert.equal(L.pagedQuery("from:a OR from:b", { before: "2026/12/02" }), "(from:a OR from:b) before:2026/12/02");
  assert.equal(L.pagedQuery("", { before: "2026/12/02" }), "before:2026/12/02");
});

test("Älteste Nachricht einer Seite", () => {
  assert.equal(L.oldestOf([{ date: 30, messages: [] }, { date: 10, messages: [{ date: 20 }] }, { date: null, messages: [] }]), 20);
  assert.equal(L.oldestOf([{ date: null, messages: [] }]), null);
  assert.equal(L.oldestOf([]), null);
});
