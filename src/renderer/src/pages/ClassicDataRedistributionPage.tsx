import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, ArrowDown, ArrowUp, CircleMinus, CirclePlus, FileDown, RefreshCw, Settings } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwPageTabs, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceMisc.css'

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
  const base: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsys }]
  return {
    agents: `${prefix}/redistribution-agent`,
    agentsSteps: [...base, { key: 'redistribution-agent' }],
    collector: `${prefix}/redistribution-collector`,
    collectorSteps: [...base, { key: 'redistribution-collector' }],
    iptag: `${prefix}/iptag-include-exclude-list/include-exclude-network`,
    iptagSteps: [...base, { key: 'iptag-include-exclude-list' }, { key: 'include-exclude-network' }],
    ipuser: `${prefix}/ipuser-include-exclude-list/include-exclude-network`,
    ipuserSteps: [...base, { key: 'ipuser-include-exclude-list' }, { key: 'include-exclude-network' }]
  }
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}
function setText(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const child = emptyElement(tag)
  child.text = trimmed
  parent.children.push(child)
}
function setYesNo(parent: XmlElement, tag: string, value: boolean): void {
  const child = emptyElement(tag)
  child.text = value ? 'yes' : 'no'
  parent.children = parent.children.filter((item) => item.tag !== tag)
  parent.children.push(child)
}
function entryPath(base: string, name: string): string {
  return `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']`
}
function readAgents(node: XmlElement | null): AgentRow[] {
  return (node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry) => {
    const name = entry.attributes.name ?? ''
    const hostPort = childOf(entry, 'host-port')
    const serial = textOf(entry, 'serial-number')
    return {
      key: name,
      name,
      entry,
      enabled: textOf(entry, 'disabled') !== 'yes',
      mode: hostPort ? 'host-port' : 'serial-number',
      serial,
      host: textOf(hostPort, 'host'),
      port: textOf(hostPort, 'port'),
      collector: textOf(hostPort, 'collectorname'),
      ldapProxy: textOf(hostPort, 'ldap-proxy'),
      hip: textOf(entry, 'hip') === 'yes',
      ipUserMappings: textOf(entry, 'ip-user-mappings') === 'yes',
      ipTags: textOf(entry, 'ip-tags') === 'yes',
      quarantineList: textOf(entry, 'quarantine-list') === 'yes',
      userTags: textOf(entry, 'user-tags') === 'yes'
    }
  })
}
function readInclude(node: XmlElement | null): IncludeRow[] {
  return (node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry) => {
    const name = entry.attributes.name ?? ''
    return {
      key: name,
      name,
      entry,
      enabled: textOf(entry, 'disabled') !== 'yes',
      type: textOf(entry, 'discovery') === 'exclude' ? 'exclude' : 'include',
      network: textOf(entry, 'network-address')
    }
  })
}
function buildAgent(editor: AgentEditor, original: XmlElement | null, from: string): XmlElement {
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
    setText(entry, 'serial-number', editor.serial)
  } else {
    entry.children = entry.children.filter((child) => child.tag !== 'serial-number')
    const current = childOf(entry, 'host-port')
    const hostPort = current ? cloneElement(current) : emptyElement('host-port')
    setText(hostPort, 'host', editor.host)
    setText(hostPort, 'port', editor.port)
    setText(hostPort, 'collectorname', editor.collector)
    setText(hostPort, 'ldap-proxy', editor.ldapProxy)
    if (editor.secret) setText(hostPort, 'secret', editor.secret)
    entry.children = entry.children.filter((child) => child.tag !== 'host-port')
    entry.children.push(hostPort)
  }
  void from
  return entry
}
function buildInclude(editor: IncludeEditor, original: XmlElement | null): XmlElement {
  const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
  const entry = original ? cloneElement(original) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  setYesNo(entry, 'disabled', !editor.enabled)
  setText(entry, 'discovery', editor.type)
  setText(entry, 'network-address', editor.network)
  return entry
}

