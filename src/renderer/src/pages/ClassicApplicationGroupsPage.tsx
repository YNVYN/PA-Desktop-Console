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
import './ClassicObjectsDetail.css'

const DEVICE_NAME = 'localhost.localdomain'
type AppGroupRow = { entry: XmlElement; name: string; members: string[]; apps: string[]; filters: string[]; groups: string[] }
type AppGroupEditor = { isNew: boolean; originalName: string; name: string; members: string[]; entry: XmlElement | null }

function readGroup(entry: XmlElement): { members: string[] } {
  return { members: (entry.children.find((child) => child.tag === 'members')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean) }
}
function applyGroup(editor: AppGroupEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => child.tag !== 'members')
  if (editor.members.length > 0) {
    const members = emptyElement('members')
    for (const name of editor.members) {
      const member = emptyElement('member')
      member.text = name
      members.children.push(member)
    }
    entry.children.push(members)
  }
  return entry
}

export function ClassicApplicationGroupsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'application-group' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/application-group`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [appNames, setAppNames] = useState<string[]>([])
  const [filterNames, setFilterNames] = useState<string[]>([])
  const [groupNames, setGroupNames] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<AppGroupEditor | null>(null)
  const [memberSelection, setMemberSelection] = useState<string[]>([])
  const [memberQuery, setMemberQuery] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [pickerSelection, setPickerSelection] = useState<string[]>([])
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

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
        const [result, appResult, filterResult, groupResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/application` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/application-filter` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/application-group` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const appSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'application' }]
        const filterSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'application-filter' }]
        const groupSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'application-group' }]
        const names = (tree: XmlElement | null) => (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        setAppNames(names(parseConfigResponse(appResult.raw, appSteps)))
        setFilterNames(names(parseConfigResponse(filterResult.raw, filterSteps)))
        setGroupNames(names(parseConfigResponse(groupResult.raw, groupSteps)))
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
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps, vsysName])

  const rows = useMemo<AppGroupRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const appSet = new Set(appNames)
    const filterSet = new Set(filterNames)
    const groupSet = new Set(groupNames)
    const sorted = entries.map((entry) => {
      const name = entry.attributes.name ?? ''
      const { members } = readGroup(entry)
      return {
        entry, name, members,
        apps: members.filter((member) => !filterSet.has(member) && !groupSet.has(member)),
        filters: members.filter((member) => filterSet.has(member) && !groupSet.has(member)),
        groups: members.filter((member) => groupSet.has(member))
      }
    }).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.members.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [appNames, entries, filterNames, groupNames, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', members: [], entry: null })
    setMemberSelection([])
    setMemberQuery('')
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: AppGroupRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, members: [...row.members], entry: cloneElement(row.entry) })
    setMemberSelection([])
    setMemberQuery('')
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, members: [...row.members], entry: null })
    setMemberSelection([])
    setMemberQuery('')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<AppGroupEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const openPicker = (): void => {
    setPickerOpen(true)
    setPickerQuery('')
    setPickerSelection([])
  }
  const addPicked = (): void => {
    if (!editor || pickerSelection.length === 0) return
    updateEditor({ members: [...new Set([...editor.members, ...pickerSelection])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })) })
    setPickerOpen(false)
    setPickerSelection([])
  }
  const removeMembers = (): void => {
    if (!editor || memberSelection.length === 0) return
    updateEditor({ members: editor.members.filter((member) => !memberSelection.includes(member)) })
    setMemberSelection([])
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this application group will be lost on close.' : '当前应用程序组的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const knownMembers = useMemo(() => new Set([...appNames, ...filterNames, ...groupNames]), [appNames, filterNames, groupNames])
  const filteredMembers = useMemo(() => {
    const needle = memberQuery.trim().toLowerCase()
    return editor ? editor.members.filter((member) => !needle || member.toLowerCase().includes(needle)) : []
  }, [editor, memberQuery])
  const okDisabled = !editor || saving || !editor.name.trim() || editor.members.length === 0
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a name.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,31}$/.test(name)) {
      setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An application group with this name already exists.' : '已存在同名应用程序组。')
      return
    }
    if (editor.members.length === 0) {
      setFormError(isEnglish ? 'Add at least one application, filter or group.' : '请至少添加一个应用程序、过滤器或组。')
      return
    }
    if (editor.members.some((member) => !knownMembers.has(member))) {
      setFormError(isEnglish ? 'One or more members were not found on this device. Only custom applications, application filters and application groups are available here.' : '部分成员未在设备上找到；当前仅支持自定义应用程序、应用程序过滤器和应用程序组。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyGroup(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Application group “${name}” created (not yet committed).` : `已创建应用程序组“${name}”（尚未提交）。`
        : isEnglish ? `Application group “${name}” saved (not yet committed).` : `已保存应用程序组“${name}”（尚未提交）。`, 'success')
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
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Application Group' : '删除应用程序组',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete application group “${selectedEntries[0].name}”?` : `确定删除应用程序组“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected application groups?` : `确定删除选中的 ${selectedEntries.length} 个应用程序组吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} application group(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个应用程序组（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Members', 'Applications', 'Filters', 'Groups']
    const lines = rows.map((row) => [row.name, vsysName, String(row.members.length), row.apps.join('; '), row.filters.join('; '), row.groups.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'application-groups.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 164, render: (row: AppGroupRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 164, render: () => vsysName },
    { key: 'members', label: isEnglish ? 'MEMBERS' : '成员数量', width: 164, render: (row: AppGroupRow) => String(row.members.length) },
    { key: 'apps', label: isEnglish ? 'APPLICATIONS' : '应用程序', width: 245, render: (row: AppGroupRow) => row.apps.join(', ') || '—' },
    { key: 'filters', label: isEnglish ? 'FILTERS' : '过滤器', width: 245, render: (row: AppGroupRow) => row.filters.join(', ') || '—' },
    { key: 'groups', label: isEnglish ? 'GROUPS' : '组', width: 245, render: (row: AppGroupRow) => row.groups.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const pickerOptions = useMemo(() => [...new Set([...appNames, ...filterNames, ...groupNames])].filter((name) => !(editor?.members ?? []).includes(name) && name.toLowerCase().includes(pickerQuery.trim().toLowerCase())), [appNames, filterNames, groupNames, editor?.members, pickerQuery])

  return (
    <div className="cwui-page cwui-appgroups-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：应用程序组编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load application groups: ' : '应用程序组读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Application Group' : '应用程序组'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={400}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-appgrp-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label="">
              <div className="cwui-addrg-members">
                <CwSearchBar value={memberQuery} onChange={setMemberQuery} count={filteredMembers.length} isEnglish={isEnglish} />
                <div className="cwui-addrg-member-grid">
                  <div className="cwui-addrg-member-head">
                    <input
                      type="checkbox"
                      className="cwui-row-check"
                      aria-label={isEnglish ? 'Select all members' : '全选成员'}
                      checked={filteredMembers.length > 0 && filteredMembers.every((member) => memberSelection.includes(member))}
                      onChange={(event) => setMemberSelection((current) => event.target.checked ? [...new Set([...current, ...filteredMembers])] : current.filter((item) => !filteredMembers.includes(item)))}
                    />
                    APPLICATIONS
                  </div>
                  {filteredMembers.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? (editor.members.length === 0 ? 'No members' : 'No matching members') : (editor.members.length === 0 ? '暂无成员' : '没有匹配的成员')}</div> : filteredMembers.map((member) => (
                    <label key={member} className="cwui-addrg-member-row"><input type="checkbox" checked={memberSelection.includes(member)} onChange={(event) => setMemberSelection((current) => event.target.checked ? [...new Set([...current, member])] : current.filter((item) => item !== member))} /><span>{member}</span></label>
                  ))}
                </div>
                <div className="cwui-addrg-member-actions">
                  <button type="button" className="cwui-btn" onClick={openPicker}><CirclePlus size={12} />{isEnglish ? 'Browse' : '浏览'}</button>
                  <button type="button" className="cwui-btn" onClick={openPicker}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  <button type="button" className="cwui-btn" onClick={removeMembers} disabled={memberSelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                </div>
              </div>
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {pickerOpen && editor ? (
        <CwDialog
          title={isEnglish ? 'Applications' : '应用程序'}
          isEnglish={isEnglish}
          onCancel={() => { setPickerOpen(false); setPickerSelection([]) }}
          onConfirm={addPicked}
          confirmDisabled={pickerSelection.length === 0}
          width={600}
        >
          <div className="cwui-form">
            <CwSearchBar value={pickerQuery} onChange={setPickerQuery} count={pickerOptions.length} isEnglish={isEnglish} />
            <div className="cwui-member-box">
              {pickerOptions.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No available applications, filters or groups' : '没有可用的应用程序、过滤器或组'}</div> : pickerOptions.map((name) => (
                <label key={name} className="cwui-check cwui-member-check"><input type="checkbox" checked={pickerSelection.includes(name)} onChange={(event) => setPickerSelection((current) => event.target.checked ? [...new Set([...current, name])] : current.filter((item) => item !== name))} /><span>{name}</span></label>
              ))}
            </div>
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
