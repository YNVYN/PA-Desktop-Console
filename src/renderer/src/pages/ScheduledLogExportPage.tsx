import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileDown, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
import { downloadTextFile } from '../lib/format'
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
  TextInput
} from '../components/ui'
import './ScheduledLogExportPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/system/log-export-schedule`
const STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'deviceconfig' },
  { key: 'system' },
  { key: 'log-export-schedule' }
]
const LOG_TYPES = [
  'traffic',
  'threat',
  'gtp',
  'sctp',
  'tunnel',
  'userid',
  'iptag',
  'auth',
  'url',
  'data',
  'hipmatch',
  'wildfire',
  'decryption',
  'globalprotect'
]

interface ScheduledExportRow {
  key: string
  name: string
  entry: XmlElement
  description: string
  enable: boolean
  logType: string
  protocol: string
  startTime: string
}

interface ScheduledExportEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  enable: boolean
  logType: string
  startTime: string
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function boolOf(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const value = childOf(parent, tag)?.text?.trim().toLowerCase()
  if (!value) return fallback
  return value === 'yes' || value === 'true'
}

function setChildText(parent: XmlElement, tag: string, value: string): void {
  const previous = childOf(parent, tag)
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const child = previous ? cloneElement(previous) : emptyElement(tag)
  child.text = trimmed
  parent.children.push(child)
}

function setChildYesNo(parent: XmlElement, tag: string, value: boolean): void {
  const previous = childOf(parent, tag)
  const child = previous ? cloneElement(previous) : emptyElement(tag)
  child.text = value ? 'yes' : 'no'
  parent.children = parent.children.filter((item) => item.tag !== tag)
  parent.children.push(child)
}

function readRow(entry: XmlElement): ScheduledExportRow {
  const name = entry.attributes.name ?? ''
  const protocol = childOf(entry, 'protocol')?.children[0]?.tag?.toUpperCase() ?? ''
  return {
    key: name,
    name,
    entry,
    description: textOf(entry, 'description'),
    enable: boolOf(entry, 'enable', true),
    logType: textOf(entry, 'log-type') || 'traffic',
    protocol: protocol || '—',
    startTime: textOf(entry, 'start-time') || '00:00'
  }
}

function applyEntry(editor: ScheduledExportEditor): XmlElement {
  const name = editor.name.trim()
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  setChildText(entry, 'description', editor.description)
  setChildYesNo(entry, 'enable', editor.enable)
  setChildText(entry, 'log-type', editor.logType)
  setChildText(entry, 'start-time', editor.startTime)
  return entry
}

function validate(editor: ScheduledExportEditor, isEnglish: boolean, allNames: string[]): string {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Name is required.' : '名称为必填项。'
  if (name.length > 63) return isEnglish ? 'Name must be at most 63 characters.' : '名称最多 63 个字符。'
  if (allNames.some((existing) => existing === name && (editor.isNew || name !== editor.originalName))) {
    return isEnglish ? `An entry named “${name}” already exists.` : `已存在名为“${name}”的条目。`
  }
  if (editor.description.length > 255) {
    return isEnglish ? 'Description must be at most 255 characters.' : '描述最多 255 个字符。'
  }
  if (editor.startTime.length > 5) {
    return isEnglish ? 'Start Time must be at most 5 characters.' : '开始时间最多 5 个字符。'
  }
  return ''
}

function isNamedEntry(child: XmlElement): child is XmlElement {
  return child.tag === 'entry' && Boolean(child.attributes.name)
}

