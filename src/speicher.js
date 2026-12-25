// Speicher für Aufgaben, Listen und Einstellungen.
// Mit der Capability db privat pro Person unter data/users/<id>/planer (Pläne, Einstellungen, Frames),
// Karten unter .../planer/tasks, Oberflächen-Einstellungen getrennt unter .../planer/ui/oberflaeche,
// sonst nur im Arbeitsspeicher (geht beim Schließen verloren).

const clean = (o) => JSON.parse(JSON.stringify(o));

// ---------- Feldweise schreiben (zwei Fenster oder Geräte) ----------
// Geschrieben wird nur, was sich gegenüber dem Stand davor (alt) geändert hat. Listen mit Kennungen
// (Pläne, Spalten, Checkliste …) werden Eintrag für Eintrag mit dem frisch gelesenen Stand abgeglichen.
/** Gleicher Inhalt, egal in welcher Reihenfolge die Felder stehen; fehlende Felder zählen wie undefined. */
export function gleich(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => gleich(x, b[i]));
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((x) => gleich(a[x], b[x]));
}
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const mitIds = (x) => Array.isArray(x) && x.every((e) => objekt(e) && typeof e.id === "string");

/** Dreiwege-Abgleich: Änderung von alt nach neu auf den frischen Stand übertragen. Bei Streit gilt neu. */
export function mergeWert(alt, neu, frisch) {
  if (frisch === undefined || gleich(alt, frisch)) return neu;
  if (gleich(alt, neu)) return frisch;
  if (mitIds(neu) && mitIds(frisch) && (alt == null || mitIds(alt))) {
    const a = new Map((alt || []).map((e) => [e.id, e])), f = new Map(frisch.map((e) => [e.id, e])), n = new Set(neu.map((e) => e.id));
    const out = [];
    for (const e of neu) {
      if (f.has(e.id)) out.push(mergeWert(a.get(e.id), e, f.get(e.id)));
      else if (!a.has(e.id) || !gleich(a.get(e.id), e)) out.push(e); // dort gelöscht und hier unverändert: bleibt gelöscht
    }
    return [...out, ...frisch.filter((e) => !n.has(e.id) && !a.has(e.id))]; // dort neu dazugekommen
  }
  if (objekt(neu) && objekt(frisch)) {
    const a = objekt(alt) ? alt : {}, out = { ...frisch };
    for (const x of new Set([...Object.keys(a), ...Object.keys(neu)])) {
      if (!(x in neu)) delete out[x];
      else if (!gleich(a[x], neu[x])) out[x] = mergeWert(a[x], neu[x], frisch[x]);
    }
    return out;
  }
  return neu;
}
/**
 * Geänderte Felder eines Dokuments, abgeglichen mit dem frischen Stand. Ohne tief bleiben Objekte und Listen
 * ohne Kennung (Zeitblock, Zeiteinträge) ganz: halb gemischt wären sie falsch.
 */
