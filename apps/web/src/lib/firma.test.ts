import { describe, expect, it } from "vitest";
import { firmaZiel } from "./firma";

describe("firmaZiel: einziger Weg zu einer Firma", () => {
  it("führt zur Beteiligung, wenn eine bekannt ist, sonst zur Organisation; Suchparameter gehen mit", () => {
    expect(firmaZiel({ beteiligungId: "b1", organisationId: "o1" }, { tab: "kennzahlen" })).toEqual({ to: "/investments/$id", params: { id: "b1" }, search: { tab: "kennzahlen" } });
    expect(firmaZiel({ organisationId: "o1" })).toEqual({ to: "/organizations/$id", params: { id: "o1" }, search: {} });
    expect(firmaZiel({ beteiligungId: null, organisationId: "o1" }).to).toBe("/organizations/$id");
  });

  it("ohne Beteiligung und Organisation ist es ein Programmierfehler", () => {
    expect(() => firmaZiel({})).toThrow();
  });
});
