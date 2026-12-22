import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CalendarClock,
  Clock,
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  Trash2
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
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './SchedulesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type ScheduleMode = 'weekly' | 'daily' | 'non-recurring'
type DayKey = 'sunday' | 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday'

interface TimeRange {
  key: string
  start: string
  end: string
}

interface WeeklyDayState {
  enabled: boolean
  ranges: TimeRange[]
}

interface NonRecurringDraft {
  key: string
  startDate: string
  startTime: string
  endDate: string
  endTime: string
}

interface ScheduleEditor {
  isNew: boolean
  originalName: string
  name: string
  mode: ScheduleMode
  weekly: Record<DayKey, WeeklyDayState>
  daily: TimeRange[]
  nonRecurring: NonRecurringDraft[]
  entry: XmlElement | null
}

const DAYS: Array<{ key: DayKey; label: string; short: string; labelEn: string; shortEn: string }> = [
  { key: 'sunday', label: '周日', short: '日', labelEn: 'Sunday', shortEn: 'Sun' },
  { key: 'monday', label: '周一', short: '一', labelEn: 'Monday', shortEn: 'Mon' },
  { key: 'tuesday', label: '周二', short: '二', labelEn: 'Tuesday', shortEn: 'Tue' },
  { key: 'wednesday', label: '周三', short: '三', labelEn: 'Wednesday', shortEn: 'Wed' },
  { key: 'thursday', label: '周四', short: '四', labelEn: 'Thursday', shortEn: 'Thu' },
  { key: 'friday', label: '周五', short: '五', labelEn: 'Friday', shortEn: 'Fri' },
  { key: 'saturday', label: '周六', short: '六', labelEn: 'Saturday', shortEn: 'Sat' }
]

