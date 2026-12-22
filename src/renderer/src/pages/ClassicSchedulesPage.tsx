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
type Recurrence = 'Daily' | 'Weekly' | 'Non-recurring'
type ScheduleRow = { entry: XmlElement; name: string; recurrence: Recurrence; times: string[] }
type ScheduleEditor = { isNew: boolean; originalName: string; name: string; recurrence: Recurrence; rows: Array<{ day: string; start: string; end: string }>; entry: XmlElement | null }
const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const
const DAY_LABELS: Record<string, string> = { sunday: 'Sunday', monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday' }

function readSchedule(entry: XmlElement): { recurrence: Recurrence; rows: Array<{ day: string; start: string; end: string }>; times: string[] } {
  const type = entry.children.find((child) => child.tag === 'schedule-type')
  const recurring = type?.children.find((child) => child.tag === 'recurring')
  const daily = recurring?.children.find((child) => child.tag === 'daily')
  const weekly = recurring?.children.find((child) => child.tag === 'weekly')
  const nonRecurring = type?.children.find((child) => child.tag === 'non-recurring')
  if (weekly) {
    const rows: Array<{ day: string; start: string; end: string }> = []
    for (const day of DAY_KEYS) {
      const dayNode = weekly.children.find((child) => child.tag === day)
      for (const member of dayNode?.children ?? []) {
        if (member.tag !== 'member' || !member.text) continue
        const [start = '', end = ''] = member.text.split('-')
        rows.push({ day, start, end })
      }
    }
    return { recurrence: 'Weekly', rows, times: rows.map((row) => `${DAY_LABELS[row.day]} ${row.start}-${row.end}`) }
  }
  if (daily) {
    const rows = (daily.children ?? []).filter((child) => child.tag === 'member' && child.text).map((member) => { const [start = '', end = ''] = (member.text ?? '').split('-'); return { day: 'sunday', start, end } })
    return { recurrence: 'Daily', rows, times: rows.map((row) => `${row.start}-${row.end}`) }
  }
  if (nonRecurring) {
    const rows = (nonRecurring.children ?? []).filter((child) => child.tag === 'member' && child.text).flatMap((member) => { const parts = (member.text ?? '').split('-'); return parts.length === 2 ? [{ day: 'sunday', start: parts[0], end: parts[1] }] : [] })
    return { recurrence: 'Non-recurring', rows, times: rows.map((row) => `${row.start}-${row.end}`) }
  }
  return { recurrence: 'Daily', rows: [], times: [] }
}
function applySchedule(editor: ScheduleEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => child.tag !== 'schedule-type')
  const type = emptyElement('schedule-type')
  if (editor.recurrence === 'Daily') {
    const recurring = emptyElement('recurring')
    const daily = emptyElement('daily')
    for (const row of editor.rows) { const member = emptyElement('member'); member.text = `${row.start}-${row.end}`; daily.children.push(member) }
    recurring.children.push(daily)
    type.children.push(recurring)
  } else if (editor.recurrence === 'Weekly') {
    const recurring = emptyElement('recurring')
    const weekly = emptyElement('weekly')
    for (const day of DAY_KEYS) {
      const rows = editor.rows.filter((row) => row.day === day)
      if (rows.length === 0) continue
      const dayNode = emptyElement(day)
      for (const row of rows) { const member = emptyElement('member'); member.text = `${row.start}-${row.end}`; dayNode.children.push(member) }
      weekly.children.push(dayNode)
    }
    recurring.children.push(weekly)
    type.children.push(recurring)
  } else {
    const nonRecurring = emptyElement('non-recurring')
    for (const row of editor.rows) { const member = emptyElement('member'); member.text = `${row.start}-${row.end}`; nonRecurring.children.push(member) }
    type.children.push(nonRecurring)
  }
  entry.children.push(type)
  return entry
}
function validTime(value: string): boolean {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
  return Boolean(match)
}
function timeMinutes(value: string): number {
  const [hours, minutes] = value.split(':')
  return Number(hours) * 60 + Number(minutes)
}
function validDateTime(value: string): boolean {
  return /^\d{4}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])@([01]\d|2[0-3]):[0-5]\d$/.test(value.trim())
}

