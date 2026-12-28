import type { JSX } from 'react'
import ipaddr from 'ipaddr.js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  DoorOpen,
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
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import {
  GpClientAuthEditor,
  GP_OS_OPTIONS,
  applyGpLocalAddress,
  buildGpClientAuthNode,
  collectGpInterfaceNames,
  gpChild,
  gpEntryNames,
  gpJoinMembers,
  gpReadBool,
  gpReadText,
  gpRemoveChildren,
  gpSetBool,
  gpSetMemberArray,
  gpSplitList,
  gpSetText,
  readGpClientAuthRows,
  readGpLocalAddress,
  type GpClientAuthRow,
  type GpClientConfigGatewayRow,
  type GpClientConfigRegistryKeyRow,
  type GpClientConfigPlistRow,
  type GpClientConfigHipRegistryKeyRow,
  type GpClientConfigHipPlistRow,
  type GpClientConfigHipExclusionCategoryRow,
  type GpClientConfigAppConfigRow
} from './gpShared'
import { GpClientConfigGateways } from './GpClientConfigGateways'
import { GpClientConfigAuthOverride } from './GpClientConfigAuthOverride'
import { GpClientConfigAgentUi } from './GpClientConfigAgentUi'
import { GpClientConfigCustomChecks } from './GpClientConfigCustomChecks'
import { GpClientConfigHipCollection } from './GpClientConfigHipCollection'
import { GpClientConfigAppConfig } from './GpClientConfigAppConfig'
import './GlobalProtectGatewaysPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const IP_FAMILIES = [
  { value: 'ipv4', label: 'IPv4 Only', labelZh: '仅 IPv4' },
  { value: 'ipv6', label: 'IPv6 Only', labelZh: '仅 IPv6' },
  { value: 'ipv4_ipv6', label: 'IPv4 and IPv6', labelZh: 'IPv4 与 IPv6' }
]

export interface ClientRootCaRow {
  name: string
  installInCertStore: boolean
}

export interface PortalClientConfigRow {
  key: string
  name: string
  os: string
  refreshConfig: boolean
  internalHostIp: string
  internalHostHostname: string
  clientCertificateMode: '' | 'local' | 'scep'
  clientCertificate: string
  internalHostV6Ip: string
  internalHostV6Hostname: string
  mdmAddress: string
  mdmPort: '443' | '7443' | '8443'
  thirdPartyVpnClients: string
  externalCutoffTime: string
  internalGateways: GpClientConfigGatewayRow[]
  externalGateways: GpClientConfigGatewayRow[]
  authOverrideGenerateCookie: boolean
  authOverrideAcceptCookie: boolean
  authOverrideLifetimeUnit: 'days' | 'hours' | 'minutes'
  authOverrideLifetimeValue: string
  authOverrideCert: string
  agentUiPasscodeSet: boolean
  agentUiPasscode: string
  agentUiPasscodeClear: boolean
  agentUiUninstallPasswordSet: boolean
  agentUiUninstallPassword: string
  agentUiUninstallPasswordClear: boolean
  agentUiOverrideTimeout: string
  agentUiMaxOverrides: string
  agentUiWelcomePage: string
  customRegistryKeys: GpClientConfigRegistryKeyRow[]
  customPlists: GpClientConfigPlistRow[]
  hipCollectData: boolean
  hipMaxWaitTime: string
  hipCertProfile: string
  hipWinRegistryKeys: GpClientConfigHipRegistryKeyRow[]
  hipMacPlists: GpClientConfigHipPlistRow[]
  hipWinProcesses: string
  hipMacProcesses: string
  hipLinuxProcesses: string
  hipExclusionCategories: GpClientConfigHipExclusionCategoryRow[]
  gpAppConfigs: GpClientConfigAppConfigRow[]
  machineAccountWithSerial: '' | 'no' | 'yes'
  saveUserCredentials: '0' | '1' | '2' | '3'
  portal2fa: boolean
  internalGateway2fa: boolean
  autoDiscoveryExternalGateway2fa: boolean
  manualOnlyGateway2fa: boolean
  sourceUser: string
  certificateProfile: string
  original?: XmlElement
}

export interface PortalCustomCheckRow {
  key: string
  name: string
  value: string
}

export interface SatelliteGatewayRow {
  key: string
  name: string
  type: 'fqdn' | 'ipv4' | 'ipv6'
  address: string
  priority: string
  ipv6Preferred: boolean
}

export interface SatelliteConfigRow {
  key: string
  name: string
  refreshInterval: string
  sourceUsers: string
  devices: string
  gateways: SatelliteGatewayRow[]
}

export interface ClientlessAppMappingRow {
  key: string
  name: string
  sourceUsers: string
  applications: string[]
  enableAddressBar: boolean
  displayAgentDownloadLink: boolean
  original?: XmlElement
}

export interface ClientlessProxyRow {
  key: string
  name: string
  domains: string[]
  useProxy: boolean
  server: string
  port: string
  user: string
  password: string
  passwordPresent: boolean
  original?: XmlElement
}

export interface ClientlessCryptoState {
  minVersion: string
  maxVersion: string
  keyRsa: boolean
  keyDhe: boolean
  keyEcdhe: boolean
  enc3des: boolean
  encRc4: boolean
  encAes128Cbc: boolean
  encAes256Cbc: boolean
  encAes128Gcm: boolean
  encAes256Gcm: boolean
  authMd5: boolean
  authSha1: boolean
  authSha256: boolean
  authSha384: boolean
  blockExpired: boolean
  blockUntrusted: boolean
  blockUnknown: boolean
  blockTimeout: boolean
}

export interface PortalEditor {
  isNew: boolean
  originalName: string
  name: string
  localInterface: string
  ipFamily: string
  localIp: string
  sslProfile: string
  certProfile: string
  logSuccess: boolean
  logFail: boolean
  logSetting: string
  customLoginPage: string
  customHomePage: string
  customHelpPage: string
  dataCollectionCertProfile: string
  customChecksMac: PortalCustomCheckRow[]
  customChecksWindows: PortalCustomCheckRow[]
  clientAuthRows: GpClientAuthRow[]
  clientlessHostname: string
  clientlessZone: string
  clientlessDnsProxy: string
  clientlessLoginUnit: 'hours' | 'minutes'
  clientlessLoginValue: string
  clientlessInactivityUnit: 'minutes' | 'hours'
  clientlessInactivityValue: string
  clientlessMaxUser: string
  clientlessExcludedDomains: string[]
  clientlessAppMappings: ClientlessAppMappingRow[]
  clientlessCrypto: ClientlessCryptoState
  clientlessProxies: ClientlessProxyRow[]
  clientConfigRootCas: ClientRootCaRow[]
  clientConfigRows: PortalClientConfigRow[]
  clientAgentOverrideKey: string
  clientAgentOverrideKeySet: boolean
  clientAgentOverrideKeyClear: boolean
  satelliteRootCas: string[]
  satelliteClientCertMode: 'local' | 'scep'
  satelliteIssuingCert: string
  satelliteOcspResponder: string
  satelliteCertLifetime: string
  satelliteCertRenewal: string
  satelliteScep: string
  satelliteScepRenewal: string
  satelliteConfigs: SatelliteConfigRow[]
  entry: XmlElement | null
}

const CLIENTLESS_MANAGED_TAGS = new Set(['hostname', 'security-zone', 'dns-proxy', 'login-lifetime', 'inactivity-logout', 'max-user', 'rewrite-exclude-domain-list', 'apps-to-user-mapping', 'crypto-settings', 'proxy-server-setting'])

const CLIENTLESS_DEFAULT_CRYPTO: ClientlessCryptoState = {
  minVersion: 'tls1-0',
  maxVersion: 'max',
  keyRsa: true,
  keyDhe: true,
  keyEcdhe: true,
  enc3des: true,
  encRc4: true,
  encAes128Cbc: true,
  encAes256Cbc: true,
  encAes128Gcm: true,
  encAes256Gcm: true,
  authMd5: false,
  authSha1: true,
  authSha256: true,
  authSha384: true,
  blockExpired: false,
  blockUntrusted: false,
  blockUnknown: false,
  blockTimeout: false
}

const SATELLITE_MANAGED_TAGS = new Set(['root-ca', 'client-certificate', 'configs'])

const CLIENT_CONFIG_MANAGED_TAGS = new Set(['root-ca', 'agent-user-override-key', 'configs'])

function readClientConfigGatewayList(gateways: XmlElement | null, kind: 'internal' | 'external'): GpClientConfigGatewayRow[] {
  const section = gpChild(gateways, kind)
  const list = gpChild(section, 'list')
  if (!list) return []
  return list.children
    .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((child) => {
      const fqdn = gpReadText(child, 'fqdn')
      const ip = gpChild(child, 'ip')
      const ipv4 = gpReadText(ip, 'ipv4')
      const ipv6 = gpReadText(ip, 'ipv6')
      return {
        key: nextPortalRowKey('client-gateway'),
        name: child.attributes.name ?? '',
        addressType: (fqdn ? 'fqdn' : ipv4 ? 'ipv4' : ipv6 ? 'ipv6' : 'fqdn') as GpClientConfigGatewayRow['addressType'],
        address: fqdn || ipv4 || ipv6 || '',
        sourceIps: gpJoinMembers(child, 'source-ip'),
        original: cloneElement(child)
      }
    })
}

function readClientConfigCustomChecks(child: XmlElement): { customRegistryKeys: GpClientConfigRegistryKeyRow[]; customPlists: GpClientConfigPlistRow[] } {
  const criteria = gpChild(gpChild(child, 'custom-checks'), 'criteria')
  const registryKeys = (gpChild(criteria, 'registry-key')?.children ?? [])
    .filter((entry) => entry.tag === 'entry' && Boolean(entry.attributes.name))
    .map((entry) => ({
      key: nextPortalRowKey('custom-registry-key'),
      name: entry.attributes.name ?? '',
      defaultValueData: gpReadText(entry, 'default-value-data'),
      negate: gpReadBool(entry, 'negate'),
      values: (gpChild(entry, 'registry-value')?.children ?? [])
        .filter((value) => value.tag === 'entry' && Boolean(value.attributes.name))
        .map((value) => ({
          key: nextPortalRowKey('custom-registry-value'),
          name: value.attributes.name ?? '',
          valueData: gpReadText(value, 'value-data'),
          negate: gpReadBool(value, 'negate'),
          original: cloneElement(value)
        })),
      original: cloneElement(entry)
    }))
  const plists = (gpChild(criteria, 'plist')?.children ?? [])
    .filter((entry) => entry.tag === 'entry' && Boolean(entry.attributes.name))
    .map((entry) => ({
      key: nextPortalRowKey('custom-plist'),
      name: entry.attributes.name ?? '',
      negate: gpReadBool(entry, 'negate'),
      keys: (gpChild(entry, 'key')?.children ?? [])
        .filter((key) => key.tag === 'entry' && Boolean(key.attributes.name))
        .map((key) => ({
          key: nextPortalRowKey('custom-plist-key'),
          name: key.attributes.name ?? '',
          value: gpReadText(key, 'value'),
          negate: gpReadBool(key, 'negate'),
          original: cloneElement(key)
        })),
      original: cloneElement(entry)
    }))
  return { customRegistryKeys: registryKeys, customPlists: plists }
}

function applyClientConfigCustomChecks(item: XmlElement, row: PortalClientConfigRow): void {
  const existing = gpChild(item, 'custom-checks')
  if (!existing && row.customRegistryKeys.length === 0 && row.customPlists.length === 0) return
  const customChecks = existing ? cloneElement(existing) : emptyElement('custom-checks')
  const criteria = gpChild(customChecks, 'criteria') ? cloneElement(gpChild(customChecks, 'criteria')!) : emptyElement('criteria')
  gpRemoveChildren(criteria, 'registry-key')
  if (row.customRegistryKeys.length > 0) {
    const registryKey = emptyElement('registry-key')
    for (const keyRow of row.customRegistryKeys) {
      if (!keyRow.name.trim()) continue
      const entry = keyRow.original ? cloneElement(keyRow.original) : emptyElement('entry', { name: keyRow.name.trim() })
      entry.attributes.name = keyRow.name.trim()
      gpRemoveChildren(entry, 'default-value-data')
      if (keyRow.defaultValueData.trim()) gpSetText(entry, 'default-value-data', keyRow.defaultValueData.trim())
      gpSetBool(entry, 'negate', keyRow.negate)
      gpRemoveChildren(entry, 'registry-value')
      if (keyRow.values.some((value) => value.name.trim())) {
        const values = emptyElement('registry-value')
        for (const valueRow of keyRow.values) {
          if (!valueRow.name.trim()) continue
          const value = valueRow.original ? cloneElement(valueRow.original) : emptyElement('entry', { name: valueRow.name.trim() })
          value.attributes.name = valueRow.name.trim()
          gpRemoveChildren(value, 'value-data')
          if (valueRow.valueData.trim()) gpSetText(value, 'value-data', valueRow.valueData.trim())
          gpSetBool(value, 'negate', valueRow.negate)
          values.children.push(value)
        }
        if (values.children.length > 0) entry.children.push(values)
      }
      registryKey.children.push(entry)
    }
    if (registryKey.children.length > 0) criteria.children.push(registryKey)
  }
  gpRemoveChildren(criteria, 'plist')
  if (row.customPlists.length > 0) {
    const plist = emptyElement('plist')
    for (const plistRow of row.customPlists) {
      if (!plistRow.name.trim()) continue
      const entry = plistRow.original ? cloneElement(plistRow.original) : emptyElement('entry', { name: plistRow.name.trim() })
      entry.attributes.name = plistRow.name.trim()
      gpSetBool(entry, 'negate', plistRow.negate)
      gpRemoveChildren(entry, 'key')
      if (plistRow.keys.some((key) => key.name.trim())) {
        const keys = emptyElement('key')
        for (const keyRow of plistRow.keys) {
          if (!keyRow.name.trim()) continue
          const key = keyRow.original ? cloneElement(keyRow.original) : emptyElement('entry', { name: keyRow.name.trim() })
          key.attributes.name = keyRow.name.trim()
          gpRemoveChildren(key, 'value')
          if (keyRow.value.trim()) gpSetText(key, 'value', keyRow.value.trim())
          gpSetBool(key, 'negate', keyRow.negate)
          keys.children.push(key)
        }
        if (keys.children.length > 0) entry.children.push(keys)
      }
      plist.children.push(entry)
    }
    if (plist.children.length > 0) criteria.children.push(plist)
  }
  gpRemoveChildren(customChecks, 'criteria')
  if (criteria.children.length > 0) customChecks.children.push(criteria)
  gpRemoveChildren(item, 'custom-checks')
  if (customChecks.children.length > 0) item.children.push(customChecks)
}

