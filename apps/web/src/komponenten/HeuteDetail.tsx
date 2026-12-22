import { type MouseEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Button, ButtonLink, Dialog, Fakten } from "@carraway/ui";
import { beteiligungDetail } from "../api/abfragen";
import { useAufgabeErledigen } from "../api/crm";
import { useWiedervorlageErledigt } from "../api/mutationen";
import { useSprache, useT } from "../i18n";
import { formatBetragCent } from "../lib/zahl";
import { firmaZiel } from "../lib/firma";
import type { Vorgang } from "../lib/heute";
import { BewertungFreigabe, type FreigabeErgebnis, type Freigabehuelle } from "./Freigabeansicht";
import { FehlerHinweis } from "./FehlerHinweis";
import { KapitalFreigabe } from "./KapitalFreigabe";

/** Ein Pfad aus der Antwort des Servers (öffentliche Adresse mit Suche): normaler Link, Navigation im Router ohne neues Laden. */
export function PfadLink({ pfad, label, beschriftung, variante = "sekundaer" }: { pfad: string; label: string; beschriftung: string; variante?: "primaer" | "sekundaer" }) {
  const router = useRouter();
  return (
    <ButtonLink variante={variante} groesse="s" href={pfad} aria-label={beschriftung} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      router.history.push(pfad);
    }}>{label}</ButtonLink>
  );
}

/** Kennzahlen der Position neben dem Vorgang. Ohne Leserecht bleibt die Spalte weg. */
function Unternehmensspalte({ beteiligungId, stichtag, waehrung }: { beteiligungId: string; stichtag: string | undefined; waehrung: string | undefined }) {
  const t = useT().arbeit.heute;
  const sprache = useSprache();
  const { data } = useQuery({ ...beteiligungDetail(beteiligungId, stichtag), retry: false });
  if (!data) return null;
  const betrag = (wert: string | null | undefined) => (wert === null || wert === undefined ? null : formatBetragCent(wert, sprache, waehrung));
  const k = data.kennzahlen;
  const multiple = k.multiple.wert === null ? null : `${Number(k.multiple.wert).toLocaleString(sprache === "en" ? "en-GB" : "de-DE", { maximumFractionDigits: 2 })}x`;
  return (
    <aside className="app-eingang__unternehmen" aria-label={t.unternehmen}>
      <h3 className="cw-t-label">{t.unternehmen}</h3>
      <p><strong>{data.organisation.name}</strong><br /><span className="app-arbeit__hinweis">{data.fonds.name}</span></p>
      <Fakten eintraege={[
        { id: "investiert", label: t.investiert, wert: betrag(k.investiert.wert) ?? "" },
        { id: "bewertung", label: t.bewertung, wert: betrag(k.bewertung.wert) ?? "" },
        { id: "multiple", label: t.multiple, wert: multiple ?? "" },
      ].filter((x) => x.wert)} />
      <p><Link {...firmaZiel({ beteiligungId, organisationId: data.organisation.id, fondsId: data.fonds.id, art: "unternehmen" }, stichtag ? { stichtag } : {})}>{t.akte}</Link></p>
    </aside>
  );
}

export interface DetailProps {
  vorgang: Vorgang;
  /** Als Dialog über der Liste (schmale Ansicht) statt als Spalte daneben. */
  dialog: boolean;
  onSchliessen: () => void;
  onFertig: (ergebnis: FreigabeErgebnis) => void;
  onWeiter: (ergebnis: FreigabeErgebnis) => void;
  onErledigt: (meldung: string) => void;
  position: string;
}

