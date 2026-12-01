import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Feld, Trefferliste, trefferoptionId, type Trefferoption } from "@carraway/ui";
import { suchfeldTreffer, wertVorschlaege, type OrganisationArt, type SuchfeldZiel, type VorschlagsFeld } from "../api/abfragen";
import { useT } from "../i18n";
import { useEntprellt } from "./formular";

/** Ein Datensatz im Suchfeld: Name plus Zusatzinfo (Art, Ort, Organisation), damit er eindeutig erkennbar ist. */
export interface SuchfeldTreffer {
  id: string;
  label: string;
  info?: string | undefined;
}

interface ComboboxProps {
  label: string;
  text: string;
  onText: (text: string) => void;
  optionen: Trefferoption[];
  /** Bleibt als Vorschlagsliste im Formular sichtbar und zeigt die bestätigte Wahl. */
  dauerhaft?: boolean;
  gewaehlt?: string | null | undefined;
  laedt?: boolean;
  /** Text unter dem Feld, solange die Liste offen ist und nichts passt. */
  leerText?: string | undefined;
  hilfe?: ReactNode;
  fehler?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  name?: string;
  onVerlassen?: () => void;
}

/**
 * Eingabefeld mit Vorschlagsliste nach dem ARIA-Combobox-Muster: `aria-expanded`, `aria-controls`, `aria-activedescendant`; Pfeiltasten
 * bewegen die Markierung, Enter wählt, Escape schließt die Liste. Der Fokus bleibt im Feld. Passwortmanager bieten hier nichts an.
 */
export function Combobox({ label, text, onText, optionen, dauerhaft = false, gewaehlt, laedt, leerText, hilfe, fehler, required, disabled, name, onVerlassen }: ComboboxProps) {
  const t = useT();
  const basis = useId();
  const anker = useRef<HTMLDivElement>(null);
  const [offen, setOffen] = useState(false);
  const [aktiv, setAktiv] = useState<number | null>(null);
  const listeId = `${basis}-liste`;
  const markiert = offen && optionen.length > 0
    ? Math.min(aktiv ?? (dauerhaft ? -1 : 0), optionen.length - 1)
    : -1;
  const sichtbar = dauerhaft || offen;

  function waehle(o: Trefferoption) {
    o.wahl();
    if (!dauerhaft) setOffen(false);
  }

  function taste(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    const option = optionen[markiert];
    if (e.key === "ArrowDown" && optionen.length > 0) {
      if (offen || dauerhaft) setAktiv(Math.min(optionen.length - 1, markiert + 1));
      setOffen(true);
    } else if (e.key === "ArrowUp" && optionen.length > 0) {
      setAktiv(markiert < 0 ? optionen.length - 1 : Math.max(0, markiert - 1));
      setOffen(true);
    } else if (e.key === "Enter" && option) {
      waehle(option);
    } else if (e.key === "Escape" && offen && (!dauerhaft || markiert >= 0)) {
      // Die umgebende Überlagerung bleibt offen.
      e.stopPropagation();
      setOffen(false);
      setAktiv(null);
    } else return;
    e.preventDefault();
  }

  return (
    <div className="app-suchfeld" ref={anker}>
      <Feld
        label={label}
        type={dauerhaft ? "search" : undefined}
        name={name}
        required={required}
        disabled={disabled}
        hilfe={hilfe}
        fehler={fehler}
        value={text}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={sichtbar && optionen.length > 0}
        aria-controls={listeId}
        aria-activedescendant={markiert >= 0 ? trefferoptionId(listeId, markiert) : undefined}
        spellCheck={false}
        onChange={(e) => {
          onText(e.target.value);
          setAktiv(null);
          setOffen(true);
        }}
        onFocus={() => setOffen(true)}
        onBlur={() => {
          setOffen(false);
          setAktiv(null);
          onVerlassen?.();
        }}
        onKeyDown={taste}
      />
      <Trefferliste
        id={listeId}
        label={t.auswahl.trefferZu(label)}
        optionen={optionen.map((o) => ({ ...o, wahl: () => waehle(o) }))}
        aktiv={markiert >= 0 ? markiert : undefined}
        gewaehlt={dauerhaft ? gewaehlt ?? null : undefined}
        laedt={laedt}
        leerText={leerText}
        sichtbar={sichtbar}
        popupAnker={dauerhaft ? undefined : anker}
      />
    </div>
  );
}

interface VerknuepfungsFeldProps {
  label: string;
  /** Gewählter Datensatz (`null`: noch keiner). */
  wert: SuchfeldTreffer | null;
  onWahl: (treffer: SuchfeldTreffer | null) => void;
  /** Welche Datensätze die Suche liefert; bei Organisationen optional nur eine Art. */
  ziel: SuchfeldZiel;
  art?: OrganisationArt;
  /** Nur Beteiligungen dieses Fonds (Ziel `beteiligung`). */
  fondsId?: string;
  /** Ids, die nicht zur Wahl stehen (z. B. Investoren mit bereits erfasster Zusage). */
  ausschliessen?: ReadonlySet<string>;
  /** Eintrag „„<Eingabe>“ anlegen“ unter den Treffern. */
  onNeu?: (eingabe: string) => void;
  required?: boolean;
  fehler?: ReactNode;
  name?: string;
}

