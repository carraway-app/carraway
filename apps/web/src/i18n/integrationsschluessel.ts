type Beschreibung = {
  rechte: string;
  lesen: string;
  senden?: string;
  erstellen: string;
  mindestrechte: string;
};

export const integrationsschluesselDe = {
  titel: (anbieter: string) => `Schlüsselrechte und Datenzugriff für ${anbieter}`,
  rechte: "Erforderlicher Zugriff",
  lesen: "Gelesene Daten",
  schreiben: "Daten beim Anbieter",
  keineAenderungen: "Carraway ändert beim Anbieter keine Datensätze.",
  erstellen: "Schlüssel erstellen",
  mindestrechte: "Empfohlene Mindestrechte",
  fehlt: "Für diesen Anbieter fehlt die Beschreibung der Schlüsselrechte. Der Schlüssel kann hier noch nicht eingerichtet werden.",
  anbieter: {
    attio: {
      rechte: "Lesen: record_permission:read und object_configuration:read. Für konfigurierte Listen zusätzlich list_entry:read und list_configuration:read. Für Notizen zusätzlich note:read.",
      lesen: "Unternehmen und Personen mit Namen, Domains, E-Mail-Adressen und Firmenbezügen. Je nach Einstellung auch Deals mit Phase und Firmenbezug, Einträge der gewählten Listen sowie Notizen mit Titel, Text, Datum und Bezug. Attio liefert auch weitere Attribute dieser Datensätze, etwa für die Feldzuordnung.",
      erstellen: "In Attio unter Workspace settings → Developers einen neuen Access Token erstellen.",
      mindestrechte: "Nur die Leserechte für die tatsächlich genutzten Funktionen aktivieren.",
    },
    affinity: {
      rechte: "Lesezugriff des zum Schlüssel gehörenden Kontos auf Companies und Persons sowie je nach Einstellung auf Opportunities, List Entries und Notes. Separate Lesescopes für den API-Schlüssel sind nicht bestätigt.",
      lesen: "Unternehmen mit Name und Domain und Personen mit Name und primärer E-Mail-Adresse. Je nach Einstellung auch Opportunities, Einträge der gewählten Listen, zugeordnete Felder sowie Notiztexte, Erstellungsdaten und Bezüge.",
      erstellen: "Unter Settings → Manage Apps einen API-Schlüssel erstellen. Das Konto braucht dafür das Recht „Generate an API key“.",
      mindestrechte: "Ein Konto mit möglichst eingeschränktem Zugriff auf die benötigten Datensätze und Listen verwenden. Carraway benötigt keine Schreibrechte.",
    },
    "companies-house": {
      rechte: "Ein API Key für die öffentliche Companies House REST API. Carraway nutzt Company Search, Company Profile, Officers und Filing History.",
      lesen: "Firmenname, Registernummer, Sitz, Rechtsform, SIC-Codes und Firmenstatus, Namen und Funktionen aktiver Organmitglieder sowie Datum, Art und Beschreibung jüngerer Einreichungen.",
      erstellen: "Im Companies House Developer Hub unter Your applications eine Anwendung wählen und über Create new key den Typ API Key erstellen.",
      mindestrechte: "Einen eigenen API Key für den öffentlichen Lesezugriff verwenden.",
    },
    "north-data": {
      rechte: "Lesender Zugriff auf Universal Search, Company, Publications und die Anzahl der API-Abrufe (Billing). Separate Lesescopes sind nicht bestätigt.",
      lesen: "Firma, Sitz, Rechtsform, Anschrift, Unternehmensgegenstand, Registerdaten, Namen und Funktionen von Vertretungsberechtigten, gemeldete Finanzkennzahlen sowie Titel und Datum jüngerer Veröffentlichungen.",
      erstellen: "Einen Data API Key beim North-Data-Support anfordern.",
      mindestrechte: "Einen separaten Schlüssel mit Zugriff auf die benötigten Bereiche der Data API verwenden.",
    },
    firecrawl: {
      rechte: "Ein Firecrawl API Key für Parse und den Abruf des Kontingentverbrauchs (Credit Usage) beim Verbindungstest. Separate Scopes dafür sind nicht bestätigt.",
      lesen: "Firmenname, Branche, Sitz und Rechtsform sowie öffentlich angekündigte Finanzierungsrunden mit Datum, Art, Betrag, Währung und Investoren, soweit auf der Unternehmensseite genannt.",
      senden: "Carraway sendet den Text der öffentlichen Unternehmensseite zur Auswertung an Parse. Der Aufruf kann Kontingent verbrauchen.",
      erstellen: "Im Firecrawl-Dashboard den Bereich API Keys öffnen und einen Schlüssel erstellen.",
      mindestrechte: "Einen eigenen Schlüssel für diese Anbindung verwenden. Benötigt werden nur Parse und Credit Usage.",
    },
  } satisfies Record<string, Beschreibung>,
};

