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
type MonitorAction = 'wait-recover' | 'fail-over'
type MonitorRow = { entry: XmlElement; key: string; name: string; action: MonitorAction; interval: string; threshold: string }
type MonitorEditor = { isNew: boolean; originalName: string; name: string; action: MonitorAction; interval: string; threshold: string; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readRow(entry: XmlElement): MonitorRow { return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', action: readText(entry, 'action') === 'fail-over' ? 'fail-over' : 'wait-recover', interval: readText(entry, 'interval', '3') || '3', threshold: readText(entry, 'threshold', '5') || '5' } }
function toEditor(row: MonitorRow): MonitorEditor { return { isNew: false, originalName: row.name, name: row.name, action: row.action, interval: row.interval, threshold: row.threshold, entry: cloneElement(row.entry) } }
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function applyProfile(editor: MonitorEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['interval', 'threshold', 'action'].includes(child.tag))
  setLeaf(entry, 'interval', editor.interval.trim())
  setLeaf(entry, 'threshold', editor.threshold.trim())
  setLeaf(entry, 'action', editor.action)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }

export function ClassicMonitorProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<MonitorRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<MonitorEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/monitor-profile`
  const steps: PathStep[] = useMemo(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'monitor-profile' }], [])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: base }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map(readRow))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [base, reloadKey, steps])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.action, row.interval, row.threshold].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', action: 'wait-recover', interval: '3', threshold: '5', entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: MonitorRow): void => { setEditor(toEditor(row)); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<MonitorEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this monitor profile will be lost on close.' : '当前监视器配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a monitor profile name.' : '请输入监视器配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A monitor profile with this name already exists.' : '已存在同名监视器配置文件。'); return }
    if (!/^\d+$/.test(editor.interval) || Number(editor.interval) < 2 || Number(editor.interval) > 100) { setFormError(isEnglish ? 'Interval must be 2–100 seconds.' : 'Interval 必须为 2–100 秒。'); return }
    if (!/^\d+$/.test(editor.threshold) || Number(editor.threshold) < 2 || Number(editor.threshold) > 10) { setFormError(isEnglish ? 'Threshold must be 2–10.' : 'Threshold 必须为 2–10。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Monitor profile “${name}” created (not yet committed).` : `已创建监视器配置文件“${name}”（尚未提交）。`) : (isEnglish ? `Monitor profile “${name}” saved (not yet committed).` : `已保存监视器配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete Monitor Profile' : '删除监视器配置文件', message: selectedRows.length === 1 ? (isEnglish ? `Delete monitor profile “${selectedRows[0].name}”?` : `确定删除监视器配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected monitor profiles?` : `确定删除选中的 ${selectedRows.length} 个监视器配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} monitor profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个监视器配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Action', 'Interval', 'Threshold']
    const lines = rows.map((row) => [row.name, row.action, row.interval, row.threshold].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'monitor-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 260, render: (row: MonitorRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'action', label: isEnglish ? 'ACTION' : '操作', width: 200, render: (row: MonitorRow) => row.action },
    { key: 'interval', label: isEnglish ? 'INTERVAL' : '间隔', width: 180, render: (row: MonitorRow) => `${row.interval} sec` },
    { key: 'threshold', label: isEnglish ? 'THRESHOLD' : '阈值', width: 160, render: (row: MonitorRow) => row.threshold }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-monitor-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：监视器配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load monitor profiles: ' : '监视器配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Monitor Profile' : '监视器配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={500}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-monitor-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Action' : '操作'}>
              <select id="cw-monitor-action" className="cwui-select" value={editor.action} onChange={(event) => updateEditor({ action: event.target.value as MonitorAction })}>
                <option value="wait-recover">{isEnglish ? 'Wait Recover' : '等待恢复'}</option>
                <option value="fail-over">{isEnglish ? 'Fail Over' : '故障切换'}</option>
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Interval (sec)' : '间隔（秒）'}><input id="cw-monitor-interval" className="cwui-input" value={editor.interval} maxLength={3} spellCheck={false} onChange={(event) => updateEditor({ interval: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Threshold' : '阈值'}><input id="cw-monitor-threshold" className="cwui-input" value={editor.threshold} maxLength={2} spellCheck={false} onChange={(event) => updateEditor({ threshold: event.target.value })} /></CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
