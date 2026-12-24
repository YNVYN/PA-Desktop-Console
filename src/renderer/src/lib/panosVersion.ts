export interface PanosVersion {
  major: number
  minor: number
  patch: number
  raw: string
}

export type PanosFeatureId = 'ipsec.transportMode' | 'nat.persistentDipp' | 'ipsec.proxyIdTransport'

export interface PanosFeatureDefinition {
  /** First PAN-OS release that supports this API behavior. */
  minVersion: string
  label: string
  labelEn: string
}

/**
 * Version gates for features that are already implemented in both modes.
 *
 * Only capabilities that were added after the oldest supported release are
 * listed here. Features without different behavior across the supported
 * 10.1 / 11.1 / 12.1 / 12.2 releases do not need a gate.
 */
export const PANOS_FEATURES: Record<PanosFeatureId, PanosFeatureDefinition> = {
  'ipsec.transportMode': {
    minVersion: '11.0.0',
    label: 'IPSec 传输模式',
    labelEn: 'IPSec transport mode'
  },
  'nat.persistentDipp': {
    minVersion: '11.1.1',
    label: '持久动态 IP 和端口',
    labelEn: 'Persistent Dynamic IP and Port'
  },
  'ipsec.proxyIdTransport': {
    minVersion: '11.1.5',
    label: '传输模式代理 ID',
    labelEn: 'Proxy IDs in transport mode'
  }
}

export const SUPPORTED_PANOS_MINORS = ['10.1', '11.1', '12.1', '12.2'] as const

export function parsePanosVersion(input: string | undefined | null): PanosVersion | null {
  const raw = (input ?? '').trim()
  if (!raw) return null
  const match = raw.match(/^(\d+)\.(\d+)(?:\.(\d+))?/)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: match[3] ? Number(match[3]) : 0,
    raw
  }
}

export function comparePanosVersions(
  left: { major: number; minor: number; patch: number } | string | null | undefined,
  right: { major: number; minor: number; patch: number } | string | null | undefined
): number {
  const a = typeof left === 'string' ? parsePanosVersion(left) : left ?? null
  const b = typeof right === 'string' ? parsePanosVersion(right) : right ?? null
  if (!a || !b) return 0
  if (a.major !== b.major) return a.major < b.major ? -1 : 1
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1
  return 0
}

export function isPanosVersionAtLeast(version: string | undefined | null, minimum: string): boolean {
  const parsed = parsePanosVersion(version)
  if (!parsed) return true
  return comparePanosVersions(parsed, minimum) >= 0
}

export function isSupportedPanosVersion(version: string | undefined | null): boolean {
  const parsed = parsePanosVersion(version)
  if (!parsed) return true
  return SUPPORTED_PANOS_MINORS.includes(`${parsed.major}.${parsed.minor}` as (typeof SUPPORTED_PANOS_MINORS)[number])
}

export function panosSupportsFeature(version: string | undefined | null, feature: PanosFeatureId): boolean {
  return isPanosVersionAtLeast(version, PANOS_FEATURES[feature].minVersion)
}

export function panosFeatureMinimumLabel(feature: PanosFeatureId): string {
  return PANOS_FEATURES[feature].minVersion
}
