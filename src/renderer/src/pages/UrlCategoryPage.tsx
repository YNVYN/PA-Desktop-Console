import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  Globe,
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
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './UrlCategoryPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const TYPES = ['URL List', 'Category Match'] as const
type UrlCategoryType = (typeof TYPES)[number]

type UrlCatRow = {
  entry: XmlElement
  key: string
  name: string
  location: string
  description: string
  type: string
  sites: string[]
}

type UrlCatEditor = {
  isNew: boolean
  originalName: string
  name: string
  description: string
  type: UrlCategoryType
  sites: string[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function readSites(entry: XmlElement): string[] {
  return (childOf(entry, 'list')?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readRow(entry: XmlElement, vsysName: string): UrlCatRow {
  return {
    entry,
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    location: vsysName,
    description: readText(entry, 'description'),
    type: readText(entry, 'type', 'URL List'),
    sites: readSites(entry)
  }
}

function toEditor(row: UrlCatRow): UrlCatEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    description: row.description,
    type: row.type === 'Category Match' ? 'Category Match' : 'URL List',
    sites: [...row.sites],
    entry: cloneElement(row.entry)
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
function writeMembers(parent: XmlElement, tag: string, values: string[]): void {
  const unique = values.map((value) => value.trim()).filter(Boolean)
  const matches = parent.children.filter((child) => child.tag === tag)
  const existing = matches[0] ?? null
  const node = existing ?? (unique.length > 0 ? emptyElement(tag) : null)
  if (!node) return
  node.children = node.children.filter((child) => child.tag !== 'member')
  for (const value of unique) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  if (existing) {
    parent.children = parent.children.filter((child) => child === existing || child.tag !== tag)
  } else {
    parent.children.push(node)
  }
  const hasContent =
    node.children.length > 0 || node.text.trim().length > 0 || Object.keys(node.attributes).length > 0
  if (!hasContent) {
    parent.children = parent.children.filter((child) => child !== node)
  }
}

function applyCategory(editor: UrlCatEditor, sites: string[]): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'type', editor.type)
  writeMembers(entry, 'list', sites)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z._-][ 0-9A-Za-z._-]{0,30}$/.test(value)
}

function parseSites(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function UrlCategoryPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/custom-url-category`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'profiles' },
      { key: 'custom-url-category' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<UrlCatEditor | null>(null)
  const [sitesText, setSitesText] = useState('')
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
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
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

  const rows = useMemo<UrlCatRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries
      .map((entry) => readRow(entry, vsysName))
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) =>
      [row.name, row.description, row.type, row.sites.join(' ')].join(' ').toLowerCase().includes(needle)
    )
  }, [entries, query, vsysName])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      type: 'URL List',
      sites: [],
      entry: null
    })
    setSitesText('')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: UrlCatRow): void => {
    setEditor(toEditor(row))
    setSitesText(row.sites.join('\n'))
    setFormError('')
    setDirty(false)
  }

  const openClone = (row: UrlCatRow): void => {
    if (offline) return
    setEditor({
      ...toEditor(row),
      isNew: true,
      originalName: '',
      name: uniqueCopyName(
        row.name,
        entries.map((entry) => entry.attributes.name ?? '').filter(Boolean),
        31
      ),
      entry: null
    })
    setSitesText(row.sites.join('\n'))
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<UrlCatEditor>): void => {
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
          ? 'Changes to this URL category will be lost on close.'
          : '当前 URL 类别的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a URL category name.' : '请输入 URL 类别名称。')
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name must start with a letter, dot, underscore or hyphen and may contain up to 31 letters, numbers, spaces, dots, underscores or hyphens.'
          : '名称必须以字母、点、下划线或短横线开头，最多 31 个字符，仅支持字母、数字、空格、点、下划线和短横线。'
      )
      return
    }
    if (
      editor.isNew &&
      entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())
    ) {
      setFormError(isEnglish ? 'A URL category with this name already exists.' : '已存在同名 URL 类别。')
      return
    }
    const sites = parseSites(sitesText)
    if (sites.some((site) => site.length > 255)) {
      setFormError(
        isEnglish ? 'Each site entry can be up to 255 characters.' : '每个站点条目最多 255 个字符。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyCategory({ ...editor, name }, sites)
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
            ? `URL category “${name}” created (not yet committed).`
            : `已创建 URL 类别“${name}”（尚未提交）。`
          : isEnglish
            ? `URL category “${name}” saved (not yet committed).`
            : `已保存 URL 类别“${name}”（尚未提交）。`,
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

  const removeRow = async (row: UrlCatRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete URL Category' : '删除 URL 类别',
      message: isEnglish
        ? `Delete URL category “${row.name}”?`
        : `确定删除 URL 类别“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? [
            'Deletion is written to the candidate configuration and takes effect after commit.',
            'URL categories may be referenced by URL filtering profiles and security policies.'
          ]
        : ['删除会写入候选配置，提交后生效。', 'URL 类别可能被 URL 过滤配置文件和安全策略引用。'],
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
          ? `URL category “${row.name}” deleted (not yet committed).`
          : `已删除 URL 类别“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Type', 'Description', 'Sites']
    const lines = rows.map((row) =>
      [row.name, row.location, row.type, row.description, row.sites.join('\n')]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'url-categories.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page url-category-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Custom Objects > URL Category' : '对象 > 自定义对象 > URL 类别'}
        title={isEnglish ? 'URL Categories' : 'URL 类别'}
        description={
          isEnglish
            ? 'Create custom URL categories from URL lists or category matches for URL filtering and policies.'
            : '通过 URL 列表或类别匹配创建自定义 URL 类别，供 URL 过滤与安全策略引用。'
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
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：URL 类别编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load URL categories: ' : 'URL 类别读取失败：'}
          {error}
          <button type="button" className="text-link url-category-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar url-category-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish ? 'Search name, type, sites...' : '搜索名称、类型或站点...'
            }
          />
          <div className="toolbar-meta url-category-toolbar-meta">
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
              {isEnglish ? 'Add URL Category' : '新建 URL 类别'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <Globe size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching URL categories'
                  : '没有匹配的 URL 类别'
                : isEnglish
                  ? 'No URL categories yet'
                  : '还没有 URL 类别'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a URL list or category match for URL filtering profiles and security policies.'
                  : '创建 URL 列表或类别匹配，供 URL 过滤配置文件和安全策略引用。'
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
                  {isEnglish ? 'Add URL Category' : '新建 URL 类别'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table url-category-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Type' : '类型'}</th>
                    <th>{isEnglish ? 'Match' : '匹配'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <div className="url-category-name-cell">
                          <span className="url-category-name-icon" aria-hidden="true">
                            <Globe size={16} />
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
                      <td>{row.location}</td>
                      <td>
                        <Badge tone={row.type === 'Category Match' ? 'violet' : 'blue'}>
                          {row.type}
                        </Badge>
                      </td>
                      <td>
                        {row.sites.length === 0 ? (
                          <span className="muted">—</span>
                        ) : (
                          <span
                            className="url-category-match"
                            title={row.sites.join('\n')}
                          >
                            {row.sites.slice(0, 2).join(', ')}
                            {row.sites.length > 2 ? ` (+${row.sites.length - 2})` : ''}
                          </span>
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
                ? 'Add Custom URL Category'
                : '新建自定义 URL 类别'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑 URL 类别“${editor.name}”`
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
            <div className="url-category-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline || !editor.name.trim()}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save URL Category' : '保存 URL 类别'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="url-category-editor">
            <section className="url-category-section">
              <div className="url-category-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Name' : '名称'}
                required
                hint={
                  isEnglish
                    ? 'Must start with a letter, dot, underscore or hyphen; up to 31 letters, numbers, spaces, dots, underscores or hyphens.'
                    : '必须以字母、点、下划线或短横线开头，最多 31 个字符，仅支持字母、数字、空格、点、下划线和短横线。'
                }
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example corp-sites' : '例如 corp-sites'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Description' : '描述'} hint={isEnglish ? 'Optional, up to 255 characters.' : '可选，最多 255 个字符。'}>
                <TextInput
                  value={editor.description}
                  spellCheck={false}
                  maxLength={255}
                  placeholder={isEnglish ? 'Optional description' : '可选描述'}
                  onChange={(event) => updateEditor({ description: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Type' : '类型'}>
                <SelectInput
                  value={editor.type}
                  onChange={(event) =>
                    updateEditor({ type: event.target.value as UrlCategoryType })
                  }
                >
                  {TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            </section>

            <section className="url-category-section">
              <div className="url-category-section-head">
                <div>
                  <h3>
                    {isEnglish
                      ? 'Matches any of the following URLs, domains or host names'
                      : '匹配以下任意 URL、域或主机名'}
                  </h3>
                  <p>
                    {isEnglish
                      ? 'Enter one entry per row. Use a trailing slash (/) for an exact domain match, for example xyz.com/ matches only xyz.com and its subdirectories. Wildcards such as www.*.com are allowed.'
                      : '每行一个条目。域名精确匹配请在末尾加斜杠（/），例如 xyz.com/ 只匹配 xyz.com 及其子目录；支持 www.*.com 通配符。'}
                  </p>
                </div>
                {parseSites(sitesText).length > 0 ? (
                  <span className="url-category-count">{parseSites(sitesText).length}</span>
                ) : null}
              </div>
              <Field
                label={isEnglish ? 'Sites' : '站点'}
                hint={
                  isEnglish
                    ? 'Each entry can be up to 255 characters.'
                    : '每个条目最多 255 个字符。'
                }
              >
                <Textarea
                  value={sitesText}
                  spellCheck={false}
                  rows={10}
                  placeholder={'www.example.com\n*.example.org/\nwww.example.net/'}
                  onChange={(event) => {
                    setSitesText(event.target.value)
                    setDirty(true)
                    setFormError('')
                  }}
                />
              </Field>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="url-category-note">
              {isEnglish
                ? 'Unknown configuration nodes and attributes inside the entry are preserved when saving.'
                : '保存时会保留条目中的未知配置节点与属性。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
