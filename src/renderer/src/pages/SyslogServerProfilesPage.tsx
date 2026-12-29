import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  Logs,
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
  TextInput
} from '../components/ui'
import './ServerProfilesPages.css'

type SyslogTab = 'servers' | 'format'

interface SyslogServer {
  entry: XmlElement | null
  name: string
  server: string
  transport: string
  port: string
  format: string
  facility: string
}

interface SyslogRow extends SyslogServer {
  profileName: string
  location: string
  key: string
}

interface SyslogEditor {
  isNew: boolean
  originalName: string
  name: string
  servers: SyslogServer[]
  formats: Record<string, string>
  escapedCharacters: string
  escapeCharacter: string
  entry: XmlElement | null
}

const FORMAT_FIELDS: Array<{ key: string; label: string; labelZh: string }> = [
  { key: 'config', label: 'Config', labelZh: '配置' },
  { key: 'system', label: 'System', labelZh: '系统' },
  { key: 'threat', label: 'Threat', labelZh: '威胁' },
  { key: 'traffic', label: 'Traffic', labelZh: '流量' },
  { key: 'url', label: 'URL', labelZh: 'URL' },
  { key: 'data', label: 'Data', labelZh: '数据' },
  { key: 'wildfire', label: 'WildFire', labelZh: 'WildFire' },
  { key: 'tunnel', label: 'Tunnel', labelZh: '隧道' },
  { key: 'auth', label: 'Authentication', labelZh: '认证' },
  { key: 'userid', label: 'User-ID', labelZh: 'User-ID' },
  { key: 'hip-match', label: 'HIP Match', labelZh: 'HIP 匹配' },
  { key: 'globalprotect', label: 'GlobalProtect', labelZh: 'GlobalProtect' },
  { key: 'iptag', label: 'Iptag', labelZh: 'Iptag' },
  { key: 'decryption', label: 'Decryption', labelZh: '解密' }
]
const FACILITIES = [
  'LOG_USER',
  'LOG_LOCAL0',
  'LOG_LOCAL1',
  'LOG_LOCAL2',
  'LOG_LOCAL3',
  'LOG_LOCAL4',
  'LOG_LOCAL5',
  'LOG_LOCAL6',
  'LOG_LOCAL7'
]
const TRANSPORTS = ['UDP', 'TCP', 'SSL']
const FORMATS = ['BSD', 'IETF']

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function withCurrent(options: readonly string[], current: string): string[] {
  return current && !options.includes(current) ? [...options, current] : [...options]
}

function emptyServer(): SyslogServer {
  return {
    entry: null,
    name: '',
    server: '',
    transport: 'UDP',
    port: '514',
    format: 'BSD',
    facility: 'LOG_USER'
  }
}

function readServer(entry: XmlElement): SyslogServer {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    server: readText(entry, 'server'),
    transport: readText(entry, 'transport', 'UDP'),
    port: readText(entry, 'port', '514'),
    format: readText(entry, 'format', 'BSD'),
    facility: readText(entry, 'facility', 'LOG_USER')
  }
}

function toEditor(entry: XmlElement): SyslogEditor {
  const servers = (childOf(entry, 'server')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map(readServer)
  const formatNode = childOf(entry, 'format')
  const formats: Record<string, string> = {}
  for (const field of FORMAT_FIELDS) {
    const value = readText(formatNode, field.key)
    if (value) formats[field.key] = value
  }
  const escaping = childOf(formatNode, 'escaping')
  return {
    isNew: false,
    originalName: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    servers,
    formats,
    escapedCharacters: readText(escaping, 'escaped-characters'),
    escapeCharacter: readText(escaping, 'escape-character'),
    entry: cloneElement(entry)
  }
}

function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  entry.children.push(node)
}

