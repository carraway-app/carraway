import type { KeyboardEvent, RefObject } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useNavigate, type NavigateOptions } from "@tanstack/react-router";
import { ArrowRightIcon, BankIcon, BuildingsIcon, BriefcaseIcon, Button, ChartPieSliceIcon, FileTextIcon, UserCircleIcon } from "@carraway/ui";
import { suche } from "../api/abfragen";
import { fondsListe } from "../api/abfragen-kern";
import { crmListen } from "../api/crm";
import { useRechte } from "../lib/rechte";
import { firmaZiel, type FirmenZiel } from "../lib/firma";
import { aufzaehlung, useT } from "../i18n";
import { Schnellaktionen } from "./crm/Zelle";

type Ziel = { to: "/people/$id" | "/deals/$id" | "/documents/$id"; id: string; seite?: number } | { to: "/funds"; fondsId: string } | { firma: FirmenZiel };
interface Eintrag {
  schluessel: string;
  gruppe: "portfolio" | "fonds" | "organisationen" | "personen" | "deals" | "dokumente";
  label: string;
  info: string;
  ziel: Ziel;
  /** Kontaktwege des Treffers für die Schnellaktionen neben dem Eintrag (bei Deals die des Unternehmens). */
  kontakt?: Record<string, unknown>;
  /** Name, den die Schnellaktionen nennen. */
  kontaktName?: string;
}

// Reihenfolge der Trefferarten: Unternehmen im Portfolio zuerst, danach wie bisher.
const gruppenIcons = { portfolio: ChartPieSliceIcon, fonds: BankIcon, organisationen: BuildingsIcon, personen: UserCircleIcon, deals: BriefcaseIcon, dokumente: FileTextIcon };

/** Ein Ort der Seitenleiste oder ein Reiter, den die Suche findet (Name, Zusammenhang, Ziel). */
export interface SuchOrt {
  schluessel: string;
  label: string;
  ziel: NavigateOptions;
}

export function waermeSuchdatenVor(queryClient: QueryClient, kontakteLesen: boolean) {
  void queryClient.prefetchQuery(fondsListe());
  if (kontakteLesen) void queryClient.prefetchQuery(crmListen());
}

/**
 * Globale Suche und Navigation: Datensätze (serverseitig gerankt und nach Rechten gefiltert), die Orte der Seitenleiste und ihre Reiter.
 * Aktionen (Anlegen, Importieren) stehen sichtbar auf den Seiten, nicht hier. Mit Pfeiltasten wählen, mit Eingabe öffnen.
 */
