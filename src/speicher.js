// Speicher für Aufgaben, Listen und Einstellungen.
// Mit der Capability db privat pro Person unter data/users/<id>/planer,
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
    async putTask(t) { tasks.set(t.id, clean(t)); emitT(); },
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
    putTask(t) { const body = clean(t); delete body.id; return queued("t:" + t.id, () => col.doc(t.id).set(body)); },
    deleteTask(id) { return queued("t:" + id, () => col.doc(id).delete()); },
    setMeta(m) { return queued("meta", () => base.set(clean(m))); },
  };
}
