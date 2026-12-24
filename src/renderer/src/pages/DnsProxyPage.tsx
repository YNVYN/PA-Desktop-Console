import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Network, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react'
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
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './DhcpPage.css'
import './DnsProxyPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const VSYS_NAME = 'vsys1'
const ROOT = `/config/devices/entry[@name='${DEVICE_NAME}']`
const SHARED_BASE = `${ROOT}/network/dns-proxy`
const VSYS_BASE = `${ROOT}/vsys/entry[@name='${VSYS_NAME}']/dns-proxy`
const SHARED_STEPS: PathStep[] = [
  { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'dns-proxy' }
]
const VSYS_STEPS: PathStep[] = [
  { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: VSYS_NAME }, { key: 'dns-proxy' }
]
const INTERFACE_STEPS: PathStep[] = [
  { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }
]
const IMPORT_STEPS: PathStep[] = [
  { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: VSYS_NAME }, { key: 'import' }, { key: 'network' }, { key: 'interface' }
]
const PROFILE_STEPS: PathStep[] = [
  { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: VSYS_NAME }, { key: 'server-profile' }, { key: 'dns' }
]

export type DnsProxyLocation = 'shared' | 'vsys'

export interface DnsProxyRuleDraft {
  key: string
  name: string
  cacheable: boolean
  domainNames: string[]
  primary: string
  secondary: string
  serverProfile: string
}

export interface DnsProxyStaticDraft {
  key: string
  name: string
  domain: string
  addresses: string[]
}

export interface DnsProxyEditor {
  isNew: boolean
  originalName: string
  name: string
  location: DnsProxyLocation
  enabled: boolean
  interfaces: string[]
  inheritSource: string
  defaultPrimary: string
  defaultSecondary: string
  serverProfile: string
  domainServers: DnsProxyRuleDraft[]
  staticEntries: DnsProxyStaticDraft[]
  cacheEnabled: boolean
  cacheEdns: boolean
  maxTtlEnabled: boolean
  maxTtl: string
  tcpEnabled: boolean
  tcpMaxPending: string
  udpInterval: string
  udpAttempts: string
  entry: XmlElement | null
}

export interface DnsProxyValidationContext {
  interfaceNames: string[]
  vsysInterfaces: string[]
  serverProfiles: string[]
  existingNames: string[]
}

export function nextKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readBool(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const value = readText(parent, tag)
  if (value === 'yes') return true
  if (value === 'no') return false
  return fallback
}

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readEntries(parent: XmlElement | null | undefined, tag: string): XmlElement[] {
  return (childOf(parent, tag)?.children ?? []).filter(
    (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
  )
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value.trim()) return
  const node = emptyElement(tag)
  node.text = value.trim()
  parent.children.push(node)
}

function setBool(parent: XmlElement, tag: string, value: boolean): void {
  removeChildren(parent, tag)
  const node = emptyElement(tag)
  node.text = value ? 'yes' : 'no'
  parent.children.push(node)
}

function setMemberList(parent: XmlElement, tag: string, values: string[]): void {
  removeChildren(parent, tag)
  const items = values.map((value) => value.trim()).filter(Boolean)
  if (items.length === 0) return
  const node = emptyElement(tag)
  for (const item of items) {
    const member = emptyElement('member')
    member.text = item
    node.children.push(member)
  }
  parent.children.push(node)
}

function validIp(value: string): boolean {
  return ipaddr.isValid(value.trim())
}

function validObjectName(value: string): boolean {
  return value.length >= 1 && value.length <= 31 && /^[A-Za-z0-9._-]+$/.test(value)
}

export function dnsProxyBaseXPath(location: DnsProxyLocation): string {
  return location === 'shared' ? SHARED_BASE : VSYS_BASE
}

export function defaultEditor(location: DnsProxyLocation = 'shared'): Omit<DnsProxyEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    location,
    enabled: true,
    interfaces: [],
    inheritSource: '',
    defaultPrimary: '',
    defaultSecondary: '',
    serverProfile: '',
    domainServers: [],
    staticEntries: [],
    cacheEnabled: true,
    cacheEdns: true,
    maxTtlEnabled: false,
    maxTtl: '',
    tcpEnabled: false,
    tcpMaxPending: '64',
    udpInterval: '2',
    udpAttempts: '5'
  }
}

