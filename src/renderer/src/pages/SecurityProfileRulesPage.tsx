import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileX,
  Flame,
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
import { uniqueCopyName } from '../lib/copyName'
import { messageOf, unwrap } from '../lib/api'
import { COMMON_APPLICATIONS } from '../lib/constants'
import {
  Badge,
  Button,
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
  Textarea,
  TextInput
} from '../components/ui'
import './SecurityProfileRulesPage.css'

const DEVICE_NAME = 'localhost.localdomain'

type ProfileKind = 'file-blocking' | 'wildfire-analysis'
type DirectionKind = 'upload' | 'download' | 'both'

interface ProfileConfig {
  kind: ProfileKind
  title: string
  titleEn: string
  singular: string
  singularEn: string
  addLabel: string
  addLabelEn: string
  maxNameLength: number
  ruleActionField: 'action' | 'analysis'
  defaultAction: string
  actionOptions: Array<{ value: string; label: string; labelEn: string }>
  actionLabel: string
  actionLabelEn: string
  tone: 'blue' | 'amber'
}

const FILE_TYPES = ['any', 'exe', 'dll', 'pdf', 'zip', 'rar', '7z', 'iso', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'scr', 'bat', 'msi', 'apk', 'elf', 'flash', 'csv', 'js', 'jar']

const DIRECTION_OPTIONS: Array<{ value: DirectionKind; label: string; labelEn: string }> = [
  { value: 'both', label: '双向（上传和下载）', labelEn: 'Both (Upload & Download)' },
  { value: 'upload', label: '仅上传', labelEn: 'Upload Only' },
  { value: 'download', label: '仅下载', labelEn: 'Download Only' }
]

const PROFILE_CONFIGS: Record<ProfileKind, ProfileConfig> = {
  'file-blocking': {
    kind: 'file-blocking',
    title: '文件传送阻止',
    titleEn: 'File Blocking',
    singular: '文件传送阻止配置文件',
    singularEn: 'File Blocking profile',
    addLabel: '新建文件传送阻止配置文件',
    addLabelEn: 'Add File Blocking Profile',
    maxNameLength: 31,
    ruleActionField: 'action',
    defaultAction: 'alert',
    actionOptions: [
      { value: 'alert', label: '仅告警（Alert）', labelEn: 'Alert Only' },
      { value: 'block', label: '阻止（Block）', labelEn: 'Block' },
      { value: 'continue', label: '继续（Continue）', labelEn: 'Continue' }
    ],
    actionLabel: '处理动作',
    actionLabelEn: 'Action',
    tone: 'blue'
  },
  'wildfire-analysis': {
    kind: 'wildfire-analysis',
    title: 'WildFire 分析',
    titleEn: 'WildFire Analysis',
    singular: 'WildFire 分析配置文件',
    singularEn: 'WildFire Analysis profile',
    addLabel: '新建 WildFire 分析配置文件',
    addLabelEn: 'Add WildFire Analysis Profile',
    maxNameLength: 47,
    ruleActionField: 'analysis',
    defaultAction: 'public-cloud',
    actionOptions: [
      { value: 'public-cloud', label: '公有云（Public Cloud）', labelEn: 'Public Cloud' },
      { value: 'private-cloud', label: '私有云（Private Cloud）', labelEn: 'Private Cloud' }
    ],
    actionLabel: '分析位置',
    actionLabelEn: 'Analysis Location',
    tone: 'amber'
  }
}

interface RuleDraft {
  key: string
  name: string
  applications: string[]
  fileTypes: string[]
  direction: DirectionKind
  actionValue: string
  original?: XmlElement
}

interface ProfileEditor {
  kind: ProfileKind
  isNew: boolean
  originalName: string
  name: string
  description: string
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

function configFor(kind: ProfileKind): ProfileConfig {
  return PROFILE_CONFIGS[kind]
}

function normalizeDirection(value: string): DirectionKind {
  return value === 'upload' || value === 'download' ? value : 'both'
}

function readRules(entry: XmlElement | null, config: ProfileConfig, createKey: () => string): RuleDraft[] {
  const rulesNode = entry ? childOf(entry, 'rules') : null
  return (rulesNode?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((rule) => ({
      key: `rule-${createKey()}`,
      name: rule.attributes.name ?? '',
      applications: readMembers(rule, 'application'),
      fileTypes: readMembers(rule, 'file-type'),
      direction: normalizeDirection(readText(rule, 'direction')),
      actionValue: readText(rule, config.ruleActionField) || config.defaultAction,
      original: cloneElement(rule)
    }))
}

function buildRuleElement(rule: RuleDraft, name: string, config: ProfileConfig): XmlElement {
  const entry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name })
  entry.attributes.name = name
  setMembers(entry, 'application', rule.applications)
  setMembers(entry, 'file-type', rule.fileTypes)
  setText(entry, 'direction', rule.direction)
  setText(entry, config.ruleActionField, rule.actionValue)
  return entry
}

