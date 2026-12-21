import { XMLBuilder, XMLParser } from 'fast-xml-parser'
import type {
  AddressGroup,
  AddressObject,
  AddressType,
  NatRule,
  NatSourceTranslation,
  RuleAction,
  SecurityRule,
  ServiceGroup,
  ServiceObject,
  SystemInfo
} from '../shared/types'

/** PAN-OS returns a lot of display-only attributes on config nodes. */
const READ_ONLY_ATTRIBUTES = new Set(['@_admin', '@_dirtyId', '@_time', '@_uuid'])

export const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  cdataPropName: '__cdata',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true
})

export const xmlBuilder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  cdataPropName: '__cdata',
  format: false,
  suppressEmptyNode: true,
  processEntities: true
})

export type XmlNode = Record<string, any>

export function toArray<T = any>(value: T | T[] | null | undefined): T[] {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

export function textOf(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'object') {
    const node = value as Record<string, unknown>
    if (typeof node.__cdata === 'string') return node.__cdata
    if (typeof node['#text'] === 'string') return node['#text']
    if (typeof node['#text'] === 'number') return String(node['#text'])
  }
  return ''
}

export function stripMetadata<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => stripMetadata(item)) as T
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const output: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(source)) {
      if (READ_ONLY_ATTRIBUTES.has(key)) continue
      output[key] = stripMetadata(child)
    }
    return output as T
  }
  return value
}

export function cloneEntry<T>(entry: T): T {
  return stripMetadata(structuredClone(entry))
}

export function listOf(value: unknown): string[] {
  return toArray(value)
    .map((item) => textOf(item))
    .filter((item) => item.length > 0)
}

export function memberList(node: unknown, name: string): string[] {
  const container = node && typeof node === 'object' ? (node as Record<string, unknown>)[name] : undefined
  if (!container) return []
  if (typeof container === 'string') return [container]
  return listOf((container as Record<string, unknown>).member)
}

export function tagsOf(entry: XmlNode): string[] {
  const tags = toArray(entry.tag).flatMap((tag) => listOf(tag?.member))
  return [...new Set(tags)]
}

export function boolOf(value: unknown): boolean {
  return textOf(value).toLowerCase() === 'yes'
}

function valueNode(name: string, value: string): Record<string, string> {
  return { [name]: value }
}

function memberContent(values: string[]): Record<string, unknown> | undefined {
  if (values.length === 0) return undefined
  return { member: values }
}

function tagContent(tags: string[]): Record<string, unknown> | undefined {
  if (tags.length === 0) return undefined
  return { member: tags }
}

function setIf(
  target: Record<string, unknown>,
  key: string,
  node: Record<string, unknown> | undefined
): void {
  if (node) target[key] = node
}

function setList(target: Record<string, unknown>, key: string, values: string[]): void {
  setIf(target, key, memberContent(values))
}

export function normalizeAddress(entry: XmlNode): AddressObject {
  const types: AddressType[] = ['ip-netmask', 'ip-range', 'ip-wildcard', 'fqdn']
  const found = types.find((type) => entry[type] !== undefined)
  return {
    name: textOf(entry['@_name']),
    type: found ?? 'ip-netmask',
    value: found ? textOf(entry[found]) : '',
    description: textOf(entry.description),
    tags: tagsOf(entry)
  }
}

export function normalizeAddressGroup(entry: XmlNode): AddressGroup {
  const staticMembers = entry.static ? listOf(entry.static.member) : []
  const dynamicFilter = entry.dynamic ? textOf(entry.dynamic.filter) : ''
  return {
    name: textOf(entry['@_name']),
    mode: entry.dynamic ? 'dynamic' : 'static',
    members: staticMembers,
    filter: dynamicFilter,
    description: textOf(entry.description),
    tags: tagsOf(entry)
  }
}

