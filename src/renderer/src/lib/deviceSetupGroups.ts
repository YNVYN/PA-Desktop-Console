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
 * Card grouping for the Device > Setup > Management dashboard. The real
 * WebUI cards often combine fields from more than one XML container (for
 * example General Settings and Authentication Settings); this mapping keeps
 * those fields together under the WebUI card key/title. It is only a view
 * grouping: each scope still reads/writes its own original XPath.
 */
const SETUP_PORTLET_GROUPS: Record<string, { key: string; en: string; zh: string }> = {
  'devices.entry.deviceconfig.system': { key: 'general-settings', en: 'General Settings', zh: '常规设置' },
  'devices.entry.deviceconfig.setting': { key: 'general-settings', en: 'General Settings', zh: '常规设置' },
  'devices.entry.deviceconfig.setting.management': { key: 'general-settings', en: 'General Settings', zh: '常规设置' },
  'devices.entry.deviceconfig.system.snmp-setting': { key: 'general-settings', en: 'General Settings', zh: '常规设置' },
  'devices.entry.deviceconfig.setting.autofocus': { key: 'general-settings', en: 'General Settings', zh: '常规设置' },
  'devices.entry.deviceconfig.system.panorama': { key: 'panorama-settings', en: 'Panorama Settings', zh: 'Panorama 设置' },
  'devices.entry.deviceconfig.system.ssh.mgmt': { key: 'ssh-management-profile', en: 'SSH Management Profile Setting', zh: 'SSH 管理配置文件设置' },
  'devices.entry.deviceconfig.setting.management.secure-conn-server': { key: 'secure-communication', en: 'Secure Communication Settings', zh: '安全通信设置' },
  'devices.entry.deviceconfig.setting.management.secure-conn-client': { key: 'secure-communication', en: 'Secure Communication Settings', zh: '安全通信设置' },
  'devices.entry.deviceconfig.system.motd-and-banner': { key: 'banners-and-messages', en: 'Banners and Messages', zh: '横幅和消息' },
  'mgt-config.password-complexity': { key: 'password-complexity', en: 'Minimum Password Complexity', zh: '最小密码复杂性' },
  'devices.entry.deviceconfig.setting.iot': { key: 'edge-service-settings', en: 'PAN-OS Edge Service Settings', zh: 'PAN-OS 边缘服务设置' },
  'devices.entry.deviceconfig.setting.cloud-userid': { key: 'edge-service-settings', en: 'PAN-OS Edge Service Settings', zh: 'PAN-OS 边缘服务设置' },
  'devices.entry.deviceconfig.setting.logging': { key: 'logging-settings', en: 'Logging and Reporting Settings', zh: '记录和报告设置' },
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

/** Card order observed in the real WebUI Management dashboard. */
export const SETUP_MANAGEMENT_PORTLET_ORDER = [
  'general-settings',
  'device-certificate',
  'authentication-settings',
  'policy-rulebase-settings',
  'logging-settings',
  'ssh-management-profile',
  'accounting-server-settings',
  'panorama-settings',
  'secure-communication',
  'banners-and-messages',
  'password-complexity',
  'edge-service-settings'
]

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
