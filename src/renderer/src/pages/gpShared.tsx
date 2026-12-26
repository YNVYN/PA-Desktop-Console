import type { JSX } from 'react'
import { KeyRound, Plus, Trash2 } from 'lucide-react'
import type { XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement
} from '../lib/configSchema'
import {
  Button,
  Checkbox,
  Field,
  IconButton,
  MultiSelect,
  Notice,
  SelectInput,
  TextInput
} from '../components/ui'
import { applyGpAuthOverride, DEFAULT_GP_AUTH_OVERRIDE, readGpAuthOverride, type GpAuthOverrideValues } from '../lib/gpAuthOverride'
import './gpShared.css'

export const GP_OS_OPTIONS = ['Any', 'Windows', 'macOS', 'Linux', 'Android', 'iOS', 'Chrome OS']

export interface GpClientAuthRow {
  originalName: string
  name: string
  os: string
  authProfile: string
  autoRetrievePasscode: boolean
  useDefaultBrowser: boolean
  credentialOrCert: 'no' | 'yes'
  usernameLabel?: string
  passwordLabel?: string
  authMessage?: string
  entry: XmlElement | null
}

export interface GpClientConfigRegistryValueRow {
  key: string
  name: string
  valueData: string
  negate: boolean
  original?: XmlElement
}

export interface GpClientConfigRegistryKeyRow {
  key: string
  name: string
  defaultValueData: string
  negate: boolean
  values: GpClientConfigRegistryValueRow[]
  original?: XmlElement
}

export interface GpClientConfigPlistKeyRow {
  key: string
  name: string
  value: string
  negate: boolean
  original?: XmlElement
}

export interface GpClientConfigPlistRow {
  key: string
  name: string
  negate: boolean
  keys: GpClientConfigPlistKeyRow[]
  original?: XmlElement
}

export interface GpClientConfigAppConfigRow {
  key: string
  name: string
  values: string
  original?: XmlElement
}

export interface GpClientConfigHipExclusionVendorRow {
  key: string
  name: string
  products: string
  original?: XmlElement
}

export interface GpClientConfigHipExclusionCategoryRow {
  key: string
  name: string
  vendors: GpClientConfigHipExclusionVendorRow[]
  original?: XmlElement
}

export interface GpClientConfigHipRegistryKeyRow {
  key: string
  name: string
  values: string
  original?: XmlElement
}

export interface GpClientConfigHipPlistRow {
  key: string
  name: string
  keys: string
  original?: XmlElement
}

export interface GpClientConfigGatewayRow {
  key: string
  name: string
  addressType: 'fqdn' | 'ipv4' | 'ipv6'
  address: string
  sourceIps: string
  original?: XmlElement
}

export interface GpTunnelConfigRow {
  originalName: string
  name: string
  sourceUser: string
  os: string
  dnsServer: string
  dnsSuffix: string
  ipPool: string
  noDirectAccess: boolean
  sourceRegion: string
  sourceIpAddress: string
  retrieveFramedIpAddress: boolean
  authenticationServerIpPool: string
  splitAccessRoute: string
  splitExcludeAccessRoute: string
  splitIncludeApplications: string
  splitExcludeApplications: string
  splitIncludeDomains: string
  splitExcludeDomains: string
  authOverride: GpAuthOverrideValues
  entry: XmlElement | null
}

