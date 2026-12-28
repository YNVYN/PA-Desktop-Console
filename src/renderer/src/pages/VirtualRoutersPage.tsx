import type { JSX } from 'react'
import ipaddr from 'ipaddr.js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Router,
  Trash2,
  Upload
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
import { uniqueCopyName } from '../lib/copyName'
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
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './VirtualRoutersPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const VR_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'virtual-router' }
]
const IFACE_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'interface' }
]
const VR_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/virtual-router`
const IFACE_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`

type InterfaceKind = 'ethernet' | 'aggregate-ethernet' | 'vlan' | 'loopback' | 'tunnel' | 'sdwan'
type NextHopKind = 'ip' | 'discard' | 'receive'
type RouteFamily = 'ipv4' | 'ipv6'
type RouteTableKind = 'unicast' | 'multicast' | 'both' | 'no-install'
type EcmpAlgorithm = 'ip-modulo' | 'ip-hash' | 'weighted-round-robin' | 'balanced-round-robin'

export interface EcmpWeightDraft {
  key: string
  iface: string
  weight: string
}

export interface RipInterfaceDraft {
  key: string
  name: string
  enable: boolean
  mode: 'normal' | 'passive' | 'send-only'
  advertiseDefault: boolean
  metric: string
  authentication: string
  bfd: string
}

export interface RipExportRuleDraft {
  key: string
  name: string
  metric: string
}

export interface RipRedistProfileDraft {
  key: string
  name: string
  priority: string
  action: 'redist' | 'no-redist'
  types: string
  interfaces: string
  destinations: string
  nexthops: string
  original?: XmlElement
}

export interface OspfInterfaceDraft {
  key: string
  name: string
  enable: boolean
  passive: boolean
  linkType: 'broadcast' | 'p2p' | 'p2mp'
  metric: string
  priority: string
  helloInterval: string
  deadCounts: string
  authentication: string
  bfd: string
  original?: XmlElement
}

export interface OspfAreaDraft {
  key: string
  name: string
  type: 'normal' | 'stub' | 'nssa'
  acceptSummary: boolean
  defaultRouteAdvertise: boolean
  defaultRouteMetric: string
  interfaces: OspfInterfaceDraft[]
  original?: XmlElement
}

export interface Ospfv3InterfaceDraft {
  key: string
  name: string
  enable: boolean
  instanceId: string
  passive: boolean
  linkType: 'broadcast' | 'p2p' | 'p2mp'
  metric: string
  priority: string
  helloInterval: string
  deadCounts: string
  authentication: string
  bfd: string
  original?: XmlElement
}

export interface Ospfv3AreaDraft {
  key: string
  name: string
  type: 'normal' | 'stub' | 'nssa'
  acceptSummary: boolean
  defaultRouteAdvertise: boolean
  defaultRouteMetric: string
  interfaces: Ospfv3InterfaceDraft[]
  original?: XmlElement
}

export interface MulticastSsmDraft {
  key: string
  name: string
  groupAddress: string
  included: boolean
}

export interface MulticastSptDraft {
  key: string
  name: string
  threshold: string
}

export interface MulticastExternalRpDraft {
  key: string
  name: string
  groups: string
  override: boolean
}

export interface MulticastInterfaceGroupDraft {
  key: string
  name: string
  description: string
  interfaces: string
  igmpEnabled: boolean
  igmpVersion: '1' | '2' | '3'
  queryInterval: string
  maxQueryResponse: string
  lastMemberQuery: string
  immediateLeave: boolean
  robustness: '1' | '2' | '3' | '4' | '5' | '6' | '7'
  pimEnabled: boolean
  assertInterval: string
  helloInterval: string
  joinPruneInterval: string
  drPriority: string
  bsrBorder: boolean
  asmRules: MulticastAsmRuleDraft[]
  ssmRules: MulticastSsmGroupRuleDraft[]
  original?: XmlElement
}

export interface MulticastAsmRuleDraft {
  key: string
  name: string
  groupAddress: string
  included: boolean
  original?: XmlElement
}

export interface MulticastSsmGroupRuleDraft {
  key: string
  name: string
  groupAddress: string
  sourceAddress: string
  included: boolean
  original?: XmlElement
}

export interface BgpPeerDraft {
  key: string
  name: string
  enable: boolean
  peerAs: string
  addressFamily: 'ipv4' | 'ipv6'
  localInterface: string
  localIp: string
  peerIp: string
  multihop: string
  authentication: string
  bfd: string
  original?: XmlElement
}

export interface BgpPeerGroupDraft {
  key: string
  name: string
  enable: boolean
  type: 'ebgp' | 'ibgp'
  peers: BgpPeerDraft[]
  original?: XmlElement
}

export interface BgpRedistRuleDraft {
  key: string
  name: string
  addressFamily: 'ipv4' | 'ipv6'
  routeTable: 'unicast' | 'multicast' | 'both'
  enable: boolean
  setOrigin: 'igp' | 'egp' | 'incomplete'
  setMed: string
  setLocalPref: string
  setAsPathLimit: string
  setCommunity: string
  setExtendedCommunity: string
  metric: string
  original?: XmlElement
}

export interface BgpAggregationDraft {
  key: string
  name: string
  prefix: string
  enable: boolean
  summary: boolean
  asSet: boolean
  localPreference: string
  med: string
  weight: string
  nexthop: string
  origin: 'igp' | 'egp' | 'incomplete'
  asPathLimit: string
  original?: XmlElement
}

export interface BgpPolicyRuleDraft {
  key: string
  name: string
  enable: boolean
  usedBy: string
  routeTable: 'unicast' | 'multicast' | 'both'
  nexthops: string
  matchMed: string
  action: 'allow' | 'deny'
  localPreference: string
  med: string
  weight: string
  original?: XmlElement
}

export const ADMIN_DIST_FIELDS: Array<{ key: string; label: string; labelEn: string; fallback: string }> = [
  { key: 'static', label: '静态路由', labelEn: 'Static', fallback: '10' },
  { key: 'static-ipv6', label: 'IPv6 静态路由', labelEn: 'Static IPv6', fallback: '10' },
  { key: 'ospf-int', label: 'OSPF 内部', labelEn: 'OSPF Internal', fallback: '30' },
  { key: 'ospf-ext', label: 'OSPF 外部', labelEn: 'OSPF External', fallback: '110' },
  { key: 'ospfv3-int', label: 'OSPFv3 内部', labelEn: 'OSPFv3 Internal', fallback: '30' },
  { key: 'ospfv3-ext', label: 'OSPFv3 外部', labelEn: 'OSPFv3 External', fallback: '110' },
  { key: 'ibgp', label: 'iBGP', labelEn: 'iBGP', fallback: '200' },
  { key: 'ebgp', label: 'eBGP', labelEn: 'eBGP', fallback: '20' },
  { key: 'rip', label: 'RIP', labelEn: 'RIP', fallback: '120' }
]

export const ECMP_ALGORITHMS: Array<{ id: EcmpAlgorithm; label: string; labelEn: string }> = [
  { id: 'ip-modulo', label: 'IP 取模', labelEn: 'IP Modulo' },
  { id: 'ip-hash', label: 'IP 哈希', labelEn: 'IP Hash' },
  { id: 'weighted-round-robin', label: '加权轮询', labelEn: 'Weighted Round Robin' },
  { id: 'balanced-round-robin', label: '均衡轮询', labelEn: 'Balanced Round Robin' }
]

function defaultAdminDists(): Record<string, string> {
  return Object.fromEntries(ADMIN_DIST_FIELDS.map((field) => [field.key, field.fallback]))
}

export interface InterfaceOption {
  name: string
  kind: InterfaceKind
  kindTitle: string
  kindTitleEn: string
  mode: string
  modeLabel: string
  modeLabelEn: string
  ipv6Enabled: boolean
}

export interface MonitorDestinationDraft {
  key: string
  name: string
  enable: boolean
  source: string
  destination: string
  interval: string
  count: string
}

export interface StaticRouteDraft {
  key: string
  family: RouteFamily
  name: string
  destination: string
  nextHop: NextHopKind
  nextHopIp: string
  iface: string
  metric: string
  adminDist: string
  routeTable: RouteTableKind
  pathMonitorEnabled: boolean
  pathMonitorFailureCondition: 'any' | 'all'
  pathMonitorHoldTime: string
  monitorDestinations: MonitorDestinationDraft[]
  original?: XmlElement
}

export interface VrEditorState {
  isNew: boolean
  originalName: string
  name: string
  members: string[]
  routes: StaticRouteDraft[]
  ecmpEnabled: boolean
  ecmpAlgorithm: EcmpAlgorithm
  ecmpMaxPath: string
  ecmpSymmetricReturn: boolean
  ecmpStrictSourcePath: boolean
  ecmpHashSrcOnly: boolean
  ecmpHashUsePort: boolean
  ecmpHashSeed: string
  ecmpWeights: EcmpWeightDraft[]
  adminDists: Record<string, string>
  ripEnabled: boolean
  ripRejectDefault: boolean
  ripAllowRedistDefault: boolean
  ripGlobalBfd: string
  ripInterval: string
  ripUpdate: string
  ripExpire: string
  ripDelete: string
  ripInterfaces: RipInterfaceDraft[]
  ripExportRules: RipExportRuleDraft[]
  ripRedistProfiles: RipRedistProfileDraft[]
  ripRedistProfilesIpv6: RipRedistProfileDraft[]
  ospfEnabled: boolean
  ospfRejectDefault: boolean
  ospfAllowRedistDefault: boolean
  ospfRfc1583: boolean
  ospfRouterId: string
  ospfSpfDelay: string
  ospfLsaInterval: string
  ospfGlobalBfd: string
  ospfAreas: OspfAreaDraft[]
  ospfv3Enabled: boolean
  ospfv3RejectDefault: boolean
  ospfv3AllowRedistDefault: boolean
  ospfv3DisableTransitTraffic: boolean
  ospfv3RouterId: string
  ospfv3SpfDelay: string
  ospfv3LsaInterval: string
  ospfv3GlobalBfd: string
  ospfv3Areas: Ospfv3AreaDraft[]
  multicastEnabled: boolean
  multicastRouteAgeout: string
  multicastSsm: MulticastSsmDraft[]
  multicastSpt: MulticastSptDraft[]
  multicastLocalRpEnabled: boolean
  multicastLocalRpInterface: string
  multicastLocalRpAddress: string
  multicastLocalRpOverride: boolean
  multicastLocalRpGroups: string
  multicastExternalRps: MulticastExternalRpDraft[]
  multicastInterfaceGroups: MulticastInterfaceGroupDraft[]
  multicastCandidateRpEnabled: boolean
  multicastCandidateRpInterface: string
  multicastCandidateRpAddress: string
  multicastCandidateRpPriority: string
  multicastCandidateRpAdvertisement: string
  multicastCandidateRpGroups: string
  bgpEnabled: boolean
  bgpRouterId: string
  bgpLocalAs: string
  bgpRejectDefault: boolean
  bgpAllowRedistDefault: boolean
  bgpInstallRoute: boolean
  bgpEcmpMultiAs: boolean
  bgpEnforceFirstAs: boolean
  bgpGlobalBfd: string
  bgpPeerGroups: BgpPeerGroupDraft[]
  bgpRedistRules: BgpRedistRuleDraft[]
  bgpAggregations: BgpAggregationDraft[]
  bgpImportRules: BgpPolicyRuleDraft[]
  bgpExportRules: BgpPolicyRuleDraft[]
  entry: XmlElement | null
}

const IFACE_KINDS: Array<{ id: InterfaceKind; title: string; titleEn: string; units: boolean }> = [
  { id: 'ethernet', title: '以太网接口', titleEn: 'Ethernet', units: false },
  { id: 'aggregate-ethernet', title: '聚合以太网', titleEn: 'Aggregate Ethernet', units: false },
  { id: 'vlan', title: 'VLAN 接口', titleEn: 'VLAN', units: true },
  { id: 'loopback', title: '回环接口', titleEn: 'Loopback', units: true },
  { id: 'tunnel', title: '隧道接口', titleEn: 'Tunnel', units: true },
  { id: 'sdwan', title: 'SD-WAN 接口', titleEn: 'SD-WAN', units: true }
]

