import { lazy, useEffect } from "react";
import { FondsMeta } from "../komponenten/FondsMeta";
import { getRouteApi, Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Button, ChartPieSliceIcon, UsersIcon, Seitenkopf, Seitenraster, SprungAbschnitt, Sprungmarken, Tabelle, Tabs, Leer } from "@carraway/ui";
import { fondsListe, fondsUebersicht } from "../api/abfragen-kern";
import { StichtagMenue } from "../komponenten/StichtagMenue";
import { heuteIso } from "../api/datum";
import { ZusagenAbdeckung } from "../komponenten/ZusagenAbdeckung";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { Skelettzeilen } from "../komponenten/Skelett";
import { useT } from "../i18n";
import { useSichtbar } from "../lib/bereiche";
import { useBereich, useRechte } from "../lib/rechte";
import { letzterFonds, merkeFonds } from "../zustand";
import { fondsSeite } from "../lib/fondswahl";
import FondsStammdaten from "../komponenten/FondsStammdaten";
import type { fondsInhalteTabs } from "../komponenten/FondsInhalte";
import { Betrag } from "../komponenten/Betrag";

const FondsPeriodensperre = lazy(() => import("../komponenten/FondsPeriodensperre"));
const FondsInhalte = lazy(() => import("../komponenten/FondsInhalte"));
const FondsInvestorenzugaenge = lazy(() => import("../komponenten/FondsInvestorenzugaenge"));
const FondsMandate = lazy(() => import("../komponenten/MandateAbschnitt").then((m) => ({ default: m.FondsMandate })));
const listenRoute = getRouteApi("/funds");

/**
 * Fondsliste (`/funds`). Die Bereiche eines Fonds (Stammdaten, Kapitalkonten, Investoren und Zugänge, Dokumente) haben je eine eigene Adresse im Fonds.
 * Mit `?seite=<eintrag>` ist sie die Fondswahl für eine Seite, die es nur je Fonds gibt (Entscheidung 530): nur Fonds mit dem Bereich der Seite, der
 * zuletzt gewählte zuerst; mit genau einem solchen Fonds öffnet sich die Seite direkt.
 */
export function FondsverwaltungSeite() {
  const t = useT();
  const f = t.fondsVerwaltung;
  const navigate = listenRoute.useNavigate();
  const { seite: eintrag } = listenRoute.useSearch();
  const { darf } = useRechte();
  const { data: alleFonds } = useSuspenseQuery(fondsListe());
  const wahl = fondsSeite(eintrag);
  const zuletzt = letzterFonds();
  const liste = wahl
    ? alleFonds.filter((e) => darf(wahl.stufe ?? "betrachter", e.id, wahl.bereich)).sort((a, b) => Number(b.id === zuletzt) - Number(a.id === zuletzt))
    : alleFonds;
  const einziger = wahl && liste.length === 1 ? liste[0]!.id : undefined;
  useEffect(() => {
    if (wahl && einziger) void navigate({ to: `/funds/$fundId/${wahl.pfad}` as never, params: { fundId: einziger } as never, search: {} as never, replace: true });
  }, [wahl, einziger, navigate]);
  const onFondsWahl = (fundId: string) => void navigate({ to: "/funds/$fundId/settings", params: { fundId }, search: {} });
  return (
    <div className="app-seite">
      {wahl ? (
        <Seitenkopf titel={wahl.label(t)} meta={f.fondsWaehlen} />
      ) : (
        <Seitenkopf titel={t.nav.fonds} aktionen={<FondsStammdaten onFondsWahl={onFondsWahl} />} />
      )}
      <Tabelle
        beschriftung={f.liste}
        zeilen={liste}
        zeilenSchluessel={(eintrag) => eintrag.id}
        leer={<Leer titel={t.platzhalter.keinFondsTitel} beschreibung="" />}
        spalten={[
          {
            schluessel: "name",
            kopf: t.kopf.fonds,
            zeilenZiel: true,
            zelle: (eintrag) =>
              wahl ? (
                <Link className="cw-tabelle__name" to={`/funds/$fundId/${wahl.pfad}` as never} params={{ fundId: eintrag.id } as never} search={{} as never} onClick={() => merkeFonds(eintrag.id)}>{eintrag.name}</Link>
              ) : darf("betrachter", eintrag.id, "portfolio") ? (
                <Link className="cw-tabelle__name" to="/funds/$fundId" params={{ fundId: eintrag.id }} search={{}}>{eintrag.name}</Link>
              ) : (
                <Link className="cw-tabelle__name" to="/funds/$fundId/settings" params={{ fundId: eintrag.id }} search={{}}>{eintrag.name}</Link>
              ),
          },
          { schluessel: "vintage", kopf: f.vintage, zahl: true, zelle: (eintrag) => eintrag.vintage },
          { schluessel: "kapital", kopf: t.portfolio.zeichnungskapital, zahl: true, zelle: (eintrag) => <Betrag wert={eintrag.zeichnungskapital} waehrung={eintrag.waehrung} /> },
        ]}
      />
    </div>
  );
}

