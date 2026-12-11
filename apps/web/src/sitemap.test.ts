import { createMemoryHistory } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { erstelleQueryClient, erstelleRouter } from "./router";
import { SEITEN } from "./sitemap";
import {
  pruefeBereiche,
  pruefeEintraegeNachBereich,
  pruefeHeimat,
  pruefeHeimatTabelle,
  pruefeKruemel,
  pruefeNavigationsziele,
  pruefeRouterGegenVerzeichnis,
  type RouterAnsicht,
} from "./test/sitemap-hilfen";

// Der Router der Kernanwendung ohne Erweiterungen; die Routen der Erweiterungen prüft der Test in `ee/web`.
const router = erstelleRouter(erstelleQueryClient(), createMemoryHistory()) as unknown as RouterAnsicht;

describe("Sitemap des Kerns", () => {
  it("jede Route des Routers steht im Verzeichnis und umgekehrt, mit gleicher Adresse", () => {
    expect(pruefeRouterGegenVerzeichnis(router, SEITEN)).toEqual([]);
  });

  it("jedes Ziel der Seitenleiste, ihrer Reiter und der Befehle der Suche führt auf eine Seite des Verzeichnisses", () => {
    expect(pruefeNavigationsziele(router, SEITEN)).toEqual([]);
  });

  it("jede Seite mit Seitenleiste hat genau eine Heimat (Fachgebiet, Gruppe, Eintrag)", () => {
    expect(pruefeHeimatTabelle(SEITEN)).toEqual([]);
  });

  it("die Heimat jeder Seite ist der Eintrag, den die Seitenleiste für sie markiert", () => {
    expect(pruefeHeimat(SEITEN)).toEqual([]);
  });

  it("die Krümel jeder Seite folgen ihrer Heimat", () => {
    expect(pruefeKruemel(SEITEN)).toEqual([]);
  });

  it("Bereiche des Verzeichnisses gehören zum Rechtemodell und passen zu den Einträgen der Seitenleiste", () => {
    expect(pruefeBereiche(SEITEN)).toEqual([]);
    expect(pruefeEintraegeNachBereich(router, SEITEN)).toEqual([]);
  });

  it("Name, Quelldatei und Kontext sind angegeben; jede Seite des Kerns liegt in der Anwendung", () => {
    for (const s of SEITEN) {
      expect(s.name.trim(), s.id).not.toBe("");
      expect(s.quelle.startsWith("apps/web/src/"), s.id).toBe(true);
      expect(s.einstieg, s.id).toBeUndefined();
    }
  });
});
