import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ladeSeitentexte } from "../i18n";
import { Massenleiste } from "./crm/Massenleiste";

describe("Massenleiste", () => {
  it("fragt nach, bevor eine Wahl ohne Formular verworfen wird", async () => {
    // Die Leiste sitzt auf den Listen von Dealflow und Kontakte; dort stehen ihre Texte mit der Seite bereit.
    await ladeSeitentexte("/dealflow");
    const onAktion = vi.fn(async () => undefined);
    render(<Massenleiste objekt="deal" anzahl={2} felder={[]} listen={[]} inListe={false} darfSchreiben laeuft={false} ergebnis={null} onAktion={onAktion} onEntfernen={async () => undefined} onLeeren={() => undefined} />);
    const nutzer = userEvent.setup();
    await nutzer.click(screen.getByRole("button", { name: "Phase ändern" }));
    await nutzer.selectOptions(screen.getByRole("combobox"), "due_diligence");
    await nutzer.click(screen.getByRole("button", { name: "Abbrechen" }));
    expect(await screen.findByRole("alertdialog", { name: "Eingaben verwerfen?" })).toBeTruthy();
    expect(onAktion).not.toHaveBeenCalled();
  });
});
