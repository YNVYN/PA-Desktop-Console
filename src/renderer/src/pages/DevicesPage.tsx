import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  MonitorSmartphone,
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
  Checkbox,
  Drawer,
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
  TextInput
} from '../components/ui'
import './DevicesPage.css'

const DEVICE_NAME = 'localhost.localdomain'

const DEVICE_DETAIL_FIELDS = [
  { key: 'category', en: 'Category', zh: '类别' },
  { key: 'profile', en: 'Profile', zh: '配置文件' },
  { key: 'vendor', en: 'Vendor', zh: '供应商' },
  { key: 'model', en: 'Model', zh: '型号' },
  { key: 'os', en: 'OS Version', zh: 'OS 版本' },
  { key: 'osfamily', en: 'OS Family', zh: 'OS 系列' }
] as const

type DeviceMemberKey = (typeof DEVICE_DETAIL_FIELDS)[number]['key']

interface DeviceRow {
  entry: XmlElement
  name: string
  location: string
  description: string
  confidence: string
  members: Record<DeviceMemberKey, string[]>
}

interface DeviceEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  confidence: string
  members: Record<DeviceMemberKey, string>
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function emptyMemberValues(): Record<DeviceMemberKey, string> {
  return { category: '', profile: '', vendor: '', model: '', os: '', osfamily: '' }
}

function emptyMemberLists(): Record<DeviceMemberKey, string[]> {
  return { category: [], profile: [], vendor: [], model: [], os: [], osfamily: [] }
}

function readDeviceMembers(entry: XmlElement): Record<DeviceMemberKey, string[]> {
  const members = emptyMemberLists()
  for (const field of DEVICE_DETAIL_FIELDS) members[field.key] = readMembers(entry, field.key)
  return members
}

function readDeviceRow(entry: XmlElement, location: string): DeviceRow {
  return {
    entry,
    name: entry.attributes.name ?? '',
    location,
    description: textOf(entry, 'description'),
    confidence: textOf(entry, 'confidence-score'),
    members: readDeviceMembers(entry)
  }
}

function memberText(row: DeviceRow, key: DeviceMemberKey): string {
  return row.members[key].join(', ')
}

function compareNames(left: DeviceRow, right: DeviceRow): number {
  return left.name.localeCompare(right.name, undefined, { numeric: true })
}

function escapeEntryName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

function entryXPath(baseXPath: string, name: string): string {
  return `${baseXPath}/entry[@name='${escapeEntryName(name)}']`
}

/** Set (or remove) a known leaf while preserving other children and attributes. */
function setLeaf(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  if (!trimmed) {
    parent.children = parent.children.filter((child) => child.tag !== tag)
    return
  }
  const existing = parent.children.find((child) => child.tag === tag)
  if (existing) {
    existing.text = trimmed
    return
  }
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

/**
 * Replace the member list of a known container with a single value while
 * preserving the container's attributes and any unknown children.
 */
function setMemberValue(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  const matches = parent.children.filter((child) => child.tag === tag)
  if (!matches.length) {
    if (!trimmed) return
    const node = emptyElement(tag)
    const member = emptyElement('member')
    member.text = trimmed
    node.children.push(member)
    parent.children.push(node)
    return
  }
  const container = matches[0]
  if (matches.length > 1) {
    parent.children = parent.children.filter((child) => child === container || child.tag !== tag)
  }
  container.children = container.children.filter((child) => child.tag !== 'member')
  if (trimmed) {
    const member = emptyElement('member')
    member.text = trimmed
    container.children.push(member)
  }
  const hasContent =
    container.children.length > 0 || container.text.trim().length > 0 || Object.keys(container.attributes).length > 0
  if (!hasContent) {
    parent.children = parent.children.filter((child) => child !== container)
  }
}

function editorFromEntry(entry: XmlElement): DeviceEditor {
  const members = emptyMemberValues()
  for (const field of DEVICE_DETAIL_FIELDS) members[field.key] = readMembers(entry, field.key)[0] ?? ''
  return {
    isNew: false,
    originalName: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    description: textOf(entry, 'description'),
    confidence: textOf(entry, 'confidence-score') || '90',
    members,
    entry: cloneElement(entry)
  }
}

function emptyEditor(): DeviceEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    description: '',
    confidence: '90',
    members: emptyMemberValues(),
    entry: null
  }
}

