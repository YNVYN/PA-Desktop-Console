import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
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
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwPageTabs,
  CwSearchBar,
  CwTagInput,
  CwTagSelect
} from './classic/CwKit'
import './classic/cwui.css'
import './ClassicApplications.css'

const DEVICE_NAME = 'localhost.localdomain'
const PAGE_ID = 'objects/applications'
const APP_CATEGORIES = ['business-systems', 'collaboration', 'general-internet', 'media', 'networking', 'saas', 'unknown']
const APP_TECHNOLOGIES = ['client-server', 'browser-based', 'peer-to-peer', 'network-protocol']
const SUBCATEGORIES = [
  'artificial-intelligence', 'audio-streaming', 'auth-service', 'collaboration-productivity', 'content-management',
  'customer-service', 'data-privacy', 'database', 'design', 'email', 'encrypted-tunnel', 'erp-crm', 'file-sharing', 'gaming',
  'general-business', 'hr', 'ics-protocols', 'infrastructure', 'instant-messaging', 'internet-conferencing', 'internet-utility',
  'ip-protocol', 'it-infrastructure', 'it-management', 'management', 'marketing', 'medical', 'office-programs', 'photo-video',
  'proxy', 'remote-access', 'routing', 'security', 'social-business', 'social-networking', 'software-development',
  'software-update', 'storage-backup', 'voip-video', 'web-posting'
]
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

