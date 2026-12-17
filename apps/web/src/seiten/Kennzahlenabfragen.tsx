import { alle } from "../erweiterung";
import { Bereichskopf } from "../komponenten/Bereichskopf";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Formulargruppe, Kontrollfeld, Auswahl, BellIcon, Button, ChartLineUpIcon, Feld, formatDatum, Hinweis, ListChecksIcon, Status, Tabelle, Tabs, Textbereich, type MenueEintrag, type StatusVariante, type TabelleSpalte } from "@carraway/ui";
import { useTabs } from "../lib/tabs";
import { api, auspacken } from "../api/client";
import { heuteIso } from "../api/datum";
import {
  kennzahlAbfrage,
  kennzahlAbfragen,
  kennzahlKatalog,
  kennzahlUebersicht,
  useAbfrageAnlegen,
  useAbfrageBestaetigen,
  useAbfrageWiderrufen,
  useNeuerLink,
  useWertBestaetigen,
  useWertVerwerfen,
  type AbfrageZeile,
  type Link as AbfrageLink,
  type Uebersicht,
} from "../api/kennzahlen";
import { Seitenpanel } from "@carraway/ui";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { KennzahlAuswahl } from "../komponenten/KennzahlAuswahl";
import { EmpfaengerAuswahl, PerMailDialog, VersandWahl } from "../komponenten/MailEmpfaenger";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { letztesQuartal, formatKennzahlWert, kennzahlName, passtZeitraum, periodeKurz, zeitraum, type Periodenart } from "../lib/kennzahlen";
import { useRechte } from "../lib/rechte";
import { firmaZiel } from "../lib/firma";

const AbfrageZugang = ({ id, personId }: { id: string; personId: string }) => alle("abfrageZugang").map((Zugang, i) => <Zugang key={i} id={id} personId={personId} />);

const route = getRouteApi("/funds/$fundId/metrics");

type Zeile = Uebersicht["unternehmen"][number];
const ABFRAGE_STATUS: Record<string, StatusVariante> = { offen: "pruefung", eingereicht: "pruefung", bestaetigt: "freigegeben", widerrufen: "fehlt" };

/**
 * Seite „Kennzahlen-Abfragen“ am Fonds: Stand je Unternehmen für einen Zeitraum (angefordert, eingereicht, bestätigt), Anfragen anlegen,
 * Link kopieren, neuer Link, zurückziehen, Angaben prüfen, Erinnerungen an offene Anfragen und die Auswahl der Kennzahlen des Fonds.
 */
