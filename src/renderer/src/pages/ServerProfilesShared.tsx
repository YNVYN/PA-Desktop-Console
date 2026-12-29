import type { FormEvent, JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, FileDown, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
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
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './ServerProfilesShared.css'

/* -------------------------------------------------------------------------- */
/* XML helpers shared by the server-profile pages                             */
/* -------------------------------------------------------------------------- */

export function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

export function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return childOf(parent, tag)?.text?.trim() || fallback
}

/**
 * Update a known leaf while keeping the element's attributes and position at
 * the end of the parent (the same ordering the classic pages produced). Unknown
 * sibling tags and attributes are never touched.
 */
export function setLeaf(parent: XmlElement, tag: string, value: string): void {
  const existing = parent.children.find((child) => child.tag === tag) ?? null
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = existing ?? emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

export function setBool(parent: XmlElement, tag: string, value: boolean): void {
  setLeaf(parent, tag, value ? 'yes' : '')
}

/** Write an explicit yes/no leaf (used by the generic job/device pages). */
export function setYesNo(parent: XmlElement, tag: string, value: boolean): void {
  const existing = parent.children.find((child) => child.tag === tag) ?? null
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const node = existing ?? emptyElement(tag)
  node.text = value ? 'yes' : 'no'
  node.children = []
  parent.children.push(node)
}

export function isValidProfileName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,31}$/.test(value)
}

export function isValidHost(value: string): boolean {
  return /^[A-Za-z0-9:._-]+$/.test(value) && value.length <= 63
}

export function isValidPort(value: string): boolean {
  return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535
}

export function isValidRange(value: string, min: number, max: number): boolean {
  return /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max
}