function readClientConfig(entry: XmlElement): Pick<PortalEditor, 'clientConfigRootCas' | 'clientConfigRows' | 'clientAgentOverrideKey' | 'clientAgentOverrideKeySet' | 'clientAgentOverrideKeyClear'> {
  const clientConfig = gpChild(entry, 'client-config')
  const rootCa = clientConfig ? gpChild(clientConfig, 'root-ca') : null
  const configs = clientConfig ? gpChild(clientConfig, 'configs') : null
  return {
    clientConfigRootCas: (rootCa?.children ?? [])
      .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
      .map((child) => ({
        name: child.attributes.name ?? '',
        installInCertStore: gpReadBool(child, 'install-in-cert-store')
      })),
    clientConfigRows: (configs?.children ?? [])
      .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
      .map((child) => {
        const certificate = gpChild(child, 'certificate')
        const criteria = certificate ? gpChild(certificate, 'criteria') : null
        return {
          key: `client-config-${nextPortalRowKey('client-config')}`,
          name: child.attributes.name ?? '',
          os: (child.children.find((node) => node.tag === 'os')?.children ?? []).filter((node) => node.tag === 'member').map((node) => node.text?.trim() ?? '').filter(Boolean).join(', ') || 'Any',
          refreshConfig: gpReadBool(child, 'refresh-config', true),
          internalHostIp: gpReadText(gpChild(child, 'internal-host-detection'), 'ip-address'),
          internalHostHostname: gpReadText(gpChild(child, 'internal-host-detection'), 'hostname'),
          clientCertificateMode: (() => { const cert = gpChild(child, 'client-certificate'); if (!cert) return ''; if (gpChild(cert, 'local')) return 'local'; if (gpChild(cert, 'scep')) return 'scep'; return '' })() as PortalClientConfigRow['clientCertificateMode'],
          clientCertificate: (() => { const cert = gpChild(child, 'client-certificate'); if (!cert) return ''; return gpReadText(cert, 'local') || gpReadText(cert, 'scep') || '' })(),
          internalHostV6Ip: gpReadText(gpChild(child, 'internal-host-detection-v6'), 'ip-address'),
          internalHostV6Hostname: gpReadText(gpChild(child, 'internal-host-detection-v6'), 'hostname'),
          mdmAddress: gpReadText(child, 'mdm-address'),
          mdmPort: (['443', '7443', '8443'].includes(gpReadText(child, 'mdm-enrollment-port')) ? gpReadText(child, 'mdm-enrollment-port') : '443') as PortalClientConfigRow['mdmPort'],
          thirdPartyVpnClients: (child.children.find((node) => node.tag === 'third-party-vpn-clients')?.children ?? []).filter((node) => node.tag === 'member').map((node) => node.text?.trim() ?? '').filter(Boolean).join(', '),
          externalCutoffTime: gpReadText(gpChild(gpChild(child, 'gateways'), 'external'), 'cutoff-time') || '5',
          internalGateways: readClientConfigGatewayList(gpChild(child, 'gateways'), 'internal'),
          externalGateways: readClientConfigGatewayList(gpChild(child, 'gateways'), 'external'),
          authOverrideGenerateCookie: gpReadBool(gpChild(child, 'authentication-override'), 'generate-cookie'),
          authOverrideAcceptCookie: Boolean(gpChild(gpChild(child, 'authentication-override'), 'accept-cookie')),
          authOverrideLifetimeUnit: (() => { const lifetime = gpChild(gpChild(gpChild(child, 'authentication-override'), 'accept-cookie'), 'cookie-lifetime'); if (gpChild(lifetime, 'lifetime-in-days')) return 'days'; if (gpChild(lifetime, 'lifetime-in-minutes')) return 'minutes'; return 'hours' })(),
          authOverrideLifetimeValue: (() => { const lifetime = gpChild(gpChild(gpChild(child, 'authentication-override'), 'accept-cookie'), 'cookie-lifetime'); return gpReadText(lifetime, 'lifetime-in-days') || gpReadText(lifetime, 'lifetime-in-minutes') || gpReadText(lifetime, 'lifetime-in-hours') })(),
          authOverrideCert: gpReadText(gpChild(child, 'authentication-override'), 'cookie-encrypt-decrypt-cert'),
          agentUiPasscodeSet: Boolean(gpReadText(gpChild(child, 'agent-ui'), 'passcode')),
          agentUiPasscode: '',
          agentUiPasscodeClear: false,
          agentUiUninstallPasswordSet: Boolean(gpReadText(gpChild(child, 'agent-ui'), 'uninstall-password')),
          agentUiUninstallPassword: '',
          agentUiUninstallPasswordClear: false,
          agentUiOverrideTimeout: gpReadText(gpChild(child, 'agent-ui'), 'agent-user-override-timeout'),
          agentUiMaxOverrides: gpReadText(gpChild(child, 'agent-ui'), 'max-agent-user-overrides'),
          agentUiWelcomePage: gpReadText(gpChild(gpChild(child, 'agent-ui'), 'welcome-page'), 'page'),
          ...readClientConfigCustomChecks(child),
          hipCollectData: gpReadBool(gpChild(child, 'hip-collection'), 'collect-hip-data', true),
          hipMaxWaitTime: gpReadText(gpChild(child, 'hip-collection'), 'max-wait-time') || '20',
          hipCertProfile: gpReadText(gpChild(child, 'hip-collection'), 'certificate-profile'),
          hipWinRegistryKeys: (gpChild(gpChild(gpChild(gpChild(child, 'hip-collection'), 'custom-checks'), 'windows'), 'registry-key')?.children ?? []).filter((entry) => entry.tag === 'entry' && Boolean(entry.attributes.name)).map((entry) => ({ key: nextPortalRowKey('hip-registry-key'), name: entry.attributes.name ?? '', values: gpJoinMembers(entry, 'registry-value'), original: cloneElement(entry) })),
          hipMacPlists: (gpChild(gpChild(gpChild(gpChild(child, 'hip-collection'), 'custom-checks'), 'mac-os'), 'plist')?.children ?? []).filter((entry) => entry.tag === 'entry' && Boolean(entry.attributes.name)).map((entry) => ({ key: nextPortalRowKey('hip-plist'), name: entry.attributes.name ?? '', keys: gpJoinMembers(entry, 'key'), original: cloneElement(entry) })),
          hipWinProcesses: gpJoinMembers(gpChild(gpChild(gpChild(child, 'hip-collection'), 'custom-checks'), 'windows'), 'process-list'),
          hipMacProcesses: gpJoinMembers(gpChild(gpChild(gpChild(child, 'hip-collection'), 'custom-checks'), 'mac-os'), 'process-list'),
          hipLinuxProcesses: gpJoinMembers(gpChild(gpChild(gpChild(child, 'hip-collection'), 'custom-checks'), 'linux'), 'process-list'),
          hipExclusionCategories: (gpChild(gpChild(gpChild(child, 'hip-collection'), 'exclusion'), 'category')?.children ?? []).filter((entry) => entry.tag === 'entry' && Boolean(entry.attributes.name)).map((entry) => ({ key: nextPortalRowKey('hip-exclusion-category'), name: entry.attributes.name ?? '', vendors: (gpChild(entry, 'vendor')?.children ?? []).filter((vendor) => vendor.tag === 'entry' && Boolean(vendor.attributes.name)).map((vendor) => ({ key: nextPortalRowKey('hip-exclusion-vendor'), name: vendor.attributes.name ?? '', products: gpJoinMembers(vendor, 'product'), original: cloneElement(vendor) })), original: cloneElement(entry) })),
          gpAppConfigs: (gpChild(gpChild(child, 'gp-app-config'), 'config')?.children ?? []).filter((entry) => entry.tag === 'entry' && Boolean(entry.attributes.name)).map((entry) => ({ key: nextPortalRowKey('gp-app-config'), name: entry.attributes.name ?? '', values: gpJoinMembers(entry, 'value'), original: cloneElement(entry) })),
          machineAccountWithSerial: (() => { const serial = gpChild(child, 'machine-account-exists-with-serialno'); if (!serial) return ''; if (gpChild(serial, 'yes')) return 'yes'; if (gpChild(serial, 'no')) return 'no'; return '' })(),
          saveUserCredentials: (['0', '1', '2', '3'].includes(gpReadText(child, 'save-user-credentials')) ? gpReadText(child, 'save-user-credentials') : '1') as PortalClientConfigRow['saveUserCredentials'],
          portal2fa: gpReadBool(child, 'portal-2fa'),
          internalGateway2fa: gpReadBool(child, 'internal-gateway-2fa'),
          autoDiscoveryExternalGateway2fa: gpReadBool(child, 'auto-discovery-external-gateway-2fa'),
          manualOnlyGateway2fa: gpReadBool(child, 'manual-only-gateway-2fa'),
          sourceUser: (child.children.find((node) => node.tag === 'source-user')?.children ?? []).filter((node) => node.tag === 'member').map((node) => node.text?.trim() ?? '').filter(Boolean).join(', '),
          certificateProfile: gpReadText(criteria, 'certificate-profile'),
          original: cloneElement(child)
        }
      }),
    clientAgentOverrideKey: '',
    clientAgentOverrideKeySet: Boolean(gpReadText(clientConfig, 'agent-user-override-key')),
    clientAgentOverrideKeyClear: false
  }
}

function clientConfigWillExist(editor: PortalEditor): boolean {
  const existing = editor.entry ? gpChild(editor.entry, 'client-config') : null
  const hasHidden = Boolean(existing?.children.some((child) => !CLIENT_CONFIG_MANAGED_TAGS.has(child.tag)))
  return editor.clientConfigRootCas.length > 0 || editor.clientConfigRows.length > 0 || Boolean(editor.clientAgentOverrideKey.trim()) || (editor.clientAgentOverrideKeySet && !editor.clientAgentOverrideKeyClear) || hasHidden
}

export function validatePortalClientConfig(editor: PortalEditor, isEnglish: boolean, certificates: string[], welcomePages: string[] = []): string | null {
  if (!clientConfigWillExist(editor)) return null
  const seen = new Set<string>()
  for (const rawRow of editor.clientConfigRootCas) {
    const name = rawRow.name.trim()
    if (!name) return isEnglish ? 'Trusted root CAs cannot be blank.' : '受信任根 CA 不能为空。'
    if (name.length > 255) return isEnglish ? 'Each root CA name can be up to 255 characters.' : '每条根 CA 名称最多 255 个字符。'
    if (!certificates.includes(name)) return isEnglish ? `Root CA “${name}” was not found on this device.` : `未在设备上找到根 CA“${name}”。`
    const key = name.toLowerCase()
    if (seen.has(key)) return isEnglish ? `Root CA “${name}” is duplicated.` : `根 CA“${name}”重复。`
    seen.add(key)
  }
  const configNames = new Set<string>()
  for (const row of editor.clientConfigRows) {
    const name = row.name.trim()
    if (!name) return isEnglish ? 'Every client configuration needs a name.' : '每个客户端配置都需要填写名称。'
    if (name.length > 31) return isEnglish ? 'Each client configuration name can be up to 31 characters.' : '每条客户端配置名称最多 31 个字符。'
    const key = name.toLowerCase()
    if (configNames.has(key)) return isEnglish ? `Client configuration “${name}” is duplicated.` : `客户端配置“${name}”重复。`
    configNames.add(key)
    if (!['0', '1', '2', '3'].includes(row.saveUserCredentials)) return isEnglish ? 'Select a valid save-user-credentials option.' : '请选择有效的凭据保存策略。'
    for (const user of row.sourceUser.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)) {
      if (user.length > 1023) return isEnglish ? `Source user “${user}” can be up to 1023 characters.` : `源用户“${user}”最多 1023 个字符。`
    }
    for (const gateway of [...row.internalGateways, ...row.externalGateways]) {
      const gatewayName = gateway.name.trim()
      if (!gatewayName) return isEnglish ? 'Every configured gateway needs a name.' : '每个已配置网关都需要填写名称。'
      if (gatewayName.length > 255) return isEnglish ? `Gateway “${gatewayName}” can be up to 255 characters.` : `网关“${gatewayName}”最多 255 个字符。`
      if (!gateway.address.trim()) return isEnglish ? `Gateway “${gatewayName}” needs an address.` : `网关“${gatewayName}”需要填写地址。`
      if (!['fqdn', 'ipv4', 'ipv6'].includes(gateway.addressType)) return isEnglish ? `Gateway “${gatewayName}” has an invalid address type.` : `网关“${gatewayName}”的地址类型无效。`
    }
    const cutoff = row.externalCutoffTime.trim()
    if (cutoff && (!/^\d+$/.test(cutoff) || Number(cutoff) < 0 || Number(cutoff) > 10)) {
      return isEnglish ? 'Gateway discovery cutoff time must be between 0 and 10 seconds.' : '网关发现超时必须在 0–10 秒之间。'
    }
    const authLifetime = row.authOverrideLifetimeValue.trim()
    if (row.authOverrideAcceptCookie && authLifetime) {
      const max = row.authOverrideLifetimeUnit === 'days' ? 365 : row.authOverrideLifetimeUnit === 'minutes' ? 59 : 72
      if (!/^\d+$/.test(authLifetime) || Number(authLifetime) < 1 || Number(authLifetime) > max) {
        return isEnglish ? `Cookie lifetime must be between 1 and ${max} for the selected unit.` : `所选单位的 Cookie 有效期必须在 1–${max} 之间。`
      }
    }
    if (row.authOverrideCert.trim().length > 255) return isEnglish ? 'Cookie encrypt/decrypt certificate can be up to 255 characters.' : 'Cookie 加解密证书最多 255 个字符。'
    const passcode = row.agentUiPasscode.trim()
    if (!row.agentUiPasscodeClear && passcode && (passcode.length < 6 || passcode.length > 64)) return isEnglish ? 'Agent override passcode must be 6–64 characters.' : 'Agent 覆盖密码长度需为 6–64 个字符。'
    const uninstallPassword = row.agentUiUninstallPassword.trim()
    if (!row.agentUiUninstallPasswordClear && uninstallPassword && (uninstallPassword.length < 6 || uninstallPassword.length > 32)) return isEnglish ? 'Agent uninstall password must be 6–32 characters.' : 'Agent 卸载密码长度需为 6–32 个字符。'
    const overrideTimeout = row.agentUiOverrideTimeout.trim()
    if (overrideTimeout && (!/^\d+$/.test(overrideTimeout) || Number(overrideTimeout) < 0)) return isEnglish ? 'Agent user override duration must be a non-negative integer.' : 'Agent 用户覆盖时长必须是非负整数。'
    const maxOverrides = row.agentUiMaxOverrides.trim()
    if (maxOverrides && (!/^\d+$/.test(maxOverrides) || Number(maxOverrides) < 0)) return isEnglish ? 'Maximum agent user overrides must be a non-negative integer.' : 'Agent 最大用户覆盖次数必须是非负整数。'
    if (row.agentUiWelcomePage.trim().length > 63) return isEnglish ? 'Agent welcome page can be up to 63 characters.' : 'Agent 欢迎页路径最多 63 个字符。'
    if (row.agentUiWelcomePage.trim() && !welcomePages.includes(row.agentUiWelcomePage.trim())) return isEnglish ? 'Agent welcome page must be an existing GlobalProtect custom welcome response page.' : 'Agent 欢迎页必须是已存在的 GlobalProtect 自定义欢迎响应页面。'
    for (const appConfig of row.gpAppConfigs) {
      if (!appConfig.name.trim()) return isEnglish ? 'Every GP App Config entry needs a name.' : '每个 GP App Config 条目都需要填写名称。'
    }
    for (const category of row.hipExclusionCategories) {
      if (!category.name.trim()) return isEnglish ? 'Every HIP exclusion category needs a name.' : '每个 HIP 排除类别都需要填写名称。'
      for (const vendor of category.vendors) {
        if (!vendor.name.trim()) return isEnglish ? `HIP exclusion category “${category.name.trim()}” has a vendor without a name.` : `HIP 排除类别“${category.name.trim()}”存在未填写名称的厂商。`
      }
    }
    for (const registryKey of row.hipWinRegistryKeys) {
      if (!registryKey.name.trim()) return isEnglish ? 'Every HIP registry key check needs a name.' : '每个 HIP 注册表键检查都需要填写名称。'
    }
    for (const plist of row.hipMacPlists) {
      if (!plist.name.trim()) return isEnglish ? 'Every HIP plist check needs a name.' : '每个 HIP Plist 检查都需要填写名称。'
    }
    const hipWait = row.hipMaxWaitTime.trim()
    if (hipWait && (!/^\d+$/.test(hipWait) || Number(hipWait) < 10 || Number(hipWait) > 60)) return isEnglish ? 'HIP max wait time must be between 10 and 60 seconds.' : 'HIP 最大等待时间必须在 10–60 秒之间。'
    for (const registryKey of row.customRegistryKeys) {
      if (!registryKey.name.trim()) return isEnglish ? 'Every registry key check needs a key name.' : '每个注册表键检查都需要填写键名称。'
      for (const value of registryKey.values) {
        if (!value.name.trim()) return isEnglish ? `Registry key “${registryKey.name.trim()}” has a registry value without a name.` : `注册表键“${registryKey.name.trim()}”存在未填写名称的注册表值。`
      }
    }
    for (const plist of row.customPlists) {
      if (!plist.name.trim()) return isEnglish ? 'Every plist check needs a plist name.' : '每个 Plist 检查都需要填写 Plist 名称。'
      for (const key of plist.keys) {
        if (!key.name.trim()) return isEnglish ? `Plist “${plist.name.trim()}” has a key without a name.` : `Plist“${plist.name.trim()}”存在未填写名称的键。`
      }
    }
  }
  const overrideKey = editor.clientAgentOverrideKey.trim()
  if (overrideKey && overrideKey.length > 4) {
    return isEnglish ? 'Agent user override key can be 1–4 characters.' : 'Agent 用户覆盖密钥长度需为 1–4 个字符。'
  }
  return null
}

