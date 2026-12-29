import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Copy,
  FileDown,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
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
import '../components/BulkSelection.css'
import './HipProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'

interface HipProfileRow {
  entry: XmlElement
  name: string
  match: string
  description: string
}

interface HipProfileEditor {
  isNew: boolean
  originalName: string
  name: string
  match: string
  description: string
  entry: XmlElement | null
}

function readHip(entry: XmlElement): { match: string; description: string } {
  return {
    match: entry.children.find((child) => child.tag === 'match')?.text?.trim() ?? '',
    description: entry.children.find((child) => child.tag === 'description')?.text?.trim() ?? ''
  }
}

function setHipText(
  entry: XmlElement,
  tag: string,
  value: string,
  always: boolean
): void {
  const trimmed = value.trim()
  const existing = entry.children.find((child) => child.tag === tag)
  if (!trimmed && !always) {
    entry.children = entry.children.filter((child) => child.tag !== tag)
    return
  }
  if (existing) {
    existing.text = trimmed
    return
  }
  const node = emptyElement(tag)
  node.text = trimmed
  entry.children.push(node)
}

function applyHip(editor: HipProfileEditor): XmlElement {
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  setHipText(entry, 'description', editor.description, false)
  setHipText(entry, 'match', editor.match, true)
  return entry
}

interface SelectCheckboxProps {
  checked: boolean
  indeterminate?: boolean
  disabled?: boolean
  label?: string
  ariaLabel?: string
  title?: string
  onChange: (checked: boolean) => void
}

function SelectCheckbox({
  checked,
  indeterminate = false,
  disabled = false,
  label,
  ariaLabel,
  title,
  onChange
}: SelectCheckboxProps): JSX.Element {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <label className="checkbox bulk-checkbox" title={title}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="checkbox-box">
        {indeterminate ? <Minus size={12} strokeWidth={3} /> : <Check size={12} strokeWidth={3} />}
      </span>
      {label ? <span>{label}</span> : null}
    </label>
  )
}

