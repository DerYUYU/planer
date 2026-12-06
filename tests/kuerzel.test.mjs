import { test } from "node:test";
import assert from "node:assert/strict";
import { bereichsTaste, istAbschliessen } from "../src/kuerzel.js";

test("Alt+1 bis Alt+3 wählen Kalender, Planer, Mail", () => {
  assert.equal(bereichsTaste({ altKey: true, code: "Digit1", key: "1" }), "kalender");
  assert.equal(bereichsTaste({ altKey: true, code: "Digit2", key: "2" }), "planer");
  assert.equal(bereichsTaste({ altKey: true, code: "Numpad3", key: "3" }), "mail");
});

test("ohne Alt, mit weiteren Umschaltern oder andere Ziffern: nichts", () => {
  assert.equal(bereichsTaste({ code: "Digit1", key: "1" }), null);
  assert.equal(bereichsTaste({ altKey: true, ctrlKey: true, code: "Digit1", key: "1" }), null); // AltGr
  assert.equal(bereichsTaste({ altKey: true, shiftKey: true, code: "Digit1", key: "!" }), null);
  assert.equal(bereichsTaste({ altKey: true, code: "Digit4", key: "4" }), null);
  assert.equal(bereichsTaste({ altKey: true, code: "KeyA", key: "a" }), null);
  assert.equal(bereichsTaste(null), null);
});

test("Belegung ohne code: Taste zählt", () => {
  assert.equal(bereichsTaste({ altKey: true, key: "2" }), "planer");
});

test("Strg+Enter und Cmd+Enter schließen ab, Varianten nicht", () => {
  assert.equal(istAbschliessen({ key: "Enter", ctrlKey: true }), true);
  assert.equal(istAbschliessen({ key: "Enter", metaKey: true }), true);
  assert.equal(istAbschliessen({ key: "Enter" }), false);
  assert.equal(istAbschliessen({ key: "Enter", ctrlKey: true, shiftKey: true }), false);
  assert.equal(istAbschliessen({ key: "a", ctrlKey: true }), false);
});
