import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleSlash,
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Waypoints
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './TunnelInspectionPolicyPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const ALLOWED_PROTOCOLS = ['gre', 'gtp', 'ipsec', 'vxlan'] as const
type Protocol = (typeof ALLOWED_PROTOCOLS)[number]
type TabKey = 'general' | 'source' | 'destination' | 'inspection' | 'tunnelId'
type InspectionTab = 'protocols' | 'options' | 'security' | 'monitor'

export interface TunnelVniRow {
  name: string
  id: string
}

export interface TunnelRuleRow {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  from: string[]
  source: string[]
  sourceUser: string[]
  to: string[]
  destination: string[]
  protocols: string[]
  tunnelIds: TunnelVniRow[]
  maxLevel: '1' | '2'
  dropOverMax: boolean
  dropUnknown: boolean
  dropStrict: boolean
  returnVxlan: boolean
  securityEnabled: boolean
  zoneSource: string
  zoneDest: string
  monitorName: string
  monitorId: string
  logOverrideEnabled: boolean
  logSetting: string
  logStart: boolean
  logEnd: boolean
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}

export interface TunnelRuleEditor extends Omit<TunnelRuleRow, 'entry'> {
  isNew: boolean
  originalName: string
  entry: XmlElement | null
}

interface Options {
  zone: string[]
  tunnelZone: string[]
  address: string[]
  tag: string[]
  logSetting: string[]
}

