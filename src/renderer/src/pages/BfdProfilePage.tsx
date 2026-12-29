import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, Copy, FileDown, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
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
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './BfdProfilePage.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31

type BfdMode = 'active' | 'passive'

type BfdProfileRow = {
  entry: XmlElement
  name: string
  mode: BfdMode
  minTx: string
  minRx: string
  multiplier: string
  holdTime: string
  multihop: boolean
  minTtl: string
}

type BfdProfileEditor = {
  isNew: boolean
  originalName: string
  name: string
  mode: BfdMode
  minTx: string
  minRx: string
  multiplier: string
  holdTime: string
  multihop: boolean
  minTtl: string
  entry: XmlElement | null
}

const MODE_OPTIONS: Array<{ id: BfdMode; label: string; labelEn: string; hint: string; hintEn: string }> = [
  {
    id: 'active',
    label: '主动模式',
    labelEn: 'Active',
    hint: '主动发起 BFD 会话，适合大多数链路检测。',
    hintEn: 'Actively initiates BFD sessions; suitable for most links.'
  },
  {
    id: 'passive',
    label: '被动模式',
    labelEn: 'Passive',
    hint: '不主动发起会话，仅响应对端发起的 BFD 控制包。',
    hintEn: 'Does not initiate sessions; only responds to peer control packets.'
  }
]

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

function readRow(entry: XmlElement): BfdProfileRow {
  const multihop = childOf(entry, 'multihop')
  return {
    entry,
    name: entry.attributes.name ?? '',
    mode: readText(entry, 'mode') === 'passive' ? 'passive' : 'active',
    minTx: readText(entry, 'min-tx-interval', '1000') || '1000',
    minRx: readText(entry, 'min-rx-interval', '1000') || '1000',
    multiplier: readText(entry, 'detection-multiplier', '3') || '3',
    holdTime: readText(entry, 'hold-time', '0') || '0',
    multihop: Boolean(multihop),
    minTtl: readText(multihop, 'min-received-ttl', '64') || '64'
  }
}

function toEditor(row: BfdProfileRow): BfdProfileEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    mode: row.mode,
    minTx: row.minTx,
    minRx: row.minRx,
    multiplier: row.multiplier,
    holdTime: row.holdTime,
    multihop: row.multihop,
    minTtl: row.minTtl,
    entry: cloneElement(row.entry)
  }
}

function applyProfile(editor: BfdProfileEditor): XmlElement {
  const name = editor.name.trim()
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.originalName || name })
  entry.attributes.name = name
  setLeaf(entry, 'mode', editor.mode)
  setLeaf(entry, 'min-tx-interval', editor.minTx.trim())
  setLeaf(entry, 'min-rx-interval', editor.minRx.trim())
  setLeaf(entry, 'detection-multiplier', editor.multiplier.trim())
  setLeaf(entry, 'hold-time', editor.holdTime.trim())
  if (editor.multihop) {
    const existing = childOf(entry, 'multihop')
    const multihop = existing ? cloneElement(existing) : emptyElement('multihop')
    setLeaf(multihop, 'min-received-ttl', editor.minTtl.trim())
    replaceChild(entry, 'multihop', multihop)
  } else {
    removeChild(entry, 'multihop')
  }
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,31}$/.test(value)
}

function inRange(value: string, min: number, max: number): boolean {
  return /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max
}

function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

