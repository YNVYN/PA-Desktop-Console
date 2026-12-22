import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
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
type LldpMode = 'transmit-receive' | 'transmit-only' | 'receive-only'
type LldpAddress = { entry: XmlElement | null; name: string; interfaceName: string; ipChoice: 'ipv4' | 'ipv6'; address: string }
type LldpTlvs = { portDescription: boolean; systemName: boolean; systemDescription: boolean; systemCapabilities: boolean }
type LldpRow = { entry: XmlElement; key: string; name: string; mode: LldpMode; snmpSyslog: boolean; tlvs: LldpTlvs; mgmtEnabled: boolean; addresses: LldpAddress[] }
type LldpEditor = { isNew: boolean; originalName: string; name: string; mode: LldpMode; snmpSyslog: boolean; tlvs: LldpTlvs; mgmtEnabled: boolean; addresses: LldpAddress[]; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function emptyAddress(): LldpAddress { return { entry: null, name: '', interfaceName: '', ipChoice: 'ipv4', address: '' } }
function readAddress(entry: XmlElement): LldpAddress {
  const ipv6 = readText(entry, 'ipv6')
  const ipv4 = readText(entry, 'ipv4')
  return { entry: cloneElement(entry), name: entry.attributes.name ?? '', interfaceName: readText(entry, 'interface'), ipChoice: ipv6 || (!ipv4 && readText(childOf(entry, 'choice'), 'ipv6')) ? 'ipv6' : 'ipv4', address: ipv6 || ipv4 || readText(childOf(entry, 'choice'), 'ipv6') || readText(childOf(entry, 'choice'), 'ipv4') }
}
function readRow(entry: XmlElement): LldpRow {
  const mode = readText(entry, 'mode')
  const tlvs = childOf(entry, 'option-tlvs')
  const mgmt = childOf(tlvs, 'management-address')
  return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', mode: (['transmit-receive', 'transmit-only', 'receive-only'].includes(mode) ? mode : 'transmit-receive') as LldpMode, snmpSyslog: readText(entry, 'snmp-syslog-notification') === 'yes', tlvs: { portDescription: readText(tlvs, 'port-description') === 'yes', systemName: readText(tlvs, 'system-name') === 'yes', systemDescription: readText(tlvs, 'system-description') === 'yes', systemCapabilities: readText(tlvs, 'system-capabilities') === 'yes' }, mgmtEnabled: readText(mgmt, 'enabled') === 'yes', addresses: (childOf(mgmt, 'iplist')?.children ?? []).filter((child) => child.tag === 'entry').map(readAddress) }
}
function toEditor(row: LldpRow): LldpEditor { return { isNew: false, originalName: row.name, name: row.name, mode: row.mode, snmpSyslog: row.snmpSyslog, tlvs: { ...row.tlvs }, mgmtEnabled: row.mgmtEnabled, addresses: row.addresses, entry: cloneElement(row.entry) } }
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function setBool(entry: XmlElement, tag: string, value: boolean): void { setLeaf(entry, tag, value ? 'yes' : '') }
function applyProfile(editor: LldpEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['mode', 'snmp-syslog-notification', 'option-tlvs'].includes(child.tag))
  setLeaf(entry, 'mode', editor.mode)
  setBool(entry, 'snmp-syslog-notification', editor.snmpSyslog)
  const tlvs = emptyElement('option-tlvs')
  setBool(tlvs, 'port-description', editor.tlvs.portDescription)
  setBool(tlvs, 'system-name', editor.tlvs.systemName)
  setBool(tlvs, 'system-description', editor.tlvs.systemDescription)
  setBool(tlvs, 'system-capabilities', editor.tlvs.systemCapabilities)
  if (editor.mgmtEnabled || editor.addresses.length > 0) {
    const mgmt = emptyElement('management-address')
    setBool(mgmt, 'enabled', editor.mgmtEnabled)
    if (editor.addresses.length > 0) {
      const list = emptyElement('iplist')
      for (const item of editor.addresses) {
        const itemEntry = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() })
        itemEntry.attributes.name = item.name.trim()
        setLeaf(itemEntry, 'interface', item.interfaceName.trim())
        itemEntry.children = itemEntry.children.filter((child) => !['choice', 'ipv4', 'ipv6'].includes(child.tag))
        if (item.address.trim()) { const ip = emptyElement(item.ipChoice); ip.text = item.address.trim(); itemEntry.children.push(ip) }
        list.children.push(itemEntry)
      }
      mgmt.children.push(list)
    }
    tlvs.children.push(mgmt)
  }
  entry.children.push(tlvs)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }
function validIp(value: string): boolean { return /^[0-9a-fA-F:.]+$/.test(value) && value.length <= 50 }
function validInterfaceName(value: string): boolean { return /^[A-Za-z0-9._/-]{1,31}$/.test(value) }

