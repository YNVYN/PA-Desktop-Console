import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, FileDown, Pencil, Plus, RefreshCw, Search, Server, Trash2 } from 'lucide-react'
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
import './InterfaceMgmtProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const BOOL_FIELDS = [
  { key: 'http', label: 'HTTP' },
  { key: 'https', label: 'HTTPS' },
  { key: 'telnet', label: 'Telnet' },
  { key: 'ssh', label: 'SSH' },
  { key: 'ping', label: 'Ping' },
  { key: 'http-ocsp', label: 'HTTP OCSP' },
  { key: 'snmp', label: 'SNMP' },
  { key: 'response-pages', label: 'Response Pages' },
  { key: 'userid-service', label: 'User-ID' },
  { key: 'userid-syslog-listener-ssl', label: 'User-ID Syslog Listener-SSL' },
  { key: 'userid-syslog-listener-udp', label: 'User-ID Syslog Listener-UDP' }
] as const

type BoolKey = (typeof BOOL_FIELDS)[number]['key']

type IfMgmtRow = {
  entry: XmlElement
  key: string
  name: string
  flags: Record<string, boolean>
  permittedIps: string[]
}

type IfMgmtEditor = {
  isNew: boolean
  originalName: string
  name: string
  flags: Record<string, boolean>
  permittedIps: string[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || ''
}

function emptyFlags(): Record<string, boolean> {
  return Object.fromEntries(BOOL_FIELDS.map((field) => [field.key, false]))
}

function readPermitted(entry: XmlElement): string[] {
  return (childOf(entry, 'permitted-ip')?.children ?? [])
    .filter((child) => child.tag === 'entry' && child.attributes.name)
    .map((child) => child.attributes.name ?? '')
}

function readRow(entry: XmlElement): IfMgmtRow {
  const flags: Record<string, boolean> = {}
  for (const field of BOOL_FIELDS) flags[field.key] = readText(entry, field.key) === 'yes'
  return {
    entry,
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    flags,
    permittedIps: readPermitted(entry)
  }
}

function toEditor(row: IfMgmtRow): IfMgmtEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    flags: { ...row.flags },
    permittedIps: [...row.permittedIps],
    entry: cloneElement(row.entry)
  }
}

function setBool(entry: XmlElement, tag: string, value: boolean): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = 'yes'
  entry.children.push(node)
}

function replaceChild(parent: XmlElement, tag: string, node: XmlElement | null): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (node) parent.children.push(node)
}

function applyProfile(editor: IfMgmtEditor): XmlElement {
  const name = editor.name.trim()
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.originalName || name })
  entry.attributes.name = name
  for (const field of BOOL_FIELDS) setBool(entry, field.key, Boolean(editor.flags[field.key]))

  const permitted = editor.permittedIps.map((ip) => ip.trim()).filter(Boolean)
  const existing = childOf(entry, 'permitted-ip')
  if (permitted.length > 0) {
    const list = existing ? cloneElement(existing) : emptyElement('permitted-ip')
    const nonEntries = list.children.filter((child) => child.tag !== 'entry')
    const existingEntries = list.children.filter((child) => child.tag === 'entry')
    const nextEntries = permitted.map((ip) => {
      const match = existingEntries.find((child) => child.attributes.name === ip)
      const item = match ? cloneElement(match) : emptyElement('entry')
      item.attributes.name = ip
      return item
    })
    list.children = [...nonEntries, ...nextEntries]
    replaceChild(entry, 'permitted-ip', list)
  } else if (existing) {
    const list = cloneElement(existing)
    list.children = list.children.filter((child) => child.tag !== 'entry')
    replaceChild(entry, 'permitted-ip', list.children.length > 0 ? list : null)
  }
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,31}$/.test(value)
}

function validIp(value: string): boolean {
  return /^[0-9a-fA-F:.]+(\/\d{1,3})?$/.test(value) && value.length <= 63
}

function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

