import { XMLParser } from 'fast-xml-parser'

export type DhcpAllocationRow = {
  ip: string
  mac: string
  state: string
  duration: string
  leaseTime: string
}

export type DhcpAllocationParseResult = {
  interfaceName: string
  rows: DhcpAllocationRow[]
  message: string
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true
})

function asArray<T>(value: T | T[] | null | undefined): T[] {
  if (value === null || value === undefined) return []
  return Array.isArray(value) ? value : [value]
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (value && typeof value === 'object' && '#text' in value) return String((value as Record<string, unknown>)['#text'] ?? '').trim()
  return ''
}

export function parseDhcpAllocationResponse(raw: string, fallbackInterface = ''): DhcpAllocationParseResult {
  if (!raw.trim()) return { interfaceName: fallbackInterface, rows: [], message: '' }
  let doc: Record<string, any>
  try {
    doc = parser.parse(raw) as Record<string, any>
  } catch (failure) {
    return { interfaceName: fallbackInterface, rows: [], message: String(failure) }
  }
  const response = doc?.response ?? {}
  const result = response?.result ?? {}
  const candidates = asArray<Record<string, any>>(result?.interface)
  const iface = candidates.find((candidate) => candidate?.['@_name'] === fallbackInterface) ?? candidates[0]
  const message = textOf(result?.msg) || textOf(response?.msg)
  if (!iface) return { interfaceName: fallbackInterface, rows: [], message }
  const rows = asArray<Record<string, any>>(iface.entry).map((entry) => ({
    ip: textOf(entry?.ip),
    mac: textOf(entry?.mac),
    state: textOf(entry?.state),
    duration: textOf(entry?.duration),
    leaseTime: textOf(entry?.leasetime)
  }))
  return { interfaceName: textOf(iface['@_name']) || fallbackInterface, rows, message }
}