export function gpChild(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

export function gpRemoveChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

export function gpSetText(parent: XmlElement, tag: string, value: string): void {
  gpRemoveChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

export function gpSetBool(parent: XmlElement, tag: string, value: boolean): void {
  gpSetText(parent, tag, value ? 'yes' : 'no')
}

export function gpReadText(parent: XmlElement | null | undefined, tag: string): string {
  return gpChild(parent, tag)?.text?.trim() ?? ''
}

export function gpReadBool(parent: XmlElement | null | undefined, tag: string, fallback = false): boolean {
  const value = gpReadText(parent, tag)
  if (value === 'yes') return true
  if (value === 'no') return false
  return fallback
}

export function gpSplitList(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function gpJoinMembers(parent: XmlElement | null | undefined, tag: string): string {
  const node = parent ? gpChild(parent, tag) : null
  const values: string[] = []
  for (const child of node?.children ?? []) {
    if (child.tag === 'member' && child.text?.trim()) values.push(child.text.trim())
    else if (child.text?.trim()) values.push(child.text.trim())
  }
  return values.join(', ')
}

export function gpSetMemberArray(parent: XmlElement, tag: string, values: string[]): void {
  gpRemoveChildren(parent, tag)
  if (values.length === 0) return
  const node = emptyElement(tag)
  for (const value of values) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}

export function collectGpInterfaceNames(node: XmlElement | null): string[] {
  if (!node) return []
  const names = new Set<string>()
  for (const container of node.children) {
    if (['ethernet', 'aggregate-ethernet', 'wireless'].includes(container.tag)) {
      for (const child of container.children) {
        if (child.tag === 'entry' && child.attributes.name) names.add(child.attributes.name)
      }
    } else if (['loopback', 'vlan', 'tunnel'].includes(container.tag)) {
      const units = gpChild(container, 'units')
      for (const child of units?.children ?? []) {
        if (child.tag === 'entry' && child.attributes.name) names.add(child.attributes.name)
      }
    }
  }
  return [...names].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

export function collectGpInterfaceAddresses(node: XmlElement | null): string[] {
  const addresses = new Set<string>()
  const walk = (current: XmlElement): void => {
    if (current.tag === 'ip') {
      for (const entry of current.children) {
        if (entry.tag === 'entry' && entry.attributes.name) addresses.add(entry.attributes.name)
      }
    }
    for (const child of current.children) walk(child)
  }
  if (node) walk(node)
  return [...addresses].filter((address) => address.includes('/')).sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

export function collectTunnelNames(node: XmlElement | null): string[] {
  return (node?.children ?? [])
    .filter((child) => child.tag === 'entry' && child.attributes.name)
    .map((child) => child.attributes.name)
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

export function gpEntryNames(node: XmlElement | null): string[] {
  return (node?.children ?? [])
    .filter((child) => child.tag === 'entry' && child.attributes.name)
    .map((child) => child.attributes.name)
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

export function readGpClientAuthRows(container: XmlElement | null): GpClientAuthRow[] {
  const listNode = container ? gpChild(container, 'client-auth') : null
  return (listNode?.children ?? [])
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((entry) => ({
      originalName: entry.attributes.name ?? '',
      name: entry.attributes.name ?? '',
      os: gpReadText(entry, 'os') || 'Any',
      authProfile: gpReadText(entry, 'authentication-profile'),
      autoRetrievePasscode: gpReadBool(entry, 'auto-retrieve-passcode'),
      useDefaultBrowser: gpReadBool(entry, 'use-default-browser'),
      credentialOrCert: gpReadText(entry, 'user-credential-or-client-cert-required') === 'yes' ? 'yes' : 'no',
      usernameLabel: gpReadText(entry, 'username-label'),
      passwordLabel: gpReadText(entry, 'password-label'),
      authMessage: gpReadText(entry, 'authentication-message'),
      entry: cloneElement(entry)
    }))
}

export function buildGpClientAuthNode(rows: GpClientAuthRow[], existingNode: XmlElement | null, includeUseDefaultBrowser = true): XmlElement {
  const node = existingNode ? cloneElement(existingNode) : emptyElement('client-auth')
  node.children = []
  for (const row of rows) {
    const entry = row.entry ? cloneElement(row.entry) : emptyElement('entry')
    entry.attributes.name = row.name.trim()
    gpSetText(entry, 'os', row.os || 'Any')
    gpSetText(entry, 'authentication-profile', row.authProfile.trim())
    gpSetBool(entry, 'auto-retrieve-passcode', row.autoRetrievePasscode)
    if (includeUseDefaultBrowser) gpSetBool(entry, 'use-default-browser', row.useDefaultBrowser)
    else gpRemoveChildren(entry, 'use-default-browser')
    gpSetText(entry, 'user-credential-or-client-cert-required', row.credentialOrCert)
    gpSetText(entry, 'username-label', (row.usernameLabel ?? '').trim())
    gpSetText(entry, 'password-label', (row.passwordLabel ?? '').trim())
    gpSetText(entry, 'authentication-message', (row.authMessage ?? '').trim())
    node.children.push(entry)
  }
  return node
}

function readGpSplitDomains(split: XmlElement | null, containerTag: string): string {
  const container = gpChild(split, containerTag)
  const list = gpChild(container, 'list')
  return (list?.children ?? [])
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((child) => child.attributes.name ?? '')
    .filter(Boolean)
    .join(', ')
}

function setGpSplitDomains(split: XmlElement, containerTag: string, value: string): void {
  const existingContainer = gpChild(split, containerTag)
  const container = existingContainer ? cloneElement(existingContainer) : emptyElement(containerTag)
  const existingList = gpChild(container, 'list')
  const existingEntries = (existingList?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
  const list = emptyElement('list')
  for (const name of gpSplitList(value)) {
    const existingEntry = existingEntries.find((entry) => entry.attributes.name === name)
    list.children.push(existingEntry ? cloneElement(existingEntry) : emptyElement('entry', { name }))
  }
  gpRemoveChildren(container, 'list')
  if (list.children.length > 0) container.children.push(list)
  gpRemoveChildren(split, containerTag)
  if (container.children.length > 0) split.children.push(container)
}

export function readGpTunnelConfigRows(gateway: XmlElement | null): GpTunnelConfigRow[] {
  const listNode = gateway ? gpChild(gateway, 'remote-user-tunnel-configs') : null
  return (listNode?.children ?? [])
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((entry) => {
      const sourceAddress = gpChild(entry, 'source-address')
      const split = gpChild(entry, 'split-tunneling')
      return {
      originalName: entry.attributes.name ?? '',
      name: entry.attributes.name ?? '',
      sourceUser: gpJoinMembers(entry, 'source-user'),
      os: gpJoinMembers(entry, 'os') || 'Any',
      dnsServer: gpJoinMembers(entry, 'dns-server'),
      dnsSuffix: gpJoinMembers(entry, 'dns-suffix'),
      ipPool: gpJoinMembers(entry, 'ip-pool'),
      noDirectAccess: gpReadBool(entry, 'no-direct-access-to-local-network'),
      sourceRegion: gpJoinMembers(sourceAddress, 'region'),
      sourceIpAddress: gpJoinMembers(sourceAddress, 'ip-address'),
      retrieveFramedIpAddress: gpReadBool(entry, 'retrieve-framed-ip-address'),
      authenticationServerIpPool: gpJoinMembers(entry, 'authentication-server-ip-pool'),
      splitAccessRoute: gpJoinMembers(split, 'access-route'),
      splitExcludeAccessRoute: gpJoinMembers(split, 'exclude-access-route'),
      splitIncludeApplications: gpJoinMembers(split, 'include-applications'),
      splitExcludeApplications: gpJoinMembers(split, 'exclude-applications'),
      splitIncludeDomains: readGpSplitDomains(split, 'include-domains'),
      splitExcludeDomains: readGpSplitDomains(split, 'exclude-domains'),
      authOverride: readGpAuthOverride(entry),
      entry: cloneElement(entry)
      }
    })
}

export function buildGpTunnelConfigsNode(rows: GpTunnelConfigRow[], existingNode: XmlElement | null): XmlElement {
  const node = existingNode ? cloneElement(existingNode) : emptyElement('remote-user-tunnel-configs')
  node.children = []
  for (const row of rows) {
    const entry = row.entry ? cloneElement(row.entry) : emptyElement('entry')
    entry.attributes.name = row.name.trim()
    gpSetMemberArray(entry, 'source-user', gpSplitList(row.sourceUser))
    gpSetMemberArray(entry, 'os', gpSplitList(row.os))
    gpSetMemberArray(entry, 'dns-server', gpSplitList(row.dnsServer))
    gpSetMemberArray(entry, 'dns-suffix', gpSplitList(row.dnsSuffix))
    gpSetMemberArray(entry, 'ip-pool', gpSplitList(row.ipPool))
    gpSetBool(entry, 'no-direct-access-to-local-network', row.noDirectAccess)
    const existingSource = gpChild(entry, 'source-address')
    const source = existingSource ? cloneElement(existingSource) : emptyElement('source-address')
    gpSetMemberArray(source, 'region', gpSplitList(row.sourceRegion))
    gpSetMemberArray(source, 'ip-address', gpSplitList(row.sourceIpAddress))
    gpRemoveChildren(entry, 'source-address')
    if (source.children.length > 0) entry.children.push(source)
    gpSetBool(entry, 'retrieve-framed-ip-address', row.retrieveFramedIpAddress)
    gpSetMemberArray(entry, 'authentication-server-ip-pool', gpSplitList(row.authenticationServerIpPool))
    const existingSplit = gpChild(entry, 'split-tunneling')
    const split = existingSplit ? cloneElement(existingSplit) : emptyElement('split-tunneling')
    gpSetMemberArray(split, 'access-route', gpSplitList(row.splitAccessRoute))
    gpSetMemberArray(split, 'exclude-access-route', gpSplitList(row.splitExcludeAccessRoute))
    gpSetMemberArray(split, 'include-applications', gpSplitList(row.splitIncludeApplications))
    gpSetMemberArray(split, 'exclude-applications', gpSplitList(row.splitExcludeApplications))
    setGpSplitDomains(split, 'include-domains', row.splitIncludeDomains)
    setGpSplitDomains(split, 'exclude-domains', row.splitExcludeDomains)
    gpRemoveChildren(entry, 'split-tunneling')
    if (split.children.length > 0) entry.children.push(split)
    applyGpAuthOverride(entry, row.authOverride)
    node.children.push(entry)
  }
  return node
}

export function readGpLocalAddress(container: XmlElement | null): { localInterface: string; ipFamily: string; localIp: string } {
  const local = container ? gpChild(container, 'local-address') : null
  const ipNode = gpChild(local, 'ip')
  const ipv4 = gpReadText(ipNode, 'ipv4')
  const ipv6 = gpReadText(ipNode, 'ipv6')
  return {
    localInterface: gpReadText(local, 'interface'),
    ipFamily: gpReadText(local, 'ip-address-family') || 'ipv4',
    localIp: ipv4 || ipv6
  }
}

export function applyGpLocalAddress(
  container: XmlElement,
  existingContainer: XmlElement | null,
  values: { localInterface: string; ipFamily: string; localIp: string }
): void {
  const existingLocal = existingContainer ? gpChild(existingContainer, 'local-address') : null
  const local = existingLocal ? cloneElement(existingLocal) : emptyElement('local-address')
  gpSetText(local, 'ip-address-family', values.ipFamily || 'ipv4')
  gpSetText(local, 'interface', values.localInterface.trim())
  gpRemoveChildren(local, 'ip')
  const localIp = values.localIp.trim()
  if (localIp) {
    gpRemoveChildren(local, 'floating-ip')
    const ip = emptyElement('ip')
    if (localIp.includes(':')) gpSetText(ip, 'ipv6', localIp)
    else gpSetText(ip, 'ipv4', localIp)
    local.children.push(ip)
  }
  gpRemoveChildren(container, 'local-address')
  container.children.push(local)
}

interface OptionRow { value: string; label: string }

export function osOptionsFor(current: string): OptionRow[] {
  const values = [...new Set([...GP_OS_OPTIONS, current].filter(Boolean))]
  return values.map((value) => ({ value, label: value }))
}

interface GpClientAuthEditorProps {
  rows: GpClientAuthRow[]
  onChange: (rows: GpClientAuthRow[]) => void
  authProfiles: string[]
  isEnglish: boolean
  allowUseDefaultBrowser?: boolean
}

export function GpClientAuthEditor({ rows, onChange, authProfiles, isEnglish, allowUseDefaultBrowser = true }: GpClientAuthEditorProps): JSX.Element {
  const addRow = (): void => {
    onChange([
      ...rows,
      {
        originalName: '',
        name: `gp-auth-${rows.length + 1}`,
        os: 'Any',
        authProfile: authProfiles[0] ?? '',
        autoRetrievePasscode: false,
        useDefaultBrowser: false,
        credentialOrCert: 'no',
        entry: null
      }
    ])
  }
  const updateRow = (index: number, patch: Partial<GpClientAuthRow>): void => {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)))
  }
  const removeRow = (index: number): void => {
    onChange(rows.filter((_, rowIndex) => rowIndex !== index))
  }
  return (
    <div className="gp-auth-editor">
      {rows.length === 0 ? (
        <div className="gp-sub-empty">
          <KeyRound size={16} />
          <span>{isEnglish ? 'No client authentication entries yet. Add one and select an authentication profile.' : '尚未配置客户端认证；添加认证条目并选择认证配置文件。'}</span>
        </div>
      ) : (
        rows.map((row, index) => (
          <div className="gp-sub-card" key={`gp-client-auth-${index}`}>
            <div className="gp-sub-head">
              <strong>{isEnglish ? `Authentication Entry ${index + 1}` : `认证配置 ${index + 1}`}</strong>
              <IconButton label={isEnglish ? `Remove authentication entry ${index + 1}` : `移除认证配置 ${index + 1}`} tone="danger" onClick={() => removeRow(index)}>
                <Trash2 size={14} />
              </IconButton>
            </div>
            <div className="gp-auth-grid">
              <Field label={isEnglish ? 'Authentication Name' : '认证名称'} required>
                <TextInput value={row.name} maxLength={31} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'for example GP-Auth' : '例如 GP-Auth'} aria-label={isEnglish ? `Authentication name ${index + 1}` : `认证名称 ${index + 1}`} onChange={(event) => updateRow(index, { name: event.target.value })} />
              </Field>
              <Field label={isEnglish ? 'Client OS' : '客户端系统'}>
                <SelectInput value={row.os} aria-label={isEnglish ? `Authentication OS ${index + 1}` : `客户端系统 ${index + 1}`} onChange={(event) => updateRow(index, { os: event.target.value })}>
                  {osOptionsFor(row.os).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Authentication Profile' : '认证配置文件'} required hint={isEnglish ? 'Profiles are read from Device > Authentication Profile.' : '候选项来自 设备 > 认证配置文件。'}>
                <SelectInput value={row.authProfile} aria-label={isEnglish ? `Authentication profile ${index + 1}` : `认证配置文件 ${index + 1}`} onChange={(event) => updateRow(index, { authProfile: event.target.value })}>
                  <option value="">{isEnglish ? 'Select an authentication profile...' : '请选择认证配置文件...'}</option>
                  {authProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
                  {row.authProfile && !authProfiles.includes(row.authProfile) ? <option value={row.authProfile}>{row.authProfile}</option> : null}
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Credentials or Client Certificate' : '用户凭据或客户端证书'} hint={isEnglish ? 'Allow either user credentials or a client certificate.' : '允许使用用户凭据或客户端证书之一进行认证。'}>
                <SelectInput value={row.credentialOrCert} aria-label={isEnglish ? `Credentials or client certificate ${index + 1}` : `用户凭据或客户端证书 ${index + 1}`} onChange={(event) => updateRow(index, { credentialOrCert: event.target.value as 'no' | 'yes' })}>
                  <option value="no">{isEnglish ? 'No (default)' : '否（默认）'}</option>
                  <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
                </SelectInput>
              </Field>
            </div>
            <div className="gp-sub-checks">
              <Checkbox checked={row.autoRetrievePasscode} label={isEnglish ? 'Auto-retrieve passcode from SoftToken' : '自动从 SoftToken 获取动态口令'} onChange={(event) => updateRow(index, { autoRetrievePasscode: event.target.checked })} />
              {allowUseDefaultBrowser ? (
                <Checkbox checked={row.useDefaultBrowser} label={isEnglish ? 'Use default browser' : '使用默认浏览器'} onChange={(event) => updateRow(index, { useDefaultBrowser: event.target.checked })} />
              ) : null}
            </div>
          </div>
        ))
      )}
      <div className="gp-sub-actions">
        <Button variant="secondary" icon={<Plus size={14} />} onClick={addRow}>
          {isEnglish ? 'Add Authentication Entry' : '添加认证配置'}
        </Button>
      </div>
      {authProfiles.length === 0 ? (
        <Notice tone="warning">
          {isEnglish ? 'No authentication profiles were found. Create one under Device > Authentication Profile first; otherwise leave client authentication empty or enter a profile name after creation.' : '尚未找到认证配置文件；请先在 设备 > 认证配置文件 创建。当前可暂时留空，或创建后再回来选择。'}
        </Notice>
      ) : null}
    </div>
  )
}

export function validateGpTunnelSourceRegions(rows: GpTunnelConfigRow[], regionOptions: string[], isEnglish: boolean): string | null {
  if (regionOptions.length === 0) return null
  for (const row of rows) {
    for (const region of gpSplitList(row.sourceRegion)) {
      if (!regionOptions.includes(region)) {
        return isEnglish ? `Source region “${region}” is not a valid region object.` : `源区域“${region}”不是有效的区域对象。`
      }
    }
  }
  return null
}

interface GpTunnelConfigEditorProps {
  rows: GpTunnelConfigRow[]
  onChange: (rows: GpTunnelConfigRow[]) => void
  isEnglish: boolean
  regionOptions: string[]
}

export function GpTunnelConfigEditor({ rows, onChange, isEnglish, regionOptions }: GpTunnelConfigEditorProps): JSX.Element {
  const addRow = (): void => {
    onChange([
      ...rows,
      {
        originalName: '',
        name: `gp-tunnel-${rows.length + 1}`,
        sourceUser: 'any',
        os: 'Any',
        dnsServer: '',
        dnsSuffix: '',
        ipPool: '',
        noDirectAccess: false,
        sourceRegion: '',
        sourceIpAddress: '',
        retrieveFramedIpAddress: false,
        authenticationServerIpPool: '',
        splitAccessRoute: '',
        splitExcludeAccessRoute: '',
        splitIncludeApplications: '',
        splitExcludeApplications: '',
        splitIncludeDomains: '',
        splitExcludeDomains: '',
        authOverride: { ...DEFAULT_GP_AUTH_OVERRIDE },
        entry: null
      }
    ])
  }
  const updateRow = (index: number, patch: Partial<GpTunnelConfigRow>): void => {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)))
  }
  const removeRow = (index: number): void => {
    onChange(rows.filter((_, rowIndex) => rowIndex !== index))
  }
  return (
    <div className="gp-tunnel-editor">
      {rows.length === 0 ? (
        <div className="gp-sub-empty">
          <span>{isEnglish ? 'No remote user tunnel configurations yet. Add one to define IP pools, DNS and client OS targets.' : '尚未配置远程用户隧道；添加后可设置 IP 地址池、DNS 与客户端系统。'}</span>
        </div>
      ) : (
        rows.map((row, index) => (
          <div className="gp-sub-card" key={`gp-tunnel-${index}`}>
            <div className="gp-sub-head">
              <strong>{isEnglish ? `Remote User Tunnel ${index + 1}` : `远程用户隧道 ${index + 1}`}</strong>
              <IconButton label={isEnglish ? `Remove tunnel config ${index + 1}` : `移除隧道配置 ${index + 1}`} tone="danger" onClick={() => removeRow(index)}>
                <Trash2 size={14} />
              </IconButton>
            </div>
            <div className="gp-tunnel-grid">
              <Field label={isEnglish ? 'Configuration Name' : '配置名称'} required>
                <TextInput value={row.name} maxLength={31} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'for example GP-Users' : '例如 GP-Users'} aria-label={isEnglish ? `Tunnel config name ${index + 1}` : `隧道配置名称 ${index + 1}`} onChange={(event) => updateRow(index, { name: event.target.value })} />
              </Field>
              <Field label={isEnglish ? 'Source User' : '源用户'} hint={isEnglish ? 'Comma-separated users or groups; default any.' : '多个用户或组用逗号分隔；默认 any。'}>
                <MultiSelect value={gpSplitList(row.sourceUser)} onChange={(values) => updateRow(index, { sourceUser: values.join(', ') })} options={[]} allowCustom exclusiveAny placeholder="any" ariaLabel={isEnglish ? `Tunnel config source user ${index + 1}` : `隧道配置源用户 ${index + 1}`} />
              </Field>
              <Field label={isEnglish ? 'Client OS' : '客户端系统'} hint={isEnglish ? 'Comma-separated, for example Any or Windows, macOS.' : '多个用逗号分隔，例如 Any 或 Windows, macOS。'}>
                <MultiSelect value={gpSplitList(row.os)} onChange={(values) => updateRow(index, { os: values.join(', ') })} options={GP_OS_OPTIONS} allowCustom exclusiveAny placeholder="Any" ariaLabel={isEnglish ? `Tunnel config OS ${index + 1}` : `隧道配置客户端系统 ${index + 1}`} />
              </Field>
              <Field label={isEnglish ? 'DNS Servers' : 'DNS 服务器'} hint={isEnglish ? 'Enter IPv4/IPv6 addresses; press Enter after each.' : '输入 IPv4/IPv6 地址，每项按回车。'}>
                <MultiSelect value={gpSplitList(row.dnsServer)} onChange={(values) => updateRow(index, { dnsServer: values.join(', ') })} options={[]} allowCustom exclusiveAny placeholder="8.8.8.8" ariaLabel={isEnglish ? `Tunnel config DNS server ${index + 1}` : `隧道配置 DNS 服务器 ${index + 1}`} />
              </Field>
              <Field label={isEnglish ? 'DNS Suffixes' : 'DNS 后缀'} hint={isEnglish ? 'Enter suffixes; press Enter after each.' : '输入 DNS 后缀，每项按回车。'}>
                <MultiSelect value={gpSplitList(row.dnsSuffix)} onChange={(values) => updateRow(index, { dnsSuffix: values.join(', ') })} options={[]} allowCustom exclusiveAny placeholder="example.com" ariaLabel={isEnglish ? `Tunnel config DNS suffix ${index + 1}` : `隧道配置 DNS 后缀 ${index + 1}`} />
              </Field>
              <Field label={isEnglish ? 'IP Pools' : 'IP 地址池'} hint={isEnglish ? 'Enter CIDRs or ranges; press Enter after each.' : '输入 CIDR 或地址范围，每项按回车。'}>
                <MultiSelect value={gpSplitList(row.ipPool)} onChange={(values) => updateRow(index, { ipPool: values.join(', ') })} options={[]} allowCustom exclusiveAny placeholder="10.20.0.0/24" ariaLabel={isEnglish ? `Tunnel config IP pool ${index + 1}` : `隧道配置 IP 地址池 ${index + 1}`} />
              </Field>
            </div>
            <div className="gp-sub-checks">
              <Checkbox checked={row.noDirectAccess} label={isEnglish ? 'No Direct Access to Local Network' : '禁止直接访问本地网络'} onChange={(event) => updateRow(index, { noDirectAccess: event.target.checked })} />
            </div>
            <div className="gp-sub-section-title">{isEnglish ? 'Authentication Override' : '认证覆盖'}</div>
            <div className="gp-sub-checks">
              <Checkbox checked={row.authOverride.generateCookie} label={isEnglish ? 'Generate Cookie for Authentication Override' : '生成认证覆盖 Cookie'} onChange={(event) => updateRow(index, { authOverride: { ...row.authOverride, generateCookie: event.target.checked } })} />
              <Checkbox checked={row.authOverride.acceptCookie} label={isEnglish ? 'Accept Cookie for Authentication Override' : '接受认证覆盖 Cookie'} onChange={(event) => updateRow(index, { authOverride: { ...row.authOverride, acceptCookie: event.target.checked } })} />
            </div>
            <div className="gp-tunnel-grid">
              <Field label={isEnglish ? 'Cookie Lifetime' : 'Cookie 生命周期'} hint={isEnglish ? 'Days 1-365, hours 1-72, minutes 1-59.' : '天 1-365，小时 1-72，分钟 1-59。'}>
                <TextInput value={row.authOverride.cookieLifetime} disabled={!row.authOverride.acceptCookie} inputMode="numeric" spellCheck={false} placeholder="24" aria-label={isEnglish ? `Cookie lifetime ${index + 1}` : `Cookie 生命周期 ${index + 1}`} onChange={(event) => updateRow(index, { authOverride: { ...row.authOverride, cookieLifetime: event.target.value.replace(/[^\d]/g, '') } })} />
              </Field>
              <Field label={isEnglish ? 'Cookie Lifetime Unit' : 'Cookie 生命周期单位'}>
                <SelectInput value={row.authOverride.cookieLifetimeUnit} disabled={!row.authOverride.acceptCookie} aria-label={isEnglish ? `Cookie lifetime unit ${index + 1}` : `Cookie 生命周期单位 ${index + 1}`} onChange={(event) => updateRow(index, { authOverride: { ...row.authOverride, cookieLifetimeUnit: event.target.value as GpAuthOverrideValues['cookieLifetimeUnit'] } })}>
                  <option value="hours">{isEnglish ? 'Hours' : '小时'}</option>
                  <option value="days">{isEnglish ? 'Days' : '天'}</option>
                  <option value="minutes">{isEnglish ? 'Minutes' : '分钟'}</option>
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Certificate to Encrypt/Decrypt Cookie' : 'Cookie 加解密证书'} hint={isEnglish ? 'Certificate name used for cookie encryption/decryption.' : '用于 Cookie 加解密的证书名称。'}>
                <TextInput value={row.authOverride.certificate} spellCheck={false} aria-label={isEnglish ? `Cookie certificate ${index + 1}` : `Cookie 证书 ${index + 1}`} onChange={(event) => updateRow(index, { authOverride: { ...row.authOverride, certificate: event.target.value } })} />
              </Field>
            </div>
            <div className="gp-sub-section-title">{isEnglish ? 'Source Address' : '源地址'}</div>
            <div className="gp-tunnel-grid">
              <Field label={isEnglish ? 'Regions' : '区域'} hint={isEnglish ? 'Comma-separated regions.' : '多个区域用逗号分隔。'}>
                <MultiSelect value={gpSplitList(row.sourceRegion)} onChange={(values) => updateRow(index, { sourceRegion: values.join(', ') })} options={[...new Set([...regionOptions, ...gpSplitList(row.sourceRegion)])]} allowCustom={false} exclusiveAny={false} placeholder={isEnglish ? 'Select a region...' : '选择区域...'} />
              </Field>
              <Field label={isEnglish ? 'IP Addresses' : 'IP 地址'} hint={isEnglish ? 'Comma-separated IP addresses, CIDRs, or ranges.' : '多个 IP 地址、CIDR 或范围用逗号分隔。'}>
                <MultiSelect value={gpSplitList(row.sourceIpAddress)} onChange={(values) => updateRow(index, { sourceIpAddress: values.join(', ') })} options={[]} allowCustom exclusiveAny={false} placeholder={isEnglish ? '10.20.0.0/24 (press Enter)' : '10.20.0.0/24（按 Enter）'} />
              </Field>
            </div>
            <div className="gp-sub-checks">
              <Checkbox checked={row.retrieveFramedIpAddress} label={isEnglish ? 'Retrieve Framed IP Address' : '获取 Framed IP 地址'} onChange={(event) => updateRow(index, { retrieveFramedIpAddress: event.target.checked })} />
            </div>
            <div className="gp-sub-section-title">{isEnglish ? 'Authentication Server IP Pool' : '认证服务器 IP 地址池'}</div>
            <div className="gp-tunnel-grid">
              <Field label={isEnglish ? 'IP Pools' : 'IP 地址池'} hint={isEnglish ? 'Comma-separated CIDRs or ranges.' : '多个 CIDR 或范围用逗号分隔。'}>
                <TextInput value={row.authenticationServerIpPool} spellCheck={false} placeholder="10.30.0.0/24" aria-label={isEnglish ? `Authentication server IP pool ${index + 1}` : `认证服务器 IP 地址池 ${index + 1}`} onChange={(event) => updateRow(index, { authenticationServerIpPool: event.target.value })} />
              </Field>
            </div>
            <div className="gp-sub-section-title">{isEnglish ? 'Split Tunneling' : '拆分隧道'}</div>
            <div className="gp-tunnel-grid">
              <Field label={isEnglish ? 'Access Route' : '访问路由'} hint={isEnglish ? 'Subnets that GlobalProtect clients access through the tunnel.' : 'GlobalProtect 客户端通过隧道访问的子网。'}>
                <TextInput value={row.splitAccessRoute} spellCheck={false} placeholder="10.20.0.0/24" aria-label={isEnglish ? `Split tunneling access route ${index + 1}` : `拆分隧道访问路由 ${index + 1}`} onChange={(event) => updateRow(index, { splitAccessRoute: event.target.value })} />
              </Field>
              <Field label={isEnglish ? 'Exclude Access Route' : '排除访问路由'} hint={isEnglish ? 'Subnets that GlobalProtect clients do not send through the tunnel.' : 'GlobalProtect 客户端不通过隧道发送的子网。'}>
                <TextInput value={row.splitExcludeAccessRoute} spellCheck={false} placeholder="10.21.0.0/24" aria-label={isEnglish ? `Split tunneling exclude route ${index + 1}` : `拆分隧道排除路由 ${index + 1}`} onChange={(event) => updateRow(index, { splitExcludeAccessRoute: event.target.value })} />
              </Field>
            </div>
            <div className="gp-sub-section-title">{isEnglish ? 'Split Tunneling Applications and Domains' : '拆分隧道应用与域名'}</div>
            <div className="gp-tunnel-grid">
              <Field label={isEnglish ? 'Include Applications' : '包含应用'} hint={isEnglish ? 'Comma-separated applications sent through the tunnel.' : '通过隧道发送的应用，用逗号分隔。'}>
                <TextInput value={row.splitIncludeApplications} spellCheck={false} aria-label={isEnglish ? `Split tunneling include applications ${index + 1}` : `拆分隧道包含应用 ${index + 1}`} onChange={(event) => updateRow(index, { splitIncludeApplications: event.target.value })} />
              </Field>
              <Field label={isEnglish ? 'Exclude Applications' : '排除应用'} hint={isEnglish ? 'Comma-separated applications sent outside the tunnel.' : '不通过隧道发送的应用，用逗号分隔。'}>
                <TextInput value={row.splitExcludeApplications} spellCheck={false} aria-label={isEnglish ? `Split tunneling exclude applications ${index + 1}` : `拆分隧道排除应用 ${index + 1}`} onChange={(event) => updateRow(index, { splitExcludeApplications: event.target.value })} />
              </Field>
              <Field label={isEnglish ? 'Include Domains' : '包含域名'} hint={isEnglish ? 'Comma-separated domains sent through the tunnel.' : '通过隧道发送的域名，用逗号分隔。'}>
                <TextInput value={row.splitIncludeDomains} spellCheck={false} placeholder="*.example.com" aria-label={isEnglish ? `Split tunneling include domains ${index + 1}` : `拆分隧道包含域名 ${index + 1}`} onChange={(event) => updateRow(index, { splitIncludeDomains: event.target.value })} />
              </Field>
              <Field label={isEnglish ? 'Exclude Domains' : '排除域名'} hint={isEnglish ? 'Comma-separated domains sent outside the tunnel.' : '不通过隧道发送的域名，用逗号分隔。'}>
                <TextInput value={row.splitExcludeDomains} spellCheck={false} placeholder="*.local, intranet.example.com" aria-label={isEnglish ? `Split tunneling exclude domains ${index + 1}` : `拆分隧道排除域名 ${index + 1}`} onChange={(event) => updateRow(index, { splitExcludeDomains: event.target.value })} />
              </Field>
            </div>
          </div>
        ))
      )}
      <div className="gp-sub-actions">
        <Button variant="secondary" icon={<Plus size={14} />} onClick={addRow}>
          {isEnglish ? 'Add Remote User Tunnel' : '添加远程用户隧道'}
        </Button>
      </div>
    </div>
  )
}
