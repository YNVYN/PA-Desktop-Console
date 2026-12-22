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

const PROTOCOLS = ['CHAP', 'PAP', 'PEAP-MSCHAPv2', 'PEAP-with-GTC', 'EAP-TTLS-with-PAP'] as const
type Protocol = (typeof PROTOCOLS)[number]
type RadiusServer = { entry: XmlElement | null; name: string; address: string; secret: string; port: string }
type RadiusRow = { entry: XmlElement; key: string; name: string; timeout: string; retries: string; adminUseOnly: boolean; protocol: Protocol; anonOuterId: boolean; allowPwdChange: boolean; certProfile: string; servers: RadiusServer[] }
type RadiusEditor = { isNew: boolean; originalName: string; name: string; timeout: string; retries: string; adminUseOnly: boolean; protocol: Protocol; anonOuterId: boolean; allowPwdChange: boolean; certProfile: string; servers: RadiusServer[]; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function emptyServer(): RadiusServer { return { entry: null, name: '', address: '', secret: '', port: '1812' } }
function readServer(entry: XmlElement): RadiusServer { return { entry: cloneElement(entry), name: entry.attributes.name ?? '', address: readText(entry, 'ip-address'), secret: '', port: readText(entry, 'port', '1812') || '1812' } }
function protocolHasCert(protocol: Protocol): boolean { return protocol !== 'CHAP' && protocol !== 'PAP' }
function readRow(entry: XmlElement): RadiusRow {
  const protocolNode = childOf(entry, 'protocol')
  const protocolKey = protocolNode?.children.find((child) => PROTOCOLS.includes(child.tag as Protocol))?.tag
  const protocol = (protocolKey as Protocol) ?? 'PEAP-MSCHAPv2'
  const protocolData = childOf(protocolNode, protocol)
  return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', timeout: readText(entry, 'timeout', '3') || '3', retries: readText(entry, 'retries', '3') || '3', adminUseOnly: readText(entry, 'admin-use-only') === 'yes', protocol, anonOuterId: readText(protocolData, 'anon-outer-id', 'yes') !== 'no', allowPwdChange: readText(protocolData, 'allow-pwd-change') === 'yes', certProfile: readText(protocolData, 'radius-cert-profile'), servers: (childOf(entry, 'server')?.children ?? []).filter((child) => child.tag === 'entry').map(readServer) }
}
function toEditor(row: RadiusRow): RadiusEditor { return { isNew: false, originalName: row.name, name: row.name, timeout: row.timeout, retries: row.retries, adminUseOnly: row.adminUseOnly, protocol: row.protocol, anonOuterId: row.anonOuterId, allowPwdChange: row.allowPwdChange, certProfile: row.certProfile, servers: row.servers, entry: cloneElement(row.entry) } }
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function setBool(entry: XmlElement, tag: string, value: boolean): void { setLeaf(entry, tag, value ? 'yes' : '') }
function applyProfile(editor: RadiusEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['timeout', 'retries', 'admin-use-only', 'protocol', 'server'].includes(child.tag))
  setLeaf(entry, 'timeout', editor.timeout.trim())
  setLeaf(entry, 'retries', editor.retries.trim())
  setBool(entry, 'admin-use-only', editor.adminUseOnly)
  const protocol = emptyElement('protocol')
  const branch = emptyElement(editor.protocol)
  if (protocolHasCert(editor.protocol)) {
    if (editor.protocol === 'PEAP-MSCHAPv2') setBool(branch, 'allow-pwd-change', editor.allowPwdChange)
    setBool(branch, 'anon-outer-id', editor.anonOuterId)
    setLeaf(branch, 'radius-cert-profile', editor.certProfile.trim())
  }
  protocol.children.push(branch)
  entry.children.push(protocol)
  if (editor.servers.length > 0) {
    const servers = emptyElement('server')
    for (const item of editor.servers) {
      const serverEntry = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() })
      serverEntry.attributes.name = item.name.trim()
      setLeaf(serverEntry, 'ip-address', item.address.trim())
      if (item.secret) setLeaf(serverEntry, 'secret', item.secret)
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
function othersSummary(row: Pick<RadiusRow, 'timeout' | 'retries' | 'adminUseOnly' | 'protocol' | 'anonOuterId' | 'allowPwdChange' | 'certProfile'>): string {
  return `Timeout: ${row.timeout}s, Retries: ${row.retries}, Protocol: ${row.protocol}${row.adminUseOnly ? ', Admin Use Only' : ''}${protocolHasCert(row.protocol) ? `, Anonymous Outer ID: ${row.anonOuterId ? 'yes' : 'no'}${row.certProfile ? `, Cert Profile: ${row.certProfile}` : ''}` : ''}`
}

export function ClassicRadiusProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<RadiusRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<RadiusEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/server-profile/radius'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'server-profile' }, { key: 'radius' }], [])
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
    return sorted.filter((row) => [row.name, row.servers.map((server) => `${server.name} ${server.address}`).join(' '), row.protocol, row.timeout, row.retries].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', timeout: '3', retries: '3', adminUseOnly: false, protocol: 'CHAP', anonOuterId: true, allowPwdChange: false, certProfile: '', servers: [], entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: RadiusRow): void => { setEditor(toEditor(row)); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), servers: row.servers.map((server) => ({ ...server, entry: null })), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<RadiusEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const updateServer = (index: number, patch: Partial<RadiusServer>): void => { if (!editor) return; updateEditor({ servers: editor.servers.map((item, idx) => idx === index ? { ...item, ...patch } : item) }) }
  const addServer = (): void => { if (!editor) return; updateEditor({ servers: [...editor.servers, emptyServer()] }) }
  const removeServer = (index: number): void => { if (!editor) return; updateEditor({ servers: editor.servers.filter((_, idx) => idx !== index) }) }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this RADIUS server profile will be lost on close.' : '当前 RADIUS 服务器配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a RADIUS server profile name.' : '请输入 RADIUS 服务器配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A RADIUS server profile with this name already exists.' : '已存在同名 RADIUS 服务器配置文件。'); return }
    if (!/^\d+$/.test(editor.timeout) || Number(editor.timeout) < 1 || Number(editor.timeout) > 120) { setFormError(isEnglish ? 'Timeout must be 1–120 seconds.' : 'Timeout 必须为 1–120 秒。'); return }
    if (!/^\d+$/.test(editor.retries) || Number(editor.retries) < 1 || Number(editor.retries) > 5) { setFormError(isEnglish ? 'Retries must be 1–5.' : 'Retries 必须为 1–5。'); return }
    for (const [index, server] of editor.servers.entries()) {
      if (!server.name.trim() || !validName(server.name.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: name is required (up to 31 safe characters).` : `第 ${index + 1} 个服务器：名称必填（最多 31 个安全字符）。`); return }
      if (!validHost(server.address.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: enter a valid host or IP.` : `第 ${index + 1} 个服务器：请输入有效主机或 IP。`); return }
      if (!server.secret) { setFormError(isEnglish ? `Server row ${index + 1}: secret is required.` : `第 ${index + 1} 个服务器：secret 必填。`); return }
      if (!validPort(server.port.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: port must be 1–65535.` : `第 ${index + 1} 个服务器：端口必须为 1–65535。`); return }
    }
    if (new Set(editor.servers.map((server) => server.name.trim().toLowerCase())).size !== editor.servers.length) { setFormError(isEnglish ? 'Server names must be unique.' : '服务器名称必须唯一。'); return }
    if (editor.servers.length === 0) { setFormError(isEnglish ? 'Add at least one RADIUS server.' : '请至少添加一个 RADIUS 服务器。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `RADIUS server profile “${name}” created (not yet committed).` : `已创建 RADIUS 服务器配置文件“${name}”（尚未提交）。`) : (isEnglish ? `RADIUS server profile “${name}” saved (not yet committed).` : `已保存 RADIUS 服务器配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete RADIUS Server Profile' : '删除 RADIUS 服务器配置文件', message: selectedRows.length === 1 ? (isEnglish ? `Delete RADIUS server profile “${selectedRows[0].name}”?` : `确定删除 RADIUS 服务器配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected RADIUS server profiles?` : `确定删除选中的 ${selectedRows.length} 个 RADIUS 服务器配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} RADIUS server profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个 RADIUS 服务器配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Servers', 'Others']
    const lines = rows.map((row) => [row.name, 'shared', row.servers.map((server) => server.address).join('; '), othersSummary(row)].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'radius-server-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 220, render: (row: RadiusRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 120, render: () => 'shared' },
    { key: 'servers', label: isEnglish ? 'SERVERS' : '服务器', width: 300, render: (row: RadiusRow) => row.servers.map((server) => server.address).join(', ') || '—' },
    { key: 'others', label: isEnglish ? 'OTHERS' : '其他', width: 360, render: (row: RadiusRow) => othersSummary(row) }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-radius-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：RADIUS 服务器配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load RADIUS server profiles: ' : 'RADIUS 服务器配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'RADIUS Server Profile' : 'RADIUS 服务器配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={600}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Profile Name' : '配置文件名称'}><input id="cw-radius-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-radius-adminonly" type="checkbox" checked={editor.adminUseOnly} onChange={(event) => updateEditor({ adminUseOnly: event.target.checked })} /><span>{isEnglish ? 'Administrator Use Only' : '仅供管理员使用'}</span></label></CwFormRow>
            <div className="cwui-form-section">{isEnglish ? 'Server Settings' : '服务器设置'}</div>
            <CwFormRow label={isEnglish ? 'Timeout (sec)' : '超时（秒）'}><input id="cw-radius-timeout" className="cwui-input" value={editor.timeout} maxLength={3} spellCheck={false} onChange={(event) => updateEditor({ timeout: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Retries' : '重试次数'}><input id="cw-radius-retries" className="cwui-input" value={editor.retries} maxLength={1} spellCheck={false} onChange={(event) => updateEditor({ retries: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Protocol' : '认证协议'}><select id="cw-radius-protocol" className="cwui-select" value={editor.protocol} onChange={(event) => updateEditor({ protocol: event.target.value as Protocol })}>{PROTOCOLS.map((item) => <option key={item} value={item}>{item}</option>)}</select></CwFormRow>
            {protocolHasCert(editor.protocol) ? (
              <>
                {editor.protocol === 'PEAP-MSCHAPv2' ? <CwFormRow label=""><label className="cwui-check"><input id="cw-radius-allowpwd" type="checkbox" checked={editor.allowPwdChange} onChange={(event) => updateEditor({ allowPwdChange: event.target.checked })} /><span>{isEnglish ? 'Allow users to change passwords after expiry' : '允许用户在到期后修改密码'}</span></label></CwFormRow> : null}
                <CwFormRow label=""><label className="cwui-check"><input id="cw-radius-anon" type="checkbox" checked={editor.anonOuterId} onChange={(event) => updateEditor({ anonOuterId: event.target.checked })} /><span>{isEnglish ? 'Make Outer Identity Anonymous' : '匿名化外部身份'}</span></label></CwFormRow>
                <CwFormRow label={isEnglish ? 'Certificate Profile' : '证书配置文件'}><input id="cw-radius-cert" className="cwui-input" value={editor.certProfile} spellCheck={false} onChange={(event) => updateEditor({ certProfile: event.target.value })} /></CwFormRow>
              </>
            ) : null}
            <div className="cwui-form-section">{isEnglish ? 'Servers' : '服务器'}</div>
            <div className="cwui-form-row"><div className="cwui-form-label" /><div className="cwui-form-control">
              <table className="cwui-auth-grid cwui-lf-match-table">
                <thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'RADIUS SERVER' : 'RADIUS 服务器'}</th><th>SECRET</th><th>PORT</th><th /></tr></thead>
                <tbody>
                  {editor.servers.length === 0 ? <tr><td colSpan={5} className="cwui-auth-empty" /></tr> : editor.servers.map((server, index) => (
                    <tr key={index}>
                      <td><input id={`cw-radius-server-name-${index}`} className="cwui-input" value={server.name} maxLength={31} spellCheck={false} onChange={(event) => updateServer(index, { name: event.target.value })} /></td>
                      <td><input id={`cw-radius-server-address-${index}`} className="cwui-input" value={server.address} placeholder="192.168.1.20" spellCheck={false} onChange={(event) => updateServer(index, { address: event.target.value })} /></td>
                      <td><input id={`cw-radius-server-secret-${index}`} type="password" className="cwui-input" value={server.secret} autoComplete="new-password" onChange={(event) => updateServer(index, { secret: event.target.value })} /></td>
                      <td><input id={`cw-radius-server-port-${index}`} className="cwui-input" value={server.port} maxLength={5} spellCheck={false} onChange={(event) => updateServer(index, { port: event.target.value })} /></td>
                      <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => removeServer(index)}><CircleMinus size={12} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div><button id="cw-radius-add-server" type="button" className="cwui-btn" onClick={addServer}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
              <div className="cwui-form-note">{isEnglish ? 'Enter the IP address or FQDN of the RADIUS server.' : '请输入 RADIUS 服务器的 IP 地址或 FQDN。'}</div>
            </div></div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
