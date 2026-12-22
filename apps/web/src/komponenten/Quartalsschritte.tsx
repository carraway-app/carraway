import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Seitenpanel, Status, type MenueEintrag } from "@carraway/ui";
import { bewertungsarbeitsraum, type Arbeitsraum } from "../api/abfragen";
import { useBewertungAktion } from "../api/mutationen";
import { aufzaehlung, useT, mitTexten } from "../i18n";
import { useRechte } from "../lib/rechte";
import { freigabeBeiMir, naechsterSchritt, quartalsSchritte, type QuartalsKontext, type QuartalsSchritt } from "../lib/quartalsschritt";
import { Skelettzeilen } from "./Skelett";

const RichtlinienBogen = lazy(() => import("./Bewertungsrichtlinie").then((m) => ({ default: m.RichtlinienBogen })));
const BewertungFreigabeDialog = lazy(() => import("./Freigabeansicht").then((m) => ({ default: m.BewertungFreigabeDialog })));
const BewertungsbogenPanel = lazy(() => import("./Bewertungsbogen").then((m) => ({ default: m.BewertungsbogenPanel })));
const BewertungDialog = lazy(() => mitTexten(import("./BewertungenAbschnitt"), "waehrung").then((m) => ({ default: m.BewertungDialog })));
const PruefDialog = lazy(() => mitTexten(import("../seiten/Kennzahlenabfragen"), "mail").then((m) => ({ default: m.PruefDialog })));
const AbfragePlanDialog = lazy(() => mitTexten(import("../seiten/Kennzahlenabfragen"), "mail").then((m) => ({ default: m.AbfragePlanDialog })));
const Bewertungspruefung = lazy(() => import("./Bewertungspruefung").then((m) => ({ default: m.Bewertungspruefung })));
const Memo = lazy(() => import("./Bewertungspruefung").then((m) => ({ default: m.Memo })));
const EntwurfAendernDialog = lazy(() => import("../seiten/Bewertungsrunde").then((m) => ({ default: m.EntwurfAendernDialog })));

export type ArbeitsraumZeile = Arbeitsraum["zeilen"][number];
export type ArbeitsraumAktion = "bogen" | "freierWert" | "lesen" | "freigabe" | "memo" | "pruefung" | "abfrage" | "plan" | "aendern" | "bogenAendern";

/** Schritt → Dialog des Arbeitsraums; nur Verwerfen läuft ohne Dialog, freigegeben wird immer in der Freigabeansicht. */
const DIALOG: Record<QuartalsSchritt, ArbeitsraumAktion | null> = {
  abfragePruefen: "abfrage", bogenPruefen: "freigabe", freigeben: "freigabe", memo: "memo", bewerten: "bogen", freierWert: "freierWert", bogenLesen: "lesen",
  aendern: "aendern", verwerfen: null, korrigierenBogen: "bogenAendern", korrigierenWert: "freierWert", planen: "plan",
};

/**
 * Quartalsablauf eines Fonds zum Stichtag: Zeilen des Bewertungsarbeitsraums, die Schritte je Zeile als Menüeinträge (der erste ist der nächste
 * Schritt) und die Dialoge dazu. Arbeitsraum, Portfolio und Beteiligung verwenden denselben Ablauf.
 */
export type Quartalsablauf = ReturnType<typeof useQuartalsschritte>;

