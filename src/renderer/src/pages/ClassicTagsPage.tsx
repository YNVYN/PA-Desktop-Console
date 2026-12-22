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
const COLOR_VALUES = ['color1', 'color2', 'color3', 'color4', 'color5', 'color6', 'color7', 'color8', 'color9', 'color10', 'color11', 'color12', 'color13', 'color14', 'color15', 'color16', 'color17', 'color19', 'color20', 'color21', 'color22', 'color23', 'color24', 'color25', 'color26', 'color27', 'color28', 'color29', 'color30', 'color31', 'color32', 'color33', 'color34', 'color35', 'color36', 'color37', 'color38', 'color39', 'color40', 'color41', 'color42']
const COLOR_LABELS = ['Red', 'Maroon', 'Chestnut', 'Copper', 'Red-Orange', 'Orange', 'Yellow-Orange', 'Gold', 'Yellow', 'Lime', 'Olive', 'Forest Green', 'Green', 'Light Green', 'Cyan', 'Turquoise Blue', 'Azure Blue', 'Cerulean Blue', 'Midnight Blue', 'Blue', 'Medium Blue', 'Cobalt Blue', 'Violet Blue', 'Blue Violet', 'Medium Violet', 'Medium Rose', 'Lavender', 'Orchid', 'Thistle', 'Peach', 'Salmon', 'Magenta', 'Red Violet', 'Purple', 'Mahogany', 'Burnt Sienna', 'Brown', 'Black', 'Gray', 'Blue Gray', 'Light Gray']
const COLOR_OPTIONS = COLOR_VALUES.map((value, index) => ({ value, label: COLOR_LABELS[index] ?? value }))
type TagRow = { entry: XmlElement; name: string; color: string; comments: string }
type TagEditor = { isNew: boolean; originalName: string; name: string; color: string; comments: string; entry: XmlElement | null }

function colorLabel(value: string): string {
  return COLOR_OPTIONS.find((option) => option.value === value)?.label ?? (value || 'None')
}
function readTag(entry: XmlElement): { color: string; comments: string } {
  return {
    color: entry.children.find((child) => child.tag === 'color')?.text?.trim() ?? '',
    comments: entry.children.find((child) => child.tag === 'comments')?.text?.trim() ?? ''
  }
}
function applyTag(editor: TagEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['color', 'comments'].includes(child.tag))
  if (editor.color) {
    const node = emptyElement('color')
    node.text = editor.color
    entry.children.push(node)
  }
  if (editor.comments.trim()) {
    const node = emptyElement('comments')
    node.text = editor.comments.trim()
    entry.children.push(node)
  }
  return entry
}

export function ClassicTagsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'tag' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/tag`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<TagEditor | null>(null)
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
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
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
  }, [baseXPath, reloadKey, steps])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries.map((entry) => ({ entry, name: entry.attributes.name ?? '', ...readTag(entry) } as TagRow)).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, colorLabel(row.color), row.comments].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', color: '', comments: '', entry: null })
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: TagRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, color: row.color, comments: row.comments, entry: cloneElement(row.entry) })
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 127)
    setEditor({ isNew: true, originalName: '', name, color: row.color, comments: row.comments, entry: null })
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<TagEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this tag will be lost on close.' : '当前标记的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a tag name.' : '请输入标记名称。')
      return
    }
    if (name.length > 127 || /[\]'\[]/.test(name)) {
      setFormError(isEnglish ? 'Tag names can contain up to 127 characters and cannot include ], [ or \'.' : '标记名称最多 127 个字符，且不能包含 ]、[ 或 \'。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A tag with this name already exists.' : '已存在同名标记。')
      return
    }
    if (editor.comments.length > 1023) {
      setFormError(isEnglish ? 'Comments can be up to 1023 characters.' : '注释最多 1023 个字符。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyTag(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Tag “${name}” created (not yet committed).` : `已创建标记“${name}”（尚未提交）。`
        : isEnglish ? `Tag “${name}” saved (not yet committed).` : `已保存标记“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete Tag' : '删除标记',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete tag “${selectedEntries[0].name}”?` : `确定删除标记“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected tags?` : `确定删除选中的 ${selectedEntries.length} 个标记吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} tag(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个标记（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Color', 'Comments']
    const lines = rows.map((row) => [row.name, vsysName, colorLabel(row.color), row.comments].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'tags.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 306, render: (row: TagRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 306, render: () => vsysName },
    { key: 'color', label: isEnglish ? 'COLOR' : '颜色', width: 306, render: (row: TagRow) => colorLabel(row.color) },
    { key: 'comments', label: isEnglish ? 'COMMENTS' : '注释', width: 306, render: (row: TagRow) => row.comments || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-tags-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：标记编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load tags: ' : '标记读取失败：'}{error}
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
          title={isEnglish ? 'Tag' : '标记'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={400}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-tag-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={127} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Color' : '颜色'}>
              <select id="cw-tag-color" className="cwui-select" value={editor.color} onChange={(event) => updateEditor({ color: event.target.value })}>
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {COLOR_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.label : option.label}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Comments' : '注释'}>
              <input id="cw-tag-comments" className="cwui-input" value={editor.comments} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ comments: event.target.value })} />
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
