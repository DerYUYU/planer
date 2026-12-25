// Browser-Tests zu den Befunden der Prüfung vom 20.12.2026 (W1 bis W9, S4 bis S20), mit ausgedachten Daten.
// Aufruf: node tests/befunde.browser.mjs [name …]   (startet Prüfserver und Testbrowser selbst)
import { laufen, seite, vorbereiten, karte, speicher, wait, PLB } from "./browser-hilfe.mjs";

const DAY = 864e5;
const pad = (n) => String(n).padStart(2, "0");
const key = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const heute = () => key(Date.now());
const planA = (x = {}) => ({ id: "pa", name: "Garten", color: "#3e8ee8", buckets: [{ id: "ba1", name: "To do" }, { id: "ba2", name: "In Arbeit" }, { id: "be", name: "Erledigt" }], labels: {}, createdAt: 1, autoPlan: true, ...x });
const planB = { id: "pb", name: "Umzug", color: "#2bb7b3", buckets: [{ id: "bb1", name: "To do" }], labels: {}, createdAt: 2 };
const meta = (x = {}, p = {}) => ({ schema: 2, plans: [planA(p), planB], settings: {}, frames: [], ...x });
const aufPlan = { area: "planer", planRoute: { kind: "plan", id: "pa", view: "board" } };
const start = (base, karten, o = {}) => seite(base, vorbereiten({ db: speicher(o.meta || meta(), karten), pref: o.pref || aufPlan, skript: o.skript }), o);
const karteVon = async (s, id) => (await s.karten()).find((c) => c.id === id);
const undo = (s) => s.klick("#t-undo");
const menue = async (s, sel, ...texte) => { await s.rechts(sel); await wait(200); for (const t of texte) await s.klick(".pb-mz", t); };

