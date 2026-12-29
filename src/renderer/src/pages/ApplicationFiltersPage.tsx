import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  Filter,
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
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  MultiSelect,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './ApplicationFiltersPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const FILTER_CATEGORIES = ['business-systems', 'collaboration', 'general-internet', 'media', 'networking', 'saas', 'unknown']
const FILTER_SUBCATEGORIES = [
  'artificial-intelligence', 'audio-streaming', 'auth-service', 'collaboration-productivity', 'content-management',
  'customer-service', 'data-privacy', 'database', 'design', 'email', 'encrypted-tunnel', 'erp-crm', 'file-sharing', 'gaming',
  'general-business', 'hr', 'ics-protocols', 'infrastructure', 'instant-messaging', 'internet-conferencing', 'internet-utility',
  'ip-protocol', 'it-infrastructure', 'it-management', 'management', 'marketing', 'medical', 'office-programs', 'photo-video',
  'proxy', 'remote-access', 'routing', 'security', 'social-business', 'social-networking', 'software-development',
  'software-update', 'storage-backup', 'voip-video', 'web-posting'
]
const FILTER_TECHNOLOGIES = ['client-server', 'browser-based', 'peer-to-peer', 'network-protocol']
const FILTER_RISKS = ['1', '2', '3', '4', '5']
const FILTER_BOOL_FIELDS = [
  ['evasive', 'Evasive', '规避'],
  ['excessive-bandwidth-use', 'Excessive Bandwidth', '过度占用带宽'],
  ['used-by-malware', 'Used by Malware', '被恶意软件使用'],
  ['transfers-files', 'Transfers Files', '传输文件'],
  ['has-known-vulnerabilities', 'Has Known Vulnerabilities', '存在已知漏洞'],
  ['tunnels-other-apps', 'Tunnels Other Apps', '隧道传输其他应用'],
  ['prone-to-misuse', 'Prone to Misuse', '易被滥用'],
  ['pervasive', 'Pervasive', '普遍使用'],
  ['is-saas', 'Is SaaS', 'SaaS 应用']
] as const
type FilterBoolKey = (typeof FILTER_BOOL_FIELDS)[number][0]

interface FilterRow {
  name: string
  entry: XmlElement
  location: string
  categories: string[]
  subcategories: string[]
  technologies: string[]
  risks: string[]
  tags: string[]
  noTag: boolean
  characteristics: string[]
}

