import { Suspense, type ReactNode } from "react";
import { Seitenkopf, type IconKomponente } from "@carraway/ui";
import { useT } from "../i18n";
import { EINSTELLUNGEN_PFAD, einstellungenPfad, useEinstellungenReiter } from "./einstellungenReiter";
import { useKruemel } from "./kontextLeiste";
import { useKontoLeiste } from "./kontoLeiste";
import { Skelettzeilen } from "./Skelett";

/**
 * Gemeinsamer Rahmen aller Bereiche der persönlichen Einstellungen: Titel und Untertitel „Konto“. Gewechselt wird in der Seitenleiste (auf schmalen
 * Fenstern im Menü); jeder Bereich hat seine eigene Adresse. Die Seiten der Bereiche (Kern je unter `/settings/<bereich>`, Erweiterungen mit eigener
 * Seite wie „Excel“) verwenden alle diese Komponente, damit Höhe und Abstände beim Wechsel gleich bleiben.
 *
 * `inhalte` liefert den Inhalt der Bereiche dieser Seite, `children` den Inhalt des aktiven Bereichs, wenn er nicht dort steht; `vorInhalt` steht
 * zwischen Kopf und Inhalt (z. B. die Meldung nach der Rückkehr von der Anbieterseite).
 */
export function EinstellungenKopf({
  aktiv,
  inhalte = {},
  vorInhalt,
  children,
}: {
  aktiv: string;
  inhalte?: Partial<Record<string, () => ReactNode>>;
  vorInhalt?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const reiter = useEinstellungenReiter(t, inhalte);
  // Krümel nach der Heimat im Konto: „Konto / Einstellungen / <Bereich>“.
  const aktiverReiter = reiter.find((r) => r.id === aktiv);
  useKruemel([
    { label: t.konto.beschriftung },
    { label: t.nav.einstellungen, ziel: { to: EINSTELLUNGEN_PFAD.benachrichtigungen, search: {} } },
    ...(typeof aktiverReiter?.label === "string" ? [{ label: aktiverReiter.label }] : []),
  ]);
  useKontoLeiste(t.nav.einstellungen, aktiv, reiter.map((r) => ({ id: r.id, label: String(r.label), icon: r.icon as IconKomponente, pfad: einstellungenPfad(r.id) })));
  return (
    <div className="app-seite">
      <Seitenkopf meta={t.konto.beschriftung} titel={t.nav.einstellungen} />
      {vorInhalt}
      <div>
        <Suspense fallback={<Skelettzeilen />}>{aktiverReiter?.inhalt?.() ?? children}</Suspense>
      </div>
    </div>
  );
}
