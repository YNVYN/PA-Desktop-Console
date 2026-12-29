import { unwrap } from './api'
import {
  buildXPath,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement,
  type PathStep,
  type XmlElement
} from './configSchema'
import { schemaPathToSteps } from './webuiConfig'

export const SERVICE_ROUTE_SCHEMA_PATH = 'devices.entry.deviceconfig.system.route'
const NETWORK_INTERFACE_SCHEMA_PATH = 'devices.entry.network.interface'

export interface ServiceRouteService {
  id: string
  zh: string
  en: string
}

export const SERVICE_ROUTE_SERVICES: ServiceRouteService[] = [
  { id: 'adem', zh: 'Adem', en: 'Adem' },
  { id: 'autofocus', zh: 'AutoFocus', en: 'AutoFocus' },
  { id: 'crl-status', zh: 'CRL 状态', en: 'CRL Status' },
  { id: 'data-services', zh: '数据服务', en: 'Data Services' },
  { id: 'ddns', zh: 'DDNS', en: 'DDNS' },
  { id: 'deployments', zh: 'Panorama 推送的更新', en: 'Panorama pushed updates' },
  { id: 'dns', zh: 'DNS', en: 'DNS' },
  { id: 'edl-updates', zh: '外部动态列表', en: 'External Dynamic Lists' },
  { id: 'email', zh: '电子邮件', en: 'Email' },
  { id: 'hsm', zh: 'HSM', en: 'HSM' },
  { id: 'http', zh: 'HTTP', en: 'HTTP' },
  { id: 'iot', zh: 'IoT', en: 'IoT' },
  { id: 'kerberos', zh: 'Kerberos', en: 'Kerberos' },
  { id: 'ldap', zh: 'LDAP', en: 'LDAP' },
  { id: 'mdm', zh: 'MDM', en: 'MDM' },
  { id: 'mfa', zh: 'Mfa', en: 'MFA' },
  { id: 'netflow', zh: 'Netflow', en: 'Netflow' },
  { id: 'ntp', zh: 'NTP', en: 'NTP' },
  { id: 'paloalto-networks-services', zh: 'Palo Alto Networks 服务', en: 'Palo Alto Networks Services' },
  { id: 'panorama', zh: 'Panorama', en: 'Panorama' },
  { id: 'proxy', zh: '代理', en: 'Proxy' },
  { id: 'radius', zh: 'Radius', en: 'RADIUS' },
  { id: 'scep', zh: 'SCEP', en: 'SCEP' },
  { id: 'snmp', zh: 'SNMP 陷阱', en: 'SNMP Trap' },
  { id: 'syslog', zh: 'Syslog', en: 'Syslog' },
  { id: 'tacplus', zh: 'TACACS+', en: 'TACACS+' },
  { id: 'uid-agent', zh: 'UID Agent', en: 'UID Agent' },
  { id: 'url-updates', zh: 'URL 更新', en: 'URL Updates' },
  { id: 'vmmonitor', zh: 'VM 监视器', en: 'VM Monitor' },
  { id: 'wildfire-private', zh: 'WildFire-Private', en: 'WildFire-Private' },
  { id: 'ztp', zh: 'ZTP', en: 'ZTP' }
]

export const SERVICE_ROUTE_SERVICE_IDS = new Set(SERVICE_ROUTE_SERVICES.map((service) => service.id))

export function serviceRouteLabel(service: ServiceRouteService, isEnglish: boolean): string {
  return isEnglish ? service.en : service.zh
}

export interface ServiceRouteRow {
  name: string
  ipv4Interface: string
  ipv4Address: string
  ipv6Interface: string
  ipv6Address: string
}

export interface ServiceRouteDestinationRow {
  name: string
  interface: string
  address: string
}

export type ServiceRouteMode = 'management' | 'custom'

export interface ServiceRouteState {
  mode: ServiceRouteMode
  services: ServiceRouteRow[]
  destinations: ServiceRouteDestinationRow[]
}

