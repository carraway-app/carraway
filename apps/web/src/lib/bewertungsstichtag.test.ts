import { describe, expect, it } from "vitest";
import { faelligerBewertungsstichtag } from "./bewertungsstichtag";

/** Rückmeldung aus dem Bewertungstest: Der Bogen soll mit dem aktuell zu bewertenden Stichtag öffnen. */
describe("faelligerBewertungsstichtag", () => {
  const dezember = new Date("2026-12-11T12:00:00");
  const januar = new Date("2027-01-14T12:00:00");
  const q3 = { stichtag: "2026-09-30", status: "freigegeben" };

  it("nimmt den Stichtag der laufenden Runde, zu dem die Beteiligung noch nicht bewertet ist", () => {
    expect(faelligerBewertungsstichtag(dezember, [{ stichtag: "2026-12-31", status: "entwurf" }, { stichtag: "2026-09-30", status: "freigegeben" }], [q3])).toBe("2026-12-31");
    // Schon bewertet: weiter zum nächsten fälligen Quartalsende.
    expect(faelligerBewertungsstichtag(januar, [{ stichtag: "2026-12-31", status: "entwurf" }], [q3, { stichtag: "2026-12-31", status: "entwurf" }])).toBe("2027-03-31");
  });

  it("übergeht eine liegengebliebene offene Runde vor dem letzten Quartalsende", () => {
    expect(faelligerBewertungsstichtag(dezember, [{ stichtag: "2026-03-31", status: "entwurf" }], [q3])).toBe("2026-12-31");
  });

  it("geht im Dezember nach bewertetem Q3 zum 31.12. und bleibt im Januar beim 31.12., solange er offen ist", () => {
    expect(faelligerBewertungsstichtag(dezember, [], [q3])).toBe("2026-12-31");
    expect(faelligerBewertungsstichtag(januar, [], [q3])).toBe("2026-12-31");
    expect(faelligerBewertungsstichtag(januar, undefined, undefined)).toBe("2026-12-31");
  });

  it("bleibt beim letzten Quartalsende, solange dazu nichts erfasst ist; Ereignis- und verworfene Bewertungen zählen nicht", () => {
    expect(faelligerBewertungsstichtag(dezember, [], [])).toBe("2026-09-30");
    expect(faelligerBewertungsstichtag(dezember, [], [{ ...q3, ereignisbewertung: true }, { stichtag: "2026-09-30", status: "verworfen" }])).toBe("2026-09-30");
  });
});
