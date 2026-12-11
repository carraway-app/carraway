import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ausgleichTexte } from "./ausgleich";
import { kapitalTexte } from "./kapitalbewegung";

/** Ausgleich bei weiteren Closings (Issue #615): Wörterbuch in beiden Sprachen vollständig. */

type Baum = { [k: string]: unknown };
const blaetter = (b: Baum, pfad = ""): [string, unknown][] =>
  Object.entries(b).flatMap(([k, v]) => (v && typeof v === "object" ? blaetter(v as Baum, `${pfad}${k}.`) : [[`${pfad}${k}`, v] as [string, unknown]]));

describe("Ausgleich: Übersetzungen", () => {
  it("hat dieselben Schlüssel in beiden Sprachen und keine leeren Texte", () => {
    const de = blaetter(ausgleichTexte.de as unknown as Baum);
    const en = blaetter(ausgleichTexte.en as unknown as Baum);
    expect(de.map(([k]) => k).sort()).toEqual(en.map(([k]) => k).sort());
    for (const [, wert] of [...de, ...en]) {
      if (typeof wert === "string") expect(wert.trim()).not.toBe("");
    }
  });

  it("benennt die Entwurfsarten des Ausgleichs in beiden Sprachen", () => {
    for (const sprache of ["de", "en"] as const) {
      const arten = kapitalTexte[sprache].entwuerfe.art as Record<string, string>;
      expect(arten.fonds_ausgleich?.trim()).toBeTruthy();
      expect(arten.fonds_ausgleich_storno?.trim()).toBeTruthy();
    }
  });

  it("übersetzt jeden Fehlercode des Ausgleichs", () => {
    const quelle = /export type Fehlercode =([\s\S]*?);/.exec(readFileSync(resolve(process.cwd(), "../api/src/fehler.ts"), "utf8"))?.[1] ?? "";
    const codes = [...new Set([...quelle.matchAll(/"((?:equalization|lp_closing_equalization|booking_in_equalization|booking_before_equalization)[a-z_]*)"/g)].map((m) => m[1]!))];
    expect(codes.length).toBeGreaterThan(8);
    for (const datei of ["src/i18n/fehlertexte.ts", "src/i18n/fehlertexte.en.ts"]) {
      const texte = readFileSync(resolve(process.cwd(), datei), "utf8");
      expect(codes.filter((c) => !texte.includes(`${c}:`) && !texte.includes(`"${c}"`))).toEqual([]);
    }
  });
});
