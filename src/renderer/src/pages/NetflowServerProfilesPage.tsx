import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ChartColumn,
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
import './ServerProfilesPages.css'

interface NetflowServer {
  entry: XmlElement | null
  name: string
  host: string
  port: string
}

interface NetflowRow extends NetflowServer {
  profileName: string
  location: string
  minutes: string
  packets: string
  activeTimeout: string
  enterpriseFields: boolean
  key: string
}

interface NetflowProfileData {
  name: string
  minutes: string
  packets: string
  activeTimeout: string
  enterpriseFields: boolean
  servers: NetflowServer[]
}

interface NetflowEditor {
  isNew: boolean
  originalName: string
  name: string
  minutes: string
  packets: string
  activeTimeout: string
  enterpriseFields: boolean
  servers: NetflowServer[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function emptyServer(): NetflowServer {
  return { entry: null, name: '', host: '', port: '2055' }
}

function readServer(entry: XmlElement): NetflowServer {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    host: readText(entry, 'host'),
    port: readText(entry, 'port', '2055')
  }
}

function readProfile(entry: XmlElement): NetflowProfileData {
  const rate = childOf(entry, 'template-refresh-rate')
  return {
    name: entry.attributes.name ?? '',
    minutes: readText(rate, 'minutes', '30'),
    packets: readText(rate, 'packets', '20'),
    activeTimeout: readText(entry, 'active-timeout', '5'),
    enterpriseFields: readText(entry, 'export-enterprise-fields') === 'yes',
    servers: (childOf(entry, 'server')?.children ?? [])
      .filter((child) => child.tag === 'entry')
      .map(readServer)
  }
}

function toEditor(entry: XmlElement): NetflowEditor {
  const profile = readProfile(entry)
  return {
    isNew: false,
    originalName: profile.name,
    name: profile.name,
    minutes: profile.minutes,
    packets: profile.packets,
    activeTimeout: profile.activeTimeout,
    enterpriseFields: profile.enterpriseFields,
    servers: profile.servers,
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

function applyProfile(editor: NetflowEditor): XmlElement {
  // Start from the existing (or cloned) entry so unknown children and attributes survive.
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter(
    (child) =>
      !['template-refresh-rate', 'active-timeout', 'export-enterprise-fields', 'server'].includes(
        child.tag
      )
  )
  const oldRate = childOf(editor.entry, 'template-refresh-rate')
  const rate = oldRate ? cloneElement(oldRate) : emptyElement('template-refresh-rate')
  setLeaf(rate, 'minutes', editor.minutes.trim())
  setLeaf(rate, 'packets', editor.packets.trim())
  entry.children.push(rate)
  setLeaf(entry, 'active-timeout', editor.activeTimeout.trim())
  setBool(entry, 'export-enterprise-fields', editor.enterpriseFields)
  if (editor.servers.length > 0) {
    const oldServerNode = childOf(editor.entry, 'server')
    const serverNode = oldServerNode ? cloneElement(oldServerNode) : emptyElement('server')
    serverNode.children = []
    for (const item of editor.servers) {
      const serverEntry = item.entry
        ? cloneElement(item.entry)
        : emptyElement('entry', { name: item.name.trim() })
      serverEntry.attributes.name = item.name.trim()
      setLeaf(serverEntry, 'host', item.host.trim())
      setLeaf(serverEntry, 'port', item.port.trim())
      serverNode.children.push(serverEntry)
    }
    entry.children.push(serverNode)
  }
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,31}$/.test(value)
}

function validHost(value: string): boolean {
  return /^[A-Za-z0-9:._-]+$/.test(value) && value.length <= 63
}

function validRange(value: string, min: number, max: number): boolean {
  return /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max
}

export function NetflowServerProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<NetflowEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/server-profile/netflow'
  const steps: PathStep[] = useMemo(
    () => [{ key: 'shared' }, { key: 'server-profile' }, { key: 'netflow' }],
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

  const allRows = useMemo<NetflowRow[]>(() => {
    const out: NetflowRow[] = []
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    for (const entry of sorted) {
      const profile = readProfile(entry)
      if (profile.servers.length === 0) {
        out.push({
          ...emptyServer(),
          profileName: profile.name,
          location: 'shared',
          minutes: profile.minutes,
          packets: profile.packets,
          activeTimeout: profile.activeTimeout,
          enterpriseFields: profile.enterpriseFields,
          key: `${profile.name}:__none__`
        })
      } else {
        profile.servers.forEach((server, index) => {
          out.push({
            ...server,
            profileName: profile.name,
            location: 'shared',
            minutes: profile.minutes,
            packets: profile.packets,
            activeTimeout: profile.activeTimeout,
            enterpriseFields: profile.enterpriseFields,
            key: `${profile.name}:${index}:${server.name}`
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
        row.host,
        row.port,
        row.minutes,
        row.packets,
        row.activeTimeout,
        row.enterpriseFields ? 'yes' : 'no'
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
      minutes: '30',
      packets: '20',
      activeTimeout: '5',
      enterpriseFields: false,
      servers: [],
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: NetflowRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    setEditor(
      entry
        ? toEditor(entry)
        : {
            isNew: false,
            originalName: row.profileName,
            name: row.profileName,
            minutes: row.minutes,
            packets: row.packets,
            activeTimeout: row.activeTimeout,
            enterpriseFields: row.enterpriseFields,
            servers: [],
            entry: null
          }
    )
    setFormError('')
    setDirty(false)
  }

  const cloneProfile = (row: NetflowRow): void => {
    if (offline) return
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    if (!entry) return
    const name = uniqueCopyName(
      row.profileName,
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      31
    )
    setEditor({ ...toEditor(entry), isNew: true, originalName: '', name, entry: cloneElement(entry) })
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<NetflowEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateServer = (index: number, patch: Partial<NetflowServer>): void => {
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
          ? 'Changes to this NetFlow server profile will be lost on close.'
          : '当前 NetFlow 服务器配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a NetFlow server profile name.' : '请输入 NetFlow 服务器配置文件名称。')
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
          ? 'A NetFlow server profile with this name already exists.'
          : '已存在同名 NetFlow 服务器配置文件。'
      )
      return
    }
    if (!validRange(editor.minutes.trim(), 1, 3600)) {
      setFormError(
        isEnglish
          ? 'Template refresh minutes must be 1–3600.'
          : '模板刷新分钟数必须为 1–3600。'
      )
      return
    }
    if (!validRange(editor.packets.trim(), 1, 600)) {
      setFormError(
        isEnglish ? 'Template refresh packets must be 1–600.' : '模板刷新包数必须为 1–600。'
      )
      return
    }
    if (!validRange(editor.activeTimeout.trim(), 1, 60)) {
      setFormError(
        isEnglish ? 'Active Timeout must be 1–60 minutes.' : 'Active Timeout 必须为 1–60 分钟。'
      )
      return
    }
    for (const [index, server] of editor.servers.entries()) {
      if (!server.name.trim() || !validName(server.name.trim())) {
        setFormError(
          isEnglish
            ? `Server row ${index + 1}: name is required (up to 31 safe characters).`
            : `第 ${index + 1} 个服务器：名称必填（最多 31 个安全字符）。`
        )
        return
      }
      if (!validHost(server.host.trim())) {
        setFormError(
          isEnglish
            ? `Server row ${index + 1}: enter a valid host or IP.`
            : `第 ${index + 1} 个服务器：请输入有效主机或 IP。`
        )
        return
      }
      if (!validRange(server.port.trim(), 1, 65535)) {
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
    if (editor.servers.length === 0) {
      setFormError(isEnglish ? 'Add at least one NetFlow server.' : '请至少添加一个 NetFlow 服务器。')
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
            ? `NetFlow server profile “${name}” created (not yet committed).`
            : `已创建 NetFlow 服务器配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `NetFlow server profile “${name}” saved (not yet committed).`
            : `已保存 NetFlow 服务器配置文件“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete NetFlow Server Profile' : '删除 NetFlow 服务器配置文件',
      message: isEnglish
        ? `Delete NetFlow server profile “${profileName}”?`
        : `确定删除 NetFlow 服务器配置文件“${profileName}”吗？`,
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
          xpath: `${base}/entry[@name='${profileName.replace(/'/g, '&apos;')}']`
        })
      )
      notify(
        isEnglish
          ? `NetFlow server profile “${profileName}” deleted (not yet committed).`
          : `已删除 NetFlow 服务器配置文件“${profileName}”（尚未提交）。`,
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
      'Template Minutes',
      'Template Packets',
      'Active Timeout',
      'PAN-OS Field Types',
      'Server Name',
      'Host',
      'Port'
    ]
    const lines = filteredRows.map((row) =>
      [
        row.profileName,
        row.location,
        row.minutes,
        row.packets,
        row.activeTimeout,
        row.enterpriseFields ? 'yes' : 'no',
        row.name,
        row.host,
        row.port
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
    anchor.download = 'netflow-server-profiles.csv'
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
        eyebrow={isEnglish ? 'Device > Server Profiles > NetFlow' : '设备 > 服务器配置文件 > NetFlow'}
        title={isEnglish ? 'NetFlow Server Profiles' : 'NetFlow 服务器配置文件'}
        description={
          isEnglish
            ? 'Configure NetFlow collectors, template refresh rate, active timeout and exported field types.'
            : '配置 NetFlow 收集器、模板刷新率、活动超时及导出字段类型。'
        }
        actions={<Badge tone="blue">Web UI</Badge>}
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish
            ? 'Offline: editing is disabled.'
            : '当前离线：NetFlow 服务器配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load NetFlow server profiles: ' : 'NetFlow 服务器配置文件读取失败：'}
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
            placeholder={isEnglish ? 'Search NetFlow server profiles...' : '搜索 NetFlow 服务器配置文件...'}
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
            icon={query ? <Search size={24} /> : <ChartColumn size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching server profiles'
                  : '没有匹配的服务器配置文件'
                : isEnglish
                  ? 'No NetFlow server profiles yet'
                  : '还没有 NetFlow 服务器配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile with a template refresh rate and at least one NetFlow collector.'
                  : '新建配置文件时填写模板刷新率并至少添加一个 NetFlow 收集器。'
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
              <table className="data-table" style={{ minWidth: 1200 }}>
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Packets' : '包数'}</th>
                    <th>{isEnglish ? 'Minutes' : '分钟'}</th>
                    <th>{isEnglish ? 'Active Timeout' : '活动超时'}</th>
                    <th>{isEnglish ? 'PAN-OS Field Types' : 'PAN-OS 字段类型'}</th>
                    <th>{isEnglish ? 'Server Name' : '服务器名称'}</th>
                    <th>{isEnglish ? 'Host' : '主机'}</th>
                    <th>{isEnglish ? 'Port' : '端口'}</th>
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
                      <td>{row.packets}</td>
                      <td>{row.minutes}</td>
                      <td>{row.activeTimeout}</td>
                      <td>{row.enterpriseFields ? 'yes' : 'no'}</td>
                      <td>{row.name || '—'}</td>
                      <td>{row.host || '—'}</td>
                      <td>{row.port}</td>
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
                ? 'Add NetFlow Server Profile'
                : '新建 NetFlow 服务器配置文件'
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
        width={760}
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
                form="netflow-profile-form"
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
          <form id="netflow-profile-form" className="sp-editor" onSubmit={submitEditor}>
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

            <section className="sp-section">
              <div className="sp-section-head">
                <div>
                  <h3>{isEnglish ? 'Template Refresh Rate' : '模板刷新率'}</h3>
                  <p>
                    {isEnglish
                      ? 'Control how often NetFlow template packets are refreshed.'
                      : '控制 NetFlow 模板数据包的刷新频率。'}
                  </p>
                </div>
              </div>
              <div className="sp-grid-3">
                <Field
                  label={isEnglish ? 'Minutes' : '分钟'}
                  required
                  hint={isEnglish ? '1–3600; default 30.' : '1–3600，默认 30。'}
                >
                  <TextInput
                    value={editor.minutes}
                    maxLength={4}
                    inputMode="numeric"
                    spellCheck={false}
                    onChange={(event) => updateEditor({ minutes: event.target.value })}
                  />
                </Field>
                <Field
                  label={isEnglish ? 'Packets' : '包数'}
                  required
                  hint={isEnglish ? '1–600; default 20.' : '1–600，默认 20。'}
                >
                  <TextInput
                    value={editor.packets}
                    maxLength={3}
                    inputMode="numeric"
                    spellCheck={false}
                    onChange={(event) => updateEditor({ packets: event.target.value })}
                  />
                </Field>
                <Field
                  label={isEnglish ? 'Active Timeout (min)' : '活动超时（分钟）'}
                  required
                  hint={isEnglish ? '1–60; default 5.' : '1–60，默认 5。'}
                >
                  <TextInput
                    value={editor.activeTimeout}
                    maxLength={2}
                    inputMode="numeric"
                    spellCheck={false}
                    onChange={(event) => updateEditor({ activeTimeout: event.target.value })}
                  />
                </Field>
              </div>
              <div className="sp-check-line" style={{ marginTop: 8 }}>
                <Checkbox
                  checked={editor.enterpriseFields}
                  disabled={saving}
                  label={isEnglish ? 'PAN-OS Field Types' : 'PAN-OS 字段类型'}
                  onChange={(event) => updateEditor({ enterpriseFields: event.target.checked })}
                />
              </div>
              <div className="sp-note">
                {isEnglish
                  ? 'Export PAN-OS field types (enterprise-specific NetFlow fields) instead of standard IANA fields.'
                  : '导出 PAN-OS 字段类型（企业自定义 NetFlow 字段）而不是标准 IANA 字段。'}
              </div>
            </section>

            <section className="sp-section">
              <div className="sp-section-head">
                <div>
                  <h3>{isEnglish ? 'Servers' : '服务器'}</h3>
                  <p>
                    {isEnglish
                      ? 'Enter the IP address or FQDN of the NetFlow server.'
                      : '请输入 NetFlow 服务器的 IP 地址或 FQDN。'}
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
                    ? 'Add at least one NetFlow server to save this profile.'
                    : '请至少添加一个 NetFlow 服务器后才能保存此配置文件。'}
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table sp-subtable" style={{ minWidth: 520 }}>
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Name' : '名称'}</th>
                        <th>{isEnglish ? 'NetFlow Server' : 'NetFlow 服务器'}</th>
                        <th>{isEnglish ? 'Port' : '端口'}</th>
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
                              value={server.host}
                              placeholder="192.168.1.20"
                              spellCheck={false}
                              aria-label={
                                isEnglish
                                  ? `Server ${index + 1} host`
                                  : `第 ${index + 1} 个服务器主机`
                              }
                              onChange={(event) =>
                                updateServer(index, { host: event.target.value })
                              }
                            />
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

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="sp-note" style={{ marginTop: 0 }}>
              {isEnglish
                ? 'Unknown fields are preserved when editing.'
                : '编辑时会保留未展示的字段。'}
            </div>
          </form>
        ) : null}
      </Drawer>
    </div>
  )
}
