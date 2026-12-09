import ExcelJS from "exceljs";
import { DateiFehler, dekodiereCsv, erkenneDateityp, erkenneTrennzeichen, parseCsv, pruefeZip, zellText } from "./lesen";

export const MAX_BUDGET_BYTES = 2 * 1024 * 1024;
const MAX_ZEILEN = 301;
const MAX_SPALTEN = 62;

export async function leseBudgetdatei(daten: Uint8Array) {
  const typ = erkenneDateityp(daten);
  const zuGross = () => new DateiFehler("DATEI_ZU_GROSS", "Die Budgetdatei überschreitet die zulässige Größe.");
  if (daten.length > MAX_BUDGET_BYTES) throw zuGross();
  if (typ === "csv") {
    const { text } = dekodiereCsv(daten);
    const zeilen = parseCsv(text, erkenneTrennzeichen(text), { zeilen: MAX_ZEILEN, felder: MAX_SPALTEN });
    return { typ, zeilen, weitereBlaetter: false, formeln: false, zahlzellen: new Set<string>() };
  }
  if (typ !== "xlsx") throw new DateiFehler("DATEITYP_UNBEKANNT", "Nur Excel-Dateien (.xlsx) und CSV-Dateien sind erlaubt.");
  pruefeZip(daten, { maxEntpackt: 16 * 1024 * 1024, maxEintraege: 256 });
  const mappe = new ExcelJS.Workbook();
  try {
    await mappe.xlsx.load(Buffer.from(daten) as unknown as ExcelJS.Buffer);
  } catch {
    throw new DateiFehler("DATEI_BESCHAEDIGT", "Die Excel-Datei ist beschädigt oder keine Excel-Datei.");
  }
  const blatt = mappe.worksheets.find((b) => b.name.trim().toLowerCase() === "budget") ?? mappe.worksheets[0];
  if (!blatt) throw new DateiFehler("DATEI_LEER", "Die Excel-Datei enthält kein Arbeitsblatt.");
  if (blatt.rowCount > MAX_ZEILEN || blatt.columnCount > MAX_SPALTEN) throw zuGross();
  let formeln = false;
  const zahlzellen = new Set<string>();
  const zeilen = Array.from({ length: blatt.rowCount }, (_, r) =>
    Array.from({ length: blatt.columnCount }, (_, s) => {
      const zelle = blatt.getRow(r + 1).getCell(s + 1);
      if (zelle.formula) {
        formeln = true;
        if (typeof zelle.result !== "number") return "#FORMULA";
      }
      if (typeof zelle.value === "number" || (zelle.formula && typeof zelle.result === "number")) zahlzellen.add(`${r + 1}:${s + 1}`);
      return zellText(zelle.value);
    }));
  return { typ, zeilen, weitereBlaetter: mappe.worksheets.length > 1, formeln, zahlzellen };
}

export async function budgetVorlage(perioden: string[], katalog: { key: string; name: string }[], sprache: "de" | "en") {
  const mappe = new ExcelJS.Workbook();
  const blatt = mappe.addWorksheet("Budget", { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  blatt.addRow([sprache === "de" ? "Kennzahlschlüssel" : "Metric key", sprache === "de" ? "Bezeichnung" : "Name", ...perioden]).font = { bold: true };
  blatt.getColumn(1).width = 28;
  blatt.getColumn(2).width = 37;
  for (const { key, name } of katalog) blatt.addRow([key, name]);
  return new Uint8Array(await mappe.xlsx.writeBuffer());
}