export function ClassicSchedulesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'schedule' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/schedule`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ScheduleEditor | null>(null)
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

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries.map((entry) => { const data = readSchedule(entry); return { entry, name: entry.attributes.name ?? '', recurrence: data.recurrence, times: data.times } as ScheduleRow }).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.recurrence, row.times.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', recurrence: 'Daily', rows: [{ day: 'sunday', start: '', end: '' }], entry: null })
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: ScheduleRow): void => {
    const data = readSchedule(row.entry)
    setEditor({ isNew: false, originalName: row.name, name: row.name, recurrence: data.recurrence, rows: data.rows.length > 0 ? data.rows.map((item) => ({ ...item })) : [{ day: 'sunday', start: '', end: '' }], entry: cloneElement(row.entry) })
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    const data = readSchedule(row.entry)
    setEditor({ isNew: true, originalName: '', name, recurrence: data.recurrence, rows: data.rows.map((item) => ({ ...item })), entry: null })
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<ScheduleEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const updateRow = (index: number, patch: Partial<{ day: string; start: string; end: string }>): void => {
    if (!editor) return
    updateEditor({ rows: editor.rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row) })
  }
  const addRow = (): void => {
    if (!editor) return
    updateEditor({ rows: [...editor.rows, { day: 'sunday', start: '', end: '' }] })
  }
  const removeRow = (index: number): void => {
    if (!editor) return
    updateEditor({ rows: editor.rows.filter((_, rowIndex) => rowIndex !== index) })
  }
  const changeRecurrence = (value: Recurrence): void => {
    if (!editor) return
    updateEditor({ recurrence: value, rows: editor.rows.map((row) => ({ ...row, day: value === 'Weekly' ? (row.day || 'sunday') : row.day })) })
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this schedule will be lost on close.' : '当前计划的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim() || editor.rows.length === 0
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a schedule name.' : '请输入计划名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A schedule with this name already exists.' : '已存在同名计划。')
      return
    }
    if (editor.rows.length === 0) {
      setFormError(isEnglish ? 'Add at least one time range.' : '请至少添加一个时间范围。')
      return
    }
    for (const [index, row] of editor.rows.entries()) {
      if (editor.recurrence === 'Non-recurring') {
        if (!validDateTime(row.start) || !validDateTime(row.end)) {
          setFormError(isEnglish ? `Row ${index + 1}: use YYYY/MM/DD@HH:MM for start and end.` : `第 ${index + 1} 行：开始和结束时间需使用 YYYY/MM/DD@HH:MM 格式。`)
          return
        }
      } else {
        if (!validTime(row.start) || !validTime(row.end)) {
          setFormError(isEnglish ? `Row ${index + 1}: use HH:MM for start and end time.` : `第 ${index + 1} 行：开始和结束时间需使用 HH:MM 格式。`)
          return
        }
        if (timeMinutes(row.start) >= timeMinutes(row.end)) {
          setFormError(isEnglish ? `Row ${index + 1}: start time must be earlier than end time.` : `第 ${index + 1} 行：开始时间必须早于结束时间。`)
          return
        }
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applySchedule(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Schedule “${name}” created (not yet committed).` : `已创建计划“${name}”（尚未提交）。`
        : isEnglish ? `Schedule “${name}” saved (not yet committed).` : `已保存计划“${name}”（尚未提交）。`, 'success')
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
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Schedule' : '删除计划',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete schedule “${selectedEntries[0].name}”?` : `确定删除计划“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected schedules?` : `确定删除选中的 ${selectedEntries.length} 个计划吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} schedule(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个计划（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Recurrence', 'Times']
    const lines = rows.map((row) => [row.name, vsysName, row.recurrence, row.times.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'schedules.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 245, render: (row: ScheduleRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 245, render: () => vsysName },
    { key: 'recurrence', label: isEnglish ? 'RECURRENCE' : '重复方式', width: 245, render: (row: ScheduleRow) => row.recurrence },
    { key: 'times', label: isEnglish ? 'TIMES' : '时间', width: 488, render: (row: ScheduleRow) => row.times.join('; ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-schedules-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：计划编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load schedules: ' : '计划读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Schedule' : '计划'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={700}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-schedule-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Recurrence' : '重复方式'}>
              <select id="cw-schedule-recurrence" className="cwui-select" value={editor.recurrence} onChange={(event) => changeRecurrence(event.target.value as Recurrence)}>
                <option value="Daily">{isEnglish ? 'Daily' : '每日'}</option>
                <option value="Weekly">{isEnglish ? 'Weekly' : '每周'}</option>
                <option value="Non-recurring">{isEnglish ? 'Non-recurring' : '不重复'}</option>
              </select>
            </CwFormRow>
            <div className="cwui-schedule-grid-wrap">
              <table className="cwui-auth-grid cwui-schedule-grid">
                <thead>
                  <tr>
                    {editor.recurrence === 'Weekly' ? <th>{isEnglish ? 'DAY OF WEEK' : '星期'}</th> : null}
                    <th>{isEnglish ? 'START TIME' : '开始时间'}</th>
                    <th>{isEnglish ? 'END TIME' : '结束时间'}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {editor.rows.length === 0 ? <tr><td colSpan={editor.recurrence === 'Weekly' ? 4 : 3} className="cwui-auth-empty" /></tr> : editor.rows.map((row, index) => (
                    <tr key={index} className="cwui-schedule-row">
                      {editor.recurrence === 'Weekly' ? (
                        <td><select id={`cw-schedule-day-${index}`} className="cwui-select" value={row.day} onChange={(event) => updateRow(index, { day: event.target.value })}>{DAY_KEYS.map((day) => <option key={day} value={day}>{isEnglish ? DAY_LABELS[day] : day}</option>)}</select></td>
                      ) : null}
                      <td><input id={`cw-schedule-start-${index}`} className="cwui-input" value={row.start} placeholder={editor.recurrence === 'Non-recurring' ? '2026/01/01@08:00' : '08:00'} spellCheck={false} onChange={(event) => updateRow(index, { start: event.target.value })} /></td>
                      <td><input id={`cw-schedule-end-${index}`} className="cwui-input" value={row.end} placeholder={editor.recurrence === 'Non-recurring' ? '2026/01/01@17:00' : '17:00'} spellCheck={false} onChange={(event) => updateRow(index, { end: event.target.value })} /></td>
                      <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => removeRow(index)}><CircleMinus size={13} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="cwui-schedule-actions">
              <button id="cw-schedule-add-row" type="button" className="cwui-btn" onClick={addRow}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
              <button id="cw-schedule-delete-row" type="button" className="cwui-btn" onClick={() => { if (editor.rows.length > 0) removeRow(editor.rows.length - 1) }} disabled={editor.rows.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
            </div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