export function KennzahlenabfragenSeite() {
  const t = useT();
  const sprache = useSprache();
  const f = t.kennzahlen.fonds;
  const { fundId: fondsId } = route.useParams();
  const { darf } = useRechte();
  const suche = route.useSearch();
  const navigieren = route.useNavigate();
  // Stichtag aus der Adresse (Link von Quartal, Issue #647) wählt das Quartal dieses Stichtags; eine andere Wahl nimmt ihn aus der Adresse.
  const q = suche.stichtag ? { jahr: Number(suche.stichtag.slice(0, 4)), nummer: Math.ceil(Number(suche.stichtag.slice(5, 7)) / 3) } : letztesQuartal();
  const [art, setArtWert] = useState<Periodenart>("quartal");
  const [jahr, setJahrWert] = useState(String(q.jahr));
  const [nummer, setNummerWert] = useState(String(q.nummer));
  const ohneStichtag = () => { if (suche.stichtag) void navigieren({ search: (s) => ({ ...s, stichtag: undefined }), replace: true }); };
  const setArt = (x: Periodenart) => { setArtWert(x); ohneStichtag(); };
  const setJahr = (x: string) => { setJahrWert(x); ohneStichtag(); };
  const setNummer = (x: string) => { setNummerWert(x); ohneStichtag(); };
  const jahrZahl = Number(jahr);
  const gueltig = Number.isInteger(jahrZahl) && jahrZahl >= 2000 && jahrZahl <= 2100;
  const z = zeitraum(art, gueltig ? jahrZahl : q.jahr, Number(nummer));
  const { data: uebersicht, error, isPending } = useQuery({ ...kennzahlUebersicht(fondsId, z.kurz), enabled: gueltig });
  const { data: abfragen } = useQuery(kennzahlAbfragen(fondsId));
  const [planen, setPlanen] = useState<Zeile | null>(null);
  const [anlegen, setAnlegen] = useState<Zeile | null>(null);
  const [link, setLink] = useState<{ link: AbfrageLink; name: string; aufgenommen?: string[] } | null>(null);
  const [pruefen, setPruefen] = useState<Zeile | null>(null);
  const [perMail, setPerMail] = useState<{ zeile: Zeile; abfrageId: string } | null>(null);
  const { tab, setzeTab } = useTabs(suche, navigieren, ["uebersicht", "erinnerungen", "auswahl"] as const);
  const neuerLink = useNeuerLink();
  const widerrufen = useAbfrageWiderrufen();
  const schreiben = darf("bearbeiter", fondsId, "kennzahlen");
  const verwalten = darf("verwalter", fondsId, "kennzahlen");

  const erinnerungen = (abfragen ?? []).filter((a) => a.erinnerung !== null);
  const abfrageAktionen = (u: Zeile): MenueEintrag[] => {
    if (!schreiben) return [];
    const liste: MenueEintrag[] = [];
    const a = u.abfrage;
    if (a?.status === "offen") {
      liste.push(
        { id: "link", label: f.neuerLink, deaktiviert: neuerLink.isPending,
          onClick: () => neuerLink.mutate(a.id, { onSuccess: (r) => setLink({ link: r.link, name: u.organisation }) }) },
        { id: "mail", label: t.mail.abfrage.senden, onClick: () => setPerMail({ zeile: u, abfrageId: a.id }) },
        { id: "widerrufen", label: f.widerrufen, deaktiviert: widerrufen.isPending, gefahr: true, onClick: () => widerrufen.mutate(a.id) },
      );
    }
    if (verwalten) liste.push({ id: "plan", label: f.plan.aktion, onClick: () => setPlanen(u) });
    return liste;
  };
  const spalten: TabelleSpalte<Zeile>[] = [
    {
      schluessel: "unternehmen",
      kopf: f.spalten.unternehmen,
      zeilenkopf: true,
      zelle: (u) => (
        <Link className="app-tabellenfirma" title={u.organisation} {...firmaZiel({ beteiligungId: u.beteiligungId, organisationId: u.organisationId, fondsId }, { tab: "kennzahlen" })}>
          {u.organisation}
        </Link>
      ),
    },
    { schluessel: "angefordert", kopf: f.spalten.angefordert, zahl: true, zelle: (u) => u.angefordert },
    { schluessel: "eingereicht", kopf: f.spalten.eingereicht, zahl: true, zelle: (u) => u.eingereicht },
    { schluessel: "bestaetigt", kopf: f.spalten.bestaetigt, zahl: true, zelle: (u) => u.bestaetigt },
    // Fehlt = weder eingereicht noch bestätigt; eingereichte, noch nicht bestätigte Werte stehen getrennt (Rückmeldung aus dem Bewertungstest).
    ...(["fehlend", "zuPruefen"] as const).map((feld): TabelleSpalte<Zeile> => ({
      schluessel: feld,
      kopf: f.spalten[feld],
      umbruch: "voll",
      zelle: (u) =>
        u[feld].length === 0
          ? f.keineKennzahlenFuerUnternehmen
          : u[feld].map((s) => kennzahlName(uebersicht!.kennzahlen.find((k) => k.schluessel === s) ?? { bezeichnungDe: s, bezeichnungEn: s }, sprache)).join(", "),
    })),
    {
      schluessel: "anfrage",
      kopf: f.spalten.anfrage,
      umbruch: "voll",
      zelle: (u) =>
        u.abfrage ? (
          <span className="app-zusammenhang">
            <Status variante={ABFRAGE_STATUS[u.abfrage.status] ?? "entwurf"}>{aufzaehlung(f.abfrageStatus, u.abfrage.status)}</Status>
            <span>{f.faellig(formatDatum(u.abfrage.faelligAm, sprache))}</span>
            {u.abfrage.abgelaufen ? <Status variante="fehlt">{f.abgelaufen}</Status> : null}
          </span>
        ) : (
          <span className="app-leer-text">{f.keineAnfrage}</span>
        ),
    },
    ...(schreiben ? [{
      schluessel: "aktion",
      kopf: f.spalten.aktion,
      umbruch: "voll",
      zelle: (u: Zeile) => {
        if (!u.abfrage || u.abfrage.status === "widerrufen") {
          return <Button groesse="s" variante="sekundaer" aria-label={f.anlegenFuer(u.organisation)}
            onClick={() => setAnlegen(u)} disabled={uebersicht?.kennzahlen.length === 0}>{f.anlegen}</Button>;
        }
        if (u.abfrage.status === "eingereicht" || u.abfrage.status === "bestaetigt") {
          return <Button groesse="s" variante="sekundaer" aria-label={f.pruefenFuer(u.organisation)} onClick={() => setPruefen(u)}>{f.pruefen}</Button>;
        }
        return null;
      },
    } satisfies TabelleSpalte<Zeile>] : []),
  ];

  const erinnerungSpalten: TabelleSpalte<AbfrageZeile>[] = [
    { schluessel: "unternehmen", kopf: f.spalten.unternehmen, zelle: (a) => a.organisation },
    { schluessel: "zeitraum", kopf: f.periode, zelle: (a) => periodeKurz(a.periodeBeginn, a.periodeEnde) },
    { schluessel: "erinnerung", kopf: f.spalten.anfrage, zelle: (a) => (a.erinnerung === "ueberfaellig" ? f.erinnerungen.ueberfaellig(formatDatum(a.faelligAm, sprache)) : f.erinnerungen.bald(formatDatum(a.faelligAm, sprache))) },
  ];

  return (
    <div className="app-seite">
      <Bereichskopf info={f.einleitung} titel={f.titel} />

      <Tabs
        aria-label={t.tabs.bereiche}
        aktiv={tab}
        onWechsel={setzeTab}
        tabs={[
          { id: "uebersicht", icon: ChartLineUpIcon, label: f.uebersicht, inhalt: () => (
      <section className="app-karte" aria-labelledby="kz-uebersicht">
        <div className="app-karte__kopf">
          <h2 id="kz-uebersicht" className="cw-t-untertitel app-karte__titel">
            {f.uebersicht}
          </h2>
          <div className="app-verlauf__steuerung">
            <Auswahl label={f.zeitraumWaehlen} value={art} onChange={(e) => setArt(e.target.value as Periodenart)}>
              {(["monat", "quartal", "jahr"] as const).map((x) => (
                <option key={x} value={x}>
                  {aufzaehlung(t.kennzahlen.zeitraumArt, x)}
                </option>
              ))}
            </Auswahl>
            <Feld label={t.kennzahlen.felder.jahr} type="number" min={2000} max={2100} value={jahr} onChange={(e) => setJahr(e.target.value)} />
            {art === "jahr" ? null : (
              <Auswahl label={t.kennzahlen.felder.nummer} value={nummer} onChange={(e) => setNummer(e.target.value)}>
                {Array.from({ length: art === "monat" ? 12 : 4 }, (_, i) => (
                  <option key={i + 1} value={String(i + 1)}>
                    {art === "monat" ? t.kennzahlen.nummerMonat(i + 1) : t.kennzahlen.nummerQuartal(i + 1)}
                  </option>
                ))}
              </Auswahl>
            )}
          </div>
        </div>
        {error ? <FehlerHinweis fehler={error} /> : null}
        {isPending && gueltig ? <p className="app-leer-text">…</p> : null}
        {uebersicht ? (
          uebersicht.kennzahlen.length === 0 ? (
            <Hinweis>{f.keineKennzahlen}</Hinweis>
          ) : (
            <>
              <Tabelle beschriftung={f.uebersichtBeschriftung} dicht className="app-kennzahlen-uebersicht" {...(schreiben ? { aktionen: abfrageAktionen } : {})} spalten={spalten} zeilen={uebersicht.unternehmen} zeilenSchluessel={(u) => u.beteiligungId} />
              <p className="app-leer-text app-kz-hinweis">{f.summe(uebersicht.summe.angefordert, uebersicht.summe.eingereicht, uebersicht.summe.bestaetigt)}</p>
            </>
          )
        ) : null}
        {neuerLink.error ? <FehlerHinweis fehler={neuerLink.error} /> : null}
        {widerrufen.error ? <FehlerHinweis fehler={widerrufen.error} /> : null}
      </section>


          ) },
          { id: "erinnerungen", icon: BellIcon, label: f.erinnerungen.titel, zaehler: erinnerungen.length, inhalt: () => (
      <section className="app-karte" aria-labelledby="kz-erinnerungen">
        <h2 id="kz-erinnerungen" className="cw-t-untertitel app-karte__titel">
          {f.erinnerungen.titel}
        </h2>
        {erinnerungen.length === 0 ? <p className="app-leer-text">{f.erinnerungen.keine}</p> : <Tabelle beschriftung={f.erinnerungen.beschriftung} spalten={erinnerungSpalten} zeilen={erinnerungen} zeilenSchluessel={(a) => a.id} />}
      </section>


          ) },
          { id: "auswahl", icon: ListChecksIcon, label: t.kennzahlen.auswahl.titel, inhalt: () => <KennzahlAuswahl fondsId={fondsId} kannAendern={darf("verwalter", fondsId, "kennzahlen")} /> },
        ]}
      />

      {planen ? <AbfragePlanDialog zeile={planen} schliessen={() => setPlanen(null)} /> : null}
      {anlegen ? <AbfrageDialog zeile={anlegen} zeitraumKurz={z} art={art} voreinstellung={anlegen.angeforderteSchluessel} onFertig={(l, aufgenommen) => { setLink({ link: l, name: anlegen.organisation, aufgenommen }); setAnlegen(null); }} onSchliessen={() => setAnlegen(null)} /> : null}
      {perMail ? (
        <PerMailDialog
          name={perMail.zeile.organisation}
          organisationId={perMail.zeile.organisationId}
          abfrageId={perMail.abfrageId}
          onFertig={(l) => {
            setLink({ link: l, name: perMail.zeile.organisation });
            setPerMail(null);
          }}
          onSchliessen={() => setPerMail(null)}
        />
      ) : null}
      {link ? <LinkDialog name={link.name} link={link.link} {...(link.aufgenommen ? { aufgenommen: link.aufgenommen } : {})} onSchliessen={() => setLink(null)} /> : null}
      {pruefen?.abfrage ? <PruefDialog name={pruefen.organisation} abfrageId={pruefen.abfrage.id} schreiben={schreiben} onSchliessen={() => setPruefen(null)} /> : null}
    </div>
  );
}

