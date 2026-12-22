import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Hinweis, Karte, Kennzahl, KennzahlenReihe, Leer, Status, Tabelle, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { fondsZinsen, type FondsZinsen } from "../api/zinsen";
import { Bereichskopf } from "../komponenten/Bereichskopf";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { Skelettzeilen } from "../komponenten/Skelett";
import { StichtagMenue } from "../komponenten/StichtagMenue";
import { letztesQuartalsende } from "../lib/kennzahlen";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { formatBetragCent, formatSatz } from "../lib/zahl";
import { firmaZiel } from "../lib/firma";
import { kopfzahl, kurzeReihe } from "../komponenten/Betrag";

const route = getRouteApi("/funds/$fundId/interest");

type Zeile = FondsZinsen["instrumente"][number];

/**
 * Fonds → Zinsen: die Zinsen aller darlehensartigen Instrumente des Fonds zum eigenen Stichtag und Wissensstand dieser Seite (die Kennzahlen
 * im Rahmen bleiben aktuell). Eine Zinsbuchung ist eine Forderung, erst die Zinszahlung der Geldeingang; die Buchhaltung arbeitet mit der Zinsabgrenzung.
 */
export function FondsZinsenSeite() {
  const t = useT();
  const sprache = useSprache();
  const z = t.fondsZinsen;
  const { fundId: fondsId } = route.useParams();
  const { stichtag: gewaehlt, stand } = route.useSearch();
  const stichtag = gewaehlt ?? letztesQuartalsende();
  const navigate = route.useNavigate();
  const { data, error, isPending } = useQuery(fondsZinsen(fondsId, stichtag, stand));
  const keinWert = t.gemeinsam.keinWert;
  const betrag = (wert: string | null) => (wert === null ? keinWert : formatBetragCent(wert, sprache));
  const kurz = data ? kurzeReihe(Object.values(data.summe)) : false;
  const kopf = (wert: string | null) => (wert === null ? { wert: keinWert } : kopfzahl(wert, sprache, kurz));

  const spalten: TabelleSpalte<Zeile>[] = [
    {
      schluessel: "unternehmen",
      kopf: z.spalten.unternehmen,
      zeilenZiel: true,
      zelle: (r) => (
        <span className="app-zellstapel">
          <Link className="app-tabellenfirma" title={r.organisation.name} {...firmaZiel({ beteiligungId: r.beteiligungId, organisationId: r.organisation.id, fondsId }, { tab: "zahlungen", unter: "zinsen", ...(data ? { stichtag: data.stichtag } : {}) })} aria-label={z.zurBeteiligung(r.organisation.name)}>
          {r.organisation.name}
        </Link>
          <span className="app-leer-text">{r.bezeichnung} · {aufzaehlung(t.instrument, r.art)}</span>
          <Status variante={r.fehler ? "fehlt" : r.status === "aktiv" ? "freigegeben" : "entwurf"}>{r.fehler ? z.fehlerKurz : aufzaehlung(t.instrumenteAbschnitt.status, r.status)}</Status>
        </span>
      ),
    },
    { schluessel: "satz", kopf: z.spalten.satz, umbruch: "voll", zelle: (r) => (r.konditionen ? `${formatSatz(r.konditionen.satzFix, sprache)} · ${aufzaehlung(t.zinsmethode, r.konditionen.methode)}` : keinWert) },
    { schluessel: "aufgelaufen", kopf: z.spalten.aufgelaufen, zahl: true, zelle: (r) => betrag(r.aufgelaufen) },
    {
      schluessel: "offen",
      kopf: z.spalten.offen,
      zahl: true,
      zelle: (r) => (
        <span className="app-zellstapel">
          {betrag(r.offen)}
          {r.naechsteFaelligkeit ? <span className="app-leer-text">{z.spalten.faellig}: {formatDatum(r.naechsteFaelligkeit, sprache)}</span> : null}
        </span>
      ),
    },
    { schluessel: "gebucht", kopf: z.spalten.gebucht, zahl: true, zelle: (r) => betrag(r.gebucht) },
    { schluessel: "kapitalisiert", kopf: z.spalten.kapitalisiert, zahl: true, zelle: (r) => betrag(r.kapitalisiert) },
    { schluessel: "gezahlt", kopf: z.spalten.gezahlt, zahl: true, zelle: (r) => betrag(r.gezahlt) },
    ...(Number(data?.summe.gewandelt ?? 0) !== 0 ? [{ schluessel: "gewandelt", kopf: z.spalten.gewandelt, zahl: true, zelle: (r: Zeile) => betrag(r.gewandelt) }] : []),
  ];

  return (
    <div className="app-seite">
      <Bereichskopf info={z.beschreibung} titel={z.titel}>
        <StichtagMenue
          fondsId={fondsId}
          stichtag={data?.stichtag ?? stichtag ?? ""}
          onStichtag={(neu) => void navigate({ search: (alt) => ({ ...alt, stichtag: neu }), replace: true })}
          stand={stand}
          onStand={(neu) => void navigate({ search: (alt) => ({ ...alt, stand: neu }), replace: true })}
        />
        <Link to="/funds/$fundId/interest-runs" params={{ fundId: fondsId }}>
          {z.zinslaeufe}
        </Link>
      </Bereichskopf>
      {isPending ? <Skelettzeilen anzahl={3} /> : null}
      {error ? <FehlerHinweis fehler={error} /> : null}
      {data ? (
        <>
          <KennzahlenReihe aria-label={z.summe}>
            <Kennzahl titel={z.spalten.aufgelaufen} {...kopf(data.summe.aufgelaufen)} />
            <Kennzahl titel={z.spalten.gebucht} {...kopf(data.summe.gebucht)} />
            <Kennzahl titel={z.spalten.kapitalisiert} {...kopf(data.summe.kapitalisiert)} />
            <Kennzahl titel={z.spalten.gezahlt} {...kopf(data.summe.gezahlt)} />
            {Number(data.summe.gewandelt) !== 0 ? <Kennzahl titel={z.spalten.gewandelt} {...kopf(data.summe.gewandelt)} /> : null}
            <Kennzahl titel={z.spalten.offen} {...kopf(data.summe.offen)} hervorgehoben />
          </KennzahlenReihe>
          <Karte breit titel={z.tabelle(formatDatum(data.stichtag, sprache))}>
            {data.instrumente.some((r) => r.fehler) ? <Hinweis>{z.fehlerBerechnung}</Hinweis> : null}
            {data.instrumente.length === 0 ? (
              <Leer kompakt beschreibung={z.keine} />
            ) : (
              <Tabelle
                dicht
                beschriftung={z.titel}
                spalten={spalten}
                zeilen={data.instrumente}
                zeilenSchluessel={(r) => r.instrumentId}
                fusszeile={{
                  unternehmen: z.summe,
                  aufgelaufen: betrag(data.summe.aufgelaufen),
                  gebucht: betrag(data.summe.gebucht),
                  kapitalisiert: betrag(data.summe.kapitalisiert),
                  gezahlt: betrag(data.summe.gezahlt),
                  gewandelt: betrag(data.summe.gewandelt),
                  offen: betrag(data.summe.offen),
                }}
              />
            )}
          </Karte>
        </>
      ) : null}
    </div>
  );
}
