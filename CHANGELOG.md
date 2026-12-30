# Changelog

## [0.0.13] - 2026-12-30

### Added
- Classic Monitor log pages now support the PAN-OS native query syntax together with a click-driven filter builder (attribute, operator, value, connector, negate). Clicking a table cell or a field in the detailed log view appends the corresponding native expression to the query bar; cells that WebUI can filter are clickable links and fields without a native mapping stay plain text. A new `Fields` menu shows or hides every WebUI field for the active log type (including hidden `*` fields), persists the choice per log type and keeps the last field selected.
- Tools now includes a shared `Quick Actions` page in both native and classic styles. It edits management-interface IPv4/IPv6 settings, timezone, system default locale, primary/secondary DNS and primary/secondary NTP; lists all six WebUI update schedules; and checks, downloads and installs Applications and Threats and Antivirus content. The two-library flow always processes Applications and Threats first, detects an empty antivirus package, installs base content, checks antivirus again and only then installs the latest antivirus package.
- Content update progress is held in an application-level run store instead of the page component. Leaving Quick Actions does not stop a check, download or install job; returning shows the live or completed step list, job detail and a sticky status banner at the top of the page. Selection is also retained. Device switching, adding/removing devices and logout are blocked while a content update is running, and finished progress is cleared when the device context changes.
- Device system settings now expose the PAN-OS `locale` value end to end (types, IPC allowlist, read/write validation and the legacy settings page), with the WebUI locale choices `en`, `ja`, `es`, `fr`, `zh_CN`, `zh_TW` and `ko`.
- Objects/Policies bulk import now uses CSV in both classic and native modes. The CSV header must include `name`; other columns are XML field paths, member arrays use `;`-separated values, arrays of entries use `[n]` indexes with `@name` for nested names, and `yes` selects empty branches. The importer validates columns and conflicting branches against the local schema, writes entries additively to the candidate configuration, rejects existing names, reports partial failures, and generates page/scope-specific CSV examples. Legacy XML input remains accepted as an undocumented fallback.
- Native Objects/Policies pages now expose `批量导入` and `CSV 示例` directly in the native page header; classic pages provide the same actions in their bottom action bar.
- Classic Monitor now provides the WebUI log menu group with 14 XML-API-supported log types (Traffic, Threat, URL Filtering, WildFire Submissions, Data Filtering, HIP Match, GlobalProtect, IP Tag, User-ID, Decryption, Tunnel Inspection, Configuration, System, Authentication), WebUI-style per-type columns, pagination, and a leftmost details icon that opens a detailed log view. `tunnel` was added to the log query types. Alerts and Unified are not exposed because the public PAN-OS XML API rejects those log types; the WebUI uses private endpoints for them.
- Device > Setup Management cards now use one explicit WebUI-aligned card/field mapping in both native and classic modes. General Settings no longer duplicates Management Interface, update-schedule, AutoFocus, policy, logging or authentication fields; the 13 WebUI Management cards are shown in order, including Cloud Logging.
- Device > Setup > Interfaces now lists the management interface as a clickable line in both native and classic modes. Clicking it opens a native drawer or classic dialog to edit speed/duplex, MTU, IPv4 static/DHCP-client settings, IPv6, permitted IP addresses and enabled management services while preserving unknown XML.

### Changed
- Quick Actions' update schedules use a compact three-column tile grid rather than full-width rows; each tile opens the existing per-type schedule editor.
- The Tools menus in both UI styles list Quick Actions, and the native route titles include it.
- Installing content updates shows an explicit warning that PAN-OS may automatically commit pending candidate configuration changes. Check timeouts and failures are reported in place instead of being treated as success.
- Native page headers can receive global actions through a context; native bulk import uses this to keep Objects/Policies page headers consistent without page-by-page wiring.
- Classic Monitor replaces the single native-style log query screen with WebUI-style log pages and a collapsible `日志` group. The non-log Monitor sections remain out of scope.
- Setup's shared scope builder (`deviceSetupScopes.ts`) now owns Management card composition and non-Management Setup tabs for both rendering modes.

### Verified
- Classic Monitor filter builder, click-to-filter, detail-field filtering and field show/hide were exercised in Electron against `.92` system logs (native PAN-OS syntax accepted by the device).
- Quick Actions reads were exercised against `.92` (installed content and antivirus, six schedules) and `.94` (empty antivirus state, AV-only selection blocked until Applications and Threats is selected). Verification was read-only; content install/download commands and candidate-config saves were not executed to avoid auto-commit and large downloads.
- The background run store's in-flight progress, two-phase plan order, job parsing and failure state are covered by unit tests; the full application run still requires device/network access and was not triggered in automated tests.
- PAN-OS `show rule-hit-count` and `clear rule-hit-count` work for security and NAT rule bases (verified on `.92` and `.94`, including non-zero NAT hit counts), so the existing policy hit-count columns and actions remain unchanged.

## [0.0.12] - 2026-12-29

### Added
- Native mode now renders every one of the 117 WebUI-mapped configuration pages with its own native React page built from the native `components/ui` controls. The native route table no longer imports any Classic component or `NativeClassicWebUiPage`; unknown page ids show a native “page unavailable” notice instead of falling back to the classic WebUI renderer. The rewrite preserves each page’s config paths, validations, candidate-config writes and unknown XML fields.
- Update Schedule editors (classic and native) now mirror the real PAN-OS WebUI per-content-type options: Antivirus/GlobalProtect hourly-daily-weekly, Applications and Threats every-30-minutes through weekly, WF-Private every-5-minutes through hourly, and WildFire real-time/every-minute/every-15/30-minutes/hourly; thresholds, new App-ID threshold, Disable new apps and action choices follow the WebUI and are verified against `.94`.
- Service Route Configuration (classic and native Setup) now mirrors the WebUI dialog: Use Management Interface for all / Customize, IPv4 / IPv6 / Destination grids, the 31 WebUI service IDs, Set Selected Service Routes source editor, interface suggestions and management-address auto-fill. Saves preserve unknown service/destination entries and can be tested on `.94` with full restore.
- Device > Licenses is available from the Device menu and provides a read-only license table fetched with `request license info`; activation, deactivation and retrieval remain in the original Web UI.
- Classic mode's device chip now opens a saved-device switcher with switch, add-device and logout actions while remaining in classic style.
- Classic Objects/Policies pages expose `批量导入` and `文本示例` in their bottom action bar. The bulk importer accepts one or more `<entry>` XML entries, supports pages with multiple scopes, writes entries to the candidate configuration via `set`, rejects existing names, and reports partial failures. Examples are page/scope-specific and list required and optional fields with copy support.
- Device > Dynamic Updates `立即检查` now sends the device's content-update check request and displays returned versions or the actual device/network error. Long-running check requests use a bounded 90-second timeout. The page's `更新调度` action opens a dedicated graphical schedule editor instead of relying on the removed generic Schema/Scope page.

