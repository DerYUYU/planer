// Tests der Befehlslogik. Aufruf: node --test src/befehle/test/logik.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../logik.js";

// Freitag, 4. Dezember 2026, 10:00 Uhr in Berlin (Winterzeit, UTC+1)
const JETZT = Date.UTC(2026, 11, 4, 9, 0);
const lese = (text, opt = {}) => L.leseEingabe(text, { jetzt: JETZT, ...opt });

const BEFEHLE = [
  { id: "nav.kalender", titel: "Kalender öffnen", gruppe: "Navigation", kuerzel: "1" },
  { id: "nav.planer", titel: "Planer öffnen", gruppe: "Navigation", kuerzel: "2" },
  { id: "nav.mail", titel: "Mail öffnen", gruppe: "Navigation", kuerzel: "G" },
  { id: "kal.heute", titel: "Heute", gruppe: "Kalender", kuerzel: "T" },
  { id: "kal.woche", titel: "Wochenansicht", gruppe: "Kalender", kuerzel: "W" },
  { id: "kal.monat", titel: "Monatsansicht", gruppe: "Kalender", kuerzel: "M" },
  { id: "kal.neu", titel: "Neuer Termin", gruppe: "Kalender", kuerzel: "C" },
  { id: "pl.karte", titel: "Neue Karte", gruppe: "Planer", kuerzel: "Q" },
  { id: "pl.tag", titel: "Tag planen", gruppe: "Planer", kuerzel: "P" },
  { id: "mail.neu", titel: "Neue Mail schreiben", gruppe: "Mail" },
  { id: "ein.design", titel: "Design wechseln", gruppe: "Einstellungen", stichworte: ["dunkel", "hell", "Farben"] },
  { id: "ein.akzent", titel: "Akzentfarbe wählen", gruppe: "Einstellungen" },
  { id: "x.export", titel: "Übersicht drucken", gruppe: "Werkzeuge" },
];
const ids = (teile) => teile.flatMap((t) => t.eintraege.map((e) => e.befehl.id));
const erste = (text, opt) => ids(L.baueListe(BEFEHLE, text, opt))[0];

// ---------- unscharfe Suche ----------

test("falte: klein, ohne Umlautpunkte, ß als ss, mit Stellen im Original", () => {
  assert.equal(L.falte("Übersicht Straße").n, "ubersicht strasse");
  const f = L.falte("Maß");
  assert.equal(f.n, "mass");
  assert.deepEqual(f.map, [0, 1, 2, 2]);
});

test("abstand: Einfügen, Löschen, Ersetzen und Dreher zählen je 1", () => {
  assert.equal(L.abstand("kalender", "kalender"), 0);
  assert.equal(L.abstand("kalneder", "kalender"), 1);
  assert.equal(L.abstand("kalnder", "kalender"), 1);
  assert.equal(L.abstand("kallender", "kalender"), 1);
  assert.equal(L.abstand("kolender", "kalender"), 1);
  assert.equal(L.abstand("abc", "xyz", 2), 3);
});

test("Suche: Anfang, Wortanfang und Wortmitte finden den Befehl", () => {
  assert.equal(erste("woch"), "kal.woche");
  assert.equal(erste("termin"), "kal.neu");
  assert.equal(erste("ansicht"), "kal.woche");
  assert.equal(erste("planen"), "pl.tag");
});

test("Suche verzeiht Tippfehler", () => {
  assert.equal(erste("wcohe"), "kal.woche"); // Dreher
  assert.equal(erste("kalneder"), "nav.kalender"); // Dreher
  assert.equal(erste("monatsansciht"), "kal.monat");
  assert.equal(erste("akzntfarbe"), "ein.akzent"); // Buchstabe fehlt
  assert.equal(erste("desing"), "ein.design");
  assert.equal(erste("tga"), "pl.tag"); // Dreher bei drei Buchstaben
  assert.equal(erste("ubersicht"), "x.export"); // ohne Umlaut
  assert.equal(erste("uebersicht"), "x.export");
});

test("Suche: Buchstaben in Reihenfolge und Anfangsbuchstaben", () => {
  assert.equal(erste("nt"), "kal.neu"); // Neuer Termin
  assert.equal(erste("wans"), "kal.woche");
});

test("Suche: mehrere Wörter müssen alle passen, Reihenfolge egal", () => {
  assert.deepEqual(ids(L.baueListe(BEFEHLE, "mail neu")), ["mail.neu"]);
  assert.deepEqual(ids(L.baueListe(BEFEHLE, "schreiben mail")), ["mail.neu"]);
  assert.deepEqual(ids(L.baueListe(BEFEHLE, "xyzqq")), []);
});

