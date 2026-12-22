import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { alsRolle, BET_ID, bewertungZeile, FONDS_ID, fehler, feldImStichtagMenue, fondsDaten, ORG_A, rendereApp, spieleApi, uebersichtDaten } from "../test/hilfen";

const url = `/funds/${FONDS_ID}`;
const ohneGeschuetztesLeerzeichen = (text: string | null) => (text ?? "").replace(/\s/g, " ");

describe("Portfolio", () => {
  it("zeigt Fondsname, Kennzahlen und Beteiligungen aus der API", async () => {
    const fetch = spieleApi();
    rendereApp(url);

    const titel = await screen.findByRole("heading", { level: 1, name: "Übersicht" });
    expect(within(titel.closest("header")!).getByRole("link", { name: "Beispielfonds I" })).toBeTruthy();
    const kennzahlen = screen.getByRole("region", { name: "Fondskennzahlen" });
    for (const titel of ["NAV", "TVPI", "DPI", "RVPI", "IRR"]) expect(within(kennzahlen).getByText(titel)).toBeTruthy();
    const text = ohneGeschuetztesLeerzeichen(kennzahlen.textContent);
    expect(text).toContain("25,8 Mio. €");
    expect(text).toContain("1,11x");
    expect(text).toContain("0,49x");
    expect(text).toContain("2,3 %"); // IRR kommt als Bruch 0.0229 und wird als Prozent gezeigt

    const tabelle = screen.getAllByRole("table")[0]!;
    const zeilen = within(tabelle).getAllByRole("row");
    expect(zeilen).toHaveLength(4); // Kopf plus drei Beteiligungen
    expect(within(tabelle).getByRole("link", { name: "Alpha Energie" }).getAttribute("href")).toBe(`/companies/${ORG_A}?fund=${FONDS_ID}&back=${encodeURIComponent(url)}`);
    expect(ohneGeschuetztesLeerzeichen(zeilen[1]!.textContent)).toContain("2.000.000 €");
    expect(zeilen[1]!.textContent).toContain("Wandeldarlehen");
    expect(zeilen[1]!.textContent).toContain("2,00x");
    expect(zeilen[3]!.textContent).toContain("Insolvent");

    expect((await feldImStichtagMenue()).value).toBe("2026-09-30");
    expect(screen.getByRole("banner", { name: "Kopfzeile" }).textContent).not.toContain("30.09.2026");
    expect(screen.getByRole("heading", { level: 2, name: "3 Beteiligungen" })).toBeTruthy();
    expect(await screen.findByText("Beispielfonds I", { selector: ".app-kontext__titel" })).toBeTruthy();
    // Fondsliste und Übersicht werden je einmal geholt, nicht mehrfach
    expect(fetch.mock.calls.filter(([u]) => String(u).includes("/overview"))).toHaveLength(1);
  });

  it("filtert nach Status und stellt beim Rückweg die Auswahl und Scrollposition wieder her", async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    vi.stubGlobal("scrollY", 700);
    spieleApi({
      [`/api/v1/fonds/${FONDS_ID}/uebersicht`]: { koerper: {
        ...uebersichtDaten,
        beteiligungen: uebersichtDaten.beteiligungen.map((z) => z.id === "b2" ? { ...z, status: "exit" } : z),
      } },
    });
    const { router } = rendereApp(url);
    const nutzer = userEvent.setup();
    const filter = within(await screen.findByRole("group", { name: "Beteiligungen nach Status filtern" }));
    expect(filter.getByRole("button", { name: "Alle (3)", pressed: true })).toBeTruthy();
    await nutzer.click(filter.getByRole("button", { name: "Exit (1)" }));
    expect(await screen.findByRole("link", { name: "Beta Medizin" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Alpha Energie" })).toBeNull();
    await nutzer.click(filter.getByRole("button", { name: "Insolvent (1)" }));
    expect(await screen.findByRole("link", { name: "Gamma Logistik" })).toBeTruthy();

    await nutzer.click(filter.getByRole("button", { name: "Aktiv (1)" }));
    const firma = await screen.findByRole("link", { name: "Alpha Energie" });
    expect(screen.queryByRole("link", { name: "Gamma Logistik" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Fondskennzahlen" })).getByText("Gesamter Fonds zum 30.09.2026")).toBeTruthy();
    const origin = router.state.location.href;
    expect(router.state.location.search).toMatchObject({ positionsstatus: "aktiv" });
    fireEvent.scroll(document);
    await nutzer.click(firma);
    const zurueck = await screen.findByRole("link", { name: "Zurück" });
    expect(zurueck.getAttribute("href")).toBe(origin);
    scrollTo.mockClear();
    await nutzer.click(zurueck);

    expect(await screen.findByRole("button", { name: "Aktiv (1)", pressed: true })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Beta Medizin" })).toBeNull();
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 700 })));
  });

  it("legt mit Portfolio-Rechten eine Beteiligung an und springt zum wirksamen Stichtag", async () => {
    const pfad = `/api/v1/funds/${FONDS_ID}`;
    const datum = "2026-10-07";
    const api = spieleApi({
      "/api/v1/me": alsRolle("bearbeiter", { bereiche: ["portfolio"], bereicheJeFonds: { [FONDS_ID]: { portfolio: "bearbeiter" } } }),
      [`${pfad}/investment-companies`]: ({ query }) => {
        expect(query.get("q")).toBe("Alpha");
        return { koerper: [{ id: ORG_A, name: "Alpha Energie", city: "Hamburg", investmentId: null }] };
      },
      [`POST ${pfad}/investments`]: { status: 201, koerper: { id: BET_ID, fundId: FONDS_ID, initialInvestment: datum } },
    });
    const app = rendereApp(url);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Beteiligung anlegen" }));
    const dialog = within(screen.getByRole("dialog", { name: "Beteiligung anlegen" }));
    expect((dialog.getByRole("combobox", { name: "Fonds" }) as HTMLSelectElement).value).toBe(FONDS_ID);
    const firma = dialog.getByRole("combobox", { name: "Beteiligungsunternehmen" });
    await nutzer.type(firma, "Alpha");
    await dialog.findByRole("option", { name: /Alpha Energie/ });
    await nutzer.keyboard("{Enter}");
    fireEvent.change(dialog.getByLabelText("Erstinvestment"), { target: { value: datum } });
    await nutzer.click(dialog.getByRole("button", { name: "Speichern" }));
    await waitFor(() => expect(app.router.state.location.search).toMatchObject({ hervorgehoben: BET_ID, stichtag: datum }));
    expect(api.anfragen("POST", `${pfad}/investments`)[0]?.koerper).toEqual({ organizationId: ORG_A, instrument: "direct_equity", initialInvestment: datum });
    expect(api.aufrufe.some((x) => x.pfad.startsWith("/api/v1/deals"))).toBe(false);
  });

  it("verweist bei der Auswahl eines bereits gehaltenen Unternehmens auf die Beteiligung", async () => {
    spieleApi({
      [`/api/v1/funds/${FONDS_ID}/investment-companies`]: { koerper: [{ id: ORG_A, name: "Alpha Energie", city: null, investmentId: BET_ID }] },
    });
    rendereApp(url);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: "Beteiligung anlegen" }));
    const dialog = within(screen.getByRole("dialog", { name: "Beteiligung anlegen" }));
    await nutzer.type(dialog.getByRole("combobox", { name: "Beteiligungsunternehmen" }), "Alpha");
    await nutzer.click(await dialog.findByRole("option", { name: /Alpha Energie/ }));
    expect(dialog.getByRole("link", { name: "Vorhandene Beteiligung öffnen" }).getAttribute("href")).toBe(`/companies/${ORG_A}?fund=${FONDS_ID}`);
    expect((dialog.getByRole("button", { name: "Speichern" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("bietet die Anlage mit reinen Leserechten nicht an", async () => {
    spieleApi({ "/api/v1/me": alsRolle("betrachter") });
    rendereApp(url);
    await screen.findByRole("heading", { name: "3 Beteiligungen" });
    expect(screen.queryByRole("button", { name: "Beteiligung anlegen" })).toBeNull();
  });

  it("zeigt den Portfoliowert auch bei fehlenden Bilanzsalden", async () => {
    spieleApi({ [`/api/v1/fonds/${FONDS_ID}/uebersicht`]: { koerper: {
      ...uebersichtDaten, kennzahlen: { ...uebersichtDaten.kennzahlen, nav: { wert: null, schritte: [] } },
    } } });
    rendereApp(url);
    const k = within(await screen.findByRole("region", { name: "Fondskennzahlen" }));
    expect(k.getByText("Salden fehlen")).toBeTruthy();
    expect(k.getByText("Portfoliowert")).toBeTruthy();
  });

  it("zeigt NAV und Beteiligungsbeträge in der Fondswährung", async () => {
    spieleApi({ "/api/v1/fonds": { koerper: { daten: fondsDaten.daten.map((fonds) => ({ ...fonds, waehrung: "USD" })) } } });
    rendereApp(url);
    const kennzahlen = await screen.findByRole("region", { name: "Fondskennzahlen" });
    expect(ohneGeschuetztesLeerzeichen(kennzahlen.textContent)).toContain("25,8 Mio. $");
    const tabelle = screen.getAllByRole("table")[0]!;
    expect(ohneGeschuetztesLeerzeichen(tabelle.textContent)).toContain("2.000.000 $");
  });

  it("sortiert nach Bewertung und Multiple, Zeilen ohne Wert bleiben am Ende", async () => {
    spieleApi();
    rendereApp(url);
    const nutzer = userEvent.setup();
    await screen.findByRole("table");
    const namen = () => within(screen.getAllByRole("table")[0]!).getAllByRole("row").slice(1).map((z) => within(z).getAllByRole("cell")[0]!.textContent);

    await nutzer.click(screen.getByRole("button", { name: "Nach Bewertung sortieren" }));
    expect(namen()).toEqual(["Beta Medizin", "Alpha Energie", "Gamma Logistik"]);
    await nutzer.click(screen.getByRole("button", { name: "Nach Bewertung sortieren" }));
    expect(namen()).toEqual(["Alpha Energie", "Beta Medizin", "Gamma Logistik"]);
    await nutzer.click(screen.getByRole("button", { name: "Nach Multiple sortieren" }));
    expect(namen()).toEqual(["Alpha Energie", "Beta Medizin", "Gamma Logistik"]);
    expect(screen.getByRole("columnheader", { name: /Multiple/ }).getAttribute("aria-sort")).toBe("descending");
  });

  it("wechselt die Sprache: Texte, Zahlenformat, <html lang> und localStorage", async () => {
    spieleApi();
    rendereApp(url);
    const nutzer = userEvent.setup();
    await screen.findByRole("heading", { level: 1 });
    expect(document.documentElement.lang).toBe("de");

    await nutzer.click(screen.getByRole("button", { name: /Kontomenü/ }));
    await nutzer.click(screen.getByRole("menuitemradio", { name: "English" }));

    expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem("carraway.sprache")).toBe("en");
    expect(screen.getByRole("region", { name: "Holdings" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeTruthy();
    const text = ohneGeschuetztesLeerzeichen(screen.getByRole("region", { name: "Fund performance" }).textContent);
    expect(text).toContain("€25.8m");
    expect(text).toContain("1.11x");
    expect(text).toContain("2.3%");
    expect((await feldImStichtagMenue("As at")).value).toBe("2026-09-30");
    expect(within(screen.getAllByRole("table")[0]!).getAllByRole("row")[1]!.textContent).toContain("Convertible loan");
  });

  it("übernimmt die gespeicherte Sprache beim Start", async () => {
    localStorage.setItem("carraway.sprache", "en");
    spieleApi();
    rendereApp(url);
    expect(await screen.findByRole("region", { name: "Holdings" })).toBeTruthy();
    expect(document.documentElement.lang).toBe("en");
  });

  it("öffnet die Herkunft mit den Rechenschritten, schließt mit Escape und gibt den Fokus zurück", async () => {
    spieleApi();
    rendereApp(url);
    const nutzer = userEvent.setup();
    const knopf = await screen.findByRole("button", { name: /^IRR /, description: "Herkunft von IRR anzeigen" });

    await nutzer.click(knopf);

    const dialog = await screen.findByRole("dialog", { name: "Herkunft von IRR" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const schritte = within(dialog).getAllByRole("listitem");
    expect(schritte).toHaveLength(2);
    expect(schritte[0]!.textContent).toContain("NAV als Endwert am 30.09.2026");
    expect(schritte[0]!.textContent).toContain("25.796.900");
    expect(schritte[1]!.textContent).toContain("IRR (XIRR, act/365)");
    expect(schritte[1]!.textContent).toContain("0,0229");
    // Fokus im Panel
    expect(dialog.contains(document.activeElement)).toBe(true);

    await nutzer.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(knopf);
  });

  it("öffnet NAV-Zeilen mit Centbeträgen und behält Datum und Wissensstand an allen Quellen", async () => {
    const stand = "2026-10-01T10:11:12.345678Z", stichtag = "2026-09-30";
    const fetch = spieleApi({
      [`/api/v1/fonds/${FONDS_ID}/uebersicht`]: { koerper: {
        ...uebersichtDaten, kennzahlen: { ...uebersichtDaten.kennzahlen, nav: { wert: "165.79", schritte: [
          { zeichen: "", bezeichnung: "Portfoliowert", wert: "12.34" },
          { zeichen: "+", bezeichnung: "Zielfonds", wert: "150" },
          { zeichen: "+", bezeichnung: "Bankguthaben laut Saldenliste", wert: "3.45" },
          { zeichen: "=", bezeichnung: "Fonds-NAV", wert: "165.79" },
        ] } },
      } },
      [`/api/v1/fonds/${FONDS_ID}/nav-einzelwerte`]: { koerper: {
        portfolio: [{ beteiligungId: BET_ID, bewertungId: "w1", datum: "2026-06-30", wert: "12.34", bezeichnung: "Beispielwert", nachweise: [{ dokumentId: "d1", dateiname: "Bewertung.pdf", seite: 3 }] }],
        zielfonds: [{ id: null, name: "Zielfonds", wert: "150.00" }],
        salden: [{ id: "s1", laufId: "l1", gruppe: "bank", konto: "1200", bezeichnung: "Bank", saldo: "3.45" }],
      } },
      [`/api/v1/beteiligungen/${BET_ID}/bewertungen`]: { koerper: { daten: [bewertungZeile("w1", "2026-06-30", "12.34", "freigegeben")] } },
    });
    rendereApp(`${url}?asOf=${stichtag}&knowledgeDate=${stand}`);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /^NAV /, description: "Herkunft von NAV anzeigen" }));
    const dialog = await screen.findByRole("dialog");
    const schalter = await within(dialog).findByText("Portfoliowert", { selector: "summary span" });
    await nutzer.click(schalter);
    await nutzer.click(within(dialog).getByText(/Zielfonds/, { selector: "summary span" }));
    expect(within(dialog).getByRole("cell", { name: "Zielfonds" })).toBeTruthy();
    expect(within(dialog).queryByRole("link", { name: "Zielfonds" })).toBeNull();
    await nutzer.click(within(dialog).getByText(/Bankguthaben laut/, { selector: "summary span" }));
    expect(ohneGeschuetztesLeerzeichen(dialog.textContent)).toContain("12,34 €");
    expect(dialog.textContent).toContain("30.06.2026");
    for (const [name, feld, wert] of [["Beispielwert", "valuationId", "w1"], [/Bewertung.pdf/, "page", "3"], ["1200 Bank", "runId", "l1"]] as const) {
      const href = within(dialog).getByRole("link", { name }).getAttribute("href")!;
      const link = new URL(href, "http://localhost");
      expect(link.searchParams.get(feld)).toBe(wert);
      expect(link.searchParams.get("asOf")).toBe(stichtag);
      expect(link.searchParams.get("knowledgeDate")).toBe(stand);
    }
    await nutzer.click(within(dialog).getByRole("link", { name: "Beispielwert" }));
    await screen.findByRole("heading", { name: "Bewertungen" });
    expect(await screen.findByRole("cell", { name: /12,34/ })).toBeTruthy();
    expect(fetch.anfragen("GET", `/api/v1/beteiligungen/${BET_ID}/bewertungen`).at(-1)?.query.get("stand")).toBe(stand);
    expect(fetch.anfragen("GET", `/api/v1/beteiligungen/${BET_ID}/bewertungen`).at(-1)?.query.get("bewertungId")).toBe("w1");
    expect(fetch.mock.calls.some(([u]) => String(u).includes("nav-components") && new URL(String(u)).searchParams.get("knowledgeDate") === stand)).toBe(true);
  });

  it("hält den Tabulator im Dialog", async () => {
    spieleApi();
    rendereApp(url);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /^NAV /, description: "Herkunft von NAV anzeigen" }));
    const dialog = await screen.findByRole("dialog");
    const schliessen = within(dialog).getByRole("button", { name: "Schließen" });
    expect(document.activeElement).toBe(schliessen);
    await nutzer.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await nutzer.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("zeigt die Herkunft auf Englisch mit übersetzten Rechenschritten", async () => {
    localStorage.setItem("carraway.sprache", "en");
    spieleApi();
    rendereApp(url);
    const nutzer = userEvent.setup();
    await nutzer.click(await screen.findByRole("button", { name: /^NAV /, description: "Show origin of NAV" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Fund NAV");
    expect(dialog.textContent).toContain("25,796,900");
  });

  it("legt den Stichtag in die URL und fragt die Übersicht dafür ab", async () => {
    const fetch = spieleApi();
    const { router } = rendereApp(url);
    await screen.findByRole("heading", { level: 1 });
    const nutzer = userEvent.setup();
    const feld = await feldImStichtagMenue();
    await nutzer.clear(feld);
    await nutzer.type(feld, "2026-06-30");
    expect(router.state.location.search).toEqual({ stichtag: "2026-06-30" });
    expect(fetch.mock.calls.some(([u]) => String(u).includes("asOf=2026-06-30"))).toBe(true);
  });

  it("zeigt einen übersetzten Fehler zum API-Code und fällt bei unbekannten Codes zurück", async () => {
    spieleApi({ [`/api/v1/fonds/${FONDS_ID}/uebersicht`]: { status: 404, koerper: { error: { code: "fund_not_found", message: "x" } } } });
    rendereApp(url);
    expect((await screen.findByRole("alert")).textContent).toContain("Der Fonds wurde nicht gefunden.");
  });

  it("verwendet für unbekannte Fehlercodes die allgemeine Meldung", async () => {
    spieleApi({ [`/api/v1/fonds/${FONDS_ID}/uebersicht`]: { status: 500, koerper: { error: { code: "NEUER_CODE", message: "x" } } } });
    rendereApp(url);
    expect((await screen.findByRole("alert")).textContent).toContain("Es ist ein unbekannter Fehler aufgetreten.");
  });

  it("die Startseite führt ohne eigene Wahl auf Heute (Entscheidung 532)", async () => {
    spieleApi();
    const { router } = rendereApp("/");
    expect(await screen.findByRole("heading", { level: 1, name: "Heute" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/today");
  });
});

describe("Snapshot und Wissensstand", () => {
  const uebersichtUrl = `/api/v1/fonds/${FONDS_ID}/uebersicht`;
  const veraltet = { ...uebersichtDaten, snapshot: { berechnetAm: "2026-11-20T09:00:00.000Z", veraltet: true } };
  const frisch = { ...uebersichtDaten, snapshot: { berechnetAm: "2026-11-20T09:05:00.000Z", veraltet: false } };

  it("zeigt, wann der Snapshot berechnet wurde, und bietet nichts an, solange er aktuell ist", async () => {
    spieleApi();
    rendereApp(url);
    expect((await screen.findByText(/Berechnet am 20\.11\.2026, \d{2}:\d{2}\./)).textContent).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Neu berechnen" })).toBeNull();
  });

  it("meldet veraltete Zahlen, fordert die Neuberechnung an und lädt danach neu", async () => {
    let angefordert = false;
    const api = spieleApi({
      [uebersichtUrl]: () => ({ koerper: angefordert ? frisch : veraltet }),
      [`POST /api/v1/fonds/${FONDS_ID}/neuberechnen`]: () => {
        angefordert = true;
        return { status: 202, koerper: { angefordert: true, fondsId: FONDS_ID, stichtag: "2026-09-30" } };
      },
    });
    rendereApp(url);
    const nutzer = userEvent.setup();
    const hinweis = await screen.findByText("Die gespeicherten Zahlen sind veraltet.");
    expect(hinweis.closest("[role=status]")?.textContent).toContain("Seit der Berechnung wurden neue Daten erfasst.");

    await nutzer.click(screen.getByRole("button", { name: "Neu berechnen" }));

    // Stichtag des gezeigten Stands geht mit; während der Worker rechnet, ist der Knopf gesperrt
    const post = api.anfragen("POST", `/api/v1/fonds/${FONDS_ID}/neuberechnen`);
    expect(post).toHaveLength(1);
    expect(post[0]!.query.get("stichtag")).toBe("2026-09-30");
    const beschaeftigt = await screen.findByRole("button", { name: "Wird neu berechnet" });
    expect(beschaeftigt.getAttribute("aria-disabled")).toBe("true");
    expect(beschaeftigt.getAttribute("aria-busy")).toBe("true");
    // ein zweiter Klick fordert nicht erneut an (Entscheidung 564)
    await nutzer.click(beschaeftigt);
    expect(api.anfragen("POST", `/api/v1/fonds/${FONDS_ID}/neuberechnen`)).toHaveLength(1);
    // Die Seite fragt nach, bis sich `berechnetAm` ändert
    await waitFor(() => expect(screen.queryByText("Die gespeicherten Zahlen sind veraltet.")).toBeNull(), { timeout: 4000 });
    expect(screen.getByText(/Berechnet am 20\.11\.2026, \d{2}:\d{2}\./)).toBeTruthy();
    expect(api.anfragen("GET", uebersichtUrl).length).toBeGreaterThanOrEqual(2);
    // danach wird nicht weiter nachgefragt
    const anzahl = api.anfragen("GET", uebersichtUrl).length;
    await new Promise((r) => setTimeout(r, 1500));
    expect(api.anfragen("GET", uebersichtUrl)).toHaveLength(anzahl);
  });

  it("übersetzt die Meldung zu einem Stichtag ohne Snapshot", async () => {
    spieleApi({
      [uebersichtUrl]: { koerper: veraltet },
      [`POST /api/v1/fonds/${FONDS_ID}/neuberechnen`]: () =>
        fehler(400, "invalid_input", { felder: [{ feld: "stichtag", code: "as_of_not_stored", meldung: "x" }] }),
    });
    rendereApp(url);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Neu berechnen" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Für diesen Stichtag wird kein Snapshot gespeichert");
  });

  it("zeigt auf Englisch Hinweis und Knopf", async () => {
    localStorage.setItem("carraway.sprache", "en");
    spieleApi({ [uebersichtUrl]: { koerper: veraltet } });
    rendereApp(url);
    expect(await screen.findByText("The stored figures are out of date.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Recalculate" })).toBeTruthy();
    expect(screen.getByText(/Calculated on 20\/11\/2026, \d{2}:\d{2}\./)).toBeTruthy();
  });

  it("sagt bei einem Stichtag ohne gespeicherten Snapshot, dass live gerechnet wird", async () => {
    spieleApi({ [uebersichtUrl]: { koerper: { ...uebersichtDaten, snapshot: null } } });
    rendereApp(url);
    expect(await screen.findByText("Live gerechnet, für diesen Stichtag gibt es keinen gespeicherten Snapshot.")).toBeTruthy();
  });

  it("reicht den Wissensstand als UTC-Zeitpunkt an die API weiter und erklärt ihn", async () => {
    const api = spieleApi();
    const { router } = rendereApp(url);
    await screen.findByRole("heading", { level: 1 });
    // Der Wissensstand steht im Stichtag-Menü des Kopfs, nach dem Stichtag, mit Erklärung am Feld.
    expect(screen.queryByLabelText("Wissensstand", { selector: "input" })).toBeNull();
    const feld = await feldImStichtagMenue("Wissensstand");
    expect(screen.getByText(/nur was bis zum Ende dieses Tages eingetragen war/)).toBeTruthy();
    const felder = screen.getAllByLabelText(/^(Stichtag|Wissensstand)$/, { selector: "input" });
    expect(felder.map((f) => f.getAttribute("type"))).toEqual(["date", "date"]);
    expect(felder.indexOf(feld)).toBe(1);

    fireEvent.change(feld, { target: { value: "2026-06-30" } });

    // Nur ein Datum: gemeint ist das Ende dieses Tages in Europe/Berlin, URL und API tragen den Zeitpunkt in UTC
    const erwartet = "2026-06-30T21:59:59.999999Z";
    expect(router.state.location.search).toEqual({ stand: erwartet });
    await waitFor(() => expect(api.anfragen("GET", uebersichtUrl).some((a) => a.query.get("stand") === erwartet)).toBe(true));
    expect(await screen.findByText(/Live gerechnet mit dem Wissensstand/)).toBeTruthy();
    // Beteiligungen führen mit demselben Wissensstand weiter
    const link = screen.getByRole("link", { name: "Alpha Energie" });
    expect(new URL(link.getAttribute("href")!, "http://x").searchParams.get("knowledgeDate")).toBe(erwartet);

    await userEvent.setup().click(screen.getByRole("button", { name: "Aktueller Stand" }));
    expect(router.state.location.search).toEqual({});
  });

  it("liest Wissensstand und Stichtag aus der URL, auch wenn das Plus im Versatz als Leerzeichen ankommt", async () => {
    const api = spieleApi();
    rendereApp(`${url}?asOf=2026-06-30&knowledgeDate=2026-06-30T12:00:00 02:00`);
    await screen.findByRole("heading", { level: 1 });
    const anfrage = api.anfragen("GET", uebersichtUrl)[0]!;
    expect(anfrage.query.get("stichtag")).toBe("2026-06-30");
    expect(anfrage.query.get("stand")).toBe("2026-06-30T10:00:00Z");
    expect(anfrage.query.get("stand")).not.toContain(" ");
  });

  it("verwirft einen ungültigen Wissensstand in der URL", async () => {
    const api = spieleApi();
    rendereApp(`${url}?knowledgeDate=gestern`);
    await screen.findByRole("heading", { level: 1 });
    expect(api.anfragen("GET", uebersichtUrl)[0]!.query.has("stand")).toBe(false);
  });
});