function downloadCsv(filename: string, header: string[], rows: string[][]): void {
  const escape = (value: string): string => `"${String(value).replace(/"/g, '""')}"`
  const csv = [header.map(escape).join(','), ...rows.map((row) => row.map(escape).join(','))].join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function AgentsPanel({ paths, isEnglish }: { paths: Paths; isEnglish: boolean }): JSX.Element {
  const { offline, notify, confirm } = useApp()
  const [rows, setRows] = useState<AgentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<AgentEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const reload = useCallback((): void => setVersion((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: paths.agents })).catch((failure) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        })
        if (cancelled) return
        setRows(readAgents(parseConfigResponse(result.raw, paths.agentsSteps)))
      } catch (loadError) {
        if (cancelled) return
        if (!isMissingNodeError(loadError)) { setError(messageOf(loadError)); setRows([]) }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [paths.agents, paths.agentsSteps, version])
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => !needle || [row.name, row.serial, row.host, row.collector, row.ldapProxy].join(' ').toLowerCase().includes(needle))
  }, [rows, query])
  const selected = useMemo(() => visible.filter((row) => selectedKeys.includes(row.key)), [visible, selectedKeys])
  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', enabled: true, mode: 'serial-number', serial: '', host: '', port: '3978', collector: '', ldapProxy: '', secret: '', hip: false, ipUserMappings: false, ipTags: false, quarantineList: false, userTags: false })
    setFormError('')
  }
  const openEdit = (row: AgentRow): void => {
    setEditor({ ...row, isNew: false, originalName: row.name, secret: '' })
    setSelectedKeys([])
    setFormError('')
  }
  const update = (patch: Partial<AgentEditor>): void => setEditor((current) => current ? { ...current, ...patch } : current)
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
    if (!name) { setFormError(isEnglish ? 'Name is required.' : '名称为必填项。'); return }
    if (rows.some((row) => row.name === name && (editor.isNew || name !== editor.originalName))) { setFormError(isEnglish ? 'An agent with this name already exists.' : '已存在同名代理。'); return }
    if (editor.mode === 'host-port' && !editor.host.trim()) { setFormError(isEnglish ? 'Host is required for Host and Port mode.' : 'Host and Port 模式必须填写 Host。'); return }
    setSaving(true)
    setFormError('')
    try {
      const original = editor.isNew ? null : rows.find((row) => row.name === editor.originalName)?.entry ?? null
      const entry = buildAgent(editor, original, paths.agents)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: paths.agents, element: serializeElement(entry) }
        : { action: 'edit', xpath: entryPath(paths.agents, editor.originalName), element: serializeElement(entry) }))
      setEditor(null)
      reload()
      notify(isEnglish ? 'Data redistribution agent saved.' : '数据再分发代理已保存（尚未提交）。', 'success')
    } catch (saveError) { setFormError(messageOf(saveError)) } finally { setSaving(false) }
  }
  const remove = async (): Promise<void> => {
    if (offline || selected.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete' : '删除', message: isEnglish ? `Delete ${selected.length} agent(s)?` : `确定删除选中的 ${selected.length} 个代理吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    try {
      for (const row of selected) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryPath(paths.agents, row.name) }))
      setSelectedKeys([])
      reload()
    } catch (deleteError) { notify(messageOf(deleteError), 'error') }
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 160, render: (row: AgentRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'enabled', label: isEnglish ? 'ENABLED' : '启用', width: 80, render: (row: AgentRow) => <input type="checkbox" checked={row.enabled} readOnly disabled aria-label="enabled" /> },
    { key: 'serial', label: isEnglish ? 'SERIAL NUMBER' : '序列号', width: 140, render: (row: AgentRow) => row.serial || '—' },
    { key: 'host', label: isEnglish ? 'HOST' : '主机', width: 150, render: (row: AgentRow) => row.host || '—' },
    { key: 'port', label: isEnglish ? 'PORT' : '端口', width: 70, render: (row: AgentRow) => row.port || '—' },
    { key: 'collector', label: isEnglish ? 'COLLECTOR NAME' : '收集器名称', width: 140, render: (row: AgentRow) => row.collector || '—' },
    { key: 'ldap', label: isEnglish ? 'LDAP PROXY' : 'LDAP 代理', width: 100, render: (row: AgentRow) => row.ldapProxy || '—' },
    { key: 'hip', label: 'HIP', width: 60, render: (row: AgentRow) => <input type="checkbox" checked={row.hip} readOnly disabled aria-label="HIP" /> },
    { key: 'ipuser', label: isEnglish ? 'IP USER MAPPINGS' : 'IP 用户映射', width: 130, render: (row: AgentRow) => <input type="checkbox" checked={row.ipUserMappings} readOnly disabled aria-label="IP User Mappings" /> },
    { key: 'iptags', label: isEnglish ? 'IP TAGS' : 'IP 标签', width: 90, render: (row: AgentRow) => <input type="checkbox" checked={row.ipTags} readOnly disabled aria-label="IP Tags" /> },
    { key: 'quarantine', label: isEnglish ? 'QUARANTINE LIST' : '隔离列表', width: 125, render: (row: AgentRow) => <input type="checkbox" checked={row.quarantineList} readOnly disabled aria-label="Quarantine List" /> },
    { key: 'usertags', label: isEnglish ? 'USER TAGS' : '用户标签', width: 95, render: (row: AgentRow) => <input type="checkbox" checked={row.userTags} readOnly disabled aria-label="User Tags" /> },
    { key: 'connected', label: isEnglish ? 'CONNECTED' : '已连接', width: 95, render: () => '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void remove(), disabled: offline || selected.length === 0 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: () => downloadCsv('data-redistribution-agents.csv', ['Name', 'Serial Number', 'Host', 'Port', 'Collector Name', 'LDAP Proxy', 'HIP', 'IP User Mappings', 'IP Tags', 'Quarantine List', 'User Tags'], visible.map((row) => [row.name, row.serial, row.host, row.port, row.collector, row.ldapProxy, row.hip ? 'yes' : 'no', row.ipUserMappings ? 'yes' : 'no', row.ipTags ? 'yes' : 'no', row.quarantineList ? 'yes' : 'no', row.userTags ? 'yes' : 'no'])) },
    { key: 'stats', label: isEnglish ? 'Agent Statistics' : '代理统计', icon: <Activity size={14} />, onClick: () => notify(isEnglish ? 'Agent statistics are runtime data and are shown only in the original Web UI.' : '代理统计属于设备运行数据，请在原版 Web UI 查看。', 'info') },
    { key: 'refresh', label: isEnglish ? 'Refresh Connected' : '刷新已连接', icon: <RefreshCw size={14} />, onClick: reload, disabled: loading }
  ]
  return (
    <>
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load agents: ' : '代理读取失败：'}{error}</div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={visible.length} isEnglish={isEnglish} /></div>
      <div className="cwui-redistribution-agents-grid">
        <CwGrid groups={[{ columns }]} rows={visible} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      </div>
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? (editor.isNew ? 'Add a Data Redistribution Agent' : 'Data Redistribution Agent') : (editor.isNew ? '添加数据再分发代理' : '数据再分发代理')} isEnglish={isEnglish} width={680} onCancel={() => { setEditor(null); setFormError('') }} onConfirm={() => void save()} confirmDisabled={saving || offline}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-dr-agent-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} onChange={(event) => update({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label=" "><label className="cwui-check"><input id="cw-dr-agent-enabled" type="checkbox" checked={editor.enabled} onChange={(event) => update({ enabled: event.target.checked })} /><span>{isEnglish ? 'Enabled' : '启用'}</span></label></CwFormRow>
            <CwFormRow label={isEnglish ? 'Add an Agent Using' : '添加代理方式'}>
              <div className="cwui-check-row">
                <label className="cwui-check"><input id="cw-dr-agent-mode-serial" type="radio" name="cw-dr-agent-mode" checked={editor.mode === 'serial-number'} onChange={() => update({ mode: 'serial-number' })} /><span>{isEnglish ? 'Serial Number' : '序列号'}</span></label>
                <label className="cwui-check"><input id="cw-dr-agent-mode-host" type="radio" name="cw-dr-agent-mode" checked={editor.mode === 'host-port'} onChange={() => update({ mode: 'host-port' })} /><span>{isEnglish ? 'Host and Port' : '主机和端口'}</span></label>
              </div>
            </CwFormRow>
            {editor.mode === 'serial-number' ? (
              <CwFormRow label={isEnglish ? 'Serial Number' : '序列号'}><input id="cw-dr-agent-serial" className="cwui-input" value={editor.serial} placeholder={isEnglish ? 'None' : '无'} spellCheck={false} onChange={(event) => update({ serial: event.target.value })} /></CwFormRow>
            ) : (
              <>
                <CwFormRow label={isEnglish ? 'Host' : '主机'}><input id="cw-dr-agent-host" className="cwui-input" value={editor.host} spellCheck={false} onChange={(event) => update({ host: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Port' : '端口'}><input id="cw-dr-agent-port" className="cwui-input" value={editor.port} inputMode="numeric" onChange={(event) => update({ port: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Collector Name' : '收集器名称'}><input id="cw-dr-agent-collector" className="cwui-input" value={editor.collector} spellCheck={false} onChange={(event) => update({ collector: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'LDAP Proxy' : 'LDAP 代理'}><input id="cw-dr-agent-ldap" className="cwui-input" value={editor.ldapProxy} spellCheck={false} onChange={(event) => update({ ldapProxy: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Secret' : '密钥'}><input id="cw-dr-agent-secret" type="password" className="cwui-input" value={editor.secret} autoComplete="new-password" placeholder={editor.isNew ? undefined : (isEnglish ? 'Leave blank to keep current secret' : '留空保持当前密钥')} onChange={(event) => update({ secret: event.target.value })} /></CwFormRow>
              </>
            )}
            <fieldset className="cwui-fieldset">
              <legend>{isEnglish ? 'Data type' : '数据类型'}</legend>
              <div className="cwui-check-grid">
                <label className="cwui-check"><input id="cw-dr-agent-ipuser" type="checkbox" checked={editor.ipUserMappings} onChange={(event) => update({ ipUserMappings: event.target.checked })} /><span>{isEnglish ? 'IP User Mappings' : 'IP 用户映射'}</span></label>
                <label className="cwui-check"><input id="cw-dr-agent-hip" type="checkbox" checked={editor.hip} onChange={(event) => update({ hip: event.target.checked })} /><span>HIP</span></label>
                <label className="cwui-check"><input id="cw-dr-agent-iptags" type="checkbox" checked={editor.ipTags} onChange={(event) => update({ ipTags: event.target.checked })} /><span>{isEnglish ? 'IP Tags' : 'IP 标签'}</span></label>
                <label className="cwui-check"><input id="cw-dr-agent-quarantine" type="checkbox" checked={editor.quarantineList} onChange={(event) => update({ quarantineList: event.target.checked })} /><span>{isEnglish ? 'Quarantine List' : '隔离列表'}</span></label>
                <label className="cwui-check"><input id="cw-dr-agent-usertags" type="checkbox" checked={editor.userTags} onChange={(event) => update({ userTags: event.target.checked })} /><span>{isEnglish ? 'User Tags' : '用户标签'}</span></label>
              </div>
            </fieldset>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </>
  )
}

function IncludePanel({ paths, section, isEnglish }: { paths: Paths; section: 'iptag' | 'ipuser'; isEnglish: boolean }): JSX.Element {
  const { offline, notify, confirm } = useApp()
  const [rows, setRows] = useState<IncludeRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<IncludeEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const base = paths[section]
  const steps = paths[`${section}Steps`]
  const reload = useCallback((): void => setVersion((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: base })).catch((failure) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        })
        if (cancelled) return
        setRows(readInclude(parseConfigResponse(result.raw, steps)))
      } catch (loadError) {
        if (cancelled) return
        if (!isMissingNodeError(loadError)) { setError(messageOf(loadError)); setRows([]) }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [base, steps, version])
  const selected = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', enabled: true, type: 'include', network: '' }); setFormError('') }
  const openEdit = (row: IncludeRow): void => { setEditor({ isNew: false, originalName: row.name, name: row.name, enabled: row.enabled, type: row.type, network: row.network }); setSelectedKeys([]); setFormError('') }
  const update = (patch: Partial<IncludeEditor>): void => setEditor((current) => current ? { ...current, ...patch } : current)
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
    if (!name) { setFormError(isEnglish ? 'Name is required.' : '名称为必填项。'); return }
    if (!editor.network.trim()) { setFormError(isEnglish ? 'Network address is required.' : '网络地址为必填项。'); return }
    if (rows.some((row) => row.name === name && (editor.isNew || name !== editor.originalName))) { setFormError(isEnglish ? 'An entry with this name already exists.' : '已存在同名条目。'); return }
    setSaving(true)
    setFormError('')
    try {
      const original = editor.isNew ? null : rows.find((row) => row.name === editor.originalName)?.entry ?? null
      const entry = buildInclude(editor, original)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: entryPath(base, editor.originalName), element: serializeElement(entry) }))
      setEditor(null)
      reload()
      notify(isEnglish ? 'Include/Exclude entry saved.' : '包括/排除条目已保存（尚未提交）。', 'success')
    } catch (saveError) { setFormError(messageOf(saveError)) } finally { setSaving(false) }
  }
  const remove = async (): Promise<void> => {
    if (offline || selected.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete' : '删除', message: isEnglish ? `Delete ${selected.length} network entry(s)?` : `确定删除选中的 ${selected.length} 个网络条目吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    try {
      for (const row of selected) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryPath(base, row.name) }))
      setSelectedKeys([])
      reload()
    } catch (deleteError) { notify(messageOf(deleteError), 'error') }
  }
  const move = async (direction: 'up' | 'down'): Promise<void> => {
    if (selected.length !== 1) return
    const current = selected[0]
    const index = rows.findIndex((row) => row.key === current.key)
    const target = rows[direction === 'up' ? index - 1 : index + 1]
    if (!target) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'move', xpath: entryPath(base, current.name), where: direction === 'up' ? 'before' : 'after', dst: entryPath(base, target.name) }))
      setSelectedKeys([])
      reload()
    } catch (moveError) { notify(messageOf(moveError), 'error') }
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 170, render: (row: IncludeRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'enabled', label: isEnglish ? 'ENABLED' : '已启用', width: 90, render: (row: IncludeRow) => <input type="checkbox" checked={row.enabled} readOnly disabled aria-label="enabled" /> },
    { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 100, render: (row: IncludeRow) => row.type },
    { key: 'network', label: isEnglish ? 'NETWORK ADDRESS' : '网络地址', width: 260, render: (row: IncludeRow) => row.network || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void remove(), disabled: offline || selected.length === 0 },
    { key: 'up', label: isEnglish ? 'Move Up' : '上移', icon: <ArrowUp size={14} />, onClick: () => void move('up'), disabled: offline || selected.length !== 1 || rows.findIndex((row) => row.key === selected[0]?.key) <= 0 },
    { key: 'down', label: isEnglish ? 'Move Down' : '下移', icon: <ArrowDown size={14} />, onClick: () => void move('down'), disabled: offline || selected.length !== 1 || rows.findIndex((row) => row.key === selected[0]?.key) >= rows.length - 1 }
  ]
  return (
    <section className="cwui-redistribution-section">
      <div className="cwui-redistribution-section-title">{isEnglish ? `Include/Exclude Networks ${section === 'iptag' ? 'IP-Tag' : 'IP-User'}` : `包括/排除网络 ${section === 'iptag' ? 'IP 标记' : 'IP 用户'}`}</div>
      {error ? <div className="cwui-banner cwui-banner-error">{error}</div> : null}
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Include/Exclude Networks' : '包括/排除网络'} isEnglish={isEnglish} width={500} onCancel={() => { setEditor(null); setFormError('') }} onConfirm={() => void save()} confirmDisabled={saving || offline}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id={`cw-dr-${section}-name`} className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} onChange={(event) => update({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label=" "><label className="cwui-check"><input id={`cw-dr-${section}-enabled`} type="checkbox" checked={editor.enabled} onChange={(event) => update({ enabled: event.target.checked })} /><span>{isEnglish ? 'Enabled' : '启用'}</span></label></CwFormRow>
            <CwFormRow label={isEnglish ? 'Type' : '类型'}><select id={`cw-dr-${section}-type`} className="cwui-select" value={editor.type} onChange={(event) => update({ type: event.target.value })}><option value="include">{isEnglish ? 'Include' : '包括'}</option><option value="exclude">{isEnglish ? 'Exclude' : '排除'}</option></select></CwFormRow>
            <CwFormRow label={isEnglish ? 'Network Address' : '网络地址'}><input id={`cw-dr-${section}-network`} className="cwui-input" value={editor.network} placeholder="10.0.0.0/8" spellCheck={false} onChange={(event) => update({ network: event.target.value })} /></CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </section>
  )
}

