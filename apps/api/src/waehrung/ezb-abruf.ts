import { Fachfehler } from "../fehler";

/**
 * Abruf der öffentlichen Referenzkurse der EZB (Tages- und Historiendatei im XML-Aufbau). Das ist ausgehender Netzverkehr und deshalb eng begrenzt: nur HTTPS, keine
 * Weiterleitungen, Zeitlimit und Größenlimit. Die Zieladressen lassen sich über die Umgebung überschreiben (Spiegel im eigenen Netz); ohne Internetzugang bleibt der
 * Dateiimport. Der Abruf macht aus der Antwort eine Kursdatei im EZB-Aufbau (`Date,USD,…`) und übergibt sie an den vorhandenen Dateiimport (`kursimport.ts`).
 */

export type EzbDatei = "taeglich" | "historie";

export const EZB_STANDARD_URL: Record<EzbDatei, string> = {
  taeglich: "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml",
  historie: "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml",
};

/** Größenlimit je Datei in Byte (die Tagesdatei ist wenige Kilobyte, die Historie rund zehn Megabyte). */
const MAX_BYTES: Record<EzbDatei, number> = { taeglich: 1_000_000, historie: 40_000_000 };
const STANDARD_ZEITLIMIT_MS = 20_000;

export interface AbrufOptionen {
  env?: Record<string, string | undefined>;
  /** Für Tests: ersetzt `fetch`. */
  fetchFn?: typeof fetch;
}

export interface AbgerufeneKurse {
  /** Kursdatei im EZB-Aufbau, bereit für `importiereKursdatei`. */
  inhalt: string;
  /** Wird als Quelle an den Kursen vermerkt. */
  dateiname: string;
  tage: number;
}

const nichtErreichbar = (grund: string) => new Fachfehler(502, "rate_source_unavailable", `The rate source cannot be reached (${grund}).`);
const ungueltig = (grund: string) => new Fachfehler(502, "rate_source_invalid", `The rate source returned an unexpected response (${grund}).`);

/** Zieladresse der Datei: Umgebung (`KURSE_ABRUF_URL_TAEGLICH`, `KURSE_ABRUF_URL_HISTORIE`) oder Standard; nur `https:`. */
export function ezbAdresse(art: EzbDatei, env: Record<string, string | undefined> = process.env): URL {
  const roh = env[art === "taeglich" ? "KURSE_ABRUF_URL_TAEGLICH" : "KURSE_ABRUF_URL_HISTORIE"]?.trim() || EZB_STANDARD_URL[art];
  let url: URL;
  try {
    url = new URL(roh);
  } catch {
    throw nichtErreichbar("invalid address");
  }
  if (url.protocol !== "https:") throw nichtErreichbar("only https is allowed");
  return url;
}

async function ladeBegrenzt(url: URL, art: EzbDatei, o: AbrufOptionen): Promise<string> {
  const env = o.env ?? process.env;
  const zeitlimit = Number(env.KURSE_ABRUF_ZEITLIMIT_MS) > 0 ? Number(env.KURSE_ABRUF_ZEITLIMIT_MS) : STANDARD_ZEITLIMIT_MS;
  const grenze = MAX_BYTES[art];
  let antwort: Response;
  try {
    antwort = await (o.fetchFn ?? fetch)(url, { redirect: "error", signal: AbortSignal.timeout(zeitlimit), headers: { accept: "application/xml, text/xml" } });
  } catch (fehler) {
    throw nichtErreichbar(fehler instanceof Error && fehler.name === "TimeoutError" ? "timeout" : "network error");
  }
  if (!antwort.ok) throw nichtErreichbar(`status ${antwort.status}`);
  if (Number(antwort.headers.get("content-length") ?? 0) > grenze) throw ungueltig("response too large");
  if (!antwort.body) throw ungueltig("empty response");
  const leser = antwort.body.getReader();
  const teile: Uint8Array[] = [];
  let summe = 0;
  try {
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      summe += value.byteLength;
      if (summe > grenze) {
        await leser.cancel();
        throw ungueltig("response too large");
      }
      teile.push(value);
    }
  } catch (fehler) {
    if (fehler instanceof Fachfehler) throw fehler;
    throw nichtErreichbar(fehler instanceof Error && fehler.name === "TimeoutError" ? "timeout" : "network error");
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(teile));
}

/** Liest den XML-Aufbau der EZB (`<Cube time="…"><Cube currency="USD" rate="…"/>…`) und gibt eine Kursdatei im EZB-Aufbau zurück. */
export function ezbXmlZuKursdatei(xml: string): { inhalt: string; tage: number } {
  const tage = new Map<string, Map<string, string>>();
  const waehrungen = new Set<string>();
  for (const tag of xml.matchAll(/<Cube\s+time=["'](\d{4}-\d{2}-\d{2})["']\s*>([\s\S]*?)<\/Cube>/g)) {
    const kurse = new Map<string, string>();
    for (const k of tag[2]!.matchAll(/<Cube\s+currency=["']([A-Z]{3})["']\s+rate=["']([^"']+)["']\s*\/>/g)) {
      kurse.set(k[1]!, k[2]!);
      waehrungen.add(k[1]!);
    }
    if (kurse.size > 0) tage.set(tag[1]!, kurse);
  }
  if (tage.size === 0) throw ungueltig("no rates found");
  const spalten = [...waehrungen].sort();
  const zeilen = [["Date", ...spalten].join(",")];
  for (const datum of [...tage.keys()].sort()) zeilen.push([datum, ...spalten.map((c) => tage.get(datum)!.get(c) ?? "")].join(","));
  return { inhalt: zeilen.join("\n") + "\n", tage: tage.size };
}

/** Holt die Tages- oder Historiendatei der EZB und bereitet sie für den Dateiimport auf. */
export async function holeEzbKurse(art: EzbDatei, o: AbrufOptionen = {}): Promise<AbgerufeneKurse> {
  const url = ezbAdresse(art, o.env ?? process.env);
  const xml = await ladeBegrenzt(url, art, o);
  const { inhalt, tage } = ezbXmlZuKursdatei(xml);
  return { inhalt, tage, dateiname: art === "taeglich" ? "ecb-eurofxref-daily" : "ecb-eurofxref-hist" };
}