export function ScheduledLogExportPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ScheduledExportEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const emptyIfMissing = (failure: unknown): { raw: string } => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: BASE })
        ).catch(emptyIfMissing)
        if (cancelled) return
        setEntries(
          (parseConfigResponse(result.raw, STEPS)?.children ?? []).filter(isNamedEntry)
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
  }, [reloadKey])

  const rows = useMemo<ScheduledExportRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) =>
        (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
      )
      .map(readRow)
      .filter(
        (row) =>
          !needle ||
          [
            row.name,
            row.description,
            row.enable ? 'yes' : 'no',
            row.logType,
            row.protocol,
            row.startTime
          ]
            .join(' ')
            .toLowerCase()
            .includes(needle)
      )
  }, [entries, query])

  const selectedRows = useMemo(
    () => rows.filter((row) => selectedKeys.includes(row.key)),
    [rows, selectedKeys]
  )
  const allFilteredSelected = rows.length > 0 && rows.every((row) => selectedKeys.includes(row.key))

  const setAllSelected = (checked: boolean): void => {
    const visible = rows.map((row) => row.key)
    setSelectedKeys((current) =>
      checked ? [...new Set([...current, ...visible])] : current.filter((key) => !visible.includes(key))
    )
  }

  const setRowSelected = (key: string, checked: boolean): void => {
    setSelectedKeys((current) =>
      checked ? [...new Set([...current, key])] : current.filter((item) => item !== key)
    )
  }

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      enable: true,
      logType: 'traffic',
      startTime: '00:00',
      entry: null
    })
    setFormError('')
  }

  const openEdit = (row: ScheduledExportRow): void => {
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      description: row.description,
      enable: row.enable,
      logType: row.logType,
      startTime: row.startTime,
      entry: cloneElement(row.entry)
    })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<ScheduledExportEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validationError = validate(
      editor,
      isEnglish,
      entries.map((entry) => entry.attributes.name ?? '')
    )
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEntry(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        isEnglish
          ? 'Configuration saved to the candidate configuration.'
          : '配置已保存到候选配置（尚未提交）。',
        'success'
      )
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(messageOf(saveError))
    } finally {
      setSaving(false)
    }
  }

  const deleteRows = async (targets: ScheduledExportRow[]): Promise<void> => {
    if (offline || targets.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Scheduled Log Export' : '删除已计划的日志导出',
      message:
        targets.length === 1
          ? isEnglish
            ? `Delete scheduled log export profile “${targets[0].name}”?`
            : `确定删除已计划的日志导出配置文件“${targets[0].name}”吗？`
          : isEnglish
            ? `Delete ${targets.length} selected scheduled log export profiles?`
            : `确定删除选中的 ${targets.length} 个已计划的日志导出配置文件吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const row of targets) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${BASE}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
          })
        )
      }
      setSelectedKeys([])
      notify(
        isEnglish ? 'Deleted from candidate configuration.' : '已从候选配置删除。',
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(messageOf(deleteError), 'error')
    }
  }

  const exportCsv = (): void => {
    const header = [
      isEnglish ? 'Name' : '名称',
      isEnglish ? 'Enable' : '启用',
      isEnglish ? 'Log Type' : '日志类型',
      isEnglish ? 'Protocol' : '协议',
      isEnglish ? 'Start Time (Daily)' : '开始时间（每日）'
    ]
    const lines = rows.map((row) =>
      [row.name, row.enable ? 'yes' : 'no', row.logType, row.protocol, row.startTime]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    downloadTextFile(
      'scheduled-log-export.csv',
      [header.join(','), ...lines].join('\r\n'),
      'text/csv;charset=utf-8'
    )
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page scheduled-log-export-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device' : '设备'}
        title={isEnglish ? 'Scheduled Log Export' : '已计划的日志导出'}
        description={
          isEnglish
            ? 'Configure scheduled log export profiles for traffic, threat and other log types.'
            : '为流量、威胁及其他日志类型配置已计划的日志导出配置文件。'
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
          {isEnglish
            ? 'Offline: editing is disabled.'
            : '当前离线：已计划的日志导出编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish
              ? 'Failed to load scheduled log export profiles: '
              : '已计划的日志导出配置文件读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search scheduled log export profiles...'
                : '搜索已计划的日志导出配置文件...'
            }
          />
          <div className="toolbar-meta">
            <span>{isEnglish ? `${rows.length} profile(s)` : `共 ${rows.length} 条`}</span>
            <Button size="sm" variant="ghost" icon={<FileDown size={14} />} onClick={exportCsv}>
              PDF/CSV
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Plus size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching scheduled log export profiles'
                  : '没有匹配的已计划的日志导出配置文件'
                : isEnglish
                  ? 'No scheduled log export profiles'
                  : '尚无已计划的日志导出配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add a profile to export selected log types on a daily schedule.'
                  : '添加配置文件以按日计划导出所选日志类型。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={offline || loading}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="scheduled-export-selection-bar">
              <span>
                {isEnglish ? `${selectedRows.length} selected` : `已选择 ${selectedRows.length} 项`}
              </span>
              <Button
                size="sm"
                variant="danger"
                icon={<Trash2 size={14} />}
                onClick={() => void deleteRows(selectedRows)}
                disabled={offline || selectedRows.length === 0}
              >
                {isEnglish ? 'Delete' : '删除'}
              </Button>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 42 }}>
                      <Checkbox
                        checked={allFilteredSelected}
                        onChange={(event) => setAllSelected(event.target.checked)}
                        disabled={offline || loading}
                        aria-label={
                          isEnglish
                            ? 'Select all scheduled log export profiles'
                            : '全选已计划的日志导出配置文件'
                        }
                      />
                    </th>
                    <th style={{ width: '24%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '10%' }}>{isEnglish ? 'Enable' : '启用'}</th>
                    <th style={{ width: '16%' }}>{isEnglish ? 'Log Type' : '日志类型'}</th>
                    <th style={{ width: '14%' }}>{isEnglish ? 'Protocol' : '协议'}</th>
                    <th style={{ width: '18%' }}>
                      {isEnglish ? 'Start Time (Daily)' : '开始时间（每日）'}
                    </th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <Checkbox
                          checked={selectedKeys.includes(row.key)}
                          onChange={(event) => setRowSelected(row.key, event.target.checked)}
                          disabled={offline || loading}
                          aria-label={isEnglish ? `Select ${row.name}` : `选择 ${row.name}`}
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
                      <td>
                        <Checkbox
                          checked={row.enable}
                          readOnly
                          disabled
                          aria-label={isEnglish ? 'Enabled' : '已启用'}
                        />
                      </td>
                      <td>{row.logType}</td>
                      <td>{row.protocol}</td>
                      <td>{row.startTime}</td>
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
                            onClick={() => void deleteRows([row])}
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
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add Scheduled Log Export'
                : '添加已计划的日志导出'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑已计划的日志导出“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={620}
        onClose={closeEditor}
        footer={
          editor ? (
            <div className="scheduled-export-footer">
              <Button variant="secondary" onClick={closeEditor} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save Scheduled Log Export' : '保存已计划的日志导出'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="scheduled-export-editor">
            <Notice tone="info">
              {isEnglish
                ? 'SCP/FTP protocol server settings are preserved when editing, but are not editable from this list detail yet. Use the original Web UI to configure them.'
                : '编辑时会保留现有的 SCP/FTP 协议服务器设置，但当前列表详情尚不支持编辑这些设置；如需配置，请使用原版 Web UI。'}
            </Notice>
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              hint={isEnglish ? 'Up to 63 characters.' : '最多 63 个字符。'}
            >
              <TextInput
                value={editor.name}
                disabled={!editor.isNew}
                maxLength={63}
                spellCheck={false}
                autoComplete="off"
                aria-label={isEnglish ? 'Name' : '名称'}
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Description' : '描述'}>
              <TextInput
                value={editor.description}
                maxLength={255}
                spellCheck={false}
                aria-label={isEnglish ? 'Description' : '描述'}
                onChange={(event) => updateEditor({ description: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Enable' : '启用'}>
              <Checkbox
                checked={editor.enable}
                label={isEnglish ? 'Enable' : '启用'}
                onChange={(event) => updateEditor({ enable: event.target.checked })}
              />
            </Field>
            <Field label={isEnglish ? 'Log Type' : '日志类型'}>
              <SelectInput
                value={editor.logType}
                aria-label={isEnglish ? 'Log Type' : '日志类型'}
                onChange={(event) => updateEditor({ logType: event.target.value })}
              >
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {LOG_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
                {editor.logType && !LOG_TYPES.includes(editor.logType) ? (
                  <option value={editor.logType}>{editor.logType}</option>
                ) : null}
              </SelectInput>
            </Field>
            <Field
              label={isEnglish ? 'Start Time (Daily)' : '开始时间（每日）'}
              hint={
                isEnglish ? '24-hour time, 00:00 - 23:59.' : '24 小时制，00:00 - 23:59。'
              }
            >
              <TextInput
                value={editor.startTime}
                maxLength={5}
                placeholder="00:00"
                spellCheck={false}
                aria-label={isEnglish ? 'Start Time (Daily)' : '开始时间（每日）'}
                onChange={(event) => updateEditor({ startTime: event.target.value })}
              />
            </Field>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
