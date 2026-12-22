import { useDetailAusloeser } from "../komponenten/crm/useDetailAusloeser";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { Kontrollfeld, Auswahl, Button, Popover, Segment, Seitenkopf, Status, XIcon } from "@carraway/ui";
import { dealListe, fondsListe, type Deal } from "../api/abfragen";
import { crmAbfrage, crmListen, useDealVerschieben, type AbfrageEingabe, type DealKartenstand, type Gruppe, type Option, type Zeile } from "../api/crm";
import { dealArbeitsliste, dealKartenfelder, dealZustaendige, useDealZuordnen, type Arbeitsdeal } from "../api/dealflow";
import type { DealPhase } from "../api/mutationen";
import { DealArbeitslisten, istUnzugeordnet } from "../komponenten/DealArbeitslisten";
import { DealDetail } from "../komponenten/DealDetail";
import { DealKartenaktivitaet } from "../komponenten/DealKartenaktivitaet";
import { DealPhasenfehler } from "../komponenten/DealPhasenfehler";
import { DealflowReiter } from "../komponenten/DealflowReiter";
import { DealKartenfelderDialog, DealKartenwerte, kartenUnternehmen, STANDARD_KARTENFELDER, waehlbareKartenfelder } from "../komponenten/DealKartenfelderDialog";
import { DealZuordnungDialog } from "../komponenten/DealZuordnungDialog";
import { DealPipelineErgebnisse, STATUS_VARIANTE, type PipelineDealtyp } from "../komponenten/DealPipelineErgebnisse";
import { CrmGitter } from "../komponenten/crm/CrmGitter";
import { Datensatzlink } from "../komponenten/crm/Datensatzlink";
import { Werkzeuge } from "../komponenten/crm/Werkzeuge";
import { PHASEN, optionenVon, zellText } from "../komponenten/crm/typen";
import { useAnsicht } from "../komponenten/crm/zustand";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { useEntprellt } from "../komponenten/formular";
import { NeuerDealDialog } from "../komponenten/NeuerDealDialog";
import { NurLesen } from "../komponenten/NurLesen";
import { aufzaehlung, useSprache, useT } from "../i18n";
import { passendePerson } from "../lib/betreuung";
import { useNamen } from "../lib/namen";
import { useRechte } from "../lib/rechte";

const route = getRouteApi("/dealflow");

export { PHASEN } from "../komponenten/crm/typen";
export { STATUS_VARIANTE } from "../komponenten/DealPipelineErgebnisse";
const STATUSWERTE = ["offen", "abgesagt", "investiert"] as const satisfies readonly Deal["status"][];

type DealAnlage = { phase?: DealPhase; dealtyp?: PipelineDealtyp };

const KARTENBASIS = ["titel", "unternehmen", "phase", "ticket", "status"];