/** Apply the known device fields; unknown XML children and attributes are preserved. */
function applyEditor(editor: DeviceEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry')
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'description', editor.description)
  setLeaf(entry, 'confidence-score', editor.confidence)
  for (const field of DEVICE_DETAIL_FIELDS) {
    setMemberValue(entry, field.key, editor.members[field.key])
  }
  return entry
}

function validateEditor(editor: DeviceEditor, entries: XmlElement[], isEnglish: boolean): string {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Name is required.' : '请输入名称。'
  if (name.length > 31) return isEnglish ? 'Name must be at most 31 characters.' : '名称最多 31 个字符。'
  const lowerName = name.toLowerCase()
  const lowerOriginal = editor.originalName.toLowerCase()
  const duplicate = entries.some((entry) => {
    const existing = (entry.attributes.name ?? '').toLowerCase()
    return existing === lowerName && (editor.isNew || existing !== lowerOriginal)
  })
  if (duplicate) {
    return isEnglish
      ? 'A device object with this name already exists.'
      : '已存在同名设备对象。'
  }
  if (editor.description.trim().length > 255) {
    return isEnglish ? 'Description must be at most 255 characters.' : '描述最多 255 个字符。'
  }
  const confidence = Number(editor.confidence)
  if (!Number.isInteger(confidence) || confidence < 70 || confidence > 100) {
    return isEnglish
      ? 'Confidence Score must be an integer between 70 and 100.'
      : '置信度分数必须是 70 到 100 之间的整数。'
  }
  for (const field of DEVICE_DETAIL_FIELDS) {
    const label = isEnglish ? field.en : field.zh
    if (editor.members[field.key].trim().length > 128) {
      return isEnglish
        ? `${label} must be at most 128 characters.`
        : `${label}最多 128 个字符。`
    }
  }
  return ''
}

