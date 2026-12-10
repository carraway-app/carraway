import { describe, expect, it } from "vitest";
import { rendereVorlage, VORLAGEN, type Vorlage, type VorlagenParameter } from "../mail/vorlagen";
import { gueltigeHttpsAdresse, ladeRechtliches, MAIL_FARBEN, STANDARD_RAHMEN, type Rahmen } from "../mail/rahmen";
import { ladeMailKonfiguration } from "../mail/konfiguration";

/** Gemeinsamer Mailrahmen: Momentaufnahme je Vorlage und Sprache, Rechtsverweise, Maskierung und Farbkontrast. Alle Daten sind erfunden. */

const LINK = "https://fonds.example.org/external/requests/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
const parameter: { [V in Vorlage]: VorlagenParameter[V] } = {
  administrator_einladung: { name: "Beispiel", link: LINK, gueltigStunden: 72 },
  betreiber_testmail: {},
  betreiber_mitteilung: { betreff: "Betriebshinweis", text: "Am Dienstag findet eine Wartung statt.\nBitte planen Sie dies ein." },
  testmail: {},
  kennzahl_abfrage: { unternehmen: "Alpha Beispiel GmbH", periodeBeginn: "2026-07-01", periodeEnde: "2026-09-30", faelligAm: "2026-10-15", link: LINK, hinweis: "Bitte bis Mitte des Monats" },
  esg_abfrage: { unternehmen: "Alpha Beispiel GmbH", jahr: "2025", faelligAm: "2026-10-15", link: LINK, hinweis: "Bitte bis Mitte des Monats" },
  bericht_anforderung: { unternehmen: "Alpha Beispiel GmbH", art: "kpi_bericht", periodeBeginn: "2026-07-01", periodeEnde: "2026-09-30", faelligAm: "2026-10-15", erinnerung: 1, hinweis: "Bitte als PDF" },
  lp_mitteilung: { fonds: "Beispielfonds Eins", art: "abruf", link: "https://fonds.example.org/portal" },
  bewertung_wartet: { link: "https://example.test/valuation" },
  bericht_freigegeben: { bericht: "quartalsbericht", fonds: "Beispielfonds Eins", link: "https://fonds.example.org/reports/123" },
  register_ereignis: { unternehmen: "Alpha Beispiel GmbH", art: "insolvenz", link: "https://fonds.example.org/organizations/123" },
  unternehmen_anmeldecode: { code: "01234567", gueltigMinuten: 10 },
  passwort_zuruecksetzen: { link: "https://fonds.example.org/set-password#token=AbCdEfGhIjKlMnOpQrStUvWx", gueltigMinuten: 30 },
  einladung: { name: "Anna Alpha", link: "https://fonds.example.org/set-password#token=AbCdEfGhIjKlMnOpQrStUvWx", gueltigStunden: 72 },
};

const MIT_VERWEISEN: Rahmen = { name: "Beispiel Verwaltung", rechtliches: { impressum: "https://fonds.example.org/impressum", datenschutz: "https://fonds.example.org/datenschutz", zeile: "Beispiel Verwaltung GmbH, Beispielstadt" } };

describe("Momentaufnahmen je Vorlage und Sprache", () => {
  for (const sprache of ["de", "en"] as const) {
    for (const vorlage of VORLAGEN) {
      it(`${vorlage} (${sprache})`, () => {
        const m = rendereVorlage(vorlage, sprache, parameter[vorlage] as never, MIT_VERWEISEN);
        expect(m.betreff).toMatchSnapshot("betreff");
        expect(m.text).toMatchSnapshot("text");
        expect(m.html).toMatchSnapshot("html");
      });
    }
  }
});

