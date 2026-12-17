export const HEX_FARBE = /^#[0-9a-f]{6}$/i;

function luminanz(hex: string): number {
  const rgb = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;
}

function kontrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Prüft Flächen, Akzenttext und Schrift auf dem Akzent gegen die Designfarben der jeweiligen Ansicht. */
export function markenAkzente(farbe: string | null) {
  if (!farbe || !HEX_FARBE.test(farbe)) return { light: null, dark: null };
  const l = luminanz(farbe);
  const lesbar = (flaechen: string[]) => flaechen.every(f => kontrast(l, luminanz(f)) >= 4.5);
  return {
    light: lesbar(["#ffffff", "#ecf0f0", "#e7e7e6"]) ? farbe : null,
    dark: lesbar(["#121212", "#20282a", "#2c3537"]) ? farbe : null,
  };
}