test("Suche: Stichworte und Gruppenname zählen mit, der Titel gewinnt", () => {
  assert.equal(erste("dunkel"), "ein.design");
  const mail = ids(L.baueListe(BEFEHLE, "mail"));
  assert.deepEqual(mail.slice(0, 2), ["nav.mail", "mail.neu"]);
  const einst = ids(L.baueListe(BEFEHLE, "einstellungen"));
  assert.deepEqual(einst.sort(), ["ein.akzent", "ein.design"]);
});

test("Suche: Unsinn passt auf nichts, kurze Wörter bleiben streng", () => {
  assert.deepEqual(ids(L.baueListe(BEFEHLE, "zzz")), []);
  assert.ok(!ids(L.baueListe(BEFEHLE, "hxu")).includes("kal.heute"));
});

test("Hervorheben: getroffene Stellen im Titel, auch mit Umlaut", () => {
  const [teil] = L.baueListe(BEFEHLE, "woch");
  assert.deepEqual(teil.eintraege[0].stellen, [0, 1, 2, 3]);
  assert.deepEqual(L.stuecke("Wochenansicht", [0, 1, 2, 3]), [{ text: "Woch", treffer: true }, { text: "enansicht", treffer: false }]);
  assert.deepEqual(L.markiere("Übersicht drucken", "uber"), [0, 1, 2, 3]);
  assert.deepEqual(L.stuecke("Titel", []), [{ text: "Titel", treffer: false }]);
});

test("Liste ohne Eingabe: Gruppen in fester Reihenfolge, fremde Gruppen dahinter", () => {
  const teile = L.baueListe(BEFEHLE, "");
  assert.deepEqual(teile.map((t) => t.gruppe), ["Navigation", "Kalender", "Planer", "Mail", "Einstellungen", "Werkzeuge"]);
  assert.equal(ids(teile).length, BEFEHLE.length);
});

test("Liste ohne Eingabe: zuletzt genutzte oben, neuester zuerst, nicht doppelt", () => {
  let zuletzt = [];
  for (const id of ["kal.monat", "pl.tag", "kal.monat", "mail.neu"]) zuletzt = L.merkeZuletzt(zuletzt, id);
  assert.deepEqual(zuletzt, ["mail.neu", "kal.monat", "pl.tag"]);
  const teile = L.baueListe(BEFEHLE, "", { zuletzt });
  assert.equal(teile[0].gruppe, "Zuletzt");
  assert.deepEqual(teile[0].eintraege.map((e) => e.befehl.id), ["mail.neu", "kal.monat", "pl.tag"]);
  assert.equal(ids(teile).length, BEFEHLE.length);
  assert.ok(!teile.find((t) => t.gruppe === "Mail"), "Gruppe ohne übrige Befehle entfällt");
  assert.equal(L.merkeZuletzt(["a", "b", "c"], "d", 3).length, 3);
});

test("Liste mit Eingabe: zuletzt genutzte gewinnen bei gleicher Güte", () => {
  assert.equal(erste("neu"), "kal.neu");
  assert.equal(erste("neu", { zuletzt: ["pl.karte"] }), "pl.karte");
  assert.equal(erste("neu", { zuletzt: ["mail.neu", "pl.karte"] }), "mail.neu");
});

test("Liste mit Eingabe: die Gruppe mit dem besten Treffer steht oben", () => {
  const teile = L.baueListe(BEFEHLE, "planer");
  assert.equal(teile[0].gruppe, "Navigation");
  assert.equal(teile[0].eintraege[0].befehl.id, "nav.planer");
  assert.ok(teile.some((t) => t.gruppe === "Planer"), "Befehle der Gruppe Planer kommen über den Gruppennamen");
});

test("filtere: unscharfe Suche in Terminen und Karten", () => {
  const termine = [{ title: "Zahnarzt Dr. Weber", ort: "Lindenstraße" }, { title: "Telefonat mit Jana" }, { title: "Sport" }];
  assert.deepEqual(L.filtere(termine, "zahn", (t) => t.title).map((t) => t.title), ["Zahnarzt Dr. Weber"]);
  assert.deepEqual(L.filtere(termine, "telfonat", (t) => t.title).map((t) => t.title), ["Telefonat mit Jana"]);
  assert.deepEqual(L.filtere(termine, "linden", (t) => t.title, { stichworteVon: (t) => t.ort }).map((t) => t.title), ["Zahnarzt Dr. Weber"]);
  assert.deepEqual(L.filtere(termine, "", (t) => t.title), []);
  assert.equal(L.filtere(Array.from({ length: 20 }, (_, i) => ({ titel: `Bericht ${i}` })), "bericht").length, 8);
});

