import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Trash2
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { validateGpAuthOverride } from '../lib/gpAuthOverride'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import {
  GpClientAuthEditor,
  GpTunnelConfigEditor,
  validateGpTunnelSourceRegions,
  GP_OS_OPTIONS,
  applyGpLocalAddress,
  buildGpClientAuthNode,
  buildGpTunnelConfigsNode,
  collectGpInterfaceNames,
  collectTunnelNames,
  gpChild,
  gpEntryNames,
  gpReadBool,
  gpReadText,
  gpRemoveChildren,
  gpSetBool,
  gpSetText,
  readGpClientAuthRows,
  readGpLocalAddress,
  readGpTunnelConfigRows,
  type GpClientAuthRow,
  type GpTunnelConfigRow
} from './gpShared'
import './GlobalProtectGatewaysPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const IP_FAMILIES = [
  { value: 'ipv4', label: 'IPv4 Only', labelZh: '仅 IPv4' },
  { value: 'ipv6', label: 'IPv6 Only', labelZh: '仅 IPv6' },
  { value: 'ipv4_ipv6', label: 'IPv4 and IPv6', labelZh: 'IPv4 与 IPv6' }
]

export interface HipNotificationRow {
  key: string
  name: string
  matchMessage: string
  matchShowAs: 'system-tray-balloon' | 'pop-up-message'
  matchIncludeAppList: boolean
  notMatchMessage: string
  notMatchShowAs: 'system-tray-balloon' | 'pop-up-message'
}

export interface GatewayEditor {
  isNew: boolean
  originalName: string
  name: string
  localInterface: string
  ipFamily: string
  localIp: string
  sslProfile: string
  certProfile: string
  remoteUserTunnel: string
  satelliteTunnel: string
  tunnelMode: boolean
  logSuccess: boolean
  logFail: boolean
  logSetting: string
  blockQuarantined: boolean
  clientAuthRows: GpClientAuthRow[]
  tunnelConfigRows: GpTunnelConfigRow[]
  roleLoginUnit: 'days' | 'hours' | 'minutes'
  roleLoginValue: string
  roleInactivityLogout: string
  roleLifetimeNotifyPrior: string
  roleLifetimeNotifyMessage: string
  roleInactivityNotifyPrior: string
  roleInactivityNotifyMessage: string
  roleAdminLogoutNotify: boolean
  roleAdminLogoutNotifyMessage: string
  disallowAutoRestoration: boolean
  sourceIpEnforcement: boolean
  sourceIpChoice: 'default' | 'custom'
  sourceIpv4Netmask: string
  sourceIpv6Netmask: string
  gpDhcpEnabled: boolean
  gpDhcpTimeout: string
  gpDhcpRetries: string
  networkMaxUser: string
  networkIpsecEnabled: boolean
  networkGpIpsecCryptoProfile: string
  networkIpPools: string
  networkThirdPartyEnabled: boolean
  networkThirdPartyGroupName: string
  networkThirdPartyGroupPassword: string
  networkThirdPartyPasswordSet: boolean
  networkThirdPartyRekeyNoAuth: boolean
  networkClientInheritanceSource: string
  networkClientDnsPrimary: string
  networkClientDnsSecondary: string
  networkClientWinsPrimary: string
  networkClientWinsSecondary: string
  networkClientDnsSuffixInherited: boolean
  networkClientDnsSuffixes: string
  networkExcludeVideoTraffic: boolean
  networkExcludeVideoApplications: string
  siteConfigRefresh: string
  siteIpPools: string
  siteInheritanceSource: string
  siteDnsPrimary: string
  siteDnsSecondary: string
  siteDnsSuffixInherited: boolean
  siteDnsSuffixes: string
  siteSplitRoutes: string
  siteTunnelMonitorEnabled: boolean
  siteTunnelMonitorDestination: string
  siteTunnelMonitorDestination6: string
  siteTunnelMonitorProfile: string
  siteIpsecCryptoProfile: string
  siteAcceptPublishedRoutes: boolean
  siteValidNetworks: string
  siteAntiReplay: boolean
  siteCopyTos: boolean
  hipNotifications: HipNotificationRow[]
  entry: XmlElement | null
}

function readRoleEntry(entry: XmlElement | null | undefined): XmlElement | null {
  const roles = gpChild(entry, 'roles')
  return roles?.children.find((child) => child.tag === 'entry') ?? null
}

export function readEditor(entry: XmlElement): Omit<GatewayEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const local = readGpLocalAddress(entry)
  const remoteUserTunnel = gpReadText(entry, 'remote-user-tunnel')
  return {
    localInterface: local.localInterface,
    ipFamily: local.ipFamily,
    localIp: local.localIp,
    sslProfile: gpReadText(entry, 'ssl-tls-service-profile'),
    certProfile: gpReadText(entry, 'certificate-profile'),
    remoteUserTunnel,
    satelliteTunnel: gpReadText(entry, 'satellite-tunnel'),
    tunnelMode: gpReadBool(entry, 'tunnel-mode', Boolean(remoteUserTunnel)),
    logSuccess: gpReadBool(entry, 'log-success'),
    logFail: gpReadBool(entry, 'log-fail', true),
    logSetting: gpReadText(entry, 'log-setting'),
    blockQuarantined: gpReadBool(entry, 'block-quarantined-devices', true),
    clientAuthRows: readGpClientAuthRows(entry),
    tunnelConfigRows: readGpTunnelConfigRows(entry),
    hipNotifications: readHipNotifications(entry),
    ...defaultNetworkBinding(),
    ...defaultSiteClient(),
    ...readAdvancedSettings(entry)
  }
}

