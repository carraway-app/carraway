import { Seitenkopf } from "@carraway/ui";
import { useT } from "../i18n";

/** Kurze Hilfe: Die Einrichtungsliste lässt sich über das Kontomenü wieder öffnen, auch nach „Schließen“. */
export function HilfeEinrichtungslisteSeite() {
  const h = useT().onboarding.hilfe;
  return (
    <div className="app-seite">
      <Seitenkopf titel={h.titel} />
      <p>{h.einleitung}</p>
      <h2 className="cw-t-untertitel">{h.schritteTitel}</h2>
      <ol>{h.schritte.map((s) => <li key={s}>{s}</li>)}</ol>
      <h2 className="cw-t-untertitel">{h.hinweisTitel}</h2>
      <ul>{h.hinweise.map((s) => <li key={s}>{s}</li>)}</ul>
    </div>
  );
}
