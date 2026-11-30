import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// Diese Spezialbedienelemente besitzen bereits eigene Gestaltung und Tastaturlogik.
const spezialknoepfe = /^(app-(attribute__bearbeiten( app-attribute__bearbeiten--zweit)?|auswahlliste__knopf|chip__entfernen|dateizone__flaeche|deal__griff|filterchip__weg|gitter__sortieren|gruppe-block__knopf|kopfsuche|leiste-umschalter|menueknopf|runden__blatt)|cw-link-knopf)$/;
// Suchfelder mit eigener Trefferliste, verborgenes Anmeldefeld für Passwortmanager.
const spezialfelder = /^(app-sucheingabe__feld|app-suchpalette__feld|cw-nur-lesen)$/;
const formularRegeln = [
  {
    selector: `:matches(JSXOpeningElement, JSXSelfClosingElement)[name.name="button"]:not(:has(> JSXAttribute[name.name="className"][value.value=${spezialknoepfe}]))`,
    message: "Button oder IconButton aus @carraway/ui verwenden.",
  },
  {
    // Ein unsichtbares Dateifeld dient der Dateidropzone als Schnittstelle zur Dateiauswahl des Browsers.
    selector: `:matches(JSXOpeningElement, JSXSelfClosingElement)[name.name=/^(input|textarea)$/]:not(:has(> JSXAttribute[name.name="className"][value.value=${spezialfelder}])):not(:has(> JSXAttribute[name.name="hidden"]):has(> JSXAttribute[name.name="type"][value.value="file"]))`,
    message: "Feld, Textbereich oder Kontrollfeld aus @carraway/ui verwenden.",
  },
  {
    selector: ':matches(JSXOpeningElement, JSXSelfClosingElement)[name.name=/^(select|fieldset)$/]',
    message: "Auswahl oder Formulargruppe aus @carraway/ui verwenden.",
  },
];
const kernImportRegel = {
  selector: "ImportExpression[source.value=/(^|\\/)ee(\\/|$)|^@carraway\\/(ee-|excel-addin)/]",
  message: "Der Kern importiert nie aus ee/ (docs/open-core.md). Erweiterungen melden sich über die Erweiterungspunkte an.",
};

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/drizzle/**", "**/coverage/**", "**/.claude/**", "ee/web/oeffentlich/excel-addin/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // Die Abnahmeskripte laufen in Node und führen Funktionen im Browser aus (`page.evaluate`).
    files: ["scripts/abnahme/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}", "packages/ui/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    // Zeichen kommen aus dem Zeichenmodul von @carraway/ui (Phosphor Light), nie direkt aus dem Paket.
    // Open Core (docs/open-core.md): Der Kern (apps/, packages/, scripts/) importiert nie aus ee/, weder über Paketnamen noch über relative Pfade.
    // Erweiterungen melden sich über die Erweiterungspunkte an; die Einstiege „Voll“ liegen selbst in ee/. Geprüft auch von scripts/ci/importregel.mjs.
    files: ["apps/**/*.{ts,tsx,mjs,js}", "packages/**/*.{ts,tsx,mjs,js}", "scripts/**/*.{ts,tsx,mjs,js}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@phosphor-icons/*"], message: "Zeichen kommen aus @carraway/ui (packages/ui/src/icons.tsx, Phosphor Light). Fehlt eines, dort ergänzen (siehe scripts/icons.ts)." },
            { group: ["@carraway/ee-*", "@carraway/excel-addin", "@carraway/excel-addin/*"], message: "Der Kern importiert nie aus ee/ (docs/open-core.md). Erweiterungen melden sich über die Erweiterungspunkte an." },
            { regex: "(^|/)ee(/|$)", message: "Der Kern importiert nie aus ee/ (docs/open-core.md). Erweiterungen melden sich über die Erweiterungspunkte an." },
          ],
        },
      ],
      // Dynamische Importe prüft `no-restricted-imports` nicht; dieselbe Grenze für `import(...)`.
      "no-restricted-syntax": [
        "error",
        kernImportRegel,
      ],
    },
  },
  {
    files: ["apps/web/src/**/*.tsx"],
    ignores: [
      "**/*.test.tsx",
      // Der Tabellen-Zelleditor braucht die nativen Felder für die Tastaturlogik des Datengitters.
      "apps/web/src/komponenten/crm/Zelle.tsx",
      // Eigenes Formularlayout der öffentlichen Abfrage mit entsprechendem kleinem Ladebudget.
      "apps/web/src/extern/Formular.tsx",
    ],
    rules: { "no-restricted-syntax": ["error", kernImportRegel, ...formularRegeln] },
  },
  {
    files: ["ee/web/src/**/*.tsx"],
    ignores: ["**/*.test.tsx"],
    rules: { "no-restricted-syntax": ["error", ...formularRegeln] },
  },
  {
    // Der Erzeuger der Zeichen liest das Paket.
    files: ["packages/ui/scripts/icons.ts"],
    rules: { "no-restricted-imports": "off" },
  },
);