export function readEditor(entry: XmlElement, location: DnsProxyLocation): Omit<DnsProxyEditor, 'isNew' | 'originalName' | 'location' | 'entry'> {
  const defaultNode = childOf(entry, 'default')
  const cache = childOf(entry, 'cache')
  const maxTtl = childOf(cache, 'max-ttl')
  const tcp = childOf(entry, 'tcp-queries')
  const udp = childOf(entry, 'udp-queries')
  const retries = childOf(udp, 'retries')
  const domainServers = readEntries(entry, 'domain-servers').map((rule) => ({
    key: nextKey('rule'),
    name: rule.attributes.name ?? '',
    cacheable: readBool(rule, 'cacheable', true),
    domainNames: readMembers(rule, 'domain-name'),
    primary: location === 'shared' ? readText(rule, 'primary') : '',
    secondary: location === 'shared' ? readText(rule, 'secondary') : '',
    serverProfile: location === 'vsys' ? readText(rule, 'server-profile') : ''
  }))
  const staticEntries = readEntries(entry, 'static-entries').map((row) => ({
    key: nextKey('static'),
    name: row.attributes.name ?? '',
    domain: readText(row, 'domain'),
    addresses: readMembers(row, 'address')
  }))
  return {
    name: entry.attributes.name ?? '',
    enabled: readBool(entry, 'enabled', true),
    interfaces: readMembers(entry, 'interface'),
    inheritSource: location === 'shared' ? readText(childOf(defaultNode, 'inheritance'), 'source') : '',
    defaultPrimary: location === 'shared' ? readText(defaultNode, 'primary') : '',
    defaultSecondary: location === 'shared' ? readText(defaultNode, 'secondary') : '',
    serverProfile: location === 'vsys' ? readText(entry, 'server-profile') : '',
    domainServers,
    staticEntries,
    cacheEnabled: readBool(cache, 'enabled', true),
    cacheEdns: readBool(cache, 'cache-edns', true),
    maxTtlEnabled: readBool(maxTtl, 'enabled', false),
    maxTtl: readText(maxTtl, 'time-to-live'),
    tcpEnabled: readBool(tcp, 'enabled', false),
    tcpMaxPending: readText(tcp, 'max-pending-requests') || '64',
    udpInterval: readText(retries, 'interval') || '2',
    udpAttempts: readText(retries, 'attempts') || '5'
  }
}

export function validateDnsProxy(editor: DnsProxyEditor, isEnglish: boolean, context: DnsProxyValidationContext): string | null {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Enter a DNS Proxy name.' : '请输入 DNS 代理名称。'
  if (!validObjectName(name)) {
    return isEnglish
      ? 'Name must be 1–31 characters: letters, numbers, dots, underscores or hyphens.'
      : '名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  if (editor.isNew && context.existingNames.some((item) => item.toLowerCase() === name.toLowerCase())) {
    return isEnglish ? 'A DNS Proxy with this name already exists at this location.' : '该位置已存在同名 DNS 代理。'
  }
  if (editor.interfaces.length === 0) return isEnglish ? 'Select at least one interface.' : '请至少选择一个接口。'
  if (context.interfaceNames.length > 0 && editor.interfaces.some((item) => !context.interfaceNames.includes(item))) {
    return isEnglish ? 'One of the selected interfaces does not exist on this device.' : '所选接口不存在于当前设备配置中。'
  }
  if (editor.location === 'vsys') {
    if (editor.interfaces.some((item) => !context.vsysInterfaces.includes(item))) {
      return isEnglish
        ? 'Select only interfaces assigned to this virtual system.'
        : '请仅选择当前虚拟系统已分配的接口。'
    }
  }
  if (editor.location === 'shared') {
    if (!editor.defaultPrimary.trim()) return isEnglish ? 'Enter the default primary DNS server.' : '请填写默认主 DNS 服务器。'
    if (!validIp(editor.defaultPrimary)) return isEnglish ? 'The default primary DNS server must be a valid IP address.' : '默认主 DNS 服务器必须是有效的 IP 地址。'
    if (editor.defaultSecondary.trim() && !validIp(editor.defaultSecondary)) {
      return isEnglish ? 'The default secondary DNS server must be a valid IP address.' : '默认备用 DNS 服务器必须是有效的 IP 地址。'
    }
  } else {
    if (!editor.serverProfile.trim()) return isEnglish ? 'Enter a DNS server profile.' : '请填写 DNS 服务器配置文件。'
    if (context.serverProfiles.length > 0 && !context.serverProfiles.includes(editor.serverProfile.trim())) {
      return isEnglish ? 'Select an existing DNS server profile.' : '所选 DNS 服务器配置文件不存在。'
    }
  }
  const ruleNames = new Set<string>()
  for (const rule of editor.domainServers) {
    const ruleName = rule.name.trim()
    if (!ruleName) return isEnglish ? 'Enter a rule name.' : '请填写规则名称。'
    if (!validObjectName(ruleName)) {
      return isEnglish
        ? 'Rule name must be 1–31 characters: letters, numbers, dots, underscores or hyphens.'
        : '规则名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
    }
    if (ruleNames.has(ruleName.toLowerCase())) return isEnglish ? 'Rule names must be unique.' : '规则名称不能重复。'
    ruleNames.add(ruleName.toLowerCase())
    if (rule.domainNames.length === 0) return isEnglish ? 'Each rule needs at least one domain name.' : '每条规则至少需要一个域名。'
    if (rule.domainNames.some((domain) => !domain.trim() || domain.trim().length > 128 || !/^[A-Za-z0-9_.\-*]+$/.test(domain.trim()))) {
      return isEnglish
        ? 'Domains must be 1–128 characters: letters, numbers, dots, underscores, hyphens or asterisks.'
        : '域名必须是 1–128 个字符，仅支持字母、数字、点、下划线、短横线和星号。'
    }
    if (editor.location === 'shared') {
      if (!rule.primary.trim()) return isEnglish ? 'Each rule needs a primary DNS server.' : '每条规则必须填写主 DNS 服务器。'
      if (!validIp(rule.primary)) return isEnglish ? 'Rule primary DNS server must be a valid IP address.' : '规则主 DNS 服务器必须是有效的 IP 地址。'
      if (rule.secondary.trim() && !validIp(rule.secondary)) {
        return isEnglish ? 'Rule secondary DNS server must be a valid IP address.' : '规则备用 DNS 服务器必须是有效的 IP 地址。'
      }
    } else {
      if (!rule.serverProfile.trim()) return isEnglish ? 'Each rule needs a DNS server profile.' : '每条规则必须填写 DNS 服务器配置文件。'
      if (context.serverProfiles.length > 0 && !context.serverProfiles.includes(rule.serverProfile.trim())) {
        return isEnglish ? 'Select an existing DNS server profile for each rule.' : '每条规则所选的 DNS 服务器配置文件不存在。'
      }
    }
  }
  const staticNames = new Set<string>()
  for (const row of editor.staticEntries) {
    const rowName = row.name.trim()
    if (!rowName) return isEnglish ? 'Enter a static entry name.' : '请填写静态条目名称。'
    if (!validObjectName(rowName)) {
      return isEnglish
        ? 'Static entry name must be 1–31 characters: letters, numbers, dots, underscores or hyphens.'
        : '静态条目名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
    }
    if (staticNames.has(rowName.toLowerCase())) return isEnglish ? 'Static entry names must be unique.' : '静态条目名称不能重复。'
    staticNames.add(rowName.toLowerCase())
    if (!row.domain.trim()) return isEnglish ? 'Enter the static entry domain.' : '请填写静态条目的域名。'
    if (row.domain.trim().length > 255) return isEnglish ? 'The static entry domain can be up to 255 characters.' : '静态条目的域名最多 255 个字符。'
    if (row.addresses.length === 0) return isEnglish ? 'Each static entry needs at least one IP address.' : '每个静态条目至少需要一个 IP 地址。'
    if (row.addresses.some((address) => !validIp(address))) {
      return isEnglish ? 'Static entry addresses must be valid IPv4 or IPv6 addresses.' : '静态条目的 IP 地址必须是有效的 IPv4 或 IPv6 地址。'
    }
  }
  if (editor.maxTtlEnabled) {
    const ttl = editor.maxTtl.trim()
    if (!/^\d+$/.test(ttl) || Number(ttl) < 60 || Number(ttl) > 86400) {
      return isEnglish ? 'Maximum TTL must be an integer from 60 to 86400.' : '最大 TTL 必须是 60–86400 之间的整数。'
    }
  }
  if (!/^\d+$/.test(editor.tcpMaxPending.trim()) || Number(editor.tcpMaxPending) < 64 || Number(editor.tcpMaxPending) > 256) {
    return isEnglish ? 'Maximum pending TCP requests must be an integer from 64 to 256.' : '最大待处理 TCP 请求数必须是 64–256 之间的整数。'
  }
  if (!/^\d+$/.test(editor.udpInterval.trim()) || Number(editor.udpInterval) < 1 || Number(editor.udpInterval) > 30) {
    return isEnglish ? 'UDP retry interval must be an integer from 1 to 30.' : 'UDP 重试间隔必须是 1–30 之间的整数。'
  }
  if (!/^\d+$/.test(editor.udpAttempts.trim()) || Number(editor.udpAttempts) < 1 || Number(editor.udpAttempts) > 30) {
    return isEnglish ? 'UDP retry attempts must be an integer from 1 to 30.' : 'UDP 最大重试次数必须是 1–30 之间的整数。'
  }
  return null
}