type BoolKey = (typeof APP_BOOL_FIELDS)[number][0] | (typeof APP_SCAN_FIELDS)[number][0]
type TimeoutKey = (typeof APP_TIMEOUT_FIELDS)[number][0]
interface AppRow {
  name: string
  entry: XmlElement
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

function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() ?? ''
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function removeChild(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}
function setText(parent: XmlElement, tag: string, value: string): void {
  removeChild(parent, tag)
  if (value.trim()) {
    const node = emptyElement(tag)
    node.text = value.trim()
    parent.children.push(node)
  }
}
function setBool(parent: XmlElement, tag: string, value: boolean): void {
  removeChild(parent, tag)
  if (value) {
    const node = emptyElement(tag)
    node.text = 'yes'
    parent.children.push(node)
  }
}
function readBool(parent: XmlElement | null | undefined, tag: string): boolean {
  return textOf(parent, tag) === 'yes'
}
function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  const node = childOf(parent, tag)
  return (node?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
}
function setMembers(parent: XmlElement, tag: string, values: string[]): void {
  removeChild(parent, tag)
  const unique = values.map((value) => value.trim()).filter(Boolean)
  if (unique.length === 0) return
  const node = emptyElement(tag)
  for (const value of unique) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}
function readStandardPorts(entry: XmlElement): string[] {
  const def = childOf(entry, 'default')
  return readMembers(def ? childOf(def, 'port') : null, 'member')
}
function readAppRow(entry: XmlElement): AppRow {
  const defaultNode = childOf(entry, 'default')
  const tags = readMembers(entry, 'tag')
  return {
    name: entry.attributes.name ?? '',
    entry,
    category: textOf(entry, 'category'),
    subcategory: textOf(entry, 'subcategory'),
    technology: textOf(entry, 'technology'),
    risk: textOf(entry, 'risk'),
    tags,
    ports: readStandardPorts(entry)
  }
}
function readEditor(entry: XmlElement, isNew: boolean): AppEditor {
  const risk = textOf(entry, 'risk') || '1'
  const defaultNode = childOf(entry, 'default')
  const booleans = {} as Record<BoolKey, boolean>
  for (const [key] of APP_BOOL_FIELDS) booleans[key] = readBool(entry, key)
  for (const [key] of APP_SCAN_FIELDS) booleans[key] = readBool(entry, key)
  const timeouts = {} as Record<TimeoutKey, string>
  for (const [key] of APP_TIMEOUT_FIELDS) timeouts[key] = textOf(entry, key)
  return {
    isNew,
    originalName: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    description: textOf(entry, 'description'),
    category: textOf(entry, 'category'),
    subcategory: textOf(entry, 'subcategory'),
    technology: textOf(entry, 'technology'),
    parentApp: textOf(entry, 'parent-app'),
    risk,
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
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  setText(entry, 'description', editor.description)
  setText(entry, 'category', editor.category)
  setText(entry, 'subcategory', editor.subcategory)
  setText(entry, 'technology', editor.technology)
  setText(entry, 'parent-app', editor.parentApp)
  setText(entry, 'risk', editor.risk)
  setMembers(entry, 'tag', editor.tags)
  for (const [key] of APP_BOOL_FIELDS) setBool(entry, key, Boolean(editor.booleans[key]))
  for (const [key] of APP_SCAN_FIELDS) setBool(entry, key, Boolean(editor.booleans[key]))
  for (const [key] of APP_TIMEOUT_FIELDS) setText(entry, key, editor.timeouts[key])
  const currentDefault = childOf(entry, 'default')
  const defaultNode = currentDefault ? cloneElement(currentDefault) : emptyElement('default')
  // Replace only the editable Defaults branches; other branches (ICMP types etc.) are preserved.
  removeChild(defaultNode, 'port')
  const ports = editor.ports.map((value) => value.trim()).filter(Boolean)
  if (ports.length > 0) {
    const port = emptyElement('port')
    for (const value of ports) {
      const member = emptyElement('member')
      member.text = value
      port.children.push(member)
    }
    defaultNode.children.push(port)
  }
  setText(defaultNode, 'ident-by-ip-protocol', editor.ipProtocol)
  removeChild(entry, 'default')
  if (defaultNode.children.some((child) => child.tag !== '@')) entry.children.push(defaultNode)
  return entry
}


type AuxKind = 'tags' | 'override' | 'alg'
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
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  if (kind === 'tags') {
    const nextTags = editor.tags.map((tag) => tag.trim()).filter((tag) => Boolean(tag) && tag !== 'empty')
    const members = [...new Set(nextTags)]
    if (editor.removeInherited) members.push('empty')
    const existing = childOf(entry, 'tag')
    const node = existing ? cloneElement(existing) : emptyElement('tag')
    node.children = node.children.filter((child) => child.tag !== 'member')
    for (const member of members) {
      const child = emptyElement('member')
      child.text = member
      node.children.push(child)
    }
    removeChild(entry, 'tag')
    if (node.children.length > 0) entry.children.push(node)
  } else if (kind === 'override') {
    setText(entry, 'risk', editor.risk)
    setText(entry, 'timeout', editor.timeout)
    setText(entry, 'tcp-timeout', editor.tcpTimeout)
    setText(entry, 'udp-timeout', editor.udpTimeout)
    setText(entry, 'tcp-half-closed-timeout', editor.tcpHalfClosedTimeout)
    setText(entry, 'tcp-time-wait-timeout', editor.tcpTimeWaitTimeout)
    setBool(entry, 'no-appid-caching', editor.noAppidCaching)
  } else {
    setBool(entry, 'alg-disabled', editor.algDisabled)
  }
  return entry
}
function auxSingular(kind: AuxKind, isEnglish: boolean): string {
  if (kind === 'tags') return isEnglish ? 'Application Tag' : '应用程序标签'
  if (kind === 'override') return isEnglish ? 'Predefined Application Override' : '预定义应用程序覆盖'
  return isEnglish ? 'Application ALG Override' : '应用程序 ALG 覆盖'
}

function ApplicationsAuxScope({ kind, steps, knownApplicationNames }: {
  kind: AuxKind
  steps: PathStep[]
  knownApplicationNames: string[]
}): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = useMemo(() => buildXPath(steps), [steps])
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [tagOptions, setTagOptions] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<AuxEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  const singular = auxSingular(kind, isEnglish)
  const displayLabel = isEnglish
    ? kind === 'tags' ? 'Application Tags' : kind === 'override' ? 'Predefined Application Overrides' : 'Application ALG Overrides'
    : kind === 'tags' ? '应用程序标签' : kind === 'override' ? '预定义应用程序覆盖' : '应用程序 ALG 覆盖'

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
          setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        }
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [baseXPath, reloadKey, steps])

  useEffect(() => {
    if (kind !== 'tags') return
    let cancelled = false
    const loadNames = async (xPath: string, tagSteps: PathStep[]): Promise<string[]> => {
      try {
        const response = await window.pa.executeRawApi({ action: 'get', xpath: xPath })
        if (!response.ok) return []
        const node = parseConfigResponse(response.data.raw, tagSteps)
        return (node?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((child) => child.attributes.name ?? '')
      } catch { return [] }
    }
    void (async () => {
      const [shared, local] = await Promise.all([
        loadNames('/config/shared/tag', [{ key: 'shared' }, { key: 'tag' }]),
        loadNames(`/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/tag`, [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'tag' }
        ])
      ])
      if (!cancelled) setTagOptions([...new Set([...shared, ...local])].filter((name) => name !== 'empty').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
    })()
    return () => { cancelled = true }
  }, [kind, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return entries.map(readAuxRow)
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
      .filter((row) => !needle || [
        row.name, ...row.tags, row.risk, row.timeout, row.tcpTimeout, row.udpTimeout,
        row.tcpHalfClosedTimeout, row.tcpTimeWaitTimeout, row.noAppidCaching ? 'yes' : 'no', row.algDisabled ? 'yes' : 'no'
      ].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0
  const applicationNameSuggestions = useMemo(() => [...new Set([...knownApplicationNames, ...entries.map((entry) => entry.attributes.name ?? '')].filter(Boolean))].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })), [entries, knownApplicationNames])

  const openCreate = (): void => { setEditor(emptyAuxEditor()); setFormError('') }
  const openEdit = (row: AuxRow): void => { setEditor({ ...row, isNew: false, originalName: row.name }); setFormError('') }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({
      ...row,
      isNew: true,
      originalName: '',
      name: uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 31)
    })
    setFormError('')
  }
  const updateEditor = (patch: Partial<AuxEditor>): void => { setEditor((current) => current ? { ...current, ...patch } : current); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    const ok = await confirm({ title: isEnglish ? 'Discard changes?' : '放弃修改？', message: isEnglish ? `Unsaved ${singular.toLowerCase()} changes will be lost.` : `尚未保存的${singular}修改将丢失。`, confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
    if (ok) { setEditor(null); setFormError('') }
  }
  const validateNumber = (value: string, min: number, max: number, label: string): string | null => {
    const trimmed = value.trim()
    if (!trimmed) return null
    if (!/^\d+$/.test(trimmed)) return isEnglish ? `${label} must be a whole number.` : `${label}必须为整数。`
    const numeric = Number(trimmed)
    if (numeric < min || numeric > max) return isEnglish ? `${label} must be between ${min} and ${max}.` : `${label} 必须在 ${min} 到 ${max} 之间。`
    return null
  }
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an application name.' : '请输入应用程序名称。'); return }
    if (!/^[A-Za-z0-9._-]{1,31}$/.test(name)) { setFormError(isEnglish ? 'Application name may contain 1-31 letters, numbers, dots, underscores or hyphens.' : '应用程序名称须为 1–31 位字母、数字、点、下划线或短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An entry with this application name already exists.' : '该应用程序名称已存在。'); return }
    if (kind === 'tags') {
      if (editor.tags.length > 64) { setFormError(isEnglish ? 'Select at most 64 tags.' : '最多选择 64 个标签。'); return }
      if (editor.tags.some((tag) => tag.trim().length > 127)) { setFormError(isEnglish ? 'Each tag must be at most 127 characters.' : '每个标签最多 127 个字符。'); return }
    }
    if (kind === 'override') {
      const checks: Array<[string, number, number]> = [
        [editor.timeout, 0, 604800], [editor.tcpTimeout, 0, 604800], [editor.udpTimeout, 0, 604800],
        [editor.tcpHalfClosedTimeout, 1, 604800], [editor.tcpTimeWaitTimeout, 1, 600]
      ]
      const labels = isEnglish ? ['Timeout', 'TCP Timeout', 'UDP Timeout', 'TCP Half Closed', 'TCP Time Wait'] : ['超时', 'TCP 超时', 'UDP 超时', 'TCP 半关闭', 'TCP Time Wait']
      for (let index = 0; index < checks.length; index += 1) {
        const problem = validateNumber(checks[index][0], checks[index][1], checks[index][2], labels[index])
        if (problem) { setFormError(problem); return }
      }
      if (editor.risk.trim() && !/^[1-5]$/.test(editor.risk.trim())) { setFormError(isEnglish ? 'Risk must be 1-5.' : '风险值必须为 1–5。'); return }
    }
    setSaving(true); setFormError('')
    try {
      const entry = applyAuxEditor(editor, kind)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(isEnglish ? `${singular} “${name}” ${editor.isNew ? 'created' : 'saved'} (not yet committed).` : `已${editor.isNew ? '创建' : '保存'}${singular}“${name}”（尚未提交）。`, 'success')
      setEditor(null); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? `Delete ${displayLabel}` : `删除${displayLabel}`,
      message: selectedRows.length === 1
        ? (isEnglish ? `Delete “${selectedRows[0].name}”?` : `确定删除“${selectedRows[0].name}”吗？`)
        : (isEnglish ? `Delete ${selectedRows.length} selected entries?` : `确定删除选中的 ${selectedRows.length} 个条目吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${selectedRows.length} ${displayLabel.toLowerCase()} deleted (not yet committed).` : `已删除 ${selectedRows.length} 个${displayLabel}（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = kind === 'tags'
      ? ['Application', 'Tags', 'Remove Inherited']
      : kind === 'override'
        ? ['Application', 'Risk', 'Timeout', 'TCP Timeout', 'UDP Timeout', 'TCP Half Closed', 'TCP Time Wait', 'No App-ID Caching']
        : ['Application', 'ALG Disabled']
    const lines = rows.map((row) => kind === 'tags'
      ? [row.name, row.tags.join('; '), row.removeInherited ? 'yes' : 'no']
      : kind === 'override'
        ? [row.name, row.risk, row.timeout, row.tcpTimeout, row.udpTimeout, row.tcpHalfClosedTimeout, row.tcpTimeWaitTimeout, row.noAppidCaching ? 'yes' : 'no']
        : [row.name, row.algDisabled ? 'yes' : 'no']
    ).map((values) => values.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = `application-${kind}.csv`; anchor.click(); URL.revokeObjectURL(url)
  }
  const columns = kind === 'tags' ? [
    { key: 'name', label: isEnglish ? 'APPLICATION' : '应用程序', width: 240, render: (row: AuxRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标签', width: 520, multiline: true, render: (row: AuxRow) => row.tags.join(', ') || '—' },
    { key: 'inherited', label: isEnglish ? 'REMOVE INHERITED' : '移除继承', width: 140, render: (row: AuxRow) => row.removeInherited ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否') }
  ] : kind === 'override' ? [
    { key: 'name', label: isEnglish ? 'APPLICATION' : '应用程序', width: 230, render: (row: AuxRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'risk', label: isEnglish ? 'RISK' : '风险', width: 70, render: (row: AuxRow) => row.risk || '—' },
    { key: 'timeout', label: isEnglish ? 'TIMEOUT' : '超时', width: 90, render: (row: AuxRow) => row.timeout || '—' },
    { key: 'tcpTimeout', label: isEnglish ? 'TCP TIMEOUT' : 'TCP 超时', width: 100, render: (row: AuxRow) => row.tcpTimeout || '—' },
    { key: 'udpTimeout', label: isEnglish ? 'UDP TIMEOUT' : 'UDP 超时', width: 100, render: (row: AuxRow) => row.udpTimeout || '—' },
    { key: 'tcpHalf', label: isEnglish ? 'TCP HALF CLOSED' : 'TCP 半关闭', width: 130, render: (row: AuxRow) => row.tcpHalfClosedTimeout || '—' },
    { key: 'tcpWait', label: isEnglish ? 'TCP TIME WAIT' : 'TCP Time Wait', width: 120, render: (row: AuxRow) => row.tcpTimeWaitTimeout || '—' },
    { key: 'caching', label: isEnglish ? 'NO APP-ID CACHING' : '禁用 App-ID 缓存', width: 140, render: (row: AuxRow) => row.noAppidCaching ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否') }
  ] : [
    { key: 'name', label: isEnglish ? 'APPLICATION' : '应用程序', width: 320, render: (row: AuxRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'alg', label: isEnglish ? 'DISABLE ALG' : '禁用 ALG', width: 160, render: (row: AuxRow) => row.algDisabled ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否') }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-applications-main">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? `Failed to load ${displayLabel}: ` : `${displayLabel}读取失败：`}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? `${editor.isNew ? 'Add' : 'Edit'} ${singular}` : `${editor.isNew ? '添加' : '编辑'}${singular}`}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={720}
          className="cwui-application-dialog"
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Application' : '应用程序'}>
              <input id={`cw-app-${kind}-name`} className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" list={`cw-app-${kind}-name-list`} onChange={(event) => updateEditor({ name: event.target.value })} />
              <datalist id={`cw-app-${kind}-name-list`}>{applicationNameSuggestions.map((name) => <option key={name} value={name} />)}</datalist>
            </CwFormRow>
            {kind === 'tags' ? (
              <>
                <CwFormRow label={isEnglish ? 'Tags' : '标签'}>
                  <CwTagSelect value={editor.tags} onChange={(tags) => updateEditor({ tags: tags.filter((tag) => tag !== 'empty') })} options={tagOptions} isEnglish={isEnglish} inputId={`cw-app-${kind}-tags`} />
                </CwFormRow>
                <div className="cwui-form-note">{isEnglish ? 'Select tags for this application; type to add a new tag. "Remove inherited" stores the WebUI empty sentinel.' : '为应用程序选择标签；可直接输入新标签。“移除继承”对应 WebUI 的 empty 特殊标记。'}</div>
                <CwFormRow label={isEnglish ? 'Inheritance' : '继承'}>
                  <label className="cwui-check"><input id={`cw-app-${kind}-empty`} type="checkbox" checked={editor.removeInherited} onChange={(event) => updateEditor({ removeInherited: event.target.checked })} /><span>{isEnglish ? 'Remove inherited tags' : '移除继承的标签'}</span></label>
                </CwFormRow>
              </>
            ) : kind === 'override' ? (
              <>
                <CwFormRow label={isEnglish ? 'Risk' : '风险'}>
                  <select id="cw-app-override-risk" className="cwui-select" value={editor.risk} onChange={(event) => updateEditor({ risk: event.target.value })}>
                    <option value="">{isEnglish ? 'Default' : '默认'}</option>
                    {['1', '2', '3', '4', '5'].map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Timeout (sec)' : '超时（秒）'}>
                  <input id="cw-app-override-timeout" className="cwui-input" inputMode="numeric" value={editor.timeout} placeholder="0–604800" onChange={(event) => updateEditor({ timeout: event.target.value.replace(/[^\d]/g, '') })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'TCP Timeout (sec)' : 'TCP 超时（秒）'}>
                  <input id="cw-app-override-tcp-timeout" className="cwui-input" inputMode="numeric" value={editor.tcpTimeout} placeholder="0–604800" onChange={(event) => updateEditor({ tcpTimeout: event.target.value.replace(/[^\d]/g, '') })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'UDP Timeout (sec)' : 'UDP 超时（秒）'}>
                  <input id="cw-app-override-udp-timeout" className="cwui-input" inputMode="numeric" value={editor.udpTimeout} placeholder="0–604800" onChange={(event) => updateEditor({ udpTimeout: event.target.value.replace(/[^\d]/g, '') })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'TCP Half Closed Timeout (sec)' : 'TCP 半关闭超时（秒）'}>
                  <input id="cw-app-override-tcp-half" className="cwui-input" inputMode="numeric" value={editor.tcpHalfClosedTimeout} placeholder="1–604800" onChange={(event) => updateEditor({ tcpHalfClosedTimeout: event.target.value.replace(/[^\d]/g, '') })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'TCP Time Wait Timeout (sec)' : 'TCP Time Wait 超时（秒）'}>
                  <input id="cw-app-override-tcp-wait" className="cwui-input" inputMode="numeric" value={editor.tcpTimeWaitTimeout} placeholder="1–600" onChange={(event) => updateEditor({ tcpTimeWaitTimeout: event.target.value.replace(/[^\d]/g, '') })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'No App-ID Caching' : '禁用 App-ID 缓存'}>
                  <label className="cwui-check"><input id="cw-app-override-caching" type="checkbox" checked={editor.noAppidCaching} onChange={(event) => updateEditor({ noAppidCaching: event.target.checked })} /><span>{isEnglish ? 'Continue scanning for other applications' : '继续扫描其他应用程序'}</span></label>
                </CwFormRow>
              </>
            ) : (
              <CwFormRow label={isEnglish ? 'ALG' : 'ALG'}>
                <label className="cwui-check"><input id="cw-app-alg-disabled" type="checkbox" checked={editor.algDisabled} onChange={(event) => updateEditor({ algDisabled: event.target.checked })} /><span>{isEnglish ? 'Disable ALG' : '禁用 ALG'}</span></label>
              </CwFormRow>
            )}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}

export function ClassicApplicationsPage(): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const page = useMemo(() => findWebUiPage(PAGE_ID), [])
  const steps: PathStep[] = useMemo(() => [
    { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'application' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/application`
  const [tab, setTab] = useState(0)
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<AppEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<'configuration' | 'advanced' | 'signatures'>('configuration')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    if (tab !== 0) return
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
          setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        }
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [baseXPath, reloadKey, steps, tab])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return entries.map(readAppRow)
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
      .filter((row) => !needle || [row.name, row.category, row.subcategory, row.technology, row.risk, row.tags.join(' '), row.ports.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor(emptyEditor()); setDialogTab('configuration'); setDirty(false); setFormError('') }
  const openEdit = (row: AppRow): void => { setEditor(readEditor(row.entry, false)); setDialogTab('configuration'); setDirty(false); setFormError('') }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    const next = readEditor(row.entry, true)
    next.name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    next.originalName = ''
    setEditor(next); setDialogTab('configuration'); setDirty(false); setFormError('')
  }
  const updateEditor = (patch: Partial<AppEditor>): void => { setEditor((current) => current ? { ...current, ...patch } : current); setDirty(true); setFormError('') }
  const updateBool = (key: BoolKey, value: boolean): void => { setEditor((current) => current ? { ...current, booleans: { ...current.booleans, [key]: value } } : current); setDirty(true) }
  const updateTimeout = (key: TimeoutKey, value: string): void => { setEditor((current) => current ? { ...current, timeouts: { ...current.timeouts, [key]: value } } : current); setDirty(true) }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this application will be lost.' : '当前应用程序的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim() || !editor.category.trim() || !editor.subcategory.trim() || !editor.technology.trim() || !editor.risk.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an application name.' : '请输入应用程序名称。'); return }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An application with this name already exists.' : '已存在同名应用程序。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyEditor(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? isEnglish ? `Application “${name}” created (not yet committed).` : `已创建应用程序“${name}”（尚未提交）。` : isEnglish ? `Application “${name}” saved (not yet committed).` : `已保存应用程序“${name}”（尚未提交）。`, 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({ title: isEnglish ? 'Delete Application' : '删除应用程序', message: selectedRows.length === 1 ? isEnglish ? `Delete application “${selectedRows[0].name}”?` : `确定删除应用程序“${selectedRows[0].name}”吗？` : isEnglish ? `Delete ${selectedRows.length} selected applications?` : `确定删除选中的 ${selectedRows.length} 个应用程序吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${selectedRows.length} application(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个应用程序（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Category', 'Subcategory', 'Technology', 'Risk', 'Tags', 'Standard Ports']
    const lines = rows.map((row) => [row.name, row.category, row.subcategory, row.technology, row.risk, row.tags.join('; '), row.ports.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'applications.csv'; anchor.click(); URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 190, render: (row: AppRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'category', label: isEnglish ? 'CATEGORY' : '类别', width: 150, render: (row: AppRow) => row.category || '—' },
    { key: 'subcategory', label: isEnglish ? 'SUBCATEGORY' : '子类别', width: 170, render: (row: AppRow) => row.subcategory || '—' },
    { key: 'technology', label: isEnglish ? 'TECHNOLOGY' : '技术', width: 130, render: (row: AppRow) => row.technology || '—' },
    { key: 'risk', label: isEnglish ? 'RISK' : '风险', width: 70, render: (row: AppRow) => row.risk || '—' },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 140, render: (row: AppRow) => row.tags.join(', ') || '—' },
    { key: 'ports', label: isEnglish ? 'STANDARD PORTS' : '标准端口', width: 170, render: (row: AppRow) => row.ports.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const scopeTabs = useMemo(() => {
    const scopes = page?.scopes ?? []
    return scopes.map((scope, index) => ({
      key: String(index),
      label: index === 0 ? (isEnglish ? 'Applications' : '应用程序') : (language === 'en' ? scope.label : scope.labelZh || scope.label),
      scope,
      kind: auxKindForSchema(scope.schema),
      steps: schemaPathToSteps(scope.schema, vsysName)
    }))
  }, [isEnglish, language, page, vsysName])
  const activeScope = scopeTabs[tab]
  const signatures = useMemo(() => editor?.entry ? (childOf(editor.entry, 'signature')?.children ?? []).filter((child) => child.tag === 'entry') : [], [editor])
  const tagsForInput = useMemo(() => [...new Set(entries.map((entry) => entry.attributes.name ?? ''))].filter(Boolean), [entries])

  const mainContent = (
    <div className="cwui-applications-main">
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
    </div>
  )

  return (
    <div className="cwui-page cwui-applications-page">
      {scopeTabs.length > 1 ? <CwPageTabs items={scopeTabs.map(({ key, label }) => ({ key, label }))} active={String(tab)} onChange={(key) => setTab(Number(key))} /> : null}
      {tab === 0 ? (
        <>
          {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：应用程序编辑已禁用。'}</div> : null}
          {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load applications: ' : '应用程序读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
          {mainContent}
        </>
      ) : activeScope?.steps && activeScope.kind ? (
        <ApplicationsAuxScope key={`${activeScope.key}:${activeScope.scope.schema}`} kind={activeScope.kind} steps={activeScope.steps} knownApplicationNames={entries.map((entry) => entry.attributes.name ?? '').filter(Boolean)} />
      ) : activeScope ? (
        <div className="cwui-banner cwui-banner-error">{isEnglish ? `Unsupported Applications scope: ${activeScope.label}` : `不支持的应用程序作用域：${activeScope.label}`}</div>
      ) : null}
      {editor ? (
        <CwDialog title={isEnglish ? (editor.isNew ? 'Add Application' : 'Application') : (editor.isNew ? '添加应用程序' : '应用程序')} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={780} className="cwui-application-dialog">
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dialogTab === 'configuration'} className={`cwui-dialog-tab ${dialogTab === 'configuration' ? 'is-active' : ''}`} onClick={() => setDialogTab('configuration')}>{isEnglish ? 'Configuration' : '配置'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'advanced'} className={`cwui-dialog-tab ${dialogTab === 'advanced' ? 'is-active' : ''}`} onClick={() => setDialogTab('advanced')}>{isEnglish ? 'Advanced' : '高级'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'signatures'} className={`cwui-dialog-tab ${dialogTab === 'signatures' ? 'is-active' : ''}`} onClick={() => setDialogTab('signatures')}>{isEnglish ? 'Signatures' : '签名'}</button>
          </div>
          {dialogTab === 'configuration' ? (
            <div className="cwui-form cwui-application-form">
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'General' : '常规'}</legend>
                <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-app-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Location' : '位置'}><input id="cw-app-location" className="cwui-input" value={vsysName} disabled /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-app-description" className="cwui-input" value={editor.description} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
              </fieldset>
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Properties' : '属性'}</legend>
                <CwFormRow label={isEnglish ? 'Category' : '类别'}><input id="cw-app-category" className="cwui-input" list="cw-app-category-list" value={editor.category} spellCheck={false} onChange={(event) => updateEditor({ category: event.target.value })} /><datalist id="cw-app-category-list">{APP_CATEGORIES.map((value) => <option key={value} value={value} />)}</datalist></CwFormRow>
                <CwFormRow label={isEnglish ? 'Subcategory' : '子类别'}><input id="cw-app-subcategory" className="cwui-input" list="cw-app-subcategory-list" value={editor.subcategory} spellCheck={false} onChange={(event) => updateEditor({ subcategory: event.target.value })} /><datalist id="cw-app-subcategory-list">{SUBCATEGORIES.map((value) => <option key={value} value={value} />)}</datalist></CwFormRow>
                <CwFormRow label={isEnglish ? 'Technology' : '技术'}><input id="cw-app-technology" className="cwui-input" list="cw-app-technology-list" value={editor.technology} spellCheck={false} onChange={(event) => updateEditor({ technology: event.target.value })} /><datalist id="cw-app-technology-list">{APP_TECHNOLOGIES.map((value) => <option key={value} value={value} />)}</datalist></CwFormRow>
                <CwFormRow label={isEnglish ? 'Parent App' : '父应用程序'}><input id="cw-app-parent" className="cwui-input" list="cw-app-parent-list" value={editor.parentApp} spellCheck={false} placeholder={isEnglish ? 'None' : '无'} onChange={(event) => updateEditor({ parentApp: event.target.value })} /><datalist id="cw-app-parent-list">{tagsForInput.map((name) => <option key={name} value={name} />)}</datalist></CwFormRow>
                <CwFormRow label={isEnglish ? 'Risk' : '风险'}><select id="cw-app-risk" className="cwui-select" value={editor.risk} onChange={(event) => updateEditor({ risk: event.target.value })}>{['1', '2', '3', '4', '5'].map((value) => <option key={value} value={value}>{value}</option>)}</select></CwFormRow>
              </fieldset>
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Characteristics' : '特性'}</legend>
                <div className="cwui-app-check-grid">
                  {APP_BOOL_FIELDS.map(([key, en, zh]) => <label key={key} className="cwui-check"><input id={`cw-app-${key}`} type="checkbox" checked={editor.booleans[key]} onChange={(event) => updateBool(key, event.target.checked)} /><span>{isEnglish ? en : zh}</span></label>)}
                </div>
              </fieldset>
            </div>
          ) : null}
          {dialogTab === 'advanced' ? (
            <div className="cwui-form cwui-application-form">
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Defaults' : '默认值'}</legend>
                <CwFormRow label={isEnglish ? 'Port' : '端口'}><CwTagInput value={editor.ports} onChange={(ports) => updateEditor({ ports })} suggestions={[]} isEnglish={isEnglish} inputId="cw-app-default-ports" placeholder="tcp/443" /></CwFormRow>
                <CwFormRow label={isEnglish ? 'IP Protocol' : 'IP 协议'}><input id="cw-app-ip-protocol" className="cwui-input" value={editor.ipProtocol} spellCheck={false} placeholder={isEnglish ? 'Optional protocol list' : '可选协议列表'} onChange={(event) => updateEditor({ ipProtocol: event.target.value })} /></CwFormRow>
                <div className="cwui-form-note">{isEnglish ? 'ICMP/ICMPv6 type defaults and application signatures are preserved by this editor.' : 'ICMP/ICMPv6 默认值与应用签名由当前编辑器原样保留。'}</div>
              </fieldset>
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Timeouts' : '超时'}</legend>
                {APP_TIMEOUT_FIELDS.map(([key, en, zh]) => <CwFormRow key={key} label={isEnglish ? en : zh}><input id={`cw-app-${key}`} className="cwui-input" inputMode="numeric" value={editor.timeouts[key]} placeholder="—" onChange={(event) => updateTimeout(key, event.target.value.replace(/[^\d]/g, ''))} /></CwFormRow>)}
              </fieldset>
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Scanning (activated via Security Profiles)' : '扫描（由安全配置文件激活）'}</legend>
                <div className="cwui-app-check-grid">{APP_SCAN_FIELDS.map(([key, en, zh]) => <label key={key} className="cwui-check"><input id={`cw-app-${key}`} type="checkbox" checked={editor.booleans[key]} onChange={(event) => updateBool(key, event.target.checked)} /><span>{isEnglish ? en : zh}</span></label>)}</div>
              </fieldset>
            </div>
          ) : null}
          {dialogTab === 'signatures' ? (
            <div className="cwui-form cwui-application-form">
              <div className="cwui-form-note">{isEnglish ? 'Signatures are preserved. Add/Delete and fine-grained signature conditions are not yet editable in this classic view.' : '应用签名会原样保留；当前经典视图尚未提供签名新增、删除和细粒度条件编辑。'}</div>
              <table className="cwui-app-signature-table">
                <thead><tr><th>{isEnglish ? 'SIGNATURE NAME' : '签名名称'}</th><th>{isEnglish ? 'COMMENT' : '备注'}</th><th>{isEnglish ? 'SCOPE' : '范围'}</th><th>{isEnglish ? 'ORDERED CONDITION MATCH' : '顺序条件匹配'}</th></tr></thead>
                <tbody>
                  {signatures.length === 0 ? <tr><td colSpan={4} className="cwui-app-signature-empty">{isEnglish ? 'No signatures.' : '尚未配置签名。'}</td></tr> : signatures.map((signature) => <tr key={signature.attributes.name ?? ''}><td>{signature.attributes.name ?? '—'}</td><td>{textOf(signature, 'comment') || '—'}</td><td>{textOf(signature, 'scope') || '—'}</td><td>{readBool(signature, 'order-free') ? (isEnglish ? 'No' : '否') : (isEnglish ? 'Yes' : '是')}</td></tr>)}
                </tbody>
              </table>
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
