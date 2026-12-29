import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  Mail,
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

type EmailTab = 'servers' | 'format'

interface EmailServer {
  entry: XmlElement | null
  name: string
  displayName: string
  from: string
  to: string
  alsoTo: string
  gateway: string
  protocol: string
  port: string
  tlsVersion: string
  auth: string
  certificateProfile: string
  username: string
  password: string
}

interface EmailRow extends EmailServer {
  profileName: string
  location: string
  key: string
}

interface EmailEditor {
  isNew: boolean
  originalName: string
  name: string
  servers: EmailServer[]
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
const PROTOCOLS = ['SMTP', 'TLS']
const TLS_VERSIONS = ['1.2', '1.1']
const AUTH_METHODS = ['Auto', 'Login', 'Plain']

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function withCurrent(options: readonly string[], current: string): string[] {
  return current && !options.includes(current) ? [...options, current] : [...options]
}

function emptyServer(): EmailServer {
  return {
    entry: null,
    name: '',
    displayName: '',
    from: '',
    to: '',
    alsoTo: '',
    gateway: '',
    protocol: 'SMTP',
    port: '25',
    tlsVersion: '1.2',
    auth: 'Auto',
    certificateProfile: 'None',
    username: '',
    password: ''
  }
}

function readServer(entry: XmlElement): EmailServer {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    displayName: readText(entry, 'display-name'),
    from: readText(entry, 'from'),
    to: readText(entry, 'to'),
    alsoTo: readText(entry, 'and-also-to'),
    gateway: readText(entry, 'gateway'),
    protocol: readText(entry, 'protocol', 'SMTP'),
    port: readText(entry, 'port', '25'),
    tlsVersion: readText(entry, 'tls-version', '1.2'),
    auth: readText(entry, 'auth', 'Auto'),
    certificateProfile: readText(entry, 'certificate-profile', 'None'),
    username: readText(entry, 'username'),
    password: ''
  }
}