/** Der gewählte Vorgang: Freigaben entscheidet man hier, Aufgaben erledigt man hier, alles Übrige führt mit einer Aktion auf die Fachseite. */
export default function HeuteDetail({ vorgang, dialog, onSchliessen, onFertig, onWeiter, onErledigt, position }: DetailProps) {
  const t = useT();
  const h = t.arbeit.heute;
  const z = vorgang.zeile;
  const huelle: Freigabehuelle = ({ titel, inhalt, aktionen }) => dialog ? (
    <Dialog titel={titel} breit scrollbarerInhalt onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.schliessen}</Button>
      {aktionen}
    </>}>{inhalt}{spalte}</Dialog>
  ) : (
    <div className={z.investmentId ? "app-eingang__detail app-eingang__detail--mit-spalte" : "app-eingang__detail"}>
      <section className="app-karte app-eingang__ansicht" aria-labelledby="eingang-ansicht">
        <p className="app-arbeit__hinweis">{h.art[vorgang.quelle]} · {position}</p>
        <h2 id="eingang-ansicht" className="cw-t-untertitel">{titel}</h2>
        {inhalt}
        {aktionen ? <div className="app-eingang__aktionen">{aktionen}</div> : null}
      </section>
      {spalte}
    </div>
  );
  const spalte = z.investmentId ? <Unternehmensspalte beteiligungId={z.investmentId} stichtag={z.date?.slice(0, 10)} waehrung={z.currency} /> : null;

  if (vorgang.quelle === "valuations" && z.fundId && z.investmentId && z.organizationId && z.date) {
    return <BewertungFreigabe key={z.id} fondsId={z.fundId} beteiligungId={z.investmentId} bewertungId={z.id} stichtag={z.date}
      organisation={z.title} organisationId={z.organizationId} huelle={huelle} onFertig={onFertig} onWeiter={onWeiter} nurWeiter tasten={!dialog} />;
  }
  if (vorgang.quelle === "capitalDrafts" && z.fundId && z.currency) {
    return <KapitalFreigabe key={z.id} fondsId={z.fundId} entwurfId={z.id} waehrung={z.currency} huelle={huelle} onFertig={onFertig} onWeiter={onWeiter} nurWeiter tasten={!dialog} />;
  }
  return <Zusammenfassung key={vorgang.schluessel} vorgang={vorgang} huelle={huelle} onErledigt={onErledigt} />;
}

function Zusammenfassung({ vorgang, huelle, onErledigt }: { vorgang: Vorgang; huelle: Freigabehuelle; onErledigt: (meldung: string) => void }) {
  const t = useT().arbeit.heute;
  const wiedervorlage = useWiedervorlageErledigt();
  const aufgabe = useAufgabeErledigen();
  const z = vorgang.zeile;
  const erledigbar = vorgang.quelle === "followUps" || vorgang.quelle === "tasks";
  const aktion = t.aktionen[vorgang.quelle] ?? t.aktionen.followUps!;
  const erledige = () => {
    const lauf = vorgang.quelle === "tasks" ? aufgabe.mutateAsync({ id: z.id, erledigt: true }) : wiedervorlage.mutateAsync(z.id);
    void lauf.then(() => onErledigt(t.erledigtMeldung(vorgang.titel)), () => undefined);
  };
  const eintraege: { id: string; label: string; wert: ReactNode }[] = [
    ...(z.fundName && z.fundName !== vorgang.titel ? [{ id: "fonds", label: t.fonds, wert: z.fundName }] : []),
    ...(vorgang.datum ? [{ id: "datum", label: t.datumArt[vorgang.quelle] ?? t.datumArt.sonst!, wert: vorgang.datum }] : []),
    ...(vorgang.bezug ? [{ id: "bezug", label: t.angabeArt[vorgang.quelle] ?? t.angabeArt.sonst!, wert: vorgang.bezug }] : []),
  ];
  return huelle({
    titel: vorgang.titel,
    inhalt: <>
      <FehlerHinweis fehler={wiedervorlage.error ?? aufgabe.error} />
      <Fakten eintraege={eintraege} />
    </>,
    aktionen: <>
      <PfadLink pfad={z.path} label={aktion} beschriftung={t.aktionFuer(aktion, vorgang.titel)} variante={erledigbar ? "sekundaer" : "primaer"} />
      {erledigbar ? <Button groesse="s" beschaeftigt={wiedervorlage.isPending || aufgabe.isPending} onClick={erledige}>{t.erledigen}</Button> : null}
    </>,
  });
}
