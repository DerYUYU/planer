// Planer-Bereich (Etappe 4): Pläne, Board mit Spalten und Karten nach dem
// Vorbild von Microsoft Planner. Wird von app.js mit initPlaner(ctx) gestartet.
// Texte aus Speicher und Kalender kommen nur als Text in die Seite.
import * as z from "./zeit.js";
import * as p from "./planer.js";
import * as k from "./karten.js";
import * as zb from "./zeitboard.js";
import * as pf from "./planfilter.js";
import * as lb from "./logbuch.js";
import * as az from "./arbeit.js";
import { initHinweise } from "./hinweise.js";
import { navClock } from "./tagstrahl.js";
import * as L from "./befehle/logik.js";
import { openStore, gleich, mergeWert } from "./speicher.js";
import { h, ico, select, popover, closePopover, menu, ask, swatches } from "./dom.js";
import { initViews } from "./ansichten.js";
import { initCard } from "./karte.js";
import { initMine } from "./meintag.js";
import { initReview } from "./rueckblick.js";
import { initFocus } from "./fokus.js";
import { initSettings } from "./einstellungen.js";
import { erstellePostfach, standText } from "./postfach.js";

const VIEWS = [["board", "Board", "board"], ["raster", "Raster", "table"], ["zeitplan", "Zeitplan", "cal"], ["diagramme", "Diagramme", "chart"]];
const PRIO_ICON = { 4: "bell", 3: "bang", 1: "arrowDown" };
const FCOLS = [["#7986cb", "Lavendel"], ["#33b679", "Salbei"], ["#f6bf26", "Gelb"], ["#f4511e", "Mandarine"], ["#039be5", "Pfau"], ["#8e24aa", "Traube"], ["#616161", "Graphit"]];
const durText = (m) => (m >= 60 ? `${Math.floor(m / 60)} Std${m % 60 ? " " + (m % 60) + " Min" : ""}` : `${m} Min`);
const field = (label, input) => h("label", { class: "fld" }, h("span", { text: label }), input);

