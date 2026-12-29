import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileDown, Gauge, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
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
  TextInput
} from '../components/ui'
import './NetworkQosProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31
const MAX_BANDWIDTH = 16000
const MAX_CLASSES = 8
const PRIORITIES = ['real-time', 'high', 'medium', 'low']
const PRIORITY_LABELS: Record<string, string> = {
  'real-time': '实时',
  high: '高',
  medium: '中',
  low: '低'
}
const DEFAULT_CLASS_PRIORITIES = [
  'real-time',
  'high',
  'high',
  'medium',
  'medium',
  'low',
  'low',
  'low'
]

type BandwidthType = 'mbps' | 'percentage'

type QosClassState = {
  key: string
  name: string
  priority: string
  egressMax: string
  egressGuaranteed: string
  entry: XmlElement | null
}

type QosEditor = {
  isNew: boolean
  originalName: string
  name: string
  bandwidthType: BandwidthType
  aggregateMax: string
  aggregateGuaranteed: string
  classes: QosClassState[]
  entry: XmlElement | null
}

type QosRow = {
  key: string
  name: string
  bandwidthType: BandwidthType
  aggregateMax: string
  aggregateGuaranteed: string
  classes: QosClassState[]
  entry: XmlElement
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function removeChild(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function replaceChild(parent: XmlElement, tag: string, node: XmlElement | null): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (node) parent.children.push(node)
}

function setLeaf(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

function readClassEntries(container: XmlElement | null): XmlElement[] {
  const classNode = childOf(container, 'class')
  return (classNode?.children ?? []).filter(
    (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
  )
}

function readClasses(entry: XmlElement, type: BandwidthType): QosClassState[] {
  const typeNode = childOf(childOf(entry, 'class-bandwidth-type'), type)
  return readClassEntries(typeNode).map((item) => {
    const bandwidth = childOf(item, 'class-bandwidth')
    return {
      key: item.attributes.name ?? '',
      name: item.attributes.name ?? '',
      priority: readText(item, 'priority', 'medium'),
      egressMax: readText(bandwidth, 'egress-max'),
      egressGuaranteed: readText(bandwidth, 'egress-guaranteed'),
      entry: cloneElement(item)
    }
  })
}

function readRow(entry: XmlElement): QosRow {
  const bandwidth = childOf(entry, 'aggregate-bandwidth')
  const typeNode = childOf(entry, 'class-bandwidth-type')
  const type: BandwidthType =
    childOf(typeNode, 'percentage') && !childOf(typeNode, 'mbps') ? 'percentage' : 'mbps'
  return {
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    bandwidthType: type,
    aggregateMax: readText(bandwidth, 'egress-max'),
    aggregateGuaranteed: readText(bandwidth, 'egress-guaranteed'),
    classes: readClasses(entry, type),
    entry
  }
}

function defaultClasses(): QosClassState[] {
  return DEFAULT_CLASS_PRIORITIES.map((priority, index) => ({
    key: `class${index + 1}`,
    name: `class${index + 1}`,
    priority,
    egressMax: '',
    egressGuaranteed: '',
    entry: null
  }))
}

function toEditor(row: QosRow): QosEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    bandwidthType: row.bandwidthType,
    aggregateMax: row.aggregateMax,
    aggregateGuaranteed: row.aggregateGuaranteed,
    classes: row.classes.map((item) => ({
      ...item,
      entry: item.entry ? cloneElement(item.entry) : null
    })),
    entry: cloneElement(row.entry)
  }
}

function applyEditor(editor: QosEditor): XmlElement {
  const name = editor.name.trim()
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.originalName || name })
  entry.attributes.name = name

  const existingAggregate = childOf(entry, 'aggregate-bandwidth')
  if (editor.aggregateMax.trim() || editor.aggregateGuaranteed.trim()) {
    const aggregate = existingAggregate
      ? cloneElement(existingAggregate)
      : emptyElement('aggregate-bandwidth')
    setLeaf(aggregate, 'egress-max', editor.aggregateMax.trim())
    setLeaf(aggregate, 'egress-guaranteed', editor.aggregateGuaranteed.trim())
    replaceChild(entry, 'aggregate-bandwidth', aggregate)
  } else if (existingAggregate) {
    const aggregate = cloneElement(existingAggregate)
    setLeaf(aggregate, 'egress-max', '')
    setLeaf(aggregate, 'egress-guaranteed', '')
    replaceChild(entry, 'aggregate-bandwidth', aggregate.children.length > 0 ? aggregate : null)
  }

  const existingType = childOf(entry, 'class-bandwidth-type')
  if (editor.classes.length > 0) {
    const typeNode = existingType
      ? cloneElement(existingType)
      : emptyElement('class-bandwidth-type')
    const existingContainer = childOf(typeNode, editor.bandwidthType)
    const container = existingContainer
      ? cloneElement(existingContainer)
      : emptyElement(editor.bandwidthType)
    const existingList = childOf(container, 'class')
    const list = existingList ? cloneElement(existingList) : emptyElement('class')
    const listNonEntries = list.children.filter((child) => child.tag !== 'entry')
    const nextEntries: XmlElement[] = []

    editor.classes.forEach((item, index) => {
      const itemName = item.name.trim() || `class${index + 1}`
      const base = item.entry
      const classEntry = base
        ? cloneElement(base)
        : emptyElement('entry', { name: itemName })
      classEntry.attributes.name = itemName
      setLeaf(classEntry, 'priority', item.priority)
      const existingClassBandwidth = childOf(classEntry, 'class-bandwidth')
      if (item.egressMax.trim() || item.egressGuaranteed.trim()) {
        const bandwidth = existingClassBandwidth
          ? cloneElement(existingClassBandwidth)
          : emptyElement('class-bandwidth')
        setLeaf(bandwidth, 'egress-max', item.egressMax.trim())
        setLeaf(bandwidth, 'egress-guaranteed', item.egressGuaranteed.trim())
        replaceChild(classEntry, 'class-bandwidth', bandwidth)
      } else if (existingClassBandwidth) {
        const bandwidth = cloneElement(existingClassBandwidth)
        setLeaf(bandwidth, 'egress-max', '')
        setLeaf(bandwidth, 'egress-guaranteed', '')
        replaceChild(
          classEntry,
          'class-bandwidth',
          bandwidth.children.length > 0 ? bandwidth : null
        )
      }
      nextEntries.push(classEntry)
    })

    list.children = [...listNonEntries, ...nextEntries]
    container.children = container.children.filter((child) => child.tag !== 'class')
    if (list.children.length > 0) container.children.push(list)
    typeNode.children = typeNode.children.filter(
      (child) => child.tag !== 'mbps' && child.tag !== 'percentage'
    )
    typeNode.children.push(container)
    replaceChild(entry, 'class-bandwidth-type', typeNode)
  } else if (existingType) {
    const typeNode = cloneElement(existingType)
    for (const branchTag of ['mbps', 'percentage'] as const) {
      const branch = childOf(typeNode, branchTag)
      if (!branch) continue
      const list = childOf(branch, 'class')
      if (list) {
        const nextList = cloneElement(list)
        nextList.children = nextList.children.filter((child) => child.tag !== 'entry')
        if (nextList.children.length > 0) replaceChild(branch, 'class', nextList)
        else removeChild(branch, 'class')
      }
      if (branch.children.length === 0) removeChild(typeNode, branchTag)
    }
    replaceChild(entry, 'class-bandwidth-type', typeNode.children.length > 0 ? typeNode : null)
  }
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,30}$/.test(value)
}

