# Changelog

All notable changes to this project are documented here. The project follows [Semantic Versioning](https://semver.org/).

## [0.0.1] - 2026-12-21

Initial public release.

### Added

- Windows desktop client using the PAN-OS XML API for system information, address/address-group/service/service-group/tag CRUD, security and NAT policy CRUD/ordering, full-candidate commits, activity history, local caching, encrypted API Key storage, and offline cache fallback.
- API Key login mode alongside administrator username/password login.
- Embedded original PAN-OS Web UI mode with a top-bar switch back to the native PA Console layout.
- API workbench covering `get`, `show`, `complete`, `set`, `edit`, `delete`, `move`, `rename`, `clone`, and `op`.
- SSH terminal for the current firewall, including interactive PTY, host-key confirmation, automatic `set cli pager off`, and saved commands with search, editing, and quick send.
- Per-device request timeout and retry settings.
- Network redundancy: retry for reads and idempotent writes, create-result reconciliation after a lost response, commit-job recovery, resilient commit-job polling, automatic reconnect with backoff (without requiring a persisted key), and cached-data fallback while offline.
- CI on Linux and Windows, documentation, GPLv3 license, and demo screenshots.

### Fixed

- Corrected the PA mark crop so the complete logo is visible in the sidebar, dashboard, and application icon.
- Classified a TLS connection reset before handshake as a retryable network error instead of a certificate error.
