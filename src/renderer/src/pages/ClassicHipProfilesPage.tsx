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
type HipRow = { entry: XmlElement; name: string; match: string; description: string }
type HipEditor = { isNew: boolean; originalName: string; name: string; match: string; description: string; entry: XmlElement | null }
function readHip(entry: XmlElement): { match: string; description: string } {
  return {
    match: entry.children.find((child) => child.tag === 'match')?.text?.trim() ?? '',
    description: entry.children.find((child) => child.tag === 'description')?.text?.trim() ?? ''
  }
}
function applyHip(editor: HipEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['match', 'description'].includes(child.tag))
  if (editor.description.trim()) { const node = emptyElement('description'); node.text = editor.description.trim(); entry.children.push(node) }
  const match = emptyElement('match')
  match.text = editor.match.trim()
  entry.children.push(match)
  return entry
}

export function ClassicHipProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [objects, setObjects] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<HipEditor | null>(null)
  const [criteriaOpen, setCriteriaOpen] = useState(false)
  const [criteriaObject, setCriteriaObject] = useState('')
  const [criteriaOperator, setCriteriaOperator] = useState<'and' | 'or'>('and')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const profilesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'hip-profiles' }],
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
        const [result, objectResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${profilesBase}/hip-profiles` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${profilesBase}/hip-objects` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const objectSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'hip-objects' }]
        const objectNode = parseConfigResponse(objectResult.raw, objectSteps)
        setObjects((objectNode?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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
  }, [profilesBase, reloadKey, steps, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries.map((entry) => ({ entry, name: entry.attributes.name ?? '', ...readHip(entry) } as HipRow)).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.match, row.description].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', match: '', description: '', entry: null }); setFormError(''); setDirty(false) }
  const openEdit = (row: HipRow): void => { setEditor({ isNew: false, originalName: row.name, name: row.name, match: row.match, description: row.description, entry: cloneElement(row.entry) }); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63), match: row.match, description: row.description, entry: null })
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<HipEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const openCriteria = (): void => { setCriteriaObject(objects[0] ?? ''); setCriteriaOperator('and'); setCriteriaOpen(true) }
  const addCriteria = (): void => {
    if (!editor || !criteriaObject) return
    const expression = `'${criteriaObject.replace(/'/g, "\\'")}'`
    updateEditor({ match: editor.match.trim() ? `${editor.match.trim()} ${criteriaOperator} ${expression}` : expression })
    setCriteriaOpen(false)
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this HIP profile will be lost on close.' : '当前 HIP 配置文件的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim() || !editor.match.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a HIP profile name.' : '请输入 HIP 配置文件名称。'); return }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A HIP profile with this name already exists.' : '已存在同名 HIP 配置文件。'); return }
    if (!editor.match.trim()) { setFormError(isEnglish ? 'Enter match criteria or add a criterion.' : '请输入匹配条件或添加匹配条件。'); return }
    if (editor.match.length > 2048) { setFormError(isEnglish ? 'Match criteria can be up to 2048 characters.' : '匹配条件最多 2048 个字符。'); return }
    if (editor.description.length > 255) { setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。'); return }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyHip(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: `${profilesBase}/hip-profiles`, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${profilesBase}/hip-profiles/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `HIP profile “${name}” created (not yet committed).` : `已创建 HIP 配置文件“${name}”（尚未提交）。`) : (isEnglish ? `HIP profile “${name}” saved (not yet committed).` : `已保存 HIP 配置文件“${name}”（尚未提交）。`), 'success')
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
    const ok = await confirm({
      title: isEnglish ? 'Delete HIP Profile' : '删除 HIP 配置文件',
      message: selectedRows.length === 1 ? (isEnglish ? `Delete HIP profile “${selectedRows[0].name}”?` : `确定删除 HIP 配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected HIP profiles?` : `确定删除选中的 ${selectedRows.length} 个 HIP 配置文件吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${profilesBase}/hip-profiles/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} HIP profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个 HIP 配置文件（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Match', 'Description']
    const lines = rows.map((row) => [row.name, vsysName, row.match, row.description].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'hip-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 186, render: (row: HipRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 186, render: () => vsysName },
    { key: 'match', label: isEnglish ? 'MATCH' : '匹配', width: 425, render: (row: HipRow) => row.match || '—' },
    { key: 'description', label: isEnglish ? 'DESCRIPTION' : '描述', width: 425, render: (row: HipRow) => row.description || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-hipprofiles-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：HIP 配置文件编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load HIP profiles: ' : 'HIP 配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'HIP Profile' : 'HIP 配置文件'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={500}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-hip-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-hip-description" className="cwui-input" value={editor.description} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Match' : '匹配'}><textarea id="cw-hip-match" className={`cwui-input cwui-textarea cwui-match-textarea ${!editor.match.trim() ? 'is-invalid' : ''}`} value={editor.match} spellCheck={false} placeholder={isEnglish ? "'HIP object 1' and 'HIP object 2'" : "'HIP 对象 1' and 'HIP 对象 2'"} onChange={(event) => updateEditor({ match: event.target.value })} /></CwFormRow>
            <CwFormRow label=""><button type="button" className="cwui-link cwui-add-match" onClick={openCriteria}><CirclePlus size={13} />{isEnglish ? 'Add Match Criteria' : '添加匹配条件'}</button></CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {criteriaOpen && editor ? (
        <CwDialog title={isEnglish ? 'Match Criteria' : '匹配条件'} isEnglish={isEnglish} onCancel={() => setCriteriaOpen(false)} onConfirm={addCriteria} confirmDisabled={!criteriaObject} width={420}>
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'HIP Object' : 'HIP 对象'}>
              <select id="cw-hip-criteria-object" className="cwui-select" value={criteriaObject} onChange={(event) => setCriteriaObject(event.target.value)}>
                <option value="" />
                {objects.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Combine' : '组合方式'}>
              <select id="cw-hip-criteria-op" className="cwui-select" value={criteriaOperator} onChange={(event) => setCriteriaOperator(event.target.value === 'or' ? 'or' : 'and')}>
                <option value="and">AND</option>
                <option value="or">OR</option>
              </select>
            </CwFormRow>
            <div className="cwui-form-note">{isEnglish ? 'This adds a quoted HIP object criterion to the Match expression.' : '此操作会把带引号的 HIP 对象条件追加到匹配表达式。'}</div>
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
