import { useQuery } from "@tanstack/react-query";
import { mailEinstellungen } from "../api/mail";
import { Link } from "@tanstack/react-router";
import { Feld, Hinweis, Seitenpanel } from "@carraway/ui";
import { useRechte } from "../lib/rechte";
import { useT } from "../i18n";

export function MailEinrichtungHinweis() {
  const v = useT().mail.versand;
  const { ich } = useRechte();
  return <Hinweis>{v.fehlt} {ich?.globalVerwalter && <Link to="/administration" search={{ tab: "mail" }}>{v.einrichten}</Link>}</Hinweis>;
}

export function Einladungslink({ link, onSchliessen }: { link: string; onSchliessen: () => void }) {
  const v = useT().mail.versand;
  return <Seitenpanel titel={v.linkWeitergeben} onSchliessen={onSchliessen}>
    <Feld label={v.linkWeitergeben} value={link} readOnly onFocus={e => e.target.select()} hilfe={v.linkHilfe} />
  </Seitenpanel>;
}

export function VersandVoraussetzung({ fehlt = false }: { fehlt?: boolean }) {
  const { data } = useQuery(mailEinstellungen());
  return fehlt || data?.mailVerfuegbar === false ? <MailEinrichtungHinweis /> : null;
}
