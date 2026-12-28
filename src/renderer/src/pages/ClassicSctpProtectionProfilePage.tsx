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
type SctpAction = 'allow' | 'alert' | 'block'
type LogKey =
  | 'sctp-start'
  | 'sctp-end'
  | 'init-chunks'
  | 'heartbeat-chunks'
  | 'termination-chunks'
  | 'all-control-chunks'
  | 'state-failure-events'

interface PpidRule {
  key: string
  originalName: string
  ps: string
  action: SctpAction
  original?: XmlElement
}

interface SctpEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  unknownChunk: SctpAction
  chunkFlags: SctpAction
  invalidLength: SctpAction
  multihoming: string
  logs: Record<LogKey, boolean>
  ppidRules: PpidRule[]
  entry: XmlElement | null
}

const ACTION_OPTIONS: Array<{ value: SctpAction; label: string; labelEn: string }> = [
  { value: 'allow', label: '允许', labelEn: 'Allow' },
  { value: 'alert', label: '告警', labelEn: 'Alert' },
  { value: 'block', label: '阻止', labelEn: 'Block' }
]

const LOG_OPTIONS: Array<{ key: LogKey; label: string; labelEn: string; defaultOn: boolean }> = [
  { key: 'sctp-start', label: '关联开始时记录', labelEn: 'Log at Association Start', defaultOn: false },
  { key: 'sctp-end', label: '关联结束时记录', labelEn: 'Log at Association End', defaultOn: false },
  { key: 'init-chunks', label: '记录允许的初始化 Chunk', labelEn: 'Log Allowed Association Initialization Chunks', defaultOn: false },
  { key: 'heartbeat-chunks', label: '记录允许的心跳 Chunk', labelEn: 'Log Allowed Heartbeat Chunks', defaultOn: false },
  { key: 'termination-chunks', label: '记录允许的终止 Chunk', labelEn: 'Log Allowed Association Termination Chunks', defaultOn: false },
  { key: 'all-control-chunks', label: '记录所有控制 Chunk', labelEn: 'Log All Control Chunks', defaultOn: false },
  { key: 'state-failure-events', label: '记录状态失败事件', labelEn: 'Log State Failure Events', defaultOn: true }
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

function validAction(value: string): SctpAction {
  return value === 'alert' || value === 'block' ? value : 'allow'
}

function defaultLogs(): Record<LogKey, boolean> {
  return Object.fromEntries(LOG_OPTIONS.map((item) => [item.key, item.defaultOn])) as Record<LogKey, boolean>
}

function readEditorFields(entry: XmlElement): Omit<SctpEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const inspection = childOf(entry, 'sctp-inspection')
  const validity = inspection ? childOf(inspection, 'validity-checks') : null
  const logSetting = inspection ? childOf(inspection, 'log-setting') : null
  const logs = defaultLogs()
  if (logSetting) {
    for (const item of LOG_OPTIONS) logs[item.key] = readText(logSetting, item.key) === 'yes'
  }
  const filtering = childOf(entry, 'sctp-filtering')
  const ppidContainer = filtering ? childOf(filtering, 'sctp-ppid') : null
  const ppidRules: PpidRule[] = (ppidContainer?.children ?? [])
    .filter((child) => child.tag === 'entry' && child.attributes.name)
    .map((child, index) => ({
      key: `${child.attributes.name ?? 'ppid'}-${index}`,
      originalName: child.attributes.name ?? '',
      ps: readText(child, 'ppid') || 'any',
      action: validAction(readText(child, 'action') || 'allow'),
      original: cloneElement(child)
    }))
  return {
    description: readText(entry, 'description'),
    unknownChunk: validAction(readText(validity, 'unknown-chunk') || 'allow'),
    chunkFlags: validAction(readText(validity, 'chunk-flags') || 'allow'),
    invalidLength: readText(validity, 'invalid-length') === 'block' ? 'block' : 'allow',
    multihoming: (inspection ? readText(inspection, 'multihoming') : '') || '4',
    logs,
    ppidRules
  }
}

