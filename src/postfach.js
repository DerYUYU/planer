// Planer-Postfach: Karten-Aufträge aus dem Gmail-Label „Planer/Eingang“ abholen.
// Automatische Läufe (VPS) können den Planer-Speicher nicht schreiben. Sie legen je Auftrag
// eine Mail mit genau einem JSON-Objekt in das Label, der Planer holt sie beim Öffnen und
// alle 5 Minuten ab. Ablauf je Verlauf: prüfen, Karte schreiben, erst dann in den Papierkorb.
// Ungültiges bekommt das Label „Planer/Fehler“ und bleibt liegen. Bestehende Karten werden
// nie geändert. Die Karten-ID folgt aus der Kennung: zwei offene Fenster schreiben dieselbe
// Karte und nie zwei.
// Rückzug: Verweigert Gmail einen Aufruf oder fehlt die Zustimmung, versucht der Planer diese
// Art Aufruf nicht von selbst wieder (sonst käme die Frage alle 5 Minuten), sondern erst beim
// nächsten Öffnen oder mit „Jetzt prüfen“. Im Hintergrund (Fenster nicht sichtbar) wird nicht
// geprüft, damit eine Rückfrage nie ungesehen verfällt.
// Reine Logik ohne DOM, Gmail und Speicher kommen von außen.
import { ORDER_STEP, doneBucketId } from "./karten.js";
import { TZ } from "./zeit.js";

export const LABEL_EINGANG = "Planer/Eingang";
export const LABEL_FEHLER = "Planer/Fehler";
export const BETREFF = "[planer-postfach]";
export const INTERVALL_MS = 5 * 60e3;
/** Suche wie vom Connector beschrieben: „/“ im Label-Namen als „-“. Fehler-Verläufe nur ausschließen, wenn es das Label gibt. */
export const suche = (mitFehlerLabel) => "label:planer-eingang" + (mitFehlerLabel ? " -label:planer-fehler" : "");
export const GRENZEN = {
  text: 50000, kennung: 200, titel: 200, notiz: 5000, links: 20, linkTitel: 200, url: 2000, checkliste: 50, punkt: 300,
  seite: 50, seiten: 2, // Verläufe je Suchseite (Höchstwert des Connectors) und Seiten je Lauf
  liste: 10, // gemerkte abgelehnte Aufträge
  schreibMs: 30e3, gmailMs: 12 * 60e3, // Fristen: Karte speichern, ein Gmail-Aufruf (wartet sonst bis zu 10 Minuten auf eine Zustimmung)
};

const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
const STEUER = /[\u0000-\u001f\u007f]/;
const DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Einzeilig: Steuerzeichen und Umbrüche werden ein Leerzeichen. */
const zeile = (s) => String(s).replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
/** Mehrzeilig: Umbrüche bleiben, andere Steuerzeichen fallen weg. */
const absatz = (s) => String(s).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
const zahl = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);

/** Echtes Kalenderdatum JJJJ-MM-TT? Ein Tagesschlüssel wie im Planer, also ohne Uhrzeit und Zeitzone. */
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

/** Mail-Adresse aus „Name <a@b>“ oder „a@b“, klein geschrieben; "" wenn es keine ist. */
export function adresse(s) {
  const t = String(s ?? "").trim();
  const m = /<([^<>]+)>\s*$/.exec(t);
  const a = (m ? m[1] : t).trim().toLowerCase();
  return /^[^\s<>@,;]+@[^\s<>@,;]+$/.test(a) ? a : "";
}

/** Spalte per ID, sonst per Name (ohne Rücksicht auf Groß- und Kleinschreibung). */
export function findeSpalte(plan, spalte) {
  const s = String(spalte ?? "").trim();
  if (!s || !Array.isArray(plan?.buckets)) return null;
  return plan.buckets.find((b) => b.id === s) || plan.buckets.find((b) => String(b.name ?? "").trim().toLowerCase() === s.toLowerCase()) || null;
}

