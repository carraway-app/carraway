import { useState } from "react";
import { Abschnitt, Button, Feld, Formulargruppe, Hinweis, Randnotiz } from "@carraway/ui";
import { useMailRechtliches, type VersandStatus } from "../api/mail";
import { ApiFehler } from "../api/client";
import { useT } from "../i18n";
import { FehlerHinweis } from "./FehlerHinweis";

/** Eigene Verweise der Fußzeile für Mails des Mandantenkanals. Die Verweise des Betreibers gelten dafür nicht. */
export function MandantMailRechtliches({ legal }: { legal: VersandStatus["legal"] }) {
  const r = useT().mail.versand.rechtliches;
  const speichern = useMailRechtliches();
  const [gespeichert, melde] = useState(false);
  // Fehler am Feld nennen die sichtbare Bezeichnung und sagen, was zu korrigieren ist, nie den Namen im Aufruf.
  const bezeichnung: Record<string, { label: string; korrektur: string }> = {
    imprintUrl: { label: r.impressum, korrektur: r.fehlerAdresse },
    privacyUrl: { label: r.datenschutz, korrektur: r.fehlerAdresse },
    line: { label: r.zeile, korrektur: r.fehlerZeile },
  };
  const feldfehler = speichern.error instanceof ApiFehler ? speichern.error.felder.filter(f => f.feld in bezeichnung) : [];
  const gemeldet = new Set(feldfehler.map(f => f.feld));
  return <Abschnitt titel={r.titel} rand={<Randnotiz>{r.beschreibung}</Randnotiz>}>
    <form className="cw-formularstapel" onChange={() => melde(false)} onSubmit={e => {
      e.preventDefault();
      const daten = new FormData(e.currentTarget);
      const wert = (name: string) => String(daten.get(name) ?? "");
      speichern.mutate({ imprintUrl: wert("imprintUrl"), privacyUrl: wert("privacyUrl"), line: wert("line") }, { onSuccess: () => melde(true) });
    }}>
      <Formulargruppe className="cw-formularraster" disabled={speichern.isPending}>
        <Feld label={r.impressum} name="imprintUrl" type="url" inputMode="url" maxLength={500} placeholder="https://" hilfe={r.httpsHinweis} defaultValue={legal.imprintUrl} />
        <Feld label={r.datenschutz} name="privacyUrl" type="url" inputMode="url" maxLength={500} placeholder="https://" hilfe={r.httpsHinweis} defaultValue={legal.privacyUrl} />
        <Feld label={r.zeile} name="line" maxLength={200} defaultValue={legal.line} />
      </Formulargruppe>
      <div className="cw-formularaktionen"><Button type="submit" beschaeftigt={speichern.isPending}>{r.speichern}</Button></div>
      {feldfehler.length > 0 && <Hinweis variante="fehler" titel={r.fehlerTitel}>
        <ul>{[...gemeldet].map(feld => <li key={feld}>{r.fehlerFeld(bezeichnung[feld]!.label, bezeichnung[feld]!.korrektur)}</li>)}</ul>
      </Hinweis>}
      {feldfehler.length === 0 && <FehlerHinweis fehler={speichern.error} bekannt={Object.keys(bezeichnung)} />}
      <p role="status">{gespeichert ? r.gespeichert : ""}</p>
    </form>
  </Abschnitt>;
}
