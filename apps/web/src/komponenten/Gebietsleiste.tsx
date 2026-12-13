import { useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

export interface Gebiet {
  id: string;
  label: string;
  icon: ReactNode;
  aktiv: boolean;
  href: string;
  onClick: (e: MouseEvent<HTMLAnchorElement>) => void;
  onVorladen: () => void;
}

/**
 * Bereichsleiste (Entscheidung 554): eine schmale dunkle Spalte mit einem Zeichen je Fachgebiet links neben der Seitenleiste. Ein Eintrag führt auf
 * die erste sichtbare Seite des Fachgebiets; die Seitenleiste daneben zeigt dann dessen Gruppen. Pfeiltasten, Pos1 und Ende bewegen den Fokus in der
 * Leiste, Tab führt weiter. Der Name steht sofort als Hinweis bei Zeiger und Fokus (`Hinweisgeber`). Unten der Fuß (Einrichtung und Konto); die
 * Zeichen scrollen bei niedriger Fensterhöhe für sich, damit sie den Fuß nie überdecken.
 */
export function Gebietsleiste({ gebiete, label, fuss }: { gebiete: Gebiet[]; label: string; fuss?: ReactNode }) {
  const liste = useRef<HTMLUListElement>(null);
  const beiTaste = (e: KeyboardEvent<HTMLUListElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const links = [...(liste.current?.querySelectorAll<HTMLAnchorElement>("a") ?? [])];
    if (links.length === 0) return;
    const jetzt = links.indexOf(document.activeElement as HTMLAnchorElement);
    const ziel = e.key === "Home" ? 0 : e.key === "End" ? links.length - 1 : (jetzt + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length;
    e.preventDefault();
    links[ziel]?.focus();
  };
  return (
    <div className="app-gebiete">
      <nav className="app-gebiete__nav" aria-label={label}>
      <ul ref={liste} onKeyDown={beiTaste}>
        {gebiete.map((g) => (
          <li key={g.id}>
            <a
              className="app-gebiete__eintrag"
              href={g.href}
              onClick={g.onClick}
              onPointerEnter={g.onVorladen}
              onFocus={g.onVorladen}
              aria-current={g.aktiv ? "true" : undefined}
              aria-label={g.label}
              data-hinweis={g.label}
            >
              {g.icon}
            </a>
          </li>
        ))}
      </ul>
      </nav>
      {fuss ? <div className="app-gebiete__fuss">{fuss}</div> : null}
    </div>
  );
}