function toEditor(entry: XmlElement): EmailEditor {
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

function applyProfile(editor: EmailEditor): XmlElement {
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
      setLeaf(serverEntry, 'display-name', item.displayName.trim())
      setLeaf(serverEntry, 'from', item.from.trim())
      setLeaf(serverEntry, 'to', item.to.trim())
      setLeaf(serverEntry, 'and-also-to', item.alsoTo.trim())
      setLeaf(serverEntry, 'gateway', item.gateway.trim())
      setLeaf(serverEntry, 'protocol', item.protocol)
      setLeaf(serverEntry, 'port', item.port.trim())
      setLeaf(serverEntry, 'tls-version', item.tlsVersion)
      setLeaf(serverEntry, 'auth', item.auth)
      setLeaf(serverEntry, 'certificate-profile', item.certificateProfile.trim())
      setLeaf(serverEntry, 'username', item.username.trim())
      // Preserve an existing password when the user leaves the field blank.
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

function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(value)
}

function validGateway(value: string): boolean {
  return /^[A-Za-z0-9:._-]+$/.test(value) && value.length <= 63
}

function validPort(value: string): boolean {
  return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535
}

export function EmailServerProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<EmailEditor | null>(null)
  const [editorTab, setEditorTab] = useState<EmailTab>('servers')
  const [serverDraft, setServerDraft] = useState<EmailServer | null>(null)
  const [serverIndex, setServerIndex] = useState<number | null>(null)
  const [serverError, setServerError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/log-settings/email'
  const steps: PathStep[] = useMemo(
    () => [{ key: 'shared' }, { key: 'log-settings' }, { key: 'email' }],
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

  const allRows = useMemo<EmailRow[]>(() => {
    const out: EmailRow[] = []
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
      [
        row.profileName,
        row.location,
        row.name,
        row.displayName,
        row.from,
        row.to,
        row.alsoTo,
        row.gateway,
        row.protocol,
        row.port,
        row.tlsVersion,
        row.auth,
        row.certificateProfile,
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

  const openEdit = (row: EmailRow): void => {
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
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
    setFormError('')
    setDirty(false)
  }

  const cloneProfile = (row: EmailRow): void => {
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

  const updateEditor = (patch: Partial<EmailEditor>): void => {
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
          ? 'Changes to this email server profile will be lost on close.'
          : '当前电子邮件服务器配置文件的修改尚未保存，关闭后会丢失。',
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

  const updateServerDraft = (patch: Partial<EmailServer>): void => {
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
    if (!validEmail(serverDraft.from.trim())) {
      setServerError(
        isEnglish ? 'Enter a valid From email address.' : '请输入有效的发件人邮箱地址。'
      )
      return
    }
    if (!validEmail(serverDraft.to.trim())) {
      setServerError(isEnglish ? 'Enter a valid To email address.' : '请输入有效的收件人邮箱地址。')
      return
    }
    if (serverDraft.alsoTo.trim() && !validEmail(serverDraft.alsoTo.trim())) {
      setServerError(
        isEnglish
          ? 'Enter a valid Additional Recipient email address.'
          : '请输入有效的附加收件人邮箱地址。'
      )
      return
    }
    if (!validGateway(serverDraft.gateway.trim())) {
      setServerError(
        isEnglish
          ? 'Enter a valid email gateway IP address or FQDN.'
          : '请输入有效的电子邮件网关 IP 或 FQDN。'
      )
      return
    }
    if (!validPort(serverDraft.port.trim())) {
      setServerError(isEnglish ? 'Port must be 1–65535.' : '端口必须为 1–65535。')
      return
    }
    const next: EmailServer = {
      ...serverDraft,
      name,
      from: serverDraft.from.trim(),
      to: serverDraft.to.trim(),
      alsoTo: serverDraft.alsoTo.trim(),
      gateway: serverDraft.gateway.trim(),
      port: serverDraft.port.trim(),
      certificateProfile: serverDraft.certificateProfile.trim() || 'None',
      displayName: serverDraft.displayName.trim(),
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
      setFormError(isEnglish ? 'Enter an email server profile name.' : '请输入电子邮件服务器配置文件名称。')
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
          ? 'An email server profile with this name already exists.'
          : '已存在同名电子邮件服务器配置文件。'
      )
      return
    }
    if (editor.servers.length === 0) {
      setFormError(isEnglish ? 'Add at least one email server.' : '请至少添加一个电子邮件服务器。')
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
            ? `Email server profile “${name}” created (not yet committed).`
            : `已创建电子邮件服务器配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `Email server profile “${name}” saved (not yet committed).`
            : `已保存电子邮件服务器配置文件“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete Email Server Profile' : '删除电子邮件服务器配置文件',
      message: isEnglish
        ? `Delete email server profile “${profileName}”?`
        : `确定删除电子邮件服务器配置文件“${profileName}”吗？`,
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
          ? `Email server profile “${profileName}” deleted (not yet committed).`
          : `已删除电子邮件服务器配置文件“${profileName}”（尚未提交）。`,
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
      'Email Display Name',
      'From',
      'To',
      'Additional Recipient',
      'Email Gateway',
      'Protocol',
      'Port',
      'TLS Version',
      'Authentication Method',
      'Certificate Profile'
    ]
    const lines = filteredRows.map((row) =>
      [
        row.profileName,
        row.location,
        row.name,
        row.displayName,
        row.from,
        row.to,
        row.alsoTo,
        row.gateway,
        row.protocol,
        row.port,
        row.tlsVersion,
        row.auth,
        row.certificateProfile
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
    anchor.download = 'email-server-profiles.csv'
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
    !serverDraft ||
    !serverDraft.name.trim() ||
    !serverDraft.from.trim() ||
    !serverDraft.to.trim() ||
    !serverDraft.gateway.trim()

  return (
    <div className="page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Server Profiles > Email' : '设备 > 服务器配置文件 > 电子邮件'}
        title={isEnglish ? 'Email Server Profiles' : '电子邮件服务器配置文件'}
        description={
          isEnglish
            ? 'Configure SMTP/TLS email servers, authentication, TLS version and custom log formats.'
            : '配置 SMTP/TLS 电子邮件服务器、认证方式、TLS 版本及自定义日志格式。'
        }
        actions={<Badge tone="blue">Web UI</Badge>}
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish
            ? 'Offline: editing is disabled.'
            : '当前离线：电子邮件服务器配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load email server profiles: ' : '电子邮件服务器配置文件读取失败：'}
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
            placeholder={isEnglish ? 'Search email server profiles...' : '搜索电子邮件服务器配置文件...'}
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
            icon={query ? <Search size={24} /> : <Mail size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching server profiles'
                  : '没有匹配的服务器配置文件'
                : isEnglish
                  ? 'No email server profiles yet'
                  : '还没有电子邮件服务器配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile and add one or more email servers.'
                  : '新建配置文件并添加一个或多个电子邮件服务器。'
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
              <table className="data-table" style={{ minWidth: 1520 }}>
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Server Name' : '服务器名称'}</th>
                    <th>{isEnglish ? 'Email Display Name' : '邮件显示名称'}</th>
                    <th>From</th>
                    <th>To</th>
                    <th>{isEnglish ? 'Additional Recipient' : '附加收件人'}</th>
                    <th>{isEnglish ? 'Email Gateway' : '邮件网关'}</th>
                    <th>{isEnglish ? 'Protocol' : '协议'}</th>
                    <th>{isEnglish ? 'Port' : '端口'}</th>
                    <th>{isEnglish ? 'TLS Version' : 'TLS 版本'}</th>
                    <th>{isEnglish ? 'Authentication Method' : '身份验证方法'}</th>
                    <th>{isEnglish ? 'Certificate Profile' : '证书配置文件'}</th>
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
                      <td>{row.displayName || '—'}</td>
                      <td>{row.from || '—'}</td>
                      <td>{row.to || '—'}</td>
                      <td>{row.alsoTo || '—'}</td>
                      <td>{row.gateway || '—'}</td>
                      <td>{row.protocol}</td>
                      <td>{row.port}</td>
                      <td>{row.tlsVersion}</td>
                      <td>{row.auth}</td>
                      <td>{row.certificateProfile}</td>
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
                ? 'Add Email Server Profile'
                : '新建电子邮件服务器配置文件'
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
                form="email-profile-form"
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
          <form id="email-profile-form" className="sp-editor" onSubmit={submitEditor}>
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
                aria-label={isEnglish ? 'Email profile sections' : '电子邮件配置文件分区'}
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
                        ? 'Enter the IP address or FQDN of the Email gateway.'
                        : '请输入电子邮件网关的 IP 地址或 FQDN。'}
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
                      ? 'Add at least one email server to save this profile.'
                      : '请至少添加一个电子邮件服务器后才能保存此配置文件。'}
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table sp-subtable" style={{ minWidth: 720 }}>
                      <thead>
                        <tr>
                          <th>{isEnglish ? 'Name' : '名称'}</th>
                          <th>{isEnglish ? 'Email Display Name' : '邮件显示名称'}</th>
                          <th>From</th>
                          <th>To</th>
                          <th>{isEnglish ? 'Email Gateway' : '邮件网关'}</th>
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
                            <td>{server.displayName || '—'}</td>
                            <td>{server.from}</td>
                            <td>{server.to}</td>
                            <td>{server.gateway}</td>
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

      <Modal
        open={serverDraft !== null && editor !== null}
        title={
          serverIndex === null
            ? isEnglish
              ? 'Add Email Server'
              : '添加电子邮件服务器'
            : isEnglish
              ? 'Edit Email Server'
              : '编辑电子邮件服务器'
        }
        onClose={closeServer}
        width={720}
        footer={
          <>
            <Button variant="secondary" onClick={closeServer}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="email-server-form"
              disabled={serverSaveDisabled}
            >
              {isEnglish ? 'Save Server' : '保存服务器'}
            </Button>
          </>
        }
      >
        {serverDraft ? (
          <form id="email-server-form" className="form-stack" onSubmit={submitServer}>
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
              <Field label={isEnglish ? 'Email Display Name' : '邮件显示名称'}>
                <TextInput
                  value={serverDraft.displayName}
                  spellCheck={false}
                  onChange={(event) => updateServerDraft({ displayName: event.target.value })}
                />
              </Field>
              <Field label="From" required>
                <TextInput
                  value={serverDraft.from}
                  placeholder="admin@example.com"
                  spellCheck={false}
                  onChange={(event) => updateServerDraft({ from: event.target.value })}
                />
              </Field>
              <Field label="To" required>
                <TextInput
                  value={serverDraft.to}
                  placeholder="alerts@example.com"
                  spellCheck={false}
                  onChange={(event) => updateServerDraft({ to: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Additional Recipient' : '附加收件人'}>
                <TextInput
                  value={serverDraft.alsoTo}
                  spellCheck={false}
                  onChange={(event) => updateServerDraft({ alsoTo: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Email Gateway' : '邮件网关'} required>
                <TextInput
                  value={serverDraft.gateway}
                  placeholder="192.168.1.10"
                  spellCheck={false}
                  onChange={(event) => updateServerDraft({ gateway: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Type' : '类型'}>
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
              <Field label={isEnglish ? 'Authentication Method' : '身份验证方法'}>
                <SelectInput
                  value={serverDraft.auth}
                  onChange={(event) => updateServerDraft({ auth: event.target.value })}
                >
                  {withCurrent(AUTH_METHODS, serverDraft.auth).map((option) => (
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
