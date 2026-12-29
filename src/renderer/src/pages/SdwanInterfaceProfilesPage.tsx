import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Waypoints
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
import {
  BulkCheckbox,
  childOf,
  downloadCsv,
  entryXPath,
  readText,
  setLeaf,
  setYesNo
} from './deviceMiscNative'
import './SdwanInterfaceProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const LINK_TYPES = [
  'ADSL/DSL',
  'Cablemodem',
  'Ethernet',
  'Fiber',
  'LTE/3G/4G/5G',
  'MPLS',
  'Microwave/Radio',
  'Satellite',
  'WiFi',
  'Private1',
  'Private2',
  'Private3',
  'Private4',
  'Other'
]
const PATH_MONITORING = ['Aggressive', 'Relaxed'] as const

type SdwanEditor = {
  isNew: boolean
  originalName: string
  name: string
  linkTag: string
  linkType: string
  maximumDownload: string
  maximumUpload: string
  errorCorrection: boolean
  vpnDataTunnelSupport: boolean
  vpnFailoverMetric: string
  pathMonitoring: string
  probeFrequency: string
  probeIdleTime: string
  failbackHoldTime: string
  comment: string
  entry: XmlElement | null
}

type SdwanRow = Omit<SdwanEditor, 'isNew' | 'originalName' | 'entry'> & {
  key: string
  entry: XmlElement
}

function readBool(
  parent: XmlElement | null | undefined,
  tag: string,
  fallback: boolean
): boolean {
  const node = childOf(parent, tag)
  if (!node) return fallback
  return node.text.trim() === 'yes'
}

function readRow(entry: XmlElement): SdwanRow {
  return {
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    linkTag: readText(entry, 'link-tag'),
    linkType: readText(entry, 'link-type', 'Ethernet'),
    maximumDownload: readText(entry, 'maximum-download'),
    maximumUpload: readText(entry, 'maximum-upload'),
    errorCorrection: readBool(entry, 'error-correction', false),
    vpnDataTunnelSupport: readBool(entry, 'vpn-data-tunnel-support', true),
    vpnFailoverMetric: readText(entry, 'vpn-failover-metric', '10'),
    pathMonitoring: readText(entry, 'path-monitoring', 'Aggressive'),
    probeFrequency: readText(entry, 'probe-frequency', '5'),
    probeIdleTime: readText(entry, 'probe-idle-time', '60'),
    failbackHoldTime: readText(entry, 'failback-hold-time', '120'),
    comment: readText(entry, 'comment'),
    entry
  }
}

function toEditor(row: SdwanRow): SdwanEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    linkTag: row.linkTag,
    linkType: row.linkType,
    maximumDownload: row.maximumDownload,
    maximumUpload: row.maximumUpload,
    errorCorrection: row.errorCorrection,
    vpnDataTunnelSupport: row.vpnDataTunnelSupport,
    vpnFailoverMetric: row.vpnFailoverMetric,
    pathMonitoring: row.pathMonitoring,
    probeFrequency: row.probeFrequency,
    probeIdleTime: row.probeIdleTime,
    failbackHoldTime: row.failbackHoldTime,
    comment: row.comment,
    entry: cloneElement(row.entry)
  }
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,30}$/.test(value)
}

function validNumber(
  value: string,
  min: number,
  max: number,
  optional = false
): boolean {
  if (!value.trim()) return optional
  const num = Number(value)
  return Number.isFinite(num) && num >= min && num <= max
}

function applyEditor(editor: SdwanEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(
        editor.entry ?? emptyElement('entry', { name: editor.originalName })
      )
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'link-tag', editor.linkTag)
  setLeaf(entry, 'link-type', editor.linkType)
  setLeaf(entry, 'maximum-download', editor.maximumDownload)
  setLeaf(entry, 'maximum-upload', editor.maximumUpload)
  setYesNo(entry, 'error-correction', editor.errorCorrection)
  setYesNo(entry, 'vpn-data-tunnel-support', editor.vpnDataTunnelSupport)
  setLeaf(entry, 'vpn-failover-metric', editor.vpnFailoverMetric)
  setLeaf(entry, 'path-monitoring', editor.pathMonitoring)
  setLeaf(entry, 'probe-frequency', editor.probeFrequency)
  setLeaf(entry, 'probe-idle-time', editor.probeIdleTime)
  setLeaf(entry, 'failback-hold-time', editor.failbackHoldTime)
  setLeaf(entry, 'comment', editor.comment)
  return entry
}

