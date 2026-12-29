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
  Webhook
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
import './ServerProfilesPages.css'

type HttpTab = 'servers' | 'format'

interface HttpServer {
  entry: XmlElement | null
  name: string
  address: string
  protocol: string
  port: string
  tlsVersion: string
  certificateProfile: string
  httpMethod: string
  username: string
  password: string
}

interface HttpRow extends HttpServer {
  profileName: string
  location: string
  tagRegistration: boolean
  key: string
}

interface HttpEditor {
  isNew: boolean
  originalName: string
  name: string
  tagRegistration: boolean
  servers: HttpServer[]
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
const PROTOCOLS = ['HTTPS', 'HTTP']
const TLS_VERSIONS = ['1.2', '1.1', '1.0']
const HTTP_METHODS = ['POST', 'PUT', 'GET']

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function withCurrent(options: readonly string[], current: string): string[] {
  return current && !options.includes(current) ? [...options, current] : [...options]
}

function emptyServer(): HttpServer {
  return {
    entry: null,
    name: '',
    address: '',
    protocol: 'HTTPS',
    port: '443',
    tlsVersion: '1.2',
    certificateProfile: 'None',
    httpMethod: 'POST',
    username: '',
    password: ''
  }
}

function readServer(entry: XmlElement): HttpServer {
  const protocol = readText(entry, 'protocol', 'HTTPS')
  const defaultPort = protocol === 'HTTP' ? '80' : '443'
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    address: readText(entry, 'address'),
    protocol,
    port: readText(entry, 'port', defaultPort),
    tlsVersion: readText(entry, 'tls-version', '1.2'),
    certificateProfile: readText(entry, 'certificate-profile', 'None'),
    httpMethod: readText(entry, 'http-method', 'POST'),
    username: readText(entry, 'username'),
    password: ''
  }
}

function toEditor(entry: XmlElement): HttpEditor {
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
    tagRegistration: readText(entry, 'tag-registration') === 'yes',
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

function setBool(entry: XmlElement, tag: string, value: boolean): void {
  setLeaf(entry, tag, value ? 'yes' : '')
}

function applyProfile(editor: HttpEditor): XmlElement {
  // Start from the existing (or cloned) entry so unknown children and attributes survive.
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  setBool(entry, 'tag-registration', editor.tagRegistration)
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
      setLeaf(serverEntry, 'address', item.address.trim())
      setLeaf(serverEntry, 'protocol', item.protocol)
      setLeaf(serverEntry, 'port', item.port.trim())
      setLeaf(serverEntry, 'tls-version', item.tlsVersion)
      setLeaf(serverEntry, 'certificate-profile', item.certificateProfile.trim())
      setLeaf(serverEntry, 'http-method', item.httpMethod.trim())
      setLeaf(serverEntry, 'username', item.username.trim())
      if (item.password) setLeaf(serverEntry, 'password', item.password)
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
  if (format.children.length > 0) entry.children.push(format)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,31}$/.test(value)
}

function validAddress(value: string): boolean {
  return /^[A-Za-z0-9:._/-]+$/.test(value) && value.length <= 511
}

function validPort(value: string): boolean {
  return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535
}

