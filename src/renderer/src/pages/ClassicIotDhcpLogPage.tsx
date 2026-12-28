import type { JSX, ReactNode } from 'react'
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
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwPageTabs, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceMisc.css'

export type DeviceMiscFieldType = 'text' | 'textarea' | 'checkbox' | 'select'

export interface DeviceMiscField {
  key: string
  label: string
  labelZh: string
  type?: DeviceMiscFieldType
  options?: string[]
  defaultValue?: string
  defaultChecked?: boolean
  maxLength?: number
  help?: string
  helpZh?: string
  placeholder?: string
}

export interface DeviceMiscRow {
  key: string
  name: string
  entry: XmlElement
  values: Record<string, string>
}

export interface DeviceMiscColumn {
  key: string
  label: string
  labelZh: string
  width?: number
  render: (row: DeviceMiscRow) => ReactNode
}

export interface DeviceMiscArrayConfig {
  pageId: string
  baseXPath: string
  steps: PathStep[]
  titleEn: string
  titleZh: string
  fields: DeviceMiscField[]
  columns: DeviceMiscColumn[]
  rowExtras?: (entry: XmlElement, values: Record<string, string>) => Record<string, string>
  allowClone?: boolean
  showExport?: boolean
  csvBase: string
  noticeEn?: string
  noticeZh?: string
  pageTabEn?: string
  pageTabZh?: string
  sectionEn?: string
  sectionZh?: string
  hideSearch?: boolean
  dialogTitleNewEn?: string
  dialogTitleNewZh?: string
  dialogWidth?: number
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function boolOf(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const value = childOf(parent, tag)?.text?.trim().toLowerCase()
  if (!value) return fallback
  return value === 'yes' || value === 'true'
}
function setChildText(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const child = emptyElement(tag)
  child.text = trimmed
  parent.children.push(child)
}
function setChildYesNo(parent: XmlElement, tag: string, value: boolean): void {
  const child = childOf(parent, tag) ?? emptyElement(tag)
  child.children = []
  child.text = value ? 'yes' : 'no'
  parent.children = parent.children.filter((item) => item.tag !== tag)
  parent.children.push(child)
}
function entryXPath(base: string, name: string): string {
  return `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']`
}
function readField(entry: XmlElement, field: DeviceMiscField): string {
  if (field.type === 'checkbox') {
    return boolOf(entry, field.key, field.defaultChecked ?? false) ? 'yes' : 'no'
  }
  const text = childOf(entry, field.key)?.text?.trim() ?? ''
  return text || field.defaultValue || ''
}
function buildValues(entry: XmlElement, config: DeviceMiscArrayConfig, read?: DeviceMiscField[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of read ?? config.fields) values[field.key] = readField(entry, field)
  return { ...values, ...(config.rowExtras?.(entry, values) ?? {}) }
}

function downloadCsv(filename: string, header: string[], lines: string[][]): void {
  const escape = (value: string): string => `"${String(value).replace(/"/g, '""')}"`
  const csv = [header.map(escape).join(','), ...lines.map((line) => line.map(escape).join(','))].join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

/** Shared list/detail UI for simple PAN-OS configuration arrays. */
export function DeviceMiscArrayPage({ config }: { config: DeviceMiscArrayConfig }): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<{ isNew: boolean; originalName: string; values: Record<string, string> } | null>(null)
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
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: config.baseXPath })).catch(emptyIfMissing)
        if (cancelled) return
        setEntries((parseConfigResponse(result.raw, config.steps)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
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
  }, [config.baseXPath, config.steps, reloadKey])

  const rows = useMemo<DeviceMiscRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
      .map((entry) => {
        const name = entry.attributes.name ?? ''
        const values = buildValues(entry, config)
        return { key: name, name, entry, values }
      })
      .filter((row) => !needle || [row.name, ...Object.values(row.values)].join(' ').toLowerCase().includes(needle))
  }, [config, entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])

  const openCreate = (): void => {
    const values: Record<string, string> = {}
    for (const field of config.fields) {
      values[field.key] = field.type === 'checkbox' ? (field.defaultChecked ? 'yes' : 'no') : field.defaultValue ?? ''
    }
    setEditor({ isNew: true, originalName: '', values })
    setFormError('')
  }
  const openEdit = (row: DeviceMiscRow): void => {
    const values: Record<string, string> = {}
    for (const field of config.fields) values[field.key] = readField(row.entry, field)
    setEditor({ isNew: false, originalName: row.name, values })
    setFormError('')
  }
  const updateValue = (key: string, value: string): void => setEditor((current) => current ? { ...current, values: { ...current.values, [key]: value } } : current)
  const applyEditor = (values: Record<string, string>, original: XmlElement | null, name: string): XmlElement => {
    const entry = original ? cloneElement(original) : emptyElement('entry', { name })
    entry.attributes = { ...entry.attributes, name }
    for (const field of config.fields) {
      const value = values[field.key] ?? ''
      if (field.type === 'checkbox') setChildYesNo(entry, field.key, value === 'yes')
      else setChildText(entry, field.key, value)
    }
    return entry
  }
  const validate = (name: string): string => {
    if (!name) return isEnglish ? 'Name is required.' : '名称为必填项。'
    if (name.length > 63) return isEnglish ? 'Name must be at most 63 characters.' : '名称最多 63 个字符。'
    if (entries.some((entry) => (entry.attributes.name ?? '') === name && (editor?.isNew || name !== editor?.originalName))) {
      return isEnglish ? `An entry named “${name}” already exists.` : `已存在名为“${name}”的条目。`
    }
    for (const field of config.fields) {
      const value = editor?.values[field.key] ?? ''
      if (field.type !== 'checkbox' && field.maxLength && value.length > field.maxLength) {
        return isEnglish ? `${field.label} must be at most ${field.maxLength} characters.` : `${field.labelZh}最多 ${field.maxLength} 个字符。`
      }
    }
    return ''
  }
  const save = async (): Promise<void> => {
    if (!editor || saving) return
    const name = editor.originalName.trim()
    const validation = validate(name || '')
    if (validation) { setFormError(validation); return }
    setSaving(true)
    setFormError('')
    try {
      const original = editor.isNew ? null : entries.find((entry) => (entry.attributes.name ?? '') === editor.originalName) ?? null
      const entry = applyEditor(editor.values, original, name)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: config.baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: entryXPath(config.baseXPath, editor.originalName), element: serializeElement(entry) }))
      setEditor(null)
      notify(isEnglish ? 'Configuration saved to the candidate configuration.' : '配置已保存到候选配置（尚未提交）。', 'success')
      reload()
    } catch (saveError) {
      setFormError(messageOf(saveError))
    } finally {
      setSaving(false)
    }
  }
  const removeSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete' : '删除', message: isEnglish ? `Delete ${selectedRows.length} selected entr${selectedRows.length === 1 ? 'y' : 'ies'}?` : `确定删除选中的 ${selectedRows.length} 个条目吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(config.baseXPath, row.name) }))
      setSelectedKeys([])
      notify(isEnglish ? 'Deleted from candidate configuration.' : '已从候选配置删除。', 'success')
      reload()
    } catch (removeError) {
      notify(messageOf(removeError), 'error')
    }
  }
  const cloneSelected = async (): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const row = selectedRows[0]
    try {
      const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? ''), 63)
      const copy = cloneElement(row.entry)
      copy.attributes = { ...copy.attributes, name }
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: config.baseXPath, element: serializeElement(copy) }))
      setSelectedKeys([])
      notify(isEnglish ? `Cloned as “${name}”.` : `已克隆为“${name}”。`, 'success')
      reload()
    } catch (cloneError) {
      notify(messageOf(cloneError), 'error')
    }
  }
  const exportCsv = (): void => {
    downloadCsv(`${config.csvBase}.csv`, [isEnglish ? 'Name' : '名称', ...config.columns.map((column) => isEnglish ? column.label : column.labelZh)], rows.map((row) => [row.name, ...config.columns.map((column) => row.values[column.key] ?? '')]))
  }

  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void removeSelected(), disabled: offline || selectedKeys.length === 0 },
    ...(config.allowClone ? [{ key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => void cloneSelected(), disabled: offline || selectedRows.length !== 1 }] : []),
    ...(config.showExport === false ? [] : [{ key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }])
  ]
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 260, render: (row: DeviceMiscRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    ...config.columns.map((column) => ({ ...column, label: isEnglish ? column.label : column.labelZh }))
  ]

  return (
    <div className="cwui-page cwui-device-misc-page">
      {config.pageTabEn || config.pageTabZh ? (
        <CwPageTabs items={[{ key: 'main', label: isEnglish ? (config.pageTabEn ?? '') : (config.pageTabZh ?? '') }]} active="main" onChange={() => undefined} />
      ) : null}
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load: ' : '读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      {!config.hideSearch ? <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div> : null}
      {config.sectionEn || config.sectionZh ? <div className="cwui-redistribution-section-title">{isEnglish ? (config.sectionEn ?? '') : (config.sectionZh ?? '')}</div> : null}
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={editor.isNew ? (isEnglish ? (config.dialogTitleNewEn ?? `Add ${config.titleEn}`) : (config.dialogTitleNewZh ?? `添加${config.titleZh}`)) : (isEnglish ? config.titleEn : config.titleZh)}
          isEnglish={isEnglish}
          width={config.dialogWidth ?? 760}
          onCancel={() => { setEditor(null); setFormError('') }}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
        >
          <div className="cwui-form">
            {config.noticeEn ? <div className="cwui-form-note">{isEnglish ? config.noticeEn : config.noticeZh}</div> : null}
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id={`cw-${config.pageId.replace(/[^a-z0-9]+/gi, '-')}-name`} className="cwui-input" value={editor.originalName} disabled={!editor.isNew} maxLength={63} spellCheck={false} onChange={(event) => setEditor((current) => current ? { ...current, originalName: event.target.value } : current)} />
            </CwFormRow>
            {config.fields.map((field) => (
              <CwFormRow key={field.key} label={isEnglish ? field.label : field.labelZh}>
                {field.type === 'checkbox' ? (
                  <label className="cwui-check"><input id={`cw-${config.pageId.replace(/[^a-z0-9]+/gi, '-')}-${field.key}`} type="checkbox" checked={editor.values[field.key] === 'yes'} aria-label={isEnglish ? field.label : field.labelZh} onChange={(event) => updateValue(field.key, event.target.checked ? 'yes' : 'no')} /><span /></label>
                ) : field.type === 'select' ? (
                  <select id={`cw-${config.pageId.replace(/[^a-z0-9]+/gi, '-')}-${field.key}`} className="cwui-select" value={editor.values[field.key] ?? ''} onChange={(event) => updateValue(field.key, event.target.value)}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                ) : field.type === 'textarea' ? (
                  <textarea id={`cw-${config.pageId.replace(/[^a-z0-9]+/gi, '-')}-${field.key}`} className="cwui-input cwui-textarea" value={editor.values[field.key] ?? ''} maxLength={field.maxLength} placeholder={field.placeholder} spellCheck={false} onChange={(event) => updateValue(field.key, event.target.value)} />
                ) : (
                  <input id={`cw-${config.pageId.replace(/[^a-z0-9]+/gi, '-')}-${field.key}`} className="cwui-input" value={editor.values[field.key] ?? ''} maxLength={field.maxLength} placeholder={field.placeholder} spellCheck={false} onChange={(event) => updateValue(field.key, event.target.value)} />
                )}
                {field.help && isEnglish ? <div className="cwui-form-note">{field.help}</div> : null}
                {field.helpZh && !isEnglish ? <div className="cwui-form-note">{field.helpZh}</div> : null}
              </CwFormRow>
            ))}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}