### Changed
- Native navigation no longer has a classic fallback layer: Dynamic Updates now opens a native grouped content grid with native per-type Update Schedule dialogs, and Device Setup opens a native tabbed page with a native Service Route Configuration dialog. Native and classic modes share the same WebUI-aligned update-schedule/service-route metadata and XML preservation behavior.
- Native sidebar direct items under every group (including Dashboard, Monitor, Policies, Tools and PA Desktop Console) are indented one level below the group title; first-level directories and their children continue to step inward.
- Classic mode's top-right device chip is now clickable and lists all saved firewalls for switching.

### Fixed
- Classic Objects/Policies pages without a `CwActionBar` now receive a fallback bottom bar so bulk import and text-example actions are available on every one of the 47 pages.
- Native mode no longer falls back to the generic Schema/Scope editor for objects, policies, network, and device configuration pages.

## [0.0.11] - 2026-12-29

### Added
- Original Web UI top bar now shows a “保存加密 Web UI 账号密码” checkbox. When checked, credentials submitted on the device login form are encrypted by the main process after successful navigation and auto-filled next time; when unchecked, credentials are not written.
- New dedicated classic pages replace schema-generic pages for VLAN, Virtual Wires, LLDP, network QoS, GlobalProtect MDM and Clientless Apps.
- Setup gear edit dialogs now use a dedicated WebUI-style field editor (text, enum, boolean, sensitive, nested sequence/array fields) instead of WebUiScopeEditor/ConfigSchemaPage; all classic dedicated pages are now free of generic Schema/Scope editor references. The unmapped-route fallback no longer renders a schema editor.
- Device Setup card view now matches the WebUI dashboard style: gray card headers, read-only field labels/values, blue boolean indicators, card-specific layouts, and gear buttons that open edit dialogs. Inline schema forms below the card grid were removed.
- Removed visible Schema/Scope fallback editors from Applications extra scopes, Routing Filters, Secure Web Gateway, Routing Timer Profiles, Admin Roles, Authentication Profile, High Availability, User Identification, Master Key, Dynamic Updates, HIP Objects and Devices, replacing them with dedicated WebUI-style fields, trees, tables and dialogs.
- Deep detail alignment for remaining Objects pages: HIP Objects (10 WebUI tabs), Custom Spyware/Vulnerability signature dialogs, Decryption Profile SSL/SSH sections, Device Object dialog, and dedicated Path Quality/SaaS Quality/Traffic Distribution/Error Correction profile dialogs.
- Deep detail alignment for Device misc pages: Data Redistribution Agents/Collector/Include-Exclude grids, VM Information Source list/detail, Log Settings stacked sections, Master Key status card, and IoT DHCP log ingestion.
- Device Setup Services now owns update server, DNS, proxy and NTP settings; Services Features owns Service Route; Operations follows Configuration Management / Device Operations / Miscellaneous with WebUI-style link actions.
- Deep detail alignment for Virtual Router: inner WebUI tabs for Router Settings/ECMP, Static Routes IPv4/IPv6, Redistribution IPv4/IPv6, RIP, OSPF, OSPFv3, BGP (General/Advanced/Peer Group/Import/Export/Aggregate/Redist Rules) and Multicast.
- Deep detail alignment for HA, Authentication Profile and User Identification cards/tabs; Secure Web Gateway now defaults to a proxy enablement card with gear dialog and shows only enabled proxy subviews; GlobalProtect Portal Clientless VPN Applications/Crypto/Proxy and Satellite grids are now modeled and editable.
- Classic coverage documentation refreshed to 120 dedicated pages and zero generic config pages; README and release notes updated for 0.0.11.
- Remaining 34 schema-generic pages now have dedicated classic pages/routes, covering URL Filtering, DoS/GTP/SCTP security profiles, routing filters, proxy, clientless app groups, GP IPSec crypto, zone protection, QoS profile, SD-WAN interface profile, high availability, administrators, admin roles, authentication profile, user identification, local users, IoT DHCP log ingestion, data redistribution, VM info sources, log settings, SAML IdP, MFA, scheduled log export, master key, devices, HIP objects, custom spyware/vulnerability, decryption profile and the four SD-WAN profiles.
- Classic mode now routes all 120 WebUI-mapped pages to dedicated classic pages or existing route interceptors; no mapped config page falls back to the generic schema page.
- New dedicated classic pages for SCEP, SSL Decryption Exclusion, SSH Service Profile and Response Pages.
- New dedicated classic pages for Applications, Application Filters, Antivirus, Anti-Spyware and Vulnerability Protection, with WebUI-style list columns, action bars, search/selection, and detail dialogs/tabs.

### Fixed
- Classic mode's top-right wrench dropdown no longer closes when the pointer moves from the wrench toward a menu item; it now closes on selection, outside click, Escape or route change.
- Native mode sidebar hierarchy now indents first-level directory titles and every nested item one level deeper, so parent groups, directories and child items are visually distinct.
- Original Web UI loading state no longer stays on top of a loaded page: the top-bar spinner follows main-frame navigation and document readiness, restores the real state when re-entering Web UI, and ignores subframe/background loading noise.
- Login and Settings copy now explains that Web UI credentials are saved only when the option is checked and that the checkbox is also available in the original Web UI top bar.

