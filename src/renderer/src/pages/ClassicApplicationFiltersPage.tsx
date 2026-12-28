import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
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
import './ClassicApplications.css'

const DEVICE_NAME = 'localhost.localdomain'
const FILTER_CATEGORIES = ['business-systems', 'collaboration', 'general-internet', 'media', 'networking', 'saas', 'unknown']
const FILTER_SUBCATEGORIES = [
  'artificial-intelligence', 'audio-streaming', 'auth-service', 'collaboration-productivity', 'content-management',
  'customer-service', 'data-privacy', 'database', 'design', 'email', 'encrypted-tunnel', 'erp-crm', 'file-sharing', 'gaming',
  'general-business', 'hr', 'ics-protocols', 'infrastructure', 'instant-messaging', 'internet-conferencing', 'internet-utility',
  'ip-protocol', 'it-infrastructure', 'it-management', 'management', 'marketing', 'medical', 'office-programs', 'photo-video',
  'proxy', 'remote-access', 'routing', 'security', 'social-business', 'social-networking', 'software-development',
  'software-update', 'storage-backup', 'voip-video', 'web-posting'
]
const FILTER_TECHNOLOGIES = ['client-server', 'browser-based', 'peer-to-peer', 'network-protocol']
const FILTER_RISKS = ['1', '2', '3', '4', '5']
const FILTER_BOOL_FIELDS = [
  ['evasive', 'Evasive', '规避'],
  ['excessive-bandwidth-use', 'Excessive Bandwidth', '过度占用带宽'],
  ['used-by-malware', 'Used by Malware', '被恶意软件使用'],
  ['transfers-files', 'Transfers Files', '传输文件'],
  ['has-known-vulnerabilities', 'Has Known Vulnerabilities', '存在已知漏洞'],
  ['tunnels-other-apps', 'Tunnels Other Apps', '隧道传输其他应用'],
  ['prone-to-misuse', 'Prone to Misuse', '易被滥用'],
  ['pervasive', 'Pervasive', '普遍使用'],
  ['is-saas', 'Is SaaS', 'SaaS 应用']
] as const
type FilterBoolKey = (typeof FILTER_BOOL_FIELDS)[number][0]
interface FilterRow {
  name: string
  entry: XmlElement
  location: string
  categories: string[]
  subcategories: string[]
  technologies: string[]
  risks: string[]
  tags: string[]
  noTag: boolean
  characteristics: string[]
}
interface FilterEditor {
  isNew: boolean
  originalName: string
  name: string
  newAppId: boolean
  categories: string[]
  subcategories: string[]
  technologies: string[]
  risks: string[]
  tags: string[]
  noTag: boolean
  excludes: string[]
  saasCertifications: string[]
  saasRisks: string[]
  booleans: Record<FilterBoolKey, boolean>
  entry: XmlElement | null
}

function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() ?? ''
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  const node = childOf(parent, tag)
  return (node?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
}
function readBool(parent: XmlElement | null | undefined, tag: string): boolean {
  return textOf(parent, tag) === 'yes'
}
function writeMembers(parent: XmlElement, tag: string, values: string[]): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const unique = values.map((value) => value.trim()).filter(Boolean)
  if (unique.length === 0) return
  const node = emptyElement(tag)
  for (const value of unique) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}
