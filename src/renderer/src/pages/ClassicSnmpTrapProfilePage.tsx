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

type Version = 'V2c' | 'V3'
const AUTH_PROTOS = ['SHA', 'SHA-224', 'SHA-256', 'SHA-384', 'SHA-512']
const PRIV_PROTOS = ['AES', 'AES-192', 'AES-256']
type SnmpServer = { entry: XmlElement | null; name: string; manager: string; community: string; user: string; engineid: string; authpwd: string; privpwd: string; authproto: string; privproto: string }
type SnmpRow = SnmpServer & { profileName: string; location: string; version: Version; key: string }
type SnmpEditor = { isNew: boolean; originalName: string; name: string; version: Version; servers: SnmpServer[]; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function emptyServer(): SnmpServer { return { entry: null, name: '', manager: '', community: '', user: '', engineid: '', authpwd: '', privpwd: '', authproto: 'SHA', privproto: 'AES' } }
function readVersion(entry: XmlElement): Version { return childOf(entry, 'version')?.children.some((child) => child.tag === 'v3') ? 'V3' : 'V2c' }
function readServer(entry: XmlElement, version: Version): SnmpServer {
  return { entry: cloneElement(entry), name: entry.attributes.name ?? '', manager: readText(entry, 'manager'), community: readText(entry, 'community'), user: readText(entry, 'user'), engineid: readText(entry, 'engineid'), authpwd: '', privpwd: '', authproto: readText(entry, 'authproto', 'SHA') || 'SHA', privproto: readText(entry, 'privproto', 'AES') || 'AES' }
}
function toEditor(entry: XmlElement): SnmpEditor {
  const version = readVersion(entry)
  const versionNode = childOf(entry, 'version')
  const serverNode = childOf(versionNode, version === 'V3' ? 'v3' : 'v2c')
  const servers = (childOf(serverNode, 'server')?.children ?? []).filter((child) => child.tag === 'entry').map((item) => readServer(item, version))
  return { isNew: false, originalName: entry.attributes.name ?? '', name: entry.attributes.name ?? '', version, servers, entry: cloneElement(entry) }
}
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function applyProfile(editor: SnmpEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => child.tag !== 'version')
  const version = emptyElement('version')
  const group = emptyElement(editor.version === 'V3' ? 'v3' : 'v2c')
  if (editor.servers.length > 0) {
    const serverNode = emptyElement('server')
    for (const item of editor.servers) {
      const serverEntry = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() })
      serverEntry.attributes.name = item.name.trim()
      setLeaf(serverEntry, 'manager', item.manager.trim())
      if (editor.version === 'V2c') {
        setLeaf(serverEntry, 'community', item.community)
      } else {
        setLeaf(serverEntry, 'user', item.user.trim())
        setLeaf(serverEntry, 'engineid', item.engineid.trim())
        setLeaf(serverEntry, 'authproto', item.authproto)
        setLeaf(serverEntry, 'privproto', item.privproto)
        if (item.authpwd) setLeaf(serverEntry, 'authpwd', item.authpwd)
        if (item.privpwd) setLeaf(serverEntry, 'privpwd', item.privpwd)
      }
      serverNode.children.push(serverEntry)
    }
    group.children.push(serverNode)
  }
  version.children.push(group)
  entry.children.push(version)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }
function validManager(value: string): boolean { return /^[A-Za-z0-9:._-]+$/.test(value) && value.length <= 63 }

