import type { PathStep } from './configSchema'
import {
  SETUP_MANAGEMENT_CARDS,
  setupDisplayLabel,
  setupGroupKey,
  setupPortlet
} from './deviceSetupGroups'
import { schemaPathToSteps } from './webuiConfig'

export interface SetupScopeSpec {
  label: string
  displayLabel: string
  portletKey: string
  portletLabel: string
  schema: string
  steps: PathStep[]
  excludeRootChildren: string[]
  includeRootChildren?: string[]
  showRootLeaves: boolean
  checkboxBooleans: boolean
  inlineRootLabels: boolean
  custom?: 'device-certificate'
  groupKey: string
  /** Mapped for an intent (for example the SNMP Setup dialog) but not a tab card. */
  hidden?: boolean
}

export interface DeviceSetupPageScopeInput {
  label: string
  labelZh?: string
  schema: string
}

export interface BuildDeviceSetupScopesOptions {
  pageScopes: DeviceSetupPageScopeInput[]
  isEnglish: boolean
  vsys: string
}

interface SetupFieldCard {
  key: string
  en: string
  zh: string
  fields: string[]
}

/**
 * Fields left in the Management dashboard scopes before they are split into
 * WebUI cards. Kept as exclusions for the non-Management tabs only; the
 * Management cards use the explicit field map in deviceSetupGroups.ts.
 */
const SETUP_ROUTE_EXCLUSIONS: Record<string, string[]> = {
  'devices.entry.deviceconfig.system': [
    'panorama', 'route', 'snmp-setting', 'ssh', 'device-telemetry', 'motd-and-banner', 'hsm-settings',
    'accounting-server-profile', 'update-server', 'server-verification', 'dns-setting', 'fqdn-refresh-time',
    'fqdn-stale-entry-timeout', 'secure-proxy-server', 'secure-proxy-port', 'secure-proxy-user',
    'secure-proxy-password', 'ntp-servers', 'ip-address', 'netmask', 'default-gateway', 'ipv6-address',
    'ipv6-default-gateway', 'speed-duplex', 'mtu', 'permitted-ip', 'service', 'authentication-profile',
    'non-ui-authentication-profile', 'certificate-profile'
  ],
  'devices.entry.deviceconfig.setting.management': [
    'secure-conn-server', 'secure-conn-client', 'rule-require-tag', 'rule-require-description',
    'rule-require-audit-comment', 'rule-fail-commit', 'rule-audit-comment-regex', 'rule-hit-count',
    'appusage-policy', 'wildcard-topdown-match-mode', 'admin-lockout', 'admin-session', 'idle-timeout',
    'api', 'quota-settings', 'max-rows-in-pdf-report', 'max-rows-in-csv-export', 'max-audit-versions',
    'traffic-stop-on-logdb-full', 'enable-log-high-dp-load', 'support-utf8-for-log-output', 'audit-tracking',
    'hostname-type-in-syslog', 'log-revert-operations', 'threat-vault-access', 'report-run-time',
    'report-expiration-period', 'disable-predefined-reports'
  ],
  'devices.entry.deviceconfig.setting': [
    'nat', 'jumbo-frame', 'icmpv6-rate-limit', 'nat64', 'packet', 'util', 'pan-url-db', 'hawkeye',
    'global-protect', 'l3-service', 'captive-portal', 'application', 'autofocus', 'wildfire', 'ctd',
    'inline-url-setting', 'inline-spyware-setting', 'inline-wf-setting', 'ssl-decrypt', 'session', 'tcp',
    'zip', 'http2', 'dns-over-https', 'pow', 'config', 'logging', 'management', 'logrcvr', 'vpn',
    'custom-logo', 'iot', 'cloudapp', 'cloud-userid', 'dhcp-syslog-server'
  ]
}

const SETUP_SERVICES_FIELDS = [
  'update-server', 'server-verification', 'dns-setting', 'fqdn-refresh-time',
  'fqdn-stale-entry-timeout', 'secure-proxy-server', 'secure-proxy-port', 'secure-proxy-user',
  'secure-proxy-password', 'ntp-servers'
]

const SETUP_TELEMETRY_CARDS: SetupFieldCard[] = [
  { key: 'telemetry', en: 'Telemetry', zh: '遥测', fields: ['region'] },
  { key: 'product-usage', en: 'Product Usage', zh: '产品使用情况', fields: ['product-usage'] },
  { key: 'device-health-performance', en: 'Device Health and Performance', zh: '设备运行状况和性能', fields: ['device-health-performance'] },
  { key: 'threat-prevention', en: 'Threat Prevention', zh: '威胁防护', fields: ['threat-prevention'] }
]

