import { sql } from "drizzle-orm";
import { verteileNachRest } from "@carraway/berichte";
import { Decimal } from "@carraway/rechenkern";
import { bisStand, ohneStornoPaare } from "../kennzahlen/zeitstand";
import type { Tx } from "../zeitlimit";
import { ladeVerteilungsgrundlagen, verteileAufGrundlage } from "./lp-verteilung";
import { ladeKostenbuchungen } from "../kapital/fondskosten";

type Abfrage = Pick<Tx, "execute" | "select">;
type Anteil = { organisationId: string; betrag: string };
type Bewegung = {
  id: string; art: "abruf" | "ausschuettung"; valuta: string; betrag: string; faelligAm: string | null;
  festeTeile: Anteil[] | null;
  positionen: { art: string; betrag: string }[] | null;
  wiederabrufbar: string | null;
};

const betragAbs = (w: string) => new Decimal(w).abs().toFixed(2);

/**
 * Teile einer Ausschüttung je Investor (Issue #614). Die Aufschlüsselung nach Art wird innerhalb des Investoranteils auf den Cent verteilt
 * (die Arten eines Investors ergeben seinen Anteil, wie in der Mitteilung). Der wieder abrufbare Teil wird über die Investoren nach ihren
 * Anteilen verteilt, damit die Summe genau dem Betrag des Fonds entspricht.
 */
function teileDerAusschuettung(b: Pick<Bewegung, "betrag" | "positionen" | "wiederabrufbar">, teile: string[]) {
  const vorzeichen = new Decimal(b.betrag).isNegative() ? -1 : 1;
  const w = b.wiederabrufbar === null ? null : betragAbs(b.wiederabrufbar);
  const wieder = w === null ? teile.map(() => "0.00") : verteileNachRest(w, teile.map(betragAbs)).map((x) => new Decimal(x).times(vorzeichen).toFixed(2));
  return teile.map((teil, i) => ({
    arten: b.positionen?.length ? verteileNachRest(teil, b.positionen.map((p) => betragAbs(p.betrag))).map((betrag, j) => ({ art: b.positionen![j]!.art, betrag })) : [],
    wiederabrufbar: wieder[i]!,
  }));
}
export type Eingang = {
  id: string; bewegungId: string; organisationId: string; valuta: string; betrag: string;
  storniertZahlungId: string | null; grund: string | null; belegreferenz: string | null;
};

export interface Abrufposition {
  bewegungId: string;
  organisationId: string | null;
  valuta: string;
  faelligAm: string;
  abgerufen: string;
  eingezahlt: string;
  offen: string;
  ueberfaellig: string;
  /** Offener Betrag aus Abrufbuchungen ohne separat erfassten Zahlungsstand. */
  ungeklaert: string;
}

type Summen = Pick<Abrufposition, "abgerufen" | "eingezahlt" | "offen" | "ueberfaellig" | "ungeklaert">;
function summiere(positionen: Abrufposition[]): Summen {
  const summe = (feld: keyof Summen) => positionen.reduce((s, p) => s.plus(p[feld]), new Decimal(0)).toFixed(2);
  return { abgerufen: summe("abgerufen"), eingezahlt: summe("eingezahlt"), offen: summe("offen"), ueberfaellig: summe("ueberfaellig"), ungeklaert: summe("ungeklaert") };
}