test("Tastenkürzel: Zerlegen und Öffner", () => {
  assert.deepEqual(L.kuerzelTeile("Strg+K"), [{ taste: "Strg" }, { taste: "K" }]);
  assert.deepEqual(L.kuerzelTeile("G dann M"), [{ taste: "G" }, { text: "dann" }, { taste: "M" }]);
  assert.deepEqual(L.kuerzelTeile("Strg+/"), [{ taste: "Strg" }, { taste: "/" }]);
  assert.deepEqual(L.kuerzelTeile(""), []);
  assert.ok(L.istOeffner({ ctrlKey: true, key: "k" }));
  assert.ok(L.istOeffner({ metaKey: true, key: "K" }));
  assert.ok(L.istOeffner({ ctrlKey: true, shiftKey: true, key: "/" }), "Strg+Umschalt+7 auf deutscher Tastatur");
  assert.ok(L.istOeffner({ ctrlKey: true, key: "/", code: "NumpadDivide" }));
  assert.ok(!L.istOeffner({ key: "k" }));
  assert.ok(!L.istOeffner({ ctrlKey: true, altKey: true, key: "k" }), "AltGr zählt nicht");
  assert.ok(!L.istOeffner({ ctrlKey: true, shiftKey: true, key: "K" }));
  assert.ok(!L.istOeffner({ ctrlKey: true, key: "-" }), "Strg+Minus bleibt beim Browser");
});

// ---------- Menüs ----------

test("platziere: an der Maus, klappt am Rand um und bleibt im Fenster", () => {
  assert.deepEqual(L.platziere(100, 100, 200, 300, 1000, 800), { left: 100, top: 100 });
  assert.deepEqual(L.platziere(950, 100, 200, 300, 1000, 800), { left: 750, top: 100 }); // nach links
  assert.deepEqual(L.platziere(100, 700, 200, 300, 1000, 800), { left: 100, top: 400 }); // nach oben
  assert.deepEqual(L.platziere(990, 790, 200, 300, 1000, 800), { left: 790, top: 490 });
  assert.deepEqual(L.platziere(2, 2, 200, 300, 1000, 800), { left: 8, top: 8 }); // Rand
  assert.deepEqual(L.platziere(100, 100, 200, 900, 1000, 800), { left: 100, top: 8 }, "höher als das Fenster: oben anschlagen");
  assert.deepEqual(L.platziere(40, 780, 200, 100, 1000, 800, { obenAb: 740 }), { left: 40, top: 640 }, "am Knopf: über den Knopf klappen");
  for (const [x, y] of [[0, 0], [999, 0], [0, 799], [999, 799], [500, 400]]) {
    const p = L.platziere(x, y, 220, 310, 1000, 800);
    assert.ok(p.left >= 8 && p.left + 220 <= 992 && p.top >= 8 && p.top + 310 <= 792, `(${x}, ${y}) bleibt im Fenster`);
  }
});

test("platziereUnter: rechts neben dem Eintrag, sonst links", () => {
  const r = { left: 100, right: 300, top: 200, bottom: 232 };
  assert.deepEqual(L.platziereUnter(r, 200, 150, 1000, 800), { left: 296, top: 194, seite: "rechts" });
  const rechts = { left: 700, right: 900, top: 200, bottom: 232 };
  assert.deepEqual(L.platziereUnter(rechts, 200, 150, 1000, 800), { left: 504, top: 194, seite: "links" });
  const unten = { left: 100, right: 300, top: 760, bottom: 792 };
  assert.equal(L.platziereUnter(unten, 200, 150, 1000, 800).top, 642);
});

test("naechster: überspringt gesperrte Einträge und läuft herum", () => {
  const frei = [true, false, true, true, false];
  assert.equal(L.naechster(frei, -1, 1), 0);
  assert.equal(L.naechster(frei, -1, -1), 3);
  assert.equal(L.naechster(frei, 0, 1), 2);
  assert.equal(L.naechster(frei, 3, 1), 0);
  assert.equal(L.naechster(frei, 0, -1), 3);
  assert.equal(L.naechster([false, false], 0, 1), -1);
  assert.equal(L.naechster([], -1, 1), -1);
});

test("raeumeEintraege: leere weg, Trenner nicht am Rand und nicht doppelt", () => {
  const a = { titel: "A" }, b = { titel: "B" };
  assert.deepEqual(L.raeumeEintraege(["-", a, null, "-", { trenner: true }, false, b, "-"]), [a, { trenner: true }, b]);
  assert.deepEqual(L.raeumeEintraege(null), []);
});

// ---------- natürliche Eingabe ----------

test("Auftrag: „morgen 15 Uhr Zahnarzt 1h“ wird ein Termin", () => {
  assert.deepEqual(lese("morgen 15 Uhr Zahnarzt 1h"), {
    art: "termin", titel: "Zahnarzt", start: "2026-12-05T15:00:00", ende: "2026-12-05T16:00:00", dauer: 60, prio: 0, faellig: null,
    ganztags: false, startMs: Date.UTC(2026, 11, 5, 14, 0), endeMs: Date.UTC(2026, 11, 5, 15, 0), erkannt: ["dauer", "datum", "zeit"],
  });
});

