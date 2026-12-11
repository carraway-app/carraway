import type { NavigateOptions } from "@tanstack/react-router";
import { BEREICHE } from "@carraway/api/rechte/bereiche";
import type { Ich } from "../api/anmeldung";
import type { Texte } from "../i18n";
import { de } from "../i18n/de";
import { brotkruemel, hauptNavigation, leistenZiele, type Kontext, type NavDefinition } from "../komponenten/navigation";
import type { SitemapSeite } from "../sitemap";
import { ichDaten } from "./hilfen";

/** Teil des Routers, den die Prüfungen brauchen (der Router der Anwendung erfüllt ihn). */
export interface RouterAnsicht {
  routesById: Record<string, { id: string; fullPath: string }>;
  buildLocation: (optionen: never) => { pathname: string };
  /** Liefert Zweig, Pfadparameter und die gefundene Route (dritter Wert). */
  getMatchedRoutes: (pfad: string) => readonly [unknown, unknown, { id: string } | undefined];
}

/** Adressmuster ohne abschließenden Schrägstrich (außer der Wurzel). */
export const ohneSchlussstrich = (pfad: string) => (pfad.length > 1 ? pfad.replace(/\/$/, "") : pfad);

/** Eine Beispieladresse zum Muster: Pfadparameter und der Rest-Parameter werden zu `x`. */
export const musterPfad = (pfad: string) => ohneSchlussstrich(pfad).replace(/\$[A-Za-z]*/g, "x");

/** Seiten des Verzeichnisses, die zur Anwendung gehören (nicht zu einem eigenen Einstieg). */
export const derAnwendung = (seiten: readonly SitemapSeite[]) => seiten.filter((s) => (s.einstieg ?? "anwendung") === "anwendung");

const ALS_SEITE = new Set(["seite", "weiche"]);

/** Router und Verzeichnis in beide Richtungen: gleiche Kennungen, gleiche Adressen, jede Beispieladresse trifft ihre Route. */
export function pruefeRouterGegenVerzeichnis(router: RouterAnsicht, seiten: readonly SitemapSeite[]): string[] {
  const probleme: string[] = [];
  const ids = seiten.map((s) => s.id);
  for (const id of ids.filter((id, i) => ids.indexOf(id) !== i)) probleme.push(`Kennung doppelt im Verzeichnis: ${id}`);
  const imRouter = Object.keys(router.routesById);
  for (const id of imRouter) if (!ids.includes(id)) probleme.push(`Route ohne Eintrag im Verzeichnis: ${id}`);
  for (const id of ids) if (!imRouter.includes(id)) probleme.push(`Eintrag ohne Route im Router: ${id}`);
  for (const s of seiten) {
    const route = router.routesById[s.id];
    if (!route) continue;
    if (ohneSchlussstrich(route.fullPath) !== s.pfad) probleme.push(`Adresse von ${s.id}: Verzeichnis ${s.pfad}, Router ${ohneSchlussstrich(route.fullPath)}`);
    // Rahmen haben keine eigene Adresse; Weiterleitungen und ihre Unterseiten können sich eine Adresse mit einer Schwesterroute teilen.
    if (s.art === "rahmen" || s.art === "wurzel" || s.art === "weiterleitung") continue;
    const getroffen = router.getMatchedRoutes(musterPfad(s.pfad))[2]?.id;
    if (getroffen !== s.id) probleme.push(`Beispieladresse ${musterPfad(s.pfad)} trifft ${getroffen ?? "keine Route"}, erwartet ${s.id}`);
  }
  return probleme;
}

/** Die Route, auf der eine Navigation landet (Kennung im Router). */
export function zielRoute(router: RouterAnsicht, ziel: NavigateOptions): string | undefined {
  const standort = router.buildLocation(ziel as never);
  return router.getMatchedRoutes(standort.pathname)[2]?.id;
}

/** Person mit Rechten für alle Einträge der Seitenleiste, oder nur mit den genannten Bereichen. */
export const alsPerson = (bereiche: readonly string[] | null): Ich =>
  ({ ...ichDaten, globalVerwalter: false, investor: false, rollen: [{ fondsId: "f1", rolle: "bearbeiter" as const }], bereiche: bereiche === null ? null : [...bereiche] }) as unknown as Ich;

let texte: Texte = de as unknown as Texte;

/** Wörterbuch für die Beschriftung der Einträge; Tests der Erweiterungen setzen das um ihre Texte ergänzte. */
export const verwendeTexte = (t: unknown) => {
  texte = t as Texte;
};

const alleEintraege = (gruppen: { items: NavDefinition[] }[]) => gruppen.flatMap((g) => g.items);

interface Leisten {
  global: NavDefinition[];
  fonds: NavDefinition[];
  kontexte: Kontext[];
}