export interface ServiceRouteInterfaceInfo {
  name: string
  ipv4: string[]
  ipv6: string[]
}

function child(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((item) => item.tag === tag) ?? null
}

function childText(parent: XmlElement | null | undefined, tag: string): string {
  return child(parent, tag)?.text?.trim() ?? ''
}

function sourceFields(parent: XmlElement | null, tag: 'source' | 'source-v6'): { interfaceValue: string; addressValue: string } {
  const source = child(parent, tag)
  return {
    interfaceValue: childText(source, 'interface'),
    addressValue: childText(source, 'address')
  }
}

export function serviceRouteSteps(): PathStep[] {
  const steps = schemaPathToSteps(SERVICE_ROUTE_SCHEMA_PATH, 'vsys1')
  if (!steps) throw new Error('无法解析服务路由路径')
  return steps
}

export function serviceRouteXPath(): string {
  return buildXPath(serviceRouteSteps())
}

export function emptyServiceRouteState(): ServiceRouteState {
  return {
    mode: 'management',
    services: SERVICE_ROUTE_SERVICES.map((service) => ({
      name: service.id,
      ipv4Interface: '',
      ipv4Address: '',
      ipv6Interface: '',
      ipv6Address: ''
    })),
    destinations: []
  }
}

export function serviceRouteStateFromRoot(root: XmlElement | null | undefined): ServiceRouteState {
  const state = emptyServiceRouteState()
  if (!root) return state
  const serviceEntries = child(root, 'service')?.children.filter((item) => item.tag === 'entry') ?? []
  const byName = new Map(serviceEntries.map((entry) => [entry.attributes.name ?? '', entry]))
  for (const row of state.services) {
    const entry = byName.get(row.name)
    if (!entry) continue
    const source = sourceFields(entry, 'source')
    const source6 = sourceFields(entry, 'source-v6')
    row.ipv4Interface = source.interfaceValue
    row.ipv4Address = source.addressValue
    row.ipv6Interface = source6.interfaceValue
    row.ipv6Address = source6.addressValue
  }
  const destinationEntries = child(root, 'destination')?.children.filter((item) => item.tag === 'entry') ?? []
  state.destinations = destinationEntries.map((entry) => {
    const source = sourceFields(entry, 'source')
    return {
      name: entry.attributes.name ?? '',
      interface: source.interfaceValue,
      address: source.addressValue
    }
  })
  state.mode = serviceEntries.length > 0 || state.destinations.length > 0 ? 'custom' : 'management'
  return state
}

export async function fetchServiceRouteRoot(): Promise<XmlElement | null> {
  try {
    const result = await unwrap(
      window.pa.executeRawApi({ action: 'get', xpath: serviceRouteXPath() })
    )
    return parseConfigResponse(result.raw, serviceRouteSteps())
  } catch (error) {
    if (isMissingNodeError(error)) return null
    throw error
  }
}

function buildSourceElement(
  parentTag: 'source' | 'source-v6',
  interfaceValue: string,
  addressValue: string,
  alwaysInclude: boolean
): XmlElement | null {
  const interfaceName = interfaceValue.trim()
  const address = addressValue.trim()
  if (!interfaceName && !address && !alwaysInclude) return null
  const source = emptyElement(parentTag)
  if (interfaceName) {
    const element = emptyElement('interface')
    element.text = interfaceName
    source.children.push(element)
  }
  if (address) {
    const element = emptyElement('address')
    element.text = address
    source.children.push(element)
  }
  return source
}