export function initPlaner(ctx) {
  const { S, toast, fmtD } = ctx;
  const root = document.getElementById("planview");
  const side = h("aside", { class: "pl-side", id: "pl-side", "aria-label": "Pläne" });
  const top = h("header", { class: "pl-top", id: "pl-top" });
  const note = h("p", { class: "pl-note", id: "pl-note", hidden: true });
  const body = h("div", { class: "pl-body", id: "pl-body" });
  root.textContent = "";
  root.append(side, h("div", { class: "pl-main" }, top, note, body));

  const okRoute = (r) => (r && ["hub", "tag", "rueck", "meine", "plan"].includes(r.kind)
    ? { kind: r.kind, id: typeof r.id === "string" ? r.id : null, view: VIEWS.some(([v]) => v === r.view) ? r.view : "board" } : { kind: "hub" });
  const T = {
    store: null, cards: new Map(), meta: {}, loaded: false, sure: false, note: "",
    route: okRoute(ctx.pref.planRoute), group: k.GROUPS.some(([g]) => g === ctx.pref.planGroup) ? ctx.pref.planGroup : "bucket",
    filter: k.emptyFilter(), sort: { field: "order", dir: 1 }, sched: { mode: "monat", anchor: S.today },
    my: { list: "*", sort: "faellig", done: false, plan: ctx.pref.lastPlan || "" },
    showDone: new Set(), drag: null, pending: false, stale: true,
    day: { key: null, events: [], loading: false, error: false }, dayPlan: null,
  };

  // ---------- Daten ----------
  const P = {
    ctx, T, z, p, k, h, ico, select, popover, menu, ask, swatches, field, durText, FCOLS, views: {},
    plans: () => (Array.isArray(T.meta.plans) ? T.meta.plans : []).filter((x) => x && typeof x.id === "string").map((x) => ({
      ...x, name: String(x.name ?? "Plan"), color: k.PLAN_COLORS.includes(x.color) ? x.color : k.PLAN_COLORS[0],
      buckets: (Array.isArray(x.buckets) ? x.buckets : []).filter((b) => b && typeof b.id === "string").map((b) => ({ ...b, name: String(b.name ?? "Spalte") })),
      labels: x.labels && typeof x.labels === "object" ? x.labels : {},
    })),
    plan: (id) => P.plans().find((x) => x.id === id) || null,
    cards: () => [...T.cards.values()],
    cardsOf: (planId) => [...T.cards.values()].filter((c) => c.plan === planId),
    card: (id) => T.cards.get(id) || null,
    settings: () => k.planSettings(T.meta.settings),
    frames: () => (Array.isArray(T.meta.frames) ? T.meta.frames : []).filter((f) => f && typeof f.id === "string" && Array.isArray(f.days)),
    fColor: (c) => (FCOLS.some(([v]) => v === c) ? c : FCOLS[0][0]),
  };
  /** Heutiger Tag in Mein Tag: vor „Tag beginnt um“ zählt noch der Vortag. */
  P.heute = () => z.planDayKey(Date.now(), P.settings().dayStart || 0);
  /** Angaben für Wochenziele: dieselbe Tagesgrenze wie im Rückblick, ein laufender Timer zählt mit. */
  P.wocheOpt = () => ({ dayStart: P.settings().dayStart || 0, now: Date.now() });

  // ---------- Karten, die der Speicher noch nicht genommen hat ----------
  // Sie bleiben mit ihrem neuen Stand sichtbar und werden wiederholt, statt beim nächsten Abgleich still zu verschwinden.
  const offeneKarten = new Map(); // id → {karte, alt}
  // Pläne und Einstellungen, deren Speichern gescheitert ist: { basis } ist der letzte bestätigte Stand. Der Stand
  // im Fenster bleibt dann stehen und wird wie eine offene Karte nachgeschrieben.
  let metaOffen = null, metaNr = 0;
  let vollGefragt = false;
  const storeErr = (e) => {
    if (e?.code !== "quota_exceeded") { toast("Nicht gespeichert (" + String(e?.code || "Fehler") + ")." + (offeneKarten.size ? " Der Planer versucht es weiter." : "")); return; }
    if (vollGefragt || document.querySelector("dialog[open]")) { toast("Speicher voll. In den Einstellungen unter „Datensicherung“ kannst du Platz schaffen."); return; }
    vollGefragt = true; // je Sitzung einmal von selbst fragen, danach nur noch der Hinweis
    P.platzSchaffen?.();
  };
  const sichere = (c, alt) => {
    const vor = offeneKarten.get(c.id);
    if (vor) vor.karte = c;
    return T.store.putTask(c, alt).then(() => { if (offeneKarten.get(c.id)?.karte === c) { offeneKarten.delete(c.id); render(); } },
      (e) => { const da = offeneKarten.get(c.id); if (T.cards.has(c.id)) offeneKarten.set(c.id, { karte: T.cards.get(c.id), alt: da ? da.alt : alt }); render(); throw e; });
  };
  /** Alle offenen Karten noch einmal schreiben; Ergebnis: Anzahl, die offen bleibt. */
  P.nachschreiben = async () => {
    // je Karte den Eintrag neu holen: während des Wartens kann sie geändert, gespeichert oder gelöscht worden sein
    for (const id of [...offeneKarten.keys()]) { const x = offeneKarten.get(id); if (x) await sichere(x.karte, x.alt).catch(() => {}); }
    if (metaOffen) await metaSichern(T.meta, metaOffen.basis);
    return offeneKarten.size;
  };
  const offenes = () => offeneKarten.size || metaOffen;
  P.offeneKarten = () => offeneKarten.size;
  setInterval(() => { if (offenes()) P.nachschreiben(); }, 30000);
  window.addEventListener("online", () => { if (offenes()) P.nachschreiben(); });

  async function start() {
    T.store = await openStore(window.claude);
    T.note = T.store.note;
    let timer = setTimeout(() => { if (!T.loaded) { T.note = "Die Karten lassen sich gerade nicht laden."; render(); } }, 10000);
    let rawTasks = null, rawMeta = null, tSure = false, mSure = false, moving = false, schemaSeen = false;
    const apply = () => {
      if (rawTasks == null || rawMeta == null) return;
      if (tSure && mSure && !moving) {
        // Umzug aus Etappe 2 erst, wenn beide Stände vom Speicher bestätigt sind
        const r = k.migrate(rawTasks, rawMeta, Date.now());
        if (r.changed) {
          const ch = new Map(r.tasks.map((t) => [t.id, t]));
          // mit dem Stand davor: nur die Änderung geht hinaus, was ein anderes Gerät inzwischen schrieb, bleibt stehen
          const vorMeta = rawMeta, vor = new Map(rawTasks.map((t) => [t.id, t]));
          rawTasks = rawTasks.map((t) => ch.get(t.id) || t);
          rawMeta = r.meta;
          moving = true;
          T.store.setMeta(r.meta, vorMeta).then(() => Promise.all(r.tasks.map((t) => T.store.putTask(t, vor.get(t.id)))))
            .then(() => { if (r.tasks.length) toast(`${r.tasks.length === 1 ? "Eine Aufgabe" : r.tasks.length + " Aufgaben"} aus der alten Liste in den Plan „Eingang“ übernommen.`); }, storeErr)
            .finally(() => { moving = false; });
        }
      }
      if (rawMeta.schema >= 2) schemaSeen = true;
      T.cards = new Map(rawTasks.filter((t) => t && typeof t.id === "string").map((t) => [t.id, k.normCard(t)]));
      for (const [id, x] of offeneKarten) T.cards.set(id, x.karte);
      // ein noch nicht gespeicherter Stand bleibt stehen; was ein anderes Gerät inzwischen geändert hat, kommt dazu
      T.meta = metaOffen ? mergeWert(metaOffen.basis, T.meta, rawMeta) : rawMeta;
      // altes Feld meta.ui (vor dem eigenen Dokument): gilt nur, wenn es neuer ist als der Stand im Browser
      if (rawMeta.ui && typeof rawMeta.ui === "object") ctx.applyUi(rawMeta.ui);
      const erst = !T.sure;
      if (tSure && mSure) { T.loaded = true; T.sure = true; clearTimeout(timer); timer = 0; if (T.store.kind === "db") T.note = ""; }
      else T.loaded = true;
      render(); ctx.schedule();
      if (erst && T.sure) { eingangNachholen(); uiUmzug(); uiNachholen(); kiKlaeren(); setTimeout(() => { P.morgenPruefen(); P.erinnern(); }, 600); }
    };
    T.store.onTasks((list, md) => { if (moving) return; rawTasks = list; if (!md?.fromCache) tSure = true; apply(); },
      (e) => { clearTimeout(timer); timer = 0; T.note = "Karten: Speicher nicht erreichbar (" + String(e?.code || "Fehler") + ")."; render(); });
    T.store.onMeta((m, md) => {
      // ein alter Stand ohne Pläne darf einen schon umgezogenen nicht ersetzen
      if (moving || (schemaSeen && !(m?.schema >= 2))) return;
      rawMeta = m || {}; if (!md?.fromCache) mSure = true; apply();
    }, (e) => { clearTimeout(timer); timer = 0; T.note = "Pläne und Einstellungen: Speicher nicht erreichbar (" + String(e?.code || "Fehler") + ")."; render(); });
    T.store.onUi((u, md) => {
      if (u && typeof u === "object") { uiDa = true; ctx.applyUi(u); } else if (!md?.fromCache) uiDa = false;
      if (!md?.fromCache) uiSure = true;
      kiKlaeren();
      uiUmzug(); uiNachholen();
    }, () => {});
  }
  // ---------- Oberflächen-Einstellungen: eigenes Dokument, nie zusammen mit Plänen ----------
  let uiSure = false, uiDa = null, uiWarte = false, uiUmgezogen = false;
  // Ohne eigenes Dokument stehen ältere Einstellungen vielleicht noch in meta.ui: dann erst schreiben, wenn auch die Pläne da sind.
  const uiBereit = () => uiSure && (uiDa !== false || T.sure);
  /** Änderung aus der Zeit vor dem bestätigten Stand nachholen, abgeglichen mit dem, was inzwischen ankam. */
  function uiNachholen() {
    if (!uiWarte || !uiBereit()) return;
    uiWarte = false;
    if (ctx.uiOffen()) T.store.setUi(ctx.uiShared()).catch(() => {});
  }
  const kiKlaeren = () => { if (T.sure && uiSure) ctx.mailKiKlaeren(uiDa === true || P.plans().length > 0 || T.cards.size > 0); };
  // ---------- Arbeitszeiten ----------
  P.arbeit = () => P.settings().arbeit || null;
  /** Belegte Zeit für jede Planung: Termine und eingetragene Arbeitszeiten dieser Tage. */
  P.belegt = (events, keys) => [...p.busyFrom(events), ...az.arbeitszeiten(P.arbeit(), keys)];
  /** Umzug aus dem alten Feld meta.ui: sobald beide Stände bestätigt sind und es das eigene Dokument noch nicht gibt. */
  function uiUmzug() {
    if (uiUmgezogen || !T.sure || !uiSure || uiDa !== false || T.store?.kind !== "db") return;
    uiUmgezogen = true;
    const alt = T.meta.ui;
    if (!alt || typeof alt !== "object") return; // nichts umzuziehen: das Dokument entsteht bei der ersten Änderung
    ctx.applyUi(alt); // gilt nur, wenn neuer als der Stand im Browser
    uiWarte = false;
    T.store.setUi(ctx.uiShared()).catch(() => {});
  }

  // Sammelt Kartenänderungen für ein gemeinsames Rückgängig (P.withUndo)
  let gruppe = null;
  const putCard = (c) => {
    const alt = T.cards.get(c.id) || null;
    if (gruppe && !gruppe.vorher.has(c.id)) gruppe.vorher.set(c.id, alt);
    T.cards.set(c.id, c); render(); ctx.schedule();
    return sichere(c, alt).catch(storeErr);
  };
  const sammle = (fn) => {
    const g = gruppe = { vorher: new Map(), nachher: new Map(), hinweis: [] };
    try { fn(); } finally { gruppe = null; }
    for (const id of g.vorher.keys()) g.nachher.set(id, T.cards.get(id));
    return g;
  };
  /** Änderungen einer Gruppe zurücknehmen: nur Felder, die seitdem niemand geändert hat, und Folgekarten, die unberührt sind. */
  function zurueck(g) {
    for (const [id, alt] of g.vorher) {
      const c = T.cards.get(id), neu = g.nachher.get(id);
      if (!c || !neu) continue;
      if (!alt) { // bei der Aktion entstanden (nächste Wiederholung)
        if (gleich(c, neu)) { T.cards.delete(id); offeneKarten.delete(id); T.store.deleteTask(id).catch(storeErr); }
        continue;
      }
      const n = { ...c };
      for (const f of new Set([...Object.keys(alt), ...Object.keys(neu)])) if (!gleich(alt[f], neu[f]) && gleich(c[f], neu[f])) n[f] = alt[f];
      // den Plan oder die Spalte von damals gibt es nicht mehr: die Karte bleibt, wo sie jetzt ist
      const pl = P.plan(n.plan);
      if (n.plan && !pl) { n.plan = c.plan; n.bucket = c.bucket; n.order = c.order; }
      else if (pl && !pl.buckets.some((b) => b.id === n.bucket)) { n.bucket = c.bucket; n.order = c.order; }
      if (gleich(n, c)) continue;
      putCard(k.normCard(n));
      titelNachziehen(n, c);
    }
    render(); ctx.schedule();
  }
  /**
   * Mehrere Kartenänderungen (fn) mit einer Meldung und einem gemeinsamen Rückgängig. text: Meldung oder Funktion, die sie
   * danach liefert (leer: keine Meldung); zuerst: läuft beim Rückgängig vor den Karten, etwa um eine Spalte wieder anzulegen.
   */
  P.withUndo = (text, fn, zuerst) => {
    const g = sammle(fn);
    const t = [typeof text === "function" ? text() : text, ...g.hinweis].filter(Boolean).join(" · ");
    if (t && (g.vorher.size || zuerst)) toast(t, () => { zuerst?.(); zurueck(g); });
    return g;
  };
  /** Titel des Zeitblocks im Kalender nachziehen (✓ bei erledigten), ohne eigene Meldung bei Erfolg. */
  function titelNachziehen(n, c) {
    if (n.title === c.title && n.done === c.done) return;
    const b = P.blockOf(n);
    if (b?.eventId && S.mcp && (!b.e || ctx.editable(b.e))) ctx.write("update_event", { calendarId: b.calId, eventId: b.eventId, summary: p.blockSummary(n.title, n.done) }, null);
  }
  /** Karte aus einer Sicherung schreiben (normiert, ohne Zeitblock-Nachzug und ohne eigene Meldung): true, wenn gespeichert. */
  P.putCardRaw = (c) => {
    const n = k.normCard(c), alt = T.cards.get(n.id) || null;
    T.cards.set(n.id, n); render(); ctx.schedule();
    return sichere(n, alt).then(() => true, () => false);
  };
  /** Karten endgültig löschen (nur „Platz schaffen“, nach ausdrücklicher Rückfrage). Ergebnis: Anzahl der gelöschten. */
  P.loescheKarten = async (ids) => {
    let n = 0;
    for (const id of ids) {
      if (!P.card(id)?.done) continue; // inzwischen wieder geöffnet
      try { await T.store.deleteTask(id); T.cards.delete(id); offeneKarten.delete(id); n++; } catch { /* bleibt stehen */ }
    }
    render(); ctx.schedule();
    return n;
  };
  // ---------- Postfach (Karten-Aufträge aus Gmail, src/postfach.js) ----------
  let postfach = null, postfachStand = null;
  /** Stand für die Einstellungen; null ohne Verbindung zu Gmail. */
  P.postfachStand = () => (postfach ? postfachStand : null);
  P.postfachText = () => (postfach ? standText(postfachStand) : "Postfach: aus, weil diese Ansicht keine Verbindung zu Gmail hat.");
  /** „Jetzt prüfen“: hebt einen Rückzug auf und prüft sofort. */
  P.postfachPruefen = () => postfach?.lauf({ vonHand: true });
  function startePostfach(gmail) {
    if (postfach || !gmail) return;
    const lesen = () => { try { return JSON.parse(localStorage.getItem("planer.postfach") || "null"); } catch { return null; } };
    postfach = erstellePostfach({
      gmail,
      bereit: () => T.sure && T.store?.kind === "db",
      sichtbar: () => document.visibilityState === "visible",
      plans: () => P.plans(),
      cards: () => P.cards(),
      // anders als putCard: wirft, wenn der Speicher nicht schreibt (dann bleibt die Mail liegen), und überschreibt nie
      schreibe: async (c) => { const n = k.normCard(c); if (!(await T.store.createTask(n))) return false; T.cards.set(n.id, n); render(); ctx.schedule(); return true; },
      speicher: { lesen, schreiben: (st) => { try { localStorage.setItem("planer.postfach", JSON.stringify(st)); } catch { /* egal */ } } },
      onStand: (st) => {
        // Rückzug beim Wegräumen einmal melden: sonst merkt man ihn erst in den Einstellungen
        if (st.pause === "aufraeumen" && postfachStand?.pause !== "aufraeumen") toast("Das Postfach braucht dich: Gmail hat einen Schritt nicht erlaubt. Mehr in den Einstellungen unter Postfach.");
        postfachStand = st; P.zeigePostfach?.();
      },
      onNeu: (karten) => toast(karten.length === 1 ? `Postfach: neue Karte „${karten[0].title.slice(0, 80)}“` : `Postfach: ${karten.length} neue Karten`),
    });
    postfachStand = postfach.stand();
    // zurück im Fenster: eine fällige Prüfung nachholen
    document.addEventListener("visibilitychange", () => postfach.takt());
    // ohne dauerhaften Speicher nie abholen: die Karte wäre beim Schließen weg, die Mail schon im Papierkorb
    const nurSpeicher = () => { if (T.store?.kind === "memory") postfach.aus("weil die Karten in dieser Ansicht nicht gespeichert werden."); else if (!T.store) setTimeout(nurSpeicher, 500); };
    const schalte = () => { if (ctx.pref.postfachAus) postfach.aus("auf diesem Gerät abgeschaltet."); else { postfach.start(); nurSpeicher(); } };
    /** Abholen auf diesem Gerät ein- oder ausschalten (bleibt im Browser gemerkt). */
    P.postfachAn = (an) => { ctx.pref.postfachAus = !an; ctx.savePref(true); schalte(); };
    schalte();
  }

  // Erst schreiben, wenn der Stand vom Speicher bestätigt ist, sonst landen leere oder alte Pläne,
  // Einstellungen und Frames darin. Übertragen wird nur, was sich geändert hat (speicher.js).
  const LAEDT = "Der Planer lädt noch. Bitte gleich noch einmal.";
  P.saveMeta = (m) => {
    if (!T.sure) { toast(LAEDT); return Promise.resolve(false); }
    // Stand davor in derselben Form (bereinigte Pläne), damit nur echte Änderungen hinausgehen
    const alt = { ...T.meta, ...(T.meta.plans ? { plans: m.plans === T.meta.plans ? T.meta.plans : P.plans() } : {}) };
    const basis = T.meta;
    T.meta = m; render(); ctx.schedule();
    return metaSichern(alt, basis, true);
  };
  // Verglichen wird im Speicher immer gegen den letzten bestätigten Stand (speicher.js), auch beim Nachschreiben.
  const metaSichern = (alt, basis, laut) => {
    const nr = ++metaNr;
    return T.store.setMeta(T.meta, alt).then(() => { if (nr === metaNr && metaOffen) { metaOffen = null; render(); } return true; },
      () => { metaOffen = metaOffen || { basis }; if (laut) toast("Noch nicht gespeichert. Der Planer versucht es weiter."); render(); return false; });
  };
  P.savePlan = (plan) => P.saveMeta({ ...T.meta, plans: P.plans().map((x) => (x.id === plan.id ? plan : x)) });
  /**
   * Einzelne Felder eines Plans ändern, immer auf dem aktuellen Stand: Menüs und Dialoge halten einen alten Plan fest.
   * felder: Objekt oder Funktion (Plan → Objekt oder null); undefined entfernt ein Feld.
   */
  P.updatePlan = (id, felder) => {
    const pl = P.plan(id);
    if (!pl) { toast("Den Plan gibt es nicht mehr."); return Promise.resolve(false); }
    const f = typeof felder === "function" ? felder(pl) : felder;
    if (!f) return Promise.resolve(false);
    const n = { ...pl, ...f };
    for (const x of Object.keys(f)) if (f[x] === undefined) delete n[x];
    return P.savePlan(n);
  };
  const updateBuckets = (id, fn) => P.updatePlan(id, (pl) => ({ buckets: fn(pl.buckets) }));
  const moveBucket = (id, bucketId, schritt) => updateBuckets(id, (bs) => { const i = bs.findIndex((b) => b.id === bucketId); return i < 0 ? bs : k.moveItem(bs, i, Math.max(0, Math.min(bs.length - 1, i + schritt))); });

  /** Karte ändern. Hält Fortschritt und „erledigt“ im Takt und zieht den Zeitblock im Kalender nach. */
  P.patchCard = (id, patch) => {
    if (gruppe) return patchJetzt(id, patch);
    let n = null;
    const g = sammle(() => { n = patchJetzt(id, patch); });
    if (g.hinweis.length) toast(["Erledigt", ...g.hinweis].join(" · "), () => zurueck(g)); // nächste Wiederholung angelegt
    return n;
  };
  function patchJetzt(id, patch) {
    const c = T.cards.get(id);
    if (!c) return null;
    // Spalte „Erledigt“: abgehakt dorthin, wieder geöffnet zurück (und Ziehen hinein/heraus ändert den Status)
    const pl = c.plan && P.plan(c.plan);
    if (pl && !(patch.plan && patch.plan !== c.plan)) patch = { ...patch, ...k.doneColumnPatch(c, patch, pl, P.cards()) };
    const n = { ...c, ...patch };
    if (patch.progress === 2 && !c.done) Object.assign(n, k.finishPatch(c, Date.now()), patch.spentMin != null ? { spentMin: patch.spentMin } : {});
    if ("progress" in patch) { n.done = n.progress === 2; n.doneAt = n.done ? (patch.doneAt ?? ((c.done && c.doneAt) || Date.now())) : null; if (!n.done) { n.discarded = false; n.discardReason = ""; } }
    if (n.start && n.due && z.diffDays(n.start, n.due) < 0) { if ("due" in patch) n.start = n.due; else n.due = n.start; }
    if (JSON.stringify(n) === JSON.stringify(c)) return c;
    putCard(n);
    // wiederkehrende Karte: beim Erledigen die nächste anlegen
    if (n.done && !c.done && n.repeat) {
      const next = k.nextCard({ ...n, bucket: c.bucket, fromBucket: c.fromBucket, order: c.order }, p.newId(), Date.now(), P.heute(), pl);
      if (next) { putCard(k.normCard(next)); gruppe?.hinweis.push(`Nächste Wiederholung fällig ${dueText(next.due)}`); }
    }
    titelNachziehen(n, c);
    return n;
  }
  /** Timer der Karte starten oder stoppen; ein anderer laufender Timer wird dabei beendet. */
  // Logbuch-Regel: beim Stoppen verschmelzen Pausen unter 10 Min. mit dem vorigen Eintrag
  P.toggleTimer = (id) => { const now = Date.now(); for (const x of k.toggleTimer(P.cards(), id, now)) P.patchCard(x.id, x.patch.timeLog ? { ...x.patch, timeLog: lb.mergeLog(x.patch.timeLog) } : x.patch); };
  P.timerBtn = (card, size = 14) => {
    const run = k.runningCard([card]) ? card.runningSince : null;
    if (card.done && !run) return null;
    return h("button", { type: "button", class: "ktimer" + (run ? " on" : ""), "aria-pressed": String(!!run), data: { id: card.id }, "aria-label": run ? "Zeiterfassung stoppen" : "Zeiterfassung starten", title: run ? "Stoppen" : "Zeit erfassen",
      onclick: (ev) => { ev.stopPropagation(); P.toggleTimer(card.id); } }, ico(run ? "stop" : "play", size), run ? h("span", { class: "tt", data: { since: String(run) }, text: k.clockText(Date.now() - run) }) : null);
  };
  // kleine Uhr in der Navigation (alle Bereiche): zeigt die laufende Karte, Klick führt zu Mein Tag
  const navBtn = document.getElementById("nav-timer");
  if (navBtn) navBtn.onclick = () => { ctx.setArea("planer"); go({ kind: "tag" }); };
  P.updateNavClock = () => {
    if (!navBtn) return;
    const nc = navClock(P.cards(), Date.now(), k.clockText);
    if (navBtn.hidden !== !nc) navBtn.hidden = !nc;
    if (!nc) return;
    const txt = (sel, t) => { const e = navBtn.querySelector(sel); if (e && e.textContent !== t) e.textContent = t; };
    txt("b", nc.text); txt(".nc-mini", nc.text); txt("small", nc.title);
    navBtn.dataset.id = nc.id;
    const tip = nc.label + " · zu Mein Tag";
    if (navBtn.title !== tip) { navBtn.title = tip; navBtn.setAttribute("aria-label", tip); }
  };
  // jede Sekunde nur die Anzeigen der laufenden Timer neu schreiben
  setInterval(() => { P.updateNavClock(); const now = Date.now(); for (const e of document.querySelectorAll(".ktimer .tt[data-since]")) { const t = k.clockText(now - Number(e.dataset.since)); if (e.textContent !== t) e.textContent = t; } }, 1000);
  /** Meldung nach dem Abhaken oder Wiederöffnen. */
  const doneText = (card, n) => (!n ? "" : n.done ? (!card.done && card.spentMin == null && n.spentMin != null ? `Erledigt · ${durText(n.spentMin)} eingetragen` : "Erledigt") : k.PROGRESS[n.progress] && n.progress ? k.PROGRESS[n.progress] : "Wieder offen");
  /** Fortschritt setzen, mit Meldung und Rückgängig, das alles zurückstellt (Spalte, Reihenfolge, Zeiten, Folgekarte). */
  P.setProgress = (id, progress) => {
    const card = P.card(id);
    let n = null;
    if (card) P.withUndo(() => doneText(card, n), () => { n = P.patchCard(id, { progress }); });
    return n;
  };
  P.toggleDone = (karte) => {
    const card = P.card(karte.id) || karte;
    const n = P.setProgress(card.id, card.done ? 0 : 2);
    if (n && k.askSpent(n, n.done && !card.done)) askSpent(n);
    if (n?.done && !card.done && n.bucket !== card.bucket) setTimeout(render, k.REWARD_MS + 50); // nach der Belohnung in „Erledigt“ zeigen
  };
  // Kleine, nicht blockierende Abfrage unten rechts; trägt nur nach, Escape oder Überspringen lässt das Feld leer.
  let spentBox = null;
  const closeSpent = () => { spentBox?.remove(); spentBox = null; document.removeEventListener("keydown", spentKey, true); };
  const spentKey = (ev) => { if (ev.key === "Escape" && spentBox) { ev.stopPropagation(); closeSpent(); } };
  const askSpent = (card) => {
    closeSpent();
    const save = (v) => { const m = k.spentOk(v); if (m) { const c = P.card(card.id); if (c && c.spentMin == null) P.patchCard(card.id, { spentMin: m }); } closeSpent(); };
    const num = h("input", { type: "number", min: "1", max: "1440", step: "5", inputmode: "numeric", "aria-label": "Gebrauchte Minuten", placeholder: "Min.",
      onkeydown: (ev) => { if (ev.key === "Enter") { ev.preventDefault(); save(num.value); } } });
    spentBox = h("div", { class: "spent-ask", role: "group", "aria-label": "Zeit nachtragen" },
      h("div", { class: "sa-t", text: "Wie lange hat es gedauert?" }),
      h("div", { class: "sa-q" }, k.spentChoices(card.durMin).map((m) => h("button", { type: "button", onclick: () => save(m), text: m === k.spentOk(card.durMin) ? `${m} Min. (geplant)` : `${m} Min.` }))),
      h("div", { class: "sa-r" }, num, h("button", { type: "button", onclick: () => save(num.value), text: "Eintragen" }), h("button", { type: "button", class: "sa-skip", onclick: closeSpent, text: "Überspringen" })));
    document.body.append(spentBox);
    document.addEventListener("keydown", spentKey, true);
  };
  // ---------- Eingang: Schnell-Eingabe (Strg+Umschalt+E), jede Zeile wird eine Karte ----------
  let inBox = null, inBack = null;
  // systemweit: in der installierten App meldet der Planer Strg+Umschalt+E bei Windows an (Erlaubnis „Kürzel“).
  // Kam der Druck aus einem anderen Programm, geht das Fenster nach dem Notieren wieder weg.
  const EG_KUERZEL = "Control+Shift+E";
  let egDesk = null, egGlobal = false, egAusSystem = false;
  const closeEingang = () => {
    if (!inBox) return; inBox.remove(); inBox = null; if (inBack?.isConnected) inBack.focus?.(); inBack = null;
    if (egAusSystem) { egAusSystem = false; egDesk?.window?.hide?.().catch(() => {}); }
  };
  /** Meldet das Kürzel bei Windows an. fragen: nur nach einem Klick darf die App um Erlaubnis bitten.
   *  Antwort: granted, prompt (noch nicht erlaubt), denied, busy (schon belegt) oder unavailable (keine App). */
  P.eingangSystem = async (fragen) => {
    try { egDesk = await window.claude?.use?.("desktop"); } catch { egDesk = null; }
    const d = egDesk;
    if (!d?.globalShortcut?.register || !d.permissions?.state) return "unavailable";
    if (egGlobal) return "granted";
    let st = "unavailable";
    try { st = await d.permissions.state("shortcuts"); } catch { /* bleibt unavailable */ }
    if (st === "unavailable" || st === "denied" || (st === "prompt" && !fragen)) return st;
    try {
      egGlobal = !!(await d.globalShortcut.register(EG_KUERZEL, async () => {
        const vorne = document.hasFocus();
        await d.window.show().catch(() => {});
        if (inBox) { inBox.querySelector("textarea").focus(); return; }
        P.openEingang(); egAusSystem = !vorne;
      }));
    } catch (e) { return /^EPERM/.test(String(e?.message)) ? "denied" : "unavailable"; }
    return egGlobal ? "granted" : "busy";
  };
  P.eingangSystemAus = async () => { if (egGlobal) await egDesk?.globalShortcut?.unregister(EG_KUERZEL).catch(() => {}); egGlobal = false; };
  P.eingangSystemAn = () => egGlobal;
  P.eingangSystemRechte = () => egDesk?.permissions?.manage?.().catch(() => {});
  if (ctx.pref.eingangSystem) P.eingangSystem(false).then((r) => {
    // nach einem Update fragt die App die Erlaubnis neu ab
    if (r === "prompt") toast("Strg+Umschalt+E für ganz Windows bitte einmal in den Einstellungen unter App wieder einschalten.");
  });
  P.openEingang = () => {
    if (inBox) { inBox.querySelector("textarea").focus(); return; }
    const ziel = k.eingangZiel(P.plans());
    inBack = document.activeElement;
    const ta = h("textarea", { id: "eg-text", rows: "3", maxlength: "20000", placeholder: "Einfall notieren …", "aria-label": "Einfälle, eine Karte je Zeile",
      onkeydown: (ev) => {
        if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); closeEingang(); }
        else if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); save(); }
      } });
    const save = () => {
      const titles = k.braindump(ta.value);
      if (!titles.length) { closeEingang(); return; }
      if (!T.sure) {
        // Stand noch nicht bestätigt: merken und nach dem Laden anlegen (auch über einen Neustart hinweg)
        egWarte([...egWarte(), ...titles]);
        closeEingang();
        toast("Der Planer lädt noch. Der Einfall wird gleich nach dem Laden notiert.");
        return;
      }
      const made = notiere(titles);
      if (!made) return;
      closeEingang();
      toast(made.length === 1 ? `Im Eingang notiert: „${made[0].title}“` : `${made.length} Einfälle im Eingang notiert`);
    };
    inBox = h("div", { class: "spent-ask eingang", id: "eingang-box", role: "dialog", "aria-label": "In den Eingang" },
      h("div", { class: "sa-t" }, ico("plus", 14), " In den Eingang",
        h("span", { class: "eg-ziel", text: ziel ? `${ziel.plan.name} · ${k.EINGANG_SPALTE}` : `neuer Plan „${k.EINGANG_SPALTE}“` })),
      ta,
      h("div", { class: "sa-r" },
        h("span", { class: "eg-hint", text: "Enter speichert, Umschalt+Enter neue Zeile" }),
        h("button", { type: "button", class: "sa-skip", onclick: closeEingang, text: "Schließen" }),
        h("button", { type: "button", id: "eg-save", class: "eg-save", onclick: save, text: "Notieren" })));
    document.body.append(inBox);
    ta.focus();
  };
  /** Einfälle als Karten in den Eingang legen; null, wenn das nicht ging (nur mit bestätigtem Stand). */
  function notiere(titles) {
    // gibt es weder „Allgemeine To-dos“ noch „Eingang“, entsteht der Plan „Eingang“, damit kein Einfall verloren geht
    if (!k.eingangZiel(P.plans()) && !createPlan(k.EINGANG_SPALTE)) return null;
    const z = k.eingangZiel(P.plans(), p.newId().replace(/^t/, "b"));
    if (!z) { toast("Der Eingang ließ sich nicht anlegen."); return null; }
    if (z.buckets) P.updatePlan(z.plan.id, { buckets: z.buckets });
    const keep = ctx.pref.lastPlan; // die Schnell-Eingabe soll den zuletzt genutzten Plan nicht verstellen
    const made = titles.map((title) => P.createCard({ title, plan: z.plan.id, bucket: z.bucket })).filter(Boolean);
    ctx.pref.lastPlan = keep; ctx.savePref();
    return made;
  }
  /** Warteschlange der Einfälle vor dem Laden (im Browser gemerkt, sonst nur im Fenster): ohne Wert lesen, mit Wert ersetzen. */
  let egRam = [], egNurRam = false; // egNurRam: der Browser nahm den letzten Stand nicht an, dann gilt egRam
  function egWarte(neu) {
    if (neu === undefined) {
      if (!egNurRam) try { const v = JSON.parse(localStorage.getItem("planer.eingangWarte") || "null"); if (Array.isArray(v)) return v.filter((x) => typeof x === "string"); } catch { /* dann gilt egRam */ }
      return egRam;
    }
    egRam = neu;
    try { if (neu.length) localStorage.setItem("planer.eingangWarte", JSON.stringify(neu)); else localStorage.removeItem("planer.eingangWarte"); egNurRam = false; } catch { egNurRam = true; }
    return neu;
  }
  function eingangNachholen() {
    if (T.store?.kind !== "db") return; // ohne Datenspeicher ginge die Karte beim Schließen verloren: weiter warten
    const titles = egWarte();
    if (!titles.length) return;
    egWarte([]);
    const made = notiere(titles);
    if (!made) { egWarte(titles); return; }
    toast(made.length === 1 ? `Nach dem Laden im Eingang notiert: „${made[0].title}“` : `Nach dem Laden ${made.length} Einfälle im Eingang notiert`);
  }
  // gilt in allen Bereichen, auch in Eingabefeldern; offene Fenster (Dialoge) haben Vorrang
  window.addEventListener("keydown", (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || !ev.shiftKey || ev.altKey || (ev.code !== "KeyE" && ev.key?.toLowerCase() !== "e")) return;
    if (egGlobal) { ev.preventDefault(); return; } // das systemweite Kürzel übernimmt
    if (document.querySelector("dialog[open]")) return;
    ev.preventDefault(); ev.stopPropagation();
    if (inBox) closeEingang(); else P.openEingang();
  }, true);
  P.createCard = (init) => {
    const plan = P.plan(init.plan);
    if (!plan || !plan.buckets.length) return null;
    const bucket = plan.buckets.some((b) => b.id === init.bucket) ? init.bucket : plan.buckets[0].id;
    const last = P.cardsOf(plan.id).filter((c) => c.bucket === bucket).reduce((m, c) => Math.max(m, c.order), 0);
    const c = k.normCard({
      id: p.newId(), title: String(init.title || "").trim().slice(0, 500) || "(Ohne Titel)", note: String(init.note || "").slice(0, 5000),
      plan: plan.id, bucket, order: last + k.ORDER_STEP, progress: init.progress || 0, prio: init.prio || 2,
      start: init.start || null, due: init.due || null, durMin: init.durMin || null, labels: init.labels || [],
      checklist: [], links: [], comments: [], createdAt: Date.now(), block: null,
      ...(init.source && typeof init.source === "object" ? { source: init.source } : {}), ...(init.myDay ? { myDay: init.myDay } : {}),
    });
    ctx.pref.lastPlan = plan.id; ctx.savePref();
    putCard(c);
    return c;
  };
  /** Karte verwerfen: bleibt mit Zeit und Inhalt erhalten, gilt als erledigt und wandert (falls vorhanden) nach „Erledigt“. */
  P.discardCard = async (card) => {
    const plan = P.plan(card.plan), to = plan && k.discardBucket(card, plan), name = plan?.buckets.find((x) => x.id === to)?.name;
    const v = await ask({ title: "Karte verwerfen?", text: `„${card.title}“ bleibt erhalten und gilt als erledigt${to && to !== card.bucket ? `, sie wandert in die Spalte „${name}“` : ""}. Wieder öffnen ist jederzeit möglich.`, ok: "Verwerfen", kind: "warn", build: (box) => {
      const inp = h("input", { type: "text", id: "kd-reason", maxlength: "300", placeholder: "Grund (optional)", "aria-label": "Grund" });
      box.append(inp);
      return () => ({ reason: inp.value });
    } });
    if (!v) return false;
    const c = P.card(card.id) || card;
    let n = null;
    P.withUndo("Karte verworfen", () => { n = P.patchCard(c.id, k.discardPatch(c, v.reason, plan, P.cards(), Date.now())); });
    return !!n;
  };
  P.deleteCard = async (card) => {
    if (!k.isEmptyCard(P.card(card.id) || card)) { toast("Nur leere Karten lassen sich löschen. Bitte verwerfen."); return false; }
    const b = P.blockOf(card);
    const v = await ask({ title: "Karte löschen?", text: `„${card.title}“ wird gelöscht. Das lässt sich nicht rückgängig machen.`, ok: "Löschen", kind: "warn", build: b?.eventId ? (box) => {
      const cb = h("input", { type: "checkbox", id: "kd-delblock", checked: true });
      box.append(h("label", { class: "chk" }, cb, " Zeitblock im Kalender auch löschen"));
      return () => ({ block: cb.checked });
    } : null });
    if (!v) return false;
    // während der Rückfrage kann ein anderes Fenster Inhalt ergänzt haben: dann bleibt die Karte
    const jetzt = P.card(card.id);
    if (jetzt && !k.isEmptyCard(jetzt)) { toast("Die Karte hat inzwischen Inhalt und bleibt. Bitte verwerfen."); return false; }
    T.cards.delete(card.id); offeneKarten.delete(card.id); render(); ctx.schedule();
    await T.store.deleteTask(card.id).catch(() => toast("Löschen nicht gespeichert."));
    if (b?.eventId && v.block) {
      if (b.e) ctx.removeLocalEvent(b.e);
      for (const x of [b, ...(Array.isArray(card.parts) ? card.parts : [])]) if (x.eventId) await ctx.write("delete_event", { calendarId: x.calId, eventId: x.eventId }, "Karte und Zeitblock gelöscht");
    } else toast("Karte gelöscht");
    return true;
  };

  /** Kopie als neue offene Karte: Inhalt ja, aber kein Fortschritt, kein Zeitblock und keine erfassten Zeiten. */
  P.copyCard = (id) => {
    const c = P.card(id), plan = c && P.plan(c.plan);
    if (!plan) return null;
    // die Kopie ist offen: nie in „Erledigt“ und nie in eine Spalte, die es nicht mehr gibt
    const erl = k.doneBucketId(plan), gut = (b) => b && b !== erl && plan.buckets.some((x) => x.id === b);
    const bucket = [c.bucket, c.fromBucket].find(gut) || plan.buckets.find((b) => b.id !== erl)?.id;
    const n = P.createCard({ title: c.title + " (Kopie)", note: c.note, plan: c.plan, bucket, prio: c.prio, start: c.start, due: c.due, durMin: c.durMin, labels: c.labels });
    return n && P.patchCard(n.id, { checklist: c.checklist.map((x) => ({ ...x, id: p.newId(), done: false })), links: c.links, showChecklist: c.showChecklist });
  };
  /** Karte in einen anderen Plan legen, mit Rückgängig. Die Nummern der Labels bleiben und behalten ihre Farbe. */
  P.moveToPlan = (id, planId) => {
    const c = P.card(id), to = P.plan(planId), patch = c && to && to.id !== c.plan ? k.planMove(c, to, P.cards()) : null;
    if (patch) P.withUndo(`In „${to.name}“ verschoben`, () => P.patchCard(id, patch));
  };

  // ---------- Zeitblöcke im Kalender ----------
  let blockCache = null;
  const blocks = () => {
    if (!blockCache) { blockCache = p.findBlocks(ctx.allEvents()); queueMicrotask(() => { blockCache = null; }); }
    return blockCache;
  };
  P.blocks = blocks;
  let byIdCache = null;
  const eventsById = () => {
    if (!byIdCache) { byIdCache = new Map(ctx.allEvents().map((e) => [e.id, e])); queueMicrotask(() => { byIdCache = null; }); }
    return byIdCache;
  };
  /** Geladener Termin des Hauptblocks: über die gespeicherte Kennung, sonst über die Markierung. */
  const evOf = (card) => (card.block?.eventId ? eventsById().get(card.block.eventId) || null : blocks().get(card.id) || null);
  /** Zeitblock einer Karte: aus den geladenen Terminen, sonst aus dem Merker an der Karte. */
  P.blockOf = (card) => {
    const e = evOf(card);
    const real = (id) => (typeof id === "string" && !id.startsWith("neu-") ? id : null);
    if (e) return { startMs: e.startMs, endMs: e.endMs, calId: e.calId, eventId: real(e.id) || card.block?.eventId || null, e };
    const b = card.block;
    return b && Number.isFinite(b.startMs) ? { startMs: b.startMs, endMs: b.endMs, calId: b.calId, eventId: b.eventId || null, e: null } : null;
  };
  function blockCal() {
    const set = P.settings().blockCal;
    if (set && S.cals.some((c) => c.id === set)) return set;
    const pl = S.cals.find((c) => String(c.summary ?? "").trim().toLowerCase() === "planer");
    if (pl) return pl.id;
    const main = S.cals.find((c) => ctx.writable(c.id) && !c.id.includes("#") && !c.id.includes("@group."))
      || S.cals.find((c) => ctx.writable(c.id)) || S.cals.find((c) => !c.id.includes("#"));
    return main?.id || "";
  }
  P.blockCal = blockCal;
  const ownBlockCal = () => String(S.cals.find((c) => c.id === blockCal())?.summary ?? "").trim().toLowerCase() === "planer";

  const BLOCK_WARTE = 90000; // so lange gilt ein Block ohne Kennung als „wird gerade angelegt“
  /** Zeitblock anlegen. Hat die Karte schon einen, wird dieser verschoben statt ein zweiter angelegt (Befund 4). */
  P.createBlock = async (card, startMs, durMin) => {
    if (!S.mcp) { toast("Keine Verbindung zu Google Kalender."); return false; }
    const endMs = startMs + (durMin || card.durMin || P.settings().defDur || 30) * 6e4;
    const old = P.blockOf(P.card(card.id) || card);
    if (old) {
      if (!old.eventId) {
        const at0 = P.card(card.id)?.block?.at || 0;
        if (Date.now() - at0 < BLOCK_WARTE) { toast("Der Zeitblock wird gerade noch angelegt."); return false; }
        // Das Anlegen blieb ohne Antwort (App geschlossen, Verbindung weg): am alten Tag nachsehen, sonst neu anlegen
        const r = await ctx.rangeEvents(z.dayKey(old.startMs), 1);
        if (r.failed) { toast("Der Kalender ist gerade nicht erreichbar. Bitte gleich noch einmal."); return false; }
        const e = p.findBlocks(r.events).get(card.id), c = P.card(card.id);
        if (!c) return false;
        // während des Nachsehens kam die alte Antwort doch noch, oder ein zweiter Klick legt gerade an: von vorn, sonst gäbe es zwei Termine
        if (c.block?.eventId || (c.block?.at || 0) !== at0) return P.createBlock(c, startMs, durMin);
        if (e && !String(e.id).startsWith("neu-")) return moveBlock(c, { startMs: e.startMs, endMs: e.endMs, calId: e.calId, eventId: e.id, e: null }, startMs, endMs);
        // der vorläufige Termin im Fenster muss mit weg, sonst gälte die Karte gleich wieder als eingeplant (Endlosschleife)
        const lokal = blocks().get(card.id);
        if (lokal && String(lokal.id).startsWith("neu-")) ctx.removeLocalEvent(lokal);
        putCard({ ...c, block: null });
        return P.createBlock(P.card(card.id), startMs, durMin);
      }
      return moveBlock(P.card(card.id) || card, old, startMs, endMs);
    }
    const calId = blockCal();
    if (!calId) { toast("Kein Kalender zum Einplanen gefunden."); return false; }
    const input = { calendarId: calId, summary: p.blockSummary(card.title, card.done), description: p.blockDescription(card), ...z.timedInput(startMs, endMs) };
    if (!ownBlockCal()) input.colorId = "2";
    const fake = ctx.addLocalEvent(calId, { id: "neu-" + card.id, summary: input.summary, description: input.description, colorId: input.colorId, organizer: { self: true }, start: { dateTime: new Date(startMs).toISOString() }, end: { dateTime: new Date(endMs).toISOString() } });
    putCard({ ...(P.card(card.id) || card), block: { calId, eventId: null, startMs, endMs, at: Date.now() } });
    const res = await ctx.write("create_event", input, `Eingeplant: ${fmtD(z.dayKey(startMs), { weekday: "short" })} ${z.hhmm(startMs)}`, () => {
      ctx.removeLocalEvent(fake);
      const c = P.card(card.id);
      if (c) putCard({ ...c, block: null });
    });
    const id = res?.payload?.id;
    const c = P.card(card.id);
    if (typeof id === "string" && c?.block) putCard({ ...c, block: { ...c.block, eventId: id } });
    P.loadDay?.(true);
    return !!res;
  };
  async function moveBlock(card, old, startMs, endMs) {
    const input = { calendarId: old.calId, eventId: old.eventId, ...z.timedInput(startMs, endMs) };
    if (old.e) ctx.moveLocalEvent(old.e, startMs, endMs);
    putCard({ ...card, block: { calId: old.calId, eventId: old.eventId, startMs, endMs, at: Date.now() } });
    const res = await ctx.write("update_event", input, `Verschoben: ${fmtD(z.dayKey(startMs), { weekday: "short" })} ${z.hhmm(startMs)}`, () => {
      const c = P.card(card.id);
      if (c) putCard({ ...c, block: { ...c.block, startMs: old.startMs, endMs: old.endMs } });
    });
    P.loadDay?.(true);
    return !!res;
  }
  /** Weitere Teile einer geteilten Aufgabe als eigene Termine mit derselben Kennung. */
  P.addPart = async (card, startMs, endMs) => {
    const calId = P.card(card.id)?.block?.calId || blockCal();
    const input = { calendarId: calId, summary: p.blockSummary(card.title, card.done), description: p.blockDescription(card), ...z.timedInput(startMs, endMs) };
    if (!ownBlockCal()) input.colorId = "2";
    const res = await ctx.write("create_event", input, `Weiterer Teil: ${fmtD(z.dayKey(startMs), { weekday: "short" })} ${z.hhmm(startMs)}`);
    const id = res?.payload?.id;
    const c = P.card(card.id);
    if (c && typeof id === "string") putCard({ ...c, parts: [...(c.parts || []), { calId, eventId: id, startMs, endMs }] });
  };
  P.removeBlock = async (card) => {
    const b = P.blockOf(card);
    const c = P.card(card.id);
    const parts = Array.isArray(c?.parts) ? c.parts : [];
    if (c) putCard({ ...c, block: null, parts: [] });
    if (b?.e) ctx.removeLocalEvent(b.e);
    // auch ohne geladenen Termin über die gespeicherte Kennung löschen (Befund 3)
    for (const x of [b, ...parts]) if (x?.eventId && x.calId) await ctx.write("delete_event", { calendarId: x.calId, eventId: x.eventId }, "Aus dem Kalender genommen");
    P.loadDay?.(true);
  };
  /** Nächste freie Lücke für eine Karte (heute, sonst morgen): Startzeit oder null. */
  P.suggestSlot = async (card, durMin) => {
    const st = P.settings();
    for (const key of [S.today, z.addDays(S.today, 1)]) {
      const busy = P.belegt(await ctx.dayEvents(key), [key]);
      const r = p.planDay({ dayKey: key, nowMs: Date.now(), busy, tasks: [{ ...card, durMin: durMin || card.durMin, blocked: false, done: false, due: key, prio: 4 }], workStart: st.workStart, workEnd: st.workEnd, defaultMin: st.defDur, buffer: durMin ? 0 : st.buffer, frames: P.frames() }); // durMin enthält den Aufschlag schon
      if (r.plan.length) return r.plan[0].startMs;
    }
    return null;
  };

  /** Aufruf aus app.js, wenn ein Termin gelöscht wurde. */
  function onEventDeleted(e) {
    const c = P.card(p.taskIdOf(e.raw));
    if (!c) return;
    if (c.block && (c.block.eventId === e.id || !c.block.eventId)) putCard({ ...c, block: null });
    else if ((c.parts || []).some((x) => x.eventId === e.id)) putCard({ ...c, parts: c.parts.filter((x) => x.eventId !== e.id) });
  }
  /** Aus app.js: ein Zeitblock wurde im Kalender verschoben oder gedehnt. Die Karte merkt sich die neue Zeit (Befund 1). */
  function onEventMoved(e, next) {
    const c = P.card(p.taskIdOf(e.raw));
    if (!c || next.startMs == null) return;
    if (c.block && (c.block.eventId === e.id || !c.block.eventId)) putCard({ ...c, block: { ...c.block, calId: e.calId, eventId: e.id, startMs: next.startMs, endMs: next.endMs, at: Date.now() } });
    else if ((c.parts || []).some((x) => x.eventId === e.id)) putCard({ ...c, parts: c.parts.map((x) => (x.eventId === e.id ? { ...x, startMs: next.startMs, endMs: next.endMs } : x)) });
  }
  /**
   * Aus app.js nach neuen Kalenderdaten. Ein Block, der in der Ansicht fehlt,
   * wird nicht mehr einfach gelöst: erst bei Google gezielt nachsehen (Befunde 1, 2, 22).
   * Gefunden: Zeit übernehmen. Sicher weg: Verknüpfung lösen.
   */
  const checked = new Map();
  function onEvents() {
    blockCache = null;
    if (!T.loaded || !S.mcp) return;
    byIdCache = null;
    for (const t of T.cards.values()) {
      const bl = t.block;
      const e = bl?.eventId ? evOf(t) : null;
      if (e && (e.startMs !== bl.startMs || e.endMs !== bl.endMs || e.calId !== bl.calId)) {
        // in Google verschoben (auch von einem anderen Gerät): Zeit an der Karte nachziehen
        putCard({ ...t, block: { ...bl, calId: e.calId, eventId: e.id, startMs: e.startMs, endMs: e.endMs } });
        continue;
      }
      if (!bl || e || ctx.isHidden(bl.calId)) continue;
      const d = S.data.get(bl.calId);
      if (!bl.eventId) {
        // Anlegen ohne Antwort: den Termin über die Markierung finden, sonst die Karte wieder freigeben
        const f = blocks().get(t.id);
        if (f && !String(f.id).startsWith("neu-")) putCard({ ...t, block: { ...bl, calId: f.calId, eventId: f.id, startMs: f.startMs, endMs: f.endMs } });
        else if (d && !d.error && !d.partial && ctx.covers(bl.calId, bl.startMs) && Date.now() - (bl.at || 0) >= BLOCK_WARTE && d.storedAt > (bl.at || 0) + 5000) {
          if (f) ctx.removeLocalEvent(f);
          putCard({ ...t, block: null });
          toast(`Der Zeitblock für „${t.title.slice(0, 60)}“ kam nicht im Kalender an. Die Karte ist wieder frei.`);
        }
        continue;
      }
      if (!d || d.error || d.partial || !ctx.covers(bl.calId, bl.startMs) || Date.now() - (bl.at || 0) < 90000) continue;
      if (Date.now() - (checked.get(t.id) || 0) < 5 * 6e4) continue;
      checked.set(t.id, Date.now());
      ctx.lookupEvent(bl.calId, bl.eventId).then((r) => {
        const c = P.card(t.id);
        if (!c?.block || c.block.eventId !== bl.eventId) return;
        if (r.state === "gone") putCard({ ...c, block: null });
        else if (r.state === "found") putCard({ ...c, block: { ...c.block, startMs: r.e.startMs, endMs: r.e.endMs, at: Date.now() } });
      });
    }
    P.loadDay?.(false);
    render();
  }

  // ---------- Pläne ----------
  function editPlan(plan) {
    if (!T.sure) { toast(LAEDT); return Promise.resolve(null); }
    return ask({ title: plan ? "Plan bearbeiten" : "Neuer Plan", ok: plan ? "Speichern" : "Anlegen", build: (box) => {
      const name = h("input", { type: "text", id: "plan-name", maxlength: "60", placeholder: "zum Beispiel Bachelorarbeit", value: plan?.name || "" });
      const sw = swatches(k.PLAN_COLORS, plan?.color || k.PLAN_COLORS[P.plans().length % k.PLAN_COLORS.length]);
      // ohne eigenen Wert folgt der Schalter dem Namen (Bewerbungen und Bücher aus), bis jemand ihn umlegt
      let touched = typeof plan?.autoPlan === "boolean";
      const auto = h("input", { type: "checkbox", id: "plan-auto", checked: k.autoPlanOn(plan || { name: "" }), onchange: () => { touched = true; } });
      name.addEventListener("input", () => { if (!touched) auto.checked = k.autoPlanOn({ name: name.value }); });
      let goalTouched = typeof plan?.zielarbeit === "boolean";
      const goal = h("input", { type: "checkbox", id: "plan-goal", checked: k.zielarbeitOn(plan || { name: "" }), onchange: () => { goalTouched = true; } });
      name.addEventListener("input", () => { if (!goalTouched) goal.checked = k.zielarbeitOn({ name: name.value }); });
      const wg = plan?.weekGoal, thisWeek = k.weekKey(S.today);
      const gKind = select({ id: "plan-wgkind", "aria-label": "Art des Wochenziels" }, [["", "kein Wochenziel"], ["stunden", "Stunden pro Woche"], ["anzahl", "Karten pro Woche"]], wg?.kind || "");
      const gVal = h("input", { type: "text", inputmode: "decimal", id: "plan-wgval", maxlength: "6", placeholder: "Wert", "aria-label": "Wert des Wochenziels", value: wg && k.goalValue(wg.value) != null ? String(k.goalValue(wg.value)).replace(".", ",") : "" });
      const grp = h("input", { type: "text", id: "plan-group", maxlength: String(pf.GROUP_MAX), placeholder: "zum Beispiel Geld oder Leben", list: "plan-group-list", autocomplete: "off", value: pf.normGroup(plan?.group) });
      const gOv = h("input", { type: "text", inputmode: "decimal", id: "plan-wgover", maxlength: "6", placeholder: "wie sonst", "aria-label": "Wert nur für diese Woche", value: plan?.weekGoalOverrides?.[thisWeek] != null ? String(plan.weekGoalOverrides[thisWeek]).replace(".", ",") : "" });
      box.append(field("Name", name), h("div", { class: "fld" }, h("span", { text: "Farbe" }), sw.el),
        field("Gruppe", grp), h("datalist", { id: "plan-group-list" }, pf.groupNames(P.plans()).map((g) => h("option", { value: g }))),
        h("p", { class: "info", text: "Pläne mit gleicher Gruppe stehen links zusammen. In Mein Tag und Meine Aufgaben zeigt ein Klick auf die Gruppe nur ihre Karten. Leer lassen heißt ohne Gruppe." }),
        h("div", { class: "fld" }, h("span", { text: "Wochenziel" }), h("div", { class: "acts" }, gKind, gVal)),
        field(`Nur diese Woche (${thisWeek.replace("-W", ", KW ")})`, gOv),
        h("p", { class: "info", text: "Stunden zählen die erfasste Zeit der Woche (Montag bis Sonntag), „Karten“ die in dieser Woche erledigten. Der Wert für diese Woche gilt nur für sie; leer lassen heißt Standardwert." }),
        h("label", { class: "chk" }, goal, "Zählt als Zielarbeit"),
        h("p", { class: "info", text: "Karten aus Zielarbeit-Plänen stehen in Mein Tag oben. Die übrigen liegen eingeklappt unter „Sonstiges“, außer sie sind überfällig oder heute fällig." }),
        h("label", { class: "chk" }, auto, "Automatisch einplanen"),
        h("p", { class: "info", text: "Karten dieses Plans nimmt „Automatisch einplanen“ in Mein Tag. Spalten wie Erledigt, Gelesen, Später, Irgendwann und Ideen bleiben immer draußen." }));
      return () => {
        if (!name.value.trim()) return null;
        const val = k.goalValue(gVal.value), kind = gKind.value && val != null ? gKind.value : "";
        const over = k.withWeekOverride(plan?.weekGoalOverrides, S.today, kind ? gOv.value : "");
        return { name: name.value.trim(), color: sw.get(), group: pf.normGroup(grp.value), weekGoal: kind ? { kind, value: val } : null, weekGoalOverrides: over, ...(touched ? { autoPlan: auto.checked } : {}), ...(goalTouched ? { zielarbeit: goal.checked } : {}) };
      };
    } }).then((v) => {
      if (!v) return null;
      // nur geänderte Felder: was inzwischen dazukam (Spalten, Labels, Ziel), bleibt stehen
      if (plan) { P.updatePlan(plan.id, Object.fromEntries(Object.entries(v).filter(([x, w]) => !gleich(w ?? null, plan[x] ?? null)))); return P.plan(plan.id); }
      const made = createPlan(v.name, v.color, v.autoPlan, v.zielarbeit);
      if (!made) return null;
      if (v.weekGoal || v.group) P.updatePlan(made.id, { ...(v.weekGoal ? { weekGoal: v.weekGoal, weekGoalOverrides: v.weekGoalOverrides } : {}), ...(v.group ? { group: v.group } : {}) });
      go({ kind: "plan", id: made.id, view: "board" });
      return made;
    });
  }
  function createPlan(name, color, autoPlan, zielarbeit) {
    if (!T.sure) { toast(LAEDT); return null; }
    const plan = { id: p.newId().replace(/^t/, "p"), name, color: color || k.PLAN_COLORS[P.plans().length % k.PLAN_COLORS.length], buckets: [{ id: p.newId().replace(/^t/, "b"), name: "To do" }], labels: {}, createdAt: Date.now(), ...(typeof autoPlan === "boolean" ? { autoPlan } : {}), ...(typeof zielarbeit === "boolean" ? { zielarbeit } : {}) };
    P.saveMeta({ ...T.meta, plans: [...P.plans(), plan], schema: 2 });
    return plan;
  }
  async function deletePlan(plan) {
    if (!T.sure) { toast(LAEDT); return; }
    const vorher = P.cardsOf(plan.id), n = vorher.length, inhalt = vorher.filter((c) => !k.isEmptyCard(c)).length;
    const ok = await ask({ title: "Plan löschen?", ok: "Löschen", kind: "warn",
      text: `„${plan.name}“ wird gelöscht${n ? (n === 1 ? ", mit seiner einen Karte" : `, mit seinen ${n} Karten`) : ""}. Das lässt sich nicht rückgängig machen.${inhalt ? ` ${inhalt === 1 ? "Eine Karte hat" : `${inhalt} Karten haben`} Notizen, Checklisten oder erfasste Zeit.` : ""}${vorher.some((c) => c.block) ? " Zeitblöcke im Kalender bleiben stehen." : ""}`,
      build: inhalt ? (box) => { box.append(h("button", { type: "button", class: "btn self-start", id: "pl-sichern", onclick: () => P.exportBackup?.() }, "Vorher Sicherung speichern")); return () => true; } : null });
    if (!ok) return;
    // erst jetzt zählen: was ein anderes Fenster inzwischen in einen anderen Plan gezogen hat, bleibt; kam etwas dazu, neu fragen
    const cards = P.cardsOf(plan.id);
    if (!P.plan(plan.id)) return;
    if (cards.some((c) => !vorher.some((x) => x.id === c.id))) { toast("In dem Plan sind inzwischen neue Karten. Bitte noch einmal löschen."); return; }
    for (const c of cards) { T.cards.delete(c.id); offeneKarten.delete(c.id); }
    go({ kind: "hub" });
    const erg = await Promise.allSettled(cards.map((c) => T.store.deleteTask(c.id)));
    // ohne den Plan wären übrig gebliebene Karten unsichtbar: dann bleibt er stehen
    if (erg.some((x) => x.status === "rejected")) { cards.forEach((c, i) => { if (erg[i].status === "rejected") T.cards.set(c.id, c); }); render(); toast("Nicht alle Karten ließen sich löschen. Der Plan bleibt stehen."); return; }
    if (await P.saveMeta({ ...T.meta, plans: P.plans().filter((x) => x.id !== plan.id) })) toast("Plan gelöscht");
  }
  function editLabels(plan) {
    ask({ title: "Labels benennen", ok: "Fertig", build: (box) => {
      box.append(h("p", { class: "info", text: "25 Farben je Plan. Ein Name macht das Label auf der Karte lesbar." }), P.labelList(() => P.plan(plan.id), null));
      return () => true;
    } });
  }
  P.editPlan = editPlan;
  /** Status eines Plans setzen (aktiv, spaeter, abgeschlossen); Karten bleiben unberührt, Rückgängig über die Meldung. */
  function setPlanState(plan, state) {
    const cur = P.plan(plan.id);
    if (!cur) return;
    const n = k.withPlanState(cur, state, Date.now());
    if (n === cur) return;
    P.savePlan(n);
    const msg = state === "aktiv" ? `„${cur.name}“ ist wieder aktiv` : state === "spaeter" ? `„${cur.name}“ auf später gelegt` : `„${cur.name}“ abgeschlossen`;
    const warn = state === "aktiv" ? k.activeLimitText(P.plans()) : "";
    toast(warn ? `${msg}. ${warn}` : `${msg}.${state === "aktiv" ? "" : " Zu finden unter „Abgeschlossen“."}`, () => P.updatePlan(cur.id, { status: cur.status, statusAt: cur.statusAt }));
    top.dataset.sig = "";
  }
  P.setPlanState = setPlanState;

  // ---------- Wege im Planer ----------
  const sameRoute = (a, b) => a.kind === b.kind && (a.kind !== "plan" || a.id === b.id);
  function go(route) {
    const r = okRoute(route);
    if (r.kind === "plan" && T.route.kind === "plan" && r.id !== T.route.id) T.filter = { ...k.emptyFilter(), q: "" };
    if (r.kind !== T.route.kind) T.filter = k.emptyFilter();
    T.route = r;
    ctx.pref.planRoute = r; ctx.savePref();
    root.classList.remove("sideopen");
    closePopover();
    top.dataset.sig = "";
    if (r.kind === "tag") P.loadDay?.(false);
    render();
    ctx.merke?.();
  }
  P.go = go;
  P.top = () => top;
  P.activePlans = () => zb.pickActive(P.plans(), P.cards(), S.today).active;

  let raf = 0;
  function render() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; P.updateNavClock?.(); renderNow(); P.refreshCard?.(); }); }
  P.render = render;
  function renderNow() {
    if (!ctx.isArea("planer")) { T.stale = true; return; }
    if (T.drag) { T.pending = true; return; }
    T.stale = false;
    if (T.route.kind === "plan" && T.loaded && !P.plan(T.route.id)) T.route = { kind: "hub" };
    renderSide(); renderTop(); renderBody();
  }

  function renderSide() {
    const open = P.cards().filter((c) => !c.done);
    const dueNow = open.filter((c) => c.due && z.diffDays(P.heute(), c.due) <= 0);
    const item = (route, icon, name, n, cls, id) => h("button", { type: "button", class: "ps", id, "aria-current": sameRoute(route, T.route) ? "page" : null, onclick: () => go(route) },
      icon, h("span", { class: "nm", text: name }), n ? h("span", { class: "n" + (cls ? " " + cls : ""), text: String(n) }) : null);
    const view = T.route.kind === "plan" ? T.route.view : "board";
    const keep = side.scrollTop;
    // nur aktive Pläne in der Navigation; später und abgeschlossene unter „Abgeschlossen“ (eingeklappt)
    const { aktiv, ruhend } = k.splitPlanStates(P.plans());
    const archOpen = !!ctx.pref.planArchiv;
    side.textContent = "";
    side.append(
      item({ kind: "hub" }, ico("home"), "Übersicht", 0, "", "ps-hub"),
      item({ kind: "tag" }, ico("sun"), "Mein Tag", dueNow.length, dueNow.some((c) => k.isLate(c, P.heute())) ? "late" : "", "ps-tag"),
      item({ kind: "rueck" }, ico("chart"), "Rückblick", 0, "", "ps-rueck"),
      item({ kind: "meine" }, ico("tasks"), "Meine Aufgaben", open.length, "", "ps-meine"),
      h("h2", {}, "Pläne", h("button", { type: "button", class: "ib sm", "aria-label": "Neuer Plan", title: "Neuer Plan", onclick: () => editPlan(null) }, ico("plus"))),
      ...pf.planGroups(aktiv).flatMap((g) => [g.name ? h("h3", { class: "ps-grp", text: g.name }) : "",
        ...g.plans.map((pl) => item({ kind: "plan", id: pl.id, view }, h("i", { class: "pdot", style: { "--c": pl.color } }), pl.name, open.filter((c) => c.plan === pl.id).length))]),
      T.loaded && !aktiv.length ? h("button", { type: "button", class: "ps add", onclick: () => editPlan(null) }, ico("plus"), h("span", { class: "nm", text: "Neuer Plan" })) : "",
      ruhend.length ? h("button", { type: "button", class: "ps ps-arch", id: "ps-archiv", "aria-expanded": String(archOpen),
        onclick: () => { ctx.pref.planArchiv = archOpen ? 0 : 1; ctx.savePref(true); renderSide(); } },
        ico(archOpen ? "down" : "right", 16), h("span", { class: "nm", text: "Abgeschlossen" }), h("span", { class: "n", text: String(ruhend.length) })) : "",
      ...(ruhend.length && archOpen ? ruhend.map((pl) => {
        const b = item({ kind: "plan", id: pl.id, view }, h("i", { class: "pdot", style: { "--c": pl.color } }), pl.name, 0);
        b.classList.add("ruht");
        if (k.planState(pl) === "spaeter") b.append(h("span", { class: "n", text: "später" }));
        return b;
      }) : []),
    );
    side.scrollTop = keep;
  }

  // Filter-Chips je Plan für Mein Tag und Meine Aufgaben (je Ansicht eigener Zustand, wird gesichert)
  P.chipHidden = (view) => pf.cleanHidden(ctx.pref.chips?.[view], P.plans());
  P.chipBar = (view) => {
    const plans = P.plans();
    if (plans.length < 2) return null;
    const hidden = P.chipHidden(view);
    const set = (next) => { ctx.pref.chips = { ...(ctx.pref.chips || {}), [view]: next }; ctx.savePref(); top.dataset.sig = ""; render(); };
    const groups = pf.planGroups(plans), solo = pf.activeGroup(hidden, plans);
    return h("div", { class: "chipbar", id: "chips-" + view, role: "group", "aria-label": "Nach Plan filtern" },
      h("button", { type: "button", class: "pill", id: `chip-${view}-alle`, "aria-pressed": String(!hidden.length), onclick: () => set([]) }, "Alle"),
      ...groups.filter((g) => g.name).map((g) => h("button", { type: "button", class: "pill grp", "aria-pressed": String(solo === g.name), data: { grp: g.name },
        title: solo === g.name ? "Wieder alle Pläne zeigen" : `Nur ${g.name} zeigen`, onclick: () => set(pf.soloGroup(hidden, plans, g.name)) }, g.name)),
      groups.some((g) => g.name) ? h("i", { class: "chip-sep", "aria-hidden": "true" }) : null,
      ...plans.map((pl) => { const on = !hidden.includes(pl.id); return h("button", { type: "button", class: "pill plan", "aria-pressed": String(on), data: { plan: pl.id },
        title: on ? `${pl.name} ausblenden` : `${pl.name} zeigen`, onclick: () => set(pf.toggleChip(hidden, pl.id)) }, h("i", { class: "pdot", style: { "--c": pl.color } }), pl.name); }));
  };

  const toggleSide = () => { if (matchMedia("(max-width: 900px)").matches) root.classList.toggle("sideopen"); else { root.classList.toggle("noside"); ctx.pref.planSide = root.classList.contains("noside") ? 0 : 1; ctx.savePref(); } };
  if (ctx.pref.planSide === 0) root.classList.add("noside");

  function searchBox() {
    return h("label", { class: "pl-search" }, ico("search", 16), h("input", { type: "search", id: "pl-q", placeholder: "Suchen", "aria-label": "Karten suchen", value: T.filter.q,
      oninput: (ev) => { T.filter.q = ev.target.value; renderBody(); } }));
  }
  function filterBtn(withLabels) {
    const n = k.filterCount(T.filter);
    const b = h("button", { type: "button", class: "tb" + (n ? " on" : ""), id: "pl-filter", "aria-haspopup": "dialog", onclick: () => openFilter(b, withLabels) }, ico("filter", 16), "Filter", n ? h("span", { class: "badge", text: String(n) }) : null);
    return b;
  }
  function openFilter(btn, withLabels) {
    const plan = withLabels ? P.plan(T.route.id) : null;
    popover(btn, (box) => {
      const group = (title, key, opts) => {
        box.append(h("h3", { text: title }));
        for (const [v, name, color] of opts) {
          box.append(h("label", { class: "opt" }, h("input", { type: "checkbox", id: `flt-${key}-${v}`, checked: T.filter[key].includes(v), onchange: (ev) => {
            T.filter[key] = ev.target.checked ? [...T.filter[key], v] : T.filter[key].filter((x) => x !== v);
            top.dataset.sig = ""; renderBody(); badge();
          } }), color ? h("i", { class: "pdot", style: { "--c": color } }) : null, name));
        }
      };
      const badge = () => { const n = k.filterCount(T.filter); btn.classList.toggle("on", n > 0); btn.querySelector(".badge")?.remove(); if (n) btn.append(h("span", { class: "badge", text: String(n) })); };
      group("Fällig", "dues", k.DUE_GROUPS);
      group("Priorität", "prios", k.PRIO_ORDER.map((v) => [v, k.PRIOS[v]]));
      group("Fortschritt", "progress", k.PROGRESS.map((n, i) => [i, n]));
      if (plan) {
        const used = new Set(P.cardsOf(plan.id).flatMap((c) => c.labels));
        for (const key of Object.keys(plan.labels)) if (plan.labels[key]) used.add(+key);
        group("Label", "labels", [...[...used].sort((a, b) => a - b).map((i) => [i, k.labelName(plan, i), k.LABEL_COLORS[i][0]]), [-1, "Ohne Label"]]);
      }
      box.append(h("div", { class: "pop-foot" }, h("button", { type: "button", class: "linkbtn", id: "flt-reset", onclick: () => { T.filter = { ...k.emptyFilter(), q: T.filter.q }; for (const c of box.querySelectorAll("input")) c.checked = false; renderBody(); badge(); } }, "Zurücksetzen")));
    }, { align: "right" });
  }

  function renderTop() {
    const r = T.route;
    const plan = r.kind === "plan" ? P.plan(r.id) : null;
    // nur neu bauen, wenn sich etwas an der Kopfzeile geändert hat (sonst verliert die Suche beim Tippen den Fokus)
    const ziel = plan ? k.planGoalStatus(plan, P.cards(), S.today, P.wocheOpt()) : null;
    const sig = JSON.stringify([r, plan, ziel?.text, T.group, k.filterCount(T.filter), S.today, T.loaded, P.plans().length, P.views.tagSig?.(), P.views.rueckSig?.()]);
    if (top.dataset.sig === sig) return;
    top.dataset.sig = sig;
    const q = document.activeElement?.id === "pl-q" ? document.activeElement.selectionStart : null;
    renderTopNeu(r, plan, ziel);
    if (q != null) { const n = document.getElementById("pl-q"); n?.focus(); n?.setSelectionRange(q, q); }
  }
  function renderTopNeu(r, plan, ziel) {
    top.textContent = "";
    top.append(h("button", { type: "button", class: "ib", id: "pl-menu", "aria-label": "Liste der Pläne ein- oder ausblenden", title: "Pläne", onclick: toggleSide }, ico("menu", 20)));
    if (r.kind === "hub") {
      top.append(h("h1", { class: "pl-title" }, h("span", { class: "nm", text: "Planer" })), h("span", { class: "sp" }),
        h("button", { type: "button", class: "btn pri", id: "pl-newplan", onclick: () => editPlan(null) }, "Neuer Plan"));
    } else if (r.kind === "tag") {
      top.append(h("h1", { class: "pl-title" }, h("span", { class: "nm", text: "Mein Tag" }), h("small", { text: fmtD(P.heute(), { weekday: "long", day: "numeric", month: "long" }) })), h("span", { class: "sp" }));
      P.views.tagTop?.(top);
    } else if (r.kind === "rueck") {
      top.append(h("h1", { class: "pl-title" }, h("span", { class: "nm", text: "Rückblick" }), h("small", { id: "rb-week", text: P.views.rueckTitle() })), h("span", { class: "sp" }));
      P.views.rueckTop(top);
    } else if (r.kind === "meine") {
      top.append(h("h1", { class: "pl-title" }, h("span", { class: "nm", text: "Meine Aufgaben" })), h("span", { class: "sp" }), searchBox(), filterBtn(false));
    } else if (plan) {
      const st = k.planState(plan);
      const more =h("button", { type: "button", class: "ib", id: "pl-planmenu", "aria-label": "Plan bearbeiten", title: "Plan bearbeiten", "aria-haspopup": "menu", onclick: () => menu(more, [
        { label: "Planeinstellungen", icon: "edit", id: "pm-edit", run: () => editPlan(plan) },
        { label: "Labels benennen", icon: "flag", id: "pm-labels", run: () => editLabels(plan) },
        { label: plan.goal ? "Ziel bearbeiten" : "Ziel festlegen", icon: "flag", id: "pm-goal", run: () => editGoal(plan) },
        "sep",
        st !== "aktiv" ? { label: "Wieder aktivieren", icon: "play", id: "pm-aktiv", run: () => setPlanState(plan, "aktiv") } : null,
        st !== "spaeter" ? { label: "Auf später legen", icon: "pause", id: "pm-spaeter", run: () => setPlanState(plan, "spaeter") } : null,
        st !== "abgeschlossen" ? { label: "Plan abschließen", icon: "check", id: "pm-fertig", run: () => setPlanState(plan, "abgeschlossen") } : null,
        "sep",
        { label: "Plan löschen", icon: "trash", kind: "warn", id: "pm-del", run: () => deletePlan(plan) },
      ]) }, ico("more", 20));
      top.append(h("h1", { class: "pl-title" }, h("i", { class: "pdot", style: { "--c": plan.color } }), h("span", { class: "nm", text: plan.name })), more,
        st !== "aktiv" ? h("span", { class: "hpill", id: "pl-state", text: k.planStateName(plan) }) : "",
        st !== "aktiv" ? h("button", { type: "button", class: "btn", id: "pl-reaktiv", onclick: () => setPlanState(plan, "aktiv") }, "Wieder aktivieren") : "",
        goalBar(ziel),
        h("div", { class: "seg", role: "group", "aria-label": "Ansicht" }, VIEWS.map(([v, name, icon]) => h("button", { type: "button", id: "pv-" + v, "aria-pressed": String(r.view === v), onclick: () => go({ ...r, view: v }) }, ico(icon, 16), name))),
        h("span", { class: "sp" }), searchBox(), filterBtn(true));
      if (r.view === "board") top.append(h("label", { class: "tb" }, "Gruppieren:", select({ id: "pl-group", "aria-label": "Gruppieren nach", onchange: (ev) => { T.group = ev.target.value; ctx.pref.planGroup = T.group; ctx.savePref(); render(); } }, k.GROUPS, T.group)));
    }
  }

  /** Schmaler Wochenziel-Balken mit Text, leer ohne Ziel. */
  function goalBar(st) {
    if (!st) return "";
    return h("div", { class: "wgoal" + (st.reached ? " ok" : ""), id: "pl-wgoal", title: `Wochenziel${st.override ? " (nur diese Woche angepasst)" : ""}` },
      h("span", { class: "wg-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(st.frac * 100)) }, h("i", { style: { width: `${Math.round(st.frac * 100)}%` } })),
      h("span", { class: "wg-txt", text: st.text }));
  }

  // ---------- Ziel als Kopf des Plans (Entwurf Quest-Idee 10) ----------
  /** Zeile „Ziel“ über der Ansicht: Text, Termin mit Resttagen, Messwert; ohne Ziel ein leiser Knopf. */
  function goalRow(plan) {
    const g = k.planGoal(plan, P.cards(), S.today);
    if (!g) return h("div", { class: "pgoal none", id: "pl-ziel" }, h("button", { type: "button", class: "linkbtn", id: "pz-add", onclick: () => editGoal(plan) }, ico("flag", 16), "Ziel festlegen"));
    const m = g.measure;
    const more = h("button", { type: "button", class: "ib sm", id: "pz-more", "aria-label": "Ziel bearbeiten", title: "Ziel", "aria-haspopup": "menu", onclick: () => menu(more, [
      { label: "Ziel bearbeiten", icon: "edit", id: "pz-edit", run: () => editGoal(plan) },
      g.card ? { label: "Zielkarte öffnen", icon: "edit", id: "pz-open", run: () => P.openCard(g.card.id) } : null,
      g.card ? { label: "Wieder als Karte in die Spalte", icon: "left", id: "pz-back", run: () => goalBack(plan, g.card) } : null,
      "sep",
      { label: "Ziel entfernen", icon: "trash", kind: "warn", id: "pz-del", run: () => goalRemove(plan, g) },
    ], { align: "right" }) }, ico("more"));
    return h("div", { class: "pgoal" + (m?.reached || g.card?.done ? " ok" : ""), id: "pl-ziel", style: { "--c": plan.color } },
      h("span", { class: "pz-k" }, ico("flag", 16), "Ziel"),
      h("b", { class: "pz-t", id: "pz-text", text: g.text, title: g.hidden ? `${g.hidden === 1 ? "Eine Zielkarte" : g.hidden + " Zielkarten"} aus den Spalten genommen` : null }),
      g.due ? h("span", { class: "hpill" + (g.late ? " bad" : ""), id: "pz-due", text: `bis ${fmtD(g.due, { weekday: "short", day: "numeric", month: "short" })} · ${g.daysText}` }) : null,
      m ? h("span", { class: "wgoal" + (m.reached ? " ok" : ""), id: "pz-mess" },
        h("span", { class: "wg-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(m.frac * 100)) }, h("i", { style: { width: `${Math.round(m.frac * 100)}%` } })),
        h("span", { class: "wg-txt", text: m.text })) : null,
      m ? h("button", { type: "button", class: "btn sm", id: "pz-now", onclick: () => editNow(plan) }, "Stand heute") : null,
      g.hidden > 1 ? h("span", { class: "pz-n", text: `+${g.hidden - 1} weitere Zielkarte${g.hidden > 2 ? "n" : ""}` }) : null,
      h("span", { class: "sp" }), more);
  }
  function editGoal(plan) {
    const cur = plan.goal || {}, card = k.goalCards(plan, P.cards())[0];
    return ask({ title: "Ziel des Plans", ok: "Speichern", build: (box) => {
      const inp = (id, val, extra = {}) => h("input", { type: "text", id, value: val == null ? "" : String(val).replace(".", ","), ...extra });
      const text = inp("pz-f-text", cur.text || "", { maxlength: "120", placeholder: card ? k.goalTitle(card.title) : "zum Beispiel Masterarbeit abgeben" });
      const due = h("input", { type: "date", id: "pz-f-due", value: cur.due || "" });
      const unit = inp("pz-f-unit", cur.unit || "", { maxlength: "12", placeholder: "kg, km, Seiten" });
      const start = inp("pz-f-start", cur.start, { inputmode: "decimal", maxlength: "12", placeholder: "optional" });
      const now = inp("pz-f-now", cur.now, { inputmode: "decimal", maxlength: "12" });
      const target = inp("pz-f-target", cur.target, { inputmode: "decimal", maxlength: "12" });
      box.append(field("Ziel", text), field("Zieltermin", due),
        h("div", { class: "fld" }, h("span", { text: "Messwert (optional)" }), h("div", { class: "acts" }, start, now, target, unit)),
        h("p", { class: "info", text: "Felder: Start, Stand heute, Zielwert, Einheit. Ohne Start zählt der Weg ab 0; mit Start geht es auch abwärts, etwa 90 → 80 kg." }),
        h("p", { class: "info", text: card ? `Die Zielkarte „${card.title}“ steht nicht mehr in den Spalten und wird nicht eingeplant. Sie bleibt gespeichert.` : "Karten mit „Ziel:“ vorn oder dem Label „Ziel“ zählen als Zielkarten: Sie stehen hier statt in den Spalten." }));
      for (const [el, lbl] of [[start, "Start"], [now, "Stand heute"], [target, "Zielwert"], [unit, "Einheit"]]) el.setAttribute("aria-label", lbl);
      return () => ({ text: text.value, due: due.value, unit: unit.value, start: start.value, now: now.value, target: target.value });
    } }).then((f) => {
      if (!f) return;
      P.updatePlan(plan.id, (pl) => ({ goal: k.goalFromForm(f, pl.goal?.cardId) || undefined }));
    });
  }
  function editNow(plan) {
    const g = plan.goal || {};
    return ask({ title: "Stand heute", ok: "Speichern", build: (box) => {
      const now = h("input", { type: "text", inputmode: "decimal", id: "pz-f-nowq", maxlength: "12", value: g.now == null ? "" : String(g.now).replace(".", ","), "aria-label": "Stand heute" });
      box.append(field(`Stand heute${g.unit ? " (" + g.unit + ")" : ""}`, now));
      return () => k.measureNum(now.value);
    } }).then((v) => { if (v != null) P.updatePlan(plan.id, (pl) => ({ goal: { ...(pl.goal || {}), now: v } })); });
  }
  /** Zielkarte wieder normal zeigen: „Ziel:“ und Label „Ziel“ weg, Verweis im Plan lösen. */
  function goalBack(plan, card) {
    P.patchCard(card.id, k.unGoalPatch(card, plan));
    P.updatePlan(plan.id, (pl) => (pl.goal?.cardId === card.id ? { goal: { ...pl.goal, cardId: null } } : null));
    toast("Die Karte steht wieder in ihrer Spalte.");
  }
  /** Ziel entfernen: Felder weg; Zielkarten werden wieder normale Karten (nichts wird gelöscht). */
  function goalRemove(plan, g) {
    for (const c of k.goalCards(plan, P.cards())) P.patchCard(c.id, k.unGoalPatch(c, plan));
    P.updatePlan(plan.id, { goal: undefined });
    toast(g.card ? "Ziel entfernt, die Zielkarten stehen wieder in den Spalten." : "Ziel entfernt.");
  }

  function renderBody() {
    const a = document.activeElement;
    const typing = a && body.contains(a) && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|search|url)$/.test(a.type))) && a.value !== a.defaultValue;
    if (typing) { T.pending = true; return; }
    const fk = a && body.contains(a) ? a.dataset.fk : null;
    const scroll = [...body.querySelectorAll("[data-sk]")].map((n) => [n.dataset.sk, n.scrollLeft, n.scrollTop]);
    body.textContent = "";
    const wartet = offeneKarten.size ? `${offeneKarten.size === 1 ? "Eine Karte ist" : offeneKarten.size + " Karten sind"} noch nicht gespeichert. Der Planer versucht es weiter, bitte das Fenster offen lassen.`
      : metaOffen ? "Pläne oder Einstellungen sind noch nicht gespeichert. Der Planer versucht es weiter, bitte das Fenster offen lassen." : "";
    note.hidden = !(wartet || T.note); note.textContent = wartet || T.note;
    const r = T.route;
    if (!T.loaded) body.append(h("p", { class: "m-empty", text: T.note ? "Die Karten sind gerade nicht erreichbar." : "Wird geladen." }));
    else if (r.kind === "hub") renderHub();
    else if (r.kind === "tag") P.views.tag(body);
    else if (r.kind === "rueck") P.views.rueck(body);
    else if (r.kind === "meine") P.views.meine(body);
    else {
      const plan = P.plan(r.id);
      if (plan) body.append(goalRow(plan));
      if (plan) ({ board: renderBoard, raster: P.views.raster, zeitplan: P.views.zeitplan, diagramme: P.views.diagramme })[r.view](body, plan);
    }
    for (const [sk, l, t] of scroll) { const n = body.querySelector(`[data-sk="${CSS.escape(sk)}"]`); if (n) { n.scrollLeft = l; n.scrollTop = t; } }
    if (fk) body.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus({ preventScroll: true });
  }
  P.renderBody = renderBody;
  body.addEventListener("focusout", () => { if (T.pending) setTimeout(() => { if (T.pending && !T.drag) { T.pending = false; render(); } }, 0); });

  // ---------- Übersicht: aktive Pläne als große Kacheln, die übrigen klein ----------
  const ring = (frac, label, cls) => h("span", { class: "ring " + cls, style: { "--p": `${Math.round(frac * 100)}%` }, title: `${Math.round(frac * 100)} %` }, h("span", { text: label }));
  function renderHub() {
    const { aktiv: plans, ruhend } = k.splitPlanStates(P.plans());
    const box = h("div", { class: "hub" });
    if (!plans.length && !ruhend.length) {
      box.append(h("div", { class: "hub-empty" },
        h("h2", { text: "Noch kein Plan" }),
        h("p", { text: "Ein Plan sammelt Karten in Spalten, zum Beispiel für ein Projekt oder einen Lebensbereich. Er startet mit der Spalte „To do“." }),
        h("button", { type: "button", class: "btn pri", id: "hub-new", onclick: () => editPlan(null) }, "Neuer Plan")));
      body.append(box);
      return;
    }
    const all = P.cards(), open = all.filter((c) => !c.done);
    const late = open.filter((c) => k.isLate(c, S.today)).length, today = open.filter((c) => c.due === S.today).length;
    const lateBit = (n) => (n ? [" · ", h("span", { class: "late", text: `${n} überfällig` })] : []);
    box.append(h("div", { class: "hub-top" },
      h("button", { type: "button", class: "hub-go", id: "hub-tag", onclick: () => go({ kind: "tag" }) }, ico("sun", 16), h("b", { text: "Mein Tag" }), h("span", { class: "tm" }, `${today} heute fällig`, ...lateBit(late))),
      h("button", { type: "button", class: "hub-go", id: "hub-meine", onclick: () => go({ kind: "meine" }) }, ico("tasks", 16), h("b", { text: "Meine Aufgaben" }),
        h("span", { class: "tm", text: `${open.length} offen in ${plans.length === 1 ? "einem Plan" : plans.length + " Plänen"}` }))));
    const limit = k.activeLimitText(plans);
    if (limit) box.append(h("p", { class: "hub-limit", id: "hub-limit", role: "status", text: limit }));
    const stats = new Map([...plans, ...ruhend].map((pl) => [pl.id, zb.planStats(pl, all, S.today, P.wocheOpt())]));
    const { active, rest, auto } = zb.pickActive(plans, all, S.today);
    const toPlan = (pl) => go({ kind: "plan", id: pl.id, view: "board" });
    if (active.length) {
      box.append(h("h3", { text: auto ? "Gerade aktiv" : "Aktiv · zählt als Zielarbeit" }), h("div", { class: "hub-big" }, active.map((pl) => {
        const s = stats.get(pl.id), nx = s.next;
        return h("article", { class: "tile big", data: { plan: pl.id }, style: { "--c": pl.color }, onclick: (ev) => { if (!ev.target.closest("button, .hub-nx")) toPlan(pl); } },
          h("div", { class: "big-h" }, h("i", { class: "pdot" }), h("button", { type: "button", class: "nm", title: "Plan öffnen", onclick: () => toPlan(pl), text: pl.name }),
            h("span", { class: "hpill" + (s.goal?.reached ? " ok" : ""), title: s.goal ? `Wochenziel: ${s.goal.text}` : null, text: s.goal ? `Woche ${s.pill}` : s.pill })),
          h("div", { class: "big-mid" }, ring(s.frac, s.ring, "lg"),
            h("div", { class: "nums" },
              h("div", {}, h("b", { text: String(s.open) }), " offen"),
              h("div", { class: s.late ? "late" : "" }, h("b", { text: String(s.late) }), " überfällig"),
              h("div", {}, h("b", { text: String(s.doneWeek) }), " erledigt diese Woche"))),
          nx ? h("div", { class: "hub-nx", data: { card: nx.id }, title: "Karte öffnen", onclick: (ev) => { if (!ev.target.closest("button")) P.openCard(nx.id); } },
            P.checkBtn(nx), h("span", { class: "kt", text: nx.title || "(Ohne Titel)" }),
            nx.due ? h("span", { class: "hpill" + (k.isLate(nx, S.today) ? " bad" : ""), text: k.isLate(nx, S.today) ? "überfällig" : dueText(nx.due) }) : null, P.timerBtn(nx))
            : h("div", { class: "hub-nx none", text: s.total ? "Alles erledigt." : "Noch keine Karten." }));
      })));
    }
    box.append(h("h3", { text: active.length ? "Weitere Pläne" : "Pläne" }), h("div", { class: "hub-small" }, rest.map((pl) => {
      const s = stats.get(pl.id);
      const line = s.total ? [`${s.open} offen`, ...lateBit(s.late), s.nextDue ? ` · nächster Termin ${dueText(s.nextDue)}` : ""] : ["Noch keine Karten"];
      return h("button", { type: "button", class: "tile sm", data: { plan: pl.id }, style: { "--c": pl.color }, onclick: () => toPlan(pl) },
        ring(s.frac, `${Math.round(s.frac * 100)}%`, "sm"), h("span", { class: "sm-t" }, h("b", { class: "nm", text: pl.name }), h("span", { class: "tm" }, ...line)));
    }), h("button", { type: "button", class: "tile add", id: "hub-add", onclick: () => editPlan(null) }, ico("plus"), "Neuer Plan")));
    // nicht aktive Pläne: klein und blass, ein Klick öffnet sie (Karten bleiben erhalten)
    if (ruhend.length) box.append(h("h3", { text: "Abgeschlossen" }), h("div", { class: "hub-small hub-arch", id: "hub-archiv" }, ruhend.map((pl) => {
      const s = stats.get(pl.id);
      return h("button", { type: "button", class: "tile sm ruht", data: { plan: pl.id }, style: { "--c": pl.color }, onclick: () => toPlan(pl) },
        ring(s.frac, `${Math.round(s.frac * 100)}%`, "sm"), h("span", { class: "sm-t" }, h("b", { class: "nm", text: pl.name }),
          h("span", { class: "tm", text: `${k.planStateName(pl)} · ${s.total ? `${s.open} offen von ${s.total}` : "keine Karten"}` })));
    })));
    body.append(box);
  }

  // ---------- Karte auf dem Board und in Listen ----------
  const dueText = (key) => { const d = z.diffDays(S.today, key); return d === 0 ? "Heute" : d === 1 ? "Morgen" : d === -1 ? "Gestern" : fmtD(key, { day: "numeric", month: "short", ...(key.slice(0, 4) === S.today.slice(0, 4) ? {} : { year: "numeric" }) }); };
  P.dueText = dueText;
  P.labelChip = (plan, i) => { const name = plan?.labels?.[i]; return h("span", { class: "lab" + (name ? "" : " bare"), style: { "--c": k.LABEL_COLORS[i][0] }, title: k.labelName(plan, i), text: name ? String(name) : "" }); };
  // gerade erledigt: kurze Häkchen-Animation (CSS, bei reduzierter Bewegung aus); negatives Delay hält sie über Neuzeichnen hinweg
  const popAttrs = (age) => (age == null ? {} : { style: { "--pop": `-${Math.round(age)}ms` } });
  P.checkBtn = (card, size = 12, age = k.freshDone(card, Date.now())) => h("button", { type: "button", class: "kchk" + (age != null ? " pop" : ""), ...popAttrs(age), "aria-pressed": String(card.done), "aria-label": card.done ? "Wieder öffnen" : "Als erledigt markieren", title: card.done ? "Wieder öffnen" : "Erledigt",
    onclick: (ev) => { ev.stopPropagation(); P.toggleDone(P.card(card.id) || card); } }, ico("check", size));
  P.metaRow = (card) => {
    const m = h("div", { class: "kmeta" });
    const bit = (cls, icon, text, title) => m.append(h("span", { class: cls, title }, icon ? ico(icon, 14) : null, text));
    if (card.prio !== 2) bit("p" + card.prio, PRIO_ICON[card.prio], k.PRIOS[card.prio], "Priorität: " + k.PRIOS[card.prio]);
    if (card.discarded) bit("disc", "close", "verworfen", card.discardReason ? "Verworfen: " + card.discardReason : "Verworfen");
    if (card.progress === 1) bit("prog", "half", "In Arbeit");
    if (card.due) bit("due" + (k.isLate(card, S.today) ? " late" : card.due === S.today && !card.done ? " today" : ""), "cal", dueText(card.due), "Fällig: " + fmtD(card.due, { weekday: "long", day: "numeric", month: "long", year: "numeric" }));
    const [cd, ct] = k.checkCount(card);
    if (ct) bit("", "list", `${cd}/${ct}`, `Checkliste: ${cd} von ${ct} erledigt`);
    if (card.note.trim()) bit("", "note", "", "Hat eine Notiz");
    if (card.links.length) bit("", "clip", String(card.links.length), card.links.length === 1 ? "Ein Verweis" : `${card.links.length} Verweise`);
    if (card.comments.length) bit("", "talk", String(card.comments.length), card.comments.length === 1 ? "Ein Kommentar" : `${card.comments.length} Kommentare`);
    const b = P.blockOf(card);
    if (b) bit("blk", "clock", `${fmtD(z.dayKey(b.startMs), { weekday: "short" }).replace(".", "")} ${z.hhmm(b.startMs)}`, "Zeitblock im Kalender");
    return m;
  };
  function cardEl(card, plan) {
    const el = h("article", { class: "kcard" + (card.done ? " done" : ""), tabindex: "0", data: { id: card.id } });
    if (card.labels.length) el.append(h("div", { class: "klabs" }, card.labels.map((i) => P.labelChip(plan, i))));
    el.append(h("div", { class: "khead" }, P.checkBtn(card), h("span", { class: "kt", text: card.title || "(Ohne Titel)" }), P.timerBtn(card)));
    const todo = card.checklist.filter((x) => !x.done);
    if (card.showChecklist && todo.length && !card.done) {
      el.append(h("ul", { class: "kcl" }, todo.slice(0, 5).map((x) => h("li", {}, h("label", {}, h("input", { type: "checkbox", "aria-label": x.text,
        onchange: () => { const c = P.card(card.id); if (c) P.patchCard(c.id, { checklist: c.checklist.map((y) => (y.id === x.id ? { ...y, done: true } : y)) }); } }), h("span", { text: x.text })))),
      todo.length > 5 ? h("li", { class: "more", text: `${todo.length - 5} weitere` }) : null));
    }
    el.append(P.metaRow(card));
    return el;
  }

  // ---------- Board ----------
  // Zielkarten stehen im Plan-Kopf (Zeile „Ziel“), nicht in den Spalten
  const visible = (plan) => P.cardsOf(plan.id).filter((c) => !k.isGoalCard(c, plan) && k.matchFilter(c, T.filter, S.today));

  function renderBoard(_, plan) {
    const byBucket = T.group === "bucket";
    const erl = byBucket ? k.doneBucketId(plan) : null; // mit Spalte „Erledigt“ steht Fertiges nur dort, ohne Stapel unter den Spalten
    let groups = k.groupCards(visible(plan), plan, T.group, S.today);
    if (erl) groups = k.doneColumnGroups(groups, erl, Date.now());
    const board = h("div", { class: "board" + (byBucket ? " bybucket" : ""), data: { sk: "board" } });
    for (const g of groups) board.append(column(plan, g, byBucket, erl));
    if (byBucket) {
      const add = h("div", { class: "col-add" });
      const btn = h("button", { type: "button", id: "col-add", onclick: () => {
        const input = h("input", { type: "text", maxlength: "60", placeholder: "Name der Spalte", "aria-label": "Name der neuen Spalte", data: { fk: "newcol" } });
        const done = (save) => { const name = input.value.trim(); input.value = ""; if (save && name) updateBuckets(plan.id, (bs) => [...bs, { id: p.newId().replace(/^t/, "b"), name }]); else render(); };
        input.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); done(true); } else if (ev.key === "Escape") { ev.stopPropagation(); done(false); } };
        input.onblur = () => done(true);
        btn.replaceWith(input); input.focus();
      } }, ico("plus"), "Spalte hinzufügen");
      add.append(btn);
      board.append(add);
    }
    body.append(board);
  }

  function column(plan, g, byBucket, erl = null) {
    const split = T.group !== "progress" && !erl;
    const open = split ? g.cards.filter((c) => !c.done) : g.cards;
    const done = split ? g.cards.filter((c) => c.done) : [];
    const bucket = byBucket ? plan.buckets.find((b) => b.id === g.key) : null;
    const col = h("section", { class: "bcol", data: { g: g.key }, "aria-label": g.title });
    const head = h("header", { class: "bcol-head" }, g.color ? h("i", { class: "cdot", style: { "--c": g.color } }) : null, h("b", { text: g.title }), h("span", { class: "n", text: String(erl && g.key !== erl ? open.filter((c) => !c.done).length : open.length) }));
    if (bucket) {
      const more = h("button", { type: "button", class: "ib sm", "aria-label": `Spalte ${g.title} bearbeiten`, title: "Spalte bearbeiten", "aria-haspopup": "menu", onclick: () => {
        const i = plan.buckets.findIndex((b) => b.id === bucket.id);
        menu(more, [
          { label: "Umbenennen", icon: "edit", run: () => renameBucket(plan, bucket, head) },
          { label: "Farbe", icon: "flag", run: () => colorBucket(plan, bucket, more) },
          i > 0 ? { label: "Nach links", icon: "left", run: () => moveBucket(plan.id, bucket.id, -1) } : null,
          i < plan.buckets.length - 1 ? { label: "Nach rechts", icon: "right", run: () => moveBucket(plan.id, bucket.id, 1) } : null,
          "sep",
          { label: "Spalte löschen", icon: "trash", kind: "warn", run: () => deleteBucket(plan, bucket) },
        ], { align: "right" });
      } }, ico("more"));
      head.append(more);
      head.ondblclick = (ev) => { if (!ev.target.closest("button")) renameBucket(plan, bucket, head); };
    }
    const list = h("div", { class: "bcol-list", data: { sk: "col:" + g.key } }, open.map((c) => cardEl(c, plan)));
    col.append(head, list);
    // Schnell anlegen unten in der Spalte. In anderen Gruppierungen bekommt die Karte gleich die Eigenschaft der Gruppe.
    const blank = k.normCard({ id: "-" });
    const patch = byBucket ? { bucket: g.key } : (g.key === "none" && T.group === "label" ? {} : k.dropPatch(blank, T.group, "none", g.key, S.today));
    if (patch && !(T.group === "progress" && g.key === "2") && !(erl && g.key === erl)) {
      const input = h("input", { type: "text", maxlength: "500", placeholder: "Karte hinzufügen", title: "Mit „#plan“ am Anfang oder Ende in einen anderen Plan", "aria-label": `Karte in ${g.title} hinzufügen`, autocomplete: "off", data: { fk: "add:" + g.key } });
      hashHilfe(input);
      col.append(h("form", { class: "bcol-add", onsubmit: (ev) => {
        ev.preventDefault();
        const pr = L.leseProjekt(input.value, P.plans());
        const q = p.parseQuick(pr.text, S.today);
        input.value = "";
        if (!q.title) return;
        if (pr.projekt && pr.projekt.id !== plan.id) { // „#anderer-plan“: Karte dort, erste Spalte
          if (P.createCard({ ...q, plan: pr.projekt.id, prio: q.prio || 2 })) toast(`Karte in „${pr.projekt.name}“ angelegt`);
          return;
        }
        P.createCard({ ...q, plan: plan.id, ...patch, due: patch.due !== undefined ? patch.due : q.due, prio: patch.prio || q.prio });
        requestAnimationFrame(() => { const l = body.querySelector(`[data-sk="${CSS.escape("col:" + g.key)}"]`); if (l) l.scrollTop = l.scrollHeight; });
      } }, input));
    } else if (!open.length) list.append(h("p", { class: "bcol-empty", text: "Keine Karten." }));
    if (done.length) {
      const key = T.group + ":" + g.key, shown = T.showDone.has(key);
      const age = k.freshestDone(done, Date.now());
      const box = h("div", { class: "bcol-done" }, h("button", { type: "button", class: age != null ? "pop" : null, ...popAttrs(age), "aria-expanded": String(shown), onclick: () => { if (shown) T.showDone.delete(key); else T.showDone.add(key); render(); } }, ico(shown ? "up" : "down", 16), `Erledigt ${done.length}`));
      if (shown) box.append(h("div", { class: "bcol-list" }, done.map((c) => cardEl(c, plan))));
      col.append(box);
    }
    return col;
  }

  /** Vorschläge unter dem Schnellfeld, solange „#…“ getippt wird: Pfeile wählen, Tab oder Enter ergänzt, Esc schließt. */
  function hashHilfe(input) {
    let box = null, i = 0, v = [];
    const zu = () => { box?.remove(); box = null; v = []; input.removeAttribute("aria-activedescendant"); };
    const nimm = (x) => { input.value = x.text; zu(); input.focus(); input.setSelectionRange(input.value.length, input.value.length); };
    const zeig = () => {
      v = L.projektVorschlaege(input.value, P.plans());
      if (!v.length) return zu();
      i = Math.max(0, Math.min(i, v.length - 1));
      if (!box) { box = h("div", { class: "hash-list", role: "listbox", "aria-label": "Pläne" }); input.after(box); }
      box.replaceChildren(...v.map((x, j) => h("div", { class: "hash-opt", role: "option", id: "hash-o-" + j, "aria-selected": String(j === i),
        onpointerdown: (ev) => { ev.preventDefault(); nimm(x); } },
        h("span", { class: "hash-dot", style: { background: x.projekt.color || "var(--acc)" } }), h("b", { text: "#" + L.projektKurz(x.projekt.name) }), h("small", { text: x.projekt.name }))));
      input.setAttribute("aria-activedescendant", "hash-o-" + i);
    };
    input.addEventListener("input", () => { i = 0; zeig(); });
    input.addEventListener("blur", zu);
    input.addEventListener("keydown", (ev) => {
      if (!box) return;
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { i = (i + (ev.key === "ArrowDown" ? 1 : -1) + v.length) % v.length; zeig(); }
      else if (ev.key === "Tab" || ev.key === "Enter") nimm(v[i]);
      else if (ev.key === "Escape") zu();
      else return;
      ev.preventDefault(); ev.stopPropagation();
    });
  }

  function renameBucket(plan, bucket, head) {
    const b = head.querySelector("b");
    if (!b) return;
    const input = h("input", { type: "text", maxlength: "60", value: bucket.name, "aria-label": "Name der Spalte" });
    let over = false;
    const done = (save) => {
      if (over) return; over = true;
      const name = input.value.trim();
      if (save && name && name !== bucket.name) updateBuckets(plan.id, (bs) => bs.map((x) => (x.id === bucket.id ? { ...x, name } : x))); else { input.value = input.defaultValue; render(); }
    };
    input.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); done(true); } else if (ev.key === "Escape") { ev.stopPropagation(); done(false); } };
    input.onblur = () => done(true);
    b.replaceWith(input); head.querySelector(".n")?.remove();
    input.focus(); input.select();
  }
  function colorBucket(plan, bucket, anchor) {
    popover(anchor, (box, close) => {
      const sw = swatches(k.PLAN_COLORS, bucket.color || "", { none: true });
      sw.el.addEventListener("change", () => { close(); updateBuckets(plan.id, (bs) => bs.map((x) => (x.id === bucket.id ? { ...x, color: sw.get() || null } : x))); });
      box.append(h("h3", { text: "Farbe der Spalte" }), h("div", { style: { padding: "4px 8px 8px" } }, sw.el));
    }, { align: "right" });
  }
  async function deleteBucket(plan, bucket) {
    if (plan.buckets.length < 2) { toast("Ein Plan braucht mindestens eine Spalte."); return; }
    // Karten behalten ihren Stand: Offenes landet nie in „Erledigt“, Erledigtes aus „Erledigt“ kommt zurück in seine alte Spalte
    const erl = k.doneBucketId(plan);
    const i = plan.buckets.findIndex((b) => b.id === bucket.id);
    const target = [...plan.buckets.slice(0, i).reverse(), ...plan.buckets.slice(i + 1)].find((b) => b.id !== erl);
    if (!target) { toast("Neben „Erledigt“ braucht ein Plan mindestens eine Spalte für offene Karten."); return; }
    const cards = P.cardsOf(plan.id).filter((c) => c.bucket === bucket.id).sort(k.byOrder), n = cards.length;
    const wohin = bucket.id === erl ? `${n === 1 ? "Die eine Karte bleibt erledigt und wandert" : `Die ${n} Karten bleiben erledigt und wandern`} zurück in ${n === 1 ? "ihre alte Spalte" : "ihre alten Spalten"}, sonst nach „${target.name}“.`
      : `${n === 1 ? "Die eine Karte wandert" : `Die ${n} Karten wandern`} in die Spalte „${target.name}“${cards.some((c) => c.done) ? ", Erledigtes bleibt erledigt" : ""}.`;
    const ok = await ask({ title: "Spalte löschen?", text: `„${bucket.name}“ wird gelöscht.${n ? " " + wohin : ""}`, ok: "Löschen", kind: "warn" });
    if (!ok) return;
    const jetzt = P.plan(plan.id), da = new Set((jetzt?.buckets || []).map((b) => b.id));
    if (!da.has(bucket.id) || !da.has(target.id) || k.doneBucketId(jetzt) !== erl) { toast("Der Plan hat sich inzwischen geändert. Bitte noch einmal."); return; }
    const j = jetzt.buckets.findIndex((b) => b.id === bucket.id), stand = jetzt.buckets[j]; // Rückgängig stellt den Stand von jetzt wieder her, nicht den von vor der Frage
    P.withUndo(`Spalte „${stand.name}“ gelöscht`, () => {
      for (const c of P.cardsOf(plan.id).filter((x) => x.bucket === bucket.id).sort(k.byOrder)) {
        const to = bucket.id === erl && c.fromBucket !== erl && da.has(c.fromBucket) ? c.fromBucket : target.id;
        P.patchCard(c.id, { bucket: to, progress: c.progress, fromBucket: null, order: P.cardsOf(plan.id).filter((x) => x.bucket === to).reduce((m, x) => Math.max(m, x.order), 0) + k.ORDER_STEP });
      }
      updateBuckets(plan.id, (bs) => bs.filter((b) => b.id !== bucket.id));
    }, () => updateBuckets(plan.id, (bs) => (bs.some((b) => b.id === bucket.id) ? bs : [...bs.slice(0, j), stand, ...bs.slice(j)])));
  }

  // Ziehen: Karten zwischen und in Spalten, Spalten am Kopf
  body.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    if (ev.target.closest("button, input, select, textarea, a, label")) return;
    // Meine Aufgaben, Board nach Zeit: Karte in eine andere Spalte ziehen setzt die Fälligkeit
    const tc = T.route.kind === "meine" ? ev.target.closest(".tcard") : null;
    if (tc) {
      const r = tc.getBoundingClientRect();
      T.drag = { kind: "tcard", pid: ev.pointerId, x0: ev.clientX, y0: ev.clientY, dx: ev.clientX - r.left, dy: ev.clientY - r.top, el: tc, moved: false, id: tc.dataset.id, from: tc.closest("[data-tcol]")?.dataset.tcol, target: null };
      body.setPointerCapture(ev.pointerId);
      return;
    }
    if (T.route.kind !== "plan" || T.route.view !== "board") return;
    const cardN = ev.target.closest(".kcard");
    const head = !cardN && T.group === "bucket" ? ev.target.closest(".bcol-head") : null;
    if (!cardN && !head) return;
    const el = cardN || head.closest(".bcol");
    const r = el.getBoundingClientRect();
    T.drag = { kind: cardN ? "card" : "col", pid: ev.pointerId, x0: ev.clientX, y0: ev.clientY, dx: ev.clientX - r.left, dy: ev.clientY - r.top, el, moved: false, id: cardN?.dataset.id, from: el.closest(".bcol").dataset.g, target: null };
    body.setPointerCapture(ev.pointerId);
  });
  body.addEventListener("pointermove", (ev) => {
    const d = T.drag;
    if (!d || d.pid !== ev.pointerId) return;
    if (!d.moved) {
      if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 6) return;
      d.moved = true;
      closePopover();
      const r = d.el.getBoundingClientRect();
      if (d.kind === "card" || d.kind === "tcard") {
        d.ghost = d.el.cloneNode(true); d.ghost.classList.add("kghost"); d.ghost.style.width = `${r.width}px`;
        d.ph = h("div", { class: "drop-ph", style: { height: `${r.height}px` } });
        d.el.parentNode.insertBefore(d.ph, d.el);
      } else {
        d.ghost = h("div", { class: "tghost", text: d.el.querySelector(".bcol-head b")?.textContent || "Spalte" });
        d.ph = h("div", { class: "col-ph" });
      }
      document.body.append(d.ghost);
      d.el.classList.add("dragging");
    }
    const off = d.kind === "col" ? [12, 8] : [-d.dx, -d.dy];
    d.ghost.style.left = `${ev.clientX + off[0]}px`; d.ghost.style.top = `${ev.clientY + off[1]}px`;
    if (d.kind === "tcard") {
      const tb = body.querySelector(".tboard");
      if (tb) { const br = tb.getBoundingClientRect(); if (ev.clientX < br.left + 48) tb.scrollLeft -= 18; else if (ev.clientX > br.right - 48) tb.scrollLeft += 18; }
      for (const c of body.querySelectorAll("[data-tcol].dropcol, [data-tcol].nodrop")) c.classList.remove("dropcol", "nodrop");
      const col = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-tcol]");
      if (!col || !body.contains(col) || col.dataset.tcol === d.from) { d.target = null; return; }
      const wk = col.dataset.tcol.startsWith("d:") ? col.dataset.tcol.slice(2) : null;
      const ok = wk ? !!zb.weekDrop(wk, P.heute()) : !!zb.dropDue(col.dataset.tcol, S.today);
      col.classList.add(ok ? "dropcol" : "nodrop");
      d.target = { key: col.dataset.tcol };
      return;
    }
    const board = body.querySelector(".board");
    if (!board) return;
    const br = board.getBoundingClientRect();
    if (ev.clientX < br.left + 48) board.scrollLeft -= 18; else if (ev.clientX > br.right - 48) board.scrollLeft += 18;
    if (d.kind === "col") {
      const cols = [...board.querySelectorAll(":scope > .bcol")].filter((n) => n !== d.el);
      let index = cols.findIndex((n) => { const r = n.getBoundingClientRect(); return ev.clientX < r.left + r.width / 2; });
      if (index < 0) index = cols.length;
      board.insertBefore(d.ph, index < cols.length ? cols[index] : board.querySelector(".col-add"));
      d.target = { index };
      return;
    }
    for (const c of body.querySelectorAll(".bcol.dropcol")) c.classList.remove("dropcol");
    const col = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".bcol");
    if (!col || !body.contains(col)) { d.target = null; return; }
    const list = col.querySelector(".bcol-list");
    const lr = list.getBoundingClientRect();
    if (ev.clientY < lr.top + 32) list.scrollTop -= 12; else if (ev.clientY > lr.bottom - 32) list.scrollTop += 12;
    if (T.group !== "bucket") {
      d.target = { key: col.dataset.g, index: 0 };
      col.classList.toggle("dropcol", col.dataset.g !== d.from);
      if (d.ph.parentNode !== list) list.append(d.ph);
      return;
    }
    const cards = [...list.querySelectorAll(":scope > .kcard")].filter((n) => n !== d.el);
    let index = cards.findIndex((n) => { const r = n.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
    if (index < 0) index = cards.length;
    if (index < cards.length) list.insertBefore(d.ph, cards[index]); else list.append(d.ph);
    d.target = { key: col.dataset.g, index };
  });
  function endDrag(ev, cancel) {
    const d = T.drag;
    if (!d || d.pid !== ev.pointerId) return;
    T.drag = null;
    try { body.releasePointerCapture(ev.pointerId); } catch { /* schon frei */ }
    d.ghost?.remove(); d.ph?.remove(); d.el.classList.remove("dragging");
    for (const c of body.querySelectorAll(".dropcol, .nodrop")) c.classList.remove("dropcol", "nodrop");
    const plan = P.plan(T.route.id);
    if (d.kind === "tcard") { if (!cancel) { if (!d.moved) P.openCard(d.id); else if (d.target) (d.target.key.startsWith("d:") ? dropOnWeekDay(d.id, d.target.key.slice(2)) : dropOnDay(d.id, d.target.key)); } }
    else if (!cancel && plan) {
      if (!d.moved) { if (d.kind === "card") P.openCard(d.id); }
      else if (d.target && d.kind === "col") updateBuckets(plan.id, (bs) => k.moveItem(bs, bs.findIndex((b) => b.id === d.from), d.target.index));
      else if (d.target) dropCard(plan, d);
    }
    T.pending = false;
    render();
  }
  /** Meine Aufgaben: Karte in eine Zeitspalte legen. Nur die Fälligkeit ändert sich, Zeitblöcke bleiben. */
  function dropOnDay(id, key) {
    const card = P.card(id);
    if (!card) return;
    const patch = zb.dropDue(key, S.today);
    if (!patch) { toast(key === "late" ? "In „Überfällig“ lässt sich nichts ablegen." : "Diese Woche ist kein Tag nach morgen mehr frei."); return; }
    if (patch.due === card.due) return;
    const prev = { due: card.due, start: card.start };
    if (!P.patchCard(id, patch)) return;
    toast(patch.due ? `Fällig ${dueText(patch.due)}` : "Datum entfernt", () => P.patchCard(id, prev));
  }
  P.dropOnDay = dropOnDay;
  /** Meine Aufgaben, Woche: Karte auf einen Tag legen. Nur der Plantag (myDay) ändert sich, Fälligkeit und Zeitblöcke bleiben. */
  function dropOnWeekDay(id, key) {
    const card = P.card(id);
    if (!card) return;
    const patch = zb.weekDrop(key, P.heute());
    if (!patch) { toast("Auf vergangene Tage lässt sich nichts legen."); return; }
    if (patch.myDay === (card.myDay || null)) return;
    const prev = { myDay: card.myDay || null };
    if (!P.patchCard(id, patch)) return;
    toast(patch.myDay ? `Geplant für ${patch.myDay === P.heute() ? "heute" : fmtD(patch.myDay, { weekday: "long", day: "numeric", month: "short" })}` : "Tag entfernt", () => P.patchCard(id, prev));
  }
  function dropCard(plan, d) {
    const card = P.card(d.id);
    if (!card) return;
    const { key, index } = d.target;
    if (T.group === "bucket") {
      const list = (k.groupCards(visible(plan), plan, "bucket", S.today).find((g) => g.key === key)?.cards || []).filter((c) => !c.done);
      for (const { id, ...patch } of k.placeCard(list, card, index, { bucket: key })) P.patchCard(id, patch);
    } else if (key !== d.from) {
      const patch = k.dropPatch(card, T.group, d.from, key, S.today);
      if (!patch) toast("Dort lässt sich die Karte nicht ablegen."); else P.patchCard(card.id, patch);
    }
  }
  body.addEventListener("pointerup", (ev) => endDrag(ev, false));
  body.addEventListener("pointercancel", (ev) => endDrag(ev, true));
  body.addEventListener("keydown", (ev) => {
    const cardN = ev.target.closest?.(".kcard, .mrow, .tcard");
    if (cardN && ev.target === cardN && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); P.openCard(cardN.dataset.id); }
  });

  // ---------- aus der Mail ----------
  /** „Als Karte anlegen“ fragt nach Plan und Spalte. Löst sich erst auf, wenn die Karte angelegt ist. */
  function createFromMail(t) {
    return new Promise((resolve, reject) => {
      const plans = P.plans();
      const NEW = "+neu";
      ask({ title: "Als Karte anlegen", ok: "Anlegen", build: (box) => {
        const title = h("input", { type: "text", id: "mk-title", maxlength: "500", value: String(t?.title || "").slice(0, 500) });
        const planSel = select({ id: "mk-plan" }, [...plans.map((pl) => [pl.id, pl.name]), [NEW, "Neuer Plan …"]], plans.some((x) => x.id === ctx.pref.lastPlan) ? ctx.pref.lastPlan : plans[0]?.id ?? NEW);
        const bucketSel = h("select", { id: "mk-bucket" });
        const newName = h("input", { type: "text", id: "mk-newplan", maxlength: "60", placeholder: "Name des neuen Plans" });
        const wBucket = field("Spalte", bucketSel), wNew = field("Name des neuen Plans", newName);
        const fill = () => {
          const pl = plans.find((x) => x.id === planSel.value);
          bucketSel.textContent = "";
          for (const b of pl?.buckets || []) bucketSel.append(h("option", { value: b.id }, b.name));
          wBucket.hidden = !pl; wNew.hidden = !!pl;
        };
        planSel.onchange = fill;
        box.append(field("Titel", title), field("Plan", planSel), wBucket, wNew);
        fill();
        return () => {
          const name = title.value.trim();
          if (!name) return null;
          if (planSel.value === NEW) return newName.value.trim() ? { title: name, newPlan: newName.value.trim() } : null;
          return { title: name, plan: planSel.value, bucket: bucketSel.value };
        };
      } }).then((v) => {
        if (!v) { reject(new Error("abgebrochen, keine Karte angelegt")); return; }
        const plan = v.newPlan ? createPlan(v.newPlan).id : v.plan;
        const url = typeof t?.source?.url === "string" && t.source.url.startsWith("https://") ? t.source.url : null;
        const card = P.createCard({ title: v.title, note: t?.notes, plan, bucket: v.bucket, source: { kind: "mail", link: url, threadId: String(t?.source?.threadId ?? "") } });
        if (card && url) P.patchCard(card.id, { links: [{ id: p.newId(), title: "Mail in Gmail", url }] });
        resolve(true);
      });
    });
  }

  // ---------- Tasten im Planer ----------
  function key(ev) {
    const kk = ev.key.toLowerCase();
    const r = T.route;
    if (kk === "/") { document.getElementById("pl-q")?.focus(); return !!document.getElementById("pl-q"); }
    if (kk === "n" || kk === "q") { focusQuick(); return true; }
    if (kk === "p") { go({ kind: "tag" }); P.planDayNow?.(); return true; }
    if (kk === "r") { go({ kind: "rueck" }); return true; }
    if (kk === "f" && !document.querySelector(".pal, dialog[open]")) { P.openFocus(); return true; }
    if (r.kind === "plan" && /^[1-4]$/.test(kk)) { go({ ...r, view: VIEWS[+kk - 1][0] }); return true; }
    return false;
  }
  function focusQuick() {
    if (!P.plans().length) { editPlan(null); return; }
    if (T.route.kind === "plan" && T.route.view !== "board") go({ ...T.route, view: "board" });
    else if (T.route.kind !== "plan" && T.route.kind !== "meine") go({ kind: "meine" });
    renderNow();
    (body.querySelector(".bcol-add input") || document.getElementById("mine-quick"))?.focus();
  }

  // ---------- Befehlszeile (Strg+K) und Rechtsklick-Menüs, Schnittstelle in src/befehle/ ----------
  const nextMonday = () => z.addDays(S.today, 7 - z.weekday(S.today));
  /** Freie Lücke heute oder morgen suchen und dort blocken. */
  P.blockSoon = async (card) => {
    const dur = p.planDur(card, P.settings().defDur, P.settings().buffer) / 6e4;
    const at = await P.suggestSlot(card, dur).catch(() => null);
    if (at == null) { toast("Heute und morgen ist keine Lücke frei."); return; }
    const c = P.card(card.id);
    if (c && !c.done) await P.createBlock(c, at, dur); // während der Suche gelöscht oder erledigt: kein Block mehr
  };
  function cardMenu(id) {
    const c = P.card(id);
    if (!c) return null;
    const plan = P.plan(c.plan);
    const set = (patch) => () => P.patchCard(c.id, patch);
    return [
      { titel: "Öffnen", symbol: "bearbeiten", kuerzel: "Enter", ausfuehren: () => P.openCard(c.id) },
      { titel: c.done ? "Wieder öffnen" : "Erledigt", symbol: "erledigt", ausfuehren: () => P.toggleDone(c) },
      { titel: "Zeit im Kalender blocken", symbol: "uhr", deaktiviert: c.done || !S.mcp, ausfuehren: () => P.blockSoon(c) },
      { titel: c.myDay === P.heute() ? "Aus Mein Tag nehmen" : "Zu Mein Tag", symbol: "stern", ausfuehren: () => P.patchCard(c.id, { myDay: P.card(c.id)?.myDay === P.heute() ? null : P.heute() }) },
      { titel: "Fälligkeit", symbol: "kalender", untermenue: [["Heute", S.today], ["Morgen", z.addDays(S.today, 1)], ["Nächste Woche", nextMonday()]]
        .map(([n, d]) => ({ titel: n, haken: c.due === d, ausfuehren: set({ due: d }) })).concat(["-", { titel: "Ohne Datum", deaktiviert: !c.due, ausfuehren: set({ due: null }) }]) },
      { titel: "Priorität", symbol: "flagge", untermenue: k.PRIO_ORDER.map((v) => ({ titel: k.PRIOS[v], haken: c.prio === v, ausfuehren: set({ prio: v }) })) },
      { titel: "Fortschritt", symbol: "erledigt", untermenue: k.PROGRESS.map((n, i) => ({ titel: n, haken: c.progress === i, ausfuehren: () => { if (P.card(c.id)?.progress !== i) P.setProgress(c.id, i); } })) },
      { titel: "In Spalte verschieben", symbol: "verschieben", deaktiviert: !plan, untermenue: () => (plan?.buckets || []).map((b) => ({ titel: b.name, haken: c.bucket === b.id,
        ausfuehren: () => P.patchCard(c.id, { bucket: b.id, order: P.cardsOf(plan.id).filter((x) => x.bucket === b.id).reduce((m, x) => Math.max(m, x.order), 0) + k.ORDER_STEP }) })) },
      { titel: "In Plan verschieben", symbol: "planer", untermenue: () => P.plans().map((pl) => ({ titel: pl.name, haken: c.plan === pl.id, deaktiviert: !pl.buckets.length,
        ausfuehren: () => P.moveToPlan(c.id, pl.id) })) },
      { titel: "Als Ziel des Plans", symbol: "flagge", deaktiviert: !plan || k.isGoalCard(c, plan), ausfuehren: () => P.updatePlan(plan.id, (pl) => ({ goal: { ...(pl.goal || {}), cardId: c.id } })) },
      { titel: "Kopie anlegen", symbol: "kopieren", ausfuehren: () => { if (P.copyCard(c.id)) toast("Kopie angelegt"); } },
      ...(c.discarded && k.isEmptyCard(c) ? [] : ["-"]),
      ...(c.discarded ? [] : [{ titel: "Verwerfen", symbol: "loeschen", gefahr: true, ausfuehren: () => P.discardCard(c) }]),
      ...(k.isEmptyCard(c) ? [{ titel: "Löschen", symbol: "loeschen", gefahr: true, ausfuehren: () => P.deleteCard(c) }] : []),
    ];
  }
  /** Alle offenen Karten einer Spalte abhaken: erst nach Rückfrage, mit einem gemeinsamen Rückgängig. */
  async function allDone(planId, b) {
    const offen = () => P.cardsOf(planId).filter((c) => c.bucket === b.id && !c.done && !k.isGoalCard(c, P.plan(planId)));
    const gefragt = new Set(offen().map((c) => c.id)), n = gefragt.size, wort = (x) => (x === 1 ? "Eine Karte" : `${x} Karten`);
    if (!n || !(await ask({ title: "Alle Karten erledigt?", text: `${wort(n)} in „${b.name}“ ${n === 1 ? "wird" : "werden"} als erledigt markiert${T.filter.q || k.filterCount(T.filter) ? ", auch die gerade ausgefilterten" : ""}.`, ok: "Alle erledigt" }))) return;
    let fertig = 0;
    P.withUndo(() => `${wort(fertig)} erledigt`, () => { for (const c of offen()) if (gefragt.has(c.id) && P.patchCard(c.id, { progress: 2 })) fertig++; }); // nur die Karten, nach denen gefragt wurde
  }
  function bucketMenu(colEl) {
    const plan = P.plan(T.route.id);
    const b = plan?.buckets.find((x) => x.id === colEl.dataset.g);
    if (!plan || !b || T.group !== "bucket") return null;
    const i = plan.buckets.indexOf(b);
    const open = P.cardsOf(plan.id).filter((c) => c.bucket === b.id && !c.done && !k.isGoalCard(c, plan));
    const head = colEl.querySelector(".bcol-head");
    return [
      { titel: "Karte hinzufügen", symbol: "plus", ausfuehren: () => colEl.querySelector(".bcol-add input")?.focus() },
      { titel: "Umbenennen", symbol: "bearbeiten", ausfuehren: () => renameBucket(plan, b, head) },
      { titel: "Farbe", symbol: "farbe", ausfuehren: () => colorBucket(plan, b, head) },
      { titel: "Nach links", symbol: "navigation", deaktiviert: i === 0, ausfuehren: () => moveBucket(plan.id, b.id, -1) },
      { titel: "Nach rechts", symbol: "navigation", deaktiviert: i === plan.buckets.length - 1, ausfuehren: () => moveBucket(plan.id, b.id, 1) },
      { titel: "Alle Karten erledigt", symbol: "erledigt", deaktiviert: !open.length, ausfuehren: () => allDone(plan.id, b) },
      "-",
      { titel: "Spalte löschen", symbol: "loeschen", gefahr: true, deaktiviert: plan.buckets.length < 2, ausfuehren: () => deleteBucket(plan, b) },
    ];
  }
  /** Rechtsklick im Planer oder auf eine Fälligkeitsmarke: Einträge oder null. */
  function menuAt(target) {
    const logN = target.closest(".lg-blk[data-id]");
    if (logN && P.logMenu) return P.logMenu(logN);
    const cardN = target.closest(".kcard[data-id], .mrow[data-id], .zchip[data-id], .zitem[data-id], tr[data-id], [data-card]");
    if (cardN) return cardMenu(cardN.dataset.id || cardN.dataset.card);
    const col = target.closest(".bcol[data-g]");
    return col && root.contains(col) ? bucketMenu(col) : null;
  }
  function commands(bz) {
    const r = T.route, inPlan = r.kind === "plan" && P.plan(r.id);
    const list = [
      { id: "p-tag", titel: "Mein Tag", gruppe: "Navigation", symbol: "planer", ausfuehren: () => { ctx.setArea("planer"); go({ kind: "tag" }); } },
      { id: "p-rueck", titel: "Wochenrückblick", gruppe: "Navigation", kuerzel: "R", symbol: "planer", stichworte: ["rückblick", "woche", "stunden", "review"], ausfuehren: () => { ctx.setArea("planer"); go({ kind: "rueck" }); } },
      { id: "p-meine", titel: "Meine Aufgaben", gruppe: "Navigation", symbol: "aufgabe", ausfuehren: () => { ctx.setArea("planer"); go({ kind: "meine" }); } },
      ...P.plans().filter(k.isOpenPlan).map((pl) => ({ id: "p-plan-" + pl.id, titel: "Plan öffnen: " + pl.name, gruppe: "Navigation", symbol: "planer", stichworte: ["plan"], ausfuehren: () => { ctx.setArea("planer"); go({ kind: "plan", id: pl.id, view: "board" }); } })),
      { id: "p-karte", titel: "Neue Karte", gruppe: "Planer", kuerzel: "Q", symbol: "karte", stichworte: ["aufgabe", "task"], ausfuehren: () => bz.oeffnen("Aufgabe ") },
      { id: "p-eingang", titel: "In den Eingang notieren", gruppe: "Planer", kuerzel: "Strg+Umschalt+E", symbol: "plus", stichworte: ["eingang", "braindump", "einfall", "notiz", "inbox"], ausfuehren: () => P.openEingang() },
      { id: "p-wunsch", titel: "Wunsch notieren", untertitel: "Karte im Plan „Planer-Wünsche“", gruppe: "Planer", symbol: "karte", stichworte: ["wunsch", "idee", "feedback", "verbesserung"], ausfuehren: () => bz.oeffnen("Wunsch ", { amEnde: true }) },
      { id: "p-neuplan", titel: "Neuer Plan", gruppe: "Planer", symbol: "plus", ausfuehren: () => { ctx.setArea("planer"); editPlan(null); } },
      { id: "p-planen", titel: "Automatisch einplanen", gruppe: "Planer", kuerzel: "P", symbol: "uhr", stichworte: ["tag planen", "einplanen", "zeitraum"], ausfuehren: () => { ctx.setArea("planer"); go({ kind: "tag" }); P.planDayNow?.(); } },
      { id: "p-planen-heute", titel: "Heute planen", gruppe: "Planer", symbol: "uhr", stichworte: ["einplanen", "automatisch", "tag planen"], ausfuehren: () => { ctx.setArea("planer"); go({ kind: "tag" }); P.planFor?.({ kind: "heute" }, true); } },
      { id: "p-morgen", titel: "Morgen-Übersicht zeigen", gruppe: "Planer", symbol: "stern", stichworte: ["heute", "überblick"], ausfuehren: () => P.morgenZeigen() },
      { id: "p-nachziehen", titel: "Verpasste Blöcke nachziehen", gruppe: "Planer", symbol: "uhr", stichworte: ["aufholen", "verschieben", "vergangen"], ausfuehren: () => P.nachziehen() },
      { id: "p-postfach", titel: "Postfach jetzt prüfen", untertitel: "Karten-Aufträge aus Gmail abholen", gruppe: "Planer", symbol: "planer", stichworte: ["gmail", "aufträge", "abholen", "eingang", "mail"], ausfuehren: async () => {
        const st = await P.postfachPruefen();
        if (!st) toast("Das Postfach braucht die Verbindung zu Gmail.");
        else if (st.aus) toast(standText(st));
        else if (!st.neu) toast(st.problem || st.hinweis || "Postfach geprüft: nichts Neues.");
      } },
      { id: "p-sichern", titel: "Alles als JSON sichern", untertitel: "Pläne, Karten und Einstellungen als Datei", gruppe: "Einstellungen", symbol: "archiv", stichworte: ["sicherung", "export", "backup", "json", "herunterladen"], ausfuehren: () => P.exportBackup() },
      { id: "p-planen-morgen", titel: "Morgen planen", gruppe: "Planer", symbol: "uhr", stichworte: ["einplanen", "automatisch", "tag planen"], ausfuehren: () => { ctx.setArea("planer"); go({ kind: "tag" }); P.planFor?.({ kind: "morgen" }, true); } },
    ];
    if (inPlan && ctx.isArea("planer")) {
      if (r.view === "board" && T.group === "bucket") list.push({ id: "p-spalte", titel: "Neue Spalte", gruppe: "Planer", symbol: "plus", ausfuehren: () => { document.getElementById("col-add")?.click(); } });
      for (const [v, n] of VIEWS) if (v !== r.view) list.push({ id: "p-v-" + v, titel: "Ansicht " + n, gruppe: "Planer", symbol: "planer", ausfuehren: () => go({ ...r, view: v }) });
    }
    if (k.filterCount(T.filter) || T.filter.q) list.push({ id: "p-filter", titel: "Filter zurücksetzen", gruppe: "Planer", symbol: "suche", ausfuehren: () => { T.filter = k.emptyFilter(); top.dataset.sig = ""; render(); } });
    return list;
  }
  const searchCards = (text, filtere) => filtere(P.cards(), text, (c) => c.title || "", { max: 8 }).map((c) => ({
    titel: c.title || "(Ohne Titel)", untertitel: [P.plan(c.plan)?.name, c.due ? "fällig " + dueText(c.due) : "", c.done ? "erledigt" : ""].filter(Boolean).join(" · "),
    gruppe: "Karten", ausfuehren: () => P.openCard(c.id) }));
  /** Karte aus der Befehlszeile: im Plan aus „#plan“, sonst im offenen, im zuletzt genutzten oder „Eingang“. */
  function quickCard(o) {
    if (o.art === "wunsch") return wishCard(o.titel);
    const plans = P.plans();
    const plan = (o.projekt && P.plan(o.projekt.id)) || (T.route.kind === "plan" && P.plan(T.route.id)) || P.plan(ctx.pref.lastPlan) || P.plan(k.EINGANG) || plans[0];
    if (!plan) { toast("Erst einen Plan anlegen."); ctx.setArea("planer"); editPlan(null); return null; }
    const c = P.createCard({ title: o.titel, due: o.faellig || null, durMin: o.dauer || null, prio: o.prio || 2, plan: plan.id });
    if (!c) return null;
    toast(`Karte in „${plan.name}“ angelegt`);
    if (o.startMs && S.mcp) P.createBlock(c, o.startMs, Math.max(15, Math.round(((o.endeMs || o.startMs + 18e5) - o.startMs) / 6e4)));
    return c;
  }
  /** Wunsch an den Planer: Karte im Plan „Planer-Wünsche“, den Plan bei Bedarf anlegen (ohne automatisches Einplanen). */
  function wishCard(title) {
    const made = !k.planByName(P.plans(), k.WUNSCH_PLAN);
    const plan = made ? createPlan(k.WUNSCH_PLAN, null, false) : k.planByName(P.plans(), k.WUNSCH_PLAN);
    if (!plan) return null;
    const last = ctx.pref.lastPlan;
    const c = P.createCard({ title, plan: plan.id });
    ctx.pref.lastPlan = last; ctx.savePref(); // Wünsche sollen „Neue Karte“ nicht in diesen Plan lenken
    if (!c) return null;
    toast(made ? `Plan „${plan.name}“ angelegt, Wunsch notiert` : `Wunsch in „${plan.name}“ notiert`);
    return c;
  }

  initCard(P); initViews(P); initMine(P); initReview(P); initFocus(P); initSettings(P); initHinweise(P);
  start();
  render();
  return {
    frameWindows: (dayKey) => p.frameWindows(P.frames(), dayKey).map((w) => { const f = P.frames().find((x) => x.id === w.id); return { ...w, name: String(f?.name ?? ""), color: P.fColor(f?.color) }; }),
    /** Erledigt-Häkchen für die Tagesspalte (nur Anzeige): [{id, title, ms, color, lane}], zeitlich aufsteigend. */
    doneMarks: (dayKey, pxMin = 1) => { const m = k.doneOnDay(P.cards(), dayKey).map((c) => ({ id: c.id, title: c.title || "(Ohne Titel)", plan: P.plan(c.plan)?.name || "", ms: c.doneAt, color: P.plan(c.plan)?.color || "var(--acc)" })); const l = k.markLanes(m.map((x) => z.wallMinutes(x.ms) * pxMin), 14); return m.map((x, i) => ({ ...x, lane: l[i] })); },
    hatArbeit: () => az.hatArbeit(P.arbeit()),
    /** Arbeitszeiten-Ebene: [{dayKey, startMs, endMs}] der gezeigten Tage. */
    arbeitszeiten: (keys) => az.arbeitszeiten(P.arbeit(), keys),
    arbeitBearbeiten: (montag) => P.arbeitBearbeiten(montag),
    /** Logbuch-Ebene: erfasste Läufe des Tages [{id, title, startMs, endMs, running, color, plan}] und Tagessumme in Minuten. */
    logDay: (dayKey, now = Date.now()) => {
      const entries = lb.calendarEntries(P.cards(), { dayStartMs: z.wallToMs(dayKey, 0), dayEndMs: z.wallToMs(z.addDays(dayKey, 1), 0), now })
        .map((e) => ({ ...e, color: P.plan(e.plan)?.color || "var(--acc)", plan: P.plan(e.plan)?.name || "" }));
      return { entries, sum: lb.sumMin(entries) };
    },
    /** Logbuch-Ebene: Stand eines geplanten Zeitblocks ("ja", "teil", "nein", "offen") oder null, wenn kein Block. */
    logState: (e, now = Date.now()) => {
      const id = p.taskIdOf(e.raw), c = id && T.cards.get(id);
      if (!c) return null;
      return lb.blockState(e, lb.calendarEntries([c], { dayStartMs: e.startMs, dayEndMs: e.endMs, now }), now);
    },
    /** Postfach starten, sobald Gmail verbunden ist: gmail(tool, input) ruft ein Gmail-Werkzeug. */
    startePostfach,
    onEvents, onEventDeleted, onEventMoved, createFromMail, key, focusQuick, menuAt, commands, searchCards, quickCard,
    /** Pläne für „#plan“ in der Befehlszeile: [{id, name}]. */
    projekte: () => P.plans().map((x) => ({ id: x.id, name: x.name })),
    openCards: () => P.cards().filter((c) => !c.done && !P.blockOf(c)).sort(k.byOrder).slice(0, 15).map((c) => ({ id: c.id, title: c.title || "(Ohne Titel)" })),
    quickDue: (id, key) => { P.patchCard(id, { due: key }); toast("Fälligkeit gesetzt"); },
    blockAt: (id, ms) => { const c = P.card(id); if (c) P.createBlock(c, ms, p.planDur(c, P.settings().defDur, P.settings().buffer) / 6e4); },
    /** Einstellungen der Oberfläche im eigenen Dokument sichern (geräteübergreifend, ohne Pläne). Vor dem
     *  bestätigten Stand wartet das Schreiben, damit kein alter Stand aus dem Zwischenspeicher gewinnt. */
    saveUi: () => {
      if (T.store && T.store.kind !== "db") return;
      if (!uiBereit()) { uiWarte = true; return; }
      T.store.setUi(ctx.uiShared()).catch(() => {});
    },
    /** Aktueller Weg im Planer (für den Verlauf) und Wiederherstellen eines Wegs. */
    route: () => ({ ...T.route }),
    restoreRoute: (r) => go(r),
    openSettings: () => P.openSettings(),
    openCard: (id) => P.openCard(id),
    /** Karte im Planer zeigen: zum Plan der Karte wechseln und sie öffnen (Klick auf ein Abschluss-Häkchen im Kalender). */
    showCard: (id) => { const c = P.card(id); if (!c) return; if (P.plan(c.plan)) go({ kind: "plan", id: c.plan, view: T.route.kind === "plan" && T.route.id === c.plan ? T.route.view : "board" }); P.openCard(id); },
    show: () => { T.stale = true; top.dataset.sig = ""; if (T.route.kind === "tag") P.loadDay?.(false); renderNow(); },
    planDay: () => { go({ kind: "tag" }); P.planDayNow?.(); },
    cardOfEvent: (e) => { const id = p.taskIdOf(e.raw); return id && T.cards.has(id) ? id : null; },
    isBlock: (e) => !!p.taskIdOf(e.raw),
    isDone: (e) => !!T.cards.get(p.taskIdOf(e.raw))?.done,
    orphanInfo: (e) => (p.taskIdOf(e.raw) && !T.cards.has(p.taskIdOf(e.raw)) ? "Zeitblock einer Karte, die es nicht mehr gibt." : ""),
    /** Offene Karten mit Fälligkeit im Zeitraum, für die Marken im Kalender. Liegt der
     *  Zeitblock am Tag der Fälligkeit, zeigt der Block die Karte schon: keine zweite Marke. */
    dueCards: (from, days) => P.cards().filter((c) => {
      if (c.done || !c.due || z.diffDays(from, c.due) < 0 || z.diffDays(from, c.due) >= days) return false;
      const b = P.blockOf(c);
      return !b || z.dayKey(b.startMs) !== c.due;
    })
      .map((c) => ({ id: c.id, title: c.title || "(Ohne Titel)", due: c.due, late: k.isLate(c, S.today), color: P.plan(c.plan)?.color || k.PLAN_COLORS[0], plan: P.plan(c.plan)?.name || "" })),
  };
}
