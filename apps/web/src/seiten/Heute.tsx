import "./Arbeit.css";
import { lazy, Suspense, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { ButtonLink, Leer, Seitenkopf, Status, formatDatum } from "@carraway/ui";
import { heuteListe, type HeuteAbschnitt, type HeuteZeile } from "../api/heute";
import { FehlerHinweis } from "../komponenten/FehlerHinweis";
import { useRechte } from "../lib/rechte";
import { useSprache, useT } from "../i18n";

// Die Einrichtungsliste ist nur für globale Verwalter da und lädt mit ihnen (Heimat der Liste ist Heute, die Seitenleiste zeigt nur den Stand).
const EinrichtungKarte = lazy(() => import("../komponenten/Einrichtungsliste").then((m) => ({ default: m.EinrichtungKarte })));

/** Ein Pfad aus der Antwort des Servers (öffentliche Adresse mit Suche): normaler Link, Navigation im Router ohne neues Laden. */
function PfadLink({ pfad, label, beschriftung }: { pfad: string; label: string; beschriftung: string }) {
  const router = useRouter();
  return (
    <ButtonLink variante="sekundaer" groesse="s" href={pfad} aria-label={beschriftung} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      router.history.push(pfad);
    }}>{label}</ButtonLink>
  );
}

function Zeile({ quelle, z }: { quelle: string; z: HeuteZeile }) {
  const t = useT().arbeit.heute;
  const sprache = useSprache();
  const titel = quelle === "dealInbox" ? t.eingang(z.count ?? 0) : z.title || z.fundName || "";
  const teile = [
    z.fundName && z.fundName !== titel ? z.fundName : null,
    quelle === "valuations" ? t.bewertungen(z.count ?? 0) : null,
    quelle === "deadlines" && z.detail ? t.fristSchritt(z.detail) : null,
    quelle === "deadlines" ? t.fristTage(z.count ?? 0) : null,
    quelle !== "morningList" && quelle !== "capitalDrafts" && quelle !== "deadlines" ? z.detail : null,
  ].filter((x): x is string => Boolean(x));
  const datum = z.date ? (z.date.length > 10 ? new Date(z.date).toLocaleString(sprache === "en" ? "en-GB" : "de-DE", { dateStyle: "medium", timeStyle: "short" }) : formatDatum(z.date, sprache)) : null;
  const aktion = t.aktionen[quelle] ?? t.aktionen.followUps!;
  return (
    <li className="app-heute__zeile">
      <div className="app-heute__text">
        <span className="app-heute__titel">{titel}</span>
        {teile.length ? <span className="app-heute__zusatz">{teile.join(" · ")}</span> : null}
      </div>
      <div className="app-heute__datum">
        {datum ? <time className="app-zahl" dateTime={z.date ?? undefined}>{datum}</time> : null}
        {z.overdue ? <Status variante="fehlt">{t.ueberfaellig}</Status> : null}
      </div>
      <PfadLink pfad={z.path} label={aktion} beschriftung={t.aktionFuer(aktion, titel)} />
    </li>
  );
}

function Abschnitt({ a }: { a: HeuteAbschnitt }) {
  const t = useT().arbeit.heute;
  const id = `heute-${a.source}`;
  return (
    <section className="app-karte app-heute__abschnitt" aria-labelledby={id}>
      <h2 id={id} className="cw-t-untertitel app-karte__titel">
        {t.quellen[a.source] ?? a.source}
        {a.counted ? <span className="app-board__anzahl"> {a.rows.length}</span> : null}
      </h2>
      <ul className="app-heute__liste">
        {a.rows.map((z) => <Zeile key={z.id} quelle={a.source} z={z} />)}
      </ul>
      {a.truncated ? <p className="app-arbeit__hinweis">{t.gekuerzt}</p> : null}
      {!a.counted ? <p className="app-arbeit__hinweis">{t.nichtGezaehlt}</p> : null}
    </section>
  );
}

/** Heute (Entscheidung 531): was für die angemeldete Person offen ist, je Quelle; jede Zeile hat genau eine Aktion auf der Heimatseite des Vorgangs. */
export function HeuteSeite() {
  const t = useT();
  const h = t.arbeit.heute;
  const { ich, hatBereich } = useRechte();
  const abfrage = useQuery(heuteListe());
  const abschnitte = (abfrage.data?.sections ?? []).filter((a) => a.rows.length > 0);
  const leer = abfrage.data && abschnitte.length === 0;
  return (
    <div className="app-seite">
      <Seitenkopf titel={h.titel} untertitel={h.untertitel} info={h.beschreibung} />
      <FehlerHinweis fehler={abfrage.error} />
      {abfrage.isPending ? <section className="app-karte" aria-busy="true" aria-label={h.laedt}><div className="app-skelett app-skelett--zeile" aria-hidden="true" /></section> : null}
      {leer ? (
        <section className="app-karte">
          <Leer titel={h.leer} beschreibung={h.leerText} />
          <nav aria-label={h.einstiege} className="app-heute__einstiege">
            {hatBereich("portfolio") ? <Link to="/portfolio" search={{}}>{t.nav.dashboard}</Link> : null}
            <Link to="/funds" search={{}}>{t.nav.fonds}</Link>
            {hatBereich("kontakte") ? <Link to="/contacts">{t.nav.kontakte}</Link> : null}
            {hatBereich("dealflow") ? <Link to="/dealflow">{t.nav.dealflow}</Link> : null}
          </nav>
        </section>
      ) : null}
      {abschnitte.map((a) => <Abschnitt key={a.source} a={a} />)}
      {/* Die Einrichtung steht nach der fälligen Arbeit, damit die erste Bildschirmseite zeigt, was jetzt zu tun ist. */}
      {ich?.globalVerwalter ? <Suspense fallback={null}><EinrichtungKarte /></Suspense> : null}
    </div>
  );
}