export function DealflowSeite() {
  const t = useT();
  const { bereich = "pipeline", neu: neuParam } = route.useSearch();
  const navigate = route.useNavigate();
  const { darf } = useRechte();
  const darfAnlegen = darf("bearbeiter", null, "dealflow");
  const [neu, setNeu] = useState<DealAnlage | null>(null);
  const arbeitsliste = useQuery(dealArbeitsliste());
  const deals = arbeitsliste.data?.deals ?? [];
  const offenUnzugeordnet = deals.filter(istUnzugeordnet).length;
  const arbeitsdealNachId = new Map(deals.map((deal) => [deal.id, deal]));
  const darfZuordnen = (id: string) => {
    const deal = arbeitsdealNachId.get(id);
    return Boolean(deal && darf("bearbeiter", deal.fondsId, "dealflow"));
  };

  useEffect(() => {
    if (neuParam === "1" && darfAnlegen) {
      setNeu({});
      void navigate({ search: (alt) => ({ ...alt, neu: undefined }), replace: true });
    }
  }, [neuParam, darfAnlegen, navigate]);

  // Detailbereich: Ein Klick auf eine Karte oder Zeile öffnet den Deal rechts (nicht modal, Adresse `?deal=…`); mit Strg/Cmd oder mittlerer
  // Maustaste öffnet der Link wie gewohnt die volle Seite.
  const dealId = route.useSearch().deal;
  const merkeAusloeser = useDetailAusloeser(dealId);
  const oeffneImDetail = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as HTMLElement).closest?.<HTMLAnchorElement>("a[href]");
    const treffer = link?.getAttribute("href")?.match(/^\/deals\/([^/?#]+)$/);
    if (!treffer || link?.closest(".cw-detailbereich")) return;
    e.preventDefault();
    merkeAusloeser(link ?? null);
    void navigate({ search: (alt) => ({ ...alt, deal: treffer[1] }), resetScroll: false });
  };
  const schliesseDetail = () => void navigate({ search: (alt) => ({ ...alt, deal: undefined }), resetScroll: false });
  // Zeile der Liste geöffnet (Tastatur oder Klick in die Zeile): wie ein Klick auf den Namen.
  const oeffne = (id: string, ausloeser: HTMLElement | null) => {
    merkeAusloeser(ausloeser);
    void navigate({ search: (alt) => ({ ...alt, deal: id }), resetScroll: false });
  };

  return (
    <div className="app-seite app-dealflow">
      <Seitenkopf titel={t.dealflow.titel} aktionen={darfAnlegen ? <Button onClick={() => setNeu({})}>{t.dealflow.neuerDeal}</Button> : undefined} />
      <NurLesen />
      <DealflowReiter aktiv={bereich} ohneZuordnung={arbeitsliste.isSuccess ? offenUnzugeordnet : undefined}>
        <div className={dealId ? "app-dealflow__mit-detail" : "app-dealflow__liste"} onClickCapture={oeffneImDetail}>
          <div className="app-dealflow__ergebnisse">
            {bereich === "pipeline" ? (
              <DealPipeline arbeitsdeals={arbeitsdealNachId} darfBearbeiten={darfZuordnen}
                onNeu={darfAnlegen ? setNeu : undefined} fehler={arbeitsliste.error} onOeffnen={oeffne} />
            ) : (
              <DealArbeitslisten key={bereich} bereich={bereich} deals={deals} benutzerId={arbeitsliste.data?.benutzerId}
                darfZuordnen={darfZuordnen} laedt={arbeitsliste.isPending} fehler={arbeitsliste.error} />
            )}
          </div>
          {dealId ? <DealDetail key={dealId} id={dealId} arbeitsdeal={arbeitsdealNachId.get(dealId)} darfZuordnen={darfZuordnen(dealId)} onSchliessen={schliesseDetail} /> : null}
        </div>
      </DealflowReiter>
      {neu ? <NeuerDealDialog
        {...(neu.phase && neu.phase !== "closing" ? { phase: neu.phase, onAngelegt: () => undefined } : {})}
        initialerDealtyp={neu.dealtyp}
        onSchliessen={() => setNeu(null)}
      /> : null}
    </div>
  );
}

const OHNE_WERT = "-";

function DealPipeline({ arbeitsdeals, darfBearbeiten, onNeu, fehler, onOeffnen }: {
  arbeitsdeals: Map<string, Arbeitsdeal>;
  darfBearbeiten: (id: string) => boolean;
  onNeu?: (eingabe: DealAnlage) => void;
  fehler: Error | null;
  onOeffnen: (id: string, ausloeser: HTMLElement | null) => void;
}) {
  const t = useT();
  const f = t.dealflow;
  const sprache = useSprache();
  const { status = "offen", ansicht, suche: sucheParam, umfang = "alle", darstellung = "board", gruppe,
    fondsId = "", investmentmanagerId = "", projektleiterId = "", liste: listeId } = route.useSearch();
  const navigate = route.useNavigate();
  const { ich, darf } = useRechte();
  // Die Liste der Deals ist die Tabelle des CRM (eine Liste je Objekt, Entscheidung 530): mit Spalten, Listen, Sammelaktionen und Bearbeiten.
  const alsListe = darstellung === "liste";
  const [eingabe, setEingabe] = useState(sucheParam ?? "");
  const entprellt = useEntprellt(eingabe.trim().slice(0, 200), 250);
  useEffect(() => {
    if (entprellt !== (sucheParam ?? "")) {
      void navigate({ search: (alt) => ({ ...alt, suche: entprellt || undefined }), replace: true });
    }
  }, [entprellt, navigate, sucheParam]);
  const filterLeiste = useRef<HTMLDivElement>(null);
  const [felderOffen, setFelderOffen] = useState(false);
  const [zuordnen, setZuordnen] = useState<Arbeitsdeal | null>(null);
  const [meldung, setMeldung] = useState("");
  const verschieben = useDealVerschieben();
  const zuweisung = useDealZuordnen();
  const client = useQueryClient();
  const [uebernahme, setUebernahme] = useState<string | null>(null);
  const [phasenfehler, setPhasenfehler] = useState<Record<string, { fehler: unknown; nach: DealPhase } | undefined>>({});
  const z = useAnsicht("deal", alsListe ? listeId : undefined, ansicht);
  const listen = useQuery({ ...crmListen("deal"), enabled: alsListe });
  const aktuelleListe = listen.data?.find((l) => l.id === listeId);
  const fonds = useQuery(fondsListe());
  const liste = useQuery({ ...dealListe(), enabled: status !== "offen" });
  const kartenfelder = useQuery(dealKartenfelder());

  const feldkatalog = waehlbareKartenfelder(z.felder);
  const felderNachId = new Map(feldkatalog.map((feld) => [feld.schluessel, feld]));
  const felder = [...new Set(kartenfelder.data?.felder ?? STANDARD_KARTENFELDER)].flatMap((id) => {
    const feld = felderNachId.get(id);
    return feld ? [feld] : [];
  });
  const rollenNamen = new Map<string, string>();
  for (const d of arbeitsdeals.values()) {
    if (d.investmentmanagerId && d.investmentmanagerName) rollenNamen.set(d.investmentmanagerId, d.investmentmanagerName);
    if (d.projektleiterId && d.projektleiterName) rollenNamen.set(d.projektleiterId, d.projektleiterName);
  }
  const rollenquelle = status === "offen" ? [...arbeitsdeals.values()] : (liste.data ?? []).filter((d) => status === "alle" || d.status === status);
  const investmentmanagerIds = [...new Set(rollenquelle.flatMap((d) => d.investmentmanagerId ? [d.investmentmanagerId] : []))];
  const projektleiterIds = [...new Set(rollenquelle.flatMap((d) => d.projektleiterId ? [d.projektleiterId] : []))];
  const name = useNamen([...new Set([...investmentmanagerIds, ...projektleiterIds])].filter((id) => !rollenNamen.has(id)));

  function rollenOptionen(ids: string[], gewaehlt: string) {
    const optionIds = gewaehlt && gewaehlt !== OHNE_WERT && !ids.includes(gewaehlt) ? [...ids, gewaehlt] : ids;
    return optionIds.map((id) => ({ id, name: rollenNamen.get(id) ?? name(id) ?? t.gemeinsam.keinWert }))
      .sort((a, b) => a.name.localeCompare(b.name, sprache))
      .map((b) => <option key={b.id} value={b.id}>{b.name}</option>);
  }

  const schnellfilter: Gruppe["elemente"] = [];
  if (umfang === "meine" && ich) {
    schnellfilter.push({ verknuepfung: "oder", elemente: [
      { feld: "investmentmanagerId", operator: "ist", wert: ich.id },
      { feld: "projektleiterId", operator: "ist", wert: ich.id },
    ] });
  }
  if (status !== "alle") schnellfilter.push({ feld: "status", operator: "ist", wert: status });
  for (const [feld, wert] of [["fondsId", fondsId], ["investmentmanagerId", investmentmanagerId], ["projektleiterId", projektleiterId]] as const) {
    if (wert === OHNE_WERT) schnellfilter.push({ feld, operator: "leer" });
    else if (wert) schnellfilter.push({ feld, operator: "ist", wert });
  }
  const elemente = z.konfig.filter ? [...schnellfilter, z.konfig.filter] : schnellfilter;

  const basis: AbfrageEingabe = {
    filter: elemente.length > 0 ? { verknuepfung: "und", elemente } : undefined,
    sortierung: z.konfig.sortierung,
    spalten: [...new Set([...KARTENBASIS, ...felder.map((feld) => feld.schluessel)])].slice(0, 40).map((feld) => ({ feld })),
    ...(entprellt ? { suche: entprellt } : {}),
  };
  const bereit = z.bereit && (umfang === "alle" || Boolean(ich));
  const phasenFeld = z.felder.find((feld) => feld.schluessel === "phase");
  const phaseOptionen = phasenFeld ? optionenVon(phasenFeld, t) : [];
  const optionen: Option[] = PHASEN.map((p) => phaseOptionen.find((option) => option.schluessel === p)
    ?? { schluessel: p, label: t.dealPhase[p], farbe: "grau" });
  const vorschau = useQuery({
    ...crmAbfrage("deal", { ...basis, spalten: [{ feld: "titel" }], limit: 1 }),
    enabled: felderOffen && bereit,
    placeholderData: undefined,
  });

  function setzeFilter(feld: "fondsId" | "investmentmanagerId" | "projektleiterId", wert: string) {
    void navigate({ search: (alt) => ({ ...alt, [feld]: wert || undefined }), replace: true });
  }

  const ohne = (feld: string) => () => void navigate({ search: (alt) => ({ ...alt, [feld]: undefined }), replace: true });
  const rollenName = (id: string) => (id === OHNE_WERT ? f.nichtZugeordnet : (rollenNamen.get(id) ?? name(id) ?? t.gemeinsam.keinWert));
  // Aktive Filter als entfernbare Chips (Status „offen“ ist der Standard und kein Filter).
  const chips: { id: string; label: string; entfernen: () => void }[] = [
    ...(umfang === "meine" ? [{ id: "umfang", label: t.crm.pipelineMeineDeals, entfernen: ohne("umfang") }] : []),
    ...(status !== "offen" ? [{ id: "status", label: `${f.statusFilter}: ${status === "alle" ? t.gemeinsam.alle : t.dealStatus[status]}`, entfernen: ohne("status") }] : []),
    ...(fondsId ? [{ id: "fonds", label: `${f.fonds}: ${fondsId === OHNE_WERT ? f.ohneFonds : (fonds.data?.find((x) => x.id === fondsId)?.name ?? t.gemeinsam.keinWert)}`, entfernen: ohne("fondsId") }] : []),
    ...(investmentmanagerId ? [{ id: "im", label: `${f.investmentmanager}: ${rollenName(investmentmanagerId)}`, entfernen: ohne("investmentmanagerId") }] : []),
    ...(projektleiterId ? [{ id: "pl", label: `${f.projektleiter}: ${rollenName(projektleiterId)}`, entfernen: ohne("projektleiterId") }] : []),
    ...(gruppe === "dealtyp" ? [{ id: "gruppe", label: t.crm.pipelineGruppieren, entfernen: ohne("gruppe") }] : []),
  ];

  function setzeDarstellung(wert: "board" | "liste") {
    void navigate({ search: (alt) => ({ ...alt, darstellung: wert === "board" ? undefined : wert, ...(wert === "liste" ? {} : { liste: undefined }) }), replace: true });
  }

  async function phaseWechseln(karte: Zeile, nach: DealPhase) {
    setPhasenfehler((alt) => ({ ...alt, [karte.id]: undefined }));
    try {
      await verschieben.mutateAsync({ id: karte.id, nachPhase: nach });
    } catch (fehler) {
      setPhasenfehler((alt) => ({ ...alt, [karte.id]: { fehler, nach } }));
      throw fehler;
    }
  }

  /** Übernimmt die frühere Betreuung als Investmentmanagement, wenn genau eine Person passt; sonst öffnet sich die Auswahl. */
  async function uebernehmen(deal: Arbeitsdeal) {
    setUebernahme(deal.id);
    try {
      const { benutzer } = await client.fetchQuery(dealZustaendige(deal.id));
      const person = passendePerson(deal.betreuung, benutzer, sprache);
      if (!person) {
        setZuordnen(deal);
        return;
      }
      await zuweisung.mutateAsync({ deal, investmentmanagerId: person.id });
      setMeldung(f.zuordnungGespeichert(deal.titel));
    } catch {
      // Die Auswahl zeigt den Fehler und lädt bei einem Konflikt neu.
      setZuordnen(deal);
    } finally {
      setUebernahme(null);
    }
  }

  function karte(k: Zeile, bezuege: Record<string, string | null>, stand: DealKartenstand | undefined) {
    const stat = String(k.status ?? "offen") as Deal["status"];
    const arbeitsdeal = arbeitsdeals.get(k.id);
    const unternehmen = kartenUnternehmen(k, bezuege);
    const zuordnung = stand ?? arbeitsdeal;
    const rollenfelder = felder.filter((feld) => feld.schluessel === "investmentmanager" || feld.schluessel === "projektleiter");
    const sichtbareNamen = new Set(rollenfelder.map((feld) => zellText(feld, k[feld.schluessel], bezuege, t, sprache)).filter(Boolean));
    const namen = [...new Set([zuordnung?.investmentmanagerName, zuordnung?.projektleiterName].filter((n): n is string => !!n))];
    const fehlendeNamen = namen.filter((n) => !sichtbareNamen.has(n));
    const unzugeordnet = namen.length === 0 && sichtbareNamen.size === 0;
    // Frühere Freitext-Betreuung ohne zugeordnete Person: Sie bleibt sichtbar, bis jemand sie übernimmt.
    const bisher = unzugeordnet ? arbeitsdeal?.betreuung : undefined;
    const darfZuordnenHier = Boolean(arbeitsdeal && stat === "offen" && darfBearbeiten(k.id));
    const blockiert = phasenfehler[k.id];
    const titel = String(k.titel ?? "");
    return (
      <>
        {unternehmen && typeof k.unternehmen === "string" ? (
          <p className="app-deal__titel">
            <Datensatzlink objekt="organisation" id={k.unternehmen} draggable={false}>
              {unternehmen}
            </Datensatzlink>
          </p>
        ) : null}
        <DealKartenwerte felder={felder} werte={k} bezuege={bezuege} />
        {unzugeordnet || fehlendeNamen.length > 0 ? (
          <p className="app-dealflow__kartenperson">{bisher ? f.karteBisher(bisher) : unzugeordnet ? f.karteNichtZugewiesen : f.kartenperson(fehlendeNamen.join(", "))}</p>
        ) : null}
        {stand ? <DealKartenaktivitaet stand={stand} offen={stat === "offen"} /> : null}
        {stat !== "offen" ? <Status variante={STATUS_VARIANTE[stat]}>{aufzaehlung(t.dealStatus, stat)}</Status> : null}
        {blockiert ? <DealPhasenfehler id={k.id} titel={titel} fondsId={zuordnung?.fondsId ?? null} {...blockiert} /> : null}
        {arbeitsdeal && darfZuordnenHier ? (
          <Button className="app-dealflow__karte-zuweisen" groesse="s" variante="sekundaer" beschaeftigt={uebernahme === k.id}
            aria-label={bisher ? f.betreuungUebernehmenFuer(bisher, titel) : istUnzugeordnet(arbeitsdeal) ? f.zuweisenFuer(titel) : f.zuordnenFuer(titel)} onClick={() => {
            setMeldung("");
            if (bisher) void uebernehmen(arbeitsdeal);
            else setZuordnen(arbeitsdeal);
          }}>{bisher ? f.betreuungUebernehmen : istUnzugeordnet(arbeitsdeal) ? f.zuweisen : f.zuordnen}</Button>
        ) : null}
      </>
    );
  }

  return (
    <>
      <Werkzeuge
        z={z}
        objekt="deal"
        suche={eingabe}
        onSuche={setEingabe}
        onAnsicht={(id) => void navigate({ search: (alt) => ({ ...alt, ansicht: id ?? "keine" }), replace: true })}
        istVerwalter={Boolean(ich?.globalVerwalter)}
        mitSpalten={alsListe}
        listeId={alsListe ? listeId : undefined}
        listenwahl={alsListe ? (
          <Auswahl kompakt labelVersteckt label={t.crm.liste} value={listeId ?? ""} onChange={(e) => void navigate({ search: (alt) => ({ ...alt, liste: e.target.value || undefined, ansicht: undefined }), replace: true })} className="app-crm__listenwahl">
            <option value="">{t.crm.alleDatensaetze(t.crm.objekte.deal)}</option>
            {(listen.data ?? []).map((l) => <option key={l.id} value={l.id}>{`${l.name} (${l.eintraege})`}</option>)}
          </Auswahl>
        ) : undefined}
        // In der Liste exportiert die Ansicht (Spalten, Liste); auf dem Board die festen Felder der Pipeline.
        exportEingabe={alsListe
          ? { ...basis, spalten: z.konfig.spalten.map((sp) => ({ feld: sp.feld })), ...(listeId ? { listeId } : {}) }
          : { ...basis, spalten: ["titel", "unternehmen", "dealtyp", "phase", "status", "ticket", "investmentmanager", "projektleiter", "quelle", "betreuung", "aktualisiertAm"].map((feld) => ({ feld })) }}
        vorne={
          <Popover className="app-dealflow__auswahl" kante="links" aria-label={f.auswahl} ausloeserLabel={chips.length > 0 ? `${f.auswahl} · ${chips.length}` : f.auswahl} ausloeser={<>{f.auswahl}{chips.length > 0 ? ` · ${chips.length}` : ""}</>} aktiv={chips.length > 0}>
            <div className="app-dealflow__filter" ref={filterLeiste} tabIndex={-1}>
              <div className="app-gruppe">
                <span className="cw-feld__label">{f.statusFilter}</span>
                <Segment
                  aria-label={f.statusFilter}
                  value={status}
                  onChange={(wert) => void navigate({ search: (alt) => ({ ...alt, status: wert === "offen" ? undefined : wert }), replace: true })}
                  options={[
                    { wert: "alle", label: t.gemeinsam.alle },
                    ...STATUSWERTE.map((wert) => ({ wert, label: t.dealStatus[wert] })),
                  ]}
                />
              </div>
              <Auswahl kompakt label={f.fonds} value={fondsId} onChange={(e) => setzeFilter("fondsId", e.target.value)} disabled={fonds.isPending}>
                <option value="">{f.alleFonds}</option>
                <option value={OHNE_WERT}>{f.ohneFonds}</option>
                {fonds.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Auswahl>
              <Auswahl kompakt label={f.investmentmanager} value={investmentmanagerId} onChange={(e) => setzeFilter("investmentmanagerId", e.target.value)}>
                <option value="">{f.alleInvestmentmanager}</option>
                <option value={OHNE_WERT}>{f.nichtZugeordnet}</option>
                {rollenOptionen(investmentmanagerIds, investmentmanagerId)}
              </Auswahl>
              <Auswahl kompakt label={f.projektleiter} value={projektleiterId} onChange={(e) => setzeFilter("projektleiterId", e.target.value)}>
                <option value="">{f.alleProjektleiter}</option>
                <option value={OHNE_WERT}>{f.nichtZugeordnet}</option>
                {rollenOptionen(projektleiterIds, projektleiterId)}
              </Auswahl>
              <label className="app-dealflow__kontrollfeld">
                <Kontrollfeld checked={gruppe === "dealtyp"} onChange={(e) => {
                  const gruppieren = e.target.checked;
                  void navigate({ search: (alt) => ({ ...alt, gruppe: gruppieren ? "dealtyp" : undefined }), replace: true });
                }} />
                {t.crm.pipelineGruppieren}
              </label>
              {darstellung === "board" ? <Button groesse="s" variante="sekundaer" disabled={!bereit || !kartenfelder.isSuccess} onClick={() => {
                setMeldung("");
                setFelderOffen(true);
              }}>{f.kartenfelder}</Button> : null}
            </div>
          </Popover>
        }
        hinten={
          <Segment<"board" | "liste">
            aria-label={t.gemeinsam.ansicht}
            value={darstellung}
            onChange={setzeDarstellung}
            options={[
              { wert: "board", label: f.ansichtBoard },
              { wert: "liste", label: t.crm.pipelineListe },
            ]}
          />
        }
      />
      {chips.length > 0 ? (
        <ul className="app-filterchips" aria-label={f.aktiveFilter}>
          {chips.map((c) => (
            <li key={c.id}>
              <span className="app-filterchip">
                {c.label}
                <button type="button" className="app-filterchip__weg" aria-label={f.filterEntfernen(c.label)} onClick={c.entfernen}>
                  <XIcon size={12} />
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="cw-nur-lesen" role="status">{meldung}</div>
      <FehlerHinweis fehler={fehler ?? (darstellung === "board" ? kartenfelder.error : null) ?? fonds.error ?? liste.error} />

      {alsListe ? (
        bereit ? (
          <CrmGitter
            objekt="deal"
            z={z}
            vorfilter={schnellfilter}
            suche={entprellt || undefined}
            listeId={listeId}
            listen={listen.data ?? []}
            darfSchreiben={darf("bearbeiter", null, "dealflow")}
            darfListenfelder={Boolean(aktuelleListe && (ich?.globalVerwalter || aktuelleListe.besitzerId === ich?.id))}
            gruppierung={gruppe === "dealtyp" ? "dealtyp" : undefined}
            beschriftung={t.crm.pipelineListenname}
            onOeffnen={onOeffnen}
          />
        ) : null
      ) : <DealPipelineErgebnisse
        basis={basis}
        gruppiert={gruppe === "dealtyp"}
        bereit={bereit && !kartenfelder.isPending}
        board={{
          optionen,
          summe: true,
          darfVerschieben: (k) => k.status === "offen" && darfBearbeiten(k.id),
          onVerschieben: (k, nach) => phaseWechseln(k, nach as DealPhase),
          ohneNeu: ["closing"],
          kartenTitel: (k) => ({ text: String(k.titel ?? ""), id: k.id }),
          karte,
        }}
        onNeu={onNeu ? (phase, dealtyp) => onNeu({ phase: phase as DealPhase | undefined, dealtyp }) : undefined}
        onListe={() => setzeDarstellung("liste")}
      />}
      {felderOffen ? <DealKartenfelderDialog katalog={feldkatalog} aktiv={felder.map((feld) => feld.schluessel)} vorschauId={vorschau.data?.daten[0]?.id}
        onSchliessen={() => setFelderOffen(false)} onGespeichert={() => {
          setFelderOffen(false);
          setMeldung(f.kartenfelderGespeichert);
        }} /> : null}
      {zuordnen ? <DealZuordnungDialog deal={zuordnen} onSchliessen={() => setZuordnen(null)} onGespeichert={() => {
        setZuordnen(null);
        setMeldung(f.zuordnungGespeichert(zuordnen.titel));
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) filterLeiste.current?.focus();
        });
      }} /> : null}
    </>
  );
}
