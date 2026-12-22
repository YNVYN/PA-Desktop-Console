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
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import {
  PAGE_CONFIG,
  readBool,
  readText,
  setText,
  type TimerField
} from './RoutingTimerProfilesPage'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwPageTabs,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'

interface ClassicTimerEditor {
  isNew: boolean
  originalName: string
  name: string
  values: Record<string, string>
  entry: XmlElement | null
}

function defaultValues(fields: TimerField[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of fields) values[field.key] = field.def
  return values
}

function readValues(entry: XmlElement, fields: TimerField[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of fields) {
    values[field.key] = field.kind === 'bool'
      ? (readBool(entry, field.key) ? 'yes' : 'no')
      : (readText(entry, field.key) || field.def)
  }
  return values
}

function ClassicTimerPanel({ steps, fields, isEnglish, keyId }: { steps: PathStep[]; fields: TimerField[]; isEnglish: boolean; keyId: string }): JSX.Element {
  const { offline, notify, confirm } = useApp()
  const baseXPath = useMemo(
    () => `/config${steps.map((step) => `/${step.key}${step.name !== undefined ? `[@name='${step.name}']` : ''}`).join('')}`,
    [steps]
  )
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ClassicTimerEditor | null>(null)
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
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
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
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((entry) => [entry.attributes.name ?? '', ...fields.map((field) => readText(entry, field.key))].join(' ').toLowerCase().includes(needle))
  }, [entries, fields, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', values: defaultValues(fields), entry: null })
    setDirty(false)
    setFormError('')
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, values: readValues(entry, fields), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }
  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, values: readValues(entry, fields), entry: null })
    setDirty(false)
    setFormError('')
  }
  const updateEditor = (patch: Partial<ClassicTimerEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const updateValue = (key: string, value: string): void => {
    setEditor((current) => (current ? { ...current, values: { ...current.values, [key]: value } } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this timer profile will be lost on close.' : '当前定时器配置文件的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'The name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和连字符。')
      return
    }
    const exists = entries.some((entry) => {
      const existingName = entry.attributes.name ?? ''
      if (!editor.isNew && existingName === editor.originalName) return false
      return existingName.toLowerCase() === name.toLowerCase()
    })
    if (exists) {
      setFormError(isEnglish ? `A profile named “${name}” already exists.` : `已存在同名配置文件“${name}”。`)
      return
    }
    for (const field of fields) {
      if (field.kind === 'bool') continue
      const value = (editor.values[field.key] ?? '').trim()
      if (!/^\d+$/.test(value) || Number(value) < field.min || Number(value) > field.max) {
        setFormError(isEnglish ? `Value must be within the allowed range (${field.min}–${field.max}).` : `数值超出允许范围（${field.min}–${field.max}）。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = editor.isNew ? emptyElement('entry', { name }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
      entry.attributes.name = name
      for (const field of fields) {
        if (field.kind === 'bool') setText(entry, field.key, editor.values[field.key] === 'yes' ? 'yes' : 'no')
        else setText(entry, field.key, (editor.values[field.key] ?? field.def).trim())
      }
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Profile “${name}” created (not yet committed).` : `已创建配置文件“${name}”（尚未提交）。`
        : isEnglish ? `Profile “${name}” saved (not yet committed).` : `已保存配置文件“${name}”（尚未提交）。`, 'success')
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

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete Timer Profile' : '删除定时器配置文件',
      message: isEnglish ? `Delete profile “${name}”?` : `确定删除配置文件“${name}”吗？`,
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `Profile “${name}” deleted (not yet committed).` : `已删除配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    const names = selectedEntries.map((entry) => entry.attributes.name ?? '')
    const ok = await confirm({
      title: isEnglish ? 'Delete Timer Profiles' : '删除定时器配置文件',
      message: names.length === 1
        ? isEnglish ? `Delete profile “${names[0]}”?` : `确定删除配置文件“${names[0]}”吗？`
        : isEnglish ? `Delete ${names.length} selected timer profiles?` : `确定删除选中的 ${names.length} 个定时器配置文件吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const name of names) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${names.length} timer profile(s) deleted (not yet committed).` : `已删除 ${names.length} 个定时器配置文件（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 190, render: (entry: XmlElement) => {
      const name = entry.attributes.name ?? ''
      return <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button>
    } },
    ...fields.map((field) => ({
      key: field.key,
      label: isEnglish ? field.en.toUpperCase() : field.zh,
      width: 150,
      render: (entry: XmlElement) => {
        const value = readValues(entry, fields)[field.key]
        return field.kind === 'bool' ? (value === 'yes' ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否')) : value
      }
    }))
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline || loading },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedEntries.length === 0 },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => { if (selectedEntries.length === 1) copyEntry(selectedEntries[0]) }, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: () => {
      const header = ['Name', ...fields.map((field) => isEnglish ? field.en : field.zh)]
      const lines = filteredEntries.map((entry) => {
        const values = readValues(entry, fields)
        return [entry.attributes.name ?? '', ...fields.map((field) => values[field.key])].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')
      })
      const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'routing-timer-profiles.csv'
      anchor.click()
      URL.revokeObjectURL(url)
    } }
  ]

  return (
    <div className="cwui-timer-panel">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：定时器配置文件编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load timer profiles: ' : '定时器配置文件读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={filteredEntries.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={filteredEntries} rowKey={(entry) => entry.attributes.name ?? ''} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={editor.isNew ? (isEnglish ? 'Add Timer Profile' : '新建定时器配置文件') : (isEnglish ? 'Edit Timer Profile' : '编辑定时器配置文件')}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={600}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Profile Name' : '配置文件名称'}>
              <input id={`cw-${keyId}-name`} className="cwui-input" value={editor.name} autoFocus={editor.isNew} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'for example OSPF-TIMER' : '例如 OSPF-TIMER'} onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            {fields.map((field) => field.kind === 'bool' ? (
              <CwFormRow key={field.key} label="">
                <label className="cwui-check"><input id={`cw-${keyId}-${field.key}`} type="checkbox" checked={editor.values[field.key] === 'yes'} onChange={(event) => updateValue(field.key, event.target.checked ? 'yes' : 'no')} /><span>{isEnglish ? field.en : field.zh}</span></label>
              </CwFormRow>
            ) : (
              <CwFormRow key={field.key} label={isEnglish ? field.en : field.zh}>
                <input id={`cw-${keyId}-${field.key}`} className="cwui-input" value={editor.values[field.key] ?? ''} inputMode="numeric" aria-label={field.key} onChange={(event) => updateValue(field.key, event.target.value.replace(/[^\d]/g, ''))} />
                <div className="cwui-form-note">{field.min}–{field.max}{isEnglish ? `; default ${field.def}.` : `，默认 ${field.def}。`}</div>
              </CwFormRow>
            ))}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}