## [0.0.10] - 2026-12-28

### Added
- Original Web UI now reuses a persistent per-device Chromium cache and can auto-fill saved Web UI usernames and passwords on the device login page. Saved Web UI credentials are encrypted with Electron safeStorage (DPAPI on Windows) and can be cleared from Settings or the login option.

### Changed
- Native mode sidebar has a one-click Collapse All control for all expanded navigation groups and subgroups.
- Classic list pages keep their bottom action bar pinned to the bottom while preserving each page's own action set.
- Device > Setup > Interfaces now shows the read-only management interface status grid instead of reusing Network > Interfaces.
- Device > Dynamic Updates now presents the WebUI-style grouped content grid with Check Now, Upload and Install From File actions; Update Schedule opens from each group.
- Wide classic tables such as the GlobalProtect Agent client-configuration grid now preserve a readable minimum width and scroll horizontally instead of squeezing columns.
- Classic Virtual Routers list now matches the WebUI columns (interfaces, configuration, RIP/OSPF/OSPFv3/BGP/Multicast, runtime stats) and action bar; removed the stray toolbar refresh button.
- Classic schema-backed forms now flow as a single column instead of squeezing four field columns into one row; Device Setup Management defaults to the compact two-column card view.
- Classic Interfaces edit now uses the WebUI tab structure (Config, IPv4, IPv6, SD-WAN, Advanced) and exposes Netflow, Link State, interface management profile, LLDP, TCP MSS and SD-WAN link fields.
- Classic GlobalProtect portal Agent tab now uses the WebUI Configs / Trusted Root CA grids, Accept/Delete/Clone/Move toolbar, override-key confirmation, and a six-tab Configs detail dialog; gateway Agent keeps the seven WebUI sub-tabs.
- Classic Certificates now reads predefined device certificates, has Device Certificates / Default Trusted Certificate Authorities tabs, WebUI columns and actions, certificate details, and Generate/Import/Revoke/Renew detail flows.
- Classic Security Policy list restores the WebUI selection checkbox column while keeping default rules non-selectable.
- Classic Interfaces detail now loads profile choices (Netflow, interface management, LLDP, SD-WAN) and exposes ARP entries and NDP Proxy in the Advanced tab; the default toolbar matches Add Subinterface / Add Aggregate Group / Delete / PDF-CSV.
- Device > Setup > Management now uses the real WebUI's 12-card two-column dashboard (General, Device Certificate, Authentication, Policy Rulebase, Logging/Reporting, SSH Management Profile, Accounting Server, Panorama, Secure Communication, Banners/Messages, Password Complexity, PAN-OS Edge Service); Service Route moved to Services and card edit affordance is gear-only.
- Security Policy detail labels/order now follow the WebUI (General, Source, Destination, Application, Service/URL Category, Actions), with WebUI-ordered action bar including disabled Override/Revert entries and Audit Comment Archive help entry.
- Classic Addresses, Address Groups, Services, Service Groups and Dynamic User Groups now use the WebUI-style tag multi-select combobox in their detail dialogs instead of flat checkbox lists.
- GlobalProtect Portal/Gateway non-Agent tabs now follow the WebUI details: Portal Authentication moves Certificate Profile after client authentication, Portal Data Collection exposes Registry Key/Value columns, Clientless VPN gains General/Applications/Crypto Settings/Proxy/Advanced Settings tabs, and Satellite labels are aligned.
- Virtual Router detail now uses WebUI vertical tabs: Router Settings, Static Routes, Redistribution Profile, RIP, OSPF, OSPFv3, BGP and Multicast.
- Classic DHCP now uses Unlimited/Timeout lease modes and side-by-side IP Pools / Reserved grids; DNS Proxy uses the WebUI two-column header and Static Entries tab; Zones uses the WebUI Log Setting label and hides fields absent in the reference UI while preserving serialization.
- Classic QoS and PBF General tabs now match WebUI field order with tag combobox, Group Rules By Tag, Audit Comment and Archive; QoS/PBF use a WebUI Move menu (Top/Up/Down/Bottom).
- Device Setup now exposes the WebUI top tabs including DLP; non-Management tabs use WebUI card names (Operations, Services, Telemetry, Content-ID, WildFire, Session, HSM, ACE, DLP) and Operations uses Configuration Management / Device Operations / Miscellaneous cards.
- Remaining classic policy details aligned: Decryption, Application Override, Authentication Enforcement, DoS, SD-WAN and Tunnel Inspection gain WebUI General field order, tag combobox, group tag/audit comment, moved Disable-this-rule field, and aligned options/protocol/method labels.
- Remaining object details aligned: Application Group search/count, Log Forwarding search/selection toolbar, EDL certificate profile dropdown; Regions, Schedules, HIP Profiles and Security Profile Groups were checked against references.
- Device certificate-profile, SSL/TLS profile, OCSP responder, Local User Group and Authentication Sequence detail dialogs aligned with WebUI fields/tables/toolbars; Password Profile was verified.

## [0.0.9] - 2026-12-27

### Added
- Classic mode gains dedicated IKE Crypto and IPSec Crypto pages using the real WebUI list columns and dialog structure: ordered multi-value lists with Add/Delete/Move Up/Move Down, Timer fields, ESP/AH mode switching, and the real names/layout for the profile lists.

