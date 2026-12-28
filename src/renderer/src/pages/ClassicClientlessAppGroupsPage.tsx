import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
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
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkRoutingProxy.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31
const MAX_MEMBERS = 200

interface ClientlessGroupRow {
  entry: XmlElement
  name: string
  members: string[]
}

interface ClientlessGroupEditor {
  isNew: boolean
  originalName: string
  name: string
  members: string[]
  entry: XmlElement | null
}

function membersOf(entry: XmlElement): string[] {
  return (entry.children.find((child) => child.tag === 'members')?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readRow(entry: XmlElement): ClientlessGroupRow {
  return { entry, name: entry.attributes.name ?? '', members: membersOf(entry) }
}

function escapePredicate(value: string): string {
  return value.replace(/'/g, '&apos;')
}

export function ClassicClientlessAppGroupsPage(): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/clientless-app-group`
  const appsXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/clientless-app`
  const groupSteps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'global-protect' },
    { key: 'clientless-app-group' }
  ], [vsysName])
  const appSteps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'global-protect' },
    { key: 'clientless-app' }
  ], [vsysName])

  const [rows, setRows] = useState<ClientlessGroupRow[]>([])
  const [clientlessApps, setClientlessApps] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ClientlessGroupEditor | null>(null)
  const [memberSelection, setMemberSelection] = useState<number[]>([])
  const [memberChoice, setMemberChoice] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [groupResult, appsResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          window.pa.executeRawApi({ action: 'get', xpath: appsXPath })
            .then((response) => (response.ok ? response.data : null))
            .catch(() => null)
        ])
        if (cancelled) return
        const node = parseConfigResponse(groupResult.raw, groupSteps)
        setRows((node?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map(readRow)
          .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true })))
        const appsNode = appsResult ? parseConfigResponse(appsResult.raw, appSteps) : null
        setClientlessApps((appsNode?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((child) => child.attributes.name ?? '')
          .sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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
    return () => {
      cancelled = true
    }
  }, [appsXPath, appSteps, baseXPath, groupSteps, reloadKey])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => !needle || [row.name, row.members.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [query, rows])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', members: [], entry: null })
    setMemberSelection([])
    setMemberChoice('')
    setFormError('')
  }

  const openEdit = (row: ClientlessGroupRow): void => {
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      members: [...row.members],
      entry: cloneElement(row.entry)
    })
    setMemberSelection([])
    setMemberChoice('')
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<ClientlessGroupEditor>): void => {
    setEditor((current) => current ? { ...current, ...patch } : current)
    setFormError('')
  }

  const availableApps = useMemo(() => {
    if (!editor) return []
    return [...new Set([...clientlessApps, ...editor.members])]
      .filter((name) => !editor.members.includes(name))
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
  }, [clientlessApps, editor])

  const toggleMember = (index: number, checked: boolean): void => {
    setMemberSelection((current) => checked
      ? [...new Set([...current, index])]
      : current.filter((item) => item !== index))
  }

  const toggleAllMembers = (checked: boolean): void => {
    if (!editor) return
    setMemberSelection(checked ? editor.members.map((_, index) => index) : [])
  }

  const addMember = (): void => {
    if (!editor || !memberChoice) return
    if (editor.members.includes(memberChoice)) return
    if (editor.members.length >= MAX_MEMBERS) {
      setFormError(isEnglish ? `At most ${MAX_MEMBERS} applications can be selected.` : `最多可选择 ${MAX_MEMBERS} 个应用程序。`)
      return
    }
    const next = [...editor.members, memberChoice]
    updateEditor({ members: next })
    setMemberChoice('')
    setMemberSelection([next.length - 1])
  }

  const removeSelectedMembers = (): void => {
    if (!editor || memberSelection.length === 0) return
    const remove = new Set(memberSelection)
    updateEditor({ members: editor.members.filter((_, index) => !remove.has(index)) })
    setMemberSelection([])
  }

  const moveSelectedMember = (delta: -1 | 1): void => {
    if (!editor || memberSelection.length !== 1) return
    const index = memberSelection[0]
    const target = index + delta
    if (target < 0 || target >= editor.members.length) return
    const next = [...editor.members]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    updateEditor({ members: next })
    setMemberSelection([target])
  }

  const applyEditor = (draft: ClientlessGroupEditor): XmlElement => {
    const updated = draft.isNew
      ? emptyElement('entry', { name: draft.name.trim() })
      : cloneElement(draft.entry ?? emptyElement('entry', { name: draft.originalName }))
    updated.attributes.name = draft.name.trim()
    updated.children = updated.children.filter((child) => child.tag !== 'members')
    if (draft.members.length > 0) {
      const members = emptyElement('members')
      for (const member of draft.members) {
        const node = emptyElement('member')
        node.text = member
        members.children.push(node)
      }
      updated.children.push(members)
    }
    return updated
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a group name.' : '请输入组名称。')
      return
    }
    if (name.length > MAX_NAME) {
      setFormError(isEnglish ? `The group name can be up to ${MAX_NAME} characters.` : `组名称最多 ${MAX_NAME} 个字符。`)
      return
    }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A group with this name already exists.' : '已存在同名组。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const updated = applyEditor(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(updated) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${escapePredicate(editor.originalName)}']`, element: serializeElement(updated) }))
      notify(isEnglish ? `Clientless application group “${name}” saved (not yet committed).` : `已保存无客户端应用程序组“${name}”（尚未提交）。`, 'success')
      setEditor(null)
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
      title: isEnglish ? 'Delete Clientless Application Group' : '删除无客户端应用程序组',
      message: selectedRows.length === 1
        ? isEnglish ? `Delete clientless application group “${selectedRows[0].name}”?` : `确定删除无客户端应用程序组“${selectedRows[0].name}”吗？`
        : isEnglish ? `Delete ${selectedRows.length} selected clientless application groups?` : `确定删除选中的 ${selectedRows.length} 个无客户端应用程序组吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${escapePredicate(row.name)}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} clientless application group(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个无客户端应用程序组（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const cloneSelected = async (): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const source = selectedRows[0]
    const name = uniqueCopyName(source.name, rows.map((row) => row.name), MAX_NAME)
    try {
      const copied = cloneElement(source.entry)
      copied.attributes.name = name
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: baseXPath, element: serializeElement(copied) }))
      notify(isEnglish ? `Cloned “${source.name}” as “${name}” (not yet committed).` : `已将“${source.name}”克隆为“${name}”（尚未提交）。`, 'success')
      setSelectedKeys([name])
      reload()
    } catch (cloneError) {
      notify(`${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Applications']
    const lines = rows.map((row) => [row.name, vsysName, row.members.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'clientless-app-groups.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    {
      key: 'name',
      label: isEnglish ? 'NAME' : '名称',
      width: 260,
      render: (row: ClientlessGroupRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button>
    },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 180, render: () => vsysName },
    { key: 'apps', label: isEnglish ? 'APPLICATIONS' : '应用程序', width: 560, render: (row: ClientlessGroupRow) => row.members.length > 0 ? row.members.join(', ') : '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => void cloneSelected(), disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const allMembersSelected = Boolean(editor?.members.length) && memberSelection.length === editor?.members.length

  return (
    <div className="cwui-page cwui-clientless-groups-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：无客户端应用程序组编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load clientless application groups: ' : '无客户端应用程序组读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={filteredRows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={filteredRows}
        rowKey={(row) => row.name}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Clientless Application Group' : '无客户端应用程序组'}
          isEnglish={isEnglish}
          onCancel={closeEditor}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={500}
        >
          <div className="cwui-form cwui-cpg-dialog">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-cpg-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={MAX_NAME} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <div className="cwui-cpg-table-wrap">
              <table className="cwui-cpg-table">
                <thead>
                  <tr>
                    <th className="cwui-cpg-check"><input type="checkbox" checked={allMembersSelected} aria-label={isEnglish ? 'Select all applications' : '全选应用程序'} onChange={(event) => toggleAllMembers(event.target.checked)} /></th>
                    <th>{isEnglish ? 'APPLICATIONS' : '应用程序'}</th>
                  </tr>
                </thead>
                <tbody>
                  {editor.members.length === 0 ? (
                    <tr><td colSpan={2} className="cwui-cpg-empty">{isEnglish ? 'No applications selected.' : '尚未选择应用程序。'}</td></tr>
                  ) : editor.members.map((member, index) => (
                    <tr key={`${member}-${index}`} className={memberSelection.includes(index) ? 'is-selected' : undefined}>
                      <td className="cwui-cpg-check"><input type="checkbox" checked={memberSelection.includes(index)} aria-label={isEnglish ? `Select ${member}` : `选择 ${member}`} onChange={(event) => toggleMember(index, event.target.checked)} /></td>
                      <td>{member}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="cwui-cpg-picker">
              <select id="cw-cpg-app-choice" className="cwui-select" value={memberChoice} onChange={(event) => setMemberChoice(event.target.value)} disabled={availableApps.length === 0}>
                <option value="">{availableApps.length === 0 ? (isEnglish ? 'No available clientless applications' : '没有可用的无客户端应用') : isEnglish ? 'Select an application...' : '选择应用程序...'}</option>
                {availableApps.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
              <button type="button" className="cwui-btn" onClick={addMember} disabled={!memberChoice || offline}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
            </div>
            <div className="cwui-cpg-toolbar">
              <button type="button" className="cwui-btn" onClick={removeSelectedMembers} disabled={memberSelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
              <button type="button" className="cwui-btn" onClick={() => moveSelectedMember(-1)} disabled={memberSelection.length !== 1 || memberSelection[0] <= 0}><ArrowUp size={12} />{isEnglish ? 'Move Up' : '上移'}</button>
              <button type="button" className="cwui-btn" onClick={() => moveSelectedMember(1)} disabled={memberSelection.length !== 1 || memberSelection[0] >= editor.members.length - 1}><ArrowDown size={12} />{isEnglish ? 'Move Down' : '下移'}</button>
            </div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