test("Auftrag: „Fr 10:30 Telefonat 30m“ ist heute, solange 10:30 noch kommt, sonst nächsten Freitag", () => {
  const o = lese("Fr 10:30 Telefonat 30m");
  assert.equal(o.art, "termin");
  assert.equal(o.titel, "Telefonat");
  assert.equal(o.start, "2026-12-04T10:30:00");
  assert.equal(o.ende, "2026-12-04T11:00:00");
  assert.equal(o.dauer, 30);
  const spaeter = L.leseEingabe("Fr 10:30 Telefonat 30m", { jetzt: Date.UTC(2026, 11, 4, 10, 0) }); // 11:00 Uhr
  assert.equal(spaeter.start, "2026-12-11T10:30:00");
});

test("Auftrag: „Aufgabe Bericht 45m !2 morgen“ wird eine Aufgabe", () => {
  assert.deepEqual(lese("Aufgabe Bericht 45m !2 morgen"), {
    art: "aufgabe", titel: "Bericht", start: null, ende: null, dauer: 45, prio: 2, faellig: "2026-12-05",
    ganztags: false, startMs: null, endeMs: null, erkannt: ["wort", "prio", "dauer", "datum"],
  });
});

test("Prüfbericht: „Zahnarzt morgen 14 Uhr 45m“ Termin, „Bericht Freitag !2 1h“ Aufgabe", () => {
  const t = lese("Zahnarzt morgen 14 Uhr 45m");
  assert.deepEqual([t.art, t.titel, t.start, t.ende, t.dauer], ["termin", "Zahnarzt", "2026-12-05T14:00:00", "2026-12-05T14:45:00", 45]);
  const a = lese("Bericht Freitag !2 1h");
  assert.deepEqual([a.art, a.titel, a.faellig, a.prio, a.dauer, a.start], ["aufgabe", "Bericht", "2026-12-11", 2, 60, null]);
});

test("Art: Wort am Anfang, Priorität, Uhrzeit, Dauer, Datum", () => {
  assert.equal(lese("Termin Friseur").art, "termin");
  assert.equal(lese("Todo: Müll rausbringen").art, "aufgabe");
  assert.equal(lese("Todo: Müll rausbringen").titel, "Müll rausbringen");
  assert.equal(lese("Neue Karte Angebot schreiben").titel, "Angebot schreiben");
  assert.equal(lese("Steuer !!").art, "aufgabe");
  assert.equal(lese("Steuer !!").prio, 2);
  assert.equal(lese("Steuer !!!").prio, 3);
  assert.equal(lese("9 Uhr Stand-up").art, "termin");
  assert.equal(lese("Bericht 45m").art, "aufgabe");
  assert.equal(lese("Milch kaufen").art, "aufgabe");
  assert.deepEqual(lese("Milch kaufen").erkannt, []);
  assert.equal(lese("Termin Bericht !2").art, "termin", "das Wort schlägt die Priorität");
  assert.equal(lese("morgen 15 Uhr Zahnarzt", { art: "aufgabe" }).art, "aufgabe", "erzwungene Art");
  assert.equal(lese(""), null);
  assert.equal(lese("   "), null);
});

test("Nur Datum: ganztägiger Termin mit ausschließendem Ende", () => {
  const o = lese("morgen Geburtstag Oma");
  assert.deepEqual([o.art, o.titel, o.ganztags, o.start, o.ende, o.dauer], ["termin", "Geburtstag Oma", true, "2026-12-05", "2026-12-06", null]);
  assert.equal(o.startMs, Date.UTC(2026, 11, 4, 23, 0));
  assert.equal(o.endeMs, Date.UTC(2026, 11, 5, 23, 0));
});

test("Ohne Datum: Uhrzeit heute, wenn sie noch kommt, sonst morgen", () => {
  assert.equal(lese("15 Uhr Zahnarzt").start, "2026-12-04T15:00:00");
  assert.equal(lese("9 Uhr Zahnarzt").start, "2026-12-05T09:00:00");
  assert.equal(lese("10:00 Zahnarzt").start, "2026-12-05T10:00:00", "genau jetzt gilt als vorbei");
});

test("Termin ohne Zeit und Datum: nächste halbe Stunde, eine Stunde lang", () => {
  const o = lese("Termin Friseur");
  assert.deepEqual([o.start, o.ende, o.dauer], ["2026-12-04T10:30:00", "2026-12-04T11:30:00", 60]);
  const spaet = L.leseEingabe("Termin Friseur", { jetzt: Date.UTC(2026, 11, 4, 22, 40) }); // 23:40 Uhr
  assert.deepEqual([spaet.start, spaet.ende], ["2026-12-05T00:00:00", "2026-12-05T01:00:00"]);
});