const MODE_LABELS: Record<string, string> = {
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
const MODE_LABELS_EN: Record<string, string> = {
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

export const NEXT_HOP_OPTIONS: Array<{ id: NextHopKind; label: string; labelEn: string }> = [
  { id: 'ip', label: 'IP 地址', labelEn: 'IP Address' },
  { id: 'discard', label: '丢弃（Discard）', labelEn: 'Discard' },
  { id: 'receive', label: '接收（Receive）', labelEn: 'Receive' }
]

export const ROUTE_TABLE_OPTIONS: Array<{ id: RouteTableKind; label: string; labelEn: string }> = [
  { id: 'unicast', label: '单播路由表', labelEn: 'Unicast' },
  { id: 'multicast', label: '组播路由表', labelEn: 'Multicast' },
  { id: 'both', label: '单播和组播', labelEn: 'Both' },
  { id: 'no-install', label: '不安装到转发表', labelEn: 'No Install' }
]

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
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

function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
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

function setBool(parent: XmlElement, tag: string, value: boolean): void {
  removeChildren(parent, tag)
  const node = emptyElement(tag)
  node.text = value ? 'yes' : 'no'
  parent.children.push(node)
}

function readInterfaceMode(entry: XmlElement, kind: InterfaceKind): string {
  if (kind === 'vlan' || kind === 'loopback' || kind === 'tunnel' || kind === 'sdwan') return 'units'
  for (const mode of ['layer3', 'layer2', 'virtual-wire', 'tap', 'ha', 'decrypt-mirror']) {
    if (childOf(entry, mode)) return mode
  }
  if (childOf(entry, 'aggregate-group')) return 'aggregate'
  return ''
}

function readInterfaceIpv6Enabled(entry: XmlElement): boolean {
  const visit = (node: XmlElement): boolean => {
    for (const child of node.children) {
      if (child.tag === 'ipv6' && readText(child, 'enabled') === 'yes') return true
      if (visit(child)) return true
    }
    return false
  }
  return visit(entry)
}

export function collectVrInterfaceOptions(tree: XmlElement): InterfaceOption[] {
  return interfaceEntries(tree)
}

function interfaceEntries(tree: XmlElement): InterfaceOption[] {
  const out: InterfaceOption[] = []
  for (const kind of IFACE_KINDS) {
    const kindNode = childOf(tree, kind.id)
    if (!kindNode) continue
    const parent = kind.units ? childOf(kindNode, 'units') : kindNode
    for (const entry of parent?.children ?? []) {
      if (entry.tag !== 'entry') continue
      const name = entry.attributes.name?.trim()
      if (!name) continue
      const mode = readInterfaceMode(entry, kind.id)
      out.push({
        name,
        kind: kind.id,
        kindTitle: kind.title,
        kindTitleEn: kind.titleEn,
        mode,
        modeLabel: MODE_LABELS[mode] ?? mode,
        modeLabelEn: MODE_LABELS_EN[mode] ?? mode,
        ipv6Enabled: readInterfaceIpv6Enabled(entry)
      })
    }
  }
  return out.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
}

export function isRoutingVrInterface(item: InterfaceOption): boolean {
  return isRoutingInterface(item)
}

function isRoutingInterface(item: InterfaceOption): boolean {
  if (item.kind === 'vlan' || item.kind === 'loopback' || item.kind === 'tunnel' || item.kind === 'sdwan') {
    return true
  }
  return item.mode === 'layer3'
}

function readMembers(entry: XmlElement | null): string[] {
  const iface = entry ? childOf(entry, 'interface') : null
  return (iface?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readRoutes(entry: XmlElement | null, createKey: () => string): StaticRouteDraft[] {
  const routingTable = entry ? childOf(entry, 'routing-table') : null
  const out: StaticRouteDraft[] = []
  const families: Array<{ family: RouteFamily; branch: string; ipField: string }> = [
    { family: 'ipv4', branch: 'ip', ipField: 'ip-address' },
    { family: 'ipv6', branch: 'ipv6', ipField: 'ipv6-address' }
  ]
  for (const { family, branch, ipField } of families) {
    const tree = routingTable ? childOf(routingTable, branch) : null
    const staticRoute = tree ? childOf(tree, 'static-route') : null
    for (const route of staticRoute?.children ?? []) {
      if (route.tag !== 'entry') continue
      const nextHop = childOf(route, 'nexthop')
      const ipAddress = nextHop ? readText(nextHop, ipField) : ''
      const nextHopKind: NextHopKind = nextHop
        ? childOf(nextHop, 'discard')
          ? 'discard'
          : childOf(nextHop, 'receive')
            ? 'receive'
            : 'ip'
        : 'ip'
      const routeTableNode = childOf(route, 'route-table')
      const routeTableKind: RouteTableKind =
        routeTableNode && childOf(routeTableNode, 'multicast') && childOf(routeTableNode, 'unicast')
          ? 'both'
          : routeTableNode && childOf(routeTableNode, 'multicast')
            ? 'multicast'
            : routeTableNode && childOf(routeTableNode, 'no-install')
              ? 'no-install'
              : 'unicast'
      const pathMonitor = childOf(route, 'path-monitor')
      out.push({
        key: `route-${createKey()}`,
        family,
        name: route.attributes.name ?? '',
        destination: readText(route, 'destination'),
        nextHop: nextHopKind,
        nextHopIp: ipAddress,
        iface: readText(route, 'interface'),
        metric: readText(route, 'metric'),
        adminDist: readText(route, 'admin-dist'),
        routeTable: routeTableKind,
        pathMonitorEnabled: readBool(pathMonitor, 'enable'),
        pathMonitorFailureCondition: readText(pathMonitor, 'failure-condition') === 'all' ? 'all' : 'any',
        pathMonitorHoldTime: readText(pathMonitor, 'hold-time') || '2',
        monitorDestinations: (childOf(pathMonitor, 'monitor-destinations')?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((item) => ({
            key: `monitor-${createKey()}`,
            name: item.attributes.name ?? '',
            enable: readBool(item, 'enable', true),
            source: readText(item, 'source'),
            destination: readText(item, 'destination'),
            interval: readText(item, 'interval') || '3',
            count: readText(item, 'count') || '5'
          })),
        original: cloneElement(route)
      })
    }
  }
  return out
}

function readProtocols(entry: XmlElement | null): string[] {
  const protocol = entry ? childOf(entry, 'protocol') : null
  if (!protocol) return []
  const out: string[] = []
  for (const name of ['rip', 'ospf', 'ospfv3', 'bgp', 'multicast']) {
    const node = childOf(protocol, name)
    if (node && readText(node, 'enable') === 'yes') out.push(name.toUpperCase())
  }
  return out
}

function readEcmpSettings(entry: XmlElement | null, createKey: () => string): Pick<VrEditorState,
  'ecmpEnabled' | 'ecmpAlgorithm' | 'ecmpMaxPath' | 'ecmpSymmetricReturn' | 'ecmpStrictSourcePath' |
  'ecmpHashSrcOnly' | 'ecmpHashUsePort' | 'ecmpHashSeed' | 'ecmpWeights'> {
  const ecmp = entry ? childOf(entry, 'ecmp') : null
  const algorithm = ecmp ? childOf(ecmp, 'algorithm') : null
  const hash = algorithm ? childOf(algorithm, 'ip-hash') : null
  const weighted = algorithm ? childOf(algorithm, 'weighted-round-robin') : null
  const weights = (childOf(weighted, 'interface')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((item) => ({
      key: `weight-${createKey()}`,
      iface: item.attributes.name ?? '',
      weight: readText(item, 'weight') || '100'
    }))
  const algorithmChoice: EcmpAlgorithm =
    algorithm && childOf(algorithm, 'ip-hash')
      ? 'ip-hash'
      : algorithm && childOf(algorithm, 'weighted-round-robin')
        ? 'weighted-round-robin'
        : algorithm && childOf(algorithm, 'balanced-round-robin')
          ? 'balanced-round-robin'
          : 'ip-modulo'
  return {
    ecmpEnabled: readBool(ecmp, 'enable'),
    ecmpAlgorithm: algorithmChoice,
    ecmpMaxPath: readText(ecmp, 'max-path') || '2',
    ecmpSymmetricReturn: readBool(ecmp, 'symmetric-return'),
    ecmpStrictSourcePath: readBool(ecmp, 'strict-source-path'),
    ecmpHashSrcOnly: readBool(hash, 'src-only'),
    ecmpHashUsePort: readBool(hash, 'use-port'),
    ecmpHashSeed: readText(hash, 'hash-seed') || '0',
    ecmpWeights: weights
  }
}

function readAdminDists(entry: XmlElement | null): Record<string, string> {
  const node = entry ? childOf(entry, 'admin-dists') : null
  return Object.fromEntries(ADMIN_DIST_FIELDS.map((field) => [field.key, readText(node, field.key) || field.fallback]))
}

type RipState = Pick<VrEditorState,
  'ripEnabled' | 'ripRejectDefault' | 'ripAllowRedistDefault' | 'ripGlobalBfd' | 'ripInterval' | 'ripUpdate' | 'ripExpire' | 'ripDelete' | 'ripInterfaces' | 'ripExportRules' | 'ripRedistProfiles' | 'ripRedistProfilesIpv6'>

function readRipState(entry: XmlElement | null, createKey: () => string): RipState {
  const protocol = entry ? childOf(entry, 'protocol') : null
  const rip = protocol ? childOf(protocol, 'rip') : null
  const timers = rip ? childOf(rip, 'timers') : null
  const interfaces = (rip ? childOf(rip, 'interface') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => {
      const defaultRoute = childOf(item, 'default-route')
      const advertise = defaultRoute ? childOf(defaultRoute, 'advertise') : null
      const bfd = childOf(item, 'bfd')
      return {
        key: `rip-if-${createKey()}`,
        name: item.attributes.name ?? '',
        enable: readBool(item, 'enable', true),
        mode: (readText(item, 'mode') === 'passive' ? 'passive' : readText(item, 'mode') === 'send-only' ? 'send-only' : 'normal') as RipInterfaceDraft['mode'],
        advertiseDefault: Boolean(advertise),
        metric: readText(advertise, 'metric') || '10',
        authentication: readText(item, 'authentication'),
        bfd: readText(bfd, 'profile')
      }
    }) ?? []
  const exportRules = (rip ? childOf(rip, 'export-rules') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => ({ key: `rip-export-${createKey()}`, name: item.attributes.name ?? '', metric: readText(item, 'metric') })) ?? []
  const redistProfiles = (protocol ? childOf(protocol, 'redist-profile') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => {
      const filter = childOf(item, 'filter')
      const action = childOf(item, 'action')
      return {
        key: `rip-redist-${createKey()}`,
        name: item.attributes.name ?? '',
        priority: readText(item, 'priority') || '10',
        action: (action && childOf(action, 'no-redist') ? 'no-redist' : 'redist') as RipRedistProfileDraft['action'],
        types: (filter ? childOf(filter, 'type') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? '',
        interfaces: (filter ? childOf(filter, 'interface') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? '',
        destinations: (filter ? childOf(filter, 'destination') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? '',
        nexthops: (filter ? childOf(filter, 'nexthop') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? '',
        original: cloneElement(item)
      }
    }) ?? []
  const redistProfilesIpv6 = (protocol ? childOf(protocol, 'redist-profile-ipv6') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => {
      const filter = childOf(item, 'filter')
      const action = childOf(item, 'action')
      return {
        key: `rip-redist6-${createKey()}`,
        name: item.attributes.name ?? '',
        priority: readText(item, 'priority') || '10',
        action: (action && childOf(action, 'no-redist') ? 'no-redist' : 'redist') as RipRedistProfileDraft['action'],
        types: (filter ? childOf(filter, 'type') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? '',
        interfaces: (filter ? childOf(filter, 'interface') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? '',
        destinations: (filter ? childOf(filter, 'destination') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? '',
        nexthops: (filter ? childOf(filter, 'nexthop') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? '',
        original: cloneElement(item)
      }
    }) ?? []
  return {
    ripEnabled: rip ? readBool(rip, 'enable', true) : false,
    ripRejectDefault: rip ? readBool(rip, 'reject-default-route', true) : true,
    ripAllowRedistDefault: rip ? readBool(rip, 'allow-redist-default-route') : false,
    ripGlobalBfd: readText(rip ? childOf(rip, 'global-bfd') : null, 'profile'),
    ripInterval: readText(timers, 'interval-seconds') || '1',
    ripUpdate: readText(timers, 'update-intervals') || '30',
    ripExpire: readText(timers, 'expire-intervals') || '180',
    ripDelete: readText(timers, 'delete-intervals') || '120',
    ripInterfaces: interfaces,
    ripExportRules: exportRules,
    ripRedistProfiles: redistProfiles,
    ripRedistProfilesIpv6: redistProfilesIpv6
  }
}

function defaultRipState(): RipState {
  return {
    ripEnabled: false,
    ripRejectDefault: true,
    ripAllowRedistDefault: false,
    ripGlobalBfd: '',
    ripInterval: '1',
    ripUpdate: '30',
    ripExpire: '180',
    ripDelete: '120',
    ripInterfaces: [],
    ripExportRules: [],
    ripRedistProfiles: [],
    ripRedistProfilesIpv6: []
  }
}

function routeXPath(entryName: string, routeName: string): string {
  return `${VR_BASE_XPATH}/entry[@name='${entryName.replace(/'/g, '&apos;')}']/routing-table/ip/static-route/entry[@name='${routeName.replace(/'/g, '&apos;')}']`
}

type OspfState = Pick<VrEditorState,
  'ospfEnabled' | 'ospfRejectDefault' | 'ospfAllowRedistDefault' | 'ospfRfc1583' | 'ospfRouterId' | 'ospfSpfDelay' | 'ospfLsaInterval' | 'ospfGlobalBfd' | 'ospfAreas'>

function readOspfState(entry: XmlElement | null, createKey: () => string): OspfState {
  const protocol = entry ? childOf(entry, 'protocol') : null
  const ospf = protocol ? childOf(protocol, 'ospf') : null
  const timers = ospf ? childOf(ospf, 'timers') : null
  const areas = (ospf ? childOf(ospf, 'area') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((area) => {
      const type = childOf(area, 'type')
      const stub = type ? childOf(type, 'stub') : null
      const nssa = type ? childOf(type, 'nssa') : null
      const branch = stub ?? nssa
      const defaultRoute = branch ? childOf(branch, 'default-route') : null
      const advertise = defaultRoute ? childOf(defaultRoute, 'advertise') : null
      const interfaces = (childOf(area, 'interface')?.children ?? [])
        .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
        .map((item) => {
          const linkType = childOf(item, 'link-type')
          const bfd = childOf(item, 'bfd')
          return {
            key: `ospf-if-${createKey()}`,
            name: item.attributes.name ?? '',
            enable: readBool(item, 'enable', true),
            passive: readBool(item, 'passive'),
            linkType: (linkType && childOf(linkType, 'p2p') ? 'p2p' : linkType && childOf(linkType, 'p2mp') ? 'p2mp' : 'broadcast') as OspfInterfaceDraft['linkType'],
            metric: readText(item, 'metric') || '10',
            priority: readText(item, 'priority') || '1',
            helloInterval: readText(item, 'hello-interval') || '10',
            deadCounts: readText(item, 'dead-counts') || '4',
            authentication: readText(item, 'authentication'),
            bfd: readText(bfd, 'profile'),
            original: cloneElement(item)
          }
        })
      return {
        key: `ospf-area-${createKey()}`,
        name: area.attributes.name ?? '',
        type: (stub ? 'stub' : nssa ? 'nssa' : 'normal') as OspfAreaDraft['type'],
        acceptSummary: branch ? readBool(branch, 'accept-summary', true) : true,
        defaultRouteAdvertise: Boolean(advertise),
        defaultRouteMetric: readText(advertise, 'metric') || '10',
        interfaces,
        original: cloneElement(area)
      }
    }) ?? []
  return {
    ospfEnabled: ospf ? readBool(ospf, 'enable', true) : false,
    ospfRejectDefault: ospf ? readBool(ospf, 'reject-default-route', true) : true,
    ospfAllowRedistDefault: ospf ? readBool(ospf, 'allow-redist-default-route') : false,
    ospfRfc1583: ospf ? readBool(ospf, 'rfc1583') : false,
    ospfRouterId: readText(ospf, 'router-id'),
    ospfSpfDelay: readText(timers, 'spf-calculation-delay') || '5',
    ospfLsaInterval: readText(timers, 'lsa-interval') || '5',
    ospfGlobalBfd: readText(ospf ? childOf(ospf, 'global-bfd') : null, 'profile'),
    ospfAreas: areas
  }
}

function defaultOspfState(): OspfState {
  return {
    ospfEnabled: false,
    ospfRejectDefault: true,
    ospfAllowRedistDefault: false,
    ospfRfc1583: false,
    ospfRouterId: '',
    ospfSpfDelay: '5',
    ospfLsaInterval: '5',
    ospfGlobalBfd: '',
    ospfAreas: []
  }
}

type Ospfv3State = Pick<VrEditorState,
  'ospfv3Enabled' | 'ospfv3RejectDefault' | 'ospfv3AllowRedistDefault' | 'ospfv3DisableTransitTraffic' | 'ospfv3RouterId' | 'ospfv3SpfDelay' | 'ospfv3LsaInterval' | 'ospfv3GlobalBfd' | 'ospfv3Areas'>

function readOspfv3State(entry: XmlElement | null, createKey: () => string): Ospfv3State {
  const protocol = entry ? childOf(entry, 'protocol') : null
  const ospfv3 = protocol ? childOf(protocol, 'ospfv3') : null
  const timers = ospfv3 ? childOf(ospfv3, 'timers') : null
  const areas = (ospfv3 ? childOf(ospfv3, 'area') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((area) => {
      const type = childOf(area, 'type')
      const stub = type ? childOf(type, 'stub') : null
      const nssa = type ? childOf(type, 'nssa') : null
      const branch = stub ?? nssa
      const defaultRoute = branch ? childOf(branch, 'default-route') : null
      const advertise = defaultRoute ? childOf(defaultRoute, 'advertise') : null
      const interfaces = (childOf(area, 'interface')?.children ?? [])
        .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
        .map((item) => {
          const linkType = childOf(item, 'link-type')
          const bfd = childOf(item, 'bfd')
          return {
            key: `ospfv3-if-${createKey()}`,
            name: item.attributes.name ?? '',
            enable: readBool(item, 'enable', true),
            instanceId: readText(item, 'instance-id') || '0',
            passive: readBool(item, 'passive'),
            linkType: (linkType && childOf(linkType, 'p2p') ? 'p2p' : linkType && childOf(linkType, 'p2mp') ? 'p2mp' : 'broadcast') as Ospfv3InterfaceDraft['linkType'],
            metric: readText(item, 'metric') || '10',
            priority: readText(item, 'priority') || '1',
            helloInterval: readText(item, 'hello-interval') || '10',
            deadCounts: readText(item, 'dead-counts') || '4',
            authentication: readText(item, 'authentication'),
            bfd: readText(bfd, 'profile'),
            original: cloneElement(item)
          }
        })
      return {
        key: `ospfv3-area-${createKey()}`,
        name: area.attributes.name ?? '',
        type: (stub ? 'stub' : nssa ? 'nssa' : 'normal') as Ospfv3AreaDraft['type'],
        acceptSummary: branch ? readBool(branch, 'accept-summary', true) : true,
        defaultRouteAdvertise: Boolean(advertise),
        defaultRouteMetric: readText(advertise, 'metric') || '10',
        interfaces,
        original: cloneElement(area)
      }
    }) ?? []
  return {
    ospfv3Enabled: ospfv3 ? readBool(ospfv3, 'enable', true) : false,
    ospfv3RejectDefault: ospfv3 ? readBool(ospfv3, 'reject-default-route', true) : true,
    ospfv3AllowRedistDefault: ospfv3 ? readBool(ospfv3, 'allow-redist-default-route') : false,
    ospfv3DisableTransitTraffic: ospfv3 ? readBool(ospfv3, 'disable-transit-traffic') : false,
    ospfv3RouterId: readText(ospfv3, 'router-id'),
    ospfv3SpfDelay: readText(timers, 'spf-calculation-delay') || '5',
    ospfv3LsaInterval: readText(timers, 'lsa-interval') || '5',
    ospfv3GlobalBfd: readText(ospfv3 ? childOf(ospfv3, 'global-bfd') : null, 'profile'),
    ospfv3Areas: areas
  }
}

function defaultOspfv3State(): Ospfv3State {
  return {
    ospfv3Enabled: false,
    ospfv3RejectDefault: true,
    ospfv3AllowRedistDefault: false,
    ospfv3DisableTransitTraffic: false,
    ospfv3RouterId: '',
    ospfv3SpfDelay: '5',
    ospfv3LsaInterval: '5',
    ospfv3GlobalBfd: '',
    ospfv3Areas: []
  }
}

type MulticastState = Pick<VrEditorState,
  'multicastEnabled' | 'multicastRouteAgeout' | 'multicastSsm' | 'multicastSpt' | 'multicastLocalRpEnabled' | 'multicastLocalRpInterface' | 'multicastLocalRpAddress' | 'multicastLocalRpOverride' | 'multicastLocalRpGroups' | 'multicastExternalRps' | 'multicastInterfaceGroups' | 'multicastCandidateRpEnabled' | 'multicastCandidateRpInterface' | 'multicastCandidateRpAddress' | 'multicastCandidateRpPriority' | 'multicastCandidateRpAdvertisement' | 'multicastCandidateRpGroups'>

function readMulticastState(entry: XmlElement | null, createKey: () => string): MulticastState {
  const multicast = entry ? childOf(entry, 'multicast') : null
  const rp = multicast ? childOf(multicast, 'rp') : null
  const localRp = rp ? childOf(rp, 'local-rp') : null
  const staticRp = localRp ? childOf(localRp, 'static-rp') : null
  const ssm = (multicast ? childOf(multicast, 'ssm-address-space') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => ({
      key: `mcast-ssm-${createKey()}`,
      name: item.attributes.name ?? '',
      groupAddress: readText(item, 'group-address'),
      included: readBool(item, 'included', true)
    })) ?? []
  const spt = (multicast ? childOf(multicast, 'spt-threshold') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => ({ key: `mcast-spt-${createKey()}`, name: item.attributes.name ?? '', threshold: readText(item, 'threshold') || '0' })) ?? []
  const candidateRp = localRp ? childOf(localRp, 'candidate-rp') : null
  const interfaceGroups = (multicast ? childOf(multicast, 'interface-group') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => {
      const igmp = childOf(item, 'igmp')
      const pim = childOf(item, 'pim')
      const gp = childOf(item, 'group-permission')
      return {
        key: `mcast-group-${createKey()}`,
        name: item.attributes.name ?? '',
        description: readText(item, 'description'),
        interfaces: (childOf(item, 'interface')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', '),
        igmpEnabled: igmp ? readBool(igmp, 'enable', true) : true,
        igmpVersion: (readText(igmp, 'version') === '1' ? '1' : readText(igmp, 'version') === '2' ? '2' : '3') as MulticastInterfaceGroupDraft['igmpVersion'],
        queryInterval: readText(igmp, 'query-interval') || '125',
        maxQueryResponse: readText(igmp, 'max-query-response-time') || '10',
        lastMemberQuery: readText(igmp, 'last-member-query-interval') || '1',
        immediateLeave: igmp ? readBool(igmp, 'immediate-leave') : false,
        robustness: (readText(igmp, 'robustness') === '1' ? '1' : readText(igmp, 'robustness') === '3' ? '3' : readText(igmp, 'robustness') === '4' ? '4' : readText(igmp, 'robustness') === '5' ? '5' : readText(igmp, 'robustness') === '6' ? '6' : readText(igmp, 'robustness') === '7' ? '7' : '2') as MulticastInterfaceGroupDraft['robustness'],
        pimEnabled: pim ? readBool(pim, 'enable', true) : true,
        assertInterval: readText(pim, 'assert-interval') || '177',
        helloInterval: readText(pim, 'hello-interval') || '30',
        joinPruneInterval: readText(pim, 'join-prune-interval') || '60',
        drPriority: readText(pim, 'dr-priority') || '1',
        bsrBorder: pim ? readBool(pim, 'bsr-border') : false,
        asmRules: (gp ? childOf(gp, 'any-source-multicast') : null)?.children
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((rule) => ({
            key: `mcast-asm-${createKey()}`,
            name: rule.attributes.name ?? '',
            groupAddress: readText(rule, 'group-address'),
            included: readBool(rule, 'included', true),
            original: cloneElement(rule)
          })) ?? [],
        ssmRules: (gp ? childOf(gp, 'source-specific-multicast') : null)?.children
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((rule) => ({
            key: `mcast-ssm-${createKey()}`,
            name: rule.attributes.name ?? '',
            groupAddress: readText(rule, 'group-address'),
            sourceAddress: readText(rule, 'source-address'),
            included: readBool(rule, 'included', true),
            original: cloneElement(rule)
          })) ?? [],
        original: cloneElement(item)
      }
    }) ?? []
  const externalRps = (rp ? childOf(rp, 'external-rp') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => ({
      key: `mcast-ext-${createKey()}`,
      name: item.attributes.name ?? '',
      groups: (childOf(item, 'group-addresses')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', '),
      override: readBool(item, 'override')
    })) ?? []
  return {
    multicastEnabled: readBool(multicast, 'enable'),
    multicastRouteAgeout: readText(multicast, 'route-ageout-time') || '210',
    multicastSsm: ssm,
    multicastSpt: spt,
    multicastLocalRpEnabled: Boolean(staticRp),
    multicastLocalRpInterface: readText(staticRp, 'interface'),
    multicastLocalRpAddress: readText(staticRp, 'address'),
    multicastLocalRpOverride: readBool(staticRp, 'override'),
    multicastLocalRpGroups: (staticRp ? childOf(staticRp, 'group-addresses') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? '',
    multicastExternalRps: externalRps,
    multicastInterfaceGroups: interfaceGroups,
    multicastCandidateRpEnabled: Boolean(candidateRp),
    multicastCandidateRpInterface: readText(candidateRp, 'interface'),
    multicastCandidateRpAddress: readText(candidateRp, 'address'),
    multicastCandidateRpPriority: readText(candidateRp, 'priority') || '192',
    multicastCandidateRpAdvertisement: readText(candidateRp, 'advertisement-interval') || '60',
    multicastCandidateRpGroups: (candidateRp ? childOf(candidateRp, 'group-addresses') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? ''
  }
}

function defaultMulticastState(): MulticastState {
  return {
    multicastEnabled: false,
    multicastRouteAgeout: '210',
    multicastSsm: [],
    multicastSpt: [],
    multicastLocalRpEnabled: false,
    multicastLocalRpInterface: '',
    multicastLocalRpAddress: '',
    multicastLocalRpOverride: false,
    multicastLocalRpGroups: '',
    multicastExternalRps: [],
    multicastInterfaceGroups: [],
    multicastCandidateRpEnabled: false,
    multicastCandidateRpInterface: '',
    multicastCandidateRpAddress: '',
    multicastCandidateRpPriority: '192',
    multicastCandidateRpAdvertisement: '60',
    multicastCandidateRpGroups: ''
  }
}

type BgpState = Pick<VrEditorState,
  'bgpEnabled' | 'bgpRouterId' | 'bgpLocalAs' | 'bgpRejectDefault' | 'bgpAllowRedistDefault' | 'bgpInstallRoute' | 'bgpEcmpMultiAs' | 'bgpEnforceFirstAs' | 'bgpGlobalBfd' | 'bgpPeerGroups' | 'bgpRedistRules' | 'bgpAggregations' | 'bgpImportRules' | 'bgpExportRules'>

function readBgpState(entry: XmlElement | null, createKey: () => string): BgpState {
  const protocol = entry ? childOf(entry, 'protocol') : null
  const bgp = protocol ? childOf(protocol, 'bgp') : null
  const peerGroups = (bgp ? childOf(bgp, 'peer-group') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((group) => {
      const type = childOf(group, 'type')
      const peers = (childOf(group, 'peer')?.children ?? [])
        .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
        .map((peer) => {
          const localAddress = childOf(peer, 'local-address')
          const peerAddress = childOf(peer, 'peer-address')
          const connection = childOf(peer, 'connection-options')
          const bfd = childOf(peer, 'bfd')
          return {
            key: `bgp-peer-${createKey()}`,
            name: peer.attributes.name ?? '',
            enable: readBool(peer, 'enable', true),
            peerAs: readText(peer, 'peer-as'),
            addressFamily: (readText(peer, 'address-family-identifier') === 'ipv6' ? 'ipv6' : 'ipv4') as BgpPeerDraft['addressFamily'],
            localInterface: readText(localAddress, 'interface'),
            localIp: readText(localAddress, 'ip'),
            peerIp: readText(peerAddress, 'ip'),
            multihop: readText(connection, 'multihop') || '0',
            authentication: readText(connection, 'authentication'),
            bfd: readText(bfd, 'profile'),
            original: cloneElement(peer)
          }
        })
      return {
        key: `bgp-group-${createKey()}`,
        name: group.attributes.name ?? '',
        enable: readBool(group, 'enable', true),
        type: (type && childOf(type, 'ibgp') ? 'ibgp' : 'ebgp') as BgpPeerGroupDraft['type'],
        peers,
        original: cloneElement(group)
      }
    }) ?? []
  const policy = bgp ? childOf(bgp, 'policy') : null
  const aggregation = policy ? childOf(policy, 'aggregation') : null
  const aggregations = (aggregation ? childOf(aggregation, 'address') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => {
      const attrs = childOf(item, 'aggregate-route-attributes')
      return {
        key: `bgp-agg-${createKey()}`,
        name: item.attributes.name ?? '',
        prefix: readText(item, 'prefix'),
        enable: readBool(item, 'enable', true),
        summary: readBool(item, 'summary'),
        asSet: readBool(item, 'as-set'),
        localPreference: readText(attrs, 'local-preference'),
        med: readText(attrs, 'med'),
        weight: readText(attrs, 'weight'),
        nexthop: readText(attrs, 'nexthop'),
        origin: (readText(attrs, 'origin') === 'igp' ? 'igp' : readText(attrs, 'origin') === 'egp' ? 'egp' : 'incomplete') as BgpAggregationDraft['origin'],
        asPathLimit: readText(attrs, 'as-path-limit'),
        original: cloneElement(item)
      }
    }) ?? []
  const parsePolicyRules = (container: XmlElement | null): BgpPolicyRuleDraft[] => (container ? childOf(container, 'rules') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => {
      const match = childOf(item, 'match')
      const action = childOf(item, 'action')
      const allow = action ? childOf(action, 'allow') : null
      const update = allow ? childOf(allow, 'update') : null
      return {
        key: `bgp-policy-${createKey()}`,
        name: item.attributes.name ?? '',
        enable: readBool(item, 'enable', true),
        usedBy: (childOf(item, 'used-by')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', '),
        routeTable: (readText(match, 'route-table') === 'multicast' ? 'multicast' : readText(match, 'route-table') === 'both' ? 'both' : 'unicast') as BgpPolicyRuleDraft['routeTable'],
        nexthops: (match ? childOf(match, 'nexthop') : null)?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ') ?? '',
        matchMed: readText(match, 'med'),
        action: (action && childOf(action, 'deny') ? 'deny' : 'allow') as BgpPolicyRuleDraft['action'],
        localPreference: readText(update, 'local-preference'),
        med: readText(update, 'med'),
        weight: readText(update, 'weight'),
        original: cloneElement(item)
      }
    }) ?? []
  const importRules = parsePolicyRules(policy ? childOf(policy, 'import') : null)
  const exportRules = parsePolicyRules(policy ? childOf(policy, 'export') : null)
  const redistRules = (bgp ? childOf(bgp, 'redist-rules') : null)?.children
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((item) => ({
      key: `bgp-redist-${createKey()}`,
      name: item.attributes.name ?? '',
      addressFamily: (readText(item, 'address-family-identifier') === 'ipv6' ? 'ipv6' : 'ipv4') as BgpRedistRuleDraft['addressFamily'],
      routeTable: (readText(item, 'route-table') === 'multicast' ? 'multicast' : readText(item, 'route-table') === 'both' ? 'both' : 'unicast') as BgpRedistRuleDraft['routeTable'],
      enable: readBool(item, 'enable', true),
      setOrigin: (readText(item, 'set-origin') === 'igp' ? 'igp' : readText(item, 'set-origin') === 'egp' ? 'egp' : 'incomplete') as BgpRedistRuleDraft['setOrigin'],
      setMed: readText(item, 'set-med'),
      setLocalPref: readText(item, 'set-local-preference'),
      setAsPathLimit: readText(item, 'set-as-path-limit'),
      setCommunity: (childOf(item, 'set-community')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', '),
      setExtendedCommunity: (childOf(item, 'set-extended-community')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', '),
      metric: readText(item, 'metric'),
      original: cloneElement(item)
    })) ?? []
  return {
    bgpEnabled: bgp ? readBool(bgp, 'enable', true) : false,
    bgpRouterId: readText(bgp, 'router-id'),
    bgpLocalAs: readText(bgp, 'local-as'),
    bgpRejectDefault: bgp ? readBool(bgp, 'reject-default-route', true) : true,
    bgpAllowRedistDefault: bgp ? readBool(bgp, 'allow-redist-default-route') : false,
    bgpInstallRoute: bgp ? readBool(bgp, 'install-route') : false,
    bgpEcmpMultiAs: bgp ? readBool(bgp, 'ecmp-multi-as') : false,
    bgpEnforceFirstAs: bgp ? readBool(bgp, 'enforce-first-as', true) : true,
    bgpGlobalBfd: readText(bgp ? childOf(bgp, 'global-bfd') : null, 'profile'),
    bgpPeerGroups: peerGroups,
    bgpRedistRules: redistRules,
    bgpAggregations: aggregations,
    bgpImportRules: importRules,
    bgpExportRules: exportRules
  }
}

function defaultBgpState(): BgpState {
  return {
    bgpEnabled: false,
    bgpRouterId: '',
    bgpLocalAs: '',
    bgpRejectDefault: true,
    bgpAllowRedistDefault: false,
    bgpInstallRoute: false,
    bgpEcmpMultiAs: false,
    bgpEnforceFirstAs: true,
    bgpGlobalBfd: '',
    bgpPeerGroups: [],
    bgpRedistRules: [],
    bgpAggregations: [],
    bgpImportRules: [],
    bgpExportRules: []
  }
}

export function readVrEditorState(entry: XmlElement, createKey: () => string): Pick<VrEditorState, 'members' | 'routes' | 'ecmpEnabled' | 'ecmpAlgorithm' | 'ecmpMaxPath' | 'ecmpSymmetricReturn' | 'ecmpStrictSourcePath' | 'ecmpHashSrcOnly' | 'ecmpHashUsePort' | 'ecmpHashSeed' | 'ecmpWeights' | 'adminDists' | keyof RipState | keyof OspfState | keyof Ospfv3State | keyof MulticastState | keyof BgpState> {
  return {
    members: readMembers(entry),
    routes: readRoutes(entry, createKey),
    ...readEcmpSettings(entry, createKey),
    adminDists: readAdminDists(entry),
    ...readRipState(entry, createKey),
    ...readOspfState(entry, createKey),
    ...readOspfv3State(entry, createKey),
    ...readMulticastState(entry, createKey),
    ...readBgpState(entry, createKey)
  }
}

export function defaultVrEditorState(): Pick<VrEditorState, 'members' | 'routes' | 'ecmpEnabled' | 'ecmpAlgorithm' | 'ecmpMaxPath' | 'ecmpSymmetricReturn' | 'ecmpStrictSourcePath' | 'ecmpHashSrcOnly' | 'ecmpHashUsePort' | 'ecmpHashSeed' | 'ecmpWeights' | 'adminDists' | keyof RipState | keyof OspfState | keyof Ospfv3State | keyof MulticastState | keyof BgpState> {
  return {
    members: [],
    routes: [],
    ecmpEnabled: false,
    ecmpAlgorithm: 'ip-modulo',
    ecmpMaxPath: '2',
    ecmpSymmetricReturn: false,
    ecmpStrictSourcePath: false,
    ecmpHashSrcOnly: false,
    ecmpHashUsePort: false,
    ecmpHashSeed: '0',
    ecmpWeights: [],
    adminDists: defaultAdminDists(),
    ...defaultRipState(),
    ...defaultOspfState(),
    ...defaultOspfv3State(),
    ...defaultMulticastState(),
    ...defaultBgpState()
  }
}

function buildRouteElement(route: StaticRouteDraft, name: string): XmlElement {
  const entry = route.original
    ? cloneElement(route.original)
    : emptyElement('entry', { name })
  entry.attributes.name = name
  setText(entry, 'destination', route.destination.trim())
  setText(entry, 'interface', route.iface)
  setText(entry, 'metric', route.metric.trim())
  setText(entry, 'admin-dist', route.adminDist.trim())
  removeChildren(entry, 'nexthop')
  const nexthop = emptyElement('nexthop')
  if (route.nextHop === 'ip') {
    const ip = emptyElement(route.family === 'ipv6' ? 'ipv6-address' : 'ip-address')
    ip.text = route.nextHopIp.trim()
    nexthop.children.push(ip)
  } else {
    nexthop.children.push(emptyElement(route.nextHop))
  }
  entry.children.push(nexthop)
  removeChildren(entry, 'route-table')
  if (route.routeTable !== 'unicast') {
    const table = emptyElement('route-table')
    if (route.routeTable === 'both') {
      table.children.push(emptyElement('unicast'), emptyElement('multicast'))
    } else {
      table.children.push(emptyElement(route.routeTable))
    }
    entry.children.push(table)
  }
  const existingPathMonitor = childOf(entry, 'path-monitor')
  const pathMonitorChanged = route.pathMonitorEnabled || route.monitorDestinations.length > 0 ||
    route.pathMonitorFailureCondition !== 'any' || route.pathMonitorHoldTime !== '2'
  if (existingPathMonitor || pathMonitorChanged) {
    const pathMonitor = existingPathMonitor ? cloneElement(existingPathMonitor) : emptyElement('path-monitor')
    for (const tag of ['enable', 'failure-condition', 'hold-time', 'monitor-destinations']) removeChildren(pathMonitor, tag)
    setBool(pathMonitor, 'enable', route.pathMonitorEnabled)
    setText(pathMonitor, 'failure-condition', route.pathMonitorFailureCondition)
    setText(pathMonitor, 'hold-time', route.pathMonitorHoldTime.trim() || '2')
    if (route.monitorDestinations.length > 0) {
      const container = emptyElement('monitor-destinations')
      for (const row of route.monitorDestinations) {
        if (!row.name.trim()) continue
        const item = emptyElement('entry', { name: row.name.trim() })
        setBool(item, 'enable', row.enable)
        setText(item, 'source', row.source.trim())
        setText(item, 'destination', row.destination.trim())
        setText(item, 'interval', row.interval.trim() || '3')
        setText(item, 'count', row.count.trim() || '5')
        container.children.push(item)
      }
      pathMonitor.children.push(container)
    }
    removeChildren(entry, 'path-monitor')
    entry.children.push(pathMonitor)
  }
  return entry
}

function validateRipState(editor: VrEditorState, isEnglish: boolean, context: { routingInterfaceNames: string[] }): string | null {
  for (const [value, labelEn, labelZh, min, max] of [
    [editor.ripInterval, 'RIP interval seconds', 'RIP 间隔秒数', 1, 60],
    [editor.ripUpdate, 'RIP update intervals', 'RIP 更新间隔数', 1, 255],
    [editor.ripExpire, 'RIP expire intervals', 'RIP 过期间隔数', 1, 255],
    [editor.ripDelete, 'RIP delete intervals', 'RIP 删除间隔数', 1, 255]
  ] as const) {
    if (!/^\d+$/.test(value.trim()) || Number(value) < min || Number(value) > max) {
      return isEnglish ? `${labelEn} must be a whole number from ${min} to ${max}.` : `${labelZh}必须是 ${min}–${max} 之间的整数。`
    }
  }
  const interfaceNames = new Set<string>()
  for (const row of editor.ripInterfaces) {
    const name = row.name.trim()
    if (!name) return isEnglish ? 'Select an interface for every RIP interface row.' : '请为每条 RIP 接口行选择接口。'
    if (interfaceNames.has(name)) return isEnglish ? `RIP interface “${name}” is duplicated.` : `RIP 接口“${name}”重复。`
    interfaceNames.add(name)
    if (!context.routingInterfaceNames.includes(name)) {
      return isEnglish ? `RIP interface “${name}” is not an available routing interface.` : `RIP 接口“${name}”不是可用的路由接口。`
    }
    if (!['normal', 'passive', 'send-only'].includes(row.mode)) return isEnglish ? 'Select a valid RIP mode.' : '请选择有效的 RIP 模式。'
    if (row.advertiseDefault && (!/^\d+$/.test(row.metric.trim()) || Number(row.metric) < 1 || Number(row.metric) > 15)) {
      return isEnglish ? `RIP default-route metric for “${name}” must be from 1 to 15.` : `RIP 接口“${name}”的默认路由度量值必须是 1–15。`
    }
  }
  const profileNames = new Set<string>()
  for (const profile of [...editor.ripRedistProfiles, ...editor.ripRedistProfilesIpv6]) {
    const name = profile.name.trim()
    if (!name) return isEnglish ? 'Every redistribution profile needs a name.' : '每个重分发配置文件都需要填写名称。'
    if (name.length > 16 || !/^[A-Za-z0-9._-]+$/.test(name)) {
      return isEnglish ? `Redistribution profile “${name}” must be 1–16 letters, numbers, dots, underscores or hyphens.` : `重分发配置文件“${name}”需为 1–16 个字符，仅支持字母、数字、点、下划线和短横线。`
    }
    if (profileNames.has(name)) return isEnglish ? `Redistribution profile “${name}” is duplicated.` : `重分发配置文件“${name}”重复。`
    profileNames.add(name)
    if (!/^\d+$/.test(profile.priority.trim()) || Number(profile.priority) < 1 || Number(profile.priority) > 255) {
      return isEnglish ? `Redistribution profile “${name}” priority must be from 1 to 255.` : `重分发配置文件“${name}”的优先级必须是 1–255。`
    }
    for (const value of profile.destinations.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)) {
      if (!(validIpv4Cidr(value) || validIpv6Cidr(value) || validIpv6(value))) return isEnglish ? `Invalid redistribution destination “${value}”.` : `重分发目标“${value}”格式无效。`
    }
    for (const value of profile.nexthops.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)) {
      if (!(validIpv4Cidr(value) || validIpv6Cidr(value) || validIpv6(value))) return isEnglish ? `Invalid redistribution next hop “${value}”.` : `重分发下一跳“${value}”格式无效。`
    }
  }
  const ruleNames = new Set<string>()
  for (const rule of editor.ripExportRules) {
    const name = rule.name.trim()
    if (!name) return isEnglish ? 'Every RIP export rule needs a name.' : '每条 RIP 导出规则都需要填写名称。'
    if (name.length > 16 || !/^[A-Za-z0-9._-]+$/.test(name)) {
      return isEnglish ? `RIP export rule “${name}” must be 1–16 letters, numbers, dots, underscores or hyphens.` : `RIP 导出规则“${name}”需为 1–16 个字符，仅支持字母、数字、点、下划线和短横线。`
    }
    if (ruleNames.has(name)) return isEnglish ? `RIP export rule “${name}” is duplicated.` : `RIP 导出规则“${name}”重复。`
    ruleNames.add(name)
    if (!profileNames.has(name)) return isEnglish ? `RIP export rule “${name}” must reference an existing redistribution profile.` : `RIP 导出规则“${name}”必须引用已存在的重分发配置文件。`
    if (rule.metric.trim() && (!/^\d+$/.test(rule.metric.trim()) || Number(rule.metric) < 1 || Number(rule.metric) > 16)) {
      return isEnglish ? `RIP export rule “${name}” metric must be from 1 to 16.` : `RIP 导出规则“${name}”的度量值必须是 1–16。`
    }
  }
  return null
}

function validateOspfState(editor: VrEditorState, isEnglish: boolean, context: { routingInterfaceNames: string[] }): string | null {
  if (editor.ospfRouterId.trim() && !validIpv4(editor.ospfRouterId.trim())) {
    return isEnglish ? 'Enter a valid OSPF router ID.' : '请输入有效的 OSPF 路由器 ID。'
  }
  for (const [value, labelEn, labelZh, min, max] of [
    [editor.ospfSpfDelay, 'OSPF SPF delay', 'OSPF SPF 延迟', 0.05, 10],
    [editor.ospfLsaInterval, 'OSPF LSA interval', 'OSPF LSA 间隔', 1, 10]
  ] as const) {
    const numeric = Number(value)
    if (!value.trim() || !Number.isFinite(numeric) || numeric < min || numeric > max) {
      return isEnglish ? `${labelEn} must be a number from ${min} to ${max}.` : `${labelZh}必须是 ${min}–${max} 之间的数值。`
    }
  }
  const areaNames = new Set<string>()
  for (const area of editor.ospfAreas) {
    const name = area.name.trim()
    if (!name) return isEnglish ? 'Enter an area ID for every OSPF area.' : '请为每个 OSPF 区域填写区域 ID。'
    if (!validIpv4(name)) return isEnglish ? `OSPF area ID “${name}” must be an IPv4 address.` : `OSPF 区域 ID“${name}”必须是 IPv4 地址。`
    if (areaNames.has(name)) return isEnglish ? `OSPF area “${name}” is duplicated.` : `OSPF 区域“${name}”重复。`
    areaNames.add(name)
    if (!['normal', 'stub', 'nssa'].includes(area.type)) return isEnglish ? 'Select a valid OSPF area type.' : '请选择有效的 OSPF 区域类型。'
    if (area.defaultRouteAdvertise && (!/^\d+$/.test(area.defaultRouteMetric.trim()) || Number(area.defaultRouteMetric) < 1 || Number(area.defaultRouteMetric) > 255)) {
      return isEnglish ? `OSPF default-route metric for area “${name}” must be from 1 to 255.` : `OSPF 区域“${name}”的默认路由度量值必须是 1–255。`
    }
    const interfaceNames = new Set<string>()
    for (const row of area.interfaces) {
      const iface = row.name.trim()
      if (!iface) return isEnglish ? `Select an interface for every OSPF interface row in area “${name}”.` : `请为区域“${name}”中的每条 OSPF 接口行选择接口。`
      if (interfaceNames.has(iface)) return isEnglish ? `OSPF interface “${iface}” is duplicated in area “${name}”.` : `OSPF 接口“${iface}”在区域“${name}”中重复。`
      interfaceNames.add(iface)
      if (!context.routingInterfaceNames.includes(iface)) return isEnglish ? `OSPF interface “${iface}” is not an available routing interface.` : `OSPF 接口“${iface}”不是可用的路由接口。`
      if (!['broadcast', 'p2p', 'p2mp'].includes(row.linkType)) return isEnglish ? 'Select a valid OSPF link type.' : '请选择有效的 OSPF 链路类型。'
      if (!/^\d+$/.test(row.metric.trim()) || Number(row.metric) < 1 || Number(row.metric) > 65535) return isEnglish ? `OSPF metric for “${iface}” must be from 1 to 65535.` : `OSPF 接口“${iface}”的度量值必须是 1–65535。`
      if (!/^\d+$/.test(row.priority.trim()) || Number(row.priority) < 0 || Number(row.priority) > 255) return isEnglish ? `OSPF priority for “${iface}” must be from 0 to 255.` : `OSPF 接口“${iface}”的优先级必须是 0–255。`
      if (!/^\d+$/.test(row.helloInterval.trim()) || Number(row.helloInterval) < 0 || Number(row.helloInterval) > 3600) return isEnglish ? `OSPF hello interval for “${iface}” must be from 0 to 3600.` : `OSPF 接口“${iface}”的 Hello 间隔必须是 0–3600。`
      if (!/^\d+$/.test(row.deadCounts.trim()) || Number(row.deadCounts) < 3 || Number(row.deadCounts) > 20) return isEnglish ? `OSPF dead counts for “${iface}” must be from 3 to 20.` : `OSPF 接口“${iface}”的失效计数必须是 3–20。`
    }
  }
  return null
}

function validateOspfv3State(editor: VrEditorState, isEnglish: boolean, context: { routingInterfaceNames: string[] }): string | null {
  if (editor.ospfv3RouterId.trim() && !validIpv4(editor.ospfv3RouterId.trim())) {
    return isEnglish ? 'Enter a valid OSPFv3 router ID.' : '请输入有效的 OSPFv3 路由器 ID。'
  }
  for (const [value, labelEn, labelZh, min, max] of [
    [editor.ospfv3SpfDelay, 'OSPFv3 SPF delay', 'OSPFv3 SPF 延迟', 0.05, 10],
    [editor.ospfv3LsaInterval, 'OSPFv3 LSA interval', 'OSPFv3 LSA 间隔', 1, 10]
  ] as const) {
    const numeric = Number(value)
    if (!value.trim() || !Number.isFinite(numeric) || numeric < min || numeric > max) {
      return isEnglish ? `${labelEn} must be a number from ${min} to ${max}.` : `${labelZh}必须是 ${min}–${max} 之间的数值。`
    }
  }
  const areaNames = new Set<string>()
  for (const area of editor.ospfv3Areas) {
    const name = area.name.trim()
    if (!name) return isEnglish ? 'Enter an area ID for every OSPFv3 area.' : '请为每个 OSPFv3 区域填写区域 ID。'
    if (!validIpv4(name)) return isEnglish ? `OSPFv3 area ID “${name}” must be an IPv4 address.` : `OSPFv3 区域 ID“${name}”必须是 IPv4 地址。`
    if (areaNames.has(name)) return isEnglish ? `OSPFv3 area “${name}” is duplicated.` : `OSPFv3 区域“${name}”重复。`
    areaNames.add(name)
    if (!['normal', 'stub', 'nssa'].includes(area.type)) return isEnglish ? 'Select a valid OSPFv3 area type.' : '请选择有效的 OSPFv3 区域类型。'
    if (area.defaultRouteAdvertise && (!/^\d+$/.test(area.defaultRouteMetric.trim()) || Number(area.defaultRouteMetric) < 1 || Number(area.defaultRouteMetric) > 16777215)) {
      return isEnglish ? `OSPFv3 default-route metric for area “${name}” must be from 1 to 16777215.` : `OSPFv3 区域“${name}”的默认路由度量值必须是 1–16777215。`
    }
    const interfaceNames = new Set<string>()
    for (const row of area.interfaces) {
      const iface = row.name.trim()
      if (!iface) return isEnglish ? `Select an interface for every OSPFv3 interface row in area “${name}”.` : `请为区域“${name}”中的每条 OSPFv3 接口行选择接口。`
      if (interfaceNames.has(iface)) return isEnglish ? `OSPFv3 interface “${iface}” is duplicated in area “${name}”.` : `OSPFv3 接口“${iface}”在区域“${name}”中重复。`
      interfaceNames.add(iface)
      if (!context.routingInterfaceNames.includes(iface)) return isEnglish ? `OSPFv3 interface “${iface}” is not an available routing interface.` : `OSPFv3 接口“${iface}”不是可用的路由接口。`
      if (!['broadcast', 'p2p', 'p2mp'].includes(row.linkType)) return isEnglish ? 'Select a valid OSPFv3 link type.' : '请选择有效的 OSPFv3 链路类型。'
      if (!/^\d+$/.test(row.instanceId.trim()) || Number(row.instanceId) < 0 || Number(row.instanceId) > 255) return isEnglish ? `OSPFv3 instance ID for “${iface}” must be from 0 to 255.` : `OSPFv3 接口“${iface}”的实例 ID 必须是 0–255。`
      if (!/^\d+$/.test(row.metric.trim()) || Number(row.metric) < 1 || Number(row.metric) > 65535) return isEnglish ? `OSPFv3 metric for “${iface}” must be from 1 to 65535.` : `OSPFv3 接口“${iface}”的度量值必须是 1–65535。`
      if (!/^\d+$/.test(row.priority.trim()) || Number(row.priority) < 0 || Number(row.priority) > 255) return isEnglish ? `OSPFv3 priority for “${iface}” must be from 0 to 255.` : `OSPFv3 接口“${iface}”的优先级必须是 0–255。`
      if (!/^\d+$/.test(row.helloInterval.trim()) || Number(row.helloInterval) < 1 || Number(row.helloInterval) > 3600) return isEnglish ? `OSPFv3 hello interval for “${iface}” must be from 1 to 3600.` : `OSPFv3 接口“${iface}”的 Hello 间隔必须是 1–3600。`
      if (!/^\d+$/.test(row.deadCounts.trim()) || Number(row.deadCounts) < 3 || Number(row.deadCounts) > 20) return isEnglish ? `OSPFv3 dead counts for “${iface}” must be from 3 to 20.` : `OSPFv3 接口“${iface}”的失效计数必须是 3–20。`
    }
  }
  return null
}

function validateMulticastState(editor: VrEditorState, isEnglish: boolean, context: { routingInterfaceNames: string[] }): string | null {
  if (!/^\d+$/.test(editor.multicastRouteAgeout.trim()) || Number(editor.multicastRouteAgeout) < 210 || Number(editor.multicastRouteAgeout) > 7200) {
    return isEnglish ? 'Multicast route ageout time must be from 210 to 7200 seconds.' : '组播路由老化时间必须是 210–7200 秒。'
  }
  const ssmNames = new Set<string>()
  for (const row of editor.multicastSsm) {
    const name = row.name.trim()
    if (!name) return isEnglish ? 'Every multicast SSM rule needs a name.' : '每条组播 SSM 规则都需要填写名称。'
    if (name.length > 16 || !/^[A-Za-z0-9._-]+$/.test(name)) return isEnglish ? `Multicast SSM rule “${name}” must be 1–16 letters, numbers, dots, underscores or hyphens.` : `组播 SSM 规则“${name}”需为 1–16 个字符，仅支持字母、数字、点、下划线和短横线。`
    if (ssmNames.has(name)) return isEnglish ? `Multicast SSM rule “${name}” is duplicated.` : `组播 SSM 规则“${name}”重复。`
    ssmNames.add(name)
    if (!validIpv4Cidr(row.groupAddress)) return isEnglish ? `Multicast SSM group address “${row.groupAddress}” is invalid.` : `组播 SSM 组地址“${row.groupAddress}”格式无效。`
  }
  const sptNames = new Set<string>()
  for (const row of editor.multicastSpt) {
    const name = row.name.trim()
    if (!name || !(validIpv4Cidr(name) || validIpv4(name))) return isEnglish ? `Multicast SPT threshold “${name}” must be an IPv4 address or prefix.` : `组播 SPT 阈值“${name}”必须是 IPv4 地址或前缀。`
    if (sptNames.has(name)) return isEnglish ? `Multicast SPT threshold “${name}” is duplicated.` : `组播 SPT 阈值“${name}”重复。`
    sptNames.add(name)
    for (const value of row.threshold.split(/[,\s]/).map((part) => part.trim()).filter(Boolean)) {
      if (!/^\d+$/.test(value) || Number(value) > 4294967295) return isEnglish ? `Multicast SPT threshold value “${value}” must be from 0 to 4294967295.` : `组播 SPT 阈值“${value}”必须是 0–4294967295。`
    }
  }
  const groupNames = new Set<string>()
  for (const group of editor.multicastInterfaceGroups) {
    const name = group.name.trim()
    if (!name) return isEnglish ? 'Every multicast interface group needs a name.' : '每个组播接口组都需要填写名称。'
    if (name.length > 16 || !/^[A-Za-z0-9._-]+$/.test(name)) return isEnglish ? `Multicast interface group “${name}” must be 1–16 letters, numbers, dots, underscores or hyphens.` : `组播接口组“${name}”需为 1–16 个字符，仅支持字母、数字、点、下划线和短横线。`
    if (groupNames.has(name)) return isEnglish ? `Multicast interface group “${name}” is duplicated.` : `组播接口组“${name}”重复。`
    groupNames.add(name)
    for (const iface of group.interfaces.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)) {
      if (!context.routingInterfaceNames.includes(iface)) return isEnglish ? `Multicast interface group “${name}” references unavailable interface “${iface}”.` : `组播接口组“${name}”引用了不可用的接口“${iface}”。`
    }
    if (!['1', '2', '3'].includes(group.igmpVersion)) return isEnglish ? 'Select a valid IGMP version.' : '请选择有效的 IGMP 版本。'
    if (!/^\d+$/.test(group.queryInterval.trim()) || Number(group.queryInterval) < 1 || Number(group.queryInterval) > 31744) return isEnglish ? `IGMP query interval for “${name}” must be from 1 to 31744 seconds.` : `组播接口组“${name}”的 IGMP 查询间隔必须是 1–31744 秒。`
    for (const [value, labelEn, labelZh, min, max] of [
      [group.maxQueryResponse, 'IGMP max query response', 'IGMP 最大查询响应', 0, 3174.4],
      [group.lastMemberQuery, 'IGMP last member query', 'IGMP 最后成员查询', 0.1, 3174.4]
    ] as const) {
      const numeric = Number(value)
      if (!value.trim() || !Number.isFinite(numeric) || numeric < min || numeric > max) {
        return isEnglish ? `${labelEn} for “${name}” must be a number from ${min} to ${max}.` : `${labelZh}必须是 ${min}–${max} 之间的数值。`
      }
    }
    if (!['1', '2', '3', '4', '5', '6', '7'].includes(group.robustness)) return isEnglish ? 'Select a valid IGMP robustness value.' : '请选择有效的 IGMP 健壮性值。'
    for (const [value, labelEn, labelZh, min, max] of [
      [group.assertInterval, 'PIM assert interval', 'PIM 断言间隔', 0, 65534],
      [group.helloInterval, 'PIM hello interval', 'PIM Hello 间隔', 0, 18000],
      [group.joinPruneInterval, 'PIM join/prune interval', 'PIM Join/Prune 间隔', 1, 18000],
      [group.drPriority, 'PIM DR priority', 'PIM DR 优先级', 0, 4294967295]
    ] as const) {
      if (!/^\d+$/.test(value.trim()) || Number(value) < min || Number(value) > max) {
        return isEnglish ? `${labelEn} for “${name}” must be from ${min} to ${max}.` : `${labelZh}必须是 ${min}–${max}。`
      }
    }
    const asmNames = new Set<string>()
    for (const rule of group.asmRules) {
      const ruleName = rule.name.trim()
      if (!ruleName) return isEnglish ? 'Every multicast ASM rule needs a name.' : '每条组播 ASM 规则都需要填写名称。'
      if (ruleName.length > 16 || !/^[A-Za-z0-9._-]+$/.test(ruleName)) return isEnglish ? `Multicast ASM rule “${ruleName}” must be 1–16 letters, numbers, dots, underscores or hyphens.` : `组播 ASM 规则“${ruleName}”需为 1–16 个字符，仅支持字母、数字、点、下划线和短横线。`
      if (asmNames.has(ruleName)) return isEnglish ? `Multicast ASM rule “${ruleName}” is duplicated.` : `组播 ASM 规则“${ruleName}”重复。`
      asmNames.add(ruleName)
      if (!validIpv4Cidr(rule.groupAddress)) return isEnglish ? `Invalid multicast ASM group address “${rule.groupAddress}”.` : `组播 ASM 组地址“${rule.groupAddress}”格式无效。`
    }
    const ssmNames = new Set<string>()
    for (const rule of group.ssmRules) {
      const ruleName = rule.name.trim()
      if (!ruleName) return isEnglish ? 'Every multicast SSM rule needs a name.' : '每条组播 SSM 规则都需要填写名称。'
      if (ruleName.length > 16 || !/^[A-Za-z0-9._-]+$/.test(ruleName)) return isEnglish ? `Multicast SSM rule “${ruleName}” must be 1–16 letters, numbers, dots, underscores or hyphens.` : `组播 SSM 规则“${ruleName}”需为 1–16 个字符，仅支持字母、数字、点、下划线和短横线。`
      if (ssmNames.has(ruleName)) return isEnglish ? `Multicast SSM rule “${ruleName}” is duplicated.` : `组播 SSM 规则“${ruleName}”重复。`
      ssmNames.add(ruleName)
      if (!validIpv4Cidr(rule.groupAddress)) return isEnglish ? `Invalid multicast SSM group address “${rule.groupAddress}”.` : `组播 SSM 组地址“${rule.groupAddress}”格式无效。`
      if (!validIpv4Cidr(rule.sourceAddress)) return isEnglish ? `Invalid multicast SSM source address “${rule.sourceAddress}”.` : `组播 SSM 源地址“${rule.sourceAddress}”格式无效。`
    }
  }
  if (editor.multicastCandidateRpEnabled) {
    if (!editor.multicastCandidateRpInterface.trim()) return isEnglish ? 'Select the candidate RP interface.' : '请选择候选 RP 接口。'
    if (!context.routingInterfaceNames.includes(editor.multicastCandidateRpInterface.trim())) return isEnglish ? 'The candidate RP interface is not an available routing interface.' : '候选 RP 接口不是可用的路由接口。'
    if (!validIpv4Cidr(editor.multicastCandidateRpAddress)) return isEnglish ? 'Enter a valid candidate RP address with prefix length.' : '请输入带前缀长度的有效候选 RP 地址。'
    if (!/^\d+$/.test(editor.multicastCandidateRpPriority.trim()) || Number(editor.multicastCandidateRpPriority) < 0 || Number(editor.multicastCandidateRpPriority) > 255) return isEnglish ? 'Candidate RP priority must be from 0 to 255.' : '候选 RP 优先级必须是 0–255。'
    if (!/^\d+$/.test(editor.multicastCandidateRpAdvertisement.trim()) || Number(editor.multicastCandidateRpAdvertisement) < 1 || Number(editor.multicastCandidateRpAdvertisement) > 26214) return isEnglish ? 'Candidate RP advertisement interval must be from 1 to 26214 seconds.' : '候选 RP 通告间隔必须是 1–26214 秒。'
    for (const group of editor.multicastCandidateRpGroups.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)) {
      if (!validIpv4Cidr(group)) return isEnglish ? `Invalid candidate RP group address “${group}”.` : `候选 RP 组地址“${group}”格式无效。`
    }
  }
  if (editor.multicastLocalRpEnabled) {
    if (!editor.multicastLocalRpInterface.trim()) return isEnglish ? 'Select the local RP interface.' : '请选择本地 RP 接口。'
    if (!context.routingInterfaceNames.includes(editor.multicastLocalRpInterface.trim())) return isEnglish ? 'The local RP interface is not an available routing interface.' : '本地 RP 接口不是可用的路由接口。'
    if (!validIpv4Cidr(editor.multicastLocalRpAddress)) return isEnglish ? 'Enter a valid local RP address with prefix length.' : '请输入带前缀长度的有效本地 RP 地址。'
    for (const group of editor.multicastLocalRpGroups.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)) {
      if (!validIpv4Cidr(group)) return isEnglish ? `Invalid local RP group address “${group}”.` : `本地 RP 组地址“${group}”格式无效。`
    }
  }
  const externalNames = new Set<string>()
  for (const row of editor.multicastExternalRps) {
    const name = row.name.trim()
    if (!name || !validIpv4(name)) return isEnglish ? `External RP “${name}” must be an IPv4 address.` : `外部 RP“${name}”必须是 IPv4 地址。`
    if (externalNames.has(name)) return isEnglish ? `External RP “${name}” is duplicated.` : `外部 RP“${name}”重复。`
    externalNames.add(name)
    for (const group of row.groups.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)) {
      if (!validIpv4Cidr(group)) return isEnglish ? `Invalid external RP group address “${group}”.` : `外部 RP 组地址“${group}”格式无效。`
    }
  }
  return null
}

function validateBgpState(editor: VrEditorState, isEnglish: boolean, context: { routingInterfaceNames: string[] }): string | null {
  if (editor.bgpRouterId.trim() && !validIpv4(editor.bgpRouterId.trim())) {
    return isEnglish ? 'Enter a valid BGP router ID.' : '请输入有效的 BGP 路由器 ID。'
  }
  if (editor.bgpLocalAs.trim() && (!/^\d+$/.test(editor.bgpLocalAs.trim()) || Number(editor.bgpLocalAs) < 1 || Number(editor.bgpLocalAs) > 4294967295)) {
    return isEnglish ? 'BGP local AS must be from 1 to 4294967295.' : 'BGP 本地 AS 必须是 1–4294967295。'
  }
  const groupNames = new Set<string>()
  for (const group of editor.bgpPeerGroups) {
    const name = group.name.trim()
    if (!name) return isEnglish ? 'Every BGP peer group needs a name.' : '每个 BGP 对等体组都需要填写名称。'
    if (name.length > 31 || !/^[A-Za-z0-9._-]+$/.test(name)) return isEnglish ? `BGP peer group “${name}” must be 1–31 letters, numbers, dots, underscores or hyphens.` : `BGP 对等体组“${name}”需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。`
    if (groupNames.has(name)) return isEnglish ? `BGP peer group “${name}” is duplicated.` : `BGP 对等体组“${name}”重复。`
    groupNames.add(name)
    if (!['ebgp', 'ibgp'].includes(group.type)) return isEnglish ? 'Select a valid BGP peer group type.' : '请选择有效的 BGP 对等体组类型。'
    const peerNames = new Set<string>()
    for (const peer of group.peers) {
      const peerName = peer.name.trim()
      if (!peerName) return isEnglish ? `Every BGP peer in group “${name}” needs a name.` : `对等体组“${name}”中的每个 BGP 对等体都需要填写名称。`
      if (peerName.length > 31 || !/^[A-Za-z0-9._-]+$/.test(peerName)) return isEnglish ? `BGP peer “${peerName}” must be 1–31 letters, numbers, dots, underscores or hyphens.` : `BGP 对等体“${peerName}”需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。`
      if (peerNames.has(peerName)) return isEnglish ? `BGP peer “${peerName}” is duplicated in group “${name}”.` : `BGP 对等体“${peerName}”在对等体组“${name}”中重复。`
      peerNames.add(peerName)
      if (!/^\d+$/.test(peer.peerAs.trim()) || Number(peer.peerAs) < 1 || Number(peer.peerAs) > 4294967295) return isEnglish ? `BGP peer “${peerName}” peer AS must be from 1 to 4294967295.` : `BGP 对等体“${peerName}”的对端 AS 必须是 1–4294967295。`
      if (!['ipv4', 'ipv6'].includes(peer.addressFamily)) return isEnglish ? 'Select a valid BGP address family.' : '请选择有效的 BGP 地址族。'
      if (!peer.localInterface.trim() || !context.routingInterfaceNames.includes(peer.localInterface.trim())) return isEnglish ? `Select a valid local interface for BGP peer “${peerName}”.` : `请为 BGP 对等体“${peerName}”选择有效的本端接口。`
      if (!validIpv4Cidr(peer.localIp)) return isEnglish ? `BGP peer “${peerName}” local address must be an IPv4 address with prefix length.` : `BGP 对等体“${peerName}”的本端地址必须是带前缀长度的 IPv4 地址。`
      if (!validIpv4(peer.peerIp)) return isEnglish ? `BGP peer “${peerName}” peer address must be an IPv4 address.` : `BGP 对等体“${peerName}”的对端地址必须是 IPv4 地址。`
      if (!/^\d+$/.test(peer.multihop.trim()) || Number(peer.multihop) < 0 || Number(peer.multihop) > 255) return isEnglish ? `BGP peer “${peerName}” multihop must be from 0 to 255.` : `BGP 对等体“${peerName}”的多跳值必须是 0–255。`
    }
  }
  const redistProfileNames = new Set([...editor.ripRedistProfiles, ...editor.ripRedistProfilesIpv6].map((profile) => profile.name.trim()).filter(Boolean))
  const ruleNames = new Set<string>()
  for (const rule of editor.bgpRedistRules) {
    const name = rule.name.trim()
    if (!name) return isEnglish ? 'Select a redistribution profile for every BGP redistribution rule.' : '请为每条 BGP 重分发规则选择重分发配置文件。'
    if (ruleNames.has(name)) return isEnglish ? `BGP redistribution rule “${name}” is duplicated.` : `BGP 重分发规则“${name}”重复。`
    ruleNames.add(name)
    if (!redistProfileNames.has(name)) return isEnglish ? `BGP redistribution rule “${name}” must reference an existing redistribution profile.` : `BGP 重分发规则“${name}”必须引用已存在的重分发配置文件。`
    if (!['ipv4', 'ipv6'].includes(rule.addressFamily)) return isEnglish ? 'Select a valid BGP redistribution address family.' : '请选择有效的 BGP 重分发地址族。'
    if (!['unicast', 'multicast', 'both'].includes(rule.routeTable)) return isEnglish ? 'Select a valid BGP redistribution route table.' : '请选择有效的 BGP 重分发路由表。'
    if (!['igp', 'egp', 'incomplete'].includes(rule.setOrigin)) return isEnglish ? 'Select a valid BGP origin.' : '请选择有效的 BGP Origin。'
    for (const [value, labelEn, labelZh, min, max] of [
      [rule.setMed, 'BGP set MED', 'BGP 设置的 MED', 0, 4294967295],
      [rule.setLocalPref, 'BGP set local preference', 'BGP 设置的本地优先级', 0, 4294967295],
      [rule.setAsPathLimit, 'BGP set AS path limit', 'BGP 设置的 AS 路径限制', 1, 255],
      [rule.metric, 'BGP redistribution metric', 'BGP 重分发度量值', 1, 65535]
    ] as const) {
      if (value.trim() && (!/^\d+$/.test(value.trim()) || Number(value) < min || Number(value) > max)) {
        return isEnglish ? `${labelEn} must be from ${min} to ${max}.` : `${labelZh}必须是 ${min}–${max}。`
      }
    }
  }
  const aggregationNames = new Set<string>()
  for (const rule of editor.bgpAggregations) {
    const name = rule.name.trim()
    if (!name) return isEnglish ? 'Every BGP aggregation rule needs a name.' : '每条 BGP 聚合规则都需要填写名称。'
    if (name.length > 31 || !/^[A-Za-z0-9._-]+$/.test(name)) return isEnglish ? `BGP aggregation “${name}” must be 1–31 letters, numbers, dots, underscores or hyphens.` : `BGP 聚合“${name}”需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。`
    if (aggregationNames.has(name)) return isEnglish ? `BGP aggregation “${name}” is duplicated.` : `BGP 聚合“${name}”重复。`
    aggregationNames.add(name)
    if (!(validIpv4Cidr(rule.prefix) || validIpv6Cidr(rule.prefix))) return isEnglish ? `BGP aggregation prefix “${rule.prefix}” is invalid.` : `BGP 聚合前缀“${rule.prefix}”格式无效。`
    if (!['igp', 'egp', 'incomplete'].includes(rule.origin)) return isEnglish ? 'Select a valid BGP aggregation origin.' : '请选择有效的 BGP 聚合 Origin。'
    if (rule.nexthop.trim() && !(validIpv4(rule.nexthop.trim()) || validIpv6(rule.nexthop.trim()))) return isEnglish ? `BGP aggregation next hop “${rule.nexthop}” is invalid.` : `BGP 聚合下一跳“${rule.nexthop}”格式无效。`
    for (const [value, labelEn, labelZh, min, max] of [
      [rule.localPreference, 'BGP aggregation local preference', 'BGP 聚合本地优先级', 0, 4294967295],
      [rule.med, 'BGP aggregation MED', 'BGP 聚合 MED', 0, 4294967295],
      [rule.weight, 'BGP aggregation weight', 'BGP 聚合权重', 0, 65535],
      [rule.asPathLimit, 'BGP aggregation AS path limit', 'BGP 聚合 AS 路径限制', 1, 255]
    ] as const) {
      if (value.trim() && (!/^\d+$/.test(value.trim()) || Number(value) < min || Number(value) > max)) {
        return isEnglish ? `${labelEn} must be from ${min} to ${max}.` : `${labelZh}必须是 ${min}–${max}。`
      }
    }
  }
  for (const [kind, rules, maxLen] of [['Import', editor.bgpImportRules, 63], ['Export', editor.bgpExportRules, 31]] as const) {
    const names = new Set<string>()
    for (const rule of rules) {
      const name = rule.name.trim()
      if (!name) return isEnglish ? `Every BGP ${kind.toLowerCase()} policy rule needs a name.` : `每条 BGP ${kind === 'Import' ? '导入' : '导出'}策略规则都需要填写名称。`
      if (name.length > maxLen || !/^[A-Za-z0-9._-]+$/.test(name)) return isEnglish ? `BGP ${kind.toLowerCase()} policy rule “${name}” must be 1–${maxLen} letters, numbers, dots, underscores or hyphens.` : `BGP ${kind === 'Import' ? '导入' : '导出'}策略规则“${name}”需为 1–${maxLen} 个字符，仅支持字母、数字、点、下划线和短横线。`
      if (names.has(name)) return isEnglish ? `BGP ${kind.toLowerCase()} policy rule “${name}” is duplicated.` : `BGP ${kind === 'Import' ? '导入' : '导出'}策略规则“${name}”重复。`
      names.add(name)
      for (const group of rule.usedBy.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)) {
        if (!groupNames.has(group)) return isEnglish ? `BGP ${kind.toLowerCase()} policy rule “${name}” references unknown peer group “${group}”.` : `BGP ${kind === 'Import' ? '导入' : '导出'}策略规则“${name}”引用了不存在的对等体组“${group}”。`
      }
      if (!['unicast', 'multicast', 'both'].includes(rule.routeTable)) return isEnglish ? 'Select a valid BGP policy route table.' : '请选择有效的 BGP 策略路由表。'
      for (const hop of rule.nexthops.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)) {
        if (!(validIpv4(hop) || validIpv6(hop))) return isEnglish ? `Invalid BGP policy next hop “${hop}”.` : `BGP 策略下一跳“${hop}”格式无效。`
      }
      if (rule.matchMed.trim() && (!/^\d+$/.test(rule.matchMed.trim()) || Number(rule.matchMed) > 4294967295)) return isEnglish ? 'BGP policy match MED must be from 0 to 4294967295.' : 'BGP 策略匹配 MED 必须是 0–4294967295。'
      if (!['allow', 'deny'].includes(rule.action)) return isEnglish ? 'Select a valid BGP policy action.' : '请选择有效的 BGP 策略动作。'
      for (const [value, labelEn, labelZh, min, max] of [
        [rule.localPreference, 'BGP policy local preference', 'BGP 策略本地优先级', 0, 4294967295],
        [rule.med, 'BGP policy MED', 'BGP 策略 MED', 0, 4294967295],
        [rule.weight, 'BGP policy weight', 'BGP 策略权重', 0, 65535]
      ] as const) {
        if (value.trim() && (!/^\d+$/.test(value.trim()) || Number(value) < min || Number(value) > max)) {
          return isEnglish ? `${labelEn} must be from ${min} to ${max}.` : `${labelZh}必须是 ${min}–${max}。`
        }
      }
    }
  }
  return null
}

function validateRoutePathMonitor(route: StaticRouteDraft, isEnglish: boolean): string | null {
  if (!['any', 'all'].includes(route.pathMonitorFailureCondition)) {
    return isEnglish ? 'Select a valid path-monitoring failure condition.' : '请选择有效的路径监控失败条件。'
  }
  if (!/^\d+$/.test(route.pathMonitorHoldTime.trim()) || Number(route.pathMonitorHoldTime) < 0 || Number(route.pathMonitorHoldTime) > 1440) {
    return isEnglish ? 'Path-monitoring hold time must be from 0 to 1440 minutes.' : '路径监控保持时间必须是 0–1440 分钟。'
  }
  const names = new Set<string>()
  for (const row of route.monitorDestinations) {
    const name = row.name.trim()
    if (!name) return isEnglish ? 'Every path-monitoring destination needs a name.' : '每个路径监控目标都需要填写名称。'
    if (name.length > 31 || !/^[A-Za-z0-9._-]+$/.test(name)) return isEnglish ? `Path-monitoring destination “${name}” must be 1–31 letters, numbers, dots, underscores or hyphens.` : `路径监控目标“${name}”需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。`
    if (names.has(name)) return isEnglish ? `Path-monitoring destination “${name}” is duplicated.` : `路径监控目标“${name}”重复。`
    names.add(name)
    if (!(validIpv4Cidr(row.source.trim()) || validIpv6Cidr(row.source.trim()))) return isEnglish ? `Path-monitoring source “${row.source}” is invalid.` : `路径监控源地址“${row.source}”格式无效。`
    if (!(validIpv4(row.destination.trim()) || validIpv6(row.destination.trim()))) return isEnglish ? `Path-monitoring destination address “${row.destination}” is invalid.` : `路径监控目标地址“${row.destination}”格式无效。`
    if (!/^\d+$/.test(row.interval.trim()) || Number(row.interval) < 1 || Number(row.interval) > 60) return isEnglish ? `Path-monitoring interval for “${name}” must be from 1 to 60 seconds.` : `路径监控目标“${name}”的间隔必须是 1–60 秒。`
    if (!/^\d+$/.test(row.count.trim()) || Number(row.count) < 3 || Number(row.count) > 10) return isEnglish ? `Path-monitoring ping count for “${name}” must be from 3 to 10.` : `路径监控目标“${name}”的 ping 次数必须是 3–10。`
  }
  return null
}

export function validateVrEditorState(
  editor: VrEditorState,
  isEnglish: boolean,
  context: { vrEntries: XmlElement[]; routingInterfaceNames: string[]; interfaces: InterfaceOption[] }
): string | null {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Enter a virtual router name.' : '请输入虚拟路由器名称。'
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
    return isEnglish ? 'Virtual router name must be 1-63 letters, numbers, dots, underscores or hyphens.' : '虚拟路由器名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  if (editor.isNew && context.vrEntries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
    return isEnglish ? 'A virtual router with this name already exists.' : '已存在同名虚拟路由器。'
  }
  const routeNames = new Set<string>()
  for (const route of editor.routes) {
    const routeName = route.name.trim()
    if (!routeName) return isEnglish ? 'Every static route needs a name.' : '每条静态路由都需要填写名称。'
    if (!/^[A-Za-z0-9._-]+$/.test(routeName)) {
      return isEnglish ? `Static route name “${routeName}” may only contain letters, numbers, dots, underscores and hyphens.` : `静态路由名称“${routeName}”只能包含字母、数字、点、下划线和短横线。`
    }
    if (routeNames.has(routeName)) return isEnglish ? `Duplicate static route name “${routeName}”.` : `静态路由名称“${routeName}”重复。`
    routeNames.add(routeName)
    if (route.family === 'ipv6') {
      if (!validIpv6Cidr(route.destination)) return isEnglish ? `Static route “${routeName}” needs a valid destination IPv6/prefix.` : `静态路由“${routeName}”的目标网段必须是有效的 IPv6/前缀。`
      if (route.nextHop === 'ip' && !validIpv6(route.nextHopIp)) return isEnglish ? `Static route “${routeName}” needs a valid next-hop IPv6 address.` : `静态路由“${routeName}”的下一跳必须是有效的 IPv6 地址。`
    } else {
      if (!validIpv4Cidr(route.destination)) return isEnglish ? `Static route “${routeName}” needs a valid destination IPv4/prefix.` : `静态路由“${routeName}”的目标网段必须是有效的 IPv4/掩码。`
      if (route.nextHop === 'ip' && !validIpv4(route.nextHopIp)) return isEnglish ? `Static route “${routeName}” needs a valid next-hop IPv4 address.` : `静态路由“${routeName}”的下一跳必须是有效的 IPv4 地址。`
    }
    if (route.metric.trim()) {
      const metric = Number(route.metric)
      if (!Number.isInteger(metric) || metric < 1 || metric > 65535) return isEnglish ? `Static route “${routeName}” metric must be between 1 and 65535.` : `静态路由“${routeName}”的度量值必须是 1–65535 的整数。`
    }
    if (route.adminDist.trim()) {
      const distance = Number(route.adminDist)
      if (!Number.isInteger(distance) || distance < 10 || distance > 240) return isEnglish ? `Static route “${routeName}” administrative distance must be between 10 and 240.` : `静态路由“${routeName}”的管理距离必须是 10–240 的整数。`
    }
    if (route.iface && !context.routingInterfaceNames.includes(route.iface)) {
      return isEnglish ? `Static route “${routeName}” references an unavailable interface.` : `静态路由“${routeName}”引用了不可用的接口。`
    }
    if (route.family === 'ipv6' && route.iface) {
      const iface = context.interfaces.find((item) => item.name === route.iface)
      if (iface && !iface.ipv6Enabled) {
        return isEnglish ? `Static route “${routeName}” uses interface “${route.iface}”, which does not have IPv6 enabled.` : `静态路由“${routeName}”引用的接口“${route.iface}”未启用 IPv6。`
      }
    }
    const pathMonitorError = validateRoutePathMonitor(route, isEnglish)
    if (pathMonitorError) return pathMonitorError
  }
  if (!/^\d+$/.test(editor.ecmpMaxPath.trim()) || Number(editor.ecmpMaxPath) < 2 || Number(editor.ecmpMaxPath) > 4) {
    return isEnglish ? 'ECMP maximum paths must be a whole number from 2 to 4.' : 'ECMP 最大路径数必须是 2–4 之间的整数。'
  }
  if (editor.ecmpAlgorithm === 'ip-hash' && (!/^\d+$/.test(editor.ecmpHashSeed.trim()) || Number(editor.ecmpHashSeed) > 4294967295)) {
    return isEnglish ? 'ECMP hash seed must be a whole number from 0 to 4294967295.' : 'ECMP 哈希种子必须是 0–4294967295 之间的整数。'
  }
  if (editor.ecmpAlgorithm === 'weighted-round-robin') {
    const weightInterfaces = new Set<string>()
    for (const row of editor.ecmpWeights) {
      const iface = row.iface.trim()
      if (!iface) return isEnglish ? 'Select an interface for each weighted round-robin entry.' : '请为每条加权轮询条目选择接口。'
      if (!editor.members.includes(iface)) return isEnglish ? `Weighted round-robin interface “${iface}” must be a member of this virtual router.` : `加权轮询接口“${iface}”必须是此虚拟路由器的成员接口。`
      if (weightInterfaces.has(iface)) return isEnglish ? 'Weighted round-robin interfaces must be unique.' : '加权轮询接口不能重复。'
      weightInterfaces.add(iface)
      if (!/^\d+$/.test(row.weight.trim()) || Number(row.weight) < 1 || Number(row.weight) > 255) {
        return isEnglish ? 'Weighted round-robin weight must be a whole number from 1 to 255.' : '加权轮询接口权重必须是 1–255 之间的整数。'
      }
    }
  }
  for (const field of ADMIN_DIST_FIELDS) {
    const value = (editor.adminDists[field.key] ?? field.fallback).trim()
    if (!/^\d+$/.test(value) || Number(value) < 10 || Number(value) > 240) {
      return isEnglish ? `${field.labelEn} administrative distance must be a whole number from 10 to 240.` : `管理距离“${field.label}”必须是 10–240 之间的整数。`
    }
  }
  const ripError = validateRipState(editor, isEnglish, context)
  if (ripError) return ripError
  const ospfError = validateOspfState(editor, isEnglish, context)
  if (ospfError) return ospfError
  const ospfv3Error = validateOspfv3State(editor, isEnglish, context)
  if (ospfv3Error) return ospfv3Error
  const multicastError = validateMulticastState(editor, isEnglish, context)
  if (multicastError) return multicastError
  const bgpError = validateBgpState(editor, isEnglish, context)
  if (bgpError) return bgpError
  return null
}

function applyRedistContainer(protocol: XmlElement, tag: 'redist-profile' | 'redist-profile-ipv6', profiles: RipRedistProfileDraft[]): void {
  const existingContainer = childOf(protocol, tag)
  if (!existingContainer && profiles.length === 0) return
  if (profiles.length === 0) {
    removeChildren(protocol, tag)
    return
  }
  const container = emptyElement(tag)
  for (const profile of profiles) {
    if (!profile.name.trim()) continue
    const item = profile.original ? cloneElement(profile.original) : emptyElement('entry', { name: profile.name.trim() })
    item.attributes.name = profile.name.trim()
    setText(item, 'priority', profile.priority.trim() || '10')
    removeChildren(item, 'action')
    const action = emptyElement('action')
    action.children.push(emptyElement(profile.action === 'no-redist' ? 'no-redist' : 'redist'))
    item.children.push(action)
    const filter = childOf(item, 'filter') ? cloneElement(childOf(item, 'filter')!) : emptyElement('filter')
    for (const childTag of ['type', 'interface', 'destination', 'nexthop']) removeChildren(filter, childTag)
    for (const [childTag, value] of [
      ['type', profile.types],
      ['interface', profile.interfaces],
      ['destination', profile.destinations],
      ['nexthop', profile.nexthops]
    ] as const) {
      const values = value.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
      if (values.length === 0) continue
      const node = emptyElement(childTag)
      for (const memberValue of values) {
        const member = emptyElement('member')
        member.text = memberValue
        node.children.push(member)
      }
      filter.children.push(node)
    }
    removeChildren(item, 'filter')
    item.children.push(filter)
    container.children.push(item)
  }
  removeChildren(protocol, tag)
  protocol.children.push(container)
}

function applyRedistProfiles(entry: XmlElement, editor: VrEditorState): void {
  const existingProtocol = childOf(entry, 'protocol')
  const hasExisting = Boolean(existingProtocol && (childOf(existingProtocol, 'redist-profile') || childOf(existingProtocol, 'redist-profile-ipv6')))
  if (!hasExisting && editor.ripRedistProfiles.length === 0 && editor.ripRedistProfilesIpv6.length === 0) return
  const protocol = existingProtocol ?? ensureChild(entry, 'protocol')
  applyRedistContainer(protocol, 'redist-profile', editor.ripRedistProfiles)
  applyRedistContainer(protocol, 'redist-profile-ipv6', editor.ripRedistProfilesIpv6)
}

function applyRipState(entry: XmlElement, editor: VrEditorState): void {
  const existingProtocol = childOf(entry, 'protocol')
  const existingRip = existingProtocol ? childOf(existingProtocol, 'rip') : null
  const timersChanged = editor.ripInterval !== '1' || editor.ripUpdate !== '30' || editor.ripExpire !== '180' || editor.ripDelete !== '120'
  const ripChanged = editor.ripEnabled || !editor.ripRejectDefault || editor.ripAllowRedistDefault || Boolean(editor.ripGlobalBfd.trim()) ||
    editor.ripInterfaces.length > 0 || editor.ripExportRules.length > 0 || timersChanged
  if (!existingRip && !ripChanged) return
  const protocol = existingProtocol ?? ensureChild(entry, 'protocol')
  const rip = existingRip ? cloneElement(existingRip) : emptyElement('rip')
  for (const tag of ['enable', 'reject-default-route', 'allow-redist-default-route', 'timers', 'global-bfd', 'interface', 'export-rules']) removeChildren(rip, tag)
  setBool(rip, 'enable', editor.ripEnabled)
  setBool(rip, 'reject-default-route', editor.ripRejectDefault)
  setBool(rip, 'allow-redist-default-route', editor.ripAllowRedistDefault)
  if (editor.ripGlobalBfd.trim()) {
    const globalBfd = emptyElement('global-bfd')
    setText(globalBfd, 'profile', editor.ripGlobalBfd.trim())
    rip.children.push(globalBfd)
  }
  const timers = emptyElement('timers')
  setText(timers, 'interval-seconds', editor.ripInterval.trim())
  setText(timers, 'update-intervals', editor.ripUpdate.trim())
  setText(timers, 'expire-intervals', editor.ripExpire.trim())
  setText(timers, 'delete-intervals', editor.ripDelete.trim())
  rip.children.push(timers)
  if (editor.ripInterfaces.length > 0) {
    const interfaces = emptyElement('interface')
    for (const row of editor.ripInterfaces) {
      if (!row.name.trim()) continue
      const item = emptyElement('entry', { name: row.name.trim() })
      setBool(item, 'enable', row.enable)
      setText(item, 'mode', row.mode)
      if (row.advertiseDefault) {
        const defaultRoute = emptyElement('default-route')
        const advertise = emptyElement('advertise')
        setText(advertise, 'metric', row.metric.trim() || '10')
        defaultRoute.children.push(advertise)
        item.children.push(defaultRoute)
      }
      if (row.authentication.trim()) setText(item, 'authentication', row.authentication.trim())
      if (row.bfd.trim()) {
        const bfd = emptyElement('bfd')
        setText(bfd, 'profile', row.bfd.trim())
        item.children.push(bfd)
      }
      interfaces.children.push(item)
    }
    rip.children.push(interfaces)
  }
  if (editor.ripExportRules.length > 0) {
    const exportRules = emptyElement('export-rules')
    for (const rule of editor.ripExportRules) {
      if (!rule.name.trim()) continue
      const item = emptyElement('entry', { name: rule.name.trim() })
      setText(item, 'metric', rule.metric.trim())
      exportRules.children.push(item)
    }
    rip.children.push(exportRules)
  }
  removeChildren(protocol, 'rip')
  protocol.children.push(rip)
}

function applyOspfState(entry: XmlElement, editor: VrEditorState): void {
  const existingProtocol = childOf(entry, 'protocol')
  const existingOspf = existingProtocol ? childOf(existingProtocol, 'ospf') : null
  const changed = editor.ospfEnabled || !editor.ospfRejectDefault || editor.ospfAllowRedistDefault || editor.ospfRfc1583 ||
    Boolean(editor.ospfRouterId.trim()) || editor.ospfSpfDelay !== '5' || editor.ospfLsaInterval !== '5' ||
    Boolean(editor.ospfGlobalBfd.trim()) || editor.ospfAreas.length > 0
  if (!existingOspf && !changed) return
  const protocol = existingProtocol ?? ensureChild(entry, 'protocol')
  const ospf = existingOspf ? cloneElement(existingOspf) : emptyElement('ospf')
  for (const tag of ['router-id', 'enable', 'reject-default-route', 'allow-redist-default-route', 'rfc1583', 'timers', 'global-bfd', 'area']) removeChildren(ospf, tag)
  if (editor.ospfRouterId.trim()) setText(ospf, 'router-id', editor.ospfRouterId.trim())
  setBool(ospf, 'enable', editor.ospfEnabled)
  setBool(ospf, 'reject-default-route', editor.ospfRejectDefault)
  setBool(ospf, 'allow-redist-default-route', editor.ospfAllowRedistDefault)
  setBool(ospf, 'rfc1583', editor.ospfRfc1583)
  const timers = emptyElement('timers')
  setText(timers, 'spf-calculation-delay', editor.ospfSpfDelay.trim())
  setText(timers, 'lsa-interval', editor.ospfLsaInterval.trim())
  ospf.children.push(timers)
  if (editor.ospfGlobalBfd.trim()) {
    const globalBfd = emptyElement('global-bfd')
    setText(globalBfd, 'profile', editor.ospfGlobalBfd.trim())
    ospf.children.push(globalBfd)
  }
  if (editor.ospfAreas.length > 0) {
    const areaContainer = emptyElement('area')
    for (const area of editor.ospfAreas) {
      if (!area.name.trim()) continue
      const item = area.original ? cloneElement(area.original) : emptyElement('entry', { name: area.name.trim() })
      item.attributes.name = area.name.trim()
      removeChildren(item, 'type')
      const type = emptyElement('type')
      if (area.type === 'normal') {
        type.children.push(emptyElement('normal'))
      } else {
        const branch = emptyElement(area.type)
        setBool(branch, 'accept-summary', area.acceptSummary)
        if (area.defaultRouteAdvertise) {
          const defaultRoute = emptyElement('default-route')
          const advertise = emptyElement('advertise')
          setText(advertise, 'metric', area.defaultRouteMetric.trim() || '10')
          defaultRoute.children.push(advertise)
          branch.children.push(defaultRoute)
        }
        type.children.push(branch)
      }
      item.children.push(type)
      removeChildren(item, 'interface')
      if (area.interfaces.length > 0) {
        const interfaceContainer = emptyElement('interface')
        for (const row of area.interfaces) {
          if (!row.name.trim()) continue
          const iface = row.original ? cloneElement(row.original) : emptyElement('entry', { name: row.name.trim() })
          iface.attributes.name = row.name.trim()
          setBool(iface, 'enable', row.enable)
          setBool(iface, 'passive', row.passive)
          removeChildren(iface, 'link-type')
          const linkType = emptyElement('link-type')
          linkType.children.push(emptyElement(row.linkType))
          iface.children.push(linkType)
          setText(iface, 'metric', row.metric.trim())
          setText(iface, 'priority', row.priority.trim())
          setText(iface, 'hello-interval', row.helloInterval.trim())
          setText(iface, 'dead-counts', row.deadCounts.trim())
          removeChildren(iface, 'authentication')
          if (row.authentication.trim()) setText(iface, 'authentication', row.authentication.trim())
          removeChildren(iface, 'bfd')
          if (row.bfd.trim()) {
            const bfd = emptyElement('bfd')
            setText(bfd, 'profile', row.bfd.trim())
            iface.children.push(bfd)
          }
          interfaceContainer.children.push(iface)
        }
        item.children.push(interfaceContainer)
      }
      areaContainer.children.push(item)
    }
    ospf.children.push(areaContainer)
  }
  removeChildren(protocol, 'ospf')
  protocol.children.push(ospf)
}

function applyOspfv3State(entry: XmlElement, editor: VrEditorState): void {
  const existingProtocol = childOf(entry, 'protocol')
  const existingOspfv3 = existingProtocol ? childOf(existingProtocol, 'ospfv3') : null
  const changed = editor.ospfv3Enabled || !editor.ospfv3RejectDefault || editor.ospfv3AllowRedistDefault || editor.ospfv3DisableTransitTraffic ||
    Boolean(editor.ospfv3RouterId.trim()) || editor.ospfv3SpfDelay !== '5' || editor.ospfv3LsaInterval !== '5' ||
    Boolean(editor.ospfv3GlobalBfd.trim()) || editor.ospfv3Areas.length > 0
  if (!existingOspfv3 && !changed) return
  const protocol = existingProtocol ?? ensureChild(entry, 'protocol')
  const ospfv3 = existingOspfv3 ? cloneElement(existingOspfv3) : emptyElement('ospfv3')
  for (const tag of ['router-id', 'enable', 'reject-default-route', 'allow-redist-default-route', 'disable-transit-traffic', 'timers', 'global-bfd', 'area']) removeChildren(ospfv3, tag)
  if (editor.ospfv3RouterId.trim()) setText(ospfv3, 'router-id', editor.ospfv3RouterId.trim())
  setBool(ospfv3, 'enable', editor.ospfv3Enabled)
  setBool(ospfv3, 'reject-default-route', editor.ospfv3RejectDefault)
  setBool(ospfv3, 'allow-redist-default-route', editor.ospfv3AllowRedistDefault)
  setBool(ospfv3, 'disable-transit-traffic', editor.ospfv3DisableTransitTraffic)
  const timers = emptyElement('timers')
  setText(timers, 'spf-calculation-delay', editor.ospfv3SpfDelay.trim())
  setText(timers, 'lsa-interval', editor.ospfv3LsaInterval.trim())
  ospfv3.children.push(timers)
  if (editor.ospfv3GlobalBfd.trim()) {
    const globalBfd = emptyElement('global-bfd')
    setText(globalBfd, 'profile', editor.ospfv3GlobalBfd.trim())
    ospfv3.children.push(globalBfd)
  }
  if (editor.ospfv3Areas.length > 0) {
    const areaContainer = emptyElement('area')
    for (const area of editor.ospfv3Areas) {
      if (!area.name.trim()) continue
      const item = area.original ? cloneElement(area.original) : emptyElement('entry', { name: area.name.trim() })
      item.attributes.name = area.name.trim()
      removeChildren(item, 'type')
      const type = emptyElement('type')
      if (area.type === 'normal') {
        type.children.push(emptyElement('normal'))
      } else {
        const branch = emptyElement(area.type)
        setBool(branch, 'accept-summary', area.acceptSummary)
        if (area.defaultRouteAdvertise) {
          const defaultRoute = emptyElement('default-route')
          const advertise = emptyElement('advertise')
          setText(advertise, 'metric', area.defaultRouteMetric.trim() || '10')
          defaultRoute.children.push(advertise)
          branch.children.push(defaultRoute)
        }
        type.children.push(branch)
      }
      item.children.push(type)
      removeChildren(item, 'interface')
      if (area.interfaces.length > 0) {
        const interfaceContainer = emptyElement('interface')
        for (const row of area.interfaces) {
          if (!row.name.trim()) continue
          const iface = row.original ? cloneElement(row.original) : emptyElement('entry', { name: row.name.trim() })
          iface.attributes.name = row.name.trim()
          setBool(iface, 'enable', row.enable)
          setText(iface, 'instance-id', row.instanceId.trim() || '0')
          setBool(iface, 'passive', row.passive)
          removeChildren(iface, 'link-type')
          const linkType = emptyElement('link-type')
          linkType.children.push(emptyElement(row.linkType))
          iface.children.push(linkType)
          setText(iface, 'metric', row.metric.trim())
          setText(iface, 'priority', row.priority.trim())
          setText(iface, 'hello-interval', row.helloInterval.trim())
          setText(iface, 'dead-counts', row.deadCounts.trim())
          removeChildren(iface, 'authentication')
          if (row.authentication.trim()) setText(iface, 'authentication', row.authentication.trim())
          removeChildren(iface, 'bfd')
          if (row.bfd.trim()) {
            const bfd = emptyElement('bfd')
            setText(bfd, 'profile', row.bfd.trim())
            iface.children.push(bfd)
          }
          interfaceContainer.children.push(iface)
        }
        item.children.push(interfaceContainer)
      }
      areaContainer.children.push(item)
    }
    ospfv3.children.push(areaContainer)
  }
  removeChildren(protocol, 'ospfv3')
  protocol.children.push(ospfv3)
}

function applyMulticastState(entry: XmlElement, editor: VrEditorState): void {
  const existing = childOf(entry, 'multicast')
  const changed = editor.multicastEnabled || editor.multicastRouteAgeout !== '210' || editor.multicastSsm.length > 0 ||
    editor.multicastSpt.length > 0 || editor.multicastLocalRpEnabled || editor.multicastExternalRps.length > 0
  if (!existing && !changed) return
  const multicast = existing ? cloneElement(existing) : emptyElement('multicast')
  for (const tag of ['enable', 'route-ageout-time', 'ssm-address-space', 'spt-threshold']) removeChildren(multicast, tag)
  setBool(multicast, 'enable', editor.multicastEnabled)
  setText(multicast, 'route-ageout-time', editor.multicastRouteAgeout.trim())
  if (editor.multicastSsm.length > 0) {
    const container = emptyElement('ssm-address-space')
    for (const row of editor.multicastSsm) {
      if (!row.name.trim()) continue
      const item = emptyElement('entry', { name: row.name.trim() })
      setText(item, 'group-address', row.groupAddress.trim())
      setBool(item, 'included', row.included)
      container.children.push(item)
    }
    multicast.children.push(container)
  }
  if (editor.multicastSpt.length > 0) {
    const container = emptyElement('spt-threshold')
    for (const row of editor.multicastSpt) {
      if (!row.name.trim()) continue
      const item = emptyElement('entry', { name: row.name.trim() })
      setText(item, 'threshold', row.threshold.trim() || '0')
      container.children.push(item)
    }
    multicast.children.push(container)
  }
  removeChildren(multicast, 'interface-group')
  if (editor.multicastInterfaceGroups.length > 0) {
    const groupContainer = emptyElement('interface-group')
    for (const group of editor.multicastInterfaceGroups) {
      if (!group.name.trim()) continue
      const item = group.original ? cloneElement(group.original) : emptyElement('entry', { name: group.name.trim() })
      item.attributes.name = group.name.trim()
      removeChildren(item, 'description')
      if (group.description.trim()) setText(item, 'description', group.description.trim())
      removeChildren(item, 'interface')
      const interfaces = group.interfaces.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
      if (interfaces.length > 0) {
        const container = emptyElement('interface')
        for (const name of interfaces) {
          const member = emptyElement('member')
          member.text = name
          container.children.push(member)
        }
        item.children.push(container)
      }
      const igmp = childOf(item, 'igmp') ? cloneElement(childOf(item, 'igmp')!) : emptyElement('igmp')
      for (const tag of ['enable', 'version', 'query-interval', 'max-query-response-time', 'last-member-query-interval', 'immediate-leave', 'robustness']) removeChildren(igmp, tag)
      setBool(igmp, 'enable', group.igmpEnabled)
      setText(igmp, 'version', group.igmpVersion)
      setText(igmp, 'query-interval', group.queryInterval.trim() || '125')
      setText(igmp, 'max-query-response-time', group.maxQueryResponse.trim() || '10')
      setText(igmp, 'last-member-query-interval', group.lastMemberQuery.trim() || '1')
      setBool(igmp, 'immediate-leave', group.immediateLeave)
      setText(igmp, 'robustness', group.robustness)
      removeChildren(item, 'igmp')
      item.children.push(igmp)
      const pim = childOf(item, 'pim') ? cloneElement(childOf(item, 'pim')!) : emptyElement('pim')
      for (const tag of ['enable', 'assert-interval', 'hello-interval', 'join-prune-interval', 'dr-priority', 'bsr-border']) removeChildren(pim, tag)
      setBool(pim, 'enable', group.pimEnabled)
      setText(pim, 'assert-interval', group.assertInterval.trim() || '177')
      setText(pim, 'hello-interval', group.helloInterval.trim() || '30')
      setText(pim, 'join-prune-interval', group.joinPruneInterval.trim() || '60')
      setText(pim, 'dr-priority', group.drPriority.trim() || '1')
      setBool(pim, 'bsr-border', group.bsrBorder)
      removeChildren(item, 'pim')
      item.children.push(pim)
      const gp = childOf(item, 'group-permission') ? cloneElement(childOf(item, 'group-permission')!) : emptyElement('group-permission')
      removeChildren(gp, 'any-source-multicast')
      removeChildren(gp, 'source-specific-multicast')
      if (group.asmRules.length > 0) {
        const asm = emptyElement('any-source-multicast')
        for (const rule of group.asmRules) {
          if (!rule.name.trim()) continue
          const entry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name.trim() })
          entry.attributes.name = rule.name.trim()
          setText(entry, 'group-address', rule.groupAddress.trim())
          setBool(entry, 'included', rule.included)
          asm.children.push(entry)
        }
        if (asm.children.length > 0) gp.children.push(asm)
      }
      if (group.ssmRules.length > 0) {
        const ssm = emptyElement('source-specific-multicast')
        for (const rule of group.ssmRules) {
          if (!rule.name.trim()) continue
          const entry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name.trim() })
          entry.attributes.name = rule.name.trim()
          setText(entry, 'group-address', rule.groupAddress.trim())
          setText(entry, 'source-address', rule.sourceAddress.trim())
          setBool(entry, 'included', rule.included)
          ssm.children.push(entry)
        }
        if (ssm.children.length > 0) gp.children.push(ssm)
      }
      removeChildren(item, 'group-permission')
      if (gp.children.length > 0) item.children.push(gp)
      groupContainer.children.push(item)
    }
    multicast.children.push(groupContainer)
  }
  const existingRp = childOf(multicast, 'rp')
  const rp = existingRp ? cloneElement(existingRp) : emptyElement('rp')
  removeChildren(rp, 'external-rp')
  const existingLocal = childOf(rp, 'local-rp')
  const local = existingLocal ? cloneElement(existingLocal) : emptyElement('local-rp')
  removeChildren(local, 'static-rp')
  removeChildren(local, 'candidate-rp')
  if (editor.multicastCandidateRpEnabled) {
    const candidate = emptyElement('candidate-rp')
    setText(candidate, 'interface', editor.multicastCandidateRpInterface.trim())
    setText(candidate, 'address', editor.multicastCandidateRpAddress.trim())
    setText(candidate, 'priority', editor.multicastCandidateRpPriority.trim() || '192')
    setText(candidate, 'advertisement-interval', editor.multicastCandidateRpAdvertisement.trim() || '60')
    const groups = editor.multicastCandidateRpGroups.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
    if (groups.length > 0) {
      const container = emptyElement('group-addresses')
      for (const group of groups) {
        const member = emptyElement('member')
        member.text = group
        container.children.push(member)
      }
      candidate.children.push(container)
    }
    local.children.push(candidate)
  }
  if (editor.multicastLocalRpEnabled) {
    const staticRp = emptyElement('static-rp')
    setText(staticRp, 'interface', editor.multicastLocalRpInterface.trim())
    setText(staticRp, 'address', editor.multicastLocalRpAddress.trim())
    setBool(staticRp, 'override', editor.multicastLocalRpOverride)
    const groups = editor.multicastLocalRpGroups.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
    if (groups.length > 0) {
      const container = emptyElement('group-addresses')
      for (const group of groups) {
        const member = emptyElement('member')
        member.text = group
        container.children.push(member)
      }
      staticRp.children.push(container)
    }
    local.children.push(staticRp)
  }
  removeChildren(rp, 'local-rp')
  if (local.children.length > 0) rp.children.push(local)
  if (editor.multicastExternalRps.length > 0) {
    const container = emptyElement('external-rp')
    for (const row of editor.multicastExternalRps) {
      if (!row.name.trim()) continue
      const item = emptyElement('entry', { name: row.name.trim() })
      const groups = row.groups.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
      if (groups.length > 0) {
        const groupContainer = emptyElement('group-addresses')
        for (const group of groups) {
          const member = emptyElement('member')
          member.text = group
          groupContainer.children.push(member)
        }
        item.children.push(groupContainer)
      }
      setBool(item, 'override', row.override)
      container.children.push(item)
    }
    rp.children.push(container)
  }
  removeChildren(multicast, 'rp')
  if (rp.children.length > 0) multicast.children.push(rp)
  removeChildren(entry, 'multicast')
  entry.children.push(multicast)
}

function applyBgpState(entry: XmlElement, editor: VrEditorState): void {
  const existingProtocol = childOf(entry, 'protocol')
  const existingBgp = existingProtocol ? childOf(existingProtocol, 'bgp') : null
  const changed = editor.bgpEnabled || Boolean(editor.bgpRouterId.trim()) || Boolean(editor.bgpLocalAs.trim()) ||
    !editor.bgpRejectDefault || editor.bgpAllowRedistDefault || editor.bgpInstallRoute || editor.bgpEcmpMultiAs ||
    !editor.bgpEnforceFirstAs || Boolean(editor.bgpGlobalBfd.trim()) || editor.bgpPeerGroups.length > 0
  if (!existingBgp && !changed) return
  const protocol = existingProtocol ?? ensureChild(entry, 'protocol')
  const bgp = existingBgp ? cloneElement(existingBgp) : emptyElement('bgp')
  for (const tag of ['enable', 'router-id', 'local-as', 'reject-default-route', 'allow-redist-default-route', 'install-route', 'ecmp-multi-as', 'enforce-first-as', 'global-bfd', 'peer-group', 'redist-rules']) removeChildren(bgp, tag)
  setBool(bgp, 'enable', editor.bgpEnabled)
  if (editor.bgpRouterId.trim()) setText(bgp, 'router-id', editor.bgpRouterId.trim())
  if (editor.bgpLocalAs.trim()) setText(bgp, 'local-as', editor.bgpLocalAs.trim())
  setBool(bgp, 'reject-default-route', editor.bgpRejectDefault)
  setBool(bgp, 'allow-redist-default-route', editor.bgpAllowRedistDefault)
  setBool(bgp, 'install-route', editor.bgpInstallRoute)
  setBool(bgp, 'ecmp-multi-as', editor.bgpEcmpMultiAs)
  setBool(bgp, 'enforce-first-as', editor.bgpEnforceFirstAs)
  if (editor.bgpGlobalBfd.trim()) {
    const globalBfd = emptyElement('global-bfd')
    setText(globalBfd, 'profile', editor.bgpGlobalBfd.trim())
    bgp.children.push(globalBfd)
  }
  if (editor.bgpPeerGroups.length > 0) {
    const groupContainer = emptyElement('peer-group')
    for (const group of editor.bgpPeerGroups) {
      if (!group.name.trim()) continue
      const groupItem = group.original ? cloneElement(group.original) : emptyElement('entry', { name: group.name.trim() })
      groupItem.attributes.name = group.name.trim()
      setBool(groupItem, 'enable', group.enable)
      removeChildren(groupItem, 'type')
      const type = emptyElement('type')
      type.children.push(emptyElement(group.type === 'ibgp' ? 'ibgp' : 'ebgp'))
      groupItem.children.push(type)
      removeChildren(groupItem, 'peer')
      if (group.peers.length > 0) {
        const peerContainer = emptyElement('peer')
        for (const peer of group.peers) {
          if (!peer.name.trim()) continue
          const peerItem = peer.original ? cloneElement(peer.original) : emptyElement('entry', { name: peer.name.trim() })
          peerItem.attributes.name = peer.name.trim()
          setBool(peerItem, 'enable', peer.enable)
          setText(peerItem, 'peer-as', peer.peerAs.trim())
          setText(peerItem, 'address-family-identifier', peer.addressFamily)
          const localAddress = childOf(peerItem, 'local-address') ? cloneElement(childOf(peerItem, 'local-address')!) : emptyElement('local-address')
          setText(localAddress, 'interface', peer.localInterface.trim())
          if (peer.localIp.trim()) setText(localAddress, 'ip', peer.localIp.trim())
          removeChildren(peerItem, 'local-address')
          peerItem.children.push(localAddress)
          const peerAddress = childOf(peerItem, 'peer-address') ? cloneElement(childOf(peerItem, 'peer-address')!) : emptyElement('peer-address')
          removeChildren(peerAddress, 'ip')
          removeChildren(peerAddress, 'fqdn')
          if (peer.peerIp.trim()) setText(peerAddress, 'ip', peer.peerIp.trim())
          removeChildren(peerItem, 'peer-address')
          if (peerAddress.children.length > 0) peerItem.children.push(peerAddress)
          const connection = childOf(peerItem, 'connection-options') ? cloneElement(childOf(peerItem, 'connection-options')!) : emptyElement('connection-options')
          removeChildren(connection, 'authentication')
          if (peer.authentication.trim()) setText(connection, 'authentication', peer.authentication.trim())
          removeChildren(connection, 'multihop')
          setText(connection, 'multihop', peer.multihop.trim() || '0')
          removeChildren(peerItem, 'connection-options')
          if (connection.children.length > 0) peerItem.children.push(connection)
          removeChildren(peerItem, 'bfd')
          if (peer.bfd.trim()) {
            const bfd = emptyElement('bfd')
            setText(bfd, 'profile', peer.bfd.trim())
            peerItem.children.push(bfd)
          }
          peerContainer.children.push(peerItem)
        }
        groupItem.children.push(peerContainer)
      }
      groupContainer.children.push(groupItem)
    }
    bgp.children.push(groupContainer)
  }
  if (editor.bgpRedistRules.length > 0) {
    const container = emptyElement('redist-rules')
    for (const rule of editor.bgpRedistRules) {
      if (!rule.name.trim()) continue
      const item = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name.trim() })
      item.attributes.name = rule.name.trim()
      setText(item, 'address-family-identifier', rule.addressFamily)
      setText(item, 'route-table', rule.routeTable)
      setBool(item, 'enable', rule.enable)
      setText(item, 'set-origin', rule.setOrigin)
      for (const tag of ['set-med', 'set-local-preference', 'set-as-path-limit', 'metric', 'set-community', 'set-extended-community']) removeChildren(item, tag)
      if (rule.setMed.trim()) setText(item, 'set-med', rule.setMed.trim())
      if (rule.setLocalPref.trim()) setText(item, 'set-local-preference', rule.setLocalPref.trim())
      if (rule.setAsPathLimit.trim()) setText(item, 'set-as-path-limit', rule.setAsPathLimit.trim())
      if (rule.metric.trim()) setText(item, 'metric', rule.metric.trim())
      for (const [tag, value] of [['set-community', rule.setCommunity], ['set-extended-community', rule.setExtendedCommunity]] as const) {
        const values = value.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
        if (values.length === 0) continue
        const node = emptyElement(tag)
        for (const memberValue of values) {
          const member = emptyElement('member')
          member.text = memberValue
          node.children.push(member)
        }
        item.children.push(node)
      }
      container.children.push(item)
    }
    bgp.children.push(container)
  }
  const existingPolicy = childOf(bgp, 'policy')
  const policy = existingPolicy ? cloneElement(existingPolicy) : emptyElement('policy')
  removeChildren(policy, 'aggregation')
  if (editor.bgpAggregations.length > 0) {
    const aggregation = emptyElement('aggregation')
    const addresses = emptyElement('address')
    for (const rule of editor.bgpAggregations) {
      if (!rule.name.trim()) continue
      const item = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name.trim() })
      item.attributes.name = rule.name.trim()
      setText(item, 'prefix', rule.prefix.trim())
      setBool(item, 'enable', rule.enable)
      setBool(item, 'summary', rule.summary)
      setBool(item, 'as-set', rule.asSet)
      const attrs = childOf(item, 'aggregate-route-attributes') ? cloneElement(childOf(item, 'aggregate-route-attributes')!) : emptyElement('aggregate-route-attributes')
      for (const tag of ['local-preference', 'med', 'weight', 'nexthop', 'origin', 'as-path-limit']) removeChildren(attrs, tag)
      if (rule.localPreference.trim()) setText(attrs, 'local-preference', rule.localPreference.trim())
      if (rule.med.trim()) setText(attrs, 'med', rule.med.trim())
      if (rule.weight.trim()) setText(attrs, 'weight', rule.weight.trim())
      if (rule.nexthop.trim()) setText(attrs, 'nexthop', rule.nexthop.trim())
      setText(attrs, 'origin', rule.origin)
      if (rule.asPathLimit.trim()) setText(attrs, 'as-path-limit', rule.asPathLimit.trim())
      removeChildren(item, 'aggregate-route-attributes')
      if (attrs.children.length > 0) item.children.push(attrs)
      addresses.children.push(item)
    }
    aggregation.children.push(addresses)
    policy.children.push(aggregation)
  }
  for (const [tag, rules] of [['import', editor.bgpImportRules], ['export', editor.bgpExportRules]] as const) {
    removeChildren(policy, tag)
    if (rules.length === 0) continue
    const container = emptyElement(tag)
    const rulesNode = emptyElement('rules')
    for (const rule of rules) {
      if (!rule.name.trim()) continue
      const item = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name.trim() })
      item.attributes.name = rule.name.trim()
      setBool(item, 'enable', rule.enable)
      removeChildren(item, 'used-by')
      const usedBy = rule.usedBy.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
      if (usedBy.length > 0) {
        const usedByNode = emptyElement('used-by')
        for (const group of usedBy) {
          const member = emptyElement('member')
          member.text = group
          usedByNode.children.push(member)
        }
        item.children.push(usedByNode)
      }
      const match = childOf(item, 'match') ? cloneElement(childOf(item, 'match')!) : emptyElement('match')
      for (const field of ['route-table', 'nexthop', 'med']) removeChildren(match, field)
      setText(match, 'route-table', rule.routeTable)
      const nexthops = rule.nexthops.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)
      if (nexthops.length > 0) {
        const nexthopNode = emptyElement('nexthop')
        for (const hop of nexthops) {
          const member = emptyElement('member')
          member.text = hop
          nexthopNode.children.push(member)
        }
        match.children.push(nexthopNode)
      }
      if (rule.matchMed.trim()) setText(match, 'med', rule.matchMed.trim())
      removeChildren(item, 'match')
      item.children.push(match)
      const actionNode = childOf(item, 'action') ? cloneElement(childOf(item, 'action')!) : emptyElement('action')
      removeChildren(actionNode, 'deny')
      removeChildren(actionNode, 'allow')
      if (rule.action === 'deny') {
        actionNode.children.push(emptyElement('deny'))
      } else {
        const allow = emptyElement('allow')
        const update = emptyElement('update')
        if (rule.localPreference.trim()) setText(update, 'local-preference', rule.localPreference.trim())
        if (rule.med.trim()) setText(update, 'med', rule.med.trim())
        if (rule.weight.trim()) setText(update, 'weight', rule.weight.trim())
        if (update.children.length > 0) allow.children.push(update)
        actionNode.children.push(allow)
      }
      removeChildren(item, 'action')
      item.children.push(actionNode)
      rulesNode.children.push(item)
    }
    container.children.push(rulesNode)
    policy.children.push(container)
  }
  removeChildren(bgp, 'policy')
  if (policy.children.length > 0) bgp.children.push(policy)
  removeChildren(protocol, 'bgp')
  protocol.children.push(bgp)
}