### Changed
- GlobalProtect gateway Client Settings source regions now use a tag-select dropdown.
- Security and NAT policy object suggestions now include address groups, service groups, application groups, shared objects, local users, HIP objects and custom URL categories where applicable.
- Setup compact view now groups multiple internal scopes into one card per portlet.
- Operations now links to SNMP Setup and selects the SNMP scope in Device Setup.
- Security rules now expose GTP source IMSI/IMEI/network-slice fields and GTP profile selection only when device GTP is enabled, preserving hidden values on save.
- Setup now includes a read-only Device Certificate status portlet.
- Setup now splits Logging Settings into its own portlet, restores the Logging Service title, and labels leftover management fields as Other Management Settings.
- DNS Proxy rule and static-entry grids keep their headers when empty.
- Setup now splits Authentication Settings into separate scopes for system auth profiles and management auth/API settings.
- Setup now splits Policy Rulebase Settings into its own portlet.
- Device Operations now includes a Device History dialog backed by the device upgrade history.
- Setup Management now splits Management Interface out of General Settings as its own portlet.
- DNS Proxy Listening Interfaces now uses a tag-select dropdown.
- Security profile-setting options now merge vsys and shared profiles/groups.
- Security policy Profile Setting can now be edited as a profile group or per-profile selection.
- Zones now preserve and edit the Pre-NAT user-info setting.
- Zone Protection Profile now selects from device-level zone-protection profiles.
- Zone Log Forwarding now uses the shared-profile selector.
- Authentication, Decryption and DoS policy Log Forwarding now use shared-profile selects.
- Setup's all-sections view now merges General Settings and Secure Communication portlets and hides duplicated child objects.
- Setup's all-sections view now hides the duplicate inner scope title.
- Device Operations now includes Reboot Device and Shutdown Device actions with explicit confirmation.
- Device Setup leaf fields now use inline labels at every nesting depth.
- GlobalProtect portal and gateway Log Forwarding now select from shared log forwarding profiles.
- Security policy Log Forwarding now selects from shared log forwarding profiles.
- Device Operations now includes Revert to Last Saved Configuration.
- Device Setup now renders boolean fields as checkboxes across all scopes.
- Device Setup now exposes all root-level leaf fields and uses left-label/right-control layout across its scopes.
- General Settings and Management Interface now place direct leaf labels beside their controls like the WebUI.
- General Settings boolean rows now align the label and checkbox on one line.
- General Settings boolean fields now render as checkboxes with schema defaults.
- Device Setup no longer duplicates child scopes inside General Settings and removes separately scoped children from the system/general forms.
- Device Setup Management section titles now follow the real WebUI portlet names.
- Classic Security and NAT policy dialogs now enforce the device audit comment requirement and regular expression.
- Classic DHCP Server Options now use a two-column layout with standard options on the left and custom options on the right.
- Classic DNS Proxy inheritance source is now an interface selector.
- GP portal Client Configurations and satellite configs now use token inputs for third-party VPN clients and satellite device serials.
- GP gateway Client Settings now use token inputs for DNS servers, DNS suffixes, and IP pools.
- Classic DHCP Servers now provide View Allocation for active IP leases.
- Added unit coverage for parsing DHCP allocation lease responses.
- Classic Security rules now edit QoS marking (IP DSCP or IP precedence).
- Classic GP source-user tag inputs now remove Any when another user is added, matching native behavior.
- GP portal Client Configurations and GP gateway remote-user tunnel configs now use multi-value selectors for client OS, with Any exclusivity.
- GP portal Client Configurations and satellite configs, plus GP gateway remote-user tunnel configs, now use token inputs for source users.
- Classic Security rules now edit log at session start/end, ICMP unreachable, and server response inspection options.
- Classic Security and NAT rule editors now read and write the entry `audit-comment` attribute.
- GP gateway Client Settings Source Address now loads valid region candidates and validates them before save.
- GP gateway Client Settings Source Address now uses multi-value tag inputs for regions and IP addresses in both native and classic views.
- Classic Security and NAT Policies now support Move All Rules in Group before/after a selected target rule.
- Classic Security and NAT Policies now support Clone All Rules in Group, generating unique copy names and a target group.
- GP portal Client Configurations now edit the machine-account-exists-with-serialno yes/no option.
- GP portal Client Configurations now edit GP App Config key/value entries.
- GP portal Client Configurations now edit HIP exclusion categories with vendors and products.
- GP portal Client Configurations now edit HIP custom checks (Windows registry keys/values, macOS plists/keys, and Windows/macOS/Linux process lists).
- Device Setup Management now opens all 15 sections by default in a two-column layout, with a compact card view toggle.
- GP portal Client Configurations now edit HIP Collection (collect HIP data, max wait time, certificate profile) while preserving HIP custom checks and exclusions.
- Classic NAT Policies now have a Group menu to change the group of all rules in a group or delete all NAT rules in a group.
- Classic Security Policies now have a Group menu to change the group of all rules in a group or delete all rules in a group, with confirmation and validation.
- GP portal Client Configurations now select an existing GlobalProtect custom welcome page for Agent UI; unavailable pages are rejected.
- GP portal Client Configurations now edit Custom Checks (Windows registry keys/values and macOS plists/keys); client-config action buttons now wrap in a scrollable action column.
- GP portal Client Configurations now edit Agent UI passcode, uninstall password, override timeout, and max overrides; welcome page stays preserved.
- GP portal Client Configurations now edit Authentication Override (cookie generation/acceptance, lifetime, certificate).
- GP portal Client Configurations now edit Internal/External Gateways and discovery cutoff, with horizontal scrolling for the wide table.
- Device Setup Operations now supports Import Configuration by file picker, with confirmation and refresh after import.
- GP portal Client Configurations now edit IPv6 Internal Host Detection, MDM Address/Port, and Third-Party VPN Clients.
- GP portal Client Configurations now edit Client Certificate (Local/SCEP).
- GP portal Client Configurations now edit Internal Host Detection IPv4 address and hostname.
- Device Setup Operations now supports Load Named Configuration with confirmation and refresh after loading.
- Device Setup Operations now supports Save Named Configuration with a name-validation dialog; named snapshots can be cleaned from the CLI/system.
- GP portal Client Configurations now edit OS and Refresh Config while preserving other advanced fields.
- GP gateway Network Services now uses an interface dropdown for Inheritance Source; Video Traffic Applications now uses a tag input.
- NAT policy now includes Test Policy Match using the nat-policy-match op; security Test Policy Match now prefills/requires source and destination zones.
- Security policy now includes Test Policy Match with a traffic criteria dialog that calls the pan-OS security-policy-match op and displays the matched rule.
- Security rule list now includes an APPS SEEN column using policy-app-details by rule UUID; rules with no app traffic show —.
- Device Setup Operations now exports candidate and running configuration XML to local files; Electron handles anchor downloads by saving to Downloads with unique names.
- Security and NAT rule lists now show HIT COUNT, LAST HIT, and FIRST HIT columns from rule-hit-count; documentation records that PAN-OS XML API rejects audit-comment.
- DHCP Server list OPTIONS cells now open the server Options tab; DNS Proxy dialog now starts with Enable / Listening Interfaces.
- GlobalProtect Gateway Client Settings now supports Split Tunneling Include/Exclude Applications and Include/Exclude Domains; existing domain ports are preserved on readback.
- GlobalProtect Portal Generate Ticket was verified end-to-end on a committed portal with SSL/TLS and client authentication; the dialog now states those prerequisites.
- GlobalProtect Gateway Client Settings now also supports Source Address (region/IP), Retrieve Framed IP Address, Authentication Server IP Pool, and Split Tunneling access/exclude routes.
- GlobalProtect Gateway Client Settings now supports Authentication Override: Generate Cookie, Accept Cookie, Cookie Lifetime, and cookie encryption/decryption certificate, in both native and classic editors.
- Device Setup Operations now supports Save Candidate Configuration in addition to revert and commit-page navigation.
- Security/NAT now expose Reset Rule Hit Counter with Reset All / Reset Selected actions, clearing runtime hit statistics without changing configuration.
- Device Setup now includes an Operations top-level tab with configuration-management actions, software/content versions, and device information.
- Device Setup now includes an Interfaces top-level tab reusing the classic interface page, matching the real Setup tab ordering between Services and Telemetry.
- Device Setup Management now presents its 15 scopes as a two-column section-card portal instead of a single horizontal tab strip; the selected section still opens the shared scope editor.
- Security/NAT now include a Default View menu with Default View, Rulebase by Tags, and Rulebase by Groups; CwGrid can render group header rows.
- GlobalProtect Portal now lists interface IP addresses in the Local IP selector and adds a Generate Ticket dialog; the ticket op requires a committed portal and vsys context.
- Classic GlobalProtect Portal Data Collection now supports Mac plist and Windows registry custom checks with add/remove rows, XML save and read-back.
- Security/NAT Tag Browser now lists rule tags with counts (including none), and clicking a tag filters the rule list.
- Policy Optimizer Rule Usage entries can now filter the current security/NAT list by unused, unused in 30 days, or unused in 90 days, with a clearable filter banner.
- Security and NAT now support Highlight Unused Rules, loading live rule hit counts and greying out rules with no hits.
- Security and NAT bottom action bars now use a real Move menu with Top/Up/Down/Bottom, replacing separate Move Up and Move Down buttons.
- Classic Security/NAT pages now show a Policy Optimizer sidebar with live policy usage counts from the device, including Rule Usage categories and security optimization counts.
- GlobalProtect gateway Tunnel Settings now includes Confirm Group Password validation; Satellite adds a Tunnel Configuration checkbox that selects or clears the satellite tunnel.
- Security and NAT rule dialogs now use a dropdown multi-select Tags control matching the real WebUI, while retaining search and custom-tag entry.
- Classic GlobalProtect Portal now implements Portal Data Collection's Certificate Profile selector and preserves existing custom checks, replacing the last placeholder tab.
- Classic GlobalProtect Gateway Agent now exposes Network Services (inheritance source, DNS/WINS, DNS suffixes) and Video Traffic (exclude video traffic and applications), with matching network-binding read/save and validation.
- Classic GlobalProtect Gateway Satellite now uses the real Tunnel Settings / Network Settings / Route Filter sub-tabs, and Satellite Tunnel moved out of Agent Tunnel Settings into Satellite.
- Classic GlobalProtect Gateway Agent now mirrors the real seven sub-tabs (Tunnel Settings, Client Settings, Client IP Pool, Network Services, Connection Settings, Video Traffic, HIP Notification); Tunnel Settings keeps fields visible and disabled when tunnel mode is off.
- Classic DHCP now mirrors the real Server/Relay columns, 700px/400px dialogs and Server Lease/Options tabs, with a multiline Options cell and PDF/CSV export.
- Classic DNS Proxy now matches the real 800×500 dialog with DNS Proxy Rules / Static DNS Entries / Advanced tabs, and its list uses the real Primary/Secondary DNS, DNS Server Profile, Cache Enabled and Static DNS Count columns.
- Classic Device Setup now uses the real top-level groups (Management, Services, Telemetry, Content-ID, WildFire, Session, HSM, ACE) with a scrollable second-level scope tab bar, sharing the grouping rules with native mode.
- Classic Security and NAT align closer to the real WebUI: Security default rules use the pale-yellow default styling, are non-selectable, show a default-rule gear and `none` tags; the Security General tab gains the Description textarea, Group Rules By Tag, and `universal (default)` labeling. NAT keeps the real row-number column with its blank header, removes the extra HA/Disabled form fields while preserving their data, and uses the real General field order. Security/NAT/Interfaces/crypto lists now hide the checkbox column where the real WebUI has none and select rows by click.
- Classic Interfaces now merges PA-VM Ethernet default rows from the completion API (1/1–1/24), populates Management Profile, Link State, dynamic IP modes, Virtual Router, Tag, VLAN/Virtual-Wire, Security Zone, SD-WAN profile and Upstream NAT, and attaches interface-type icons. Empty rows can be opened to create the interface.

