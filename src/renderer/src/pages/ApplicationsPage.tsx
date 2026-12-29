import type { FormEvent, JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AppWindow,
  Copy,
  FileDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  Tags,
  Trash2
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  buildXPath,
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Checkbox,
  DatalistInput,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Modal,
  MultiSelect,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './ApplicationsPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const PAGE_ID = 'objects/applications'
const PREDEFINED_APPLICATION_BASE = '/config/predefined/application'
const PREDEFINED_APPLICATION_STEPS: PathStep[] = [
  { key: 'predefined' },
  { key: 'application' }
]
const APP_NAME_MAX = 63
const AUX_NAME_MAX = 31

const APP_CATEGORIES = [
  'business-systems',
  'collaboration',
  'general-internet',
  'media',
  'networking',
  'saas',
  'unknown'
]
const APP_TECHNOLOGIES = ['client-server', 'browser-based', 'peer-to-peer', 'network-protocol']
const SUBCATEGORIES = [
  'artificial-intelligence',
  'audio-streaming',
  'auth-service',
  'collaboration-productivity',
  'content-management',
  'customer-service',
  'data-privacy',
  'database',
  'design',
  'email',
  'encrypted-tunnel',
  'erp-crm',
  'file-sharing',
  'gaming',
  'general-business',
  'hr',
  'ics-protocols',
  'infrastructure',
  'instant-messaging',
  'internet-conferencing',
  'internet-utility',
  'ip-protocol',
  'it-infrastructure',
  'it-management',
  'management',
  'marketing',
  'medical',
  'office-programs',
  'photo-video',
  'proxy',
  'remote-access',
  'routing',
  'security',
  'social-business',
  'social-networking',
  'software-development',
  'software-update',
  'storage-backup',
  'voip-video',
  'web-posting'
]
const RISK_OPTIONS = ['1', '2', '3', '4', '5']
const APP_BOOL_FIELDS = [
  ['able-to-transfer-file', 'Capable of File Transfer', '可传输文件'],
  ['has-known-vulnerability', 'Has Known Vulnerabilities', '存在已知漏洞'],
  ['pervasive-use', 'Pervasive', '普遍使用'],
  ['consume-big-bandwidth', 'Excessive Bandwidth Use', '消耗大量带宽'],
  ['used-by-malware', 'Used by Malware', '被恶意软件使用'],
  ['prone-to-misuse', 'Prone to Misuse', '易被滥用'],
  ['tunnel-applications', 'Tunnels Other Applications', '隧道传输其他应用'],
  ['evasive-behavior', 'Evasive', '规避行为'],
  ['no-appid-caching', 'Continue scanning for other Applications', '继续扫描其他应用程序']
] as const
const APP_SCAN_FIELDS = [
  ['file-type-ident', 'File Types', '文件类型'],
  ['virus-ident', 'Viruses', '病毒'],
  ['data-ident', 'Data Patterns', '数据模式']
] as const
const APP_TIMEOUT_FIELDS = [
  ['timeout', 'Timeout', '超时'],
  ['tcp-timeout', 'TCP Timeout', 'TCP 超时'],
  ['udp-timeout', 'UDP Timeout', 'UDP 超时'],
  ['tcp-half-closed-timeout', 'TCP Half Closed', 'TCP 半关闭'],
  ['tcp-time-wait-timeout', 'TCP Time Wait', 'TCP Time Wait']
] as const

const FALLBACK_SCOPES = [
  { label: 'Applications', labelZh: '应用程序', schema: 'devices.entry.vsys.entry.application' },
  { label: 'Application Tags', labelZh: '应用程序标签', schema: 'devices.entry.vsys.entry.application-tag' },
  {
    label: 'Predefined Application Overrides',
    labelZh: '预定义应用程序覆盖',
    schema: 'shared.override.application'
  },
  {
    label: 'Application ALG Overrides',
    labelZh: '应用程序 ALG 覆盖',
    schema: 'shared.alg-override.application'
  }
]

type AuxKind = 'tags' | 'override' | 'alg'
type ScopeKind = 'applications' | AuxKind | null
type MainEditorTab = 'configuration' | 'advanced' | 'signatures'
type BoolKey = (typeof APP_BOOL_FIELDS)[number][0] | (typeof APP_SCAN_FIELDS)[number][0]
type TimeoutKey = (typeof APP_TIMEOUT_FIELDS)[number][0]

interface AppRow {
  key: string
  name: string
  entry: XmlElement
  builtIn: boolean
  category: string
  subcategory: string
  technology: string
  risk: string
  tags: string[]
  ports: string[]
}

interface AppEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  category: string
  subcategory: string
  technology: string
  parentApp: string
  risk: string
  tags: string[]
  ports: string[]
  ipProtocol: string
  booleans: Record<BoolKey, boolean>
  timeouts: Record<TimeoutKey, string>
  entry: XmlElement | null
}

interface AuxRow {
  name: string
  entry: XmlElement | null
  tags: string[]
  removeInherited: boolean
  risk: string
  timeout: string
  tcpTimeout: string
  udpTimeout: string
  tcpHalfClosedTimeout: string
  tcpTimeWaitTimeout: string
  noAppidCaching: boolean
  algDisabled: boolean
}

interface AuxEditor extends AuxRow {
  isNew: boolean
  originalName: string
}

/* ------------------------------------------------------------------ */
/* XML helpers – update known leaves in place and keep unknown nodes. */
/* ------------------------------------------------------------------ */

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() ?? ''
}

function readBool(parent: XmlElement | null | undefined, tag: string): boolean {
  return textOf(parent, tag) === 'yes'
}

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  const node = childOf(parent, tag)
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function hasContent(node: XmlElement): boolean {
  return (
    node.children.length > 0 ||
    node.text.trim().length > 0 ||
    Object.keys(node.attributes).length > 0
  )
}

