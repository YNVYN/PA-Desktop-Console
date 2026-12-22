import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Database,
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
import { COMMON_APPLICATIONS } from '../lib/constants'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './DataFilteringProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME_LENGTH = 64
const FILE_TYPES = ['any', 'exe', 'dll', 'pdf', 'zip', 'rar', '7z', 'iso', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'scr', 'bat', 'msi', 'apk', 'elf', 'flash', 'csv', 'js', 'jar']
const COMMON_APP_OPTIONS = [...new Set(['any', ...COMMON_APPLICATIONS])]
const DIRECTIONS: Array<{ value: 'both' | 'upload' | 'download'; label: string; labelEn: string }> = [
  { value: 'both', label: '双向（上传和下载）', labelEn: 'Both (Upload & Download)' },
  { value: 'upload', label: '仅上传', labelEn: 'Upload Only' },
  { value: 'download', label: '仅下载', labelEn: 'Download Only' }
]
const LOG_SEVERITIES: Array<{ value: string; label: string; labelEn: string }> = [
  { value: 'informational', label: '信息（informational）', labelEn: 'Informational' },
  { value: 'low', label: '低（low）', labelEn: 'Low' },
  { value: 'medium', label: '中（medium）', labelEn: 'Medium' },
  { value: 'high', label: '高（high）', labelEn: 'High' },
  { value: 'critical', label: '严重（critical）', labelEn: 'Critical' }
]

interface RuleDraft {
  key: string
  name: string
  dataObject: string
  applications: string[]
  fileTypes: string[]
  direction: 'both' | 'upload' | 'download'
  alertThreshold: string
  blockThreshold: string
  logSeverity: string
  original?: XmlElement
}

interface ProfileEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  dataCapture: boolean
  rules: RuleDraft[]
  entry: XmlElement | null
}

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

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  const node = parent ? childOf(parent, tag) : null
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function setMembers(parent: XmlElement, tag: string, values: string[]): void {
  removeChildren(parent, tag)
  if (values.length === 0) return
  const node = emptyElement(tag)
  for (const value of values) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}

function normalizeDirection(value: string): 'both' | 'upload' | 'download' {
  return value === 'upload' || value === 'download' ? value : 'both'
}

function readRules(entry: XmlElement | null, createKey: () => string): RuleDraft[] {
  const rulesNode = entry ? childOf(entry, 'rules') : null
  return (rulesNode?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((rule) => ({
      key: `rule-${createKey()}`,
      name: rule.attributes.name ?? '',
      dataObject: readText(rule, 'data-object'),
      applications: readMembers(rule, 'application'),
      fileTypes: readMembers(rule, 'file-type'),
      direction: normalizeDirection(readText(rule, 'direction')),
      alertThreshold: readText(rule, 'alert-threshold') || '1',
      blockThreshold: readText(rule, 'block-threshold') || '1',
      logSeverity: readText(rule, 'log-severity') || 'informational',
      original: cloneElement(rule)
    }))
}

function buildRuleElement(rule: RuleDraft, name: string): XmlElement {
  const entry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name })
  entry.attributes.name = name
  setText(entry, 'data-object', rule.dataObject)
  setMembers(entry, 'application', rule.applications)
  setMembers(entry, 'file-type', rule.fileTypes)
  setText(entry, 'direction', rule.direction)
  setText(entry, 'alert-threshold', rule.alertThreshold)
  setText(entry, 'block-threshold', rule.blockThreshold)
  setText(entry, 'log-severity', rule.logSeverity)
  return entry
}

function applyProfile(editor: ProfileEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())
  if (editor.dataCapture) setText(entry, 'data-capture', 'yes')
  else removeChildren(entry, 'data-capture')
  const existingRules = childOf(entry, 'rules')
  if (editor.rules.length === 0) removeChildren(entry, 'rules')
  else {
    const rulesNode = existingRules ?? emptyElement('rules')
    rulesNode.children = editor.rules.map((rule, index) => buildRuleElement(rule, rule.name || `rule-${index + 1}`))
    if (!existingRules) entry.children.push(rulesNode)
  }
  return entry
}