function nextHipKey(): string {
  return `hip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function readHipShowAs(node: XmlElement | null): 'system-tray-balloon' | 'pop-up-message' {
  return gpReadText(node, 'show-notification-as') === 'pop-up-message' ? 'pop-up-message' : 'system-tray-balloon'
}

function readHipNotifications(entry: XmlElement): HipNotificationRow[] {
  const container = gpChild(entry, 'hip-notification')
  return (container?.children ?? [])
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => {
      const match = gpChild(item, 'match-message')
      const notMatch = gpChild(item, 'not-match-message')
      return {
        key: nextHipKey(),
        name: item.attributes.name ?? '',
        matchMessage: gpReadText(match, 'message'),
        matchShowAs: readHipShowAs(match),
        matchIncludeAppList: gpReadBool(match, 'include-app-list'),
        notMatchMessage: gpReadText(notMatch, 'message'),
        notMatchShowAs: readHipShowAs(notMatch)
      }
    })
}

function readAdvancedSettings(entry: XmlElement): Pick<GatewayEditor,
  'roleLoginUnit' | 'roleLoginValue' | 'roleInactivityLogout' | 'roleLifetimeNotifyPrior' |
  'roleLifetimeNotifyMessage' | 'roleInactivityNotifyPrior' | 'roleInactivityNotifyMessage' |
  'roleAdminLogoutNotify' | 'roleAdminLogoutNotifyMessage' | 'disallowAutoRestoration' |
  'sourceIpEnforcement' | 'sourceIpChoice' | 'sourceIpv4Netmask' | 'sourceIpv6Netmask' |
  'gpDhcpEnabled' | 'gpDhcpTimeout' | 'gpDhcpRetries'> {
  const role = readRoleEntry(entry)
  const loginLifetime = role ? gpChild(role, 'login-lifetime') : null
  let roleLoginUnit: 'days' | 'hours' | 'minutes' = 'days'
  let roleLoginValue = '30'
  for (const unit of ['days', 'hours', 'minutes'] as const) {
    const value = gpReadText(loginLifetime, unit)
    if (value) {
      roleLoginUnit = unit
      roleLoginValue = value
      break
    }
  }
  const security = gpChild(entry, 'security-restrictions')
  const enforcement = security ? gpChild(security, 'source-ip-enforcement') : null
  const custom = enforcement ? gpChild(enforcement, 'custom') : null
  const dhcpEntry = gpChild(entry, 'gp-gw-dhcp')?.children.find((child) => child.tag === 'entry') ?? null
  return {
    roleLoginUnit,
    roleLoginValue,
    roleInactivityLogout: gpReadText(role, 'inactivity-logout'),
    roleLifetimeNotifyPrior: gpReadText(role, 'lifetime-notify-prior') || '30',
    roleLifetimeNotifyMessage: gpReadText(role, 'lifetime-notify-message'),
    roleInactivityNotifyPrior: gpReadText(role, 'inactivity-notify-prior') || '30',
    roleInactivityNotifyMessage: gpReadText(role, 'inactivity-notify-message'),
    roleAdminLogoutNotify: gpReadBool(role, 'admin-logout-notify'),
    roleAdminLogoutNotifyMessage: gpReadText(role, 'admin-logout-notify-message'),
    disallowAutoRestoration: gpReadBool(security, 'disallow-automatic-restoration'),
    sourceIpEnforcement: gpReadBool(enforcement, 'enable'),
    sourceIpChoice: custom ? 'custom' : 'default',
    sourceIpv4Netmask: gpReadText(custom, 'source-ipv4-netmask') || '32',
    sourceIpv6Netmask: gpReadText(custom, 'source-ipv6-netmask') || '128',
    gpDhcpEnabled: gpReadBool(dhcpEntry, 'enable-dhcp'),
    gpDhcpTimeout: gpReadText(dhcpEntry, 'dhcp-timeout') || '5',
    gpDhcpRetries: gpReadText(dhcpEntry, 'retry-times') || '0'
  }
}

export function defaultEditor(): Omit<GatewayEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    localInterface: '',
    ipFamily: 'ipv4',
    localIp: '',
    sslProfile: '',
    certProfile: '',
    remoteUserTunnel: '',
    satelliteTunnel: '',
    tunnelMode: false,
    logSuccess: false,
    logFail: true,
    logSetting: '',
    blockQuarantined: true,
    clientAuthRows: [],
    tunnelConfigRows: [],
    roleLoginUnit: 'days',
    roleLoginValue: '30',
    roleInactivityLogout: '',
    roleLifetimeNotifyPrior: '30',
    roleLifetimeNotifyMessage: '',
    roleInactivityNotifyPrior: '30',
    roleInactivityNotifyMessage: '',
    roleAdminLogoutNotify: false,
    roleAdminLogoutNotifyMessage: '',
    disallowAutoRestoration: false,
    sourceIpEnforcement: false,
    sourceIpChoice: 'default',
    sourceIpv4Netmask: '32',
    sourceIpv6Netmask: '128',
    gpDhcpEnabled: false,
    gpDhcpTimeout: '5',
    gpDhcpRetries: '0',
    ...defaultNetworkBinding(),
    ...defaultSiteClient(),
    hipNotifications: []
  }
}

export function applyEditor(editor: GatewayEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  const existing = editor.isNew ? null : editor.entry
  applyGpLocalAddress(entry, existing, {
    localInterface: editor.localInterface.trim(),
    ipFamily: editor.ipFamily,
    localIp: editor.localIp.trim()
  })
  gpSetText(entry, 'ssl-tls-service-profile', editor.sslProfile.trim())
  gpSetText(entry, 'certificate-profile', editor.certProfile.trim())
  gpSetBool(entry, 'tunnel-mode', editor.tunnelMode)
  if (editor.tunnelMode) {
    gpSetText(entry, 'remote-user-tunnel', editor.remoteUserTunnel.trim())
    gpSetText(entry, 'satellite-tunnel', editor.satelliteTunnel.trim())
  } else {
    gpRemoveChildren(entry, 'remote-user-tunnel')
    gpRemoveChildren(entry, 'satellite-tunnel')
  }
  gpSetBool(entry, 'log-success', editor.logSuccess)
  gpSetBool(entry, 'log-fail', editor.logFail)
  gpSetText(entry, 'log-setting', editor.logSetting.trim())
  gpSetBool(entry, 'block-quarantined-devices', editor.blockQuarantined)

  const existingAuth = existing ? gpChild(existing, 'client-auth') : null
  gpRemoveChildren(entry, 'client-auth')
  if (editor.clientAuthRows.length > 0) {
    entry.children.push(buildGpClientAuthNode(editor.clientAuthRows, existingAuth, false))
  }
  const existingRutc = existing ? gpChild(existing, 'remote-user-tunnel-configs') : null
  gpRemoveChildren(entry, 'remote-user-tunnel-configs')
  if (editor.tunnelConfigRows.length > 0) {
    entry.children.push(buildGpTunnelConfigsNode(editor.tunnelConfigRows, existingRutc))
  }
  applyRoleSettings(entry, existing, editor)
  applySecurityRestrictions(entry, existing, editor)
  applyGpDhcp(entry, existing, editor)
  applyHipNotifications(entry, editor)
  return entry
}

function applyHipNotifications(entry: XmlElement, editor: GatewayEditor): void {
  gpRemoveChildren(entry, 'hip-notification')
  if (editor.hipNotifications.length === 0) return
  const container = emptyElement('hip-notification')
  for (const row of editor.hipNotifications) {
    const item = emptyElement('entry', { name: row.name.trim() })
    const matchMessage = row.matchMessage.trim()
    if (matchMessage || row.matchShowAs !== 'system-tray-balloon' || row.matchIncludeAppList) {
      const match = emptyElement('match-message')
      gpSetText(match, 'message', matchMessage)
      gpSetText(match, 'show-notification-as', row.matchShowAs)
      if (row.matchIncludeAppList) gpSetBool(match, 'include-app-list', true)
      item.children.push(match)
    }
    const notMatchMessage = row.notMatchMessage.trim()
    if (notMatchMessage || row.notMatchShowAs !== 'system-tray-balloon') {
      const notMatch = emptyElement('not-match-message')
      gpSetText(notMatch, 'message', notMatchMessage)
      gpSetText(notMatch, 'show-notification-as', row.notMatchShowAs)
      item.children.push(notMatch)
    }
    container.children.push(item)
  }
  entry.children.push(container)
}

function applyRoleSettings(entry: XmlElement, existing: XmlElement | null, editor: GatewayEditor): void {
  const existingRole = readRoleEntry(existing)
  const role = existingRole ? cloneElement(existingRole) : emptyElement('entry', { name: 'default' })
  role.attributes.name = 'default'
  gpRemoveChildren(role, 'login-lifetime')
  const lifetime = emptyElement('login-lifetime')
  gpSetText(lifetime, editor.roleLoginUnit, editor.roleLoginValue.trim())
  if (lifetime.children.length > 0) role.children.push(lifetime)
  gpSetText(role, 'inactivity-logout', editor.roleInactivityLogout.trim())
  gpSetText(role, 'lifetime-notify-prior', editor.roleLifetimeNotifyPrior.trim())
  gpSetText(role, 'lifetime-notify-message', editor.roleLifetimeNotifyMessage.trim())
  gpSetText(role, 'inactivity-notify-prior', editor.roleInactivityNotifyPrior.trim())
  gpSetText(role, 'inactivity-notify-message', editor.roleInactivityNotifyMessage.trim())
  gpSetBool(role, 'admin-logout-notify', editor.roleAdminLogoutNotify)
  gpSetText(role, 'admin-logout-notify-message', editor.roleAdminLogoutNotifyMessage.trim())
  gpRemoveChildren(entry, 'roles')
  const roles = emptyElement('roles')
  roles.children.push(role)
  entry.children.push(roles)
}

function applySecurityRestrictions(entry: XmlElement, existing: XmlElement | null, editor: GatewayEditor): void {
  const existingSecurity = existing ? gpChild(existing, 'security-restrictions') : null
  const security = existingSecurity ? cloneElement(existingSecurity) : emptyElement('security-restrictions')
  if (editor.disallowAutoRestoration) gpSetBool(security, 'disallow-automatic-restoration', true)
  else gpRemoveChildren(security, 'disallow-automatic-restoration')
  gpRemoveChildren(security, 'source-ip-enforcement')
  if (editor.sourceIpEnforcement) {
    const enforcement = emptyElement('source-ip-enforcement')
    gpSetBool(enforcement, 'enable', true)
    if (editor.sourceIpChoice === 'custom') {
      const custom = emptyElement('custom')
      gpSetText(custom, 'source-ipv4-netmask', editor.sourceIpv4Netmask.trim())
      gpSetText(custom, 'source-ipv6-netmask', editor.sourceIpv6Netmask.trim())
      enforcement.children.push(custom)
    } else {
      enforcement.children.push(emptyElement('default'))
    }
    security.children.push(enforcement)
  }
  gpRemoveChildren(entry, 'security-restrictions')
  if (security.children.length > 0) entry.children.push(security)
}

function applyGpDhcp(entry: XmlElement, existing: XmlElement | null, editor: GatewayEditor): void {
  const existingNode = existing ? gpChild(existing, 'gp-gw-dhcp') : null
  if (!editor.gpDhcpEnabled && !existingNode) {
    gpRemoveChildren(entry, 'gp-gw-dhcp')
    return
  }
  const node = existingNode ? cloneElement(existingNode) : emptyElement('gp-gw-dhcp')
  const existingEntry = node.children.find((child) => child.tag === 'entry') ?? null
  const dhcpEntry = existingEntry ? cloneElement(existingEntry) : emptyElement('entry')
  gpSetBool(dhcpEntry, 'enable-dhcp', editor.gpDhcpEnabled)
  gpSetText(dhcpEntry, 'dhcp-timeout', editor.gpDhcpTimeout.trim())
  gpSetText(dhcpEntry, 'retry-times', editor.gpDhcpRetries.trim())
  gpRemoveChildren(node, 'entry')
  node.children.push(dhcpEntry)
  gpRemoveChildren(entry, 'gp-gw-dhcp')
  entry.children.push(node)
}

export function validateGatewayAdvanced(editor: GatewayEditor, isEnglish: boolean): string | null {
  if (!editor.sslProfile.trim()) {
    return isEnglish ? 'Select an SSL/TLS service profile for the gateway.' : '请为网关选择 SSL/TLS 服务配置。'
  }
  if (editor.tunnelMode && !editor.remoteUserTunnel.trim() && !editor.satelliteTunnel.trim()) {
    return isEnglish ? 'Select a tunnel interface when tunnel mode is enabled.' : '启用隧道模式时请选择隧道接口。'
  }
  const loginValue = editor.roleLoginValue.trim()
  const loginRange = editor.roleLoginUnit === 'days' ? [1, 30] : editor.roleLoginUnit === 'hours' ? [2, 720] : [120, 43200]
  if (!/^\d+$/.test(loginValue) || Number(loginValue) < loginRange[0] || Number(loginValue) > loginRange[1]) {
    return isEnglish
      ? 'Login lifetime must be a whole number in range: days 1–30, hours 2–720, minutes 120–43200.'
      : '登录会话有效期必须是有效范围内的整数（天 1–30、小时 2–720、分钟 120–43200）。'
  }
  if (editor.roleInactivityLogout.trim() && (!/^\d+$/.test(editor.roleInactivityLogout.trim()) || Number(editor.roleInactivityLogout) < 5 || Number(editor.roleInactivityLogout) > 43200)) {
    return isEnglish ? 'Inactivity logout must be a whole number from 5 to 43200 minutes.' : '非活动注销时间必须是 5–43200 之间的整数（分钟）。'
  }
  for (const [value, labelZh, labelEn] of [
    [editor.roleLifetimeNotifyPrior, '会话到期提前通知时间', 'Lifetime notify prior'],
    [editor.roleInactivityNotifyPrior, '非活动注销提前通知时间', 'Inactivity notify prior']
  ] as const) {
    if (value.trim() && (!/^\d+$/.test(value.trim()) || Number(value) < 0 || Number(value) > 60)) {
      return isEnglish ? `${labelEn} must be a whole number from 0 to 60 minutes.` : `${labelZh}必须是 0–60 之间的整数（分钟）。`
    }
  }
  for (const [value, labelZh, labelEn] of [
    [editor.roleLifetimeNotifyMessage, '到期通知消息', 'Lifetime notification message'],
    [editor.roleInactivityNotifyMessage, '非活动通知消息', 'Inactivity notification message'],
    [editor.roleAdminLogoutNotifyMessage, '管理员注销消息', 'Admin logout notification message']
  ] as const) {
    if (value.trim().length > 127) {
      return isEnglish ? `${labelEn} can be up to 127 characters.` : `${labelZh}最多 127 个字符。`
    }
  }
  if (editor.sourceIpEnforcement && editor.sourceIpChoice === 'custom') {
    const v4 = editor.sourceIpv4Netmask.trim()
    const v6 = editor.sourceIpv6Netmask.trim()
    if (!/^\d+$/.test(v4) || Number(v4) > 32 || !/^\d+$/.test(v6) || Number(v6) > 128) {
      return isEnglish
        ? 'Source IP custom enforcement needs an IPv4 netmask from 0 to 32 and an IPv6 netmask from 0 to 128.'
        : '启用自定义源 IP 强制时，源 IPv4 掩码需为 0–32，源 IPv6 掩码需为 0–128。'
    }
  }
  if (editor.gpDhcpEnabled) {
    if (!/^\d+$/.test(editor.gpDhcpTimeout.trim()) || Number(editor.gpDhcpTimeout) < 1 || Number(editor.gpDhcpTimeout) > 120) {
      return isEnglish ? 'GP DHCP timeout must be a whole number from 1 to 120.' : 'GP DHCP 超时必须是 1–120 之间的整数。'
    }
    if (!/^\d+$/.test(editor.gpDhcpRetries.trim()) || Number(editor.gpDhcpRetries) > 5) {
      return isEnglish ? 'GP DHCP retries must be a whole number from 0 to 5.' : 'GP DHCP 重试次数必须是 0–5 之间的整数。'
    }
  }
  return null
}

export function validLocalIp(value: string): boolean {
  if (!value) return true
  const [address, mask, extra] = value.split('/')
  if (extra !== undefined || !address || !/^\d{1,3}$/.test(mask ?? '')) return false
  const prefix = Number(mask)
  if (address.includes(':')) return /^[0-9a-fA-F:]+$/.test(address) && prefix >= 0 && prefix <= 128
  const parts = address.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255) && prefix >= 0 && prefix <= 32
}

export function validPoolValue(value: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?$/.test(value)) return true
  if (/^\d{1,3}(\.\d{1,3}){3}-\d{1,3}(\.\d{1,3}){3}$/.test(value)) return true
  if (/^[0-9a-fA-F:]+\/\d{1,3}$/.test(value) && value.includes(':')) return true
  return false
}

export function validDnsValue(value: string): boolean {
  if (/^[0-9a-fA-F:]+$/.test(value) && value.includes(':')) return true
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

export function validName(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9._-]*$/.test(value) && value.length <= 31
}

export function defaultNetworkBinding(): Pick<GatewayEditor, 'networkMaxUser' | 'networkIpsecEnabled' | 'networkGpIpsecCryptoProfile' | 'networkIpPools' | 'networkThirdPartyEnabled' | 'networkThirdPartyGroupName' | 'networkThirdPartyGroupPassword' | 'networkThirdPartyPasswordSet' | 'networkThirdPartyRekeyNoAuth' | 'networkClientInheritanceSource' | 'networkClientDnsPrimary' | 'networkClientDnsSecondary' | 'networkClientWinsPrimary' | 'networkClientWinsSecondary' | 'networkClientDnsSuffixInherited' | 'networkClientDnsSuffixes' | 'networkExcludeVideoTraffic' | 'networkExcludeVideoApplications'> {
  return { networkMaxUser: '', networkIpsecEnabled: true, networkGpIpsecCryptoProfile: 'default', networkIpPools: '', networkThirdPartyEnabled: false, networkThirdPartyGroupName: '', networkThirdPartyGroupPassword: '', networkThirdPartyPasswordSet: false, networkThirdPartyRekeyNoAuth: true, networkClientInheritanceSource: '', networkClientDnsPrimary: '', networkClientDnsSecondary: '', networkClientWinsPrimary: '', networkClientWinsSecondary: '', networkClientDnsSuffixInherited: false, networkClientDnsSuffixes: '', networkExcludeVideoTraffic: false, networkExcludeVideoApplications: '' }
}

export function readNetworkBinding(binding: XmlElement | null | undefined): Pick<GatewayEditor, 'networkMaxUser' | 'networkIpsecEnabled' | 'networkGpIpsecCryptoProfile' | 'networkIpPools' | 'networkThirdPartyEnabled' | 'networkThirdPartyGroupName' | 'networkThirdPartyGroupPassword' | 'networkThirdPartyPasswordSet' | 'networkThirdPartyRekeyNoAuth' | 'networkClientInheritanceSource' | 'networkClientDnsPrimary' | 'networkClientDnsSecondary' | 'networkClientWinsPrimary' | 'networkClientWinsSecondary' | 'networkClientDnsSuffixInherited' | 'networkClientDnsSuffixes' | 'networkExcludeVideoTraffic' | 'networkExcludeVideoApplications'> {
  const ipsec = gpChild(binding, 'ipsec')
  const thirdParty = gpChild(ipsec, 'third-party-client')
  const client = gpChild(binding, 'client')
  const clientDns = gpChild(client, 'dns-server')
  const clientWins = gpChild(client, 'wins-server')
  const clientInheritance = gpChild(client, 'inheritance')
  const video = gpChild(client, 'exclude-video-traffic')
  return {
    networkMaxUser: gpReadText(binding, 'max-user'),
    networkIpsecEnabled: ipsec ? gpReadBool(ipsec, 'enable', true) : true,
    networkGpIpsecCryptoProfile: gpReadText(ipsec, 'ipsec-crypto-profile') || 'default',
    networkIpPools: siteMembers(gpChild(binding, 'ip-pool'), 'member').join(', '),
    networkThirdPartyEnabled: gpReadBool(thirdParty, 'enable'),
    networkThirdPartyGroupName: gpReadText(thirdParty, 'group-name'),
    networkThirdPartyGroupPassword: '',
    networkThirdPartyPasswordSet: Boolean(gpReadText(thirdParty, 'group-password')),
    networkThirdPartyRekeyNoAuth: gpReadBool(thirdParty, 'rekey-noauth', true),
    networkClientInheritanceSource: gpReadText(clientInheritance, 'source'),
    networkClientDnsPrimary: gpReadText(clientDns, 'primary'),
    networkClientDnsSecondary: gpReadText(clientDns, 'secondary'),
    networkClientWinsPrimary: gpReadText(clientWins, 'primary'),
    networkClientWinsSecondary: gpReadText(clientWins, 'secondary'),
    networkClientDnsSuffixInherited: gpReadBool(client, 'dns-suffix-inherited'),
    networkClientDnsSuffixes: siteMembers(gpChild(client, 'dns-suffix'), 'member').join(', '),
    networkExcludeVideoTraffic: gpReadBool(video, 'enabled'),
    networkExcludeVideoApplications: siteMembers(gpChild(video, 'applications'), 'member').join(', ')
  }
}

export function applyNetworkBinding(binding: XmlElement, editor: GatewayEditor): void {
  gpSetText(binding, 'max-user', editor.networkMaxUser.trim())
  const existingIpsec = gpChild(binding, 'ipsec')
  const ipsec = existingIpsec ? cloneElement(existingIpsec) : emptyElement('ipsec')
  gpSetBool(ipsec, 'enable', editor.networkIpsecEnabled)
  gpSetText(ipsec, 'ipsec-crypto-profile', editor.networkGpIpsecCryptoProfile.trim() || 'default')
  const existingThirdParty = gpChild(ipsec, 'third-party-client')
  const thirdParty = existingThirdParty ? cloneElement(existingThirdParty) : emptyElement('third-party-client')
  gpSetBool(thirdParty, 'enable', editor.networkThirdPartyEnabled)
  gpSetText(thirdParty, 'group-name', editor.networkThirdPartyGroupName.trim())
  const thirdPartyPassword = editor.networkThirdPartyGroupPassword.trim() || (existingThirdParty ? gpReadText(existingThirdParty, 'group-password') : '')
  gpSetText(thirdParty, 'group-password', thirdPartyPassword)
  gpSetBool(thirdParty, 'rekey-noauth', editor.networkThirdPartyRekeyNoAuth)
  gpRemoveChildren(ipsec, 'third-party-client')
  ipsec.children.push(thirdParty)
  gpRemoveChildren(binding, 'ipsec')
  binding.children.push(ipsec)
  const pools = buildSiteMembers('ip-pool', siteList(editor.networkIpPools))
  gpRemoveChildren(binding, 'ip-pool')
  if (pools) binding.children.push(pools)
  const existingClient = gpChild(binding, 'client')
  const client = existingClient ? cloneElement(existingClient) : emptyElement('client')
  const inheritanceSource = editor.networkClientInheritanceSource.trim()
  if (inheritanceSource) {
    const inheritance = gpChild(client, 'inheritance') ? cloneElement(gpChild(client, 'inheritance')!) : emptyElement('inheritance')
    gpSetText(inheritance, 'source', inheritanceSource)
    gpRemoveChildren(client, 'inheritance')
    client.children.push(inheritance)
  } else {
    gpRemoveChildren(client, 'inheritance')
  }
  const dnsPrimary = editor.networkClientDnsPrimary.trim()
  const dnsSecondary = editor.networkClientDnsSecondary.trim()
  if (dnsPrimary || dnsSecondary) {
    const dns = gpChild(client, 'dns-server') ? cloneElement(gpChild(client, 'dns-server')!) : emptyElement('dns-server')
    gpSetText(dns, 'primary', dnsPrimary)
    gpSetText(dns, 'secondary', dnsSecondary)
    gpRemoveChildren(client, 'dns-server')
    client.children.push(dns)
  } else {
    gpRemoveChildren(client, 'dns-server')
  }
  const winsPrimary = editor.networkClientWinsPrimary.trim()
  const winsSecondary = editor.networkClientWinsSecondary.trim()
  if (winsPrimary || winsSecondary) {
    const wins = gpChild(client, 'wins-server') ? cloneElement(gpChild(client, 'wins-server')!) : emptyElement('wins-server')
    gpSetText(wins, 'primary', winsPrimary)
    gpSetText(wins, 'secondary', winsSecondary)
    gpRemoveChildren(client, 'wins-server')
    client.children.push(wins)
  } else {
    gpRemoveChildren(client, 'wins-server')
  }
  gpSetBool(client, 'dns-suffix-inherited', editor.networkClientDnsSuffixInherited)
  const dnsSuffixes = buildSiteMembers('dns-suffix', siteList(editor.networkClientDnsSuffixes))
  gpRemoveChildren(client, 'dns-suffix')
  if (dnsSuffixes) client.children.push(dnsSuffixes)
  if (editor.networkExcludeVideoTraffic || siteList(editor.networkExcludeVideoApplications).length > 0) {
    const video = gpChild(client, 'exclude-video-traffic') ? cloneElement(gpChild(client, 'exclude-video-traffic')!) : emptyElement('exclude-video-traffic')
    gpSetBool(video, 'enabled', editor.networkExcludeVideoTraffic)
    const applications = buildSiteMembers('applications', siteList(editor.networkExcludeVideoApplications))
    gpRemoveChildren(video, 'applications')
    if (applications) video.children.push(applications)
    gpRemoveChildren(client, 'exclude-video-traffic')
    client.children.push(video)
  } else {
    gpRemoveChildren(client, 'exclude-video-traffic')
  }
  gpRemoveChildren(binding, 'client')
  if (client.children.length > 0) binding.children.push(client)
}

export function validateNetworkBinding(
  editor: GatewayEditor,
  isEnglish: boolean,
  gpIpsecProfiles: string[]
): string | null {
  if (!editor.tunnelMode || !editor.remoteUserTunnel.trim()) return null
  if (editor.networkMaxUser.trim()) {
    if (!/^\d+$/.test(editor.networkMaxUser.trim()) || Number(editor.networkMaxUser) < 1 || Number(editor.networkMaxUser) > 65535) {
      return isEnglish ? 'Maximum users must be a whole number from 1 to 65535.' : '最大用户数必须是 1–65535 之间的整数。'
    }
  }
  for (const pool of siteList(editor.networkIpPools)) {
    if (!validPoolValue(pool)) return isEnglish ? `Invalid client IP pool “${pool}”; use a CIDR or address range.` : `客户端 IP 地址池“${pool}”格式无效，请使用 CIDR 或地址范围。`
  }
  if (editor.networkThirdPartyEnabled) {
    if (!editor.networkThirdPartyGroupName.trim()) return isEnglish ? 'Enter the X-Auth group name.' : '请输入 X-Auth 组名称。'
    if (editor.networkThirdPartyGroupName.trim().length > 255) return isEnglish ? 'The X-Auth group name can be up to 255 characters.' : 'X-Auth 组名称最多 255 个字符。'
    if (!editor.networkThirdPartyGroupPassword.trim() && !editor.networkThirdPartyPasswordSet) {
      return isEnglish ? 'Enter the X-Auth group password.' : '请输入 X-Auth 组密码。'
    }
    if (editor.networkThirdPartyGroupPassword.trim().length > 255) return isEnglish ? 'The X-Auth group password can be up to 255 characters.' : 'X-Auth 组密码最多 255 个字符。'
  }
  if (!editor.networkGpIpsecCryptoProfile.trim()) return isEnglish ? 'Select a GlobalProtect IPSec crypto profile.' : '请选择 GlobalProtect IPSec 加密配置文件。'
  if (gpIpsecProfiles.length > 0 && !gpIpsecProfiles.includes(editor.networkGpIpsecCryptoProfile.trim())) {
    return isEnglish ? 'Select an existing GlobalProtect IPSec crypto profile.' : '请选择设备上已存在的 GlobalProtect IPSec 加密配置文件。'
  }
  for (const [label, value] of [
    ['Primary DNS', editor.networkClientDnsPrimary.trim()],
    ['Secondary DNS', editor.networkClientDnsSecondary.trim()],
    ['Primary WINS', editor.networkClientWinsPrimary.trim()],
    ['Secondary WINS', editor.networkClientWinsSecondary.trim()]
  ] as const) {
    if (value && !validDnsValue(value)) return isEnglish ? `${label} must be a valid IP address.` : `${label} 必须是有效的 IP 地址。`
  }
  return null
}

const NETWORK_BINDING_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/tunnel/global-protect-gateway`

export async function ensureGatewayNetworkBinding(editor: GatewayEditor, bindings: XmlElement[]): Promise<string> {
  if (!editor.tunnelMode || !editor.remoteUserTunnel.trim()) return ''
  const tunnelIface = editor.remoteUserTunnel.trim()
  const localInterface = editor.localInterface.trim()
  const bound = bindings.find((binding) => gpReadText(binding, 'tunnel-interface') === tunnelIface)
  if (bound) {
    const name = bound.attributes.name ?? ''
    const updated = cloneElement(bound)
    let targetLocal = gpChild(updated, 'local-address')
    if (!targetLocal) {
      targetLocal = emptyElement('local-address')
      updated.children.push(targetLocal)
    }
    gpSetText(targetLocal, 'interface', localInterface)
    applyNetworkBinding(updated, editor)
    await unwrap(
      window.pa.executeRawApi({
        action: 'edit',
        xpath: `${NETWORK_BINDING_BASE}/entry[@name='${name.replace(/'/g, '&apos;')}']`,
        element: serializeElement(updated)
      })
    )
    return name
  }
  const bindingName = `${editor.name.trim().slice(0, 31)}-N`
  const existingBinding = bindings.find((binding) => (binding.attributes.name ?? '') === bindingName)
  const binding = existingBinding ? cloneElement(existingBinding) : emptyElement('entry', { name: bindingName })
  gpSetText(binding, 'tunnel-interface', tunnelIface)
  let bindingLocal = gpChild(binding, 'local-address')
  if (!bindingLocal) {
    bindingLocal = emptyElement('local-address')
    binding.children.push(bindingLocal)
  }
  gpSetText(bindingLocal, 'interface', localInterface)
  applyNetworkBinding(binding, editor)
  await unwrap(
    window.pa.executeRawApi(
      existingBinding
        ? { action: 'edit', xpath: `${NETWORK_BINDING_BASE}/entry[@name='${bindingName.replace(/'/g, '&apos;')}']`, element: serializeElement(binding) }
        : { action: 'set', xpath: NETWORK_BINDING_BASE, element: serializeElement(binding) }
    )
  )
  return bindingName
}

export async function cleanupGatewayNetworkBindings(
  entries: XmlElement[],
  oldTunnel: string,
  bindings: XmlElement[],
  excludeGatewayName: string,
  keepBindingName: string
): Promise<void> {
  if (!oldTunnel) return
  const stillReferenced = entries.some((entry) =>
    (entry.attributes.name ?? '') !== excludeGatewayName &&
    gpReadText(entry, 'remote-user-tunnel') === oldTunnel &&
    gpReadBool(entry, 'tunnel-mode', Boolean(gpReadText(entry, 'remote-user-tunnel')))
  )
  if (stillReferenced) return
  for (const binding of bindings) {
    const name = binding.attributes.name ?? ''
    if (!name || name === keepBindingName) continue
    if (gpReadText(binding, 'tunnel-interface') !== oldTunnel) continue
    await unwrap(
      window.pa.executeRawApi({
        action: 'delete',
        xpath: `${NETWORK_BINDING_BASE}/entry[@name='${name.replace(/'/g, '&apos;')}']`
      })
    )
  }
}

function siteMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  return parent?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean) ?? []
}

