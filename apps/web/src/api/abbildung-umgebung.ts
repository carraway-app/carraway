/** Abbildung von `/environment` auf die Namen der Oberfläche; eigener Abschnitt, damit der Start (LP-Portal) sie nicht mitlädt. */
interface UmgebungApi {
  environment: "demo" | "test" | "production";
  pseudonymized: boolean;
  setupOpen: boolean;
  primaryOrigin?: string;
  /** Aktive Module der Installation; im Kern leer. */
  modules: string[];
  /** Verweise auf Impressum, Datenschutz und Nutzungsbedingungen (https); `null`, wenn nicht hinterlegt. */
  legal?: { imprintUrl: string | null; privacyUrl: string | null; termsUrl: string | null };
  signIn: { twoFactorRequired: boolean; registrationOpen: boolean; providers: string[]; invitationMailAvailable?: boolean; passwordResetAvailable: boolean };
}

export const umgebung = ({ environment: e, pseudonymized, setupOpen, primaryOrigin, modules, legal, signIn: s }: UmgebungApi) => ({
  umgebung: e === "production" ? ("echt" as const) : e,
  pseudonymisiert: pseudonymized,
  einrichtungOffen: setupOpen,
  primaererUrsprung: primaryOrigin,
  module: modules,
  rechtsverweise: { impressum: legal?.imprintUrl ?? null, datenschutz: legal?.privacyUrl ?? null, nutzungsbedingungen: legal?.termsUrl ?? null },
  anmeldung: { zweiFaktorPflicht: s.twoFactorRequired, registrierungOffen: s.registrationOpen, anbieter: s.providers, einladungsmail: s.invitationMailAvailable === true, passwortZuruecksetzen: s.passwordResetAvailable },
});
