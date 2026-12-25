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

export function buildRuleHitCountClearCommand(type: RuleUsageType, vsys: string, names?: string[]): string {
  const selection = names && names.length > 0
    ? `<list>${names.map((name) => `<member>${escapeXml(name)}</member>`).join('')}</list>`
    : '<all/>'
  return `<clear><rule-hit-count><vsys><vsys-name><entry name="${escapeXml(vsys)}"><rule-base><entry name="${type}"><rules>${selection}</rules></entry></rule-base></entry></vsys-name></vsys></rule-hit-count></clear>`
}

/** Build the op that retrieves per-rule app usage details by rule UUID. */
export function buildPolicyAppDetailsCommand(type: RuleUsageType, vsys: string, uuids: string[], position = 'main'): string {
  const members = uuids.map((uuid) => `<member>${escapeXml(uuid)}</member>`).join('')
  const resultFields = ['apps-seen-count', 'apps-seen', 'apps-allowed-count', 'bytes'].map((field) => `<member>${field}</member>`).join('')
  return `<show><policy-app-details><rules>${members}</rules><resultfields>${resultFields}</resultfields><trafficTimeframe>10</trafficTimeframe><appsSeenTimeframe>30</appsSeenTimeframe><vsysName>${escapeXml(vsys)}</vsysName><type>${type}</type><position>${escapeXml(position)}</position><summary>true</summary></policy-app-details></show>`
}

/** Parse per-rule apps-seen counts keyed by rule UUID. */
export function parsePolicyAppDetails(raw: string): Map<string, number> {
  const root = parseConfigResponse(raw, [])
  const rules = child(root, 'rules')
  const counts = new Map<string, number>()
  for (const entry of rules?.children ?? []) {
    if (entry.tag !== 'entry') continue
    const uuid = entry.attributes.uuid ?? ''
    if (!uuid) continue
    const rawCount = child(entry, 'apps-seen-count')?.text.trim() ?? ''
    let count = Number(rawCount)
    if (!Number.isFinite(count) || rawCount === '') {
      const appsSeen = child(entry, 'apps-seen')
      count = appsSeen ? appsSeen.children.filter((item) => item.tag === 'entry' || item.tag === 'member').length : 0
    }
    counts.set(uuid, Number.isFinite(count) ? count : 0)
  }
  return counts
}

export interface PolicyMatchTestInput {
  from: string
  to: string
  source: string
  destination: string
  protocol: string
  destinationPort?: string
  application?: string
}

export interface PolicyMatchRule {
  name: string
  from: string
  to: string
  source: string
  destination: string
  user: string
  applicationService: string
  action: string
}

/** Build a security-policy-match test request. Protocol and source/destination are required by PAN-OS. */
export function buildPolicyMatchTestCommand(input: PolicyMatchTestInput): string {
  const from = input.from.trim() || 'any'
  const to = input.to.trim() || 'any'
  const destinationPort = (input.destinationPort ?? '').trim()
  const application = (input.application ?? '').trim()
  return `<test><security-policy-match><from>${escapeXml(from)}</from><to>${escapeXml(to)}</to><source>${escapeXml(input.source.trim())}</source><destination>${escapeXml(input.destination.trim())}</destination><protocol>${escapeXml(input.protocol.trim())}</protocol>${destinationPort ? `<destination-port>${escapeXml(destinationPort)}</destination-port>` : ''}${application ? `<application>${escapeXml(application)}</application>` : ''}</security-policy-match></test>`
}

/** Parse the rule(s) returned by a security-policy-match test. */
export function parsePolicyMatchRules(raw: string): PolicyMatchRule[] {
  const root = parseConfigResponse(raw, [])
  const rules = child(root, 'rules')
  const out: PolicyMatchRule[] = []
  for (const entry of rules?.children ?? []) {
    if (entry.tag !== 'entry') continue
    out.push({
      name: entry.attributes.name ?? '',
      from: readChildText(entry, 'from'),
      to: readChildText(entry, 'to'),
      source: readChildText(entry, 'source'),
      destination: readChildText(entry, 'destination'),
      user: readChildText(entry, 'user'),
      applicationService: readChildText(entry, 'application_service'),
      action: readChildText(entry, 'action')
    })
  }
  return out
}

function readChildText(entry: XmlElement, tag: string): string {
  return entry.children.find((item) => item.tag === tag)?.text.trim() ?? ''
}

/** Build a nat-policy-match test request. Zones and source/destination are required by PAN-OS. */
export function buildNatPolicyMatchTestCommand(input: PolicyMatchTestInput): string {
  const destinationPort = (input.destinationPort ?? '').trim()
  return `<test><nat-policy-match><from>${escapeXml(input.from.trim())}</from><to>${escapeXml(input.to.trim())}</to><source>${escapeXml(input.source.trim())}</source><destination>${escapeXml(input.destination.trim())}</destination><protocol>${escapeXml(input.protocol.trim())}</protocol>${destinationPort ? `<destination-port>${escapeXml(destinationPort)}</destination-port>` : ''}</nat-policy-match></test>`
}

/** Parse NAT rule names returned by a nat-policy-match test. */
export function parseNatPolicyMatchRules(raw: string): string[] {
  const root = parseConfigResponse(raw, [])
  const rules = child(root, 'rules')
  return (rules?.children ?? [])
    .filter((entry) => entry.tag === 'entry')
    .map((entry) => entry.attributes.name || entry.text.trim())
    .filter(Boolean)
}

export interface RuleHitUsage {
  name: string
  hitCount: number
  /** Unix seconds, or 0 when the rule has never been hit. */
  lastHit: number
  /** Unix seconds of the first hit, or 0 when the rule has never been hit. */
  firstHit: number
}

/** Extract per-rule hit counts and last-hit timestamps from a rule-hit-count op response. */
export function parseRuleHitUsage(raw: string, type: RuleUsageType, vsys: string): Map<string, RuleHitUsage> {
  const root = parseConfigResponse(raw, [])
  const vsysNode = child(child(root, 'rule-hit-count'), 'vsys')
  const ruleBase = entryNamed(vsysNode, vsys)
  const ruleBaseEntry = entryNamed(child(ruleBase, 'rule-base'), type)
  const rules = child(ruleBaseEntry, 'rules')
  const usage = new Map<string, RuleHitUsage>()
  for (const entry of rules?.children ?? []) {
    if (entry.tag !== 'entry' || !entry.attributes.name) continue
    const hitCount = Number(child(entry, 'hit-count')?.text.trim() ?? '0')
    const lastHit = Number(child(entry, 'last-hit-timestamp')?.text.trim() ?? '0')
    const firstHit = Number(child(entry, 'first-hit-timestamp')?.text.trim() ?? '0')
    usage.set(entry.attributes.name, {
      name: entry.attributes.name,
      hitCount: Number.isFinite(hitCount) ? hitCount : 0,
      lastHit: Number.isFinite(lastHit) ? lastHit : 0,
      firstHit: Number.isFinite(firstHit) ? firstHit : 0
    })
  }
  return usage
}

/**
 * Extract rule names whose hit count is zero from a rule-hit-count op response.
 * Rules absent from the response are ignored; the caller can decide how to display them.
 */
export function parseUnusedRuleNames(raw: string, type: RuleUsageType, vsys: string): Set<string> {
  const unused = new Set<string>()
  for (const entry of parseRuleHitUsage(raw, type, vsys).values()) {
    if (entry.hitCount <= 0) unused.add(entry.name)
  }
  return unused
}