test("Uhrzeiten: alle Schreibweisen", () => {
  const start = (t) => lese(`morgen ${t} Probe`).start.slice(11, 16);
  assert.equal(start("15 Uhr"), "15:00");
  assert.equal(start("15uhr"), "15:00");
  assert.equal(start("15:30"), "15:30");
  assert.equal(start("15:30 Uhr"), "15:30");
  assert.equal(start("15.30 Uhr"), "15:30");
  assert.equal(start("15.30"), "15:30");
  assert.equal(start("um 15"), "15:00");
  assert.equal(start("um 9:05"), "09:05");
  assert.equal(start("ab 8 Uhr"), "08:00");
  assert.equal(start("gegen 18 Uhr"), "18:00");
  assert.equal(lese("morgen um 15 Probe").titel, "Probe");
  assert.equal(lese("Probe morgen 25 Uhr").erkannt.includes("zeit"), false, "25 Uhr gibt es nicht");
});

test("Zeitbereiche: von bis, mit Strich, über Mitternacht", () => {
  const b = (t) => { const o = lese(`morgen ${t} Workshop`); return [o.start.slice(11, 16), o.ende.slice(5, 16), o.dauer, o.titel]; };
  assert.deepEqual(b("15-16 Uhr"), ["15:00", "12-05T16:00", 60, "Workshop"]);
  assert.deepEqual(b("15:00-16:30"), ["15:00", "12-05T16:30", 90, "Workshop"]);
  assert.deepEqual(b("von 9 bis 10:30"), ["09:00", "12-05T10:30", 90, "Workshop"]);
  assert.deepEqual(b("14 bis 15 Uhr"), ["14:00", "12-05T15:00", 60, "Workshop"]);
  assert.deepEqual(b("15 Uhr bis 16:15 Uhr"), ["15:00", "12-05T16:15", 75, "Workshop"]);
  assert.deepEqual(b("von 9 bis 5"), ["09:00", "12-05T17:00", 480, "Workshop"]);
  assert.deepEqual(b("22-2 Uhr"), ["22:00", "12-06T02:00", 240, "Workshop"]);
  assert.deepEqual(b("20-24 Uhr"), ["20:00", "12-06T00:00", 240, "Workshop"]);
  assert.equal(lese("3-4 Leute einladen").titel, "3-4 Leute einladen", "Zahlen ohne Uhr sind keine Zeit");
  assert.equal(lese("morgen 15-16 Uhr Workshop 3h").dauer, 60, "der Bereich schlägt die Dauer");
});

test("Dauer: alle Schreibweisen", () => {
  const d = (t) => lese(`Aufgabe Bericht ${t}`).dauer;
  assert.equal(d("1h"), 60);
  assert.equal(d("1,5h"), 90);
  assert.equal(d("1.5 h"), 90);
  assert.equal(d("1h30"), 90);
  assert.equal(d("1h 30m"), 90);
  assert.equal(d("2 Stunden"), 120);
  assert.equal(d("1 Stunde"), 60);
  assert.equal(d("1 Std. 15 Min."), 75);
  assert.equal(d("30m"), 30);
  assert.equal(d("30min"), 30);
  assert.equal(d("45 Minuten"), 45);
  assert.equal(d("[30m]"), 30);
  assert.equal(d("0m"), null);
  assert.equal(lese("Aufgabe Bericht 1.5 h").faellig, null, "1.5 h ist kein Datum");
  assert.equal(lese("Aufgabe 3 Hunde füttern").titel, "3 Hunde füttern");
  assert.equal(lese("Aufgabe 2 Stunden 5 Leute anrufen").dauer, 120);
  assert.equal(lese("Aufgabe 2 Stunden 5 Leute anrufen").titel, "5 Leute anrufen");
});

