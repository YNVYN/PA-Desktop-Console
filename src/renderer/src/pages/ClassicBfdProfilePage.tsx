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
type BfdMode = 'active' | 'passive'
type BfdProfileRow = { entry: XmlElement; key: string; name: string; mode: BfdMode; minTx: string; minRx: string; multiplier: string; holdTime: string; multihop: boolean; minTtl: string }
type BfdProfileEditor = { isNew: boolean; originalName: string; name: string; mode: BfdMode; minTx: string; minRx: string; multiplier: string; holdTime: string; multihop: boolean; minTtl: string; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readRow(entry: XmlElement): BfdProfileRow {
  const multihop = childOf(entry, 'multihop')
  return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', mode: readText(entry, 'mode') === 'passive' ? 'passive' : 'active', minTx: readText(entry, 'min-tx-interval', '1000') || '1000', minRx: readText(entry, 'min-rx-interval', '1000') || '1000', multiplier: readText(entry, 'detection-multiplier', '3') || '3', holdTime: readText(entry, 'hold-time', '0') || '0', multihop: Boolean(multihop), minTtl: readText(multihop, 'min-received-ttl', '64') || '64' }
}
function toEditor(row: BfdProfileRow): BfdProfileEditor { return { isNew: false, originalName: row.name, name: row.name, mode: row.mode, minTx: row.minTx, minRx: row.minRx, multiplier: row.multiplier, holdTime: row.holdTime, multihop: row.multihop, minTtl: row.minTtl, entry: cloneElement(row.entry) } }
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function applyProfile(editor: BfdProfileEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['mode', 'min-tx-interval', 'min-rx-interval', 'detection-multiplier', 'hold-time', 'multihop'].includes(child.tag))
  setLeaf(entry, 'mode', editor.mode)
  setLeaf(entry, 'min-tx-interval', editor.minTx.trim())
  setLeaf(entry, 'min-rx-interval', editor.minRx.trim())
  setLeaf(entry, 'detection-multiplier', editor.multiplier.trim())
  setLeaf(entry, 'hold-time', editor.holdTime.trim())
  if (editor.multihop) {
    const multihop = emptyElement('multihop')
    setLeaf(multihop, 'min-received-ttl', editor.minTtl.trim())
    entry.children.push(multihop)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }
function inRange(value: string, min: number, max: number): boolean { return /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max }

export function ClassicBfdProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<BfdProfileRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<BfdProfileEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/bfd-profile`
  const steps: PathStep[] = useMemo(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'bfd-profile' }], [])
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
    return sorted.filter((row) => [row.name, row.mode, row.minTx, row.minRx, row.multiplier, row.holdTime, row.multihop ? 'yes' : 'no', row.minTtl].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', mode: 'active', minTx: '1000', minRx: '1000', multiplier: '3', holdTime: '0', multihop: false, minTtl: '64', entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: BfdProfileRow): void => { setEditor(toEditor(row)); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<BfdProfileEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this BFD profile will be lost on close.' : '当前 BFD 配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a BFD profile name.' : '请输入 BFD 配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A BFD profile with this name already exists.' : '已存在同名 BFD 配置文件。'); return }
    if (!inRange(editor.minTx, 200, 10000)) { setFormError(isEnglish ? 'Desired Minimum Tx Interval must be 200–10000 ms.' : 'Desired Minimum Tx Interval 必须为 200–10000 毫秒。'); return }
    if (!inRange(editor.minRx, 200, 10000)) { setFormError(isEnglish ? 'Required Minimum Rx Interval must be 200–10000 ms.' : 'Required Minimum Rx Interval 必须为 200–10000 毫秒。'); return }
    if (!inRange(editor.multiplier, 2, 255)) { setFormError(isEnglish ? 'Detection Time Multiplier must be 2–255.' : 'Detection Time Multiplier 必须为 2–255。'); return }
    if (!inRange(editor.holdTime, 0, 120000)) { setFormError(isEnglish ? 'Hold Time must be 0–120000 ms.' : 'Hold Time 必须为 0–120000 毫秒。'); return }
    if (editor.multihop && !inRange(editor.minTtl, 1, 254)) { setFormError(isEnglish ? 'Minimum Rx TTL must be 1–254.' : 'Minimum Rx TTL 必须为 1–254。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `BFD profile “${name}” created (not yet committed).` : `已创建 BFD 配置文件“${name}”（尚未提交）。`) : (isEnglish ? `BFD profile “${name}” saved (not yet committed).` : `已保存 BFD 配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete BFD Profile' : '删除 BFD 配置文件', message: selectedRows.length === 1 ? (isEnglish ? `Delete BFD profile “${selectedRows[0].name}”?` : `确定删除 BFD 配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected BFD profiles?` : `确定删除选中的 ${selectedRows.length} 个 BFD 配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} BFD profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个 BFD 配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Mode', 'Desired Minimum Tx Interval (ms)', 'Required Minimum Rx Interval (ms)', 'Detection Time Multiplier', 'Hold Time (ms)', 'Enable Multihop', 'Minimum Rx TTL']
    const lines = rows.map((row) => [row.name, row.mode, row.minTx, row.minRx, row.multiplier, row.holdTime, row.multihop ? 'yes' : 'no', row.minTtl].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'bfd-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 200, render: (row: BfdProfileRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'mode', label: isEnglish ? 'MODE' : '模式', width: 100, render: (row: BfdProfileRow) => row.mode },
    { key: 'minTx', label: isEnglish ? 'DESIRED MINIMUM TX INTERVAL (MS)' : '期望最小发送间隔（毫秒）', width: 260, render: (row: BfdProfileRow) => row.minTx },
    { key: 'minRx', label: isEnglish ? 'REQUIRED MINIMUM RX INTERVAL (MS)' : '要求最小接收间隔（毫秒）', width: 260, render: (row: BfdProfileRow) => row.minRx },
    { key: 'multiplier', label: isEnglish ? 'DETECTION TIME MULTIPLIER' : '检测时间倍数', width: 210, render: (row: BfdProfileRow) => row.multiplier },
    { key: 'holdTime', label: isEnglish ? 'HOLD TIME (MS)' : '保持时间（毫秒）', width: 170, render: (row: BfdProfileRow) => row.holdTime },
    { key: 'multihop', label: isEnglish ? 'ENABLE MULTIHOP' : '启用 Multihop', width: 160, render: (row: BfdProfileRow) => row.multihop ? 'yes' : 'no' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-bfdprof-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：BFD 配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load BFD profiles: ' : 'BFD 配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'BFD Profile' : 'BFD 配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={400}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-bfdprof-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Mode' : '模式'}>
              <select id="cw-bfdprof-mode" className="cwui-select" value={editor.mode} onChange={(event) => updateEditor({ mode: event.target.value as BfdMode })}>
                <option value="active">{isEnglish ? 'Active' : '主动'}</option>
                <option value="passive">{isEnglish ? 'Passive' : '被动'}</option>
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Desired Minimum Tx Interval (ms)' : '期望最小发送间隔（毫秒）'}><input id="cw-bfdprof-mintx" className="cwui-input" value={editor.minTx} maxLength={5} spellCheck={false} onChange={(event) => updateEditor({ minTx: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Required Minimum Rx Interval (ms)' : '要求最小接收间隔（毫秒）'}><input id="cw-bfdprof-minrx" className="cwui-input" value={editor.minRx} maxLength={5} spellCheck={false} onChange={(event) => updateEditor({ minRx: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Detection Time Multiplier' : '检测时间倍数'}><input id="cw-bfdprof-multiplier" className="cwui-input" value={editor.multiplier} maxLength={3} spellCheck={false} onChange={(event) => updateEditor({ multiplier: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Hold Time (ms)' : '保持时间（毫秒）'}><input id="cw-bfdprof-holdtime" className="cwui-input" value={editor.holdTime} maxLength={6} spellCheck={false} onChange={(event) => updateEditor({ holdTime: event.target.value })} /></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-bfdprof-multihop" type="checkbox" checked={editor.multihop} onChange={(event) => updateEditor({ multihop: event.target.checked })} /><span>{isEnglish ? 'Enable Multihop' : '启用 Multihop'}</span></label></CwFormRow>
            {editor.multihop ? <CwFormRow label={isEnglish ? 'Minimum Rx TTL' : '最小接收 TTL'}><input id="cw-bfdprof-minttl" className="cwui-input" value={editor.minTtl} maxLength={3} spellCheck={false} onChange={(event) => updateEditor({ minTtl: event.target.value })} /></CwFormRow> : null}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
