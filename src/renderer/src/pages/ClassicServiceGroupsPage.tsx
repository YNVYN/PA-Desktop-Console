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
type ServiceGroupRow = { entry: XmlElement; name: string; members: string[]; tags: string[] }
type ServiceGroupEditor = {
  isNew: boolean
  originalName: string
  name: string
  members: string[]
  tags: string[]
  entry: XmlElement | null
}

function readGroup(entry: XmlElement): { members: string[]; tags: string[] } {
  const members = (entry.children.find((child) => child.tag === 'members')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  const tags = (entry.children.find((child) => child.tag === 'tag')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return { members, tags }
}
function applyGroup(editor: ServiceGroupEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['members', 'tag'].includes(child.tag))
  if (editor.members.length > 0) {
    const members = emptyElement('members')
    for (const name of editor.members) {
      const member = emptyElement('member')
      member.text = name
      members.children.push(member)
    }
    entry.children.push(members)
  }
  if (editor.tags.length > 0) {
    const tag = emptyElement('tag')
    for (const name of editor.tags) {
      const member = emptyElement('member')
      member.text = name
      tag.children.push(member)
    }
    entry.children.push(tag)
  }
  return entry
}

export function ClassicServiceGroupsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'service-group' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/service-group`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [serviceNames, setServiceNames] = useState<string[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ServiceGroupEditor | null>(null)
  const [memberSelection, setMemberSelection] = useState<string[]>([])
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
        const [result, serviceResult, tagResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/service` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/tag` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const serviceSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'service' }]
        const tagSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'tag' }]
        setServiceNames((parseConfigResponse(serviceResult.raw, serviceSteps)?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
        setTags((parseConfigResponse(tagResult.raw, tagSteps)?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries.map((entry) => {
      const name = entry.attributes.name ?? ''
      return { entry, name, ...readGroup(entry) } as ServiceGroupRow
    }).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.members.join(' '), row.tags.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', members: [], tags: [], entry: null })
    setMemberSelection([])
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: ServiceGroupRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, members: [...row.members], tags: [...row.tags], entry: cloneElement(row.entry) })
    setMemberSelection([])
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, members: [...row.members], tags: [...row.tags], entry: null })
    setMemberSelection([])
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<ServiceGroupEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const toggleTag = (name: string, checked: boolean): void => {
    if (!editor) return
    updateEditor({ tags: checked ? [...new Set([...editor.tags, name])].sort() : editor.tags.filter((tag) => tag !== name) })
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
        message: isEnglish ? 'Changes to this service group will be lost on close.' : '当前服务组的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim() || editor.members.length === 0
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a name.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A service group with this name already exists.' : '已存在同名服务组。')
      return
    }
    if (editor.members.length === 0) {
      setFormError(isEnglish ? 'Add at least one service to this group.' : '服务组至少需要一个服务成员。')
      return
    }
    if (editor.members.some((member) => !serviceNames.includes(member))) {
      setFormError(isEnglish ? 'One or more service members were not found on this device.' : '部分服务成员未在设备上找到。')
      return
    }
    if (editor.tags.length > 64) {
      setFormError(isEnglish ? 'Select at most 64 tags.' : '最多选择 64 个标记。')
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
        ? isEnglish ? `Service group “${name}” created (not yet committed).` : `已创建服务组“${name}”（尚未提交）。`
        : isEnglish ? `Service group “${name}” saved (not yet committed).` : `已保存服务组“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete Service Group' : '删除服务组',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete service group “${selectedEntries[0].name}”?` : `确定删除服务组“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected service groups?` : `确定删除选中的 ${selectedEntries.length} 个服务组吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} service group(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个服务组（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Members', 'Services', 'Tags']
    const lines = rows.map((row) => [row.name, vsysName, String(row.members.length), row.members.join('; '), row.tags.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'service-groups.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 206, render: (row: ServiceGroupRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 206, render: () => vsysName },
    { key: 'members', label: isEnglish ? 'MEMBERS' : '成员数量', width: 62, render: (row: ServiceGroupRow) => String(row.members.length) },
    { key: 'services', label: isEnglish ? 'SERVICES' : '服务', width: 544, render: (row: ServiceGroupRow) => row.members.join(', ') || '—' },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 206, render: (row: ServiceGroupRow) => row.tags.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const pickerOptions = useMemo(() => serviceNames.filter((name) => !(editor?.members ?? []).includes(name) && name.toLowerCase().includes(pickerQuery.trim().toLowerCase())), [serviceNames, editor?.members, pickerQuery])

  return (
    <div className="cwui-page cwui-svcgroups-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：服务组编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load service groups: ' : '服务组读取失败：'}{error}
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
          title={isEnglish ? 'Service Group' : '服务组'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={400}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-svcgrp-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label="">
              <div className="cwui-addrg-members">
                <div className="cwui-addrg-member-grid">
                  <div className="cwui-addrg-member-head"><span />SERVICE</div>
                  {editor.members.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No services' : '暂无服务'}</div> : editor.members.map((member) => (
                    <label key={member} className="cwui-addrg-member-row"><input type="checkbox" checked={memberSelection.includes(member)} onChange={(event) => setMemberSelection((current) => event.target.checked ? [...new Set([...current, member])] : current.filter((item) => item !== member))} /><span>{member}</span></label>
                  ))}
                </div>
                <div className="cwui-addrg-member-actions">
                  <button type="button" className="cwui-btn" onClick={openPicker}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  <button type="button" className="cwui-btn" onClick={removeMembers} disabled={memberSelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                </div>
              </div>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Tags' : '标记'}>
              {tags.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No tags available.' : '没有可用标记。'}</div> : (
                <div className="cwui-tag-box">
                  {tags.map((tag) => <label key={tag} className="cwui-check"><input type="checkbox" checked={editor.tags.includes(tag)} onChange={(event) => toggleTag(tag, event.target.checked)} /><span>{tag}</span></label>)}
                </div>
              )}
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {pickerOpen && editor ? (
        <CwDialog
          title={isEnglish ? 'Services' : '服务'}
          isEnglish={isEnglish}
          onCancel={() => { setPickerOpen(false); setPickerSelection([]) }}
          onConfirm={addPicked}
          confirmDisabled={pickerSelection.length === 0}
          width={600}
        >
          <div className="cwui-form">
            <CwSearchBar value={pickerQuery} onChange={setPickerQuery} count={pickerOptions.length} isEnglish={isEnglish} />
            <div className="cwui-member-box">
              {pickerOptions.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No available services' : '没有可用服务'}</div> : pickerOptions.map((name) => (
                <label key={name} className="cwui-check cwui-member-check"><input type="checkbox" checked={pickerSelection.includes(name)} onChange={(event) => setPickerSelection((current) => event.target.checked ? [...new Set([...current, name])] : current.filter((item) => item !== name))} /><span>{name}</span></label>
              ))}
            </div>
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
