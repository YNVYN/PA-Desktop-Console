export interface SetupTabGroup {
  key: string
  title: string
  titleZh: string
  match: (label: string) => boolean
}

/**
 * PAN-OS Device > Setup groups its sub-pages under top-level tabs. Keep the
 * same grouping for both native and classic setup pages.
 */
export const SETUP_TAB_GROUPS: SetupTabGroup[] = [
  {
    key: 'management',
    title: 'Management',
    titleZh: '管理',
    match: (label) =>
      /^(Management|General Settings|Authentication|Panorama|SNMP Setup|SSH Profile|Secure Communication|Message and Banner|Password Complexity|AutoFocus|Logging Service|Edge Service Settings)/i.test(
        label
      )
  },
  {
    key: 'services',
    title: 'Services',
    titleZh: '服务',
    match: (label) => /^(Services|Service Route)/i.test(label)
  },
  {
    key: 'telemetry',
    title: 'Telemetry',
    titleZh: '遥测',
    match: (label) => /^Telemetry/i.test(label)
  },
  {
    key: 'content-id',
    title: 'Content-ID',
    titleZh: '内容识别',
    match: (label) => /^Content-ID/i.test(label)
  },
  {
    key: 'wildfire',
    title: 'WildFire',
    titleZh: 'WildFire',
    match: (label) => /^WildFire/i.test(label)
  },
  {
    key: 'session',
    title: 'Session',
    titleZh: '会话',
    match: (label) =>
      /^(Session|TCP Settings|VPN Session Settings|Jumbo Frame|NAT|NAT64|IPv6 Rate Limit|SSL Decryption)/i.test(
        label
      )
  },
  {
    key: 'hsm',
    title: 'HSM',
    titleZh: 'HSM',
    match: (label) => /^HSM/i.test(label)
  },
  {
    key: 'ace',
    title: 'ACE',
    titleZh: 'ACE',
    match: (label) => /^ACE/i.test(label)
  },
  {
    key: 'dlp',
    title: 'DLP',
    titleZh: 'DLP',
    match: (label) => /^DLP/i.test(label)
  }
]

export function setupGroupKey(label: string): string {
  const matched = SETUP_TAB_GROUPS.find((group) => group.match(label))
  return matched?.key ?? 'management'
}

interface SetupDisplayLabel {
  en: string
  zh: string
}

/** Portlet titles used by Device > Setup in the real PAN-OS WebUI. */
const SETUP_DISPLAY_LABELS: Record<string, SetupDisplayLabel> = {
  'Management / Services / Interfaces / Accounting': {
    en: 'General Settings and Management Interface',
    zh: '常规设置与管理接口'
  },
  'Authentication / Logging / Panorama (Management) / Rulebase': {
    en: 'Other Management Settings',
    zh: '其他管理设置'
  },
  Panorama: { en: 'Panorama Settings', zh: 'Panorama 设置' },
  'SSH Profile': { en: 'SSH Management Profile Setting', zh: 'SSH 管理配置文件设置' },
  'Secure Communication': { en: 'Secure Communication Settings', zh: '安全通信设置' },
  'Secure Communication (Client)': { en: 'Secure Communication Settings (Client)', zh: '安全通信设置（客户端）' },
  'Message and Banner': { en: 'Banners and Messages', zh: '横幅和消息' },
  'Logging Service': { en: 'Logging Service', zh: '日志记录服务' }
}

export function setupDisplayLabel(label: string, isEnglish: boolean, localized = label): string {
  const mapped = SETUP_DISPLAY_LABELS[label]
  if (!mapped) return localized
  return isEnglish ? mapped.en : mapped.zh
}

/**
 * Card grouping for the non-Management Device > Setup tabs. Management cards
 * are defined explicitly by SETUP_MANAGEMENT_CARDS so their fields cannot leak
 * into another card. This mapping is only a view grouping: each scope still
 * reads/writes its own original XPath.
 */
