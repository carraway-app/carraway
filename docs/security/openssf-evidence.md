# OpenSSF Best Practices (Passing): evidence for open criteria

Status as of 12 December 2026. Release facts are checked against [v0.13.1](https://github.com/carraway-app/carraway/releases/tag/v0.13.1) (commit `8aea1fecdf2644e312156d6992979745abf6da53`). The criteria are listed in the [official catalogue](https://www.bestpractices.dev/en/criteria/0). This page covers the criteria that need more than a link to a file. Criteria that the README, `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, the release list or the repository itself answer directly are not repeated here.

How to read the table:

- **Met** means a public place shows it. Everything under "Evidence" can be opened without signing in to GitHub.
- **Partly** means the evidence covers some of the criterion. The gap is named.
- **Gap** means the criterion is not met today. It is not rephrased as met.
- **Attestation** means a statement by the responsible person is required. The repository cannot prove it.
- **N/A** means the criterion does not apply. The reason is given.

The page describes the state of the published core. It is updated with each release. Statements about earlier releases refer to the release named.

## Repository and history

| Criterion | Status | Evidence or reason |
|---|---|---|
| `repo_track` (changes, authors and dates are tracked) | Met | The repository is a Git repository on GitHub. Each release commit records author and date. Each release has a [pull request](https://github.com/carraway-app/carraway/pulls?q=is%3Apr) that shows the changes against the previous release, for example [#13](https://github.com/carraway-app/carraway/pull/13). Detailed changes inside a release are not part of the public history (see the next row). |
| `repo_interim` (interim versions are available for review between releases) | **Unmet** | The public history holds one commit per release (`Release vX.Y.Z`). The core is developed in a private repository and published as a snapshot with each release (`docs/open-core.md`), so no intermediate states are published. The release branches `release/vX.Y.Z-…` point at the same commits that become the tags. The criterion asks for interim versions and rules out a repository with final releases only. The responsible person has decided to keep the snapshot model and to answer "Unmet" (12 December 2026). |

### What this means for the Passing level

`repo_interim` is a MUST criterion. A project reaches the Passing badge only when every MUST and MUST NOT criterion is met (or not applicable where the catalogue allows that) and every SHOULD criterion is met or unmet with a justification ([rules](https://www.bestpractices.dev/en/criteria_discussion)). With `repo_interim` answered "Unmet", **Carraway does not reach the Passing level** and does not claim it. This stays so for as long as the core is published as one snapshot per release, whatever happens to the other criteria on this page.

## Releases and vulnerability reporting

| Criterion | Status | Evidence or reason |
|---|---|---|
| `release_notes_vulns` (release notes name fixed vulnerabilities that already had a CVE or similar) | N/A today | No security advisory has been published for the project ([advisory list](https://github.com/carraway-app/carraway/security/advisories) is empty) and no release fixed a vulnerability that already had a public identifier. The release notes template asks for links to security advisories under "Highlights", and `SECURITY.md` states that fixed vulnerabilities are listed in the release notes. If a release fixes such a vulnerability, the identifier must appear in its notes. |
| `report_responses` (a majority of bug reports from the last 2 to 12 months are acknowledged) | **Gap (no data)** | The public issue tracker has no issues at all, and the repository was created on 25 November 2026. There is nothing to acknowledge and no history that shows how reports are handled. [Issues](https://github.com/carraway-app/carraway/issues). Mark as met only once reports exist and have been answered, or state the situation in the justification field. |
| `enhancement_responses` (a majority of enhancement requests are answered) | **Gap (no data)** | As above: no issues and no discussions exist yet. |
| `vulnerabilities_fixed_60_days` (no medium or higher vulnerability known for more than 60 days stays unpatched) | Partly | `SECURITY.md` commits to fixing medium-severity vulnerabilities in the project's own code in a published version within 60 days, and targets 1 to 7 days for critical and high ones. No vulnerability report is on record. The dependency audit of 11 December 2026 (workflow run [48874984665](https://github.com/carraway-app/carraway/actions/runs/48874984665)) printed one moderate (medium) advisory for a production dependency: `glob`, [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g), published on 4 December 2026. The audit only fails on high and critical findings, so this one did not block the run. The 60-day window ends on 2 February 2027. The criterion concerns the project's own software, not its dependencies. **Assessment (12 December 2026):** not affected. `glob` is not a direct dependency of any package of the project. The only copy is `glob` 7.2.3, pulled in through `exceljs` 4.4.0, `archiver` 5.3.2 and `archiver-utils`. It is not one of the separately installed runtime modules of the container image; the API bundle may contain it as part of `exceljs`. The flaw sits in the `ignore` handling of `glob` 14, where the `root` or `cwd` path is pasted into a glob string. Version 7.2.3 has no such code path (it joins the root as a path), and the advisory itself only tested 14.0.4. In addition, the only function of `glob` that `archiver-utils` calls (`glob.sync` in `file.js`) is behind `archiver-utils`' own `file` helper, which neither `archiver` nor `zip-stream` uses, and no project code imports `archiver`. There is therefore no reachable use, with or without braces in a path. No audit exception is needed because the audit only blocks high and critical findings. There is no patched 7.x release, and a forced upgrade to 14.0.6 would be a major version change of a package that is not used. The finding stays visible in the audit output as a note, and the assessment is repeated with each release until `archiver` drops the dependency. |
| `vulnerabilities_critical_fixed` (critical vulnerabilities are fixed rapidly) | Met (policy) | [`SECURITY.md`](https://github.com/carraway-app/carraway/blob/v0.13.1/SECURITY.md) targets 1 to 7 days for critical and high severity. No critical vulnerability has been reported to date, so no fix time can be shown. |

## Tests and warnings

| Criterion | Status | Evidence or reason |
|---|---|---|
| `test_policy` (tests are added with major new functionality) | Met | [`CONTRIBUTING.md`](https://github.com/carraway-app/carraway/blob/v0.13.1/CONTRIBUTING.md#commits-and-pull-requests): "Cover new behavior and bug fixes with tests." The public CI runs the whole suite on every pull request and push ([CI workflow](https://github.com/carraway-app/carraway/blob/v0.13.1/.github/workflows/ci.yml)). |
| `tests_are_added` (evidence that the policy is followed) | Met | Release v0.13.1 added 29 test files and changed 73 more, next to 41 added and 239 changed source files. The same holds for v0.12.0 (10 test files added, 61 changed) and v0.11.0 (8 added, 23 changed). Compare the tags in the [release diff](https://github.com/carraway-app/carraway/compare/v0.12.0...v0.13.1). The core has 370 test files for 1034 source files. |
| `tests_documented_added` (the policy is in the instructions for proposals) | Met | Same sentence in `CONTRIBUTING.md`. |
| `test_most` (the suite covers most code, input fields and functions) | **Gap** | No coverage measurement exists in the repository or in the CI. The breadth of the suite is visible, its coverage is not measured. |
| `warnings` (a linter or warning flags are enabled) | Met | ESLint with `typescript-eslint` and the React hooks rules (`eslint.config.mjs`) and TypeScript in `strict` mode with `noUncheckedIndexedAccess` (`tsconfig.base.json`). The CI runs `eslint .` and the type check on every push and pull request. |
| `warnings_fixed` (warnings are fixed) | Met | The lint step of the CI run on the `v0.13.1` commit ([run 48851722766](https://github.com/carraway-app/carraway/actions/runs/48851722766)) prints no problem. The step fails on errors. |
| `warnings_strict` (warnings are as strict as practical) | Partly | Strict TypeScript options are on. The React hook rule `rules-of-hooks` is an error, `react-hooks/exhaustive-deps` is only a warning. Further strictness has not been assessed. |

## Developer knowledge

| Criterion | Status | Evidence or reason |
|---|---|---|
| `know_secure_design` | Attestation | A statement by the responsible person is required: knowledge of the secure design principles listed under the criterion. The repository can only show design decisions, for example [`docs/security/product-security.md`](product-security.md). |
| `know_common_errors` | Attestation | A statement by the responsible person is required: knowledge of common error classes and how to counter them. The static analysis rules and the measures in [`docs/security/product-security.md`](product-security.md) cover injection, cross-site scripting, missing authentication and missing authorisation. |

## Cryptography

Carraway implements no cryptographic algorithms itself. It calls `node:crypto` (OpenSSL) and the Better Auth library. TLS for browsers is handled by the operator's reverse proxy. The measures are described in [`technical-and-organisational-measures.md`](technical-and-organisational-measures.md).

| Criterion | Status | Evidence or reason |
|---|---|---|
| `crypto_published` | Met | Only published algorithms are used: scrypt (password hashes, through Better Auth), AES-256-GCM (stored secrets, `apps/api/src/geheimnis/krypto.ts`), SHA-256 (token and file hashes), HMAC-SHA-1 for one-time passwords per RFC 6238, and age for backups. |
| `crypto_call` | Met | The code calls `node:crypto` and Better Auth. It contains no own implementations of cryptographic primitives. |
| `crypto_floss` | Met | All of the above are free software. |
| `crypto_keylength` | Partly | Stored secrets use 256-bit keys. The key must be exactly 32 bytes (`leseSchluessel` in `krypto.ts`). Hashes are SHA-256. TLS for browsers and outgoing connections is not terminated or configured by Carraway. The operator's reverse proxy determines it, and the guide asks for TLS 1.2 or higher ([self-hosting guide](https://github.com/carraway-app/carraway/blob/v0.13.1/deploy/README.en.md#reverse-proxy-and-tls)). The criterion's requirement that smaller key lengths can be disabled is met through the proxy's TLS configuration and has not been tested here. Outgoing mail can be configured without TLS (`SMTP_TLS=keine`), which is intended for a local mail catcher. |
| `crypto_working` | Met | No broken algorithm is used by default. SHA-1 appears in two places only: the one-time password algorithm required by RFC 6238 for authenticator apps, and non-security identifiers in demonstration data. |
| `crypto_weaknesses` | Partly | HMAC-SHA-1 for one-time passwords is a known interoperability constraint. HMAC does not suffer the collision weakness of plain SHA-1. |
| `crypto_pfs` | Partly | Carraway has no key agreement protocol of its own. Forward secrecy of browser connections depends on the operator's proxy. |
| `crypto_random` | Met | Keys, tokens and nonces come from `randomBytes` or `randomUUID`. `Math.random` appears twice, for sampling when old rows are cleaned up (`apps/api/src/anmeldung/begrenzung.ts`, `apps/api/src/routen/extern.ts`). Neither use is security relevant. |
| `crypto_password_storage` | Met | Password hashing with scrypt, documented in the measures page linked above. |

## Delivery and credentials

| Criterion | Status | Evidence or reason |
|---|---|---|
| `delivery_mitm` | Met | Source, releases and the container image are delivered over HTTPS from GitHub and GHCR. Release images carry signed build provenance and SPDX package lists ([releases](https://github.com/carraway-app/carraway/releases/tag/v0.13.1), verification command in the release notes). |
| `delivery_unsigned` | Met | No hash is fetched over plain HTTP. The repository contains no instruction to do so. The only plain HTTP address in the workflows is a local test registry on the runner (`.github/workflows/image.yml`). |
| `no_leaked_credentials` | Partly | Each export is scanned with `gitleaks` and a block list before it is committed. That step runs on the publishing side and leaves no public record. From the first release that contains this page, the public CI also scans the files of every push and pull request with `gitleaks` ([`ci.yml`](../../.github/workflows/ci.yml), job "Secret scan"): pinned version, archive verified by SHA-256, no token, the run fails on a finding, exceptions with reasons in [`.github/gitleaks.toml`](../../.github/gitleaks.toml) (none at present). v0.13.1 and earlier releases have no public scan record. GitHub secret scanning and push protection are settings of the repository owner and are disabled. Set this to "Met" once a public run of the scan has passed. |

## Static and dynamic analysis

Static analysis: the workflow [Static analysis](https://github.com/carraway-app/carraway/blob/v0.13.1/.github/workflows/sicherheit.yml) runs Semgrep OSS (container image pinned by digest, rules pinned by commit) on the JavaScript and TypeScript code of `apps/` and `packages/`. It runs on every push to `main` and to `release/**`. The run on the `v0.13.1` commit applied 176 rules to 1375 files ([run 48851722653](https://github.com/carraway-app/carraway/actions/runs/48851722653)). Results are uploaded to GitHub code scanning.

| Criterion | Status | Evidence or reason |
|---|---|---|
| `static_analysis` (a static analysis tool is applied to each major release before release) | Met | The workflow runs on the release branch before the tag. The run for the `v0.13.1` candidate is [48847006343](https://github.com/carraway-app/carraway/actions/runs/48847006343). The first run on a release candidate was for v0.10.0. Releases before it were not analysed this way. See the [workflow's run list](https://github.com/carraway-app/carraway/actions/workflows/sicherheit.yml). |
| `static_analysis_common_vulnerabilities` | Met | The rule sets are the `security` directories of the Semgrep rule repository for JavaScript and TypeScript (injection, cross-site scripting, unsafe regular expressions, prototype pollution and similar). |
| `static_analysis_fixed` (medium and higher exploitable findings are fixed in a timely way) | Partly | The code scanning record shows 57 alerts closed as fixed, 56 dismissed as false positives with a written reason for each, and one open alert. **The record is not public**: the code scanning page and API need repository access, which was verified without signing in. Without that access, only the workflow runs are visible. The open alert (number 58, rule `prototype-pollution-assignment`, `apps/api/src/routen/quartal.ts` line 117) was raised on the `v0.13.1` release candidate and was still open after the release. It has since been reviewed and is documented in [`code-scanning-triage.md`](code-scanning-triage.md): not exploitable, and the code was changed so the pattern no longer exists. The alert closes when a release containing the change is analysed. The release review now covers open alerts before the tag. No finding has been confirmed as exploitable. |
| `static_analysis_often` (analysis on every commit or at least daily) | Partly | The analysis runs on each push to `main` and to release branches, that is, for every published commit. It does not run on pull requests from contributors and has no daily schedule. |

Seven Semgrep rules are excluded by exact rule identifier after review (`exclusions` in the workflow). Excluding a rule hides all future findings of that rule. The reasons, and every reviewed false positive with rule, location and reason, are recorded in [`code-scanning-triage.md`](code-scanning-triage.md).

Dynamic analysis:

| Criterion | Status | Evidence or reason |
|---|---|---|
| `dynamic_analysis` | **Gap** | The release candidate is started from the built image and driven through a browser against a fresh database ([CI workflow](https://github.com/carraway-app/carraway/blob/v0.13.1/.github/workflows/ci.yml), artefacts `browser-abnahme-kern-*`). That is functional and accessibility testing. No fuzzer or web application scanner is used. The criterion is only suggested. |
| `dynamic_analysis_unsafe` | N/A | The code is TypeScript. The container base images are the official Node and Alpine images. No project code is written in a memory-unsafe language. |
| `dynamic_analysis_enable_assertions` | **Gap** | No dynamic analysis configuration with extra assertions exists. The test suite uses assertions, but this is not the intent of the criterion. |
| `dynamic_analysis_fixed` | N/A | No dynamic analysis tool is run, so no findings exist. |

## Follow-up list

These items need a decision by the responsible person or a change to the release process. They are not done by this page.

1. **Interim versions (`repo_interim`).** Decided: answer "Unmet". The Passing level is not reached while the core is published as one snapshot per release (see above).
2. **Open static analysis alert 58.** Done in the private repository (reviewed, code changed, recorded in `code-scanning-triage.md`). It stays open on the public record until the next release is analysed. Dismissing it earlier in the public repository is a setting of the repository owner.
3. **Secret scanning.** Done: the public CI has a secret scan step (see `no_leaked_credentials`). It takes effect with the next release. Enabling GitHub secret scanning and push protection in addition stays a setting of the repository owner.
4. **Public triage record.** Done: [`code-scanning-triage.md`](code-scanning-triage.md) lists the seven excluded rules and the reviewed false positives. It is kept up to date in the release review.
5. **Medium advisories.** The assessment of `GHSA-c6wh-w8c3-cv3g` is recorded above (not affected). Done: `SECURITY.md` commits to 60 days for medium findings in the project's own code.
6. **Dynamic analysis.** Add a web application scan or fuzzing step, or leave the suggested criteria unanswered.
7. **Coverage.** Not done. No coverage provider is installed, so measurement needs a new development dependency (for example `@vitest/coverage-v8`), a lockfile change and a coverage run per package. That is neither small nor free of effect on CI time. Add it, or leave `test_most` unanswered.
8. **Attestations.** The responsible person answers `know_secure_design` and `know_common_errors` on the badge form.
9. **Responses to reports.** `report_responses` and `enhancement_responses` can only be answered after the first public reports.