export function applyVrEditor(editor: VrEditorState): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  removeChildren(entry, 'interface')
  if (editor.members.length > 0) {
    const iface = emptyElement('interface')
    for (const member of editor.members) {
      const node = emptyElement('member')
      node.text = member
      iface.children.push(node)
    }
    entry.children.push(iface)
  }
  const originalHasEcmp = Boolean(editor.entry && childOf(editor.entry, 'ecmp'))
  const ecmpChanged = editor.ecmpEnabled || editor.ecmpAlgorithm !== 'ip-modulo' || editor.ecmpMaxPath.trim() !== '2' ||
    editor.ecmpSymmetricReturn || editor.ecmpStrictSourcePath || editor.ecmpHashSrcOnly || editor.ecmpHashUsePort ||
    editor.ecmpHashSeed.trim() !== '0' || editor.ecmpWeights.length > 0
  if (originalHasEcmp || ecmpChanged) {
    const ecmp = emptyElement('ecmp')
    setBool(ecmp, 'enable', editor.ecmpEnabled)
    setText(ecmp, 'max-path', editor.ecmpMaxPath.trim())
    setBool(ecmp, 'symmetric-return', editor.ecmpSymmetricReturn)
    setBool(ecmp, 'strict-source-path', editor.ecmpStrictSourcePath)
    const algorithm = emptyElement('algorithm')
    if (editor.ecmpAlgorithm === 'ip-hash') {
      const hash = emptyElement('ip-hash')
      setBool(hash, 'src-only', editor.ecmpHashSrcOnly)
      setBool(hash, 'use-port', editor.ecmpHashUsePort)
      setText(hash, 'hash-seed', editor.ecmpHashSeed.trim())
      algorithm.children.push(hash)
    } else if (editor.ecmpAlgorithm === 'weighted-round-robin') {
      const weighted = emptyElement('weighted-round-robin')
      if (editor.ecmpWeights.length > 0) {
        const iface = emptyElement('interface')
        for (const row of editor.ecmpWeights) {
          const item = emptyElement('entry', { name: row.iface.trim() })
          setText(item, 'weight', row.weight.trim())
          iface.children.push(item)
        }
        weighted.children.push(iface)
      }
      algorithm.children.push(weighted)
    } else if (editor.ecmpAlgorithm === 'balanced-round-robin') {
      algorithm.children.push(emptyElement('balanced-round-robin'))
    } else {
      algorithm.children.push(emptyElement('ip-modulo'))
    }
    ecmp.children.push(algorithm)
    removeChildren(entry, 'ecmp')
    entry.children.push(ecmp)
  } else {
    removeChildren(entry, 'ecmp')
  }
  const originalHasAdminDists = Boolean(editor.entry && childOf(editor.entry, 'admin-dists'))
  const adminChanged = ADMIN_DIST_FIELDS.some((field) => (editor.adminDists[field.key] ?? field.fallback) !== field.fallback)
  if (originalHasAdminDists || adminChanged) {
    const admin = emptyElement('admin-dists')
    for (const field of ADMIN_DIST_FIELDS) setText(admin, field.key, editor.adminDists[field.key] ?? field.fallback)
    removeChildren(entry, 'admin-dists')
    entry.children.push(admin)
  } else {
    removeChildren(entry, 'admin-dists')
  }
  let routingTable = childOf(entry, 'routing-table')
  if (editor.routes.length > 0) {
    routingTable = routingTable ?? ensureChild(entry, 'routing-table')
  }
  if (routingTable) {
    for (const family of ['ipv4', 'ipv6'] as const) {
      const branchName = family === 'ipv4' ? 'ip' : 'ipv6'
      const routes = editor.routes.filter((route) => route.family === family)
      if (routes.length > 0) {
        const branch = ensureChild(routingTable, branchName)
        removeChildren(branch, 'static-route')
        const staticRoute = emptyElement('static-route')
        for (const route of routes) {
          staticRoute.children.push(buildRouteElement(route, route.name.trim()))
        }
        branch.children.push(staticRoute)
      } else {
        const branch = childOf(routingTable, branchName)
        if (branch) removeChildren(branch, 'static-route')
      }
    }
  }
  applyRedistProfiles(entry, editor)
  applyRipState(entry, editor)
  applyOspfState(entry, editor)
  applyOspfv3State(entry, editor)
  applyMulticastState(entry, editor)
  applyBgpState(entry, editor)
  return entry
}

