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

type LdapType = 'active-directory' | 'e-directory' | 'sun' | 'other'
type LdapServer = { entry: XmlElement | null; name: string; address: string; port: string }
type LdapRow = { entry: XmlElement; key: string; name: string; adminUseOnly: boolean; ldapType: LdapType; base: string; bindDn: string; bindTimeout: string; searchTimeout: string; retryInterval: string; ssl: boolean; verifyCert: boolean; servers: LdapServer[] }
type LdapEditor = { isNew: boolean; originalName: string; name: string; adminUseOnly: boolean; ldapType: LdapType; base: string; bindDn: string; password: string; confirmPassword: string; bindTimeout: string; searchTimeout: string; retryInterval: string; ssl: boolean; verifyCert: boolean; servers: LdapServer[]; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function emptyServer(): LdapServer { return { entry: null, name: '', address: '', port: '389' } }
function readServer(entry: XmlElement): LdapServer { return { entry: cloneElement(entry), name: entry.attributes.name ?? '', address: readText(entry, 'address'), port: readText(entry, 'port', '389') || '389' } }
function readRow(entry: XmlElement): LdapRow {
  const type = readText(entry, 'ldap-type')
  return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', adminUseOnly: readText(entry, 'admin-use-only') === 'yes', ldapType: (['active-directory', 'e-directory', 'sun', 'other'].includes(type) ? type : 'other') as LdapType, base: readText(entry, 'base'), bindDn: readText(entry, 'bind-dn'), bindTimeout: readText(entry, 'bind-timelimit', '30') || '30', searchTimeout: readText(entry, 'timelimit', '30') || '30', retryInterval: readText(entry, 'retry-interval', '60') || '60', ssl: readText(entry, 'ssl', 'yes') === 'yes', verifyCert: readText(entry, 'verify-server-certificate') === 'yes', servers: (childOf(entry, 'server')?.children ?? []).filter((child) => child.tag === 'entry').map(readServer) }
}
function toEditor(row: LdapRow): LdapEditor { return { isNew: false, originalName: row.name, name: row.name, adminUseOnly: row.adminUseOnly, ldapType: row.ldapType, base: row.base, bindDn: row.bindDn, password: '', confirmPassword: '', bindTimeout: row.bindTimeout, searchTimeout: row.searchTimeout, retryInterval: row.retryInterval, ssl: row.ssl, verifyCert: row.verifyCert, servers: row.servers, entry: cloneElement(row.entry) } }
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function setBool(entry: XmlElement, tag: string, value: boolean): void { setLeaf(entry, tag, value ? 'yes' : '') }
function applyProfile(editor: LdapEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['admin-use-only', 'ldap-type', 'server', 'ssl', 'verify-server-certificate', 'base', 'bind-dn', 'bind-password', 'timelimit', 'bind-timelimit', 'retry-interval'].includes(child.tag))
  setBool(entry, 'admin-use-only', editor.adminUseOnly)
  setLeaf(entry, 'ldap-type', editor.ldapType)
  setLeaf(entry, 'base', editor.base.trim())
  setLeaf(entry, 'bind-dn', editor.bindDn.trim())
  if (editor.password) setLeaf(entry, 'bind-password', editor.password)
  setLeaf(entry, 'bind-timelimit', editor.bindTimeout.trim())
  setLeaf(entry, 'timelimit', editor.searchTimeout.trim())
  setLeaf(entry, 'retry-interval', editor.retryInterval.trim())
  setLeaf(entry, 'ssl', editor.ssl ? 'yes' : 'no')
  setBool(entry, 'verify-server-certificate', editor.verifyCert)
  if (editor.servers.length > 0) {
    const servers = emptyElement('server')
    for (const item of editor.servers) {
      const serverEntry = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() })
      serverEntry.attributes.name = item.name.trim()
      setLeaf(serverEntry, 'address', item.address.trim())
      setLeaf(serverEntry, 'port', item.port.trim())
      servers.children.push(serverEntry)
    }
    entry.children.push(servers)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }
function validHost(value: string): boolean { return /^[A-Za-z0-9:._-]+$/.test(value) && value.length <= 63 }
function validPort(value: string): boolean { return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65535 }
function validRange(value: string, min: number, max: number): boolean { return /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max }
function validDn(value: string): boolean { return !/[\u0000-\u001f\u007f]/.test(value) && value.length <= 255 }