const SETUP_CONTENT_ID_CTD_CARDS: SetupFieldCard[] = [
  { key: 'url-filtering', en: 'URL Filtering', zh: 'URL 过滤', fields: ['url-coach-timeout', 'url-admin-timeout', 'url-lockout-timeout', 'url-wait-timeout'] },
  { key: 'http2-settings', en: 'HTTP/2 Settings', zh: 'HTTP/2 设置', fields: ['http2-cleartext-proxy'] },
  { key: 'content-cloud-settings', en: 'Content Cloud Settings', zh: '内容云设置', fields: ['cloud-dns-timeout', 'cloud-dns-privacy-mask', 'cloudapp-implicit-policy-enforce'] },
  {
    key: 'content-id-settings',
    en: 'Content-ID Settings',
    zh: 'Content-ID 设置',
    fields: [
      'cap-portal-ask-timeout', 'cap-portal-ask-requests', 'cap-portal-max-session', 'cap-portal-html-redirect',
      'http-proxy-use-transaction', 'tcp-bypass-exceed-queue', 'udp-bypass-exceed-queue', 'allow-http-range',
      'extended-capture-segment', 'track-filename', 'hash-signature-allow', 'decode-filter-max-depth',
      'hold-client-request', 'header-insert-cleartext-proxy', 'block-on-cleartext-proxy-failure',
      'shm-quota-threshold', 'shared-memory-quota-dlp', 'shared-memory-quota-iot', 'shared-memory-quota-ace',
      'shared-memory-quota-url-cat', 'siptcp-cleartext-proxy'
    ]
  },
  { key: 'x-forwarded-for-headers', en: 'X-Forwarded-For Headers', zh: 'X-Forwarded-For 标头', fields: ['x-forwarded-for', 'strip-x-fwd-for'] }
]

const SETUP_WILDFIRE_CARDS: SetupFieldCard[] = [
  {
    key: 'wildfire-general-settings',
    en: 'General Settings',
    zh: '常规设置',
    fields: ['file-idle-timeout', 'file-size-limit', 'file-upload-rate', 'public-cloud-server', 'private-cloud-server', 'real-time-cloud-server', 'private-cloud-use-proxy', 'disable-signature-verify']
  },
  { key: 'wildfire-session-information-settings', en: 'Session Information Settings', zh: '会话信息设置', fields: ['session-info-select', 'report-benign-file', 'report-grayware-file'] },
  { key: 'wildfire-inline-cloud-analysis-settings', en: 'Inline Cloud Analysis Settings', zh: '内联云分析设置', fields: ['cloud-inline-wildfire', 'real-time-hold', 'real-time-hold-timeout', 'real-time-hold-timeout-action'] },
  { key: 'wildfire-inline-session-information-settings', en: 'Inline Session Information Settings', zh: '内联会话信息设置', fields: ['cloud-inline-wf-session-info-select'] }
]

const SETUP_SESSION_TIMEOUT_FIELDS = [
  'timeout-tcp', 'timeout-udp', 'timeout-icmp', 'timeout-default', 'timeout-tcpinit', 'timeout-tcphandshake',
  'timeout-tcp-half-closed', 'timeout-tcp-time-wait', 'timeout-tcp-unverified-rst', 'timeout-captive-portal',
  'timeout-discard-tcp', 'timeout-discard-udp', 'timeout-discard-default', 'timeout-scan', 'timeout-sctp-init',
  'timeout-sctp-cookie', 'timeout-discard-sctp', 'timeout-sctp-shutdown', 'timeout-sctp', 'timeout-5gc-delete'
]

const SETUP_SESSION_SETTING_FIELDS = [
  'icmp-unreachable-rate', 'scan-threshold', 'scan-scaling-factor', 'accelerated-aging-enable',
  'accelerated-aging-threshold', 'accelerated-aging-scaling-factor', 'packet-buffer-protection-enable',
  'packet-buffer-protection-monitor-only', 'packet-buffer-protection-alert', 'packet-buffer-protection-activate',
  'packet-buffer-protection-block-countdown', 'packet-buffer-protection-block-hold-time',
  'packet-buffer-protection-block-duration-time', 'packet-buffer-protection-use-latency',
  'packet-buffer-protection-latency-alert', 'packet-buffer-protection-latency-activate',
  'packet-buffer-protection-latency-block-countdown', 'packet-buffer-protection-latency-max-tolerate',
  'persistent-dipp-alert-enable', 'persistent-dipp-alert-threshold', 'persistent-dipp-alert-interval',
  'tcp-reject-non-syn', 'tcp-retransmit-scan', 'ipv6-firewalling', 'erspan', 'express-mode',
  'resource-limit-behavior', 'multicast-route-setup-buffering', 'max-pending-mcast-pkts-per-session',
  'dhcp-bcast-session-on'
]

const SNMP_SETUP_SCHEMA = 'devices.entry.deviceconfig.system.snmp-setting'