function applyEditor(editor: SctpEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())

  let inspection = childOf(entry, 'sctp-inspection')
  if (!inspection) {
    inspection = emptyElement('sctp-inspection')
    entry.children.push(inspection)
  }
  let validity = childOf(inspection, 'validity-checks')
  if (!validity) {
    validity = emptyElement('validity-checks')
    inspection.children.push(validity)
  }
  setText(validity, 'unknown-chunk', editor.unknownChunk)
  setText(validity, 'chunk-flags', editor.chunkFlags)
  setText(validity, 'invalid-length', editor.invalidLength)
  setText(inspection, 'multihoming', editor.multihoming.trim())
  let logSetting = childOf(inspection, 'log-setting')
  if (!logSetting) {
    logSetting = emptyElement('log-setting')
    inspection.children.push(logSetting)
  }
  for (const item of LOG_OPTIONS) setText(logSetting, item.key, editor.logs[item.key] ? 'yes' : 'no')

  let filtering = childOf(entry, 'sctp-filtering')
  if (editor.ppidRules.length > 0) {
    if (!filtering) {
      filtering = emptyElement('sctp-filtering')
      entry.children.push(filtering)
    }
    removeChildren(filtering, 'sctp-ppid')
    const container = emptyElement('sctp-ppid')
    for (const rule of editor.ppidRules) {
      const ruleEntry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.originalName })
      ruleEntry.attributes.name = rule.originalName
      const ppid = rule.ps.trim()
      if (ppid && ppid !== 'any') setText(ruleEntry, 'ppid', ppid)
      else removeChildren(ruleEntry, 'ppid')
      setText(ruleEntry, 'action', rule.action)
      container.children.push(ruleEntry)
    }
    filtering.children.push(container)
  } else if (filtering) {
    removeChildren(filtering, 'sctp-ppid')
  }
  return entry
}


type SctpDialogTab = 'general' | 'logging' | 'ppid'