function removeChildTag(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

/** Set a known leaf, updating the existing node in place so its attributes survive. */
function setLeaf(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  const matches = parent.children.filter((child) => child.tag === tag)
  const existing = matches[0]
  if (!trimmed) {
    if (!existing) return
    existing.text = ''
    // Preserve attributes / unknown children on the leaf when clearing it.
    if (existing.children.length === 0 && Object.keys(existing.attributes).length === 0) {
      parent.children = parent.children.filter((child) => child.tag !== tag)
    } else {
      parent.children = parent.children.filter(
        (child) => child === existing || child.tag !== tag
      )
    }
    return
  }
  if (existing) {
    existing.text = trimmed
    // Drop duplicated known leaves while keeping the first instance.
    parent.children = parent.children.filter((child) => child === existing || child.tag !== tag)
    return
  }
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

function writeBool(parent: XmlElement, tag: string, value: boolean): void {
  if (value) setLeaf(parent, tag, 'yes')
  else removeChildTag(parent, tag)
}

/** Replace member children of a known container while preserving unknown children and attributes. */
function writeMembers(parent: XmlElement, tag: string, values: string[]): void {
  const unique = [...new Set(values.map((value) => value.trim()).filter(Boolean))]
  const matches = parent.children.filter((child) => child.tag === tag)
  const existing = matches[0] ?? null
  if (!existing && unique.length === 0) return
  const node = existing ?? emptyElement(tag)
  node.children = node.children.filter((child) => child.tag !== 'member')
  for (const value of unique) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  if (existing) {
    parent.children = parent.children.filter((child) => child === existing || child.tag !== tag)
  } else {
    parent.children.push(node)
  }
  if (!hasContent(node)) {
    parent.children = parent.children.filter((child) => child !== node)
  }
}

function readStandardPorts(entry: XmlElement): string[] {
  const def = childOf(entry, 'default')
  return readMembers(def ? childOf(def, 'port') : null, 'member')
}

/* ------------------------------------------------------------------ */
/* Application entry row / editor                                      */
/* ------------------------------------------------------------------ */

function readAppRow(entry: XmlElement, builtIn: boolean): AppRow {
  const name = entry.attributes.name ?? ''
  return {
    key: `${builtIn ? 'predefined' : 'custom'}:${name}`,
    name,
    entry,
    builtIn,
    category: textOf(entry, 'category'),
    subcategory: textOf(entry, 'subcategory'),
    technology: textOf(entry, 'technology'),
    risk: textOf(entry, 'risk'),
    tags: readMembers(entry, 'tag'),
    ports: readStandardPorts(entry)
  }
}

function readEditor(entry: XmlElement, isNew: boolean): AppEditor {
  const booleans = {} as Record<BoolKey, boolean>
  for (const [key] of APP_BOOL_FIELDS) booleans[key] = readBool(entry, key)
  for (const [key] of APP_SCAN_FIELDS) booleans[key] = readBool(entry, key)
  const timeouts = {} as Record<TimeoutKey, string>
  for (const [key] of APP_TIMEOUT_FIELDS) timeouts[key] = textOf(entry, key)
  const defaultNode = childOf(entry, 'default')
  return {
    isNew,
    originalName: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    description: textOf(entry, 'description'),
    category: textOf(entry, 'category'),
    subcategory: textOf(entry, 'subcategory'),
    technology: textOf(entry, 'technology'),
    parentApp: textOf(entry, 'parent-app'),
    risk: textOf(entry, 'risk') || '1',
    tags: readMembers(entry, 'tag'),
    ports: readStandardPorts(entry),
    ipProtocol: textOf(defaultNode, 'ident-by-ip-protocol'),
    booleans,
    timeouts,
    entry: cloneElement(entry)
  }
}

function emptyEditor(): AppEditor {
  const booleans = {} as Record<BoolKey, boolean>
  for (const [key] of APP_BOOL_FIELDS) booleans[key] = false
  for (const [key] of APP_SCAN_FIELDS) booleans[key] = false
  const timeouts = {} as Record<TimeoutKey, string>
  for (const [key] of APP_TIMEOUT_FIELDS) timeouts[key] = ''
  return {
    isNew: true,
    originalName: '',
    name: '',
    description: '',
    category: '',
    subcategory: '',
    technology: '',
    parentApp: '',
    risk: '1',
    tags: [],
    ports: [],
    ipProtocol: '',
    booleans,
    timeouts,
    entry: null
  }
}

function applyEditor(editor: AppEditor): XmlElement {
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'description', editor.description)
  setLeaf(entry, 'category', editor.category)
  setLeaf(entry, 'subcategory', editor.subcategory)
  setLeaf(entry, 'technology', editor.technology)
  setLeaf(entry, 'parent-app', editor.parentApp)
  setLeaf(entry, 'risk', editor.risk)
  writeMembers(entry, 'tag', editor.tags)
  for (const [key] of APP_BOOL_FIELDS) writeBool(entry, key, Boolean(editor.booleans[key]))
  for (const [key] of APP_SCAN_FIELDS) writeBool(entry, key, Boolean(editor.booleans[key]))
  for (const [key] of APP_TIMEOUT_FIELDS) setLeaf(entry, key, editor.timeouts[key])
  // Update only the editable Default branches in place; ICMP/ICMPv6 type defaults,
  // unknown branches and application signatures are preserved untouched.
  const existingDefault = childOf(entry, 'default')
  const defaultNode = existingDefault ?? emptyElement('default')
  writeMembers(defaultNode, 'port', editor.ports)
  setLeaf(defaultNode, 'ident-by-ip-protocol', editor.ipProtocol)
  if (!existingDefault && hasContent(defaultNode)) entry.children.push(defaultNode)
  if (existingDefault && !hasContent(existingDefault)) removeChildTag(entry, 'default')
  return entry
}

/* ------------------------------------------------------------------ */
/* Auxiliary scopes: application tags / overrides / ALG overrides      */
/* ------------------------------------------------------------------ */

function auxKindForSchema(schema: string): AuxKind | null {
  if (schema === 'devices.entry.vsys.entry.application-tag') return 'tags'
  if (schema === 'shared.override.application') return 'override'
  if (schema === 'shared.alg-override.application') return 'alg'
  return null
}

function readAuxRow(entry: XmlElement): AuxRow {
  const tagMembers = readMembers(entry, 'tag')
  return {
    name: entry.attributes.name ?? '',
    entry,
    tags: tagMembers.filter((tag) => tag !== 'empty'),
    removeInherited: tagMembers.includes('empty'),
    risk: textOf(entry, 'risk'),
    timeout: textOf(entry, 'timeout'),
    tcpTimeout: textOf(entry, 'tcp-timeout'),
    udpTimeout: textOf(entry, 'udp-timeout'),
    tcpHalfClosedTimeout: textOf(entry, 'tcp-half-closed-timeout'),
    tcpTimeWaitTimeout: textOf(entry, 'tcp-time-wait-timeout'),
    noAppidCaching: readBool(entry, 'no-appid-caching'),
    algDisabled: readBool(entry, 'alg-disabled')
  }
}

function emptyAuxEditor(): AuxEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    entry: null,
    tags: [],
    removeInherited: false,
    risk: '',
    timeout: '',
    tcpTimeout: '',
    udpTimeout: '',
    tcpHalfClosedTimeout: '',
    tcpTimeWaitTimeout: '',
    noAppidCaching: false,
    algDisabled: false
  }
}

function applyAuxEditor(editor: AuxEditor, kind: AuxKind): XmlElement {
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  if (kind === 'tags') {
    // "Remove inherited" is represented by the WebUI "empty" sentinel member.
    const values = editor.tags.map((tag) => tag.trim()).filter((tag) => Boolean(tag) && tag !== 'empty')
    if (editor.removeInherited) values.push('empty')
    writeMembers(entry, 'tag', values)
  } else if (kind === 'override') {
    setLeaf(entry, 'risk', editor.risk)
    setLeaf(entry, 'timeout', editor.timeout)
    setLeaf(entry, 'tcp-timeout', editor.tcpTimeout)
    setLeaf(entry, 'udp-timeout', editor.udpTimeout)
    setLeaf(entry, 'tcp-half-closed-timeout', editor.tcpHalfClosedTimeout)
    setLeaf(entry, 'tcp-time-wait-timeout', editor.tcpTimeWaitTimeout)
    writeBool(entry, 'no-appid-caching', editor.noAppidCaching)
  } else {
    writeBool(entry, 'alg-disabled', editor.algDisabled)
  }
  return entry
}

function auxSingular(kind: AuxKind, isEnglish: boolean): string {
  if (kind === 'tags') return isEnglish ? 'Application Tag' : '应用程序标签'
  if (kind === 'override') return isEnglish ? 'Predefined Application Override' : '预定义应用程序覆盖'
  return isEnglish ? 'Application ALG Override' : '应用程序 ALG 覆盖'
}

function auxDisplayLabel(kind: AuxKind, isEnglish: boolean): string {
  if (kind === 'tags') return isEnglish ? 'Application Tags' : '应用程序标签'
  if (kind === 'override') {
    return isEnglish ? 'Predefined Application Overrides' : '预定义应用程序覆盖'
  }
  return isEnglish ? 'Application ALG Overrides' : '应用程序 ALG 覆盖'
}

function auxIconFor(kind: AuxKind, size = 15): JSX.Element {
  if (kind === 'tags') return <Tags size={size} />
  if (kind === 'override') return <ShieldAlert size={size} />
  return <Settings2 size={size} />
}

