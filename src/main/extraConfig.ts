import type {
  ConfigItem,
  ConfigSectionId,
  ConfigFieldValue,
  DeviceSystemSettings,
  DeviceSystemSettingsPatch,
  LogField,
  LogQueryRequest,
  LogQueryResult,
  LogRecord,
  LogType
} from '../shared/types'
import { CONFIG_SECTION_BY_ID } from '../shared/configSections'
import { PaError } from './errors'
import { PanosClient, devicePath, vsysPath } from './panosClient'
import {
  listOf,
  serializeEntry,
  stripMetadata,
  textOf,
  toArray,
  xmlBuilder,
  type XmlNode
} from './panosMappers'
import { validateName } from './validation'
import { classicLogFieldLabel } from '../shared/classicLogs'

const APPLICATION_CATEGORIES = new Set([
  'business-systems',
  'collaboration',
  'general-internet',
  'industrial-systems',
  'media',
  'networking',
  'saas-services'
])

const APPLICATION_TECHNOLOGIES = new Set([
  'browser-based',
  'client-server',
  'network-protocol',
  'peer-to-peer'
])

const ZONE_TYPES = ['layer3', 'layer2', 'virtual-wire', 'tap', 'tunnel'] as const
const EDL_TYPES = ['ip', 'domain', 'url'] as const
const ETHERNET_MODES = ['layer3', 'layer2'] as const

function isObject(value: unknown): value is XmlNode {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function list(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string')
  }
  if (typeof value === 'string') return value.length > 0 ? [value] : []
  return []
}

function itemText(item: ConfigItem, key: string): string {
  return text(item.values[key])
}

function itemList(item: ConfigItem, key: string): string[] {
  const raw = item.values[key]
  if (Array.isArray(raw)) return raw.map((value) => value.trim()).filter(Boolean)
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean)
  }
  return []
}

function uniqueValues(values: string[]): string[] {
  return [...new Set(values)]
}

function assertFieldLength(value: string, label: string, max: number): string {
  if (value.length > max) throw new PaError('VALIDATION', `${label}不能超过 ${max} 个字符`)
  return value
}

function nameWithPattern(
  rawName: string,
  label: string,
  pattern: RegExp,
  hint: string,
  maxLength = 63
): string {
  const name = rawName.trim()
  if (!name) throw new PaError('VALIDATION', `${label}不能为空`)
  if (name.length > maxLength) throw new PaError('VALIDATION', `${label}不能超过 ${maxLength} 个字符`)
  if (!pattern.test(name)) throw new PaError('VALIDATION', `${label}格式不正确：${hint}`)
  return name
}

function safeName(rawName: string, label: string): string {
  return validateName(rawName, label, 63)
}

function xpathName(name: string): string {
  return name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function entryPath(collection: string, name: string): string {
  return `${collection}/entry[@name='${xpathName(name)}']`
}

function collectionPath(section: ConfigSectionId, vsys: string, scope?: string): string {
  const D = devicePath()
  const V = vsysPath(vsys)
  switch (section) {
    case 'applications':
      return `${V}/application`
    case 'applicationGroups':
      return `${V}/application-group`
    case 'externalLists':
      return `${V}/external-list`
    case 'zones':
      return `${V}/zone`
    case 'ethernetInterfaces':
      return `${D}/network/interface/ethernet`
    case 'loopbackInterfaces':
      return `${D}/network/interface/loopback/units`
    case 'tunnelInterfaces':
      return `${D}/network/interface/tunnel/units`
    case 'virtualRouters':
      return `${D}/network/virtual-router`
    case 'staticRoutes': {
      const vr = safeVirtualRouter(scope)
      return `${D}/network/virtual-router/entry[@name='${xpathName(vr)}']/routing-table/ip/static-route`
    }
  }
}

function safeVirtualRouter(scope: string | undefined): string {
  const value = (scope ?? 'default').trim()
  if (!value) return 'default'
  return nameWithPattern(
    value,
    '虚拟路由器',
    /^[A-Za-z0-9_.\-]{1,63}$/,
    '只能包含字母、数字、下划线、点和连字符'
  )
}

function findEntries(value: unknown): XmlNode[] {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findEntries(item)
      if (found.length > 0) return found
    }
    return []
  }
  if (!isObject(value)) return []
  if (value.entry !== undefined) {
    return toArray(value.entry).filter((item): item is XmlNode => isObject(item))
  }
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith('@_') || key === '#text' || key === '__cdata') continue
    const found = findEntries(child)
    if (found.length > 0) return found
  }
  return []
}

async function readEntries(
  client: PanosClient,
  section: ConfigSectionId,
  vsys: string,
  scope?: string
): Promise<XmlNode[]> {
  const response = await client.configGet(collectionPath(section, vsys, scope))
  return findEntries(response.result)
}

function entryName(entry: XmlNode): string {
  return textOf(entry['@_name'])
}

function entryIpList(entry: XmlNode, ipNode: XmlNode | undefined): string[] {
  if (ipNode === undefined) return []
  return toArray(ipNode.entry)
    .map((item) => textOf((item as XmlNode)?.['@_name']))
    .filter(Boolean)
}