export const integrationsschluesselEn: typeof integrationsschluesselDe = {
  titel: provider => `Key permissions and data access for ${provider}`,
  rechte: "Required access",
  lesen: "Data read",
  schreiben: "Data at the provider",
  keineAenderungen: "Carraway does not modify records at the provider.",
  erstellen: "Create a key",
  mindestrechte: "Recommended minimum permissions",
  fehlt: "The key permissions for this provider have yet to be documented. You cannot configure the key here yet.",
  anbieter: {
    attio: {
      rechte: "Read: record_permission:read and object_configuration:read. For configured lists, also grant list_entry:read and list_configuration:read. For notes, also grant note:read.",
      lesen: "Company and person records with names, domains, email addresses and company links. Depending on the settings, also deals with stage and company links, selected list entries, and notes with title, text, date and linked record. Attio also returns other attributes of these records, for example for field mapping.",
      erstellen: "In Attio, open Workspace settings → Developers and create a new access token.",
      mindestrechte: "Enable only the read permissions for the features you use.",
    },
    affinity: {
      rechte: "Read access for the account that owns the key to Companies and Persons, and, depending on the settings, Opportunities, List Entries and Notes. Separate read scopes for the API key have not been confirmed.",
      lesen: "Companies with name and domain, and people with name and primary email. Depending on the settings, also opportunities, selected list entries, mapped fields, and note text, dates and links.",
      erstellen: "Create an API key under Settings → Manage Apps. The account needs the “Generate an API key” permission.",
      mindestrechte: "Use an account with the narrowest available access to the required records and lists. Carraway needs no write access.",
    },
    "companies-house": {
      rechte: "An API Key for the public Companies House REST API. Carraway uses Company Search, Company Profile, Officers and Filing History.",
      lesen: "Company name, registration number, registered locality, legal form, SIC codes and company status, names and roles of current officers, and dates, types and descriptions of recent filings.",
      erstellen: "In the Companies House Developer Hub, select an application under Your applications and choose the API Key type under Create new key.",
      mindestrechte: "Use a dedicated API Key for public read access.",
    },
    "north-data": {
      rechte: "Read access to Universal Search, Company, Publications and the API request count (Billing). Separate read scopes have not been confirmed.",
      lesen: "Company name, locality, legal form, address, business purpose, register details, names and roles of representatives, reported financial figures, and titles and dates of recent publications.",
      erstellen: "Request a Data API key from North Data support.",
      mindestrechte: "Use a dedicated key with access to the required areas of the Data API.",
    },
    firecrawl: {
      rechte: "A Firecrawl API key for Parse and for retrieving Credit Usage when testing the connection. Separate scopes for these calls have not been confirmed.",
      lesen: "Company name, sector, locality and legal form, plus publicly announced funding rounds with date, type, amount, currency and investors, where stated on the company website.",
      senden: "Carraway sends the text of the public company page to Parse for analysis. The request can consume credits.",
      erstellen: "In the Firecrawl dashboard, open API Keys and create a key.",
      mindestrechte: "Use a dedicated key for this integration. Only Parse and Credit Usage are needed.",
    },
  },
};

export type BeschriebeneIntegration = keyof typeof integrationsschluesselDe.anbieter;

export function hatSchluesselbeschreibung(id: string): id is BeschriebeneIntegration {
  return Object.hasOwn(integrationsschluesselDe.anbieter, id);
}