export function ClassicSctpProtectionProfilePage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsys }, { key: 'profiles' }, { key: 'sctp' }], [vsys])
  const baseXPath = useMemo(() => `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/sctp`, [vsys])
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<SctpEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<SctpDialogTab>('general')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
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
  const records = useMemo(() => [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })).map((entry) => ({ entry, name: entry.attributes.name ?? '', ...readEditorFields(entry) })), [entries])
  const filtered = useMemo(() => { const needle = query.trim().toLowerCase(); if (!needle) return records; return records.filter((record) => [record.name, record.description, ...record.ppidRules.map((rule) => `${rule.originalName} ${rule.ps}`)].join(' ').toLowerCase().includes(needle)) }, [records, query])
  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', description: '', unknownChunk: 'allow', chunkFlags: 'allow', invalidLength: 'allow', multihoming: '4', logs: defaultLogs(), ppidRules: [], entry: null }); setDialogTab('general'); setFormError('') }
  const openEdit = (entry: XmlElement): void => { const name = entry.attributes.name ?? ''; setEditor({ isNew: false, originalName: name, name, ...readEditorFields(entry), entry: cloneElement(entry) }); setDialogTab('general'); setFormError('') }
  const cloneSelected = (): void => { if (selectedKeys.length !== 1) return; const entry = entries.find((item) => (item.attributes.name ?? '') === selectedKeys[0]); if (!entry) return; const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? ''), 20); setEditor({ isNew: true, originalName: '', name, ...readEditorFields(entry), ppidRules: readEditorFields(entry).ppidRules.map((rule, index) => ({ ...rule, key: `${rule.originalName}-copy-${index}`, original: rule.original ? cloneElement(rule.original) : undefined })), entry: null }); setDialogTab('general'); setFormError('') }
  const deleteSelected = async (): Promise<void> => { if (offline || selectedKeys.length === 0) return; const ok = await confirm({ title: isEnglish ? 'Delete SCTP Protection Profile' : '删除 SCTP 保护配置文件', message: isEnglish ? `Delete ${selectedKeys.length} selected SCTP profile(s)?` : `确定删除选中的 ${selectedKeys.length} 个 SCTP 保护配置文件吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', danger: true }); if (!ok) return; try { for (const name of selectedKeys) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` })); setSelectedKeys([]); notify(isEnglish ? 'SCTP protection profile deleted (not yet committed).' : 'SCTP 保护配置文件已删除（尚未提交）。', 'success'); reload() } catch (deleteError) { notify(messageOf(deleteError), 'error') } }
  const updateEditor = (patch: Partial<SctpEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setFormError('') }
  const addPpidRule = (): void => { if (!editor) return; const names = new Set(editor.ppidRules.map((rule) => rule.originalName)); let index = 1; while (names.has(`ppid-${index}`)) index += 1; const name = `ppid-${index}`; setEditor({ ...editor, ppidRules: [...editor.ppidRules, { key: `${name}-${Date.now()}`, originalName: name, ps: 'any', action: 'allow' }] }) }
  const updatePpidRule = (index: number, patch: Partial<PpidRule>): void => { if (!editor) return; setEditor({ ...editor, ppidRules: editor.ppidRules.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, ...patch } : rule) }) }
  const save = async (): Promise<void> => {
    if (!editor || offline || saving) return
    const name = editor.name.trim()
    if (!/^[a-zA-Z0-9._-]{1,20}$/.test(name)) { setFormError(isEnglish ? 'Profile name must be 1–20 letters, digits, dots, underscores or hyphens.' : '配置文件名称需为 1–20 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((item) => (item.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。'); return }
    if (editor.description.trim().length > 255) { setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。'); return }
    if (!/^\d+$/.test(editor.multihoming)) { setFormError(isEnglish ? 'Multihoming must be a number.' : '多宿主必须为数字。'); return }
    const ruleNames = new Set<string>(); for (const rule of editor.ppidRules) { if (!/^[a-zA-Z0-9._-]{1,31}$/.test(rule.originalName) || ruleNames.has(rule.originalName)) { setFormError(isEnglish ? 'PPID rule names must be unique and 1–31 valid characters.' : 'PPID 规则名称必须唯一且为 1–31 个有效字符。'); return } ruleNames.add(rule.originalName) }
    setSaving(true)
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) } : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(isEnglish ? `SCTP protection profile “${name}” saved (not yet committed).` : `SCTP 保护配置文件“${name}”已保存（尚未提交）。`, 'success'); setEditor(null); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const exportCsv = (): void => { const header = ['Name', 'Description', 'Inspection', 'PPID Rules']; const lines = filtered.map((record) => [record.name, record.description, `unknown-chunk=${record.unknownChunk}; chunk-flags=${record.chunkFlags}; invalid-length=${record.invalidLength}; multihoming=${record.multihoming}`, record.ppidRules.map((rule) => `${rule.originalName}:${rule.ps}:${rule.action}`).join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')); const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'sctp-protection-profiles.csv'; anchor.click(); URL.revokeObjectURL(url) }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 180, render: (row: typeof filtered[number]) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 100, render: () => vsys },
    { key: 'description', label: isEnglish ? 'DESCRIPTION' : '描述', width: 260, render: (row: typeof filtered[number]) => row.description || '—' },
    { key: 'inspection', label: isEnglish ? 'INSPECTION' : '检查策略', width: 230, render: (row: typeof filtered[number]) => `unknown-chunk=${row.unknownChunk}; chunk-flags=${row.chunkFlags}; invalid-length=${row.invalidLength}` },
    { key: 'ppid', label: isEnglish ? 'PPID RULES' : 'PPID 规则', width: 130, render: (row: typeof filtered[number]) => String(row.ppidRules.length) }
  ]
  const tabs: Array<{ key: SctpDialogTab; label: string }> = [{ key: 'general', label: isEnglish ? 'General' : '常规' }, { key: 'logging', label: isEnglish ? 'Logging' : '日志' }, { key: 'ppid', label: isEnglish ? 'PPID Rules' : 'PPID 规则' }]
  const dialog = editor ? (
    <CwDialog title={isEnglish ? 'SCTP Protection Profile' : 'SCTP 保护配置文件'} isEnglish={isEnglish} onCancel={() => setEditor(null)} onConfirm={() => void save()} confirmDisabled={saving || offline} width={800} className="cwui-sctp-profile-dialog">
      <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-sp2-sctp-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={20} onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
      <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-sp2-sctp-description" className="cwui-input" value={editor.description} maxLength={255} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
      <div className="cwui-dialog-tabs" role="tablist">{tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}</div>
      {dialogTab === 'general' ? <div className="cwui-form">
        {[['unknownChunk', 'unknown-chunk', 'Unknown Chunk'], ['chunkFlags', 'chunk-flags', 'Chunk Flags'], ['invalidLength', 'invalid-length', 'Invalid Length']].map(([key, id, label]) => <CwFormRow key={key} label={isEnglish ? label : label}><select id={`cw-sp2-sctp-${id}`} className="cwui-select" value={editor[key as 'unknownChunk' | 'chunkFlags' | 'invalidLength']} onChange={(event) => updateEditor({ [key]: event.target.value } as Partial<SctpEditor>)}>{ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}</select></CwFormRow>)}
        <CwFormRow label={isEnglish ? 'Multihoming' : '多宿主'}><input id="cw-sp2-sctp-multihoming" className="cwui-input" value={editor.multihoming} inputMode="numeric" onChange={(event) => updateEditor({ multihoming: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
      </div> : null}
      {dialogTab === 'logging' ? <div className="cwui-form">{LOG_OPTIONS.map((item) => <CwFormRow key={item.key} label={isEnglish ? item.labelEn : item.label}><label className="cwui-check"><input type="checkbox" checked={editor.logs[item.key]} onChange={(event) => updateEditor({ logs: { ...editor.logs, [item.key]: event.target.checked } })} /><span>{isEnglish ? item.labelEn : item.label}</span></label></CwFormRow>)}</div> : null}
      {dialogTab === 'ppid' ? <div className="cwui-form"><div className="cwui-auth-grid-wrap"><table className="cwui-auth-grid"><thead><tr><th>{isEnglish ? 'RULE' : '规则'}</th><th>PPID</th><th>{isEnglish ? 'ACTION' : '动作'}</th><th /></tr></thead><tbody>{editor.ppidRules.map((rule, index) => <tr key={rule.key}><td><input className="cwui-input" value={rule.originalName} aria-label="Rule name" onChange={(event) => updatePpidRule(index, { originalName: event.target.value })} /></td><td><input className="cwui-input" value={rule.ps} aria-label="PPID" onChange={(event) => updatePpidRule(index, { ps: event.target.value })} /></td><td><select className="cwui-select" value={rule.action} onChange={(event) => updatePpidRule(index, { action: event.target.value as SctpAction })}>{ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}</select></td><td><button type="button" className="cwui-btn" onClick={() => setEditor({ ...editor, ppidRules: editor.ppidRules.filter((_, ruleIndex) => ruleIndex !== index) })}>{isEnglish ? 'Delete' : '删除'}</button></td></tr>)}</tbody></table></div><div><button type="button" className="cwui-btn" onClick={addPpidRule}><CirclePlus size={12} />{isEnglish ? 'Add PPID Rule' : '添加 PPID 规则'}</button></div></div> : null}
      {formError ? <div className="cwui-form-error">{formError}</div> : null}
    </CwDialog>
  ) : null
  return (
    <div className="cwui-page cwui-sctp-profile-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load SCTP protection profiles: ' : 'SCTP 保护配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={filtered.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={filtered} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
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
