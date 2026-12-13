import type { AnyRouter } from "@tanstack/react-router";

/**
 * Router, die in diesem Test gebaut wurden. Ein Test endet oft, sobald die Adresse stimmt; der Router lädt dann noch Texte, Daten und schließt den Übergang
 * ab. Geschieht das erst nach dem Abbau der Testumgebung, wirft React dort „window is not defined“ (unbehandelte Ablehnung, der Lauf scheitert).
 */
const offen: AnyRouter[] = [];

export const merkeRouter = (router: AnyRouter) => {
  offen.push(router);
};

/** Wartet (höchstens `grenzeMs`), bis alle Router dieses Tests das Laden beendet haben, und vergisst sie dann. */
export async function warteBisRouterRuhen(grenzeMs = 3000) {
  const router = offen.splice(0);
  const ruht = () => router.every((r) => r.state.status === "idle" && !r.state.isLoading);
  const ende = Date.now() + grenzeMs;
  while (!ruht() && Date.now() < ende) await new Promise((fertig) => setTimeout(fertig, 10));
}
