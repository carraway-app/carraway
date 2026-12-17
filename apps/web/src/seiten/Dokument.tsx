import { abgetrennteAnsicht } from "../lib/abgetrennte-ansicht";
import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { alle } from "../erweiterung";
import { useRechte } from "../lib/rechte";
import { Abschnitt, Hinweis, Seitenkopf, Seitenraster, formatDatum } from "@carraway/ui";
import { dokumentDateiUrl, dokumentDetail, kontextDesDokuments, type DokumentDetail } from "../api/dokumente";
import { Skelettzeilen } from "../komponenten/Skelett";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { Quellenstand } from "../komponenten/Quellenstand";
import { groesseText } from "../komponenten/DokumenteAbschnitt";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { firmaZiel } from "../lib/firma";
import { useKruemel } from "../komponenten/kontextLeiste";
import type { Brotkrume } from "../komponenten/navigation";

/** PDF.js ist ein eigener Block und wird nur auf dieser Seite geladen. */
const PdfBetrachter = lazy(() => import("../komponenten/PdfBetrachter"));

const route = getRouteApi("/documents/$id");

/**
 * Betrachter eines Dokuments: das Dokument im Rahmen des Browsers (PDF und Bilder, mit Sandbox ohne Rechte und strenger Schutzkopfzeile der API,
 * ohne Dienste von außen), geöffnet an der Seite aus der Fundstelle (`#page=`). Office-Dateien gibt es nur als Download.
 */
export function DokumentSeite() {
  const t = useT();
  const d = t.dokumente;
  const { darf } = useRechte();
  const sprache = useSprache();
  const { id } = route.useParams();
  const { seite, stichtag, stand } = route.useSearch();
  const { data, error, isPending } = useQuery(dokumentDetail(id, stand));
  // Krümel nach dem Ziel des Dokuments: „<Ziel> / Dokumente / Dokument“; Zurück führt zu den Dokumenten des Ziels.
  const ziel = kontextDesDokuments(data);
  const kontextKruemel = ziel ? zielKruemel(t, ziel, { stichtag, stand }) : [];
  const dokumenteDesZiels = kontextKruemel.at(-1);
  useKruemel([...kontextKruemel, { label: t.nav.detail.dokument }], dokumenteDesZiels?.ziel ? { label: t.nav.zurueck, ziel: dokumenteDesZiels.ziel } : undefined);
  if (isPending) return <Skelettzeilen anzahl={4} />;
  if (error || !data) return <FehlerHinweis fehler={error ?? new Error("weg")} />;
  const getrennt = Boolean(abgetrennteAnsicht());
  const anzeigbar = !getrennt && (data.mime === "application/pdf" || data.mime.startsWith("image/"));
  const rahmen = dokumentDateiUrl(id, { inline: true });
  const istPdf = data.mime === "application/pdf";
  return (
    <div className="app-seite">
      <Seitenkopf meta={d.ansicht.etikett} titel={mitUmbruchstellen(data.dateiname)} titelSprache="und" zweizeilig />
      <Quellenstand stichtag={stichtag} stand={stand} />
      <Seitenraster>
      <Abschnitt titel={d.ansicht.metadaten}>
        <dl className="app-fakten app-fakten--lesend">
          <div>
            <dt>{d.spalten.klassifikation}</dt>
            <dd>
              {aufzaehlung(d.klassifikation, data.klassifikation)}
              {data.vertraulich ? ` · ${d.vertraulich}` : ""}
            </dd>
          </div>
          <div>
            <dt>{d.spalten.groesse}</dt>
            <dd>{groesseText(data.groesse, sprache)}</dd>
          </div>
          <div>
            <dt>{d.spalten.verknuepfungen}</dt>
            <dd>
              {data.verknuepfungen.length > 0 ? (
                <ul className="app-liste-klein">
                  {data.verknuepfungen.map((v) => (
                    <li key={`${v.typ}:${v.id}`}>
                      {aufzaehlung(d.zielTyp, v.typ)}: <DokumentZiel ziel={v} stichtag={stichtag} stand={stand} />
                    </li>
                  ))}
                </ul>
              ) : t.gemeinsam.keinWert}
            </dd>
          </div>
        </dl>
        <p className="app-leer-text">{d.ansicht.hochgeladenVon(data.hochgeladenVonName ?? data.hochgeladenVon, formatDatum(data.hochgeladenAm.slice(0, 10), sprache))}</p>
        {data.ersetztDurch ? (
          <Hinweis>
            {d.ansicht.ersetztDurch}{" "}
            <Link to="/documents/$id" params={{ id: data.ersetztDurch }} search={{ stand, stichtag }}>
              {d.ansicht.neuereVersion}
            </Link>
          </Hinweis>
        ) : null}
        {seite ? <p className="app-leer-text">{d.ansicht.anSeite(seite)}</p> : null}
        {!getrennt && <p>
          <a href={dokumentDateiUrl(id)} download>
            {d.herunterladen}
          </a>
        </p>}
        {!stand && !stichtag && data.status === "aktiv" && alle("dokumentAktion").map((Aktion, i) => <Aktion key={i} dokument={data} darfSchreiben={darf("bearbeiter", null, "dokumente")} />)}
      </Abschnitt>
      {anzeigbar ? (
        <Abschnitt titel={d.ansicht.vorschau}>
          {istPdf ? (
            <Suspense fallback={<Skelettzeilen anzahl={4} />}>
              <PdfBetrachter url={rahmen} seite={seite} titel={d.ansicht.rahmen(data.dateiname)} />
            </Suspense>
          ) : (
            <iframe key={rahmen} title={d.ansicht.rahmen(data.dateiname)} src={rahmen} sandbox="" className="app-betrachter" />
          )}
          <p className="app-leer-text">{istPdf ? d.ansicht.betrachterHinweis : d.ansicht.rahmenHinweis}</p>
        </Abschnitt>
      ) : null}
      <Abschnitt titel={d.ansicht.fundstellen}>
        {data.fundstellen.length === 0 ? <p className="app-leer-text">{d.ansicht.keineFundstellen}</p> : null}
        <ul className="app-liste-klein">
          {data.fundstellen.map((f, i) => (
            <li key={i}>
              <Link to="/documents/$id" params={{ id }} search={{ stand, stichtag, seite: f.seite }}>
                {d.ansicht.fundstelle(f.feld, f.wert, f.seite)}
              </Link>
            </li>
          ))}
        </ul>
      </Abschnitt>
      {data.vorgaenger.length > 0 ? (
        <Abschnitt titel={d.ansicht.frueher}>
          <ul className="app-liste-klein">
            {data.vorgaenger.map((v) => (
              <li key={v.id}>
                <Link to="/documents/$id" params={{ id: v.id }} search={{ stand, stichtag }}>
                  {v.dateiname}
                </Link>{" "}
                · {formatDatum(v.hochgeladenAm.slice(0, 10), sprache)}
              </li>
            ))}
          </ul>
        </Abschnitt>
      ) : null}
      </Seitenraster>
    </div>
  );
}


