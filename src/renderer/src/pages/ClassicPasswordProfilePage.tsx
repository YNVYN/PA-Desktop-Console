import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy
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

type PwRow = { entry: XmlElement; key: string; name: string; expirationPeriod: string; warningPeriod: string; loginCount: string; gracePeriod: string }
type PwEditor = { isNew: boolean; originalName: string; name: string; expirationPeriod: string; warningPeriod: string; loginCount: string; gracePeriod: string; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readRow(entry: XmlElement): PwRow {
  const change = childOf(entry, 'password-change')
  return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', expirationPeriod: readText(change, 'expiration-period', '0') || '0', warningPeriod: readText(change, 'expiration-warning-period', '0') || '0', loginCount: readText(change, 'post-expiration-admin-login-count', '0') || '0', gracePeriod: readText(change, 'post-expiration-grace-period', '0') || '0' }
}
function toEditor(row: PwRow): PwEditor { return { isNew: false, originalName: row.name, name: row.name, expirationPeriod: row.expirationPeriod, warningPeriod: row.warningPeriod, loginCount: row.loginCount, gracePeriod: row.gracePeriod, entry: cloneElement(row.entry) } }
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function applyProfile(editor: PwEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => child.tag !== 'password-change')
  const change = emptyElement('password-change')
  setLeaf(change, 'expiration-period', editor.expirationPeriod.trim())
  setLeaf(change, 'expiration-warning-period', editor.warningPeriod.trim())
  setLeaf(change, 'post-expiration-admin-login-count', editor.loginCount.trim())
  setLeaf(change, 'post-expiration-grace-period', editor.gracePeriod.trim())
  entry.children.push(change)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z][A-Za-z0-9._-]{0,30}$/.test(value) }
function validNumber(value: string, min: number, max: number): boolean { return /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max }
function optionSummary(row: PwRow): string {
  return `Expire: ${row.expirationPeriod}d, Warn: ${row.warningPeriod}d, Logins: ${row.loginCount}, Grace: ${row.gracePeriod}d`
}

export function ClassicPasswordProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<PwRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<PwEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/mgt-config/password-profile'
  const steps: PathStep[] = useMemo(() => [{ key: 'mgt-config' }, { key: 'password-profile' }], [])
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
    return sorted.filter((row) => [row.name, row.expirationPeriod, row.warningPeriod, row.loginCount, row.gracePeriod].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', expirationPeriod: '0', warningPeriod: '0', loginCount: '0', gracePeriod: '0', entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: PwRow): void => { setEditor(toEditor(row)); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<PwEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this password profile will be lost on close.' : '当前密码配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a password profile name.' : '请输入密码配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name must start with a letter and may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称必须以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A password profile with this name already exists.' : '已存在同名密码配置文件。'); return }
    if (!validNumber(editor.expirationPeriod, 0, 365)) { setFormError(isEnglish ? 'Required Password Change Period must be 0–365 days.' : '密码修改周期必须为 0–365 天。'); return }
    if (!validNumber(editor.warningPeriod, 0, 30)) { setFormError(isEnglish ? 'Expiration Warning Period must be 0–30 days.' : '到期提醒周期必须为 0–30 天。'); return }
    if (!validNumber(editor.loginCount, 0, 3)) { setFormError(isEnglish ? 'Post Expiration Admin Login Count must be 0–3.' : '到期后管理员登录次数必须为 0–3。'); return }
    if (!validNumber(editor.gracePeriod, 0, 30)) { setFormError(isEnglish ? 'Post Expiration Grace Period must be 0–30 days.' : '到期后宽限期必须为 0–30 天。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Password profile “${name}” created (not yet committed).` : `已创建密码配置文件“${name}”（尚未提交）。`) : (isEnglish ? `Password profile “${name}” saved (not yet committed).` : `已保存密码配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete Password Profile' : '删除密码配置文件', message: selectedRows.length === 1 ? (isEnglish ? `Delete password profile “${selectedRows[0].name}”?` : `确定删除密码配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected password profiles?` : `确定删除选中的 ${selectedRows.length} 个密码配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'A password profile may be referenced by administrators or admin roles.'] : ['删除会写入候选配置，提交后生效。', '密码配置文件可能被管理员或管理角色引用。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} password profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个密码配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 300, render: (row: PwRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'options', label: isEnglish ? 'OPTIONS' : '选项', width: 600, render: (row: PwRow) => optionSummary(row) }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 }
  ]

  return (
    <div className="cwui-page cwui-pwprof-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：密码配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load password profiles: ' : '密码配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Password Profiles' : '密码配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={480}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-pwprof-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Required Password Change Period (days)' : '要求的密码修改周期（天）'}><input id="cw-pwprof-expire" className="cwui-input" value={editor.expirationPeriod} maxLength={3} spellCheck={false} onChange={(event) => updateEditor({ expirationPeriod: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Expiration Warning Period (days)' : '到期提醒周期（天）'}><input id="cw-pwprof-warning" className="cwui-input" value={editor.warningPeriod} maxLength={2} spellCheck={false} onChange={(event) => updateEditor({ warningPeriod: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Post Expiration Admin Login Count' : '到期后管理员登录次数'}><input id="cw-pwprof-logins" className="cwui-input" value={editor.loginCount} maxLength={1} spellCheck={false} onChange={(event) => updateEditor({ loginCount: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Post Expiration Grace Period (days)' : '到期后宽限期（天）'}><input id="cw-pwprof-grace" className="cwui-input" value={editor.gracePeriod} maxLength={2} spellCheck={false} onChange={(event) => updateEditor({ gracePeriod: event.target.value })} /></CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
