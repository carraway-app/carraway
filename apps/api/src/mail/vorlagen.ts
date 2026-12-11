/**
 * Mailvorlagen (Deutsch und britisches Englisch), je Vorlage Betreff, Text und einfaches HTML. Regeln:
 * - Keine Bilder, keine externen Dateien, keine Verfolgung: Links sind die Adresse selbst (kein Umweg über einen Weiterleitungsdienst).
 * - Das HTML entsteht aus denselben Teilen wie der Text; alle Werte werden maskiert.
 * - Mitteilungen aus dem LP-Portal nennen nur, dass etwas bereitliegt, nie Beträge und nie die Datei selbst.
 */

import { MAIL_FARBEN, STANDARD_ANZEIGENAME, STANDARD_RAHMEN, type Rahmen } from "./rahmen";

export type Sprache = "de" | "en";

export interface VorlagenParameter {
  administrator_einladung: VorlagenParameter["einladung"];
  betreiber_testmail: VorlagenParameter["testmail"];
  betreiber_mitteilung: { betreff: string; text: string };
  testmail: Record<string, never>;
  kennzahl_abfrage: { unternehmen: string; periodeBeginn: string; periodeEnde: string; faelligAm: string; link: string | null; hinweis?: string | null; erinnerung?: boolean; portal?: string };
  esg_abfrage: { unternehmen: string; jahr: string; faelligAm: string; link: string; hinweis?: string | null };
  /** Bitte um den Quartalsbericht oder Abschluss eines Zeitraums (Antwort per Mail); `erinnerung` ist 0 bei der ersten Anforderung, sonst die Nummer der Erinnerung. Kein Link, keine Beträge. */
  bericht_anforderung: { unternehmen: string; art: "kpi_bericht" | "abschluss"; periodeBeginn: string; periodeEnde: string; faelligAm: string; erinnerung: number; hinweis?: string | null };
  lp_mitteilung: { fonds: string; art: "abruf" | "ausschuettung"; link: string };
  bewertung_wartet: { link: string };
  bericht_freigegeben: { bericht: string; fonds: string | null; link: string };
  /** Nur Unternehmensname, Art des Ereignisses und Link; kein Registerinhalt. */
  register_ereignis: { unternehmen: string; art: string; link: string };
  /** Link zum Setzen eines neuen Passworts; gilt einmal und nur kurz. Kein Hinweis darauf, ob zu der Adresse ein Konto besteht, außer in der Mail selbst. */
  passwort_zuruecksetzen: { link: string; gueltigMinuten: number };
  unternehmen_anmeldecode: { code: string; gueltigMinuten: number };
  /** Einladung einer neuen Person: Link zum Festlegen des ersten Passworts; danach folgt die Einrichtung des zweiten Faktors. */
  einladung: { name: string; link: string; gueltigStunden: number };
}
export type Vorlage = keyof VorlagenParameter;
export const VORLAGEN: readonly Vorlage[] = ["administrator_einladung", "betreiber_testmail", "betreiber_mitteilung", "testmail", "kennzahl_abfrage", "esg_abfrage", "bericht_anforderung", "lp_mitteilung", "bericht_freigegeben", "bewertung_wartet", "register_ereignis", "passwort_zuruecksetzen", "einladung", "unternehmen_anmeldecode"];

export interface Gerendert {
  betreff: string;
  text: string;
  html: string;
}

const maskiere = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Ohne Zeilenumbrüche in Betreffzeilen (Header-Injection) und auf eine sinnvolle Länge gekürzt. */
const einzeilig = (s: string, max = 120) => s.replace(/[\r\n]+/g, " ").trim().slice(0, max);

function datum(iso: string, sprache: Sprache): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return sprache === "de" ? `${m[3]}.${m[2]}.${m[1]}` : `${m[3]}/${m[2]}/${m[1]}`;
}

interface Teile {
  betreff: string;
  /** Vorschautext (Preheader), erscheint in der Postfachliste hinter dem Betreff. */
  vorschau: string;
  ueberschrift: string;
  /** Absätze; jeder Absatz ist reiner Text und wird beim Einsetzen ins HTML maskiert. */
  absaetze: string[];
  link?: { adresse: string; beschriftung: string };
  /** Hinweis zur Gültigkeit des Links, steht unter der Schaltfläche. */
  gueltigkeit?: string;
  /** Absatz „Falls Sie das nicht erwartet haben …“. */
  unerwartet?: string;
}

