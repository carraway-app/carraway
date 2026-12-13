# Static analysis: reviewed findings

The [static analysis workflow](../../.github/workflows/sicherheit.yml) runs Semgrep OSS on `apps/`, `packages/` and, in the private repository, `ee/`. Results go to GitHub code scanning. The code scanning page and its API need repository access, so decisions recorded there cannot be checked publicly. This page keeps the decisions in the repository.

It lists:

1. the Semgrep rules that are excluded by rule identifier in the workflow, with the reason for each,
2. the findings that were reviewed and closed as false positives, with rule identifier, location and reason,
3. findings that are open or were fixed after a review.

Line numbers refer to the code at the time of the review (1 and 2 December 2026, release candidate series 0.13) and move with later changes. Alert numbers are those of the code scanning record. A rule exclusion hides all future findings of that rule, so each exclusion below is justified by the reviewed findings of that rule. The page is updated whenever a finding is reviewed, a rule is added to or removed from the exclusion list, or an open finding changes state. Every release review checks it against the open alerts of the release branch before the tag is set. The release exporter reads this page: an open alert counts as reviewed only if a table row here names its alert number, the same rule identifier (in the row or in the heading of its section) and a reason. Keep that table format when adding entries.

A false positive here means: the flagged pattern exists, but no input that an attacker controls reaches it in a harmful way. It is not a statement that the pattern is good style.

## Excluded rules

All rule identifiers start with `scan-rules.`; the prefix is left out in the headings.

| Rule | Reviewed alerts | Why the exclusion is justified |
|---|---|---|
| `javascript.lang.security.html-in-template-string` | 26 | The flagged template strings build the HTML of notification emails, the generated API documentation page and the legal links. Dynamic text passes through an escape function (`maskiere()` or `maske()`) before it is inserted. Colours, fonts and link texts are constants. Addresses are validated as HTTPS before they become `href` values. |
| `javascript.lang.security.audit.unsafe-dynamic-method` | 16 | A function is chosen by a computed key, but the key comes from fixed code paths (fixed lists of codes, fixed language lists, registered extensions). Values from requests are passed as arguments, never as the key. |
| `javascript.lang.security.audit.detect-redos` | 6 | The expressions are anchored and separated by delimiters (`@`, `.`, `-`, `/`) that the repeated character classes exclude, so repetitions cannot be split in more than one way. Length limits apply where inputs are long (host names are limited to 253 characters). |
| `javascript.lang.security.audit.detect-non-literal-regexp` | 4 | The pattern text comes from registered routes, fixed navigation paths or fixed keywords, with special characters escaped. Request data is only the text that is searched, never the pattern. |
| `javascript.browser.security.raw-html-join` | 2 | `join()` produces a string that is rendered as React text. React escapes it. |
| `javascript.jquery.security.audit.prohibit-jquery-html` | 1 | `c.html()` is the HTML response method of the web framework context, not jQuery. |
| `typescript.react.security.audit.react-dangerouslysetinnerhtml` | 1 | The inner HTML is a fixed SVG literal in the icon module. Component props set SVG attributes, not the HTML. |

## Reviewed findings by rule

### `javascript.lang.security.html-in-template-string`

