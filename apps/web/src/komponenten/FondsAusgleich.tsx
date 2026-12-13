import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Auswahl, Button, Feld, Hinweis, Kontrollfeld, Segment, Seitenpanel, Status, Tabelle, formatDatum, type TabelleSpalte } from "@carraway/ui";
import { heuteIso } from "../api/datum";
import {
  ausgleichMitteilungUrl, fondsAusgleiche, ladeAusgleichMitteilungsVorschau, ladeAusgleichVorschau, useAusgleichErfassen,
  useAusgleichMitteilungenFreigeben, useAusgleichStorno, type AusgleichClosing, type AusgleichEingabe, type AusgleichVorschau, type GebuchterAusgleich,
} from "../api/ausgleich";
import { useSprache, useT } from "../i18n";
import { ausgleichTexte } from "../i18n/ausgleich";
import { feldText } from "../i18n/fehler";
import { kapitalTexte } from "../i18n/kapitalbewegung";
import { DATENSPRACHE } from "../lib/datensprache";
import { useRechte } from "../lib/rechte";
import { formatBetragCent } from "../lib/zahl";
import { BetragFeld } from "./BetragFeld";
import { FehlerHinweis } from "./FehlerHinweis";
import { KapitalEntwuerfe } from "./KapitalEntwuerfe";
import { Rechenweg } from "./Rechenweg";

const ZINSMETHODEN = ["30E/360", "act/360", "act/365", "act/act"] as const;
type Dialog = { typ: "erfassen"; closing: AusgleichClosing } | { typ: "rechenweg" | "storno" | "mitteilungen"; closing: AusgleichClosing; ausgleich: GebuchterAusgleich };

/** Prozent („4“ oder „4,5“) als Bruch mit sechs Nachkommastellen; leer oder ungültig = `null`. */
function satzAusProzent(text: string): string | null {
  const zahl = Number(text.trim().replace(",", "."));
  if (!text.trim() || !Number.isFinite(zahl) || zahl <= 0 || zahl >= 100) return null;
  return (zahl / 100).toFixed(6);
}

/**
 * Ausgleich bei weiteren Closings (Issue #615): je Closing der Stand des Ausgleichs, Erfassen mit Vorschau des Rechenwegs, Storno und
 * Mitteilungen. Erfassen und Storno entstehen als Entwurf und buchen erst mit der Freigabe; die API prüft Rechte, Sperren und Vier-Augen.
 */
