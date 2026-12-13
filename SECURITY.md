# Security policy

## Reporting a vulnerability

Use [GitHub Private Vulnerability Reporting](https://github.com/carraway-app/carraway/security/advisories/new) if the form is available, or email [security@carraway.vc](mailto:security@carraway.vc). Keep vulnerability details out of public issues and pull requests.

Include the affected version or commit, the deployment method and relevant settings, the impact, and enough detail to verify the report using fictional data. Mention any known public disclosure. Remove credentials and personal data from logs, screenshots, and other attachments.

## Supported versions

Security fixes are provided for the latest published version of the core and its container image. Fixes ship in a new release. See the [self-hosting guide](deploy/README.en.md) for update instructions.

## Response and disclosure

Rehlytics aims to acknowledge reports within 48 hours, provide an initial assessment within 1–7 days and fix critical or high-severity issues within 1–7 days according to severity. Medium-severity vulnerabilities in the project's own code are fixed in a published version within 60 days of becoming known to Rehlytics. Low-severity fixes are targeted for upcoming versions. Evidence of active exploitation triggers immediate assessment for reporting under Article 14 of the Cyber Resilience Act, including the 24-hour early warning from awareness where applicable. Disclosure is coordinated with the reporter after correction, with credit on request.

Dependency advisories are assessed against shipped versions. Affected releases, mitigations and the fixed version are recorded with the security update.

Release notes name every publicly known vulnerability that a release fixes and that already had a public identifier such as a CVE or GitHub advisory. Confirmed vulnerabilities in the project's own code are published as GitHub security advisories once a fixed version is available.

## Scope and research guidelines

This policy covers the public Carraway source code, its deployment files, and the container image built from this repository. Report issues specific to third-party services or independently operated instances to the relevant operator.

Test only on systems you own or have explicit permission to assess. Protect other people's data, avoid service disruption, and allow reasonable time for a fix before sharing details publicly. Rehlytics will refrain from pursuing legal action over good-faith research conducted within these guidelines.

## Automated checks

The dependency audit checks the workspace and packaged runtime lockfiles against npm advisories. High and critical findings in production dependencies fail the audit. Other findings are reported as warnings. Any temporary exception records an advisory, package, reason, and UTC expiry in `scripts/ci/abhaengigkeiten-ausnahmen.json`.

The CI scans the files of every push and pull request for leaked credentials with `gitleaks`. A finding fails the run, and a release is not tagged while it fails. Confirmed false positives are listed with a reason in [`.github/gitleaks.toml`](.github/gitleaks.toml).

Semgrep scans JavaScript and TypeScript on `main` and release branches. Its findings appear under **Security → Code scanning** and in the workflow's SARIF artifact. Findings are advisory and reviewed before tagging the release. A finding confirmed as exploitable is fixed according to the timelines above. [Evidence for the OpenSSF Best Practices criteria](docs/security/openssf-evidence.md) lists what the repository shows and where it falls short.
