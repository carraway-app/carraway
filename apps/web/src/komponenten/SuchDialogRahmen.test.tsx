import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { alsRolle, rendereApp, spieleApi } from "../test/hilfen";

const importSteuerung = vi.hoisted(() => {
  let resolve = () => {};
  const promise = new Promise<void>((fertig) => { resolve = fertig; });
  return { promise, resolve };
});

vi.mock("./SuchDialog", async (original) => {
  await importSteuerung.promise;
  return original();
});

function halteLeerlaufAn() {
  const leerlauf = vi.fn<typeof window.requestIdleCallback>(() => 1);
  vi.stubGlobal("requestIdleCallback", leerlauf);
  vi.stubGlobal("cancelIdleCallback", vi.fn());
  return leerlauf;
}

describe("Start der globalen Suche", () => {
  it("fokussiert bei Cmd+K sofort das Eingabefeld und behält Eingaben beim Nachladen", async () => {
    halteLeerlaufAn();
    const api = spieleApi();
    const nutzer = userEvent.setup();
    rendereApp("/funds");
    await screen.findByRole("button", { name: /^Suchen/ });

    try {
      fireEvent.keyDown(document, { key: "k", metaKey: true });
      const dialog = within(screen.getByRole("dialog", { name: "Suche" }));
      const feld = dialog.getByRole<HTMLInputElement>("searchbox", { name: "Suchbegriff" });
      expect(document.activeElement).toBe(feld);
      expect(dialog.queryByRole("status")).toBeNull();
      await nutzer.keyboard("zu");
      expect(feld.value).toBe("zu");
      expect(api.anfragen("GET", "/api/v1/suche")).toHaveLength(0);

      importSteuerung.resolve();
      await dialog.findByRole("button", { name: "Zu den Unternehmen" });
      expect(dialog.getByRole("searchbox")).toBe(feld);
      expect(document.activeElement).toBe(feld);
      expect(feld.value).toBe("zu");
      await nutzer.keyboard("{Escape}");
      expect(screen.queryByRole("dialog", { name: "Suche" })).toBeNull();
    } finally {
      importSteuerung.resolve();
    }
  });

  it.each([true, false])("wärmt Suchdaten im Leerlauf vor (Leserecht für Kontakte: %s)", async (kontakteLesen) => {
    const leerlauf = halteLeerlaufAn();
    const api = kontakteLesen ? spieleApi() : spieleApi({ "/api/v1/me": alsRolle("betrachter", { bereiche: ["portfolio"] }) });
    rendereApp("/funds");
    await screen.findByRole("heading", { name: "Fonds", level: 1 });
    const ausloeser = screen.getByRole("button", { name: /^Suchen/ });
    expect(leerlauf).toHaveBeenCalled();
    expect(api.anfragen("GET", "/api/v1/crm/listen")).toHaveLength(0);
    leerlauf.mock.lastCall![0]({ didTimeout: false, timeRemaining: () => 20 });

    if (kontakteLesen) await waitFor(() => expect(api.anfragen("GET", "/api/v1/crm/listen")).toHaveLength(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.anfragen("GET", "/api/v1/suche")).toHaveLength(0);

    fireEvent.click(ausloeser);
    const dialog = within(screen.getByRole("dialog", { name: "Suche" }));
    await dialog.findByRole("button", { name: "Zur Fondsliste" });
    expect(api.anfragen("GET", "/api/v1/crm/listen")).toHaveLength(kontakteLesen ? 1 : 0);
    expect(api.anfragen("GET", "/api/v1/fonds")).toHaveLength(1);
  });
});