function auxSearchText(kind: AuxKind, row: AuxRow): string {
  if (kind === 'tags') {
    return [row.name, ...row.tags, row.removeInherited ? 'yes' : 'no'].join(' ')
  }
  if (kind === 'override') {
    return [
      row.name,
      row.risk,
      row.timeout,
      row.tcpTimeout,
      row.udpTimeout,
      row.tcpHalfClosedTimeout,
      row.tcpTimeWaitTimeout,
      row.noAppidCaching ? 'yes' : 'no'
    ].join(' ')
  }
  return [row.name, row.algDisabled ? 'yes' : 'no'].join(' ')
}

function validateNumber(
  value: string,
  min: number,
  max: number,
  label: string,
  isEnglish: boolean
): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  if (!/^\d+$/.test(trimmed)) {
    return isEnglish ? `${label} must be a whole number.` : `${label}必须为整数。`
  }
  const numeric = Number(trimmed)
  if (numeric < min || numeric > max) {
    return isEnglish
      ? `${label} must be between ${min} and ${max}.`
      : `${label} 必须在 ${min} 到 ${max} 之间。`
  }
  return null
}

function chipList(values: string[], maxVisible = 2): JSX.Element {
  return (
    <div className="chips">
      {values.slice(0, maxVisible).map((value) => (
        <span className="mini-chip" key={value}>
          {value}
        </span>
      ))}
      {values.length > maxVisible ? (
        <span className="more-count">+{values.length - maxVisible}</span>
      ) : null}
    </div>
  )
}