export function applyEditor(editor: DnsProxyEditor): XmlElement {
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry')
  entry.attributes.name = editor.name.trim()
  setBool(entry, 'enabled', editor.enabled)
  setMemberList(entry, 'interface', editor.interfaces)
  if (editor.location === 'shared') {
    const defaultNode = emptyElement('default')
    if (editor.inheritSource.trim()) {
      const inheritance = emptyElement('inheritance')
      setText(inheritance, 'source', editor.inheritSource)
      defaultNode.children.push(inheritance)
    }
    setText(defaultNode, 'primary', editor.defaultPrimary)
    setText(defaultNode, 'secondary', editor.defaultSecondary)
    removeChildren(entry, 'default')
    entry.children.push(defaultNode)
  } else {
    setText(entry, 'server-profile', editor.serverProfile)
  }
  removeChildren(entry, 'domain-servers')
  if (editor.domainServers.length > 0) {
    const node = emptyElement('domain-servers')
    for (const row of editor.domainServers) {
      const rule = emptyElement('entry')
      rule.attributes.name = row.name.trim()
      setBool(rule, 'cacheable', row.cacheable)
      setMemberList(rule, 'domain-name', row.domainNames)
      if (editor.location === 'shared') {
        setText(rule, 'primary', row.primary)
        setText(rule, 'secondary', row.secondary)
      } else {
        setText(rule, 'server-profile', row.serverProfile)
      }
      node.children.push(rule)
    }
    entry.children.push(node)
  }
  removeChildren(entry, 'static-entries')
  if (editor.staticEntries.length > 0) {
    const node = emptyElement('static-entries')
    for (const row of editor.staticEntries) {
      const item = emptyElement('entry')
      item.attributes.name = row.name.trim()
      setText(item, 'domain', row.domain)
      setMemberList(item, 'address', row.addresses)
      node.children.push(item)
    }
    entry.children.push(node)
  }
  const cache = emptyElement('cache')
  setBool(cache, 'enabled', editor.cacheEnabled)
  setBool(cache, 'cache-edns', editor.cacheEdns)
  const maxTtl = emptyElement('max-ttl')
  setBool(maxTtl, 'enabled', editor.maxTtlEnabled)
  if (editor.maxTtlEnabled) setText(maxTtl, 'time-to-live', editor.maxTtl)
  cache.children.push(maxTtl)
  removeChildren(entry, 'cache')
  entry.children.push(cache)
  const tcp = emptyElement('tcp-queries')
  setBool(tcp, 'enabled', editor.tcpEnabled)
  setText(tcp, 'max-pending-requests', editor.tcpMaxPending)
  removeChildren(entry, 'tcp-queries')
  entry.children.push(tcp)
  const udp = emptyElement('udp-queries')
  const retries = emptyElement('retries')
  setText(retries, 'interval', editor.udpInterval)
  setText(retries, 'attempts', editor.udpAttempts)
  udp.children.push(retries)
  removeChildren(entry, 'udp-queries')
  entry.children.push(udp)
  return entry
}

