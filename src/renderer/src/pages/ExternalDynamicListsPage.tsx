import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Clock,
  Copy,
  Link2,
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
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './ExternalDynamicListsPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const EDL_TYPES = ['predefined-ip', 'predefined-url', 'ip', 'domain', 'url', 'imsi', 'imei'] as const
type EdlType = (typeof EDL_TYPES)[number]
type RecurringMode = 'five-minute' | 'hourly' | 'daily' | 'weekly' | 'monthly'

interface EdlEditor {
  isNew: boolean
  originalName: string
  name: string
  type: EdlType
  source: string
  description: string
  recurring: RecurringMode
  at: string
  dayOfWeek: string
  dayOfMonth: string
  expandDomain: boolean
  entry: XmlElement | null
}

const TYPE_OPTIONS: Array<{ id: EdlType; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { id: 'ip', label: 'IP 列表', labelEn: 'IP List', hint: '外部 IP 地址 / 网段列表', hintEn: 'External IP address/network list' },
  { id: 'domain', label: '域名列表', labelEn: 'Domain List', hint: '外部域名列表，可展开子域名', hintEn: 'External domain list with optional subdomain expansion' },
  { id: 'url', label: 'URL 列表', labelEn: 'URL List', hint: '外部 URL 列表', hintEn: 'External URL list' },
  { id: 'imsi', label: 'IMSI 列表', labelEn: 'IMSI List', hint: '移动用户识别码列表', hintEn: 'Subscriber identity list' },
  { id: 'imei', label: 'IMEI 列表', labelEn: 'IMEI List', hint: '设备识别码列表', hintEn: 'Equipment identity list' },
  { id: 'predefined-ip', label: '预定义 IP 列表', labelEn: 'Predefined IP List', hint: 'PAN-OS 预定义 IP 列表', hintEn: 'PAN-OS predefined IP list' },
  { id: 'predefined-url', label: '预定义 URL 列表', labelEn: 'Predefined URL List', hint: 'PAN-OS 预定义 URL 列表', hintEn: 'PAN-OS predefined URL list' }
]

const RECURRING_OPTIONS: Array<{ id: RecurringMode; label: string; labelEn: string }> = [
  { id: 'five-minute', label: '每 5 分钟', labelEn: 'Every 5 minutes' },
  { id: 'hourly', label: '每小时', labelEn: 'Hourly' },
  { id: 'daily', label: '每天', labelEn: 'Daily' },
  { id: 'weekly', label: '每周', labelEn: 'Weekly' },
  { id: 'monthly', label: '每月', labelEn: 'Monthly' }
]

const WEEKDAYS: Array<{ value: string; label: string; labelEn: string }> = [
  { value: 'sunday', label: '周日', labelEn: 'Sunday' },
  { value: 'monday', label: '周一', labelEn: 'Monday' },
  { value: 'tuesday', label: '周二', labelEn: 'Tuesday' },
  { value: 'wednesday', label: '周三', labelEn: 'Wednesday' },
  { value: 'thursday', label: '周四', labelEn: 'Thursday' },
  { value: 'friday', label: '周五', labelEn: 'Friday' },
  { value: 'saturday', label: '周六', labelEn: 'Saturday' }
]

const HOURS = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'))
const DAYS_OF_MONTH = Array.from({ length: 31 }, (_, index) => String(index + 1))

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readType(entry: XmlElement | null): EdlType {
  const typeNode = entry ? childOf(entry, 'type') : null
  for (const type of EDL_TYPES) if (typeNode && childOf(typeNode, type)) return type
  return 'ip'
}

function readRecurring(entry: XmlElement | null, type: EdlType): { recurring: RecurringMode; at: string; dayOfWeek: string; dayOfMonth: string } {
  const defaults = { recurring: 'hourly' as RecurringMode, at: '00', dayOfWeek: 'monday', dayOfMonth: '1' }
  if (type.startsWith('predefined')) return defaults
  const typeNode = entry ? childOf(entry, 'type') : null
  const branch = typeNode ? childOf(typeNode, type) : null
  const recurringNode = branch ? childOf(branch, 'recurring') : null
  if (!recurringNode) return defaults
  for (const option of RECURRING_OPTIONS) {
    const node = childOf(recurringNode, option.id)
    if (!node) continue
    return {
      recurring: option.id,
      at: readText(node, 'at') || '00',
      dayOfWeek: readText(node, 'day-of-week') || 'monday',
      dayOfMonth: readText(node, 'day-of-month') || '1'
    }
  }
  return defaults
}

