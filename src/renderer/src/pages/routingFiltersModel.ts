/**
 * Routing filter data model and XML mapping.
 *
 * Ported from ClassicRoutingFiltersPage so the native page keeps the exact same
 * XPaths, serialization rules (including preserving unknown XML children and
 * attributes), ordering and validation behavior.
 */
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement } from '../lib/configSchema'

export const DEVICE_NAME = 'localhost.localdomain'
export const FILTERS_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/routing-profile/filters`
export const FILTER_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'routing-profile' },
  { key: 'filters' }
]

export type FilterKind = 'access-list' | 'prefix-list' | 'as-path' | 'community' | 'route-map-bgp' | 'route-map-redist'
export type SimpleKind = 'access-list' | 'prefix-list' | 'as-path' | 'community'
export type TypeUnionKind = 'access-list' | 'prefix-list' | 'community'

export interface FilterScopeDef {
  key: FilterKind
  en: string
  zh: string
  xpath: string
  steps: PathStep[]
}

export const SCOPES: FilterScopeDef[] = [
  { key: 'access-list', en: 'Access List', zh: '访问列表', xpath: `${FILTERS_XPATH}/access-list`, steps: [...FILTER_STEPS, { key: 'access-list' }] },
  { key: 'prefix-list', en: 'Prefix List', zh: '前缀列表', xpath: `${FILTERS_XPATH}/prefix-list`, steps: [...FILTER_STEPS, { key: 'prefix-list' }] },
  { key: 'as-path', en: 'As Path Access List', zh: 'As 路径访问列表', xpath: `${FILTERS_XPATH}/as-path-access-list`, steps: [...FILTER_STEPS, { key: 'as-path-access-list' }] },
  { key: 'community', en: 'Community List', zh: '社区列表', xpath: `${FILTERS_XPATH}/community-list`, steps: [...FILTER_STEPS, { key: 'community-list' }] },
  { key: 'route-map-bgp', en: 'Route Maps BGP', zh: '路由映射 BGP', xpath: `${FILTERS_XPATH}/route-maps/bgp/bgp-entry`, steps: [...FILTER_STEPS, { key: 'route-maps' }, { key: 'bgp' }, { key: 'bgp-entry' }] },
  { key: 'route-map-redist', en: 'Route Maps Redistribution', zh: '路由映射重分发', xpath: `${FILTERS_XPATH}/route-maps/redistribution/redist-entry`, steps: [...FILTER_STEPS, { key: 'route-maps' }, { key: 'redistribution' }, { key: 'redist-entry' }] }
]

export function scopeOf(kind: FilterKind): FilterScopeDef {
  return SCOPES.find((scope) => scope.key === kind) ?? SCOPES[0]
}

export function isTypeUnionKind(kind: FilterKind): kind is TypeUnionKind {
  return kind === 'access-list' || kind === 'prefix-list' || kind === 'community'
}

export function isSimpleKind(kind: FilterKind): kind is SimpleKind {
  return kind === 'access-list' || kind === 'prefix-list' || kind === 'as-path' || kind === 'community'
}

export function isRouteMapKind(kind: FilterKind): boolean {
  return kind === 'route-map-bgp' || kind === 'route-map-redist'
}

/* ------------------------------------------------------------------ */
/* XML helpers                                                         */
/* ------------------------------------------------------------------ */

export function xmlChild(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

export function readLeaf(parent: XmlElement | null | undefined, tag: string): string {
  return xmlChild(parent, tag)?.text?.trim() ?? ''
}

export function setLeaf(parent: XmlElement, tag: string, value: string): void {
  const index = parent.children.findIndex((child) => child.tag === tag)
  if (value === '') {
    parent.children = parent.children.filter((child) => child.tag !== tag)
    return
  }
  if (index >= 0) {
    parent.children[index].text = value
    parent.children = parent.children.filter((child, childIndex) => childIndex === index || child.tag !== tag)
    return
  }
  const child = emptyElement(tag)
  child.text = value
  parent.children.push(child)
}

export function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

export function findXmlPath(root: XmlElement, path: string[]): XmlElement | null {
  let current: XmlElement | null = root
  for (const tag of path) current = xmlChild(current, tag)
  return current
}

export function ensureXmlPath(root: XmlElement, path: string[]): XmlElement {
  let current = root
  for (const tag of path) {
    let next = xmlChild(current, tag)
    if (!next) {
      next = emptyElement(tag)
      current.children.push(next)
    }
    current = next
  }
  return current
}

export function readXmlPath(root: XmlElement, path: string[]): string {
  if (path.length === 0) return root.text.trim()
  const parent = findXmlPath(root, path.slice(0, -1))
  return readLeaf(parent, path[path.length - 1])
}

export function writeXmlPath(root: XmlElement, path: string[], value: string): void {
  if (path.length === 0) {
    root.text = value
    return
  }
  const parent = value === '' ? findXmlPath(root, path.slice(0, -1)) : ensureXmlPath(root, path.slice(0, -1))
  if (!parent) return
  setLeaf(parent, path[path.length - 1], value)
}

export function removeXmlPath(root: XmlElement, path: string[]): void {
  if (path.length === 0) return
  const parent = findXmlPath(root, path.slice(0, -1))
  if (parent) removeChildren(parent, path[path.length - 1])
}

export function readXmlList(root: XmlElement, path: string[]): string[] {
  if (path.length === 0) return []
  const parent = findXmlPath(root, path.slice(0, -1))
  if (!parent) return []
  return parent.children
    .filter((child) => child.tag === path[path.length - 1])
    .map((child) => child.text.trim())
    .filter(Boolean)
}

export function writeXmlList(root: XmlElement, path: string[], values: string[]): void {
  const parent = ensureXmlPath(root, path.slice(0, -1))
  const tag = path[path.length - 1]
  removeChildren(parent, tag)
  for (const value of values.map((item) => item.trim()).filter(Boolean)) {
    const child = emptyElement(tag)
    child.text = value
    parent.children.push(child)
  }
}

export function splitCsv(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}

export function joinCsv(values: string[]): string {
  return values.join(', ')
}

export function sameStrings(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

/* ------------------------------------------------------------------ */
/* Row state                                                           */
/* ------------------------------------------------------------------ */

export interface AccessRowState {
  raw: XmlElement | null
  seq: string
  action: 'deny' | 'permit'
  sourceMode: 'any' | 'entry'
  sourceAddresses: string
  sourceWildcards: string
  sourceExactMatch: boolean
  destinationMode: 'any' | 'entry'
  destinationAddresses: string
  destinationWildcards: string
}

export interface PrefixRowState {
  raw: XmlElement | null
  seq: string
  action: 'deny' | 'permit'
  prefixMode: 'any' | 'entry'
  networks: string
  gte: string
  lte: string
}

export interface AsPathRowState {
  raw: XmlElement | null
  seq: string
  action: 'deny' | 'permit'
  regex: string
}

export interface CommunityRowState {
  raw: XmlElement | null
  seq: string
  action: 'deny' | 'permit'
  values: string[]
}

export type CommunityKind = 'regular' | 'large' | 'extended'

export interface AccessRowsByType {
  ipv4: AccessRowState[]
  ipv6: AccessRowState[]
}

export interface PrefixRowsByType {
  ipv4: PrefixRowState[]
  ipv6: PrefixRowState[]
}

export interface CommunityRowsByType {
  regular: CommunityRowState[]
  large: CommunityRowState[]
  extended: CommunityRowState[]
}

/* ------------------------------------------------------------------ */
/* Route-map field model                                               */
/* ------------------------------------------------------------------ */

export type RmGroup = 'match' | 'set'
export type RmSubgroup = 'general' | 'ipv4' | 'ipv6'

export interface RmOption {
  value: string
  en: string
  zh: string
}

export interface RmFieldDef {
  id: string
  path: string[]
  group: RmGroup
  subgroup: RmSubgroup
  kind: 'text' | 'int' | 'enum' | 'bool' | 'list'
  en: string
  zh: string
  min?: number
  max?: number
  maxlen?: number
  options?: RmOption[]
  numericList?: boolean
}

export const ROUTE_ACTION_OPTIONS: RmOption[] = [
  { value: 'deny', en: 'Deny', zh: '拒绝' },
  { value: 'permit', en: 'Permit', zh: '允许' }
]

const ORIGIN_OPTIONS: RmOption[] = [
  { value: 'none', en: 'None', zh: '无' },
  { value: 'egp', en: 'EGP', zh: 'EGP' },
  { value: 'igp', en: 'IGP', zh: 'IGP' },
  { value: 'incomplete', en: 'Incomplete', zh: '不完整' }
]

const METRIC_ACTION_OPTIONS: RmOption[] = [
  { value: 'set', en: 'Set', zh: '设置' },
  { value: 'add', en: 'Add', zh: '增加' },
  { value: 'subtract', en: 'Subtract', zh: '减少' }
]

const METRIC_TYPE_OPTIONS: RmOption[] = [
  { value: 'type-1', en: 'Type-1', zh: '类型 1' },
  { value: 'type-2', en: 'Type-2', zh: '类型 2' }
]

function rmText(
  id: string,
  path: string[],
  en: string,
  zh: string,
  group: RmGroup,
  subgroup: RmSubgroup = 'general',
  extra: Partial<RmFieldDef> = {}
): RmFieldDef {
  return { id, path, en, zh, group, subgroup, kind: 'text', ...extra }
}

function rmInt(
  id: string,
  path: string[],
  en: string,
  zh: string,
  group: RmGroup,
  subgroup: RmSubgroup = 'general',
  min = 0,
  max = 4294967295,
  extra: Partial<RmFieldDef> = {}
): RmFieldDef {
  return { id, path, en, zh, group, subgroup, kind: 'int', min, max, ...extra }
}

function rmEnum(
  id: string,
  path: string[],
  en: string,
  zh: string,
  group: RmGroup,
  subgroup: RmSubgroup,
  options: RmOption[],
  extra: Partial<RmFieldDef> = {}
): RmFieldDef {
  return { id, path, en, zh, group, subgroup, kind: 'enum', options, ...extra }
}

function rmBool(
  id: string,
  path: string[],
  en: string,
  zh: string,
  group: RmGroup,
  subgroup: RmSubgroup = 'general',
  extra: Partial<RmFieldDef> = {}
): RmFieldDef {
  return { id, path, en, zh, group, subgroup, kind: 'bool', ...extra }
}

function rmList(
  id: string,
  path: string[],
  en: string,
  zh: string,
  group: RmGroup,
  subgroup: RmSubgroup = 'general',
  extra: Partial<RmFieldDef> = {}
): RmFieldDef {
  return { id, path, en, zh, group, subgroup, kind: 'list', ...extra }
}

const BGP_MATCH_BASE: RmFieldDef[] = [
  rmText('match-as-path', ['match', 'as-path-access-list'], 'AS Path Access List', 'AS 路径访问列表', 'match', 'general', { maxlen: 63 }),
  rmText('match-regular-community', ['match', 'regular-community'], 'Regular Community', '常规团体', 'match', 'general', { maxlen: 63 }),
  rmText('match-large-community', ['match', 'large-community'], 'Large Community', '大型团体', 'match', 'general', { maxlen: 63 }),
  rmText('match-extended-community', ['match', 'extended-community'], 'Extended Community', '扩展团体', 'match', 'general', { maxlen: 63 }),
  rmText('match-interface', ['match', 'interface'], 'Interface', '接口', 'match', 'general', { maxlen: 64 }),
  rmEnum('match-origin', ['match', 'origin'], 'Origin', '来源', 'match', 'general', ORIGIN_OPTIONS),
  rmInt('match-metric', ['match', 'metric'], 'Metric', '度量值', 'match', 'general', 0, 4294967295),
  rmInt('match-tag', ['match', 'tag'], 'Tag', '标记', 'match', 'general', 1, 4294967295),
  rmInt('match-local-preference', ['match', 'local-preference'], 'Local Preference', '本地优先级', 'match', 'general', 0, 4294967295),
  rmList('match-peer', ['match', 'peer'], 'Peer', '对等体', 'match', 'general')
]

function matchAddressFields(family: 'ipv4' | 'ipv6', includeRouteSource: boolean): RmFieldDef[] {
  const familyLabel = family === 'ipv4' ? 'IPv4' : 'IPv6'
  const prefix = ['match', family]
  const fields: RmFieldDef[] = [
    rmText(`match-${family}-address-acl`, [...prefix, 'address', 'access-list'], `${familyLabel} Address Access List`, `${familyLabel} 地址访问列表`, 'match', family, { maxlen: 63 }),
    rmText(`match-${family}-address-prefix`, [...prefix, 'address', 'prefix-list'], `${familyLabel} Address Prefix List`, `${familyLabel} 地址前缀列表`, 'match', family, { maxlen: 63 }),
    rmText(`match-${family}-next-hop-acl`, [...prefix, 'next-hop', 'access-list'], `${familyLabel} Next-Hop Access List`, `${familyLabel} 下一跳访问列表`, 'match', family, { maxlen: 63 }),
    rmText(`match-${family}-next-hop-prefix`, [...prefix, 'next-hop', 'prefix-list'], `${familyLabel} Next-Hop Prefix List`, `${familyLabel} 下一跳前缀列表`, 'match', family, { maxlen: 63 })
  ]
  if (includeRouteSource) {
    fields.push(
      rmText(`match-${family}-route-source-acl`, [...prefix, 'route-source', 'access-list'], `${familyLabel} Route Source Access List`, `${familyLabel} 路由源访问列表`, 'match', family, { maxlen: 63 }),
      rmText(`match-${family}-route-source-prefix`, [...prefix, 'route-source', 'prefix-list'], `${familyLabel} Route Source Prefix List`, `${familyLabel} 路由源前缀列表`, 'match', family, { maxlen: 63 })
    )
  }
  return fields
}

function matchDirectAddressFields(familyLabel: string): RmFieldDef[] {
  const label = (en: string, zh: string): string => (familyLabel ? `${familyLabel} ${en}` : en)
  return [
    rmText('match-direct-address-acl', ['match', 'address', 'access-list'], label('Address Access List', '地址访问列表'), familyLabel ? `${familyLabel} 地址访问列表` : '地址访问列表', 'match', 'general', { maxlen: 63 }),
    rmText('match-direct-address-prefix', ['match', 'address', 'prefix-list'], label('Address Prefix List', '地址前缀列表'), familyLabel ? `${familyLabel} 地址前缀列表` : '地址前缀列表', 'match', 'general', { maxlen: 63 }),
    rmText('match-direct-next-hop-acl', ['match', 'next-hop', 'access-list'], label('Next-Hop Access List', '下一跳访问列表'), familyLabel ? `${familyLabel} 下一跳访问列表` : '下一跳访问列表', 'match', 'general', { maxlen: 63 }),
    rmText('match-direct-next-hop-prefix', ['match', 'next-hop', 'prefix-list'], label('Next-Hop Prefix List', '下一跳前缀列表'), familyLabel ? `${familyLabel} 下一跳前缀列表` : '下一跳前缀列表', 'match', 'general', { maxlen: 63 })
  ]
}

function setAddressFields(family: 'ipv4' | 'ipv6'): RmFieldDef[] {
  const familyLabel = family === 'ipv4' ? 'IPv4' : 'IPv6'
  return [
    rmText(`set-${family}-source-address`, ['set', family, 'source-address'], `${familyLabel} Source Address`, `${familyLabel} 源地址`, 'set', family, { maxlen: 128 }),
    rmList(`set-${family}-next-hop`, ['set', family, 'next-hop'], `${familyLabel} Next-Hop`, `${familyLabel} 下一跳`, 'set', family)
  ]
}

const BGP_SET_BASE: RmFieldDef[] = [
  rmInt('set-aggregator-as', ['set', 'aggregator', 'as'], 'Aggregator AS', '聚合器 AS', 'set', 'general', 1, 4294967295),
  rmText('set-aggregator-router-id', ['set', 'aggregator', 'router-id'], 'Router ID', '路由器 ID', 'set', 'general'),
  rmInt('set-tag', ['set', 'tag'], 'Tag', '标记', 'set', 'general', 1, 4294967295),
  rmInt('set-local-preference', ['set', 'local-preference'], 'Local Preference', '本地优先级', 'set', 'general', 0, 4294967295),
  rmInt('set-weight', ['set', 'weight'], 'Weight', '权重', 'set', 'general', 0, 4294967295),
  rmEnum('set-origin', ['set', 'origin'], 'Origin', '来源', 'set', 'general', ORIGIN_OPTIONS),
  rmBool('set-atomic-aggregate', ['set', 'atomic-aggregate'], 'Atomic Aggregate', '原子聚合', 'set', 'general'),
  rmInt('set-metric-value', ['set', 'metric', 'value'], 'Metric Value', '度量值', 'set', 'general', 0, 4294967295),
  rmEnum('set-metric-action', ['set', 'metric', 'action'], 'Metric Action', '度量操作', 'set', 'general', METRIC_ACTION_OPTIONS),
  rmText('set-originator-id', ['set', 'originator-id'], 'Originator ID', '发起者 ID', 'set', 'general'),
  rmList('set-aspath-prepend', ['set', 'aspath-prepend', 'member'], 'AS Path Prepend', 'AS 路径前置', 'set', 'general', { numericList: true, min: 1, max: 4294967295 }),
  rmList('set-regular-community', ['set', 'regular-community', 'member'], 'Regular Community', '常规团体', 'set', 'general'),
  rmList('set-large-community', ['set', 'large-community', 'member'], 'Large Community', '大型团体', 'set', 'general')
]

export const BGP_ROUTE_MAP_FIELDS: RmFieldDef[] = [
  ...BGP_MATCH_BASE,
  ...matchAddressFields('ipv4', true),
  ...matchAddressFields('ipv6', false),
  ...BGP_SET_BASE,
  ...setAddressFields('ipv4'),
  ...setAddressFields('ipv6'),
  rmBool('set-ipv6-nexthop-prefer-global', ['set', 'ipv6-nexthop-prefer-global'], 'IPv6 Nexthop Prefer Global Address', 'IPv6 下一跳优先全局地址', 'set', 'general'),
  rmList('set-aspath-exclude', ['set', 'aspath-exclude', 'member'], 'AS Path Exclude', 'AS 路径排除', 'set', 'general', { numericList: true, min: 1, max: 4294967295 }),
  rmBool('set-overwrite-regular-community', ['set', 'overwrite-regular-community'], 'Overwrite Regular Community', '覆盖常规团体', 'set', 'general'),
  rmBool('set-overwrite-large-community', ['set', 'overwrite-large-community'], 'Overwrite Large Community', '覆盖大型团体', 'set', 'general'),
  rmText('set-remove-regular-community', ['set', 'remove-regular-community'], 'Delete Regular Community', '删除常规团体', 'set', 'general', { maxlen: 63 }),
  rmText('set-remove-large-community', ['set', 'remove-large-community'], 'Delete Large Community', '删除大型团体', 'set', 'general', { maxlen: 63 })
]

export const REDIST_SOURCES = ['bgp', 'ospf', 'ospfv3', 'rip', 'connected-static'] as const
export const REDIST_DESTS: Record<string, string[]> = {
  bgp: ['ospf', 'ospfv3', 'rip', 'rib'],
  ospf: ['bgp', 'rip', 'rib'],
  ospfv3: ['bgp', 'rib'],
  rip: ['bgp', 'ospf', 'rib'],
  'connected-static': ['bgp', 'ospf', 'ospfv3', 'rip', 'rib']
}
export const PROTOCOL_LABELS: Record<string, { en: string; zh: string }> = {
  bgp: { en: 'BGP', zh: 'BGP' },
  ospf: { en: 'OSPF', zh: 'OSPF' },
  ospfv3: { en: 'OSPFv3', zh: 'OSPFv3' },
  rip: { en: 'RIP', zh: 'RIP' },
  'connected-static': { en: 'Connected/Static', zh: '直连/静态' },
  rib: { en: 'RIB', zh: 'RIB' }
}

export function redistFields(source: string, dest: string): RmFieldDef[] {
  const fields: RmFieldDef[] = []
  if (source === 'bgp') {
    fields.push(...BGP_MATCH_BASE)
    if (dest === 'ospf' || dest === 'rip') fields.push(...matchAddressFields('ipv4', true))
    else if (dest === 'ospfv3') fields.push(...matchAddressFields('ipv6', false))
    else if (dest === 'rib') fields.push(...matchAddressFields('ipv4', true), ...matchAddressFields('ipv6', false))
  } else if (source === 'connected-static') {
    fields.push(
      rmText('match-interface', ['match', 'interface'], 'Interface', '接口', 'match', 'general', { maxlen: 64 }),
      rmInt('match-metric', ['match', 'metric'], 'Metric', '度量值', 'match', 'general', 0, 4294967295)
    )
    if (dest === 'ospf' || dest === 'rip') fields.push(...matchAddressFields('ipv4', false))
    else if (dest === 'ospfv3') fields.push(...matchAddressFields('ipv6', false))
    else if (dest === 'bgp' || dest === 'rib') fields.push(...matchAddressFields('ipv4', false), ...matchAddressFields('ipv6', false))
  } else {
    fields.push(
      rmText('match-interface', ['match', 'interface'], 'Interface', '接口', 'match', 'general', { maxlen: 64 }),
      rmInt('match-metric', ['match', 'metric'], 'Metric', '度量值', 'match', 'general', 0, 4294967295),
      rmInt('match-tag', ['match', 'tag'], 'Tag', '标记', 'match', 'general', 1, 4294967295)
    )
    fields.push(...matchDirectAddressFields(source === 'ospfv3' ? 'IPv6' : ''))
  }

  if (dest === 'bgp') {
    fields.push(...BGP_SET_BASE)
    if (source === 'ospf' || source === 'rip') fields.push(...setAddressFields('ipv4'))
    else if (source === 'ospfv3') fields.push(...setAddressFields('ipv6'))
    else if (source === 'connected-static') fields.push(...setAddressFields('ipv4'), ...setAddressFields('ipv6'))
  } else if (dest === 'ospf' || dest === 'ospfv3') {
    fields.push(
      rmInt('set-metric-value', ['set', 'metric', 'value'], 'Metric Value', '度量值', 'set', 'general', 0, 4294967295),
      rmEnum('set-metric-action', ['set', 'metric', 'action'], 'Metric Action', '度量操作', 'set', 'general', METRIC_ACTION_OPTIONS),
      rmEnum('set-metric-type', ['set', 'metric-type'], 'Metric Type', '度量类型', 'set', 'general', METRIC_TYPE_OPTIONS),
      rmInt('set-tag', ['set', 'tag'], 'Tag', '标记', 'set', 'general', 1, 4294967295)
    )
  } else if (dest === 'rip') {
    fields.push(
      rmInt('set-metric-value', ['set', 'metric', 'value'], 'Metric Value', '度量值', 'set', 'general', 0, 4294967295),
      rmEnum('set-metric-action', ['set', 'metric', 'action'], 'Metric Action', '度量操作', 'set', 'general', METRIC_ACTION_OPTIONS),
      rmList('set-next-hop', ['set', 'next-hop'], 'Next-Hop', '下一跳', 'set', 'general'),
      rmInt('set-tag', ['set', 'tag'], 'Tag', '标记', 'set', 'general', 1, 4294967295)
    )
  } else if (dest === 'rib') {
    fields.push(rmText('set-source-address', ['set', 'source-address'], 'Source Address', '源地址', 'set', 'general'))
  }
  return fields
}

/* ------------------------------------------------------------------ */
/* Row parsing and serialization                                       */
/* ------------------------------------------------------------------ */

export function nextSequence(values: string[]): string {
  const numbers = values
    .map((value) => Number.parseInt(value, 10))
    .filter((value) => Number.isFinite(value) && value > 0)
  const max = numbers.length > 0 ? Math.max(...numbers) : 0
  const candidate = max === 0 ? 10 : max + 10
  if (candidate <= 65535) return String(candidate)
  for (let value = 1; value <= 65535; value += 1) {
    if (!numbers.includes(value)) return String(value)
  }
  return '65535'
}

interface AddressSpecState {
  mode: 'any' | 'entry'
  addresses: string[]
  wildcards: string[]
  exactMatch: boolean
}

function readAddressSpec(container: XmlElement | null): AddressSpecState {
  const entry = xmlChild(container, 'entry')
  if (entry) {
    return {
      mode: 'entry',
      addresses: readXmlList(entry, ['address']),
      wildcards: readXmlList(entry, ['wildcard']),
      exactMatch: readLeaf(entry, 'exact-match') === 'yes'
    }
  }
  return { mode: 'any', addresses: [], wildcards: [], exactMatch: false }
}

function readAccessRow(raw: XmlElement, _ipv6: boolean): AccessRowState {
  const source = readAddressSpec(xmlChild(raw, 'source-address'))
  const destination = readAddressSpec(xmlChild(raw, 'destination-address'))
  return {
    raw,
    seq: raw.attributes.name ?? '',
    action: readLeaf(raw, 'action') === 'permit' ? 'permit' : 'deny',
    sourceMode: source.mode,
    sourceAddresses: joinCsv(source.addresses),
    sourceWildcards: joinCsv(source.wildcards),
    sourceExactMatch: source.exactMatch,
    destinationMode: destination.mode,
    destinationAddresses: joinCsv(destination.addresses),
    destinationWildcards: joinCsv(destination.wildcards)
  }
}

function readAccessRows(branch: XmlElement | null, ipv6: boolean): AccessRowState[] {
  const array = xmlChild(branch, ipv6 ? 'ipv6-entry' : 'ipv4-entry')
  return (array?.children ?? []).filter((child) => child.tag === 'entry').map((raw) => readAccessRow(raw, ipv6))
}

export function newAccessRow(rows: AccessRowState[]): AccessRowState {
  return {
    raw: null,
    seq: nextSequence(rows.map((row) => row.seq)),
    action: 'deny',
    sourceMode: 'any',
    sourceAddresses: '',
    sourceWildcards: '',
    sourceExactMatch: false,
    destinationMode: 'any',
    destinationAddresses: '',
    destinationWildcards: ''
  }
}

function applyAddressContainer(
  entry: XmlElement,
  containerTag: string,
  mode: 'any' | 'entry',
  addresses: string[],
  wildcards: string[],
  exactMatch: boolean,
  ipv6: boolean
): void {
  let container = xmlChild(entry, containerTag)
  if (!container) {
    if (mode === 'any') return
    container = emptyElement(containerTag)
    entry.children.push(container)
  }
  if (mode === 'any') {
    removeChildren(container, 'entry')
    setLeaf(container, 'address', 'any')
    return
  }
  removeChildren(container, 'address')
  let entryNode = xmlChild(container, 'entry')
  if (!entryNode) {
    entryNode = emptyElement('entry')
    container.children.push(entryNode)
  }
  writeXmlList(entryNode, ['address'], addresses)
  if (ipv6) {
    if (exactMatch) setLeaf(entryNode, 'exact-match', 'yes')
    else removeChildren(entryNode, 'exact-match')
  } else {
    writeXmlList(entryNode, ['wildcard'], wildcards)
  }
}

function applyAccessRow(row: AccessRowState, ipv6: boolean): XmlElement {
  const entry = row.raw ? cloneElement(row.raw) : emptyElement('entry', { name: row.seq })
  entry.attributes.name = row.seq
  setLeaf(entry, 'action', row.action)
  applyAddressContainer(entry, 'source-address', row.sourceMode, splitCsv(row.sourceAddresses), splitCsv(row.sourceWildcards), row.sourceExactMatch, ipv6)
  if (!ipv6) {
    applyAddressContainer(entry, 'destination-address', row.destinationMode, splitCsv(row.destinationAddresses), splitCsv(row.destinationWildcards), false, false)
  }
  return entry
}

function readPrefixRow(raw: XmlElement): PrefixRowState {
  const prefix = xmlChild(raw, 'prefix')
  const entry = xmlChild(prefix, 'entry')
  return {
    raw,
    seq: raw.attributes.name ?? '',
    action: readLeaf(raw, 'action') === 'permit' ? 'permit' : 'deny',
    prefixMode: entry ? 'entry' : 'any',
    networks: entry ? joinCsv(readXmlList(entry, ['network'])) : '',
    gte: readLeaf(entry, 'greater-than-or-equal'),
    lte: readLeaf(entry, 'less-than-or-equal')
  }
}

function readPrefixRows(branch: XmlElement | null, ipv6: boolean): PrefixRowState[] {
  const array = xmlChild(branch, ipv6 ? 'ipv6-entry' : 'ipv4-entry')
  return (array?.children ?? []).filter((child) => child.tag === 'entry').map((raw) => readPrefixRow(raw))
}

export function newPrefixRow(rows: PrefixRowState[]): PrefixRowState {
  return {
    raw: null,
    seq: nextSequence(rows.map((row) => row.seq)),
    action: 'deny',
    prefixMode: 'any',
    networks: '',
    gte: '',
    lte: ''
  }
}

function applyPrefixRow(row: PrefixRowState): XmlElement {
  const entry = row.raw ? cloneElement(row.raw) : emptyElement('entry', { name: row.seq })
  entry.attributes.name = row.seq
  setLeaf(entry, 'action', row.action)
  let prefix = xmlChild(entry, 'prefix')
  if (row.prefixMode === 'any') {
    if (prefix) {
      removeChildren(prefix, 'entry')
      setLeaf(prefix, 'network', 'any')
    }
  } else {
    if (!prefix) {
      prefix = emptyElement('prefix')
      entry.children.push(prefix)
    }
    removeChildren(prefix, 'network')
    let prefixEntry = xmlChild(prefix, 'entry')
    if (!prefixEntry) {
      prefixEntry = emptyElement('entry')
      prefix.children.push(prefixEntry)
    }
    writeXmlList(prefixEntry, ['network'], splitCsv(row.networks))
    if (row.gte.trim()) setLeaf(prefixEntry, 'greater-than-or-equal', row.gte.trim())
    else removeChildren(prefixEntry, 'greater-than-or-equal')
    if (row.lte.trim()) setLeaf(prefixEntry, 'less-than-or-equal', row.lte.trim())
    else removeChildren(prefixEntry, 'less-than-or-equal')
  }
  return entry
}

function readAsPathRow(raw: XmlElement): AsPathRowState {
  return {
    raw,
    seq: raw.attributes.name ?? '',
    action: readLeaf(raw, 'action') === 'permit' ? 'permit' : 'deny',
    regex: readLeaf(raw, 'aspath-regex')
  }
}

function readAsPathRows(container: XmlElement | null): AsPathRowState[] {
  return (container?.children ?? []).filter((child) => child.tag === 'entry').map((raw) => readAsPathRow(raw))
}

export function newAsPathRow(rows: AsPathRowState[]): AsPathRowState {
  return { raw: null, seq: nextSequence(rows.map((row) => row.seq)), action: 'deny', regex: '' }
}

function applyAsPathRow(row: AsPathRowState): XmlElement {
  const entry = row.raw ? cloneElement(row.raw) : emptyElement('entry', { name: row.seq })
  entry.attributes.name = row.seq
  setLeaf(entry, 'action', row.action)
  setLeaf(entry, 'aspath-regex', row.regex.trim())
  return entry
}

export const COMMUNITY_BRANCHES: Record<CommunityKind, { branch: string; array: string; valuesTag: string }> = {
  regular: { branch: 'regular', array: 'regular-entry', valuesTag: 'community' },
  large: { branch: 'large', array: 'large-entry', valuesTag: 'lc-regex' },
  extended: { branch: 'extended', array: 'extended-entry', valuesTag: 'ec-regex' }
}

function readCommunityRow(raw: XmlElement, kind: CommunityKind): CommunityRowState {
  return {
    raw,
    seq: raw.attributes.name ?? '',
    action: readLeaf(raw, 'action') === 'permit' ? 'permit' : 'deny',
    values: readXmlList(raw, [COMMUNITY_BRANCHES[kind].valuesTag, 'member'])
  }
}

function readCommunityRows(branch: XmlElement | null, kind: CommunityKind): CommunityRowState[] {
  const array = xmlChild(branch, COMMUNITY_BRANCHES[kind].array)
  return (array?.children ?? []).filter((child) => child.tag === 'entry').map((raw) => readCommunityRow(raw, kind))
}

export function newCommunityRow(rows: CommunityRowState[]): CommunityRowState {
  return { raw: null, seq: nextSequence(rows.map((row) => row.seq)), action: 'deny', values: [] }
}

function applyCommunityRow(row: CommunityRowState, kind: CommunityKind): XmlElement {
  const entry = row.raw ? cloneElement(row.raw) : emptyElement('entry', { name: row.seq })
  entry.attributes.name = row.seq
  setLeaf(entry, 'action', row.action)
  writeXmlList(entry, [COMMUNITY_BRANCHES[kind].valuesTag, 'member'], row.values)
  return entry
}

/* ------------------------------------------------------------------ */
/* Route-map entry state                                               */
/* ------------------------------------------------------------------ */

export interface RouteMapEntryState {
  raw: XmlElement | null
  seq: string
  action: 'deny' | 'permit'
  description: string
  values: Record<string, string>
  lists: Record<string, string[]>
  initialValues: Record<string, string>
  initialLists: Record<string, string[]>
}

export interface RedistPairState {
  source: string
  dest: string
  entries: RouteMapEntryState[]
}

function emptyFieldValues(fields: RmFieldDef[]): { values: Record<string, string>; lists: Record<string, string[]> } {
  const values: Record<string, string> = {}
  const lists: Record<string, string[]> = {}
  for (const field of fields) {
    if (field.kind === 'list') lists[field.id] = []
    else values[field.id] = field.kind === 'bool' ? 'no' : ''
  }
  return { values, lists }
}

function readRouteMapEntry(raw: XmlElement, fields: RmFieldDef[]): RouteMapEntryState {
  const values: Record<string, string> = {}
  const lists: Record<string, string[]> = {}
  for (const field of fields) {
    if (field.kind === 'list') lists[field.id] = readXmlList(raw, field.path)
    else if (field.kind === 'bool') values[field.id] = readXmlPath(raw, field.path) === 'yes' ? 'yes' : 'no'
    else values[field.id] = readXmlPath(raw, field.path)
  }
  const initialValues = { ...values }
  const initialLists: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(lists)) initialLists[key] = [...value]
  return {
    raw,
    seq: raw.attributes.name ?? '',
    action: readLeaf(raw, 'action') === 'permit' ? 'permit' : 'deny',
    description: readLeaf(raw, 'description'),
    values,
    lists,
    initialValues,
    initialLists
  }
}

export function newRouteMapEntry(fields: RmFieldDef[], seq: string): RouteMapEntryState {
  const { values, lists } = emptyFieldValues(fields)
  return {
    raw: null,
    seq,
    action: 'deny',
    description: '',
    values,
    lists,
    initialValues: { ...values },
    initialLists: Object.fromEntries(Object.entries(lists).map(([key, value]) => [key, [...value]]))
  }
}

function applyRouteMapEntry(state: RouteMapEntryState, fields: RmFieldDef[]): XmlElement {
  const entry = state.raw ? cloneElement(state.raw) : emptyElement('entry', { name: state.seq })
  entry.attributes.name = state.seq
  setLeaf(entry, 'action', state.action)
  if (state.description.trim()) setLeaf(entry, 'description', state.description.trim())
  else removeChildren(entry, 'description')

  for (const field of fields) {
    if (field.kind === 'list') {
      const next = state.lists[field.id] ?? []
      const initial = state.initialLists[field.id] ?? []
      if (state.raw ? !sameStrings(next, initial) : next.length > 0) writeXmlList(entry, field.path, next)
    } else if (field.kind === 'bool') {
      const next = state.values[field.id] === 'yes' ? 'yes' : 'no'
      const initial = state.initialValues[field.id] === 'yes' ? 'yes' : 'no'
      if (state.raw ? next !== initial : next === 'yes') writeXmlPath(entry, field.path, next)
    } else {
      const next = (state.values[field.id] ?? '').trim()
      const initial = (state.initialValues[field.id] ?? '').trim()
      if (state.raw ? next !== initial : next !== '') {
        if (next === '') removeXmlPath(entry, field.path)
        else writeXmlPath(entry, field.path, next)
      }
    }
  }
  return entry
}

function readRouteMapEntries(container: XmlElement | null, fields: RmFieldDef[]): RouteMapEntryState[] {
  return (container?.children ?? []).filter((child) => child.tag === 'entry').map((raw) => readRouteMapEntry(raw, fields))
}

export function parseRedistPairs(entry: XmlElement): RedistPairState[] {
  const pairs: RedistPairState[] = []
  const choice = xmlChild(entry, 'choice')
  if (!choice) return pairs
  for (const source of REDIST_SOURCES) {
    const sourceNode = xmlChild(choice, source)
    if (!sourceNode) continue
    const destChoice = xmlChild(sourceNode, 'choice')
    if (!destChoice) continue
    for (const dest of REDIST_DESTS[source]) {
      const destNode = xmlChild(destChoice, dest)
      if (!destNode) continue
      const routeMap = xmlChild(destNode, 'route-map')
      pairs.push({
        source,
        dest,
        entries: readRouteMapEntries(routeMap, redistFields(source, dest))
      })
    }
  }
  return pairs
}

/* ------------------------------------------------------------------ */
/* Editor state                                                        */
/* ------------------------------------------------------------------ */

export interface FilterEditor {
  kind: FilterKind
  isNew: boolean
  originalName: string
  name: string
  description: string
  type: string
  typeTouched: boolean
  entry: XmlElement | null
  accessRows: AccessRowsByType
  prefixRows: PrefixRowsByType
  asPathRows: AsPathRowState[]
  communityRows: CommunityRowsByType
  routeEntries: RouteMapEntryState[]
  pairs: RedistPairState[]
}

export function emptyEditor(kind: FilterKind): FilterEditor {
  return {
    kind,
    isNew: true,
    originalName: '',
    name: '',
    description: '',
    type: kind === 'community' ? 'regular' : 'ipv4',
    typeTouched: false,
    entry: null,
    accessRows: { ipv4: [], ipv6: [] },
    prefixRows: { ipv4: [], ipv6: [] },
    asPathRows: [],
    communityRows: { regular: [], large: [], extended: [] },
    routeEntries: [],
    pairs: []
  }
}

function readTypeSelection(entry: XmlElement, candidates: string[], fallback: string): string {
  const type = xmlChild(entry, 'type')
  return candidates.find((candidate) => xmlChild(type, candidate) !== null) ?? fallback
}

export function makeEditor(kind: FilterKind, entry: XmlElement, isNew: boolean): FilterEditor {
  const base: FilterEditor = {
    kind,
    isNew,
    originalName: isNew ? '' : entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    description: readLeaf(entry, 'description'),
    type: kind === 'community' ? 'regular' : 'ipv4',
    typeTouched: false,
    entry: cloneElement(entry),
    accessRows: { ipv4: [], ipv6: [] },
    prefixRows: { ipv4: [], ipv6: [] },
    asPathRows: [],
    communityRows: { regular: [], large: [], extended: [] },
    routeEntries: [],
    pairs: []
  }
  const typeNode = xmlChild(entry, 'type')
  if (kind === 'access-list') {
    base.type = readTypeSelection(entry, ['ipv4', 'ipv6'], 'ipv4')
    base.accessRows = {
      ipv4: readAccessRows(xmlChild(typeNode, 'ipv4'), false),
      ipv6: readAccessRows(xmlChild(typeNode, 'ipv6'), true)
    }
  } else if (kind === 'prefix-list') {
    base.type = readTypeSelection(entry, ['ipv4', 'ipv6'], 'ipv4')
    base.prefixRows = {
      ipv4: readPrefixRows(xmlChild(typeNode, 'ipv4'), false),
      ipv6: readPrefixRows(xmlChild(typeNode, 'ipv6'), true)
    }
  } else if (kind === 'as-path') {
    base.asPathRows = readAsPathRows(xmlChild(entry, 'aspath-entry'))
  } else if (kind === 'community') {
    base.type = readTypeSelection(entry, ['regular', 'large', 'extended'], 'regular')
    base.communityRows = {
      regular: readCommunityRows(xmlChild(typeNode, 'regular'), 'regular'),
      large: readCommunityRows(xmlChild(typeNode, 'large'), 'large'),
      extended: readCommunityRows(xmlChild(typeNode, 'extended'), 'extended')
    }
  } else if (kind === 'route-map-bgp') {
    base.routeEntries = readRouteMapEntries(xmlChild(entry, 'route-map'), BGP_ROUTE_MAP_FIELDS)
  } else if (kind === 'route-map-redist') {
    base.pairs = parseRedistPairs(entry)
  }
  return base
}

function buildBaseEntry(editor: FilterEditor): XmlElement {
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  if (editor.description.trim()) setLeaf(entry, 'description', editor.description.trim())
  else removeChildren(entry, 'description')
  return entry
}

function updateTypeBranch<T>(
  typeNode: XmlElement,
  branchTag: string,
  arrayTag: string,
  rows: T[],
  rowToXml: (row: T) => XmlElement,
  existed: boolean
): void {
  if (!existed && rows.length === 0) return
  let branch = xmlChild(typeNode, branchTag)
  if (!branch) {
    branch = emptyElement(branchTag)
    typeNode.children.push(branch)
  }
  let array = xmlChild(branch, arrayTag)
  if (!array) {
    array = emptyElement(arrayTag)
    branch.children.push(array)
  }
  const others = array.children.filter((child) => child.tag !== 'entry')
  array.children = [...others, ...rows.map(rowToXml)]
}

function buildAccessEntry(editor: FilterEditor): XmlElement {
  const entry = buildBaseEntry(editor)
  const rawType = xmlChild(editor.entry, 'type')
  const hasRows = editor.accessRows.ipv4.length > 0 || editor.accessRows.ipv6.length > 0
  if (!rawType && !hasRows && !editor.typeTouched) return entry
  let typeNode = xmlChild(entry, 'type')
  if (!typeNode) {
    typeNode = emptyElement('type')
    entry.children.push(typeNode)
  }
  if (editor.typeTouched) {
    const keep = editor.type === 'ipv6' ? 'ipv6' : 'ipv4'
    removeChildren(typeNode, keep === 'ipv4' ? 'ipv6' : 'ipv4')
    if (keep === 'ipv6') {
      updateTypeBranch(typeNode, 'ipv6', 'ipv6-entry', editor.accessRows.ipv6, (row: AccessRowState) => applyAccessRow(row, true), true)
    } else {
      updateTypeBranch(typeNode, 'ipv4', 'ipv4-entry', editor.accessRows.ipv4, (row: AccessRowState) => applyAccessRow(row, false), true)
    }
  } else {
    updateTypeBranch(typeNode, 'ipv4', 'ipv4-entry', editor.accessRows.ipv4, (row: AccessRowState) => applyAccessRow(row, false), xmlChild(rawType, 'ipv4') !== null)
    updateTypeBranch(typeNode, 'ipv6', 'ipv6-entry', editor.accessRows.ipv6, (row: AccessRowState) => applyAccessRow(row, true), xmlChild(rawType, 'ipv6') !== null)
  }
  return entry
}

function buildPrefixEntry(editor: FilterEditor): XmlElement {
  const entry = buildBaseEntry(editor)
  const rawType = xmlChild(editor.entry, 'type')
  const hasRows = editor.prefixRows.ipv4.length > 0 || editor.prefixRows.ipv6.length > 0
  if (!rawType && !hasRows && !editor.typeTouched) return entry
  let typeNode = xmlChild(entry, 'type')
  if (!typeNode) {
    typeNode = emptyElement('type')
    entry.children.push(typeNode)
  }
  if (editor.typeTouched) {
    const keep = editor.type === 'ipv6' ? 'ipv6' : 'ipv4'
    removeChildren(typeNode, keep === 'ipv4' ? 'ipv6' : 'ipv4')
    if (keep === 'ipv6') updateTypeBranch(typeNode, 'ipv6', 'ipv6-entry', editor.prefixRows.ipv6, applyPrefixRow, true)
    else updateTypeBranch(typeNode, 'ipv4', 'ipv4-entry', editor.prefixRows.ipv4, applyPrefixRow, true)
  } else {
    updateTypeBranch(typeNode, 'ipv4', 'ipv4-entry', editor.prefixRows.ipv4, applyPrefixRow, xmlChild(rawType, 'ipv4') !== null)
    updateTypeBranch(typeNode, 'ipv6', 'ipv6-entry', editor.prefixRows.ipv6, applyPrefixRow, xmlChild(rawType, 'ipv6') !== null)
  }
  return entry
}

function buildAsPathEntry(editor: FilterEditor): XmlElement {
  const entry = buildBaseEntry(editor)
  const existed = xmlChild(editor.entry, 'aspath-entry') !== null
  if (existed || editor.asPathRows.length > 0) {
    let container = xmlChild(entry, 'aspath-entry')
    if (!container) {
      container = emptyElement('aspath-entry')
      entry.children.push(container)
    }
    container.children = [
      ...container.children.filter((child) => child.tag !== 'entry'),
      ...editor.asPathRows.map(applyAsPathRow)
    ]
  }
  return entry
}

function buildCommunityEntry(editor: FilterEditor): XmlElement {
  const entry = buildBaseEntry(editor)
  const rawType = xmlChild(editor.entry, 'type')
  const hasRows = editor.communityRows.regular.length > 0 || editor.communityRows.large.length > 0 || editor.communityRows.extended.length > 0
  if (!rawType && !hasRows && !editor.typeTouched) return entry
  let typeNode = xmlChild(entry, 'type')
  if (!typeNode) {
    typeNode = emptyElement('type')
    entry.children.push(typeNode)
  }
  if (editor.typeTouched) {
    const keep: CommunityKind = editor.type === 'large' ? 'large' : editor.type === 'extended' ? 'extended' : 'regular'
    for (const kind of ['regular', 'large', 'extended'] as CommunityKind[]) {
      if (kind !== keep) removeChildren(typeNode, COMMUNITY_BRANCHES[kind].branch)
    }
    const branch = COMMUNITY_BRANCHES[keep]
    updateTypeBranch(
      typeNode,
      branch.branch,
      branch.array,
      editor.communityRows[keep],
      (row: CommunityRowState) => applyCommunityRow(row, keep),
      true
    )
  } else {
    for (const kind of ['regular', 'large', 'extended'] as CommunityKind[]) {
      const branch = COMMUNITY_BRANCHES[kind]
      updateTypeBranch(
        typeNode,
        branch.branch,
        branch.array,
        editor.communityRows[kind],
        (row: CommunityRowState) => applyCommunityRow(row, kind),
        xmlChild(rawType, branch.branch) !== null
      )
    }
  }
  return entry
}

function buildBgpRouteMapEntry(editor: FilterEditor): XmlElement {
  const entry = buildBaseEntry(editor)
  const existed = xmlChild(editor.entry, 'route-map') !== null
  if (existed || editor.routeEntries.length > 0) {
    let container = xmlChild(entry, 'route-map')
    if (!container) {
      container = emptyElement('route-map')
      entry.children.push(container)
    }
    container.children = [
      ...container.children.filter((child) => child.tag !== 'entry'),
      ...editor.routeEntries.map((routeEntry) => applyRouteMapEntry(routeEntry, BGP_ROUTE_MAP_FIELDS))
    ]
  }
  return entry
}

function buildRedistRouteMapEntry(editor: FilterEditor): XmlElement {
  const entry = buildBaseEntry(editor)
  const rawChoice = xmlChild(editor.entry, 'choice')
  const pairsBySource = new Map<string, Map<string, RouteMapEntryState[]>>()
  for (const pair of editor.pairs) {
    const byDest = pairsBySource.get(pair.source) ?? new Map<string, RouteMapEntryState[]>()
    byDest.set(pair.dest, pair.entries)
    pairsBySource.set(pair.source, byDest)
  }
  if (!rawChoice && pairsBySource.size === 0) return entry
  let choice = xmlChild(entry, 'choice')
  if (!choice) {
    choice = emptyElement('choice')
    entry.children.push(choice)
  }
  const wantedSources = new Set(pairsBySource.keys())
  choice.children = choice.children.filter((child) => !REDIST_SOURCES.includes(child.tag as (typeof REDIST_SOURCES)[number]) || wantedSources.has(child.tag))

  for (const source of REDIST_SOURCES) {
    const byDest = pairsBySource.get(source)
    if (!byDest) continue
    let sourceNode = xmlChild(choice, source)
    if (!sourceNode) {
      sourceNode = emptyElement(source)
      choice.children.push(sourceNode)
    }
    let destChoice = xmlChild(sourceNode, 'choice')
    if (!destChoice) {
      destChoice = emptyElement('choice')
      sourceNode.children.push(destChoice)
    }
    const wantedDests = new Set(byDest.keys())
    destChoice.children = destChoice.children.filter((child) => !REDIST_DESTS[source].includes(child.tag) || wantedDests.has(child.tag))
    for (const dest of REDIST_DESTS[source]) {
      const entries = byDest.get(dest)
      if (!entries) continue
      let destNode = xmlChild(destChoice, dest)
      if (!destNode) {
        destNode = emptyElement(dest)
        destChoice.children.push(destNode)
      }
      let routeMap = xmlChild(destNode, 'route-map')
      if (entries.length > 0 || routeMap) {
        if (!routeMap) {
          routeMap = emptyElement('route-map')
          destNode.children.push(routeMap)
        }
        routeMap.children = [
          ...routeMap.children.filter((child) => child.tag !== 'entry'),
          ...entries.map((routeEntry) => applyRouteMapEntry(routeEntry, redistFields(source, dest)))
        ]
        if (entries.length === 0 && routeMap.children.length === 0 && routeMap.text === '') {
          destNode.children = destNode.children.filter((child) => child !== routeMap)
        }
      }
      if (destNode.children.length === 0 && destNode.text === '') {
        destChoice.children = destChoice.children.filter((child) => child !== destNode)
      }
    }
    if (destChoice.children.length === 0 && destChoice.text === '') {
      sourceNode.children = sourceNode.children.filter((child) => child !== destChoice)
    }
    if (sourceNode.children.length === 0 && sourceNode.text === '') {
      choice.children = choice.children.filter((child) => child !== sourceNode)
    }
  }
  if (choice.children.length === 0 && choice.text === '') {
    entry.children = entry.children.filter((child) => child !== choice)
  }
  return entry
}

export function buildEntry(editor: FilterEditor): XmlElement {
  if (editor.kind === 'access-list') return buildAccessEntry(editor)
  if (editor.kind === 'prefix-list') return buildPrefixEntry(editor)
  if (editor.kind === 'as-path') return buildAsPathEntry(editor)
  if (editor.kind === 'community') return buildCommunityEntry(editor)
  if (editor.kind === 'route-map-bgp') return buildBgpRouteMapEntry(editor)
  return buildRedistRouteMapEntry(editor)
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

function validateUniqueSequences(values: string[], context: string, isEnglish: boolean): string | null {
  const seen = new Set<string>()
  for (const raw of values) {
    const value = raw.trim()
    if (!/^\d+$/.test(value)) {
      return isEnglish ? `${context}: enter a sequence number between 1 and 65535.` : `${context}：请输入 1–65535 的序号。`
    }
    const number = Number(value)
    if (number < 1 || number > 65535) {
      return isEnglish ? `${context}: sequence numbers must be between 1 and 65535.` : `${context}：序号必须在 1–65535 之间。`
    }
    const key = String(number)
    if (seen.has(key)) {
      return isEnglish ? `${context}: duplicate sequence number ${key}.` : `${context}：序号 ${key} 重复。`
    }
    seen.add(key)
  }
  return null
}

function validateNumberRange(
  value: string,
  min: number,
  max: number,
  context: string,
  fieldLabel: string,
  isEnglish: boolean
): string | null {
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (!/^\d+$/.test(trimmed)) {
    return isEnglish ? `${context}: ${fieldLabel} must be a number.` : `${context}：${fieldLabel}必须是数字。`
  }
  const number = Number(trimmed)
  if (number < min || number > max) {
    return isEnglish ? `${context}: ${fieldLabel} must be between ${min} and ${max}.` : `${context}：${fieldLabel}必须在 ${min}–${max} 之间。`
  }
  return null
}

function validateRmEntryFields(entry: RouteMapEntryState, fields: RmFieldDef[], context: string, isEnglish: boolean): string | null {
  for (const field of fields) {
    const label = isEnglish ? field.en : field.zh
    if (field.kind === 'list') {
      if (field.numericList) {
        const min = field.min ?? 1
        const max = field.max ?? 4294967295
        for (const value of entry.lists[field.id] ?? []) {
          if (!/^\d+$/.test(value)) {
            return isEnglish ? `${context}: ${label} must contain numeric values.` : `${context}：${label}只能包含数字。`
          }
          const number = Number(value)
          if (number < min || number > max) {
            return isEnglish ? `${context}: ${label} values must be between ${min} and ${max}.` : `${context}：${label}的取值必须在 ${min}–${max} 之间。`
          }
        }
      }
      continue
    }
    const value = (entry.values[field.id] ?? '').trim()
    if (value === '') continue
    if (field.kind === 'int') {
      const result = validateNumberRange(value, field.min ?? 0, field.max ?? 4294967295, context, label, isEnglish)
      if (result) return result
    } else if (field.kind === 'enum') {
      if (!(field.options ?? []).some((option) => option.value === value)) {
        return isEnglish ? `${context}: ${label} has an invalid value.` : `${context}：${label}取值无效。`
      }
    } else if (field.kind === 'text' && field.maxlen !== undefined && value.length > field.maxlen) {
      return isEnglish ? `${context}: ${label} may contain at most ${field.maxlen} characters.` : `${context}：${label}最多 ${field.maxlen} 个字符。`
    }
  }
  return null
}

export function validateEditor(editor: FilterEditor, existingNames: string[], isEnglish: boolean): string | null {
  const scope = scopeOf(editor.kind)
  const name = editor.name.trim()
  const label = isEnglish ? scope.en : scope.zh
  if (!name) return isEnglish ? 'Enter a name.' : '请输入名称。'
  if (name.length > 63 || !/^[A-Za-z0-9._-]+$/.test(name)) {
    return isEnglish
      ? 'The name may contain up to 63 letters, numbers, dots, underscores or hyphens.'
      : '名称最多 63 个字符，仅支持字母、数字、点、下划线和连字符。'
  }
  if (existingNames.some((existing) => {
    if (!editor.isNew && existing.toLowerCase() === editor.originalName.toLowerCase()) return false
    return existing.toLowerCase() === name.toLowerCase()
  })) {
    return isEnglish ? `A ${label} named “${name}” already exists.` : `已存在同名${label}“${name}”。`
  }
  if (editor.description.length > 1024) {
    return isEnglish ? 'The description may contain at most 1024 characters.' : '描述最多 1024 个字符。'
  }

  if (editor.kind === 'access-list') {
    for (const [ipv6, rows] of [[false, editor.accessRows.ipv4], [true, editor.accessRows.ipv6]] as const) {
      const context = isEnglish ? (ipv6 ? 'IPv6 entries' : 'IPv4 entries') : (ipv6 ? 'IPv6 条目' : 'IPv4 条目')
      const sequenceError = validateUniqueSequences(rows.map((row) => row.seq), context, isEnglish)
      if (sequenceError) return sequenceError
      if (rows.length > 4096) return isEnglish ? `${context}: at most 4096 entries are allowed.` : `${context}：最多 4096 个条目。`
      for (const row of rows) {
        if (row.sourceMode === 'entry' && splitCsv(row.sourceAddresses).length === 0) {
          return isEnglish ? `${context}: sequence ${row.seq || '?'} needs a source address.` : `${context}：序号 ${row.seq || '?'} 需要填写源地址。`
        }
        if (!ipv6 && row.destinationMode === 'entry' && splitCsv(row.destinationAddresses).length === 0) {
          return isEnglish ? `${context}: sequence ${row.seq || '?'} needs a destination address.` : `${context}：序号 ${row.seq || '?'} 需要填写目标地址。`
        }
      }
    }
    return null
  }

  if (editor.kind === 'prefix-list') {
    for (const [ipv6, rows] of [[false, editor.prefixRows.ipv4], [true, editor.prefixRows.ipv6]] as const) {
      const context = isEnglish ? (ipv6 ? 'IPv6 entries' : 'IPv4 entries') : (ipv6 ? 'IPv6 条目' : 'IPv4 条目')
      const sequenceError = validateUniqueSequences(rows.map((row) => row.seq), context, isEnglish)
      if (sequenceError) return sequenceError
      if (rows.length > 4096) return isEnglish ? `${context}: at most 4096 entries are allowed.` : `${context}：最多 4096 个条目。`
      const maxBits = ipv6 ? 128 : 32
      for (const row of rows) {
        if (row.prefixMode === 'entry' && splitCsv(row.networks).length === 0) {
          return isEnglish ? `${context}: sequence ${row.seq || '?'} needs a prefix.` : `${context}：序号 ${row.seq || '?'} 需要填写前缀。`
        }
        const gteError = validateNumberRange(row.gte, 0, maxBits, context, isEnglish ? 'greater-than-or-equal' : '大于等于', isEnglish)
        if (gteError) return gteError
        const lteError = validateNumberRange(row.lte, 0, maxBits, context, isEnglish ? 'less-than-or-equal' : '小于等于', isEnglish)
        if (lteError) return lteError
      }
    }
    return null
  }

  if (editor.kind === 'as-path') {
    if (editor.asPathRows.length > 64) return isEnglish ? 'At most 64 AS path entries are allowed.' : '最多允许 64 个 AS 路径条目。'
    const sequenceError = validateUniqueSequences(editor.asPathRows.map((row) => row.seq), isEnglish ? 'AS path entries' : 'AS 路径条目', isEnglish)
    if (sequenceError) return sequenceError
    for (const row of editor.asPathRows) {
      if (!row.regex.trim()) {
        return isEnglish ? `Sequence ${row.seq || '?'} needs an AS path regex.` : `序号 ${row.seq || '?'} 需要填写 AS 路径正则。`
      }
      if (row.regex.length > 512) {
        return isEnglish ? `Sequence ${row.seq || '?'}: the regex may contain at most 512 characters.` : `序号 ${row.seq || '?'}：正则最多 512 个字符。`
      }
    }
    return null
  }

  if (editor.kind === 'community') {
    for (const kind of ['regular', 'large', 'extended'] as CommunityKind[]) {
      const rows = editor.communityRows[kind]
      const context = isEnglish ? `${kind} community entries` : `${kind === 'regular' ? '常规' : kind === 'large' ? '大型' : '扩展'}团体条目`
      if (rows.length > 1024) return isEnglish ? `${context}: at most 1024 entries are allowed.` : `${context}：最多 1024 个条目。`
      const sequenceError = validateUniqueSequences(rows.map((row) => row.seq), context, isEnglish)
      if (sequenceError) return sequenceError
      const limit = kind === 'regular' ? 16 : 8
      for (const row of rows) {
        if (row.values.length === 0) {
          return isEnglish ? `${context}: sequence ${row.seq || '?'} needs at least one value.` : `${context}：序号 ${row.seq || '?'} 至少需要一个值。`
        }
        if (row.values.length > limit) {
          return isEnglish ? `${context}: sequence ${row.seq || '?'} supports at most ${limit} values.` : `${context}：序号 ${row.seq || '?'} 最多支持 ${limit} 个值。`
        }
      }
    }
    return null
  }

  if (editor.kind === 'route-map-bgp') {
    const sequenceError = validateUniqueSequences(editor.routeEntries.map((entry) => entry.seq), isEnglish ? 'Route-map entries' : '路由映射条目', isEnglish)
    if (sequenceError) return sequenceError
    for (const entry of editor.routeEntries) {
      const context = isEnglish ? `Route-map entry ${entry.seq || '?'}` : `路由映射条目 ${entry.seq || '?'}`
      const fieldError = validateRmEntryFields(entry, BGP_ROUTE_MAP_FIELDS, context, isEnglish)
      if (fieldError) return fieldError
    }
    return null
  }

  const seenPairs = new Set<string>()
  for (const pair of editor.pairs) {
    const sourceLabel = isEnglish ? PROTOCOL_LABELS[pair.source]?.en ?? pair.source : PROTOCOL_LABELS[pair.source]?.zh ?? pair.source
    const destLabel = isEnglish ? PROTOCOL_LABELS[pair.dest]?.en ?? pair.dest : PROTOCOL_LABELS[pair.dest]?.zh ?? pair.dest
    const context = isEnglish ? `${sourceLabel} → ${destLabel}` : `${sourceLabel} → ${destLabel}`
    if (!REDIST_SOURCES.includes(pair.source as (typeof REDIST_SOURCES)[number]) || !(REDIST_DESTS[pair.source] ?? []).includes(pair.dest)) {
      return isEnglish ? 'A redistribution route map uses an unsupported protocol pair.' : '重分发路由映射使用了不支持的协议组合。'
    }
    const key = `${pair.source}:${pair.dest}`
    if (seenPairs.has(key)) {
      return isEnglish ? `Duplicate redistribution route map for ${context}.` : `${context} 存在重复的重分发路由映射。`
    }
    seenPairs.add(key)
    const sequenceError = validateUniqueSequences(pair.entries.map((entry) => entry.seq), context, isEnglish)
    if (sequenceError) return sequenceError
    for (const entry of pair.entries) {
      const fieldError = validateRmEntryFields(entry, redistFields(pair.source, pair.dest), `${context} / ${entry.seq || '?'}`, isEnglish)
      if (fieldError) return fieldError
    }
  }
  return null
}

/* ------------------------------------------------------------------ */
/* List rows                                                           */
/* ------------------------------------------------------------------ */

export interface FilterRow {
  name: string
  description: string
  entry: XmlElement
  typeLabel: string
  count: number
  sourceLabel: string
}

function countEntryChildren(container: XmlElement | null): number {
  return (container?.children ?? []).filter((child) => child.tag === 'entry').length
}

export function describeEntry(kind: FilterKind, entry: XmlElement, isEnglish: boolean): FilterRow {
  const typeNode = xmlChild(entry, 'type')
  let typeLabel = ''
  let count = 0
  let sourceLabel = ''
  if (kind === 'access-list' || kind === 'prefix-list') {
    const hasV4 = xmlChild(typeNode, 'ipv4') !== null
    const hasV6 = xmlChild(typeNode, 'ipv6') !== null
    typeLabel = hasV4 && hasV6 ? 'IPv4, IPv6' : hasV6 ? 'IPv6' : 'IPv4'
    count = countEntryChildren(xmlChild(xmlChild(typeNode, 'ipv4'), 'ipv4-entry')) + countEntryChildren(xmlChild(xmlChild(typeNode, 'ipv6'), 'ipv6-entry'))
  } else if (kind === 'as-path') {
    count = countEntryChildren(xmlChild(entry, 'aspath-entry'))
  } else if (kind === 'community') {
    const branches = (['regular', 'large', 'extended'] as CommunityKind[]).filter((branch) => xmlChild(typeNode, branch) !== null)
    const labels = (branches.length > 0 ? branches : ['regular']).map((branch) => {
      if (!isEnglish) return branch === 'regular' ? '常规' : branch === 'large' ? '大型' : '扩展'
      return branch === 'regular' ? 'Regular' : branch === 'large' ? 'Large' : 'Extended'
    })
    typeLabel = labels.join(', ')
    count = (['regular', 'large', 'extended'] as CommunityKind[]).reduce((total, branch) => total + countEntryChildren(xmlChild(xmlChild(typeNode, branch), COMMUNITY_BRANCHES[branch].array)), 0)
  } else if (kind === 'route-map-bgp') {
    count = countEntryChildren(xmlChild(entry, 'route-map'))
  } else {
    const pairs = parseRedistPairs(entry)
    count = pairs.reduce((total, pair) => total + pair.entries.length, 0)
    const sources = [...new Set(pairs.map((pair) => pair.source))]
    sourceLabel = sources.map((source) => isEnglish ? PROTOCOL_LABELS[source]?.en ?? source : PROTOCOL_LABELS[source]?.zh ?? source).join(', ')
  }
  return {
    name: entry.attributes.name ?? '',
    description: readLeaf(entry, 'description'),
    entry,
    typeLabel,
    count,
    sourceLabel
  }
}

export const TYPE_SELECT_OPTIONS: Record<TypeUnionKind, Array<{ value: string; en: string; zh: string }>> = {
  'access-list': [
    { value: 'ipv4', en: 'IPv4', zh: 'IPv4' },
    { value: 'ipv6', en: 'IPv6', zh: 'IPv6' }
  ],
  'prefix-list': [
    { value: 'ipv4', en: 'IPv4', zh: 'IPv4' },
    { value: 'ipv6', en: 'IPv6', zh: 'IPv6' }
  ],
  community: [
    { value: 'regular', en: 'Regular', zh: '常规' },
    { value: 'large', en: 'Large', zh: '大型' },
    { value: 'extended', en: 'Extended', zh: '扩展' }
  ]
}