/**
 * Eine Nachricht streng prüfen. {betreff, text, von, an} wie aus get_thread (subject, plaintextBody,
 * sender, toRecipients), plans wie im Planer. Angenommen wird nur, was der eigene Lauf so einlegt:
 * Betreff „[planer-postfach] <kennung>“, Absender gleich dem einzigen Empfänger (Mail an sich selbst) und, sofern Gmail
 * die Labels mitliefert, das Label „Gesendet“: Der Absender allein ließe sich fälschen, eine fremde Mail trägt es nie.
 * Ergebnis {ok: true, auftrag} oder {ok: false, fehler, kennung?}.
 */
export function pruefeNachricht({ betreff, text, von, an, labels } = {}, plans = []) {
  const bad = (fehler, kennung) => ({ ok: false, fehler, ...(kennung ? { kennung } : {}) });
  const b = String(betreff ?? "").trim();
  if (!b.startsWith(BETREFF)) return bad(`Der Betreff beginnt nicht mit ${BETREFF}.`);
  const ab = adresse(von), empf = (Array.isArray(an) ? an : []).map(adresse);
  if (!ab || empf.length !== 1 || empf[0] !== ab) return bad("Absender und Empfänger müssen dieselbe eigene Adresse sein.");
  if (Array.isArray(labels) && !labels.includes("SENT")) return bad("Die Mail wurde nicht aus dem eigenen Konto gesendet.");
  const roh = String(text ?? "").trim();
  if (!roh) return bad("Die Nachricht hat keinen Text.");
  if (roh.length > GRENZEN.text) return bad("Der Text ist zu lang.");
  let d;
  try { d = JSON.parse(roh); } catch { return bad("Der Text ist kein gültiges JSON-Objekt (vielleicht abgeschnitten)."); }
  if (!isObj(d)) return bad("Der Text ist kein JSON-Objekt.");
  const kennung = typeof d.kennung === "string" ? d.kennung.trim() : "";
  if (!kennung || kennung.length > GRENZEN.kennung || STEUER.test(kennung)) return bad("Die Kennung fehlt oder ist ungültig.");
  if (d.version !== 1) return bad("Unbekannte Version (erwartet 1).", kennung);
  if (d.aktion !== "karte_anlegen") return bad("Unbekannte Aktion (erwartet karte_anlegen).", kennung);
  if (b.slice(BETREFF.length).trim() !== kennung) return bad("Der Betreff passt nicht zur Kennung.", kennung);
  if (typeof d.plan !== "string" || !d.plan) return bad("Der Plan fehlt.", kennung);
  const plan = plans.find((p) => p?.id === d.plan);
  if (!plan) return bad(`Den Plan „${zeile(d.plan).slice(0, 60)}“ gibt es nicht.`, kennung);
  if (typeof d.spalte !== "string" || !d.spalte.trim()) return bad("Die Spalte fehlt.", kennung);
  const spalte = findeSpalte(plan, d.spalte);
  if (!spalte) return bad(`Die Spalte „${zeile(d.spalte).slice(0, 60)}“ gibt es im Plan nicht.`, kennung);
  // in „Erledigt“ stehen nur fertige Karten, ein Auftrag legt eine offene an
  if (spalte.id === doneBucketId(plan)) return bad("Die Spalte „Erledigt“ ist für fertige Karten.", kennung);
  const titel = typeof d.titel === "string" ? zeile(d.titel) : "";
  if (!titel) return bad("Der Titel fehlt.", kennung);
  if (titel.length > GRENZEN.titel) return bad(`Der Titel ist länger als ${GRENZEN.titel} Zeichen.`, kennung);
  if (d.notiz != null && typeof d.notiz !== "string") return bad("Die Notiz ist kein Text.", kennung);
  const notiz = absatz(d.notiz ?? "");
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
    links.push({ title: zeile(l.title ?? "").slice(0, GRENZEN.linkTitel) || "Link", url });
  }
  if (d.checkliste != null && !Array.isArray(d.checkliste)) return bad("Die Checkliste muss eine Liste sein.", kennung);
  if ((d.checkliste || []).length > GRENZEN.checkliste) return bad(`Höchstens ${GRENZEN.checkliste} Punkte in der Checkliste.`, kennung);
  const checkliste = [];
  for (const x of d.checkliste || []) {
    const punkt = typeof x === "string" ? zeile(x) : "";
    if (!punkt || punkt.length > GRENZEN.punkt) return bad(`Checklistenpunkte müssen Text bis ${GRENZEN.punkt} Zeichen sein.`, kennung);
    checkliste.push(punkt);
  }
  return {
    ok: true,
    // prio 0 (ohne Angabe) wird Mittel: der Planer kennt 1 bis 4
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

/** Gemerkten Stand (aus localStorage) in feste Form bringen. */
export function leseStand(s) {
  const o = isObj(s) ? s : {};
  return {
    zuletzt: zahl(o.zuletzt) || null, uebernommen: zahl(o.uebernommen), fehler: zahl(o.fehler),
    liste: (Array.isArray(o.liste) ? o.liste : []).filter((x) => isObj(x) && typeof x.id === "string" && x.id).slice(0, GRENZEN.liste)
      .map((x) => ({ id: x.id.slice(0, 100), wer: zeile(x.wer ?? "").slice(0, 120), grund: zeile(x.grund ?? "").slice(0, 200), zeit: zahl(x.zeit) || null })),
  };
}

/** Zeitpunkt für die Anzeige: heute nur die Uhrzeit, sonst mit Tag und Monat (Europe/Berlin). */
export function zeitText(ms, jetzt = Date.now()) {
  const tag = (t) => new Date(t).toLocaleDateString("de-DE", { timeZone: TZ });
  const uhr = new Date(ms).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  return tag(ms) === tag(jetzt) ? uhr : `${new Date(ms).toLocaleDateString("de-DE", { timeZone: TZ, day: "2-digit", month: "2-digit" })} ${uhr}`;
}

/** Erste Zeile der Anzeige in den Einstellungen. Probleme und Hinweise stehen in stand.problem und stand.hinweis. */
export function standText(s, jetzt = Date.now()) {
  if (s?.aus) return "Postfach: aus, " + s.aus;
  if (!s?.zuletzt) return s?.laeuft ? "Postfach: wird geprüft …" : "Postfach: noch nicht geprüft";
  return `Postfach: zuletzt geprüft ${zeitText(s.zuletzt, jetzt)}, ${s.uebernommen || 0} übernommen, ${s.fehler || 0} Fehler`;
}

// Fehlercodes der Verbindung (Laufzeitvertrag mcp), drei Klassen:
// „zu“: verweigert, nicht verbunden oder die Zustimmung fehlt. Ein neuer Versuch fragt nur wieder nach,
//       also Rückzug bis zum nächsten Öffnen oder „Jetzt prüfen“.
// „einzeln“: Gmail hat geantwortet und nur diesen einen Aufruf abgelehnt.
// „unklar“: alles andere (Gmail antwortet nicht, unbekannter Code). Später wieder, mit wachsendem Abstand.
const VERWEIGERT = new Set(["needs_reauth", "server_not_connected", "server_not_found", "selection_required", "not_in_manifest", "blocked_by_policy", "approval_required",
  "consent_required", "self_only", "cancelled", "bad_request", "transform_error", "not_granted", "capability_disabled", "capability_removed", "held_export", "user_changed"]);
const EINZELN = new Set(["tool_error", "response_too_large"]);
const klasse = (e) => (VERWEIGERT.has(e?.code) ? "zu" : EINZELN.has(e?.code) ? "einzeln" : "unklar");

function gmailText(e) {
  switch (e?.code) {
    case "server_not_connected": case "server_not_found": return "Gmail ist in claude.ai nicht verbunden";
    case "needs_reauth": return "die Gmail-Verbindung ist abgelaufen";
    case "selection_required": return "es gibt mehrere Gmail-Verbindungen, bitte in claude.ai eine wählen";
    case "not_in_manifest": case "consent_required": return "Gmail ist für den Planer nicht freigegeben";
    case "approval_required": return "die Zustimmung dafür fehlt";
    case "blocked_by_policy": return "dieser Gmail-Zugriff ist nicht verfügbar";
    case "not_granted": case "capability_disabled": case "capability_removed": case "held_export": return "in dieser Ansicht gibt es keine Verbindungen";
    case "server_unavailable": case "timeout": return "Gmail antwortet gerade nicht";
    case "rate_limited": return "zu viele Anfragen an Gmail";
    default: return `Gmail meldet einen Fehler (${String(e?.code || e?.message || "unbekannt").slice(0, 60)})`;
  }
}
const gross = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const SPAETER = "Der Planer versucht es erst beim nächsten Öffnen oder mit „Jetzt prüfen“ wieder.";

const labelListe = (p) => (Array.isArray(p?.labels) ? p.labels : []).filter(isObj).map((l) => ({ id: String(l.labelId ?? l.id ?? ""), name: String(l.name ?? "") })).filter((l) => l.id);
const findeLabel = (labels, name) => labels.find((x) => x.name === name) || labels.find((x) => x.name.toLowerCase() === name.toLowerCase()) || null;
const zeitVon = (m) => { const n = Number(m?.internalDate); if (Number.isFinite(n) && n > 0) return n; const t = Date.parse(m?.date); return Number.isFinite(t) ? t : null; };
/** Wartet höchstens ms auf p, danach {code: "timeout"}. */
const mitFrist = (p, ms) => new Promise((ok, nein) => {
  const t = setTimeout(() => nein({ code: "timeout" }), ms);
  Promise.resolve(p).then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); nein(e); });
});