const SETUP_PORTLET_GROUPS: Record<string, { key: string; en: string; zh: string }> = {
  'devices.entry.vsys.entry.route.service': { key: 'services-features', en: 'Services Features', zh: '服务功能' },
  'devices.entry.deviceconfig.system.route': { key: 'services-features', en: 'Services Features', zh: '服务功能' },
  'devices.entry.deviceconfig.system.device-telemetry': { key: 'telemetry', en: 'Telemetry', zh: '遥测' },
  'devices.entry.deviceconfig.setting.ctd': { key: 'content-id-settings', en: 'Content-ID Settings', zh: 'Content-ID 设置' },
  'devices.entry.deviceconfig.setting.pan-url-db': { key: 'url-filtering', en: 'URL Filtering', zh: 'URL 过滤' },
  'devices.entry.deviceconfig.setting.config': { key: 'content-id-settings', en: 'Content-ID Settings', zh: 'Content-ID 设置' },
  'devices.entry.deviceconfig.setting.inline-url-setting': { key: 'url-inline-cloud-categorization', en: 'URL Inline Cloud Categorization', zh: 'URL 内联云分类' },
  'devices.entry.deviceconfig.setting.inline-spyware-setting': { key: 'threat-prevention-inline-cloud-analysis', en: 'Threat Prevention Inline Cloud Analysis', zh: '威胁防护内联云分析' },
  'devices.entry.deviceconfig.setting.inline-wf-setting': { key: 'wildfire-inline-cloud-analysis', en: 'WildFire Inline Cloud Analysis', zh: 'WildFire 内联云分析' },
  'devices.entry.deviceconfig.setting.wildfire': { key: 'wildfire-general-settings', en: 'General Settings', zh: '常规设置' },
  'devices.entry.deviceconfig.setting.session': { key: 'session-settings', en: 'Session Settings', zh: '会话设置' },
  'devices.entry.deviceconfig.setting.tcp': { key: 'tcp-settings', en: 'TCP Settings', zh: 'TCP 设置' },
  'devices.entry.deviceconfig.setting.vpn.ikev2': { key: 'vpn-session-settings', en: 'VPN Session Settings', zh: 'VPN 会话设置' },
  'devices.entry.deviceconfig.setting.jumbo-frame': { key: 'session-settings', en: 'Session Settings', zh: '会话设置' },
  'devices.entry.deviceconfig.setting.nat': { key: 'session-settings', en: 'Session Settings', zh: '会话设置' },
  'devices.entry.deviceconfig.setting.nat64': { key: 'session-settings', en: 'Session Settings', zh: '会话设置' },
  'devices.entry.deviceconfig.setting.icmpv6-rate-limit': { key: 'session-settings', en: 'Session Settings', zh: '会话设置' },
  'devices.entry.deviceconfig.setting.ssl-decrypt': { key: 'decryption-settings', en: 'Decryption Settings', zh: '解密设置' },
  'devices.entry.deviceconfig.system.hsm-settings': { key: 'hsm', en: 'Hardware Security Module Details', zh: '硬件安全模块详细信息' },
  'devices.entry.deviceconfig.setting.cloudapp': { key: 'ace', en: 'Settings', zh: '设置' }
}

export interface SetupManagementCardSource {
  /** Full schema path. It may be deeper than a page scope when the WebUI card
   * exposes only a subset of a configuration container. */
  schema: string
  /**
   * Explicit root fields shown by this WebUI card. Omit to show the whole
   * scope. Everything else is intentionally left untouched in the XML.
   */
  fields?: string[]
}

export interface SetupManagementCard {
  key: string
  en: string
  zh: string
  sources?: SetupManagementCardSource[]
  custom?: 'device-certificate'
}