export function normalizeService(entry: XmlNode): ServiceObject {
  const protocolNode = entry.protocol ?? {}
  const tcp = protocolNode.tcp
  const udp = protocolNode.udp
  const node = tcp !== undefined ? tcp : udp
  return {
    name: textOf(entry['@_name']),
    protocol: udp !== undefined && tcp === undefined ? 'udp' : 'tcp',
    port: node ? textOf(node.port) : '',
    sourcePort: node ? textOf(node['source-port']) || 'any' : 'any',
    description: textOf(entry.description),
    tags: tagsOf(entry)
  }
}

export function normalizeServiceGroup(entry: XmlNode): ServiceGroup {
  return {
    name: textOf(entry['@_name']),
    members: entry.members ? listOf(entry.members.member) : [],
    tags: tagsOf(entry)
  }
}

export function normalizeRule(entry: XmlNode): SecurityRule {
  return {
    name: textOf(entry['@_name']),
    description: textOf(entry.description),
    tags: tagsOf(entry),
    fromZones: memberList(entry, 'from'),
    toZones: memberList(entry, 'to'),
    sources: memberList(entry, 'source'),
    destinations: memberList(entry, 'destination'),
    sourceUsers: memberList(entry, 'source-user'),
    categories: memberList(entry, 'category'),
    applications: memberList(entry, 'application'),
    services: memberList(entry, 'service'),
    action: (textOf(entry.action) || 'allow') as RuleAction | string,
    logSetting: textOf(entry['log-setting']),
    schedule: textOf(entry.schedule),
    disabled: boolOf(entry.disabled),
    negateSource: boolOf(entry['negate-source']),
    negateDestination: boolOf(entry['negate-destination'])
  }
}

function normalizeSourceTranslation(entry: XmlNode): NatSourceTranslation {
  const node = entry['source-translation']
  if (!node) return { type: 'none', translatedAddresses: [] }
  if (node['dynamic-ip-and-port']) {
    const t = node['dynamic-ip-and-port']
    const iface = textOf(t['interface-address']?.interface)
    return {
      type: 'dynamic-ip-and-port',
      interfaceAddress: iface || undefined,
      translatedAddresses: memberList(t, 'translated-address')
    }
  }
  if (node['dynamic-ip']) {
    return {
      type: 'dynamic-ip',
      translatedAddresses: memberList(node['dynamic-ip'], 'translated-address')
    }
  }
  if (node['static-ip']) {
    return {
      type: 'static-ip',
      translatedAddresses: [textOf(node['static-ip']['translated-address'])].filter(Boolean),
      biDirectional: boolOf(node['static-ip']['bi-directional'])
    }
  }
  return { type: 'none', translatedAddresses: [] }
}

export function normalizeNatRule(entry: XmlNode): NatRule {
  const destinationTranslation = entry['destination-translation'] ?? {}
  return {
    name: textOf(entry['@_name']),
    description: textOf(entry.description),
    tags: tagsOf(entry),
    fromZones: memberList(entry, 'from'),
    toZones: memberList(entry, 'to'),
    sources: memberList(entry, 'source'),
    destinations: memberList(entry, 'destination'),
    service: textOf(entry.service) || 'any',
    toInterface: textOf(entry['to-interface']),
    sourceTranslation: normalizeSourceTranslation(entry),
    destinationTranslation: {
      translatedAddress: textOf(destinationTranslation['translated-address']) || undefined,
      translatedPort: textOf(destinationTranslation['translated-port']) || undefined
    },
    disabled: boolOf(entry.disabled)
  }
}

