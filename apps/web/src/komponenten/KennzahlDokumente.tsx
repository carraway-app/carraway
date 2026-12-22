import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Auswahl, Button, Feld, Hinweis, Kontrollfeld, Seitenpanel } from "@carraway/ui";
import { api, auspacken } from "../api/client";
import { dokumenteZiel, dokumentSeiteUrl, useDokumentHochladen } from "../api/dokumente";
import { useSprache } from "../i18n";
import { aktuellesQuartal, zeitraum } from "../lib/kennzahlen";
import { FehlerHinweis } from "./FehlerHinweis";

const endpunkt = api.api.v1.investments[":id"].metrics["document-suggestions"];
type Eingabe = Parameters<typeof endpunkt.$post>[0]["json"];
const anfrage = (id: string, json: Eingabe) => auspacken(endpunkt.$post({ param: { id }, json }));
type Vorschau = Awaited<ReturnType<typeof anfrage>>;
type Vorschlag = Vorschau["proposals"][number];

const TITEL: Record<Vorschlag["key"], [string, string]> = {
  revenue: ["Umsatzerlöse", "Revenue"],
  operating_result: ["Betriebsergebnis", "Operating result"],
  preliminary_result: ["Vorläufiges Ergebnis", "Preliminary result"],
  cash_position: ["Kontostand", "Cash balance"],
};

