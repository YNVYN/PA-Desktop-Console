import ipaddr from 'ipaddr.js'
import type {
  AddressGroup,
  AddressObject,
  NatRule,
  SecurityRule,
  ServiceGroup,
  ServiceObject
} from '../shared/types'
import { PaError } from './errors'

const FORBIDDEN_NAME = /[<>&"'/\\]/
const CONTROL_CHAR = /[\u0000-\u001f\u007f]/

export function validateName(value: unknown, label: string, maxLength = 63): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name) throw new PaError('VALIDATION', `${label}不能为空`)
  if (name.length > maxLength) throw new PaError('VALIDATION', `${label}长度不能超过 ${maxLength} 个字符`)
  if (FORBIDDEN_NAME.test(name)) throw new PaError('VALIDATION', `${label}不能包含 < > & " ' / \\ 等字符`)
  if (CONTROL_CHAR.test(name)) throw new PaError('VALIDATION', `${label}不能包含控制字符`)
  if (name.toLowerCase() === 'any') throw new PaError('VALIDATION', `${label}不能使用保留名称 any`)
  return name
}

export function validateReferenceList(values: string[], label: string, allowEmpty = false): string[] {
  const list = [...new Set(values.map((value) => value.trim()).filter(Boolean))]
  if (!allowEmpty && list.length === 0) {
    throw new PaError('VALIDATION', `${label}至少需要填写一项`)
  }
  for (const value of list) {
    if (value.length > 63) throw new PaError('VALIDATION', `${label}中的项“${value}”超过 63 个字符`)
    if (FORBIDDEN_NAME.test(value)) throw new PaError('VALIDATION', `${label}中的项“${value}”包含非法字符`)
    if (CONTROL_CHAR.test(value)) throw new PaError('VALIDATION', `${label}中的项“${value}”包含控制字符`)
  }
  return list
}

export function validateTags(tags: string[]): string[] {
  return validateReferenceList(tags, '标签', true)
}

function isIp(value: string): boolean {
  try {
    const parsed = ipaddr.parse(value)
    return parsed.kind() === 'ipv4' || parsed.kind() === 'ipv6'
  } catch {
    return false
  }
}

function isIpOrCidr(value: string): boolean {
  try {
    if (value.includes('/')) {
      ipaddr.parseCIDR(value)
    } else {
      ipaddr.parse(value)
    }
    return true
  } catch {
    return false
  }
}

function isIpRange(value: string): boolean {
  const parts = value.split('-')
  if (parts.length !== 2) return false
  const [start, end] = parts.map((part) => part.trim())
  if (!isIp(start) || !isIp(end)) return false
  try {
    return ipaddr.parse(start).kind() === ipaddr.parse(end).kind()
  } catch {
    return false
  }
}

function isIpv4Wildcard(value: string): boolean {
  const parts = value.split('/')
  if (parts.length !== 2) return false
  return isIp(parts[0].trim()) && ipaddr.IPv4.isValid(parts[1].trim())
}

function isFqdn(value: string): boolean {
  let host = value.trim()
  if (!host) return false
  if (host.startsWith('*.')) host = host.slice(2)
  if (host.length > 253) return false
  const labels = host.split('.')
  if (labels.length < 2) return false
  return labels.every(
    (label) =>
      label.length >= 1 &&
      label.length <= 63 &&
      /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label)
  )
}

export function validateAddressValue(type: AddressObject['type'], value: string): void {
  if (!['ip-netmask', 'ip-range', 'ip-wildcard', 'fqdn'].includes(type)) {
    throw new PaError('VALIDATION', '不支持的地址类型')
  }
  const trimmed = value.trim()
  if (!trimmed) throw new PaError('VALIDATION', '地址值不能为空')
  if (type === 'ip-netmask' && !isIpOrCidr(trimmed)) {
    throw new PaError('VALIDATION', 'IP 地址格式不正确，应为 IPv4/IPv6 地址或 CIDR，如 10.0.0.1 或 10.0.0.0/24')
  }
  if (type === 'ip-range' && !isIpRange(trimmed)) {
    throw new PaError('VALIDATION', 'IP 范围格式不正确，应为 起始IP-结束IP，如 10.0.0.1-10.0.0.20')
  }
  if (type === 'ip-wildcard' && !isIpv4Wildcard(trimmed)) {
    throw new PaError('VALIDATION', 'IP 通配符格式不正确，应为 IPv4/掩码，如 10.0.0.0/255.255.255.0')
  }
  if (type === 'fqdn' && !isFqdn(trimmed)) {
    throw new PaError('VALIDATION', 'FQDN 格式不正确，如 example.com 或 *.example.com')
  }
}

