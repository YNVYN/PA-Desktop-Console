import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown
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
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
const EDL_TYPES = ['ip', 'domain', 'url', 'imsi', 'imei', 'predefined-ip', 'predefined-url'] as const
type EdlType = (typeof EDL_TYPES)[number]
const TYPE_LABELS: Record<EdlType, string> = {
  ip: 'IP List',
  domain: 'Domain List',
  url: 'URL List',
  imsi: 'IMSI List',
  imei: 'IMEI List',
  'predefined-ip': 'Predefined IP List',
  'predefined-url': 'Predefined URL List'
}
type RecurringMode = 'five-minute' | 'hourly' | 'daily' | 'weekly' | 'monthly'
const RECURRING_OPTIONS: Array<{ id: RecurringMode; label: string }> = [
  { id: 'five-minute', label: 'Every 5 minutes' },
  { id: 'hourly', label: 'Hourly' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' }
]
const WEEKDAYS: Array<{ value: string; label: string }> = [
  { value: 'sunday', label: 'Sunday' },
  { value: 'monday', label: 'Monday' },
  { value: 'tuesday', label: 'Tuesday' },
  { value: 'wednesday', label: 'Wednesday' },
  { value: 'thursday', label: 'Thursday' },
  { value: 'friday', label: 'Friday' },
  { value: 'saturday', label: 'Saturday' }
]
const HOURS = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'))
const MONTH_DAYS = Array.from({ length: 31 }, (_, index) => String(index + 1))
type EdlRow = { entry: XmlElement; name: string; type: EdlType; description: string; source: string; certProfile: string; frequency: string }
type EdlEditor = {
  isNew: boolean
  originalName: string
  name: string
  type: EdlType
  source: string
  description: string
  certProfile: string
  recurring: RecurringMode
  at: string
  dayOfWeek: string
  dayOfMonth: string
  expandDomain: boolean
  exceptions: string[]
  entry: XmlElement | null
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}
function setText(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}
function readType(entry: XmlElement | null): EdlType {
  const typeNode = entry ? childOf(entry, 'type') : null
  for (const type of EDL_TYPES) if (typeNode && childOf(typeNode, type)) return type
  return 'ip'
}
function readRecurring(entry: XmlElement | null, type: EdlType): { recurring: RecurringMode; at: string; dayOfWeek: string; dayOfMonth: string } {
  const defaults = { recurring: 'hourly' as RecurringMode, at: '00', dayOfWeek: 'monday', dayOfMonth: '1' }
  if (type.startsWith('predefined')) return defaults
  const typeNode = entry ? childOf(entry, 'type') : null
  const branch = typeNode ? childOf(typeNode, type) : null
  const recurringNode = branch ? childOf(branch, 'recurring') : null
  if (!recurringNode) return defaults
  for (const option of RECURRING_OPTIONS) {
    const node = childOf(recurringNode, option.id)
    if (!node) continue
    return { recurring: option.id, at: readText(node, 'at') || '00', dayOfWeek: readText(node, 'day-of-week') || 'monday', dayOfMonth: readText(node, 'day-of-month') || '1' }
  }
  return defaults
}
function readEditor(entry: XmlElement): Pick<EdlEditor, 'type' | 'source' | 'description' | 'certProfile' | 'recurring' | 'at' | 'dayOfWeek' | 'dayOfMonth' | 'expandDomain' | 'exceptions'> {
  const type = readType(entry)
  const typeNode = childOf(entry, 'type')
  const branch = typeNode ? childOf(typeNode, type) : null
  return {
    type,
    source: readText(branch, 'url'),
    description: readText(branch, 'description'),
    certProfile: readText(branch, 'certificate-profile'),
    ...readRecurring(entry, type),
    expandDomain: readText(branch, 'expand-domain') === 'yes',
    exceptions: (childOf(branch, 'exception-list')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  }
}
function applyRecurring(branch: XmlElement, editor: EdlEditor): void {
  branch.children = branch.children.filter((child) => child.tag !== 'recurring')
  if (editor.type.startsWith('predefined')) return
  const recurring = emptyElement('recurring')
  if (editor.recurring === 'five-minute' || editor.recurring === 'hourly') {
    recurring.children.push(emptyElement(editor.recurring))
  } else if (editor.recurring === 'daily') {
    const daily = emptyElement('daily')
    setText(daily, 'at', editor.at || '00')
    recurring.children.push(daily)
  } else if (editor.recurring === 'weekly') {
    const weekly = emptyElement('weekly')
    setText(weekly, 'day-of-week', editor.dayOfWeek)
    setText(weekly, 'at', editor.at || '00')
    recurring.children.push(weekly)
  } else {
    const monthly = emptyElement('monthly')
    setText(monthly, 'day-of-month', editor.dayOfMonth || '1')
    setText(monthly, 'at', editor.at || '00')
    recurring.children.push(monthly)
  }
  branch.children.push(recurring)
}
function applyEditor(editor: EdlEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  let typeNode = childOf(entry, 'type')
  if (!typeNode) {
    typeNode = emptyElement('type')
    entry.children.push(typeNode)
  }
  let branch = childOf(typeNode, editor.type)
  if (!branch) {
    for (const type of EDL_TYPES) typeNode.children = typeNode.children.filter((child) => child.tag !== type)
    branch = emptyElement(editor.type)
    typeNode.children.push(branch)
  }
  setText(branch, 'url', editor.source.trim())
  setText(branch, 'description', editor.description.trim())
  setText(branch, 'certificate-profile', editor.certProfile.trim())
  if (editor.type === 'domain') {
    setText(branch, 'expand-domain', editor.expandDomain ? 'yes' : '')
  } else {
    branch.children = branch.children.filter((child) => child.tag !== 'expand-domain')
  }
  applyRecurring(branch, editor)
  branch.children = branch.children.filter((child) => child.tag !== 'exception-list')
  if (editor.exceptions.length > 0) {
    const list = emptyElement('exception-list')
    for (const item of editor.exceptions) {
      const member = emptyElement('member')
      member.text = item
      list.children.push(member)
    }
    branch.children.push(list)
  }
  return entry
}
function frequencySummary(entry: XmlElement, isEnglish: boolean): string {
  const data = readEditor(entry)
  if (data.type.startsWith('predefined')) return isEnglish ? 'Predefined' : '预定义'
  if (data.recurring === 'five-minute') return isEnglish ? 'Every 5 minutes' : '每 5 分钟'
  if (data.recurring === 'hourly') return isEnglish ? 'Hourly' : '每小时'
  if (data.recurring === 'daily') return isEnglish ? `Daily at ${data.at}:00` : `每天 ${data.at}:00`
  if (data.recurring === 'weekly') {
    const day = WEEKDAYS.find((item) => item.value === data.dayOfWeek)
    return isEnglish ? `Weekly on ${day?.label ?? data.dayOfWeek} at ${data.at}:00` : `每周 ${day?.label ?? data.dayOfWeek} ${data.at}:00`
  }
  return isEnglish ? `Monthly on day ${data.dayOfMonth} at ${data.at}:00` : `每月 ${data.dayOfMonth} 日 ${data.at}:00`
}
function validSource(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value) && value.length <= 255
}

export function ClassicExternalDynamicListsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'external-list' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/external-list`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<EdlEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<'create' | 'exceptions'>('create')
  const [exceptionInput, setExceptionInput] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [certificateProfiles, setCertificateProfiles] = useState<string[]>([])

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const response = await window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/certificate-profile' })
        if (cancelled || !response.ok) return
        const node = parseConfigResponse(response.data.raw, [{ key: 'shared' }, { key: 'certificate-profile' }])
        setCertificateProfiles((node?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      } catch {
        // Certificate profiles are optional; an unreadable list must not block EDL editing.
      }
    })()
    return () => { cancelled = true }
  }, [])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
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
  }, [baseXPath, reloadKey, steps])

  const rows = useMemo<EdlRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries.map((entry) => {
      const data = readEditor(entry)
      return { entry, name: entry.attributes.name ?? '', type: data.type, description: data.description, source: data.source, certProfile: data.certProfile, frequency: frequencySummary(entry, isEnglish) }
    }).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.description, row.source, TYPE_LABELS[row.type] ?? row.type].join(' ').toLowerCase().includes(needle))
  }, [entries, isEnglish, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', type: 'url', source: '', description: '', certProfile: '', recurring: 'five-minute', at: '00', dayOfWeek: 'monday', dayOfMonth: '1', expandDomain: false, exceptions: [], entry: null })
    setDialogTab('create')
    setExceptionInput('')
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: EdlRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, ...readEditor(row.entry), entry: cloneElement(row.entry) })
    setDialogTab('create')
    setExceptionInput('')
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(row.entry), entry: null })
    setDialogTab('create')
    setExceptionInput('')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<EdlEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const addException = (): void => {
    if (!editor) return
    const value = exceptionInput.trim()
    if (!value) return
    if (value.length > 255) {
      setFormError(isEnglish ? 'Exception entries can be up to 255 characters.' : '例外条目最多 255 个字符。')
      return
    }
    if (editor.exceptions.length >= 100) {
      setFormError(isEnglish ? 'A list can contain at most 100 exception entries.' : '每个列表最多 100 条例外条目。')
      return
    }
    if (!editor.exceptions.includes(value)) updateEditor({ exceptions: [...editor.exceptions, value] })
    setExceptionInput('')
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this external dynamic list will be lost on close.' : '当前外部动态列表的修改尚未保存，关闭后会丢失。',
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
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a list name.' : '请输入列表名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      setFormError(isEnglish ? 'List name must be 1–63 letters, numbers, dots, underscores or hyphens.' : '列表名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A list with this name already exists.' : '已存在同名外部动态列表。')
      return
    }
    if (!editor.type.startsWith('predefined') && !validSource(editor.source.trim())) {
      setFormError(isEnglish ? 'Source must be an http(s) URL without spaces (maximum 255 characters).' : '源地址必须是 http(s) 协议、无空格的 URL，最多 255 个字符。')
      return
    }
    if (editor.description.trim().length > 255) {
      setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。')
      return
    }
    if (!editor.type.startsWith('predefined') && ['daily', 'weekly', 'monthly'].includes(editor.recurring) && !/^\d{2}$/.test(editor.at)) {
      setFormError(isEnglish ? 'Select a refresh hour between 00 and 23.' : '请选择 00–23 之间的刷新小时。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `External dynamic list “${name}” created (not yet committed).` : `已创建外部动态列表“${name}”（尚未提交）。`
        : isEnglish ? `External dynamic list “${name}” saved (not yet committed).` : `已保存外部动态列表“${name}”（尚未提交）。`, 'success')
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
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete External Dynamic List' : '删除外部动态列表',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete list “${selectedEntries[0].name}”?` : `确定删除外部动态列表“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected lists?` : `确定删除选中的 ${selectedEntries.length} 个外部动态列表吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} external dynamic list(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个外部动态列表（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Description', 'Source', 'Certificate Profile', 'Frequency']
    const lines = rows.map((row) => [row.name, vsysName, row.description, row.source, row.certProfile, row.frequency].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'external-dynamic-lists.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 204, render: (row: EdlRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 204, render: () => vsysName },
    { key: 'description', label: isEnglish ? 'DESCRIPTION' : '描述', width: 204, render: (row: EdlRow) => row.description || '—' },
    { key: 'source', label: isEnglish ? 'SOURCE' : '源', width: 204, render: (row: EdlRow) => row.source || '—' },
    { key: 'certProfile', label: isEnglish ? 'CERTIFICATE PROFILE' : '证书配置文件', width: 204, render: (row: EdlRow) => row.certProfile || '—' },
    { key: 'frequency', label: isEnglish ? 'FREQUENCY' : '频率', width: 204, render: (row: EdlRow) => row.frequency === 'Predefined' && !isEnglish ? '预定义' : row.frequency }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-edl-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：外部动态列表编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load external dynamic lists: ' : '外部动态列表读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'External Dynamic Lists' : '外部动态列表'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={600}
        >
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dialogTab === 'create'} className={`cwui-dialog-tab ${dialogTab === 'create' ? 'is-active' : ''}`} onClick={() => setDialogTab('create')}>{isEnglish ? 'Create List' : '创建列表'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'exceptions'} className={`cwui-dialog-tab ${dialogTab === 'exceptions' ? 'is-active' : ''}`} onClick={() => setDialogTab('exceptions')}>{isEnglish ? 'List Entries And Exceptions' : '列表条目与例外'}</button>
          </div>
          {dialogTab === 'create' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}>
                <input id="cw-edl-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Type' : '类型'}>
                <select id="cw-edl-type" className="cwui-select" value={editor.type} disabled={!editor.isNew} onChange={(event) => updateEditor({ type: event.target.value as EdlType, expandDomain: event.target.value === 'domain' ? editor.expandDomain : false })}>
                  {EDL_TYPES.map((type) => <option key={type} value={type}>{isEnglish ? TYPE_LABELS[type] : type === 'ip' ? 'IP 列表' : type === 'domain' ? '域名列表' : type === 'url' ? 'URL 列表' : type === 'imsi' ? 'IMSI 列表' : type === 'imei' ? 'IMEI 列表' : type === 'predefined-ip' ? '预定义 IP 列表' : '预定义 URL 列表'}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '描述'}>
                <input id="cw-edl-description" className="cwui-input" value={editor.description} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Source' : '源地址'}>
                <input id="cw-edl-source" className={`cwui-input ${!editor.type.startsWith('predefined') && !validSource(editor.source.trim()) ? 'is-invalid' : ''}`} value={editor.source} disabled={editor.type.startsWith('predefined')} placeholder="https://example.com/list.txt" maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ source: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Certificate Profile' : '证书配置文件'}>
                <select id="cw-edl-cert" className="cwui-select" value={editor.certProfile} onChange={(event) => updateEditor({ certProfile: event.target.value })}>
                  <option value="">None</option>
                  {editor.certProfile && !certificateProfiles.includes(editor.certProfile) ? <option value={editor.certProfile}>{editor.certProfile}</option> : null}
                  {certificateProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Check for updates' : '检查更新'}>
                <select id="cw-edl-recurring" className="cwui-select" value={editor.type.startsWith('predefined') ? 'predefined' : editor.recurring} disabled={editor.type.startsWith('predefined')} onChange={(event) => updateEditor({ recurring: event.target.value as RecurringMode })}>
                  {editor.type.startsWith('predefined') ? <option value="predefined">{isEnglish ? 'Predefined' : '预定义'}</option> : RECURRING_OPTIONS.map((option) => <option key={option.id} value={option.id}>{isEnglish ? option.label : option.id === 'five-minute' ? '每 5 分钟' : option.id === 'hourly' ? '每小时' : option.id === 'daily' ? '每天' : option.id === 'weekly' ? '每周' : '每月'}</option>)}
                </select>
              </CwFormRow>
              {!editor.type.startsWith('predefined') && editor.recurring === 'weekly' ? (
                <CwFormRow label="">
                  <div className="cwui-inline-fields">
                    <select id="cw-edl-day-of-week" className="cwui-select" value={editor.dayOfWeek} onChange={(event) => updateEditor({ dayOfWeek: event.target.value })}>{WEEKDAYS.map((day) => <option key={day.value} value={day.value}>{isEnglish ? day.label : day.value}</option>)}</select>
                    <select id="cw-edl-at-week" className="cwui-select" value={editor.at} onChange={(event) => updateEditor({ at: event.target.value })}>{HOURS.map((hour) => <option key={hour} value={hour}>{hour}:00</option>)}</select>
                  </div>
                </CwFormRow>
              ) : null}
              {!editor.type.startsWith('predefined') && editor.recurring === 'daily' ? (
                <CwFormRow label="">
                  <select id="cw-edl-at-daily" className="cwui-select" value={editor.at} onChange={(event) => updateEditor({ at: event.target.value })}>{HOURS.map((hour) => <option key={hour} value={hour}>{hour}:00</option>)}</select>
                </CwFormRow>
              ) : null}
              {!editor.type.startsWith('predefined') && editor.recurring === 'monthly' ? (
                <CwFormRow label="">
                  <div className="cwui-inline-fields">
                    <select id="cw-edl-day-of-month" className="cwui-select" value={editor.dayOfMonth} onChange={(event) => updateEditor({ dayOfMonth: event.target.value })}>{MONTH_DAYS.map((day) => <option key={day} value={day}>{day}</option>)}</select>
                    <select id="cw-edl-at-month" className="cwui-select" value={editor.at} onChange={(event) => updateEditor({ at: event.target.value })}>{HOURS.map((hour) => <option key={hour} value={hour}>{hour}:00</option>)}</select>
                  </div>
                </CwFormRow>
              ) : null}
              {editor.type === 'domain' ? (
                <CwFormRow label="">
                  <label className="cwui-check"><input type="checkbox" checked={editor.expandDomain} onChange={(event) => updateEditor({ expandDomain: event.target.checked })} /><span>{isEnglish ? 'Expand Domain' : '展开域名'}</span></label>
                </CwFormRow>
              ) : null}
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          ) : (
            <div className="cwui-form">
              <div className="cwui-form-note">{isEnglish ? 'Exceptions are entries excluded from this external list. Manual list entries are not editable here.' : '例外条目会从外部列表中排除；此处不提供手工列表条目编辑。'}</div>
              <CwFormRow label={isEnglish ? 'Exceptions' : '例外条目'}>
                <div className="cwui-addrg-members">
                  <div className="cwui-addrg-member-grid">
                    <div className="cwui-addrg-member-head"><span />EXCEPTION</div>
                    {editor.exceptions.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No exceptions' : '暂无例外条目'}</div> : editor.exceptions.map((item) => (
                      <div key={item} className="cwui-addrg-member-row"><span className="cwui-region-address">{item}</span><button type="button" className="cwui-list-remove" aria-label={isEnglish ? `Remove ${item}` : `移除 ${item}`} onClick={() => updateEditor({ exceptions: editor.exceptions.filter((value) => value !== item) })}>×</button></div>
                    ))}
                  </div>
                  <div className="cwui-acl-add">
                    <input id="cw-edl-exception-input" className="cwui-input" value={exceptionInput} placeholder={isEnglish ? 'Exception entry' : '例外条目'} spellCheck={false} onChange={(event) => setExceptionInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addException() } }} />
                    <button id="cw-edl-exception-add" type="button" className="cwui-btn" onClick={addException} disabled={!exceptionInput.trim()}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  </div>
                </div>
              </CwFormRow>
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          )}
        </CwDialog>
      ) : null}
    </div>
  )
}
