import { KeinFonds } from "./Platzhalter";
import { FondsMeta } from "../komponenten/FondsMeta";
import { useState } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Button, Feld, Seitenkopf, Status, Tabelle, formatDatum, type StatusVariante, type TabelleSpalte, Leer } from "@carraway/ui";
import { fondsListe, zinslaufListe, type ZinslaufZeile } from "../api/abfragen";
import { heuteIso } from "../api/datum";
import { useZinslaufAnlegen } from "../api/mutationen";
import { Seitenpanel } from "@carraway/ui";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { NurLesen } from "../komponenten/NurLesen";
import { useFormular } from "../komponenten/formular";
import { datumRegel } from "../lib/feldpruefung";
import { feldText } from "../i18n/fehler";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { ZinsReiter } from "../komponenten/FondsBereiche";
import { useRechte } from "../lib/rechte";
import { formatBetragCent } from "../lib/zahl";
import { formatZeitpunkt } from "../lib/zeit";
import { merkeFonds } from "../zustand";
import { zinslaufHinweise } from "../lib/zinslaufHinweise";

const route = getRouteApi("/funds/$fundId/interest-runs");

export const LAUF_STATUS: Record<string, StatusVariante> = { berechnet: "entwurf", geprueft: "pruefung", freigegeben: "pruefung", gebucht: "freigegeben", verworfen: "fehlt" };

export function ZinslaeufeSeite() {
  const t = useT();
  const { data: fonds } = useSuspenseQuery(fondsListe());
  const { fundId } = route.useParams();
  const gewaehlt = fonds.find((f) => f.id === fundId);
  if (!gewaehlt) return <KeinFonds titel={t.zinslaeufe.titel} />;
  return <ZinslaeufeFuerFonds key={gewaehlt.id} fondsId={gewaehlt.id} fondsName={gewaehlt.name} />;
}

function ZinslaeufeFuerFonds({ fondsId, fondsName }: { fondsId: string; fondsName: string }) {
  const t = useT();
  const sprache = useSprache();
  const z = t.zinslaeufe;
  const { data: laeufe } = useSuspenseQuery(zinslaufListe(fondsId));
  const { darf } = useRechte();
  const [neu, setNeu] = useState(false);
  merkeFonds(fondsId);

  const spalten: TabelleSpalte<ZinslaufZeile>[] = [
    {
      schluessel: "stichtag",
      kopf: z.spalten.stichtag,
      zeilenZiel: true,
      zelle: (l) => (
        <Link className="cw-tabelle__name" to="/interest-runs/$id" params={{ id: l.id }} aria-label={z.oeffnenFuer(formatDatum(l.stichtag, sprache))}>
          {formatDatum(l.stichtag, sprache)}
        </Link>
      ),
    },
    { schluessel: "status", kopf: z.spalten.status, zelle: (l) => <Status variante={LAUF_STATUS[l.status] ?? "entwurf"}>{aufzaehlung(t.zinslauf.schritte, l.status === "verworfen" ? "" : l.status) || t.zinslauf.akteure.verworfen}</Status> },
    { schluessel: "positionen", kopf: z.spalten.positionen, zahl: true, zelle: (l) => String(l.anzahlPositionen) },
    { schluessel: "summe", kopf: z.spalten.summe, zahl: true, zelle: (l) => formatBetragCent(l.summeGebucht, sprache) },
    { schluessel: "berechnet", kopf: z.spalten.berechnet, zelle: (l) => formatZeitpunkt(l.berechnetAm, sprache) },
  ];

  const liste = (
    <section className="app-karte" aria-label={z.etikett}>
      {laeufe.length === 0 ? <Leer titel={z.keine} beschreibung={z.keineHilfe} /> : <Tabelle dicht beschriftung={z.liste} spalten={spalten} zeilen={laeufe} zeilenSchluessel={(l) => l.id} />}
    </section>
  );
  return (
    <div className="app-seite">
      <Seitenkopf
        meta={<FondsMeta fondsId={fondsId} name={fondsName} />}
        titel={z.titel}
        aktionen={darf("bearbeiter", fondsId, "finanzen") ? <Button onClick={() => setNeu(true)}>{z.neu}</Button> : undefined}
      />
      <NurLesen fondsId={fondsId} bereich="finanzen" />
      {darf("betrachter", fondsId, "portfolio") ? <ZinsReiter aktiv="zinslaeufe" fondsId={fondsId}>{liste}</ZinsReiter> : liste}
      {neu ? <NeuerLaufDialog fondsId={fondsId} onSchliessen={() => setNeu(false)} /> : null}
    </div>
  );
}

/** Neuer Zinslauf; nach dem Berechnen öffnet sich der Lauf. */
function NeuerLaufDialog({ fondsId, onSchliessen }: { fondsId: string; onSchliessen: () => void }) {
  const t = useT();
  const f = t.zinslaeufe.form;
  const anlegen = useZinslaufAnlegen();
  const navigate = route.useNavigate();
  const qc = useQueryClient();
  const { werte, feld, pruefeAlle } = useFormular({ stichtag: heuteIso() }, { stichtag: datumRegel({ pflicht: true }) });
  return (
    <Seitenpanel titel={f.titel} onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.abbrechen}</Button>
      <Button type="submit" form="panel-seiten-zinslaeufe-1" beschaeftigt={anlegen.isPending}>
        {f.berechnen}
      </Button>
    </>}>
      <h2 className="cw-t-untertitel">{f.titel}</h2>
      <p className="app-leer-text">{f.beschreibung}</p>
      <form id="panel-seiten-zinslaeufe-1"
        className="app-formular"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!pruefeAlle()) return;
          anlegen.mutate({ fondsId, stichtag: werte.stichtag }, {
            onSuccess: (antwort) => {
              // Nur diese Antwort nennt die Darlehen ohne Konditionen; die Seite des Laufs zeigt sie weiter an.
              const lauf = antwort as unknown as { id: string; hinweise: { ohneKonditionen: string[] } };
              qc.setQueryData(zinslaufHinweise(lauf.id), lauf.hinweise.ohneKonditionen);
              void navigate({ to: "/interest-runs/$id", params: { id: lauf.id } });
            },
          });
        }}
      >
        <FehlerHinweis fehler={anlegen.error} bekannt={["stichtag", "fondsId"]} />
        <Feld label={f.stichtag} type="date" hilfe={f.stichtagHilfe} {...feld("stichtag", feldText(t, anlegen.error, "stichtag"))} />
      </form>
    </Seitenpanel>
  );
}
