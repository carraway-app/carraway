import { getRouteApi } from "@tanstack/react-router";
import { Seitenkopf } from "@carraway/ui";
import { useT } from "../i18n";
import { BereichsLeiste, mitZielen } from "../komponenten/BereichsLeiste";
import { DATENSPRACHE } from "../lib/datensprache";
import { ExternerLink } from "../komponenten/ExternerLink";
import { aktiverEintrag } from "../lib/tabs";
import { useFirmenakte } from "../komponenten/akte/firmenakte";

const route = getRouteApi("/organizations/$id");

/** Seite einer Organisation (Bereich Kontakte) mit den Abschnitten aus `komponenten/akte/firmenakte.tsx`. */
export function OrganisationSeite() {
  const t = useT();
  const { id } = route.useParams();
  const suche = route.useSearch();
  const { o, eintraege, attribute, aktionen, mehr, hinweise, dialoge, etikett, gepflegt } = useFirmenakte(id, suche.hervorgehoben);
  const aktiv = aktiverEintrag(suche, eintraege)?.id ?? "";
  const gruppenNamen: Record<string, string> = { unternehmen: t.crm.verzeichnisUnternehmen, engagement: t.crm.verzeichnisEngagement, kapital: t.crm.verzeichnisKapital, zusammenarbeit: t.crm.verzeichnisZusammenarbeit, ablage: t.crm.verzeichnisAblage };
  // Die Attribute sind ein Abschnitt des ersten Bereichs, keine dauerhafte dritte Spalte.
  const gruppen = Object.keys(gruppenNamen).map((g) => ({
    id: g,
    label: gruppenNamen[g],
    eintraege: eintraege
      .filter((e) => e.gruppe === g)
      .map(({ gruppe: _g, tab: _t, unter: _u, ...e }) => (e.id === eintraege[0]?.id ? { ...e, inhalt: () => <>{e.inhalt()}{attribute}</> } : e)),
  }));

  return (
    <div className="app-seite">
      {gepflegt}
      <Seitenkopf
        meta={
          <>
            {etikett}
            {o.website ? (
              <>
                {" · "}
                <ExternerLink url={o.website} kurz />
              </>
            ) : null}
          </>
        }
        titel={o.name}
        titelSprache={DATENSPRACHE}
        aktionen={aktionen}
        mehr={mehr}
      />

      {hinweise}

      <BereichsLeiste
        aria-label={t.tabs.bereiche}
        aktiv={aktiv}
        zurueck={{ label: t.nav.kontakte, ziel: { to: "/contacts" } }}
        kopf={{ titel: o.name, titelSprache: DATENSPRACHE, untertitel: etikett || undefined }}
        pfad={[{ label: t.nav.gruppen.beziehungen }, { label: t.nav.kontakte, ziel: { to: "/contacts" } }, { label: o.name }]}
        gruppen={mitZielen(gruppen, eintraege, { to: "/organizations/$id", params: { id: o.id } })}
      />

      {dialoge}
    </div>
  );
}
