// Ziel als Kopf des Plans (Entwurf Quest-Idee 10)
import { test } from "node:test";
import assert from "node:assert/strict";
import * as k from "../src/karten.js";

const T = "2026-12-04";
const card = (id, x = {}) => k.normCard({ id, title: id, plan: "p1", bucket: "b1", order: 0, createdAt: 0, ...x });
const plan = (x = {}) => ({ id: "p1", name: "Fitness", buckets: [{ id: "b1", name: "To do" }], labels: { 2: "Ziel", 4: "Kunde" }, ...x });

test("isGoalCard: per cardId, Titel „Ziel:“ oder Label „Ziel“", () => {
  assert.equal(k.isGoalCard(card("a"), plan({ goal: { cardId: "a" } })), true);
  assert.equal(k.isGoalCard(card("b", { title: "Ziel: 10 km laufen" }), plan()), true);
  assert.equal(k.isGoalCard(card("b", { title: "ziel – Abgabe" }), plan()), false);
  assert.equal(k.isGoalCard(card("c", { labels: [2] }), plan()), true);
  assert.equal(k.isGoalCard(card("d", { title: "Zielgerade planen", labels: [4] }), plan()), false);
  assert.equal(k.isGoalCard(card("d"), null), false);
});

test("autoPlannable und focusQueue lassen Zielkarten weg", () => {
  const pl = plan(), g = card("g", { title: "Ziel: Marathon", due: T }), n = card("n", { due: T });
  assert.equal(k.autoPlannable(g, pl), false);
  assert.equal(k.autoPlannable(n, pl), true);
  assert.deepEqual(k.focusQueue([g, n], new Map([["p1", pl]]), T).map((c) => c.id), ["n"]);
});

test("goalCards: eigene Karte zuerst, offene vor erledigten, nur dieser Plan", () => {
  const cs = [card("x", { title: "Ziel: alt", done: true }), card("y", { title: "Ziel: neu", order: 5 }), card("z", { order: 9 }), card("o", { title: "Ziel: fremd", plan: "p2" })];
  assert.deepEqual(k.goalCards(plan(), cs).map((c) => c.id), ["y", "x"]);
  assert.deepEqual(k.goalCards(plan({ goal: { cardId: "z" } }), cs).map((c) => c.id), ["z", "y", "x"]);
});

test("goalDaysText", () => {
  assert.equal(k.goalDaysText(T, T), "heute");
  assert.equal(k.goalDaysText("2026-12-05", T), "noch 1 Tag");
  assert.equal(k.goalDaysText("2026-12-16", T), "noch 12 Tage");
  assert.equal(k.goalDaysText("2026-12-03", T), "1 Tag drüber");
  assert.equal(k.goalDaysText("2026-11-29", T), "5 Tage drüber");
});

test("goalMeasure: aufwärts ab 0, abwärts mit Start, fehlende Werte", () => {
  const up = k.goalMeasure({ now: "15", target: 20, unit: "km" });
  assert.equal(up.frac, 0.75); assert.equal(up.reached, false); assert.equal(up.text, "Stand heute 15 km · Ziel 20 km");
  const down = k.goalMeasure({ start: 90, now: "84,5", target: 80, unit: "kg" });
  assert.equal(down.frac, 0.55); assert.equal(down.reached, false); assert.equal(down.text, "Stand heute 84,5 kg · Ziel 80 kg");
  assert.equal(k.goalMeasure({ start: 90, now: 79, target: 80 }).reached, true);
  assert.equal(k.goalMeasure({ start: 90, now: 79, target: 80 }).frac, 1);
  assert.equal(k.goalMeasure({ now: 0, target: 0 }).frac, 1);
  assert.equal(k.goalMeasure({ now: 5 }), null);
  assert.equal(k.goalMeasure(null), null);
});

test("planGoal: Text und Termin aus dem Plan, sonst von der Zielkarte", () => {
  assert.equal(k.planGoal(plan(), [card("a")], T), null);
  const g = k.planGoal(plan(), [card("a", { title: "Ziel: Halbmarathon", due: "2026-12-14" }), card("b")], T);
  assert.equal(g.text, "Halbmarathon"); assert.equal(g.due, "2026-12-14"); assert.equal(g.daysText, "noch 10 Tage"); assert.equal(g.hidden, 1); assert.equal(g.card.id, "a"); assert.equal(g.late, false);
  const own = k.planGoal(plan({ goal: { text: "Unter 80 kg", due: "2026-12-01", now: 84, target: 80, start: 90, unit: "kg" } }), [], T);
  assert.equal(own.text, "Unter 80 kg"); assert.equal(own.late, true); assert.equal(own.measure.now, 84); assert.equal(own.card, null);
  assert.equal(k.planGoal(plan({ goal: { now: 3, target: 5 } }), [], T).text, "Ohne Titel");
});

test("unGoalPatch: „Ziel:“ und Label „Ziel“ weg, andere Labels bleiben", () => {
  assert.deepEqual(k.unGoalPatch(card("a", { title: "Ziel: Abgabe", labels: [2, 4] }), plan()), { title: "Abgabe", labels: [4] });
  assert.deepEqual(k.unGoalPatch(card("a", { title: "Ziel:", labels: [] }), plan()), { title: "Ziel:", labels: [] });
});

test("goalFromForm und measureNum", () => {
  assert.equal(k.goalFromForm({ text: " ", due: "", now: "", target: "" }), null);
  assert.deepEqual(k.goalFromForm({ text: " Abgabe ", due: "2026-12-20", unit: "Seiten", start: "", now: "40", target: "80,5" }),
    { text: "Abgabe", due: "2026-12-20", unit: "Seiten", start: null, now: 40, target: 80.5, cardId: null });
  assert.deepEqual(k.goalFromForm({ due: "morgen" }, "c1"), { text: "", due: null, unit: "", start: null, now: null, target: null, cardId: "c1" });
  assert.equal(k.measureNum("0"), 0); assert.equal(k.measureNum("-2,5"), -2.5); assert.equal(k.measureNum("12000"), 12000);
  assert.equal(k.measureNum(""), null); assert.equal(k.measureNum("abc"), null); assert.equal(k.measureNum(null), null);
});
