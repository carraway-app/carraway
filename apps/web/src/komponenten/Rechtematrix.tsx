import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Abschnitt, Auswahl, Button, Dialog, Feld, Kontrollfeld, Segment, Seitenpanel } from "@carraway/ui";
import { bereichVonApi, stufeVonApi } from "../api/abbildung-ich";
import { wirksameRechte, type RechteStand, type WirksameRechte } from "../api/verwaltung";
import { aufzaehlung, useT } from "../i18n";
import { FehlerHinweis } from "./FehlerHinweis";
import { ROLLEN } from "../lib/rechte";
import "./rechtematrix.css";

export const bereichText = (t: ReturnType<typeof useT>, id: string) => aufzaehlung(t.verwaltung.rechte.bereiche, bereichVonApi(id));
export const stufenText = (t: ReturnType<typeof useT>, stufe?: string | null) =>
  stufe ? aufzaehlung(t.rolle, stufeVonApi(stufe)) : t.verwaltung.wirksam.keinZugriff;

type Person = WirksameRechte["people"][number];
interface Zelle { person: Person; fonds: string | null; bereich: string; stufe: string | null | undefined }

function Quellen({ stand, zelle, schliessen }: { stand: WirksameRechte; zelle: Zelle; schliessen: () => void }) {
  const t = useT();
  const v = t.verwaltung.wirksam;
  const { person, fonds, bereich, stufe } = zelle;
  const direkt = fonds ? person.direct[fonds] : null;
  const gruppen = stand.groups.filter((g) => person.groupIds.includes(g.id)).flatMap((g) => {
    const auswahl = fonds ? g.funds[fonds] : undefined;
    const zugang = !fonds || auswahl !== undefined || g.open;
    const rollen = g.roles.filter((r) => r.areas[bereich] !== undefined);
    const relevanteGruppe = g.areasPerFund ? zugang && (!auswahl?.length || auswahl.includes(bereich)) && rollen.length : zugang || rollen.length;
    return relevanteGruppe ? [{ ...g, rollen, auswahl, zugang }] : [];
  });
  return (
    <Dialog titel={v.details(person.name, bereichText(t, bereich), stufenText(t, stufe))} onSchliessen={schliessen} scrollbarerInhalt>
      <p>{stand.funds.find((f) => f.id === fonds)?.name ?? v.ohneFonds}</p>
      {stufe ? <p>{v.handlungen[stufeVonApi(stufe)]}</p> : null}
      {!person.active ? <p>{v.gesperrt}</p> : !stufe ? <p>{v.keineQuellen}</p> : person.globalAdmin ? <p>{v.global}</p> : (
        <>
          {direkt ? <p>{v.direkt} · {stufenText(t, direkt)}</p> : null}
          {!fonds ? stand.funds.flatMap((f) => person.direct[f.id] && person.funds[f.id]?.[bereich]
            ? [<p key={f.id}>{v.direkt} · {f.name} · {stufenText(t, person.funds[f.id]?.[bereich])}</p>]
            : []) : null}
          {gruppen.length ? (
            <ul>{gruppen.map((g) => (
              <li key={g.id}>
                <strong>{g.name}</strong>{g.zugang ? ` · ${stufenText(t, g.level)}` : <div>{v.nurBereich}</div>}
                {!g.areasPerFund ? <div>{v.uebergreifend}</div> : null}
                {fonds && g.open && g.auswahl === undefined ? <div>{v.offen}</div> : null}
                {g.auswahl?.length ? <div>{v.fondsgrenze} · {g.auswahl.map((b) => bereichText(t, b)).join(", ")}</div> : null}
                {g.rollen.length ? <ul>{g.rollen.map((r) => <li key={r.id}>{r.name} · {v.grenze} {stufenText(t, r.areas[bereich])}</li>)}</ul> : null}
              </li>
            ))}</ul>
          ) : null}
        </>
      )}
    </Dialog>
  );
}

interface Zeile {
  id: string;
  name: string;
  rang: number;
  hinweis?: string;
  details?: { titel: string; oeffnen: () => void };
}