export function useQuartalsschritte(fondsId: string, datum: string, { aktiv = true }: { aktiv?: boolean } = {}) {
  const t = useT();
  const w = t.runde.arbeitsraum;
  const { ich, darf } = useRechte();
  const abfrage = useQuery({ ...bewertungsarbeitsraum(fondsId, datum), enabled: aktiv });
  const [dialog, setDialog] = useState<{ aktion: ArbeitsraumAktion; id: string } | null>(null);
  const aktion = useBewertungAktion();
  const [meldung, setMeldung] = useState("");
  const daten = abfrage.data;
  const kontext: QuartalsKontext = {
    ich: ich?.id ?? null,
    schreiben: darf("bearbeiter", fondsId, "portfolio"),
    kennzahlen: darf("bearbeiter", fondsId, "kennzahlen"),
    planen: darf("verwalter", fondsId, "kennzahlen"),
    freigeber: darf("freigeber", fondsId, "portfolio"),
  };
  const kontextFuer = (z: ArbeitsraumZeile): QuartalsKontext =>
    ({ ...kontext, pruefposition: Boolean(daten?.pruefung?.positionen.some((p) => p.beteiligungId === z.beteiligungId)) });
  const oeffnen = (z: ArbeitsraumZeile, a: ArbeitsraumAktion) => {
    setMeldung("");
    // Ein Bogen im Entwurf öffnet die Freigabeansicht; freigegebene Bögen sind nur zum Lesen.
    setDialog({ aktion: a === "lesen" && z.entwurf ? "freigabe" : a, id: z.beteiligungId });
  };
  const LABEL: Record<QuartalsSchritt, string> = {
    abfragePruefen: t.kennzahlen.fonds.pruefen, bogenPruefen: t.bewertungen.freigabe.pruefen, freigeben: t.bewertungen.freigabe.pruefen, memo: t.bewertungen.pruefung.memo,
    bewerten: w.bewerten, freierWert: t.bewertungen.richtlinie.freierWert, bogenLesen: t.bewertungen.richtlinie.bogenKurz, aendern: t.runde.aendern,
    verwerfen: t.bewertungen.verwerfen, korrigierenBogen: t.bewertungen.korrigierenBogen, korrigierenWert: t.bewertungen.korrigierenWert, planen: t.kennzahlen.fonds.plan.aktion,
  };
  const eintrag = (z: ArbeitsraumZeile, s: QuartalsSchritt): MenueEintrag & { label: string } => {
    const ziel = DIALOG[s];
    // Steht daneben schon „Prüfen“ für die Kennzahlen, sagt der Eintrag, was er prüft.
    const label = ziel === "freigabe" && z.abfrage?.status === "eingereicht" && kontext.kennzahlen ? t.bewertungen.freigabe.pruefenBewertung : LABEL[s];
    if (ziel) return { id: s, label, onClick: () => oeffnen(z, ziel) };
    const id = z.entwurf?.id ?? "";
    return { id: s, label: LABEL[s], gefahr: true, deaktiviert: aktion.isPending, onClick: () => aktion.mutate({ id, aktion: "verwerfen" }) };
  };
  const dialogZeile = daten?.zeilen.find((z) => z.beteiligungId === dialog?.id);
  // Nächster Eintrag, der bei mir liegt: der folgende der Liste, sonst der erste.
  const wartend = daten?.zeilen.filter((z) => z.entwurf && (z.beteiligungId === dialog?.id || freigabeBeiMir(z, kontext))) ?? [];
  const naechsteZeile = wartend.length > 1 ? wartend[(wartend.findIndex((z) => z.beteiligungId === dialog?.id) + 1) % wartend.length] : undefined;
  const freigabe = dialog?.aktion === "freigabe" && dialogZeile?.entwurf ? dialogZeile : null;
  const dialogElement = <>
    {meldung && !freigabe ? <p role="status">{meldung}</p> : null}
    {freigabe ? <Suspense fallback={<Skelettzeilen anzahl={3} />}>
      <BewertungFreigabeDialog key={freigabe.entwurf!.id} fondsId={fondsId} beteiligungId={freigabe.beteiligungId} bewertungId={freigabe.entwurf!.id} stichtag={datum}
        organisation={freigabe.organisation} organisationId={freigabe.organisationId} hinweis={meldung || undefined} onSchliessen={() => setDialog(null)}
        onFertig={(e) => { setMeldung(e.meldung); setDialog(null); }}
        onWeiter={naechsteZeile ? (e) => { setMeldung(e.meldung); setDialog({ aktion: "freigabe", id: naechsteZeile.beteiligungId }); } : undefined} />
    </Suspense> : null}
    {daten && dialog && dialogZeile && !freigabe ? (
      <Suspense fallback={<Skelettzeilen anzahl={3} />}>
        <ArbeitsraumDialog dialog={dialog.aktion} z={dialogZeile} daten={daten} fondsId={fondsId} datum={datum} schreiben={kontext.schreiben} kennzahlen={kontext.kennzahlen} schliessen={() => setDialog(null)} />
      </Suspense>
    ) : null}
  </>;
  return {
    ...abfrage,
    kontext,
    aktion,
    oeffnen,
    dialogElement,
    beiMir: (z: ArbeitsraumZeile) => freigabeBeiMir(z, kontext),
    schritte: (z: ArbeitsraumZeile) => quartalsSchritte(z, kontextFuer(z)),
    eintraege: (z: ArbeitsraumZeile) => quartalsSchritte(z, kontextFuer(z)).map((s) => eintrag(z, s)),
    /** Nächster Schritt außerhalb des Arbeitsraums (nur Schritte, die den Ablauf voranbringen). */
    naechster: (z: ArbeitsraumZeile) => {
      const s = naechsterSchritt(z, kontextFuer(z));
      return s ? { schritt: s, eintrag: eintrag(z, s) } : null;
    },
  };
}

