import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, Pencil, Plus, RefreshCw, Search, Tags, Trash2 } from 'lucide-react'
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
import { referenceList, tagUsage } from '../lib/references'
import { TAG_COLOR_OPTIONS, tagColorHex, tagColorLabel } from '../lib/tagColors'
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './TagsPage.css'

const DEVICE_NAME = 'localhost.localdomain'

type TagRow = {
  entry: XmlElement
  name: string
  color: string
  comments: string
}

type TagEditor = {
  isNew: boolean
  originalName: string
  name: string
  color: string
  comments: string
  entry: XmlElement | null
}

function readTag(entry: XmlElement): { color: string; comments: string } {
  return {
    color: entry.children.find((child) => child.tag === 'color')?.text?.trim() ?? '',
    comments: entry.children.find((child) => child.tag === 'comments')?.text?.trim() ?? ''
  }
}

function applyTag(editor: TagEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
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

function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

export function TagsPage(): JSX.Element {
  const { snapshot, offline, language, notify, confirm, refresh, session } = useApp()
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
    [vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/tag`

  const [entries, setEntries] = useState<TagRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<TagEditor | null>(null)
  const [editorDirty, setEditorDirty] = useState(false)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        const rows = (node?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((entry) => ({
            entry,
            name: entry.attributes.name ?? '',
            ...readTag(entry)
          }))
        setEntries(rows)
      } catch (loadFailure) {
        if (cancelled) return
        if (isMissingNodeError(loadFailure)) {
          setEntries([])
        } else {
          setLoadError(messageOf(loadFailure))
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

  const canEdit = !offline && !loadError
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sourceRows = loadError
      ? snapshot.tags.map((name) => ({
          entry: emptyElement('entry', { name }),
          name,
          color: '',
          comments: ''
        }))
      : entries
    const sorted = sourceRows.slice().sort((left, right) =>
      left.name.localeCompare(right.name, isEnglish ? 'en' : 'zh-CN', { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((row) =>
      [row.name, tagColorLabel(row.color, isEnglish), row.comments].join(' ').toLowerCase().includes(needle)
    )
  }, [entries, isEnglish, loadError, query, snapshot.tags])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const openCreate = (): void => {
    if (!canEdit) return
    setEditor({ isNew: true, originalName: '', name: '', color: '', comments: '', entry: null })
    setEditorDirty(false)
    setFormError('')
  }

  const openEdit = (row: TagRow): void => {
    if (!canEdit || !row.entry.attributes.name) return
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      color: row.color,
      comments: row.comments,
      entry: cloneElement(row.entry)
    })
    setEditorDirty(false)
    setFormError('')
  }

  const openDuplicate = (row: TagRow): void => {
    if (!canEdit) return
    const name = uniqueCopyName(row.name, entries.map((item) => item.name), 127)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      color: row.color,
      comments: row.comments,
      entry: null
    })
    setEditorDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<TagEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setEditorDirty(true)
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setEditorDirty(false)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (editorDirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this tag will be lost on close.' : '当前标记的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    closeEditor()
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || !canEdit) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a tag name.' : '请输入标记名称。')
      return
    }
    if (name.length > 127 || /[\]'\[]/.test(name)) {
      setFormError(
        isEnglish
          ? "Tag names can contain up to 127 characters and cannot include ], [ or '."
          : "标记名称最多 127 个字符，且不能包含 ]、[ 或 '。"
      )
      return
    }
    if (editor.isNew && entries.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) {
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
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${xpathName(editor.originalName)}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Tag “${name}” created (not yet committed).`
            : `已创建标记“${name}”（尚未提交）。`
          : isEnglish
            ? `Tag “${name}” saved (not yet committed).`
            : `已保存标记“${name}”（尚未提交）。`,
        'success'
      )
      closeEditor()
      reload()
      await refresh(['tags']).catch(() => undefined)
    } catch (saveFailure) {
      const message = messageOf(saveFailure)
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${message}`)
      notify(`${isEnglish ? 'Save failed: ' : '保存失败：'}${message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (row: TagRow): Promise<void> => {
    if (!canEdit) return
    const usage = tagUsage(snapshot, row.name)
    const ok = await confirm({
      title: isEnglish ? 'Delete Tag' : '删除标记',
      message: isEnglish ? `Delete tag “${row.name}”?` : `确定删除标记“${row.name}”吗？`,
      details: [
        isEnglish ? 'Deletion is written to the candidate configuration and takes effect after commit.' : '删除会写入候选配置，提交后生效。',
        ...referenceList(usage)
      ],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${xpathName(row.name)}']`
        })
      )
      notify(isEnglish ? `Tag “${row.name}” deleted (not yet committed).` : `已删除标记“${row.name}”（尚未提交）。`, 'success')
      reload()
      await refresh(['tags']).catch(() => undefined)
    } catch (deleteFailure) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteFailure)}`, 'error')
    }
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && entries.length === 0 && !loadError

  return (
    <div className="page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects' : '对象'}
        title={isEnglish ? 'Tags' : '标记'}
        description={
          isEnglish
            ? 'Tags with PAN-OS colors and comments; they can be assigned to objects and policies.'
            : '带有 PAN-OS 颜色与注释的标记，可在对象和策略中引用。'
        }
        actions={
          <Button
            variant="primary"
            icon={<Plus size={17} />}
            onClick={openCreate}
            disabled={!canEdit}
          >
            {isEnglish ? 'New tag' : '新建标记'}
          </Button>
        }
      />

      {loadError ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load tags: ' : '标记读取失败：'}
            {loadError}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search tags...' : '搜索标记...'}
          />
          <div className="toolbar-meta">
            {query ? (
              <Badge tone="blue">{isEnglish ? `${total} matched` : `筛选出 ${total} 条`}</Badge>
            ) : (
              <span>{isEnglish ? `${rows.length} total` : `共 ${rows.length} 条`}</span>
            )}
            {!canEdit && !offline ? (
              <Button
                variant="ghost"
                icon={<RefreshCw size={15} />}
                onClick={reload}
                disabled={loading}
              >
                {isEnglish ? 'Reload' : '重新读取'}
              </Button>
            ) : null}
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Tags size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching tags'
                  : '没有匹配的标记'
                : isEnglish
                  ? 'No tags yet'
                  : '还没有标记'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create tags with colors and comments for objects and policies.'
                  : '创建带颜色与注释的标记，供对象与策略引用。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={!canEdit}
                >
                  {isEnglish ? 'New tag' : '新建标记'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '26%' }}>{isEnglish ? 'Name' : '标记名称'}</th>
                    <th style={{ width: '20%' }}>{isEnglish ? 'Color' : '颜色'}</th>
                    <th style={{ width: '14%' }}>{isEnglish ? 'References' : '引用数量'}</th>
                    <th style={{ width: '24%' }}>{isEnglish ? 'Comments' : '注释'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => {
                    const usage = tagUsage(snapshot, row.name)
                    return (
                      <tr key={row.name}>
                        <td>
                          <span className="tag-pill">{row.name}</span>
                        </td>
                        <td>
                          <span className="tag-color-cell">
                            <span
                              className="tag-color-dot"
                              style={{ background: tagColorHex(row.color) }}
                              aria-hidden="true"
                            />
                            {tagColorLabel(row.color, isEnglish)}
                          </span>
                        </td>
                        <td>
                          {usage.count > 0 ? (
                            <Badge tone="amber">
                              {isEnglish ? `${usage.count} reference${usage.count === 1 ? '' : 's'}` : `${usage.count} 处引用`}
                            </Badge>
                          ) : (
                            <span className="muted">{isEnglish ? 'Unused' : '未引用'}</span>
                          )}
                        </td>
                        <td className="muted">{row.comments || '—'}</td>
                        <td className="col-actions">
                          <div className="row-actions">
                            <IconButton
                              label={isEnglish ? 'Edit' : '编辑'}
                              onClick={() => openEdit(row)}
                              disabled={!canEdit}
                            >
                              <Pencil size={15} />
                            </IconButton>
                            <IconButton
                              label={isEnglish ? 'Duplicate' : '复制'}
                              onClick={() => openDuplicate(row)}
                              disabled={!canEdit}
                            >
                              <Copy size={15} />
                            </IconButton>
                            <IconButton
                              label={isEnglish ? 'Delete' : '删除'}
                              tone="danger"
                              onClick={() => void remove(row)}
                              disabled={!canEdit}
                            >
                              <Trash2 size={16} />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </div>

      <Modal
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'New tag'
                : '新建标记'
              : isEnglish
                ? 'Edit tag'
                : '编辑标记'
            : ''
        }
        onClose={() => void requestClose()}
        footer={
          <>
            <Button onClick={() => void requestClose()} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="tag-editor-form"
              loading={saving}
              disabled={!editor}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="tag-editor-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <p className="modal-description">
              {isEnglish
                ? 'The name is fixed after creation; color and comments remain editable.'
                : '创建后名称不可修改；颜色与注释可以继续编辑。'}
            </p>
            <Field label={isEnglish ? 'Name' : '标记名称'} required>
              <TextInput
                value={editor.name}
                onChange={(event) => updateEditor({ name: event.target.value })}
                placeholder={isEnglish ? 'e.g. production, web, critical' : '例如 production、web、critical'}
                autoFocus
                spellCheck={false}
                disabled={saving || !editor.isNew}
                maxLength={127}
              />
            </Field>
            <Field label={isEnglish ? 'Color' : '颜色'}>
              <div className="tag-color-field">
                <span
                  className="tag-color-preview"
                  style={{ background: tagColorHex(editor.color) }}
                  aria-hidden="true"
                />
                <SelectInput
                  value={editor.color}
                  onChange={(event) => updateEditor({ color: event.target.value })}
                  disabled={saving}
                >
                  {TAG_COLOR_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {isEnglish ? option.label : option.labelZh}
                    </option>
                  ))}
                </SelectInput>
              </div>
            </Field>
            <Field label={isEnglish ? 'Comments' : '注释'}>
              <Textarea
                value={editor.comments}
                onChange={(event) => updateEditor({ comments: event.target.value })}
                placeholder={isEnglish ? 'Optional notes' : '可选说明'}
                rows={3}
                maxLength={1023}
                disabled={saving}
              />
            </Field>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