export function HttpServerProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<HttpEditor | null>(null)
  const [editorTab, setEditorTab] = useState<HttpTab>('servers')
  const [serverDraft, setServerDraft] = useState<HttpServer | null>(null)
  const [serverIndex, setServerIndex] = useState<number | null>(null)
  const [serverError, setServerError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/log-settings/http'
  const steps: PathStep[] = useMemo(
    () => [{ key: 'shared' }, { key: 'log-settings' }, { key: 'http' }],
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

  const allRows = useMemo<HttpRow[]>(() => {
    const out: HttpRow[] = []
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    for (const entry of sorted) {
      const profileName = entry.attributes.name ?? ''
      const tagRegistration = readText(entry, 'tag-registration') === 'yes'
      const servers = (childOf(entry, 'server')?.children ?? [])
        .filter((child) => child.tag === 'entry')
        .map(readServer)
      if (servers.length === 0) {
        out.push({
          ...emptyServer(),
          profileName,
          location: 'shared',
          tagRegistration,
          key: `${profileName}:__none__`
        })
      } else {
        servers.forEach((server, index) => {
          out.push({
            ...server,
            profileName,
            location: 'shared',
            tagRegistration,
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
      [
        row.profileName,
        row.location,
        row.tagRegistration ? 'yes' : 'no',
        row.name,
        row.address,
        row.protocol,
        row.port,
        row.tlsVersion,
        row.certificateProfile,
        row.httpMethod,
        row.username
      ]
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
      tagRegistration: false,
      servers: [],
      formats: {},
      escapedCharacters: '',
      escapeCharacter: '',
      entry: null
    })
    setEditorTab('servers')
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: HttpRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    setEditor(
      entry
        ? toEditor(entry)
        : {
            isNew: false,
            originalName: row.profileName,
            name: row.profileName,
            tagRegistration: row.tagRegistration,
            servers: [],
            formats: {},
            escapedCharacters: '',
            escapeCharacter: '',
            entry: null
          }
    )
    setEditorTab('servers')
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
    setFormError('')
    setDirty(false)
  }

  const cloneProfile = (row: HttpRow): void => {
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
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<HttpEditor>): void => {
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

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this HTTP server profile will be lost on close.'
          : '当前 HTTP 服务器配置文件的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
    setDirty(false)
    setFormError('')
  }

  const openServer = (index: number | null): void => {
    if (!editor) return
    if (index === null) setServerDraft(emptyServer())
    else setServerDraft({ ...editor.servers[index], password: '' })
    setServerIndex(index)
    setServerError('')
  }

  const closeServer = (): void => {
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
  }

  const updateServerDraft = (patch: Partial<HttpServer>): void => {
    setServerDraft((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setServerError('')
  }

  const saveServer = (): void => {
    if (!editor || !serverDraft) return
    const name = serverDraft.name.trim()
    if (!name || !/^[A-Za-z0-9._-]{1,31}$/.test(name)) {
      setServerError(
        isEnglish
          ? 'Enter a server name (up to 31 letters, numbers, dots, underscores or hyphens).'
          : '请输入服务器名称（最多 31 个字母、数字、点、下划线或短横线）。'
      )
      return
    }
    if (
      editor.servers.some(
        (item, idx) => idx !== serverIndex && item.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      setServerError(isEnglish ? 'A server with this name already exists.' : '已存在同名服务器。')
      return
    }
    if (!validAddress(serverDraft.address.trim())) {
      setServerError(
        isEnglish
          ? 'Enter a valid server address (IP, FQDN or path).'
          : '请输入有效的服务器地址（IP、FQDN 或路径）。'
      )
      return
    }
    if (!validPort(serverDraft.port.trim())) {
      setServerError(isEnglish ? 'Port must be 1–65535.' : '端口必须为 1–65535。')
      return
    }
    const next: HttpServer = {
      ...serverDraft,
      name,
      address: serverDraft.address.trim(),
      port: serverDraft.port.trim(),
      certificateProfile: serverDraft.certificateProfile.trim() || 'None',
      httpMethod: serverDraft.httpMethod.trim() || 'POST',
      username: serverDraft.username.trim()
    }
    setEditor((current) =>
      current
        ? {
            ...current,
            servers:
              serverIndex === null
                ? [...current.servers, next]
                : current.servers.map((item, idx) => (idx === serverIndex ? next : item))
          }
        : current
    )
    setDirty(true)
    closeServer()
  }

  const deleteServer = (index: number): void => {
    setEditor((current) =>
      current ? { ...current, servers: current.servers.filter((_, idx) => idx !== index) } : current
    )
    setDirty(true)
  }

  const cloneServer = (index: number): void => {
    if (!editor) return
    const original = editor.servers[index]
    const name = uniqueCopyName(
      original.name,
      editor.servers.map((item) => item.name),
      31
    )
    setServerDraft({
      ...original,
      name,
      password: '',
      entry: original.entry ? cloneElement(original.entry) : null
    })
    setServerIndex(null)
    setServerError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter an HTTP server profile name.' : '请输入 HTTP 服务器配置文件名称。')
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
          ? 'An HTTP server profile with this name already exists.'
          : '已存在同名 HTTP 服务器配置文件。'
      )
      return
    }
    if (editor.servers.length === 0) {
      setFormError(isEnglish ? 'Add at least one HTTP server.' : '请至少添加一个 HTTP 服务器。')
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
            ? `HTTP server profile “${name}” created (not yet committed).`
            : `已创建 HTTP 服务器配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `HTTP server profile “${name}” saved (not yet committed).`
            : `已保存 HTTP 服务器配置文件“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setServerDraft(null)
      setServerIndex(null)
      setServerError('')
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
      title: isEnglish ? 'Delete HTTP Server Profile' : '删除 HTTP 服务器配置文件',
      message: isEnglish
        ? `Delete HTTP server profile “${profileName}”?`
        : `确定删除 HTTP 服务器配置文件“${profileName}”吗？`,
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
          ? `HTTP server profile “${profileName}” deleted (not yet committed).`
          : `已删除 HTTP 服务器配置文件“${profileName}”（尚未提交）。`,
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
      'Tag Registration',
      'Server Name',
      'Address',
      'Protocol',
      'Port',
      'TLS Version',
      'Certificate Profile',
      'HTTP Method'
    ]
    const lines = filteredRows.map((row) =>
      [
        row.profileName,
        row.location,
        row.tagRegistration ? 'yes' : 'no',
        row.name,
        row.address,
        row.protocol,
        row.port,
        row.tlsVersion,
        row.certificateProfile,
        row.httpMethod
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
    anchor.download = 'http-server-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const submitServer = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    saveServer()
  }

  const loadingState = loading && entries.length === 0 && !error
  const canSave = Boolean(editor) && !saving && !offline && Boolean(editor?.name.trim())
  const serverSaveDisabled =
    !serverDraft || !serverDraft.name.trim() || !serverDraft.address.trim()

  return (
    <div className="page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Server Profiles > HTTP' : '设备 > 服务器配置文件 > HTTP'}
        title={isEnglish ? 'HTTP Server Profiles' : 'HTTP 服务器配置文件'}
        description={
          isEnglish
            ? 'Configure HTTP/HTTPS log receivers, tag registration, credentials and payload formats.'
            : '配置 HTTP/HTTPS 日志接收服务器、标记注册、凭据及负载格式。'
        }
        actions={<Badge tone="blue">Web UI</Badge>}
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish
            ? 'Offline: editing is disabled.'
            : '当前离线：HTTP 服务器配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load HTTP server profiles: ' : 'HTTP 服务器配置文件读取失败：'}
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
            placeholder={isEnglish ? 'Search HTTP server profiles...' : '搜索 HTTP 服务器配置文件...'}
          />
          <div className="toolbar-meta sp-toolbar-meta">
            {query ? (
              <Badge tone="blue">{isEnglish ? `${total} matched` : `筛选出 ${total} 行`}</Badge>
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
            icon={query ? <Search size={24} /> : <Webhook size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching server profiles'
                  : '没有匹配的服务器配置文件'
                : isEnglish
                  ? 'No HTTP server profiles yet'
                  : '还没有 HTTP 服务器配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile and add one or more HTTP servers.'
                  : '新建配置文件并添加一个或多个 HTTP 服务器。'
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
              <table className="data-table" style={{ minWidth: 1360 }}>
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Tag Registration' : '标记注册'}</th>
                    <th>{isEnglish ? 'Server Name' : '服务器名称'}</th>
                    <th>{isEnglish ? 'Address' : '地址'}</th>
                    <th>{isEnglish ? 'Protocol' : '协议'}</th>
                    <th>{isEnglish ? 'Port' : '端口'}</th>
                    <th>{isEnglish ? 'TLS Version' : 'TLS 版本'}</th>
                    <th>{isEnglish ? 'Certificate Profile' : '证书配置文件'}</th>
                    <th>{isEnglish ? 'HTTP Method' : 'HTTP 方法'}</th>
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
                      <td>{row.tagRegistration ? 'yes' : 'no'}</td>
                      <td>{row.name || '—'}</td>
                      <td>{row.address || '—'}</td>
                      <td>{row.protocol}</td>
                      <td>{row.port}</td>
                      <td>{row.tlsVersion}</td>
                      <td>{row.certificateProfile}</td>
                      <td>{row.httpMethod}</td>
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
                ? 'Add HTTP Server Profile'
                : '新建 HTTP 服务器配置文件'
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
        width={900}
        onClose={() => {
          if (!serverDraft) void requestClose()
        }}
        footer={
          editor ? (
            <div className="sp-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="http-profile-form"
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
          <form id="http-profile-form" className="sp-editor" onSubmit={submitEditor}>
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
              <div className="sp-check-line">
                <Checkbox
                  checked={editor.tagRegistration}
                  disabled={saving}
                  label={isEnglish ? 'Tag Registration' : '标记注册'}
                  onChange={(event) => updateEditor({ tagRegistration: event.target.checked })}
                />
              </div>
              <div className="sp-note">
                {isEnglish
                  ? 'The server(s) should have User-ID agent running in order for tag registration to work.'
                  : '服务器上需要运行 User-ID agent，标记注册才能工作。'}
              </div>
            </section>

            <div className="sp-tabs-row">
              <div
                className="segmented"
                role="tablist"
                aria-label={isEnglish ? 'HTTP profile sections' : 'HTTP 配置文件分区'}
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
                  {isEnglish ? 'Payload Format' : '负载格式'}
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
                        ? 'Enter the IP address or FQDN of the HTTP log receiver.'
                        : '请输入 HTTP 日志接收服务器的 IP 地址或 FQDN。'}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus size={14} />}
                    onClick={() => openServer(null)}
                    disabled={saving}
                  >
                    {isEnglish ? 'Add Server' : '添加服务器'}
                  </Button>
                </div>
                {editor.servers.length === 0 ? (
                  <div className="sp-note" style={{ marginTop: 0 }}>
                    {isEnglish
                      ? 'Add at least one HTTP server to save this profile.'
                      : '请至少添加一个 HTTP 服务器后才能保存此配置文件。'}
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table sp-subtable" style={{ minWidth: 620 }}>
                      <thead>
                        <tr>
                          <th>{isEnglish ? 'Name' : '名称'}</th>
                          <th>{isEnglish ? 'Address' : '地址'}</th>
                          <th>{isEnglish ? 'Protocol' : '协议'}</th>
                          <th>{isEnglish ? 'Port' : '端口'}</th>
                          <th>{isEnglish ? 'HTTP Method' : 'HTTP 方法'}</th>
                          <th className="sp-subtable-actions" />
                        </tr>
                      </thead>
                      <tbody>
                        {editor.servers.map((server, index) => (
                          <tr key={index}>
                            <td>
                              <button
                                type="button"
                                className="text-link"
                                onClick={() => openServer(index)}
                              >
                                {server.name}
                              </button>
                            </td>
                            <td>{server.address}</td>
                            <td>{server.protocol}</td>
                            <td>{server.port}</td>
                            <td>{server.httpMethod}</td>
                            <td className="sp-subtable-actions">
                              <div className="sp-inline-actions">
                                <IconButton
                                  label={isEnglish ? 'Edit server' : '编辑服务器'}
                                  onClick={() => openServer(index)}
                                  disabled={saving}
                                >
                                  <Pencil size={14} />
                                </IconButton>
                                <IconButton
                                  label={isEnglish ? 'Clone server' : '克隆服务器'}
                                  onClick={() => cloneServer(index)}
                                  disabled={saving}
                                >
                                  <Copy size={14} />
                                </IconButton>
                                <IconButton
                                  label={isEnglish ? 'Delete server' : '删除服务器'}
                                  tone="danger"
                                  onClick={() => deleteServer(index)}
                                  disabled={saving}
                                >
                                  <Trash2 size={14} />
                                </IconButton>
                              </div>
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
                    <h3>{isEnglish ? 'Payload Format' : '负载格式'}</h3>
                    <p>
                      {isEnglish
                        ? 'Each field accepts up to 4096 characters; leave it blank to use the default payload format.'
                        : '每个字段最多 4096 个字符；留空则使用默认负载格式。'}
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

      <Modal
        open={serverDraft !== null && editor !== null}
        title={
          serverIndex === null
            ? isEnglish
              ? 'Add HTTP Server'
              : '添加 HTTP 服务器'
            : isEnglish
              ? 'Edit HTTP Server'
              : '编辑 HTTP 服务器'
        }
        onClose={closeServer}
        width={680}
        footer={
          <>
            <Button variant="secondary" onClick={closeServer}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="http-server-form"
              disabled={serverSaveDisabled}
            >
              {isEnglish ? 'Save Server' : '保存服务器'}
            </Button>
          </>
        }
      >
        {serverDraft ? (
          <form id="http-server-form" className="form-stack" onSubmit={submitServer}>
            {serverError ? <Notice tone="danger">{serverError}</Notice> : null}
            <div className="sp-grid">
              <Field label={isEnglish ? 'Name' : '名称'} required>
                <TextInput
                  value={serverDraft.name}
                  autoFocus
                  maxLength={31}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => updateServerDraft({ name: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Address' : '地址'} required>
                <TextInput
                  value={serverDraft.address}
                  placeholder="192.168.1.10"
                  spellCheck={false}
                  onChange={(event) => updateServerDraft({ address: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Protocol' : '协议'}>
                <SelectInput
                  value={serverDraft.protocol}
                  onChange={(event) => updateServerDraft({ protocol: event.target.value })}
                >
                  {withCurrent(PROTOCOLS, serverDraft.protocol).map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Port' : '端口'}>
                <TextInput
                  value={serverDraft.port}
                  maxLength={5}
                  inputMode="numeric"
                  spellCheck={false}
                  onChange={(event) => updateServerDraft({ port: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'TLS Version' : 'TLS 版本'}>
                <SelectInput
                  value={serverDraft.tlsVersion}
                  onChange={(event) => updateServerDraft({ tlsVersion: event.target.value })}
                >
                  {withCurrent(TLS_VERSIONS, serverDraft.tlsVersion).map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Certificate Profile' : '证书配置文件'}>
                <TextInput
                  value={serverDraft.certificateProfile}
                  spellCheck={false}
                  onChange={(event) =>
                    updateServerDraft({ certificateProfile: event.target.value })
                  }
                />
              </Field>
              <Field label={isEnglish ? 'HTTP Method' : 'HTTP 方法'}>
                <SelectInput
                  value={serverDraft.httpMethod}
                  onChange={(event) => updateServerDraft({ httpMethod: event.target.value })}
                >
                  {withCurrent(HTTP_METHODS, serverDraft.httpMethod).map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Username' : '用户名'}>
                <TextInput
                  value={serverDraft.username}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => updateServerDraft({ username: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Password' : '密码'}>
                <TextInput
                  type="password"
                  value={serverDraft.password}
                  autoComplete="new-password"
                  placeholder={
                    isEnglish ? 'Leave blank to keep existing password' : '留空以保留现有密码'
                  }
                  onChange={(event) => updateServerDraft({ password: event.target.value })}
                />
              </Field>
            </div>
            <div className="sp-note">
              {isEnglish
                ? 'The password is only rewritten when a new value is entered; a blank field keeps the configured password.'
                : '仅在输入新值时重写密码；留空会保留当前已配置的密码。'}
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