/** Verweis auf die Firma hinter einer Beteiligung oder Organisation als Ziel eines Dokuments (Organisation, Fonds und Art kommen mit der Verknüpfung). */
function verweis(ziel: DokumentDetail["verknuepfungen"][number]) {
  return ziel.typ === "beteiligung"
    ? { beteiligungId: ziel.id, organisationId: ziel.organisationId, fondsId: ziel.fondsId }
    : { organisationId: ziel.id, art: ziel.art };
}

/** Krümel vor dem Dokument: Ziel und dessen Dokumente, jeweils mit Link (bei Fondsdokumenten das Fachgebiet statt des Fonds). */
function zielKruemel(
  t: ReturnType<typeof useT>,
  ziel: DokumentDetail["verknuepfungen"][number],
  zeit: { stichtag?: string | undefined; stand?: string | undefined },
): Brotkrume[] {
  const name = ziel.name ?? t.gemeinsam.keinWert;
  const dokumente = t.tabs.dokumente;
  const zeitSuche = { ...(zeit.stichtag ? { stichtag: zeit.stichtag } : {}), ...(zeit.stand ? { stand: zeit.stand } : {}) };
  switch (ziel.typ) {
    case "fonds":
      // Heimat der Dokumente eines Fonds (Entscheidung 530): Fonds und Investoren / Dokumente; der Fonds steht im Umschalter der Leiste.
      return [
        { label: t.nav.gruppen.fonds },
        { label: t.nav.dokumente, ziel: { to: "/funds/$fundId/documents", params: { fundId: ziel.id }, search: zeitSuche } },
      ];
    case "beteiligung":
      return [{ label: name, ziel: firmaZiel(verweis(ziel), zeitSuche) }, { label: dokumente, ziel: firmaZiel(verweis(ziel), { tab: "dokumente", ...zeitSuche }) }];
    case "organisation":
      return [{ label: name, ziel: firmaZiel(verweis(ziel)) }, { label: dokumente, ziel: firmaZiel(verweis(ziel), { tab: "dokumente" }) }];
    case "deal":
      return [{ label: name, ziel: { to: "/deals/$id", params: { id: ziel.id }, search: {} } }, { label: dokumente, ziel: { to: "/deals/$id", params: { id: ziel.id }, search: { tab: "dokumente" } } }];
    default:
      return [];
  }
}

function DokumentZiel({ ziel, stichtag, stand }: {
  ziel: DokumentDetail["verknuepfungen"][number];
  stichtag?: string;
  stand?: string;
}) {
  const t = useT();
  const { hatBereich } = useRechte();
  const name = ziel.name ?? t.gemeinsam.keinWert;
  const text = `${name} · ${t.tabs.dokumente}`;
  // Beteiligung und Deal gehören zu Portfolio und Dealflow: ohne den Bereich bleibt der Name stehen (der Link gäbe 403).
  if (!ziel.name || (ziel.typ === "beteiligung" && !hatBereich("portfolio")) || (ziel.typ === "deal" && !hatBereich("dealflow"))) return name;
  const search = { tab: "dokumente" };
  switch (ziel.typ) {
    case "beteiligung": return <Link {...firmaZiel(verweis(ziel), { ...search, stichtag, stand })}>{text}</Link>;
    case "fonds": return <Link to="/funds/$fundId/documents" params={{ fundId: ziel.id }} search={{ stichtag, stand }}>{text}</Link>;
    case "deal": return <Link to="/deals/$id" params={{ id: ziel.id }} search={search}>{text}</Link>;
    case "organisation": return <Link {...firmaZiel(verweis(ziel), search)}>{text}</Link>;
    default: return name;
  }
}

/** Dateinamen haben keine Leerzeichen: Umbruch nach Unterstrich, Bindestrich und Punkt statt mitten im Wort. */
function mitUmbruchstellen(name: string) {
  return name.split(/(?<=[_\-.])/).flatMap((teil, i) => (i === 0 ? [teil] : [<wbr key={i} />, teil]));
}