function validBandwidth(value: string): boolean {
  if (!value.trim()) return true
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && number <= MAX_BANDWIDTH
}

function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

export function NetworkQosProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/qos/profile`
  const steps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'qos' },
      { key: 'profile' }
    ],
    []
  )

  const [entries, setEntries] = useState<QosRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<QosEditor | null>(null)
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
          (node?.children ?? [])
            .filter(
              (child): child is XmlElement =>
                child.tag === 'entry' && Boolean(child.attributes.name)
            )
            .map(readRow)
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

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      left.name.localeCompare(right.name, undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((row) =>
      [
        row.name,
        row.bandwidthType,
        row.aggregateMax,
        row.aggregateGuaranteed,
        row.classes.map((item) => `${item.name} ${item.priority}`).join(' ')
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      bandwidthType: 'mbps',
      aggregateMax: '',
      aggregateGuaranteed: '',
      classes: defaultClasses(),
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: QosRow): void => {
    setEditor(toEditor(row))
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<QosEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateClass = (index: number, patch: Partial<QosClassState>): void => {
    if (!editor) return
    updateEditor({
      classes: editor.classes.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    })
  }

  const addClass = (): void => {
    if (!editor || editor.classes.length >= MAX_CLASSES) return
    const next = editor.classes.length + 1
    updateEditor({
      classes: [
        ...editor.classes,
        {
          key: `class${next}`,
          name: `class${next}`,
          priority: 'medium',
          egressMax: '',
          egressGuaranteed: '',
          entry: null
        }
      ]
    })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard changes?' : '放弃修改？',
        message: isEnglish
          ? 'The QoS Profile has unsaved changes.'
          : 'QoS 配置文件有未保存的修改。',
        confirmLabel: isEnglish ? 'Discard' : '放弃',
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
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Profile name must start with a letter/digit and use 1-31 letters, digits, dots, underscores or hyphens.'
          : '配置文件名称需以字母/数字开头，长度 1-31，只能包含字母、数字、点、下划线和连字符。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name === name)) {
      setFormError(
        isEnglish ? 'A QoS profile with this name already exists.' : '已存在同名 QoS 配置文件。'
      )
      return
    }
    if (!validBandwidth(editor.aggregateMax)) {
      setFormError(
        isEnglish ? 'Egress Max must be 0-16000 Mbps.' : '最大出口速率必须为 0-16000 Mbps。'
      )
      return
    }
    if (!validBandwidth(editor.aggregateGuaranteed)) {
      setFormError(
        isEnglish
          ? 'Egress Guaranteed must be 0-16000 Mbps.'
          : '保证出口速率必须为 0-16000 Mbps。'
      )
      return
    }
    if (editor.classes.length > MAX_CLASSES) {
      setFormError(
        isEnglish ? 'A QoS profile supports at most 8 classes.' : 'QoS 配置文件最多支持 8 个类别。'
      )
      return
    }
    for (const item of editor.classes) {
      if (!item.name.trim()) {
        setFormError(isEnglish ? 'Each class needs a name.' : '每个类别都需要名称。')
        return
      }
      if (!PRIORITIES.includes(item.priority)) {
        setFormError(isEnglish ? 'Select a valid class priority.' : '请选择有效的类别优先级。')
        return
      }
      if (!validBandwidth(item.egressMax)) {
        setFormError(
          isEnglish
            ? `Class ${item.name} Egress Max must be 0-16000 Mbps.`
            : `类别 ${item.name} 的最大出口速率必须为 0-16000 Mbps。`
        )
        return
      }
      if (!validBandwidth(item.egressGuaranteed)) {
        setFormError(
          isEnglish
            ? `Class ${item.name} Egress Guaranteed must be 0-16000 Mbps.`
            : `类别 ${item.name} 的保证出口速率必须为 0-16000 Mbps。`
        )
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor(editor)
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
        isEnglish
          ? `QoS Profile “${name}” saved to candidate configuration.`
          : `QoS 配置文件“${name}”已保存到候选配置。`,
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

  const removeRow = async (row: QosRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete QoS Profile' : '删除 QoS 配置文件',
      message: isEnglish
        ? `Delete QoS profile “${row.name}”?`
        : `确定删除 QoS 配置文件“${row.name}”吗？`,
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
          xpath: `${baseXPath}/entry[@name='${xpathName(row.name)}']`
        })
      )
      notify(
        isEnglish
          ? `QoS profile “${row.name}” deleted (not yet committed).`
          : `已删除 QoS 配置文件“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Guaranteed Egress', 'Maximum Egress', 'Priority']
    const lines = rows.map((row) =>
      [
        row.name,
        row.aggregateGuaranteed,
        row.aggregateMax,
        row.classes.map((item) => `${item.name}:${item.priority}`).join(' ')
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
    anchor.download = 'qos-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const priorityLabel = (priority: string): string =>
    isEnglish ? priority : PRIORITY_LABELS[priority] ?? priority

  const bandwidthUnit = editor?.bandwidthType === 'percentage' ? '%' : 'Mbps'
  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page nqp-page">
      <PageHeader
        eyebrow={
          isEnglish
            ? 'Network > Network Profiles > QoS Profile'
            : '网络 > 网络配置文件 > QoS 配置文件'
        }
        title={isEnglish ? 'QoS Profile' : 'QoS 配置文件'}
        description={
          isEnglish
            ? 'Define aggregate bandwidth limits and up to eight priority classes for clear-text or tunnel QoS policies.'
            : '定义聚合带宽限制与最多 8 个优先级类别，供明文或隧道 QoS 策略引用。'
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
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：配置编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load QoS profiles: ' : 'QoS 配置文件读取失败：'}
          {error}
          <button type="button" className="text-link nqp-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel nqp-panel">
        <div className="panel-toolbar nqp-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search QoS profiles...' : '搜索 QoS 配置文件...'}
          />
          <div className="toolbar-meta nqp-toolbar-meta">
            {query ? (
              <Badge tone="blue">{isEnglish ? `${total} matched` : `筛选出 ${total} 条`}</Badge>
            ) : (
              <span>{isEnglish ? `${total} profile(s)` : `共 ${total} 个配置文件`}</span>
            )}
            <Button
              variant="ghost"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add QoS Profile' : '新建 QoS 配置文件'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <Gauge size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching QoS profiles'
                  : '没有匹配的 QoS 配置文件'
                : isEnglish
                  ? 'No QoS profiles yet'
                  : '还没有 QoS 配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a QoS profile with aggregate limits and priority classes, then assign it to interfaces.'
                  : '新建 QoS 配置文件并设置聚合限速与优先级类别，然后将其分配至接口。'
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
                  {isEnglish ? 'Add QoS Profile' : '新建 QoS 配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table nqp-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Guaranteed Egress' : '保证出口'}</th>
                    <th>{isEnglish ? 'Maximum Egress' : '最大出口'}</th>
                    <th>{isEnglish ? 'Priority' : '优先级'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          title={row.name}
                          onClick={() => openEdit(row)}
                          disabled={loading}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>{row.aggregateGuaranteed || '—'}</td>
                      <td>{row.aggregateMax || '—'}</td>
                      <td>
                        {row.classes.length > 0 ? (
                          <div className="nqp-priority-list">
                            {row.classes.map((item, index) => (
                              <div key={`${item.key}-${index}`}>
                                {item.name}: {priorityLabel(item.priority)}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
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
                ? 'Add QoS Profile'
                : '新建 QoS 配置文件'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑 QoS 配置文件“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={880}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="nqp-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save QoS Profile' : '保存 QoS 配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="nqp-editor">
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <section className="nqp-section">
              <div className="nqp-section-head">
                <h3>{isEnglish ? 'Aggregate Bandwidth' : '聚合带宽'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Profile Name' : '配置文件名称'}
                required
                hint={
                  isEnglish
                    ? 'Starts with a letter/digit; 1-31 letters, digits, dots, underscores or hyphens.'
                    : '需以字母/数字开头，长度 1-31，支持字母、数字、点、下划线和连字符。'
                }
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  maxLength={MAX_NAME}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder={isEnglish ? 'for example QOS-WAN' : '例如 QOS-WAN'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <div className="nqp-form-grid">
                <Field
                  label={isEnglish ? 'Egress Max' : '最大出口'}
                  hint={isEnglish ? '0-16000 Mbps.' : '0-16000 Mbps。'}
                >
                  <TextInput
                    value={editor.aggregateMax}
                    inputMode="decimal"
                    placeholder="0 - 16000"
                    spellCheck={false}
                    onChange={(event) =>
                      updateEditor({
                        aggregateMax: event.target.value.replace(/[^\d.]/g, '')
                      })
                    }
                  />
                </Field>
                <Field
                  label={isEnglish ? 'Egress Guaranteed' : '保证出口'}
                  hint={isEnglish ? '0-16000 Mbps.' : '0-16000 Mbps。'}
                >
                  <TextInput
                    value={editor.aggregateGuaranteed}
                    inputMode="decimal"
                    placeholder="0 - 16000"
                    spellCheck={false}
                    onChange={(event) =>
                      updateEditor({
                        aggregateGuaranteed: event.target.value.replace(/[^\d.]/g, '')
                      })
                    }
                  />
                </Field>
              </div>
            </section>

            <section className="nqp-section">
              <div className="nqp-section-head">
                <div>
                  <h3>{isEnglish ? 'Classes' : '类别'}</h3>
                  <p>
                    {isEnglish
                      ? 'Configure up to 8 classes; class 4 is the default class.'
                      : '最多配置 8 个类别；class 4 是默认类别。'}
                  </p>
                </div>
                <div className="nqp-class-controls">
                  <label className="nqp-bandwidth-type">
                    <span>{isEnglish ? 'Class Bandwidth Type' : '类别带宽类型'}</span>
                    <SelectInput
                      value={editor.bandwidthType}
                      onChange={(event) =>
                        updateEditor({
                          bandwidthType:
                            event.target.value === 'percentage' ? 'percentage' : 'mbps'
                        })
                      }
                    >
                      <option value="mbps">Mbps</option>
                      <option value="percentage">Percentage</option>
                    </SelectInput>
                  </label>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus size={14} />}
                    onClick={addClass}
                    disabled={editor.classes.length >= MAX_CLASSES}
                  >
                    {isEnglish ? 'Add Class' : '添加类别'}
                  </Button>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table nqp-class-table">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Class' : '类别'}</th>
                      <th>{isEnglish ? 'Priority' : '优先级'}</th>
                      <th>{isEnglish ? `Egress Max (${bandwidthUnit})` : `最大出口 (${bandwidthUnit})`}</th>
                      <th>{isEnglish ? `Egress Guaranteed (${bandwidthUnit})` : `保证出口 (${bandwidthUnit})`}</th>
                      <th className="nqp-class-remove-col" />
                    </tr>
                  </thead>
                  <tbody>
                    {editor.classes.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="nqp-class-empty">
                          {isEnglish
                            ? 'No classes. Add a class to define priorities and per-class limits.'
                            : '暂无类别；可添加类别以设置优先级与每类限速。'}
                        </td>
                      </tr>
                    ) : (
                      editor.classes.map((item, index) => (
                        <tr key={`${item.key}-${index}`}>
                          <td>
                            <TextInput
                              value={item.name}
                              aria-label={isEnglish ? `Class name ${index + 1}` : `类别名称 ${index + 1}`}
                              maxLength={MAX_NAME}
                              spellCheck={false}
                              onChange={(event) =>
                                updateClass(index, { name: event.target.value })
                              }
                            />
                          </td>
                          <td>
                            <SelectInput
                              value={item.priority}
                              aria-label={
                                isEnglish ? `Class priority ${index + 1}` : `类别优先级 ${index + 1}`
                              }
                              onChange={(event) =>
                                updateClass(index, { priority: event.target.value })
                              }
                            >
                              {PRIORITIES.map((priority) => (
                                <option key={priority} value={priority}>
                                  {isEnglish ? priority : PRIORITY_LABELS[priority] ?? priority}
                                </option>
                              ))}
                            </SelectInput>
                          </td>
                          <td>
                            <TextInput
                              value={item.egressMax}
                              inputMode="decimal"
                              aria-label={
                                isEnglish ? `Class egress max ${index + 1}` : `类别最大出口 ${index + 1}`
                              }
                              onChange={(event) =>
                                updateClass(index, {
                                  egressMax: event.target.value.replace(/[^\d.]/g, '')
                                })
                              }
                            />
                          </td>
                          <td>
                            <TextInput
                              value={item.egressGuaranteed}
                              inputMode="decimal"
                              aria-label={
                                isEnglish
                                  ? `Class egress guaranteed ${index + 1}`
                                  : `类别保证出口 ${index + 1}`
                              }
                              onChange={(event) =>
                                updateClass(index, {
                                  egressGuaranteed: event.target.value.replace(/[^\d.]/g, '')
                                })
                              }
                            />
                          </td>
                          <td className="nqp-class-remove-col">
                            <IconButton
                              label={isEnglish ? 'Remove class' : '移除类别'}
                              tone="danger"
                              onClick={() =>
                                updateEditor({
                                  classes: editor.classes.filter((_, idx) => idx !== index)
                                })
                              }
                            >
                              <Trash2 size={14} />
                            </IconButton>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="nqp-editor-note">
              {isEnglish
                ? 'Only the candidate configuration is changed; unknown PAN-OS fields are preserved.'
                : '仅写入候选配置；未识别的 PAN-OS 字段会被保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
