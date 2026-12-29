import type { ComponentType, JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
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
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './SdwanProfilesPage.css'

export const SDWAN_DEVICE_NAME = 'localhost.localdomain'

export type SdwanProfileSource = 'vsys' | 'predefined'

export interface SdwanProfileRow {
  key: string
  name: string
  location: string
  source: SdwanProfileSource
  entry: XmlElement
}

export interface SdwanProfileColumn {
  key: string
  label: string
  labelZh: string
  width?: number
  value: (row: SdwanProfileRow, isEnglish: boolean) => string
}

export interface SdwanProfileDetailProps {
  row: SdwanProfileRow | null
  isNew: boolean
  readOnly: boolean
  isEnglish: boolean
  baseXPath: string
  existingNames: string[]
  onClose: (saved?: boolean) => void
}

/* -------------------------------------------------------------------------- */
/* XML helpers (preserve unknown nodes and attributes while editing known tags) */
/* -------------------------------------------------------------------------- */

export function entryChild(
  entry: XmlElement | null | undefined,
  ...path: string[]
): XmlElement | null {
  let current: XmlElement | null = entry ?? null
  for (const tag of path) {
    if (!current) return null
    current = current.children.find((child) => child.tag === tag) ?? null
  }
  return current
}

export function entryText(entry: XmlElement | null | undefined, ...path: string[]): string {
  return entryChild(entry, ...path)?.text?.trim() ?? ''
}

export function ensureChild(parent: XmlElement, tag: string): XmlElement {
  const existing = parent.children.find((child) => child.tag === tag)
  if (existing) return existing
  const node = emptyElement(tag)
  parent.children.push(node)
  return node
}

/** Set a known leaf, keeping the existing node so unknown attributes survive. */
export function setLeafText(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  const matches = parent.children.filter((child) => child.tag === tag)
  if (!trimmed) {
    parent.children = parent.children.filter((child) => child.tag !== tag)
    return
  }
  const existing = matches[0]
  if (existing) {
    existing.text = trimmed
    parent.children = parent.children.filter((child) => child === existing || child.tag !== tag)
    return
  }
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

/** Set a leaf at a nested path; when cleared, do not create missing containers. */
export function setNestedText(entry: XmlElement, path: string[], value: string): void {
  if (path.length === 0) return
  const trimmed = value.trim()
  const leaf = path[path.length - 1]
  if (!trimmed) {
    let owner: XmlElement | null = entry
    for (const tag of path.slice(0, -1)) {
      owner = owner?.children.find((child) => child.tag === tag) ?? null
      if (!owner) return
    }
    owner.children = owner.children.filter((child) => child.tag !== leaf)
    return
  }
  let parent = entry
  for (const tag of path.slice(0, -1)) parent = ensureChild(parent, tag)
  setLeafText(parent, leaf, trimmed)
}

function escapeEntryName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

function entryXPath(baseXPath: string, name: string): string {
  return `${baseXPath}/entry[@name='${escapeEntryName(name)}']`
}

export function sdwanLocationValue(row: SdwanProfileRow, isEnglish: boolean): string {
  if (row.source === 'predefined') return isEnglish ? 'Predefined' : '预定义'
  return row.location
}

/* -------------------------------------------------------------------------- */
/* Persistence                                                                */
/* -------------------------------------------------------------------------- */

export interface SdwanProfileSaveContext {
  row: SdwanProfileRow | null
  isNew: boolean
  readOnly: boolean
  isEnglish: boolean
  baseXPath: string
  existingNames: string[]
  notify: (message: string, tone?: 'success' | 'error' | 'info') => void
}

/**
 * Validate the profile name, clone the existing entry and apply only the known
 * XML mutations supplied by the caller. Unknown children and attributes stay.
 */
export async function saveSdwanProfileEntry(
  context: SdwanProfileSaveContext,
  name: string,
  mutate: (entry: XmlElement) => void
): Promise<void> {
  if (context.readOnly) return
  const trimmed = name.trim()
  if (!trimmed) {
    throw new Error(context.isEnglish ? 'Name is required.' : '请输入名称。')
  }
  if (trimmed.length > 31) {
    throw new Error(context.isEnglish ? 'Name must be at most 31 characters.' : '名称最多 31 个字符。')
  }
  if (
    context.existingNames.some(
      (item) =>
        item.toLowerCase() === trimmed.toLowerCase() &&
        (!context.row || item.toLowerCase() !== context.row.name.toLowerCase())
    )
  ) {
    throw new Error(context.isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。')
  }
  const entry = context.row?.entry ? cloneElement(context.row.entry) : emptyElement('entry')
  entry.attributes.name = trimmed
  mutate(entry)
  const xpath = context.isNew
    ? context.baseXPath
    : entryXPath(context.baseXPath, context.row?.name ?? trimmed)
  await unwrap(
    window.pa.executeRawApi({
      action: context.isNew ? 'set' : 'edit',
      xpath,
      element: serializeElement(entry)
    })
  )
  context.notify(
    context.isNew
      ? context.isEnglish
        ? `Profile “${trimmed}” created (not yet committed).`
        : `已创建配置文件“${trimmed}”（尚未提交）。`
      : context.isEnglish
        ? `Profile “${trimmed}” saved (not yet committed).`
        : `配置文件“${trimmed}”已保存（尚未提交）。`,
    'success'
  )
}

/* -------------------------------------------------------------------------- */
/* Shared detail chrome                                                       */
/* -------------------------------------------------------------------------- */

export function SdwanProfileNameField({
  value,
  onChange,
  isEnglish,
  isNew,
  readOnly,
  inputId
}: {
  value: string
  onChange: (value: string) => void
  isEnglish: boolean
  isNew: boolean
  readOnly: boolean
  inputId: string
}): JSX.Element {
  return (
    <Field
      label={isEnglish ? 'Name' : '名称'}
      required
      htmlFor={inputId}
      hint={
        isNew
          ? isEnglish
            ? 'Up to 31 characters.'
            : '最多 31 个字符。'
          : isEnglish
            ? 'The name cannot be changed after creation.'
            : '创建后名称不可修改。'
      }
    >
      <TextInput
        id={inputId}
        value={value}
        disabled={!isNew || readOnly}
        maxLength={31}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  )
}

export function SdwanProfileDrawer({
  isEnglish,
  title,
  readOnly,
  saving,
  offline,
  dirty,
  formError,
  width = 700,
  onClose,
  onSave,
  children
}: {
  isEnglish: boolean
  title: string
  readOnly: boolean
  saving: boolean
  offline: boolean
  dirty: boolean
  formError: string
  width?: number
  onClose: (saved?: boolean) => void
  onSave: () => Promise<void>
  children: ReactNode
}): JSX.Element {
  const { confirm } = useApp()

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty && !readOnly) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this profile will be lost on close.'
          : '当前配置文件的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    onClose(false)
  }

  return (
    <Drawer
      open
      title={title}
      eyebrow={isEnglish ? 'Objects > SD-WAN' : '对象 > SD-WAN'}
      description={
        readOnly
          ? isEnglish
            ? 'Read-only profile; no changes can be saved.'
            : '只读配置文件，无法保存修改。'
          : isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '修改会写入候选配置，提交后生效。'
      }
      width={width}
      onClose={() => {
        void requestClose()
      }}
      footer={
        readOnly ? (
          <Button variant="secondary" onClick={() => onClose(false)}>
            {isEnglish ? 'Close' : '关闭'}
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              loading={saving}
              disabled={saving || offline}
              onClick={() => {
                void onSave()
              }}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        )
      }
    >
      {formError ? <Notice tone="danger">{formError}</Notice> : null}
      {children}
    </Drawer>
  )
}

/* -------------------------------------------------------------------------- */
/* List page                                                                  */
/* -------------------------------------------------------------------------- */

interface SdwanProfileListPageProps {
  pageId: string
  title: string
  titleZh: string
  itemsLabel: string
  itemsLabelZh: string
  eyebrow: string
  eyebrowZh: string
  description: string
  descriptionZh: string
  emptyHint: string
  emptyHintZh: string
  emptyIcon: ReactNode
  profilePath: string
  includePredefined?: boolean
  columns: SdwanProfileColumn[]
  exportName: string
  detail: ComponentType<SdwanProfileDetailProps>
}

async function loadSdwanRows(
  xpath: string,
  steps: PathStep[],
  fallbackSteps: PathStep[] | null,
  source: SdwanProfileSource,
  location: string
): Promise<SdwanProfileRow[]> {
  try {
    const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath }))
    let node = parseConfigResponse(result.raw, steps)
    if (!node && fallbackSteps) node = parseConfigResponse(result.raw, fallbackSteps)
    return (node?.children ?? [])
      .filter(
        (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
      )
      .map((entry) => ({
        key: `${source}:${entry.attributes.name ?? ''}`,
        name: entry.attributes.name ?? '',
        location,
        source,
        entry
      }))
  } catch (loadError) {
    if (isMissingNodeError(loadError)) return []
    throw loadError
  }
}

