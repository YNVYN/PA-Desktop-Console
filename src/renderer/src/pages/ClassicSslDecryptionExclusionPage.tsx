import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleCheck, CircleMinus, CirclePlus, CircleSlash, Copy, FileDown, RefreshCw } from 'lucide-react'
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
import { downloadTextFile } from '../lib/format'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceGeneric.css'

const BASE = '/config/shared/ssl-decrypt/ssl-exclude-cert'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'ssl-decrypt' }, { key: 'ssl-exclude-cert' }]

interface ExclusionRow {
  key: string
  name: string
  entry: XmlElement
  description: string
  exclude: boolean
}

interface ExclusionEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  exclude: boolean
  entry?: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}
function boolOf(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const value = childOf(parent, tag)?.text?.trim().toLowerCase()
  if (!value) return fallback
  return value === 'yes' || value === 'true'
}
function setText(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const child = emptyElement(tag)
  child.text = trimmed
  parent.children.push(child)
}
function readExclusion(entry: XmlElement): { description: string; exclude: boolean } {
  return { description: textOf(entry, 'description'), exclude: boolOf(entry, 'exclude', false) }
}
function applyExclusion(editor: ExclusionEditor): XmlElement {
  const name = editor.name.trim()
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  setText(entry, 'description', editor.description)
  setText(entry, 'exclude', editor.exclude ? 'yes' : 'no')
  return entry
}
function validateExclusion(editor: ExclusionEditor, isEnglish: boolean, allNames: string[]): string {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Hostname is required.' : '主机名为必填项。'
  if (name.length > 255) return isEnglish ? 'Hostname must be at most 255 characters.' : '主机名最多 255 个字符。'
  if (allNames.some((existing) => existing === name && (editor.isNew || name !== editor.originalName))) {
    return isEnglish ? `An SSL decryption exclusion for “${name}” already exists.` : `已存在“${name}”的 SSL 解密排除条目。`
  }
  if (editor.description.length > 512) return isEnglish ? 'Description must be at most 512 characters.' : '描述最多 512 个字符。'
  return ''
}

export function ClassicSslDecryptionExclusionPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ExclusionEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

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
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch(emptyIfMissing)
        if (cancelled) return
        setEntries((parseConfigResponse(result.raw, STEPS)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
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
  }, [reloadKey])

  const rows = useMemo<ExclusionRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
      .map((entry) => {
        const name = entry.attributes.name ?? ''
        return { key: name, name, entry, ...readExclusion(entry) }
      })
      .filter((row) => !needle || [row.name, row.description, isEnglish ? 'shared' : '共享'].join(' ').toLowerCase().includes(needle))
  }, [entries, query, isEnglish])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const columns = useMemo(() => [
    { key: 'name', label: isEnglish ? 'HOSTNAME' : '主机名', width: 360, render: (row: ExclusionRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 150, render: () => isEnglish ? 'Shared' : '共享' },
    { key: 'description', label: isEnglish ? 'DESCRIPTION' : '描述', width: 460, render: (row: ExclusionRow) => row.description || '—' },
    { key: 'exclude', label: isEnglish ? 'EXCLUDE FROM DECRYPTION' : '从解密中排除', width: 180, render: (row: ExclusionRow) => <input type="checkbox" checked={row.exclude} readOnly disabled aria-label={isEnglish ? 'Exclude from decryption' : '从解密中排除'} /> }
  ], [isEnglish])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', description: '', exclude: false })
    setFormError('')
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readExclusion(entry), entry })
    setFormError('')
  }
  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }
  const updateEditor = (patch: Partial<ExclusionEditor>): void => {
    setEditor((current) => current ? { ...current, ...patch } : current)
    setFormError('')
  }
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validationError = validateExclusion(editor, isEnglish, entries.map((entry) => entry.attributes.name ?? ''))
    if (validationError) { setFormError(validationError); return }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyExclusion(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `SSL decryption exclusion “${editor.name.trim()}” created (not yet committed).` : `已创建 SSL 解密排除“${editor.name.trim()}”（尚未提交）。`) : (isEnglish ? `SSL decryption exclusion “${editor.name.trim()}” saved (not yet committed).` : `已保存 SSL 解密排除“${editor.name.trim()}”（尚未提交）。`), 'success')
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete SSL Decryption Exclusion' : '删除 SSL 解密排除',
      message: selectedEntries.length === 1 ? (isEnglish ? `Delete exclusion “${selectedEntries[0].attributes.name}”?` : `确定删除排除条目“${selectedEntries[0].attributes.name}”吗？`) : (isEnglish ? `Delete ${selectedEntries.length} selected exclusions?` : `确定删除选中的 ${selectedEntries.length} 个排除条目吗？`),
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? 'SSL decryption exclusion deleted (not yet committed).' : '已删除 SSL 解密排除（尚未提交）。', 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const cloneSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length !== 1) return
    const source = selectedEntries[0]
    const sourceName = source.attributes.name ?? ''
    const copyName = uniqueCopyName(sourceName, rows.map((row) => row.name), 255)
    try {
      const copy = cloneElement(source)
      copy.attributes.name = copyName
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(copy) }))
      notify(isEnglish ? `Exclusion cloned to “${copyName}” (not yet committed).` : `已克隆排除条目为“${copyName}”（尚未提交）。`, 'success')
      reload()
    } catch (cloneError) {
      notify(`${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`, 'error')
    }
  }
  const setSelectedExcluded = async (excluded: boolean): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    try {
      for (const entry of selectedEntries) {
        const updated = cloneElement(entry)
        setText(updated, 'exclude', excluded ? 'yes' : 'no')
        await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${BASE}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']`, element: serializeElement(updated) }))
      }
      notify(excluded ? (isEnglish ? 'Selected entries are now excluded from decryption (not yet committed).' : '所选条目已设置为从解密中排除（尚未提交）。') : (isEnglish ? 'Selected entries are no longer excluded from decryption (not yet committed).' : '所选条目已取消从解密中排除（尚未提交）。'), 'success')
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Update failed: ' : '更新失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Hostname', 'Location', 'Description', 'Exclude from Decryption']
    const lines = rows.map((row) => [row.name, isEnglish ? 'Shared' : '共享', row.description, row.exclude ? 'yes' : 'no'].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    downloadTextFile('ssl-decryption-exclusions.csv', [header.join(','), ...lines].join('\r\n'), 'text/csv;charset=utf-8')
  }
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedEntries.length === 0 },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => void cloneSelected(), disabled: offline || selectedEntries.length !== 1 },
    { key: 'enable', label: isEnglish ? 'Enable' : '启用', icon: <CircleCheck size={14} />, onClick: () => void setSelectedExcluded(true), disabled: offline || selectedEntries.length === 0 },
    { key: 'disable', label: isEnglish ? 'Disable' : '停用', icon: <CircleSlash size={14} />, onClick: () => void setSelectedExcluded(false), disabled: offline || selectedEntries.length === 0 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv },
    { key: 'cache', label: isEnglish ? 'Show Local Exclusion Cache' : '显示本地排除缓存', icon: <RefreshCw size={14} />, onClick: () => notify(isEnglish ? 'The local exclusion cache is populated by the device runtime. Use the original Web UI to inspect it on this release.' : '本地排除缓存由设备运行期生成；当前版本请在原版 Web UI 中查看。', 'info') }
  ]

  return (
    <div className="cwui-page cwui-ssl-exclusion-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：SSL 解密排除编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load SSL decryption exclusions: ' : 'SSL 解密排除读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'SSL Decryption Exclusion' : 'SSL 解密排除'}
          isEnglish={isEnglish}
          onCancel={closeEditor}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={460}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Hostname' : '主机名'}>
              <input id="cw-ssl-excl-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}>
              <input id="cw-ssl-excl-description" className="cwui-input" value={editor.description} maxLength={512} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Exclude' : '排除'}>
              <label className="cwui-check"><input id="cw-ssl-excl-exclude" type="checkbox" checked={editor.exclude} onChange={(event) => updateEditor({ exclude: event.target.checked })} /><span>{isEnglish ? 'Exclude' : '排除'}</span></label>
            </CwFormRow>
            <div className="cwui-form-note">{isEnglish ? 'Note: check to exclude entry from decryption' : '注意：勾选后该条目将从解密中排除。'}</div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