export function ClassicLdapProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<LdapRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<LdapEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/server-profile/ldap'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'server-profile' }, { key: 'ldap' }], [])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: base }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map(readRow))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [base, reloadKey, steps])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.ldapType, row.base, row.bindDn, row.servers.map((server) => `${server.name} ${server.address}`).join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', adminUseOnly: false, ldapType: 'other', base: '', bindDn: '', password: '', confirmPassword: '', bindTimeout: '30', searchTimeout: '30', retryInterval: '60', ssl: true, verifyCert: false, servers: [], entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: LdapRow): void => { setEditor(toEditor(row)); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), servers: row.servers.map((server) => ({ ...server, entry: null })), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<LdapEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const updateServer = (index: number, patch: Partial<LdapServer>): void => { if (!editor) return; updateEditor({ servers: editor.servers.map((item, idx) => idx === index ? { ...item, ...patch } : item) }) }
  const addServer = (): void => { if (!editor) return; updateEditor({ servers: [...editor.servers, emptyServer()] }) }
  const removeServer = (index: number): void => { if (!editor) return; updateEditor({ servers: editor.servers.filter((_, idx) => idx !== index) }) }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this LDAP server profile will be lost on close.' : '当前 LDAP 服务器配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an LDAP server profile name.' : '请输入 LDAP 服务器配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An LDAP server profile with this name already exists.' : '已存在同名 LDAP 服务器配置文件。'); return }
    if (!validDn(editor.base.trim()) || !validDn(editor.bindDn.trim())) { setFormError(isEnglish ? 'Base DN and Bind DN must not contain control characters and are limited to 255 characters.' : 'Base DN 与 Bind DN 不能包含控制字符，且长度不超过 255。'); return }
    if (editor.isNew && !editor.password) { setFormError(isEnglish ? 'Password is required.' : 'Password 必填。'); return }
    if (editor.password !== editor.confirmPassword) { setFormError(isEnglish ? 'Password and Confirm Password must match.' : 'Password 与 Confirm Password 必须一致。'); return }
    if (!validRange(editor.bindTimeout, 1, 60)) { setFormError(isEnglish ? 'Bind Timeout must be 1–60 seconds.' : 'Bind Timeout 必须为 1–60 秒。'); return }
    if (!validRange(editor.searchTimeout, 1, 30)) { setFormError(isEnglish ? 'Search Timeout must be 1–30 seconds.' : 'Search Timeout 必须为 1–30 秒。'); return }
    if (!validRange(editor.retryInterval, 60, 3600)) { setFormError(isEnglish ? 'Retry Interval must be 60–3600 seconds.' : 'Retry Interval 必须为 60–3600 秒。'); return }
    for (const [index, server] of editor.servers.entries()) {
      if (!server.name.trim() || !validName(server.name.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: name is required (up to 31 safe characters).` : `第 ${index + 1} 个服务器：名称必填（最多 31 个安全字符）。`); return }
      if (!validHost(server.address.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: enter a valid host or IP.` : `第 ${index + 1} 个服务器：请输入有效主机或 IP。`); return }
      if (!validPort(server.port.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: port must be 1–65535.` : `第 ${index + 1} 个服务器：端口必须为 1–65535。`); return }
    }
    if (new Set(editor.servers.map((server) => server.name.trim().toLowerCase())).size !== editor.servers.length) { setFormError(isEnglish ? 'Server names must be unique.' : '服务器名称必须唯一。'); return }
    if (editor.servers.length === 0) { setFormError(isEnglish ? 'Add at least one LDAP server.' : '请至少添加一个 LDAP 服务器。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `LDAP server profile “${name}” created (not yet committed).` : `已创建 LDAP 服务器配置文件“${name}”（尚未提交）。`) : (isEnglish ? `LDAP server profile “${name}” saved (not yet committed).` : `已保存 LDAP 服务器配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete LDAP Server Profile' : '删除 LDAP 服务器配置文件', message: selectedRows.length === 1 ? (isEnglish ? `Delete LDAP server profile “${selectedRows[0].name}”?` : `确定删除 LDAP 服务器配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected LDAP server profiles?` : `确定删除选中的 ${selectedRows.length} 个 LDAP 服务器配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} LDAP server profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个 LDAP 服务器配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Servers', 'Others']
    const lines = rows.map((row) => [row.name, 'shared', row.servers.map((server) => server.address).join('; '), `Type: ${row.ldapType}, Base DN: ${row.base}, Bind DN: ${row.bindDn}, SSL/TLS: ${row.ssl ? 'yes' : 'no'}, Verify Cert: ${row.verifyCert ? 'yes' : 'no'}, Bind Timeout: ${row.bindTimeout}s, Search Timeout: ${row.searchTimeout}s, Retry Interval: ${row.retryInterval}s`].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'ldap-server-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 220, render: (row: LdapRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 110, render: () => 'shared' },
    { key: 'servers', label: isEnglish ? 'SERVERS' : '服务器', width: 240, render: (row: LdapRow) => row.servers.map((server) => server.address).join(', ') || '—' },
    { key: 'others', label: isEnglish ? 'OTHERS' : '其他', width: 460, render: (row: LdapRow) => `Type: ${row.ldapType}, SSL/TLS: ${row.ssl ? 'yes' : 'no'}, Base DN: ${row.base || '—'}` }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-ldap-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：LDAP 服务器配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load LDAP server profiles: ' : 'LDAP 服务器配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'LDAP Server Profile' : 'LDAP 服务器配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={800}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Profile Name' : '配置文件名称'}><input id="cw-ldap-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-ldap-adminonly" type="checkbox" checked={editor.adminUseOnly} onChange={(event) => updateEditor({ adminUseOnly: event.target.checked })} /><span>{isEnglish ? 'Administrator Use Only' : '仅供管理员使用'}</span></label></CwFormRow>
            <div className="cwui-form-section">{isEnglish ? 'Server List' : '服务器列表'}</div>
            <div className="cwui-form-row"><div className="cwui-form-label" /><div className="cwui-form-control">
              <table className="cwui-auth-grid cwui-lf-match-table">
                <thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'LDAP SERVER' : 'LDAP 服务器'}</th><th>{isEnglish ? 'PORT' : '端口'}</th><th /></tr></thead>
                <tbody>
                  {editor.servers.length === 0 ? <tr><td colSpan={4} className="cwui-auth-empty" /></tr> : editor.servers.map((server, index) => (
                    <tr key={index}>
                      <td><input id={`cw-ldap-server-name-${index}`} className="cwui-input" value={server.name} maxLength={31} spellCheck={false} onChange={(event) => updateServer(index, { name: event.target.value })} /></td>
                      <td><input id={`cw-ldap-server-address-${index}`} className="cwui-input" value={server.address} placeholder="192.168.1.20" spellCheck={false} onChange={(event) => updateServer(index, { address: event.target.value })} /></td>
                      <td><input id={`cw-ldap-server-port-${index}`} className="cwui-input" value={server.port} maxLength={5} spellCheck={false} onChange={(event) => updateServer(index, { port: event.target.value })} /></td>
                      <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => removeServer(index)}><CircleMinus size={12} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div><button id="cw-ldap-add-server" type="button" className="cwui-btn" onClick={addServer}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
              <div className="cwui-form-note">{isEnglish ? 'Enter the IP address or FQDN of the LDAP server.' : '请输入 LDAP 服务器的 IP 地址或 FQDN。'}</div>
            </div></div>
            <div className="cwui-form-section">{isEnglish ? 'Server Settings' : '服务器设置'}</div>
            <CwFormRow label={isEnglish ? 'Type' : '类型'}><select id="cw-ldap-type" className="cwui-select" value={editor.ldapType} onChange={(event) => updateEditor({ ldapType: event.target.value as LdapType })}><option value="active-directory">active-directory</option><option value="e-directory">e-directory</option><option value="sun">sun</option><option value="other">other</option></select></CwFormRow>
            <CwFormRow label={isEnglish ? 'Base DN' : 'Base DN'}><input id="cw-ldap-base" className="cwui-input" value={editor.base} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ base: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Bind DN' : 'Bind DN'}><input id="cw-ldap-binddn" className="cwui-input" value={editor.bindDn} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ bindDn: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Password' : '密码'}><input id="cw-ldap-password" type="password" className="cwui-input" value={editor.password} autoComplete="new-password" placeholder={editor.isNew ? '' : (isEnglish ? 'Leave blank to keep existing password' : '留空以保留现有密码')} onChange={(event) => updateEditor({ password: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Confirm Password' : '确认密码'}><input id="cw-ldap-confirm" type="password" className="cwui-input" value={editor.confirmPassword} autoComplete="new-password" onChange={(event) => updateEditor({ confirmPassword: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Bind Timeout' : 'Bind Timeout'}><input id="cw-ldap-bindtimeout" className="cwui-input" value={editor.bindTimeout} maxLength={2} spellCheck={false} onChange={(event) => updateEditor({ bindTimeout: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Search Timeout' : 'Search Timeout'}><input id="cw-ldap-searchtimeout" className="cwui-input" value={editor.searchTimeout} maxLength={2} spellCheck={false} onChange={(event) => updateEditor({ searchTimeout: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Retry Interval' : 'Retry Interval'}><input id="cw-ldap-retryinterval" className="cwui-input" value={editor.retryInterval} maxLength={4} spellCheck={false} onChange={(event) => updateEditor({ retryInterval: event.target.value })} /></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-ldap-ssl" type="checkbox" checked={editor.ssl} onChange={(event) => updateEditor({ ssl: event.target.checked })} /><span>{isEnglish ? 'Require SSL/TLS secured connection' : '要求 SSL/TLS 安全连接'}</span></label></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-ldap-verify" type="checkbox" checked={editor.verifyCert} onChange={(event) => updateEditor({ verifyCert: event.target.checked })} /><span>{isEnglish ? 'Verify Server Certificate for SSL sessions' : '验证 SSL 会话的服务器证书'}</span></label></CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
