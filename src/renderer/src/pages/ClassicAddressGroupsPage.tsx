import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown,
  Trash2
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
type GroupType = 'static' | 'dynamic'
type GroupRow = { entry: XmlElement; name: string; type: GroupType; members: string[]; filter: string; description: string; tags: string[] }
type GroupEditor = {
  isNew: boolean
  originalName: string
  name: string
  type: GroupType
  members: string[]
  filter: string
  description: string
  tags: string[]
  entry: XmlElement | null
}

function readGroup(entry: XmlElement): { type: GroupType; members: string[]; filter: string; description: string; tags: string[] } {
  const staticNode = entry.children.find((child) => child.tag === 'static')
  const dynamicNode = entry.children.find((child) => child.tag === 'dynamic')
  const members = staticNode ? (staticNode.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean) : []
  const filter = dynamicNode?.children.find((child) => child.tag === 'filter')?.text?.trim() ?? ''
  const tagsNode = entry.children.find((child) => child.tag === 'tag')
  const tags = (tagsNode?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return { type: staticNode ? 'static' : dynamicNode ? 'dynamic' : 'static', members, filter, description: entry.children.find((child) => child.tag === 'description')?.text?.trim() ?? '', tags }
}
function applyGroup(editor: GroupEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['description', 'tag', 'static', 'dynamic'].includes(child.tag))
  if (editor.description.trim()) {
    const node = emptyElement('description')
    node.text = editor.description.trim()
    entry.children.push(node)
  }
  if (editor.type === 'static') {
    const node = emptyElement('static')
    for (const member of editor.members) {
      const child = emptyElement('member')
      child.text = member
      node.children.push(child)
    }
    entry.children.push(node)
  } else {
    const node = emptyElement('dynamic')
    const filter = emptyElement('filter')
    filter.text = editor.filter.trim()
    node.children.push(filter)
    entry.children.push(node)
  }
  if (editor.tags.length > 0) {
    const node = emptyElement('tag')
    for (const tag of editor.tags) {
      const member = emptyElement('member')
      member.text = tag
      node.children.push(member)
    }
    entry.children.push(node)
  }
  return entry
}

