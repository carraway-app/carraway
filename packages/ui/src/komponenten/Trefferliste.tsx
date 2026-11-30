import { useLayoutEffect, useRef, type RefObject } from "react";
import { klassen } from "../hilfen";
import { CheckIcon } from "../icons";
import { useUiTexte } from "../sprache";
import { beobachtePopup, positionierePopup, zeigeImScrollbereich } from "../scrollen";

export interface Trefferoption {
  id: string;
  label: string;
  info?: string | undefined;
  exakt?: boolean;
  aktion?: boolean;
  wahl: () => void;
}

interface TrefferlisteProps {
  id: string;
  label: string;
  optionen: readonly Trefferoption[];
  aktiv?: number | undefined;
  /** Bei dauerhafter Liste bleibt die bestätigte Wahl markiert, auch wenn der Fokus weiterwandert. */
  gewaehlt?: string | null | undefined;
  laedt?: boolean | undefined;
  leerText?: string | undefined;
  sichtbar?: boolean;
  popupAnker?: RefObject<HTMLElement | null> | undefined;
}

export const trefferoptionId = (listeId: string, index: number) => `${listeId}-o${index}`;

/** Treffer einer Combobox. Der Fokus bleibt im Eingabefeld, auch beim Klick auf eine Option. */
export function Trefferliste({ id, label, optionen, aktiv, gewaehlt, laedt, leerText, sichtbar = true, popupAnker }: TrefferlisteProps) {
  const t = useUiTexte();
  const meldung = laedt ? t.laedt : leerText;
  const rahmen = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLUListElement>(null);
  const offen = sichtbar && (optionen.length > 0 || Boolean(meldung));
  const aktiveId = aktiv === undefined ? undefined : optionen[aktiv]?.id;

  useLayoutEffect(() => {
    const anker = popupAnker?.current;
    const popup = rahmen.current;
    if (!offen || !anker || !popup) return;
    return beobachtePopup(anker, popup, () => positionierePopup(anker, popup, { ankerbreite: true }));
  }, [offen, popupAnker]);

  useLayoutEffect(() => {
    if (!offen || aktiv === undefined || !liste.current) return;
    const zeile = liste.current.children[aktiv];
    if (zeile instanceof HTMLElement) zeigeImScrollbereich(liste.current, zeile);
  }, [offen, aktiv, aktiveId]);
  return (
    <div ref={rahmen} className={klassen("cw-trefferliste", popupAnker && "cw-trefferliste--popup")} hidden={!offen}>
      <div className="cw-trefferliste__titel" aria-hidden="true">{t.treffer}{optionen.length > 0 ? ` (${optionen.length})` : null}</div>
      <ul ref={liste} id={id} role="listbox" tabIndex={-1} aria-label={label} className="cw-trefferliste__liste" hidden={optionen.length === 0}>
        {optionen.map((o, i) => {
          const bestaetigt = gewaehlt === o.id;
          return (
            <li
              key={o.id}
              id={trefferoptionId(id, i)}
              role="option"
              aria-label={o.info ? `${o.label} ${o.info}` : o.label}
              aria-selected={gewaehlt === undefined ? i === aktiv : bestaetigt}
              data-aktiv={i === aktiv || undefined}
              data-exakt={o.exakt || undefined}
              data-aktion={o.aktion || undefined}
              data-gewaehlt={bestaetigt || undefined}
              className="cw-trefferliste__option"
              onMouseDown={(e) => e.preventDefault()}
              onClick={o.wahl}
            >
              <span className="cw-trefferliste__name" title={o.label}>{o.label}</span>
              {o.info ? <span className="cw-trefferliste__info" title={o.info}>{o.info}</span> : null}
              {bestaetigt ? <CheckIcon aria-hidden="true" className="cw-trefferliste__haken" /> : null}
            </li>
          );
        })}
      </ul>
      {meldung && (laedt || optionen.length === 0) ? <p className="cw-trefferliste__status" role="status">{meldung}</p> : null}
    </div>
  );
}
