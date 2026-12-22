import { useEffect, useState, type ReactNode } from "react";
import { Button, CaretDownIcon, Feld, Popover, formatDatum } from "@carraway/ui";
import { useSprache, useT } from "../i18n";
import { hatIrgendwoRolle, useRechte } from "../lib/rechte";
import { letztesQuartalsende, quartalsendeBis } from "../lib/kennzahlen";
import { datumDesStands, endeDesTages, formatWissensstand } from "../lib/wissensstand";

/**
 * Wer den Wissensstand sehen und setzen darf: Bearbeiter im Bereich Finanzen oder Verwalter des Fonds. Ohne Fonds (Dashboard über alle Fonds)
 * genügt diese Rolle in irgendeinem Fonds. Alle anderen sehen nur den Stichtag; für sie gilt der aktuelle Stand. Die API bleibt unverändert,
 * weil der Wissensstand nur lesend wirkt und keine zusätzlichen Daten freigibt.
 */
export function useWissensstandErlaubt(fondsId: string | null): boolean {
  const { ich, darf } = useRechte();
  if (!ich) return false;
  if (fondsId) return darf("bearbeiter", fondsId, "finanzen") || darf("verwalter", fondsId);
  return hatIrgendwoRolle(ich, "bearbeiter", "finanzen") || hatIrgendwoRolle(ich, "verwalter");
}

export interface StichtagMenueProps {
  /** Stichtag der Ansicht (`YYYY-MM-DD`); leer bis die Daten da sind. */
  stichtag: string;
  /** Ein leeres Datum setzt den fachlichen Standard wieder ein. Ohne Angabe gibt es kein Stichtagsfeld (nur Wissensstand). */
  onStichtag?: (neu: string | undefined) => void;
  /** Wissensstand als Zeitpunkt aus der Adresse. */
  stand?: string;
  /** Ohne Angabe bietet das Menü keinen Wissensstand an. */
  onStand?: (neu: string | undefined) => void;
  /** Fonds der Ansicht für die Sichtbarkeit des Wissensstands; `null` für Ansichten über alle Fonds. */
  fondsId: string | null;
  /** Weitere Einstellungen der Ansicht unter Stichtag und Wissensstand, zum Beispiel die Währungssicht. */
  zusatz?: ReactNode;
  /** Kurzform der Zusatzeinstellung für den Auslöser (zum Beispiel „Fonds“ für die Währungssicht). */
  zusatzKurz?: string;
  label?: string;
  /**
   * Für Ansichten, die ohne Wahl etwas anderes zeigen als ein Quartalsende (alle Stichtage, Tagesstand): Text für diesen Zustand und die
   * Schaltfläche, die die Wahl wieder aufhebt. `gewaehlt` sagt, ob gerade ein Stichtag gewählt ist.
   */
  ohneWahl?: { label: string; gewaehlt: boolean };
  /** Bietet in der Schnellwahl auch das laufende Quartal an, als laufend gekennzeichnet. Für Ansichten, in denen daran gearbeitet wird. */
  mitLaufendem?: boolean;
}

const quartalsName = (datum: string) => `Q${Math.ceil(Number(datum.slice(5, 7)) / 3)} ${datum.slice(0, 4)}`;

/** Ende des Quartals, in dem der heutige Tag liegt. */
function laufendesQuartalsende(heute = new Date()): string {
  const q = Math.floor(heute.getMonth() / 3);
  return `${heute.getFullYear()}-${["03-31", "06-30", "09-30", "12-31"][q]}`;
}

/** Die letzten Quartalsenden, neueste zuerst. */
function quartale(anzahl: number): { datum: string; name: string }[] {
  const liste = [letztesQuartalsende()];
  while (liste.length < anzahl) {
    const tag = new Date(`${liste.at(-1)!}T00:00:00Z`);
    tag.setUTCDate(1);
    tag.setUTCMonth(tag.getUTCMonth() - 2, 0);
    liste.push(quartalsendeBis(tag.toISOString().slice(0, 10)));
  }
  return liste.map((datum) => ({ datum, name: quartalsName(datum) }));
}