function CollectorPanel({ paths, isEnglish }: { paths: Paths; isEnglish: boolean }): JSX.Element {
  const { offline, notify } = useApp()
  const [node, setNode] = useState<XmlElement | null>(null)
  const [name, setName] = useState('')
  const [secret, setSecret] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: paths.collector })).catch((failure) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        })
        if (cancelled) return
        const loaded = parseConfigResponse(result.raw, paths.collectorSteps)
        setNode(loaded)
        setName(textOf(childOf(loaded, 'setting'), 'collectorname'))
      } catch (loadError) {
        if (!cancelled) setError(messageOf(loadError))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [paths.collector, paths.collectorSteps])
  const save = async (): Promise<void> => {
    if (saving || offline) return
    if (secret !== confirm) { setError(isEnglish ? 'Collector Pre-Shared Key confirmation does not match.' : '两次输入的收集器预共享密钥不一致。'); return }
    setSaving(true)
    setError('')
    try {
      const container = node ? cloneElement(node) : emptyElement('redistribution-collector')
      let setting = childOf(container, 'setting')
      if (!setting) { setting = emptyElement('setting'); container.children.push(setting) }
      setText(setting, 'collectorname', name)
      if (secret) setText(setting, 'secret', secret)
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: paths.collector, element: serializeElement(container) }))
      setNode(container)
      setDialogOpen(false)
      setSecret('')
      setConfirm('')
      notify(isEnglish ? 'Collector settings saved.' : '收集器设置已保存（尚未提交）。', 'success')
    } catch (saveError) { setError(messageOf(saveError)) } finally { setSaving(false) }
  }
  return (
    <section className="cwui-redistribution-section">
      <div className="cwui-redistribution-section-title">{isEnglish ? 'Data Redistribution Agent Setup' : '数据再分发代理设置'}</div>
      {error ? <div className="cwui-banner cwui-banner-error">{error}</div> : null}
      <div className="cwui-redistribution-collector-card">
        <div className="cwui-redistribution-collector-row"><span>{isEnglish ? 'Collector Name' : '收集器名称'}</span><span>{loading ? '…' : name || '—'}</span><button type="button" className="cwui-redistribution-gear" title={isEnglish ? 'Edit' : '编辑'} onClick={() => setDialogOpen(true)}><Settings size={14} /></button></div>
      </div>
      {dialogOpen ? (
        <CwDialog title={isEnglish ? 'Data Redistribution Agent Setup' : '数据再分发代理设置'} isEnglish={isEnglish} width={520} onCancel={() => { setDialogOpen(false); setError('') }} onConfirm={() => void save()} confirmDisabled={saving || offline}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Collector Name' : '收集器名称'}><input id="cw-dr-collector-name" className="cwui-input" value={name} maxLength={63} spellCheck={false} onChange={(event) => setName(event.target.value)} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Collector Pre-Shared Key' : '收集器预共享密钥'}><input id="cw-dr-collector-secret" type="password" className="cwui-input" value={secret} autoComplete="new-password" placeholder={isEnglish ? 'Leave blank to keep current key' : '留空保持当前密钥'} onChange={(event) => setSecret(event.target.value)} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Confirm Collector Pre-Shared Key' : '确认收集器预共享密钥'}><input id="cw-dr-collector-confirm" type="password" className="cwui-input" value={confirm} autoComplete="new-password" onChange={(event) => setConfirm(event.target.value)} /></CwFormRow>
            {error ? <div className="cwui-form-error">{error}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </section>
  )
}

export function ClassicDataRedistributionPage(): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const [tab, setTab] = useState<MainTab>('agents')
  const paths = useMemo(() => pathsFor(vsys), [vsys])
  const tabs: Array<{ key: MainTab; label: string }> = [
    { key: 'agents', label: isEnglish ? 'Agents' : '代理' },
    { key: 'clients', label: 'Clients' },
    { key: 'collector', label: isEnglish ? 'Collector Settings' : '收集器设置' },
    { key: 'include', label: isEnglish ? 'Include/Exclude Networks' : '包括/排除网络' }
  ]
  return (
    <div className="cwui-page cwui-device-misc-page cwui-data-redistribution-page">
      <CwPageTabs items={tabs} active={tab} onChange={(key) => setTab(key as MainTab)} />
      {tab === 'agents' ? <AgentsPanel paths={paths} isEnglish={isEnglish} /> : null}
      {tab === 'clients' ? <div className="cwui-device-misc-placeholder">{isEnglish ? 'Data redistribution clients are runtime state reported by the device and are not stored in the candidate configuration.' : '数据再分发客户端是设备运行状态，不保存在候选配置中。'}</div> : null}
      {tab === 'collector' ? <CollectorPanel paths={paths} isEnglish={isEnglish} /> : null}
      {tab === 'include' ? <><IncludePanel paths={paths} section="iptag" isEnglish={isEnglish} /><IncludePanel paths={paths} section="ipuser" isEnglish={isEnglish} /></> : null}
    </div>
  )
}