export function SdwanInterfaceProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const base = useMemo(
    () =>
      `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName.replace(/'/g, '&apos;')}']/sdwan-interface-profile`,
    [vsysName]
  )
  const steps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'sdwan-interface-profile' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<SdwanRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [editor, setEditor] = useState<SdwanEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: base }))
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
  }, [base, reloadKey, steps])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      left.name.localeCompare(right.name, undefined, { numeric: true })
    )
    return needle
      ? sorted.filter((row) =>
          [row.name, row.linkTag, row.linkType, row.comment]
            .join(' ')
            .toLowerCase()
            .includes(needle)
        )
      : sorted
  }, [entries, query])

  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)
  const selectedRows = useMemo(
    () => rows.filter((row) => selected.has(row.key)),
    [rows, selected]
  )
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.key))
  const someSelected = rows.some((row) => selected.has(row.key))
  const pageSelected = pageItems.length > 0 && pageItems.every((row) => selected.has(row.key))
  const pageSomeSelected = pageItems.some((row) => selected.has(row.key))

  const setFilteredSelected = (checked: boolean): void => {
    setSelected(checked ? new Set(rows.map((row) => row.key)) : new Set())
  }
  const setPageSelected = (checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current)
      for (const row of pageItems) {
        if (checked) next.add(row.key)
        else next.delete(row.key)
      }
      return next
    })
  }
  const setRowSelected = (name: string, checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(name)
      else next.delete(name)
      return next
    })
  }

  const updateEditor = (patch: Partial<SdwanEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      linkTag: '',
      linkType: 'Ethernet',
      maximumDownload: '',
      maximumUpload: '',
      errorCorrection: false,
      vpnDataTunnelSupport: true,
      vpnFailoverMetric: '10',
      pathMonitoring: 'Aggressive',
      probeFrequency: '5',
      probeIdleTime: '60',
      failbackHoldTime: '120',
      comment: '',
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: SdwanRow): void => {
    setEditor(toEditor(row))
    setFormError('')
    setDirty(false)
  }

  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({
      ...toEditor(row),
      isNew: true,
      originalName: '',
      name: uniqueCopyName(
        row.name,
        entries.map((item) => item.name),
        31
      ),
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const closeEditor = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard changes?' : '放弃修改？',
        message: isEnglish
          ? 'The profile has unsaved changes.'
          : '该配置文件有未保存的修改。',
        confirmLabel: isEnglish ? 'Discard' : '放弃',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setFormError('')
    setDirty(false)
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name must start with a letter/digit and use 1-31 letters, digits, dots, underscores or hyphens.'
          : '名称需以字母/数字开头，长度 1-31，只能包含字母、数字、点、下划线和连字符。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name === name)) {
      setFormError(
        isEnglish
          ? 'A profile with this name already exists.'
          : '已存在同名配置文件。'
      )
      return
    }
    if (!LINK_TYPES.includes(editor.linkType)) {
      setFormError(isEnglish ? 'Select a valid link type.' : '请选择有效的链路类型。')
      return
    }
    if (!validNumber(editor.maximumDownload, 0, 100000, true)) {
      setFormError(
        isEnglish
          ? 'Maximum download must be 0-100000 Mbps.'
          : '最大下载速率范围为 0-100000 Mbps。'
      )
      return
    }
    if (!validNumber(editor.maximumUpload, 0, 100000, true)) {
      setFormError(
        isEnglish
          ? 'Maximum upload must be 0-100000 Mbps.'
          : '最大上传速率范围为 0-100000 Mbps。'
      )
      return
    }
    if (!validNumber(editor.vpnFailoverMetric, 1, 65535)) {
      setFormError(
        isEnglish
          ? 'VPN failover metric must be 1-65535.'
          : 'VPN 故障转移度量必须为 1-65535。'
      )
      return
    }
    if (!['Aggressive', 'Relaxed'].includes(editor.pathMonitoring)) {
      setFormError(
        isEnglish
          ? 'Select a valid path monitoring mode.'
          : '请选择有效的路径监控模式。'
      )
      return
    }
    if (!validNumber(editor.probeFrequency, 1, 5)) {
      setFormError(
        isEnglish
          ? 'Probe frequency must be 1-5 probes/second.'
          : '探测频率必须为 1-5 次/秒。'
      )
      return
    }
    if (
      editor.pathMonitoring === 'Relaxed' &&
      !validNumber(editor.probeIdleTime, 1, 86400)
    ) {
      setFormError(
        isEnglish
          ? 'Probe idle time must be 1-86400 seconds in Relaxed mode.'
          : 'Relaxed 模式下探测空闲时间必须为 1-86400 秒。'
      )
      return
    }
    if (!validNumber(editor.failbackHoldTime, 20, 120)) {
      setFormError(
        isEnglish
          ? 'Failback hold time must be 20-120 seconds.'
          : '回退保持时间必须为 20-120 秒。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: base, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: entryXPath(base, editor.originalName),
                element: serializeElement(entry)
              }
        )
      )
      notify(
        isEnglish
          ? `SD-WAN Interface Profile "${name}" saved to candidate configuration.`
          : `SD-WAN 接口配置文件“${name}”已保存到候选配置。`,
        'success'
      )
      setDirty(false)
      setEditor(null)
      reload()
    } catch (saveError) {
      setFormError(
        `${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`
      )
    } finally {
      setSaving(false)
    }
  }

  const deleteSelected = async (): Promise<void> => {
    if (selectedRows.length === 0 || offline) return
    const ok = await confirm({
      title: isEnglish
        ? 'Delete SD-WAN Interface Profile'
        : '删除 SD-WAN 接口配置文件',
      message:
        selectedRows.length === 1
          ? isEnglish
            ? `Delete profile "${selectedRows[0].name}"?`
            : `确定删除配置文件“${selectedRows[0].name}”吗？`
          : isEnglish
            ? `Delete ${selectedRows.length} selected profiles?`
            : `确定删除选中的 ${selectedRows.length} 个配置文件吗？`,
      details: [
        isEnglish
          ? 'Deletion is written to the candidate configuration and takes effect after commit. Interfaces referencing the profile may be affected.'
          : '删除会写入候选配置，提交后生效；引用该配置文件的接口可能受影响。'
      ],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      for (const row of selectedRows) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: entryXPath(base, row.name)
          })
        )
      }
      notify(
        isEnglish
          ? `${selectedRows.length} profile(s) deleted (not yet committed).`
          : `已删除 ${selectedRows.length} 个配置文件（尚未提交）。`,
        'success'
      )
      setSelected(new Set())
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
    const header = [
      'Name',
      'Link Tag',
      'Link Type',
      'Maximum Download (Mbps)',
      'Maximum Upload (Mbps)',
      'Path Monitoring',
      'Comment'
    ]
    const lines = rows.map((row) => [
      row.name,
      row.linkTag,
      row.linkType,
      row.maximumDownload,
      row.maximumUpload,
      row.pathMonitoring,
      row.comment
    ])
    downloadCsv('sdwan-interface-profiles.csv', header, lines)
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page sdwan-interface-page">
      <PageHeader
        eyebrow={
          isEnglish
            ? 'Network > Network Profiles > SD-WAN Interface Profile'
            : '网络 > 网络配置文件 > SD-WAN 接口配置文件'
        }
        title={isEnglish ? 'SD-WAN Interface Profiles' : 'SD-WAN 接口配置文件'}
        description={
          isEnglish
            ? 'Define link tags, bandwidth, error correction and path monitoring for SD-WAN interfaces.'
            : '为 SD-WAN 接口定义链路标记、带宽、纠错与路径监控参数。'
        }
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
              {isEnglish ? 'Add' : '添加'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：配置编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish
            ? 'Failed to load SD-WAN interface profiles: '
            : 'SD-WAN 接口配置文件读取失败：'}
          {error}
          <button type="button" className="text-link sdwan-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel sdwan-panel">
        <div className="panel-toolbar sdwan-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search name, link tag, type or comment...'
                : '搜索名称、链路标记、类型或备注...'
            }
          />
          <div className="toolbar-meta sdwan-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${total} profile(s)` : `共 ${total} 个配置文件`}</span>
            )}
            <Button
              variant="secondary"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              PDF/CSV
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Waypoints size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching SD-WAN interface profiles'
                  : '没有匹配的 SD-WAN 接口配置文件'
                : isEnglish
                  ? 'No SD-WAN interface profiles yet'
                  : '还没有 SD-WAN 接口配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile to describe link type, bandwidth and path monitoring for SD-WAN interfaces.'
                  : '创建配置文件，为 SD-WAN 接口描述链路类型、带宽与路径监控。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="bulk-bar">
              <BulkCheckbox
                checked={allSelected}
                indeterminate={someSelected && !allSelected}
                disabled={offline || deleting}
                label={isEnglish ? `Select all (${rows.length})` : `全选（${rows.length}）`}
                ariaLabel={isEnglish ? 'Select all profiles' : '全选配置文件'}
                onChange={setFilteredSelected}
              />
              <span className="bulk-count">
                {isEnglish ? `${selected.size} selected` : `已选 ${selected.size} 项`}
              </span>
              {selected.size > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelected(new Set())}
                  disabled={deleting}
                >
                  {isEnglish ? 'Clear selection' : '清除选择'}
                </Button>
              ) : null}
              <div className="bulk-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Copy size={15} />}
                  onClick={cloneSelected}
                  disabled={offline || selectedRows.length !== 1 || deleting}
                >
                  {isEnglish ? 'Clone' : '克隆'}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={15} />}
                  onClick={() => void deleteSelected()}
                  disabled={offline || selectedRows.length === 0 || deleting}
                  loading={deleting}
                >
                  {isEnglish ? 'Delete selected' : '删除所选'}
                </Button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table bulk-table sdwan-table">
                <thead>
                  <tr>
                    <th className="bulk-select-col" scope="col">
                      <BulkCheckbox
                        checked={pageSelected}
                        indeterminate={pageSomeSelected && !pageSelected}
                        disabled={offline || deleting}
                        ariaLabel={isEnglish ? 'Select current page' : '全选当前页'}
                        title={isEnglish ? 'Select current page' : '全选当前页'}
                        onChange={setPageSelected}
                      />
                    </th>
                    <th style={{ width: '17%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '14%' }}>{isEnglish ? 'Link Tag' : '链路标记'}</th>
                    <th style={{ width: '14%' }}>{isEnglish ? 'Link Type' : '链路类型'}</th>
                    <th style={{ width: '10%' }}>{isEnglish ? 'Max Download' : '最大下载'}</th>
                    <th style={{ width: '10%' }}>{isEnglish ? 'Max Upload' : '最大上传'}</th>
                    <th style={{ width: '12%' }}>{isEnglish ? 'Path Monitoring' : '路径监控'}</th>
                    <th>{isEnglish ? 'Comment' : '备注'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr
                      key={row.key}
                      className={selected.has(row.key) ? 'bulk-row-selected' : undefined}
                    >
                      <td
                        className="bulk-select-col"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <Checkbox
                          checked={selected.has(row.key)}
                          onChange={(event) => setRowSelected(row.key, event.target.checked)}
                          disabled={offline || deleting}
                          aria-label={
                            isEnglish ? `Select ${row.name}` : `选择 ${row.name}`
                          }
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => openEdit(row)}
                          disabled={loading}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>{row.linkTag || '—'}</td>
                      <td>{row.linkType}</td>
                      <td>{row.maximumDownload || '—'}</td>
                      <td>{row.maximumUpload || '—'}</td>
                      <td>
                        <Badge tone={row.pathMonitoring === 'Relaxed' ? 'amber' : 'blue'}>
                          {row.pathMonitoring}
                        </Badge>
                      </td>
                      <td>
                        <span className="cell-description" title={row.comment}>
                          {row.comment || '—'}
                        </span>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? 'Edit' : '编辑'}
                            onClick={() => openEdit(row)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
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

      <Modal
        open={editor !== null}
        title={isEnglish ? 'SD-WAN Interface Profile' : 'SD-WAN 接口配置文件'}
        width={760}
        onClose={() => void closeEditor()}
        footer={
          <>
            <Button onClick={() => void closeEditor()} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="sdwan-editor-form"
              loading={saving}
              disabled={saving || offline || !editor}
            >
              {isEnglish ? 'OK' : '确定'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="sdwan-editor-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field label={isEnglish ? 'Profile Name' : '配置文件名称'} required>
              <TextInput
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={31}
                spellCheck={false}
                autoComplete="off"
                autoFocus={editor.isNew}
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Link Tag' : '链路标记'}>
              <TextInput
                value={editor.linkTag}
                maxLength={127}
                spellCheck={false}
                disabled={saving}
                onChange={(event) => updateEditor({ linkTag: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Link Type' : '链路类型'}>
              <SelectInput
                value={editor.linkType}
                disabled={saving}
                onChange={(event) => {
                  const linkType = event.target.value
                  const relaxed = ['LTE/3G/4G/5G', 'Satellite'].includes(linkType)
                  updateEditor({
                    linkType,
                    pathMonitoring: relaxed ? 'Relaxed' : 'Aggressive'
                  })
                }}
              >
                {LINK_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={isEnglish ? 'Maximum Download (Mbps)' : '最大下载（Mbps）'}>
              <TextInput
                value={editor.maximumDownload}
                inputMode="decimal"
                placeholder="0 - 100000"
                disabled={saving}
                onChange={(event) =>
                  updateEditor({
                    maximumDownload: event.target.value.replace(/[^\d.]/g, '')
                  })
                }
              />
            </Field>
            <Field label={isEnglish ? 'Maximum Upload (Mbps)' : '最大上传（Mbps）'}>
              <TextInput
                value={editor.maximumUpload}
                inputMode="decimal"
                placeholder="0 - 100000"
                disabled={saving}
                onChange={(event) =>
                  updateEditor({
                    maximumUpload: event.target.value.replace(/[^\d.]/g, '')
                  })
                }
              />
            </Field>
            <Field label={isEnglish ? 'Error Correction' : '纠错'}>
              <Checkbox
                checked={editor.errorCorrection}
                disabled={saving}
                onChange={(event) =>
                  updateEditor({ errorCorrection: event.target.checked })
                }
                label={
                  isEnglish
                    ? 'Allow this interface for FEC / Packet Duplication'
                    : '允许该接口使用 FEC / 数据包复制'
                }
              />
            </Field>
            <Field label={isEnglish ? 'VPN Data Tunnel Support' : 'VPN 数据隧道支持'}>
              <Checkbox
                checked={editor.vpnDataTunnelSupport}
                disabled={saving}
                onChange={(event) =>
                  updateEditor({ vpnDataTunnelSupport: event.target.checked })
                }
                label={
                  isEnglish
                    ? 'Enable data traffic over VPN'
                    : '启用 VPN 数据流量'
                }
              />
            </Field>
            <Field label={isEnglish ? 'VPN Failover Metric' : 'VPN 故障转移度量'}>
              <TextInput
                value={editor.vpnFailoverMetric}
                inputMode="numeric"
                placeholder="10"
                disabled={saving}
                onChange={(event) =>
                  updateEditor({
                    vpnFailoverMetric: event.target.value.replace(/[^\d]/g, '')
                  })
                }
              />
            </Field>
            <Field label={isEnglish ? 'Path Monitoring' : '路径监控'}>
              <SelectInput
                value={editor.pathMonitoring}
                disabled={saving}
                onChange={(event) => updateEditor({ pathMonitoring: event.target.value })}
              >
                {PATH_MONITORING.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={isEnglish ? 'Probe Frequency (per second)' : '探测频率（次/秒）'}>
              <TextInput
                value={editor.probeFrequency}
                inputMode="numeric"
                placeholder="5"
                disabled={saving}
                onChange={(event) =>
                  updateEditor({
                    probeFrequency: event.target.value.replace(/[^\d]/g, '')
                  })
                }
              />
            </Field>
            <Field label={isEnglish ? 'Probe Idle Time (seconds)' : '探测空闲时间（秒）'}>
              <TextInput
                value={editor.probeIdleTime}
                disabled={editor.pathMonitoring === 'Aggressive' || saving}
                inputMode="numeric"
                placeholder="60"
                onChange={(event) =>
                  updateEditor({
                    probeIdleTime: event.target.value.replace(/[^\d]/g, '')
                  })
                }
              />
            </Field>
            <Field label={isEnglish ? 'Failback Hold Time (seconds)' : '回退保持时间（秒）'}>
              <TextInput
                value={editor.failbackHoldTime}
                inputMode="numeric"
                placeholder="120"
                disabled={saving}
                onChange={(event) =>
                  updateEditor({
                    failbackHoldTime: event.target.value.replace(/[^\d]/g, '')
                  })
                }
              />
            </Field>
            <Field label={isEnglish ? 'Comment' : '备注'}>
              <TextInput
                value={editor.comment}
                maxLength={1023}
                spellCheck={false}
                disabled={saving}
                onChange={(event) => updateEditor({ comment: event.target.value })}
              />
            </Field>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