/** Gemeinsamer Bestand für Kennzahlen, LP-Konten und Berichte. Die Einzelpositionen behalten die IDs der Buchungen. */
export async function ladeKapitalstand(tx: Abfrage, fondsId: string, stichtag: string, stand?: string, bewegungId?: string) {
  const grundlagen = await ladeVerteilungsgrundlagen(tx, fondsId, stand);
  const { zeichnungen, gewichte } = grundlagen.zum(stichtag);
  const { rows } = await tx.execute<Bewegung>(sql`
    SELECT fb.id, fb.art, fb.valuta::text, fb.betrag::text, fb.faellig_am::text AS "faelligAm", fb.positionen, fb.wiederabrufbar::text AS "wiederabrufbar",
      coalesce(
        (SELECT jsonb_agg(jsonb_build_object('organisationId', m.organisation_id, 'betrag', m.betrag::text))
         FROM fonds_mitteilung m WHERE m.bewegung_id = fb.id${bisStand(sql.raw("m.freigegeben_am"), stand)}),
        (SELECT jsonb_agg(jsonb_build_object('organisationId', a.organisation_id, 'betrag', a.betrag::text))
         FROM abruf_anteil a WHERE a.bewegung_id = fb.id${bisStand(sql.raw("a.erfasst_am"), stand)})
      ) AS "festeTeile"
    FROM fonds_bewegung fb WHERE fb.fonds_id = ${fondsId}
      ${bewegungId ? sql`AND fb.id = ${bewegungId}` : sql``} AND fb.valuta <= ${stichtag}::date
      ${bisStand(sql.raw("fb.erfasst_am"), stand)} AND ${ohneStornoPaare("fb", stichtag, stand)}
    ORDER BY fb.valuta, fb.id`);
  const { rows: zahlungen } = await tx.execute<Eingang>(sql`
    SELECT z.id, z.bewegung_id AS "bewegungId", z.organisation_id AS "organisationId", z.valuta::text, z.betrag::text,
      z.storniert_zahlung_id AS "storniertZahlungId", z.grund, z.belegreferenz
    FROM lp_zahlung z JOIN fonds_bewegung fb ON fb.id = z.bewegung_id
    WHERE fb.fonds_id = ${fondsId}
      ${bewegungId ? sql`AND z.bewegung_id = ${bewegungId}` : sql``} AND z.valuta <= ${stichtag}::date${bisStand(sql.raw("z.erfasst_am"), stand)}
    ORDER BY z.valuta, z.erfasst_am, z.id`);
  const aufgehoben = new Set(zahlungen.map((z) => z.storniertZahlungId));
  const aktiveAbrufe = new Set(rows.filter((b) => b.art === "abruf").map((b) => b.id));
  const eingaenge = zahlungen.filter((z) => aktiveAbrufe.has(z.bewegungId) && !z.storniertZahlungId && !aufgehoben.has(z.id));
  const bezahlt = new Map<string, Decimal>();
  for (const z of eingaenge) {
    const key = z.bewegungId + z.organisationId;
    bezahlt.set(key, (bezahlt.get(key) ?? new Decimal(0)).plus(z.betrag));
  }
  const positionen: Abrufposition[] = [];
  const bewegungen = rows.map(({ festeTeile, ...b }) => {
    const basis = grundlagen.zum(b.valuta);
    const verteilteBetraege = festeTeile ? [] : verteileAufGrundlage(b.betrag, basis, basis.zeichnungen);
    const anteile = festeTeile ?? basis.zeichnungen.map((z, i) => ({ organisationId: z.organisationId, betrag: verteilteBetraege[i]! }));
    const je = new Map(anteile.map((a) => [a.organisationId, a.betrag]));
    if (b.art === "abruf") {
      const faelligAm = b.faelligAm ?? b.valuta;
      // Ein Altbestand ohne Zeichnungen zählt auf Fondsebene mit.
      for (const a of anteile.length ? anteile : [{ organisationId: null, betrag: b.betrag }]) {
        const eingezahlt = bezahlt.get(b.id + a.organisationId) ?? new Decimal(0);
        const offen = new Decimal(a.betrag).minus(eingezahlt).toFixed(2);
        positionen.push({ bewegungId: b.id, organisationId: a.organisationId, valuta: b.valuta, faelligAm,
          abgerufen: a.betrag, eingezahlt: eingezahlt.toFixed(2), offen,
          ueberfaellig: faelligAm < stichtag ? offen : "0.00", ungeklaert: b.faelligAm === null ? offen : "0.00" });
      }
    }
    const teile = zeichnungen.map((z) => je.get(z.organisationId) ?? "0.00");
    return { ...b, teile, ausschuettungsteile: b.art === "ausschuettung" ? teileDerAusschuettung(b, teile) : null };
  });
  const nachInvestor = new Map<string, Abrufposition[]>();
  for (const p of positionen) {
    if (!p.organisationId) continue;
    const liste = nachInvestor.get(p.organisationId) ?? [];
    liste.push(p);
    nachInvestor.set(p.organisationId, liste);
  }
  const jeLp = new Map(zeichnungen.map((z) => [z.organisationId, summiere(nachInvestor.get(z.organisationId) ?? [])]));
  const ausschuettungen = bewegungen.filter((b) => b.art === "ausschuettung");
  const zahlungsstrom = [
    ...eingaenge.map((z) => ({ datum: z.valuta, betrag: new Decimal(z.betrag).neg().toFixed(2) })),
    ...ausschuettungen.map((b) => ({ datum: b.valuta, betrag: b.betrag })),
  ];
  // Ausgleich bei weiteren Closings (Issue #615): Differenzen je früherem Posten und Investor ab der Valuta des Ausgleichs.
  const ausgleich = bewegungId ? [] : await ladeAusgleichsanteile(tx, fondsId, stichtag, stand);
  const kostenDifferenz = new Map<string, Decimal>();
  const jeInvestor = new Map<string, { kapital: Decimal; kosten: Decimal; zins: Decimal }>();
  for (const a of ausgleich) {
    const s = jeInvestor.get(a.organisationId) ?? { kapital: new Decimal(0), kosten: new Decimal(0), zins: new Decimal(0) };
    if (a.postenArt === "abruf") s.kapital = s.kapital.plus(a.betrag);
    else {
      s.kosten = s.kosten.plus(a.betrag);
      kostenDifferenz.set(a.postenId + a.organisationId, (kostenDifferenz.get(a.postenId + a.organisationId) ?? new Decimal(0)).plus(a.betrag));
    }
    s.zins = s.zins.plus(a.zins);
    jeInvestor.set(a.organisationId, s);
  }
  // Der Ausgleich gilt mit seiner Valuta als gezahlt: abgerufenes und eingezahltes Kapital ändern sich gemeinsam, offene Beträge nicht.
  for (const [organisationId, s] of jeInvestor) {
    const konto = jeLp.get(organisationId);
    if (!konto || s.kapital.isZero()) continue;
    jeLp.set(organisationId, { ...konto, abgerufen: s.kapital.plus(konto.abgerufen).toFixed(2), eingezahlt: s.kapital.plus(konto.eingezahlt).toFixed(2) });
  }
  // Verwaltungsvergütung und Fondskosten (Issue #157): festgeschriebene Anteile in der Reihenfolge der Zeichnungen; kein Zahlungsstrom.
  // Ein gebuchter Ausgleich verteilt frühere Kostenbuchungen um (ohne Zahlung); die Teile enthalten ihn ab seiner Valuta.
  const kosten = bewegungId ? [] : (await ladeKostenbuchungen(tx, fondsId, stichtag, stand)).map((k) => {
    const je = new Map(k.anteile.map((a) => [a.organisationId, a.betrag]));
    return {
      id: k.id, art: k.art, valuta: k.valuta, betrag: k.betrag, storniertKostenId: k.storniertKostenId,
      teile: zeichnungen.map((z) => {
        const d = kostenDifferenz.get(k.id + z.organisationId);
        const teil = je.get(z.organisationId) ?? "0.00";
        return d ? d.plus(teil).toFixed(2) : teil;
      }),
    };
  });
  return {
    stichtag, zeichnungen, gewichte, bewegungen, zahlungen, eingaenge, zahlungsstrom, positionen, jeLp, kosten, fonds: summiere(positionen),
    ausgleich: { anteile: ausgleich, jeInvestor },
  };
}