function normalizeIpList(values: string[], label: string, required: boolean): string[] {
  const unique = uniqueValues(values.map((value) => value.trim()).filter(Boolean))
  if (required && unique.length === 0) {
    throw new PaError('VALIDATION', `${label}至少需要填写一个地址`)
  }
  for (const value of unique) {
    if (value.length > 64 || /\s/.test(value) || !value.includes('/')) {
      throw new PaError('VALIDATION', `${label}“${value}”格式不正确，应为地址/掩码，例如 192.168.1.1/24`)
    }
  }
  return unique
}

function parseApplication(entry: XmlNode): ConfigItem {
  return {
    name: entryName(entry),
    values: {
      category: textOf(entry.category),
      subcategory: textOf(entry.subcategory),
      technology: textOf(entry.technology),
      risk: textOf(entry.risk),
      ports: listOf(entry.default?.port?.member),
      timeout: textOf(entry.timeout),
      description: textOf(entry.description)
    }
  }
}

function buildApplication(raw: XmlNode | null, item: ConfigItem): { entry: XmlNode; parsed: ConfigItem } {
  const name = safeName(item.name, '应用名称')
  const category = itemText(item, 'category')
  const subcategory = assertFieldLength(itemText(item, 'subcategory'), '子类别', 63)
  const technology = itemText(item, 'technology')
  const risk = itemText(item, 'risk')
  const timeoutText = itemText(item, 'timeout')
  const timeout = Number(timeoutText)
  const ports = uniqueValues(itemList(item, 'ports'))
  const description = assertFieldLength(itemText(item, 'description'), '描述', 1024)

  if (!APPLICATION_CATEGORIES.has(category)) throw new PaError('VALIDATION', '请选择有效的应用类别')
  if (!subcategory) throw new PaError('VALIDATION', '子类别不能为空')
  if (!APPLICATION_TECHNOLOGIES.has(technology)) throw new PaError('VALIDATION', '请选择有效的应用技术')
  if (!/^[1-5]$/.test(risk)) throw new PaError('VALIDATION', '风险等级必须是 1-5')
  if (ports.length === 0) throw new PaError('VALIDATION', '默认端口至少需要填写一项')
  for (const port of ports) {
    if (!/^(tcp|udp)\/(\d{1,5})(-\d{1,5})?$/i.test(port)) {
      throw new PaError('VALIDATION', `默认端口“${port}”格式不正确，应为 tcp/8080 或 udp/53`)
    }
  }
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 604800) {
    throw new PaError('VALIDATION', '会话超时必须为 1-604800 之间的整数秒')
  }

  const entry: XmlNode = raw ? structuredClone(raw) : { '@_name': name }
  entry['@_name'] = name
  entry.category = category
  entry.subcategory = subcategory
  entry.technology = technology
  entry.risk = risk
  entry.timeout = String(timeout)
  const existingDefault = isObject(entry.default) ? entry.default : {}
  entry.default = { ...existingDefault, port: { member: ports } }
  if (description) entry.description = description
  else delete entry.description

  return {
    entry,
    parsed: {
      name,
      values: {
        category,
        subcategory,
        technology,
        risk,
        ports,
        timeout: String(timeout),
        description
      }
    }
  }
}

function parseApplicationGroup(entry: XmlNode): ConfigItem {
  return {
    name: entryName(entry),
    values: { members: listOf(entry.members?.member) }
  }
}

function buildApplicationGroup(raw: XmlNode | null, item: ConfigItem): { entry: XmlNode; parsed: ConfigItem } {
  const name = safeName(item.name, '应用组名称')
  const members = uniqueValues(itemList(item, 'members'))
  if (members.length === 0) throw new PaError('VALIDATION', '应用组成员至少需要填写一项')
  for (const member of members) {
    if (member.length > 63) throw new PaError('VALIDATION', '应用组成员名称不能超过 63 个字符')
  }
  const entry: XmlNode = raw ? structuredClone(raw) : { '@_name': name }
  entry['@_name'] = name
  entry.members = { member: members }
  return { entry, parsed: { name, values: { members } } }
}

function parseExternalList(entry: XmlNode): ConfigItem {
  const typeNode = isObject(entry.type) ? entry.type : {}
  const type = EDL_TYPES.find((candidate) => typeNode[candidate] !== undefined) ?? 'ip'
  const typeConfig = isObject(typeNode[type]) ? typeNode[type] : {}
  const at = textOf(typeConfig.recurring?.daily?.at) || '01'
  return {
    name: entryName(entry),
    values: {
      type,
      url: textOf(typeConfig.url),
      at,
      description: textOf(typeConfig.description)
    }
  }
}