export function xpathName(value: string): string {
  return value.replace(/'/g, '&apos;')
}

export function entryXPath(baseXPath: string, name: string): string {
  return `${baseXPath}/entry[@name='${xpathName(name)}']`
}

export function nextRowKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export interface EditableServerRow {
  entry: XmlElement | null
  name: string
}

/**
 * Rewrite the `server` entry array while keeping unknown children/attributes
 * of both the `server` container and each preserved server entry. Server rows
 * that are removed by the user are dropped; untouched rows keep their unknown
 * XML because the editor carries a clone of the original entry.
 */
export function syncServerEntries<T extends EditableServerRow>(
  entry: XmlElement,
  servers: T[],
  writeServer: (serverEntry: XmlElement, item: T) => void
): void {
  if (servers.length === 0) {
    entry.children = entry.children.filter((child) => child.tag !== 'server')
    return
  }
  let container = childOf(entry, 'server')
  if (!container) {
    container = emptyElement('server')
    entry.children.push(container)
  }
  const preserved = container.children.filter((child) => child.tag !== 'entry')
  const nextEntries = servers.map((item) => {
    const serverEntry = item.entry
      ? cloneElement(item.entry)
      : emptyElement('entry', { name: item.name.trim() })
    serverEntry.attributes.name = item.name.trim()
    writeServer(serverEntry, item)
    return serverEntry
  })
  container.children = [...preserved, ...nextEntries]
}

export function downloadCsv(filename: string, headers: string[], rows: string[][]): void {
  const escape = (value: string): string => `"${String(value).replace(/"/g, '""')}"`
  const csv = [headers, ...rows].map((line) => line.map(escape).join(',')).join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

/* -------------------------------------------------------------------------- */
/* Generic native list/editor shell                                           */
/* -------------------------------------------------------------------------- */

export interface ServerProfileRow {
  key: string
  name: string
  entry: XmlElement
  searchText: string
}

export interface ServerProfileEditor {
  isNew: boolean
  originalName: string
  name: string
  entry: XmlElement | null
}

export interface ServerProfileColumn<TRow> {
  key: string
  labelEn: string
  labelZh: string
  width?: string
  render: (row: TRow, isEnglish: boolean) => ReactNode
}

export interface ServerProfileEditorContext<TEditor extends ServerProfileEditor> {
  editor: TEditor
  update: (patch: Partial<TEditor>) => void
  isEnglish: boolean
  disabled: boolean
}

export interface ServerProfileExportData {
  headers: string[]
  rows: string[][]
}

export interface ServerProfileListPageProps<
  TRow extends ServerProfileRow,
  TEditor extends ServerProfileEditor
> {
  eyebrowEn: string
  eyebrowZh: string
  titleEn: string
  titleZh: string
  descriptionEn: string
  descriptionZh: string
  baseXPath: string
  steps: PathStep[]
  /** Lower-case noun without article, e.g. "RADIUS server profile". */
  nounEn: string
  nounZh: string
  entityTitleEn: string
  entityTitleZh: string
  emptyIcon: ReactNode
  columns: Array<ServerProfileColumn<TRow>>
  readRow: (entry: XmlElement) => TRow
  createEditor: () => TEditor
  editEditor: (row: TRow) => TEditor
  cloneEditor?: (row: TRow, name: string) => TEditor
  cloneMode?: 'editor' | 'immediate'
  maxNameLength: number
  validate: (editor: TEditor, existingNames: string[], isEnglish: boolean) => string
  apply: (editor: TEditor) => XmlElement
  renderEditor: (context: ServerProfileEditorContext<TEditor>) => ReactNode
  exportCsv: (rows: TRow[], isEnglish: boolean) => ServerProfileExportData
  csvFilename: string
  searchPlaceholderEn: string
  searchPlaceholderZh: string
  emptyDescriptionEn: string
  emptyDescriptionZh: string
  emptyTitleEn?: string
  emptyTitleZh?: string
  editorWidth?: number
  nameColumnWidth?: string
}

export function ServerProfileListPage<
  TRow extends ServerProfileRow,
  TEditor extends ServerProfileEditor
>({
  eyebrowEn,
  eyebrowZh,
  titleEn,
  titleZh,
  descriptionEn,
  descriptionZh,
  baseXPath,
  steps,
  nounEn,
  nounZh,
  entityTitleEn,
  entityTitleZh,
  emptyIcon,
  columns,
  readRow,
  createEditor,
  editEditor,
  cloneEditor,
  cloneMode = 'editor',
  maxNameLength,
  validate,
  apply,
  renderEditor,
  exportCsv,
  csvFilename,
  searchPlaceholderEn,
  searchPlaceholderZh,
  emptyDescriptionEn,
  emptyDescriptionZh,
  emptyTitleEn,
  emptyTitleZh,
  editorWidth = 760,
  nameColumnWidth = '22%'
}: ServerProfileListPageProps<TRow, TEditor>): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'

  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<TEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [mutating, setMutating] = useState(false)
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
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setEntries([])
        } else {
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

  const rows = useMemo<TRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries
      .map((entry) => readRow(entry))
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => row.searchText.toLowerCase().includes(needle))
  }, [entries, query, readRow])

  const selectedRows = useMemo(
    () => rows.filter((row) => selectedKeys.includes(row.key)),
    [rows, selectedKeys]
  )
  const existingNames = useMemo(
    () => entries.map((entry) => entry.attributes.name ?? '').filter(Boolean),
    [entries]
  )
  const canEdit = !offline && !error && !loading

  const openCreate = (): void => {
    if (!canEdit) return
    setEditor(createEditor())
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: TRow): void => {
    if (!canEdit) return
    setEditor(editEditor(row))
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<TEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? `Changes to this ${nounEn} will be lost on close.`
          : `当前${nounZh}的修改尚未保存，关闭后会丢失。`,
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || !canEdit) return
    const name = editor.name.trim()
    const current = { ...editor, name } as TEditor
    const validation = validate(current, existingNames, isEnglish)
    if (validation) {
      setFormError(validation)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = apply(current)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : { action: 'edit', xpath: entryXPath(baseXPath, editor.originalName), element: serializeElement(entry) }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `${nounEn} “${name}” created (not yet committed).`
            : `已创建${nounZh}“${name}”（尚未提交）。`
          : isEnglish
            ? `${nounEn} “${name}” saved (not yet committed).`
            : `已保存${nounZh}“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      setFormError('')
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteRows = async (rowsToDelete: TRow[]): Promise<void> => {
    if (!canEdit || rowsToDelete.length === 0 || mutating) return
    const count = rowsToDelete.length
    const ok = await confirm({
      title: isEnglish ? `Delete ${entityTitleEn}` : `删除${entityTitleZh}`,
      message:
        count === 1
          ? isEnglish
            ? `Delete ${nounEn} “${rowsToDelete[0].name}”?`
            : `确定删除${nounZh}“${rowsToDelete[0].name}”吗？`
          : isEnglish
            ? `Delete ${count} selected ${nounEn}s?`
            : `确定删除选中的 ${count} 个${nounZh}吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    setMutating(true)
    try {
      for (const row of rowsToDelete) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(baseXPath, row.name) }))
      }
      notify(
        isEnglish
          ? `${count} ${nounEn}(s) deleted (not yet committed).`
          : `已删除 ${count} 个${nounZh}（尚未提交）。`,
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    } finally {
      setMutating(false)
    }
  }

  const cloneRow = async (row: TRow): Promise<void> => {
    if (!canEdit || mutating) return
    const name = uniqueCopyName(row.name, existingNames, maxNameLength)
    if (cloneMode === 'immediate') {
      setMutating(true)
      try {
        const copy = cloneElement(row.entry)
        copy.attributes = { ...copy.attributes, name }
        await unwrap(
          window.pa.executeRawApi({ action: 'set', xpath: baseXPath, element: serializeElement(copy) })
        )
        notify(isEnglish ? `Cloned as “${name}”.` : `已克隆为“${name}”。`, 'success')
        setSelectedKeys([])
        reload()
      } catch (cloneError) {
        notify(`${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`, 'error')
      } finally {
        setMutating(false)
      }
      return
    }
    if (!cloneEditor) return
    setEditor(cloneEditor(row, name))
    setDirty(false)
    setFormError('')
  }

  const toggleRow = (key: string, checked: boolean): void => {
    setSelectedKeys((current) =>
      checked
        ? current.includes(key)
          ? current
          : [...current, key]
        : current.filter((item) => item !== key)
    )
  }

  const allVisibleSelected = rows.length > 0 && rows.every((row) => selectedKeys.includes(row.key))

  const toggleAll = (checked: boolean): void => {
    setSelectedKeys(checked ? rows.map((row) => row.key) : [])
  }

  const handleExport = (): void => {
    const data = exportCsv(rows, isEnglish)
    downloadCsv(csvFilename, data.headers, data.rows)
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const activeEditor = editor
  const editorTitle = activeEditor
    ? activeEditor.isNew
      ? isEnglish
        ? `Add ${entityTitleEn}`
        : `新建${entityTitleZh}`
      : isEnglish
        ? `Edit “${activeEditor.originalName}”`
        : `编辑“${activeEditor.originalName}”`
    : ''

  return (
    <div className="page server-profile-page">
      <PageHeader
        eyebrow={isEnglish ? eyebrowEn : eyebrowZh}
        title={isEnglish ? titleEn : titleZh}
        description={isEnglish ? descriptionEn : descriptionZh}
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</Notice>
      ) : null}

      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? `Failed to load ${nounEn}s: ` : `${nounZh}读取失败：`}
            {error}
          </span>
          <button type="button" className="text-link server-profile-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar server-profile-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? searchPlaceholderEn : searchPlaceholderZh}
          />
          <div className="toolbar-meta server-profile-toolbar-meta">
            <span>{isEnglish ? `${rows.length} total` : `共 ${rows.length} 条`}</span>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={!canEdit}
            >
              {isEnglish ? 'Add' : '添加'}
            </Button>
          </div>
        </div>

        <div className="server-profile-actionbar">
          <Button
            variant="secondary"
            size="sm"
            icon={<Trash2 size={14} />}
            onClick={() => void deleteRows(selectedRows)}
            disabled={!canEdit || selectedRows.length === 0 || mutating}
          >
            {isEnglish ? 'Delete' : '删除'}
            {selectedRows.length > 1 ? ` (${selectedRows.length})` : ''}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<Copy size={14} />}
            onClick={() => {
              if (selectedRows.length === 1) void cloneRow(selectedRows[0])
            }}
            disabled={!canEdit || selectedRows.length !== 1 || mutating}
          >
            {isEnglish ? 'Clone' : '克隆'}
          </Button>
          <Button variant="ghost" size="sm" icon={<FileDown size={14} />} onClick={handleExport}>
            {isEnglish ? 'Export CSV' : '导出 CSV'}
          </Button>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : emptyIcon}
            title={
              query
                ? isEnglish
                  ? `No matching ${nounEn}s`
                  : `没有匹配的${nounZh}`
                : isEnglish
                  ? (emptyTitleEn ?? `No ${nounEn}s yet`)
                  : (emptyTitleZh ?? `还没有${nounZh}`)
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? emptyDescriptionEn
                  : emptyDescriptionZh
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={!canEdit}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table server-profile-table">
              <thead>
                <tr>
                  <th className="col-select">
                    <Checkbox
                      checked={allVisibleSelected}
                      onChange={(event) => toggleAll(event.target.checked)}
                      disabled={!canEdit}
                      aria-label={isEnglish ? 'Select all rows' : '选择全部'}
                    />
                  </th>
                  <th style={{ width: nameColumnWidth }}>{isEnglish ? 'Name' : '名称'}</th>
                  {columns.map((column) => (
                    <th key={column.key} style={column.width ? { width: column.width } : undefined}>
                      {isEnglish ? column.labelEn : column.labelZh}
                    </th>
                  ))}
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td className="col-select">
                      <Checkbox
                        checked={selectedKeys.includes(row.key)}
                        onChange={(event) => toggleRow(row.key, event.target.checked)}
                        disabled={!canEdit}
                        aria-label={isEnglish ? `Select ${row.name}` : `选择 ${row.name}`}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="link-cell server-profile-name"
                        title={row.name}
                        onClick={() => openEdit(row)}
                        disabled={!canEdit}
                      >
                        {row.name}
                      </button>
                    </td>
                    {columns.map((column) => (
                      <td key={column.key} className="server-profile-cell">
                        {column.render(row, isEnglish)}
                      </td>
                    ))}
                    <td className="col-actions">
                      <div className="row-actions">
                        <IconButton
                          label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                          onClick={() => openEdit(row)}
                          disabled={!canEdit}
                        >
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton
                          label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                          onClick={() => void cloneRow(row)}
                          disabled={!canEdit || mutating}
                        >
                          <Copy size={15} />
                        </IconButton>
                        <IconButton
                          label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                          tone="danger"
                          onClick={() => void deleteRows([row])}
                          disabled={!canEdit || mutating}
                        >
                          <Trash2 size={15} />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={editorTitle}
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={editorWidth}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="server-profile-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="server-profile-editor-form"
                loading={saving}
                disabled={saving || !canEdit}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <form
            id="server-profile-editor-form"
            className="server-profile-editor"
            onSubmit={submitEditor}
          >
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            {renderEditor({
              editor,
              update: updateEditor,
              isEnglish,
              disabled: saving || offline
            })}
            <div className="server-profile-editor-note">
              {isEnglish
                ? 'Only the candidate configuration is changed; commit to make the change active.'
                : '仅写入候选配置，提交后才会生效。'}
            </div>
          </form>
        ) : null}
      </Drawer>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Generic field-based server profiles (SAML IdP / MFA)                       */
