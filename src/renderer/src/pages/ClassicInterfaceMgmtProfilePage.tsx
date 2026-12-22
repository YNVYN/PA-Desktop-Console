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

const DEVICE_NAME = 'localhost.localdomain'
const BOOL_FIELDS = [
  { key: 'http', label: 'HTTP' }, { key: 'https', label: 'HTTPS' }, { key: 'telnet', label: 'Telnet' }, { key: 'ssh', label: 'SSH' }, { key: 'ping', label: 'Ping' }, { key: 'http-ocsp', label: 'HTTP OCSP' }, { key: 'snmp', label: 'SNMP' }, { key: 'response-pages', label: 'Response Pages' }, { key: 'userid-service', label: 'User-ID' }, { key: 'userid-syslog-listener-ssl', label: 'User-ID Syslog Listener-SSL' }, { key: 'userid-syslog-listener-udp', label: 'User-ID Syslog Listener-UDP' }
] as const
type BoolKey = (typeof BOOL_FIELDS)[number]['key']
type IfMgmtRow = { entry: XmlElement; key: string; name: string; flags: Record<string, boolean>; permittedIps: string[] }
type IfMgmtEditor = { isNew: boolean; originalName: string; name: string; flags: Record<string, boolean>; permittedIps: string[]; entry: XmlElement | null }
function readText(parent: XmlElement | null | undefined, tag: string): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || '' }
function emptyFlags(): Record<string, boolean> { return Object.fromEntries(BOOL_FIELDS.map((field) => [field.key, false])) }
function readPermitted(entry: XmlElement): string[] { return (entry.children.find((child) => child.tag === 'permitted-ip')?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name).map((child) => child.attributes.name ?? '') }
function readRow(entry: XmlElement): IfMgmtRow {
  const flags: Record<string, boolean> = {}
  for (const field of BOOL_FIELDS) flags[field.key] = readText(entry, field.key) === 'yes'
  return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', flags, permittedIps: readPermitted(entry) }
}
function toEditor(row: IfMgmtRow): IfMgmtEditor { return { isNew: false, originalName: row.name, name: row.name, flags: { ...row.flags }, permittedIps: [...row.permittedIps], entry: cloneElement(row.entry) } }
function setBool(entry: XmlElement, tag: string, value: boolean): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = 'yes'; entry.children.push(node)
}
function applyProfile(editor: IfMgmtEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => ![...BOOL_FIELDS.map((field) => field.key), 'permitted-ip'].includes(child.tag))
  for (const field of BOOL_FIELDS) setBool(entry, field.key, Boolean(editor.flags[field.key]))
  if (editor.permittedIps.length > 0) {
    const permitted = emptyElement('permitted-ip')
    for (const ip of editor.permittedIps) permitted.children.push(emptyElement('entry', { name: ip }))
    entry.children.push(permitted)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }
function validIp(value: string): boolean { return /^[0-9a-fA-F:.]+(\/\d{1,3})?$/.test(value) && value.length <= 63 }

export function ClassicInterfaceMgmtProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<IfMgmtRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<IfMgmtEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/interface-management-profile`
  const steps: PathStep[] = useMemo(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'interface-management-profile' }], [])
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
    return sorted.filter((row) => [row.name, row.permittedIps.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', flags: emptyFlags(), permittedIps: [], entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: IfMgmtRow): void => { setEditor(toEditor(row)); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<IfMgmtEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const toggleFlag = (key: BoolKey, value: boolean): void => { if (!editor) return; updateEditor({ flags: { ...editor.flags, [key]: value } }) }
  const updatePermitted = (index: number, value: string): void => { if (!editor) return; updateEditor({ permittedIps: editor.permittedIps.map((item, idx) => idx === index ? value : item) }) }
  const addPermitted = (): void => { if (!editor) return; updateEditor({ permittedIps: [...editor.permittedIps, ''] }) }
  const removePermitted = (index: number): void => { if (!editor) return; updateEditor({ permittedIps: editor.permittedIps.filter((_, idx) => idx !== index) }) }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this interface management profile will be lost on close.' : '当前接口管理配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an interface management profile name.' : '请输入接口管理配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An interface management profile with this name already exists.' : '已存在同名接口管理配置文件。'); return }
    const permitted = editor.permittedIps.map((ip) => ip.trim()).filter(Boolean)
    if (permitted.some((ip) => !validIp(ip))) { setFormError(isEnglish ? 'Each permitted IP must be an IPv4/IPv6 address or prefix.' : '每个允许的 IP 必须是 IPv4/IPv6 地址或前缀。'); return }
    if (new Set(permitted).size !== permitted.length) { setFormError(isEnglish ? 'Permitted IP addresses must be unique.' : '允许的 IP 地址必须唯一。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile({ ...editor, permittedIps: permitted })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Interface management profile “${name}” created (not yet committed).` : `已创建接口管理配置文件“${name}”（尚未提交）。`) : (isEnglish ? `Interface management profile “${name}” saved (not yet committed).` : `已保存接口管理配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete Interface Management Profile' : '删除接口管理配置文件', message: selectedRows.length === 1 ? (isEnglish ? `Delete interface management profile “${selectedRows[0].name}”?` : `确定删除接口管理配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected interface management profiles?` : `确定删除选中的 ${selectedRows.length} 个接口管理配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Interface management profiles may be referenced by interfaces.'] : ['删除会写入候选配置，提交后生效。', '接口管理配置文件可能被接口引用。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} interface management profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个接口管理配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', ...BOOL_FIELDS.map((field) => field.label), 'Permitted IP Addresses']
    const lines = rows.map((row) => [row.name, ...BOOL_FIELDS.map((field) => row.flags[field.key] ? 'yes' : 'no'), row.permittedIps.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'interface-management-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 200, render: (row: IfMgmtRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    ...BOOL_FIELDS.map((field) => ({ key: field.key, label: field.label.toUpperCase(), width: field.key.startsWith('userid') ? 190 : 100, render: (row: IfMgmtRow) => row.flags[field.key] ? 'yes' : 'no' })),
    { key: 'permitted', label: isEnglish ? 'PERMITTED IP ADDRESSES' : '允许的 IP 地址', width: 260, render: (row: IfMgmtRow) => row.permittedIps.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-ifmgmt-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：接口管理配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load interface management profiles: ' : '接口管理配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Interface Management Profile' : '接口管理配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={600}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-ifmgmt-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <div className="cwui-form-section">{isEnglish ? 'Administrative Management Services' : '管理服务'}</div>
            {BOOL_FIELDS.slice(0, 4).map((field) => (
              <CwFormRow key={field.key} label=""><label className="cwui-check"><input id={`cw-ifmgmt-${field.key}`} type="checkbox" checked={Boolean(editor.flags[field.key])} onChange={(event) => toggleFlag(field.key, event.target.checked)} /><span>{field.label}</span></label></CwFormRow>
            ))}
            <div className="cwui-form-section">{isEnglish ? 'Network Services' : '网络服务'}</div>
            {BOOL_FIELDS.slice(4).map((field) => (
              <CwFormRow key={field.key} label=""><label className="cwui-check"><input id={`cw-ifmgmt-${field.key}`} type="checkbox" checked={Boolean(editor.flags[field.key])} onChange={(event) => toggleFlag(field.key, event.target.checked)} /><span>{field.label}</span></label></CwFormRow>
            ))}
            <div className="cwui-form-section">{isEnglish ? 'PERMITTED IP ADDRESSES' : '允许的 IP 地址'}</div>
            <div className="cwui-form-row"><div className="cwui-form-label" /><div className="cwui-form-control">
              <table className="cwui-auth-grid cwui-lf-match-table">
                <thead><tr><th>{isEnglish ? 'IP ADDRESS / PREFIX' : 'IP 地址/前缀'}</th><th /></tr></thead>
                <tbody>
                  {editor.permittedIps.length === 0 ? <tr><td colSpan={2} className="cwui-auth-empty" /></tr> : editor.permittedIps.map((ip, index) => (
                    <tr key={index}>
                      <td><input id={`cw-ifmgmt-permitted-${index}`} className="cwui-input" value={ip} placeholder="192.168.1.0/24" spellCheck={false} onChange={(event) => updatePermitted(index, event.target.value)} /></td>
                      <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => removePermitted(index)}><CircleMinus size={12} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div><button id="cw-ifmgmt-add-permitted" type="button" className="cwui-btn" onClick={addPermitted}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
              <div className="cwui-form-note">{isEnglish ? 'Ex. IPv4 192.168.1.1 or 192.168.1.0/24 or IPv6 2001:db8:123:1::1 or 2001:db8:123:1::/64' : '例如 IPv4 192.168.1.1 或 192.168.1.0/24，IPv6 2001:db8:123:1::1 或 2001:db8:123:1::/64'}</div>
            </div></div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
