import { ListChecksIcon, QuestionIcon, type IconKomponente } from "@carraway/ui";
import type { Texte } from "../i18n";

/** Die Seiten der Hilfe für die Seitenleiste. */
export const hilfeEintraege = (t: Texte): { id: string; label: string; icon: IconKomponente; pfad: string }[] => [
  { id: "hilfe", label: t.onboarding.hilfeSeite.titel, icon: QuestionIcon, pfad: "/help" },
  { id: "einrichtungsliste", label: t.onboarding.hilfe.titel, icon: ListChecksIcon, pfad: "/help/setup-list" },
];
