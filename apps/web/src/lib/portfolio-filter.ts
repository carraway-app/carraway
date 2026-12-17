export const PORTFOLIO_FILTER = ["alle", "aktiv", "exit", "insolvent", "bei-mir"] as const;
export type PortfolioFilter = (typeof PORTFOLIO_FILTER)[number];

export function portfolioFilter(wert: unknown): PortfolioFilter | undefined {
  return PORTFOLIO_FILTER.find((filter) => filter !== "alle" && filter === wert);
}
