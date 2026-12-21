// Speicher für Aufgaben, Listen und Einstellungen.
// Mit der Capability db privat pro Person unter data/users/<id>/planer (Pläne, Einstellungen, Frames),
// Karten unter .../planer/tasks, Oberflächen-Einstellungen getrennt unter .../planer/ui/oberflaeche,
// sonst nur im Arbeitsspeicher (geht beim Schließen verloren).

const clean = (o) => JSON.parse(JSON.stringify(o));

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
    putTask(t) { const body = clean(t); delete body.id; return queued("t:" + t.id, () => col.doc(t.id).set(body)); },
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
        return true;
      });
    },
    deleteTask(id) { return queued("t:" + id, () => col.doc(id).delete()); },
    setMeta(m) { return queued("meta", () => base.set(clean(m))); },
  };
}