/**
 * Stichtag-Menü im Kopf: ein Auslöser „Stichtag 30.09.2026“, dahinter in fester Reihenfolge der Stichtag, der Wissensstand (nur als Datum,
 * gemeint ist das Ende dieses Tages in Europe/Berlin; nur mit Recht) und weitere Einstellungen der Ansicht.
 */
export function StichtagMenue({ stichtag, onStichtag, stand, onStand, fondsId, zusatz, zusatzKurz, label, ohneWahl, mitLaufendem }: StichtagMenueProps) {
  const t = useT();
  const sprache = useSprache();
  const erlaubt = useWissensstandErlaubt(fondsId);
  const mitStand = Boolean(onStand) && (erlaubt || Boolean(stand));
  const [eingabe, setEingabe] = useState(stichtag);
  useEffect(() => setEingabe(stichtag), [stichtag]);
  // Ohne Stichtag (Ansicht nur mit Wissensstand) heißt der Auslöser „Wissensstand“ und zeigt nie ein leeres „–“.
  const nurStand = !onStichtag && !stichtag;
  const titel = label ?? (nurStand ? t.wissensstand.label : t.kopf.stichtag);
  const laufend = laufendesQuartalsende();
  const schnellwahl = mitLaufendem ? [{ datum: laufend, name: `${quartalsName(laufend)} (${t.wissensstand.laufend})` }, ...quartale(4)] : quartale(4);
  // Ältere Links mit genauer Uhrzeit zeigen sie weiter an; ein Datum aus dem Menü ist immer das Ende des Tages.
  const standText = stand ? formatWissensstand(stand, sprache) : null;
  const kurz = nurStand
    ? [standText ?? t.wissensstand.aktuell, zusatzKurz].filter(Boolean).join(" · ")
    : [stichtag ? formatDatum(stichtag, sprache) : (ohneWahl?.label ?? null), standText ? `${t.wissensstand.label} ${standText}` : null, zusatzKurz].filter(Boolean).join(" · ");
  return (
    <Popover
      className="app-stichtagmenue"
      aria-label={t.wissensstand.menue}
      ausloeserLabel={`${titel}: ${kurz || t.gemeinsam.keinWert}`}
      ausloeserKlasse="app-stichtagmenue__ausloeser"
      aktiv={Boolean(stand)}
      ausloeser={
        <>
          <span className="app-stichtagmenue__label">{titel}</span>{" "}
          <span className="app-stichtagmenue__wert">{kurz || t.gemeinsam.keinWert}</span>
          <CaretDownIcon size={14} />
        </>
      }
    >
      {onStichtag ? (
        <Feld
          type="date"
          label={titel}
          hilfe={t.wissensstand.stichtagHilfe}
          value={eingabe}
          onChange={(e) => {
            const datum = e.currentTarget.value;
            setEingabe(datum);
            onStichtag(datum || undefined);
          }}
          onBlur={() => { if (!eingabe) setEingabe(stichtag); }}
        />
      ) : null}
      {onStichtag ? (
        <div className="app-stichtagmenue__quartale" role="group" aria-label={t.wissensstand.quartale}>
          {schnellwahl.map((q) => (
            <Button key={q.datum} variante="sekundaer" groesse="s" aria-pressed={q.datum === stichtag} title={formatDatum(q.datum, sprache)} onClick={() => onStichtag(q.datum)}>
              {q.name}
            </Button>
          ))}
          {ohneWahl?.gewaehlt ? (
            <Button variante="ruhig" groesse="s" onClick={() => onStichtag(undefined)}>{ohneWahl.label}</Button>
          ) : null}
        </div>
      ) : null}
      {mitStand && onStand ? (
        <div className="app-wissensstand">
          <Feld
            type="date"
            label={t.wissensstand.label}
            hilfe={t.wissensstand.hilfe}
            value={datumDesStands(stand)}
            readOnly={!erlaubt}
            onChange={(e) => onStand(endeDesTages(e.currentTarget.value))}
          />
          {stand ? (
            <Button variante="ruhig" onClick={() => onStand(undefined)}>
              {t.wissensstand.aktuell}
            </Button>
          ) : null}
        </div>
      ) : null}
      {zusatz}
    </Popover>
  );
}
