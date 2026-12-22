import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown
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
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

type TabKey = 'servers' | 'format'
type SysServer = { entry: XmlElement | null; name: string; server: string; transport: 'UDP' | 'TCP' | 'SSL'; port: string; format: 'BSD' | 'IETF'; facility: string }
type SysRow = SysServer & { profileName: string; location: string; key: string }
type SysEditor = { isNew: boolean; originalName: string; name: string; servers: SysServer[]; formats: Record<string, string>; escapedCharacters: string; escapeCharacter: string; entry: XmlElement | null }
const FORMAT_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'config', label: 'Config' }, { key: 'system', label: 'System' }, { key: 'threat', label: 'Threat' }, { key: 'traffic', label: 'Traffic' }, { key: 'url', label: 'URL' }, { key: 'data', label: 'Data' }, { key: 'wildfire', label: 'WildFire' }, { key: 'tunnel', label: 'Tunnel' }, { key: 'auth', label: 'Authentication' }, { key: 'userid', label: 'User-ID' }, { key: 'hip-match', label: 'HIP Match' }, { key: 'globalprotect', label: 'GlobalProtect' }, { key: 'iptag', label: 'Iptag' }, { key: 'decryption', label: 'Decryption' }
]
const FACILITIES = ['LOG_USER', 'LOG_LOCAL0', 'LOG_LOCAL1', 'LOG_LOCAL2', 'LOG_LOCAL3', 'LOG_LOCAL4', 'LOG_LOCAL5', 'LOG_LOCAL6', 'LOG_LOCAL7']
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function emptyServer(): SysServer { return { entry: null, name: '', server: '', transport: 'UDP', port: '514', format: 'BSD', facility: 'LOG_USER' } }
function readServer(entry: XmlElement): SysServer {
  const transport = readText(entry, 'transport', 'UDP')
  const format = readText(entry, 'format', 'BSD')
  return { entry: cloneElement(entry), name: entry.attributes.name ?? '', server: readText(entry, 'server'), transport: transport === 'TCP' || transport === 'SSL' ? transport : 'UDP', port: readText(entry, 'port', '514'), format: format === 'IETF' ? 'IETF' : 'BSD', facility: readText(entry, 'facility', 'LOG_USER') }
}
function toEditor(entry: XmlElement): SysEditor {
  const servers = (childOf(entry, 'server')?.children ?? []).filter((child) => child.tag === 'entry').map(readServer)
  const formatNode = childOf(entry, 'format')
  const formats: Record<string, string> = {}
  for (const field of FORMAT_FIELDS) { const value = readText(formatNode, field.key); if (value) formats[field.key] = value }
  const escaping = childOf(formatNode, 'escaping')
  return { isNew: false, originalName: entry.attributes.name ?? '', name: entry.attributes.name ?? '', servers, formats, escapedCharacters: readText(escaping, 'escaped-characters'), escapeCharacter: readText(escaping, 'escape-character'), entry: cloneElement(entry) }
}
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function applyProfile(editor: SysEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['server', 'format'].includes(child.tag))
  if (editor.servers.length > 0) {
    const servers = emptyElement('server')
    for (const item of editor.servers) {
      const serverEntry = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() })
      serverEntry.attributes.name = item.name.trim()
      setLeaf(serverEntry, 'server', item.server.trim())
      setLeaf(serverEntry, 'transport', item.transport)
      setLeaf(serverEntry, 'port', item.port.trim())
      setLeaf(serverEntry, 'format', item.format)
      setLeaf(serverEntry, 'facility', item.facility)
      servers.children.push(serverEntry)
    }
    entry.children.push(servers)
  }
  const oldFormat = childOf(editor.entry, 'format')
  const format = oldFormat ? cloneElement(oldFormat) : emptyElement('format')
  format.children = format.children.filter((child) => ![...FORMAT_FIELDS.map((field) => field.key), 'escaping'].includes(child.tag))
  for (const field of FORMAT_FIELDS) { const value = editor.formats[field.key]?.trim(); if (value) { const node = emptyElement(field.key); node.text = value; format.children.push(node) } }
  if (editor.escapedCharacters || editor.escapeCharacter) {
    const escaping = emptyElement('escaping')
    setLeaf(escaping, 'escaped-characters', editor.escapedCharacters)
    setLeaf(escaping, 'escape-character', editor.escapeCharacter)
    format.children.push(escaping)
  }
  // Keep GTP/SCTP format entries that may exist on working configs.
  if (format.children.length > 0) entry.children.push(format)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }
function validServer(value: string): boolean { return /^[A-Za-z0-9:._-]+$/.test(value) && value.length <= 63 }
function validPort(value: string): boolean { return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535 }

