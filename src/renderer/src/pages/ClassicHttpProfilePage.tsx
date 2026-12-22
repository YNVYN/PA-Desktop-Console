import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown,
  Pencil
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
type Protocol = 'HTTP' | 'HTTPS'
type TlsVersion = '1.2' | '1.1' | '1.0'
type HttpServer = { entry: XmlElement | null; name: string; address: string; protocol: Protocol; port: string; tlsVersion: TlsVersion; certificateProfile: string; httpMethod: string; username: string; password: string }
type HttpRow = HttpServer & { profileName: string; location: string; tagRegistration: boolean; key: string }
type HttpEditor = { isNew: boolean; originalName: string; name: string; tagRegistration: boolean; servers: HttpServer[]; formats: Record<string, string>; escapedCharacters: string; escapeCharacter: string; entry: XmlElement | null }
const FORMAT_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'config', label: 'Config' }, { key: 'system', label: 'System' }, { key: 'threat', label: 'Threat' }, { key: 'traffic', label: 'Traffic' }, { key: 'url', label: 'URL' }, { key: 'data', label: 'Data' }, { key: 'wildfire', label: 'WildFire' }, { key: 'tunnel', label: 'Tunnel' }, { key: 'auth', label: 'Authentication' }, { key: 'userid', label: 'User-ID' }, { key: 'hip-match', label: 'HIP Match' }, { key: 'globalprotect', label: 'GlobalProtect' }, { key: 'iptag', label: 'Iptag' }, { key: 'decryption', label: 'Decryption' }
]
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function emptyServer(): HttpServer { return { entry: null, name: '', address: '', protocol: 'HTTPS', port: '443', tlsVersion: '1.2', certificateProfile: 'None', httpMethod: 'POST', username: '', password: '' } }
function readServer(entry: XmlElement): HttpServer {
  const protocol = readText(entry, 'protocol', 'HTTPS') === 'HTTP' ? 'HTTP' : 'HTTPS'
  const tlsVersion = readText(entry, 'tls-version', '1.2')
  return { entry: cloneElement(entry), name: entry.attributes.name ?? '', address: readText(entry, 'address'), protocol, port: readText(entry, 'port', protocol === 'HTTP' ? '80' : '443') || (protocol === 'HTTP' ? '80' : '443'), tlsVersion: tlsVersion === '1.1' ? '1.1' : tlsVersion === '1.0' ? '1.0' : '1.2', certificateProfile: readText(entry, 'certificate-profile', 'None') || 'None', httpMethod: readText(entry, 'http-method', 'POST') || 'POST', username: readText(entry, 'username'), password: '' }
}
function toEditor(entry: XmlElement): HttpEditor {
  const servers = (childOf(entry, 'server')?.children ?? []).filter((child) => child.tag === 'entry').map(readServer)
  const formatNode = childOf(entry, 'format')
  const formats: Record<string, string> = {}
  for (const field of FORMAT_FIELDS) { const value = readText(formatNode, field.key); if (value) formats[field.key] = value }
  const escaping = childOf(formatNode, 'escaping')
  return { isNew: false, originalName: entry.attributes.name ?? '', name: entry.attributes.name ?? '', tagRegistration: readText(entry, 'tag-registration') === 'yes', servers, formats, escapedCharacters: readText(escaping, 'escaped-characters'), escapeCharacter: readText(escaping, 'escape-character'), entry: cloneElement(entry) }
}
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function setBool(entry: XmlElement, tag: string, value: boolean): void { setLeaf(entry, tag, value ? 'yes' : '') }
function applyProfile(editor: HttpEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setBool(entry, 'tag-registration', editor.tagRegistration)
  entry.children = entry.children.filter((child) => !['server', 'format'].includes(child.tag))
  if (editor.servers.length > 0) {
    const servers = emptyElement('server')
    for (const item of editor.servers) {
      const serverEntry = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() })
      serverEntry.attributes.name = item.name.trim()
      setLeaf(serverEntry, 'address', item.address.trim())
      setLeaf(serverEntry, 'protocol', item.protocol)
      setLeaf(serverEntry, 'port', item.port.trim())
      setLeaf(serverEntry, 'tls-version', item.tlsVersion)
      setLeaf(serverEntry, 'certificate-profile', item.certificateProfile.trim())
      setLeaf(serverEntry, 'http-method', item.httpMethod.trim())
      setLeaf(serverEntry, 'username', item.username.trim())
      if (item.password) setLeaf(serverEntry, 'password', item.password)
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
  if (format.children.length > 0) entry.children.push(format)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }
function validAddress(value: string): boolean { return /^[A-Za-z0-9:._/-]+$/.test(value) && value.length <= 511 }
function validPort(value: string): boolean { return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535 }

