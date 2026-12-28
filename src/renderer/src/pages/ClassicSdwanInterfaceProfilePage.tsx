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
import './ClassicNetworkProfiles.css'

const DEVICE_NAME = 'localhost.localdomain'
const LINK_TYPES = ['ADSL/DSL', 'Cablemodem', 'Ethernet', 'Fiber', 'LTE/3G/4G/5G', 'MPLS', 'Microwave/Radio', 'Satellite', 'WiFi', 'Private1', 'Private2', 'Private3', 'Private4', 'Other']
const PATH_MONITORING = ['Aggressive', 'Relaxed'] as const

type SdwanEditor = {
  isNew: boolean
  originalName: string
  name: string
  linkTag: string
  linkType: string
  maximumDownload: string
  maximumUpload: string
  errorCorrection: boolean
  vpnDataTunnelSupport: boolean
  vpnFailoverMetric: string
  pathMonitoring: string
  probeFrequency: string
  probeIdleTime: string
  failbackHoldTime: string
  comment: string
  entry: XmlElement | null
}
type SdwanRow = Omit<SdwanEditor, 'isNew' | 'originalName' | 'entry'> & { key: string; entry: XmlElement }

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}
function readBool(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const value = parent?.children.find((child) => child.tag === tag)?.text?.trim()
  return value === undefined ? fallback : value === 'yes'
}
function setLeaf(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}
function setBool(parent: XmlElement, tag: string, value: boolean): void {
  setLeaf(parent, tag, value ? 'yes' : 'no')
}
function readRow(entry: XmlElement): SdwanRow {
  return {
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    linkTag: readText(entry, 'link-tag'),
    linkType: readText(entry, 'link-type', 'Ethernet'),
    maximumDownload: readText(entry, 'maximum-download'),
    maximumUpload: readText(entry, 'maximum-upload'),
    errorCorrection: readBool(entry, 'error-correction', false),
    vpnDataTunnelSupport: readBool(entry, 'vpn-data-tunnel-support', true),
    vpnFailoverMetric: readText(entry, 'vpn-failover-metric', '10'),
    pathMonitoring: readText(entry, 'path-monitoring', 'Aggressive'),
    probeFrequency: readText(entry, 'probe-frequency', '5'),
    probeIdleTime: readText(entry, 'probe-idle-time', '60'),
    failbackHoldTime: readText(entry, 'failback-hold-time', '120'),
    comment: readText(entry, 'comment'),
    entry
  }
}
function toEditor(row: SdwanRow): SdwanEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    linkTag: row.linkTag,
    linkType: row.linkType,
    maximumDownload: row.maximumDownload,
    maximumUpload: row.maximumUpload,
    errorCorrection: row.errorCorrection,
    vpnDataTunnelSupport: row.vpnDataTunnelSupport,
    vpnFailoverMetric: row.vpnFailoverMetric,
    pathMonitoring: row.pathMonitoring,
    probeFrequency: row.probeFrequency,
    probeIdleTime: row.probeIdleTime,
    failbackHoldTime: row.failbackHoldTime,
    comment: row.comment,
    entry: cloneElement(row.entry)
  }
}
function validName(value: string): boolean { return /^[A-Za-z0-9][A-Za-z0-9._-]{0,30}$/.test(value) }
function validNumber(value: string, min: number, max: number, optional = false): boolean {
  if (!value.trim()) return optional
  const num = Number(value)
  return Number.isFinite(num) && num >= min && num <= max
}
function applyEditor(editor: SdwanEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  const managed = ['link-tag', 'link-type', 'maximum-download', 'maximum-upload', 'error-correction', 'vpn-data-tunnel-support', 'vpn-failover-metric', 'path-monitoring', 'probe-frequency', 'probe-idle-time', 'failback-hold-time', 'comment']
  entry.children = entry.children.filter((child) => !managed.includes(child.tag))
  setLeaf(entry, 'link-tag', editor.linkTag.trim())
  if (editor.linkType) setLeaf(entry, 'link-type', editor.linkType)
  setLeaf(entry, 'maximum-download', editor.maximumDownload.trim())
  setLeaf(entry, 'maximum-upload', editor.maximumUpload.trim())
  setBool(entry, 'error-correction', editor.errorCorrection)
  setBool(entry, 'vpn-data-tunnel-support', editor.vpnDataTunnelSupport)
  setLeaf(entry, 'vpn-failover-metric', editor.vpnFailoverMetric.trim())
  if (editor.pathMonitoring) setLeaf(entry, 'path-monitoring', editor.pathMonitoring)
  setLeaf(entry, 'probe-frequency', editor.probeFrequency.trim())
  setLeaf(entry, 'probe-idle-time', editor.probeIdleTime.trim())
  setLeaf(entry, 'failback-hold-time', editor.failbackHoldTime.trim())
  setLeaf(entry, 'comment', editor.comment.trim())
  return entry
}