function applyClientConfig(entry: XmlElement, editor: PortalEditor): void {
  const existing = editor.entry ? gpChild(editor.entry, 'client-config') : null
  const hasManaged = editor.clientConfigRootCas.length > 0 || editor.clientConfigRows.length > 0 || Boolean(editor.clientAgentOverrideKey.trim()) || (editor.clientAgentOverrideKeySet && !editor.clientAgentOverrideKeyClear)
  const hasHidden = Boolean(existing?.children.some((child) => !CLIENT_CONFIG_MANAGED_TAGS.has(child.tag)))
  gpRemoveChildren(entry, 'client-config')
  if (!hasManaged && !hasHidden) return
  const node = existing ? cloneElement(existing) : emptyElement('client-config')
  gpRemoveChildren(node, 'root-ca')
  if (editor.clientAgentOverrideKey.trim()) {
    gpSetText(node, 'agent-user-override-key', editor.clientAgentOverrideKey.trim())
  } else if (editor.clientAgentOverrideKeyClear) {
    gpRemoveChildren(node, 'agent-user-override-key')
  }
  if (editor.clientConfigRootCas.length > 0) {
    const rootCa = emptyElement('root-ca')
    for (const row of editor.clientConfigRootCas) {
      const name = row.name.trim()
      if (!name) continue
      const item = emptyElement('entry', { name })
      gpSetBool(item, 'install-in-cert-store', row.installInCertStore)
      rootCa.children.push(item)
    }
    if (rootCa.children.length > 0) node.children.push(rootCa)
  }
  gpRemoveChildren(node, 'configs')
  if (editor.clientConfigRows.length > 0) {
    const configs = emptyElement('configs')
    for (const row of editor.clientConfigRows) {
      if (!row.name.trim()) continue
      const item = row.original ? cloneElement(row.original) : emptyElement('entry', { name: row.name.trim() })
      item.attributes.name = row.name.trim()
      gpSetMemberArray(item, 'os', row.os.split(/[,\n]/).map((part) => part.trim()).filter(Boolean))
      gpSetBool(item, 'refresh-config', row.refreshConfig)
      const internalHost = gpChild(item, 'internal-host-detection') ? cloneElement(gpChild(item, 'internal-host-detection')!) : emptyElement('internal-host-detection')
      gpSetText(internalHost, 'ip-address', row.internalHostIp.trim())
      gpSetText(internalHost, 'hostname', row.internalHostHostname.trim())
      gpRemoveChildren(item, 'internal-host-detection')
      if (row.internalHostIp.trim() || row.internalHostHostname.trim()) item.children.push(internalHost)
      const internalHostV6 = gpChild(item, 'internal-host-detection-v6') ? cloneElement(gpChild(item, 'internal-host-detection-v6')!) : emptyElement('internal-host-detection-v6')
      gpSetText(internalHostV6, 'ip-address', row.internalHostV6Ip.trim())
      gpSetText(internalHostV6, 'hostname', row.internalHostV6Hostname.trim())
      gpRemoveChildren(item, 'internal-host-detection-v6')
      if (row.internalHostV6Ip.trim() || row.internalHostV6Hostname.trim()) item.children.push(internalHostV6)
      gpRemoveChildren(item, 'mdm-address')
      if (row.mdmAddress.trim()) gpSetText(item, 'mdm-address', row.mdmAddress.trim())
      gpSetText(item, 'mdm-enrollment-port', row.mdmPort)
      gpRemoveChildren(item, 'third-party-vpn-clients')
      const vpnClients = row.thirdPartyVpnClients.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
      if (vpnClients.length > 0) {
        const vpnNode = emptyElement('third-party-vpn-clients')
        for (const client of vpnClients) { const member = emptyElement('member'); member.text = client; vpnNode.children.push(member) }
        item.children.push(vpnNode)
      }
      const existingGateways = gpChild(item, 'gateways')
      const gateways = existingGateways ? cloneElement(existingGateways) : emptyElement('gateways')
      const existingInternal = gpChild(gateways, 'internal')
      const internal = existingInternal ? cloneElement(existingInternal) : emptyElement('internal')
      gpRemoveChildren(internal, 'list')
      if (row.internalGateways.length > 0) {
        const list = emptyElement('list')
        for (const gateway of row.internalGateways) {
          if (!gateway.name.trim() || !gateway.address.trim()) continue
          const entry = gateway.original ? cloneElement(gateway.original) : emptyElement('entry', { name: gateway.name.trim() })
          entry.attributes.name = gateway.name.trim()
          gpRemoveChildren(entry, 'fqdn')
          gpRemoveChildren(entry, 'ip')
          if (gateway.addressType === 'fqdn') gpSetText(entry, 'fqdn', gateway.address.trim())
          else {
            const ip = emptyElement('ip')
            gpSetText(ip, gateway.addressType === 'ipv4' ? 'ipv4' : 'ipv6', gateway.address.trim())
            entry.children.push(ip)
          }
          gpRemoveChildren(entry, 'source-ip')
          const sourceIps = gateway.sourceIps.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
          if (sourceIps.length > 0) {
            const sourceIp = emptyElement('source-ip')
            for (const value of sourceIps) { const member = emptyElement('member'); member.text = value; sourceIp.children.push(member) }
            entry.children.push(sourceIp)
          }
          list.children.push(entry)
        }
        if (list.children.length > 0) internal.children.push(list)
      }
      const existingExternal = gpChild(gateways, 'external')
      const external = existingExternal ? cloneElement(existingExternal) : null
      if (row.externalGateways.length > 0 || external) {
        const target = external ?? emptyElement('external')
        gpSetText(target, 'cutoff-time', row.externalCutoffTime.trim() || '5')
        gpRemoveChildren(target, 'list')
        if (row.externalGateways.length > 0) {
          const list = emptyElement('list')
          for (const gateway of row.externalGateways) {
            if (!gateway.name.trim() || !gateway.address.trim()) continue
            const entry = gateway.original ? cloneElement(gateway.original) : emptyElement('entry', { name: gateway.name.trim() })
            entry.attributes.name = gateway.name.trim()
            gpRemoveChildren(entry, 'fqdn')
            gpRemoveChildren(entry, 'ip')
            if (gateway.addressType === 'fqdn') gpSetText(entry, 'fqdn', gateway.address.trim())
            else {
              const ip = emptyElement('ip')
              gpSetText(ip, gateway.addressType === 'ipv4' ? 'ipv4' : 'ipv6', gateway.address.trim())
              entry.children.push(ip)
            }
            list.children.push(entry)
          }
          if (list.children.length > 0) target.children.push(list)
        }
        gpRemoveChildren(gateways, 'external')
        gateways.children.push(target)
      }
      gpRemoveChildren(gateways, 'internal')
      if (internal.children.length > 0) gateways.children.push(internal)
      gpRemoveChildren(item, 'gateways')
      if (gateways.children.length > 0) item.children.push(gateways)
      const existingAuth = gpChild(item, 'authentication-override')
      const auth = existingAuth ? cloneElement(existingAuth) : emptyElement('authentication-override')
      gpSetBool(auth, 'generate-cookie', row.authOverrideGenerateCookie)
      gpRemoveChildren(auth, 'accept-cookie')
      if (row.authOverrideAcceptCookie) {
        const accept = emptyElement('accept-cookie')
        const lifetime = emptyElement('cookie-lifetime')
        const value = row.authOverrideLifetimeValue.trim() || (row.authOverrideLifetimeUnit === 'days' ? '365' : row.authOverrideLifetimeUnit === 'minutes' ? '5' : '24')
        const tag = row.authOverrideLifetimeUnit === 'days' ? 'lifetime-in-days' : row.authOverrideLifetimeUnit === 'minutes' ? 'lifetime-in-minutes' : 'lifetime-in-hours'
        gpSetText(lifetime, tag, value)
        accept.children.push(lifetime)
        auth.children.push(accept)
      }
      gpRemoveChildren(auth, 'cookie-encrypt-decrypt-cert')
      if (row.authOverrideCert.trim()) gpSetText(auth, 'cookie-encrypt-decrypt-cert', row.authOverrideCert.trim())
      gpRemoveChildren(item, 'authentication-override')
      if (row.authOverrideGenerateCookie || row.authOverrideAcceptCookie || row.authOverrideCert.trim() || existingAuth) item.children.push(auth)
      const existingAgentUi = gpChild(item, 'agent-ui')
      const agentUi = existingAgentUi ? cloneElement(existingAgentUi) : emptyElement('agent-ui')
      if (row.agentUiPasscodeClear) gpRemoveChildren(agentUi, 'passcode')
      else if (row.agentUiPasscode.trim()) gpSetText(agentUi, 'passcode', row.agentUiPasscode.trim())
      if (row.agentUiUninstallPasswordClear) gpRemoveChildren(agentUi, 'uninstall-password')
      else if (row.agentUiUninstallPassword.trim()) gpSetText(agentUi, 'uninstall-password', row.agentUiUninstallPassword.trim())
      gpRemoveChildren(agentUi, 'agent-user-override-timeout')
      if (row.agentUiOverrideTimeout.trim()) gpSetText(agentUi, 'agent-user-override-timeout', row.agentUiOverrideTimeout.trim())
      gpRemoveChildren(agentUi, 'max-agent-user-overrides')
      if (row.agentUiMaxOverrides.trim()) gpSetText(agentUi, 'max-agent-user-overrides', row.agentUiMaxOverrides.trim())
      gpRemoveChildren(agentUi, 'welcome-page')
      if (row.agentUiWelcomePage.trim()) {
        const welcomePage = emptyElement('welcome-page')
        gpSetText(welcomePage, 'page', row.agentUiWelcomePage.trim())
        agentUi.children.push(welcomePage)
      }
      gpRemoveChildren(item, 'agent-ui')
      if (agentUi.children.length > 0) item.children.push(agentUi)
      applyClientConfigCustomChecks(item, row)
      const existingHip = gpChild(item, 'hip-collection')
      const hipCustomPresent = Boolean(gpChild(existingHip, 'custom-checks')) || row.hipWinRegistryKeys.length > 0 || row.hipMacPlists.length > 0 || Boolean(row.hipWinProcesses.trim()) || Boolean(row.hipMacProcesses.trim()) || Boolean(row.hipLinuxProcesses.trim())
      const hipExclusionPresent = Boolean(gpChild(existingHip, 'exclusion')) || row.hipExclusionCategories.length > 0
      const hipChanged = Boolean(existingHip) || !row.hipCollectData || row.hipMaxWaitTime.trim() !== '20' || Boolean(row.hipCertProfile.trim()) || hipCustomPresent || hipExclusionPresent
      if (hipChanged) {
        const hip = existingHip ? cloneElement(existingHip) : emptyElement('hip-collection')
        gpSetBool(hip, 'collect-hip-data', row.hipCollectData)
        gpRemoveChildren(hip, 'max-wait-time')
        if (row.hipMaxWaitTime.trim()) gpSetText(hip, 'max-wait-time', row.hipMaxWaitTime.trim())
        gpRemoveChildren(hip, 'certificate-profile')
        if (row.hipCertProfile.trim()) gpSetText(hip, 'certificate-profile', row.hipCertProfile.trim())
        if (hipCustomPresent) {
          const existingCustom = gpChild(hip, 'custom-checks')
          const custom = existingCustom ? cloneElement(existingCustom) : emptyElement('custom-checks')
          const existingWindows = gpChild(custom, 'windows')
          const windows = existingWindows ? cloneElement(existingWindows) : emptyElement('windows')
          gpRemoveChildren(windows, 'registry-key')
          if (row.hipWinRegistryKeys.length > 0) {
            const registryKey = emptyElement('registry-key')
            for (const keyRow of row.hipWinRegistryKeys) {
              if (!keyRow.name.trim()) continue
              const entry = keyRow.original ? cloneElement(keyRow.original) : emptyElement('entry', { name: keyRow.name.trim() })
              entry.attributes.name = keyRow.name.trim()
              gpSetMemberArray(entry, 'registry-value', gpSplitList(keyRow.values))
              registryKey.children.push(entry)
            }
            if (registryKey.children.length > 0) windows.children.push(registryKey)
          }
          gpSetMemberArray(windows, 'process-list', gpSplitList(row.hipWinProcesses))
          gpRemoveChildren(custom, 'windows')
          if (windows.children.length > 0) custom.children.push(windows)
          const existingMac = gpChild(custom, 'mac-os')
          const mac = existingMac ? cloneElement(existingMac) : emptyElement('mac-os')
          gpRemoveChildren(mac, 'plist')
          if (row.hipMacPlists.length > 0) {
            const plist = emptyElement('plist')
            for (const plistRow of row.hipMacPlists) {
              if (!plistRow.name.trim()) continue
              const entry = plistRow.original ? cloneElement(plistRow.original) : emptyElement('entry', { name: plistRow.name.trim() })
              entry.attributes.name = plistRow.name.trim()
              gpSetMemberArray(entry, 'key', gpSplitList(plistRow.keys))
              plist.children.push(entry)
            }
            if (plist.children.length > 0) mac.children.push(plist)
          }
          gpSetMemberArray(mac, 'process-list', gpSplitList(row.hipMacProcesses))
          gpRemoveChildren(custom, 'mac-os')
          if (mac.children.length > 0) custom.children.push(mac)
          const existingLinux = gpChild(custom, 'linux')
          const linux = existingLinux ? cloneElement(existingLinux) : emptyElement('linux')
          gpSetMemberArray(linux, 'process-list', gpSplitList(row.hipLinuxProcesses))
          gpRemoveChildren(custom, 'linux')
          if (linux.children.length > 0) custom.children.push(linux)
          gpRemoveChildren(hip, 'custom-checks')
          if (custom.children.length > 0) hip.children.push(custom)
        }
        if (hipExclusionPresent) {
          const existingExclusion = gpChild(hip, 'exclusion')
          const exclusion = existingExclusion ? cloneElement(existingExclusion) : emptyElement('exclusion')
          gpRemoveChildren(exclusion, 'category')
          if (row.hipExclusionCategories.length > 0) {
            const category = emptyElement('category')
            for (const categoryRow of row.hipExclusionCategories) {
              if (!categoryRow.name.trim()) continue
              const entry = categoryRow.original ? cloneElement(categoryRow.original) : emptyElement('entry', { name: categoryRow.name.trim() })
              entry.attributes.name = categoryRow.name.trim()
              gpRemoveChildren(entry, 'vendor')
              if (categoryRow.vendors.length > 0) {
                const vendors = emptyElement('vendor')
                for (const vendorRow of categoryRow.vendors) {
                  if (!vendorRow.name.trim()) continue
                  const vendor = vendorRow.original ? cloneElement(vendorRow.original) : emptyElement('entry', { name: vendorRow.name.trim() })
                  vendor.attributes.name = vendorRow.name.trim()
                  gpSetMemberArray(vendor, 'product', gpSplitList(vendorRow.products))
                  vendors.children.push(vendor)
                }
                if (vendors.children.length > 0) entry.children.push(vendors)
              }
              category.children.push(entry)
            }
            if (category.children.length > 0) exclusion.children.push(category)
          }
          gpRemoveChildren(hip, 'exclusion')
          if (exclusion.children.length > 0) hip.children.push(exclusion)
        }
        gpRemoveChildren(item, 'hip-collection')
        if (hip.children.length > 0) item.children.push(hip)
      }
      const existingAppConfig = gpChild(item, 'gp-app-config')
      if (existingAppConfig || row.gpAppConfigs.length > 0) {
        const appConfig = existingAppConfig ? cloneElement(existingAppConfig) : emptyElement('gp-app-config')
        gpRemoveChildren(appConfig, 'config')
        if (row.gpAppConfigs.length > 0) {
          const config = emptyElement('config')
          for (const appRow of row.gpAppConfigs) {
            if (!appRow.name.trim()) continue
            const entry = appRow.original ? cloneElement(appRow.original) : emptyElement('entry', { name: appRow.name.trim() })
            entry.attributes.name = appRow.name.trim()
            gpSetMemberArray(entry, 'value', gpSplitList(appRow.values))
            config.children.push(entry)
          }
          if (config.children.length > 0) appConfig.children.push(config)
        }
        gpRemoveChildren(item, 'gp-app-config')
        if (appConfig.children.length > 0) item.children.push(appConfig)
      }
      gpRemoveChildren(item, 'machine-account-exists-with-serialno')
      if (row.machineAccountWithSerial) {
        const serial = emptyElement('machine-account-exists-with-serialno')
        serial.children.push(emptyElement(row.machineAccountWithSerial))
        item.children.push(serial)
      }
      gpRemoveChildren(item, 'client-certificate')
      if (row.clientCertificateMode && row.clientCertificate.trim()) {
        const clientCertificate = emptyElement('client-certificate')
        const certNode = emptyElement(row.clientCertificateMode)
        certNode.text = row.clientCertificate.trim()
        clientCertificate.children.push(certNode)
        item.children.push(clientCertificate)
      }
      gpSetText(item, 'save-user-credentials', row.saveUserCredentials)
      gpSetBool(item, 'portal-2fa', row.portal2fa)
      gpSetBool(item, 'internal-gateway-2fa', row.internalGateway2fa)
      gpSetBool(item, 'auto-discovery-external-gateway-2fa', row.autoDiscoveryExternalGateway2fa)
      gpSetBool(item, 'manual-only-gateway-2fa', row.manualOnlyGateway2fa)
      gpRemoveChildren(item, 'source-user')
      const users = row.sourceUser.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
      if (users.length > 0) {
        const sourceUser = emptyElement('source-user')
        for (const user of users) {
          const member = emptyElement('member')
          member.text = user
          sourceUser.children.push(member)
        }
        item.children.push(sourceUser)
      }
      const existingCertificate = gpChild(item, 'certificate')
      const certificate = existingCertificate ? cloneElement(existingCertificate) : emptyElement('certificate')
      const existingCriteria = gpChild(certificate, 'criteria')
      const criteria = existingCriteria ? cloneElement(existingCriteria) : emptyElement('criteria')
      gpRemoveChildren(criteria, 'certificate-profile')
      if (row.certificateProfile.trim()) gpSetText(criteria, 'certificate-profile', row.certificateProfile.trim())
      gpRemoveChildren(certificate, 'criteria')
      if (criteria.children.length > 0) certificate.children.push(criteria)
      gpRemoveChildren(item, 'certificate')
      if (certificate.children.length > 0) item.children.push(certificate)
      configs.children.push(item)
    }
    if (configs.children.length > 0) node.children.push(configs)
  }
  if (node.children.length > 0) entry.children.push(node)
}

let portalRowKey = 0
export function nextPortalRowKey(prefix: string): string {
  portalRowKey += 1
  return `${prefix}-${portalRowKey}`
}

function splitPortalList(value: string): string[] {
  return value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)
}

function validSatelliteAddress(type: SatelliteGatewayRow['type'], address: string): boolean {
  const value = address.trim()
  if (!value) return false
  if (type === 'fqdn') return value.length <= 255 && /^[:/a-zA-Z0-9._-]+$/.test(value)
  if (!ipaddr.isValid(value)) return false
  return ipaddr.parse(value).kind() === type
}

