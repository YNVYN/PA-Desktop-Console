# Security policy

## Reporting a vulnerability

Please do not disclose security issues, API keys, passwords, device configuration, or internal network details in a public issue.

Use the repository's **Security** → **Report a vulnerability** flow (GitHub Security Advisories) to report a vulnerability privately. Include the affected version, a concise impact description, and reproduction steps with all credentials redacted.

## Scope

The project handles firewall administrator credentials and configuration. Relevant report areas include:

- credential or API key disclosure outside the intended encrypted store (the optional SSH credential store is encrypted with Electron `safeStorage`; saved commands and local logs are plaintext by design),
- renderer/IPC sandbox or navigation/CSP escapes,
- SSH host-key verification bypasses,
- unintended API file-import/export side effects or missing confirmations,
- configuration mutations that are silently duplicated or lost after a network failure.

Third-party dependencies should be reported to their respective maintainers; the project can update pinned dependency ranges when an advisory is available.

## Secrets in the repository

Do not commit real firewall addresses, API keys, passwords, certificates, or customer configuration. Development and integration tests use environment variables and documentation ranges such as `192.0.2.0/24`.

## Supported versions

Security fixes are provided for the latest released version. The current release line is 0.0.2.

## Handling secrets

- API keys and optional SSH credentials are encrypted with Electron safeStorage where available.
- SSH saved commands, cache files and activity history are stored locally in plaintext under the user data directory; do not store secrets in them.
- Never include real API keys, passwords, device addresses or configuration exports in bug reports.