export function DevicesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'device-object' }
    ],
    [vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/device-object`

  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedState, setSelectedState] = useState<Set<string>>(() => new Set())
  const [editor, setEditor] = useState<DeviceEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [cloneSource, setCloneSource] = useState<DeviceRow | null>(null)
  const [cloneName, setCloneName] = useState('')
  const [cloneError, setCloneError] = useState('')
  const [cloning, setCloning] = useState(false)

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  const canEdit = !offline

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError('')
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

  const rows = useMemo<DeviceRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return entries
      .map((entry) => readDeviceRow(entry, vsysName))
      .sort(compareNames)
      .filter((row) => {
        if (!needle) return true
        return [
          row.name,
          row.location,
          memberText(row, 'category'),
          memberText(row, 'profile'),
          memberText(row, 'model'),
          memberText(row, 'os'),
          memberText(row, 'osfamily'),
          memberText(row, 'vendor')
        ]
          .join(' ')
          .toLowerCase()
          .includes(needle)
      })
  }, [entries, query, vsysName])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const visibleNames = useMemo(() => new Set(rows.map((row) => row.name)), [rows])
  const selectedNames = useMemo(
    () => new Set([...selectedState].filter((name) => visibleNames.has(name))),
    [selectedState, visibleNames]
  )
  const selectedRows = useMemo(
    () => rows.filter((row) => selectedNames.has(row.name)),
    [rows, selectedNames]
  )
  const singleSelected = selectedRows.length === 1 ? selectedRows[0] : null
  const allFilteredSelected = rows.length > 0 && rows.every((row) => selectedNames.has(row.name))

  useEffect(() => {
    setSelectedState((current) => {
      if (current.size === 0) return current
      let changed = false
      const next = new Set<string>()
      for (const name of current) {
        if (visibleNames.has(name)) next.add(name)
        else changed = true
      }
      return changed ? next : current
    })
  }, [visibleNames])

  const setRowSelected = (name: string, checked: boolean): void => {
    setSelectedState((current) => {
      if (checked ? current.has(name) : !current.has(name)) return current
      const next = new Set(current)
      if (checked) next.add(name)
      else next.delete(name)
      return next
    })
  }

  const setAllFilteredSelected = (checked: boolean): void => {
    setSelectedState((current) => {
      const next = new Set(current)
      for (const row of rows) {
        if (checked) next.add(row.name)
        else next.delete(row.name)
      }
      return next
    })
  }

  const openCreate = (): void => {
    if (offline || loading) return
    setEditor(emptyEditor())
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: DeviceRow): void => {
    if (loading) return
    setEditor(editorFromEntry(row.entry))
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<DeviceEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateMember = (key: DeviceMemberKey, value: string): void => {
    setEditor((current) =>
      current ? { ...current, members: { ...current.members, [key]: value } } : current
    )
    setDirty(true)
    setFormError('')
  }

  const closeEditor = (): void => {
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this device object will be lost on close.'
          : '当前设备对象的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    closeEditor()
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const problem = validateEditor(editor, entries, isEnglish)
    if (problem) {
      setFormError(problem)
      return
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
                xpath: entryXPath(baseXPath, editor.originalName),
                element: serializeElement(entry)
              }
        )
      )
      notify(
        isEnglish
          ? `Device object “${editor.name.trim()}” saved (not yet committed).`
          : `设备对象“${editor.name.trim()}”已保存（尚未提交）。`,
        'success'
      )
      closeEditor()
      reload()
    } catch (saveFailure) {
      setFormError(messageOf(saveFailure))
    } finally {
      setSaving(false)
    }
  }

  const openClone = (row: DeviceRow): void => {
    if (offline) return
    setCloneSource(row)
    setCloneName(
      uniqueCopyName(
        row.name,
        entries.map((entry) => entry.attributes.name ?? '').filter(Boolean),
        63
      )
    )
    setCloneError('')
  }

  const closeClone = (): void => {
    if (cloning) return
    setCloneSource(null)
    setCloneName('')
    setCloneError('')
  }

  const saveClone = async (): Promise<void> => {
    if (!cloneSource || cloning || offline) return
    const name = cloneName.trim()
    if (!name) return
    if (entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      const message = isEnglish ? 'An object with this name already exists.' : '已存在同名对象。'
      setCloneError(message)
      notify(message, 'error')
      return
    }
    setCloning(true)
    setCloneError('')
    try {
      const copy = cloneElement(cloneSource.entry)
      copy.attributes.name = name
      await unwrap(
        window.pa.executeRawApi({ action: 'set', xpath: baseXPath, element: serializeElement(copy) })
      )
      notify(
        isEnglish
          ? `Cloned as “${name}” (not yet committed).`
          : `已克隆为“${name}”（尚未提交）。`,
        'success'
      )
      setCloneSource(null)
      setCloneName('')
      setCloneError('')
      setSelectedState(new Set())
      reload()
    } catch (cloneFailure) {
      const message = `${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneFailure)}`
      setCloneError(message)
      notify(message, 'error')
    } finally {
      setCloning(false)
    }
  }

  const removeSelected = async (): Promise<void> => {
    if (offline || deleting || selectedRows.length === 0) return
    const targets = selectedRows
    const ok = await confirm({
      title: isEnglish ? 'Delete Device' : '删除设备',
      message: isEnglish
        ? `Delete ${targets.length} selected Device item(s)?`
        : `确定删除选中的 ${targets.length} 项设备吗？`,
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
      for (const row of targets) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(baseXPath, row.name) }))
      }
      notify(
        isEnglish
          ? `${targets.length} item(s) deleted (not yet committed).`
          : `已删除 ${targets.length} 项（尚未提交）。`,
        'success'
      )
      setSelectedState(new Set())
      reload()
    } catch (deleteFailure) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteFailure)}`, 'error')
    } finally {
      setDeleting(false)
    }
  }

  const removeRow = async (row: DeviceRow): Promise<void> => {
    if (offline || deleting) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Device' : '删除设备',
      message: isEnglish ? `Delete device “${row.name}”?` : `确定删除设备“${row.name}”吗？`,
      details: [
        isEnglish
          ? 'Deletion is written to the candidate configuration and takes effect after commit.'
          : '删除会写入候选配置，提交后生效。'
      ],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(baseXPath, row.name) }))
      notify(
        isEnglish
          ? `Device “${row.name}” deleted (not yet committed).`
          : `已删除设备“${row.name}”（尚未提交）。`,
        'success'
      )
      setSelectedState((current) => {
        if (!current.has(row.name)) return current
        const next = new Set(current)
        next.delete(row.name)
        return next
      })
      reload()
    } catch (deleteFailure) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteFailure)}`, 'error')
    } finally {
      setDeleting(false)
    }
  }

  const exportCsv = (): void => {
    const header = [
      isEnglish ? 'Name' : '名称',
      isEnglish ? 'Location' : '位置',
      isEnglish ? 'Category' : '类别',
      isEnglish ? 'Profile' : '配置文件',
      isEnglish ? 'Model' : '型号',
      isEnglish ? 'OS Version' : 'OS 版本',
      isEnglish ? 'OS Family' : 'OS 系列',
      isEnglish ? 'Vendor' : '供应商'
    ]
    const lines = rows.map((row) =>
      [
        row.name,
        row.location,
        memberText(row, 'category'),
        memberText(row, 'profile'),
        memberText(row, 'model'),
        memberText(row, 'os'),
        memberText(row, 'osfamily'),
        memberText(row, 'vendor')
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
    anchor.download = 'devices.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const loadingState = loading && entries.length === 0 && !loadError

  return (
    <div className="page devices-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Devices' : '对象 > 设备'}
        title={isEnglish ? 'Devices' : '设备'}
        description={
          isEnglish
            ? 'Manage IoT Security device objects with vendor, model, OS, category and confidence metadata.'
            : '管理包含供应商、型号、OS、类别与置信度信息的 IoT Security 设备对象。'
        }
        actions={
          <>
            <Button
              variant="ghost"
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
              {isEnglish ? 'Add Device' : '新建设备'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：设备编辑已禁用。'}
        </Notice>
      ) : null}
      {loadError ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load devices: ' : '设备读取失败：'}
          {loadError}
          <button type="button" className="text-link devices-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar devices-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search name, category, vendor, model, OS...'
                : '搜索名称、类别、供应商、型号或 OS...'
            }
          />
          <div className="toolbar-meta devices-toolbar-meta">
            {selectedRows.length > 0 ? (
              <Badge tone="blue">
                {isEnglish ? `${selectedRows.length} selected` : `已选择 ${selectedRows.length} 项`}
              </Badge>
            ) : query ? (
              <span>{isEnglish ? `${rows.length} matched` : `筛选出 ${rows.length} 条`}</span>
            ) : (
              <span>{isEnglish ? `${rows.length} total` : `共 ${rows.length} 条`}</span>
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
              variant="secondary"
              icon={<Copy size={15} />}
              onClick={() => {
                if (singleSelected) openClone(singleSelected)
              }}
              disabled={offline || loading || !singleSelected}
            >
              {isEnglish ? 'Clone' : '克隆'}
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 size={15} />}
              onClick={() => void removeSelected()}
              disabled={offline || loading || selectedRows.length === 0}
              loading={deleting}
            >
              {isEnglish ? 'Delete' : '删除'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <MonitorSmartphone size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching devices'
                  : '没有匹配的设备'
                : isEnglish
                  ? 'No device objects yet'
                  : '还没有设备对象'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Register device objects with vendor, model, OS, category and confidence metadata for use in policies.'
                  : '登记包含供应商、型号、OS、类别与置信度信息的设备对象，供策略引用。'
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
                  disabled={offline || loading}
                >
                  {isEnglish ? 'Add Device' : '新建设备'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table devices-table">
                <thead>
                  <tr>
                    <th className="devices-select-cell">
                      <Checkbox
                        checked={allFilteredSelected}
                        onChange={(event) => setAllFilteredSelected(event.target.checked)}
                        aria-label={
                          isEnglish ? 'Select all filtered devices' : '选择所有筛选出的设备'
                        }
                      />
                    </th>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Category' : '类别'}</th>
                    <th>{isEnglish ? 'Profile' : '配置文件'}</th>
                    <th>{isEnglish ? 'Model' : '型号'}</th>
                    <th>{isEnglish ? 'OS Version' : 'OS 版本'}</th>
                    <th>{isEnglish ? 'OS Family' : 'OS 系列'}</th>
                    <th>{isEnglish ? 'Vendor' : '供应商'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => {
                    const selected = selectedNames.has(row.name)
                    return (
                      <tr key={row.name} className={selected ? 'devices-row-selected' : undefined}>
                        <td className="devices-select-cell">
                          <Checkbox
                            checked={selected}
                            onChange={(event) => setRowSelected(row.name, event.target.checked)}
                            aria-label={
                              isEnglish ? `Select ${row.name}` : `选择 ${row.name}`
                            }
                          />
                        </td>
                        <td>
                          <div className="devices-name-cell">
                            <span className="devices-name-icon" aria-hidden="true">
                              <MonitorSmartphone size={15} />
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
                          <Badge tone="neutral">{row.location}</Badge>
                        </td>
                        <td>
                          {memberText(row, 'category') || <span className="muted">—</span>}
                        </td>
                        <td>
                          {memberText(row, 'profile') || <span className="muted">—</span>}
                        </td>
                        <td>
                          {memberText(row, 'model') || <span className="muted">—</span>}
                        </td>
                        <td>
                          {memberText(row, 'os') || <span className="muted">—</span>}
                        </td>
                        <td>
                          {memberText(row, 'osfamily') || <span className="muted">—</span>}
                        </td>
                        <td>
                          {memberText(row, 'vendor') || <span className="muted">—</span>}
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
                              disabled={offline || loading || deleting}
                            >
                              <Trash2 size={15} />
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
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add Device'
                : '新建设备'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑设备“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={760}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="devices-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="device-editor-form"
                loading={saving}
                disabled={saving || offline || !editor.name.trim()}
              >
                {isEnglish ? 'Save Device' : '保存设备'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <form
            id="device-editor-form"
            className="devices-editor"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            {offline ? (
              <Notice tone="warning">
                {isEnglish ? 'Offline: saving is disabled.' : '当前离线：保存已禁用。'}
              </Notice>
            ) : null}
            <section className="devices-section">
              <div className="devices-section-head">
                <div>
                  <h3>{isEnglish ? 'Device Attributes' : '设备属性'}</h3>
                  <p>
                    {isEnglish
                      ? 'Vendor, model, OS and category values are stored as PAN-OS member lists.'
                      : '供应商、型号、OS 与类别值会保存为 PAN-OS 成员列表。'}
                  </p>
                </div>
              </div>
              <div className="devices-form-grid">
                <Field
                  className="devices-field-full"
                  label={isEnglish ? 'Name' : '名称'}
                  required
                  hint={
                    isEnglish
                      ? 'Maximum 31 characters; the name cannot be changed after creation.'
                      : '最多 31 个字符；创建后名称不可修改。'
                  }
                >
                  <TextInput
                    id="device-object-name"
                    value={editor.name}
                    disabled={!editor.isNew || saving}
                    maxLength={31}
                    spellCheck={false}
                    autoComplete="off"
                    autoFocus={editor.isNew}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field
                  className="devices-field-full"
                  label={isEnglish ? 'Description' : '描述'}
                  hint={
                    isEnglish
                      ? 'Optional; maximum 255 characters.'
                      : '可选；最多 255 个字符。'
                  }
                >
                  <TextInput
                    id="device-object-description"
                    value={editor.description}
                    disabled={saving}
                    maxLength={255}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => updateEditor({ description: event.target.value })}
                  />
                </Field>
                {DEVICE_DETAIL_FIELDS.map((field) => (
                  <Field
                    key={field.key}
                    label={isEnglish ? field.en : field.zh}
                    hint={
                      isEnglish
                        ? 'Maximum 128 characters; stored as a single member value.'
                        : '最多 128 个字符；保存为单个成员值。'
                    }
                  >
                    <SelectInput
                      id={`device-object-${field.key}`}
                      value={editor.members[field.key]}
                      disabled={saving}
                      onChange={(event) => updateMember(field.key, event.target.value)}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {editor.members[field.key] ? (
                        <option value={editor.members[field.key]}>{editor.members[field.key]}</option>
                      ) : null}
                    </SelectInput>
                  </Field>
                ))}
                <Field
                  label={isEnglish ? 'Confidence Score' : '置信度分数'}
                  hint={
                    isEnglish
                      ? 'Integer between 70 and 100.'
                      : '70 到 100 之间的整数。'
                  }
                >
                  <TextInput
                    id="device-object-confidence"
                    type="number"
                    min={70}
                    max={100}
                    step={1}
                    value={editor.confidence}
                    disabled={saving}
                    onChange={(event) => updateEditor({ confidence: event.target.value })}
                  />
                </Field>
              </div>
              <div className="devices-browse-row">
                <Button
                  variant="secondary"
                  icon={<Search size={14} />}
                  disabled={saving}
                  onClick={() =>
                    notify(
                      isEnglish
                        ? 'Browse Devices depends on the IoT Security Device-ID cache and is available from the original Web UI.'
                        : '浏览设备依赖 IoT Security 的 Device-ID 缓存，请在原版 Web UI 中操作。',
                      'info'
                    )
                  }
                >
                  {isEnglish ? 'Browse' : '浏览'}
                </Button>
                <span className="devices-browse-note">
                  {isEnglish
                    ? 'Registering objects here does not import devices from the IoT Security Device-ID cache.'
                    : '在此登记对象不会从 IoT Security 的 Device-ID 缓存导入设备。'}
                </span>
              </div>
            </section>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </form>
        ) : null}
      </Drawer>

      <Modal
        open={cloneSource !== null}
        title={isEnglish ? 'Clone Device' : '克隆设备'}
        width={520}
        onClose={closeClone}
        footer={
          <>
            <Button variant="secondary" onClick={closeClone} disabled={cloning}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="device-clone-form"
              loading={cloning}
              disabled={!cloneName.trim() || cloning || offline}
            >
              {isEnglish ? 'Clone' : '克隆'}
            </Button>
          </>
        }
      >
        {cloneSource ? (
          <form
            id="device-clone-form"
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault()
              void saveClone()
            }}
          >
            {cloneError ? <Notice tone="danger">{cloneError}</Notice> : null}
            <p className="modal-description">
              {isEnglish
                ? 'The clone copies the full XML entry, including fields not shown on this page.'
                : '克隆会复制完整的 XML 条目，包括此页面未显示的字段。'}
            </p>
            <Field label={isEnglish ? 'Source' : '源对象'}>
              <TextInput value={cloneSource.name} disabled spellCheck={false} autoComplete="off" />
            </Field>
            <Field
              label={isEnglish ? 'New Name' : '新名称'}
              required
              hint={
                isEnglish
                  ? 'Maximum 63 characters; the name must be unique.'
                  : '最多 63 个字符；名称必须唯一。'
              }
            >
              <TextInput
                id="device-clone-name"
                value={cloneName}
                disabled={cloning || offline}
                maxLength={63}
                spellCheck={false}
                autoComplete="off"
                autoFocus
                onChange={(event) => {
                  setCloneName(event.target.value)
                  setCloneError('')
                }}
              />
            </Field>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
