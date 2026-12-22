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
type Protocol = 'SMTP' | 'TLS'
type TlsVersion = '1.2' | '1.1'
type Auth = 'Auto' | 'Login' | 'Plain'
type EmailServer = { entry: XmlElement | null; name: string; displayName: string; from: string; to: string; alsoTo: string; gateway: string; protocol: Protocol; port: string; tlsVersion: TlsVersion; auth: Auth; certificateProfile: string; username: string; password: string }
type EmailRow = EmailServer & { profileName: string; location: string; key: string }
type EmailEditor = { isNew: boolean; originalName: string; name: string; servers: EmailServer[]; formats: Record<string, string>; escapedCharacters: string; escapeCharacter: string; entry: XmlElement | null }
const FORMAT_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'config', label: 'Config' }, { key: 'system', label: 'System' }, { key: 'threat', label: 'Threat' }, { key: 'traffic', label: 'Traffic' }, { key: 'url', label: 'URL' }, { key: 'data', label: 'Data' }, { key: 'wildfire', label: 'WildFire' }, { key: 'tunnel', label: 'Tunnel' }, { key: 'auth', label: 'Authentication' }, { key: 'userid', label: 'User-ID' }, { key: 'hip-match', label: 'HIP Match' }, { key: 'globalprotect', label: 'GlobalProtect' }, { key: 'iptag', label: 'Iptag' }, { key: 'decryption', label: 'Decryption' }
]
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function emptyServer(): EmailServer { return { entry: null, name: '', displayName: '', from: '', to: '', alsoTo: '', gateway: '', protocol: 'SMTP', port: '25', tlsVersion: '1.2', auth: 'Auto', certificateProfile: 'None', username: '', password: '' } }
function readServer(entry: XmlElement): EmailServer {
  const protocol = readText(entry, 'protocol', 'SMTP') === 'TLS' ? 'TLS' : 'SMTP'
  const tlsVersion = readText(entry, 'tls-version', '1.2') === '1.1' ? '1.1' : '1.2'
  const auth = readText(entry, 'auth', 'Auto')
  return { entry: cloneElement(entry), name: entry.attributes.name ?? '', displayName: readText(entry, 'display-name'), from: readText(entry, 'from'), to: readText(entry, 'to'), alsoTo: readText(entry, 'and-also-to'), gateway: readText(entry, 'gateway'), protocol, port: readText(entry, 'port', '25') || '25', tlsVersion, auth: auth === 'Login' || auth === 'Plain' ? auth : 'Auto', certificateProfile: readText(entry, 'certificate-profile', 'None') || 'None', username: readText(entry, 'username'), password: '' }
}
function toEditor(entry: XmlElement): EmailEditor {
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
function applyProfile(editor: EmailEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['server', 'format'].includes(child.tag))
  if (editor.servers.length > 0) {
    const servers = emptyElement('server')
    for (const item of editor.servers) {
      const serverEntry = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() })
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
function validEmail(value: string): boolean { return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(value) }
function validGateway(value: string): boolean { return /^[A-Za-z0-9:._-]+$/.test(value) && value.length <= 63 }
function validPort(value: string): boolean { return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535 }

export function ClassicEmailProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<EmailEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('servers')
  const [serverDraft, setServerDraft] = useState<EmailServer | null>(null)
  const [serverIndex, setServerIndex] = useState<number | null>(null)
  const [serverError, setServerError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/log-settings/email'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'log-settings' }, { key: 'email' }], [])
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

  const rows = useMemo<EmailRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: EmailRow[] = []
    for (const entry of [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))) {
      const profileName = entry.attributes.name ?? ''
      const servers = (childOf(entry, 'server')?.children ?? []).filter((child) => child.tag === 'entry').map(readServer)
      if (servers.length === 0) out.push({ ...emptyServer(), profileName, location: 'shared', key: `${profileName}:--` })
      else for (const server of servers) out.push({ ...server, profileName, location: 'shared', key: `${profileName}:${server.name}` })
    }
    if (!needle) return out
    return out.filter((row) => [row.profileName, row.name, row.displayName, row.from, row.to, row.alsoTo, row.gateway, row.protocol, row.port, row.tlsVersion, row.auth, row.certificateProfile].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', servers: [], formats: {}, escapedCharacters: '', escapeCharacter: '', entry: null }); setDialogTab('servers'); setFormError(''); setDirty(false) }
  const openEdit = (row: EmailRow): void => {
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
  const updateEditor = (patch: Partial<EmailEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this email server profile will be lost on close.' : '当前电子邮件服务器配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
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
  const updateServerDraft = (patch: Partial<EmailServer>): void => { setServerDraft((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setServerError('') }
  const saveServer = (): void => {
    if (!editor || !serverDraft) return
    const name = serverDraft.name.trim()
    if (!name || !/^[A-Za-z0-9._-]{1,31}$/.test(name)) { setServerError(isEnglish ? 'Enter a server name (up to 31 letters, numbers, dots, underscores or hyphens).' : '请输入服务器名称（最多 31 个字母、数字、点、下划线或短横线）。'); return }
    if (editor.servers.some((item, idx) => idx !== serverIndex && item.name.toLowerCase() === name.toLowerCase())) { setServerError(isEnglish ? 'A server with this name already exists.' : '已存在同名服务器。'); return }
    if (!validEmail(serverDraft.from)) { setServerError(isEnglish ? 'Enter a valid From email address.' : '请输入有效的发件人邮箱地址。'); return }
    if (!validEmail(serverDraft.to)) { setServerError(isEnglish ? 'Enter a valid To email address.' : '请输入有效的收件人邮箱地址。'); return }
    if (serverDraft.alsoTo && !validEmail(serverDraft.alsoTo)) { setServerError(isEnglish ? 'Enter a valid Additional Recipient email address.' : '请输入有效的附加收件人邮箱地址。'); return }
    if (!validGateway(serverDraft.gateway.trim())) { setServerError(isEnglish ? 'Enter a valid email gateway IP address or FQDN.' : '请输入有效的电子邮件网关 IP 或 FQDN。'); return }
    if (!validPort(serverDraft.port.trim())) { setServerError(isEnglish ? 'Port must be 1–65535.' : '端口必须为 1–65535。'); return }
    const next: EmailServer = { ...serverDraft, name, from: serverDraft.from.trim(), to: serverDraft.to.trim(), alsoTo: serverDraft.alsoTo.trim(), gateway: serverDraft.gateway.trim(), port: serverDraft.port.trim(), certificateProfile: serverDraft.certificateProfile.trim() || 'None', displayName: serverDraft.displayName.trim(), username: serverDraft.username.trim() }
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
    if (!name) { setFormError(isEnglish ? 'Enter an email server profile name.' : '请输入电子邮件服务器配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An email server profile with this name already exists.' : '已存在同名电子邮件服务器配置文件。'); return }
    if (editor.servers.length === 0) { setFormError(isEnglish ? 'Add at least one email server.' : '请至少添加一个电子邮件服务器。'); return }
    if (editor.escapeCharacter.length > 1) { setFormError(isEnglish ? 'Escape character must be one character.' : '转义字符只能是一个字符。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Email server profile “${name}” created (not yet committed).` : `已创建电子邮件服务器配置文件“${name}”（尚未提交）。`) : (isEnglish ? `Email server profile “${name}” saved (not yet committed).` : `已保存电子邮件服务器配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const names = [...new Set(selectedRows.map((row) => row.profileName))]
    const ok = await confirm({ title: isEnglish ? 'Delete Email Server Profile' : '删除电子邮件服务器配置文件', message: names.length === 1 ? (isEnglish ? `Delete email server profile “${names[0]}”?` : `确定删除电子邮件服务器配置文件“${names[0]}”吗？`) : (isEnglish ? `Delete ${names.length} selected email server profiles?` : `确定删除选中的 ${names.length} 个电子邮件服务器配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Deleting a server profile referenced by a log forwarding profile can break that profile.'] : ['删除会写入候选配置，提交后生效。', '删除被日志转发配置文件引用的服务器配置文件可能导致该转发失效。'], danger: true })
    if (!ok) return
    try { for (const name of names) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${names.length} email server profile(s) deleted (not yet committed).` : `已删除 ${names.length} 个电子邮件服务器配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Server Name', 'Email Display Name', 'From', 'To', 'Additional Recipient', 'Email Gateway', 'Protocol', 'Port', 'TLS Version', 'Authentication Method', 'Certificate Profile']
    const lines = rows.map((row) => [row.profileName, row.location, row.name, row.displayName, row.from, row.to, row.alsoTo, row.gateway, row.protocol, row.port, row.tlsVersion, row.auth, row.certificateProfile].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'email-server-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 160, render: (row: EmailRow) => <button type="button" className="cwui-link" title={row.profileName} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.profileName}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 100, render: (row: EmailRow) => row.location },
    { key: 'serverName', label: isEnglish ? 'NAME' : '名称', width: 140, render: (row: EmailRow) => row.name || '—' },
    { key: 'displayName', label: isEnglish ? 'EMAIL DISPLAY NAME' : '邮件显示名称', width: 150, render: (row: EmailRow) => row.displayName || '—' },
    { key: 'from', label: 'FROM', width: 170, render: (row: EmailRow) => row.from || '—' },
    { key: 'to', label: 'TO', width: 170, render: (row: EmailRow) => row.to || '—' },
    { key: 'alsoTo', label: isEnglish ? 'ADDITIONAL RECIPIENT' : '附加收件人', width: 170, render: (row: EmailRow) => row.alsoTo || '—' },
    { key: 'gateway', label: isEnglish ? 'EMAIL GATEWAY' : '邮件网关', width: 170, render: (row: EmailRow) => row.gateway || '—' },
    { key: 'protocol', label: 'PROTOCOL', width: 90, render: (row: EmailRow) => row.protocol },
    { key: 'port', label: 'PORT', width: 70, render: (row: EmailRow) => row.port },
    { key: 'tlsVersion', label: isEnglish ? 'TLS VERSION' : 'TLS 版本', width: 90, render: (row: EmailRow) => row.tlsVersion },
    { key: 'auth', label: isEnglish ? 'AUTHENTICATION METHOD' : '身份验证方法', width: 150, render: (row: EmailRow) => row.auth },
    { key: 'certificateProfile', label: isEnglish ? 'CERTIFICATE PROFILE' : '证书配置文件', width: 160, render: (row: EmailRow) => row.certificateProfile }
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
    <div className="cwui-page cwui-email-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：电子邮件服务器配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load email server profiles: ' : '电子邮件服务器配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Email Server Profile' : '电子邮件服务器配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={800}>
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dialogTab === 'servers'} className={`cwui-dialog-tab ${dialogTab === 'servers' ? 'is-active' : ''}`} onClick={() => setDialogTab('servers')}>{isEnglish ? 'Servers' : '服务器'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'format'} className={`cwui-dialog-tab ${dialogTab === 'format' ? 'is-active' : ''}`} onClick={() => setDialogTab('format')}>{isEnglish ? 'Custom Log Format' : '自定义日志格式'}</button>
          </div>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-email-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
          </div>
          {dialogTab === 'servers' ? (
            <div className="cwui-form">
              <div className="cwui-form-row"><div className="cwui-form-label" /><div className="cwui-form-control">
                <table className="cwui-auth-grid cwui-lf-match-table">
                  <thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'EMAIL DISPLAY NAME' : '邮件显示名称'}</th><th>FROM</th><th>TO</th><th>{isEnglish ? 'EMAIL GATEWAY' : '邮件网关'}</th><th /></tr></thead>
                  <tbody>
                    {editor.servers.length === 0 ? <tr><td colSpan={6} className="cwui-auth-empty" /></tr> : editor.servers.map((server, index) => (
                      <tr key={index}>
                        <td><button type="button" className="cwui-link" onClick={() => openServer(index)}>{server.name}</button></td>
                        <td>{server.displayName || '—'}</td>
                        <td>{server.from}</td>
                        <td>{server.to}</td>
                        <td>{server.gateway}</td>
                        <td>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Edit' : '编辑'} onClick={() => openServer(index)}><Pencil size={12} /></button>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Clone' : '克隆'} onClick={() => cloneServer(index)}><Copy size={12} /></button>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Delete' : '删除'} onClick={() => deleteServer(index)}><CircleMinus size={12} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div><button id="cw-email-add-server" type="button" className="cwui-btn" onClick={() => openServer(null)}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
                <div className="cwui-form-note">{isEnglish ? 'Enter the IP address or FQDN of the Email gateway.' : '请输入电子邮件网关的 IP 地址或 FQDN。'}</div>
              </div></div>
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          ) : (
            <div className="cwui-form">
              {FORMAT_FIELDS.map((field) => (
                <CwFormRow key={field.key} label={field.label}><input id={`cw-email-format-${field.key}`} className="cwui-input" value={editor.formats[field.key] ?? ''} maxLength={4096} spellCheck={false} onChange={(event) => { const next = { ...editor.formats }; if (event.target.value) next[field.key] = event.target.value; else delete next[field.key]; updateEditor({ formats: next }) }} /></CwFormRow>
              ))}
              <div className="cwui-form-section">{isEnglish ? 'Escaping' : '转义'}</div>
              <CwFormRow label={isEnglish ? 'Escaped Characters' : '转义字符集'}><input id="cw-email-escaped" className="cwui-input" value={editor.escapedCharacters} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ escapedCharacters: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Escape Character' : '转义字符'}><input id="cw-email-escapechar" className="cwui-input" value={editor.escapeCharacter} maxLength={1} spellCheck={false} onChange={(event) => updateEditor({ escapeCharacter: event.target.value })} /></CwFormRow>
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          )}
        </CwDialog>
      ) : null}
      {serverDraft ? (
        <CwDialog title={isEnglish ? 'Email Server' : '电子邮件服务器'} isEnglish={isEnglish} onCancel={() => { setServerDraft(null); setServerIndex(null); setServerError('') }} onConfirm={saveServer} confirmDisabled={!serverDraft.name.trim() || !serverDraft.from.trim() || !serverDraft.to.trim() || !serverDraft.gateway.trim()} width={620}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-email-server-name" className="cwui-input" value={serverDraft.name} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateServerDraft({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Email Display Name' : '邮件显示名称'}><input id="cw-email-server-display" className="cwui-input" value={serverDraft.displayName} spellCheck={false} onChange={(event) => updateServerDraft({ displayName: event.target.value })} /></CwFormRow>
            <CwFormRow label="From"><input id="cw-email-server-from" className="cwui-input" value={serverDraft.from} placeholder="admin@example.com" spellCheck={false} onChange={(event) => updateServerDraft({ from: event.target.value })} /></CwFormRow>
            <CwFormRow label="To"><input id="cw-email-server-to" className="cwui-input" value={serverDraft.to} placeholder="alerts@example.com" spellCheck={false} onChange={(event) => updateServerDraft({ to: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Additional Recipient' : '附加收件人'}><input id="cw-email-server-also" className="cwui-input" value={serverDraft.alsoTo} spellCheck={false} onChange={(event) => updateServerDraft({ alsoTo: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Email Gateway' : '邮件网关'}><input id="cw-email-server-gateway" className="cwui-input" value={serverDraft.gateway} placeholder="192.168.1.10" spellCheck={false} onChange={(event) => updateServerDraft({ gateway: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Type' : '类型'}><select id="cw-email-server-protocol" className="cwui-select" value={serverDraft.protocol} onChange={(event) => updateServerDraft({ protocol: event.target.value as Protocol })}><option value="SMTP">SMTP</option><option value="TLS">TLS</option></select></CwFormRow>
            <CwFormRow label={isEnglish ? 'Port' : '端口'}><input id="cw-email-server-port" className="cwui-input" value={serverDraft.port} maxLength={5} spellCheck={false} onChange={(event) => updateServerDraft({ port: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'TLS Version' : 'TLS 版本'}><select id="cw-email-server-tls" className="cwui-select" value={serverDraft.tlsVersion} onChange={(event) => updateServerDraft({ tlsVersion: event.target.value as TlsVersion })}><option value="1.2">1.2</option><option value="1.1">1.1</option></select></CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Method' : '身份验证方法'}><select id="cw-email-server-auth" className="cwui-select" value={serverDraft.auth} onChange={(event) => updateServerDraft({ auth: event.target.value as Auth })}><option value="Auto">Auto</option><option value="Login">Login</option><option value="Plain">Plain</option></select></CwFormRow>
            <CwFormRow label={isEnglish ? 'Certificate Profile' : '证书配置文件'}><input id="cw-email-server-cert" className="cwui-input" value={serverDraft.certificateProfile} spellCheck={false} onChange={(event) => updateServerDraft({ certificateProfile: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Username' : '用户名'}><input id="cw-email-server-username" className="cwui-input" value={serverDraft.username} spellCheck={false} autoComplete="off" onChange={(event) => updateServerDraft({ username: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Password' : '密码'}><input id="cw-email-server-password" type="password" className="cwui-input" value={serverDraft.password} autoComplete="new-password" placeholder={isEnglish ? 'Leave blank to keep existing password' : '留空以保留现有密码'} onChange={(event) => updateServerDraft({ password: event.target.value })} /></CwFormRow>
            {serverError ? <div className="cwui-form-error">{serverError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
