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
const FILE_PROPERTIES: Record<string, Array<{ name: string; label: string }>> = {
  "docx": [{ name: "panav-rsp-office-dlp-author", label: "Author" }, { name: "panav-rsp-office-dlp-category", label: "Category" }, { name: "panav-rsp-office-dlp-description", label: "Description/Comments" }, { name: "panav-rsp-office-dlp-keywords", label: "Keywords/Tags" }, { name: "panav-rsp-office-dlp-subject", label: "Subject" }, { name: "panav-rsp-office-dlp-title", label: "Title" }, { name: "panav-rsp-office-dlp-titus-sensitivity", label: "Sensitivity" }, { name: "panav-rsp-office-dlp-titus-classification", label: "Classification" }, { name: "panav-rsp-office-dlp-titus-guid", label: "TITUS GUID" }, { name: "panav-rsp-office-dlp-msip-label", label: "Microsoft MIP Label" }],
  "pptx": [{ name: "panav-rsp-office-dlp-author", label: "Author" }, { name: "panav-rsp-office-dlp-category", label: "Category" }, { name: "panav-rsp-office-dlp-description", label: "Description/Comments" }, { name: "panav-rsp-office-dlp-keywords", label: "Keywords/Tags" }, { name: "panav-rsp-office-dlp-subject", label: "Subject" }, { name: "panav-rsp-office-dlp-title", label: "Title" }, { name: "panav-rsp-office-dlp-titus-sensitivity", label: "Sensitivity" }, { name: "panav-rsp-office-dlp-titus-classification", label: "Classification" }, { name: "panav-rsp-office-dlp-titus-guid", label: "TITUS GUID" }, { name: "panav-rsp-office-dlp-msip-label", label: "Microsoft MIP Label" }],
  "xlsx": [{ name: "panav-rsp-office-dlp-author", label: "Author" }, { name: "panav-rsp-office-dlp-category", label: "Category" }, { name: "panav-rsp-office-dlp-description", label: "Description/Comments" }, { name: "panav-rsp-office-dlp-keywords", label: "Keywords/Tags" }, { name: "panav-rsp-office-dlp-subject", label: "Subject" }, { name: "panav-rsp-office-dlp-title", label: "Title" }, { name: "panav-rsp-office-dlp-titus-sensitivity", label: "Sensitivity" }, { name: "panav-rsp-office-dlp-titus-classification", label: "Classification" }, { name: "panav-rsp-office-dlp-titus-guid", label: "TITUS GUID" }, { name: "panav-rsp-office-dlp-msip-label", label: "Microsoft MIP Label" }],
  "rtf": [{ name: "panav-rsp-rtf-dlp-author", label: "Author" }, { name: "panav-rsp-rtf-dlp-category", label: "Category" }, { name: "panav-rsp-rtf-dlp-description", label: "Description/Comments" }, { name: "panav-rsp-rtf-dlp-keywords", label: "Keywords/Tags" }, { name: "panav-rsp-rtf-dlp-subject", label: "Subject" }, { name: "panav-rsp-rtf-dlp-title", label: "Title" }, { name: "panav-rsp-rtf-dlp-company", label: "Company/Organization" }, { name: "panav-rsp-rtf-dlp-copyright", label: "Copyright" }, { name: "panav-rsp-rtf-dlp-manager", label: "Manager" }],
  "pdf": [{ name: "panav-rsp-pdf-dlp-title", label: "Title" }, { name: "panav-rsp-pdf-dlp-author", label: "Author" }, { name: "panav-rsp-pdf-dlp-subject", label: "Subject" }, { name: "panav-rsp-pdf-dlp-comments", label: "Comments" }, { name: "panav-rsp-pdf-dlp-keywords", label: "Keywords" }, { name: "panav-rsp-pdf-dlp-titus-corp-sensitivity", label: "Sensitivity" }, { name: "panav-rsp-pdf-dlp-titus-corp-classification", label: "Classification" }, { name: "panav-rsp-pdf-dlp-titus-GUID", label: "TITUS GUID" }],
  "aip-encrypted-pptx": [{ name: "panav-rsp-office-dlp-msip-label", label: "Microsoft MIP Label" }],
  "aip-encrypted-xlsx": [{ name: "panav-rsp-office-dlp-msip-label", label: "Microsoft MIP Label" }],
  "aip-encrypted-docx": [{ name: "panav-rsp-office-dlp-msip-label", label: "Microsoft MIP Label" }],
}
const FILE_TYPES = Object.keys(FILE_PROPERTIES)
type PatternType = 'file-properties' | 'regex'
type DpPattern = { entry: XmlElement | null; name: string; fileType: string; fileTypes: string; fileProperty: string; propertyValue: string; regex: string }
type DpProfile = { entry: XmlElement; key: string; name: string; description: string; patternType: PatternType; patterns: DpPattern[] }
type DpRow = { entry: XmlElement; key: string; profileName: string; location: string; typeLabel: string; patternName: string; defaultFileType: string; pattern: string }
type DpEditor = { isNew: boolean; originalName: string; name: string; description: string; patternType: PatternType; patterns: DpPattern[]; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function emptyPattern(fileType = ''): DpPattern { return { entry: null, name: '', fileType, fileTypes: '', fileProperty: fileType ? propsFor(fileType)[0]?.name ?? '' : '', propertyValue: '', regex: '' } }
function typeLabel(type: PatternType): string { return type === 'regex' ? 'Regular Expression' : 'File Properties' }
function propsFor(fileType: string): Array<{ name: string; label: string }> { return FILE_PROPERTIES[fileType] ?? [] }
function propertyLabel(fileType: string, name: string): string { return propsFor(fileType).find((item) => item.name === name)?.label ?? name }
function readFileTypes(parent: XmlElement): string { return (childOf(parent, 'file-type')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() || '').filter(Boolean).join(', ') }
function readPattern(entry: XmlElement, type: PatternType): DpPattern {
  if (type === 'regex') return { entry: cloneElement(entry), name: entry.attributes.name ?? '', fileType: '', fileTypes: readFileTypes(entry), fileProperty: '', propertyValue: '', regex: readText(entry, 'regex') }
  return { entry: cloneElement(entry), name: entry.attributes.name ?? '', fileType: readText(entry, 'file-type'), fileTypes: '', fileProperty: readText(entry, 'file-property'), propertyValue: readText(entry, 'property-value'), regex: '' }
}
function readProfile(entry: XmlElement): DpProfile | null {
  const patternType = childOf(entry, 'pattern-type')
  if (childOf(patternType, 'predefined')) return null
  const isRegex = Boolean(childOf(patternType, 'regex'))
  const type: PatternType = isRegex ? 'regex' : 'file-properties'
  const branch = childOf(patternType, type)
  const patterns = (childOf(branch, 'pattern')?.children ?? []).filter((child) => child.tag === 'entry').map((child) => readPattern(child, type))
  return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', description: readText(entry, 'description'), patternType: type, patterns }
}
function toEditor(profile: DpProfile): DpEditor { return { isNew: false, originalName: profile.name, name: profile.name, description: profile.description, patternType: profile.patternType, patterns: profile.patterns, entry: cloneElement(profile.entry) } }
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; entry.children.push(node)
}
function applyProfile(editor: DpEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['description', 'pattern-type'].includes(child.tag))
  setLeaf(entry, 'description', editor.description.trim())
  const patternType = emptyElement('pattern-type')
  const branch = emptyElement(editor.patternType)
  if (editor.patterns.length > 0) {
    const pattern = emptyElement('pattern')
    for (const item of editor.patterns) {
      const patternEntry = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() })
      patternEntry.attributes.name = item.name.trim()
      patternEntry.children = patternEntry.children.filter((child) => editor.patternType === 'regex' ? !['file-type', 'regex'].includes(child.tag) : !['file-type', 'file-property', 'property-value'].includes(child.tag))
      if (editor.patternType === 'regex') {
        const fileType = emptyElement('file-type')
        for (const value of item.fileTypes.split(/[,\s]+/).map((part) => part.trim()).filter(Boolean)) { const member = emptyElement('member'); member.text = value; fileType.children.push(member) }
        patternEntry.children.push(fileType)
        setLeaf(patternEntry, 'regex', item.regex.trim())
      } else {
        setLeaf(patternEntry, 'file-type', item.fileType.trim())
        setLeaf(patternEntry, 'file-property', item.fileProperty.trim())
        setLeaf(patternEntry, 'property-value', item.propertyValue.trim())
      }
      pattern.children.push(patternEntry)
    }
    branch.children.push(pattern)
  }
  patternType.children.push(branch)
  entry.children.push(patternType)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,31}$/.test(value) }