## [0.0.8] - 2026-12-24

### Changed
- Windows auto-update now uses the conventional `electron-builder` NSIS target plus `electron-updater`. The main release contains the NSIS installer, `latest.yml` and `.blockmap`; checking, downloading, verification and `quitAndInstall` run through electron-updater's tested NSIS flow.
- MSI remains available as a manual-download installer, published separately as a pre-release (`manual-v<version>`) so the broken 0.0.6/0.0.7 update selector cannot pick it. MSI and portable builds can check for a newer version but do not perform in-app download/install.
- The MSI directory browser now uses a native Windows `IFileOpenDialog` folder picker instead of WiX `BrowseDlg`, avoiding the long unresponsive delay while Windows enumerates volumes/network drives. All UI events keep explicit conditions to avoid 2819.

### Upgrade notes
- Users on 0.0.6 or 0.0.7 must install 0.0.8 manually once. The installed old updater cannot be fixed remotely.
- NSIS installs auto-update from 0.0.8 onward and preserve the selected installation directory through the NSIS `InstallLocation` registry entry.

## [0.0.7] - 2026-12-24

### Added
- PAN-OS version compatibility: read the logged-in firewall's `sw-version` and hide completed configuration features that are unavailable on the detected release. Supports 10.1, 11.1, 12.1 and 12.2; current gates cover IPSec transport mode (11.0+), per-rule Persistent DIPP (11.1.1+) and transport-mode Proxy IDs (11.1.5+).
- Version-gated controls are hidden in both native and classic pages; existing values are preserved with an in-place explanation, and an out-of-range PAN-OS version is noted in the device header.
- Native and classic graphical configuration pages expanded across Policies, Objects, Network and Device, including Security/NAT deep options, Policy Based Forwarding, SD-WAN, Authentication, DoS Protection, Tunnel Inspection, Application Override, Interfaces, Zones, DHCP, DNS Proxy, IPSec/IKE, GlobalProtect portal/gateway, Certificates/Certificate Profiles, OCSP Responders and SSL/TLS Service Profiles.
- Virtual Routers gained shared native/classic editing for ECMP and administrative distances, RIP, redistribution profiles, OSPF/OSPFv3, Multicast (including interface groups, candidate RPs, group permissions and PIM) and BGP (peers, redistribution, aggregation and import/export policies).
- Added per-page option research reports under `docs/option-research/` and the PAN-OS version compatibility matrix.