function buildExternalList(raw: XmlNode | null, item: ConfigItem): { entry: XmlNode; parsed: ConfigItem } {
  const name = safeName(item.name, '外部动态列表名称')
  const type = itemText(item, 'type')
  const url = assertFieldLength(itemText(item, 'url'), '来源 URL', 2048)
  const at = itemText(item, 'at')
  const description = assertFieldLength(itemText(item, 'description'), '描述', 1024)
  if (!EDL_TYPES.includes(type as (typeof EDL_TYPES)[number])) {
    throw new PaError('VALIDATION', '请选择有效的外部动态列表类型')
  }
  if (!url) throw new PaError('VALIDATION', '来源 URL 不能为空')
  if (!/^https?:\/\//i.test(url)) throw new PaError('VALIDATION', '来源 URL 必须以 http:// 或 https:// 开头')
  if (!/^(0[0-9]|1[0-9]|2[0-3])$/.test(at)) throw new PaError('VALIDATION', '每日拉取时间格式应为 HH（00-23）')

  const entry: XmlNode = raw ? structuredClone(raw) : { '@_name': name }
  entry['@_name'] = name
  const existingTypeNode = isObject(entry.type) ? entry.type : {}
  const existingType = EDL_TYPES.find((candidate) => existingTypeNode[candidate] !== undefined)
  const typeNode = existingType === type && isObject(existingTypeNode[type])
    ? existingTypeNode[type]
    : {}
  typeNode.url = url
  if (description) typeNode.description = description
  else delete typeNode.description
  typeNode.recurring = { daily: { at } }
  entry.type = { [type]: typeNode }

  return {
    entry,
    parsed: { name, values: { type, url, at, description } }
  }
}

function parseZone(entry: XmlNode): ConfigItem {
  const network = isObject(entry.network) ? entry.network : {}
  const type = ZONE_TYPES.find((candidate) => network[candidate] !== undefined) ?? 'layer3'
  const modeNode = isObject(network[type]) ? network[type] : {}
  return {
    name: entryName(entry),
    values: {
      type,
      members: listOf(modeNode.member)
    }
  }
}

function buildZone(raw: XmlNode | null, item: ConfigItem): { entry: XmlNode; parsed: ConfigItem } {
  const name = safeName(item.name, '区域名称')
  const type = itemText(item, 'type')
  if (!ZONE_TYPES.includes(type as (typeof ZONE_TYPES)[number])) {
    throw new PaError('VALIDATION', '请选择有效的区域类型')
  }
  const members = uniqueValues(itemList(item, 'members'))
  for (const member of members) {
    if (member.length > 128 || /\s/.test(member)) {
      throw new PaError('VALIDATION', `接口成员“${member}”格式不正确`)
    }
  }

  const entry: XmlNode = raw ? structuredClone(raw) : { '@_name': name }
  entry['@_name'] = name
  const network: XmlNode = { [type]: {} }
  if (members.length > 0) network[type].member = members
  entry.network = network
  return {
    entry,
    parsed: { name, values: { type, members } }
  }
}

function detectEthernetMode(entry: XmlNode): (typeof ETHERNET_MODES)[number] | null {
  if (isObject(entry.layer3)) return 'layer3'
  if (isObject(entry.layer2)) return 'layer2'
  return null
}

function parseEthernetInterface(entry: XmlNode): ConfigItem | null {
  const mode = detectEthernetMode(entry)
  if (!mode) return null
  const modeNode = isObject(entry[mode]) ? entry[mode] : {}
  return {
    name: entryName(entry),
    values: {
      mode,
      ips: mode === 'layer3' ? entryIpList(entry, isObject(modeNode.ip) ? modeNode.ip : undefined) : [],
      comment: textOf(entry.comment)
    }
  }
}

function buildEthernetInterface(
  raw: XmlNode | null,
  item: ConfigItem
): { entry: XmlNode; parsed: ConfigItem } {
  const name = nameWithPattern(
    item.name,
    '以太网接口名称',
    /^ethernet\d+\/\d+$/,
    '例如 ethernet1/1',
    32
  )
  const mode = itemText(item, 'mode')
  if (!ETHERNET_MODES.includes(mode as (typeof ETHERNET_MODES)[number])) {
    throw new PaError('VALIDATION', '请选择以太网接口模式（Layer3 或 Layer2）')
  }
  const comment = assertFieldLength(itemText(item, 'comment'), '注释', 1024)
  const currentMode = raw ? detectEthernetMode(raw) : null
  const existingModeNode = raw && currentMode && isObject(raw[currentMode]) ? raw[currentMode] : {}

  if (mode === 'layer3') {
    const ips = normalizeIpList(itemList(item, 'ips'), '接口 IP 地址', true)
    const entry: XmlNode = raw ? structuredClone(raw) : { '@_name': name }
    entry['@_name'] = name
    delete entry.layer2
    const layer3: XmlNode = currentMode === 'layer3' ? { ...existingModeNode } : {}
    layer3.ip = { entry: ips.map((ip) => ({ '@_name': ip })) }
    entry.layer3 = layer3
    if (comment) entry.comment = comment
    else delete entry.comment
    return {
      entry,
      parsed: { name, values: { mode, ips, comment } }
    }
  }

  if (raw && currentMode && currentMode !== 'layer2') {
    const entry: XmlNode = structuredClone(raw)
    delete entry.layer3
    entry.layer2 = {}
    if (comment) entry.comment = comment
    else delete entry.comment
    return { entry, parsed: { name, values: { mode, ips: [], comment } } }
  }
  const entry: XmlNode = raw ? structuredClone(raw) : { '@_name': name }
  entry['@_name'] = name
  if (!isObject(entry.layer2)) entry.layer2 = {}
  if (comment) entry.comment = comment
  else delete entry.comment
  return { entry, parsed: { name, values: { mode, ips: [], comment } } }
}

function parseIpInterface(entry: XmlNode): ConfigItem {
  return {
    name: entryName(entry),
    values: {
      ips: entryIpList(entry, isObject(entry.ip) ? entry.ip : undefined),
      comment: textOf(entry.comment)
    }
  }
}

function buildIpInterface(
  raw: XmlNode | null,
  item: ConfigItem,
  section: 'loopbackInterfaces' | 'tunnelInterfaces'
): { entry: XmlNode; parsed: ConfigItem } {
  const label = section === 'loopbackInterfaces' ? '回环接口' : '隧道接口'
  const prefix = section === 'loopbackInterfaces' ? 'loopback' : 'tunnel'
  const name = nameWithPattern(
    item.name,
    `${label}名称`,
    new RegExp(`^${prefix}\\.\\d+$`),
    `例如 ${prefix}.1`,
    32
  )
  const ips = normalizeIpList(itemList(item, 'ips'), 'IP 地址', true)
  const comment = assertFieldLength(itemText(item, 'comment'), '注释', 1024)
  const entry: XmlNode = raw ? structuredClone(raw) : { '@_name': name }
  entry['@_name'] = name
  entry.ip = { entry: ips.map((ip) => ({ '@_name': ip })) }
  if (comment) entry.comment = comment
  else delete entry.comment
  return { entry, parsed: { name, values: { ips, comment } } }
}

function parseVirtualRouter(entry: XmlNode): ConfigItem {
  return {
    name: entryName(entry),
    values: { interfaces: listOf(entry.interface?.member) }
  }
}

function buildVirtualRouter(raw: XmlNode | null, item: ConfigItem): { entry: XmlNode; parsed: ConfigItem } {
  const name = safeName(item.name, '虚拟路由器名称')
  const interfaces = uniqueValues(itemList(item, 'interfaces'))
  for (const iface of interfaces) {
    if (iface.length > 128 || /\s/.test(iface)) throw new PaError('VALIDATION', `接口成员“${iface}”格式不正确`)
  }
  const entry: XmlNode = raw ? structuredClone(raw) : { '@_name': name }
  entry['@_name'] = name
  if (interfaces.length > 0) entry.interface = { member: interfaces }
  else delete entry.interface
  return { entry, parsed: { name, values: { interfaces } } }
}

function parseStaticRoute(entry: XmlNode): ConfigItem {
  return {
    name: entryName(entry),
    values: {
      destination: textOf(entry.destination),
      nexthop: textOf(entry.nexthop?.['ip-address']) || textOf(entry.nexthop),
      metric: textOf(entry.metric)
    }
  }
}

function buildStaticRoute(raw: XmlNode | null, item: ConfigItem): { entry: XmlNode; parsed: ConfigItem } {
  const name = safeName(item.name, '静态路由名称')
  const destination = itemText(item, 'destination')
  const nexthop = itemText(item, 'nexthop')
  const metric = itemText(item, 'metric')
  if (!destination) throw new PaError('VALIDATION', '目的地不能为空')
  if (/\s/.test(destination)) throw new PaError('VALIDATION', '目的地格式不正确')
  if (!nexthop) throw new PaError('VALIDATION', '下一跳 IP 不能为空')
  if (/\s/.test(nexthop)) throw new PaError('VALIDATION', '下一跳 IP 格式不正确')
  if (metric && (!/^\d{1,5}$/.test(metric) || Number(metric) < 1 || Number(metric) > 65535)) {
    throw new PaError('VALIDATION', 'Metric 必须为 1-65535 之间的整数')
  }

  const entry: XmlNode = raw ? structuredClone(raw) : { '@_name': name }
  entry['@_name'] = name
  entry.destination = destination
  entry.nexthop = { 'ip-address': nexthop }
  if (metric) entry.metric = metric
  else delete entry.metric
  if (!isObject(entry['route-table']) || Object.keys(entry['route-table']).length === 0) {
    entry['route-table'] = { unicast: {} }
  }
  return {
    entry,
    parsed: { name, values: { destination, nexthop, metric } }
  }
}

function parseEntry(section: ConfigSectionId, entry: XmlNode): ConfigItem | null {
  switch (section) {
    case 'applications':
      return parseApplication(entry)
    case 'applicationGroups':
      return parseApplicationGroup(entry)
    case 'externalLists':
      return parseExternalList(entry)
    case 'zones':
      return parseZone(entry)
    case 'ethernetInterfaces':
      return parseEthernetInterface(entry)
    case 'loopbackInterfaces':
    case 'tunnelInterfaces':
      return parseIpInterface(entry)
    case 'virtualRouters':
      return parseVirtualRouter(entry)
    case 'staticRoutes':
      return parseStaticRoute(entry)
  }
}

function buildEntry(
  section: ConfigSectionId,
  raw: XmlNode | null,
  item: ConfigItem
): { entry: XmlNode; parsed: ConfigItem } {
  switch (section) {
    case 'applications':
      return buildApplication(raw, item)
    case 'applicationGroups':
      return buildApplicationGroup(raw, item)
    case 'externalLists':
      return buildExternalList(raw, item)
    case 'zones':
      return buildZone(raw, item)
    case 'ethernetInterfaces':
      return buildEthernetInterface(raw, item)
    case 'loopbackInterfaces':
    case 'tunnelInterfaces':
      return buildIpInterface(raw, item, section)
    case 'virtualRouters':
      return buildVirtualRouter(raw, item)
    case 'staticRoutes':
      return buildStaticRoute(raw, item)
  }
}

export function sanitizeConfigItem(value: unknown): ConfigItem {
  if (!value || typeof value !== 'object') throw new PaError('VALIDATION', '配置对象格式不正确')
  const input = value as Record<string, unknown>
  const valuesInput = input.values
  if (!valuesInput || typeof valuesInput !== 'object' || Array.isArray(valuesInput)) {
    throw new PaError('VALIDATION', '配置字段格式不正确')
  }
  const values: Record<string, ConfigFieldValue> = {}
  for (const [key, child] of Object.entries(valuesInput as Record<string, unknown>)) {
    if (typeof child === 'string') values[key] = child
    else if (Array.isArray(child) && child.every((entry) => typeof entry === 'string')) {
      values[key] = child as string[]
    }
  }
  return {
    name: typeof input.name === 'string' ? input.name : '',
    values
  }
}

export function sectionTitle(section: ConfigSectionId): string {
  return CONFIG_SECTION_BY_ID[section]?.title ?? '配置项'
}

export async function listExtraItems(
  client: PanosClient,
  vsys: string,
  section: ConfigSectionId,
  scope?: string
): Promise<ConfigItem[]> {
  const entries = await readEntries(client, section, vsys, scope)
  return entries
    .map((entry) => parseEntry(section, entry))
    .filter((item): item is ConfigItem => Boolean(item))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}

export async function createExtraItem(
  client: PanosClient,
  vsys: string,
  section: ConfigSectionId,
  itemInput: unknown,
  scope?: string
): Promise<ConfigItem> {
  const item = sanitizeConfigItem(itemInput)
  const collection = collectionPath(section, vsys, scope)
  const entries = await readEntries(client, section, vsys, scope)
  const built = buildEntry(section, null, item)
  const existing = entries.find((entry) => entryName(entry) === built.parsed.name)
  if (existing) {
    throw new PaError('CONFLICT', `${sectionTitle(section)}“${built.parsed.name}”已存在`)
  }
  // For the Ethernet list only layer3/layer2 entries are shown, but duplicates
  // under another mode still need to be detected from the raw response.
  if (section === 'ethernetInterfaces') {
    const rawEntries = await readEntries(client, section, vsys)
    if (rawEntries.some((entry) => entryName(entry) === built.parsed.name)) {
      throw new PaError('CONFLICT', `${sectionTitle(section)}“${built.parsed.name}”已存在`)
    }
  }
  await client.configSet(collection, serializeEntry(stripMetadata(built.entry)))
  return built.parsed
}

export async function updateExtraItem(
  client: PanosClient,
  vsys: string,
  section: ConfigSectionId,
  originalName: string,
  itemInput: unknown,
  scope?: string
): Promise<ConfigItem> {
  const item = sanitizeConfigItem(itemInput)
  const name = originalName.trim()
  if (!name) throw new PaError('VALIDATION', '原对象名称不能为空')
  if (item.name.trim() !== name) {
    throw new PaError('VALIDATION', '名称创建后不可修改，请保持名称不变')
  }
  const entries = await readEntries(client, section, vsys, scope)
  const raw = entries.find((entry) => entryName(entry) === name)
  if (!raw) throw new PaError('NOT_FOUND', `${sectionTitle(section)}“${name}”不存在`)
  const built = buildEntry(section, raw, item)
  if (section === 'ethernetInterfaces' && !detectEthernetMode(raw)) {
    throw new PaError('VALIDATION', '该以太网接口是 Layer3/Layer2 之外的模式，本页面不会修改它')
  }
  await client.configEdit(
    entryPath(collectionPath(section, vsys, scope), name),
    serializeEntry(stripMetadata(built.entry))
  )
  return built.parsed
}

export async function deleteExtraItem(
  client: PanosClient,
  vsys: string,
  section: ConfigSectionId,
  name: string,
  scope?: string
): Promise<void> {
  const safe = name.trim()
  if (!safe) throw new PaError('VALIDATION', '对象名称不能为空')
  const entries = await readEntries(client, section, vsys, scope)
  const existing = entries.find((entry) => entryName(entry) === safe)
  if (!existing) throw new PaError('NOT_FOUND', `${sectionTitle(section)}“${safe}”不存在`)
  await client.configDelete(entryPath(collectionPath(section, vsys, scope), safe))
}

function rawSystem(client: PanosClient): Promise<XmlNode> {
  return client.configGet(`${devicePath()}/deviceconfig/system`).then((response) => {
    return isObject(response.result?.system) ? response.result.system : {}
  })
}

function readSystemSettings(system: XmlNode): DeviceSystemSettings {
  const dnsServers = isObject(system['dns-setting']) && isObject(system['dns-setting'].servers)
    ? system['dns-setting'].servers
    : {}
  const ntp = isObject(system['ntp-servers']) ? system['ntp-servers'] : {}
  return {
    hostname: textOf(system.hostname),
    domain: textOf(system.domain),
    timezone: textOf(system.timezone),
    locale: textOf(system.locale) || 'en',
    loginBanner: textOf(system['login-banner']),
    dnsPrimary: textOf(dnsServers.primary),
    dnsSecondary: textOf(dnsServers.secondary),
    ntpPrimary: textOf(ntp['primary-ntp-server']?.['ntp-server-address']),
    ntpSecondary: textOf(ntp['secondary-ntp-server']?.['ntp-server-address'])
  }
}

export async function getSystemSettings(client: PanosClient): Promise<DeviceSystemSettings> {
  return readSystemSettings(await rawSystem(client))
}

function validateSystemPatch(patch: DeviceSystemSettingsPatch): DeviceSystemSettingsPatch {
  const result: DeviceSystemSettingsPatch = {}
  const textFields: Array<[keyof DeviceSystemSettings, string, number]> = [
    ['hostname', '主机名', 63],
    ['domain', '域名', 253],
    ['timezone', '时区', 64],
    ['locale', '系统默认区域设置', 16],
    ['loginBanner', '登录横幅', 1024],
    ['dnsPrimary', '首选 DNS', 253],
    ['dnsSecondary', '备用 DNS', 253],
    ['ntpPrimary', '首选 NTP 服务器', 253],
    ['ntpSecondary', '备用 NTP 服务器', 253]
  ]
  for (const [key, label, max] of textFields) {
    if (patch[key] === undefined) continue
    const value = text(patch[key] as string)
    if (value.length > max) throw new PaError('VALIDATION', `${label}不能超过 ${max} 个字符`)
    result[key] = value
  }
  if (result.hostname && !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(result.hostname)) {
    throw new PaError('VALIDATION', '主机名只能包含字母、数字和连字符，且不能以连字符开头或结尾')
  }
  if (result.timezone !== undefined && !result.timezone) {
    throw new PaError('VALIDATION', '时区不能为空')
  }
  if (result.timezone && !/^[A-Za-z0-9_+\-/]+$/.test(result.timezone)) {
    throw new PaError('VALIDATION', '时区格式不正确，例如 Asia/Hong_Kong 或 US/Pacific')
  }
  if (
    result.locale !== undefined &&
    !['en', 'ja', 'es', 'fr', 'zh_CN', 'zh_TW', 'ko'].includes(result.locale)
  ) {
    throw new PaError('VALIDATION', '系统默认区域设置必须是 en、ja、es、fr、zh_CN、zh_TW 或 ko')
  }
  if (result.domain && !/^[A-Za-z0-9.-]+$/.test(result.domain)) {
    throw new PaError('VALIDATION', '域名只能包含字母、数字、点和连字符')
  }
  for (const [key, label] of [
    ['dnsPrimary', '首选 DNS'],
    ['dnsSecondary', '备用 DNS']
  ] as const) {
    const value = result[key]
    if (value && (/\s/.test(value) || !/^[A-Za-z0-9:.%-]+$/.test(value))) {
      throw new PaError('VALIDATION', `${label}格式不正确`)
    }
  }
  for (const [key, label] of [
    ['ntpPrimary', '首选 NTP 服务器'],
    ['ntpSecondary', '备用 NTP 服务器']
  ] as const) {
    const value = result[key]
    if (value && (/\s/.test(value) || !/^[A-Za-z0-9:.%-]+$/.test(value))) {
      throw new PaError('VALIDATION', `${label}格式不正确`)
    }
  }
  return result
}

async function setSystemScalar(
  client: PanosClient,
  tag: 'hostname' | 'domain' | 'timezone' | 'locale' | 'login-banner',
  value: string
): Promise<void> {
  const systemPath = `${devicePath()}/deviceconfig/system`
  if (!value) {
    await client.configDelete(`${systemPath}/${tag}`)
    return
  }
  await client.configSet(systemPath, xmlBuilder.build({ [tag]: value }))
}

async function setDnsSettings(
  client: PanosClient,
  raw: XmlNode,
  primary: string,
  secondary: string
): Promise<void> {
  const systemPath = `${devicePath()}/deviceconfig/system`
  const dnsSetting: XmlNode = isObject(raw['dns-setting']) ? structuredClone(raw['dns-setting']) : {}
  const servers: XmlNode = isObject(dnsSetting.servers) ? dnsSetting.servers : {}
  if (primary) servers.primary = primary
  else delete servers.primary
  if (secondary) servers.secondary = secondary
  else delete servers.secondary
  if (isObject(servers) && Object.keys(servers).filter((key) => !key.startsWith('@_')).length > 0) {
    dnsSetting.servers = servers
  } else {
    delete dnsSetting.servers
  }
  if (Object.keys(dnsSetting).filter((key) => !key.startsWith('@_')).length === 0) {
    await client.configDelete(`${systemPath}/dns-setting`)
    return
  }
  await client.configSet(systemPath, xmlBuilder.build({ 'dns-setting': stripMetadata(dnsSetting) }))
}

async function setNtpSettings(
  client: PanosClient,
  raw: XmlNode,
  primary: string,
  secondary: string
): Promise<void> {
  const systemPath = `${devicePath()}/deviceconfig/system`
  const ntp: XmlNode = isObject(raw['ntp-servers']) ? structuredClone(raw['ntp-servers']) : {}

  for (const [serverKey, value] of [
    ['primary-ntp-server', primary],
    ['secondary-ntp-server', secondary]
  ] as const) {
    const existing = isObject(ntp[serverKey]) ? ntp[serverKey] : {}
    if (value) {
      ntp[serverKey] = { ...existing, 'ntp-server-address': value }
    } else {
      delete existing['ntp-server-address']
      const remaining = Object.keys(existing).filter((key) => !key.startsWith('@_'))
      if (remaining.length > 0) ntp[serverKey] = existing
      else delete ntp[serverKey]
    }
  }

  if (Object.keys(ntp).filter((key) => !key.startsWith('@_')).length === 0) {
    await client.configDelete(`${systemPath}/ntp-servers`)
    return
  }
  await client.configSet(systemPath, xmlBuilder.build({ 'ntp-servers': stripMetadata(ntp) }))
}

export async function updateSystemSettings(
  client: PanosClient,
  patchInput: DeviceSystemSettingsPatch
): Promise<DeviceSystemSettings> {
  const patch = validateSystemPatch(patchInput)
  const raw = await rawSystem(client)
  const before = readSystemSettings(raw)

  if (patch.timezone !== undefined && patch.timezone !== before.timezone) {
    if (!patch.timezone) throw new PaError('VALIDATION', '时区不能为空')
  }
  for (const tag of ['hostname', 'domain', 'timezone', 'locale', 'login-banner'] as const) {
    const key = tag === 'login-banner' ? 'loginBanner' : (tag as 'hostname' | 'domain' | 'timezone' | 'locale')
    const next = patch[key]
    if (next !== undefined && next !== before[key]) {
      await setSystemScalar(client, tag, next)
    }
  }

  if (
    (patch.dnsPrimary !== undefined && patch.dnsPrimary !== before.dnsPrimary) ||
    (patch.dnsSecondary !== undefined && patch.dnsSecondary !== before.dnsSecondary)
  ) {
    await setDnsSettings(
      client,
      raw,
      patch.dnsPrimary ?? before.dnsPrimary,
      patch.dnsSecondary ?? before.dnsSecondary
    )
  }

  if (
    (patch.ntpPrimary !== undefined && patch.ntpPrimary !== before.ntpPrimary) ||
    (patch.ntpSecondary !== undefined && patch.ntpSecondary !== before.ntpSecondary)
  ) {
    await setNtpSettings(
      client,
      raw,
      patch.ntpPrimary ?? before.ntpPrimary,
      patch.ntpSecondary ?? before.ntpSecondary
    )
  }

  return getSystemSettings(client)
}



const LOG_TYPES: LogType[] = [
  'system',
  'traffic',
  'threat',
  'config',
  'url',
  'wildfire',
  'hipmatch',
  'globalprotect',
  'data',
  'corr',
  'corr-detail',
  'corr-categ',
  'userid',
  'auth',
  'gtp',
  'external',
  'iptag',
  'decryption',
  'tunnel'
]

const LOG_FIELD_LABELS: Record<string, string> = {
  receive_time: '接收时间',
  time_generated: '生成时间',
  high_res_timestamp: '高精度时间',
  type: '类型',
  subtype: '子类型',
  eventid: '事件 ID',
  severity: '严重级别',
  module: '模块',
  opaque: '内容',
  msg: '消息',
  description: '描述',
  src: '源地址',
  dst: '目的地址',
  sport: '源端口',
  dport: '目的端口',
  proto: '协议',
  app: '应用',
  rule: '规则',
  action: '动作',
  category: '类别',
  url: 'URL',
  user: '用户',
  from: '源区域',
  to: '目的区域',
  device_name: '设备',
  vsys: 'vsys',
  sessionid: '会话 ID',
  bytes: '字节',
  packets: '数据包',
  elapsed: '持续时间（秒）',
  threatid: '威胁 ID',
  threat: '威胁名称',
  filetype: '文件类型',
  filename: '文件名',
  verdict: '判定',
  direction: '方向',
  admin: '管理员',
  path: '路径',
  result: '结果',
  cfgpath: '配置路径',
  cmd: '命令',
  serial: '序列号',
  hostname: '主机名',
  srcip: '源 IP',
  dstip: '目的 IP'
}

function logFieldKey(key: string): string {
  return LOG_FIELD_LABELS[key] ?? classicLogFieldLabel(key, undefined, 'zh-CN')
}

function collectLogFields(value: unknown, prefix = '', keyPrefix = ''): LogField[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectLogFields(item, prefix, keyPrefix))
  }
  if (!isObject(value)) return []
  const fields: LogField[] = []
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith('@_')) {
      if (key === '@_logid') fields.push({ label: '日志 ID', value: textOf(child), key: 'logid' })
      continue
    }
    if (key === '#text' || key === '__cdata') continue
    const label = prefix ? `${prefix}.${key}` : logFieldKey(key)
    const keyPath = keyPrefix ? `${keyPrefix}.${key}` : key
    if (isObject(child)) {
      fields.push(...collectLogFields(child, label, keyPath))
      continue
    }
    const scalar = textOf(child)
    if (scalar) fields.push({ label, value: scalar, key: keyPath })
  }
  return fields
}

