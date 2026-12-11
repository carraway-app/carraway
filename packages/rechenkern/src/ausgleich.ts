import { Decimal } from "./decimal.js";
import { vergleiche, type Datum } from "./datum.js";
import type { MitHerkunft, Rechenschritt } from "./herkunft.js";
import { verteileAnteilig } from "./verteilung.js";
import { zeitanteil, type Zinsmethode } from "./zinsmethoden.js";

/**
 * Ausgleich bei einem weiteren Closing (Equalisation, Issue #615), ohne Datenbank.
 *
 * Die Investoren nach dem Closing werden so gestellt, als wären sie vom ersten Closing an mit ihren neuen Zusagen dabei gewesen:
 *
 * 1. **Kapital:** Jeder frühere Abruf wird nach den Zusagen nach dem Closing neu verteilt (größter Rest). Die Differenz zur bisherigen
 *    Aufteilung zahlen neue oder aufstockende Investoren nach; bisherige Investoren bekommen sie zurück. Die Differenzen je Abruf ergeben 0.
 * 2. **Gebühren und Kosten:** ebenso für jede frühere Kostenbuchung (Verwaltungsvergütung, Fondskosten). Das ist eine Umverteilung ohne
 *    Zahlung: Kosten sind keine Zahlungen zwischen Fonds und Investoren (siehe `kapitalkontenMitKosten`), und die früheren Abrufe, deren
 *    Nachzahlung unter 1. fließt, haben die Kosten bereits finanziert. Die Umverteilung ändert nur, welches Kapitalkonto sie mindern.
 * 3. **Ausgleichszins:** auf die Nachzahlung je Posten, vom Datum des Postens (oder dem vereinbarten Beginn) bis zum Zinsende, mit Satz und
 *    Zinsmethode aus der Vereinbarung. Basis sind die Abrufe oder Abrufe und Kosten. Die Zahler tragen den Zins, die Empfänger bekommen ihn
 *    im Verhältnis ihrer Rückzahlung; die Summe ist 0. Der Zins ändert keine Zusage und kein abgerufenes Kapital.
 *
 * `posten` trägt die bisherige Aufteilung je Investor, also nach einem früheren Ausgleich bereits die ausgeglichene. So zählt ein zweites
 * Closing den ersten Ausgleich genau einmal. Investoren mit Zusage null (ausgetreten) behalten ihre Teile; sie zahlen und bekommen nichts.
 */

export interface AusgleichsPosten {
  id: string;
  art: "abruf" | "kosten";
  valuta: Datum;
  /** Betrag des Postens im Fonds. */
  betrag: Decimal.Value;
  /** Bisherige Aufteilung je Investor (Organisation-ID → Betrag); fehlende Investoren tragen 0. Summe gleich `betrag`. */
  teile: Readonly<Record<string, Decimal.Value>>;
}

export interface AusgleichsZins {
  /** Jahressatz als Bruch, z. B. `0.05`. */
  satz: Decimal.Value;
  methode: Zinsmethode;
  /** Zinsende (ausschließlich), meist das Wirksamkeits- oder Zahlungsdatum des Ausgleichs. */
  bis: Datum;
  /** `abrufe`: Zins nur auf das nachgezahlte Kapital; `abrufe_und_kosten`: auch auf nachgezahlte Gebühren und Kosten. */
  basis: "abrufe" | "abrufe_und_kosten";
  /** Vereinbarter Zinsbeginn; ohne Angabe das Datum des jeweiligen Postens. Ein Posten nach diesem Datum beginnt bei seinem Datum. */
  ab?: Datum | undefined;
}

export interface AusgleichEingabe {
  wirksamAm: Datum;
  /** Zusagen aller Investoren nach dem Closing (Bestand plus Zuwachs). */
  zusagenNach: readonly { organisationId: string; zusage: Decimal.Value }[];
  /** Abrufe und Kostenbuchungen vor dem Wirksamkeitsdatum. */
  posten: readonly AusgleichsPosten[];
  zins?: AusgleichsZins | null;
}

export interface AusgleichJeInvestor {
  organisationId: string;
  /** Positiv: Nachzahlung des Investors; negativ: Rückzahlung an ihn. Erhöht bzw. mindert das abgerufene Kapital. */
  kapital: Decimal;
  /** Mehr (positiv) oder weniger (negativ) getragene Gebühren und Kosten; mindert bzw. erhöht das Kapitalkonto, ohne Zahlung. */
  kosten: Decimal;
  /** Zu zahlender (positiv) oder zu erhaltender (negativ) Ausgleichszins. */
  zins: Decimal;
  /** Zahlung aus Kapital und Zins: was der Investor überweist (positiv) oder bekommt (negativ). Die Kosten fließen nicht. */
  zahlung: Decimal;
}

export interface AusgleichPostenErgebnis {
  id: string;
  art: AusgleichsPosten["art"];
  valuta: Datum;
  /** Differenz je Investor (neu minus bisher), Summe 0. */
  differenz: Record<string, Decimal>;
  zins: Record<string, Decimal>;
  zinsFormel: string | null;
}

export interface AusgleichErgebnis {
  investoren: AusgleichJeInvestor[];
  posten: AusgleichPostenErgebnis[];
}

