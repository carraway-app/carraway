import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Auswahl, Seitenkopf, Status, Tabelle, Werkzeugleiste, formatDatum, type StatusVariante, type TabelleSpalte, Leer } from "@carraway/ui";
import { firmenListe, type FirmenListe, type PositionsStatus } from "../api/abfragen";
import { fondsListe } from "../api/abfragen-kern";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { DATENSPRACHE } from "../lib/datensprache";
import { firmaZiel } from "../lib/firma";

const route = getRouteApi("/companies");

type Firma = FirmenListe["daten"][number];

const STATUS: PositionsStatus[] = ["aktiv", "exit", "insolvent", "abgeschrieben"];
const STATUS_VARIANTE: Record<string, StatusVariante> = { aktiv: "freigegeben", exit: "entwurf", insolvent: "fehlt", abgeschrieben: "fehlt" };

/**
 * Firmen im Portfolio: je Firma ihre Positionen an Fonds mit dem Bereich Portfolio. Fonds und Status stehen in der Adresse und filtern auf dem Server.
 * Eine Zeile führt in die Unternehmensakte, mit dem gewählten Fonds oder der ersten Position.
 */
export function UnternehmenSeite() {
  const t = useT();
  const sprache = useSprache();
  const suche = route.useSearch();
  const navigate = route.useNavigate();
  const l = t.tabs.firmenListe;
  const fonds = useQuery(fondsListe());
  const liste = useQuery(firmenListe({ ...(suche.fondsId ? { fondsId: suche.fondsId } : {}), ...(suche.positionsstatus ? { status: suche.positionsstatus } : {}) }));
  const filtern = (neu: { fondsId?: string | undefined; positionsstatus?: PositionsStatus | undefined }) => void navigate({ search: (alt) => ({ ...alt, ...neu }), replace: true });

  const spalten: TabelleSpalte<Firma>[] = [
    {
      schluessel: "name",
      kopf: l.firma,
      zelle: (f) => (
        <span className="app-zellstapel">
        <Link {...firmaZiel({ organisationId: f.id, art: f.art, fondsId: suche.fondsId ?? f.beteiligungen[0]?.fonds.id })} lang={DATENSPRACHE}>
          {f.name}
        </Link>
          {f.sektor ? <span className="app-leer-text">{f.sektor}</span> : null}
        </span>
      ),
    },
    {
      schluessel: "positionen",
      kopf: l.positionen,
      umbruch: "voll",
      zelle: (f) => (
        <ul className="app-kapital-liste">
          {f.beteiligungen.map((b) => (
            <li key={b.id}>
              <Link {...firmaZiel({ beteiligungId: b.id, organisationId: f.id, fondsId: b.fonds.id })}>
                {b.fonds.kurzname ?? b.fonds.name}
              </Link>{" "}
              · {aufzaehlung(t.instrument, b.instrument)}
              <br />
              <Status variante={STATUS_VARIANTE[b.status] ?? "entwurf"}>{aufzaehlung(t.beteiligungStatus, b.status)}</Status> · <span className="app-zahl">{formatDatum(b.erstinvestment, sprache)}</span>
            </li>
          ))}
        </ul>
      ),
    },
  ];

  return (
    <div className="app-seite">
      <Seitenkopf titel={t.nav.reiter.unternehmen} meta={l.beschreibung} />
      <Werkzeugleiste aria-label={l.filter}>
        <Auswahl label={l.fonds} kompakt value={suche.fondsId ?? ""} onChange={(e) => filtern({ fondsId: e.target.value || undefined })}>
          <option value="">{l.alleFonds}</option>
          {(fonds.data ?? []).map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Auswahl>
        <Auswahl label={l.status} kompakt value={suche.positionsstatus ?? ""} onChange={(e) => filtern({ positionsstatus: (e.target.value || undefined) as PositionsStatus | undefined })}>
          <option value="">{l.alleStatus}</option>
          {STATUS.map((s) => (
            <option key={s} value={s}>
              {aufzaehlung(t.beteiligungStatus, s)}
            </option>
          ))}
        </Auswahl>
      </Werkzeugleiste>
      <Tabelle dicht karten beschriftung={t.nav.reiter.unternehmen} spalten={spalten} zeilen={liste.data?.daten ?? []} zeilenSchluessel={(f) => f.id} leer={liste.isPending ? undefined : <Leer titel={l.keine} beschreibung={l.keineHilfe} filterZuruecksetzen={suche.fondsId || suche.positionsstatus ? () => filtern({ fondsId: undefined, positionsstatus: undefined }) : undefined} />} />
    </div>
  );
}