export function ClassicSdwanInterfaceProfilePage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/sdwan-interface-profile`
  const steps: PathStep[] = useMemo(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'sdwan-interface-profile' }], [vsysName])
  const [entries, setEntries] = useState<SdwanRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [editor, setEditor] = useState<SdwanEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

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
    return needle ? sorted.filter((row) => [row.name, row.linkTag, row.linkType, row.comment].join(' ').toLowerCase().includes(needle)) : sorted
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selected.includes(row.key)), [rows, selected])

  const updateEditor = (patch: Partial<SdwanEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', linkTag: '', linkType: 'Ethernet', maximumDownload: '', maximumUpload: '', errorCorrection: false, vpnDataTunnelSupport: true, vpnFailoverMetric: '10', pathMonitoring: 'Aggressive', probeFrequency: '5', probeIdleTime: '60', failbackHoldTime: '120', comment: '', entry: null })
    setFormError(''); setDirty(false)
  }
  const openEdit = (row: SdwanRow): void => { setEditor(toEditor(row)); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), entry: null })
    setFormError(''); setDirty(false)
  }
  const closeEditor = async (): Promise<void> => {
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard changes?' : '放弃修改？',
        message: isEnglish ? 'The profile has unsaved changes.' : '该配置文件有未保存的修改。',
        confirmLabel: isEnglish ? 'Discard' : '放弃',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null); setFormError(''); setDirty(false)
  }
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!validName(name)) { setFormError(isEnglish ? 'Name must start with a letter/digit and use 1-31 letters, digits, dots, underscores or hyphens.' : '名称需以字母/数字开头，长度 1-31，只能包含字母、数字、点、下划线和连字符。'); return }
    if (editor.isNew && entries.some((row) => row.name === name)) { setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。'); return }
    if (!LINK_TYPES.includes(editor.linkType)) { setFormError(isEnglish ? 'Select a valid link type.' : '请选择有效的链路类型。'); return }
    if (!validNumber(editor.maximumDownload, 0, 100000, true)) { setFormError(isEnglish ? 'Maximum download must be 0-100000 Mbps.' : '最大下载速率范围为 0-100000 Mbps。'); return }
    if (!validNumber(editor.maximumUpload, 0, 100000, true)) { setFormError(isEnglish ? 'Maximum upload must be 0-100000 Mbps.' : '最大上传速率范围为 0-100000 Mbps。'); return }
    if (!validNumber(editor.vpnFailoverMetric, 1, 65535)) { setFormError(isEnglish ? 'VPN failover metric must be 1-65535.' : 'VPN 故障转移度量必须为 1-65535。'); return }
    if (!['Aggressive', 'Relaxed'].includes(editor.pathMonitoring)) { setFormError(isEnglish ? 'Select a valid path monitoring mode.' : '请选择有效的路径监控模式。'); return }
    if (!validNumber(editor.probeFrequency, 1, 5)) { setFormError(isEnglish ? 'Probe frequency must be 1-5 probes/second.' : '探测频率必须为 1-5 次/秒。'); return }
    if (editor.pathMonitoring === 'Relaxed' && !validNumber(editor.probeIdleTime, 1, 86400)) { setFormError(isEnglish ? 'Probe idle time must be 1-86400 seconds in Relaxed mode.' : 'Relaxed 模式下探测空闲时间必须为 1-86400 秒。'); return }
    if (!validNumber(editor.failbackHoldTime, 20, 120)) { setFormError(isEnglish ? 'Failback hold time must be 20-120 seconds.' : '回退保持时间必须为 20-120 秒。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyEditor(editor)
      if (editor.isNew) await unwrap(window.pa.executeRawApi({ action: 'set', xpath: base, element: serializeElement(entry) }))
      else await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, "&apos;")}']`, element: serializeElement(entry) }))
      notify(isEnglish ? `SD-WAN Interface Profile "${name}" saved to candidate configuration.` : `SD-WAN 接口配置文件“${name}”已保存到候选配置。`, 'success')
      setDirty(false); setEditor(null); reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (selectedRows.length === 0 || offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete SD-WAN Interface Profile' : '删除 SD-WAN 接口配置文件',
      message: selectedRows.length === 1 ? (isEnglish ? `Delete profile "${selectedRows[0].name}"?` : `确定删除配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected profiles?` : `确定删除选中的 ${selectedRows.length} 个配置文件吗？`),
      details: [isEnglish ? 'Deletion is written to the candidate configuration and takes effect after commit. Interfaces referencing the profile may be affected.' : '删除会写入候选配置，提交后生效；引用该配置文件的接口可能受影响。'],
      confirmLabel: isEnglish ? 'Delete' : '删除', danger: true
    })
    if (!ok) return
    setSaving(true)
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, "&apos;")}']` }))
      notify(isEnglish ? `${selectedRows.length} profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个配置文件（尚未提交）。`, 'success')
      setSelected([]); reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') } finally { setSaving(false) }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Link Tag', 'Link Type', 'Maximum Download (Mbps)', 'Maximum Upload (Mbps)', 'Path Monitoring', 'Comment']
    const lines = rows.map((row) => [row.name, row.linkTag, row.linkType, row.maximumDownload, row.maximumUpload, row.pathMonitoring, row.comment].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'sdwan-interface-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 170, render: (row: SdwanRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tag', label: isEnglish ? 'LINK TAG' : '链路标记', width: 150, render: (row: SdwanRow) => row.linkTag || '—' },
    { key: 'type', label: isEnglish ? 'LINK TYPE' : '链路类型', width: 150, render: (row: SdwanRow) => row.linkType },
    { key: 'down', label: isEnglish ? 'MAX DOWNLOAD' : '最大下载', width: 125, render: (row: SdwanRow) => row.maximumDownload || '—' },
    { key: 'up', label: isEnglish ? 'MAX UPLOAD' : '最大上传', width: 125, render: (row: SdwanRow) => row.maximumUpload || '—' },
    { key: 'monitor', label: isEnglish ? 'PATH MONITORING' : '路径监控', width: 130, render: (row: SdwanRow) => row.pathMonitoring },
    { key: 'comment', label: isEnglish ? 'COMMENT' : '备注', render: (row: SdwanRow) => row.comment || '—' }
  ]

  return (
    <div className="cwui-page cwui-sdwan-profile-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：配置编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load SD-WAN interface profiles: ' : 'SD-WAN 接口配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selected} onSelectKeys={setSelected} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline || loading },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedRows.length === 0 },
        { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
        { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
      ]} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'SD-WAN Interface Profile' : 'SD-WAN 接口配置文件'}
          isEnglish={isEnglish}
          onCancel={() => void closeEditor()}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          confirmLabel={isEnglish ? 'OK' : '确定'}
          cancelLabel={isEnglish ? 'Cancel' : '取消'}
          width={760}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Profile Name' : '配置文件名称'}>
              <input id="cw-sdwan-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Link Tag' : '链路标记'}>
              <input id="cw-sdwan-link-tag" className="cwui-input" value={editor.linkTag} maxLength={127} spellCheck={false} onChange={(event) => updateEditor({ linkTag: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Link Type' : '链路类型'}>
              <select id="cw-sdwan-link-type" className="cwui-select" value={editor.linkType} onChange={(event) => {
                const linkType = event.target.value
                const relaxed = ['LTE/3G/4G/5G', 'Satellite'].includes(linkType)
                updateEditor({ linkType, pathMonitoring: relaxed ? 'Relaxed' : 'Aggressive' })
              }}>
                {LINK_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Maximum Download (Mbps)' : '最大下载（Mbps）'}>
              <input id="cw-sdwan-max-download" className="cwui-input" value={editor.maximumDownload} inputMode="decimal" placeholder="0 - 100000" onChange={(event) => updateEditor({ maximumDownload: event.target.value.replace(/[^\d.]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Maximum Upload (Mbps)' : '最大上传（Mbps）'}>
              <input id="cw-sdwan-max-upload" className="cwui-input" value={editor.maximumUpload} inputMode="decimal" placeholder="0 - 100000" onChange={(event) => updateEditor({ maximumUpload: event.target.value.replace(/[^\d.]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Error Correction' : '纠错'}>
              <label className="cwui-check"><input id="cw-sdwan-error-correction" type="checkbox" checked={editor.errorCorrection} onChange={(event) => updateEditor({ errorCorrection: event.target.checked })} /><span>{isEnglish ? 'Allow this interface for FEC / Packet Duplication' : '允许该接口使用 FEC / 数据包复制'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'VPN Data Tunnel Support' : 'VPN 数据隧道支持'}>
              <label className="cwui-check"><input id="cw-sdwan-vpn-data" type="checkbox" checked={editor.vpnDataTunnelSupport} onChange={(event) => updateEditor({ vpnDataTunnelSupport: event.target.checked })} /><span>{isEnglish ? 'Enable data traffic over VPN' : '启用 VPN 数据流量'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'VPN Failover Metric' : 'VPN 故障转移度量'}>
              <input id="cw-sdwan-vpn-metric" className="cwui-input" value={editor.vpnFailoverMetric} inputMode="numeric" placeholder="10" onChange={(event) => updateEditor({ vpnFailoverMetric: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Path Monitoring' : '路径监控'}>
              <select id="cw-sdwan-path-monitoring" className="cwui-select" value={editor.pathMonitoring} onChange={(event) => updateEditor({ pathMonitoring: event.target.value })}>
                {PATH_MONITORING.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Probe Frequency (per second)' : '探测频率（次/秒）'}>
              <input id="cw-sdwan-probe-frequency" className="cwui-input" value={editor.probeFrequency} inputMode="numeric" placeholder="5" onChange={(event) => updateEditor({ probeFrequency: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Probe Idle Time (seconds)' : '探测空闲时间（秒）'}>
              <input id="cw-sdwan-probe-idle" className="cwui-input" value={editor.probeIdleTime} disabled={editor.pathMonitoring === 'Aggressive'} inputMode="numeric" placeholder="60" onChange={(event) => updateEditor({ probeIdleTime: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Failback Hold Time (seconds)' : '回退保持时间（秒）'}>
              <input id="cw-sdwan-failback" className="cwui-input" value={editor.failbackHoldTime} inputMode="numeric" placeholder="120" onChange={(event) => updateEditor({ failbackHoldTime: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Comment' : '备注'}>
              <input id="cw-sdwan-comment" className="cwui-input" value={editor.comment} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ comment: event.target.value })} />
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
