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

test("Suchanfragen bauen", () => {
  assert.equal(L.buildQuery("inbox", null, ""), "in:inbox");
  assert.equal(L.buildQuery("unread", null, " from:anna "), "in:inbox is:unread from:anna");
  assert.equal(L.buildQuery("inbox", 'Bewerbungen/"Neu"', ""), 'label:"Bewerbungen/Neu"');
  assert.equal(L.buildQuery("all", null, ""), "");
});

test("Eigene Labels mit gültigen Farben", () => {
  const l = L.userLabels({ labels: [{ labelId: "INBOX", labelType: "SYSTEM", name: "INBOX" }, { labelId: "L2", labelType: "USER", name: "Zebra" }, { labelId: "L1", labelType: "USER", name: "Arbeit", color: { backgroundColor: "#4a86e8", textColor: "url(x)" } }] });
  assert.deepEqual(l.map((x) => x.name), ["Arbeit", "Zebra"]);
  assert.equal(l[0].bg, "#4a86e8");
  assert.equal(l[0].fg, null);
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
  assert.equal(out.get("b").group, "spaeter");
  assert.equal(L.parseTriage({ mails: [{ id: "a", group: "werbung" }] }, ["a"]).get("a").group, "werbung");
  assert.equal(L.parseTriage("kein json", ["a"]).size, 0);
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