function applyProfile(editor: SyslogEditor): XmlElement {
  // Start from the existing (or cloned) entry so unknown children and attributes survive.
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['server', 'format'].includes(child.tag))
  if (editor.servers.length > 0) {
    const oldServerNode = childOf(editor.entry, 'server')
    const serverNode = oldServerNode ? cloneElement(oldServerNode) : emptyElement('server')
    serverNode.children = []
    for (const item of editor.servers) {
      const serverEntry = item.entry
        ? cloneElement(item.entry)
        : emptyElement('entry', { name: item.name.trim() })
      serverEntry.attributes.name = item.name.trim()
      setLeaf(serverEntry, 'server', item.server.trim())
      setLeaf(serverEntry, 'transport', item.transport)
      setLeaf(serverEntry, 'port', item.port.trim())
      setLeaf(serverEntry, 'format', item.format)
      setLeaf(serverEntry, 'facility', item.facility)
      serverNode.children.push(serverEntry)
    }
    entry.children.push(serverNode)
  }
  const oldFormat = childOf(editor.entry, 'format')
  const format = oldFormat ? cloneElement(oldFormat) : emptyElement('format')
  format.children = format.children.filter(
    (child) => ![...FORMAT_FIELDS.map((field) => field.key), 'escaping'].includes(child.tag)
  )
  for (const field of FORMAT_FIELDS) {
    const value = editor.formats[field.key]?.trim()
    if (value) {
      const node = emptyElement(field.key)
      node.text = value
      format.children.push(node)
    }
  }
  if (editor.escapedCharacters || editor.escapeCharacter) {
    const oldEscaping = childOf(oldFormat, 'escaping')
    const escaping = oldEscaping ? cloneElement(oldEscaping) : emptyElement('escaping')
    setLeaf(escaping, 'escaped-characters', editor.escapedCharacters)
    setLeaf(escaping, 'escape-character', editor.escapeCharacter)
    format.children.push(escaping)
  }
  // Keep any other format children that may exist on working configs (for example GTP/SCTP).
  if (format.children.length > 0) entry.children.push(format)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,31}$/.test(value)
}

function validServer(value: string): boolean {
  return /^[A-Za-z0-9:._-]+$/.test(value) && value.length <= 63
}

function validPort(value: string): boolean {
  return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535
}

