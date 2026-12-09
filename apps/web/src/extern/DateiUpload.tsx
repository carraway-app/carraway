import { Feld } from "@carraway/ui";
import { useState } from "react";
import { externeDatei } from "../api/abbildung-externe-abfrage";
import { ExternerApiFehler, type Abrufer } from "./abfrage";
import { EXTERN_TEXTE, type ExterneSprache } from "./texte";

const de = {
  datei: "Datei hinzufügen",
  dateiHilfe: "PDF oder XLSX, höchstens 5 MB je Datei.",
  dateien: (anzahl: number) => `${anzahl} von 5 Dateien hochgeladen`,
  dateiGespeichert: "Datei hochgeladen.",
  dateiTyp: "Bitte eine PDF- oder XLSX-Datei auswählen.",
  dateiGroesse: "Die Datei darf höchstens 5 MB groß sein.",
  dateiLimit: "Es sind bereits fünf Dateien hochgeladen.",
};
const en: typeof de = {
  datei: "Add file",
  dateiHilfe: "PDF or XLSX, up to 5 MB per file.",
  dateien: (anzahl) => `${anzahl} of 5 files uploaded`,
  dateiGespeichert: "File uploaded.",
  dateiTyp: "Select a PDF or XLSX file.",
  dateiGroesse: "The file must be at most 5 MB.",
  dateiLimit: "Five files have already been uploaded.",
};

export default function DateiUpload({ token, abrufer, sprache, anzahl, arbeitet, onArbeitet, onAnzahl }: {
  token: string;
  abrufer: Abrufer;
  sprache: ExterneSprache;
  anzahl: number;
  arbeitet: boolean;
  onArbeitet: (wert: boolean) => void;
  onAnzahl: (wert: number) => void;
}) {
  const t = sprache === "de" ? de : en;
  const [meldung, setMeldung] = useState<{ ok: boolean; text: string } | null>(null);

  async function lade(datei: File) {
    setMeldung(null);
    onArbeitet(true);
    try {
      onAnzahl(await externeDatei(abrufer, token, datei));
      setMeldung({ ok: true, text: t.dateiGespeichert });
    } catch (e) {
      const art = e instanceof ExternerApiFehler ? e.art : "allgemein";
      const text = art === "dateiTyp" || art === "dateiGroesse" || art === "dateiLimit" ? t[art]
        : art === "zuViele" ? EXTERN_TEXTE[sprache].fehlerZuViele : EXTERN_TEXTE[sprache].fehlerAllgemein;
      setMeldung({ ok: false, text });
    } finally {
      onArbeitet(false);
    }
  }

  return (
    <div>
      <Feld label={t.datei} type="file" accept=".pdf,.xlsx" hilfe={`${t.dateiHilfe} · ${t.dateien(anzahl)}`} disabled={arbeitet || anzahl >= 5} onChange={(e) => {
        const datei = e.target.files?.[0];
        e.target.value = "";
        if (datei) void lade(datei);
      }} />
      <p role="status" className={meldung?.ok ? "extern__ok" : "extern__fehler"}>{meldung?.text}</p>
    </div>
  );
}