### Fixed
- MSI metadata for preserving the installation directory (`APPLICATIONFOLDER` in `SecureCustomProperties`) was added in 0.0.7. The MSI in-app launch path remained unreliable under UAC and is superseded by the NSIS + electron-updater flow in 0.0.8.
- Fixed classic-mode modal stacking so security-policy confirmation dialogs are no longer hidden behind configuration dialogs.
- Unified configuration write feedback (candidate change / local record / refresh), tag colors and editing, and multi-level navigation, icons, current-location breadcrumbs and return paths.


## [0.0.6] - 2026-12-23

### Added
- Tailored graphical WebUI configuration pages replacing generic entry lists/forms for high-frequency objects:
  - Interfaces: type tabs (Ethernet / Aggregate Ethernet / VLAN / Loopback / Tunnel / SD-WAN), slots or IDs with automatic interface names (`ethernet1/N`, `aeN`, `vlan.ID`, `loopback.N`, `tunnel.N`, `sdwan.N`), mode cards, IPv4 address rows, MTU and comment validation, and copy to the next free slot.
  - Zones: type cards (Layer3 / Layer2 / Virtual Wire / Tap), type-filtered interface member checkboxes, user/device identification toggles.
  - Virtual Routers: routing interface members, inline static-route table, quick add row with automatic `route-N` names, header/space validation, bulk paste import (comma/tab/space separated, per-line errors), copy, and preservation of advanced fields.
  - Security: Security Policies tab with the dedicated ordered rule table and rule form; Default Rules tab with the two built-in rules, editable action/logging/ICMP options and no add/delete.
  - File Blocking and WildFire Analysis profiles: quick rule add, application/file-type multi-select, direction and action/analysis selects, validated file-type keywords.
  - Security Profile Groups: bundle existing profiles across nine profile types, disabled types when no profile exists, copy.
  - IPSec Tunnels: tunnel/transport mode cards, tunnel interface/IKE gateway/IPSec crypto profile selectors, anti-replay window, TOS copy, GRE encapsulation, tunnel monitoring with destination IP and monitor profile, edit and copy.
  - GlobalProtect Gateways: local interface/IP family/optional local IP, SSL/TLS service profile selection, certificate profile, optional remote user tunnel, client authentication entry cards, remote user tunnel configurations (source user, OS, DNS servers/suffixes, IP pool, no direct local network access), copy, and preservation of advanced fields (roles, security restrictions, DHCP, HIP notifications, satellite tunnel).
  - GlobalProtect gateway remote-user-tunnel bindings: clarified that `remote-user-tunnel` references a tunnel interface only when a binding exists under `network/tunnel/global-protect-gateway`; the gateway page now automatically creates/updates a binding (name = gateway name, tunnel interface + gateway local interface) when saving with a remote user tunnel selected and no existing binding uses that tunnel.
  - GlobalProtect Portals: local interface/IP family/optional local IP, SSL/TLS service profile selection, certificate profile, client authentication entries (including use default browser), portal page selection restricted to factory-default or existing custom response pages, TLS successful/failed handshake logging, copy, and preservation of client configuration/clientless VPN/satellite sections.
  - IKE Gateways: peer address type cards (static IP, FQDN, dynamic), local interface selection, optional local IP, peer/local identity types, PSK (kept when left blank) or certificate authentication, IKEv1/v2/v2-preferred with crypto profile selection, NAT-T/keepalive/UDP checksum/passive/fragmentation options and copy.
  - Classic mode independent WebUI rendering layer (in progress): added `ClassicWebUiConfigPage` routing for selected classic-mode page IDs and migrated `network/ipsec-tunnels`, `network/network-profiles/ike-gateways`, `network/global-protect/portals` `network/global-protect/gateways` and `network/routing/routing-profiles/bfd` `network/routing/logical-routers` and the OSPF/OSPFv3/RIPv2/multicast/BGP routing timer pages `network/gre-tunnels` `network/zones` and `network/interfaces` to dedicated classic pages (`ClassicIpsecTunnelsPage`, `ClassicIkeGatewaysPage`, `ClassicGlobalProtectPortalsPage`, `ClassicGlobalProtectGatewaysPage`, `ClassicBfdProfilesPage`, `ClassicLogicalRoutersPage`, `ClassicRoutingTimerProfilesPage`, `ClassicGreTunnelsPage`, `ClassicZonesPage`, `ClassicInterfacesPage`) with their own WebUI-style title tabs, toolbars, data tables, row actions and centered modal dialogs with General/Advanced (IKE gateway also Authentication) tabs instead of reusing the native page JSX/drawer. Other pages still use the classic schema-driven generic form until migrated.
  - Classic mode dedicated pages expanded across Objects/Policy and device/network profiles: added dedicated classic WebUI pages for Security, NAT, QoS, PBF, Application Override, Authentication, Tunnel Inspection, SSL Decryption and DoS policies; addresses, address groups, service groups, services, tags, application groups, dynamic user groups, regions, schedules, External Dynamic Lists, Security Profile Groups, HIP Profiles, Log Forwarding, File Blocking, WildFire Analysis, Data Filtering, Authentication Enforcement and Custom URL Category, Data Patterns; Syslog, Email, HTTP, SNMP Trap, NetFlow, SCP, TACACS+, RADIUS, Kerberos and LDAP server profiles, Authentication Sequence, Password Profile and Local User Group; interfaces, zones, IPSec tunnels, IKE gateways, GRE tunnels, GlobalProtect portals/gateways, Interface Management Profile, Monitor Profile, network BFD Profile and LLDP Profile. `ClassicWebUiConfigPage` now dispatches 59 dedicated routes (56 config pages plus the three existing-route interceptors for addresses, address groups and service groups); 61 config pages still use the schema generic form at this release. Real WebUI baselines, per-page known gaps and the current coverage counts are recorded in `docs/webui-graphical-pages.md` and `docs/classic-webui-status.md`.
  - Classic mode (PAN-OS shell) visual alignment: WebUI-like tab-style page titles with yellow active underline, gray gradient toolbars/table headers, blue table links and action icons; global `body[data-ui-style="panos"]` overrides style portal drawers and confirm modals with square gray header/footer bars, compact 28px inputs/selects and classic blue/red gradient buttons. Verified on IKE Gateways list and create drawer in classic mode.
  - Disable actions moved out of edit forms to list/option pages: IKE gateways and IPSec tunnels now expose a row power action plus disabled badge; generic schema entries (policies, objects, GRE tunnels, etc.) hide the `disabled` field when editing and support row enable/disable from the entry list, with disabled state preserved and raw disabled field omitted from summaries.
  - GRE Tunnels: dedicated page with tunnel/local interfaces, peer IP, TTL (1–255), TOS copy/ERSPAN options, keep-alive monitoring (interval/retry/hold timer), copy/edit/delete, list-row enable/disable and preservation of local-address choice fields.
  - Logical Routers: dedicated page with name, predefined default VRF, multi-select member interfaces from existing network/tunnel interfaces, inline interface name addition, validation, create/edit/delete/copy and preservation of advanced routing protocol/ECMP/RIB filter fields.
  - Monitor (tunnel monitoring) profiles: dedicated page with probe interval (2–100), threshold (2–10), wait-recover/fail-over action selection, search, create/edit/delete/copy and validation, usable as tunnel-monitor profiles for IPSec tunnels.
  - Routing timer profiles: dedicated tabbed page for OSPF/OSPFv3 global SPF timers and interface timers, RIPv2 global timers, multicast PIM interface timers and IGMP query profiles, BGP timer profiles (keep-alive, hold, reconnect retry, open delay, min route advertisement interval), with schema defaults/ranges, create/edit/delete/copy, while auth/redistribution/MSDP tabs reuse the generic scope editor.
  - BFD profiles: active/passive mode cards, TX/RX intervals, detection multiplier, hold time, multihop TTL with schema range validation and copy.
  - IKE Crypto profiles: selectable encryption/hash/DH algorithms, lifetime value and unit with range validation, reauthentication multiple and copy.
  - IPSec Crypto profiles: ESP/AH mode cards, encryption/authentication multi-selects, PFS DH group, lifetime and optional lifesize with unit conversion, validation and copy.
  - VLANs: Layer2 interface member multi-select, existing VLAN virtual interface selection, static MAC entries with validation and interface binding, edit and copy.
  - Virtual Wires: interface pairs selected from interfaces configured in Virtual Wire mode, VLAN tag range validation, multicast firewalling and link-state passthrough toggles, edit and copy.
  - Mobile Network Protection (GTP) profiles: detect/enable the GTP security setting, GTPv1-C/v2-C/GTP-U/5G-C/PFCP inspection switches and validity actions, IMSI/APN/RAT filtering, UEIP correlation with mutual-exclusion validation, tunnel limits/logging and copy.
  - Anti-Spyware profiles: cloud inline analysis, exception rule cards (threat name, category, severity, action including Block IP, packet capture), botnet domain whitelist, sinkhole IPv4/IPv6, SVCB/HTTPS/ANY record-type actions and copy.
  - Vulnerability Protection profiles: cloud inline analysis toggle, rule cards with threat name, CVE list, host, multi-select severity, actions including Block IP track-by/duration, packet capture, auto rule names and copy.
  - SCTP Protection profiles: detect/enable the SCTP security device setting, validity actions, multihoming limit, seven association logging toggles, PPID rules with auto names and copy; preserve SS7/Diameter entries.
  - Antivirus profiles: packet capture and WF-RT hold toggles, inline decoder exceptions with anti-virus/WildFire actions, application exception actions, copy and preservation of advanced fields.
  - External Dynamic Lists: type cards for IP/Domain/URL/IMSI/IMEI/predefined lists, source URL validation, five refresh schedules with weekday/hour/day-of-month selection, domain expansion and copy.
  - Application Groups: common/existing custom applications and application filters multi-select with custom app-name entry, member chips and copy.
  - Regions: name, latitude/longitude validation, IPv4/IPv6 address member list, edit and copy.
  - DoS Protection profiles: aggregate/classified type cards, five flood-types table with enable toggles, TCP SYN RED/SYN Cookies modes, alarm/activate/maximal rate validation, concurrent session protection and copy.
  - Data Filtering profiles: rules referencing existing data objects with application/file-type multi-select, direction, alert/block thresholds, log severity and data capture; Quick Add and copy.
  - Schedules: weekly / daily / non-recurring modes, weekday checkboxes, multiple time ranges per day, workday preset, HTML date/time pickers, automatic native PAN-OS time formatting and copy.
  - URL Filtering: 62 device-validated URL categories with Chinese/English labels, per-category actions (Allow / Alert / Block / Continue / Override), security baseline button, Safe Search / container page / logging / inline categorization switches, copy.