| Alert | Location | Reason |
|---|---|---|
| 4 | `apps/api/src/mail/vorlagen.ts:88` | The paragraph helper only receives text already escaped with `maskiere()` and a fixed default; the colour is a constant of the mail palette. |
| 5 | `apps/api/src/mail/vorlagen.ts:89` | The muted-text helper only receives content already escaped with `maskiere()`; the colour is a constant. |
| 6 | `apps/api/src/mail/vorlagen.ts:90` | The imprint address comes from the legal configuration or the validated mail configuration. HTTPS is enforced, `maskiere()` protects the `href` attribute, the label is fixed. |
| 7 | `apps/api/src/mail/vorlagen.ts:90` | Same as 6, for the privacy address. |
| 8 | `apps/api/src/mail/vorlagen.ts:92` | The target address is built from the configured HTTP(S) application base and an application path. Address and label are escaped, fonts and colours are constants. |
| 9 | `apps/api/src/mail/vorlagen.ts:94` | The alternative display of the link is text and passes through `maskiere()`; the colour is a constant. |
| 10 | `apps/api/src/mail/vorlagen.ts:97` | The language is `de` or `en`, the dark-mode CSS consists of fixed rules and palette values; the dynamic subject is escaped with `maskiere()`. |
| 11 | `apps/api/src/mail/vorlagen.ts:98` | The body styles use only fixed palette values and the constant font list. |
| 12 | `apps/api/src/mail/vorlagen.ts:99` | The preview text passes through `maskiere()`; colour and the 30 repeated HTML entities are fixed. |
| 13 | `apps/api/src/mail/vorlagen.ts:100` | The table fragment uses only the background colour from the fixed palette. |
| 14 | `apps/api/src/mail/vorlagen.ts:102` | The header row uses fixed palette colours and the constant font list; the visible text is fixed. |
| 15 | `apps/api/src/mail/vorlagen.ts:103` | The table cell uses only fixed colours and the constant font list. |
| 16 | `apps/api/src/mail/vorlagen.ts:104` | The heading is escaped with `maskiere()`; the text colour is a fixed palette value. |
| 17 | `apps/api/src/mail/vorlagen.ts:110` | The table fragment inserts only the constant font list. |
| 18 | `apps/api/src/mail/vorlagen.ts:111` | The dynamic delivery note is fully escaped with `maskiere()`; the colour is fixed. |
| 19 | `apps/api/src/mail/vorlagen.ts:112` | The operator line is output as escaped text; the colour is fixed. |
| 20 | `apps/api/src/mail/vorlagen.ts:113` | `join()` combines only link fragments created locally. Their URLs were checked as HTTPS and escaped for `href`; the link texts are fixed. |
| 22 | `apps/api/src/openapi.ts:271` | Names, position and serialised schemas are inserted as text through `maske()`. The required flag is limited to the fixed texts `yes` and `no`. |
| 23 | `apps/api/src/openapi.ts:273` | Operation, method, path and description pass through `maske()`. The embedded table and body fragments come from the same function and escape their dynamic fields. |
| 24 | `apps/api/src/openapi.ts:275` | The rows are created locally; `maske()` protects the text fields, the required flag is a fixed yes or no. |
| 25 | `apps/api/src/openapi.ts:276` | MIME type and serialised body schema pass through `maske()` and are inserted as text only. |
| 26 | `apps/api/src/openapi.ts:281` | The section heading passes through `maske()`; `join()` combines only details built from escaped fields. |
| 32 | `apps/api/src/rechtsverweise.ts:52` | Operator addresses are checked when the configuration is loaded and tenant addresses when they are saved (`gueltigeHttpsAdresse()`). `maskiere()` protects `href`; link names are fixed literals. |
| 33 | `apps/api/src/rechtsverweise.ts:54` | `join()` combines only anchors created locally, with fixed link texts and escaped HTTPS addresses. |
| 34 | `apps/api/src/rechtsverweise.ts:55` | The block is the locally created navigation element with fixed link texts and escaped HTTPS addresses. It is inserted into a fixed placeholder of static HTML. |
| 56 | `packages/db/src/schutz.ts:26` | `<datenbank>` is a fixed placeholder in an error message about a missing environment variable. The value goes to error output, not to HTML. |

### `javascript.lang.security.audit.unsafe-dynamic-method`

| Alert | Location | Reason |
|---|---|---|
| 21 | `apps/api/src/mail/vorlagen.ts:329` | Callers choose templates by fixed names in application code. The table holds the local template functions. Query values are separate parameters. |
| 37 | `apps/api/src/waehrung/kursdatei.ts:40` | The error helper is only called with fixed error codes from the parser. Values from the rate file are arguments of the message function and do not select the function. |
| 39 | `apps/web/src/i18n/index.tsx:45` | The loader lookup returns only loaders from the fixed list of areas or from registered extension code. The language index is limited to `de` and `en`; stored values are checked before use. |
| 40 | `apps/web/src/i18n/index.tsx:100` | The core loader table has two fixed import functions for `de` and `en`. The stored language accepts exactly these two values from the browser. |
| 41 | `apps/web/src/komponenten/Bewertungsszenarien.tsx:105` | The API creates the finding codes in the scenario calculation from fixed literals. Name and finding parameters are separate text arguments of the local translation function. |
| 42 | `apps/web/src/komponenten/ExitSzenario.tsx:82` | The API sets the holder kind in the waterfall calculation from fixed identifiers. The holder name is only a text argument of the local translation. |
| 43 | `apps/web/src/komponenten/ExitSzenario.tsx:121` | Same as 42 for the owner rows. |
| 44 | `apps/web/src/komponenten/KapitalAbschnitt.tsx:61` | The holder kind is set in server code from fixed identifiers when the capital rows are built. Only the name is free text and goes in as an argument. |
| 45 | `apps/web/src/komponenten/KapitalAbschnitt.tsx:138` | Same as 44. |
| 46 | `apps/web/src/komponenten/MeldeVerwaltung.tsx:152` | The definition checks create the error codes themselves. External field values go only into path and parameters; the translators are in the local dictionary. |
| 47 | `apps/web/src/komponenten/Uebertragungen.tsx:197` | The API builds capital rows with a fixed holder kind. The name is only an argument of the local translator. |
| 49 | `apps/web/src/komponenten/formular.ts:41` | Field names come from the form code. The validators read their own keys from `Object.keys(rules)`. Input data is only passed as arguments. |
| 51 | `apps/web/src/seiten/Buchhaltung.tsx:658` | The settings are mapped from a list with one of four fixed identifiers. The URL selection controls the jump target only. |
| 53 | `apps/web/src/seiten/Meldelauf.tsx:247` | The calls sit in a `switch` with four fixed finding codes. Unknown codes are printed as text; API parameters are only arguments. |
| 54, 55 | `apps/web/src/seiten/Verwaltung.tsx:152` | The tab helper receives keys from the fixed area lists and from registered extensions, which are resolved beforehand. The URL selects the active tab, not the call table. |