function readSatelliteConfigs(entry: XmlElement): SatelliteConfigRow[] {
  const satellite = gpChild(entry, 'satellite-config')
  const configs = gpChild(satellite, 'configs')
  return (configs?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((config) => {
    const gateways = gpChild(config, 'gateways')
    const gatewayRows: SatelliteGatewayRow[] = (gateways?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((gateway) => {
      const fqdn = gpReadText(gateway, 'fqdn')
      const ip = gpChild(gateway, 'ip')
      const ipv4 = gpReadText(ip, 'ipv4')
      const ipv6 = gpReadText(ip, 'ipv6')
      const type: SatelliteGatewayRow['type'] = fqdn ? 'fqdn' : ipv4 ? 'ipv4' : ipv6 ? 'ipv6' : 'fqdn'
      return {
        key: nextPortalRowKey('satgw'),
        name: gateway.attributes.name ?? '',
        type,
        address: type === 'fqdn' ? fqdn : type === 'ipv4' ? ipv4 : ipv6,
        priority: gpReadText(gateway, 'priority') || '1',
        ipv6Preferred: gpReadBool(gateway, 'ipv6-preferred')
      }
    })
    return {
      key: nextPortalRowKey('satcfg'),
      name: config.attributes.name ?? '',
      refreshInterval: gpReadText(config, 'config-refresh-interval') || '24',
      sourceUsers: gpJoinMembers(config, 'source-user'),
      devices: gpJoinMembers(config, 'devices'),
      gateways: gatewayRows
    }
  })
}

function readSatellite(entry: XmlElement): Pick<PortalEditor, 'satelliteRootCas' | 'satelliteClientCertMode' | 'satelliteIssuingCert' | 'satelliteOcspResponder' | 'satelliteCertLifetime' | 'satelliteCertRenewal' | 'satelliteScep' | 'satelliteScepRenewal'> {
  const satellite = gpChild(entry, 'satellite-config')
  const clientCert = gpChild(satellite, 'client-certificate')
  const local = gpChild(clientCert, 'local')
  const scep = gpChild(clientCert, 'scep')
  return {
    satelliteRootCas: (satellite ? gpChild(satellite, 'root-ca')?.children ?? [] : [])
      .filter((child) => child.tag === 'member' && Boolean(child.text?.trim()))
      .map((child) => (child.text ?? '').trim()),
    satelliteClientCertMode: scep ? 'scep' : 'local',
    satelliteIssuingCert: gpReadText(local, 'issuing-certificate'),
    satelliteOcspResponder: gpReadText(local, 'ocsp-responder'),
    satelliteCertLifetime: gpReadText(local, 'certificate-life-time') || (local ? '7' : ''),
    satelliteCertRenewal: gpReadText(local, 'certificate-renewal-period') || (local ? '3' : ''),
    satelliteScep: gpReadText(scep, 'scep'),
    satelliteScepRenewal: gpReadText(scep, 'certificate-renewal-period') || (scep ? '3' : '')
  }
}

function satelliteHasManaged(editor: PortalEditor): boolean {
  return Boolean(
    editor.satelliteRootCas.length > 0 || editor.satelliteIssuingCert.trim() || editor.satelliteOcspResponder.trim() ||
    editor.satelliteCertLifetime.trim() || editor.satelliteCertRenewal.trim() || editor.satelliteScep.trim() ||
    editor.satelliteScepRenewal.trim() || editor.satelliteConfigs.length > 0
  )
}

function satelliteWillExist(editor: PortalEditor): boolean {
  const existing = editor.entry ? gpChild(editor.entry, 'satellite-config') : null
  const hasHidden = Boolean(existing?.children.some((child) => !SATELLITE_MANAGED_TAGS.has(child.tag)))
  return satelliteHasManaged(editor) || hasHidden
}

export function validatePortalSatellite(editor: PortalEditor, isEnglish: boolean, certificates: string[]): string | null {
  if (!satelliteWillExist(editor)) return null
  if (editor.satelliteRootCas.length > 200) {
    return isEnglish ? 'Trusted root CAs can contain at most 200 entries.' : '受信任根 CA 最多 200 条。'
  }
  const seen = new Set<string>()
  for (const rawName of editor.satelliteRootCas) {
    const name = rawName.trim()
    if (!name) return isEnglish ? 'Trusted root CAs cannot be blank.' : '受信任根 CA 不能为空。'
    if (name.length > 255) return isEnglish ? 'Each root CA name can be up to 255 characters.' : '每条根 CA 名称最多 255 个字符。'
    if (!certificates.includes(name)) return isEnglish ? `Root CA “${name}” was not found on this device.` : `未在设备上找到根 CA“${name}”。`
    if (seen.has(name.toLowerCase())) return isEnglish ? `Root CA “${name}” is duplicated.` : `根 CA“${name}”重复。`
    seen.add(name.toLowerCase())
  }
  const issuing = editor.satelliteIssuingCert.trim()
  if (issuing) {
    if (issuing.length > 255) return isEnglish ? 'Issuing certificate name can be up to 255 characters.' : '签发证书名称最多 255 个字符。'
    if (!certificates.includes(issuing)) return isEnglish ? 'Select an existing certificate as the issuing certificate.' : '请选择设备上已存在的证书作为签发证书。'
  }
  if (editor.satelliteOcspResponder.trim().length > 255) {
    return isEnglish ? 'OCSP responder can be up to 255 characters.' : 'OCSP 响应器最多 255 个字符。'
  }
  if (editor.satelliteClientCertMode === 'scep') {
    if (!editor.satelliteScep.trim()) return isEnglish ? 'Enter the SCEP URL for SCEP client certificate enrollment.' : '使用 SCEP 客户端证书时请填写 SCEP 地址。'
    if (editor.satelliteScep.trim().length > 255) return isEnglish ? 'SCEP URL can be up to 255 characters.' : 'SCEP 地址最多 255 个字符。'
    const renewal = editor.satelliteScepRenewal.trim()
    if (renewal && (!/^\d+$/.test(renewal) || Number(renewal) < 3 || Number(renewal) > 30)) {
      return isEnglish ? 'Certificate renewal period must be a whole number from 3 to 30 days.' : '证书续订周期必须是 3–30 天之间的整数。'
    }
  } else {
    const lifetime = editor.satelliteCertLifetime.trim()
    if (lifetime && (!/^\d+$/.test(lifetime) || Number(lifetime) < 7 || Number(lifetime) > 365)) {
      return isEnglish ? 'Certificate validity period must be a whole number from 7 to 365 days.' : '证书有效期必须是 7–365 天之间的整数。'
    }
    const renewal = editor.satelliteCertRenewal.trim()
    if (renewal && (!/^\d+$/.test(renewal) || Number(renewal) < 3 || Number(renewal) > 30)) {
      return isEnglish ? 'Certificate renewal period must be a whole number from 3 to 30 days.' : '证书续订周期必须是 3–30 天之间的整数。'
    }
  }
  const configNames = new Set<string>()
  for (const config of editor.satelliteConfigs) {
    const configName = config.name.trim()
    if (!configName) return isEnglish ? 'Enter a name for every satellite configuration.' : '请为每条卫星配置填写名称。'
    if (configName.length > 31) return isEnglish ? 'Satellite configuration names can be up to 31 characters.' : '卫星配置名称最多 31 个字符。'
    const key = configName.toLowerCase()
    if (configNames.has(key)) return isEnglish ? `Satellite configuration “${configName}” is duplicated.` : `卫星配置“${configName}”重复。`
    configNames.add(key)
    const refresh = config.refreshInterval.trim()
    if (refresh && (!/^\d+$/.test(refresh) || Number(refresh) < 1 || Number(refresh) > 48)) {
      return isEnglish ? 'Configuration refresh interval must be a whole number from 1 to 48 hours.' : '配置刷新间隔必须是 1–48 小时之间的整数。'
    }
    for (const user of splitPortalList(config.sourceUsers)) {
      if (user.length > 1023) return isEnglish ? 'Each satellite source user can be up to 1023 characters.' : '每条卫星源用户最多 1023 个字符。'
    }
    for (const serial of splitPortalList(config.devices)) {
      if (serial.length > 63 || !/^[0-9A-F]+$/.test(serial)) {
        return isEnglish ? 'Satellite device serial numbers must use uppercase hexadecimal characters, up to 63 characters.' : '卫星设备序列号必须为大写十六进制字符，最多 63 个字符。'
      }
    }
    if (config.gateways.length > 25) return isEnglish ? 'A satellite configuration can contain at most 25 gateways.' : '每条卫星配置最多包含 25 个网关。'
    const gatewayNames = new Set<string>()
    for (const gateway of config.gateways) {
      const gatewayName = gateway.name.trim()
      if (!gatewayName) return isEnglish ? 'Enter a name for every satellite gateway.' : '请为每个卫星网关填写名称。'
      if (gatewayName.length > 255) return isEnglish ? 'Satellite gateway names can be up to 255 characters.' : '卫星网关名称最多 255 个字符。'
      if (gatewayNames.has(gatewayName.toLowerCase())) return isEnglish ? `Satellite gateway “${gatewayName}” is duplicated.` : `卫星网关“${gatewayName}”重复。`
      gatewayNames.add(gatewayName.toLowerCase())
      if (!validSatelliteAddress(gateway.type, gateway.address)) {
        return isEnglish ? `Satellite gateway “${gatewayName}” has an invalid ${gateway.type === 'fqdn' ? 'FQDN' : gateway.type.toUpperCase()} address.` : `卫星网关“${gatewayName}”的地址无效（类型：${gateway.type}）。`
      }
      const priority = gateway.priority.trim()
      if (!/^\d+$/.test(priority) || Number(priority) < 1 || Number(priority) > 25) {
        return isEnglish ? 'Satellite gateway priority must be a whole number from 1 to 25.' : '卫星网关优先级必须是 1–25 之间的整数。'
      }
    }
  }
  return null
}

function applySatellite(entry: XmlElement, editor: PortalEditor): void {
  const existing = editor.entry ? gpChild(editor.entry, 'satellite-config') : null
  const hasManaged = satelliteHasManaged(editor)
  const hasHidden = Boolean(existing?.children.some((child) => !SATELLITE_MANAGED_TAGS.has(child.tag)))
  gpRemoveChildren(entry, 'satellite-config')
  if (!hasManaged && !hasHidden) return
  const node = existing ? cloneElement(existing) : emptyElement('satellite-config')
  gpRemoveChildren(node, 'root-ca')
  gpRemoveChildren(node, 'client-certificate')
  gpRemoveChildren(node, 'configs')
  if (hasManaged) {
    if (editor.satelliteRootCas.length > 0) {
      gpSetMemberArray(node, 'root-ca', editor.satelliteRootCas.map((name) => name.trim()).filter(Boolean))
    }
    const hasClientCert = Boolean(
      editor.satelliteIssuingCert.trim() || editor.satelliteOcspResponder.trim() || editor.satelliteCertLifetime.trim() ||
      editor.satelliteCertRenewal.trim() || editor.satelliteScep.trim() || editor.satelliteScepRenewal.trim()
    )
    if (hasClientCert) {
      const clientCert = emptyElement('client-certificate')
      if (editor.satelliteClientCertMode === 'scep') {
        const scep = emptyElement('scep')
        gpSetText(scep, 'scep', editor.satelliteScep.trim())
        gpSetText(scep, 'certificate-renewal-period', editor.satelliteScepRenewal.trim())
        clientCert.children.push(scep)
      } else {
        const local = emptyElement('local')
        gpSetText(local, 'issuing-certificate', editor.satelliteIssuingCert.trim())
        gpSetText(local, 'ocsp-responder', editor.satelliteOcspResponder.trim())
        gpSetText(local, 'certificate-life-time', editor.satelliteCertLifetime.trim())
        gpSetText(local, 'certificate-renewal-period', editor.satelliteCertRenewal.trim())
        clientCert.children.push(local)
      }
      node.children.push(clientCert)
    }
    if (editor.satelliteConfigs.length > 0) {
      const configs = emptyElement('configs')
      for (const config of editor.satelliteConfigs) {
        const item = emptyElement('entry', { name: config.name.trim() })
        gpSetText(item, 'config-refresh-interval', config.refreshInterval.trim())
        gpSetMemberArray(item, 'source-user', splitPortalList(config.sourceUsers))
        gpSetMemberArray(item, 'devices', splitPortalList(config.devices))
        const gateways = emptyElement('gateways')
        for (const gateway of config.gateways) {
          const gw = emptyElement('entry', { name: gateway.name.trim() })
          if (gateway.type === 'fqdn') gpSetText(gw, 'fqdn', gateway.address.trim())
          else {
            const ip = emptyElement('ip')
            gpSetText(ip, gateway.type === 'ipv4' ? 'ipv4' : 'ipv6', gateway.address.trim())
            gw.children.push(ip)
          }
          gpSetBool(gw, 'ipv6-preferred', gateway.ipv6Preferred)
          gpSetText(gw, 'priority', gateway.priority.trim())
          gateways.children.push(gw)
        }
        if (gateways.children.length > 0) item.children.push(gateways)
        configs.children.push(item)
      }
      node.children.push(configs)
    }
  }
  if (node.children.length > 0) entry.children.push(node)
}

function readUnionUnit(parent: XmlElement | null | undefined, units: readonly string[], fallback: string): { unit: string; value: string } {
  for (const unit of units) {
    const value = gpReadText(parent, unit)
    if (value) return { unit, value }
  }
  return { unit: fallback, value: '' }
}

function readClientlessCryptoSettings(clientless: XmlElement | null): ClientlessCryptoState {
  const crypto = gpChild(clientless, 'crypto-settings')
  const ssl = gpChild(crypto, 'ssl-protocol')
  const verify = gpChild(crypto, 'server-cert-verification')
  return {
    minVersion: gpReadText(ssl, 'min-version') || CLIENTLESS_DEFAULT_CRYPTO.minVersion,
    maxVersion: gpReadText(ssl, 'max-version') || CLIENTLESS_DEFAULT_CRYPTO.maxVersion,
    keyRsa: gpReadBool(ssl, 'keyxchg-algo-rsa', true),
    keyDhe: gpReadBool(ssl, 'keyxchg-algo-dhe', true),
    keyEcdhe: gpReadBool(ssl, 'keyxchg-algo-ecdhe', true),
    enc3des: gpReadBool(ssl, 'enc-algo-3des', true),
    encRc4: gpReadBool(ssl, 'enc-algo-rc4', true),
    encAes128Cbc: gpReadBool(ssl, 'enc-algo-aes-128-cbc', true),
    encAes256Cbc: gpReadBool(ssl, 'enc-algo-aes-256-cbc', true),
    encAes128Gcm: gpReadBool(ssl, 'enc-algo-aes-128-gcm', true),
    encAes256Gcm: gpReadBool(ssl, 'enc-algo-aes-256-gcm', true),
    authMd5: gpReadBool(ssl, 'auth-algo-md5', false),
    authSha1: gpReadBool(ssl, 'auth-algo-sha1', true),
    authSha256: gpReadBool(ssl, 'auth-algo-sha256', true),
    authSha384: gpReadBool(ssl, 'auth-algo-sha384', true),
    blockExpired: gpReadBool(verify, 'block-expired-certificate', false),
    blockUntrusted: gpReadBool(verify, 'block-untrusted-issuer', false),
    blockUnknown: gpReadBool(verify, 'block-unknown-cert', false),
    blockTimeout: gpReadBool(verify, 'block-timeout-cert', false)
  }
}

function readClientless(entry: XmlElement): Pick<PortalEditor, 'clientlessHostname' | 'clientlessZone' | 'clientlessDnsProxy' | 'clientlessLoginUnit' | 'clientlessLoginValue' | 'clientlessInactivityUnit' | 'clientlessInactivityValue' | 'clientlessMaxUser' | 'clientlessExcludedDomains' | 'clientlessAppMappings' | 'clientlessCrypto' | 'clientlessProxies'> {
  const clientless = gpChild(entry, 'clientless-vpn')
  const login = readUnionUnit(gpChild(clientless, 'login-lifetime'), ['hours', 'minutes'], 'hours')
  const inactivity = readUnionUnit(gpChild(clientless, 'inactivity-logout'), ['minutes', 'hours'], 'minutes')
  const appMappings: ClientlessAppMappingRow[] = (gpChild(clientless, 'apps-to-user-mapping')?.children ?? [])
    .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((entryNode) => ({
      key: nextPortalRowKey('clientless-app'),
      name: entryNode.attributes.name ?? '',
      sourceUsers: gpJoinMembers(entryNode, 'source-user'),
      applications: gpSplitList(gpJoinMembers(entryNode, 'applications')),
      enableAddressBar: gpReadBool(entryNode, 'enable-custom-app-URL-address-bar', true),
      displayAgentDownloadLink: gpReadBool(entryNode, 'display-global-protect-agent-download-link', true),
      original: cloneElement(entryNode)
    }))
  const proxies: ClientlessProxyRow[] = (gpChild(clientless, 'proxy-server-setting')?.children ?? [])
    .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((entryNode) => {
      const proxy = gpChild(entryNode, 'proxy-server')
      return {
        key: nextPortalRowKey('clientless-proxy'),
        name: entryNode.attributes.name ?? '',
        domains: gpSplitList(gpJoinMembers(entryNode, 'domains')),
        useProxy: gpReadBool(entryNode, 'use-proxy', false),
        server: gpReadText(proxy, 'server'),
        port: gpReadText(proxy, 'port'),
        user: gpReadText(proxy, 'user'),
        password: '',
        passwordPresent: Boolean(gpReadText(proxy, 'password')),
        original: cloneElement(entryNode)
      }
    })
  return {
    clientlessHostname: gpReadText(clientless, 'hostname'),
    clientlessZone: gpReadText(clientless, 'security-zone'),
    clientlessDnsProxy: gpReadText(clientless, 'dns-proxy'),
    clientlessLoginUnit: login.unit === 'minutes' ? 'minutes' : 'hours',
    clientlessLoginValue: login.value,
    clientlessInactivityUnit: inactivity.unit === 'hours' ? 'hours' : 'minutes',
    clientlessInactivityValue: inactivity.value,
    clientlessMaxUser: gpReadText(clientless, 'max-user'),
    clientlessExcludedDomains: (clientless ? gpChild(clientless, 'rewrite-exclude-domain-list')?.children ?? [] : [])
      .filter((child) => child.tag === 'member' && Boolean(child.text?.trim()))
      .map((child) => (child.text ?? '').trim()),
    clientlessAppMappings: appMappings,
    clientlessCrypto: readClientlessCryptoSettings(clientless),
    clientlessProxies: proxies
  }
}

function clientlessWillExist(editor: PortalEditor): boolean {
  const hasManaged = Boolean(
    editor.clientlessHostname.trim() || editor.clientlessZone.trim() || editor.clientlessDnsProxy.trim() ||
    editor.clientlessLoginValue.trim() || editor.clientlessInactivityValue.trim() || editor.clientlessMaxUser.trim() ||
    editor.clientlessExcludedDomains.length > 0 || editor.clientlessAppMappings.length > 0 || editor.clientlessProxies.length > 0 ||
    JSON.stringify(editor.clientlessCrypto) !== JSON.stringify(CLIENTLESS_DEFAULT_CRYPTO)
  )
  const existing = editor.entry ? gpChild(editor.entry, 'clientless-vpn') : null
  const hasHidden = Boolean(existing?.children.some((child) => !CLIENTLESS_MANAGED_TAGS.has(child.tag)))
  return hasManaged || hasHidden
}

export function validatePortalClientless(editor: PortalEditor, isEnglish: boolean, zones: string[], dnsProxies: string[]): string | null {
  if (!clientlessWillExist(editor)) return null
  const hostname = editor.clientlessHostname.trim()
  if (hostname && (hostname.length > 255 || !/^[a-zA-Z0-9._-]+$/.test(hostname))) {
    return isEnglish ? 'Clientless VPN hostname can be up to 255 letters, numbers, dots, underscores or hyphens.' : '无客户端 VPN 主机名最多 255 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  const zone = editor.clientlessZone.trim()
  if (zone && !zones.includes(zone)) {
    return isEnglish ? 'Select an existing security zone for clientless VPN.' : '请为无客户端 VPN 选择设备上已存在的安全区域。'
  }
  const dnsProxy = editor.clientlessDnsProxy.trim()
  if (!dnsProxy) return isEnglish ? 'Select a DNS Proxy object for clientless VPN.' : '无客户端 VPN 需要选择 DNS Proxy 对象。'
  if (!dnsProxies.includes(dnsProxy)) return isEnglish ? 'Select an existing DNS Proxy object for clientless VPN.' : '请为无客户端 VPN 选择设备上已存在的 DNS Proxy 对象。'
  const loginValue = editor.clientlessLoginValue.trim()
  if (loginValue) {
    const [min, max] = editor.clientlessLoginUnit === 'hours' ? [1, 24] : [60, 1440]
    if (!/^\d+$/.test(loginValue) || Number(loginValue) < min || Number(loginValue) > max) {
      return isEnglish
        ? `Clientless login lifetime must be a whole number in range: hours 1–24, minutes 60–1440.`
        : '无客户端登录有效期必须是有效范围内的整数（小时 1–24、分钟 60–1440）。'
    }
  }
  const inactivityValue = editor.clientlessInactivityValue.trim()
  if (inactivityValue) {
    const [min, max] = editor.clientlessInactivityUnit === 'minutes' ? [5, 1440] : [1, 24]
    if (!/^\d+$/.test(inactivityValue) || Number(inactivityValue) < min || Number(inactivityValue) > max) {
      return isEnglish
        ? 'Clientless inactivity timeout must be a whole number in range: minutes 5–1440, hours 1–24.'
        : '无客户端非活动注销必须是有效范围内的整数（分钟 5–1440、小时 1–24）。'
    }
  }
  const maxUser = editor.clientlessMaxUser.trim()
  if (maxUser && (!/^\d+$/.test(maxUser) || Number(maxUser) < 1 || Number(maxUser) > 30000)) {
    return isEnglish ? 'Maximum clientless users must be a whole number from 1 to 30000.' : '无客户端最大用户数必须是 1–30000 之间的整数。'
  }
  if (editor.clientlessExcludedDomains.length > 200) {
    return isEnglish ? 'Clientless excluded domains can contain at most 200 entries.' : '无客户端排除域名最多 200 条。'
  }
  const seenDomains = new Set<string>()
  for (const rawDomain of editor.clientlessExcludedDomains) {
    const domain = rawDomain.trim()
    if (!domain) return isEnglish ? 'Excluded domains cannot be blank.' : '排除域名不能为空。'
    if (domain.length > 256) return isEnglish ? 'Each excluded domain can be up to 256 characters.' : '每条排除域名最多 256 个字符。'
    const key = domain.toLowerCase()
    if (seenDomains.has(key)) return isEnglish ? `Excluded domain “${domain}” is duplicated.` : `排除域名“${domain}”重复。`
    seenDomains.add(key)
  }
  const appNames = new Set<string>()
  for (const row of editor.clientlessAppMappings) {
    const name = row.name.trim()
    if (!name) return isEnglish ? 'Enter a configuration name for every clientless application mapping.' : '请为每条无客户端应用映射填写配置名称。'
    if (name.length > 31) return isEnglish ? 'Clientless application mapping names can be up to 31 characters.' : '无客户端应用映射名称最多 31 个字符。'
    if (appNames.has(name)) return isEnglish ? `Clientless application mapping “${name}” is duplicated.` : `无客户端应用映射“${name}”重复。`
    appNames.add(name)
  }
  const proxyNames = new Set<string>()
  for (const row of editor.clientlessProxies) {
    const name = row.name.trim()
    if (!name) return isEnglish ? 'Enter a configuration name for every clientless proxy entry.' : '请为每条无客户端代理配置填写配置名称。'
    if (name.length > 31) return isEnglish ? 'Clientless proxy names can be up to 31 characters.' : '无客户端代理配置名称最多 31 个字符。'
    if (proxyNames.has(name)) return isEnglish ? `Clientless proxy “${name}” is duplicated.` : `无客户端代理配置“${name}”重复。`
    proxyNames.add(name)
    if (row.useProxy) {
      if (!row.server.trim()) return isEnglish ? 'Enter the proxy server for enabled clientless proxy entries.' : '启用代理时必须填写代理服务器。'
      const port = Number(row.port)
      if (!Number.isInteger(port) || port < 1 || port > 65535) return isEnglish ? 'Proxy port must be between 1 and 65535.' : '代理端口必须在 1–65535 之间。'
    }
  }
  return null
}

function readCustomCheckRows(container: XmlElement | null | undefined, valueTag: string, prefix: string): PortalCustomCheckRow[] {
  const rows: PortalCustomCheckRow[] = []
  for (const entry of (container?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))) {
    const name = entry.attributes.name ?? ''
    const values = (gpChild(entry, valueTag)?.children ?? [])
      .filter((child) => child.tag === 'member')
      .map((child) => child.text.trim())
      .filter(Boolean)
    if (values.length === 0) {
      rows.push({ key: nextPortalRowKey(prefix), name, value: '' })
      continue
    }
    values.forEach((value, index) => rows.push({
      key: nextPortalRowKey(prefix),
      name: index === 0 ? name : `${name}-${index + 1}`,
      value
    }))
  }
  return rows
}

function readCustomChecks(selection: XmlElement | null | undefined): Pick<PortalEditor, 'customChecksMac' | 'customChecksWindows'> {
  const checks = gpChild(selection, 'custom-checks')
  return {
    customChecksMac: readCustomCheckRows(gpChild(gpChild(checks, 'mac-os'), 'plist'), 'key', 'custom-mac'),
    customChecksWindows: readCustomCheckRows(gpChild(gpChild(checks, 'windows'), 'registry-key'), 'registry-value', 'custom-windows')
  }
}

export function validatePortalCustomChecks(editor: PortalEditor, isEnglish: boolean): string | null {
  for (const [label, rows] of [['Mac', editor.customChecksMac], ['Windows', editor.customChecksWindows]] as const) {
    for (const row of rows) {
      const value = row.value.trim()
      if (!value) continue
      if (value.length > 1023) return isEnglish ? `${label} custom checks can be up to 1023 characters.` : `${label} 自定义检查最多 1023 个字符。`
      if (row.name.trim().length > 1023) return isEnglish ? `${label} custom check names can be up to 1023 characters.` : `${label} 自定义检查名称最多 1023 个字符。`
    }
  }
  return null
}

export function readEditor(entry: XmlElement): Omit<PortalEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const portalConfig = gpChild(entry, 'portal-config')
  const local = readGpLocalAddress(portalConfig)
  const configSelection = portalConfig ? gpChild(portalConfig, 'config-selection') : null
  return {
    localInterface: local.localInterface,
    ipFamily: local.ipFamily,
    localIp: local.localIp,
    sslProfile: gpReadText(portalConfig, 'ssl-tls-service-profile'),
    certProfile: gpReadText(portalConfig, 'certificate-profile'),
    logSuccess: gpReadBool(portalConfig, 'log-success'),
    logFail: gpReadBool(portalConfig, 'log-fail', true),
    logSetting: gpReadText(portalConfig, 'log-setting'),
    customLoginPage: gpReadText(portalConfig, 'custom-login-page') || 'factory-default',
    customHomePage: gpReadText(portalConfig, 'custom-home-page') || 'factory-default',
    customHelpPage: gpReadText(portalConfig, 'custom-help-page'),
    dataCollectionCertProfile: gpReadText(configSelection, 'certificate-profile'),
    ...readCustomChecks(configSelection),
    clientAuthRows: readGpClientAuthRows(portalConfig),
    ...readClientless(entry),
    ...readClientConfig(entry),
    ...readSatellite(entry),
    satelliteConfigs: readSatelliteConfigs(entry)
  }
}

export function defaultEditor(): Omit<PortalEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    localInterface: '',
    ipFamily: 'ipv4',
    localIp: '',
    sslProfile: '',
    certProfile: '',
    logSuccess: false,
    logFail: true,
    logSetting: '',
    customLoginPage: 'factory-default',
    customHomePage: 'factory-default',
    customHelpPage: '',
    dataCollectionCertProfile: '',
    customChecksMac: [],
    customChecksWindows: [],
    clientAuthRows: [],
    clientlessHostname: '',
    clientlessZone: '',
    clientlessDnsProxy: '',
    clientlessLoginUnit: 'hours',
    clientlessLoginValue: '',
    clientlessInactivityUnit: 'minutes',
    clientlessInactivityValue: '',
    clientlessMaxUser: '',
    clientlessExcludedDomains: [],
    clientlessAppMappings: [],
    clientlessCrypto: { ...CLIENTLESS_DEFAULT_CRYPTO },
    clientlessProxies: [],
    clientConfigRootCas: [],
    clientConfigRows: [],
    clientAgentOverrideKey: '',
    clientAgentOverrideKeySet: false,
    clientAgentOverrideKeyClear: false,
    satelliteRootCas: [],
    satelliteClientCertMode: 'local',
    satelliteIssuingCert: '',
    satelliteOcspResponder: '',
    satelliteCertLifetime: '',
    satelliteCertRenewal: '',
    satelliteScep: '',
    satelliteScepRenewal: '',
    satelliteConfigs: []
  }
}

