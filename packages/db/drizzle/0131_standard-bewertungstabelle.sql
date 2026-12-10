INSERT INTO melde_definition
  (schluessel, version, bezeichnung_de, bezeichnung_en, herausgeber, rhythmus, format, gueltig_ab, definition)
VALUES ('bewertungstabelle', 1, 'Bewertungstabelle', 'Valuation table', 'Intern', 'stichtag', 'xlsx', '2000-01-01', $definition$
{
  "schema": 1,
  "hinweis": {
    "de": "Interne Bewertungstabelle. Enthält freigegebene Bewertungen und bestätigte Kennzahlen.",
    "en": "Internal valuation table. Contains approved valuations and confirmed metrics."
  },
  "abschnitte": [
    {
      "id": "portfolio",
      "typ": "tabelle",
      "titel": {
        "de": "Portfoliobewertung",
        "en": "Portfolio valuations"
      },
      "je": "beteiligung",
      "spalten": [
        {
          "id": "unternehmen",
          "bezeichnung": {
            "de": "Unternehmen",
            "en": "Company"
          },
          "format": "text",
          "quelle": {
            "art": "stammdaten",
            "feld": "organisation.name"
          }
        },
        {
          "id": "wert",
          "bezeichnung": {
            "de": "Bewertungswert",
            "en": "Valuation"
          },
          "format": "betrag",
          "quelle": {
            "art": "bewertungsdetail",
            "feld": "bewertungswert"
          }
        },
        {
          "id": "stichtag",
          "bezeichnung": {
            "de": "Stichtag",
            "en": "Valuation date"
          },
          "format": "datum",
          "quelle": {
            "art": "bewertungsdetail",
            "feld": "bewertungsstichtag"
          }
        },
        {
          "id": "methode",
          "bezeichnung": {
            "de": "Methode",
            "en": "Method"
          },
          "format": "text",
          "quelle": {
            "art": "bewertungsdetail",
            "feld": "bewertungsmethode"
          }
        },
        {
          "id": "referenzwert",
          "bezeichnung": {
            "de": "Referenzwert",
            "en": "Reference value"
          },
          "format": "betrag",
          "quelle": {
            "art": "bewertungsdetail",
            "feld": "referenzwert"
          }
        },
        {
          "id": "abschlag",
          "bezeichnung": {
            "de": "Abschlag",
            "en": "Discount"
          },
          "format": "prozent",
          "quelle": {
            "art": "bewertungsdetail",
            "feld": "abschlag"
          }
        },
        {
          "id": "begruendung",
          "bezeichnung": {
            "de": "Begründung",
            "en": "Justification"
          },
          "format": "text",
          "quelle": {
            "art": "bewertungsdetail",
            "feld": "bewertungsbegruendung"
          }
        }
      ]
    }
  ],
  "regeln": [],
  "interneBewertungstabelle": true
}
$definition$::jsonb)
ON CONFLICT (schluessel, version) DO NOTHING;
