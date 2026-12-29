import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, FileDown, Pencil, Plus, RefreshCw, ScrollText, Search, Trash2, X } from 'lucide-react'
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
import { downloadTextFile } from '../lib/format'
import {
  Button,
  Checkbox,
  DatalistInput,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './LogSettingsPage.css'

type SectionKey = 'system' | 'config' | 'userid' | 'hipmatch' | 'globalprotect' | 'iptag'

interface SectionDef {
  key: SectionKey
  en: string
  zh: string
  quarantine: boolean
  actions: boolean
}

const SECTIONS: SectionDef[] = [
  { key: 'system', en: 'System', zh: '系统', quarantine: false, actions: false },
  { key: 'config', en: 'Configuration', zh: '配置', quarantine: false, actions: false },
  { key: 'userid', en: 'User-ID', zh: '用户 ID', quarantine: false, actions: true },
  { key: 'hipmatch', en: 'HIP Match', zh: 'HIP 匹配', quarantine: true, actions: true },
  { key: 'globalprotect', en: 'GlobalProtect', zh: 'GlobalProtect', quarantine: true, actions: true },
  { key: 'iptag', en: 'IP-Tag', zh: 'IP 标记', quarantine: true, actions: true }
]

const FILTER_OPTIONS = ['All Logs', 'System Logs', 'Threat Logs', 'Traffic Logs', 'Config Logs']

interface LogRow {
  key: string
  name: string
  entry: XmlElement
  description: string
  filter: string
  panorama: boolean
  quarantine: boolean
  snmp: string[]
  email: string[]
  syslog: string[]
  http: string[]
  actions: string[]
}

interface LogEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  filter: string
  panorama: boolean
  quarantine: boolean
  snmp: string[]
  email: string[]
  syslog: string[]
  http: string[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function membersOf(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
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

function setMembers(parent: XmlElement, tag: string, values: string[]): void {
  const previous = childOf(parent, tag)
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const unique = [...new Set(values.map((value) => value.trim()).filter(Boolean))]
  if (unique.length === 0) return
  const node = previous ? cloneElement(previous) : emptyElement(tag)
  node.children = node.children.filter((child) => child.tag !== 'member')
  node.text = ''
  for (const value of unique) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}

function actionNames(entry: XmlElement): string[] {
  return (childOf(entry, 'actions')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((child) => child.attributes.name?.trim() ?? '')
    .filter(Boolean)
}

function readRow(entry: XmlElement): LogRow {
  const name = entry.attributes.name ?? ''
  return {
    key: name,
    name,
    entry,
    description: textOf(entry, 'description'),
    filter: textOf(entry, 'filter'),
    panorama: textOf(entry, 'send-to-panorama') === 'yes',
    quarantine: textOf(entry, 'quarantine') === 'yes',
    snmp: membersOf(entry, 'send-snmptrap'),
    email: membersOf(entry, 'send-email'),
    syslog: membersOf(entry, 'send-syslog'),
    http: membersOf(entry, 'send-http'),
    actions: actionNames(entry)
  }
}

function sectionPath(section: SectionKey): string {
  return `/config/shared/log-settings/${section}/match-list`
}

function sectionSteps(section: SectionKey): PathStep[] {
  return [{ key: 'shared' }, { key: 'log-settings' }, { key: section }, { key: 'match-list' }]
}

function entryPath(section: SectionKey, name: string): string {
  return `${sectionPath(section)}/entry[@name='${name.replace(/'/g, '&apos;')}']`
}

function isNamedEntry(child: XmlElement): child is XmlElement {
  return child.tag === 'entry' && Boolean(child.attributes.name)
}

function TagListInput({
  values,
  placeholder,
  isEnglish,
  ariaLabel,
  onChange
}: {
  values: string[]
  placeholder: string
  isEnglish: boolean
  ariaLabel: string
  onChange: (values: string[]) => void
}): JSX.Element {
  const [draft, setDraft] = useState('')
  const add = (): void => {
    const parts = draft
      .split(/[,;\n]+/)
      .map((value) => value.trim())
      .filter(Boolean)
    if (parts.length === 0) return
    onChange([...new Set([...values, ...parts])])
    setDraft('')
  }
  return (
    <div className="log-settings-tag-input">
      {values.length > 0 ? (
        <div className="log-settings-tag-chips">
          {values.map((value, index) => (
            <span className="log-settings-tag-chip" key={`${value}-${index}`}>
              {value}
              <button
                type="button"
                className="log-settings-tag-remove"
                aria-label={isEnglish ? `Remove ${value}` : `移除 ${value}`}
                onClick={() => onChange(values.filter((_, itemIndex) => itemIndex !== index))}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="log-settings-tag-entry">
        <TextInput
          value={draft}
          placeholder={placeholder}
          aria-label={ariaLabel}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault()
              add()
            }
          }}
        />
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={13} />}
          onClick={add}
          disabled={!draft.trim()}
        >
          {isEnglish ? 'Add' : '添加'}
        </Button>
      </div>
    </div>
  )
}

export function LogSettingsPage(): JSX.Element {
  const { language, offline } = useApp()
  const isEnglish = language === 'en'
  const [reloadKey, setReloadKey] = useState(0)

  return (
    <div className="page log-settings-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device' : '设备'}
        title={isEnglish ? 'Log Settings' : '日志设置'}
        description={
          isEnglish
            ? 'Configure log match lists, forwarding methods and quarantine options for each log type.'
            : '为每种日志类型配置日志匹配列表、转发方法与隔离选项。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} />}
            onClick={() => setReloadKey((value) => value + 1)}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：日志设置编辑已禁用。'}
        </Notice>
      ) : null}

      <div className="log-settings-sections">
        {SECTIONS.map((section) => (
          <LogSettingsSection key={section.key} section={section} reloadKey={reloadKey} />
        ))}
      </div>
    </div>
  )
}

function LogSettingsSection({
  section,
  reloadKey
}: {
  section: SectionDef
  reloadKey: number
}): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<LogEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setVersion((value) => value + 1), [])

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
          window.pa.executeRawApi({ action: 'get', xpath: sectionPath(section.key) })
        ).catch(emptyIfMissing)
        if (cancelled) return
        setEntries(
          (parseConfigResponse(result.raw, sectionSteps(section.key))?.children ?? []).filter(
            isNamedEntry
          )
        )
      } catch (loadError) {
        if (cancelled) return
        if (!isMissingNodeError(loadError)) {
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
  }, [section.key, version, reloadKey])

  const rows = useMemo<LogRow[]>(() => {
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
            row.filter,
            row.snmp.join(' '),
            row.email.join(' '),
            row.syslog.join(' '),
            row.http.join(' '),
            row.actions.join(' '),
            row.panorama ? 'yes' : 'no',
            row.quarantine ? 'yes' : 'no'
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
      filter: '',
      panorama: false,
      quarantine: false,
      snmp: [],
      email: [],
      syslog: [],
      http: [],
      entry: null
    })
    setFormError('')
  }

  const openEdit = (row: LogRow): void => {
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      description: row.description,
      filter: row.filter,
      panorama: row.panorama,
      quarantine: row.quarantine,
      snmp: row.snmp,
      email: row.email,
      syslog: row.syslog,
      http: row.http,
      entry: cloneElement(row.entry)
    })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<LogEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
    if (!name) {
      setFormError(isEnglish ? 'Name is required.' : '名称为必填项。')
      return
    }
    if (
      entries.some(
        (entry) =>
          (entry.attributes.name ?? '') === name &&
          (editor.isNew || name !== editor.originalName)
      )
    ) {
      setFormError(isEnglish ? 'An entry with this name already exists.' : '已存在同名条目。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const original = editor.isNew
        ? null
        : entries.find((entry) => (entry.attributes.name ?? '') === editor.originalName) ?? null
      const entry = original ? cloneElement(original) : emptyElement('entry', { name })
      entry.attributes = { ...entry.attributes, name }
      setChildText(entry, 'description', editor.description)
      setChildText(entry, 'filter', editor.filter || 'All Logs')
      setChildYesNo(entry, 'send-to-panorama', editor.panorama)
      setMembers(entry, 'send-snmptrap', editor.snmp)
      setMembers(entry, 'send-email', editor.email)
      setMembers(entry, 'send-syslog', editor.syslog)
      setMembers(entry, 'send-http', editor.http)
      if (section.quarantine) setChildYesNo(entry, 'quarantine', editor.quarantine)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: sectionPath(section.key), element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: entryPath(section.key, editor.originalName),
                element: serializeElement(entry)
              }
        )
      )
      setEditor(null)
      notify(
        isEnglish
          ? 'Log settings saved to candidate configuration.'
          : '日志设置已保存到候选配置（尚未提交）。',
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(messageOf(saveError))
    } finally {
      setSaving(false)
    }
  }

  const cloneSelected = async (): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const row = selectedRows[0]
    try {
      const name = uniqueCopyName(
        row.name,
        entries.map((entry) => entry.attributes.name ?? ''),
        63
      )
      const copy = cloneElement(row.entry)
      copy.attributes = { ...copy.attributes, name }
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: sectionPath(section.key),
          element: serializeElement(copy)
        })
      )
      setSelectedKeys([])
      notify(isEnglish ? `Cloned as “${name}”.` : `已克隆为“${name}”。`, 'success')
      reload()
    } catch (cloneError) {
      notify(messageOf(cloneError), 'error')
    }
  }

  const deleteRows = async (targets: LogRow[]): Promise<void> => {
    if (offline || targets.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Log Setting' : '删除日志设置',
      message:
        targets.length === 1
          ? isEnglish
            ? `Delete log setting “${targets[0].name}”?`
            : `确定删除日志设置“${targets[0].name}”吗？`
          : isEnglish
            ? `Delete ${targets.length} selected log setting(s)?`
            : `确定删除选中的 ${targets.length} 条日志设置吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const row of targets) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: entryPath(section.key, row.name)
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
    const columns = [
      'Name',
      'Description',
      'Filter',
      'Panorama',
      'SNMP Trap',
      'Email',
      'Syslog',
      'HTTP'
    ]
    const header = [
      ...columns,
      ...(section.quarantine ? ['Quarantine'] : []),
      ...(section.actions ? ['Built-in Actions'] : [])
    ]
    const lines = rows.map((row) =>
      [
        row.name,
        row.description,
        row.filter,
        row.panorama ? 'yes' : 'no',
        row.snmp.join('; '),
        row.email.join('; '),
        row.syslog.join('; '),
        row.http.join('; '),
        ...(section.quarantine ? [row.quarantine ? 'yes' : 'no'] : []),
        ...(section.actions ? [row.actions.join('; ')] : [])
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    downloadTextFile(
      `log-settings-${section.key}.csv`,
      [header.join(','), ...lines].join('\r\n'),
      'text/csv;charset=utf-8'
    )
  }

  const sectionLabel = isEnglish ? section.en : section.zh
  const loadingState = loading && entries.length === 0 && !error

  return (
    <section className="panel log-settings-section">
      <div className="panel-toolbar">
        <div className="log-settings-heading">
          <h2>{sectionLabel}</h2>
          <p>
            {isEnglish
              ? `Match lists for ${sectionLabel.toLowerCase()} logs.`
              : `${section.zh}日志的匹配列表。`}
          </p>
        </div>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={isEnglish ? `Search ${sectionLabel}...` : `搜索${section.zh}...`}
        />
        <div className="toolbar-meta">
          <span>{isEnglish ? `${rows.length} entry(ies)` : `共 ${rows.length} 条`}</span>
          <Button
            size="sm"
            variant="ghost"
            icon={<FileDown size={14} />}
            onClick={exportCsv}
          >
            PDF/CSV
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon={<Plus size={15} />}
            onClick={openCreate}
            disabled={offline || loading}
          >
            {isEnglish ? 'Add' : '添加'}
          </Button>
        </div>
      </div>

      {error ? (
        <div className="log-settings-notice">
          <Notice tone="danger">
            <span>
              {isEnglish ? 'Failed to load: ' : '读取失败：'}
              {error}
            </span>
            <button type="button" className="text-link" onClick={reload}>
              {isEnglish ? 'Retry' : '重试'}
            </button>
          </Notice>
        </div>
      ) : null}

      {loadingState ? (
        <SkeletonRows rows={3} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={query ? <Search size={24} /> : <ScrollText size={24} />}
          title={
            query
              ? isEnglish
                ? 'No matching log settings'
                : '没有匹配的日志设置'
              : isEnglish
                ? 'No log settings'
                : '尚无日志设置'
          }
          description={
            query
              ? isEnglish
                ? 'Try a different search.'
                : '请尝试调整搜索关键词。'
              : isEnglish
                ? 'Add a match list entry to forward logs of this type.'
                : '添加匹配列表条目以转发此类日志。'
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
          <div className="log-settings-selection-bar">
            <span>{isEnglish ? `${selectedRows.length} selected` : `已选择 ${selectedRows.length} 项`}</span>
            <div className="log-settings-selection-actions">
              <Button
                size="sm"
                variant="secondary"
                icon={<Copy size={14} />}
                onClick={() => void cloneSelected()}
                disabled={offline || selectedRows.length !== 1}
              >
                {isEnglish ? 'Clone' : '克隆'}
              </Button>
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
          </div>
          <div className="table-wrap">
            <table
              className="data-table log-settings-table"
              style={{ minWidth: section.quarantine || section.actions ? 1380 : 1180 }}
            >
              <thead>
                <tr>
                  <th style={{ width: 42 }}>
                    <Checkbox
                      checked={allFilteredSelected}
                      onChange={(event) => setAllSelected(event.target.checked)}
                      disabled={offline || loading}
                      aria-label={
                        isEnglish
                          ? `Select all ${sectionLabel} log settings`
                          : `全选${section.zh}日志设置`
                      }
                    />
                  </th>
                  <th style={{ width: '12%' }}>{isEnglish ? 'Name' : '名称'}</th>
                  <th style={{ width: '15%' }}>{isEnglish ? 'Description' : '描述'}</th>
                  <th style={{ width: '10%' }}>{isEnglish ? 'Filter' : '过滤器'}</th>
                  <th style={{ width: '7%' }}>Panorama</th>
                  <th style={{ width: '9%' }}>{isEnglish ? 'SNMP Trap' : 'SNMP 陷阱'}</th>
                  <th style={{ width: '9%' }}>{isEnglish ? 'Email' : '电子邮件'}</th>
                  <th style={{ width: '9%' }}>Syslog</th>
                  <th style={{ width: '9%' }}>HTTP</th>
                  {section.quarantine ? (
                    <th style={{ width: '8%' }}>{isEnglish ? 'Quarantine' : '隔离'}</th>
                  ) : null}
                  {section.actions ? (
                    <th style={{ width: '13%' }}>
                      {isEnglish ? 'Built-in Actions' : '内置操作'}
                    </th>
                  ) : null}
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
                    <td>{row.description || '—'}</td>
                    <td>{row.filter || '—'}</td>
                    <td>
                      <Checkbox
                        checked={row.panorama}
                        readOnly
                        disabled
                        aria-label="Panorama"
                      />
                    </td>
                    <td>{row.snmp.join(', ') || '—'}</td>
                    <td>{row.email.join(', ') || '—'}</td>
                    <td>{row.syslog.join(', ') || '—'}</td>
                    <td>{row.http.join(', ') || '—'}</td>
                    {section.quarantine ? (
                      <td>
                        <Checkbox
                          checked={row.quarantine}
                          readOnly
                          disabled
                          aria-label={isEnglish ? 'Quarantine' : '隔离'}
                        />
                      </td>
                    ) : null}
                    {section.actions ? (
                      <td>{row.actions.join(', ') || '—'}</td>
                    ) : null}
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

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? `Add ${sectionLabel} Log Setting`
                : `添加${section.zh}日志设置`
              : isEnglish
                ? `Edit Log Setting “${editor.name}”`
                : `编辑日志设置“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={780}
        onClose={closeEditor}
        footer={
          editor ? (
            <div className="log-settings-footer">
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
                {isEnglish ? 'Save Log Setting' : '保存日志设置'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="log-settings-editor">
            <section className="log-settings-editor-section">
              <h3>{isEnglish ? 'Log Setting' : '日志设置'}</h3>
              <div className="form-grid-2">
                <Field
                  label={isEnglish ? 'Name' : '名称'}
                  required
                  hint={isEnglish ? 'Up to 31 characters.' : '最多 31 个字符。'}
                >
                  <TextInput
                    value={editor.name}
                    disabled={!editor.isNew}
                    maxLength={31}
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Name' : '名称'}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Description' : '描述'}>
                  <TextInput
                    value={editor.description}
                    maxLength={1023}
                    spellCheck={false}
                    aria-label={isEnglish ? 'Description' : '描述'}
                    onChange={(event) => updateEditor({ description: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Filter' : '过滤器'}>
                  <DatalistInput
                    value={editor.filter}
                    options={FILTER_OPTIONS}
                    placeholder="All Logs"
                    spellCheck={false}
                    aria-label={isEnglish ? 'Filter' : '过滤器'}
                    onChange={(event) => updateEditor({ filter: event.target.value })}
                  />
                </Field>
                <Field
                  label="Panorama"
                  hint={
                    isEnglish
                      ? 'Send matching logs to Panorama.'
                      : '将匹配的日志发送到 Panorama。'
                  }
                >
                  <Checkbox
                    checked={editor.panorama}
                    label={isEnglish ? 'Send to Panorama' : '发送到 Panorama'}
                    onChange={(event) => updateEditor({ panorama: event.target.checked })}
                  />
                </Field>
                {section.quarantine ? (
                  <Field
                    label={isEnglish ? 'Quarantine' : '隔离'}
                    hint={
                      isEnglish
                        ? 'Quarantine matching sources.'
                        : '隔离匹配的来源。'
                    }
                  >
                    <Checkbox
                      checked={editor.quarantine}
                      label={isEnglish ? 'Quarantine' : '隔离'}
                      onChange={(event) => updateEditor({ quarantine: event.target.checked })}
                    />
                  </Field>
                ) : null}
              </div>
            </section>

            <section className="log-settings-editor-section">
              <h3>{isEnglish ? 'Forward Method' : '转发方法'}</h3>
              <div className="form-grid-2">
                <Field label={isEnglish ? 'SNMP Trap' : 'SNMP 陷阱'}>
                  <TagListInput
                    values={editor.snmp}
                    placeholder={isEnglish ? 'SNMP trap profile names' : 'SNMP 陷阱配置文件名称'}
                    isEnglish={isEnglish}
                    ariaLabel={isEnglish ? 'SNMP Trap' : 'SNMP 陷阱'}
                    onChange={(value) => updateEditor({ snmp: value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Email' : '电子邮件'}>
                  <TagListInput
                    values={editor.email}
                    placeholder={isEnglish ? 'Email profile names' : '邮件配置文件名称'}
                    isEnglish={isEnglish}
                    ariaLabel={isEnglish ? 'Email' : '电子邮件'}
                    onChange={(value) => updateEditor({ email: value })}
                  />
                </Field>
                <Field label="Syslog">
                  <TagListInput
                    values={editor.syslog}
                    placeholder={isEnglish ? 'Syslog profile names' : 'Syslog 配置文件名称'}
                    isEnglish={isEnglish}
                    ariaLabel="Syslog"
                    onChange={(value) => updateEditor({ syslog: value })}
                  />
                </Field>
                <Field label="HTTP">
                  <TagListInput
                    values={editor.http}
                    placeholder={isEnglish ? 'HTTP profile names' : 'HTTP 配置文件名称'}
                    isEnglish={isEnglish}
                    ariaLabel="HTTP"
                    onChange={(value) => updateEditor({ http: value })}
                  />
                </Field>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </section>
  )
}
