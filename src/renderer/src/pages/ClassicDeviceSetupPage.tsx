import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Settings } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { SETUP_MANAGEMENT_PORTLET_ORDER, SETUP_PLACEHOLDER_CARDS, SETUP_TAB_GROUPS, SETUP_TAB_PORTLET_ORDER, setupDisplayLabel, setupGroupKey, setupPortlet } from '../lib/deviceSetupGroups'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { ClassicDeviceSetupInterfacesPanel } from './ClassicDeviceSetupInterfacesPanel'
import { ClassicDeviceOperationsPage } from './ClassicDeviceOperationsPage'
import { ClassicDeviceCertificatePanel } from './ClassicDeviceCertificatePanel'
import { CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceSetup.css'
import './ClassicDeviceSetupTabs.css'

const SETUP_ROUTE_EXCLUSIONS: Record<string, string[]> = {
  'devices.entry.deviceconfig.system': ['panorama', 'route', 'snmp-setting', 'ssh', 'device-telemetry', 'motd-and-banner', 'hsm-settings', 'accounting-server-profile', 'update-server', 'server-verification', 'dns-setting', 'fqdn-refresh-time', 'fqdn-stale-entry-timeout', 'secure-proxy-server', 'secure-proxy-port', 'secure-proxy-user', 'secure-proxy-password', 'ntp-servers', 'ip-address', 'netmask', 'default-gateway', 'ipv6-address', 'ipv6-default-gateway', 'speed-duplex', 'mtu', 'permitted-ip', 'service', 'authentication-profile', 'non-ui-authentication-profile', 'certificate-profile'],
  'devices.entry.deviceconfig.setting.management': ['secure-conn-server', 'secure-conn-client', 'rule-require-tag', 'rule-require-description', 'rule-require-audit-comment', 'rule-fail-commit', 'rule-audit-comment-regex', 'rule-hit-count', 'appusage-policy', 'wildcard-topdown-match-mode', 'admin-lockout', 'admin-session', 'idle-timeout', 'api', 'quota-settings', 'max-rows-in-pdf-report', 'max-rows-in-csv-export', 'max-audit-versions', 'traffic-stop-on-logdb-full', 'enable-log-high-dp-load', 'support-utf8-for-log-output', 'audit-tracking', 'hostname-type-in-syslog', 'log-revert-operations', 'threat-vault-access', 'report-run-time', 'report-expiration-period', 'disable-predefined-reports'],
  'devices.entry.deviceconfig.setting': [
    'nat', 'jumbo-frame', 'icmpv6-rate-limit', 'nat64', 'packet', 'util', 'pan-url-db', 'hawkeye',
    'global-protect', 'l3-service', 'captive-portal', 'application', 'autofocus', 'wildfire', 'ctd',
    'inline-url-setting', 'inline-spyware-setting', 'inline-wf-setting', 'ssl-decrypt', 'session', 'tcp',
    'zip', 'http2', 'dns-over-https', 'pow', 'config', 'logging', 'management', 'logrcvr', 'vpn',
    'custom-logo', 'iot', 'cloudapp', 'cloud-userid', 'dhcp-syslog-server'
  ]
}

const SETUP_LOGGING_FIELDS = ['quota-settings', 'max-rows-in-pdf-report', 'max-rows-in-csv-export', 'max-audit-versions', 'traffic-stop-on-logdb-full', 'enable-log-high-dp-load', 'support-utf8-for-log-output', 'audit-tracking', 'hostname-type-in-syslog', 'log-revert-operations', 'threat-vault-access', 'report-run-time', 'report-expiration-period', 'disable-predefined-reports']

const SETUP_POLICY_RULEBASE_FIELDS = ['rule-require-tag', 'rule-require-description', 'rule-require-audit-comment', 'rule-fail-commit', 'rule-audit-comment-regex', 'rule-hit-count', 'appusage-policy', 'wildcard-topdown-match-mode']

const SETUP_AUTH_SYSTEM_FIELDS = ['authentication-profile', 'non-ui-authentication-profile', 'certificate-profile']
const SETUP_AUTH_MANAGEMENT_FIELDS = ['admin-lockout', 'admin-session', 'idle-timeout', 'api']

const SETUP_MANAGEMENT_INTERFACE_FIELDS = ['ip-address', 'netmask', 'default-gateway', 'ipv6-address', 'ipv6-default-gateway', 'speed-duplex', 'mtu', 'permitted-ip', 'service']

const SETUP_SERVICES_FIELDS = ['update-server', 'server-verification', 'dns-setting', 'fqdn-refresh-time', 'fqdn-stale-entry-timeout', 'secure-proxy-server', 'secure-proxy-port', 'secure-proxy-user', 'secure-proxy-password', 'ntp-servers']

interface SetupFieldCard {
  key: string
  en: string
  zh: string
  fields: string[]
}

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

export function ClassicDeviceSetupPage(): JSX.Element {
  const { language, session, intent } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const page = useMemo(() => findWebUiPage('device/setup'), [])
  const scopes = useMemo(() => {
    if (!page) return []
    const base = (page.scopes ?? []).flatMap((scope) => {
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
        includeRootChildren: undefined as string[] | undefined,
        showRootLeaves: true,
        checkboxBooleans: true,
        inlineRootLabels: true,
        custom: undefined as 'device-certificate' | undefined,
        groupKey: setupGroupKey(scope.label)
      }]
    })
    const system = base.find((scope) => scope.schema === 'devices.entry.deviceconfig.system')
    if (system) {
      const interfaceLabel = isEnglish ? 'Management Interface' : '管理接口'
      base.splice(base.indexOf(system) + 1, 0, {
        ...system,
        label: interfaceLabel,
        displayLabel: interfaceLabel,
        portletKey: 'general-settings',
        portletLabel: isEnglish ? 'General Settings' : '常规设置',
        includeRootChildren: SETUP_MANAGEMENT_INTERFACE_FIELDS,
        excludeRootChildren: []
      })
    }
    const systemForAccounting = base.find((scope) => scope.schema === 'devices.entry.deviceconfig.system')
    if (systemForAccounting) {
      const accountingLabel = isEnglish ? 'Accounting Server Settings' : '计费服务器设置'
      base.splice(base.indexOf(systemForAccounting) + 1, 0, {
        ...systemForAccounting,
        label: accountingLabel,
        displayLabel: accountingLabel,
        portletKey: 'accounting-server-settings',
        portletLabel: accountingLabel,
        includeRootChildren: ['accounting-server-profile'],
        excludeRootChildren: []
      })
    }
    const managementInterface = base.find((scope) => scope.schema === 'devices.entry.deviceconfig.system' && scope.includeRootChildren === SETUP_MANAGEMENT_INTERFACE_FIELDS)
    if (managementInterface) {
      const certificateLabel = isEnglish ? 'Device Certificate' : '设备证书'
      base.splice(base.indexOf(managementInterface) + 1, 0, {
        label: certificateLabel,
        displayLabel: certificateLabel,
        portletKey: 'device-certificate',
        portletLabel: certificateLabel,
        schema: '__device-certificate',
        steps: [],
        excludeRootChildren: [],
        includeRootChildren: undefined,
        showRootLeaves: false,
        checkboxBooleans: false,
        inlineRootLabels: false,
        custom: 'device-certificate' as const,
        groupKey: 'management'
      })
    }
    const management = base.find((scope) => scope.schema === 'devices.entry.deviceconfig.setting.management')
    if (management) {
      const authLabel = isEnglish ? 'Authentication Settings' : '身份验证设置'
      const rulebaseLabel = isEnglish ? 'Policy Rulebase Settings' : '策略规则库设置'
      base.splice(base.indexOf(management) + 1, 0, {
        ...management,
        label: rulebaseLabel,
        displayLabel: rulebaseLabel,
        portletKey: 'policy-rulebase-settings',
        portletLabel: rulebaseLabel,
        includeRootChildren: SETUP_POLICY_RULEBASE_FIELDS,
        excludeRootChildren: []
      })
      base.splice(base.indexOf(management) + 1, 0, {
        ...management,
        label: authLabel,
        displayLabel: authLabel,
        portletKey: 'authentication-settings',
        portletLabel: authLabel,
        includeRootChildren: SETUP_AUTH_MANAGEMENT_FIELDS,
        excludeRootChildren: []
      })
      const loggingLabel = isEnglish ? 'Logging and Reporting Settings' : '记录和报告设置'
      base.splice(base.indexOf(management) + 1, 0, {
        ...management,
        label: loggingLabel,
        displayLabel: loggingLabel,
        portletKey: 'logging-settings',
        portletLabel: loggingLabel,
        includeRootChildren: SETUP_LOGGING_FIELDS,
        excludeRootChildren: []
      })
    }
    const systemAuth = base.find((scope) => scope.schema === 'devices.entry.deviceconfig.system')
    if (systemAuth) {
      const authLabel = isEnglish ? 'Authentication Settings' : '身份验证设置'
      base.splice(base.indexOf(systemAuth) + 1, 0, {
        ...systemAuth,
        label: authLabel,
        displayLabel: authLabel,
        portletKey: 'authentication-settings',
        portletLabel: authLabel,
        includeRootChildren: SETUP_AUTH_SYSTEM_FIELDS,
        excludeRootChildren: []
      })
    }
    const servicesSource = base.find((scope) =>
      scope.schema === 'devices.entry.deviceconfig.system' &&
      scope.portletKey === 'general-settings' &&
      scope.groupKey === 'management' &&
      !scope.includeRootChildren
    )
    if (servicesSource) {
      const servicesLabel = isEnglish ? 'Services' : '服务'
      base.push({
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
      const original = base.find((scope) => scope.schema === schema)
      if (!original) return
      base.splice(base.indexOf(original), 1)
      for (const card of cards) {
        const label = isEnglish ? card.en : card.zh
        base.push({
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
    return base
  }, [isEnglish, page, vsys])
  const groups = useMemo(() => {
    const base = SETUP_TAB_GROUPS
      .map((group) => ({ ...group, scopes: scopes.filter((scope) => scope.groupKey === group.key) }))
      .filter((group) => group.scopes.length > 0)
    const operations = { key: 'operations', title: 'Operations', titleZh: '操作', match: () => false, scopes: [] as typeof base[number]['scopes'] }
    const interfaces = { key: 'interfaces', title: 'Interfaces', titleZh: '接口', match: () => false, scopes: [] as typeof base[number]['scopes'] }
    const managementIndex = base.findIndex((group) => group.key === 'management')
    base.splice(managementIndex >= 0 ? managementIndex + 1 : 0, 0, operations)
    const servicesIndex = base.findIndex((group) => group.key === 'services')
    base.splice(servicesIndex >= 0 ? servicesIndex + 1 : base.length, 0, interfaces)
    if (!base.some((group) => group.key === 'dlp')) {
      base.push({ key: 'dlp', title: 'DLP', titleZh: 'DLP', match: () => false, scopes: [] as typeof base[number]['scopes'] })
    }
    return base
  }, [scopes])
  const [selectedGroup, setSelectedGroup] = useState('management')
  const [selected, setSelected] = useState(0)
  const [managementExpanded, setManagementExpanded] = useState(false)
  useEffect(() => {
    if (intent?.name !== 'snmp-setup') return
    const managementScopes = scopes.filter((scope) => scope.groupKey === 'management')
    const target = managementScopes.find((scope) => scope.schema.endsWith('snmp-setting'))
    if (!target) return
    const portletKey = target.portletKey ?? target.schema
    const order = new Map(SETUP_MANAGEMENT_PORTLET_ORDER.map((key, index) => [key, index]))
    const portletKeys = [...new Set(managementScopes.map((scope) => scope.portletKey ?? scope.schema))]
      .sort((left, right) => (order.get(left) ?? 999) - (order.get(right) ?? 999))
    const index = portletKeys.indexOf(portletKey)
    if (index < 0) return
    setSelectedGroup('management')
    setManagementExpanded(false)
    setSelected(index)
  }, [intent, scopes])

  useEffect(() => {
    if (groups.length > 0 && !groups.some((group) => group.key === selectedGroup)) {
      setSelectedGroup(groups[0].key)
      setSelected(0)
    }
  }, [groups, selectedGroup])

  const activeGroup = groups.find((group) => group.key === selectedGroup) ?? groups[0]
  const visibleScopes = activeGroup?.scopes ?? []
  const active = visibleScopes[Math.min(selected, Math.max(visibleScopes.length - 1, 0))]
  const isManagement = activeGroup?.key === 'management'
  const isAllManagement = isManagement && visibleScopes.length > 1 && managementExpanded
  const isInterfaces = activeGroup?.key === 'interfaces'
  const isOperations = activeGroup?.key === 'operations'
  const tabPortlets = useMemo(() => {
    const portlets = new Map<string, { key: string; label: string; scopes: typeof visibleScopes; note?: string }>()
    for (const scope of visibleScopes) {
      const key = scope.portletKey ?? scope.schema
      const label = scope.portletLabel ?? scope.displayLabel
      const existing = portlets.get(key)
      if (existing) existing.scopes.push(scope)
      else portlets.set(key, { key, label, scopes: [scope] })
    }
    for (const card of SETUP_PLACEHOLDER_CARDS) {
      if (card.groupKey !== activeGroup?.key || portlets.has(card.key)) continue
      portlets.set(card.key, {
        key: card.key,
        label: isEnglish ? card.en : card.zh,
        scopes: [],
        note: isEnglish ? card.noteEn : card.noteZh
      })
    }
    const orderKeys = activeGroup?.key === 'management'
      ? SETUP_MANAGEMENT_PORTLET_ORDER
      : SETUP_TAB_PORTLET_ORDER[activeGroup?.key ?? ''] ?? []
    const order = new Map(orderKeys.map((key, index) => [key, index]))
    return [...portlets.values()].sort((left, right) => (order.get(left.key) ?? 999) - (order.get(right.key) ?? 999))
  }, [activeGroup?.key, isEnglish, visibleScopes])
  const activePortlet = !isAllManagement
    ? tabPortlets[Math.min(selected, Math.max(tabPortlets.length - 1, 0))]
    : null
  if (!page || (!active && tabPortlets.length === 0 && !isInterfaces && !isOperations)) {
    return (
      <div className="cwui-page cwui-device-setup-page">
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Unable to map the Device Setup page to a configuration scope.' : '无法将 Device Setup 页面映射到配置作用域。'}
        </div>
      </div>
    )
  }

  return (
    <div className="cwui-page cwui-device-setup-page">
      <CwPageTabs
        items={groups.map((group) => ({ key: group.key, label: isEnglish ? group.title : group.titleZh }))}
        active={activeGroup?.key ?? selectedGroup}
        onChange={(key) => { setSelectedGroup(key); setSelected(0) }}
      />
      {isManagement && visibleScopes.length > 1 ? (
        <div className="cwui-setup-toolbar">
          <button type="button" className="cwui-btn" onClick={() => setManagementExpanded((value) => !value)}>
            {managementExpanded ? (isEnglish ? 'Compact Sections' : '紧凑视图') : (isEnglish ? 'Show All Sections' : '展开全部分区')}
          </button>
        </div>
      ) : null}
      {isAllManagement ? (
        <div className="cwui-setup-allgrid">
          {tabPortlets.map((portlet) => (
            <section className="cwui-setup-sectionscope" key={`${page.id}:${portlet.key}:all`}>
              <div className="cwui-section-title">{portlet.label}</div>
              {portlet.scopes.map((scope) => (
                scope.custom === 'device-certificate' ? (
                  <ClassicDeviceCertificatePanel key={`${page.id}:${scope.portletKey}:all`} />
                ) : (
                  <WebUiScopeEditor
                    key={`${page.id}:${scope.schema}:all`}
                    pageId={`${page.id}:${scope.schema}:all`}
                    scopeLabel={scope.displayLabel}
                    steps={scope.steps}
                    excludeRootChildren={scope.excludeRootChildren}
                    includeRootChildren={scope.includeRootChildren}
                    showRootLeaves={scope.showRootLeaves}
                    checkboxBooleans={scope.checkboxBooleans}
                    hideRootTitle
                    inlineRootLabels={scope.inlineRootLabels}
                    classic
                  />
                )
              ))}
            </section>
          ))}
        </div>
      ) : null}
      {!isAllManagement && !isInterfaces && !isOperations && tabPortlets.length > 0 ? (
        activeGroup?.key === 'management' ? (
          <div className="cwui-setup-portal" role="tablist" aria-label={isEnglish ? 'Management sections' : '管理分区'}>
            {tabPortlets.map((portlet, index) => (
              <button
                key={portlet.key}
                type="button"
                role="tab"
                aria-selected={selected === index}
                className={`cwui-setup-card ${selected === index ? 'is-active' : ''}`}
                onClick={() => setSelected(index)}
              >
                <span className="cwui-setup-card-title">{portlet.label}</span>
                <span className="cwui-setup-card-action" title={isEnglish ? 'Edit' : '编辑'}><Settings size={14} aria-hidden="true" /></span>
              </button>
            ))}
          </div>
        ) : (
          <div className="cwui-setup-tabcards" role="tablist" aria-label={isEnglish ? `${activeGroup?.title ?? 'Setup'} sections` : `${activeGroup?.titleZh ?? '设置'}分区`}>
            {tabPortlets.map((portlet, index) => (
              <button
                key={portlet.key}
                type="button"
                role="tab"
                aria-selected={selected === index}
                className={`cwui-setup-tabcard ${selected === index ? 'is-active' : ''}`}
                onClick={() => setSelected(index)}
              >
                <span className="cwui-setup-tabcard-title">{portlet.label}</span>
                <span className="cwui-setup-tabcard-action" title={isEnglish ? 'Open' : '打开'}><Settings size={14} aria-hidden="true" /></span>
              </button>
            ))}
          </div>
        )
      ) : null}
      {isInterfaces ? (
        <ClassicDeviceSetupInterfacesPanel />
      ) : isOperations ? (
        <ClassicDeviceOperationsPage />
      ) : !isAllManagement && activePortlet ? (
        <>
          {activePortlet.scopes.map((scope) => (
            scope.custom === 'device-certificate' ? (
              <ClassicDeviceCertificatePanel key={`${page.id}:${scope.portletKey}:compact`} />
            ) : (
              <WebUiScopeEditor
                key={`${page.id}:${scope.schema}:compact`}
                pageId={`${page.id}:${scope.schema}:compact`}
                scopeLabel={scope.displayLabel}
                steps={scope.steps}
                excludeRootChildren={scope.excludeRootChildren}
                includeRootChildren={scope.includeRootChildren}
                showRootLeaves={scope.showRootLeaves}
                checkboxBooleans={scope.checkboxBooleans}
                hideRootTitle
                inlineRootLabels={scope.inlineRootLabels}
                classic
              />
            )
          ))}
          {activePortlet.scopes.length === 0 && activePortlet.note ? (
            <fieldset className="cwui-fieldset cwui-setup-placeholder">
              <legend>{activePortlet.label}</legend>
              <div className="cwui-acl-help">{activePortlet.note}</div>
            </fieldset>
          ) : null}
        </>
      ) : !isAllManagement && active ? (
        <WebUiScopeEditor
          key={`${page.id}:${active.schema}`}
          pageId={`${page.id}:${active.schema}`}
          scopeLabel={active.displayLabel}
          steps={active.steps}
          excludeRootChildren={active.excludeRootChildren}
          includeRootChildren={active.includeRootChildren}
          showRootLeaves={active.showRootLeaves}
          checkboxBooleans={active.checkboxBooleans}
          inlineRootLabels={active.inlineRootLabels}
          classic
        />
      ) : null}
    </div>
  )
}
