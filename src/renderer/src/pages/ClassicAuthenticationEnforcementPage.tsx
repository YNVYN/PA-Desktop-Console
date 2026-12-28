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
const METHODS = ['no-captive-portal', 'browser-challenge', 'web-form'] as const
type Method = (typeof METHODS)[number]
type Location = 'vsys' | 'shared'
type AuthObjRow = { entry: XmlElement; key: string; name: string; location: Location; method: string; profile: string; message: string }
type AuthObjEditor = { isNew: boolean; originalName: string; originalLocation: Location; name: string; location: Location; method: Method; profile: string; message: string; entry: XmlElement | null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readObj(entry: XmlElement, location: Location): AuthObjRow {
  return { entry, key: `${location}:${entry.attributes.name ?? ''}`, name: entry.attributes.name ?? '', location, method: readText(entry, 'authentication-method', 'no-captive-portal'), profile: readText(entry, 'authentication-profile'), message: readText(entry, 'message') }
}
function applyObj(editor: AuthObjEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['authentication-method', 'authentication-profile', 'message'].includes(child.tag))
  if (editor.method) { const method = emptyElement('authentication-method'); method.text = editor.method; entry.children.push(method) }
  if (editor.profile.trim()) { const profile = emptyElement('authentication-profile'); profile.text = editor.profile.trim(); entry.children.push(profile) }
  if (editor.message.trim()) { const message = emptyElement('message'); message.text = editor.message.trim(); entry.children.push(message) }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9 ._-]{1,31}$/.test(value) }

export function ClassicAuthenticationEnforcementPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [rowsAll, setRowsAll] = useState<AuthObjRow[]>([])
  const [profiles, setProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<AuthObjEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const vsysBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/authentication-object`
  const sharedBase = '/config/shared/authentication-object'
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const vsysSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'authentication-object' }]
        const sharedSteps: PathStep[] = [{ key: 'shared' }, { key: 'authentication-object' }]
        const [vsysResult, sharedResult, profilesResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: vsysBase })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: sharedBase })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/authentication-profile' })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const vsysNode = parseConfigResponse(vsysResult.raw, vsysSteps)
        const sharedNode = parseConfigResponse(sharedResult.raw, sharedSteps)
        const vsysRows = (vsysNode?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry) => readObj(entry, 'vsys'))
        const sharedRows = (sharedNode?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry) => readObj(entry, 'shared'))
        setRowsAll([...vsysRows, ...sharedRows])
        const profilesNode = parseConfigResponse(profilesResult.raw, [{ key: 'shared' }, { key: 'authentication-profile' }])
        setProfiles((profilesNode?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setRowsAll([])
        else { setError(messageOf(loadError)); setRowsAll([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [reloadKey, sharedBase, vsysBase, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...rowsAll].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }) || left.location.localeCompare(right.location))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.location, row.method, row.profile, row.message].join(' ').toLowerCase().includes(needle))
  }, [query, rowsAll])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', originalLocation: 'vsys', name: '', location: 'vsys', method: 'no-captive-portal', profile: '', message: '', entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: AuthObjRow): void => { setEditor({ isNew: false, originalName: row.name, originalLocation: row.location, name: row.name, location: row.location, method: (row.method as Method) ?? 'no-captive-portal', profile: row.profile, message: row.message, entry: cloneElement(row.entry) }); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ isNew: true, originalName: '', originalLocation: 'vsys', name: uniqueCopyName(row.name, rowsAll.filter((item) => item.location === 'vsys').map((item) => item.name), 31), location: 'vsys', method: (row.method as Method) ?? 'no-captive-portal', profile: row.profile, message: row.message, entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<AuthObjEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this authentication enforcement object will be lost on close.' : '当前身份验证强制对象的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an object name.' : '请输入对象名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, spaces, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、空格、点、下划线和短横线。'); return }
    if (editor.isNew) {
      const targetLocation = editor.location
      if (rowsAll.some((row) => row.location === targetLocation && row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An object with this name already exists in this location.' : '该位置已存在同名对象。'); return }
    }
    if (editor.message.length > 3200) { setFormError(isEnglish ? 'Message can be up to 3200 characters.' : '消息最多 3200 个字符。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyObj(editor)
      const base = editor.location === 'shared' ? sharedBase : vsysBase
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Authentication enforcement “${name}” created (not yet committed).` : `已创建身份验证强制对象“${name}”（尚未提交）。`) : (isEnglish ? `Authentication enforcement “${name}” saved (not yet committed).` : `已保存身份验证强制对象“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete Authentication Enforcement' : '删除身份验证强制对象', message: selectedRows.length === 1 ? (isEnglish ? `Delete “${selectedRows[0].name}” (${selectedRows[0].location})?` : `确定删除“${selectedRows[0].name}”（${selectedRows[0].location}）吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected authentication enforcement objects?` : `确定删除选中的 ${selectedRows.length} 个身份验证强制对象吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Deleting an object referenced by an authentication policy can break that policy.'] : ['删除会写入候选配置，提交后生效。', '删除被认证策略引用的对象可能导致该策略失效。'], danger: true })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        const base = row.location === 'shared' ? sharedBase : vsysBase
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} authentication enforcement object(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个身份验证强制对象（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Authentication Method', 'Authentication Profile', 'Message']
    const lines = rows.map((row) => [row.name, row.location, row.method, row.profile, row.message].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'authentication-enforcement-objects.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 306, render: (row: AuthObjRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 306, render: (row: AuthObjRow) => row.location },
    { key: 'method', label: isEnglish ? 'AUTHENTICATION METHOD' : '身份验证方法', width: 306, render: (row: AuthObjRow) => row.method },
    { key: 'profile', label: isEnglish ? 'AUTHENTICATION PROFILE' : '身份验证配置文件', width: 306, render: (row: AuthObjRow) => row.profile || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-authenf-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：身份验证强制编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load authentication enforcement objects: ' : '身份验证强制对象读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Authentication Enforcement' : '身份验证强制'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={480}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-authenf-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Method' : '身份验证方法'}>
              <select id="cw-authenf-method" className="cwui-select" value={editor.method} onChange={(event) => updateEditor({ method: event.target.value as Method })}>
                {METHODS.map((method) => <option key={method} value={method}>{method}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Profile' : '身份验证配置文件'}>
              <select id="cw-authenf-profile" className="cwui-select" value={editor.profile} onChange={(event) => updateEditor({ profile: event.target.value })}>
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {[...new Set([...(editor.profile ? [editor.profile] : []), ...profiles])].map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Message' : '消息'}><textarea id="cw-authenf-message" className="cwui-input cwui-textarea" value={editor.message} maxLength={3200} spellCheck={false} onChange={(event) => updateEditor({ message: event.target.value })} /></CwFormRow>
            {editor.isNew ? <CwFormRow label={isEnglish ? 'Location' : '位置'}><select id="cw-authenf-location" className="cwui-select" value={editor.location} onChange={(event) => updateEditor({ location: event.target.value as Location })}><option value="vsys">{vsysName}</option><option value="shared">shared</option></select></CwFormRow> : null}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
