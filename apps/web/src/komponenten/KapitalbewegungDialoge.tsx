import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button, Feld, Hinweis, Seitenpanel, Tabelle, formatDatum, Formulargruppe } from "@carraway/ui";
import { heuteIso } from "../api/datum";
import { fondsStammdaten } from "../api/fonds-stammdaten";
import { bewegungsDetails, ladeAufteilungsVorschau, type AufteilungsEingabe, type BewegungsAufteilung, type Kapitalart } from "../api/kapitalbewegungen";
import { useBuchungAnlegen } from "../api/mutationen";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { feldText } from "../i18n/fehler";
import { kapitalTexte } from "../i18n/kapitalbewegung";
import { DATENSPRACHE } from "../lib/datensprache";
import { useRechte } from "../lib/rechte";
import { formatBetragCent, formatSatz } from "../lib/zahl";
import { FehlerHinweis } from "./FehlerHinweis";
import { Skelettzeilen } from "./Skelett";
import { betragOderNichts, textOderNichts, useFormular } from "./formular";
import { AbrufZahlungen } from "./AbrufZahlungen";
import { BetragFeld } from "./BetragFeld";
import { betragRegel, datumRegel } from "../lib/feldpruefung";

function Aufteilung({ daten }: { daten: BewegungsAufteilung }) {
  const sprache = useSprache();
  const k = kapitalTexte[sprache];
  const { darf } = useRechte();
  const { fondsId, aufteilung, waehrung, verteilungsbasis } = daten;
  const ausMitteilungen = daten.verteilungsquelle === "mitteilungen";
  if (aufteilung.length === 0) {
    return (
      <Hinweis>
        {k.keine}
        {darf("verwalter", fondsId, "fondsverwaltung") ? <> <Link to="/funds/$fundId/investors" params={{ fundId: fondsId }}>{k.zeichnungenOeffnen}</Link></> : null}
      </Hinweis>
    );
  }

  return (
    <div>
      {ausMitteilungen ? <p>{k.mitteilungen}</p> : verteilungsbasis ? <p>{k.basis[verteilungsbasis]}</p> : null}
      <Tabelle
        beschriftung={k.aufteilung}
        className="app-kapitalaufteilung"
        dicht
        zeilen={aufteilung}
        zeilenSchluessel={(z) => z.organisationId}
        spalten={[
          {
            schluessel: "investor",
            kopf: k.investor,
            zelle: (z) => (
              <>
                <strong lang={DATENSPRACHE}>{z.investor}</strong>
                {!ausMitteilungen ? (
                  <span className="app-kapitalaufteilung__basis">
                    {z.zusage !== null ? <span>{k.zusage} {formatBetragCent(z.zusage, sprache, waehrung)}</span> : null}
                    {z.anteil !== null ? <span>{k.anteil} {formatSatz(z.anteil, sprache)}</span> : null}
                  </span>
                ) : null}
              </>
            ),
          },
          { schluessel: "betrag", kopf: k.betragInvestor, zahl: true, zelle: (z) => formatBetragCent(z.betrag, sprache, waehrung) },
        ]}
      />
    </div>
  );
}