function entriesFromNode(node: XmlElement | null): XmlElement[] {
  return (node?.children ?? []).filter(
    (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
  )
}

const INTERFACE_CONTAINERS = new Set([
  'ethernet', 'aggregate-ethernet', 'vlan', 'loopback', 'tunnel', 'sdwan', 'cellular'
])

function collectInterfaceNames(tree: XmlElement | null): string[] {
  const names: string[] = []
  const walk = (node: XmlElement): void => {
    for (const child of node.children) {
      if (child.tag === 'entry' && child.attributes.name) {
        names.push(child.attributes.name)
        continue
      }
      if (INTERFACE_CONTAINERS.has(child.tag) || child.tag === 'units') walk(child)
    }
  }
  if (tree) walk(tree)
  return [...new Set(names)].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

function entryNamesFromNode(node: XmlElement | null): string[] {
  return entriesFromNode(node).map((entry) => entry.attributes.name ?? '').filter(Boolean)
}

export function DnsProxyPage(): JSX.Element {
  const { offline, language, notify, confirm, snapshot } = useApp()
  const isEnglish = language === 'en'
  const multiVsys = Boolean(snapshot.info?.multiVsys)
  const [entries, setEntries] = useState<Array<{ entry: XmlElement; location: DnsProxyLocation }>>([])
  const [interfaceNames, setInterfaceNames] = useState<string[]>([])
  const [vsysInterfaces, setVsysInterfaces] = useState<string[]>([])
  const [serverProfiles, setServerProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<DnsProxyEditor | null>(null)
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
        const missingAsEmpty = (errorValue: unknown) => {
          if (isMissingNodeError(errorValue)) return { raw: '' } as { raw: string }
          throw errorValue
        }
        const [sharedResult, vsysResult, ifResult, importResult, profileResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: SHARED_BASE })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: VSYS_BASE })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${ROOT}/network/interface` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${ROOT}/vsys/entry[@name='${VSYS_NAME}']/import/network/interface` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${ROOT}/vsys/entry[@name='${VSYS_NAME}']/server-profile/dns` })).catch(missingAsEmpty)
        ])
        if (cancelled) return
        const shared = entriesFromNode(parseConfigResponse(sharedResult.raw, SHARED_STEPS)).map((entry) => ({ entry, location: 'shared' as const }))
        const vsys = entriesFromNode(parseConfigResponse(vsysResult.raw, VSYS_STEPS)).map((entry) => ({ entry, location: 'vsys' as const }))
        setEntries([...shared, ...vsys])
        setInterfaceNames(collectInterfaceNames(parseConfigResponse(ifResult.raw, INTERFACE_STEPS)))
        const importNode = parseConfigResponse(importResult.raw, IMPORT_STEPS)
        setVsysInterfaces((importNode?.children ?? [])
          .filter((child) => child.tag === 'member')
          .map((child) => child.text?.trim() ?? '')
          .filter(Boolean)
          .sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
        setServerProfiles(entryNamesFromNode(parseConfigResponse(profileResult.raw, PROFILE_STEPS)))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
        setInterfaceNames([])
        setVsysInterfaces([])
        setServerProfiles([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const locationLabel = (location: DnsProxyLocation): string =>
    location === 'shared' ? (isEnglish ? 'Shared' : '共享') : VSYS_NAME

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => {
      if (left.location !== right.location) return left.location === 'shared' ? -1 : 1
      return (left.entry.attributes.name ?? '').localeCompare(right.entry.attributes.name ?? '', undefined, { numeric: true })
    })
    if (!needle) return sorted
    return sorted.filter(({ entry, location }) => {
      const data = readEditor(entry, location)
      return [
        entry.attributes.name ?? '',
        locationLabel(location),
        data.defaultPrimary,
        data.serverProfile,
        ...data.interfaces,
        ...data.domainServers.flatMap((rule) => [rule.name, ...rule.domainNames, rule.primary, rule.serverProfile]),
        ...data.staticEntries.flatMap((row) => [row.name, row.domain, ...row.addresses])
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query, isEnglish])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor('shared'), entry: null })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: { entry: XmlElement; location: DnsProxyLocation }): void => {
    const name = row.entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      ...readEditor(row.entry, row.location),
      location: row.location,
      entry: cloneElement(row.entry)
    })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<DnsProxyEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this DNS Proxy entry will be lost on close.' : '当前 DNS 代理条目的修改尚未保存，关闭后会丢失。',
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
    const location = editor.location
    const validationError = validateDnsProxy(editor, isEnglish, {
      interfaceNames,
      vsysInterfaces,
      serverProfiles,
      existingNames: entries.filter((row) => row.location === location).map((row) => row.entry.attributes.name ?? '')
    })
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const name = editor.name.trim()
      const entry = applyEditor(editor)
      const base = dnsProxyBaseXPath(location)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: base, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `DNS Proxy “${name}” created (not yet committed).` : `已创建 DNS 代理“${name}”（尚未提交）。`
          : isEnglish ? `DNS Proxy “${name}” saved (not yet committed).` : `已保存 DNS 代理“${name}”（尚未提交）。`,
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

  const removeEntry = async (row: { entry: XmlElement; location: DnsProxyLocation }): Promise<void> => {
    const name = row.entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete DNS Proxy?' : '删除 DNS 代理？',
      message: isEnglish
        ? `Delete “${name}” from ${locationLabel(row.location)}? The change is not committed until you commit the candidate configuration.`
        : `确定从${locationLabel(row.location)}删除“${name}”吗？删除后需提交候选配置才会生效。`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${dnsProxyBaseXPath(row.location)}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `DNS Proxy “${name}” deleted (not yet committed).` : `已删除 DNS 代理“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const availableInterfaces = useMemo(() => {
    if (!editor) return { list: [] as string[], zoneEmpty: false }
    const base = editor.location === 'shared' ? interfaceNames : vsysInterfaces
    const values = new Set(base)
    for (const item of editor.interfaces) values.add(item)
    return {
      list: [...values].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })),
      zoneEmpty: editor.location === 'vsys' && vsysInterfaces.length === 0
    }
  }, [editor, interfaceNames, vsysInterfaces])

  const addRule = (): void => {
    if (!editor) return
    updateEditor({
      domainServers: [
        ...editor.domainServers,
        { key: nextKey('rule'), name: '', cacheable: true, domainNames: [], primary: '', secondary: '', serverProfile: '' }
      ]
    })
  }

  const updateRule = (key: string, patch: Partial<DnsProxyRuleDraft>): void => {
    if (!editor) return
    updateEditor({ domainServers: editor.domainServers.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeRule = (key: string): void => {
    if (!editor) return
    updateEditor({ domainServers: editor.domainServers.filter((row) => row.key !== key) })
  }

  const addStatic = (): void => {
    if (!editor) return
    updateEditor({
      staticEntries: [...editor.staticEntries, { key: nextKey('static'), name: '', domain: '', addresses: [] }]
    })
  }

  const updateStatic = (key: string, patch: Partial<DnsProxyStaticDraft>): void => {
    if (!editor) return
    updateEditor({ staticEntries: editor.staticEntries.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeStatic = (key: string): void => {
    if (!editor) return
    updateEditor({ staticEntries: editor.staticEntries.filter((row) => row.key !== key) })
  }

  return (
    <div className="page dnsproxy-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > DNS Proxy' : '网络 > DNS 代理'}
        title={isEnglish ? 'DNS Proxy' : 'DNS 代理'}
        description={isEnglish ? 'Configure shared and virtual-system DNS proxy objects: listening interfaces, default DNS servers or server profiles, domain rules, static entries, cache and query settings.' : '配置共享与虚拟系统的 DNS 代理：监听接口、默认 DNS 或服务器配置文件、域名规则、静态条目、缓存与查询参数。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />
      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：DNS 代理编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load DNS Proxy entries: ' : 'DNS 代理读取失败：'}
          {error}
          <button type="button" className="text-link dnsproxy-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel dnsproxy-panel">
        <div className="panel-toolbar dnsproxy-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search names, interfaces, domains or profiles...' : '搜索名称、接口、域名或配置文件...'}
          />
          <div className="toolbar-meta dnsproxy-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} DNS Proxy entr${filteredEntries.length === 1 ? 'y' : 'ies'}` : `共 ${filteredEntries.length} 条 DNS 代理`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add DNS Proxy' : '新建 DNS 代理'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Network size={26} />}
            title={query ? (isEnglish ? 'No matching DNS Proxy entries' : '没有匹配的 DNS 代理') : (isEnglish ? 'No DNS Proxy entries yet' : '还没有 DNS 代理条目')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a shared or virtual-system DNS proxy with listening interfaces, default DNS settings or a server profile, domain rules and optional static entries.'
                  : '新建共享或虚拟系统 DNS 代理，配置监听接口、默认 DNS 或服务器配置文件、域名规则与可选静态条目。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add DNS Proxy' : '新建 DNS 代理'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table dnsproxy-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Location' : '位置'}</th>
                  <th>{isEnglish ? 'Status' : '状态'}</th>
                  <th>{isEnglish ? 'Interfaces' : '接口'}</th>
                  <th>{isEnglish ? 'Default DNS / Profile' : '默认 DNS / 配置文件'}</th>
                  <th>{isEnglish ? 'Rules' : '规则'}</th>
                  <th>{isEnglish ? 'Static Entries' : '静态条目'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((row) => {
                  const name = row.entry.attributes.name ?? ''
                  const data = readEditor(row.entry, row.location)
                  return (
                    <tr key={`${row.location}-${name}`}>
                      <td><strong>{name}</strong></td>
                      <td><Badge tone={row.location === 'shared' ? 'blue' : 'violet'}>{locationLabel(row.location)}</Badge></td>
                      <td><Badge tone={data.enabled ? 'green' : 'neutral'}>{data.enabled ? (isEnglish ? 'Enabled' : '启用') : (isEnglish ? 'Disabled' : '禁用')}</Badge></td>
                      <td>{data.interfaces.length > 0 ? data.interfaces.join(', ') : '—'}</td>
                      <td>
                        {row.location === 'shared'
                          ? `${data.defaultPrimary || '—'}${data.defaultSecondary ? ` / ${data.defaultSecondary}` : ''}`
                          : data.serverProfile || '—'}
                      </td>
                      <td>{data.domainServers.length}</td>
                      <td>{data.staticEntries.length}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(row)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(row)} disabled={offline || loading}>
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
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish ? 'Add DNS Proxy' : '新建 DNS 代理'
              : isEnglish ? `Edit DNS Proxy — ${editor.name}` : `编辑 DNS 代理 — ${editor.name}`
            : ''
        }
        description={isEnglish ? 'Shared entries use the network DNS defaults and per-rule primary/secondary servers. Virtual-system entries use DNS server profiles. A listening interface for a virtual system must be assigned to that system.' : '共享条目使用网络级默认 DNS 与规则主/备服务器；虚拟系统条目使用 DNS 服务器配置文件。虚拟系统的监听接口必须已分配给该虚拟系统。'}
        width={1120}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="dnsproxy-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save DNS Proxy' : '保存 DNS 代理'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="dnsproxy-form">
            <section className="dnsproxy-section">
              <div className="dnsproxy-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本设置'}</h3></div>
              <div className="dnsproxy-grid">
                <Field label={isEnglish ? 'Name' : '名称'} required hint={isEnglish ? '1–31 characters: letters, numbers, dots, underscores or hyphens.' : '1–31 个字符，支持字母、数字、点、下划线和短横线。'}>
                  <TextInput
                    value={editor.name}
                    disabled={!editor.isNew}
                    maxLength={31}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                {multiVsys ? (
                  <Field label={isEnglish ? 'Location' : '位置'} hint={isEnglish ? 'Where the object is stored; cannot be changed after creation.' : '对象存储位置；创建后不可更改。'}>
                    <SelectInput
                      value={editor.location}
                      disabled={!editor.isNew}
                      onChange={(event) => updateEditor({ location: event.target.value === 'vsys' ? 'vsys' : 'shared', interfaces: [] })}
                    >
                      <option value="shared">{isEnglish ? 'Shared' : '共享'}</option>
                      <option value="vsys">{isEnglish ? `${VSYS_NAME} (Virtual System)` : `${VSYS_NAME}（虚拟系统）`}</option>
                    </SelectInput>
                  </Field>
                ) : null}
              </div>
              <Checkbox checked={editor.enabled} label={isEnglish ? 'Enable DNS Proxy' : '启用 DNS 代理'} onChange={(event) => updateEditor({ enabled: event.target.checked })} />
            </section>

            <section className="dnsproxy-section">
              <div className="dnsproxy-section-head">
                <div>
                  <h3>{isEnglish ? 'Listening Interfaces' : '监听接口'}</h3>
                  <p>{isEnglish ? 'Interfaces on which DNS requests are processed.' : '在这些接口上处理 DNS 请求。'}</p>
                </div>
              </div>
              <Field label={isEnglish ? 'Interfaces' : '接口'} required hint={availableInterfaces.zoneEmpty ? (isEnglish ? 'No interfaces are assigned to this virtual system yet.' : '当前虚拟系统尚未分配接口。') : undefined}>
                <MultiSelect
                  value={editor.interfaces}
                  onChange={(interfaces) => updateEditor({ interfaces })}
                  options={availableInterfaces.list}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Select interfaces...' : '选择接口...'}
                />
              </Field>
              {availableInterfaces.zoneEmpty ? (
                <Notice tone="warning">
                  {isEnglish ? 'No interface is assigned to this virtual system. Assign interfaces to the virtual system before saving a virtual-system DNS Proxy entry.' : '当前虚拟系统尚未分配接口。保存虚拟系统 DNS 代理前，请先将接口分配到该虚拟系统。'}
                </Notice>
              ) : null}
            </section>

            {editor.location === 'shared' ? (
              <section className="dnsproxy-section">
                <div className="dnsproxy-section-head">
                  <div>
                    <h3>{isEnglish ? 'Default DNS Servers' : '默认 DNS 服务器'}</h3>
                    <p>{isEnglish ? 'Used for domains without a matching DNS Proxy rule.' : '用于没有匹配 DNS 代理规则的域名。'}</p>
                  </div>
                </div>
                <div className="dnsproxy-grid">
                  <Field label={isEnglish ? 'Inheritance Source' : '继承来源'} hint={isEnglish ? 'Optional dynamic source such as an interface.' : '可选的动态来源，例如接口。'}>
                    <TextInput value={editor.inheritSource} spellCheck={false} placeholder="ethernet1/1" onChange={(event) => updateEditor({ inheritSource: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Primary DNS' : '主 DNS'} required>
                    <TextInput value={editor.defaultPrimary} spellCheck={false} placeholder="8.8.8.8" onChange={(event) => updateEditor({ defaultPrimary: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Secondary DNS' : '备用 DNS'}>
                    <TextInput value={editor.defaultSecondary} spellCheck={false} placeholder="8.8.4.4" onChange={(event) => updateEditor({ defaultSecondary: event.target.value })} />
                  </Field>
                </div>
              </section>
            ) : (
              <section className="dnsproxy-section">
                <div className="dnsproxy-section-head">
                  <div>
                    <h3>{isEnglish ? 'DNS Server Profile' : 'DNS 服务器配置文件'}</h3>
                    <p>{isEnglish ? 'Default server profile used by this virtual-system DNS Proxy.' : '当前虚拟系统 DNS 代理使用的默认服务器配置文件。'}</p>
                  </div>
                </div>
                <Field label={isEnglish ? 'Server Profile' : '服务器配置文件'} required hint={serverProfiles.length > 0 ? (isEnglish ? `${serverProfiles.length} profile(s) available; type or choose one.` : `共有 ${serverProfiles.length} 个可用配置文件，可输入或选择。`) : (isEnglish ? 'Enter the name of a DNS server profile.' : '输入 DNS 服务器配置文件名称。')}>
                  <TextInput
                    value={editor.serverProfile}
                    list="dnsproxy-profile-options"
                    spellCheck={false}
                    placeholder={serverProfiles[0] ?? 'dns-profile'}
                    onChange={(event) => updateEditor({ serverProfile: event.target.value })}
                  />
                </Field>
                <datalist id="dnsproxy-profile-options">
                  {serverProfiles.map((name) => <option key={name} value={name} />)}
                </datalist>
              </section>
            )}

            <section className="dnsproxy-section">
              <div className="dnsproxy-section-head">
                <div>
                  <h3>{isEnglish ? 'DNS Proxy Rules' : 'DNS 代理规则'}</h3>
                  <p>{isEnglish ? 'Forward matching domains to the specified DNS servers or server profiles.' : '将匹配域名转发到指定的 DNS 服务器或服务器配置文件。'}</p>
                </div>
                <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addRule}>
                  {isEnglish ? 'Add Rule' : '添加规则'}
                </Button>
              </div>
              {editor.domainServers.length === 0 ? (
                <div className="dnsproxy-empty">{isEnglish ? 'No DNS Proxy rules.' : '尚未添加 DNS 代理规则。'}</div>
              ) : (
                <div className="dnsproxy-table-wrap">
                  <table className="dnsproxy-edit-table dnsproxy-rule-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Rule Name' : '规则名称'}</th>
                        <th>{isEnglish ? 'Cache' : '缓存'}</th>
                        <th>{isEnglish ? 'Domain Names' : '域名'}</th>
                        {editor.location === 'shared' ? (
                          <>
                            <th>{isEnglish ? 'Primary DNS' : '主 DNS'}</th>
                            <th>{isEnglish ? 'Secondary DNS' : '备用 DNS'}</th>
                          </>
                        ) : (
                          <th>{isEnglish ? 'Server Profile' : '服务器配置文件'}</th>
                        )}
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.domainServers.map((rule) => (
                        <tr key={rule.key}>
                          <td>
                            <TextInput
                              value={rule.name}
                              maxLength={31}
                              spellCheck={false}
                              aria-label={isEnglish ? 'Rule name' : '规则名称'}
                              placeholder="corp"
                              onChange={(event) => updateRule(rule.key, { name: event.target.value })}
                            />
                          </td>
                          <td className="dnsproxy-check-cell">
                            <input
                              type="checkbox"
                              checked={rule.cacheable}
                              aria-label={isEnglish ? 'Cache this rule' : '可缓存'}
                              onChange={(event) => updateRule(rule.key, { cacheable: event.target.checked })}
                            />
                          </td>
                          <td>
                            <MultiSelect
                              value={rule.domainNames}
                              onChange={(domainNames) => updateRule(rule.key, { domainNames })}
                              options={[]}
                              allowCustom
                              exclusiveAny={false}
                              placeholder={isEnglish ? 'Enter domain then Enter...' : '输入域名后回车...'}
                            />
                          </td>
                          {editor.location === 'shared' ? (
                            <>
                              <td>
                                <TextInput
                                  value={rule.primary}
                                  spellCheck={false}
                                  aria-label={isEnglish ? 'Rule primary DNS' : '规则主 DNS'}
                                  placeholder="10.0.0.1"
                                  onChange={(event) => updateRule(rule.key, { primary: event.target.value })}
                                />
                              </td>
                              <td>
                                <TextInput
                                  value={rule.secondary}
                                  spellCheck={false}
                                  aria-label={isEnglish ? 'Rule secondary DNS' : '规则备用 DNS'}
                                  placeholder="10.0.0.2"
                                  onChange={(event) => updateRule(rule.key, { secondary: event.target.value })}
                                />
                              </td>
                            </>
                          ) : (
                            <td>
                              <TextInput
                                value={rule.serverProfile}
                                list="dnsproxy-profile-options"
                                spellCheck={false}
                                aria-label={isEnglish ? 'Rule server profile' : '规则服务器配置文件'}
                                placeholder="dns-profile"
                                onChange={(event) => updateRule(rule.key, { serverProfile: event.target.value })}
                              />
                            </td>
                          )}
                          <td className="dnsproxy-remove-cell">
                            <IconButton label={isEnglish ? 'Remove rule' : '删除规则'} tone="danger" onClick={() => removeRule(rule.key)}>
                              <X size={15} />
                            </IconButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="dnsproxy-section">
              <div className="dnsproxy-section-head">
                <div>
                  <h3>{isEnglish ? 'Static DNS Entries' : '静态 DNS 条目'}</h3>
                  <p>{isEnglish ? 'Resolve specific fully qualified domain names to individual IP addresses.' : '将指定完整域名解析为固定 IP 地址。'}</p>
                </div>
                <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addStatic}>
                  {isEnglish ? 'Add Static Entry' : '添加静态条目'}
                </Button>
              </div>
              {editor.staticEntries.length === 0 ? (
                <div className="dnsproxy-empty">{isEnglish ? 'No static DNS entries.' : '尚未添加静态 DNS 条目。'}</div>
              ) : (
                <div className="dnsproxy-table-wrap">
                  <table className="dnsproxy-edit-table dnsproxy-static-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Entry Name' : '条目名称'}</th>
                        <th>{isEnglish ? 'Domain' : '域名'}</th>
                        <th>{isEnglish ? 'IP Addresses' : 'IP 地址'}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.staticEntries.map((row) => (
                        <tr key={row.key}>
                          <td>
                            <TextInput
                              value={row.name}
                              maxLength={31}
                              spellCheck={false}
                              aria-label={isEnglish ? 'Static entry name' : '静态条目名称'}
                              placeholder="host1"
                              onChange={(event) => updateStatic(row.key, { name: event.target.value })}
                            />
                          </td>
                          <td>
                            <TextInput
                              value={row.domain}
                              spellCheck={false}
                              aria-label={isEnglish ? 'Static entry domain' : '静态条目域名'}
                              placeholder="host1.example.com"
                              onChange={(event) => updateStatic(row.key, { domain: event.target.value })}
                            />
                          </td>
                          <td>
                            <MultiSelect
                              value={row.addresses}
                              onChange={(addresses) => updateStatic(row.key, { addresses })}
                              options={[]}
                              allowCustom
                              exclusiveAny={false}
                              placeholder={isEnglish ? 'Enter IP then Enter...' : '输入 IP 后回车...'}
                            />
                          </td>
                          <td className="dnsproxy-remove-cell">
                            <IconButton label={isEnglish ? 'Remove static entry' : '删除静态条目'} tone="danger" onClick={() => removeStatic(row.key)}>
                              <X size={15} />
                            </IconButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="dnsproxy-section">
              <div className="dnsproxy-section-head">
                <div>
                  <h3>{isEnglish ? 'Cache and Query Settings' : '缓存与查询设置'}</h3>
                  <p>{isEnglish ? 'Control DNS caching and TCP/UDP forwarding behavior.' : '控制 DNS 缓存及 TCP/UDP 转发行为。'}</p>
                </div>
              </div>
              <h4 className="dnsproxy-subhead">{isEnglish ? 'Cache' : '缓存'}</h4>
              <div className="dnsproxy-option-row">
                <Checkbox checked={editor.cacheEnabled} label={isEnglish ? 'Enable Cache' : '启用缓存'} onChange={(event) => updateEditor({ cacheEnabled: event.target.checked })} />
                <Checkbox checked={editor.cacheEdns} label={isEnglish ? 'Cache EDNS Responses' : '缓存 EDNS 响应'} onChange={(event) => updateEditor({ cacheEdns: event.target.checked })} />
                <Checkbox checked={editor.maxTtlEnabled} label={isEnglish ? 'Enable Max TTL' : '启用最大 TTL'} onChange={(event) => updateEditor({ maxTtlEnabled: event.target.checked })} />
              </div>
              <div className="dnsproxy-grid">
                <Field label={isEnglish ? 'Max TTL (seconds)' : '最大 TTL（秒）'} hint={isEnglish ? '60–86400 seconds when enabled.' : '启用时范围为 60–86400 秒。'}>
                  <TextInput
                    value={editor.maxTtl}
                    disabled={!editor.maxTtlEnabled}
                    spellCheck={false}
                    placeholder="3600"
                    onChange={(event) => updateEditor({ maxTtl: event.target.value })}
                  />
                </Field>
              </div>
              <h4 className="dnsproxy-subhead">{isEnglish ? 'Protocol Queries' : '协议查询'}</h4>
              <div className="dnsproxy-option-row">
                <Checkbox checked={editor.tcpEnabled} label={isEnglish ? 'Enable TCP Queries' : '启用 TCP 查询'} onChange={(event) => updateEditor({ tcpEnabled: event.target.checked })} />
              </div>
              <div className="dnsproxy-grid">
                <Field label={isEnglish ? 'Max Pending TCP Requests' : '最大待处理 TCP 请求数'} hint={isEnglish ? '64–256.' : '范围 64–256。'}>
                  <TextInput value={editor.tcpMaxPending} spellCheck={false} placeholder="64" onChange={(event) => updateEditor({ tcpMaxPending: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'UDP Retry Interval (seconds)' : 'UDP 重试间隔（秒）'} hint={isEnglish ? '1–30 seconds.' : '范围 1–30 秒。'}>
                  <TextInput value={editor.udpInterval} spellCheck={false} placeholder="2" onChange={(event) => updateEditor({ udpInterval: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'UDP Max Retry Attempts' : 'UDP 最大重试次数'} hint={isEnglish ? '1–30 attempts.' : '范围 1–30 次。'}>
                  <TextInput value={editor.udpAttempts} spellCheck={false} placeholder="5" onChange={(event) => updateEditor({ udpAttempts: event.target.value })} />
                </Field>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="dnsproxy-editor-note">
              {isEnglish
                ? 'DNS Proxy entries are stored separately for shared and virtual-system scope. The entry name and location cannot be changed after creation; delete and recreate the object to rename or move it.'
                : 'DNS 代理条目按共享与虚拟系统范围分别存储。创建后名称与位置不可更改；如需重命名或移动，请删除后重新创建。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