function applyProfileEditor(editor: ProfileEditor): XmlElement {
  const config = configFor(editor.kind)
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())
  const existingRules = childOf(entry, 'rules')
  if (editor.rules.length === 0) {
    removeChildren(entry, 'rules')
  } else {
    const rulesNode = existingRules ?? emptyElement('rules')
    rulesNode.children = editor.rules.map((rule, index) =>
      buildRuleElement(rule, rule.name || `rule-${index + 1}`, config)
    )
    if (!existingRules) entry.children.push(rulesNode)
  }
  return entry
}

function summarizeRule(rule: RuleDraft, config: ProfileConfig, isEnglish: boolean): string {
  const apps = rule.applications.length > 0 ? rule.applications.join(' / ') : 'any'
  const files = rule.fileTypes.length > 0 ? rule.fileTypes.join(' / ') : 'any'
  const action = config.actionOptions.find((option) => option.value === rule.actionValue)
  const direction = DIRECTION_OPTIONS.find((option) => option.value === rule.direction)
  return `${apps} × ${files} · ${isEnglish ? direction?.labelEn ?? direction?.value : direction?.label ?? direction?.value} · ${isEnglish ? action?.labelEn ?? action?.value : action?.label ?? action?.value}`
}

function SecurityProfileRulesPage({ kind }: { kind: ProfileKind }): JSX.Element {
  const config = configFor(kind)
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'profiles' },
      { key: kind }
    ],
    [kind, vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/${kind}`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<ProfileEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [quickApplication, setQuickApplication] = useState('any')
  const [quickFileType, setQuickFileType] = useState('any')
  const [quickDirection, setQuickDirection] = useState<DirectionKind>('both')
  const [quickAction, setQuickAction] = useState(config.defaultAction)
  const [quickError, setQuickError] = useState('')

  const nextKey = useCallback((): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, [])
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
  }, [reloadKey, baseXPath, steps])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const rules = readRules(entry, config, () => '0')
      return [entry.attributes.name ?? '', readText(entry, 'description'), ...rules.map((rule) => summarizeRule(rule, config, false))]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    })
  }, [config, entries, query])

  const resetQuick = (): void => {
    setQuickApplication('any')
    setQuickFileType('any')
    setQuickDirection('both')
    setQuickAction(config.defaultAction)
    setQuickError('')
  }

  const openCreate = (): void => {
    setEditor({
      kind,
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      rules: [],
      entry: null
    })
    setDirty(false)
    setFormError('')
    resetQuick()
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      kind,
      isNew: false,
      originalName: name,
      name,
      description: readText(entry, 'description'),
      rules: readRules(entry, config, nextKey),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
    resetQuick()
  }

  const openCopy = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      config.maxNameLength
    )
    setEditor({
      kind,
      isNew: true,
      originalName: '',
      name,
      description: readText(entry, 'description'),
      rules: readRules(entry, config, nextKey),
      entry: null
    })
    setDirty(false)
    setFormError('')
    resetQuick()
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
    const used = new Set(editor.rules.map((rule) => rule.name))
    let index = editor.rules.length + 1
    while (used.has(`rule-${index}`)) index += 1
    const rule: RuleDraft = {
      key: `rule-${nextKey()}`,
      name: `rule-${index}`,
      applications: quickApplication ? [quickApplication] : ['any'],
      fileTypes: quickFileType ? [quickFileType] : ['any'],
      direction: quickDirection,
      actionValue: quickAction || config.defaultAction
    }
    updateEditor({ rules: [...editor.rules, rule] })
    setQuickError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? `Changes to this ${config.singularEn.toLowerCase()} will be lost on close.` : `当前${config.singular}的修改尚未保存，关闭后会丢失。`,
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const validateRuleValues = (values: string[], kindLabel: string): string => {
    for (const value of values) {
      if (!/^[A-Za-z0-9._-]+$/.test(value)) {
        return isEnglish
          ? `${kindLabel} “${value}” contains unsupported characters.`
          : `${kindLabel}“${value}”包含不支持的字符。`
      }
    }
    return ''
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > config.maxNameLength) {
      setFormError(
        isEnglish
          ? `Profile name must be 1–${config.maxNameLength} characters using letters, numbers, ".", "_" or "-".`
          : `配置文件名称需为 1–${config.maxNameLength} 个字符，仅支持字母、数字、点、下划线和短横线。`
      )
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
      if (!rule.name || !/^[A-Za-z0-9._-]+$/.test(rule.name)) {
        setFormError(isEnglish ? 'A generated rule name is invalid. Remove the rule and add it again.' : '内部规则名称无效，请移除该规则后重新添加。')
        return
      }
      if (seenNames.has(rule.name)) {
        setFormError(isEnglish ? 'Duplicate rule detected; remove and re-add the rule.' : '检测到重复规则，请移除后重新添加。')
        return
      }
      seenNames.add(rule.name)
      if (rule.applications.length === 0 || rule.fileTypes.length === 0) {
        setFormError(isEnglish ? 'Each rule needs at least one application and one file type.' : '每条规则至少需要一个应用和一个文件类型。')
        return
      }
      const appProblem = validateRuleValues(rule.applications, isEnglish ? 'Application' : '应用')
      if (appProblem) {
        setFormError(appProblem)
        return
      }
      const fileProblem = validateRuleValues(rule.fileTypes, isEnglish ? 'File type' : '文件类型')
      if (fileProblem) {
        setFormError(fileProblem)
        return
      }
      if (!DIRECTION_OPTIONS.some((option) => option.value === rule.direction)) {
        setFormError(isEnglish ? 'Invalid rule direction.' : '规则方向无效。')
        return
      }
      if (!config.actionOptions.some((option) => option.value === rule.actionValue)) {
        setFormError(isEnglish ? `Invalid ${config.actionLabelEn.toLowerCase()}.` : `无效的${config.actionLabel}。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyProfileEditor({ ...editor, name })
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
          ? isEnglish ? `Profile “${name}” created (not yet committed).` : `已创建配置文件“${name}”（尚未提交）。`
          : isEnglish ? `Profile “${name}” saved (not yet committed).` : `已保存配置文件“${name}”（尚未提交）。`,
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
      title: isEnglish ? `Delete ${config.singularEn}` : `删除${config.singular}`,
      message: isEnglish ? `Delete profile “${name}”?` : `确定删除配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security rules referencing this profile may need to be updated.']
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
      notify(isEnglish ? `Profile “${name}” deleted (not yet committed).` : `已删除配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const applicationOptions = useMemo(() => {
    const values = new Set<string>(['any', ...COMMON_APPLICATIONS])
    for (const entry of entries) {
      for (const rule of readRules(entry, config, () => '0')) {
        for (const app of rule.applications) values.add(app)
      }
    }
    if (editor) for (const rule of editor.rules) for (const app of rule.applications) values.add(app)
    return [...values]
  }, [config, editor, entries])

  const fileTypeOptions = useMemo(() => {
    const values = new Set<string>(FILE_TYPES)
    for (const entry of entries) {
      for (const rule of readRules(entry, config, () => '0')) {
        for (const type of rule.fileTypes) values.add(type)
      }
    }
    if (editor) for (const rule of editor.rules) for (const type of rule.fileTypes) values.add(type)
    return [...values]
  }, [config, editor, entries])

  const actionLabel = (value: string): string => {
    const option = config.actionOptions.find((item) => item.value === value)
    return isEnglish ? option?.labelEn ?? value : option?.label ?? value
  }

  const directionLabel = (value: DirectionKind): string => {
    const option = DIRECTION_OPTIONS.find((item) => item.value === value)
    return isEnglish ? option?.labelEn ?? value : option?.label ?? value
  }

  const Icon = kind === 'file-blocking' ? FileX : Flame

  return (
    <div className="page security-profile-rules-page">
      <PageHeader
        eyebrow={isEnglish ? `Objects > Security Profiles > ${config.titleEn}` : `对象 > 安全配置文件 > ${config.title}`}
        title={isEnglish ? config.titleEn : config.title}
        description={
          isEnglish
            ? kind === 'file-blocking'
              ? 'Create file blocking profiles with application/file-type rules and direction-aware actions.'
              : 'Create WildFire analysis profiles to forward matching file types to the public or private cloud.'
            : kind === 'file-blocking'
              ? '按应用、文件类型、方向与动作配置文件传送阻止规则；名称与规则由系统按规范校验。'
              : '按应用、文件类型与方向配置 WildFire 分析规则，并选择公有云或私有云分析位置。'
        }
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：配置文件编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? `Failed to load ${config.titleEn}: ` : `${config.title}读取失败：`}
          {error}
          <button type="button" className="text-link security-profile-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel security-profile-panel">
        <div className="panel-toolbar security-profile-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? `Search ${config.titleEn} profiles...` : `搜索${config.title}配置文件...`}
          />
          <div className="toolbar-meta security-profile-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? config.addLabelEn : config.addLabel}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Icon size={26} />}
            title={
              query
                ? isEnglish ? 'No matching profiles' : '没有匹配的配置文件'
                : isEnglish ? `No ${config.titleEn} profiles yet` : `还没有${config.title}配置文件`
            }
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile and add rules by choosing applications, file types, direction and action.'
                  : '新建配置文件后，通过选择应用、文件类型、方向和动作添加规则，无需输入内部规则名或 API 字段。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? config.addLabelEn : config.addLabel}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table security-profile-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Description' : '描述'}</th>
                  <th>{isEnglish ? 'Rules' : '规则'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const description = readText(entry, 'description')
                  const rules = readRules(entry, config, () => '0')
                  return (
                    <tr key={name}>
                      <td>
                        <div className="security-profile-name">
                          <span className={`security-profile-icon is-${config.tone}`}><Icon size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td className="security-profile-desc">{description || <span className="muted">—</span>}</td>
                      <td>
                        {rules.length > 0 ? (
                          <div className="security-profile-rule-summary">
                            <Badge tone={`${config.tone}`}>{isEnglish ? `${rules.length} rule(s)` : `${rules.length} 条规则`}</Badge>
                            <span>{summarizeRule(rules[0], config, isEnglish)}</span>
                            {rules.length > 1 ? <small>+{rules.length - 1} {isEnglish ? 'more' : '条更多'}</small> : null}
                          </div>
                        ) : (
                          <span className="muted">{isEnglish ? 'No rules' : '没有规则'}</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => openCopy(entry)} disabled={offline || loading}>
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
              ? isEnglish ? `Add ${config.singularEn}` : `添加${config.singular}`
              : isEnglish ? `Edit “${editor.name}”` : `编辑${config.singular}“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={1080}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="security-profile-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Profile' : '保存配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="security-profile-editor">
            <section className="security-profile-section">
              <div className="security-profile-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <div className="security-profile-basic-grid">
                <Field
                  label={isEnglish ? 'Profile Name' : '配置文件名称'}
                  required
                  hint={isEnglish ? `Letters, numbers, ".", "_" and "-" are allowed; maximum ${config.maxNameLength} characters.` : `支持字母、数字、点、下划线和短横线，最多 ${config.maxNameLength} 个字符；请使用便于识别的名称，例如 BLOCK-EXE。`}
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={config.maxNameLength}
                    placeholder={kind === 'file-blocking' ? (isEnglish ? 'for example BLOCK-EXE' : '例如 BLOCK-EXE') : (isEnglish ? 'for example WF-OFFICE' : '例如 WF-OFFICE')}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Description (optional)' : '描述（可选）'} hint={isEnglish ? 'Maximum 255 characters.' : '最多 255 个字符，用于说明该配置文件的用途。'}>
                  <Textarea
                    rows={2}
                    value={editor.description}
                    maxLength={255}
                    placeholder={isEnglish ? 'Optional description' : '可选说明'}
                    onChange={(event) => updateEditor({ description: event.target.value })}
                  />
                </Field>
              </div>
            </section>

            <section className="security-profile-section">
              <div className="security-profile-section-head">
                <div>
                  <h3>{isEnglish ? 'Rules' : '规则列表'}</h3>
                  <p>
                    {isEnglish
                      ? `${editor.rules.length} rule(s). Rule names are generated automatically; choose applications, file types, direction and ${config.actionLabelEn.toLowerCase()} below.`
                      : `共 ${editor.rules.length} 条规则；规则名称由系统自动生成，只需选择应用、文件类型、方向与${config.actionLabel}。`}
                  </p>
                </div>
              </div>

              <div className="security-profile-quick-add">
                <div className="security-profile-quick-label"><Plus size={13} /> {isEnglish ? 'Quick Add Rule' : '快速添加规则'}</div>
                <div className="security-profile-quick-fields">
                  <SelectInput value={quickApplication} onChange={(event) => setQuickApplication(event.target.value)} aria-label={isEnglish ? 'Application' : '应用'}>
                    {commonApplicationValues.map((app) => (
                      <option key={app} value={app}>{app}</option>
                    ))}
                  </SelectInput>
                  <SelectInput value={quickFileType} onChange={(event) => setQuickFileType(event.target.value)} aria-label={isEnglish ? 'File Type' : '文件类型'}>
                    {FILE_TYPES.map((type) => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </SelectInput>
                  <SelectInput value={quickDirection} onChange={(event) => setQuickDirection(event.target.value as DirectionKind)} aria-label={isEnglish ? 'Direction' : '方向'}>
                    {DIRECTION_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>
                    ))}
                  </SelectInput>
                  <SelectInput value={quickAction} onChange={(event) => setQuickAction(event.target.value)} aria-label={isEnglish ? config.actionLabelEn : config.actionLabel}>
                    {config.actionOptions.map((option) => (
                      <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>
                    ))}
                  </SelectInput>
                  <Button variant="primary" icon={<Plus size={14} />} onClick={quickAddRule}>
                    {isEnglish ? 'Add Rule' : '添加规则'}
                  </Button>
                </div>
                <div className="security-profile-quick-hint">
                  {isEnglish ? 'After adding, you can select multiple applications or file types in the table below.' : '添加后可在下方表格中多选应用或文件类型，并可调整方向与动作。'}
                </div>
                {quickError ? <Notice tone="danger">{quickError}</Notice> : null}
              </div>

              {editor.rules.length === 0 ? (
                <div className="security-profile-empty-note">{isEnglish ? 'No rules yet. Use Quick Add Rule above to create the first rule.' : '还没有规则。可在上方快速添加第一条规则，然后在表格中细调应用与文件类型。'}</div>
              ) : (
                <div className="security-profile-rule-wrap">
                  <table className="security-profile-rule-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? '#' : '序号'}</th>
                        <th>{isEnglish ? 'Application(s)' : '应用程序'}</th>
                        <th>{isEnglish ? 'File Type(s)' : '文件类型'}</th>
                        <th>{isEnglish ? 'Direction' : '方向'}</th>
                        <th>{isEnglish ? config.actionLabelEn : config.actionLabel}</th>
                        <th aria-label={isEnglish ? 'Remove' : '移除'} />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.rules.map((rule, index) => (
                        <tr key={rule.key}>
                          <td><span className="security-profile-rule-index">{index + 1}</span></td>
                          <td>
                            <MultiSelect
                              value={rule.applications}
                              onChange={(next) => updateRule(rule.key, { applications: next })}
                              options={applicationOptions}
                              allowCustom
                              placeholder={isEnglish ? 'Select applications' : '选择应用'}
                            />
                          </td>
                          <td>
                            <MultiSelect
                              value={rule.fileTypes}
                              onChange={(next) => updateRule(rule.key, { fileTypes: next })}
                              options={fileTypeOptions}
                              allowCustom
                              placeholder={isEnglish ? 'Select file types' : '选择文件类型'}
                            />
                          </td>
                          <td>
                            <SelectInput
                              value={rule.direction}
                              aria-label={isEnglish ? 'Direction' : '方向'}
                              onChange={(event) => updateRule(rule.key, { direction: event.target.value as DirectionKind })}
                            >
                              {DIRECTION_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>
                              ))}
                            </SelectInput>
                          </td>
                          <td>
                            <SelectInput
                              value={rule.actionValue}
                              aria-label={isEnglish ? config.actionLabelEn : config.actionLabel}
                              onChange={(event) => updateRule(rule.key, { actionValue: event.target.value })}
                            >
                              {config.actionOptions.map((option) => (
                                <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>
                              ))}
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
                <div className="security-profile-rule-hint">
                  {isEnglish ? `Rule summary: ${editor.rules.length} rule(s). ` : `规则摘要：共 ${editor.rules.length} 条。 `}
                  {editor.rules
                    .slice(0, 2)
                    .map((rule) =>
                      isEnglish
                        ? `${rule.applications.join('/')} × ${rule.fileTypes.join('/')} → ${actionLabel(rule.actionValue)}`
                        : `${rule.applications.join('/')} × ${rule.fileTypes.join('/')} → ${actionLabel(rule.actionValue)}（${directionLabel(rule.direction)}）`
                    )
                    .join(isEnglish ? '; ' : '；')}
                  {editor.rules.length > 2 ? (isEnglish ? ' …' : ' 等') : ''}
                </div>
              ) : null}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="security-profile-editor-note">
              {isEnglish ? 'Rule names are generated internally (rule-1, rule-2, …); advanced fields are preserved when editing an existing profile.' : '规则内部名称自动生成（rule-1、rule-2…）；编辑已有配置文件时，本页未展示的高级字段会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}

const commonApplicationValues = [...new Set(['any', ...COMMON_APPLICATIONS])]

export function FileBlockingProfilesPage(): JSX.Element {
  return <SecurityProfileRulesPage kind="file-blocking" />
}

export function WildfireAnalysisProfilesPage(): JSX.Element {
  return <SecurityProfileRulesPage kind="wildfire-analysis" />
}
