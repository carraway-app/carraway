import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Auswahl, Seitenkopf, Tabelle, Werkzeugleiste, formatDatum, type TabelleSpalte, Leer } from "@carraway/ui";
import { fondsListe } from "../api/abfragen-kern";
import { dokumenteUebergreifend, KLASSIFIKATIONEN, ZIEL_TYPEN, UEBERGREIFEND_GRENZE, type DokumentZeile, type Klassifikation, type ZielTyp } from "../api/dokumente";
import { groesseText } from "../komponenten/DokumenteAbschnitt";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { Skelettzeilen } from "../komponenten/Skelett";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { useRechte } from "../lib/rechte";

/**
 * Dokumente über alle Fonds (Entscheidung 535): eine Liste der sichtbaren Dokumente mit den Filtern Ziel (Art des verknüpften Datensatzes), Fonds und
 * Art (Klassifikation). Die Filter stehen in der Adresse; welche Dokumente erscheinen, entscheidet die API nach den Rechten an den Zielen. Hochladen und
 * Bearbeiten bleiben beim Datensatz und im Dokument.
 */

const route = getRouteApi("/documents");

export function DokumenteUebergreifendSeite() {
  const t = useT();
  const d = t.dokumente;
  const u = d.uebergreifend;
  const sprache = useSprache();
  const suche = route.useSearch();
  const navigate = route.useNavigate();
  const { darf } = useRechte();
  const fonds = useQuery(fondsListe());
  const filter = { typ: suche.typ, fondsId: suche.fondsId, art: suche.art };
  const abfrage = useQuery(dokumenteUebergreifend(filter));
  const waehle = (neu: Partial<typeof filter>) => void navigate({ search: (s) => ({ ...s, ...neu }), replace: true });
  const zeilen = abfrage.data ?? [];
  const spalten: TabelleSpalte<DokumentZeile>[] = [
    {
      schluessel: "name",
      kopf: d.spalten.name,
      zeilenZiel: true,
      zeilenkopf: true,
      zelle: (z) => (
        <>
          <Link className="cw-tabelle__name" to="/documents/$id" params={{ id: z.id }} search={{}}>
            {z.dateiname}
          </Link>
          {z.vertraulich ? <>{" · "}<span className="app-leer-text">{d.vertraulich}</span></> : null}
        </>
      ),
    },
    { schluessel: "klassifikation", kopf: d.spalten.klassifikation, zelle: (z) => aufzaehlung(d.klassifikation, z.klassifikation) },
    {
      schluessel: "verknuepfungen",
      kopf: d.spalten.verknuepfungen,
      umbruch: "voll",
      zelle: (z) => (
        <ul className="app-liste-klein">
          {z.verknuepfungen.map((v) => (
            <li key={`${v.typ}${v.id}`}>
              {aufzaehlung(d.zielTyp, v.typ)}: {v.name ?? t.gemeinsam.keinWert}
            </li>
          ))}
        </ul>
      ),
    },
    { schluessel: "groesse", kopf: d.spalten.groesse, zahl: true, zelle: (z) => groesseText(z.groesse, sprache) },
    { schluessel: "hochgeladen", kopf: d.spalten.hochgeladen, zelle: (z) => <span className="app-zahl">{formatDatum(z.hochgeladenAm.slice(0, 10), sprache)}</span> },
  ];
  return (
    <div className="app-seite">
      <Seitenkopf titel={u.titel} meta={u.beschreibung} />
      <Werkzeugleiste aria-label={u.filter}>
        <Auswahl label={u.ziel} kompakt value={suche.typ ?? ""} onChange={(e) => waehle({ typ: (e.target.value || undefined) as ZielTyp | undefined })}>
          <option value="">{u.jedesZiel}</option>
          {ZIEL_TYPEN.map((z) => (
            <option key={z} value={z}>
              {aufzaehlung(d.zielTyp, z)}
            </option>
          ))}
        </Auswahl>
        <Auswahl label={u.fonds} kompakt value={suche.fondsId ?? ""} onChange={(e) => waehle({ fondsId: e.target.value || undefined })}>
          <option value="">{u.alleFonds}</option>
          {(fonds.data ?? [])
            .filter((f) => darf("betrachter", f.id, "dokumente"))
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
        </Auswahl>
        <Auswahl label={u.art} kompakt value={suche.art ?? ""} onChange={(e) => waehle({ art: (e.target.value || undefined) as Klassifikation | undefined })}>
          <option value="">{u.jedeArt}</option>
          {KLASSIFIKATIONEN.map((k) => (
            <option key={k} value={k}>
              {aufzaehlung(d.klassifikation, k)}
            </option>
          ))}
        </Auswahl>
      </Werkzeugleiste>
      {abfrage.error ? <FehlerHinweis fehler={abfrage.error} /> : null}
      {abfrage.isPending ? <Skelettzeilen anzahl={5} /> : <Tabelle karten beschriftung={u.tabelle} spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.id} leer={<Leer titel={d.keine} beschreibung={u.keineHilfe} filterZuruecksetzen={suche.typ || suche.fondsId || suche.art ? () => waehle({ typ: undefined, fondsId: undefined, art: undefined }) : undefined} />} />}
      {zeilen.length >= UEBERGREIFEND_GRENZE ? <p className="app-leer-text">{u.gekuerzt(UEBERGREIFEND_GRENZE)}</p> : null}
    </div>
  );
}
