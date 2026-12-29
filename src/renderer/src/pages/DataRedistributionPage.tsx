import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowUp,
  FileDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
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
import { usePagedList } from '../lib/use-paged-list'
import {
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
import './DataRedistributionPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type MainTab = 'agents' | 'clients' | 'collector' | 'include'
type AgentMode = 'serial-number' | 'host-port'

interface AgentRow {
  key: string
  name: string
  entry: XmlElement
  enabled: boolean
  mode: AgentMode
  serial: string
  host: string
  port: string
  collector: string
  ldapProxy: string
  hip: boolean
  ipUserMappings: boolean
  ipTags: boolean
  quarantineList: boolean
  userTags: boolean
}

interface AgentEditor {
  isNew: boolean
  originalName: string
  name: string
  enabled: boolean
  mode: AgentMode
  serial: string
  host: string
  port: string
  collector: string
  ldapProxy: string
  secret: string
  hip: boolean
  ipUserMappings: boolean
  ipTags: boolean
  quarantineList: boolean
  userTags: boolean
}

interface IncludeRow {
  key: string
  name: string
  entry: XmlElement
  enabled: boolean
  type: string
  network: string
}

interface IncludeEditor {
  isNew: boolean
  originalName: string
  name: string
  enabled: boolean
  type: string
  network: string
}

interface Paths {
  agents: string
  agentsSteps: PathStep[]
  collector: string
  collectorSteps: PathStep[]
  iptag: string
  iptagSteps: PathStep[]
  ipuser: string
  ipuserSteps: PathStep[]
}

function pathsFor(vsys: string): Paths {
  const prefix = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys.replace(/'/g, '&apos;')}']`
  const base: PathStep[] = [
    { key: 'devices' },
    { key: 'entry', name: DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsys }
  ]
  return {
    agents: `${prefix}/redistribution-agent`,
    agentsSteps: [...base, { key: 'redistribution-agent' }],
    collector: `${prefix}/redistribution-collector`,
    collectorSteps: [...base, { key: 'redistribution-collector' }],
    iptag: `${prefix}/iptag-include-exclude-list/include-exclude-network`,
    iptagSteps: [
      ...base,
      { key: 'iptag-include-exclude-list' },
      { key: 'include-exclude-network' }
    ],
    ipuser: `${prefix}/ipuser-include-exclude-list/include-exclude-network`,
    ipuserSteps: [
      ...base,
      { key: 'ipuser-include-exclude-list' },
      { key: 'include-exclude-network' }
    ]
  }
}

function readAgents(node: XmlElement | null): AgentRow[] {
  return (node?.children ?? [])
    .filter(
      (child): child is XmlElement =>
        child.tag === 'entry' && Boolean(child.attributes.name)
    )
    .map((entry) => {
      const name = entry.attributes.name ?? ''
      const hostPort = childOf(entry, 'host-port')
      return {
        key: name,
        name,
        entry,
        enabled: readText(entry, 'disabled') !== 'yes',
        mode: hostPort ? 'host-port' : 'serial-number',
        serial: readText(entry, 'serial-number'),
        host: readText(hostPort, 'host'),
        port: readText(hostPort, 'port'),
        collector: readText(hostPort, 'collectorname'),
        ldapProxy: readText(hostPort, 'ldap-proxy'),
        hip: readText(entry, 'hip') === 'yes',
        ipUserMappings: readText(entry, 'ip-user-mappings') === 'yes',
        ipTags: readText(entry, 'ip-tags') === 'yes',
        quarantineList: readText(entry, 'quarantine-list') === 'yes',
        userTags: readText(entry, 'user-tags') === 'yes'
      }
    })
}

function readInclude(node: XmlElement | null): IncludeRow[] {
  return (node?.children ?? [])
    .filter(
      (child): child is XmlElement =>
        child.tag === 'entry' && Boolean(child.attributes.name)
    )
    .map((entry) => {
      const name = entry.attributes.name ?? ''
      return {
        key: name,
        name,
        entry,
        enabled: readText(entry, 'disabled') !== 'yes',
        type: readText(entry, 'discovery') === 'exclude' ? 'exclude' : 'include',
        network: readText(entry, 'network-address')
      }
    })
}

function buildAgent(editor: AgentEditor, original: XmlElement | null): XmlElement {
  const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
  const entry = original ? cloneElement(original) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  setYesNo(entry, 'disabled', !editor.enabled)
  setYesNo(entry, 'hip', editor.hip)
  setYesNo(entry, 'ip-user-mappings', editor.ipUserMappings)
  setYesNo(entry, 'ip-tags', editor.ipTags)
  setYesNo(entry, 'quarantine-list', editor.quarantineList)
  setYesNo(entry, 'user-tags', editor.userTags)
  if (editor.mode === 'serial-number') {
    entry.children = entry.children.filter((child) => child.tag !== 'host-port')
    setLeaf(entry, 'serial-number', editor.serial)
  } else {
    entry.children = entry.children.filter((child) => child.tag !== 'serial-number')
    const current = childOf(entry, 'host-port')
    const hostPort = current ? cloneElement(current) : emptyElement('host-port')
    setLeaf(hostPort, 'host', editor.host)
    setLeaf(hostPort, 'port', editor.port)
    setLeaf(hostPort, 'collectorname', editor.collector)
    setLeaf(hostPort, 'ldap-proxy', editor.ldapProxy)
    if (editor.secret) setLeaf(hostPort, 'secret', editor.secret)
    entry.children = entry.children.filter((child) => child.tag !== 'host-port')
    entry.children.push(hostPort)
  }
  return entry
}

function buildInclude(editor: IncludeEditor, original: XmlElement | null): XmlElement {
  const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
  const entry = original ? cloneElement(original) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  setYesNo(entry, 'disabled', !editor.enabled)
  setLeaf(entry, 'discovery', editor.type)
  setLeaf(entry, 'network-address', editor.network)
  return entry
}

function AgentsPanel({
  paths,
  isEnglish
}: {
  paths: Paths
  isEnglish: boolean
}): JSX.Element {
  const { offline, notify, confirm } = useApp()
  const [rows, setRows] = useState<AgentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [editor, setEditor] = useState<AgentEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setVersion((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: paths.agents })
        )
        if (cancelled) return
        setRows(readAgents(parseConfigResponse(result.raw, paths.agentsSteps)))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setRows([])
        else {
          setError(messageOf(loadError))
          setRows([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [paths.agents, paths.agentsSteps, version])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter(
      (row) =>
        !needle ||
        [row.name, row.serial, row.host, row.collector, row.ldapProxy]
          .join(' ')
          .toLowerCase()
          .includes(needle)
    )
  }, [rows, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(visible, query)
  const selectedRows = useMemo(
    () => visible.filter((row) => selected.has(row.key)),
    [visible, selected]
  )
  const allSelected = visible.length > 0 && visible.every((row) => selected.has(row.key))
  const someSelected = visible.some((row) => selected.has(row.key))
  const pageSelected = pageItems.length > 0 && pageItems.every((row) => selected.has(row.key))
  const pageSomeSelected = pageItems.some((row) => selected.has(row.key))

  const setFilteredSelected = (checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current)
      for (const row of visible) {
        if (checked) next.add(row.key)
        else next.delete(row.key)
      }
      return next
    })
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
  const clearSelection = (): void => setSelected(new Set())

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      enabled: true,
      mode: 'serial-number',
      serial: '',
      host: '',
      port: '3978',
      collector: '',
      ldapProxy: '',
      secret: '',
      hip: false,
      ipUserMappings: false,
      ipTags: false,
      quarantineList: false,
      userTags: false
    })
    setFormError('')
  }

  const openEdit = (row: AgentRow): void => {
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      enabled: row.enabled,
      mode: row.mode,
      serial: row.serial,
      host: row.host,
      port: row.port,
      collector: row.collector,
      ldapProxy: row.ldapProxy,
      secret: '',
      hip: row.hip,
      ipUserMappings: row.ipUserMappings,
      ipTags: row.ipTags,
      quarantineList: row.quarantineList,
      userTags: row.userTags
    })
    clearSelection()
    setFormError('')
  }

  const update = (patch: Partial<AgentEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
  }

  const closeEditor = (): void => {
    setEditor(null)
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
      rows.some(
        (row) =>
          row.name === name &&
          (editor.isNew || name !== editor.originalName)
      )
    ) {
      setFormError(
        isEnglish
          ? 'An agent with this name already exists.'
          : '已存在同名代理。'
      )
      return
    }
    if (editor.mode === 'host-port' && !editor.host.trim()) {
      setFormError(
        isEnglish
          ? 'Host is required for Host and Port mode.'
          : 'Host and Port 模式必须填写 Host。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const original = editor.isNew
        ? null
        : rows.find((row) => row.name === editor.originalName)?.entry ?? null
      const entry = buildAgent(editor, original)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: paths.agents, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: entryXPath(paths.agents, editor.originalName),
                element: serializeElement(entry)
              }
        )
      )
      setEditor(null)
      reload()
      notify(
        isEnglish
          ? 'Data redistribution agent saved.'
          : '数据再分发代理已保存（尚未提交）。',
        'success'
      )
    } catch (saveError) {
      setFormError(messageOf(saveError))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete' : '删除',
      message: isEnglish
        ? `Delete ${selectedRows.length} agent(s)?`
        : `确定删除选中的 ${selectedRows.length} 个代理吗？`,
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
            xpath: entryXPath(paths.agents, row.name)
          })
        )
      }
      clearSelection()
      reload()
    } catch (deleteError) {
      notify(messageOf(deleteError), 'error')
    } finally {
      setDeleting(false)
    }
  }

  const exportCsv = (): void => {
    downloadCsv(
      'data-redistribution-agents.csv',
      [
        'Name',
        'Serial Number',
        'Host',
        'Port',
        'Collector Name',
        'LDAP Proxy',
        'HIP',
        'IP User Mappings',
        'IP Tags',
        'Quarantine List',
        'User Tags'
      ],
      visible.map((row) => [
        row.name,
        row.serial,
        row.host,
        row.port,
        row.collector,
        row.ldapProxy,
        row.hip ? 'yes' : 'no',
        row.ipUserMappings ? 'yes' : 'no',
        row.ipTags ? 'yes' : 'no',
        row.quarantineList ? 'yes' : 'no',
        row.userTags ? 'yes' : 'no'
      ])
    )
  }

  const stats = (): void => {
    notify(
      isEnglish
        ? 'Agent statistics are runtime data and are shown only in the original Web UI.'
        : '代理统计属于设备运行数据，请在原版 Web UI 查看。',
      'info'
    )
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && rows.length === 0 && !error

  return (
    <>
      <section className="panel dr-panel">
        <div className="panel-toolbar dr-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search agents...'
                : '搜索代理...'
            }
          />
          <div className="toolbar-meta dr-toolbar-meta">
            {query ? (
              <span>{isEnglish ? `${total} matched` : `筛选出 ${total} 条`}</span>
            ) : (
              <span>{isEnglish ? `${total} agent(s)` : `共 ${total} 个代理`}</span>
            )}
            <Button
              size="sm"
              variant="primary"
              icon={<Plus size={15} />}
              onClick={openCreate}
              disabled={offline}
            >
              {isEnglish ? 'Add' : '添加'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={visible.length === 0}
            >
              PDF/CSV
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<Activity size={15} />}
              onClick={stats}
            >
              {isEnglish ? 'Agent Statistics' : '代理统计'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Refresh Connected' : '刷新已连接'}
            </Button>
          </div>
        </div>

        {error ? (
          <div className="dr-panel-notice">
            <Notice tone="danger">
              {isEnglish ? 'Failed to load agents: ' : '代理读取失败：'}
              {error}
            </Notice>
          </div>
        ) : null}

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Activity size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching agents'
                  : '没有匹配的代理'
                : isEnglish
                  ? 'No data redistribution agents'
                  : '还没有数据再分发代理'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add an agent to send IP-Tag and IP-User data to a collector.'
                  : '添加代理，将 IP 标签和 IP 用户数据发送到收集器。'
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
                label={isEnglish ? `Select all (${visible.length})` : `全选（${visible.length}）`}
                ariaLabel={isEnglish ? 'Select all agents' : '全选代理'}
                onChange={setFilteredSelected}
              />
              <span className="bulk-count">
                {isEnglish
                  ? `${selectedRows.length} selected`
                  : `已选 ${selectedRows.length} 项`}
              </span>
              {selectedRows.length > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={clearSelection}
                  disabled={deleting}
                >
                  {isEnglish ? 'Clear selection' : '清除选择'}
                </Button>
              ) : null}
              <div className="bulk-actions">
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={15} />}
                  onClick={() => void remove()}
                  disabled={offline || selectedRows.length === 0 || deleting}
                  loading={deleting}
                >
                  {isEnglish ? 'Delete selected' : '删除所选'}
                </Button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table bulk-table dr-agents-table">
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
                    <th style={{ width: '150px' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '70px' }}>{isEnglish ? 'Enabled' : '启用'}</th>
                    <th style={{ width: '130px' }}>{isEnglish ? 'Serial Number' : '序列号'}</th>
                    <th style={{ width: '140px' }}>{isEnglish ? 'Host' : '主机'}</th>
                    <th style={{ width: '64px' }}>{isEnglish ? 'Port' : '端口'}</th>
                    <th style={{ width: '130px' }}>{isEnglish ? 'Collector Name' : '收集器名称'}</th>
                    <th style={{ width: '96px' }}>{isEnglish ? 'LDAP Proxy' : 'LDAP 代理'}</th>
                    <th style={{ width: '52px' }}>HIP</th>
                    <th style={{ width: '120px' }}>{isEnglish ? 'IP User Mappings' : 'IP 用户映射'}</th>
                    <th style={{ width: '84px' }}>{isEnglish ? 'IP Tags' : 'IP 标签'}</th>
                    <th style={{ width: '116px' }}>{isEnglish ? 'Quarantine List' : '隔离列表'}</th>
                    <th style={{ width: '88px' }}>{isEnglish ? 'User Tags' : '用户标签'}</th>
                    <th style={{ width: '86px' }}>{isEnglish ? 'Connected' : '已连接'}</th>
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
                      <td>
                        <Checkbox
                          checked={row.enabled}
                          disabled
                          readOnly
                          aria-label={isEnglish ? 'Enabled' : '启用'}
                        />
                      </td>
                      <td>{row.serial || '—'}</td>
                      <td>{row.host || '—'}</td>
                      <td>{row.port || '—'}</td>
                      <td>{row.collector || '—'}</td>
                      <td>{row.ldapProxy || '—'}</td>
                      <td>
                        <Checkbox
                          checked={row.hip}
                          disabled
                          readOnly
                          aria-label="HIP"
                        />
                      </td>
                      <td>
                        <Checkbox
                          checked={row.ipUserMappings}
                          disabled
                          readOnly
                          aria-label={isEnglish ? 'IP User Mappings' : 'IP 用户映射'}
                        />
                      </td>
                      <td>
                        <Checkbox
                          checked={row.ipTags}
                          disabled
                          readOnly
                          aria-label={isEnglish ? 'IP Tags' : 'IP 标签'}
                        />
                      </td>
                      <td>
                        <Checkbox
                          checked={row.quarantineList}
                          disabled
                          readOnly
                          aria-label={isEnglish ? 'Quarantine List' : '隔离列表'}
                        />
                      </td>
                      <td>
                        <Checkbox
                          checked={row.userTags}
                          disabled
                          readOnly
                          aria-label={isEnglish ? 'User Tags' : '用户标签'}
                        />
                      </td>
                      <td className="muted">—</td>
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
        title={
          isEnglish
            ? editor?.isNew
              ? 'Add a Data Redistribution Agent'
              : 'Data Redistribution Agent'
            : editor?.isNew
              ? '添加数据再分发代理'
              : '数据再分发代理'
        }
        width={680}
        onClose={closeEditor}
        footer={
          <>
            <Button onClick={closeEditor} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="dr-agent-form"
              loading={saving}
              disabled={saving || offline || !editor}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="dr-agent-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field label={isEnglish ? 'Name' : '名称'} required>
              <TextInput
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={63}
                spellCheck={false}
                autoFocus={editor.isNew}
                onChange={(event) => update({ name: event.target.value })}
              />
            </Field>
            <Checkbox
              checked={editor.enabled}
              disabled={saving}
              onChange={(event) => update({ enabled: event.target.checked })}
              label={isEnglish ? 'Enabled' : '启用'}
            />
            <Field label={isEnglish ? 'Add an Agent Using' : '添加代理方式'}>
              <div
                className="dr-radio-row"
                role="radiogroup"
                aria-label={isEnglish ? 'Add an Agent Using' : '添加代理方式'}
              >
                <label className="dr-radio">
                  <input
                    type="radio"
                    name="dr-agent-mode"
                    checked={editor.mode === 'serial-number'}
                    disabled={saving}
                    onChange={() => update({ mode: 'serial-number' })}
                  />
                  <span>{isEnglish ? 'Serial Number' : '序列号'}</span>
                </label>
                <label className="dr-radio">
                  <input
                    type="radio"
                    name="dr-agent-mode"
                    checked={editor.mode === 'host-port'}
                    disabled={saving}
                    onChange={() => update({ mode: 'host-port' })}
                  />
                  <span>{isEnglish ? 'Host and Port' : '主机和端口'}</span>
                </label>
              </div>
            </Field>
            {editor.mode === 'serial-number' ? (
              <Field label={isEnglish ? 'Serial Number' : '序列号'}>
                <TextInput
                  value={editor.serial}
                  placeholder={isEnglish ? 'None' : '无'}
                  spellCheck={false}
                  disabled={saving}
                  onChange={(event) => update({ serial: event.target.value })}
                />
              </Field>
            ) : (
              <>
                <Field label={isEnglish ? 'Host' : '主机'}>
                  <TextInput
                    value={editor.host}
                    spellCheck={false}
                    disabled={saving}
                    onChange={(event) => update({ host: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Port' : '端口'}>
                  <TextInput
                    value={editor.port}
                    inputMode="numeric"
                    disabled={saving}
                    onChange={(event) =>
                      update({ port: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
                <Field label={isEnglish ? 'Collector Name' : '收集器名称'}>
                  <TextInput
                    value={editor.collector}
                    spellCheck={false}
                    disabled={saving}
                    onChange={(event) => update({ collector: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'LDAP Proxy' : 'LDAP 代理'}>
                  <TextInput
                    value={editor.ldapProxy}
                    spellCheck={false}
                    disabled={saving}
                    onChange={(event) => update({ ldapProxy: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Secret' : '密钥'}>
                  <TextInput
                    type="password"
                    value={editor.secret}
                    autoComplete="new-password"
                    disabled={saving}
                    placeholder={
                      editor.isNew
                        ? undefined
                        : isEnglish
                          ? 'Leave blank to keep current secret'
                          : '留空保持当前密钥'
                    }
                    onChange={(event) => update({ secret: event.target.value })}
                  />
                </Field>
              </>
            )}
            <fieldset className="dr-fieldset">
              <legend>{isEnglish ? 'Data type' : '数据类型'}</legend>
              <div className="dr-check-grid">
                <Checkbox
                  checked={editor.ipUserMappings}
                  disabled={saving}
                  onChange={(event) => update({ ipUserMappings: event.target.checked })}
                  label={isEnglish ? 'IP User Mappings' : 'IP 用户映射'}
                />
                <Checkbox
                  checked={editor.hip}
                  disabled={saving}
                  onChange={(event) => update({ hip: event.target.checked })}
                  label="HIP"
                />
                <Checkbox
                  checked={editor.ipTags}
                  disabled={saving}
                  onChange={(event) => update({ ipTags: event.target.checked })}
                  label={isEnglish ? 'IP Tags' : 'IP 标签'}
                />
                <Checkbox
                  checked={editor.quarantineList}
                  disabled={saving}
                  onChange={(event) => update({ quarantineList: event.target.checked })}
                  label={isEnglish ? 'Quarantine List' : '隔离列表'}
                />
                <Checkbox
                  checked={editor.userTags}
                  disabled={saving}
                  onChange={(event) => update({ userTags: event.target.checked })}
                  label={isEnglish ? 'User Tags' : '用户标签'}
                />
              </div>
            </fieldset>
          </form>
        ) : null}
      </Modal>
    </>
  )
}

function IncludePanel({
  paths,
  section,
  isEnglish
}: {
  paths: Paths
  section: 'iptag' | 'ipuser'
  isEnglish: boolean
}): JSX.Element {
  const { offline, notify, confirm } = useApp()
  const base = section === 'iptag' ? paths.iptag : paths.ipuser
  const steps = section === 'iptag' ? paths.iptagSteps : paths.ipuserSteps
  const [rows, setRows] = useState<IncludeRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [editor, setEditor] = useState<IncludeEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setVersion((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: base })
        )
        if (cancelled) return
        setRows(readInclude(parseConfigResponse(result.raw, steps)))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setRows([])
        else {
          setError(messageOf(loadError))
          setRows([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [base, steps, version])

  const selectedRows = useMemo(
    () => rows.filter((row) => selected.has(row.key)),
    [rows, selected]
  )
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.key))
  const someSelected = rows.some((row) => selected.has(row.key))
  const selectedIndex =
    selectedRows.length === 1 ? rows.findIndex((row) => row.key === selectedRows[0].key) : -1
  const title =
    section === 'iptag'
      ? isEnglish
        ? 'Include/Exclude Networks IP-Tag'
        : '包括/排除网络 IP 标记'
      : isEnglish
        ? 'Include/Exclude Networks IP-User'
        : '包括/排除网络 IP 用户'

  const setFilteredSelected = (checked: boolean): void => {
    setSelected(checked ? new Set(rows.map((row) => row.key)) : new Set())
  }
  const setRowSelected = (name: string, checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(name)
      else next.delete(name)
      return next
    })
  }

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      enabled: true,
      type: 'include',
      network: ''
    })
    setFormError('')
  }
  const openEdit = (row: IncludeRow): void => {
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      enabled: row.enabled,
      type: row.type,
      network: row.network
    })
    setSelected(new Set())
    setFormError('')
  }
  const update = (patch: Partial<IncludeEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
  }
  const closeEditor = (): void => {
    setEditor(null)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
    if (!name) {
      setFormError(isEnglish ? 'Name is required.' : '名称为必填项。')
      return
    }
    if (!editor.network.trim()) {
      setFormError(
        isEnglish ? 'Network address is required.' : '网络地址为必填项。'
      )
      return
    }
    if (
      rows.some(
        (row) =>
          row.name === name &&
          (editor.isNew || name !== editor.originalName)
      )
    ) {
      setFormError(
        isEnglish
          ? 'An entry with this name already exists.'
          : '已存在同名条目。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const original = editor.isNew
        ? null
        : rows.find((row) => row.name === editor.originalName)?.entry ?? null
      const entry = buildInclude(editor, original)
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
      setEditor(null)
      reload()
      notify(
        isEnglish
          ? 'Include/Exclude entry saved.'
          : '包括/排除条目已保存（尚未提交）。',
        'success'
      )
    } catch (saveError) {
      setFormError(messageOf(saveError))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete' : '删除',
      message: isEnglish
        ? `Delete ${selectedRows.length} network entry(s)?`
        : `确定删除选中的 ${selectedRows.length} 个网络条目吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: entryXPath(base, row.name)
          })
        )
      }
      setSelected(new Set())
      reload()
    } catch (deleteError) {
      notify(messageOf(deleteError), 'error')
    }
  }

  const move = async (direction: 'up' | 'down'): Promise<void> => {
    if (selectedRows.length !== 1) return
    const current = selectedRows[0]
    const index = rows.findIndex((row) => row.key === current.key)
    const target = rows[direction === 'up' ? index - 1 : index + 1]
    if (!target) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'move',
          xpath: entryXPath(base, current.name),
          where: direction === 'up' ? 'before' : 'after',
          dst: entryXPath(base, target.name)
        })
      )
      setSelected(new Set())
      reload()
    } catch (moveError) {
      notify(messageOf(moveError), 'error')
    }
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && rows.length === 0 && !error

  return (
    <>
      <section className="panel dr-panel">
        <div className="panel-toolbar dr-toolbar">
          <div className="dr-section-heading">
            <strong>{title}</strong>
            <span>
              {isEnglish ? `${rows.length} network entry(s)` : `共 ${rows.length} 个网络条目`}
            </span>
          </div>
          <div className="toolbar-meta dr-toolbar-meta">
            <Button
              size="sm"
              variant="primary"
              icon={<Plus size={15} />}
              onClick={openCreate}
              disabled={offline}
            >
              {isEnglish ? 'Add' : '添加'}
            </Button>
          </div>
        </div>

        {error ? (
          <div className="dr-panel-notice">
            <Notice tone="danger">{error}</Notice>
          </div>
        ) : null}

        {loadingState ? (
          <SkeletonRows rows={4} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Search size={24} />}
            title={
              isEnglish
                ? 'No include/exclude networks'
                : '还没有包括/排除网络'
            }
            description={
              isEnglish
                ? 'Add network entries to include or exclude from redistribution.'
                : '添加需要包括或排除的网络条目。'
            }
            action={
              <Button
                variant="primary"
                icon={<Plus size={16} />}
                onClick={openCreate}
                disabled={offline}
              >
                {isEnglish ? 'Add' : '添加'}
              </Button>
            }
          />
        ) : (
          <>
            <div className="bulk-bar">
              <BulkCheckbox
                checked={allSelected}
                indeterminate={someSelected && !allSelected}
                disabled={offline || saving}
                label={isEnglish ? `Select all (${rows.length})` : `全选（${rows.length}）`}
                ariaLabel={isEnglish ? 'Select all network entries' : '全选网络条目'}
                onChange={setFilteredSelected}
              />
              <span className="bulk-count">
                {isEnglish ? `${selectedRows.length} selected` : `已选 ${selectedRows.length} 项`}
              </span>
              {selectedRows.length > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelected(new Set())}
                  disabled={saving}
                >
                  {isEnglish ? 'Clear selection' : '清除选择'}
                </Button>
              ) : null}
              <div className="bulk-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<ArrowUp size={15} />}
                  onClick={() => void move('up')}
                  disabled={offline || selectedRows.length !== 1 || selectedIndex <= 0}
                >
                  {isEnglish ? 'Move Up' : '上移'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<ArrowDown size={15} />}
                  onClick={() => void move('down')}
                  disabled={
                    offline ||
                    selectedRows.length !== 1 ||
                    selectedIndex < 0 ||
                    selectedIndex >= rows.length - 1
                  }
                >
                  {isEnglish ? 'Move Down' : '下移'}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={15} />}
                  onClick={() => void remove()}
                  disabled={offline || selectedRows.length === 0 || saving}
                >
                  {isEnglish ? 'Delete selected' : '删除所选'}
                </Button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table bulk-table dr-include-table">
                <thead>
                  <tr>
                    <th className="bulk-select-col" scope="col">
                      <BulkCheckbox
                        checked={allSelected}
                        indeterminate={someSelected && !allSelected}
                        disabled={offline || saving}
                        ariaLabel={isEnglish ? 'Select all network entries' : '全选网络条目'}
                        onChange={setFilteredSelected}
                      />
                    </th>
                    <th style={{ width: '22%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '11%' }}>{isEnglish ? 'Enabled' : '已启用'}</th>
                    <th style={{ width: '11%' }}>{isEnglish ? 'Type' : '类型'}</th>
                    <th>{isEnglish ? 'Network Address' : '网络地址'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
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
                          disabled={offline || saving}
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
                      <td>
                        <Checkbox
                          checked={row.enabled}
                          disabled
                          readOnly
                          aria-label={isEnglish ? 'Enabled' : '已启用'}
                        />
                      </td>
                      <td>
                        <span className="dr-type-cell">
                          {row.type === 'exclude'
                            ? isEnglish
                              ? 'Exclude'
                              : '排除'
                            : isEnglish
                              ? 'Include'
                              : '包括'}
                        </span>
                      </td>
                      <td>
                        <span className="cell-description" title={row.network}>
                          {row.network || '—'}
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
          </>
        )}
      </section>

      <Modal
        open={editor !== null}
        title={isEnglish ? 'Include/Exclude Networks' : '包括/排除网络'}
        width={500}
        onClose={closeEditor}
        footer={
          <>
            <Button onClick={closeEditor} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form={`dr-${section}-form`}
              loading={saving}
              disabled={saving || offline || !editor}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form
            id={`dr-${section}-form`}
            className="form-stack"
            onSubmit={submitEditor}
          >
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field label={isEnglish ? 'Name' : '名称'} required>
              <TextInput
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={63}
                spellCheck={false}
                autoFocus={editor.isNew}
                onChange={(event) => update({ name: event.target.value })}
              />
            </Field>
            <Checkbox
              checked={editor.enabled}
              disabled={saving}
              onChange={(event) => update({ enabled: event.target.checked })}
              label={isEnglish ? 'Enabled' : '启用'}
            />
            <Field label={isEnglish ? 'Type' : '类型'}>
              <SelectInput
                value={editor.type}
                disabled={saving}
                onChange={(event) => update({ type: event.target.value })}
              >
                <option value="include">{isEnglish ? 'Include' : '包括'}</option>
                <option value="exclude">{isEnglish ? 'Exclude' : '排除'}</option>
              </SelectInput>
            </Field>
            <Field label={isEnglish ? 'Network Address' : '网络地址'} required>
              <TextInput
                value={editor.network}
                placeholder="10.0.0.0/8"
                spellCheck={false}
                disabled={saving}
                onChange={(event) => update({ network: event.target.value })}
              />
            </Field>
          </form>
        ) : null}
      </Modal>
    </>
  )
}