await laufen({
  // ---------- W1: Kopfmenü mit altem Plan ----------
  w1: async (base, ok) => {
    const s = await start(base, { t1: karte({ title: "Beet" }) });
    // Spalte entsteht, während die Kopfzeile schon steht; danach das Ziel über das Kopfmenü setzen
    await s.js(`claude.use("db").then(async (db) => { const d = db.doc("${PLB}"); const m = (await d.get()).data(); m.plans[0].buckets.push({ id: "neu", name: "Vom Handy" }); await d.set(m); })`); await wait(400);
    await s.klick("#pl-planmenu"); await s.klick("#pm-goal");
    await s.js("document.getElementById('pz-f-text').value = 'Beet fertig'"); await s.klick("#ask-ok"); await wait(400);
    let m = await s.meta();
    ok("Spalte bleibt nach „Ziel festlegen“ aus dem Kopfmenü", m.plans[0].buckets.some((b) => b.id === "neu") && m.plans[0].goal?.text === "Beet fertig", JSON.stringify(m.plans[0]));
    // Dialog offen, währenddessen ändert ein anderes Gerät die Spalten
    await s.klick("#pl-planmenu"); await s.klick("#pm-edit");
    await s.js(`claude.use("db").then(async (db) => { const d = db.doc("${PLB}"); const m = (await d.get()).data(); m.plans[0].buckets.push({ id: "neu2", name: "Vom PC" }); m.plans[0].labels = { 3: "Eilig" }; await d.set(m); })`); await wait(400);
    await s.js("document.getElementById('plan-name').value = 'Garten 2'"); await s.klick("#ask-ok"); await wait(400);
    m = await s.meta();
    ok("Planeinstellungen überschreiben nichts, was inzwischen dazukam", m.plans[0].name === "Garten 2" && m.plans[0].buckets.some((b) => b.id === "neu2") && m.plans[0].labels[3] === "Eilig", JSON.stringify(m.plans[0]));
    ok("keine Seitenfehler", !s.fehler.length, s.fehler.join());
    s.ende();
  },
  // ---------- W2: Spalte löschen ----------
  w2: async (base, ok) => {
    const s = await start(base, {
      t1: karte({ title: "offen", bucket: "ba2" }),
      t2: karte({ title: "fertig A", bucket: "be", fromBucket: "ba1", progress: 2, done: true, doneAt: Date.now() - 5 * DAY, spentMin: 25 }),
      t3: karte({ title: "fertig B", bucket: "be", progress: 2, done: true, doneAt: Date.now() - 6 * DAY }) }, { meta: meta({}, { buckets: [{ id: "be", name: "Erledigt" }, { id: "ba1", name: "To do" }, { id: "ba2", name: "In Arbeit" }] }) });
    const vor2 = await karteVon(s, "t2");
    await menue(s, ".bcol[data-g='be'] .bcol-head", "Spalte löschen");
    ok("Rückfrage sagt, was mit den Karten passiert", /bleiben erledigt/.test(await s.text("dialog.ask") || ""), await s.text("dialog.ask"));
    await s.klick("#ask-ok"); await wait(400);
    let a = await karteVon(s, "t2"), b = await karteVon(s, "t3");
    ok("„Erledigt“ löschen: Karten bleiben erledigt, mit Datum, in alter Spalte", a.done && a.doneAt === vor2.doneAt && a.bucket === "ba1" && b.done && b.bucket === "ba1", JSON.stringify([a, b]));
    await undo(s); await wait(400);
    a = await karteVon(s, "t2");
    const m = await s.meta();
    ok("Rückgängig stellt Spalte und Karten genau wieder her", m.plans[0].buckets.map((x) => x.id).join() === "be,ba1,ba2" && a.bucket === "be" && a.fromBucket === "ba1" && a.order === vor2.order && a.doneAt === vor2.doneAt, JSON.stringify([m.plans[0].buckets, a]));
    await menue(s, ".bcol[data-g='ba1'] .bcol-head", "Spalte löschen"); await s.klick("#ask-ok"); await wait(300);
    await menue(s, ".bcol[data-g='ba2'] .bcol-head", "Spalte löschen"); await wait(300);
    if (await s.js("!!document.querySelector('dialog.ask')")) await s.klick("#ask-ok");
    await wait(300);
    const c = await karteVon(s, "t1");
    ok("offene Karte wird nie durch das Löschen der letzten offenen Spalte erledigt", !c.done && (await s.meta()).plans[0].buckets.some((x) => x.id === "ba2"), JSON.stringify(c));
    s.ende();
  },
  // ---------- W3, W4: Wiederholung und Rückgängig ----------
  w4: async (base, ok) => {
    const s = await start(base, { t1: karte({ title: "Sport", bucket: "ba2", order: 2500, repeat: "daily", due: heute(), myDay: heute(), timeLog: [{ start: Date.now() - 3600e3, end: Date.now() - 1800e3 }] }) });
    const vor = await karteVon(s, "t1");
    await s.klick(".kcard[data-id='t1'] .kchk"); await wait(400);
    let xs = await s.karten();
    const f = xs.find((c) => c.id !== "t1");
    ok("Folgekarte offen in der alten Spalte, ohne alte Zeiten", xs.length === 2 && f.bucket === "ba2" && !f.timeLog?.length && !f.spentMin && !f.myDay && !f.done, JSON.stringify(f));
    ok("eine Meldung mit beidem", /Erledigt.*Nächste Wiederholung fällig/.test(await s.toast()), await s.toast());
    await undo(s); await wait(500);
    xs = await s.karten();
    const n = xs.find((c) => c.id === "t1");
    ok("Rückgängig nimmt die Folgekarte wieder weg", xs.length === 1, String(xs.length));
    const weg = ["bucket", "order", "done", "progress", "myDay", "due"].filter((k) => JSON.stringify(n[k] ?? null) !== JSON.stringify(vor[k] ?? null));
    ok("Rückgängig stellt die Karte genau wieder her", !weg.length && n.doneAt == null && n.spentMin == null, weg.join() + JSON.stringify(n));
    // Folgekarte schon bearbeitet: dann bleibt sie stehen
    await s.klick(".kcard[data-id='t1'] .kchk"); await wait(400);
    const f2 = (await s.karten()).find((c) => c.id !== "t1");
    await s.js(`claude.use("db").then((db) => db.doc("${PLB}/tasks/${f2.id}").update({ note: "wichtig" }))`); await wait(300);
    await undo(s); await wait(400);
    ok("eine schon bearbeitete Folgekarte bleibt erhalten", (await s.karten()).some((c) => c.id === f2.id));
    s.ende();
  },
  w4b: async (base, ok) => {
    const s = await start(base, { t1: karte({ title: "eins" }), t2: karte({ title: "zwei", order: 2000 }), t3: karte({ title: "drei", bucket: "ba2" }) });
    await menue(s, ".bcol[data-g='ba1'] .bcol-head", "Alle Karten erledigt");
    ok("„Alle Karten erledigt“ fragt mit Anzahl nach", /2 Karten/.test(await s.text("dialog.ask") || ""), await s.text("dialog.ask"));
    await s.klick("#ask-ok"); await wait(400);
    ok("alle offenen Karten der Spalte sind erledigt", (await s.karten()).filter((c) => c.done).length === 2);
    await undo(s); await wait(400);
    const xs = await s.karten();
    ok("ein Rückgängig für alle", xs.every((c) => !c.done) && xs.find((c) => c.id === "t2").order === 2000 && xs.find((c) => c.id === "t2").bucket === "ba1", JSON.stringify(xs.map((c) => [c.id, c.done, c.bucket, c.order])));
    s.ende();
  },
  // Rückgängig-Knopf bleibt, auch wenn der Titel im Kalender nachgezogen wird
  w4c: async (base, ok) => {
    const b = new Date(); b.setHours(23, 0, 0, 0);
    const s = await start(base, { t1: karte({ title: "Block" }) }, { pref: aufPlan });
    await s.js(`claude.use("db").then((db) => db.doc("${PLB}/tasks/t1").update({ block: { calId: "haupt@example.org", eventId: "m1", startMs: ${+b}, endMs: ${+b + 18e5}, at: Date.now() } }))`); await wait(300);
    await s.klick(".kcard[data-id='t1'] .kchk"); await wait(900);
    ok("Kalender-Titel nachgezogen, Rückgängig bleibt sichtbar", (await s.schreibt()).some((w) => w.tool === "update_event" && /^✓/.test(w.input.summary)) && !(await s.js("document.getElementById('t-undo').hidden")), await s.toast());
    s.ende();
  },
  // ---------- W5: Geisterblock ----------
  w5: async (base, ok) => {
    const b = new Date(); b.setHours(13, 0, 0, 0);
    const geist = (at) => karte({ title: "Geist", durMin: 30, block: { calId: "haupt@example.org", eventId: null, startMs: +b, endMs: +b + 18e5, at } });
    const s = await start(base, { t1: geist(Date.now() - 6 * 36e5) }, { warte: 1800 });
    const c = await karteVon(s, "t1");
    ok("alter Block ohne Termin wird gelöst, mit Hinweis", c.block == null && /kam nicht im Kalender an/.test(await s.toast()), JSON.stringify(c.block) + await s.toast());
    s.ende();
    const s2 = await start(base, { t1: geist(Date.now() - 1000) }, { warte: 1800 });
    ok("frischer Block bleibt noch stehen", (await karteVon(s2, "t1")).block != null);
    s2.ende();
    // Termin ist doch da (Antwort ging verloren): Kennung übernehmen
    const s3 = await seite(base, vorbereiten({ db: speicher(meta(), { karte1: geist(Date.now() - 1000) }), pref: { ...aufPlan },
      skript: `window.__mockGoogle = (t) => (t === "create_event" ? { code: "upstream_error", trotzdem: true } : null);` }), { warte: 1200 });
    await s3.js(`claude.use("db").then((db) => db.doc("${PLB}/tasks/karte1").update({ block: null }))`); await wait(300);
    await menue(s3, ".kcard[data-id='karte1']", "Zeit im Kalender blocken"); await wait(1500);
    const c3 = await karteVon(s3, "karte1");
    ok("unklare Antwort, Termin aber angelegt: Karte kennt ihn", !!c3.block?.eventId && !String(c3.block.eventId).startsWith("neu-"), JSON.stringify(c3.block));
    s3.ende();
  },
  // ---------- W6: Serie ab hier ändern ----------
  w6: async (base, ok) => {
    const lauf = async (code, trotzdem, { extra = "", vorher = "" } = {}) => {
      const s = await start(base, {}, { pref: { area: "kalender", view: "woche" }, warte: 1500, skript: `${extra}window.__mockGoogle = (t, i) => (t === "create_event" ? { code: "${code}", trotzdem: ${trotzdem} } : null);` });
      await s.js("(() => { const e = [...document.querySelectorAll('.ev')].find((n) => n.textContent.includes('Trading-Retro')); const r = e.getBoundingClientRect(); for (const t of ['pointerdown', 'pointerup']) e.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: r.left + 10, clientY: r.top + 10, button: 0, buttons: t === 'pointerdown' ? 1 : 0, pointerId: 1 })); e.click(); })()"); await wait(400);
      await s.js("document.getElementById('f-scope-future').click(); document.getElementById('f-title').value = 'Retro neu';" + vorher); await s.klick("#a-save"); await wait(1500);
      const w = (await s.schreibt()).filter((x) => x.tool === "update_event" && x.input.recurrenceData), t = await s.toast();
      s.ende();
      return { w, t };
    };
    const a = await lauf("tool_error", false);
    ok("neue Serie abgelehnt: alte Regel wird zurückgeschrieben", a.w.length === 2 && a.w[1].input.recurrenceData[0] === "RRULE:FREQ=WEEKLY;BYDAY=SU", JSON.stringify(a.w));
    ok("und gemeldet", /alte Serie ist unverändert wiederhergestellt/.test(a.t), a.t);
    const b = await lauf("upstream_error", true);
    ok("Antwort fehlt, neue Serie ist da: nichts zurückgeschrieben", b.w.length === 1 && /Ab diesem Termin geändert/.test(b.t), JSON.stringify(b.w) + b.t);
    // Nachtrag 25.12.2026: die neue Serie beginnt einen Tag früher, gesucht wird an ihrem ersten Tag
    const tagFrueher = "(() => { const d = document.getElementById('f-sdate'), t = new Date(d.value + 'T12:00:00'); t.setDate(t.getDate() - 1); d.value = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); d.dispatchEvent(new Event('change', { bubbles: true })); })()";
    const c = await lauf("upstream_error", true, { vorher: tagFrueher });
    ok("Antwort fehlt, neue Serie liegt an einem anderen Tag: nichts zurückgeschrieben", c.w.length === 1 && /Ab diesem Termin geändert/.test(c.t), JSON.stringify(c.w) + c.t);
    // eine andere Serie mit gleichem Titel (anderer Kalender, andere Uhrzeit) gilt nicht als die neue
    const so = new Date(); so.setDate(so.getDate() - ((so.getDay() + 6) % 7) + 6); so.setHours(9, 0, 0, 0);
    const fremd = `window.__mockExtra = [["Retro neu", "${so.toISOString()}", "${new Date(+so + 36e5).toISOString()}", null, null, { cal: 1, recurringEventId: "anders" }]];`;
    const d = await lauf("upstream_error", false, { extra: fremd });
    ok("Antwort fehlt, nur eine fremde Serie heißt gleich: alte Regel wird zurückgeschrieben", d.w.length === 2 && d.w[1].input.recurrenceData[0] === "RRULE:FREQ=WEEKLY;BYDAY=SU" && /alte Serie ist unverändert wiederhergestellt/.test(d.t), JSON.stringify(d.w) + d.t);
  },
  // ---------- W7: Tagesgrenze ----------
  w7: async (base, ok) => {
    const off = (() => { const d = new Date(); d.setHours(1, 0, 0, 0); d.setDate(d.getDate() + 1); return +d - Date.now(); })(); // nächste Nacht 01:00
    const uhr = `(() => { const D = Date, off = ${off}; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }; })();`;
    const s = await start(base, { t1: karte({ title: "Nachts", myDay: key(Date.now() - 2 * DAY) }) }, { meta: meta({ settings: { dayStart: 240 } }), pref: { area: "planer", planRoute: { kind: "tag" } }, skript: uhr, warte: 1500 });
    await s.klick("#tag-alle-heute"); await wait(400);
    ok("nachts um 1 zählt „Alle auf heute“ noch zum laufenden Tag", (await karteVon(s, "t1")).myDay === heute(), JSON.stringify(await karteVon(s, "t1")));
    await undo(s); await wait(300);
    ok("mit Rückgängig", (await karteVon(s, "t1")).myDay === key(Date.now() - 2 * DAY));
    s.ende();
  },
  // ---------- W9: Speicher voll ----------
  w9: async (base, ok) => {
    const alt = Date.now() - 400 * DAY;
    const s = await start(base, { t1: karte({ title: "offen" }), t2: karte({ title: "alt fertig", bucket: "be", progress: 2, done: true, doneAt: alt }), t3: karte({ title: "neu fertig", bucket: "be", progress: 2, done: true, doneAt: Date.now() - DAY }) },
      { skript: `window.__voll = true; window.__mockDbStoerung = (art, pfad) => (window.__voll && art === "set" && pfad.includes("/tasks/") && Object.keys(window.__db.docs).filter((k) => k.includes("/tasks/")).length >= 3 ? "quota_exceeded" : null);` });
    await s.tippe(".bcol[data-g='ba1'] .bcol-add input", "Passt nicht mehr"); await s.taste("Enter"); await wait(700);
    ok("Dialog mit Ausweg statt Sackgasse", /Speicher voll/.test(await s.text("dialog.ask h2") || "") && /löscht nie von selbst/.test(await s.text("dialog.ask") || ""), await s.text("dialog.ask") || await s.toast());
    ok("die neue Karte bleibt sichtbar, mit Hinweis", (await s.js("document.querySelector('.board').textContent.includes('Passt nicht mehr')")) && /noch nicht gespeichert/.test(await s.text("#pl-note")), await s.text("#pl-note"));
    ok("nichts vorausgewählt, nichts gelöscht", !(await s.js("!!document.querySelector('dialog.ask input:checked')")) && (await s.karten()).length === 3);
    await s.klick("#pz-sichern"); await wait(300);
    ok("Sicherung angeboten", (await s.js("(window.__downloads || []).length")) === 1);
    await s.klick("#pz-g-jahr"); await s.klick("#ask-ok"); await wait(300);
    ok("zweite Rückfrage mit Anzahl", /1 Karte endgültig löschen/.test(await s.text("dialog.ask h2") || ""), await s.text("dialog.ask"));
    ok("vorher ist noch alles da", (await s.karten()).length === 3);
    await s.klick("#ask-ok"); await wait(900);
    const xs = await s.karten();
    ok("nur die gewählte Gruppe weg, neue Karte nachgeschrieben", !xs.some((c) => c.id === "t2") && xs.some((c) => c.id === "t3") && xs.some((c) => c.title === "Passt nicht mehr"), JSON.stringify(xs.map((c) => c.title)));
    ok("Hinweis weg", await s.js("document.getElementById('pl-note').hidden"));
    s.ende();
  },
  // ---------- W10: zwei Fenster ----------
  w10: async (base, ok) => {
    const s = await start(base, { t1: karte({ title: "Beet", note: "" }) });
    // Schreiben eines anderen Geräts, das dieses Fenster noch nicht gesehen hat (ohne Meldung an die Abonnenten)
    await s.js(`(() => { const d = window.__db.docs["${PLB}/tasks/t1"]; d.note = "vom Handy"; window.__db.docs["${PLB}"].settings.pause = 15; })()`);
    await s.klick(".kcard[data-id='t1'] .kchk"); await wait(400);
    await s.klick("#b-settings"); await s.js("(() => { const n = document.getElementById('st-dur'); n.value = '45'; n.dispatchEvent(new Event('change', { bubbles: true })); })()"); await wait(400);
    const c = await karteVon(s, "t1"), m = await s.meta();
    ok("Karte: Notiz vom anderen Gerät und Haken von hier", c.note === "vom Handy" && c.done, JSON.stringify(c));
    ok("Einstellungen: beide Änderungen da", m.settings.pause === 15 && m.settings.defDur === 45, JSON.stringify(m.settings));
    s.ende();
    const s2 = await start(base, { t1: karte({ title: "Beet" }) }, { skript: "window.__mockDbOhneUpdate = true;" });
    await s2.js(`(() => { window.__db.docs["${PLB}/tasks/t1"].note = "vom Handy"; })()`);
    await s2.klick(".kcard[data-id='t1'] .kchk"); await wait(400);
    const c2 = await karteVon(s2, "t1");
    ok("auch ohne feldweises Schreiben (frisch gelesen)", c2.note === "vom Handy" && c2.done, JSON.stringify(c2));
    s2.ende();
  },
  // ---------- S4, S10, S11 ----------
  s4: async (base, ok) => {
    const s = await start(base, { t1: karte({ title: "Lang", durMin: 45, myDay: heute() }) }, { meta: meta({ settings: { buffer: 0.1, workStart: 0, workEnd: 1439, workSet: true } }), pref: { area: "planer", planRoute: { kind: "tag" } }, warte: 1500 });
    await s.klick(".mrow[data-id='t1'] button[aria-label='Zeit im Kalender blocken']"); await wait(1200);
    const b = (await karteVon(s, "t1")).block;
    ok("Block auf 15 Minuten gerundet (45 plus 10 % gibt 60)", b && (b.endMs - b.startMs) / 6e4 === 60, JSON.stringify(b));
    await s.klick("#b-settings");
    await s.js("(() => { const n = document.getElementById('st-end'); n.value = '00:00'; n.dispatchEvent(new Event('change', { bubbles: true })); })()"); await wait(300);
    ok("Ende vor Beginn: Hinweis, nichts geändert", /muss nach dem Beginn liegen/.test(await s.toast()) && (await s.meta()).settings.workEnd === 1439, await s.toast());
    s.ende();
  },
  s11: async (base, ok) => {
    const s = await start(base, { t1: karte({ title: "Fertig", bucket: "be", fromBucket: "ba2", progress: 2, done: true, doneAt: 5, spentMin: 9 }), t2: karte({ title: "Umzug", bucket: "be", progress: 2, done: true, doneAt: 7 }) });
    await menue(s, ".kcard[data-id='t1']", "Kopie anlegen"); await wait(400);
    const c = (await s.karten()).find((x) => x.title === "Fertig (Kopie)");
    ok("Kopie einer erledigten Karte ist offen", c && !c.done && c.progress === 0 && c.bucket === "ba2" && c.spentMin == null, JSON.stringify(c));
    await menue(s, ".kcard[data-id='t2']", "In Plan verschieben", "Umzug"); await wait(400);
    const u = await karteVon(s, "t2");
    ok("Erledigte Karte bleibt beim Planwechsel erledigt", u.plan === "pb" && u.done && u.doneAt === 7, JSON.stringify(u));
    s.ende();
  },
  // ---------- S6, S7 ----------
  s6: async (base, ok) => {
    const b = new Date(); b.setHours(11, 0, 0, 0);
    const roh = { location: "Raum 2", colorId: "5", visibility: "private", transparency: "transparent", reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 30 }] } };
    const extra = `window.__mockExtra = [["Kopierprobe", "${b.toISOString()}", "${new Date(+b + 36e5).toISOString()}", null, null, ${JSON.stringify(roh)}]];`;
    const s = await start(base, {}, { pref: { area: "kalender", view: "tag" }, warte: 1500, skript: extra });
    // S6: Duplizieren übernimmt Ort, Farbe, Sichtbarkeit, „frei“ und die Erinnerung des Termins
    await s.js("(() => { const n = [...document.querySelectorAll('.ev')].find((x) => x.textContent.includes('Kopierprobe')), r = n.getBoundingClientRect(); n.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10, button: 2 })); })()"); await wait(300);
    await s.klick(".pb-mz", "Duplizieren"); await wait(500);
    const kopie = (await s.schreibt()).find((w) => w.tool === "create_event")?.input;
    ok("Duplizieren übernimmt Ort, Farbe, Sichtbarkeit, frei und Erinnerung", !!kopie && kopie.location === "Raum 2" && kopie.colorId === "5" && kopie.visibility === "private" && kopie.availability === "AVAILABILITY_FREE" && kopie.overrideReminders?.[0]?.minutes === 30, JSON.stringify(kopie));
    const hin = "(() => { const e = [...document.querySelectorAll('.ev')].find((n) => n.textContent.includes('Kopierprobe')); const r = e.getBoundingClientRect(); for (const t of ['pointerdown', 'pointerup']) e.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: r.left + 10, clientY: r.top + 10, button: 0, buttons: t === 'pointerdown' ? 1 : 0, pointerId: 1 })); e.click(); })()";
    await s.js(hin); await wait(400);
    ok("Terminfenster hat den Fokus", await s.js("document.getElementById('dlg').contains(document.activeElement)"));
    await s.taste("Backspace"); await wait(300);
    ok("Rücktaste löscht nichts", !(await s.schreibt()).some((w) => w.tool === "delete_event"));
    await s.js("document.activeElement.blur()"); await s.taste("Delete"); await wait(300);
    ok("Entf ohne Fokus im Fenster löscht nichts", !(await s.schreibt()).some((w) => w.tool === "delete_event"));
    await s.js("document.getElementById('dlg').focus()"); await s.taste("Delete"); await wait(500);
    ok("Entf im Fenster löscht", (await s.schreibt()).some((w) => w.tool === "delete_event"));
    s.ende();
  },
  // ---------- S8: Sicherung einspielen ----------
  s8: async (base, ok) => {
    const s = await start(base, { t1: karte({ title: "da" }) });
    await s.klick("#b-settings");
    const daten = { app: "planer-sicherung", version: 1, plans: [planA()], cards: [...Array.from({ length: 24 }, (_, i) => ({ ...karte({ title: "S" + i }), id: "ts" + i })), { ...karte({}), id: "../boese" }], settings: {}, frames: [] };
    await s.js(`(() => { window.__mockDbStoerung = (art, pfad) => (/ts(3|4)$/.test(pfad) ? "unavailable" : null); const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(JSON.stringify(daten))}], "s.json", { type: "application/json" })); const n = document.getElementById("st-import-file"); n.files = dt.files; n.dispatchEvent(new Event("change")); })()`); await wait(400);
    ok("Rückfrage nennt ungültige Einträge", /ungültiger Kennung/.test(await s.text("dialog.ask") || ""), await s.text("dialog.ask"));
    await s.klick("#ask-ok"); await wait(3000);
    ok("Schlussmeldung mit Zahl und Fehlern", /22 von 24 Karten.*2 noch nicht gespeichert/.test(await s.toast()), await s.toast());
    ok("vorhandene Karte bleibt, nichts Fremdes im Pfad", (await s.karten()).some((c) => c.id === "t1") && !(await s.js("Object.keys(window.__db.docs).some((k) => k.includes('boese'))")));
    s.ende();
  },
  // ---------- S14: KI im Posteingang ----------
  s14: async (base, ok) => {
    const lauf = async (o) => { const s = await seite(base, vorbereiten(o), { warte: 1500 }); const v = await s.js("JSON.parse(localStorage.getItem('planer.v1') || '{}').mailKi ?? null"); await s.klick("#b-settings"); const a = await s.js("document.getElementById('st-mailki')?.checked ?? null"), t = await s.text("#st-mailki-info"); s.ende(); return { v, a, t }; };
    const leer = `const __set = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { const v = __set.call(this, k); return k === "planer.v1" && v && !JSON.parse(v).uiAt && !JSON.parse(v).mailKiOffen && !("mailKi" in JSON.parse(v)) ? null : v; };`; // die Attrappe legt planer.v1 immer an: wie leerer Browser
    const neu = await lauf({ db: { docs: {} }, skript: leer });
    ok("neuer Nutzer: aus", neu.a === false, JSON.stringify(neu));
    const best = await lauf({ db: speicher(meta(), {}), skript: leer });
    ok("neuer Browser, aber vorhandene Pläne: bleibt an", best.a === true, JSON.stringify(best));
    const da = await lauf({ db: speicher(meta(), {}), pref: { area: "kalender" } });
    ok("vorhandener Nutzer: bleibt an", da.a === true, JSON.stringify(da));
    ok("Einstellungen sagen, was an das Modell geht", /Betreff und Anriss.*ganze Verlauf/.test(da.t || ""), da.t);
  },
  // ---------- S15: ungesendeter Mailtext ----------
  s15: async (base, ok) => {
    const s = await start(base, {}, { pref: { area: "mail" }, warte: 2000 });
    await s.klick(".pm-compose-btn"); await wait(300);
    await s.js("(() => { const i = document.querySelector('.pm-cw input'); i.value = 'lena@werkstatt.example'; i.dispatchEvent(new Event('input')); const t = document.querySelector('.pm-cw textarea'); t.value = 'Halb fertiger Text'; t.dispatchEvent(new Event('input')); const b = [...document.querySelectorAll('.pm-cw input')].find((n) => /Betreff/.test(n.getAttribute('aria-label') || n.placeholder || n.closest('label')?.textContent || '')); b.value = 'Probe'; b.dispatchEvent(new Event('input')); })()"); await wait(600);
    await s.send("Page.reload"); await wait(3000);
    ok("nach dem Neuladen angeboten", /ungesendete Mail vom letzten Mal/.test(await s.text(".pm-note") || ""), await s.text(".pm-note"));
    await s.klick(".pm-note .pm-link", "Weiterschreiben"); await wait(400);
    ok("Text und Empfänger sind wieder da", (await s.js("document.querySelector('.pm-cw textarea')?.value")) === "Halb fertiger Text" && (await s.js("document.querySelector('.pm-cw input').value")) === "lena@werkstatt.example");
    ok("gesendet wurde nichts", !(await s.schreibt()).some((w) => /send|reply|draft/.test(w.tool)));
    await s.klick(".pm-cw .pm-sendb"); await wait(800);
    ok("nach dem Senden vergessen", (await s.js("localStorage.getItem('planer.mail.offen.v1')")) == null, await s.js("localStorage.getItem('planer.mail.offen.v1')"));
    s.ende();
  },
  // ---------- S19: keine fremden Abrufe ----------
  s19: async (base, ok) => {
    const s = await start(base, {}, { pref: { area: "kalender" } });
    ok("Schrift Inter geladen, ohne fremde Dienste", (await s.js("document.fonts.check('15px Inter')")) && s.netz.some((u) => /inter-latin\.woff2$/.test(u)) && s.netz.every((u) => u.startsWith(base) || /^(data|blob|about):/.test(u)), s.netz.filter((u) => !u.startsWith(base)).join());
    s.ende();
  },
  // ---------- S20: Fehler beim Laden der Pläne ----------
  s20: async (base, ok) => {
    const s = await seite(base, vorbereiten({ db: speicher(meta(), {}), pref: aufPlan, halte: [PLB], skript: "window.__metaFehler = true;" }), { warte: 800 });
    ok("Fehler wird gemeldet statt ewig zu laden", /Pläne und Einstellungen: Speicher nicht erreichbar/.test(await s.text("#pl-note") || ""), await s.text("#pl-note"));
    s.ende();
  },
});