function buildManagementScopes(isEnglish: boolean, vsys: string): SetupScopeSpec[] {
  const scopes: SetupScopeSpec[] = []
  for (const card of SETUP_MANAGEMENT_CARDS) {
    const label = isEnglish ? card.en : card.zh
    if (card.custom === 'device-certificate') {
      scopes.push({
        label,
        displayLabel: label,
        portletKey: card.key,
        portletLabel: label,
        schema: '__device-certificate',
        steps: [],
        excludeRootChildren: [],
        showRootLeaves: false,
        checkboxBooleans: false,
        inlineRootLabels: false,
        custom: 'device-certificate',
        groupKey: 'management'
      })
      continue
    }
    for (const source of card.sources ?? []) {
      const steps = schemaPathToSteps(source.schema, vsys)
      if (!steps) continue
      scopes.push({
        label,
        displayLabel: label,
        portletKey: card.key,
        portletLabel: label,
        schema: source.schema,
        steps,
        excludeRootChildren: [],
        includeRootChildren: source.fields,
        showRootLeaves: true,
        checkboxBooleans: true,
        inlineRootLabels: true,
        groupKey: 'management'
      })
    }
  }

  // SNMP Setup is a dialog in the real WebUI (Device > Setup > Operations >
  // Miscellaneous), not a Management card. Keep it mapped for that intent
  // without adding it to the dashboard.
  const snmpSteps = schemaPathToSteps(SNMP_SETUP_SCHEMA, vsys)
  if (snmpSteps) {
    const snmpLabel = isEnglish ? 'SNMP Setup' : 'SNMP 设置'
    scopes.push({
      label: snmpLabel,
      displayLabel: snmpLabel,
      portletKey: 'snmp-setup',
      portletLabel: snmpLabel,
      schema: SNMP_SETUP_SCHEMA,
      steps: snmpSteps,
      excludeRootChildren: [],
      showRootLeaves: true,
      checkboxBooleans: true,
      inlineRootLabels: true,
      groupKey: 'management',
      hidden: true
    })
  }
  return scopes
}

/**
 * Build the complete Device > Setup scope list shared by the native and
 * classic pages. The Management tab comes from the explicit WebUI card map;
 * the other tabs keep the existing source-scope mapping and field splits.
 */
export function buildDeviceSetupScopes({
  pageScopes,
  isEnglish,
  vsys
}: BuildDeviceSetupScopesOptions): SetupScopeSpec[] {
  const baseScopes = pageScopes.flatMap((scope): SetupScopeSpec[] => {
    const steps = schemaPathToSteps(scope.schema, vsys)
    if (!steps) return []
    const localizedLabel = isEnglish ? scope.label : scope.labelZh || scope.label
    const displayLabel = setupDisplayLabel(scope.label, isEnglish, localizedLabel)
    const portlet = setupPortlet(scope.schema, isEnglish, displayLabel)
    return [{
      label: localizedLabel,
      displayLabel,
      portletKey: portlet.key,
      portletLabel: portlet.label,
      schema: scope.schema,
      steps,
      excludeRootChildren: SETUP_ROUTE_EXCLUSIONS[scope.schema] ?? [],
      includeRootChildren: undefined,
      showRootLeaves: true,
      checkboxBooleans: true,
      inlineRootLabels: true,
      groupKey: setupGroupKey(scope.label)
    }]
  })

  const managementScopes = buildManagementScopes(isEnglish, vsys)
  const nonManagement = baseScopes.filter((scope) => scope.groupKey !== 'management')

  // Services is sourced from the management system scope in the WebUI.
  const servicesSource = baseScopes.find(
    (scope) => scope.schema === 'devices.entry.deviceconfig.system'
  )
  if (servicesSource) {
    const servicesLabel = isEnglish ? 'Services' : '服务'
    nonManagement.push({
      ...servicesSource,
      label: servicesLabel,
      displayLabel: servicesLabel,
      portletKey: 'services',
      portletLabel: servicesLabel,
      includeRootChildren: SETUP_SERVICES_FIELDS,
      excludeRootChildren: [],
      groupKey: 'services'
    })
  }

  const splitFieldCards = (
    schema: string,
    groupKey: string,
    cards: SetupFieldCard[]
  ): void => {
    const original = nonManagement.find((scope) => scope.schema === schema)
    if (!original) return
    nonManagement.splice(nonManagement.indexOf(original), 1)
    for (const card of cards) {
      const label = isEnglish ? card.en : card.zh
      nonManagement.push({
        ...original,
        label,
        displayLabel: label,
        portletKey: card.key,
        portletLabel: label,
        includeRootChildren: card.fields,
        excludeRootChildren: [],
        groupKey
      })
    }
  }

  splitFieldCards('devices.entry.deviceconfig.system.device-telemetry', 'telemetry', SETUP_TELEMETRY_CARDS)
  splitFieldCards('devices.entry.deviceconfig.setting.ctd', 'content-id', SETUP_CONTENT_ID_CTD_CARDS)
  splitFieldCards('devices.entry.deviceconfig.setting.wildfire', 'wildfire', SETUP_WILDFIRE_CARDS)
  splitFieldCards('devices.entry.deviceconfig.setting.session', 'session', [
    { key: 'session-settings', en: 'Session Settings', zh: '会话设置', fields: SETUP_SESSION_SETTING_FIELDS },
    { key: 'session-timeouts', en: 'Session Timeouts', zh: '会话超时', fields: SETUP_SESSION_TIMEOUT_FIELDS }
  ])

  return [...nonManagement, ...managementScopes]
}
