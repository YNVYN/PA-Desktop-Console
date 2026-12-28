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
  'devices.entry.deviceconfig.setting.logging': { key: 'logging-settings', en: 'Logging and Reporting Settings', zh: '记录和报告设置' }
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

export function setupPortlet(schema: string, isEnglish: boolean, fallbackLabel: string): { key: string; label: string } {
  const mapped = SETUP_PORTLET_GROUPS[schema]
  if (!mapped) return { key: schema, label: fallbackLabel }
  return { key: mapped.key, label: isEnglish ? mapped.en : mapped.zh }
}