const MODE_OPTIONS: Array<{ id: ScheduleMode; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { id: 'weekly', label: '每周重复', labelEn: 'Weekly Recurring', hint: '按星期选择生效日与每日时间段。', hintEn: 'Select weekdays and one or more daily time ranges.' },
  { id: 'daily', label: '每天重复', labelEn: 'Daily Recurring', hint: '每天在相同时间段生效，可设置多个时间段。', hintEn: 'Applies every day in the same time range(s).' },
  { id: 'non-recurring', label: '非重复日期范围', labelEn: 'Non-Recurring Range', hint: '指定明确的开始与结束日期时间，适合临时维护窗口。', hintEn: 'Specify explicit start and end date-times for one-off windows.' }
]

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function readMembers(parent: XmlElement | null | undefined): string[] {
  return (parent?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function emptyWeekly(): Record<DayKey, WeeklyDayState> {
  return Object.fromEntries(
    DAYS.map((day) => [day.key, { enabled: false, ranges: [] }])
  ) as unknown as Record<DayKey, WeeklyDayState>
}

function parseTimeRange(value: string, key: () => string): TimeRange | null {
  const match = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(value.trim())
  if (!match) return null
  return { key: key(), start: match[1], end: match[2] }
}

function addDays(dateText: string, days: number): string {
  const parsed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText)
  if (!parsed) return dateText
  const date = new Date(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3]) + days)
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function todayInput(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function defaultNonRecurring(key: () => string): NonRecurringDraft {
  const startDate = todayInput()
  return { key: key(), startDate, startTime: '09:00', endDate: addDays(startDate, 1), endTime: '17:00' }
}

function parseSchedule(entry: XmlElement | null, key: () => string): Pick<ScheduleEditor, 'mode' | 'weekly' | 'daily' | 'nonRecurring'> {
  const weekly = emptyWeekly()
  const daily: TimeRange[] = []
  let nonRecurring: NonRecurringDraft[] = []
  let mode: ScheduleMode = 'weekly'
  const scheduleType = entry ? childOf(entry, 'schedule-type') : null
  const recurring = scheduleType ? childOf(scheduleType, 'recurring') : null
  if (recurring) {
    const weeklyNode = childOf(recurring, 'weekly')
    const dailyNode = childOf(recurring, 'daily')
    if (weeklyNode) {
      mode = 'weekly'
      for (const day of DAYS) {
        const values = readMembers(childOf(weeklyNode, day.key))
        if (values.length > 0) {
          weekly[day.key] = {
            enabled: true,
            ranges: values.map((value) => parseTimeRange(value, key) ?? { key: key(), start: '09:00', end: '17:00' })
          }
        }
      }
    } else if (dailyNode) {
      mode = 'daily'
      for (const value of readMembers(dailyNode)) {
        const range = parseTimeRange(value, key)
        if (range) daily.push(range)
      }
      if (daily.length === 0) daily.push({ key: key(), start: '09:00', end: '17:00' })
    }
  } else if (scheduleType) {
    const nonNode = childOf(scheduleType, 'non-recurring')
    if (nonNode) {
      mode = 'non-recurring'
      for (const value of readMembers(nonNode)) {
        const match = /^(\d{4}\/\d{2}\/\d{2})@(\d{2}:\d{2})-(\d{4}\/\d{2}\/\d{2})@(\d{2}:\d{2})$/.exec(value.trim())
        if (match) {
          nonRecurring.push({
            key: key(),
            startDate: match[1].replace(/\//g, '-'),
            startTime: match[2],
            endDate: match[3].replace(/\//g, '-'),
            endTime: match[4]
          })
        }
      }
      if (nonRecurring.length === 0) nonRecurring = [defaultNonRecurring(key)]
    }
  }
  if (mode === 'daily' && daily.length === 0) daily.push({ key: key(), start: '09:00', end: '17:00' })
  if (mode === 'non-recurring' && nonRecurring.length === 0) nonRecurring = [defaultNonRecurring(key)]
  return { mode, weekly, daily, nonRecurring }
}

function toApiDateTime(date: string, time: string): string {
  return `${date.replace(/-/g, '/')}@${time}`
}

function readScheduleSummary(entry: XmlElement, isEnglish: boolean): string {
  const parsed = parseSchedule(entry, () => '0')
  if (parsed.mode === 'weekly') {
    const active = DAYS.filter((day) => parsed.weekly[day.key].enabled)
    if (active.length === 0) return isEnglish ? 'Weekly (no days)' : '每周（未选择日期）'
    const ranges = parsed.weekly[active[0].key].ranges.map((range) => `${range.start}–${range.end}`).join(', ')
    const daysText = active.map((day) => (isEnglish ? day.shortEn : day.short)).join(isEnglish ? ', ' : '、')
    return `${isEnglish ? 'Weekly' : '每周'} · ${daysText} · ${ranges || '—'}`
  }
  if (parsed.mode === 'daily') {
    const ranges = parsed.daily.map((range) => `${range.start}–${range.end}`).join(', ')
    return `${isEnglish ? 'Daily' : '每天'} · ${ranges || '—'}`
  }
  const first = parsed.nonRecurring[0]
  const range = first ? `${first.startDate} ${first.startTime} → ${first.endDate} ${first.endTime}` : '—'
  return `${isEnglish ? 'Non-recurring' : '非重复'} · ${range}${parsed.nonRecurring.length > 1 ? (isEnglish ? ` (+${parsed.nonRecurring.length - 1})` : `（另 ${parsed.nonRecurring.length - 1} 段）`) : ''}`
}

function applySchedule(editor: ScheduleEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  removeChildren(entry, 'schedule-type')
  const scheduleType = emptyElement('schedule-type')
  if (editor.mode === 'weekly') {
    const recurring = emptyElement('recurring')
    const weekly = emptyElement('weekly')
    for (const day of DAYS) {
      const state = editor.weekly[day.key]
      if (!state.enabled) continue
      const node = emptyElement(day.key)
      for (const range of state.ranges) {
        const member = emptyElement('member')
        member.text = `${range.start}-${range.end}`
        node.children.push(member)
      }
      weekly.children.push(node)
    }
    recurring.children.push(weekly)
    scheduleType.children.push(recurring)
  } else if (editor.mode === 'daily') {
    const recurring = emptyElement('recurring')
    const daily = emptyElement('daily')
    for (const range of editor.daily) {
      const member = emptyElement('member')
      member.text = `${range.start}-${range.end}`
      daily.children.push(member)
    }
    recurring.children.push(daily)
    scheduleType.children.push(recurring)
  } else {
    const nonRecurring = emptyElement('non-recurring')
    for (const item of editor.nonRecurring) {
      const member = emptyElement('member')
      member.text = `${toApiDateTime(item.startDate, item.startTime)}-${toApiDateTime(item.endDate, item.endTime)}`
      nonRecurring.children.push(member)
    }
    scheduleType.children.push(nonRecurring)
  }
  entry.children.push(scheduleType)
  return entry
}

function validateTimeRange(range: TimeRange): boolean {
  return /^\d{2}:\d{2}$/.test(range.start) && /^\d{2}:\d{2}$/.test(range.end) && range.start < range.end
}

export function SchedulesPage(): JSX.Element {
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'schedule' }
    ],
    [vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/schedule`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<ScheduleEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const nextKey = useCallback((): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, [])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  const dayLabel = (day: (typeof DAYS)[number], short = false): string =>
    isEnglish ? (short ? day.shortEn : day.labelEn) : short ? day.short : day.label

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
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
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) =>
      [entry.attributes.name ?? '', readScheduleSummary(entry, false), readScheduleSummary(entry, true)]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const newWeeklyState = (): Record<DayKey, WeeklyDayState> => {
    const state = emptyWeekly()
    state.monday = { enabled: true, ranges: [{ key: `r-${nextKey()}`, start: '09:00', end: '17:00' }] }
    return state
  }

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      mode: 'weekly',
      weekly: newWeeklyState(),
      daily: [{ key: `r-${nextKey()}`, start: '09:00', end: '17:00' }],
      nonRecurring: [defaultNonRecurring(nextKey)],
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const parsed = parseSchedule(entry, nextKey)
    setEditor({
      isNew: false,
      originalName: name,
      name,
      mode: parsed.mode,
      weekly: parsed.weekly,
      daily: parsed.daily,
      nonRecurring: parsed.nonRecurring,
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
  }

  const copySchedule = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      31
    )
    const parsed = parseSchedule(entry, nextKey)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      mode: parsed.mode,
      weekly: parsed.weekly,
      daily: parsed.daily,
      nonRecurring: parsed.nonRecurring,
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<ScheduleEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const setDayEnabled = (day: DayKey, enabled: boolean): void => {
    if (!editor) return
    const current = editor.weekly[day]
    const ranges = current.ranges.length > 0
      ? current.ranges
      : [{ key: `r-${nextKey()}`, start: '09:00', end: '17:00' }]
    updateEditor({ weekly: { ...editor.weekly, [day]: { enabled, ranges } } })
  }

  const updateDayRange = (day: DayKey, rangeKey: string, patch: Partial<TimeRange>): void => {
    if (!editor) return
    const state = editor.weekly[day]
    updateEditor({
      weekly: {
        ...editor.weekly,
        [day]: {
          ...state,
          ranges: state.ranges.map((range) => (range.key === rangeKey ? { ...range, ...patch } : range))
        }
      }
    })
  }

  const addDayRange = (day: DayKey): void => {
    if (!editor) return
    const state = editor.weekly[day]
    updateEditor({
      weekly: {
        ...editor.weekly,
        [day]: { ...state, enabled: true, ranges: [...state.ranges, { key: `r-${nextKey()}`, start: '09:00', end: '17:00' }] }
      }
    })
  }

  const removeDayRange = (day: DayKey, rangeKey: string): void => {
    if (!editor) return
    const state = editor.weekly[day]
    const ranges = state.ranges.filter((range) => range.key !== rangeKey)
    updateEditor({
      weekly: { ...editor.weekly, [day]: { enabled: ranges.length > 0 ? state.enabled : false, ranges } }
    })
  }

  const applyWorkdays = (): void => {
    if (!editor) return
    const next = { ...editor.weekly }
    for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as DayKey[]) {
      const existing = next[day]
      next[day] = {
        enabled: true,
        ranges: existing.ranges.length > 0 ? existing.ranges : [{ key: `r-${nextKey()}`, start: '09:00', end: '17:00' }]
      }
    }
    updateEditor({ weekly: next })
  }

  const updateDailyRange = (key: string, patch: Partial<TimeRange>): void => {
    if (!editor) return
    updateEditor({ daily: editor.daily.map((range) => (range.key === key ? { ...range, ...patch } : range)) })
  }

  const addDailyRange = (): void => {
    if (!editor) return
    updateEditor({ daily: [...editor.daily, { key: `r-${nextKey()}`, start: '09:00', end: '17:00' }] })
  }

  const removeDailyRange = (key: string): void => {
    if (!editor) return
    updateEditor({ daily: editor.daily.filter((range) => range.key !== key) })
  }

  const updateNonRecurring = (key: string, patch: Partial<NonRecurringDraft>): void => {
    if (!editor) return
    updateEditor({
      nonRecurring: editor.nonRecurring.map((item) => (item.key === key ? { ...item, ...patch } : item))
    })
  }

  const addNonRecurring = (): void => {
    if (!editor) return
    updateEditor({ nonRecurring: [...editor.nonRecurring, defaultNonRecurring(nextKey)] })
  }

  const removeNonRecurring = (key: string): void => {
    if (!editor) return
    updateEditor({ nonRecurring: editor.nonRecurring.filter((item) => item.key !== key) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this schedule will be lost on close.' : '当前计划表的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const validateEditor = (current: ScheduleEditor, name: string): string => {
    if (!name) return isEnglish ? 'Enter a schedule name.' : '请输入计划名称。'
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      return isEnglish ? 'Schedule name must be 1–31 letters, numbers, dots, underscores or hyphens.' : '计划名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。'
    }
    if (current.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      return isEnglish ? 'A schedule with this name already exists.' : '已存在同名计划表。'
    }
    if (current.mode === 'weekly') {
      const enabledDays = DAYS.filter((day) => current.weekly[day.key].enabled)
      if (enabledDays.length === 0) return isEnglish ? 'Enable at least one weekday and set its time range.' : '请至少启用一个星期并设置时间段。'
      for (const day of enabledDays) {
        const ranges = current.weekly[day.key].ranges
        if (ranges.length === 0) return isEnglish ? `${day.labelEn} needs at least one time range.` : `${day.label}至少需要一个时间段。`
        for (const range of ranges) {
          if (!validateTimeRange(range)) return isEnglish ? `${day.labelEn}: start time must be earlier than end time.` : `${day.label}：开始时间必须早于结束时间。`
        }
      }
    } else if (current.mode === 'daily') {
      if (current.daily.length === 0) return isEnglish ? 'Add at least one daily time range.' : '请至少添加一个每天时间段。'
      for (const range of current.daily) {
        if (!validateTimeRange(range)) return isEnglish ? 'Start time must be earlier than end time.' : '开始时间必须早于结束时间。'
      }
    } else {
      if (current.nonRecurring.length === 0) return isEnglish ? 'Add at least one date-time range.' : '请至少添加一个日期时间范围。'
      for (const item of current.nonRecurring) {
        const datePattern = /^\d{4}-\d{2}-\d{2}$/
        if (!datePattern.test(item.startDate) || !datePattern.test(item.endDate) || !/^\d{2}:\d{2}$/.test(item.startTime) || !/^\d{2}:\d{2}$/.test(item.endTime)) {
          return isEnglish ? 'Complete both start and end date/time.' : '请完整填写开始与结束日期时间。'
        }
        const start = new Date(`${item.startDate}T${item.startTime}:00`)
        const end = new Date(`${item.endDate}T${item.endTime}:00`)
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
          return isEnglish ? 'Start and end must be valid date-times.' : '开始与结束时间必须是有效日期时间。'
        }
        if (start >= end) return isEnglish ? 'End date-time must be later than start date-time.' : '结束日期时间必须晚于开始日期时间。'
      }
    }
    return ''
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    const problem = validateEditor({ ...editor, name }, name)
    if (problem) {
      setFormError(problem)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applySchedule({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Schedule “${name}” created (not yet committed).` : `已创建计划“${name}”（尚未提交）。`
          : isEnglish ? `Schedule “${name}” saved (not yet committed).` : `已保存计划“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeSchedule = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete Schedule' : '删除计划',
      message: isEnglish ? `Delete schedule “${name}”?` : `确定删除计划“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security policies or other objects referencing this schedule may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此计划的安全策略或其他对象可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Schedule' : '删除计划',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `Schedule “${name}” deleted (not yet committed).` : `已删除计划“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const modeLabel = (mode: ScheduleMode): string => {
    const option = MODE_OPTIONS.find((item) => item.id === mode)
    return isEnglish ? option?.labelEn ?? mode : option?.label ?? mode
  }

  return (
    <div className="page schedules-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Schedules' : '对象 > 计划'}
        title={isEnglish ? 'Schedules' : '计划'}
        description={isEnglish ? 'Create weekly, daily or one-off date-time schedules for policies and other objects.' : '按每周、每天或固定日期时间范围创建计划，供安全策略与其他对象直接引用。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：计划编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load schedules: ' : '计划读取失败：'}
          {error}
          <button type="button" className="text-link schedule-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel schedule-panel">
        <div className="panel-toolbar schedule-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search schedules or time ranges...' : '搜索计划名称或时间段...'}
          />
          <div className="toolbar-meta schedule-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} schedule(s)` : `共 ${filteredEntries.length} 个计划`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Schedule' : '新建计划'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<CalendarClock size={26} />}
            title={query ? (isEnglish ? 'No matching schedules' : '没有匹配的计划') : (isEnglish ? 'No schedules yet' : '还没有计划')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Choose weekly, daily or a one-off date range; start and end times are validated automatically.'
                  : '选择“每周重复”“每天重复”或“非重复日期范围”，用时间选择器填写起止时间，无需手动拼接日期时间格式。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Schedule' : '新建计划'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table schedule-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Schedule Name' : '计划名称'}</th>
                  <th>{isEnglish ? 'Type' : '类型'}</th>
                  <th>{isEnglish ? 'Time Range' : '时间段'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const mode = parseSchedule(entry, () => '0').mode
                  return (
                    <tr key={name}>
                      <td>
                        <div className="schedule-name-cell">
                          <span className="schedule-name-icon"><CalendarClock size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td><Badge tone={mode === 'weekly' ? 'blue' : mode === 'daily' ? 'green' : 'amber'}>{modeLabel(mode)}</Badge></td>
                      <td className="schedule-summary-cell">{readScheduleSummary(entry, isEnglish)}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copySchedule(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeSchedule(entry)} disabled={offline || loading}>
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish ? 'Add Schedule' : '新建计划'
              : isEnglish ? `Edit “${editor.name}”` : `编辑计划“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={860}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="schedule-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Schedule' : '保存计划'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="schedule-editor">
            <section className="schedule-section">
              <div className="schedule-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本设置'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Schedule Name' : '计划名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters, for example WORKDAY.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符，例如 WORKDAY。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example WORKDAY' : '例如 WORKDAY'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <div className="schedule-mode-cards" role="radiogroup" aria-label={isEnglish ? 'Schedule type' : '计划类型'}>
                {MODE_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={editor.mode === option.id}
                    className={`schedule-mode-card ${editor.mode === option.id ? 'is-selected' : ''}`}
                    onClick={() => updateEditor({ mode: option.id })}
                  >
                    <span className="schedule-mode-radio" aria-hidden="true" />
                    <span>
                      <strong>{isEnglish ? option.labelEn : option.label}</strong>
                      <small>{isEnglish ? option.hintEn : option.hint}</small>
                    </span>
                  </button>
                ))}
              </div>
            </section>

            {editor.mode === 'weekly' ? (
              <section className="schedule-section">
                <div className="schedule-section-head">
                  <div>
                    <h3>{isEnglish ? 'Weekly Time Ranges' : '每周期时间段'}</h3>
                    <p>{isEnglish ? 'Enable the weekdays when this schedule applies and set one or more start/end times per day.' : '勾选需要生效的星期，并为每天设置一个或多个起止时间；开始时间必须早于结束时间。'}</p>
                  </div>
                  <Button variant="secondary" size="sm" icon={<Clock size={14} />} onClick={applyWorkdays}>
                    {isEnglish ? 'Workdays 09:00–17:00' : '工作日 09:00–17:00'}
                  </Button>
                </div>
                <div className="schedule-day-list">
                  {DAYS.map((day) => {
                    const state = editor.weekly[day.key]
                    return (
                      <div className={`schedule-day-row ${state.enabled ? 'is-enabled' : ''}`} key={day.key}>
                        <Checkbox
                          checked={state.enabled}
                          onChange={(event) => setDayEnabled(day.key, event.target.checked)}
                          label={dayLabel(day)}
                        />
                        <div className="schedule-day-ranges">
                          {state.enabled ? (
                            <>
                              {state.ranges.map((range) => (
                                <div className="schedule-time-range" key={range.key}>
                                  <TextInput type="time" value={range.start} aria-label={isEnglish ? `${day.labelEn} start time` : `${day.label}开始时间`} onChange={(event) => updateDayRange(day.key, range.key, { start: event.target.value })} />
                                  <span>–</span>
                                  <TextInput type="time" value={range.end} aria-label={isEnglish ? `${day.labelEn} end time` : `${day.label}结束时间`} onChange={(event) => updateDayRange(day.key, range.key, { end: event.target.value })} />
                                  <IconButton label={isEnglish ? 'Remove time range' : '移除时间段'} tone="danger" onClick={() => removeDayRange(day.key, range.key)}>
                                    <Trash2 size={14} />
                                  </IconButton>
                                </div>
                              ))}
                              <Button variant="ghost" size="sm" icon={<Plus size={13} />} onClick={() => addDayRange(day.key)}>
                                {isEnglish ? 'Add Range' : '添加时间段'}
                              </Button>
                            </>
                          ) : (
                            <span className="schedule-day-off">{isEnglish ? 'Not active' : '不生效'}</span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            ) : null}

            {editor.mode === 'daily' ? (
              <section className="schedule-section">
                <div className="schedule-section-head">
                  <div>
                    <h3>{isEnglish ? 'Daily Time Ranges' : '每天时间段'}</h3>
                    <p>{isEnglish ? 'Every day applies the listed start/end ranges.' : '每天按下面列出的起止时间生效；可添加多个时间段。'}</p>
                  </div>
                  <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addDailyRange}>
                    {isEnglish ? 'Add Range' : '添加时间段'}
                  </Button>
                </div>
                <div className="schedule-daily-list">
                  {editor.daily.map((range, index) => (
                    <div className="schedule-time-range" key={range.key}>
                      <span className="schedule-range-label">{isEnglish ? `Range ${index + 1}` : `时间段 ${index + 1}`}</span>
                      <TextInput type="time" value={range.start} aria-label={isEnglish ? 'Start time' : '开始时间'} onChange={(event) => updateDailyRange(range.key, { start: event.target.value })} />
                      <span>–</span>
                      <TextInput type="time" value={range.end} aria-label={isEnglish ? 'End time' : '结束时间'} onChange={(event) => updateDailyRange(range.key, { end: event.target.value })} />
                      <IconButton label={isEnglish ? 'Remove time range' : '移除时间段'} tone="danger" onClick={() => removeDailyRange(range.key)} disabled={editor.daily.length <= 1}>
                        <Trash2 size={14} />
                      </IconButton>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {editor.mode === 'non-recurring' ? (
              <section className="schedule-section">
                <div className="schedule-section-head">
                  <div>
                    <h3>{isEnglish ? 'Date-Time Ranges' : '非重复日期时间范围'}</h3>
                    <p>{isEnglish ? 'Set explicit start and end dates/times; the end must be later than the start.' : '填写明确的开始与结束日期时间；结束必须晚于开始。'}</p>
                  </div>
                  <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addNonRecurring}>
                    {isEnglish ? 'Add Range' : '添加范围'}
                  </Button>
                </div>
                <div className="schedule-daily-list">
                  {editor.nonRecurring.map((item, index) => (
                    <div className="schedule-datetime-card" key={item.key}>
                      <div className="schedule-datetime-head">
                        <span>{isEnglish ? `Range ${index + 1}` : `范围 ${index + 1}`}</span>
                        <IconButton label={isEnglish ? 'Remove date range' : '移除日期范围'} tone="danger" onClick={() => removeNonRecurring(item.key)} disabled={editor.nonRecurring.length <= 1}>
                          <Trash2 size={14} />
                        </IconButton>
                      </div>
                      <div className="schedule-datetime-grid">
                        <Field label={isEnglish ? 'Start Date' : '开始日期'} required>
                          <TextInput type="date" value={item.startDate} onChange={(event) => updateNonRecurring(item.key, { startDate: event.target.value })} />
                        </Field>
                        <Field label={isEnglish ? 'Start Time' : '开始时间'} required>
                          <TextInput type="time" value={item.startTime} onChange={(event) => updateNonRecurring(item.key, { startTime: event.target.value })} />
                        </Field>
                        <Field label={isEnglish ? 'End Date' : '结束日期'} required>
                          <TextInput type="date" value={item.endDate} onChange={(event) => updateNonRecurring(item.key, { endDate: event.target.value })} />
                        </Field>
                        <Field label={isEnglish ? 'End Time' : '结束时间'} required>
                          <TextInput type="time" value={item.endTime} onChange={(event) => updateNonRecurring(item.key, { endTime: event.target.value })} />
                        </Field>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="schedule-editor-note">
              {isEnglish ? 'The schedule is written using PAN-OS native time formats automatically; only candidate configuration is changed.' : '系统会自动生成 PAN-OS 原生时间格式；仅写入候选配置，不会自动提交。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