export default function FondsAusgleich({ fondsId, waehrung, stand }: { fondsId: string; waehrung: string; stand?: string }) {
  const sprache = useSprache();
  const a = ausgleichTexte[sprache];
  const { darf } = useRechte();
  const liste = useQuery(fondsAusgleiche(fondsId));
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const schliessen = () => setDialog(null);
  const kannBuchen = !stand && darf("bearbeiter", fondsId, "finanzen");
  const kannFreigeben = !stand && darf("freigeber", fondsId, "finanzen");
  const geld = (w: string) => formatBetragCent(w, sprache, waehrung);
  // Ohne weitere Closings gibt es nichts auszugleichen; der Abschnitt erscheint erst mit dem ersten weiteren Closing.
  if (!liste.data?.closings.length && !liste.error) return null;
  const gueltig = (c: AusgleichClosing) => c.ausgleiche.find((x) => x.storniert === null) ?? null;

  const spalten: TabelleSpalte<AusgleichClosing>[] = [
    { schluessel: "wirksamAm", kopf: a.spalten.wirksamAm, zelle: (c) => <span className="app-zahl">{formatDatum(c.wirksamAm, sprache)}</span> },
    {
      schluessel: "stand",
      kopf: a.spalten.stand,
      zelle: (c) => {
        const g = gueltig(c);
        const letzter = c.ausgleiche[c.ausgleiche.length - 1];
        if (c.storniert) return <Status variante="entwurf">{a.stand.closingStorniert}</Status>;
        if (g) return <>{<Status variante="freigegeben">{a.stand.gebucht(formatDatum(g.valuta, sprache))}</Status>}{g.stornoWartet ? <> <Status variante="pruefung">{a.stand.stornoWartet}</Status></> : null}</>;
        if (c.entwurfId) return <Status variante="pruefung">{a.stand.entwurf}</Status>;
        return (
          <>
            {letzter?.storniert ? <><Status variante="entwurf">{a.stand.storniert(formatDatum(letzter.storniert.valuta, sprache))}</Status> </> : null}
            <span className="app-leer-text">{c.ausgleichMoeglich ? a.stand.offen : a.stand.nichtMoeglich}</span>
          </>
        );
      },
    },
    { schluessel: "betrag", kopf: a.spalten.betrag, zahl: true, zelle: (c) => { const g = gueltig(c); return g ? geld(g.betrag) : ""; } },
    {
      schluessel: "aktion",
      kopf: a.spalten.aktion,
      zelle: (c) => {
        const datum = formatDatum(c.wirksamAm, sprache);
        const g = gueltig(c);
        return (
          <div className="app-aktionen__knoepfe">
            {kannBuchen && c.ausgleichMoeglich ? <Button variante="sekundaer" aria-label={a.erfassenFuer(datum)} onClick={() => setDialog({ typ: "erfassen", closing: c })}>{a.erfassen}</Button> : null}
            {g ? <Button variante="ruhig" aria-label={a.rechenwegFuer(datum)} onClick={() => setDialog({ typ: "rechenweg", closing: c, ausgleich: g })}>{a.rechenweg}</Button> : null}
            {g ? <Button variante="ruhig" aria-label={a.mitteilungenFuer(datum)} onClick={() => setDialog({ typ: "mitteilungen", closing: c, ausgleich: g })}>{a.mitteilungen}</Button> : null}
            {g && kannBuchen && g.stornierbar && !g.stornoWartet ? <Button variante="ruhig" aria-label={a.stornierenFuer(datum)} onClick={() => setDialog({ typ: "storno", closing: c, ausgleich: g })}>{a.stornieren}</Button> : null}
          </div>
        );
      },
    },
  ];

  return (
    <section className="app-karte" aria-labelledby="ausgleich-titel">
      <div className="app-karte__kopf">
        <h2 id="ausgleich-titel" className="cw-t-untertitel app-karte__titel">{a.titel}</h2>
      </div>
      <p className="app-leer-text">{a.beschreibung}</p>
      <FehlerHinweis fehler={liste.error} />
      <KapitalEntwuerfe fondsId={fondsId} waehrung={waehrung} stand={stand} arten={["fonds_ausgleich", "fonds_ausgleich_storno"]} />
      {liste.data ? <Tabelle dicht beschriftung={a.tabelle} spalten={spalten} zeilen={liste.data.closings} zeilenSchluessel={(c) => c.id} /> : null}
      {dialog?.typ === "erfassen" && kannBuchen ? <AusgleichErfassen fondsId={fondsId} waehrung={waehrung} closing={dialog.closing} onSchliessen={schliessen} /> : null}
      {dialog?.typ === "rechenweg" ? <AusgleichRechenweg ausgleich={dialog.ausgleich} closing={dialog.closing} waehrung={waehrung} onSchliessen={schliessen} /> : null}
      {dialog?.typ === "storno" && kannBuchen ? <AusgleichStorno fondsId={fondsId} ausgleich={dialog.ausgleich} waehrung={waehrung} onSchliessen={schliessen} /> : null}
      {dialog?.typ === "mitteilungen" ? <AusgleichMitteilungen fondsId={fondsId} ausgleich={dialog.ausgleich} kannFreigeben={kannFreigeben} stand={stand} onSchliessen={schliessen} /> : null}
    </section>
  );
}

/** Ergebnis je Investor und je Posten; dieselbe Darstellung für die Vorschau und den gebuchten Ausgleich. */
function InvestorTabelle({ zeilen, waehrung }: { zeilen: AusgleichVorschau["investoren"]; waehrung: string }) {
  const sprache = useSprache();
  const v = ausgleichTexte[sprache].vorschau;
  const geld = (w: string) => formatBetragCent(w, sprache, waehrung);
  const spalten: TabelleSpalte<AusgleichVorschau["investoren"][number]>[] = [
    { schluessel: "investor", kopf: v.investor, zelle: (z) => <span lang={DATENSPRACHE}>{z.investor}</span> },
    { schluessel: "kapital", kopf: v.kapital, zahl: true, zelle: (z) => geld(z.ausgleichKapital) },
    { schluessel: "kosten", kopf: v.kosten, zahl: true, zelle: (z) => geld(z.ausgleichKosten) },
    { schluessel: "zins", kopf: v.zins, zahl: true, zelle: (z) => geld(z.ausgleichszins) },
    { schluessel: "zahlung", kopf: v.zahlung, zahl: true, zelle: (z) => <strong>{geld(z.zahlung)}</strong> },
  ];
  return <Tabelle dicht beschriftung={v.investoren} spalten={spalten} zeilen={zeilen} zeilenSchluessel={(z) => z.organisationId} />;
}

