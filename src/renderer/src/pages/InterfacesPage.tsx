import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Cable,
  ChevronRight,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Router,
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
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Modal,
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './InterfacesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const INTERFACE_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'interface' }
]
const INTERFACE_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`
const VR_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'virtual-router' }
]
const VR_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/virtual-router`
const ZONE_KINDS = ['layer3', 'layer2', 'virtual-wire', 'tap'] as const
type ZoneKind = (typeof ZONE_KINDS)[number]
export interface ZoneRow {
  name: string
  type: ZoneKind
  entry: XmlElement
}
export interface VrRow {
  name: string
  entry: XmlElement
}

export type KindId = 'ethernet' | 'aggregate-ethernet' | 'vlan' | 'loopback' | 'tunnel' | 'sdwan'
export type ModeId = 'layer3' | 'layer2' | 'virtual-wire' | 'tap' | 'ha' | 'decrypt-mirror' | 'aggregate'

export interface KindDef {
  id: KindId
  xmlKey: KindId
  title: string
  titleEn: string
  addLabel: string
  units: boolean
  supportsMode: boolean
  valueLabel: string
  valueHint: string
  valueMin: number
  valueMax: number
  valueName: (value: number) => string
  namePattern: RegExp
  formatter: string
}

export const MODE_OPTIONS: Array<{ id: ModeId; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { id: 'layer3', label: 'Layer3 路由接口', labelEn: 'Layer3 Routed', hint: '最常用；配置 IPv4 地址并参与路由', hintEn: 'Most common; configure IPv4 addresses and route traffic' },
  { id: 'layer2', label: 'Layer2 交换接口', labelEn: 'Layer2 Switched', hint: '二层接口；通过 VLAN 单元接入网络', hintEn: 'Layer2 interface; connects through VLAN units' },
  { id: 'virtual-wire', label: 'Virtual Wire 虚拟线', labelEn: 'Virtual Wire', hint: '透明串接在两个接口之间', hintEn: 'Transparently bridges two interfaces' },
  { id: 'tap', label: 'Tap 镜像监控', labelEn: 'Tap', hint: '将流量镜像到监控接口', hintEn: 'Mirrors traffic to a monitoring interface' },
  { id: 'ha', label: 'HA 高可用', labelEn: 'HA', hint: '用于高可用心跳或 HA 链路', hintEn: 'Used for HA heartbeat or HA links' },
  { id: 'decrypt-mirror', label: 'Decrypt Mirror', labelEn: 'Decrypt Mirror', hint: '镜像解密后的流量', hintEn: 'Mirrors decrypted traffic' }
]

export const MODE_LABELS: Record<string, string> = {
  layer3: 'Layer3',
  layer2: 'Layer2',
  'virtual-wire': 'Virtual Wire',
  tap: 'Tap',
  ha: 'HA',
  'decrypt-mirror': 'Decrypt Mirror',
  aggregate: '聚合成员',
  units: '逻辑接口',
  '': '未识别'
}

export const MODE_LABELS_EN: Record<string, string> = {
  layer3: 'Layer3',
  layer2: 'Layer2',
  'virtual-wire': 'Virtual Wire',
  tap: 'Tap',
  ha: 'HA',
  'decrypt-mirror': 'Decrypt Mirror',
  aggregate: 'Aggregate Member',
  units: 'Logical Interface',
  '': 'Unknown'
}

const MODE_TONES: Record<string, 'blue' | 'green' | 'amber' | 'violet' | 'neutral' | 'red'> = {
  layer3: 'green',
  layer2: 'blue',
  'virtual-wire': 'violet',
  tap: 'amber',
  ha: 'red',
  'decrypt-mirror': 'violet',
  aggregate: 'neutral'
}

export const KIND_DEFS: KindDef[] = [
  {
    id: 'ethernet',
    xmlKey: 'ethernet',
    title: '以太网',
    titleEn: 'Ethernet',
    addLabel: '添加以太网接口',
    units: false,
    supportsMode: true,
    valueLabel: '接口槽位',
    valueHint: '系统会按槽位自动生成接口名，例如 ethernet1/3，无需手动输入名称。',
    valueMin: 1,
    valueMax: 64,
    valueName: (value) => `ethernet1/${value}`,
    namePattern: /^ethernet1\/(\d+)$/,
    formatter: 'ethernet1/<槽位>'
  },
  {
    id: 'aggregate-ethernet',
    xmlKey: 'aggregate-ethernet',
    title: '聚合以太网',
    titleEn: 'Aggregate Ethernet',
    addLabel: '添加聚合以太网接口',
    units: false,
    supportsMode: true,
    valueLabel: '聚合组编号',
    valueHint: '系统会自动生成接口名，例如 ae2。',
    valueMin: 1,
    valueMax: 64,
    valueName: (value) => `ae${value}`,
    namePattern: /^ae(\d+)$/,
    formatter: 'ae<编号>'
  },
  {
    id: 'vlan',
    xmlKey: 'vlan',
    title: 'VLAN',
    titleEn: 'VLAN',
    addLabel: '添加 VLAN 接口',
    units: true,
    supportsMode: false,
    valueLabel: 'VLAN ID',
    valueHint: 'VLAN ID 范围 1–4094，系统会自动生成接口名 vlan.<VLAN ID>。',
    valueMin: 1,
    valueMax: 4094,
    valueName: (value) => `vlan.${value}`,
    namePattern: /^vlan\.(\d+)$/,
    formatter: 'vlan.<ID>'
  },
  {
    id: 'loopback',
    xmlKey: 'loopback',
    title: '回环',
    titleEn: 'Loopback',
    addLabel: '添加回环接口',
    units: true,
    supportsMode: false,
    valueLabel: '接口编号',
    valueHint: '系统会自动生成接口名，例如 loopback.2。',
    valueMin: 1,
    valueMax: 64,
    valueName: (value) => `loopback.${value}`,
    namePattern: /^loopback\.(\d+)$/,
    formatter: 'loopback.<编号>'
  },
  {
    id: 'tunnel',
    xmlKey: 'tunnel',
    title: '隧道',
    titleEn: 'Tunnel',
    addLabel: '添加隧道接口',
    units: true,
    supportsMode: false,
    valueLabel: '接口编号',
    valueHint: '系统会自动生成接口名，例如 tunnel.2。',
    valueMin: 1,
    valueMax: 64,
    valueName: (value) => `tunnel.${value}`,
    namePattern: /^tunnel\.(\d+)$/,
    formatter: 'tunnel.<编号>'
  },
  {
    id: 'sdwan',
    xmlKey: 'sdwan',
    title: 'SD-WAN',
    titleEn: 'SD-WAN',
    addLabel: '添加 SD-WAN 接口',
    units: true,
    supportsMode: false,
    valueLabel: '接口编号',
    valueHint: '系统会自动生成接口名，例如 sdwan.2。',
    valueMin: 1,
    valueMax: 64,
    valueName: (value) => `sdwan.${value}`,
    namePattern: /^sdwan\.(\d+)$/,
    formatter: 'sdwan.<编号>'
  }
]

export const KIND_BY_ID: Record<KindId, KindDef> = Object.fromEntries(
  KIND_DEFS.map((def) => [def.id, def])
) as Record<KindId, KindDef>

export type Ipv4Mode = 'static' | 'dhcp' | 'pppoe'
export type PppoeAuth = 'PAP' | 'CHAP' | 'auto'
export type SdwanProtocol = 'none' | 'ipv4' | 'ipv6'
export type Ipv6Mode = 'disabled' | 'static' | 'dhcp' | 'pppoe' | 'inherited'

export interface EditorState {
  kind: KindId
  isNew: boolean
  name: string
  mode: string
  entry: XmlElement
  ipEntries: XmlElement[]
  mtu: string
  comment: string
  zone?: string
  virtualRouter?: string
  ipMode?: Ipv4Mode
  ipv6Mode?: Ipv6Mode
  ipv6Entries?: XmlElement[]
  ipv6DhcpAcceptRaRoute?: boolean
  ipv6DhcpDefaultRouteMetric?: string
  arpEntries?: XmlElement[]
  ndpProxyEnabled?: boolean
  ndpProxyAddresses?: XmlElement[]
  dhcpEnable?: boolean
  dhcpCreateDefaultRoute?: boolean
  dhcpSendHostname?: boolean
  dhcpHostname?: string
  dhcpDefaultRouteMetric?: string
  pppoeEnable?: boolean
  pppoeAuthentication?: PppoeAuth
  pppoeUsername?: string
  pppoePassword?: string
  pppoePasswordPresent?: boolean
  pppoeAccessConcentrator?: string
  pppoeService?: string
  pppoeCreateDefaultRoute?: boolean
  pppoeDefaultRouteMetric?: string
  interfaceMgmtProfile?: string
  netflowProfile?: string
  lldpEnabled?: boolean
  lldpProfile?: string
  mssAdjustEnabled?: boolean
  mssIpv4?: string
  mssIpv6?: string
  linkState?: 'auto' | 'up' | 'down'
  sdwanProtocol?: SdwanProtocol
  sdwanInterfaces?: string[]
  sdwanLinkTag?: string
  sdwanClusterName?: string
  sdwanLinkEnabled?: boolean
  sdwanLinkIpv6?: boolean
  sdwanLinkProfile?: string
}

export function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function ensureChild(parent: XmlElement, tag: string): XmlElement {
  const existing = childOf(parent, tag)
  if (existing) return existing
  const created = emptyElement(tag)
  parent.children.push(created)
  return created
}

function setElementText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const child = emptyElement(tag)
  child.text = trimmed
  parent.children.push(child)
}

export function readElementText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

export function readMode(entry: XmlElement): string {
  for (const mode of MODE_OPTIONS) {
    if (childOf(entry, mode.id)) return mode.id
  }
  if (childOf(entry, 'aggregate-group')) return 'aggregate'
  return ''
}

export function collectionPath(def: KindDef): string {
  return def.units
    ? `${INTERFACE_BASE_XPATH}/${def.id}/units`
    : `${INTERFACE_BASE_XPATH}/${def.id}`
}

export function entryXPath(def: KindDef, name: string): string {
  return `${collectionPath(def)}/entry[@name='${name.replace(/'/g, "&apos;")}']`
}

export function entriesForKind(tree: XmlElement, def: KindDef): XmlElement[] {
  const kindNode = childOf(tree, def.id)
  if (!kindNode) return []
  const parent = def.units ? childOf(kindNode, 'units') : kindNode
  return (parent?.children ?? []).filter(
    (child) => child.tag === 'entry' && Boolean(child.attributes.name)
  )
}

export function isLayer3Like(mode: string, def: KindDef): boolean {
  return !def.supportsMode || mode === 'layer3'
}

/** SD-WAN logical units do not have an IP/MTU branch. */
export function usesLayer3Config(mode: string, def: KindDef): boolean {
  if (def.id === 'sdwan') return false
  return isLayer3Like(mode, def)
}

export function ipv4ModesFor(def: KindDef): Ipv4Mode[] {
  if (def.id === 'ethernet') return ['static', 'dhcp', 'pppoe']
  if (def.id === 'aggregate-ethernet' || def.id === 'vlan') return ['static', 'dhcp']
  if (def.id === 'loopback' || def.id === 'tunnel') return ['static']
  return []
}

export function supportsArpNdp(def: KindDef): boolean {
  return def.id === 'ethernet' || def.id === 'aggregate-ethernet' || def.id === 'vlan'
}

export function supportsSdwanLink(def: KindDef): boolean {
  return def.id === 'ethernet' || def.id === 'aggregate-ethernet'
}

export function isSwitchAdvancedMode(mode: string): boolean {
  return mode === 'layer2' || mode === 'virtual-wire' || mode === 'tap'
}

export function supportsLldp(def: KindDef): boolean {
  return def.id === 'ethernet' || def.id === 'aggregate-ethernet'
}

export function supportsTcpMss(def: KindDef): boolean {
  return def.id === 'ethernet' || def.id === 'aggregate-ethernet' || def.id === 'vlan' || def.id === 'loopback'
}

export function layer3Parent(entry: XmlElement, def: KindDef, mode: string): XmlElement | null {
  if (!usesLayer3Config(mode, def)) return null
  return def.supportsMode ? childOf(entry, 'layer3') : entry
}

function readBool(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const node = childOf(parent, tag)
  if (!node) return fallback
  const value = node.text?.trim()
  if (!value) return fallback
  return value !== 'no'
}

function setYesNo(parent: XmlElement, tag: string, value: boolean): void {
  setElementText(parent, tag, value ? 'yes' : 'no')
}

