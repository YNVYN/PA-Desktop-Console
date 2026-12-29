import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  Users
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
  Button,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  MultiSelect,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './DynamicUserGroupsPage.css'

const DEVICE_NAME = 'localhost.localdomain'

type DugRow = {
  entry: XmlElement
  name: string
  filter: string
  description: string
  tags: string[]
}

type DugEditor = {
  isNew: boolean
  originalName: string
  name: string
  description: string
  filter: string
  tags: string[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() ?? ''
}

function readMembers(parent: XmlElement | null | undefined): string[] {
  return (parent?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readGroup(entry: XmlElement): { filter: string; description: string; tags: string[] } {
  return {
    filter: readText(entry, 'filter'),
    description: readText(entry, 'description'),
    tags: readMembers(childOf(entry, 'tag'))
  }
}

/** Set a known leaf, updating the existing node in place so attributes survive. */
function setLeaf(parent: XmlElement, tag: string, value: string): void {
  const matches = parent.children.filter((child) => child.tag === tag)
  if (!value) {
    parent.children = parent.children.filter((child) => child.tag !== tag)
    return
  }
  const existing = matches[0]
  if (existing) {
    existing.text = value
    parent.children = parent.children.filter((child) => child === existing || child.tag !== tag)
    return
  }
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

/** Replace member children of a known container while preserving unknown children and attributes. */
function writeMembers(container: XmlElement, tag: string, values: string[]): void {
  const matches = container.children.filter((child) => child.tag === tag)
  const existing = matches[0] ?? null
  const node = existing ?? (values.length > 0 ? emptyElement(tag) : null)
  if (!node) return
  node.children = node.children.filter((child) => child.tag !== 'member')
  for (const value of values) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  if (existing) {
    container.children = container.children.filter((child) => child === existing || child.tag !== tag)
  } else {
    container.children.push(node)
  }
  const hasContent =
    node.children.length > 0 || node.text.trim().length > 0 || Object.keys(node.attributes).length > 0
  if (!hasContent) {
    container.children = container.children.filter((child) => child !== node)
  }
}

function applyGroup(editor: DugEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'filter', editor.filter.trim())
  writeMembers(entry, 'tag', editor.tags)
  return entry
}

export function DynamicUserGroupsPage(): JSX.Element {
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
    [vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/dynamic-user-group`

  const [entries, setEntries] = useState<XmlElement[]>([])
  const [tagOptions, setTagOptions] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<DugEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [criteriaOpen, setCriteriaOpen] = useState(false)
  const [criteriaTag, setCriteriaTag] = useState('')
  const [criteriaOperator, setCriteriaOperator] = useState<'and' | 'or'>('and')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const vsysBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const emptyIfMissing = (failure: unknown): { raw: string } => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const [result, tagResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${vsysBase}/tag` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        const tagSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: 'tag' }
        ]
        setTagOptions(
          (parseConfigResponse(tagResult.raw, tagSteps)?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name ?? '')
            .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setEntries([])
          setTagOptions([])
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
  }, [baseXPath, reloadKey, steps, vsysName])

  const rows = useMemo<DugRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries
      .map((entry) => ({ entry, name: entry.attributes.name ?? '', ...readGroup(entry) }))
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) =>
      [row.name, row.filter, row.description, row.tags.join(' ')].join(' ').toLowerCase().includes(needle)
    )
  }, [entries, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor({ isNew: true, originalName: '', name: '', description: '', filter: '', tags: [], entry: null })
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: DugRow): void => {
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      description: row.description,
      filter: row.filter,
      tags: [...row.tags],
      entry: cloneElement(row.entry)
    })
    setFormError('')
    setDirty(false)
  }

  const openClone = (row: DugRow): void => {
    if (offline) return
    const name = uniqueCopyName(
      row.name,
      entries.map((entry) => entry.attributes.name ?? '').filter(Boolean),
      31
    )
    setEditor({
      isNew: true,
      originalName: '',
      name,
      description: row.description,
      filter: row.filter,
      tags: [...row.tags],
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<DugEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const openCriteria = (): void => {
    setCriteriaTag(tagOptions[0] ?? '')
    setCriteriaOperator('and')
    setCriteriaOpen(true)
  }

  const addCriteria = (): void => {
    if (!editor || !criteriaTag) return
    const expression = `'${criteriaTag.replace(/'/g, "\\'")}'`
    const nextFilter = editor.filter.trim()
      ? `${editor.filter.trim()} ${criteriaOperator} ${expression}`
      : expression
    updateEditor({ filter: nextFilter })
    setCriteriaOpen(false)
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this dynamic user group will be lost on close.'
          : '当前动态用户组的修改尚未保存，关闭后会丢失。',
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
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a name.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,31}$/.test(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (
      editor.isNew &&
      entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())
    ) {
      setFormError(
        isEnglish ? 'A dynamic user group with this name already exists.' : '已存在同名动态用户组。'
      )
      return
    }
    if (!editor.filter.trim()) {
      setFormError(
        isEnglish ? 'Enter match criteria or add a criterion.' : '请输入匹配条件或添加匹配条件。'
      )
      return
    }
    if (editor.filter.length > 2047) {
      setFormError(
        isEnglish ? 'Match criteria can be up to 2047 characters.' : '匹配条件最多 2047 个字符。'
      )
      return
    }
    if (editor.tags.length > 64) {
      setFormError(isEnglish ? 'Select at most 64 tags.' : '最多选择 64 个标记。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyGroup({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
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
            ? `Dynamic user group “${name}” created (not yet committed).`
            : `已创建动态用户组“${name}”（尚未提交）。`
          : isEnglish
            ? `Dynamic user group “${name}” saved (not yet committed).`
            : `已保存动态用户组“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeRow = async (row: DugRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Dynamic User Group' : '删除动态用户组',
      message: isEnglish
        ? `Delete dynamic user group “${row.name}”?`
        : `确定删除动态用户组“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(
        isEnglish
          ? `Dynamic user group “${row.name}” deleted (not yet committed).`
          : `已删除动态用户组“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Users', 'Tags']
    const lines = rows.map((row) =>
      [row.name, '', row.tags.join('; ')]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'dynamic-user-groups.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page dynamic-user-groups-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Dynamic User Groups' : '对象 > 动态用户组'}
        title={isEnglish ? 'Dynamic User Groups' : '动态用户组'}
        description={
          isEnglish
            ? 'Match users whose tags satisfy a PAN-OS filter expression; groups can be referenced by policies.'
            : '按 PAN-OS 标记表达式匹配用户；动态用户组可在安全策略中被引用。'
        }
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
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：动态用户组编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load dynamic user groups: ' : '动态用户组读取失败：'}
          {error}
          <button type="button" className="text-link dug-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar dug-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search name, match or tags...' : '搜索名称、匹配条件或标记...'}
          />
          <div className="toolbar-meta dug-toolbar-meta">
            {query ? (
              <span>{isEnglish ? `${total} matched` : `筛选出 ${total} 条`}</span>
            ) : (
              <span>{isEnglish ? `${total} total` : `共 ${total} 条`}</span>
            )}
            <Button variant="ghost" icon={<FileDown size={15} />} onClick={exportCsv} disabled={rows.length === 0}>
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add Dynamic User Group' : '新建动态用户组'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <Users size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching dynamic user groups'
                  : '没有匹配的动态用户组'
                : isEnglish
                  ? 'No dynamic user groups yet'
                  : '还没有动态用户组'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a group and define its match expression from user tags.'
                  : '新建动态用户组，并用用户标记编写匹配表达式。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear Search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add Dynamic User Group' : '新建动态用户组'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table dug-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Users' : '用户'}</th>
                    <th>{isEnglish ? 'Tags' : '标记'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <div className="dug-name-cell">
                          <span className="dug-name-icon" aria-hidden="true">
                            <Users size={16} />
                          </span>
                          <button
                            type="button"
                            className="link-cell"
                            title={row.name}
                            onClick={() => openEdit(row)}
                            disabled={loading}
                          >
                            {row.name}
                          </button>
                        </div>
                      </td>
                      <td>
                        <span className="muted">—</span>
                      </td>
                      <td>
                        {row.tags.length > 0 ? (
                          <div className="chips">
                            {row.tags.slice(0, 3).map((tag) => (
                              <span className="mini-chip" key={tag}>
                                {tag}
                              </span>
                            ))}
                            {row.tags.length > 3 ? (
                              <span className="more-count">+{row.tags.length - 3}</span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                            onClick={() => openClone(row)}
                            disabled={offline || loading}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void removeRow(row)}
                            disabled={offline || loading}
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
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add Dynamic User Group'
                : '新建动态用户组'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑动态用户组“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={620}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="dug-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline || !editor.name.trim() || !editor.filter.trim()}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save Dynamic User Group' : '保存动态用户组'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="dug-editor">
            <section className="dug-section">
              <div className="dug-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Name' : '名称'}
                required
                hint={
                  isEnglish
                    ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters.'
                    : '支持字母、数字、点、下划线和短横线，最多 31 个字符。'
                }
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example corp-users' : '例如 corp-users'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Description' : '描述'}>
                <TextInput
                  value={editor.description}
                  spellCheck={false}
                  placeholder={isEnglish ? 'Optional description' : '可选描述'}
                  onChange={(event) => updateEditor({ description: event.target.value })}
                />
              </Field>
            </section>

            <section className="dug-section">
              <div className="dug-section-head">
                <div>
                  <h3>{isEnglish ? 'Match Criteria' : '匹配条件'}</h3>
                  <p>
                    {isEnglish
                      ? 'Enter a PAN-OS user tag filter expression, or append quoted tags with the helper.'
                      : '填写 PAN-OS 用户标记过滤表达式，或使用辅助按钮追加带引号的标记。'}
                  </p>
                </div>
              </div>
              <Field
                label={isEnglish ? 'Match' : '匹配'}
                required
                hint={
                  isEnglish
                    ? "Match criteria, for example 'tag1' and 'tag2'; up to 2047 characters."
                    : "匹配条件，例如 'tag1' and 'tag2'；最多 2047 个字符。"
                }
              >
                <Textarea
                  value={editor.filter}
                  spellCheck={false}
                  rows={4}
                  placeholder={isEnglish ? "Match criteria, for example 'tag1' and 'tag2'" : "匹配条件，例如 'tag1' and 'tag2'"}
                  onChange={(event) => updateEditor({ filter: event.target.value })}
                />
              </Field>
              <Button
                variant="ghost"
                size="sm"
                icon={<Plus size={14} />}
                onClick={openCriteria}
                disabled={tagOptions.length === 0}
              >
                {isEnglish ? 'Add Match Criteria' : '添加匹配条件'}
              </Button>
              {tagOptions.length === 0 ? (
                <div className="dug-note">
                  {isEnglish
                    ? 'No tags exist on this device yet; create tags first to use the criteria helper.'
                    : '当前设备尚无可选标记；请先创建标记，再使用匹配条件辅助。'}
                </div>
              ) : null}
            </section>

            <section className="dug-section">
              <div className="dug-section-head">
                <div>
                  <h3>{isEnglish ? 'Tags' : '标记'}</h3>
                  <p>
                    {isEnglish
                      ? 'Select tags that belong to the matching users; up to 64 tags.'
                      : '选择匹配用户所属的标记；最多 64 个标记。'}
                  </p>
                </div>
                {editor.tags.length > 0 ? <span className="dug-count">{editor.tags.length}</span> : null}
              </div>
              <Field label={isEnglish ? 'Tags' : '标记'}>
                <MultiSelect
                  value={editor.tags}
                  onChange={(tags) => updateEditor({ tags })}
                  options={tagOptions}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Select or type tags...' : '选择或输入标记...'}
                  ariaLabel={isEnglish ? 'Tags' : '标记'}
                />
              </Field>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="dug-note">
              {isEnglish
                ? 'Unknown configuration nodes and attributes inside the entry are preserved when saving.'
                : '保存时会保留条目中的未知配置节点与属性。'}
            </div>
          </div>
        ) : null}
      </Drawer>

      <Drawer
        open={criteriaOpen && editor !== null}
        title={isEnglish ? 'Add Match Criteria' : '添加匹配条件'}
        description={
          isEnglish
            ? 'This appends a quoted tag criterion to the Match expression.'
            : '此操作会把带引号的标记条件追加到匹配表达式。'
        }
        width={460}
        onClose={() => setCriteriaOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCriteriaOpen(false)}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              icon={<Tag size={14} />}
              disabled={!criteriaTag}
              onClick={addCriteria}
            >
              {isEnglish ? 'Add Criterion' : '添加条件'}
            </Button>
          </>
        }
      >
        <div className="form-stack">
          <Field label={isEnglish ? 'Tag' : '标记'} required>
            <SelectInput
              value={criteriaTag}
              onChange={(event) => setCriteriaTag(event.target.value)}
              autoFocus
            >
              <option value="" />
              {tagOptions.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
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
          <div className="dug-note">
            {isEnglish
              ? 'The tag is wrapped in single quotes so names with spaces or wildcards stay intact.'
              : '标记会被单引号包裹，包含空格或通配符时也能保持完整。'}
          </div>
        </div>
      </Drawer>
    </div>
  )
}
