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

type NfServer = { entry: XmlElement | null; name: string; host: string; port: string }
type NfRow = NfServer & { profileName: string; location: string; minutes: string; packets: string; activeTimeout: string; enterpriseFields: boolean; key: string }
type NfProfile = { entry: XmlElement; name: string; minutes: string; packets: string; activeTimeout: string; enterpriseFields: boolean; servers: NfServer[] }
type NfEditor = { isNew: boolean; originalName: string; name: string; minutes: string; packets: string; activeTimeout: string; enterpriseFields: boolean; servers: NfServer[]; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function emptyServer(): NfServer { return { entry: null, name: '', host: '', port: '2055' } }
function readServer(entry: XmlElement): NfServer { return { entry: cloneElement(entry), name: entry.attributes.name ?? '', host: readText(entry, 'host'), port: readText(entry, 'port', '2055') || '2055' } }
function readRow(entry: XmlElement): NfProfile {
  const rate = childOf(entry, 'template-refresh-rate')
  return { entry, name: entry.attributes.name ?? '', minutes: readText(rate, 'minutes', '30') || '30', packets: readText(rate, 'packets', '20') || '20', activeTimeout: readText(entry, 'active-timeout', '5') || '5', enterpriseFields: readText(entry, 'export-enterprise-fields') === 'yes', servers: (childOf(entry, 'server')?.children ?? []).filter((child) => child.tag === 'entry').map(readServer) }
}
function toEditor(entry: XmlElement): NfEditor {
  const row = readRow(entry)
  return { isNew: false, originalName: row.name, name: row.name, minutes: row.minutes, packets: row.packets, activeTimeout: row.activeTimeout, enterpriseFields: row.enterpriseFields, servers: row.servers, entry: cloneElement(entry) }
}
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function setBool(entry: XmlElement, tag: string, value: boolean): void { setLeaf(entry, tag, value ? 'yes' : '') }
function applyProfile(editor: NfEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['template-refresh-rate', 'active-timeout', 'export-enterprise-fields', 'server'].includes(child.tag))
  const rate = emptyElement('template-refresh-rate')
  setLeaf(rate, 'minutes', editor.minutes.trim())
  setLeaf(rate, 'packets', editor.packets.trim())
  entry.children.push(rate)
  setLeaf(entry, 'active-timeout', editor.activeTimeout.trim())
  setBool(entry, 'export-enterprise-fields', editor.enterpriseFields)
  if (editor.servers.length > 0) {
    const servers = emptyElement('server')
    for (const item of editor.servers) {
      const serverEntry = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() })
      serverEntry.attributes.name = item.name.trim()
      setLeaf(serverEntry, 'host', item.host.trim())
      setLeaf(serverEntry, 'port', item.port.trim())
      servers.children.push(serverEntry)
    }
    entry.children.push(servers)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }
function validHost(value: string): boolean { return /^[A-Za-z0-9:._-]+$/.test(value) && value.length <= 63 }
function validRange(value: string, min: number, max: number): boolean { return /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max }

