import { useState, type ReactNode } from "react";
import { Auswahl, Button, Dialog } from "@carraway/ui";
import { useT } from "../i18n";

/**
 * Anlegen aus einer Liste über alle Fonds: Der erste Schritt fragt nach dem Fonds (nur Fonds, an denen die Person anlegen darf),
 * danach folgt derselbe Ablauf wie auf der Seite des Fonds.
 */
export function FondsZuerst({ titel, fonds, onSchliessen, children }: { titel: string; fonds: readonly { id: string; name: string }[]; onSchliessen: () => void; children: (fondsId: string) => ReactNode }) {
  const t = useT();
  const u = t.tabs.uebergreifend;
  const [wahl, setWahl] = useState(fonds.length === 1 ? fonds[0]!.id : "");
  const [bestaetigt, setBestaetigt] = useState<string | null>(null);
  if (bestaetigt) return children(bestaetigt);
  return (
    <Dialog
      titel={titel}
      onSchliessen={onSchliessen}
      aktionen={
        <>
          <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.abbrechen}</Button>
          <Button disabled={!wahl} onClick={() => setBestaetigt(wahl)}>{u.weiter}</Button>
        </>
      }
    >
      <Auswahl label={u.fonds} value={wahl} onChange={(e) => setWahl(e.target.value)}>
        <option value="">{u.fondsWaehlen}</option>
        {fonds.map((f) => (
          <option key={f.id} value={f.id}>{f.name}</option>
        ))}
      </Auswahl>
    </Dialog>
  );
}