export function ClassicAddressGroupsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'address-group' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/address-group`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [addressNames, setAddressNames] = useState<string[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<GroupEditor | null>(null)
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
        const [result, addressResult, tagResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/address` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/tag` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const addressSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'address' }]
        const tagSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'tag' }]
        setAddressNames((parseConfigResponse(addressResult.raw, addressSteps)?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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
      const data = readGroup(entry)
      return { entry, name, ...data } as GroupRow
    }).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.type, row.members.join(' '), row.filter, row.description, row.tags.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', type: 'static', members: [], filter: '', description: '', tags: [], entry: null })
    setMemberSelection([])
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: GroupRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, type: row.type, members: [...row.members], filter: row.filter, description: row.description, tags: [...row.tags], entry: cloneElement(row.entry) })
    setMemberSelection([])
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, type: row.type, members: [...row.members], filter: row.filter, description: row.description, tags: [...row.tags], entry: null })
    setMemberSelection([])
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<GroupEditor>): void => {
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
  const addPickedMembers = (): void => {
    if (!editor || pickerSelection.length === 0) return
    updateEditor({ members: [...new Set([...editor.members, ...pickerSelection])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })) })
    setMemberSelection([])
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
        message: isEnglish ? 'Changes to this address group will be lost on close.' : '当前地址组的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim() || (editor.type === 'static' ? editor.members.length === 0 : !editor.filter.trim())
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
      setFormError(isEnglish ? 'An address group with this name already exists.' : '已存在同名地址组。')
      return
    }
    if (editor.type === 'static') {
      if (editor.members.length === 0) {
        setFormError(isEnglish ? 'Add at least one address to this static group.' : '静态地址组至少需要一个地址成员。')
        return
      }
      if (editor.members.some((member) => !addressNames.includes(member))) {
        setFormError(isEnglish ? 'One or more address members were not found on this device.' : '部分地址成员未在设备上找到。')
        return
      }
    } else if (!editor.filter.trim()) {
      setFormError(isEnglish ? 'Enter a filter for the dynamic group.' : '动态地址组需要填写过滤器。')
      return
    } else if (editor.filter.length > 2047) {
      setFormError(isEnglish ? 'Filter can be up to 2047 characters.' : '过滤器最多 2047 个字符。')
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
        ? isEnglish ? `Address group “${name}” created (not yet committed).` : `已创建地址组“${name}”（尚未提交）。`
        : isEnglish ? `Address group “${name}” saved (not yet committed).` : `已保存地址组“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete Address Group' : '删除地址组',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete address group “${selectedEntries[0].name}”?` : `确定删除地址组“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected address groups?` : `确定删除选中的 ${selectedEntries.length} 个地址组吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} address group(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个地址组（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Members Count', 'Addresses', 'Tags']
    const lines = rows.map((row) => [row.name, vsysName, row.type === 'static' ? String(row.members.length) : '0', row.type === 'static' ? row.members.join('; ') : row.filter, row.tags.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'address-groups.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 245, render: (row: GroupRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 245, render: () => vsysName },
    { key: 'count', label: isEnglish ? 'MEMBERS COUNT' : '成员数量', width: 245, render: (row: GroupRow) => row.type === 'static' ? String(row.members.length) : '0' },
    { key: 'addresses', label: isEnglish ? 'ADDRESSES' : '地址', width: 245, render: (row: GroupRow) => row.type === 'static' ? (row.members.join(', ') || '—') : (row.filter || '—') },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 245, render: (row: GroupRow) => row.tags.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const pickerOptions = useMemo(() => addressNames.filter((name) => !(editor?.members ?? []).includes(name) && name.toLowerCase().includes(pickerQuery.trim().toLowerCase())), [addressNames, editor?.members, pickerQuery])

  return (
    <div className="cwui-page cwui-addrgroups-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：地址组编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load address groups: ' : '地址组读取失败：'}{error}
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
          title={isEnglish ? 'Address Group' : '地址组'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={460}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-addrg-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}>
              <input id="cw-addrg-description" className="cwui-input" value={editor.description} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Type' : '类型'}>
              <select id="cw-addrg-type" className="cwui-select" value={editor.type} onChange={(event) => updateEditor({ type: event.target.value as GroupType })}>
                <option value="static">{isEnglish ? 'Static' : '静态'}</option>
                <option value="dynamic">{isEnglish ? 'Dynamic' : '动态'}</option>
              </select>
            </CwFormRow>
            {editor.type === 'static' ? (
              <CwFormRow label={isEnglish ? 'Addresses' : '地址'}>
                <div className="cwui-addrg-members">
                  <div className="cwui-addrg-member-grid">
                    <div className="cwui-addrg-member-head"><span />ADDRESS</div>
                    {editor.members.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No addresses' : '暂无地址'}</div> : editor.members.map((member) => (
                      <label key={member} className="cwui-addrg-member-row"><input type="checkbox" checked={memberSelection.includes(member)} onChange={(event) => setMemberSelection((current) => event.target.checked ? [...new Set([...current, member])] : current.filter((item) => item !== member))} /><span>{member}</span></label>
                    ))}
                  </div>
                  <div className="cwui-addrg-member-actions">
                    <button type="button" className="cwui-btn" onClick={() => { openPicker() }}><CirclePlus size={12} />{isEnglish ? 'Browse' : '浏览'}</button>
                    <button type="button" className="cwui-btn" onClick={() => { openPicker() }}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                    <button type="button" className="cwui-btn" onClick={removeMembers} disabled={memberSelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                  </div>
                </div>
              </CwFormRow>
            ) : (
              <CwFormRow label={isEnglish ? 'Filter' : '过滤器'}>
                <textarea id="cw-addrg-filter" className="cwui-input cwui-textarea" value={editor.filter} maxLength={2047} spellCheck={false} placeholder={isEnglish ? "Tag-based filter, for example 'tag1' and 'tag2'" : "基于标记的过滤器，例如 'tag1' and 'tag2'"} onChange={(event) => updateEditor({ filter: event.target.value })} />
              </CwFormRow>
            )}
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
          title={isEnglish ? 'Addresses' : '地址'}
          isEnglish={isEnglish}
          onCancel={() => { setPickerOpen(false); setPickerSelection([]) }}
          onConfirm={addPickedMembers}
          confirmDisabled={pickerSelection.length === 0}
          width={600}
        >
          <div className="cwui-form">
            <CwSearchBar value={pickerQuery} onChange={setPickerQuery} count={pickerOptions.length} isEnglish={isEnglish} />
            <div className="cwui-member-box">
              {pickerOptions.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No available addresses' : '没有可用地址'}</div> : pickerOptions.map((name) => (
                <label key={name} className="cwui-check cwui-member-check"><input type="checkbox" checked={pickerSelection.includes(name)} onChange={(event) => setPickerSelection((current) => event.target.checked ? [...new Set([...current, name])] : current.filter((item) => item !== name))} /><span>{name}</span></label>
              ))}
            </div>
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
