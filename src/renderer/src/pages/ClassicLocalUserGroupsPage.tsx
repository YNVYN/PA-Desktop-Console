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
import './ClassicDeviceDetail.css'

type GroupRow = { entry: XmlElement; key: string; name: string; users: string[] }
type GroupEditor = { isNew: boolean; originalName: string; name: string; users: string[]; allLocal: boolean; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readUsers(entry: XmlElement): string[] { return (childOf(entry, 'user')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean) }
function readRow(entry: XmlElement): GroupRow { return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', users: readUsers(entry) } }
function applyGroup(editor: GroupEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => child.tag !== 'user')
  if (editor.users.length > 0) {
    const user = emptyElement('user')
    for (const name of editor.users) { const member = emptyElement('member'); member.text = name; user.children.push(member) }
    entry.children.push(user)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9 ._-]{1,31}$/.test(value) }

export function ClassicLocalUserGroupsPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<GroupRow[]>([])
  const [localUsers, setLocalUsers] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<GroupEditor | null>(null)
  const [userSelection, setUserSelection] = useState<string[]>([])
  const [userToAdd, setUserToAdd] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/local-user-database/user-group'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'local-user-database' }, { key: 'user-group' }], [])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const emptyIfMissing = (failure: unknown) => { if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }; throw failure }
        const [result, usersResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: base })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/local-user-database/user' })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map(readRow))
        const usersNode = parseConfigResponse(usersResult.raw, [{ key: 'shared' }, { key: 'local-user-database' }, { key: 'user' }])
        setLocalUsers((usersNode?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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
    return sorted.filter((row) => [row.name, row.users.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', users: [], allLocal: false, entry: null }); setUserSelection([]); setUserToAdd(localUsers[0] ?? ''); setFormError(''); setDirty(false) }
  const openEdit = (row: GroupRow): void => { setEditor({ isNew: false, originalName: row.name, name: row.name, users: [...row.users], allLocal: localUsers.length > 0 && localUsers.every((user) => row.users.includes(user)), entry: cloneElement(row.entry) }); setUserSelection([]); setUserToAdd(localUsers.find((user) => !row.users.includes(user)) ?? ''); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), users: [...row.users], allLocal: false, entry: null })
    setUserSelection([]); setUserToAdd(localUsers.find((user) => !row.users.includes(user)) ?? '')
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<GroupEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const toggleAll = (checked: boolean): void => { updateEditor({ allLocal: checked, users: checked ? [...localUsers] : [] }); setUserSelection([]); setUserToAdd(checked ? '' : localUsers[0] ?? '') }
  const availableUsers = editor ? localUsers.filter((name) => !editor.users.includes(name)) : []
  const toggleUserSelection = (name: string, checked: boolean): void => setUserSelection((current) => checked ? [...new Set([...current, name])] : current.filter((item) => item !== name))
  const allUsersSelected = Boolean(editor && editor.users.length > 0 && userSelection.length === editor.users.length)
  const toggleAllUserSelection = (checked: boolean): void => setUserSelection(checked && editor ? [...editor.users] : [])
  const addEditorUser = (): void => {
    if (!editor || editor.allLocal || !userToAdd || editor.users.includes(userToAdd)) return
    const next = [...editor.users, userToAdd]
    updateEditor({ users: next, allLocal: false })
    setUserSelection([])
    setUserToAdd(localUsers.find((name) => !next.includes(name)) ?? '')
  }
  const removeSelectedUsers = (): void => {
    if (!editor || editor.allLocal || userSelection.length === 0) return
    updateEditor({ users: editor.users.filter((name) => !userSelection.includes(name)), allLocal: false })
    setUserSelection([])
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this local user group will be lost on close.' : '当前本地用户组的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError(''); setUserSelection([]); setUserToAdd('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a local user group name.' : '请输入本地用户组名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, spaces, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、空格、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A local user group with this name already exists.' : '已存在同名本地用户组。'); return }
    if (editor.users.length === 0) { setFormError(isEnglish ? 'Select at least one local user.' : '请至少选择一个本地用户。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyGroup(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Local user group “${name}” created (not yet committed).` : `已创建本地用户组“${name}”（尚未提交）。`) : (isEnglish ? `Local user group “${name}” saved (not yet committed).` : `已保存本地用户组“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete Local User Group' : '删除本地用户组', message: selectedRows.length === 1 ? (isEnglish ? `Delete local user group “${selectedRows[0].name}”?` : `确定删除本地用户组“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected local user groups?` : `确定删除选中的 ${selectedRows.length} 个本地用户组吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} local user group(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个本地用户组（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Users']; const lines = rows.map((row) => [row.name, row.users.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'local-user-groups.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 300, render: (row: GroupRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 150, render: () => 'shared' },
    { key: 'users', label: isEnglish ? 'LOCAL USERS' : '本地用户', width: 600, render: (row: GroupRow) => row.users.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-usergroups-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：本地用户组编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load local user groups: ' : '本地用户组读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Local User Group' : '本地用户组'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={400}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-usergroup-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-usergroup-all" type="checkbox" checked={editor.allLocal} onChange={(event) => toggleAll(event.target.checked)} /><span>{isEnglish ? 'All Local Users' : '所有本地用户'}</span></label></CwFormRow>
            <CwFormRow label="">
              <div className="cwui-device-detail-table-wrap">
                <table className="cwui-device-detail-table cwui-device-user-grid">
                  <thead>
                    <tr>
                      <th className="cwui-device-detail-check"><input type="checkbox" checked={editor.allLocal || allUsersSelected} disabled={editor.allLocal || editor.users.length === 0} aria-label={isEnglish ? 'Select all users' : '选择所有用户'} onChange={(event) => toggleAllUserSelection(event.target.checked)} /></th>
                      <th>{isEnglish ? 'USER' : '用户'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editor.users.length === 0 ? (
                      <tr><td colSpan={2} className="cwui-device-detail-empty">{isEnglish ? 'No local users selected.' : '尚未选择本地用户。'}</td></tr>
                    ) : editor.users.map((name) => (
                      <tr key={name}>
                        <td className="cwui-device-detail-check"><input type="checkbox" checked={editor.allLocal || userSelection.includes(name)} disabled={editor.allLocal} aria-label={name} onChange={(event) => toggleUserSelection(name, event.target.checked)} /></td>
                        <td>{name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="cwui-device-detail-toolbar">
                  <select id="cw-usergroup-user-select" className="cwui-select" value={userToAdd} disabled={editor.allLocal || availableUsers.length === 0} aria-label={isEnglish ? 'User to add' : '要添加的用户'} onChange={(event) => setUserToAdd(event.target.value)}>
                    <option value="">{isEnglish ? 'Select user...' : '选择用户...'}</option>
                    {availableUsers.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <button id="cw-usergroup-add-user" type="button" className="cwui-btn" onClick={addEditorUser} disabled={editor.allLocal || !userToAdd}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  <button id="cw-usergroup-delete-user" type="button" className="cwui-btn" onClick={removeSelectedUsers} disabled={editor.allLocal || userSelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                </div>
              </div>
            </CwFormRow>
            {localUsers.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No local users exist under Device > Local User Database > Users.' : 'Device > Local User Database > Users 中还没有本地用户。'}</div> : null}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