/**
 * Nur ein Fenster des Browsers prüft zur Zeit (Web Locks). Ergebnis null: ein anderes Fenster prüft gerade.
 * Ohne die Schnittstelle, oder wenn der Browser sie der eingebetteten Seite verweigert, läuft es direkt.
 */
export async function webSperre(fn, locks = globalThis.navigator?.locks) {
  if (typeof locks?.request !== "function") return fn();
  let dran = false;
  try { return await locks.request("planer-postfach", { ifAvailable: true }, (lock) => { dran = true; return lock ? fn() : null; }); } catch (e) {
    if (dran) throw e; // der Fehler kommt aus der Prüfung selbst
    return fn();
  }
}

/**
 * Postfach anlegen. deps:
 *   gmail(tool, input)  Gmail-Werkzeug aufrufen, Antwort mit .payload, Fehler mit .code
 *   bereit()            true, wenn der Speicher dauerhaft ist und vom Server bestätigt
 *   plans(), cards()    aktueller Stand des Planers
 *   schreibe(card)      Karte speichern; false, wenn es sie im Speicher schon gibt; wirft bei Fehler
 *   sichtbar()          false, solange das Fenster im Hintergrund ist (dann prüft der Takt nicht)
 *   jetzt(), sperre(fn), speicher {lesen(), schreiben(stand)}, onStand(stand), onNeu(karten)
 */
