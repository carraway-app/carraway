import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Feld as Eingabe, Tabelle, type TabelleSpalte } from "@carraway/ui";
import { crmDealKontakte, useDealKontaktHinzufuegen, type DealKontakt } from "../../api/crm";
import { FehlerHinweis } from "../FehlerHinweis";
import { PersonSuchfeld } from "../NeuAnlegenFelder";
import type { SuchfeldTreffer } from "../Suchfeld";
import { useT } from "../../i18n";
import { Datensatzlink } from "./Datensatzlink";
import { schnellaktionenSpalte } from "./Zelle";

const kontaktName = (k: DealKontakt) => `${k.vorname} ${k.nachname}`;

/** Kontakte eines Deals (neben dem Unternehmen) mit Rolle und Schnellaktionen. */
export function DealKontakteAbschnitt({ dealId, schreiben }: { dealId: string; schreiben: boolean }) {
  const t = useT();
  const abfrage = useQuery(crmDealKontakte(dealId));
  const hinzufuegen = useDealKontaktHinzufuegen(dealId);
  const [gewaehlt, setGewaehlt] = useState<SuchfeldTreffer | null>(null);
  const [rolle, setRolle] = useState("");
  const zeilen = abfrage.data ?? [];
  const spalten: TabelleSpalte<DealKontakt>[] = [
    { schluessel: "name", kopf: t.crm.spalteKontakt, zelle: (k) => <Datensatzlink objekt="person" id={k.personId}>{kontaktName(k)}</Datensatzlink> },
    schnellaktionenSpalte(t.crm.schnellaktionen, kontaktName),
    { schluessel: "rolle", kopf: t.crm.rolle, zelle: (k) => k.rolle ?? t.gemeinsam.keinWert },
    { schluessel: "funktion", kopf: t.crm.funktion, zelle: (k) => k.funktion ?? t.gemeinsam.keinWert },
  ];
  return (
    <section className="app-karte" aria-label={t.crm.dealKontakte}>
      <h2 className="cw-t-untertitel app-karte__titel app-karte__titel--kompakt">{t.crm.dealKontakte}</h2>
      <FehlerHinweis fehler={abfrage.error ?? hinzufuegen.error} />
      {abfrage.data && zeilen.length === 0 ? <p className="app-leer-text">{t.crm.keineDealKontakte}</p> : null}
      {abfrage.isPending || zeilen.length > 0 ? (
        <Tabelle beschriftung={t.crm.tabKontakte} festeSpalten={0} spalten={spalten} zeilen={zeilen} zeilenSchluessel={(k) => k.personId} laedt={abfrage.isPending} />
      ) : null}
      {schreiben ? (
        <form
          className="app-formular"
          noValidate
          aria-label={t.crm.dealKontaktNeu}
          onSubmit={(e) => {
            e.preventDefault();
            if (!gewaehlt) return;
            hinzufuegen.mutate(
              { personId: gewaehlt.id, ...(rolle.trim() ? { rolle: rolle.trim() } : {}) },
              {
                onSuccess: () => {
                  setGewaehlt(null);
                  setRolle("");
                },
              },
            );
          }}
        >
          <PersonSuchfeld label={t.crm.kontaktWaehlen} wert={gewaehlt} onWahl={setGewaehlt} />
          <Eingabe label={t.crm.rolle} value={rolle} onChange={(e) => setRolle(e.target.value)} />
          <div>
            <Button type="submit" beschaeftigt={hinzufuegen.isPending} disabled={!gewaehlt}>
              {t.crm.verknuepfen}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