function collectLogValues(value: unknown, prefix = ''): Record<string, string> {
  const values: Record<string, string> = {}
  if (Array.isArray(value)) {
    for (const item of value) Object.assign(values, collectLogValues(item, prefix))
    return values
  }
  if (!isObject(value)) return values
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith('@_')) {
      if (key === '@_logid') {
        const logId = textOf(child)
        if (logId) values.logid = logId
      }
      continue
    }
    if (key === '#text' || key === '__cdata') continue
    const keyPath = prefix ? `${prefix}.${key}` : key
    if (isObject(child)) {
      Object.assign(values, collectLogValues(child, keyPath))
      continue
    }
    const scalar = textOf(child)
    if (scalar) values[keyPath] = scalar
  }
  return values
}

function logValue(entry: XmlNode, key: string): string {
  return textOf(entry[key])
}

function nonEmpty(values: string[]): string[] {
  return values.map((value) => value.trim()).filter(Boolean)
}

function logSummary(logType: LogType, entry: XmlNode): string {
  const src = logValue(entry, 'src')
  const dst = logValue(entry, 'dst')
  const sport = logValue(entry, 'sport')
  const dport = logValue(entry, 'dport')
  const action = logValue(entry, 'action')
  const app = logValue(entry, 'app')
  const rule = logValue(entry, 'rule')
  let summary = ''
  switch (logType) {
    case 'system':
      summary = nonEmpty([
        logValue(entry, 'opaque') || logValue(entry, 'msg') || logValue(entry, 'description'),
        logValue(entry, 'module') || logValue(entry, 'subtype')
      ]).join(' · ')
      break
    case 'traffic':
      summary = nonEmpty([
        src ? `${src}${sport ? `:${sport}` : ''}` : '',
        dst ? `${dst}${dport ? `:${dport}` : ''}` : '',
        app,
        action,
        rule
      ]).join(' → ')
      break
    case 'threat':
      summary = nonEmpty([
        src && dst ? `${src} → ${dst}` : src || dst,
        logValue(entry, 'threat') || logValue(entry, 'threatid'),
        action,
        logValue(entry, 'severity')
      ]).join(' · ')
      break
    case 'url':
      summary = nonEmpty([src, logValue(entry, 'url'), action]).join(' · ')
      break
    case 'config':
      summary = nonEmpty([
        logValue(entry, 'admin'),
        action || logValue(entry, 'cmd'),
        logValue(entry, 'path') || logValue(entry, 'cfgpath')
      ]).join(' · ')
      break
    case 'wildfire':
      summary = nonEmpty([
        src && dst ? `${src} → ${dst}` : src || dst,
        logValue(entry, 'filename') || logValue(entry, 'filetype'),
        logValue(entry, 'verdict') || action
      ]).join(' · ')
      break
    case 'tunnel':
      summary = nonEmpty([
        src && dst ? `${src} → ${dst}` : src || dst,
        logValue(entry, 'app'),
        logValue(entry, 'tunnel_insp_rule') || logValue(entry, 'rule'),
        action
      ]).join(' · ')
      break
  }
  if (summary) return summary
  const fallback = collectLogFields(entry)
    .filter((field) => !['日志 ID', '接收时间', '生成时间'].includes(field.label))
    .slice(0, 3)
    .map((field) => field.value)
  return fallback.join(' · ')
}

