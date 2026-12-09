// Planer-Postfach: Karten-Aufträge aus dem Gmail-Label „Planer/Eingang“ abholen.
// Automatische Läufe (VPS) können den Planer-Speicher nicht schreiben. Sie legen je Auftrag
// eine Mail mit genau einem JSON-Objekt in das Label, der Planer holt sie beim Start und
// alle 5 Minuten ab. Ablauf je Verlauf: prüfen, Karte schreiben, erst dann in den Papierkorb.
// Ungültiges bekommt das Label „Planer/Fehler“ und bleibt liegen. Bestehende Karten werden
// nie geändert. Die Karten-ID folgt aus der Kennung: zwei offene Fenster schreiben dieselbe
// Karte und nie zwei. Reine Logik ohne DOM, Gmail und Speicher kommen von außen.

export const LABEL_EINGANG = "Planer/Eingang";
export const LABEL_FEHLER = "Planer/Fehler";
export const BETREFF = "[planer-postfach]";
export const INTERVALL_MS = 5 * 60e3;
/** Suche wie vom Connector empfohlen: „/“ im Label-Namen als „-“; nur Einzelmail-Verläufe, daher genügt die Verneinung. */
export const SUCHE = "label:planer-eingang -label:planer-fehler";
export const GRENZEN = { text: 50000, kennung: 200, titel: 200, notiz: 5000, links: 20, linkTitel: 200, url: 2000, checkliste: 50, punkt: 300, verlaeufe: 20 };
const ORDER_STEP = 1024; // wie karten.js

