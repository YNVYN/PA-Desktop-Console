import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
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
import { usePagedList } from '../lib/use-paged-list'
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
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './ZoneProtectionPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/zone-protection-profile`
const FLOOD_KEYS = ['tcp-syn', 'udp', 'icmp', 'icmpv6', 'other-ip'] as const
type FloodKey = (typeof FLOOD_KEYS)[number]
type FloodState = {
  key: FloodKey
  enable: boolean
  action: 'red' | 'syn-cookies'
  alarm: string
  activate: string
  maximal: string
}
type ScanState = {
  key: string
  name: string
  action: 'allow' | 'alert' | 'block' | 'block-ip'
  trackBy: 'source' | 'source-and-destination'
  duration: string
  interval: string
  threshold: string
  entry: XmlElement | null
}
type ProtocolState = {
  key: string
  name: string
  etherType: string
  enable: boolean
  entry: XmlElement | null
}
type TagState = {
  key: string
  name: string
  tag: string
  enable: boolean
  entry: XmlElement | null
}
type ZoneTab = 'flood' | 'recon' | 'packet' | 'protocol' | 'sgt' | 'inspect'
type ZoneEditor = {
  isNew: boolean
  originalName: string
  name: string
  description: string
  floods: Record<FloodKey, FloodState>
  scans: ScanState[]
  whiteList: string[]
  bools: Record<string, boolean>
  enums: { tcpRejectNonSyn: string; stripMptcpOption: string; asymmetricPath: string }
  ipv6: Record<string, boolean>
  nonIpListType: string
  protocols: ProtocolState[]
  tags: TagState[]
  entry: XmlElement | null
}
type ZoneRow = Omit<ZoneEditor, 'isNew' | 'originalName' | 'entry'> & {
  key: string
  entry: XmlElement
}

const BOOL_FIELDS = [
  'discard-ip-spoof',
  'discard-ip-frag',
  'discard-icmp-ping-zero-id',
  'discard-icmp-frag',
  'discard-icmp-large-packet',
  'discard-icmp-error',
  'suppress-icmp-timeexceeded',
  'suppress-icmp-needfrag',
  'discard-strict-source-routing',
  'discard-loose-source-routing',
  'discard-timestamp',
  'discard-record-route',
  'discard-security',
  'discard-stream-id',
  'discard-unknown-option',
  'discard-malformed-option',
  'discard-overlapping-tcp-segment-mismatch',
  'strict-ip-check',
  'remove-tcp-timestamp',
  'discard-tcp-split-handshake',
  'discard-tcp-syn-with-data',
  'discard-tcp-synack-with-data',
  'strip-tcp-fast-open-and-data'
] as const
const BOOL_DEFAULTS: Record<string, boolean> = {
  'discard-tcp-syn-with-data': true,
  'discard-tcp-synack-with-data': true
}
const BOOL_LABELS: Record<string, { en: string; zh: string }> = {
  'discard-ip-spoof': { en: 'Discard Spoofed IP Packet', zh: '丢弃伪造 IP 包' },
  'discard-ip-frag': { en: 'Discard IP Fragment', zh: '丢弃 IP 分片' },
  'discard-icmp-ping-zero-id': {
    en: 'Discard ICMP Ping with Zero ID',
    zh: '丢弃 ID 为 0 的 ICMP Ping'
  },
  'discard-icmp-frag': { en: 'Discard ICMP Fragment', zh: '丢弃 ICMP 分片' },
  'discard-icmp-large-packet': {
    en: 'Discard Large ICMP Packet',
    zh: '丢弃超大 ICMP 包'
  },
  'discard-icmp-error': { en: 'Discard ICMP Error Packet', zh: '丢弃 ICMP 错误包' },
  'suppress-icmp-timeexceeded': {
    en: 'Suppress ICMP Time Exceeded',
    zh: '抑制 ICMP 超时'
  },
  'suppress-icmp-needfrag': { en: 'Suppress ICMP Need Frag', zh: '抑制 ICMP 需要分片' },
  'discard-strict-source-routing': {
    en: 'Discard Strict Source Routing',
    zh: '丢弃严格源路由'
  },
  'discard-loose-source-routing': {
    en: 'Discard Loose Source Routing',
    zh: '丢弃松散源路由'
  },
  'discard-timestamp': { en: 'Discard Timestamp Option', zh: '丢弃时间戳选项' },
  'discard-record-route': { en: 'Discard Record Route Option', zh: '丢弃记录路由选项' },
  'discard-security': { en: 'Discard Security Option', zh: '丢弃安全选项' },
  'discard-stream-id': { en: 'Discard Stream ID Option', zh: '丢弃流 ID 选项' },
  'discard-unknown-option': {
    en: 'Discard Unknown IP Option',
    zh: '丢弃未知 IP 选项'
  },
  'discard-malformed-option': {
    en: 'Discard Malformed IP Option',
    zh: '丢弃畸形 IP 选项'
  },
  'discard-overlapping-tcp-segment-mismatch': {
    en: 'Discard Overlapping TCP Segment',
    zh: '丢弃重叠 TCP 分片'
  },
  'strict-ip-check': { en: 'Strict IP Address Check', zh: '严格 IP 地址检查' },
  'remove-tcp-timestamp': { en: 'Remove TCP Timestamp', zh: '移除 TCP 时间戳' },
  'discard-tcp-split-handshake': {
    en: 'Discard TCP Split Handshake',
    zh: '丢弃 TCP 拆分握手'
  },
  'discard-tcp-syn-with-data': {
    en: 'Discard TCP SYN with Data',
    zh: '丢弃带数据的 TCP SYN'
  },
  'discard-tcp-synack-with-data': {
    en: 'Discard TCP SYN-ACK with Data',
    zh: '丢弃带数据的 TCP SYN-ACK'
  },
  'strip-tcp-fast-open-and-data': {
    en: 'Strip TCP Fast Open and Data',
    zh: '剥离 TCP Fast Open 和数据'
  }
}
const IPV6_KEYS = [
  'routing-header-0',
  'routing-header-1',
  'routing-header-3',
  'routing-header-4-252',
  'routing-header-253',
  'routing-header-254',
  'routing-header-255',
  'ipv4-compatible-address',
  'multicast-source',
  'anycast-source',
  'options-invalid-ipv6-discard',
  'icmpv6-too-big-small-mtu-discard',
  'needless-fragment-hdr',
  'reserved-field-set-discard'
]
const IPV6_DEFAULTS: Record<string, boolean> = {
  'routing-header-0': true,
  'routing-header-1': true,
  'routing-header-4-252': true,
  'routing-header-255': true,
  'multicast-source': true
}
const IPV6_LABELS: Record<string, { en: string; zh: string }> = {
  'routing-header-0': { en: 'Routing Header Type 0', zh: '路由头类型 0' },
  'routing-header-1': { en: 'Routing Header Type 1', zh: '路由头类型 1' },
  'routing-header-3': { en: 'Routing Header Type 3', zh: '路由头类型 3' },
  'routing-header-4-252': { en: 'Routing Header Type 4-252', zh: '路由头类型 4-252' },
  'routing-header-253': { en: 'Routing Header Type 253', zh: '路由头类型 253' },
  'routing-header-254': { en: 'Routing Header Type 254', zh: '路由头类型 254' },
  'routing-header-255': { en: 'Routing Header Type 255', zh: '路由头类型 255' },
  'ipv4-compatible-address': {
    en: 'IPv4-Compatible Address',
    zh: 'IPv4 兼容地址'
  },
  'multicast-source': { en: 'Multicast Source', zh: '组播源' },
  'anycast-source': { en: 'Anycast Source', zh: '任播源' },
  'options-invalid-ipv6-discard': {
    en: 'Invalid IPv6 Options',
    zh: '无效 IPv6 选项'
  },
  'icmpv6-too-big-small-mtu-discard': {
    en: 'ICMPv6 Too Big with Small MTU',
    zh: 'ICMPv6 Too Big 小 MTU'
  },
  'needless-fragment-hdr': { en: 'Needless Fragment Header', zh: '无用的分片头' },
  'reserved-field-set-discard': {
    en: 'Reserved Field Set',
    zh: '保留字段被设置'
  }
}
const FLOOD_TABLE_LABELS: Record<FloodKey, { en: string; zh: string }> = {
  'tcp-syn': { en: 'SYN Flood', zh: 'SYN 洪泛' },
  udp: { en: 'UDP Flood', zh: 'UDP 洪泛' },
  icmp: { en: 'ICMP Flood', zh: 'ICMP 洪泛' },
  icmpv6: { en: 'ICMPv6 Flood', zh: 'ICMPv6 洪泛' },
  'other-ip': { en: 'Other IP Flood', zh: '其他 IP 洪泛' }
}
const FLOOD_EDITOR_LABELS: Record<FloodKey, { en: string; zh: string }> = {
  'tcp-syn': { en: 'SYN', zh: 'SYN' },
  udp: { en: 'UDP', zh: 'UDP' },
  icmp: { en: 'ICMP', zh: 'ICMP' },
  icmpv6: { en: 'ICMPv6', zh: 'ICMPv6' },
  'other-ip': { en: 'Other IP', zh: '其他 IP' }
}
const SCAN_TABLE_COLUMNS = [
  { id: '8001', en: 'TCP Port Scan', zh: 'TCP 端口扫描' },
  { id: '8002', en: 'UDP Port Scan', zh: 'UDP 端口扫描' },
  { id: '8003', en: 'Host Sweep', zh: '主机扫描' },
  { id: '8004', en: 'IP Protocol Scan', zh: 'IP 协议扫描' }
]
const ZONE_TABS: Array<{ key: ZoneTab; en: string; zh: string }> = [
  { key: 'flood', en: 'Flood Protection', zh: '洪泛防护' },
  { key: 'recon', en: 'Reconnaissance Protection', zh: '侦察防护' },
  { key: 'packet', en: 'Packet Based Attack Protection', zh: '基于数据包的攻击防护' },
  { key: 'protocol', en: 'Protocol Protection', zh: '协议防护' },
  { key: 'sgt', en: 'Ethernet SGT Protection', zh: '以太网 SGT 防护' },
  { key: 'inspect', en: 'L3 & L4 Header Inspection', zh: 'L3 与 L4 报头检查' }
]

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function readBool(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const node = parent?.children.find((child) => child.tag === tag)
  if (!node) return fallback
  return node.text?.trim() === 'yes'
}