function buildServiceEntry(
  row: ServiceRouteRow,
  existing: XmlElement | undefined
): XmlElement | null {
  const hasIpv4 = Boolean(row.ipv4Interface.trim() || row.ipv4Address.trim())
  const hasIpv6 = Boolean(row.ipv6Interface.trim() || row.ipv6Address.trim())
  if (!existing && !hasIpv4 && !hasIpv6) return null

  const entry = existing ?? emptyElement('entry', { name: row.name })
  entry.attributes.name = row.name
  const preserved = entry.children.filter((item) => item.tag !== 'source' && item.tag !== 'source-v6')
  const source = buildSourceElement('source', row.ipv4Interface, row.ipv4Address, false)
  const source6 = buildSourceElement('source-v6', row.ipv6Interface, row.ipv6Address, false)
  entry.children = [
    ...(source ? [source] : []),
    ...(source6 ? [source6] : []),
    ...preserved
  ]
  if (entry.children.length === 0 && Object.keys(entry.attributes).every((key) => key === 'name')) {
    return null
  }
  return entry
}

function buildDestinationEntry(
  row: ServiceRouteDestinationRow,
  existing: XmlElement | undefined
): XmlElement | null {
  const name = row.name.trim()
  if (!name) return null
  const entry = existing ?? emptyElement('entry', { name })
  entry.attributes.name = name
  const preserved = entry.children.filter((item) => item.tag !== 'source')
  const source = buildSourceElement('source', row.interface, row.address, true)
  entry.children = [...(source ? [source] : []), ...preserved]
  return entry
}

function routeChildrenWithout(parent: XmlElement, tag: string): XmlElement[] {
  return parent.children.filter((item) => item.tag !== tag)
}

export function applyServiceRouteStateToRoot(root: XmlElement, state: ServiceRouteState): void {
  const currentService = child(root, 'service')
  const existingServiceEntries =
    currentService?.children.filter((item) => item.tag === 'entry') ?? []
  const knownExisting = new Map(
    existingServiceEntries
      .filter((entry) => SERVICE_ROUTE_SERVICE_IDS.has(entry.attributes.name ?? ''))
      .map((entry) => [entry.attributes.name ?? '', entry])
  )
  const unknownServiceEntries = existingServiceEntries.filter(
    (entry) => !SERVICE_ROUTE_SERVICE_IDS.has(entry.attributes.name ?? '')
  )

  if (state.mode === 'custom') {
    const serviceRows = new Map(state.services.map((row) => [row.name, row]))
    const nextServiceEntries: XmlElement[] = []
    for (const service of SERVICE_ROUTE_SERVICES) {
      const row = serviceRows.get(service.id)
      if (!row) continue
      const entry = buildServiceEntry(row, knownExisting.get(service.id))
      if (entry) nextServiceEntries.push(entry)
    }
    nextServiceEntries.push(...unknownServiceEntries)

    if (nextServiceEntries.length > 0) {
      const service = currentService ?? emptyElement('service')
      service.children = nextServiceEntries
      if (!currentService) {
        const destinationIndex = root.children.findIndex((item) => item.tag === 'destination')
        root.children.splice(destinationIndex >= 0 ? destinationIndex : root.children.length, 0, service)
      }
    } else if (currentService) {
      root.children = routeChildrenWithout(root, 'service')
    }

    const currentDestination = child(root, 'destination')
    const existingDestinationEntries =
      currentDestination?.children.filter((item) => item.tag === 'entry') ?? []
    const destinationByName = new Map(
      existingDestinationEntries.map((entry) => [entry.attributes.name ?? '', entry])
    )
    const nextDestinationEntries = state.destinations
      .map((row) => buildDestinationEntry(row, destinationByName.get(row.name.trim())))
      .filter((entry): entry is XmlElement => Boolean(entry))
    if (nextDestinationEntries.length > 0) {
      const destination = currentDestination ?? emptyElement('destination')
      destination.children = nextDestinationEntries
      if (!currentDestination) root.children.push(destination)
    } else if (currentDestination) {
      root.children = routeChildrenWithout(root, 'destination')
    }
  } else {
    root.children = root.children.filter((item) => item.tag !== 'service' && item.tag !== 'destination')
  }

}