const RAHMEN_TEXTE = {
  de: { linkAlternativ: "Funktioniert die Schaltfläche nicht? Kopieren Sie diesen Link in die Adresszeile Ihres Browsers:", impressum: "Impressum", datenschutz: "Datenschutz", versendet: (n: string) => (n === STANDARD_ANZEIGENAME ? "Diese Nachricht wurde automatisch von Carraway versendet. Bitte nicht antworten." : `Diese Nachricht wurde automatisch von ${n} über Carraway versendet. Bitte nicht antworten.`) },
  en: { linkAlternativ: "Button not working? Copy this link into your browser's address bar:", impressum: "Legal notice", datenschutz: "Privacy policy", versendet: (n: string) => (n === STANDARD_ANZEIGENAME ? "This message was sent automatically by Carraway. Please do not reply." : `This message was sent automatically by ${n} via Carraway. Please do not reply.`) },
};

const SCHRIFT = "'Inter Tight', 'Helvetica Neue', Arial, Helvetica, sans-serif";
const { hell: H, dunkel: D } = MAIL_FARBEN;
/** Einzige Stilregel im Kopf: dunkle Darstellung; ohne Unterstützung bleibt die helle Darstellung aus den Inline-Stilen. */
const DUNKEL_CSS = `:root{color-scheme:light dark;supported-color-schemes:light dark}@media (prefers-color-scheme: dark){.m-grund{background-color:${D.grund} !important}.m-karte{background-color:${D.karte} !important;border-color:${D.linie} !important}.m-text{color:${D.text} !important}.m-still{color:${D.gedaempft} !important}.m-knopf{background-color:${D.akzent} !important}.m-knopf a{color:${D.knopfText} !important}.m-akzent{color:${D.akzent} !important}.m-punkt{background-color:${D.akzent} !important}.m-linie{border-color:${D.linie} !important}}`;