function setText(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (!value.trim()) return
  const node = emptyElement(tag)
  node.text = value.trim()
  parent.children.push(node)
}

function setBool(parent: XmlElement, tag: string, value: boolean): void {
  setText(parent, tag, value ? 'yes' : 'no')
}

function removeChild(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function hasAttributes(node: XmlElement | null | undefined): boolean {
  return Boolean(node && Object.keys(node.attributes).length > 0)
}

function defaultFlood(key: FloodKey): FloodState {
  return { key, enable: false, action: 'red', alarm: '10000', activate: '10000', maximal: '40000' }
}

function emptyFloods(): Record<FloodKey, FloodState> {
  return Object.fromEntries(FLOOD_KEYS.map((key) => [key, defaultFlood(key)])) as Record<
    FloodKey,
    FloodState
  >
}

function emptyEditor(): ZoneEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    description: '',
    floods: emptyFloods(),
    scans: [],
    whiteList: [],
    bools: Object.fromEntries(
      BOOL_FIELDS.map((key) => [key, Boolean(BOOL_DEFAULTS[key])])
    ),
    enums: { tcpRejectNonSyn: 'global', stripMptcpOption: 'global', asymmetricPath: 'global' },
    ipv6: Object.fromEntries(IPV6_KEYS.map((key) => [key, Boolean(IPV6_DEFAULTS[key])])),
    nonIpListType: 'exclude',
    protocols: [],
    tags: [],
    entry: null
  }
}

function readAction(entry: XmlElement): Pick<ScanState, 'action' | 'trackBy' | 'duration'> {
  const actionNode = childOf(entry, 'action')
  const blockIp = childOf(actionNode, 'block-ip')
  if (blockIp) {
    return {
      action: 'block-ip',
      trackBy:
        readText(blockIp, 'track-by', 'source') === 'source-and-destination'
          ? 'source-and-destination'
          : 'source',
      duration: readText(blockIp, 'duration', '300') || '300'
    }
  }
  const action = ['allow', 'alert', 'block'].find((tag) => childOf(actionNode, tag)) ?? 'block'
  return { action: action as ScanState['action'], trackBy: 'source', duration: '300' }
}

function readFlood(entry: XmlElement, key: FloodKey): FloodState {
  const base = defaultFlood(key)
  const node = childOf(childOf(entry, 'flood'), key)
  if (!node) return base
  const enable = readBool(node, 'enable', false)
  const actionNode = key === 'tcp-syn' ? childOf(node, 'choice') : null
  const action: FloodState['action'] =
    key === 'tcp-syn' && actionNode && childOf(actionNode, 'syn-cookies')
      ? 'syn-cookies'
      : 'red'
  const rateNode =
    key === 'tcp-syn'
      ? action === 'syn-cookies'
        ? childOf(actionNode, 'syn-cookies')
        : childOf(actionNode, 'red')
      : childOf(node, 'red')
  return {
    key,
    enable,
    action,
    alarm: readText(rateNode, 'alarm-rate', base.alarm) || base.alarm,
    activate: readText(rateNode, 'activate-rate', base.activate) || base.activate,
    maximal: readText(rateNode, 'maximal-rate', base.maximal) || base.maximal
  }
}