export function KapitalbewegungAnlegen({ fondsId, art, waehrung, onSchliessen }: { fondsId: string; art: Kapitalart; waehrung: string; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const k = kapitalTexte[sprache];
  const stamm = useQuery({ ...fondsStammdaten(fondsId), enabled: art === "ausschuettung" });
  const wiederabrufErlaubt = art === "ausschuettung" && stamm.data?.wiederabrufErlaubt === true;
  const { werte, feld, pruefeAlle } = useFormular(() => ({ valuta: heuteIso(), faelligAm: "", betrag: "", bemerkung: "", verguetung: "", kosten: "", gewinn: "", ertraege: "", wiederabrufbar: "" }), {
    valuta: datumRegel({ pflicht: true }), betrag: betragRegel({ vorzeichen: "positiv", pflicht: true }), verguetung: betragRegel({ vorzeichen: "positiv" }), kosten: betragRegel({ vorzeichen: "positiv" }),
    gewinn: betragRegel({ vorzeichen: "positiv" }), ertraege: betragRegel({ vorzeichen: "positiv" }), wiederabrufbar: betragRegel({ vorzeichen: "positiv" }),
  });
  // Aufschlüsselung für die Mitteilung (Issue #612): Vergütung und Kosten, der Rest ist Anlage. Beträge in Cent, um Rundung zu vermeiden.
  // `beteiligung` wird auf dem Weg zur API zu `investment`.
  const inCent = (wert: string) => Math.round(Number(betragOderNichts(wert, sprache) ?? 0) * 100);
  const restCent = inCent(werte.betrag) - inCent(werte.verguetung) - inCent(werte.kosten);
  const aufgeschluesselt = art === "abruf" && (inCent(werte.verguetung) > 0 || inCent(werte.kosten) > 0);
  // Ausschüttung nach Art (Issue #614): Gewinn und Erträge, der Rest ist Kapitalrückzahlung; `ertrag` wird auf dem Weg zur API zu `income`.
  const restAusCent = inCent(werte.betrag) - inCent(werte.gewinn) - inCent(werte.ertraege);
  const ausAufgeschluesselt = art === "ausschuettung" && (inCent(werte.gewinn) > 0 || inCent(werte.ertraege) > 0);
  const ausPositionen = ausAufgeschluesselt ? [
    ...(restAusCent > 0 ? [{ art: "capital_return", betrag: (restAusCent / 100).toFixed(2) }] : []),
    ...(inCent(werte.gewinn) > 0 ? [{ art: "gain", betrag: (inCent(werte.gewinn) / 100).toFixed(2) }] : []),
    ...(inCent(werte.ertraege) > 0 ? [{ art: "ertrag", betrag: (inCent(werte.ertraege) / 100).toFixed(2) }] : []),
  ] as { art: "capital_return" | "gain" | "ertrag"; betrag: string }[] : undefined;
  const wiederabrufCent = wiederabrufErlaubt ? inCent(werte.wiederabrufbar) : 0;
  const zuViel = (aufgeschluesselt && restCent < 0) || (ausAufgeschluesselt && restAusCent < 0) || wiederabrufCent > inCent(werte.betrag);
  const positionen = aufgeschluesselt ? [
    ...(restCent > 0 ? [{ art: "beteiligung", betrag: (restCent / 100).toFixed(2) }] : []),
    ...(inCent(werte.verguetung) > 0 ? [{ art: "management_fee", betrag: (inCent(werte.verguetung) / 100).toFixed(2) }] : []),
    ...(inCent(werte.kosten) > 0 ? [{ art: "fund_expense", betrag: (inCent(werte.kosten) / 100).toFixed(2) }] : []),
  ] as { art: "beteiligung" | "management_fee" | "fund_expense"; betrag: string }[] : undefined;
  const anlegen = useBuchungAnlegen(fondsId);
  const vorschau = useMutation({ mutationFn: (eingabe: AufteilungsEingabe) => ladeAufteilungsVorschau(fondsId, eingabe) });
  const eingabe = { art, valuta: werte.valuta, ...(art === "abruf" && werte.faelligAm ? { faelligAm: werte.faelligAm } : {}), betrag: betragOderNichts(werte.betrag, sprache) ?? "" };
  const geprueft = vorschau.data && vorschau.variables.valuta === eingabe.valuta && vorschau.variables.betrag === eingabe.betrag && vorschau.variables.faelligAm === eingabe.faelligAm ? vorschau.data : null;
  const buchbar = Boolean(geprueft?.aufteilung.length);
  const fehler = anlegen.error ?? vorschau.error;
  const titel = k.anlegen[art];

  return (
    <Seitenpanel breit titel={titel} onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.schliessen}</Button>
      <Button type="submit" form="panel-komponenten-kapitalbewegungdialoge-1" beschaeftigt={vorschau.isPending || anlegen.isPending}>{buchbar ? k.buchen[art] : k.vorschau}</Button>
    </>}>
      <h2 className="cw-t-untertitel">{titel}</h2>
      <form id="panel-komponenten-kapitalbewegungdialoge-1"
        className="app-formular"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (vorschau.isPending || anlegen.isPending || !pruefeAlle()) return;
          if (!buchbar) {
            anlegen.reset();
            vorschau.mutate(eingabe);
            return;
          }
          if (zuViel) return;
          anlegen.mutate({
            typ: "fondsbewegung", ...eingabe, bemerkung: textOderNichts(werte.bemerkung),
            ...(positionen ? { positionen } : {}), ...(ausPositionen ? { positionen: ausPositionen } : {}),
            ...(wiederabrufCent > 0 ? { wiederabrufbar: (wiederabrufCent / 100).toFixed(2) } : {}),
          }, { onSuccess: onSchliessen });
        }}
      >
        <FehlerHinweis fehler={fehler} bekannt={["valuta", "betrag", "bemerkung"]} />
        <Feld label={t.bewegungen.spalten.valuta} type="date" required {...feld("valuta", feldText(t, fehler, "valuta"))} disabled={anlegen.isPending} />
        {art === "abruf" ? <Feld label={k.faellig} type="date" min={werte.valuta} {...feld("faelligAm")} value={werte.faelligAm || werte.valuta} disabled={anlegen.isPending} /> : null}
        <BetragFeld label={k.betrag(waehrung)} required {...feld("betrag", feldText(t, fehler, "betrag"))} disabled={anlegen.isPending} />
        <Feld label={k.bemerkung} maxLength={1000} {...feld("bemerkung")} fehler={feldText(t, fehler, "bemerkung")} disabled={anlegen.isPending} />
        {art === "abruf" ? (
          <Formulargruppe className="app-gruppe">
            <legend className="cw-feld__label">{k.aufschluesselung}</legend>
            <p className="app-leer-text">{k.aufschluesselungHilfe}</p>
            <div className="cw-formularraster">
              <BetragFeld label={k.verwaltungsverguetung} {...feld("verguetung")} disabled={anlegen.isPending} />
              <BetragFeld label={k.fondskosten} {...feld("kosten")} {...(aufgeschluesselt && restCent < 0 ? { fehler: k.aufschluesselungZuHoch } : {})} disabled={anlegen.isPending} />
            </div>
            {aufgeschluesselt && restCent >= 0 ? <p role="status">{k.anlageRest(formatBetragCent((restCent / 100).toFixed(2), sprache, waehrung))}</p> : null}
          </Formulargruppe>
        ) : null}
        {art === "ausschuettung" ? (
          <Formulargruppe className="app-gruppe">
            <legend className="cw-feld__label">{k.ausschuettungsarten}</legend>
            <p className="app-leer-text">{k.ausschuettungsartenHilfe}</p>
            <div className="cw-formularraster">
              <BetragFeld label={k.gewinn} {...feld("gewinn")} disabled={anlegen.isPending} />
              <BetragFeld label={k.ertraege} {...feld("ertraege")} {...(ausAufgeschluesselt && restAusCent < 0 ? { fehler: k.ausschuettungsartenZuHoch } : {})} disabled={anlegen.isPending} />
            </div>
            {ausAufgeschluesselt && restAusCent >= 0 ? <p role="status">{k.kapitalrueckzahlungRest(formatBetragCent((restAusCent / 100).toFixed(2), sprache, waehrung))}</p> : null}
            {wiederabrufErlaubt ? (
              <BetragFeld label={k.wiederabrufbar} hilfe={k.wiederabrufbarHilfe} {...feld("wiederabrufbar")} {...(wiederabrufCent > inCent(werte.betrag) ? { fehler: k.wiederabrufbarZuHoch } : {})} disabled={anlegen.isPending} />
            ) : stamm.data ? <p className="app-leer-text">{k.wiederabrufGesperrt}</p> : null}
          </Formulargruppe>
        ) : null}
        {geprueft ? <Aufteilung daten={geprueft} /> : null}
        {vorschau.isPending ? <p role="status">{t.gemeinsam.laedt}</p> : null}
        {buchbar ? <Hinweis>{k.entwuerfe.alsEntwurf}</Hinweis> : null}
      </form>
    </Seitenpanel>
  );
}

