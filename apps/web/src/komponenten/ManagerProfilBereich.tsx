import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Feld } from "@carraway/ui";
import { managerProfil, useProfilAendern } from "../api/portfolio";
import { feldText } from "../i18n/fehler";
import { useT } from "../i18n";
import { FehlerHinweis } from "./FehlerHinweis";
import { WaehrungAuswahl } from "./WaehrungAuswahl";

/** Manager-Profil in der Verwaltung (globale Verwalter): Name und Hauswährung der Installation. */
export function ManagerProfilBereich() {
  const t = useT();
  const p = t.waehrung.profil;
  const { data, error } = useQuery(managerProfil());
  const aendern = useProfilAendern();
  const [name, setName] = useState("");
  const [waehrung, setWaehrung] = useState("EUR");
  useEffect(() => {
    if (data) {
      setName(data.name ?? "");
      setWaehrung(data.homeCurrency);
    }
  }, [data]);
  if (error) return <FehlerHinweis fehler={error} />;
  const namensfehler = feldText(t, aendern.error, "name");
  const absenden = (e: FormEvent) => {
    e.preventDefault();
    aendern.mutate({ name: name.trim() === "" ? null : name.trim(), homeCurrency: waehrung });
  };
  return (
    <form className="app-karte app-formular" onSubmit={absenden} aria-label={p.titel}>
      <h2 className="app-karte__titel">{p.titel}</h2>
      <p className="app-leer-text">{p.beschreibung}</p>
      <Feld label={p.name} fehler={namensfehler} value={name} maxLength={200} onChange={(e) => setName(e.currentTarget.value)} />
      <WaehrungAuswahl label={p.hauswaehrung} value={waehrung} onChange={(e) => setWaehrung(e.target.value)} />
      {aendern.error && !namensfehler ? <FehlerHinweis fehler={aendern.error} /> : null}
      <div className="app-formular__fuss">
        <p className="app-leer-text" role="status">{aendern.isSuccess ? p.gespeichert : null}</p>
        <Button type="submit" beschaeftigt={aendern.isPending} disabled={!/^[A-Z]{3}$/.test(waehrung)}>
          {p.speichern}
        </Button>
      </div>
    </form>
  );
}
