import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Auswahl, Button, Feld, Segment, Status, Tabelle, formatDatum, type StatusVariante, type TabelleSpalte, Leer } from "@carraway/ui";
import { BeteiligungsWahl, mitBeteiligungsSuche } from "./BeteiligungsWahl";
import { fondsUebersicht, berichtListe, type BerichtZeile } from "../api/abfragen";
import { useBerichtAnlegen } from "../api/mutationen";
import { feldCodeText, feldText } from "../i18n/fehler";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { feldpruefungTexte } from "../i18n/feldpruefung";
import { anlegbareArten, FORMATE, SICHT_ARTEN, stufenNamen, type Berichtsart } from "../lib/berichte";
import { useNamen } from "../lib/namen";
import { formatZeitpunkt } from "../lib/zeit";
import { quartalsendeBis } from "../lib/kennzahlen";
import { datumDesStands, standAusDatum } from "../lib/wissensstand";
import { Seitenpanel } from "@carraway/ui";
import { FehlerHinweis } from "./FehlerHinweis";
import { useFormular } from "./formular";
import { Skelettzeilen } from "./Skelett";
import { FONDS_SICHT, istWaehrungscode, sichtAnfrage, WaehrungssichtWahl, type SichtZustand } from "./WaehrungssichtWahl";

export const BERICHT_STATUS: Record<string, StatusVariante> = { entwurf: "entwurf", geprueft: "pruefung", freigegeben: "freigegeben" };
const FELDER = ["art", "format", "fondsId", "beteiligungId", "stichtag", "sprache", "stand", "waehrungssicht", "vergleichswaehrung"];

/**
 * Berichte des Fonds mit Status und aktueller Stufe. Die Aktion „Bericht anlegen“ steht im Kopf der Seite, der Leerzustand wiederholt sie nicht.
 * Ein Stichtag in der Adresse (Link von Quartal, Issue #647) zeigt nur Berichte zu diesem Stichtag, wie die Zelle auf Quartal zählt.
 */
export function BerichteListe({ fondsId, stichtag }: { fondsId: string; stichtag?: string | undefined }) {
  const t = useT();
  const sprache = useSprache();
  const l = t.bericht.liste;
  const navigate = useNavigate();
  const { data: alle, error, isPending } = useQuery(berichtListe(fondsId));
  const data = alle && stichtag ? alle.filter((z) => z.stichtag === stichtag || z.stichtag === quartalsendeBis(stichtag)) : alle;
  const zeilen = data ?? [];
  const person = useNamen(zeilen.map((z) => z.erstelltVon));

  const spalten: TabelleSpalte<BerichtZeile>[] = [
    {
      schluessel: "art",
      kopf: l.spalten.art,
      zeilenZiel: true,
      zelle: (z) => (
        <Link className="cw-tabelle__name" to="/reports/$id" params={{ id: z.id }} aria-label={l.oeffnen(aufzaehlung(t.bericht.art, z.art), formatDatum(z.stichtag, sprache))}>
          {aufzaehlung(t.bericht.art, z.art)}
        </Link>
      ),
    },
    { schluessel: "stichtag", kopf: l.spalten.stichtag, zelle: (z) => <span className="app-zahl">{formatDatum(z.stichtag, sprache)}</span> },
    { schluessel: "sprache", kopf: l.spalten.sprache, zelle: (z) => aufzaehlung(t.bericht.sprachen, z.sprache) },
    { schluessel: "status", kopf: l.spalten.status, zelle: (z) => <Status variante={BERICHT_STATUS[z.status] ?? "entwurf"}>{aufzaehlung(t.bericht.status, z.status)}</Status> },
    {
      schluessel: "stufe",
      kopf: l.spalten.stufe,
      zelle: (z) => {
        const stufen = stufenNamen(z);
        const name = stufen[z.naechsteStufe];
        return z.status === "freigegeben" || name === undefined ? l.abgeschlossen : l.stufe(z.naechsteStufe + 1, stufen.length, name);
      },
    },
    { schluessel: "erstellt", kopf: l.spalten.erstellt, zelle: (z) => `${person(z.erstelltVon) ?? ""}, ${formatZeitpunkt(z.erstelltAm, sprache)}` },
  ];

  return (
    <div className="app-karte">
      <p className="app-leer-text">{l.beschreibung}</p>
      {isPending ? <Skelettzeilen anzahl={3} /> : null}
      {error ? <FehlerHinweis fehler={error} /> : null}
      {data && data.length === 0 ? <Leer titel={l.keine} beschreibung={l.keineHilfe} filterZuruecksetzen={stichtag && alle?.length ? () => void navigate({ to: ".", search: (s: Record<string, unknown>) => ({ ...s, stichtag: undefined }), replace: true }) : undefined} /> : null}
      {data && data.length > 0 ? <Tabelle beschriftung={l.tabelle} spalten={spalten} zeilen={data} zeilenSchluessel={(z) => z.id} /> : null}
    </div>
  );
}

