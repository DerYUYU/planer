import { test } from "node:test";
import assert from "node:assert/strict";
import * as k from "../src/karten.js";

const allg = { id: "p1", name: "Allgemeine To-dos", buckets: [{ id: "b1", name: "To do" }, { id: "b2", name: "Erledigt" }] };

test("Eingang: Plan „Allgemeine To-dos“ geht vor, fehlende Spalte kommt vorne dazu", () => {
  const z = k.eingangZiel([{ id: k.EINGANG, name: "Eingang", buckets: [] }, allg]);
  assert.equal(z.plan.id, "p1");
  assert.equal(z.bucket, "b-eingang");
  assert.deepEqual(z.buckets.map((b) => b.name), ["Eingang", "To do", "Erledigt"]);
});

test("Eingang: vorhandene Spalte wird genutzt, Name ohne Rücksicht auf Groß- und Kleinschreibung", () => {
  const z = k.eingangZiel([{ ...allg, name: " allgemeine to-dos ", buckets: [...allg.buckets, { id: "bx", name: "eingang" }] }]);
  assert.equal(z.bucket, "bx");
  assert.equal(z.buckets, null);
});

test("Eingang: ohne „Allgemeine To-dos“ der Plan „Eingang“, sonst null", () => {
  assert.equal(k.eingangZiel([{ id: k.EINGANG, name: "Alt", buckets: [] }]).plan.id, k.EINGANG);
  assert.equal(k.eingangZiel([{ id: "q", name: "Eingang", buckets: [] }]).plan.id, "q");
  assert.equal(k.eingangZiel([{ id: "q", name: "Masterarbeit", buckets: [] }]), null);
  assert.equal(k.eingangZiel(null), null);
});

test("Eingang: neue Spalten-ID kollidiert nicht", () => {
  const z = k.eingangZiel([{ ...allg, buckets: [{ id: "b-eingang", name: "Später" }] }]);
  assert.equal(z.bucket, "b-eingangx");
  assert.equal(new Set(z.buckets.map((b) => b.id)).size, 2);
});

test("Braindump: eine Karte je Zeile, Aufzählungszeichen weg, Dopplungen einmal", () => {
  assert.deepEqual(k.braindump("- Milch kaufen\r\n\n* Mail an Prof\n• milch kaufen\n1. Folien  ansehen\n[ ] Rad flicken\n   "),
    ["Milch kaufen", "Mail an Prof", "Folien ansehen", "Rad flicken"]);
  assert.deepEqual(k.braindump(""), []);
  assert.deepEqual(k.braindump(undefined), []);
  assert.equal(k.braindump(Array.from({ length: 80 }, (_, i) => "Punkt " + i).join("\n")).length, 50);
  assert.deepEqual(k.braindump("-5 Grad prüfen"), ["-5 Grad prüfen"]);
});
