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
  CwSearchBar,
  CwTagInput
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
const DIRECTIONS = ['upload', 'download', 'both'] as const
type Direction = (typeof DIRECTIONS)[number]
const SEVERITIES = ['informational', 'low', 'medium', 'high', 'critical'] as const
type Severity = (typeof SEVERITIES)[number]
type DfRule = { entry: XmlElement | null; name: string; dataObject: string; applications: string[]; fileTypes: string[]; direction: Direction; alertThreshold: string; blockThreshold: string; logSeverity: Severity }
type DfRow = DfRule & { profileName: string; description: string; location: string; dataCapture: boolean; key: string }
type DfEditor = { isNew: boolean; originalName: string; name: string; description: string; dataCapture: boolean; rules: DfRule[]; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readMembers(parent: XmlElement | null | undefined, tag: string, fallback: string[]): string[] {
  const node = childOf(parent, tag)
  if (!node) return [...fallback]
  const values = node.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}
function readRule(entry: XmlElement): DfRule {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    dataObject: readText(entry, 'data-object', 'any'),
    applications: readMembers(entry, 'application', ['any']),
    fileTypes: readMembers(entry, 'file-type', ['any']),
    direction: (readText(entry, 'direction', 'both') as Direction) ?? 'both',
    alertThreshold: readText(entry, 'alert-threshold', '0'),
    blockThreshold: readText(entry, 'block-threshold', '0'),
    logSeverity: (readText(entry, 'log-severity', 'informational') as Severity) ?? 'informational'
  }
}
function emptyRule(name = '', dataObject = ''): DfRule { return { entry: null, name, dataObject, applications: ['any'], fileTypes: ['any'], direction: 'both', alertThreshold: '0', blockThreshold: '0', logSeverity: 'informational' } }
function toEditor(entry: XmlElement): DfEditor {
  const rules = (childOf(entry, 'rules')?.children ?? []).filter((child) => child.tag === 'entry').map(readRule)
  return { isNew: false, originalName: entry.attributes.name ?? '', name: entry.attributes.name ?? '', description: readText(entry, 'description'), dataCapture: readText(entry, 'data-capture') === 'yes', rules, entry: cloneElement(entry) }
}
function setMembers(entry: XmlElement, tag: string, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (values.length === 0) return
  const node = emptyElement(tag)
  for (const value of values) { const member = emptyElement('member'); member.text = value; node.children.push(member) }
  entry.children.push(node)
}
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  entry.children.push(node)
}
function setBool(entry: XmlElement, tag: string, value: boolean): void { setLeaf(entry, tag, value ? 'yes' : '') }
function applyRule(rule: DfRule): XmlElement {
  const entry = rule.entry ? cloneElement(rule.entry) : emptyElement('entry', { name: rule.name.trim() || 'rule' })
  if (!rule.entry || !entry.attributes.name) entry.attributes.name = rule.name.trim() || 'rule'
  setLeaf(entry, 'data-object', rule.dataObject.trim() || 'any')
  setMembers(entry, 'application', rule.applications.length > 0 ? rule.applications : ['any'])
  setMembers(entry, 'file-type', rule.fileTypes.length > 0 ? rule.fileTypes : ['any'])
  setLeaf(entry, 'direction', rule.direction)
  setLeaf(entry, 'alert-threshold', rule.alertThreshold.trim() || '0')
  setLeaf(entry, 'block-threshold', rule.blockThreshold.trim() || '0')
  setLeaf(entry, 'log-severity', rule.logSeverity)
  return entry
}
function applyProfile(editor: DfEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'description', editor.description.trim())
  setBool(entry, 'data-capture', editor.dataCapture)
  entry.children = entry.children.filter((child) => child.tag !== 'rules')
  if (editor.rules.length > 0) {
    const rules = emptyElement('rules')
    editor.rules.forEach((rule, index) => {
      const prepared = rule.name.trim() ? rule : { ...rule, name: `rule-${index + 1}` }
      rules.children.push(applyRule(prepared))
    })
    entry.children.push(rules)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,64}$/.test(value) }
function validThreshold(value: string): boolean { return /^\d+$/.test(value.trim()) && Number(value) >= 0 && Number(value) <= 65535 }