export function ClassicLldpProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<LldpRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<LldpEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/lldp-profile`
  const steps: PathStep[] = useMemo(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'lldp-profile' }], [])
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
    return sorted.filter((row) => [row.name, row.mode, row.addresses.map((address) => `${address.interfaceName} ${address.address}`).join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', mode: 'transmit-receive', snmpSyslog: false, tlvs: { portDescription: false, systemName: false, systemDescription: false, systemCapabilities: false }, mgmtEnabled: false, addresses: [], entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: LldpRow): void => { setEditor(toEditor(row)); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), addresses: row.addresses.map((address) => ({ ...address, entry: null })), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<LldpEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const toggleTlv = (key: keyof LldpTlvs, value: boolean): void => { if (!editor) return; updateEditor({ tlvs: { ...editor.tlvs, [key]: value } }) }
  const updateAddress = (index: number, patch: Partial<LldpAddress>): void => { if (!editor) return; updateEditor({ addresses: editor.addresses.map((item, idx) => idx === index ? { ...item, ...patch } : item) }) }
  const addAddress = (): void => { if (!editor) return; updateEditor({ addresses: [...editor.addresses, emptyAddress()] }) }
  const removeAddress = (index: number): void => { if (!editor) return; updateEditor({ addresses: editor.addresses.filter((_, idx) => idx !== index) }) }
  const moveAddress = (index: number, delta: number): void => {
    if (!editor) return
    const target = index + delta
    if (target < 0 || target >= editor.addresses.length) return
    const next = [...editor.addresses]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    updateEditor({ addresses: next })
  }
  const managementSummary = (row: LldpRow): string => row.mgmtEnabled ? row.addresses.map((address) => `${address.interfaceName}:${address.address}`).join(', ') || 'enabled' : '—'
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this LLDP profile will be lost on close.' : '当前 LLDP 配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an LLDP profile name.' : '请输入 LLDP 配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An LLDP profile with this name already exists.' : '已存在同名 LLDP 配置文件。'); return }
    for (const [index, address] of editor.addresses.entries()) {
      if (!address.name.trim() || !validName(address.name.trim())) { setFormError(isEnglish ? `Management row ${index + 1}: name is required (up to 31 safe characters).` : `第 ${index + 1} 个管理地址：名称必填（最多 31 个安全字符）。`); return }
      if (!validInterfaceName(address.interfaceName.trim())) { setFormError(isEnglish ? `Management row ${index + 1}: enter a valid interface name.` : `第 ${index + 1} 个管理地址：请输入有效接口名称。`); return }
      if (!validIp(address.address.trim())) { setFormError(isEnglish ? `Management row ${index + 1}: enter a valid IPv4 or IPv6 address.` : `第 ${index + 1} 个管理地址：请输入有效 IPv4 或 IPv6 地址。`); return }
    }
    if (new Set(editor.addresses.map((address) => address.name.trim().toLowerCase())).size !== editor.addresses.length) { setFormError(isEnglish ? 'Management address names must be unique.' : '管理地址名称必须唯一。'); return }
    if (editor.mgmtEnabled && editor.addresses.length === 0) { setFormError(isEnglish ? 'Add at least one management address when management address TLV is enabled.' : '启用管理地址 TLV 时至少添加一个管理地址。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `LLDP profile “${name}” created (not yet committed).` : `已创建 LLDP 配置文件“${name}”（尚未提交）。`) : (isEnglish ? `LLDP profile “${name}” saved (not yet committed).` : `已保存 LLDP 配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete LLDP Profile' : '删除 LLDP 配置文件', message: selectedRows.length === 1 ? (isEnglish ? `Delete LLDP profile “${selectedRows[0].name}”?` : `确定删除 LLDP 配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected LLDP profiles?` : `确定删除选中的 ${selectedRows.length} 个 LLDP 配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} LLDP profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个 LLDP 配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Mode', 'SNMP Syslog Notification', 'Port Description', 'System Name', 'System Description', 'System Capabilities', 'Management Address']
    const lines = rows.map((row) => [row.name, row.mode, row.snmpSyslog ? 'yes' : 'no', row.tlvs.portDescription ? 'yes' : 'no', row.tlvs.systemName ? 'yes' : 'no', row.tlvs.systemDescription ? 'yes' : 'no', row.tlvs.systemCapabilities ? 'yes' : 'no', managementSummary(row)].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'lldp-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 200, render: (row: LldpRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'mode', label: isEnglish ? 'MODE' : '模式', width: 160, render: (row: LldpRow) => row.mode },
    { key: 'syslog', label: isEnglish ? 'SNMP SYSLOG NOTIFICATION' : 'SNMP Syslog 通知', width: 190, render: (row: LldpRow) => row.snmpSyslog ? 'yes' : 'no' },
    { key: 'port', label: isEnglish ? 'PORT DESCRIPTION' : '端口描述', width: 160, render: (row: LldpRow) => row.tlvs.portDescription ? 'yes' : 'no' },
    { key: 'nameTlv', label: isEnglish ? 'SYSTEM NAME' : '系统名称', width: 150, render: (row: LldpRow) => row.tlvs.systemName ? 'yes' : 'no' },
    { key: 'desc', label: isEnglish ? 'SYSTEM DESCRIPTION' : '系统描述', width: 190, render: (row: LldpRow) => row.tlvs.systemDescription ? 'yes' : 'no' },
    { key: 'caps', label: isEnglish ? 'SYSTEM CAPABILITIES' : '系统能力', width: 180, render: (row: LldpRow) => row.tlvs.systemCapabilities ? 'yes' : 'no' },
    { key: 'mgmt', label: isEnglish ? 'MANAGEMENT ADDRESS' : '管理地址', width: 280, render: (row: LldpRow) => managementSummary(row) }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-lldp-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：LLDP 配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load LLDP profiles: ' : 'LLDP 配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'LLDP Profile' : 'LLDP 配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={400}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-lldp-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Mode' : '模式'}><select id="cw-lldp-mode" className="cwui-select" value={editor.mode} onChange={(event) => updateEditor({ mode: event.target.value as LldpMode })}><option value="transmit-receive">transmit-receive</option><option value="transmit-only">transmit-only</option><option value="receive-only">receive-only</option></select></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-lldp-syslog" type="checkbox" checked={editor.snmpSyslog} onChange={(event) => updateEditor({ snmpSyslog: event.target.checked })} /><span>{isEnglish ? 'SNMP Syslog Notification' : 'SNMP Syslog 通知'}</span></label></CwFormRow>
            <div className="cwui-form-section">{isEnglish ? 'Optional TLVS' : '可选 TLV'}</div>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-lldp-port-description" type="checkbox" checked={editor.tlvs.portDescription} onChange={(event) => toggleTlv('portDescription', event.target.checked)} /><span>{isEnglish ? 'Port Description' : '端口描述'}</span></label></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-lldp-system-name" type="checkbox" checked={editor.tlvs.systemName} onChange={(event) => toggleTlv('systemName', event.target.checked)} /><span>{isEnglish ? 'System Name' : '系统名称'}</span></label></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-lldp-system-description" type="checkbox" checked={editor.tlvs.systemDescription} onChange={(event) => toggleTlv('systemDescription', event.target.checked)} /><span>{isEnglish ? 'System Description' : '系统描述'}</span></label></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-lldp-system-capabilities" type="checkbox" checked={editor.tlvs.systemCapabilities} onChange={(event) => toggleTlv('systemCapabilities', event.target.checked)} /><span>{isEnglish ? 'System Capabilities' : '系统能力'}</span></label></CwFormRow>
            <div className="cwui-form-section">{isEnglish ? 'Management Address' : '管理地址'}</div>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-lldp-mgmt-enabled" type="checkbox" checked={editor.mgmtEnabled} onChange={(event) => updateEditor({ mgmtEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable Management Address' : '启用管理地址'}</span></label></CwFormRow>
            <div className="cwui-form-row"><div className="cwui-form-label" /><div className="cwui-form-control">
              <table className="cwui-auth-grid cwui-lf-match-table">
                <thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'INTERFACE' : '接口'}</th><th>{isEnglish ? 'IP CHOICE' : 'IP 类型'}</th><th /></tr></thead>
                <tbody>
                  {editor.addresses.length === 0 ? <tr><td colSpan={4} className="cwui-auth-empty" /></tr> : editor.addresses.map((address, index) => (
                    <tr key={index}>
                      <td><input id={`cw-lldp-address-name-${index}`} className="cwui-input" value={address.name} maxLength={31} spellCheck={false} onChange={(event) => updateAddress(index, { name: event.target.value })} /></td>
                      <td><input id={`cw-lldp-address-interface-${index}`} className="cwui-input" value={address.interfaceName} placeholder="ethernet1/1" spellCheck={false} onChange={(event) => updateAddress(index, { interfaceName: event.target.value })} /></td>
                      <td>
                        <select id={`cw-lldp-address-choice-${index}`} className="cwui-select" value={address.ipChoice} onChange={(event) => updateAddress(index, { ipChoice: event.target.value as 'ipv4' | 'ipv6' })}><option value="ipv4">IPv4</option><option value="ipv6">IPv6</option></select>
                        <input id={`cw-lldp-address-ip-${index}`} className="cwui-input" value={address.address} placeholder={address.ipChoice === 'ipv6' ? '2001:db8::1' : '192.168.1.20'} spellCheck={false} onChange={(event) => updateAddress(index, { address: event.target.value })} />
                      </td>
                      <td>
                        <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Move Up' : '上移'} onClick={() => moveAddress(index, -1)}><ArrowUp size={12} /></button>
                        <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Move Down' : '下移'} onClick={() => moveAddress(index, 1)}><ArrowDown size={12} /></button>
                        <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => removeAddress(index)}><CircleMinus size={12} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div><button id="cw-lldp-add-address" type="button" className="cwui-btn" onClick={addAddress}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
            </div></div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
