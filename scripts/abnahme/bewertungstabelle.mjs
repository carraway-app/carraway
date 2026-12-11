import assert from "node:assert/strict";

const SCHLUSS = "Der letzte Absatz bleibt vollständig lesbar.";
const BEGRUENDUNG = [
  "Die Beteiligung hat ihre Finanzplanung für das laufende Geschäftsjahr aktualisiert.",
  "Der neue Wert berücksichtigt die aktualisierte Planung und die letzte Finanzierungsrunde.",
  SCHLUSS,
].join("\n\n");

/**
 * Reproduzierbare Bewertungsliste mit langen Begründungen, Ersetzung und Bogen. `url` ist die Akte im Ort Bewertung; die Beteiligung ergibt sich
 * aus dem Abruf der Bewertungen, den die Seite stellt (genau eine Position).
 */
export async function pruefeBewertungstabelle(page, url, pruefe) {
  const endpunkt = new RegExp(`^${url.origin.replace(/[.]/g, "\\.")}/api/v1/investments/([0-9a-f-]+)/valuations(?:\\?.*)?$`);
  const beteiligungen = new Set();
  const ich = await page.request.get(new URL("/api/v1/me", url).href);
  assert.ok(ich.ok());
  const { id: benutzerId } = await ich.json();
  const approvedAt = "2026-09-30T12:00:00Z";
  const bestand = (investmentId) => ({
    id: "00000000-0000-4000-8000-000000000001", investmentId, asOf: "2026-09-30",
    value: "12345678.90", method: "last_round", status: "approved", justification: BEGRUENDUNG,
    createdBy: benutzerId, recordedAt: approvedAt, approvedBy: benutzerId, approvedAt,
  });
  const entwurf = (investmentId) => ({
    ...bestand(investmentId), id: "00000000-0000-4000-8000-000000000002", value: "10123456.78", status: "draft",
    approvedBy: null, approvedAt: null, supersededValuationId: "00000000-0000-4000-8000-000000000001",
    valuationSheet: {
      policyVersion: 1, referenceId: "00000000-0000-4000-8000-000000000003",
      referenceValue: "10123456.78", discountPercent: 0, proposedValue: "10123456.78", answers: [], metrics: [], missing: [],
    },
  });
  const viewport = page.viewportSize();
  const vorherigesThema = await page.locator("html").getAttribute("data-theme");
  await page.route(endpunkt, (route) => {
    const [, investmentId] = endpunkt.exec(route.request().url());
    beteiligungen.add(investmentId);
    return route.fulfill({ json: { data: [entwurf(investmentId), bestand(investmentId)] } });
  });
  try {
    const antwort = await page.goto(url.href);
    assert.ok(antwort?.ok());
    const tabelle = page.getByRole("table", { name: "Bewertungen mit Status und Verlauf" });
    const zeilen = tabelle.locator("tbody tr");
    await zeilen.nth(1).waitFor();
    assert.equal(await zeilen.count(), 2);
    assert.equal(beteiligungen.size, 1, "Die Akte fragt die Bewertungen genau einer Beteiligung ab.");
    const erste = zeilen.first();
    assert.match(await erste.innerText(), /Ersetzt bei der Freigabe/);
    assert.match(await zeilen.nth(1).innerText(), /Freigegeben von/);
    await erste.getByText(SCHLUSS, { exact: true }).waitFor();
    await erste.getByRole("button", { name: /^Bewertungsbogen v1/ }).waitFor();
    await erste.getByRole("button", { name: /^Verwerfen:/ }).waitFor();
    await erste.getByRole("button", { name: /^Freigeben:/ }).waitFor();

    for (const breite of [1280, 1024]) {
      await page.setViewportSize({ width: breite, height: 900 });
      for (const thema of ["hell", "dunkel"]) {
        await page.locator("html").evaluate((html, wert) => { html.dataset.theme = wert; }, thema);
        await page.evaluate(() => document.fonts.ready);
        const messung = await tabelle.evaluate((table) => {
          const huelle = table.parentElement;
          const abgeschnitten = [...table.querySelectorAll("tbody td *")].filter((el) => {
            const stil = getComputedStyle(el);
            return (stil.overflowY === "hidden" || stil.overflowY === "clip") && el.scrollHeight > el.clientHeight + 1;
          }).map((el) => el.className || el.tagName);
          const ueberstehend = [...table.querySelectorAll("tbody td")].flatMap((zelle) => {
            const abschnitt = document.createRange();
            abschnitt.selectNodeContents(zelle);
            const { left, right, bottom } = zelle.getBoundingClientRect();
            return [...abschnitt.getClientRects()].some((r) =>
              r.left < left - 1 || r.right > right + 1 || r.bottom > bottom + 1,
            ) ? [zelle.cellIndex] : [];
          });
          return { abgeschnitten, ueberstehend, ueberbreite: huelle.scrollWidth - huelle.clientWidth };
        });
        const name = `bewertungstabelle-${breite}-${thema}`;
        assert.deepEqual(messung.abgeschnitten, [], `${name}: abgeschnittene Zellen`);
        assert.deepEqual(messung.ueberstehend, [], `${name}: Inhalt außerhalb der Zelle`);
        if (breite === 1280) assert.ok(messung.ueberbreite <= 1, `${name}: ${messung.ueberbreite} px waagerechtes Scrollen`);
        await pruefe(page, name);
      }
    }
  } finally {
    await page.unroute(endpunkt);
    await page.locator("html").evaluate((html, thema) => {
      if (thema === null) delete html.dataset.theme;
      else html.dataset.theme = thema;
    }, vorherigesThema);
    if (viewport) await page.setViewportSize(viewport);
  }
}
