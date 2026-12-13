import { describe, expect, it } from "vitest";
import { recordLink } from "./typen";

describe("recordLink", () => {
  it("führt ein Unternehmen mit bekannter Art ohne Umweg in die Akte", () => {
    expect(recordLink("organisation", "o1", "unternehmen")).toMatchObject({ to: "/companies/$organisationId", params: { organisationId: "o1" } });
  });

  it("führt eine Organisation ohne bekannte Art auf die frühere Adresse (die Weiterleitung löst sie auf)", () => {
    expect(recordLink("organisation", "o1")).toMatchObject({ to: "/organizations/$id", params: { id: "o1" } });
    expect(recordLink("organisation", "o1", "investor")).toMatchObject({ to: "/organizations/$id" });
  });

  it("lässt Kontakte und Deals unverändert", () => {
    expect(recordLink("person", "p1", "unternehmen")).toEqual({ to: "/people/$id", params: { id: "p1" } });
    expect(recordLink("deal", "d1")).toEqual({ to: "/deals/$id", params: { id: "d1" } });
  });
});