export function RechteRaster({ titel, zeilen, aendern }: {
  titel: string;
  zeilen: Zeile[];
  aendern?: (id: string, rang: number) => void;
}) {
  const v = useT().verwaltung.wirksam;
  return (
    <div className="app-rechteraster">
      <table aria-label={titel}>
        <thead><tr>
          <th scope="col">{v.bereich}</th>
          {v.aktionen.map((aktion) => <th scope="col" key={aktion}>{aktion}</th>)}
        </tr></thead>
        <tbody>{zeilen.map((z) => (
          <tr key={z.id}>
            <th scope="row">
              {z.details ? <Button variante="ruhig" aria-label={z.details.titel} onClick={z.details.oeffnen}>{z.name}</Button> : z.name}
              {z.hinweis ? <small>{z.hinweis}</small> : null}
            </th>
            {v.aktionen.map((aktion, i) => {
              const aktiv = i < z.rang;
              return (
                <td key={aktion}>
                  <span className="app-rechte-aktion" aria-hidden="true">{aktion}</span>
                  {aendern ? (
                    <label>
                      <Kontrollfeld aria-label={z.name + ", " + aktion} checked={aktiv}
                        onChange={() => aendern(z.id, aktiv ? i : i + 1)} />
                    </label>
                  ) : <span className="app-rechte-wert" data-aktiv={aktiv} role="img" aria-label={aktiv ? aktion : v.keinZugriff}>{aktiv ? "✓" : "–"}</span>}
                </td>
              );
            })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

type Gruppe = WirksameRechte["groups"][number];
const rang = (wert?: string | null) => wert ? ROLLEN.indexOf(stufeVonApi(wert)) + 1 : 0;

// Nur der isolierte Gruppenbeitrag. Das Ergebnis aller Quellen liefert die API.
function beitrag(g: Gruppe, fonds: string, bereich: string) {
  const auswahl = g.funds[fonds];
  if (!fonds || (!g.open && auswahl === undefined)) return 0;
  if (g.areasPerFund && auswahl?.length && !auswahl.includes(bereich)) return 0;
  return Math.min(rang(g.level), Math.max(0, ...g.roles.map((r) => rang(r.areas[bereich]))));
}

function FondsWahl({ stand, fonds, wechseln }: { stand: WirksameRechte; fonds: string; wechseln: (id: string) => void }) {
  const v = useT().verwaltung.wirksam;
  return <Auswahl label={v.fonds} value={fonds} onChange={(e) => wechseln(e.target.value)}>
    {stand.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
  </Auswahl>;
}

function PersonRechte({ stand, person, fonds, gruppe, bereich }: {
  stand: WirksameRechte; person: Person; fonds: string; gruppe?: Gruppe; bereich?: string;
}) {
  const t = useT();
  const v = t.verwaltung.wirksam;
  const [zelle, setZelle] = useState<Zelle | null>(null);
  function zeilen(id: string | null, liste: string[]) {
    return liste.filter((b) => !bereich || b === bereich).map((b) => {
      const stufe = id ? person.funds[id]?.[b] : person.withoutFund[b];
      const name = bereichText(t, b);
      const delta = gruppe && id ? rang(stufe) - beitrag(gruppe, id, b) : 0;
      return {
        id: b, name, rang: rang(stufe),
        hinweis: delta > 0 ? v.zusaetzlich : delta < 0 ? v.abweichend : undefined,
        details: {
          titel: v.details(id ? person.name : v.ohneFonds, name, stufenText(t, stufe)),
          oeffnen: () => setZelle({ person, fonds: id, bereich: b, stufe }),
        },
      };
    });
  }
  const ohne = zeilen(null, Object.keys(person.withoutFund));
  return <>
    {!person.active ? <strong>{v.gesperrt}</strong> : person.globalAdmin ? <strong>{v.global}</strong> : null}
    <p className="app-leer-text">{v.alleRechte}</p>
    {fonds ? <RechteRaster titel={v.titel} zeilen={zeilen(fonds, stand.areas)} /> : null}
    {ohne.length ? <>
      <h3 className="cw-t-untertitel">{v.ohneFonds}</h3>
      <p className="app-leer-text">{v.ohneFondsHilfe}</p>
      <RechteRaster titel={v.ohneFonds} zeilen={ohne} />
    </> : null}
    {zelle ? <Quellen stand={stand} zelle={zelle} schliessen={() => setZelle(null)} /> : null}
  </>;
}

export function PersonenRechtematrix({ person, schliessen }: { person: { id: string; name: string }; schliessen: () => void }) {
  const t = useT();
  const v = t.verwaltung.wirksam;
  const { data: stand, error, isPending } = useQuery(wirksameRechte());
  const gefunden = stand?.people.find((p) => p.id === person.id);
  const [id, setId] = useState("");
  const fonds = id || stand?.funds[0]?.id || "";
  return (
    <Seitenpanel titel={v.titel + " · " + person.name} onSchliessen={schliessen} breit>
      <h2 className="cw-t-untertitel">{person.name}</h2>
      <FehlerHinweis fehler={error} />
      {isPending ? <p>{t.gemeinsam.laedt}</p> : null}
      {stand && gefunden ? <div className="app-rechtedetail">
        {fonds ? <FondsWahl stand={stand} fonds={fonds} wechseln={setId} /> : null}
        <PersonRechte stand={stand} person={gefunden} fonds={fonds} />
      </div> : null}
    </Seitenpanel>
  );
}

interface Verwaltung {
  daten: RechteStand;
  rolleOeffnen: (id: string) => void;
  gruppeOeffnen: (id: string) => void;
}

export function FondsRechtematrix(props: Verwaltung) {
  const t = useT();
  const { data, error, isPending } = useQuery(wirksameRechte());
  return <Abschnitt titel={t.verwaltung.wirksam.titel} className="app-rechtematrix-abschnitt">
    <FehlerHinweis fehler={error} />
    {isPending ? <p>{t.gemeinsam.laedt}</p> : null}
    {data ? <RechteAuswahl {...props} stand={data} /> : null}
  </Abschnitt>;
}

function RechteAuswahl({ stand, daten, rolleOeffnen, gruppeOeffnen }: Verwaltung & { stand: WirksameRechte }) {
  const t = useT();
  const v = t.verwaltung.wirksam;
  const r = t.verwaltung.rechte;
  const [modus, setModus] = useState(stand.groups.length ? "gruppen" : "personen");
  const [wahl, setWahl] = useState({ id: "", person: "" });
  const [fondsId, setFonds] = useState("");
  const [suche, setSuche] = useState("");
  const [gruppe, setGruppe] = useState("");
  const [rolle, setRolle] = useState("");
  const [bereich, setBereich] = useState("");
  const ersterFonds = fondsId || stand.funds[0]?.id || "";
  const wort = suche.trim().toLocaleLowerCase();
  const passt = (text: string) => text.toLocaleLowerCase().includes(wort);
  const personen = stand.people.filter((p) => {
    if (!passt(p.name + " " + p.email)) return false;
    if (modus !== "personen") return true;
    if (gruppe && !p.groupIds.includes(gruppe)) return false;
    if (rolle && !stand.groups.some((g) => p.groupIds.includes(g.id) && g.roles.some((a) => a.id === rolle))) return false;
    return !bereich || p.funds[ersterFonds]?.[bereich];
  });
  const gruppen = stand.groups.map((g) => ({
    id: g.id, name: g.name, gruppe: g,
    liste: (passt(g.name) ? stand.people : personen).filter((p) => p.groupIds.includes(g.id)),
  })).filter((g) => passt(g.name) || g.liste.length);
  const extra = [
    { id: "global", name: v.global, liste: personen.filter((p) => p.globalAdmin) },
    { id: "ohne", name: v.ohne, liste: personen.filter((p) => !p.globalAdmin && !p.groupIds.length) },
  ].filter((g) => g.liste.length);
  const baum = [...gruppen, ...extra];
  const rollen = daten.rollen.filter((a) => passt(a.name));
  const eintrag = baum.find((g) => g.id === wahl.id) ?? baum[0];
  const g = modus === "gruppen" ? gruppen.find((e) => e.id === eintrag?.id)?.gruppe : undefined;
  // Ohne eigene Wahl zeigt die Gruppenansicht einen Fonds, zu dem die Gruppe Zugang hat.
  const fonds = fondsId || (g && !g.open ? stand.funds.find((f) => g.funds[f.id] !== undefined)?.id : undefined) || ersterFonds;
  const profil = modus === "rollen" ? rollen.find((a) => a.id === wahl.id) ?? rollen[0] : undefined;
  const person = modus === "personen" ? personen.find((p) => p.id === wahl.person) ?? personen[0]
    : modus === "gruppen" ? eintrag?.liste.find((p) => p.id === wahl.person) ?? (g ? undefined : eintrag?.liste[0]) : undefined;
  const [offen, setOffen] = useState<Record<string, boolean>>({});
  function knopf(p: Person, id: string) {
    return <Button variante="ruhig" key={p.id} aria-pressed={person === p && (!id || id === eintrag?.id)}
      onClick={() => setWahl({ id, person: p.id })}>
      <span>{p.name}</span>{p.groupIds.length > 1 && id ? <small>{v.weitere(p.groupIds.length - 1)}</small> : null}
    </Button>;
  }
  return <div className="app-rechte">
    <div className="app-rechtekopf">
      <Segment aria-label={v.titel} value={modus} onChange={(m) => {
        setModus(m); setSuche(""); setWahl({ id: "", person: "" }); setBereich(""); setGruppe(""); setRolle("");
      }} options={[
        { wert: "gruppen", label: v.gruppen }, { wert: "personen", label: v.personen }, { wert: "rollen", label: r.rollenTitel },
      ]} />
      {modus !== "rollen" && fonds ? <FondsWahl stand={stand} fonds={fonds} wechseln={setFonds} /> : null}
    </div>
    <div className="app-rechteinhalt">
      <div className="app-rechtewahl">
        <Feld label={modus === "personen" ? v.suchen : v.suche} type="search" value={suche} onChange={(e) => setSuche(e.target.value)} />
        {modus === "personen" ? <>
          <Auswahl label={v.gruppe} value={gruppe} onChange={(e) => setGruppe(e.target.value)}>
            <option value="">{v.alle}</option>
            {stand.groups.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Auswahl>
          <Auswahl label={v.rolle} value={rolle} onChange={(e) => setRolle(e.target.value)}>
            <option value="">{v.alle}</option>
            {daten.rollen.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Auswahl>
          <Auswahl label={v.bereich} value={bereich} onChange={(e) => setBereich(e.target.value)}>
            <option value="">{v.alle}</option>
            {stand.areas.map((a) => <option key={a} value={a}>{bereichText(t, a)}</option>)}
          </Auswahl>
        </> : null}
        <div className="app-rechtebaum">
          {modus === "gruppen" ? baum.map((a) => {
            const aktiv = eintrag === a;
            const auf = offen[a.id] ?? (aktiv || Boolean(wort));
            return <div key={a.id}>
              <Button variante="ruhig" aria-expanded={auf} aria-pressed={aktiv && !person} onClick={() => {
                setWahl({ id: a.id, person: "" });
                setOffen({ ...offen, [a.id]: !aktiv || Boolean(person) || !auf });
              }}><span>{auf ? "⌄ " : "› "}{a.name}</span><small>{a.liste.length}</small></Button>
              {auf ? <div>{a.liste.map((p) => knopf(p, a.id))}</div> : null}
            </div>;
          }) : modus === "personen" ? personen.map((p) => knopf(p, "")) : rollen.map((a) => (
            <Button variante="ruhig" key={a.id} aria-pressed={profil === a} onClick={() => setWahl({ id: a.id, person: "" })}>{a.name}</Button>
          ))}
        </div>
      </div>
      <div className="app-rechtedetail">
        {person ? <>
          <div>{v.titel}{g ? " · " + g.name : ""}</div>
          <h3 className="cw-t-untertitel">{person.name}</h3>
          <div className="app-rechteaktionen">{stand.groups.filter((a) => person.groupIds.includes(a.id)).map((a) =>
            <Button key={a.id} variante="ruhig" onClick={() => gruppeOeffnen(a.id)}>{v.gruppeAendern} · {a.name}</Button>)}</div>
          <PersonRechte stand={stand} person={person} fonds={fonds} gruppe={g} bereich={bereich} />
        </> : g ? <>
          <div>{v.beitrag} · {stufenText(t, g.level)}</div>
          <div className="app-rechtekopf">
            <h3 className="cw-t-untertitel">{g.name}</h3>
            <Button onClick={() => gruppeOeffnen(g.id)}>{v.gruppeAendern}</Button>
          </div>
          <div className="app-rechteaktionen">{g.roles.map((a) =>
            <Button key={a.id} variante="ruhig" onClick={() => rolleOeffnen(a.id)}>{v.rolleAendern} · {a.name}</Button>)}</div>
          <p className="app-leer-text">{v.gruppeHilfe} {!g.areasPerFund ? v.uebergreifend : null}</p>
          {!g.open && g.funds[fonds] === undefined && fonds ? <strong>{v.keinFonds}</strong> : null}
          {fonds ? <RechteRaster titel={v.beitrag} zeilen={stand.areas.map((id) => ({
            id, name: bereichText(t, id), rang: beitrag(g, fonds, id),
          }))} /> : null}
        </> : profil ? <>
          <div>{v.profil}</div>
          <div className="app-rechtekopf">
            <h3 className="cw-t-untertitel">{profil.name}</h3>
            <Button onClick={() => rolleOeffnen(profil.id)}>{v.rolleAendern}</Button>
          </div>
          <p className="app-leer-text">{r.grenzeHilfe}</p>
          <RechteRaster titel={v.profil} zeilen={daten.bereiche.map((id) => ({
            id, name: aufzaehlung(r.bereiche, id), rang: profil.bereiche.includes(id) ? ROLLEN.indexOf(profil.bereichStufen[id] ?? "verwalter") + 1 : 0,
          }))} />
        </> : <p>{modus === "personen" ? v.keineErgebnisse : v.leer}</p>}
      </div>
    </div>
  </div>;
}
