import { Link } from "@tanstack/react-router";
import { Seitenkopf } from "@carraway/ui";
import { useT } from "../i18n";

export function NichtGefunden() {
  const t = useT();
  return (
    <div className="app-seite">
      <Seitenkopf titel={t.fehler.seiteFehlt} />
      <section className="app-karte">
        <p>{t.fehler.seiteFehltBeschreibung}</p>
        <Link className="cw-button cw-button--sekundaer" to="/">{t.fehler.zurStartseite}</Link>
      </section>
    </div>
  );
}
