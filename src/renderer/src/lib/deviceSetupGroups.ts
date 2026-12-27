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
      /^(Management|General Settings|Authentication|Panorama|Service Route|SNMP Setup|SSH Profile|Secure Communication|Message and Banner|Password Complexity|AutoFocus|Logging Service|Edge Service Settings)/i.test(
        label
      )
  },
  {
    key: 'services',
    title: 'Services',
    titleZh: '服务',
    match: (label) => /^Services/i.test(label)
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
    en: 'Authentication, Logging, Panorama and Rulebase',
    zh: '认证、日志、Panorama 与规则基础'
  },
  Panorama: { en: 'Panorama Settings', zh: 'Panorama 设置' },
  'SSH Profile': { en: 'SSH Setup', zh: 'SSH 配置' },
  'Secure Communication': { en: 'Secure Communication Settings', zh: '安全通信设置' },
  'Secure Communication (Client)': { en: 'Secure Communication Settings (Client)', zh: '安全通信设置（客户端）' },
  'Message and Banner': { en: 'Banners and Messages', zh: '横幅与消息' },
  'Logging Service': { en: 'Logging Settings', zh: '日志设置' }
}

export function setupDisplayLabel(label: string, isEnglish: boolean, localized = label): string {
  const mapped = SETUP_DISPLAY_LABELS[label]
  if (!mapped) return localized
  return isEnglish ? mapped.en : mapped.zh
}

const SETUP_PORTLET_GROUPS: Record<string, { key: string; en: string; zh: string }> = {
  'devices.entry.deviceconfig.system': { key: 'general-settings', en: 'General Settings', zh: '常规设置' },
  'devices.entry.deviceconfig.setting': { key: 'general-settings', en: 'General Settings', zh: '常规设置' },
  'devices.entry.deviceconfig.setting.management.secure-conn-server': { key: 'secure-communication', en: 'Secure Communication Settings', zh: '安全通信设置' },
  'devices.entry.deviceconfig.setting.management.secure-conn-client': { key: 'secure-communication', en: 'Secure Communication Settings', zh: '安全通信设置' }
}

export function setupPortlet(schema: string, isEnglish: boolean, fallbackLabel: string): { key: string; label: string } {
  const mapped = SETUP_PORTLET_GROUPS[schema]
  if (!mapped) return { key: schema, label: fallbackLabel }
  return { key: mapped.key, label: isEnglish ? mapped.en : mapped.zh }
}
