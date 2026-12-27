import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDownUp,
  CircleCheck,
  CircleMinus,
  CirclePlus,
  CircleSlash,
  Copy,
  Eye,
  FileDown,
  Play,
  RotateCcw,
  Users
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { buildNatPolicyMatchTestCommand, buildRuleHitCountClearCommand, buildRuleHitCountCommand, parseNatPolicyMatchRules, parseRuleHitUsage, parseUnusedRuleNames, type RuleHitUsage } from '../lib/ruleUsage'
import { clearPolicyUsageFilter, ruleNamesForUsageFilter, usePolicyUsageFilter } from '../lib/policyUsageFilter'
import { clearPolicyTagFilter, usePolicyTagFilter } from '../lib/policyTagFilter'
import {
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { DEFAULT_RULE_AUDIT_REQUIREMENTS, parseRuleAuditRequirements, validateRuleAuditComment, type RuleAuditRequirements } from '../lib/ruleAuditSettings'
import { useApp } from '../lib/app-context'
import { panosSupportsFeature } from '../lib/panosVersion'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar,
  CwTagInput,
  CwTagSelect
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
const NAT_TYPES = ['ipv4', 'nat64', 'nptv6'] as const
const SOURCE_TYPES = ['none', 'dynamic-ip-and-port', 'persistent-dynamic-ip-and-port', 'dynamic-ip', 'static-ip'] as const
const DEST_TYPES = ['none', 'static', 'dynamic'] as const
type NatType = (typeof NAT_TYPES)[number]
type SourceType = (typeof SOURCE_TYPES)[number]
type DestType = (typeof DEST_TYPES)[number]
type TabKey = 'general' | 'original' | 'translated'
type NatRow = {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  auditComment: string
  natType: NatType
  from: string[]
  to: string
  toInterface: string
  source: string[]
  destination: string[]
  service: string
  sourceType: SourceType
  sourceMode: 'address' | 'interface'
  sourceInterface: string
  sourceAddresses: string[]
  fallbackAddresses: string[]
  fallbackInterface: string
  biDirectional: boolean
  destType: DestType
  destAddress: string
  destPort: string
  dnsRewrite: boolean
  dnsDirection: 'reverse' | 'forward'
  dynamicDestAddress: string
  dynamicDestPort: string
  dynamicDistribution: string
  haBinding: string
  groupTag: string
  disabled: boolean
}
type NatEditor = {
  isNew: boolean
  originalName: string
  name: string
  description: string
  auditComment: string
  tags: string[]
  natType: NatType
  from: string[]
  to: string
  toInterface: string
  source: string[]
  destination: string[]
  service: string
  sourceType: SourceType
  sourceMode: 'address' | 'interface'
  sourceInterface: string
  sourceAddresses: string[]
  fallbackAddresses: string[]
  fallbackInterface: string
  biDirectional: boolean
  destType: DestType
  destAddress: string
  destPort: string
  dnsRewrite: boolean
  dnsDirection: 'reverse' | 'forward'
  dynamicDestAddress: string
  dynamicDestPort: string
  dynamicDistribution: string
  haBinding: string
  groupTag: string
  disabled: boolean
  entry: XmlElement | null
}
type OptionKey = 'zone' | 'interface' | 'address' | 'service' | 'tag'
type Options = Record<OptionKey, string[]>
const EMPTY_OPTIONS: Options = { zone: [], interface: [], address: ['any'], service: ['any'], tag: [] }
const EMPTY_EDITOR: NatEditor = {
  isNew: true, originalName: '', name: '', description: '', auditComment: '', tags: [], natType: 'ipv4', from: ['any'], to: '', toInterface: 'any', source: ['any'], destination: ['any'], service: 'any', sourceType: 'none', sourceMode: 'address', sourceInterface: '', sourceAddresses: [], fallbackAddresses: [], fallbackInterface: '', biDirectional: false, destType: 'none', destAddress: '', destPort: '', dnsRewrite: false, dnsDirection: 'reverse', dynamicDestAddress: '', dynamicDestPort: '', dynamicDistribution: 'round-robin', haBinding: 'primary', groupTag: '', disabled: false, entry: null
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}
function readMembers(entry: XmlElement, tag: string, fallback: string[]): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}
function readSourceTranslation(entry: XmlElement): { sourceType: SourceType; sourceMode: 'address' | 'interface'; sourceInterface: string; sourceAddresses: string[]; fallbackAddresses: string[]; fallbackInterface: string; biDirectional: boolean } {
  const node = childOf(entry, 'source-translation')
  if (!node) return { sourceType: 'none', sourceMode: 'address', sourceInterface: '', sourceAddresses: [], fallbackAddresses: [], fallbackInterface: '', biDirectional: false }
  for (const type of ['dynamic-ip-and-port', 'persistent-dynamic-ip-and-port'] as const) {
    const branch = childOf(node, type)
    if (!branch) continue
    const iface = readText(childOf(branch, 'interface-address'), 'interface')
    return { sourceType: type, sourceMode: iface ? 'interface' : 'address', sourceInterface: iface, sourceAddresses: (childOf(branch, 'translated-address')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean), fallbackAddresses: [], fallbackInterface: '', biDirectional: false }
  }
  const dynamic = childOf(node, 'dynamic-ip')
  if (dynamic) {
    const fallback = childOf(dynamic, 'fallback')
    return {
      sourceType: 'dynamic-ip',
      sourceMode: 'address',
      sourceInterface: '',
      sourceAddresses: (childOf(dynamic, 'translated-address')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean),
      fallbackAddresses: (childOf(fallback, 'translated-address')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean),
      fallbackInterface: readText(childOf(fallback, 'interface-address'), 'interface'),
      biDirectional: false
    }
  }
  const staticIp = childOf(node, 'static-ip')
  if (staticIp) {
    const address = readText(staticIp, 'translated-address')
    return { sourceType: 'static-ip', sourceMode: 'address', sourceInterface: '', sourceAddresses: address ? [address] : [], fallbackAddresses: [], fallbackInterface: '', biDirectional: readText(staticIp, 'bi-directional') === 'yes' }
  }
  return { sourceType: 'none', sourceMode: 'address', sourceInterface: '', sourceAddresses: [], fallbackAddresses: [], fallbackInterface: '', biDirectional: false }
}
function findDestinationTranslation(entry: XmlElement): { destType: DestType; destAddress: string; destPort: string; dnsRewrite: boolean; dnsDirection: 'reverse' | 'forward'; dynamicDestAddress: string; dynamicDestPort: string; dynamicDistribution: string } {
  const dynamicCandidates = [childOf(entry, 'dynamic-destination-translation'), childOf(childOf(entry, 'choice'), 'dynamic-destination-translation')]
  const dynamic = dynamicCandidates.find(Boolean) ?? null
  if (dynamic) {
    const dynamicAddress = readText(dynamic, 'translated-address')
    const dynamicPort = readText(dynamic, 'translated-port')
    return {
      destType: 'dynamic',
      destAddress: '',
      destPort: '',
      dnsRewrite: false,
      dnsDirection: 'reverse',
      dynamicDestAddress: dynamicAddress,
      dynamicDestPort: dynamicPort,
      dynamicDistribution: readText(dynamic, 'distribution', 'round-robin')
    }
  }
  const candidates = [childOf(entry, 'destination-translation'), childOf(childOf(entry, 'choice'), 'destination-translation')]
  const node = candidates.find(Boolean) ?? null
  if (!node) return { destType: 'none', destAddress: '', destPort: '', dnsRewrite: false, dnsDirection: 'reverse', dynamicDestAddress: '', dynamicDestPort: '', dynamicDistribution: 'round-robin' }
  const address = readText(node, 'translated-address')
  const port = readText(node, 'translated-port')
  const dns = childOf(node, 'dns-rewrite')
  return {
    destType: address || port || dns ? 'static' : 'none',
    destAddress: address,
    destPort: port,
    dnsRewrite: Boolean(dns),
    dnsDirection: readText(dns, 'direction') === 'forward' ? 'forward' : 'reverse',
    dynamicDestAddress: '',
    dynamicDestPort: '',
    dynamicDistribution: 'round-robin'
  }
}
function readNat(entry: XmlElement, index: number): NatRow {
  const name = entry.attributes.name ?? ''
  return {
    entry, key: name, name, index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    auditComment: entry.attributes['audit-comment'] ?? '',
    natType: (readText(entry, 'nat-type', 'ipv4') as NatType) ?? 'ipv4',
    from: readMembers(entry, 'from', ['any']),
    to: readMembers(entry, 'to', []).join(', '),
    toInterface: readText(entry, 'to-interface', 'any'),
    source: readMembers(entry, 'source', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    service: readText(entry, 'service', 'any'),
    ...readSourceTranslation(entry),
    ...findDestinationTranslation(entry),
    haBinding: readText(entry, 'active-active-device-binding', 'primary'),
    groupTag: readText(entry, 'group-tag'),
    disabled: readText(entry, 'disabled') === 'yes'
  }
}
function toEditor(row: NatRow): NatEditor {
  return { isNew: false, originalName: row.name, name: row.name, description: row.description, auditComment: row.auditComment, tags: [...row.tags], natType: row.natType, from: [...row.from], to: row.to.split(', ')[0] ?? '', toInterface: row.toInterface, source: [...row.source], destination: [...row.destination], service: row.service, sourceType: row.sourceType, sourceMode: row.sourceMode, sourceInterface: row.sourceInterface, sourceAddresses: [...row.sourceAddresses], fallbackAddresses: [...row.fallbackAddresses], fallbackInterface: row.fallbackInterface, biDirectional: row.biDirectional, destType: row.destType, destAddress: row.destAddress, destPort: row.destPort, dnsRewrite: row.dnsRewrite, dnsDirection: row.dnsDirection, dynamicDestAddress: row.dynamicDestAddress, dynamicDestPort: row.dynamicDestPort, dynamicDistribution: row.dynamicDistribution, haBinding: row.haBinding, groupTag: row.groupTag, disabled: row.disabled, entry: cloneElement(row.entry) }
}
function sourceTranslationSummary(row: Pick<NatRow, 'sourceType' | 'sourceMode' | 'sourceInterface' | 'sourceAddresses' | 'fallbackAddresses' | 'fallbackInterface' | 'biDirectional'>): string {
  if (row.sourceType === 'none') return 'none'
  if (row.sourceType === 'static-ip') return `static-ip: ${row.sourceAddresses[0] ?? '—'}${row.biDirectional ? ' (bi-directional)' : ''}`
  if (row.sourceType === 'dynamic-ip') return `dynamic-ip: ${row.sourceAddresses.join(', ') || '—'}${row.fallbackInterface ? ` fallback:${row.fallbackInterface}` : row.fallbackAddresses.length ? ` fallback:${row.fallbackAddresses.join(', ')}` : ''}`
  if (row.sourceMode === 'interface') return `${row.sourceType}: interface ${row.sourceInterface || '—'}`
  return `${row.sourceType}: ${row.sourceAddresses.join(', ') || '—'}`
}
function destinationTranslationSummary(row: Pick<NatRow, 'destType' | 'destAddress' | 'destPort' | 'dynamicDestAddress' | 'dynamicDestPort' | 'dynamicDistribution' | 'dnsRewrite'>): string {
  if (row.destType === 'none') return 'none'
  if (row.destType === 'dynamic') return `dynamic: ${row.dynamicDestAddress || '—'}${row.dynamicDestPort ? `:${row.dynamicDestPort}` : ''} (${row.dynamicDistribution})`
  return `static-ip: ${row.destAddress || '—'}${row.destPort ? `:${row.destPort}` : ''}${row.dnsRewrite ? ' (dns-rewrite)' : ''}`
}
function setMembers(entry: XmlElement, tag: string, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (values.length === 0) return
  const node = emptyElement(tag)
  for (const value of values) { const member = emptyElement('member'); member.text = value; node.children.push(member) }
  entry.children.push(node)
}
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  entry.children.push(node)
}
function setBool(entry: XmlElement, tag: string, value: boolean): void {
  setLeaf(entry, tag, value ? 'yes' : '')
}
function buildSourceTranslation(editor: NatEditor): XmlElement | null {
  if (editor.sourceType === 'none') return null
  const node = emptyElement('source-translation')
  if (editor.sourceType === 'static-ip') {
    const branch = emptyElement('static-ip')
    setLeaf(branch, 'translated-address', editor.sourceAddresses[0] ?? '')
    setLeaf(branch, 'bi-directional', editor.biDirectional ? 'yes' : 'no')
    node.children.push(branch)
  } else if (editor.sourceType === 'dynamic-ip') {
    const branch = emptyElement('dynamic-ip')
    const list = emptyElement('translated-address')
    for (const address of editor.sourceAddresses) { const member = emptyElement('member'); member.text = address; list.children.push(member) }
    branch.children.push(list)
    if (editor.fallbackInterface.trim()) {
      const fallback = emptyElement('fallback')
      const iface = emptyElement('interface-address')
      const name = emptyElement('interface')
      name.text = editor.fallbackInterface.trim()
      iface.children.push(name)
      fallback.children.push(iface)
      branch.children.push(fallback)
    } else if (editor.fallbackAddresses.length > 0) {
      const fallback = emptyElement('fallback')
      const fallbackList = emptyElement('translated-address')
      for (const address of editor.fallbackAddresses) { const member = emptyElement('member'); member.text = address; fallbackList.children.push(member) }
      fallback.children.push(fallbackList)
      branch.children.push(fallback)
    }
    node.children.push(branch)
  } else {
    const branch = emptyElement(editor.sourceType)
    if (editor.sourceMode === 'interface') {
      const iface = emptyElement('interface-address')
      const name = emptyElement('interface')
      name.text = editor.sourceInterface
      iface.children.push(name)
      branch.children.push(iface)
    } else {
      const list = emptyElement('translated-address')
      for (const address of editor.sourceAddresses) { const member = emptyElement('member'); member.text = address; list.children.push(member) }
      branch.children.push(list)
    }
    node.children.push(branch)
  }
  return node
}
function applyNat(editor: NatEditor): XmlElement {
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  setMembers(entry, 'from', editor.from.length > 0 ? editor.from : ['any'])
  setMembers(entry, 'to', editor.to ? [editor.to] : [])
  setMembers(entry, 'source', editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'destination', editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'service', editor.service || 'any')
  setLeaf(entry, 'to-interface', editor.toInterface && editor.toInterface !== 'any' ? editor.toInterface : '')
  setLeaf(entry, 'nat-type', editor.natType)
  setLeaf(entry, 'active-active-device-binding', editor.haBinding !== 'primary' ? editor.haBinding : '')
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  setLeaf(entry, 'description', editor.description.trim())
  const auditComment = editor.auditComment.trim()
  if (auditComment) entry.attributes['audit-comment'] = auditComment
  else delete entry.attributes['audit-comment']
  setBool(entry, 'disabled', editor.disabled)
  entry.children = entry.children.filter((child) => child.tag !== 'source-translation' && child.tag !== 'destination-translation' && child.tag !== 'dynamic-destination-translation')
  const sourceTranslation = buildSourceTranslation(editor)
  if (sourceTranslation) entry.children.push(sourceTranslation)
  if (editor.destType === 'static' && (editor.destAddress.trim() || editor.destPort.trim() || editor.dnsRewrite)) {
    const dest = emptyElement('destination-translation')
    setLeaf(dest, 'translated-address', editor.destAddress.trim())
    if (editor.natType !== 'nptv6') setLeaf(dest, 'translated-port', editor.destPort.trim())
    if (editor.dnsRewrite && editor.natType === 'ipv4') {
      const dns = emptyElement('dns-rewrite')
      setLeaf(dns, 'direction', editor.dnsDirection === 'forward' ? 'forward' : 'reverse')
      dest.children.push(dns)
    }
    entry.children.push(dest)
  }
  if (editor.destType === 'dynamic') {
    const dest = emptyElement('dynamic-destination-translation')
    setLeaf(dest, 'translated-address', editor.dynamicDestAddress.trim())
    if (editor.natType !== 'nptv6') setLeaf(dest, 'translated-port', editor.dynamicDestPort.trim())
    setLeaf(dest, 'distribution', editor.dynamicDistribution || 'round-robin')
    entry.children.push(dest)
  }
  return entry
}
function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}
function validIPv4(value: string): boolean {
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}
function validPort(value: string): boolean {
  if (!value) return true
  return /^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535
}