const GENERAL_SETTINGS_SYSTEM_FIELDS = [
  'hostname',
  'domain',
  'login-banner',
  'ack-login-banner',
  'ssl-tls-service-profile',
  'timezone',
  'locale',
  'type',
  'geo-location'
]
const GENERAL_SETTINGS_FIELDS = [
  'auto-mac-detect',
  'gtp',
  'sctp',
  'advance-routing',
  'duplicate-ip',
  'tunnel-acceleration'
]
const GENERAL_SETTINGS_MANAGEMENT_FIELDS = [
  'auto-acquire-commit-lock',
  'enable-certificate-expiration-check'
]
const AUTHENTICATION_SYSTEM_FIELDS = [
  'authentication-profile',
  'non-ui-authentication-profile',
  'certificate-profile'
]
const AUTHENTICATION_MANAGEMENT_FIELDS = ['admin-lockout', 'admin-session', 'idle-timeout', 'api']
const POLICY_RULEBASE_FIELDS = [
  'rule-require-tag',
  'rule-require-description',
  'rule-require-audit-comment',
  'rule-fail-commit',
  'rule-audit-comment-regex',
  'rule-hit-count',
  'appusage-policy',
  'wildcard-topdown-match-mode'
]
const LOGGING_AND_REPORTING_FIELDS = [
  'quota-settings',
  'max-rows-in-csv-export',
  'max-rows-in-pdf-report',
  'traffic-stop-on-logdb-full',
  'hostname-type-in-syslog',
  'max-audit-versions',
  'only-active-primary-logs-to-local-disk',
  'get-only-new-logs-on-convert-to-primary',
  'threat-vault-access',
  'log-forwarding-from-device',
  'enable-log-high-dp-load',
  'enable-high-speed-log-forwarding',
  'browse-activity-report-setting',
  'disable-predefined-reports',
  'report-run-time',
  'report-expiration-period',
  'support-utf8-for-log-output',
  'log-revert-operations',
  'audit-tracking'
]
const PANORAMA_MANAGEMENT_FIELDS = [
  'panorama-tcp-receive-timeout',
  'panorama-tcp-send-timeout',
  'panorama-ssl-send-retries',
  'device-monitoring',
  'share-unused-objects-with-devices',
  'ancestor-objects-take-precedence'
]
const SECURE_COMMUNICATION_SERVER_FIELDS = [
  'ssl-tls-service-profile',
  'certificate-profile',
  'enable-secure-user-id-communication'
]
const SECURE_COMMUNICATION_CLIENT_FIELDS = [
  'certificate-type',
  'check-server-identity',
  'enable-secure-wildfire-communication',
  'enable-secure-pandb-communication',
  'enable-secure-panorama-communication',
  'enable-secure-lc-communication',
  'enable-secure-user-id-communication'
]
const EDGE_SERVICE_IOT_FIELDS = ['enable-3rd-party', 'enable-device-inventory']

/**
 * The Management dashboard cards in the order the real PAN-OS WebUI renders
 * them. This is the single source of truth for the Management tab: the native
 * and classic Setup pages both build their scopes from it, and it is explicit
 * about which XML fields belong to each card so a card never duplicates fields
 * owned by another one.
 *
 * A card may combine several XML scopes (General Settings, Authentication
 * Settings, ...). Sources may point at a deeper schema path when the WebUI
 * only exposes part of a container (Cloud Logging, Edge Service Settings).
 * Fields that the current device schema does not know about are ignored; no
 * configuration is invented. AutoFocus is license-dependent in the WebUI and
 * is intentionally not shown in the fixed card list.
 */