export function normalizeSystemInfo(result: XmlNode): SystemInfo {
  const system = result?.system ?? result ?? {}
  return {
    hostname: textOf(system.hostname),
    ipAddress: textOf(system['ip-address']),
    publicIpAddress: textOf(system['public-ip-address']),
    netmask: textOf(system.netmask),
    defaultGateway: textOf(system['default-gateway']),
    macAddress: textOf(system['mac-address']),
    model: textOf(system.model),
    serial: textOf(system.serial),
    swVersion: textOf(system['sw-version']),
    uptime: textOf(system.uptime),
    time: textOf(system.time),
    deviceName: textOf(system.devicename),
    family: textOf(system.family),
    multiVsys: textOf(system['multi-vsys']).toLowerCase() === 'on',
    operationalMode: textOf(system['operational-mode']),
    advancedRouting: textOf(system['advanced-routing']).toLowerCase() === 'on',
    appVersion: textOf(system['app-version']),
    threatVersion: textOf(system['threat-version']),
    logdbVersion: textOf(system['logdb-version']),
    vmCores: textOf(system['vm-cores']),
    vmMemory: textOf(system['vm-mem']),
    cpuId: textOf(system['vm-cpuid']),
    uuid: textOf(system['vm-uuid'])
  }
}

/**
 * Build the entry object that is sent to action=set or action=edit.
 * The object contains only the fields managed by the UI; unknown nodes are
 * preserved by the merge helpers below.
 */
export function buildAddressEntry(data: AddressObject): XmlNode {
  const entry: XmlNode = { '@_name': data.name, [data.type]: data.value }
  if (data.description.trim()) entry.description = data.description.trim()
  setIf(entry, 'tag', tagContent(data.tags))
  return entry
}

export function mergeAddressEntry(raw: XmlNode, data: AddressObject): XmlNode {
  const entry = cloneEntry(raw)
  for (const key of ['ip-netmask', 'ip-range', 'ip-wildcard', 'fqdn', 'description', 'tag']) delete entry[key]
  return { ...entry, ...buildAddressEntry(data) }
}

export function buildAddressGroupEntry(data: AddressGroup): XmlNode {
  const entry: XmlNode = { '@_name': data.name }
  if (data.mode === 'dynamic') {
    entry.dynamic = { filter: data.filter }
  } else {
    entry.static = { member: data.members }
  }
  if (data.description.trim()) entry.description = data.description.trim()
  setIf(entry, 'tag', tagContent(data.tags))
  return entry
}

export function mergeAddressGroupEntry(raw: XmlNode, data: AddressGroup): XmlNode {
  const entry = cloneEntry(raw)
  for (const key of ['static', 'dynamic', 'description', 'tag']) delete entry[key]
  return { ...entry, ...buildAddressGroupEntry(data) }
}

export function buildServiceEntry(data: ServiceObject): XmlNode {
  const protocol: Record<string, unknown> = { port: data.port }
  const sourcePort = data.sourcePort.trim()
  // PAN-OS rejects source-port "any" for custom services; the default is
  // represented by omitting the node entirely.
  if (sourcePort && sourcePort.toLowerCase() !== 'any') {
    protocol['source-port'] = sourcePort
  }
  const entry: XmlNode = {
    '@_name': data.name,
    protocol: { [data.protocol]: protocol }
  }
  if (data.description.trim()) entry.description = data.description.trim()
  setIf(entry, 'tag', tagContent(data.tags))
  return entry
}

export function mergeServiceEntry(raw: XmlNode, data: ServiceObject): XmlNode {
  const entry = cloneEntry(raw)
  for (const key of ['protocol', 'description', 'tag']) delete entry[key]
  return { ...entry, ...buildServiceEntry(data) }
}

export function buildServiceGroupEntry(data: ServiceGroup): XmlNode {
  const entry: XmlNode = { '@_name': data.name, members: { member: data.members } }
  setIf(entry, 'tag', tagContent(data.tags))
  return entry
}

export function mergeServiceGroupEntry(raw: XmlNode, data: ServiceGroup): XmlNode {
  const entry = cloneEntry(raw)
  for (const key of ['members', 'description', 'tag']) delete entry[key]
  return { ...entry, ...buildServiceGroupEntry(data) }
}

const RULE_KEYS = [
  'description',
  'tag',
  'from',
  'to',
  'source',
  'destination',
  'source-user',
  'category',
  'application',
  'service',
  'action',
  'log-setting',
  'disabled',
  'schedule',
  'negate-source',
  'negate-destination'
]

