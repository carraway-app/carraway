import { Link } from "@tanstack/react-router";
import { Seitenkopf } from "@carraway/ui";
import { ApiFehler } from "../api/client";
import { useT } from "../i18n";
import { useRechte } from "../lib/rechte";
import { hauptNavigation } from "./navigation";

/** Antwort der API auf eine fehlende Berechtigung (403 `forbidden`): Seiten zeigen dann diese Ansicht statt der Fehlermeldung. */
export const istKeinZugriff = (fehler: unknown): boolean => fehler instanceof ApiFehler && fehler.status === 403 && fehler.code === "forbidden";

/**
 * Ansicht „Kein Zugriff für Ihre Rolle“: der eine Baustein für jede Seite, die die Rolle nicht öffnen darf, ob der Router sie vor dem Laden
 * abweist (`verlangeBereich` in `router.tsx`) oder die API mit 403 antwortet (`Fehleransicht`). Sie erklärt es und führt zu dem, was die Rolle
 * öffnen kann: die Orte der Seitenleiste ohne Fonds, also genau die, die dieser Rolle angeboten werden.
 */
export function KeinZugriff() {
  const t = useT();
  const { ich } = useRechte();
  const orte = hauptNavigation(t, ich, null).flatMap((gruppe) => gruppe.items);
  return (
    <div className="app-seite">
      <Seitenkopf titel={t.fehler.keinZugriff} />
      <section className="app-karte">
        <p>{t.fehler.keinZugriffText}</p>
        {orte.length > 0 ? (
          <>
            <h2 className="cw-t-untertitel app-karte__titel">{t.fehler.keinZugriffOffen}</h2>
            <ul className="app-linkliste">
              {orte.map((ort) => (
                <li key={ort.id}>
                  <Link to={ort.ziel.to as never} {...(ort.ziel.params ? { params: ort.ziel.params as never } : {})} search={(ort.ziel.search ?? {}) as never}>{ort.label}</Link>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </div>
  );
}