function applyRecurring(branch: XmlElement, editor: EdlEditor): void {
  if (editor.type.startsWith('predefined')) {
    removeChildren(branch, 'recurring')
    return
  }
  removeChildren(branch, 'recurring')
  const recurring = emptyElement('recurring')
  if (editor.recurring === 'five-minute' || editor.recurring === 'hourly') {
    recurring.children.push(emptyElement(editor.recurring))
  } else if (editor.recurring === 'daily') {
    const daily = emptyElement('daily')
    setText(daily, 'at', editor.at || '00')
    recurring.children.push(daily)
  } else if (editor.recurring === 'weekly') {
    const weekly = emptyElement('weekly')
    setText(weekly, 'day-of-week', editor.dayOfWeek)
    setText(weekly, 'at', editor.at || '00')
    recurring.children.push(weekly)
  } else {
    const monthly = emptyElement('monthly')
    setText(monthly, 'day-of-month', editor.dayOfMonth || '1')
    setText(monthly, 'at', editor.at || '00')
    recurring.children.push(monthly)
  }
  branch.children.push(recurring)
}

function applyEditor(editor: EdlEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  let typeNode = childOf(entry, 'type')
  if (!typeNode) {
    typeNode = emptyElement('type')
    entry.children.push(typeNode)
  }
  let branch = childOf(typeNode, editor.type)
  if (!branch) {
    for (const type of EDL_TYPES) removeChildren(typeNode, type)
    branch = emptyElement(editor.type)
    typeNode.children.push(branch)
  }
  setText(branch, 'url', editor.source.trim())
  setText(branch, 'description', editor.description.trim())
  if (editor.type === 'domain') {
    if (editor.expandDomain) setText(branch, 'expand-domain', 'yes')
    else removeChildren(branch, 'expand-domain')
  } else {
    removeChildren(branch, 'expand-domain')
  }
  applyRecurring(branch, editor)
  return entry
}

function recurringSummary(editor: Pick<EdlEditor, 'type' | 'recurring' | 'at' | 'dayOfWeek' | 'dayOfMonth'>, isEnglish: boolean): string {
  if (editor.type.startsWith('predefined')) return isEnglish ? 'Predefined (no refresh)' : '预定义（不刷新）'
  if (editor.recurring === 'five-minute') return isEnglish ? 'Every 5 minutes' : '每 5 分钟'
  if (editor.recurring === 'hourly') return isEnglish ? 'Hourly' : '每小时'
  if (editor.recurring === 'daily') return isEnglish ? `Daily at ${editor.at}:00` : `每天 ${editor.at}:00`
  if (editor.recurring === 'weekly') {
    const day = WEEKDAYS.find((item) => item.value === editor.dayOfWeek)
    const dayLabel = isEnglish ? day?.labelEn ?? editor.dayOfWeek : day?.label ?? editor.dayOfWeek
    return isEnglish ? `Weekly on ${dayLabel} at ${editor.at}:00` : `每周${dayLabel} ${editor.at}:00`
  }
  return isEnglish ? `Monthly on day ${editor.dayOfMonth} at ${editor.at}:00` : `每月 ${editor.dayOfMonth} 日 ${editor.at}:00`
}

function readEditor(entry: XmlElement): Pick<EdlEditor, 'type' | 'source' | 'description' | 'recurring' | 'at' | 'dayOfWeek' | 'dayOfMonth' | 'expandDomain'> {
  const type = readType(entry)
  const typeNode = childOf(entry, 'type')
  const branch = typeNode ? childOf(typeNode, type) : null
  return {
    type,
    source: readText(branch, 'url'),
    description: readText(branch, 'description'),
    ...readRecurring(entry, type),
    expandDomain: readText(branch, 'expand-domain') === 'yes'
  }
}

function entrySummary(entry: XmlElement, isEnglish: boolean): string {
  return recurringSummary(readEditor(entry), isEnglish)
}