export function KennzahlDokumentDialog({ id, hochladen, schliessen }: { id: string; hochladen: boolean; schliessen: () => void }) {
  const de = useSprache() === "de";
  const tr = (deutsch: string, englisch: string) => de ? deutsch : englisch;
  const client = useQueryClient();
  const liste = useQuery(dokumenteZiel("beteiligung", id));
  const upload = useDokumentHochladen();
  const [documentId, setDocumentId] = useState("");
  const [type, setType] = useState<Eingabe["type"]>("bwa");
  const [periode] = useState(() => {
    const q = aktuellesQuartal();
    return zeitraum("quartal", q.jahr, q.nummer);
  });
  const [periodStart, setStart] = useState(periode.beginn);
  const [periodEnd, setEnd] = useState(periode.ende);
  const [konten, setKonten] = useState("");
  const [vorschau, setVorschau] = useState<{ eingabe: Eingabe; ergebnis: Vorschau } | null>(null);
  const [gewaehlt, setGewaehlt] = useState<Vorschlag["key"][]>([]);
  const [angelegt, setAngelegt] = useState(false);
  const lesen = useMutation({
    mutationFn: (eingabe: Eingabe) => anfrage(id, eingabe),
    onSuccess: (ergebnis, eingabe) => {
      setVorschau({ eingabe, ergebnis });
      setGewaehlt([]);
    },
  });
  const uebernehmen = useMutation({
    mutationFn: (eingabe: Eingabe) => anfrage(id, eingabe),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["kennzahlen"] });
      setVorschau(null);
      setAngelegt(true);
    },
  });
  const auswahl = liste.data?.filter((d) => type === "bwa" ? d.mime === "application/pdf" : d.mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const beschaeftigt = lesen.isPending || uebernehmen.isPending || upload.isPending;
  const zuruecksetzen = () => { setVorschau(null); setAngelegt(false); };
  const status = vorschau?.ergebnis.status;
  const fehlend = vorschau?.ergebnis.missing ?? [];
  const bezeichnung = (key: string) => Object.hasOwn(TITEL, key) ? TITEL[key as Vorschlag["key"]][de ? 0 : 1] : key;
  return (
    <Seitenpanel titel={tr("Kennzahlen aus Dokument", "Metrics from a document")} onSchliessen={schliessen} gespeichert={uebernehmen.data} hauptaktion={<Button type="submit" form="panel-kennzahldokumente-1" beschaeftigt={beschaeftigt} disabled={!documentId}>{tr("Vorschläge prüfen", "Review suggestions")}</Button>}>
      <FehlerHinweis fehler={liste.error ?? upload.error ?? lesen.error ?? uebernehmen.error} />
      {angelegt ? <Hinweis>{tr("Entwürfe angelegt. Bestätigen Sie die Werte im Reiter Kennzahlen.", "Drafts created. Confirm the values in the Metrics tab.")}</Hinweis> : null}
      <form id="panel-kennzahldokumente-1" className="app-formular" onSubmit={(e) => {
        e.preventDefault();
        zuruecksetzen();
        lesen.mutate({ documentId, type, periodStart, periodEnd, bankAccounts: type === "trialBalance" ? konten.split(",").map((k) => k.trim()).filter(Boolean) : [] });
      }}>
        <Auswahl label={tr("Dokumenttyp", "Document type")} value={type} onChange={(e) => {
          setType(e.target.value === "bwa" ? "bwa" : "trialBalance"); setDocumentId(""); zuruecksetzen();
        }}>
          <option value="bwa">{tr("BWA (PDF)", "Operating statement (PDF)")}</option>
          <option value="trialBalance">{tr("Summen- und Saldenliste (XLSX)", "Trial balance (XLSX)")}</option>
        </Auswahl>
        <Feld label={tr("Periodenbeginn", "Period start")} type="date" value={periodStart} required onChange={(e) => { setStart(e.target.value); zuruecksetzen(); }} />
        <Feld label={tr("Periodenende", "Period end")} type="date" value={periodEnd} required onChange={(e) => { setEnd(e.target.value); zuruecksetzen(); }} />
        {type === "trialBalance" ? <Feld label={tr("Geprüfte Bankkontonummern, mit Komma getrennt", "Verified bank account numbers, separated by commas")}
          value={konten} onChange={(e) => { setKonten(e.target.value); zuruecksetzen(); }} required /> : null}
        {hochladen ? <Feld label={tr("Datei an der Beteiligung hochladen", "Upload file to this investment")}
          type="file" accept={type === "bwa" ? ".pdf" : ".xlsx"} disabled={beschaeftigt} onChange={(e) => {
            const datei = e.target.files?.[0];
            e.target.value = "";
            if (!datei) return;
            zuruecksetzen();
            upload.mutate({ datei, ziele: [{ typ: "beteiligung", id }], klassifikation: "bericht", vertraulich: false },
              { onSuccess: (d) => { if (typeof d.id === "string") setDocumentId(d.id); } });
          }} /> : null}
        <Auswahl label={tr("Dokument an der Beteiligung", "Document linked to this investment")} value={documentId} onChange={(e) => { setDocumentId(e.target.value); zuruecksetzen(); }} required>
          <option value="">{tr("Bitte wählen", "Select a document")}</option>
          {auswahl?.map((d) => <option key={d.id} value={d.id}>{d.dateiname}</option>)}
        </Auswahl>
        
      </form>
      {status === "pending_text" ? <Hinweis>{tr("Der Dokumenttext wird vorbereitet. Rufen Sie die Vorschläge erneut auf.", "Document text is being prepared. Check again shortly.")}</Hinweis> : null}
      {status === "period_mismatch" ? <Hinweis>{tr("Die Periode konnte nicht eindeutig abgeglichen werden. Bitte manuell prüfen.", "The period could not be verified. Review it manually.")}</Hinweis> : null}
      {status === "unit_mismatch" ? <Hinweis>{tr("Währung oder Einheit konnte nicht eindeutig als EUR bestimmt werden. Bitte manuell prüfen.", "The currency or unit could not be verified as EUR. Review it manually.")}</Hinweis> : null}
      {status === "manual_review" ? <Hinweis>{tr("Bitte das Dokument und die Angaben manuell prüfen.", "Review the document and enter values manually.")}</Hinweis> : null}
      {fehlend.length ? <p>{tr("Fehlende Angaben", "Missing metrics")} · {fehlend.map(bezeichnung).join(", ")}</p> : null}
      {vorschau?.ergebnis.proposals.map((v) => (
        <div key={v.key} className="app-formular">
          <Kontrollfeld label={`${bezeichnung(v.key)} · ${v.value} EUR`} checked={gewaehlt.includes(v.key)} onChange={(e) => {
            setGewaehlt((alt) => e.target.checked ? [...alt, v.key] : alt.filter((k) => k !== v.key));
          }} />
          <ul>{v.evidence.map((f) => <li key={f.quote}>
            <a href={dokumentSeiteUrl(vorschau.eingabe.documentId, f.page)} target="_blank" rel="noreferrer">{tr("Fundstelle", "Source")} {f.page}</a> · {f.quote}
          </li>)}</ul>
        </div>
      ))}
      {vorschau?.ergebnis.proposals.length ? <Button beschaeftigt={beschaeftigt} disabled={!gewaehlt.length} onClick={() => uebernehmen.mutate({
        ...vorschau.eingabe, selected: vorschau.ergebnis.proposals.filter((v) => gewaehlt.includes(v.key)).map(({ key, value }) => ({ key, value })),
      })}>{tr("Auswahl als Entwurf übernehmen", "Create drafts from selection")}</Button> : null}
    </Seitenpanel>
  );
}
