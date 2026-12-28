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
  CwSearchBar,
  CwTagInput
} from './classic/CwKit'
import './classic/cwui.css'
import './ClassicObjectsDetail.css'

const LOG_TYPES = ['traffic', 'threat', 'wildfire', 'url', 'data', 'gtp', 'sctp', 'tunnel', 'auth', 'decryption'] as const
type LogType = (typeof LOG_TYPES)[number]
type Match = {
  entry: XmlElement | null
  name: string
  logType: LogType
  filter: string
  panorama: boolean
  snmp: string[]
  email: string[]
  syslog: string[]
  http: string[]
  quarantine: boolean
  builtIn: string
}
type LfRow = Match & { profileName: string; description: string; location: string; key: string; index: number }
type LfEditor = { isNew: boolean; originalName: string; name: string; description: string; matches: Match[]; entry: XmlElement | null }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readMembers(parent: XmlElement | null | undefined, tag: string): string[] { return (childOf(parent, tag)?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean) }
function builtInSummary(entry: XmlElement): string {
  const names = (childOf(entry, 'actions')?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name).map((child) => child.attributes.name ?? '')
  return names.length > 0 ? names.join(', ') : readText(entry, 'action-desc')
}
function readMatch(entry: XmlElement): Match {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    logType: (readText(entry, 'log-type', 'traffic') as LogType) ?? 'traffic',
    filter: readText(entry, 'filter', 'All Logs'),
    panorama: readText(entry, 'send-to-panorama') === 'yes',
    snmp: readMembers(entry, 'send-snmptrap'),
    email: readMembers(entry, 'send-email'),
    syslog: readMembers(entry, 'send-syslog'),
    http: readMembers(entry, 'send-http'),
    quarantine: readText(entry, 'quarantine') === 'yes',
    builtIn: builtInSummary(entry)
  }
}
function emptyMatch(): Match {
  return { entry: null, name: '', logType: 'traffic', filter: 'All Logs', panorama: false, snmp: [], email: [], syslog: [], http: [], quarantine: false, builtIn: '' }
}
function toEditor(entry: XmlElement): LfEditor {
  const matches = (childOf(entry, 'match-list')?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map(readMatch)
  return { isNew: false, originalName: entry.attributes.name ?? '', name: entry.attributes.name ?? '', description: readText(entry, 'description'), matches, entry: cloneElement(entry) }
}
function forwardSummary(match: Pick<Match, 'panorama' | 'snmp' | 'email' | 'syslog' | 'http' | 'quarantine'>): string {
  const parts: string[] = []
  if (match.panorama) parts.push('Panorama')
  if (match.snmp.length) parts.push(`SNMP: ${match.snmp.join(', ')}`)
  if (match.email.length) parts.push(`Email: ${match.email.join(', ')}`)
  if (match.syslog.length) parts.push(`Syslog: ${match.syslog.join(', ')}`)
  if (match.http.length) parts.push(`HTTP: ${match.http.join(', ')}`)
  if (match.quarantine) parts.push('Quarantine')
  return parts.join('; ')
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
function applyMatch(match: Match): XmlElement {
  const entry = match.entry ? cloneElement(match.entry) : emptyElement('entry', { name: match.name.trim() })
  entry.attributes.name = match.name.trim()
  setLeaf(entry, 'log-type', match.logType)
  setLeaf(entry, 'filter', match.filter.trim())
  setBool(entry, 'send-to-panorama', match.panorama)
  setMembers(entry, 'send-snmptrap', match.snmp)
  setMembers(entry, 'send-email', match.email)
  setMembers(entry, 'send-syslog', match.syslog)
  setMembers(entry, 'send-http', match.http)
  setBool(entry, 'quarantine', match.quarantine)
  return entry
}
function applyProfile(editor: LfEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'description', editor.description.trim())
  entry.children = entry.children.filter((child) => child.tag !== 'match-list')
  if (editor.matches.length > 0) {
    const list = emptyElement('match-list')
    for (const match of editor.matches) list.children.push(applyMatch(match))
    entry.children.push(list)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,63}$/.test(value) }

export function ClassicLogForwardingPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<LfEditor | null>(null)
  const [matchDraft, setMatchDraft] = useState<Match | null>(null)
  const [matchIndex, setMatchIndex] = useState<number | null>(null)
  const [matchQuery, setMatchQuery] = useState('')
  const [matchSelection, setMatchSelection] = useState<number[]>([])
  const [matchError, setMatchError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const profilesBase = '/config/shared/log-settings/profiles'
  const steps: PathStep[] = useMemo(() => [{ key: 'shared' }, { key: 'log-settings' }, { key: 'profiles' }], [])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: profilesBase }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [profilesBase, reloadKey, steps])

  const rows = useMemo<LfRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: LfRow[] = []
    let index = 0
    for (const entry of [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))) {
      const profileName = entry.attributes.name ?? ''
      const description = readText(entry, 'description')
      const matches = (childOf(entry, 'match-list')?.children ?? []).filter((child) => child.tag === 'entry').map(readMatch)
      if (matches.length === 0) {
        out.push({ ...emptyMatch(), profileName, description, location: 'shared', key: `${profileName}:--`, index: ++index })
      } else {
        for (const match of matches) out.push({ ...match, profileName, description, location: 'shared', key: `${profileName}:${match.name}`, index: ++index })
      }
    }
    if (!needle) return out
    return out.filter((row) => [row.profileName, row.description, row.name, row.logType, row.filter, forwardSummary(row), row.builtIn].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', description: '', matches: [], entry: null }); setMatchQuery(''); setMatchSelection([]); setFormError(''); setDirty(false) }
  const openEdit = (row: LfRow): void => {
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    if (!entry) { setEditor({ isNew: false, originalName: row.profileName, name: row.profileName, description: row.description, matches: [], entry: null }); setMatchQuery(''); setMatchSelection([]); setFormError(''); setDirty(false); return }
    setEditor(toEditor(entry))
    setMatchQuery('')
    setMatchSelection([])
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    const entry = entries.find((item) => item.attributes.name === row.profileName)
    if (!entry) return
    setEditor({ ...toEditor(entry), isNew: true, originalName: '', name: uniqueCopyName(row.profileName, entries.map((item) => item.attributes.name ?? '').filter(Boolean), 63), entry: null })
    setMatchQuery('')
    setMatchSelection([])
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<LfEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this log forwarding profile will be lost on close.' : '当前日志转发配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const openMatch = (index: number | null): void => {
    if (!editor) return
    if (index === null) { setMatchDraft(emptyMatch()); setMatchIndex(null) }
    else { setMatchDraft({ ...editor.matches[index] }); setMatchIndex(index) }
    setMatchError('')
  }
  const updateMatch = (patch: Partial<Match>): void => { setMatchDraft((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setMatchError('') }
  const saveMatch = (): void => {
    if (!editor || !matchDraft) return
    const name = matchDraft.name.trim()
    if (!name) { setMatchError(isEnglish ? 'Enter a match name.' : '请输入匹配名称。'); return }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) { setMatchError(isEnglish ? 'Match name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '匹配名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.matches.some((item, idx) => idx !== matchIndex && item.name.toLowerCase() === name.toLowerCase())) { setMatchError(isEnglish ? 'A match with this name already exists.' : '已存在同名匹配。'); return }
    if (!matchDraft.filter.trim()) { setMatchError(isEnglish ? 'Filter is required (use All Logs for no filter).' : '过滤器必填（不过滤请输入 All Logs）。'); return }
    const next = { ...matchDraft, name, filter: matchDraft.filter.trim() }
    updateEditor({ matches: matchIndex === null ? [...editor.matches, next] : editor.matches.map((item, idx) => idx === matchIndex ? next : item) })
    setMatchDraft(null)
    setMatchIndex(null)
  }
  const cloneMatch = (index: number): void => {
    if (!editor) return
    const original = editor.matches[index]
    const name = uniqueCopyName(original.name, editor.matches.map((item) => item.name), 63)
    setMatchDraft({ ...original, name, entry: original.entry ? cloneElement(original.entry) : null })
    setMatchIndex(null)
    setMatchError('')
  }
  const visibleMatches = useMemo(() => {
    if (!editor) return []
    const needle = matchQuery.trim().toLowerCase()
    return editor.matches
      .map((match, index) => ({ match, index }))
      .filter(({ match }) => !needle || [match.name, match.logType, match.filter, forwardSummary(match), match.builtIn].join(' ').toLowerCase().includes(needle))
  }, [editor, matchQuery])
  const deleteSelectedMatches = (): void => {
    if (!editor || matchSelection.length === 0) return
    const drop = new Set(matchSelection)
    updateEditor({ matches: editor.matches.filter((_, index) => !drop.has(index)) })
    setMatchSelection([])
  }
  const cloneSelectedMatch = (): void => {
    if (matchSelection.length !== 1) return
    cloneMatch(matchSelection[0])
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a log forwarding profile name.' : '请输入日志转发配置文件名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A log forwarding profile with this name already exists.' : '已存在同名日志转发配置文件。'); return }
    if (editor.matches.length === 0) { setFormError(isEnglish ? 'Add at least one match entry.' : '请至少添加一个匹配条目。'); return }
    if (editor.matches.some((match) => !match.name.trim() || !validName(match.name.trim()))) { setFormError(isEnglish ? 'Every match needs a valid name.' : '每个匹配都需要有效名称。'); return }
    if (new Set(editor.matches.map((match) => match.name.trim().toLowerCase())).size !== editor.matches.length) { setFormError(isEnglish ? 'Match names must be unique.' : '匹配名称必须唯一。'); return }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: profilesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${profilesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Log forwarding profile “${name}” created (not yet committed).` : `已创建日志转发配置文件“${name}”（尚未提交）。`) : (isEnglish ? `Log forwarding profile “${name}” saved (not yet committed).` : `已保存日志转发配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null)
      setDirty(false)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const names = [...new Set(selectedRows.map((row) => row.profileName))]
    const ok = await confirm({
      title: isEnglish ? 'Delete Log Forwarding Profile' : '删除日志转发配置文件',
      message: names.length === 1 ? (isEnglish ? `Delete log forwarding profile “${names[0]}”?` : `确定删除日志转发配置文件“${names[0]}”吗？`) : (isEnglish ? `Delete ${names.length} selected log forwarding profiles?` : `确定删除选中的 ${names.length} 个日志转发配置文件吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const name of names) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${profilesBase}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${names.length} log forwarding profile(s) deleted (not yet committed).` : `已删除 ${names.length} 个日志转发配置文件（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Description', 'Log Type', 'Filter', 'Panorama', 'SNMP', 'Email', 'Syslog', 'HTTP', 'Quarantine', 'Built-in Actions']
    const lines = rows.map((row) => [row.profileName, row.location, row.description, row.logType, row.filter, row.panorama ? 'yes' : '', row.snmp.join('; '), row.email.join('; '), row.syslog.join('; '), row.http.join('; '), row.quarantine ? 'yes' : '', row.builtIn].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'log-forwarding-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 150, render: (row: LfRow) => <button type="button" className="cwui-link" title={row.profileName} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.profileName}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 110, render: (row: LfRow) => row.location },
    { key: 'description', label: isEnglish ? 'DESCRIPTION' : '描述', width: 140, render: (row: LfRow) => row.description || '—' },
    { key: 'logType', label: isEnglish ? 'LOG TYPE' : '日志类型', width: 100, render: (row: LfRow) => row.name ? row.logType : '—' },
    { key: 'filter', label: isEnglish ? 'FILTER' : '过滤器', width: 150, render: (row: LfRow) => row.name ? row.filter : '—' },
    { key: 'panorama', label: 'PANORAMA', width: 100, render: (row: LfRow) => row.panorama ? 'yes' : '—' },
    { key: 'snmp', label: 'SNMP', width: 130, render: (row: LfRow) => row.snmp.join(', ') || '—' },
    { key: 'email', label: 'EMAIL', width: 130, render: (row: LfRow) => row.email.join(', ') || '—' },
    { key: 'syslog', label: 'SYSLOG', width: 130, render: (row: LfRow) => row.syslog.join(', ') || '—' },
    { key: 'http', label: 'HTTP', width: 130, render: (row: LfRow) => row.http.join(', ') || '—' },
    { key: 'quarantine', label: 'QUARANTINE', width: 110, render: (row: LfRow) => row.quarantine ? 'yes' : '—' },
    { key: 'builtIn', label: isEnglish ? 'BUILT-IN ACTIONS' : '内置动作', width: 180, render: (row: LfRow) => row.builtIn || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-logforward-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：日志转发编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load log forwarding profiles: ' : '日志转发配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Log Forwarding Profile' : '日志转发配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={800}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-lf-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-lf-description" className="cwui-input" value={editor.description} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
            <CwSearchBar value={matchQuery} onChange={setMatchQuery} count={visibleMatches.length} isEnglish={isEnglish} />
            <div className="cwui-form-row">
              <div className="cwui-form-label" />
              <div className="cwui-form-control">
                <table className="cwui-auth-grid cwui-lf-match-table">
                  <thead>
                    <tr>
                      <th className="cwui-check-head">
                        <input
                          type="checkbox"
                          className="cwui-row-check"
                          aria-label={isEnglish ? 'Select all matches' : '全选匹配'}
                          checked={visibleMatches.length > 0 && visibleMatches.every(({ index }) => matchSelection.includes(index))}
                          onChange={(event) => setMatchSelection((current) => event.target.checked ? [...new Set([...current, ...visibleMatches.map(({ index }) => index)])] : current.filter((item) => !visibleMatches.some(({ index }) => index === item)))}
                        />
                      </th>
                      <th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'LOG TYPE' : '日志类型'}</th><th>{isEnglish ? 'FILTER' : '过滤器'}</th><th>{isEnglish ? 'FORWARD METHOD' : '转发方式'}</th><th>{isEnglish ? 'BUILT-IN ACTIONS' : '内置动作'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleMatches.length === 0 ? <tr><td colSpan={6} className="cwui-auth-empty" /></tr> : visibleMatches.map(({ match, index }) => (
                      <tr key={index}>
                        <td className="cwui-check-cell">
                          <input
                            type="checkbox"
                            className="cwui-row-check"
                            aria-label={isEnglish ? `Select ${match.name || 'match'}` : `选择 ${match.name || '匹配'}`}
                            checked={matchSelection.includes(index)}
                            onChange={(event) => setMatchSelection((current) => event.target.checked ? [...new Set([...current, index])] : current.filter((item) => item !== index))}
                          />
                        </td>
                        <td><button type="button" className="cwui-link" onClick={() => openMatch(index)}>{match.name || '(unset)'}</button></td>
                        <td>{match.logType}</td>
                        <td>{match.filter}</td>
                        <td title={forwardSummary(match)}>{forwardSummary(match) || '—'}</td>
                        <td>{match.builtIn || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="cwui-lf-match-toolbar">
                  <button id="cw-lf-add-match" type="button" className="cwui-btn" onClick={() => openMatch(null)}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  <button type="button" className="cwui-btn" onClick={deleteSelectedMatches} disabled={matchSelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                  <button type="button" className="cwui-btn" onClick={cloneSelectedMatch} disabled={matchSelection.length !== 1}><Copy size={12} />{isEnglish ? 'Clone' : '克隆'}</button>
                </div>
              </div>
            </div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {matchDraft ? (
        <CwDialog title={isEnglish ? 'Log Forwarding Match' : '日志转发匹配'} isEnglish={isEnglish} onCancel={() => { setMatchDraft(null); setMatchIndex(null); setMatchError('') }} onConfirm={saveMatch} confirmDisabled={!matchDraft.name.trim() || !matchDraft.filter.trim()} width={620}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-lf-match-name" className="cwui-input" value={matchDraft.name} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateMatch({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Log Type' : '日志类型'}>
              <select id="cw-lf-match-logtype" className="cwui-select" value={matchDraft.logType} onChange={(event) => updateMatch({ logType: event.target.value as LogType })}>
                {LOG_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Filter' : '过滤器'}><input id="cw-lf-match-filter" className="cwui-input" value={matchDraft.filter} placeholder="All Logs" spellCheck={false} onChange={(event) => updateMatch({ filter: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Forward Method' : '转发方式'}>
              <div className="cwui-check-column">
                <label className="cwui-check"><input id="cw-lf-match-panorama" type="checkbox" checked={matchDraft.panorama} onChange={(event) => updateMatch({ panorama: event.target.checked })} /><span>Panorama</span></label>
                <label className="cwui-check"><input id="cw-lf-match-quarantine" type="checkbox" checked={matchDraft.quarantine} onChange={(event) => updateMatch({ quarantine: event.target.checked })} /><span>Quarantine</span></label>
              </div>
            </CwFormRow>
            <CwFormRow label="SNMP"><CwTagInput value={matchDraft.snmp} onChange={(snmp) => updateMatch({ snmp })} isEnglish={isEnglish} inputId="cw-lf-match-snmp-input" /></CwFormRow>
            <CwFormRow label="Email"><CwTagInput value={matchDraft.email} onChange={(email) => updateMatch({ email })} isEnglish={isEnglish} inputId="cw-lf-match-email-input" /></CwFormRow>
            <CwFormRow label="Syslog"><CwTagInput value={matchDraft.syslog} onChange={(syslog) => updateMatch({ syslog })} isEnglish={isEnglish} inputId="cw-lf-match-syslog-input" /></CwFormRow>
            <CwFormRow label="HTTP"><CwTagInput value={matchDraft.http} onChange={(http) => updateMatch({ http })} isEnglish={isEnglish} inputId="cw-lf-match-http-input" /></CwFormRow>
            {matchDraft.builtIn ? <div className="cwui-form-note">{isEnglish ? `Built-in actions: ${matchDraft.builtIn}` : `内置动作：${matchDraft.builtIn}`}</div> : null}
            {matchError ? <div className="cwui-form-error">{matchError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
