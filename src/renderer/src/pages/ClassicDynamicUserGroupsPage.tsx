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
type DugRow = { entry: XmlElement; name: string; filter: string; description: string; tags: string[] }
type DugEditor = { isNew: boolean; originalName: string; name: string; description: string; filter: string; tags: string[]; entry: XmlElement | null }

function readGroup(entry: XmlElement): { filter: string; description: string; tags: string[] } {
  return {
    filter: entry.children.find((child) => child.tag === 'filter')?.text?.trim() ?? '',
    description: entry.children.find((child) => child.tag === 'description')?.text?.trim() ?? '',
    tags: (entry.children.find((child) => child.tag === 'tag')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  }
}
function applyGroup(editor: DugEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['description', 'filter', 'tag'].includes(child.tag))
  if (editor.description.trim()) {
    const node = emptyElement('description')
    node.text = editor.description.trim()
    entry.children.push(node)
  }
  const filter = emptyElement('filter')
  filter.text = editor.filter.trim()
  entry.children.push(filter)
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

export function ClassicDynamicUserGroupsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'dynamic-user-group' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/dynamic-user-group`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<DugEditor | null>(null)
  const [criteriaOpen, setCriteriaOpen] = useState(false)
  const [criteriaTag, setCriteriaTag] = useState('')
  const [criteriaOperator, setCriteriaOperator] = useState<'and' | 'or'>('and')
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
        const [result, tagResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/tag` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const tagSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'tag' }]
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
    const sorted = entries.map((entry) => ({ entry, name: entry.attributes.name ?? '', ...readGroup(entry) } as DugRow)).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.filter, row.description, row.tags.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', description: '', filter: '', tags: [], entry: null })
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: DugRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, description: row.description, filter: row.filter, tags: [...row.tags], entry: cloneElement(row.entry) })
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, description: row.description, filter: row.filter, tags: [...row.tags], entry: null })
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<DugEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const toggleTag = (name: string, checked: boolean): void => {
    if (!editor) return
    updateEditor({ tags: checked ? [...new Set([...editor.tags, name])].sort() : editor.tags.filter((tag) => tag !== name) })
  }
  const openCriteria = (): void => {
    setCriteriaTag(tags[0] ?? '')
    setCriteriaOperator('and')
    setCriteriaOpen(true)
  }
  const addCriteria = (): void => {
    if (!editor || !criteriaTag) return
    const expression = `'${criteriaTag.replace(/'/g, "\\'")}'`
    const nextFilter = editor.filter.trim() ? `${editor.filter.trim()} ${criteriaOperator} ${expression}` : expression
    updateEditor({ filter: nextFilter })
    setCriteriaOpen(false)
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this dynamic user group will be lost on close.' : '当前动态用户组的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim() || !editor.filter.trim()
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
      setFormError(isEnglish ? 'A dynamic user group with this name already exists.' : '已存在同名动态用户组。')
      return
    }
    if (!editor.filter.trim()) {
      setFormError(isEnglish ? 'Enter match criteria or add a criterion.' : '请输入匹配条件或添加匹配条件。')
      return
    }
    if (editor.filter.length > 2047) {
      setFormError(isEnglish ? 'Match criteria can be up to 2047 characters.' : '匹配条件最多 2047 个字符。')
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
        ? isEnglish ? `Dynamic user group “${name}” created (not yet committed).` : `已创建动态用户组“${name}”（尚未提交）。`
        : isEnglish ? `Dynamic user group “${name}” saved (not yet committed).` : `已保存动态用户组“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete Dynamic User Group' : '删除动态用户组',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete dynamic user group “${selectedEntries[0].name}”?` : `确定删除动态用户组“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected dynamic user groups?` : `确定删除选中的 ${selectedEntries.length} 个动态用户组吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} dynamic user group(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个动态用户组（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Users', 'Tags']
    const lines = rows.map((row) => [row.name, '', row.tags.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'dynamic-user-groups.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 407, render: (row: DugRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'users', label: isEnglish ? 'USERS' : '用户', width: 407, render: () => '—' },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 407, render: (row: DugRow) => row.tags.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-dugroups-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：动态用户组编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load dynamic user groups: ' : '动态用户组读取失败：'}{error}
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
          title={isEnglish ? 'Dynamic User Group' : '动态用户组'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={460}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-dug-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}>
              <input id="cw-dug-description" className="cwui-input" value={editor.description} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Match' : '匹配'}>
              <textarea id="cw-dug-filter" className={`cwui-input cwui-textarea cwui-match-textarea ${!editor.filter.trim() ? 'is-invalid' : ''}`} value={editor.filter} spellCheck={false} placeholder={isEnglish ? "Match criteria, for example 'tag1' and 'tag2'" : "匹配条件，例如 'tag1' and 'tag2'"} onChange={(event) => updateEditor({ filter: event.target.value })} />
            </CwFormRow>
            <CwFormRow label="">
              <button type="button" className="cwui-link cwui-add-match" onClick={openCriteria}><CirclePlus size={13} />{isEnglish ? 'Add Match Criteria' : '添加匹配条件'}</button>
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
      {criteriaOpen && editor ? (
        <CwDialog
          title={isEnglish ? 'Match Criteria' : '匹配条件'}
          isEnglish={isEnglish}
          onCancel={() => setCriteriaOpen(false)}
          onConfirm={addCriteria}
          confirmDisabled={!criteriaTag}
          width={420}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Tag' : '标记'}>
              <select id="cw-dug-criteria-tag" className="cwui-select" value={criteriaTag} onChange={(event) => setCriteriaTag(event.target.value)}>
                <option value="" />
                {tags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Combine' : '组合方式'}>
              <select id="cw-dug-criteria-op" className="cwui-select" value={criteriaOperator} onChange={(event) => setCriteriaOperator(event.target.value === 'or' ? 'or' : 'and')}>
                <option value="and">AND</option>
                <option value="or">OR</option>
              </select>
            </CwFormRow>
            <div className="cwui-form-note">{isEnglish ? 'This adds a quoted tag criterion to the Match expression.' : '此操作会把带引号的标记条件追加到匹配表达式。'}</div>
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
