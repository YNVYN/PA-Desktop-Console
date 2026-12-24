import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Network, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import ipaddr from 'ipaddr.js'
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
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './DhcpPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const DHCP_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/dhcp/interface`
const IFACE_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`
const DHCP_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'dhcp' },
  { key: 'interface' }
]
const IFACE_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'interface' }
]

export type DhcpTab = 'server' | 'relay'
export type ServerMode = 'enabled' | 'disabled' | 'auto'
export type LeaseMode = 'unlimited' | 'timeout'
export type CustomOptionType = 'ip' | 'ascii' | 'hex'

export interface CustomOptionDraft {
  key: string
  name: string
  code: string
  vendorClass: string
  inherited: boolean
  type: CustomOptionType
  values: string[]
}

export interface ReservedDraft {
  key: string
  ip: string
  mac: string
  description: string
}

export interface ServerEditor {
  isNewRole: boolean
  interfaceName: string
  entry: XmlElement | null
  mode: ServerMode
  probeIp: boolean
  leaseMode: LeaseMode
  leaseTimeout: string
  inheritSource: string
  gateway: string
  subnetMask: string
  dnsPrimary: string
  dnsSecondary: string
  winsPrimary: string
  winsSecondary: string
  nisPrimary: string
  nisSecondary: string
  ntpPrimary: string
  ntpSecondary: string
  pop3: string
  smtp: string
  dnsSuffix: string
  pools: string[]
  reserved: ReservedDraft[]
  customOptions: CustomOptionDraft[]
}

export interface RelayServerDraft {
  key: string
  address: string
  iface: string
}

export interface RelayEditor {
  isNewRole: boolean
  interfaceName: string
  entry: XmlElement | null
  ipv4Enabled: boolean
  ipv4Servers: string[]
  ipv6Enabled: boolean
  ipv6Servers: RelayServerDraft[]
}

export function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

export function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function replaceChild(parent: XmlElement, tag: string, node: XmlElement): void {
  removeChildren(parent, tag)
  parent.children.push(node)
}

function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function setExplicitBool(parent: XmlElement, tag: string, value: boolean): void {
  removeChildren(parent, tag)
  const node = emptyElement(tag)
  node.text = value ? 'yes' : 'no'
  parent.children.push(node)
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readBool(parent: XmlElement | null | undefined, tag: string, fallback = false): boolean {
  const value = readText(parent, tag)
  if (value === 'yes') return true
  if (value === 'no') return false
  return fallback
}

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  const node = childOf(parent, tag)
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function setMemberArray(parent: XmlElement, tag: string, values: string[]): void {
  removeChildren(parent, tag)
  const items = values.map((item) => item.trim()).filter(Boolean)
  if (items.length === 0) return
  const node = emptyElement(tag)
  for (const item of items) {
    const member = emptyElement('member')
    member.text = item
    node.children.push(member)
  }
  parent.children.push(node)
}

function setGrouped(parent: XmlElement, tag: string, primary: string, secondary: string): void {
  removeChildren(parent, tag)
  if (!primary.trim() && !secondary.trim()) return
  const node = emptyElement(tag)
  setText(node, 'primary', primary.trim())
  setText(node, 'secondary', secondary.trim())
  parent.children.push(node)
}

export function nextKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function validIpv4(value: string): boolean {
  return ipaddr.isValid(value.trim()) && ipaddr.parse(value.trim()).kind() === 'ipv4'
}

export function validIpv6(value: string): boolean {
  return ipaddr.isValid(value.trim()) && ipaddr.parse(value.trim()).kind() === 'ipv6'
}

function validIpv4Cidr(value: string): boolean {
  try {
    const [address, prefix] = ipaddr.parseCIDR(value.trim())
    return address.kind() === 'ipv4' && prefix >= 0 && prefix <= 32
  } catch {
    return false
  }
}

export function validPoolValue(value: string): boolean {
  const text = value.trim()
  if (!text) return false
  if (text.includes('-')) {
    const parts = text.split('-')
    return parts.length === 2 && validIpv4(parts[0]) && validIpv4(parts[1])
  }
  if (text.includes('/')) return validIpv4Cidr(text)
  return validIpv4(text)
}

export function validMac(value: string): boolean {
  return /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/.test(value.trim())
}

export function interfaceNames(tree: XmlElement): string[] {
  const names = new Set<string>()
  const ethernet = childOf(tree, 'ethernet')
  for (const entry of ethernet?.children ?? []) {
    if (entry.tag === 'entry' && entry.attributes.name) names.add(entry.attributes.name)
  }
  const vlan = childOf(tree, 'vlan')
  const units = vlan ? childOf(vlan, 'units') : null
  for (const entry of units?.children ?? []) {
    if (entry.tag === 'entry' && entry.attributes.name) names.add(entry.attributes.name)
  }
  return [...names].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

export function defaultServer(interfaceName: string): ServerEditor {
  return {
    isNewRole: true,
    interfaceName,
    entry: null,
    mode: 'auto',
    probeIp: false,
    leaseMode: 'unlimited',
    leaseTimeout: '1440',
    inheritSource: '',
    gateway: '',
    subnetMask: '',
    dnsPrimary: '',
    dnsSecondary: '',
    winsPrimary: '',
    winsSecondary: '',
    nisPrimary: '',
    nisSecondary: '',
    ntpPrimary: '',
    ntpSecondary: '',
    pop3: '',
    smtp: '',
    dnsSuffix: '',
    pools: [],
    reserved: [],
    customOptions: []
  }
}

function readCustomOptions(option: XmlElement | null): CustomOptionDraft[] {
  const node = option ? childOf(option, 'user-defined') : null
  return (node?.children ?? [])
    .filter((entry) => entry.tag === 'entry')
    .map((entry) => {
      let type: CustomOptionType = 'ip'
      let values: string[] = []
      for (const candidate of ['ip', 'ascii', 'hex'] as const) {
        if (!childOf(entry, candidate)) continue
        type = candidate
        values = readMembers(entry, candidate)
        break
      }
      return {
        key: nextKey('dhcp-option'),
        name: entry.attributes.name ?? '',
        code: readText(entry, 'code'),
        vendorClass: readText(entry, 'vendor-class-identifier'),
        inherited: readBool(entry, 'inherited'),
        type,
        values
      }
    })
}

export function readServer(entry: XmlElement): ServerEditor {
  const server = childOf(entry, 'server')
  const option = server ? childOf(server, 'option') : null
  const lease = option ? childOf(option, 'lease') : null
  const modeText = readText(server, 'mode')
  const mode: ServerMode = modeText === 'enabled' || modeText === 'disabled' ? modeText : 'auto'
  const dns = option ? childOf(option, 'dns') : null
  const wins = option ? childOf(option, 'wins') : null
  const nis = option ? childOf(option, 'nis') : null
  const ntp = option ? childOf(option, 'ntp') : null
  const reservedNode = server ? childOf(server, 'reserved') : null
  return {
    isNewRole: false,
    interfaceName: entry.attributes.name ?? '',
    entry: cloneElement(entry),
    mode,
    probeIp: readBool(server, 'probe-ip'),
    leaseMode: lease && childOf(lease, 'unlimited') ? 'unlimited' : lease && childOf(lease, 'timeout') ? 'timeout' : 'unlimited',
    leaseTimeout: lease ? readText(lease, 'timeout') || '1440' : '1440',
    inheritSource: option ? readText(childOf(option, 'inheritance'), 'source') : '',
    gateway: readText(option, 'gateway'),
    subnetMask: readText(option, 'subnet-mask'),
    dnsPrimary: readText(dns, 'primary'),
    dnsSecondary: readText(dns, 'secondary'),
    winsPrimary: readText(wins, 'primary'),
    winsSecondary: readText(wins, 'secondary'),
    nisPrimary: readText(nis, 'primary'),
    nisSecondary: readText(nis, 'secondary'),
    ntpPrimary: readText(ntp, 'primary'),
    ntpSecondary: readText(ntp, 'secondary'),
    pop3: readText(option, 'pop3-server'),
    smtp: readText(option, 'smtp-server'),
    dnsSuffix: readText(option, 'dns-suffix'),
    pools: readMembers(server, 'ip-pool'),
    customOptions: readCustomOptions(option),
    reserved: (reservedNode?.children ?? [])
      .filter((child) => child.tag === 'entry')
      .map((child) => ({
        key: nextKey('reserved'),
        ip: child.attributes.name ?? '',
        mac: readText(child, 'mac'),
        description: readText(child, 'description')
      }))
  }
}

function buildCustomOptions(option: XmlElement, options: CustomOptionDraft[]): void {
  removeChildren(option, 'user-defined')
  if (options.length === 0) return
  const node = emptyElement('user-defined')
  for (const row of options) {
    const entry = emptyElement('entry', { name: row.name.trim() })
    setText(entry, 'code', row.code.trim())
    if (row.code.trim() === '43' && row.vendorClass.trim()) {
      setText(entry, 'vendor-class-identifier', row.vendorClass.trim())
    }
    if (row.inherited) setText(entry, 'inherited', 'yes')
    const branch = emptyElement(row.type)
    for (const value of row.values.map((item) => item.trim()).filter(Boolean)) {
      const member = emptyElement('member')
      member.text = value
      branch.children.push(member)
    }
    entry.children.push(branch)
    node.children.push(entry)
  }
  option.children.push(node)
}

export function hasPredefinedOptionConflict(editor: ServerEditor): boolean {
  const predefined: Record<string, string[]> = {
    '1': [editor.subnetMask],
    '3': [editor.gateway],
    '4': [editor.ntpPrimary, editor.ntpSecondary],
    '6': [editor.dnsPrimary, editor.dnsSecondary],
    '15': [editor.dnsSuffix],
    '41': [editor.nisPrimary, editor.nisSecondary],
    '44': [editor.winsPrimary, editor.winsSecondary],
    '69': [editor.smtp],
    '70': [editor.pop3]
  }
  for (const row of editor.customOptions) {
    if (row.inherited) continue
    const known = predefined[row.code.trim()]
    if (!known) continue
    const values = new Set(known.map((value) => value.trim()).filter(Boolean))
    if (row.values.some((value) => values.has(value.trim()))) return true
  }
  return false
}

export function buildServer(editor: ServerEditor): XmlElement {
  const existing = editor.entry ? childOf(editor.entry, 'server') : null
  const server = existing ? cloneElement(existing) : emptyElement('server')
  setText(server, 'mode', editor.mode)
  setExplicitBool(server, 'probe-ip', editor.probeIp)
  const option = cloneElement(childOf(server, 'option') ?? emptyElement('option'))
  removeChildren(option, 'lease')
  const lease = emptyElement('lease')
  if (editor.leaseMode === 'unlimited') {
    lease.children.push(emptyElement('unlimited'))
  } else {
    const timeout = emptyElement('timeout')
    timeout.text = editor.leaseTimeout.trim()
    lease.children.push(timeout)
  }
  option.children.push(lease)
  removeChildren(option, 'inheritance')
  if (editor.inheritSource.trim()) {
    const inheritance = emptyElement('inheritance')
    setText(inheritance, 'source', editor.inheritSource.trim())
    option.children.push(inheritance)
  }
  setText(option, 'gateway', editor.gateway.trim())
  setText(option, 'subnet-mask', editor.subnetMask.trim())
  setGrouped(option, 'dns', editor.dnsPrimary, editor.dnsSecondary)
  setGrouped(option, 'wins', editor.winsPrimary, editor.winsSecondary)
  setGrouped(option, 'nis', editor.nisPrimary, editor.nisSecondary)
  setGrouped(option, 'ntp', editor.ntpPrimary, editor.ntpSecondary)
  setText(option, 'pop3-server', editor.pop3.trim())
  setText(option, 'smtp-server', editor.smtp.trim())
  setText(option, 'dns-suffix', editor.dnsSuffix.trim())
  buildCustomOptions(option, editor.customOptions)
  replaceChild(server, 'option', option)
  setMemberArray(server, 'ip-pool', editor.pools)
  removeChildren(server, 'reserved')
  const reserved = editor.reserved
    .map((row) => ({ ...row, ip: row.ip.trim(), mac: row.mac.trim(), description: row.description.trim() }))
    .filter((row) => row.ip)
  if (reserved.length > 0) {
    const node = emptyElement('reserved')
    for (const row of reserved) {
      const entry = emptyElement('entry', { name: row.ip })
      if (row.mac) setText(entry, 'mac', row.mac)
      if (row.description) setText(entry, 'description', row.description)
      node.children.push(entry)
    }
    server.children.push(node)
  }
  return server
}

export function readRelay(entry: XmlElement): RelayEditor {
  const relay = childOf(entry, 'relay')
  const ip = relay ? childOf(relay, 'ip') : null
  const ipv6 = relay ? childOf(relay, 'ipv6') : null
  const server = ipv6 ? childOf(ipv6, 'server') : null
  return {
    isNewRole: false,
    interfaceName: entry.attributes.name ?? '',
    entry: cloneElement(entry),
    ipv4Enabled: readBool(ip, 'enabled'),
    ipv4Servers: readMembers(ip, 'server'),
    ipv6Enabled: readBool(ipv6, 'enabled'),
    ipv6Servers: (server?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child) => ({
        key: nextKey('relay-v6'),
        address: child.attributes.name ?? '',
        iface: readText(child, 'interface')
      }))
  }
}

export function defaultRelay(interfaceName: string): RelayEditor {
  return {
    isNewRole: true,
    interfaceName,
    entry: null,
    ipv4Enabled: false,
    ipv4Servers: [],
    ipv6Enabled: false,
    ipv6Servers: []
  }
}

export function buildRelay(editor: RelayEditor): XmlElement {
  const existing = editor.entry ? childOf(editor.entry, 'relay') : null
  const relay = existing ? cloneElement(existing) : emptyElement('relay')
  const ip = cloneElement(childOf(relay, 'ip') ?? emptyElement('ip'))
  setExplicitBool(ip, 'enabled', editor.ipv4Enabled)
  setMemberArray(ip, 'server', editor.ipv4Servers)
  replaceChild(relay, 'ip', ip)
  const ipv6 = cloneElement(childOf(relay, 'ipv6') ?? emptyElement('ipv6'))
  setExplicitBool(ipv6, 'enabled', editor.ipv6Enabled)
  removeChildren(ipv6, 'server')
  const servers = editor.ipv6Servers
    .map((row) => ({ ...row, address: row.address.trim(), iface: row.iface.trim() }))
    .filter((row) => row.address)
  if (servers.length > 0) {
    const node = emptyElement('server')
    for (const row of servers) {
      const entry = emptyElement('entry', { name: row.address })
      if (row.iface) setText(entry, 'interface', row.iface)
      node.children.push(entry)
    }
    ipv6.children.push(node)
  }
  replaceChild(relay, 'ipv6', ipv6)
  return relay
}

export function applyRole(interfaceName: string, existing: XmlElement | null, role: 'server' | 'relay', roleNode: XmlElement): XmlElement {
  const entry = existing ? cloneElement(existing) : emptyElement('entry', { name: interfaceName })
  entry.attributes.name = interfaceName
  replaceChild(entry, role, roleNode)
  return entry
}


export function validateCustomOptions(editor: ServerEditor, isEnglish: boolean): string {
  const names = new Set<string>()
  const codes = new Set<string>()
  for (const row of editor.customOptions) {
    const name = row.name.trim()
    if (!name || !/^[A-Za-z0-9_. -]+$/.test(name)) {
      return isEnglish
        ? 'Each custom option needs a name using letters, numbers, spaces, dots, underscores or hyphens.'
        : '每个自定义选项都需要填写名称，仅支持字母、数字、空格、点、下划线和短横线。'
    }
    if (names.has(name.toLowerCase())) {
      return isEnglish ? `Custom option “${name}” is duplicated.` : `自定义选项“${name}”重复。`
    }
    names.add(name.toLowerCase())
    const code = row.code.trim()
    if (!/^\d+$/.test(code) || Number(code) < 1 || Number(code) > 254) {
      return isEnglish
        ? 'Every custom option code must be a whole number from 1 to 254.'
        : '每个自定义选项的代码必须是 1–254 的整数。'
    }
    if (codes.has(code)) {
      return isEnglish ? `Custom option code ${code} is duplicated.` : `自定义选项代码 ${code} 重复。`
    }
    codes.add(code)
    const vendorClass = row.vendorClass.trim()
    if (vendorClass && code !== '43') {
      return isEnglish ? 'Vendor Class Identifier applies only to option code 43.' : '厂商类别标识符仅适用于选项代码 43。'
    }
    if (vendorClass && (vendorClass.length > 255 || !/^[A-Za-z0-9./_=:;?@ -]+$/.test(vendorClass))) {
      return isEnglish
        ? 'Vendor Class Identifier can be up to 255 allowed characters (letters, numbers, spaces and . / _ = : ; ? @ -).'
        : '厂商类别标识符最多 255 个字符，且仅支持字母、数字、空格及 . / _ = : ; ? @ -。'
    }
    const values = row.values.map((value) => value.trim()).filter(Boolean)
    if (!row.inherited && values.length === 0) {
      return isEnglish ? 'A custom option that is not inherited needs at least one value.' : '未继承的自定义选项至少需要一个取值。'
    }
    if (row.type === 'ip' && values.some((value) => !validIpv4(value))) {
      return isEnglish ? 'IP custom option values must be valid IPv4 addresses.' : 'IP 自定义选项取值必须是有效的 IPv4 地址。'
    }
    if (row.type === 'ascii' && values.some((value) => value.length < 1 || value.length > 255)) {
      return isEnglish ? 'ASCII custom option values must be 1–255 characters.' : 'ASCII 自定义选项取值必须为 1–255 个字符。'
    }
    if (row.type === 'hex' && values.some((value) => value.length < 1 || value.length > 510 || !/^[0-9a-fA-F]+$/.test(value))) {
      return isEnglish ? 'HEX custom option values must be 1–510 hexadecimal characters.' : 'HEX 自定义选项取值必须为 1–510 个十六进制字符。'
    }
  }
  return ''
}

export function DhcpPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [tab, setTab] = useState<DhcpTab>('server')
  const [serverEditor, setServerEditor] = useState<ServerEditor | null>(null)
  const [relayEditor, setRelayEditor] = useState<RelayEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const missingAsEmpty = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [dhcpResult, ifaceResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: DHCP_BASE_XPATH })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: IFACE_BASE_XPATH })).catch(missingAsEmpty)
        ])
        if (cancelled) return
        const parsed = parseConfigResponse(dhcpResult.raw, DHCP_STEPS)
        const parsedIfaces = parseConfigResponse(ifaceResult.raw, IFACE_STEPS)
        setEntries(
          (parsed?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        setInterfaces(parsedIfaces ? interfaceNames(parsedIfaces) : [])
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setEntries([])
        setInterfaces([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const serverEntries = useMemo(() => entries.filter((entry) => Boolean(childOf(entry, 'server'))), [entries])
  const relayEntries = useMemo(() => entries.filter((entry) => Boolean(childOf(entry, 'relay'))), [entries])
  const serverCandidates = useMemo(
    () => interfaces.filter((name) => !entries.some((entry) => entry.attributes.name === name && childOf(entry, 'server'))),
    [entries, interfaces]
  )
  const relayCandidates = useMemo(
    () => interfaces.filter((name) => !entries.some((entry) => entry.attributes.name === name && childOf(entry, 'relay'))),
    [entries, interfaces]
  )
  const allInterfaceOptions = useMemo(() => {
    const values = new Set(interfaces)
    for (const editor of [serverEditor, relayEditor]) {
      for (const row of editor && 'ipv6Servers' in editor ? editor.ipv6Servers : []) {
        if (row.iface) values.add(row.iface)
      }
    }
    return [...values].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
  }, [interfaces, relayEditor, serverEditor])

  const closeEditors = (): void => {
    if (saving) return
    setServerEditor(null)
    setRelayEditor(null)
    setFormError('')
  }

  const openCreateServer = (): void => {
    if (serverCandidates.length === 0) return
    setServerEditor(defaultServer(serverCandidates[0]))
    setRelayEditor(null)
    setFormError('')
  }

  const openEditServer = (entry: XmlElement): void => {
    setServerEditor(readServer(entry))
    setRelayEditor(null)
    setFormError('')
  }

  const openCreateRelay = (): void => {
    if (relayCandidates.length === 0) return
    setRelayEditor(defaultRelay(relayCandidates[0]))
    setServerEditor(null)
    setFormError('')
  }

  const openEditRelay = (entry: XmlElement): void => {
    setRelayEditor(readRelay(entry))
    setServerEditor(null)
    setFormError('')
  }

  const updateServer = (patch: Partial<ServerEditor>): void => {
    setServerEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const updateRelay = (patch: Partial<RelayEditor>): void => {
    setRelayEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const updateCustomOption = (key: string, patch: Partial<CustomOptionDraft>): void => {
    setServerEditor((current) =>
      current
        ? { ...current, customOptions: current.customOptions.map((row) => (row.key === key ? { ...row, ...patch } : row)) }
        : current
    )
    setFormError('')
  }

  const saveServer = async (): Promise<void> => {
    if (!serverEditor || saving || offline) return
    const editor = serverEditor
    const interfaceName = editor.interfaceName.trim()
    if (!interfaceName) {
      setFormError(isEnglish ? 'Select an interface.' : '请选择接口。')
      return
    }
    if (editor.isNewRole && !serverCandidates.includes(interfaceName)) {
      setFormError(isEnglish ? 'Select an interface that does not already have a DHCP server.' : '请选择尚未配置 DHCP 服务器的接口。')
      return
    }
    const existingEntry = editor.entry ?? entries.find((entry) => entry.attributes.name === interfaceName) ?? null
    if (existingEntry && childOf(existingEntry, 'relay') && readRelay(existingEntry).ipv4Enabled) {
      setFormError(isEnglish ? 'An interface can have either an IPv4 DHCP server or an IPv4 DHCP relay, not both.' : '同一接口只能配置 IPv4 DHCP 服务器或 IPv4 DHCP 中继之一。')
      return
    }
    if (!editor.inheritSource.trim() && editor.pools.length === 0 && editor.reserved.filter((row) => row.ip.trim()).length === 0) {
      setFormError(isEnglish ? 'A DHCP server needs at least an IP pool or a reserved address.' : 'DHCP 服务器至少需要配置 IP 地址池或保留地址。')
      return
    }
    if (editor.leaseMode === 'timeout') {
      const timeout = Number(editor.leaseTimeout.trim())
      if (!Number.isInteger(timeout) || timeout < 0 || timeout > 1000000) {
        setFormError(isEnglish ? 'Lease timeout must be a whole number from 0 to 1000000 minutes.' : '租约超时必须为 0–1000000 的整数分钟。')
        return
      }
    }
    if (editor.gateway.trim() && !validIpv4(editor.gateway)) {
      setFormError(isEnglish ? 'Gateway must be a valid IPv4 address.' : '网关必须是有效的 IPv4 地址。')
      return
    }
    if (editor.subnetMask.trim() && !validIpv4(editor.subnetMask)) {
      setFormError(isEnglish ? 'Subnet mask must be a valid IPv4 address.' : '子网掩码必须是有效的 IPv4 地址。')
      return
    }
    const ipChecks: Array<[string, string]> = [
      [isEnglish ? 'Primary DNS' : '主 DNS', editor.dnsPrimary],
      [isEnglish ? 'Secondary DNS' : '备用 DNS', editor.dnsSecondary],
      [isEnglish ? 'Primary WINS' : '主 WINS', editor.winsPrimary],
      [isEnglish ? 'Secondary WINS' : '备用 WINS', editor.winsSecondary],
      [isEnglish ? 'Primary NIS' : '主 NIS', editor.nisPrimary],
      [isEnglish ? 'Secondary NIS' : '备用 NIS', editor.nisSecondary],
      [isEnglish ? 'Primary NTP' : '主 NTP', editor.ntpPrimary],
      [isEnglish ? 'Secondary NTP' : '备用 NTP', editor.ntpSecondary],
      ['POP3', editor.pop3],
      ['SMTP', editor.smtp]
    ]
    for (const [label, value] of ipChecks) {
      if (value.trim() && !validIpv4(value)) {
        setFormError(isEnglish ? `${label}: must be a valid IPv4 address.` : `${label}：必须是有效的 IPv4 地址。`)
        return
      }
    }
    if (editor.dnsSuffix.trim().length > 63) {
      setFormError(isEnglish ? 'The DNS suffix can be up to 63 characters.' : 'DNS 后缀最多 63 个字符。')
      return
    }
    if (editor.pools.some((value) => !validPoolValue(value))) {
      setFormError(isEnglish ? 'Each pool entry must be an IPv4 address, IPv4 range, or IPv4 subnet.' : '每个地址池条目必须是 IPv4 地址、IPv4 范围或 IPv4 子网。')
      return
    }
    const reservedIps = new Set<string>()
    for (const row of editor.reserved) {
      const ip = row.ip.trim()
      if (!validIpv4(ip)) {
        setFormError(isEnglish ? 'Each reserved address must be a valid IPv4 address.' : '每个保留地址都必须是有效的 IPv4 地址。')
        return
      }
      if (reservedIps.has(ip)) {
        setFormError(isEnglish ? `Reserved address ${ip} is duplicated.` : `保留地址 ${ip} 重复。`)
        return
      }
      reservedIps.add(ip)
      if (row.mac.trim() && !validMac(row.mac)) {
        setFormError(isEnglish ? 'Reserved MAC addresses must use the format xx:xx:xx:xx:xx:xx.' : '保留地址的 MAC 格式需为 xx:xx:xx:xx:xx:xx。')
        return
      }
      if (row.description.trim().length > 255) {
        setFormError(isEnglish ? 'Reserved descriptions can be up to 255 characters.' : '保留地址描述最多 255 个字符。')
        return
      }
    }
    const customError = validateCustomOptions(editor, isEnglish)
    if (customError) {
      setFormError(customError)
      return
    }
    if (hasPredefinedOptionConflict(editor)) {
      const proceed = await confirm({
        title: isEnglish ? 'DHCP Option Code Warning' : 'DHCP 选项代码警告',
        message: isEnglish
          ? 'Custom option code overlaps with a predefined DHCP option code. Do you want to continue?'
          : '自定义选项代码与预定义 DHCP 选项代码重叠。是否继续？',
        confirmLabel: isEnglish ? 'Continue' : '继续'
      })
      if (!proceed) return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyRole(interfaceName, existingEntry, 'server', buildServer(editor))
      await unwrap(
        window.pa.executeRawApi(
          existingEntry
            ? { action: 'edit', xpath: `${DHCP_BASE_XPATH}/entry[@name='${interfaceName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
            : { action: 'set', xpath: DHCP_BASE_XPATH, element: serializeElement(entry) }
        )
      )
      notify(isEnglish ? `DHCP server for ${interfaceName} saved (not yet committed).` : `已保存接口 ${interfaceName} 的 DHCP 服务器（尚未提交）。`, 'success')
      setServerEditor(null)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const saveRelay = async (): Promise<void> => {
    if (!relayEditor || saving || offline) return
    const editor = relayEditor
    const interfaceName = editor.interfaceName.trim()
    if (!interfaceName) {
      setFormError(isEnglish ? 'Select an interface.' : '请选择接口。')
      return
    }
    if (editor.isNewRole && !relayCandidates.includes(interfaceName)) {
      setFormError(isEnglish ? 'Select an interface that does not already have a DHCP relay.' : '请选择尚未配置 DHCP 中继的接口。')
      return
    }
    const existingEntry = editor.entry ?? entries.find((entry) => entry.attributes.name === interfaceName) ?? null
    if (!editor.ipv4Enabled && !editor.ipv6Enabled) {
      setFormError(isEnglish ? 'Enable at least DHCPv4 or DHCPv6 relay.' : 'DHCP 中继至少需要启用 IPv4 或 IPv6 之一。')
      return
    }
    if (editor.ipv4Enabled && existingEntry && childOf(existingEntry, 'server')) {
      setFormError(isEnglish ? 'An interface can have either an IPv4 DHCP server or an IPv4 DHCP relay, not both.' : '同一接口只能配置 IPv4 DHCP 服务器或 IPv4 DHCP 中继之一。')
      return
    }
    if (editor.ipv4Enabled && editor.ipv4Servers.length === 0) {
      setFormError(isEnglish ? 'Add at least one DHCPv4 server address when IPv4 relay is enabled.' : '启用 DHCPv4 中继时至少添加一个 DHCPv4 服务器地址。')
      return
    }
    if (editor.ipv4Servers.length > 8) {
      setFormError(isEnglish ? 'A DHCPv4 relay can have at most 8 servers.' : 'DHCPv4 中继最多支持 8 个服务器。')
      return
    }
    if (editor.ipv4Servers.some((value) => !validIpv4(value))) {
      setFormError(isEnglish ? 'DHCPv4 relay servers must be valid IPv4 addresses.' : 'DHCPv4 中继服务器必须是有效的 IPv4 地址。')
      return
    }
    if (editor.ipv6Enabled && editor.ipv6Servers.filter((row) => row.address.trim()).length === 0) {
      setFormError(isEnglish ? 'Add at least one DHCPv6 server address when IPv6 relay is enabled.' : '启用 DHCPv6 中继时至少添加一个 DHCPv6 服务器地址。')
      return
    }
    if (editor.ipv6Servers.filter((row) => row.address.trim()).length > 8) {
      setFormError(isEnglish ? 'A DHCPv6 relay can have at most 8 servers.' : 'DHCPv6 中继最多支持 8 个服务器。')
      return
    }
    const seenV6 = new Set<string>()
    for (const row of editor.ipv6Servers) {
      const address = row.address.trim()
      if (!address) continue
      if (!validIpv6(address)) {
        setFormError(isEnglish ? 'DHCPv6 relay servers must be valid IPv6 addresses.' : 'DHCPv6 中继服务器必须是有效的 IPv6 地址。')
        return
      }
      if (seenV6.has(address)) {
        setFormError(isEnglish ? `DHCPv6 relay server ${address} is duplicated.` : `DHCPv6 中继服务器 ${address} 重复。`)
        return
      }
      seenV6.add(address)
      if (row.iface.trim() && !allInterfaceOptions.includes(row.iface.trim())) {
        setFormError(isEnglish ? 'Select an existing outgoing interface for the DHCPv6 relay server.' : '请为 DHCPv6 中继服务器选择已存在的出接口。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyRole(interfaceName, existingEntry, 'relay', buildRelay(editor))
      await unwrap(
        window.pa.executeRawApi(
          existingEntry
            ? { action: 'edit', xpath: `${DHCP_BASE_XPATH}/entry[@name='${interfaceName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
            : { action: 'set', xpath: DHCP_BASE_XPATH, element: serializeElement(entry) }
        )
      )
      notify(isEnglish ? `DHCP relay for ${interfaceName} saved (not yet committed).` : `已保存接口 ${interfaceName} 的 DHCP 中继（尚未提交）。`, 'success')
      setRelayEditor(null)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeRole = async (entry: XmlElement, role: 'server' | 'relay'): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const otherRole = role === 'server' ? 'relay' : 'server'
    const label = role === 'server' ? (isEnglish ? 'DHCP server' : 'DHCP 服务器') : (isEnglish ? 'DHCP relay' : 'DHCP 中继')
    const ok = await confirm({
      title: isEnglish ? `Delete ${label}` : `删除${label}`,
      message: isEnglish ? `Delete the ${label} configuration on interface “${name}”?` : `确定删除接口“${name}”的${label}配置吗？`,
      details: isEnglish
        ? ['Only this role is removed. Other DHCP roles on the same interface and their settings are preserved.']
        : ['只会删除当前角色；同一接口上的另一 DHCP 角色及其设置会保留。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      const hasOther = Boolean(childOf(entry, otherRole))
      if (hasOther) {
        const updated = cloneElement(entry)
        removeChildren(updated, role)
        await unwrap(
          window.pa.executeRawApi({
            action: 'edit',
            xpath: `${DHCP_BASE_XPATH}/entry[@name='${name.replace(/'/g, '&apos;')}']`,
            element: serializeElement(updated)
          })
        )
      } else {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${DHCP_BASE_XPATH}/entry[@name='${name.replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(isEnglish ? `${label} on ${name} deleted (not yet committed).` : `已删除接口 ${name} 的${label}（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const modeLabel = (mode: ServerMode): string =>
    mode === 'enabled'
      ? isEnglish ? 'Enabled' : '启用'
      : mode === 'disabled'
        ? isEnglish ? 'Disabled' : '禁用'
        : isEnglish ? 'Auto' : '自动'

  const leaseSummary = (entry: XmlElement): string => {
    const editor = readServer(entry)
    return editor.leaseMode === 'unlimited'
      ? isEnglish ? 'Unlimited' : '永久'
      : `${editor.leaseTimeout} ${isEnglish ? 'min' : '分钟'}`
  }

  const activeEntries = tab === 'server' ? serverEntries : relayEntries
  const activeCandidates = tab === 'server' ? serverCandidates : relayCandidates
  const canAdd = !offline && !loading && activeCandidates.length > 0

  return (
    <div className="page dhcp-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > DHCP' : '网络 > DHCP'}
        title="DHCP"
        description={
          isEnglish
            ? 'Manage DHCP servers and relays by interface; each role is stored independently without overwriting the other. An IPv4 DHCP server and an IPv4 DHCP relay cannot share the same interface.'
            : '按接口管理 DHCP 服务器与中继，各角色独立保存且不会互相覆盖。IPv4 DHCP 服务器与 IPv4 DHCP 中继不能配置在同一接口上。'
        }
        actions={
          <>
            <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
              {isEnglish ? 'Refresh' : '刷新'}
            </Button>
            <Button variant="primary" icon={<Plus size={15} />} onClick={tab === 'server' ? openCreateServer : openCreateRelay} disabled={!canAdd}>
              {tab === 'server' ? (isEnglish ? 'Add DHCP Server' : '添加 DHCP 服务器') : isEnglish ? 'Add DHCP Relay' : '添加 DHCP 中继'}
            </Button>
          </>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：DHCP 编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load DHCP configuration: ' : 'DHCP 配置读取失败：'}
          {error}
          <button type="button" className="text-link dhcp-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <div className="dhcp-tabs" role="tablist" aria-label={isEnglish ? 'DHCP roles' : 'DHCP 角色'}>
        <button type="button" role="tab" aria-selected={tab === 'server'} className={`dhcp-tab ${tab === 'server' ? 'is-active' : ''}`} onClick={() => setTab('server')}>
          {isEnglish ? 'DHCP Server' : 'DHCP 服务器'} <Badge tone="blue">{serverEntries.length}</Badge>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'relay'} className={`dhcp-tab ${tab === 'relay' ? 'is-active' : ''}`} onClick={() => setTab('relay')}>
          {isEnglish ? 'DHCP Relay' : 'DHCP 中继'} <Badge tone="violet">{relayEntries.length}</Badge>
        </button>
      </div>

      {!loading && activeEntries.length === 0 ? (
        <EmptyState
          icon={<Network size={26} />}
          title={tab === 'server' ? (isEnglish ? 'No DHCP server configured' : '尚未配置 DHCP 服务器') : isEnglish ? 'No DHCP relay configured' : '尚未配置 DHCP 中继'}
          description={
            !canAdd
              ? isEnglish
                ? 'No available Ethernet or VLAN interface is left for this role.'
                : '当前没有可用于此角色的以太网或 VLAN 接口。'
              : tab === 'server'
                ? isEnglish ? 'Add a DHCP server to lease addresses, DNS, gateways and pools to clients on an interface.' : '为接口添加 DHCP 服务器，向客户端分配地址、DNS、网关与地址池。'
                : isEnglish ? 'Add a DHCP relay to forward client requests to DHCPv4 or DHCPv6 servers.' : '为接口添加 DHCP 中继，将客户端请求转发到 DHCPv4 或 DHCPv6 服务器。'
          }
          action={
            <Button variant="primary" icon={<Plus size={15} />} onClick={tab === 'server' ? openCreateServer : openCreateRelay} disabled={!canAdd}>
              {tab === 'server' ? (isEnglish ? 'Add DHCP Server' : '添加 DHCP 服务器') : isEnglish ? 'Add DHCP Relay' : '添加 DHCP 中继'}
            </Button>
          }
        />
      ) : loading ? (
        <SkeletonRows rows={5} />
      ) : tab === 'server' ? (
        <div className="table-wrap">
          <table className="data-table dhcp-table">
            <thead>
              <tr>
                <th>{isEnglish ? 'Interface' : '接口'}</th>
                <th>{isEnglish ? 'Mode' : '模式'}</th>
                <th>{isEnglish ? 'Lease' : '租约'}</th>
                <th>{isEnglish ? 'Gateway / Mask' : '网关 / 掩码'}</th>
                <th>DNS</th>
                <th>{isEnglish ? 'Pools / Reserved' : '地址池 / 保留'}</th>
                <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
              </tr>
            </thead>
            <tbody>
              {serverEntries.map((entry) => {
                const name = entry.attributes.name ?? ''
                const data = readServer(entry)
                return (
                  <tr key={name}>
                    <td><strong>{name}</strong></td>
                    <td><Badge tone={data.mode === 'enabled' ? 'green' : data.mode === 'disabled' ? 'neutral' : 'amber'}>{modeLabel(data.mode)}</Badge></td>
                    <td>{leaseSummary(entry)}</td>
                    <td>{data.gateway || '—'} / {data.subnetMask || '—'}</td>
                    <td>{data.dnsPrimary || '—'}</td>
                    <td>{data.pools.length} / {data.reserved.length}</td>
                    <td className="col-actions">
                      <div className="row-actions">
                        <IconButton label={isEnglish ? `Edit ${name} DHCP server` : `编辑 ${name} 的 DHCP 服务器`} onClick={() => openEditServer(entry)} disabled={loading}>
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton label={isEnglish ? `Delete ${name} DHCP server` : `删除 ${name} 的 DHCP 服务器`} tone="danger" onClick={() => void removeRole(entry, 'server')} disabled={offline || loading}>
                          <Trash2 size={15} />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table dhcp-table">
            <thead>
              <tr>
                <th>{isEnglish ? 'Interface' : '接口'}</th>
                <th>DHCPv4</th>
                <th>DHCPv6</th>
                <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
              </tr>
            </thead>
            <tbody>
              {relayEntries.map((entry) => {
                const name = entry.attributes.name ?? ''
                const data = readRelay(entry)
                return (
                  <tr key={name}>
                    <td><strong>{name}</strong></td>
                    <td>
                      {data.ipv4Enabled ? <Badge tone="green">{isEnglish ? 'Enabled' : '启用'}</Badge> : <Badge tone="neutral">{isEnglish ? 'Disabled' : '禁用'}</Badge>}
                      <span className="dhcp-relay-servers">{data.ipv4Servers.length > 0 ? data.ipv4Servers.join(', ') : '—'}</span>
                    </td>
                    <td>
                      {data.ipv6Enabled ? <Badge tone="green">{isEnglish ? 'Enabled' : '启用'}</Badge> : <Badge tone="neutral">{isEnglish ? 'Disabled' : '禁用'}</Badge>}
                      <span className="dhcp-relay-servers">{data.ipv6Servers.length > 0 ? data.ipv6Servers.map((row) => row.address).join(', ') : '—'}</span>
                    </td>
                    <td className="col-actions">
                      <div className="row-actions">
                        <IconButton label={isEnglish ? `Edit ${name} DHCP relay` : `编辑 ${name} 的 DHCP 中继`} onClick={() => openEditRelay(entry)} disabled={loading}>
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton label={isEnglish ? `Delete ${name} DHCP relay` : `删除 ${name} 的 DHCP 中继`} tone="danger" onClick={() => void removeRole(entry, 'relay')} disabled={offline || loading}>
                          <Trash2 size={15} />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <Drawer
        open={serverEditor !== null}
        title={serverEditor ? (serverEditor.isNewRole ? (isEnglish ? 'Add DHCP Server' : '添加 DHCP 服务器') : isEnglish ? `Edit DHCP Server — ${serverEditor.interfaceName}` : `编辑 DHCP 服务器 — ${serverEditor.interfaceName}`) : ''}
        description={isEnglish ? 'The server role is stored independently from the relay role; an IPv4 server and an IPv4 relay cannot share an interface.' : '服务器角色与中继角色分别存储；IPv4 服务器与 IPv4 中继不能配置在同一接口上。'}
        width={980}
        onClose={closeEditors}
        footer={
          serverEditor ? (
            <div className="dhcp-editor-footer">
              <Button variant="secondary" onClick={closeEditors} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" loading={saving} disabled={saving || offline} onClick={() => void saveServer()}>{isEnglish ? 'Save DHCP Server' : '保存 DHCP 服务器'}</Button>
            </div>
          ) : undefined
        }
      >
        {serverEditor ? (
          <div className="dhcp-editor">
            <section className="dhcp-section">
              <h3>{isEnglish ? 'Interface and Mode' : '接口与模式'}</h3>
              <div className="dhcp-grid">
                <Field label={isEnglish ? 'Interface' : '接口'} required hint={isEnglish ? 'Ethernet and VLAN interfaces are offered; each interface can have one server role.' : '可选以太网与 VLAN 接口；每个接口只能有一个服务器角色。'}>
                  {serverEditor.isNewRole ? (
                    <SelectInput value={serverEditor.interfaceName} onChange={(event) => updateServer({ interfaceName: event.target.value })}>
                      {[...new Set([serverEditor.interfaceName, ...serverCandidates].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                    </SelectInput>
                  ) : (
                    <TextInput value={serverEditor.interfaceName} disabled />
                  )}
                </Field>
                <Field label={isEnglish ? 'Mode' : '模式'} hint={isEnglish ? 'Auto probes for an existing DHCP server before answering requests.' : '“自动”会先探测网络中是否已有 DHCP 服务器，再决定是否应答。'}>
                  <SelectInput value={serverEditor.mode} onChange={(event) => updateServer({ mode: event.target.value as ServerMode })}>
                    <option value="auto">{isEnglish ? 'Auto' : '自动'}</option>
                    <option value="enabled">{isEnglish ? 'Enabled' : '启用'}</option>
                    <option value="disabled">{isEnglish ? 'Disabled' : '禁用'}</option>
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Lease' : '租约'}>
                  <SelectInput value={serverEditor.leaseMode} onChange={(event) => updateServer({ leaseMode: event.target.value as LeaseMode })}>
                    <option value="unlimited">{isEnglish ? 'Unlimited' : '永久'}</option>
                    <option value="timeout">{isEnglish ? 'Timeout' : '超时'}</option>
                  </SelectInput>
                </Field>
                {serverEditor.leaseMode === 'timeout' ? (
                  <Field label={isEnglish ? 'Lease Timeout (minutes)' : '租约超时（分钟）'}>
                    <TextInput value={serverEditor.leaseTimeout} inputMode="numeric" onChange={(event) => updateServer({ leaseTimeout: event.target.value.replace(/[^\d]/g, '') })} />
                  </Field>
                ) : null}
                <Field label={isEnglish ? 'Inheritance Source' : '继承来源'} hint={isEnglish ? 'Optional: inherit DHCP settings from an interface such as a PPPoE or uplink interface.' : '可选：从 PPPoE 或上联接口继承 DHCP 设置。'}>
                  <TextInput value={serverEditor.inheritSource} list="dhcp-interface-options" spellCheck={false} onChange={(event) => updateServer({ inheritSource: event.target.value })} />
                  <datalist id="dhcp-interface-options">{allInterfaceOptions.map((name) => <option key={name} value={name} />)}</datalist>
                </Field>
              </div>
              <Checkbox checked={serverEditor.probeIp} label={isEnglish ? 'Probe IP before allocating' : '分配前探测 IP'} onChange={(event) => updateServer({ probeIp: event.target.checked })} />
            </section>

            <section className="dhcp-section">
              <h3>{isEnglish ? 'Network and DNS' : '网络与 DNS'}</h3>
              <div className="dhcp-grid">
                <Field label={isEnglish ? 'Gateway' : '网关'} hint={isEnglish ? 'Default gateway offered to clients.' : '提供给客户端的默认网关。'}>
                  <TextInput value={serverEditor.gateway} placeholder="192.168.1.1" spellCheck={false} onChange={(event) => updateServer({ gateway: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Subnet Mask' : '子网掩码'} hint={isEnglish ? 'Subnet mask offered to clients.' : '提供给客户端的子网掩码。'}>
                  <TextInput value={serverEditor.subnetMask} placeholder="255.255.255.0" spellCheck={false} onChange={(event) => updateServer({ subnetMask: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Primary DNS' : '主 DNS'}>
                  <TextInput value={serverEditor.dnsPrimary} placeholder="8.8.8.8" spellCheck={false} onChange={(event) => updateServer({ dnsPrimary: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Secondary DNS' : '备用 DNS'}>
                  <TextInput value={serverEditor.dnsSecondary} placeholder="1.1.1.1" spellCheck={false} onChange={(event) => updateServer({ dnsSecondary: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'DNS Suffix' : 'DNS 后缀'}>
                  <TextInput value={serverEditor.dnsSuffix} placeholder="example.com" spellCheck={false} onChange={(event) => updateServer({ dnsSuffix: event.target.value })} />
                </Field>
              </div>
            </section>

            <section className="dhcp-section">
              <h3>{isEnglish ? 'Address Pools and Reservations' : '地址池与保留地址'}</h3>
              <Field label={isEnglish ? 'IP Pools' : 'IP 地址池'} hint={isEnglish ? 'IPv4 address, range such as 10.0.0.10-10.0.0.100, or subnet such as 10.0.0.0/24.' : 'IPv4 地址、范围（例如 10.0.0.10-10.0.0.100）或子网（例如 10.0.0.0/24）。'}>
                <MultiSelect value={serverEditor.pools} onChange={(pools) => updateServer({ pools })} options={[]} allowCustom exclusiveAny={false} placeholder={isEnglish ? 'Enter pool entry then Enter...' : '输入地址池条目后回车...'} />
              </Field>
              <div className="dhcp-subtable-head">
                <span>{isEnglish ? 'Reserved Addresses' : '保留地址'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={() => updateServer({ reserved: [...serverEditor.reserved, { key: nextKey('reserved'), ip: '', mac: '', description: '' }] })}>
                  {isEnglish ? 'Add Reservation' : '添加保留地址'}
                </Button>
              </div>
              {serverEditor.reserved.length > 0 ? (
                <div className="dhcp-subtable-wrap">
                  <table className="dhcp-subtable">
                    <thead>
                      <tr><th>{isEnglish ? 'IP Address' : 'IP 地址'}</th><th>{isEnglish ? 'MAC Address' : 'MAC 地址'}</th><th>{isEnglish ? 'Description' : '描述'}</th><th /></tr>
                    </thead>
                    <tbody>
                      {serverEditor.reserved.map((row) => (
                        <tr key={row.key}>
                          <td><TextInput value={row.ip} placeholder="192.168.1.50" spellCheck={false} onChange={(event) => updateServer({ reserved: serverEditor.reserved.map((item) => item.key === row.key ? { ...item, ip: event.target.value } : item) })} /></td>
                          <td><TextInput value={row.mac} placeholder="aa:bb:cc:dd:ee:ff" spellCheck={false} onChange={(event) => updateServer({ reserved: serverEditor.reserved.map((item) => item.key === row.key ? { ...item, mac: event.target.value } : item) })} /></td>
                          <td><TextInput value={row.description} placeholder={isEnglish ? 'Optional description' : '可选描述'} onChange={(event) => updateServer({ reserved: serverEditor.reserved.map((item) => item.key === row.key ? { ...item, description: event.target.value } : item) })} /></td>
                          <td><IconButton label={isEnglish ? 'Remove reservation' : '移除保留地址'} tone="danger" onClick={() => updateServer({ reserved: serverEditor.reserved.filter((item) => item.key !== row.key) })}><Trash2 size={14} /></IconButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="dhcp-empty-line">{isEnglish ? 'No reserved addresses.' : '尚未添加保留地址。'}</div>}
            </section>

            <details className="dhcp-advanced">
              <summary>{isEnglish ? 'Advanced DHCP options (WINS, NIS, NTP, POP3, SMTP)' : '高级 DHCP 选项（WINS、NIS、NTP、POP3、SMTP）'}</summary>
              <div className="dhcp-grid">
                <Field label={isEnglish ? 'Primary WINS' : '主 WINS'}><TextInput value={serverEditor.winsPrimary} spellCheck={false} onChange={(event) => updateServer({ winsPrimary: event.target.value })} /></Field>
                <Field label={isEnglish ? 'Secondary WINS' : '备用 WINS'}><TextInput value={serverEditor.winsSecondary} spellCheck={false} onChange={(event) => updateServer({ winsSecondary: event.target.value })} /></Field>
                <Field label={isEnglish ? 'Primary NIS' : '主 NIS'}><TextInput value={serverEditor.nisPrimary} spellCheck={false} onChange={(event) => updateServer({ nisPrimary: event.target.value })} /></Field>
                <Field label={isEnglish ? 'Secondary NIS' : '备用 NIS'}><TextInput value={serverEditor.nisSecondary} spellCheck={false} onChange={(event) => updateServer({ nisSecondary: event.target.value })} /></Field>
                <Field label={isEnglish ? 'Primary NTP' : '主 NTP'}><TextInput value={serverEditor.ntpPrimary} spellCheck={false} onChange={(event) => updateServer({ ntpPrimary: event.target.value })} /></Field>
                <Field label={isEnglish ? 'Secondary NTP' : '备用 NTP'}><TextInput value={serverEditor.ntpSecondary} spellCheck={false} onChange={(event) => updateServer({ ntpSecondary: event.target.value })} /></Field>
                <Field label="POP3"><TextInput value={serverEditor.pop3} spellCheck={false} onChange={(event) => updateServer({ pop3: event.target.value })} /></Field>
                <Field label="SMTP"><TextInput value={serverEditor.smtp} spellCheck={false} onChange={(event) => updateServer({ smtp: event.target.value })} /></Field>
              </div>
            </details>

            <section className="dhcp-section">
              <div className="dhcp-subtable-head">
                <span>{isEnglish ? 'Custom DHCP Options' : '自定义 DHCP 选项'}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={13} />}
                  onClick={() => updateServer({
                    customOptions: [
                      ...serverEditor.customOptions,
                      { key: nextKey('dhcp-option'), name: '', code: '', vendorClass: '', inherited: false, type: 'ascii', values: [] }
                    ]
                  })}
                >
                  {isEnglish ? 'Add Custom Option' : '添加自定义选项'}
                </Button>
              </div>
              {serverEditor.customOptions.length > 0 ? (
                <div className="dhcp-subtable-wrap">
                  <table className="dhcp-subtable dhcp-custom-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Name' : '名称'}</th>
                        <th>{isEnglish ? 'Code' : '代码'}</th>
                        <th>{isEnglish ? 'Type' : '类型'}</th>
                        <th>{isEnglish ? 'Values' : '值'}</th>
                        <th>{isEnglish ? 'Vendor Class Identifier' : '厂商类别标识符'}</th>
                        <th>{isEnglish ? 'Inherited' : '继承'}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {serverEditor.customOptions.map((row) => (
                        <tr key={row.key}>
                          <td><TextInput value={row.name} spellCheck={false} onChange={(event) => updateCustomOption(row.key, { name: event.target.value })} /></td>
                          <td>
                            <TextInput
                              value={row.code}
                              inputMode="numeric"
                              onChange={(event) => {
                                const code = event.target.value.replace(/[^\d]/g, '')
                                updateCustomOption(row.key, code === '43' ? { code } : { code, vendorClass: '' })
                              }}
                            />
                          </td>
                          <td>
                            <SelectInput
                              value={row.type}
                              disabled={row.inherited}
                              onChange={(event) => updateCustomOption(row.key, { type: event.target.value as CustomOptionType, values: [] })}
                            >
                              <option value="ip">IP</option>
                              <option value="ascii">ASCII</option>
                              <option value="hex">HEX</option>
                            </SelectInput>
                          </td>
                          <td>
                            <MultiSelect
                              value={row.values}
                              onChange={(values) => updateCustomOption(row.key, { values })}
                              options={[]}
                              allowCustom
                              exclusiveAny={false}
                              disabled={row.inherited}
                              placeholder={
                                row.type === 'ip'
                                  ? isEnglish ? 'Enter IPv4 address then Enter...' : '输入 IPv4 地址后回车...'
                                  : row.type === 'hex'
                                    ? isEnglish ? 'Enter hex value then Enter...' : '输入十六进制值后回车...'
                                    : isEnglish ? 'Enter text value then Enter...' : '输入文本值后回车...'
                              }
                            />
                          </td>
                          <td>
                            <TextInput
                              value={row.vendorClass}
                              disabled={row.inherited || row.code.trim() !== '43'}
                              spellCheck={false}
                              placeholder={row.code.trim() === '43' ? 'PXEClient' : '—'}
                              onChange={(event) => updateCustomOption(row.key, { vendorClass: event.target.value })}
                            />
                          </td>
                          <td><Checkbox checked={row.inherited} label={isEnglish ? 'Inherited' : '继承'} onChange={(event) => updateCustomOption(row.key, { inherited: event.target.checked })} /></td>
                          <td><IconButton label={isEnglish ? 'Remove custom option' : '移除自定义选项'} tone="danger" onClick={() => updateServer({ customOptions: serverEditor.customOptions.filter((item) => item.key !== row.key) })}><Trash2 size={14} /></IconButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="dhcp-empty-line">{isEnglish ? 'No custom DHCP options.' : '尚未添加自定义选项。'}</div>}
              <div className="dhcp-custom-note">
                {isEnglish
                  ? 'Codes 1, 3, 4, 6, 15, 41, 44, 69 and 70 are predefined; if a value duplicates the matching existing option you will be asked to confirm. Vendor Class Identifier applies only to code 43.'
                  : '代码 1、3、4、6、15、41、44、69、70 为预定义选项代码；当取值与对应已有选项重复时会提示确认。厂商类别标识符仅适用于代码 43。'}
              </div>
            </section>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>

      <Drawer
        open={relayEditor !== null}
        title={relayEditor ? (relayEditor.isNewRole ? (isEnglish ? 'Add DHCP Relay' : '添加 DHCP 中继') : isEnglish ? `Edit DHCP Relay — ${relayEditor.interfaceName}` : `编辑 DHCP 中继 — ${relayEditor.interfaceName}`) : ''}
        description={isEnglish ? 'The relay role is stored independently from the server role; an IPv4 relay and an IPv4 server cannot share an interface.' : '中继角色与服务器角色分别存储；IPv4 中继与 IPv4 服务器不能配置在同一接口上。'}
        width={900}
        onClose={closeEditors}
        footer={
          relayEditor ? (
            <div className="dhcp-editor-footer">
              <Button variant="secondary" onClick={closeEditors} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" loading={saving} disabled={saving || offline} onClick={() => void saveRelay()}>{isEnglish ? 'Save DHCP Relay' : '保存 DHCP 中继'}</Button>
            </div>
          ) : undefined
        }
      >
        {relayEditor ? (
          <div className="dhcp-editor">
            <section className="dhcp-section">
              <h3>{isEnglish ? 'Interface' : '接口'}</h3>
              <Field label={isEnglish ? 'Interface' : '接口'} required>
                {relayEditor.isNewRole ? (
                  <SelectInput value={relayEditor.interfaceName} onChange={(event) => updateRelay({ interfaceName: event.target.value })}>
                    {[...new Set([relayEditor.interfaceName, ...relayCandidates].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                ) : (
                  <TextInput value={relayEditor.interfaceName} disabled />
                )}
              </Field>
            </section>
            <section className="dhcp-section">
              <h3>DHCPv4</h3>
              <Checkbox checked={relayEditor.ipv4Enabled} label={isEnglish ? 'Enable DHCPv4 Relay' : '启用 DHCPv4 中继'} onChange={(event) => updateRelay({ ipv4Enabled: event.target.checked })} />
              <Field label={isEnglish ? 'DHCPv4 Servers' : 'DHCPv4 服务器'} hint={isEnglish ? 'Up to 8 IPv4 server addresses.' : '最多 8 个 IPv4 服务器地址。'}>
                <MultiSelect value={relayEditor.ipv4Servers} onChange={(ipv4Servers) => updateRelay({ ipv4Servers })} options={[]} allowCustom exclusiveAny={false} disabled={!relayEditor.ipv4Enabled} placeholder={isEnglish ? 'Enter IPv4 address then Enter...' : '输入 IPv4 地址后回车...'} />
              </Field>
            </section>
            <section className="dhcp-section">
              <h3>DHCPv6</h3>
              <Checkbox checked={relayEditor.ipv6Enabled} label={isEnglish ? 'Enable DHCPv6 Relay' : '启用 DHCPv6 中继'} onChange={(event) => updateRelay({ ipv6Enabled: event.target.checked })} />
              <div className="dhcp-subtable-head">
                <span>{isEnglish ? 'DHCPv6 Servers' : 'DHCPv6 服务器'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} disabled={!relayEditor.ipv6Enabled} onClick={() => updateRelay({ ipv6Servers: [...relayEditor.ipv6Servers, { key: nextKey('relay-v6'), address: '', iface: '' }] })}>
                  {isEnglish ? 'Add DHCPv6 Server' : '添加 DHCPv6 服务器'}
                </Button>
              </div>
              {relayEditor.ipv6Servers.length > 0 ? (
                <div className="dhcp-subtable-wrap">
                  <table className="dhcp-subtable">
                    <thead>
                      <tr><th>{isEnglish ? 'Server IPv6 Address' : '服务器 IPv6 地址'}</th><th>{isEnglish ? 'Outgoing Interface' : '出接口'}</th><th /></tr>
                    </thead>
                    <tbody>
                      {relayEditor.ipv6Servers.map((row) => (
                        <tr key={row.key}>
                          <td><TextInput value={row.address} placeholder="2001:db8::10" spellCheck={false} disabled={!relayEditor.ipv6Enabled} onChange={(event) => updateRelay({ ipv6Servers: relayEditor.ipv6Servers.map((item) => item.key === row.key ? { ...item, address: event.target.value } : item) })} /></td>
                          <td>
                            <SelectInput value={row.iface} disabled={!relayEditor.ipv6Enabled} onChange={(event) => updateRelay({ ipv6Servers: relayEditor.ipv6Servers.map((item) => item.key === row.key ? { ...item, iface: event.target.value } : item) })}>
                              <option value="">{isEnglish ? 'Automatic' : '自动'}</option>
                              {[...new Set([row.iface, ...allInterfaceOptions].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                            </SelectInput>
                          </td>
                          <td><IconButton label={isEnglish ? 'Remove DHCPv6 server' : '移除 DHCPv6 服务器'} tone="danger" onClick={() => updateRelay({ ipv6Servers: relayEditor.ipv6Servers.filter((item) => item.key !== row.key) })}><Trash2 size={14} /></IconButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="dhcp-empty-line">{isEnglish ? 'No DHCPv6 servers.' : '尚未添加 DHCPv6 服务器。'}</div>}
            </section>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