function applyPortalCustomChecks(selection: XmlElement, editor: PortalEditor, existingSelection: XmlElement | null): void {
  const existingChecks = existingSelection ? gpChild(existingSelection, 'custom-checks') : null
  const checks = existingChecks ? cloneElement(existingChecks) : emptyElement('custom-checks')
  const applyGroup = (osTag: string, containerTag: string, valueTag: string, rows: PortalCustomCheckRow[], prefix: string): void => {
    const existingOs = gpChild(checks, osTag)
    const osNode = existingOs ? cloneElement(existingOs) : emptyElement(osTag)
    const container = emptyElement(containerTag)
    const used = new Set<string>()
    let index = 1
    for (const row of rows) {
      const value = row.value.trim()
      if (!value) continue
      let name = row.name.trim()
      if (!name || used.has(name)) {
        do {
          name = `${prefix}-${index++}`
        } while (used.has(name))
      }
      used.add(name)
      const entry = emptyElement('entry', { name })
      const valueNode = emptyElement(valueTag)
      const member = emptyElement('member')
      member.text = value
      valueNode.children.push(member)
      entry.children.push(valueNode)
      container.children.push(entry)
    }
    gpRemoveChildren(osNode, containerTag)
    if (container.children.length > 0) osNode.children.push(container)
    gpRemoveChildren(checks, osTag)
    if (osNode.children.length > 0) checks.children.push(osNode)
  }
  applyGroup('mac-os', 'plist', 'key', editor.customChecksMac, 'mac-check')
  applyGroup('windows', 'registry-key', 'registry-value', editor.customChecksWindows, 'windows-check')
  gpRemoveChildren(selection, 'custom-checks')
  if (checks.children.length > 0) selection.children.push(checks)
}

export function applyEditor(editor: PortalEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  const existingConfig = editor.isNew ? null : gpChild(editor.entry, 'portal-config')
  const portalConfig = existingConfig ? cloneElement(existingConfig) : emptyElement('portal-config')
  applyGpLocalAddress(portalConfig, existingConfig, {
    localInterface: editor.localInterface.trim(),
    ipFamily: editor.ipFamily,
    localIp: editor.localIp.trim()
  })
  gpSetText(portalConfig, 'ssl-tls-service-profile', editor.sslProfile.trim())
  gpSetText(portalConfig, 'certificate-profile', editor.certProfile.trim())
  gpSetBool(portalConfig, 'log-success', editor.logSuccess)
  gpSetBool(portalConfig, 'log-fail', editor.logFail)
  gpSetText(portalConfig, 'log-setting', editor.logSetting.trim())
  gpSetText(portalConfig, 'custom-login-page', editor.customLoginPage.trim() || 'factory-default')
  gpSetText(portalConfig, 'custom-home-page', editor.customHomePage.trim() || 'factory-default')
  gpSetText(portalConfig, 'custom-help-page', editor.customHelpPage.trim())
  const existingSelection = existingConfig ? gpChild(existingConfig, 'config-selection') : null
  const selection = existingSelection ? cloneElement(existingSelection) : emptyElement('config-selection')
  gpSetText(selection, 'certificate-profile', editor.dataCollectionCertProfile.trim())
  applyPortalCustomChecks(selection, editor, existingSelection)
  gpRemoveChildren(portalConfig, 'config-selection')
  if (selection.children.length > 0) portalConfig.children.push(selection)
  const existingAuth = existingConfig ? gpChild(existingConfig, 'client-auth') : null
  gpRemoveChildren(portalConfig, 'client-auth')
  if (editor.clientAuthRows.length > 0) {
    portalConfig.children.push(buildGpClientAuthNode(editor.clientAuthRows, existingAuth, true))
  }
  gpRemoveChildren(entry, 'portal-config')
  entry.children.push(portalConfig)
  applyClientlessVpn(entry, editor.entry, editor)
  applyClientConfig(entry, editor)
  applySatellite(entry, editor)
  return entry
}

function applyClientlessVpn(entry: XmlElement, existingEntry: XmlElement | null, editor: PortalEditor): void {
  const existing = existingEntry ? gpChild(existingEntry, 'clientless-vpn') : null
  const hasManaged = Boolean(
    editor.clientlessHostname.trim() || editor.clientlessZone.trim() || editor.clientlessDnsProxy.trim() ||
    editor.clientlessLoginValue.trim() || editor.clientlessInactivityValue.trim() || editor.clientlessMaxUser.trim() ||
    editor.clientlessExcludedDomains.length > 0
  )
  const hasHidden = Boolean(existing?.children.some((child) => !CLIENTLESS_MANAGED_TAGS.has(child.tag)))
  gpRemoveChildren(entry, 'clientless-vpn')
  if (!hasManaged && !hasHidden) return
  const node = existing ? cloneElement(existing) : emptyElement('clientless-vpn')
  gpSetText(node, 'hostname', editor.clientlessHostname.trim())
  gpSetText(node, 'security-zone', editor.clientlessZone.trim())
  gpSetText(node, 'dns-proxy', editor.clientlessDnsProxy.trim())
  gpRemoveChildren(node, 'login-lifetime')
  if (editor.clientlessLoginValue.trim()) {
    const login = emptyElement('login-lifetime')
    gpSetText(login, editor.clientlessLoginUnit, editor.clientlessLoginValue.trim())
    node.children.push(login)
  }
  gpRemoveChildren(node, 'inactivity-logout')
  if (editor.clientlessInactivityValue.trim()) {
    const inactivity = emptyElement('inactivity-logout')
    gpSetText(inactivity, editor.clientlessInactivityUnit, editor.clientlessInactivityValue.trim())
    node.children.push(inactivity)
  }
  gpSetText(node, 'max-user', editor.clientlessMaxUser.trim())
  gpSetMemberArray(node, 'rewrite-exclude-domain-list', editor.clientlessExcludedDomains.map((domain) => domain.trim()).filter(Boolean))
  const existingApps = existing ? gpChild(existing, 'apps-to-user-mapping') : null
  gpRemoveChildren(node, 'apps-to-user-mapping')
  if (editor.clientlessAppMappings.length > 0 || existingApps) {
    const apps = existingApps ? cloneElement(existingApps) : emptyElement('apps-to-user-mapping')
    gpRemoveChildren(apps, 'entry')
    for (const row of editor.clientlessAppMappings) {
      const child = row.original ? cloneElement(row.original) : emptyElement('entry', { name: '' })
      child.attributes.name = row.name.trim()
      gpSetMemberArray(child, 'source-user', gpSplitList(row.sourceUsers))
      gpSetMemberArray(child, 'applications', row.applications.map((item) => item.trim()).filter(Boolean))
      gpSetBool(child, 'enable-custom-app-URL-address-bar', row.enableAddressBar)
      gpSetBool(child, 'display-global-protect-agent-download-link', row.displayAgentDownloadLink)
      apps.children.push(child)
    }
    node.children.push(apps)
  }
  const existingCrypto = existing ? gpChild(existing, 'crypto-settings') : null
  gpRemoveChildren(node, 'crypto-settings')
  if (existingCrypto || JSON.stringify(editor.clientlessCrypto) !== JSON.stringify(CLIENTLESS_DEFAULT_CRYPTO)) {
    const crypto = existingCrypto ? cloneElement(existingCrypto) : emptyElement('crypto-settings')
    const ssl = emptyElement('ssl-protocol')
    gpSetText(ssl, 'min-version', editor.clientlessCrypto.minVersion)
    gpSetText(ssl, 'max-version', editor.clientlessCrypto.maxVersion)
    for (const [key, value] of Object.entries({
      'keyxchg-algo-rsa': editor.clientlessCrypto.keyRsa,
      'keyxchg-algo-dhe': editor.clientlessCrypto.keyDhe,
      'keyxchg-algo-ecdhe': editor.clientlessCrypto.keyEcdhe,
      'enc-algo-3des': editor.clientlessCrypto.enc3des,
      'enc-algo-rc4': editor.clientlessCrypto.encRc4,
      'enc-algo-aes-128-cbc': editor.clientlessCrypto.encAes128Cbc,
      'enc-algo-aes-256-cbc': editor.clientlessCrypto.encAes256Cbc,
      'enc-algo-aes-128-gcm': editor.clientlessCrypto.encAes128Gcm,
      'enc-algo-aes-256-gcm': editor.clientlessCrypto.encAes256Gcm,
      'auth-algo-md5': editor.clientlessCrypto.authMd5,
      'auth-algo-sha1': editor.clientlessCrypto.authSha1,
      'auth-algo-sha256': editor.clientlessCrypto.authSha256,
      'auth-algo-sha384': editor.clientlessCrypto.authSha384
    })) gpSetBool(ssl, key, value)
    gpRemoveChildren(crypto, 'ssl-protocol')
    crypto.children.push(ssl)
    const verify = emptyElement('server-cert-verification')
    gpSetBool(verify, 'block-expired-certificate', editor.clientlessCrypto.blockExpired)
    gpSetBool(verify, 'block-untrusted-issuer', editor.clientlessCrypto.blockUntrusted)
    gpSetBool(verify, 'block-unknown-cert', editor.clientlessCrypto.blockUnknown)
    gpSetBool(verify, 'block-timeout-cert', editor.clientlessCrypto.blockTimeout)
    gpRemoveChildren(crypto, 'server-cert-verification')
    crypto.children.push(verify)
    node.children.push(crypto)
  }
  const existingProxies = existing ? gpChild(existing, 'proxy-server-setting') : null
  gpRemoveChildren(node, 'proxy-server-setting')
  if (editor.clientlessProxies.length > 0 || existingProxies) {
    const proxyContainer = existingProxies ? cloneElement(existingProxies) : emptyElement('proxy-server-setting')
    gpRemoveChildren(proxyContainer, 'entry')
    for (const row of editor.clientlessProxies) {
      const child = row.original ? cloneElement(row.original) : emptyElement('entry', { name: '' })
      child.attributes.name = row.name.trim()
      gpSetMemberArray(child, 'domains', row.domains.map((item) => item.trim()).filter(Boolean))
      gpSetBool(child, 'use-proxy', row.useProxy)
      const existingProxy = gpChild(row.original, 'proxy-server')
      const proxy = existingProxy ? cloneElement(existingProxy) : emptyElement('proxy-server')
      gpSetText(proxy, 'server', row.server.trim())
      gpSetText(proxy, 'port', row.port.trim())
      gpSetText(proxy, 'user', row.user.trim())
      if (row.password) gpSetText(proxy, 'password', row.password)
      gpRemoveChildren(child, 'proxy-server')
      if (proxy.children.length > 0) child.children.push(proxy)
      proxyContainer.children.push(child)
    }
    node.children.push(proxyContainer)
  }
  entry.children.push(node)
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

export function validName(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9._-]*$/.test(value) && value.length <= 31
}