function readMemberValues(parent: XmlElement | null | undefined, tag: string): string[] {
  const node = childOf(parent, tag)
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function setMemberValues(parent: XmlElement, tag: string, values: string[], keepEmpty: boolean): void {
  removeChildren(parent, tag)
  if (values.length === 0 && !keepEmpty) return
  const node = emptyElement(tag)
  for (const value of values) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}

function replaceChild(parent: XmlElement, tag: string, node: XmlElement | null): void {
  removeChildren(parent, tag)
  if (node) parent.children.push(node)
}

function readIpModeFromParent(parent: XmlElement | null): Ipv4Mode {
  if (!parent) return 'static'
  if (childOf(parent, 'dhcp-client')) return 'dhcp'
  if (childOf(parent, 'pppoe')) return 'pppoe'
  return 'static'
}

function readIpv4Mode(entry: XmlElement, def: KindDef, mode: string): Ipv4Mode | undefined {
  if (!usesLayer3Config(mode, def)) return undefined
  return readIpModeFromParent(layer3Parent(entry, def, mode))
}

export function defaultAdvancedEditor(def: KindDef): Partial<EditorState> {
  const base: Partial<EditorState> = {
    ipMode: 'static',
    ipv6Mode: 'disabled',
    ipv6Entries: [],
    ipv6DhcpAcceptRaRoute: true,
    ipv6DhcpDefaultRouteMetric: '10',
    arpEntries: [],
    ndpProxyEnabled: false,
    ndpProxyAddresses: [],
    dhcpEnable: true,
    dhcpCreateDefaultRoute: true,
    dhcpSendHostname: false,
    dhcpHostname: '',
    dhcpDefaultRouteMetric: '10',
    pppoeEnable: true,
    pppoeAuthentication: 'PAP',
    pppoeUsername: '',
    pppoePassword: '',
    pppoePasswordPresent: false,
    pppoeAccessConcentrator: '',
    pppoeService: '',
    pppoeCreateDefaultRoute: true,
    pppoeDefaultRouteMetric: '10',
    interfaceMgmtProfile: '',
    netflowProfile: '',
    lldpEnabled: false,
    lldpProfile: '',
    mssAdjustEnabled: false,
    mssIpv4: '40',
    mssIpv6: '60',
    sdwanLinkEnabled: false,
    sdwanLinkIpv6: false,
    sdwanLinkProfile: ''
  }
  if (def.id === 'ethernet') base.linkState = 'auto'
  if (def.id === 'sdwan') {
    base.sdwanProtocol = 'none'
    base.sdwanInterfaces = []
    base.sdwanLinkTag = ''
    base.sdwanClusterName = ''
  }
  return base
}

export function readAdvancedEditor(entry: XmlElement, def: KindDef, mode: string): Partial<EditorState> {
  const base: Partial<EditorState> = {}
  if (def.id === 'ethernet') {
    const linkState = readElementText(entry, 'link-state')
    base.linkState = linkState === 'up' || linkState === 'down' ? linkState : 'auto'
  }
  if (def.id === 'sdwan') {
    const protocol = readElementText(entry, 'protocol')
    base.sdwanProtocol = protocol === 'ipv4' || protocol === 'ipv6' ? protocol : 'none'
    base.sdwanInterfaces = readMemberValues(entry, 'interface')
    base.sdwanLinkTag = readElementText(entry, 'link-tag')
    base.sdwanClusterName = readElementText(entry, 'cluster-name')
    return base
  }
  if (def.supportsMode && isSwitchAdvancedMode(mode)) {
    const branch = childOf(entry, mode)
    base.netflowProfile = readElementText(branch, 'netflow-profile')
    if (mode !== 'tap') {
      const lldp = childOf(branch, 'lldp')
      base.lldpEnabled = readBool(lldp, 'enable', false)
      base.lldpProfile = readElementText(lldp, 'profile')
    }
    return base
  }
  if (!usesLayer3Config(mode, def)) return base
  const parent = layer3Parent(entry, def, mode)
  if (!parent) return base
  const ipMode = readIpModeFromParent(parent)
  base.ipMode = ipMode
  const ipv6 = childOf(parent, 'ipv6')
  if (!ipv6) {
    base.ipv6Mode = 'disabled'
    base.ipv6Entries = []
    base.ipv6DhcpAcceptRaRoute = true
    base.ipv6DhcpDefaultRouteMetric = '10'
  } else {
    let ipv6Mode: Ipv6Mode = 'static'
    if (childOf(ipv6, 'dhcp-client')) ipv6Mode = 'dhcp'
    else if (childOf(ipv6, 'pppoe')) ipv6Mode = 'pppoe'
    else if (childOf(ipv6, 'inherited')) ipv6Mode = 'inherited'
    else if (!readBool(ipv6, 'enabled', false) && !childOf(ipv6, 'address')) ipv6Mode = 'disabled'
    base.ipv6Mode = ipv6Mode
    base.ipv6Entries = ((childOf(ipv6, 'address')?.children ?? []).filter((child) => child.tag === 'entry')).map((child) => cloneElement(child))
    const dhcp6 = childOf(ipv6, 'dhcp-client')
    base.ipv6DhcpAcceptRaRoute = readBool(dhcp6, 'accept-ra-route', true)
    base.ipv6DhcpDefaultRouteMetric = readElementText(dhcp6, 'default-route-metric') || '10'
  }
  if (supportsArpNdp(def)) {
    base.arpEntries = ((childOf(parent, 'arp')?.children ?? []).filter((child) => child.tag === 'entry')).map((child) => cloneElement(child))
    const ndp = childOf(parent, 'ndp-proxy')
    base.ndpProxyEnabled = readBool(ndp, 'enabled', false)
    base.ndpProxyAddresses = ((childOf(ndp, 'address')?.children ?? []).filter((child) => child.tag === 'entry')).map((child) => cloneElement(child))
  }
  const dhcp = childOf(parent, 'dhcp-client')
  base.dhcpEnable = readBool(dhcp, 'enable', true)
  base.dhcpCreateDefaultRoute = readBool(dhcp, 'create-default-route', true)
  base.dhcpDefaultRouteMetric = readElementText(dhcp, 'default-route-metric') || '10'
  const sendHostname = childOf(dhcp, 'send-hostname')
  base.dhcpSendHostname = readBool(sendHostname, 'enable', false)
  base.dhcpHostname = readElementText(sendHostname, 'hostname')
  const pppoe = childOf(parent, 'pppoe')
  const auth = readElementText(pppoe, 'authentication')
  base.pppoeEnable = readBool(pppoe, 'enable', true)
  base.pppoeAuthentication = auth === 'CHAP' || auth === 'auto' ? auth : 'PAP'
  base.pppoeUsername = readElementText(pppoe, 'username')
  base.pppoePassword = ''
  base.pppoePasswordPresent = Boolean(readElementText(pppoe, 'password'))
  base.pppoeCreateDefaultRoute = readBool(pppoe, 'create-default-route', true)
  base.pppoeDefaultRouteMetric = readElementText(pppoe, 'default-route-metric') || '10'
  base.pppoeAccessConcentrator = readElementText(pppoe, 'access-concentrator')
  base.pppoeService = readElementText(pppoe, 'service')
  base.interfaceMgmtProfile = readElementText(parent, 'interface-management-profile')
  base.netflowProfile = readElementText(parent, 'netflow-profile')
  if (supportsLldp(def)) {
    const lldp = childOf(parent, 'lldp')
    base.lldpEnabled = readBool(lldp, 'enable', false)
    base.lldpProfile = readElementText(lldp, 'profile')
  }
  if (supportsTcpMss(def)) {
    const mss = childOf(parent, 'adjust-tcp-mss')
    base.mssAdjustEnabled = readBool(mss, 'enable', false)
    base.mssIpv4 = readElementText(mss, 'ipv4-mss-adjustment') || '40'
    base.mssIpv6 = readElementText(mss, 'ipv6-mss-adjustment') || '60'
  }
  if (supportsSdwanLink(def)) {
    const sdwanLink = childOf(parent, 'sdwan-link-settings')
    base.sdwanLinkEnabled = readBool(sdwanLink, 'enable', false)
    base.sdwanLinkIpv6 = readBool(sdwanLink, 'ipv6-enable', false)
    base.sdwanLinkProfile = readElementText(sdwanLink, 'sdwan-interface-profile')
  }
  return base
}

function ipParentFor(entry: XmlElement, def: KindDef, mode: string): XmlElement {
  if (def.supportsMode) {
    return childOf(entry, 'layer3') ?? entry
  }
  return entry
}

export function readIpEntries(entry: XmlElement, def: KindDef, mode: string): XmlElement[] {
  const parent = layer3Parent(entry, def, mode)
  if (!parent) return []
  const ipNode = childOf(parent, 'ip')
  return (ipNode?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((child) => cloneElement(child))
}

export function readMtu(entry: XmlElement, def: KindDef, mode: string): string {
  const parent = layer3Parent(entry, def, mode)
  return parent ? readElementText(parent, 'mtu') : ''
}

function writeIpEntries(parent: XmlElement, ipEntries: XmlElement[]): void {
  removeChildren(parent, 'ip')
  const validIps = ipEntries
    .map((item) => ({ ...item, attributes: { ...item.attributes, name: (item.attributes.name ?? '').trim() } }))
    .filter((item) => item.attributes.name)
  if (validIps.length === 0) return
  const ipNode = emptyElement('ip')
  ipNode.children = validIps.map(cloneElement)
  parent.children.push(ipNode)
}

function buildDhcpClient(existing: XmlElement | null, editor: EditorState): XmlElement {
  const node = cloneElement(existing ?? emptyElement('dhcp-client'))
  setYesNo(node, 'enable', editor.dhcpEnable ?? true)
  setYesNo(node, 'create-default-route', editor.dhcpCreateDefaultRoute ?? true)
  setElementText(node, 'default-route-metric', (editor.dhcpDefaultRouteMetric ?? '10').trim() || '10')
  if (editor.dhcpSendHostname) {
    const previous = childOf(node, 'send-hostname')
    const sendHostname = cloneElement(previous ?? emptyElement('send-hostname'))
    setYesNo(sendHostname, 'enable', true)
    setElementText(sendHostname, 'hostname', (editor.dhcpHostname ?? '').trim())
    replaceChild(node, 'send-hostname', sendHostname)
  } else {
    replaceChild(node, 'send-hostname', null)
  }
  return node
}

function buildPppoeClient(existing: XmlElement | null, editor: EditorState): XmlElement {
  const node = cloneElement(existing ?? emptyElement('pppoe'))
  setYesNo(node, 'enable', editor.pppoeEnable ?? true)
  setElementText(node, 'authentication', editor.pppoeAuthentication ?? 'PAP')
  setElementText(node, 'username', (editor.pppoeUsername ?? '').trim())
  const newPassword = editor.pppoePassword ?? ''
  if (newPassword) {
    // Passwords may contain spaces; do not trim or otherwise rewrite the supplied value.
    removeChildren(node, 'password')
    const password = emptyElement('password')
    password.text = newPassword
    node.children.push(password)
  } else if (!readElementText(existing, 'password')) {
    removeChildren(node, 'password')
  }
  setYesNo(node, 'create-default-route', editor.pppoeCreateDefaultRoute ?? true)
  setElementText(node, 'default-route-metric', (editor.pppoeDefaultRouteMetric ?? '10').trim() || '10')
  setElementText(node, 'access-concentrator', (editor.pppoeAccessConcentrator ?? '').trim())
  setElementText(node, 'service', (editor.pppoeService ?? '').trim())
  return node
}

function applyIpv6(parent: XmlElement, editor: EditorState): void {
  if (editor.ipv6Mode === undefined) return
  // PPPoEv6 and inherited IPv6 have dedicated sub-forms that are not modeled here; preserve them untouched.
  if (editor.ipv6Mode === 'pppoe' || editor.ipv6Mode === 'inherited') return
  if (editor.ipv6Mode === 'disabled') {
    removeChildren(parent, 'ipv6')
    return
  }
  const existing = childOf(parent, 'ipv6')
  const node = cloneElement(existing ?? emptyElement('ipv6'))
  setElementText(node, 'enabled', 'yes')
  if (editor.ipv6Mode === 'static') {
    removeChildren(node, 'dhcp-client')
    removeChildren(node, 'pppoe')
    removeChildren(node, 'inherited')
    removeChildren(node, 'address')
    const valid = (editor.ipv6Entries ?? [])
      .map((item) => ({ ...item, attributes: { ...item.attributes, name: (item.attributes.name ?? '').trim() } }))
      .filter((item) => item.attributes.name)
    if (valid.length > 0) {
      const address = emptyElement('address')
      address.children = valid.map(cloneElement)
      node.children.push(address)
    }
  } else {
    removeChildren(node, 'address')
    removeChildren(node, 'pppoe')
    removeChildren(node, 'inherited')
    removeChildren(node, 'neighbor-discovery')
    const dhcp = cloneElement(childOf(node, 'dhcp-client') ?? emptyElement('dhcp-client'))
    setYesNo(dhcp, 'enable', true)
    setYesNo(dhcp, 'accept-ra-route', editor.ipv6DhcpAcceptRaRoute ?? true)
    setElementText(dhcp, 'default-route-metric', (editor.ipv6DhcpDefaultRouteMetric ?? '10').trim() || '10')
    replaceChild(node, 'dhcp-client', dhcp)
  }
  replaceChild(parent, 'ipv6', node)
}

function applyArpNdp(parent: XmlElement, def: KindDef, editor: EditorState): void {
  if (!supportsArpNdp(def)) return
  if (editor.arpEntries !== undefined) {
    const valid = editor.arpEntries
      .map((item) => ({ ...item, attributes: { ...item.attributes, name: (item.attributes.name ?? '').trim() } }))
      .filter((item) => item.attributes.name)
    if (valid.length === 0) {
      removeChildren(parent, 'arp')
    } else {
      const arp = emptyElement('arp')
      arp.children = valid.map(cloneElement)
      replaceChild(parent, 'arp', arp)
    }
  }
  if (editor.ndpProxyEnabled !== undefined) {
    const existing = childOf(parent, 'ndp-proxy')
    const addresses = (editor.ndpProxyAddresses ?? [])
      .map((item) => ({ ...item, attributes: { ...item.attributes, name: (item.attributes.name ?? '').trim() } }))
      .filter((item) => item.attributes.name)
    if (!editor.ndpProxyEnabled && !existing && addresses.length === 0) return
    const node = cloneElement(existing ?? emptyElement('ndp-proxy'))
    setYesNo(node, 'enabled', editor.ndpProxyEnabled)
    removeChildren(node, 'address')
    if (addresses.length > 0) {
      const address = emptyElement('address')
      address.children = addresses.map(cloneElement)
      node.children.push(address)
    }
    replaceChild(parent, 'ndp-proxy', node)
  }
}

function applyLayer3Advanced(parent: XmlElement, def: KindDef, editor: EditorState): void {
  if (editor.interfaceMgmtProfile !== undefined) {
    setElementText(parent, 'interface-management-profile', (editor.interfaceMgmtProfile ?? '').trim())
  }
  if (editor.netflowProfile !== undefined) {
    setElementText(parent, 'netflow-profile', (editor.netflowProfile ?? '').trim())
  }
  if (supportsLldp(def) && editor.lldpEnabled !== undefined) {
    if (editor.lldpEnabled) {
      const lldp = cloneElement(childOf(parent, 'lldp') ?? emptyElement('lldp'))
      setYesNo(lldp, 'enable', true)
      setElementText(lldp, 'profile', (editor.lldpProfile ?? '').trim())
      replaceChild(parent, 'lldp', lldp)
    } else {
      replaceChild(parent, 'lldp', null)
    }
  }
  if (supportsTcpMss(def) && editor.mssAdjustEnabled !== undefined && editor.ipMode !== 'pppoe') {
    if (editor.mssAdjustEnabled) {
      const mss = cloneElement(childOf(parent, 'adjust-tcp-mss') ?? emptyElement('adjust-tcp-mss'))
      setYesNo(mss, 'enable', true)
      setElementText(mss, 'ipv4-mss-adjustment', (editor.mssIpv4 ?? '40').trim() || '40')
      setElementText(mss, 'ipv6-mss-adjustment', (editor.mssIpv6 ?? '60').trim() || '60')
      replaceChild(parent, 'adjust-tcp-mss', mss)
    } else {
      replaceChild(parent, 'adjust-tcp-mss', null)
    }
  }
  if (supportsSdwanLink(def) && editor.sdwanLinkEnabled !== undefined) {
    const existing = childOf(parent, 'sdwan-link-settings')
    if (editor.sdwanLinkEnabled) {
      const link = cloneElement(existing ?? emptyElement('sdwan-link-settings'))
      setYesNo(link, 'enable', true)
      setYesNo(link, 'ipv6-enable', editor.sdwanLinkIpv6 ?? false)
      setElementText(link, 'sdwan-interface-profile', (editor.sdwanLinkProfile ?? '').trim())
      replaceChild(parent, 'sdwan-link-settings', link)
    } else if (existing) {
      const link = cloneElement(existing)
      setYesNo(link, 'enable', false)
      replaceChild(parent, 'sdwan-link-settings', link)
    }
  }
}

function applySwitchModeAdvanced(updated: XmlElement, def: KindDef, editor: EditorState): void {
  if (!def.supportsMode || !isSwitchAdvancedMode(editor.mode)) return
  const branch = childOf(updated, editor.mode)
  if (!branch) return
  if (editor.netflowProfile !== undefined) {
    setElementText(branch, 'netflow-profile', (editor.netflowProfile ?? '').trim())
  }
  if (editor.mode !== 'tap' && editor.lldpEnabled !== undefined) {
    if (editor.lldpEnabled) {
      const lldp = cloneElement(childOf(branch, 'lldp') ?? emptyElement('lldp'))
      setYesNo(lldp, 'enable', true)
      setElementText(lldp, 'profile', (editor.lldpProfile ?? '').trim())
      replaceChild(branch, 'lldp', lldp)
    } else {
      replaceChild(branch, 'lldp', null)
    }
  }
}

export function applyEditor(editor: EditorState): XmlElement {
  const def = KIND_BY_ID[editor.kind]
  const updated = cloneElement(editor.entry)
  if (usesLayer3Config(editor.mode, def)) {
    const parent = def.supportsMode ? ensureChild(updated, 'layer3') : updated
    if (editor.ipMode === undefined) {
      // DHCP/PPPoE are not modeled when these optional fields are absent; keep the existing
      // client branches intact so editing a comment cannot destroy them.
      writeIpEntries(parent, editor.ipEntries)
    } else if (editor.ipMode === 'dhcp') {
      removeChildren(parent, 'ip')
      removeChildren(parent, 'pppoe')
      replaceChild(parent, 'dhcp-client', buildDhcpClient(childOf(parent, 'dhcp-client'), editor))
    } else if (editor.ipMode === 'pppoe') {
      removeChildren(parent, 'ip')
      removeChildren(parent, 'dhcp-client')
      replaceChild(parent, 'pppoe', buildPppoeClient(childOf(parent, 'pppoe'), editor))
      removeChildren(parent, 'adjust-tcp-mss')
    } else {
      removeChildren(parent, 'dhcp-client')
      removeChildren(parent, 'pppoe')
      writeIpEntries(parent, editor.ipEntries)
    }
    setElementText(parent, 'mtu', editor.mtu)
    applyIpv6(parent, editor)
    applyArpNdp(parent, def, editor)
    applyLayer3Advanced(parent, def, editor)
  } else {
    applySwitchModeAdvanced(updated, def, editor)
  }
  if (def.id === 'sdwan') {
    if (editor.sdwanProtocol !== undefined) {
      if (editor.sdwanProtocol === 'none') removeChildren(updated, 'protocol')
      else setElementText(updated, 'protocol', editor.sdwanProtocol)
    }
    if (editor.sdwanLinkTag !== undefined) setElementText(updated, 'link-tag', editor.sdwanLinkTag.trim())
    if (editor.sdwanClusterName !== undefined) setElementText(updated, 'cluster-name', editor.sdwanClusterName.trim())
    if (editor.sdwanInterfaces !== undefined) setMemberValues(updated, 'interface', editor.sdwanInterfaces, false)
  }
  if (editor.linkState !== undefined && def.id === 'ethernet') {
    setElementText(updated, 'link-state', editor.linkState === 'auto' ? '' : editor.linkState)
  }
  setElementText(updated, 'comment', editor.comment)
  return updated
}

export function zoneKindForMode(def: KindDef, mode: string): ZoneKind | null {
  if (!def.supportsMode) return 'layer3'
  if (mode === 'layer3' || mode === 'layer2' || mode === 'virtual-wire' || mode === 'tap') return mode
  return null
}

function zoneKindLabel(kind: ZoneKind, isEnglish: boolean): string {
  if (kind === 'layer3') return isEnglish ? 'Layer3' : 'Layer3'
  if (kind === 'layer2') return isEnglish ? 'Layer2' : 'Layer2'
  if (kind === 'virtual-wire') return isEnglish ? 'Virtual Wire' : '虚拟线'
  return isEnglish ? 'Tap' : 'Tap'
}

export function zoneRowOf(entry: XmlElement): ZoneRow | null {
  const name = entry.attributes.name?.trim()
  if (!name) return null
  const network = childOf(entry, 'network')
  let type: ZoneKind = 'layer3'
  for (const candidate of ZONE_KINDS) {
    if (network && childOf(network, candidate)) {
      type = candidate
      break
    }
  }
  return { name, type, entry }
}

export function readZoneMembers(entry: XmlElement, type: ZoneKind): string[] {
  const network = childOf(entry, 'network')
  const branch = network ? childOf(network, type) : null
  return (branch?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

export function writeZoneMembers(entry: XmlElement, type: ZoneKind, members: string[]): XmlElement {
  const updated = cloneElement(entry)
  let network = childOf(updated, 'network')
  if (!network) {
    network = emptyElement('network')
    updated.children.push(network)
  }
  let branch = childOf(network, type)
  if (!branch) {
    branch = emptyElement(type)
    network.children.push(branch)
  }
  branch.children = branch.children.filter((child) => child.tag !== 'member')
  for (const member of members) {
    const node = emptyElement('member')
    node.text = member
    branch.children.push(node)
  }
  return updated
}

export function readVrMembers(entry: XmlElement): string[] {
  const iface = childOf(entry, 'interface')
  return (iface?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

export function writeVrMembers(entry: XmlElement, members: string[]): XmlElement {
  const updated = cloneElement(entry)
  const iface = childOf(updated, 'interface') ?? emptyElement('interface')
  iface.children = iface.children.filter((child) => child.tag !== 'member')
  for (const member of members) {
    const node = emptyElement('member')
    node.text = member
    iface.children.push(node)
  }
  if (!childOf(updated, 'interface')) updated.children.push(iface)
  return updated
}

export function xpathEntryName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

export interface InterfaceAssignmentContext {
  zoneBaseXPath: string
  virtualRouterBaseXPath: string
  zones: ZoneRow[]
  virtualRouters: VrRow[]
}

export async function saveInterfaceAssignments(
  interfaceName: string,
  def: KindDef,
  mode: string,
  desiredZoneValue: string,
  desiredVrValue: string,
  context: InterfaceAssignmentContext
): Promise<void> {
  const desiredZone = desiredZoneValue.trim()
  const desiredVr = desiredVrValue.trim()
  const zoneKind = zoneKindForMode(def, mode)
  if (zoneKind) {
    for (const zone of context.zones) {
      if (zone.type !== zoneKind) continue
      const members = readZoneMembers(zone.entry, zoneKind)
      const has = members.includes(interfaceName)
      const should = zone.name === desiredZone
      if (has === should) continue
      const nextMembers = should
        ? [...members, interfaceName]
        : members.filter((member) => member !== interfaceName)
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: `${context.zoneBaseXPath}/entry[@name='${xpathEntryName(zone.name)}']`,
          element: serializeElement(writeZoneMembers(zone.entry, zoneKind, nextMembers))
        })
      )
    }
  }
  if (isLayer3Like(mode, def)) {
    for (const router of context.virtualRouters) {
      const members = readVrMembers(router.entry)
      const has = members.includes(interfaceName)
      const should = router.name === desiredVr
      if (has === should) continue
      const nextMembers = should
        ? [...members, interfaceName]
        : members.filter((member) => member !== interfaceName)
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: `${context.virtualRouterBaseXPath}/entry[@name='${xpathEntryName(router.name)}']`,
          element: serializeElement(writeVrMembers(router.entry, nextMembers))
        })
      )
    }
  }
}

