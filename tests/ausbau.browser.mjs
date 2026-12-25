// Browser-Tests zu den Alltagslücken und neuen Funktionen von v1.12.0, mit ausgedachten Daten.
// Aufruf: node tests/ausbau.browser.mjs [name …]   (startet Prüfserver und Testbrowser selbst)
import { laufen, seite, vorbereiten, karte, speicher, wait, PLB } from "./browser-hilfe.mjs";

const DAY = 864e5, MIN = 6e4;
const pad = (n) => String(n).padStart(2, "0");
const key = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
// feste Uhr der Seite: heute 09:00, damit kein Test von der Uhrzeit abhängt
const neun = (() => { const d = new Date(); d.setHours(9, 0, 0, 0); return +d; })();
const uhr = (ms = neun) => `(() => { const D = Date, off = ${ms} - D.now(); globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }; })();`;
const heute = key(neun), um = (h, m = 0, tag = 0) => neun + tag * DAY + (h - 9) * 60 * MIN + m * MIN;
const planA = { id: "pa", name: "Garten", color: "#3e8ee8", buckets: [{ id: "ba1", name: "To do" }, { id: "be", name: "Erledigt" }], labels: {}, createdAt: 1, autoPlan: true };
const meta = (settings = {}) => ({ schema: 2, plans: [planA], settings, frames: [] });
const CAL = "haupt@example.org";
const start = (base, karten, o = {}) => seite(base, vorbereiten({ db: speicher(o.meta || meta(), karten), pref: o.pref || { area: "planer", planRoute: { kind: "tag" } }, skript: uhr(o.jetzt) + (o.skript || "") }), { warte: 1500, ...o });
const von = async (s, id) => (await s.karten()).find((c) => c.id === id);
const fertig = (title, ms) => karte({ title, bucket: "be", progress: 2, done: true, doneAt: ms });
/** Zeitblöcke der Karten auch als Termine im Kalender der Attrappe anlegen. */
const termine = (karten) => `window.__mockExtra = ${JSON.stringify(Object.entries(karten).filter(([, c]) => c.block).map(([id, c]) => [c.title, new Date(c.block.startMs).toISOString(), new Date(c.block.endMs).toISOString(), c.block.eventId, `[planer:${id}]`]))};`;
const setze = (s, sel, v, ev = "input") => s.js(`(() => { const n = document.querySelector(${JSON.stringify(sel)}); n.value = ${JSON.stringify(v)}; n.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); })()`);