export function erstellePostfach(deps) {
  const { gmail, bereit, plans, cards, schreibe } = deps;
  const jetzt = deps.jetzt || Date.now;
  const sperre = deps.sperre || webSperre;
  const sichtbar = deps.sichtbar || (() => true);
  const ruf = (tool, input) => mitFrist(gmail(tool, input), GRENZEN.gmailMs);
  // pause: "" · "gmail" (Gmail ruht ganz) · "aufraeumen" (Karten entstehen weiter, Papierkorb oder Fehler-Label ruhen)
  let stand = { ...leseStand(deps.speicher?.lesen?.()), problem: "", hinweis: "", pause: "", laeuft: false };
  // Rückzug je Art Aufruf (Text, warum sie ruht), bis zum nächsten Öffnen oder „Jetzt prüfen“
  const zu = { gmail: "", papierkorb: "", label: "" };
  // Verläufe, die dieses Fenster schon kennt: "offen" Karte da, Wegräumen fehlt · "label" ungültig, Label fehlt · "ruht" nichts mehr zu tun
  const gesehen = new Map();
  let laeuft = null, timer = 0, erster = 0, faellig = true, stufe = 0, warte = 0;

  const melde = (patch) => {
    stand = { ...stand, ...patch };
    const { zuletzt, uebernommen, fehler, liste } = stand;
    try { deps.speicher?.schreiben?.({ zuletzt, uebernommen, fehler, liste }); } catch { /* egal */ }
    deps.onStand?.({ ...stand });
  };

  async function einLauf() {
    // ein anderes Fenster kann inzwischen gezählt haben: dessen Zahlen nicht überschreiben
    const alt = deps.speicher?.lesen?.();
    if (alt) stand = { ...stand, ...leseStand(alt) };
    melde({ laeuft: true });
    let neu = 0, fehler = 0, problem = "", hinweis = "", unklar = false, selten = false, geprueft = false;
    let liste = [...stand.liste];
    const karten = [];
    const ruht = new Set(); // Arten, die in diesem Lauf nicht weiter versucht werden

    /** Schreibaufruf an Gmail: ["ok", antwort] oder [klasse, null] samt Rückzug und Hinweis. */
    async function schreib(art, tool, input) {
      if (zu[art] || ruht.has(art)) return ["aus", null];
      try { return ["ok", await ruf(tool, input)]; } catch (e) {
        const k = klasse(e);
        const text = `${art === "label" ? `Das Label „${LABEL_FEHLER}“ ließ sich nicht setzen` : "Die Mail ließ sich nicht in den Papierkorb legen"}: ${gmailText(e)}.`;
        if (k === "zu") zu[art] = text; else problem = text;
        if (k === "unklar") { ruht.add(art); unklar = true; }
        return [k, null];
      }
    }
    async function raeume(threadId) {
      const [s] = await schreib("papierkorb", "trash_thread", { threadId });
      if (s === "ok") gesehen.delete(threadId); else gesehen.set(threadId, s === "einzeln" ? "ruht" : "offen");
    }
    let fehlerId = null;
    async function markiere(threadId) {
      if (!fehlerId) {
        const [s, r] = await schreib("label", "create_label", { displayName: LABEL_FEHLER });
        const p = s === "ok" ? r?.payload : null;
        fehlerId = String(p?.labelId ?? p?.id ?? p?.label?.labelId ?? p?.label?.id ?? "") || null;
        // ohne ID in der Antwort oder „gibt es schon“: in der Liste nachsehen
        if (!fehlerId && (s === "ok" || s === "einzeln")) {
          try { fehlerId = findeLabel(labelListe((await ruf("list_labels", {}))?.payload), LABEL_FEHLER)?.id || null; } catch { /* unten */ }
          // lässt es sich nicht anlegen, seltener versuchen statt in jedem Takt
          if (fehlerId) problem = ""; else { ruht.add("label"); unklar = true; problem = `Das Label „${LABEL_FEHLER}“ ließ sich nicht anlegen.`; }
        }
      }
      const [s] = fehlerId ? await schreib("label", "label_thread", { threadId, labelIds: [fehlerId] }) : ["aus"];
      gesehen.set(threadId, s === "ok" || s === "einzeln" ? "ruht" : "label");
    }
    /** Lesefehler: true heißt, der Lauf endet hier. */
    const lesefehler = (e) => {
      const k = klasse(e);
      if (k === "zu") zu.gmail = `${gross(gmailText(e))}.`;
      else { problem = `${gross(gmailText(e))}. Der Planer versucht es später wieder.`; unklar = true; }
      return true;
    };

    haupt: {
      let labels;
      try { labels = labelListe((await ruf("list_labels", {}))?.payload); } catch (e) { lesefehler(e); break haupt; }
      geprueft = true;
      // ohne das Label nutzt hier (noch) niemand das Postfach: seltener nachsehen
      if (!findeLabel(labels, LABEL_EINGANG)) { hinweis = `Das Label „${LABEL_EINGANG}“ gibt es in Gmail noch nicht.`; selten = true; break haupt; }
      fehlerId = findeLabel(labels, LABEL_FEHLER)?.id || null;
      const ids = [];
      let token = "";
      try {
        for (let seite = 0; seite < GRENZEN.seiten; seite++) {
          const p = (await ruf("search_threads", { query: suche(!!fehlerId), pageSize: GRENZEN.seite, view: "THREAD_VIEW_IDS_ONLY", ...(token ? { pageToken: token } : {}) }))?.payload;
          for (const t of Array.isArray(p?.threads) ? p.threads : []) { const id = String(t?.id ?? ""); if (id && !ids.includes(id)) ids.push(id); }
          token = typeof p?.nextPageToken === "string" ? p.nextPageToken : "";
          if (!token) break;
        }
      } catch (e) { geprueft = false; lesefehler(e); break haupt; }
      if (token) hinweis = "Im Label liegen sehr viele Aufträge. Der Rest folgt beim nächsten Prüfen.";
      // wer nicht mehr im Label liegt, ist erledigt
      for (const id of [...gesehen.keys()]) if (!token && !ids.includes(id)) gesehen.delete(id);

      for (const threadId of ids.reverse()) { // Gmail nennt die neuesten zuerst, angelegt wird in der Reihenfolge des Eingangs
        const g = gesehen.get(threadId);
        if (g === "ruht") continue;
        if (g === "offen") { await raeume(threadId); continue; }
        if (g === "label") { await markiere(threadId); continue; }
        let t;
        try { t = (await ruf("get_thread", { threadId, messageFormat: "PLAIN_TEXT" }))?.payload; } catch (e) {
          if (klasse(e) === "einzeln") { problem = `Eine Mail ließ sich nicht lesen: ${gmailText(e)}.`; continue; }
          lesefehler(e); break;
        }
        // jede Nachricht des Verlaufs muss ein gültiger Auftrag sein, sonst bleibt der ganze Verlauf liegen
        const msgs = (Array.isArray(t?.messages) ? t.messages : []).filter(isObj);
        const auftraege = new Map();
        let r = { ok: false, fehler: "Der Verlauf ist leer." };
        if (Number(t?.messageCount) > msgs.length) r = { ok: false, fehler: "Der Verlauf ließ sich nicht vollständig lesen." };
        else for (const m of msgs) {
          r = pruefeNachricht({ betreff: m.subject, text: m.plaintextBody, von: m.sender, an: m.toRecipients, labels: m.labelIds }, plans());
          if (!r.ok) break;
          if (!auftraege.has(r.auftrag.kennung)) auftraege.set(r.auftrag.kennung, { a: r.auftrag, zeit: zeitVon(m) });
        }
        if (!r.ok) {
          if (!liste.some((x) => x.id === threadId)) fehler++; // derselbe Verlauf zählt nur einmal, auch nach einem Neustart
          const wer = r.kennung || zeile(msgs[0]?.subject ?? "") || "(ohne Betreff)";
          liste = [{ id: threadId, wer: wer.slice(0, 120), grund: r.fehler, zeit: jetzt() }, ...liste.filter((x) => x.id !== threadId)].slice(0, GRENZEN.liste);
          await markiere(threadId);
          continue;
        }
        let gespeichert = true;
        for (const { a, zeit } of auftraege.values()) {
          const id = await kartenId(a.kennung);
          if (cards().some((c) => c.id === id || c.postfachKennung === a.kennung)) continue; // gibt es schon: nur wegräumen, nie ändern
          // angelegt zur Zeit der Mail, aber nie in der Zukunft (das Datum einer Mail ist frei wählbar)
          const karte = karteAusAuftrag(a, { id, cards: cards(), jetzt: Math.min(zeit ?? Infinity, jetzt()) });
          try { if ((await mitFrist(schreibe(karte), deps.schreibMs || GRENZEN.schreibMs)) !== false) { neu++; karten.push(karte); } } catch (e) {
            problem = `Eine Karte ließ sich nicht speichern (${String(e?.code || "Fehler").slice(0, 40)}). Die Mail bleibt liegen, der Planer versucht es später wieder.`;
            gespeichert = false; unklar = true; break;
          }
        }
        if (!gespeichert) break; // der Speicher schreibt nicht: die übrigen Mails bleiben für den nächsten Lauf
        liste = liste.filter((x) => x.id !== threadId);
        // erst nach dem Schreiben wegräumen; schlägt das fehl, räumt ein späterer Lauf nur noch weg
        await raeume(threadId);
      }
    }

    // Abstand nach unklaren Fehlern (und ohne Label) wachsen lassen: 10, 20, dann 40 Minuten
    if (unklar || selten) { stufe = Math.min(stufe + 1, 3); warte = 2 ** stufe - 1; } else stufe = warte = 0;
    const teile = [];
    if (zu.gmail) teile.push(zu.gmail);
    if (zu.papierkorb) teile.push(`${zu.papierkorb} Die Karten sind angelegt, die Mails bleiben im Label „${LABEL_EINGANG}“ liegen.`);
    if (zu.label) teile.push(`${zu.label} Ungültige Aufträge bleiben im Label „${LABEL_EINGANG}“ liegen.`);
    const pause = zu.gmail ? "gmail" : teile.length ? "aufraeumen" : "";
    if (pause) teile.push(SPAETER);
    if (problem) teile.push(problem);
    // erst die neuen Karten melden, dann den Stand: ein Hinweis auf einen Rückzug soll zuletzt zu sehen sein
    if (karten.length) try { deps.onNeu?.(karten); } catch { /* Anzeige ist Zusatz */ }
    melde({ laeuft: false, ...(geprueft ? { zuletzt: jetzt() } : {}), uebernommen: stand.uebernommen + neu, fehler: stand.fehler + fehler, liste, problem: teile.join(" "), hinweis, pause });
    return { ...stand, neu };
  }

  /**
   * Einmal prüfen. Läuft schon eine Prüfung, wartet der Aufruf auf sie.
   * vonHand (Knopf „Jetzt prüfen“): hebt jeden Rückzug auf und sieht alle Verläufe neu an.
   */
  function lauf({ vonHand = false } = {}) {
    if (laeuft) return laeuft;
    if (vonHand) { zu.gmail = zu.papierkorb = zu.label = ""; gesehen.clear(); stufe = warte = 0; }
    faellig = false;
    laeuft = Promise.resolve().then(() => (bereit() ? sperre(einLauf) : null))
      .then((r) => { if (!r && vonHand) melde({ hinweis: bereit() ? "Ein anderes Fenster des Planers prüft gerade." : "Der Speicher ist noch nicht bereit." }); return r || { ...stand }; },
        (e) => { melde({ laeuft: false, problem: `Das Postfach ließ sich nicht prüfen (${String(e?.code || e?.message || "Fehler").slice(0, 60)}).` }); return { ...stand }; })
      .finally(() => { laeuft = null; });
    return laeuft;
  }

  /** Vom Takt und beim Zurückkehren ins Fenster: nur prüfen, wenn es fällig, sichtbar und nicht im Rückzug ist. */
  function takt() {
    if (!faellig || stand.aus || zu.gmail || !sichtbar() || !bereit()) return;
    lauf();
  }

  return {
    lauf, takt,
    stand: () => ({ ...stand }),
    /** Beim Start prüfen (sobald der Speicher bereit ist) und danach alle 5 Minuten. */
    start(intervall = INTERVALL_MS) {
      this.stop();
      if (stand.aus) melde({ aus: "" });
      faellig = true;
      const frueh = () => { if (bereit()) takt(); else erster = setTimeout(frueh, 3000); };
      erster = setTimeout(frueh, 1000);
      timer = setInterval(() => { if (warte > 0) { warte--; return; } faellig = true; takt(); }, intervall);
    },
    stop() { clearTimeout(erster); clearInterval(timer); erster = timer = 0; },
    aus(grund) { this.stop(); melde({ aus: grund, laeuft: false }); },
  };
}
