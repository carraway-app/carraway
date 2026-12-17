import type { Marke } from "./Marke";

const hex = (farbe: string | null) => farbe && /^#[\da-f]{6}$/i.test(farbe) ? farbe : null;

export async function ladeMarke(signal: AbortSignal): Promise<Marke | undefined> {
  const antwort = await fetch("/api/v1/branding", { credentials: "omit", referrerPolicy: "no-referrer", signal });
  if (!antwort.ok) return;
  const { light, dark, logo } = await antwort.json() as Marke;
  return { light: hex(light), dark: hex(dark), logo: logo === "/api/v1/branding/logo" ? logo : null };
}