function validIpv4Cidr(value: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(value.trim())
  if (!match) return false
  const octets = match.slice(1, 5).map(Number)
  const prefix = match[5] === undefined ? 32 : Number(match[5])
  return octets.every((octet) => octet >= 0 && octet <= 255) && prefix >= 0 && prefix <= 32
}

function validIpv4(value: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value.trim())
  return Boolean(match) && match!.slice(1, 5).every((octet) => Number(octet) <= 255)
}

function validIpv6(value: string): boolean {
  try {
    return ipaddr.parse(value.trim()).kind() === 'ipv6'
  } catch {
    return false
  }
}

function validIpv6Cidr(value: string): boolean {
  try {
    const [address, prefix] = ipaddr.parseCIDR(value.trim())
    return address.kind() === 'ipv6' && prefix >= 0 && prefix <= 128
  } catch {
    return false
  }
}

export function VirtualRoutersPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [vrEntries, setVrEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<InterfaceOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<VrEditorState | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [quickFamily, setQuickFamily] = useState<RouteFamily>('ipv4')
  const [quickDestination, setQuickDestination] = useState('')
  const [quickNextHop, setQuickNextHop] = useState('')
  const [quickIface, setQuickIface] = useState('')
  const [pmRouteKey, setPmRouteKey] = useState('')
  const [mcastGroupKey, setMcastGroupKey] = useState('')
  const [quickError, setQuickError] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importError, setImportError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  const nextKey = useCallback((): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, [])
  const selectedMcastGroup = editor ? editor.multicastInterfaceGroups.find((group) => group.key === mcastGroupKey) ?? editor.multicastInterfaceGroups[0] ?? null : null
  const modeLabel = (mode: string): string => (isEnglish ? MODE_LABELS_EN[mode] ?? mode : MODE_LABELS[mode] ?? mode)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [vrResult, ifaceResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: VR_BASE_XPATH })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: IFACE_BASE_XPATH })).catch((ifaceError) => {
            if (isMissingNodeError(ifaceError)) return { raw: '' } as { raw: string }
            throw ifaceError
          })
        ])
        if (cancelled) return
        const vrNode = parseConfigResponse(vrResult.raw, VR_STEPS)
        const ifaceNode = parseConfigResponse(ifaceResult.raw, IFACE_STEPS)
        setVrEntries(
          (vrNode?.children ?? []).filter(
            (child): child is XmlElement =>
              child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        setInterfaces(interfaceEntries(ifaceNode ?? emptyElement('interface')))
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setVrEntries([])
        setInterfaces([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const eligibleInterfaces = useMemo(() => {
    if (!editor) return []
    const eligible = interfaces.filter((item) => isRoutingInterface(item))
    const known = new Set(eligible.map((item) => item.name))
    const extras = editor.members
      .filter((name) => !known.has(name))
      .map((name) => {
        const found = interfaces.find((item) => item.name === name)
        return {
          name,
          kind: 'ethernet' as InterfaceKind,
          kindTitle: found?.kindTitle ?? (isEnglish ? 'Current Interface' : '当前接口'),
          kindTitleEn: found?.kindTitleEn ?? 'Current Interface',
          mode: found?.mode ?? 'units',
          modeLabel: found?.modeLabel ?? (isEnglish ? 'Current member' : '当前成员'),
          modeLabelEn: found?.modeLabelEn ?? 'Current member',
          ipv6Enabled: found?.ipv6Enabled ?? false
        }
      })
    return [...eligible, ...extras]
  }, [editor, interfaces, isEnglish])

  const routingInterfaceNames = useMemo(
    () => interfaces.filter((item) => isRoutingInterface(item)).map((item) => item.name),
    [interfaces]
  )

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...vrEntries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const routes = readRoutes(entry, () => '0')
      return [
        entry.attributes.name ?? '',
        ...readMembers(entry),
        ...routes.map((route) => `${route.name} ${route.destination} ${route.nextHopIp}`)
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    })
  }, [query, vrEntries])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', members: [], routes: [], ecmpEnabled: false, ecmpAlgorithm: 'ip-modulo', ecmpMaxPath: '2', ecmpSymmetricReturn: false, ecmpStrictSourcePath: false, ecmpHashSrcOnly: false, ecmpHashUsePort: false, ecmpHashSeed: '0', ecmpWeights: [], adminDists: defaultAdminDists(), ...defaultRipState(), ...defaultOspfState(), ...defaultOspfv3State(), ...defaultMulticastState(), ...defaultBgpState(), entry: null })
    setDirty(false)
    setFormError('')
    setQuickFamily('ipv4')
    setQuickDestination('')
    setQuickNextHop('')
    setQuickIface('')
    setPmRouteKey('')
    setQuickError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      members: readMembers(entry),
      routes: readRoutes(entry, nextKey),
      ...readEcmpSettings(entry, nextKey),
      adminDists: readAdminDists(entry),
      ...readRipState(entry, nextKey),
      ...readOspfState(entry, nextKey),
      ...readOspfv3State(entry, nextKey),
      ...readMulticastState(entry, nextKey),
      ...readBgpState(entry, nextKey),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
    setQuickFamily('ipv4')
    setQuickDestination('')
    setQuickNextHop('')
    setQuickIface('')
    setPmRouteKey('')
    setQuickError('')
  }

  const copyVr = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      vrEntries.map((item) => item.attributes.name ?? '').filter(Boolean),
      63
    )
    setEditor({
      isNew: true,
      originalName: '',
      name,
      members: readMembers(entry),
      routes: readRoutes(entry, nextKey),
      ...readEcmpSettings(entry, nextKey),
      adminDists: readAdminDists(entry),
      ...readRipState(entry, nextKey),
      ...readOspfState(entry, nextKey),
      ...readOspfv3State(entry, nextKey),
      ...readMulticastState(entry, nextKey),
      ...readBgpState(entry, nextKey),
      entry: null
    })
    setDirty(false)
    setFormError('')
    setQuickFamily('ipv4')
    setQuickDestination('')
    setQuickNextHop('')
    setQuickIface('')
    setPmRouteKey('')
    setQuickError('')
  }

  const updateEditor = (patch: Partial<VrEditorState>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const toggleMember = (name: string, checked: boolean): void => {
    if (!editor) return
    const next = new Set(editor.members)
    if (checked) next.add(name)
    else next.delete(name)
    updateEditor({ members: [...next] })
  }

  const usedRouteNames = (routes: StaticRouteDraft[]): Set<string> =>
    new Set(routes.map((route) => route.name.trim().toLowerCase()).filter(Boolean))

  const generateRouteName = (used: Set<string>): string => {
    let index = 1
    while (used.has(`route-${index}`)) index += 1
    const name = `route-${index}`
    used.add(name)
    return name
  }

  const createRouteDraft = (
    used: Set<string>,
    values: Partial<StaticRouteDraft> & {
      destination: string
      nextHop: NextHopKind
      nextHopIp: string
      family?: RouteFamily
    }
  ): StaticRouteDraft => ({
    key: `route-${nextKey()}`,
    family: values.family === 'ipv6' ? 'ipv6' : 'ipv4',
    name: values.name?.trim() || generateRouteName(used),
    destination: values.destination.trim(),
    nextHop: values.nextHop,
    nextHopIp: values.nextHopIp.trim(),
    iface: values.iface ?? '',
    metric: values.metric ?? '10',
    adminDist: values.adminDist ?? '',
    routeTable: values.routeTable ?? 'unicast',
    pathMonitorEnabled: values.pathMonitorEnabled ?? false,
    pathMonitorFailureCondition: values.pathMonitorFailureCondition ?? 'any',
    pathMonitorHoldTime: values.pathMonitorHoldTime ?? '2',
    monitorDestinations: values.monitorDestinations ?? [],
    original: values.original
  })

  const addRoute = (): void => {
    if (!editor) return
    const used = usedRouteNames(editor.routes)
    updateEditor({
      routes: [
        ...editor.routes,
        createRouteDraft(used, { destination: '', nextHop: 'ip', nextHopIp: '', name: '' })
      ]
    })
  }

  const quickAddRoute = (): void => {
    if (!editor) return
    const destination = quickDestination.trim()
    const nextHopIp = quickNextHop.trim()
    const ipv6 = quickFamily === 'ipv6'
    if (ipv6 ? !validIpv6Cidr(destination) : !validIpv4Cidr(destination)) {
      setQuickError(
        ipv6
          ? isEnglish
            ? 'Enter a valid IPv6 destination network, for example 2001:db8::/32.'
            : '请输入有效的 IPv6 目标网段，例如 2001:db8::/32。'
          : isEnglish
            ? 'Enter a valid destination network, for example 10.0.0.0/24.'
            : '请输入有效的目标网段，例如 10.0.0.0/24。'
      )
      return
    }
    if (ipv6 ? !validIpv6(nextHopIp) : !validIpv4(nextHopIp)) {
      setQuickError(
        ipv6
          ? isEnglish
            ? 'Enter a valid next-hop IPv6 address, for example 2001:db8::1.'
            : '请输入有效的下一跳 IPv6 地址，例如 2001:db8::1。'
          : isEnglish
            ? 'Enter a valid next-hop IPv4 address, for example 192.168.1.1.'
            : '请输入有效的下一跳 IPv4 地址，例如 192.168.1.1。'
      )
      return
    }
    const used = usedRouteNames(editor.routes)
    const route = createRouteDraft(used, {
      family: quickFamily,
      destination,
      nextHop: 'ip',
      nextHopIp,
      iface: quickIface
    })
    updateEditor({ routes: [...editor.routes, route] })
    setQuickDestination('')
    setQuickNextHop('')
    setQuickError('')
  }

  const updateRoute = (key: string, patch: Partial<StaticRouteDraft>): void => {
    if (!editor) return
    updateEditor({
      routes: editor.routes.map((route) => (route.key === key ? { ...route, ...patch } : route))
    })
  }

  const removeRoute = (key: string): void => {
    if (!editor) return
    updateEditor({ routes: editor.routes.filter((route) => route.key !== key) })
  }

  const pmRoute = editor?.routes.find((route) => route.key === pmRouteKey) ?? null

  const updatePmRoute = (patch: Partial<StaticRouteDraft>): void => {
    if (!editor || !pmRoute) return
    updateEditor({ routes: editor.routes.map((route) => (route.key === pmRoute.key ? { ...route, ...patch } : route)) })
  }

  const addPathMonitorDestination = (): void => {
    if (!pmRoute) return
    updatePmRoute({ monitorDestinations: [...pmRoute.monitorDestinations, { key: `monitor-${nextKey()}`, name: '', enable: true, source: '', destination: '', interval: '3', count: '5' }] })
  }

  const updatePathMonitorDestination = (key: string, patch: Partial<MonitorDestinationDraft>): void => {
    if (!pmRoute) return
    updatePmRoute({ monitorDestinations: pmRoute.monitorDestinations.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removePathMonitorDestination = (key: string): void => {
    if (!pmRoute) return
    updatePmRoute({ monitorDestinations: pmRoute.monitorDestinations.filter((row) => row.key !== key) })
  }

  const openImport = (): void => {
    setImportText('')
    setImportError('')
    setImportOpen(true)
  }

  const closeImport = (): void => {
    if (saving) return
    setImportOpen(false)
    setImportError('')
  }

  const applyImport = (): void => {
    if (!editor) return
    const lines = importText.split(/\r?\n/)
    const used = usedRouteNames(editor.routes)
    const added: StaticRouteDraft[] = []
    for (let index = 0; index < lines.length; index += 1) {
      const raw = lines[index].trim()
      if (!raw || raw.startsWith('#')) continue
      const fields = (raw.includes('\t')
        ? raw.split('\t')
        : raw.includes(',')
          ? raw.split(',')
          : raw.split(/\s+/)
      ).map((part) => part.trim())
      const lineNo = index + 1
      if (fields.length < 2 || fields.length > 4) {
        setImportError(isEnglish ? `Line ${lineNo}: expected destination and next hop, optionally interface and route name.` : `第 ${lineNo} 行：格式应为“目标网段, 下一跳[, 出接口][, 路由名称]”。`)
        return
      }
      const [destination, hopRaw, iface = '', explicitName = ''] = fields
      const family: RouteFamily | null = validIpv4Cidr(destination)
        ? 'ipv4'
        : validIpv6Cidr(destination)
          ? 'ipv6'
          : null
      if (!family) {
        setImportError(isEnglish ? `Line ${lineNo}: invalid destination “${destination}”.` : `第 ${lineNo} 行：目标网段“${destination}”无效。`)
        return
      }
      let nextHop: NextHopKind = 'ip'
      let nextHopIp = ''
      const hopLower = hopRaw.toLowerCase()
      if (hopLower === 'discard' || hopLower === 'receive') {
        nextHop = hopLower
      } else if (family === 'ipv6' ? validIpv6(hopRaw) : validIpv4(hopRaw)) {
        nextHopIp = hopRaw
      } else {
        setImportError(
          family === 'ipv6'
            ? isEnglish
              ? `Line ${lineNo}: next hop must be an IPv6 address, discard or receive.`
              : `第 ${lineNo} 行：下一跳必须是 IPv6 地址、discard 或 receive。`
            : isEnglish
              ? `Line ${lineNo}: next hop must be an IPv4 address, discard or receive.`
              : `第 ${lineNo} 行：下一跳必须是 IPv4 地址、discard 或 receive。`
        )
        return
      }
      if (iface && !routingInterfaceNames.includes(iface)) {
        setImportError(isEnglish ? `Line ${lineNo}: interface “${iface}” is not available on this virtual router.` : `第 ${lineNo} 行：出接口“${iface}”不可用。`)
        return
      }
      if (explicitName) {
        if (!/^[A-Za-z0-9._-]+$/.test(explicitName)) {
          setImportError(isEnglish ? `Line ${lineNo}: route name “${explicitName}” contains unsupported characters.` : `第 ${lineNo} 行：路由名称“${explicitName}”包含不支持的字符。`)
          return
        }
        if (used.has(explicitName.toLowerCase())) {
          setImportError(isEnglish ? `Line ${lineNo}: route name “${explicitName}” already exists or is duplicated.` : `第 ${lineNo} 行：路由名称“${explicitName}”已存在或重复。`)
          return
        }
        used.add(explicitName.toLowerCase())
      }
      added.push(
        createRouteDraft(used, {
          family,
          destination,
          nextHop,
          nextHopIp,
          iface,
          name: explicitName
        })
      )
    }
    if (added.length === 0) {
      setImportError(isEnglish ? 'Paste at least one route line first.' : '请先粘贴至少一条路由记录。')
      return
    }
    updateEditor({ routes: [...editor.routes, ...added] })
    setImportOpen(false)
    setImportError('')
    setImportText('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this virtual router will be lost on close.' : '当前虚拟路由器的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const addEcmpWeight = (): void => {
    if (!editor) return
    updateEditor({
      ecmpWeights: [...editor.ecmpWeights, { key: `weight-${nextKey()}`, iface: editor.members[0] ?? '', weight: '100' }]
    })
  }

  const updateEcmpWeight = (key: string, patch: Partial<EcmpWeightDraft>): void => {
    if (!editor) return
    updateEditor({ ecmpWeights: editor.ecmpWeights.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeEcmpWeight = (key: string): void => {
    if (!editor) return
    updateEditor({ ecmpWeights: editor.ecmpWeights.filter((row) => row.key !== key) })
  }

  const addRipInterface = (): void => {
    if (!editor) return
    updateEditor({
      ripInterfaces: [...editor.ripInterfaces, { key: `rip-if-${nextKey()}`, name: '', enable: true, mode: 'normal', advertiseDefault: false, metric: '10', authentication: '', bfd: '' }]
    })
  }

  const updateRipInterface = (key: string, patch: Partial<RipInterfaceDraft>): void => {
    if (!editor) return
    updateEditor({ ripInterfaces: editor.ripInterfaces.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeRipInterface = (key: string): void => {
    if (!editor) return
    updateEditor({ ripInterfaces: editor.ripInterfaces.filter((row) => row.key !== key) })
  }

  const addRipExportRule = (): void => {
    if (!editor) return
    updateEditor({ ripExportRules: [...editor.ripExportRules, { key: `rip-export-${nextKey()}`, name: '', metric: '1' }] })
  }

  const updateRipExportRule = (key: string, patch: Partial<RipExportRuleDraft>): void => {
    if (!editor) return
    updateEditor({ ripExportRules: editor.ripExportRules.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeRipExportRule = (key: string): void => {
    if (!editor) return
    updateEditor({ ripExportRules: editor.ripExportRules.filter((row) => row.key !== key) })
  }

  const addRipRedistProfile = (): void => {
    if (!editor) return
    updateEditor({
      ripRedistProfiles: [...editor.ripRedistProfiles, { key: `rip-redist-${nextKey()}`, name: '', priority: '10', action: 'redist', types: '', interfaces: '', destinations: '', nexthops: '' }]
    })
  }

  const updateRipRedistProfile = (key: string, patch: Partial<RipRedistProfileDraft>): void => {
    if (!editor) return
    updateEditor({ ripRedistProfiles: editor.ripRedistProfiles.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeRipRedistProfile = (key: string): void => {
    if (!editor) return
    updateEditor({ ripRedistProfiles: editor.ripRedistProfiles.filter((row) => row.key !== key) })
  }

  const addOspfArea = (): void => {
    if (!editor) return
    updateEditor({ ospfAreas: [...editor.ospfAreas, { key: `ospf-area-${nextKey()}`, name: '', type: 'normal', acceptSummary: true, defaultRouteAdvertise: false, defaultRouteMetric: '10', interfaces: [] }] })
  }

  const updateOspfArea = (key: string, patch: Partial<OspfAreaDraft>): void => {
    if (!editor) return
    updateEditor({ ospfAreas: editor.ospfAreas.map((area) => (area.key === key ? { ...area, ...patch } : area)) })
  }

  const removeOspfArea = (key: string): void => {
    if (!editor) return
    updateEditor({ ospfAreas: editor.ospfAreas.filter((area) => area.key !== key) })
  }

  const addOspfInterface = (areaKey: string): void => {
    if (!editor) return
    updateEditor({
      ospfAreas: editor.ospfAreas.map((area) => area.key === areaKey
        ? { ...area, interfaces: [...area.interfaces, { key: `ospf-if-${nextKey()}`, name: '', enable: true, passive: false, linkType: 'broadcast', metric: '10', priority: '1', helloInterval: '10', deadCounts: '4', authentication: '', bfd: '' }] }
        : area)
    })
  }

  const updateOspfInterface = (areaKey: string, key: string, patch: Partial<OspfInterfaceDraft>): void => {
    if (!editor) return
    updateEditor({
      ospfAreas: editor.ospfAreas.map((area) => area.key === areaKey
        ? { ...area, interfaces: area.interfaces.map((row) => (row.key === key ? { ...row, ...patch } : row)) }
        : area)
    })
  }

  const removeOspfInterface = (areaKey: string, key: string): void => {
    if (!editor) return
    updateEditor({
      ospfAreas: editor.ospfAreas.map((area) => area.key === areaKey
        ? { ...area, interfaces: area.interfaces.filter((row) => row.key !== key) }
        : area)
    })
  }

  const addOspfv3Area = (): void => {
    if (!editor) return
    updateEditor({ ospfv3Areas: [...editor.ospfv3Areas, { key: `ospfv3-area-${nextKey()}`, name: '', type: 'normal', acceptSummary: true, defaultRouteAdvertise: false, defaultRouteMetric: '10', interfaces: [] }] })
  }

  const updateOspfv3Area = (key: string, patch: Partial<Ospfv3AreaDraft>): void => {
    if (!editor) return
    updateEditor({ ospfv3Areas: editor.ospfv3Areas.map((area) => (area.key === key ? { ...area, ...patch } : area)) })
  }

  const removeOspfv3Area = (key: string): void => {
    if (!editor) return
    updateEditor({ ospfv3Areas: editor.ospfv3Areas.filter((area) => area.key !== key) })
  }

  const addOspfv3Interface = (areaKey: string): void => {
    if (!editor) return
    updateEditor({
      ospfv3Areas: editor.ospfv3Areas.map((area) => area.key === areaKey
        ? { ...area, interfaces: [...area.interfaces, { key: `ospfv3-if-${nextKey()}`, name: '', enable: true, instanceId: '0', passive: false, linkType: 'broadcast', metric: '10', priority: '1', helloInterval: '10', deadCounts: '4', authentication: '', bfd: '' }] }
        : area)
    })
  }

  const updateOspfv3Interface = (areaKey: string, key: string, patch: Partial<Ospfv3InterfaceDraft>): void => {
    if (!editor) return
    updateEditor({
      ospfv3Areas: editor.ospfv3Areas.map((area) => area.key === areaKey
        ? { ...area, interfaces: area.interfaces.map((row) => (row.key === key ? { ...row, ...patch } : row)) }
        : area)
    })
  }

  const removeOspfv3Interface = (areaKey: string, key: string): void => {
    if (!editor) return
    updateEditor({
      ospfv3Areas: editor.ospfv3Areas.map((area) => area.key === areaKey
        ? { ...area, interfaces: area.interfaces.filter((row) => row.key !== key) }
        : area)
    })
  }

  const addMulticastSsm = (): void => {
    if (!editor) return
    updateEditor({ multicastSsm: [...editor.multicastSsm, { key: `mcast-ssm-${nextKey()}`, name: '', groupAddress: '', included: true }] })
  }

  const updateMulticastSsm = (key: string, patch: Partial<MulticastSsmDraft>): void => {
    if (!editor) return
    updateEditor({ multicastSsm: editor.multicastSsm.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeMulticastSsm = (key: string): void => {
    if (!editor) return
    updateEditor({ multicastSsm: editor.multicastSsm.filter((row) => row.key !== key) })
  }

  const addMulticastSpt = (): void => {
    if (!editor) return
    updateEditor({ multicastSpt: [...editor.multicastSpt, { key: `mcast-spt-${nextKey()}`, name: '', threshold: '0' }] })
  }

  const updateMulticastSpt = (key: string, patch: Partial<MulticastSptDraft>): void => {
    if (!editor) return
    updateEditor({ multicastSpt: editor.multicastSpt.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeMulticastSpt = (key: string): void => {
    if (!editor) return
    updateEditor({ multicastSpt: editor.multicastSpt.filter((row) => row.key !== key) })
  }

  const addMulticastExternalRp = (): void => {
    if (!editor) return
    updateEditor({ multicastExternalRps: [...editor.multicastExternalRps, { key: `mcast-ext-${nextKey()}`, name: '', groups: '', override: false }] })
  }

  const updateMulticastExternalRp = (key: string, patch: Partial<MulticastExternalRpDraft>): void => {
    if (!editor) return
    updateEditor({ multicastExternalRps: editor.multicastExternalRps.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeMulticastExternalRp = (key: string): void => {
    if (!editor) return
    updateEditor({ multicastExternalRps: editor.multicastExternalRps.filter((row) => row.key !== key) })
  }

  const addBgpPeerGroup = (): void => {
    if (!editor) return
    updateEditor({ bgpPeerGroups: [...editor.bgpPeerGroups, { key: `bgp-group-${nextKey()}`, name: '', enable: true, type: 'ebgp', peers: [] }] })
  }

  const updateBgpPeerGroup = (key: string, patch: Partial<BgpPeerGroupDraft>): void => {
    if (!editor) return
    updateEditor({ bgpPeerGroups: editor.bgpPeerGroups.map((group) => (group.key === key ? { ...group, ...patch } : group)) })
  }

  const removeBgpPeerGroup = (key: string): void => {
    if (!editor) return
    updateEditor({ bgpPeerGroups: editor.bgpPeerGroups.filter((group) => group.key !== key) })
  }

  const addBgpPeer = (groupKey: string): void => {
    if (!editor) return
    updateEditor({
      bgpPeerGroups: editor.bgpPeerGroups.map((group) => group.key === groupKey
        ? { ...group, peers: [...group.peers, { key: `bgp-peer-${nextKey()}`, name: '', enable: true, peerAs: '', addressFamily: 'ipv4', localInterface: '', localIp: '', peerIp: '', multihop: '0', authentication: '', bfd: '' }] }
        : group)
    })
  }

  const updateBgpPeer = (groupKey: string, key: string, patch: Partial<BgpPeerDraft>): void => {
    if (!editor) return
    updateEditor({
      bgpPeerGroups: editor.bgpPeerGroups.map((group) => group.key === groupKey
        ? { ...group, peers: group.peers.map((peer) => (peer.key === key ? { ...peer, ...patch } : peer)) }
        : group)
    })
  }

  const removeBgpPeer = (groupKey: string, key: string): void => {
    if (!editor) return
    updateEditor({
      bgpPeerGroups: editor.bgpPeerGroups.map((group) => group.key === groupKey
        ? { ...group, peers: group.peers.filter((peer) => peer.key !== key) }
        : group)
    })
  }

  const addBgpRedistRule = (): void => {
    if (!editor) return
    updateEditor({ bgpRedistRules: [...editor.bgpRedistRules, { key: `bgp-redist-${nextKey()}`, name: '', addressFamily: 'ipv4', routeTable: 'unicast', enable: true, setOrigin: 'incomplete', setMed: '', setLocalPref: '', setAsPathLimit: '', setCommunity: '', setExtendedCommunity: '', metric: '' }] })
  }

  const updateBgpRedistRule = (key: string, patch: Partial<BgpRedistRuleDraft>): void => {
    if (!editor) return
    updateEditor({ bgpRedistRules: editor.bgpRedistRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeBgpRedistRule = (key: string): void => {
    if (!editor) return
    updateEditor({ bgpRedistRules: editor.bgpRedistRules.filter((rule) => rule.key !== key) })
  }

  const addBgpAggregation = (): void => {
    if (!editor) return
    updateEditor({ bgpAggregations: [...editor.bgpAggregations, { key: `bgp-agg-${nextKey()}`, name: '', prefix: '', enable: true, summary: false, asSet: false, localPreference: '', med: '', weight: '', nexthop: '', origin: 'incomplete', asPathLimit: '' }] })
  }

  const updateBgpAggregation = (key: string, patch: Partial<BgpAggregationDraft>): void => {
    if (!editor) return
    updateEditor({ bgpAggregations: editor.bgpAggregations.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeBgpAggregation = (key: string): void => {
    if (!editor) return
    updateEditor({ bgpAggregations: editor.bgpAggregations.filter((rule) => rule.key !== key) })
  }

  const addMulticastInterfaceGroup = (): void => {
    if (!editor) return
    updateEditor({ multicastInterfaceGroups: [...editor.multicastInterfaceGroups, { key: `mcast-group-${nextKey()}`, name: '', description: '', interfaces: '', igmpEnabled: true, igmpVersion: '3', queryInterval: '125', maxQueryResponse: '10', lastMemberQuery: '1', immediateLeave: false, robustness: '2', pimEnabled: true, assertInterval: '177', helloInterval: '30', joinPruneInterval: '60', drPriority: '1', bsrBorder: false, asmRules: [], ssmRules: [] }] })
  }

  const updateMulticastInterfaceGroup = (key: string, patch: Partial<MulticastInterfaceGroupDraft>): void => {
    if (!editor) return
    updateEditor({ multicastInterfaceGroups: editor.multicastInterfaceGroups.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const updateSelectedMcastGroup = (patch: Partial<MulticastInterfaceGroupDraft>): void => {
    if (!editor || !selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, patch)
  }

  const addMcastAsmRule = (): void => {
    if (!selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { asmRules: [...selectedMcastGroup.asmRules, { key: `mcast-asm-${nextKey()}`, name: '', groupAddress: '', included: true }] })
  }

  const updateMcastAsmRule = (key: string, patch: Partial<MulticastAsmRuleDraft>): void => {
    if (!selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { asmRules: selectedMcastGroup.asmRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeMcastAsmRule = (key: string): void => {
    if (!selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { asmRules: selectedMcastGroup.asmRules.filter((rule) => rule.key !== key) })
  }

  const addMcastSsmRule = (): void => {
    if (!selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { ssmRules: [...selectedMcastGroup.ssmRules, { key: `mcast-ssm-${nextKey()}`, name: '', groupAddress: '', sourceAddress: '', included: true }] })
  }

  const updateMcastSsmRule = (key: string, patch: Partial<MulticastSsmGroupRuleDraft>): void => {
    if (!selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { ssmRules: selectedMcastGroup.ssmRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeMcastSsmRule = (key: string): void => {
    if (!selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { ssmRules: selectedMcastGroup.ssmRules.filter((rule) => rule.key !== key) })
  }

  const removeMulticastInterfaceGroup = (key: string): void => {
    if (!editor) return
    updateEditor({ multicastInterfaceGroups: editor.multicastInterfaceGroups.filter((row) => row.key !== key) })
  }

  const addBgpImportRule = (): void => {
    if (!editor) return
    updateEditor({ bgpImportRules: [...editor.bgpImportRules, { key: `bgp-import-${nextKey()}`, name: '', enable: true, usedBy: '', routeTable: 'unicast', nexthops: '', matchMed: '', action: 'allow', localPreference: '', med: '', weight: '' }] })
  }

  const updateBgpImportRule = (key: string, patch: Partial<BgpPolicyRuleDraft>): void => {
    if (!editor) return
    updateEditor({ bgpImportRules: editor.bgpImportRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeBgpImportRule = (key: string): void => {
    if (!editor) return
    updateEditor({ bgpImportRules: editor.bgpImportRules.filter((rule) => rule.key !== key) })
  }

  const addBgpExportRule = (): void => {
    if (!editor) return
    updateEditor({ bgpExportRules: [...editor.bgpExportRules, { key: `bgp-export-${nextKey()}`, name: '', enable: true, usedBy: '', routeTable: 'unicast', nexthops: '', matchMed: '', action: 'allow', localPreference: '', med: '', weight: '' }] })
  }

  const updateBgpExportRule = (key: string, patch: Partial<BgpPolicyRuleDraft>): void => {
    if (!editor) return
    updateEditor({ bgpExportRules: editor.bgpExportRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeBgpExportRule = (key: string): void => {
    if (!editor) return
    updateEditor({ bgpExportRules: editor.bgpExportRules.filter((rule) => rule.key !== key) })
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a virtual router name.' : '请输入虚拟路由器名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'Virtual router name must be 1-63 letters, numbers, dots, underscores or hyphens.' : '虚拟路由器名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && vrEntries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A virtual router with this name already exists.' : '已存在同名虚拟路由器。')
      return
    }
    const routeNames = new Set<string>()
    for (const route of editor.routes) {
      const routeName = route.name.trim()
      if (!routeName) {
        setFormError(isEnglish ? 'Every static route needs a name.' : '每条静态路由都需要填写名称。')
        return
      }
      if (!/^[A-Za-z0-9._-]+$/.test(routeName)) {
        setFormError(isEnglish ? `Static route name “${routeName}” may only contain letters, numbers, dots, underscores and hyphens.` : `静态路由名称“${routeName}”只能包含字母、数字、点、下划线和短横线。`)
        return
      }
      if (routeNames.has(routeName)) {
        setFormError(isEnglish ? `Duplicate static route name “${routeName}”.` : `静态路由名称“${routeName}”重复。`)
        return
      }
      routeNames.add(routeName)
      if (route.family === 'ipv6') {
        if (!validIpv6Cidr(route.destination)) {
          setFormError(isEnglish ? `Static route “${routeName}” needs a valid destination IPv6/prefix.` : `静态路由“${routeName}”的目标网段必须是有效的 IPv6/前缀。`)
          return
        }
        if (route.nextHop === 'ip' && !validIpv6(route.nextHopIp)) {
          setFormError(isEnglish ? `Static route “${routeName}” needs a valid next-hop IPv6 address.` : `静态路由“${routeName}”的下一跳必须是有效的 IPv6 地址。`)
          return
        }
      } else {
        if (!validIpv4Cidr(route.destination)) {
          setFormError(isEnglish ? `Static route “${routeName}” needs a valid destination IPv4/prefix.` : `静态路由“${routeName}”的目标网段必须是有效的 IPv4/掩码。`)
          return
        }
        if (route.nextHop === 'ip' && !validIpv4(route.nextHopIp)) {
          setFormError(isEnglish ? `Static route “${routeName}” needs a valid next-hop IPv4 address.` : `静态路由“${routeName}”的下一跳必须是有效的 IPv4 地址。`)
          return
        }
      }
      if (route.metric.trim()) {
        const metric = Number(route.metric)
        if (!Number.isInteger(metric) || metric < 1 || metric > 65535) {
          setFormError(isEnglish ? `Static route “${routeName}” metric must be between 1 and 65535.` : `静态路由“${routeName}”的度量值必须是 1–65535 的整数。`)
          return
        }
      }
      if (route.adminDist.trim()) {
        const distance = Number(route.adminDist)
        if (!Number.isInteger(distance) || distance < 10 || distance > 240) {
          setFormError(isEnglish ? `Static route “${routeName}” administrative distance must be between 10 and 240.` : `静态路由“${routeName}”的管理距离必须是 10–240 的整数。`)
          return
        }
      }
      if (route.iface && !routingInterfaceNames.includes(route.iface)) {
        setFormError(isEnglish ? `Static route “${routeName}” references an unavailable interface.` : `静态路由“${routeName}”引用了不可用的接口。`)
        return
      }
      if (route.family === 'ipv6' && route.iface) {
        const iface = interfaces.find((item) => item.name === route.iface)
        if (iface && !iface.ipv6Enabled) {
          setFormError(
            isEnglish
              ? `Static route “${routeName}” uses interface “${route.iface}”, which does not have IPv6 enabled.`
              : `静态路由“${routeName}”引用的接口“${route.iface}”未启用 IPv6。`
          )
          return
        }
      }
      const pathMonitorError = validateRoutePathMonitor(route, isEnglish)
      if (pathMonitorError) {
        setFormError(pathMonitorError)
        return
      }
    }
    if (!/^\d+$/.test(editor.ecmpMaxPath.trim()) || Number(editor.ecmpMaxPath) < 2 || Number(editor.ecmpMaxPath) > 4) {
      setFormError(isEnglish ? 'ECMP maximum paths must be a whole number from 2 to 4.' : 'ECMP 最大路径数必须是 2–4 之间的整数。')
      return
    }
    if (editor.ecmpAlgorithm === 'ip-hash' && (!/^\d+$/.test(editor.ecmpHashSeed.trim()) || Number(editor.ecmpHashSeed) > 4294967295)) {
      setFormError(isEnglish ? 'ECMP hash seed must be a whole number from 0 to 4294967295.' : 'ECMP 哈希种子必须是 0–4294967295 之间的整数。')
      return
    }
    if (editor.ecmpAlgorithm === 'weighted-round-robin') {
      const weightInterfaces = new Set<string>()
      for (const row of editor.ecmpWeights) {
        const iface = row.iface.trim()
        if (!iface) {
          setFormError(isEnglish ? 'Select an interface for each weighted round-robin entry.' : '请为每条加权轮询条目选择接口。')
          return
        }
        if (!editor.members.includes(iface)) {
          setFormError(isEnglish ? `Weighted round-robin interface “${iface}” must be a member of this virtual router.` : `加权轮询接口“${iface}”必须是此虚拟路由器的成员接口。`)
          return
        }
        if (weightInterfaces.has(iface)) {
          setFormError(isEnglish ? 'Weighted round-robin interfaces must be unique.' : '加权轮询接口不能重复。')
          return
        }
        weightInterfaces.add(iface)
        if (!/^\d+$/.test(row.weight.trim()) || Number(row.weight) < 1 || Number(row.weight) > 255) {
          setFormError(isEnglish ? 'Weighted round-robin weight must be a whole number from 1 to 255.' : '加权轮询接口权重必须是 1–255 之间的整数。')
          return
        }
      }
    }
    for (const field of ADMIN_DIST_FIELDS) {
      const value = (editor.adminDists[field.key] ?? field.fallback).trim()
      if (!/^\d+$/.test(value) || Number(value) < 10 || Number(value) > 240) {
        setFormError(isEnglish ? `${field.labelEn} administrative distance must be a whole number from 10 to 240.` : `管理距离“${field.label}”必须是 10–240 之间的整数。`)
        return
      }
    }
    if (!editor.isNew && editor.entry) {
      const original = readEcmpSettings(editor.entry, () => 'original')
      const changed = editor.ecmpEnabled !== original.ecmpEnabled ||
        (editor.ecmpEnabled && editor.ecmpMaxPath.trim() !== original.ecmpMaxPath)
      if (changed) {
        const proceed = await confirm({
          title: isEnglish ? 'ECMP Configuration Change' : 'ECMP 配置变更',
          message: isEnglish
            ? 'Enabling or disabling ECMP, or changing the maximum paths, requires a virtual router restart and may affect existing sessions. Continue?'
            : '启用/禁用 ECMP 或修改最大路径数需要重启虚拟路由器，现有会话可能受影响。是否继续？',
          confirmLabel: isEnglish ? 'Continue' : '继续'
        })
        if (!proceed) return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyVrEditor(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: VR_BASE_XPATH, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${VR_BASE_XPATH}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Virtual router “${name}” created (not yet committed).` : `已创建虚拟路由器“${name}”（尚未提交）。`
          : isEnglish ? `Virtual router “${name}” saved (not yet committed).` : `已保存虚拟路由器“${name}”（尚未提交）。`,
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

  const removeVr = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete virtual router' : '删除虚拟路由器',
      message: isEnglish ? `Delete virtual router “${name}”?` : `确定删除虚拟路由器“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Interfaces, static routes and routing protocols assigned to it will be affected.']
        : ['删除会写入防火墙候选配置，提交后生效。', '该虚拟路由器关联的接口、静态路由与路由协议都会随之移除。'],
      confirmLabel: isEnglish ? 'Delete Virtual Router' : '删除虚拟路由器',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${VR_BASE_XPATH}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `Virtual router “${name}” deleted (not yet committed).` : `已删除虚拟路由器“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page vr-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > Virtual Routers' : '网络 > 虚拟路由器'}
        title={isEnglish ? 'Virtual Routers' : '虚拟路由器'}
        description={isEnglish ? 'Assign routing interfaces and manage IPv4/IPv6 static routes, ECMP load balancing and administrative distances graphically.' : '以图形化方式为虚拟路由器选择路由接口，并管理 IPv4/IPv6 静态路由、ECMP 负载均衡与管理距离；修改写入候选配置，提交后生效。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：虚拟路由器编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load virtual routers: ' : '虚拟路由器读取失败：'}
          {error}
          <button type="button" className="text-link vr-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel vr-panel">
        <div className="panel-toolbar vr-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search virtual routers, interfaces or static routes...' : '搜索虚拟路由器、接口或静态路由...'}
          />
          <div className="toolbar-meta vr-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} virtual routers` : `共 ${filteredEntries.length} 个虚拟路由器`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Virtual Router' : '添加虚拟路由器'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Router size={26} />}
            title={query ? (isEnglish ? 'No matching virtual routers' : '没有匹配的虚拟路由器') : (isEnglish ? 'No virtual routers yet' : '还没有虚拟路由器')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish ? 'Select routing interfaces and add static routes without entering raw XML.' : '选择路由接口并添加静态路由即可，无需输入原始 XML 或路径。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Virtual Router' : '添加虚拟路由器'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table vr-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Virtual Router' : '名称'}</th>
                  <th>{isEnglish ? 'Interfaces' : '接口成员'}</th>
                  <th>{isEnglish ? 'Static Routes' : '静态路由'}</th>
                  <th>{isEnglish ? 'Protocols' : '路由协议'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const members = readMembers(entry)
                  const routes = readRoutes(entry, () => '0')
                  const protocols = readProtocols(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="vr-name-cell">
                          <span className="vr-name-icon"><Router size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        {members.length > 0 ? (
                          <div className="vr-member-chips">
                            {members.slice(0, 4).map((member) => <code key={member}>{member}</code>)}
                            {members.length > 4 ? <span>+{members.length - 4}</span> : null}
                          </div>
                        ) : (
                          <span className="muted">{isEnglish ? 'No interfaces' : '未绑定接口'}</span>
                        )}
                      </td>
                      <td>
                        {routes.length > 0 ? (
                          <div className="vr-route-summary">
                            {routes.slice(0, 2).map((route) => (
                              <span key={route.name || route.key}>
                                <strong>{route.destination || '—'}</strong>
                                {route.nextHop === 'ip' ? ` → ${route.nextHopIp || '—'}` : ` → ${route.nextHop}`}
                              </span>
                            ))}
                            {routes.length > 2 ? <small>+{routes.length - 2}</small> : null}
                          </div>
                        ) : (
                          <span className="muted">{isEnglish ? 'No static routes' : '未配置'}</span>
                        )}
                      </td>
                      <td>
                        {protocols.length > 0 ? (
                          <div className="vr-protocol-badges">
                            {protocols.map((protocol) => <Badge key={protocol} tone="violet">{protocol}</Badge>)}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyVr(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeVr(entry)} disabled={offline || loading}>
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
              ? isEnglish ? 'Add Virtual Router' : '添加虚拟路由器'
              : isEnglish ? `Edit “${editor.name}”` : `编辑虚拟路由器“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={1120}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="vr-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Virtual Router' : '保存虚拟路由器'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="vr-editor">
            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本设置'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Virtual Router Name' : '虚拟路由器名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 63 characters. The default router is usually named default.' : '支持字母、数字、点、下划线和短横线，最多 63 个字符；默认路由器通常命名为 default。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={63}
                  placeholder={isEnglish ? 'for example default' : '例如 default'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Routing Interfaces' : '路由接口成员'}</h3>
                  <p>
                    {isEnglish
                      ? `Select Layer3-capable interfaces assigned to this virtual router. Selected ${editor.members.length}.`
                      : `勾选加入此虚拟路由器的三层接口（Layer3、VLAN、回环、隧道等）；已选 ${editor.members.length} 个。`}
                  </p>
                </div>
              </div>
              {eligibleInterfaces.length === 0 ? (
                <div className="vr-empty-note">
                  {interfaces.length === 0
                    ? isEnglish ? 'No interfaces are configured on this device. Create a Layer3 interface first.' : '当前设备尚未配置接口。请先在「网络 > 接口」创建 Layer3 接口。'
                    : isEnglish ? 'No routing-capable interfaces are available. Only Layer3 interfaces can join a virtual router.' : '当前没有可用于路由的接口；只有 Layer3 类型接口可以加入虚拟路由器。'}
                </div>
              ) : (
                <div className="vr-member-grid">
                  {eligibleInterfaces.map((item) => (
                    <Checkbox
                      key={item.name}
                      checked={editor.members.includes(item.name)}
                      onChange={(event) => toggleMember(item.name, event.target.checked)}
                      label={`${item.name} · ${modeLabel(item.mode)}`}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>ECMP</h3>
                  <p>{isEnglish ? 'Enable equal-cost multipath and choose how traffic is distributed across equal paths.' : '启用等价多路径，并选择流量在等价路径间的分发方式。'}</p>
                </div>
              </div>
              <div className="vr-ecmp-checks">
                <Checkbox checked={editor.ecmpEnabled} label={isEnglish ? 'Enable ECMP' : '启用 ECMP'} onChange={(event) => updateEditor({ ecmpEnabled: event.target.checked })} />
                <Checkbox checked={editor.ecmpSymmetricReturn} label={isEnglish ? 'Symmetric Return' : '对称返回'} onChange={(event) => updateEditor({ ecmpSymmetricReturn: event.target.checked })} />
                <Checkbox checked={editor.ecmpStrictSourcePath} label={isEnglish ? 'Strict Source Path' : '严格源路径'} onChange={(event) => updateEditor({ ecmpStrictSourcePath: event.target.checked })} />
              </div>
              <div className="vr-ecmp-grid">
                <Field label={isEnglish ? 'Maximum Paths' : '最大路径数'} hint={isEnglish ? '2–4 paths.' : '范围 2–4 条路径。'}>
                  <SelectInput value={editor.ecmpMaxPath} aria-label={isEnglish ? 'ECMP maximum paths' : 'ECMP 最大路径数'} onChange={(event) => updateEditor({ ecmpMaxPath: event.target.value })}>
                    <option value="2">2</option>
                    <option value="3">3</option>
                    <option value="4">4</option>
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Load Balancing Method' : '负载均衡算法'}>
                  <SelectInput value={editor.ecmpAlgorithm} aria-label={isEnglish ? 'ECMP algorithm' : 'ECMP 算法'} onChange={(event) => updateEditor({ ecmpAlgorithm: event.target.value as EcmpAlgorithm })}>
                    {ECMP_ALGORITHMS.map((item) => <option key={item.id} value={item.id}>{isEnglish ? item.labelEn : item.label}</option>)}
                  </SelectInput>
                </Field>
              </div>
              {editor.ecmpAlgorithm === 'ip-hash' ? (
                <>
                  <div className="vr-ecmp-checks">
                    <Checkbox checked={editor.ecmpHashSrcOnly} label={isEnglish ? 'Use Source Address Only' : '仅使用源地址'} onChange={(event) => updateEditor({ ecmpHashSrcOnly: event.target.checked })} />
                    <Checkbox checked={editor.ecmpHashUsePort} label={isEnglish ? 'Use Source/Destination Ports' : '使用源/目的端口'} onChange={(event) => updateEditor({ ecmpHashUsePort: event.target.checked })} />
                  </div>
                  <Field label={isEnglish ? 'Hash Seed' : '哈希种子'} hint={isEnglish ? '0–4294967295.' : '范围 0–4294967295。'}>
                    <TextInput value={editor.ecmpHashSeed} spellCheck={false} aria-label={isEnglish ? 'ECMP hash seed' : 'ECMP 哈希种子'} placeholder="0" onChange={(event) => updateEditor({ ecmpHashSeed: event.target.value })} />
                  </Field>
                </>
              ) : null}
              {editor.ecmpAlgorithm === 'weighted-round-robin' ? (
                <>
                  <div className="vr-weight-head">
                    <span>{isEnglish ? 'Interface Weights' : '接口权重'}</span>
                    <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addEcmpWeight} disabled={editor.members.length === 0}>
                      {isEnglish ? 'Add Interface Weight' : '添加接口权重'}
                    </Button>
                  </div>
                  {editor.members.length === 0 ? (
                    <div className="vr-empty-note">{isEnglish ? 'Select routing interfaces above before configuring weighted round robin.' : '请先在上方选择路由接口成员，再配置加权轮询。'}</div>
                  ) : editor.ecmpWeights.length === 0 ? (
                    <div className="vr-empty-note">{isEnglish ? 'No interface weights. Default weight 100 is used for member interfaces.' : '尚未设置接口权重；成员接口默认权重为 100。'}</div>
                  ) : (
                    <table className="vr-weight-table">
                      <thead>
                        <tr><th>{isEnglish ? 'Interface' : '接口'}</th><th>{isEnglish ? 'Weight' : '权重'}</th><th /></tr>
                      </thead>
                      <tbody>
                        {editor.ecmpWeights.map((row, index) => (
                          <tr key={row.key}>
                            <td>
                              <SelectInput value={row.iface} aria-label={isEnglish ? `Weight interface ${index + 1}` : `权重接口 ${index + 1}`} onChange={(event) => updateEcmpWeight(row.key, { iface: event.target.value })}>
                                <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                                {[...new Set([...editor.members, row.iface].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                              </SelectInput>
                            </td>
                            <td>
                              <TextInput value={row.weight} spellCheck={false} aria-label={isEnglish ? `Weight value ${index + 1}` : `权重值 ${index + 1}`} placeholder="100" onChange={(event) => updateEcmpWeight(row.key, { weight: event.target.value })} />
                            </td>
                            <td>
                              <IconButton label={isEnglish ? 'Remove interface weight' : '移除接口权重'} tone="danger" onClick={() => removeEcmpWeight(row.key)}><Trash2 size={14} /></IconButton>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </>
              ) : null}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Administrative Distances' : '管理距离'}</h3>
                  <p>{isEnglish ? 'Administrative distance for each route source; values 10–240.' : '各类路由来源的管理距离，范围 10–240。'}</p>
                </div>
              </div>
              <div className="vr-admin-grid">
                {ADMIN_DIST_FIELDS.map((field) => (
                  <Field key={field.key} label={isEnglish ? field.labelEn : field.label}>
                    <TextInput
                      value={editor.adminDists[field.key] ?? field.fallback}
                      spellCheck={false}
                      aria-label={isEnglish ? `Administrative distance ${field.labelEn}` : `管理距离 ${field.label}`}
                      onChange={(event) => updateEditor({ adminDists: { ...editor.adminDists, [field.key]: event.target.value } })}
                    />
                  </Field>
                ))}
              </div>
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Redistribution Profiles' : '重分发配置文件'}</h3>
                  <p>{isEnglish ? 'Define route redistribution filters and actions. These profiles can be referenced by RIP export rules.' : '定义路由重分发过滤条件与动作；这些配置文件可供 RIP 导出规则引用。'}</p>
                </div>
                <div className="vr-route-section-actions">
                  <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addRipRedistProfile}>{isEnglish ? 'Add Redistribution Profile' : '添加重分发配置文件'}</Button>
                </div>
              </div>
              {editor.ripRedistProfiles.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No redistribution profiles configured.' : '尚未配置重分发配置文件。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Priority' : '优先级'}</th><th>{isEnglish ? 'Action' : '动作'}</th><th>{isEnglish ? 'Source Types' : '源类型'}</th><th>{isEnglish ? 'Interfaces' : '接口'}</th><th>{isEnglish ? 'Destinations' : '目标'}</th><th>{isEnglish ? 'Next Hops' : '下一跳'}</th><th /></tr></thead>
                  <tbody>
                    {editor.ripRedistProfiles.map((row, index) => (
                      <tr key={row.key}>
                        <td><TextInput value={row.name} spellCheck={false} aria-label={isEnglish ? `Redistribution profile name ${index + 1}` : `重分发配置文件名称 ${index + 1}`} onChange={(event) => updateRipRedistProfile(row.key, { name: event.target.value })} /></td>
                        <td><TextInput value={row.priority} spellCheck={false} aria-label={isEnglish ? `Redistribution priority ${index + 1}` : `重分发优先级 ${index + 1}`} onChange={(event) => updateRipRedistProfile(row.key, { priority: event.target.value })} /></td>
                        <td><SelectInput value={row.action} aria-label={isEnglish ? `Redistribution action ${index + 1}` : `重分发动作 ${index + 1}`} onChange={(event) => updateRipRedistProfile(row.key, { action: event.target.value === 'no-redist' ? 'no-redist' : 'redist' })}>
                          <option value="redist">{isEnglish ? 'Redistribute' : '重分发'}</option>
                          <option value="no-redist">{isEnglish ? 'Do Not Redistribute' : '不重分发'}</option>
                        </SelectInput></td>
                        <td><TextInput value={row.types} spellCheck={false} aria-label={isEnglish ? `Redistribution source types ${index + 1}` : `重分发源类型 ${index + 1}`} placeholder="static, connected" onChange={(event) => updateRipRedistProfile(row.key, { types: event.target.value })} /></td>
                        <td><TextInput value={row.interfaces} spellCheck={false} aria-label={isEnglish ? `Redistribution interfaces ${index + 1}` : `重分发接口 ${index + 1}`} onChange={(event) => updateRipRedistProfile(row.key, { interfaces: event.target.value })} /></td>
                        <td><TextInput value={row.destinations} spellCheck={false} aria-label={isEnglish ? `Redistribution destinations ${index + 1}` : `重分发目标 ${index + 1}`} placeholder="10.0.0.0/8" onChange={(event) => updateRipRedistProfile(row.key, { destinations: event.target.value })} /></td>
                        <td><TextInput value={row.nexthops} spellCheck={false} aria-label={isEnglish ? `Redistribution next hops ${index + 1}` : `重分发下一跳 ${index + 1}`} onChange={(event) => updateRipRedistProfile(row.key, { nexthops: event.target.value })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove redistribution profile' : '移除重分发配置文件'} tone="danger" onClick={() => removeRipRedistProfile(row.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>RIP</h3>
                  <p>{isEnglish ? 'Configure RIP global behavior, timers, interfaces and export rules. Existing RIP authentication profiles are preserved.' : '配置 RIP 全局行为、定时器、接口与导出规则；已有 RIP 认证配置文件会保留。'}</p>
                </div>
              </div>
              <div className="vr-ecmp-checks">
                <Checkbox checked={editor.ripEnabled} label={isEnglish ? 'Enable RIP' : '启用 RIP'} onChange={(event) => updateEditor({ ripEnabled: event.target.checked })} />
                <Checkbox checked={editor.ripRejectDefault} label={isEnglish ? 'Reject Default Route' : '拒绝默认路由'} onChange={(event) => updateEditor({ ripRejectDefault: event.target.checked })} />
                <Checkbox checked={editor.ripAllowRedistDefault} label={isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'} onChange={(event) => updateEditor({ ripAllowRedistDefault: event.target.checked })} />
              </div>
              <div className="vr-admin-grid">
                <Field label={isEnglish ? 'Global BFD Profile' : '全局 BFD 配置文件'} hint={isEnglish ? 'Optional BFD profile reference.' : '可选：BFD 配置文件引用。'}>
                  <TextInput value={editor.ripGlobalBfd} spellCheck={false} aria-label={isEnglish ? 'RIP global BFD profile' : 'RIP 全局 BFD 配置文件'} onChange={(event) => updateEditor({ ripGlobalBfd: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Interval Seconds' : '间隔秒数'}>
                  <TextInput value={editor.ripInterval} spellCheck={false} aria-label={isEnglish ? 'RIP interval seconds' : 'RIP 间隔秒数'} onChange={(event) => updateEditor({ ripInterval: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Update Intervals' : '更新间隔数'}>
                  <TextInput value={editor.ripUpdate} spellCheck={false} aria-label={isEnglish ? 'RIP update intervals' : 'RIP 更新间隔数'} onChange={(event) => updateEditor({ ripUpdate: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Expire Intervals' : '过期间隔数'}>
                  <TextInput value={editor.ripExpire} spellCheck={false} aria-label={isEnglish ? 'RIP expire intervals' : 'RIP 过期间隔数'} onChange={(event) => updateEditor({ ripExpire: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Delete Intervals' : '删除间隔数'}>
                  <TextInput value={editor.ripDelete} spellCheck={false} aria-label={isEnglish ? 'RIP delete intervals' : 'RIP 删除间隔数'} onChange={(event) => updateEditor({ ripDelete: event.target.value })} />
                </Field>
              </div>
              <div className="vr-weight-head">
                <span>{isEnglish ? 'RIP Interfaces' : 'RIP 接口'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addRipInterface}>{isEnglish ? 'Add RIP Interface' : '添加 RIP 接口'}</Button>
              </div>
              {editor.ripInterfaces.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No RIP interfaces configured.' : '尚未配置 RIP 接口。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead>
                    <tr><th>{isEnglish ? 'Interface' : '接口'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Mode' : '模式'}</th><th>{isEnglish ? 'Advertise Default' : '发布默认路由'}</th><th>{isEnglish ? 'Metric' : '度量值'}</th><th>{isEnglish ? 'Auth Profile' : '认证配置文件'}</th><th>BFD</th><th /></tr>
                  </thead>
                  <tbody>
                    {editor.ripInterfaces.map((row, index) => (
                      <tr key={row.key}>
                        <td><SelectInput value={row.name} aria-label={isEnglish ? `RIP interface ${index + 1}` : `RIP 接口 ${index + 1}`} onChange={(event) => updateRipInterface(row.key, { name: event.target.value })}>
                          <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                          {[...new Set([...routingInterfaceNames, row.name].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                        </SelectInput></td>
                        <td><Checkbox checked={row.enable} label="" onChange={(event) => updateRipInterface(row.key, { enable: event.target.checked })} /></td>
                        <td><SelectInput value={row.mode} aria-label={isEnglish ? `RIP mode ${index + 1}` : `RIP 模式 ${index + 1}`} onChange={(event) => updateRipInterface(row.key, { mode: event.target.value as RipInterfaceDraft['mode'] })}>
                          <option value="normal">{isEnglish ? 'Normal' : '正常'}</option>
                          <option value="passive">{isEnglish ? 'Passive' : '被动'}</option>
                          <option value="send-only">{isEnglish ? 'Send Only' : '仅发送'}</option>
                        </SelectInput></td>
                        <td><Checkbox checked={row.advertiseDefault} label="" onChange={(event) => updateRipInterface(row.key, { advertiseDefault: event.target.checked })} /></td>
                        <td><TextInput value={row.metric} disabled={!row.advertiseDefault} spellCheck={false} aria-label={isEnglish ? `RIP metric ${index + 1}` : `RIP 度量值 ${index + 1}`} onChange={(event) => updateRipInterface(row.key, { metric: event.target.value })} /></td>
                        <td><TextInput value={row.authentication} spellCheck={false} aria-label={isEnglish ? `RIP auth profile ${index + 1}` : `RIP 认证配置文件 ${index + 1}`} onChange={(event) => updateRipInterface(row.key, { authentication: event.target.value })} /></td>
                        <td><TextInput value={row.bfd} spellCheck={false} aria-label={isEnglish ? `RIP BFD profile ${index + 1}` : `RIP BFD 配置文件 ${index + 1}`} onChange={(event) => updateRipInterface(row.key, { bfd: event.target.value })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove RIP interface' : '移除 RIP 接口'} tone="danger" onClick={() => removeRipInterface(row.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="vr-weight-head">
                <span>{isEnglish ? 'RIP Export Rules' : 'RIP 导出规则'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addRipExportRule}>{isEnglish ? 'Add Export Rule' : '添加导出规则'}</Button>
              </div>
              {editor.ripRedistProfiles.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'Add a redistribution profile before creating RIP export rules.' : '请先添加重分发配置文件，再创建 RIP 导出规则。'}</div>
              ) : editor.ripExportRules.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No RIP export rules configured.' : '尚未配置 RIP 导出规则。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead><tr><th>{isEnglish ? 'Redistribution Profile' : '重分发配置文件'}</th><th>{isEnglish ? 'Metric' : '度量值'}</th><th /></tr></thead>
                  <tbody>
                    {editor.ripExportRules.map((row, index) => (
                      <tr key={row.key}>
                        <td><SelectInput value={row.name} aria-label={isEnglish ? `RIP export rule ${index + 1}` : `RIP 导出规则 ${index + 1}`} onChange={(event) => updateRipExportRule(row.key, { name: event.target.value })}>
                          <option value="">{isEnglish ? 'Select a profile...' : '请选择配置文件...'}</option>
                          {[...new Set([...editor.ripRedistProfiles.map((profile) => profile.name), row.name].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                        </SelectInput></td>
                        <td><TextInput value={row.metric} spellCheck={false} aria-label={isEnglish ? `RIP export metric ${index + 1}` : `RIP 导出度量值 ${index + 1}`} onChange={(event) => updateRipExportRule(row.key, { metric: event.target.value })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove RIP export rule' : '移除 RIP 导出规则'} tone="danger" onClick={() => removeRipExportRule(row.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>OSPF</h3>
                  <p>{isEnglish ? 'Configure OSPF global behavior, timers, areas and area interfaces. Unmodeled OSPF nodes are preserved.' : '配置 OSPF 全局行为、定时器、区域与区域接口；未建模的 OSPF 节点会保留。'}</p>
                </div>
                <div className="vr-route-section-actions">
                  <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addOspfArea}>{isEnglish ? 'Add OSPF Area' : '添加 OSPF 区域'}</Button>
                </div>
              </div>
              <div className="vr-ecmp-checks">
                <Checkbox checked={editor.ospfEnabled} label={isEnglish ? 'Enable OSPF' : '启用 OSPF'} onChange={(event) => updateEditor({ ospfEnabled: event.target.checked })} />
                <Checkbox checked={editor.ospfRejectDefault} label={isEnglish ? 'Reject Default Route' : '拒绝默认路由'} onChange={(event) => updateEditor({ ospfRejectDefault: event.target.checked })} />
                <Checkbox checked={editor.ospfAllowRedistDefault} label={isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'} onChange={(event) => updateEditor({ ospfAllowRedistDefault: event.target.checked })} />
                <Checkbox checked={editor.ospfRfc1583} label={isEnglish ? 'RFC 1583 Compatibility' : 'RFC 1583 兼容'} onChange={(event) => updateEditor({ ospfRfc1583: event.target.checked })} />
              </div>
              <div className="vr-admin-grid">
                <Field label={isEnglish ? 'Router ID' : '路由器 ID'} hint={isEnglish ? 'IPv4 address; optional.' : 'IPv4 地址；可选。'}>
                  <TextInput value={editor.ospfRouterId} spellCheck={false} aria-label={isEnglish ? 'OSPF router ID' : 'OSPF 路由器 ID'} onChange={(event) => updateEditor({ ospfRouterId: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'SPF Calculation Delay' : 'SPF 计算延迟'} hint={isEnglish ? '0.05–10 seconds.' : '0.05–10 秒。'}>
                  <TextInput value={editor.ospfSpfDelay} spellCheck={false} aria-label={isEnglish ? 'OSPF SPF delay' : 'OSPF SPF 延迟'} onChange={(event) => updateEditor({ ospfSpfDelay: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'LSA Interval' : 'LSA 间隔'} hint={isEnglish ? '1–10 seconds.' : '1–10 秒。'}>
                  <TextInput value={editor.ospfLsaInterval} spellCheck={false} aria-label={isEnglish ? 'OSPF LSA interval' : 'OSPF LSA 间隔'} onChange={(event) => updateEditor({ ospfLsaInterval: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Global BFD Profile' : '全局 BFD 配置文件'}>
                  <TextInput value={editor.ospfGlobalBfd} spellCheck={false} aria-label={isEnglish ? 'OSPF global BFD profile' : 'OSPF 全局 BFD 配置文件'} onChange={(event) => updateEditor({ ospfGlobalBfd: event.target.value })} />
                </Field>
              </div>
              {editor.ospfAreas.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No OSPF areas configured.' : '尚未配置 OSPF 区域。'}</div>
              ) : editor.ospfAreas.map((area, areaIndex) => (
                <div className="vr-ospf-area" key={area.key}>
                  <div className="vr-ospf-area-head">
                    <Field label={isEnglish ? 'Area ID' : '区域 ID'}>
                      <TextInput value={area.name} spellCheck={false} placeholder="0.0.0.0" aria-label={isEnglish ? `OSPF area ID ${areaIndex + 1}` : `OSPF 区域 ID ${areaIndex + 1}`} onChange={(event) => updateOspfArea(area.key, { name: event.target.value })} />
                    </Field>
                    <Field label={isEnglish ? 'Area Type' : '区域类型'}>
                      <SelectInput value={area.type} aria-label={isEnglish ? `OSPF area type ${areaIndex + 1}` : `OSPF 区域类型 ${areaIndex + 1}`} onChange={(event) => updateOspfArea(area.key, { type: event.target.value as OspfAreaDraft['type'] })}>
                        <option value="normal">{isEnglish ? 'Normal' : '正常'}</option>
                        <option value="stub">Stub</option>
                        <option value="nssa">NSSA</option>
                      </SelectInput>
                    </Field>
                    {area.type !== 'normal' ? (
                      <>
                        <Field label="">
                          <Checkbox checked={area.acceptSummary} label={isEnglish ? 'Accept Summary' : '接受摘要'} onChange={(event) => updateOspfArea(area.key, { acceptSummary: event.target.checked })} />
                        </Field>
                        <Field label="">
                          <Checkbox checked={area.defaultRouteAdvertise} label={isEnglish ? 'Advertise Default Route' : '发布默认路由'} onChange={(event) => updateOspfArea(area.key, { defaultRouteAdvertise: event.target.checked })} />
                        </Field>
                        {area.defaultRouteAdvertise ? (
                          <Field label={isEnglish ? 'Default Route Metric' : '默认路由度量值'}>
                            <TextInput value={area.defaultRouteMetric} spellCheck={false} aria-label={isEnglish ? `OSPF default-route metric ${areaIndex + 1}` : `OSPF 默认路由度量值 ${areaIndex + 1}`} onChange={(event) => updateOspfArea(area.key, { defaultRouteMetric: event.target.value })} />
                          </Field>
                        ) : null}
                      </>
                    ) : null}
                    <div className="vr-ospf-area-actions">
                      <IconButton label={isEnglish ? 'Remove OSPF area' : '移除 OSPF 区域'} tone="danger" onClick={() => removeOspfArea(area.key)}><Trash2 size={14} /></IconButton>
                    </div>
                  </div>
                  <div className="vr-weight-head">
                    <span>{isEnglish ? 'Area Interfaces' : '区域接口'}</span>
                    <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={() => addOspfInterface(area.key)}>{isEnglish ? 'Add OSPF Interface' : '添加 OSPF 接口'}</Button>
                  </div>
                  {area.interfaces.length === 0 ? (
                    <div className="vr-empty-note">{isEnglish ? 'No interfaces in this area.' : '此区域尚未配置接口。'}</div>
                  ) : (
                    <table className="vr-weight-table">
                      <thead><tr><th>{isEnglish ? 'Interface' : '接口'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Passive' : '被动'}</th><th>{isEnglish ? 'Link Type' : '链路类型'}</th><th>{isEnglish ? 'Metric' : '度量值'}</th><th>{isEnglish ? 'Priority' : '优先级'}</th><th>Hello</th><th>{isEnglish ? 'Dead Counts' : '失效计数'}</th><th>{isEnglish ? 'Auth Profile' : '认证配置文件'}</th><th>BFD</th><th /></tr></thead>
                      <tbody>
                        {area.interfaces.map((row, rowIndex) => (
                          <tr key={row.key}>
                            <td><SelectInput value={row.name} aria-label={isEnglish ? `OSPF area ${areaIndex + 1} interface ${rowIndex + 1}` : `OSPF 区域 ${areaIndex + 1} 接口 ${rowIndex + 1}`} onChange={(event) => updateOspfInterface(area.key, row.key, { name: event.target.value })}>
                              <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                              {[...new Set([...routingInterfaceNames, row.name].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                            </SelectInput></td>
                            <td><Checkbox checked={row.enable} label="" onChange={(event) => updateOspfInterface(area.key, row.key, { enable: event.target.checked })} /></td>
                            <td><Checkbox checked={row.passive} label="" onChange={(event) => updateOspfInterface(area.key, row.key, { passive: event.target.checked })} /></td>
                            <td><SelectInput value={row.linkType} aria-label={isEnglish ? `OSPF area ${areaIndex + 1} link type ${rowIndex + 1}` : `OSPF 区域 ${areaIndex + 1} 链路类型 ${rowIndex + 1}`} onChange={(event) => updateOspfInterface(area.key, row.key, { linkType: event.target.value as OspfInterfaceDraft['linkType'] })}>
                              <option value="broadcast">Broadcast</option>
                              <option value="p2p">P2P</option>
                              <option value="p2mp">P2MP</option>
                            </SelectInput></td>
                            <td><TextInput value={row.metric} spellCheck={false} aria-label={isEnglish ? `OSPF area ${areaIndex + 1} metric ${rowIndex + 1}` : `OSPF 区域 ${areaIndex + 1} 度量值 ${rowIndex + 1}`} onChange={(event) => updateOspfInterface(area.key, row.key, { metric: event.target.value })} /></td>
                            <td><TextInput value={row.priority} spellCheck={false} aria-label={isEnglish ? `OSPF area ${areaIndex + 1} priority ${rowIndex + 1}` : `OSPF 区域 ${areaIndex + 1} 优先级 ${rowIndex + 1}`} onChange={(event) => updateOspfInterface(area.key, row.key, { priority: event.target.value })} /></td>
                            <td><TextInput value={row.helloInterval} spellCheck={false} aria-label={isEnglish ? `OSPF area ${areaIndex + 1} hello ${rowIndex + 1}` : `OSPF 区域 ${areaIndex + 1} Hello 间隔 ${rowIndex + 1}`} onChange={(event) => updateOspfInterface(area.key, row.key, { helloInterval: event.target.value })} /></td>
                            <td><TextInput value={row.deadCounts} spellCheck={false} aria-label={isEnglish ? `OSPF area ${areaIndex + 1} dead counts ${rowIndex + 1}` : `OSPF 区域 ${areaIndex + 1} 失效计数 ${rowIndex + 1}`} onChange={(event) => updateOspfInterface(area.key, row.key, { deadCounts: event.target.value })} /></td>
                            <td><TextInput value={row.authentication} spellCheck={false} aria-label={isEnglish ? `OSPF area ${areaIndex + 1} auth profile ${rowIndex + 1}` : `OSPF 区域 ${areaIndex + 1} 认证配置文件 ${rowIndex + 1}`} onChange={(event) => updateOspfInterface(area.key, row.key, { authentication: event.target.value })} /></td>
                            <td><TextInput value={row.bfd} spellCheck={false} aria-label={isEnglish ? `OSPF area ${areaIndex + 1} BFD profile ${rowIndex + 1}` : `OSPF 区域 ${areaIndex + 1} BFD 配置文件 ${rowIndex + 1}`} onChange={(event) => updateOspfInterface(area.key, row.key, { bfd: event.target.value })} /></td>
                            <td><IconButton label={isEnglish ? 'Remove OSPF interface' : '移除 OSPF 接口'} tone="danger" onClick={() => removeOspfInterface(area.key, row.key)}><Trash2 size={14} /></IconButton></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>OSPFv3</h3>
                  <p>{isEnglish ? 'Configure OSPFv3 global behavior, timers, areas and area interfaces. Unmodeled OSPFv3 nodes are preserved.' : '配置 OSPFv3 全局行为、定时器、区域与区域接口；未建模的 OSPFv3 节点会保留。'}</p>
                </div>
                <div className="vr-route-section-actions">
                  <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addOspfv3Area}>{isEnglish ? 'Add OSPFv3 Area' : '添加 OSPFv3 区域'}</Button>
                </div>
              </div>
              <div className="vr-ecmp-checks">
                <Checkbox checked={editor.ospfv3Enabled} label={isEnglish ? 'Enable OSPFv3' : '启用 OSPFv3'} onChange={(event) => updateEditor({ ospfv3Enabled: event.target.checked })} />
                <Checkbox checked={editor.ospfv3RejectDefault} label={isEnglish ? 'Reject Default Route' : '拒绝默认路由'} onChange={(event) => updateEditor({ ospfv3RejectDefault: event.target.checked })} />
                <Checkbox checked={editor.ospfv3AllowRedistDefault} label={isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'} onChange={(event) => updateEditor({ ospfv3AllowRedistDefault: event.target.checked })} />
                <Checkbox checked={editor.ospfv3DisableTransitTraffic} label={isEnglish ? 'Disable Transit Traffic' : '禁用中转流量'} onChange={(event) => updateEditor({ ospfv3DisableTransitTraffic: event.target.checked })} />
              </div>
              <div className="vr-admin-grid">
                <Field label={isEnglish ? 'Router ID' : '路由器 ID'} hint={isEnglish ? 'IPv4 address; optional.' : 'IPv4 地址；可选。'}>
                  <TextInput value={editor.ospfv3RouterId} spellCheck={false} aria-label={isEnglish ? 'OSPFv3 router ID' : 'OSPFv3 路由器 ID'} onChange={(event) => updateEditor({ ospfv3RouterId: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'SPF Calculation Delay' : 'SPF 计算延迟'} hint={isEnglish ? '0.05–10 seconds.' : '0.05–10 秒。'}>
                  <TextInput value={editor.ospfv3SpfDelay} spellCheck={false} aria-label={isEnglish ? 'OSPFv3 SPF delay' : 'OSPFv3 SPF 延迟'} onChange={(event) => updateEditor({ ospfv3SpfDelay: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'LSA Interval' : 'LSA 间隔'} hint={isEnglish ? '1–10 seconds.' : '1–10 秒。'}>
                  <TextInput value={editor.ospfv3LsaInterval} spellCheck={false} aria-label={isEnglish ? 'OSPFv3 LSA interval' : 'OSPFv3 LSA 间隔'} onChange={(event) => updateEditor({ ospfv3LsaInterval: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Global BFD Profile' : '全局 BFD 配置文件'}>
                  <TextInput value={editor.ospfv3GlobalBfd} spellCheck={false} aria-label={isEnglish ? 'OSPFv3 global BFD profile' : 'OSPFv3 全局 BFD 配置文件'} onChange={(event) => updateEditor({ ospfv3GlobalBfd: event.target.value })} />
                </Field>
              </div>
              {editor.ospfv3Areas.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No OSPFv3 areas configured.' : '尚未配置 OSPFv3 区域。'}</div>
              ) : editor.ospfv3Areas.map((area, areaIndex) => (
                <div className="vr-ospfv3-area" key={area.key}>
                  <div className="vr-ospfv3-area-head">
                    <Field label={isEnglish ? 'Area ID' : '区域 ID'}>
                      <TextInput value={area.name} spellCheck={false} placeholder="0.0.0.0" aria-label={isEnglish ? `OSPFv3 area ID ${areaIndex + 1}` : `OSPFv3 区域 ID ${areaIndex + 1}`} onChange={(event) => updateOspfv3Area(area.key, { name: event.target.value })} />
                    </Field>
                    <Field label={isEnglish ? 'Area Type' : '区域类型'}>
                      <SelectInput value={area.type} aria-label={isEnglish ? `OSPFv3 area type ${areaIndex + 1}` : `OSPFv3 区域类型 ${areaIndex + 1}`} onChange={(event) => updateOspfv3Area(area.key, { type: event.target.value as Ospfv3AreaDraft['type'] })}>
                        <option value="normal">{isEnglish ? 'Normal' : '正常'}</option>
                        <option value="stub">Stub</option>
                        <option value="nssa">NSSA</option>
                      </SelectInput>
                    </Field>
                    {area.type !== 'normal' ? (
                      <>
                        <Field label="">
                          <Checkbox checked={area.acceptSummary} label={isEnglish ? 'Accept Summary' : '接受摘要'} onChange={(event) => updateOspfv3Area(area.key, { acceptSummary: event.target.checked })} />
                        </Field>
                        <Field label="">
                          <Checkbox checked={area.defaultRouteAdvertise} label={isEnglish ? 'Advertise Default Route' : '发布默认路由'} onChange={(event) => updateOspfv3Area(area.key, { defaultRouteAdvertise: event.target.checked })} />
                        </Field>
                        {area.defaultRouteAdvertise ? (
                          <Field label={isEnglish ? 'Default Route Metric' : '默认路由度量值'}>
                            <TextInput value={area.defaultRouteMetric} spellCheck={false} aria-label={isEnglish ? `OSPFv3 default-route metric ${areaIndex + 1}` : `OSPFv3 默认路由度量值 ${areaIndex + 1}`} onChange={(event) => updateOspfv3Area(area.key, { defaultRouteMetric: event.target.value })} />
                          </Field>
                        ) : null}
                      </>
                    ) : null}
                    <div className="vr-ospfv3-area-actions">
                      <IconButton label={isEnglish ? 'Remove OSPFv3 area' : '移除 OSPFv3 区域'} tone="danger" onClick={() => removeOspfv3Area(area.key)}><Trash2 size={14} /></IconButton>
                    </div>
                  </div>
                  <div className="vr-weight-head">
                    <span>{isEnglish ? 'Area Interfaces' : '区域接口'}</span>
                    <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={() => addOspfv3Interface(area.key)}>{isEnglish ? 'Add OSPFv3 Interface' : '添加 OSPFv3 接口'}</Button>
                  </div>
                  {area.interfaces.length === 0 ? (
                    <div className="vr-empty-note">{isEnglish ? 'No interfaces in this area.' : '此区域尚未配置接口。'}</div>
                  ) : (
                    <table className="vr-weight-table">
                      <thead><tr><th>{isEnglish ? 'Interface' : '接口'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Instance ID' : '实例 ID'}</th><th>{isEnglish ? 'Passive' : '被动'}</th><th>{isEnglish ? 'Link Type' : '链路类型'}</th><th>{isEnglish ? 'Metric' : '度量值'}</th><th>{isEnglish ? 'Priority' : '优先级'}</th><th>Hello</th><th>{isEnglish ? 'Dead Counts' : '失效计数'}</th><th>{isEnglish ? 'Auth Profile' : '认证配置文件'}</th><th>BFD</th><th /></tr></thead>
                      <tbody>
                        {area.interfaces.map((row, rowIndex) => (
                          <tr key={row.key}>
                            <td><SelectInput value={row.name} aria-label={isEnglish ? `OSPFv3 area ${areaIndex + 1} interface ${rowIndex + 1}` : `OSPFv3 区域 ${areaIndex + 1} 接口 ${rowIndex + 1}`} onChange={(event) => updateOspfv3Interface(area.key, row.key, { name: event.target.value })}>
                              <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                              {[...new Set([...routingInterfaceNames, row.name].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                            </SelectInput></td>
                            <td><Checkbox checked={row.enable} label="" onChange={(event) => updateOspfv3Interface(area.key, row.key, { enable: event.target.checked })} /></td>
                            <td><TextInput value={row.instanceId} spellCheck={false} aria-label={isEnglish ? `OSPFv3 area ${areaIndex + 1} instance ID ${rowIndex + 1}` : `OSPFv3 区域 ${areaIndex + 1} 实例 ID ${rowIndex + 1}`} onChange={(event) => updateOspfv3Interface(area.key, row.key, { instanceId: event.target.value })} /></td>
                            <td><Checkbox checked={row.passive} label="" onChange={(event) => updateOspfv3Interface(area.key, row.key, { passive: event.target.checked })} /></td>
                            <td><SelectInput value={row.linkType} aria-label={isEnglish ? `OSPFv3 area ${areaIndex + 1} link type ${rowIndex + 1}` : `OSPFv3 区域 ${areaIndex + 1} 链路类型 ${rowIndex + 1}`} onChange={(event) => updateOspfv3Interface(area.key, row.key, { linkType: event.target.value as Ospfv3InterfaceDraft['linkType'] })}>
                              <option value="broadcast">Broadcast</option>
                              <option value="p2p">P2P</option>
                              <option value="p2mp">P2MP</option>
                            </SelectInput></td>
                            <td><TextInput value={row.metric} spellCheck={false} aria-label={isEnglish ? `OSPFv3 area ${areaIndex + 1} metric ${rowIndex + 1}` : `OSPFv3 区域 ${areaIndex + 1} 度量值 ${rowIndex + 1}`} onChange={(event) => updateOspfv3Interface(area.key, row.key, { metric: event.target.value })} /></td>
                            <td><TextInput value={row.priority} spellCheck={false} aria-label={isEnglish ? `OSPFv3 area ${areaIndex + 1} priority ${rowIndex + 1}` : `OSPFv3 区域 ${areaIndex + 1} 优先级 ${rowIndex + 1}`} onChange={(event) => updateOspfv3Interface(area.key, row.key, { priority: event.target.value })} /></td>
                            <td><TextInput value={row.helloInterval} spellCheck={false} aria-label={isEnglish ? `OSPFv3 area ${areaIndex + 1} hello ${rowIndex + 1}` : `OSPFv3 区域 ${areaIndex + 1} Hello 间隔 ${rowIndex + 1}`} onChange={(event) => updateOspfv3Interface(area.key, row.key, { helloInterval: event.target.value })} /></td>
                            <td><TextInput value={row.deadCounts} spellCheck={false} aria-label={isEnglish ? `OSPFv3 area ${areaIndex + 1} dead counts ${rowIndex + 1}` : `OSPFv3 区域 ${areaIndex + 1} 失效计数 ${rowIndex + 1}`} onChange={(event) => updateOspfv3Interface(area.key, row.key, { deadCounts: event.target.value })} /></td>
                            <td><TextInput value={row.authentication} spellCheck={false} aria-label={isEnglish ? `OSPFv3 area ${areaIndex + 1} auth profile ${rowIndex + 1}` : `OSPFv3 区域 ${areaIndex + 1} 认证配置文件 ${rowIndex + 1}`} onChange={(event) => updateOspfv3Interface(area.key, row.key, { authentication: event.target.value })} /></td>
                            <td><TextInput value={row.bfd} spellCheck={false} aria-label={isEnglish ? `OSPFv3 area ${areaIndex + 1} BFD profile ${rowIndex + 1}` : `OSPFv3 区域 ${areaIndex + 1} BFD 配置文件 ${rowIndex + 1}`} onChange={(event) => updateOspfv3Interface(area.key, row.key, { bfd: event.target.value })} /></td>
                            <td><IconButton label={isEnglish ? 'Remove OSPFv3 interface' : '移除 OSPFv3 接口'} tone="danger" onClick={() => removeOspfv3Interface(area.key, row.key)}><Trash2 size={14} /></IconButton></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Multicast' : '组播'}</h3>
                  <p>{isEnglish ? 'Configure multicast global behavior, SSM address space, SPT thresholds and rendezvous points. Interface groups and candidate RP settings are preserved.' : '配置组播全局行为、SSM 地址空间、SPT 阈值与汇聚点；接口组和候选 RP 设置会保留。'}</p>
                </div>
              </div>
              <div className="vr-ecmp-checks">
                <Checkbox checked={editor.multicastEnabled} label={isEnglish ? 'Enable Multicast' : '启用组播'} onChange={(event) => updateEditor({ multicastEnabled: event.target.checked })} />
              </div>
              <div className="vr-admin-grid">
                <Field label={isEnglish ? 'Route Ageout Time' : '路由老化时间'} hint={isEnglish ? '210–7200 seconds.' : '210–7200 秒。'}>
                  <TextInput value={editor.multicastRouteAgeout} spellCheck={false} aria-label={isEnglish ? 'Multicast route ageout time' : '组播路由老化时间'} onChange={(event) => updateEditor({ multicastRouteAgeout: event.target.value })} />
                </Field>
              </div>
              <div className="vr-weight-head">
                <span>{isEnglish ? 'SSM Address Space' : 'SSM 地址空间'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addMulticastSsm}>{isEnglish ? 'Add SSM Rule' : '添加 SSM 规则'}</Button>
              </div>
              {editor.multicastSsm.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No SSM rules configured.' : '尚未配置 SSM 规则。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Group Address' : '组地址'}</th><th>{isEnglish ? 'Included' : '包含'}</th><th /></tr></thead>
                  <tbody>
                    {editor.multicastSsm.map((row, index) => (
                      <tr key={row.key}>
                        <td><TextInput value={row.name} spellCheck={false} aria-label={isEnglish ? `Multicast SSM name ${index + 1}` : `组播 SSM 名称 ${index + 1}`} onChange={(event) => updateMulticastSsm(row.key, { name: event.target.value })} /></td>
                        <td><TextInput value={row.groupAddress} spellCheck={false} placeholder="232.0.0.0/8" aria-label={isEnglish ? `Multicast SSM group ${index + 1}` : `组播 SSM 组地址 ${index + 1}`} onChange={(event) => updateMulticastSsm(row.key, { groupAddress: event.target.value })} /></td>
                        <td><Checkbox checked={row.included} label="" onChange={(event) => updateMulticastSsm(row.key, { included: event.target.checked })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove SSM rule' : '移除 SSM 规则'} tone="danger" onClick={() => removeMulticastSsm(row.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="vr-weight-head">
                <span>{isEnglish ? 'SPT Thresholds' : 'SPT 阈值'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addMulticastSpt}>{isEnglish ? 'Add SPT Threshold' : '添加 SPT 阈值'}</Button>
              </div>
              {editor.multicastSpt.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No SPT thresholds configured.' : '尚未配置 SPT 阈值。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead><tr><th>{isEnglish ? 'Group' : '组'}</th><th>{isEnglish ? 'Threshold' : '阈值'}</th><th /></tr></thead>
                  <tbody>
                    {editor.multicastSpt.map((row, index) => (
                      <tr key={row.key}>
                        <td><TextInput value={row.name} spellCheck={false} placeholder="232.0.0.0/8" aria-label={isEnglish ? `Multicast SPT group ${index + 1}` : `组播 SPT 组 ${index + 1}`} onChange={(event) => updateMulticastSpt(row.key, { name: event.target.value })} /></td>
                        <td><TextInput value={row.threshold} spellCheck={false} aria-label={isEnglish ? `Multicast SPT threshold ${index + 1}` : `组播 SPT 阈值 ${index + 1}`} onChange={(event) => updateMulticastSpt(row.key, { threshold: event.target.value })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove SPT threshold' : '移除 SPT 阈值'} tone="danger" onClick={() => removeMulticastSpt(row.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="vr-weight-head">
                <span>{isEnglish ? 'Local Rendezvous Point' : '本地汇聚点'}</span>
              </div>
              <div className="vr-ecmp-checks">
                <Checkbox checked={editor.multicastLocalRpEnabled} label={isEnglish ? 'Enable Local RP' : '启用本地 RP'} onChange={(event) => updateEditor({ multicastLocalRpEnabled: event.target.checked })} />
              </div>
              {editor.multicastLocalRpEnabled ? (
                <div className="vr-admin-grid">
                  <Field label={isEnglish ? 'RP Interface' : 'RP 接口'}>
                    <SelectInput value={editor.multicastLocalRpInterface} aria-label={isEnglish ? 'Multicast local RP interface' : '组播本地 RP 接口'} onChange={(event) => updateEditor({ multicastLocalRpInterface: event.target.value })}>
                      <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                      {routingInterfaceNames.map((name) => <option key={name} value={name}>{name}</option>)}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'RP Address' : 'RP 地址'} hint={isEnglish ? 'Interface address with prefix length.' : '带前缀长度的接口地址。'}>
                    <TextInput value={editor.multicastLocalRpAddress} spellCheck={false} placeholder="198.51.100.1/24" aria-label={isEnglish ? 'Multicast local RP address' : '组播本地 RP 地址'} onChange={(event) => updateEditor({ multicastLocalRpAddress: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Group Addresses' : '组地址'} hint={isEnglish ? 'Comma-separated group prefixes.' : '逗号分隔的组前缀。'}>
                    <TextInput value={editor.multicastLocalRpGroups} spellCheck={false} placeholder="239.0.0.0/8" aria-label={isEnglish ? 'Multicast local RP groups' : '组播本地 RP 组地址'} onChange={(event) => updateEditor({ multicastLocalRpGroups: event.target.value })} />
                  </Field>
                  <Field label="">
                    <Checkbox checked={editor.multicastLocalRpOverride} label={isEnglish ? 'Override Learned RP' : '覆盖已学习 RP'} onChange={(event) => updateEditor({ multicastLocalRpOverride: event.target.checked })} />
                  </Field>
                </div>
              ) : null}
              <div className="vr-weight-head">
                <span>{isEnglish ? 'Candidate Rendezvous Point' : '候选汇聚点'}</span>
              </div>
              <div className="vr-ecmp-checks">
                <Checkbox checked={editor.multicastCandidateRpEnabled} label={isEnglish ? 'Enable Candidate RP' : '启用候选 RP'} onChange={(event) => updateEditor({ multicastCandidateRpEnabled: event.target.checked })} />
              </div>
              {editor.multicastCandidateRpEnabled ? (
                <div className="vr-admin-grid">
                  <Field label={isEnglish ? 'RP Interface' : 'RP 接口'}>
                    <SelectInput value={editor.multicastCandidateRpInterface} aria-label={isEnglish ? 'Multicast candidate RP interface' : '组播候选 RP 接口'} onChange={(event) => updateEditor({ multicastCandidateRpInterface: event.target.value })}>
                      <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                      {routingInterfaceNames.map((name) => <option key={name} value={name}>{name}</option>)}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'RP Address' : 'RP 地址'} hint={isEnglish ? 'Interface address with prefix length.' : '带前缀长度的接口地址。'}>
                    <TextInput value={editor.multicastCandidateRpAddress} spellCheck={false} placeholder="198.51.100.1/24" aria-label={isEnglish ? 'Multicast candidate RP address' : '组播候选 RP 地址'} onChange={(event) => updateEditor({ multicastCandidateRpAddress: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Priority' : '优先级'} hint={isEnglish ? '0–255.' : '0–255。'}>
                    <TextInput value={editor.multicastCandidateRpPriority} spellCheck={false} aria-label={isEnglish ? 'Multicast candidate RP priority' : '组播候选 RP 优先级'} onChange={(event) => updateEditor({ multicastCandidateRpPriority: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Advertisement Interval' : '通告间隔'} hint={isEnglish ? '1–26214 seconds.' : '1–26214 秒。'}>
                    <TextInput value={editor.multicastCandidateRpAdvertisement} spellCheck={false} aria-label={isEnglish ? 'Multicast candidate RP advertisement interval' : '组播候选 RP 通告间隔'} onChange={(event) => updateEditor({ multicastCandidateRpAdvertisement: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Group Addresses' : '组地址'} hint={isEnglish ? 'Comma-separated group prefixes.' : '逗号分隔的组前缀。'}>
                    <TextInput value={editor.multicastCandidateRpGroups} spellCheck={false} placeholder="239.2.0.0/16" aria-label={isEnglish ? 'Multicast candidate RP groups' : '组播候选 RP 组地址'} onChange={(event) => updateEditor({ multicastCandidateRpGroups: event.target.value })} />
                  </Field>
                </div>
              ) : null}
              <div className="vr-weight-head">
                <span>{isEnglish ? 'External Rendezvous Points' : '外部汇聚点'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addMulticastExternalRp}>{isEnglish ? 'Add External RP' : '添加外部 RP'}</Button>
              </div>
              {editor.multicastExternalRps.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No external RPs configured.' : '尚未配置外部 RP。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead><tr><th>{isEnglish ? 'RP Address' : 'RP 地址'}</th><th>{isEnglish ? 'Group Addresses' : '组地址'}</th><th>{isEnglish ? 'Override' : '覆盖'}</th><th /></tr></thead>
                  <tbody>
                    {editor.multicastExternalRps.map((row, index) => (
                      <tr key={row.key}>
                        <td><TextInput value={row.name} spellCheck={false} placeholder="203.0.113.1" aria-label={isEnglish ? `External RP address ${index + 1}` : `外部 RP 地址 ${index + 1}`} onChange={(event) => updateMulticastExternalRp(row.key, { name: event.target.value })} /></td>
                        <td><TextInput value={row.groups} spellCheck={false} placeholder="239.1.0.0/16" aria-label={isEnglish ? `External RP groups ${index + 1}` : `外部 RP 组地址 ${index + 1}`} onChange={(event) => updateMulticastExternalRp(row.key, { groups: event.target.value })} /></td>
                        <td><Checkbox checked={row.override} label="" onChange={(event) => updateMulticastExternalRp(row.key, { override: event.target.checked })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove external RP' : '移除外部 RP'} tone="danger" onClick={() => removeMulticastExternalRp(row.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Multicast Interface Groups' : '组播接口组'}</h3>
                  <p>{isEnglish ? 'Configure interface groups and IGMP parameters. Group permissions and PIM settings are preserved.' : '配置接口组与 IGMP 参数；组权限和 PIM 设置会保留。'}</p>
                </div>
                <div className="vr-route-section-actions">
                  <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addMulticastInterfaceGroup}>{isEnglish ? 'Add Interface Group' : '添加接口组'}</Button>
                </div>
              </div>
              {editor.multicastInterfaceGroups.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No multicast interface groups configured.' : '尚未配置组播接口组。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Description' : '描述'}</th><th>{isEnglish ? 'Interfaces' : '接口'}</th><th>{isEnglish ? 'IGMP Enable' : '启用 IGMP'}</th><th>{isEnglish ? 'Version' : '版本'}</th><th>{isEnglish ? 'Query Interval' : '查询间隔'}</th><th>{isEnglish ? 'Max Query Response' : '最大查询响应'}</th><th>{isEnglish ? 'Last Member Query' : '最后成员查询'}</th><th>{isEnglish ? 'Immediate Leave' : '立即离开'}</th><th>{isEnglish ? 'Robustness' : '健壮性'}</th><th /></tr></thead>
                  <tbody>
                    {editor.multicastInterfaceGroups.map((group, index) => (
                      <tr key={group.key}>
                        <td><TextInput value={group.name} spellCheck={false} aria-label={isEnglish ? `Multicast interface group name ${index + 1}` : `组播接口组名称 ${index + 1}`} onChange={(event) => updateMulticastInterfaceGroup(group.key, { name: event.target.value })} /></td>
                        <td><TextInput value={group.description} spellCheck={false} aria-label={isEnglish ? `Multicast interface group description ${index + 1}` : `组播接口组描述 ${index + 1}`} onChange={(event) => updateMulticastInterfaceGroup(group.key, { description: event.target.value })} /></td>
                        <td><TextInput value={group.interfaces} spellCheck={false} placeholder="ethernet1/1, ethernet1/2" aria-label={isEnglish ? `Multicast interface group interfaces ${index + 1}` : `组播接口组接口 ${index + 1}`} onChange={(event) => updateMulticastInterfaceGroup(group.key, { interfaces: event.target.value })} /></td>
                        <td><Checkbox checked={group.igmpEnabled} label="" onChange={(event) => updateMulticastInterfaceGroup(group.key, { igmpEnabled: event.target.checked })} /></td>
                        <td><SelectInput value={group.igmpVersion} aria-label={isEnglish ? `IGMP version ${index + 1}` : `IGMP 版本 ${index + 1}`} onChange={(event) => updateMulticastInterfaceGroup(group.key, { igmpVersion: event.target.value === '1' ? '1' : event.target.value === '2' ? '2' : '3' })}>
                          <option value="1">1</option><option value="2">2</option><option value="3">3</option>
                        </SelectInput></td>
                        <td><TextInput value={group.queryInterval} spellCheck={false} aria-label={isEnglish ? `IGMP query interval ${index + 1}` : `IGMP 查询间隔 ${index + 1}`} onChange={(event) => updateMulticastInterfaceGroup(group.key, { queryInterval: event.target.value })} /></td>
                        <td><TextInput value={group.maxQueryResponse} spellCheck={false} aria-label={isEnglish ? `IGMP max query response ${index + 1}` : `IGMP 最大查询响应 ${index + 1}`} onChange={(event) => updateMulticastInterfaceGroup(group.key, { maxQueryResponse: event.target.value })} /></td>
                        <td><TextInput value={group.lastMemberQuery} spellCheck={false} aria-label={isEnglish ? `IGMP last member query ${index + 1}` : `IGMP 最后成员查询 ${index + 1}`} onChange={(event) => updateMulticastInterfaceGroup(group.key, { lastMemberQuery: event.target.value })} /></td>
                        <td><Checkbox checked={group.immediateLeave} label="" onChange={(event) => updateMulticastInterfaceGroup(group.key, { immediateLeave: event.target.checked })} /></td>
                        <td><SelectInput value={group.robustness} aria-label={isEnglish ? `IGMP robustness ${index + 1}` : `IGMP 健壮性 ${index + 1}`} onChange={(event) => updateMulticastInterfaceGroup(group.key, { robustness: event.target.value as MulticastInterfaceGroupDraft['robustness'] })}>
                          <option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option><option value="5">5</option><option value="6">6</option><option value="7">7</option>
                        </SelectInput></td>
                        <td><IconButton label={isEnglish ? 'Remove multicast interface group' : '移除组播接口组'} tone="danger" onClick={() => removeMulticastInterfaceGroup(group.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Multicast Group Permissions & PIM' : '组播组权限与 PIM'}</h3>
                  <p>{isEnglish ? 'Configure ASM/SSM group permissions and PIM timers for an interface group. Unmodeled PIM fields are preserved.' : '为接口组配置 ASM/SSM 组权限与 PIM 计时器；未建模的 PIM 字段会保留。'}</p>
                </div>
              </div>
              {editor.multicastInterfaceGroups.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'Add an interface group first.' : '请先添加接口组。'}</div>
              ) : (
                <>
                  <div className="vr-admin-grid">
                    <Field label={isEnglish ? 'Interface Group' : '接口组'}>
                      <SelectInput value={selectedMcastGroup?.key ?? ''} aria-label={isEnglish ? 'Multicast permission group' : '组播权限接口组'} onChange={(event) => setMcastGroupKey(event.target.value)}>
                        {editor.multicastInterfaceGroups.map((group) => <option key={group.key} value={group.key}>{group.name || (isEnglish ? '(unnamed)' : '（未命名）')}</option>)}
                      </SelectInput>
                    </Field>
                  </div>
                  {selectedMcastGroup ? (
                    <>
                      <div className="vr-weight-head">
                        <span>{isEnglish ? 'PIM' : 'PIM'}</span>
                      </div>
                      <div className="vr-ecmp-checks">
                        <Checkbox checked={selectedMcastGroup.pimEnabled} label={isEnglish ? 'Enable PIM Sparse Mode' : '启用 PIM 稀疏模式'} onChange={(event) => updateSelectedMcastGroup({ pimEnabled: event.target.checked })} />
                        <Checkbox checked={selectedMcastGroup.bsrBorder} label={isEnglish ? 'BSR Border' : 'BSR 边界'} onChange={(event) => updateSelectedMcastGroup({ bsrBorder: event.target.checked })} />
                      </div>
                      <div className="vr-admin-grid">
                        <Field label={isEnglish ? 'Assert Interval' : '断言间隔'} hint={isEnglish ? '0–65534 seconds.' : '0–65534 秒。'}>
                          <TextInput value={selectedMcastGroup.assertInterval} spellCheck={false} aria-label={isEnglish ? 'PIM assert interval' : 'PIM 断言间隔'} onChange={(event) => updateSelectedMcastGroup({ assertInterval: event.target.value })} />
                        </Field>
                        <Field label={isEnglish ? 'Hello Interval' : 'Hello 间隔'} hint={isEnglish ? '0–18000 seconds.' : '0–18000 秒。'}>
                          <TextInput value={selectedMcastGroup.helloInterval} spellCheck={false} aria-label={isEnglish ? 'PIM hello interval' : 'PIM Hello 间隔'} onChange={(event) => updateSelectedMcastGroup({ helloInterval: event.target.value })} />
                        </Field>
                        <Field label={isEnglish ? 'Join/Prune Interval' : 'Join/Prune 间隔'} hint={isEnglish ? '1–18000 seconds.' : '1–18000 秒。'}>
                          <TextInput value={selectedMcastGroup.joinPruneInterval} spellCheck={false} aria-label={isEnglish ? 'PIM join prune interval' : 'PIM Join/Prune 间隔'} onChange={(event) => updateSelectedMcastGroup({ joinPruneInterval: event.target.value })} />
                        </Field>
                        <Field label={isEnglish ? 'DR Priority' : 'DR 优先级'} hint={isEnglish ? '0–4294967295.' : '0–4294967295。'}>
                          <TextInput value={selectedMcastGroup.drPriority} spellCheck={false} aria-label={isEnglish ? 'PIM DR priority' : 'PIM DR 优先级'} onChange={(event) => updateSelectedMcastGroup({ drPriority: event.target.value })} />
                        </Field>
                      </div>
                      <div className="vr-weight-head">
                        <span>{isEnglish ? 'ASM Group Permissions' : 'ASM 组权限'}</span>
                        <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addMcastAsmRule}>{isEnglish ? 'Add ASM Rule' : '添加 ASM 规则'}</Button>
                      </div>
                      {selectedMcastGroup.asmRules.length === 0 ? (
                        <div className="vr-empty-note">{isEnglish ? 'No ASM group permissions configured.' : '尚未配置 ASM 组权限。'}</div>
                      ) : (
                        <table className="vr-weight-table">
                          <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Group Address' : '组地址'}</th><th>{isEnglish ? 'Included' : '包含'}</th><th /></tr></thead>
                          <tbody>
                            {selectedMcastGroup.asmRules.map((rule, index) => (
                              <tr key={rule.key}>
                                <td><TextInput value={rule.name} spellCheck={false} aria-label={isEnglish ? `Multicast ASM rule name ${index + 1}` : `组播 ASM 规则名称 ${index + 1}`} onChange={(event) => updateMcastAsmRule(rule.key, { name: event.target.value })} /></td>
                                <td><TextInput value={rule.groupAddress} spellCheck={false} placeholder="239.0.0.0/8" aria-label={isEnglish ? `Multicast ASM rule group ${index + 1}` : `组播 ASM 规则组地址 ${index + 1}`} onChange={(event) => updateMcastAsmRule(rule.key, { groupAddress: event.target.value })} /></td>
                                <td><Checkbox checked={rule.included} label="" onChange={(event) => updateMcastAsmRule(rule.key, { included: event.target.checked })} /></td>
                                <td><IconButton label={isEnglish ? 'Remove multicast ASM rule' : '移除组播 ASM 规则'} tone="danger" onClick={() => removeMcastAsmRule(rule.key)}><Trash2 size={14} /></IconButton></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      <div className="vr-weight-head">
                        <span>{isEnglish ? 'SSM Group Permissions' : 'SSM 组权限'}</span>
                        <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addMcastSsmRule}>{isEnglish ? 'Add SSM Rule' : '添加 SSM 规则'}</Button>
                      </div>
                      {selectedMcastGroup.ssmRules.length === 0 ? (
                        <div className="vr-empty-note">{isEnglish ? 'No SSM group permissions configured.' : '尚未配置 SSM 组权限。'}</div>
                      ) : (
                        <table className="vr-weight-table">
                          <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Group Address' : '组地址'}</th><th>{isEnglish ? 'Source Address' : '源地址'}</th><th>{isEnglish ? 'Included' : '包含'}</th><th /></tr></thead>
                          <tbody>
                            {selectedMcastGroup.ssmRules.map((rule, index) => (
                              <tr key={rule.key}>
                                <td><TextInput value={rule.name} spellCheck={false} aria-label={isEnglish ? `Multicast SSM rule name ${index + 1}` : `组播 SSM 规则名称 ${index + 1}`} onChange={(event) => updateMcastSsmRule(rule.key, { name: event.target.value })} /></td>
                                <td><TextInput value={rule.groupAddress} spellCheck={false} placeholder="232.0.0.0/8" aria-label={isEnglish ? `Multicast SSM rule group ${index + 1}` : `组播 SSM 规则组地址 ${index + 1}`} onChange={(event) => updateMcastSsmRule(rule.key, { groupAddress: event.target.value })} /></td>
                                <td><TextInput value={rule.sourceAddress} spellCheck={false} placeholder="198.51.100.1/24" aria-label={isEnglish ? `Multicast SSM rule source ${index + 1}` : `组播 SSM 规则源地址 ${index + 1}`} onChange={(event) => updateMcastSsmRule(rule.key, { sourceAddress: event.target.value })} /></td>
                                <td><Checkbox checked={rule.included} label="" onChange={(event) => updateMcastSsmRule(rule.key, { included: event.target.checked })} /></td>
                                <td><IconButton label={isEnglish ? 'Remove multicast SSM rule' : '移除组播 SSM 规则'} tone="danger" onClick={() => removeMcastSsmRule(rule.key)}><Trash2 size={14} /></IconButton></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </>
                  ) : null}
                </>
              )}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>BGP</h3>
                  <p>{isEnglish ? 'Configure BGP global behavior, peer groups and peers. Unmodeled BGP nodes are preserved.' : '配置 BGP 全局行为、对等体组与对等体；未建模的 BGP 节点会保留。'}</p>
                </div>
                <div className="vr-route-section-actions">
                  <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addBgpPeerGroup}>{isEnglish ? 'Add BGP Peer Group' : '添加 BGP 对等体组'}</Button>
                </div>
              </div>
              <div className="vr-ecmp-checks">
                <Checkbox checked={editor.bgpEnabled} label={isEnglish ? 'Enable BGP' : '启用 BGP'} onChange={(event) => updateEditor({ bgpEnabled: event.target.checked })} />
                <Checkbox checked={editor.bgpRejectDefault} label={isEnglish ? 'Reject Default Route' : '拒绝默认路由'} onChange={(event) => updateEditor({ bgpRejectDefault: event.target.checked })} />
                <Checkbox checked={editor.bgpAllowRedistDefault} label={isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'} onChange={(event) => updateEditor({ bgpAllowRedistDefault: event.target.checked })} />
                <Checkbox checked={editor.bgpInstallRoute} label={isEnglish ? 'Install Route' : '安装路由'} onChange={(event) => updateEditor({ bgpInstallRoute: event.target.checked })} />
                <Checkbox checked={editor.bgpEcmpMultiAs} label={isEnglish ? 'ECMP Multi-AS' : '多 AS ECMP'} onChange={(event) => updateEditor({ bgpEcmpMultiAs: event.target.checked })} />
                <Checkbox checked={editor.bgpEnforceFirstAs} label={isEnglish ? 'Enforce First AS' : '强制首 AS'} onChange={(event) => updateEditor({ bgpEnforceFirstAs: event.target.checked })} />
              </div>
              <div className="vr-admin-grid">
                <Field label={isEnglish ? 'Router ID' : '路由器 ID'} hint={isEnglish ? 'IPv4 address; optional.' : 'IPv4 地址；可选。'}>
                  <TextInput value={editor.bgpRouterId} spellCheck={false} aria-label={isEnglish ? 'BGP router ID' : 'BGP 路由器 ID'} onChange={(event) => updateEditor({ bgpRouterId: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Local AS' : '本地 AS'} hint={isEnglish ? '1–4294967295.' : '1–4294967295。'}>
                  <TextInput value={editor.bgpLocalAs} spellCheck={false} aria-label={isEnglish ? 'BGP local AS' : 'BGP 本地 AS'} onChange={(event) => updateEditor({ bgpLocalAs: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Global BFD Profile' : '全局 BFD 配置文件'}>
                  <TextInput value={editor.bgpGlobalBfd} spellCheck={false} aria-label={isEnglish ? 'BGP global BFD profile' : 'BGP 全局 BFD 配置文件'} onChange={(event) => updateEditor({ bgpGlobalBfd: event.target.value })} />
                </Field>
              </div>
              {editor.bgpPeerGroups.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No BGP peer groups configured.' : '尚未配置 BGP 对等体组。'}</div>
              ) : editor.bgpPeerGroups.map((group, groupIndex) => (
                <div className="vr-ospf-area" key={group.key}>
                  <div className="vr-ospf-area-head">
                    <Field label={isEnglish ? 'Peer Group Name' : '对等体组名称'}>
                      <TextInput value={group.name} spellCheck={false} aria-label={isEnglish ? `BGP peer group name ${groupIndex + 1}` : `BGP 对等体组名称 ${groupIndex + 1}`} onChange={(event) => updateBgpPeerGroup(group.key, { name: event.target.value })} />
                    </Field>
                    <Field label="">
                      <Checkbox checked={group.enable} label={isEnglish ? 'Enable' : '启用'} onChange={(event) => updateBgpPeerGroup(group.key, { enable: event.target.checked })} />
                    </Field>
                    <Field label={isEnglish ? 'Peer Group Type' : '对等体组类型'}>
                      <SelectInput value={group.type} aria-label={isEnglish ? `BGP peer group type ${groupIndex + 1}` : `BGP 对等体组类型 ${groupIndex + 1}`} onChange={(event) => updateBgpPeerGroup(group.key, { type: event.target.value === 'ibgp' ? 'ibgp' : 'ebgp' })}>
                        <option value="ebgp">eBGP</option>
                        <option value="ibgp">iBGP</option>
                      </SelectInput>
                    </Field>
                    <div className="vr-ospf-area-actions">
                      <IconButton label={isEnglish ? 'Remove BGP peer group' : '移除 BGP 对等体组'} tone="danger" onClick={() => removeBgpPeerGroup(group.key)}><Trash2 size={14} /></IconButton>
                    </div>
                  </div>
                  <div className="vr-weight-head">
                    <span>{isEnglish ? 'Peers' : '对等体'}</span>
                    <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={() => addBgpPeer(group.key)}>{isEnglish ? 'Add BGP Peer' : '添加 BGP 对等体'}</Button>
                  </div>
                  {group.peers.length === 0 ? (
                    <div className="vr-empty-note">{isEnglish ? 'No peers in this group.' : '此对等体组尚未配置对等体。'}</div>
                  ) : (
                    <table className="vr-weight-table">
                      <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Peer AS' : '对端 AS'}</th><th>AFI</th><th>{isEnglish ? 'Local Interface' : '本端接口'}</th><th>{isEnglish ? 'Local IP' : '本端 IP'}</th><th>{isEnglish ? 'Peer IP' : '对端 IP'}</th><th>{isEnglish ? 'Multihop' : '多跳'}</th><th>{isEnglish ? 'Auth Profile' : '认证配置文件'}</th><th>BFD</th><th /></tr></thead>
                      <tbody>
                        {group.peers.map((peer, peerIndex) => (
                          <tr key={peer.key}>
                            <td><TextInput value={peer.name} spellCheck={false} aria-label={isEnglish ? `BGP peer name ${groupIndex + 1}-${peerIndex + 1}` : `BGP 对等体名称 ${groupIndex + 1}-${peerIndex + 1}`} onChange={(event) => updateBgpPeer(group.key, peer.key, { name: event.target.value })} /></td>
                            <td><Checkbox checked={peer.enable} label="" onChange={(event) => updateBgpPeer(group.key, peer.key, { enable: event.target.checked })} /></td>
                            <td><TextInput value={peer.peerAs} spellCheck={false} aria-label={isEnglish ? `BGP peer AS ${groupIndex + 1}-${peerIndex + 1}` : `BGP 对等体 AS ${groupIndex + 1}-${peerIndex + 1}`} onChange={(event) => updateBgpPeer(group.key, peer.key, { peerAs: event.target.value })} /></td>
                            <td><SelectInput value={peer.addressFamily} aria-label={isEnglish ? `BGP peer address family ${groupIndex + 1}-${peerIndex + 1}` : `BGP 对等体地址族 ${groupIndex + 1}-${peerIndex + 1}`} onChange={(event) => updateBgpPeer(group.key, peer.key, { addressFamily: event.target.value === 'ipv6' ? 'ipv6' : 'ipv4' })}>
                              <option value="ipv4">IPv4</option><option value="ipv6">IPv6</option>
                            </SelectInput></td>
                            <td><SelectInput value={peer.localInterface} aria-label={isEnglish ? `BGP peer local interface ${groupIndex + 1}-${peerIndex + 1}` : `BGP 对等体本端接口 ${groupIndex + 1}-${peerIndex + 1}`} onChange={(event) => updateBgpPeer(group.key, peer.key, { localInterface: event.target.value })}>
                              <option value="">{isEnglish ? 'Select...' : '请选择...'}</option>
                              {[...new Set([...routingInterfaceNames, peer.localInterface].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                            </SelectInput></td>
                            <td><TextInput value={peer.localIp} spellCheck={false} placeholder="198.51.100.1/24" aria-label={isEnglish ? `BGP peer local IP ${groupIndex + 1}-${peerIndex + 1}` : `BGP 对等体本端地址 ${groupIndex + 1}-${peerIndex + 1}`} onChange={(event) => updateBgpPeer(group.key, peer.key, { localIp: event.target.value })} /></td>
                            <td><TextInput value={peer.peerIp} spellCheck={false} placeholder="203.0.113.2" aria-label={isEnglish ? `BGP peer IP ${groupIndex + 1}-${peerIndex + 1}` : `BGP 对等体对端地址 ${groupIndex + 1}-${peerIndex + 1}`} onChange={(event) => updateBgpPeer(group.key, peer.key, { peerIp: event.target.value })} /></td>
                            <td><TextInput value={peer.multihop} spellCheck={false} aria-label={isEnglish ? `BGP peer multihop ${groupIndex + 1}-${peerIndex + 1}` : `BGP 对等体多跳 ${groupIndex + 1}-${peerIndex + 1}`} onChange={(event) => updateBgpPeer(group.key, peer.key, { multihop: event.target.value })} /></td>
                            <td><TextInput value={peer.authentication} spellCheck={false} aria-label={isEnglish ? `BGP peer auth profile ${groupIndex + 1}-${peerIndex + 1}` : `BGP 对等体认证配置文件 ${groupIndex + 1}-${peerIndex + 1}`} onChange={(event) => updateBgpPeer(group.key, peer.key, { authentication: event.target.value })} /></td>
                            <td><TextInput value={peer.bfd} spellCheck={false} aria-label={isEnglish ? `BGP peer BFD profile ${groupIndex + 1}-${peerIndex + 1}` : `BGP 对等体 BFD 配置文件 ${groupIndex + 1}-${peerIndex + 1}`} onChange={(event) => updateBgpPeer(group.key, peer.key, { bfd: event.target.value })} /></td>
                            <td><IconButton label={isEnglish ? 'Remove BGP peer' : '移除 BGP 对等体'} tone="danger" onClick={() => removeBgpPeer(group.key, peer.key)}><Trash2 size={14} /></IconButton></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
              <div className="vr-weight-head">
                <span>{isEnglish ? 'BGP Redistribution Rules' : 'BGP 重分发规则'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addBgpRedistRule}>{isEnglish ? 'Add Redistribution Rule' : '添加重分发规则'}</Button>
              </div>
              {editor.ripRedistProfiles.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'Add a redistribution profile before creating BGP redistribution rules.' : '请先添加重分发配置文件，再创建 BGP 重分发规则。'}</div>
              ) : editor.bgpRedistRules.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No BGP redistribution rules configured.' : '尚未配置 BGP 重分发规则。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead><tr><th>{isEnglish ? 'Redistribution Profile' : '重分发配置文件'}</th><th>AFI</th><th>{isEnglish ? 'Route Table' : '路由表'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>Origin</th><th>MED</th><th>{isEnglish ? 'Local Pref' : '本地优先级'}</th><th>{isEnglish ? 'AS Path Limit' : 'AS 路径限制'}</th><th>Community</th><th>{isEnglish ? 'Ext Community' : '扩展 Community'}</th><th>{isEnglish ? 'Metric' : '度量值'}</th><th /></tr></thead>
                  <tbody>
                    {editor.bgpRedistRules.map((rule, index) => (
                      <tr key={rule.key}>
                        <td><SelectInput value={rule.name} aria-label={isEnglish ? `BGP redistribution rule profile ${index + 1}` : `BGP 重分发规则配置文件 ${index + 1}`} onChange={(event) => updateBgpRedistRule(rule.key, { name: event.target.value })}>
                          <option value="">{isEnglish ? 'Select a profile...' : '请选择配置文件...'}</option>
                          {[...new Set([...editor.ripRedistProfiles.map((profile) => profile.name), rule.name].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                        </SelectInput></td>
                        <td><SelectInput value={rule.addressFamily} aria-label={isEnglish ? `BGP redistribution address family ${index + 1}` : `BGP 重分发地址族 ${index + 1}`} onChange={(event) => updateBgpRedistRule(rule.key, { addressFamily: event.target.value === 'ipv6' ? 'ipv6' : 'ipv4' })}>
                          <option value="ipv4">IPv4</option><option value="ipv6">IPv6</option>
                        </SelectInput></td>
                        <td><SelectInput value={rule.routeTable} aria-label={isEnglish ? `BGP redistribution route table ${index + 1}` : `BGP 重分发路由表 ${index + 1}`} onChange={(event) => updateBgpRedistRule(rule.key, { routeTable: event.target.value === 'multicast' ? 'multicast' : event.target.value === 'both' ? 'both' : 'unicast' })}>
                          <option value="unicast">{isEnglish ? 'Unicast' : '单播'}</option><option value="multicast">{isEnglish ? 'Multicast' : '组播'}</option><option value="both">{isEnglish ? 'Both' : '两者'}</option>
                        </SelectInput></td>
                        <td><Checkbox checked={rule.enable} label="" onChange={(event) => updateBgpRedistRule(rule.key, { enable: event.target.checked })} /></td>
                        <td><SelectInput value={rule.setOrigin} aria-label={isEnglish ? `BGP redistribution origin ${index + 1}` : `BGP 重分发 Origin ${index + 1}`} onChange={(event) => updateBgpRedistRule(rule.key, { setOrigin: event.target.value === 'igp' ? 'igp' : event.target.value === 'egp' ? 'egp' : 'incomplete' })}>
                          <option value="igp">IGP</option><option value="egp">EGP</option><option value="incomplete">Incomplete</option>
                        </SelectInput></td>
                        <td><TextInput value={rule.setMed} spellCheck={false} aria-label={isEnglish ? `BGP redistribution MED ${index + 1}` : `BGP 重分发 MED ${index + 1}`} onChange={(event) => updateBgpRedistRule(rule.key, { setMed: event.target.value })} /></td>
                        <td><TextInput value={rule.setLocalPref} spellCheck={false} aria-label={isEnglish ? `BGP redistribution local preference ${index + 1}` : `BGP 重分发本地优先级 ${index + 1}`} onChange={(event) => updateBgpRedistRule(rule.key, { setLocalPref: event.target.value })} /></td>
                        <td><TextInput value={rule.setAsPathLimit} spellCheck={false} aria-label={isEnglish ? `BGP redistribution AS path limit ${index + 1}` : `BGP 重分发 AS 路径限制 ${index + 1}`} onChange={(event) => updateBgpRedistRule(rule.key, { setAsPathLimit: event.target.value })} /></td>
                        <td><TextInput value={rule.setCommunity} spellCheck={false} aria-label={isEnglish ? `BGP redistribution community ${index + 1}` : `BGP 重分发 Community ${index + 1}`} onChange={(event) => updateBgpRedistRule(rule.key, { setCommunity: event.target.value })} /></td>
                        <td><TextInput value={rule.setExtendedCommunity} spellCheck={false} aria-label={isEnglish ? `BGP redistribution extended community ${index + 1}` : `BGP 重分发扩展 Community ${index + 1}`} onChange={(event) => updateBgpRedistRule(rule.key, { setExtendedCommunity: event.target.value })} /></td>
                        <td><TextInput value={rule.metric} spellCheck={false} aria-label={isEnglish ? `BGP redistribution metric ${index + 1}` : `BGP 重分发度量值 ${index + 1}`} onChange={(event) => updateBgpRedistRule(rule.key, { metric: event.target.value })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove BGP redistribution rule' : '移除 BGP 重分发规则'} tone="danger" onClick={() => removeBgpRedistRule(rule.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="vr-weight-head">
                <span>{isEnglish ? 'BGP Aggregation' : 'BGP 聚合'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addBgpAggregation}>{isEnglish ? 'Add Aggregation' : '添加聚合'}</Button>
              </div>
              {editor.bgpAggregations.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No BGP aggregation rules configured.' : '尚未配置 BGP 聚合规则。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Prefix' : '前缀'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>Summary</th><th>AS-Set</th><th>{isEnglish ? 'Local Pref' : '本地优先级'}</th><th>MED</th><th>{isEnglish ? 'Weight' : '权重'}</th><th>{isEnglish ? 'Next Hop' : '下一跳'}</th><th>Origin</th><th>{isEnglish ? 'AS Path Limit' : 'AS 路径限制'}</th><th /></tr></thead>
                  <tbody>
                    {editor.bgpAggregations.map((rule, index) => (
                      <tr key={rule.key}>
                        <td><TextInput value={rule.name} spellCheck={false} aria-label={isEnglish ? `BGP aggregation name ${index + 1}` : `BGP 聚合名称 ${index + 1}`} onChange={(event) => updateBgpAggregation(rule.key, { name: event.target.value })} /></td>
                        <td><TextInput value={rule.prefix} spellCheck={false} placeholder="10.10.0.0/16" aria-label={isEnglish ? `BGP aggregation prefix ${index + 1}` : `BGP 聚合前缀 ${index + 1}`} onChange={(event) => updateBgpAggregation(rule.key, { prefix: event.target.value })} /></td>
                        <td><Checkbox checked={rule.enable} label="" onChange={(event) => updateBgpAggregation(rule.key, { enable: event.target.checked })} /></td>
                        <td><Checkbox checked={rule.summary} label="" onChange={(event) => updateBgpAggregation(rule.key, { summary: event.target.checked })} /></td>
                        <td><Checkbox checked={rule.asSet} label="" onChange={(event) => updateBgpAggregation(rule.key, { asSet: event.target.checked })} /></td>
                        <td><TextInput value={rule.localPreference} spellCheck={false} aria-label={isEnglish ? `BGP aggregation local preference ${index + 1}` : `BGP 聚合本地优先级 ${index + 1}`} onChange={(event) => updateBgpAggregation(rule.key, { localPreference: event.target.value })} /></td>
                        <td><TextInput value={rule.med} spellCheck={false} aria-label={isEnglish ? `BGP aggregation MED ${index + 1}` : `BGP 聚合 MED ${index + 1}`} onChange={(event) => updateBgpAggregation(rule.key, { med: event.target.value })} /></td>
                        <td><TextInput value={rule.weight} spellCheck={false} aria-label={isEnglish ? `BGP aggregation weight ${index + 1}` : `BGP 聚合权重 ${index + 1}`} onChange={(event) => updateBgpAggregation(rule.key, { weight: event.target.value })} /></td>
                        <td><TextInput value={rule.nexthop} spellCheck={false} placeholder="198.51.100.1" aria-label={isEnglish ? `BGP aggregation next hop ${index + 1}` : `BGP 聚合下一跳 ${index + 1}`} onChange={(event) => updateBgpAggregation(rule.key, { nexthop: event.target.value })} /></td>
                        <td><SelectInput value={rule.origin} aria-label={isEnglish ? `BGP aggregation origin ${index + 1}` : `BGP 聚合 Origin ${index + 1}`} onChange={(event) => updateBgpAggregation(rule.key, { origin: event.target.value === 'igp' ? 'igp' : event.target.value === 'egp' ? 'egp' : 'incomplete' })}>
                          <option value="igp">IGP</option><option value="egp">EGP</option><option value="incomplete">Incomplete</option>
                        </SelectInput></td>
                        <td><TextInput value={rule.asPathLimit} spellCheck={false} aria-label={isEnglish ? `BGP aggregation AS path limit ${index + 1}` : `BGP 聚合 AS 路径限制 ${index + 1}`} onChange={(event) => updateBgpAggregation(rule.key, { asPathLimit: event.target.value })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove BGP aggregation' : '移除 BGP 聚合'} tone="danger" onClick={() => removeBgpAggregation(rule.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="vr-weight-head">
                <span>{isEnglish ? 'BGP Import Policy' : 'BGP 导入策略'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addBgpImportRule}>{isEnglish ? 'Add Import Rule' : '添加导入规则'}</Button>
              </div>
              {editor.bgpImportRules.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No BGP import policy rules configured.' : '尚未配置 BGP 导入策略规则。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Used By' : '应用对等体组'}</th><th>{isEnglish ? 'Route Table' : '路由表'}</th><th>{isEnglish ? 'Next Hops' : '下一跳'}</th><th>{isEnglish ? 'Match MED' : '匹配 MED'}</th><th>{isEnglish ? 'Action' : '动作'}</th><th>{isEnglish ? 'Local Pref' : '本地优先级'}</th><th>MED</th><th>{isEnglish ? 'Weight' : '权重'}</th><th /></tr></thead>
                  <tbody>
                    {editor.bgpImportRules.map((rule, index) => (
                      <tr key={rule.key}>
                        <td><TextInput value={rule.name} spellCheck={false} aria-label={isEnglish ? `BGP import rule name ${index + 1}` : `BGP 导入规则名称 ${index + 1}`} onChange={(event) => updateBgpImportRule(rule.key, { name: event.target.value })} /></td>
                        <td><Checkbox checked={rule.enable} label="" onChange={(event) => updateBgpImportRule(rule.key, { enable: event.target.checked })} /></td>
                        <td><TextInput value={rule.usedBy} spellCheck={false} aria-label={isEnglish ? `BGP import rule used by ${index + 1}` : `BGP 导入规则对等体组 ${index + 1}`} onChange={(event) => updateBgpImportRule(rule.key, { usedBy: event.target.value })} /></td>
                        <td><SelectInput value={rule.routeTable} aria-label={isEnglish ? `BGP import rule route table ${index + 1}` : `BGP 导入规则路由表 ${index + 1}`} onChange={(event) => updateBgpImportRule(rule.key, { routeTable: event.target.value === 'multicast' ? 'multicast' : event.target.value === 'both' ? 'both' : 'unicast' })}>
                          <option value="unicast">{isEnglish ? 'Unicast' : '单播'}</option><option value="multicast">{isEnglish ? 'Multicast' : '组播'}</option><option value="both">{isEnglish ? 'Both' : '两者'}</option>
                        </SelectInput></td>
                        <td><TextInput value={rule.nexthops} spellCheck={false} aria-label={isEnglish ? `BGP import rule next hops ${index + 1}` : `BGP 导入规则下一跳 ${index + 1}`} onChange={(event) => updateBgpImportRule(rule.key, { nexthops: event.target.value })} /></td>
                        <td><TextInput value={rule.matchMed} spellCheck={false} aria-label={isEnglish ? `BGP import rule match MED ${index + 1}` : `BGP 导入规则匹配 MED ${index + 1}`} onChange={(event) => updateBgpImportRule(rule.key, { matchMed: event.target.value })} /></td>
                        <td><SelectInput value={rule.action} aria-label={isEnglish ? `BGP import rule action ${index + 1}` : `BGP 导入规则动作 ${index + 1}`} onChange={(event) => updateBgpImportRule(rule.key, { action: event.target.value === 'deny' ? 'deny' : 'allow' })}>
                          <option value="allow">Allow</option><option value="deny">Deny</option>
                        </SelectInput></td>
                        <td><TextInput value={rule.localPreference} spellCheck={false} aria-label={isEnglish ? `BGP import rule local preference ${index + 1}` : `BGP 导入规则本地优先级 ${index + 1}`} onChange={(event) => updateBgpImportRule(rule.key, { localPreference: event.target.value })} /></td>
                        <td><TextInput value={rule.med} spellCheck={false} aria-label={isEnglish ? `BGP import rule MED ${index + 1}` : `BGP 导入规则 MED ${index + 1}`} onChange={(event) => updateBgpImportRule(rule.key, { med: event.target.value })} /></td>
                        <td><TextInput value={rule.weight} spellCheck={false} aria-label={isEnglish ? `BGP import rule weight ${index + 1}` : `BGP 导入规则权重 ${index + 1}`} onChange={(event) => updateBgpImportRule(rule.key, { weight: event.target.value })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove BGP import rule' : '移除 BGP 导入规则'} tone="danger" onClick={() => removeBgpImportRule(rule.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="vr-weight-head">
                <span>{isEnglish ? 'BGP Export Policy' : 'BGP 导出策略'}</span>
                <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addBgpExportRule}>{isEnglish ? 'Add Export Rule' : '添加导出规则'}</Button>
              </div>
              {editor.bgpExportRules.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No BGP export policy rules configured.' : '尚未配置 BGP 导出策略规则。'}</div>
              ) : (
                <table className="vr-weight-table">
                  <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Used By' : '应用对等体组'}</th><th>{isEnglish ? 'Route Table' : '路由表'}</th><th>{isEnglish ? 'Next Hops' : '下一跳'}</th><th>{isEnglish ? 'Match MED' : '匹配 MED'}</th><th>{isEnglish ? 'Action' : '动作'}</th><th>{isEnglish ? 'Local Pref' : '本地优先级'}</th><th>MED</th><th>{isEnglish ? 'Weight' : '权重'}</th><th /></tr></thead>
                  <tbody>
                    {editor.bgpExportRules.map((rule, index) => (
                      <tr key={rule.key}>
                        <td><TextInput value={rule.name} spellCheck={false} aria-label={isEnglish ? `BGP export rule name ${index + 1}` : `BGP 导出规则名称 ${index + 1}`} onChange={(event) => updateBgpExportRule(rule.key, { name: event.target.value })} /></td>
                        <td><Checkbox checked={rule.enable} label="" onChange={(event) => updateBgpExportRule(rule.key, { enable: event.target.checked })} /></td>
                        <td><TextInput value={rule.usedBy} spellCheck={false} aria-label={isEnglish ? `BGP export rule used by ${index + 1}` : `BGP 导出规则对等体组 ${index + 1}`} onChange={(event) => updateBgpExportRule(rule.key, { usedBy: event.target.value })} /></td>
                        <td><SelectInput value={rule.routeTable} aria-label={isEnglish ? `BGP export rule route table ${index + 1}` : `BGP 导出规则路由表 ${index + 1}`} onChange={(event) => updateBgpExportRule(rule.key, { routeTable: event.target.value === 'multicast' ? 'multicast' : event.target.value === 'both' ? 'both' : 'unicast' })}>
                          <option value="unicast">{isEnglish ? 'Unicast' : '单播'}</option><option value="multicast">{isEnglish ? 'Multicast' : '组播'}</option><option value="both">{isEnglish ? 'Both' : '两者'}</option>
                        </SelectInput></td>
                        <td><TextInput value={rule.nexthops} spellCheck={false} aria-label={isEnglish ? `BGP export rule next hops ${index + 1}` : `BGP 导出规则下一跳 ${index + 1}`} onChange={(event) => updateBgpExportRule(rule.key, { nexthops: event.target.value })} /></td>
                        <td><TextInput value={rule.matchMed} spellCheck={false} aria-label={isEnglish ? `BGP export rule match MED ${index + 1}` : `BGP 导出规则匹配 MED ${index + 1}`} onChange={(event) => updateBgpExportRule(rule.key, { matchMed: event.target.value })} /></td>
                        <td><SelectInput value={rule.action} aria-label={isEnglish ? `BGP export rule action ${index + 1}` : `BGP 导出规则动作 ${index + 1}`} onChange={(event) => updateBgpExportRule(rule.key, { action: event.target.value === 'deny' ? 'deny' : 'allow' })}>
                          <option value="allow">Allow</option><option value="deny">Deny</option>
                        </SelectInput></td>
                        <td><TextInput value={rule.localPreference} spellCheck={false} aria-label={isEnglish ? `BGP export rule local preference ${index + 1}` : `BGP 导出规则本地优先级 ${index + 1}`} onChange={(event) => updateBgpExportRule(rule.key, { localPreference: event.target.value })} /></td>
                        <td><TextInput value={rule.med} spellCheck={false} aria-label={isEnglish ? `BGP export rule MED ${index + 1}` : `BGP 导出规则 MED ${index + 1}`} onChange={(event) => updateBgpExportRule(rule.key, { med: event.target.value })} /></td>
                        <td><TextInput value={rule.weight} spellCheck={false} aria-label={isEnglish ? `BGP export rule weight ${index + 1}` : `BGP 导出规则权重 ${index + 1}`} onChange={(event) => updateBgpExportRule(rule.key, { weight: event.target.value })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove BGP export rule' : '移除 BGP 导出规则'} tone="danger" onClick={() => removeBgpExportRule(rule.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'IPv4 / IPv6 Static Routes' : 'IPv4 / IPv6 静态路由'}</h3>
                  <p>
                    {isEnglish
                      ? `${editor.routes.length} route(s). Use quick add for single routes, or bulk paste from a spreadsheet/text file.`
                      : `共 ${editor.routes.length} 条。少量路由可用快速添加；大量路由可直接从表格或文本批量粘贴导入。`}
                  </p>
                </div>
                <div className="vr-route-section-actions">
                  <Button variant="secondary" size="sm" icon={<Upload size={14} />} onClick={openImport}>
                    {isEnglish ? 'Bulk Import' : '批量导入'}
                  </Button>
                  <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addRoute}>
                    {isEnglish ? 'Add Blank Row' : '添加空行'}
                  </Button>
                </div>
              </div>

              <div className="vr-quick-add">
                <div className="vr-quick-add-label"><RouteIcon size={13} /> {isEnglish ? 'Quick Add' : '快速添加'}</div>
                <div className="vr-quick-add-fields">
                  <SelectInput
                    value={quickFamily}
                    aria-label={isEnglish ? 'Route family' : '地址族'}
                    onChange={(event) => {
                      setQuickFamily(event.target.value === 'ipv6' ? 'ipv6' : 'ipv4')
                      setQuickDestination('')
                      setQuickNextHop('')
                      if (quickError) setQuickError('')
                    }}
                  >
                    <option value="ipv4">IPv4</option>
                    <option value="ipv6">IPv6</option>
                  </SelectInput>
                  <TextInput
                    value={quickDestination}
                    placeholder={
                      quickFamily === 'ipv6'
                        ? isEnglish ? 'IPv6 destination, e.g. 2001:db8::/32' : 'IPv6 目标网段，例如 2001:db8::/32'
                        : isEnglish ? 'Destination, e.g. 10.0.0.0/24' : '目标网段，例如 10.0.0.0/24'
                    }
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Destination network' : '目标网段'}
                    onChange={(event) => {
                      setQuickDestination(event.target.value)
                      if (quickError) setQuickError('')
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        quickAddRoute()
                      }
                    }}
                  />
                  <TextInput
                    value={quickNextHop}
                    placeholder={
                      quickFamily === 'ipv6'
                        ? isEnglish ? 'IPv6 next hop, e.g. 2001:db8::1' : 'IPv6 下一跳，例如 2001:db8::1'
                        : isEnglish ? 'Next Hop, e.g. 192.168.1.1' : '下一跳，例如 192.168.1.1'
                    }
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Next hop IP' : '下一跳 IP'}
                    onChange={(event) => {
                      setQuickNextHop(event.target.value)
                      if (quickError) setQuickError('')
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        quickAddRoute()
                      }
                    }}
                  />
                  <SelectInput
                    value={quickIface}
                    aria-label={isEnglish ? 'Egress interface' : '出接口'}
                    onChange={(event) => setQuickIface(event.target.value)}
                  >
                    <option value="">{isEnglish ? 'Automatic / None' : '自动 / 不指定出接口'}</option>
                    {routingInterfaceNames.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                  <Button variant="primary" icon={<Plus size={14} />} onClick={quickAddRoute}>
                    {isEnglish ? 'Quick Add' : '快速添加'}
                  </Button>
                </div>
                <div className="vr-quick-add-hint">
                  {isEnglish ? 'Route names are generated automatically (route-1, route-2, …) and can be edited inline below.' : '路由名称会自动生成（route-1、route-2…），添加后可在下方表格中直接修改。'}
                </div>
                {quickError ? <Notice tone="danger">{quickError}</Notice> : null}
              </div>

              {editor.routes.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No static routes. Add one above when a destination needs a fixed next hop or interface.' : '尚未配置静态路由。需要为特定网段指定固定下一跳或出接口时，可在上方快速添加或批量导入。'}</div>
              ) : (
                <div className="vr-route-table-wrap">
                  <table className="vr-route-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Name *' : '路由名称 *'}</th>
                        <th>{isEnglish ? 'Family' : '地址族'}</th>
                        <th>{isEnglish ? 'Destination *' : '目标网段 *'}</th>
                        <th>{isEnglish ? 'Next Hop Type' : '下一跳类型'}</th>
                        <th>{isEnglish ? 'Next Hop' : '下一跳'}</th>
                        <th>{isEnglish ? 'Egress Interface' : '出接口'}</th>
                        <th>{isEnglish ? 'Metric' : '度量'}</th>
                        <th>{isEnglish ? 'Admin Dist' : '管理距离'}</th>
                        <th>{isEnglish ? 'Route Table' : '路由表'}</th>
                        <th aria-label={isEnglish ? 'Remove' : '移除'} />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.routes.map((route) => (
                        <tr key={route.key}>
                          <td>
                            <TextInput
                              value={route.name}
                              placeholder="route-1"
                              spellCheck={false}
                              autoComplete="off"
                              aria-label={isEnglish ? 'Route Name' : '路由名称'}
                              onChange={(event) => updateRoute(route.key, { name: event.target.value })}
                            />
                          </td>
                          <td>
                            <SelectInput
                              value={route.family}
                              aria-label={isEnglish ? 'Route family' : '地址族'}
                              onChange={(event) => {
                                const family = event.target.value === 'ipv6' ? 'ipv6' : 'ipv4'
                                updateRoute(route.key, {
                                  family,
                                  destination: '',
                                  nextHopIp: '',
                                  original: undefined
                                })
                              }}
                            >
                              <option value="ipv4">IPv4</option>
                              <option value="ipv6">IPv6</option>
                            </SelectInput>
                          </td>
                          <td>
                            <TextInput
                              value={route.destination}
                              placeholder={route.family === 'ipv6' ? '2001:db8::/32' : '10.0.0.0/24'}
                              spellCheck={false}
                              autoComplete="off"
                              aria-label={isEnglish ? 'Destination' : '目标网段'}
                              onChange={(event) => updateRoute(route.key, { destination: event.target.value })}
                            />
                          </td>
                          <td>
                            <SelectInput
                              value={route.nextHop}
                              aria-label={isEnglish ? 'Next Hop Type' : '下一跳类型'}
                              onChange={(event) => updateRoute(route.key, { nextHop: event.target.value as NextHopKind })}
                            >
                              {NEXT_HOP_OPTIONS.map((option) => (
                                <option key={option.id} value={option.id}>{isEnglish ? option.labelEn : option.label}</option>
                              ))}
                            </SelectInput>
                          </td>
                          <td>
                            {route.nextHop === 'ip' ? (
                              <TextInput
                                value={route.nextHopIp}
                                placeholder={route.family === 'ipv6' ? '2001:db8::1' : '192.168.1.1'}
                                spellCheck={false}
                                autoComplete="off"
                                aria-label={isEnglish ? 'Next Hop IP' : '下一跳 IP'}
                                onChange={(event) => updateRoute(route.key, { nextHopIp: event.target.value })}
                              />
                            ) : (
                              <span className="vr-route-no-hop">{isEnglish ? 'Not required' : '无需下一跳'}</span>
                            )}
                          </td>
                          <td>
                            <SelectInput
                              value={route.iface}
                              aria-label={isEnglish ? 'Egress Interface' : '出接口'}
                              onChange={(event) => updateRoute(route.key, { iface: event.target.value })}
                            >
                              <option value="">{isEnglish ? 'Automatic' : '自动'}</option>
                              {Array.from(new Set([...routingInterfaceNames, ...(route.iface ? [route.iface] : [])])).map((name) => (
                                <option key={name} value={name}>{name}</option>
                              ))}
                            </SelectInput>
                          </td>
                          <td>
                            <TextInput
                              value={route.metric}
                              inputMode="numeric"
                              placeholder="10"
                              aria-label={isEnglish ? 'Metric' : '度量值'}
                              onChange={(event) => updateRoute(route.key, { metric: event.target.value.replace(/[^\d]/g, '') })}
                            />
                          </td>
                          <td>
                            <TextInput
                              value={route.adminDist}
                              inputMode="numeric"
                              placeholder={isEnglish ? 'default' : '默认'}
                              aria-label={isEnglish ? 'Admin Distance' : '管理距离'}
                              onChange={(event) => updateRoute(route.key, { adminDist: event.target.value.replace(/[^\d]/g, '') })}
                            />
                          </td>
                          <td>
                            <SelectInput
                              value={route.routeTable}
                              aria-label={isEnglish ? 'Route Table' : '路由表'}
                              onChange={(event) => updateRoute(route.key, { routeTable: event.target.value as RouteTableKind })}
                            >
                              {ROUTE_TABLE_OPTIONS.map((option) => (
                                <option key={option.id} value={option.id}>{isEnglish ? option.labelEn : option.label}</option>
                              ))}
                            </SelectInput>
                          </td>
                          <td>
                            <IconButton label={isEnglish ? 'Remove static route' : '移除静态路由'} tone="danger" onClick={() => removeRoute(route.key)}>
                              <Trash2 size={14} />
                            </IconButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {editor.routes.length > 0 ? (
                <div className="vr-route-table-hint">
                  {isEnglish ? 'Tip: paste multiple rows directly into the table with Ctrl+V after copying destination/next-hop columns from Excel.' : '提示：可一次复制多行后点击「批量导入」粘贴；表格内名称、度量等字段可直接修改。'}
                </div>
              ) : null}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Static Route Path Monitoring' : '静态路由路径监控'}</h3>
                  <p>{isEnglish ? 'Enable path monitoring for a static route, set the failure condition and hold time, and add monitor destinations.' : '为静态路由启用路径监控，设置失败条件与保持时间，并添加监控目标。'}</p>
                </div>
              </div>
              {editor.routes.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'Add a static route before configuring path monitoring.' : '请先添加静态路由，再配置路径监控。'}</div>
              ) : (
                <>
                  <div className="vr-admin-grid">
                    <Field label={isEnglish ? 'Static Route' : '静态路由'}>
                      <SelectInput value={pmRouteKey} aria-label={isEnglish ? 'Path-monitoring route' : '路径监控路由'} onChange={(event) => setPmRouteKey(event.target.value)}>
                        <option value="">{isEnglish ? 'Select a route...' : '请选择路由...'}</option>
                        {editor.routes.map((route) => <option key={route.key} value={route.key}>{route.name || route.destination || route.key}</option>)}
                      </SelectInput>
                    </Field>
                  </div>
                  {pmRoute ? (
                    <>
                      <div className="vr-ecmp-checks">
                        <Checkbox checked={pmRoute.pathMonitorEnabled} label={isEnglish ? 'Enable Path Monitoring' : '启用路径监控'} onChange={(event) => updatePmRoute({ pathMonitorEnabled: event.target.checked })} />
                      </div>
                      <div className="vr-admin-grid">
                        <Field label={isEnglish ? 'Failure Condition' : '失败条件'}>
                          <SelectInput value={pmRoute.pathMonitorFailureCondition} aria-label={isEnglish ? 'Path-monitoring failure condition' : '路径监控失败条件'} onChange={(event) => updatePmRoute({ pathMonitorFailureCondition: event.target.value === 'all' ? 'all' : 'any' })}>
                            <option value="any">{isEnglish ? 'Any' : '任意'}</option>
                            <option value="all">{isEnglish ? 'All' : '全部'}</option>
                          </SelectInput>
                        </Field>
                        <Field label={isEnglish ? 'Hold Time (minutes)' : '保持时间（分钟）'} hint={isEnglish ? '0–1440.' : '0–1440。'}>
                          <TextInput value={pmRoute.pathMonitorHoldTime} spellCheck={false} aria-label={isEnglish ? 'Path-monitoring hold time' : '路径监控保持时间'} onChange={(event) => updatePmRoute({ pathMonitorHoldTime: event.target.value })} />
                        </Field>
                      </div>
                      <div className="vr-weight-head">
                        <span>{isEnglish ? 'Monitor Destinations' : '监控目标'}</span>
                        <Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addPathMonitorDestination}>{isEnglish ? 'Add Monitor Destination' : '添加监控目标'}</Button>
                      </div>
                      {pmRoute.monitorDestinations.length === 0 ? (
                        <div className="vr-empty-note">{isEnglish ? 'No monitor destinations configured.' : '尚未配置监控目标。'}</div>
                      ) : (
                        <table className="vr-weight-table">
                          <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Source' : '源地址'}</th><th>{isEnglish ? 'Destination' : '目标地址'}</th><th>{isEnglish ? 'Interval' : '间隔'}</th><th>{isEnglish ? 'Count' : '次数'}</th><th /></tr></thead>
                          <tbody>
                            {pmRoute.monitorDestinations.map((row, index) => (
                              <tr key={row.key}>
                                <td><TextInput value={row.name} spellCheck={false} aria-label={isEnglish ? `Monitor destination name ${index + 1}` : `监控目标名称 ${index + 1}`} onChange={(event) => updatePathMonitorDestination(row.key, { name: event.target.value })} /></td>
                                <td><Checkbox checked={row.enable} label="" onChange={(event) => updatePathMonitorDestination(row.key, { enable: event.target.checked })} /></td>
                                <td><TextInput value={row.source} spellCheck={false} placeholder="198.51.100.1" aria-label={isEnglish ? `Monitor destination source ${index + 1}` : `监控目标源地址 ${index + 1}`} onChange={(event) => updatePathMonitorDestination(row.key, { source: event.target.value })} /></td>
                                <td><TextInput value={row.destination} spellCheck={false} placeholder="203.0.113.1" aria-label={isEnglish ? `Monitor destination address ${index + 1}` : `监控目标地址 ${index + 1}`} onChange={(event) => updatePathMonitorDestination(row.key, { destination: event.target.value })} /></td>
                                <td><TextInput value={row.interval} spellCheck={false} aria-label={isEnglish ? `Monitor destination interval ${index + 1}` : `监控目标间隔 ${index + 1}`} onChange={(event) => updatePathMonitorDestination(row.key, { interval: event.target.value })} /></td>
                                <td><TextInput value={row.count} spellCheck={false} aria-label={isEnglish ? `Monitor destination count ${index + 1}` : `监控目标次数 ${index + 1}`} onChange={(event) => updatePathMonitorDestination(row.key, { count: event.target.value })} /></td>
                                <td><IconButton label={isEnglish ? 'Remove monitor destination' : '移除监控目标'} tone="danger" onClick={() => removePathMonitorDestination(row.key)}><Trash2 size={14} /></IconButton></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </>
                  ) : null}
                </>
              )}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="vr-editor-note">
              {isEnglish ? 'Routing protocol configuration is preserved; this page manages interfaces, IPv4/IPv6 static routes, ECMP and administrative distances.' : '路由协议配置会原样保留；本页管理接口成员、IPv4/IPv6 静态路由、ECMP 与管理距离。'}
            </div>
          </div>
        ) : null}
      </Drawer>

      <Modal
        open={importOpen}
        title={isEnglish ? 'Bulk Import Static Routes' : '批量导入静态路由'}
        width={680}
        onClose={closeImport}
        footer={
          <>
            <Button variant="secondary" onClick={closeImport}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button variant="primary" icon={<Upload size={14} />} onClick={applyImport} disabled={!importText.trim()}>
              {isEnglish ? 'Import Routes' : '导入路由'}
            </Button>
          </>
        }
      >
        <div className="vr-import-dialog">
          <p>
            {isEnglish
              ? 'One route per line. Columns can be separated by comma, tab or spaces: destination, next hop[, egress interface][, route name]. IPv4 or IPv6 is detected from the destination; lines starting with # are ignored.'
              : '每行一条路由，可用逗号、制表符或空格分隔：目标网段, 下一跳[, 出接口][, 路由名称]；会根据目标网段自动识别 IPv4 或 IPv6；以 # 开头的行会被忽略。'}
          </p>
          <ul>
            <li>{isEnglish ? 'Next hop: an IPv4/IPv6 address matching the destination family, discard, or receive.' : '下一跳：与目标网段同地址族的 IPv4/IPv6 地址、discard（丢弃）或 receive（接收）。'}</li>
            <li>{isEnglish ? 'Interface and route name are optional; names are generated (route-N) if omitted.' : '出接口与路由名称可省略；省略名称时会自动生成 route-N。'}</li>
            <li>{isEnglish ? 'All imported routes are appended; review them in the table before saving.' : '导入的记录会追加到当前列表，保存前可在表格中继续检查和修改。'}</li>
          </ul>
          <Textarea
            className="vr-import-textarea"
            rows={9}
            value={importText}
            spellCheck={false}
            placeholder={'10.0.0.0/24,192.168.1.1,,route-10\n10.1.0.0/16,192.168.1.2,ethernet1/1,route-11\n2001:db8:1::/64,2001:db8::1,,route-12'}
            onChange={(event) => {
              setImportText(event.target.value)
              if (importError) setImportError('')
            }}
          />
          {importError ? <Notice tone="danger">{importError}</Notice> : null}
        </div>
      </Modal>
    </div>
  )
}