/* -------------------------------------------------------------------------- */

export type MiscFieldType = 'text' | 'textarea' | 'checkbox' | 'select'

export interface MiscFieldConfig {
  key: string
  labelEn: string
  labelZh: string
  type?: MiscFieldType
  options?: string[]
  defaultValue?: string
  defaultChecked?: boolean
  maxLength?: number
  helpEn?: string
  helpZh?: string
  placeholder?: string
}

export interface MiscProfileRow extends ServerProfileRow {
  values: Record<string, string>
}

export interface MiscProfileEditor extends ServerProfileEditor {
  values: Record<string, string>
}

export function defaultMiscValues(fields: MiscFieldConfig[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of fields) {
    values[field.key] =
      field.type === 'checkbox' ? (field.defaultChecked ? 'yes' : 'no') : (field.defaultValue ?? '')
  }
  return values
}

export function readMiscValues(entry: XmlElement, fields: MiscFieldConfig[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of fields) {
    if (field.type === 'checkbox') {
      const raw = childOf(entry, field.key)?.text?.trim().toLowerCase() ?? ''
      const enabled = raw ? raw === 'yes' || raw === 'true' : Boolean(field.defaultChecked)
      values[field.key] = enabled ? 'yes' : 'no'
    } else {
      const text = childOf(entry, field.key)?.text?.trim() ?? ''
      values[field.key] = text || field.defaultValue || ''
    }
  }
  return values
}