describe("Aufbau", () => {
  it("jede Vorlage hat Überschrift, Vorschautext, Fußzeile und eine gleichwertige Textfassung", () => {
    for (const sprache of ["de", "en"] as const) {
      for (const vorlage of VORLAGEN) {
        const m = rendereVorlage(vorlage, sprache, parameter[vorlage] as never);
        expect(m.html, vorlage).toMatch(/<h1[^>]*>[^<]+<\/h1>/);
        expect(m.html, vorlage).toMatch(/display:none;max-height:0;overflow:hidden/);
        expect(m.html, vorlage).toContain("prefers-color-scheme: dark");
        expect(m.html, vorlage).toContain('content="light dark"');
        expect(m.html, vorlage).toContain(">Carraway</td>");
        expect(m.text, vorlage).toMatch(/\n--\n/);
        // der Link steht als Schaltfläche und als Text in beiden Fassungen
        const link = (parameter[vorlage] as { link?: string }).link;
        if (link) {
          expect(m.text).toContain(link);
          expect(m.html.split(link).length - 1, vorlage).toBe(2); // href der Schaltfläche und der Link als Text
        }
      }
    }
  });

  it("Betreffzeilen enthalten keine technischen Wörter", () => {
    for (const sprache of ["de", "en"] as const) {
      for (const vorlage of VORLAGEN) {
        const betreff = rendereVorlage(vorlage, sprache, parameter[vorlage] as never).betreff;
        expect(betreff, betreff).not.toMatch(/\b(SMTP|HTML|JSON|API|Token|Hash|undefined|null)\b/i);
      }
    }
  });
});

describe("Anzeigename", () => {
  it("ohne Konfiguration heißt der Absender Carraway, nie Team", () => {
    expect(STANDARD_RAHMEN.name).toBe("Carraway");
    const text = rendereVorlage("testmail", "de", {}).text;
    expect(text).toContain("automatisch von Carraway versendet");
    expect(text).not.toMatch(/Team/);
    // der Transport setzt „Carraway“ als Anzeigename, wenn nichts gesetzt ist (siehe mail-smtp.test.ts)
    expect(ladeMailKonfiguration({ SMTP_HOST: "smtp.example.org", SMTP_ABSENDER: "carraway@example.org" }, "demo")?.absenderName).toBeUndefined();
  });

  it("ein eigener Name erscheint in der Fußzeile, maskiert", () => {
    const m = rendereVorlage("testmail", "en", {}, { name: 'Muster <b>"Post"</b>', rechtliches: {} });
    expect(m.html).toContain("Muster &lt;b&gt;&quot;Post&quot;&lt;/b&gt;");
    expect(m.html).not.toContain("<b>");
    expect(m.text).toContain('sent automatically by Muster <b>"Post"</b> via Carraway');
  });
});

describe("Impressum und Datenschutz", () => {
  it("mit beiden Verweisen erscheinen sie in HTML und Text", () => {
    const m = rendereVorlage("testmail", "de", {}, MIT_VERWEISEN);
    expect(m.html).toContain('href="https://fonds.example.org/impressum"');
    expect(m.html).toContain('href="https://fonds.example.org/datenschutz"');
    expect(m.text).toContain("Impressum: https://fonds.example.org/impressum");
    expect(m.text).toContain("Datenschutz: https://fonds.example.org/datenschutz");
    expect(m.text).toContain("Beispiel Verwaltung GmbH, Beispielstadt");
    const en = rendereVorlage("testmail", "en", {}, MIT_VERWEISEN);
    expect(en.text).toContain("Legal notice: https://fonds.example.org/impressum");
    expect(en.text).toContain("Privacy policy: https://fonds.example.org/datenschutz");
  });

  it("ohne Verweise entfällt die Zeile ohne leere Links", () => {
    for (const rahmen of [STANDARD_RAHMEN, { name: "Carraway", rechtliches: {} }, { name: "Carraway", rechtliches: { impressum: undefined, datenschutz: undefined, zeile: undefined } }]) {
      const m = rendereVorlage("testmail", "de", {}, rahmen);
      expect(m.html).not.toContain("href=");
      expect(m.html).not.toMatch(/Impressum|Datenschutz/);
      expect(m.text).not.toMatch(/Impressum|Datenschutz/);
    }
  });

  it("ein einzelner Verweis erscheint allein", () => {
    const m = rendereVorlage("testmail", "de", {}, { name: "Carraway", rechtliches: { datenschutz: "https://fonds.example.org/datenschutz" } });
    expect(m.text).toContain("Datenschutz: https://fonds.example.org/datenschutz");
    expect(m.text).not.toContain("Impressum");
  });

  it("die Umgebung liefert nur https-Adressen; alles andere verhindert den Start", () => {
    expect(ladeRechtliches({})).toEqual({ impressum: undefined, datenschutz: undefined, nutzungsbedingungen: undefined, zeile: undefined });
    expect(ladeRechtliches({ LEGAL_IMPRINT_URL: " https://fonds.example.org/impressum ", LEGAL_OPERATOR_LINE: "Beispiel GmbH" })).toEqual({ impressum: "https://fonds.example.org/impressum", datenschutz: undefined, nutzungsbedingungen: undefined, zeile: "Beispiel GmbH" });
    expect(ladeRechtliches({ LEGAL_TERMS_URL: "https://fonds.example.org/bedingungen" }).nutzungsbedingungen).toBe("https://fonds.example.org/bedingungen");
    expect(() => ladeRechtliches({ LEGAL_TERMS_URL: "http://fonds.example.org/bedingungen" })).toThrow(/LEGAL_TERMS_URL/);
    for (const schlecht of ["http://fonds.example.org/impressum", "javascript:alert(1)", "ftp://fonds.example.org/", "//fonds.example.org/x", "https://", "https://user:pw@fonds.example.org/", "fonds.example.org/impressum", 'https://fonds.example.org/"onmouseover="x', "https://fonds.example.org/a b", "data:text/html,x", `https://fonds.example.org/${"a".repeat(500)}`]) {
      expect(gueltigeHttpsAdresse(schlecht), schlecht).toBe(false);
      expect(() => ladeRechtliches({ LEGAL_PRIVACY_URL: schlecht }), schlecht).toThrow(/LEGAL_PRIVACY_URL/);
    }
    expect(() => ladeRechtliches({ LEGAL_OPERATOR_LINE: "a\nb" })).toThrow(/LEGAL_OPERATOR_LINE/);
    expect(() => ladeRechtliches({ LEGAL_OPERATOR_LINE: "a".repeat(201) })).toThrow(/LEGAL_OPERATOR_LINE/);
  });
});