export function ClassicRoutingTimerProfilesPage({ pageId }: { pageId: string }): JSX.Element {
  const { language } = useApp()
  const isEnglish = language === 'en'
  const vsys = 'vsys1'
  const page = useMemo(() => findWebUiPage(pageId), [pageId])
  const config = PAGE_CONFIG[pageId]
  const scopes = useMemo(() => {
    if (!page?.scopes) return []
    return page.scopes.map((scope) => ({
      label: language === 'en' ? scope.label : scope.labelZh || scope.label,
      schema: scope.schema,
      steps: schemaPathToSteps(scope.schema, vsys),
      fields: config?.timerScopes[scope.schema]
    }))
  }, [config, language, page, vsys])
  const [selected, setSelected] = useState(0)
  useEffect(() => {
    setSelected(0)
  }, [pageId])
  const active = scopes[Math.min(selected, Math.max(scopes.length - 1, 0))]
  if (!page || !config || !active) {
    return <div className="cwui-page"><div className="cwui-banner cwui-banner-error">{isEnglish ? `Unsupported page: ${pageId}` : `不支持的页面：${pageId}`}</div></div>
  }
  return (
    <div className="cwui-page cwui-routing-timer-page">
      <CwPageTabs items={scopes.map((scope, index) => ({ key: String(index), label: scope.label }))} active={String(selected)} onChange={(key) => setSelected(Number(key))} />
      {active.fields && active.steps ? (
        <ClassicTimerPanel key={`${pageId}:${active.schema}`} steps={active.steps} fields={active.fields} isEnglish={isEnglish} keyId={active.schema.replace(/[^a-z0-9]+/gi, '-')} />
      ) : active.steps ? (
        <div className="cwui-fallback-note">
          <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'This tab has not been migrated to the independent classic WebUI layout yet; it is temporarily using the shared generic editor.' : '该页签尚未迁移到经典模式独立 WebUI 布局，暂用共享通用编辑器。'}</div>
          <WebUiScopeEditor pageId={`${pageId}:${active.schema}`} scopeLabel={active.label} steps={active.steps} classic />
        </div>
      ) : (
        <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Unable to resolve the schema path for this section.' : '无法解析该页签的 schema 路径。'}</div>
      )}
    </div>
  )
}