- Copy support for all addable entities: every dedicated/legacy object list and generic array list (including nested schema arrays) now offers a copy action using unique `name-copy`, `name-copy-2` naming with length limits.
- Unit tests for copied-name generation and Windows update installer arguments.

### Changed
- Generic WebUI lists and forms no longer show raw field keys, schema type badges, XPath paths, `action=set` hints or technical confirmation text; the add modal validates names against schema rules and uses friendly labels.
- Services, Tags, NAT Policies, Security Policies, Addresses, Address Groups and Service Groups use dedicated pages with copy support instead of generic entry lists.

### Fixed
- SSH terminal only occupied the upper half of the page; terminal panels now flex to the remaining viewport height.
- Update flow: checking for updates no longer downloads automatically; added manual download, progress display and cancel support.
- Update installation now passes the current executable directory as `APPLICATIONFOLDER` so in-app updates preserve the existing install directory.
- Activity log summaries no longer overflow into status and device columns.
- Third-level navigation groups now share consistent title size, weight, hover and expansion styling.
- MSI folder browse now uses WiX's standard `BrowseDlg` (`_BrowseProperty` with a `DialogRef`), and every custom UI `Publish` event now carries an explicit condition; this fixes the 2819 error caused by Windows Installer not treating blank ControlEvent conditions as always-true. Removed the custom `PdcFolderPicker.dll`, made `prepare-msi.mjs` idempotent for repeat builds, and added a Windows CI SQL check for the generated ControlEvent rows.