function CollectorPanel({
  paths,
  isEnglish
}: {
  paths: Paths
  isEnglish: boolean
}): JSX.Element {
  const { offline, notify } = useApp()
  const [node, setNode] = useState<XmlElement | null>(null)
  const [name, setName] = useState('')
  const [secret, setSecret] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      try {
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: paths.collector })
        ).catch((failure) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        })
        if (cancelled) return
        const loaded = parseConfigResponse(result.raw, paths.collectorSteps)
        setNode(loaded)
        setName(readText(childOf(loaded, 'setting'), 'collectorname'))
      } catch (loadError) {
        if (!cancelled) setError(messageOf(loadError))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [paths.collector, paths.collectorSteps])

  const save = async (): Promise<void> => {
    if (saving || offline) return
    if (secret !== confirmation) {
      setError(
        isEnglish
          ? 'Collector Pre-Shared Key confirmation does not match.'
          : '两次输入的收集器预共享密钥不一致。'
      )
      return
    }
    setSaving(true)
    setError('')
    try {
      const container = node
        ? cloneElement(node)
        : emptyElement('redistribution-collector')
      let setting = childOf(container, 'setting')
      if (!setting) {
        setting = emptyElement('setting')
        container.children.push(setting)
      }
      setLeaf(setting, 'collectorname', name)
      if (secret) setLeaf(setting, 'secret', secret)
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: paths.collector,
          element: serializeElement(container)
        })
      )
      setNode(container)
      setDialogOpen(false)
      setSecret('')
      setConfirmation('')
      notify(
        isEnglish ? 'Collector settings saved.' : '收集器设置已保存（尚未提交）。',
        'success'
      )
    } catch (saveError) {
      setError(messageOf(saveError))
    } finally {
      setSaving(false)
    }
  }

  const closeDialog = (): void => {
    setDialogOpen(false)
    setError('')
  }

  return (
    <>
      <section className="panel dr-panel">
        <div className="panel-toolbar dr-toolbar">
          <div className="dr-section-heading">
            <strong>
              {isEnglish
                ? 'Data Redistribution Agent Setup'
                : '数据再分发代理设置'}
            </strong>
          </div>
        </div>
        {error ? (
          <div className="dr-panel-notice">
            <Notice tone="danger">{error}</Notice>
          </div>
        ) : null}
        <div className="dr-collector-wrap">
          <div className="dr-collector-card">
            <div className="dr-collector-row">
              <div>
                <span className="dr-collector-label">
                  {isEnglish ? 'Collector Name' : '收集器名称'}
                </span>
                <strong>{loading ? '…' : name || '—'}</strong>
              </div>
              <IconButton
                label={isEnglish ? 'Edit' : '编辑'}
                onClick={() => setDialogOpen(true)}
              >
                <Settings size={16} />
              </IconButton>
            </div>
          </div>
        </div>
      </section>

      <Modal
        open={dialogOpen}
        title={
          isEnglish ? 'Data Redistribution Agent Setup' : '数据再分发代理设置'
        }
        width={520}
        onClose={closeDialog}
        footer={
          <>
            <Button onClick={closeDialog} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="dr-collector-form"
              loading={saving}
              disabled={saving || offline}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        <form
          id="dr-collector-form"
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          {error ? <Notice tone="danger">{error}</Notice> : null}
          <Field label={isEnglish ? 'Collector Name' : '收集器名称'}>
            <TextInput
              value={name}
              maxLength={63}
              spellCheck={false}
              disabled={saving}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field
            label={
              isEnglish
                ? 'Collector Pre-Shared Key'
                : '收集器预共享密钥'
            }
          >
            <TextInput
              type="password"
              value={secret}
              autoComplete="new-password"
              disabled={saving}
              placeholder={
                isEnglish
                  ? 'Leave blank to keep current key'
                  : '留空保持当前密钥'
              }
              onChange={(event) => setSecret(event.target.value)}
            />
          </Field>
          <Field
            label={
              isEnglish
                ? 'Confirm Collector Pre-Shared Key'
                : '确认收集器预共享密钥'
            }
          >
            <TextInput
              type="password"
              value={confirmation}
              autoComplete="new-password"
              disabled={saving}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </Field>
        </form>
      </Modal>
    </>
  )
}