export function ClassicDataPatternsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [profiles, setProfiles] = useState<DpProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<DpEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/data-objects`
  const steps: PathStep[] = useMemo(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'data-objects' }], [vsysName])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: base }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setProfiles((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map(readProfile).filter((profile): profile is DpProfile => Boolean(profile)))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setProfiles([])
        else { setError(messageOf(loadError)); setProfiles([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [base, reloadKey, steps])

  const rows = useMemo<DpRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: DpRow[] = []
    for (const profile of [...profiles].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))) {
      const label = typeLabel(profile.patternType)
      if (profile.patterns.length === 0) out.push({ entry: profile.entry, key: `${profile.name}:--`, profileName: profile.name, location: vsysName, typeLabel: label, patternName: '', defaultFileType: '', pattern: '' })
      else for (const pattern of profile.patterns) {
        const defaultFileType = profile.patternType === 'regex' ? pattern.fileTypes : pattern.fileType
        const summary = profile.patternType === 'regex' ? pattern.regex : `${propertyLabel(pattern.fileType, pattern.fileProperty)}=${pattern.propertyValue}`
        out.push({ entry: profile.entry, key: `${profile.name}:${pattern.name || 'x'}`, profileName: profile.name, location: vsysName, typeLabel: label, patternName: pattern.name, defaultFileType, pattern: summary })
      }
    }
    if (!needle) return out
    return out.filter((row) => [row.profileName, row.typeLabel, row.patternName, row.defaultFileType, row.pattern].join(' ').toLowerCase().includes(needle))
  }, [profiles, query, vsysName])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const selectedProfileNames = useMemo(() => [...new Set(selectedRows.map((row) => row.profileName))], [selectedRows])
  const selectedProfile = useMemo(() => selectedProfileNames.length === 1 ? profiles.find((profile) => profile.name === selectedProfileNames[0]) ?? null : null, [profiles, selectedProfileNames])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', description: '', patternType: 'file-properties', patterns: [], entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: DpRow): void => {
    const profile = profiles.find((item) => item.name === row.profileName)
    if (!profile) return
    setEditor(toEditor(profile)); setFormError(''); setDirty(false)
  }
  const cloneSelected = (): void => {
    if (!selectedProfile) return
    setEditor({ ...toEditor(selectedProfile), isNew: true, originalName: '', name: uniqueCopyName(selectedProfile.name, profiles.map((item) => item.name), 31), patterns: selectedProfile.patterns.map((pattern) => ({ ...pattern, entry: null })), entry: null })
    setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<DpEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const changeType = (type: PatternType): void => { if (!editor) return; updateEditor({ patternType: type, patterns: [] }) }
  const updatePattern = (index: number, patch: Partial<DpPattern>): void => { if (!editor) return; updateEditor({ patterns: editor.patterns.map((item, idx) => idx === index ? { ...item, ...patch } : item) }) }
  const addPattern = (): void => { if (!editor) return; updateEditor({ patterns: [...editor.patterns, emptyPattern(editor.patternType === 'file-properties' ? FILE_TYPES[0] : '')] }) }
  const removePattern = (index: number): void => { if (!editor) return; updateEditor({ patterns: editor.patterns.filter((_, idx) => idx !== index) }) }
  const clonePattern = (index: number): void => {
    if (!editor) return
    const original = editor.patterns[index]
    const name = uniqueCopyName(original.name, editor.patterns.map((item) => item.name), 31)
    updateEditor({ patterns: [...editor.patterns, { ...original, name, entry: null }] })
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this data pattern profile will be lost on close.' : '当前数据模式配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a data pattern profile name.' : '请输入数据模式配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && profiles.some((profile) => profile.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A data pattern profile with this name already exists.' : '已存在同名数据模式配置文件。'); return }
    if (editor.description.length > 255) { setFormError(isEnglish ? 'Description must be 255 characters or fewer.' : 'Description 长度不能超过 255 个字符。'); return }
    if (editor.patterns.length === 0) { setFormError(isEnglish ? 'Add at least one pattern.' : '请至少添加一个模式。'); return }
    for (const [index, pattern] of editor.patterns.entries()) {
      if (!pattern.name.trim() || !validName(pattern.name.trim())) { setFormError(isEnglish ? `Pattern row ${index + 1}: name is required (up to 31 safe characters).` : `第 ${index + 1} 个模式：名称必填（最多 31 个安全字符）。`); return }
      if (editor.patternType === 'regex') {
        if (!pattern.fileTypes.trim()) { setFormError(isEnglish ? `Pattern row ${index + 1}: file type is required.` : `第 ${index + 1} 个模式：文件类型必填。`); return }
        if (!pattern.regex.trim() || pattern.regex.length > 1024) { setFormError(isEnglish ? `Pattern row ${index + 1}: regex is required and must be at most 1024 characters.` : `第 ${index + 1} 个模式：正则必填，且不超过 1024 个字符。`); return }
      } else {
        if (!pattern.fileType.trim()) { setFormError(isEnglish ? `Pattern row ${index + 1}: file type is required.` : `第 ${index + 1} 个模式：文件类型必填。`); return }
        if (!pattern.fileProperty.trim() || pattern.fileProperty.length > 127) { setFormError(isEnglish ? `Pattern row ${index + 1}: file property is required and must be at most 127 characters.` : `第 ${index + 1} 个模式：文件属性必填，且不超过 127 个字符。`); return }
        if (!pattern.propertyValue.trim() || pattern.propertyValue.length > 256) { setFormError(isEnglish ? `Pattern row ${index + 1}: property value is required and must be at most 256 characters.` : `第 ${index + 1} 个模式：属性值必填，且不超过 256 个字符。`); return }
      }
    }
    if (new Set(editor.patterns.map((pattern) => pattern.name.trim().toLowerCase())).size !== editor.patterns.length) { setFormError(isEnglish ? 'Pattern names must be unique.' : '模式名称必须唯一。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Data pattern profile “${name}” created (not yet committed).` : `已创建数据模式配置文件“${name}”（尚未提交）。`) : (isEnglish ? `Data pattern profile “${name}” saved (not yet committed).` : `已保存数据模式配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedProfileNames.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete Data Patterns' : '删除数据模式', message: selectedProfileNames.length === 1 ? (isEnglish ? `Delete data pattern profile “${selectedProfileNames[0]}”?` : `确定删除数据模式配置文件“${selectedProfileNames[0]}”吗？`) : (isEnglish ? `Delete ${selectedProfileNames.length} selected data pattern profiles?` : `确定删除选中的 ${selectedProfileNames.length} 个数据模式配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Data filtering profiles may reference these data patterns.'] : ['删除会写入候选配置，提交后生效。', '数据过滤配置文件可能引用这些数据模式。'], danger: true })
    if (!ok) return
    try { for (const name of selectedProfileNames) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedProfileNames.length} data pattern profile(s) deleted (not yet committed).` : `已删除 ${selectedProfileNames.length} 个数据模式配置文件（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Profile', 'Location', 'Type', 'Pattern Name', 'Default File Type', 'Pattern']
    const lines = rows.map((row) => [row.profileName, row.location, row.typeLabel, row.patternName, row.defaultFileType, row.pattern].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'data-patterns.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'profileName', label: 'NAME', width: 180, render: (row: DpRow) => <button type="button" className="cwui-link" title={row.profileName} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.profileName}</button> },
    { key: 'location', label: 'LOCATION', width: 100, render: (row: DpRow) => row.location },
    { key: 'type', label: 'TYPE', width: 150, render: (row: DpRow) => row.typeLabel },
    { key: 'patternName', label: 'NAME', width: 160, render: (row: DpRow) => row.patternName || '—' },
    { key: 'defaultFileType', label: 'DEFAULT FILE TYPE', width: 180, render: (row: DpRow) => row.defaultFileType || '—' },
    { key: 'pattern', label: 'PATTERN', width: 260, render: (row: DpRow) => row.pattern || '—' }
  ]
  const groups = [
    { label: 'Profile', columns: columns.slice(0, 3) },
    { label: 'Pattern', columns: columns.slice(3) }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || !selectedProfile },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-datapatterns-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：数据模式编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load data patterns: ' : '数据模式读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Data Patterns' : '数据模式'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={750}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-dp-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-dp-description" className="cwui-input" value={editor.description} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Pattern Type' : '模式类型'}><select id="cw-dp-type" className="cwui-select" value={editor.patternType} onChange={(event) => changeType(event.target.value as PatternType)}><option value="file-properties">File Properties</option><option value="regex">Regular Expression</option></select></CwFormRow>
            <div className="cwui-form-row"><div className="cwui-form-label" /><div className="cwui-form-control">
              <table className="cwui-auth-grid cwui-lf-match-table">
                <thead><tr>{editor.patternType === 'file-properties' ? <><th>NAME</th><th>FILE TYPE</th><th>FILE PROPERTY</th><th>PROPERTY VALUE</th></> : <><th>NAME</th><th>FILE TYPE</th><th>REGEX</th></>}<th /></tr></thead>
                <tbody>
                  {editor.patterns.length === 0 ? <tr><td colSpan={editor.patternType === 'file-properties' ? 5 : 4} className="cwui-auth-empty" /></tr> : editor.patterns.map((pattern, index) => (
                    <tr key={index}>
                      <td><input id={`cw-dp-pattern-name-${index}`} className="cwui-input" value={pattern.name} maxLength={31} spellCheck={false} onChange={(event) => updatePattern(index, { name: event.target.value })} /></td>
                      {editor.patternType === 'file-properties' ? (
                        <>
                          <td><select id={`cw-dp-pattern-filetype-${index}`} className="cwui-select" value={pattern.fileType} onChange={(event) => { const fileType = event.target.value; updatePattern(index, { fileType, fileProperty: propsFor(fileType)[0]?.name ?? '' }) }}>{FILE_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}</select></td>
                          <td><select id={`cw-dp-pattern-fileproperty-${index}`} className="cwui-select" value={pattern.fileProperty} onChange={(event) => updatePattern(index, { fileProperty: event.target.value })}>{propsFor(pattern.fileType).map((item) => <option key={item.name} value={item.name}>{item.label}</option>)}</select></td>
                          <td><input id={`cw-dp-pattern-propertyvalue-${index}`} className="cwui-input" value={pattern.propertyValue} maxLength={256} spellCheck={false} onChange={(event) => updatePattern(index, { propertyValue: event.target.value })} /></td>
                        </>
                      ) : (
                        <>
                          <td><input id={`cw-dp-pattern-filetypes-${index}`} className="cwui-input" value={pattern.fileTypes} placeholder="pdf, doc" maxLength={255} spellCheck={false} onChange={(event) => updatePattern(index, { fileTypes: event.target.value })} /></td>
                          <td><input id={`cw-dp-pattern-regex-${index}`} className="cwui-input" value={pattern.regex} maxLength={1024} spellCheck={false} onChange={(event) => updatePattern(index, { regex: event.target.value })} /></td>
                        </>
                      )}
                      <td>
                        <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Clone' : '克隆'} onClick={() => clonePattern(index)}><Copy size={12} /></button>
                        <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => removePattern(index)}><CircleMinus size={12} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div><button id="cw-dp-add-pattern" type="button" className="cwui-btn" onClick={addPattern}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
            </div></div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
