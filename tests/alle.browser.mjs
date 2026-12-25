// Alle Browser-Prüfungen nebeneinander, jede mit eigenem Prüfserver und Browser ohne Fenster.
// Aufruf: npm run test:browser   (volle Ausgabe und Fotos: Ordner wird am Ende genannt; Ende mit Code 1 bei einem Fehler)
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = mkdtempSync(join(process.env.PANE_SCRATCH_DIR || tmpdir(), "planer-browser-"));
// Die große Prüfung läuft heute und an zwei festen Wochentagen: Die Attrappe baut ihre Termine um „heute“ herum.
const L = [
  ["heute", "tests/browser-check.mjs", [join(out, "heute")]],
  ["montag", "tests/browser-check.mjs", [join(out, "montag")], { PRUEF_JETZT: "2026-12-21T10:30" }],
  ["sonntag", "tests/browser-check.mjs", [join(out, "sonntag")], { PRUEF_JETZT: "2026-12-20T14:00" }],
  ["datenverlust", "tests/datenverlust.browser.mjs", []],
  ["befunde", "tests/befunde.browser.mjs", []],
  ["ausbau", "tests/ausbau.browser.mjs", []],
  ["abgleich", "tests/abgleich.browser.mjs", []],
  ["befehle", "src/befehle/test/bedienung.mjs", [join(out, "befehle")]],
];
const start = Date.now();
const codes = await Promise.all(L.map(([name, datei, args, env]) => new Promise((fertig) => {
  const p = spawn(process.execPath, [join(root, datei), ...args], { env: { ...process.env, ...env } });
  let text = "";
  p.stdout.on("data", (d) => { text += d; });
  p.stderr.on("data", (d) => { text += d; });
  p.on("close", (code, signal) => {
    const fehl = code !== 0; // auch ein abgebrochener Lauf (code null, mit Signal) ist nicht in Ordnung
    writeFileSync(join(out, name + ".txt"), text);
    const z = text.split("\n");
    console.log(`${fehl ? "FEHL" : "OK  "} ${name}: ${z.filter((x) => x.startsWith("OK")).length} Prüfungen in Ordnung, ${Math.round((Date.now() - start) / 1000)} s`);
    if (signal) console.log("     abgebrochen mit " + signal);
    if (fehl) console.log(z.filter((x) => /^(FEHL|ABBRUCH)|Error/.test(x)).map((x) => "     " + x.slice(0, 400)).join("\n") || text.slice(-1500));
    fertig(fehl ? code || 1 : 0);
  });
})));
console.log(`Ausgaben und Fotos: ${out}`);
process.exitCode = codes.some(Boolean) ? 1 : 0;