function downloadCsv(filename: string, header: string[], rows: string[][]): void {
  const esc = (value: string): string => `"${String(value).replace(/"/g, '""')}"`
  const lines = rows.map((row) => row.map(esc).join(','))
  const blob = new Blob([[header.map(esc).join(','), ...lines].join('\r\n')], {
    type: 'text/csv;charset=utf-8'
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

/* ------------------------------------------------------------------ */
/* Main applications panel                                             */
/* ------------------------------------------------------------------ */

interface ApplicationsListPanelProps {
  entries: XmlElement[]
  predefinedEntries: XmlElement[]
  loading: boolean
  error: string
  reload: () => void
  tagOptions: string[]
  applicationNames: string[]
  vsysName: string
}

function ApplicationsListPanel({
  entries,
  predefinedEntries,
  loading,
  error,
  reload,
  tagOptions,
  applicationNames,
  vsysName
}: ApplicationsListPanelProps): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/application`

  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<AppEditor | null>(null)
  const [editorTab, setEditorTab] = useState<MainEditorTab>('configuration')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const allNames = useMemo(
    () => [
      ...predefinedEntries.map((entry) => entry.attributes.name ?? ''),
      ...entries.map((entry) => entry.attributes.name ?? '')
    ].filter(Boolean),
    [entries, predefinedEntries]
  )

  const rows = useMemo<AppRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [
      ...entries.map((entry) => readAppRow(entry, false)),
      ...predefinedEntries.map((entry) => readAppRow(entry, true))
    ]
      .sort(
        (left, right) =>
          Number(left.builtIn) - Number(right.builtIn) ||
          left.name.localeCompare(right.name, undefined, { numeric: true })
      )
      .filter(
        (row) =>
          !needle ||
          [
            row.name,
            row.category,
            row.subcategory,
            row.technology,
            row.risk,
            row.tags.join(' '),
            row.ports.join(' '),
            row.builtIn ? 'predefined built-in 内置' : 'custom 自定义'
          ]
            .join(' ')
            .toLowerCase()
            .includes(needle)
      )
  }, [entries, predefinedEntries, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor(emptyEditor())
    setEditorTab('configuration')
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: AppRow): void => {
    setEditor(readEditor(row.entry, false))
    setEditorTab('configuration')
    setDirty(false)
    setFormError('')
  }

  const openRow = (row: AppRow): void => {
    if (row.builtIn) {
      notify(
        isEnglish
          ? 'Predefined applications are read-only here. Clone one to create an editable copy, or use the override tabs.'
          : '预定义应用程序在此为只读。请克隆以创建可编辑副本，或使用覆盖页签。',
        'info'
      )
      return
    }
    openEdit(row)
  }

  const openClone = (row: AppRow): void => {
    if (offline) return
    const next = readEditor(row.entry, true)
    next.name = uniqueCopyName(row.name, allNames, APP_NAME_MAX)
    next.originalName = ''
    setEditor(next)
    setEditorTab('configuration')
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<AppEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateBool = (key: BoolKey, value: boolean): void => {
    setEditor((current) =>
      current ? { ...current, booleans: { ...current.booleans, [key]: value } } : current
    )
    setDirty(true)
    setFormError('')
  }

  const updateTimeout = (key: TimeoutKey, value: string): void => {
    setEditor((current) =>
      current ? { ...current, timeouts: { ...current.timeouts, [key]: value } } : current
    )
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this application will be lost.'
          : '当前应用程序的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const validate = (draft: AppEditor): string | null => {
    const name = draft.name.trim()
    if (!name) return isEnglish ? 'Enter an application name.' : '请输入应用程序名称。'
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      return isEnglish
        ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.'
        : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
    }
    if (
      draft.isNew &&
      allNames.some((existing) => existing.toLowerCase() === name.toLowerCase())
    ) {
      return isEnglish ? 'An application with this name already exists.' : '已存在同名应用程序。'
    }
    if (!draft.category.trim()) return isEnglish ? 'Category is required.' : '类别为必填项。'
    if (!draft.subcategory.trim()) {
      return isEnglish ? 'Subcategory is required.' : '子类别为必填项。'
    }
    if (!draft.technology.trim()) return isEnglish ? 'Technology is required.' : '技术为必填项。'
    if (!draft.risk.trim()) return isEnglish ? 'Risk is required.' : '风险为必填项。'
    return null
  }

  const save = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault()
    if (!editor || saving || offline) return
    const problem = validate(editor)
    if (problem) {
      setFormError(problem)
      return
    }
    const name = editor.name.trim()
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${xpathName(editor.originalName)}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Application “${name}” created (not yet committed).`
            : `已创建应用程序“${name}”（尚未提交）。`
          : isEnglish
            ? `Application “${name}” saved (not yet committed).`
            : `已保存应用程序“${name}”（尚未提交）。`,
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

  const removeRow = async (row: AppRow): Promise<void> => {
    if (offline) return
    if (row.builtIn) {
      notify(
        isEnglish
          ? 'Predefined applications cannot be deleted here. Clone one to create an editable application.'
          : '预定义应用程序不能在此删除，请克隆后创建可编辑应用程序。',
        'error'
      )
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Delete Application' : '删除应用程序',
      message: isEnglish
        ? `Delete application “${row.name}”?`
        : `确定删除应用程序“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${xpathName(row.name)}']`
        })
      )
      notify(
        isEnglish
          ? `Application “${row.name}” deleted (not yet committed).`
          : `已删除应用程序“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    downloadCsv(
      'applications.csv',
      ['Name', 'Category', 'Subcategory', 'Technology', 'Risk', 'Tags', 'Standard Ports'],
      rows.map((row) => [
        row.name,
        row.category,
        row.subcategory,
        row.technology,
        row.risk,
        row.tags.join('; '),
        row.ports.join('; ')
      ])
    )
  }

  const columns: Array<{
    key: string
    label: string
    width: number
    render: (row: AppRow) => ReactNode
  }> = [
    {
      key: 'name',
      label: isEnglish ? 'Name' : '名称',
      width: 190,
      render: (row) => (
        <div className="applications-name-cell">
          <span className="applications-name-icon" aria-hidden="true">
            <AppWindow size={15} />
          </span>
          <button
            type="button"
            className="link-cell"
            title={row.name}
            onClick={() => openRow(row)}
            disabled={loading}
          >
            {row.name}
          </button>
          {row.builtIn ? (
            <Badge tone="neutral">{isEnglish ? 'Built-in' : '内置'}</Badge>
          ) : null}
        </div>
      )
    },
    {
      key: 'category',
      label: isEnglish ? 'Category' : '类别',
      width: 150,
      render: (row) =>
        row.category || <span className="muted">—</span>
    },
    {
      key: 'subcategory',
      label: isEnglish ? 'Subcategory' : '子类别',
      width: 170,
      render: (row) =>
        row.subcategory || <span className="muted">—</span>
    },
    {
      key: 'technology',
      label: isEnglish ? 'Technology' : '技术',
      width: 130,
      render: (row) =>
        row.technology || <span className="muted">—</span>
    },
    {
      key: 'risk',
      label: isEnglish ? 'Risk' : '风险',
      width: 70,
      render: (row) => row.risk || <span className="muted">—</span>
    },
    {
      key: 'tags',
      label: isEnglish ? 'Tags' : '标记',
      width: 150,
      render: (row) =>
        row.tags.length > 0 ? chipList(row.tags) : <span className="muted">—</span>
    },
    {
      key: 'ports',
      label: isEnglish ? 'Standard Ports' : '标准端口',
      width: 170,
      render: (row) =>
        row.ports.length > 0 ? chipList(row.ports) : <span className="muted">—</span>
    }
  ]

  const signatures = useMemo(
    () =>
      editor?.entry
        ? (childOf(editor.entry, 'signature')?.children ?? []).filter((child) => child.tag === 'entry')
        : [],
    [editor]
  )
  const loadingState = loading && entries.length === 0 && predefinedEntries.length === 0 && !error
  const editorTabs: Array<{ key: MainEditorTab; label: string }> = [
    { key: 'configuration', label: isEnglish ? 'Configuration' : '配置' },
    { key: 'advanced', label: isEnglish ? 'Advanced' : '高级' },
    { key: 'signatures', label: isEnglish ? 'Signatures' : '签名' }
  ]

  return (
    <div className="applications-main-panel">
      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}
      {predefinedEntries.length > 0 ? (
        <Notice tone="info">
          {isEnglish
            ? 'Built-in applications are read-only. Clone one to create an editable copy, or tune it in the override tabs.'
            : '内置应用程序为只读。可克隆后创建可编辑副本，或在覆盖页签中调整。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load applications: ' : '应用程序读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link applications-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar applications-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search name, category, risk, tags, ports...'
                : '搜索名称、类别、风险、标记或端口...'
            }
          />
          <div className="toolbar-meta applications-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${total} total` : `共 ${total} 条`}</span>
            )}
            <Button
              variant="ghost"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add Application' : '新建应用程序'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <AppWindow size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching applications'
                  : '没有匹配的应用程序'
                : isEnglish
                  ? 'No applications yet'
                  : '还没有应用程序'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a custom application, or use the override tabs to tune predefined applications.'
                  : '创建自定义应用程序，或在覆盖页签中调整预定义应用程序。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear Search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add Application' : '新建应用程序'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table applications-table">
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th key={column.key} style={{ width: column.width }}>
                        {column.label}
                      </th>
                    ))}
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
                      {columns.map((column) => (
                        <td key={column.key}>{column.render(row)}</td>
                      ))}
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                            onClick={() => openClone(row)}
                            disabled={offline || loading}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={
                              row.builtIn
                                ? isEnglish
                                  ? 'Predefined applications are read-only; clone to edit'
                                  : '预定义应用程序为只读，请克隆后编辑'
                                : isEnglish
                                  ? `Edit ${row.name}`
                                  : `编辑 ${row.name}`
                            }
                            onClick={() => openRow(row)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={
                              row.builtIn
                                ? isEnglish
                                  ? 'Predefined applications cannot be deleted here'
                                  : '预定义应用程序不能在此删除'
                                : isEnglish
                                  ? `Delete ${row.name}`
                                  : `删除 ${row.name}`
                            }
                            tone="danger"
                            onClick={() => void removeRow(row)}
                            disabled={offline || loading}
                          >
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add Application'
                : '添加应用程序'
              : isEnglish
                ? `Edit Application “${editor.name}”`
                : `编辑应用程序“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={880}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="applications-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="applications-editor-form"
                loading={saving}
                disabled={saving || offline}
              >
                {isEnglish ? 'Save Application' : '保存应用程序'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <form
            id="applications-editor-form"
            className="applications-editor"
            onSubmit={(event) => void save(event)}
          >
            <div
              className="applications-editor-tabs"
              role="tablist"
              aria-label={isEnglish ? 'Application editor tabs' : '应用程序编辑器页签'}
            >
              {editorTabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={editorTab === item.key}
                  className={`applications-editor-tab ${editorTab === item.key ? 'is-active' : ''}`}
                  onClick={() => setEditorTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}

            {editorTab === 'configuration' ? (
              <>
                <section className="applications-section">
                  <div className="applications-section-head">
                    <h3>{isEnglish ? 'General' : '常规'}</h3>
                  </div>
                  <div className="applications-section-body form-stack">
                    <Field
                      label={isEnglish ? 'Name' : '名称'}
                      required
                      hint={
                        isEnglish
                          ? 'Up to 63 letters, numbers, dots, underscores or hyphens. The name cannot be changed after creation.'
                          : '最多 63 个字符，仅支持字母、数字、点、下划线和短横线。创建后名称不可修改。'
                      }
                      htmlFor="applications-name"
                    >
                      <TextInput
                        id="applications-name"
                        value={editor.name}
                        disabled={!editor.isNew || saving}
                        maxLength={APP_NAME_MAX}
                        spellCheck={false}
                        autoComplete="off"
                        placeholder={isEnglish ? 'e.g. my-custom-app' : '例如 my-custom-app'}
                        onChange={(event) => updateEditor({ name: event.target.value })}
                      />
                    </Field>
                    <Field label={isEnglish ? 'Location' : '位置'} htmlFor="applications-location">
                      <TextInput id="applications-location" value={vsysName} disabled />
                    </Field>
                    <Field
                      label={isEnglish ? 'Description' : '描述'}
                      htmlFor="applications-description"
                    >
                      <Textarea
                        id="applications-description"
                        value={editor.description}
                        rows={2}
                        maxLength={1024}
                        spellCheck={false}
                        disabled={saving}
                        onChange={(event) =>
                          updateEditor({ description: event.target.value })
                        }
                      />
                    </Field>
                  </div>
                </section>

                <section className="applications-section">
                  <div className="applications-section-head">
                    <h3>{isEnglish ? 'Properties' : '属性'}</h3>
                  </div>
                  <div className="applications-section-body form-stack">
                    <Field label={isEnglish ? 'Category' : '类别'} required htmlFor="applications-category">
                      <DatalistInput
                        id="applications-category"
                        listId="applications-category-list"
                        options={APP_CATEGORIES}
                        value={editor.category}
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(event) => updateEditor({ category: event.target.value })}
                      />
                    </Field>
                    <Field
                      label={isEnglish ? 'Subcategory' : '子类别'}
                      required
                      htmlFor="applications-subcategory"
                    >
                      <DatalistInput
                        id="applications-subcategory"
                        listId="applications-subcategory-list"
                        options={SUBCATEGORIES}
                        value={editor.subcategory}
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(event) => updateEditor({ subcategory: event.target.value })}
                      />
                    </Field>
                    <Field
                      label={isEnglish ? 'Technology' : '技术'}
                      required
                      htmlFor="applications-technology"
                    >
                      <DatalistInput
                        id="applications-technology"
                        listId="applications-technology-list"
                        options={APP_TECHNOLOGIES}
                        value={editor.technology}
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(event) => updateEditor({ technology: event.target.value })}
                      />
                    </Field>
                    <Field label={isEnglish ? 'Parent App' : '父应用程序'} htmlFor="applications-parent">
                      <DatalistInput
                        id="applications-parent"
                        listId="applications-parent-list"
                        options={applicationNames}
                        value={editor.parentApp}
                        spellCheck={false}
                        autoComplete="off"
                        placeholder={isEnglish ? 'None' : '无'}
                        onChange={(event) => updateEditor({ parentApp: event.target.value })}
                      />
                    </Field>
                    <Field label={isEnglish ? 'Risk' : '风险'} required htmlFor="applications-risk">
                      <SelectInput
                        id="applications-risk"
                        value={editor.risk}
                        onChange={(event) => updateEditor({ risk: event.target.value })}
                      >
                        {RISK_OPTIONS.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </SelectInput>
                    </Field>
                    <Field label={isEnglish ? 'Tags' : '标记'}>
                      <MultiSelect
                        value={editor.tags}
                        onChange={(tags) => updateEditor({ tags })}
                        options={tagOptions}
                        allowCustom
                        exclusiveAny={false}
                        disabled={saving}
                        placeholder={isEnglish ? 'Select or type tags...' : '选择或输入标记...'}
                      />
                    </Field>
                  </div>
                </section>

                <section className="applications-section">
                  <div className="applications-section-head">
                    <h3>{isEnglish ? 'Characteristics' : '特性'}</h3>
                  </div>
                  <div className="applications-section-body">
                    <div className="applications-check-grid">
                      {APP_BOOL_FIELDS.map(([key, en, zh]) => (
                        <Checkbox
                          key={key}
                          checked={editor.booleans[key]}
                          label={isEnglish ? en : zh}
                          onChange={(event) => updateBool(key, event.target.checked)}
                        />
                      ))}
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {editorTab === 'advanced' ? (
              <>
                <section className="applications-section">
                  <div className="applications-section-head">
                    <div>
                      <h3>{isEnglish ? 'Defaults' : '默认值'}</h3>
                      <p>
                        {isEnglish
                          ? 'Default ports and IP protocol used to identify this application.'
                          : '用于识别此应用程序的默认端口与 IP 协议。'}
                      </p>
                    </div>
                  </div>
                  <div className="applications-section-body form-stack">
                    <Field label={isEnglish ? 'Port' : '端口'}>
                      <MultiSelect
                        value={editor.ports}
                        onChange={(ports) => updateEditor({ ports })}
                        options={[]}
                        allowCustom
                        exclusiveAny={false}
                        disabled={saving}
                        placeholder="tcp/443"
                        ariaLabel={isEnglish ? 'Standard ports' : '标准端口'}
                      />
                    </Field>
                    <Field
                      label={isEnglish ? 'IP Protocol' : 'IP 协议'}
                      htmlFor="applications-ip-protocol"
                    >
                      <TextInput
                        id="applications-ip-protocol"
                        value={editor.ipProtocol}
                        spellCheck={false}
                        autoComplete="off"
                        placeholder={
                          isEnglish ? 'Optional protocol list' : '可选协议列表'
                        }
                        onChange={(event) =>
                          updateEditor({ ipProtocol: event.target.value })
                        }
                      />
                    </Field>
                    <div className="applications-note">
                      {isEnglish
                        ? 'ICMP/ICMPv6 type defaults and application signatures are preserved by this editor.'
                        : 'ICMP/ICMPv6 默认值与应用签名由当前编辑器原样保留。'}
                    </div>
                  </div>
                </section>

                <section className="applications-section">
                  <div className="applications-section-head">
                    <h3>{isEnglish ? 'Timeouts' : '超时'}</h3>
                  </div>
                  <div className="applications-section-body form-stack">
                    {APP_TIMEOUT_FIELDS.map(([key, en, zh]) => (
                      <Field
                        key={key}
                        label={isEnglish ? en : zh}
                        htmlFor={`applications-${key}`}
                      >
                        <TextInput
                          id={`applications-${key}`}
                          value={editor.timeouts[key]}
                          inputMode="numeric"
                          placeholder="0"
                          spellCheck={false}
                          autoComplete="off"
                          onChange={(event) =>
                            updateTimeout(key, event.target.value.replace(/[^\d]/g, ''))
                          }
                        />
                      </Field>
                    ))}
                  </div>
                </section>

                <section className="applications-section">
                  <div className="applications-section-head">
                    <div>
                      <h3>
                        {isEnglish
                          ? 'Scanning (activated via Security Profiles)'
                          : '扫描（由安全配置文件激活）'}
                      </h3>
                      <p>
                        {isEnglish
                          ? 'Checked scan types are written as yes leaves.'
                          : '勾选的扫描类型会写入 yes 叶子。'}
                      </p>
                    </div>
                  </div>
                  <div className="applications-section-body">
                    <div className="applications-check-grid">
                      {APP_SCAN_FIELDS.map(([key, en, zh]) => (
                        <Checkbox
                          key={key}
                          checked={editor.booleans[key]}
                          label={isEnglish ? en : zh}
                          onChange={(event) => updateBool(key, event.target.checked)}
                        />
                      ))}
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {editorTab === 'signatures' ? (
              <section className="applications-section">
                <div className="applications-section-head">
                  <div>
                    <h3>{isEnglish ? 'Signatures' : '签名'}</h3>
                    <p>
                      {isEnglish
                        ? 'Signatures are preserved. Add/Delete and fine-grained signature conditions are not editable here.'
                        : '应用签名会原样保留；此处暂不支持新增、删除和细粒度条件编辑。'}
                    </p>
                  </div>
                </div>
                <div className="applications-section-body">
                  <div className="table-wrap">
                    <table className="data-table applications-signature-table">
                      <thead>
                        <tr>
                          <th>{isEnglish ? 'Signature Name' : '签名名称'}</th>
                          <th>{isEnglish ? 'Comment' : '备注'}</th>
                          <th>{isEnglish ? 'Scope' : '范围'}</th>
                          <th>{isEnglish ? 'Ordered Condition Match' : '顺序条件匹配'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {signatures.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="applications-signature-empty">
                              {isEnglish ? 'No signatures.' : '尚未配置签名。'}
                            </td>
                          </tr>
                        ) : (
                          signatures.map((signature) => (
                            <tr key={signature.attributes.name ?? ''}>
                              <td>{signature.attributes.name ?? '—'}</td>
                              <td>{textOf(signature, 'comment') || '—'}</td>
                              <td>{textOf(signature, 'scope') || '—'}</td>
                              <td>
                                {readBool(signature, 'order-free')
                                  ? isEnglish
                                    ? 'No'
                                    : '否'
                                  : isEnglish
                                    ? 'Yes'
                                    : '是'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            ) : null}
          </form>
        ) : null}
      </Drawer>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Auxiliary scope panel (tags / predefined overrides / ALG overrides) */
/* ------------------------------------------------------------------ */

interface ApplicationsAuxScopeProps {
  kind: AuxKind
  steps: PathStep[]
  knownApplicationNames: string[]
  tagOptions: string[]
  refreshNonce: number
}

function ApplicationsAuxScope({
  kind,
  steps,
  knownApplicationNames,
  tagOptions,
  refreshNonce
}: ApplicationsAuxScopeProps): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const baseXPath = useMemo(() => buildXPath(steps), [steps])
  const singular = auxSingular(kind, isEnglish)
  const displayLabel = auxDisplayLabel(kind, isEnglish)

  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<AuxEditor | null>(null)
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
        const response = await window.pa.executeRawApi({ action: 'get', xpath: baseXPath })
        if (cancelled) return
        if (!response.ok) {
          if (response.error.code === 'NOT_FOUND') setEntries([])
          else setError(response.error.message)
        } else {
          const node = parseConfigResponse(response.data.raw, steps)
          setEntries(
            (node?.children ?? []).filter(
              (child): child is XmlElement =>
                child.tag === 'entry' && Boolean(child.attributes.name)
            )
          )
        }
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
  }, [baseXPath, refreshNonce, reloadKey, steps])

  const rows = useMemo<AuxRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return entries
      .map(readAuxRow)
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
      .filter((row) => !needle || auxSearchText(kind, row).toLowerCase().includes(needle))
  }, [entries, kind, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const applicationNameSuggestions = useMemo(
    () =>
      [...new Set([...knownApplicationNames, ...entries.map((entry) => entry.attributes.name ?? '')].filter(Boolean))].sort(
        (left, right) => left.localeCompare(right, undefined, { numeric: true })
      ),
    [entries, knownApplicationNames]
  )

  const openCreate = (): void => {
    if (offline) return
    setEditor(emptyAuxEditor())
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: AuxRow): void => {
    setEditor({ ...row, isNew: false, originalName: row.name })
    setDirty(false)
    setFormError('')
  }

  const openClone = (row: AuxRow): void => {
    if (offline) return
    setEditor({
      ...row,
      isNew: true,
      originalName: '',
      name: uniqueCopyName(
        row.name,
        entries.map((entry) => entry.attributes.name ?? '').filter(Boolean),
        AUX_NAME_MAX
      )
    })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<AuxEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard changes?' : '放弃修改？',
        message: isEnglish
          ? `Unsaved ${singular.toLowerCase()} changes will be lost.`
          : `尚未保存的${singular}修改将丢失。`,
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const validate = (draft: AuxEditor): string | null => {
    const name = draft.name.trim()
    if (!name) return isEnglish ? 'Enter an application name.' : '请输入应用程序名称。'
    if (!/^[A-Za-z0-9._-]{1,31}$/.test(name)) {
      return isEnglish
        ? 'Application name may contain 1-31 letters, numbers, dots, underscores or hyphens.'
        : '应用程序名称须为 1–31 位字母、数字、点、下划线或短横线。'
    }
    if (
      draft.isNew &&
      entries.some(
        (entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase()
      )
    ) {
      return isEnglish
        ? 'An entry with this application name already exists.'
        : '该应用程序名称已存在。'
    }
    if (kind === 'tags') {
      if (draft.tags.length > 64) {
        return isEnglish ? 'Select at most 64 tags.' : '最多选择 64 个标签。'
      }
      if (draft.tags.some((tag) => tag.trim().length > 127)) {
        return isEnglish
          ? 'Each tag must be at most 127 characters.'
          : '每个标签最多 127 个字符。'
      }
    }
    if (kind === 'override') {
      const checks: Array<{ value: string; min: number; max: number; label: string }> = [
        {
          value: draft.timeout,
          min: 0,
          max: 604800,
          label: isEnglish ? 'Timeout' : '超时'
        },
        {
          value: draft.tcpTimeout,
          min: 0,
          max: 604800,
          label: isEnglish ? 'TCP Timeout' : 'TCP 超时'
        },
        {
          value: draft.udpTimeout,
          min: 0,
          max: 604800,
          label: isEnglish ? 'UDP Timeout' : 'UDP 超时'
        },
        {
          value: draft.tcpHalfClosedTimeout,
          min: 1,
          max: 604800,
          label: isEnglish ? 'TCP Half Closed' : 'TCP 半关闭'
        },
        {
          value: draft.tcpTimeWaitTimeout,
          min: 1,
          max: 600,
          label: isEnglish ? 'TCP Time Wait' : 'TCP Time Wait'
        }
      ]
      for (const check of checks) {
        const problem = validateNumber(check.value, check.min, check.max, check.label, isEnglish)
        if (problem) return problem
      }
      if (draft.risk.trim() && !/^[1-5]$/.test(draft.risk.trim())) {
        return isEnglish ? 'Risk must be 1-5.' : '风险值必须为 1–5。'
      }
    }
    return null
  }

  const save = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault()
    if (!editor || saving || offline) return
    const problem = validate(editor)
    if (problem) {
      setFormError(problem)
      return
    }
    const name = editor.name.trim()
    setSaving(true)
    setFormError('')
    try {
      const entry = applyAuxEditor({ ...editor, name }, kind)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${xpathName(editor.originalName)}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        isEnglish
          ? `${singular} “${name}” ${editor.isNew ? 'created' : 'saved'} (not yet committed).`
          : `已${editor.isNew ? '创建' : '保存'}${singular}“${name}”（尚未提交）。`,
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

  const removeRow = async (row: AuxRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? `Delete ${displayLabel}` : `删除${displayLabel}`,
      message: isEnglish ? `Delete “${row.name}”?` : `确定删除“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${xpathName(row.name)}']`
        })
      )
      notify(
        isEnglish
          ? `${singular} “${row.name}” deleted (not yet committed).`
          : `已删除${singular}“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    if (kind === 'tags') {
      downloadCsv(
        'application-tags.csv',
        ['Application', 'Tags', 'Remove Inherited'],
        rows.map((row) => [row.name, row.tags.join('; '), row.removeInherited ? 'yes' : 'no'])
      )
    } else if (kind === 'override') {
      downloadCsv(
        'application-override.csv',
        [
          'Application',
          'Risk',
          'Timeout',
          'TCP Timeout',
          'UDP Timeout',
          'TCP Half Closed',
          'TCP Time Wait',
          'No App-ID Caching'
        ],
        rows.map((row) => [
          row.name,
          row.risk,
          row.timeout,
          row.tcpTimeout,
          row.udpTimeout,
          row.tcpHalfClosedTimeout,
          row.tcpTimeWaitTimeout,
          row.noAppidCaching ? 'yes' : 'no'
        ])
      )
    } else {
      downloadCsv(
        'application-alg.csv',
        ['Application', 'ALG Disabled'],
        rows.map((row) => [row.name, row.algDisabled ? 'yes' : 'no'])
      )
    }
  }

  const nameCell = (row: AuxRow): JSX.Element => (
    <div className="applications-name-cell">
      <span className="applications-name-icon" aria-hidden="true">
        {auxIconFor(kind)}
      </span>
      <button
        type="button"
        className="link-cell"
        title={row.name}
        onClick={() => openEdit(row)}
        disabled={loading}
      >
        {row.name}
      </button>
    </div>
  )

  const columns: Array<{
    key: string
    label: string
    width: number
    render: (row: AuxRow) => ReactNode
  }> =
    kind === 'tags'
      ? [
          {
            key: 'name',
            label: isEnglish ? 'Application' : '应用程序',
            width: 240,
            render: (row) => nameCell(row)
          },
          {
            key: 'tags',
            label: isEnglish ? 'Tags' : '标签',
            width: 460,
            render: (row) =>
              row.tags.length > 0 ? chipList(row.tags, 3) : <span className="muted">—</span>
          },
          {
            key: 'inherited',
            label: isEnglish ? 'Remove Inherited' : '移除继承',
            width: 140,
            render: (row) =>
              row.removeInherited ? (isEnglish ? 'Yes' : '是') : isEnglish ? 'No' : '否'
          }
        ]
      : kind === 'override'
        ? [
            {
              key: 'name',
              label: isEnglish ? 'Application' : '应用程序',
              width: 230,
              render: (row) => nameCell(row)
            },
            {
              key: 'risk',
              label: isEnglish ? 'Risk' : '风险',
              width: 70,
              render: (row) => row.risk || <span className="muted">—</span>
            },
            {
              key: 'timeout',
              label: isEnglish ? 'Timeout' : '超时',
              width: 90,
              render: (row) => row.timeout || <span className="muted">—</span>
            },
            {
              key: 'tcpTimeout',
              label: isEnglish ? 'TCP Timeout' : 'TCP 超时',
              width: 100,
              render: (row) => row.tcpTimeout || <span className="muted">—</span>
            },
            {
              key: 'udpTimeout',
              label: isEnglish ? 'UDP Timeout' : 'UDP 超时',
              width: 100,
              render: (row) => row.udpTimeout || <span className="muted">—</span>
            },
            {
              key: 'tcpHalf',
              label: isEnglish ? 'TCP Half Closed' : 'TCP 半关闭',
              width: 130,
              render: (row) => row.tcpHalfClosedTimeout || <span className="muted">—</span>
            },
            {
              key: 'tcpWait',
              label: isEnglish ? 'TCP Time Wait' : 'TCP Time Wait',
              width: 120,
              render: (row) => row.tcpTimeWaitTimeout || <span className="muted">—</span>
            },
            {
              key: 'caching',
              label: isEnglish ? 'No App-ID Caching' : '禁用 App-ID 缓存',
              width: 140,
              render: (row) =>
                row.noAppidCaching ? (isEnglish ? 'Yes' : '是') : isEnglish ? 'No' : '否'
            }
          ]
        : [
            {
              key: 'name',
              label: isEnglish ? 'Application' : '应用程序',
              width: 320,
              render: (row) => nameCell(row)
            },
            {
              key: 'alg',
              label: isEnglish ? 'Disable ALG' : '禁用 ALG',
              width: 160,
              render: (row) =>
                row.algDisabled ? (isEnglish ? 'Yes' : '是') : isEnglish ? 'No' : '否'
            }
          ]

  const loadingState = loading && entries.length === 0 && !error
  const placeholder = isEnglish
    ? kind === 'tags'
      ? 'Search application or tags...'
      : kind === 'override'
        ? 'Search application, risk, timeouts...'
        : 'Search application...'
    : kind === 'tags'
      ? '搜索应用程序或标签...'
      : kind === 'override'
        ? '搜索应用程序、风险或超时...'
        : '搜索应用程序...'
  const addLabel = isEnglish
    ? kind === 'tags'
      ? 'Add Application Tag'
      : kind === 'override'
        ? 'Add Predefined Override'
        : 'Add ALG Override'
    : kind === 'tags'
      ? '新建应用程序标签'
      : kind === 'override'
        ? '新建预定义覆盖'
        : '新建 ALG 覆盖'

  return (
    <div className="applications-aux-panel">
      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? `Failed to load ${displayLabel}: ` : `${displayLabel}读取失败：`}
            {error}
          </span>
          <button type="button" className="text-link applications-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar applications-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={placeholder} />
          <div className="toolbar-meta applications-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${total} total` : `共 ${total} 条`}</span>
            )}
            <Button
              variant="ghost"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {addLabel}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : auxIconFor(kind, 26)}
            title={
              query
                ? isEnglish
                  ? `No matching ${displayLabel.toLowerCase()}`
                  : `没有匹配的${displayLabel}`
                : isEnglish
                  ? `No ${displayLabel.toLowerCase()} yet`
                  : `还没有${displayLabel}`
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : kind === 'tags'
                  ? isEnglish
                    ? 'Assign tags to applications for use in filters and policies.'
                    : '为应用程序分配标签，供过滤器和策略使用。'
                  : kind === 'override'
                    ? isEnglish
                      ? 'Override timeouts, risk and App-ID caching for predefined applications.'
                      : '为预定义应用程序覆盖超时、风险与 App-ID 缓存设置。'
                    : isEnglish
                      ? 'Disable the ALG for applications that should not be inspected.'
                      : '为不需要进行 ALG 检查的应用程序禁用 ALG。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear Search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {addLabel}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table applications-aux-table">
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th key={column.key} style={{ width: column.width }}>
                        {column.label}
                      </th>
                    ))}
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.name}>
                      {columns.map((column) => (
                        <td key={column.key}>{column.render(row)}</td>
                      ))}
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                            onClick={() => openClone(row)}
                            disabled={offline || loading}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void removeRow(row)}
                            disabled={offline || loading}
                          >
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Modal
        open={editor !== null}
        title={
          editor
            ? isEnglish
              ? `${editor.isNew ? 'Add' : 'Edit'} ${singular}`
              : `${editor.isNew ? '添加' : '编辑'}${singular}`
            : ''
        }
        onClose={() => void requestClose()}
        width={720}
        footer={
          editor ? (
            <div className="applications-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="applications-aux-form"
                loading={saving}
                disabled={saving || offline}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <form
            id="applications-aux-form"
            className="applications-editor"
            onSubmit={(event) => void save(event)}
          >
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field
              label={isEnglish ? 'Application' : '应用程序'}
              required
              hint={
                isEnglish
                  ? 'Letters, numbers, ".", "_" and "-" are allowed; 1-31 characters.'
                  : '支持字母、数字、点、下划线和短横线；1–31 个字符。'
              }
              htmlFor={`applications-aux-${kind}-name`}
            >
              <DatalistInput
                id={`applications-aux-${kind}-name`}
                listId={`applications-aux-${kind}-name-list`}
                options={applicationNameSuggestions}
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={AUX_NAME_MAX}
                spellCheck={false}
                autoComplete="off"
                placeholder={isEnglish ? 'Application name' : '应用程序名称'}
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>

            {kind === 'tags' ? (
              <>
                <Field label={isEnglish ? 'Tags' : '标签'}>
                  <MultiSelect
                    value={editor.tags}
                    onChange={(tags) =>
                      updateEditor({ tags: tags.filter((tag) => tag !== 'empty') })
                    }
                    options={tagOptions}
                    allowCustom
                    exclusiveAny={false}
                    disabled={saving}
                    placeholder={isEnglish ? 'Select or type tags...' : '选择或输入标签...'}
                  />
                </Field>
                <div className="applications-note">
                  {isEnglish
                    ? 'Select tags for this application; type to add a new tag. "Remove inherited" stores the WebUI empty sentinel.'
                    : '为应用程序选择标签；可直接输入新标签。“移除继承”对应 WebUI 的 empty 特殊标记。'}
                </div>
                <Checkbox
                  checked={editor.removeInherited}
                  label={isEnglish ? 'Remove inherited tags' : '移除继承的标签'}
                  onChange={(event) =>
                    updateEditor({ removeInherited: event.target.checked })
                  }
                />
              </>
            ) : null}

            {kind === 'override' ? (
              <>
                <Field label={isEnglish ? 'Risk' : '风险'} htmlFor="applications-aux-override-risk">
                  <SelectInput
                    id="applications-aux-override-risk"
                    value={editor.risk}
                    onChange={(event) => updateEditor({ risk: event.target.value })}
                  >
                    <option value="">{isEnglish ? 'Default' : '默认'}</option>
                    {RISK_OPTIONS.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field
                  label={isEnglish ? 'Timeout (sec)' : '超时（秒）'}
                  htmlFor="applications-aux-override-timeout"
                >
                  <TextInput
                    id="applications-aux-override-timeout"
                    inputMode="numeric"
                    value={editor.timeout}
                    placeholder="0–604800"
                    onChange={(event) =>
                      updateEditor({ timeout: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
                <Field
                  label={isEnglish ? 'TCP Timeout (sec)' : 'TCP 超时（秒）'}
                  htmlFor="applications-aux-override-tcp-timeout"
                >
                  <TextInput
                    id="applications-aux-override-tcp-timeout"
                    inputMode="numeric"
                    value={editor.tcpTimeout}
                    placeholder="0–604800"
                    onChange={(event) =>
                      updateEditor({ tcpTimeout: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
                <Field
                  label={isEnglish ? 'UDP Timeout (sec)' : 'UDP 超时（秒）'}
                  htmlFor="applications-aux-override-udp-timeout"
                >
                  <TextInput
                    id="applications-aux-override-udp-timeout"
                    inputMode="numeric"
                    value={editor.udpTimeout}
                    placeholder="0–604800"
                    onChange={(event) =>
                      updateEditor({ udpTimeout: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
                <Field
                  label={
                    isEnglish ? 'TCP Half Closed Timeout (sec)' : 'TCP 半关闭超时（秒）'
                  }
                  htmlFor="applications-aux-override-tcp-half"
                >
                  <TextInput
                    id="applications-aux-override-tcp-half"
                    inputMode="numeric"
                    value={editor.tcpHalfClosedTimeout}
                    placeholder="1–604800"
                    onChange={(event) =>
                      updateEditor({
                        tcpHalfClosedTimeout: event.target.value.replace(/[^\d]/g, '')
                      })
                    }
                  />
                </Field>
                <Field
                  label={isEnglish ? 'TCP Time Wait Timeout (sec)' : 'TCP Time Wait 超时（秒）'}
                  htmlFor="applications-aux-override-tcp-wait"
                >
                  <TextInput
                    id="applications-aux-override-tcp-wait"
                    inputMode="numeric"
                    value={editor.tcpTimeWaitTimeout}
                    placeholder="1–600"
                    onChange={(event) =>
                      updateEditor({
                        tcpTimeWaitTimeout: event.target.value.replace(/[^\d]/g, '')
                      })
                    }
                  />
                </Field>
                <Checkbox
                  checked={editor.noAppidCaching}
                  label={
                    isEnglish
                      ? 'Continue scanning for other applications'
                      : '继续扫描其他应用程序'
                  }
                  onChange={(event) =>
                    updateEditor({ noAppidCaching: event.target.checked })
                  }
                />
              </>
            ) : null}

            {kind === 'alg' ? (
              <Checkbox
                checked={editor.algDisabled}
                label={isEnglish ? 'Disable ALG' : '禁用 ALG'}
                onChange={(event) => updateEditor({ algDisabled: event.target.checked })}
              />
            ) : null}
          </form>
        ) : null}
      </Modal>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export function ApplicationsPage(): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const page = useMemo(() => findWebUiPage(PAGE_ID), [])

  const [tab, setTab] = useState(0)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [predefinedEntries, setPredefinedEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [tagOptions, setTagOptions] = useState<string[]>([])

  const steps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'application' }
    ],
    [vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/application`
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  const refresh = useCallback((): void => setRefreshNonce((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    const readEntries = (raw: string, pathSteps: PathStep[]): XmlElement[] => {
      const node = parseConfigResponse(raw, pathSteps)
      return (node?.children ?? []).filter(
        (child): child is XmlElement =>
          child.tag === 'entry' && Boolean(child.attributes.name)
      )
    }
    void (async () => {
      try {
        const [response, predefinedResponse] = await Promise.all([
          window.pa.executeRawApi({ action: 'get', xpath: baseXPath }),
          window.pa
            .executeRawApi({ action: 'get', xpath: PREDEFINED_APPLICATION_BASE })
            .catch(() => null)
        ])
        if (cancelled) return
        if (!response.ok) {
          if (response.error.code === 'NOT_FOUND') setEntries([])
          else {
            setError(response.error.message)
            setEntries([])
          }
        } else {
          setEntries(readEntries(response.data.raw, steps))
        }
        // Predefined applications are read-only and optional; a device that does
        // not expose the collection simply shows no built-in rows.
        setPredefinedEntries(
          predefinedResponse && predefinedResponse.ok
            ? readEntries(predefinedResponse.data.raw, PREDEFINED_APPLICATION_STEPS)
            : []
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setEntries([])
          setPredefinedEntries([])
        } else {
          setError(messageOf(loadError))
          setEntries([])
          setPredefinedEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, refreshNonce, reloadKey, steps])

  useEffect(() => {
    let cancelled = false
    const loadNames = async (xpath: string, pathSteps: PathStep[]): Promise<string[]> => {
      try {
        const response = await window.pa.executeRawApi({ action: 'get', xpath })
        if (!response.ok) return []
        const node = parseConfigResponse(response.data.raw, pathSteps)
        return (node?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((child) => child.attributes.name ?? '')
      } catch {
        return []
      }
    }
    void (async () => {
      const [shared, local] = await Promise.all([
        loadNames('/config/shared/tag', [{ key: 'shared' }, { key: 'tag' }]),
        loadNames(`/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/tag`, [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: 'tag' }
        ])
      ])
      if (!cancelled) {
        setTagOptions(
          [...new Set([...shared, ...local])]
            .filter((name) => name !== 'empty')
            .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [refreshNonce, vsysName])

  const applicationNames = useMemo(
    () =>
      [
        ...new Set(
          [...predefinedEntries, ...entries]
            .map((entry) => entry.attributes.name ?? '')
            .filter(Boolean)
        )
      ].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })),
    [entries, predefinedEntries]
  )

  const scopeTabs = useMemo(() => {
    const scopes = page?.scopes && page.scopes.length > 0 ? page.scopes : FALLBACK_SCOPES
    return scopes.map((scope, index) => ({
      key: String(index),
      schema: scope.schema,
      label:
        index === 0
          ? isEnglish
            ? 'Applications'
            : '应用程序'
          : isEnglish
            ? scope.label
            : scope.labelZh || scope.label,
      kind: (index === 0 ? 'applications' : auxKindForSchema(scope.schema)) as ScopeKind,
      steps: index === 0 ? steps : schemaPathToSteps(scope.schema, vsysName)
    }))
  }, [isEnglish, page, steps, vsysName])

  const safeTab = Math.min(tab, Math.max(scopeTabs.length - 1, 0))
  const activeScope = scopeTabs[safeTab]

  return (
    <div className="page applications-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Applications' : '对象 > 应用程序'}
        title={isEnglish ? 'Applications' : '应用程序'}
        description={
          isEnglish
            ? 'Manage custom applications, review built-in applications, and configure tags and overrides.'
            : '管理自定义应用程序、查看内置应用程序，并配置标签与覆盖设置。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} />}
            onClick={refresh}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {scopeTabs.length > 1 ? (
        <div
          className="applications-tabs"
          role="tablist"
          aria-label={isEnglish ? 'Application sections' : '应用程序页签'}
        >
          {scopeTabs.map((scope, index) => (
            <button
              key={scope.key}
              type="button"
              role="tab"
              aria-selected={index === safeTab}
              className={`applications-tab ${index === safeTab ? 'is-active' : ''}`}
              onClick={() => setTab(index)}
            >
              {scope.label}
            </button>
          ))}
        </div>
      ) : null}

      {safeTab === 0 ? (
        <ApplicationsListPanel
          entries={entries}
          predefinedEntries={predefinedEntries}
          loading={loading}
          error={error}
          reload={reload}
          tagOptions={tagOptions}
          applicationNames={applicationNames}
          vsysName={vsysName}
        />
      ) : activeScope?.kind && activeScope.kind !== 'applications' && activeScope.steps ? (
        <ApplicationsAuxScope
          key={`${activeScope.key}:${activeScope.schema}`}
          kind={activeScope.kind}
          steps={activeScope.steps}
          knownApplicationNames={applicationNames}
          tagOptions={tagOptions}
          refreshNonce={refreshNonce}
        />
      ) : (
        <Notice tone="danger">
          {isEnglish
            ? `Unsupported Applications scope: ${activeScope?.label ?? ''}`
            : `不支持的应用程序作用域：${activeScope?.label ?? ''}`}
        </Notice>
      )}
    </div>
  )
}
