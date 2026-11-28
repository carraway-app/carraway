import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Zeitbasierte Einmalcodes nach RFC 6238 (SHA-1, sechs Stellen, 30 Sekunden) wie Better Auth sie für den zweiten Faktor nutzt: Der Schlüssel
 * sind die Bytes des gespeicherten Geheimnisses, in der Einrichtungsadresse steht es als Base32. Hier nur für die Neueinrichtung
 * (`routen/konto-sicherheit.ts`), wo das neue Geheimnis erst nach einem gültigen Code das alte ersetzt.
 */

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Kodieren(daten: Buffer): string {
  let bits = 0;
  let wert = 0;
  let text = "";
  for (const byte of daten) {
    wert = (wert << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      text += BASE32[(wert >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) text += BASE32[(wert << (5 - bits)) & 31];
  return text;
}

/** Schlüsselbytes eines gespeicherten Geheimnisses: Normal sind es die Bytes des Textes, mit Präfix `base32:` die dekodierten Base32-Zeichen (wie Better Auth sie liest). */
function schluesselBytes(geheimnis: string): Buffer {
  if (!geheimnis.startsWith("base32:")) return Buffer.from(geheimnis, "utf8");
  let bits = "";
  for (const z of geheimnis.slice(7).replace(/=+$/, "").toUpperCase()) bits += Math.max(0, BASE32.indexOf(z)).toString(2).padStart(5, "0");
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function totpCode(geheimnis: string, zeit: number, versatz = 0): string {
  const zaehler = Math.floor(zeit / 30_000) + versatz;
  const puffer = Buffer.alloc(8);
  puffer.writeBigUInt64BE(BigInt(zaehler));
  const hmac = createHmac("sha1", schluesselBytes(geheimnis)).update(puffer).digest();
  const o = hmac[hmac.length - 1]! & 0x0f;
  const zahl = ((hmac[o]! & 0x7f) << 24) | (hmac[o + 1]! << 16) | (hmac[o + 2]! << 8) | hmac[o + 3]!;
  return String(zahl % 1_000_000).padStart(6, "0");
}

/** Prüft einen Code im aktuellen und den beiden Nachbarfenstern (Uhrenabweichung). */
export function totpPasst(geheimnis: string, code: string, zeit = Date.now()): boolean {
  return totpSchritt(geheimnis, code, zeit) !== null;
}

export function totpSchritt(geheimnis: string, code: string, zeit = Date.now()): number | null {
  const eingabe = Buffer.from(code.trim());
  let treffer: number | null = null;
  for (const versatz of [-1, 0, 1]) {
    const soll = Buffer.from(totpCode(geheimnis, zeit, versatz));
    if (soll.length === eingabe.length && timingSafeEqual(soll, eingabe)) treffer = Math.floor(zeit / 30_000) + versatz;
  }
  return treffer;
}

export function totpAdresse(geheimnis: string, aussteller: string, konto: string): string {
  const name = `${encodeURIComponent(aussteller)}:${encodeURIComponent(konto)}`;
  return `otpauth://totp/${name}?secret=${base32Kodieren(Buffer.from(geheimnis, "utf8"))}&issuer=${encodeURIComponent(aussteller)}&algorithm=SHA1&digits=6&period=30`;
}