export const SETUP_MANAGEMENT_CARDS: SetupManagementCard[] = [
  {
    key: 'general-settings',
    en: 'General Settings',
    zh: '常规设置',
    sources: [
      { schema: 'devices.entry.deviceconfig.system', fields: GENERAL_SETTINGS_SYSTEM_FIELDS },
      { schema: 'devices.entry.deviceconfig.setting', fields: GENERAL_SETTINGS_FIELDS },
      { schema: 'devices.entry.deviceconfig.setting.management', fields: GENERAL_SETTINGS_MANAGEMENT_FIELDS }
    ]
  },
  {
    key: 'device-certificate',
    en: 'Device Certificate',
    zh: '设备证书',
    custom: 'device-certificate'
  },
  {
    key: 'authentication-settings',
    en: 'Authentication Settings',
    zh: '身份验证设置',
    sources: [
      { schema: 'devices.entry.deviceconfig.system', fields: AUTHENTICATION_SYSTEM_FIELDS },
      { schema: 'devices.entry.deviceconfig.setting.management', fields: AUTHENTICATION_MANAGEMENT_FIELDS }
    ]
  },
  {
    key: 'policy-rulebase-settings',
    en: 'Policy Rulebase Settings',
    zh: '策略规则库设置',
    sources: [
      { schema: 'devices.entry.deviceconfig.setting.management', fields: POLICY_RULEBASE_FIELDS }
    ]
  },
  {
    key: 'logging-settings',
    en: 'Logging and Reporting Settings',
    zh: '记录和报告设置',
    sources: [
      { schema: 'devices.entry.deviceconfig.setting.management', fields: LOGGING_AND_REPORTING_FIELDS }
    ]
  },
  {
    key: 'ssh-management-profile',
    en: 'SSH Management Profile Setting',
    zh: 'SSH 管理配置文件设置',
    sources: [
      { schema: 'devices.entry.deviceconfig.system.ssh.mgmt', fields: ['server-profile'] }
    ]
  },
  {
    key: 'accounting-server-settings',
    en: 'Accounting Server Settings',
    zh: '计费服务器设置',
    sources: [
      { schema: 'devices.entry.deviceconfig.system', fields: ['accounting-server-profile'] }
    ]
  },
  {
    key: 'cloud-logging',
    en: 'Cloud Logging',
    zh: 'Cloud Logging',
    sources: [
      { schema: 'devices.entry.deviceconfig.setting.logging', fields: ['logging-service-forwarding'] },
      { schema: 'devices.entry.deviceconfig.setting.logging.enhanced-application-logging', fields: ['enable'] }
    ]
  },
  {
    key: 'panorama-settings',
    en: 'Panorama Settings',
    zh: 'Panorama 设置',
    sources: [
      { schema: 'devices.entry.deviceconfig.system.panorama' },
      { schema: 'devices.entry.deviceconfig.setting.management', fields: PANORAMA_MANAGEMENT_FIELDS }
    ]
  },
  {
    key: 'secure-communication',
    en: 'Secure Communication Settings',
    zh: '安全通信设置',
    sources: [
      {
        schema: 'devices.entry.deviceconfig.setting.management.secure-conn-server',
        fields: SECURE_COMMUNICATION_SERVER_FIELDS
      },
      {
        schema: 'devices.entry.deviceconfig.setting.management.secure-conn-client',
        fields: SECURE_COMMUNICATION_CLIENT_FIELDS
      }
    ]
  },
  {
    key: 'banners-and-messages',
    en: 'Banners and Messages',
    zh: '横幅和消息',
    sources: [{ schema: 'devices.entry.deviceconfig.system.motd-and-banner' }]
  },
  {
    key: 'password-complexity',
    en: 'Minimum Password Complexity',
    zh: '最小密码复杂性',
    sources: [{ schema: 'mgt-config.password-complexity' }]
  },
  {
    key: 'edge-service-settings',
    en: 'PAN-OS Edge Service Settings',
    zh: 'PAN-OS 边缘服务设置',
    sources: [
      { schema: 'devices.entry.deviceconfig.setting.iot.edge', fields: EDGE_SERVICE_IOT_FIELDS },
      { schema: 'devices.entry.deviceconfig.setting.cloud-userid', fields: ['disabled'] }
    ]
  }
]

/** Card order observed in the real WebUI Management dashboard. */
export const SETUP_MANAGEMENT_PORTLET_ORDER = SETUP_MANAGEMENT_CARDS.map((card) => card.key)

/** Card order for the remaining Device Setup tabs. */
export const SETUP_TAB_PORTLET_ORDER: Record<string, string[]> = {
  services: ['services', 'services-features'],
  telemetry: ['telemetry', 'product-usage', 'device-health-performance', 'threat-prevention'],
  'content-id': [
    'url-filtering',
    'url-admin-override',
    'http2-settings',
    'content-cloud-settings',
    'url-inline-cloud-categorization',
    'wildfire-inline-cloud-analysis',
    'content-id-settings',
    'realtime-signature-lookup',
    'x-forwarded-for-headers',
    'content-id-features',
    'threat-prevention-inline-cloud-analysis'
  ],
  wildfire: ['wildfire-general-settings', 'wildfire-session-information-settings', 'wildfire-inline-cloud-analysis-settings', 'wildfire-inline-session-information-settings'],
  session: ['session-settings', 'tcp-settings', 'decryption-settings', 'session-timeouts', 'vpn-session-settings'],
  hsm: ['hsm'],
  ace: ['ace'],
  dlp: ['dlp-file-based', 'dlp-non-file-based', 'dlp-settings']
}