/** Die Einträge der Seitenleiste für eine Person: unter „Alle Fonds“ und im Fonds `f1` (an dem die Person ihre Rolle hat). */
export function leisten(ich: Ich): Leisten {
  const global = hauptNavigation(texte, ich, null);
  const fonds = hauptNavigation(texte, ich, "f1");
  return {
    global: alleEintraege(global),
    fonds: alleEintraege(fonds),
    kontexte: [
      { art: "global", gruppen: global, pfad: [] },
      { art: "fonds", gruppen: fonds, pfad: [], suchVorsilbe: "Fonds" },
    ],
  };
}

/** Jedes Ziel der Seitenleiste, ihrer Reiter und der Befehle der Suche führt auf eine Route des Verzeichnisses (nicht auf die Seite für unbekannte Adressen). */
export function pruefeNavigationsziele(router: RouterAnsicht, seiten: readonly SitemapSeite[]): string[] {
  const probleme: string[] = [];
  const ids = new Set(seiten.map((s) => s.id));
  const { global, fonds, kontexte } = leisten(alsPerson(null));
  const ziele: [string, NavigateOptions][] = [
    ...[...global.map((i) => ["global", i] as const), ...fonds.map((i) => ["fonds", i] as const)].flatMap(([k, i]): [string, NavigateOptions][] => [
      [`${k}/${i.id}`, i.ziel],
      ...(i.reiter ?? []).map((r): [string, NavigateOptions] => [`${k}/${i.id}/${r.id}`, r.ziel]),
    ]),
    ...kontexte.flatMap((k) => leistenZiele(k).map((z): [string, NavigateOptions] => [`befehl ${z.schluessel}`, z.ziel])),
  ];
  for (const [name, ziel] of ziele) {
    const id = zielRoute(router, ziel);
    if (!id || id === "/$" || !ids.has(id)) probleme.push(`Ziel von ${name} (${String(ziel.to)}) führt auf ${id ?? "keine Route"}, nicht auf eine Seite des Verzeichnisses`);
  }
  return probleme;
}

/**
 * Heimat jeder Seite: der Eintrag der Seitenleiste, den die Navigation für die Beispieladresse als aktiv markiert, ist genau der des
 * Verzeichnisses (höchstens einer je Kontext); Seiten ohne Heimat markieren keinen Eintrag.
 */
export function pruefeHeimat(seiten: readonly SitemapSeite[]): string[] {
  const probleme: string[] = [];
  const { global, fonds } = leisten(alsPerson(null));
  for (const s of seiten.filter((s) => ALS_SEITE.has(s.art))) {
    const ort = { pfad: musterPfad(s.pfad) };
    const kontextLeiste = s.kontext === "fonds" ? fonds : global;
    const treffer = kontextLeiste.filter((i) => i.aktiv(ort)).map((i) => i.id);
    // Seiten des Kontomenüs haben ihre Heimat dort, nicht in der Seitenleiste.
    if (s.heimat === null || s.heimat.fachgebiet === "konto") {
      if (treffer.length > 0) probleme.push(`${s.id}: ohne Heimat in der Seitenleiste, die Leiste markiert ${treffer.join(", ")}`);
      continue;
    }
    if (treffer.length !== 1 || treffer[0] !== s.heimat.eintrag) probleme.push(`${s.id}: Heimat ${s.heimat.eintrag}, die Leiste markiert ${treffer.join(", ") || "keinen Eintrag"}`);
  }
  return probleme;
}

const FACHGEBIETE = new Set(["arbeit", "portfolio", "fonds", "beziehungen", "daten", "konto"]);
/** Gruppen innerhalb eines Fachgebiets (Schlüssel `fachgebiet/gruppe`). */
const GRUPPEN = new Set(["fonds/finanzen"]);

/**
 * Heimat-Tabelle als Daten (ohne Navigation): Jede Seite mit Seitenleiste hat genau eine Heimat (Fachgebiet, optional Gruppe, Eintrag) oder ihre
 * Heimat folgt ausdrücklich den Daten; Seiten ohne Leiste, Weichen und Weiterleitungen haben keine. Seiten des Kontomenüs liegen im Fachgebiet Konto.
 */
