import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicSecurityProfiles2.css'

const DEVICE_NAME = 'localhost.localdomain'
type DosType = 'aggregate' | 'classified'
type FloodKey = 'tcp-syn' | 'udp' | 'icmp' | 'icmpv6' | 'other-ip'
type TcpSynMode = 'red' | 'syn-cookies'

interface FloodState {
  enabled: boolean
  mode: TcpSynMode
  alarmRate: string
  activateRate: string
  maximalRate: string
}

interface DosEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  type: DosType
  flood: Record<FloodKey, FloodState>
  sessionsEnabled: boolean
  maxSessions: string
  entry: XmlElement | null
}

const FLOOD_TYPES: Array<{ key: FloodKey; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { key: 'tcp-syn', label: 'TCP SYN 泛洪', labelEn: 'TCP SYN Flood', hint: 'SYN 握手连接速率防护', hintEn: 'TCP SYN connection-rate protection' },
  { key: 'udp', label: 'UDP 泛洪', labelEn: 'UDP Flood', hint: 'UDP 报文速率防护', hintEn: 'UDP packet-rate protection' },
  { key: 'icmp', label: 'ICMP 泛洪', labelEn: 'ICMP Flood', hint: 'ICMPv4 报文速率防护', hintEn: 'ICMPv4 packet-rate protection' },
  { key: 'icmpv6', label: 'ICMPv6 泛洪', labelEn: 'ICMPv6 Flood', hint: 'ICMPv6 报文速率防护', hintEn: 'ICMPv6 packet-rate protection' },
  { key: 'other-ip', label: '其他 IP 泛洪', labelEn: 'Other IP Flood', hint: '非 TCP/UDP/ICMP 的 IP 流量', hintEn: 'Other IP traffic protection' }
]

const TYPE_OPTIONS: Array<{ id: DosType; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { id: 'aggregate', label: '聚合防护', labelEn: 'Aggregate', hint: '对匹配的流量按整体速率应用阈值。', hintEn: 'Applies thresholds to the aggregate traffic rate.' },
  { id: 'classified', label: '分类防护', labelEn: 'Classified', hint: '按源/目的地址分类后应用阈值。', hintEn: 'Applies thresholds per classified source/destination.' }
]

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function defaultFlood(): Record<FloodKey, FloodState> {
  return Object.fromEntries(
    FLOOD_TYPES.map((item) => [
      item.key,
      {
        enabled: false,
        mode: 'red',
        alarmRate: '10000',
        activateRate: item.key === 'tcp-syn' ? '10000' : '10000',
        maximalRate: item.key === 'tcp-syn' ? '40000' : '40000'
      }
    ])
  ) as unknown as Record<FloodKey, FloodState>
}

function readFlood(entry: XmlElement | null): Record<FloodKey, FloodState> {
  const state = defaultFlood()
  const floodNode = entry ? childOf(entry, 'flood') : null
  if (!floodNode) return state
  for (const item of FLOOD_TYPES) {
    const node = childOf(floodNode, item.key)
    if (!node) continue
    const enabled = readText(node, 'enable') === 'yes'
    if (item.key === 'tcp-syn') {
      const red = childOf(node, 'red')
      const syn = childOf(node, 'syn-cookies')
      const branch = syn ? syn : red
      state[item.key] = {
        enabled,
        mode: syn ? 'syn-cookies' : 'red',
        alarmRate: readText(branch, 'alarm-rate') || '10000',
        activateRate: readText(branch, 'activate-rate') || (syn ? '0' : '10000'),
        maximalRate: readText(branch, 'maximal-rate') || (syn ? '1000000' : '40000')
      }
    } else {
      const red = childOf(node, 'red')
      state[item.key] = {
        enabled,
        mode: 'red',
        alarmRate: readText(red, 'alarm-rate') || '10000',
        activateRate: readText(red, 'activate-rate') || '10000',
        maximalRate: readText(red, 'maximal-rate') || '40000'
      }
    }
  }
  return state
}

function readSessions(entry: XmlElement | null): { enabled: boolean; max: string } {
  const resource = entry ? childOf(entry, 'resource') : null
  const sessions = resource ? childOf(resource, 'sessions') : null
  return {
    enabled: sessions ? readText(sessions, 'enabled') === 'yes' : false,
    max: (sessions ? readText(sessions, 'max-concurrent-limit') : '') || '32768'
  }
}