export function SdwanProfileListPage({
  pageId,
  title,
  titleZh,
  itemsLabel,
  itemsLabelZh,
  eyebrow,
  eyebrowZh,
  description,
  descriptionZh,
  emptyHint,
  emptyHintZh,
  emptyIcon,
  profilePath,
  includePredefined = false,
  columns,
  exportName,
  detail
}: SdwanProfileListPageProps): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: SDWAN_DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'profiles' },
      { key: profilePath }
    ],
    [vsysName, profilePath]
  )
  const baseXPath = `/config/devices/entry[@name='${SDWAN_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/${profilePath}`

  const [entries, setEntries] = useState<SdwanProfileRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [editor, setEditor] = useState<{
    row: SdwanProfileRow | null
    isNew: boolean
    readOnly: boolean
  } | null>(null)

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    const predefinedSteps: PathStep[] = [
      { key: 'predefined' },
      { key: 'profiles' },
      { key: profilePath }
    ]
    const predefinedFallback: PathStep[] = [{ key: profilePath }]
    void (async () => {
      try {
        const custom = await loadSdwanRows(baseXPath, steps, null, 'vsys', vsysName)
        const predefined = includePredefined
          ? await loadSdwanRows(
              `/config/predefined/profiles/${profilePath}`,
              predefinedSteps,
              predefinedFallback,
              'predefined',
              'Predefined'
            )
          : []
        if (!cancelled) setEntries([...custom, ...predefined])
      } catch (loadError) {
        if (!cancelled) {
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
  }, [baseXPath, pageId, reloadKey, steps, vsysName, includePredefined, profilePath])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      left.name.localeCompare(right.name, undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((row) =>
      [row.name, row.location, ...columns.map((column) => column.value(row, isEnglish))]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query, columns, isEnglish])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const existingNames = useMemo(() => entries.map((entry) => entry.name), [entries])

  const openCreate = (): void => {
    if (offline) return
    setEditor({ row: null, isNew: true, readOnly: false })
  }

  const openRow = (row: SdwanProfileRow): void => {
    setEditor({
      row,
      isNew: false,
      readOnly: row.source !== 'vsys' || offline
    })
  }

  const openClone = (row: SdwanProfileRow): void => {
    if (offline) return
    const name = uniqueCopyName(row.name, existingNames, 31)
    const preview: SdwanProfileRow = {
      key: `clone:${row.key}`,
      name,
      location: vsysName,
      source: 'vsys',
      entry: cloneElement(row.entry)
    }
    setEditor({ row: preview, isNew: true, readOnly: false })
  }

  const removeRow = async (row: SdwanProfileRow): Promise<void> => {
    if (offline || deleting || row.source !== 'vsys') return
    const ok = await confirm({
      title: isEnglish ? `Delete ${title}` : `删除${titleZh}`,
      message: isEnglish ? `Delete ${title} “${row.name}”?` : `确定删除${titleZh}“${row.name}”吗？`,
      details: [
        isEnglish
          ? 'Changes are written to the candidate configuration and take effect after commit.'
          : '修改会写入候选配置，提交后生效。'
      ],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: entryXPath(baseXPath, row.name)
        })
      )
      notify(
        isEnglish
          ? `${title} “${row.name}” deleted (not yet committed).`
          : `${titleZh}“${row.name}”已删除（尚未提交）。`,
        'success'
      )
      setEditor((current) =>
        current && !current.isNew && current.row?.key === row.key ? null : current
      )
      reload()
    } catch (deleteError) {
      notify(
        `${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`,
        'error'
      )
    } finally {
      setDeleting(false)
    }
  }

  const exportCsv = (): void => {
    const header = columns.map((column) =>
      isEnglish ? column.label : column.labelZh || column.label
    )
    const lines = rows.map((row) =>
      columns
        .map((column) => `"${String(column.value(row, isEnglish)).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${exportName}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const newLabel = isEnglish ? `New ${title}` : `新建${titleZh}`
  const tableMinWidth =
    columns.reduce((sum, column) => sum + (column.width ?? 140), 0) + 132

  return (
    <div className={`page sdwan-profiles-page sdwan-profiles-${pageId.replace(/[^a-z0-9]+/gi, '-')}`}>
      <PageHeader
        eyebrow={isEnglish ? eyebrow : eyebrowZh}
        title={isEnglish ? title : titleZh}
        description={isEnglish ? description : descriptionZh}
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Refresh' : '刷新'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {newLabel}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish
            ? 'Offline: editing is disabled.'
            : `当前离线：${titleZh}编辑已禁用。`}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? `Failed to load ${title}: ` : `${titleZh}读取失败：`}
            {error}
          </span>
          <button type="button" className="text-link sdwan-profile-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar sdwan-profile-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? `Search ${itemsLabel}...` : `搜索${itemsLabelZh}...`}
          />
          <div className="toolbar-meta sdwan-profile-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${total} total` : `共 ${total} 条`}</span>
            )}
            <Button
              variant="secondary"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : emptyIcon}
            title={
              query
                ? isEnglish
                  ? `No matching ${itemsLabel}`
                  : `没有匹配的${itemsLabelZh}`
                : isEnglish
                  ? `No ${itemsLabel} yet`
                  : `还没有${itemsLabelZh}`
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? emptyHint
                  : emptyHintZh
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={offline || loading}
                >
                  {newLabel}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table
                className="data-table sdwan-profile-table"
                style={{ minWidth: tableMinWidth }}
              >
                <colgroup>
                  {columns.map((column) => (
                    <col
                      key={column.key}
                      style={column.width ? { width: column.width } : undefined}
                    />
                  ))}
                  <col style={{ width: 132 }} />
                </colgroup>
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th key={column.key}>
                        {isEnglish ? column.label : column.labelZh || column.label}
                      </th>
                    ))}
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
                      {columns.map((column) => {
                        const text = column.value(row, isEnglish)
                        if (column.key === 'name') {
                          return (
                            <td key={column.key}>
                              <button
                                type="button"
                                className="link-cell"
                                title={row.name}
                                onClick={() => openRow(row)}
                              >
                                {text}
                              </button>
                            </td>
                          )
                        }
                        if (column.key === 'location') {
                          return (
                            <td key={column.key}>
                              <Badge tone={row.source === 'predefined' ? 'violet' : 'neutral'}>
                                {text}
                              </Badge>
                            </td>
                          )
                        }
                        return (
                          <td key={column.key} title={text}>
                            {text}
                          </td>
                        )
                      })}
                      <td className="col-actions">
                        {row.source === 'vsys' ? (
                          <div className="row-actions">
                            <IconButton
                              label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                              onClick={() => openRow(row)}
                              disabled={offline || loading}
                            >
                              <Pencil size={15} />
                            </IconButton>
                            <IconButton
                              label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                              onClick={() => openClone(row)}
                              disabled={offline || loading}
                            >
                              <Copy size={15} />
                            </IconButton>
                            <IconButton
                              label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                              tone="danger"
                              onClick={() => void removeRow(row)}
                              disabled={offline || loading || deleting}
                            >
                              <Trash2 size={15} />
                            </IconButton>
                          </div>
                        ) : (
                          <Badge tone="neutral">{isEnglish ? 'Read-only' : '只读'}</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      {editor
        ? (() => {
            const DetailComponent = detail
            const detailKey = editor.isNew
              ? `new:${editor.row?.key ?? 'blank'}:${editor.row?.name ?? ''}`
              : `edit:${editor.row?.key ?? ''}:${editor.readOnly ? 'ro' : 'rw'}`
            return (
              <DetailComponent
                key={detailKey}
                row={editor.row}
                isNew={editor.isNew}
                readOnly={editor.readOnly}
                isEnglish={isEnglish}
                baseXPath={baseXPath}
                existingNames={existingNames}
                onClose={(saved) => {
                  setEditor(null)
                  if (saved) reload()
                }}
              />
            )
          })()
        : null}
    </div>
  )
}