interface FilterEditor {
  isNew: boolean
  originalName: string
  name: string
  newAppId: boolean
  categories: string[]
  subcategories: string[]
  technologies: string[]
  risks: string[]
  tags: string[]
  noTag: boolean
  excludes: string[]
  saasCertifications: string[]
  saasRisks: string[]
  booleans: Record<FilterBoolKey, boolean>
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() ?? ''
}

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  const node = childOf(parent, tag)
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readBool(parent: XmlElement | null | undefined, tag: string): boolean {
  return textOf(parent, tag) === 'yes'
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

function removeLeaf(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function writeBool(parent: XmlElement, tag: string, value: boolean): void {
  if (value) setLeaf(parent, tag, 'yes')
  else removeLeaf(parent, tag)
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

function readTagging(entry: XmlElement): { tags: string[]; noTag: boolean } {
  const tagging = childOf(entry, 'tagging')
  if (!tagging) return { tags: [], noTag: false }
  return { tags: readMembers(tagging, 'tag'), noTag: readBool(tagging, 'no-tag') }
}

/** Update only the known tag/no-tag children of `tagging`, preserving unknown children and attributes. */
function writeTagging(entry: XmlElement, tags: string[], noTag: boolean): void {
  const existing = childOf(entry, 'tagging')
  const wanted = noTag || tags.length > 0
  if (!wanted) {
    if (existing) {
      existing.children = existing.children.filter(
        (child) => child.tag !== 'tag' && child.tag !== 'no-tag'
      )
      const hasContent =
        existing.children.length > 0 ||
        existing.text.trim().length > 0 ||
        Object.keys(existing.attributes).length > 0
      if (!hasContent) {
        entry.children = entry.children.filter((child) => child !== existing)
      }
    }
    return
  }
  let tagging = existing
  if (!tagging) {
    tagging = emptyElement('tagging')
    entry.children.push(tagging)
  }
  if (noTag) {
    setLeaf(tagging, 'no-tag', 'yes')
    writeMembers(tagging, 'tag', [])
  } else {
    removeLeaf(tagging, 'no-tag')
    writeMembers(tagging, 'tag', tags)
  }
}

function readCharacteristics(entry: XmlElement): string[] {
  return FILTER_BOOL_FIELDS.filter(([key]) => readBool(entry, key)).map(([, en]) => en)
}

function readFilterRow(entry: XmlElement, location: string): FilterRow {
  const tagging = readTagging(entry)
  return {
    name: entry.attributes.name ?? '',
    entry,
    location,
    categories: readMembers(entry, 'category'),
    subcategories: readMembers(entry, 'subcategory'),
    technologies: readMembers(entry, 'technology'),
    risks: readMembers(entry, 'risk'),
    tags: tagging.tags,
    noTag: tagging.noTag,
    characteristics: readCharacteristics(entry)
  }
}

function editorOf(entry: XmlElement, isNew: boolean): FilterEditor {
  const tagging = readTagging(entry)
  const booleans = {} as Record<FilterBoolKey, boolean>
  for (const [key] of FILTER_BOOL_FIELDS) booleans[key] = readBool(entry, key)
  return {
    isNew,
    originalName: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    newAppId: readBool(entry, 'new-appid'),
    categories: readMembers(entry, 'category'),
    subcategories: readMembers(entry, 'subcategory'),
    technologies: readMembers(entry, 'technology'),
    risks: readMembers(entry, 'risk'),
    tags: tagging.tags,
    noTag: tagging.noTag,
    excludes: readMembers(entry, 'exclude'),
    saasCertifications: readMembers(entry, 'saas-certifications'),
    saasRisks: readMembers(entry, 'saas-risk'),
    booleans,
    entry: cloneElement(entry)
  }
}

function emptyEditor(): FilterEditor {
  const booleans = {} as Record<FilterBoolKey, boolean>
  for (const [key] of FILTER_BOOL_FIELDS) booleans[key] = false
  return {
    isNew: true,
    originalName: '',
    name: '',
    newAppId: false,
    categories: [],
    subcategories: [],
    technologies: [],
    risks: [],
    tags: [],
    noTag: false,
    excludes: [],
    saasCertifications: [],
    saasRisks: [],
    booleans,
    entry: null
  }
}

function applyEditor(editor: FilterEditor): XmlElement {
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  writeMembers(entry, 'category', editor.categories)
  writeMembers(entry, 'subcategory', editor.subcategories)
  writeMembers(entry, 'technology', editor.technologies)
  writeMembers(entry, 'risk', editor.risks)
  writeMembers(entry, 'exclude', editor.excludes)
  writeMembers(entry, 'saas-certifications', editor.saasCertifications)
  writeMembers(entry, 'saas-risk', editor.saasRisks)
  for (const [key] of FILTER_BOOL_FIELDS) writeBool(entry, key, Boolean(editor.booleans[key]))
  writeBool(entry, 'new-appid', editor.newAppId)
  writeTagging(entry, editor.tags, editor.noTag)
  return entry
}

export function ApplicationFiltersPage(): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'application-filter' }
    ],
    [vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/application-filter`

  const [entries, setEntries] = useState<XmlElement[]>([])
  const [tagOptions, setTagOptions] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<FilterEditor | null>(null)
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
        const vsysBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const emptyIfMissing = (failure: unknown): { raw: string } => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const [response, tagResult] = await Promise.all([
          window.pa.executeRawApi({ action: 'get', xpath: baseXPath }),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${vsysBase}/tag` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        if (!response.ok) {
          if (response.error.code === 'NOT_FOUND') {
            setEntries([])
          } else {
            setError(response.error.message)
            setEntries([])
          }
        } else {
          const node = parseConfigResponse(response.data.raw, steps)
          setEntries(
            (node?.children ?? []).filter(
              (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
            )
          )
        }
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

  const rows = useMemo<FilterRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return entries
      .map((entry) => readFilterRow(entry, vsysName))
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
      .filter(
        (row) =>
          !needle ||
          [
            row.name,
            row.location,
            row.categories.join(' '),
            row.subcategories.join(' '),
            row.technologies.join(' '),
            row.risks.join(' '),
            row.tags.join(' '),
            row.characteristics.join(' ')
          ]
            .join(' ')
            .toLowerCase()
            .includes(needle)
      )
  }, [entries, query, vsysName])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor(emptyEditor())
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: FilterRow): void => {
    setEditor(editorOf(row.entry, false))
    setDirty(false)
    setFormError('')
  }

  const openClone = (row: FilterRow): void => {
    if (offline) return
    const next = editorOf(row.entry, true)
    next.name = uniqueCopyName(
      row.name,
      entries.map((entry) => entry.attributes.name ?? '').filter(Boolean),
      63
    )
    next.originalName = ''
    setEditor(next)
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<FilterEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateBool = (key: FilterBoolKey, value: boolean): void => {
    setEditor((current) =>
      current ? { ...current, booleans: { ...current.booleans, [key]: value } } : current
    )
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this application filter will be lost.'
          : '当前应用过滤器的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a filter name.' : '请输入过滤器名称。')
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
      entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())
    ) {
      setFormError(isEnglish ? 'A filter with this name already exists.' : '已存在同名应用过滤器。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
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
            ? `Application filter “${name}” created (not yet committed).`
            : `已创建应用过滤器“${name}”（尚未提交）。`
          : isEnglish
            ? `Application filter “${name}” saved (not yet committed).`
            : `已保存应用过滤器“${name}”（尚未提交）。`,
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

  const removeRow = async (row: FilterRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Application Filter' : '删除应用程序过滤器',
      message: isEnglish
        ? `Delete application filter “${row.name}”?`
        : `确定删除应用程序过滤器“${row.name}”吗？`,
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
          ? `Application filter “${row.name}” deleted (not yet committed).`
          : `已删除应用过滤器“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Category', 'Subcategory', 'Risk', 'Tags', 'Characteristic']
    const lines = rows.map((row) =>
      [
        row.name,
        row.location,
        row.categories.join('; '),
        row.subcategories.join('; '),
        row.risks.join('; '),
        row.noTag ? 'none' : row.tags.join('; '),
        row.characteristics.join('; ')
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'application-filters.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page application-filters-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Application Filters' : '对象 > 应用程序过滤器'}
        title={isEnglish ? 'Application Filters' : '应用程序过滤器'}
        description={
          isEnglish
            ? 'Filter applications by category, subcategory, technology, risk, tags and characteristics.'
            : '按类别、子类别、技术、风险、标记与特性筛选应用；过滤器可在应用程序组和策略中使用。'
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
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：应用过滤器编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load application filters: ' : '应用程序过滤器读取失败：'}
          {error}
          <button type="button" className="text-link app-filter-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar app-filter-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search name, category, risk, tags...'
                : '搜索名称、类别、风险或标记...'
            }
          />
          <div className="toolbar-meta app-filter-toolbar-meta">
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
              {isEnglish ? 'Add Application Filter' : '新建应用程序过滤器'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <Filter size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching application filters'
                  : '没有匹配的应用程序过滤器'
                : isEnglish
                  ? 'No application filters yet'
                  : '还没有应用程序过滤器'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Group applications by category, risk, tags and characteristics for use in policies.'
                  : '按类别、风险、标记与特性创建应用过滤器，供策略与应用程序组引用。'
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
                  {isEnglish ? 'Add Application Filter' : '新建应用程序过滤器'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table app-filter-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Category' : '类别'}</th>
                    <th>{isEnglish ? 'Subcategory' : '子类别'}</th>
                    <th>{isEnglish ? 'Risk' : '风险'}</th>
                    <th>{isEnglish ? 'Tags' : '标记'}</th>
                    <th>{isEnglish ? 'Characteristic' : '特性'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <div className="app-filter-name-cell">
                          <span className="app-filter-name-icon" aria-hidden="true">
                            <Filter size={15} />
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
                      <td>{row.categories.length > 0 ? row.categories.join(', ') : <span className="muted">—</span>}</td>
                      <td>{row.subcategories.length > 0 ? row.subcategories.join(', ') : <span className="muted">—</span>}</td>
                      <td>{row.risks.length > 0 ? row.risks.join(', ') : <span className="muted">—</span>}</td>
                      <td>
                        {row.noTag ? (
                          <span className="muted">{isEnglish ? 'none' : '无'}</span>
                        ) : row.tags.length > 0 ? (
                          <div className="chips">
                            {row.tags.slice(0, 2).map((tag) => (
                              <span className="mini-chip" key={tag}>
                                {tag}
                              </span>
                            ))}
                            {row.tags.length > 2 ? (
                              <span className="more-count">+{row.tags.length - 2}</span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        {row.characteristics.length > 0 ? (
                          <span className="app-filter-characteristics">
                            {row.characteristics.join(', ')}
                          </span>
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
                ? 'Add Application Filter'
                : '新建应用程序过滤器'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑应用程序过滤器“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={860}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="app-filter-footer">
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
                {isEnglish ? 'Save Application Filter' : '保存应用过滤器'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="app-filter-editor">
            <section className="app-filter-section">
              <div className="app-filter-section-head">
                <h3>{isEnglish ? 'General' : '常规'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Name' : '名称'}
                required
                hint={
                  isEnglish
                    ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 63 characters.'
                    : '支持字母、数字、点、下划线和短横线，最多 63 个字符。'
                }
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={63}
                  placeholder={isEnglish ? 'for example web-browsers' : '例如 web-browsers'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Apply to New App-IDs Only' : '仅应用于新的 App-ID'}>
                <Checkbox
                  checked={editor.newAppId}
                  label={isEnglish ? 'Apply to New App-IDs Only' : '仅应用于新的 App-ID'}
                  onChange={(event) => updateEditor({ newAppId: event.target.checked })}
                />
              </Field>
            </section>

            <section className="app-filter-section">
              <div className="app-filter-section-head">
                <div>
                  <h3>{isEnglish ? 'Filter Criteria' : '过滤条件'}</h3>
                  <p>
                    {isEnglish
                      ? 'Any field is optional; selected values are written as PAN-OS member lists.'
                      : '所有条件均可留空；选中的值会写入 PAN-OS 成员列表。'}
                  </p>
                </div>
              </div>
              <Field label={isEnglish ? 'Category' : '类别'}>
                <MultiSelect
                  value={editor.categories}
                  onChange={(categories) => updateEditor({ categories })}
                  options={FILTER_CATEGORIES}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Select or type categories...' : '选择或输入类别...'}
                />
              </Field>
              <Field label={isEnglish ? 'Subcategory' : '子类别'}>
                <MultiSelect
                  value={editor.subcategories}
                  onChange={(subcategories) => updateEditor({ subcategories })}
                  options={FILTER_SUBCATEGORIES}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Select or type subcategories...' : '选择或输入子类别...'}
                />
              </Field>
              <Field label={isEnglish ? 'Technology' : '技术'}>
                <MultiSelect
                  value={editor.technologies}
                  onChange={(technologies) => updateEditor({ technologies })}
                  options={FILTER_TECHNOLOGIES}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Select or type technologies...' : '选择或输入技术...'}
                />
              </Field>
              <Field label={isEnglish ? 'Risk' : '风险'}>
                <MultiSelect
                  value={editor.risks}
                  onChange={(risks) => updateEditor({ risks })}
                  options={FILTER_RISKS}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Select or type risk levels...' : '选择或输入风险级别...'}
                />
              </Field>
              <Field label={isEnglish ? 'Tags' : '标记'}>
                <MultiSelect
                  value={editor.tags}
                  onChange={(tags) => updateEditor({ tags, noTag: false })}
                  options={tagOptions}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Select or type tags...' : '选择或输入标记...'}
                />
              </Field>
              <Checkbox
                checked={editor.noTag}
                label={isEnglish ? 'No Tag' : '无标记'}
                onChange={(event) =>
                  updateEditor({
                    noTag: event.target.checked,
                    tags: event.target.checked ? [] : editor.tags
                  })
                }
              />
              <Field
                label={isEnglish ? 'Exclude Applications' : '排除的应用程序'}
                hint={
                  isEnglish
                    ? 'Application names excluded from this filter; press Enter to add each one.'
                    : '从该过滤器中排除的应用程序名称；输入后按回车逐个添加。'
                }
              >
                <MultiSelect
                  value={editor.excludes}
                  onChange={(excludes) => updateEditor({ excludes })}
                  options={[]}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Type an application name and press Enter' : '输入应用名称后按回车'}
                />
              </Field>
            </section>

            <section className="app-filter-section">
              <div className="app-filter-section-head">
                <div>
                  <h3>{isEnglish ? 'Characteristics' : '特性'}</h3>
                  <p>
                    {isEnglish
                      ? 'Checked characteristics are written as yes/no leaf elements.'
                      : '勾选的特性会写入 yes/no 叶子元素。'}
                  </p>
                </div>
              </div>
              <div className="app-filter-check-grid">
                {FILTER_BOOL_FIELDS.map(([key, en, zh]) => (
                  <Checkbox
                    key={key}
                    checked={editor.booleans[key]}
                    label={isEnglish ? en : zh}
                    onChange={(event) => updateBool(key, event.target.checked)}
                  />
                ))}
              </div>
            </section>

            <section className="app-filter-section">
              <div className="app-filter-section-head">
                <div>
                  <h3>{isEnglish ? 'SaaS Criteria' : 'SaaS 条件'}</h3>
                  <p>
                    {isEnglish
                      ? 'Optional SaaS certification and SaaS risk member lists.'
                      : '可选的 SaaS 认证与 SaaS 风险成员列表。'}
                  </p>
                </div>
              </div>
              <Field label={isEnglish ? 'SaaS Certifications' : 'SaaS 认证'}>
                <MultiSelect
                  value={editor.saasCertifications}
                  onChange={(saasCertifications) => updateEditor({ saasCertifications })}
                  options={['soc1', 'soc2', 'iso27001', 'pci', 'hipaa', 'fedramp']}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Select or type SaaS certifications...' : '选择或输入 SaaS 认证...'}
                />
              </Field>
              <Field label={isEnglish ? 'SaaS Risk' : 'SaaS 风险'}>
                <MultiSelect
                  value={editor.saasRisks}
                  onChange={(saasRisks) => updateEditor({ saasRisks })}
                  options={['1', '2', '3', '4', '5']}
                  allowCustom
                  exclusiveAny={false}
                  placeholder={isEnglish ? 'Select or type SaaS risk levels...' : '选择或输入 SaaS 风险级别...'}
                />
              </Field>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="app-filter-note">
              {isEnglish
                ? 'The device WebUI application-picker table is not embedded in this view; criteria, exclusions and all existing values are preserved.'
                : '此视图未内嵌 WebUI 的应用程序选择表；过滤条件、排除项和现有值均会保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
