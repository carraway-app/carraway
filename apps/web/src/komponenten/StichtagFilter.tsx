import { useNavigate, useSearch } from "@tanstack/react-router";
import { Button, Etikett, formatDatum } from "@carraway/ui";
import { useSprache, useT } from "../i18n";

/**
 * Stichtag aus der Adresse (Link von Quartal, Entscheidung 533) als Filter mit „Entfernen“, damit die Zahl der Zelle oder Summe nachvollziehbar bleibt.
 * Gilt für die Listen über alle Fonds und für die Seiten je Fonds (Issue #647). Ohne Stichtag in der Adresse zeigt der Filter nichts.
 */
export function StichtagFilter() {
  const t = useT();
  const sprache = useSprache();
  const navigate = useNavigate();
  const stichtag = useSearch({ strict: false, select: (s: { stichtag?: string }) => s.stichtag });
  if (!stichtag) return null;
  const u = t.tabs.uebergreifend;
  return (
    <span className="app-uebergreifend__stichtag">
      <Etikett>{u.stichtag(formatDatum(stichtag, sprache))}</Etikett>
      <Button variante="ruhig" groesse="s" onClick={() => void navigate({ to: ".", search: (s: Record<string, unknown>) => ({ ...s, stichtag: undefined }), replace: true })}>
        {u.stichtagEntfernen}
      </Button>
    </span>
  );
}