### `javascript.lang.security.audit.detect-redos`

| Alert | Location | Reason |
|---|---|---|
| 1, 2 | `apps/api/src/anmeldung/schutz.ts:70` | The expression is anchored at both ends. Hyphens and slashes separate the alphanumeric runs unambiguously, so even an invalid path has no ambiguous split of the repetitions. |
| 27 | `apps/api/src/postfach/google.ts:95` | The pattern is anchored. The single `@` and the dots separate the repetitions, since the neighbouring classes exclude those delimiters. |
| 28 | `apps/api/src/postfach/kontakte.ts:81` | Each repeated class of the anchored domain expression is separated by a dot. The classes do not contain a dot themselves, so repetitions are not ambiguous. |
| 29 | `apps/api/src/postfach/kontakte.ts:88` | The address form separates local part and domain with `@`. The repeated domain segments start with a dot, which the segment class excludes. |
| 38 | `apps/api/src/webhooks/ziel.ts:44` | The lookahead checks at most 253 characters and limits each DNS label separately. Dots separate labels unambiguously and do not occur in the label class. |

### `javascript.lang.security.audit.detect-non-literal-regexp`

| Alert | Location | Reason |
|---|---|---|
| 30 | `apps/api/src/postfach/mime.ts:26` | The helper is local and called only with the fixed names `boundary` and `charset`. The external MIME header is only the text passed to `exec()`. |
| 31 | `apps/api/src/rechte/tabelle.ts:765` | The function translates only routes registered by the core and by loaded extensions. Special characters in literal segments are escaped. The request path is only the searched text. |
| 36 | `apps/api/src/routen/wandlung.ts:14` | The helper is called for both schema fields only with the constant 4. Inputs either pass the finished expression or are rejected. |
| 50 | `apps/web/src/komponenten/navigation.tsx:167` | The path comes from fixed navigation paths or registered extension code. The current browser path is only tested against the expression with `test()`. |

### `javascript.browser.security.raw-html-join`

| Alert | Location | Reason |
|---|---|---|
| 48 | `apps/web/src/komponenten/crm/Massenleiste.tsx:76` | `join()` combines error texts and hands a string to a JSX child position. React renders it as text. |
| 52 | `apps/web/src/seiten/Kontakte.tsx:285` | `join()` returns a string for a JSX `p` element. Unknown error codes are also rendered as text by React. |

### `javascript.jquery.security.audit.prohibit-jquery-html`

| Alert | Location | Reason |
|---|---|---|
| 35 | `apps/api/src/routen/openapi.ts:14` | `c` is the Hono context, not a jQuery object. `c.html()` answers with the documentation built by `erzeugeDocsHtml()`. Dynamic fields pass through `maske()`, and the response forbids scripts with a content security policy. |

### `typescript.react.security.audit.react-dangerouslysetinnerhtml`

| Alert | Location | Reason |
|---|---|---|
| 57 | `packages/ui/src/icons/zeichen.tsx:25` | The symbol modules call the function with fixed SVG literals. Component props go into SVG attributes and do not replace the final `__html` value. |

## Open and fixed after review

| Alert | Rule | Location | State |
|---|---|---|---|
| 58 | `javascript.lang.security.audit.prototype-pollution.prototype-pollution-assignment` | `apps/api/src/routen/quartal.ts:117` (release 0.13.1) | Fixed in release 0.14.0. The alert closes with the analysis of that release. See below. |

Alert 58 flagged assignments of the form `object[key] = value` in the quarter counters. The key was never taken from a request. It came from a fixed mapping of status values and was additionally checked with `key in object`, so a key such as `__proto__` could not be selected, and no exploitable path was found. The code was nevertheless changed after the release so that the counters are accumulated in `Map` objects and written back with `Object.assign` for the existing keys only. The pattern no longer exists in the source. The fix is part of release 0.14.0, and the alert closes with the analysis of that release. Until then it is listed here as reviewed and not exploitable.
