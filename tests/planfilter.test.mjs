import { test } from "node:test";
import assert from "node:assert/strict";
import * as f from "../src/planfilter.js";

const PL = [
  { id: "ma", name: "Masterarbeit" },
  { id: "st", name: "Steuer", group: "Geld" },
  { id: "ab", name: "Abos", group: " geld  " },
  { id: "wo", name: "Wohnung", group: "Leben" },
  { id: "sp", name: "Sport" },
];

test("Gruppenname bereinigen", () => {
  assert.equal(f.normGroup("  Geld   und  Konto "), "Geld und Konto");
  assert.equal(f.normGroup(null), "");
  assert.equal(f.normGroup("x".repeat(50)).length, f.GROUP_MAX);
});

test("Pläne nach Gruppe: ohne Gruppe zuerst, Gruppen in Reihenfolge, Schreibweise egal", () => {
  const g = f.planGroups(PL);
  assert.deepEqual(g.map((x) => [x.name, x.plans.map((p) => p.id)]), [["", ["ma", "sp"]], ["Geld", ["st", "ab"]], ["Leben", ["wo"]]]);
  assert.deepEqual(f.planGroups([{ id: "a", group: "X" }]).map((x) => x.name), ["X"]);
  assert.deepEqual(f.planGroups([]), []);
  assert.deepEqual(f.groupNames(PL), ["Geld", "Leben"]);
});

test("Ausgeblendete Pläne bereinigen und Karten filtern", () => {
  assert.deepEqual(f.cleanHidden(["st", "weg", 3, "st", "ma"], PL), ["st", "ma"]);
  assert.deepEqual(f.cleanHidden(null, PL), []);
  const cards = [{ id: 1, plan: "ma" }, { id: 2, plan: "st" }, { id: 3, plan: "unbekannt" }];
  assert.deepEqual(f.filterCards(cards, ["st"]).map((c) => c.id), [1, 3]);
  assert.equal(f.filterCards(cards, []), cards);
});

test("Plan-Chip umschalten", () => {
  assert.deepEqual(f.toggleChip([], "ma"), ["ma"]);
  assert.deepEqual(f.toggleChip(["ma", "st"], "ma"), ["st"]);
  assert.deepEqual(f.toggleChip(undefined, "ma"), ["ma"]);
});

test("Gruppen-Chip zeigt nur die Gruppe, zweiter Klick wieder alle", () => {
  const nurGeld = f.soloGroup([], PL, "Geld");
  assert.deepEqual(nurGeld, ["ma", "wo", "sp"]);
  assert.equal(f.activeGroup(nurGeld, PL), "Geld");
  assert.deepEqual(f.soloGroup(nurGeld, PL, "geld"), []);
  assert.deepEqual(f.soloGroup(nurGeld, PL, "Leben"), ["ma", "st", "ab", "sp"]);
  assert.equal(f.activeGroup([], PL), "");
  assert.equal(f.activeGroup(["ma"], PL), "");
});

test("Oberflächengröße", () => {
  assert.equal(f.uiSize(110), 110);
  assert.equal(f.uiSize("125"), 125);
  assert.equal(f.uiSize(77), 100);
  assert.equal(f.uiSize(undefined), 100);
});