describe("Maskierung und Links", () => {
  it("Parameter und Betreiberzeile werden maskiert", () => {
    const m = rendereVorlage("kennzahl_abfrage", "de", { ...parameter.kennzahl_abfrage, unternehmen: "<img src=x onerror=alert(1)>", hinweis: '"><script>x</script>' } as never, { name: "Carraway", rechtliches: { zeile: "<i>Zeile</i> & Co" } });
    expect(m.html).not.toMatch(/<img|<script|<i>/);
    expect(m.html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(m.html).toContain("&lt;i&gt;Zeile&lt;/i&gt; &amp; Co");
  });

  it("der Link-Token bleibt im Fragment und alle Links sind die übergebenen https-Adressen", () => {
    const m = rendereVorlage("einladung", "de", parameter.einladung, MIT_VERWEISEN);
    const hrefs = [...m.html.matchAll(/href="([^"]*)"/g)].map(x => x[1]!);
    expect(hrefs).toContain(parameter.einladung.link);
    for (const h of hrefs) expect(h.startsWith("https://")).toBe(true);
    expect(parameter.einladung.link).toContain("#token=");
    expect(m.html).not.toMatch(/\?token=/);
  });
});

/** Relative Leuchtdichte und Kontrastverhältnis nach WCAG 2.x. */
const luminanz = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const kontrast = (a: string, b: string) => {
  const [hell, dunkel] = [luminanz(a), luminanz(b)].sort((x, y) => y - x);
  return (hell! + 0.05) / (dunkel! + 0.05);
};

describe("Farbkontrast (WCAG AA, 4,5 : 1)", () => {
  for (const modus of ["hell", "dunkel"] as const) {
    const f = MAIL_FARBEN[modus];
    it(`${modus}: Schaltfläche, Fließtext, gedämpfter Text und Links`, () => {
      expect(kontrast(f.knopfText, f.akzent)).toBeGreaterThanOrEqual(4.5);
      expect(kontrast(f.text, f.karte)).toBeGreaterThanOrEqual(4.5);
      expect(kontrast(f.gedaempft, f.karte)).toBeGreaterThanOrEqual(4.5);
      expect(kontrast(f.gedaempft, f.grund)).toBeGreaterThanOrEqual(4.5);
      expect(kontrast(f.akzent, f.grund)).toBeGreaterThanOrEqual(4.5);
      expect(kontrast(f.akzent, f.karte)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("kein Orange in den Mailfarben", () => {
    const alle = Object.values(MAIL_FARBEN).flatMap(m => Object.values(m));
    for (const hex of alle) {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
      expect(r! > 200 && g! > 80 && g! < 190 && b! < 90, hex).toBe(false);
    }
  });
});
