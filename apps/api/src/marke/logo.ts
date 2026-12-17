import { Fachfehler } from "../fehler";

export const LOGO_MAX_BYTES = 512 * 1024;
const MAX_KANTE = 1200;

const pngSignatur = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpegSof = new Set([0xc0, 0xc1, 0xc2]);

/** Abmessungen vor dem Dekodieren lesen, um die Rastergröße zu begrenzen. */
function groesse(daten: Buffer): [number, number] | null {
  if (daten.length >= 33 && daten.subarray(0, 8).equals(pngSignatur)
      && daten.readUInt32BE(8) === 13 && daten.toString("ascii", 12, 16) === "IHDR") {
    return [daten.readUInt32BE(16), daten.readUInt32BE(20)];
  }
  if (daten[0] !== 0xff || daten[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= daten.length && daten[i] === 0xff) {
    const marker = daten[++i]!;
    if (marker === 0xff) continue;
    if (marker === 0xda || marker === 0xd9) return null;
    const laenge = daten.readUInt16BE(++i);
    if (laenge < 2 || i + laenge > daten.length) return null;
    if (jpegSof.has(marker)) {
      if (laenge < 8) return null;
      return [daten.readUInt16BE(i + 5), daten.readUInt16BE(i + 3)];
    }
    i += laenge;
  }
  return null;
}

const ungueltig = () => new Fachfehler(422, "invalid_input", "Choose a PNG or JPEG up to 512 KiB and 1200 pixels per side.");

/** Nur gerasterte Pixel speichern. Metadaten, eingebettete Inhalte und angehängte Bytes werden nicht ausgeliefert. */
export async function normalisiereLogo(logo: string): Promise<string> {
  const bytes = Buffer.from(logo, "base64");
  if (bytes.length > LOGO_MAX_BYTES || bytes.toString("base64") !== logo) throw ungueltig();
  const mass = groesse(bytes);
  if (!mass || !mass.every(kante => kante > 0 && kante <= MAX_KANTE)) throw ungueltig();
  try {
    const { createCanvas, loadImage } = await import("@napi-rs/canvas");
    const bild = await loadImage(bytes);
    if (!bild.width || !bild.height || Math.max(bild.width, bild.height) > MAX_KANTE) throw ungueltig();
    const canvas = createCanvas(bild.width, bild.height);
    canvas.getContext("2d").drawImage(bild, 0, 0);
    const png = await canvas.encode("png");
    if (png.length > LOGO_MAX_BYTES) throw ungueltig();
    return png.toString("base64");
  } catch {
    throw ungueltig();
  }
}