export function validatePortList(value: string, label: string, allowAny: boolean): string {
  const trimmed = value.trim()
  if (!trimmed) throw new PaError('VALIDATION', `${label}不能为空`)
  if (allowAny && trimmed.toLowerCase() === 'any') return 'any'
  const items = trimmed.split(',').map((part) => part.trim()).filter(Boolean)
  if (items.length === 0) throw new PaError('VALIDATION', `${label}格式不正确`)
  for (const item of items) {
    let start = item
    let end = item
    if (item.includes('-')) {
      const parts = item.split('-').map((part) => part.trim())
      if (parts.length !== 2) throw new PaError('VALIDATION', `${label}“${item}”格式不正确`)
      ;[start, end] = parts
    }
    if (!/^\d+$/.test(start) || !/^\d+$/.test(end)) {
      throw new PaError('VALIDATION', `${label}“${item}”格式不正确`)
    }
    const startPort = Number(start)
    const endPort = Number(end)
    if (startPort < 1 || startPort > 65535 || endPort < 1 || endPort > 65535 || startPort > endPort) {
      throw new PaError('VALIDATION', `${label}“${item}”超出端口范围（1-65535）`)
    }
  }
  return trimmed
}

export function validateAddress(data: AddressObject): AddressObject {
  const name = validateName(data.name, '地址对象名称')
  validateAddressValue(data.type, data.value)
  const description = (data.description ?? '').trim()
  if (description.length > 1024) throw new PaError('VALIDATION', '描述不能超过 1024 个字符')
  return {
    name,
    type: data.type,
    value: data.value.trim(),
    description,
    tags: validateTags(data.tags ?? [])
  }
}

export function validateAddressGroup(data: AddressGroup): AddressGroup {
  const name = validateName(data.name, '地址组名称')
  const description = (data.description ?? '').trim()
  if (description.length > 1024) throw new PaError('VALIDATION', '描述不能超过 1024 个字符')
  if (data.mode === 'dynamic') {
    const filter = (data.filter ?? '').trim()
    if (!filter) throw new PaError('VALIDATION', '动态地址组必须填写过滤器表达式')
    return { name, mode: 'dynamic', members: [], filter, description, tags: validateTags(data.tags ?? []) }
  }
  return {
    name,
    mode: 'static',
    members: validateReferenceList(data.members ?? [], '地址组成员'),
    filter: '',
    description,
    tags: validateTags(data.tags ?? [])
  }
}

export function validateService(data: ServiceObject): ServiceObject {
  const name = validateName(data.name, '服务对象名称')
  if (data.protocol !== 'tcp' && data.protocol !== 'udp') {
    throw new PaError('VALIDATION', '服务协议必须是 TCP 或 UDP')
  }
  const port = validatePortList(data.port, '目的端口', false)
  const sourcePort = validatePortList(data.sourcePort || 'any', '源端口', true)
  const description = (data.description ?? '').trim()
  if (description.length > 1024) throw new PaError('VALIDATION', '描述不能超过 1024 个字符')
  return {
    name,
    protocol: data.protocol,
    port,
    sourcePort,
    description,
    tags: validateTags(data.tags ?? [])
  }
}

export function validateServiceGroup(data: ServiceGroup): ServiceGroup {
  const name = validateName(data.name, '服务组名称')
  return {
    name,
    members: validateReferenceList(data.members ?? [], '服务组成员'),
    tags: validateTags(data.tags ?? [])
  }
}

const RULE_ACTIONS = new Set(['allow', 'deny', 'drop', 'reset-client', 'reset-server', 'reset-both'])

