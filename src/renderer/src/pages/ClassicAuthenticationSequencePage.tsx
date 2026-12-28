import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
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

type SeqRow = { entry: XmlElement; key: string; name: string; profiles: string[]; exitOnFailure: boolean; useDomainFind: boolean; useUseridDomain: boolean }
type SeqEditor = { isNew: boolean; originalName: string; name: string; profiles: string[]; exitOnFailure: boolean; useDomainFind: boolean; useUseridDomain: boolean; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readBools(entry: XmlElement): { exitOnFailure: boolean; useDomainFind: boolean; useUseridDomain: boolean } {
  return {
    exitOnFailure: readText(entry, 'exit-sequence-on-failure') === 'yes',
    useDomainFind: readText(entry, 'use-domain-find-profile', 'yes') !== 'no',
    useUseridDomain: readText(entry, 'use-userid-domain') === 'yes'
  }
}
function readProfiles(entry: XmlElement): string[] { return (childOf(entry, 'authentication-profiles')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean) }
function readRow(entry: XmlElement): SeqRow { return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', profiles: readProfiles(entry), ...readBools(entry) } }
function toEditor(row: SeqRow): SeqEditor { return { isNew: false, originalName: row.name, name: row.name, profiles: [...row.profiles], exitOnFailure: row.exitOnFailure, useDomainFind: row.useDomainFind, useUseridDomain: row.useUseridDomain, entry: cloneElement(row.entry) } }
function setBool(entry: XmlElement, tag: string, value: boolean): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  const node = emptyElement(tag); node.text = value ? 'yes' : 'no'; entry.children.push(node)
}
function applySeq(editor: SeqEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setBool(entry, 'exit-sequence-on-failure', editor.exitOnFailure)
  setBool(entry, 'use-domain-find-profile', editor.useDomainFind)
  setBool(entry, 'use-userid-domain', editor.useUseridDomain)
  entry.children = entry.children.filter((child) => child.tag !== 'authentication-profiles')
  if (editor.profiles.length > 0) {
    const profiles = emptyElement('authentication-profiles')
    for (const name of editor.profiles) { const member = emptyElement('member'); member.text = name; profiles.children.push(member) }
    entry.children.push(profiles)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9 ._-]{1,31}$/.test(value) }

export function ClassicAuthenticationSequencePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<SeqRow[]>([])
  const [profiles, setProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<SeqEditor | null>(null)
  const [profileToAdd, setProfileToAdd] = useState('')
  const [profileSelection, setProfileSelection] = useState<string[]>([])
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/authentication-sequence'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'authentication-sequence' }], [])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const emptyIfMissing = (failure: unknown) => { if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }; throw failure }
        const [result, profilesResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: base })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/authentication-profile' })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map(readRow))
        const profilesNode = parseConfigResponse(profilesResult.raw, [{ key: 'shared' }, { key: 'authentication-profile' }])
        setProfiles((profilesNode?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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
    return sorted.filter((row) => [row.name, row.profiles.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', profiles: [], exitOnFailure: false, useDomainFind: true, useUseridDomain: false, entry: null }); setProfileToAdd(profiles[0] ?? ''); setProfileSelection([]); setFormError(''); setDirty(false) }
  const openEdit = (row: SeqRow): void => { setEditor(toEditor(row)); setProfileToAdd(profiles.find((name) => !row.profiles.includes(name)) ?? ''); setProfileSelection([]); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), entry: null })
    setProfileToAdd(profiles.find((name) => !row.profiles.includes(name)) ?? ''); setProfileSelection([]); setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<SeqEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this authentication sequence will be lost on close.' : '当前身份验证序列的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError(''); setProfileSelection([]); setProfileToAdd('')
  }
  const addProfile = (): void => {
    if (!editor || !profileToAdd || editor.profiles.includes(profileToAdd)) return
    const next = [...editor.profiles, profileToAdd]
    updateEditor({ profiles: next })
    setProfileSelection([])
    setProfileToAdd(profiles.find((name) => !next.includes(name)) ?? '')
  }
  const toggleProfileSelection = (name: string, checked: boolean): void => setProfileSelection((current) => checked ? [...new Set([...current, name])] : current.filter((item) => item !== name))
  const allProfilesSelected = Boolean(editor && editor.profiles.length > 0 && profileSelection.length === editor.profiles.length)
  const toggleAllProfiles = (checked: boolean): void => setProfileSelection(checked && editor ? [...editor.profiles] : [])
  const removeSelectedProfiles = (): void => {
    if (!editor || profileSelection.length === 0) return
    const next = editor.profiles.filter((name) => !profileSelection.includes(name))
    updateEditor({ profiles: next })
    setProfileSelection([])
    setProfileToAdd(profiles.find((name) => !next.includes(name)) ?? '')
  }
  const moveSelectedProfile = (direction: 'up' | 'down'): void => {
    if (!editor || profileSelection.length !== 1) return
    const index = editor.profiles.indexOf(profileSelection[0])
    if (index < 0) return
    const target = direction === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= editor.profiles.length) return
    const next = [...editor.profiles]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    updateEditor({ profiles: next })
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an authentication sequence name.' : '请输入身份验证序列名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, spaces, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、空格、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An authentication sequence with this name already exists.' : '已存在同名身份验证序列。'); return }
    if (editor.profiles.length === 0) { setFormError(isEnglish ? 'Add at least one authentication profile.' : '请至少添加一个身份验证配置文件。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applySeq(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Authentication sequence “${name}” created (not yet committed).` : `已创建身份验证序列“${name}”（尚未提交）。`) : (isEnglish ? `Authentication sequence “${name}” saved (not yet committed).` : `已保存身份验证序列“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete Authentication Sequence' : '删除身份验证序列', message: selectedRows.length === 1 ? (isEnglish ? `Delete authentication sequence “${selectedRows[0].name}”?` : `确定删除身份验证序列“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected authentication sequences?` : `确定删除选中的 ${selectedRows.length} 个身份验证序列吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'An authentication sequence may be referenced by authentication profiles or policies.'] : ['删除会写入候选配置，提交后生效。', '身份验证序列可能被身份验证配置文件或策略引用。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} authentication sequence(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个身份验证序列（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Profile List', 'Exit on Failure', 'Use Domain Find Profile', 'Use User-ID Domain']
    const lines = rows.map((row) => [row.name, row.profiles.join('; '), row.exitOnFailure ? 'yes' : 'no', row.useDomainFind ? 'yes' : 'no', row.useUseridDomain ? 'yes' : 'no'].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'authentication-sequences.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 300, render: (row: SeqRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 150, render: () => 'shared' },
    { key: 'profiles', label: isEnglish ? 'PROFILE LIST' : '配置文件列表', width: 600, render: (row: SeqRow) => row.profiles.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-authseq-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：身份验证序列编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load authentication sequences: ' : '身份验证序列读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Authentication Sequence' : '身份验证序列'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={600}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-authseq-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-authseq-exit" type="checkbox" checked={editor.exitOnFailure} onChange={(event) => updateEditor({ exitOnFailure: event.target.checked })} /><span>{isEnglish ? 'Exit the sequence on failed authentication' : '认证失败时退出序列'}</span></label></CwFormRow>
            <CwFormRow label="">
              <fieldset className="cwui-fieldset cwui-device-check-fieldset">
                <legend><label className="cwui-check"><input id="cw-authseq-domain" type="checkbox" checked={editor.useDomainFind} onChange={(event) => updateEditor({ useDomainFind: event.target.checked })} /><span>{isEnglish ? 'Use domain to determine authentication profile' : '使用域确定身份验证配置文件'}</span></label></legend>
                <label className="cwui-check"><input id="cw-authseq-userid" type="checkbox" checked={editor.useUseridDomain} onChange={(event) => updateEditor({ useUseridDomain: event.target.checked })} disabled={!editor.useDomainFind} /><span>{isEnglish ? 'Use User-ID domain to determine authentication profile' : '使用 User-ID 域确定身份验证配置文件'}</span></label>
              </fieldset>
            </CwFormRow>
            <CwFormRow label="">
              <div className="cwui-device-detail-table-wrap">
                <table className="cwui-device-detail-table cwui-device-profile-grid">
                  <thead>
                    <tr>
                      <th className="cwui-device-detail-check"><input type="checkbox" checked={allProfilesSelected} disabled={editor.profiles.length === 0} aria-label={isEnglish ? 'Select all profiles' : '选择所有配置文件'} onChange={(event) => toggleAllProfiles(event.target.checked)} /></th>
                      <th>{isEnglish ? 'AUTHENTICATION PROFILES' : '身份验证配置文件'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editor.profiles.length === 0 ? (
                      <tr><td colSpan={2} className="cwui-device-detail-empty">{isEnglish ? 'No authentication profiles selected.' : '尚未选择身份验证配置文件。'}</td></tr>
                    ) : editor.profiles.map((name) => (
                      <tr key={name}>
                        <td className="cwui-device-detail-check"><input type="checkbox" checked={profileSelection.includes(name)} aria-label={name} onChange={(event) => toggleProfileSelection(name, event.target.checked)} /></td>
                        <td>{name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="cwui-device-detail-toolbar">
                  <select id="cw-authseq-profile-select" className="cwui-select" value={profileToAdd} aria-label={isEnglish ? 'Profile to add' : '要添加的配置文件'} onChange={(event) => setProfileToAdd(event.target.value)}>
                    <option value="" />
                    {profiles.filter((name) => !editor.profiles.includes(name)).map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <button id="cw-authseq-add-profile" type="button" className="cwui-btn" onClick={addProfile} disabled={!profileToAdd}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  <button id="cw-authseq-delete-profile" type="button" className="cwui-btn" onClick={removeSelectedProfiles} disabled={profileSelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                  <button id="cw-authseq-move-up" type="button" className="cwui-btn" onClick={() => moveSelectedProfile('up')} disabled={profileSelection.length !== 1 || editor.profiles.indexOf(profileSelection[0]) <= 0}><ArrowUp size={12} />{isEnglish ? 'Move Up' : '上移'}</button>
                  <button id="cw-authseq-move-down" type="button" className="cwui-btn" onClick={() => moveSelectedProfile('down')} disabled={profileSelection.length !== 1 || editor.profiles.indexOf(profileSelection[0]) < 0 || editor.profiles.indexOf(profileSelection[0]) >= editor.profiles.length - 1}><ArrowDown size={12} />{isEnglish ? 'Move Down' : '下移'}</button>
                </div>
              </div>
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