## [0.0.5] - 2026-12-22

### Added
- Native navigation: all top-level groups collapsed by default; collapsed headings use menu-size text and switch to compact group typography when expanded; unique per-page Lucide icons, while Classic style uses each WebUI menu option's original icon.
- Config pages: array scopes now render as dedicated list pages with search, pagination, drawers, row checkboxes, select-all (page/filtered), and bulk delete; Application Groups moved to the generated list flow. Addresses, Address Groups and Service Groups also gained multi-select bulk delete.
- Device manager: multiple saved firewalls, bottom-left device switcher, add device without overwriting the current profile, per-device rename and real switching between saved API keys.
- Terminal: renamed from SSH Terminal to Terminal, with SSH login and Serial Console access (Web Serial, selectable COM port, baud rate, data bits, stop bits, parity, flow control). Serial configuration is hidden by default and expands only on demand, keeping the terminal area primary.
- Commit page: restore candidate configuration to running configuration via `type=op&cmd=<revert><config/></revert>` with destructive confirmation.
- Settings: configurable startup default style (native/classic), home overview cards, and all 120 navigable configuration pages selectable as home shortcuts through a searchable, grouped multi-select picker; masonry settings columns avoid uneven card gaps.
- Device Setup: grouped into WebUI-style top categories (Management, Services, Telemetry, Content-ID, WildFire, Session, HSM, ACE) with second-level sub-tabs.
- API Key guidance: explains that account/password is only used to obtain an API key, passwords are not saved, and multiple concurrent API keys remain valid after re-keying unless the password changes or a key is revoked.
- Rebranded to PA Desktop Console: PDC abbreviation in the native brand area, provided logo with transparent background and rounded corners, updated artifact/executable/shortcut names and user-data migration.
- Native top bar removed: the left sidebar spans full height; style switch, refresh, connection state and device switcher live at the bottom of the sidebar. Original Web UI entry moved under Tools -> Terminal.
- Modern MSI flow: single Simplified Chinese page with directory chooser and one Install action, branded completion page with run checkbox, and legacy maintenance/progress dialogs retained; the UI uses the provided logo/branding.
- Compact login card: smaller transparent provided logo and tighter spacing keep the primary login action above the fold even with saved devices and a saved API key.

### Changed
- Release artifacts renamed to `PA-Desktop-Console-<version>-win-x64.msi` and `PA-Desktop-Console-<version>-win-x64-portable.zip`; updater prefers new names and keeps legacy fallback.
- Page mapping: 132 leaves = 117 generated config pages + 3 existing polished pages + 12 excluded operational pages; 204 scopes.
- Application Groups is now a schema-generated list page.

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
- Embedded original PAN-OS Web UI mode with a top-bar switch back to the native PA Desktop Console layout.
- API workbench covering `get`, `show`, `complete`, `set`, `edit`, `delete`, `move`, `rename`, `clone`, and `op`.
- SSH terminal for the current firewall, including interactive PTY, host-key confirmation, automatic `set cli pager off`, and saved commands with search, editing, and quick send.
- Per-device request timeout and retry settings.
- Network redundancy: retry for reads and idempotent writes, create-result reconciliation after a lost response, commit-job recovery, resilient commit-job polling, automatic reconnect with backoff (without requiring a persisted key), and cached-data fallback while offline.
- CI on Linux and Windows, documentation, GPLv3 license, and demo screenshots.

### Fixed

- Corrected the PA mark crop so the complete logo is visible in the sidebar, dashboard, and application icon.
- Classified a TLS connection reset before handshake as a retryable network error instead of a certificate error.
