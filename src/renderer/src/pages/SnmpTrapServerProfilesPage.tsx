import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  BellRing,
  Copy,
  FileDown,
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

type SnmpVersion = 'V2c' | 'V3'

interface SnmpServer {
  entry: XmlElement | null
  name: string
  manager: string
  community: string
  user: string
  engineid: string
  authpwd: string
  privpwd: string
  authproto: string
  privproto: string
}

interface SnmpRow extends SnmpServer {
  profileName: string
  location: string
  version: SnmpVersion
  key: string
}

interface SnmpEditor {
  isNew: boolean
  originalName: string
  name: string
  version: SnmpVersion
  servers: SnmpServer[]
  entry: XmlElement | null
}

const VERSIONS: SnmpVersion[] = ['V2c', 'V3']
const AUTH_PROTOS = ['SHA', 'SHA-224', 'SHA-256', 'SHA-384', 'SHA-512']
const PRIV_PROTOS = ['AES', 'AES-192', 'AES-256']

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function withCurrent(options: readonly string[], current: string): string[] {
  return current && !options.includes(current) ? [...options, current] : [...options]
}

function emptyServer(): SnmpServer {
  return {
    entry: null,
    name: '',
    manager: '',
    community: '',
    user: '',
    engineid: '',
    authpwd: '',
    privpwd: '',
    authproto: 'SHA',
    privproto: 'AES'
  }
}

function readVersion(entry: XmlElement): SnmpVersion {
  return childOf(entry, 'version')?.children.some((child) => child.tag === 'v3') ? 'V3' : 'V2c'
}

function readServer(entry: XmlElement): SnmpServer {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    manager: readText(entry, 'manager'),
    community: readText(entry, 'community'),
    user: readText(entry, 'user'),
    engineid: readText(entry, 'engineid'),
    authpwd: '',
    privpwd: '',
    authproto: readText(entry, 'authproto', 'SHA'),
    privproto: readText(entry, 'privproto', 'AES')
  }
}

function readBranch(entry: XmlElement, version: SnmpVersion): XmlElement | null {
  const versionNode = childOf(entry, 'version')
  return childOf(versionNode, version === 'V3' ? 'v3' : 'v2c')
}