const NULL = new Decimal(0);
const cent = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export function berechneAusgleich(e: AusgleichEingabe): MitHerkunft<AusgleichErgebnis> {
  const ids = e.zusagenNach.map((z) => z.organisationId);
  if (new Set(ids).size !== ids.length) throw new Error("Ausgleich: Investor doppelt in den Zusagen");
  const gewichte = e.zusagenNach.map((z) => new Decimal(z.zusage));
  if (gewichte.some((g) => g.isNegative()) || !gewichte.some((g) => g.greaterThan(0))) throw new Error("Ausgleich: Zusagen fehlen");
  if (e.zins && vergleiche(e.zins.bis, e.wirksamAm) < 0) throw new Error("Ausgleich: Zinsende vor dem Closing");

  const summen = new Map(ids.map((id) => [id, { kapital: NULL, kosten: NULL, zins: NULL }]));
  const posten: AusgleichPostenErgebnis[] = [];

  for (const p of e.posten) {
    if (vergleiche(p.valuta, e.wirksamAm) >= 0) throw new Error(`Ausgleich: Posten ${p.id} liegt nicht vor dem Closing`);
    for (const id of Object.keys(p.teile)) if (!summen.has(id)) throw new Error(`Ausgleich: Investor ${id} fehlt in den Zusagen`);
    const bisher = ids.map((id) => new Decimal(p.teile[id] ?? 0));
    const summeBisher = bisher.reduce((s, b) => s.plus(b), NULL);
    if (!summeBisher.equals(p.betrag)) throw new Error(`Ausgleich: Aufteilung von Posten ${p.id} ergibt nicht den Betrag`);
    // Investoren ohne Gewicht (ausgetreten) behalten ihre bisherigen Teile; nur der Rest wird nach den neuen Zusagen verteilt.
    const fest = ids.map((_, i) => (gewichte[i]!.isZero() ? bisher[i]! : NULL));
    const verteilt = verteileAnteilig(new Decimal(p.betrag).minus(fest.reduce((s, f) => s.plus(f), NULL)), gewichte);
    const ziel = verteilt.map((v, i) => v.plus(fest[i]!));
    const differenz = ids.map((_, i) => ziel[i]!.minus(bisher[i]!));

    // Zins: Zahler auf den Cent, die Summe geht nach dem größten Rest an die Empfänger. So ergibt der Zins je Posten genau 0.
    const zins = ids.map(() => NULL);
    let zinsFormel: string | null = null;
    const mitZins = e.zins && (p.art === "abruf" || e.zins.basis === "abrufe_und_kosten");
    if (mitZins && e.zins) {
      const beginn = e.zins.ab && vergleiche(e.zins.ab, p.valuta) > 0 ? e.zins.ab : p.valuta;
      const t = zeitanteil(beginn, e.zins.bis, e.zins.methode);
      zinsFormel = `${t.formel} × ${new Decimal(e.zins.satz).toString()}`;
      const faktor = t.anteil.times(e.zins.satz);
      let gezahlt = NULL;
      differenz.forEach((d, i) => {
        if (d.greaterThan(0)) {
          zins[i] = cent(d.times(faktor));
          gezahlt = gezahlt.plus(zins[i]!);
        }
      });
      const empfaenger = differenz.map((d) => (d.isNegative() ? d.abs() : NULL));
      if (gezahlt.greaterThan(0) && empfaenger.some((g) => g.greaterThan(0))) {
        const teile = verteileAnteilig(gezahlt, empfaenger);
        teile.forEach((t2, i) => {
          if (empfaenger[i]!.greaterThan(0)) zins[i] = t2.neg();
        });
      }
    }

    ids.forEach((id, i) => {
      const s = summen.get(id)!;
      if (p.art === "abruf") s.kapital = s.kapital.plus(differenz[i]!);
      else s.kosten = s.kosten.plus(differenz[i]!);
      s.zins = s.zins.plus(zins[i]!);
    });
    posten.push({
      id: p.id, art: p.art, valuta: p.valuta,
      differenz: Object.fromEntries(ids.map((id, i) => [id, differenz[i]!])),
      zins: Object.fromEntries(ids.map((id, i) => [id, zins[i]!])),
      zinsFormel,
    });
  }

  const investoren = ids.map((organisationId) => {
    const s = summen.get(organisationId)!;
    return { organisationId, kapital: s.kapital, kosten: s.kosten, zins: s.zins, zahlung: s.kapital.plus(s.zins) };
  });
  const positiv = (feld: "kapital" | "kosten" | "zins" | "zahlung") => investoren.reduce((s, i) => (i[feld].greaterThan(0) ? s.plus(i[feld]) : s), NULL).toFixed(2);
  const schritte: Rechenschritt[] = [
    { zeichen: "", bezeichnung: `Ausgleich zum Closing vom ${e.wirksamAm}: Posten vor dem Closing`, wert: String(e.posten.length) },
    { zeichen: "", bezeichnung: "Nachzahlung Kapital (neu verteilte Abrufe minus bisherige Anteile)", wert: positiv("kapital"), quellen: e.posten.filter((p) => p.art === "abruf").map((p) => p.id) },
    { zeichen: "+", bezeichnung: e.zins ? `Ausgleichszins ${new Decimal(e.zins.satz).times(100).toString()} % p. a., ${e.zins.methode}, bis ${e.zins.bis}` : "Ausgleichszins (nicht vereinbart)", wert: positiv("zins") },
    { zeichen: "=", bezeichnung: "Zahlungen der nachzahlenden Investoren, verteilt an die bisherigen", wert: positiv("zahlung") },
    { zeichen: "", bezeichnung: "Umverteilte Gebühren und Kosten (ohne Zahlung, mindern die Kapitalkonten der Nachzahlenden)", wert: positiv("kosten"), quellen: e.posten.filter((p) => p.art === "kosten").map((p) => p.id) },
  ];
  return { wert: { investoren, posten }, schritte };
}