export function HipProfilesPage(): JSX.Element {
  const { language, offline, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const profilesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles`
  const baseXPath = `${profilesBase}/hip-profiles`
  const objectsXPath = `${profilesBase}/hip-objects`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'profiles' },
      { key: 'hip-profiles' }
    ],
    [vsysName]
  )
  const objectSteps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'profiles' },
      { key: 'hip-objects' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<XmlElement[]>([])
  const [objects, setObjects] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set())
  const [editor, setEditor] = useState<HipProfileEditor | null>(null)
  const [criteriaOpen, setCriteriaOpen] = useState(false)
  const [criteriaObject, setCriteriaObject] = useState('')
  const [criteriaOperator, setCriteriaOperator] = useState<'and' | 'or'>('and')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [deleting, setDeleting] = useState(false)

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [result, objectResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: objectsXPath })).catch(
            () => null
          )
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement =>
              child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        const objectNode = objectResult ? parseConfigResponse(objectResult.raw, objectSteps) : null
        setObjects(
          (objectNode?.children ?? [])
            .filter(
              (child): child is XmlElement =>
                child.tag === 'entry' && Boolean(child.attributes.name)
            )
            .map((child) => child.attributes.name ?? '')
            .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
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
  }, [baseXPath, objectSteps, objectsXPath, reloadKey, steps])

  useEffect(() => {
    setSelectedKeys(new Set())
  }, [query, reloadKey])

  const rows = useMemo<HipProfileRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries
      .map((entry) => ({
        entry,
        name: entry.attributes.name ?? '',
        ...readHip(entry)
      }))
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) =>
      [row.name, row.match, row.description].join(' ').toLowerCase().includes(needle)
    )
  }, [entries, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)
  const canEdit = !offline && !error && !loading

  const selectedRows = useMemo(
    () => rows.filter((row) => selectedKeys.has(row.name)),
    [rows, selectedKeys]
  )
  const singleSelected = selectedRows.length === 1 ? selectedRows[0] : null
  const rowsSelected = rows.length > 0 && selectedRows.length === rows.length
  const rowsSome = selectedRows.length > 0 && !rowsSelected
  const pageSelected =
    pageItems.length > 0 && pageItems.every((row) => selectedKeys.has(row.name))
  const pageSome =
    pageItems.some((row) => selectedKeys.has(row.name)) && !pageSelected

  const toggleRow = (name: string, checked: boolean): void => {
    setSelectedKeys((current) => {
      const next = new Set(current)
      if (checked) next.add(name)
      else next.delete(name)
      return next
    })
  }
  const setPageSelection = (checked: boolean): void => {
    setSelectedKeys((current) => {
      const next = new Set(current)
      for (const row of pageItems) {
        if (checked) next.add(row.name)
        else next.delete(row.name)
      }
      return next
    })
  }
  const setRowsSelection = (checked: boolean): void => {
    setSelectedKeys((current) => {
      const next = new Set(current)
      for (const row of rows) {
        if (checked) next.add(row.name)
        else next.delete(row.name)
      }
      return next
    })
  }
  const clearSelection = (): void => setSelectedKeys(new Set())

  const openCreate = (): void => {
    if (!canEdit) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      match: '',
      description: '',
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: HipProfileRow): void => {
    if (!canEdit) return
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      match: row.match,
      description: row.description,
      entry: cloneElement(row.entry)
    })
    setDirty(false)
    setFormError('')
  }

  const openClone = (row: HipProfileRow): void => {
    if (!canEdit) return
    setEditor({
      isNew: true,
      originalName: '',
      name: uniqueCopyName(
        row.name,
        entries.map((entry) => entry.attributes.name ?? '').filter(Boolean),
        63
      ),
      match: row.match,
      description: row.description,
      entry: cloneElement(row.entry)
    })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<HipProfileEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const openCriteria = (): void => {
    if (!editor || objects.length === 0) return
    setCriteriaObject(objects[0] ?? '')
    setCriteriaOperator('and')
    setCriteriaOpen(true)
  }

  const addCriteria = (): void => {
    if (!editor || !criteriaObject) return
    const expression = `'${criteriaObject.replace(/'/g, "\\'")}'`
    updateEditor({
      match: editor.match.trim()
        ? `${editor.match.trim()} ${criteriaOperator} ${expression}`
        : expression
    })
    setCriteriaOpen(false)
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this HIP profile will be lost on close.'
          : '当前 HIP 配置文件的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setCriteriaOpen(false)
    setDirty(false)
    setFormError('')
  }

  const closeCriteria = (): void => {
    setCriteriaOpen(false)
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    setFormError('')
    if (!name) {
      setFormError(isEnglish ? 'Enter a HIP profile name.' : '请输入 HIP 配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (
      editor.isNew &&
      entries.some(
        (entry) =>
          (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase()
      )
    ) {
      setFormError(
        isEnglish
          ? 'A HIP profile with this name already exists.'
          : '已存在同名 HIP 配置文件。'
      )
      return
    }
    if (!editor.match.trim()) {
      setFormError(
        isEnglish
          ? 'Enter match criteria or add a criterion.'
          : '请输入匹配条件或添加匹配条件。'
      )
      return
    }
    if (editor.match.length > 2048) {
      setFormError(
        isEnglish
          ? 'Match criteria can be up to 2048 characters.'
          : '匹配条件最多 2048 个字符。'
      )
      return
    }
    if (editor.description.length > 255) {
      setFormError(
        isEnglish
          ? 'Description cannot exceed 255 characters.'
          : '描述不能超过 255 个字符。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyHip(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? {
                action: 'set',
                xpath: baseXPath,
                element: serializeElement(entry)
              }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `HIP profile “${name}” created (not yet committed).`
            : `已创建 HIP 配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `HIP profile “${name}” saved (not yet committed).`
            : `已保存 HIP 配置文件“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setCriteriaOpen(false)
      setDirty(false)
      clearSelection()
      reload()
    } catch (saveError) {
      setFormError(
        `${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`
      )
    } finally {
      setSaving(false)
    }
  }

  const removeRows = async (targets: HipProfileRow[]): Promise<void> => {
    if (offline || deleting || targets.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete HIP Profile' : '删除 HIP 配置文件',
      message:
        targets.length === 1
          ? isEnglish
            ? `Delete HIP profile “${targets[0].name}”?`
            : `确定删除 HIP 配置文件“${targets[0].name}”吗？`
          : isEnglish
            ? `Delete ${targets.length} selected HIP profiles?`
            : `确定删除选中的 ${targets.length} 个 HIP 配置文件吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: [
        isEnglish
          ? 'Deletion is written to the candidate configuration and takes effect after commit.'
          : '删除会写入候选配置，提交后生效。'
      ],
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      for (const row of targets) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(
        isEnglish
          ? `${targets.length} HIP profile(s) deleted (not yet committed).`
          : `已删除 ${targets.length} 个 HIP 配置文件（尚未提交）。`,
        'success'
      )
      clearSelection()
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
    const header = isEnglish
      ? ['Name', 'Location', 'Match', 'Description']
      : ['名称', '位置', '匹配', '描述']
    const lines = rows.map((row) =>
      [row.name, vsysName, row.match, row.description]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'hip-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const submitEditor = (): void => {
    void save()
  }

  const editorSaveDisabled =
    !editor || saving || offline || !editor.name.trim() || !editor.match.trim()

  const editorTitle = editor
    ? editor.isNew
      ? isEnglish
        ? 'New HIP Profile'
        : '新建 HIP 配置文件'
      : isEnglish
        ? `Edit “${editor.originalName}”`
        : `编辑 HIP 配置文件“${editor.originalName}”`
    : ''

  return (
    <div className="page hip-profiles-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > GlobalProtect' : '对象 > GlobalProtect'}
        title={isEnglish ? 'HIP Profiles' : 'HIP 配置文件'}
        description={
          isEnglish
            ? 'Build Host Information Profile match expressions from HIP objects for GlobalProtect policies.'
            : '使用 HIP 对象构建主机信息配置文件匹配表达式，供 GlobalProtect 策略引用。'
        }
        actions={
          <Button
            variant="primary"
            icon={<Plus size={17} />}
            onClick={openCreate}
            disabled={!canEdit || deleting}
            title={offline ? (isEnglish ? 'Editing is disabled offline' : '离线状态下无法编辑') : undefined}
          >
            {isEnglish ? 'New HIP profile' : '新建 HIP 配置文件'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load HIP profiles: ' : 'HIP 配置文件读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar hip-profile-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish ? 'Search HIP profiles or match...' : '搜索 HIP 配置文件或匹配条件...'
            }
          />
          <div className="toolbar-meta hip-profile-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${rows.length} total` : `共 ${rows.length} 条`}</span>
            )}
            <Button
              variant="ghost"
              size="sm"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              PDF/CSV
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Reload' : '重新读取'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <ShieldCheck size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching HIP profiles'
                  : '没有匹配的 HIP 配置文件'
                : isEnglish
                  ? 'No HIP profiles yet'
                  : '还没有 HIP 配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a HIP profile and combine HIP objects into a match expression.'
                  : '创建 HIP 配置文件，并将多个 HIP 对象组合为匹配表达式。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear Search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={!canEdit}
                >
                  {isEnglish ? 'New HIP profile' : '新建 HIP 配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="bulk-bar">
              <SelectCheckbox
                checked={rowsSelected}
                indeterminate={rowsSome}
                disabled={loading || deleting}
                label={
                  isEnglish
                    ? `Select all filtered (${total})`
                    : `全选筛选结果（${total}）`
                }
                ariaLabel={isEnglish ? 'Select all filtered HIP profiles' : '全选筛选结果'}
                onChange={setRowsSelection}
              />
              <span className="bulk-count">
                {isEnglish
                  ? `${selectedRows.length} selected`
                  : `已选 ${selectedRows.length} 项`}
              </span>
              {selectedRows.length > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={clearSelection}
                  disabled={deleting}
                >
                  {isEnglish ? 'Clear selection' : '清除选择'}
                </Button>
              ) : null}
              <div className="bulk-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Copy size={14} />}
                  onClick={() => singleSelected && openClone(singleSelected)}
                  disabled={!singleSelected || !canEdit || deleting}
                >
                  {isEnglish ? 'Clone' : '克隆'}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={14} />}
                  onClick={() => void removeRows(selectedRows)}
                  disabled={offline || deleting || selectedRows.length === 0}
                  loading={deleting}
                >
                  {isEnglish ? 'Delete Selected' : '删除所选'}
                </Button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table bulk-table hip-profile-table">
                <thead>
                  <tr>
                    <th className="bulk-select-col" scope="col">
                      <SelectCheckbox
                        checked={pageSelected}
                        indeterminate={pageSome}
                        disabled={loading || deleting}
                        ariaLabel={isEnglish ? 'Select all on this page' : '全选当前页'}
                        onChange={setPageSelection}
                      />
                    </th>
                    <th style={{ width: '18%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '10%' }}>{isEnglish ? 'Location' : '位置'}</th>
                    <th style={{ width: '34%' }}>{isEnglish ? 'Match' : '匹配'}</th>
                    <th>{isEnglish ? 'Description' : '描述'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr
                      key={row.name}
                      className={selectedKeys.has(row.name) ? 'bulk-row-selected' : undefined}
                    >
                      <td className="bulk-select-col">
                        <SelectCheckbox
                          checked={selectedKeys.has(row.name)}
                          disabled={loading || deleting}
                          ariaLabel={
                            isEnglish
                              ? `Select HIP profile ${row.name}`
                              : `选择 HIP 配置文件 ${row.name}`
                          }
                          onChange={(checked) => toggleRow(row.name, checked)}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          title={row.name}
                          onClick={() => openEdit(row)}
                          disabled={!canEdit || deleting}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>{vsysName}</td>
                      <td>
                        {row.match ? (
                          <span className="hip-match-cell" title={row.match}>
                            {row.match}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        {row.description ? (
                          <span className="cell-description" title={row.description}>
                            {row.description}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? 'Edit' : '编辑'}
                            onClick={() => openEdit(row)}
                            disabled={!canEdit || deleting}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? 'Clone' : '克隆'}
                            onClick={() => openClone(row)}
                            disabled={!canEdit || deleting}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? 'Delete' : '删除'}
                            tone="danger"
                            onClick={() => void removeRows([row])}
                            disabled={!canEdit || deleting}
                          >
                            <Trash2 size={16} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              pageCount={pageCount}
              total={total}
              onChange={setPage}
            />
          </>
        )}
      </section>

      <Modal
        open={editor !== null}
        title={editorTitle}
        width={640}
        onClose={() => {
          if (!criteriaOpen) void requestClose()
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => void requestClose()}
              disabled={saving}
            >
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="hip-profile-form"
              loading={saving}
              disabled={editorSaveDisabled}
            >
              {isEnglish ? 'Save HIP Profile' : '保存 HIP 配置文件'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form
            id="hip-profile-form"
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault()
              submitEditor()
            }}
          >
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              hint={
                isEnglish
                  ? 'Letters, numbers, dots, underscores and hyphens; maximum 63 characters. The name is fixed after creation.'
                  : '支持字母、数字、点、下划线和短横线，最多 63 个字符；创建后名称不可修改。'
              }
              htmlFor="hip-profile-name"
            >
              <TextInput
                id="hip-profile-name"
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={63}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Field
              label={isEnglish ? 'Description' : '描述'}
              hint={isEnglish ? 'Optional, maximum 255 characters.' : '可选，最多 255 个字符。'}
              htmlFor="hip-profile-description"
            >
              <TextInput
                id="hip-profile-description"
                value={editor.description}
                maxLength={255}
                spellCheck={false}
                onChange={(event) => updateEditor({ description: event.target.value })}
              />
            </Field>
            <Field
              label={isEnglish ? 'Match' : '匹配'}
              required
              hint={
                isEnglish
                  ? 'Quote HIP object names and combine them with and / or.'
                  : 'HIP 对象名称需加引号，并使用 and / or 组合。'
              }
              htmlFor="hip-profile-match"
            >
              <Textarea
                id="hip-profile-match"
                className="hip-match-textarea"
                value={editor.match}
                rows={4}
                spellCheck={false}
                placeholder={
                  isEnglish ? "'HIP object 1' and 'HIP object 2'" : "'HIP 对象 1' and 'HIP 对象 2'"
                }
                onChange={(event) => updateEditor({ match: event.target.value })}
              />
            </Field>
            <div className="hip-profile-match-actions">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                icon={<Plus size={14} />}
                onClick={openCriteria}
                disabled={saving || objects.length === 0}
                title={
                  objects.length === 0
                    ? isEnglish
                      ? 'Create a HIP object first'
                      : '请先创建 HIP 对象'
                    : undefined
                }
              >
                {isEnglish ? 'Add Match Criteria' : '添加匹配条件'}
              </Button>
              <span className="hip-profile-match-hint">
                {isEnglish
                  ? 'Appends a quoted HIP object name to the expression.'
                  : '将带引号的 HIP 对象名称追加到表达式末尾。'}
              </span>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={criteriaOpen && editor !== null}
        title={isEnglish ? 'Match Criteria' : '匹配条件'}
        width={460}
        onClose={closeCriteria}
        footer={
          <>
            <Button variant="secondary" onClick={closeCriteria} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              onClick={addCriteria}
              disabled={!criteriaObject || saving}
            >
              {isEnglish ? 'Add' : '添加'}
            </Button>
          </>
        }
      >
        <div className="form-stack">
          <Field label={isEnglish ? 'HIP Object' : 'HIP 对象'} required>
            <SelectInput
              value={criteriaObject}
              onChange={(event) => setCriteriaObject(event.target.value)}
            >
              <option value="" />
              {objects.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={isEnglish ? 'Combine' : '组合方式'}>
            <SelectInput
              value={criteriaOperator}
              onChange={(event) =>
                setCriteriaOperator(event.target.value === 'or' ? 'or' : 'and')
              }
            >
              <option value="and">AND</option>
              <option value="or">OR</option>
            </SelectInput>
          </Field>
          <p className="modal-description">
            {isEnglish
              ? 'This adds a quoted HIP object criterion to the Match expression.'
              : '此操作会把带引号的 HIP 对象条件追加到匹配表达式。'}
          </p>
        </div>
      </Modal>
    </div>
  )
}
