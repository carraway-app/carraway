import { useId, type HTMLAttributes, type MouseEventHandler, type ReactNode } from "react";
import { klassen } from "../hilfen";
import { CaretDownIcon } from "../icons";
import { useUiTexte } from "../sprache";

export interface NavEintrag {
  id: string;
  href: string;
  label: string;
  /** Zeichen vor dem Namen (ein `<…Icon />` aus dem Zeichenmodul). */
  icon?: ReactNode;
  aktiv?: boolean;
  /** Anzahl hinter dem Namen (zum Beispiel Dokumente); im schmalen Modus ausgeblendet. */
  zaehler?: number | undefined;
  /** Stand als Punkt hinter dem Namen (offen, Warnung, kritisch); `label` nennt ihn für Screenreader und als Tooltip. */
  status?: NavStatus | undefined;
  /** Tastenfolge zum Eintrag (zum Beispiel „G T“): als `aria-keyshortcuts`, im Tooltip und bei Zeiger oder Fokus sichtbar. */
  taste?: string | undefined;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  /** Wird beim Überfahren und bei Fokus aufgerufen, z. B. um die Zielseite vorzuladen. */
  onVorladen?: () => void;
}

export interface NavStatus {
  art: "offen" | "warnung" | "kritisch";
  label: string;
}

export interface NavGruppe {
  id: string;
  label: string;
  items: NavEintrag[];
}

export interface NavLeisteProps extends Omit<HTMLAttributes<HTMLElement>, "children"> {
  gruppen: NavGruppe[];
  /** Ids der eingeklappten Gruppen. Eine eingeklappte Gruppe zeigt nur noch den aktiven Eintrag. */
  eingeklappt?: string[];
  onGruppe?: (id: string, eingeklappt: boolean) => void;
  /** Schmale Leiste: nur Zeichen, Namen als Tooltip (title) und für Screenreader. */
  schmal?: boolean;
  /** Lange Namen in der breiten Leiste umbrechen. */
  zeilenumbruch?: boolean;
}

/** Gruppierte Navigation mit einklappbaren Gruppen und Zeichen; Gruppen ohne Namen zeigen ihre Einträge ohne Kopf. */
export function NavLeiste({ gruppen, eingeklappt = [], onGruppe, schmal, zeilenumbruch, className, onKeyDown, "aria-label": ariaLabel, ...rest }: NavLeisteProps) {
  const t = useUiTexte();
  const basis = useId();
  return (
    <nav
      className={klassen("cw-nav", schmal && "cw-nav--schmal", zeilenumbruch && "cw-nav--mehrzeilig", className)}
      aria-label={ariaLabel ?? t.hauptnavigation}
      {...rest}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
        const elemente = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("a[href], button"));
        const aktuell = elemente.indexOf(e.target as HTMLElement);
        if (aktuell < 0) return;
        const zuletzt = elemente.length - 1;
        const ziel = { ArrowUp: aktuell === 0 ? zuletzt : aktuell - 1, ArrowDown: aktuell === zuletzt ? 0 : aktuell + 1, Home: 0, End: zuletzt }[e.key]!;
        e.preventDefault();
        elemente[ziel]?.focus();
      }}
    >
      {gruppen.map((g) => {
        const zu = !schmal && Boolean(g.label) && eingeklappt.includes(g.id);
        const listeId = `${basis}-${g.id}`;
        // Eine eingeklappte Gruppe zeigt den aktiven Eintrag weiter, damit die Orientierung bleibt.
        const sichtbar = zu ? g.items.filter((i) => i.aktiv) : g.items;
        return (
          <div key={g.id} className="cw-nav__gruppe">
            {g.label && !schmal ? (
              <button type="button" className="cw-nav__gruppenkopf" aria-expanded={!zu} aria-controls={listeId} onClick={() => onGruppe?.(g.id, !zu)}>
                <CaretDownIcon aria-hidden="true" />
                {g.label}
              </button>
            ) : null}
            <ul id={listeId} className="cw-nav__liste">
              {sichtbar.map((i) => (
                <li key={i.id}>
                  <a
                    className="cw-nav__eintrag"
                    href={i.href}
                    aria-current={i.aktiv ? "page" : undefined}
                    title={schmal ? (i.taste ? `${i.label} (${i.taste})` : i.label) : i.taste ? `${i.label} (${i.taste})` : undefined}
                    aria-keyshortcuts={i.taste ? i.taste.toLowerCase() : undefined}
                    onClick={i.onClick}
                    onPointerEnter={i.onVorladen}
                    onFocus={i.onVorladen}
                  >
                    {i.icon}
                    <span className="cw-nav__text">{i.label}</span>
                    {i.status ? <span className={`cw-nav__status cw-nav__status--${i.status.art}`} title={i.status.label}><span className="cw-nur-lesen">, {i.status.label}</span></span> : null}
                    {i.zaehler !== undefined && !schmal ? <span className="cw-nav__zaehler">{i.zaehler}</span> : null}
                    {i.taste && !schmal && i.zaehler === undefined ? <kbd className="cw-nav__taste" aria-hidden="true">{i.taste}</kbd> : null}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