await laufen({
  raster: async (base, ok) => {
    const s = await start(base, { karte1: karte({ title: "Beet" }), karte2: fertig("zu", um(8)) }, { pref: { area: "planer", planRoute: { kind: "plan", id: "pa", view: "raster" } } });
    await s.klick("tr[data-id='karte1'] .ktimer"); await wait(400);
    ok("Timer startet aus der Tabelle", (await von(s, "karte1")).runningSince > 0);
    await s.klick("tr[data-id='karte1'] .ktimer"); await wait(400);
    ok("und stoppt dort", !(await von(s, "karte1")).runningSince);
    ok("Kopf, Zeilen und Fuß haben gleich viele Spalten", await s.js("(() => { const n = (r) => [...r.cells].reduce((a, c) => a + c.colSpan, 0); const t = document.querySelector('.kgrid'); return new Set([...t.rows].map(n)).size === 1; })()"));
    s.ende();
  },
  fokus: async (base, ok) => {
    const s = await start(base, { karte1: karte({ title: "eins", due: heute }), karte2: karte({ title: "zwei", due: heute, order: 2000 }) });
    await s.klick("#tag-focus"); await wait(300); await s.klick("#fo-done"); await wait(400);
    ok("Fokus „Fertig“ meldet es", /Erledigt/.test(await s.toast()), await s.toast());
    const frei = await s.js("(() => { const u = document.getElementById('t-undo').getBoundingClientRect(); return document.elementFromPoint(u.left + 5, u.top + 5)?.id; })()");
    ok("Rückgängig ist über dem Fokus-Fenster klickbar", frei === "t-undo", String(frei));
    await s.klick("#t-undo"); await wait(400);
    ok("und holt die Karte zurück", !(await von(s, "karte1")).done);
    await s.klick("#fo-done"); await wait(200); await s.klick("#fo-close"); await wait(300);
    ok("Meldung überlebt das Schließen", await s.js("document.getElementById('toast')?.parentNode === document.body && document.getElementById('toast').matches(':popover-open')"));
    s.ende();
  },
  naechstes: async (base, ok) => {
    const b = (h, id) => ({ calId: CAL, eventId: id, startMs: um(h), endMs: um(h, 30), at: 1 });
    const d = { karte1: karte({ title: "Wichtigste", wichtig: heute, block: b(19, "x1") }), karte3: karte({ title: "Mittag", block: b(12, "x3") }) };
    const s = await start(base, d, { skript: termine(d) });
    const kopf = await s.text("#tag-hero");
    ok("Mein Tag direkt nach dem Start: Termine sind da", /Mittag/.test(await s.text("#tag-zeitstrahl")), await s.text("#tag-zeitstrahl"));
    ok("„Als Nächstes“ nennt nie eine spätere Karte vor einer früheren", /^Als Nächstes · ab 12:00Mittag/.test(kopf || ""), kopf);
    s.ende();
  },
  haken: async (base, ok) => {
    const d = { karte1: fertig("Hecke", um(8, 10)), karte2: fertig("Zaun", um(8, 20)), karte3: fertig("Teich", um(8, 30)), karte4: fertig("Weg", um(8, 40)) };
    const s = await start(base, d, { pref: { area: "kalender", view: "monat" } });
    const m = await s.js("(() => { const c = document.querySelector('.mc.today .mdone'); return c ? { n: c.querySelectorAll('.donemark').length, t: c.textContent } : null; })()");
    ok("Monat: Häkchen im Tag, viele zusammengefasst", m?.n === 2 && m.t.includes("+2"), JSON.stringify(m));
    await s.klick("[data-v='agenda']"); await wait(500);
    const a = await s.js("[...document.querySelectorAll('.ag-row.fertig')].map((n) => n.textContent)");
    ok("Agenda: erledigte Karten mit Uhrzeit", a.length === 4 && /erledigt 08:10Hecke/.test(a[0]), JSON.stringify(a));
    await s.klick(".ag-row.fertig"); await wait(500);
    ok("Klick öffnet die Karte", await s.js("!!document.querySelector('dialog.kdlg[open]')"));
    s.ende();
  },
  kette: async (base, ok) => {
    const s = await start(base, { block1: karte({ title: "Vorhanden", durMin: 60, block: null }), karte2: karte({ title: "Neu", durMin: 60, due: heute }) }, { meta: meta({ workStart: 540, workEnd: 720, workSet: true }) });
    await s.js(`claude.use("mcp").then((m) => m.callTool("Google Calendar", "create_event", { calendarId: "${CAL}", summary: "Vorhanden", description: "[planer:block1]", startTime: "${heute}T09:00:00", endTime: "${heute}T10:00:00" }))`);
    await s.klick("#tag-plan"); await wait(1200);
    const v = await s.js("[...document.querySelectorAll('.tg-blk.prev .tm, .prev')].map((n) => n.textContent).join('|')");
    ok("neuer Block nicht direkt an einen vorhandenen eigenen", !/10:00 –/.test(v) && /1[01]:\d\d/.test(v), v);
    s.ende();
  },
  arbeit: async (base, ok) => {
    const s = await start(base, { karte1: karte({ title: "Beet", durMin: 60, due: heute }) }, { meta: meta({ workStart: 540, workEnd: 1320, workSet: true }) });
    ok("ohne Einträge keine Ebene", await s.js("document.getElementById('b-arbeit').hidden"));
    await s.klick("#b-settings"); await s.klick("#st-arbeit-edit"); await wait(200);
    const i = (new Date(neun).getDay() + 6) % 7;
    await setze(s, `#az-${i}-von`, "09:00"); await s.klick("#ask-ok"); await wait(200);
    ok("halb ausgefüllt: klare Meldung", /Beginn und Ende/.test(await s.text("#az-fehler")), await s.text("#az-fehler"));
    await setze(s, `#az-${i}-bis`, "17:00");
    ok("Summe der Woche", /8 Std/.test(await s.text("#az-summe")), await s.text("#az-summe"));
    await s.klick("#az-next"); await s.klick("#az-vor"); await s.klick("#ask-ok"); await wait(500);
    const a = (await s.meta()).settings.arbeit;
    ok("zwei Wochen eingetragen, je Tag", JSON.stringify(a.tage[heute]) === "[540,1020]" && Object.keys(a.tage).length === 2 && !Object.keys(a.woche).length, JSON.stringify(a));
    ok("Einstellungen zeigen die Woche", /09:00–17:00/.test(await s.text("#st-arbeit-stand")), await s.text("#st-arbeit-stand"));
    await s.klick("#st-close"); await s.klick("#tag-plan"); await wait(1200);
    const v = await s.js("[...document.querySelectorAll('.tg-blk.prev .tm')].map((n) => n.textContent).join('|')");
    ok("Automatisch einplanen lässt die Arbeit frei", /^(1[7-9]|2\d):/.test(v), v);
    await s.klick("#a-kalender"); await wait(600);
    ok("Ebene im Kalender", (await s.js("[...document.querySelectorAll('.arbeit')].map((n) => n.textContent)")).includes("Arbeit 09:00 – 17:00"));
    await s.klick("#b-arbeit"); await wait(300);
    ok("ausblendbar, Einträge bleiben", !(await s.js("document.querySelectorAll('.arbeit').length")) && !!(await s.meta()).settings.arbeit.tage[heute]);
    ok("keine Seitenfehler", !s.fehler.length, s.fehler.join());
    s.ende();
  },
  arbeitUndo: async (base, ok) => {
    const s = await start(base, {}, { meta: meta({ pause: 10 }) });
    await s.js("document.getElementById('b-settings').click()"); await s.klick("#st-arbeit-edit"); await wait(200);
    await setze(s, "#az-0-von", "22:00"); await setze(s, "#az-0-bis", "06:00"); await s.klick("#az-muster"); await s.klick("#ask-ok"); await wait(500);
    const m = (await s.meta()).settings;
    ok("Nachtschicht als Muster, andere Einstellungen unberührt", JSON.stringify(m.arbeit.woche[0]) === "[1320,360]" && m.pause === 10, JSON.stringify(m));
    await s.klick("#t-undo"); await wait(500);
    const n = (await s.meta()).settings;
    ok("Rückgängig", !Object.values(n.arbeit?.woche || {}).some(Boolean) && n.pause === 10, JSON.stringify(n));
    s.ende();
  },
  morgen: async (base, ok) => {
    const o = { skript: "window.__mockMorgen = true;", pref: { area: "kalender" }, warte: 2500 };
    const d = { karte1: karte({ title: "Steuer", due: key(neun - 3 * DAY) }), karte2: karte({ title: "Saat bestellen", due: heute, prio: 4 }) };
    const s = await start(base, d, o);
    const t = await s.text("#morgen");
    ok("Übersicht beim ersten Öffnen", /Dein /.test(t || "") && /Saat bestellen/.test(t) && /Überfällig \(1\)/.test(t) && /frei bis 22:00/.test(t), t);
    await s.taste("Escape"); await wait(200);
    ok("Esc schließt", !(await s.js("!!document.getElementById('morgen')")));
    await s.send("Page.reload"); await wait(3000);
    ok("am selben Tag nicht noch einmal", !(await s.js("!!document.getElementById('morgen')")));
    s.ende();
    const s2 = await start(base, d, { ...o, pref: { area: "kalender", morgen: false } });
    ok("abschaltbar", !(await s2.js("!!document.getElementById('morgen')")));
    s2.ende();
    const s3 = await start(base, d, { ...o, jetzt: um(1) });
    ok("nachts um eins keine Begrüßung", !(await s3.js("!!document.getElementById('morgen')")));
    s3.ende();
  },
  nachziehen: async (base, ok) => {
    const b = (id, h, tag) => ({ calId: CAL, eventId: id, startMs: um(h, 0, tag), endMs: um(h + 1, 0, tag), at: 1 });
    const d = { karte1: karte({ title: "Beet", block: b("n1", 10, -1) }), karte2: karte({ title: "Zaun", block: b("n2", 11, -2) }), karte3: karte({ title: "Kommt noch", block: b("n3", 15, 0) }) };
    const s = await start(base, d, { skript: termine(d) });
    const vor = [await von(s, "karte1"), await von(s, "karte2")];
    ok("Angebot in Mein Tag, nichts von selbst verschoben", /2 vergangene Zeitblöcke/.test(await s.text("#tag-verpasst") || "") && !(await s.schreibt()).length, await s.text("#tag-verpasst"));
    await s.klick("#tag-nachziehen"); await wait(900);
    ok("Vorschau mit altem und neuem Platz", (await s.js("document.querySelectorAll('#nz-liste li').length")) === 2 && /→/.test(await s.text("#nz-liste")), await s.text("#nz-liste"));
    await s.klick("#ask-no"); await wait(200);
    ok("Abbrechen ändert nichts", !(await s.schreibt()).length);
    await s.klick("#tag-nachziehen"); await wait(900); await s.klick("#ask-ok"); await wait(1200);
    const nach = [await von(s, "karte1"), await von(s, "karte2")];
    ok("beide liegen in der Zukunft", nach.every((c) => c.block.startMs >= neun) && (await s.schreibt()).filter((w) => w.tool === "update_event").length === 2 && /2 Blöcke verschoben/.test(await s.toast()), JSON.stringify(nach.map((c) => c.block)) + await s.toast());
    await s.klick("#t-undo"); await wait(1200);
    const z = [await von(s, "karte1"), await von(s, "karte2")];
    ok("ein Rückgängig für beide", z.every((c, i) => c.block.startMs === vor[i].block.startMs && c.block.endMs === vor[i].block.endMs), await s.toast());
    s.ende();
  },
  rueckblick: async (base, ok) => {
    const d = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`karte${i}`, fertig("K" + i, um(8, i))]));
    d.alte = fertig("Lange her", neun - 100 * DAY);
    const s = await start(base, d, { pref: { area: "planer", planRoute: { kind: "rueck" } } });
    ok("Heatmap mit 53 Wochen", (await s.js("document.querySelectorAll('#rb-heat .rb-w').length")) === 53 && /11 Karten erledigt, an 2 Tagen/.test(await s.text(".rb-jahr")), await s.text(".rb-jahr h3"));
    ok("Liste der erledigten Karten, erst acht", (await s.js("document.querySelectorAll('#rb-donelist li').length")) === 8);
    await s.klick("#rb-done-alle"); ok("dann alle", (await s.js("document.querySelectorAll('#rb-donelist li').length")) === 10);
    await s.js("[...document.querySelectorAll('.rb-w')].find((n) => n.querySelector('.s1'))?.click()"); await wait(300);
    ok("Klick auf eine Woche öffnet sie", /Lange her/.test(await s.text("#rb-donelist") || ""), await s.text("#rb-donelist"));
    s.ende();
  },
  // am Handy: Abhak-Kreis und Timer-Knopf sind klein, die Trefferfläche ist größer als das Bild
  finger: async (base, ok) => {
    const s = await start(base, { karte1: karte({ title: "Beet" }) }, { pref: { area: "planer", planRoute: { kind: "plan", id: "pa", view: "board" } }, breite: 390, hoehe: 844 });
    const trifft = (sel) => s.js(`(() => { const n = document.querySelector(${JSON.stringify(sel)}), r = n.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top - 6) === n; })()`);
    ok("mit der Maus bleibt die Fläche genau so groß wie der Knopf", !(await trifft(".kcard[data-id='karte1'] .kchk")));
    await s.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); await wait(400);
    ok("Finger-Bedienung wird erkannt", await s.js("matchMedia('(pointer:coarse)').matches"));
    ok("Abhak-Kreis lässt sich knapp daneben treffen", await trifft(".kcard[data-id='karte1'] .kchk"));
    ok("Timer-Knopf ebenso", await trifft(".kcard[data-id='karte1'] .ktimer"));
    ok("der Kreis sieht gleich aus", (await s.js("(() => { const r = document.querySelector('.kcard .kchk').getBoundingClientRect(); return r.width + 'x' + r.height; })()")) === "18x18");
    s.ende();
  },
  erinnerung: async (base, ok) => {
    const k1 = { karte1: karte({ title: "Beet", block: { calId: CAL, eventId: "z1", startMs: um(9, 4), endMs: um(9, 34), at: 1 } }) };
    const s = await start(base, k1, { pref: { area: "kalender" }, warte: 2500, skript: termine(k1) });
    ok("Erinnerung kurz vor dem Block", /In \d Min\.: Beet/.test(await s.text("#erinnerung") || ""), await s.text("#erinnerung"));
    await s.klick("#er-start"); await wait(400);
    ok("„Starten“ startet den Timer", (await von(s, "karte1")).runningSince > 0 && !(await s.js("!!document.getElementById('erinnerung')")));
    s.ende();
    const s2 = await start(base, k1, { pref: { area: "kalender", erinnern: 0 }, warte: 2500, skript: termine(k1) });
    ok("abschaltbar", !(await s2.js("!!document.getElementById('erinnerung')")));
    s2.ende();
    // kommt sie, während ein Fenster offen ist, darf sie dessen Knöpfe im Kopf und Fuß nicht verdecken
    const k2 = { ...k1, karte2: karte({ title: "Offen", block: { calId: CAL, eventId: "z2", startMs: um(11), endMs: um(12), at: 1 } }) };
    const schnell = "(() => { const si = window.setInterval; window.setInterval = (f, ms, ...a) => si(f, ms === 15000 ? 300 : ms, ...a); })();";
    const faelle = [["Karte", { area: "planer", planRoute: { kind: "plan", id: "pa", view: "board" } }, ".kcard[data-id='karte2']", ["#k-more", "#k-close"]],
      ["Termin", { area: "kalender", view: "tag" }, "#b-new", ["#d-close"]]];
    await Promise.all(faelle.flatMap(([name, pref, sel, knoepfe]) => [[1440, 760], [390, 844]].map(async ([breite, hoehe]) => {
      const s3 = await start(base, k2, { pref, breite, hoehe, jetzt: neun - 10 * MIN, skript: schnell + termine(k2) });
      await s3.js(`(() => { const n = document.querySelector(${JSON.stringify(sel)}); if (n.matches("button")) n.click(); else { n.focus(); n.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); } })()`); await wait(500);
      await s3.js(uhr());
      for (let i = 0; i < 40 && !(await s3.js("!!document.getElementById('erinnerung')")); i++) await wait(100);
      const lage = await s3.js(`(() => { const da = document.getElementById("erinnerung"); if (!da || !document.querySelector("dialog[open], #dlg:not(.idle)")) return "Fenster oder Erinnerung fehlt";
        const zu = ${JSON.stringify(knoepfe)}.filter((x) => { const n = document.querySelector(x), r = n.getBoundingClientRect(), o = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(o === n || n.contains(o)); });
        const r = da.getBoundingClientRect(); return zu.length ? "verdeckt: " + zu : r.left < 0 || r.right > innerWidth ? "ragt hinaus" : "ok"; })()`);
      ok(`${name} offen, Breite ${breite}: Erinnerung verdeckt keinen Knopf im Kopf`, lage === "ok", lage);
      s3.ende();
    })));
  },
  // ---------- Tastatur im Kalender ----------
  tastatur: async (base, ok) => {
    const d = { karte1: karte({ title: "Beet", block: { calId: CAL, eventId: "z1", startMs: um(10), endMs: um(11), at: 1 } }), karte2: fertig("Zu", um(8)) };
    const s = await start(base, d, { pref: { area: "kalender", view: "tag" }, skript: termine(d) });
    ok("Termin ist mit Tab erreichbar", await s.js("(() => { const n = [...document.querySelectorAll('.ev')].find((x) => x.textContent.includes('Beet')); n?.focus(); return !!n && document.activeElement === n && n.getAttribute('role') === 'button'; })()"));
    await s.js("dispatchEvent(new Event('resize'))"); await wait(300);
    await s.taste("Enter"); await wait(400);
    ok("Enter auf einem Zeitblock öffnet die Karte", (await s.js("document.querySelector('dialog[open] .k-title')?.value")) === "Beet");
    await s.js("document.querySelector('dialog[open]').close()"); await wait(200);
    await s.js("document.querySelector('.donemark').focus()"); await s.taste("Enter"); await wait(500);
    ok("Enter auf einem Häkchen öffnet die erledigte Karte", (await s.js("document.querySelector('dialog[open] .k-title')?.value")) === "Zu");
    ok("keine Seitenfehler", !s.fehler.length, s.fehler.join());
    s.ende();
  },
  // ---------- Daten im alten Format ----------
  alt: async (base, ok) => {
    const alt = { title: "Uralt", plan: "pa", bucket: "ba1", order: 1000, due: "2026-01-02", createdAt: 1 };
    const db = { docs: { [PLB]: { plans: [{ id: "pa", name: "Garten", buckets: [{ id: "ba1", name: "To do" }] }] }, [PLB + "/tasks/uralt1"]: alt, [PLB + "/tasks/uralt2"]: { ...alt, title: "Zu", done: true } } };
    const s = await seite(base, vorbereiten({ db, pref: { area: "planer", planRoute: { kind: "tag" } }, skript: uhr() }), { warte: 1500 });
    for (const r of ["#pl-hub", "#pl-tag", "#pl-meine", "#pl-rueck"]) if (await s.js(`!!document.querySelector("${r}")`)) { await s.klick(r); await wait(250); }
    ok("alte Karten ohne neue Felder: alles öffnet ohne Fehler", !s.fehler.length && (await s.karten()).length === 2, s.fehler.join());
    ok("nichts still umgeschrieben", JSON.stringify(await s.js(`window.__db.docs["${PLB}/tasks/uralt1"]`)) === JSON.stringify(alt), JSON.stringify(await s.js(`window.__db.docs["${PLB}/tasks/uralt1"]`)));
    s.ende();
  },
});