/** Stand der Zeile in Worten: Memo, Freigaben, Meldelauf, Abfrage, nicht aktiv oder offen. */
export function Zeilenstand({ z }: { z: ArbeitsraumZeile }) {
  const t = useT();
  const w = t.runde.arbeitsraum;
  if (z.entwurf) return <Status variante="pruefung">{z.memoOffen ? w.memoOffen : z.entwurf.bewertungsfreigaben === 2
    ? t.bewertungen.freigabestand(z.entwurf.freigaben.length, 2) : w.wartet}</Status>;
  if (z.freigegeben) return <Status variante="freigegeben">{z.meldelaufId ? w.imMeldelauf : t.bewertungen.status.freigegeben}</Status>;
  if (z.abfrage) return <Status variante={z.abfrage.status === "bestaetigt" ? "freigegeben" : "pruefung"}>
    {z.abfrage.status === "offen" ? w.abfrageOffen : aufzaehlung(t.kennzahlen.fonds.abfrageStatus, z.abfrage.status)}
  </Status>;
  // Insolvente oder abgeschriebene Beteiligungen haben im Quartal keinen eigenen Bewertungsschritt.
  if (!z.aktiv) return <Status variante="entwurf">{w.nichtAktiv}</Status>;
  return <span>{w.offen}</span>;
}

function ArbeitsraumDialog({ dialog, z, daten, fondsId, datum, schreiben, kennzahlen, schliessen }: {
  dialog: ArbeitsraumAktion; z: ArbeitsraumZeile; daten: Arbeitsraum; fondsId: string; datum: string; schreiben: boolean; kennzahlen: boolean; schliessen: () => void;
}) {
  const t = useT();
  const bewertung = z.entwurf ?? z.freigegeben;
  const p = daten.pruefung?.positionen.find((x) => x.beteiligungId === z.beteiligungId);
  switch (dialog) {
    case "bogenAendern":
    case "bogen": return <RichtlinienBogen id={z.beteiligungId} organisationId={z.organisationId} organisation={z.organisation} fondsId={fondsId} stichtag={datum}
      {...(dialog === "bogenAendern" && bewertung ? { vorlageZeile: bewertung } : {})} waehrung={daten.waehrung} schliessen={schliessen} />;
    case "freierWert": return <BewertungDialog beteiligungId={z.beteiligungId} stichtag={datum} {...(z.freigegeben ? { vorlage: z.freigegeben } : {})} onSchliessen={schliessen} />;
    case "freigabe":
    case "lesen": return bewertung?.bogen ? <BewertungsbogenPanel organisation={z.organisation} zeile={bewertung} bogen={bewertung.bogen} waehrung={daten.waehrung} fondsId={fondsId} onSchliessen={schliessen} /> : null;
    case "abfrage": return z.abfrage ? <PruefDialog name={z.organisation} abfrageId={z.abfrage.id} schreiben={kennzahlen} onSchliessen={schliessen} /> : null;
    case "plan": return <AbfragePlanDialog zeile={z} schliessen={schliessen} />;
    case "aendern": return z.entwurf ? <EntwurfAendernDialog entwurf={{ ...z.entwurf, organisation: z.organisation, organisationId: z.organisationId }} onSchliessen={schliessen} /> : null;
    case "memo": return daten.pruefung && p && z.entwurf?.bewertungsrundeId
      ? <Memo rundeId={z.entwurf.bewertungsrundeId} x={p} jahresende={daten.pruefung.jahresende} pruefpflicht={daten.pruefung.pruefpflicht} onSchliessen={schliessen} /> : null;
    case "pruefung": return daten.pruefung && p && daten.pruefRundeId ? <Seitenpanel titel={t.runde.pruefungen} onSchliessen={schliessen}>
      <Bewertungspruefung pruefung={{ ...daten.pruefung, positionen: [p] }} rundeId={daten.pruefRundeId} stichtag={datum} darfBearbeiten={schreiben} />
    </Seitenpanel> : null;
  }
}