function applyFloodState(entry: XmlElement, flood: Record<FloodKey, FloodState>): void {
  let floodNode = childOf(entry, 'flood')
  const anyEnabled = FLOOD_TYPES.some((item) => flood[item.key].enabled)
  if (!floodNode && anyEnabled) {
    floodNode = emptyElement('flood')
    entry.children.push(floodNode)
  }
  if (!floodNode) return
  for (const item of FLOOD_TYPES) {
    const state = flood[item.key]
    let node = childOf(floodNode, item.key)
    if (!node) {
      if (!state.enabled) continue
      node = emptyElement(item.key)
      floodNode.children.push(node)
    }
    setText(node, 'enable', state.enabled ? 'yes' : 'no')
    if (!state.enabled) continue
    if (item.key === 'tcp-syn') {
      const existingBranch = childOf(node, state.mode)
      const branch = existingBranch ? cloneElement(existingBranch) : emptyElement(state.mode)
      setText(branch, 'alarm-rate', state.alarmRate)
      setText(branch, 'activate-rate', state.activateRate)
      setText(branch, 'maximal-rate', state.maximalRate)
      removeChildren(node, 'choice')
      removeChildren(node, 'red')
      removeChildren(node, 'syn-cookies')
      node.children.push(branch)
    } else {
      const existingRed = childOf(node, 'red')
      const red = existingRed ? cloneElement(existingRed) : emptyElement('red')
      setText(red, 'alarm-rate', state.alarmRate)
      setText(red, 'activate-rate', state.activateRate)
      setText(red, 'maximal-rate', state.maximalRate)
      removeChildren(node, 'red')
      node.children.push(red)
    }
  }
}

function applySessions(entry: XmlElement, enabled: boolean, maxSessions: string): void {
  let resource = childOf(entry, 'resource')
  let sessions = resource ? childOf(resource, 'sessions') : null
  if (!enabled && !sessions) return
  if (!resource) {
    resource = emptyElement('resource')
    entry.children.push(resource)
  }
  if (!sessions) {
    sessions = emptyElement('sessions')
    resource.children.push(sessions)
  }
  setText(sessions, 'enabled', enabled ? 'yes' : 'no')
  if (enabled) setText(sessions, 'max-concurrent-limit', maxSessions)
}

function applyEditor(editor: DosEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'type', editor.type)
  setText(entry, 'description', editor.description.trim())
  applyFloodState(entry, editor.flood)
  applySessions(entry, editor.sessionsEnabled, editor.maxSessions)
  return entry
}


type DosDialogTab = 'flood' | 'resource' | 'tcp-syn' | 'udp' | 'icmp' | 'icmpv6' | 'other-ip'

