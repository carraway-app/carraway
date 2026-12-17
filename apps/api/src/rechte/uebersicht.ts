import { and, asc, eq, notExists } from "drizzle-orm";
import { benutzer, fonds, fondsrolle, investorBenutzer, nutzergruppe, nutzergruppeFonds, nutzergruppeMitglied, nutzergruppeRolle, rechteEinstellung, rechterolle, wirksamesBereichsrecht, type FondsRolle } from "@carraway/db";
import type { Tx } from "../zeitlimit";
import { BEREICHE, hoehereStufe, istBereich, type Bereich } from "./bereiche";
import { bereichAnApi, stufeAnApi, stufeAnApiOderNull } from "./api-namen";
import { ausGruppen, type GruppenZeile } from "./aufloesung";

export async function ladeRechteUebersicht(tx: Tx) {
  const personen = await tx.select({ id: benutzer.id, name: benutzer.name, email: benutzer.email, active: benutzer.aktiv, globalAdmin: benutzer.globalVerwalter })
    .from(benutzer).where(and(eq(benutzer.technisch, false), notExists(tx.select().from(investorBenutzer).where(eq(investorBenutzer.benutzerId, benutzer.id)))))
    .orderBy(asc(benutzer.name), asc(benutzer.id));
  const fondsListe = await tx.select({ id: fonds.id, name: fonds.name }).from(fonds).orderBy(asc(fonds.name), asc(fonds.id));
  const [einstellung] = await tx.select({ offen: rechteEinstellung.fondsOffen }).from(rechteEinstellung).where(eq(rechteEinstellung.id, 1));
  const offen = einstellung?.offen ?? true;
  const gruppen = await tx.select().from(nutzergruppe).orderBy(asc(nutzergruppe.name), asc(nutzergruppe.id));
  const mitglieder = await tx.select().from(nutzergruppeMitglied);
  const zuweisung = await tx.select().from(nutzergruppeFonds);
  const rollen = await tx.select({ gruppenId: nutzergruppeRolle.gruppeId, id: rechterolle.id, name: rechterolle.name, bereiche: rechterolle.bereiche, grenzen: rechterolle.bereichStufen })
    .from(nutzergruppeRolle).innerJoin(rechterolle, eq(nutzergruppeRolle.rolleId, rechterolle.id)).orderBy(asc(rechterolle.name), asc(rechterolle.id));
  const direkt = await tx.select().from(fondsrolle);
  const wirksam = await tx.select().from(wirksamesBereichsrecht).innerJoin(benutzer, eq(benutzer.id, wirksamesBereichsrecht.benutzerId))
    .where(and(eq(benutzer.aktiv, true), eq(benutzer.technisch, false), eq(benutzer.globalVerwalter, false)));
  const stufen = new Map(wirksam.map(({ wirksames_bereichsrecht: w }) => [JSON.stringify([w.benutzerId, w.fondsId, w.bereich]), w.rolle]));
  const ursprung = gruppen.map((g) => ({
    id: g.id, name: g.name, level: stufeAnApi(g.stufe), areasPerFund: g.bereicheJeFonds,
    open: offen && !g.fondsBeschraenkt,
    funds: Object.fromEntries(zuweisung.filter((f) => f.gruppeId === g.id).map((f) => [f.fondsId, f.bereiche?.filter(istBereich).map(bereichAnApi) ?? null])),
    roles: rollen.filter((r) => r.gruppenId === g.id).map((r) => ({
      id: r.id, name: r.name,
      areas: Object.fromEntries(r.bereiche.filter(istBereich).map((b) => [bereichAnApi(b), stufeAnApi(r.grenzen[b] ?? "verwalter")])),
    })),
  }));
  const daten = personen.map((p) => {
    const groupIds = mitglieder.filter((m) => m.benutzerId === p.id).map((m) => m.gruppeId);
    const direct = Object.fromEntries(direkt.filter((r) => r.benutzerId === p.id).map((r) => [r.fondsId, stufeAnApi(r.rolle)]));
    const gruppenOhne = gruppen.filter((g) => groupIds.includes(g.id)).flatMap<GruppenZeile>((g) => {
      const rollenDerGruppe = rollen.filter((r) => r.gruppenId === g.id);
      const grundlage = { gruppeId: g.id, stufe: g.stufe, jeFonds: g.bereicheJeFonds };
      return rollenDerGruppe.length
        ? rollenDerGruppe.map((r) => ({ ...grundlage, bereiche: r.bereiche, grenzen: r.grenzen }))
        : [{ ...grundlage, bereiche: null, grenzen: null }];
    });
    const ohne = ausGruppen(gruppenOhne).stufeOhneFondsJeBereich;
    const hoechste = new Map<Bereich, FondsRolle>();
    const funds: Record<string, Record<string, string>> = Object.fromEntries(fondsListe.flatMap((f) => {
      const cells = Object.fromEntries(BEREICHE.flatMap((b) => {
        const stufe = !p.active ? null : p.globalAdmin ? "verwalter"
          : stufen.get(JSON.stringify([p.id, f.id, b])) ?? stufen.get(JSON.stringify([p.id, f.id, null])) ?? null;
        if (!stufe) return [];
        hoechste.set(b, hoehereStufe(hoechste.get(b) ?? null, stufe)!);
        return [[bereichAnApi(b), stufeAnApi(stufe)]];
      }));
      return Object.keys(cells).length ? [[f.id, cells]] : [];
    }));
    const withoutFund = Object.fromEntries((["kontakte", "dealflow"] as const).map((b) => [
      bereichAnApi(b), stufeAnApiOderNull(!p.active ? null : p.globalAdmin ? "verwalter" : hoehereStufe(hoechste.get(b) ?? null, ohne?.get(b) ?? null)),
    ]));
    return { ...p, groupIds, direct, funds, withoutFund };
  });
  return { areas: BEREICHE.map(bereichAnApi), funds: fondsListe, groups: ursprung, people: daten };
}
export type RechteUebersicht = Awaited<ReturnType<typeof ladeRechteUebersicht>>;