export function validateRule(data: SecurityRule): SecurityRule {
  const name = validateName(data.name, '安全策略名称')
  if (!RULE_ACTIONS.has(data.action)) throw new PaError('VALIDATION', '不支持的策略动作')
  const description = (data.description ?? '').trim()
  if (description.length > 1024) throw new PaError('VALIDATION', '描述不能超过 1024 个字符')
  const rawRuleType = data.ruleType ?? 'universal'
  if (!['universal', 'intrazone', 'interzone'].includes(rawRuleType)) {
    throw new PaError('VALIDATION', '不支持的规则类型')
  }
  const ruleType = rawRuleType as 'universal' | 'intrazone' | 'interzone'
  const fromZones = validateReferenceList(data.fromZones ?? [], '源区域')
  const toZones = ruleType === 'intrazone' ? fromZones : validateReferenceList(data.toZones ?? [], '目的区域')
  const action = data.action
  const logStart = Boolean(data.logStart)
  const logEnd = data.logEnd === undefined ? true : Boolean(data.logEnd)
  const groupTag = (data.groupTag ?? '').trim()
  if (groupTag.length > 127) throw new PaError('VALIDATION', '分组标记不能超过 127 个字符')
  return {
    name,
    description,
    tags: validateTags(data.tags ?? []),
    fromZones,
    toZones,
    sources: validateReferenceList(data.sources ?? [], '源地址'),
    destinations: validateReferenceList(data.destinations ?? [], '目的地址'),
    sourceUsers: validateReferenceList(data.sourceUsers ?? [], '源用户', true),
    categories: validateReferenceList(data.categories ?? [], 'URL 类别', true),
    applications: validateReferenceList(data.applications ?? [], '应用'),
    services: validateReferenceList(data.services ?? [], '服务'),
    action,
    logSetting: (data.logSetting ?? '').trim(),
    schedule: (data.schedule ?? '').trim(),
    disabled: Boolean(data.disabled),
    negateSource: Boolean(data.negateSource),
    negateDestination: Boolean(data.negateDestination),
    ruleType,
    logStart,
    logEnd,
    icmpUnreachable: action === 'allow' || action === 'deny' ? false : Boolean(data.icmpUnreachable),
    disableServerResponseInspection: Boolean(data.disableServerResponseInspection),
    groupTag
  }
}

