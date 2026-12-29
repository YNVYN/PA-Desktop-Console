import { unwrap } from './api'
import { parseConfigResponse, type XmlElement } from './configSchema'

export const CONTENT_INFO_COMMAND =
  '<request><content><upgrade><info/></upgrade></content></request>'
export const CONTENT_CHECK_COMMAND =
  '<request><content><upgrade><check/></upgrade></content></request>'
export const LICENSE_INFO_COMMAND = '<request><license><info/></license></request>'

export async function runPanosOperation(
  command: string,
  options: { timeoutMs?: number } = {}
): Promise<string> {
  const result = await unwrap(window.pa.executeRawApi({ action: 'op', command, timeoutMs: options.timeoutMs }))
  return result.raw
}

function child(node: XmlElement | null, tag: string): XmlElement | null {
  if (!node) return null
  return node.children.find((item) => item.tag === tag) ?? null
}

function descendants(node: XmlElement | null, tag: string): XmlElement[] {
  if (!node) return []
  const found: XmlElement[] = []
  const visit = (item: XmlElement): void => {
    if (item.tag === tag) found.push(item)
    for (const next of item.children) visit(next)
  }
  visit(node)
  return found
}

function directChildEntries(node: XmlElement | null): XmlElement[] {
  if (!node) return []
  return node.children.filter((item) => item.tag === 'entry')
}

function text(node: XmlElement | null | undefined): string {
  if (!node) return ''
  if (node.children.length === 0) return (node.text ?? '').trim()
  return node.children.map((item) => text(item)).filter(Boolean).join(', ').trim()
}

function value(node: XmlElement | null, tag: string): string {
  return text(child(node, tag))
}

export interface LicenseEntry {
  feature: string
  description: string
  serial: string
  issued: string
  expires: string
  expired: string
  fallback: string
}

export interface LicenseInfo {
  entries: LicenseEntry[]
}

export function parseLicenseInfo(raw: string): LicenseInfo {
  const root = parseConfigResponse(raw, [])
  const containers = [
    ...descendants(root, 'licenses'),
    ...descendants(root, 'license')
  ]
  const entries = containers.flatMap((container) => directChildEntries(container))
  return {
    entries: entries.map((entry) => {
      const known = new Set([
        'feature',
        'description',
        'serial',
        'issued',
        'expires',
        'expired',
        'authcode',
        'auth-code'
      ])
      const fallback = entry.children
        .filter((item) => !known.has(item.tag) && text(item))
        .map((item) => `${item.tag}: ${text(item)}`)
        .join('; ')
      return {
        feature: value(entry, 'feature'),
        description: value(entry, 'description'),
        serial: value(entry, 'serial'),
        issued: value(entry, 'issued'),
        expires: value(entry, 'expires'),
        expired: value(entry, 'expired'),
        fallback
      }
    })
  }
}

export interface ContentUpdateEntry {
  version: string
  filename: string
  features: string
  type: string
  size: string
  sha256: string
  releasedOn: string
  downloaded: string
  current: string
  latest: string
  releaseNotes: string
  groupKey: 'content' | 'iot'
}

export interface ContentUpdateInfo {
  lastUpdatedAt: string
  message: string
  entries: ContentUpdateEntry[]
}

function firstVersionsContainer(node: XmlElement | null): XmlElement | null {
  if (!node) return null
  if (node.children.some((item) => item.tag === 'versions')) return node
  for (const item of node.children) {
    const found = firstVersionsContainer(item)
    if (found) return found
  }
  return null
}

export function parseContentUpdates(raw: string): ContentUpdateInfo {
  const root = parseConfigResponse(raw, [])
  const versionContainer = firstVersionsContainer(root)
  const contentContainer =
    versionContainer ?? (root ? descendants(root, 'content-updates')[0] ?? null : null)
  const container = versionContainer ?? contentContainer
  const versions =
    child(versionContainer, 'versions') ??
    (root ? descendants(root, 'versions')[0] ?? null : null)
  // The firewall returns a single content list directly under
  // <content-updates> on newer releases, while some responses wrap entries in
  // <versions>. Support both shapes instead of silently showing an empty list.
  const entries = directChildEntries(versions ?? container)
  const lastUpdatedAt =
    container?.attributes['last-updated-at'] ??
    versions?.attributes['last-updated-at'] ??
    ''
  const message = value(container, 'msg') || value(root, 'msg')
  return {
    lastUpdatedAt,
    message,
    entries: entries.map((entry) => {
      const featuresNode = child(entry, 'features')
      const featureText = featuresNode
        ? text(featuresNode)
        : value(entry, 'feature')
      const type = value(entry, 'type') || value(entry, 'update-type')
      const filename = value(entry, 'filename')
      const search = `${featureText} ${type} ${filename}`.toLowerCase()
      return {
        version: value(entry, 'version'),
        filename,
        features: featureText,
        type,
        size: value(entry, 'size') || value(entry, 'size-kb'),
        sha256: value(entry, 'sha256') || value(entry, 'sha-256'),
        releasedOn: value(entry, 'released-on') || value(entry, 'release-date'),
        downloaded: value(entry, 'downloaded'),
        current: value(entry, 'current'),
        latest: value(entry, 'latest'),
        releaseNotes: value(entry, 'release-notes'),
        groupKey: /iot|dictionary|device/i.test(search) ? 'iot' : 'content'
      }
    })
  }
}
