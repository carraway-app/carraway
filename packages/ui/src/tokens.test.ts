// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOKENS_CSS, TOKENS_JSON, erzeugeTokensCss, type Tokens } from "../scripts/tokens";

describe("tokens.css", () => {
  const tokens = JSON.parse(readFileSync(TOKENS_JSON, "utf8")) as Tokens;
  const css = erzeugeTokensCss(tokens);

  it("ist mit design/tokens.json synchron (sonst: pnpm --filter @carraway/ui tokens)", () => {
    expect(readFileSync(TOKENS_CSS, "utf8")).toBe(css);
  });

  it("enthält die Kerntokens", () => {
    for (const name of ["--cw-bg", "--cw-text", "--cw-accent", "--cw-focus", "--cw-line", "--cw-rule", "--cw-on-accent", "--cw-schatten", "--s-1", "--s-8", "--h-s", "--h-l", "--font-mono", "--font-zahl", "--fw-display", "--randspalte", "--lesebreite"]) {
      expect(css).toContain(`${name}:`);
    }
  });

  it("ordnet die Palette und die Schriften den Rollen beider Themen zu", () => {
    const primitive = Object.fromEntries(tokens.color.primitives.map((p) => [p.name, p.value]));
    const farben = (name: string) => {
      const rolle = tokens.color.semantic.find((s) => s.name === name)!;
      return [primitive[rolle["hell"]!] ?? rolle["hell"], primitive[rolle["dunkel"]!] ?? rolle["dunkel"]];
    };
    // Kontor: Bereiche weiß bzw. dunkles Petrolgrau auf einem getönten Grund.
    expect(farben("bg")).toEqual(["#FFFFFF", "#20282A"]);
    expect(farben("ground")).toEqual(["#ECF0F0", "#090C0D"]);
    expect(tokens.color.semantic.some((s) => s.name === "surface")).toBe(false);
    expect(farben("field")).toEqual(["#F7F9F9", "#1D2426"]);
    expect(farben("text")).toEqual(["#151515", "#EDEDED"]);
    expect(farben("rule")).toEqual(farben("text"));
    // Akzent Petrol (Blaugrün), passend zur Marke.
    expect(farben("accent")).toEqual(["#0B6670", "#70CCD2"]);
    expect(farben("focus")).toEqual(farben("accent"));
    expect(farben("primary")).toEqual(farben("accent"));
    expect(farben("primary-hover")).toEqual(["#08555E", "#96DBDF"]);
    expect(farben("chart-2")).toEqual(farben("accent"));
    expect(farben("chart-1")).toEqual(farben("text"));
    // Keine Hervorhebung in Gold oder Ocker: Kennzahlen heben sich über Schrift und Akzent ab.
    expect(tokens.color.semantic.some((s) => s.name === "highlight")).toBe(false);
    expect(css).not.toMatch(/gold|#806429|#C4A25A/i);
    expect(tokens.type.families.display).toContain('"Newsreader"');
    expect(tokens.type.families.sans).toContain('"Inter Tight"');
    expect(tokens.type.families.zahl).toContain('"Inter Tight"');
    expect(tokens.type.families.mono).toContain('"IBM Plex Mono"');
  });

  it("Radien: 5 px für Bedienelemente, 10 px für Bereiche, rund nur für Avatar, Schalter und Punkte", () => {
    const radien = Object.fromEntries((tokens as unknown as { radius: { tokens: { name: string; value: string }[] } }).radius.tokens.map((r) => [r.name, r.value]));
    expect(radien["r-s"]).toBe("5px");
    expect(radien["r-l"]).toBe("10px");
  });

  it("enthält kein Orange, keine Verläufe und den alten Akzent nicht mehr", () => {
    expect(css).not.toMatch(/orange|gradient/i);
    expect(css).not.toMatch(/c6f432/i);
  });

  it("setzt beide Themen: Dunkel ohne Angabe, Hell über data-theme, System folgt dem Betriebssystem", () => {
    expect(css).toContain(':root, :root[data-theme="dunkel"], [data-theme-preview="dunkel"] {\n  color-scheme: dark;');
    expect(css).toContain(':root[data-theme="hell"], [data-theme-preview="hell"] {\n  color-scheme: light;');
    expect(css).toMatch(/@media \(prefers-color-scheme: light\) \{\n {2}:root\[data-theme="system"\] \{/);
    // Jedes semantische Token hat in beiden Themen einen Wert.
    for (const s of tokens.color.semantic) {
      expect(s["dunkel"], s.name).toBeTruthy();
      expect(s["hell"], s.name).toBeTruthy();
    }
  });

  it("Flächen unter klebenden Zellen sind deckend (keine durchscheinenden Werte)", () => {
    const primitive = new Set(tokens.color.primitives.map((p) => p.name));
    const deckend = (wert: string) => primitive.has(wert) || /^#[0-9A-F]{6}$/i.test(wert);
    for (const name of ["bg", "ground", "surface-2", "field", "raised", "hover", "selected", "well", "area-head", "sidebar"]) {
      const s = tokens.color.semantic.find((t) => t.name === name)!;
      expect(deckend(s["dunkel"]!) && deckend(s["hell"]!), name).toBe(true);
    }
  });

  it("Komponenten lesen nur semantische Tokens: keine festen Farben, keine Primitive", () => {
    const komponenten = readFileSync(TOKENS_CSS.replace("tokens.css", "komponenten.css"), "utf8").replace(/mask-image:[^;]*;/g, "");
    expect(komponenten).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|var\(--p-/i);
  });
});
