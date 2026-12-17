import { Status, formatDatum } from "@carraway/ui";
import type { DealKartenstand } from "../api/crm";
import { heuteIso } from "../api/datum";
import { useSprache, useT } from "../i18n";

const tageSeit = (datum: string, heute: string) => Math.round((Date.parse(heute) - Date.parse(datum)) / 86_400_000);

export function DealKartenaktivitaet({ stand, offen }: { stand: DealKartenstand; offen: boolean }) {
  const f = useT().dealflow;
  const sprache = useSprache();
  const heute = heuteIso();
  const letzte = stand.letzteAktivitaet;
  const naechste = stand.naechsteAktivitaet;
  const ueberfaellig = stand.ueberfaelligeWiedervorlage;
  const relativ = letzte ? new Intl.RelativeTimeFormat(sprache, { numeric: "auto" }).format(-tageSeit(letzte, heute), "day") : null;
  return (
    <div className="app-dealflow__kartenaktivitaet">
      {stand.aktivitaetSichtbar ? (
        <dl>
          <div>
            <dt>{naechste ? f.naechsteAktivitaet : f.letzteAktivitaet}</dt>
            <dd>{naechste ? <time dateTime={naechste}>{formatDatum(naechste, sprache)}</time> : letzte && relativ ? <time dateTime={letzte}>{relativ}</time> : f.keineAktivitaet}</dd>
          </div>
          {ueberfaellig ? <div>
            <dt>{f.wiedervorlage}</dt>
            <dd><Status variante="fehlt">{f.wiedervorlageUeberfaellig(formatDatum(ueberfaellig, sprache))}</Status></dd>
          </div> : null}
        </dl>
      ) : null}
      {offen ? <p>{f.zeitInPhase(Math.max(0, tageSeit(stand.phaseSeit, heute)))}</p> : null}
    </div>
  );
}