export function validateNat(data: NatRule): NatRule {
  const name = validateName(data.name, 'NAT 策略名称')
  const description = (data.description ?? '').trim()
  if (description.length > 1024) throw new PaError('VALIDATION', '描述不能超过 1024 个字符')
  const natType = data.natType ?? 'ipv4'
  if (!['ipv4', 'nat64', 'nptv6'].includes(natType)) {
    throw new PaError('VALIDATION', '不支持的 NAT 类型')
  }
  const haBinding = data.haBinding ?? 'primary'
  if (!['primary', 'both', '0', '1'].includes(haBinding)) {
    throw new PaError('VALIDATION', '不支持的 HA 绑定方式')
  }
  const groupTag = (data.groupTag ?? '').trim()
  if (groupTag.length > 127) throw new PaError('VALIDATION', '分组标记不能超过 127 个字符')
  const fromZones = validateReferenceList(data.fromZones ?? [], '源区域', false)
  const toZones = validateReferenceList(data.toZones ?? [], '目的区域', false)
  if (toZones.length === 1 && toZones[0].toLowerCase() === 'any') {
    throw new PaError('VALIDATION', 'NAT 策略的目的区域不能为 any，请选择已配置的安全区域')
  }
  const sources = validateReferenceList(data.sources ?? [], '源地址')
  const destinations = validateReferenceList(data.destinations ?? [], '目的地址')
  const service = (data.service ?? '').trim() || 'any'
  const st = data.sourceTranslation
  if (!st) throw new PaError('VALIDATION', '缺少源地址转换设置')
  if (!['none', 'dynamic-ip-and-port', 'persistent-dynamic-ip-and-port', 'dynamic-ip', 'static-ip'].includes(st.type)) {
    throw new PaError('VALIDATION', '不支持的源地址转换类型')
  }
  const translated = validateReferenceList(st.translatedAddresses ?? [], '转换后地址', true)
  for (const addr of translated) {
    if (!isIp(addr) && !isIpRange(addr)) {
      throw new PaError('VALIDATION', `转换后地址“${addr}”不是有效的 IP 地址或范围`)
    }
  }
  if (st.type === 'dynamic-ip' && translated.length === 0) {
    throw new PaError('VALIDATION', '动态 IP 转换至少需要一个转换后地址')
  }
  if ((st.type === 'dynamic-ip-and-port' || st.type === 'persistent-dynamic-ip-and-port') && !st.interfaceAddress && translated.length === 0) {
    throw new PaError('VALIDATION', '动态 IP 和端口转换需要指定出接口或至少一个转换后地址')
  }
  if (st.type === 'static-ip' && translated.length !== 1) {
    throw new PaError('VALIDATION', '静态 IP 转换需要一个转换后地址')
  }
  if (st.interfaceAddress && !/^[A-Za-z0-9._/-]+$/.test(st.interfaceAddress.trim())) {
    throw new PaError('VALIDATION', '转换接口名称格式不正确')
  }
  const fallbackTranslated = validateReferenceList(st.fallbackTranslatedAddresses ?? [], '回退转换后地址', true)
  for (const addr of fallbackTranslated) {
    if (!isIp(addr) && !isIpRange(addr)) {
      throw new PaError('VALIDATION', `回退转换后地址“${addr}”不是有效的 IP 地址或范围`)
    }
  }
  const fallbackInterface = (st.fallbackInterfaceAddress ?? '').trim()
  if (fallbackInterface && !/^[A-Za-z0-9._/-]+$/.test(fallbackInterface)) {
    throw new PaError('VALIDATION', '回退转换接口名称格式不正确')
  }
  if (fallbackInterface && fallbackTranslated.length > 0) {
    throw new PaError('VALIDATION', '回退转换接口与回退转换后地址只能配置一种')
  }
  if (natType === 'nptv6' && ['dynamic-ip-and-port', 'persistent-dynamic-ip-and-port', 'dynamic-ip'].includes(st.type)) {
    throw new PaError('VALIDATION', 'NPTv6 不支持动态源地址转换')
  }
  const dt = data.destinationTranslation ?? {}
  const ddt = data.dynamicDestinationTranslation ?? {}
  const staticDestination = Boolean(dt.translatedAddress || dt.translatedPort || dt.dnsRewrite)
  const dynamicDestination = Boolean(ddt.translatedAddress || ddt.translatedPort || ddt.distribution)
  if (staticDestination && dynamicDestination) {
    throw new PaError('VALIDATION', '目的静态转换与动态目的转换不能同时配置')
  }
  if (dt.translatedAddress) {
    if (!isIp(dt.translatedAddress.trim())) {
      throw new PaError('VALIDATION', '目的转换地址必须是 IP 地址')
    }
  }
  if (dt.translatedPort && !/^\d+$/.test(dt.translatedPort.trim())) {
    throw new PaError('VALIDATION', '目的转换端口必须是 1-65535 的数字')
  }
  if (dt.translatedPort && (Number(dt.translatedPort) < 1 || Number(dt.translatedPort) > 65535)) {
    throw new PaError('VALIDATION', '目的转换端口必须是 1-65535 的数字')
  }
  if (dt.dnsRewrite && natType !== 'ipv4') {
    throw new PaError('VALIDATION', 'DNS Rewrite 仅支持 IPv4 NAT')
  }
  if (dynamicDestination) {
    if (ddt.translatedAddress) {
      if (!isIp(ddt.translatedAddress.trim())) {
        throw new PaError('VALIDATION', '动态目的转换地址必须是 IP 地址')
      }
    }
    if (ddt.translatedPort && (!/^\d+$/.test(ddt.translatedPort.trim()) || Number(ddt.translatedPort) < 1 || Number(ddt.translatedPort) > 65535)) {
      throw new PaError('VALIDATION', '动态目的转换端口必须是 1-65535 的数字')
    }
    if (ddt.distribution && !['round-robin', 'source-ip-hash', 'ip-modulo', 'ip-hash', 'least-sessions'].includes(ddt.distribution)) {
      throw new PaError('VALIDATION', '不支持的动态目的转换分发方式')
    }
    if (natType === 'nptv6') {
      throw new PaError('VALIDATION', 'NPTv6 不支持动态目的地址转换')
    }
  }
  if (st.type === 'none' && !dt.translatedAddress && !dynamicDestination) {
    throw new PaError('VALIDATION', '未配置源地址转换时，必须至少配置目的地址转换')
  }
  return {
    name,
    description,
    tags: validateTags(data.tags ?? []),
    fromZones,
    toZones,
    sources,
    destinations,
    service,
    toInterface: (data.toInterface ?? '').trim(),
    sourceTranslation: {
      type: st.type,
      interfaceAddress: st.interfaceAddress?.trim() || undefined,
      translatedAddresses: translated,
      fallbackTranslatedAddresses: fallbackTranslated.length > 0 ? fallbackTranslated : undefined,
      fallbackInterfaceAddress: fallbackInterface || undefined,
      biDirectional: st.type === 'static-ip' ? Boolean(st.biDirectional) : undefined
    },
    destinationTranslation: {
      translatedAddress: dt.translatedAddress?.trim() || undefined,
      translatedPort: dt.translatedPort?.trim() || undefined,
      dnsRewrite: Boolean(dt.dnsRewrite),
      dnsRewriteDirection: dt.dnsRewrite ? (dt.dnsRewriteDirection === 'forward' ? 'forward' : 'reverse') : undefined
    },
    dynamicDestinationTranslation: dynamicDestination
      ? {
          translatedAddress: ddt.translatedAddress?.trim() || undefined,
          translatedPort: ddt.translatedPort?.trim() || undefined,
          distribution: ddt.distribution?.trim() || 'round-robin'
        }
      : undefined,
    natType,
    haBinding,
    groupTag,
    disabled: Boolean(data.disabled)
  }
}

export function assertUniqueName(records: Array<{ name: string }>, name: string, label: string): void {
  if (records.some((item) => item.name === name)) {
    throw new PaError('CONFLICT', `${label}“${name}”已存在`)
  }
}