function readServers(entry: XmlElement, version: SnmpVersion): SnmpServer[] {
  return (childOf(readBranch(entry, version), 'server')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map(readServer)
}

function toEditor(entry: XmlElement): SnmpEditor {
  const version = readVersion(entry)
  return {
    isNew: false,
    originalName: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    version,
    servers: readServers(entry, version),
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

function applyProfile(editor: SnmpEditor): XmlElement {
  // Start from the existing (or cloned) entry so unknown children and attributes survive.
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  const oldVersion = childOf(editor.entry, 'version')
  const version = oldVersion ? cloneElement(oldVersion) : emptyElement('version')
  const branchKey: 'v2c' | 'v3' = editor.version === 'V3' ? 'v3' : 'v2c'
  const oldBranch = childOf(oldVersion, branchKey)
  const branch = oldBranch ? cloneElement(oldBranch) : emptyElement(branchKey)
  branch.children = branch.children.filter((child) => child.tag !== 'server')
  if (editor.servers.length > 0) {
    const oldServerNode = childOf(oldBranch, 'server')
    const serverNode = oldServerNode ? cloneElement(oldServerNode) : emptyElement('server')
    serverNode.children = []
    for (const item of editor.servers) {
      const serverEntry = item.entry
        ? cloneElement(item.entry)
        : emptyElement('entry', { name: item.name.trim() })
      serverEntry.attributes.name = item.name.trim()
      setLeaf(serverEntry, 'manager', item.manager.trim())
      if (editor.version === 'V2c') {
        setLeaf(serverEntry, 'community', item.community.trim())
      } else {
        setLeaf(serverEntry, 'user', item.user.trim())
        setLeaf(serverEntry, 'engineid', item.engineid.trim())
        setLeaf(serverEntry, 'authproto', item.authproto)
        setLeaf(serverEntry, 'privproto', item.privproto)
        // Preserve existing V3 passwords when the fields are left blank.
        if (item.authpwd) setLeaf(serverEntry, 'authpwd', item.authpwd)
        if (item.privpwd) setLeaf(serverEntry, 'privpwd', item.privpwd)
      }
      serverNode.children.push(serverEntry)
    }
    branch.children.push(serverNode)
  }
  version.children = version.children.filter((child) => !['v2c', 'v3'].includes(child.tag))
  version.children.push(branch)
  entry.children = entry.children.filter((child) => child.tag !== 'version')
  entry.children.push(version)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,31}$/.test(value)
}

function validManager(value: string): boolean {
  return /^[A-Za-z0-9:._-]+$/.test(value) && value.length <= 63
}

export function SnmpTrapServerProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<SnmpEditor | null>(null)
  const [serverDraft, setServerDraft] = useState<SnmpServer | null>(null)
  const [serverIndex, setServerIndex] = useState<number | null>(null)
  const [serverError, setServerError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/log-settings/snmptrap'
  const steps: PathStep[] = useMemo(
    () => [{ key: 'shared' }, { key: 'log-settings' }, { key: 'snmptrap' }],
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

  const allRows = useMemo<SnmpRow[]>(() => {
    const out: SnmpRow[] = []
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    for (const entry of sorted) {
      const profileName = entry.attributes.name ?? ''
      const version = readVersion(entry)
      const servers = readServers(entry, version)
      if (servers.length === 0) {
        out.push({
          ...emptyServer(),
          profileName,
          location: 'shared',
          version,
          key: `${profileName}:__none__`
        })
      } else {
        servers.forEach((server, index) => {
          out.push({
            ...server,
            profileName,
            location: 'shared',
            version,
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
      [row.profileName, row.version, row.name, row.manager, row.community, row.user]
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
      version: 'V2c',
      servers: [],
      entry: null
    })
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: SnmpRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    setEditor(
      entry
        ? toEditor(entry)
        : {
            isNew: false,
            originalName: row.profileName,
            name: row.profileName,
            version: row.version,
            servers: [],
            entry: null
          }
    )
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
    setFormError('')
    setDirty(false)
  }

  const cloneProfile = (row: SnmpRow): void => {
    if (offline) return
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    if (!entry) return
    const name = uniqueCopyName(
      row.profileName,
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      31
    )
    setEditor({ ...toEditor(entry), isNew: true, originalName: '', name, entry: cloneElement(entry) })
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<SnmpEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const changeVersion = async (next: SnmpVersion): Promise<void> => {
    if (!editor || next === editor.version) return
    if (editor.servers.length > 0) {
      const ok = await confirm({
        title: isEnglish ? 'Change SNMP Version' : '更改 SNMP 版本',
        message: isEnglish
          ? `Switching to ${next} clears the ${editor.servers.length} configured SNMP manager(s).`
          : `切换到 ${next} 会清空已配置的 ${editor.servers.length} 个 SNMP 管理器。`,
        confirmLabel: isEnglish ? 'Change Version' : '更改版本',
        danger: true
      })
      if (!ok) {
        // Force a re-render so the controlled select snaps back to the current version.
        setEditor((current) => (current ? { ...current } : current))
        return
      }
    }
    updateEditor({ version: next, servers: [] })
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this SNMP trap server profile will be lost on close.'
          : '当前 SNMP 陷阱服务器配置文件的修改尚未保存，关闭后会丢失。',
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
    else setServerDraft({ ...editor.servers[index], authpwd: '', privpwd: '' })
    setServerIndex(index)
    setServerError('')
  }

  const closeServer = (): void => {
    setServerDraft(null)
    setServerIndex(null)
    setServerError('')
  }

  const updateServerDraft = (patch: Partial<SnmpServer>): void => {
    setServerDraft((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setServerError('')
  }

  const saveServer = (): void => {
    if (!editor || !serverDraft) return
    const name = serverDraft.name.trim()
    if (!name || !validName(name)) {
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
    if (!validManager(serverDraft.manager.trim())) {
      setServerError(
        isEnglish
          ? 'Enter a valid SNMP manager IP address or FQDN.'
          : '请输入有效的 SNMP 管理器 IP 或 FQDN。'
      )
      return
    }
    if (editor.version === 'V2c' && !serverDraft.community.trim()) {
      setServerError(isEnglish ? 'Community is required for V2c.' : 'V2c 必须填写 Community。')
      return
    }
    if (editor.version === 'V3' && !serverDraft.user.trim()) {
      setServerError(isEnglish ? 'User is required for V3.' : 'V3 必须填写 User。')
      return
    }
    if (
      editor.version === 'V3' &&
      (serverDraft.authpwd || serverDraft.privpwd) &&
      (serverDraft.authpwd.length < 8 || serverDraft.privpwd.length < 8)
    ) {
      setServerError(
        isEnglish
          ? 'V3 authentication/privacy passwords must be at least 8 characters.'
          : 'V3 认证/隐私密码至少 8 个字符。'
      )
      return
    }
    const next: SnmpServer = {
      ...serverDraft,
      name,
      manager: serverDraft.manager.trim(),
      community: serverDraft.community.trim(),
      user: serverDraft.user.trim(),
      engineid: serverDraft.engineid.trim()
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
      authpwd: '',
      privpwd: '',
      entry: original.entry ? cloneElement(original.entry) : null
    })
    setServerIndex(null)
    setServerError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(
        isEnglish ? 'Enter an SNMP trap server profile name.' : '请输入 SNMP 陷阱服务器配置文件名称。'
      )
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
          ? 'An SNMP trap server profile with this name already exists.'
          : '已存在同名 SNMP 陷阱服务器配置文件。'
      )
      return
    }
    if (editor.servers.length === 0) {
      setFormError(
        isEnglish ? 'Add at least one SNMP manager.' : '请至少添加一个 SNMP 管理器。'
      )
      return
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
            ? `SNMP trap server profile “${name}” created (not yet committed).`
            : `已创建 SNMP 陷阱服务器配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `SNMP trap server profile “${name}” saved (not yet committed).`
            : `已保存 SNMP 陷阱服务器配置文件“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete SNMP Trap Server Profile' : '删除 SNMP 陷阱服务器配置文件',
      message: isEnglish
        ? `Delete SNMP trap server profile “${profileName}”?`
        : `确定删除 SNMP 陷阱服务器配置文件“${profileName}”吗？`,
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
          ? `SNMP trap server profile “${profileName}” deleted (not yet committed).`
          : `已删除 SNMP 陷阱服务器配置文件“${profileName}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Version', 'Server Name', 'SNMP Manager', 'Community', 'User']
    const lines = filteredRows.map((row) =>
      [row.profileName, row.location, row.version, row.name, row.manager, row.community, row.user]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'snmp-trap-server-profiles.csv'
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
  const serverVersion = editor?.version ?? 'V2c'
  const serverSaveDisabled =
    !serverDraft ||
    !serverDraft.name.trim() ||
    !serverDraft.manager.trim() ||
    (serverVersion === 'V2c' ? !serverDraft.community.trim() : !serverDraft.user.trim())

  return (
    <div className="page">
      <PageHeader
        eyebrow={
          isEnglish ? 'Device > Server Profiles > SNMP Trap' : '设备 > 服务器配置文件 > SNMP 陷阱'
        }
        title={isEnglish ? 'SNMP Trap Server Profiles' : 'SNMP 陷阱服务器配置文件'}
        description={
          isEnglish
            ? 'Configure SNMP trap managers for V2c communities or V3 users with authentication and privacy.'
            : '配置 SNMP 陷阱管理器：V2c 使用 Community，V3 使用用户、认证协议与隐私协议。'
        }
        actions={<Badge tone="blue">Web UI</Badge>}
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish
            ? 'Offline: editing is disabled.'
            : '当前离线：SNMP 陷阱服务器配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish
              ? 'Failed to load SNMP trap server profiles: '
              : 'SNMP 陷阱服务器配置文件读取失败：'}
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
            placeholder={
              isEnglish
                ? 'Search SNMP trap server profiles...'
                : '搜索 SNMP 陷阱服务器配置文件...'
            }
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
            icon={query ? <Search size={24} /> : <BellRing size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching server profiles'
                  : '没有匹配的服务器配置文件'
                : isEnglish
                  ? 'No SNMP trap server profiles yet'
                  : '还没有 SNMP 陷阱服务器配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile and add one or more SNMP trap managers.'
                  : '新建配置文件并添加一个或多个 SNMP 陷阱管理器。'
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
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Version' : '版本'}</th>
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
                      <td>{row.version}</td>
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
                ? 'Add SNMP Trap Server Profile'
                : '新建 SNMP 陷阱服务器配置文件'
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
                form="snmp-profile-form"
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
          <form id="snmp-profile-form" className="sp-editor" onSubmit={submitEditor}>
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
              <div className="sp-grid">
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
                <Field
                  label={isEnglish ? 'Version' : '版本'}
                  hint={
                    isEnglish
                      ? 'Changing the version clears the configured managers.'
                      : '更改版本会清空已配置的管理器。'
                  }
                >
                  <SelectInput
                    value={editor.version}
                    disabled={saving}
                    onChange={(event) => void changeVersion(event.target.value as SnmpVersion)}
                  >
                    {VERSIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
              </div>
            </section>

            <section className="sp-section">
              <div className="sp-section-head">
                <div>
                  <h3>{isEnglish ? 'SNMP Managers' : 'SNMP 管理器'}</h3>
                  <p>
                    {isEnglish
                      ? 'Enter the IP address or FQDN of the SNMP Manager.'
                      : '请输入 SNMP 管理器的 IP 地址或 FQDN。'}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={() => openServer(null)}
                  disabled={saving}
                >
                  {isEnglish ? 'Add Manager' : '添加管理器'}
                </Button>
              </div>
              {editor.servers.length === 0 ? (
                <div className="sp-note" style={{ marginTop: 0 }}>
                  {isEnglish
                    ? 'Add at least one SNMP manager to save this profile.'
                    : '请至少添加一个 SNMP 管理器后才能保存此配置文件。'}
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table sp-subtable" style={{ minWidth: 640 }}>
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Name' : '名称'}</th>
                        <th>{isEnglish ? 'SNMP Manager' : 'SNMP 管理器'}</th>
                        {editor.version === 'V2c' ? (
                          <th>Community</th>
                        ) : (
                          <>
                            <th>User</th>
                            <th>{isEnglish ? 'Auth Protocol' : '认证协议'}</th>
                            <th>{isEnglish ? 'Priv Protocol' : '隐私协议'}</th>
                          </>
                        )}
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
                          <td>{server.manager}</td>
                          {editor.version === 'V2c' ? (
                            <td>{server.community}</td>
                          ) : (
                            <>
                              <td>{server.user}</td>
                              <td>{server.authproto}</td>
                              <td>{server.privproto}</td>
                            </>
                          )}
                          <td className="sp-subtable-actions">
                            <div className="sp-inline-actions">
                              <IconButton
                                label={isEnglish ? 'Edit manager' : '编辑管理器'}
                                onClick={() => openServer(index)}
                                disabled={saving}
                              >
                                <Pencil size={14} />
                              </IconButton>
                              <IconButton
                                label={isEnglish ? 'Clone manager' : '克隆管理器'}
                                onClick={() => cloneServer(index)}
                                disabled={saving}
                              >
                                <Copy size={14} />
                              </IconButton>
                              <IconButton
                                label={isEnglish ? 'Delete manager' : '删除管理器'}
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

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="sp-note" style={{ marginTop: 0 }}>
              {isEnglish
                ? 'Unknown fields are preserved when editing.'
                : '编辑时会保留未展示的字段。'}
            </div>
          </form>
        ) : null}
      </Drawer>

      <Modal
        open={serverDraft !== null && editor !== null}
        title={
          serverIndex === null
            ? isEnglish
              ? 'Add SNMP Manager'
              : '添加 SNMP 管理器'
            : isEnglish
              ? 'Edit SNMP Manager'
              : '编辑 SNMP 管理器'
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
              form="snmp-server-form"
              disabled={serverSaveDisabled}
            >
              {isEnglish ? 'Save Manager' : '保存管理器'}
            </Button>
          </>
        }
      >
        {serverDraft ? (
          <form id="snmp-server-form" className="form-stack" onSubmit={submitServer}>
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
              <Field label={isEnglish ? 'SNMP Manager' : 'SNMP 管理器'} required>
                <TextInput
                  value={serverDraft.manager}
                  placeholder="192.168.1.20"
                  spellCheck={false}
                  onChange={(event) => updateServerDraft({ manager: event.target.value })}
                />
              </Field>
              {serverVersion === 'V2c' ? (
                <Field label="Community" required>
                  <TextInput
                    value={serverDraft.community}
                    spellCheck={false}
                    onChange={(event) => updateServerDraft({ community: event.target.value })}
                  />
                </Field>
              ) : (
                <>
                  <Field label="User" required>
                    <TextInput
                      value={serverDraft.user}
                      maxLength={31}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(event) => updateServerDraft({ user: event.target.value })}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Engine ID' : '引擎 ID'}>
                    <TextInput
                      value={serverDraft.engineid}
                      placeholder="0x..."
                      spellCheck={false}
                      onChange={(event) => updateServerDraft({ engineid: event.target.value })}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Authentication Protocol' : '认证协议'}>
                    <SelectInput
                      value={serverDraft.authproto}
                      onChange={(event) => updateServerDraft({ authproto: event.target.value })}
                    >
                      {withCurrent(AUTH_PROTOS, serverDraft.authproto).map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <Field
                    label={isEnglish ? 'Authentication Password' : '认证密码'}
                    hint={
                      isEnglish ? 'Leave blank to keep existing password.' : '留空以保留现有密码。'
                    }
                  >
                    <TextInput
                      type="password"
                      value={serverDraft.authpwd}
                      autoComplete="new-password"
                      onChange={(event) => updateServerDraft({ authpwd: event.target.value })}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Privacy Protocol' : '隐私协议'}>
                    <SelectInput
                      value={serverDraft.privproto}
                      onChange={(event) => updateServerDraft({ privproto: event.target.value })}
                    >
                      {withCurrent(PRIV_PROTOS, serverDraft.privproto).map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <Field
                    label={isEnglish ? 'Privacy Password' : '隐私密码'}
                    hint={
                      isEnglish ? 'Leave blank to keep existing password.' : '留空以保留现有密码。'
                    }
                  >
                    <TextInput
                      type="password"
                      value={serverDraft.privpwd}
                      autoComplete="new-password"
                      onChange={(event) => updateServerDraft({ privpwd: event.target.value })}
                    />
                  </Field>
                </>
              )}
            </div>
            {serverVersion === 'V3' ? (
              <div className="sp-note">
                {isEnglish
                  ? 'If either V3 password is entered, both authentication and privacy passwords must be at least 8 characters.'
                  : '如果填写任一 V3 密码，认证密码与隐私密码都必须至少 8 个字符。'}
              </div>
            ) : null}
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