function readRow(entry: XmlElement): ZoneRow {
  const scans = (childOf(entry, 'scan')?.children ?? [])
    .filter((child): child is XmlElement => child.tag === 'entry')
    .map((item) => ({
      key: `${item.attributes.name ?? 'scan'}-${Math.random().toString(36).slice(2, 8)}`,
      name: item.attributes.name ?? '',
      ...readAction(item),
      interval: readText(item, 'interval'),
      threshold: readText(item, 'threshold'),
      entry: cloneElement(item)
    }))
  const whiteList = (childOf(entry, 'scan-white-list')?.children ?? [])
    .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => item.attributes.name ?? '')
  const protocols = (childOf(childOf(entry, 'non-ip-protocol'), 'protocol')?.children ?? [])
    .filter((child): child is XmlElement => child.tag === 'entry')
    .map((item) => ({
      key: `proto-${item.attributes.name ?? Math.random().toString(36).slice(2, 8)}`,
      name: item.attributes.name ?? '',
      etherType: readText(item, 'ether-type'),
      enable: readBool(item, 'enable', true),
      entry: cloneElement(item)
    }))
  const tags = (childOf(childOf(entry, 'l2-sec-group-tag-protection'), 'tags')?.children ?? [])
    .filter((child): child is XmlElement => child.tag === 'entry')
    .map((item) => ({
      key: `tag-${item.attributes.name ?? Math.random().toString(36).slice(2, 8)}`,
      name: item.attributes.name ?? '',
      tag: readText(item, 'tag'),
      enable: readBool(item, 'enable', true),
      entry: cloneElement(item)
    }))
  return {
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    description: readText(entry, 'description'),
    floods: Object.fromEntries(
      FLOOD_KEYS.map((key) => [key, readFlood(entry, key)])
    ) as Record<FloodKey, FloodState>,
    scans,
    whiteList,
    bools: Object.fromEntries(
      BOOL_FIELDS.map((key) => [key, readBool(entry, key, Boolean(BOOL_DEFAULTS[key]))])
    ),
    enums: {
      tcpRejectNonSyn: readText(entry, 'tcp-reject-non-syn', 'global'),
      stripMptcpOption: readText(entry, 'strip-mptcp-option', 'global'),
      asymmetricPath: readText(entry, 'asymmetric-path', 'global')
    },
    ipv6: Object.fromEntries(
      IPV6_KEYS.map((key) => [
        key,
        readBool(childOf(entry, 'ipv6'), key, Boolean(IPV6_DEFAULTS[key]))
      ])
    ),
    nonIpListType: readText(childOf(entry, 'non-ip-protocol'), 'list-type', 'exclude'),
    protocols,
    tags,
    entry
  }
}

function toEditor(row: ZoneRow): ZoneEditor {
  return {
    ...row,
    isNew: false,
    originalName: row.name,
    entry: cloneElement(row.entry),
    floods: Object.fromEntries(
      FLOOD_KEYS.map((key) => [key, { ...row.floods[key] }])
    ) as Record<FloodKey, FloodState>,
    scans: row.scans.map((item) => ({
      ...item,
      entry: item.entry ? cloneElement(item.entry) : null
    })),
    protocols: row.protocols.map((item) => ({
      ...item,
      entry: item.entry ? cloneElement(item.entry) : null
    })),
    tags: row.tags.map((item) => ({
      ...item,
      entry: item.entry ? cloneElement(item.entry) : null
    })),
    whiteList: [...row.whiteList],
    bools: { ...row.bools },
    enums: { ...row.enums },
    ipv6: { ...row.ipv6 }
  }
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,30}$/.test(value)
}

function validRate(value: string, min = 0, max = 2000000): boolean {
  const num = Number(value)
  return Number.isFinite(num) && num >= min && num <= max
}

function applyFlood(entry: XmlElement, editor: ZoneEditor): void {
  const existing = childOf(entry, 'flood')
  removeChild(entry, 'flood')
  const flood = existing ? cloneElement(existing) : emptyElement('flood')
  for (const key of FLOOD_KEYS) removeChild(flood, key)
  for (const key of FLOOD_KEYS) {
    const state = editor.floods[key]
    if (!state.enable) continue
    const node = emptyElement(key)
    setBool(node, 'enable', true)
    const rate = (name: string): XmlElement => {
      const item = emptyElement(name)
      setText(item, 'alarm-rate', state.alarm)
      setText(item, 'activate-rate', state.activate)
      setText(item, 'maximal-rate', state.maximal)
      return item
    }
    if (key === 'tcp-syn') {
      const choice = emptyElement('choice')
      choice.children.push(rate(state.action))
      node.children.push(choice)
    } else {
      node.children.push(rate('red'))
    }
    flood.children.push(node)
  }
  if (flood.children.length > 0 || hasAttributes(flood)) entry.children.push(flood)
}

function applyScanEntry(entry: XmlElement, scan: ScanState): void {
  setText(entry, 'interval', scan.interval)
  setText(entry, 'threshold', scan.threshold)
  const existingAction = childOf(entry, 'action')
  const existingBlockIp = childOf(existingAction, 'block-ip')
  removeChild(entry, 'action')
  const actionNode = existingAction ? cloneElement(existingAction) : emptyElement('action')
  actionNode.children = actionNode.children.filter(
    (child) => !['allow', 'alert', 'block', 'block-ip'].includes(child.tag)
  )
  if (scan.action === 'block-ip') {
    const block = existingBlockIp ? cloneElement(existingBlockIp) : emptyElement('block-ip')
    setText(block, 'track-by', scan.trackBy)
    setText(block, 'duration', scan.duration)
    actionNode.children.push(block)
  } else {
    actionNode.children.push(emptyElement(scan.action))
  }
  entry.children.push(actionNode)
}

function applyScans(entry: XmlElement, editor: ZoneEditor): void {
  const existing = childOf(entry, 'scan')
  removeChild(entry, 'scan')
  const scanNode = existing ? cloneElement(existing) : emptyElement('scan')
  const unknown = scanNode.children.filter((child) => child.tag !== 'entry')
  const keep =
    editor.scans.length > 0 || unknown.length > 0 || hasAttributes(scanNode)
  if (!keep) return
  scanNode.children = [...unknown]
  for (const item of editor.scans) {
    const node = item.entry
      ? cloneElement(item.entry)
      : emptyElement('entry', { name: item.name.trim() })
    node.attributes.name = item.name.trim()
    applyScanEntry(node, item)
    scanNode.children.push(node)
  }
  entry.children.push(scanNode)
}

function applyWhiteList(entry: XmlElement, editor: ZoneEditor): void {
  const existing = childOf(entry, 'scan-white-list')
  removeChild(entry, 'scan-white-list')
  const list = existing ? cloneElement(existing) : emptyElement('scan-white-list')
  const existingEntries = list.children.filter((child) => child.tag === 'entry')
  const unknown = list.children.filter((child) => child.tag !== 'entry')
  const items = editor.whiteList.map((item) => item.trim()).filter(Boolean)
  const keep = items.length > 0 || unknown.length > 0 || hasAttributes(list)
  if (!keep) return
  list.children = [...unknown]
  const used = new Set<XmlElement>()
  for (const name of items) {
    const source = existingEntries.find(
      (item) => (item.attributes.name ?? '') === name && !used.has(item)
    )
    if (source) used.add(source)
    const node = source ? cloneElement(source) : emptyElement('entry', { name })
    node.attributes.name = name
    list.children.push(node)
  }
  entry.children.push(list)
}

