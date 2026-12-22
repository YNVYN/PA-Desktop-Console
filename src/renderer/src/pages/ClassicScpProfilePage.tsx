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

type ScpRow = { entry: XmlElement; key: string; name: string; server: string; port: string; username: string; path: string; fingerprint: string }
type ScpEditor = { isNew: boolean; originalName: string; name: string; server: string; port: string; username: string; password: string; confirmPassword: string; path: string; fingerprint: string; entry: XmlElement | null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readRow(entry: XmlElement): ScpRow { return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', server: readText(entry, 'server'), port: readText(entry, 'port', '22') || '22', username: readText(entry, 'username'), path: readText(entry, 'path'), fingerprint: readText(entry, 'fingerprint') } }
function toEditor(row: ScpRow): ScpEditor { return { isNew: false, originalName: row.name, name: row.name, server: row.server, port: row.port, username: row.username, password: '', confirmPassword: '', path: row.path, fingerprint: row.fingerprint, entry: cloneElement(row.entry) } }
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function applyProfile(editor: ScpEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'server', editor.server.trim())
  setLeaf(entry, 'port', editor.port.trim())
  setLeaf(entry, 'username', editor.username.trim())
  setLeaf(entry, 'path', editor.path.trim())
  setLeaf(entry, 'fingerprint', editor.fingerprint.trim())
  if (editor.password) setLeaf(entry, 'password', editor.password)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }
function validServer(value: string): boolean { return /^[A-Za-z0-9:._/-]+$/.test(value) && value.length <= 63 }
function validPort(value: string): boolean { return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535 }

export function ClassicScpProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<ScpRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ScpEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/server-profile/scp'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'server-profile' }, { key: 'scp' }], [])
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
    return sorted.filter((row) => [row.name, row.server, row.port, row.username, row.path, row.fingerprint].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', server: '', port: '22', username: '', password: '', confirmPassword: '', path: '', fingerprint: '', entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: ScpRow): void => { setEditor(toEditor(row)); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<ScpEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this SCP server profile will be lost on close.' : '当前 SCP 服务器配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an SCP server profile name.' : '请输入 SCP 服务器配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An SCP server profile with this name already exists.' : '已存在同名 SCP 服务器配置文件。'); return }
    if (!validServer(editor.server.trim())) { setFormError(isEnglish ? 'Enter a valid SCP server host or IP.' : '请输入有效的 SCP 服务器主机或 IP。'); return }
    if (!validPort(editor.port.trim())) { setFormError(isEnglish ? 'Port must be 1–65535.' : '端口必须为 1–65535。'); return }
    if (!editor.username.trim()) { setFormError(isEnglish ? 'User Name is required.' : 'User Name 必填。'); return }
    if (editor.isNew && !editor.password) { setFormError(isEnglish ? 'Password is required.' : 'Password 必填。'); return }
    if (editor.password !== editor.confirmPassword) { setFormError(isEnglish ? 'Password and Confirm Password must match.' : 'Password 与 Confirm Password 必须一致。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `SCP server profile “${name}” created (not yet committed).` : `已创建 SCP 服务器配置文件“${name}”（尚未提交）。`) : (isEnglish ? `SCP server profile “${name}” saved (not yet committed).` : `已保存 SCP 服务器配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete SCP Server Profile' : '删除 SCP 服务器配置文件', message: selectedRows.length === 1 ? (isEnglish ? `Delete SCP server profile “${selectedRows[0].name}”?` : `确定删除 SCP 服务器配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected SCP server profiles?` : `确定删除选中的 ${selectedRows.length} 个 SCP 服务器配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} SCP server profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个 SCP 服务器配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Server', 'Port', 'User Name', 'Path', 'Fingerprint']
    const lines = rows.map((row) => [row.name, 'shared', row.server, row.port, row.username, row.path, row.fingerprint].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'scp-server-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 260, render: (row: ScpRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 120, render: () => 'shared' },
    { key: 'server', label: isEnglish ? 'SERVER' : '服务器', width: 240, render: (row: ScpRow) => row.server },
    { key: 'port', label: isEnglish ? 'PORT' : '端口', width: 100, render: (row: ScpRow) => row.port },
    { key: 'username', label: isEnglish ? 'USER NAME' : '用户名', width: 240, render: (row: ScpRow) => row.username }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-scp-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：SCP 服务器配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load SCP server profiles: ' : 'SCP 服务器配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'SCP Server Profile' : 'SCP 服务器配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={600}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-scp-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Server' : '服务器'}><input id="cw-scp-server" className="cwui-input" value={editor.server} placeholder="192.168.1.20" spellCheck={false} onChange={(event) => updateEditor({ server: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Port' : '端口'}><input id="cw-scp-port" className="cwui-input" value={editor.port} maxLength={5} spellCheck={false} onChange={(event) => updateEditor({ port: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'User Name' : '用户名'}><input id="cw-scp-username" className="cwui-input" value={editor.username} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ username: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Password' : '密码'}><input id="cw-scp-password" type="password" className="cwui-input" value={editor.password} autoComplete="new-password" placeholder={editor.isNew ? '' : (isEnglish ? 'Leave blank to keep existing password' : '留空以保留现有密码')} onChange={(event) => updateEditor({ password: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Confirm Password' : '确认密码'}><input id="cw-scp-confirm" type="password" className="cwui-input" value={editor.confirmPassword} autoComplete="new-password" onChange={(event) => updateEditor({ confirmPassword: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Path' : '路径'}><input id="cw-scp-path" className="cwui-input" value={editor.path} spellCheck={false} onChange={(event) => updateEditor({ path: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Fingerprint' : '指纹'}><input id="cw-scp-fingerprint" className="cwui-input" value={editor.fingerprint} spellCheck={false} onChange={(event) => updateEditor({ fingerprint: event.target.value })} /></CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
