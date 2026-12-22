import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Cable,
  ChevronRight,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Router,
  Trash2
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
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './InterfacesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const INTERFACE_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'interface' }
]
const INTERFACE_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`

export type KindId = 'ethernet' | 'aggregate-ethernet' | 'vlan' | 'loopback' | 'tunnel' | 'sdwan'
export type ModeId = 'layer3' | 'layer2' | 'virtual-wire' | 'tap' | 'ha' | 'decrypt-mirror' | 'aggregate'

export interface KindDef {
  id: KindId
  xmlKey: KindId
  title: string
  titleEn: string
  addLabel: string
  units: boolean
  supportsMode: boolean
  valueLabel: string
  valueHint: string
  valueMin: number
  valueMax: number
  valueName: (value: number) => string
  namePattern: RegExp
  formatter: string
}

export const MODE_OPTIONS: Array<{ id: ModeId; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { id: 'layer3', label: 'Layer3 路由接口', labelEn: 'Layer3 Routed', hint: '最常用；配置 IPv4 地址并参与路由', hintEn: 'Most common; configure IPv4 addresses and route traffic' },
  { id: 'layer2', label: 'Layer2 交换接口', labelEn: 'Layer2 Switched', hint: '二层接口；通过 VLAN 单元接入网络', hintEn: 'Layer2 interface; connects through VLAN units' },
  { id: 'virtual-wire', label: 'Virtual Wire 虚拟线', labelEn: 'Virtual Wire', hint: '透明串接在两个接口之间', hintEn: 'Transparently bridges two interfaces' },
  { id: 'tap', label: 'Tap 镜像监控', labelEn: 'Tap', hint: '将流量镜像到监控接口', hintEn: 'Mirrors traffic to a monitoring interface' },
  { id: 'ha', label: 'HA 高可用', labelEn: 'HA', hint: '用于高可用心跳或 HA 链路', hintEn: 'Used for HA heartbeat or HA links' },
  { id: 'decrypt-mirror', label: 'Decrypt Mirror', labelEn: 'Decrypt Mirror', hint: '镜像解密后的流量', hintEn: 'Mirrors decrypted traffic' }
]

export const MODE_LABELS: Record<string, string> = {
  layer3: 'Layer3',
  layer2: 'Layer2',
  'virtual-wire': 'Virtual Wire',
  tap: 'Tap',
  ha: 'HA',
  'decrypt-mirror': 'Decrypt Mirror',
  aggregate: '聚合成员',
  units: '逻辑接口',
  '': '未识别'
}

export const MODE_LABELS_EN: Record<string, string> = {
  layer3: 'Layer3',
  layer2: 'Layer2',
  'virtual-wire': 'Virtual Wire',
  tap: 'Tap',
  ha: 'HA',
  'decrypt-mirror': 'Decrypt Mirror',
  aggregate: 'Aggregate Member',
  units: 'Logical Interface',
  '': 'Unknown'
}

const MODE_TONES: Record<string, 'blue' | 'green' | 'amber' | 'violet' | 'neutral' | 'red'> = {
  layer3: 'green',
  layer2: 'blue',
  'virtual-wire': 'violet',
  tap: 'amber',
  ha: 'red',
  'decrypt-mirror': 'violet',
  aggregate: 'neutral'
}

export const KIND_DEFS: KindDef[] = [
  {
    id: 'ethernet',
    xmlKey: 'ethernet',
    title: '以太网',
    titleEn: 'Ethernet',
    addLabel: '添加以太网接口',
    units: false,
    supportsMode: true,
    valueLabel: '接口槽位',
    valueHint: '系统会按槽位自动生成接口名，例如 ethernet1/3，无需手动输入名称。',
    valueMin: 1,
    valueMax: 64,
    valueName: (value) => `ethernet1/${value}`,
    namePattern: /^ethernet1\/(\d+)$/,
    formatter: 'ethernet1/<槽位>'
  },
  {
    id: 'aggregate-ethernet',
    xmlKey: 'aggregate-ethernet',
    title: '聚合以太网',
    titleEn: 'Aggregate Ethernet',
    addLabel: '添加聚合以太网接口',
    units: false,
    supportsMode: true,
    valueLabel: '聚合组编号',
    valueHint: '系统会自动生成接口名，例如 ae2。',
    valueMin: 1,
    valueMax: 64,
    valueName: (value) => `ae${value}`,
    namePattern: /^ae(\d+)$/,
    formatter: 'ae<编号>'
  },
  {
    id: 'vlan',
    xmlKey: 'vlan',
    title: 'VLAN',
    titleEn: 'VLAN',
    addLabel: '添加 VLAN 接口',
    units: true,
    supportsMode: false,
    valueLabel: 'VLAN ID',
    valueHint: 'VLAN ID 范围 1–4094，系统会自动生成接口名 vlan.<VLAN ID>。',
    valueMin: 1,
    valueMax: 4094,
    valueName: (value) => `vlan.${value}`,
    namePattern: /^vlan\.(\d+)$/,
    formatter: 'vlan.<ID>'
  },
  {
    id: 'loopback',
    xmlKey: 'loopback',
    title: '回环',
    titleEn: 'Loopback',
    addLabel: '添加回环接口',
    units: true,
    supportsMode: false,
    valueLabel: '接口编号',
    valueHint: '系统会自动生成接口名，例如 loopback.2。',
    valueMin: 1,
    valueMax: 64,
    valueName: (value) => `loopback.${value}`,
    namePattern: /^loopback\.(\d+)$/,
    formatter: 'loopback.<编号>'
  },
  {
    id: 'tunnel',
    xmlKey: 'tunnel',
    title: '隧道',
    titleEn: 'Tunnel',
    addLabel: '添加隧道接口',
    units: true,
    supportsMode: false,
    valueLabel: '接口编号',
    valueHint: '系统会自动生成接口名，例如 tunnel.2。',
    valueMin: 1,
    valueMax: 64,
    valueName: (value) => `tunnel.${value}`,
    namePattern: /^tunnel\.(\d+)$/,
    formatter: 'tunnel.<编号>'
  },
  {
    id: 'sdwan',
    xmlKey: 'sdwan',
    title: 'SD-WAN',
    titleEn: 'SD-WAN',
    addLabel: '添加 SD-WAN 接口',
    units: true,
    supportsMode: false,
    valueLabel: '接口编号',
    valueHint: '系统会自动生成接口名，例如 sdwan.2。',
    valueMin: 1,
    valueMax: 64,
    valueName: (value) => `sdwan.${value}`,
    namePattern: /^sdwan\.(\d+)$/,
    formatter: 'sdwan.<编号>'
  }
]

export const KIND_BY_ID: Record<KindId, KindDef> = Object.fromEntries(
  KIND_DEFS.map((def) => [def.id, def])
) as Record<KindId, KindDef>

export interface EditorState {
  kind: KindId
  isNew: boolean
  name: string
  mode: string
  entry: XmlElement
  ipEntries: XmlElement[]
  mtu: string
  comment: string
}

export function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function ensureChild(parent: XmlElement, tag: string): XmlElement {
  const existing = childOf(parent, tag)
  if (existing) return existing
  const created = emptyElement(tag)
  parent.children.push(created)
  return created
}

function setElementText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const child = emptyElement(tag)
  child.text = trimmed
  parent.children.push(child)
}

export function readElementText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

export function readMode(entry: XmlElement): string {
  for (const mode of MODE_OPTIONS) {
    if (childOf(entry, mode.id)) return mode.id
  }
  if (childOf(entry, 'aggregate-group')) return 'aggregate'
  return ''
}

export function collectionPath(def: KindDef): string {
  return def.units
    ? `${INTERFACE_BASE_XPATH}/${def.id}/units`
    : `${INTERFACE_BASE_XPATH}/${def.id}`
}

export function entryXPath(def: KindDef, name: string): string {
  return `${collectionPath(def)}/entry[@name='${name.replace(/'/g, "&apos;")}']`
}

