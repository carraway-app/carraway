import { Feld, InfoKnopf, type FeldProps } from "@carraway/ui";
import { useSprache } from "../i18n";
import { integrationsschluesselDe, integrationsschluesselEn, type BeschriebeneIntegration } from "../i18n/integrationsschluessel";

const texte = { de: integrationsschluesselDe, en: integrationsschluesselEn };

export function FehlendeSchluesselbeschreibung() {
  return <p role="status">{texte[useSprache()].fehlt}</p>;
}

export function Integrationsschluessel({ anbieter, name, ...feld }: Omit<FeldProps, "name" | "type" | "zusatz"> & { anbieter: BeschriebeneIntegration; name: string }) {
  const t = texte[useSprache()];
  const beschreibung = t.anbieter[anbieter];
  return (
    <Feld {...feld} className="app-integrationsschluessel" type="password" autoComplete="new-password" zusatz={
      <InfoKnopf label={t.titel(name)}>
        <dl className="app-schluesselbeschreibung">
          <div><dt>{t.rechte}</dt><dd>{beschreibung.rechte}</dd></div>
          <div><dt>{t.lesen}</dt><dd>{beschreibung.lesen}</dd></div>
          <div><dt>{t.schreiben}</dt><dd>{"senden" in beschreibung ? `${beschreibung.senden} ` : ""}{t.keineAenderungen}</dd></div>
          <div><dt>{t.erstellen}</dt><dd>{beschreibung.erstellen}</dd></div>
          <div><dt>{t.mindestrechte}</dt><dd>{beschreibung.mindestrechte}</dd></div>
        </dl>
      </InfoKnopf>
    } />
  );
}
