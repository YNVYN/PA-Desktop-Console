import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  escapeXmlText,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceAdmin.css'

const BASE = '/config/shared/local-user-database/user'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'local-user-database' }, { key: 'user' }]

type LocalUserRow = { entry: XmlElement; key: string; name: string; enabled: boolean; hasHash: boolean }
type LocalUserEditor = {
  isNew: boolean
  originalName: string
  name: string
  mode: 'password' | 'hash'
  password: string
  confirm: string
  hash: string
  enabled: boolean
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function readEnabled(entry: XmlElement): boolean {
  return (childOf(entry, 'disabled')?.text ?? '').trim().toLowerCase() !== 'yes'
}
export async function generatePanosPhash(username: string, password: string): Promise<string> {
  const command = `<request><password-hash><username>${escapeXmlText(username)}</username><password>${escapeXmlText(password)}</password></password-hash></request>`
  const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
  const matches = result.raw.match(/(\$[0-9a-zA-Z]+\$[^<\s]+)/g)
  const phash = matches?.find((item) => item.split('$').length >= 4)
  if (!phash) throw new Error('设备未返回密码哈希（phash）')
  return phash
}

export function ClassicLocalUsersPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [rows, setRows] = useState<LocalUserRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<LocalUserEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch((failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        })
        if (cancelled) return
        const node = parseConfigResponse(result.raw, STEPS)
        const parsed = (node?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((entry) => ({
            entry,
            key: entry.attributes.name ?? '',
            name: entry.attributes.name ?? '',
            enabled: readEnabled(entry),
            hasHash: Boolean((childOf(entry, 'phash')?.text ?? '').trim())
          }))
        setRows(parsed.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true })))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setRows([])
        else {
          setError(messageOf(loadError))
          setRows([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [reloadKey])

  const visibleRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => !needle || `${row.name} ${row.enabled ? 'enabled yes' : 'disabled no'}`.toLowerCase().includes(needle))
  }, [query, rows])
  const selectedRows = useMemo(() => visibleRows.filter((row) => selectedKeys.includes(row.key)), [selectedKeys, visibleRows])
  const hasSelection = selectedRows.length > 0
  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', mode: 'password', password: '', confirm: '', hash: '', enabled: true, entry: null }); setFormError('') }
  const openEdit = (row: LocalUserRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, mode: 'password', password: '', confirm: '', hash: '', enabled: row.enabled, entry: cloneElement(row.entry) })
    setFormError('')
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({
      isNew: true,
      originalName: '',
      name: uniqueCopyName(row.name, rows.map((item) => item.name), 63),
      mode: 'password',
      password: '',
      confirm: '',
      hash: '',
      enabled: row.enabled,
      entry: null
    })
    setFormError('')
  }
  const updateEditor = (patch: Partial<LocalUserEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setFormError('') }
  const requestClose = (): void => { if (saving) return; setEditor(null); setFormError('') }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a name.' : '请输入名称。'); return }
    if (!/^[A-Za-z0-9._@-]{1,63}$/.test(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, digits, dots, underscores, @ or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线、@ 和短横线。'); return }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A local user with this name already exists.' : '已存在同名本地用户。'); return }
    if (editor.mode === 'password') {
      if (editor.password !== editor.confirm) { setFormError(isEnglish ? 'The passwords do not match.' : '两次输入的密码不一致。'); return }
      if (!editor.isNew && !editor.password) {
        // Keep the existing password hash when the password fields are blank.
      } else if (!editor.password) { setFormError(isEnglish ? 'Enter a password.' : '请输入密码。'); return }
    } else if (!editor.isNew && !editor.hash.trim()) {
      // Keep the existing password hash when the hash field is blank.
    } else if (!editor.hash.trim()) { setFormError(isEnglish ? 'Enter a password hash.' : '请输入密码哈希。'); return }
    setSaving(true)
    setFormError('')
    try {
      let phash: string | null = null
      if (editor.mode === 'password' && editor.password) phash = await generatePanosPhash(name, editor.password)
      if (editor.mode === 'hash' && editor.hash.trim()) phash = editor.hash.trim()
      const entry = editor.isNew ? emptyElement('entry', { name }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
      entry.attributes.name = name
      if (phash) {
        entry.children = entry.children.filter((child) => child.tag !== 'phash')
        const hashNode = emptyElement('phash')
        hashNode.text = phash
        entry.children.push(hashNode)
      }
      entry.children = entry.children.filter((child) => child.tag !== 'disabled')
      if (!editor.enabled) {
        const disabled = emptyElement('disabled')
        disabled.text = 'yes'
        entry.children.push(disabled)
      }
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? (isEnglish ? `Local user “${name}” created (not yet committed).` : `已创建本地用户“${name}”（尚未提交）。`)
        : (isEnglish ? `Local user “${name}” saved (not yet committed).` : `已保存本地用户“${name}”（尚未提交）。`), 'success')
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Local User' : '删除本地用户',
      message: selectedRows.length === 1
        ? (isEnglish ? `Delete local user “${selectedRows[0].name}”?` : `确定删除本地用户“${selectedRows[0].name}”吗？`)
        : (isEnglish ? `Delete ${selectedRows.length} selected local users?` : `确定删除选中的 ${selectedRows.length} 个本地用户吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${selectedRows.length} local user(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个本地用户（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Enabled']
    const lines = visibleRows.map((row) => [row.name, 'shared', row.enabled ? 'Yes' : 'No'].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'local-users.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 260, render: (row: LocalUserRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 180, render: () => 'shared' },
    { key: 'enabled', label: isEnglish ? 'ENABLED' : '启用', width: 160, render: (row: LocalUserRow) => row.enabled ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否') }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-localusers-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：本地用户编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load local users: ' : '本地用户读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={visibleRows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={visibleRows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Local User' : '本地用户'}
          isEnglish={isEnglish}
          onCancel={requestClose}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          help={false}
          width={500}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-localuser-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Mode' : '模式'}>
              <select id="cw-localuser-mode" className="cwui-select" value={editor.mode} onChange={(event) => updateEditor({ mode: event.target.value as LocalUserEditor['mode'] })}>
                <option value="password">{isEnglish ? 'Password' : '密码'}</option>
                <option value="hash">{isEnglish ? 'Password Hash' : '密码哈希'}</option>
              </select>
            </CwFormRow>
            {editor.mode === 'password' ? (
              <>
                <CwFormRow label={isEnglish ? 'Password' : '密码'}>
                  <input id="cw-localuser-password" type="password" className="cwui-input" value={editor.password} maxLength={255} autoComplete="new-password" placeholder={editor.isNew ? undefined : (isEnglish ? 'Leave blank to keep current password' : '留空保持当前密码')} onChange={(event) => updateEditor({ password: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Confirm Password' : '确认密码'}>
                  <input id="cw-localuser-confirm" type="password" className="cwui-input" value={editor.confirm} maxLength={255} autoComplete="new-password" onChange={(event) => updateEditor({ confirm: event.target.value })} />
                </CwFormRow>
              </>
            ) : (
              <CwFormRow label={isEnglish ? 'Password Hash' : '密码哈希'}>
                <input id="cw-localuser-hash" className="cwui-input" value={editor.hash} spellCheck={false} autoComplete="off" placeholder={editor.isNew ? '' : (isEnglish ? 'Leave blank to keep current hash' : '留空保持当前哈希')} onChange={(event) => updateEditor({ hash: event.target.value })} />
              </CwFormRow>
            )}
            <CwFormRow label={isEnglish ? 'Enable' : '启用'}>
              <label className="cwui-check"><input id="cw-localuser-enabled" type="checkbox" checked={editor.enabled} onChange={(event) => updateEditor({ enabled: event.target.checked })} /><span>{isEnglish ? 'Enable' : '启用'}</span></label>
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