function applyNonIp(entry: XmlElement, editor: ZoneEditor): void {
  const existing = childOf(entry, 'non-ip-protocol')
  removeChild(entry, 'non-ip-protocol')
  const node = existing ? cloneElement(existing) : emptyElement('non-ip-protocol')
  const existingProtocols = childOf(node, 'protocol')
  const unknown = node.children.filter(
    (child) => child.tag !== 'list-type' && child.tag !== 'protocol'
  )
  const protocolUnknown = existingProtocols
    ? existingProtocols.children.filter((child) => child.tag !== 'entry')
    : []
  const keepProtocols =
    editor.protocols.length > 0 ||
    protocolUnknown.length > 0 ||
    hasAttributes(existingProtocols)
  const keepNode =
    editor.protocols.length > 0 ||
    editor.nonIpListType !== 'exclude' ||
    unknown.length > 0 ||
    keepProtocols ||
    hasAttributes(node)
  if (!keepNode) return
  node.children = [...unknown]
  setText(node, 'list-type', editor.nonIpListType)
  if (keepProtocols) {
    const list = existingProtocols
      ? cloneElement(existingProtocols)
      : emptyElement('protocol')
    list.children = [...protocolUnknown]
    for (const item of editor.protocols) {
      const itemNode = item.entry
        ? cloneElement(item.entry)
        : emptyElement('entry', { name: item.name.trim() })
      itemNode.attributes.name = item.name.trim()
      setText(itemNode, 'ether-type', item.etherType)
      setBool(itemNode, 'enable', item.enable)
      list.children.push(itemNode)
    }
    node.children.push(list)
  }
  entry.children.push(node)
}

function applyTags(entry: XmlElement, editor: ZoneEditor): void {
  const existing = childOf(entry, 'l2-sec-group-tag-protection')
  removeChild(entry, 'l2-sec-group-tag-protection')
  const protection = existing
    ? cloneElement(existing)
    : emptyElement('l2-sec-group-tag-protection')
  const existingTags = childOf(protection, 'tags')
  const unknownProtection = protection.children.filter((child) => child.tag !== 'tags')
  const tagUnknown = existingTags
    ? existingTags.children.filter((child) => child.tag !== 'entry')
    : []
  const keepTags =
    editor.tags.length > 0 || tagUnknown.length > 0 || hasAttributes(existingTags)
  const keepProtection =
    keepTags || unknownProtection.length > 0 || hasAttributes(protection)
  if (!keepProtection) return
  protection.children = [...unknownProtection]
  if (keepTags) {
    const tags = existingTags ? cloneElement(existingTags) : emptyElement('tags')
    tags.children = [...tagUnknown]
    for (const item of editor.tags) {
      const itemNode = item.entry
        ? cloneElement(item.entry)
        : emptyElement('entry', { name: item.name.trim() })
      itemNode.attributes.name = item.name.trim()
      setText(itemNode, 'tag', item.tag)
      setBool(itemNode, 'enable', item.enable)
      tags.children.push(itemNode)
    }
    protection.children.push(tags)
  }
  entry.children.push(protection)
}

function applyEditor(editor: ZoneEditor): XmlElement {
  const entry = cloneElement(
    editor.entry ?? emptyElement('entry', { name: editor.originalName })
  )
  entry.attributes.name = editor.name.trim()
  setText(entry, 'description', editor.description)
  applyFlood(entry, editor)
  applyScans(entry, editor)
  applyWhiteList(entry, editor)
  for (const key of BOOL_FIELDS) setBool(entry, key, Boolean(editor.bools[key]))
  setText(entry, 'tcp-reject-non-syn', editor.enums.tcpRejectNonSyn)
  setText(entry, 'strip-mptcp-option', editor.enums.stripMptcpOption)
  setText(entry, 'asymmetric-path', editor.enums.asymmetricPath)
  const existingIpv6 = childOf(entry, 'ipv6')
  removeChild(entry, 'ipv6')
  const ipv6 = existingIpv6 ? cloneElement(existingIpv6) : emptyElement('ipv6')
  for (const key of IPV6_KEYS) setBool(ipv6, key, Boolean(editor.ipv6[key]))
  entry.children.push(ipv6)
  applyNonIp(entry, editor)
  applyTags(entry, editor)
  return entry
}