export function ClassicDosSecurityProfilePage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsys }, { key: 'profiles' }, { key: 'dos-protection' }], [vsys])
  const baseXPath = useMemo(() => `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/dos-protection`, [vsys])
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<DosEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<DosDialogTab>('flood')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const locationFor = (name: string): string => name === 'default' ? (isEnglish ? 'Predefined' : '预定义') : vsys
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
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
  }, [baseXPath, reloadKey, steps])
  const records = useMemo(() => [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })).map((entry) => ({
    entry, name: entry.attributes.name ?? '', description: readText(entry, 'description'), type: (readText(entry, 'type') === 'classified' ? 'classified' : 'aggregate') as DosType,
    flood: readFlood(entry), sessions: readSessions(entry)
  })), [entries])
  const filtered = useMemo(() => { const needle = query.trim().toLowerCase(); if (!needle) return records; return records.filter((record) => [record.name, record.description, record.type].join(' ').toLowerCase().includes(needle)) }, [records, query])
  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', description: '', type: 'aggregate', flood: defaultFlood(), sessionsEnabled: false, maxSessions: '32768', entry: null }); setDialogTab('flood'); setFormError('') }
  const openEdit = (entry: XmlElement): void => { const name = entry.attributes.name ?? ''; setEditor({ isNew: false, originalName: name, name, description: readText(entry, 'description'), type: readText(entry, 'type') === 'classified' ? 'classified' : 'aggregate', flood: readFlood(entry), sessionsEnabled: readSessions(entry).enabled, maxSessions: readSessions(entry).max, entry: cloneElement(entry) }); setDialogTab('flood'); setFormError('') }
  const cloneSelected = (): void => { if (selectedKeys.length !== 1) return; const entry = entries.find((item) => (item.attributes.name ?? '') === selectedKeys[0]); if (!entry) return; const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? ''), 31); const sessions = readSessions(entry); setEditor({ isNew: true, originalName: '', name, description: readText(entry, 'description'), type: readText(entry, 'type') === 'classified' ? 'classified' : 'aggregate', flood: readFlood(entry), sessionsEnabled: sessions.enabled, maxSessions: sessions.max, entry: null }); setDialogTab('flood'); setFormError('') }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedKeys.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete DoS Protection Profile' : '删除 DoS 保护配置文件', message: isEnglish ? `Delete ${selectedKeys.length} selected DoS profile(s)?` : `确定删除选中的 ${selectedKeys.length} 个 DoS 保护配置文件吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    try { for (const name of selectedKeys) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` })); setSelectedKeys([]); notify(isEnglish ? 'DoS protection profile deleted (not yet committed).' : 'DoS 保护配置文件已删除（尚未提交）。', 'success'); reload() } catch (deleteError) { notify(messageOf(deleteError), 'error') }
  }
  const updateEditor = (patch: Partial<DosEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setFormError('') }
  const updateFlood = (key: FloodKey, patch: Partial<FloodState>): void => { if (!editor) return; updateEditor({ flood: { ...editor.flood, [key]: { ...editor.flood[key], ...patch } } }) }
  const save = async (): Promise<void> => {
    if (!editor || offline || saving) return
    const name = editor.name.trim()
    if (!/^[a-zA-Z0-9._-]{1,31}$/.test(name)) { setFormError(isEnglish ? 'Profile name must be 1–31 letters, digits, dots, underscores or hyphens.' : '配置文件名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((item) => (item.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。'); return }
    if (editor.description.trim().length > 255) { setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。'); return }
    for (const item of FLOOD_TYPES) { const state = editor.flood[item.key]; if (!state.enabled) continue; for (const value of [state.alarmRate, state.activateRate, state.maximalRate]) { if (!/^\d+$/.test(value)) { setFormError(isEnglish ? 'Flood rates must be non-negative integers.' : '泛洪速率必须是非负整数。'); return } } }
    if (editor.sessionsEnabled && !/^\d+$/.test(editor.maxSessions)) { setFormError(isEnglish ? 'Maximum concurrent sessions must be a non-negative integer.' : '最大并发会话数必须是非负整数。'); return }
    setSaving(true)
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) } : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(isEnglish ? `DoS protection profile “${name}” saved (not yet committed).` : `DoS 保护配置文件“${name}”已保存（尚未提交）。`, 'success'); setEditor(null); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const exportCsv = (): void => { const header = ['Name', 'Location', 'Type', 'SYN Flood', 'UDP Flood', 'ICMP Flood', 'ICMPv6 Flood', 'Other IP Flood', 'Sessions']; const lines = filtered.map((record) => { const row = [record.name, locationFor(record.name), record.type, ...FLOOD_TYPES.map((item) => record.flood[item.key].enabled ? 'Enabled' : ''), record.sessions.enabled ? record.sessions.max : '']; return row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',') }); const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'dos-protection-profiles.csv'; anchor.click(); URL.revokeObjectURL(url) }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 175, render: (row: typeof filtered[number]) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 100, render: (row: typeof filtered[number]) => locationFor(row.name) },
    { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 100, render: (row: typeof filtered[number]) => row.type === 'classified' ? (isEnglish ? 'Classified' : '分类') : (isEnglish ? 'Aggregate' : '聚合') },
    ...FLOOD_TYPES.map((item) => ({ key: item.key, label: isEnglish ? item.labelEn.toUpperCase() : item.label, width: 95, render: (row: typeof filtered[number]) => row.flood[item.key].enabled ? (isEnglish ? 'Enabled' : '启用') : '' })),
    { key: 'sessions', label: isEnglish ? 'SESSIONS' : '会话', width: 90, render: (row: typeof filtered[number]) => row.sessions.enabled ? row.sessions.max : '' }
  ]
  const groups = [
    { columns: columns.slice(0, 3) },
    { label: isEnglish ? 'Flood Protection' : '泛洪防护', columns: columns.slice(3, 8) },
    { label: isEnglish ? 'Resources Protection' : '资源防护', columns: columns.slice(8) }
  ]
  const tabs: Array<{ key: DosDialogTab; label: string }> = [
    { key: 'flood', label: isEnglish ? 'Flood Protection' : '泛洪防护' },
    { key: 'resource', label: isEnglish ? 'Resources Protection' : '资源防护' },
    { key: 'tcp-syn', label: isEnglish ? 'SYN Flood' : 'SYN 泛洪' },
    { key: 'udp', label: isEnglish ? 'UDP Flood' : 'UDP 泛洪' },
    { key: 'icmp', label: isEnglish ? 'ICMP Flood' : 'ICMP 泛洪' },
    { key: 'icmpv6', label: isEnglish ? 'ICMPv6 Flood' : 'ICMPv6 泛洪' },
    { key: 'other-ip', label: isEnglish ? 'Other IP Flood' : '其他 IP 泛洪' }
  ]
  const rateFields = (key: FloodKey) => { if (!editor) return null; const state = editor.flood[key]; const item = FLOOD_TYPES.find((candidate) => candidate.key === key); if (!item) return null; return (<div className="cwui-form">
    <CwFormRow label={isEnglish ? 'Action' : '动作'}><label className="cwui-check"><input type="checkbox" checked={state.enabled} onChange={(event) => updateFlood(key, { enabled: event.target.checked })} /><span>{isEnglish ? `Enable ${item.labelEn}` : `启用${item.label}`}</span></label></CwFormRow>
    {key === 'tcp-syn' ? <CwFormRow label="SYN Cookies"><select id="cw-sp2-dos-syn-mode" className="cwui-select" value={state.mode} onChange={(event) => updateFlood(key, { mode: event.target.value as TcpSynMode })}><option value="red">{isEnglish ? 'RED' : 'RED'}</option><option value="syn-cookies">SYN Cookies</option></select></CwFormRow> : null}
    <CwFormRow label={isEnglish ? 'Alarm Rate (connections/s)' : '告警速率（连接/秒）'}><input id={`cw-sp2-dos-${key}-alarm`} className="cwui-input" value={state.alarmRate} inputMode="numeric" onChange={(event) => updateFlood(key, { alarmRate: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
    <CwFormRow label={isEnglish ? 'Activate Rate (connections/s)' : '激活速率（连接/秒）'}><input id={`cw-sp2-dos-${key}-activate`} className="cwui-input" value={state.activateRate} inputMode="numeric" onChange={(event) => updateFlood(key, { activateRate: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
    <CwFormRow label={isEnglish ? 'Max Rate (connections/s)' : '最大速率（连接/秒）'}><input id={`cw-sp2-dos-${key}-max`} className="cwui-input" value={state.maximalRate} inputMode="numeric" onChange={(event) => updateFlood(key, { maximalRate: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
    <div className="cwui-form-note">{isEnglish ? item.hintEn : item.hint}</div>
  </div>) }
  const dialog = editor ? (
    <CwDialog title={isEnglish ? 'DoS Protection Profile' : 'DoS 保护配置文件'} isEnglish={isEnglish} onCancel={() => setEditor(null)} onConfirm={() => void save()} confirmDisabled={saving || offline} width={500} className="cwui-dos-profile-dialog">
      <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-sp2-dos-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={31} onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
      <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-sp2-dos-description" className="cwui-input" value={editor.description} maxLength={255} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
      <CwFormRow label={isEnglish ? 'Type' : '类型'}><select id="cw-sp2-dos-type" className="cwui-select" value={editor.type} onChange={(event) => updateEditor({ type: event.target.value as DosType })}>{TYPE_OPTIONS.map((option) => <option key={option.id} value={option.id}>{isEnglish ? option.labelEn : option.label}</option>)}</select></CwFormRow>
      <div className="cwui-dialog-tabs" role="tablist">{tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}</div>
      {dialogTab === 'flood' ? <div className="cwui-form"><div className="cwui-form-note">{isEnglish ? 'Select a flood type tab to configure thresholds.' : '请选择泛洪类型标签页配置阈值。'}</div></div> : null}
      {dialogTab === 'resource' ? <div className="cwui-form"><CwFormRow label={isEnglish ? 'Sessions' : '会话'}><label className="cwui-check"><input id="cw-sp2-dos-sessions" type="checkbox" checked={editor.sessionsEnabled} onChange={(event) => updateEditor({ sessionsEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable Sessions' : '启用会话限制'}</span></label></CwFormRow><CwFormRow label={isEnglish ? 'Max Concurrent Sessions' : '最大并发会话数'}><input id="cw-sp2-dos-max-sessions" className="cwui-input" value={editor.maxSessions} inputMode="numeric" disabled={!editor.sessionsEnabled} onChange={(event) => updateEditor({ maxSessions: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow></div> : null}
      {dialogTab !== 'flood' && dialogTab !== 'resource' ? rateFields(dialogTab) : null}
      {formError ? <div className="cwui-form-error">{formError}</div> : null}
    </CwDialog>
  ) : null
  return (
    <div className="cwui-page cwui-dos-profile-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load DoS protection profiles: ' : 'DoS 保护配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={filtered.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={filtered} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedKeys.length === 0 },
        { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedKeys.length !== 1 },
        { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
      ]} />
      {dialog}
    </div>
  )
}
