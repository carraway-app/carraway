import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { alsSchmalesFenster, rendereApp, spieleApi } from "../test/hilfen";

const leiste = async () => within(await screen.findByRole("complementary", { name: "Seitenleiste" }));

describe("Seitenleiste in Einstellungen und Hilfe", () => {
  it("zeigt in den Einstellungen deren Bereiche statt der Fachgebiete", async () => {
    spieleApi();
    rendereApp("/settings/display");
    expect((await (await leiste()).findByRole("link", { name: "Sicherheit" })).getAttribute("href")).toBe("/settings/security");
    expect((await leiste()).getByRole("link", { name: "Darstellung" }).getAttribute("aria-current")).toBe("page");
    expect((await leiste()).queryByRole("link", { name: "Heute" })).toBeNull();
  });

  it("hält die Bereiche auf schmalen Fenstern im Menü erreichbar, ohne eigene Reiter auf der Seite", async () => {
    alsSchmalesFenster();
    spieleApi();
    const { router } = rendereApp("/settings/display");
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Menü öffnen" }));
    expect(screen.queryByRole("tablist", { name: "Bereiche" })).toBeNull();
    await nutzer.click(await screen.findByRole("link", { name: "Sicherheit" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings/security"));
  });

  it("behält beim Wechsel des Bereichs den Rückweg zur Ausgangsseite", async () => {
    spieleApi();
    rendereApp("/settings/display?back=%2Fcompanies");
    const nutzer = userEvent.setup();
    await nutzer.click(await (await leiste()).findByRole("link", { name: "Sicherheit" }));
    await waitFor(async () => expect((await leiste()).getByRole("link", { name: "Sicherheit" }).getAttribute("aria-current")).toBe("page"));
    expect((await leiste()).getByRole("link", { name: "Zurück" }).getAttribute("href")).toBe("/companies");
  });

  it("zeigt in der Hilfe deren Seiten", async () => {
    spieleApi();
    rendereApp("/help");
    expect((await (await leiste()).findByRole("link", { name: "Einrichtungsliste wieder öffnen" })).getAttribute("href")).toBe("/help/setup-list");
    expect((await leiste()).getByRole("link", { name: "Hilfe" }).getAttribute("aria-current")).toBe("page");
    expect((await leiste()).queryByRole("link", { name: "Heute" })).toBeNull();
  });
});