const planEndpunkt = api.api.v1.investments[":id"].metrics["request-schedule"];
const ladeAbfragePlan = (id: string) => auspacken(planEndpunkt.$get({ param: { id } }));
type Plan = NonNullable<Awaited<ReturnType<typeof ladeAbfragePlan>>["schedule"]>;

type AbfrageUnternehmen = Pick<Zeile, "beteiligungId" | "organisationId" | "organisation">;

export function AbfragePlanDialog({ zeile, schliessen }: { zeile: AbfrageUnternehmen; schliessen: () => void }) {
  const titel = useT().kennzahlen.fonds.plan.titel;
  const param = { id: zeile.beteiligungId };
  const queryKey = ["metric-request-schedule", param.id];
  const plan = useQuery({ queryKey, queryFn: () => ladeAbfragePlan(param.id) });
  return (
    <Seitenpanel titel={titel} onSchliessen={schliessen}>
      <p>{zeile.organisation}</p>
      <FehlerHinweis fehler={plan.error} />
      {plan.isSuccess ? <AbfragePlanFormular zeile={zeile} plan={plan.data.schedule} vorgabeTage={plan.data.defaultDueDays} queryKey={queryKey} schliessen={schliessen} /> : null}
    </Seitenpanel>
  );
}

function AbfragePlanFormular({ zeile, plan, vorgabeTage, queryKey, schliessen }: { zeile: AbfrageUnternehmen; plan: Plan | null; vorgabeTage: number; queryKey: string[]; schliessen: () => void }) {
  const sprache = useSprache();
  const texte = useT().kennzahlen.fonds.plan;
  const client = useQueryClient();
  const [period, setPeriod] = useState<Plan["period"]>(plan?.period ?? "quarterly");
  const [recipientId, setRecipientId] = useState(plan?.recipientValid ? plan.recipientId ?? "" : "");
  const [dueDays, setDueDays] = useState(String(plan?.dueDays ?? vorgabeTage));
  const [language, setLanguage] = useState<Plan["language"]>(plan?.language ?? sprache);
  const [active, setActive] = useState(plan?.active ?? true);
  const speichern = useMutation({
    mutationFn: () => auspacken(planEndpunkt.$put({
      param: { id: zeile.beteiligungId }, json: { period, recipientId: recipientId || null, dueDays: Number(dueDays), language, active },
    })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey });
      schliessen();
    },
  });
  return (
    <form className="app-formular" onSubmit={(e) => { e.preventDefault(); speichern.mutate(); }}>
      <FehlerHinweis fehler={speichern.error} />
      {plan?.active && !plan.recipientValid ? <Hinweis>{texte.ungueltigerKontakt}</Hinweis> : null}
      <Kontrollfeld label={texte.aktiv} checked={active} onChange={(e) => setActive(e.target.checked)} />
      <Auswahl label={texte.intervall} value={period} onChange={(e) => setPeriod(e.target.value === "monthly" ? "monthly" : "quarterly")}>
        <option value="monthly">{texte.monat}</option>
        <option value="quarterly">{texte.quartal}</option>
      </Auswahl>
      <Feld label={texte.faellig} type="number" min={1} max={28} required value={dueDays} onChange={(e) => setDueDays(e.target.value)} />
      <Auswahl label={texte.sprache} value={language} onChange={(e) => setLanguage(e.target.value === "en" ? "en" : "de")}>
        <option value="de">Deutsch</option><option value="en">English</option>
      </Auswahl>
      <p className="app-leer-text">{texte.immerMail}</p>
      {active ? <EmpfaengerAuswahl organisationId={zeile.organisationId} wert={recipientId} onChange={setRecipientId} /> : null}
      {active && recipientId ? <AbfrageZugang id={zeile.beteiligungId} personId={recipientId} /> : null}
      <Button type="submit" beschaeftigt={speichern.isPending} disabled={(active && !recipientId)}>{texte.speichern}</Button>
    </form>
  );
}