test("Datum: Wörter, Wochentage, Zahlen, Monatsnamen", () => {
  const tag = (t) => { const o = lese(`Aufgabe Bericht ${t}`); return [o.faellig, o.titel]; };
  assert.deepEqual(tag("heute"), ["2026-12-04", "Bericht"]);
  assert.deepEqual(tag("übermorgen"), ["2026-12-06", "Bericht"]);
  assert.deepEqual(tag("uebermorgen"), ["2026-12-06", "Bericht"]);
  assert.deepEqual(tag("Montag"), ["2026-12-07", "Bericht"]);
  assert.deepEqual(tag("am Dienstag"), ["2026-12-08", "Bericht"]);
  assert.deepEqual(tag("nächsten Sonntag"), ["2026-12-06", "Bericht"]);
  assert.deepEqual(tag("Sa"), ["2026-12-05", "Bericht"]);
  assert.deepEqual(tag("mi"), ["2026-12-09", "Bericht"]);
  assert.deepEqual(tag("Freitag"), ["2026-12-11", "Bericht"], "heute ist Freitag: ohne Uhrzeit der nächste");
  assert.deepEqual(tag("12.12."), ["2026-12-12", "Bericht"]);
  assert.deepEqual(tag("12.12"), ["2026-12-12", "Bericht"]);
  assert.deepEqual(tag("bis 12.12."), ["2026-12-12", "Bericht"]);
  assert.deepEqual(tag("am 3.1."), ["2027-01-03", "Bericht"], "liegt lange zurück: nächstes Jahr");
  assert.deepEqual(tag("1.12."), ["2026-12-01", "Bericht"], "vor drei Tagen bleibt in diesem Jahr");
  assert.deepEqual(tag("24.12.2027"), ["2027-12-24", "Bericht"]);
  assert.deepEqual(tag("24.12.27"), ["2027-12-24", "Bericht"]);
  assert.deepEqual(tag("Do, 24.12."), ["2026-12-24", "Bericht"]);
  assert.deepEqual(tag("24. Dezember"), ["2026-12-24", "Bericht"]);
  assert.deepEqual(tag("am 5. März"), ["2027-03-05", "Bericht"]);
  assert.deepEqual(tag("5 Feb 2028"), ["2028-02-05", "Bericht"]);
  assert.deepEqual(tag("2026-12-31"), ["2026-12-31", "Bericht"]);
  assert.deepEqual(tag("in 3 Tagen"), ["2026-12-07", "Bericht"]);
  assert.deepEqual(tag("in 2 Wochen"), ["2026-12-18", "Bericht"]);
  assert.deepEqual(tag("in einem Monat"), ["2027-01-04", "Bericht"]);
  assert.deepEqual(tag("nächste Woche"), ["2026-12-07", "Bericht"]);
  assert.deepEqual(tag("nächste Woche Mi"), ["2026-12-09", "Bericht"]);
  assert.deepEqual(tag("Do nächste Woche"), ["2026-12-10", "Bericht"]);
  assert.deepEqual(tag("31.2."), [null, "Bericht 31.2."], "den 31. Februar gibt es nicht");
});

test("Datum: Schaltjahr und Monatsende", () => {
  assert.equal(lese("Aufgabe X 29.2.2028").faellig, "2028-02-29");
  assert.equal(lese("Aufgabe X 29.2.2027").faellig, null);
  const ende = L.leseEingabe("Aufgabe X in einem Monat", { jetzt: Date.UTC(2027, 0, 31, 9, 0) });
  assert.equal(ende.faellig, "2027-02-28");
});

test("Kurze Wochentage klein geschrieben nur, wo sie eindeutig sind", () => {
  assert.equal(lese("fr 10:30 telefonat").start, "2026-12-04T10:30:00");
  assert.equal(lese("telefonat fr 10:30").start, "2026-12-04T10:30:00");
  assert.equal(lese("Aufgabe Wäsche sa").faellig, "2026-12-05");
  assert.equal(lese("Aufgabe das ist so nicht richtig").faellig, null, "„so“ mitten im Satz ist kein Sonntag");
  assert.equal(lese("Aufgabe das ist so nicht richtig").titel, "das ist so nicht richtig");
  assert.equal(lese("Aufgabe Bericht am so fertig").faellig, "2026-12-06");
  assert.equal(lese("Sonntagsbrunch planen").erkannt.length, 0);
  assert.equal(lese("Morgenrunde").erkannt.length, 0);
});

test("Datum und Uhrzeit mit Punkt werden nicht verwechselt", () => {
  const a = lese("10.12 Uhr Anruf");
  assert.deepEqual([a.start, a.titel], ["2026-12-04T10:12:00", "Anruf"]);
  const b = lese("10.12. Anruf");
  assert.deepEqual([b.ganztags, b.start, b.titel], [true, "2026-12-10", "Anruf"]);
  const c = lese("10.12. 10.30 Uhr Anruf");
  assert.deepEqual([c.start, c.titel], ["2026-12-10T10:30:00", "Anruf"]);
});

test("Relative Zeit: „in 2 Stunden“ und „in 30 min“", () => {
  const a = lese("in 2 Stunden Anruf Jana");
  assert.deepEqual([a.art, a.titel, a.start, a.ende], ["termin", "Anruf Jana", "2026-12-04T12:00:00", "2026-12-04T13:00:00"]);
  const b = lese("Wäsche aufhängen in 30 min 15m");
  assert.deepEqual([b.start, b.dauer, b.titel], ["2026-12-04T10:30:00", 15, "Wäsche aufhängen"]);
  const nacht = L.leseEingabe("in 3 Stunden Anruf", { jetzt: Date.UTC(2026, 11, 4, 21, 30) }); // 22:30 Uhr
  assert.equal(nacht.start, "2026-12-05T01:30:00");
});

test("Aufgabe mit Uhrzeit: Fälligkeit und Zeitblock", () => {
  const o = lese("Aufgabe Bericht morgen 15 Uhr 45m !1");
  assert.deepEqual([o.faellig, o.start, o.ende, o.dauer, o.prio], ["2026-12-05", "2026-12-05T15:00:00", "2026-12-05T15:45:00", 45, 1]);
  const ohne = lese("Aufgabe Bericht morgen 15 Uhr");
  assert.deepEqual([ohne.start, ohne.ende, ohne.dauer], ["2026-12-05T15:00:00", "2026-12-05T16:00:00", null]);
});