const DEVICE_NAME = 'localhost.localdomain'
const DHCP_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/setting/dhcp-syslog-server`
const DHCP_STEPS: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'deviceconfig' }, { key: 'setting' }, { key: 'dhcp-syslog-server' }]
const DHCP_CONFIG: DeviceMiscArrayConfig = {
  pageId: 'device/iot-security/dhcp-syslog-server',
  baseXPath: DHCP_BASE,
  steps: DHCP_STEPS,
  titleEn: 'DHCP Server',
  titleZh: 'DHCP 服务器',
  csvBase: 'dhcp-server-log-ingestion',
  allowClone: false,
  showExport: false,
  pageTabEn: 'DHCP Server Log Ingestion',
  pageTabZh: 'DHCP 服务器日志提取',
  sectionEn: 'DHCP Servers',
  sectionZh: 'DHCP 服务器',
  hideSearch: true,
  dialogTitleNewEn: 'DHCP Server',
  dialogTitleNewZh: 'DHCP 服务器',
  dialogWidth: 500,
  fields: [
    { key: 'description', label: 'Description', labelZh: '描述', maxLength: 255 },
    { key: 'enabled', label: 'Enabled', labelZh: '启用', type: 'checkbox', defaultChecked: false },
    { key: 'ip-address', label: 'IP Address', labelZh: 'IP 地址', maxLength: 255, placeholder: '192.168.1.10' },
    { key: 'protocol', label: 'Protocol', labelZh: '协议', type: 'select', options: ['SSL', 'TCP', 'UDP'], defaultValue: 'SSL' }
  ],
  columns: [
    { key: 'address', label: 'ADDRESS', labelZh: '地址', width: 260, render: (row) => row.values['ip-address'] || '—' },
    { key: 'enabled', label: 'ENABLED', labelZh: '已启用', width: 100, render: (row) => <input type="checkbox" checked={row.values.enabled === 'yes'} readOnly disabled aria-label="enabled" /> },
    { key: 'type', label: 'TYPE', labelZh: '类型', width: 100, render: (row) => row.values.protocol || '—' },
    { key: 'port', label: 'PORT', labelZh: '端口', width: 100, render: (row) => row.values.port || '—' },
    { key: 'status', label: 'STATUS', labelZh: '状态', width: 140, render: (row) => row.values.status || '—' }
  ],
  rowExtras: (entry) => {
    const protocol = childOf(entry, 'protocol')?.text?.trim() || ''
    return { type: protocol, port: '—', status: '—' }
  }
}

export function ClassicIotDhcpLogPage(): JSX.Element {
  return <DeviceMiscArrayPage config={DHCP_CONFIG} />
}
