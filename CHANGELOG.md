# Changelog

All notable changes to this project are documented here. The project follows [Semantic Versioning](https://semver.org/).

## [0.0.4] - 2026-12-21

### Changed

- Removed the single generic “All Configuration” browser and replaced it with independent native pages for every PAN-OS WebUI configuration menu leaf across Policies, Objects, Network, and Device.
- 132 configuration leaves are mapped: 116 schema-generated dedicated pages, 4 existing polished object pages (Addresses, Address Groups, Application Groups, Service Groups), and 12 operational/status pages explicitly excluded with reasons.
- 204 page scopes cover 14k+ schema nodes; multi-tab WebUI pages (Interfaces, Setup, Routing Profiles, Server Profiles, Security, etc.) expose their subpages as native tabs, with equivalent labels merged into one tab.
- Policy pages target `rulebase.*.rules` directly, including Security + Default Rules; Log Settings target `shared.log-settings.*.match-list` directly; Applications covers app tags, override, and ALG override collections.
- Nested, collapsible WebUI navigation hierarchy in both the native sidebar and Classic style sidebars; the generic All Configuration entry is gone.
- Schema-generated field labels/help and common field keys are shown in Chinese using the official PAN-OS zh_CN language pack; English mode keeps original schema English.
- Pages with incomplete legacy forms (Applications, Services, Tags, EDL, Zones, Virtual Routers, Security, NAT) now use full-field generated forms so every API-supported schema option at those pages is editable.

### Fixed

- English mode no longer leaves Chinese fragments in generated field length/format hints.
- All generated pages load cleanly across a full traversal of 129 navigation items; add/delete/edit saves verified on a real firewall candidate configuration.
- Added unit tests for all 132 page mappings, 204 scopes, XPath construction, and navigation coverage.

## [0.0.3] - 2026-12-21

### Added

- Network proxy configuration (HTTP, HTTPS, SOCKS5) with independent switches for API requests, SSH connections, Web UI, and app updates; optional Basic auth, TLS verification switch, and encrypted password storage.
- GitHub Releases update checker with auto-check toggle (startup and every 6 hours), manual check, automatic MSI download, SHA-256 verification, and "install and restart" confirmation.
- Multi-connection ranged downloader for updates (up to 4 parallel Range requests with automatic single-stream fallback).
- Native sidebar reorganized to match Web UI order and terminology, with collapsible major groups and network subgroups (Interfaces, Zones, Routing).
- Simplified Chinese MSI template with selectable installation directory; portable ZIP uses maximum compression; Electron locales limited to en-US and zh-CN.
- Schema-driven "全部配置" (All Configuration) native page generated from the PAN-OS WebUI schema: 13,856 non-hidden nodes, native forms for objects, arrays, choices/unions, member lists, searches, sensitive-field masking, merge-safe saves, and per-use proxy-aware reads/writes.

### Fixed

- Packaged production builds load the configuration schema through a bundled module instead of a blocked `connect-src` fetch.
- All new page strings have English catalog entries; secret scanning covers schema assets and build scripts.

## [0.0.2] - 2026-12-21

### Added

- Classic style (经典风格): an XML-API-driven native layout modeled on the PAN-OS Web UI header, sidebars, footer, toolbar and panels; the embedded Original Web UI remains available.
- Bilingual Simplified Chinese / English interface with switchers on the login page, Settings, and the Classic style footer; terminology uses the PAN-OS Web UI language pack's official field names.
- API tools for User-ID mappings, dynamic/predefined/custom reports, version information, and file import/export (including asynchronous export jobs).
- All documented config API actions, including `override`, `multi-move`, and `multi-clone`.
- Commit options: force commit and `action=partial` with shared-object, device-and-network, and administrator scopes.
- Extended native pages for applications, application groups, external dynamic lists, zones, Ethernet/loopback/tunnel interfaces, virtual routers, static routes, device settings, and logs.
- Full log type coverage, plus `skip` and `dir` parameters.
- Optional encrypted SSH credential storage and a global saved-commands library managed from Settings.
- GitHub Actions release workflow publishing a Windows MSI and a portable ZIP with SHA-256 checksums for each release.
- New application icon (window, executable, installer, favicon).

### Changed

- SSH page redesigned around a full-page terminal, with direct terminal input, right-click copy/paste menu, and host-key/credential handling.
- In-app descriptions and hints shortened to concise product-style copy.
- GitHub release packaging moved to GitHub Actions; NSIS/local release uploads are no longer used.

### Fixed

- Checkout of SHA-256 object-format repositories in GitHub Actions (uses full ref-based fetch).
- Localization of dynamic activity/validation messages, including titles captured inside templates.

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