function siteList(value: string): string[] {
  return value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)
}

export function defaultSiteClient(): Pick<GatewayEditor,
  'siteConfigRefresh' | 'siteIpPools' | 'siteInheritanceSource' | 'siteDnsPrimary' | 'siteDnsSecondary' |
  'siteDnsSuffixInherited' | 'siteDnsSuffixes' | 'siteSplitRoutes' | 'siteTunnelMonitorEnabled' |
  'siteTunnelMonitorDestination' | 'siteTunnelMonitorDestination6' | 'siteTunnelMonitorProfile' |
  'siteIpsecCryptoProfile' | 'siteAcceptPublishedRoutes' | 'siteValidNetworks' | 'siteAntiReplay' | 'siteCopyTos'> {
  return {
    siteConfigRefresh: '2',
    siteIpPools: '',
    siteInheritanceSource: '',
    siteDnsPrimary: '',
    siteDnsSecondary: '',
    siteDnsSuffixInherited: false,
    siteDnsSuffixes: '',
    siteSplitRoutes: '',
    siteTunnelMonitorEnabled: false,
    siteTunnelMonitorDestination: '',
    siteTunnelMonitorDestination6: '',
    siteTunnelMonitorProfile: '',
    siteIpsecCryptoProfile: 'default',
    siteAcceptPublishedRoutes: false,
    siteValidNetworks: '',
    siteAntiReplay: true,
    siteCopyTos: false
  }
}

export function readSiteClient(binding: XmlElement | null | undefined): Pick<GatewayEditor,
  'siteConfigRefresh' | 'siteIpPools' | 'siteInheritanceSource' | 'siteDnsPrimary' | 'siteDnsSecondary' |
  'siteDnsSuffixInherited' | 'siteDnsSuffixes' | 'siteSplitRoutes' | 'siteTunnelMonitorEnabled' |
  'siteTunnelMonitorDestination' | 'siteTunnelMonitorDestination6' | 'siteTunnelMonitorProfile' |
  'siteIpsecCryptoProfile' | 'siteAcceptPublishedRoutes' | 'siteValidNetworks' | 'siteAntiReplay' | 'siteCopyTos'> {
  const client = gpChild(binding, 'client')
  const dns = gpChild(client, 'dns-server')
  const monitor = gpChild(client, 'tunnel-monitor')
  const split = gpChild(client, 'split-tunneling')
  const inheritance = gpChild(client, 'inheritance')
  return {
    siteConfigRefresh: gpReadText(client, 'config-refresh-interval') || '2',
    siteIpPools: siteMembers(gpChild(client, 'ip-pool'), 'member').join(', '),
    siteInheritanceSource: gpReadText(inheritance, 'source'),
    siteDnsPrimary: gpReadText(dns, 'primary'),
    siteDnsSecondary: gpReadText(dns, 'secondary'),
    siteDnsSuffixInherited: gpReadBool(client, 'dns-suffix-inherited'),
    siteDnsSuffixes: siteMembers(gpChild(client, 'dns-suffix'), 'member').join(', '),
    siteSplitRoutes: siteMembers(gpChild(split, 'access-route'), 'member').join(', '),
    siteTunnelMonitorEnabled: monitor ? gpReadBool(monitor, 'enable', true) : false,
    siteTunnelMonitorDestination: gpReadText(monitor, 'destination-ip'),
    siteTunnelMonitorDestination6: gpReadText(monitor, 'destination-ipv6'),
    siteTunnelMonitorProfile: gpReadText(monitor, 'tunnel-monitor-profile'),
    siteIpsecCryptoProfile: gpReadText(client, 'ipsec-crypto-profile') || 'default',
    siteAcceptPublishedRoutes: gpReadBool(client, 'accept-published-routes'),
    siteValidNetworks: siteMembers(gpChild(client, 'valid-networks'), 'member').join(', '),
    siteAntiReplay: gpReadBool(client, 'anti-replay', true),
    siteCopyTos: gpReadBool(client, 'copy-tos')
  }
}

