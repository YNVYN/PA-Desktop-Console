import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleMinus,
  CirclePlus,
  CircleSlash,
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
  CwSearchBar,
  CwTagInput,
  CwTagSelect
} from './classic/CwKit'
import './classic/cwui.css'
import './ClassicPolicyDetail2.css'

const DEVICE_NAME = 'localhost.localdomain'
type TabKey = 'general' | 'source' | 'destination' | 'protocol'
type AppOverrideRow = {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  from: string[]
  source: string[]
  to: string[]
  destination: string[]
  protocol: string
  port: string
  application: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}
type AppOverrideEditor = {
  isNew: boolean
  originalName: string
  name: string
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  from: string[]
  source: string[]
  to: string[]
  destination: string[]
  protocol: string
  port: string
  application: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  entry: XmlElement | null
}
type OptionKey = 'zone' | 'address' | 'application' | 'tag'
type Options = Record<OptionKey, string[]>
const EMPTY_OPTIONS: Options = { zone: ['any'], address: ['any'], application: [], tag: [] }
const EMPTY_EDITOR: AppOverrideEditor = { isNew: true, originalName: '', name: '', tags: [], description: '', groupTag: '', auditComment: '', from: ['any'], source: ['any'], to: ['any'], destination: ['any'], protocol: 'tcp', port: '', application: '', disabled: false, negateSource: false, negateDestination: false, entry: null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readMembers(entry: XmlElement, tag: string, fallback: string[]): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}
function readAppOverride(entry: XmlElement, index: number): AppOverrideRow {
  return {
    entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    auditComment: entry.attributes['audit-comment'] ?? '',
    from: readMembers(entry, 'from', ['any']),
    source: readMembers(entry, 'source', ['any']),
    to: readMembers(entry, 'to', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    protocol: readText(entry, 'protocol', 'tcp'),
    port: readText(entry, 'port'),
    application: readText(entry, 'application'),
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}
function toEditor(row: AppOverrideRow): AppOverrideEditor {
  return { ...row, isNew: false, originalName: row.name, tags: [...row.tags], from: [...row.from], source: [...row.source], to: [...row.to], destination: [...row.destination], entry: cloneElement(row.entry) }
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
function setBool(entry: XmlElement, tag: string, value: boolean): void { setLeaf(entry, tag, value ? 'yes' : '') }
function applyAppOverride(editor: AppOverrideEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setMembers(entry, 'from', editor.from.length > 0 ? editor.from : ['any'])
  setMembers(entry, 'to', editor.to.length > 0 ? editor.to : ['any'])
  setMembers(entry, 'source', editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'destination', editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  if (editor.auditComment.trim()) entry.attributes['audit-comment'] = editor.auditComment.trim()
  else delete entry.attributes['audit-comment']
  setLeaf(entry, 'protocol', editor.protocol)
  setLeaf(entry, 'port', editor.port.trim())
  setLeaf(entry, 'application', editor.application.trim())
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,63}$/.test(value) }
function validPortList(value: string): boolean {
  if (!value.trim()) return false
  const parts = value.split(',').map((part) => part.trim())
  for (const part of parts) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(part)
    if (!match) return false
    const start = Number(match[1]); const end = match[2] ? Number(match[2]) : start
    if (start < 0 || start > 65535 || end < 0 || end > 65535 || start > end) return false
  }
  return true
}

function AppOverrideAuditArchiveLink({ isEnglish, ruleName, auditComment }: { isEnglish: boolean; ruleName: string; auditComment: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const title = isEnglish ? `Audit Comment Archive for ${ruleName.trim() || 'New Rule'}` : `${ruleName.trim() || '新规则'}的审核备注存档`
  return (
    <>
      <button type="button" className="cwui-link" id="cw-appov-audit-comment-archive" onClick={() => setOpen(true)}>
        {isEnglish ? 'Audit Comment Archive' : '审核备注存档'}
      </button>
      {open ? (
        <CwDialog title={title} width={620} isEnglish={isEnglish} onCancel={() => setOpen(false)} onConfirm={() => setOpen(false)} footer={<button type="button" className="cwui-btn" onClick={() => setOpen(false)}>{isEnglish ? 'Close' : '关闭'}</button>}>
          <div className="cwui-form">
            <div className="cwui-form-note">
              {isEnglish ? 'The audit comment archive is built from the device audit log. Historical archive entries are not loaded by this client; use the original Web UI to view the complete archive.' : '审核备注存档来自设备审核日志；当前客户端暂未加载历史归档，请在原版 Web UI 中查看完整存档。'}
            </div>
            <CwFormRow label={isEnglish ? 'Current Audit Comment' : '当前审核备注'}><div>{auditComment.trim() || '—'}</div></CwFormRow>
          </div>
        </CwDialog>
      ) : null}
    </>
  )
}

export function ClassicApplicationOverridePage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<AppOverrideRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<AppOverrideEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/application-override/rules`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'rulebase' }, { key: 'application-override' }, { key: 'rules' }],
    [vsysName]
  )
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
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
        const optionSpecs: Array<{ key: OptionKey; path: string; steps: PathStep[] }> = [
          { key: 'zone', path: `${base}/zone`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'zone' }] },
          { key: 'address', path: `${base}/address`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'address' }] },
          { key: 'application', path: `${base}/application`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'application' }] },
          { key: 'tag', path: `${base}/tag`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'tag' }] }
        ]
        const [result, ...optionResults] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
          ...optionSpecs.map((spec) => unwrap(window.pa.executeRawApi({ action: 'get', xpath: spec.path })).catch(emptyIfMissing))
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry, index) => readAppOverride(entry, index + 1)))
        const nextOptions: Options = { zone: ['any'], address: ['any'], application: [], tag: [] }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
          if (spec.key === 'application') nextOptions.application = names
          else if (spec.key === 'tag') nextOptions.tag = names
          else if (spec.key === 'address') nextOptions.address = [...new Set([...nextOptions.address, ...names])]
          else nextOptions.zone = [...new Set([...nextOptions.zone, ...names])]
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

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter((row) => [row.name, row.description, row.groupTag, row.auditComment, row.tags.join(' '), row.from.join(' '), row.source.join(' '), row.to.join(' '), row.destination.join(' '), row.protocol, row.port, row.application].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ ...EMPTY_EDITOR }); setDialogTab('general'); setFormError(''); setDirty(false) }
  const openEdit = (row: AppOverrideRow): void => { setEditor(toEditor(row)); setDialogTab('general'); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 63), entry: null })
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<AppOverrideEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this application override will be lost on close.' : '当前应用程序替代的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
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
    if (!name) { setFormError(isEnglish ? 'Enter an application override name.' : '请输入应用程序替代名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An application override with this name already exists.' : '已存在同名应用程序替代。'); return }
    if (editor.groupTag.trim().length > 127) { setFormError(isEnglish ? 'Group tag must be 127 characters or fewer.' : '组标签最多 127 个字符。'); return }
    if (editor.auditComment.length > 256) { setFormError(isEnglish ? 'Audit comment must be 256 characters or fewer.' : '审核备注最多 256 个字符。'); return }
    if (editor.from.length === 0 || editor.to.length === 0 || editor.source.length === 0 || editor.destination.length === 0) { setFormError(isEnglish ? 'Source/Destination Zone and Address need at least one value.' : '源/目的区域和地址至少需要一个值。'); return }
    if (editor.protocol !== 'tcp' && editor.protocol !== 'udp') { setFormError(isEnglish ? 'Protocol must be TCP or UDP.' : '协议必须是 TCP 或 UDP。'); return }
    if (!validPortList(editor.port)) { setFormError(isEnglish ? 'Port must be 0–65535, single values, ranges or comma-separated values.' : '端口必须是 0–65535 的单个值、范围或逗号分隔列表。'); return }
    if (!editor.application.trim()) { setFormError(isEnglish ? 'Enter the application to override.' : '请输入要替代的应用程序。'); return }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyAppOverride(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Application override “${name}” created (not yet committed).` : `已创建应用程序替代“${name}”（尚未提交）。`) : (isEnglish ? `Application override “${name}” saved (not yet committed).` : `已保存应用程序替代“${name}”（尚未提交）。`), 'success')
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
      notify(isEnglish ? `${selectedRows.length} application override${selectedRows.length === 1 ? '' : 's'} ${disabled ? 'disabled' : 'enabled'} (not yet committed).` : `已${disabled ? '停用' : '启用'} ${selectedRows.length} 条应用程序替代（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const moveSelected = async (direction: 'up' | 'down'): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const row = selectedRows[0]
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    const target = entries[direction === 'up' ? currentIndex - 1 : currentIndex + 1]
    if (currentIndex < 0 || !target) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'move', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`, where: direction === 'up' ? 'before' : 'after', dst: target.name }))
      notify(isEnglish ? `Moved application override “${row.name}” ${direction}.` : `已将应用程序替代“${row.name}”${direction === 'up' ? '上移' : '下移'}。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Application Override' : '删除应用程序替代',
      message: selectedRows.length === 1 ? (isEnglish ? `Delete application override “${selectedRows[0].name}”?` : `确定删除应用程序替代“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected application overrides?` : `确定删除选中的 ${selectedRows.length} 条应用程序替代吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.'] : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} application override${selectedRows.length === 1 ? '' : 's'} deleted (not yet committed).` : `已删除 ${selectedRows.length} 条应用程序替代（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Tags', 'Source Zone', 'Source Address', 'Destination Zone', 'Destination Address', 'Protocol', 'Port', 'Application', 'Description']
    const lines = rows.map((row) => [row.name, row.tags.join('; '), row.from.join('; '), row.source.join('; '), row.to.join('; '), row.destination.join('; '), row.protocol, row.port, row.application, row.description].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'application-overrides.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'index', label: '#', width: 40, render: (row: AppOverrideRow) => String(row.index) },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 140, render: (row: AppOverrideRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 100, render: (row: AppOverrideRow) => row.tags.join(', ') || '—' },
    { key: 'sourceZone', label: isEnglish ? 'ZONE' : '区域', width: 110, render: (row: AppOverrideRow) => row.from.join(', ') },
    { key: 'sourceAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 130, render: (row: AppOverrideRow) => row.source.join(', ') },
    { key: 'destinationZone', label: isEnglish ? 'ZONE' : '区域', width: 110, render: (row: AppOverrideRow) => row.to.join(', ') },
    { key: 'destinationAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 130, render: (row: AppOverrideRow) => row.destination.join(', ') },
    { key: 'protocol', label: isEnglish ? 'PROTOCOL' : '协议', width: 100, render: (row: AppOverrideRow) => row.protocol },
    { key: 'port', label: isEnglish ? 'PORT' : '端口', width: 110, render: (row: AppOverrideRow) => row.port || '—' },
    { key: 'application', label: isEnglish ? 'APPLICATION' : '应用程序', width: 140, render: (row: AppOverrideRow) => row.application || '—' }
  ]
  const groups = [
    { columns: columns.slice(0, 3) },
    { label: isEnglish ? 'Source' : '源', columns: columns.slice(3, 5) },
    { label: isEnglish ? 'Destination' : '目的', columns: columns.slice(5, 7) },
    { columns: columns.slice(7) }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'enable', label: isEnglish ? 'Enable' : '启用', icon: <CircleCheck size={14} />, onClick: () => void toggleSelected(false), disabled: offline || !hasSelection },
    { key: 'disable', label: isEnglish ? 'Disable' : '停用', icon: <CircleSlash size={14} />, onClick: () => void toggleSelected(true), disabled: offline || !hasSelection },
    { key: 'up', label: isEnglish ? 'Move Up' : '上移', icon: <ArrowUp size={14} />, onClick: () => void moveSelected('up'), disabled: offline || selectedRows.length !== 1 },
    { key: 'down', label: isEnglish ? 'Move Down' : '下移', icon: <ArrowDown size={14} />, onClick: () => void moveSelected('down'), disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'source', label: isEnglish ? 'Source' : '源' },
    { key: 'destination', label: isEnglish ? 'Destination' : '目的' },
    { key: 'protocol', label: isEnglish ? 'Protocol/Application' : '协议/应用程序' }
  ]

  return (
    <div className="cwui-page cwui-appoverride-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：应用程序替代编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load application overrides: ' : '应用程序替代读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Application Override Policy Rule' : '应用程序替代规则'} isEnglish={isEnglish} className="cwui-policy-detail" onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={700}>
          <div className="cwui-dialog-tabs" role="tablist">
            {tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-appov-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '说明'}><textarea id="cw-appov-description" className="cwui-input cwui-textarea cwui-policy-description" value={editor.description} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}><CwTagSelect value={editor.tags} onChange={(tags) => updateEditor({ tags })} options={options.tag} isEnglish={isEnglish} inputId="cw-appov-tags-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Group Rules By Tag' : '按标记对规则分组'}>
                <select id="cw-appov-group-tag" className="cwui-select" value={editor.groupTag} onChange={(event) => updateEditor({ groupTag: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])].map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Audit Comment' : '审核备注'}><textarea id="cw-appov-audit-comment" className="cwui-input cwui-textarea cwui-policy-audit-comment" value={editor.auditComment} maxLength={256} spellCheck={false} onChange={(event) => updateEditor({ auditComment: event.target.value })} /></CwFormRow>
              <CwFormRow label=""><AppOverrideAuditArchiveLink isEnglish={isEnglish} ruleName={editor.name} auditComment={editor.auditComment} /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'source' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Source Zone' : '源区域'}><CwTagInput value={editor.from} onChange={(from) => updateEditor({ from })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-appov-source-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}><CwTagInput value={editor.source} onChange={(source) => updateEditor({ source })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-appov-source-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-appov-negate-source" type="checkbox" checked={editor.negateSource} onChange={(event) => updateEditor({ negateSource: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'destination' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Destination Zone' : '目的区域'}><CwTagInput value={editor.to} onChange={(to) => updateEditor({ to })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-appov-destination-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Address' : '目的地址'}><CwTagInput value={editor.destination} onChange={(destination) => updateEditor({ destination })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-appov-destination-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-appov-negate-destination" type="checkbox" checked={editor.negateDestination} onChange={(event) => updateEditor({ negateDestination: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'protocol' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Protocol' : '协议'}>
                <div className="cwui-radio-row">
                  <label className="cwui-check"><input id="cw-appov-protocol-tcp" type="radio" name="cw-appov-protocol" checked={editor.protocol === 'tcp'} onChange={() => updateEditor({ protocol: 'tcp' })} /><span>TCP</span></label>
                  <label className="cwui-check"><input id="cw-appov-protocol-udp" type="radio" name="cw-appov-protocol" checked={editor.protocol === 'udp'} onChange={() => updateEditor({ protocol: 'udp' })} /><span>UDP</span></label>
                </div>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Port' : '端口'}><input id="cw-appov-port" className={`cwui-input ${!validPortList(editor.port) ? 'is-invalid' : ''}`} value={editor.port} placeholder="80,90-100" spellCheck={false} onChange={(event) => updateEditor({ port: event.target.value })} /></CwFormRow>
              <div className="cwui-form-note">{isEnglish ? 'Valid values [0 - 65535]. Single ports, ranges (80-100) or comma-separated values (80,90-100).' : '有效值 [0 - 65535]：单个端口、范围（80-100）或逗号分隔的多个值（80,90-100）。'}</div>
              <CwFormRow label={isEnglish ? 'Application' : '应用程序'}>
                <select id="cw-appov-application" className="cwui-select" value={editor.application} onChange={(event) => updateEditor({ application: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.application ? [editor.application] : []), ...options.application])].map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-appov-disabled" type="checkbox" checked={editor.disabled} onChange={(event) => updateEditor({ disabled: event.target.checked })} /><span>{isEnglish ? 'Disable this rule' : '停用此策略'}</span></label></CwFormRow>
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