export function ClassicDataFilteringPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<DfEditor | null>(null)
  const [ruleDraft, setRuleDraft] = useState<DfRule | null>(null)
  const [ruleIndex, setRuleIndex] = useState<number | null>(null)
  const [ruleError, setRuleError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [applications, setApplications] = useState<string[]>([])
  const [dataPatterns, setDataPatterns] = useState<string[]>([])

  const profilesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/data-filtering`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'data-filtering' }],
    [vsysName]
  )
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const [result, appsResult, patternsResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: profilesBase })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/application` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/profiles/data-objects` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const appsNode = parseConfigResponse(appsResult.raw, [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'application' }])
        setApplications((appsNode?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
        const patternsNode = parseConfigResponse(patternsResult.raw, [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'data-objects' }])
        setDataPatterns((patternsNode?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [profilesBase, reloadKey, steps, vsysName])

  const rows = useMemo<DfRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: DfRow[] = []
    for (const entry of [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))) {
      const profileName = entry.attributes.name ?? ''
      const description = readText(entry, 'description')
      const dataCapture = readText(entry, 'data-capture') === 'yes'
      const rules = (childOf(entry, 'rules')?.children ?? []).filter((child) => child.tag === 'entry').map(readRule)
      if (rules.length === 0) out.push({ ...emptyRule(), entry: null, profileName, description, dataCapture, location: vsysName, key: `${profileName}:--` })
      else for (const rule of rules) out.push({ ...rule, profileName, description, dataCapture, location: vsysName, key: `${profileName}:${rule.name || 'x'}` })
    }
    if (!needle) return out
    return out.filter((row) => [row.profileName, row.description, row.dataObject, row.applications.join(' '), row.fileTypes.join(' '), row.direction, row.alertThreshold, row.blockThreshold, row.logSeverity].join(' ').toLowerCase().includes(needle))
  }, [entries, query, vsysName])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', description: '', dataCapture: false, rules: [], entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: DfRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    setEditor(entry ? toEditor(entry) : { isNew: false, originalName: row.profileName, name: row.profileName, description: row.description, dataCapture: row.dataCapture, rules: [], entry: null })
    setFormError(''); setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const entry = entries.find((item) => item.attributes.name === selectedRows[0].profileName)
    if (!entry) return
    setEditor({ ...toEditor(entry), isNew: true, originalName: '', name: uniqueCopyName(selectedRows[0].profileName, entries.map((item) => item.attributes.name ?? '').filter(Boolean), 64), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<DfEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this data filtering profile will be lost on close.' : '当前数据过滤配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const openRule = (index: number | null): void => {
    if (!editor) return
    if (index === null) setRuleDraft(emptyRule('', dataPatterns[0] ?? ''))
    else setRuleDraft({ ...editor.rules[index] })
    setRuleIndex(index); setRuleError('')
  }
  const updateRule = (patch: Partial<DfRule>): void => { setRuleDraft((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setRuleError('') }
  const saveRule = (): void => {
    if (!editor || !ruleDraft) return
    if (!validThreshold(ruleDraft.alertThreshold)) { setRuleError(isEnglish ? 'Alert threshold must be 0–65535.' : '告警阈值必须为 0–65535。'); return }
    if (!validThreshold(ruleDraft.blockThreshold)) { setRuleError(isEnglish ? 'Block threshold must be 0–65535.' : '阻断阈值必须为 0–65535。'); return }
    if (!ruleDraft.dataObject.trim()) { setRuleError(isEnglish ? 'Select a data pattern.' : '请选择数据模式。'); return }
    const next: DfRule = { ...ruleDraft, name: ruleDraft.name || `rule-${(ruleIndex ?? editor.rules.length) + 1}`, dataObject: ruleDraft.dataObject.trim(), applications: ruleDraft.applications.length > 0 ? ruleDraft.applications : ['any'], fileTypes: ruleDraft.fileTypes.length > 0 ? ruleDraft.fileTypes : ['any'] }
    if (editor.rules.some((item, idx) => idx !== ruleIndex && item.name.toLowerCase() === next.name.toLowerCase())) { setRuleError(isEnglish ? 'A rule with this name already exists.' : '已存在同名规则。'); return }
    updateEditor({ rules: ruleIndex === null ? [...editor.rules, next] : editor.rules.map((item, idx) => idx === ruleIndex ? next : item) })
    setRuleDraft(null); setRuleIndex(null); setRuleError('')
  }
  const deleteRule = (index: number): void => { if (!editor) return; updateEditor({ rules: editor.rules.filter((_, idx) => idx !== index) }) }
  const cloneRule = (index: number): void => {
    if (!editor) return
    const original = editor.rules[index]
    const name = uniqueCopyName(original.name || 'rule', editor.rules.map((item) => item.name), 31)
    setRuleDraft({ ...original, name, entry: original.entry ? cloneElement(original.entry) : null })
    setRuleIndex(null); setRuleError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a data filtering profile name.' : '请输入数据过滤配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 64 letters, numbers, dots, underscores or hyphens.' : '名称最多 64 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A data filtering profile with this name already exists.' : '已存在同名数据过滤配置文件。'); return }
    for (const [index, rule] of editor.rules.entries()) {
      if (!validThreshold(rule.alertThreshold) || !validThreshold(rule.blockThreshold)) { setFormError(isEnglish ? `Rule ${index + 1}: thresholds must be 0–65535.` : `规则 ${index + 1}：阈值必须为 0–65535。`); return }
    }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: profilesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${profilesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Data filtering profile “${name}” created (not yet committed).` : `已创建数据过滤配置文件“${name}”（尚未提交）。`) : (isEnglish ? `Data filtering profile “${name}” saved (not yet committed).` : `已保存数据过滤配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const names = [...new Set(selectedRows.map((row) => row.profileName))]
    const ok = await confirm({
      title: isEnglish ? 'Delete Data Filtering Profile' : '删除数据过滤配置文件',
      message: names.length === 1 ? (isEnglish ? `Delete data filtering profile “${names[0]}”?` : `确定删除数据过滤配置文件“${names[0]}”吗？`) : (isEnglish ? `Delete ${names.length} selected data filtering profiles?` : `确定删除选中的 ${names.length} 个数据过滤配置文件吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const name of names) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${profilesBase}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${names.length} data filtering profile(s) deleted (not yet committed).` : `已删除 ${names.length} 个数据过滤配置文件（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Data Capture', 'Data Pattern', 'Applications', 'File Types', 'Direction', 'Alert Threshold', 'Block Threshold', 'Log Severity']
    const lines = rows.map((row) => [row.profileName, row.location, row.dataCapture ? 'yes' : 'no', row.dataObject, row.applications.join('; '), row.fileTypes.join('; '), row.direction, row.alertThreshold, row.blockThreshold, row.logSeverity].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'data-filtering-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 135, render: (row: DfRow) => <button type="button" className="cwui-link" title={row.profileName} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.profileName}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 135, render: (row: DfRow) => row.location },
    { key: 'dataCapture', label: isEnglish ? 'DATA CAPTURE' : '数据捕获', width: 135, render: (row: DfRow) => row.dataCapture ? 'yes' : 'no' },
    { key: 'dataObject', label: isEnglish ? 'DATA PATTERN' : '数据模式', width: 135, render: (row: DfRow) => row.dataObject },
    { key: 'applications', label: isEnglish ? 'APPLICATIONS' : '应用程序', width: 135, render: (row: DfRow) => row.applications.join(', ') },
    { key: 'fileTypes', label: isEnglish ? 'FILE TYPES' : '文件类型', width: 135, render: (row: DfRow) => row.fileTypes.join(', ') },
    { key: 'direction', label: isEnglish ? 'DIRECTION' : '方向', width: 82, render: (row: DfRow) => row.direction },
    { key: 'alertThreshold', label: isEnglish ? 'ALERT THRESHOLD' : '告警阈值', width: 135, render: (row: DfRow) => row.alertThreshold },
    { key: 'blockThreshold', label: isEnglish ? 'BLOCK THRESHOLD' : '阻断阈值', width: 135, render: (row: DfRow) => row.blockThreshold },
    { key: 'logSeverity', label: isEnglish ? 'LOG SEVERITY' : '日志级别', width: 135, render: (row: DfRow) => row.logSeverity }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-datafiltering-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：数据过滤编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load data filtering profiles: ' : '数据过滤配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Data Filtering Profile' : '数据过滤配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={800}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-df-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={64} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-df-description" className="cwui-input" value={editor.description} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
            <CwFormRow label=""><label className="cwui-check"><input id="cw-df-data-capture" type="checkbox" checked={editor.dataCapture} onChange={(event) => updateEditor({ dataCapture: event.target.checked })} /><span>{isEnglish ? 'Data Capture' : '数据捕获'}</span></label></CwFormRow>
            <div className="cwui-form-row">
              <div className="cwui-form-label" />
              <div className="cwui-form-control">
                <table className="cwui-auth-grid cwui-lf-match-table">
                  <thead><tr><th>{isEnglish ? 'DATA PATTERN' : '数据模式'}</th><th>{isEnglish ? 'APPLICATIONS' : '应用程序'}</th><th>{isEnglish ? 'FILE TYPE' : '文件类型'}</th><th>{isEnglish ? 'DIRECTION' : '方向'}</th><th>{isEnglish ? 'ALERT THRESHOLD' : '告警阈值'}</th><th>{isEnglish ? 'BLOCK THRESHOLD' : '阻断阈值'}</th><th>{isEnglish ? 'LOG SEVERITY' : '日志级别'}</th><th /></tr></thead>
                  <tbody>
                    {editor.rules.length === 0 ? <tr><td colSpan={8} className="cwui-auth-empty" /></tr> : editor.rules.map((rule, index) => (
                      <tr key={index}>
                        <td><button type="button" className="cwui-link" onClick={() => openRule(index)}>{rule.dataObject}</button></td>
                        <td>{rule.applications.join(', ')}</td>
                        <td>{rule.fileTypes.join(', ')}</td>
                        <td>{rule.direction}</td>
                        <td>{rule.alertThreshold}</td>
                        <td>{rule.blockThreshold}</td>
                        <td>{rule.logSeverity}</td>
                        <td>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Edit' : '编辑'} onClick={() => openRule(index)}><Pencil size={12} /></button>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Clone' : '克隆'} onClick={() => cloneRule(index)}><Copy size={12} /></button>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Delete' : '删除'} onClick={() => deleteRule(index)}><CircleMinus size={12} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div><button id="cw-df-add-rule" type="button" className="cwui-btn" onClick={() => openRule(null)}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
                <div className="cwui-form-note">{isEnglish ? 'Alert/Block Threshold values: (0-65535)' : '告警/阻断阈值：0–65535'}</div>
              </div>
            </div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {ruleDraft ? (
        <CwDialog title={isEnglish ? 'Data Filtering Rule' : '数据过滤规则'} isEnglish={isEnglish} onCancel={() => { setRuleDraft(null); setRuleIndex(null); setRuleError('') }} onConfirm={saveRule} confirmDisabled={!ruleDraft.dataObject.trim()} width={620}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Data Pattern' : '数据模式'}>
              <select id="cw-df-rule-pattern" className="cwui-select" value={ruleDraft.dataObject} onChange={(event) => updateRule({ dataObject: event.target.value })}>
                <option value="" />
                {[...new Set([...(ruleDraft.dataObject ? [ruleDraft.dataObject] : []), ...dataPatterns])].map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            {dataPatterns.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No data patterns are configured. Create one under Objects > Custom Objects > Data Patterns first.' : '尚未配置数据模式，请先在 对象 > 自定义对象 > 数据模式 中创建。'}</div> : null}
            <CwFormRow label={isEnglish ? 'Applications' : '应用程序'}><CwTagInput value={ruleDraft.applications} onChange={(apps) => updateRule({ applications: apps })} suggestions={['any', ...applications]} isEnglish={isEnglish} inputId="cw-df-rule-apps-input" /></CwFormRow>
            <CwFormRow label={isEnglish ? 'File Type' : '文件类型'}><CwTagInput value={ruleDraft.fileTypes} onChange={(types) => updateRule({ fileTypes: types })} suggestions={['any', 'exe', 'dll', 'zip', 'pdf', 'encrypted-rar', 'encrypted-zip']} isEnglish={isEnglish} inputId="cw-df-rule-types-input" /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Direction' : '方向'}>
              <select id="cw-df-rule-direction" className="cwui-select" value={ruleDraft.direction} onChange={(event) => updateRule({ direction: event.target.value as Direction })}>
                {DIRECTIONS.map((direction) => <option key={direction} value={direction}>{direction}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Alert Threshold' : '告警阈值'}><input id="cw-df-rule-alert" className={`cwui-input ${!validThreshold(ruleDraft.alertThreshold) ? 'is-invalid' : ''}`} value={ruleDraft.alertThreshold} spellCheck={false} onChange={(event) => updateRule({ alertThreshold: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Block Threshold' : '阻断阈值'}><input id="cw-df-rule-block" className={`cwui-input ${!validThreshold(ruleDraft.blockThreshold) ? 'is-invalid' : ''}`} value={ruleDraft.blockThreshold} spellCheck={false} onChange={(event) => updateRule({ blockThreshold: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Log Severity' : '日志级别'}>
              <select id="cw-df-rule-severity" className="cwui-select" value={ruleDraft.logSeverity} onChange={(event) => updateRule({ logSeverity: event.target.value as Severity })}>
                {SEVERITIES.map((severity) => <option key={severity} value={severity}>{severity}</option>)}
              </select>
            </CwFormRow>
            {ruleError ? <div className="cwui-form-error">{ruleError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