export function clientConfigCount(entry: XmlElement): number {
  const configs = gpChild(gpChild(entry, 'client-config'), 'configs')
  return (configs?.children ?? []).filter((child) => child.tag === 'entry').length
}

export function GlobalProtectPortalsPage(): JSX.Element {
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
      { key: 'global-protect-portal' }
    ],
    [vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/global-protect-portal`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [sslProfiles, setSslProfiles] = useState<string[]>([])
  const [authProfiles, setAuthProfiles] = useState<string[]>([])
  const [zones, setZones] = useState<string[]>([])
  const [dnsProxies, setDnsProxies] = useState<string[]>([])
  const [certificates, setCertificates] = useState<string[]>([])
  const [welcomePages, setWelcomePages] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<PortalEditor | null>(null)
  const [gatewaysKey, setGatewaysKey] = useState<string | null>(null)
  const [authKey, setAuthKey] = useState<string | null>(null)
  const [agentUiKey, setAgentUiKey] = useState<string | null>(null)
  const [customChecksKey, setCustomChecksKey] = useState<string | null>(null)
  const [hipCollectionKey, setHipCollectionKey] = useState<string | null>(null)
  const [appConfigKey, setAppConfigKey] = useState<string | null>(null)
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
        const [result, ifaceResult, sslResult, authResult, zoneResult, sharedDnsResult, vsysDnsResult, certificateResult, welcomeResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/ssl-tls-service-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/authentication-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/vsys/entry[@name='${vsysName}']/zone` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/dns-proxy` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/vsys/entry[@name='${vsysName}']/dns-proxy` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/certificate' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/response-page/global-protect-portal-custom-welcome-page' })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }
        ]
        setInterfaces(collectGpInterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
        setSslProfiles(gpEntryNames(parseConfigResponse(sslResult.raw, [{ key: 'shared' }, { key: 'ssl-tls-service-profile' }])))
        setAuthProfiles(gpEntryNames(parseConfigResponse(authResult.raw, [{ key: 'shared' }, { key: 'authentication-profile' }])))
        const zoneSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'zone' }]
        const sharedDnsSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'dns-proxy' }]
        const vsysDnsSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'dns-proxy' }]
        setZones(gpEntryNames(parseConfigResponse(zoneResult.raw, zoneSteps)))
        setDnsProxies([...new Set([
          ...gpEntryNames(parseConfigResponse(sharedDnsResult.raw, sharedDnsSteps)),
          ...gpEntryNames(parseConfigResponse(vsysDnsResult.raw, vsysDnsSteps))
        ])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
        setCertificates(gpEntryNames(parseConfigResponse(certificateResult.raw, [{ key: 'shared' }, { key: 'certificate' }])))
        setWelcomePages(gpEntryNames(parseConfigResponse(welcomeResult.raw, [{ key: 'shared' }, { key: 'response-page' }, { key: 'global-protect-portal-custom-welcome-page' }])))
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
        data.sslProfile,
        ...data.clientAuthRows.map((row) => `${row.name} ${row.authProfile} ${row.os}`)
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

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setDirty(false)
    setFormError('')
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }
  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), entry: null })
    setDirty(false)
    setFormError('')
  }
  const updateEditor = (patch: Partial<PortalEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const addClientRootCa = (): void => {
    if (!editor) return
    updateEditor({ clientConfigRootCas: [...editor.clientConfigRootCas, { name: '', installInCertStore: false }] })
  }

  const updateClientRootCa = (index: number, patch: Partial<ClientRootCaRow>): void => {
    if (!editor) return
    updateEditor({ clientConfigRootCas: editor.clientConfigRootCas.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)) })
  }

  const removeClientRootCa = (index: number): void => {
    if (!editor) return
    updateEditor({ clientConfigRootCas: editor.clientConfigRootCas.filter((_, rowIndex) => rowIndex !== index) })
  }

  const addClientConfigRow = (): void => {
    if (!editor) return
    updateEditor({ clientConfigRows: [...editor.clientConfigRows, { key: `client-config-${nextPortalRowKey('client-config')}`, name: '', os: 'Any', refreshConfig: true, internalHostIp: '', internalHostHostname: '', internalHostV6Ip: '', internalHostV6Hostname: '', mdmAddress: '', mdmPort: '443', thirdPartyVpnClients: '', externalCutoffTime: '5', internalGateways: [], externalGateways: [], authOverrideGenerateCookie: false, authOverrideAcceptCookie: false, authOverrideLifetimeUnit: 'hours', authOverrideLifetimeValue: '', authOverrideCert: '', agentUiPasscodeSet: false, agentUiPasscode: '', agentUiPasscodeClear: false, agentUiUninstallPasswordSet: false, agentUiUninstallPassword: '', agentUiUninstallPasswordClear: false, agentUiOverrideTimeout: '', agentUiMaxOverrides: '', agentUiWelcomePage: '', customRegistryKeys: [], customPlists: [], hipCollectData: true, hipMaxWaitTime: '20', hipCertProfile: '', hipWinRegistryKeys: [], hipMacPlists: [], hipWinProcesses: '', hipMacProcesses: '', hipLinuxProcesses: '', hipExclusionCategories: [], gpAppConfigs: [], machineAccountWithSerial: '', clientCertificateMode: '', clientCertificate: '', saveUserCredentials: '1', portal2fa: false, internalGateway2fa: false, autoDiscoveryExternalGateway2fa: false, manualOnlyGateway2fa: false, sourceUser: '', certificateProfile: '' }] })
  }

  const updateClientConfigRow = (key: string, patch: Partial<PortalClientConfigRow>): void => {
    if (!editor) return
    updateEditor({ clientConfigRows: editor.clientConfigRows.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeClientConfigRow = (key: string): void => {
    if (!editor) return
    updateEditor({ clientConfigRows: editor.clientConfigRows.filter((row) => row.key !== key) })
  }

  const addSatelliteConfig = (): void => {
    if (!editor) return
    updateEditor({ satelliteConfigs: [...editor.satelliteConfigs, { key: nextPortalRowKey('satcfg'), name: '', refreshInterval: '24', sourceUsers: '', devices: '', gateways: [] }] })
  }

  const updateSatelliteConfig = (key: string, patch: Partial<SatelliteConfigRow>): void => {
    if (!editor) return
    updateEditor({ satelliteConfigs: editor.satelliteConfigs.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeSatelliteConfig = (key: string): void => {
    if (!editor) return
    updateEditor({ satelliteConfigs: editor.satelliteConfigs.filter((row) => row.key !== key) })
  }

  const addSatelliteGateway = (configKey: string): void => {
    if (!editor) return
    updateEditor({
      satelliteConfigs: editor.satelliteConfigs.map((row) => row.key === configKey
        ? { ...row, gateways: [...row.gateways, { key: nextPortalRowKey('satgw'), name: '', type: 'fqdn' as const, address: '', priority: '1', ipv6Preferred: false }] }
        : row)
    })
  }

  const updateSatelliteGateway = (configKey: string, gatewayKey: string, patch: Partial<SatelliteGatewayRow>): void => {
    if (!editor) return
    updateEditor({
      satelliteConfigs: editor.satelliteConfigs.map((row) => row.key === configKey
        ? { ...row, gateways: row.gateways.map((gateway) => (gateway.key === gatewayKey ? { ...gateway, ...patch } : gateway)) }
        : row)
    })
  }

  const removeSatelliteGateway = (configKey: string, gatewayKey: string): void => {
    if (!editor) return
    updateEditor({
      satelliteConfigs: editor.satelliteConfigs.map((row) => row.key === configKey
        ? { ...row, gateways: row.gateways.filter((gateway) => gateway.key !== gatewayKey) }
        : row)
    })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this GlobalProtect portal will be lost on close.' : '当前 GlobalProtect 门户的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a portal name.' : '请输入门户名称。')
      return
    }
    if (!validName(name)) {
      setFormError(isEnglish ? 'Portal name must start with a letter, contain up to 31 letters, numbers, dots, underscores or hyphens.' : '门户名称需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A GlobalProtect portal with this name already exists.' : '已存在同名 GlobalProtect 门户。')
      return
    }
    if (!editor.localInterface.trim()) {
      setFormError(isEnglish ? 'Select the local interface for the portal.' : '请选择门户的本地接口。')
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
    const clientlessError = validatePortalClientless(editor, isEnglish, zones, dnsProxies)
    if (clientlessError) {
      setFormError(clientlessError)
      return
    }
    const clientConfigError = validatePortalClientConfig(editor, isEnglish, certificates, welcomePages)
    if (clientConfigError) {
      setFormError(clientConfigError)
      return
    }
    const satelliteError = validatePortalSatellite(editor, isEnglish, certificates)
    if (satelliteError) {
      setFormError(satelliteError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `GlobalProtect portal “${name}” created (not yet committed).` : `已创建 GlobalProtect 门户“${name}”（尚未提交）。`
          : isEnglish ? `GlobalProtect portal “${name}” saved (not yet committed).` : `已保存 GlobalProtect 门户“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete GlobalProtect Portal' : '删除 GlobalProtect 门户',
      message: isEnglish ? `Delete GlobalProtect portal “${name}”?` : `确定删除 GlobalProtect 门户“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'GlobalProtect clients using this portal will not be able to connect.']
        : ['删除会写入候选配置，提交后生效。', '使用此门户的 GlobalProtect 客户端将无法连接。'],
      confirmLabel: isEnglish ? 'Delete Portal' : '删除门户',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `GlobalProtect portal “${name}” deleted (not yet committed).` : `已删除 GlobalProtect 门户“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const gatewaysRow = editor ? editor.clientConfigRows.find((row) => row.key === gatewaysKey) ?? null : null
  const authRow = editor ? editor.clientConfigRows.find((row) => row.key === authKey) ?? null : null
  const agentUiRow = editor ? editor.clientConfigRows.find((row) => row.key === agentUiKey) ?? null : null
  const customChecksRow = editor ? editor.clientConfigRows.find((row) => row.key === customChecksKey) ?? null : null
  const hipCollectionRow = editor ? editor.clientConfigRows.find((row) => row.key === hipCollectionKey) ?? null : null
  const appConfigRow = editor ? editor.clientConfigRows.find((row) => row.key === appConfigKey) ?? null : null

  return (
    <div className="page gp-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > GlobalProtect > Portals' : '网络 > GlobalProtect > 门户'}
        title={isEnglish ? 'GlobalProtect Portals' : 'GlobalProtect 门户'}
        description={isEnglish ? 'Configure GlobalProtect portals with local interface/TLS, agent root CAs, client authentication entries, portal pages, TLS logging, Clientless VPN and satellite settings.' : '配置 GlobalProtect 门户：本地接口与 TLS、Agent 根 CA、客户端认证、门户页面、TLS 日志、无客户端 VPN 与卫星设置。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />
      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：GlobalProtect 门户编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load GlobalProtect portals: ' : 'GlobalProtect 门户读取失败：'}{error}
          <button type="button" className="text-link gp-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel gp-panel">
        <div className="panel-toolbar gp-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search portals, interfaces, auth profiles...' : '搜索门户、接口、认证配置...'} />
          <div className="toolbar-meta gp-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} portal(s)` : `共 ${filteredEntries.length} 个门户`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add GlobalProtect Portal' : '新建 GlobalProtect 门户'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<DoorOpen size={26} />}
            title={query ? (isEnglish ? 'No matching portals' : '没有匹配的门户') : (isEnglish ? 'No GlobalProtect portals yet' : '还没有 GlobalProtect 门户')}
            description={query ? (isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。') : (isEnglish ? 'Create a portal by choosing its local interface, optional TLS service profile and client authentication entries.' : '新建门户时选择本地接口、可选的 SSL/TLS 服务配置，并添加客户端认证配置。')}
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>{isEnglish ? 'Add GlobalProtect Portal' : '新建 GlobalProtect 门户'}</Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table gp-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Portal Name' : '门户名称'}</th>
                  <th>{isEnglish ? 'Local Address / TLS' : '本地地址 / TLS'}</th>
                  <th>{isEnglish ? 'Client Authentication' : '客户端认证'}</th>
                  <th>{isEnglish ? 'Pages & Logging' : '页面与日志'}</th>
                  <th>{isEnglish ? 'Client Configs' : '客户端配置'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  const configs = clientConfigCount(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="gp-name">
                          <span className="gp-icon"><DoorOpen size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        <div className="gp-kv">
                          <code className="gp-code">{data.localInterface || '—'}</code>
                          <small>{data.ipFamily === 'ipv4_ipv6' ? 'IPv4 + IPv6' : data.ipFamily}{data.localIp ? ` · ${data.localIp}` : ''}{data.sslProfile ? ` · TLS ${data.sslProfile}` : ''}</small>
                        </div>
                      </td>
                      <td>
                        {data.clientAuthRows.length > 0 ? (
                          <div className="gp-chips">
                            {data.clientAuthRows.slice(0, 2).map((row) => <Badge tone="blue" key={row.originalName || row.name}>{row.name} · {row.authProfile}</Badge>)}
                            {data.clientAuthRows.length > 2 ? <span className="gp-more">+{data.clientAuthRows.length - 2}</span> : null}
                          </div>
                        ) : <span className="muted">{isEnglish ? 'Not configured' : '未配置'}</span>}
                      </td>
                      <td>
                        <div className="gp-kv">
                          <span>{data.logSuccess ? (isEnglish ? 'Log success' : '记录成功') : (isEnglish ? 'Success not logged' : '不记录成功')} · {data.logFail ? (isEnglish ? 'log fail' : '记录失败') : (isEnglish ? 'fail not logged' : '不记录失败')}</span>
                          <small>{data.customLoginPage || 'factory-default'}</small>
                        </div>
                      </td>
                      <td>{configs > 0 ? <Badge tone="green">{isEnglish ? `${configs} config(s)` : `${configs} 条配置`}</Badge> : <span className="muted">{isEnglish ? 'Advanced / preserved' : '高级配置 / 保留'}</span>}</td>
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
        title={editor ? (editor.isNew ? (isEnglish ? 'Add GlobalProtect Portal' : '新建 GlobalProtect 门户') : (isEnglish ? `Edit “${editor.name}”` : `编辑 GlobalProtect 门户“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={980}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="gp-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save GlobalProtect Portal' : '保存 GlobalProtect 门户'}</Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="gp-editor">
            <section className="gp-section">
              <div className="gp-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="gp-basic-grid">
                <Field label={isEnglish ? 'Portal Name' : '门户名称'} required hint={isEnglish ? 'Start with a letter, up to 31 letters, numbers, ".", "_" and "-", for example GP-Portal.' : '需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线，例如 GP-Portal。'}>
                  <TextInput value={editor.name} autoFocus={editor.isNew} disabled={!editor.isNew} spellCheck={false} autoComplete="off" maxLength={31} placeholder={isEnglish ? 'for example GP-Portal' : '例如 GP-Portal'} onChange={(event) => updateEditor({ name: event.target.value })} />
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
                <Field label={isEnglish ? 'SSL/TLS Service Profile' : 'SSL/TLS 服务配置'} hint={isEnglish ? 'Optional; select from existing profiles.' : '可选；从已有 SSL/TLS 服务配置中选择。'}>
                  <SelectInput value={editor.sslProfile} aria-label={isEnglish ? 'SSL/TLS service profile' : 'SSL/TLS 服务配置'} onChange={(event) => updateEditor({ sslProfile: event.target.value })}>
                    <option value="">{isEnglish ? 'Not set (optional)' : '未设置（可选）'}</option>
                    {sslOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Certificate Profile (optional)' : '证书配置文件（可选）'} hint={isEnglish ? 'Certificate profile used to authenticate clients.' : '用于验证客户端证书的配置文件名称。'}>
                  <TextInput value={editor.certProfile} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'Certificate profile name' : '证书配置文件名称'} aria-label={isEnglish ? 'Certificate profile' : '证书配置文件'} onChange={(event) => updateEditor({ certProfile: event.target.value })} />
                </Field>
              </div>
              {interfaces.length === 0 ? <Notice tone="warning">{isEnglish ? 'No interfaces were found; create an interface under Network > Interfaces first.' : '尚未找到可用接口，请先到 网络 > 接口 创建接口。'}</Notice> : null}
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Agent Configuration' : 'Agent 配置'}</h3>
                  <p>{isEnglish ? 'Optional. Select trusted root CAs and set an agent user override key. Client configuration entries not shown here are preserved.' : '可选。选择受信任根 CA 并设置 Agent 用户覆盖密钥；未展示的客户端配置条目会原样保留。'}</p>
                </div>
              </div>
              <Field label={isEnglish ? 'Agent User Override Key' : 'Agent 用户覆盖密钥'} hint={editor.clientAgentOverrideKeySet ? (isEnglish ? 'An encrypted key is already set. Leave blank to keep it, enter a new 1–4 character value to replace it, or clear it explicitly.' : '已设置加密密钥。留空保持不变，输入新的 1–4 个字符可替换，或显式清除。') : (isEnglish ? 'Optional; 1–4 characters. The value is stored encrypted by the device.' : '可选；1–4 个字符，设备会加密保存。')}>
                <TextInput type="password" value={editor.clientAgentOverrideKey} spellCheck={false} autoComplete="off" maxLength={4} disabled={editor.clientAgentOverrideKeyClear} placeholder={editor.clientAgentOverrideKeySet ? (isEnglish ? 'Set (encrypted); leave blank to keep' : '已设置（加密）；留空保持不变') : (isEnglish ? 'Optional; 1–4 characters' : '可选；1–4 个字符')} aria-label={isEnglish ? 'Agent user override key' : 'Agent 用户覆盖密钥'} onChange={(event) => updateEditor({ clientAgentOverrideKey: event.target.value })} />
              </Field>
              {editor.clientAgentOverrideKeySet ? (
                <Checkbox checked={editor.clientAgentOverrideKeyClear} label={isEnglish ? 'Clear Existing Override Key' : '清除现有覆盖密钥'} onChange={(event) => updateEditor({ clientAgentOverrideKeyClear: event.target.checked })} />
              ) : null}
              <div className="gp-agent-root-head">
                <span>{isEnglish ? 'Trusted Root CAs' : '受信任根 CA'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addClientRootCa}>{isEnglish ? 'Add Root CA' : '添加根 CA'}</Button>
              </div>
              {editor.clientConfigRootCas.length === 0 ? (
                <div className="gp-agent-root-empty">{isEnglish ? 'No trusted root CAs configured for agents.' : '尚未为 Agent 配置受信任根 CA。'}</div>
              ) : (
                <table className="gp-agent-root-table">
                  <thead>
                    <tr><th>{isEnglish ? 'Certificate' : '证书'}</th><th>{isEnglish ? 'Install in Local Root Store' : '安装到本地根证书存储'}</th><th /></tr>
                  </thead>
                  <tbody>
                    {editor.clientConfigRootCas.map((row, index) => (
                      <tr key={`client-root-ca-${index}`}>
                        <td>
                          <SelectInput value={row.name} aria-label={isEnglish ? `Trusted root CA ${index + 1}` : `受信任根 CA ${index + 1}`} onChange={(event) => updateClientRootCa(index, { name: event.target.value })}>
                            <option value="">{isEnglish ? 'Select a certificate...' : '请选择证书...'}</option>
                            {certificates.map((name) => <option key={name} value={name}>{name}</option>)}
                            {row.name && !certificates.includes(row.name) ? <option value={row.name}>{row.name}</option> : null}
                          </SelectInput>
                        </td>
                        <td>
                          <Checkbox checked={row.installInCertStore} label={isEnglish ? 'Install in Local Root Certificate Store' : '安装到本地根证书存储'} onChange={(event) => updateClientRootCa(index, { installInCertStore: event.target.checked })} />
                        </td>
                        <td>
                          <IconButton label={isEnglish ? 'Remove root CA' : '移除根 CA'} tone="danger" onClick={() => removeClientRootCa(index)}><Trash2 size={14} /></IconButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Client Authentication' : '客户端认证'}</h3>
                  <p>{isEnglish ? 'Add one or more authentication entries; each entry selects an OS and an existing authentication profile.' : '添加一个或多个认证条目：每个条目选择客户端系统与已有认证配置文件。'}</p>
                </div>
              </div>
              <GpClientAuthEditor rows={editor.clientAuthRows} onChange={(rows) => updateEditor({ clientAuthRows: rows })} authProfiles={authProfiles} isEnglish={isEnglish} allowUseDefaultBrowser />
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Clientless VPN' : '无客户端 VPN'}</h3>
                  <p>{isEnglish ? 'Optional. Leave all fields blank to disable; when configured, a DNS Proxy object is required. Existing advanced Clientless settings are preserved.' : '可选。所有字段留空表示禁用；启用时必须选择 DNS Proxy 对象。已有的无客户端高级设置会原样保留。'}</p>
                </div>
              </div>
              <div className="gp-local-grid">
                <Field label={isEnglish ? 'Hostname' : '主机名'} hint={isEnglish ? 'Optional FQDN or IP address.' : '可选的 FQDN 或 IP 地址。'}>
                  <TextInput value={editor.clientlessHostname} spellCheck={false} aria-label={isEnglish ? 'Clientless hostname' : '无客户端主机名'} placeholder="clientless.example.com" onChange={(event) => updateEditor({ clientlessHostname: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Security Zone' : '安全区域'} hint={isEnglish ? 'Optional zone used for Clientless VPN traffic.' : '可选：用于无客户端 VPN 流量的区域。'}>
                  <SelectInput value={editor.clientlessZone} aria-label={isEnglish ? 'Clientless security zone' : '无客户端安全区域'} onChange={(event) => updateEditor({ clientlessZone: event.target.value })}>
                    <option value="">{isEnglish ? 'Not set (optional)' : '未设置（可选）'}</option>
                    {zones.map((name) => <option key={name} value={name}>{name}</option>)}
                    {editor.clientlessZone && !zones.includes(editor.clientlessZone) ? <option value={editor.clientlessZone}>{editor.clientlessZone}</option> : null}
                  </SelectInput>
                </Field>
                <Field label="DNS Proxy" hint={isEnglish ? 'Required when Clientless VPN is configured.' : '启用无客户端 VPN 时必填。'}>
                  <SelectInput value={editor.clientlessDnsProxy} aria-label={isEnglish ? 'Clientless DNS Proxy' : '无客户端 DNS Proxy'} onChange={(event) => updateEditor({ clientlessDnsProxy: event.target.value })}>
                    <option value="">{isEnglish ? 'Select a DNS Proxy...' : '请选择 DNS Proxy...'}</option>
                    {dnsProxies.map((name) => <option key={name} value={name}>{name}</option>)}
                    {editor.clientlessDnsProxy && !dnsProxies.includes(editor.clientlessDnsProxy) ? <option value={editor.clientlessDnsProxy}>{editor.clientlessDnsProxy}</option> : null}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Login Lifetime Unit' : '登录有效期单位'}>
                  <SelectInput value={editor.clientlessLoginUnit} aria-label={isEnglish ? 'Clientless login lifetime unit' : '无客户端登录有效期单位'} onChange={(event) => updateEditor({ clientlessLoginUnit: event.target.value === 'minutes' ? 'minutes' : 'hours' })}>
                    <option value="hours">{isEnglish ? 'Hours' : '小时'}</option>
                    <option value="minutes">{isEnglish ? 'Minutes' : '分钟'}</option>
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Login Lifetime' : '登录有效期'} hint={editor.clientlessLoginUnit === 'hours' ? (isEnglish ? '1–24 hours; blank uses default 3.' : '1–24 小时；留空使用默认 3 小时。') : (isEnglish ? '60–1440 minutes; blank uses default 180.' : '60–1440 分钟；留空使用默认 180 分钟。')}>
                  <TextInput value={editor.clientlessLoginValue} spellCheck={false} aria-label={isEnglish ? 'Clientless login lifetime' : '无客户端登录有效期'} placeholder={editor.clientlessLoginUnit === 'hours' ? '3' : '180'} onChange={(event) => updateEditor({ clientlessLoginValue: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Inactivity Timeout Unit' : '非活动注销单位'}>
                  <SelectInput value={editor.clientlessInactivityUnit} aria-label={isEnglish ? 'Clientless inactivity unit' : '无客户端非活动注销单位'} onChange={(event) => updateEditor({ clientlessInactivityUnit: event.target.value === 'hours' ? 'hours' : 'minutes' })}>
                    <option value="minutes">{isEnglish ? 'Minutes' : '分钟'}</option>
                    <option value="hours">{isEnglish ? 'Hours' : '小时'}</option>
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Inactivity Timeout' : '非活动注销'} hint={editor.clientlessInactivityUnit === 'minutes' ? (isEnglish ? '5–1440 minutes; blank uses default 30.' : '5–1440 分钟；留空使用默认 30 分钟。') : (isEnglish ? '1–24 hours.' : '1–24 小时。')}>
                  <TextInput value={editor.clientlessInactivityValue} spellCheck={false} aria-label={isEnglish ? 'Clientless inactivity timeout' : '无客户端非活动注销'} placeholder={editor.clientlessInactivityUnit === 'minutes' ? '30' : '1'} onChange={(event) => updateEditor({ clientlessInactivityValue: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Max Users' : '最大用户数'} hint={isEnglish ? 'Optional; 1–30000.' : '可选；范围 1–30000。'}>
                  <TextInput value={editor.clientlessMaxUser} spellCheck={false} aria-label={isEnglish ? 'Clientless max users' : '无客户端最大用户数'} placeholder="30000" onChange={(event) => updateEditor({ clientlessMaxUser: event.target.value })} />
                </Field>
              </div>
              <Field label={isEnglish ? 'Excluded Domains' : '排除的域名'} hint={isEnglish ? 'Optional advanced setting; up to 200 domains, each up to 256 characters. A domain may start with *.' : '可选高级设置；最多 200 条，每条最多 256 个字符，域名可以 * 开头。'}>
                <MultiSelect
                  value={editor.clientlessExcludedDomains}
                  onChange={(clientlessExcludedDomains) => updateEditor({ clientlessExcludedDomains })}
                  options={[]}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Type a domain and press Enter...' : '输入域名后按 Enter...'}
                />
              </Field>
              {dnsProxies.length === 0 ? (
                <Notice tone="warning">
                  {isEnglish ? 'No DNS Proxy objects were found. Create one under Network > DNS Proxy before enabling Clientless VPN.' : '尚未找到 DNS Proxy 对象；启用无客户端 VPN 前请先到 网络 > DNS 代理 创建。'}
                </Notice>
              ) : null}
              <div className="gp-agent-root-head">
                <span>{isEnglish ? 'Client Configurations' : '客户端配置'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addClientConfigRow}>{isEnglish ? 'Add Client Configuration' : '添加客户端配置'}</Button>
              </div>
              {editor.clientConfigRows.length === 0 ? (
                <div className="gp-agent-root-empty">{isEnglish ? 'No client configurations configured.' : '尚未配置客户端配置。'}</div>
              ) : (
                <div className="gp-agent-root-table-wrap">
                <table className="gp-agent-root-table">
                  <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>OS</th><th>{isEnglish ? 'Refresh Config' : '刷新配置'}</th><th>{isEnglish ? 'Internal Host IP' : '内部主机 IP'}</th><th>{isEnglish ? 'Internal Host Hostname' : '内部主机 Hostname'}</th><th>{isEnglish ? 'Internal Host IPv6' : '内部主机 IPv6'}</th><th>{isEnglish ? 'Internal Host Hostname IPv6' : '内部主机 Hostname IPv6'}</th><th>{isEnglish ? 'MDM Address' : 'MDM 地址'}</th><th>{isEnglish ? 'MDM Port' : 'MDM 端口'}</th><th>{isEnglish ? 'Third-Party VPN Clients' : '第三方 VPN 客户端'}</th><th>{isEnglish ? 'Client Certificate Type' : '客户端证书类型'}</th><th>{isEnglish ? 'Client Certificate' : '客户端证书'}</th><th>{isEnglish ? 'Save Credentials' : '凭据保存'}</th><th>{isEnglish ? 'Portal 2FA' : '门户 2FA'}</th><th>{isEnglish ? 'Internal Gateway 2FA' : '内部网关 2FA'}</th><th>{isEnglish ? 'Auto Discovery 2FA' : '自动发现 2FA'}</th><th>{isEnglish ? 'Manual Only 2FA' : '仅手动 2FA'}</th><th>{isEnglish ? 'Source User' : '源用户'}</th><th>{isEnglish ? 'Certificate Profile' : '证书配置文件'}</th><th>{isEnglish ? 'Machine Account w/ Serial' : '按序列号检查机器账户'}</th><th /></tr></thead>
                  <tbody>
                    {editor.clientConfigRows.map((row, index) => (
                      <tr key={row.key}>
                        <td><TextInput value={row.name} spellCheck={false} maxLength={31} aria-label={isEnglish ? `Client configuration name ${index + 1}` : `客户端配置名称 ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { name: event.target.value })} /></td>
                        <td><MultiSelect value={row.os.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(values) => updateClientConfigRow(row.key, { os: values.join(', ') })} options={GP_OS_OPTIONS} allowCustom exclusiveAny placeholder="Any" ariaLabel={isEnglish ? `Client configuration OS ${index + 1}` : `客户端配置 OS ${index + 1}`} /></td>
                        <td><Checkbox checked={row.refreshConfig} label="" onChange={(event) => updateClientConfigRow(row.key, { refreshConfig: event.target.checked })} /></td>
                        <td><TextInput value={row.internalHostIp} spellCheck={false} aria-label={isEnglish ? `Internal host IP ${index + 1}` : `内部主机 IP ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { internalHostIp: event.target.value })} /></td>
                        <td><TextInput value={row.internalHostHostname} spellCheck={false} aria-label={isEnglish ? `Internal host hostname ${index + 1}` : `内部主机 Hostname ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { internalHostHostname: event.target.value })} /></td>
                        <td><TextInput value={row.internalHostV6Ip} spellCheck={false} aria-label={isEnglish ? `Internal host IPv6 ${index + 1}` : `内部主机 IPv6 ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { internalHostV6Ip: event.target.value })} /></td>
                        <td><TextInput value={row.internalHostV6Hostname} spellCheck={false} aria-label={isEnglish ? `Internal host hostname IPv6 ${index + 1}` : `内部主机 Hostname IPv6 ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { internalHostV6Hostname: event.target.value })} /></td>
                        <td><TextInput value={row.mdmAddress} spellCheck={false} aria-label={isEnglish ? `MDM address ${index + 1}` : `MDM 地址 ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { mdmAddress: event.target.value })} /></td>
                        <td><SelectInput value={row.mdmPort} aria-label={isEnglish ? `MDM port ${index + 1}` : `MDM 端口 ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { mdmPort: event.target.value as PortalClientConfigRow['mdmPort'] })}>
                          <option value="443">443</option>
                          <option value="7443">7443</option>
                          <option value="8443">8443</option>
                        </SelectInput></td>
                        <td><MultiSelect value={row.thirdPartyVpnClients.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(values) => updateClientConfigRow(row.key, { thirdPartyVpnClients: values.join(', ') })} options={[]} allowCustom placeholder="AnyConnect" ariaLabel={isEnglish ? `Third-party VPN clients ${index + 1}` : `第三方 VPN 客户端 ${index + 1}`} /></td>
                        <td><SelectInput value={row.clientCertificateMode} aria-label={isEnglish ? `Client certificate type ${index + 1}` : `客户端证书类型 ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { clientCertificateMode: event.target.value as PortalClientConfigRow['clientCertificateMode'] })}>
                          <option value="">{isEnglish ? 'None' : '无'}</option>
                          <option value="local">{isEnglish ? 'Local' : '本地'}</option>
                          <option value="scep">SCEP</option>
                        </SelectInput></td>
                        <td><TextInput value={row.clientCertificate} spellCheck={false} aria-label={isEnglish ? `Client certificate ${index + 1}` : `客户端证书 ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { clientCertificate: event.target.value })} /></td>
                        <td><SelectInput value={row.saveUserCredentials} aria-label={isEnglish ? `Save credentials ${index + 1}` : `凭据保存策略 ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { saveUserCredentials: event.target.value as PortalClientConfigRow['saveUserCredentials'] })}>
                          <option value="0">{isEnglish ? 'No' : '否'}</option>
                          <option value="1">{isEnglish ? 'Yes' : '是'}</option>
                          <option value="2">{isEnglish ? 'Username Only' : '仅用户名'}</option>
                          <option value="3">{isEnglish ? 'Only with Fingerprint' : '仅指纹'}</option>
                        </SelectInput></td>
                        <td><Checkbox checked={row.portal2fa} label="" onChange={(event) => updateClientConfigRow(row.key, { portal2fa: event.target.checked })} /></td>
                        <td><Checkbox checked={row.internalGateway2fa} label="" onChange={(event) => updateClientConfigRow(row.key, { internalGateway2fa: event.target.checked })} /></td>
                        <td><Checkbox checked={row.autoDiscoveryExternalGateway2fa} label="" onChange={(event) => updateClientConfigRow(row.key, { autoDiscoveryExternalGateway2fa: event.target.checked })} /></td>
                        <td><Checkbox checked={row.manualOnlyGateway2fa} label="" onChange={(event) => updateClientConfigRow(row.key, { manualOnlyGateway2fa: event.target.checked })} /></td>
                        <td><MultiSelect value={row.sourceUser.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(values) => updateClientConfigRow(row.key, { sourceUser: values.join(', ') })} options={[]} allowCustom exclusiveAny placeholder="any" ariaLabel={isEnglish ? `Source user ${index + 1}` : `源用户 ${index + 1}`} /></td>
                        <td><TextInput value={row.certificateProfile} spellCheck={false} aria-label={isEnglish ? `Certificate profile ${index + 1}` : `证书配置文件 ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { certificateProfile: event.target.value })} /></td>
                        <td><SelectInput value={row.machineAccountWithSerial} aria-label={isEnglish ? `Machine account with serial ${index + 1}` : `按序列号检查机器账户 ${index + 1}`} onChange={(event) => updateClientConfigRow(row.key, { machineAccountWithSerial: event.target.value as PortalClientConfigRow['machineAccountWithSerial'] })}>
                          <option value="">{isEnglish ? 'None' : '无'}</option>
                          <option value="no">{isEnglish ? 'No' : '否'}</option>
                          <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
                        </SelectInput></td>
                        <td><div className="row-actions"><Button variant="secondary" size="sm" onClick={() => { setAgentUiKey((current) => (current === row.key ? null : row.key)); setGatewaysKey(null); setAuthKey(null); setCustomChecksKey(null); setHipCollectionKey(null); setAppConfigKey(null) }}>{isEnglish ? 'Agent UI' : 'Agent 界面'}</Button><Button variant="secondary" size="sm" onClick={() => { setAuthKey((current) => (current === row.key ? null : row.key)); setGatewaysKey(null); setAgentUiKey(null); setCustomChecksKey(null); setHipCollectionKey(null); setAppConfigKey(null) }}>{isEnglish ? 'Auth Override' : '认证覆盖'}</Button><Button variant="secondary" size="sm" onClick={() => { setGatewaysKey((current) => (current === row.key ? null : row.key)); setAuthKey(null); setAgentUiKey(null); setCustomChecksKey(null); setHipCollectionKey(null); setAppConfigKey(null) }}>{isEnglish ? 'Gateways' : '网关'}</Button><Button variant="secondary" size="sm" onClick={() => { setCustomChecksKey((current) => (current === row.key ? null : row.key)); setGatewaysKey(null); setAuthKey(null); setAgentUiKey(null); setHipCollectionKey(null); setAppConfigKey(null) }}>{isEnglish ? 'Custom Checks' : '自定义检查'}</Button><Button variant="secondary" size="sm" onClick={() => { setHipCollectionKey((current) => (current === row.key ? null : row.key)); setGatewaysKey(null); setAuthKey(null); setAgentUiKey(null); setCustomChecksKey(null); setAppConfigKey(null) }}>{isEnglish ? 'HIP Collection' : 'HIP 数据收集'}</Button><Button variant="secondary" size="sm" onClick={() => { setAppConfigKey((current) => (current === row.key ? null : row.key)); setGatewaysKey(null); setAuthKey(null); setAgentUiKey(null); setCustomChecksKey(null); setHipCollectionKey(null) }}>{isEnglish ? 'GP App Config' : 'GP 应用配置'}</Button><IconButton label={isEnglish ? 'Remove client configuration' : '移除客户端配置'} tone="danger" onClick={() => removeClientConfigRow(row.key)}><Trash2 size={14} /></IconButton></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
              {gatewaysRow ? (
                <GpClientConfigGateways
                  internalGateways={gatewaysRow.internalGateways}
                  externalGateways={gatewaysRow.externalGateways}
                  externalCutoffTime={gatewaysRow.externalCutoffTime}
                  isEnglish={isEnglish}
                  onChange={(patch) => updateClientConfigRow(gatewaysRow.key, patch)}
                  onClose={() => setGatewaysKey(null)}
                />
              ) : null}
              {authRow ? (
                <GpClientConfigAuthOverride
                  authOverrideGenerateCookie={authRow.authOverrideGenerateCookie}
                  authOverrideAcceptCookie={authRow.authOverrideAcceptCookie}
                  authOverrideLifetimeUnit={authRow.authOverrideLifetimeUnit}
                  authOverrideLifetimeValue={authRow.authOverrideLifetimeValue}
                  authOverrideCert={authRow.authOverrideCert}
                  isEnglish={isEnglish}
                  onChange={(patch) => updateClientConfigRow(authRow.key, patch)}
                  onClose={() => setAuthKey(null)}
                />
              ) : null}
              {agentUiRow ? (
                <GpClientConfigAgentUi
                  agentUiPasscodeSet={agentUiRow.agentUiPasscodeSet}
                  agentUiPasscode={agentUiRow.agentUiPasscode}
                  agentUiPasscodeClear={agentUiRow.agentUiPasscodeClear}
                  agentUiUninstallPasswordSet={agentUiRow.agentUiUninstallPasswordSet}
                  agentUiUninstallPassword={agentUiRow.agentUiUninstallPassword}
                  agentUiUninstallPasswordClear={agentUiRow.agentUiUninstallPasswordClear}
                  agentUiOverrideTimeout={agentUiRow.agentUiOverrideTimeout}
                  agentUiMaxOverrides={agentUiRow.agentUiMaxOverrides}
                  agentUiWelcomePage={agentUiRow.agentUiWelcomePage}
                  welcomePageOptions={welcomePages}
                  isEnglish={isEnglish}
                  onChange={(patch) => updateClientConfigRow(agentUiRow.key, patch)}
                  onClose={() => setAgentUiKey(null)}
                />
              ) : null}
              {customChecksRow ? (
                <GpClientConfigCustomChecks
                  customRegistryKeys={customChecksRow.customRegistryKeys}
                  customPlists={customChecksRow.customPlists}
                  isEnglish={isEnglish}
                  onChange={(patch) => updateClientConfigRow(customChecksRow.key, patch)}
                  onClose={() => setCustomChecksKey(null)}
                />
              ) : null}
              {hipCollectionRow ? (
                <GpClientConfigHipCollection
                  hipCollectData={hipCollectionRow.hipCollectData}
                  hipMaxWaitTime={hipCollectionRow.hipMaxWaitTime}
                  hipCertProfile={hipCollectionRow.hipCertProfile}
                  hipWinRegistryKeys={hipCollectionRow.hipWinRegistryKeys}
                  hipMacPlists={hipCollectionRow.hipMacPlists}
                  hipWinProcesses={hipCollectionRow.hipWinProcesses}
                  hipMacProcesses={hipCollectionRow.hipMacProcesses}
                  hipLinuxProcesses={hipCollectionRow.hipLinuxProcesses}
                  hipExclusionCategories={hipCollectionRow.hipExclusionCategories}
                  isEnglish={isEnglish}
                  onChange={(patch) => updateClientConfigRow(hipCollectionRow.key, patch)}
                  onClose={() => setHipCollectionKey(null)}
                />
              ) : null}
              {appConfigRow ? (
                <GpClientConfigAppConfig
                  gpAppConfigs={appConfigRow.gpAppConfigs}
                  isEnglish={isEnglish}
                  onChange={(patch) => updateClientConfigRow(appConfigRow.key, patch)}
                  onClose={() => setAppConfigKey(null)}
                />
              ) : null}
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'GlobalProtect Satellite' : 'GlobalProtect 卫星'}</h3>
                  <p>{isEnglish ? 'Optional. Configure trusted root CAs and client certificate issuance for GlobalProtect satellite devices. Satellite device configurations not shown here are preserved.' : '可选。为 GlobalProtect 卫星设备配置受信任根 CA 与客户端证书签发；未展示的卫星设备配置会原样保留。'}</p>
                </div>
              </div>
              <div className="gp-local-grid">
                <Field label={isEnglish ? 'Trusted Root CAs' : '受信任根 CA'} hint={isEnglish ? 'Select CA certificates trusted by satellite devices.' : '选择卫星设备信任的 CA 证书。'}>
                  <MultiSelect
                    value={editor.satelliteRootCas}
                    onChange={(satelliteRootCas) => updateEditor({ satelliteRootCas })}
                    options={certificates}
                    allowCustom={false}
                    exclusiveAny={false}
                    placeholder={isEnglish ? 'Select root CA certificates...' : '选择根 CA 证书...'}
                    emptyText={isEnglish ? 'No certificates are available.' : '尚未找到可用证书。'}
                  />
                </Field>
                <Field label={isEnglish ? 'Client Certificate' : '客户端证书'}>
                  <SelectInput value={editor.satelliteClientCertMode} aria-label={isEnglish ? 'Satellite client certificate mode' : '卫星客户端证书方式'} onChange={(event) => updateEditor({ satelliteClientCertMode: event.target.value === 'scep' ? 'scep' : 'local' })}>
                    <option value="local">{isEnglish ? 'Local Certificate' : '本地证书'}</option>
                    <option value="scep">{isEnglish ? 'SCEP' : 'SCEP'}</option>
                  </SelectInput>
                </Field>
              </div>
              {editor.satelliteClientCertMode === 'local' ? (
                <div className="gp-local-grid">
                  <Field label={isEnglish ? 'Issuing Certificate' : '签发证书'} hint={isEnglish ? 'Optional CA certificate used to issue satellite certificates.' : '可选：用于签发卫星证书的 CA 证书。'}>
                    <SelectInput value={editor.satelliteIssuingCert} aria-label={isEnglish ? 'Satellite issuing certificate' : '卫星签发证书'} onChange={(event) => updateEditor({ satelliteIssuingCert: event.target.value })}>
                      <option value="">{isEnglish ? 'Not set (optional)' : '未设置（可选）'}</option>
                      {certificates.map((name) => <option key={name} value={name}>{name}</option>)}
                      {editor.satelliteIssuingCert && !certificates.includes(editor.satelliteIssuingCert) ? <option value={editor.satelliteIssuingCert}>{editor.satelliteIssuingCert}</option> : null}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'OCSP Responder' : 'OCSP 响应器'} hint={isEnglish ? 'Optional OCSP responder name.' : '可选的 OCSP 响应器名称。'}>
                    <TextInput value={editor.satelliteOcspResponder} spellCheck={false} aria-label={isEnglish ? 'Satellite OCSP responder' : '卫星 OCSP 响应器'} onChange={(event) => updateEditor({ satelliteOcspResponder: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Validity Period (Days)' : '证书有效期（天）'} hint={isEnglish ? '7–365; blank uses default 7.' : '7–365；留空使用默认 7 天。'}>
                    <TextInput value={editor.satelliteCertLifetime} spellCheck={false} aria-label={isEnglish ? 'Satellite certificate validity' : '卫星证书有效期'} placeholder="7" onChange={(event) => updateEditor({ satelliteCertLifetime: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Renewal Period (Days)' : '续订周期（天）'} hint={isEnglish ? '3–30; blank uses default 3.' : '3–30；留空使用默认 3 天。'}>
                    <TextInput value={editor.satelliteCertRenewal} spellCheck={false} aria-label={isEnglish ? 'Satellite certificate renewal' : '卫星证书续订周期'} placeholder="3" onChange={(event) => updateEditor({ satelliteCertRenewal: event.target.value })} />
                  </Field>
                </div>
              ) : (
                <div className="gp-local-grid">
                  <Field label={isEnglish ? 'SCEP URL' : 'SCEP 地址'} hint={isEnglish ? 'SCEP server used to enroll satellite certificates.' : '用于注册卫星证书的 SCEP 服务器。'}>
                    <TextInput value={editor.satelliteScep} spellCheck={false} aria-label={isEnglish ? 'Satellite SCEP URL' : '卫星 SCEP 地址'} onChange={(event) => updateEditor({ satelliteScep: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Renewal Period (Days)' : '续订周期（天）'} hint={isEnglish ? '3–30; blank uses default 3.' : '3–30；留空使用默认 3 天。'}>
                    <TextInput value={editor.satelliteScepRenewal} spellCheck={false} aria-label={isEnglish ? 'Satellite SCEP renewal' : '卫星 SCEP 续订周期'} placeholder="3" onChange={(event) => updateEditor({ satelliteScepRenewal: event.target.value })} />
                  </Field>
                </div>
              )}
              <div className="gp-agent-root-head">
                <span>{isEnglish ? 'Satellite Configurations' : '卫星配置'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addSatelliteConfig}>{isEnglish ? 'Add Satellite Configuration' : '添加卫星配置'}</Button>
              </div>
              {editor.satelliteConfigs.length === 0 ? (
                <div className="gp-agent-root-empty">{isEnglish ? 'No satellite configurations. Add one to assign gateways to satellite devices.' : '尚未配置卫星配置；添加后可向卫星设备分配网关。'}</div>
              ) : editor.satelliteConfigs.map((config, configIndex) => (
                <div className="gp-sat-config" key={config.key}>
                  <div className="gp-sat-config-head">
                    <strong>{isEnglish ? `Configuration ${configIndex + 1}` : `配置 ${configIndex + 1}`}</strong>
                    <IconButton label={isEnglish ? 'Remove satellite configuration' : '移除卫星配置'} tone="danger" onClick={() => removeSatelliteConfig(config.key)}><Trash2 size={14} /></IconButton>
                  </div>
                  <div className="gp-local-grid">
                    <Field label={isEnglish ? 'Name' : '名称'}>
                      <TextInput value={config.name} spellCheck={false} aria-label={isEnglish ? `Satellite configuration name ${configIndex + 1}` : `卫星配置名称 ${configIndex + 1}`} onChange={(event) => updateSatelliteConfig(config.key, { name: event.target.value })} />
                    </Field>
                    <Field label={isEnglish ? 'Refresh Interval (Hours)' : '刷新间隔（小时）'} hint={isEnglish ? '1–48; default 24.' : '1–48；默认 24。'}>
                      <TextInput value={config.refreshInterval} spellCheck={false} aria-label={isEnglish ? `Satellite configuration refresh interval ${configIndex + 1}` : `卫星配置刷新间隔 ${configIndex + 1}`} placeholder="24" onChange={(event) => updateSatelliteConfig(config.key, { refreshInterval: event.target.value })} />
                    </Field>
                    <Field label={isEnglish ? 'Source Users' : '源用户'} hint={isEnglish ? 'Optional; comma-separated users or groups. Leave blank for any.' : '可选；以逗号分隔的用户或用户组，留空表示 any。'}>
                      <MultiSelect value={config.sourceUsers.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(values) => updateSatelliteConfig(config.key, { sourceUsers: values.join(', ') })} options={[]} allowCustom exclusiveAny placeholder={isEnglish ? 'any, user1, ...' : 'any, user1, ...'} ariaLabel={isEnglish ? `Satellite configuration source users ${configIndex + 1}` : `卫星配置源用户 ${configIndex + 1}`} />
                    </Field>
                    <Field label={isEnglish ? 'Device Serial Numbers' : '设备序列号'} hint={isEnglish ? 'Optional; comma-separated uppercase hexadecimal serial numbers.' : '可选；以逗号分隔的大写十六进制序列号。'}>
                      <MultiSelect value={config.devices.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(values) => updateSatelliteConfig(config.key, { devices: values.join(', ') })} options={[]} allowCustom placeholder={isEnglish ? 'Uppercase hex serial numbers' : '大写十六进制序列号'} ariaLabel={isEnglish ? `Satellite configuration devices ${configIndex + 1}` : `卫星配置设备序列号 ${configIndex + 1}`} />
                    </Field>
                  </div>
                  <div className="gp-agent-root-head">
                    <span>{isEnglish ? 'Gateways' : '网关'}</span>
                    <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={() => addSatelliteGateway(config.key)}>{isEnglish ? 'Add Satellite Gateway' : '添加卫星网关'}</Button>
                  </div>
                  {config.gateways.length === 0 ? (
                    <div className="gp-agent-root-empty">{isEnglish ? 'No gateways for this satellite configuration.' : '此卫星配置尚未添加网关。'}</div>
                  ) : (
                    <table className="gp-agent-root-table">
                      <thead>
                        <tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Type' : '类型'}</th><th>{isEnglish ? 'Address' : '地址'}</th><th>{isEnglish ? 'Priority' : '优先级'}</th><th>{isEnglish ? 'IPv6 Preferred' : 'IPv6 优先'}</th><th /></tr>
                      </thead>
                      <tbody>
                        {config.gateways.map((gateway, gatewayIndex) => (
                          <tr key={gateway.key}>
                            <td><TextInput value={gateway.name} spellCheck={false} aria-label={isEnglish ? `Satellite gateway name ${configIndex + 1}-${gatewayIndex + 1}` : `卫星网关名称 ${configIndex + 1}-${gatewayIndex + 1}`} onChange={(event) => updateSatelliteGateway(config.key, gateway.key, { name: event.target.value })} /></td>
                            <td>
                              <SelectInput value={gateway.type} aria-label={isEnglish ? `Satellite gateway type ${configIndex + 1}-${gatewayIndex + 1}` : `卫星网关类型 ${configIndex + 1}-${gatewayIndex + 1}`} onChange={(event) => updateSatelliteGateway(config.key, gateway.key, { type: event.target.value as SatelliteGatewayRow['type'] })}>
                                <option value="fqdn">FQDN</option>
                                <option value="ipv4">IPv4</option>
                                <option value="ipv6">IPv6</option>
                              </SelectInput>
                            </td>
                            <td><TextInput value={gateway.address} spellCheck={false} aria-label={isEnglish ? `Satellite gateway address ${configIndex + 1}-${gatewayIndex + 1}` : `卫星网关地址 ${configIndex + 1}-${gatewayIndex + 1}`} onChange={(event) => updateSatelliteGateway(config.key, gateway.key, { address: event.target.value })} /></td>
                            <td><TextInput value={gateway.priority} spellCheck={false} aria-label={isEnglish ? `Satellite gateway priority ${configIndex + 1}-${gatewayIndex + 1}` : `卫星网关优先级 ${configIndex + 1}-${gatewayIndex + 1}`} placeholder="1" onChange={(event) => updateSatelliteGateway(config.key, gateway.key, { priority: event.target.value })} /></td>
                            <td><Checkbox checked={gateway.ipv6Preferred} label={isEnglish ? 'IPv6 Preferred' : 'IPv6 优先'} onChange={(event) => updateSatelliteGateway(config.key, gateway.key, { ipv6Preferred: event.target.checked })} /></td>
                            <td><IconButton label={isEnglish ? 'Remove satellite gateway' : '移除卫星网关'} tone="danger" onClick={() => removeSatelliteGateway(config.key, gateway.key)}><Trash2 size={14} /></IconButton></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Portal Pages & TLS Logging' : '门户页面与 TLS 日志'}</h3>
                  <p>{isEnglish ? 'Select factory-default or an existing custom response page for portal pages and choose which TLS handshakes are logged.' : '为门户页面选择 factory-default 或已有自定义响应页面，并选择记录哪些 TLS 握手日志。'}</p>
                </div>
              </div>
              <div className="gp-page-grid">
                <Field label={isEnglish ? 'Custom Login Page' : '自定义登录页面'} hint={isEnglish ? 'Select factory-default or an existing custom response page.' : '选择 factory-default 或已存在的自定义响应页面。'}>
                  <SelectInput value={editor.customLoginPage} aria-label={isEnglish ? 'Custom login page' : '自定义登录页面'} onChange={(event) => updateEditor({ customLoginPage: event.target.value })}>
                    <option value="">factory-default</option>
                    {editor.customLoginPage && editor.customLoginPage !== 'factory-default' ? <option value={editor.customLoginPage}>{editor.customLoginPage}</option> : null}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Custom Home Page' : '自定义主页'} hint={isEnglish ? 'Select factory-default or an existing custom response page.' : '选择 factory-default 或已存在的自定义响应页面。'}>
                  <SelectInput value={editor.customHomePage} aria-label={isEnglish ? 'Custom home page' : '自定义主页'} onChange={(event) => updateEditor({ customHomePage: event.target.value })}>
                    <option value="">factory-default</option>
                    {editor.customHomePage && editor.customHomePage !== 'factory-default' ? <option value={editor.customHomePage}>{editor.customHomePage}</option> : null}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Custom Help Page' : '自定义帮助页面'} hint={isEnglish ? 'Optional; select factory-default or an existing custom response page.' : '可选；选择 factory-default 或已存在的自定义响应页面。'}>
                  <SelectInput value={editor.customHelpPage} aria-label={isEnglish ? 'Custom help page' : '自定义帮助页面'} onChange={(event) => updateEditor({ customHelpPage: event.target.value })}>
                    <option value="">factory-default</option>
                    {editor.customHelpPage && editor.customHelpPage !== 'factory-default' ? <option value={editor.customHelpPage}>{editor.customHelpPage}</option> : null}
                  </SelectInput>
                </Field>
              </div>
              <div className="gp-log-checks">
                <Checkbox checked={editor.logSuccess} label={isEnglish ? 'Log Successful TLS Handshakes' : '记录成功 TLS 握手'} onChange={(event) => updateEditor({ logSuccess: event.target.checked })} />
                <Checkbox checked={editor.logFail} label={isEnglish ? 'Log Unsuccessful TLS Handshakes' : '记录失败 TLS 握手'} onChange={(event) => updateEditor({ logFail: event.target.checked })} />
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="gp-editor-note">
              {isEnglish ? 'Advanced portal sections such as client configurations and authentication overrides are preserved when editing. Clientless VPN and satellite fields not shown here are preserved as well.' : '编辑已有门户时，客户端配置与认证覆盖等高级内容会原样保留；未展示的无客户端 VPN 与卫星高级字段也会保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