export function ClassicNetflowProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<NfEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = '/config/shared/server-profile/netflow'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'server-profile' }, { key: 'netflow' }], [])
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

  const rows = useMemo<NfRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: NfRow[] = []
    for (const entry of [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))) {
      const row = readRow(entry)
      if (row.servers.length === 0) out.push({ ...emptyServer(), profileName: row.name, location: 'shared', minutes: row.minutes, packets: row.packets, activeTimeout: row.activeTimeout, enterpriseFields: row.enterpriseFields, key: `${row.name}:--` })
      else for (const server of row.servers) out.push({ ...server, profileName: row.name, location: 'shared', minutes: row.minutes, packets: row.packets, activeTimeout: row.activeTimeout, enterpriseFields: row.enterpriseFields, key: `${row.name}:${server.name}` })
    }
    if (!needle) return out
    return out.filter((row) => [row.profileName, row.name, row.host, row.port, row.minutes, row.packets, row.activeTimeout].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', minutes: '30', packets: '20', activeTimeout: '5', enterpriseFields: false, servers: [], entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: NfRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    setEditor(entry ? toEditor(entry) : { isNew: false, originalName: row.profileName, name: row.profileName, minutes: row.minutes, packets: row.packets, activeTimeout: row.activeTimeout, enterpriseFields: row.enterpriseFields, servers: [], entry: null })
    setFormError(''); setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const entry = entries.find((item) => item.attributes.name === selectedRows[0].profileName)
    if (!entry) return
    setEditor({ ...toEditor(entry), isNew: true, originalName: '', name: uniqueCopyName(selectedRows[0].profileName, entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<NfEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const updateServer = (index: number, patch: Partial<NfServer>): void => { if (!editor) return; updateEditor({ servers: editor.servers.map((item, idx) => idx === index ? { ...item, ...patch } : item) }) }
  const addServer = (): void => { if (!editor) return; updateEditor({ servers: [...editor.servers, emptyServer()] }) }
  const removeServer = (index: number): void => { if (!editor) return; updateEditor({ servers: editor.servers.filter((_, idx) => idx !== index) }) }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this NetFlow server profile will be lost on close.' : '当前 NetFlow 服务器配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a NetFlow server profile name.' : '请输入 NetFlow 服务器配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A NetFlow server profile with this name already exists.' : '已存在同名 NetFlow 服务器配置文件。'); return }
    if (!validRange(editor.minutes, 1, 3600)) { setFormError(isEnglish ? 'Template refresh minutes must be 1–3600.' : '模板刷新分钟数必须为 1–3600。'); return }
    if (!validRange(editor.packets, 1, 600)) { setFormError(isEnglish ? 'Template refresh packets must be 1–600.' : '模板刷新包数必须为 1–600。'); return }
    if (!validRange(editor.activeTimeout, 1, 60)) { setFormError(isEnglish ? 'Active Timeout must be 1–60 minutes.' : 'Active Timeout 必须为 1–60 分钟。'); return }
    for (const [index, server] of editor.servers.entries()) {
      if (!server.name.trim() || !validName(server.name.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: name is required (up to 31 safe characters).` : `第 ${index + 1} 个服务器：名称必填（最多 31 个安全字符）。`); return }
      if (!validHost(server.host.trim())) { setFormError(isEnglish ? `Server row ${index + 1}: enter a valid host or IP.` : `第 ${index + 1} 个服务器：请输入有效主机或 IP。`); return }
      if (!validRange(server.port.trim(), 1, 65535)) { setFormError(isEnglish ? `Server row ${index + 1}: port must be 1–65535.` : `第 ${index + 1} 个服务器：端口必须为 1–65535。`); return }
    }
    if (new Set(editor.servers.map((server) => server.name.trim().toLowerCase())).size !== editor.servers.length) { setFormError(isEnglish ? 'Server names must be unique.' : '服务器名称必须唯一。'); return }
    if (editor.servers.length === 0) { setFormError(isEnglish ? 'Add at least one NetFlow server.' : '请至少添加一个 NetFlow 服务器。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `NetFlow server profile “${name}” created (not yet committed).` : `已创建 NetFlow 服务器配置文件“${name}”（尚未提交）。`) : (isEnglish ? `NetFlow server profile “${name}” saved (not yet committed).` : `已保存 NetFlow 服务器配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const names = [...new Set(selectedRows.map((row) => row.profileName))]
    const ok = await confirm({ title: isEnglish ? 'Delete NetFlow Server Profile' : '删除 NetFlow 服务器配置文件', message: names.length === 1 ? (isEnglish ? `Delete NetFlow server profile “${names[0]}”?` : `确定删除 NetFlow 服务器配置文件“${names[0]}”吗？`) : (isEnglish ? `Delete ${names.length} selected NetFlow server profiles?` : `确定删除选中的 ${names.length} 个 NetFlow 服务器配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try { for (const name of names) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${names.length} NetFlow server profile(s) deleted (not yet committed).` : `已删除 ${names.length} 个 NetFlow 服务器配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Template Minutes', 'Template Packets', 'Active Timeout', 'PAN-OS Field Types', 'Server Name', 'Host', 'Port']
    const lines = rows.map((row) => [row.profileName, row.location, row.minutes, row.packets, row.activeTimeout, row.enterpriseFields ? 'yes' : 'no', row.name, row.host, row.port].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'netflow-server-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 180, render: (row: NfRow) => <button type="button" className="cwui-link" title={row.profileName} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.profileName}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 110, render: (row: NfRow) => row.location },
    { key: 'packets', label: isEnglish ? 'PACKETS' : '包数', width: 100, render: (row: NfRow) => row.packets },
    { key: 'minutes', label: isEnglish ? 'MINUTES' : '分钟', width: 100, render: (row: NfRow) => row.minutes },
    { key: 'activeTimeout', label: isEnglish ? 'ACTIVE TIMEOUT' : '活动超时', width: 140, render: (row: NfRow) => row.activeTimeout },
    { key: 'enterpriseFields', label: isEnglish ? 'PAN-OS FIELD TYPES' : 'PAN-OS 字段类型', width: 170, render: (row: NfRow) => row.enterpriseFields ? 'yes' : 'no' },
    { key: 'serverName', label: isEnglish ? 'NAME' : '名称', width: 140, render: (row: NfRow) => row.name || '—' },
    { key: 'host', label: isEnglish ? 'HOST' : '主机', width: 200, render: (row: NfRow) => row.host || '—' },
    { key: 'port', label: isEnglish ? 'PORT' : '端口', width: 100, render: (row: NfRow) => row.port }
  ]
  const groups = [
    { label: isEnglish ? 'Template Refresh Rate' : '模板刷新率', columns: columns.slice(0, 2) },
    { columns: columns.slice(2, 6) },
    { label: isEnglish ? 'Servers' : '服务器', columns: columns.slice(6) }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-netflow-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：NetFlow 服务器配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load NetFlow server profiles: ' : 'NetFlow 服务器配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'NetFlow Server Profile' : 'NetFlow 服务器配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={650}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-netflow-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <div className="cwui-form-section">{isEnglish ? 'Template Refresh Rate' : '模板刷新率'}</div>
            <CwFormRow label={isEnglish ? 'Minutes' : '分钟'}><input id="cw-netflow-minutes" className="cwui-input" value={editor.minutes} maxLength={4} spellCheck={false} onChange={(event) => updateEditor({ minutes: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Packets' : '包数'}><input id="cw-netflow-packets" className="cwui-input" value={editor.packets} maxLength={3} spellCheck={false} onChange={(event) => updateEditor({ packets: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Active Timeout (min)' : '活动超时（分钟）'}><input id="cw-netflow-active-timeout" className="cwui-input" value={editor.activeTimeout} maxLength={2} spellCheck={false} onChange={(event) => updateEditor({ activeTimeout: event.target.value })} /></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-netflow-enterprise" type="checkbox" checked={editor.enterpriseFields} onChange={(event) => updateEditor({ enterpriseFields: event.target.checked })} /><span>{isEnglish ? 'PAN-OS Field Types' : 'PAN-OS 字段类型'}</span></label></CwFormRow>
            <div className="cwui-form-section">{isEnglish ? 'Servers' : '服务器'}</div>
            <div className="cwui-form-row"><div className="cwui-form-label" /><div className="cwui-form-control">
              <table className="cwui-auth-grid cwui-lf-match-table">
                <thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'NETFLOW SERVER' : 'NetFlow 服务器'}</th><th>{isEnglish ? 'PORT' : '端口'}</th><th /></tr></thead>
                <tbody>
                  {editor.servers.length === 0 ? <tr><td colSpan={4} className="cwui-auth-empty" /></tr> : editor.servers.map((server, index) => (
                    <tr key={index}>
                      <td><input id={`cw-netflow-server-name-${index}`} className="cwui-input" value={server.name} maxLength={31} spellCheck={false} onChange={(event) => updateServer(index, { name: event.target.value })} /></td>
                      <td><input id={`cw-netflow-server-host-${index}`} className="cwui-input" value={server.host} placeholder="192.168.1.20" spellCheck={false} onChange={(event) => updateServer(index, { host: event.target.value })} /></td>
                      <td><input id={`cw-netflow-server-port-${index}`} className="cwui-input" value={server.port} maxLength={5} spellCheck={false} onChange={(event) => updateServer(index, { port: event.target.value })} /></td>
                      <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => removeServer(index)}><CircleMinus size={12} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div><button id="cw-netflow-add-server" type="button" className="cwui-btn" onClick={addServer}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
              <div className="cwui-form-note">{isEnglish ? 'Enter the IP address or FQDN of the NetFlow server.' : '请输入 NetFlow 服务器的 IP 地址或 FQDN。'}</div>
            </div></div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