export function ClassicSnmpTrapProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<SnmpEditor | null>(null)
  const [serverDraft, setServerDraft] = useState<SnmpServer | null>(null)
  const [serverIndex, setServerIndex] = useState<number | null>(null)
  const [serverError, setServerError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/log-settings/snmptrap'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'log-settings' }, { key: 'snmptrap' }], [])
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

  const rows = useMemo<SnmpRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: SnmpRow[] = []
    for (const entry of [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))) {
      const profileName = entry.attributes.name ?? ''
      const version = readVersion(entry)
      const versionNode = childOf(entry, 'version')
      const serverNode = childOf(versionNode, version === 'V3' ? 'v3' : 'v2c')
      const servers = (childOf(serverNode, 'server')?.children ?? []).filter((child) => child.tag === 'entry').map((item) => readServer(item, version))
      if (servers.length === 0) out.push({ ...emptyServer(), profileName, location: 'shared', version, key: `${profileName}:--` })
      else for (const server of servers) out.push({ ...server, profileName, location: 'shared', version, key: `${profileName}:${server.name}` })
    }
    if (!needle) return out
    return out.filter((row) => [row.profileName, row.version, row.name, row.manager, row.community, row.user].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', version: 'V2c', servers: [], entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: SnmpRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    setEditor(entry ? toEditor(entry) : { isNew: false, originalName: row.profileName, name: row.profileName, version: row.version, servers: [], entry: null })
    setFormError(''); setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const entry = entries.find((item) => item.attributes.name === selectedRows[0].profileName)
    if (!entry) return
    setEditor({ ...toEditor(entry), isNew: true, originalName: '', name: uniqueCopyName(selectedRows[0].profileName, entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<SnmpEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this SNMP trap server profile will be lost on close.' : '当前 SNMP 陷阱服务器配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const openServer = (index: number | null): void => {
    if (!editor) return
    if (index === null) setServerDraft(emptyServer())
    else setServerDraft({ ...editor.servers[index], authpwd: '', privpwd: '' })
    setServerIndex(index); setServerError('')
  }
  const updateServerDraft = (patch: Partial<SnmpServer>): void => { setServerDraft((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setServerError('') }
  const saveServer = (): void => {
    if (!editor || !serverDraft) return
    const name = serverDraft.name.trim()
    if (!name || !validName(name)) { setServerError(isEnglish ? 'Enter a server name (up to 31 letters, numbers, dots, underscores or hyphens).' : '请输入服务器名称（最多 31 个字母、数字、点、下划线或短横线）。'); return }
    if (editor.servers.some((item, idx) => idx !== serverIndex && item.name.toLowerCase() === name.toLowerCase())) { setServerError(isEnglish ? 'A server with this name already exists.' : '已存在同名服务器。'); return }
    if (!validManager(serverDraft.manager.trim())) { setServerError(isEnglish ? 'Enter a valid SNMP manager IP address or FQDN.' : '请输入有效的 SNMP 管理器 IP 或 FQDN。'); return }
    if (editor.version === 'V2c' && !serverDraft.community.trim()) { setServerError(isEnglish ? 'Community is required for V2c.' : 'V2c 必须填写 Community。'); return }
    if (editor.version === 'V3' && !serverDraft.user.trim()) { setServerError(isEnglish ? 'User is required for V3.' : 'V3 必须填写 User。'); return }
    if (editor.version === 'V3' && (serverDraft.authpwd || serverDraft.privpwd) && (serverDraft.authpwd.length < 8 || serverDraft.privpwd.length < 8)) { setServerError(isEnglish ? 'V3 authentication/privacy passwords must be at least 8 characters.' : 'V3 认证/隐私密码至少 8 个字符。'); return }
    const next: SnmpServer = { ...serverDraft, name, manager: serverDraft.manager.trim(), community: serverDraft.community.trim(), user: serverDraft.user.trim(), engineid: serverDraft.engineid.trim() }
    updateEditor({ servers: serverIndex === null ? [...editor.servers, next] : editor.servers.map((item, idx) => idx === serverIndex ? next : item) })
    setServerDraft(null); setServerIndex(null); setServerError('')
  }
  const deleteServer = (index: number): void => { if (!editor) return; updateEditor({ servers: editor.servers.filter((_, idx) => idx !== index) }) }
  const cloneServer = (index: number): void => {
    if (!editor) return
    const original = editor.servers[index]
    const name = uniqueCopyName(original.name, editor.servers.map((item) => item.name), 31)
    setServerDraft({ ...original, name, authpwd: '', privpwd: '', entry: original.entry ? cloneElement(original.entry) : null })
    setServerIndex(null); setServerError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an SNMP trap server profile name.' : '请输入 SNMP 陷阱服务器配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An SNMP trap server profile with this name already exists.' : '已存在同名 SNMP 陷阱服务器配置文件。'); return }
    if (editor.servers.length === 0) { setFormError(isEnglish ? 'Add at least one SNMP manager.' : '请至少添加一个 SNMP 管理器。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `SNMP trap server profile “${name}” created (not yet committed).` : `已创建 SNMP 陷阱服务器配置文件“${name}”（尚未提交）。`) : (isEnglish ? `SNMP trap server profile “${name}” saved (not yet committed).` : `已保存 SNMP 陷阱服务器配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const names = [...new Set(selectedRows.map((row) => row.profileName))]
    const ok = await confirm({ title: isEnglish ? 'Delete SNMP Trap Server Profile' : '删除 SNMP 陷阱服务器配置文件', message: names.length === 1 ? (isEnglish ? `Delete SNMP trap server profile “${names[0]}”?` : `确定删除 SNMP 陷阱服务器配置文件“${names[0]}”吗？`) : (isEnglish ? `Delete ${names.length} selected SNMP trap server profiles?` : `确定删除选中的 ${names.length} 个 SNMP 陷阱服务器配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Deleting a server profile referenced by a log forwarding profile can break that profile.'] : ['删除会写入候选配置，提交后生效。', '删除被日志转发配置文件引用的服务器配置文件可能导致该转发失效。'], danger: true })
    if (!ok) return
    try { for (const name of names) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${names.length} SNMP trap server profile(s) deleted (not yet committed).` : `已删除 ${names.length} 个 SNMP 陷阱服务器配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Version', 'Server Name', 'SNMP Manager', 'Community', 'User']
    const lines = rows.map((row) => [row.profileName, row.location, row.version, row.name, row.manager, row.community, row.user].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'snmp-trap-server-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 220, render: (row: SnmpRow) => <button type="button" className="cwui-link" title={row.profileName} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.profileName}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 140, render: (row: SnmpRow) => row.location },
    { key: 'version', label: isEnglish ? 'VERSION' : '版本', width: 120, render: (row: SnmpRow) => row.version }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-snmptrap-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：SNMP 陷阱服务器配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load SNMP trap server profiles: ' : 'SNMP 陷阱服务器配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'SNMP Trap Server Profile' : 'SNMP 陷阱服务器配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={800}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-snmp-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Version' : '版本'}>
              <select id="cw-snmp-version" className="cwui-select" value={editor.version} onChange={(event) => updateEditor({ version: event.target.value as Version, servers: [] })}>
                <option value="V2c">V2c</option>
                <option value="V3">V3</option>
              </select>
            </CwFormRow>
            <div className="cwui-form-row"><div className="cwui-form-label" /><div className="cwui-form-control">
              <table className="cwui-auth-grid cwui-lf-match-table">
                <thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'SNMP MANAGER' : 'SNMP 管理器'}</th>{editor.version === 'V2c' ? <th>COMMUNITY</th> : <><th>USER</th><th>AUTH PROTOCOL</th><th>PRIV PROTOCOL</th></>}<th /></tr></thead>
                <tbody>
                  {editor.servers.length === 0 ? <tr><td colSpan={editor.version === 'V2c' ? 4 : 6} className="cwui-auth-empty" /></tr> : editor.servers.map((server, index) => (
                    <tr key={index}>
                      <td><button type="button" className="cwui-link" onClick={() => openServer(index)}>{server.name}</button></td>
                      <td>{server.manager}</td>
                      {editor.version === 'V2c' ? <td>{server.community}</td> : <><td>{server.user}</td><td>{server.authproto}</td><td>{server.privproto}</td></>}
                      <td>
                        <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Edit' : '编辑'} onClick={() => openServer(index)}><Pencil size={12} /></button>
                        <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Clone' : '克隆'} onClick={() => cloneServer(index)}><Copy size={12} /></button>
                        <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Delete' : '删除'} onClick={() => deleteServer(index)}><CircleMinus size={12} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div><button id="cw-snmp-add-server" type="button" className="cwui-btn" onClick={() => openServer(null)}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
              <div className="cwui-form-note">{isEnglish ? 'Enter the IP address or FQDN of the SNMP Manager.' : '请输入 SNMP 管理器的 IP 地址或 FQDN。'}</div>
            </div></div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {serverDraft ? (
        <CwDialog title={isEnglish ? 'SNMP Manager' : 'SNMP 管理器'} isEnglish={isEnglish} onCancel={() => { setServerDraft(null); setServerIndex(null); setServerError('') }} onConfirm={saveServer} confirmDisabled={!serverDraft.name.trim() || !serverDraft.manager.trim() || (!serverDraft.community.trim() && !serverDraft.user.trim())} width={540}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-snmp-server-name" className="cwui-input" value={serverDraft.name} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateServerDraft({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'SNMP Manager' : 'SNMP 管理器'}><input id="cw-snmp-server-manager" className="cwui-input" value={serverDraft.manager} placeholder="192.168.1.20" spellCheck={false} onChange={(event) => updateServerDraft({ manager: event.target.value })} /></CwFormRow>
            {editor?.version === 'V2c' ? (
              <CwFormRow label="Community"><input id="cw-snmp-server-community" className="cwui-input" value={serverDraft.community} spellCheck={false} onChange={(event) => updateServerDraft({ community: event.target.value })} /></CwFormRow>
            ) : (
              <>
                <CwFormRow label="User"><input id="cw-snmp-server-user" className="cwui-input" value={serverDraft.user} maxLength={31} spellCheck={false} onChange={(event) => updateServerDraft({ user: event.target.value })} /></CwFormRow>
                <CwFormRow label="Engine ID"><input id="cw-snmp-server-engineid" className="cwui-input" value={serverDraft.engineid} placeholder="0x..." spellCheck={false} onChange={(event) => updateServerDraft({ engineid: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Authentication Protocol' : '认证协议'}><select id="cw-snmp-server-authproto" className="cwui-select" value={serverDraft.authproto} onChange={(event) => updateServerDraft({ authproto: event.target.value })}>{AUTH_PROTOS.map((item) => <option key={item} value={item}>{item}</option>)}</select></CwFormRow>
                <CwFormRow label={isEnglish ? 'Authentication Password' : '认证密码'}><input id="cw-snmp-server-authpwd" type="password" className="cwui-input" value={serverDraft.authpwd} autoComplete="new-password" onChange={(event) => updateServerDraft({ authpwd: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Privacy Protocol' : '隐私协议'}><select id="cw-snmp-server-privproto" className="cwui-select" value={serverDraft.privproto} onChange={(event) => updateServerDraft({ privproto: event.target.value })}>{PRIV_PROTOS.map((item) => <option key={item} value={item}>{item}</option>)}</select></CwFormRow>
                <CwFormRow label={isEnglish ? 'Privacy Password' : '隐私密码'}><input id="cw-snmp-server-privpwd" type="password" className="cwui-input" value={serverDraft.privpwd} autoComplete="new-password" onChange={(event) => updateServerDraft({ privpwd: event.target.value })} /></CwFormRow>
              </>
            )}
            {serverError ? <div className="cwui-form-error">{serverError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