export function ClassicHttpProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<HttpEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('servers')
  const [serverDraft, setServerDraft] = useState<HttpServer | null>(null)
  const [serverIndex, setServerIndex] = useState<number | null>(null)
  const [serverError, setServerError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/log-settings/http'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'log-settings' }, { key: 'http' }], [])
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

  const rows = useMemo<HttpRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: HttpRow[] = []
    for (const entry of [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))) {
      const profileName = entry.attributes.name ?? ''
      const tagRegistration = readText(entry, 'tag-registration') === 'yes'
      const servers = (childOf(entry, 'server')?.children ?? []).filter((child) => child.tag === 'entry').map(readServer)
      if (servers.length === 0) out.push({ ...emptyServer(), profileName, location: 'shared', tagRegistration, key: `${profileName}:--` })
      else for (const server of servers) out.push({ ...server, profileName, location: 'shared', tagRegistration, key: `${profileName}:${server.name}` })
    }
    if (!needle) return out
    return out.filter((row) => [row.profileName, row.name, row.address, row.protocol, row.port, row.tlsVersion, row.certificateProfile, row.httpMethod].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', tagRegistration: false, servers: [], formats: {}, escapedCharacters: '', escapeCharacter: '', entry: null }); setDialogTab('servers'); setFormError(''); setDirty(false) }
  const openEdit = (row: HttpRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    setEditor(entry ? toEditor(entry) : { isNew: false, originalName: row.profileName, name: row.profileName, tagRegistration: row.tagRegistration, servers: [], formats: {}, escapedCharacters: '', escapeCharacter: '', entry: null })
    setDialogTab('servers'); setFormError(''); setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const entry = entries.find((item) => item.attributes.name === selectedRows[0].profileName)
    if (!entry) return
    setEditor({ ...toEditor(entry), isNew: true, originalName: '', name: uniqueCopyName(selectedRows[0].profileName, entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31), entry: null })
    setDialogTab('servers'); setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<HttpEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this HTTP server profile will be lost on close.' : '当前 HTTP 服务器配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const openServer = (index: number | null): void => {
    if (!editor) return
    if (index === null) setServerDraft(emptyServer())
    else setServerDraft({ ...editor.servers[index], password: '' })
    setServerIndex(index); setServerError('')
  }
  const updateServerDraft = (patch: Partial<HttpServer>): void => { setServerDraft((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setServerError('') }
  const saveServer = (): void => {
    if (!editor || !serverDraft) return
    const name = serverDraft.name.trim()
    if (!name || !/^[A-Za-z0-9._-]{1,31}$/.test(name)) { setServerError(isEnglish ? 'Enter a server name (up to 31 letters, numbers, dots, underscores or hyphens).' : '请输入服务器名称（最多 31 个字母、数字、点、下划线或短横线）。'); return }
    if (editor.servers.some((item, idx) => idx !== serverIndex && item.name.toLowerCase() === name.toLowerCase())) { setServerError(isEnglish ? 'A server with this name already exists.' : '已存在同名服务器。'); return }
    if (!validAddress(serverDraft.address.trim())) { setServerError(isEnglish ? 'Enter a valid server address (IP, FQDN or path).' : '请输入有效的服务器地址（IP、FQDN 或路径）。'); return }
    if (!validPort(serverDraft.port.trim())) { setServerError(isEnglish ? 'Port must be 1–65535.' : '端口必须为 1–65535。'); return }
    const next: HttpServer = { ...serverDraft, name, address: serverDraft.address.trim(), port: serverDraft.port.trim(), certificateProfile: serverDraft.certificateProfile.trim() || 'None', httpMethod: serverDraft.httpMethod.trim() || 'POST', username: serverDraft.username.trim() }
    updateEditor({ servers: serverIndex === null ? [...editor.servers, next] : editor.servers.map((item, idx) => idx === serverIndex ? next : item) })
    setServerDraft(null); setServerIndex(null); setServerError('')
  }
  const deleteServer = (index: number): void => { if (!editor) return; updateEditor({ servers: editor.servers.filter((_, idx) => idx !== index) }) }
  const cloneServer = (index: number): void => {
    if (!editor) return
    const original = editor.servers[index]
    const name = uniqueCopyName(original.name, editor.servers.map((item) => item.name), 31)
    setServerDraft({ ...original, name, password: '', entry: original.entry ? cloneElement(original.entry) : null })
    setServerIndex(null); setServerError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an HTTP server profile name.' : '请输入 HTTP 服务器配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An HTTP server profile with this name already exists.' : '已存在同名 HTTP 服务器配置文件。'); return }
    if (editor.servers.length === 0) { setFormError(isEnglish ? 'Add at least one HTTP server.' : '请至少添加一个 HTTP 服务器。'); return }
    if (editor.escapeCharacter.length > 1) { setFormError(isEnglish ? 'Escape character must be one character.' : '转义字符只能是一个字符。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `HTTP server profile “${name}” created (not yet committed).` : `已创建 HTTP 服务器配置文件“${name}”（尚未提交）。`) : (isEnglish ? `HTTP server profile “${name}” saved (not yet committed).` : `已保存 HTTP 服务器配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const names = [...new Set(selectedRows.map((row) => row.profileName))]
    const ok = await confirm({ title: isEnglish ? 'Delete HTTP Server Profile' : '删除 HTTP 服务器配置文件', message: names.length === 1 ? (isEnglish ? `Delete HTTP server profile “${names[0]}”?` : `确定删除 HTTP 服务器配置文件“${names[0]}”吗？`) : (isEnglish ? `Delete ${names.length} selected HTTP server profiles?` : `确定删除选中的 ${names.length} 个 HTTP 服务器配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Deleting a server profile referenced by a log forwarding profile can break that profile.'] : ['删除会写入候选配置，提交后生效。', '删除被日志转发配置文件引用的服务器配置文件可能导致该转发失效。'], danger: true })
    if (!ok) return
    try { for (const name of names) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${names.length} HTTP server profile(s) deleted (not yet committed).` : `已删除 ${names.length} 个 HTTP 服务器配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Tag Registration', 'Server Name', 'Address', 'Protocol', 'Port', 'TLS Version', 'Certificate Profile', 'HTTP Method']
    const lines = rows.map((row) => [row.profileName, row.location, row.tagRegistration ? 'yes' : 'no', row.name, row.address, row.protocol, row.port, row.tlsVersion, row.certificateProfile, row.httpMethod].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'http-server-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 160, render: (row: HttpRow) => <button type="button" className="cwui-link" title={row.profileName} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.profileName}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 100, render: (row: HttpRow) => row.location },
    { key: 'tagRegistration', label: isEnglish ? 'TAG REGISTRATION' : '标记注册', width: 140, render: (row: HttpRow) => row.tagRegistration ? 'yes' : 'no' },
    { key: 'serverName', label: isEnglish ? 'NAME' : '名称', width: 140, render: (row: HttpRow) => row.name || '—' },
    { key: 'address', label: isEnglish ? 'ADDRESS' : '地址', width: 200, render: (row: HttpRow) => row.address || '—' },
    { key: 'protocol', label: isEnglish ? 'PROTOCOL' : '协议', width: 100, render: (row: HttpRow) => row.protocol },
    { key: 'port', label: isEnglish ? 'PORT' : '端口', width: 80, render: (row: HttpRow) => row.port },
    { key: 'tlsVersion', label: isEnglish ? 'TLS VERSION' : 'TLS 版本', width: 100, render: (row: HttpRow) => row.tlsVersion },
    { key: 'certificateProfile', label: isEnglish ? 'CERTIFICATE PROFILE' : '证书配置文件', width: 160, render: (row: HttpRow) => row.certificateProfile },
    { key: 'httpMethod', label: isEnglish ? 'HTTP METHOD' : 'HTTP 方法', width: 120, render: (row: HttpRow) => row.httpMethod }
  ]
  const groups = [
    { columns: columns.slice(0, 3) },
    { label: isEnglish ? 'Servers' : '服务器', columns: columns.slice(3) }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-http-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：HTTP 服务器配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load HTTP server profiles: ' : 'HTTP 服务器配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'HTTP Server Profile' : 'HTTP 服务器配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={800}>
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dialogTab === 'servers'} className={`cwui-dialog-tab ${dialogTab === 'servers' ? 'is-active' : ''}`} onClick={() => setDialogTab('servers')}>{isEnglish ? 'Servers' : '服务器'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'format'} className={`cwui-dialog-tab ${dialogTab === 'format' ? 'is-active' : ''}`} onClick={() => setDialogTab('format')}>{isEnglish ? 'Payload Format' : '负载格式'}</button>
          </div>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-http-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-http-tagreg" type="checkbox" checked={editor.tagRegistration} onChange={(event) => updateEditor({ tagRegistration: event.target.checked })} /><span>{isEnglish ? 'Tag Registration' : '标记注册'}</span></label></CwFormRow>
            <div className="cwui-form-note">{isEnglish ? 'The server(s) should have User-ID agent running in order for tag registration to work.' : '服务器上需要运行 User-ID agent，标记注册才能工作。'}</div>
          </div>
          {dialogTab === 'servers' ? (
            <div className="cwui-form">
              <div className="cwui-form-row"><div className="cwui-form-label" /><div className="cwui-form-control">
                <table className="cwui-auth-grid cwui-lf-match-table">
                  <thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'ADDRESS' : '地址'}</th><th>{isEnglish ? 'PROTOCOL' : '协议'}</th><th>{isEnglish ? 'PORT' : '端口'}</th><th>{isEnglish ? 'HTTP METHOD' : 'HTTP 方法'}</th><th /></tr></thead>
                  <tbody>
                    {editor.servers.length === 0 ? <tr><td colSpan={6} className="cwui-auth-empty" /></tr> : editor.servers.map((server, index) => (
                      <tr key={index}>
                        <td><button type="button" className="cwui-link" onClick={() => openServer(index)}>{server.name}</button></td>
                        <td>{server.address}</td>
                        <td>{server.protocol}</td>
                        <td>{server.port}</td>
                        <td>{server.httpMethod}</td>
                        <td>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Edit' : '编辑'} onClick={() => openServer(index)}><Pencil size={12} /></button>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Clone' : '克隆'} onClick={() => cloneServer(index)}><Copy size={12} /></button>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Delete' : '删除'} onClick={() => deleteServer(index)}><CircleMinus size={12} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div><button id="cw-http-add-server" type="button" className="cwui-btn" onClick={() => openServer(null)}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
              </div></div>
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          ) : (
            <div className="cwui-form">
              {FORMAT_FIELDS.map((field) => (
                <CwFormRow key={field.key} label={field.label}><input id={`cw-http-format-${field.key}`} className="cwui-input" value={editor.formats[field.key] ?? ''} maxLength={4096} spellCheck={false} onChange={(event) => { const next = { ...editor.formats }; if (event.target.value) next[field.key] = event.target.value; else delete next[field.key]; updateEditor({ formats: next }) }} /></CwFormRow>
              ))}
              <div className="cwui-form-section">{isEnglish ? 'Escaping' : '转义'}</div>
              <CwFormRow label={isEnglish ? 'Escaped Characters' : '转义字符集'}><input id="cw-http-escaped" className="cwui-input" value={editor.escapedCharacters} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ escapedCharacters: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Escape Character' : '转义字符'}><input id="cw-http-escapechar" className="cwui-input" value={editor.escapeCharacter} maxLength={1} spellCheck={false} onChange={(event) => updateEditor({ escapeCharacter: event.target.value })} /></CwFormRow>
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          )}
        </CwDialog>
      ) : null}
      {serverDraft ? (
        <CwDialog title={isEnglish ? 'HTTP Server' : 'HTTP 服务器'} isEnglish={isEnglish} onCancel={() => { setServerDraft(null); setServerIndex(null); setServerError('') }} onConfirm={saveServer} confirmDisabled={!serverDraft.name.trim() || !serverDraft.address.trim()} width={560}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-http-server-name" className="cwui-input" value={serverDraft.name} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateServerDraft({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Address' : '地址'}><input id="cw-http-server-address" className="cwui-input" value={serverDraft.address} placeholder="192.168.1.10" spellCheck={false} onChange={(event) => updateServerDraft({ address: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Protocol' : '协议'}><select id="cw-http-server-protocol" className="cwui-select" value={serverDraft.protocol} onChange={(event) => updateServerDraft({ protocol: event.target.value as Protocol })}><option value="HTTPS">HTTPS</option><option value="HTTP">HTTP</option></select></CwFormRow>
            <CwFormRow label={isEnglish ? 'Port' : '端口'}><input id="cw-http-server-port" className="cwui-input" value={serverDraft.port} maxLength={5} spellCheck={false} onChange={(event) => updateServerDraft({ port: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'TLS Version' : 'TLS 版本'}><select id="cw-http-server-tls" className="cwui-select" value={serverDraft.tlsVersion} onChange={(event) => updateServerDraft({ tlsVersion: event.target.value as TlsVersion })}><option value="1.2">1.2</option><option value="1.1">1.1</option><option value="1.0">1.0</option></select></CwFormRow>
            <CwFormRow label={isEnglish ? 'Certificate Profile' : '证书配置文件'}><input id="cw-http-server-cert" className="cwui-input" value={serverDraft.certificateProfile} spellCheck={false} onChange={(event) => updateServerDraft({ certificateProfile: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'HTTP Method' : 'HTTP 方法'}><select id="cw-http-server-method" className="cwui-select" value={serverDraft.httpMethod} onChange={(event) => updateServerDraft({ httpMethod: event.target.value })}><option value="POST">POST</option><option value="PUT">PUT</option><option value="GET">GET</option></select></CwFormRow>
            <CwFormRow label={isEnglish ? 'Username' : '用户名'}><input id="cw-http-server-username" className="cwui-input" value={serverDraft.username} spellCheck={false} autoComplete="off" onChange={(event) => updateServerDraft({ username: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Password' : '密码'}><input id="cw-http-server-password" type="password" className="cwui-input" value={serverDraft.password} autoComplete="new-password" placeholder={isEnglish ? 'Leave blank to keep existing password' : '留空以保留现有密码'} onChange={(event) => updateServerDraft({ password: event.target.value })} /></CwFormRow>
            {serverError ? <div className="cwui-form-error">{serverError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