export async function clearInterfaceReferences(
  interfaceNames: string | string[],
  context: InterfaceAssignmentContext
): Promise<void> {
  const names = new Set(Array.isArray(interfaceNames) ? interfaceNames : [interfaceNames])
  for (const zone of context.zones) {
    const members = readZoneMembers(zone.entry, zone.type)
    if (!members.some((member) => names.has(member))) continue
    const nextMembers = members.filter((member) => !names.has(member))
    await unwrap(
      window.pa.executeRawApi({
        action: 'edit',
        xpath: `${context.zoneBaseXPath}/entry[@name='${xpathEntryName(zone.name)}']`,
        element: serializeElement(writeZoneMembers(zone.entry, zone.type, nextMembers))
      })
    )
  }
  for (const router of context.virtualRouters) {
    const members = readVrMembers(router.entry)
    if (!members.some((member) => names.has(member))) continue
    const nextMembers = members.filter((member) => !names.has(member))
    await unwrap(
      window.pa.executeRawApi({
        action: 'edit',
        xpath: `${context.virtualRouterBaseXPath}/entry[@name='${xpathEntryName(router.name)}']`,
        element: serializeElement(writeVrMembers(router.entry, nextMembers))
      })
    )
  }
}

function isValidIpv6OrAddressObject(value: string): boolean {
  const slash = value.indexOf('/')
  if (slash >= 0) {
    const address = value.slice(0, slash)
    const prefix = value.slice(slash + 1)
    if (!/^\d{1,3}$/.test(prefix) || Number(prefix) > 128) return false
    if (!address.includes(':')) return false
    return /^[0-9A-Fa-f:.]+$/.test(address) && (address.match(/:/g)?.length ?? 0) >= 2
  }
  if (value.includes(':')) return /^[0-9A-Fa-f:.]+$/.test(value) && (value.match(/:/g)?.length ?? 0) >= 2
  return /^[A-Za-z0-9._-]+$/.test(value)
}

function isValidIpv4Address(value: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value)
  return Boolean(match) && match!.slice(1, 5).every((part) => Number(part) >= 0 && Number(part) <= 255)
}

function isValidMacAddress(value: string): boolean {
  return /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(value)
}

function validRouteMetric(value: string | undefined): boolean {
  const raw = (value ?? '10').trim() || '10'
  if (!/^\d+$/.test(raw)) return false
  const metric = Number(raw)
  return metric >= 1 && metric <= 65535
}