export function ZoneProtectionPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<ZoneRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<ZoneEditor | null>(null)
  const [tab, setTab] = useState<ZoneTab>('flood')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [formError, setFormError] = useState('')
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'profiles' },
      { key: 'zone-protection-profile' }
    ],
    []
  )
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map(readRow)
        )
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
  }, [reloadKey, steps])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      left.name.localeCompare(right.name, undefined, { numeric: true })
    )
    return needle
      ? sorted.filter((row) =>
          [row.name, row.description, row.scans.map((item) => item.name).join(' ')]
            .join(' ')
            .toLowerCase()
            .includes(needle)
        )
      : sorted
  }, [entries, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const updateEditor = (patch: Partial<ZoneEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const openCreate = (): void => {
    if (offline) return
    setEditor(emptyEditor())
    setTab('flood')
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: ZoneRow): void => {
    if (offline) return
    setEditor(toEditor(row))
    setTab('flood')
    setDirty(false)
    setFormError('')
  }

  const cloneRow = (row: ZoneRow): void => {
    if (offline) return
    setEditor({
      ...toEditor(row),
      isNew: true,
      originalName: '',
      name: uniqueCopyName(
        row.name,
        entries.map((item) => item.name),
        31
      ),
      entry: cloneElement(row.entry)
    })
    setTab('flood')
    setDirty(false)
    setFormError('')
  }

  const closeEditor = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard changes?' : '放弃修改？',
        message: isEnglish
          ? 'The Zone Protection profile has unsaved changes.'
          : '区域保护配置文件有未保存的修改。',
        confirmLabel: isEnglish ? 'Discard' : '放弃',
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
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Profile name must start with a letter/digit and use 1-31 letters, digits, dots, underscores or hyphens.'
          : '配置文件名称需以字母/数字开头，长度 1-31，只能包含字母、数字、点、下划线和连字符。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name === name)) {
      setFormError(
        isEnglish
          ? 'A Zone Protection profile with this name already exists.'
          : '已存在同名区域保护配置文件。'
      )
      return
    }
    for (const key of FLOOD_KEYS) {
      const item = editor.floods[key]
      if (
        item.enable &&
        (!validRate(item.alarm) || !validRate(item.activate) || !validRate(item.maximal))
      ) {
        setFormError(
          isEnglish
            ? `Flood protection rates for ${key} must be 0-2000000.`
            : `${key} 的洪泛防护速率必须为 0-2000000。`
        )
        return
      }
    }
    for (const item of editor.scans) {
      if (!/^\d{1,16}$/.test(item.name.trim())) {
        setFormError(
          isEnglish
            ? 'Scan threat ID must be 1-16 digits.'
            : '扫描威胁 ID 必须为 1-16 位数字。'
        )
        return
      }
      if (item.interval && !validRate(item.interval, 2, 65535)) {
        setFormError(
          isEnglish ? 'Scan interval must be 2-65535.' : '扫描间隔必须为 2-65535。'
        )
        return
      }
      if (item.threshold && !validRate(item.threshold, 2, 65535)) {
        setFormError(
          isEnglish ? 'Scan threshold must be 2-65535.' : '扫描阈值必须为 2-65535。'
        )
        return
      }
      if (item.action === 'block-ip' && !validRate(item.duration, 1, 3600)) {
        setFormError(
          isEnglish
            ? 'Block-IP duration must be 1-3600 seconds.'
            : 'Block-IP 持续时间必须为 1-3600 秒。'
        )
        return
      }
    }
    for (const item of editor.protocols) {
      if (!item.name.trim() || !/^0[xX][0-9A-Fa-f]{4}$/.test(item.etherType.trim())) {
        setFormError(
          isEnglish
            ? 'Protocol name and EtherType (0x0000) are required.'
            : '协议名称和 EtherType（0x0000）为必填项。'
        )
        return
      }
    }
    for (const item of editor.tags) {
      if (
        !item.name.trim() ||
        !/^((0|[1-9]\d{0,4})|((0|[1-9]\d{0,4})-(0|[1-9]\d{0,4})))$/.test(item.tag.trim())
      ) {
        setFormError(
          isEnglish
            ? 'SGT name and tag/range are required.'
            : 'SGT 名称和标签/范围不能为空。'
        )
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor(editor)
      if (editor.isNew) {
        await unwrap(
          window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(entry) })
        )
      } else {
        await unwrap(
          window.pa.executeRawApi({
            action: 'edit',
            xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
            element: serializeElement(entry)
          })
        )
      }
      notify(
        isEnglish
          ? `Zone Protection profile "${name}" saved to candidate configuration.`
          : `区域保护配置文件“${name}”已保存到候选配置。`,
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

  const deleteRow = async (row: ZoneRow): Promise<void> => {
    if (offline || deleting) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Zone Protection Profile' : '删除区域保护配置文件',
      message: isEnglish
        ? `Delete profile "${row.name}"?`
        : `确定删除配置文件“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${BASE}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(
        isEnglish
          ? `Zone Protection profile "${row.name}" deleted (not yet committed).`
          : `已删除区域保护配置文件“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(
        `${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`,
        'error'
      )
    } finally {
      setDeleting(false)
    }
  }

  const exportCsv = (): void => {
    const header = [
      'Name',
      'Description',
      'SYN Flood',
      'UDP Flood',
      'ICMP Flood',
      'ICMPv6 Flood',
      'Other IP Flood',
      'TCP Port Scan',
      'UDP Port Scan',
      'Host Sweep',
      'IP Protocol Scan'
    ]
    const lines = rows.map((row) =>
      [
        row.name,
        row.description,
        ...FLOOD_KEYS.map((key) =>
          row.floods[key].enable
            ? `${row.floods[key].alarm}/${row.floods[key].activate}/${row.floods[key].maximal}`
            : ''
        ),
        ...SCAN_TABLE_COLUMNS.map(
          (column) => row.scans.find((item) => item.name === column.id)?.action ?? ''
        )
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'zone-protection-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const addScan = (): void => {
    if (!editor) return
    const key = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    updateEditor({
      scans: [
        ...editor.scans,
        {
          key,
          name: '',
          action: 'alert',
          trackBy: 'source',
          duration: '300',
          interval: '10',
          threshold: '2',
          entry: null
        }
      ]
    })
  }

  const updateScan = (key: string, patch: Partial<ScanState>): void => {
    if (!editor) return
    updateEditor({
      scans: editor.scans.map((item) => (item.key === key ? { ...item, ...patch } : item))
    })
  }

  const addProtocol = (): void => {
    if (!editor) return
    updateEditor({
      protocols: [
        ...editor.protocols,
        { key: `proto-${Date.now()}`, name: '', etherType: '', enable: true, entry: null }
      ]
    })
  }

  const updateProtocol = (key: string, patch: Partial<ProtocolState>): void => {
    if (!editor) return
    updateEditor({
      protocols: editor.protocols.map((item) =>
        item.key === key ? { ...item, ...patch } : item
      )
    })
  }

  const addTag = (): void => {
    if (!editor) return
    updateEditor({
      tags: [
        ...editor.tags,
        { key: `tag-${Date.now()}`, name: '', tag: '', enable: true, entry: null }
      ]
    })
  }

  const updateTag = (key: string, patch: Partial<TagState>): void => {
    if (!editor) return
    updateEditor({
      tags: editor.tags.map((item) => (item.key === key ? { ...item, ...patch } : item))
    })
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page gp-zone-page">
      <PageHeader
        eyebrow={
          isEnglish
            ? 'Network > Network Profiles > Zone Protection'
            : '网络 > 网络配置文件 > 区域保护'
        }
        title={isEnglish ? 'Zone Protection' : '区域保护'}
        description={
          isEnglish
            ? 'Flood, reconnaissance, packet-based, protocol, and SGT protection profiles for security zones. Changes are written to the candidate configuration.'
            : '用于安全域的区域保护配置文件，包含洪泛、侦察、基于数据包的攻击、协议与 SGT 防护。修改写入候选配置。'
        }
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Refresh' : '刷新'}
            </Button>
            <Button
              variant="secondary"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add Profile' : '添加配置文件'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：配置编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish
              ? 'Failed to load Zone Protection profiles: '
              : '区域保护配置文件读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link gp-zone-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search profile, description or scan threat ID...'
                : '搜索配置文件、描述或扫描威胁 ID...'
            }
          />
          <div className="toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${rows.length} total` : `共 ${rows.length} 条`}</span>
            )}
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Shield size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching Zone Protection profiles'
                  : '没有匹配的区域保护配置文件'
                : isEnglish
                  ? 'No Zone Protection profiles yet'
                  : '还没有区域保护配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile and configure flood, reconnaissance, packet, protocol, SGT, and L3/L4 header protection.'
                  : '创建配置文件并配置洪泛、侦察、数据包、协议、SGT 与 L3/L4 报头防护。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add Profile' : '添加配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table gp-zone-table">
                <thead>
                  <tr>
                    <th rowSpan={2} className="gp-zone-name-col">
                      {isEnglish ? 'Name' : '名称'}
                    </th>
                    <th colSpan={FLOOD_KEYS.length} className="gp-zone-group-head">
                      {isEnglish ? 'Flood Protection' : '洪泛防护'}
                    </th>
                    <th colSpan={SCAN_TABLE_COLUMNS.length} className="gp-zone-group-head">
                      {isEnglish ? 'Reconnaissance Protection' : '侦察防护'}
                    </th>
                    <th rowSpan={2} className="col-actions">
                      {isEnglish ? 'Actions' : '操作'}
                    </th>
                  </tr>
                  <tr>
                    {FLOOD_KEYS.map((key) => (
                      <th key={key} className="gp-zone-col">
                        {isEnglish ? FLOOD_TABLE_LABELS[key].en : FLOOD_TABLE_LABELS[key].zh}
                      </th>
                    ))}
                    {SCAN_TABLE_COLUMNS.map((column) => (
                      <th key={column.id} className="gp-zone-col">
                        {isEnglish ? column.en : column.zh}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          title={row.name}
                          onClick={() => openEdit(row)}
                          disabled={offline}
                        >
                          {row.name}
                        </button>
                      </td>
                      {FLOOD_KEYS.map((key) => (
                        <td key={key}>
                          {row.floods[key].enable
                            ? `${row.floods[key].alarm}/${row.floods[key].activate}/${row.floods[key].maximal}`
                            : '—'}
                        </td>
                      ))}
                      {SCAN_TABLE_COLUMNS.map((column) => {
                        const scan = row.scans.find((item) => item.name === column.id)
                        return (
                          <td key={column.id}>
                            {scan ? (
                              <Badge
                                tone={
                                  scan.action === 'allow'
                                    ? 'green'
                                    : scan.action === 'alert'
                                      ? 'amber'
                                      : 'red'
                                }
                              >
                                {scan.action}
                              </Badge>
                            ) : (
                              '—'
                            )}
                          </td>
                        )
                      })}
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? 'Edit' : '编辑'}
                            onClick={() => openEdit(row)}
                            disabled={offline}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? 'Clone' : '克隆'}
                            onClick={() => cloneRow(row)}
                            disabled={offline}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? 'Delete' : '删除'}
                            tone="danger"
                            onClick={() => void deleteRow(row)}
                            disabled={offline || deleting}
                          >
                            <Trash2 size={16} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add Zone Protection Profile'
                : '添加区域保护配置文件'
              : isEnglish
                ? 'Edit Zone Protection Profile'
                : '编辑区域保护配置文件'
            : ''
        }
        eyebrow={
          isEnglish ? 'Network > Network Profiles > Zone Protection' : '网络 > 网络配置文件 > 区域保护'
        }
        description={
          editor
            ? isEnglish
              ? 'The candidate configuration is updated; commit separately.'
              : '保存后写入候选配置，需另行提交。'
            : undefined
        }
        width={960}
        onClose={() => void closeEditor()}
        footer={
          editor ? (
            <>
              <Button variant="secondary" onClick={() => void closeEditor()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                loading={saving}
                disabled={saving || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </>
          ) : undefined
        }
      >
        {editor ? (
          <div className="gp-zone-editor">
            <div className="form-grid-2">
              <Field
                label={isEnglish ? 'Name' : '名称'}
                hint={
                  isEnglish
                    ? 'Unique name; cannot be renamed after creation.'
                    : '名称唯一，创建后不可修改。'
                }
                required
                htmlFor="gp-zone-name"
              >
                <TextInput
                  id="gp-zone-name"
                  value={editor.name}
                  disabled={!editor.isNew || saving}
                  maxLength={31}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Description' : '描述'} htmlFor="gp-zone-description">
                <TextInput
                  id="gp-zone-description"
                  value={editor.description}
                  maxLength={1023}
                  spellCheck={false}
                  disabled={saving}
                  onChange={(event) => updateEditor({ description: event.target.value })}
                />
              </Field>
            </div>

            <div
              className="gp-zone-tabs"
              role="tablist"
              aria-label={isEnglish ? 'Zone Protection profile tabs' : '区域保护配置文件页签'}
            >
              {ZONE_TABS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`gp-zone-tab ${tab === item.key ? 'is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  {isEnglish ? item.en : item.zh}
                </button>
              ))}
            </div>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}

            {tab === 'flood' ? (
              <div className="gp-zone-panel">
                {FLOOD_KEYS.map((key) => {
                  const item = editor.floods[key]
                  const label = FLOOD_EDITOR_LABELS[key]
                  const set = (patch: Partial<FloodState>): void =>
                    updateEditor({
                      floods: { ...editor.floods, [key]: { ...item, ...patch } }
                    })
                  return (
                    <section className="gp-zone-section" key={key}>
                      <div className="gp-zone-section-head">
                        <h3>{isEnglish ? label.en : label.zh}</h3>
                        <Checkbox
                          label={isEnglish ? 'Enable' : '启用'}
                          checked={item.enable}
                          disabled={saving}
                          onChange={(event) => set({ enable: event.target.checked })}
                        />
                      </div>
                      {key === 'tcp-syn' ? (
                        <Field label={isEnglish ? 'Action' : '操作'}>
                          <SelectInput
                            value={item.action}
                            disabled={saving}
                            onChange={(event) =>
                              set({
                                action:
                                  event.target.value === 'syn-cookies'
                                    ? 'syn-cookies'
                                    : 'red'
                              })
                            }
                          >
                            <option value="red">Random Early Drop (RED)</option>
                            <option value="syn-cookies">SYN Cookies</option>
                          </SelectInput>
                        </Field>
                      ) : null}
                      <Field
                        label={
                          isEnglish
                            ? 'Alarm / Activate / Maximum (connections/sec)'
                            : '告警 / 激活 / 最大（连接/秒）'
                        }
                      >
                        <div className="gp-zone-rate-row">
                          <TextInput
                            aria-label={isEnglish ? `${key} alarm rate` : `${key} 告警速率`}
                            value={item.alarm}
                            inputMode="numeric"
                            disabled={saving}
                            onChange={(event) =>
                              set({ alarm: event.target.value.replace(/[^\d]/g, '') })
                            }
                          />
                          <TextInput
                            aria-label={
                              isEnglish ? `${key} activate rate` : `${key} 激活速率`
                            }
                            value={item.activate}
                            inputMode="numeric"
                            disabled={saving}
                            onChange={(event) =>
                              set({ activate: event.target.value.replace(/[^\d]/g, '') })
                            }
                          />
                          <TextInput
                            aria-label={
                              isEnglish ? `${key} maximum rate` : `${key} 最大速率`
                            }
                            value={item.maximal}
                            inputMode="numeric"
                            disabled={saving}
                            onChange={(event) =>
                              set({ maximal: event.target.value.replace(/[^\d]/g, '') })
                            }
                          />
                        </div>
                      </Field>
                    </section>
                  )
                })}
              </div>
            ) : null}

            {tab === 'recon' ? (
              <div className="gp-zone-panel">
                <section className="gp-zone-section">
                  <div className="gp-zone-section-head">
                    <h3>{isEnglish ? 'Scan Protection' : '扫描防护'}</h3>
                  </div>
                  <div className="gp-zone-table-stack">
                    <div className="gp-zone-table-toolbar">
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<CirclePlus size={14} />}
                        onClick={addScan}
                        disabled={saving}
                      >
                        {isEnglish ? 'Add' : '添加'}
                      </Button>
                    </div>
                    <div className="table-wrap gp-zone-edit-wrap">
                      <table className="data-table gp-zone-edit-table gp-zone-scan-table">
                        <thead>
                          <tr>
                            <th>{isEnglish ? 'Threat ID' : '威胁 ID'}</th>
                            <th>{isEnglish ? 'Action' : '操作'}</th>
                            <th>{isEnglish ? 'Track By' : '跟踪依据'}</th>
                            <th>{isEnglish ? 'Duration' : '持续时间'}</th>
                            <th>{isEnglish ? 'Interval' : '间隔'}</th>
                            <th>{isEnglish ? 'Threshold' : '阈值'}</th>
                            <th className="gp-zone-icon-col" />
                          </tr>
                        </thead>
                        <tbody>
                          {editor.scans.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="gp-zone-empty-cell">
                                {isEnglish
                                  ? 'No scan protections configured.'
                                  : '尚未配置扫描防护。'}
                              </td>
                            </tr>
                          ) : (
                            editor.scans.map((item) => (
                              <tr key={item.key}>
                                <td>
                                  <TextInput
                                    value={item.name}
                                    maxLength={16}
                                    spellCheck={false}
                                    inputMode="numeric"
                                    aria-label={isEnglish ? 'Threat ID' : '威胁 ID'}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateScan(item.key, {
                                        name: event.target.value.replace(/[^\d]/g, '')
                                      })
                                    }
                                  />
                                </td>
                                <td>
                                  <SelectInput
                                    value={item.action}
                                    aria-label={isEnglish ? 'Action' : '操作'}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateScan(item.key, {
                                        action: event.target.value as ScanState['action']
                                      })
                                    }
                                  >
                                    <option value="alert">Alert</option>
                                    <option value="block">Block</option>
                                    <option value="block-ip">Block IP</option>
                                    <option value="allow">Allow</option>
                                  </SelectInput>
                                </td>
                                <td>
                                  <SelectInput
                                    value={item.trackBy}
                                    disabled={item.action !== 'block-ip' || saving}
                                    aria-label={isEnglish ? 'Track by' : '跟踪依据'}
                                    onChange={(event) =>
                                      updateScan(item.key, {
                                        trackBy: event.target.value as ScanState['trackBy']
                                      })
                                    }
                                  >
                                    <option value="source">Source</option>
                                    <option value="source-and-destination">
                                      Source and Destination
                                    </option>
                                  </SelectInput>
                                </td>
                                <td>
                                  <TextInput
                                    value={item.duration}
                                    disabled={item.action !== 'block-ip' || saving}
                                    inputMode="numeric"
                                    aria-label={isEnglish ? 'Duration' : '持续时间'}
                                    onChange={(event) =>
                                      updateScan(item.key, {
                                        duration: event.target.value.replace(/[^\d]/g, '')
                                      })
                                    }
                                  />
                                </td>
                                <td>
                                  <TextInput
                                    value={item.interval}
                                    inputMode="numeric"
                                    aria-label={isEnglish ? 'Interval' : '间隔'}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateScan(item.key, {
                                        interval: event.target.value.replace(/[^\d]/g, '')
                                      })
                                    }
                                  />
                                </td>
                                <td>
                                  <TextInput
                                    value={item.threshold}
                                    inputMode="numeric"
                                    aria-label={isEnglish ? 'Threshold' : '阈值'}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateScan(item.key, {
                                        threshold: event.target.value.replace(/[^\d]/g, '')
                                      })
                                    }
                                  />
                                </td>
                                <td className="gp-zone-icon-col">
                                  <IconButton
                                    label={isEnglish ? 'Delete' : '删除'}
                                    tone="danger"
                                    onClick={() =>
                                      updateEditor({
                                        scans: editor.scans.filter(
                                          (scan) => scan.key !== item.key
                                        )
                                      })
                                    }
                                    disabled={saving}
                                  >
                                    <CircleMinus size={15} />
                                  </IconButton>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>

                <section className="gp-zone-section">
                  <Field label={isEnglish ? 'Scan White List' : '扫描白名单'}>
                    <div className="gp-zone-whitelist">
                      {editor.whiteList.map((item, index) => (
                        <div key={`wl-${index}`} className="gp-zone-list-row">
                          <TextInput
                            value={item}
                            spellCheck={false}
                            aria-label={
                              isEnglish
                                ? `Whitelist entry ${index + 1}`
                                : `白名单条目 ${index + 1}`
                            }
                            disabled={saving}
                            onChange={(event) =>
                              updateEditor({
                                whiteList: editor.whiteList.map((value, idx) =>
                                  idx === index ? event.target.value : value
                                )
                              })
                            }
                          />
                          <IconButton
                            label={isEnglish ? 'Delete' : '删除'}
                            tone="danger"
                            disabled={saving}
                            onClick={() =>
                              updateEditor({
                                whiteList: editor.whiteList.filter((_, idx) => idx !== index)
                              })
                            }
                          >
                            <CircleMinus size={15} />
                          </IconButton>
                        </div>
                      ))}
                      <div>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<CirclePlus size={14} />}
                          disabled={saving}
                          onClick={() =>
                            updateEditor({ whiteList: [...editor.whiteList, ''] })
                          }
                        >
                          {isEnglish ? 'Add' : '添加'}
                        </Button>
                      </div>
                    </div>
                  </Field>
                </section>
              </div>
            ) : null}

            {tab === 'packet' ? (
              <div className="gp-zone-panel">
                <section className="gp-zone-section">
                  <div className="gp-zone-section-head">
                    <h3>{isEnglish ? 'TCP / IP Options' : 'TCP / IP 选项'}</h3>
                  </div>
                  <div className="form-grid-3">
                    <Field label={isEnglish ? 'Reject Non-SYN TCP' : '拒绝非 SYN TCP'}>
                      <SelectInput
                        value={editor.enums.tcpRejectNonSyn}
                        disabled={saving}
                        onChange={(event) =>
                          updateEditor({
                            enums: {
                              ...editor.enums,
                              tcpRejectNonSyn: event.target.value
                            }
                          })
                        }
                      >
                        <option value="global">Global</option>
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </SelectInput>
                    </Field>
                    <Field label={isEnglish ? 'Strip MPTCP Option' : '剥离 MPTCP 选项'}>
                      <SelectInput
                        value={editor.enums.stripMptcpOption}
                        disabled={saving}
                        onChange={(event) =>
                          updateEditor({
                            enums: {
                              ...editor.enums,
                              stripMptcpOption: event.target.value
                            }
                          })
                        }
                      >
                        <option value="global">Global</option>
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </SelectInput>
                    </Field>
                    <Field label={isEnglish ? 'Asymmetric Path' : '非对称路径'}>
                      <SelectInput
                        value={editor.enums.asymmetricPath}
                        disabled={saving}
                        onChange={(event) =>
                          updateEditor({
                            enums: {
                              ...editor.enums,
                              asymmetricPath: event.target.value
                            }
                          })
                        }
                      >
                        <option value="global">Global</option>
                        <option value="drop">Drop</option>
                        <option value="bypass">Bypass</option>
                      </SelectInput>
                    </Field>
                  </div>
                </section>
                <section className="gp-zone-section">
                  <div className="gp-zone-section-head">
                    <h3>
                      {isEnglish
                        ? 'Packet Based Attack Protection'
                        : '基于数据包的攻击防护'}
                    </h3>
                  </div>
                  <div className="gp-zone-check-grid">
                    {BOOL_FIELDS.map((key) => (
                      <Checkbox
                        key={key}
                        label={
                          isEnglish
                            ? BOOL_LABELS[key]?.en ?? key
                            : BOOL_LABELS[key]?.zh ?? key
                        }
                        checked={Boolean(editor.bools[key])}
                        disabled={saving}
                        onChange={(event) =>
                          updateEditor({
                            bools: { ...editor.bools, [key]: event.target.checked }
                          })
                        }
                      />
                    ))}
                  </div>
                </section>
              </div>
            ) : null}

            {tab === 'protocol' ? (
              <div className="gp-zone-panel">
                <section className="gp-zone-section">
                  <div className="gp-zone-section-head">
                    <h3>IPv6 Filtering</h3>
                  </div>
                  <div className="gp-zone-check-grid">
                    {IPV6_KEYS.map((key) => (
                      <Checkbox
                        key={key}
                        label={
                          isEnglish
                            ? IPV6_LABELS[key]?.en ?? key
                            : IPV6_LABELS[key]?.zh ?? key
                        }
                        checked={Boolean(editor.ipv6[key])}
                        disabled={saving}
                        onChange={(event) =>
                          updateEditor({
                            ipv6: { ...editor.ipv6, [key]: event.target.checked }
                          })
                        }
                      />
                    ))}
                  </div>
                </section>
                <section className="gp-zone-section">
                  <div className="gp-zone-section-head">
                    <h3>{isEnglish ? 'Non-IP Protocol Protection' : '非 IP 协议防护'}</h3>
                  </div>
                  <div className="form-grid-2">
                    <Field label={isEnglish ? 'Rule Type' : '规则类型'}>
                      <SelectInput
                        value={editor.nonIpListType}
                        disabled={saving}
                        onChange={(event) =>
                          updateEditor({ nonIpListType: event.target.value })
                        }
                      >
                        <option value="exclude">Exclude List</option>
                        <option value="include">Include List</option>
                      </SelectInput>
                    </Field>
                  </div>
                  <div className="gp-zone-table-stack">
                    <div className="gp-zone-table-toolbar">
                      <span className="field-label">
                        {isEnglish ? 'Protocols' : '协议'}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<CirclePlus size={14} />}
                        onClick={addProtocol}
                        disabled={saving}
                      >
                        {isEnglish ? 'Add' : '添加'}
                      </Button>
                    </div>
                    <div className="table-wrap gp-zone-edit-wrap">
                      <table className="data-table gp-zone-edit-table">
                        <thead>
                          <tr>
                            <th>{isEnglish ? 'Name' : '名称'}</th>
                            <th>{isEnglish ? 'EtherType' : '以太类型'}</th>
                            <th>{isEnglish ? 'Enable' : '启用'}</th>
                            <th className="gp-zone-icon-col" />
                          </tr>
                        </thead>
                        <tbody>
                          {editor.protocols.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="gp-zone-empty-cell">
                                {isEnglish
                                  ? 'No non-IP protocols configured.'
                                  : '尚未配置非 IP 协议。'}
                              </td>
                            </tr>
                          ) : (
                            editor.protocols.map((item) => (
                              <tr key={item.key}>
                                <td>
                                  <TextInput
                                    value={item.name}
                                    spellCheck={false}
                                    aria-label={isEnglish ? 'Protocol name' : '协议名称'}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateProtocol(item.key, { name: event.target.value })
                                    }
                                  />
                                </td>
                                <td>
                                  <TextInput
                                    value={item.etherType}
                                    placeholder="0x0800"
                                    spellCheck={false}
                                    aria-label={isEnglish ? 'EtherType' : '以太类型'}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateProtocol(item.key, {
                                        etherType: event.target.value
                                      })
                                    }
                                  />
                                </td>
                                <td className="gp-zone-check-cell">
                                  <Checkbox
                                    aria-label={isEnglish ? 'Enable' : '启用'}
                                    checked={item.enable}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateProtocol(item.key, {
                                        enable: event.target.checked
                                      })
                                    }
                                  />
                                </td>
                                <td className="gp-zone-icon-col">
                                  <IconButton
                                    label={isEnglish ? 'Delete' : '删除'}
                                    tone="danger"
                                    disabled={saving}
                                    onClick={() =>
                                      updateEditor({
                                        protocols: editor.protocols.filter(
                                          (protocol) => protocol.key !== item.key
                                        )
                                      })
                                    }
                                  >
                                    <CircleMinus size={15} />
                                  </IconButton>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>
              </div>
            ) : null}

            {tab === 'sgt' ? (
              <div className="gp-zone-panel">
                <section className="gp-zone-section">
                  <div className="gp-zone-section-head">
                    <h3>Ethernet SGT Protection</h3>
                  </div>
                  <div className="gp-zone-table-stack">
                    <div className="gp-zone-table-toolbar">
                      <span className="field-label">{isEnglish ? 'Tags' : '标签'}</span>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<CirclePlus size={14} />}
                        onClick={addTag}
                        disabled={saving}
                      >
                        {isEnglish ? 'Add' : '添加'}
                      </Button>
                    </div>
                    <div className="table-wrap gp-zone-edit-wrap">
                      <table className="data-table gp-zone-edit-table">
                        <thead>
                          <tr>
                            <th>{isEnglish ? 'Name' : '名称'}</th>
                            <th>{isEnglish ? 'Tag / Range' : '标签 / 范围'}</th>
                            <th>{isEnglish ? 'Enable' : '启用'}</th>
                            <th className="gp-zone-icon-col" />
                          </tr>
                        </thead>
                        <tbody>
                          {editor.tags.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="gp-zone-empty-cell">
                                {isEnglish
                                  ? 'No SGT tags configured.'
                                  : '尚未配置 SGT 标签。'}
                              </td>
                            </tr>
                          ) : (
                            editor.tags.map((item) => (
                              <tr key={item.key}>
                                <td>
                                  <TextInput
                                    value={item.name}
                                    spellCheck={false}
                                    aria-label={isEnglish ? 'SGT name' : 'SGT 名称'}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateTag(item.key, { name: event.target.value })
                                    }
                                  />
                                </td>
                                <td>
                                  <TextInput
                                    value={item.tag}
                                    spellCheck={false}
                                    placeholder="0-4094"
                                    aria-label={isEnglish ? 'SGT tag' : 'SGT 标签'}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateTag(item.key, { tag: event.target.value })
                                    }
                                  />
                                </td>
                                <td className="gp-zone-check-cell">
                                  <Checkbox
                                    aria-label={isEnglish ? 'Enable' : '启用'}
                                    checked={item.enable}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateTag(item.key, {
                                        enable: event.target.checked
                                      })
                                    }
                                  />
                                </td>
                                <td className="gp-zone-icon-col">
                                  <IconButton
                                    label={isEnglish ? 'Delete' : '删除'}
                                    tone="danger"
                                    disabled={saving}
                                    onClick={() =>
                                      updateEditor({
                                        tags: editor.tags.filter(
                                          (tag) => tag.key !== item.key
                                        )
                                      })
                                    }
                                  >
                                    <CircleMinus size={15} />
                                  </IconButton>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>
              </div>
            ) : null}

            {tab === 'inspect' ? (
              <Notice tone="info">
                {isEnglish
                  ? 'L3 & L4 Header Inspection custom rules and signatures are preserved without modification. Advanced condition-tree editing is not available in this console yet; use the original Web UI for those nested rule details.'
                  : 'L3 与 L4 报头检查的自定义规则和签名会被原样保留；本控制台暂不支持复杂条件树编辑，如需修改这些嵌套规则请使用原版 Web UI。'}
              </Notice>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