function extractLogEntries(logType: LogType, response: { result?: unknown }): { records: LogRecord[]; count: number } {
  const result = isObject(response.result) ? response.result : {}
  const logNode = result.log
  const logs = isObject(logNode) && isObject(logNode.logs) ? logNode.logs : isObject(logNode) ? logNode : {}
  const entries = toArray(logs.entry).filter((entry): entry is XmlNode => isObject(entry))
  const records = entries.map((entry, index) => ({
    id: textOf(entry['@_logid']) || textOf(entry.logid) || `log-${index}`,
    time: logValue(entry, 'receive_time') || logValue(entry, 'time_generated') || logValue(entry, 'high_res_timestamp'),
    summary: logSummary(logType, entry),
    fields: collectLogFields(entry),
    values: collectLogValues(entry)
  }))
  const count = Number(textOf(logs['@_count'])) || records.length
  return { records, count }
}

export async function queryLogs(client: PanosClient, request: LogQueryRequest): Promise<LogQueryResult> {
  const logType = (request.logType ?? 'system') as LogType
  if (!LOG_TYPES.includes(logType)) throw new PaError('VALIDATION', '不支持的日志类型')
  const count = Number(request.count)
  if (!Number.isInteger(count) || count < 1 || count > 5000) {
    throw new PaError('VALIDATION', '日志条数必须是 1-5000 之间的整数')
  }
  const skip = request.skip === undefined ? 0 : Number(request.skip)
  if (!Number.isInteger(skip) || skip < 0 || skip > 1_000_000) {
    throw new PaError('VALIDATION', '跳过条数必须是 0-1000000 之间的整数')
  }
  const dir = request.dir === 'forward' ? 'forward' : 'backward'
  const query = typeof request.query === 'string' ? request.query.trim() : ''
  if (query.length > 4096) throw new PaError('VALIDATION', '日志查询条件不能超过 4096 个字符')

  const response = await client.queryLog(logType, query, count, { skip, dir })
  const firstResult = isObject(response.result) ? response.result : {}
  const jobValue = firstResult.job
  let jobId = ''
  if (typeof jobValue === 'string' || typeof jobValue === 'number') jobId = String(jobValue)
  else if (isObject(jobValue)) jobId = textOf(jobValue.id)

  let current = response
  if (jobId) {
    const deadline = Date.now() + 45_000
    for (;;) {
      const result = isObject(current.result) ? current.result : {}
      const job = isObject(result.job) ? result.job : {}
      const status = textOf(job.status).toUpperCase()
      const jobResult = textOf(job.result).toUpperCase()
      if (status === 'FIN') {
        if (jobResult && jobResult !== 'OK') {
          throw new PaError('API', `日志查询任务失败（${jobResult || '未知错误'}）`)
        }
        break
      }
      if (status === 'FAIL' || status === 'ERROR') {
        throw new PaError('API', '日志查询任务失败')
      }
      if (Date.now() > deadline) {
        throw new PaError('TIMEOUT', '等待日志查询结果超时')
      }
      await new Promise((resolve) => setTimeout(resolve, 350))
      current = await client.getLogJob(jobId)
    }
  }

  const { records, count: returned } = extractLogEntries(logType, current)
  const normalized = records.slice(0, count)
  return {
    logType,
    query,
    count: Math.min(returned, normalized.length),
    records: normalized
  }
}
