import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Settings } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { SETUP_MANAGEMENT_PORTLET_ORDER, SETUP_TAB_GROUPS, setupDisplayLabel, setupGroupKey, setupPortlet } from '../lib/deviceSetupGroups'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { ClassicDeviceSetupInterfacesPanel } from './ClassicDeviceSetupInterfacesPanel'
import { ClassicDeviceOperationsPage } from './ClassicDeviceOperationsPage'
import { ClassicDeviceCertificatePanel } from './ClassicDeviceCertificatePanel'
import { CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceSetup.css'

const SETUP_ROUTE_EXCLUSIONS: Record<string, string[]> = {
  'devices.entry.deviceconfig.system': ['panorama', 'route', 'snmp-setting', 'ssh', 'device-telemetry', 'motd-and-banner', 'hsm-settings', 'accounting-server-profile', 'ip-address', 'netmask', 'default-gateway', 'ipv6-address', 'ipv6-default-gateway', 'speed-duplex', 'mtu', 'permitted-ip', 'service', 'authentication-profile', 'non-ui-authentication-profile', 'certificate-profile'],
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
  const managementPortlets = useMemo(() => {
    const portlets = new Map<string, { key: string; label: string; scopes: typeof visibleScopes }>()
    for (const scope of visibleScopes) {
      const key = scope.portletKey ?? scope.schema
      const label = scope.portletLabel ?? scope.displayLabel
      const existing = portlets.get(key)
      if (existing) existing.scopes.push(scope)
      else portlets.set(key, { key, label, scopes: [scope] })
    }
    const order = new Map(SETUP_MANAGEMENT_PORTLET_ORDER.map((key, index) => [key, index]))
    return [...portlets.values()].sort((left, right) => (order.get(left.key) ?? 999) - (order.get(right.key) ?? 999))
  }, [visibleScopes])
  const activePortlet = isManagement && !isAllManagement
    ? managementPortlets[Math.min(selected, Math.max(managementPortlets.length - 1, 0))]
    : null
  const isInterfaces = activeGroup?.key === 'interfaces'
  const isOperations = activeGroup?.key === 'operations'
  if (!page || (!active && !isInterfaces && !isOperations)) {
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
          {managementPortlets.map((portlet) => (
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
      {!isAllManagement && visibleScopes.length > 1 && activeGroup?.key === 'management' ? (
        <div className="cwui-setup-portal" role="tablist" aria-label={isEnglish ? 'Management sections' : '管理分区'}>
          {managementPortlets.map((portlet, index) => (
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
      ) : !isAllManagement && visibleScopes.length > 1 ? (
        <CwPageTabs
          items={visibleScopes.map((scope, index) => ({ key: String(index), label: scope.displayLabel }))}
          active={String(selected)}
          onChange={(key) => setSelected(Number(key))}
        />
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