export function entriesForKind(tree: XmlElement, def: KindDef): XmlElement[] {
  const kindNode = childOf(tree, def.id)
  if (!kindNode) return []
  const parent = def.units ? childOf(kindNode, 'units') : kindNode
  return (parent?.children ?? []).filter(
    (child) => child.tag === 'entry' && Boolean(child.attributes.name)
  )
}

export function isLayer3Like(mode: string, def: KindDef): boolean {
  return !def.supportsMode || mode === 'layer3'
}

function ipParentFor(entry: XmlElement, def: KindDef, mode: string): XmlElement {
  if (def.supportsMode) {
    return childOf(entry, 'layer3') ?? entry
  }
  return entry
}

export function readIpEntries(entry: XmlElement, def: KindDef, mode: string): XmlElement[] {
  if (!isLayer3Like(mode, def)) return []
  const parent = ipParentFor(entry, def, mode)
  const ipNode = childOf(parent, 'ip')
  return (ipNode?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((child) => cloneElement(child))
}

export function readMtu(entry: XmlElement, def: KindDef, mode: string): string {
  if (!isLayer3Like(mode, def)) return ''
  return readElementText(ipParentFor(entry, def, mode), 'mtu')
}

export function applyEditor(editor: EditorState): XmlElement {
  const def = KIND_BY_ID[editor.kind]
  const updated = cloneElement(editor.entry)
  if (isLayer3Like(editor.mode, def)) {
    const parent = def.supportsMode ? ensureChild(updated, 'layer3') : updated
    removeChildren(parent, 'ip')
    const validIps = editor.ipEntries
      .map((item) => ({ ...item, attributes: { ...item.attributes, name: (item.attributes.name ?? '').trim() } }))
      .filter((item) => item.attributes.name)
    if (validIps.length > 0) {
      const ipNode = emptyElement('ip')
      ipNode.children = validIps.map(cloneElement)
      parent.children.push(ipNode)
    }
    setElementText(parent, 'mtu', editor.mtu)
  }
  setElementText(updated, 'comment', editor.comment)
  return updated
}

export function validateEditor(editor: EditorState): string {
  const def = KIND_BY_ID[editor.kind]
  if (editor.mtu.trim()) {
    const mtu = Number(editor.mtu)
    if (!Number.isInteger(mtu) || mtu < 576 || mtu > 9216) {
      return 'MTU 必须是 576–9216 之间的整数。'
    }
  }
  if (isLayer3Like(editor.mode, def)) {
    const seen = new Set<string>()
    for (const item of editor.ipEntries) {
      const value = (item.attributes.name ?? '').trim()
      if (!value) continue
      if (!isValidIpOrAddressObject(value)) {
        return `“${value}”不是有效的 IPv4 地址/掩码或地址对象名称。`
      }
      if (seen.has(value)) return `IPv4 地址“${value}”重复。`
      seen.add(value)
    }
  }
  return ''
}

function isValidIpOrAddressObject(value: string): boolean {
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(\/(\d{1,2}))?$/.exec(value)
  if (ipv4) {
    const octets = ipv4.slice(1, 5).map(Number)
    const prefix = ipv4[6] === undefined ? 32 : Number(ipv4[6])
    return octets.every((octet) => octet >= 0 && octet <= 255) && prefix >= 0 && prefix <= 32
  }
  return /^[A-Za-z0-9._-]+$/.test(value)
}

function formatAddressList(entry: XmlElement, def: KindDef, mode: string): string {
  return readIpEntries(entry, def, mode)
    .map((item) => item.attributes.name ?? '')
    .filter(Boolean)
    .join('、')
}

export function nextAvailableNumber(def: KindDef, existing: XmlElement[]): number {
  const used = new Set<number>()
  for (const entry of existing) {
    const match = def.namePattern.exec(entry.attributes.name ?? '')
    if (match) used.add(Number(match[1]))
  }
  for (let value = def.valueMin; value <= def.valueMax; value += 1) {
    if (!used.has(value)) return value
  }
  return def.valueMin
}

export function InterfacesPage(): JSX.Element {
  const { offline, notify, confirm, language } = useApp()
  const [tree, setTree] = useState<XmlElement>(() => emptyElement('interface'))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [activeKind, setActiveKind] = useState<KindId>('ethernet')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [createKind, setCreateKind] = useState<KindId>('ethernet')
  const [createNumber, setCreateNumber] = useState('1')
  const [createMode, setCreateMode] = useState<ModeId>('layer3')
  const [createError, setCreateError] = useState('')
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [editorDirty, setEditorDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const writable = !offline

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: INTERFACE_BASE_XPATH })
        )
        if (cancelled) return
        const parsed = parseConfigResponse(result.raw, INTERFACE_STEPS)
        setTree(parsed ?? emptyElement('interface'))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setTree(emptyElement('interface'))
        else setError(messageOf(loadError))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const itemsByKind = useMemo(() => {
    const result = {} as Record<KindId, XmlElement[]>
    for (const def of KIND_DEFS) result[def.id] = entriesForKind(tree, def)
    return result
  }, [tree])

  const filteredEntries = useMemo(() => {
    const def = KIND_BY_ID[activeKind]
    const needle = query.trim().toLowerCase()
    const entries = [...itemsByKind[activeKind]].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return entries
    return entries.filter((entry) => {
      const name = entry.attributes.name ?? ''
      const mode = readMode(entry)
      const ips = formatAddressList(entry, def, mode)
      const comment = readElementText(entry, 'comment')
      return [name, MODE_LABELS[mode] ?? mode, ips, comment].join(' ').toLowerCase().includes(needle)
    })
  }, [activeKind, itemsByKind, query])

  const openCreate = (): void => {
    const def = KIND_BY_ID[activeKind]
    setCreateKind(activeKind)
    setCreateNumber(String(nextAvailableNumber(def, itemsByKind[activeKind])))
    setCreateMode('layer3')
    setCreateError('')
    setCreating(true)
  }

  const generatedName = (): string => {
    const def = KIND_BY_ID[createKind]
    const value = Number(createNumber)
    return Number.isInteger(value) && value >= def.valueMin && value <= def.valueMax
      ? def.valueName(value)
      : ''
  }

  const submitCreate = (): void => {
    const def = KIND_BY_ID[createKind]
    const value = Number(createNumber)
    if (!Number.isInteger(value) || value < def.valueMin || value > def.valueMax) {
      setCreateError(`${def.valueLabel}必须是 ${def.valueMin}–${def.valueMax} 之间的整数。`)
      return
    }
    const name = def.valueName(value)
    if (itemsByKind[createKind].some((entry) => entry.attributes.name === name)) {
      setCreateError(`${name} 已存在，请更换${def.valueLabel}。`)
      return
    }
    const entry = emptyElement('entry', { name })
    const mode = def.supportsMode ? createMode : 'units'
    if (def.supportsMode) entry.children.push(emptyElement(mode))
    setEditor({
      kind: createKind,
      isNew: true,
      name,
      mode,
      entry,
      ipEntries: [],
      mtu: '',
      comment: ''
    })
    setEditorDirty(false)
    setFormError('')
    setCreating(false)
  }

  const openEdit = (kind: KindId, entry: XmlElement): void => {
    const def = KIND_BY_ID[kind]
    const mode = def.supportsMode ? readMode(entry) : 'units'
    setEditor({
      kind,
      isNew: false,
      name: entry.attributes.name ?? '',
      mode,
      entry: cloneElement(entry),
      ipEntries: readIpEntries(entry, def, mode),
      mtu: readMtu(entry, def, mode),
      comment: readElementText(entry, 'comment')
    })
    setEditorDirty(false)
    setFormError('')
  }

  const copyEntry = (entry: XmlElement): void => {
    const def = KIND_BY_ID[activeKind]
    const nextValue = nextAvailableNumber(def, itemsByKind[activeKind])
    const nextName = def.valueName(nextValue)
    if (itemsByKind[activeKind].some((item) => item.attributes.name === nextName)) {
      notify(isEnglish ? `No free slot is available for a copy.` : `没有可用于复制的空闲${def.valueLabel}。`, 'error')
      return
    }
    const copied = cloneElement(entry)
    copied.attributes.name = nextName
    const mode = def.supportsMode ? readMode(copied) : 'units'
    setEditor({
      kind: activeKind,
      isNew: true,
      name: nextName,
      mode,
      entry: copied,
      ipEntries: readIpEntries(copied, def, mode),
      mtu: readMtu(copied, def, mode),
      comment: readElementText(copied, 'comment')
    })
    setEditorDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<EditorState>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setEditorDirty(true)
    setFormError('')
  }

  const requestCloseEditor = async (): Promise<void> => {
    if (saving) return
    if (editorDirty) {
      const ok = await confirm({
        title: '放弃未保存的修改？',
        message: '当前接口的修改尚未保存，关闭后会丢失。',
        confirmLabel: '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setEditorDirty(false)
    setFormError('')
  }

  const saveEditor = async (): Promise<void> => {
    if (!editor || saving || !writable) return
    const problem = validateEditor(editor)
    if (problem) {
      setFormError(problem)
      return
    }
    const def = KIND_BY_ID[editor.kind]
    const entry = applyEditor(editor)
    setSaving(true)
    setFormError('')
    try {
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? {
                action: 'set',
                xpath: collectionPath(def),
                element: serializeElement(entry)
              }
            : {
                action: 'edit',
                xpath: entryXPath(def, editor.name),
                element: serializeElement(entry)
              }
        )
      )
      notify(editor.isNew ? `已创建接口“${editor.name}”（尚未提交）。` : `已保存接口“${editor.name}”（尚未提交）。`, 'success')
      setEditor(null)
      setEditorDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`保存失败：${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeEntry = async (kind: KindId, entry: XmlElement): Promise<void> => {
    if (!writable) return
    const def = KIND_BY_ID[kind]
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: '删除接口',
      message: `确定删除接口“${name}”吗？`,
      details: ['删除会立即写入防火墙候选配置，提交后生效。', '如果接口被安全域、虚拟路由器或策略引用，删除后引用关系也会失效。'],
      confirmLabel: '删除接口',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(def, name) }))
      notify(`已删除接口“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`删除失败：${messageOf(deleteError)}`, 'error')
    }
  }

  const addIpRow = (): void => {
    if (!editor) return
    updateEditor({
      ipEntries: [...editor.ipEntries, emptyElement('entry', { name: '' })]
    })
  }

  const updateIpRow = (index: number, value: string): void => {
    if (!editor) return
    const next = editor.ipEntries.map((item, itemIndex) => {
      if (itemIndex !== index) return item
      const copy = cloneElement(item)
      copy.attributes.name = value
      return copy
    })
    updateEditor({ ipEntries: next })
  }

  const removeIpRow = (index: number): void => {
    if (!editor) return
    updateEditor({ ipEntries: editor.ipEntries.filter((_, itemIndex) => itemIndex !== index) })
  }

  const isEnglish = language === 'en'
  const kindTitle = (def: KindDef): string => (isEnglish ? def.titleEn : def.title)
  const modeLabel = (mode: string): string =>
    isEnglish ? MODE_LABELS_EN[mode] ?? mode : MODE_LABELS[mode] ?? mode
  const activeDef = KIND_BY_ID[activeKind]
  const createDef = KIND_BY_ID[createKind]
  const previewName = generatedName()
  const editorDef = editor ? KIND_BY_ID[editor.kind] : null
  const editorAllowsIps = editor && editorDef ? isLayer3Like(editor.mode, editorDef) : false
  const editorModeLabel = editor ? modeLabel(editor.mode) : ''
  const editorTitle = editor
    ? `${editor.isNew ? (isEnglish ? 'Add' : '添加') : isEnglish ? 'Edit' : '编辑'} ${editor.name}`
    : ''

  return (
    <div className="page interfaces-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > Interfaces' : '网络 > 接口'}
        title={isEnglish ? 'Interfaces' : '接口'}
        description={
          isEnglish
            ? 'Configure firewall interfaces and IPv4 addresses. Changes are written to the candidate configuration.'
            : '以图形化方式配置防火墙接口、接口模式与 IPv4 地址；修改写入候选配置，提交后生效。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: showing the last local cache; editing is disabled.' : '当前离线：当前显示本地缓存，接口编辑已禁用。'}</Notice> : null}

      <div className="interface-type-tabs" role="tablist" aria-label={isEnglish ? 'Interface types' : '接口类型'}>
        {KIND_DEFS.map((def) => (
          <button
            key={def.id}
            type="button"
            role="tab"
            aria-selected={activeKind === def.id}
            className={`webui-scope-tab interface-type-tab ${activeKind === def.id ? 'is-active' : ''}`}
            onClick={() => {
              setActiveKind(def.id)
              setQuery('')
            }}
          >
            <span>{isEnglish ? def.titleEn : def.title}</span>
            <span className="interface-type-count">{itemsByKind[def.id].length}</span>
            {activeKind === def.id ? <ChevronRight size={13} /> : null}
          </button>
        ))}
      </div>

      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load interfaces: ' : '接口读取失败：'}
          {error}
          <button type="button" className="text-link interface-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel interface-panel">
        <div className="panel-toolbar interface-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search interfaces, IPv4 addresses or comments...' : '搜索接口名、IPv4 地址或注释...'}
          />
          <div className="toolbar-meta interface-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} interfaces` : `共 ${filteredEntries.length} 个${activeDef.title}接口`}</span>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={!writable || loading}
            >
              {isEnglish ? 'Add Interface' : activeDef.addLabel}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={activeKind === 'ethernet' ? <Cable size={26} /> : <Network size={26} />}
            title={
              query
                ? isEnglish ? 'No matching interfaces' : '没有匹配的接口'
                : isEnglish ? `No ${kindTitle(activeDef)} interfaces` : `还没有${activeDef.title}接口`
            }
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add an interface; the name will be generated automatically according to the interface type.'
                  : '点击下方按钮添加接口；接口名称会按类型和槽位自动生成，无需手动输入格式。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={!writable}>
                  {isEnglish ? 'Add Interface' : activeDef.addLabel}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table interface-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Interface' : '接口名称'}</th>
                  <th>{isEnglish ? 'Mode' : '接口模式'}</th>
                  <th>{isEnglish ? 'IPv4 Addresses' : 'IPv4 地址'}</th>
                  <th>{isEnglish ? 'Comment' : '注释'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const mode = activeDef.supportsMode ? readMode(entry) : 'units'
                  const ips = formatAddressList(entry, activeDef, mode)
                  const comment = readElementText(entry, 'comment')
                  return (
                    <tr key={name} className="interface-row">
                      <td>
                        <div className="interface-name-cell">
                          <span className="interface-name-icon"><Router size={16} /></span>
                          <span>
                            <strong>{name}</strong>
                            <small>{activeDef.formatter}</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <Badge tone={MODE_TONES[mode] ?? 'neutral'}>{modeLabel(mode)}</Badge>
                      </td>
                      <td>
                        {ips ? (
                          <div className="interface-ip-chips">
                            {ips.split('、').slice(0, 4).map((ip) => <code key={ip}>{ip}</code>)}
                            {ips.split('、').length > 4 ? <span>+{ips.split('、').length - 4}</span> : null}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="interface-comment-cell">{comment || <span className="muted">—</span>}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={!writable || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(activeKind, entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${name}` : `删除 ${name}`}
                            tone="danger"
                            onClick={() => void removeEntry(activeKind, entry)}
                            disabled={!writable || loading}
                          >
                            <Trash2 size={15} />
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

      <Modal
        open={creating}
        title={isEnglish ? 'Add Interface' : createDef.addLabel}
        width={620}
        onClose={() => {
          if (saving) return
          setCreating(false)
          setCreateError('')
        }}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(false)}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button variant="primary" icon={<Plus size={15} />} onClick={submitCreate} disabled={!previewName}>
              {isEnglish ? 'Next' : '创建并配置'}
            </Button>
          </>
        }
      >
        <div className="interface-create-form">
          <Field
            label={createDef.valueLabel}
            hint={createDef.valueHint}
            required
            error={createError || undefined}
          >
            <div className="interface-number-row">
              <TextInput
                type="number"
                inputMode="numeric"
                min={createDef.valueMin}
                max={createDef.valueMax}
                value={createNumber}
                autoFocus
                onChange={(event) => {
                  setCreateNumber(event.target.value.replace(/[^\d]/g, ''))
                  setCreateError('')
                }}
              />
              <div className="interface-name-preview">
                <span>{isEnglish ? 'Generated name' : '将生成的接口名'}</span>
                <strong>{previewName || '—'}</strong>
              </div>
            </div>
          </Field>

          {createDef.supportsMode ? (
            <Field label={isEnglish ? 'Interface mode' : '接口模式'} hint={isEnglish ? 'Choose the interface role; Layer3 is the usual routed interface.' : '选择接口用途；Layer3 是最常用的路由接口模式。'}>
              <div className="interface-mode-grid" role="radiogroup" aria-label={isEnglish ? 'Interface mode' : '接口模式'}>
                {MODE_OPTIONS.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    role="radio"
                    aria-checked={createMode === mode.id}
                    className={`interface-mode-option ${createMode === mode.id ? 'is-selected' : ''}`}
                    onClick={() => setCreateMode(mode.id)}
                  >
                    <span className="interface-mode-radio" aria-hidden="true" />
                    <span>
                      <strong>{isEnglish ? mode.labelEn : mode.label}</strong>
                      <small>{isEnglish ? mode.hintEn : mode.hint}</small>
                    </span>
                  </button>
                ))}
              </div>
            </Field>
          ) : (
            <Notice tone="info">
              {isEnglish
                ? 'The interface name is generated automatically. Configure IPv4 addresses, MTU and comment in the next step.'
                : '接口名称会自动生成；下一步可配置 IPv4 地址、MTU 与注释。'}
            </Notice>
          )}
        </div>
      </Modal>

      <Drawer
        open={editor !== null}
        title={editorTitle}
        eyebrow={editor ? `${editor.isNew ? (isEnglish ? 'New' : '新建') : (isEnglish ? 'Edit' : '编辑')} · ${editorDef ? kindTitle(editorDef) : ''}` : undefined}
        description={
          editor
            ? `${editorModeLabel} · ${isEnglish ? 'Changes are written to the candidate configuration after saving.' : '保存后写入候选配置，提交后生效。'}`
            : undefined
        }
        width={660}
        onClose={() => void requestCloseEditor()}
        footer={
          editor ? (
            <div className="interface-editor-footer">
              <Button variant="secondary" onClick={() => void requestCloseEditor()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || !writable}
                onClick={() => void saveEditor()}
              >
                {isEnglish ? 'Save' : '保存接口'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor && editorDef ? (
          <div className="interface-editor">
            {editorDef.supportsMode && editor.mode === 'aggregate' ? (
              <Notice tone="info">
                {isEnglish ? 'This interface is a member of an aggregate group:' : '该接口是聚合组成员，当前所属聚合组：'}
                <strong>{readElementText(editor.entry, 'aggregate-group')}</strong>
              </Notice>
            ) : null}
            {editorAllowsIps ? (
              <>
                <section className="interface-editor-section">
                  <div className="interface-editor-section-head">
                    <div>
                      <h3>{isEnglish ? 'IPv4 Addresses' : 'IPv4 地址'}</h3>
                      <p>
                        {isEnglish
                          ? 'Enter each address as IPv4/prefix (for example 192.168.1.1/24) or an existing address object name.'
                          : '按 IPv4/掩码填写（例如 192.168.1.1/24），也可填写已存在的地址对象名称。'}
                      </p>
                    </div>
                    <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addIpRow}>
                      {isEnglish ? 'Add Address' : '添加地址'}
                    </Button>
                  </div>
                  {editor.ipEntries.length === 0 ? (
                    <div className="interface-empty-note">
                      {isEnglish ? 'No IPv4 address yet. Add an address for routed traffic.' : '尚未配置 IPv4 地址。路由接口通常至少需要一个地址。'}
                    </div>
                  ) : (
                    <div className="interface-ip-editor">
                      {editor.ipEntries.map((item, index) => (
                        <div className="interface-ip-row" key={`${index}-${item.attributes.name ?? ''}`}>
                          <TextInput
                            value={item.attributes.name ?? ''}
                            placeholder={isEnglish ? 'for example 192.168.1.1/24' : '例如 192.168.1.1/24'}
                            spellCheck={false}
                            autoComplete="off"
                            onChange={(event) => updateIpRow(index, event.target.value)}
                          />
                          <IconButton
                            label={isEnglish ? 'Remove address' : '移除地址'}
                            tone="danger"
                            onClick={() => removeIpRow(index)}
                          >
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="interface-editor-section">
                  <div className="interface-editor-section-head">
                    <div>
                      <h3>{isEnglish ? 'General' : '基本设置'}</h3>
                    </div>
                  </div>
                  <div className="interface-editor-grid">
                    <Field
                      label="MTU"
                      hint={isEnglish ? 'Optional. Range 576–9216; leave empty to use the platform default.' : '可选，范围 576–9216；留空使用平台默认值。'}
                    >
                      <TextInput
                        type="number"
                        inputMode="numeric"
                        min={576}
                        max={9216}
                        value={editor.mtu}
                        placeholder="1500"
                        onChange={(event) => updateEditor({ mtu: event.target.value.replace(/[^\d]/g, '') })}
                      />
                    </Field>
                    <Field label={isEnglish ? 'Comment' : '注释'} hint={isEnglish ? 'Optional description for this interface.' : '可选，用于说明接口用途。'}>
                      <TextInput
                        value={editor.comment}
                        maxLength={1024}
                        placeholder={isEnglish ? 'Optional description' : '可选说明'}
                        onChange={(event) => updateEditor({ comment: event.target.value })}
                      />
                    </Field>
                  </div>
                </section>
              </>
            ) : (
              <>
                {editorDef.supportsMode ? (
                  <Notice tone="info">
                    {isEnglish
                      ? `The interface mode is ${MODE_LABELS[editor.mode] ?? editor.mode}. IPv4/MTU are only available for Layer3 interfaces on this page.`
                      : `当前接口模式为 ${MODE_LABELS[editor.mode] ?? editor.mode}。此页面中的 IPv4 地址与 MTU 仅适用于 Layer3 路由接口；二层单元、虚拟线等高级项将在后续版本补充。`}
                  </Notice>
                ) : null}
                <section className="interface-editor-section">
                  <div className="interface-editor-section-head">
                    <div>
                      <h3>{isEnglish ? 'General' : '基本设置'}</h3>
                    </div>
                  </div>
                  <div className="interface-editor-grid">
                    <Field label={isEnglish ? 'Comment' : '注释'} hint={isEnglish ? 'Optional description for this interface.' : '可选，用于说明接口用途。'}>
                      <TextInput
                        value={editor.comment}
                        maxLength={1024}
                        placeholder={isEnglish ? 'Optional description' : '可选说明'}
                        onChange={(event) => updateEditor({ comment: event.target.value })}
                      />
                    </Field>
                  </div>
                </section>
              </>
            )}
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="interface-editor-note">
              {isEnglish ? 'Interface name is generated automatically and cannot be edited here.' : '接口名称按类型与槽位自动生成，本页无需手动填写。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}

