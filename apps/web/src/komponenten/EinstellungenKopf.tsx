import type { ReactNode } from "react";
import { Seitenkopf, Tabs } from "@carraway/ui";
import { useT } from "../i18n";
import { useNavigate } from "@tanstack/react-router";
import { EINSTELLUNGEN_PFAD, einstellungenPfad, useEinstellungenReiter } from "./einstellungenReiter";
import { useKruemel } from "./kontextLeiste";

/**
 * Gemeinsamer Rahmen aller Reiter der persönlichen Einstellungen: Titel, Untertitel „Konto“ und Reiterleiste. Die Seiten der Reiter (Kern je unter
 * `/settings/<bereich>`, Erweiterungen mit eigener Seite wie „Excel“) verwenden alle diese Komponente, damit Höhe und Abstände beim Wechsel gleich
 * bleiben. Beschreibende Texte gehören in den jeweiligen Reiter unter die Leiste, nicht in den Kopf.
 *
 * `inhalte` liefert den Inhalt der Reiter dieser Seite, `children` den Inhalt des aktiven Reiters, wenn er nicht dort steht; `vorReitern` steht zwischen
 * Kopf und Leiste (z. B. die Meldung nach der Rückkehr von der Anbieterseite).
 */
export function EinstellungenKopf({
  aktiv,
  onWechsel,
  inhalte = {},
  vorReitern,
  children,
}: {
  aktiv: string;
  /** Ohne Angabe führt ein Reiter auf die Adresse seines Bereichs (`/settings/<bereich>` oder die Seite der Erweiterung). */
  onWechsel?: (id: string) => void;
  inhalte?: Partial<Record<string, () => ReactNode>>;
  vorReitern?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const navigate = useNavigate();
  const reiter = useEinstellungenReiter(t, inhalte);
  const wechsel = onWechsel ?? ((id: string) => void navigate({ to: einstellungenPfad(id) as never, search: {} as never }));
  // Krümel nach der Heimat im Konto: „Konto / Einstellungen / <Bereich>“.
  const aktiverReiter = reiter.find((r) => r.id === aktiv);
  useKruemel([
    { label: t.konto.beschriftung },
    { label: t.nav.einstellungen, ziel: { to: EINSTELLUNGEN_PFAD.benachrichtigungen, search: {} } },
    ...(typeof aktiverReiter?.label === "string" ? [{ label: aktiverReiter.label }] : []),
  ]);
  return (
    <div className="app-seite">
      <Seitenkopf meta={t.konto.beschriftung} titel={t.nav.einstellungen} />
      {vorReitern}
      <Tabs aria-label={t.tabs.bereiche} aktiv={aktiv} onWechsel={wechsel} tabs={reiter}>
        {children}
      </Tabs>
    </div>
  );
}