export function buildRuleEntry(data: SecurityRule): XmlNode {
  const entry: XmlNode = { '@_name': data.name }
  if (data.description.trim()) entry.description = data.description.trim()
  setIf(entry, 'tag', tagContent(data.tags))
  setList(entry, 'from', data.fromZones)
  setList(entry, 'to', data.toZones)
  setList(entry, 'source', data.sources)
  setList(entry, 'destination', data.destinations)
  setList(entry, 'source-user', data.sourceUsers)
  setList(entry, 'category', data.categories)
  setList(entry, 'application', data.applications)
  setList(entry, 'service', data.services)
  entry.action = data.action
  if (data.logSetting.trim()) entry['log-setting'] = data.logSetting.trim()
  if (data.disabled) entry.disabled = 'yes'
  if (data.schedule.trim()) entry.schedule = data.schedule.trim()
  if (data.negateSource) entry['negate-source'] = 'yes'
  if (data.negateDestination) entry['negate-destination'] = 'yes'
  return entry
}

export function mergeRuleEntry(raw: XmlNode, data: SecurityRule): XmlNode {
  const entry = cloneEntry(raw)
  for (const key of RULE_KEYS) delete entry[key]
  const built = buildRuleEntry(data)
  const name = entry['@_name']
  delete entry['@_name']
  return { '@_name': name, ...built, ...entry }
}

function buildSourceTranslation(data: NatRule): Record<string, unknown> | undefined {
  const st = data.sourceTranslation
  if (st.type === 'none') return undefined

  if (st.type === 'dynamic-ip-and-port') {
    if (st.interfaceAddress) {
      return {
        'dynamic-ip-and-port': {
          'interface-address': { interface: st.interfaceAddress }
        }
      }
    }
    return {
      'dynamic-ip-and-port': {
        'translated-address': { member: st.translatedAddresses }
      }
    }
  }

  if (st.type === 'dynamic-ip') {
    return {
      'dynamic-ip': {
        'translated-address': { member: st.translatedAddresses }
      }
    }
  }

  return {
    'static-ip': {
      'translated-address': st.translatedAddresses[0] ?? '',
      'bi-directional': st.biDirectional ? 'yes' : 'no'
    }
  }
}

const NAT_KEYS = [
  'description',
  'tag',
  'from',
  'to',
  'source',
  'destination',
  'service',
  'to-interface',
  'source-translation',
  'destination-translation',
  'disabled'
]

export function buildNatEntry(data: NatRule): XmlNode {
  const entry: XmlNode = { '@_name': data.name }
  if (data.description.trim()) entry.description = data.description.trim()
  setIf(entry, 'tag', tagContent(data.tags))
  setList(entry, 'from', data.fromZones)
  setList(entry, 'to', data.toZones)
  setList(entry, 'source', data.sources)
  setList(entry, 'destination', data.destinations)
  entry.service = data.service.trim() || 'any'
  if (data.toInterface.trim()) entry['to-interface'] = data.toInterface.trim()
  setIf(entry, 'source-translation', buildSourceTranslation(data))
  const dt = data.destinationTranslation
  if (dt.translatedAddress || dt.translatedPort) {
    const node: Record<string, unknown> = {}
    if (dt.translatedAddress) node['translated-address'] = dt.translatedAddress
    if (dt.translatedPort) node['translated-port'] = dt.translatedPort
    entry['destination-translation'] = node
  }
  if (data.disabled) entry.disabled = 'yes'
  return entry
}

export function mergeNatEntry(raw: XmlNode, data: NatRule): XmlNode {
  const entry = cloneEntry(raw)
  for (const key of NAT_KEYS) delete entry[key]
  const built = buildNatEntry(data)
  const name = entry['@_name']
  delete entry['@_name']
  return { '@_name': name, ...built, ...entry }
}

export function serializeEntry(entry: XmlNode): string {
  return xmlBuilder.build({ entry: stripMetadata(entry) })
}

export function parseXml(xml: string): XmlNode {
  return xmlParser.parse(xml) as XmlNode
}
