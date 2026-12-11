import { Abschnitt, Randnotiz, Seitenkopf, Seitenraster } from "@carraway/ui";
import { useT } from "../i18n";
import { useKruemel } from "../komponenten/kontextLeiste";

/** Kurze Hilfe: Die Einrichtungsliste lässt sich über das Kontomenü wieder öffnen, auch nach „Schließen“. */
export function HilfeEinrichtungslisteSeite() {
  const t = useT();
  const h = t.onboarding.hilfe;
  useKruemel([{ label: t.konto.beschriftung }, { label: t.onboarding.hilfeSeite.titel, ziel: { to: "/help" } }, { label: h.titel }], { label: t.nav.zurueck, ziel: { to: "/help" } });
  return (
    <div className="app-seite">
      <Seitenkopf titel={h.titel} />
      <Seitenraster>
        <Abschnitt titel={h.schritteTitel} rand={<Randnotiz>{h.einleitung}</Randnotiz>}>
          <ol>{h.schritte.map((s) => <li key={s}>{s}</li>)}</ol>
        </Abschnitt>
        <Abschnitt titel={h.hinweisTitel}>
          <ul>{h.hinweise.map((s) => <li key={s}>{s}</li>)}</ul>
        </Abschnitt>
      </Seitenraster>
    </div>
  );
}