export function felderFuer(alt, neu, frisch, tief = false) {
  const out = {};
  for (const [x, v] of Object.entries(neu)) if (!gleich(alt[x], v)) out[x] = tief || mitIds(v) ? mergeWert(alt[x], v, frisch?.[x]) : v;
  return out;
}
/** Frischer Stand eines Dokuments oder null, wenn der Speicher nicht rechtzeitig antwortet (offline). */
async function lies(ref, ms = 2500) {
  let t = 0;
  try {
    const s = await Promise.race([ref.get(), new Promise((_, nein) => { t = setTimeout(nein, ms); })]);
    return s ? { da: s.exists === true, daten: s.exists ? s.data() : null } : null;
  } catch { return null; } finally { clearTimeout(t); }
}
/** Ein Aussetzer („unavailable“) wird nach kurzer Pause einmal wiederholt. */
async function nochmal(fn) {
  try { return await fn(); } catch (e) {
    if (e?.code !== "unavailable") throw e;
    await new Promise((r) => setTimeout(r, 800));
    return fn();
  }
}
/** Fällt in einem Objekt ein Schlüssel weg? update() mischt Objekte, der alte Schlüssel bliebe dann stehen. */
const restBleibt = (felder, stand) => Object.entries(felder).some(([x, v]) => objekt(v) && objekt(stand[x]) && (Object.keys(stand[x]).some((y) => !(y in v)) || restBleibt(v, stand[x])));
/** update() auf ein Dokument, das es nicht gibt: dann geht es mit dem frischen Stand weiter (und das Dokument entsteht ganz). */
const fehlt = (e) => e?.code === "invalid_argument" || e?.code === "not_found";
/**
 * Dokument schreiben: ohne alt ganz, sonst nur die Änderung. Einfache Felder gehen direkt hinaus; Listen mit Kennung
 * (Checkliste, Pläne) und Objekte (Zeitblock) brauchen erst den frischen Stand: update() mischt Objekte, und was ein
 * anderes Gerät dort gerade ergänzt hat, bliebe sonst halb stehen. Fehlt das Dokument im Speicher, entsteht es ganz.
 * Antwortet der Speicher beim Lesen nicht, wird nicht blind geschrieben (das überschriebe, was ein anderes Gerät
 * geändert hat), sondern mit „unavailable“ abgebrochen: der Aufrufer behält die Änderung und versucht es wieder.
 */
async function schreibe(ref, alt, neu, tief) {
  if (!alt) return nochmal(() => ref.set(neu));
  const kann = typeof ref.update === "function", weg = Object.keys(alt).filter((x) => !(x in neu));
  const direkt = felderFuer(alt, neu, null);
  if (!Object.keys(direkt).length && !weg.length) return undefined;
  const liste = (x) => mitIds(x) && x.length > 0;
  let ohneDok = false;
  if (kann && !tief && !weg.length && !Object.keys(direkt).some((x) => objekt(direkt[x]) || liste(direkt[x]) || liste(alt[x]))) {
    try { return await nochmal(() => ref.update(direkt)); } catch (e) { if (!fehlt(e)) throw e; ohneDok = true; }
  }
  const r = (await lies(ref)) || (await lies(ref, 6000));
  if (r ? !r.da : ohneDok) return nochmal(() => ref.set(neu));
  if (!r) throw Object.assign(new Error("Der Speicher antwortet nicht."), { code: "unavailable" });
  const frisch = r.daten;
  const felder = felderFuer(alt, neu, frisch, tief);
  if (kann && !weg.length && !restBleibt(felder, frisch)) {
    try { return await nochmal(() => ref.update(felder)); } catch (e) { if (!fehlt(e)) throw e; }
  }
  const ganz = { ...frisch, ...felder };
  for (const x of weg) delete ganz[x];
  return nochmal(() => ref.set(ganz));
}

function memoryStore(note) {
  const tasks = new Map();
  let meta = {};
  const tcb = new Set(), mcb = new Set();
  const emitT = () => { const list = [...tasks.values()].map((t) => ({ ...t })); for (const f of tcb) setTimeout(() => f(list), 0); };
  const emitM = () => { for (const f of mcb) setTimeout(() => f({ ...meta }), 0); };
  return {
    kind: "memory", note,
    onTasks(cb) { tcb.add(cb); emitT(); return () => tcb.delete(cb); },
    onMeta(cb) { mcb.add(cb); emitM(); return () => mcb.delete(cb); },
    onUi() { return () => {}; },
    async setUi() { /* ohne Speicher bleibt es beim Browser */ },
    async putTask(t) { tasks.set(t.id, clean(t)); emitT(); },
    async createTask(t) { if (tasks.has(t.id)) return false; tasks.set(t.id, clean(t)); emitT(); return true; },
    async deleteTask(id) { tasks.delete(id); emitT(); },
    async setMeta(m) { meta = clean(m); emitM(); },
  };
}