function AbfrageDialog({ zeile, zeitraumKurz, art, voreinstellung, onFertig, onSchliessen }: { zeile: Zeile; zeitraumKurz: { beginn: string; ende: string }; art: Periodenart; voreinstellung: string[]; onFertig: (link: AbfrageLink, aufgenommen: string[]) => void; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const d = t.kennzahlen.fonds.dialog;
  const anlegen = useAbfrageAnlegen(zeile.beteiligungId);
  const [faellig, setFaellig] = useState(() => {
    const in14 = new Date(Date.now() + 14 * 86_400_000);
    return `${in14.getFullYear()}-${String(in14.getMonth() + 1).padStart(2, "0")}-${String(in14.getDate()).padStart(2, "0")}`;
  });
  const [seite, setSeite] = useState<"de" | "en">(sprache);
  const [hinweis, setHinweis] = useState("");
  const [tage, setTage] = useState("30");
  const [empfaenger, setEmpfaenger] = useState("");
  const { data: katalog } = useQuery(kennzahlKatalog(false, zeitraumKurz.ende));
  // Nur Kennzahlen, die zum Zeitraum passen (eine Jahreskennzahl wird nicht für ein Quartal erfragt); vorbelegt ist der Satz des Unternehmens.
  const passend = (katalog ?? []).filter((k) => passtZeitraum(art, k.periodizitaet));
  const [aenderungen, setAenderungen] = useState<Record<string, boolean>>({});
  const alleGewaehlt = passend.filter((k) => aenderungen[k.schluessel] ?? voreinstellung.includes(k.schluessel)).map((k) => k.schluessel);
  const umschalten = (s: string) => setAenderungen((alt) => ({ ...alt, [s]: !alleGewaehlt.includes(s) }));
  // Kennzahlen mit Pflichtbedingung (Issue #699), die nicht gewählt sind: der Server nimmt sie bei erfüllter Bedingung selbst dazu.
  const bedingte = passend.filter((k) => k.pflichtBedingung && !k.pflicht && !alleGewaehlt.includes(k.schluessel));

  return (
    <Seitenpanel titel={d.titel} onSchliessen={onSchliessen} hauptaktion={<Button type="submit" form="panel-kennzahlenabfragen-1" beschaeftigt={anlegen.isPending} disabled={alleGewaehlt.length === 0}>{d.anlegen}</Button>}>
      <h2 className="cw-t-untertitel">{t.kennzahlen.fonds.anlegenFuer(zeile.organisation)}</h2>
      <p className="app-leer-text">{periodeKurz(zeitraumKurz.beginn, zeitraumKurz.ende)}</p>
      <form id="panel-kennzahlenabfragen-1"
        className="app-formular"
        onSubmit={(e) => {
          e.preventDefault();
          anlegen.mutate(
            { periodeBeginn: zeitraumKurz.beginn, periodeEnde: zeitraumKurz.ende, faelligAm: faellig, sprache: seite, gueltigTage: Number(tage), ...(hinweis.trim() ? { hinweis: hinweis.trim() } : {}), ...(alleGewaehlt.length ? { schluessel: alleGewaehlt } : {}), ...(empfaenger ? { empfaengerPersonId: empfaenger } : {}) },
            { onSuccess: (r) => onFertig(r.link, (r.abfrage.bedingtAufgenommen ?? []).map((x) => kennzahlName(passend.find((k) => k.schluessel === x.schluessel) ?? { bezeichnungDe: x.schluessel, bezeichnungEn: x.schluessel }, sprache))) },
          );
        }}
      >
        <Feld label={d.faelligAm} type="date" min={heuteIso()} value={faellig} onChange={(e) => setFaellig(e.target.value)} required />
        <Auswahl label={d.sprache} value={seite} onChange={(e) => setSeite(e.target.value as "de" | "en")}>
          <option value="de">Deutsch</option>
          <option value="en">English</option>
        </Auswahl>
        <Feld label={d.gueltigTage} type="number" min={1} max={30} value={tage} onChange={(e) => setTage(e.target.value)} required />
        <Textbereich label={d.hinweis} value={hinweis} onChange={(e) => setHinweis(e.target.value)} maxLength={500} />
        <Formulargruppe className="app-kz-auswahl">
          <legend>{d.kennzahlen}</legend>
          {passend.map((k) => (
            <label key={k.schluessel}>
              <Kontrollfeld checked={alleGewaehlt.includes(k.schluessel)} onChange={() => umschalten(k.schluessel)} />
              <span>{kennzahlName(k, sprache)}</span>
            </label>
          ))}
        </Formulargruppe>
        <p className="app-leer-text">{d.kennzahlenHilfe}</p>
        {bedingte.length ? <p className="app-leer-text">{d.bedingtHinweis(bedingte.map((k) => kennzahlName(k, sprache)).join(", "))}</p> : null}
        <VersandWahl organisationId={zeile.organisationId} wert={empfaenger} onChange={setEmpfaenger} />
        {empfaenger ? <AbfrageZugang id={zeile.beteiligungId} personId={empfaenger} /> : null}
        {anlegen.error ? <FehlerHinweis fehler={anlegen.error} /> : null}
        
      </form>
    </Seitenpanel>
  );
}

/** Zeigt den Link einmalig zum Kopieren; die Datenbank hält nur den Hash, der Link lässt sich später nicht mehr anzeigen. */
export function LinkDialog({ name, link, aufgenommen = [], onSchliessen }: { name: string; link: AbfrageLink; aufgenommen?: string[]; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const l = t.kennzahlen.fonds.link;
  const [stand, setStand] = useState<"ok" | "fehler" | null>(null);
  const url = link.url ?? `${window.location.origin}${link.pfad}`;
  async function kopieren() {
    try {
      await navigator.clipboard.writeText(url);
      setStand("ok");
    } catch {
      setStand("fehler");
    }
  }
  return (
    <Seitenpanel titel={l.titel} onSchliessen={onSchliessen}>
      <h2 className="cw-t-untertitel">
        {l.titel}: {name}
      </h2>
      <Hinweis>{l.hinweis}</Hinweis>
      <Feld label={l.feld} className="app-kz-link" value={url} readOnly onFocus={(e) => e.currentTarget.select()} />
      <p className="app-leer-text">{l.gueltig(formatDatum(link.ablauf, sprache))}</p>
      {aufgenommen.length ? <p className="app-leer-text">{l.aufgenommen(aufgenommen.join(", "))}</p> : null}
      <Button onClick={() => void kopieren()}>{l.kopieren}</Button>
      <p role="status">{stand === "ok" ? l.kopiert : stand === "fehler" ? l.kopierFehler : ""}</p>
    </Seitenpanel>
  );
}

/** Angaben einer Anfrage prüfen: Werte, Anmerkungen, Bestätigen oder Verwerfen je Wert, alle bestätigen. */
export function PruefDialog({ name, abfrageId, schreiben, onSchliessen }: { name: string; abfrageId: string; schreiben: boolean; onSchliessen: () => void }) {
  const t = useT();
  const sprache = useSprache();
  const p = t.kennzahlen.fonds.pruefDialog;
  const k = t.kennzahlen;
  const { data } = useQuery(kennzahlAbfrage(abfrageId));
  const alle = useAbfrageBestaetigen();
  const einzeln = useWertBestaetigen();
  const verwerfen = useWertVerwerfen();
  const eingereicht = (data?.kennzahlen ?? []).filter((x) => x.wert?.status === "eingereicht" && x.wert.verworfenAm === null);
  const spalten: TabelleSpalte<NonNullable<typeof data>["kennzahlen"][number]>[] = [
    {
      schluessel: "kennzahl", kopf: p.kennzahl, umbruch: "voll", zeilenkopf: true,
      zelle: (x) => {
        const name = x.monat ? `${kennzahlName(x, sprache)} · ${formatDatum(x.periodeEnde, sprache)}` : kennzahlName(x, sprache);
        // Bedingte Pflicht (Issues #583, #699): derselbe Grund wie auf der Abfrageseite, damit die Prüfung nachvollziehen kann, warum das Feld verlangt war.
        const g = x.bedingtePflicht;
        if (!g) return name;
        const grund = g.art === "runway"
          ? p.pflichtRunway(new Intl.NumberFormat(sprache === "de" ? "de-DE" : "en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Number(g.wert)), g.warnungMonate, g.ausAbfrage)
          : p.pflichtKennzahl(sprache === "de" ? g.bezeichnungDe : g.bezeichnungEn, formatKennzahlWert(g.typ, g.wert, g.einheit, sprache, t), formatKennzahlWert(g.typ, g.critical, g.einheit, sprache, t), g.ausAbfrage);
        return <>{name}<span className="app-leer-text app-kz-pflichtgrund">{grund}</span></>;
      },
    },
    { schluessel: "wert", kopf: p.wert, zahl: true, zelle: (x) => (x.wert && x.wert.verworfenAm === null ? formatKennzahlWert(x.typ, x.wert.wert, x.einheit, sprache, t) : p.keineWerte) },
    ...(data?.abfrage.art === "esg"
      ? [
          { schluessel: "geschaetzt", kopf: p.geschaetzt, zelle: (x: NonNullable<typeof data>["kennzahlen"][number]) => (x.wert && x.wert.verworfenAm === null && x.wert.geschaetzt ? p.geschaetztWert : t.gemeinsam.keinWert) } satisfies TabelleSpalte<NonNullable<typeof data>["kennzahlen"][number]>,
          { schluessel: "quelle", kopf: p.quelle, umbruch: "vorschau", zelle: (x: NonNullable<typeof data>["kennzahlen"][number]) => (x.wert && x.wert.verworfenAm === null ? (x.wert.quellenangabe ?? t.gemeinsam.keinWert) : t.gemeinsam.keinWert) } satisfies TabelleSpalte<NonNullable<typeof data>["kennzahlen"][number]>,
        ]
      : []),
    { schluessel: "anmerkung", kopf: p.anmerkung, umbruch: "vorschau", zelle: (x) => x.wert?.kommentar ?? t.gemeinsam.keinWert },
    { schluessel: "stand", kopf: p.stand, zelle: (x) => (x.wert && x.wert.verworfenAm === null ? aufzaehlung(k.status, x.wert.status) : t.gemeinsam.keinWert) },

  ];
  return (
    <Seitenpanel titel={p.titel(name)} breit onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.schliessen}</Button>
      {schreiben && eingereicht.length > 0 ? <Button beschaeftigt={alle.isPending} onClick={() => alle.mutate(abfrageId)}>
        {p.alleBestaetigen}
      </Button> : null}
    </>}>
      <h2 className="cw-t-untertitel">{p.titel(name)}</h2>
      {data ? (
        <>
          <p className="app-leer-text">
            {periodeKurz(data.abfrage.periodeBeginn, data.abfrage.periodeEnde)} · {aufzaehlung(t.kennzahlen.fonds.abfrageStatus, data.abfrage.status)}
          </p>
          <Tabelle dicht beschriftung={p.titel(name)} spalten={spalten} zeilen={data.kennzahlen} zeilenSchluessel={(x) => x.schluessel}
            {...(schreiben ? { aktionen: (x: typeof data.kennzahlen[number]) => {
              const w = x.wert;
              if (w?.status !== "eingereicht" || w.verworfenAm !== null) return [];
              return [
                { id: "bestaetigen", label: k.bestaetigen, deaktiviert: einzeln.isPending, onClick: () => einzeln.mutate(w.id) },
                { id: "verwerfen", label: k.verwerfen, gefahr: true, deaktiviert: verwerfen.isPending, onClick: () => verwerfen.mutate(w.id) },
              ];
            } } : {})} />
        </>
      ) : null}
      {alle.error ? <FehlerHinweis fehler={alle.error} /> : null}
      {einzeln.error ? <FehlerHinweis fehler={einzeln.error} /> : null}
      {verwerfen.error ? <FehlerHinweis fehler={verwerfen.error} /> : null}
    </Seitenpanel>
  );
}