export function BerichtDialog({ fondsId, stichtag, stand, onSchliessen }: { fondsId: string; stichtag: string | undefined; stand: string | undefined; onSchliessen: () => void }) {
  const t = useT();
  const uiSprache = useSprache();
  const f = t.bericht.neu;
  const anlegen = useBerichtAnlegen();
  const navigate = useNavigate();
  const { werte, setWerte, feld } = useFormular({ art: "fondsbericht", stichtag: "", format: "pdf", beteiligungId: "", stand: "" });
  const [sprache, setSprache] = useState<"de" | "en">(uiSprache);
  const [standFehler, setStandFehler] = useState<string | undefined>();
  const [sicht, setSicht] = useState<SichtZustand>(FONDS_SICHT);
  const [sichtFehler, setSichtFehler] = useState<string | undefined>();
  const art = werte.art as Berichtsart;
  const formate = FORMATE[art];
  const format = formate.includes(werte.format as "pdf" | "xlsx") ? werte.format : "pdf";
  const mitBeteiligung = art === "quartalsbericht";
  const auswahl = useQuery({ ...fondsUebersicht(fondsId, stichtag, stand), enabled: mitBeteiligung });
  const beteiligungen = auswahl.data?.beteiligungen ?? [];
  // Bei wenigen Beteiligungen gilt die erste als vorgewählt; mit Suchfeld muss die Person eine wählen.
  const beteiligungId = beteiligungen.find((eintrag) => eintrag.id === werte.beteiligungId)?.id ?? (mitBeteiligungsSuche(beteiligungen.length) ? undefined : beteiligungen[0]?.id);
  const fehler = (name: string) => feldText(t, anlegen.error, name);

  function absenden() {
    if (mitBeteiligung && !beteiligungId) return;
    // Wissensstand nur als Datum (Tagesende); heute heißt „jetzt“. Ein Tag in der Zukunft geht gar nicht erst an die API.
    const stand = standAusDatum(werte.stand);
    if (stand === "zukunft") {
      setStandFehler(feldCodeText(t, "knowledge_date_in_future"));
      return;
    }
    setStandFehler(undefined);
    // Die Währungssicht gilt nur für Berichte mit Zeilen je Beteiligung; Vergleich braucht einen gültigen Währungscode.
    const mitSicht = SICHT_ARTEN.includes(art) && sicht.sicht !== "fonds";
    if (mitSicht && sicht.sicht === "vergleich" && !istWaehrungscode(sicht.vergleich)) {
      setSichtFehler(feldpruefungTexte[uiSprache].waehrung);
      return;
    }
    setSichtFehler(undefined);
    anlegen.mutate(
      {
        art,
        format: format as "pdf" | "xlsx",
        sprache,
        ...(mitBeteiligung && beteiligungId ? { beteiligungId } : { fondsId }),
        ...(werte.stichtag && art !== "gremienvorlage" ? { stichtag: werte.stichtag } : {}),
        ...(stand ? { stand } : {}),
        ...(mitSicht ? sichtAnfrage(sicht) : {}),
      },
      { onSuccess: (neu) => void navigate({ to: "/reports/$id", params: { id: neu.id } }) },
    );
  }

  return (
    <Seitenpanel titel={f.titel} onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.abbrechen}</Button>
      <Button type="submit" form="panel-komponenten-berichteliste-1" beschaeftigt={anlegen.isPending} disabled={(mitBeteiligung && (!beteiligungId || auswahl.isError))}>
            {f.anlegen}
          </Button>
    </>}>
      <h2 className="cw-t-untertitel">{f.titel}</h2>
      <p className="app-leer-text">{f.beschreibung}</p>
      <form id="panel-komponenten-berichteliste-1"
        className="app-formular"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          absenden();
        }}
      >
        <FehlerHinweis fehler={anlegen.error} bekannt={FELDER} />
        <Auswahl label={f.art} {...feld("art")} fehler={fehler("art")}>
          {anlegbareArten().map((a) => (
            <option key={a} value={a}>
              {aufzaehlung(t.bericht.art, a)}
            </option>
          ))}
        </Auswahl>
        {mitBeteiligung ? (
          auswahl.isPending ? <Skelettzeilen anzahl={1} /> : auswahl.isError ? (
            <div>
              <FehlerHinweis fehler={auswahl.error} />
              <Button variante="sekundaer" onClick={() => void auswahl.refetch()}>{t.gemeinsam.erneutVersuchen}</Button>
            </div>
          ) : beteiligungen.length > 0 ? (
            <BeteiligungsWahl
              label={f.beteiligung}
              name="beteiligungId"
              fondsId={fondsId}
              beteiligungen={beteiligungen}
              wert={beteiligungId ?? ""}
              onWahl={(id) => setWerte((alt) => ({ ...alt, beteiligungId: id }))}
              fehler={fehler("beteiligungId")}
            />
          ) : (
            <p className="app-leer-text">{f.keineBeteiligung}</p>
          )
        ) : null}
        {formate.length > 1 ? (
          <Auswahl label={f.format} {...feld("format")} value={format} fehler={fehler("format")}>
            {formate.map((x) => (
              <option key={x} value={x}>
                {x === "pdf" ? "PDF" : "Excel"}
              </option>
            ))}
          </Auswahl>
        ) : null}
        <Feld label={f.stichtag} type="date" hilfe={art === "pai_erklaerung" ? f.stichtagHilfePai : f.stichtagHilfe} disabled={art === "gremienvorlage"} {...feld("stichtag")} fehler={fehler("stichtag")} />
        <div className="app-gruppe">
          <span className="cw-feld__label" id="bericht-sprache">
            {f.sprache}
          </span>
          <Segment<"de" | "en">
            aria-labelledby="bericht-sprache"
            value={sprache}
            onChange={setSprache}
            options={[
              { wert: "de", label: aufzaehlung(t.bericht.sprachen, "de") },
              { wert: "en", label: aufzaehlung(t.bericht.sprachen, "en") },
            ]}
          />
        </div>
        {SICHT_ARTEN.includes(art) ? (
          <WaehrungssichtWahl
            id="bericht"
            wert={sicht}
            onChange={setSicht}
            texte={{ beschriftung: f.waehrung, fonds: t.berichte.sicht.fonds, lokal: t.berichte.sicht.lokal, vergleich: t.berichte.sicht.vergleich, vergleichswaehrung: f.vergleichswaehrung, hilfe: f.waehrungHilfe }}
            fehler={sichtFehler && !istWaehrungscode(sicht.vergleich) ? sichtFehler : fehler("vergleichswaehrung")}
          />
        ) : null}
        <Feld label={f.stand} type="date" max={datumDesStands(new Date().toISOString())} hilfe={f.standHilfe} {...feld("stand")} fehler={standFehler ?? fehler("stand")} />
      </form>
    </Seitenpanel>
  );
}