export async function saveServiceRouteState(state: ServiceRouteState): Promise<void> {
  const fresh = await fetchServiceRouteRoot()
  const root = fresh ?? emptyElement('route')
  applyServiceRouteStateToRoot(root, state)

  if (fresh === null && root.children.length === 0) return

  if (fresh !== null && root.children.length === 0 && Object.keys(root.attributes).length === 0) {
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: serviceRouteXPath() }))
    } catch (error) {
      if (!isMissingNodeError(error)) throw error
    }
    return
  }

  const xpath = serviceRouteXPath()
  const element = serializeElement(root)
  try {
    await unwrap(window.pa.executeRawApi({ action: 'edit', xpath, element }))
  } catch (error) {
    if (fresh === null && isMissingNodeError(error)) {
      const parentXPath = buildXPath(serviceRouteSteps().slice(0, -1))
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: parentXPath, element }))
      return
    }
    throw error
  }
}

function looksIpv4(value: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?$/.test(value.trim())
}

function looksIpv6(value: string): boolean {
  return value.includes(':') && /^[0-9a-fA-F:.]+(?:\/\d{1,3})?$/.test(value.trim())
}

function collectAddresses(
  entry: XmlElement,
  family: 'ip' | 'ipv6',
  out: Set<string>
): void {
  for (const item of entry.children) {
    if (item.tag === family) {
      for (const address of item.children) {
        if (address.tag !== 'entry') continue
        const name = (address.attributes.name ?? '').trim()
        if (!name) continue
        if (family === 'ip' && looksIpv4(name)) out.add(name)
        if (family === 'ipv6' && looksIpv6(name)) out.add(name)
      }
    }
    collectAddresses(item, family, out)
  }
}

function addInterfaceEntry(entry: XmlElement, out: Map<string, ServiceRouteInterfaceInfo>): void {
  const name = (entry.attributes.name ?? '').trim()
  if (name) {
    const ipv4 = new Set<string>()
    const ipv6 = new Set<string>()
    collectAddresses(entry, 'ip', ipv4)
    collectAddresses(entry, 'ipv6', ipv6)
    const existing = out.get(name)
    out.set(name, {
      name,
      ipv4: [...new Set([...(existing?.ipv4 ?? []), ...ipv4])],
      ipv6: [...new Set([...(existing?.ipv6 ?? []), ...ipv6])]
    })
  }
  const units = entry.children.find((item) => item.tag === 'units')
  for (const unit of units?.children ?? []) {
    if (unit.tag === 'entry') addInterfaceEntry(unit, out)
  }
}

export async function fetchServiceRouteInterfaces(): Promise<ServiceRouteInterfaceInfo[]> {
  const steps = schemaPathToSteps(NETWORK_INTERFACE_SCHEMA_PATH, 'vsys1')
  if (!steps) return []
  let root: XmlElement | null = null
  try {
    const result = await unwrap(
      window.pa.executeRawApi({ action: 'get', xpath: buildXPath(steps) })
    )
    root = parseConfigResponse(result.raw, steps)
  } catch (error) {
    if (!isMissingNodeError(error)) throw error
  }
  if (!root) return []
  const found = new Map<string, ServiceRouteInterfaceInfo>()
  for (const typeNode of root.children) {
    for (const entry of typeNode.children) {
      if (entry.tag === 'entry') addInterfaceEntry(entry, found)
    }
    const units = typeNode.children.find((item) => item.tag === 'units')
    for (const entry of units?.children ?? []) {
      if (entry.tag === 'entry') addInterfaceEntry(entry, found)
    }
  }
  return [...found.values()].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
}

export function serviceRouteDefaultDisplay(
  value: string,
  isEnglish: boolean,
  kind: 'service' | 'destination'
): string {
  if (!value) {
    if (kind === 'destination') return isEnglish ? 'Any' : '任何'
    return isEnglish ? 'Use default' : '使用默认值'
  }
  if (value === 'management') return isEnglish ? 'MGT' : '管理'
  return value
}

export function serviceInterfaceDisplay(value: string, isEnglish: boolean): string {
  if (value === 'management') return isEnglish ? 'MGT' : '管理'
  return value
}

export function serviceRouteSourceValue(value: string): string {
  return value.trim()
}
