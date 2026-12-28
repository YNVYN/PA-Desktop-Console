import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, FileDown } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkProfiles.css'

const DEVICE_NAME = 'localhost.localdomain'
const BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/qos/profile`
const PRIORITIES = ['real-time', 'high', 'medium', 'low']
const PRIORITY_LABELS: Record<string, string> = { 'real-time': '实时', high: '高', medium: '中', low: '低' }
const DEFAULT_CLASS_PRIORITIES = ['real-time', 'high', 'high', 'medium', 'medium', 'low', 'low', 'low']

type QosClassState = {
  key: string
  name: string
  priority: string
  egressMax: string
  egressGuaranteed: string
  entry: XmlElement | null
}
type QosEditor = {
  isNew: boolean
  originalName: string
  name: string
  bandwidthType: 'mbps' | 'percentage'
  aggregateMax: string
  aggregateGuaranteed: string
  classes: QosClassState[]
  entry: XmlElement | null
}
type QosRow = { key: string; name: string; bandwidthType: 'mbps' | 'percentage'; aggregateMax: string; aggregateGuaranteed: string; classes: QosClassState[]; entry: XmlElement }

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function setLeaf(parent: XmlElement, tag: string, value: string): void { parent.children = parent.children.filter((child) => child.tag !== tag); if (value.trim()) { const node = emptyElement(tag); node.text = value.trim(); parent.children.push(node) } }
function readClassEntries(container: XmlElement | null): XmlElement[] {
  const classNode = childOf(container, 'class')
  return (classNode?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
}
function readClasses(entry: XmlElement, type: 'mbps' | 'percentage'): QosClassState[] {
  const typeNode = childOf(childOf(entry, 'class-bandwidth-type'), type)
  return readClassEntries(typeNode).map((item) => {
    const bandwidth = childOf(item, 'class-bandwidth')
    return {
      key: item.attributes.name ?? '',
      name: item.attributes.name ?? '',
      priority: readText(item, 'priority', 'medium'),
      egressMax: readText(bandwidth, 'egress-max'),
      egressGuaranteed: readText(bandwidth, 'egress-guaranteed'),
      entry: cloneElement(item)
    }
  })
}
function readRow(entry: XmlElement): QosRow {
  const bandwidth = childOf(entry, 'aggregate-bandwidth')
  const typeNode = childOf(entry, 'class-bandwidth-type')
  const type: 'mbps' | 'percentage' = childOf(typeNode, 'percentage') && !childOf(typeNode, 'mbps') ? 'percentage' : 'mbps'
  return {
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    bandwidthType: type,
    aggregateMax: readText(bandwidth, 'egress-max'),
    aggregateGuaranteed: readText(bandwidth, 'egress-guaranteed'),
    classes: readClasses(entry, type),
    entry
  }
}
function defaultClasses(): QosClassState[] {
  return DEFAULT_CLASS_PRIORITIES.map((priority, index) => ({ key: `class${index + 1}`, name: `class${index + 1}`, priority, egressMax: '', egressGuaranteed: '', entry: null }))
}
function toEditor(row: QosRow): QosEditor {
  return { isNew: false, originalName: row.name, name: row.name, bandwidthType: row.bandwidthType, aggregateMax: row.aggregateMax, aggregateGuaranteed: row.aggregateGuaranteed, classes: row.classes.map((item) => ({ ...item, entry: item.entry ? cloneElement(item.entry) : null })), entry: cloneElement(row.entry) }
}
function validName(value: string): boolean { return /^[A-Za-z0-9][A-Za-z0-9._-]{0,30}$/.test(value) }
function validBandwidth(value: string, optional = true): boolean {
  if (!value.trim()) return optional
  const num = Number(value)
  return Number.isFinite(num) && num >= 0 && num <= 16000
}
function applyEditor(editor: QosEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['aggregate-bandwidth', 'class-bandwidth-type'].includes(child.tag))
  if (editor.aggregateMax.trim() || editor.aggregateGuaranteed.trim()) {
    const aggregate = emptyElement('aggregate-bandwidth')
    setLeaf(aggregate, 'egress-max', editor.aggregateMax)
    setLeaf(aggregate, 'egress-guaranteed', editor.aggregateGuaranteed)
    entry.children.push(aggregate)
  }
  if (editor.classes.length > 0) {
    const type = emptyElement('class-bandwidth-type')
    const container = emptyElement(editor.bandwidthType)
    const list = emptyElement('class')
    editor.classes.forEach((item, index) => {
      const name = item.name.trim() || `class${index + 1}`
      const classEntry = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name })
      classEntry.attributes.name = name
      classEntry.children = classEntry.children.filter((child) => !['priority', 'class-bandwidth'].includes(child.tag))
      setLeaf(classEntry, 'priority', item.priority)
      if (item.egressMax.trim() || item.egressGuaranteed.trim()) {
        const bandwidth = emptyElement('class-bandwidth')
        setLeaf(bandwidth, 'egress-max', item.egressMax)
        setLeaf(bandwidth, 'egress-guaranteed', item.egressGuaranteed)
        classEntry.children.push(bandwidth)
      }
      list.children.push(classEntry)
    })
    container.children.push(list)
    type.children.push(container)
    entry.children.push(type)
  }
  return entry
}

export function ClassicQosProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<QosRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [editor, setEditor] = useState<QosEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const steps: PathStep[] = useMemo(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'qos' }, { key: 'profile' }], [])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE }))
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
  }, [reloadKey, steps])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    return needle ? sorted.filter((row) => [row.name, row.aggregateMax, row.aggregateGuaranteed, row.classes.map((item) => `${item.name} ${item.priority}`).join(' ')].join(' ').toLowerCase().includes(needle)) : sorted
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selected.includes(row.key)), [rows, selected])
  const updateEditor = (patch: Partial<QosEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', bandwidthType: 'mbps', aggregateMax: '', aggregateGuaranteed: '', classes: defaultClasses(), entry: null }); setDirty(false); setFormError('') }
  const openEdit = (row: QosRow): void => { setEditor(toEditor(row)); setDirty(false); setFormError('') }
  const updateClass = (index: number, patch: Partial<QosClassState>): void => { if (!editor) return; updateEditor({ classes: editor.classes.map((item, idx) => idx === index ? { ...item, ...patch } : item) }) }
  const addClass = (): void => { if (!editor || editor.classes.length >= 8) return; const next = editor.classes.length + 1; updateEditor({ classes: [...editor.classes, { key: `class${next}`, name: `class${next}`, priority: 'medium', egressMax: '', egressGuaranteed: '', entry: null }] }) }
  const closeEditor = async (): Promise<void> => {
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard changes?' : '放弃修改？', message: isEnglish ? 'The QoS Profile has unsaved changes.' : 'QoS 配置文件有未保存的修改。', confirmLabel: isEnglish ? 'Discard' : '放弃', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!validName(name)) { setFormError(isEnglish ? 'Profile name must start with a letter/digit and use 1-31 letters, digits, dots, underscores or hyphens.' : '配置文件名称需以字母/数字开头，长度 1-31，只能包含字母、数字、点、下划线和连字符。'); return }
    if (editor.isNew && entries.some((row) => row.name === name)) { setFormError(isEnglish ? 'A QoS profile with this name already exists.' : '已存在同名 QoS 配置文件。'); return }
    if (!validBandwidth(editor.aggregateMax)) { setFormError(isEnglish ? 'Egress Max must be 0-16000 Mbps.' : '最大出口速率必须为 0-16000 Mbps。'); return }
    if (!validBandwidth(editor.aggregateGuaranteed)) { setFormError(isEnglish ? 'Egress Guaranteed must be 0-16000 Mbps.' : '保证出口速率必须为 0-16000 Mbps。'); return }
    if (editor.classes.length > 8) { setFormError(isEnglish ? 'A QoS profile supports at most 8 classes.' : 'QoS 配置文件最多支持 8 个类别。'); return }
    for (const item of editor.classes) {
      if (!item.name.trim()) { setFormError(isEnglish ? 'Each class needs a name.' : '每个类别都需要名称。'); return }
      if (!PRIORITIES.includes(item.priority)) { setFormError(isEnglish ? 'Select a valid class priority.' : '请选择有效的类别优先级。'); return }
      if (!validBandwidth(item.egressMax)) { setFormError(isEnglish ? `Class ${item.name} Egress Max must be 0-16000 Mbps.` : `类别 ${item.name} 的最大出口速率必须为 0-16000 Mbps。`); return }
      if (!validBandwidth(item.egressGuaranteed)) { setFormError(isEnglish ? `Class ${item.name} Egress Guaranteed must be 0-16000 Mbps.` : `类别 ${item.name} 的保证出口速率必须为 0-16000 Mbps。`); return }
    }
    setSaving(true); setFormError('')
    try {
      const entry = applyEditor(editor)
      if (editor.isNew) await unwrap(window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(entry) }))
      else await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, "&apos;")}']`, element: serializeElement(entry) }))
      notify(isEnglish ? `QoS Profile "${name}" saved to candidate configuration.` : `QoS 配置文件“${name}”已保存到候选配置。`, 'success')
      setEditor(null); setDirty(false); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (selectedRows.length === 0 || offline) return
    const ok = await confirm({ title: isEnglish ? 'Delete QoS Profile' : '删除 QoS 配置文件', message: selectedRows.length === 1 ? (isEnglish ? `Delete QoS profile "${selectedRows[0].name}"?` : `确定删除 QoS 配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected QoS profiles?` : `确定删除选中的 ${selectedRows.length} 个 QoS 配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    setSaving(true)
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${row.name.replace(/'/g, "&apos;")}']` }))
      notify(isEnglish ? `${selectedRows.length} QoS profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个 QoS 配置文件（尚未提交）。`, 'success')
      setSelected([]); reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') } finally { setSaving(false) }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Guaranteed Egress', 'Maximum Egress', 'Priority']
    const lines = rows.map((row) => [row.name, row.aggregateGuaranteed, row.aggregateMax, row.classes.map((item) => `${item.name}:${item.priority}`).join(' ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'qos-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 230, render: (row: QosRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'guaranteed', label: isEnglish ? 'GUARANTEED EGRESS' : '保证出口', width: 190, render: (row: QosRow) => row.aggregateGuaranteed || '—' },
    { key: 'maximum', label: isEnglish ? 'MAXIMUM EGRESS' : '最大出口', width: 190, render: (row: QosRow) => row.aggregateMax || '—' },
    { key: 'priority', label: isEnglish ? 'PRIORITY' : '优先级', multiline: true, render: (row: QosRow) => row.classes.length > 0 ? <div className="cwui-qos-priority-list">{row.classes.map((item) => <div key={item.name}>{item.name}: {isEnglish ? item.priority : (PRIORITY_LABELS[item.priority] ?? item.priority)}</div>)}</div> : '—' }
  ]

  return (
    <div className="cwui-page cwui-qos-profile-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：配置编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load QoS profiles: ' : 'QoS 配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selected} onSelectKeys={setSelected} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline || loading },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedRows.length === 0 },
        { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
      ]} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'QoS Profile' : 'QoS 配置文件'}
          isEnglish={isEnglish}
          onCancel={() => void closeEditor()}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          confirmLabel={isEnglish ? 'OK' : '确定'}
          cancelLabel={isEnglish ? 'Cancel' : '取消'}
          width={860}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Profile Name' : '配置文件名称'}>
              <input id="cw-qosprofile-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Egress Max' : '最大出口'}>
              <input id="cw-qosprofile-egress-max" className="cwui-input" value={editor.aggregateMax} inputMode="decimal" placeholder="0 - 16000" onChange={(event) => updateEditor({ aggregateMax: event.target.value.replace(/[^\d.]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Egress Guaranteed' : '保证出口'}>
              <input id="cw-qosprofile-egress-guaranteed" className="cwui-input" value={editor.aggregateGuaranteed} inputMode="decimal" placeholder="0 - 16000" onChange={(event) => updateEditor({ aggregateGuaranteed: event.target.value.replace(/[^\d.]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Classes' : '类别'}>
              <div className="cwui-qosprofile-classes">
                <div className="cwui-qosprofile-class-type">
                  <span>{isEnglish ? 'Class Bandwidth Type' : '类别带宽类型'}</span>
                  <select id="cw-qosprofile-bandwidth-type" className="cwui-select" value={editor.bandwidthType} onChange={(event) => updateEditor({ bandwidthType: event.target.value === 'percentage' ? 'percentage' : 'mbps' })}>
                    <option value="mbps">Mbps</option>
                    <option value="percentage">Percentage</option>
                  </select>
                </div>
                <div className="cwui-auth-grid-wrap">
                  <table className="cwui-auth-grid cwui-qosprofile-grid">
                    <thead><tr><th>{isEnglish ? 'CLASS' : '类别'}</th><th>{isEnglish ? 'PRIORITY' : '优先级'}</th><th>{isEnglish ? 'EGRESS MAX (MBPS)' : '最大出口 (MBPS)'}</th><th>{isEnglish ? 'EGRESS GUARANTEED (MBPS)' : '保证出口 (MBPS)'}</th><th /></tr></thead>
                    <tbody>
                      {editor.classes.length === 0 ? <tr><td colSpan={5} className="cwui-auth-empty" /></tr> : editor.classes.map((item, index) => (
                        <tr key={`${item.key}-${index}`}>
                          <td><input className="cwui-input" value={item.name} aria-label={isEnglish ? `Class name ${index + 1}` : `类别名称 ${index + 1}`} maxLength={31} spellCheck={false} onChange={(event) => updateClass(index, { name: event.target.value })} /></td>
                          <td><select className="cwui-select" value={item.priority} aria-label={isEnglish ? `Class priority ${index + 1}` : `类别优先级 ${index + 1}`} onChange={(event) => updateClass(index, { priority: event.target.value })}>{PRIORITIES.map((priority) => <option key={priority} value={priority}>{isEnglish ? priority : (PRIORITY_LABELS[priority] ?? priority)}</option>)}</select></td>
                          <td><input className="cwui-input" value={item.egressMax} inputMode="decimal" aria-label={isEnglish ? `Class egress max ${index + 1}` : `类别最大出口 ${index + 1}`} onChange={(event) => updateClass(index, { egressMax: event.target.value.replace(/[^\d.]/g, '') })} /></td>
                          <td><input className="cwui-input" value={item.egressGuaranteed} inputMode="decimal" aria-label={isEnglish ? `Class egress guaranteed ${index + 1}` : `类别保证出口 ${index + 1}`} onChange={(event) => updateClass(index, { egressGuaranteed: event.target.value.replace(/[^\d.]/g, '') })} /></td>
                          <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Delete' : '删除'} onClick={() => updateEditor({ classes: editor.classes.filter((_, idx) => idx !== index) })}><CircleMinus size={13} /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="cwui-qosprofile-class-actions"><button type="button" className="cwui-btn" id="cw-qosprofile-add-class" disabled={editor.classes.length >= 8} onClick={addClass}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button><span className="cwui-form-note">{isEnglish ? 'Class 4 is the default class.' : 'class 4 是默认类别。'}</span></div>
              </div>
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
