// Mail-Modul des Planers: Posteingang dauerhaft geordnet, in festen Gruppen
// „Antwort nötig“, „Zur Kenntnis“, „Warte auf Antwort“ und „Werbung“.
//
// - „Warte auf Antwort“ ergibt sich aus dem Verlauf selbst (letzte Nachricht ist von mir), ohne KI.
// - Die übrigen Gruppen setzt die KI von selbst, sobald neue Mails in der Liste stehen (einmal je Nachricht).
// - Für „Antwort nötig“ schreibt die KI im Hintergrund einen Antwortentwurf, der an der Mail bereitliegt.
//   Er liegt nur im Speicher des Planers, nicht in Gmail. Gesendet wird nur auf Klick im Schreibfeld.
// - Ergebnis im Artefakt-Speicher (db) unter data/users/<id>/planer/mail/<threadId>, privat pro Person.
//   Ohne db (lokale Prüfung, keine Anmeldung) im Browser-Speicher.
import * as L from "./logik.js";

const LOCAL_KEY = "planer.mail.ordnung.v1";
const ID_OK = /^[A-Za-z0-9_-]{1,100}$/;
const MAX = 400;
const COOLDOWN = 10 * 60 * 1000;

async function openStore(claude) {
  try {
    const db = await claude?.use?.("db");
    const user = db ? await claude.use("user") : null;
    const uid = await user?.id?.();
    if (db && uid && /^[A-Za-z0-9_.~:@+-]{1,200}$/.test(String(uid))) {
      const col = db.doc(`data/users/${uid}/planer`).collection("mail");
      const queues = new Map();
      // Ein Schreiben nach dem anderen je Dokument.
      const queued = (id, fn) => { const next = (queues.get(id) || Promise.resolve()).catch(() => {}).then(fn); queues.set(id, next); return next; };
      return {
        kind: "db",
        watch: (cb, err) => col.onSnapshot((snap) => cb(snap.docs.map((d) => [d.id, d.data()])), err),
        put: (id, v) => queued(id, () => col.doc(id).set(v)),
        del: (id) => queued(id, () => col.doc(id).delete()),
      };
    }
  } catch { /* weiter ohne db */ }
  return localStore();
}

function localStore() {
  const read = () => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || {}; } catch { return {}; } };
  const save = (o) => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(o)); } catch { /* voll oder gesperrt */ } };
  return {
    kind: "local",
    watch(cb) { const t = setTimeout(() => cb(Object.entries(read())), 0); return () => clearTimeout(t); },
    async put(id, v) { const o = read(); o[id] = v; save(o); },
    async del(id) { const o = read(); delete o[id]; save(o); },
  };
}