/**
 * Verknüpfungsfeld (Issue #274): tippen, passende Datensätze kommen aus der Suche des Servers (entprellt, höchstens zehn, mit den
 * Leserechten der Suche). Auswahl per Tastatur oder Maus; der gewählte Datensatz steht mit Zusatzinfo unter dem Feld.
 */
export function VerknuepfungsFeld({ label, wert, onWahl, ziel, art, fondsId, ausschliessen, onNeu, required, fehler, name }: VerknuepfungsFeldProps) {
  const t = useT();
  const [text, setText] = useState(wert?.label ?? "");
  const [gewaehlt, setGewaehlt] = useState(wert);
  // Ein von außen gesetzter Wert (z. B. nach „Neu anlegen“ oder Zurücksetzen) übernimmt die Anzeige.
  if (wert?.id !== gewaehlt?.id) {
    setGewaehlt(wert);
    setText(wert?.label ?? "");
  }
  const suchtext = wert ? "" : text.trim();
  const q = useEntprellt(suchtext, 200);
  const abfrage = useQuery({ ...suchfeldTreffer(q, ziel, art, fondsId), enabled: q.length >= 2 && q === suchtext });
  const treffer: SuchfeldTreffer[] =
    q.length < 2 || q !== suchtext || !abfrage.data
      ? []
      : ziel === "organisation"
        ? abfrage.data.organisationen.map((o) => ({ id: o.id, label: o.name, info: [t.organisationArt[o.art], o.ort].filter(Boolean).join(" · ") }))
        : ziel === "person"
          ? abfrage.data.personen.map((p) => ({ id: p.id, label: `${p.vorname} ${p.nachname}`, info: p.organisation?.name ?? t.suche.ohneOrganisation }))
          : ziel === "beteiligung"
            ? abfrage.data.beteiligungen.map((b) => ({ id: b.id, label: b.organisation.name, info: [t.instrument[b.instrument], b.organisation.ort].filter(Boolean).join(" · ") }))
            : abfrage.data.deals.map((d) => ({ id: d.id, label: d.titel, info: d.organisation.name }));
  const optionen: Trefferoption[] = treffer
    .filter((x) => !ausschliessen?.has(x.id))
    .map((x) => ({ ...x, wahl: () => onWahl(x) }));
  if (onNeu && suchtext.length >= 2 && !abfrage.isFetching && q === suchtext) {
    optionen.push({ id: "neu", label: t.auswahl.anlegen(suchtext), aktion: true, wahl: () => onNeu(suchtext) });
  }
  return (
    <Combobox
      label={label}
      name={name}
      required={required}
      fehler={fehler}
      hilfe={wert ? t.auswahl.gewaehlt([wert.label, wert.info].filter(Boolean).join(" · ")) : undefined}
      text={text}
      onText={(neu) => {
        setText(neu);
        if (wert) {
          // Tippen löst die Auswahl; der Text bleibt als neue Suche stehen.
          setGewaehlt(null);
          onWahl(null);
        }
      }}
      onVerlassen={() => {
        // Ohne Auswahl bleibt kein halber Suchtext stehen, der wie ein gewählter Datensatz aussieht.
        if (!wert) return;
        setText(wert.label);
      }}
      optionen={optionen}
      laedt={suchtext.length >= 2 && (abfrage.isFetching || q !== suchtext)}
      leerText={suchtext.length < 2 ? t.auswahl.hinweis : t.auswahl.keine}
    />
  );
}

interface VorschlagFeldProps {
  label: string;
  value: string;
  onChange: (wert: string) => void;
  /** Stammdatenfeld, dessen erfasste Werte vorgeschlagen werden (Sektor und Ort der Organisationen, Funktion der Personen). */
  feld: VorschlagsFeld;
  fehler?: ReactNode;
  name?: string;
}

/**
 * Wertfeld mit Vorschlägen (Issue #274): schlägt erfasste Werte des Mandanten vor (häufigste zuerst), damit keine Schreibvarianten
 * entstehen. Freie Eingabe bleibt möglich; ein exakter Treffer ist hervorgehoben.
 */
export function VorschlagFeld({ label, value, onChange, feld, fehler, name }: VorschlagFeldProps) {
  const t = useT();
  const q = useEntprellt(value.trim(), 200);
  const abfrage = useQuery(wertVorschlaege(feld, q));
  const vergleich = value.trim().toLocaleLowerCase();
  const optionen: Trefferoption[] = (abfrage.data ?? [])
    .filter((v) => v.wert !== value)
    .map((v) => ({ id: v.wert, label: v.wert, exakt: v.wert.toLocaleLowerCase() === vergleich, info: v.wert.toLocaleLowerCase() === vergleich ? t.auswahl.vorhanden : undefined, wahl: () => onChange(v.wert) }))
    .sort((a, b) => Number(Boolean(b.exakt)) - Number(Boolean(a.exakt)));
  return <Combobox label={label} name={name} fehler={fehler} text={value} onText={onChange} optionen={optionen} />;
}