export function SyslogServerProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<SyslogEditor | null>(null)
  const [editorTab, setEditorTab] = useState<SyslogTab>('servers')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/log-settings/syslog'
  const steps: PathStep[] = useMemo(
    () => [{ key: 'shared' }, { key: 'log-settings' }, { key: 'syslog' }],
    []
  )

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
  }, [base, reloadKey, steps])

  const allRows = useMemo<SyslogRow[]>(() => {
    const out: SyslogRow[] = []
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    for (const entry of sorted) {
      const profileName = entry.attributes.name ?? ''
      const servers = (childOf(entry, 'server')?.children ?? [])
        .filter((child) => child.tag === 'entry')
        .map(readServer)
      if (servers.length === 0) {
        out.push({ ...emptyServer(), profileName, location: 'shared', key: `${profileName}:__none__` })
      } else {
        servers.forEach((server, index) => {
          out.push({
            ...server,
            profileName,
            location: 'shared',
            key: `${profileName}:${index}:${server.name}`
          })
        })
      }
    }
    return out
  }, [entries])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return allRows
    return allRows.filter((row) =>
      [row.profileName, row.location, row.name, row.server, row.transport, row.port, row.format, row.facility]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [allRows, query])

  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      servers: [],
      formats: {},
      escapedCharacters: '',
      escapeCharacter: '',
      entry: null
    })
    setEditorTab('servers')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: SyslogRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    setEditor(
      entry
        ? toEditor(entry)
        : {
            isNew: false,
            originalName: row.profileName,
            name: row.profileName,
            servers: [],
            formats: {},
            escapedCharacters: '',
            escapeCharacter: '',
            entry: null
          }
    )
    setEditorTab('servers')
    setFormError('')
    setDirty(false)
  }

  const cloneProfile = (row: SyslogRow): void => {
    if (offline) return
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    if (!entry) return
    const name = uniqueCopyName(
      row.profileName,
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      31
    )
    setEditor({ ...toEditor(entry), isNew: true, originalName: '', name, entry: cloneElement(entry) })
    setEditorTab('servers')
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<SyslogEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateFormats = (key: string, value: string): void => {
    setEditor((current) => {
      if (!current) return current
      const formats = { ...current.formats }
      if (value) formats[key] = value
      else delete formats[key]
      return { ...current, formats }
    })
    setDirty(true)
    setFormError('')
  }

  const updateServer = (index: number, patch: Partial<SyslogServer>): void => {
    setEditor((current) =>
      current
        ? {
            ...current,
            servers: current.servers.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
          }
        : current
    )
    setDirty(true)
    setFormError('')
  }

  const addServer = (): void => {
    setEditor((current) =>
      current ? { ...current, servers: [...current.servers, emptyServer()] } : current
    )
    setDirty(true)
    setFormError('')
  }

  const removeServer = (index: number): void => {
    setEditor((current) =>
      current ? { ...current, servers: current.servers.filter((_, idx) => idx !== index) } : current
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
          ? 'Changes to this syslog server profile will be lost on close.'
          : '当前 Syslog 服务器配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a syslog server profile name.' : '请输入 Syslog 服务器配置文件名称。')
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
    if (
      editor.isNew &&
      entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())
    ) {
      setFormError(
        isEnglish
          ? 'A syslog server profile with this name already exists.'
          : '已存在同名 Syslog 服务器配置文件。'
      )
      return
    }
    for (const [index, server] of editor.servers.entries()) {
      if (!server.name.trim() || !/^[A-Za-z0-9._-]{1,31}$/.test(server.name.trim())) {
        setFormError(
          isEnglish
            ? `Server row ${index + 1}: name is required (up to 31 safe characters).`
            : `第 ${index + 1} 个服务器：名称必填（最多 31 个安全字符）。`
        )
        return
      }
      if (!validServer(server.server.trim())) {
        setFormError(
          isEnglish
            ? `Server row ${index + 1}: enter a valid IP address or FQDN.`
            : `第 ${index + 1} 个服务器：请输入有效 IP 或 FQDN。`
        )
        return
      }
      if (!validPort(server.port.trim())) {
        setFormError(
          isEnglish
            ? `Server row ${index + 1}: port must be 1–65535.`
            : `第 ${index + 1} 个服务器：端口必须为 1–65535。`
        )
        return
      }
    }
    if (
      new Set(editor.servers.map((server) => server.name.trim().toLowerCase())).size !==
      editor.servers.length
    ) {
      setFormError(isEnglish ? 'Server names must be unique.' : '服务器名称必须唯一。')
      return
    }
    if (editor.escapeCharacter.length > 1) {
      setFormError(
        isEnglish ? 'Escape character must be one character.' : '转义字符只能是一个字符。'
      )
      return
    }
    for (const field of FORMAT_FIELDS) {
      if ((editor.formats[field.key] ?? '').length > 4096) {
        setFormError(
          isEnglish
            ? `The ${field.label} custom format can be up to 4096 characters.`
            : `${field.labelZh}自定义格式最多 4096 个字符。`
        )
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyProfile({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: base, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Syslog server profile “${name}” created (not yet committed).`
            : `已创建 Syslog 服务器配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `Syslog server profile “${name}” saved (not yet committed).`
            : `已保存 Syslog 服务器配置文件“${name}”（尚未提交）。`,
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

  const removeProfile = async (profileName: string): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Syslog Server Profile' : '删除 Syslog 服务器配置文件',
      message: isEnglish
        ? `Delete syslog server profile “${profileName}”?`
        : `确定删除 Syslog 服务器配置文件“${profileName}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? [
            'Deletion is written to the candidate configuration and takes effect after commit.',
            'Deleting a server profile referenced by a log forwarding profile can break that profile.'
          ]
        : [
            '删除会写入候选配置，提交后生效。',
            '删除被日志转发配置文件引用的服务器配置文件可能导致该转发失效。'
          ],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${base}/entry[@name='${profileName.replace(/'/g, '&apos;')}']`
        })
      )
      notify(
        isEnglish
          ? `Syslog server profile “${profileName}” deleted (not yet committed).`
          : `已删除 Syslog 服务器配置文件“${profileName}”（尚未提交）。`,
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
      'Location',
      'Server Name',
      'Syslog Server',
      'Transport',
      'Port',
      'Format',
      'Facility'
    ]
    const lines = filteredRows.map((row) =>
      [
        row.profileName,
        row.location,
        row.name,
        row.server,
        row.transport,
        row.port,
        row.format,
        row.facility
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
    anchor.download = 'syslog-server-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && entries.length === 0 && !error
  const canSave = Boolean(editor) && !saving && !offline && Boolean(editor?.name.trim())

  return (
    <div className="page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Server Profiles > Syslog' : '设备 > 服务器配置文件 > Syslog'}
        title={isEnglish ? 'Syslog Server Profiles' : 'Syslog 服务器配置文件'}
        description={
          isEnglish
            ? 'Configure external syslog servers, transports, facilities and custom log formats.'
            : '配置外部 Syslog 服务器、传输方式、设施及自定义日志格式。'
        }
        actions={<Badge tone="blue">Web UI</Badge>}
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish
            ? 'Offline: editing is disabled.'
            : '当前离线：Syslog 服务器配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load syslog server profiles: ' : 'Syslog 服务器配置文件读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link sp-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search syslog server profiles...' : '搜索 Syslog 服务器配置文件...'}
          />
          <div className="toolbar-meta sp-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 行`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${total} row(s)` : `共 ${total} 行`}</span>
            )}
            <Button
              variant="secondary"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={filteredRows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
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
              icon={<Plus size={15} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add Profile' : '新建配置文件'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={4} />
        ) : filteredRows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Logs size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching server profiles'
                  : '没有匹配的服务器配置文件'
                : isEnglish
                  ? 'No syslog server profiles yet'
                  : '还没有 Syslog 服务器配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile and add one or more syslog servers.'
                  : '新建配置文件并添加一个或多个 Syslog 服务器。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add Profile' : '新建配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table" style={{ minWidth: 1040 }}>
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Server Name' : '服务器名称'}</th>
                    <th>{isEnglish ? 'Syslog Server' : 'Syslog 服务器'}</th>
                    <th>{isEnglish ? 'Transport' : '传输'}</th>
                    <th>{isEnglish ? 'Port' : '端口'}</th>
                    <th>{isEnglish ? 'Format' : '格式'}</th>
                    <th>{isEnglish ? 'Facility' : '设施'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <button
                          type="button"
                          className="text-link sp-profile-link"
                          title={row.profileName}
                          onClick={() => openEdit(row)}
                        >
                          {row.profileName}
                        </button>
                      </td>
                      <td>{row.location}</td>
                      <td>{row.name || '—'}</td>
                      <td>{row.server || '—'}</td>
                      <td>{row.transport}</td>
                      <td>{row.port}</td>
                      <td>{row.format}</td>
                      <td>{row.facility}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Copy ${row.profileName}` : `复制 ${row.profileName}`}
                            onClick={() => cloneProfile(row)}
                            disabled={offline || loading}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Edit ${row.profileName}` : `编辑 ${row.profileName}`}
                            onClick={() => openEdit(row)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.profileName}` : `删除 ${row.profileName}`}
                            tone="danger"
                            onClick={() => void removeProfile(row.profileName)}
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
                ? 'Add Syslog Server Profile'
                : '新建 Syslog 服务器配置文件'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑“${editor.name}”`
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
            <div className="sp-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="syslog-profile-form"
                loading={saving}
                disabled={!canSave}
              >
                {isEnglish ? 'Save Profile' : '保存配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <form id="syslog-profile-form" className="sp-editor" onSubmit={submitEditor}>
            <section className="sp-section">
              <div className="sp-section-head">
                <div>
                  <h3>{isEnglish ? 'Profile Settings' : '配置文件设置'}</h3>
                  <p>
                    {isEnglish
                      ? 'The profile name is fixed after creation.'
                      : '配置文件创建后名称不可修改。'}
                  </p>
                </div>
              </div>
              <Field
                label={isEnglish ? 'Name' : '名称'}
                required
                hint={
                  isEnglish
                    ? 'Up to 31 letters, numbers, dots, underscores and hyphens.'
                    : '最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
                }
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew || saving}
                  maxLength={31}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
            </section>

            <div className="sp-tabs-row">
              <div
                className="segmented"
                role="tablist"
                aria-label={isEnglish ? 'Syslog profile sections' : 'Syslog 配置文件分区'}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={editorTab === 'servers'}
                  className={editorTab === 'servers' ? 'is-active' : ''}
                  onClick={() => setEditorTab('servers')}
                >
                  {isEnglish ? 'Servers' : '服务器'}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={editorTab === 'format'}
                  className={editorTab === 'format' ? 'is-active' : ''}
                  onClick={() => setEditorTab('format')}
                >
                  {isEnglish ? 'Custom Log Format' : '自定义日志格式'}
                </button>
              </div>
              <span className="sp-note" style={{ marginTop: 0 }}>
                {isEnglish
                  ? 'Unknown fields are preserved when editing.'
                  : '编辑时会保留未展示的字段。'}
              </span>
            </div>

            {editorTab === 'servers' ? (
              <section className="sp-section">
                <div className="sp-section-head">
                  <div>
                    <h3>{isEnglish ? 'Servers' : '服务器'}</h3>
                    <p>
                      {isEnglish
                        ? 'Enter the IP address or FQDN of the Syslog server.'
                        : '请输入 Syslog 服务器的 IP 地址或 FQDN。'}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus size={14} />}
                    onClick={addServer}
                    disabled={saving}
                  >
                    {isEnglish ? 'Add Server' : '添加服务器'}
                  </Button>
                </div>
                {editor.servers.length === 0 ? (
                  <div className="sp-note" style={{ marginTop: 0 }}>
                    {isEnglish
                      ? 'No servers configured. This profile will not forward logs until a server is added.'
                      : '尚未配置服务器。添加服务器前，此配置文件不会转发日志。'}
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table sp-subtable" style={{ minWidth: 720 }}>
                      <thead>
                        <tr>
                          <th>{isEnglish ? 'Name' : '名称'}</th>
                          <th>{isEnglish ? 'Syslog Server' : 'Syslog 服务器'}</th>
                          <th>{isEnglish ? 'Transport' : '传输'}</th>
                          <th>{isEnglish ? 'Port' : '端口'}</th>
                          <th>{isEnglish ? 'Format' : '格式'}</th>
                          <th>{isEnglish ? 'Facility' : '设施'}</th>
                          <th className="sp-subtable-actions" />
                        </tr>
                      </thead>
                      <tbody>
                        {editor.servers.map((server, index) => (
                          <tr key={index}>
                            <td>
                              <TextInput
                                value={server.name}
                                maxLength={31}
                                spellCheck={false}
                                autoComplete="off"
                                aria-label={
                                  isEnglish
                                    ? `Server ${index + 1} name`
                                    : `第 ${index + 1} 个服务器名称`
                                }
                                onChange={(event) =>
                                  updateServer(index, { name: event.target.value })
                                }
                              />
                            </td>
                            <td>
                              <TextInput
                                value={server.server}
                                placeholder="192.168.1.100"
                                spellCheck={false}
                                aria-label={
                                  isEnglish
                                    ? `Server ${index + 1} address`
                                    : `第 ${index + 1} 个服务器地址`
                                }
                                onChange={(event) =>
                                  updateServer(index, { server: event.target.value })
                                }
                              />
                            </td>
                            <td>
                              <SelectInput
                                value={server.transport}
                                aria-label={
                                  isEnglish
                                    ? `Server ${index + 1} transport`
                                    : `第 ${index + 1} 个服务器传输`
                                }
                                onChange={(event) =>
                                  updateServer(index, { transport: event.target.value })
                                }
                              >
                                {withCurrent(TRANSPORTS, server.transport).map((option) => (
                                  <option key={option} value={option}>
                                    {option}
                                  </option>
                                ))}
                              </SelectInput>
                            </td>
                            <td>
                              <TextInput
                                value={server.port}
                                maxLength={5}
                                inputMode="numeric"
                                spellCheck={false}
                                aria-label={
                                  isEnglish
                                    ? `Server ${index + 1} port`
                                    : `第 ${index + 1} 个服务器端口`
                                }
                                onChange={(event) =>
                                  updateServer(index, { port: event.target.value })
                                }
                              />
                            </td>
                            <td>
                              <SelectInput
                                value={server.format}
                                aria-label={
                                  isEnglish
                                    ? `Server ${index + 1} format`
                                    : `第 ${index + 1} 个服务器格式`
                                }
                                onChange={(event) =>
                                  updateServer(index, { format: event.target.value })
                                }
                              >
                                {withCurrent(FORMATS, server.format).map((option) => (
                                  <option key={option} value={option}>
                                    {option}
                                  </option>
                                ))}
                              </SelectInput>
                            </td>
                            <td>
                              <SelectInput
                                value={server.facility}
                                aria-label={
                                  isEnglish
                                    ? `Server ${index + 1} facility`
                                    : `第 ${index + 1} 个服务器设施`
                                }
                                onChange={(event) =>
                                  updateServer(index, { facility: event.target.value })
                                }
                              >
                                {withCurrent(FACILITIES, server.facility).map((option) => (
                                  <option key={option} value={option}>
                                    {option}
                                  </option>
                                ))}
                              </SelectInput>
                            </td>
                            <td className="sp-subtable-actions">
                              <IconButton
                                label={isEnglish ? 'Remove server' : '移除服务器'}
                                tone="danger"
                                onClick={() => removeServer(index)}
                                disabled={saving}
                              >
                                <Trash2 size={14} />
                              </IconButton>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ) : (
              <section className="sp-section">
                <div className="sp-section-head">
                  <div>
                    <h3>{isEnglish ? 'Custom Log Format' : '自定义日志格式'}</h3>
                    <p>
                      {isEnglish
                        ? 'Each field accepts up to 4096 characters; leave it blank to use the default format.'
                        : '每个字段最多 4096 个字符；留空则使用默认格式。'}
                    </p>
                  </div>
                </div>
                <div className="sp-grid">
                  {FORMAT_FIELDS.map((field) => (
                    <Field key={field.key} label={isEnglish ? field.label : field.labelZh}>
                      <TextInput
                        value={editor.formats[field.key] ?? ''}
                        maxLength={4096}
                        spellCheck={false}
                        onChange={(event) => updateFormats(field.key, event.target.value)}
                      />
                    </Field>
                  ))}
                </div>
                <div className="form-section-title sp-format-section-title">
                  {isEnglish ? 'Escaping' : '转义'}
                </div>
                <div className="sp-grid" style={{ marginTop: 12 }}>
                  <Field label={isEnglish ? 'Escaped Characters' : '转义字符集'}>
                    <TextInput
                      value={editor.escapedCharacters}
                      maxLength={255}
                      spellCheck={false}
                      onChange={(event) =>
                        updateEditor({ escapedCharacters: event.target.value })
                      }
                    />
                  </Field>
                  <Field label={isEnglish ? 'Escape Character' : '转义字符'}>
                    <TextInput
                      value={editor.escapeCharacter}
                      maxLength={1}
                      spellCheck={false}
                      onChange={(event) => updateEditor({ escapeCharacter: event.target.value })}
                    />
                  </Field>
                </div>
              </section>
            )}

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </form>
        ) : null}
      </Drawer>
    </div>
  )
}