const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
const STEUER = /[\u0000-\u001f\u007f]/;
const DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Echtes Kalenderdatum JJJJ-MM-TT? */
function datumOk(s) {
  const m = DATUM.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Nur https-Adressen mit Rechner, ohne Zugangsdaten. */
export function httpsUrl(u) {
  if (typeof u !== "string" || u.length > GRENZEN.url) return null;
  try {
    const x = new URL(u.trim());
    return x.protocol === "https:" && x.hostname && !x.username && !x.password ? x.href : null;
  } catch { return null; }
}

/** Spalte per ID, sonst per Name (ohne Rücksicht auf Groß- und Kleinschreibung). */
export function findeSpalte(plan, spalte) {
  const s = String(spalte ?? "").trim();
  if (!s || !Array.isArray(plan?.buckets)) return null;
  return plan.buckets.find((b) => b.id === s) || plan.buckets.find((b) => String(b.name ?? "").trim().toLowerCase() === s.toLowerCase()) || null;
}

/**
 * Eine Nachricht streng prüfen. {betreff, text} wie aus get_thread, plans wie im Planer.
 * Ergebnis {ok: true, auftrag} oder {ok: false, fehler, kennung?}.
 */
export function pruefeNachricht({ betreff, text } = {}, plans = []) {
  const bad = (fehler, kennung) => ({ ok: false, fehler, ...(kennung ? { kennung } : {}) });
  const roh = String(text ?? "").trim();
  if (!roh) return bad("Die Nachricht hat keinen Text.");
  if (roh.length > GRENZEN.text) return bad("Der Text ist zu lang.");
  let d;
  try { d = JSON.parse(roh); } catch { return bad("Der Text ist kein gültiges JSON-Objekt."); }
  if (!isObj(d)) return bad("Der Text ist kein JSON-Objekt.");
  const kennung = typeof d.kennung === "string" ? d.kennung.trim() : "";
  if (!kennung || kennung.length > GRENZEN.kennung || STEUER.test(kennung)) return bad("Die Kennung fehlt oder ist ungültig.");
  if (d.version !== 1) return bad("Unbekannte Version (erwartet 1).", kennung);
  if (d.aktion !== "karte_anlegen") return bad("Unbekannte Aktion (erwartet karte_anlegen).", kennung);
  const b = String(betreff ?? "").trim();
  if (!b.startsWith(BETREFF) || b.slice(BETREFF.length).trim() !== kennung) return bad("Der Betreff passt nicht zur Kennung.", kennung);
  if (typeof d.plan !== "string" || !d.plan) return bad("Der Plan fehlt.", kennung);
  const plan = plans.find((p) => p?.id === d.plan);
  if (!plan) return bad(`Den Plan „${d.plan}“ gibt es nicht.`, kennung);
  if (typeof d.spalte !== "string" || !d.spalte.trim()) return bad("Die Spalte fehlt.", kennung);
  const spalte = findeSpalte(plan, d.spalte);
  if (!spalte) return bad(`Die Spalte „${d.spalte}“ gibt es im Plan nicht.`, kennung);
  const titel = typeof d.titel === "string" ? d.titel.trim() : "";
  if (!titel) return bad("Der Titel fehlt.", kennung);
  if (titel.length > GRENZEN.titel) return bad(`Der Titel ist länger als ${GRENZEN.titel} Zeichen.`, kennung);
  if (d.notiz != null && typeof d.notiz !== "string") return bad("Die Notiz ist kein Text.", kennung);
  const notiz = String(d.notiz ?? "");
  if (notiz.length > GRENZEN.notiz) return bad(`Die Notiz ist länger als ${GRENZEN.notiz} Zeichen.`, kennung);
  if (d.faellig != null && (typeof d.faellig !== "string" || !datumOk(d.faellig))) return bad("Das Fälligkeitsdatum ist ungültig (JJJJ-MM-TT).", kennung);
  if (d.prio != null && !(Number.isInteger(d.prio) && d.prio >= 0 && d.prio <= 4)) return bad("Die Priorität muss 0 bis 4 sein.", kennung);
  if (d.links != null && !Array.isArray(d.links)) return bad("Links müssen eine Liste sein.", kennung);
  const links = [];
  for (const l of d.links || []) {
    if (links.length >= GRENZEN.links) return bad(`Höchstens ${GRENZEN.links} Links.`, kennung);
    const url = isObj(l) ? httpsUrl(l.url) : null;
    if (!url) return bad("Links nur mit https://.", kennung);
    if (l.title != null && typeof l.title !== "string") return bad("Ein Linktitel ist kein Text.", kennung);
    links.push({ title: String(l.title ?? "").trim().slice(0, GRENZEN.linkTitel) || "Link", url });
  }
  if (d.checkliste != null && !Array.isArray(d.checkliste)) return bad("Die Checkliste muss eine Liste sein.", kennung);
  if ((d.checkliste || []).length > GRENZEN.checkliste) return bad(`Höchstens ${GRENZEN.checkliste} Punkte in der Checkliste.`, kennung);
  const checkliste = [];
  for (const x of d.checkliste || []) {
    if (typeof x !== "string" || !x.trim() || x.trim().length > GRENZEN.punkt) return bad(`Checklistenpunkte müssen Text bis ${GRENZEN.punkt} Zeichen sein.`, kennung);
    checkliste.push(x.trim());
  }
  return {
    ok: true,
    auftrag: { kennung, plan: plan.id, bucket: spalte.id, titel, notiz, faellig: d.faellig ?? null, prio: d.prio || 2, links, checkliste },
  };
}

/** Karten-ID aus der Kennung (SHA-256): jedes Fenster und Gerät kommt auf dieselbe. */
export async function kartenId(kennung) {
  const h = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode("planer-postfach:" + kennung));
  return "tpf" + Array.from(new Uint8Array(h).slice(0, 10), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Neue Karte aus einem geprüften Auftrag, ans Ende der Spalte. Unterpunkte bekommen feste IDs. */
export function karteAusAuftrag(a, { id, cards = [], jetzt = Date.now() }) {
  const last = cards.filter((c) => c.plan === a.plan && c.bucket === a.bucket).reduce((m, c) => Math.max(m, Number(c.order) || 0), 0);
  return {
    id, title: a.titel, note: a.notiz, plan: a.plan, bucket: a.bucket, order: last + ORDER_STEP,
    progress: 0, done: false, prio: a.prio, start: null, due: a.faellig, durMin: null, labels: [],
    checklist: a.checkliste.map((text, i) => ({ id: `${id}c${i}`, text, done: false })),
    links: a.links.map((l, i) => ({ id: `${id}l${i}`, ...l })),
    comments: [], createdAt: jetzt, block: null,
    source: { kind: "postfach", kennung: a.kennung }, postfachKennung: a.kennung,
  };
}

/** Anzeige in den Einstellungen. */
export function standText(s, jetzt = Date.now()) {
  if (s?.aus) return "Postfach: aus, " + s.aus;
  if (!s?.zuletzt) return "Postfach: noch nicht geprüft" + (s?.problem ? `. ${s.problem}` : "");
  const tz = { timeZone: "Europe/Berlin" };
  const tag = (ms) => new Date(ms).toLocaleDateString("de-DE", tz);
  const uhr = new Date(s.zuletzt).toLocaleTimeString("de-DE", { ...tz, hour: "2-digit", minute: "2-digit" });
  const wann = tag(s.zuletzt) === tag(jetzt) ? uhr : `${new Date(s.zuletzt).toLocaleDateString("de-DE", { ...tz, day: "2-digit", month: "2-digit" })} ${uhr}`;
  return `Postfach: zuletzt geprüft ${wann}, ${s.uebernommen || 0} übernommen, ${s.fehler || 0} Fehler` + (s.problem ? `. ${s.problem}` : "");
}

const NICHT_VERBUNDEN = new Set(["needs_reauth", "server_not_connected", "server_not_found", "not_in_manifest", "not_granted", "capability_disabled", "capability_removed", "blocked_by_policy", "consent_required"]);
const gmailProblem = (e) => (NICHT_VERBUNDEN.has(e?.code) ? "Gmail ist nicht verbunden." : `Gmail nicht erreichbar (${String(e?.code || e?.message || "Fehler").slice(0, 60)}).`);
const labelListe = (p) => (Array.isArray(p?.labels) ? p.labels : []).filter(isObj).map((l) => ({ id: String(l.labelId ?? l.id ?? ""), name: String(l.name ?? "") }));
const zeitVon = (m) => { const n = Number(m?.internalDate); if (Number.isFinite(n) && n > 0) return n; const t = Date.parse(m?.date); return Number.isFinite(t) ? t : null; };

/** Nur ein Fenster des Browsers prüft zur Zeit (Web Locks); ohne die Schnittstelle läuft es direkt. */
const webSperre = (fn) => (globalThis.navigator?.locks?.request
  ? globalThis.navigator.locks.request("planer-postfach", { ifAvailable: true }, (lock) => (lock ? fn() : null))
  : fn());

/**
 * Postfach anlegen. deps:
 *   gmail(tool, input)  Gmail-Werkzeug aufrufen, Antwort mit .payload
 *   bereit()            true, wenn der Speicher dauerhaft ist und vom Server bestätigt
 *   plans(), cards()    aktueller Stand des Planers
 *   schreibe(card)      Karte speichern, wirft bei Fehler
 *   jetzt(), sperre(fn), speicher {lesen(), schreiben(stand)}, onStand(stand)
 */
export function erstellePostfach(deps) {
  const { gmail, bereit, plans, cards, schreibe } = deps;
  const jetzt = deps.jetzt || Date.now;
  const sperre = deps.sperre || webSperre;
  let stand = { zuletzt: null, uebernommen: 0, fehler: 0, problem: "", ...(deps.speicher?.lesen?.() || {}) };
  delete stand.aus;
  const gemeldet = new Set(); // Fehler-Verläufe, deren Label nicht gesetzt werden konnte
  let laeuft = null, timer = 0, erster = 0;

  const melde = (patch) => {
    stand = { ...stand, ...patch };
    const { aus, ...dauerhaft } = stand;
    void aus;
    try { deps.speicher?.schreiben?.(dauerhaft); } catch { /* egal */ }
    deps.onStand?.({ ...stand });
  };

  async function fehlerLabel(labels) {
    let l = labels.find((x) => x.name === LABEL_FEHLER);
    if (l) return l.id;
    const r = await gmail("create_label", { displayName: LABEL_FEHLER });
    const id = r?.payload?.labelId ?? r?.payload?.id ?? r?.payload?.label?.labelId ?? r?.payload?.label?.id;
    if (id) return String(id);
    l = labelListe((await gmail("list_labels", {}))?.payload).find((x) => x.name === LABEL_FEHLER);
    return l?.id || null;
  }

  async function einLauf() {
    if (!bereit()) return { ...stand };
    let labels;
    try { labels = labelListe((await gmail("list_labels", {}))?.payload); }
    catch (e) { melde({ problem: gmailProblem(e) }); return { ...stand }; }
    const eingang = labels.find((x) => x.name === LABEL_EINGANG);
    if (!eingang) { melde({ zuletzt: jetzt(), problem: "" }); return { ...stand }; }
    let liste;
    try {
      const r = await gmail("search_threads", { query: SUCHE, pageSize: GRENZEN.verlaeufe, view: "THREAD_VIEW_IDS_ONLY" });
      liste = (Array.isArray(r?.payload?.threads) ? r.payload.threads : []).map((t) => String(t?.id ?? "")).filter(Boolean);
    } catch (e) { melde({ problem: gmailProblem(e) }); return { ...stand }; }
    let neu = 0, fehler = 0, problem = "";
    let fehlerId = labels.find((x) => x.name === LABEL_FEHLER)?.id || null;
    for (const threadId of liste) {
      if (gemeldet.has(threadId)) continue;
      try {
        const t = (await gmail("get_thread", { threadId, messageFormat: "PLAIN_TEXT" }))?.payload;
        const msgs = Array.isArray(t?.messages) ? t.messages : [];
        const m = msgs.find((x) => String(x?.subject ?? "").trim().startsWith(BETREFF)) || msgs[0];
        const r = pruefeNachricht({ betreff: m?.subject, text: m?.plaintextBody }, plans());
        if (!r.ok) {
          fehler++;
          try {
            fehlerId = fehlerId || (await fehlerLabel(labels));
            if (!fehlerId) throw new Error("Label fehlt");
            await gmail("label_thread", { threadId, labelIds: [fehlerId] });
          } catch { gemeldet.add(threadId); problem = `Label „${LABEL_FEHLER}“ ließ sich nicht setzen.`; }
          continue;
        }
        const a = r.auftrag;
        const id = await kartenId(a.kennung);
        const da = cards().some((c) => c.id === id || c.postfachKennung === a.kennung);
        if (!da) {
          try { await schreibe(karteAusAuftrag(a, { id, cards: cards(), jetzt: zeitVon(m) ?? jetzt() })); }
          catch (e) { problem = `Eine Karte ließ sich nicht speichern (${String(e?.code || "Fehler").slice(0, 40)}).`; continue; }
          neu++;
        }
        // erst nach dem Schreiben wegräumen; schlägt das fehl, räumt der nächste Lauf nur noch weg
        await gmail("trash_thread", { threadId });
      } catch (e) {
        problem = gmailProblem(e);
      }
    }
    melde({ zuletzt: jetzt(), uebernommen: (stand.uebernommen || 0) + neu, fehler: (stand.fehler || 0) + fehler, problem });
    return { ...stand, neu };
  }

  /** Einmal prüfen. Läuft schon eine Prüfung, wartet der Aufruf auf sie. */
  function lauf() {
    if (!laeuft) laeuft = Promise.resolve(sperre(einLauf)).then((r) => r || { ...stand }, (e) => { melde({ problem: gmailProblem(e) }); return { ...stand }; }).finally(() => { laeuft = null; });
    return laeuft;
  }

  return {
    lauf,
    stand: () => ({ ...stand }),
    /** Beim Start prüfen (sobald der Speicher bereit ist) und danach alle 5 Minuten. */
    start(intervall = INTERVALL_MS) {
      this.stop();
      const frueh = () => { if (bereit()) lauf(); else erster = setTimeout(frueh, 3000); };
      erster = setTimeout(frueh, 1000);
      timer = setInterval(lauf, intervall);
    },
    stop() { clearTimeout(erster); clearInterval(timer); erster = timer = 0; },
    aus(grund) { this.stop(); melde({ aus: grund }); },
  };
}