function actionLabel(rule: RuleDraft, dataObjectLabels: Record<string, string>, isEnglish: boolean): string {
  const app = rule.applications.join(' / ') || 'any'
  const file = rule.fileTypes.join(' / ') || 'any'
  const direction = DIRECTIONS.find((item) => item.value === rule.direction)
  const dirLabel = isEnglish ? direction?.labelEn ?? direction?.value : direction?.label ?? direction?.value
  const objectLabel = dataObjectLabels[rule.dataObject] ?? rule.dataObject
  return `${objectLabel || '—'} · ${app} × ${file} · ${dirLabel} · 告警 ${rule.alertThreshold} / 阻止 ${rule.blockThreshold}`
}

export function DataFilteringProfilesPage(): JSX.Element {
  const { session, offline, language, notify, confirm, navigate } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'profiles' },
      { key: 'data-filtering' }
    ],
    [vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/data-filtering`
  const dataObjectXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/data-objects`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [dataObjects, setDataObjects] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<ProfileEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [quickObject, setQuickObject] = useState('')
  const [quickApplication, setQuickApplication] = useState('any')
  const [quickFileType, setQuickFileType] = useState('any')
  const [quickDirection, setQuickDirection] = useState<'both' | 'upload' | 'download'>('both')
  const [quickAlert, setQuickAlert] = useState('1')
  const [quickBlock, setQuickBlock] = useState('1')
  const [quickSeverity, setQuickSeverity] = useState('informational')

  const nextKey = useCallback((): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, [])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [profileResult, objectResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: dataObjectXPath })).catch((objectError) => {
            if (isMissingNodeError(objectError)) return { raw: '' } as { raw: string }
            throw objectError
          })
        ])
        if (cancelled) return
        const profileNode = parseConfigResponse(profileResult.raw, steps)
        setEntries(
          (profileNode?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        const objectSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsys },
          { key: 'profiles' },
          { key: 'data-objects' }
        ]
        const objectNode = parseConfigResponse(objectResult.raw, objectSteps)
        const names = (objectNode?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((child) => child.attributes.name)
          .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        setDataObjects(names)
        setQuickObject((current) => current || names[0] || '')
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
  }, [baseXPath, dataObjectXPath, reloadKey, steps, vsys])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const rules = readRules(entry, () => '0')
      return [
        entry.attributes.name ?? '',
        readText(entry, 'description'),
        ...rules.map((rule) => `${rule.dataObject} ${rule.applications.join(' ')} ${rule.fileTypes.join(' ')}`)
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const availableObjects = useMemo(() => {
    const known = new Set(dataObjects)
    const extras = editor ? editor.rules.map((rule) => rule.dataObject).filter((name) => name && !known.has(name)) : []
    return Array.from(new Set([...dataObjects, ...extras])).sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
  }, [dataObjects, editor])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      dataCapture: false,
      rules: [],
      entry: null
    })
    setDirty(false)
    setFormError('')
    setQuickObject(dataObjects[0] ?? '')
    setQuickApplication('any')
    setQuickFileType('any')
    setQuickDirection('both')
    setQuickAlert('1')
    setQuickBlock('1')
    setQuickSeverity('informational')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const rules = readRules(entry, nextKey)
    setEditor({
      isNew: false,
      originalName: name,
      name,
      description: readText(entry, 'description'),
      dataCapture: readText(entry, 'data-capture') === 'yes',
      rules,
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
    setQuickObject(dataObjects[0] ?? rules[0]?.dataObject ?? '')
    setQuickApplication('any')
    setQuickFileType('any')
    setQuickDirection('both')
    setQuickAlert('1')
    setQuickBlock('1')
    setQuickSeverity('informational')
  }

  const copyProfile = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      MAX_NAME_LENGTH
    )
    const rules = readRules(entry, nextKey)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      description: readText(entry, 'description'),
      dataCapture: readText(entry, 'data-capture') === 'yes',
      rules,
      entry: null
    })
    setDirty(false)
    setFormError('')
    setQuickObject(dataObjects[0] ?? rules[0]?.dataObject ?? '')
  }

  const updateEditor = (patch: Partial<ProfileEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateRule = (key: string, patch: Partial<RuleDraft>): void => {
    if (!editor) return
    updateEditor({ rules: editor.rules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeRule = (key: string): void => {
    if (!editor) return
    updateEditor({ rules: editor.rules.filter((rule) => rule.key !== key) })
  }

  const quickAddRule = (): void => {
    if (!editor) return
    if (!quickObject) {
      setFormError(isEnglish ? 'Select a data object first, or create one under Data Patterns.' : '请先选择数据对象；如设备上还没有数据对象，请先到“数据模式”页面创建。')
      return
    }
    const used = new Set(editor.rules.map((rule) => rule.name))
    let index = editor.rules.length + 1
    while (used.has(`rule-${index}`)) index += 1
    const rule: RuleDraft = {
      key: `rule-${nextKey()}`,
      name: `rule-${index}`,
      dataObject: quickObject,
      applications: [quickApplication || 'any'],
      fileTypes: [quickFileType || 'any'],
      direction: quickDirection,
      alertThreshold: quickAlert || '1',
      blockThreshold: quickBlock || '1',
      logSeverity: quickSeverity || 'informational'
    }
    updateEditor({ rules: [...editor.rules, rule] })
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this data filtering profile will be lost on close.' : '当前数据过滤配置文件的修改尚未保存，关闭后会丢失。',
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
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > MAX_NAME_LENGTH) {
      setFormError(isEnglish ? `Profile name must be 1–${MAX_NAME_LENGTH} letters, numbers, dots, underscores or hyphens.` : `配置文件名称需为 1–${MAX_NAME_LENGTH} 个字符，仅支持字母、数字、点、下划线和短横线。`)
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。')
      return
    }
    if (editor.description.trim().length > 255) {
      setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。')
      return
    }
    const seenNames = new Set<string>()
    for (const rule of editor.rules) {
      if (!rule.name || !/^[A-Za-z0-9._-]+$/.test(rule.name) || seenNames.has(rule.name)) {
        setFormError(isEnglish ? 'Duplicate or invalid internal rule name; remove and re-add the rule.' : '内部规则名称重复或无效，请移除该规则后重新添加。')
        return
      }
      seenNames.add(rule.name)
      if (!rule.dataObject) {
        setFormError(isEnglish ? 'Every rule needs a data object.' : '每条规则都需要选择数据对象。')
        return
      }
      if (!availableObjects.includes(rule.dataObject)) {
        setFormError(isEnglish ? `Data object “${rule.dataObject}” is not available on this device.` : `数据对象“${rule.dataObject}”在当前设备上不存在。`)
        return
      }
      if (rule.applications.length === 0 || rule.fileTypes.length === 0) {
        setFormError(isEnglish ? 'Each rule needs at least one application and one file type.' : '每条规则至少需要一个应用和一个文件类型。')
        return
      }
      for (const [field, value] of [['alertThreshold', rule.alertThreshold], ['blockThreshold', rule.blockThreshold]] as const) {
        if (!/^\d+$/.test(value) || Number(value) < 0 || Number(value) > 65535) {
          setFormError(isEnglish ? `Alert and block thresholds must be integers between 0 and 65535 (${field}).` : '告警阈值与阻止阈值必须是 0–65535 的整数。')
          return
        }
      }
      if (!DIRECTIONS.some((item) => item.value === rule.direction) || !LOG_SEVERITIES.some((item) => item.value === rule.logSeverity)) {
        setFormError(isEnglish ? 'Invalid rule direction or log severity.' : '规则方向或日志级别无效。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyProfile({ ...editor, name })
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
          ? isEnglish ? `Data filtering profile “${name}” created (not yet committed).` : `已创建数据过滤配置文件“${name}”（尚未提交）。`
          : isEnglish ? `Data filtering profile “${name}” saved (not yet committed).` : `已保存数据过滤配置文件“${name}”（尚未提交）。`,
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

  const removeProfile = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete Data Filtering Profile' : '删除数据过滤配置文件',
      message: isEnglish ? `Delete profile “${name}”?` : `确定删除数据过滤配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security policies referencing this profile may need to be updated.']
        : ['删除会写入候选配置，提交后生效。', '引用此配置文件的安全策略可能需要同步调整。'],
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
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
      notify(isEnglish ? `Data filtering profile “${name}” deleted (not yet committed).` : `已删除数据过滤配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const directionLabel = (value: string): string => {
    const direction = DIRECTIONS.find((item) => item.value === value)
    return isEnglish ? direction?.labelEn ?? value : direction?.label ?? value
  }

  const profileSummary = (entry: XmlElement): string => {
    const rules = readRules(entry, () => '0')
    if (rules.length === 0) return isEnglish ? 'No rules' : '没有规则'
    return rules.slice(0, 2).map((rule) => actionLabel(rule, {}, isEnglish)).join(isEnglish ? '; ' : '；')
  }

  return (
    <div className="page data-filtering-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Security Profiles > Data Filtering' : '对象 > 安全配置文件 > 数据过滤'}
        title={isEnglish ? 'Data Filtering' : '数据过滤'}
        description={isEnglish ? 'Detect sensitive data by data object and application, with per-rule thresholds, direction and log severity.' : '基于数据对象、应用与文件类型配置敏感数据检测规则，并设置方向、告警/阻止阈值与日志级别。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：数据过滤编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load data filtering profiles: ' : '数据过滤配置文件读取失败：'}
          {error}
          <button type="button" className="text-link data-filtering-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel data-filtering-panel">
        <div className="panel-toolbar data-filtering-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search data filtering profiles...' : '搜索数据过滤配置文件...'}
          />
          <div className="toolbar-meta data-filtering-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Data Filtering Profile' : '新建数据过滤配置文件'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Database size={26} />}
            title={query ? (isEnglish ? 'No matching profiles' : '没有匹配的配置文件') : (isEnglish ? 'No data filtering profiles yet' : '还没有数据过滤配置文件')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : dataObjects.length === 0
                  ? isEnglish
                    ? 'Data filtering rules reference data patterns. Create a data pattern first under Objects > Custom Objects > Data Patterns.'
                    : '数据过滤规则需要引用数据模式。请先在「对象 > 自定义对象 > 数据模式」创建数据对象，再回到这里添加规则。'
                  : isEnglish
                    ? 'Create a profile and add rules by choosing a data object, application, file type and thresholds.'
                    : '新建配置文件后，选择已有数据对象、应用、文件类型与阈值即可添加规则，无需输入内部规则名称。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : dataObjects.length === 0 ? (
                <Button variant="secondary" onClick={() => navigate('webui:objects/custom-objects/data-patterns')}>
                  {isEnglish ? 'Go to Data Patterns' : '前往数据模式'}
                </Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Data Filtering Profile' : '新建数据过滤配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table data-filtering-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Description' : '描述'}</th>
                  <th>{isEnglish ? 'Rules' : '规则摘要'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const rules = readRules(entry, () => '0')
                  return (
                    <tr key={name}>
                      <td>
                        <div className="data-filtering-name">
                          <span className="data-filtering-icon"><Database size={16} /></span>
                          <span>
                            <strong>{name}</strong>
                            {readText(entry, 'data-capture') === 'yes' ? <small>{isEnglish ? 'Data capture enabled' : '已启用数据捕获'}</small> : null}
                          </span>
                        </div>
                      </td>
                      <td className="data-filtering-desc">{readText(entry, 'description') || <span className="muted">—</span>}</td>
                      <td>
                        {rules.length > 0 ? (
                          <div className="data-filtering-summary">
                            <Badge tone="violet">{isEnglish ? `${rules.length} rule(s)` : `${rules.length} 条规则`}</Badge>
                            <span>{profileSummary(entry)}</span>
                            {rules.length > 2 ? <small>+{rules.length - 2}</small> : null}
                          </div>
                        ) : (
                          <span className="muted">{isEnglish ? 'No rules' : '没有规则'}</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyProfile(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeProfile(entry)} disabled={offline || loading}>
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
              ? isEnglish ? 'Add Data Filtering Profile' : '新建数据过滤配置文件'
              : isEnglish ? `Edit “${editor.name}”` : `编辑数据过滤配置文件“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={1120}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="data-filtering-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Data Filtering Profile' : '保存数据过滤配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="data-filtering-editor">
            <section className="data-filtering-section">
              <div className="data-filtering-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <div className="data-filtering-basic-grid">
                <Field
                  label={isEnglish ? 'Profile Name' : '配置文件名称'}
                  required
                  hint={isEnglish ? `Letters, numbers, ".", "_" and "-" are allowed; maximum ${MAX_NAME_LENGTH} characters.` : `支持字母、数字、点、下划线和短横线，最多 ${MAX_NAME_LENGTH} 个字符；建议使用便于识别的名称，例如 DATA-OUTBOUND。`}
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={MAX_NAME_LENGTH}
                    placeholder={isEnglish ? 'for example DATA-OUTBOUND' : '例如 DATA-OUTBOUND'}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Description (optional)' : '描述（可选）'} hint={isEnglish ? 'Maximum 255 characters.' : '最多 255 个字符，用于说明该配置文件的用途。'}>
                  <TextInput
                    value={editor.description}
                    maxLength={255}
                    placeholder={isEnglish ? 'Optional description' : '可选说明'}
                    onChange={(event) => updateEditor({ description: event.target.value })}
                  />
                </Field>
              </div>
              <div className="data-filtering-capture">
                <Checkbox
                  checked={editor.dataCapture}
                  onChange={(event) => updateEditor({ dataCapture: event.target.checked })}
                  label={isEnglish ? 'Enable Data Capture' : '启用数据捕获'}
                />
                <small>{isEnglish ? 'Capture matched content snippets in threat logs where supported.' : '在支持的情况下将命中的内容片段记录到威胁日志，便于审计。'}</small>
              </div>
              {availableObjects.length === 0 ? (
                <Notice tone="warning">
                  {isEnglish ? 'No data objects are configured yet. ' : '当前设备还没有数据对象。'}
                  <button type="button" className="text-link data-filtering-inline-link" onClick={() => navigate('webui:objects/custom-objects/data-patterns')}>
                    {isEnglish ? 'Create a data pattern first' : '前往数据模式创建'}
                  </button>
                </Notice>
              ) : null}
            </section>

            <section className="data-filtering-section">
              <div className="data-filtering-section-head">
                <div>
                  <h3>{isEnglish ? 'Filtering Rules' : '过滤规则'}</h3>
                  <p>{isEnglish ? `${editor.rules.length} rule(s); rule names are generated automatically. Choose the data object, application, file type and thresholds.` : `共 ${editor.rules.length} 条规则；规则名称由系统自动生成，只需选择数据对象、应用、文件类型与阈值。`}</p>
                </div>
              </div>

              <div className="data-filtering-quick-add">
                <div className="data-filtering-quick-label"><Plus size={13} /> {isEnglish ? 'Quick Add Rule' : '快速添加规则'}</div>
                <div className="data-filtering-quick-fields">
                  <SelectInput value={quickObject} onChange={(event) => setQuickObject(event.target.value)} aria-label={isEnglish ? 'Data object' : '数据对象'} disabled={availableObjects.length === 0}>
                    {availableObjects.length === 0 ? <option value="">{isEnglish ? 'No data object' : '暂无数据对象'}</option> : null}
                    {availableObjects.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                  <SelectInput value={quickApplication} onChange={(event) => setQuickApplication(event.target.value)} aria-label={isEnglish ? 'Application' : '应用'}>
                    {COMMON_APP_OPTIONS.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                  <SelectInput value={quickFileType} onChange={(event) => setQuickFileType(event.target.value)} aria-label={isEnglish ? 'File type' : '文件类型'}>
                    {FILE_TYPES.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                  <SelectInput value={quickDirection} onChange={(event) => setQuickDirection(event.target.value as 'both' | 'upload' | 'download')} aria-label={isEnglish ? 'Direction' : '方向'}>
                    {DIRECTIONS.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.labelEn : item.label}</option>)}
                  </SelectInput>
                  <TextInput value={quickAlert} inputMode="numeric" placeholder={isEnglish ? 'Alert' : '告警'} aria-label={isEnglish ? 'Alert threshold' : '告警阈值'} onChange={(event) => setQuickAlert(event.target.value.replace(/[^\d]/g, ''))} />
                  <TextInput value={quickBlock} inputMode="numeric" placeholder={isEnglish ? 'Block' : '阻止'} aria-label={isEnglish ? 'Block threshold' : '阻止阈值'} onChange={(event) => setQuickBlock(event.target.value.replace(/[^\d]/g, ''))} />
                  <SelectInput value={quickSeverity} onChange={(event) => setQuickSeverity(event.target.value)} aria-label={isEnglish ? 'Log severity' : '日志级别'}>
                    {LOG_SEVERITIES.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.labelEn : item.label}</option>)}
                  </SelectInput>
                  <Button variant="primary" icon={<Plus size={14} />} onClick={quickAddRule} disabled={availableObjects.length === 0}>
                    {isEnglish ? 'Add Rule' : '添加规则'}
                  </Button>
                </div>
                <div className="data-filtering-quick-hint">
                  {isEnglish ? 'After adding, select multiple applications or file types and edit thresholds or severity inline in the table below.' : '添加后可在下方表格中多选应用或文件类型，并直接修改阈值、方向与日志级别。'}
                </div>
              </div>

              {editor.rules.length === 0 ? (
                <div className="data-filtering-empty-note">{isEnglish ? 'No rules yet. Use Quick Add Rule above to create the first rule.' : '还没有规则。可在上方快速添加第一条规则，然后在表格中细化应用与文件类型。'}</div>
              ) : (
                <div className="data-filtering-rule-wrap">
                  <table className="data-filtering-rule-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? '#' : '序号'}</th>
                        <th>{isEnglish ? 'Data Object' : '数据对象'}</th>
                        <th>{isEnglish ? 'Application(s)' : '应用程序'}</th>
                        <th>{isEnglish ? 'File Type(s)' : '文件类型'}</th>
                        <th>{isEnglish ? 'Direction' : '方向'}</th>
                        <th>{isEnglish ? 'Alert' : '告警阈值'}</th>
                        <th>{isEnglish ? 'Block' : '阻止阈值'}</th>
                        <th>{isEnglish ? 'Log Severity' : '日志级别'}</th>
                        <th aria-label={isEnglish ? 'Remove' : '移除'} />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.rules.map((rule, index) => (
                        <tr key={rule.key}>
                          <td><span className="data-filtering-rule-index">{index + 1}</span></td>
                          <td>
                            <SelectInput value={rule.dataObject} aria-label={isEnglish ? 'Data object' : '数据对象'} onChange={(event) => updateRule(rule.key, { dataObject: event.target.value })}>
                              {rule.dataObject && !availableObjects.includes(rule.dataObject) ? <option value={rule.dataObject}>{rule.dataObject}</option> : null}
                              {availableObjects.map((name) => <option key={name} value={name}>{name}</option>)}
                            </SelectInput>
                          </td>
                          <td>
                            <MultiSelect
                              value={rule.applications}
                              onChange={(values) => updateRule(rule.key, { applications: values })}
                              options={COMMON_APP_OPTIONS}
                              allowCustom
                              placeholder={isEnglish ? 'Select applications' : '选择应用'}
                            />
                          </td>
                          <td>
                            <MultiSelect
                              value={rule.fileTypes}
                              onChange={(values) => updateRule(rule.key, { fileTypes: values })}
                              options={FILE_TYPES}
                              allowCustom
                              placeholder={isEnglish ? 'Select file types' : '选择文件类型'}
                            />
                          </td>
                          <td>
                            <SelectInput value={rule.direction} aria-label={isEnglish ? 'Direction' : '方向'} onChange={(event) => updateRule(rule.key, { direction: event.target.value as 'both' | 'upload' | 'download' })}>
                              {DIRECTIONS.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.labelEn : item.label}</option>)}
                            </SelectInput>
                          </td>
                          <td>
                            <TextInput value={rule.alertThreshold} inputMode="numeric" aria-label={isEnglish ? 'Alert threshold' : '告警阈值'} onChange={(event) => updateRule(rule.key, { alertThreshold: event.target.value.replace(/[^\d]/g, '') })} />
                          </td>
                          <td>
                            <TextInput value={rule.blockThreshold} inputMode="numeric" aria-label={isEnglish ? 'Block threshold' : '阻止阈值'} onChange={(event) => updateRule(rule.key, { blockThreshold: event.target.value.replace(/[^\d]/g, '') })} />
                          </td>
                          <td>
                            <SelectInput value={rule.logSeverity} aria-label={isEnglish ? 'Log severity' : '日志级别'} onChange={(event) => updateRule(rule.key, { logSeverity: event.target.value })}>
                              {LOG_SEVERITIES.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.labelEn : item.label}</option>)}
                            </SelectInput>
                          </td>
                          <td>
                            <IconButton label={isEnglish ? 'Remove rule' : '移除规则'} tone="danger" onClick={() => removeRule(rule.key)}>
                              <Trash2 size={14} />
                            </IconButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {editor.rules.length > 0 ? (
                <div className="data-filtering-rule-hint">
                  {isEnglish ? `${editor.rules.length} rule(s). ` : `共 ${editor.rules.length} 条规则。`}
                  {editor.rules.slice(0, 2).map((rule) => `${rule.dataObject} × ${rule.applications.join('/')} × ${rule.fileTypes.join('/')} → ${directionLabel(rule.direction)}`).join(isEnglish ? '; ' : '；')}
                </div>
              ) : null}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="data-filtering-editor-note">
              {isEnglish ? 'Data objects are references to existing data patterns; advanced fields not shown are preserved when editing.' : '数据对象引用已有数据模式；编辑已有配置文件时，本页未展示的高级字段会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
