import { Link } from "@tanstack/react-router";
import { Hinweis } from "@carraway/ui";
import { ApiFehler } from "../api/client";
import type { DealPhase } from "../api/mutationen";
import { useT } from "../i18n";
import { fehlerText } from "../i18n/fehler";
import { useRechte } from "../lib/rechte";

export function DealPhasenfehler({ fehler, id, titel, fondsId, nach }: {
  fehler: unknown;
  id: string;
  titel: string;
  fondsId: string | null;
  nach: DealPhase;
}) {
  const t = useT();
  const f = t.dealflow;
  const { darf, ich } = useRechte();
  const code = fehler instanceof ApiFehler ? fehler.code : null;
  const beschlussFehlt = code === "resolution_missing";
  const kannZustimmen = beschlussFehlt && !!ich && !ich.technisch && darf("freigeber", fondsId);
  const anleitung = code === "stage_unchanged" ? f.phaseKeineAktion
    : code === "deal_not_open" ? f.phaseDealPruefen
      : fehler instanceof ApiFehler && fehler.status === 403 ? f.phaseRechtePruefen : f.phaseErneut;
  return (
    <Hinweis variante="fehler" titel={f.phaseBlockiert(titel, t.dealPhase[nach])}>
      {beschlussFehlt ? f.zustimmungFehlt : `${fehlerText(t, fehler)} ${anleitung}`}
      {beschlussFehlt && !kannZustimmen ? ` ${f.beschlussAnfragen}` : null}
      {kannZustimmen ? (
        <> <Link to="/deals/$id" params={{ id }} search={{ tab: "beschluss" }} hash="decisions">{t.deal.zuBeschluessen}</Link></>
      ) : null}
    </Hinweis>
  );
}