function baue(r: Rahmen, s: Sprache, t: Teile): Gerendert {
  const x = RAHMEN_TEXTE[s];
  const { impressum, datenschutz, zeile } = r.rechtliches;
  const versendet = x.versendet(r.name);
  const textFuss = [versendet, ...(zeile ? [zeile] : []), ...(impressum ? [`${x.impressum}: ${impressum}`] : []), ...(datenschutz ? [`${x.datenschutz}: ${datenschutz}`] : [])];
  const text = [
    t.ueberschrift,
    ...t.absaetze,
    ...(t.link ? [`${t.link.beschriftung}: ${t.link.adresse}`] : []),
    ...(t.gueltigkeit ? [t.gueltigkeit] : []),
    ...(t.unerwartet ? [t.unerwartet] : []),
    "--",
    textFuss.join("\n"),
  ].join("\n\n");
  const p = (inhalt: string, extra = "") => `<p class="m-text" style="margin:0 0 14px 0;font-size:15px;line-height:1.55;color:${H.text};${extra}">${inhalt}</p>`;
  const still = (inhalt: string) => `<p class="m-still" style="margin:0 0 12px 0;font-size:13px;line-height:1.5;color:${H.gedaempft};">${inhalt}</p>`;
  const verweise = [impressum ? `<a class="m-akzent" href="${maskiere(impressum)}" style="color:${H.akzent};text-decoration:underline;">${x.impressum}</a>` : "", datenschutz ? `<a class="m-akzent" href="${maskiere(datenschutz)}" style="color:${H.akzent};text-decoration:underline;">${x.datenschutz}</a>` : ""].filter(Boolean);
  const knopf = t.link
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px 0;"><tr><td class="m-knopf" bgcolor="${H.akzent}" style="background-color:${H.akzent};border-radius:2px;"><a href="${maskiere(t.link.adresse)}" style="display:inline-block;padding:12px 22px;font-family:${SCHRIFT};font-size:15px;font-weight:600;line-height:1.2;color:${H.knopfText};text-decoration:none;">${maskiere(t.link.beschriftung)}</a></td></tr></table>`
      + still(maskiere(x.linkAlternativ)).replace("margin:0 0 12px 0", "margin:0 0 4px 0")
      + `<p class="m-still" style="margin:0 0 16px 0;font-size:13px;line-height:1.5;color:${H.gedaempft};word-break:break-all;">${maskiere(t.link.adresse)}</p>`
    : "";
  const html = [
    `<!doctype html><html lang="${s}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${maskiere(t.betreff)}</title><style>${DUNKEL_CSS}</style></head>`,
    `<body class="m-grund" style="margin:0;padding:0;background-color:${H.grund};font-family:${SCHRIFT};color:${H.text};">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${H.grund};">${maskiere(t.vorschau)}${"&#8204;&nbsp;".repeat(30)}</div>`,
    `<table role="presentation" class="m-grund" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${H.grund};"><tr><td align="center" style="padding:24px 12px;">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">`,
    `<tr><td style="padding:0 4px 14px 4px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td class="m-punkt" width="10" height="10" bgcolor="${H.akzent}" style="width:10px;height:10px;background-color:${H.akzent};border-radius:5px;font-size:1px;line-height:1px;">&nbsp;</td><td class="m-text" style="padding-left:8px;font-family:${SCHRIFT};font-size:18px;font-weight:700;letter-spacing:0.01em;color:${H.text};">Carraway</td></tr></table></td></tr>`,
    `<tr><td class="m-karte" style="background-color:${H.karte};border:1px solid ${H.linie};border-radius:2px;padding:28px 28px 14px 28px;font-family:${SCHRIFT};">`,
    `<h1 class="m-text" style="margin:0 0 16px 0;font-size:21px;line-height:1.3;font-weight:700;color:${H.text};">${maskiere(t.ueberschrift)}</h1>`,
    ...t.absaetze.map((a) => p(maskiere(a))),
    knopf,
    ...(t.gueltigkeit ? [still(maskiere(t.gueltigkeit))] : []),
    ...(t.unerwartet ? [still(maskiere(t.unerwartet))] : []),
    `</td></tr>`,
    `<tr><td style="padding:14px 4px 0 4px;font-family:${SCHRIFT};">`,
    `<p class="m-still" style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:${H.gedaempft};">${maskiere(versendet)}</p>`,
    ...(zeile ? [`<p class="m-still" style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:${H.gedaempft};">${maskiere(zeile)}</p>`] : []),
    ...(verweise.length ? [`<p class="m-still" style="margin:0;font-size:12px;line-height:1.5;color:${H.gedaempft};">${verweise.join(" &middot; ")}</p>`] : []),
    `</td></tr></table></td></tr></table>`,
    `</body></html>`,
  ].join("\n");
  return { betreff: t.betreff, text, html };
}

/** Anzeigenamen der Registerereignisse (`register_ereignis_art`); unbekannte Arten erscheinen unverändert. */
const EREIGNIS_NAMEN: Record<string, [string, string]> = {
  neueintragung: ["Neueintragung", "New entry"],
  aenderung_geschaeftsfuehrung: ["Änderung der Geschäftsführung", "Change of management"],
  kapitalerhoehung: ["Kapitalerhöhung", "Capital increase"],
  sitzverlegung: ["Sitzverlegung", "Change of registered office"],
  insolvenz: ["Insolvenz", "Insolvency"],
  loeschung: ["Löschung", "Deletion"],
  sonstiges: ["Sonstiges", "Other"],
};

/** Anzeigenamen der Berichtsarten (`bericht_art`); unbekannte Arten erscheinen unverändert. */
const BERICHT_NAMEN: Record<string, [string, string]> = {
  fondsbericht: ["Fondsbericht", "Fund report"],
  quartalsbericht: ["Quartalsbericht", "Quarterly report"],
  lp_bericht: ["LP-Bericht", "LP report"],
  gremienvorlage: ["Gremienvorlage", "Committee paper"],
  portfolioliste: ["Portfolioliste", "Portfolio list"],
  exitliste: ["Exitliste", "Exit list"],
  pai_erklaerung: ["PAI-Erklärung", "PAI statement"],
  szenariobericht: ["Szenariobericht", "Scenario report"],
  meldelauf: ["Meldelauf", "Reporting run"],
  beleg: ["Beleg", "Voucher"],
};

type Bauer<V extends Vorlage> = (p: VorlagenParameter[V], sprache: Sprache, rahmen: Rahmen) => Gerendert;

const UNERWARTET = { de: "Falls Sie diese Nachricht nicht erwartet haben, können Sie sie ignorieren.", en: "If you did not expect this message, you can ignore it." };
const LINK_GILT_NUR_HIER = { de: "Der Link gilt nur für diese Anfrage und läuft ab. Bitte leiten Sie ihn nicht weiter.", en: "The link only works for this request and expires. Please do not forward it." };

