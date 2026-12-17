import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Abschnitt, Button, Feld, Hinweis } from "@carraway/ui";
import { HEX_FARBE, markenAkzente } from "@carraway/api/marke/farbe";
import { api, auspacken } from "../api/client";
import { useT } from "../i18n";
import { MarkenLogo, markenFarben } from "./Marke";
import "./verwaltung.css";

const SCHLUESSEL = ["branding"];
const lade = () => auspacken(api.api.v1.branding.$get());
type Stand = Awaited<ReturnType<typeof lade>>;

export default function MarkenVerwaltung() {
  const t = useT().verwaltung.marke;
  const { data, isError } = useQuery({ queryKey: SCHLUESSEL, queryFn: lade });
  return (
    <Abschnitt titel={t.titel}>
      <p className="app-leer-text">{t.text}</p>
      {isError ? <Hinweis variante="fehler">{t.ladenFehler}</Hinweis> : data
        ? <Formular stand={data} /> : <p role="status">{t.laden}</p>}
    </Abschnitt>
  );
}

function Formular({ stand }: { stand: Stand }) {
  const t = useT().verwaltung.marke;
  const [akzent, setAkzent] = useState(stand.accent ?? "");
  const [logo, setLogo] = useState<string | null>();
  const [dateiFehler, setDateiFehler] = useState(false);
  const [meldung, setMeldung] = useState<"gespeichert" | "zurueckgesetzt" | "fehler">();
  const [arbeitet, setArbeitet] = useState(false);
  const [version, setVersion] = useState(0);
  const qc = useQueryClient();
  const farbe = akzent.trim() || null;
  const gueltig = !farbe || HEX_FARBE.test(farbe);
  const design = markenAkzente(farbe);
  const vorschau = logo === undefined ? (stand.logo ? `${stand.logo}?v=${version}` : null) : logo;
  const geaendert = farbe?.toLowerCase() !== (stand.accent ?? undefined) || logo !== undefined;

  function ladeDatei(datei: File | undefined) {
    if (!datei) return;
    if (datei.size > 512 * 1024 || !["image/png", "image/jpeg"].includes(datei.type)) {
      setDateiFehler(true);
      return;
    }
    const leser = new FileReader();
    setArbeitet(true);
    leser.onload = () => { setLogo(String(leser.result)); setDateiFehler(false); setArbeitet(false); };
    leser.onerror = () => { setDateiFehler(true); setArbeitet(false); };
    leser.readAsDataURL(datei);
  }

  async function speichern(reset = false) {
    setMeldung(undefined);
    setArbeitet(true);
    try {
      if (reset) {
        await auspacken(api.api.v1.branding.$delete());
        qc.setQueryData<Stand>(SCHLUESSEL, { accent: null, light: null, dark: null, logo: null });
        setAkzent("");
      } else {
        const antwort = await auspacken(api.api.v1.branding.$put({ json: { accent: farbe, ...(logo !== undefined ? { logo: logo?.split(",")[1] ?? null } : {}) } }));
        qc.setQueryData(SCHLUESSEL, antwort);
      }
      setLogo(undefined);
      setDateiFehler(false);
      setVersion(v => v + 1);
      setMeldung(reset ? "zurueckgesetzt" : "gespeichert");
    } catch {
      setMeldung("fehler");
    } finally {
      setArbeitet(false);
    }
  }

  return (
    <form className="app-formular" onSubmit={e => { e.preventDefault(); void speichern(); }}>
      <Feld key={version} label={t.logo} type="file" accept="image/png,image/jpeg" hilfe={t.logoHilfe} disabled={arbeitet}
        onChange={e => ladeDatei(e.target.files?.[0])} {...(dateiFehler ? { fehler: t.logoHilfe } : {})} />
      {vorschau ? <div><Button variante="sekundaer" disabled={arbeitet} onClick={() => { setLogo(null); setDateiFehler(false); }}>{t.logoEntfernen}</Button></div> : null}
      <Feld label={t.farbe} value={akzent} onChange={e => setAkzent(e.target.value)} maxLength={7} placeholder="#0B6670" disabled={arbeitet}
        {...(gueltig ? { hilfe: t.farbeHilfe } : { fehler: t.farbeHilfe })} />
      {farbe && gueltig && (!design.light || !design.dark)
        ? <Hinweis>{design.light ? t.standardDunkel : design.dark ? t.standardHell : t.standardBeide}</Hinweis> : null}
      <div className="marken-vorschauen">
        {(["hell", "dunkel"] as const).map(thema => (
          <section aria-label={t.vorschau[thema]} key={thema} className="marken-vorschau marken-huelle" data-theme-preview={thema} style={markenFarben({ ...design, logo: vorschau })}>
            <p className="app-leer-text">{t.vorschau[thema]}</p>
            <MarkenLogo logo={vorschau} alt={t.logo} />
            <span className="marken-vorschau__aktion">{t.beispiel}</span>
          </section>
        ))}
      </div>
      {meldung === "fehler" ? <Hinweis variante="fehler">{t.fehler}</Hinweis> : meldung ? <p role="status">{t[meldung]}</p> : null}
      <div className="app-aktionen__knoepfe">
        <Button type="submit" beschaeftigt={arbeitet} disabled={!gueltig || dateiFehler || !geaendert}>{t.speichern}</Button>
        <Button variante="sekundaer" disabled={arbeitet || (!stand.accent && !stand.logo && !geaendert)} onClick={() => void speichern(true)}>{t.reset}</Button>
      </div>
    </form>
  );
}