export function ClassicNatPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session, snapshot } = useApp()
  const persistentDippSupported = panosSupportsFeature(snapshot.info?.swVersion, 'nat.persistentDipp')
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<NatRow[]>([])
  const [auditRequirements, setAuditRequirements] = useState<RuleAuditRequirements>(DEFAULT_RULE_AUDIT_REQUIREMENTS)
  const usageFilter = usePolicyUsageFilter('nat')
  const tagFilter = usePolicyTagFilter('nat')
  const [filteredRuleNames, setFilteredRuleNames] = useState<Set<string> | null>(null)
  const [filterLoading, setFilterLoading] = useState(false)
  const [highlightUnused, setHighlightUnused] = useState(false)
  const [unusedRuleNames, setUnusedRuleNames] = useState<Set<string>>(new Set())
  const [usageMap, setUsageMap] = useState<Map<string, RuleHitUsage>>(new Map())
  const [policyMatch, setPolicyMatch] = useState<{ from: string; to: string; source: string; destination: string; protocol: string; destinationPort: string } | null>(null)
  const [policyMatchResult, setPolicyMatchResult] = useState<string[] | null>(null)
  const [policyMatchError, setPolicyMatchError] = useState('')
  const [policyMatchLoading, setPolicyMatchLoading] = useState(false)
  const [unusedLoading, setUnusedLoading] = useState(false)
  const [viewMode, setViewMode] = useState<'default' | 'tags' | 'groups'>('default')
  const [groupMode, setGroupMode] = useState<'change' | 'delete' | 'clone' | 'move' | null>(null)
  const [groupSource, setGroupSource] = useState('')
  const [groupTarget, setGroupTarget] = useState('')
  const [groupError, setGroupError] = useState('')
  const [groupBusy, setGroupBusy] = useState(false)
  const [groupTargetRule, setGroupTargetRule] = useState('')
  const [groupMovePosition, setGroupMovePosition] = useState<'before' | 'after'>('before')
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<NatEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/nat/rules`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'rulebase' }, { key: 'nat' }, { key: 'rules' }],
    [vsysName]
  )
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    if (offline) {
      setAuditRequirements(DEFAULT_RULE_AUDIT_REQUIREMENTS)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/setting/management` }))
        if (cancelled) return
        const management = parseConfigResponse(result.raw, [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'deviceconfig' },
          { key: 'setting' },
          { key: 'management' }
        ])
        setAuditRequirements(parseRuleAuditRequirements(management))
      } catch {
        if (!cancelled) setAuditRequirements(DEFAULT_RULE_AUDIT_REQUIREMENTS)
      }
    })()
    return () => { cancelled = true }
  }, [offline, reloadKey])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const sharedBase = '/config/shared'
        const vsysSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' }, { key: 'entry', name: vsysName }
        ]
        const sharedSteps: PathStep[] = [{ key: 'shared' }]
        const optionSpecs: Array<{ key: OptionKey; path: string; steps: PathStep[] }> = [
          { key: 'zone', path: `${base}/zone`, steps: [...vsysSteps, { key: 'zone' }] },
          { key: 'interface', path: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface/ethernet`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'ethernet' }] },
          { key: 'address', path: `${base}/address`, steps: [...vsysSteps, { key: 'address' }] },
          { key: 'address', path: `${base}/address-group`, steps: [...vsysSteps, { key: 'address-group' }] },
          { key: 'address', path: `${sharedBase}/address`, steps: [...sharedSteps, { key: 'address' }] },
          { key: 'address', path: `${sharedBase}/address-group`, steps: [...sharedSteps, { key: 'address-group' }] },
          { key: 'service', path: `${base}/service`, steps: [...vsysSteps, { key: 'service' }] },
          { key: 'service', path: `${base}/service-group`, steps: [...vsysSteps, { key: 'service-group' }] },
          { key: 'service', path: `${sharedBase}/service`, steps: [...sharedSteps, { key: 'service' }] },
          { key: 'service', path: `${sharedBase}/service-group`, steps: [...sharedSteps, { key: 'service-group' }] },
          { key: 'tag', path: `${base}/tag`, steps: [...vsysSteps, { key: 'tag' }] },
          { key: 'tag', path: `${sharedBase}/tag`, steps: [...sharedSteps, { key: 'tag' }] }
        ]
        const [result, ...optionResults] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })),
          ...optionSpecs.map((spec) => unwrap(window.pa.executeRawApi({ action: 'get', xpath: spec.path })).catch(emptyIfMissing))
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        const rules = (node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
        setEntries(rules.map((entry, index) => readNat(entry, index + 1)))
        const nextOptions: Options = { zone: [], interface: [], address: ['any'], service: ['any'], tag: [] }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
          nextOptions[spec.key] = [...new Set([...nextOptions[spec.key], ...names])]
        })
        setOptions(nextOptions)
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [reloadKey, rulesBase, steps, vsysName])

  useEffect(() => {
    if (!usageFilter) {
      setFilteredRuleNames(null)
      setFilterLoading(false)
      return
    }
    if (entries.length === 0) {
      setFilteredRuleNames(new Set())
      return
    }
    let cancelled = false
    setFilterLoading(true)
    void (async () => {
      try {
        const command = buildRuleHitCountCommand('nat', vsysName, entries.map((entry) => entry.name))
        const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
        if (!cancelled) setFilteredRuleNames(ruleNamesForUsageFilter(parseRuleHitUsage(result.raw, 'nat', vsysName), usageFilter))
      } catch (filterError) {
        if (!cancelled) {
          setFilteredRuleNames(new Set())
          notify(`${isEnglish ? 'Unable to load rule usage: ' : '无法读取规则使用情况：'}${messageOf(filterError)}`, 'error')
        }
      } finally {
        if (!cancelled) setFilterLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [entries, isEnglish, notify, usageFilter, vsysName])

  useEffect(() => {
    if (entries.length === 0) {
      setUsageMap(new Map())
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const command = buildRuleHitCountCommand('nat', vsysName, entries.map((entry) => entry.name))
        const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
        if (!cancelled) setUsageMap(parseRuleHitUsage(result.raw, 'nat', vsysName))
      } catch {
        if (!cancelled) setUsageMap(new Map())
      }
    })()
    return () => { cancelled = true }
  }, [entries, vsysName])

  const usageFilterLabel = usageFilter === 'unused30'
    ? isEnglish ? 'Unused in 30 days' : '30 天内未使用'
    : usageFilter === 'unused90'
      ? isEnglish ? 'Unused in 90 days' : '90 天内未使用'
      : usageFilter === 'unused'
        ? isEnglish ? 'Unused' : '未使用'
        : ''

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matched = !needle ? entries : entries.filter((row) => [row.name, row.description, row.tags.join(' '), row.from.join(' '), row.to, row.toInterface, row.source.join(' '), row.destination.join(' '), row.service, row.sourceAddresses.join(' '), row.destAddress, row.destPort].join(' ').toLowerCase().includes(needle))
    const withTag = tagFilter ? matched.filter((row) => tagFilter === 'none' ? row.tags.length === 0 : row.tags.includes(tagFilter)) : matched
    return usageFilter && filteredRuleNames ? withTag.filter((row) => filteredRuleNames.has(row.name)) : withTag
  }, [entries, filteredRuleNames, query, tagFilter, usageFilter])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const groupNames = useMemo(() => [...new Set(entries.map((row) => row.groupTag).filter(Boolean))].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })), [entries])
  const groupTargetOptions = useMemo(() => [...new Set([...options.tag, ...groupNames])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })), [options.tag, groupNames])
  const groupMoveTargets = useMemo(() => entries.filter((row) => row.groupTag !== groupSource), [entries, groupSource])
  const policyMatchZoneOptions = useMemo(() => [...new Set(entries.flatMap((row) => [...row.from, row.to]))].filter(Boolean), [entries])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => {
    setEditor({ ...EMPTY_EDITOR, tags: [], from: ['any'], source: ['any'], destination: ['any'] })
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: NatRow): void => {
    setEditor(toEditor(row))
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 63), entry: cloneElement(row.entry) })
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<NatEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this NAT policy will be lost on close.' : '当前 NAT 策略的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const chooseNatType = (next: NatType): void => {
    updateEditor({ natType: next })
    if (!editor) return
    if (next === 'nptv6') {
      const patch: Partial<NatEditor> = {}
      if (['dynamic-ip-and-port', 'persistent-dynamic-ip-and-port', 'dynamic-ip'].includes(editor.sourceType)) patch.sourceType = 'none'
      if (editor.destType === 'dynamic') patch.destType = 'none'
      patch.dnsRewrite = false
      updateEditor(patch)
    } else if (next !== 'ipv4') {
      updateEditor({ dnsRewrite: false, ...(editor.destType === 'dynamic' ? { destType: 'none' as DestType } : {}) })
    }
  }
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a NAT rule name.' : '请输入 NAT 策略名称。')
      return
    }
    if (!validName(name)) {
      setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A NAT policy with this name already exists.' : '已存在同名 NAT 策略。')
      return
    }
    const auditError = validateRuleAuditComment(editor.auditComment, auditRequirements, isEnglish)
    if (auditError) {
      setFormError(auditError)
      return
    }
    if (!editor.to) {
      setFormError(isEnglish ? 'Select a destination zone. Destination zone cannot be any.' : '请选择目的区域；目的区域不能是 any。')
      return
    }
    if (editor.sourceType !== 'none') {
      if (['dynamic-ip-and-port', 'persistent-dynamic-ip-and-port'].includes(editor.sourceType) && editor.sourceMode === 'interface' && !editor.sourceInterface) {
        setFormError(isEnglish ? 'Select the interface address for source translation.' : '请选择源地址转换使用的接口地址。')
        return
      }
      if (!(['dynamic-ip-and-port', 'persistent-dynamic-ip-and-port'].includes(editor.sourceType) && editor.sourceMode === 'interface') && editor.sourceAddresses.length === 0) {
        setFormError(isEnglish ? 'Add at least one translated source address.' : '请至少添加一个源转换地址。')
        return
      }
      if (editor.sourceType === 'static-ip' && editor.sourceAddresses.length !== 1) {
        setFormError(isEnglish ? 'Static IP source translation requires exactly one translated address.' : '静态 IP 源地址转换需要且只能填写一个转换后地址。')
        return
      }
      if (editor.sourceType === 'static-ip' && !validIPv4(editor.sourceAddresses[0] ?? '')) {
        setFormError(isEnglish ? 'Static IP translated address must be an IPv4 address.' : '静态 IP 转换后地址必须是 IPv4 地址。')
        return
      }
    }
    if (editor.destType === 'static') {
      if (!editor.destAddress.trim() && !editor.destPort.trim() && !editor.dnsRewrite) {
        setFormError(isEnglish ? 'Destination Address Translation needs an address or port.' : '目的地址转换至少需要填写地址或端口。')
        return
      }
      if (editor.destPort.trim() && !validPort(editor.destPort)) {
        setFormError(isEnglish ? 'Translated port must be between 1 and 65535.' : '转换端口必须在 1–65535 之间。')
        return
      }
      if (editor.dnsRewrite && editor.natType !== 'ipv4') {
        setFormError(isEnglish ? 'DNS Rewrite is supported only for IPv4 NAT.' : 'DNS Rewrite 仅支持 IPv4 NAT。')
        return
      }
    }
    if (editor.destType === 'dynamic') {
      if (!editor.dynamicDestAddress.trim()) {
        setFormError(isEnglish ? 'Dynamic destination translation requires a destination address.' : '动态目的转换需要填写转换后目的地址。')
        return
      }
      if (editor.dynamicDestPort.trim() && !validPort(editor.dynamicDestPort)) {
        setFormError(isEnglish ? 'Dynamic destination port must be between 1 and 65535.' : '动态目的转换端口必须在 1–65535 之间。')
        return
      }
      if (editor.natType !== 'ipv4') {
        setFormError(isEnglish ? 'Dynamic destination translation is supported only for IPv4 NAT.' : '动态目的转换仅支持 IPv4 NAT。')
        return
      }
    }
    if (editor.sourceType === 'dynamic-ip' && editor.fallbackInterface.trim() && editor.fallbackAddresses.length > 0) {
      setFormError(isEnglish ? 'Configure either a fallback interface or fallback addresses, not both.' : '回退转换接口与回退转换后地址只能配置一种。')
      return
    }
    if (editor.natType === 'nptv6' && ['dynamic-ip-and-port', 'persistent-dynamic-ip-and-port', 'dynamic-ip'].includes(editor.sourceType)) {
      setFormError(isEnglish ? 'NPTv6 does not support dynamic source translation.' : 'NPTv6 不支持动态源地址转换。')
      return
    }
    if (editor.sourceType === 'none' && editor.destType === 'none') {
      setFormError(isEnglish ? 'Configure at least one source or destination translation.' : '请至少配置源地址转换或目的地址转换之一。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyNat(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `NAT policy “${name}” created (not yet committed).` : `已创建 NAT 策略“${name}”（尚未提交）。`
        : isEnglish ? `NAT policy “${name}” saved (not yet committed).` : `已保存 NAT 策略“${name}”（尚未提交）。`, 'success')
      setEditor(null)
      setDirty(false)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }
  const toggleSelected = async (disabled: boolean): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    try {
      for (const row of selectedRows) {
        const entry = cloneElement(row.entry)
        setBool(entry, 'disabled', disabled)
        await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      }
      notify(isEnglish ? `${selectedRows.length} NAT polic${selectedRows.length === 1 ? 'y' : 'ies'} ${disabled ? 'disabled' : 'enabled'} (not yet committed).` : `已${disabled ? '停用' : '启用'} ${selectedRows.length} 条 NAT 策略（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const moveSelected = async (direction: 'top' | 'up' | 'down' | 'bottom'): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const row = selectedRows[0]
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    const target = direction === 'up' ? entries[currentIndex - 1] : direction === 'down' ? entries[currentIndex + 1] : undefined
    if (currentIndex < 0 || ((direction === 'up' || direction === 'down') && !target)) return
    try {
      const xpath = `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
      const request = direction === 'top' || direction === 'bottom'
        ? { action: 'move' as const, xpath, where: direction }
        : { action: 'move' as const, xpath, where: direction === 'up' ? 'before' as const : 'after' as const, dst: target!.name }
      await unwrap(window.pa.executeRawApi(request))
      notify(isEnglish ? `Moved NAT policy “${row.name}” ${direction === 'top' || direction === 'bottom' ? `to the ${direction}` : direction}.` : `已将 NAT 策略“${row.name}”${direction === 'top' ? '移到顶部' : direction === 'bottom' ? '移到底部' : direction === 'up' ? '上移' : '下移'}。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }
  const toggleHighlightUnused = async (): Promise<void> => {
    if (offline) return
    if (highlightUnused) {
      setHighlightUnused(false)
      return
    }
    if (entries.length === 0) return
    setUnusedLoading(true)
    try {
      const command = buildRuleHitCountCommand('nat', vsysName, entries.map((entry) => entry.name))
      const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
      setUnusedRuleNames(parseUnusedRuleNames(result.raw, 'nat', vsysName))
      setHighlightUnused(true)
    } catch (highlightError) {
      notify(`${isEnglish ? 'Unable to load rule usage: ' : '无法读取规则使用情况：'}${messageOf(highlightError)}`, 'error')
    } finally {
      setUnusedLoading(false)
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete NAT Policy' : '删除 NAT 策略',
      message: selectedRows.length === 1
        ? isEnglish ? `Delete NAT policy “${selectedRows[0].name}”?` : `确定删除 NAT 策略“${selectedRows[0].name}”吗？`
        : isEnglish ? `Delete ${selectedRows.length} selected NAT policies?` : `确定删除选中的 ${selectedRows.length} 条 NAT 策略吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.'] : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} NAT polic${selectedRows.length === 1 ? 'y' : 'ies'} deleted (not yet committed).` : `已删除 ${selectedRows.length} 条 NAT 策略（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Tags', 'Source Zone', 'Destination Zone', 'Destination Interface', 'Source Address', 'Destination Address', 'Service', 'Source Translation', 'Destination Translation']
    const lines = rows.map((row) => [row.name, row.tags.join('; '), row.from.join('; '), row.to, row.toInterface, row.source.join('; '), row.destination.join('; '), row.service, sourceTranslationSummary(row), destinationTranslationSummary(row)].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'nat-policies.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'index', label: '', width: 40, render: (row: NatRow) => String(row.index) },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 130, render: (row: NatRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 100, render: (row: NatRow) => row.tags.join(', ') || 'none' },
    { key: 'sourceZone', label: isEnglish ? 'SOURCE ZONE' : '源区域', width: 110, render: (row: NatRow) => row.from.join(', ') || 'any' },
    { key: 'destinationZone', label: isEnglish ? 'DESTINATION ZONE' : '目的区域', width: 110, render: (row: NatRow) => row.to || '—' },
    { key: 'destinationInterface', label: isEnglish ? 'DESTINATION INTERFACE' : '目的接口', width: 130, render: (row: NatRow) => row.toInterface || 'any' },
    { key: 'sourceAddress', label: isEnglish ? 'SOURCE ADDRESS' : '源地址', width: 130, render: (row: NatRow) => row.source.join(', ') || 'any' },
    { key: 'destinationAddress', label: isEnglish ? 'DESTINATION ADDRESS' : '目的地址', width: 130, render: (row: NatRow) => row.destination.join(', ') || 'any' },
    { key: 'service', label: isEnglish ? 'SERVICE' : '服务', width: 130, render: (row: NatRow) => row.service || 'any' },
    { key: 'sourceTranslation', label: isEnglish ? 'SOURCE TRANSLATION' : '源转换', width: 200, render: (row: NatRow) => sourceTranslationSummary(row) },
    { key: 'destinationTranslation', label: isEnglish ? 'DESTINATION TRANSLATION' : '目的转换', width: 200, render: (row: NatRow) => destinationTranslationSummary(row) },
    { key: 'hit-count', label: isEnglish ? 'HIT COUNT' : '命中次数', width: 90, render: (row: NatRow) => usageMap.get(row.name)?.hitCount ?? '—' },
    { key: 'last-hit', label: isEnglish ? 'LAST HIT' : '最后命中', width: 155, render: (row: NatRow) => { const lastHit = usageMap.get(row.name)?.lastHit ?? 0; return lastHit > 0 ? new Date(lastHit * 1000).toLocaleString() : '—' } },
    { key: 'first-hit', label: isEnglish ? 'FIRST HIT' : '首次命中', width: 155, render: (row: NatRow) => { const firstHit = usageMap.get(row.name)?.firstHit ?? 0; return firstHit > 0 ? new Date(firstHit * 1000).toLocaleString() : '—' } }
  ]
  const groups = [
    { columns: columns.slice(0, 3) },
    { label: isEnglish ? 'Original Packet' : '原始数据包', columns: columns.slice(3, 9) },
    { label: isEnglish ? 'Translated Packet' : '转换后数据包', columns: columns.slice(9, 11) },
    { label: isEnglish ? 'Rule Usage' : '规则使用情况', columns: columns.slice(11) }
  ]
  const moveIndex = selectedRows.length === 1 ? entries.findIndex((item) => item.key === selectedRows[0].key) : -1
  const openPolicyMatch = (): void => {
    const reference = selectedRows.length === 1 ? selectedRows[0] : entries[0]
    setPolicyMatch({ from: reference?.from[0] ?? '', to: reference?.to ?? '', source: '', destination: '', protocol: '6', destinationPort: '' })
    setPolicyMatchResult(null)
    setPolicyMatchError('')
  }
  const runPolicyMatch = async (): Promise<void> => {
    if (!policyMatch || policyMatchLoading) return
    const source = policyMatch.source.trim()
    const destination = policyMatch.destination.trim()
    if (!policyMatch.from.trim() || !policyMatch.to.trim()) {
      setPolicyMatchError(isEnglish ? 'Source and destination zones are required.' : '必须填写源区域和目的区域。')
      return
    }
    if (!source || !destination) {
      setPolicyMatchError(isEnglish ? 'Source and destination IP addresses are required.' : '必须填写源 IP 和目的 IP 地址。')
      return
    }
    const port = policyMatch.destinationPort.trim()
    if (policyMatch.protocol === '6' || policyMatch.protocol === '17') {
      if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        setPolicyMatchError(isEnglish ? 'Enter a TCP/UDP destination port between 1 and 65535.' : '请输入 1-65535 之间的 TCP/UDP 目的端口。')
        return
      }
    }
    setPolicyMatchLoading(true)
    setPolicyMatchError('')
    try {
      const command = buildNatPolicyMatchTestCommand(policyMatch)
      const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
      const rules = parseNatPolicyMatchRules(result.raw)
      setPolicyMatchResult(rules)
      if (rules.length === 0) setPolicyMatchError(isEnglish ? 'No NAT policy matched.' : '没有匹配的 NAT 策略。')
    } catch (matchError) {
      setPolicyMatchResult(null)
      setPolicyMatchError(`${isEnglish ? 'Policy match failed: ' : '策略匹配失败：'}${messageOf(matchError)}`)
    } finally {
      setPolicyMatchLoading(false)
    }
  }

  const openGroupDialog = (mode: 'change' | 'delete' | 'clone' | 'move'): void => {
    const source = groupNames[0] ?? ''
    const target = mode === 'clone' ? source : (groupTargetOptions.find((tag) => tag !== source) ?? '')
    setGroupMode(mode)
    setGroupSource(source)
    setGroupTarget(target)
    setGroupTargetRule(entries.find((row) => row.groupTag !== source)?.name ?? '')
    setGroupMovePosition('before')
    setGroupError('')
  }

  const applyGroupDialog = async (): Promise<void> => {
    if (groupBusy || !groupMode) return
    const source = groupSource.trim()
    if (!source) {
      setGroupError(isEnglish ? 'Select a group.' : '请选择组。')
      return
    }
    const targets = entries.filter((row) => row.groupTag === source)
    if (targets.length === 0) {
      setGroupError(isEnglish ? 'No rules were found in that group.' : '该组下没有规则。')
      return
    }
    const target = groupMode === 'clone' ? (groupTarget.trim() || source) : groupTarget.trim()
    if (groupMode === 'change' && (!target || target === source)) {
      setGroupError(isEnglish ? 'Select a different target group.' : '请选择不同的目标组。')
      return
    }
    if (groupMode === 'clone' && !target) {
      setGroupError(isEnglish ? 'Select a target group.' : '请选择目标组。')
      return
    }
    if (groupMode === 'move') {
      const targetRule = entries.find((row) => row.name === groupTargetRule && row.groupTag !== source)
      if (!targetRule) {
        setGroupError(isEnglish ? 'Select a target rule outside the source group.' : '请选择源组之外的目标规则。')
        return
      }
    }
    setGroupBusy(true)
    setGroupError('')
    try {
      if (groupMode === 'change') {
        for (const row of targets) {
          const entry = cloneElement(row.entry)
          setLeaf(entry, 'group-tag', target)
          await unwrap(window.pa.executeRawApi({
            action: 'edit',
            xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
            element: serializeElement(entry)
          }))
        }
        notify(isEnglish ? `Moved ${targets.length} rule(s) from group “${source}” to “${target}”.` : `已将 ${targets.length} 条规则从组“${source}”更改到“${target}”。`, 'success')
      } else if (groupMode === 'clone') {
        const existingNames = new Set(entries.map((row) => row.name))
        for (const row of targets) {
          const entry = cloneElement(row.entry)
          const newName = uniqueCopyName(row.name, [...existingNames], 63)
          existingNames.add(newName)
          entry.attributes.name = newName
          setLeaf(entry, 'group-tag', target)
          await unwrap(window.pa.executeRawApi({ action: 'set', xpath: rulesBase, element: serializeElement(entry) }))
        }
        notify(isEnglish ? `Cloned ${targets.length} rule(s) in group “${source}” to “${target}”.` : `已将组“${source}”中的 ${targets.length} 条规则克隆到“${target}”。`, 'success')
      } else if (groupMode === 'move') {
        const ordered = groupMovePosition === 'after' ? [...targets].reverse() : targets
        for (const row of ordered) {
          await unwrap(window.pa.executeRawApi({
            action: 'move',
            xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
            where: groupMovePosition,
            dst: groupTargetRule
          }))
        }
        notify(isEnglish ? `Moved all rules in group “${source}” ${groupMovePosition} “${groupTargetRule}”.` : `已将组“${source}”的全部规则移动到“${groupTargetRule}”${groupMovePosition === 'before' ? '之前' : '之后'}。`, 'success')
      } else {
        for (const row of targets) {
          await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
        }
        notify(isEnglish ? `Deleted ${targets.length} rule(s) in group “${source}”.` : `已删除组“${source}”中的 ${targets.length} 条规则。`, 'success')
      }
      setGroupMode(null)
      setSelectedKeys([])
      reload()
    } catch (groupFailure) {
      setGroupError(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(groupFailure)}`)
    } finally {
      setGroupBusy(false)
    }
  }

  const resetHitCounters = async (all: boolean): Promise<void> => {
    if (offline) return
    const selectedRowsForReset = selectedRows
    if (!all && selectedRowsForReset.length !== 1) return
    const targets = all ? (isEnglish ? 'all rules' : '全部规则') : `“${selectedRowsForReset[0].name}”`
    const ok = await confirm({
      title: isEnglish ? 'Reset Rule Hit Counter' : '重置规则命中计数',
      message: isEnglish ? `Reset rule hit counters for ${targets}?` : `确定重置${targets}的规则命中计数吗？`,
      details: isEnglish
        ? ['This clears runtime hit statistics; it does not change the configuration.', 'Policy Optimizer and Highlight Unused Rules will reflect the reset counters.']
        : ['此操作只清除运行时命中统计，不会修改配置。', 'Policy Optimizer 与高亮未使用规则会反映重置后的计数。'],
      confirmLabel: isEnglish ? 'Reset' : '重置',
      danger: true
    })
    if (!ok) return
    try {
      const command = buildRuleHitCountClearCommand('nat', vsysName, all ? undefined : selectedRowsForReset.map((row) => row.name))
      await unwrap(window.pa.executeRawApi({ action: 'op', command }))
      notify(isEnglish ? `Rule hit counters reset for ${targets}.` : `已重置${targets}的规则命中计数。`, 'success')
      setSelectedKeys([])
      setHighlightUnused(false)
      setUnusedRuleNames(new Set())
      reload()
    } catch (resetError) {
      notify(`${isEnglish ? 'Reset failed: ' : '重置失败：'}${messageOf(resetError)}`, 'error')
    }
  }

  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'enable', label: isEnglish ? 'Enable' : '启用', icon: <CircleCheck size={14} />, onClick: () => void toggleSelected(false), disabled: offline || !hasSelection },
    { key: 'disable', label: isEnglish ? 'Disable' : '停用', icon: <CircleSlash size={14} />, onClick: () => void toggleSelected(true), disabled: offline || !hasSelection },
    { key: 'move', label: isEnglish ? 'Move' : '移动', icon: <ArrowDownUp size={14} />, disabled: offline || selectedRows.length !== 1, menu: [
      { key: 'top', label: isEnglish ? 'Top' : '顶部', onClick: () => void moveSelected('top'), disabled: moveIndex <= 0 },
      { key: 'up', label: isEnglish ? 'Up' : '上移', onClick: () => void moveSelected('up'), disabled: moveIndex <= 0 },
      { key: 'down', label: isEnglish ? 'Down' : '下移', onClick: () => void moveSelected('down'), disabled: moveIndex < 0 || moveIndex >= entries.length - 1 },
      { key: 'bottom', label: isEnglish ? 'Bottom' : '底部', onClick: () => void moveSelected('bottom'), disabled: moveIndex < 0 || moveIndex >= entries.length - 1 }
    ] },
    { key: 'group', label: isEnglish ? 'Group' : '组', icon: <Users size={14} />, disabled: offline || groupNames.length === 0, menu: [
      { key: 'change-group', label: isEnglish ? 'Change Group of All Rules...' : '更改组内全部规则的组...', onClick: () => openGroupDialog('change') },
      { key: 'move-group', label: isEnglish ? 'Move All Rules in Group...' : '移动组内全部规则...', onClick: () => openGroupDialog('move') },
      { key: 'clone-group', label: isEnglish ? 'Clone All Rules in Group...' : '克隆组内全部规则...', onClick: () => openGroupDialog('clone') },
      { key: 'delete-group', label: isEnglish ? 'Delete All Rules in Group...' : '删除组内全部规则...', onClick: () => openGroupDialog('delete') }
    ] },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv },
    { key: 'highlight-unused', label: isEnglish ? 'Highlight Unused Rules' : '高亮未使用规则', icon: <CircleSlash size={14} />, onClick: () => void toggleHighlightUnused(), disabled: offline || unusedLoading, active: highlightUnused },
    { key: 'view', label: viewMode === 'tags' ? (isEnglish ? 'Rulebase by Tags' : '按标记分组规则库') : viewMode === 'groups' ? (isEnglish ? 'Rulebase by Groups' : '按组分组规则库') : (isEnglish ? 'Default View' : '默认视图'), icon: <Eye size={14} />, menu: [
      { key: 'default', label: isEnglish ? 'Default View' : '默认视图', onClick: () => setViewMode('default') },
      { key: 'tags', label: isEnglish ? 'Rulebase by Tags' : '按标记分组规则库', onClick: () => setViewMode('tags') },
      { key: 'groups', label: isEnglish ? 'Rulebase by Groups' : '按组分组规则库', onClick: () => setViewMode('groups') }
    ] },
    { key: 'reset-hits', label: isEnglish ? 'Reset Rule Hit Counter' : '重置规则命中计数', icon: <RotateCcw size={14} />, menu: [
      { key: 'all', label: isEnglish ? 'Reset All' : '重置全部', onClick: () => void resetHitCounters(true), disabled: offline },
      { key: 'selected', label: isEnglish ? 'Reset Selected' : '重置所选', onClick: () => void resetHitCounters(false), disabled: offline || selectedRows.length !== 1 }
    ] },
    { key: 'test-policy', label: isEnglish ? 'Test Policy Match' : '测试策略匹配', icon: <Play size={14} />, onClick: openPolicyMatch, disabled: offline }
  ]
  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'original', label: isEnglish ? 'Original Packet' : '原始数据包' },
    { key: 'translated', label: isEnglish ? 'Translated Packet' : '转换后数据包' }
  ]

  return (
    <div className="cwui-page cwui-nat-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：NAT 策略编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load NAT policies: ' : 'NAT 策略读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      {tagFilter ? (
        <div className="cwui-policy-filter-banner">
          <span>{isEnglish ? `Tag filter: ${tagFilter}` : `标签筛选：${tagFilter}`}</span>
          <button type="button" className="cwui-btn" onClick={() => clearPolicyTagFilter()}>{isEnglish ? 'Clear' : '清除'}</button>
        </div>
      ) : null}
      {usageFilter ? (
        <div className="cwui-policy-filter-banner">
          <span>{isEnglish ? `Rule Usage filter: ${usageFilterLabel}` : `规则使用筛选：${usageFilterLabel}`}</span>
          {filterLoading ? <span className="cwui-policy-filter-loading">{isEnglish ? 'Loading…' : '加载中…'}</span> : null}
          <button type="button" className="cwui-btn" onClick={() => clearPolicyUsageFilter()}>{isEnglish ? 'Clear' : '清除'}</button>
        </div>
      ) : null}
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} showCheckboxes={false} rowClassName={(row) => highlightUnused && unusedRuleNames.has(row.name) ? 'is-unused-rule' : ''} groupBy={viewMode === 'default' ? undefined : (row) => viewMode === 'tags' ? (row.tags[0] ?? 'none') : (row.groupTag || 'none')} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'NAT Policy Rule' : 'NAT 策略规则'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={800}
        >
          <div className="cwui-dialog-tabs" role="tablist">
            {tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-nat-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '描述'}><textarea id="cw-nat-description" className="cwui-input cwui-textarea" value={editor.description} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Audit Comment' : '审计注释'}><textarea id="cw-nat-audit-comment" className="cwui-input cwui-textarea" value={editor.auditComment} maxLength={256} spellCheck={false} onChange={(event) => updateEditor({ auditComment: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}><CwTagSelect value={editor.tags} onChange={(tags) => updateEditor({ tags })} options={options.tag} isEnglish={isEnglish} inputId="cw-nat-tags-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Group Rules By Tag' : '按标记分组规则'}>
                <select id="cw-nat-group-tag" className="cwui-select" value={editor.groupTag} onChange={(event) => updateEditor({ groupTag: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])].map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'NAT Type' : 'NAT 类型'}>
                <select id="cw-nat-type" className="cwui-select" value={editor.natType} onChange={(event) => chooseNatType(event.target.value as NatType)}>
                  {NAT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
              </CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'original' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Source Zone' : '源区域'}><CwTagInput value={editor.from} onChange={(from) => updateEditor({ from })} suggestions={['any', ...options.zone]} isEnglish={isEnglish} inputId="cw-nat-source-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Zone' : '目的区域'}>
                <select id="cw-nat-destination-zone" className="cwui-select" value={editor.to} onChange={(event) => updateEditor({ to: event.target.value })}>
                  <option value="">{isEnglish ? 'Select' : '请选择'}</option>
                  {[...new Set([...(editor.to ? [editor.to] : []), ...options.zone])].map((zone) => <option key={zone} value={zone}>{zone}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Interface' : '目的接口'}>
                <select id="cw-nat-destination-interface" className="cwui-select" value={editor.toInterface} onChange={(event) => updateEditor({ toInterface: event.target.value })}>
                  <option value="any">any</option>
                  {[...new Set([...(editor.toInterface && editor.toInterface !== 'any' ? [editor.toInterface] : []), ...options.interface])].map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}><CwTagInput value={editor.source} onChange={(source) => updateEditor({ source })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-nat-source-address-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Address' : '目的地址'}><CwTagInput value={editor.destination} onChange={(destination) => updateEditor({ destination })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-nat-destination-address-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Service' : '服务'}>
                <select id="cw-nat-service" className="cwui-select" value={editor.service} onChange={(event) => updateEditor({ service: event.target.value })}>
                  {[...new Set(['any', ...options.service, ...(editor.service ? [editor.service] : [])])].map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'translated' ? (
            <div className="cwui-form">
              <div className="cwui-form-section">{isEnglish ? 'Source Address Translation' : '源地址转换'}</div>
              <CwFormRow label={isEnglish ? 'Translation Type' : '转换类型'}>
                <select id="cw-nat-source-type" className="cwui-select" value={editor.sourceType} onChange={(event) => { const sourceType = event.target.value as SourceType; updateEditor({ sourceType, sourceMode: sourceType === 'dynamic-ip-and-port' || sourceType === 'persistent-dynamic-ip-and-port' ? editor.sourceMode : 'address' }) }}>
                  <option value="none">None</option>
                  {editor.natType !== 'nptv6' ? (
                    <>
                      <option value="dynamic-ip-and-port">{isEnglish ? 'Dynamic IP And Port' : '动态 IP 和端口'}</option>
                      {persistentDippSupported || editor.sourceType === 'persistent-dynamic-ip-and-port' ? (
                        <option value="persistent-dynamic-ip-and-port">{isEnglish ? 'Persistent Dynamic IP And Port' : '持久动态 IP 和端口'}</option>
                      ) : null}
                      <option value="dynamic-ip">{isEnglish ? 'Dynamic IP' : '动态 IP'}</option>
                    </>
                  ) : null}
                  <option value="static-ip">{isEnglish ? 'Static IP' : '静态 IP'}</option>
                </select>
              </CwFormRow>
              {editor.sourceType === 'persistent-dynamic-ip-and-port' && !persistentDippSupported ? (
                <CwFormRow label="">
                  <div className="cwui-acl-help">{isEnglish ? 'Persistent Dynamic IP and Port requires PAN-OS 11.1.1 or later. The existing value is preserved and is not editable on this release.' : '持久动态 IP 和端口需要 PAN-OS 11.1.1 或更高版本；当前版本会保留已有值但不可修改。'}</div>
                </CwFormRow>
              ) : null}
              {editor.sourceType === 'dynamic-ip-and-port' || editor.sourceType === 'persistent-dynamic-ip-and-port' ? (
                <CwFormRow label={isEnglish ? 'Address Type' : '地址类型'}>
                  <select id="cw-nat-source-mode" className="cwui-select" value={editor.sourceMode} onChange={(event) => updateEditor({ sourceMode: event.target.value === 'interface' ? 'interface' : 'address' })}>
                    <option value="address">{isEnglish ? 'Translated Address' : '转换后地址'}</option>
                    <option value="interface">{isEnglish ? 'Interface Address' : '接口地址'}</option>
                  </select>
                </CwFormRow>
              ) : null}
              {editor.sourceType === 'dynamic-ip-and-port' || editor.sourceType === 'persistent-dynamic-ip-and-port' ? (editor.sourceMode === 'interface' ? (
                <CwFormRow label={isEnglish ? 'Interface' : '接口'}>
                  <select id="cw-nat-source-interface" className="cwui-select" value={editor.sourceInterface} onChange={(event) => updateEditor({ sourceInterface: event.target.value })}>
                    <option value="" />
                    {options.interface.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
              ) : (
                <CwFormRow label={isEnglish ? 'Translated Address' : '转换后地址'}><CwTagInput value={editor.sourceAddresses} onChange={(sourceAddresses) => updateEditor({ sourceAddresses })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-nat-source-addresses-input" /></CwFormRow>
              )) : null}
              {editor.sourceType === 'dynamic-ip' ? (
                <>
                  <CwFormRow label={isEnglish ? 'Translated Address' : '转换后地址'}><CwTagInput value={editor.sourceAddresses} onChange={(sourceAddresses) => updateEditor({ sourceAddresses })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-nat-source-addresses-input" /></CwFormRow>
                  <CwFormRow label={isEnglish ? 'Fallback Interface' : '回退转换接口'}>
                    <select id="cw-nat-fallback-interface" className="cwui-select" value={editor.fallbackInterface} onChange={(event) => updateEditor({ fallbackInterface: event.target.value })}>
                      <option value="" />
                      {options.interface.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Fallback Translated Address' : '回退转换后地址'}>
                    <CwTagInput value={editor.fallbackAddresses} onChange={(fallbackAddresses) => updateEditor({ fallbackAddresses })} suggestions={options.address.filter((item) => item !== 'any')} isEnglish={isEnglish} inputId="cw-nat-fallback-addresses-input" />
                  </CwFormRow>
                </>
              ) : null}
              {editor.sourceType === 'static-ip' ? (
                <>
                  <CwFormRow label={isEnglish ? 'Translated Address' : '转换后地址'}><CwTagInput value={editor.sourceAddresses} onChange={(sourceAddresses) => updateEditor({ sourceAddresses })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-nat-source-addresses-input" /></CwFormRow>
                  <CwFormRow label=""><label className="cwui-check"><input id="cw-nat-bi-directional" type="checkbox" checked={editor.biDirectional} onChange={(event) => updateEditor({ biDirectional: event.target.checked })} /><span>{isEnglish ? 'Bi-directional' : '双向转换'}</span></label></CwFormRow>
                </>
              ) : null}
              <div className="cwui-form-section">{isEnglish ? 'Destination Address Translation' : '目的地址转换'}</div>
              <CwFormRow label={isEnglish ? 'Translation Type' : '转换类型'}>
                <select id="cw-nat-dest-type" className="cwui-select" value={editor.destType} onChange={(event) => updateEditor({ destType: event.target.value as DestType })}>
                  <option value="none">None</option>
                  <option value="static">{isEnglish ? 'Static IP' : '静态 IP'}</option>
                  <option value="dynamic" disabled={editor.natType !== 'ipv4'}>{isEnglish ? 'Dynamic' : '动态目的转换'}</option>
                </select>
              </CwFormRow>
              {editor.destType === 'static' ? (
                <>
                  <CwFormRow label={isEnglish ? 'Translated Address' : '转换后地址'}><input id="cw-nat-dest-address" className="cwui-input" value={editor.destAddress} placeholder={isEnglish ? 'Optional IP / address object' : '可选 IP / 地址对象'} spellCheck={false} onChange={(event) => updateEditor({ destAddress: event.target.value })} /></CwFormRow>
                  <CwFormRow label={isEnglish ? 'Translated Port' : '转换后端口'}><input id="cw-nat-dest-port" className="cwui-input" value={editor.destPort} placeholder="1-65535" spellCheck={false} disabled={editor.natType === 'nptv6'} onChange={(event) => updateEditor({ destPort: event.target.value })} /></CwFormRow>
                  <CwFormRow label={isEnglish ? 'DNS Rewrite' : 'DNS Rewrite'}>
                    <label className="cwui-check">
                      <input id="cw-nat-dns-rewrite" type="checkbox" checked={editor.dnsRewrite} disabled={editor.natType !== 'ipv4'} onChange={(event) => updateEditor({ dnsRewrite: event.target.checked })} />
                      <span>{isEnglish ? 'Enable DNS Rewrite' : '启用 DNS Rewrite'}</span>
                    </label>
                    {editor.dnsRewrite ? (
                      <select id="cw-nat-dns-direction" className="cwui-select" value={editor.dnsDirection} disabled={editor.natType !== 'ipv4'} onChange={(event) => updateEditor({ dnsDirection: event.target.value === 'forward' ? 'forward' : 'reverse' })}>
                        <option value="reverse">reverse</option>
                        <option value="forward">forward</option>
                      </select>
                    ) : null}
                  </CwFormRow>
                </>
              ) : null}
              {editor.destType === 'dynamic' ? (
                <>
                  <CwFormRow label={isEnglish ? 'Dynamic Destination Address' : '动态目的地址'}><input id="cw-nat-dynamic-dest-address" className="cwui-input" value={editor.dynamicDestAddress} placeholder={isEnglish ? 'e.g. 10.0.0.100' : '例如 10.0.0.100'} spellCheck={false} onChange={(event) => updateEditor({ dynamicDestAddress: event.target.value })} /></CwFormRow>
                  <CwFormRow label={isEnglish ? 'Dynamic Destination Port' : '动态目的端口'}><input id="cw-nat-dynamic-dest-port" className="cwui-input" value={editor.dynamicDestPort} placeholder="1-65535" spellCheck={false} onChange={(event) => updateEditor({ dynamicDestPort: event.target.value })} /></CwFormRow>
                  <CwFormRow label={isEnglish ? 'Session Distribution Method' : '会话分发方式'}>
                    <select id="cw-nat-dynamic-distribution" className="cwui-select" value={editor.dynamicDistribution} onChange={(event) => updateEditor({ dynamicDistribution: event.target.value })}>
                      <option value="round-robin">round-robin</option>
                      <option value="source-ip-hash">source-ip-hash</option>
                      <option value="ip-modulo">ip-modulo</option>
                      <option value="ip-hash">ip-hash</option>
                      <option value="least-sessions">least-sessions</option>
                    </select>
                  </CwFormRow>
                </>
              ) : null}
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          ) : null}
          {dialogTab !== 'translated' && formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
      {policyMatch ? (
        <CwDialog
          title={isEnglish ? 'Test NAT Policy Match' : '测试 NAT 策略匹配'}
          isEnglish={isEnglish}
          width={680}
          onCancel={() => { setPolicyMatch(null); setPolicyMatchError(''); setPolicyMatchResult(null) }}
          onConfirm={() => void runPolicyMatch()}
          confirmDisabled={policyMatchLoading}
          confirmLabel={isEnglish ? 'Test' : '测试'}
          cancelLabel={isEnglish ? 'Close' : '关闭'}
        >
          <div className="cwui-form">
            <div className="cwui-section-title">{isEnglish ? 'Traffic Match Criteria' : '流量匹配条件'}</div>
            <div className="cwui-policy-match-grid">
              <CwFormRow label={isEnglish ? 'Source Zone' : '源区域'}><input id="cw-nat-pm-from" className="cwui-input" value={policyMatch.from} list="cw-nat-pm-zones" spellCheck={false} placeholder="trust" onChange={(event) => setPolicyMatch({ ...policyMatch, from: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Zone' : '目的区域'}><input id="cw-nat-pm-to" className="cwui-input" value={policyMatch.to} list="cw-nat-pm-zones" spellCheck={false} placeholder="untrust" onChange={(event) => setPolicyMatch({ ...policyMatch, to: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source IP' : '源 IP'}><input id="cw-nat-pm-source" className="cwui-input" value={policyMatch.source} spellCheck={false} placeholder="10.1.1.1" onChange={(event) => setPolicyMatch({ ...policyMatch, source: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination IP' : '目的 IP'}><input id="cw-nat-pm-destination" className="cwui-input" value={policyMatch.destination} spellCheck={false} placeholder="8.8.8.8" onChange={(event) => setPolicyMatch({ ...policyMatch, destination: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Protocol' : '协议'}>
                <select id="cw-nat-pm-protocol" className="cwui-select" value={policyMatch.protocol} onChange={(event) => setPolicyMatch({ ...policyMatch, protocol: event.target.value })}>
                  <option value="6">TCP (6)</option>
                  <option value="17">UDP (17)</option>
                  <option value="1">ICMP (1)</option>
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Port' : '目的端口'}><input id="cw-nat-pm-port" className="cwui-input" value={policyMatch.destinationPort} disabled={policyMatch.protocol === '1'} inputMode="numeric" spellCheck={false} placeholder={policyMatch.protocol === '1' ? '—' : '443'} onChange={(event) => setPolicyMatch({ ...policyMatch, destinationPort: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
            </div>
            <datalist id="cw-nat-pm-zones">{policyMatchZoneOptions.map((zone) => <option key={zone} value={zone} />)}</datalist>
            {policyMatchError ? <div className="cwui-form-error">{policyMatchError}</div> : null}
            {policyMatchResult !== null ? (
              <div className="cwui-policy-match-result">
                <div className="cwui-section-title">{isEnglish ? 'Match Result' : '匹配结果'}</div>
                <div className="cwui-acl-help">{policyMatchResult.length > 0 ? policyMatchResult.join(', ') : (isEnglish ? 'No NAT policy matched.' : '没有匹配的 NAT 策略。')}</div>
              </div>
            ) : null}
          </div>
        </CwDialog>
      ) : null}
      {groupMode ? (
        <CwDialog
          title={groupMode === 'change' ? (isEnglish ? 'Change Group of All Rules' : '更改组内全部规则的组') : groupMode === 'clone' ? (isEnglish ? 'Clone All Rules in Group' : '克隆组内全部规则') : groupMode === 'move' ? (isEnglish ? 'Move All Rules in Group' : '移动组内全部规则') : (isEnglish ? 'Delete All Rules in Group' : '删除组内全部规则')}
          isEnglish={isEnglish}
          width={520}
          onCancel={() => { if (!groupBusy) { setGroupMode(null); setGroupError('') } }}
          onConfirm={() => void applyGroupDialog()}
          confirmDisabled={groupBusy || !groupSource || ((groupMode === 'change' || groupMode === 'clone') && !groupTarget) || (groupMode === 'move' && !groupTargetRule)}
          confirmLabel={groupMode === 'change' ? (isEnglish ? 'Change' : '更改') : groupMode === 'clone' ? (isEnglish ? 'Clone' : '克隆') : groupMode === 'move' ? (isEnglish ? 'Move' : '移动') : (isEnglish ? 'Delete' : '删除')}
          cancelLabel={isEnglish ? 'Cancel' : '取消'}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Group' : '组'}>
              <select id="cw-nat-group-source" className="cwui-select" value={groupSource} onChange={(event) => { const nextSource = event.target.value; const previousSource = groupSource; setGroupSource(nextSource); if (groupMode === 'move') setGroupTargetRule(entries.find((row) => row.groupTag !== nextSource)?.name ?? ''); else if (groupMode === 'clone' && (groupTarget === previousSource || !groupTarget)) setGroupTarget(nextSource); else if (groupTarget === nextSource) setGroupTarget(groupTargetOptions.find((tag) => tag !== nextSource) ?? '') }}>
                {groupNames.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
              </select>
            </CwFormRow>
            {groupMode === 'change' || groupMode === 'clone' ? (
              <CwFormRow label={groupMode === 'clone' ? (isEnglish ? 'Target Group' : '目标组') : (isEnglish ? 'New Group' : '新组')}>
                <select id="cw-nat-group-target" className="cwui-select" value={groupTarget} onChange={(event) => setGroupTarget(event.target.value)}>
                  {groupTargetOptions.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
            ) : null}
            {groupMode === 'move' ? (
              <>
                <CwFormRow label={isEnglish ? 'Target Rule' : '目标规则'}>
                  <select id="cw-nat-group-target-rule" className="cwui-select" value={groupTargetRule} onChange={(event) => setGroupTargetRule(event.target.value)}>
                    {groupMoveTargets.map((row) => <option key={row.key} value={row.name}>{row.name}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Position' : '位置'}>
                  <select id="cw-nat-group-move-position" className="cwui-select" value={groupMovePosition} onChange={(event) => setGroupMovePosition(event.target.value === 'after' ? 'after' : 'before')}>
                    <option value="before">{isEnglish ? 'Before' : '之前'}</option>
                    <option value="after">{isEnglish ? 'After' : '之后'}</option>
                  </select>
                </CwFormRow>
              </>
            ) : null}
            <div className="cwui-form-note">
              {groupMode === 'change'
                ? (isEnglish ? 'Changes the group tag of every NAT rule currently in the selected group.' : '更改当前所选组中全部 NAT 规则的组标签。')
                : groupMode === 'clone'
                  ? (isEnglish ? 'Clones every NAT rule currently in the source group with new unique names, placing the clones at the end of the NAT rulebase.' : '克隆源组中的所有 NAT 规则并生成唯一的新名称，克隆规则追加到 NAT 规则库末尾。')
                  : groupMode === 'move'
                    ? (isEnglish ? 'Moves every NAT rule currently in the source group before or after the selected target rule.' : '将源组中的全部 NAT 规则移动到所选目标规则之前或之后。')
                    : (isEnglish ? 'Deletes every NAT rule currently in the selected group. This cannot be undone without a config backup.' : '删除当前所选组中的全部 NAT 规则；没有配置备份时无法恢复。')}
            </div>
            {groupError ? <div className="cwui-form-error">{groupError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