export function pruefeHeimatTabelle(seiten: readonly SitemapSeite[]): string[] {
  const probleme: string[] = [];
  for (const s of seiten) {
    const mitLeiste = s.kontext !== "ohne-rahmen" && s.art === "seite";
    if (s.heimat === null) {
      if (mitLeiste && !s.heimatAusDaten) probleme.push(`${s.id}: Seite mit Seitenleiste ohne Heimat`);
      continue;
    }
    if (s.heimatAusDaten) probleme.push(`${s.id}: Heimat und Heimat aus den Daten zugleich`);
    if (s.kontext === "ohne-rahmen" || s.art === "rahmen" || s.art === "wurzel" || s.art === "fallback" || s.art === "weiterleitung") probleme.push(`${s.id}: ${s.art} ohne eigene Seite in der Leiste hat eine Heimat`);
    if (!FACHGEBIETE.has(s.heimat.fachgebiet)) probleme.push(`${s.id}: unbekanntes Fachgebiet ${s.heimat.fachgebiet}`);
    if (s.heimat.gruppe !== undefined && !GRUPPEN.has(`${s.heimat.fachgebiet}/${s.heimat.gruppe}`)) probleme.push(`${s.id}: unbekannte Gruppe ${s.heimat.fachgebiet}/${s.heimat.gruppe}`);
    if ((s.heimat.fachgebiet === "konto") !== (s.kontext === "konto")) probleme.push(`${s.id}: Kontext ${s.kontext} und Fachgebiet ${s.heimat.fachgebiet} passen nicht zusammen`);
    if (!s.heimat.eintrag.trim()) probleme.push(`${s.id}: Heimat ohne Eintrag`);
  }
  // Ein Eintrag gehört zu genau einem Fachgebiet (und einer Gruppe): sonst hätte dieselbe Markierung zwei Orte.
  const ort = new Map<string, string>();
  for (const s of seiten) {
    if (!s.heimat) continue;
    const wo = `${s.heimat.fachgebiet}/${s.heimat.gruppe ?? ""}`;
    const bisher = ort.get(s.heimat.eintrag);
    if (bisher !== undefined && bisher !== wo) probleme.push(`Eintrag ${s.heimat.eintrag} liegt in ${bisher} und in ${wo}`);
    ort.set(s.heimat.eintrag, wo);
  }
  return probleme;
}

/**
 * Krümel nach der Heimat: Für jede Seite mit Heimat nennen die Krümel der Beispieladresse den Eintrag der Heimat; steht dahinter noch ein Glied
 * (Detail, Unterseite), ist der Eintrag ein Link. Quelle der Krümel ist so die Heimat aus dem Verzeichnis, nicht der Weg, auf dem die Person kam.
 */
export function pruefeKruemel(seiten: readonly SitemapSeite[]): string[] {
  const probleme: string[] = [];
  const { global, fonds, kontexte } = leisten(alsPerson(null));
  for (const s of seiten.filter((s) => ALS_SEITE.has(s.art) && s.heimat !== null && s.heimat.fachgebiet !== "konto")) {
    const heimat = s.heimat!;
    const art = s.kontext === "fonds" ? "fonds" : "global";
    const kontext = kontexte.find((k) => k.art === art);
    const eintrag = (art === "fonds" ? fonds : global).find((i) => i.id === heimat.eintrag);
    if (!kontext || !eintrag) {
      probleme.push(`${s.id}: Heimat ${heimat.fachgebiet}/${heimat.eintrag} fehlt in der Leiste`);
      continue;
    }
    const kette = brotkruemel(texte, { pfad: musterPfad(s.pfad) }, kontext);
    const stelle = kette.findIndex((k) => k.label === eintrag.label);
    if (stelle < 0) probleme.push(`${s.id}: Krümel ${kette.map((k) => k.label).join(" / ")} nennen die Heimat ${eintrag.label} nicht`);
    else if (stelle < kette.length - 1 && !kette[stelle]!.ziel) probleme.push(`${s.id}: Heimat ${eintrag.label} steht vor weiteren Gliedern, ist aber kein Link`);
  }
  return probleme;
}

/** Bereiche des Verzeichnisses sind Bereiche des Rechtemodells. */
export function pruefeBereiche(seiten: readonly SitemapSeite[]): string[] {
  return seiten.flatMap((s) => (s.bereich && !(BEREICHE as readonly string[]).includes(s.bereich) ? [`${s.id}: unbekannter Bereich ${s.bereich}`] : []));
}

/**
 * Bereich und Leiste stimmen überein: Ein Eintrag, dessen Ziel eine Seite mit Bereich ist und der zugleich deren Heimat ist, erscheint mit genau
 * diesem Bereich und verschwindet mit allen anderen. `nurDieserBereich: false` verlangt nur, dass er mit allen Bereichen erscheint (für Einträge,
 * die mehrere Bereiche voraussetzen).
 */
export function pruefeEintraegeNachBereich(router: RouterAnsicht, seiten: readonly SitemapSeite[], { nurDieserBereich = true } = {}): string[] {
  const probleme: string[] = [];
  const ids = (i: NavDefinition[]) => new Set(i.map((e) => e.id));
  const alle = leisten(alsPerson(null));
  for (const kontext of ["global", "fonds"] as const) {
    for (const eintrag of alle[kontext]) {
      const seite = seiten.find((s) => s.id === zielRoute(router, eintrag.ziel));
      if (!seite?.bereich || !seite.heimat || (seite.kontext === "fonds" ? "fonds" : "global") !== kontext || seite.heimat.eintrag !== eintrag.id) continue;
      const mit = ids(leisten(alsPerson(nurDieserBereich ? [seite.bereich] : BEREICHE))[kontext]);
      const ohne = ids(leisten(alsPerson(BEREICHE.filter((b) => b !== seite.bereich)))[kontext]);
      if (!mit.has(eintrag.id)) probleme.push(`${kontext}/${eintrag.id}: fehlt mit dem Bereich ${seite.bereich}`);
      if (ohne.has(eintrag.id)) probleme.push(`${kontext}/${eintrag.id}: erscheint ohne den Bereich ${seite.bereich}`);
    }
  }
  return probleme;
}