function AusgleichErfassen({ fondsId, waehrung, closing, onSchliessen }: { fondsId: string; waehrung: string; closing: AusgleichClosing; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const a = ausgleichTexte[sprache];
  const f = a.formular;
  const v = a.vorschau;
  const [valuta, setValuta] = useState(heuteIso() > closing.wirksamAm ? heuteIso() : closing.wirksamAm);
  const [mitZins, setMitZins] = useState(true);
  const [satz, setSatz] = useState("");
  const [methode, setMethode] = useState<(typeof ZINSMETHODEN)[number]>("act/365");
  const [ab, setAb] = useState("");
  const [bis, setBis] = useState(closing.wirksamAm);
  const [basis, setBasis] = useState<"abrufe" | "abrufe_und_kosten">("abrufe");
  const [bemerkung, setBemerkung] = useState("");
  const erfassen = useAusgleichErfassen(fondsId);
  const vorschau = useMutation({ mutationFn: (json: AusgleichEingabe) => ladeAusgleichVorschau(fondsId, json) });
  const eingabe: AusgleichEingabe = {
    closingId: closing.id,
    valuta,
    ...(mitZins ? { zinsvorgabe: { satz: satzAusProzent(satz) ?? "", methode, bis, basis, ...(ab ? { ab } : {}) } } : {}),
    ...(bemerkung.trim() ? { bemerkung: bemerkung.trim() } : {}),
  };
  const schluesselVon = (e: AusgleichEingabe) => JSON.stringify({ ...e, bemerkung: undefined });
  const geprueft = vorschau.data && vorschau.variables && schluesselVon(vorschau.variables) === schluesselVon(eingabe) ? vorschau.data : null;
  const fehler = erfassen.error ?? vorschau.error;
  const geld = (w: string) => formatBetragCent(w, sprache, waehrung);
  // Der am Closing vereinbarte Betrag steht nur zum Vergleich unter der Tabelle; so bleibt die Zahlung auch im schmalen Panel sichtbar.
  const vereinbart = (geprueft?.investoren ?? []).filter((i) => i.ausgleichVereinbart !== null);
  return (
    <Seitenpanel titel={f.titel} onSchliessen={onSchliessen} breit hauptaktion={<Button type="submit" form="panel-fondsausgleich-1" beschaeftigt={vorschau.isPending || erfassen.isPending}>{geprueft ? f.vorlegen : f.vorschau}</Button>}>
      <h2 className="cw-t-untertitel">{f.titel}</h2>
      <p className="app-leer-text">{f.einleitung(formatDatum(closing.wirksamAm, sprache))}</p>
      <form id="panel-fondsausgleich-1"
        className="app-formular"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (vorschau.isPending || erfassen.isPending) return;
          if (!geprueft) vorschau.mutate(eingabe);
          else erfassen.mutate(eingabe, { onSuccess: onSchliessen });
        }}
      >
        <FehlerHinweis fehler={fehler} bekannt={["valuta", "zinsvorgabe.bis", "zinsvorgabe.ab", "zinsvorgabe.satz", "bemerkung"]} />
        <Feld label={f.valuta} hilfe={f.valutaHilfe} type="date" required min={closing.wirksamAm} value={valuta} onChange={(e) => setValuta(e.target.value)} fehler={feldText(t, fehler, "valuta")} />
        <Kontrollfeld label={f.mitZins} checked={mitZins} onChange={(e) => setMitZins(e.target.checked)} />
        {mitZins ? (
          <>
            <div className="cw-formularraster">
              <BetragFeld label={f.satz} required value={satz} onChange={(e) => setSatz(e.target.value)} fehler={feldText(t, fehler, "zinsvorgabe.satz")} />
              <Auswahl label={f.methode} value={methode} onChange={(e) => setMethode(e.target.value as typeof methode)}>
                {ZINSMETHODEN.map((m) => <option key={m} value={m}>{m}</option>)}
              </Auswahl>
            </div>
            <div className="cw-formularraster">
              <Feld label={f.ab} hilfe={f.abHilfe} type="date" value={ab} onChange={(e) => setAb(e.target.value)} fehler={feldText(t, fehler, "zinsvorgabe.ab")} />
              <Feld label={f.bis} type="date" required min={closing.wirksamAm} value={bis} onChange={(e) => setBis(e.target.value)} fehler={feldText(t, fehler, "zinsvorgabe.bis")} />
            </div>
            <div className="app-gruppe">
              <span className="cw-feld__label" id="ausgleich-basis">{f.basis}</span>
              <Segment<"abrufe" | "abrufe_und_kosten"> aria-labelledby="ausgleich-basis" value={basis} onChange={setBasis} options={[{ wert: "abrufe", label: f.basisWerte.abrufe! }, { wert: "abrufe_und_kosten", label: f.basisWerte.abrufe_und_kosten! }]} />
            </div>
          </>
        ) : null}
        <Feld label={f.bemerkung} maxLength={1000} value={bemerkung} onChange={(e) => setBemerkung(e.target.value)} fehler={feldText(t, fehler, "bemerkung")} />
        {vorschau.data && !geprueft ? <Hinweis>{f.geaendert}</Hinweis> : null}
        {geprueft ? (
          <>
            <p><strong>{v.summe(geld(geprueft.betrag))}</strong></p>
            <p className="app-leer-text">{v.vorzeichen}</p>
            <InvestorTabelle zeilen={geprueft.investoren} waehrung={waehrung} />
            {vereinbart.length ? (
              <p className="app-leer-text">
                {v.vereinbart}: {vereinbart.map((i, n) => <span key={i.organisationId}>{n ? "; " : ""}<span lang={DATENSPRACHE}>{i.investor}</span> {geld(i.ausgleichVereinbart!)}</span>)}
              </p>
            ) : null}
            <Tabelle
              dicht
              beschriftung={v.posten}
              zeilen={geprueft.ausgleichsposten}
              zeilenSchluessel={(p) => p.id}
              spalten={[
                { schluessel: "posten", kopf: v.postenSpalte, zelle: (p) => v.postenArt[p.art] ?? p.art },
                { schluessel: "valuta", kopf: v.valuta, zelle: (p) => <span className="app-zahl">{formatDatum(p.valuta, sprache)}</span> },
                { schluessel: "betrag", kopf: v.betrag, zahl: true, zelle: (p) => geld(p.betrag) },
                { schluessel: "formel", kopf: v.formel, zelle: (p) => <span className="app-zahl">{p.zinsFormel ?? "–"}</span> },
              ]}
            />
            <Rechenweg titel={a.rechenweg} schritte={geprueft.schritte} />
          </>
        ) : null}
        {vorschau.isPending ? <p role="status">{t.gemeinsam.laedt}</p> : null}
        <div>
          {geprueft ? <Hinweis>{kapitalTexte[sprache].entwuerfe.alsEntwurf}</Hinweis> : null}
          
        </div>
      </form>
    </Seitenpanel>
  );
}