function quellen(stand: RechteUebersicht, p: RechteUebersicht["people"][number], f: string | null, b: string) {
  if (!p.active || p.globalAdmin) return { global: p.active && p.globalAdmin, direct: null, directFunds: [], groups: [] };
  const directFunds = f === null ? stand.funds.flatMap((fonds) => {
    const level = p.direct[fonds.id];
    const effective = p.funds[fonds.id]?.[b];
    return level && effective ? [{ name: fonds.name, level: effective }] : [];
  }) : [];
  const direkt = f ? p.direct[f] : undefined;
  const gruppen = stand.groups.filter((g) => p.groupIds.includes(g.id)).flatMap((g) => {
    const auswahl = f ? g.funds[f] : undefined;
    const zugang = f === null || auswahl !== undefined || g.open;
    const grenzen = g.roles.flatMap((r) => r.areas[b] !== undefined ? [{ name: r.name, level: r.areas[b] }] : []);
    if (g.areasPerFund && (!zugang || auswahl && !auswahl.includes(b))) return [];
    if (!grenzen.length && (g.areasPerFund || !zugang)) return [];
    return [{ name: g.name, level: g.level, limits: grenzen, open: Boolean(f && g.open && auswahl === undefined), grantsFund: zugang }];
  });
  return { global: false, direct: direkt ?? null, directFunds, groups: gruppen };
}

export function rechteVergleich(vorher: RechteUebersicht, nachher: RechteUebersicht) {
  const zeilen = nachher.people.flatMap((p, i) => {
    const alt = vorher.people[i]!;
    return [...nachher.funds, { id: null, name: null }].flatMap((f) => nachher.areas.flatMap((b) => {
      const war = (f.id ? alt.funds[f.id]?.[b] : alt.withoutFund[b]) ?? null;
      const ist = (f.id ? p.funds[f.id]?.[b] : p.withoutFund[b]) ?? null;
      if (!war && !ist) return [];
      const alteQuellen = quellen(vorher, alt, f.id, b);
      const neueQuellen = quellen(nachher, p, f.id, b);
      if (war === ist && JSON.stringify(alteQuellen) === JSON.stringify(neueQuellen)) return [];
      return [{ userId: p.id, user: p.name, fundId: f.id, fund: f.name, area: b, before: war, after: ist, sources: neueQuellen }];
    }));
  });
  return {
    personCount: new Set(zeilen.map((z) => z.userId)).size,
    fundCount: new Set(zeilen.flatMap((z) => z.fundId ? [z.fundId] : [])).size,
    rows: zeilen,
  };
}