export function createOrder(ctx) {
  const { S, gmail } = ctx;
  const E = new Map(); // threadId -> { g, why, mid, manual, at, draft, dmid, dno }
  const drafting = new Set(), tried = new Set();
  let store = null, unsub = null, busy = false, failAt = 0, gone = false;
  let markLoaded;
  const loaded = new Promise((r) => { markLoaded = r; });
  setTimeout(() => markLoaded(), 10000);

  const ready = Promise.resolve(ctx.opts.orderStore || openStore(window.claude)).then((s) => {
    store = s;
    if (gone) return s;
    try {
      unsub = s.watch((rows) => {
        E.clear();
        for (const [id, v] of rows) if (v && typeof v === "object") E.set(String(id), v);
        markLoaded();
        ctx.changed();
      }, () => markLoaded());
    } catch { markLoaded(); }
    return s;
  });

  const entry = (id) => E.get(id) || null;
  const group = (t) => (t ? L.orderGroup(t, entry(t.id), S.me) : null);
  const draftFor = (t) => { const e = t && entry(t.id); return e?.draft && e.dmid === t.last?.id ? String(e.draft) : null; };

  function put(id, patch) {
    const v = { ...(E.get(id) || {}), ...patch, at: Date.now() };
    for (const k of Object.keys(v)) if (v[k] === undefined) delete v[k];
    E.set(id, v);
    if (store && ID_OK.test(id)) store.put(id, v).catch(() => ctx.setNote("Die Ordnung ließ sich nicht speichern.", "bad"));
    return v;
  }
  function prune() {
    for (const id of L.pruneOrder(E, MAX)) { E.delete(id); if (store && ID_OK.test(id)) store.del(id).catch(() => {}); }
  }

  /** Neue Mails der Liste einordnen und für „Antwort nötig“ Entwürfe vorbereiten. force: alle (außer eigener Wahl) neu. */
  async function auto(threads, force = false) {
    if (!S.sample || busy || gone) return;
    if (!force && (!S.autoOrder || Date.now() - failAt < COOLDOWN)) return;
    await ready;
    await loaded;
    const todo = threads.filter((t) => (force
      ? t.last?.id && !entry(t.id)?.manual && !L.waitsForReply(t, S.me) && (t.subject != null || t.snippet != null)
      : L.needsOrder(t, entry(t.id), S.me))).slice(0, 40);
    if (todo.length) {
      busy = true;
      ctx.changed();
      try {
        const prompt = L.triagePrompt(todo);
        const v = typeof S.sample.json === "function" ? await S.sample.json(prompt, { modelTier: "quick" }) : (await S.sample(prompt, { modelTier: "quick" })).text;
        const res = L.parseTriage(v, todo.map((t) => t.id));
        // Auch ohne Ergebnis den Stand merken, damit dieselbe Nachricht nicht jede Minute neu gefragt wird.
        for (const t of todo) { const r = res.get(t.id); put(t.id, { g: r ? r.group : "", why: r ? r.reason : undefined, mid: t.last.id, manual: undefined }); }
        if (force) ctx.setNote(res.size ? `${res.size} Mails neu eingeordnet. Verschoben wurde nichts.` : "Die KI hat keine brauchbare Einordnung geliefert.");
        prune();
      } catch (e) { failAt = Date.now(); if (force) ctx.aiError(e); }
      busy = false;
      ctx.changed();
    }
    await drafts(threads);
  }

  /** Höchstens drei Entwürfe je Durchgang, einer nach dem anderen, jede Nachricht nur einmal. */
  async function drafts(threads) {
    if (!S.sample || !S.autoOrder || Date.now() - failAt < COOLDOWN) return;
    const todo = threads.filter((t) => group(t) === "antwort" && !draftFor(t) && entry(t.id)?.dno !== t.last?.id && !drafting.has(t.id) && !tried.has(`${t.id}:${t.last?.id}`)).slice(0, 3);
    for (const t of todo) { if (gone) return; await makeDraft(t, false); }
  }
  async function makeDraft(t, byClick) {
    if (!S.sample || !t?.id || drafting.has(t.id)) return;
    drafting.add(t.id);
    tried.add(`${t.id}:${t.last?.id}`);
    ctx.changed();
    try {
      let full = S.open?.id === t.id ? S.open : null;
      if (!full) {
        const r = await gmail.callTool("get_thread", { threadId: t.id, messageFormat: "PLAIN_TEXT" }, { cache: { staleTime: 300000, gcTime: 1800000 } });
        full = L.normThread(r.payload);
      }
      const r = await S.sample(L.replyPrompt({ tone: "freundlich", subject: full.subject, messages: full.messages, myName: S.myName, mode: "reply" }), { modelTier: "default" });
      const text = String(r?.text || "").trim();
      if (text) put(t.id, { draft: L.clip(text, 6000), dmid: full.last.id, dno: undefined });
      else if (byClick) ctx.setNote("Die KI hat keinen Entwurf geliefert.");
    } catch (e) { if (byClick) ctx.aiError(e); else failAt = Date.now(); }
    drafting.delete(t.id);
    ctx.changed();
  }

  return {
    ready,
    kind: () => store?.kind || null,
    group, entry, draftFor,
    busy: () => busy,
    drafting: (id) => drafting.has(id),
    auto,
    makeDraft: (t) => makeDraft(t, true),
    setGroup(t, g) { if (t?.id && g in L.GROUPS) { put(t.id, { g, mid: t.last?.id, manual: true }); ctx.changed(); } },
    clearDraft(t) { if (t?.id) { put(t.id, { draft: undefined, dmid: undefined, dno: t.last?.id }); ctx.changed(); } },
    counts(threads) {
      const c = Object.fromEntries(Object.keys(L.GROUPS).map((k) => [k, 0]));
      for (const t of threads) { const g = group(t); if (g) c[g]++; }
      return c;
    },
    destroy() { gone = true; try { unsub?.(); } catch { /* egal */ } },
  };
}
