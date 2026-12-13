import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Formulargruppe, Hinweis, Kontrollfeld } from "@carraway/ui";
import { organisationDetail } from "../api/abfragen";
import { mailEinstellungen, useAbfragePerMail } from "../api/mail";
import type { Link as AbfrageLink } from "../api/kennzahlen";
import { useT } from "../i18n";
import { Seitenpanel } from "@carraway/ui";
import { MailEinrichtungHinweis, VersandVoraussetzung } from "./MailEinrichtungHinweis";
import { FehlerHinweis } from "./FehlerHinweis";
import { ListenAuswahl } from "./ListenAuswahl";

/** Kontakte des Unternehmens mit Mailadresse (Empfänger des Links); zusammengeführte Personen liefert die API nicht. */
function useKontakteMitMail(organisationId: string) {
  const abfrage = useQuery(organisationDetail(organisationId));
  return { ...abfrage, kontakte: (abfrage.data?.personen ?? []).filter((p) => Boolean(p.email)) };
}

/** Auswahl des Empfängers einer Mail mit dem Link (Pflicht, wenn per Mail gesendet wird). */
export function EmpfaengerAuswahl({ organisationId, wert, onChange }: { organisationId: string; wert: string; onChange: (id: string) => void }) {
  const a = useT().mail.abfrage;
  const { kontakte, isPending } = useKontakteMitMail(organisationId);
  if (!isPending && kontakte.length === 0) return <><VersandVoraussetzung /><Hinweis>{a.keinKontakt}</Hinweis></>;
  return (
    <>
      <VersandVoraussetzung />
      <ListenAuswahl label={a.empfaenger} wert={wert} onWahl={onChange}
        eintraege={kontakte.map((p) => ({ id: p.id, label: `${p.vorname} ${p.nachname}`, info: p.email ?? undefined }))}
      />
    </>
  );
}

/**
 * Versand beim Anlegen einer Abfrage als sichtbare Wahl: „Link nur kopieren“ (vorgewählt) oder „Link per Mail senden“ an einen Kontakt. Ohne eingerichteten
 * Mailversand oder ohne Kontakt mit Mailadresse ist die Mailoption gesperrt und erklärt (Rückmeldung aus dem Bewertungstest). `wert` ist die Person, leer = nur kopieren.
 */
export function VersandWahl({ organisationId, wert, onChange }: { organisationId: string; wert: string; onChange: (id: string) => void }) {
  const a = useT().mail.abfrage;
  const name = useId();
  const { data: einstellungen } = useQuery(mailEinstellungen());
  const { kontakte, isPending } = useKontakteMitMail(organisationId);
  const [perMail, setPerMail] = useState(Boolean(wert));
  const ohneMail = einstellungen?.mailVerfuegbar === false;
  const ohneKontakt = !isPending && kontakte.length === 0;
  const mail = perMail && !ohneMail && !ohneKontakt;
  const waehle = (an: boolean) => {
    setPerMail(an);
    onChange(an ? (kontakte[0]?.id ?? "") : "");
  };
  return (
    <Formulargruppe className="app-gruppe">
      <legend className="cw-feld__label">{a.versand}</legend>
      <Kontrollfeld type="radio" name={name} label={a.nurKopieren} checked={!mail} onChange={() => waehle(false)} />
      <Kontrollfeld type="radio" name={name} label={a.perMailWahl} checked={mail} disabled={ohneMail || ohneKontakt || isPending} onChange={() => waehle(true)} />
      {ohneMail ? <MailEinrichtungHinweis /> : ohneKontakt ? <p className="app-leer-text">{a.keinKontakt}</p> : null}
      {mail ? (
        <ListenAuswahl label={a.empfaenger} wert={wert} onWahl={onChange}
          eintraege={kontakte.map((p) => ({ id: p.id, label: `${p.vorname} ${p.nachname}`, info: p.email ?? undefined }))}
        />
      ) : null}
      <p className="app-leer-text">{mail ? a.folgeMail : a.folgeKopieren}</p>
    </Formulargruppe>
  );
}

/** Link einer offenen Anfrage per Mail senden: erzeugt wie „Neuer Link“ einen neuen Link; er bleibt danach zum Kopieren sichtbar. */
export function PerMailDialog({ name, organisationId, abfrageId, onFertig, onSchliessen }: { name: string; organisationId: string; abfrageId: string; onFertig: (link: AbfrageLink) => void; onSchliessen: () => void }) {
  const t = useT();
  const a = t.mail.abfrage;
  const senden = useAbfragePerMail();
  const { kontakte } = useKontakteMitMail(organisationId);
  const [auswahl, setAuswahl] = useState<string | null>(null);
  const personId = auswahl ?? kontakte[0]?.id ?? "";
  return (
    <Seitenpanel titel={a.dialogTitel} onSchliessen={onSchliessen} hauptaktion={<Button type="submit" form="panel-mailempfaenger-1" beschaeftigt={senden.isPending} disabled={!personId}>{a.senden}</Button>}>
      <h2 className="cw-t-untertitel">
        {a.dialogTitel}: {name}
      </h2>
      <form id="panel-mailempfaenger-1"
        className="app-formular"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (personId) senden.mutate({ id: abfrageId, personId }, { onSuccess: (r) => onFertig(r.link) });
        }}
      >
        <FehlerHinweis fehler={senden.error} />
        <EmpfaengerAuswahl organisationId={organisationId} wert={personId} onChange={setAuswahl} />
        <p className="app-leer-text">{a.hilfe}</p>
      </form>
    </Seitenpanel>
  );
}
