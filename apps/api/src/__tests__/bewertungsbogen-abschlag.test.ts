import { expect, it } from "vitest";
import { berechneBogen } from "../routen/bewertungsrichtlinie";

it("zählt eine gewählte Abschlagsstufe auch ohne Antworttext und führt das Kriterium als offen", () => {
  const kriterien = [{ key: "liquidity", levels: [{ discountPercent: 25 }] }] as unknown as Parameters<typeof berechneBogen>[0];
  const bogen = berechneBogen(kriterien, "1000.00", [{ key: "liquidity", answer: "", level: 25, evidence: "", notes: "" }]);
  expect(bogen).toMatchObject({ discountPercent: 25, proposedValue: "750.00", missingCriteria: ["criterion:liquidity"] });
});