export default function SuchDialog({ onSchliessen, orte, eingabe, q, aendereEingabe, feld, liste, trefferKnoepfe, fokussiereTreffer }: {
  onSchliessen: () => void;
  orte: readonly SuchOrt[];
  eingabe: string;
  q: string;
  aendereEingabe: (wert: string) => void;
  feld: RefObject<HTMLInputElement | null>;
  liste: RefObject<HTMLUListElement | null>;
  trefferKnoepfe: () => HTMLElement[];
  fokussiereTreffer: (treffer: HTMLElement | undefined) => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const suchbegriff = eingabe.trim();
  const sucheAktuell = q === suchbegriff && q.length >= 2;
  const abfrage = useQuery({ ...suche(q), enabled: sucheAktuell });
  const daten = sucheAktuell ? abfrage.data : undefined;
  const fonds = useQuery(fondsListe());
  const normalisiert = suchbegriff.toLowerCase();
  const fondsTreffer = suchbegriff.length >= 2
    ? fonds.data?.filter((f) => [f.name, f.kurzname].some((name) => name.toLowerCase().includes(normalisiert))).slice(0, 8)
    : [];
  const { darf } = useRechte();
  const kontakteLesen = darf("betrachter", null, "kontakte");
  // Unternehmen im Portfolio: die API liefert nur Beteiligungen aus Fonds mit Recht Portfolio. Eine Beteiligung führt direkt dorthin; bei mehreren
  // steht je Fonds eine Zeile da und (mit Recht Kontakte) eine Zeile für das Unternehmen selbst, das dann nicht noch einmal unter Organisationen erscheint.
  const proFirma = new Map<string, NonNullable<typeof daten>["beteiligungen"]>();
  for (const b of daten?.beteiligungen ?? []) proFirma.set(b.organisation.id, [...(proFirma.get(b.organisation.id) ?? []), b]);
  const firmenZeilen = [...proFirma.values()].flatMap((positionen): Eintrag[] => {
    const org = positionen[0]!.organisation;
    const zeilen = positionen.map((b): Eintrag => ({ schluessel: `b${b.id}`, gruppe: "portfolio", label: org.name, info: b.fonds.name, ziel: { firma: firmaZiel({ beteiligungId: b.id, organisationId: b.organisation.id, fondsId: b.fondsId }) } }));
    if (positionen.length === 1 || !kontakteLesen) return zeilen;
    return [...zeilen, { schluessel: `bo${org.id}`, gruppe: "portfolio", label: org.name, info: t.suche.unternehmenInFonds(positionen.map((b) => b.fonds.name).join(", ")), ziel: { firma: firmaZiel({ organisationId: org.id, art: "unternehmen" }) } }];
  });
  const firmaAlsZeile = new Set(firmenZeilen.flatMap((e) => (e.schluessel.startsWith("bo") ? [e.schluessel.slice(2)] : [])));
  const eintraege: Eintrag[] = [
    ...firmenZeilen,
    ...(fondsTreffer ?? []).map((f): Eintrag => ({ schluessel: `f${f.id}`, gruppe: "fonds", label: f.name, info: f.kurzname, ziel: { to: "/funds", fondsId: f.id } })),
    ...(daten?.organisationen ?? []).filter((o) => !firmaAlsZeile.has(o.id)).map((o): Eintrag => ({ schluessel: `o${o.id}`, gruppe: "organisationen", label: o.name, info: [aufzaehlung(t.organisationArt, o.art), o.ort].filter(Boolean).join(" · "), ziel: { firma: firmaZiel({ organisationId: o.id, art: o.art }) }, kontakt: o, kontaktName: o.name })),
    ...(daten?.personen ?? []).map((p): Eintrag => ({ schluessel: `p${p.id}`, gruppe: "personen", label: `${p.vorname} ${p.nachname}`, info: p.organisation?.name ?? t.suche.ohneOrganisation, ziel: { to: "/people/$id", id: p.id }, kontakt: p, kontaktName: `${p.vorname} ${p.nachname}` })),
    ...(daten?.deals ?? []).map((d): Eintrag => ({ schluessel: `d${d.id}`, gruppe: "deals", label: d.titel, info: `${d.organisation.name} · ${aufzaehlung(t.dealPhase, d.phase)}`, ziel: { to: "/deals/$id", id: d.id }, kontakt: d.organisation, kontaktName: d.organisation.name })),
    ...(daten?.dokumente ?? []).map((x): Eintrag => ({ schluessel: `x${x.id}-${x.seite}`, gruppe: "dokumente", label: x.dateiname, info: `${t.suche.dokumentSeite(x.seite)}${x.quelle === "ocr" ? ` (${t.suche.dokumentOcr})` : ""} · ${x.ausschnitt.replaceAll("\u27e6", "").replaceAll("\u27e7", "")}`, ziel: { to: "/documents/$id", id: x.id, seite: x.seite } })),
  ];

  const dealsLesen = darf("betrachter", null, "dealflow");
  const listen = useQuery({ ...crmListen(), enabled: kontakteLesen });
  const b = t.suche.befehle;
  // Die Zielseite kann ein neues Formular öffnen, das als einzige Überlagerung den Fokus übernimmt.
  const geheZu: typeof navigate = (optionen) => {
    onSchliessen();
    return navigate(optionen);
  };
  const alleBefehle: { schluessel: string; label: string; aktion: () => void }[] = [
    // Orte der aktuellen Leiste und ihre Reiter zuerst
    ...orte.map((o) => ({ schluessel: `ort-${o.schluessel}`, label: o.label, aktion: () => void geheZu(o.ziel) })),
    { schluessel: "fonds", label: b.fonds, aktion: () => geheZu({ to: "/funds", search: {} }) },
    ...(kontakteLesen ? [
      { schluessel: "o", label: b.unternehmen, aktion: () => geheZu({ to: "/contacts", search: {} }) },
      { schluessel: "p", label: b.kontakte, aktion: () => geheZu({ to: "/contacts", search: { objekt: "person" } }) },
      ...(dealsLesen ? [{ schluessel: "dt", label: b.dealTabelle, aktion: () => geheZu({ to: "/dealflow", search: { darstellung: "liste" } }) }] : []),
      ...(listen.data ?? []).filter((l) => l.objekt !== "deal" || dealsLesen).map((l) => ({ schluessel: `l${l.id}`, label: b.liste(l.name), aktion: () => geheZu({ to: "/contacts", search: { liste: l.id, ...(l.objekt === "organisation" ? {} : { objekt: l.objekt }) } }) })),
    ] : []),
    ...(dealsLesen ? [{ schluessel: "db", label: b.board, aktion: () => geheZu({ to: "/dealflow", search: {} }) }] : []),
  ];
  // Orte der Leiste und ihre Reiter vollständig (höchstens etwa 30), dazu bis zu 14 weitere Befehle.
  const passt = (x: { label: string }) => x.label.toLowerCase().includes(normalisiert);
  const befehle = [...alleBefehle.filter((x) => x.schluessel.startsWith("ort-") && passt(x)).slice(0, 30), ...alleBefehle.filter((x) => !x.schluessel.startsWith("ort-") && passt(x)).slice(0, 14)];

  function oeffne({ ziel }: Eintrag) {
    if ("firma" in ziel) {
      void geheZu(ziel.firma);
    } else if (ziel.to === "/funds") {
      void (darf("betrachter", ziel.fondsId, "portfolio") ? geheZu({ to: "/funds/$fundId", params: { fundId: ziel.fondsId }, search: {} }) : geheZu({ to: "/funds/$fundId/settings", params: { fundId: ziel.fondsId }, search: {} }));
    } else {
      void geheZu({ to: ziel.to, params: { id: ziel.id }, ...(ziel.seite ? { search: { seite: ziel.seite } } : {}) });
    }
  }

  // Die Pfeiltasten wechseln zwischen Treffern, der Tabulator erreicht auch die Schnellaktionen.
  function beiListenTaste(e: KeyboardEvent<HTMLUListElement>) {
    if (e.nativeEvent.isComposing) return;
    const alle = trefferKnoepfe();
    const i = alle.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (e.key === "ArrowDown") fokussiereTreffer(alle[Math.min(i + 1, alle.length - 1)]);
      else if (i === 0) feld.current?.focus({ preventScroll: true });
      else fokussiereTreffer(alle[i - 1]);
    } else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      feld.current?.focus({ preventScroll: true });
      aendereEingabe(eingabe + e.key);
    } else if (e.key === "Backspace") {
      e.preventDefault();
      feld.current?.focus({ preventScroll: true });
      aendereEingabe(Array.from(eingabe).slice(0, -1).join(""));
    }
  }

  const gruppen = (Object.keys(gruppenIcons) as Eintrag["gruppe"][])
    .map((g) => ({ g, zeilen: eintraege.filter((e) => e.gruppe === g) }))
    .filter((x) => x.zeilen.length > 0);
  const quellen = [listen, ...(suchbegriff.length >= 2 ? [fonds] : []), ...(sucheAktuell ? [abfrage] : [])];
  const fehler = quellen.filter((quelle) => quelle.isError && !quelle.isFetching);
  const offline = quellen.some((quelle) => quelle.fetchStatus === "paused");
  const laedt = (suchbegriff.length >= 2 && !sucheAktuell) || quellen.some((quelle) => quelle.isPending && quelle.isFetching);
  const status = offline
    ? t.suche.offline
    : laedt
      ? t.suche.laedt
      : fehler.length > 0
        ? t.suche.fehler
        : eintraege.length > 0
          ? t.suche.ergebnisse(eintraege.length)
          : suchbegriff.length === 1
            ? t.suche.zuKurz
            : suchbegriff && befehle.length === 0
              ? t.suche.keine
              : "";

  return (
    <>
      <div className="app-suchpalette__status">
        <span role="status">{status}</span>
        {!offline && !laedt && fehler.length > 0 ? (
          <Button variante="sekundaer" onClick={() => {
            feld.current?.focus({ preventScroll: true });
            for (const quelle of fehler) void quelle.refetch();
          }}>{t.suche.erneut}</Button>
        ) : null}
      </div>
      <ul className="app-suchpalette__liste" ref={liste} aria-label={t.auswahl.treffer} onKeyDown={beiListenTaste}>
        {gruppen.map(({ g, zeilen }) => {
          const Icon = gruppenIcons[g];
          return (
            <li key={g}>
              <h3 className="app-gruppen-titel">{g === "fonds" ? t.nav.fonds : t.suche[g]}</h3>
              <ul>
                {zeilen.map((e) => (
                  <li key={e.schluessel} className="app-suchpalette__zeile">
                    <button type="button" className="app-auswahlliste__knopf" onClick={() => oeffne(e)}>
                      <Icon />
                      <span>
                        {e.label}
                        <span className="app-suchpalette__info">{e.info}</span>
                      </span>
                    </button>
                    {e.kontakt ? <Schnellaktionen werte={e.kontakt} name={e.kontaktName ?? e.label} /> : null}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
        {befehle.length > 0 ? (
          <li>
            <h3 className="app-gruppen-titel">{b.titel}</h3>
            <ul>
              {befehle.map((x) => (
                <li key={x.schluessel}>
                  <button type="button" className="app-auswahlliste__knopf" onClick={x.aktion}>
                    <ArrowRightIcon />
                    <span>{x.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ) : null}
      </ul>
    </>
  );
}