function AusgleichRechenweg({ ausgleich, closing, waehrung, onSchliessen }: { ausgleich: GebuchterAusgleich; closing: AusgleichClosing; waehrung: string; onSchliessen: () => void }) {
  const sprache = useSprache();
  const a = ausgleichTexte[sprache];
  const v = a.vorschau;
  const geld = (w: string) => formatBetragCent(w, sprache, waehrung);
  const titel = a.rechenwegFuer(formatDatum(closing.wirksamAm, sprache));
  return (
    <Seitenpanel titel={titel} onSchliessen={onSchliessen} breit>
      <h2 className="cw-t-untertitel">{titel}</h2>
      <p>{a.stand.gebucht(formatDatum(ausgleich.valuta, sprache))} · {v.summe(geld(ausgleich.betrag))}</p>
      {ausgleich.bemerkung ? <p lang={DATENSPRACHE}>{ausgleich.bemerkung}</p> : null}
      <p className="app-leer-text">{v.vorzeichen}</p>
      <Tabelle
        dicht
        beschriftung={v.investoren}
        zeilen={ausgleich.investoren}
        zeilenSchluessel={(z) => z.organisationId}
        spalten={[
          { schluessel: "investor", kopf: v.investor, zelle: (z) => <span lang={DATENSPRACHE}>{z.investor ?? z.organisationId}</span> },
          { schluessel: "kapital", kopf: v.kapital, zahl: true, zelle: (z) => geld(z.ausgleichKapital) },
          { schluessel: "kosten", kopf: v.kosten, zahl: true, zelle: (z) => geld(z.ausgleichKosten) },
          { schluessel: "zins", kopf: v.zins, zahl: true, zelle: (z) => geld(z.ausgleichszins) },
          { schluessel: "zahlung", kopf: v.zahlung, zahl: true, zelle: (z) => <strong>{geld(z.zahlung)}</strong> },
        ]}
      />
      <Rechenweg titel={a.rechenweg} schritte={ausgleich.schritte as Parameters<typeof Rechenweg>[0]["schritte"]} />
    </Seitenpanel>
  );
}