export function BfdProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/bfd-profile`
  const steps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'profiles' },
      { key: 'bfd-profile' }
    ],
    []
  )

  const [entries, setEntries] = useState<BfdProfileRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<BfdProfileEditor | null>(null)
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
        row.mode,
        row.minTx,
        row.minRx,
        row.multiplier,
        row.holdTime,
        row.multihop ? 'yes' : 'no',
        row.minTtl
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
      mode: 'active',
      minTx: '1000',
      minRx: '1000',
      multiplier: '3',
      holdTime: '0',
      multihop: false,
      minTtl: '64',
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: BfdProfileRow): void => {
    setEditor(toEditor(row))
    setFormError('')
    setDirty(false)
  }

  const copyRow = (row: BfdProfileRow): void => {
    if (offline) return
    const name = uniqueCopyName(
      row.name,
      entries.map((item) => item.name).filter(Boolean),
      MAX_NAME
    )
    setEditor({
      ...toEditor(row),
      isNew: true,
      originalName: '',
      name,
      entry: cloneElement(row.entry)
    })
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<BfdProfileEditor>): void => {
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
          ? 'Changes to this BFD profile will be lost on close.'
          : '当前 BFD 配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a BFD profile name.' : '请输入 BFD 配置文件名称。')
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(
        isEnglish ? 'A BFD profile with this name already exists.' : '已存在同名 BFD 配置文件。'
      )
      return
    }
    if (!inRange(editor.minTx, 200, 10000)) {
      setFormError(
        isEnglish
          ? 'Desired Minimum Tx Interval must be 200–10000 ms.'
          : '期望最小发送间隔必须为 200–10000 毫秒。'
      )
      return
    }
    if (!inRange(editor.minRx, 200, 10000)) {
      setFormError(
        isEnglish
          ? 'Required Minimum Rx Interval must be 200–10000 ms.'
          : '要求最小接收间隔必须为 200–10000 毫秒。'
      )
      return
    }
    if (!inRange(editor.multiplier, 2, 255)) {
      setFormError(
        isEnglish ? 'Detection Time Multiplier must be 2–255.' : '检测时间倍数必须为 2–255。'
      )
      return
    }
    if (!inRange(editor.holdTime, 0, 120000)) {
      setFormError(isEnglish ? 'Hold Time must be 0–120000 ms.' : '保持时间必须为 0–120000 毫秒。')
      return
    }
    if (editor.multihop && !inRange(editor.minTtl, 1, 254)) {
      setFormError(isEnglish ? 'Minimum Rx TTL must be 1–254.' : '最小接收 TTL 必须为 1–254。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyProfile(editor)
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
            ? `BFD profile “${name}” created (not yet committed).`
            : `已创建 BFD 配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `BFD profile “${name}” saved (not yet committed).`
            : `已保存 BFD 配置文件“${name}”（尚未提交）。`,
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

  const removeRow = async (row: BfdProfileRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete BFD Profile' : '删除 BFD 配置文件',
      message: isEnglish
        ? `Delete BFD profile “${row.name}”?`
        : `确定删除 BFD 配置文件“${row.name}”吗？`,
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
          ? `BFD profile “${row.name}” deleted (not yet committed).`
          : `已删除 BFD 配置文件“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = [
      'Name',
      'Mode',
      'Desired Minimum Tx Interval (ms)',
      'Required Minimum Rx Interval (ms)',
      'Detection Time Multiplier',
      'Hold Time (ms)',
      'Enable Multihop',
      'Minimum Rx TTL'
    ]
    const lines = rows.map((row) =>
      [
        row.name,
        row.mode,
        row.minTx,
        row.minRx,
        row.multiplier,
        row.holdTime,
        row.multihop ? 'yes' : 'no',
        row.minTtl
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
    anchor.download = 'bfd-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page bfdp-page">
      <PageHeader
        eyebrow={
          isEnglish
            ? 'Network > Network Profiles > BFD Profile'
            : '网络 > 网络配置文件 > BFD 配置文件'
        }
        title={isEnglish ? 'BFD Profile' : 'BFD 配置文件'}
        description={
          isEnglish
            ? 'Configure Bidirectional Forwarding Detection profiles with operation mode, interval timers, detection multiplier and multihop TTL.'
            : '配置双向转发检测（BFD）配置文件：工作模式、发送/接收间隔、检测倍数、Hold 时间与多跳 TTL。'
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
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：BFD 配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load BFD profiles: ' : 'BFD 配置文件读取失败：'}
          {error}
          <button type="button" className="text-link bfdp-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel bfdp-panel">
        <div className="panel-toolbar bfdp-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search BFD profiles...' : '搜索 BFD 配置文件...'}
          />
          <div className="toolbar-meta bfdp-toolbar-meta">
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
              {isEnglish ? 'Add BFD Profile' : '新建 BFD 配置文件'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <Activity size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching BFD profiles'
                  : '没有匹配的 BFD 配置文件'
                : isEnglish
                  ? 'No BFD profiles yet'
                  : '还没有 BFD 配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a BFD profile by choosing active/passive mode and entering timers in milliseconds.'
                  : '新建配置文件时选择主动/被动模式并填写毫秒级定时器即可，范围会自动校验。'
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
                  {isEnglish ? 'Add BFD Profile' : '新建 BFD 配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table bfdp-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Mode' : '模式'}</th>
                    <th>{isEnglish ? 'Desired Minimum Tx Interval (ms)' : '期望最小发送间隔（毫秒）'}</th>
                    <th>{isEnglish ? 'Required Minimum Rx Interval (ms)' : '要求最小接收间隔（毫秒）'}</th>
                    <th>{isEnglish ? 'Detection Time Multiplier' : '检测时间倍数'}</th>
                    <th>{isEnglish ? 'Hold Time (ms)' : '保持时间（毫秒）'}</th>
                    <th>{isEnglish ? 'Enable Multihop' : '启用 Multihop'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <div className="bfdp-name-cell">
                          <span className="bfdp-name-icon" aria-hidden="true">
                            <Activity size={15} />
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
                        <Badge tone={row.mode === 'passive' ? 'violet' : 'green'}>
                          {row.mode === 'passive'
                            ? isEnglish
                              ? 'Passive'
                              : '被动'
                            : isEnglish
                              ? 'Active'
                              : '主动'}
                        </Badge>
                      </td>
                      <td>{row.minTx}</td>
                      <td>{row.minRx}</td>
                      <td>{row.multiplier}</td>
                      <td>{row.holdTime}</td>
                      <td>
                        <div className="bfdp-multihop-cell">
                          <Badge tone={row.multihop ? 'green' : 'neutral'}>
                            {row.multihop
                              ? isEnglish
                                ? 'Yes'
                                : '是'
                              : isEnglish
                                ? 'No'
                                : '否'}
                          </Badge>
                          {row.multihop ? (
                            <span className="bfdp-ttl">
                              {isEnglish ? `TTL ${row.minTtl}` : `TTL ${row.minTtl}`}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Copy ${row.name}` : `复制 ${row.name}`}
                            onClick={() => copyRow(row)}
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
                ? 'Add BFD Profile'
                : '新建 BFD 配置文件'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑 BFD 配置文件“${editor.name}”`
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
            <div className="bfdp-editor-footer">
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
                {isEnglish ? 'Save BFD Profile' : '保存 BFD 配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="bfdp-editor">
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <section className="bfdp-section">
              <div className="bfdp-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Profile Name' : '配置文件名称'}
                required
                hint={
                  isEnglish
                    ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters, for example BFD-WAN.'
                    : '支持字母、数字、点、下划线和短横线，最多 31 个字符，例如 BFD-WAN。'
                }
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={MAX_NAME}
                  placeholder={isEnglish ? 'for example BFD-WAN' : '例如 BFD-WAN'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <div
                className="bfdp-mode-grid"
                role="radiogroup"
                aria-label={isEnglish ? 'BFD mode' : 'BFD 模式'}
              >
                {MODE_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={editor.mode === option.id}
                    className={`bfdp-mode-card ${editor.mode === option.id ? 'is-selected' : ''}`}
                    onClick={() => updateEditor({ mode: option.id })}
                  >
                    <span className="bfdp-radio" aria-hidden="true" />
                    <span>
                      <strong>{isEnglish ? option.labelEn : option.label}</strong>
                      <small>{isEnglish ? option.hintEn : option.hint}</small>
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="bfdp-section">
              <div className="bfdp-section-head">
                <div>
                  <h3>{isEnglish ? 'Timers & Detection' : '定时器与检测'}</h3>
                  <p>
                    {isEnglish
                      ? 'All timer values are in milliseconds; detection timers multiply the negotiated interval.'
                      : '所有时间单位为毫秒；检测倍数与协商间隔共同决定会话超时时间。'}
                  </p>
                </div>
              </div>
              <div className="bfdp-timer-grid">
                <Field
                  label={isEnglish ? 'Desired Minimum Tx Interval (ms)' : '期望最小发送间隔（毫秒）'}
                  hint={isEnglish ? '200–10000; default 1000.' : '200–10000，默认 1000。'}
                >
                  <TextInput
                    value={editor.minTx}
                    inputMode="numeric"
                    onChange={(event) =>
                      updateEditor({ minTx: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
                <Field
                  label={isEnglish ? 'Required Minimum Rx Interval (ms)' : '要求最小接收间隔（毫秒）'}
                  hint={isEnglish ? '200–10000; default 1000.' : '200–10000，默认 1000。'}
                >
                  <TextInput
                    value={editor.minRx}
                    inputMode="numeric"
                    onChange={(event) =>
                      updateEditor({ minRx: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
                <Field
                  label={isEnglish ? 'Detection Time Multiplier' : '检测时间倍数'}
                  hint={isEnglish ? '2–255; default 3.' : '2–255，默认 3。'}
                >
                  <TextInput
                    value={editor.multiplier}
                    inputMode="numeric"
                    onChange={(event) =>
                      updateEditor({ multiplier: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
                <Field
                  label={isEnglish ? 'Hold Time (ms)' : '保持时间（毫秒）'}
                  hint={isEnglish ? '0–120000; default 0.' : '0–120000，默认 0。'}
                >
                  <TextInput
                    value={editor.holdTime}
                    inputMode="numeric"
                    onChange={(event) =>
                      updateEditor({ holdTime: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
              </div>
              <div className="bfdp-multihop">
                <Checkbox
                  checked={editor.multihop}
                  label={isEnglish ? 'Enable Multihop' : '启用多跳（Multihop）'}
                  onChange={(event) => updateEditor({ multihop: event.target.checked })}
                />
                {editor.multihop ? (
                  <Field
                    label={isEnglish ? 'Minimum Rx TTL' : '最小接收 TTL'}
                    hint={isEnglish ? '1–254; default 64.' : '1–254，默认 64。'}
                  >
                    <TextInput
                      value={editor.minTtl}
                      inputMode="numeric"
                      onChange={(event) =>
                        updateEditor({ minTtl: event.target.value.replace(/[^\d]/g, '') })
                      }
                    />
                  </Field>
                ) : null}
              </div>
            </section>

            <div className="bfdp-editor-note">
              {isEnglish
                ? 'Values are validated against the local PAN-OS schema ranges before saving; only the candidate configuration is changed and unknown fields are preserved.'
                : '保存前会按照本地 PAN-OS schema 范围校验；仅修改候选配置，并保留未识别字段。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