export async function openStore(claude) {
  let db = null, uid = null;
  try {
    db = await claude?.use?.("db");
    const user = await claude?.use?.("user");
    uid = await user?.id?.();
  } catch { db = null; }
  if (!db || !uid || !/^[A-Za-z0-9_.~:@+-]{1,200}$/.test(String(uid))) {
    return memoryStore("Aufgaben werden in dieser Ansicht nicht gespeichert und sind nach dem Schließen weg.");
  }
  const base = db.doc(`data/users/${uid}/planer`);
  const col = base.collection("tasks");
  // eigenes Dokument: ein Klick in der Oberfläche fasst Pläne, Einstellungen und Frames nie an
  const uiDoc = base.collection("ui").doc("oberflaeche");
  const queues = new Map();
  const queued = (key, fn) => {
    const next = (queues.get(key) || Promise.resolve()).catch(() => {}).then(fn);
    queues.set(key, next);
    return next;
  };
  // Je Dokument der letzte bestätigte Stand, solange ein Schreiben offen ist (null: das Dokument gibt es noch nicht).
  // Verglichen wird immer dagegen und nie gegen den Stand im Fenster: sonst ginge nach einem gescheiterten Schreiben
  // nur die nächste Änderung hinaus und die gescheiterte fehlte für immer. Gilt für Karten, Pläne und Einstellungen.
  const offen = new Map();
  const aendern = (key, ref, vor, neu, tief) => queued(key, async () => {
    const alt = offen.has(key) ? offen.get(key) : vor;
    try { await schreibe(ref, alt, neu, tief); offen.delete(key); } catch (e) { offen.set(key, alt); throw e; }
  });
  return {
    kind: "db", note: "",
    onTasks(cb, err) {
      return col.onSnapshot((snap) => cb(snap.docs.map((d) => ({ ...d.data(), id: d.id })), snap.metadata), err);
    },
    onMeta(cb, err) {
      return base.onSnapshot((s) => cb(s.exists ? { ...s.data() } : {}, s.metadata), err);
    },
    /** Oberflächen-Einstellungen; cb(null, metadata), wenn es das Dokument (noch) nicht gibt. */
    onUi(cb, err) {
      return uiDoc.onSnapshot((s) => cb(s.exists ? { ...s.data() } : null, s.metadata), err);
    },
    setUi(u) { return queued("ui", () => uiDoc.set(clean(u))); },
    /** Karte speichern. alt: Stand davor, dann gehen nur die geänderten Felder hinaus (sonst die ganze Karte). */
    putTask(t, alt = null) {
      const body = clean(t), vor = alt && clean(alt);
      delete body.id; if (vor) delete vor.id;
      return aendern("t:" + t.id, col.doc(t.id), vor, body);
    },
    /**
     * Karte nur anlegen, wenn es sie im Speicher noch nicht gibt: true = angelegt, false = gibt es schon.
     * Fragt vor dem Schreiben den Speicher selbst, weil set() ein ganzes Dokument ersetzt und der Stand
     * im Fenster älter sein kann als der eines anderen Geräts. Antwortet die Abfrage nicht, wird angelegt.
     */
    createTask(t) {
      const body = clean(t); delete body.id;
      return queued("t:" + t.id, async () => {
        let da = false;
        try { da = (await col.doc(t.id).get())?.exists === true; } catch { /* dann zählt der bestätigte Stand im Planer */ }
        if (da) return false;
        await col.doc(t.id).set(body);
        offen.delete("t:" + t.id);
        return true;
      });
    },
    deleteTask(id) { return queued("t:" + id, async () => { await col.doc(id).delete(); offen.delete("t:" + id); }); }, // danach zählt kein alter Stand mehr
    /** Pläne, Einstellungen, Frames speichern. alt: Stand davor, dann wird nur die Änderung übertragen. */
    setMeta(m, alt = null) { const neu = clean(m), vor = alt && clean(alt); return aendern("meta", base, vor, neu, true); },
  };
}