function AusgleichStorno({ fondsId, ausgleich, waehrung, onSchliessen }: { fondsId: string; ausgleich: GebuchterAusgleich; waehrung: string; onSchliessen: () => void }) {
  const sprache = useSprache();
  const a = ausgleichTexte[sprache];
  const storno = useAusgleichStorno(fondsId);
  const [grund, setGrund] = useState("");
  return (
    <Seitenpanel titel={a.storno.titel} onSchliessen={onSchliessen} hauptaktion={<Button type="submit" form="panel-fondsausgleich-2" variante="gefahr" beschaeftigt={storno.isPending} disabled={!grund.trim()}>{a.storno.buchen}</Button>}>
      <h2 className="cw-t-untertitel">{a.storno.titel}</h2>
      <p>{a.stand.gebucht(formatDatum(ausgleich.valuta, sprache))} · {formatBetragCent(ausgleich.betrag, sprache, waehrung)}</p>
      <Hinweis>{a.storno.text}</Hinweis>
      <form id="panel-fondsausgleich-2"
        className="app-formular"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!grund.trim() || storno.isPending) return;
          storno.mutate({ ausgleichId: ausgleich.id, grund: grund.trim() }, { onSuccess: onSchliessen });
        }}
      >
        <FehlerHinweis fehler={storno.error} />
        <Feld label={a.storno.grund} required maxLength={500} value={grund} onChange={(e) => setGrund(e.target.value)} />
        <div>
          <Hinweis>{kapitalTexte[sprache].entwuerfe.alsEntwurf}</Hinweis>
          
        </div>
      </form>
    </Seitenpanel>
  );
}

function AusgleichMitteilungen({ fondsId, ausgleich, kannFreigeben, stand, onSchliessen }: { fondsId: string; ausgleich: GebuchterAusgleich; kannFreigeben: boolean; stand?: string | undefined; onSchliessen: () => void }) {
  const uiSprache = useSprache();
  const m = ausgleichTexte[uiSprache].mitteilung;
  const [sprache, setSprache] = useState<"de" | "en">(uiSprache);
  const freigeben = useAusgleichMitteilungenFreigeben(fondsId);
  const vorschau = useMutation({
    mutationFn: () => ladeAusgleichMitteilungsVorschau(fondsId, ausgleich.id, sprache),
    onSuccess: (pdf) => {
      if (typeof URL.createObjectURL !== "function") return;
      const url = URL.createObjectURL(pdf);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
  });
  const wissensstand = stand ?? new Date().toISOString();
  return (
    <Seitenpanel titel={m.titel} onSchliessen={onSchliessen} hauptaktion={!ausgleich.mitteilungen.length && kannFreigeben ? <Button type="submit" form="panel-fondsausgleich-mitteilungen" beschaeftigt={freigeben.isPending}>{m.freigeben}</Button> : undefined}>
      <h2 className="cw-t-untertitel">{m.titel}</h2>
      <p className="app-leer-text">{m.text}</p>
      <FehlerHinweis fehler={freigeben.error ?? vorschau.error} />
      {ausgleich.mitteilungen.length ? (
        <div className="app-gruppe">
          <h3 className="cw-t-label">{m.freigegeben}</h3>
          <ul>
            {ausgleich.mitteilungen.map((d) => <li key={d.id}><a download href={ausgleichMitteilungUrl(fondsId, d.id, "9999-12-31", wissensstand)} lang={DATENSPRACHE}>{d.dateiName}</a></li>)}
          </ul>
        </div>
      ) : (
        <form
          id="panel-fondsausgleich-mitteilungen"
          className="app-formular"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            freigeben.mutate({ ausgleichId: ausgleich.id, sprache }, { onSuccess: onSchliessen });
          }}
        >
          <div className="app-gruppe">
            <span className="cw-feld__label" id="ausgleich-sprache">{m.sprache}</span>
            <Segment<"de" | "en"> aria-labelledby="ausgleich-sprache" value={sprache} onChange={setSprache} options={[{ wert: "de", label: m.sprachen.de }, { wert: "en", label: m.sprachen.en }]} />
          </div>
          <div className="app-aktionen__knoepfe">
            <Button type="button" variante="sekundaer" beschaeftigt={vorschau.isPending} onClick={() => vorschau.mutate()}>{m.vorschau}</Button>
          </div>
        </form>
      )}
    </Seitenpanel>
  );
}