export type Ausgleichsanteil = { ausgleichId: string; valuta: string; postenArt: "abruf" | "kosten"; postenId: string; organisationId: string; betrag: string; zins: string };

/**
 * Anteile der gebuchten Ausgleiche bis Stichtag und Wissensstand. Ein Ausgleich und sein Storno fallen gemeinsam heraus, sobald das Storno
 * im selben Schnitt sichtbar ist (wie Fondsbewegungen); vorher zählt der Ausgleich. Ist das Closing selbst storniert (nur nach dem Storno
 * seines Ausgleichs möglich, Issue #661), fällt der Ausgleich für alle Stichtage heraus, wie das Closing aus der Verteilungsgrundlage.
 */
async function ladeAusgleichsanteile(tx: Abfrage, fondsId: string, stichtag: string, stand?: string) {
  const { rows } = await tx.execute<Ausgleichsanteil>(sql`
    SELECT a.ausgleich_id AS "ausgleichId", g.valuta::text, a.posten_art AS "postenArt", a.posten_id AS "postenId", a.organisation_id AS "organisationId",
      a.betrag::text, a.zins::text
    FROM fonds_ausgleich_anteil a JOIN fonds_ausgleich g ON g.id = a.ausgleich_id
    WHERE g.fonds_id = ${fondsId} AND g.valuta <= ${stichtag}::date${bisStand(sql.raw("g.erfasst_am"), stand)}
      AND g.storniert_ausgleich_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM fonds_ausgleich s WHERE s.storniert_ausgleich_id = g.id AND s.valuta <= ${stichtag}::date${bisStand(sql.raw("s.erfasst_am"), stand)})
      AND NOT EXISTS (SELECT 1 FROM fonds_closing_storno cs WHERE cs.closing_id = g.closing_id${bisStand(sql.raw("cs.storniert_am"), stand)})
    ORDER BY g.valuta, g.erfasst_am, a.posten_id, a.organisation_id`);
  return rows;
}