function writeBool(parent: XmlElement, tag: string, value: boolean): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (value) {
    const node = emptyElement(tag)
    node.text = 'yes'
    parent.children.push(node)
  }
}
function readTagging(entry: XmlElement): { tags: string[]; noTag: boolean } {
  const tagging = childOf(entry, 'tagging')
  if (!tagging) return { tags: [], noTag: false }
  return { tags: readMembers(tagging, 'tag'), noTag: readBool(tagging, 'no-tag') }
}
function readCharacteristics(entry: XmlElement): string[] {
  return FILTER_BOOL_FIELDS.filter(([key]) => readBool(entry, key)).map(([, en]) => en)
}
function readFilterRow(entry: XmlElement, location: string): FilterRow {
  const tagging = readTagging(entry)
  return {
    name: entry.attributes.name ?? '', entry, location,
    categories: readMembers(entry, 'category'),
    subcategories: readMembers(entry, 'subcategory'),
    technologies: readMembers(entry, 'technology'),
    risks: readMembers(entry, 'risk'),
    tags: tagging.tags, noTag: tagging.noTag,
    characteristics: readCharacteristics(entry)
  }
}
function editorOf(entry: XmlElement, isNew: boolean): FilterEditor {
  const tagging = readTagging(entry)
  const booleans = {} as Record<FilterBoolKey, boolean>
  for (const [key] of FILTER_BOOL_FIELDS) booleans[key] = readBool(entry, key)
  return {
    isNew, originalName: entry.attributes.name ?? '', name: entry.attributes.name ?? '',
    newAppId: readBool(entry, 'new-appid'),
    categories: readMembers(entry, 'category'), subcategories: readMembers(entry, 'subcategory'),
    technologies: readMembers(entry, 'technology'), risks: readMembers(entry, 'risk'),
    tags: tagging.tags, noTag: tagging.noTag,
    excludes: readMembers(entry, 'exclude'),
    saasCertifications: readMembers(entry, 'saas-certifications'), saasRisks: readMembers(entry, 'saas-risk'),
    booleans, entry: cloneElement(entry)
  }
}
function emptyEditor(): FilterEditor {
  const booleans = {} as Record<FilterBoolKey, boolean>
  for (const [key] of FILTER_BOOL_FIELDS) booleans[key] = false
  return {
    isNew: true, originalName: '', name: '', newAppId: false,
    categories: [], subcategories: [], technologies: [], risks: [], tags: [], noTag: false,
    excludes: [], saasCertifications: [], saasRisks: [], booleans, entry: null
  }
}
function applyEditor(editor: FilterEditor): XmlElement {
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  writeMembers(entry, 'category', editor.categories)
  writeMembers(entry, 'subcategory', editor.subcategories)
  writeMembers(entry, 'technology', editor.technologies)
  writeMembers(entry, 'risk', editor.risks)
  writeMembers(entry, 'exclude', editor.excludes)
  writeMembers(entry, 'saas-certifications', editor.saasCertifications)
  writeMembers(entry, 'saas-risk', editor.saasRisks)
  for (const [key] of FILTER_BOOL_FIELDS) writeBool(entry, key, Boolean(editor.booleans[key]))
  writeBool(entry, 'new-appid', editor.newAppId)
  entry.children = entry.children.filter((child) => child.tag !== 'tagging')
  if (editor.noTag || editor.tags.length > 0) {
    const tagging = emptyElement('tagging')
    if (editor.noTag) {
      const noTag = emptyElement('no-tag')
      noTag.text = 'yes'
      tagging.children.push(noTag)
    } else {
      const tag = emptyElement('tag')
      for (const value of editor.tags) {
        const member = emptyElement('member')
        member.text = value
        tag.children.push(member)
      }
      tagging.children.push(tag)
    }
    entry.children.push(tagging)
  }
  return entry
}

