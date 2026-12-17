import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, Dialog } from "@carraway/ui";
import { rechteVorschau, type RechteVorschauEingabe } from "../api/verwaltung";
import { useT } from "../i18n";
import { FehlerHinweis } from "./FehlerHinweis";
import { bereichText, stufenText } from "./Rechtematrix";

type Auftrag = { eingabe: RechteVorschauEingabe; speichern: (fertig: () => void) => void; gefahr?: boolean; hinweis?: string };

export function useRechteVorschau(fehler?: unknown, speichert?: boolean) {
  const [auftrag, setAuftrag] = useState<Auftrag | null>(null);
  const { data: antwort, error, mutate, isPending, reset } = useMutation({ mutationFn: rechteVorschau });
  const t = useT();
  const v = t.verwaltung.wirksam;
  const schliessen = () => {
    setAuftrag(null);
    reset();
  };
  const element = auftrag ? (
    <Dialog titel={v.vorschau} onSchliessen={speichert ? () => {} : schliessen} anfangsfokus="dialog" breit scrollbarerInhalt hauptaktion={
      antwort ? (
        <Button variante={auftrag.gefahr ? "gefahr" : "primaer"} beschaeftigt={speichert} onClick={() => auftrag.speichern(schliessen)}>{auftrag.gefahr ? v.loeschen : v.speichern}</Button>
      ) : <Button beschaeftigt={isPending} onClick={() => mutate(auftrag.eingabe)}>{v.pruefen}</Button>
    }>
      {auftrag.hinweis ? <p>{auftrag.hinweis}</p> : null}
      <FehlerHinweis fehler={error ?? fehler} />
      {isPending ? <p role="status">{t.gemeinsam.laedt}</p> : null}
      {antwort ? (
        <>
          <p role="status">{v.betroffen(antwort.personCount, antwort.fundCount)}</p>
          {antwort.rows.length ? (
            <div className="app-rechtematrix" role="region" aria-label={v.vorschau} tabIndex={0}>
              <table aria-label={v.vorschau}>
                <thead><tr>
                  <th scope="col">{v.person}</th><th scope="col">{v.fonds}</th><th scope="col">{v.bereich}</th>
                  <th scope="col">{v.vorher}</th><th scope="col">{v.nachher}</th><th scope="col">{v.quellen}</th>
                </tr></thead>
                <tbody>{antwort.rows.map((r) => (
                  <tr key={JSON.stringify([r.userId, r.fundId, r.area])}>
                    <th scope="row">{r.user}</th><td>{r.fund ?? v.ohneFonds}</td><td>{bereichText(t, r.area)}</td>
                    <td>{stufenText(t, r.before)}</td>
                    <td>{stufenText(t, r.after)}<br /><strong>{!r.before ? v.neu : !r.after ? v.entfallen : r.before === r.after ? v.bleibt : v.geaendert}</strong></td>
                    <td>{r.after ? (
                      <>
                        {r.sources.global ? <div>{v.global}</div> : null}
                        {r.sources.directFunds?.map((f) => <div key={f.name}>{v.direkt} · {f.name} · {stufenText(t, f.level)}</div>)}
                        {r.sources.direct ? <div>{v.direkt} · {stufenText(t, r.sources.direct)}</div> : null}
                        {r.sources.groups.map((g) => (
                          <div key={g.name}>
                            {g.name} · {g.grantsFund ? stufenText(t, g.level) : v.nurBereich}{g.open ? ` · ${v.offen}` : ""}
                            {g.limits.map((l) => <div key={l.name}>{l.name} · {v.grenze} {stufenText(t, l.level)}</div>)}
                          </div>
                        ))}
                      </>
                    ) : v.keinZugriff}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p>{v.ohneAenderung}</p>}
        </>
      ) : null}
    </Dialog>
  ) : null;
  return {
    pruefen: (neu: Auftrag) => {
      setAuftrag(neu);
      mutate(neu.eingabe);
    },
    element,
  };
}