export function InterfaceMgmtProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/interface-management-profile`
  const steps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'profiles' },
      { key: 'interface-management-profile' }
    ],
    []
  )

  const [entries, setEntries] = useState<IfMgmtRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<IfMgmtEditor | null>(null)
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
        row.permittedIps.join(' '),
        BOOL_FIELDS.filter((field) => row.flags[field.key])
          .map((field) => field.label)
          .join(' ')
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
      flags: emptyFlags(),
      permittedIps: [],
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: IfMgmtRow): void => {
    setEditor(toEditor(row))
    setFormError('')
    setDirty(false)
  }

  const copyRow = (row: IfMgmtRow): void => {
    if (offline) return
    const name = uniqueCopyName(
      row.name,
      entries.map((item) => item.name).filter(Boolean),
      31
    )
    setEditor({
      isNew: true,
      originalName: '',
      name,
      flags: { ...row.flags },
      permittedIps: [...row.permittedIps],
      entry: cloneElement(row.entry)
    })
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<IfMgmtEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const toggleFlag = (key: BoolKey, value: boolean): void => {
    if (!editor) return
    updateEditor({ flags: { ...editor.flags, [key]: value } })
  }

  const updatePermitted = (index: number, value: string): void => {
    if (!editor) return
    updateEditor({
      permittedIps: editor.permittedIps.map((item, idx) => (idx === index ? value : item))
    })
  }

  const addPermitted = (): void => {
    if (!editor) return
    updateEditor({ permittedIps: [...editor.permittedIps, ''] })
  }

  const removePermitted = (index: number): void => {
    if (!editor) return
    updateEditor({ permittedIps: editor.permittedIps.filter((_, idx) => idx !== index) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this interface management profile will be lost on close.'
          : '当前接口管理配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(
        isEnglish
          ? 'Enter an interface management profile name.'
          : '请输入接口管理配置文件名称。'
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
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(
        isEnglish
          ? 'An interface management profile with this name already exists.'
          : '已存在同名接口管理配置文件。'
      )
      return
    }
    const permitted = editor.permittedIps.map((ip) => ip.trim()).filter(Boolean)
    if (permitted.some((ip) => !validIp(ip))) {
      setFormError(
        isEnglish
          ? 'Each permitted IP must be an IPv4/IPv6 address or prefix.'
          : '每个允许的 IP 必须是 IPv4/IPv6 地址或前缀。'
      )
      return
    }
    if (new Set(permitted).size !== permitted.length) {
      setFormError(
        isEnglish ? 'Permitted IP addresses must be unique.' : '允许的 IP 地址必须唯一。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyProfile({ ...editor, permittedIps: permitted })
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
            ? `Interface management profile “${name}” created (not yet committed).`
            : `已创建接口管理配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `Interface management profile “${name}” saved (not yet committed).`
            : `已保存接口管理配置文件“${name}”（尚未提交）。`,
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

  const removeRow = async (row: IfMgmtRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Interface Management Profile' : '删除接口管理配置文件',
      message: isEnglish
        ? `Delete interface management profile “${row.name}”?`
        : `确定删除接口管理配置文件“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? [
            'Deletion is written to the candidate configuration and takes effect after commit.',
            'Interface management profiles may be referenced by interfaces.'
          ]
        : ['删除会写入候选配置，提交后生效。', '接口管理配置文件可能被接口引用。'],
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
          ? `Interface management profile “${row.name}” deleted (not yet committed).`
          : `已删除接口管理配置文件“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', ...BOOL_FIELDS.map((field) => field.label), 'Permitted IP Addresses']
    const lines = rows.map((row) =>
      [
        row.name,
        ...BOOL_FIELDS.map((field) => (row.flags[field.key] ? 'yes' : 'no')),
        row.permittedIps.join('; ')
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
    anchor.download = 'interface-management-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page ifmgmt-page">
      <PageHeader
        eyebrow={
          isEnglish
            ? 'Network > Network Profiles > Interface Mgmt'
            : '网络 > 网络配置文件 > 接口管理'
        }
        title={isEnglish ? 'Interface Mgmt' : '接口管理'}
        description={
          isEnglish
            ? 'Control which management services (HTTP, HTTPS, SSH, ping and others) are available on interfaces, and restrict management access to permitted IP addresses.'
            : '控制接口上可用的管理服务（HTTP、HTTPS、SSH、Ping 等），并限制允许访问的 IP 地址。'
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
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：接口管理配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish
            ? 'Failed to load interface management profiles: '
            : '接口管理配置文件读取失败：'}
          {error}
          <button type="button" className="text-link ifmgmt-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel ifmgmt-panel">
        <div className="panel-toolbar ifmgmt-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish ? 'Search name, service or permitted IP...' : '搜索名称、服务或允许的 IP...'
            }
          />
          <div className="toolbar-meta ifmgmt-toolbar-meta">
            {query ? (
              <Badge tone="blue">{isEnglish ? `${total} matched` : `筛选出 ${total} 条`}</Badge>
            ) : (
              <span>{isEnglish ? `${total} total` : `共 ${total} 条`}</span>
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
              {isEnglish ? 'Add Profile' : '新建配置文件'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <Server size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching interface management profiles'
                  : '没有匹配的接口管理配置文件'
                : isEnglish
                  ? 'No interface management profiles yet'
                  : '还没有接口管理配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile to enable management services and permit management source IP subnets.'
                  : '新建配置文件即可启用管理服务并限制管理访问来源 IP 网段。'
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
                  {isEnglish ? 'Add Profile' : '新建配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table ifmgmt-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    {BOOL_FIELDS.map((field) => (
                      <th key={field.key}>{field.label}</th>
                    ))}
                    <th>{isEnglish ? 'Permitted IP Addresses' : '允许的 IP 地址'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          title={row.name}
                          onClick={() => openEdit(row)}
                          disabled={loading}
                        >
                          {row.name}
                        </button>
                      </td>
                      {BOOL_FIELDS.map((field) => (
                        <td key={field.key}>
                          <Badge tone={row.flags[field.key] ? 'green' : 'neutral'}>
                            {row.flags[field.key]
                              ? isEnglish
                                ? 'Yes'
                                : '是'
                              : isEnglish
                                ? 'No'
                                : '否'}
                          </Badge>
                        </td>
                      ))}
                      <td>
                        {row.permittedIps.length > 0 ? (
                          <span className="ifmgmt-ip-cell">{row.permittedIps.join(', ')}</span>
                        ) : (
                          <span className="muted">—</span>
                        )}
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
                ? 'Add Interface Management Profile'
                : '新建接口管理配置文件'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑接口管理配置文件“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={680}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="ifmgmt-editor-footer">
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
                {isEnglish ? 'Save Profile' : '保存配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="ifmgmt-editor">
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              hint={
                isEnglish
                  ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters.'
                  : '支持字母、数字、点、下划线和短横线，最多 31 个字符。'
              }
            >
              <TextInput
                value={editor.name}
                autoFocus={editor.isNew}
                disabled={!editor.isNew}
                maxLength={31}
                spellCheck={false}
                autoComplete="off"
                placeholder={isEnglish ? 'for example MGMT-PROFILE' : '例如 MGMT-PROFILE'}
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>

            <section className="ifmgmt-section">
              <div className="ifmgmt-section-head">
                <h3>{isEnglish ? 'Administrative Management Services' : '管理服务'}</h3>
              </div>
              <div className="ifmgmt-boolean-grid">
                {BOOL_FIELDS.slice(0, 4).map((field) => (
                  <Checkbox
                    key={field.key}
                    checked={Boolean(editor.flags[field.key])}
                    label={field.label}
                    onChange={(event) => toggleFlag(field.key, event.target.checked)}
                  />
                ))}
              </div>
            </section>

            <section className="ifmgmt-section">
              <div className="ifmgmt-section-head">
                <h3>{isEnglish ? 'Network Services' : '网络服务'}</h3>
              </div>
              <div className="ifmgmt-boolean-grid">
                {BOOL_FIELDS.slice(4).map((field) => (
                  <Checkbox
                    key={field.key}
                    checked={Boolean(editor.flags[field.key])}
                    label={field.label}
                    onChange={(event) => toggleFlag(field.key, event.target.checked)}
                  />
                ))}
              </div>
            </section>

            <section className="ifmgmt-section">
              <div className="ifmgmt-section-head">
                <div>
                  <h3>{isEnglish ? 'Permitted IP Addresses' : '允许的 IP 地址'}</h3>
                  <p>
                    {isEnglish
                      ? 'Ex. IPv4 192.168.1.1 or 192.168.1.0/24, IPv6 2001:db8:123:1::1 or 2001:db8:123:1::/64.'
                      : '例如 IPv4 192.168.1.1 或 192.168.1.0/24，IPv6 2001:db8:123:1::1 或 2001:db8:123:1::/64。'}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={addPermitted}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              </div>
              <div className="ifmgmt-ip-list">
                {editor.permittedIps.length === 0 ? (
                  <div className="ifmgmt-ip-empty">
                    {isEnglish
                      ? 'No permitted IP addresses. Leave empty to allow management from any source.'
                      : '尚未配置允许的 IP 地址；留空表示不限制管理来源。'}
                  </div>
                ) : (
                  editor.permittedIps.map((ip, index) => (
                    <div className="ifmgmt-ip-row" key={index}>
                      <TextInput
                        value={ip}
                        placeholder="192.168.1.0/24"
                        spellCheck={false}
                        aria-label={isEnglish ? `Permitted IP ${index + 1}` : `允许的 IP ${index + 1}`}
                        onChange={(event) => updatePermitted(index, event.target.value)}
                      />
                      <IconButton
                        label={isEnglish ? 'Remove permitted IP' : '移除允许的 IP'}
                        tone="danger"
                        onClick={() => removePermitted(index)}
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </div>
                  ))
                )}
              </div>
            </section>

            <div className="ifmgmt-editor-note">
              {isEnglish
                ? 'Only the candidate configuration is changed; unknown PAN-OS fields are preserved.'
                : '仅写入候选配置；未识别的 PAN-OS 字段会被保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
