import { lazy, Suspense, useId, useRef, useState, type KeyboardEvent } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { Dialog, IconButton, MagnifyingGlassIcon, OHNE_PASSWORTMANAGER, XIcon, zeigeImScrollbereich } from "@carraway/ui";
import { ichAbfrage } from "../api/anmeldung";
import { useT } from "../i18n";
import { darf } from "../lib/rechte";
import { useEntprellt } from "./formular";
import type { SuchOrt } from "./SuchDialog";
import "./SuchDialog.css";

const ladeSuchDialog = () => import("./SuchDialog");
const SuchDialog = lazy(ladeSuchDialog);
const MAX_SUCHBEGRIFF = 100;

export function bereiteSuchDialogVor(queryClient: QueryClient, nutzerId: string) {
  void ladeSuchDialog().then(({ waermeSuchdatenVor }) => {
    // Beim Nachladen kann die Sitzung bereits beendet oder gewechselt worden sein.
    const ich = queryClient.getQueryData(ichAbfrage().queryKey);
    if (ich?.id === nutzerId) waermeSuchdatenVor(queryClient, darf(ich, "betrachter", null, "kontakte"));
  }).catch(() => {});
}

/** Der Eingabeknoten bleibt beim Nachladen der Treffer erhalten, ebenso Fokus und Eingabe. */
export function SuchDialogRahmen({ onSchliessen, orte }: { onSchliessen: () => void; orte: readonly SuchOrt[] }) {
  const t = useT();
  const [eingabe, setEingabe] = useState("");
  const q = useEntprellt(eingabe.trim(), 200);
  const feld = useRef<HTMLInputElement>(null);
  const liste = useRef<HTMLUListElement>(null);
  const hinweisId = useId();
  const aendereEingabe = (wert: string) => setEingabe(wert.slice(0, MAX_SUCHBEGRIFF));
  const trefferKnoepfe = () => Array.from(liste.current?.querySelectorAll<HTMLElement>("button.app-auswahlliste__knopf") ?? []);

  function fokussiereTreffer(treffer: HTMLElement | undefined) {
    if (!treffer || !liste.current) return;
    treffer.focus({ preventScroll: true });
    zeigeImScrollbereich(liste.current, treffer);
  }

  function beiEingabeTaste(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      fokussiereTreffer(trefferKnoepfe()[0]);
    } else if (e.key === "Enter") {
      e.preventDefault();
      trefferKnoepfe()[0]?.click();
    }
  }

  return (
    <Dialog titel={t.suche.titel} onSchliessen={onSchliessen} breit aktionen={<span className="app-suchpalette__hinweis" id={hinweisId}>{t.suche.hinweis}</span>}>
      <div className="app-suchpalette__eingabe">
        <MagnifyingGlassIcon />
        <input
          className="app-suchpalette__feld"
          ref={feld}
          type="search"
          aria-label={t.suche.feld}
          aria-describedby={hinweisId}
          placeholder={t.suche.eingabePlatzhalter}
          maxLength={MAX_SUCHBEGRIFF}
          {...OHNE_PASSWORTMANAGER}
          value={eingabe}
          onChange={(e) => aendereEingabe(e.target.value)}
          onKeyDown={beiEingabeTaste}
        />
      </div>
      <IconButton className="app-suchpalette__schliessen" variante="ruhig" icon={<XIcon />} aria-label={t.gemeinsam.schliessen} onClick={onSchliessen} />
      <Suspense fallback={null}>
        <SuchDialog {...{ onSchliessen, orte, eingabe, q, aendereEingabe, feld, liste, trefferKnoepfe, fokussiereTreffer }} />
      </Suspense>
    </Dialog>
  );
}