export function validateEditor(editor: EditorState): string {
  const def = KIND_BY_ID[editor.kind]
  if (editor.comment.length > 1023) return '注释最多 1023 个字符。'
  if (def.id === 'sdwan') {
    if (editor.sdwanProtocol && !['none', 'ipv4', 'ipv6'].includes(editor.sdwanProtocol)) return 'SD-WAN 协议无效。'
    if ((editor.sdwanLinkTag ?? '').length > 127) return 'SD-WAN 链路标记最多 127 个字符。'
    if ((editor.sdwanClusterName ?? '').length > 64) return 'SD-WAN 集群名称最多 64 个字符。'
    return ''
  }
  if (editor.linkState !== undefined && !['auto', 'up', 'down'].includes(editor.linkState)) {
    return '链路状态无效。'
  }
  if (!usesLayer3Config(editor.mode, def)) {
    if (def.supportsMode && isSwitchAdvancedMode(editor.mode)) {
      if ((editor.netflowProfile ?? '').trim().length > 63) return 'Netflow 配置文件名称最多 63 个字符。'
      if (editor.mode !== 'tap' && (editor.lldpProfile ?? '').trim().length > 63) return 'LLDP 配置文件名称最多 63 个字符。'
    }
    return ''
  }
  if (editor.mtu.trim()) {
    const mtu = Number(editor.mtu)
    if (!Number.isInteger(mtu) || mtu < 576 || mtu > 9216) {
      return 'MTU 必须是 576–9216 之间的整数。'
    }
  }
  if ((editor.interfaceMgmtProfile ?? '').trim().length > 31) return '接口管理配置文件名称最多 31 个字符。'
  if ((editor.netflowProfile ?? '').trim().length > 63) return 'Netflow 配置文件名称最多 63 个字符。'
  const ipMode = editor.ipMode ?? 'static'
  if (ipMode === 'static') {
    const seen = new Set<string>()
    for (const item of editor.ipEntries) {
      const value = (item.attributes.name ?? '').trim()
      if (!value) continue
      if (!isValidIpOrAddressObject(value)) {
        return `“${value}”不是有效的 IPv4 地址/掩码或地址对象名称。`
      }
      if (seen.has(value)) return `IPv4 地址“${value}”重复。`
      seen.add(value)
    }
  } else if (ipMode === 'dhcp') {
    if (!validRouteMetric(editor.dhcpDefaultRouteMetric)) return 'DHCP 默认路由度量必须是 1–65535 的整数。'
    if (editor.dhcpSendHostname && (editor.dhcpHostname ?? '').trim().length > 64) {
      return 'DHCP 发送的主机名最多 64 个字符。'
    }
  } else if (ipMode === 'pppoe') {
    if (!['PAP', 'CHAP', 'auto'].includes(editor.pppoeAuthentication ?? 'PAP')) return 'PPPoE 认证方式无效。'
    if (editor.pppoeEnable !== false) {
      if (!(editor.pppoeUsername ?? '').trim()) return '启用 PPPoE 时必须填写用户名。'
      if (!editor.pppoePassword && !editor.pppoePasswordPresent) return '启用 PPPoE 时必须填写密码。'
    }
    if ((editor.pppoeUsername ?? '').trim().length > 255) return 'PPPoE 用户名最多 255 个字符。'
    if ((editor.pppoeAccessConcentrator ?? '').trim().length > 255) return 'PPPoE 访问集中器最多 255 个字符。'
    if ((editor.pppoeService ?? '').trim().length > 255) return 'PPPoE 服务名最多 255 个字符。'
    if (!validRouteMetric(editor.pppoeDefaultRouteMetric)) return 'PPPoE 默认路由度量必须是 1–65535 的整数。'
  }
  if (editor.ipv6Mode === 'static') {
    const seen = new Set<string>()
    for (const item of editor.ipv6Entries ?? []) {
      const value = (item.attributes.name ?? '').trim()
      if (!value) continue
      if (!isValidIpv6OrAddressObject(value)) return `“${value}”不是有效的 IPv6 地址/前缀或地址对象名称。`
      if (seen.has(value)) return `IPv6 地址“${value}”重复。`
      seen.add(value)
    }
  } else if (editor.ipv6Mode === 'dhcp') {
    if (!validRouteMetric(editor.ipv6DhcpDefaultRouteMetric)) return 'DHCPv6 默认路由度量必须是 1–65535 的整数。'
  }
  if (supportsArpNdp(def)) {
    const arpSeen = new Set<string>()
    for (const item of editor.arpEntries ?? []) {
      const ip = (item.attributes.name ?? '').trim()
      const mac = readElementText(item, 'hw-address').trim()
      if (!ip && !mac) continue
      if (!isValidIpv4Address(ip)) return `“${ip}”不是有效的 IPv4 地址。`
      if (!isValidMacAddress(mac)) return `“${mac}”不是有效的 MAC 地址（格式 xx:xx:xx:xx:xx:xx）。`
      if (arpSeen.has(ip)) return `ARP 地址“${ip}”重复。`
      arpSeen.add(ip)
    }
    const ndpSeen = new Set<string>()
    for (const item of editor.ndpProxyAddresses ?? []) {
      const value = (item.attributes.name ?? '').trim()
      if (!value) continue
      if (!isValidIpv6OrAddressObject(value)) return `“${value}”不是有效的 IPv6 地址/前缀或地址对象名称。`
      if (ndpSeen.has(value)) return `NDP 代理地址“${value}”重复。`
      ndpSeen.add(value)
    }
  }
  if (supportsSdwanLink(def)) {
    if ((editor.sdwanLinkProfile ?? '').trim().length > 31) return 'SD-WAN 接口配置文件名称最多 31 个字符。'
    if (editor.sdwanLinkEnabled && !(editor.sdwanLinkProfile ?? '').trim()) {
      return '启用 SD-WAN 链路时必须选择 SD-WAN 接口配置文件。'
    }
  }
  if (editor.mssAdjustEnabled && ipMode !== 'pppoe' && supportsTcpMss(def)) {
    const ipv4 = Number((editor.mssIpv4 ?? '40').trim() || '40')
    const ipv6 = Number((editor.mssIpv6 ?? '60').trim() || '60')
    if (!Number.isInteger(ipv4) || ipv4 < 40 || ipv4 > 300) return 'IPv4 MSS 调整值必须是 40–300 的整数。'
    if (!Number.isInteger(ipv6) || ipv6 < 60 || ipv6 > 300) return 'IPv6 MSS 调整值必须是 60–300 的整数。'
  }
  return ''
}

function isValidIpOrAddressObject(value: string): boolean {
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(\/(\d{1,2}))?$/.exec(value)
  if (ipv4) {
    const octets = ipv4.slice(1, 5).map(Number)
    const prefix = ipv4[6] === undefined ? 32 : Number(ipv4[6])
    return octets.every((octet) => octet >= 0 && octet <= 255) && prefix >= 0 && prefix <= 32
  }
  return /^[A-Za-z0-9._-]+$/.test(value)
}

function formatAddressList(entry: XmlElement, def: KindDef, mode: string): string {
  return readIpEntries(entry, def, mode)
    .map((item) => item.attributes.name ?? '')
    .filter(Boolean)
    .join('、')
}

export function nextAvailableNumber(def: KindDef, existing: XmlElement[]): number {
  const used = new Set<number>()
  for (const entry of existing) {
    const match = def.namePattern.exec(entry.attributes.name ?? '')
    if (match) used.add(Number(match[1]))
  }
  for (let value = def.valueMin; value <= def.valueMax; value += 1) {
    if (!used.has(value)) return value
  }
  return def.valueMin
}

