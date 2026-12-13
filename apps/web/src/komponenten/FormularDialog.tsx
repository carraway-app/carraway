import { useId, type FormEventHandler, type ReactNode } from "react";
import { Button, Dialog } from "@carraway/ui";
import { useT } from "../i18n";

export function FormularDialog({ titel, onSchliessen, onSubmit, speichern, laeuft, children }: {
  titel: string;
  onSchliessen: () => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  speichern: string;
  laeuft: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const formularId = useId();
  return (
    <Dialog titel={titel} onSchliessen={onSchliessen} scrollbarerInhalt aktionen={
      <>
        <Button variante="sekundaer" onClick={onSchliessen}>{t.gemeinsam.abbrechen}</Button>
        <Button type="submit" form={formularId} beschaeftigt={laeuft}>{speichern}</Button>
      </>
    }>
      <form id={formularId} className="app-formular" noValidate onSubmit={onSubmit}>
        {children}
      </form>
    </Dialog>
  );
}
