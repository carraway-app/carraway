import assert from "node:assert/strict";

// Echte Schriftmaße und sichtbare Spalten lassen sich in jsdom nicht prüfen.
export async function pruefeTabellenlayout(page, fondsId, oeffne) {
  const vorher = page.viewportSize();
  try {
    for (const width of [1512, 1024, 390, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await oeffne(page, `/funds/${fondsId}/journal`, `journal-${width}`);
      await page.locator(".app-journal__unternehmen a").first().waitFor();
      const journal = await page.evaluate(async () => {
        await document.fonts.ready;
        const felder = [...document.querySelectorAll(".app-journal-filter :is(input[type=date],select)")];
        const unten = felder.map((e) => Math.round(e.getBoundingClientRect().bottom));
        const firma = document.querySelector(".app-journal__unternehmen a");
        // Den gemeldeten Umbruch unabhängig von den Namen im Demobestand nachstellen.
        firma.textContent = "Beispielunternehmen A";
        const betrag = document.querySelector(".app-journal__betrag");
        return {
          unten,
          zeilen: Math.round(firma.scrollHeight / parseFloat(getComputedStyle(firma).lineHeight)),
          firmaPasst: firma.scrollWidth <= firma.clientWidth + 1,
          firmaVerdeckt: firma.getBoundingClientRect().left >= firma.closest('[role="row"]').lastElementChild.getBoundingClientRect().left - 1,
          betragFrei: betrag.getBoundingClientRect().right <= betrag.parentElement.lastElementChild.getBoundingClientRect().left,
          geldPasst: [...document.querySelectorAll(".app-journal__betrag, .app-journal__kasse span")].every((e) => e.scrollWidth <= e.clientWidth + 1),
          seitePasst: document.documentElement.scrollWidth <= innerWidth,
        };
      });
      assert.equal(journal.unten.length, 4);
      assert.equal(new Set(journal.unten).size, width >= 1024 ? 1 : 2, `Filter bei ${width}: ${journal.unten}`);
      assert.equal(journal.zeilen, 1, `Firmenname bei ${width}`);
      assert.ok(journal.firmaPasst && journal.geldPasst && journal.seitePasst, JSON.stringify(journal));
      if (width <= 390) assert.ok(journal.betragFrei && journal.firmaVerdeckt, `Der sichtbare Teil muss nach dem Betrag enden bei ${width}`);

      if (width === 1512) {
        await oeffne(page, `/funds/${fondsId}/journal?from=2026-02-02&to=2026-01-01`, "journal-datumsfehler");
        await page.locator(".app-journal-filter .cw-feld__hilfe").waitFor();
        const kanten = await page.locator(".app-journal-filter :is(input[type=date],select)").evaluateAll((felder) =>
          felder.map((e) => Math.round(e.getBoundingClientRect().bottom)));
        assert.equal(new Set(kanten).size, 1, "Die Fehlermeldung verschiebt andere Filter");
      }

      await oeffne(page, `/funds/${fondsId}/metrics`, `kennzahlen-${width}`);
      const tabelle = page.locator(".app-kennzahlen-uebersicht");
      await tabelle.locator("tbody tr").first().waitFor();
      const messung = await tabelle.evaluate(async (table) => {
        await document.fonts.ready;
        const elemente = [...table.querySelectorAll("thead .cw-zahl, tbody .cw-button, .app-tabellenfirma")];
        const umbruch = elemente.filter((e) => {
          const r = document.createRange();
          r.selectNodeContents(e);
          return r.getBoundingClientRect().height > parseFloat(getComputedStyle(e).fontSize) * 1.6;
        });
        return {
          kopfreihen: document.querySelectorAll(".cw-kennzahlen").length,
          knoepfe: table.querySelectorAll("tbody .cw-button").length,
          umbruch: umbruch.map((e) => e.innerText),
          seitePasst: document.documentElement.scrollWidth <= innerWidth,
        };
      });
      assert.equal(messung.kopfreihen, 0, "Die Kennzahlenreihe steht nur auf der Fondsübersicht (Entscheidung 581)");
      assert.ok(messung.knoepfe > 0 && messung.seitePasst, JSON.stringify(messung));
      assert.deepEqual(messung.umbruch, [], `Umbruch bei ${width}`);

      await oeffne(page, `/funds/${fondsId}`, `fondskennzahlen-${width}`);
      const kopf = page.locator(".cw-kennzahlen").first();
      await kopf.locator(".cw-kennzahl").first().waitFor();
      const reihen = await kopf.evaluate(async (element) => {
        await document.fonts.ready;
        const anzahl = {};
        for (const k of element.querySelectorAll(":scope > .cw-kennzahl")) anzahl[k.offsetTop] = (anzahl[k.offsetTop] ?? 0) + 1;
        return Object.values(anzahl);
      });
      assert.deepEqual(reihen, width === 1512 ? [6] : width === 1024 ? [3, 3] : [2, 2, 2], `Kennzahlenreihe bei ${width}`);
    }
    await oeffne(page, `/funds/${fondsId}/interest`, "zinsen-schmal");
    await page.locator(".cw-kennzahlen .cw-kennzahl__wert").first().waitFor();
    const werte = await page.locator(".cw-kennzahl__wert").evaluateAll(async (elemente) => {
      await document.fonts.ready;
      return elemente.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.clientHeight > parseFloat(getComputedStyle(e).fontSize) * 1.6).map((e) => e.innerText);
    });
    assert.deepEqual(werte, [], "Auch Zinsbeträge mit Währungszeichen passen in eine Zeile");
  } finally {
    await page.setViewportSize(vorher);
  }
}
