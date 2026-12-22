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
const TYPES = ['URL List', 'Category Match'] as const
type UrlCategoryType = (typeof TYPES)[number]
type UrlCatRow = { entry: XmlElement; key: string; name: string; location: string; description: string; type: string; sites: string[] }
type UrlCatEditor = { isNew: boolean; originalName: string; name: string; description: string; type: UrlCategoryType; sites: string[]; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readSites(entry: XmlElement): string[] { return (childOf(entry, 'list')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean) }
function readRow(entry: XmlElement, vsysName: string): UrlCatRow {
  return { entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', location: vsysName, description: readText(entry, 'description'), type: readText(entry, 'type', 'URL List'), sites: readSites(entry) }
}
function toEditor(row: UrlCatRow): UrlCatEditor {
  return { isNew: false, originalName: row.name, name: row.name, description: row.description, type: (row.type === 'Category Match' ? 'Category Match' : 'URL List'), sites: [...row.sites], entry: cloneElement(row.entry) }
}
function applyCat(editor: UrlCatEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['description', 'type', 'list'].includes(child.tag))
  if (editor.description.trim()) { const description = emptyElement('description'); description.text = editor.description.trim(); entry.children.push(description) }
  const type = emptyElement('type'); type.text = editor.type; entry.children.push(type)
  if (editor.sites.length > 0) {
    const list = emptyElement('list')
    for (const site of editor.sites) { const member = emptyElement('member'); member.text = site; list.children.push(member) }
    entry.children.push(list)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z._-][ 0-9A-Za-z._-]{0,30}$/.test(value) }
function parseSites(text: string): string[] { return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) }

export function ClassicUrlCategoryPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<UrlCatEditor | null>(null)
  const [sitesText, setSitesText] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/custom-url-category`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'custom-url-category' }],
    [vsysName]
  )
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

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].map((entry) => readRow(entry, vsysName)).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.description, row.type, row.sites.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query, vsysName])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', description: '', type: 'URL List', sites: [], entry: null }); setSitesText(''); setFormError(''); setDirty(false) }
  const openEdit = (row: UrlCatRow): void => { setEditor(toEditor(row)); setSitesText(row.sites.join('\n')); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 31), entry: null })
    setSitesText(row.sites.join('\n')); setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<UrlCatEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this URL category will be lost on close.' : '当前 URL 类别的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a URL category name.' : '请输入 URL 类别名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name must start with a letter, dot, underscore or hyphen and may contain up to 31 letters, numbers, spaces, dots, underscores or hyphens.' : '名称必须以字母、点、下划线或短横线开头，最多 31 个字符，仅支持字母、数字、空格、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A URL category with this name already exists.' : '已存在同名 URL 类别。'); return }
    const sites = parseSites(sitesText)
    if (sites.some((site) => site.length > 255)) { setFormError(isEnglish ? 'Each site entry can be up to 255 characters.' : '每个站点条目最多 255 个字符。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyCat({ ...editor, sites })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: base, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `URL category “${name}” created (not yet committed).` : `已创建 URL 类别“${name}”（尚未提交）。`) : (isEnglish ? `URL category “${name}” saved (not yet committed).` : `已保存 URL 类别“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete URL Category' : '删除 URL 类别', message: selectedRows.length === 1 ? (isEnglish ? `Delete URL category “${selectedRows[0].name}”?` : `确定删除 URL 类别“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected URL categories?` : `确定删除选中的 ${selectedRows.length} 个 URL 类别吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'URL categories may be referenced by URL filtering profiles and security policies.'] : ['删除会写入候选配置，提交后生效。', 'URL 类别可能被 URL 过滤配置文件和安全策略引用。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${base}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} URL category(ies) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个 URL 类别（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Type', 'Description', 'Sites']
    const lines = rows.map((row) => [row.name, row.location, row.type, row.description, row.sites.join('\n')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'url-categories.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 220, render: (row: UrlCatRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 160, render: (row: UrlCatRow) => row.location },
    { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 200, render: (row: UrlCatRow) => row.type },
    { key: 'match', label: isEnglish ? 'MATCH' : '匹配', width: 500, render: (row: UrlCatRow) => row.sites.length === 0 ? '—' : `${row.sites.slice(0, 2).join(', ')}${row.sites.length > 2 ? ` (+${row.sites.length - 2})` : ''}` }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-urlcat-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：URL 类别编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load URL categories: ' : 'URL 类别读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Custom URL Category' : '自定义 URL 类别'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={550}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-urlcat-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-urlcat-description" className="cwui-input" value={editor.description} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Type' : '类型'}>
              <select id="cw-urlcat-type" className="cwui-select" value={editor.type} onChange={(event) => updateEditor({ type: event.target.value as UrlCategoryType })}>
                {TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Matches any of the following URLs, domains or host names' : '匹配以下任意 URL、域或主机名'}>
              <textarea id="cw-urlcat-sites" className="cwui-input cwui-textarea cwui-urlcat-textarea" value={sitesText} spellCheck={false} placeholder={'www.example.com\n*.example.org/\nwww.example.net/'} onChange={(event) => { setSitesText(event.target.value); setDirty(true); setFormError('') }} />
              <div className="cwui-form-note">{isEnglish ? 'Enter one entry per row. Use a trailing slash (/) for an exact domain match, for example xyz.com/ matches only xyz.com and its subdirectories. Wildcards such as www.*.com are allowed.' : '每行一个条目。域名精确匹配请在末尾加斜杠（/），例如 xyz.com/ 只匹配 xyz.com 及其子目录；支持 www.*.com 通配符。'}</div>
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