export function ExternalDynamicListsPage(): JSX.Element {
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'external-list' }
    ],
    [vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/external-list`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<EdlEditor | null>(null)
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
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [entry.attributes.name ?? '', data.source, data.description, data.type].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      type: 'ip',
      source: '',
      description: '',
      recurring: 'hourly',
      at: '00',
      dayOfWeek: 'monday',
      dayOfMonth: '1',
      expandDomain: false,
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const data = readEditor(entry)
    setEditor({ isNew: false, originalName: name, name, ...data, entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }

  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 63)
    const data = readEditor(entry)
    setEditor({ isNew: true, originalName: '', name, ...data, entry: null })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<EdlEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this external dynamic list will be lost on close.' : '当前外部动态列表的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a list name.' : '请输入列表名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'List name must be 1–63 letters, numbers, dots, underscores or hyphens.' : '列表名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A list with this name already exists.' : '已存在同名外部动态列表。')
      return
    }
    const source = editor.source.trim()
    if (!editor.type.startsWith('predefined')) {
      if (!source) {
        setFormError(isEnglish ? 'Enter the source URL for this list.' : '请填写列表源地址 URL。')
        return
      }
      if (!/^https?:\/\/\S+$/i.test(source) || source.length > 255) {
        setFormError(isEnglish ? 'Source must be an http(s) URL without spaces (maximum 255 characters).' : '源地址必须是 http(s) 协议、无空格的 URL，最多 255 个字符。')
        return
      }
    }
    if (editor.description.trim().length > 255) {
      setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。')
      return
    }
    if (!editor.type.startsWith('predefined')) {
      if ((editor.recurring === 'daily' || editor.recurring === 'weekly' || editor.recurring === 'monthly') && !/^\d{2}$/.test(editor.at)) {
        setFormError(isEnglish ? 'Select a refresh hour between 00 and 23.' : '请选择 00–23 之间的刷新小时。')
        return
      }
      if (editor.recurring === 'weekly' && !WEEKDAYS.some((day) => day.value === editor.dayOfWeek)) {
        setFormError(isEnglish ? 'Select a weekday for the weekly refresh.' : '请选择每周刷新的星期。')
        return
      }
      if (editor.recurring === 'monthly' && (!/^\d+$/.test(editor.dayOfMonth) || Number(editor.dayOfMonth) < 1 || Number(editor.dayOfMonth) > 31)) {
        setFormError(isEnglish ? 'Day of month must be between 1 and 31.' : '每月刷新日期必须是 1–31。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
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
          ? isEnglish ? `External dynamic list “${name}” created (not yet committed).` : `已创建外部动态列表“${name}”（尚未提交）。`
          : isEnglish ? `External dynamic list “${name}” saved (not yet committed).` : `已保存外部动态列表“${name}”（尚未提交）。`,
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

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete External Dynamic List' : '删除外部动态列表',
      message: isEnglish ? `Delete list “${name}”?` : `确定删除外部动态列表“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Policies or objects referencing this list may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此列表的策略或对象可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete List' : '删除外部动态列表',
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
      notify(isEnglish ? `External dynamic list “${name}” deleted (not yet committed).` : `已删除外部动态列表“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const typeLabel = (type: EdlType): string => {
    const option = TYPE_OPTIONS.find((item) => item.id === type)
    return isEnglish ? option?.labelEn ?? type : option?.label ?? type
  }

  return (
    <div className="page edl-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > External Dynamic Lists' : '对象 > 外部动态列表'}
        title={isEnglish ? 'External Dynamic Lists' : '外部动态列表'}
        description={isEnglish ? 'Define external IP, domain, URL, IMSI or IMEI lists with a source URL and refresh schedule.' : '通过源地址与刷新频率定义外部 IP、域名、URL、IMSI 或 IMEI 列表，供策略与对象引用。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：外部动态列表编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load external dynamic lists: ' : '外部动态列表读取失败：'}
          {error}
          <button type="button" className="text-link edl-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel edl-panel">
        <div className="panel-toolbar edl-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search lists, source URLs or types...' : '搜索列表名称、源地址或类型...'}
          />
          <div className="toolbar-meta edl-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} list(s)` : `共 ${filteredEntries.length} 个列表`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add External Dynamic List' : '新建外部动态列表'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Link2 size={26} />}
            title={query ? (isEnglish ? 'No matching lists' : '没有匹配的列表') : (isEnglish ? 'No external dynamic lists yet' : '还没有外部动态列表')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Choose a list type, enter the source URL and pick how often the firewall refreshes it.'
                  : '选择列表类型，填写源地址并选择刷新频率即可；无需手动拼接重复周期字段。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add External Dynamic List' : '新建外部动态列表'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table edl-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'List Name' : '列表名称'}</th>
                  <th>{isEnglish ? 'Type' : '类型'}</th>
                  <th>{isEnglish ? 'Source' : '源地址'}</th>
                  <th>{isEnglish ? 'Refresh' : '刷新频率'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="edl-name">
                          <span className="edl-icon"><Link2 size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td><Badge tone={data.type.startsWith('predefined') ? 'violet' : 'blue'}>{typeLabel(data.type)}</Badge></td>
                      <td className="edl-source-cell">{data.source ? <code>{data.source}</code> : <span className="muted">—</span>}</td>
                      <td className="edl-refresh-cell"><Clock size={12} /> {entrySummary(entry, isEnglish)}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}>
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
              ? isEnglish ? 'Add External Dynamic List' : '新建外部动态列表'
              : isEnglish ? `Edit “${editor.name}”` : `编辑外部动态列表“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={820}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="edl-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save List' : '保存列表'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="edl-editor">
            <section className="edl-section">
              <div className="edl-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <Field
                label={isEnglish ? 'List Name' : '列表名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 63 characters, for example BLOCKLIST-IP.' : '支持字母、数字、点、下划线和短横线，最多 63 个字符，例如 BLOCKLIST-IP。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={63}
                  placeholder={isEnglish ? 'for example BLOCKLIST-IP' : '例如 BLOCKLIST-IP'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'List Type' : '列表类型'} hint={isEnglish ? 'Choose the external list source type; fields differ by type.' : '选择外部列表类型；不同类型的属性会随类型自动调整。'}>
                <div className="edl-type-grid" role="radiogroup" aria-label={isEnglish ? 'List Type' : '列表类型'}>
                  {TYPE_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={editor.type === option.id}
                      className={`edl-type-card ${editor.type === option.id ? 'is-selected' : ''}`}
                      onClick={() => updateEditor({ type: option.id })}
                    >
                      <span className="edl-radio" aria-hidden="true" />
                      <span>
                        <strong>{isEnglish ? option.labelEn : option.label}</strong>
                        <small>{isEnglish ? option.hintEn : option.hint}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </Field>
            </section>

            <section className="edl-section">
              <div className="edl-section-head"><h3>{isEnglish ? 'Source & Refresh' : '源地址与刷新'}</h3></div>
              <Field
                label={isEnglish ? 'Source URL' : '源地址 URL'}
                required={!editor.type.startsWith('predefined')}
                hint={isEnglish ? 'HTTP(S) URL of the externally hosted list; the firewall downloads it on the schedule below.' : '外部列表的 HTTP(S) 地址；防火墙按下方刷新频率下载该列表。'}
              >
                <TextInput
                  value={editor.source}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={255}
                  placeholder={isEnglish ? 'https://example.com/blocklist.txt' : 'https://example.com/blocklist.txt'}
                  onChange={(event) => updateEditor({ source: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Description (optional)' : '描述（可选）'} hint={isEnglish ? 'Maximum 255 characters.' : '最多 255 个字符，用于说明列表用途。'}>
                <TextInput
                  value={editor.description}
                  maxLength={255}
                  placeholder={isEnglish ? 'Optional description' : '可选说明'}
                  onChange={(event) => updateEditor({ description: event.target.value })}
                />
              </Field>
              {!editor.type.startsWith('predefined') ? (
                <div className="edl-recurring-grid">
                  <Field label={isEnglish ? 'Refresh Frequency' : '刷新频率'}>
                    <SelectInput value={editor.recurring} onChange={(event) => updateEditor({ recurring: event.target.value as RecurringMode })}>
                      {RECURRING_OPTIONS.map((option) => <option key={option.id} value={option.id}>{isEnglish ? option.labelEn : option.label}</option>)}
                    </SelectInput>
                  </Field>
                  {editor.recurring === 'weekly' ? (
                    <Field label={isEnglish ? 'Day of Week' : '星期'}>
                      <SelectInput value={editor.dayOfWeek} onChange={(event) => updateEditor({ dayOfWeek: event.target.value })}>
                        {WEEKDAYS.map((day) => <option key={day.value} value={day.value}>{isEnglish ? day.labelEn : day.label}</option>)}
                      </SelectInput>
                    </Field>
                  ) : null}
                  {editor.recurring === 'monthly' ? (
                    <Field label={isEnglish ? 'Day of Month' : '每月日期'} hint={isEnglish ? '1–31.' : '1–31。'}>
                      <TextInput value={editor.dayOfMonth} inputMode="numeric" maxLength={2} onChange={(event) => updateEditor({ dayOfMonth: event.target.value.replace(/[^\d]/g, '') })} />
                    </Field>
                  ) : null}
                  {editor.recurring === 'daily' || editor.recurring === 'weekly' || editor.recurring === 'monthly' ? (
                    <Field label={isEnglish ? 'Refresh Hour' : '刷新小时'}>
                      <SelectInput value={editor.at} onChange={(event) => updateEditor({ at: event.target.value })}>
                        {HOURS.map((hour) => <option key={hour} value={hour}>{hour}:00</option>)}
                      </SelectInput>
                    </Field>
                  ) : null}
                </div>
              ) : null}
              {editor.type === 'domain' ? (
                <div className="edl-expand-domain">
                  <Checkbox
                    checked={editor.expandDomain}
                    onChange={(event) => updateEditor({ expandDomain: event.target.checked })}
                    label={isEnglish ? 'Expand Domain' : '展开子域名'}
                  />
                  <small>{isEnglish ? 'Expand listed domains to include their subdomains.' : '将列表中的域名展开包含其子域名后再匹配。'}</small>
                </div>
              ) : null}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="edl-editor-note">
              {isEnglish ? 'Authentication, certificate profile and exception lists already configured on an existing list are preserved when editing.' : '编辑已有列表时，已配置的认证、证书配置文件与例外列表会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