function buildSiteMembers(tag: string, values: string[]): XmlElement | null {
  const items = values.map((value) => value.trim()).filter(Boolean)
  if (items.length === 0) return null
  const node = emptyElement(tag)
  for (const item of items) {
    const member = emptyElement('member')
    member.text = item
    node.children.push(member)
  }
  return node
}

export function applySiteClient(binding: XmlElement, editor: GatewayEditor): void {
  gpRemoveChildren(binding, 'client')
  const client = emptyElement('client')
  gpSetText(client, 'config-refresh-interval', editor.siteConfigRefresh.trim() || '2')
  const pools = buildSiteMembers('ip-pool', siteList(editor.siteIpPools))
  if (pools) client.children.push(pools)
  if (editor.siteInheritanceSource.trim()) {
    const inheritance = emptyElement('inheritance')
    gpSetText(inheritance, 'source', editor.siteInheritanceSource.trim())
    client.children.push(inheritance)
  }
  if (editor.siteDnsPrimary.trim() || editor.siteDnsSecondary.trim()) {
    const dns = emptyElement('dns-server')
    gpSetText(dns, 'primary', editor.siteDnsPrimary.trim())
    gpSetText(dns, 'secondary', editor.siteDnsSecondary.trim())
    client.children.push(dns)
  }
  gpSetBool(client, 'dns-suffix-inherited', editor.siteDnsSuffixInherited)
  const suffixes = buildSiteMembers('dns-suffix', siteList(editor.siteDnsSuffixes))
  if (suffixes) client.children.push(suffixes)
  const splitRoutes = buildSiteMembers('access-route', siteList(editor.siteSplitRoutes))
  if (splitRoutes) {
    const split = emptyElement('split-tunneling')
    split.children.push(splitRoutes)
    client.children.push(split)
  }
  if (editor.siteTunnelMonitorEnabled) {
    const monitor = emptyElement('tunnel-monitor')
    gpSetBool(monitor, 'enable', true)
    gpSetText(monitor, 'destination-ip', editor.siteTunnelMonitorDestination.trim())
    gpSetText(monitor, 'destination-ipv6', editor.siteTunnelMonitorDestination6.trim())
    gpSetText(monitor, 'tunnel-monitor-profile', editor.siteTunnelMonitorProfile.trim())
    client.children.push(monitor)
  }
  gpSetText(client, 'ipsec-crypto-profile', editor.siteIpsecCryptoProfile.trim() || 'default')
  gpSetBool(client, 'accept-published-routes', editor.siteAcceptPublishedRoutes)
  if (editor.siteAcceptPublishedRoutes) {
    const validNetworks = buildSiteMembers('valid-networks', siteList(editor.siteValidNetworks))
    if (validNetworks) client.children.push(validNetworks)
  }
  gpSetBool(client, 'anti-replay', editor.siteAntiReplay)
  gpSetBool(client, 'copy-tos', editor.siteCopyTos)
  binding.children.push(client)
}

export function validateSiteClient(
  editor: GatewayEditor,
  isEnglish: boolean,
  interfaces: string[],
  ipsecProfiles: string[],
  tunnelMonitorProfiles: string[]
): string | null {
  if (!editor.tunnelMode || !editor.satelliteTunnel.trim()) return null
  if (!/^\d+$/.test(editor.siteConfigRefresh.trim()) || Number(editor.siteConfigRefresh) < 1 || Number(editor.siteConfigRefresh) > 48) {
    return isEnglish ? 'Site-to-site configuration refresh interval must be a whole number from 1 to 48 hours.' : '站点到站点配置刷新间隔必须是 1–48 小时之间的整数。'
  }
  for (const pool of siteList(editor.siteIpPools)) {
    if (!validPoolValue(pool)) return isEnglish ? `Invalid site-to-site IP pool “${pool}”; use a CIDR or address range.` : `站点到站点 IP 地址池“${pool}”格式无效，请使用 CIDR 或地址范围。`
  }
  if (!editor.siteInheritanceSource.trim()) {
    return isEnglish ? 'Select an inheritance source interface (DHCP or PPPoE) for the site-to-site client.' : '请为站点到站点客户端选择继承源接口（DHCP 或 PPPoE）。'
  }
  if (interfaces.length > 0 && !interfaces.includes(editor.siteInheritanceSource.trim())) {
    return isEnglish ? 'Select an inheritance source interface that exists on this device.' : '请选择设备上已存在的继承源接口。'
  }
  if (editor.siteDnsPrimary.trim() && !validDnsValue(editor.siteDnsPrimary.trim())) {
    return isEnglish ? 'Primary DNS must be a valid IPv4 or IPv6 address.' : '主 DNS 必须是有效的 IPv4 或 IPv6 地址。'
  }
  if (editor.siteDnsSecondary.trim() && !validDnsValue(editor.siteDnsSecondary.trim())) {
    return isEnglish ? 'Secondary DNS must be a valid IPv4 or IPv6 address.' : '备用 DNS 必须是有效的 IPv4 或 IPv6 地址。'
  }
  for (const suffix of siteList(editor.siteDnsSuffixes)) {
    if (suffix.length > 63) return isEnglish ? 'Each DNS suffix can be up to 63 characters.' : '每个 DNS 后缀最多 63 个字符。'
  }
  for (const route of siteList(editor.siteSplitRoutes)) {
    if (!validPoolValue(route)) return isEnglish ? `Invalid split-tunnel access route “${route}”.` : `拆分隧道访问路由“${route}”格式无效。`
  }
  if (editor.siteTunnelMonitorEnabled) {
    const v4 = editor.siteTunnelMonitorDestination.trim()
    const v6 = editor.siteTunnelMonitorDestination6.trim()
    if (!v4 && !v6) return isEnglish ? 'Enter a tunnel monitor destination IPv4 or IPv6 address.' : '请填写隧道监控目标 IPv4 或 IPv6 地址。'
    if (v4 && !validDnsValue(v4)) return isEnglish ? 'Tunnel monitor IPv4 destination is invalid.' : '隧道监控 IPv4 目标地址无效。'
    if (v6 && !validDnsValue(v6)) return isEnglish ? 'Tunnel monitor IPv6 destination is invalid.' : '隧道监控 IPv6 目标地址无效。'
    if (editor.siteTunnelMonitorProfile.trim() && tunnelMonitorProfiles.length > 0 && !tunnelMonitorProfiles.includes(editor.siteTunnelMonitorProfile.trim())) {
      return isEnglish ? 'Select an existing tunnel monitor profile.' : '请选择设备上已存在的隧道监控配置文件。'
    }
  }
  if (!editor.siteIpsecCryptoProfile.trim()) return isEnglish ? 'Select an IPSec crypto profile for the site-to-site client.' : '请为站点到站点客户端选择 IPSec 加密配置文件。'
  if (ipsecProfiles.length > 0 && !ipsecProfiles.includes(editor.siteIpsecCryptoProfile.trim())) {
    return isEnglish ? 'Select an existing IPSec crypto profile.' : '请选择设备上已存在的 IPSec 加密配置文件。'
  }
  for (const network of siteList(editor.siteValidNetworks)) {
    if (!validPoolValue(network)) return isEnglish ? `Invalid permitted subnet “${network}”.` : `允许的子网“${network}”格式无效。`
  }
  return null
}

const SITE2SITE_BINDING_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/tunnel/global-protect-site-to-site`

export async function ensureGatewaySiteToSiteBinding(editor: GatewayEditor, bindings: XmlElement[]): Promise<string> {
  if (!editor.tunnelMode || !editor.satelliteTunnel.trim()) return ''
  const tunnelIface = editor.satelliteTunnel.trim()
  const localInterface = editor.localInterface.trim()
  const bound = bindings.find((binding) => gpReadText(binding, 'tunnel-interface') === tunnelIface)
  if (bound) {
    const name = bound.attributes.name ?? ''
    const updated = cloneElement(bound)
    let targetLocal = gpChild(updated, 'local-address')
    if (!targetLocal) {
      targetLocal = emptyElement('local-address')
      updated.children.push(targetLocal)
    }
    gpSetText(targetLocal, 'interface', localInterface)
    applySiteClient(updated, editor)
    await unwrap(
      window.pa.executeRawApi({
        action: 'edit',
        xpath: `${SITE2SITE_BINDING_BASE}/entry[@name='${name.replace(/'/g, '&apos;')}']`,
        element: serializeElement(updated)
      })
    )
    return name
  }
  const bindingName = `${editor.name.trim().slice(0, 31)}-S`
  const existingBinding = bindings.find((binding) => (binding.attributes.name ?? '') === bindingName)
  const binding = existingBinding ? cloneElement(existingBinding) : emptyElement('entry', { name: bindingName })
  gpSetText(binding, 'tunnel-interface', tunnelIface)
  let bindingLocal = gpChild(binding, 'local-address')
  if (!bindingLocal) {
    bindingLocal = emptyElement('local-address')
    binding.children.push(bindingLocal)
  }
  gpSetText(bindingLocal, 'interface', localInterface)
  applySiteClient(binding, editor)
  await unwrap(
    window.pa.executeRawApi(
      existingBinding
        ? { action: 'edit', xpath: `${SITE2SITE_BINDING_BASE}/entry[@name='${bindingName.replace(/'/g, '&apos;')}']`, element: serializeElement(binding) }
        : { action: 'set', xpath: SITE2SITE_BINDING_BASE, element: serializeElement(binding) }
    )
  )
  return bindingName
}

export async function cleanupGatewaySiteToSiteBindings(
  entries: XmlElement[],
  oldTunnel: string,
  bindings: XmlElement[],
  excludeGatewayName: string,
  keepBindingName: string
): Promise<void> {
  if (!oldTunnel) return
  const stillReferenced = entries.some((entry) =>
    (entry.attributes.name ?? '') !== excludeGatewayName &&
    gpReadText(entry, 'satellite-tunnel') === oldTunnel &&
    gpReadBool(entry, 'tunnel-mode', Boolean(gpReadText(entry, 'satellite-tunnel')))
  )
  if (stillReferenced) return
  for (const binding of bindings) {
    const name = binding.attributes.name ?? ''
    if (!name || name === keepBindingName) continue
    if (gpReadText(binding, 'tunnel-interface') !== oldTunnel) continue
    await unwrap(
      window.pa.executeRawApi({
        action: 'delete',
        xpath: `${SITE2SITE_BINDING_BASE}/entry[@name='${name.replace(/'/g, '&apos;')}']`
      })
    )
  }
}

export function validateGatewayHipNotifications(editor: GatewayEditor, isEnglish: boolean, hipProfiles: string[]): string | null {
  const seen = new Set<string>()
  for (const row of editor.hipNotifications) {
    const name = row.name.trim()
    if (!name) return isEnglish ? 'Select a HIP profile for each notification.' : '请为每条 HIP 通知选择 HIP 配置文件。'
    if (name.length > 31 || !/^[A-Za-z0-9._-]+$/.test(name)) {
      return isEnglish ? 'HIP profile names must be up to 31 letters, numbers, dots, underscores or hyphens.' : 'HIP 配置文件名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
    }
    if (hipProfiles.length === 0 || !hipProfiles.includes(name)) {
      return isEnglish ? 'Select an existing HIP profile for each notification.' : '请为每条 HIP 通知选择设备上已存在的 HIP 配置文件。'
    }
    if (seen.has(name.toLowerCase())) {
      return isEnglish ? 'Each HIP profile can be used only once in HIP notifications.' : '同一 HIP 配置文件在 HIP 通知中只能使用一次。'
    }
    seen.add(name.toLowerCase())
    if (row.matchMessage.trim().length > 10239 || row.notMatchMessage.trim().length > 10239) {
      return isEnglish ? 'HIP notification messages can be up to 10239 characters.' : 'HIP 通知消息最多 10239 个字符。'
    }
  }
  return null
}

const HIP_SHOW_AS_OPTIONS: Array<{ value: 'system-tray-balloon' | 'pop-up-message'; en: string; zh: string }> = [
  { value: 'system-tray-balloon', en: 'System Tray Balloon', zh: '系统托盘气泡' },
  { value: 'pop-up-message', en: 'Pop-up Message', zh: '弹出消息' }
]