const EMPTY_OPTIONS: Options = { zone: ['any'], tunnelZone: [], address: ['any'], tag: [], logSetting: [] }
const EMPTY_EDITOR: TunnelRuleEditor = {
  isNew: true,
  originalName: '',
  entry: null,
  key: '',
  name: '',
  index: 1,
  tags: [],
  description: '',
  groupTag: '',
  from: ['any'],
  source: ['any'],
  sourceUser: ['any'],
  to: ['any'],
  destination: ['any'],
  protocols: [],
  tunnelIds: [],
  maxLevel: '1',
  dropOverMax: false,
  dropUnknown: false,
  dropStrict: false,
  returnVxlan: false,
  securityEnabled: false,
  zoneSource: '',
  zoneDest: '',
  monitorName: '',
  monitorId: '',
  logOverrideEnabled: false,
  logSetting: '',
  logStart: true,
  logEnd: true,
  disabled: false,
  negateSource: false,
  negateDestination: false
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function readMembers(parent: XmlElement | null | undefined, tag: string, fallback: string[]): string[] {
  const node = childOf(parent, tag)
  if (!node) return [...fallback]
  const values = node.children
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}

function readZoneMember(parent: XmlElement | null | undefined, tag: 'source' | 'destination'): string {
  const node = childOf(parent, tag)
  return node?.children.find((child) => child.tag === 'member')?.text?.trim() ?? ''
}

export function readRule(entry: XmlElement, index: number): TunnelRuleRow {
  const name = entry.attributes.name ?? ''
  const inspect = childOf(entry, 'inspect-options')
  const zoneAssign = childOf(entry, 'zone-assign')
  const monitor = childOf(entry, 'monitor-options')
  const override = childOf(monitor, 'log-setting-override')
  return {
    entry,
    key: name,
    name,
    index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    from: readMembers(entry, 'from', ['any']),
    source: readMembers(entry, 'source', ['any']),
    sourceUser: readMembers(entry, 'source-user', ['any']),
    to: readMembers(entry, 'to', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    protocols: readMembers(entry, 'application', []),
    tunnelIds: (childOf(childOf(entry, 'tunnel-id'), 'vni')?.children ?? [])
      .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
      .map((child) => ({ name: child.attributes.name ?? '', id: readText(child, 'id') })),
    maxLevel: readText(inspect, 'max-level-inspection', '1') === '2' ? '2' : '1',
    dropOverMax: readText(inspect, 'drop-over-max') === 'yes',
    dropUnknown: readText(inspect, 'drop-unknown-protocol') === 'yes',
    dropStrict: readText(inspect, 'drop-strict-checking') === 'yes',
    returnVxlan: readText(inspect, 'return-vxlan-to-source') === 'yes',
    securityEnabled: Boolean(zoneAssign),
    zoneSource: readZoneMember(zoneAssign, 'source'),
    zoneDest: readZoneMember(zoneAssign, 'destination'),
    monitorName: readText(monitor, 'monitor-name'),
    monitorId: readText(monitor, 'monitor-id'),
    logOverrideEnabled: readText(override, 'enable') === 'yes',
    logSetting: readText(override, 'log-setting'),
    logStart: readText(override, 'log-start', 'yes') === 'yes',
    logEnd: readText(override, 'log-end', 'yes') === 'yes',
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}

export function toEditor(row: TunnelRuleRow): TunnelRuleEditor {
  return {
    ...row,
    isNew: false,
    originalName: row.name,
    tags: [...row.tags],
    from: [...row.from],
    source: [...row.source],
    sourceUser: [...row.sourceUser],
    to: [...row.to],
    destination: [...row.destination],
    protocols: [...row.protocols],
    tunnelIds: row.tunnelIds.map((item) => ({ ...item })),
    entry: cloneElement(row.entry)
  }
}

function setMembers(entry: XmlElement, tag: string, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  const list = values.map((value) => value.trim()).filter(Boolean)
  if (list.length === 0) return
  const node = emptyElement(tag)
  for (const value of list) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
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

function setZoneAssign(entry: XmlElement, enabled: boolean, source: string, destination: string): void {
  entry.children = entry.children.filter((child) => child.tag !== 'zone-assign')
  if (!enabled) return
  const src = source.trim()
  const dst = destination.trim()
  if (!src && !dst) return
  const zone = emptyElement('zone-assign')
  if (src) {
    const node = emptyElement('source')
    const member = emptyElement('member')
    member.text = src
    node.children.push(member)
    zone.children.push(node)
  }
  if (dst) {
    const node = emptyElement('destination')
    const member = emptyElement('member')
    member.text = dst
    node.children.push(member)
    zone.children.push(node)
  }
  entry.children.push(zone)
}

const INSPECT_KNOWN = ['max-level-inspection', 'drop-over-max', 'drop-unknown-protocol', 'drop-strict-checking', 'return-vxlan-to-source']
const MONITOR_KNOWN = ['monitor-name', 'monitor-id', 'log-setting-override']

export function applyRule(editor: TunnelRuleEditor): XmlElement {
  const sourceEntry = editor.entry ? cloneElement(editor.entry) : null
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(sourceEntry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setMembers(entry, 'from', editor.from.length > 0 ? editor.from : ['any'])
  setMembers(entry, 'source', editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'source-user', editor.sourceUser.length > 0 ? editor.sourceUser : ['any'])
  setMembers(entry, 'to', editor.to.length > 0 ? editor.to : ['any'])
  setMembers(entry, 'destination', editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'application', editor.protocols)
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)

  entry.children = entry.children.filter((child) => child.tag !== 'inspect-options')
  const inspect = emptyElement('inspect-options')
  const previousInspect = childOf(sourceEntry, 'inspect-options')
  for (const child of previousInspect?.children ?? []) {
    if (!INSPECT_KNOWN.includes(child.tag)) inspect.children.push(cloneElement(child))
  }
  setLeaf(inspect, 'max-level-inspection', editor.maxLevel)
  setBool(inspect, 'drop-over-max', editor.dropOverMax)
  setBool(inspect, 'drop-unknown-protocol', editor.dropUnknown)
  setBool(inspect, 'drop-strict-checking', editor.dropStrict)
  setBool(inspect, 'return-vxlan-to-source', editor.returnVxlan)
  entry.children.push(inspect)

  setZoneAssign(entry, editor.securityEnabled, editor.zoneSource, editor.zoneDest)

  entry.children = entry.children.filter((child) => child.tag !== 'monitor-options')
  const previousMonitor = childOf(sourceEntry, 'monitor-options')
  const hasMonitor = Boolean(
    editor.monitorName.trim() || editor.monitorId.trim() || editor.logOverrideEnabled || editor.logSetting.trim() || !editor.logStart || !editor.logEnd
  )
  if (hasMonitor) {
    const monitor = emptyElement('monitor-options')
    for (const child of previousMonitor?.children ?? []) {
      if (!MONITOR_KNOWN.includes(child.tag)) monitor.children.push(cloneElement(child))
    }
    if (editor.monitorName.trim()) setLeaf(monitor, 'monitor-name', editor.monitorName.trim())
    if (editor.monitorId.trim()) setLeaf(monitor, 'monitor-id', editor.monitorId.trim())
    if (editor.logOverrideEnabled) {
      const override = emptyElement('log-setting-override')
      setLeaf(override, 'enable', 'yes')
      if (editor.logSetting.trim()) setLeaf(override, 'log-setting', editor.logSetting.trim())
      setBool(override, 'log-start', editor.logStart)
      setBool(override, 'log-end', editor.logEnd)
      monitor.children.push(override)
    }
    entry.children.push(monitor)
  }

  entry.children = entry.children.filter((child) => child.tag !== 'tunnel-id')
  if (editor.tunnelIds.length > 0) {
    const tunnelId = emptyElement('tunnel-id')
    const vni = emptyElement('vni')
    for (const item of editor.tunnelIds) {
      const vniEntry = emptyElement('entry', { name: item.name.trim() })
      setLeaf(vniEntry, 'id', item.id.trim())
      vni.children.push(vniEntry)
    }
    tunnelId.children.push(vni)
    entry.children.push(tunnelId)
  }
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}

export function validVniId(value: string): boolean {
  if (!value.trim()) return false
  return /^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(value.trim()) && value.split(',').every((part) => {
    const [start, end] = part.trim().split('-').map(Number)
    return start >= 0 && start <= 16777215 && (end === undefined || (end >= 0 && end <= 16777215 && start <= end))
  })
}

function uniqSorted(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true })
  )
}

function entryNames(tree: XmlElement | null): string[] {
  return (tree?.children ?? [])
    .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((child) => child.attributes.name ?? '')
}

export function TunnelInspectionPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/tunnel-inspect/rules`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'rulebase' },
      { key: 'tunnel-inspect' },
      { key: 'rules' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<TunnelRuleRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<TunnelRuleEditor | null>(null)
  const [tab, setTab] = useState<TabKey>('general')
  const [inspectionTab, setInspectionTab] = useState<InspectionTab>('protocols')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const vsysLeaf = (leaf: string): PathStep[] => [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: leaf }
        ]
        const safeTree = async (xpath: string, pathSteps: PathStep[]): Promise<XmlElement | null> => {
          try {
            const response = await window.pa.executeRawApi({ action: 'get', xpath })
            if (!response.ok) return null
            return parseConfigResponse(response.data.raw, pathSteps)
          } catch {
            return null
          }
        }
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const [result, zoneTree, addressTree, addressGroupTree, tagTree, logTree] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
          safeTree(`${base}/zone`, vsysLeaf('zone')),
          safeTree(`${base}/address`, vsysLeaf('address')),
          safeTree(`${base}/address-group`, vsysLeaf('address-group')),
          safeTree(`${base}/tag`, vsysLeaf('tag')),
          safeTree('/config/shared/log-settings/profiles', [{ key: 'shared' }, { key: 'log-settings' }, { key: 'profiles' }])
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((entry, index) => readRule(entry, index + 1))
        )
        const tunnelZones = (zoneTree?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .filter((zone) => {
            const network = childOf(zone, 'network')
            return Boolean(network && childOf(network, 'tunnel'))
          })
          .map((zone) => zone.attributes.name ?? '')
        setOptions({
          zone: uniqSorted(['any', ...entryNames(zoneTree)]),
          tunnelZone: uniqSorted(tunnelZones),
          address: uniqSorted(['any', ...entryNames(addressTree), ...entryNames(addressGroupTree)]),
          tag: uniqSorted(entryNames(tagTree)),
          logSetting: uniqSorted(entryNames(logTree))
        })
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
    return () => {
      cancelled = true
    }
  }, [reloadKey, rulesBase, steps, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter((row) =>
      [
        row.name,
        row.description,
        row.groupTag,
        row.tags.join(' '),
        row.from.join(' '),
        row.source.join(' '),
        row.sourceUser.join(' '),
        row.to.join(' '),
        row.destination.join(' '),
        row.protocols.join(' '),
        row.tunnelIds.map((item) => `${item.name} ${item.id}`).join(' '),
        row.zoneSource,
        row.zoneDest,
        row.monitorName
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    if (offline) return
    setEditor({ ...EMPTY_EDITOR, tags: [], from: ['any'], source: ['any'], sourceUser: ['any'], to: ['any'], destination: ['any'], tunnelIds: [] })
    setTab('general')
    setInspectionTab('protocols')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: TunnelRuleRow): void => {
    if (offline) return
    setEditor(toEditor(row))
    setTab('general')
    setInspectionTab('protocols')
    setFormError('')
    setDirty(false)
  }

  const openClone = (row: TunnelRuleRow): void => {
    if (offline) return
    setEditor({
      ...toEditor(row),
      isNew: true,
      originalName: '',
      name: uniqueCopyName(row.name, entries.map((item) => item.name), 63),
      entry: null
    })
    setTab('general')
    setInspectionTab('protocols')
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<TunnelRuleEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const toggleProtocol = (protocol: string, checked: boolean): void => {
    if (!editor) return
    const current = editor.protocols
    updateEditor({ protocols: checked ? [...new Set([...current, protocol])] : current.filter((item) => item !== protocol) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this tunnel inspection policy will be lost on close.'
          : '当前隧道检测策略的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const sessionWarningNeeded = (current: TunnelRuleEditor): boolean => {
    const original = current.entry ? readRule(current.entry, current.index) : null
    if (!original) return current.protocols.length > 0
    const protocolChanged =
      [...original.protocols].sort().join('|') !== [...current.protocols].sort().join('|')
    const levelRaised = current.maxLevel === '2' && original.maxLevel !== '2'
    const securityChanged =
      original.securityEnabled !== current.securityEnabled ||
      original.zoneSource !== current.zoneSource.trim() ||
      original.zoneDest !== current.zoneDest.trim()
    return protocolChanged || levelRaised || securityChanged
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a tunnel inspection policy name.' : '请输入隧道检测策略名称。')
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A tunnel inspection policy with this name already exists.' : '已存在同名隧道检测策略。')
      return
    }
    if (editor.protocols.length === 0) {
      setFormError(isEnglish ? 'Add at least one tunnel protocol.' : '请至少添加一个隧道协议。')
      return
    }
    const invalidProtocol = editor.protocols.find((value) => !ALLOWED_PROTOCOLS.includes(value as Protocol))
    if (invalidProtocol) {
      setFormError(
        isEnglish
          ? `Unsupported tunnel protocol “${invalidProtocol}”. Use gre, gtp, ipsec or vxlan.`
          : `不支持的隧道协议“${invalidProtocol}”。请使用 gre、gtp、ipsec 或 vxlan。`
      )
      return
    }
    if (editor.maxLevel !== '1' && editor.maxLevel !== '2') {
      setFormError(isEnglish ? 'Inspection level must be 1 or 2.' : '检测层级必须为 1 或 2。')
      return
    }
    if (editor.maxLevel === '2' && editor.protocols.includes('vxlan')) {
      setFormError(
        isEnglish
          ? 'VXLAN tunnels cannot use two inspection levels; set max level to 1 or remove VXLAN.'
          : 'VXLAN 隧道不支持两层检测；请将最大检测层级设为 1 或移除 VXLAN。'
      )
      return
    }
    for (const [index, vni] of editor.tunnelIds.entries()) {
      if (!vni.name.trim()) {
        setFormError(isEnglish ? `VNI row ${index + 1}: name is required.` : `VNI 第 ${index + 1} 行：名称必填。`)
        return
      }
      if (!validVniId(vni.id)) {
        setFormError(
          isEnglish
            ? `VNI row ${index + 1}: id must be 0–16777215, a range or comma-separated list.`
            : `VNI 第 ${index + 1} 行：ID 必须为 0–16777215、范围或逗号分隔列表。`
        )
        return
      }
    }
    if (new Set(editor.tunnelIds.map((item) => item.name.trim())).size !== editor.tunnelIds.length) {
      setFormError(isEnglish ? 'VNI names must be unique.' : 'VNI 名称必须唯一。')
      return
    }
    if (editor.monitorName.trim().length > 31) {
      setFormError(isEnglish ? 'Monitor name must be at most 31 characters.' : '监视器名称最多 31 个字符。')
      return
    }
    if (editor.monitorId.trim()) {
      const id = Number(editor.monitorId.trim())
      if (!/^\d+$/.test(editor.monitorId.trim()) || id < 1 || id > 16777215) {
        setFormError(isEnglish ? 'Monitor tag must be between 1 and 16777215.' : '监视器标记必须在 1–16777215 之间。')
        return
      }
    }
    if (editor.securityEnabled) {
      const invalidZone = [editor.zoneSource, editor.zoneDest].find((value) => value.trim() && !options.tunnelZone.includes(value.trim()))
      if (invalidZone) {
        setFormError(
          isEnglish
            ? `Security options can only reference tunnel zones; “${invalidZone}” is not a tunnel zone.`
            : `安全选项只能引用隧道类型区域；“${invalidZone}”不是隧道类型区域。`
        )
        return
      }
    }
    if (sessionWarningNeeded(editor)) {
      const ok = await confirm({
        title: isEnglish ? 'Tunnel Inspection Existing Session Warning' : '隧道检测已有会话提示',
        message: isEnglish
          ? 'Changing tunnel protocols, raising the inspection level to 2, or enabling or changing security zone assignment can affect existing TCP sessions. Existing sessions may require Reject Non-SYN TCP in Zone Protection. Continue saving?'
          : '更改隧道协议、将最大检测层级提高到 2，或启用/更改安全区域分配，可能影响已有 TCP 会话；已有会话可能需要 Zone Protection 中的 Reject Non-SYN TCP 设置。是否继续保存？',
        confirmLabel: isEnglish ? 'Continue' : '继续保存',
        danger: false
      })
      if (!ok) return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyRule(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Tunnel inspection policy “${name}” created (not yet committed).`
            : `已创建隧道检测策略“${name}”（尚未提交）。`
          : isEnglish
            ? `Tunnel inspection policy “${name}” saved (not yet committed).`
            : `已保存隧道检测策略“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const toggleRule = async (row: TunnelRuleRow): Promise<void> => {
    if (offline) return
    const nextDisabled = !row.disabled
    try {
      const entry = cloneElement(row.entry)
      setBool(entry, 'disabled', nextDisabled)
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
          element: serializeElement(entry)
        })
      )
      notify(
        nextDisabled
          ? isEnglish
            ? `Tunnel inspection policy “${row.name}” disabled (not yet committed).`
            : `已停用隧道检测策略“${row.name}”（尚未提交）。`
          : isEnglish
            ? `Tunnel inspection policy “${row.name}” enabled (not yet committed).`
            : `已启用隧道检测策略“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const moveRule = async (row: TunnelRuleRow, direction: 'up' | 'down'): Promise<void> => {
    if (offline) return
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    const target = entries[direction === 'up' ? currentIndex - 1 : currentIndex + 1]
    if (currentIndex < 0 || !target) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'move',
          xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
          where: direction === 'up' ? 'before' : 'after',
          dst: target.name
        })
      )
      notify(
        direction === 'up'
          ? isEnglish
            ? `Moved tunnel inspection policy “${row.name}” up.`
            : `已将隧道检测策略“${row.name}”上移。`
          : isEnglish
            ? `Moved tunnel inspection policy “${row.name}” down.`
            : `已将隧道检测策略“${row.name}”下移。`,
        'success'
      )
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }

  const removeRule = async (row: TunnelRuleRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Tunnel Inspection Policy' : '删除隧道检测策略',
      message: isEnglish
        ? `Delete tunnel inspection policy “${row.name}”?`
        : `确定删除隧道检测策略“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.']
        : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(
        isEnglish
          ? `Tunnel inspection policy “${row.name}” deleted (not yet committed).`
          : `已删除隧道检测策略“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'source', label: isEnglish ? 'Source' : '源' },
    { key: 'destination', label: isEnglish ? 'Destination' : '目的' },
    { key: 'inspection', label: isEnglish ? 'Inspection' : '检测' },
    { key: 'tunnelId', label: isEnglish ? 'Tunnel ID' : '隧道 ID' }
  ]

  const inspectionTabs: Array<{ key: InspectionTab; label: string }> = [
    { key: 'protocols', label: isEnglish ? 'Protocols' : '协议' },
    { key: 'options', label: isEnglish ? 'Inspection Options' : '检测选项' },
    { key: 'security', label: isEnglish ? 'Security Options' : '安全选项' },
    { key: 'monitor', label: isEnglish ? 'Monitor Options' : '监视选项' }
  ]

  const protocolLabels: Record<string, string> = {
    gre: 'GRE',
    gtp: 'GTP-U',
    ipsec: isEnglish ? 'Non-encrypted IPSec' : '非加密 IPSec',
    vxlan: 'VXLAN'
  }

  const inspectionSummary = (row: Pick<TunnelRuleRow, 'maxLevel' | 'dropOverMax' | 'dropUnknown' | 'dropStrict' | 'returnVxlan'>): string => {
    const parts = [`L${row.maxLevel}`]
    if (row.dropOverMax) parts.push(isEnglish ? 'drop over max' : '超过最大层级丢包')
    if (row.dropUnknown) parts.push(isEnglish ? 'drop unknown' : '未知协议丢包')
    if (row.dropStrict) parts.push(isEnglish ? 'drop strict fail' : '严格检查失败丢包')
    if (row.returnVxlan) parts.push(isEnglish ? 'return VXLAN' : 'VXLAN 返回源')
    return parts.join(' · ')
  }

  return (
    <div className="page tunnel-policy-page">
      <PageHeader
        eyebrow={isEnglish ? 'Policies' : '策略'}
        title={isEnglish ? 'Tunnel Inspection' : '隧道检测'}
        description={
          isEnglish
            ? 'Configure tunnel inspection policies. Changes are written to the candidate configuration.'
            : '配置隧道检测策略；修改写入候选配置，提交后生效。'
        }
        actions={
          <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate} disabled={offline}>
            {isEnglish ? 'Add Rule' : '添加规则'}
          </Button>
        }
      />
      {offline ? (
        <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：隧道检测策略编辑已禁用。'}</Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load tunnel inspection policies: ' : '隧道检测策略读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}
      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search tunnel inspection policies...' : '搜索隧道检测策略...'}
          />
          <div className="toolbar-meta">
            <Badge tone="blue">{isEnglish ? `${rows.length} rules` : `${rows.length} 条规则`}</Badge>
            <Button variant="ghost" icon={<RefreshCw size={15} />} onClick={reload} disabled={loading}>
              {isEnglish ? 'Reload' : '刷新'}
            </Button>
          </div>
        </div>
        {loading && entries.length === 0 ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Waypoints size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching tunnel inspection policies'
                  : '没有匹配的隧道检测策略'
                : isEnglish
                  ? 'No tunnel inspection policies yet'
                  : '还没有隧道检测策略'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a rule to inspect GRE, GTP-U, IPSec or VXLAN tunnels.'
                  : '创建规则，对 GRE、GTP-U、IPSec 或 VXLAN 隧道进行检测。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Rule' : '添加规则'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table tunnel-policy-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Source' : '源'}</th>
                  <th>{isEnglish ? 'Destination' : '目的'}</th>
                  <th>{isEnglish ? 'Protocols' : '协议'}</th>
                  <th>{isEnglish ? 'Inspection' : '检测'}</th>
                  <th>{isEnglish ? 'Security' : '安全'}</th>
                  <th>{isEnglish ? 'Tunnel ID' : '隧道 ID'}</th>
                  <th>{isEnglish ? 'Status' : '状态'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const position = entries.findIndex((item) => item.key === row.key)
                  const first = position === 0
                  const last = position === entries.length - 1
                  return (
                    <tr key={row.key}>
                      <td>{index + 1}</td>
                      <td>
                        <button type="button" className="text-link tunnel-policy-name-link" onClick={() => openEdit(row)}>
                          {row.name}
                        </button>
                        {row.description ? <div className="tunnel-policy-cell-note">{row.description}</div> : null}
                      </td>
                      <td>
                        <div>Zone: {row.from.includes('any') ? 'any' : row.from.join(', ')}</div>
                        <div className="tunnel-policy-cell-note">{row.source.join(', ')} · {row.sourceUser.join(', ')}</div>
                      </td>
                      <td>
                        <div>Zone: {row.to.includes('any') ? 'any' : row.to.join(', ')}</div>
                        <div className="tunnel-policy-cell-note">{row.destination.join(', ')}</div>
                      </td>
                      <td>{row.protocols.map((value) => protocolLabels[value] ?? value).join(', ') || '—'}</td>
                      <td>{inspectionSummary(row)}</td>
                      <td>
                        {row.securityEnabled ? (
                          <div className="tunnel-policy-cell-note">
                            {row.zoneSource || '—'} → {row.zoneDest || '—'}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        {row.tunnelIds.length > 0 ? (
                          <>
                            <div>{row.tunnelIds.length} {isEnglish ? 'entries' : '项'}</div>
                            {row.monitorName ? <div className="tunnel-policy-cell-note">{isEnglish ? 'Monitor' : '监视器'}: {row.monitorName}</div> : null}
                          </>
                        ) : row.monitorName ? (
                          <div className="tunnel-policy-cell-note">{isEnglish ? 'Monitor' : '监视器'}: {row.monitorName}</div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <Badge tone={row.disabled ? 'neutral' : 'green'}>
                          {row.disabled ? (isEnglish ? 'Disabled' : '已停用') : isEnglish ? 'Enabled' : '已启用'}
                        </Badge>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`} onClick={() => openEdit(row)} disabled={offline}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`} onClick={() => openClone(row)} disabled={offline}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={row.disabled ? (isEnglish ? `Enable ${row.name}` : `启用 ${row.name}`) : isEnglish ? `Disable ${row.name}` : `停用 ${row.name}`}
                            onClick={() => void toggleRule(row)}
                            disabled={offline}
                          >
                            {row.disabled ? <CircleCheck size={15} /> : <CircleSlash size={15} />}
                          </IconButton>
                          <IconButton label={isEnglish ? `Move ${row.name} up` : `上移 ${row.name}`} onClick={() => void moveRule(row, 'up')} disabled={offline || first}>
                            <ArrowUp size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Move ${row.name} down` : `下移 ${row.name}`} onClick={() => void moveRule(row, 'down')} disabled={offline || last}>
                            <ArrowDown size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`} tone="danger" onClick={() => void removeRule(row)} disabled={offline}>
                            <Trash2 size={16} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'New Tunnel Inspection Policy'
                : '新建隧道检测策略'
              : isEnglish
                ? 'Edit Tunnel Inspection Policy'
                : '编辑隧道检测策略'
            : ''
        }
        eyebrow={isEnglish ? 'Policies > Tunnel Inspection' : '策略 > 隧道检测'}
        description={
          editor
            ? isEnglish
              ? 'The candidate configuration is updated; commit separately.'
              : '保存后写入候选配置，需另行提交。'
            : undefined
        }
        width={800}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="interface-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Rule' : '保存规则'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="tunnel-policy-editor">
            <div className="tunnel-policy-tabs" role="tablist" aria-label={isEnglish ? 'Tunnel inspection policy rule tabs' : '隧道检测策略规则页签'}>
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`tunnel-policy-tab ${tab === item.key ? 'is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="form-stack tunnel-policy-form">
              {tab === 'general' ? (
                <>
                  <Field label={isEnglish ? 'Name' : '名称'} hint={isEnglish ? 'Unique name; cannot be renamed after creation.' : '名称唯一，创建后不可修改。'} required>
                    <TextInput
                      value={editor.name}
                      disabled={!editor.isNew || saving}
                      maxLength={63}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={isEnglish ? 'e.g. tunnel-inspect' : '例如 tunnel-inspect'}
                      onChange={(event) => updateEditor({ name: event.target.value })}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Description' : '描述'}>
                    <Textarea value={editor.description} rows={2} maxLength={1024} disabled={saving} onChange={(event) => updateEditor({ description: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Tags' : '标记'}>
                    <MultiSelect value={editor.tags} onChange={(tags) => updateEditor({ tags })} options={options.tag} allowCustom placeholder={isEnglish ? 'Select or type tags...' : '选择或输入标记...'} disabled={saving} />
                  </Field>
                  <Field label={isEnglish ? 'Group Rules By Tag' : '按标记分组规则'} hint={isEnglish ? 'Optional group tag shown in the rule list.' : '可选的规则分组标记，会显示在规则列表中。'}>
                    <TextInput value={editor.groupTag} maxLength={63} spellCheck={false} disabled={saving} onChange={(event) => updateEditor({ groupTag: event.target.value })} />
                  </Field>
                  <Checkbox label={isEnglish ? 'Disable this rule' : '停用此策略'} checked={editor.disabled} disabled={saving} onChange={(event) => updateEditor({ disabled: event.target.checked })} />
                </>
              ) : null}

              {tab === 'source' ? (
                <>
                  <Field label={isEnglish ? 'Source Zone' : '源区域'}>
                    <MultiSelect value={editor.from} onChange={(from) => updateEditor({ from })} options={options.zone} placeholder={isEnglish ? 'Select zones or any' : '选择区域或 any'} disabled={saving} />
                  </Field>
                  <Field label={isEnglish ? 'Source Address' : '源地址'}>
                    <MultiSelect value={editor.source} onChange={(source) => updateEditor({ source })} options={options.address} allowCustom placeholder={isEnglish ? 'Select or type addresses...' : '选择或输入地址...'} disabled={saving} />
                  </Field>
                  <Checkbox label={isEnglish ? 'Negate Source Address' : '源地址取反'} checked={editor.negateSource} disabled={saving} onChange={(event) => updateEditor({ negateSource: event.target.checked })} />
                  <Field label={isEnglish ? 'Source User' : '源用户'}>
                    <MultiSelect value={editor.sourceUser} onChange={(sourceUser) => updateEditor({ sourceUser })} options={['any']} allowCustom placeholder={isEnglish ? 'Users or any' : '用户或 any'} disabled={saving} />
                  </Field>
                </>
              ) : null}

              {tab === 'destination' ? (
                <>
                  <Field label={isEnglish ? 'Destination Zone' : '目的区域'}>
                    <MultiSelect value={editor.to} onChange={(to) => updateEditor({ to })} options={options.zone} placeholder={isEnglish ? 'Select zones or any' : '选择区域或 any'} disabled={saving} />
                  </Field>
                  <Field label={isEnglish ? 'Destination Address' : '目的地址'}>
                    <MultiSelect value={editor.destination} onChange={(destination) => updateEditor({ destination })} options={options.address} allowCustom placeholder={isEnglish ? 'Select or type addresses...' : '选择或输入地址...'} disabled={saving} />
                  </Field>
                  <Checkbox label={isEnglish ? 'Negate Destination Address' : '目的地址取反'} checked={editor.negateDestination} disabled={saving} onChange={(event) => updateEditor({ negateDestination: event.target.checked })} />
                </>
              ) : null}

              {tab === 'inspection' ? (
                <>
                  <div className="tunnel-policy-subtabs" role="tablist" aria-label={isEnglish ? 'Tunnel inspection option sections' : '隧道检测选项分区'}>
                    {inspectionTabs.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        role="tab"
                        aria-selected={inspectionTab === item.key}
                        className={`tunnel-policy-subtab ${inspectionTab === item.key ? 'is-active' : ''}`}
                        onClick={() => setInspectionTab(item.key)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  {inspectionTab === 'protocols' ? (
                    <>
                      <Field label={isEnglish ? 'Protocols' : '协议'} hint={isEnglish ? 'Select at least one: GRE, GTP-U, Non-encrypted IPSec or VXLAN.' : '至少选择一个：GRE、GTP-U、非加密 IPSec 或 VXLAN。'} required>
                        <div className="tunnel-policy-checkgrid">
                          {ALLOWED_PROTOCOLS.map((protocol) => (
                            <Checkbox
                              key={protocol}
                              label={protocolLabels[protocol]}
                              checked={editor.protocols.includes(protocol)}
                              disabled={saving}
                              onChange={(event) => toggleProtocol(protocol, event.target.checked)}
                            />
                          ))}
                        </div>
                      </Field>
                      <div className="tunnel-policy-note">
                        {isEnglish ? 'Only gre, gtp, ipsec and vxlan are accepted; VPN/tunnel protocols are written using those keywords.' : '仅接受 gre、gtp、ipsec 和 vxlan 四个协议关键字。'}
                      </div>
                    </>
                  ) : null}
                  {inspectionTab === 'options' ? (
                    <>
                      <Field label={isEnglish ? 'Max Tunnel Inspection Levels' : '最大隧道检测层级'} hint={isEnglish ? '1 inspects one tunnel level; 2 also inspects tunnels inside tunnels.' : '1 表示检测一层隧道；2 同时检测隧道内的隧道。'}>
                        <SelectInput value={editor.maxLevel} disabled={saving} onChange={(event) => updateEditor({ maxLevel: event.target.value === '2' ? '2' : '1' })}>
                          <option value="1">1</option>
                          <option value="2">2</option>
                        </SelectInput>
                      </Field>
                      {editor.maxLevel === '2' && editor.protocols.includes('vxlan') ? (
                        <Notice tone="warning">
                          {isEnglish
                            ? 'VXLAN tunnels cannot use two inspection levels; set max level to 1 or remove VXLAN.'
                            : 'VXLAN 隧道不支持两层检测；请将最大检测层级设为 1 或移除 VXLAN。'}
                        </Notice>
                      ) : null}
                      <Checkbox label={isEnglish ? 'Drop if over max inspection level' : '超过最大检测层级时丢包'} checked={editor.dropOverMax} disabled={saving} onChange={(event) => updateEditor({ dropOverMax: event.target.checked })} />
                      <Checkbox label={isEnglish ? 'Drop if unknown protocol inside tunnel' : '隧道内未知协议时丢包'} checked={editor.dropUnknown} disabled={saving} onChange={(event) => updateEditor({ dropUnknown: event.target.checked })} />
                      <Checkbox label={isEnglish ? 'Drop if strict header check fails' : '严格头部检查失败时丢包'} checked={editor.dropStrict} disabled={saving} onChange={(event) => updateEditor({ dropStrict: event.target.checked })} />
                      <Checkbox label={isEnglish ? 'Return scanned VXLAN tunnel to source' : '将已检测的 VXLAN 隧道返回源'} checked={editor.returnVxlan} disabled={saving} onChange={(event) => updateEditor({ returnVxlan: event.target.checked })} />
                    </>
                  ) : null}
                  {inspectionTab === 'security' ? (
                    <>
                      <Checkbox label={isEnglish ? 'Enable Security Options' : '启用安全选项'} checked={editor.securityEnabled} disabled={saving} onChange={(event) => updateEditor({ securityEnabled: event.target.checked })} />
                      {editor.securityEnabled ? (
                        <>
                          {options.tunnelZone.length === 0 ? (
                            <div className="tunnel-policy-note">
                              {isEnglish ? 'No tunnel zones exist yet.' : '尚无隧道类型区域。'}
                            </div>
                          ) : null}
                          <Field label={isEnglish ? 'Tunnel Source Zone' : '隧道源区域'} hint={isEnglish ? 'Security zone applied to decapsulated tunnel traffic originating from this rule. Only tunnel zones can be selected.' : '应用于本规则解封装后隧道流量的来源安全区域；仅可选择隧道类型区域。'}>
                            <SelectInput value={editor.zoneSource} disabled={saving} onChange={(event) => updateEditor({ zoneSource: event.target.value })}>
                              <option value="">{isEnglish ? 'None' : '无'}</option>
                              {editor.zoneSource && !options.tunnelZone.includes(editor.zoneSource) ? <option value={editor.zoneSource}>{editor.zoneSource}</option> : null}
                              {options.tunnelZone.map((name) => <option key={name} value={name}>{name}</option>)}
                            </SelectInput>
                          </Field>
                          <Field label={isEnglish ? 'Tunnel Destination Zone' : '隧道目的区域'} hint={isEnglish ? 'Security zone applied to decapsulated tunnel traffic destined for this rule. Only tunnel zones can be selected.' : '应用于本规则解封装后隧道流量的目的安全区域；仅可选择隧道类型区域。'}>
                            <SelectInput value={editor.zoneDest} disabled={saving} onChange={(event) => updateEditor({ zoneDest: event.target.value })}>
                              <option value="">{isEnglish ? 'None' : '无'}</option>
                              {editor.zoneDest && !options.tunnelZone.includes(editor.zoneDest) ? <option value={editor.zoneDest}>{editor.zoneDest}</option> : null}
                              {options.tunnelZone.map((name) => <option key={name} value={name}>{name}</option>)}
                            </SelectInput>
                          </Field>
                        </>
                      ) : null}
                    </>
                  ) : null}
                  {inspectionTab === 'monitor' ? (
                    <>
                      <Field label={isEnglish ? 'Monitor Name' : '监视器名称'} hint={isEnglish ? 'Optional; up to 31 characters.' : '可选；最多 31 个字符。'}>
                        <TextInput value={editor.monitorName} maxLength={31} spellCheck={false} disabled={saving} onChange={(event) => updateEditor({ monitorName: event.target.value })} />
                      </Field>
                      <Field label={isEnglish ? 'Monitor Tag' : '监视器标记'} hint={isEnglish ? 'Optional; 1–16777215.' : '可选；范围 1–16777215。'}>
                        <TextInput inputMode="numeric" value={editor.monitorId} disabled={saving} onChange={(event) => updateEditor({ monitorId: event.target.value.replace(/[^\d]/g, '') })} />
                      </Field>
                      <Checkbox label={isEnglish ? 'Override Security Rule Log Setting' : '覆盖安全策略日志设置'} checked={editor.logOverrideEnabled} disabled={saving} onChange={(event) => updateEditor({ logOverrideEnabled: event.target.checked })} />
                      {editor.logOverrideEnabled ? (
                        <>
                          <Field label={isEnglish ? 'Log Settings' : '日志设置'} hint={isEnglish ? 'Optional log forwarding profile name.' : '可选，日志转发配置名称。'}>
                            <TextInput value={editor.logSetting} list="tunnel-policy-log-settings" spellCheck={false} disabled={saving} onChange={(event) => updateEditor({ logSetting: event.target.value })} />
                            <datalist id="tunnel-policy-log-settings">
                              {options.logSetting.map((name) => <option key={name} value={name} />)}
                            </datalist>
                          </Field>
                          <Checkbox label={isEnglish ? 'Log at session start' : '会话开始时记录日志'} checked={editor.logStart} disabled={saving} onChange={(event) => updateEditor({ logStart: event.target.checked })} />
                          <Checkbox label={isEnglish ? 'Log at session end' : '会话结束时记录日志'} checked={editor.logEnd} disabled={saving} onChange={(event) => updateEditor({ logEnd: event.target.checked })} />
                        </>
                      ) : null}
                    </>
                  ) : null}
                </>
              ) : null}

              {tab === 'tunnelId' ? (
                <>
                  <div className="tunnel-policy-note">
                    {isEnglish ? 'Optional VXLAN VNI list. Name is required; ID accepts 0–16777215, ranges (100-200) or comma-separated values. No entries means all VNIs.' : '可选 VXLAN VNI 列表；名称必填，ID 支持 0–16777215、范围（100-200）或逗号分隔值；不配置表示所有 VNI。'}
                  </div>
                  <div className="tunnel-policy-vni-editor">
                    {editor.tunnelIds.map((item, index) => (
                      <div className="tunnel-policy-vni-row" key={index}>
                        <TextInput
                          value={item.name}
                          placeholder={isEnglish ? 'VNI name' : 'VNI 名称'}
                          maxLength={31}
                          spellCheck={false}
                          disabled={saving}
                          onChange={(event) => updateEditor({ tunnelIds: editor.tunnelIds.map((row, rowIndex) => (rowIndex === index ? { ...row, name: event.target.value } : row)) })}
                        />
                        <TextInput
                          value={item.id}
                          placeholder={isEnglish ? 'ID or 100-200,300' : 'ID 或 100-200,300'}
                          spellCheck={false}
                          disabled={saving}
                          onChange={(event) => updateEditor({ tunnelIds: editor.tunnelIds.map((row, rowIndex) => (rowIndex === index ? { ...row, id: event.target.value } : row)) })}
                        />
                        <IconButton label={isEnglish ? `Remove VNI ${index + 1}` : `删除 VNI ${index + 1}`} tone="danger" disabled={saving} onClick={() => updateEditor({ tunnelIds: editor.tunnelIds.filter((_, rowIndex) => rowIndex !== index) })}>
                          <Trash2 size={15} />
                        </IconButton>
                      </div>
                    ))}
                    <Button
                      variant="secondary"
                      icon={<Plus size={15} />}
                      disabled={saving}
                      onClick={() => updateEditor({ tunnelIds: [...editor.tunnelIds, { name: '', id: '' }] })}
                    >
                      {isEnglish ? 'Add VNI' : '添加 VNI'}
                    </Button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
