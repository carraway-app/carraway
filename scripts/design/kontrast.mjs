// Kontrastprüfung der Farbtokens (WCAG 2.2, Stufe AA) für beide Themen und Prüfung der Stilvorlagen auf feste Farbwerte.
//   node scripts/design/kontrast.mjs [--tabelle]
// Quelle ist design/tokens.json: Die Paare stehen unter `color.kontrast` (Text 4,5 : 1, Linien und Bedienelemente 3 : 1).
// Hintergründe der Form `name@grund` legen eine durchscheinende Farbe über `grund`, `name/14@grund` nimmt 14 % der Farbe `name`.
// Danach: Keine Stilvorlage außerhalb von tokens.css schreibt einen festen Farbwert, liest ein Primitiv (`--p-…`) oder einen alten Farbnamen.
// Exit 1 bei einem Verstoß.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tokens = JSON.parse(fs.readFileSync(path.join(WURZEL, "design/tokens.json"), "utf8"));
const MIT_TABELLE = process.argv.includes("--tabelle");

const primitive = Object.fromEntries(tokens.color.primitives.map((p) => [p.name, p.value]));
const semantik = tokens.color.semantic;

/** Farbe als [r, g, b, a] (0–255, a 0–1) aus #rrggbb, #rgb oder rgba(). */
function lies(wert) {
  const w = wert.trim();
  let m = /^#([0-9a-f]{6})$/i.exec(w);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = /^#([0-9a-f]{3})$/i.exec(w);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16)).concat(1);
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(w);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  throw new Error(`Unbekannter Farbwert: ${wert}`);
}
const ueber = (oben, unten) => {
  const a = oben[3];
  return [0, 1, 2].map((i) => oben[i] * a + unten[i] * (1 - a)).concat(1);
};
const leuchtdichte = ([r, g, b]) => {
  const k = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * k(r) + 0.7152 * k(g) + 0.0722 * k(b);
};
const verhaeltnis = (a, b) => {
  const [x, y] = [leuchtdichte(a), leuchtdichte(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const hex = ([r, g, b]) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();

// `min` kann je Thema verschieden sein ({ dunkel, hell }), etwa für die Stufe zwischen Bereich und Grund.
function farbenDes(thema) {
  const werte = {};
  for (const s of semantik) {
    const roh = s[thema];
    if (roh === undefined) throw new Error(`Token ${s.name} hat keinen Wert für ${thema}`);
    const wert = primitive[roh] ?? roh;
    werte[s.name] = lies(wert);
  }
  return werte;
}

/** Löst `name`, `name@grund` und `name/14@grund` in eine deckende Farbe auf. */
function deckend(ausdruck, werte, standardGrund = "bg") {
  const [vorne, grund = standardGrund] = ausdruck.split("@");
  const [name, anteil] = vorne.split("/");
  // Feste Farben (#RRGGBB) gibt es nur für Bildmarken mit eigenen Farben, etwa das Zeichen des Logos.
  const farbe = name.startsWith("#") ? lies(name) : werte[name];
  if (!farbe) throw new Error(`Unbekanntes Token im Paar: ${name}`);
  const oben = anteil === undefined ? farbe : [...farbe.slice(0, 3), (farbe[3] * Number(anteil)) / 100];
  if (oben[3] >= 1) return oben;
  const unten = werte[grund];
  if (!unten || unten[3] < 1) throw new Error(`Grund ${grund} fehlt oder ist nicht deckend`);
  return ueber(oben, unten);
}

let verstoesse = 0;
let geprueft = 0;
const tabelle = [];
for (const themaId of tokens.color.themes.map((t) => t.id)) {
  const werte = farbenDes(themaId);
  const thema = themaId;
  for (const paar of tokens.color.kontrast) {
    // `themen` begrenzt ein Paar auf einzelne Themen (etwa das dunkle Logo, das nur im hellen Thema auf hellem Grund steht).
    if (paar.themen && !paar.themen.includes(themaId)) continue;
    const min = typeof paar.min === "number" ? paar.min : paar.min[themaId];
    for (const fg of paar.fg) {
      for (const bg of paar.bg) {
        const hinten = deckend(bg, werte);
        const vorne = deckend(fg, { ...werte }, bg.includes("@") ? bg.split("@")[1] : bg);
        const v = verhaeltnis(vorne, hinten);
        geprueft++;
        const ok = v >= min;
        if (!ok) verstoesse++;
        tabelle.push({ thema, fg, bg, v, min, ok, vorne: hex(vorne), hinten: hex(hinten) });
        if (!ok) console.error(`FEHLER ${thema.padEnd(6)} ${fg} auf ${bg}: ${v.toFixed(2)} : 1 (${hex(vorne)} auf ${hex(hinten)}, verlangt ${min} : 1, ${paar.art})`);
      }
    }
  }
}
if (MIT_TABELLE) {
  for (const z of tabelle) console.log(`${z.ok ? "ok    " : "FEHLER"} ${z.thema.padEnd(6)} ${z.fg.padEnd(14)} ${z.bg.padEnd(24)} ${z.v.toFixed(2).padStart(6)} : 1  (min ${z.min})`);
}
const knapp = tabelle.filter((z) => z.ok).sort((a, b) => a.v / a.min - b.v / b.min).slice(0, 5);
console.log(`Kontrast: ${geprueft} Paare in ${tokens.color.themes.length} Themen geprüft, ${verstoesse} Verstöße.`);
console.log(`Knappste Paare: ${knapp.map((z) => `${z.thema} ${z.fg} auf ${z.bg} ${z.v.toFixed(2)}`).join("; ")}`);

// Unterscheidbarkeit (`color.unterscheidbar`): Abstand in OKLab (×100) bei normaler Sicht und simulierter Farbfehlsichtigkeit
// (Machado, Oliveira, Fernandes 2009, volle Ausprägung, in linearem RGB). `min` gilt für die genannten Sichten, die übrigen werden nur berichtet.
const SICHTEN = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const linear = (v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const oklab = ([r, g, b]) => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const gesehen = (farbe, sicht) => {
  const v = farbe.slice(0, 3).map(linear);
  return oklab(SICHTEN[sicht].map((z) => Math.min(1, Math.max(0, z[0] * v[0] + z[1] * v[1] + z[2] * v[2]))));
};
const abstand = (a, b, sicht) => {
  const [x, y] = [gesehen(a, sicht), gesehen(b, sicht)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) * 100;
};
let unklar = 0;
let verglichen = 0;
for (const themaId of tokens.color.themes.map((t) => t.id)) {
  const werte = farbenDes(themaId);
  const thema = themaId;
  for (const paar of tokens.color.unterscheidbar?.paare ?? []) {
    for (const a of paar.a) {
      for (const b of paar.b) {
        const je = Object.keys(SICHTEN).map((sicht) => ({ sicht, d: abstand(werte[a], werte[b], sicht) }));
        for (const { sicht, d } of je) {
          if (!paar.sichten.includes(sicht)) continue;
          verglichen++;
          if (d < paar.min) {
            unklar++;
            console.error(`FEHLER ${thema.padEnd(6)} ${a} gegen ${b} (${sicht}): Abstand ${d.toFixed(1)}, verlangt ${paar.min}`);
          }
        }
        if (MIT_TABELLE) console.log(`unterscheidbar ${thema.padEnd(6)} ${a} gegen ${b}: ${je.map(({ sicht, d }) => `${sicht} ${d.toFixed(0)}`).join(", ")}`);
      }
    }
  }
}
console.log(`Unterscheidbarkeit: ${verglichen} Vergleiche, ${unklar} zu nah.`);
verstoesse += unklar;

// Stilvorlagen: feste Farbwerte, Primitive und alte Farbnamen außerhalb von tokens.css.
const ALTE_NAMEN = ["basalt", "schiefer", "fels", "linie", "linie-stark", "kalk", "grau", "leise", "signal", "signal-flaeche", "negativ", "negativ-flaeche"];
const ORDNER = ["packages/ui/src", "apps/web/src"];
const dateien = [];
const sammle = (ordner) => {
  for (const e of fs.readdirSync(ordner, { withFileTypes: true })) {
    const p = path.join(ordner, e.name);
    if (e.isDirectory()) sammle(p);
    else if (e.name.endsWith(".css") && e.name !== "tokens.css" && e.name !== "schriften.css") dateien.push(p);
  }
};
for (const o of ORDNER) sammle(path.join(WURZEL, o));
let funde = 0;
for (const datei of dateien) {
  const zeilen = fs.readFileSync(datei, "utf8").split("\n");
  zeilen.forEach((zeile, i) => {
    // Die Maske der Reiterleiste nutzt #000 nur als Deckkraft, nicht als Farbe.
    const ohneMaske = zeile.replace(/mask-image:[^;]*;/g, "");
    const gruende = [];
    if (/#[0-9a-f]{3,8}\b/i.test(ohneMaske)) gruende.push("fester Farbwert");
    if (/\b(rgba?|hsla?)\(/i.test(ohneMaske)) gruende.push("fester Farbwert");
    if (/var\(--p-/.test(zeile)) gruende.push("Primitiv statt semantischem Token");
    const alt = ALTE_NAMEN.find((n) => new RegExp(`var\\(--${n}[,)]`).test(zeile));
    if (alt) gruende.push(`alter Farbname --${alt}`);
    if (gruende.length) {
      funde++;
      console.error(`FEHLER ${path.relative(WURZEL, datei)}:${i + 1}: ${[...new Set(gruende)].join(", ")}`);
    }
  });
}
console.log(`Stilvorlagen: ${dateien.length} Dateien geprüft, ${funde} Stellen mit festen Farben oder alten Namen.`);

process.exit(verstoesse + funde > 0 ? 1 : 0);