test("Titel bleibt, wie er getippt wurde", () => {
  assert.equal(lese("Mittagessen mit Tom am Fr um 12:30").titel, "Mittagessen mit Tom");
  assert.equal(lese("morgen, 15 Uhr: Zahnarzt").titel, "Zahnarzt");
  assert.equal(lese("  Über   Größe  reden  morgen ").titel, "Über Größe reden");
  assert.equal(lese("Zahnarzt morgen: Kontrolle").titel, "Zahnarzt Kontrolle");
  assert.equal(lese("morgen 15 Uhr").titel, "");
});

test("Sommerzeit: Wanduhr in Berlin stimmt vor und nach der Umstellung", () => {
  const vor = Date.UTC(2027, 2, 27, 9, 0); // Sa 27.3.2027, 10:00 Uhr, Umstellung in der Nacht
  const a = L.leseEingabe("morgen 15 Uhr Kaffee", { jetzt: vor });
  assert.deepEqual([a.start, a.startMs], ["2027-03-28T15:00:00", Date.UTC(2027, 2, 28, 13, 0)]);
  const g = L.leseEingabe("morgen Ausflug", { jetzt: vor });
  assert.equal(g.endeMs - g.startMs, 23 * 36e5, "der Tag der Umstellung hat 23 Stunden");
  const sommer = L.leseEingabe("15 Uhr Eis", { jetzt: Date.UTC(2027, 6, 1, 8, 0) });
  assert.equal(sommer.startMs, Date.UTC(2027, 6, 1, 13, 0));
  const nacht = L.leseEingabe("Sa 22-2 Uhr Party", { jetzt: Date.UTC(2027, 9, 28, 9, 0) }); // Zeitumstellung am 31.10.2027
  assert.deepEqual([nacht.start, nacht.ende], ["2027-10-30T22:00:00", "2027-10-31T02:00:00"]);
});

test("Ergebnis hängt nicht von der Zeitzone des Rechners ab", () => {
  assert.equal(L.tagVon(Date.UTC(2026, 11, 4, 23, 30)), "2026-12-05");
  assert.equal(L.isoLokal(L.wandZuMs("2026-07-01", 90)), "2026-07-01T01:30:00");
  assert.equal(L.wandZuMs("2026-12-05", 25 * 60), Date.UTC(2026, 11, 6, 0, 0));
});

test("leseSprung: nur eine Datumsangabe springt", () => {
  const s = (t) => L.leseSprung(t, { jetzt: JETZT })?.tag ?? null;
  assert.equal(s("morgen"), "2026-12-05");
  assert.equal(s("12.12."), "2026-12-12");
  assert.equal(s("gehe zu 24.12."), "2026-12-24");
  assert.equal(s("zu Montag"), "2026-12-07");
  assert.equal(s("springe zu nächste Woche"), "2026-12-07");
  assert.equal(s("zum 5. März"), "2027-03-05");
  assert.equal(s("in 2 Wochen"), "2026-12-18");
  assert.equal(s("KW 51"), "2026-12-14");
  assert.equal(s("kw1 2027"), "2027-01-04");
  assert.equal(s("KW 53"), "2026-12-28", "2026 hat 53 Wochen");
  assert.equal(s("KW 53 2027"), null, "2027 hat keine 53. Woche");
  assert.equal(s("Januar"), "2027-01-01");
  assert.equal(s("Dezember"), "2026-12-01");
  assert.equal(s("Dez 2027"), "2027-12-01");
  assert.equal(s("morgen 15 Uhr"), null);
  assert.equal(s("morgen Zahnarzt"), null);
  assert.equal(s("Zahnarzt"), null);
  assert.equal(s(""), null);
});

test("beschreibe: Vorschauzeile für Termin und Aufgabe", () => {
  const b = (t, opt) => L.beschreibe(lese(t, opt), JETZT);
  assert.equal(b("morgen 15 Uhr Zahnarzt 1h"), "morgen, Sa 5. Dez., 15:00 bis 16:00");
  assert.equal(b("Fr 10:30 Telefonat 30m"), "heute, Fr 4. Dez., 10:30 bis 11:00");
  assert.equal(b("Aufgabe Bericht 45m !2 morgen"), "fällig morgen, Sa 5. Dez. · 45 Min. · Priorität 2");
  assert.equal(b("12.12. Weihnachtsfeier"), "Sa 12. Dez., ganztägig");
  assert.equal(b("Sa 22-2 Uhr Party"), "morgen, Sa 5. Dez., 22:00 bis übermorgen, So 6. Dez., 02:00");
  assert.equal(b("Aufgabe Steuer 3.1."), "fällig So 3. Jan. 2027");
  assert.equal(b("Milch kaufen"), "ohne Datum");
  assert.equal(L.dauerText(90), "1 Std. 30 Min.");
  assert.equal(L.dauerText(120), "2 Std.");
});