export function DataRedistributionPage(): JSX.Element {
  const { language, offline, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const [tab, setTab] = useState<MainTab>('agents')
  const paths = useMemo(() => pathsFor(vsys), [vsys])
  const tabs: Array<{ key: MainTab; label: string }> = [
    { key: 'agents', label: isEnglish ? 'Agents' : '代理' },
    { key: 'clients', label: isEnglish ? 'Clients' : '客户端' },
    { key: 'collector', label: isEnglish ? 'Collector Settings' : '收集器设置' },
    { key: 'include', label: isEnglish ? 'Include/Exclude Networks' : '包括/排除网络' }
  ]

  return (
    <div className="page data-redistribution-page">
      <PageHeader
        eyebrow={
          isEnglish
            ? 'Device > Data Redistribution'
            : '设备 > 数据再分发'
        }
        title={isEnglish ? 'Data Redistribution' : '数据再分发'}
        description={
          isEnglish
            ? 'Configure redistribution agents, collector settings, and include/exclude networks for IP-Tag and IP-User data.'
            : '配置数据再分发代理、收集器设置，以及 IP 标记与 IP 用户数据的包括/排除网络。'
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}

      <div className="dr-tabs">
        <div
          className="segmented"
          role="tablist"
          aria-label={isEnglish ? 'Data redistribution sections' : '数据再分发分区'}
        >
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className={tab === item.key ? 'is-active' : ''}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'agents' ? <AgentsPanel paths={paths} isEnglish={isEnglish} /> : null}
      {tab === 'clients' ? (
        <Notice tone="info">
          {isEnglish
            ? 'Data redistribution clients are runtime state reported by the device and are not stored in the candidate configuration.'
            : '数据再分发客户端是设备运行状态，不保存在候选配置中。'}
        </Notice>
      ) : null}
      {tab === 'collector' ? (
        <CollectorPanel paths={paths} isEnglish={isEnglish} />
      ) : null}
      {tab === 'include' ? (
        <div className="dr-include-panels">
          <IncludePanel paths={paths} section="iptag" isEnglish={isEnglish} />
          <IncludePanel paths={paths} section="ipuser" isEnglish={isEnglish} />
        </div>
      ) : null}
    </div>
  )
}
