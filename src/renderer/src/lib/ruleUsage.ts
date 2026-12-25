import { parseConfigResponse, type XmlElement } from './configSchema'

export type RuleUsageType = 'security' | 'nat'

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function child(node: XmlElement | null | undefined, tag: string): XmlElement | undefined {
  return node?.children.find((item) => item.tag === tag)
}

function entryNamed(node: XmlElement | null | undefined, name: string): XmlElement | undefined {
  return node?.children.find((item) => item.tag === 'entry' && item.attributes.name === name)
}

/** Build the PAN-OS op command that returns hit counts for the given rule names. */
export function buildRuleHitCountCommand(type: RuleUsageType, vsys: string, names: string[]): string {
  const members = names.map((name) => `<member>${escapeXml(name)}</member>`).join('')
  return `<show><rule-hit-count><vsys><vsys-name><entry name="${escapeXml(vsys)}"><rule-base><entry name="${type}"><rules><list>${members}</list></rules></entry></rule-base></entry></vsys-name></vsys></rule-hit-count></show>`
}

/**
 * Extract rule names whose hit count is zero from a rule-hit-count op response.
 * Rules absent from the response are ignored; the caller can decide how to display them.
 */
export function parseUnusedRuleNames(raw: string, type: RuleUsageType, vsys: string): Set<string> {
  const root = parseConfigResponse(raw, [])
  const vsysNode = child(child(root, 'rule-hit-count'), 'vsys')
  const ruleBase = entryNamed(vsysNode, vsys)
  const ruleBaseEntry = entryNamed(child(ruleBase, 'rule-base'), type)
  const rules = child(ruleBaseEntry, 'rules')
  const unused = new Set<string>()
  for (const entry of rules?.children ?? []) {
    if (entry.tag !== 'entry' || !entry.attributes.name) continue
    const hitCountText = child(entry, 'hit-count')?.text.trim() ?? '0'
    const hitCount = Number(hitCountText)
    if (!Number.isFinite(hitCount) || hitCount <= 0) unused.add(entry.attributes.name)
  }
  return unused
}
