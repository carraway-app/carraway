import { Link } from "@tanstack/react-router";
import { Abschnitt, Seitenkopf, Seitenraster } from "@carraway/ui";
import { useT } from "../i18n";
import { useKruemel } from "../komponenten/kontextLeiste";
import { useKontoLeiste } from "../komponenten/kontoLeiste";
import { hilfeEintraege } from "../komponenten/hilfeEintraege";

/** Hilfe im Kontomenü: Tastaturkürzel und die Hilfeseiten der Anwendung. */
export function HilfeSeite() {
  const t = useT();
  const h = t.onboarding.hilfeSeite;
  useKontoLeiste(t.onboarding.hilfeSeite.titel, "hilfe", hilfeEintraege(t));
  useKruemel([{ label: t.konto.beschriftung }, { label: h.titel }]);
  return (
    <div className="app-seite">
      <Seitenkopf meta={t.konto.beschriftung} titel={h.titel} />
      <Seitenraster>
      <Abschnitt titel={h.tastenTitel}>
        <dl className="app-fakten">
          {h.tasten.map(([taste, wirkung]) => (
            <div key={taste}>
              <dt>
                <kbd>{taste}</kbd>
              </dt>
              <dd>{wirkung}</dd>
            </div>
          ))}
        </dl>
      </Abschnitt>
      <Abschnitt titel={h.seitenTitel}>
        <ul className="app-liste-klein">
          <li>
            <Link to="/help/setup-list">{t.onboarding.hilfe.titel}</Link>
          </li>
        </ul>
      </Abschnitt>
      </Seitenraster>
    </div>
  );
}
