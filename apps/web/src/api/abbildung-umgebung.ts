/** Abbildung von `/environment` auf die Namen der Oberfläche; eigener Abschnitt, damit der Start (LP-Portal) sie nicht mitlädt. */
interface UmgebungApi {
  environment: "demo" | "test" | "production";
  pseudonymized: boolean;
  setupOpen: boolean;
  /** Aktive Module der Installation; im Kern leer. */
  modules: string[];
  signIn: { twoFactorRequired: boolean; registrationOpen: boolean; providers: string[]; invitationMailAvailable?: boolean; passwordResetAvailable: boolean };
}

export const umgebung = ({ environment: e, pseudonymized, setupOpen, modules, signIn: s }: UmgebungApi) => ({
  umgebung: e === "production" ? ("echt" as const) : e,
  pseudonymisiert: pseudonymized,
  einrichtungOffen: setupOpen,
  module: modules,
  anmeldung: { zweiFaktorPflicht: s.twoFactorRequired, registrierungOffen: s.registrationOpen, anbieter: s.providers, einladungsmail: s.invitationMailAvailable === true, passwortZuruecksetzen: s.passwordResetAvailable },
});
