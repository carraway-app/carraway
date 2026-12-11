import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BET_ID, FONDS_ID, ORG_A, fehler, ichDaten, rendereApp, spieleApi } from "../test/hilfen";

const huelle = vi.hoisted(() => {
  let freigeben = () => {};
  const laedt = new Promise<void>((fertig) => { freigeben = fertig; });
  return { laedt, freigeben, importBegonnen: vi.fn() };
});

vi.mock("../komponenten/AnwendungsHuelle", async (original) => {
  huelle.importBegonnen();
  await huelle.laedt;
  return original();
});

const ziel = `/investments/${BET_ID}?tab=financing`;
/** Die frühere Adresse der Beteiligung führt nach der Anmeldung in die Unternehmensakte, an dieselbe Stelle (Entscheidung 529). */
const ankunft = `/companies/${ORG_A}?fund=${FONDS_ID}&tab=financing`;

describe("Rückleitung nach der Anmeldung", () => {
  it.each(["Authenticator", "Wiederherstellungscode", "SSO mit zweitem Faktor"])(
    "zeigt über %s die ursprüngliche Beteiligung, auch wenn die Hülle nachlädt",
    async (weg) => {
      let angemeldet = false;
      const bestaetige = () => {
        angemeldet = true;
        return { koerper: { token: "sitzung" } };
      };
      spieleApi({
        "/api/v1/me": () => angemeldet ? { koerper: ichDaten } : fehler(401, "not_authenticated"),
        "POST /api/v1/auth/sign-in/email": { koerper: { twoFactorRedirect: true } },
        "POST /api/v1/auth/two-factor/verify-totp": bestaetige,
        "POST /api/v1/auth/two-factor/verify-backup-code": bestaetige,
      });
      // Der SSO-Rückruf hat bereits den ersten Faktor geprüft und leitet mit dem Rücksprungziel zur Code-Eingabe.
      const { router } = rendereApp(weg === "SSO mit zweitem Faktor" ? `/sign-in?twoFactor=true&next=${encodeURIComponent(ziel)}` : ziel);
      const nutzer = userEvent.setup();

      try {
        if (weg !== "SSO mit zweitem Faktor") {
          await nutzer.type(await screen.findByLabelText("E-Mail-Adresse"), "vera@beispiel.example");
          await nutzer.click(screen.getByRole("button", { name: "Weiter" }));
          await nutzer.type(await screen.findByLabelText("Passwort"), "Demo-Passwort-123");
          await nutzer.click(screen.getByRole("button", { name: "Anmelden" }));
        }
        await screen.findByRole("heading", { name: "Code eingeben" });

        if (weg === "Wiederherstellungscode") {
          await nutzer.click(screen.getByRole("button", { name: "Wiederherstellungscode verwenden" }));
          await nutzer.type(screen.getByLabelText("Wiederherstellungscode"), "demo-code-1");
          await nutzer.click(screen.getByRole("button", { name: "Bestätigen" }));
        } else {
          await nutzer.keyboard("123456");
        }

        if (weg === "Authenticator") {
          await waitFor(() => expect(huelle.importBegonnen).toHaveBeenCalled());
          expect(within(screen.getByRole("main")).getByRole("heading", { name: "Code eingeben" })).toBeTruthy();
          huelle.freigeben();
        }

        const ueberschrift = await screen.findByRole("heading", { name: "Alpha Energie", level: 1 });
        expect(ueberschrift.closest("main")).toBe(screen.getByRole("main"));
        expect(router.state.location.href).toBe(ankunft);
      } finally {
        huelle.freigeben();
      }
    },
  );
});