const TEXTE: { [V in Vorlage]: Bauer<V> } = {
  administrator_einladung: (p, s, r) => TEXTE.einladung(p, s, r),
  betreiber_testmail: (p, s, r) => TEXTE.testmail(p, s, r),
  betreiber_mitteilung: (p, s, r) => baue(r, s, { betreff: einzeilig(p.betreff), vorschau: einzeilig(p.text, 90), ueberschrift: einzeilig(p.betreff), absaetze: p.text.split(/\r?\n/).filter((z) => z.trim() !== "") }),
  testmail: (_p, s, r) =>
    baue(r, s, {
      betreff: s === "de" ? "Testmail von Carraway" : "Test mail from Carraway",
      vorschau: s === "de" ? "Der Mailversand funktioniert." : "Outgoing mail works.",
      ueberschrift: s === "de" ? "Der Mailversand funktioniert" : "Outgoing mail works",
      absaetze: [s === "de" ? "Diese Nachricht dient nur dem Test. Sie müssen nichts weiter tun." : "This message is only a test. You do not need to do anything."],
    }),
  kennzahl_abfrage: (p, s, r) =>
    baue(r, s, {
      betreff: p.erinnerung ? (s === "de" ? "Erinnerung – offene Kennzahlen-Abfrage" : "Reminder – outstanding request for key figures")
        : (s === "de" ? `Kennzahlen-Abfrage: ${einzeilig(p.unternehmen, 80)}` : `Request for key figures: ${einzeilig(p.unternehmen, 80)}`),
      vorschau: s === "de" ? `Bitte bis zum ${datum(p.faelligAm, s)} ausfüllen.` : `Please complete by ${datum(p.faelligAm, s)}.`,
      ueberschrift: s === "de" ? "Bitte um Kennzahlen" : "Request for key figures",
      absaetze:
        s === "de"
          ? [
              "Guten Tag,",
              ...(p.erinnerung ? ["Ihre Kennzahlen-Abfrage ist überfällig."] : []),
              `für ${p.unternehmen} bitten wir um Kennzahlen für den Zeitraum ${datum(p.periodeBeginn, s)} bis ${datum(p.periodeEnde, s)}, bis zum ${datum(p.faelligAm, s)}.`,
              ...(p.hinweis ? [`Hinweis: ${p.hinweis}`] : []),
              ...(p.portal ? [`Sie finden die Abfrage auch im Unternehmensportal: ${p.portal}`] : []),
              p.link ? "Der Link führt zu einem Formular, für das keine Anmeldung nötig ist." : "Bitte verwenden Sie den Link aus der ursprünglichen E-Mail.",
            ]
          : [
              "Hello,",
              ...(p.erinnerung ? ["Your request for key figures is overdue."] : []),
              `we kindly ask for key figures for ${p.unternehmen} for the period ${datum(p.periodeBeginn, s)} to ${datum(p.periodeEnde, s)}, due by ${datum(p.faelligAm, s)}.`,
              ...(p.hinweis ? [`Note: ${p.hinweis}`] : []),
              ...(p.portal ? [`You can also find the request in the company portal: ${p.portal}`] : []),
              p.link ? "The link opens a form that needs no sign-in." : "Please use the link in the original email.",
            ],
      ...(p.link ? { link: { adresse: p.link, beschriftung: s === "de" ? "Zum Formular" : "Open the form" } } : {}),
      gueltigkeit: LINK_GILT_NUR_HIER[s],
      unerwartet: UNERWARTET[s],
    }),
  esg_abfrage: (p, s, r) =>
    baue(r, s, {
      betreff: s === "de" ? `ESG-Fragebogen ${einzeilig(p.jahr, 10)}: ${einzeilig(p.unternehmen, 80)}` : `ESG questionnaire ${einzeilig(p.jahr, 10)}: ${einzeilig(p.unternehmen, 80)}`,
      vorschau: s === "de" ? `Angaben zur Nachhaltigkeit bis zum ${datum(p.faelligAm, s)}.` : `Sustainability information by ${datum(p.faelligAm, s)}.`,
      ueberschrift: s === "de" ? "Bitte um Angaben zur Nachhaltigkeit" : "Request for sustainability information",
      absaetze:
        s === "de"
          ? [
              "Guten Tag,",
              `für ${p.unternehmen} bitten wir um Angaben zu Nachhaltigkeitsindikatoren für das Berichtsjahr ${p.jahr}, bis zum ${datum(p.faelligAm, s)}.`,
              ...(p.hinweis ? [`Hinweis: ${p.hinweis}`] : []),
              "Der Link führt zu einem Formular, für das keine Anmeldung nötig ist. Geschätzte Werte können Sie als solche kennzeichnen und die Quelle angeben.",
            ]
          : [
              "Hello,",
              `we kindly ask for information on sustainability indicators for ${p.unternehmen} for the reporting year ${p.jahr}, due by ${datum(p.faelligAm, s)}.`,
              ...(p.hinweis ? [`Note: ${p.hinweis}`] : []),
              "The link opens a form that needs no sign-in. You can mark estimated values as such and name the source.",
            ],
      link: { adresse: p.link, beschriftung: s === "de" ? "Zum Fragebogen" : "Open the questionnaire" },
      gueltigkeit: LINK_GILT_NUR_HIER[s],
      unerwartet: UNERWARTET[s],
    }),
  bericht_anforderung: (p, s, r) => {
    const was = p.art === "kpi_bericht" ? (s === "de" ? "den KPI-Bericht" : "the KPI report") : s === "de" ? "den Abschluss" : "the financial statements";
    const mahnung = p.erinnerung > 0;
    const art = p.art === "kpi_bericht" ? "KPI-Bericht" : "Abschluss";
    const artEn = p.art === "kpi_bericht" ? "KPI report" : "Financial statements";
    return baue(r, s, {
      betreff:
        s === "de"
          ? `${mahnung ? "Erinnerung: " : ""}${art} ${datum(p.periodeEnde, s)}: ${einzeilig(p.unternehmen, 80)}`
          : `${mahnung ? "Reminder: " : ""}${artEn} ${datum(p.periodeEnde, s)}: ${einzeilig(p.unternehmen, 80)}`,
      vorschau: s === "de" ? `Fällig bis zum ${datum(p.faelligAm, s)}.` : `Due by ${datum(p.faelligAm, s)}.`,
      ueberschrift: s === "de" ? (mahnung ? `Erinnerung: ${art} angefordert` : `${art} angefordert`) : mahnung ? `Reminder: ${artEn.toLowerCase()} requested` : `${artEn} requested`,
      absaetze:
        s === "de"
          ? [
              "Guten Tag,",
              mahnung ? `wir erinnern an ${was} von ${p.unternehmen} für den Zeitraum ${datum(p.periodeBeginn, s)} bis ${datum(p.periodeEnde, s)}, fällig bis zum ${datum(p.faelligAm, s)}.` : `bitte senden Sie uns ${was} von ${p.unternehmen} für den Zeitraum ${datum(p.periodeBeginn, s)} bis ${datum(p.periodeEnde, s)} bis zum ${datum(p.faelligAm, s)}.`,
              ...(p.hinweis ? [`Hinweis: ${p.hinweis}`] : []),
              "Antworten Sie dazu einfach auf die Mail, an die wir bisher geschrieben haben, oder senden Sie die Datei an Ihre gewohnte Ansprechperson.",
            ]
          : [
              "Hello,",
              mahnung ? `this is a reminder for ${was} of ${p.unternehmen} for the period ${datum(p.periodeBeginn, s)} to ${datum(p.periodeEnde, s)}, due by ${datum(p.faelligAm, s)}.` : `please send us ${was} of ${p.unternehmen} for the period ${datum(p.periodeBeginn, s)} to ${datum(p.periodeEnde, s)} by ${datum(p.faelligAm, s)}.`,
              ...(p.hinweis ? [`Note: ${p.hinweis}`] : []),
              "Please send the file to your usual contact person.",
            ],
    });
  },
  lp_mitteilung: (p, s, r) =>
    baue(r, s, {
      betreff: s === "de" ? `Neue Mitteilung im Portal: ${einzeilig(p.fonds, 80)}` : `New notice in the portal: ${einzeilig(p.fonds, 80)}`,
      vorschau: s === "de" ? "Im Portal liegt eine neue Mitteilung für Sie bereit." : "A new notice is waiting for you in the portal.",
      ueberschrift: s === "de" ? "Neue Mitteilung im Portal" : "New notice in the portal",
      absaetze:
        s === "de"
          ? [
              "Guten Tag,",
              `zu ${p.fonds} liegt eine neue Mitteilung zu ${p.art === "abruf" ? "einem Kapitalabruf" : "einer Ausschüttung"} im Portal bereit.`,
              "Aus Sicherheitsgründen enthält diese Mail weder Beträge noch das Dokument. Bitte melden Sie sich im Portal an.",
            ]
          : [
              "Hello,",
              `a new notice about ${p.art === "abruf" ? "a capital call" : "a distribution"} for ${p.fonds} is available in the portal.`,
              "For security reasons this e-mail contains neither amounts nor the document. Please sign in to the portal.",
            ],
      link: { adresse: p.link, beschriftung: s === "de" ? "Zum Portal" : "Open the portal" },
      unerwartet: UNERWARTET[s],
    }),
  bewertung_wartet: (p, s, r) => {
    const titel = s === "de" ? "Bewertung wartet auf Freigabe" : "Valuation awaiting approval";
    return baue(r, s, {
      betreff: titel, vorschau: titel, ueberschrift: titel,
      absaetze: [s === "de" ? "Im Bewertungsarbeitsraum wartet ein Entwurf auf Ihre Freigabe." : "A draft is awaiting your approval in the valuation workspace."],
      link: { adresse: p.link, beschriftung: s === "de" ? "Zur Bewertung" : "Review the valuation" },
    });
  },
  bericht_freigegeben: (p, s, r) => {
    const name = BERICHT_NAMEN[p.bericht]?.[s === "de" ? 0 : 1] ?? p.bericht;
    // Belege heißen im Text Beleg, nicht Bericht; der Betreff und der Rest bleiben bei allen Arten gleich.
    const beleg = p.bericht === "beleg";
    return baue(r, s, {
      betreff: s === "de" ? `${beleg ? "Beleg" : "Bericht"} freigegeben: ${einzeilig(name, 80)}` : `${beleg ? "Voucher" : "Report"} released: ${einzeilig(name, 80)}`,
      vorschau: s === "de" ? `${einzeilig(name, 60)} steht in Carraway bereit.` : `${einzeilig(name, 60)} is available in Carraway.`,
      ueberschrift: s === "de" ? `${beleg ? "Beleg" : "Bericht"} freigegeben` : `${beleg ? "Voucher" : "Report"} released`,
      absaetze:
        s === "de"
          ? [`${beleg ? "Ein Beleg" : `Der Bericht „${name}“`}${p.fonds ? ` (${p.fonds})` : ""} wurde freigegeben.`, "Sie erhalten diese Nachricht, weil Sie sie in Ihren Einstellungen aktiviert haben."]
          : [`${beleg ? "A voucher" : `The report “${name}”`}${p.fonds ? ` (${p.fonds})` : ""} has been released.`, "You receive this message because you switched it on in your settings."],
      link: { adresse: p.link, beschriftung: s === "de" ? (beleg ? "Zum Beleg" : "Zum Bericht") : beleg ? "Open the voucher" : "Open the report" },
    });
  },
  register_ereignis: (p, s, r) => {
    const art = EREIGNIS_NAMEN[p.art]?.[s === "de" ? 0 : 1] ?? p.art;
    return baue(r, s, {
      betreff: s === "de" ? `Registerereignis: ${einzeilig(p.unternehmen, 70)}` : `Register event: ${einzeilig(p.unternehmen, 70)}`,
      vorschau: s === "de" ? `${einzeilig(art, 60)}: Einzelheiten stehen in Carraway.` : `${einzeilig(art, 60)}: details are in Carraway.`,
      ueberschrift: s === "de" ? "Neues Registerereignis" : "New register event",
      absaetze:
        s === "de"
          ? [`Zu ${p.unternehmen} liegt ein neues Registerereignis vor: ${art}.`, "Die Einzelheiten stehen in Carraway. Sie erhalten diese Nachricht, weil Sie sie in Ihren Einstellungen aktiviert haben."]
          : [`A new register event is available for ${p.unternehmen}: ${art}.`, "The details are in Carraway. You receive this message because you switched it on in your settings."],
      link: { adresse: p.link, beschriftung: s === "de" ? "Zum Unternehmen" : "Open the company" },
    });
  },
  passwort_zuruecksetzen: (p, s, r) =>
    baue(r, s, {
      betreff: s === "de" ? "Passwort zurücksetzen" : "Reset your password",
      vorschau: s === "de" ? "Legen Sie über den Link ein neues Passwort fest." : "Use the link to choose a new password.",
      ueberschrift: s === "de" ? "Passwort zurücksetzen" : "Reset your password",
      absaetze:
        s === "de"
          ? [
              "Guten Tag,",
              "für Ihr Konto wurde das Zurücksetzen des Passworts angefordert. Über den Link legen Sie ein neues Passwort fest.",
              "Ihr zweiter Faktor (Code der Authenticator-App) bleibt bestehen und wird bei der nächsten Anmeldung weiter verlangt.",
            ]
          : [
              "Hello,",
              "a password reset was requested for your account. Use the link to choose a new password.",
              "Your second factor (the code from your authenticator app) stays in place and is still required at your next sign-in.",
            ],
      link: { adresse: p.link, beschriftung: s === "de" ? "Neues Passwort festlegen" : "Choose a new password" },
      gueltigkeit: s === "de" ? `Der Link gilt ${p.gueltigMinuten} Minuten und nur einmal.` : `The link is valid for ${p.gueltigMinuten} minutes and works only once.`,
      unerwartet: s === "de" ? "Falls Sie das nicht angefordert haben, ignorieren Sie diese Nachricht; Ihr Passwort bleibt dann unverändert." : "If you did not request this, ignore this message; your password stays unchanged.",
    }),
  unternehmen_anmeldecode: (p, s, r) =>
    baue(r, s, {
      betreff: s === "de" ? "Anmeldecode für das Unternehmensportal" : "Company portal sign-in code",
      vorschau: s === "de" ? "Ihr Einmalcode für die Anmeldung." : "Your one-time sign-in code.",
      ueberschrift: s === "de" ? "Anmeldung im Unternehmensportal" : "Sign in to the company portal",
      absaetze: [s === "de" ? `Ihr Anmeldecode lautet ${p.code}.` : `Your sign-in code is ${p.code}.`],
      gueltigkeit: s === "de" ? `Der Code gilt ${p.gueltigMinuten} Minuten und nur einmal.` : `The code is valid for ${p.gueltigMinuten} minutes and works only once.`,
      unerwartet: s === "de" ? "Falls Sie keinen Code angefordert haben, ignorieren Sie diese Nachricht." : "If you did not request a code, ignore this message.",
    }),
  einladung: (p, s, r) =>
    baue(r, s, {
      betreff: s === "de" ? "Einladung zu Carraway" : "Invitation to Carraway",
      vorschau: s === "de" ? "Legen Sie Ihr Passwort fest und richten Sie Ihren Zugang ein." : "Choose your password and set up your access.",
      ueberschrift: s === "de" ? "Einladung zu Carraway" : "Invitation to Carraway",
      absaetze:
        s === "de"
          ? [
              `Guten Tag ${p.name},`,
              "für Sie wurde ein Zugang zu Carraway angelegt. Über den Link legen Sie Ihr Passwort fest.",
              "Bei der ersten Anmeldung richten Sie zusätzlich einen zweiten Faktor ein (Code einer Authenticator-App).",
            ]
          : [
              `Hello ${p.name},`,
              "an account for Carraway has been created for you. Use the link to choose your password.",
              "At your first sign-in you also set up a second factor (a code from an authenticator app).",
            ],
      link: { adresse: p.link, beschriftung: s === "de" ? "Passwort festlegen" : "Choose your password" },
      gueltigkeit: s === "de" ? `Der Link gilt ${p.gueltigStunden} Stunden und nur einmal.` : `The link is valid for ${p.gueltigStunden} hours and works only once.`,
      unerwartet: s === "de" ? "Wenn Sie diese Einladung nicht erwartet haben, ignorieren Sie die Nachricht." : "If you did not expect this invitation, ignore this message.",
    }),
};

/** Ohne Angabe gilt der Standardrahmen (Anzeigename „Carraway“, keine Rechtsverweise). */
export function rendereVorlage<V extends Vorlage>(vorlage: V, sprache: Sprache, parameter: VorlagenParameter[V], rahmen: Rahmen = STANDARD_RAHMEN): Gerendert {
  return (TEXTE[vorlage] as Bauer<V>)(parameter, sprache, rahmen);
}
