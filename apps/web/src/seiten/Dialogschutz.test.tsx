import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BET_ID, FONDS_ID, rendereApp, spieleApi, waehleAktion } from "../test/hilfen";

type Nutzer = ReturnType<typeof userEvent.setup>;

/** Die fünf Dialoge, in denen verlorene Eingaben am meisten Arbeit kosten. */
const dialoge: [string, string, (nutzer: Nutzer) => Promise<void>, RegExp][] = [
  ["Kapitalabruf", `/funds/${FONDS_ID}/capital`, async (n) => n.click(await screen.findByRole("button", { name: "Kapitalabruf anlegen" })), /Betrag/],
  ["Neuer Deal", "/dealflow", async (n) => n.click(await screen.findByRole("button", { name: "Neuer Deal" })), /Titel des Deals/],
  ["Neues Unternehmen", "/contacts", async (n) => n.click(await screen.findByRole("button", { name: "Neues Unternehmen" })), /^Name/],
  ["Neue Buchung", `/funds/${FONDS_ID}/journal`, async (n) => n.click(await screen.findByRole("button", { name: "Neue Buchung" })), /Betrag/],
  ["Vorgang erfassen", `/investments/${BET_ID}`, async (n) => waehleAktion(n, "Vorgang erfassen"), /Betrag/],
];

describe.each(dialoge)("Dialogschutz: %s", (_, url, oeffne, feldName) => {
  async function start() {
    spieleApi();
    rendereApp(url);
    const nutzer = userEvent.setup();
    await oeffne(nutzer);
    const dialog = await screen.findByRole("dialog");
    return { nutzer, dialog };
  }

  it("schließt unverändert sofort", async () => {
    const { nutzer, dialog } = await start();
    await nutzer.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("fragt nach einer Eingabe nach", async () => {
    const { nutzer, dialog } = await start();
    const feld = (await within(dialog).findAllByLabelText(feldName))[0] as HTMLInputElement;
    await nutzer.type(feld, "12");
    await nutzer.keyboard("{Escape}");
    await nutzer.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Weiter bearbeiten" }));
    expect(feld.value).not.toBe("");
    await nutzer.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
    await nutzer.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Verwerfen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