export function InterfacesPage(): JSX.Element {
  const { offline, notify, confirm, language, session } = useApp()
  const [tree, setTree] = useState<XmlElement>(() => emptyElement('interface'))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [activeKind, setActiveKind] = useState<KindId>('ethernet')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [createKind, setCreateKind] = useState<KindId>('ethernet')
  const [createNumber, setCreateNumber] = useState('1')
  const [createMode, setCreateMode] = useState<ModeId>('layer3')
  const [createError, setCreateError] = useState('')
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [editorDirty, setEditorDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [zones, setZones] = useState<ZoneRow[]>([])
  const [virtualRouters, setVirtualRouters] = useState<VrRow[]>([])
  const [interfaceMgmtProfiles, setInterfaceMgmtProfiles] = useState<string[]>([])
  const [netflowProfiles, setNetflowProfiles] = useState<string[]>([])
  const [lldpProfiles, setLldpProfiles] = useState<string[]>([])
  const [tagOptions, setTagOptions] = useState<string[]>([])
  const [sdwanInterfaceProfiles, setSdwanInterfaceProfiles] = useState<string[]>([])

  const writable = !offline
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const zoneBaseXPath = useMemo(
    () => `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/zone`,
    [vsysName]
  )
  const zoneSteps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'zone' }
    ],
    [vsysName]
  )
  const zoneByInterface = useMemo(() => {
    const map: Record<string, string> = {}
    for (const zone of zones) {
      for (const member of readZoneMembers(zone.entry, zone.type)) {
        if (!(member in map)) map[member] = zone.name
      }
    }
    return map
  }, [zones])
  const vrByInterface = useMemo(() => {
    const map: Record<string, string> = {}
    for (const router of virtualRouters) {
      for (const member of readVrMembers(router.entry)) {
        if (!(member in map)) map[member] = router.name
      }
    }
    return map
  }, [virtualRouters])
  const sortedMgmtProfiles = useMemo(
    () => [...interfaceMgmtProfiles].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })),
    [interfaceMgmtProfiles]
  )
  const sortedNetflowProfiles = useMemo(
    () => [...netflowProfiles].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })),
    [netflowProfiles]
  )
  const sortedLldpProfiles = useMemo(
    () => [...lldpProfiles].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })),
    [lldpProfiles]
  )
  const sortedTags = useMemo(
    () => [...tagOptions].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })),
    [tagOptions]
  )
  const sortedSdwanProfiles = useMemo(
    () => [...sdwanInterfaceProfiles].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })),
    [sdwanInterfaceProfiles]
  )

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const fetchProfileNames = async (xpath: string, pathSteps: PathStep[]): Promise<string[]> => {
          try {
            const response = await window.pa.executeRawApi({ action: 'get', xpath })
            if (!response.ok) return []
            const node = parseConfigResponse(response.data.raw, pathSteps)
            return (node?.children ?? [])
              .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
              .map((child) => child.attributes.name ?? '')
          } catch {
            return []
          }
        }
        const [result, zoneResult, vrResult, mgmtProfilesResult, lldpProfilesResult, netflowProfilesResult, tagOptionsResult, sdwanProfilesResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: INTERFACE_BASE_XPATH })),
          window.pa
            .executeRawApi({ action: 'get', xpath: zoneBaseXPath })
            .then((response) => (response.ok ? response.data : null))
            .catch(() => null),
          window.pa
            .executeRawApi({ action: 'get', xpath: VR_BASE_XPATH })
            .then((response) => (response.ok ? response.data : null))
            .catch(() => null),
          fetchProfileNames(
            `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/interface-management-profile`,
            [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'network' },
              { key: 'profiles' },
              { key: 'interface-management-profile' }
            ]
          ),
          fetchProfileNames(
            `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/lldp-profile`,
            [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'network' },
              { key: 'profiles' },
              { key: 'lldp-profile' }
            ]
          ),
          fetchProfileNames('/config/shared/server-profile/netflow', [
            { key: 'shared' },
            { key: 'server-profile' },
            { key: 'netflow' }
          ]),
          fetchProfileNames('/config/shared/tag', [{ key: 'shared' }, { key: 'tag' }]),
          fetchProfileNames(
            `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/sdwan-interface-profile`,
            [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'vsys' },
              { key: 'entry', name: vsysName },
              { key: 'sdwan-interface-profile' }
            ]
          )
        ])
        if (cancelled) return
        const parsed = parseConfigResponse(result.raw, INTERFACE_STEPS)
        setTree(parsed ?? emptyElement('interface'))
        if (zoneResult) {
          const zoneTree = parseConfigResponse(zoneResult.raw, zoneSteps)
          setZones(
            (zoneTree?.children ?? [])
              .filter((child) => child.tag === 'entry')
              .map(zoneRowOf)
              .filter((row): row is ZoneRow => row !== null)
          )
        } else {
          setZones([])
        }
        if (vrResult) {
          const vrTree = parseConfigResponse(vrResult.raw, VR_STEPS)
          setVirtualRouters(
            (vrTree?.children ?? [])
              .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
              .map((entry) => ({ name: entry.attributes.name ?? '', entry }))
          )
        } else {
          setVirtualRouters([])
        }
        setInterfaceMgmtProfiles(mgmtProfilesResult)
        setLldpProfiles(lldpProfilesResult)
        setNetflowProfiles(netflowProfilesResult)
        setTagOptions(tagOptionsResult)
        setSdwanInterfaceProfiles(sdwanProfilesResult)
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setTree(emptyElement('interface'))
        else setError(messageOf(loadError))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey, zoneBaseXPath, zoneSteps])

  const itemsByKind = useMemo(() => {
    const result = {} as Record<KindId, XmlElement[]>
    for (const def of KIND_DEFS) result[def.id] = entriesForKind(tree, def)
    return result
  }, [tree])

  const filteredEntries = useMemo(() => {
    const def = KIND_BY_ID[activeKind]
    const needle = query.trim().toLowerCase()
    const entries = [...itemsByKind[activeKind]].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return entries
    return entries.filter((entry) => {
      const name = entry.attributes.name ?? ''
      const mode = readMode(entry)
      const ips = formatAddressList(entry, def, mode)
      const comment = readElementText(entry, 'comment')
      return [name, MODE_LABELS[mode] ?? mode, ips, comment].join(' ').toLowerCase().includes(needle)
    })
  }, [activeKind, itemsByKind, query])

  const openCreate = (): void => {
    const def = KIND_BY_ID[activeKind]
    setCreateKind(activeKind)
    setCreateNumber(String(nextAvailableNumber(def, itemsByKind[activeKind])))
    setCreateMode('layer3')
    setCreateError('')
    setCreating(true)
  }

  const generatedName = (): string => {
    const def = KIND_BY_ID[createKind]
    const value = Number(createNumber)
    return Number.isInteger(value) && value >= def.valueMin && value <= def.valueMax
      ? def.valueName(value)
      : ''
  }

  const submitCreate = (): void => {
    const def = KIND_BY_ID[createKind]
    const value = Number(createNumber)
    if (!Number.isInteger(value) || value < def.valueMin || value > def.valueMax) {
      setCreateError(`${def.valueLabel}必须是 ${def.valueMin}–${def.valueMax} 之间的整数。`)
      return
    }
    const name = def.valueName(value)
    if (itemsByKind[createKind].some((entry) => entry.attributes.name === name)) {
      setCreateError(`${name} 已存在，请更换${def.valueLabel}。`)
      return
    }
    const entry = emptyElement('entry', { name })
    const mode = def.supportsMode ? createMode : 'units'
    if (def.supportsMode) entry.children.push(emptyElement(mode))
    setEditor({
      ...defaultAdvancedEditor(def),
      kind: createKind,
      isNew: true,
      name,
      mode,
      entry,
      ipEntries: [],
      mtu: '',
      comment: '',
      zone: '',
      virtualRouter: ''
    })
    setEditorDirty(false)
    setFormError('')
    setCreating(false)
  }

  const openEdit = (kind: KindId, entry: XmlElement): void => {
    const def = KIND_BY_ID[kind]
    const mode = def.supportsMode ? readMode(entry) : 'units'
    const name = entry.attributes.name ?? ''
    setEditor({
      ...readAdvancedEditor(entry, def, mode),
      kind,
      isNew: false,
      name,
      mode,
      entry: cloneElement(entry),
      ipEntries: readIpEntries(entry, def, mode),
      mtu: readMtu(entry, def, mode),
      comment: readElementText(entry, 'comment'),
      zone: zoneByInterface[name] ?? '',
      virtualRouter: vrByInterface[name] ?? ''
    })
    setEditorDirty(false)
    setFormError('')
  }

  const copyEntry = (entry: XmlElement): void => {
    const def = KIND_BY_ID[activeKind]
    const nextValue = nextAvailableNumber(def, itemsByKind[activeKind])
    const nextName = def.valueName(nextValue)
    if (itemsByKind[activeKind].some((item) => item.attributes.name === nextName)) {
      notify(isEnglish ? `No free slot is available for a copy.` : `没有可用于复制的空闲${def.valueLabel}。`, 'error')
      return
    }
    const copied = cloneElement(entry)
    copied.attributes.name = nextName
    const mode = def.supportsMode ? readMode(copied) : 'units'
    setEditor({
      ...readAdvancedEditor(copied, def, mode),
      kind: activeKind,
      isNew: true,
      name: nextName,
      mode,
      entry: copied,
      ipEntries: readIpEntries(copied, def, mode),
      mtu: readMtu(copied, def, mode),
      comment: readElementText(copied, 'comment'),
      zone: '',
      virtualRouter: ''
    })
    setEditorDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<EditorState>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setEditorDirty(true)
    setFormError('')
  }

  const requestCloseEditor = async (): Promise<void> => {
    if (saving) return
    if (editorDirty) {
      const ok = await confirm({
        title: '放弃未保存的修改？',
        message: '当前接口的修改尚未保存，关闭后会丢失。',
        confirmLabel: '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setEditorDirty(false)
    setFormError('')
  }

  const assignmentContext: InterfaceAssignmentContext = {
    zoneBaseXPath,
    virtualRouterBaseXPath: VR_BASE_XPATH,
    zones,
    virtualRouters
  }

  const saveEditor = async (): Promise<void> => {
    if (!editor || saving || !writable) return
    const problem = validateEditor(editor)
    if (problem) {
      setFormError(problem)
      return
    }
    const def = KIND_BY_ID[editor.kind]
    if (def.id === 'sdwan') {
      const linkTag = (editor.sdwanLinkTag ?? '').trim()
      if (linkTag && !tagOptions.includes(linkTag)) {
        setFormError(isEnglish ? `Link tag “${linkTag}” does not exist; choose an existing tag.` : `链路标记“${linkTag}”不存在，请选择已有标记。`)
        return
      }
    }
    const zoneKind = zoneKindForMode(def, editor.mode)
    const desiredZone = (editor.zone ?? '').trim()
    if (zoneKind && desiredZone && !zones.some((zone) => zone.type === zoneKind && zone.name === desiredZone)) {
      setFormError(
        isEnglish
          ? `Security zone “${desiredZone}” is not available for this interface type.`
          : `当前接口类型没有可用的安全域“${desiredZone}”，请重新选择。`
      )
      return
    }
    const desiredVr = (editor.virtualRouter ?? '').trim()
    if (isLayer3Like(editor.mode, def) && desiredVr && !virtualRouters.some((router) => router.name === desiredVr)) {
      setFormError(isEnglish ? `Virtual router “${desiredVr}” is not available.` : `虚拟路由器“${desiredVr}”不存在，请重新选择。`)
      return
    }
    const entry = applyEditor(editor)
    setSaving(true)
    setFormError('')
    try {
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? {
                action: 'set',
                xpath: collectionPath(def),
                element: serializeElement(entry)
              }
            : {
                action: 'edit',
                xpath: entryXPath(def, editor.name),
                element: serializeElement(entry)
              }
        )
      )
      await saveInterfaceAssignments(editor.name, def, editor.mode, editor.zone ?? '', editor.virtualRouter ?? '', assignmentContext)
      notify(editor.isNew ? `已创建接口“${editor.name}”（尚未提交）。` : `已保存接口“${editor.name}”（尚未提交）。`, 'success')
      setEditor(null)
      setEditorDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`保存失败：${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeEntry = async (kind: KindId, entry: XmlElement): Promise<void> => {
    if (!writable) return
    const def = KIND_BY_ID[kind]
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: '删除接口',
      message: `确定删除接口“${name}”吗？`,
      details: ['删除会立即写入防火墙候选配置，提交后生效。', '安全域与虚拟路由器中的归属会自动清理；其它引用或策略需要一并检查。'],
      confirmLabel: '删除接口',
      danger: true
    })
    if (!ok) return
    try {
      await clearInterfaceReferences(name, assignmentContext)
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(def, name) }))
      notify(`已删除接口“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`删除失败：${messageOf(deleteError)}`, 'error')
    }
  }

  const addIpRow = (): void => {
    if (!editor) return
    updateEditor({
      ipEntries: [...editor.ipEntries, emptyElement('entry', { name: '' })]
    })
  }

  const updateIpRow = (index: number, value: string): void => {
    if (!editor) return
    const next = editor.ipEntries.map((item, itemIndex) => {
      if (itemIndex !== index) return item
      const copy = cloneElement(item)
      copy.attributes.name = value
      return copy
    })
    updateEditor({ ipEntries: next })
  }

  const removeIpRow = (index: number): void => {
    if (!editor) return
    updateEditor({ ipEntries: editor.ipEntries.filter((_, itemIndex) => itemIndex !== index) })
  }

  const addIpv6Row = (): void => {
    if (!editor) return
    updateEditor({
      ipv6Entries: [...(editor.ipv6Entries ?? []), emptyElement('entry', { name: '' })]
    })
  }

  const updateIpv6Row = (index: number, value: string): void => {
    if (!editor) return
    const next = (editor.ipv6Entries ?? []).map((item, itemIndex) => {
      if (itemIndex !== index) return item
      const copy = cloneElement(item)
      copy.attributes.name = value
      return copy
    })
    updateEditor({ ipv6Entries: next })
  }

  const removeIpv6Row = (index: number): void => {
    if (!editor) return
    updateEditor({ ipv6Entries: (editor.ipv6Entries ?? []).filter((_, itemIndex) => itemIndex !== index) })
  }

  const addArpRow = (): void => {
    if (!editor) return
    updateEditor({ arpEntries: [...(editor.arpEntries ?? []), emptyElement('entry', { name: '' })] })
  }

  const updateArpRow = (index: number, patch: { ip?: string; mac?: string }): void => {
    if (!editor) return
    const next = (editor.arpEntries ?? []).map((item, itemIndex) => {
      if (itemIndex !== index) return item
      const copy = cloneElement(item)
      if (patch.ip !== undefined) copy.attributes.name = patch.ip
      if (patch.mac !== undefined) setElementText(copy, 'hw-address', patch.mac)
      return copy
    })
    updateEditor({ arpEntries: next })
  }

  const removeArpRow = (index: number): void => {
    if (!editor) return
    updateEditor({ arpEntries: (editor.arpEntries ?? []).filter((_, itemIndex) => itemIndex !== index) })
  }

  const addNdpAddress = (): void => {
    if (!editor) return
    updateEditor({ ndpProxyAddresses: [...(editor.ndpProxyAddresses ?? []), emptyElement('entry', { name: '' })] })
  }

  const updateNdpAddress = (index: number, patch: { value?: string; negate?: boolean }): void => {
    if (!editor) return
    const next = (editor.ndpProxyAddresses ?? []).map((item, itemIndex) => {
      if (itemIndex !== index) return item
      const copy = cloneElement(item)
      if (patch.value !== undefined) copy.attributes.name = patch.value
      if (patch.negate !== undefined) setElementText(copy, 'negate', patch.negate ? 'yes' : '')
      return copy
    })
    updateEditor({ ndpProxyAddresses: next })
  }

  const removeNdpAddress = (index: number): void => {
    if (!editor) return
    updateEditor({ ndpProxyAddresses: (editor.ndpProxyAddresses ?? []).filter((_, itemIndex) => itemIndex !== index) })
  }

  const isEnglish = language === 'en'
  const kindTitle = (def: KindDef): string => (isEnglish ? def.titleEn : def.title)
  const modeLabel = (mode: string): string =>
    isEnglish ? MODE_LABELS_EN[mode] ?? mode : MODE_LABELS[mode] ?? mode
  const activeDef = KIND_BY_ID[activeKind]
  const createDef = KIND_BY_ID[createKind]
  const previewName = generatedName()
  const editorDef = editor ? KIND_BY_ID[editor.kind] : null
  const editorUsesLayer3 = editor && editorDef ? usesLayer3Config(editor.mode, editorDef) : false
  const editorAllowsVr = editor && editorDef ? isLayer3Like(editor.mode, editorDef) : false
  const editorZoneKind = editor && editorDef ? zoneKindForMode(editorDef, editor.mode) : null
  const editorIpModes = editorDef ? ipv4ModesFor(editorDef) : []
  const editorLldpAllowed = editorDef ? supportsLldp(editorDef) : false
  const editorMssAllowed = editorDef ? supportsTcpMss(editorDef) : false
  const editorArpNdpAllowed = editorDef ? supportsArpNdp(editorDef) : false
  const editorSwitchAdvancedAllowed = editorDef ? editorDef.supportsMode && editor !== null && isSwitchAdvancedMode(editor.mode) : false
  const sdwanMemberOptions = useMemo(
    () => [
      ...new Set([
        ...itemsByKind.ethernet.map((entry) => entry.attributes.name ?? ''),
        ...itemsByKind.tunnel.map((entry) => entry.attributes.name ?? '')
      ].filter(Boolean))
    ].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })),
    [itemsByKind]
  )
  const editorZoneOptions = editorZoneKind
    ? zones
        .filter((zone) => zone.type === editorZoneKind)
        .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    : []
  const editorVrOptions = virtualRouters
    .slice()
    .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
  const editorModeLabel = editor ? modeLabel(editor.mode) : ''
  const editorTitle = editor
    ? `${editor.isNew ? (isEnglish ? 'Add' : '添加') : isEnglish ? 'Edit' : '编辑'} ${editor.name}`
    : ''

  return (
    <div className="page interfaces-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > Interfaces' : '网络 > 接口'}
        title={isEnglish ? 'Interfaces' : '接口'}
        description={
          isEnglish
            ? 'Configure firewall interfaces and IPv4 addresses. Changes are written to the candidate configuration.'
            : '以图形化方式配置防火墙接口、接口模式与 IPv4 地址；修改写入候选配置，提交后生效。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: showing the last local cache; editing is disabled.' : '当前离线：当前显示本地缓存，接口编辑已禁用。'}</Notice> : null}

      <div className="interface-type-tabs" role="tablist" aria-label={isEnglish ? 'Interface types' : '接口类型'}>
        {KIND_DEFS.map((def) => (
          <button
            key={def.id}
            type="button"
            role="tab"
            aria-selected={activeKind === def.id}
            className={`webui-scope-tab interface-type-tab ${activeKind === def.id ? 'is-active' : ''}`}
            onClick={() => {
              setActiveKind(def.id)
              setQuery('')
            }}
          >
            <span>{isEnglish ? def.titleEn : def.title}</span>
            <span className="interface-type-count">{itemsByKind[def.id].length}</span>
            {activeKind === def.id ? <ChevronRight size={13} /> : null}
          </button>
        ))}
      </div>

      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load interfaces: ' : '接口读取失败：'}
          {error}
          <button type="button" className="text-link interface-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel interface-panel">
        <div className="panel-toolbar interface-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search interfaces, IPv4 addresses or comments...' : '搜索接口名、IPv4 地址或注释...'}
          />
          <div className="toolbar-meta interface-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} interfaces` : `共 ${filteredEntries.length} 个${activeDef.title}接口`}</span>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={!writable || loading}
            >
              {isEnglish ? 'Add Interface' : activeDef.addLabel}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={activeKind === 'ethernet' ? <Cable size={26} /> : <Network size={26} />}
            title={
              query
                ? isEnglish ? 'No matching interfaces' : '没有匹配的接口'
                : isEnglish ? `No ${kindTitle(activeDef)} interfaces` : `还没有${activeDef.title}接口`
            }
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add an interface; the name will be generated automatically according to the interface type.'
                  : '点击下方按钮添加接口；接口名称会按类型和槽位自动生成，无需手动输入格式。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={!writable}>
                  {isEnglish ? 'Add Interface' : activeDef.addLabel}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table interface-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Interface' : '接口名称'}</th>
                  <th>{isEnglish ? 'Mode' : '接口模式'}</th>
                  <th>{isEnglish ? 'IPv4 Addresses' : 'IPv4 地址'}</th>
                  <th>{isEnglish ? 'Comment' : '注释'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const mode = activeDef.supportsMode ? readMode(entry) : 'units'
                  const ips = formatAddressList(entry, activeDef, mode)
                  const comment = readElementText(entry, 'comment')
                  return (
                    <tr key={name} className="interface-row">
                      <td>
                        <div className="interface-name-cell">
                          <span className="interface-name-icon"><Router size={16} /></span>
                          <span>
                            <strong>{name}</strong>
                            <small>{activeDef.formatter}</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <Badge tone={MODE_TONES[mode] ?? 'neutral'}>{modeLabel(mode)}</Badge>
                      </td>
                      <td>
                        {ips ? (
                          <div className="interface-ip-chips">
                            {ips.split('、').slice(0, 4).map((ip) => <code key={ip}>{ip}</code>)}
                            {ips.split('、').length > 4 ? <span>+{ips.split('、').length - 4}</span> : null}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="interface-comment-cell">{comment || <span className="muted">—</span>}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={!writable || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(activeKind, entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${name}` : `删除 ${name}`}
                            tone="danger"
                            onClick={() => void removeEntry(activeKind, entry)}
                            disabled={!writable || loading}
                          >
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

      <Modal
        open={creating}
        title={isEnglish ? 'Add Interface' : createDef.addLabel}
        width={620}
        onClose={() => {
          if (saving) return
          setCreating(false)
          setCreateError('')
        }}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(false)}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button variant="primary" icon={<Plus size={15} />} onClick={submitCreate} disabled={!previewName}>
              {isEnglish ? 'Next' : '创建并配置'}
            </Button>
          </>
        }
      >
        <div className="interface-create-form">
          <Field
            label={createDef.valueLabel}
            hint={createDef.valueHint}
            required
            error={createError || undefined}
          >
            <div className="interface-number-row">
              <TextInput
                type="number"
                inputMode="numeric"
                min={createDef.valueMin}
                max={createDef.valueMax}
                value={createNumber}
                autoFocus
                onChange={(event) => {
                  setCreateNumber(event.target.value.replace(/[^\d]/g, ''))
                  setCreateError('')
                }}
              />
              <div className="interface-name-preview">
                <span>{isEnglish ? 'Generated name' : '将生成的接口名'}</span>
                <strong>{previewName || '—'}</strong>
              </div>
            </div>
          </Field>

          {createDef.supportsMode ? (
            <Field label={isEnglish ? 'Interface mode' : '接口模式'} hint={isEnglish ? 'Choose the interface role; Layer3 is the usual routed interface.' : '选择接口用途；Layer3 是最常用的路由接口模式。'}>
              <div className="interface-mode-grid" role="radiogroup" aria-label={isEnglish ? 'Interface mode' : '接口模式'}>
                {MODE_OPTIONS.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    role="radio"
                    aria-checked={createMode === mode.id}
                    className={`interface-mode-option ${createMode === mode.id ? 'is-selected' : ''}`}
                    onClick={() => setCreateMode(mode.id)}
                  >
                    <span className="interface-mode-radio" aria-hidden="true" />
                    <span>
                      <strong>{isEnglish ? mode.labelEn : mode.label}</strong>
                      <small>{isEnglish ? mode.hintEn : mode.hint}</small>
                    </span>
                  </button>
                ))}
              </div>
            </Field>
          ) : (
            <Notice tone="info">
              {isEnglish
                ? 'The interface name is generated automatically. Configure IPv4 addresses, MTU and comment in the next step.'
                : '接口名称会自动生成；下一步可配置 IPv4 地址、MTU 与注释。'}
            </Notice>
          )}
        </div>
      </Modal>

      <Drawer
        open={editor !== null}
        title={editorTitle}
        eyebrow={editor ? `${editor.isNew ? (isEnglish ? 'New' : '新建') : (isEnglish ? 'Edit' : '编辑')} · ${editorDef ? kindTitle(editorDef) : ''}` : undefined}
        description={
          editor
            ? `${editorModeLabel} · ${isEnglish ? 'Changes are written to the candidate configuration after saving.' : '保存后写入候选配置，提交后生效。'}`
            : undefined
        }
        width={660}
        onClose={() => void requestCloseEditor()}
        footer={
          editor ? (
            <div className="interface-editor-footer">
              <Button variant="secondary" onClick={() => void requestCloseEditor()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || !writable}
                onClick={() => void saveEditor()}
              >
                {isEnglish ? 'Save' : '保存接口'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor && editorDef ? (
          <div className="interface-editor">
            {editorDef.supportsMode && editor.mode === 'aggregate' ? (
              <Notice tone="info">
                {isEnglish ? 'This interface is a member of an aggregate group:' : '该接口是聚合组成员，当前所属聚合组：'}
                <strong>{readElementText(editor.entry, 'aggregate-group')}</strong>
              </Notice>
            ) : null}
            {editorUsesLayer3 ? (
              <>
                <section className="interface-editor-section">
                  <div className="interface-editor-section-head">
                    <div>
                      <h3>{isEnglish ? 'IPv4 Configuration' : 'IPv4 配置'}</h3>
                      <p>
                        {isEnglish
                          ? 'Choose how the interface obtains its IPv4 address, then configure the matching options.'
                          : '选择接口获取 IPv4 地址的方式，并填写对应选项。'}
                      </p>
                    </div>
                    {editor.ipMode === 'static' || editor.ipMode === undefined ? (
                      <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addIpRow}>
                        {isEnglish ? 'Add Address' : '添加地址'}
                      </Button>
                    ) : null}
                  </div>

                  {editorIpModes.length > 1 || (editor.ipMode !== undefined && !editorIpModes.includes(editor.ipMode)) ? (
                    <Field
                      label={isEnglish ? 'IPv4 Type' : 'IPv4 类型'}
                      hint={isEnglish ? 'Static uses the address list; DHCP and PPPoE use the client configuration.' : '静态地址使用地址列表；DHCP 与 PPPoE 使用客户端配置。'}
                    >
                      <SelectInput
                        value={editor.ipMode ?? 'static'}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ ipMode: event.target.value as Ipv4Mode })}
                      >
                        {editorIpModes.map((mode) => (
                          <option key={mode} value={mode}>
                            {mode === 'static' ? (isEnglish ? 'Static IP' : '静态 IP') : mode === 'dhcp' ? (isEnglish ? 'DHCP Client' : 'DHCP 客户端') : 'PPPoE'}
                          </option>
                        ))}
                        {editor.ipMode && !editorIpModes.includes(editor.ipMode) ? (
                          <option value={editor.ipMode}>{editor.ipMode === 'pppoe' ? 'PPPoE' : editor.ipMode === 'dhcp' ? 'DHCP' : isEnglish ? 'Static IP' : '静态 IP'}</option>
                        ) : null}
                      </SelectInput>
                    </Field>
                  ) : null}

                  {editor.ipMode === 'dhcp' ? (
                    <>
                      <div className="interface-check-row">
                        <Checkbox
                          label={isEnglish ? 'Enable DHCP Client' : '启用 DHCP 客户端'}
                          checked={editor.dhcpEnable ?? true}
                          disabled={saving || !writable}
                          onChange={(event) => updateEditor({ dhcpEnable: event.target.checked })}
                        />
                        <Checkbox
                          label={isEnglish ? 'Create Default Route' : '自动创建默认路由'}
                          checked={editor.dhcpCreateDefaultRoute ?? true}
                          disabled={saving || !writable}
                          onChange={(event) => updateEditor({ dhcpCreateDefaultRoute: event.target.checked })}
                        />
                        <Checkbox
                          label={isEnglish ? 'Send Hostname' : '发送主机名'}
                          checked={editor.dhcpSendHostname ?? false}
                          disabled={saving || !writable}
                          onChange={(event) => updateEditor({ dhcpSendHostname: event.target.checked })}
                        />
                      </div>
                      <div className="interface-editor-grid">
                        <Field
                          label={isEnglish ? 'Default Route Metric' : '默认路由度量'}
                          hint={isEnglish ? 'Metric of the DHCP default route (1–65535); default 10.' : 'DHCP 默认路由的度量值（1–65535），默认 10。'}
                        >
                          <TextInput
                            inputMode="numeric"
                            value={editor.dhcpDefaultRouteMetric ?? '10'}
                            placeholder="10"
                            disabled={saving || !writable}
                            onChange={(event) => updateEditor({ dhcpDefaultRouteMetric: event.target.value.replace(/[^\d]/g, '') })}
                          />
                        </Field>
                        {editor.dhcpSendHostname ? (
                          <Field
                            label={isEnglish ? 'Hostname' : '主机名'}
                            hint={isEnglish ? 'Up to 64 characters; sent to the DHCP server.' : '最多 64 个字符，发送给 DHCP 服务器。'}
                          >
                            <TextInput
                              value={editor.dhcpHostname ?? ''}
                              maxLength={64}
                              spellCheck={false}
                              disabled={saving || !writable}
                              placeholder="system-hostname"
                              onChange={(event) => updateEditor({ dhcpHostname: event.target.value })}
                            />
                          </Field>
                        ) : null}
                      </div>
                    </>
                  ) : editor.ipMode === 'pppoe' ? (
                    <>
                      <div className="interface-check-row">
                        <Checkbox
                          label={isEnglish ? 'Enable PPPoE' : '启用 PPPoE'}
                          checked={editor.pppoeEnable ?? true}
                          disabled={saving || !writable}
                          onChange={(event) => updateEditor({ pppoeEnable: event.target.checked })}
                        />
                        <Checkbox
                          label={isEnglish ? 'Create Default Route' : '自动创建默认路由'}
                          checked={editor.pppoeCreateDefaultRoute ?? true}
                          disabled={saving || !writable}
                          onChange={(event) => updateEditor({ pppoeCreateDefaultRoute: event.target.checked })}
                        />
                      </div>
                      <div className="interface-editor-grid">
                        <Field label={isEnglish ? 'Authentication' : '认证方式'}>
                          <SelectInput
                            value={editor.pppoeAuthentication ?? 'PAP'}
                            disabled={saving || !writable}
                            onChange={(event) => updateEditor({ pppoeAuthentication: event.target.value as PppoeAuth })}
                          >
                            <option value="PAP">PAP</option>
                            <option value="CHAP">CHAP</option>
                            <option value="auto">{isEnglish ? 'auto' : 'auto（自动选择）'}</option>
                          </SelectInput>
                        </Field>
                        <Field label={isEnglish ? 'Username' : '用户名'} required>
                          <TextInput
                            value={editor.pppoeUsername ?? ''}
                            maxLength={255}
                            spellCheck={false}
                            autoComplete="off"
                            disabled={saving || !writable}
                            onChange={(event) => updateEditor({ pppoeUsername: event.target.value })}
                          />
                        </Field>
                        <Field
                          label={isEnglish ? 'Password' : '密码'}
                          hint={editor.pppoePasswordPresent && !editor.pppoePassword ? (isEnglish ? 'A password is already set; leave blank to keep it.' : '已有密码；留空保持不变。') : undefined}
                        >
                          <TextInput
                            type="password"
                            value={editor.pppoePassword ?? ''}
                            maxLength={255}
                            spellCheck={false}
                            autoComplete="new-password"
                            disabled={saving || !writable}
                            placeholder={editor.pppoePasswordPresent ? (isEnglish ? 'Leave blank to keep current password' : '留空保持当前密码') : undefined}
                            onChange={(event) => updateEditor({ pppoePassword: event.target.value })}
                          />
                        </Field>
                        <Field
                          label={isEnglish ? 'Default Route Metric' : '默认路由度量'}
                          hint={isEnglish ? '1–65535; default 10.' : '1–65535，默认 10。'}
                        >
                          <TextInput
                            inputMode="numeric"
                            value={editor.pppoeDefaultRouteMetric ?? '10'}
                            placeholder="10"
                            disabled={saving || !writable}
                            onChange={(event) => updateEditor({ pppoeDefaultRouteMetric: event.target.value.replace(/[^\d]/g, '') })}
                          />
                        </Field>
                        <Field label={isEnglish ? 'Access Concentrator' : '访问集中器'}>
                          <TextInput
                            value={editor.pppoeAccessConcentrator ?? ''}
                            maxLength={255}
                            spellCheck={false}
                            disabled={saving || !writable}
                            onChange={(event) => updateEditor({ pppoeAccessConcentrator: event.target.value })}
                          />
                        </Field>
                        <Field label={isEnglish ? 'Service' : '服务名'}>
                          <TextInput
                            value={editor.pppoeService ?? ''}
                            maxLength={255}
                            spellCheck={false}
                            disabled={saving || !writable}
                            onChange={(event) => updateEditor({ pppoeService: event.target.value })}
                          />
                        </Field>
                      </div>
                    </>
                  ) : (
                    <>
                      {editor.ipEntries.length === 0 ? (
                        <div className="interface-empty-note">
                          {isEnglish ? 'No IPv4 address yet. Add an address for routed traffic.' : '尚未配置 IPv4 地址。路由接口通常至少需要一个地址。'}
                        </div>
                      ) : (
                        <div className="interface-ip-editor">
                          {editor.ipEntries.map((item, index) => (
                            <div className="interface-ip-row" key={`ipv4-${index}`}>
                              <TextInput
                                value={item.attributes.name ?? ''}
                                placeholder={isEnglish ? 'for example 192.168.1.1/24' : '例如 192.168.1.1/24'}
                                spellCheck={false}
                                autoComplete="off"
                                onChange={(event) => updateIpRow(index, event.target.value)}
                              />
                              <IconButton
                                label={isEnglish ? 'Remove address' : '移除地址'}
                                tone="danger"
                                onClick={() => removeIpRow(index)}
                              >
                                <Trash2 size={15} />
                              </IconButton>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </section>

                {editor.ipv6Mode === 'pppoe' || editor.ipv6Mode === 'inherited' ? (
                  <section className="interface-editor-section">
                    <div className="interface-editor-section-head">
                      <div>
                        <h3>{isEnglish ? 'IPv6 Configuration' : 'IPv6 配置'}</h3>
                      </div>
                    </div>
                    <Notice tone="info">
                      {editor.ipv6Mode === 'pppoe'
                        ? isEnglish
                          ? 'IPv6 on this interface uses PPPoEv6. The existing configuration is preserved and is not edited here.'
                          : '当前接口的 IPv6 使用 PPPoEv6 模式；本页保留现有配置，暂不在此编辑。'
                        : isEnglish
                          ? 'IPv6 on this interface is inherited. The existing configuration is preserved and is not edited here.'
                          : '当前接口的 IPv6 使用继承模式；本页保留现有配置，暂不在此编辑。'}
                    </Notice>
                  </section>
                ) : (
                  <section className="interface-editor-section">
                    <div className="interface-editor-section-head">
                      <div>
                        <h3>{isEnglish ? 'IPv6 Configuration' : 'IPv6 配置'}</h3>
                        <p>
                          {isEnglish
                            ? 'Configure static IPv6 addresses or the DHCPv6 client; disabling removes IPv6 configuration from this interface.'
                            : '配置 IPv6 静态地址或 DHCPv6 客户端；停用会移除接口上的 IPv6 配置。'}
                        </p>
                      </div>
                      {editor.ipv6Mode === 'static' ? (
                        <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addIpv6Row}>
                          {isEnglish ? 'Add IPv6 Address' : '添加 IPv6 地址'}
                        </Button>
                      ) : null}
                    </div>
                    <Field label={isEnglish ? 'IPv6 Mode' : 'IPv6 模式'}>
                      <SelectInput
                        value={editor.ipv6Mode ?? 'disabled'}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ ipv6Mode: event.target.value as Ipv6Mode })}
                      >
                        <option value="disabled">{isEnglish ? 'Disabled' : '停用'}</option>
                        <option value="static">{isEnglish ? 'Static IPv6' : '静态 IPv6'}</option>
                        <option value="dhcp">{isEnglish ? 'DHCPv6 Client' : 'DHCPv6 客户端'}</option>
                      </SelectInput>
                    </Field>
                    {editor.ipv6Mode === 'static' ? (
                      (editor.ipv6Entries ?? []).length === 0 ? (
                        <div className="interface-empty-note">
                          {isEnglish ? 'No IPv6 address yet.' : '尚未配置 IPv6 地址。'}
                        </div>
                      ) : (
                        <div className="interface-ip-editor">
                          {(editor.ipv6Entries ?? []).map((item, index) => (
                            <div className="interface-ip-row" key={`ipv6-${index}`}>
                              <TextInput
                                value={item.attributes.name ?? ''}
                                placeholder={isEnglish ? 'for example 2001:db8::1/64' : '例如 2001:db8::1/64'}
                                spellCheck={false}
                                autoComplete="off"
                                onChange={(event) => updateIpv6Row(index, event.target.value)}
                              />
                              <IconButton
                                label={isEnglish ? 'Remove IPv6 address' : '移除 IPv6 地址'}
                                tone="danger"
                                onClick={() => removeIpv6Row(index)}
                              >
                                <Trash2 size={15} />
                              </IconButton>
                            </div>
                          ))}
                        </div>
                      )
                    ) : null}
                    {editor.ipv6Mode === 'dhcp' ? (
                      <div className="interface-editor-grid">
                        <Field
                          label={isEnglish ? 'Accept Router Advertised Route' : '接受路由器通告路由'}
                          hint={isEnglish ? 'Accept the default route advertised by the IPv6 router.' : '接受 IPv6 路由器通告的默认路由。'}
                        >
                          <Checkbox
                            label={isEnglish ? 'Accept RA Route' : '接受 RA 路由'}
                            checked={editor.ipv6DhcpAcceptRaRoute ?? true}
                            disabled={saving || !writable}
                            onChange={(event) => updateEditor({ ipv6DhcpAcceptRaRoute: event.target.checked })}
                          />
                        </Field>
                        <Field
                          label={isEnglish ? 'Default Route Metric' : '默认路由度量'}
                          hint={isEnglish ? '1–65535; default 10.' : '1–65535，默认 10。'}
                        >
                          <TextInput
                            inputMode="numeric"
                            value={editor.ipv6DhcpDefaultRouteMetric ?? '10'}
                            placeholder="10"
                            disabled={saving || !writable}
                            onChange={(event) => updateEditor({ ipv6DhcpDefaultRouteMetric: event.target.value.replace(/[^\d]/g, '') })}
                          />
                        </Field>
                      </div>
                    ) : null}
                  </section>
                )}

                <section className="interface-editor-section">
                  <div className="interface-editor-section-head">
                    <div>
                      <h3>{isEnglish ? 'General' : '基本设置'}</h3>
                    </div>
                  </div>
                  <div className="interface-editor-grid">
                    <Field
                      label="MTU"
                      hint={isEnglish ? 'Optional. Range 576–9216; leave empty to use the platform default.' : '可选，范围 576–9216；留空使用平台默认值。'}
                    >
                      <TextInput
                        type="number"
                        inputMode="numeric"
                        min={576}
                        max={9216}
                        value={editor.mtu}
                        placeholder="1500"
                        onChange={(event) => updateEditor({ mtu: event.target.value.replace(/[^\d]/g, '') })}
                      />
                    </Field>
                    <Field label={isEnglish ? 'Comment' : '注释'} hint={isEnglish ? 'Optional description for this interface.' : '可选，用于说明接口用途。'}>
                      <TextInput
                        value={editor.comment}
                        maxLength={1023}
                        placeholder={isEnglish ? 'Optional description' : '可选说明'}
                        onChange={(event) => updateEditor({ comment: event.target.value })}
                      />
                    </Field>
                    {editorDef.id === 'ethernet' ? (
                      <Field
                        label={isEnglish ? 'Link State' : '链路状态'}
                        hint={isEnglish ? 'Auto detects the physical link; Up/Down force the link state.' : 'Auto 自动检测物理链路；Up/Down 强制链路状态。'}
                      >
                        <SelectInput
                          value={editor.linkState ?? 'auto'}
                          disabled={saving || !writable}
                          onChange={(event) => updateEditor({ linkState: event.target.value as 'auto' | 'up' | 'down' })}
                        >
                          <option value="auto">auto</option>
                          <option value="up">up</option>
                          <option value="down">down</option>
                        </SelectInput>
                      </Field>
                    ) : null}
                  </div>
                </section>

                <section className="interface-editor-section">
                  <div className="interface-editor-section-head">
                    <div>
                      <h3>{isEnglish ? 'Advanced Options' : '高级选项'}</h3>
                      <p>
                        {isEnglish
                          ? 'Bind management/netflow profiles, LLDP and TCP MSS adjustment. Other existing settings are preserved.'
                          : '配置接口管理 / Netflow Profile、LLDP 与 TCP MSS 调整；其它现有配置会保留。'}
                      </p>
                    </div>
                  </div>
                  <div className="interface-editor-grid">
                    <Field
                      label={isEnglish ? 'Interface Management Profile' : '接口管理配置文件'}
                      hint={
                        sortedMgmtProfiles.length === 0
                          ? isEnglish
                            ? 'No interface management profiles exist yet (Network > Network Profiles > Interface Mgmt).'
                            : '尚无接口管理配置文件；请先在「网络 > 网络配置文件 > 接口管理」中创建。'
                          : isEnglish
                            ? 'Allow selected management services on this interface.'
                            : '允许在此接口上使用所选管理服务。'
                      }
                    >
                      <SelectInput
                        value={editor.interfaceMgmtProfile ?? ''}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ interfaceMgmtProfile: event.target.value })}
                      >
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {editor.interfaceMgmtProfile && !sortedMgmtProfiles.includes(editor.interfaceMgmtProfile) ? (
                          <option value={editor.interfaceMgmtProfile}>{editor.interfaceMgmtProfile}</option>
                        ) : null}
                        {sortedMgmtProfiles.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </SelectInput>
                    </Field>
                    <Field
                      label={isEnglish ? 'Netflow Profile' : 'Netflow 配置文件'}
                      hint={
                        sortedNetflowProfiles.length === 0
                          ? isEnglish
                            ? 'No Netflow server profiles exist yet (Device > Server Profiles > Netflow).'
                            : '尚无 Netflow 服务器配置文件；请先在「设备 > 服务器配置文件 > Netflow」中创建。'
                          : isEnglish
                            ? 'Export flow records for this interface.'
                            : '为此接口导出流记录。'
                      }
                    >
                      <SelectInput
                        value={editor.netflowProfile ?? ''}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ netflowProfile: event.target.value })}
                      >
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {editor.netflowProfile && !sortedNetflowProfiles.includes(editor.netflowProfile) ? (
                          <option value={editor.netflowProfile}>{editor.netflowProfile}</option>
                        ) : null}
                        {sortedNetflowProfiles.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </SelectInput>
                    </Field>
                  </div>
                  {supportsSdwanLink(editorDef) ? (
                    <div className="interface-advanced-block">
                      <Checkbox
                        label={isEnglish ? 'Enable SD-WAN Link Settings' : '启用 SD-WAN 链路设置'}
                        checked={editor.sdwanLinkEnabled ?? false}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ sdwanLinkEnabled: event.target.checked })}
                      />
                      {editor.sdwanLinkEnabled ? (
                        <div className="interface-editor-grid">
                          <Field
                            label={isEnglish ? 'SD-WAN Interface Profile' : 'SD-WAN 接口配置文件'}
                            hint={
                              sortedSdwanProfiles.length === 0
                                ? isEnglish
                                  ? 'No SD-WAN interface profiles exist yet; create one under Network > Network Profiles > SD-WAN Interface Profile first.'
                                  : '尚无 SD-WAN 接口配置文件；请先在「网络 > 网络配置文件 > SD-WAN 接口配置文件」中创建。'
                                : isEnglish
                                  ? 'Required when SD-WAN link settings are enabled.'
                                  : '启用 SD-WAN 链路设置时必须选择。'
                            }
                          >
                            <SelectInput
                              value={editor.sdwanLinkProfile ?? ''}
                              disabled={saving || !writable}
                              onChange={(event) => updateEditor({ sdwanLinkProfile: event.target.value })}
                            >
                              <option value="">{isEnglish ? 'Select a profile' : '选择配置文件'}</option>
                              {editor.sdwanLinkProfile && !sortedSdwanProfiles.includes(editor.sdwanLinkProfile) ? (
                                <option value={editor.sdwanLinkProfile}>{editor.sdwanLinkProfile}</option>
                              ) : null}
                              {sortedSdwanProfiles.map((name) => (
                                <option key={name} value={name}>
                                  {name}
                                </option>
                              ))}
                            </SelectInput>
                          </Field>
                          <Field label={isEnglish ? 'IPv6 on SD-WAN Link' : 'SD-WAN 链路 IPv6'}>
                            <Checkbox
                              label={isEnglish ? 'Enable IPv6 on this SD-WAN link' : '在此 SD-WAN 链路上启用 IPv6'}
                              checked={editor.sdwanLinkIpv6 ?? false}
                              disabled={saving || !writable}
                              onChange={(event) => updateEditor({ sdwanLinkIpv6: event.target.checked })}
                            />
                          </Field>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {editorLldpAllowed ? (
                    <div className="interface-advanced-block">
                      <Checkbox
                        label={isEnglish ? 'Enable LLDP on this interface' : '在此接口启用 LLDP'}
                        checked={editor.lldpEnabled ?? false}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ lldpEnabled: event.target.checked })}
                      />
                      {editor.lldpEnabled ? (
                        <Field
                          label={isEnglish ? 'LLDP Profile' : 'LLDP 配置文件'}
                          hint={
                            sortedLldpProfiles.length === 0
                              ? isEnglish
                                ? 'No LLDP profiles exist yet (Network > Network Profiles > LLDP Profile).'
                                : '尚无 LLDP 配置文件；请先在「网络 > 网络配置文件 > LLDP Profile」中创建。'
                              : undefined
                          }
                        >
                          <SelectInput
                            value={editor.lldpProfile ?? ''}
                            disabled={saving || !writable}
                            onChange={(event) => updateEditor({ lldpProfile: event.target.value })}
                          >
                            <option value="">{isEnglish ? 'None' : '无'}</option>
                            {editor.lldpProfile && !sortedLldpProfiles.includes(editor.lldpProfile) ? (
                              <option value={editor.lldpProfile}>{editor.lldpProfile}</option>
                            ) : null}
                            {sortedLldpProfiles.map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </SelectInput>
                        </Field>
                      ) : null}
                    </div>
                  ) : null}
                  {editorMssAllowed && editor.ipMode !== 'pppoe' ? (
                    <div className="interface-advanced-block">
                      <Checkbox
                        label={isEnglish ? 'Adjust TCP MSS' : '调整 TCP MSS'}
                        checked={editor.mssAdjustEnabled ?? false}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ mssAdjustEnabled: event.target.checked })}
                      />
                      {editor.mssAdjustEnabled ? (
                        <div className="interface-editor-grid">
                          <Field
                            label={isEnglish ? 'IPv4 MSS Adjustment' : 'IPv4 MSS 调整值'}
                            hint={isEnglish ? '40–300 bytes; default 40.' : '40–300 字节，默认 40。'}
                          >
                            <TextInput
                              inputMode="numeric"
                              value={editor.mssIpv4 ?? '40'}
                              disabled={saving || !writable}
                              onChange={(event) => updateEditor({ mssIpv4: event.target.value.replace(/[^\d]/g, '') })}
                            />
                          </Field>
                          <Field
                            label={isEnglish ? 'IPv6 MSS Adjustment' : 'IPv6 MSS 调整值'}
                            hint={isEnglish ? '60–300 bytes; default 60.' : '60–300 字节，默认 60。'}
                          >
                            <TextInput
                              inputMode="numeric"
                              value={editor.mssIpv6 ?? '60'}
                              disabled={saving || !writable}
                              onChange={(event) => updateEditor({ mssIpv6: event.target.value.replace(/[^\d]/g, '') })}
                            />
                          </Field>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </section>

                {editorArpNdpAllowed ? (
                  <section className="interface-editor-section">
                    <div className="interface-editor-section-head">
                      <div>
                        <h3>{isEnglish ? 'ARP / NDP Configuration' : 'ARP / NDP 配置'}</h3>
                        <p>
                          {isEnglish
                            ? 'Configure static ARP entries and NDP proxy addresses. Empty rows are ignored when saving.'
                            : '配置静态 ARP 项与 NDP 代理地址；空行会在保存时忽略。'}
                        </p>
                      </div>
                    </div>
                    <div className="interface-advanced-block">
                      <div className="interface-editor-section-head">
                        <div>
                          <h3>{isEnglish ? 'ARP Table' : 'ARP 表'}</h3>
                        </div>
                        <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addArpRow}>
                          {isEnglish ? 'Add ARP Entry' : '添加 ARP 项'}
                        </Button>
                      </div>
                      {(editor.arpEntries ?? []).length === 0 ? (
                        <div className="interface-empty-note">
                          {isEnglish ? 'No ARP entries yet.' : '尚未配置 ARP 项。'}
                        </div>
                      ) : (
                        <div className="interface-arp-editor">
                          {(editor.arpEntries ?? []).map((item, index) => (
                            <div className="interface-arp-row" key={`arp-${index}`}>
                              <TextInput
                                value={item.attributes.name ?? ''}
                                placeholder="192.168.1.10"
                                spellCheck={false}
                                autoComplete="off"
                                aria-label={isEnglish ? `ARP IP address ${index + 1}` : `ARP IP 地址 ${index + 1}`}
                                onChange={(event) => updateArpRow(index, { ip: event.target.value })}
                              />
                              <TextInput
                                value={readElementText(item, 'hw-address')}
                                placeholder="aa:bb:cc:dd:ee:ff"
                                spellCheck={false}
                                autoComplete="off"
                                aria-label={isEnglish ? `ARP MAC address ${index + 1}` : `ARP MAC 地址 ${index + 1}`}
                                onChange={(event) => updateArpRow(index, { mac: event.target.value })}
                              />
                              <IconButton
                                label={isEnglish ? 'Remove ARP entry' : '移除 ARP 项'}
                                tone="danger"
                                onClick={() => removeArpRow(index)}
                              >
                                <Trash2 size={15} />
                              </IconButton>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="interface-advanced-block">
                      <Checkbox
                        label={isEnglish ? 'Enable NDP Proxy' : '启用 NDP 代理'}
                        checked={editor.ndpProxyEnabled ?? false}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ ndpProxyEnabled: event.target.checked })}
                      />
                      {editor.ndpProxyEnabled ? (
                        <>
                          <div className="interface-editor-section-head">
                            <div>
                              <h3>{isEnglish ? 'NDP Proxy Addresses' : 'NDP 代理地址'}</h3>
                            </div>
                            <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addNdpAddress}>
                              {isEnglish ? 'Add NDP Address' : '添加 NDP 地址'}
                            </Button>
                          </div>
                          {(editor.ndpProxyAddresses ?? []).length === 0 ? (
                            <div className="interface-empty-note">
                              {isEnglish ? 'No NDP proxy addresses yet.' : '尚未配置 NDP 代理地址。'}
                            </div>
                          ) : (
                            <div className="interface-arp-editor">
                              {(editor.ndpProxyAddresses ?? []).map((item, index) => (
                                <div className="interface-ndp-row" key={`ndp-${index}`}>
                                  <TextInput
                                    value={item.attributes.name ?? ''}
                                    placeholder="2001:db8::/64"
                                    spellCheck={false}
                                    autoComplete="off"
                                    aria-label={isEnglish ? `NDP proxy address ${index + 1}` : `NDP 代理地址 ${index + 1}`}
                                    onChange={(event) => updateNdpAddress(index, { value: event.target.value })}
                                  />
                                  <Checkbox
                                    label={isEnglish ? 'Negate' : '取反'}
                                    checked={readBool(item, 'negate', false)}
                                    disabled={saving || !writable}
                                    onChange={(event) => updateNdpAddress(index, { negate: event.target.checked })}
                                  />
                                  <IconButton
                                    label={isEnglish ? 'Remove NDP address' : '移除 NDP 地址'}
                                    tone="danger"
                                    onClick={() => removeNdpAddress(index)}
                                  >
                                    <Trash2 size={15} />
                                  </IconButton>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      ) : null}
                    </div>
                  </section>
                ) : null}
              </>
            ) : editorDef.id === 'sdwan' ? (
              <>
                <section className="interface-editor-section">
                  <div className="interface-editor-section-head">
                    <div>
                      <h3>SD-WAN</h3>
                      <p>
                        {isEnglish
                          ? 'SD-WAN logical interfaces are not routed Layer3 interfaces: they define a VIF protocol and bind member interfaces, without IPv4/IPv6 or MTU fields.'
                          : 'SD-WAN 逻辑接口不是普通三层接口：它定义 VIF 协议并绑定成员接口，不写 IPv4/IPv6 或 MTU。'}
                      </p>
                    </div>
                  </div>
                  <div className="interface-editor-grid">
                    <Field
                      label={isEnglish ? 'Protocol' : '协议'}
                      hint={isEnglish ? 'IPv4 VIF / IPv6 VIF / Tunnel VIF (none).' : 'IPv4 VIF / IPv6 VIF / 隧道 VIF（none）。'}
                    >
                      <SelectInput
                        value={editor.sdwanProtocol ?? 'none'}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ sdwanProtocol: event.target.value as SdwanProtocol })}
                      >
                        <option value="none">none</option>
                        <option value="ipv4">ipv4</option>
                        <option value="ipv6">ipv6</option>
                      </SelectInput>
                    </Field>
                    <Field
                      label={isEnglish ? 'Link Tag' : '链路标记'}
                      hint={
                        sortedTags.length === 0
                          ? isEnglish
                            ? 'No tags exist yet; create one under Objects > Tags first.'
                            : '尚无标记；请先在「对象 > 标记」中创建。'
                          : isEnglish
                            ? 'Select a shared tag to use as the SD-WAN link tag.'
                            : '选择共享标记作为 SD-WAN 链路标记。'
                      }
                    >
                      <SelectInput
                        value={editor.sdwanLinkTag ?? ''}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ sdwanLinkTag: event.target.value })}
                      >
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {editor.sdwanLinkTag && !sortedTags.includes(editor.sdwanLinkTag) ? (
                          <option value={editor.sdwanLinkTag}>{editor.sdwanLinkTag}</option>
                        ) : null}
                        {sortedTags.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </SelectInput>
                    </Field>
                    <Field label={isEnglish ? 'Cluster Name' : '集群名称'} hint={isEnglish ? 'Up to 64 characters.' : '最多 64 个字符。'}>
                      <TextInput
                        value={editor.sdwanClusterName ?? ''}
                        maxLength={64}
                        spellCheck={false}
                        disabled={saving || !writable}
                        onChange={(event) => updateEditor({ sdwanClusterName: event.target.value })}
                      />
                    </Field>
                  </div>
                  <Field
                    label={isEnglish ? 'Member Interfaces' : '成员接口'}
                    hint={isEnglish ? 'Select Ethernet or tunnel interfaces with SD-WAN link settings enabled to join this SD-WAN VIF.' : '选择已启用 SD-WAN 链路设置的以太网或隧道接口，加入此 SD-WAN VIF。'}
                  >
                    <MultiSelect
                      value={editor.sdwanInterfaces ?? []}
                      onChange={(sdwanInterfaces) => updateEditor({ sdwanInterfaces })}
                      options={sdwanMemberOptions}
                      allowCustom
                      exclusiveAny={false}
                      placeholder={isEnglish ? 'Select Ethernet or tunnel interfaces...' : '选择以太网或隧道接口...'}
                      disabled={saving || !writable}
                    />
                  </Field>
                </section>
                <section className="interface-editor-section">
                  <div className="interface-editor-section-head">
                    <div>
                      <h3>{isEnglish ? 'General' : '基本设置'}</h3>
                    </div>
                  </div>
                  <Field label={isEnglish ? 'Comment' : '注释'} hint={isEnglish ? 'Optional description for this interface.' : '可选，用于说明接口用途。'}>
                    <TextInput
                      value={editor.comment}
                      maxLength={1023}
                      placeholder={isEnglish ? 'Optional description' : '可选说明'}
                      onChange={(event) => updateEditor({ comment: event.target.value })}
                    />
                  </Field>
                </section>
              </>
            ) : (
              <>
                {editorDef.supportsMode ? (
                  <Notice tone="info">
                    {isEnglish
                      ? `The interface mode is ${MODE_LABELS[editor.mode] ?? editor.mode}. Available options depend on the mode.`
                      : `当前接口模式为 ${MODE_LABELS[editor.mode] ?? editor.mode}。可用选项取决于该模式。`}
                  </Notice>
                ) : null}
                <section className="interface-editor-section">
                  <div className="interface-editor-section-head">
                    <div>
                      <h3>{isEnglish ? 'General' : '基本设置'}</h3>
                    </div>
                  </div>
                  <div className="interface-editor-grid">
                    <Field label={isEnglish ? 'Comment' : '注释'} hint={isEnglish ? 'Optional description for this interface.' : '可选，用于说明接口用途。'}>
                      <TextInput
                        value={editor.comment}
                        maxLength={1023}
                        placeholder={isEnglish ? 'Optional description' : '可选说明'}
                        onChange={(event) => updateEditor({ comment: event.target.value })}
                      />
                    </Field>
                    {editorDef.id === 'ethernet' ? (
                      <Field
                        label={isEnglish ? 'Link State' : '链路状态'}
                        hint={isEnglish ? 'Auto detects the physical link; Up/Down force the link state.' : 'Auto 自动检测物理链路；Up/Down 强制链路状态。'}
                      >
                        <SelectInput
                          value={editor.linkState ?? 'auto'}
                          disabled={saving || !writable}
                          onChange={(event) => updateEditor({ linkState: event.target.value as 'auto' | 'up' | 'down' })}
                        >
                          <option value="auto">auto</option>
                          <option value="up">up</option>
                          <option value="down">down</option>
                        </SelectInput>
                      </Field>
                    ) : null}
                  </div>
                </section>
                {editorSwitchAdvancedAllowed ? (
                  <section className="interface-editor-section">
                    <div className="interface-editor-section-head">
                      <div>
                        <h3>{isEnglish ? 'Advanced Options' : '高级选项'}</h3>
                      </div>
                    </div>
                    <div className="interface-editor-grid">
                      <Field
                        label={isEnglish ? 'Netflow Profile' : 'Netflow 配置文件'}
                        hint={
                          sortedNetflowProfiles.length === 0
                            ? isEnglish
                              ? 'No Netflow server profiles exist yet (Device > Server Profiles > Netflow).'
                              : '尚无 Netflow 服务器配置文件；请先在「设备 > 服务器配置文件 > Netflow」中创建。'
                            : isEnglish
                              ? 'Export flow records for this interface.'
                              : '为此接口导出流记录。'
                        }
                      >
                        <SelectInput
                          value={editor.netflowProfile ?? ''}
                          disabled={saving || !writable}
                          onChange={(event) => updateEditor({ netflowProfile: event.target.value })}
                        >
                          <option value="">{isEnglish ? 'None' : '无'}</option>
                          {editor.netflowProfile && !sortedNetflowProfiles.includes(editor.netflowProfile) ? (
                            <option value={editor.netflowProfile}>{editor.netflowProfile}</option>
                          ) : null}
                          {sortedNetflowProfiles.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </SelectInput>
                      </Field>
                    </div>
                    {editor.mode !== 'tap' && editorLldpAllowed ? (
                      <div className="interface-advanced-block">
                        <Checkbox
                          label={isEnglish ? 'Enable LLDP on this interface' : '在此接口启用 LLDP'}
                          checked={editor.lldpEnabled ?? false}
                          disabled={saving || !writable}
                          onChange={(event) => updateEditor({ lldpEnabled: event.target.checked })}
                        />
                        {editor.lldpEnabled ? (
                          <Field
                            label={isEnglish ? 'LLDP Profile' : 'LLDP 配置文件'}
                            hint={
                              sortedLldpProfiles.length === 0
                                ? isEnglish
                                  ? 'No LLDP profiles exist yet (Network > Network Profiles > LLDP Profile).'
                                  : '尚无 LLDP 配置文件；请先在「网络 > 网络配置文件 > LLDP Profile」中创建。'
                                : undefined
                            }
                          >
                            <SelectInput
                              value={editor.lldpProfile ?? ''}
                              disabled={saving || !writable}
                              onChange={(event) => updateEditor({ lldpProfile: event.target.value })}
                            >
                              <option value="">{isEnglish ? 'None' : '无'}</option>
                              {editor.lldpProfile && !sortedLldpProfiles.includes(editor.lldpProfile) ? (
                                <option value={editor.lldpProfile}>{editor.lldpProfile}</option>
                              ) : null}
                              {sortedLldpProfiles.map((name) => (
                                <option key={name} value={name}>
                                  {name}
                                </option>
                              ))}
                            </SelectInput>
                          </Field>
                        ) : null}
                      </div>
                    ) : null}
                  </section>
                ) : null}
              </>
            )}
            {editorZoneKind || editorAllowsVr ? (
              <section className="interface-editor-section">
                <div className="interface-editor-section-head">
                  <div>
                    <h3>{isEnglish ? 'Zone & Routing' : '安全域与路由'}</h3>
                    <p>
                      {isEnglish
                        ? 'Assign the interface to a matching security zone and, for Layer3 interfaces, a virtual router. Membership changes are saved together with the interface.'
                        : '将接口加入匹配类型的安全域；三层接口还可加入虚拟路由器。成员变更会与接口一起写入候选配置。'}
                    </p>
                  </div>
                </div>
                <div className="interface-editor-grid">
                  {editorZoneKind ? (
                    <Field
                      label={isEnglish ? 'Security Zone' : '安全域'}
                      hint={
                        isEnglish
                          ? 'Only zones of the same interface type are listed. Leave unassigned to remove the interface from zones.'
                          : '仅列出与当前接口类型一致的安全域；选择“未分配”会从安全域中移除该接口。'
                      }
                    >
                      <SelectInput
                        value={editor?.zone ?? ''}
                        onChange={(event) => updateEditor({ zone: event.target.value })}
                        disabled={saving || !writable}
                      >
                        <option value="">{isEnglish ? 'Unassigned' : '未分配'}</option>
                        {editor?.zone && !editorZoneOptions.some((zone) => zone.name === editor.zone) ? (
                          <option value={editor.zone}>{editor.zone}</option>
                        ) : null}
                        {editorZoneOptions.map((zone) => (
                          <option key={zone.name} value={zone.name}>
                            {zone.name} ({zoneKindLabel(zone.type, isEnglish)})
                          </option>
                        ))}
                      </SelectInput>
                    </Field>
                  ) : null}
                  {editorAllowsVr ? (
                    <Field
                      label={isEnglish ? 'Virtual Router' : '虚拟路由器'}
                      hint={
                        isEnglish
                          ? 'Layer3 interfaces can join one virtual router. Leave unassigned to remove the interface from all virtual routers.'
                          : '三层接口可加入一个虚拟路由器；选择“未分配”会从所有虚拟路由器中移除该接口。'
                      }
                    >
                      <SelectInput
                        value={editor?.virtualRouter ?? ''}
                        onChange={(event) => updateEditor({ virtualRouter: event.target.value })}
                        disabled={saving || !writable}
                      >
                        <option value="">{isEnglish ? 'Unassigned' : '未分配'}</option>
                        {editor?.virtualRouter && !editorVrOptions.some((router) => router.name === editor.virtualRouter) ? (
                          <option value={editor.virtualRouter}>{editor.virtualRouter}</option>
                        ) : null}
                        {editorVrOptions.map((router) => (
                          <option key={router.name} value={router.name}>
                            {router.name}
                          </option>
                        ))}
                      </SelectInput>
                    </Field>
                  ) : null}
                </div>
                {editorZoneKind && editorZoneOptions.length === 0 ? (
                  <div className="interface-empty-note">
                    {isEnglish
                      ? 'No matching security zones exist yet. Create one in Network > Zones first.'
                      : '尚无匹配类型的安全域；请先在「网络 > 安全域」中创建。'}
                  </div>
                ) : null}
                {editorAllowsVr && editorVrOptions.length === 0 ? (
                  <div className="interface-empty-note">
                    {isEnglish
                      ? 'No virtual routers exist yet. Create one in Network > Virtual Routers first.'
                      : '尚无虚拟路由器；请先在「网络 > 虚拟路由器」中创建。'}
                  </div>
                ) : null}
              </section>
            ) : null}
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="interface-editor-note">
              {isEnglish ? 'Interface name is generated automatically and cannot be edited here.' : '接口名称按类型与槽位自动生成，本页无需手动填写。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}