export function ClassicApplicationFiltersPage(): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(() => [
    { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'application-filter' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/application-filter`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<FilterEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const response = await window.pa.executeRawApi({ action: 'get', xpath: baseXPath })
        if (cancelled) return
        if (!response.ok) {
          if (response.error.code === 'NOT_FOUND') setEntries([])
          else setError(response.error.message)
        } else {
          const node = parseConfigResponse(response.data.raw, steps)
          setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        }
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [baseXPath, reloadKey, steps])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return entries.map((entry) => readFilterRow(entry, vsysName))
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
      .filter((row) => !needle || [row.name, row.location, row.categories.join(' '), row.subcategories.join(' '), row.risks.join(' '), row.tags.join(' '), row.characteristics.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query, vsysName])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor(emptyEditor()); setDirty(false); setFormError('') }
  const openEdit = (row: FilterRow): void => { setEditor(editorOf(row.entry, false)); setDirty(false); setFormError('') }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    const next = editorOf(row.entry, true)
    next.name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    next.originalName = ''
    setEditor(next); setDirty(false); setFormError('')
  }
  const updateEditor = (patch: Partial<FilterEditor>): void => { setEditor((current) => current ? { ...current, ...patch } : current); setDirty(true); setFormError('') }
  const updateBool = (key: FilterBoolKey, value: boolean): void => { setEditor((current) => current ? { ...current, booleans: { ...current.booleans, [key]: value } } : current); setDirty(true) }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this application filter will be lost.' : '当前应用过滤器的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a filter name.' : '请输入过滤器名称。'); return }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A filter with this name already exists.' : '已存在同名应用过滤器。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyEditor(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? isEnglish ? `Application filter “${name}” created (not yet committed).` : `已创建应用过滤器“${name}”（尚未提交）。` : isEnglish ? `Application filter “${name}” saved (not yet committed).` : `已保存应用过滤器“${name}”（尚未提交）。`, 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({ title: isEnglish ? 'Delete Application Filter' : '删除应用程序过滤器', message: selectedRows.length === 1 ? isEnglish ? `Delete application filter “${selectedRows[0].name}”?` : `确定删除应用程序过滤器“${selectedRows[0].name}”吗？` : isEnglish ? `Delete ${selectedRows.length} selected application filters?` : `确定删除选中的 ${selectedRows.length} 个应用程序过滤器吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${selectedRows.length} application filter(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个应用过滤器（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Category', 'Subcategory', 'Risk', 'Tags', 'Characteristic']
    const lines = rows.map((row) => [row.name, row.location, row.categories.join('; '), row.subcategories.join('; '), row.risks.join('; '), row.noTag ? 'none' : row.tags.join('; '), row.characteristics.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'application-filters.csv'; anchor.click(); URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 190, render: (row: FilterRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 110, render: (row: FilterRow) => row.location },
    { key: 'category', label: isEnglish ? 'CATEGORY' : '类别', width: 150, render: (row: FilterRow) => row.categories.join(', ') || '—' },
    { key: 'subcategory', label: isEnglish ? 'SUBCATEGORY' : '子类别', width: 155, render: (row: FilterRow) => row.subcategories.join(', ') || '—' },
    { key: 'risk', label: isEnglish ? 'RISK' : '风险', width: 65, render: (row: FilterRow) => row.risks.join(', ') || '—' },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 130, render: (row: FilterRow) => row.noTag ? (isEnglish ? 'none' : '无') : row.tags.join(', ') || '—' },
    { key: 'characteristic', label: isEnglish ? 'CHARACTERISTIC' : '特性', width: 190, render: (row: FilterRow) => row.characteristics.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-application-filters-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：应用过滤器编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load application filters: ' : '应用程序过滤器读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Application Filter' : '应用程序过滤器'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={saving || !editor.name.trim()} width={800} className="cwui-application-filter-dialog">
          <div className="cwui-form cwui-application-form">
            <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'General' : '常规'}</legend>
              <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-appfilter-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Apply to New App-IDs Only' : '仅应用于新的 App-ID'}><label className="cwui-check"><input id="cw-appfilter-new-appid" type="checkbox" checked={editor.newAppId} onChange={(event) => updateEditor({ newAppId: event.target.checked })} /><span>{isEnglish ? 'Apply to New App-IDs Only' : '仅应用于新的 App-ID'}</span></label></CwFormRow>
            </fieldset>
            <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Filter Criteria' : '过滤条件'}</legend>
              <CwFormRow label={isEnglish ? 'Category' : '类别'}><CwTagInput value={editor.categories} onChange={(categories) => updateEditor({ categories })} suggestions={FILTER_CATEGORIES} isEnglish={isEnglish} inputId="cw-appfilter-categories" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Subcategory' : '子类别'}><CwTagInput value={editor.subcategories} onChange={(subcategories) => updateEditor({ subcategories })} suggestions={FILTER_SUBCATEGORIES} isEnglish={isEnglish} inputId="cw-appfilter-subcategories" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Technology' : '技术'}><CwTagInput value={editor.technologies} onChange={(technologies) => updateEditor({ technologies })} suggestions={FILTER_TECHNOLOGIES} isEnglish={isEnglish} inputId="cw-appfilter-technologies" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Risk' : '风险'}><CwTagInput value={editor.risks} onChange={(risks) => updateEditor({ risks })} suggestions={FILTER_RISKS} isEnglish={isEnglish} inputId="cw-appfilter-risks" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}><CwTagInput value={editor.tags} onChange={(tags) => updateEditor({ tags, noTag: false })} suggestions={[]} isEnglish={isEnglish} inputId="cw-appfilter-tags" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-appfilter-no-tag" type="checkbox" checked={editor.noTag} onChange={(event) => updateEditor({ noTag: event.target.checked, tags: event.target.checked ? [] : editor.tags })} /><span>{isEnglish ? 'No Tag' : '无标记'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Exclude Applications' : '排除的应用程序'}><CwTagInput value={editor.excludes} onChange={(excludes) => updateEditor({ excludes })} suggestions={[]} isEnglish={isEnglish} inputId="cw-appfilter-excludes" /></CwFormRow>
            </fieldset>
            <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Characteristics' : '特性'}</legend>
              <div className="cwui-app-check-grid">
                {FILTER_BOOL_FIELDS.map(([key, en, zh]) => <label key={key} className="cwui-check"><input id={`cw-appfilter-${key}`} type="checkbox" checked={editor.booleans[key]} onChange={(event) => updateBool(key, event.target.checked)} /><span>{isEnglish ? en : zh}</span></label>)}
              </div>
            </fieldset>
            <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'SaaS Criteria' : 'SaaS 条件'}</legend>
              <CwFormRow label={isEnglish ? 'SaaS Certifications' : 'SaaS 认证'}><CwTagInput value={editor.saasCertifications} onChange={(saasCertifications) => updateEditor({ saasCertifications })} suggestions={['soc1', 'soc2', 'iso27001', 'pci', 'hipaa', 'fedramp']} isEnglish={isEnglish} inputId="cw-appfilter-saas-certs" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'SaaS Risk' : 'SaaS 风险'}><CwTagInput value={editor.saasRisks} onChange={(saasRisks) => updateEditor({ saasRisks })} suggestions={['1', '2', '3', '4', '5']} isEnglish={isEnglish} inputId="cw-appfilter-saas-risks" /></CwFormRow>
            </fieldset>
            <div className="cwui-form-note">{isEnglish ? 'The device WebUI application-picker table is not embedded in this view; criteria, exclusions and all existing values are preserved.' : '此视图未内嵌 WebUI 的应用程序选择表；过滤条件、排除项和现有值均会保留。'}</div>
          </div>
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