// ---------- Quest-Idee 18: „#plan“ im Titel, tolerante Uhrzeit ----------

const PLAENE = [
  { id: "p1", name: "Trading" },
  { id: "p2", name: "Masterarbeit" },
  { id: "p3", name: "Haus & Garten" },
  { id: "p4", name: "Training" },
];

test("leseProjekt: #plan am Anfang oder Ende, sonst bleibt der Text", () => {
  assert.deepEqual(L.leseProjekt("#trading Journal auswerten 45m morgen", PLAENE), { projekt: PLAENE[0], text: "Journal auswerten 45m morgen" });
  assert.deepEqual(L.leseProjekt("Kapitel 2 lesen #Masterarbeit", PLAENE), { projekt: PLAENE[1], text: "Kapitel 2 lesen" });
  assert.equal(L.leseProjekt("#haus-garten Rasen mähen", PLAENE).projekt.id, "p3");
  assert.equal(L.leseProjekt("#master Kapitel", PLAENE).projekt.id, "p2", "eindeutiger Anfang reicht");
  assert.equal(L.leseProjekt("#tra Kapitel", PLAENE).projekt, null, "Trading oder Training: nicht eindeutig");
  assert.deepEqual(L.leseProjekt("Mitte #trading bleibt", PLAENE), { projekt: null, text: "Mitte #trading bleibt" });
  assert.deepEqual(L.leseProjekt("#unbekannt Text", PLAENE), { projekt: null, text: "#unbekannt Text" });
  assert.deepEqual(L.leseProjekt("#trading", PLAENE), { projekt: PLAENE[0], text: "" });
});

test("projektVorschlaege: beim Tippen von #…, Anfang vor Enthalten, ergänzter Text", () => {
  const v = (t) => L.projektVorschlaege(t, PLAENE).map((x) => [x.projekt.id, x.text]);
  assert.deepEqual(v("#tr"), [["p1", "#trading "], ["p4", "#training "]]);
  assert.deepEqual(v("Journal #mas"), [["p2", "Journal #masterarbeit "]]);
  assert.deepEqual(v("Journal #ar").map((x) => x[0]), ["p2", "p3"], "enthalten reicht auch");
  assert.deepEqual(v("#ga Rasen mähen"), [["p3", "#haus-garten Rasen mähen"]]);
  assert.equal(v("#").length, 4, "nur # zeigt alle");
  assert.deepEqual(v("#trading Journal"), [], "schon genau ein Plan");
  assert.deepEqual(v("Journal auswerten"), []);
  assert.deepEqual(v("#xyz"), []);
  assert.equal(L.projektKurz("Haus & Garten"), "haus-garten");
});

test("Uhrzeit tolerant: 9.30, 9:30, um 930, 930 Uhr und 0930", () => {
  const start = (t) => lese(t).start;
  for (const t of ["morgen 9.30 Arzt", "morgen 9:30 Arzt", "morgen um 930 Arzt", "morgen 930 Uhr Arzt", "morgen 0930 Arzt"]) {
    assert.equal(start(t), "2026-12-05T09:30:00", t);
    assert.equal(lese(t).titel, "Arzt", t);
  }
  assert.equal(start("Fr 1745 Uhr Sport"), "2026-12-04T17:45:00");
  assert.equal(lese("Raum 930 putzen").start, null, "nackte Zahl bleibt Text");
  assert.equal(lese("Raum 930 putzen").titel, "Raum 930 putzen");
  assert.equal(lese("um 2460 Test").start, null, "ungültige Zeit");
});

test("leseWunsch: Wunsch an den Planer erkennen", () => {
  assert.deepEqual(L.leseWunsch("Wunsch Dunkles Druckbild"), { art: "wunsch", titel: "Dunkles Druckbild" });
  assert.deepEqual(L.leseWunsch("  wunsch:  Kalender  zeigt KW "), { art: "wunsch", titel: "Kalender zeigt KW" });
  assert.deepEqual(L.leseWunsch("Wunsch notieren Export als CSV"), { art: "wunsch", titel: "Export als CSV" });
  assert.deepEqual(L.leseWunsch("Wunsch – morgen 15 Uhr bleibt Text"), { art: "wunsch", titel: "morgen 15 Uhr bleibt Text" });
  assert.equal(L.leseWunsch("Wunsch "), null);
  assert.equal(L.leseWunsch("Wunsch notieren"), null);
  assert.equal(L.leseWunsch("Wunschzettel schreiben"), null);
  assert.equal(L.leseWunsch("Aufgabe Wunsch prüfen"), null);
  assert.equal(L.leseWunsch(""), null);
});