export function GpHipNotificationEditor({ rows, onChange, hipProfiles, isEnglish }: {
  rows: HipNotificationRow[]
  onChange: (rows: HipNotificationRow[]) => void
  hipProfiles: string[]
  isEnglish: boolean
}): JSX.Element {
  const addRow = (): void => {
    onChange([
      ...rows,
      {
        key: nextHipKey(),
        name: hipProfiles[0] ?? '',
        matchMessage: '',
        matchShowAs: 'system-tray-balloon',
        matchIncludeAppList: false,
        notMatchMessage: '',
        notMatchShowAs: 'system-tray-balloon'
      }
    ])
  }
  const updateRow = (key: string, patch: Partial<HipNotificationRow>): void => {
    onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }
  const removeRow = (key: string): void => {
    onChange(rows.filter((row) => row.key !== key))
  }
  return (
    <div className="gp-hip-editor">
      {rows.length === 0 ? (
        <div className="gp-sub-empty">
          <span>{isEnglish ? 'No HIP notifications yet. Add one to show match and non-match messages based on a HIP profile.' : '尚未配置 HIP 通知；添加后可基于 HIP 配置文件显示匹配与不匹配通知。'}</span>
        </div>
      ) : (
        rows.map((row, index) => (
          <div className="gp-sub-card" key={row.key}>
            <div className="gp-sub-head">
              <strong>{isEnglish ? `HIP Notification ${index + 1}` : `HIP 通知 ${index + 1}`}</strong>
              <IconButton label={isEnglish ? `Remove HIP notification ${index + 1}` : `移除 HIP 通知 ${index + 1}`} tone="danger" onClick={() => removeRow(row.key)}>
                <Trash2 size={14} />
              </IconButton>
            </div>
            <div className="gp-auth-grid">
              <Field label={isEnglish ? 'HIP Profile' : 'HIP 配置文件'} required hint={isEnglish ? 'Profiles are read from Objects > GlobalProtect > HIP Profiles.' : '候选项来自 对象 > GlobalProtect > HIP 配置文件。'}>
                <SelectInput value={row.name} aria-label={isEnglish ? `HIP profile ${index + 1}` : `HIP 配置文件 ${index + 1}`} onChange={(event) => updateRow(row.key, { name: event.target.value })}>
                  <option value="">{isEnglish ? 'Select a HIP profile...' : '请选择 HIP 配置文件...'}</option>
                  {hipProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
                  {row.name && !hipProfiles.includes(row.name) ? <option value={row.name}>{row.name}</option> : null}
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Match Notification Style' : '匹配通知显示方式'}>
                <SelectInput value={row.matchShowAs} aria-label={isEnglish ? `Match notification style ${index + 1}` : `匹配通知显示方式 ${index + 1}`} onChange={(event) => updateRow(row.key, { matchShowAs: event.target.value === 'pop-up-message' ? 'pop-up-message' : 'system-tray-balloon' })}>
                  {HIP_SHOW_AS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.zh}</option>)}
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Not Match Notification Style' : '不匹配通知显示方式'}>
                <SelectInput value={row.notMatchShowAs} aria-label={isEnglish ? `Not match notification style ${index + 1}` : `不匹配通知显示方式 ${index + 1}`} onChange={(event) => updateRow(row.key, { notMatchShowAs: event.target.value === 'pop-up-message' ? 'pop-up-message' : 'system-tray-balloon' })}>
                  {HIP_SHOW_AS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.zh}</option>)}
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Match Notification Message' : '匹配通知消息'} hint={isEnglish ? 'Up to 10239 characters.' : '最多 10239 个字符。'}>
                <TextInput value={row.matchMessage} spellCheck={false} maxLength={10239} aria-label={isEnglish ? `Match notification message ${index + 1}` : `匹配通知消息 ${index + 1}`} onChange={(event) => updateRow(row.key, { matchMessage: event.target.value })} />
              </Field>
              <Field label={isEnglish ? 'Not Match Notification Message' : '不匹配通知消息'} hint={isEnglish ? 'Up to 10239 characters.' : '最多 10239 个字符。'}>
                <TextInput value={row.notMatchMessage} spellCheck={false} maxLength={10239} aria-label={isEnglish ? `Not match notification message ${index + 1}` : `不匹配通知消息 ${index + 1}`} onChange={(event) => updateRow(row.key, { notMatchMessage: event.target.value })} />
              </Field>
            </div>
            <div className="gp-sub-checks">
              <Checkbox checked={row.matchIncludeAppList} label={isEnglish ? 'Include mobile app list in match notification' : '匹配通知中包含移动应用列表'} onChange={(event) => updateRow(row.key, { matchIncludeAppList: event.target.checked })} />
            </div>
          </div>
        ))
      )}
      <div className="gp-sub-actions">
        <Button variant="secondary" icon={<Plus size={14} />} onClick={addRow}>
          {isEnglish ? 'Add HIP Notification' : '添加 HIP 通知'}
        </Button>
      </div>
      {hipProfiles.length === 0 ? (
        <Notice tone="warning">
          {isEnglish ? 'No HIP profiles were found. Create one under Objects > GlobalProtect > HIP Profiles first.' : '尚未找到 HIP 配置文件；请先在 对象 > GlobalProtect > HIP 配置文件 创建。'}
        </Notice>
      ) : null}
    </div>
  )
}

export function GlobalProtectGatewaysPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'global-protect' },
      { key: 'global-protect-gateway' }
    ],
    [vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/global-protect-gateway`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [tunnels, setTunnels] = useState<string[]>([])
  const [bindings, setBindings] = useState<XmlElement[]>([])
  const [site2siteBindings, setSite2siteBindings] = useState<XmlElement[]>([])
  const [sslProfiles, setSslProfiles] = useState<string[]>([])
  const [authProfiles, setAuthProfiles] = useState<string[]>([])
  const [hipProfiles, setHipProfiles] = useState<string[]>([])
  const [ipsecCryptoProfiles, setIpsecCryptoProfiles] = useState<string[]>([])
  const [gpIpsecCryptoProfiles, setGpIpsecCryptoProfiles] = useState<string[]>([])
  const [tunnelMonitorProfiles, setTunnelMonitorProfiles] = useState<string[]>([])
  const [regionOptions, setRegionOptions] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<GatewayEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [result, ifaceResult, tunnelResult, bindingResult, site2siteResult, sslResult, authResult, hipResult, cryptoResult, monitorProfileResult, gpCryptoResult, predefinedRegionResult, vsysRegionResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface/tunnel/units` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/tunnel/global-protect-gateway` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/tunnel/global-protect-site-to-site` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/ssl-tls-service-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/authentication-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/vsys/entry[@name='${vsysName}']/profiles/hip-profiles` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/ike/crypto-profiles/ipsec-crypto-profiles` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/profiles/tunnel-monitor` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/ike/crypto-profiles/global-protect-app-crypto-profiles` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/predefined/region' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/vsys/entry[@name='${vsysName}']/region` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }
        ]
        const tunnelSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'tunnel' }, { key: 'units' }
        ]
        setInterfaces(collectGpInterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
        setTunnels(collectTunnelNames(parseConfigResponse(tunnelResult.raw, tunnelSteps)))
        const bindingSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'tunnel' }, { key: 'global-protect-gateway' }
        ]
        setBindings((parseConfigResponse(bindingResult.raw, bindingSteps)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const site2siteSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'tunnel' }, { key: 'global-protect-site-to-site' }
        ]
        setSite2siteBindings((parseConfigResponse(site2siteResult.raw, site2siteSteps)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        setSslProfiles(gpEntryNames(parseConfigResponse(sslResult.raw, [{ key: 'shared' }, { key: 'ssl-tls-service-profile' }])))
        setAuthProfiles(gpEntryNames(parseConfigResponse(authResult.raw, [{ key: 'shared' }, { key: 'authentication-profile' }])))
        const hipSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'hip-profiles' }]
        setHipProfiles(gpEntryNames(parseConfigResponse(hipResult.raw, hipSteps)))
        const cryptoSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'ike' }, { key: 'crypto-profiles' }, { key: 'ipsec-crypto-profiles' }]
        setIpsecCryptoProfiles(gpEntryNames(parseConfigResponse(cryptoResult.raw, cryptoSteps)))
        const monitorSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'tunnel-monitor' }]
        setTunnelMonitorProfiles(gpEntryNames(parseConfigResponse(monitorProfileResult.raw, monitorSteps)))
        setGpIpsecCryptoProfiles(gpEntryNames(parseConfigResponse(gpCryptoResult.raw, [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'ike' }, { key: 'crypto-profiles' }, { key: 'global-protect-app-crypto-profiles' }])))
        const regionSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'region' }]
        setRegionOptions([...new Set([
          ...gpEntryNames(parseConfigResponse(predefinedRegionResult.raw, [{ key: 'predefined' }, { key: 'region' }])),
          ...gpEntryNames(parseConfigResponse(vsysRegionResult.raw, regionSteps))
        ])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [
        entry.attributes.name ?? '',
        data.localInterface,
        data.remoteUserTunnel,
        data.sslProfile,
        ...data.clientAuthRows.map((row) => `${row.name} ${row.authProfile}`),
        ...data.tunnelConfigRows.map((row) => `${row.name} ${row.ipPool} ${row.dnsServer}`)
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const interfaceOptions = useMemo(() => {
    const values = new Set(interfaces)
    if (editor?.localInterface) values.add(editor.localInterface)
    return [...values]
  }, [editor, interfaces])
  const sslOptions = useMemo(() => {
    const values = new Set(sslProfiles)
    if (editor?.sslProfile) values.add(editor.sslProfile)
    return [...values]
  }, [editor, sslProfiles])
  const tunnelOptions = useMemo(() => {
    const values = new Set(tunnels)
    if (editor?.remoteUserTunnel) values.add(editor.remoteUserTunnel)
    return [...values]
  }, [editor, tunnels])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setDirty(false)
    setFormError('')
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const base = readEditor(entry)
    const networkBinding = bindings.find((binding) => gpReadText(binding, 'tunnel-interface') === base.remoteUserTunnel)
    const siteBinding = site2siteBindings.find((binding) => gpReadText(binding, 'tunnel-interface') === base.satelliteTunnel)
    setEditor({ isNew: false, originalName: name, name, ...base, ...(networkBinding ? readNetworkBinding(networkBinding) : {}), ...(siteBinding ? readSiteClient(siteBinding) : {}), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }
  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), entry: null })
    setDirty(false)
    setFormError('')
  }
  const updateEditor = (patch: Partial<GatewayEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const siteClientForTunnel = (tunnel: string): Partial<GatewayEditor> => {
    const binding = site2siteBindings.find((item) => gpReadText(item, 'tunnel-interface') === tunnel.trim())
    return binding ? readSiteClient(binding) : defaultSiteClient()
  }

  const networkBindingForTunnel = (tunnel: string): Partial<GatewayEditor> => {
    const binding = bindings.find((item) => gpReadText(item, 'tunnel-interface') === tunnel.trim())
    return binding ? readNetworkBinding(binding) : defaultNetworkBinding()
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this GlobalProtect gateway will be lost on close.' : '当前 GlobalProtect 网关的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a gateway name.' : '请输入网关名称。')
      return
    }
    if (!validName(name)) {
      setFormError(isEnglish ? 'Gateway name must start with a letter, contain up to 31 letters, numbers, dots, underscores or hyphens.' : '网关名称需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A GlobalProtect gateway with this name already exists.' : '已存在同名 GlobalProtect 网关。')
      return
    }
    if (!editor.localInterface.trim()) {
      setFormError(isEnglish ? 'Select the local interface for the gateway.' : '请选择网关的本地接口。')
      return
    }
    if (interfaces.length > 0 && !interfaces.includes(editor.localInterface)) {
      setFormError(isEnglish ? 'Select a local interface that exists on this device.' : '请选择设备上已存在的本地接口。')
      return
    }
    if (!validLocalIp(editor.localIp.trim())) {
      setFormError(isEnglish ? 'Local IP must include a mask, for example 192.168.240.1/24.' : '本地 IP 需为接口地址并包含掩码，例如 192.168.240.1/24。')
      return
    }
    if (editor.remoteUserTunnel && tunnels.length > 0 && !tunnels.includes(editor.remoteUserTunnel)) {
      setFormError(isEnglish ? 'Select a tunnel interface that exists on this device for remote user tunnel.' : '请选择设备上已存在的隧道接口作为远程用户隧道。')
      return
    }
    if (editor.satelliteTunnel && tunnels.length > 0 && !tunnels.includes(editor.satelliteTunnel)) {
      setFormError(isEnglish ? 'Select a tunnel interface that exists on this device for satellite tunnel.' : '请选择设备上已存在的隧道接口作为卫星隧道。')
      return
    }
    const authNames = new Set<string>()
    for (let index = 0; index < editor.clientAuthRows.length; index += 1) {
      const row = editor.clientAuthRows[index]
      const rowName = row.name.trim()
      if (!rowName) {
        setFormError(isEnglish ? `Enter a name for authentication entry ${index + 1}.` : `请填写第 ${index + 1} 条认证配置的名称。`)
        return
      }
      if (rowName.length > 31) {
        setFormError(isEnglish ? `Authentication entry name ${index + 1} must be at most 31 characters.` : `第 ${index + 1} 条认证配置名称最多 31 个字符。`)
        return
      }
      if (authNames.has(rowName.toLowerCase())) {
        setFormError(isEnglish ? `Authentication entry name “${rowName}” is duplicated.` : `认证配置名称“${rowName}”重复。`)
        return
      }
      authNames.add(rowName.toLowerCase())
      if (!row.authProfile.trim()) {
        setFormError(isEnglish ? `Select an authentication profile for entry “${rowName}”.` : `请为认证配置“${rowName}”选择认证配置文件。`)
        return
      }
      if (authProfiles.length > 0 && !authProfiles.includes(row.authProfile)) {
        setFormError(isEnglish ? `Authentication profile “${row.authProfile}” was not found on this device.` : `未在设备上找到认证配置文件“${row.authProfile}”。`)
        return
      }
    }
    const tunnelNames = new Set<string>()
    for (let index = 0; index < editor.tunnelConfigRows.length; index += 1) {
      const row = editor.tunnelConfigRows[index]
      const rowName = row.name.trim()
      if (!rowName) {
        setFormError(isEnglish ? `Enter a name for remote user tunnel ${index + 1}.` : `请填写第 ${index + 1} 条远程用户隧道配置的名称。`)
        return
      }
      if (!validName(rowName) && rowName.length > 31) {
        setFormError(isEnglish ? `Remote user tunnel name “${rowName}” must be at most 31 characters.` : `远程用户隧道配置名称“${rowName}”最多 31 个字符。`)
        return
      }
      if (tunnelNames.has(rowName.toLowerCase())) {
        setFormError(isEnglish ? `Remote user tunnel name “${rowName}” is duplicated.` : `远程用户隧道配置名称“${rowName}”重复。`)
        return
      }
      tunnelNames.add(rowName.toLowerCase())
      for (const pool of row.ipPool.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)) {
        if (!validPoolValue(pool)) {
          setFormError(isEnglish ? `Invalid IP pool “${pool}”; use CIDR or range, for example 10.20.0.0/24.` : `IP 地址池“${pool}”格式无效，请使用 CIDR 或地址范围，例如 10.20.0.0/24。`)
          return
        }
      }
      for (const server of row.dnsServer.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)) {
        if (!validDnsValue(server)) {
          setFormError(isEnglish ? `Invalid DNS server “${server}”; use an IPv4 or IPv6 address.` : `DNS 服务器“${server}”格式无效，请填写 IPv4 或 IPv6 地址。`)
          return
        }
      }
      const authError = validateGpAuthOverride(row.authOverride, isEnglish)
      if (authError) {
        setFormError(`${rowName}: ${authError}`)
        return
      }
      const clientLists: Array<{ labelEn: string; labelZh: string; value: string }> = [
        { labelEn: 'source IP address', labelZh: '源 IP 地址', value: row.sourceIpAddress },
        { labelEn: 'authentication server IP pool', labelZh: '认证服务器 IP 地址池', value: row.authenticationServerIpPool },
        { labelEn: 'split tunneling access route', labelZh: '拆分隧道访问路由', value: row.splitAccessRoute },
        { labelEn: 'split tunneling exclude access route', labelZh: '拆分隧道排除访问路由', value: row.splitExcludeAccessRoute }
      ]
      for (const list of clientLists) {
        for (const token of list.value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)) {
          if (!validPoolValue(token)) {
            setFormError(`${rowName}: ${isEnglish ? `invalid ${list.labelEn} “${token}”; use an IP address, CIDR, or range.` : `${list.labelZh}“${token}”格式无效，请使用 IP 地址、CIDR 或地址范围。`}`)
            return
          }
        }
      }
      if (!row.ipPool.trim()) {
        setFormError(isEnglish ? `Enter at least one IP pool for remote user tunnel “${rowName}”.` : `请为远程用户隧道“${rowName}”至少填写一个 IP 地址池。`)
        return
      }
    }
    const networkBindingError = validateNetworkBinding(editor, isEnglish, gpIpsecCryptoProfiles)
    if (networkBindingError) {
      setFormError(networkBindingError)
      return
    }
    const siteClientError = validateSiteClient(editor, isEnglish, interfaces, ipsecCryptoProfiles, tunnelMonitorProfiles)
    if (siteClientError) {
      setFormError(siteClientError)
      return
    }
    const sourceRegionError = validateGpTunnelSourceRegions(editor.tunnelConfigRows, regionOptions, isEnglish)
    if (sourceRegionError) {
      setFormError(sourceRegionError)
      return
    }
    const advancedError = validateGatewayAdvanced(editor, isEnglish)
    if (advancedError) {
      setFormError(advancedError)
      return
    }
    const hipError = validateGatewayHipNotifications(editor, isEnglish, hipProfiles)
    if (hipError) {
      setFormError(hipError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      const previousTunnel = editor.isNew ? '' : gpReadText(editor.entry, 'remote-user-tunnel')
      const newTunnel = editor.tunnelMode ? editor.remoteUserTunnel.trim() : ''
      const staleBindings = previousTunnel && previousTunnel !== newTunnel
        ? bindings.filter((binding) => gpReadText(binding, 'tunnel-interface') === previousTunnel)
        : []
      const usedBindingName = await ensureGatewayNetworkBinding(editor, bindings)
      const previousSiteTunnel = editor.isNew ? '' : gpReadText(editor.entry, 'satellite-tunnel')
      const newSiteTunnel = editor.tunnelMode ? editor.satelliteTunnel.trim() : ''
      const staleSiteBindings = previousSiteTunnel && previousSiteTunnel !== newSiteTunnel
        ? site2siteBindings.filter((binding) => gpReadText(binding, 'tunnel-interface') === previousSiteTunnel)
        : []
      const usedSiteBindingName = await ensureGatewaySiteToSiteBinding(editor, site2siteBindings)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
        )
      )
      if (staleBindings.length > 0) {
        try {
          await cleanupGatewayNetworkBindings(entries, previousTunnel, staleBindings, editor.isNew ? name : editor.originalName, usedBindingName)
        } catch (cleanupError) {
          notify(`${isEnglish ? 'Gateway saved, but old tunnel binding cleanup failed: ' : '网关已保存，但清理旧隧道绑定失败：'}${messageOf(cleanupError)}`, 'error')
        }
      }
      if (staleSiteBindings.length > 0) {
        try {
          await cleanupGatewaySiteToSiteBindings(entries, previousSiteTunnel, staleSiteBindings, editor.isNew ? name : editor.originalName, usedSiteBindingName)
        } catch (cleanupError) {
          notify(`${isEnglish ? 'Gateway saved, but old site-to-site binding cleanup failed: ' : '网关已保存，但清理旧站点到站点绑定失败：'}${messageOf(cleanupError)}`, 'error')
        }
      }
      notify(
        editor.isNew
          ? isEnglish ? `GlobalProtect gateway “${name}” created (not yet committed).` : `已创建 GlobalProtect 网关“${name}”（尚未提交）。`
          : isEnglish ? `GlobalProtect gateway “${name}” saved (not yet committed).` : `已保存 GlobalProtect 网关“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete GlobalProtect Gateway' : '删除 GlobalProtect 网关',
      message: isEnglish ? `Delete GlobalProtect gateway “${name}”?` : `确定删除 GlobalProtect 网关“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Client configurations or portals referencing this gateway may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此网关的门户或客户端配置可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Gateway' : '删除网关',
      danger: true
    })
    if (!ok) return
    try {
      const oldTunnel = gpReadText(entry, 'remote-user-tunnel')
      const staleBindings = oldTunnel
        ? bindings.filter((binding) => gpReadText(binding, 'tunnel-interface') === oldTunnel)
        : []
      const oldSiteTunnel = gpReadText(entry, 'satellite-tunnel')
      const staleSiteBindings = oldSiteTunnel
        ? site2siteBindings.filter((binding) => gpReadText(binding, 'tunnel-interface') === oldSiteTunnel)
        : []
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      if (staleBindings.length > 0) {
        try {
          await cleanupGatewayNetworkBindings(entries, oldTunnel, staleBindings, name, '')
        } catch (cleanupError) {
          notify(`${isEnglish ? 'Gateway deleted, but old tunnel binding cleanup failed: ' : '网关已删除，但清理旧隧道绑定失败：'}${messageOf(cleanupError)}`, 'error')
        }
      }
      if (staleSiteBindings.length > 0) {
        try {
          await cleanupGatewaySiteToSiteBindings(entries, oldSiteTunnel, staleSiteBindings, name, '')
        } catch (cleanupError) {
          notify(`${isEnglish ? 'Gateway deleted, but old site-to-site binding cleanup failed: ' : '网关已删除，但清理旧站点到站点绑定失败：'}${messageOf(cleanupError)}`, 'error')
        }
      }
      notify(isEnglish ? `GlobalProtect gateway “${name}” deleted (not yet committed).` : `已删除 GlobalProtect 网关“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page gp-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > GlobalProtect > Gateways' : '网络 > GlobalProtect > 网关'}
        title={isEnglish ? 'GlobalProtect Gateways' : 'GlobalProtect 网关'}
        description={isEnglish ? 'Configure GlobalProtect gateways with local interface/TLS, client authentication, remote user and satellite tunnel bindings, session roles, security restrictions, HIP notifications and GP DHCP.' : '配置 GlobalProtect 网关：本地接口与 TLS、客户端认证、远程用户与卫星隧道绑定，以及会话角色、安全限制、HIP 通知与 GP DHCP。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />
      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：GlobalProtect 网关编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load GlobalProtect gateways: ' : 'GlobalProtect 网关读取失败：'}{error}
          <button type="button" className="text-link gp-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel gp-panel">
        <div className="panel-toolbar gp-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search gateways, interfaces, auth profiles or IP pools...' : '搜索网关、接口、认证配置或地址池...'} />
          <div className="toolbar-meta gp-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} gateway(s)` : `共 ${filteredEntries.length} 个网关`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add GlobalProtect Gateway' : '新建 GlobalProtect 网关'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Globe size={26} />}
            title={query ? (isEnglish ? 'No matching gateways' : '没有匹配的网关') : (isEnglish ? 'No GlobalProtect gateways yet' : '还没有 GlobalProtect 网关')}
            description={query ? (isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。') : (isEnglish ? 'Create a gateway by choosing its local interface, optional TLS service profile and client authentication entries.' : '新建网关时选择本地接口、可选的 SSL/TLS 服务配置，并添加客户端认证与远程用户隧道配置。')}
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>{isEnglish ? 'Add GlobalProtect Gateway' : '新建 GlobalProtect 网关'}</Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table gp-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Gateway Name' : '网关名称'}</th>
                  <th>{isEnglish ? 'Local Address / TLS' : '本地地址 / TLS'}</th>
                  <th>{isEnglish ? 'Remote User Tunnel' : '远程用户隧道'}</th>
                  <th>{isEnglish ? 'Client Authentication' : '客户端认证'}</th>
                  <th>{isEnglish ? 'Tunnel Configs' : '隧道配置'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="gp-name">
                          <span className="gp-icon"><Globe size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        <div className="gp-kv">
                          <code className="gp-code">{data.localInterface || '—'}</code>
                          <small>{data.ipFamily === 'ipv4_ipv6' ? 'IPv4 + IPv6' : data.ipFamily}{data.localIp ? ` · ${data.localIp}` : ''}{data.sslProfile ? ` · TLS ${data.sslProfile}` : ''}</small>
                        </div>
                      </td>
                      <td>{data.remoteUserTunnel ? <code className="gp-code">{data.remoteUserTunnel}</code> : <span className="muted">—</span>}</td>
                      <td>
                        {data.clientAuthRows.length > 0 ? (
                          <div className="gp-chips">
                            {data.clientAuthRows.slice(0, 2).map((row) => <Badge tone="blue" key={row.originalName || row.name}>{row.name} · {row.authProfile}</Badge>)}
                            {data.clientAuthRows.length > 2 ? <span className="gp-more">+{data.clientAuthRows.length - 2}</span> : null}
                          </div>
                        ) : <span className="muted">{isEnglish ? 'Not configured' : '未配置'}</span>}
                      </td>
                      <td>
                        {data.tunnelConfigRows.length > 0 ? (
                          <div className="gp-kv">
                            <span>{isEnglish ? `${data.tunnelConfigRows.length} config(s)` : `${data.tunnelConfigRows.length} 条配置`}</span>
                            <small>{data.tunnelConfigRows.map((row) => row.ipPool || '—').slice(0, 2).join(' / ')}</small>
                          </div>
                        ) : <span className="muted">{isEnglish ? 'Not configured' : '未配置'}</span>}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={offline || loading}><Copy size={15} /></IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}><Pencil size={15} /></IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}><Trash2 size={15} /></IconButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={editor ? (editor.isNew ? (isEnglish ? 'Add GlobalProtect Gateway' : '新建 GlobalProtect 网关') : (isEnglish ? `Edit “${editor.name}”` : `编辑 GlobalProtect 网关“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={980}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="gp-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save GlobalProtect Gateway' : '保存 GlobalProtect 网关'}</Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="gp-editor">
            <section className="gp-section">
              <div className="gp-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="gp-basic-grid">
                <Field label={isEnglish ? 'Gateway Name' : '网关名称'} required hint={isEnglish ? 'Start with a letter, up to 31 letters, numbers, ".", "_" and "-", for example GP-GW-HQ.' : '需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线，例如 GP-GW-HQ。'}>
                  <TextInput value={editor.name} autoFocus={editor.isNew} disabled={!editor.isNew} spellCheck={false} autoComplete="off" maxLength={31} placeholder={isEnglish ? 'for example GP-GW-HQ' : '例如 GP-GW-HQ'} onChange={(event) => updateEditor({ name: event.target.value })} />
                </Field>
              </div>
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Local Address & TLS' : '本地地址与 TLS'}</h3>
                  <p>{isEnglish ? 'Choose the local interface and IP family; optional IPv4/IPv6 must match an address on the interface (include the mask). SSL/TLS service profiles come from Device > Certificate Management.' : '选择本地接口与地址族；可选本地 IP 需与接口地址匹配并包含掩码。SSL/TLS 服务配置来自 设备 > 证书管理。'}</p>
                </div>
              </div>
              <div className="gp-local-grid">
                <Field label={isEnglish ? 'Local Interface' : '本地接口'} required>
                  <SelectInput value={editor.localInterface} aria-label={isEnglish ? 'Local interface' : '本地接口'} onChange={(event) => updateEditor({ localInterface: event.target.value })}>
                    <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                    {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'IP Address Family' : 'IP 地址族'}>
                  <SelectInput value={editor.ipFamily} aria-label={isEnglish ? 'IP address family' : 'IP 地址族'} onChange={(event) => updateEditor({ ipFamily: event.target.value })}>
                    {IP_FAMILIES.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.label : item.labelZh}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Local IP (optional)' : '本地 IP（可选）'} hint={isEnglish ? 'Only for interfaces with multiple addresses; include the mask.' : '仅接口有多个地址时填写，需包含掩码。'}>
                  <TextInput value={editor.localIp} spellCheck={false} autoComplete="off" placeholder="192.168.240.1/24" aria-label={isEnglish ? 'Local IP' : '本地 IP'} onChange={(event) => updateEditor({ localIp: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'SSL/TLS Service Profile' : 'SSL/TLS 服务配置'} required hint={isEnglish ? 'Required; select from existing profiles.' : '必填；从已有 SSL/TLS 服务配置中选择。'}>
                  <SelectInput value={editor.sslProfile} aria-label={isEnglish ? 'SSL/TLS service profile' : 'SSL/TLS 服务配置'} onChange={(event) => updateEditor({ sslProfile: event.target.value })}>
                    <option value="">{isEnglish ? 'Select a profile...' : '请选择服务配置...'}</option>
                    {sslOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Certificate Profile (optional)' : '证书配置文件（可选）'} hint={isEnglish ? 'Certificate profile used to authenticate clients.' : '用于验证客户端证书的配置文件名称。'}>
                  <TextInput value={editor.certProfile} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'Certificate profile name' : '证书配置文件名称'} aria-label={isEnglish ? 'Certificate profile' : '证书配置文件'} onChange={(event) => updateEditor({ certProfile: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Tunnel Mode' : '隧道模式'}>
                  <Checkbox
                    checked={editor.tunnelMode}
                    label={isEnglish ? 'Enable tunnel mode' : '启用隧道模式'}
                    onChange={(event) => updateEditor(event.target.checked ? { tunnelMode: true } : { tunnelMode: false, remoteUserTunnel: '', satelliteTunnel: '' })}
                  />
                </Field>
                <Field label={isEnglish ? 'Remote User Tunnel' : '远程用户隧道'} hint={editor.tunnelMode ? (isEnglish ? 'Tunnel interface for remote users. Saving creates or reuses a GlobalProtect gateway tunnel binding for it.' : '远程用户的隧道接口；保存时自动创建或复用对应的 GlobalProtect 网关隧道绑定。') : (isEnglish ? 'Enable tunnel mode before selecting a tunnel interface.' : '请先启用隧道模式再选择隧道接口。')}>
                  <SelectInput value={editor.remoteUserTunnel} disabled={!editor.tunnelMode} aria-label={isEnglish ? 'Remote user tunnel' : '远程用户隧道'} onChange={(event) => updateEditor({ remoteUserTunnel: event.target.value, ...networkBindingForTunnel(event.target.value) })}>
                    <option value="">{isEnglish ? 'Not set (optional)' : '未设置（可选）'}</option>
                    {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Satellite Tunnel' : '卫星隧道'} hint={editor.tunnelMode ? (isEnglish ? 'Tunnel interface for GlobalProtect site-to-site tunnels. Saving creates or reuses a site-to-site binding.' : 'GlobalProtect 站点到站点隧道接口；保存时自动创建或复用站点到站点绑定。') : (isEnglish ? 'Enable tunnel mode before selecting a satellite tunnel.' : '请先启用隧道模式再选择卫星隧道。')}>
                  <SelectInput value={editor.satelliteTunnel} disabled={!editor.tunnelMode} aria-label={isEnglish ? 'Satellite tunnel' : '卫星隧道'} onChange={(event) => updateEditor({ satelliteTunnel: event.target.value, ...siteClientForTunnel(event.target.value) })}>
                    <option value="">{isEnglish ? 'Not set (optional)' : '未设置（可选）'}</option>
                    {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
              </div>
              {interfaces.length === 0 ? <Notice tone="warning">{isEnglish ? 'No interfaces were found; create an interface under Network > Interfaces first.' : '尚未找到可用接口，请先到 网络 > 接口 创建接口。'}</Notice> : null}
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Client Authentication' : '客户端认证'}</h3>
                  <p>{isEnglish ? 'Add one or more authentication entries; each entry selects an OS and an existing authentication profile.' : '添加一个或多个认证条目：每个条目选择客户端系统与已有认证配置文件。'}</p>
                </div>
              </div>
              <GpClientAuthEditor rows={editor.clientAuthRows} onChange={(rows) => updateEditor({ clientAuthRows: rows })} authProfiles={authProfiles} isEnglish={isEnglish} allowUseDefaultBrowser={false} />
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Remote User Tunnel Configurations' : '远程用户隧道配置'}</h3>
                  <p>{isEnglish ? 'Define source-user/OS matching, IP pools, DNS servers and DNS suffixes for GlobalProtect clients.' : '为 GlobalProtect 客户端配置源用户/系统匹配、IP 地址池、DNS 服务器与 DNS 后缀。'}</p>
                </div>
              </div>
              <GpTunnelConfigEditor rows={editor.tunnelConfigRows} onChange={(rows) => updateEditor({ tunnelConfigRows: rows })} isEnglish={isEnglish} regionOptions={regionOptions} />
            </section>

            {editor.tunnelMode && editor.remoteUserTunnel ? (
              <section className="gp-section">
                <div className="gp-section-head">
                  <div>
                    <h3>{isEnglish ? 'Remote User Tunnel Network Settings' : '远程用户隧道网络设置'}</h3>
                    <p>{isEnglish ? 'Configure the maximum number of users, IPsec, GlobalProtect IPsec crypto profile and client IP pools for the selected remote-user tunnel.' : '为所选远程用户隧道配置最大用户数、IPSec、GlobalProtect IPSec 加密配置文件与客户端 IP 地址池。'}</p>
                  </div>
                </div>
                <div className="gp-basic-grid">
                  <Field label={isEnglish ? 'Maximum Users' : '最大用户数'} hint={isEnglish ? 'Optional; 1–65535.' : '可选；范围 1–65535。'}>
                    <TextInput value={editor.networkMaxUser} spellCheck={false} aria-label={isEnglish ? 'Maximum users' : '最大用户数'} onChange={(event) => updateEditor({ networkMaxUser: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'GlobalProtect IPSec Crypto Profile' : 'GlobalProtect IPSec 加密配置文件'}>
                    <SelectInput value={editor.networkGpIpsecCryptoProfile} aria-label={isEnglish ? 'GlobalProtect IPSec crypto profile' : 'GlobalProtect IPSec 加密配置文件'} onChange={(event) => updateEditor({ networkGpIpsecCryptoProfile: event.target.value })}>
                      {[...new Set([editor.networkGpIpsecCryptoProfile, ...gpIpsecCryptoProfiles].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'Client IP Pools' : '客户端 IP 地址池'} hint={isEnglish ? 'CIDR or address ranges, comma or newline separated.' : 'CIDR 或地址范围，逗号或换行分隔。'}>
                    <Textarea rows={3} value={editor.networkIpPools} spellCheck={false} aria-label={isEnglish ? 'Client IP pools' : '客户端 IP 地址池'} placeholder="10.20.0.0/24" onChange={(event) => updateEditor({ networkIpPools: event.target.value })} />
                  </Field>
                </div>
                <div className="gp-check-row">
                  <Checkbox checked={editor.networkIpsecEnabled} label={isEnglish ? 'Enable IPSec' : '启用 IPSec'} onChange={(event) => updateEditor({ networkIpsecEnabled: event.target.checked })} />
                  <Checkbox checked={editor.networkThirdPartyEnabled} label={isEnglish ? 'Enable X-Auth Support' : '启用 X-Auth 支持'} onChange={(event) => updateEditor({ networkThirdPartyEnabled: event.target.checked })} />
                </div>
                {editor.networkThirdPartyEnabled ? (
                  <div className="gp-basic-grid">
                    <Field label={isEnglish ? 'X-Auth Group Name' : 'X-Auth 组名称'} required hint={isEnglish ? 'Group name for third-party IPSec clients.' : '第三方 IPSec 客户端的组名称。'}>
                      <TextInput value={editor.networkThirdPartyGroupName} spellCheck={false} aria-label={isEnglish ? 'X-Auth group name' : 'X-Auth 组名称'} onChange={(event) => updateEditor({ networkThirdPartyGroupName: event.target.value })} />
                    </Field>
                    <Field label={isEnglish ? 'X-Auth Group Password' : 'X-Auth 组密码'} required hint={isEnglish ? 'Encrypted on the device; leave blank to keep the existing password.' : '由设备加密保存；留空则保留已有密码。'}>
                      <TextInput type="password" value={editor.networkThirdPartyGroupPassword} spellCheck={false} autoComplete="off" placeholder={editor.networkThirdPartyPasswordSet ? (isEnglish ? 'Set (encrypted); leave blank to keep' : '已设置（加密）；留空保持不变') : ''} aria-label={isEnglish ? 'X-Auth group password' : 'X-Auth 组密码'} onChange={(event) => updateEditor({ networkThirdPartyGroupPassword: event.target.value })} />
                    </Field>
                    <Field label={isEnglish ? 'Rekey Without Authentication' : '重密钥时跳过认证'}>
                      <Checkbox checked={editor.networkThirdPartyRekeyNoAuth} label={isEnglish ? 'Skip authentication on IKE rekey' : 'IKE 重密钥时跳过认证'} onChange={(event) => updateEditor({ networkThirdPartyRekeyNoAuth: event.target.checked })} />
                    </Field>
                  </div>
                ) : null}
              </section>
            ) : null}

            {editor.tunnelMode && editor.satelliteTunnel ? (
              <section className="gp-section">
                <div className="gp-section-head">
                  <div>
                    <h3>{isEnglish ? 'Site-to-Site Client' : '站点到站点客户端'}</h3>
                    <p>{isEnglish ? 'Configure the satellite client IP pool, DNS, split tunneling, tunnel monitoring, IPSec crypto profile and routing updates for the selected satellite tunnel.' : '为所选卫星隧道配置客户端 IP 地址池、DNS、拆分隧道、隧道监控、IPSec 加密配置文件与路由更新。'}</p>
                  </div>
                </div>
                <div className="gp-basic-grid">
                  <Field label={isEnglish ? 'Configuration Refresh Interval (hours)' : '配置刷新间隔（小时）'} hint={isEnglish ? '1–48 hours; default 2.' : '范围 1–48 小时，默认 2。'}>
                    <TextInput value={editor.siteConfigRefresh} spellCheck={false} aria-label={isEnglish ? 'Site-to-site configuration refresh interval' : '站点到站点配置刷新间隔'} onChange={(event) => updateEditor({ siteConfigRefresh: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Inheritance Source' : '继承源'} hint={isEnglish ? 'Dynamic interface (DHCP or PPPoE) used for address inheritance.' : '用于地址继承的动态接口（DHCP 或 PPPoE）。'}>
                    <SelectInput value={editor.siteInheritanceSource} aria-label={isEnglish ? 'Site-to-site inheritance source' : '站点到站点继承源'} onChange={(event) => updateEditor({ siteInheritanceSource: event.target.value })}>
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {interfaces.map((name) => <option key={name} value={name}>{name}</option>)}
                      {editor.siteInheritanceSource && !interfaces.includes(editor.siteInheritanceSource) ? <option value={editor.siteInheritanceSource}>{editor.siteInheritanceSource}</option> : null}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'IP Pools' : 'IP 地址池'} hint={isEnglish ? 'CIDR or address ranges, comma or newline separated. These addresses are added to the firewall routing table.' : 'CIDR 或地址范围，逗号或换行分隔；这些地址会加入防火墙路由表。'}>
                    <Textarea rows={3} value={editor.siteIpPools} spellCheck={false} aria-label={isEnglish ? 'Site-to-site IP pools' : '站点到站点 IP 地址池'} placeholder="10.20.30.0/24" onChange={(event) => updateEditor({ siteIpPools: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Split Tunnel Access Routes' : '拆分隧道访问路由'} hint={isEnglish ? 'Subnets added to the client routing table.' : '添加到客户端路由表的子网。'}>
                    <Textarea rows={3} value={editor.siteSplitRoutes} spellCheck={false} aria-label={isEnglish ? 'Site-to-site split tunnel access routes' : '站点到站点拆分隧道访问路由'} placeholder="172.16.1.0/24" onChange={(event) => updateEditor({ siteSplitRoutes: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Primary DNS' : '主 DNS'}>
                    <TextInput value={editor.siteDnsPrimary} spellCheck={false} aria-label={isEnglish ? 'Site-to-site primary DNS' : '站点到站点主 DNS'} onChange={(event) => updateEditor({ siteDnsPrimary: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Secondary DNS' : '备用 DNS'}>
                    <TextInput value={editor.siteDnsSecondary} spellCheck={false} aria-label={isEnglish ? 'Site-to-site secondary DNS' : '站点到站点备用 DNS'} onChange={(event) => updateEditor({ siteDnsSecondary: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'DNS Suffixes' : 'DNS 后缀'} hint={isEnglish ? 'Comma or newline separated; up to 63 characters each.' : '逗号或换行分隔；每个最多 63 个字符。'}>
                    <Textarea rows={2} value={editor.siteDnsSuffixes} spellCheck={false} aria-label={isEnglish ? 'Site-to-site DNS suffixes' : '站点到站点 DNS 后缀'} placeholder="example.com" onChange={(event) => updateEditor({ siteDnsSuffixes: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'IPSec Crypto Profile' : 'IPSec 加密配置文件'}>
                    <SelectInput value={editor.siteIpsecCryptoProfile} aria-label={isEnglish ? 'Site-to-site IPSec crypto profile' : '站点到站点 IPSec 加密配置文件'} onChange={(event) => updateEditor({ siteIpsecCryptoProfile: event.target.value })}>
                      {[...new Set([editor.siteIpsecCryptoProfile, ...ipsecCryptoProfiles].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                    </SelectInput>
                  </Field>
                </div>
                <div className="gp-check-row">
                  <Checkbox checked={editor.siteDnsSuffixInherited} label={isEnglish ? 'Inherit DNS Suffixes' : '继承 DNS 后缀'} onChange={(event) => updateEditor({ siteDnsSuffixInherited: event.target.checked })} />
                  <Checkbox checked={editor.siteTunnelMonitorEnabled} label={isEnglish ? 'Enable Tunnel Monitoring' : '启用隧道监控'} onChange={(event) => updateEditor({ siteTunnelMonitorEnabled: event.target.checked })} />
                  <Checkbox checked={editor.siteAcceptPublishedRoutes} label={isEnglish ? 'Accept Published Routes' : '接受发布的路由'} onChange={(event) => updateEditor({ siteAcceptPublishedRoutes: event.target.checked })} />
                  <Checkbox checked={editor.siteAntiReplay} label={isEnglish ? 'Anti-Replay' : '反重放'} onChange={(event) => updateEditor({ siteAntiReplay: event.target.checked })} />
                  <Checkbox checked={editor.siteCopyTos} label={isEnglish ? 'Copy TOS' : '复制 TOS'} onChange={(event) => updateEditor({ siteCopyTos: event.target.checked })} />
                </div>
                {editor.siteTunnelMonitorEnabled ? (
                  <div className="gp-basic-grid">
                    <Field label={isEnglish ? 'Tunnel Monitor IPv4 Destination' : '隧道监控 IPv4 目标'}>
                      <TextInput value={editor.siteTunnelMonitorDestination} spellCheck={false} aria-label={isEnglish ? 'Site-to-site tunnel monitor IPv4 destination' : '站点到站点隧道监控 IPv4 目标'} onChange={(event) => updateEditor({ siteTunnelMonitorDestination: event.target.value })} />
                    </Field>
                    <Field label={isEnglish ? 'Tunnel Monitor IPv6 Destination' : '隧道监控 IPv6 目标'}>
                      <TextInput value={editor.siteTunnelMonitorDestination6} spellCheck={false} aria-label={isEnglish ? 'Site-to-site tunnel monitor IPv6 destination' : '站点到站点隧道监控 IPv6 目标'} onChange={(event) => updateEditor({ siteTunnelMonitorDestination6: event.target.value })} />
                    </Field>
                    <Field label={isEnglish ? 'Tunnel Monitor Profile' : '隧道监控配置文件'}>
                      <SelectInput value={editor.siteTunnelMonitorProfile} aria-label={isEnglish ? 'Site-to-site tunnel monitor profile' : '站点到站点隧道监控配置文件'} onChange={(event) => updateEditor({ siteTunnelMonitorProfile: event.target.value })}>
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {tunnelMonitorProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
                        {editor.siteTunnelMonitorProfile && !tunnelMonitorProfiles.includes(editor.siteTunnelMonitorProfile) ? <option value={editor.siteTunnelMonitorProfile}>{editor.siteTunnelMonitorProfile}</option> : null}
                      </SelectInput>
                    </Field>
                  </div>
                ) : null}
                {editor.siteAcceptPublishedRoutes ? (
                  <Field label={isEnglish ? 'Permitted Subnets' : '允许的子网'} hint={isEnglish ? 'Subnets accepted from routes published by the satellite.' : '接受卫星发布路由的子网。'}>
                    <Textarea rows={2} value={editor.siteValidNetworks} spellCheck={false} aria-label={isEnglish ? 'Site-to-site permitted subnets' : '站点到站点允许的子网'} placeholder="10.0.0.0/8" onChange={(event) => updateEditor({ siteValidNetworks: event.target.value })} />
                  </Field>
                ) : null}
              </section>
            ) : null}

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Session and Roles' : '会话与角色'}</h3>
                  <p>{isEnglish ? 'Session lifetime, inactivity logout and notification messages for the default role.' : '默认角色的会话有效期、非活动注销与通知消息。'}</p>
                </div>
              </div>
              <div className="gp-local-grid">
                <Field label={isEnglish ? 'Login Lifetime Unit' : '登录有效期单位'}>
                  <SelectInput aria-label={isEnglish ? 'Login lifetime unit' : '登录有效期单位'} value={editor.roleLoginUnit} onChange={(event) => updateEditor({ roleLoginUnit: event.target.value === 'hours' ? 'hours' : event.target.value === 'minutes' ? 'minutes' : 'days' })}>
                    <option value="days">{isEnglish ? 'Days' : '天'}</option>
                    <option value="hours">{isEnglish ? 'Hours' : '小时'}</option>
                    <option value="minutes">{isEnglish ? 'Minutes' : '分钟'}</option>
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Login Lifetime' : '登录有效期'} required hint={editor.roleLoginUnit === 'days' ? (isEnglish ? '1–30 days.' : '范围 1–30 天。') : editor.roleLoginUnit === 'hours' ? (isEnglish ? '2–720 hours.' : '范围 2–720 小时。') : (isEnglish ? '120–43200 minutes.' : '范围 120–43200 分钟。')}>
                  <TextInput aria-label={isEnglish ? 'Login lifetime' : '登录有效期'} value={editor.roleLoginValue} spellCheck={false} placeholder="30" onChange={(event) => updateEditor({ roleLoginValue: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Inactivity Logout (minutes)' : '非活动注销（分钟）'} hint={isEnglish ? 'Optional; 5–43200 minutes.' : '可选；范围 5–43200 分钟。'}>
                  <TextInput aria-label={isEnglish ? 'Inactivity logout' : '非活动注销'} value={editor.roleInactivityLogout} spellCheck={false} placeholder="30" onChange={(event) => updateEditor({ roleInactivityLogout: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Lifetime Notify Prior (minutes)' : '到期提前通知（分钟）'} hint={isEnglish ? '0–60 minutes before lifetime expires.' : '会话到期前 0–60 分钟通知。'}>
                  <TextInput aria-label={isEnglish ? 'Lifetime notify prior' : '到期提前通知'} value={editor.roleLifetimeNotifyPrior} spellCheck={false} placeholder="30" onChange={(event) => updateEditor({ roleLifetimeNotifyPrior: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Lifetime Notify Message' : '到期通知消息'} hint={isEnglish ? 'Up to 127 characters.' : '最多 127 个字符。'}>
                  <TextInput aria-label={isEnglish ? 'Lifetime notify message' : '到期通知消息'} value={editor.roleLifetimeNotifyMessage} spellCheck={false} onChange={(event) => updateEditor({ roleLifetimeNotifyMessage: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Inactivity Notify Prior (minutes)' : '非活动提前通知（分钟）'} hint={isEnglish ? '0–60 minutes before inactivity logout.' : '非活动注销前 0–60 分钟通知。'}>
                  <TextInput aria-label={isEnglish ? 'Inactivity notify prior' : '非活动提前通知'} value={editor.roleInactivityNotifyPrior} spellCheck={false} placeholder="30" onChange={(event) => updateEditor({ roleInactivityNotifyPrior: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Inactivity Notify Message' : '非活动通知消息'} hint={isEnglish ? 'Up to 127 characters.' : '最多 127 个字符。'}>
                  <TextInput aria-label={isEnglish ? 'Inactivity notify message' : '非活动通知消息'} value={editor.roleInactivityNotifyMessage} spellCheck={false} onChange={(event) => updateEditor({ roleInactivityNotifyMessage: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Admin Logout Message' : '管理员注销消息'} hint={isEnglish ? 'Up to 127 characters.' : '最多 127 个字符。'}>
                  <TextInput aria-label={isEnglish ? 'Admin logout message' : '管理员注销消息'} value={editor.roleAdminLogoutNotifyMessage} spellCheck={false} onChange={(event) => updateEditor({ roleAdminLogoutNotifyMessage: event.target.value })} />
                </Field>
              </div>
              <div className="gp-log-checks">
                <Checkbox checked={editor.roleAdminLogoutNotify} label={isEnglish ? 'Notify users on admin logout' : '管理员注销时通知用户'} onChange={(event) => updateEditor({ roleAdminLogoutNotify: event.target.checked })} />
              </div>
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Security Restrictions' : '安全限制'}</h3>
                  <p>{isEnglish ? 'Harden GlobalProtect sessions and optionally enforce the original source IP through cookie binding.' : '加固 GlobalProtect 会话，并可选择通过 Cookie 绑定强制原始源 IP。'}</p>
                </div>
              </div>
              <div className="gp-log-checks">
                <Checkbox checked={editor.disallowAutoRestoration} label={isEnglish ? 'Disallow automatic restoration of SSL VPN' : '禁止自动恢复 SSL VPN'} onChange={(event) => updateEditor({ disallowAutoRestoration: event.target.checked })} />
                <Checkbox checked={editor.sourceIpEnforcement} label={isEnglish ? 'Enable source IP enforcement' : '启用源 IP 强制'} onChange={(event) => updateEditor({ sourceIpEnforcement: event.target.checked })} />
              </div>
              <div className="gp-local-grid">
                <Field label={isEnglish ? 'Source IP Mode' : '源 IP 模式'}>
                  <SelectInput aria-label={isEnglish ? 'Source IP mode' : '源 IP 模式'} value={editor.sourceIpChoice} disabled={!editor.sourceIpEnforcement} onChange={(event) => updateEditor({ sourceIpChoice: event.target.value === 'custom' ? 'custom' : 'default' })}>
                    <option value="default">{isEnglish ? 'Original source IP' : '原始源 IP'}</option>
                    <option value="custom">{isEnglish ? 'Custom netmask' : '自定义掩码'}</option>
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Source IPv4 Netmask' : '源 IPv4 掩码'} hint={isEnglish ? '0–32; used with custom mode.' : '0–32；自定义模式使用。'}>
                  <TextInput aria-label={isEnglish ? 'Source IPv4 netmask' : '源 IPv4 掩码'} value={editor.sourceIpv4Netmask} disabled={!editor.sourceIpEnforcement || editor.sourceIpChoice !== 'custom'} spellCheck={false} placeholder="32" onChange={(event) => updateEditor({ sourceIpv4Netmask: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Source IPv6 Netmask' : '源 IPv6 掩码'} hint={isEnglish ? '0–128; used with custom mode.' : '0–128；自定义模式使用。'}>
                  <TextInput aria-label={isEnglish ? 'Source IPv6 netmask' : '源 IPv6 掩码'} value={editor.sourceIpv6Netmask} disabled={!editor.sourceIpEnforcement || editor.sourceIpChoice !== 'custom'} spellCheck={false} placeholder="128" onChange={(event) => updateEditor({ sourceIpv6Netmask: event.target.value })} />
                </Field>
              </div>
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'HIP Notifications' : 'HIP 通知'}</h3>
                  <p>{isEnglish ? 'Show match and non-match messages on GlobalProtect clients according to the selected HIP profile.' : '根据所选 HIP 配置文件在 GlobalProtect 客户端显示匹配与不匹配通知。'}</p>
                </div>
              </div>
              <GpHipNotificationEditor rows={editor.hipNotifications} onChange={(hipNotifications) => updateEditor({ hipNotifications })} hipProfiles={hipProfiles} isEnglish={isEnglish} />
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'GlobalProtect DHCP' : 'GlobalProtect DHCP'}</h3>
                  <p>{isEnglish ? 'Optional DHCP-based IP assignment for GlobalProtect users.' : '可选的 GlobalProtect 用户 DHCP 地址分配。'}</p>
                </div>
              </div>
              <div className="gp-log-checks">
                <Checkbox checked={editor.gpDhcpEnabled} label={isEnglish ? 'Enable GP DHCP' : '启用 GP DHCP'} onChange={(event) => updateEditor({ gpDhcpEnabled: event.target.checked })} />
              </div>
              <div className="gp-local-grid">
                <Field label={isEnglish ? 'DHCP Timeout' : 'DHCP 超时'} hint={isEnglish ? '1–120.' : '范围 1–120。'}>
                  <TextInput aria-label={isEnglish ? 'GP DHCP timeout' : 'GP DHCP 超时'} value={editor.gpDhcpTimeout} disabled={!editor.gpDhcpEnabled} spellCheck={false} placeholder="5" onChange={(event) => updateEditor({ gpDhcpTimeout: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'DHCP Retries' : 'DHCP 重试次数'} hint={isEnglish ? '0–5.' : '范围 0–5。'}>
                  <TextInput aria-label={isEnglish ? 'GP DHCP retries' : 'GP DHCP 重试次数'} value={editor.gpDhcpRetries} disabled={!editor.gpDhcpEnabled} spellCheck={false} placeholder="0" onChange={(event) => updateEditor({ gpDhcpRetries: event.target.value })} />
                </Field>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="gp-editor-note">
              {isEnglish ? 'Existing client-auth extra fields are preserved when editing. Remote user and satellite tunnel bindings are reused when already present.' : '编辑已有网关时，认证条目中未展示的高级字段会原样保留；远程用户与卫星隧道已有绑定时会直接复用。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