export interface SetupCardLayout {
  /** Number of independent card columns shown by the WebUI for this tab. */
  columns: number
  /** Cards in each column; defaults to ceil(cards / columns). */
  rows?: number
}

/** WebUI card-column layout for each Device Setup tab. */
export const SETUP_TAB_CARD_LAYOUTS: Record<string, SetupCardLayout> = {
  management: { columns: 2, rows: 7 },
  services: { columns: 1 },
  telemetry: { columns: 2, rows: 2 },
  'content-id': { columns: 2, rows: 6 },
  wildfire: { columns: 2, rows: 2 },
  session: { columns: 2, rows: 3 },
  hsm: { columns: 1 },
  ace: { columns: 1 },
  dlp: { columns: 3, rows: 1 }
}

export interface SetupPlaceholderCard {
  groupKey: string
  key: string
  en: string
  zh: string
  noteEn: string
  noteZh: string
}

/**
 * Real WebUI cards whose backing configuration is not represented by a mapped
 * scope in this console. They are rendered as cards with an explicit note
 * instead of silently disappearing; no configuration is invented or lost.
 */
export const SETUP_PLACEHOLDER_CARDS: SetupPlaceholderCard[] = [
  {
    groupKey: 'content-id',
    key: 'url-admin-override',
    en: 'URL Admin Override',
    zh: 'URL 管理员覆盖',
    noteEn: 'URL Admin Override is stored under a vsys scope that is not mapped in this console. Existing values are preserved; edit them in the original Web UI.',
    noteZh: 'URL 管理员覆盖配置位于未映射的 vsys 作用域。现有值会保留；请在原版 Web UI 中编辑。'
  },
  {
    groupKey: 'content-id',
    key: 'realtime-signature-lookup',
    en: 'Realtime Signature Lookup',
    zh: '实时签名查找',
    noteEn: 'Realtime Signature Lookup has no mapped configuration scope in this console. Review it in the original Web UI; this card does not modify it.',
    noteZh: '实时签名查找在当前控制台没有映射的配置作用域。请在原版 Web UI 中查看；此卡片不会修改该配置。'
  },
  {
    groupKey: 'dlp',
    key: 'dlp-file-based',
    en: 'File Based DLP Settings',
    zh: '基于文件的 DLP 设置',
    noteEn: 'Data Loss Prevention settings are not mapped in this console. Existing configuration is preserved; use the original Web UI.',
    noteZh: '数据丢失防护设置尚未映射到当前控制台。现有配置会保留；请使用原版 Web UI。'
  },
  {
    groupKey: 'dlp',
    key: 'dlp-non-file-based',
    en: 'Non-File Based Settings',
    zh: '非基于文件设置',
    noteEn: 'Data Loss Prevention settings are not mapped in this console. Existing configuration is preserved; use the original Web UI.',
    noteZh: '数据丢失防护设置尚未映射到当前控制台。现有配置会保留；请使用原版 Web UI。'
  },
  {
    groupKey: 'dlp',
    key: 'dlp-settings',
    en: 'DLP Settings',
    zh: 'DLP 设置',
    noteEn: 'Data Loss Prevention settings are not mapped in this console. Existing configuration is preserved; use the original Web UI.',
    noteZh: '数据丢失防护设置尚未映射到当前控制台。现有配置会保留；请使用原版 Web UI。'
  },
  {
    groupKey: 'content-id',
    key: 'content-id-features',
    en: 'Content-ID Features',
    zh: 'Content-ID 功能',
    noteEn: 'Content-ID Features provides the Manage Data Protection and Container Pages links in the original Web UI; no mapped configuration scope is available here.',
    noteZh: 'Content-ID 功能在原版 Web UI 中提供“管理数据保护”和“容器页面”入口；当前控制台没有对应的配置作用域。'
  }
]

export function setupPortlet(schema: string, isEnglish: boolean, fallbackLabel: string): { key: string; label: string } {
  const mapped = SETUP_PORTLET_GROUPS[schema]
  if (!mapped) return { key: schema, label: fallbackLabel }
  return { key: mapped.key, label: isEnglish ? mapped.en : mapped.zh }
}
