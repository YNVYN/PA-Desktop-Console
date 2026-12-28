import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwTagInput } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceMisc.css'

const PAGE_ID = 'device/log-settings'
type SectionKey = 'system' | 'config' | 'userid' | 'hipmatch' | 'globalprotect' | 'iptag'
interface SectionDef {
  key: SectionKey
  en: string
  zh: string
  quarantine: boolean
  actions: boolean
}
const SECTIONS: SectionDef[] = [
  { key: 'system', en: 'System', zh: '系统', quarantine: false, actions: false },
  { key: 'config', en: 'Configuration', zh: '配置', quarantine: false, actions: false },
  { key: 'userid', en: 'User-ID', zh: '用户 ID', quarantine: false, actions: true },
  { key: 'hipmatch', en: 'HIP Match', zh: 'HIP 匹配', quarantine: true, actions: true },
  { key: 'globalprotect', en: 'GlobalProtect', zh: 'GlobalProtect', quarantine: true, actions: true },
  { key: 'iptag', en: 'IP-Tag', zh: 'IP 标记', quarantine: true, actions: true }
]
interface LogRow {
  key: string
  name: string
  entry: XmlElement
  description: string
  filter: string
  panorama: boolean
  quarantine: boolean
  snmp: string[]
  email: string[]
  syslog: string[]
  http: string[]
  actions: string[]
}
interface LogEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  filter: string
  panorama: boolean
  quarantine: boolean
  snmp: string[]
  email: string[]
  syslog: string[]
  http: string[]
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}
function membersOf(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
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
  const child = emptyElement(tag)
  child.text = value ? 'yes' : 'no'
  parent.children = parent.children.filter((item) => item.tag !== tag)
  parent.children.push(child)
}
function setMembers(parent: XmlElement, tag: string, values: string[]): void {
  const unique = [...new Set(values.map((value) => value.trim()).filter(Boolean))]
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (unique.length === 0) return
  const node = emptyElement(tag)
  node.children = unique.map((value) => {
    const member = emptyElement('member')
    member.text = value
    return member
  })
  parent.children.push(node)
}
function actionNames(entry: XmlElement): string[] {
  return (childOf(entry, 'actions')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((child) => child.attributes.name?.trim() ?? '')
    .filter(Boolean)
}
function readRow(entry: XmlElement): LogRow {
  const name = entry.attributes.name ?? ''
  return {
    key: name,
    name,
    entry,
    description: textOf(entry, 'description'),
    filter: textOf(entry, 'filter'),
    panorama: textOf(entry, 'send-to-panorama') === 'yes',
    quarantine: textOf(entry, 'quarantine') === 'yes',
    snmp: membersOf(entry, 'send-snmptrap'),
    email: membersOf(entry, 'send-email'),
    syslog: membersOf(entry, 'send-syslog'),
    http: membersOf(entry, 'send-http'),
    actions: actionNames(entry)
  }
}
function sectionPath(section: SectionKey): string {
  return `/config/shared/log-settings/${section}/match-list`
}
function sectionSteps(section: SectionKey): PathStep[] {
  return [{ key: 'shared' }, { key: 'log-settings' }, { key: section }, { key: 'match-list' }]
}
function entryPath(section: SectionKey, name: string): string {
  return `${sectionPath(section)}/entry[@name='${name.replace(/'/g, '&apos;')}']`
}
function fieldValue(row: LogRow, kind: 'snmp' | 'email' | 'syslog' | 'http'): string[] {
  return row[kind]
}

export function ClassicLogSettingsPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  return (
    <div className="cwui-page cwui-device-misc-page cwui-log-settings-page">
      {SECTIONS.map((section) => (
        <LogSettingsSection key={`${section.key}:${reloadKey}`} section={section} isEnglish={isEnglish} offline={offline} notify={notify} confirm={confirm} onChanged={reload} />
      ))}
    </div>
  )
}

