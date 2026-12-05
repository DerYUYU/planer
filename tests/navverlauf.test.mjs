import test from "node:test";
import assert from "node:assert/strict";
import { neuerVerlauf, merke, zurueck, vor, gleich, kannZurueck, kannVor, MAX_EINTRAEGE } from "../src/navverlauf.js";

const e = (o = {}) => ({ area: "kalender", view: "woche", anchor: "2026-12-06", route: null, ...o });

test("gleiche Einträge werden nicht doppelt gemerkt", () => {
  const v = neuerVerlauf();
  assert.equal(merke(v, e()), true);
  assert.equal(merke(v, e()), false);
  assert.equal(v.liste.length, 1);
  assert.equal(gleich(e({ route: { kind: "plan", id: "a", view: "board" } }), e({ route: { kind: "plan", id: "a", view: "board" } })), true);
  assert.equal(gleich(e({ route: { kind: "plan", id: "a" } }), e({ route: { kind: "plan", id: "b" } })), false);
});

test("zurück und vor, Grenzen liefern null", () => {
  const v = neuerVerlauf();
  assert.equal(zurueck(v), null); assert.equal(vor(v), null);
  merke(v, e()); merke(v, e({ view: "monat" })); merke(v, e({ area: "planer", route: { kind: "hub" } }));
  assert.equal(zurueck(v).view, "monat");
  assert.equal(zurueck(v).view, "woche");
  assert.equal(zurueck(v), null);
  assert.equal(kannZurueck(v), false); assert.equal(kannVor(v), true);
  assert.equal(vor(v).view, "monat");
  assert.equal(vor(v).area, "planer");
  assert.equal(vor(v), null);
});

test("woanders hin nach Zurück verwirft den Vorwärts-Teil", () => {
  const v = neuerVerlauf();
  merke(v, e()); merke(v, e({ view: "monat" })); merke(v, e({ view: "tag" }));
  zurueck(v); zurueck(v);
  merke(v, e({ anchor: "2027-01-01" }));
  assert.equal(v.liste.length, 2);
  assert.equal(vor(v), null);
  assert.equal(zurueck(v).anchor, "2026-12-06");
});

test("höchstens 50 Einträge, die ältesten fallen weg", () => {
  const v = neuerVerlauf();
  for (let i = 0; i < 60; i++) merke(v, e({ anchor: "2026-01-" + String(i).padStart(2, "0") }));
  assert.equal(v.liste.length, MAX_EINTRAEGE);
  assert.equal(v.liste[0].anchor, "2026-01-10");
  assert.equal(v.pos, MAX_EINTRAEGE - 1);
});

test("zurückgegebene Einträge sind Kopien", () => {
  const v = neuerVerlauf();
  merke(v, e({ route: { kind: "hub" } })); merke(v, e({ view: "tag" }));
  const x = zurueck(v); x.route.kind = "tag";
  assert.equal(v.liste[0].route.kind, "hub");
});