export function ClassicSyslogProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<SysEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('servers')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/log-settings/syslog'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'log-settings' }, { key: 'syslog' }], [])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: base }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [base, reloadKey, steps])

  const rows = useMemo<SysRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: SysRow[] = []
    for (const entry of [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))) {
      const profileName = entry.attributes.name ?? ''
      const servers = (childOf(entry, 'server')?.children ?? []).filter((child) => child.tag === 'entry').map(readServer)
      if (servers.length === 0) out.push({ ...emptyServer(), profileName, location: 'shared', key: `${profileName}:--` })
      else for (const server of servers) out.push({ ...server, profileName, location: 'shared', key: `${profileName}:${server.name}` })
    }
    if (!needle) return out
    return out.filter((row) => [row.profileName, row.name, row.server, row.transport, row.port, row.format, row.facility].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', servers: [], formats: {}, escapedCharacters: '', escapeCharacter: '', entry: null }); setDialogTab('servers'); setFormError(''); setDirty(false) }
  const openEdit = (row: SysRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    setEditor(entry ? toEditor(entry) : { isNew: false, originalName: row.profileName, name: row.profileName, servers: [], formats: {}, escapedCharacters: '', escapeCharacter: '', entry: null })
    setDialogTab('servers'); setFormError(''); setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const entry = entries.find((item) => item.attributes.name === selectedRows[0].profileName)
    if (!entry) return
    setEditor({ ...toEditor(entry), isNew: true, originalName: '', name: uniqueCopyName(selectedRows[0].profileName, entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31), entry: null })
    setDialogTab('servers'); setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<SysEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const updateServer = (index: number, patch: Partial<SysServer>): void => { if (!editor) return; updateEditor({ servers: editor.servers.map((item, idx) => idx === index ? { ...item, ...patch } : item) }) }
  const addServer = (): void => { if (!editor) return; updateEditor({ servers: [...editor.servers, emptyServer()] }) }
  const removeServer = (index: number): void => { if (!editor) return; updateEditor({ servers: editor.servers.filter((_, idx) => idx !== index) }) }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this syslog server profile will be lost on close.' : '当前 Syslog 服务器配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a syslog server profile name.' : '请输入 Syslog 服务器配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A syslog server profile with this name already exists.' : '已存在同名 Syslog 服务器配置文件。'); return }
    for (const [index, server] of editor.servers.entries()) {
      if (!server.name.trim() || !/^[A-Za-z0-9._-]{1,31}$/.test(server.name.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: name is required (up to 31 safe characters).` : `第 ${index + 1} 个服务器：名称必填（最多 31 个安全字符）。`); return }
      if (!validServer(server.server.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: enter a valid IP address or FQDN.` : `第 ${index + 1} 个服务器：请输入有效 IP 或 FQDN。`); return }
      if (!validPort(server.port.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: port must be 1–65535.` : `第 ${index + 1} 个服务器：端口必须为 1–65535。`); return }
    }
    if (new Set(editor.servers.map((server) => server.name.trim().toLowerCase())).size !== editor.servers.length) { setFormError(isEnglish ? 'Server names must be unique.' : '服务器名称必须唯一。'); return }
    if (editor.escapeCharacter.length > 1) { setFormError(isEnglish ? 'Escape character must be one character.' : '转义字符只能是一个字符。'); return }
    if (Object.values(editor.formats).some((value) => value.length > 4096)) { setFormError(isEnglish ? 'Each custom format can be up to 4096 characters.' : '每个自定义格式最多 4096 个字符。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Syslog server profile “${name}” created (not yet committed).` : `已创建 Syslog 服务器配置文件“${name}”（尚未提交）。`) : (isEnglish ? `Syslog server profile “${name}” saved (not yet committed).` : `已保存 Syslog 服务器配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const names = [...new Set(selectedRows.map((row) => row.profileName))]
    const ok = await confirm({ title: isEnglish ? 'Delete Syslog Server Profile' : '删除 Syslog 服务器配置文件', message: names.length === 1 ? (isEnglish ? `Delete syslog server profile “${names[0]}”?` : `确定删除 Syslog 服务器配置文件“${names[0]}”吗？`) : (isEnglish ? `Delete ${names.length} selected syslog server profiles?` : `确定删除选中的 ${names.length} 个 Syslog 服务器配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Deleting a server profile referenced by a log forwarding profile can break that profile.'] : ['删除会写入候选配置，提交后生效。', '删除被日志转发配置文件引用的服务器配置文件可能导致该转发失效。'], danger: true })
    if (!ok) return
    try { for (const name of names) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${names.length} syslog server profile(s) deleted (not yet committed).` : `已删除 ${names.length} 个 Syslog 服务器配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Server Name', 'Syslog Server', 'Transport', 'Port', 'Format', 'Facility']
    const lines = rows.map((row) => [row.profileName, row.location, row.name, row.server, row.transport, row.port, row.format, row.facility].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'syslog-server-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 160, render: (row: SysRow) => <button type="button" className="cwui-link" title={row.profileName} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.profileName}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 100, render: (row: SysRow) => row.location },
    { key: 'serverName', label: isEnglish ? 'NAME' : '名称', width: 150, render: (row: SysRow) => row.name || '—' },
    { key: 'server', label: isEnglish ? 'SYSLOG SERVER' : 'Syslog 服务器', width: 190, render: (row: SysRow) => row.server || '—' },
    { key: 'transport', label: isEnglish ? 'TRANSPORT' : '传输', width: 100, render: (row: SysRow) => row.transport },
    { key: 'port', label: isEnglish ? 'PORT' : '端口', width: 80, render: (row: SysRow) => row.port },
    { key: 'format', label: isEnglish ? 'FORMAT' : '格式', width: 90, render: (row: SysRow) => row.format },
    { key: 'facility', label: isEnglish ? 'FACILITY' : '设施', width: 130, render: (row: SysRow) => row.facility }
  ]
  const groups = [
    { columns: columns.slice(0, 2) },
    { label: isEnglish ? 'Servers' : '服务器', columns: columns.slice(2) }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-syslog-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：Syslog 服务器配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load syslog server profiles: ' : 'Syslog 服务器配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Syslog Server Profile' : 'Syslog 服务器配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={800}>
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dialogTab === 'servers'} className={`cwui-dialog-tab ${dialogTab === 'servers' ? 'is-active' : ''}`} onClick={() => setDialogTab('servers')}>{isEnglish ? 'Servers' : '服务器'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'format'} className={`cwui-dialog-tab ${dialogTab === 'format' ? 'is-active' : ''}`} onClick={() => setDialogTab('format')}>{isEnglish ? 'Custom Log Format' : '自定义日志格式'}</button>
          </div>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-syslog-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
          </div>
          {dialogTab === 'servers' ? (
            <div className="cwui-form">
              <div className="cwui-form-row"><div className="cwui-form-label" /><div className="cwui-form-control">
                <table className="cwui-auth-grid cwui-lf-match-table">
                  <thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'SYSLOG SERVER' : 'Syslog 服务器'}</th><th>{isEnglish ? 'TRANSPORT' : '传输'}</th><th>{isEnglish ? 'PORT' : '端口'}</th><th>{isEnglish ? 'FORMAT' : '格式'}</th><th>{isEnglish ? 'FACILITY' : '设施'}</th><th /></tr></thead>
                  <tbody>
                    {editor.servers.length === 0 ? <tr><td colSpan={7} className="cwui-auth-empty" /></tr> : editor.servers.map((server, index) => (
                      <tr key={index}>
                        <td><input id={`cw-syslog-server-name-${index}`} className="cwui-input" value={server.name} maxLength={31} spellCheck={false} onChange={(event) => updateServer(index, { name: event.target.value })} /></td>
                        <td><input id={`cw-syslog-server-address-${index}`} className="cwui-input" value={server.server} placeholder="192.168.1.100" spellCheck={false} onChange={(event) => updateServer(index, { server: event.target.value })} /></td>
                        <td><select id={`cw-syslog-server-transport-${index}`} className="cwui-select" value={server.transport} onChange={(event) => updateServer(index, { transport: event.target.value as SysServer['transport'] })}><option value="UDP">UDP</option><option value="TCP">TCP</option><option value="SSL">SSL</option></select></td>
                        <td><input id={`cw-syslog-server-port-${index}`} className="cwui-input" value={server.port} maxLength={5} spellCheck={false} onChange={(event) => updateServer(index, { port: event.target.value })} /></td>
                        <td><select id={`cw-syslog-server-format-${index}`} className="cwui-select" value={server.format} onChange={(event) => updateServer(index, { format: event.target.value as SysServer['format'] })}><option value="BSD">BSD</option><option value="IETF">IETF</option></select></td>
                        <td><select id={`cw-syslog-server-facility-${index}`} className="cwui-select" value={server.facility} onChange={(event) => updateServer(index, { facility: event.target.value })}>{FACILITIES.map((facility) => <option key={facility} value={facility}>{facility}</option>)}</select></td>
                        <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => removeServer(index)}><CircleMinus size={12} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div><button id="cw-syslog-add-server" type="button" className="cwui-btn" onClick={addServer}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
                <div className="cwui-form-note">{isEnglish ? 'Enter the IP address or FQDN of the Syslog server.' : '请输入 Syslog 服务器的 IP 地址或 FQDN。'}</div>
              </div></div>
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          ) : (
            <div className="cwui-form">
              {FORMAT_FIELDS.map((field) => (
                <CwFormRow key={field.key} label={field.label}><input id={`cw-syslog-format-${field.key}`} className="cwui-input" value={editor.formats[field.key] ?? ''} maxLength={4096} spellCheck={false} onChange={(event) => { const next = { ...editor.formats }; if (event.target.value) next[field.key] = event.target.value; else delete next[field.key]; updateEditor({ formats: next }) }} /></CwFormRow>
              ))}
              <div className="cwui-form-section">{isEnglish ? 'Escaping' : '转义'}</div>
              <CwFormRow label={isEnglish ? 'Escaped Characters' : '转义字符集'}><input id="cw-syslog-escaped" className="cwui-input" value={editor.escapedCharacters} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ escapedCharacters: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Escape Character' : '转义字符'}><input id="cw-syslog-escapechar" className="cwui-input" value={editor.escapeCharacter} maxLength={1} spellCheck={false} onChange={(event) => updateEditor({ escapeCharacter: event.target.value })} /></CwFormRow>
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          )}
        </CwDialog>
      ) : null}
    </div>
  )
}