function LogSettingsSection({ section, isEnglish, offline, notify, confirm, onChanged }: {
  section: SectionDef
  isEnglish: boolean
  offline: boolean
  notify: (message: string, tone?: 'success' | 'error' | 'info') => void
  confirm: (options: { title: string; message: string; confirmLabel?: string; danger?: boolean }) => Promise<boolean>
  onChanged: () => void
}): JSX.Element {
  const [rows, setRows] = useState<LogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<LogEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [version, setVersion] = useState(0)
  const reload = useCallback((): void => setVersion((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: sectionPath(section.key) })).catch((failure) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        })
        if (cancelled) return
        const node = parseConfigResponse(result.raw, sectionSteps(section.key))
        setRows((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map(readRow))
      } catch (loadError) {
        if (cancelled) return
        if (!isMissingNodeError(loadError)) { setError(messageOf(loadError)); setRows([]) }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [section.key, version])

  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', description: '', filter: '', panorama: false, quarantine: false, snmp: [], email: [], syslog: [], http: [] }); setFormError('') }
  const openEdit = (row: LogRow): void => { setEditor({ isNew: false, originalName: row.name, name: row.name, description: row.description, filter: row.filter, panorama: row.panorama, quarantine: row.quarantine, snmp: row.snmp, email: row.email, syslog: row.syslog, http: row.http }); setFormError('') }
  const update = (patch: Partial<LogEditor>): void => setEditor((current) => current ? { ...current, ...patch } : current)
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
    if (!name) { setFormError(isEnglish ? 'Name is required.' : '名称为必填项。'); return }
    if (rows.some((row) => row.name === name && (editor.isNew || name !== editor.originalName))) { setFormError(isEnglish ? 'An entry with this name already exists.' : '已存在同名条目。'); return }
    setSaving(true)
    try {
      const original = editor.isNew ? null : rows.find((row) => row.name === editor.originalName)?.entry ?? null
      const entry = original ? cloneElement(original) : emptyElement('entry', { name })
      entry.attributes = { ...entry.attributes, name }
      setChildText(entry, 'description', editor.description)
      setChildText(entry, 'filter', editor.filter || 'All Logs')
      setChildYesNo(entry, 'send-to-panorama', editor.panorama)
      setMembers(entry, 'send-snmptrap', editor.snmp)
      setMembers(entry, 'send-email', editor.email)
      setMembers(entry, 'send-syslog', editor.syslog)
      setMembers(entry, 'send-http', editor.http)
      if (section.quarantine) setChildYesNo(entry, 'quarantine', editor.quarantine)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: sectionPath(section.key), element: serializeElement(entry) }
        : { action: 'edit', xpath: entryPath(section.key, editor.originalName), element: serializeElement(entry) }))
      setEditor(null)
      notify(isEnglish ? 'Log settings saved to candidate configuration.' : '日志设置已保存到候选配置（尚未提交）。', 'success')
      reload()
      onChanged()
    } catch (saveError) {
      setFormError(messageOf(saveError))
    } finally {
      setSaving(false)
    }
  }
  const cloneSelected = async (): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const row = selectedRows[0]
    try {
      const name = uniqueCopyName(row.name, rows.map((item) => item.name), 63)
      const copy = cloneElement(row.entry)
      copy.attributes = { ...copy.attributes, name }
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: sectionPath(section.key), element: serializeElement(copy) }))
      setSelectedKeys([])
      notify(isEnglish ? `Cloned as “${name}”.` : `已克隆为“${name}”。`, 'success')
      reload()
      onChanged()
    } catch (cloneError) { notify(messageOf(cloneError), 'error') }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete Log Setting' : '删除日志设置', message: isEnglish ? `Delete ${selectedRows.length} selected log setting(s)?` : `确定删除选中的 ${selectedRows.length} 条日志设置吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryPath(section.key, row.name) }))
      setSelectedKeys([])
      reload()
      onChanged()
      notify(isEnglish ? 'Deleted from candidate configuration.' : '已从候选配置删除。', 'success')
    } catch (deleteError) { notify(messageOf(deleteError), 'error') }
  }
  const exportCsv = (): void => {
    const columns = ['Name', 'Description', 'Filter', 'Panorama', 'SNMP Trap', 'Email', 'Syslog', 'HTTP']
    const header = [...columns, ...(section.quarantine ? ['Quarantine'] : []), ...(section.actions ? ['Built-in Actions'] : [])]
    const lines = rows.map((row) => [row.name, row.description, row.filter, row.panorama ? 'yes' : 'no', row.snmp.join('; '), row.email.join('; '), row.syslog.join('; '), row.http.join('; '), ...(section.quarantine ? [row.quarantine ? 'yes' : 'no'] : []), ...(section.actions ? [row.actions.join('; ')] : [])].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `log-settings-${section.key}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 170, render: (row: LogRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'description', label: isEnglish ? 'DESCRIPTION' : '描述', width: 220, render: (row: LogRow) => row.description },
    { key: 'filter', label: isEnglish ? 'FILTER' : '过滤器', width: 150, render: (row: LogRow) => row.filter || '—' },
    { key: 'panorama', label: isEnglish ? 'PANORAMA' : 'Panorama', width: 80, render: (row: LogRow) => <input type="checkbox" checked={row.panorama} readOnly disabled aria-label="Panorama" /> },
    { key: 'snmp', label: isEnglish ? 'SNMP TRAP' : 'SNMP 陷阱', width: 120, render: (row: LogRow) => fieldValue(row, 'snmp').join(', ') || '' },
    { key: 'email', label: isEnglish ? 'EMAIL' : '电子邮件', width: 120, render: (row: LogRow) => fieldValue(row, 'email').join(', ') || '' },
    { key: 'syslog', label: 'SYSLOG', width: 120, render: (row: LogRow) => fieldValue(row, 'syslog').join(', ') || '' },
    { key: 'http', label: 'HTTP', width: 120, render: (row: LogRow) => fieldValue(row, 'http').join(', ') || '' },
    ...(section.quarantine ? [{ key: 'quarantine', label: isEnglish ? 'QUARANTINE' : '隔离', width: 90, render: (row: LogRow) => <input type="checkbox" checked={row.quarantine} readOnly disabled aria-label="Quarantine" /> }] : []),
    ...(section.actions ? [{ key: 'actions', label: isEnglish ? 'BUILT-IN ACTIONS' : '内置操作', width: 180, render: (row: LogRow) => row.actions.join(', ') || '' }] : [])
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedKeys.length === 0 },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => void cloneSelected(), disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  return (
    <section className="cwui-log-settings-section">
      <div className="cwui-log-settings-title">{isEnglish ? section.en : section.zh}</div>
      {error ? <div className="cwui-banner cwui-banner-error">{error}</div> : null}
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={`Log Settings - ${isEnglish ? section.en : section.zh}`}
          isEnglish={isEnglish}
          width={760}
          onCancel={() => { setEditor(null); setFormError('') }}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id={`cw-log-${section.key}-name`} className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => update({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}>
              <input id={`cw-log-${section.key}-description`} className="cwui-input" value={editor.description} maxLength={1023} spellCheck={false} onChange={(event) => update({ description: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Filter' : '过滤器'}>
              <input id={`cw-log-${section.key}-filter`} className="cwui-input" value={editor.filter} list={`cw-log-${section.key}-filters`} placeholder="All Logs" spellCheck={false} onChange={(event) => update({ filter: event.target.value })} />
              <datalist id={`cw-log-${section.key}-filters`}>
                <option value="All Logs" />
                <option value="System Logs" />
                <option value="Threat Logs" />
                <option value="Traffic Logs" />
                <option value="Config Logs" />
              </datalist>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Panorama' : 'Panorama'}>
              <label className="cwui-check"><input id={`cw-log-${section.key}-panorama`} type="checkbox" checked={editor.panorama} onChange={(event) => update({ panorama: event.target.checked })} /><span>{isEnglish ? 'Send to Panorama' : '发送到 Panorama'}</span></label>
            </CwFormRow>
            <fieldset className="cwui-fieldset">
              <legend>{isEnglish ? 'Forward Method' : '转发方法'}</legend>
              <CwFormRow label={isEnglish ? 'SNMP Trap' : 'SNMP 陷阱'}>
                <CwTagInput value={editor.snmp} onChange={(value) => update({ snmp: value })} suggestions={[]} isEnglish={isEnglish} inputId={`cw-log-${section.key}-snmp`} placeholder={isEnglish ? 'SNMP trap profile names' : 'SNMP 陷阱配置文件名称'} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Email' : '电子邮件'}>
                <CwTagInput value={editor.email} onChange={(value) => update({ email: value })} suggestions={[]} isEnglish={isEnglish} inputId={`cw-log-${section.key}-email`} placeholder={isEnglish ? 'Email profile names' : '邮件配置文件名称'} />
              </CwFormRow>
              <CwFormRow label="Syslog">
                <CwTagInput value={editor.syslog} onChange={(value) => update({ syslog: value })} suggestions={[]} isEnglish={isEnglish} inputId={`cw-log-${section.key}-syslog`} placeholder={isEnglish ? 'Syslog profile names' : 'Syslog 配置文件名称'} />
              </CwFormRow>
              <CwFormRow label="HTTP">
                <CwTagInput value={editor.http} onChange={(value) => update({ http: value })} suggestions={[]} isEnglish={isEnglish} inputId={`cw-log-${section.key}-http`} placeholder={isEnglish ? 'HTTP profile names' : 'HTTP 配置文件名称'} />
              </CwFormRow>
            </fieldset>
            {section.quarantine ? (
              <CwFormRow label={isEnglish ? 'Quarantine' : '隔离'}>
                <label className="cwui-check"><input id={`cw-log-${section.key}-quarantine`} type="checkbox" checked={editor.quarantine} onChange={(event) => update({ quarantine: event.target.checked })} /><span>{isEnglish ? 'Quarantine' : '隔离'}</span></label>
              </CwFormRow>
            ) : null}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </section>
  )
}
