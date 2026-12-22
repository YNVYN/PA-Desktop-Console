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
type Analysis = 'public-cloud' | 'private-cloud'
const ANALYSES: Analysis[] = ['public-cloud', 'private-cloud']
type WfRule = { entry: XmlElement | null; name: string; applications: string[]; fileTypes: string[]; direction: Direction; analysis: Analysis }
type WfRow = WfRule & { profileName: string; description: string; location: string; key: string }
type WfEditor = { isNew: boolean; originalName: string; name: string; description: string; cloudInline: boolean; rules: WfRule[]; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readMembers(parent: XmlElement | null | undefined, tag: string, fallback: string[]): string[] {
  const node = childOf(parent, tag)
  if (!node) return [...fallback]
  const values = node.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}
function readRule(entry: XmlElement): WfRule {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    applications: readMembers(entry, 'application', ['any']),
    fileTypes: readMembers(entry, 'file-type', ['any']),
    direction: (readText(entry, 'direction', 'both') as Direction) ?? 'both',
    analysis: (readText(entry, 'analysis', 'public-cloud') as Analysis) ?? 'public-cloud'
  }
}
function emptyRule(): WfRule { return { entry: null, name: '', applications: ['any'], fileTypes: ['any'], direction: 'both', analysis: 'public-cloud' } }
function toEditor(entry: XmlElement): WfEditor {
  const rules = (childOf(entry, 'rules')?.children ?? []).filter((child) => child.tag === 'entry').map(readRule)
  return { isNew: false, originalName: entry.attributes.name ?? '', name: entry.attributes.name ?? '', description: readText(entry, 'description'), cloudInline: readText(entry, 'cloud-inline-analysis') === 'yes', rules, entry: cloneElement(entry) }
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
function applyRule(rule: WfRule): XmlElement {
  const entry = rule.entry ? cloneElement(rule.entry) : emptyElement('entry', { name: rule.name.trim() })
  entry.attributes.name = rule.name.trim()
  setMembers(entry, 'application', rule.applications.length > 0 ? rule.applications : ['any'])
  setMembers(entry, 'file-type', rule.fileTypes.length > 0 ? rule.fileTypes : ['any'])
  setLeaf(entry, 'direction', rule.direction)
  setLeaf(entry, 'analysis', rule.analysis)
  return entry
}
function applyProfile(editor: WfEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'description', editor.description.trim())
  setBool(entry, 'cloud-inline-analysis', editor.cloudInline)
  entry.children = entry.children.filter((child) => child.tag !== 'rules')
  if (editor.rules.length > 0) {
    const rules = emptyElement('rules')
    for (const rule of editor.rules) rules.children.push(applyRule(rule))
    entry.children.push(rules)
  }
  return entry
}
function validProfileName(value: string): boolean { return /^[A-Za-z0-9._-]{1,47}$/.test(value) }
function validRuleName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }

export function ClassicWildfireAnalysisPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<WfEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<'rules' | 'inline'>('rules')
  const [ruleDraft, setRuleDraft] = useState<WfRule | null>(null)
  const [ruleIndex, setRuleIndex] = useState<number | null>(null)
  const [ruleError, setRuleError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [applications, setApplications] = useState<string[]>([])

  const profilesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/wildfire-analysis`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'wildfire-analysis' }],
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
        const [result, appsResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: profilesBase })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/application` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const appsNode = parseConfigResponse(appsResult.raw, [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'application' }])
        setApplications((appsNode?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [profilesBase, reloadKey, steps, vsysName])

  const rows = useMemo<WfRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: WfRow[] = []
    for (const entry of [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))) {
      const profileName = entry.attributes.name ?? ''
      const description = readText(entry, 'description')
      const rules = (childOf(entry, 'rules')?.children ?? []).filter((child) => child.tag === 'entry').map(readRule)
      if (rules.length === 0) out.push({ ...emptyRule(), entry: null, profileName, description, location: vsysName, key: `${profileName}:--` })
      else for (const rule of rules) out.push({ ...rule, profileName, description, location: vsysName, key: `${profileName}:${rule.name}` })
    }
    if (!needle) return out
    return out.filter((row) => [row.profileName, row.description, row.name, row.applications.join(' '), row.fileTypes.join(' '), row.direction, row.analysis].join(' ').toLowerCase().includes(needle))
  }, [entries, query, vsysName])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', description: '', cloudInline: false, rules: [], entry: null }); setDialogTab('rules'); setFormError(''); setDirty(false) }
  const openEdit = (row: WfRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    setEditor(entry ? toEditor(entry) : { isNew: false, originalName: row.profileName, name: row.profileName, description: row.description, cloudInline: false, rules: [], entry: null })
    setDialogTab('rules'); setFormError(''); setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const entry = entries.find((item) => item.attributes.name === selectedRows[0].profileName)
    if (!entry) return
    setEditor({ ...toEditor(entry), isNew: true, originalName: '', name: uniqueCopyName(selectedRows[0].profileName, entries.map((item) => item.attributes.name ?? '').filter(Boolean), 47), entry: null })
    setDialogTab('rules'); setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<WfEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this WildFire analysis profile will be lost on close.' : '当前 WildFire 分析配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const openRule = (index: number | null): void => {
    if (!editor) return
    if (index === null) setRuleDraft(emptyRule())
    else setRuleDraft({ ...editor.rules[index] })
    setRuleIndex(index); setRuleError('')
  }
  const updateRule = (patch: Partial<WfRule>): void => { setRuleDraft((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setRuleError('') }
  const saveRule = (): void => {
    if (!editor || !ruleDraft) return
    const name = ruleDraft.name.trim()
    if (!name) { setRuleError(isEnglish ? 'Enter a rule name.' : '请输入规则名称。'); return }
    if (!validRuleName(name)) { setRuleError(isEnglish ? 'Rule name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '规则名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.rules.some((item, idx) => idx !== ruleIndex && item.name.toLowerCase() === name.toLowerCase())) { setRuleError(isEnglish ? 'A rule with this name already exists.' : '已存在同名规则。'); return }
    const next = { ...ruleDraft, name, applications: ruleDraft.applications.length > 0 ? ruleDraft.applications : ['any'], fileTypes: ruleDraft.fileTypes.length > 0 ? ruleDraft.fileTypes : ['any'] }
    updateEditor({ rules: ruleIndex === null ? [...editor.rules, next] : editor.rules.map((item, idx) => idx === ruleIndex ? next : item) })
    setRuleDraft(null); setRuleIndex(null); setRuleError('')
  }
  const deleteRule = (index: number): void => { if (!editor) return; updateEditor({ rules: editor.rules.filter((_, idx) => idx !== index) }) }
  const cloneRule = (index: number): void => {
    if (!editor) return
    const original = editor.rules[index]
    const name = uniqueCopyName(original.name, editor.rules.map((item) => item.name), 31)
    setRuleDraft({ ...original, name, entry: original.entry ? cloneElement(original.entry) : null })
    setRuleIndex(null); setRuleError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a WildFire analysis profile name.' : '请输入 WildFire 分析配置文件名称。'); return }
    if (!validProfileName(name)) { setFormError(isEnglish ? 'Name may contain up to 47 letters, numbers, dots, underscores or hyphens.' : '名称最多 47 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A WildFire analysis profile with this name already exists.' : '已存在同名 WildFire 分析配置文件。'); return }
    if (editor.rules.some((rule) => !rule.name.trim())) { setFormError(isEnglish ? 'Every rule needs a name.' : '每个规则都需要名称。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: profilesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${profilesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `WildFire analysis profile “${name}” created (not yet committed).` : `已创建 WildFire 分析配置文件“${name}”（尚未提交）。`) : (isEnglish ? `WildFire analysis profile “${name}” saved (not yet committed).` : `已保存 WildFire 分析配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const names = [...new Set(selectedRows.map((row) => row.profileName))]
    const ok = await confirm({
      title: isEnglish ? 'Delete WildFire Analysis Profile' : '删除 WildFire 分析配置文件',
      message: names.length === 1 ? (isEnglish ? `Delete WildFire analysis profile “${names[0]}”?` : `确定删除 WildFire 分析配置文件“${names[0]}”吗？`) : (isEnglish ? `Delete ${names.length} selected WildFire analysis profiles?` : `确定删除选中的 ${names.length} 个 WildFire 分析配置文件吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const name of names) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${profilesBase}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${names.length} WildFire analysis profile(s) deleted (not yet committed).` : `已删除 ${names.length} 个 WildFire 分析配置文件（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Rule Name', 'Applications', 'File Types', 'Direction', 'Analysis']
    const lines = rows.map((row) => [row.profileName, row.location, row.name, row.applications.join('; '), row.fileTypes.join('; '), row.direction, row.analysis].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'wildfire-analysis-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 212, render: (row: WfRow) => <button type="button" className="cwui-link" title={row.profileName} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.profileName}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 212, render: (row: WfRow) => row.location },
    { key: 'ruleName', label: isEnglish ? 'RULE NAME' : '规则名称', width: 212, render: (row: WfRow) => row.name || '—' },
    { key: 'applications', label: isEnglish ? 'APPLICATIONS' : '应用程序', width: 212, render: (row: WfRow) => row.applications.join(', ') || '—' },
    { key: 'fileTypes', label: isEnglish ? 'FILE TYPES' : '文件类型', width: 212, render: (row: WfRow) => row.fileTypes.join(', ') || '—' },
    { key: 'direction', label: isEnglish ? 'DIRECTION' : '方向', width: 82, render: (row: WfRow) => row.direction },
    { key: 'analysis', label: isEnglish ? 'ANALYSIS' : '分析', width: 87, render: (row: WfRow) => row.analysis }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const tabs = [
    { key: 'rules' as const, label: isEnglish ? 'Rules' : '规则' },
    { key: 'inline' as const, label: isEnglish ? 'Inline Cloud Analysis' : '内联云分析' }
  ]

  return (
    <div className="cwui-page cwui-wildfire-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：WildFire 分析编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load WildFire analysis profiles: ' : 'WildFire 分析配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'WildFire Analysis Profile' : 'WildFire 分析配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={700}>
          <div className="cwui-dialog-tabs" role="tablist">
            {tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}
          </div>
          {dialogTab === 'rules' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-wf-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={47} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-wf-description" className="cwui-input" value={editor.description} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
              <div className="cwui-form-row">
                <div className="cwui-form-label" />
                <div className="cwui-form-control">
                  <table className="cwui-auth-grid cwui-lf-match-table">
                    <thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'APPLICATIONS' : '应用程序'}</th><th>{isEnglish ? 'FILE TYPES' : '文件类型'}</th><th>{isEnglish ? 'DIRECTION' : '方向'}</th><th>{isEnglish ? 'ANALYSIS' : '分析'}</th><th /></tr></thead>
                    <tbody>
                      {editor.rules.length === 0 ? <tr><td colSpan={6} className="cwui-auth-empty" /></tr> : editor.rules.map((rule, index) => (
                        <tr key={index}>
                          <td><button type="button" className="cwui-link" onClick={() => openRule(index)}>{rule.name || '(unset)'}</button></td>
                          <td>{rule.applications.join(', ')}</td>
                          <td>{rule.fileTypes.join(', ')}</td>
                          <td>{rule.direction}</td>
                          <td>{rule.analysis}</td>
                          <td>
                            <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Edit' : '编辑'} onClick={() => openRule(index)}><Pencil size={12} /></button>
                            <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Clone' : '克隆'} onClick={() => cloneRule(index)}><Copy size={12} /></button>
                            <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Delete' : '删除'} onClick={() => deleteRule(index)}><CircleMinus size={12} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div><button id="cw-wf-add-rule" type="button" className="cwui-btn" onClick={() => openRule(null)}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
                </div>
              </div>
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          ) : (
            <div className="cwui-form">
              <CwFormRow label=""><label className="cwui-check"><input id="cw-wf-cloud-inline" type="checkbox" checked={editor.cloudInline} onChange={(event) => updateEditor({ cloudInline: event.target.checked })} /><span>{isEnglish ? 'Enable cloud inline analysis' : '启用云内联分析'}</span></label></CwFormRow>
              <div className="cwui-form-note">{isEnglish ? 'Cloud inline analysis lets WildFire inspect supported files inline. A WildFire license is required for this feature to function.' : '云内联分析允许 WildFire 内联检查受支持的文件；此功能需要 WildFire 许可证。'}</div>
            </div>
          )}
          {dialogTab === 'inline' && formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
      {ruleDraft ? (
        <CwDialog title={isEnglish ? 'WildFire Analysis Rule' : 'WildFire 分析规则'} isEnglish={isEnglish} onCancel={() => { setRuleDraft(null); setRuleIndex(null); setRuleError('') }} onConfirm={saveRule} confirmDisabled={!ruleDraft.name.trim()} width={620}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-wf-rule-name" className="cwui-input" value={ruleDraft.name} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateRule({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Applications' : '应用程序'}><CwTagInput value={ruleDraft.applications} onChange={(apps) => updateRule({ applications: apps })} suggestions={['any', ...applications]} isEnglish={isEnglish} inputId="cw-wf-rule-apps-input" /></CwFormRow>
            <CwFormRow label={isEnglish ? 'File Types' : '文件类型'}><CwTagInput value={ruleDraft.fileTypes} onChange={(types) => updateRule({ fileTypes: types })} suggestions={['any', 'exe', 'dll', 'zip', 'pdf', 'encrypted-rar', 'encrypted-zip']} isEnglish={isEnglish} inputId="cw-wf-rule-types-input" /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Direction' : '方向'}>
              <select id="cw-wf-rule-direction" className="cwui-select" value={ruleDraft.direction} onChange={(event) => updateRule({ direction: event.target.value as Direction })}>
                {DIRECTIONS.map((direction) => <option key={direction} value={direction}>{direction}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Analysis' : '分析'}>
              <select id="cw-wf-rule-analysis" className="cwui-select" value={ruleDraft.analysis} onChange={(event) => updateRule({ analysis: event.target.value as Analysis })}>
                {ANALYSES.map((analysis) => <option key={analysis} value={analysis}>{analysis}</option>)}
              </select>
            </CwFormRow>
            {ruleError ? <div className="cwui-form-error">{ruleError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