/** Bereich der Fondsverwaltung, je mit eigener Adresse unter `/funds/$fundId/…`. */
type Ort = "settings" | "capital" | "investors" | "documents";

const PFAD: Record<Ort, "/funds/$fundId/settings" | "/funds/$fundId/capital" | "/funds/$fundId/investors" | "/funds/$fundId/documents"> = {
  settings: "/funds/$fundId/settings",
  capital: "/funds/$fundId/capital",
  investors: "/funds/$fundId/investors",
  documents: "/funds/$fundId/documents",
};

export const FondsEinstellungenSeite = () => <FondsBereich ort="settings" />;
export const FondsKapitalSeite = () => <FondsBereich ort="capital" />;
export const FondsInvestorenSeite = () => <FondsBereich ort="investors" />;
export const FondsDokumenteSeite = () => <FondsBereich ort="documents" />;

function FondsBereich({ ort }: { ort: Ort }) {
  const t = useT();
  const f = t.fondsVerwaltung;
  const { fundId } = useParams({ strict: false }) as { fundId: string };
  const suche = useSearch({ strict: false }) as { tab?: string; stichtag?: string; stand?: string };
  const navigate = useNavigate();
  const { darf } = useRechte();
  const { data: liste } = useSuspenseQuery(fondsListe());
  const fonds = liste.find((eintrag) => eintrag.id === fundId);
  const mitFinanzen = useBereich("finanzen");
  const stammdaten = ort === "settings";
  const inAbgrenzung = stammdaten && mitFinanzen;
  const uebersicht = useQuery({
    ...fondsUebersicht(fonds?.id ?? "", undefined, suche.stand),
    enabled: Boolean(fonds) && inAbgrenzung && !suche.stichtag,
  });
  const datum = suche.stichtag ?? uebersicht.data?.stichtag;
  useEffect(() => {
    if (fonds) merkeFonds(fonds.id);
  }, [fonds]);
  const verwaltet = fonds ? darf("verwalter", fonds.id, "fondsverwaltung") : false;
  // Kapital, Abgrenzung, Dokumente und eigene Felder gehören anderen Bereichen (`lib/bereiche.ts`) und fehlen ohne ihn.
  const ziele = useSichtbar("fondsverwaltung", ["stammdaten", "gremien", "kapital", ...(verwaltet ? ["investoren"] : []), "abgrenzung", ...(verwaltet ? ["sperre"] : []), "dokumente", "felder"].map((id) => ({ id, tab: id })));
  const darf_ = (id: string) => ziele.some((z) => z.id === id);
  // Investoren und Zugänge sehen nur Verwalter des Fonds; ohne das Recht gilt die Seite der Kapitalkonten.
  const investorenOhneRecht = ort === "investors" && Boolean(fonds) && !(verwaltet && darf_("investoren"));
  useEffect(() => {
    if (investorenOhneRecht) void navigate({ to: PFAD.capital, params: { fundId }, search: {}, replace: true });
  }, [investorenOhneRecht, navigate, fundId]);

  if (!fonds) return null;
  const gehe = (ziel: Ort, ersetzen = false) => void navigate({ to: PFAD[ziel], params: { fundId: fonds.id }, search: {}, replace: ersetzen });
  const inhalt = (tab: (typeof fondsInhalteTabs)[number]) => {
    if (tab === "abgrenzung" && !datum) {
      return uebersicht.isError ? (
        <>
          <FehlerHinweis fehler={uebersicht.error} />
          <Button variante="sekundaer" onClick={() => void uebersicht.refetch()}>{t.gemeinsam.erneutVersuchen}</Button>
        </>
      ) : <Skelettzeilen anzahl={2} />;
    }
    return <FondsInhalte fondsId={fonds.id} waehrung={fonds.waehrung} tab={tab} stichtag={tab === "abgrenzung" ? datum : suche.stichtag} stand={suche.stand} />;
  };
  const abschnitte = [
    { id: "stammdaten", label: f.stammdaten, inhalt: () => <FondsStammdaten fondsId={fonds.id} onFondsWahl={(id) => void navigate({ to: PFAD.settings, params: { fundId: id }, search: {} })} /> },
    { id: "gremien", label: t.tabs.gremien, inhalt: () => <FondsMandate fondsId={fonds.id} /> },
    { id: "abgrenzung", label: t.tabs.abgrenzung, inhalt: () => inhalt("abgrenzung") },
    ...(verwaltet ? [{ id: "sperre", label: t.verwaltung.sperre.titel, inhalt: () => <section className="app-karte"><h2 className="cw-t-untertitel app-karte__titel">{t.verwaltung.sperre.titel}</h2><p>{t.verwaltung.sperre.einleitung}</p><FondsPeriodensperre fondsId={fonds.id} /></section> }] : []),
    { id: "felder", label: t.zusatzfelder.tab, inhalt: () => inhalt("felder") },
  ].filter((a) => darf_(a.id));
  const kapitalReiter = [
    // Kapitalkonten und Investoren haben eigene Adressen; die Reiter sind Links.
    { id: "capital", icon: ChartPieSliceIcon, label: f.kapital, href: `/funds/${fonds.id}/capital` },
    ...(verwaltet && darf_("investoren") ? [{ id: "investors", icon: UsersIcon, label: f.investoren, href: `/funds/${fonds.id}/investors` }] : []),
  ].filter((r) => r.id !== "capital" || darf_("kapital"));
  const mitWissensstand = !stammdaten || abschnitte.some((a) => a.id === "felder") || Boolean(suche.stand);
  const setzeSuche = (neu: { stichtag?: string; stand?: string }) => void navigate({ to: PFAD[ort], params: { fundId: fonds.id }, search: (alt: Record<string, unknown>) => ({ ...alt, ...neu }) as never, replace: true });
  return (
    <div className="app-seite" key={fonds.id}>
      <Seitenkopf
        titel={ort === "investors" ? t.nav.reiter.zugaenge : ort === "capital" ? t.nav.investoren : ort === "documents" ? t.nav.dokumente : t.nav.stammdaten}
        meta={<FondsMeta fondsId={fonds.id} name={fonds.name} ziel={ort === "settings" ? "stammdaten" : undefined} />}
        zeitbezug={inAbgrenzung || mitWissensstand ? (
          <StichtagMenue
            fondsId={fonds.id}
            stichtag={inAbgrenzung ? (datum ?? "") : ort === "capital" ? (suche.stichtag ?? heuteIso()) : ""}
            onStichtag={inAbgrenzung || ort === "capital" ? (stichtag) => setzeSuche({ stichtag }) : undefined}
            zusatzKurz={ort === "capital" && !suche.stichtag ? t.kopf.tagesstand : undefined}
            ohneWahl={ort === "capital" ? { label: t.kopf.tagesstand, gewaehlt: Boolean(suche.stichtag) } : undefined}
            stand={suche.stand}
            onStand={mitWissensstand ? (stand) => setzeSuche({ stand }) : undefined}
          />
        ) : null}
      />
      {/* Unvollständige LP-Zusagen sperren Abrufe, Ausschüttungen und Kosten; der Bereich Investoren zeigt den Hinweis selbst. */}
      {fonds.zusagenVollstaendig === false && ort !== "investors" ? (
        <ZusagenAbdeckung
          abgedeckt={fonds.abgedeckt}
          zeichnungskapital={fonds.zeichnungskapital}
          waehrung={fonds.waehrung}
          aktion={verwaltet ? <Button variante="ruhig" onClick={() => gehe("investors")}>{t.portfolio.zusagen.zumVervollstaendigen}</Button> : undefined}
        />
      ) : null}
      {ort === "capital" || ort === "investors" ? (
        kapitalReiter.length > 1 ? (
          <Tabs fest aria-label={t.nav.investoren} aktiv={ort === "investors" ? "investors" : "capital"} onWechsel={(id) => gehe(id === "investors" ? "investors" : "capital")} tabs={kapitalReiter}>
            {ort === "investors" ? <FondsInvestorenzugaenge fondsId={fonds.id} /> : inhalt("kapital")}
          </Tabs>
        ) : investorenOhneRecht ? null : (
          inhalt("kapital")
        )
      ) : ort === "documents" ? (
        inhalt("dokumente")
      ) : (
        <>
          <Sprungmarken
            className="cw-sprungmarken--fest"
            aria-label={f.bereiche}
            marken={abschnitte.map((a) => ({ id: a.id, label: a.label }))}
            ziel={abschnitte.some((a) => a.id === suche.tab) ? suche.tab : undefined}
            onWahl={(id) => void navigate({ to: PFAD.settings, params: { fundId: fonds.id }, search: (alt: Record<string, unknown>) => ({ ...alt, tab: id === "stammdaten" ? undefined : id }) as never, replace: true, resetScroll: false })}
          />
          <Seitenraster>
            {abschnitte.map((a) => (
              <SprungAbschnitt key={a.id} id={a.id} label={a.label} raster>
                {a.inhalt()}
              </SprungAbschnitt>
            ))}
          </Seitenraster>
        </>
      )}
    </div>
  );
}
