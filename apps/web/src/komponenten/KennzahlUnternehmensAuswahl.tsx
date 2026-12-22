import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button, Feld, Kontrollfeld, Seitenpanel } from "@carraway/ui";
import { kennzahlKatalog, kennzahlUnternehmensAuswahl, useUnternehmensAuswahlSetzen } from "../api/kennzahlen";
import { useSprache, useT } from "../i18n";
import { kennzahlName } from "../lib/kennzahlen";
import { FehlerHinweis } from "./FehlerHinweis";
import { KennzahlAuswahlliste, type AuswahlKennzahl } from "./KennzahlAuswahlliste";
import { Skelettzeilen } from "./Skelett";

export function KennzahlUnternehmensAuswahl({ beteiligungId, fondsId, kannAendern, onSchliessen }: {
  beteiligungId: string; fondsId: string; kannAendern: boolean; onSchliessen: () => void;
}) {
  const sprache = useSprache();
  const t = useT();
  const k = t.kennzahlen.unternehmensAuswahl;
  const formularId = useId();
  const a = useQuery(kennzahlUnternehmensAuswahl(beteiligungId));
  const katalog = useQuery(kennzahlKatalog());
  const speichern = useUnternehmensAuswahlSetzen(beteiligungId);
  const [suche, setSuche] = useState("");
  const [nurAbweichungen, setNurAbweichungen] = useState(false);
  const [entwurf, setEntwurf] = useState<Map<string, boolean> | null>(null);
  const abweichungen = entwurf ?? new Map(a.data?.overrides.map((z) => [z.key, z.included]));
  const standard = new Set(a.data?.standard);
  const gueltige = new Map(katalog.data?.map((d) => [d.schluessel, d]));
  const keys = [...new Set([...gueltige.keys(), ...abweichungen.keys()])];
  const wirksam = [...gueltige.keys()].filter((key) => abweichungen.get(key) ?? standard.has(key)).length;
  function setzeAuswahl(auswahl: string[], angefordert: boolean) {
    const neu = new Map(abweichungen);
    for (const key of auswahl) neu.set(key, angefordert);
    setEntwurf(neu);
  }
  const zeilen = keys.flatMap((key): AuswahlKennzahl[] => {
    const definition = gueltige.get(key);
    const name = definition ? kennzahlName(definition, sprache) : key;
    const override = abweichungen.get(key);
    if ((nurAbweichungen && override === undefined) || !`${name} ${key}`.toLocaleLowerCase(sprache).includes(suche.trim().toLocaleLowerCase(sprache))) return [];
    return [{
      key, name, gruppe: definition?.kategorie ?? "veraltet", veraltet: !definition,
      angefordert: override ?? standard.has(key),
      ...(override === undefined ? {} : {
        status: override === standard.has(key) ? k.eigeneAuswahl : k.abweichungKurz,
        zuruecksetzen: () => { const neu = new Map(abweichungen); neu.delete(key); setEntwurf(neu); },
      }),
    }];
  });
  return (
    <Seitenpanel titel={k.titel} onSchliessen={onSchliessen} aktionen={<>
      <Button variante="sekundaer" onClick={onSchliessen}>{!kannAendern ? t.gemeinsam.schliessen : t.gemeinsam.abbrechen}</Button>
      {kannAendern ? <Button type="submit" form={formularId} beschaeftigt={speichern.isPending} disabled={!entwurf}>{k.speichern}</Button> : null}
    </>}>
      <h2 className="cw-t-untertitel">{k.titel}</h2>
      <p className="app-leer-text">{k.hilfe} <Link to="/funds/$fundId/metrics" params={{ fundId: fondsId }} search={{ tab: "auswahl" }}>{k.zumStandard}</Link></p>
      {a.isPending || katalog.isPending ? <Skelettzeilen anzahl={4} /> : null}
      {a.error || katalog.error ? <FehlerHinweis fehler={a.error ?? katalog.error} /> : null}
      {a.data && katalog.data ? (
        <form id={formularId} className="app-formular app-kz-satz-formular" onSubmit={(e) => {
          e.preventDefault();
          speichern.mutate([...abweichungen].map(([key, included]) => ({ key, included })), { onSuccess: onSchliessen });
        }}>
          <Feld label={k.suche} type="search" value={suche} onChange={(e) => setSuche(e.target.value)} />
          <label className="app-kz-schalter"><Kontrollfeld checked={nurAbweichungen} onChange={(e) => setNurAbweichungen(e.target.checked)} /> {k.nurAbweichungen}</label>
          <p role="status">{k.anzahl(wirksam, abweichungen.size)}</p>
          {kannAendern ? <div className="app-zusammenhang">
            <Button variante="sekundaer" beschaeftigt={speichern.isPending} onClick={() => setzeAuswahl([...gueltige.keys()], true)}>{k.alleAn}</Button>
            <Button variante="sekundaer" beschaeftigt={speichern.isPending} onClick={() => setzeAuswahl([...gueltige.keys()], false)}>{k.alleAus}</Button>
            <Button variante="ruhig" beschaeftigt={speichern.isPending} disabled={!abweichungen.size} onClick={() => setEntwurf(new Map())}>{k.zuruecksetzen}</Button>
          </div> : null}
          {zeilen.length === 0 ? <p>{keys.length === 0 ? k.keine : k.keineTreffer}</p> : null}
          <KennzahlAuswahlliste zeilen={zeilen} bearbeitbar={kannAendern && !speichern.isPending} onAuswahl={setzeAuswahl} />
          {speichern.error ? <FehlerHinweis fehler={speichern.error} /> : null}
        </form>
      ) : null}
    </Seitenpanel>
  );
}
