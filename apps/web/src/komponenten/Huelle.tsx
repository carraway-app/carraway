import { Outlet, useRouterState } from "@tanstack/react-router";
import { createContext, useContext, lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { AUTH_SEITEN } from "../api/anmeldung";
import { alle } from "../erweiterung";

export const OhneNavigation = createContext(false);

const Seitentitel = lazy(() => import("./Seitentitel"));

const AuthHuelle = lazy(() => import("./AuthHuelle").then((m) => ({ default: m.AuthHuelle })));

let anwendungsHuelle: ComponentType | undefined;

/**
 * Der Rahmen der Anwendung (Seitenleiste, Navigation, Kopfzeile, Symbole) lädt als eigener Abschnitt, nicht mit dem Start: Anmelde- und Einrichtungsseiten brauchen ihn nicht.
 * Der Wächter der Wurzel lädt ihn nach der Sitzungsprüfung und wartet darauf, bevor etwas gezeichnet wird; so gibt es weder Aufblitzen noch Sprünge.
 */
export function ladeAnwendungsHuelle(): Promise<void> {
  return import("./AnwendungsHuelle").then((m) => {
    anwendungsHuelle = m.AnwendungsHuelle;
  });
}

/** Wurzel: Anmelde- und Einrichtungsseiten haben einen schlichten Rahmen, alles andere den der Anwendung. */
export function Huelle() {
  // Während der Zielpfad lädt, gehört der Rahmen noch zu der Route, die der Outlet zeichnet.
  // Die Adresse kann schon weiter sein, bevor der Wächter die Anwendungshülle geladen hat.
  const pfad = useRouterState({ select: (s) => s.matches.at(-1)?.pathname.replace(/\/$/, "") || "/" });
  const ohneHuelle = useRouterState({
    select: (s) => s.matches.some((match) => match.routeId === "/$") && !s.matches[0]?.context.mitHuelle,
  });
  // Ein Fenster innerhalb einer Seite (`OhneNavigation`) ändert den Titel im Browser-Tab nicht.
  const innen = useContext(OhneNavigation);
  if (innen) return <Outlet />;
  const mitTitel = (inhalt: ReactNode) => (
    <>
      <Suspense fallback={null}>
        <Seitentitel />
      </Suspense>
      {inhalt}
    </>
  );
  if (ohneHuelle || alle("arbeitsbereich").some(b => b.passt(pfad))) return mitTitel(<Outlet />);
  const Anwendung = anwendungsHuelle;
  // Die Weiche ins Portal braucht keinen Rahmen der Anwendung (der würde Fonds laden, die ein Investor-Benutzer nicht sehen darf).
  return mitTitel(AUTH_SEITEN.includes(pfad) || alle("einstiege").some((e) => e.passt(pfad)) ? <AuthHuelle /> : Anwendung ? <Anwendung /> : null);
}
