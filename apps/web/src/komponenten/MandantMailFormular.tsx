import { useState } from "react";
import { Auswahl, Button, Feld, Formulargruppe } from "@carraway/ui";
import { useMailKonfiguration, type VersandStatus } from "../api/mail";
import { useT } from "../i18n";
import { FehlerHinweis } from "./FehlerHinweis";

export function MandantMailFormular({ status }: { status: VersandStatus }) {
  const v = useT().mail.versand;
  const speichern = useMailKonfiguration();
  const [gespeichert, melde] = useState(false);
  const m = status.konfiguriert ? status : undefined;
  return <section className="app-karte" aria-labelledby="mv-einrichtung">
    <h2 className="cw-t-untertitel app-karte__titel" id="mv-einrichtung">{v.form.titel}</h2>
    <form className="cw-formularstapel" onChange={() => melde(false)} onSubmit={e => {
      e.preventDefault();
      const form = e.currentTarget;
      const daten = new FormData(form);
      const wert = (name: string) => String(daten.get(name) ?? "");
      speichern.mutate({ host: wert("host"), port: Number(wert("port")), tls: wert("tls") as "starttls" | "tls" | "none",
        username: wert("username"), password: wert("password") || undefined, sender: wert("sender"), senderName: wert("senderName") },
      { onSuccess: () => { (form.elements.namedItem("password") as HTMLInputElement).value = ""; melde(true); } });
    }}>
      <Formulargruppe className="cw-formularzeilen" disabled={speichern.isPending}>
        <Feld label={v.status.host} name="host" defaultValue={m?.host} required maxLength={253} />
        <Feld label={v.form.port} name="port" type="number" min={1} max={65535} defaultValue={m?.port ?? 587} required />
        <Auswahl label={v.status.tls} name="tls" defaultValue={m?.tls === "keine" ? "none" : m?.tls ?? "starttls"}>
          {(["starttls", "tls", "keine"] as const).map(tls => <option key={tls} value={tls === "keine" ? "none" : tls}>{v.status.tlsWerte[tls]}</option>)}
        </Auswahl>
        <Feld label={v.form.benutzer} name="username" defaultValue={m?.benutzer ?? ""} />
        <Feld label={v.form.passwort} name="password" type="password" autoComplete="new-password" hilfe={m?.mitAnmeldung ? v.form.behalten : undefined} />
        <Feld label={v.status.absender} name="sender" type="email" required defaultValue={m?.absender} />
        <Feld label={v.form.name} name="senderName" maxLength={100} defaultValue={m?.absenderName ?? ""} />
      </Formulargruppe>
      <div className="cw-formularaktionen"><Button type="submit" disabled={!status.schluesselVorhanden || speichern.isPending}>{v.form.speichern}</Button></div>
      <FehlerHinweis fehler={speichern.error} />
      <p role="status">{gespeichert ? v.form.gespeichert : ""}</p>
    </form>
  </section>;
}