export function KapitalbewegungDetails({ fondsId, id, stand, stichtag, onSchliessen }: { fondsId: string; id: string; stand?: string; stichtag: string; onSchliessen: () => void }) {
  const sprache = useSprache();
  const t = useT();
  const k = kapitalTexte[sprache];
  const { darf } = useRechte();
  const { data, error, isPending } = useQuery(bewegungsDetails(fondsId, id));
  return (
    <Seitenpanel breit titel={k.details} onSchliessen={onSchliessen}>
      <h2 className="cw-t-untertitel">{k.details}</h2>
      {stand ? <Hinweis>{t.fondsVerwaltung.liveKapital}</Hinweis> : null}
      {isPending ? <Skelettzeilen anzahl={2} /> : null}
      <FehlerHinweis fehler={error} />
      {data ? (
        <>
          <p>{aufzaehlung(t.bewegungen.art, data.art)} · {formatDatum(data.valuta, sprache)} · {formatBetragCent(data.betrag, sprache, data.waehrung)}</p>
          {data.bemerkung ? <p lang={DATENSPRACHE}>{data.bemerkung}</p> : null}
          <Aufteilung daten={data} />
          {data.art === "abruf" && !data.storniertBewegungId ? <AbrufZahlungen id={id} fondsId={fondsId} waehrung={data.waehrung} investoren={data.aufteilung} stand={stand} stichtagVorgabe={stichtag} buchbar={!stand && !data.storniertDurchId && darf("bearbeiter", fondsId, "finanzen")} /> : null}
        </>
      ) : null}
    </Seitenpanel>
  );
}