export function applyMiscValues(
  entry: XmlElement,
  fields: MiscFieldConfig[],
  values: Record<string, string>
): void {
  for (const field of fields) {
    const value = values[field.key] ?? ''
    if (field.type === 'checkbox') {
      setYesNo(entry, field.key, value === 'yes')
    } else {
      setLeaf(entry, field.key, value.trim())
    }
  }
}

export function validateMiscFieldLengths(
  fields: MiscFieldConfig[],
  values: Record<string, string>,
  isEnglish: boolean
): string {
  for (const field of fields) {
    const value = values[field.key] ?? ''
    if (field.type !== 'checkbox' && field.maxLength && value.length > field.maxLength) {
      return isEnglish
        ? `${field.labelEn} must be at most ${field.maxLength} characters.`
        : `${field.labelZh}最多 ${field.maxLength} 个字符。`
    }
  }
  return ''
}

export function MiscFieldEditor({
  fields,
  values,
  isEnglish,
  disabled,
  onChange
}: {
  fields: MiscFieldConfig[]
  values: Record<string, string>
  isEnglish: boolean
  disabled: boolean
  onChange: (key: string, value: string) => void
}): JSX.Element {
  return (
    <>
      {fields.map((field) => {
        const label = isEnglish ? field.labelEn : field.labelZh
        const hint = isEnglish ? field.helpEn : field.helpZh
        if (field.type === 'checkbox') {
          return (
            <Checkbox
              key={field.key}
              checked={values[field.key] === 'yes'}
              label={label}
              disabled={disabled}
              onChange={(event) => onChange(field.key, event.target.checked ? 'yes' : 'no')}
            />
          )
        }
        return (
          <Field key={field.key} label={label} hint={hint}>
            {field.type === 'select' ? (
              <SelectInput
                value={values[field.key] ?? ''}
                disabled={disabled}
                onChange={(event) => onChange(field.key, event.target.value)}
              >
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {(field.options ?? []).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </SelectInput>
            ) : field.type === 'textarea' ? (
              <Textarea
                value={values[field.key] ?? ''}
                maxLength={field.maxLength}
                placeholder={field.placeholder}
                spellCheck={false}
                disabled={disabled}
                onChange={(event) => onChange(field.key, event.target.value)}
              />
            ) : (
              <TextInput
                value={values[field.key] ?? ''}
                maxLength={field.maxLength}
                placeholder={field.placeholder}
                spellCheck={false}
                disabled={disabled}
                onChange={(event) => onChange(field.key, event.target.value)}
              />
            )}
          </Field>
        )
      })}
    </>
  )
}
