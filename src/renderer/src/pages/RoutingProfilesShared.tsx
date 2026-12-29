import type { JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, FileDown, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
  Textarea,
  TextInput
} from '../components/ui'
import './RoutingProfilesPage.css'

/* -------------------------------------------------------------------------- */
/* Field + scope definitions shared by the dedicated protocol pages           */
/* -------------------------------------------------------------------------- */

export type ProfileFieldKind = 'text' | 'password' | 'int' | 'bool' | 'enum'

export interface ProfileFieldOption {
  value: string
  en: string
  zh: string
}

export interface ProfileField {
  path: string[]
  en: string
  zh: string
  kind?: ProfileFieldKind
  def: string
  min?: number
  max?: number
  optional?: boolean
  secret?: boolean
  multiline?: boolean
  maxLength?: number
  options?: ProfileFieldOption[]
  hintEn?: string
  hintZh?: string
  placeholderEn?: string
  placeholderZh?: string
  span?: 1 | 2
}

export interface ProfileTableRow {
  key: string
  en: string
  zh: string
}

export interface ProfileTableColumn {
  key: string
  en: string
  zh: string
}

export interface ProfileSection {
  id: string
  en: string
  zh: string
  descriptionEn?: string
  descriptionZh?: string
  fields: ProfileField[]
  /** Render the section as a nested protocol table instead of a two-column grid. */
  table?: {
    rows: ProfileTableRow[]
    columns: ProfileTableColumn[]
  }
}

export interface ProfileScopeConfig {
  sections: ProfileSection[]
  /** Field keys (dotted XML paths) shown in the list summary column. */
  summaryFields?: string[]
}

export interface RoutingProfilePageConfig {
  descriptionEn: string
  descriptionZh: string
  csvFilename: string
  icon: ReactNode
  scopes: Record<string, ProfileScopeConfig>
}

export interface TimedFieldOptions {
  secret?: boolean
  multiline?: boolean
  maxLength?: number
  hintEn?: string
  hintZh?: string
  placeholderEn?: string
  placeholderZh?: string
}

export const TYPE_OPTIONS: ProfileFieldOption[] = [
  { value: 'type-1', en: 'Type-1', zh: '类型 1' },
  { value: 'type-2', en: 'Type-2', zh: '类型 2' }
]

export function boolField(key: string, en: string, zh: string, def = 'no'): ProfileField {
  return { path: key.split('.'), en, zh, def, kind: 'bool', min: 0, max: 1 }
}

export function intField(
  key: string,
  en: string,
  zh: string,
  def: string,
  optional = false,
  min = 0,
  max = 2147483647
): ProfileField {
  return { path: key.split('.'), en, zh, def, kind: 'int', optional, min, max }
}

export function textField(key: string, en: string, zh: string, options: TimedFieldOptions = {}): ProfileField {
  return {
    path: key.split('.'),
    en,
    zh,
    def: '',
    kind: options.secret ? 'password' : 'text',
    optional: true,
    secret: options.secret,
    multiline: options.multiline,
    maxLength: options.maxLength,
    hintEn: options.hintEn,
    hintZh: options.hintZh,
    placeholderEn: options.placeholderEn,
    placeholderZh: options.placeholderZh
  }
}

export function enumField(
  key: string,
  en: string,
  zh: string,
  def: string,
  options: ProfileFieldOption[]
): ProfileField {
  return { path: key.split('.'), en, zh, def, kind: 'enum', options }
}

export interface RedistProtocolDefinition {
  key: string
  en: string
  zh: string
  metricType?: boolean
  always?: boolean
  routeMap?: boolean
}

export function redistributionFields(
  prefix: string,
  protocols: RedistProtocolDefinition[]
): ProfileField[] {
  const out: ProfileField[] = []
  for (const protocol of protocols) {
    const base = prefix ? `${prefix}.${protocol.key}` : protocol.key
    out.push(boolField(`${base}.enable`, `${protocol.en} Enable`, `${protocol.zh}启用`, 'yes'))
    if (protocol.always) {
      out.push(boolField(`${base}.always`, `${protocol.en} Always`, `${protocol.zh}始终`, 'yes'))
    }
    out.push(intField(`${base}.metric`, `${protocol.en} Metric`, `${protocol.zh}度量`, '', true, 0, 65535))
    if (protocol.metricType) {
      out.push(
        enumField(
          `${base}.metric-type`,
          `${protocol.en} Metric-Type`,
          `${protocol.zh}度量类型`,
          'type-2',
          TYPE_OPTIONS
        )
      )
    }
    if (protocol.routeMap) {
      out.push(textField(`${base}.route-map`, `${protocol.en} Route-Map`, `${protocol.zh}路由映射`))
    }
  }
  return out
}

/* -------------------------------------------------------------------------- */
/* XML helpers: read/write known leaves and keep unknown XML intact            */
/* -------------------------------------------------------------------------- */

export type ProfileValues = Record<string, string>

export function fieldKey(field: ProfileField): string {
  return field.path.join('.')
}

function readPath(node: XmlElement | null | undefined, path: string[]): XmlElement | null {
  let current: XmlElement | null | undefined = node
  for (const tag of path) {
    current = current?.children.find((child) => child.tag === tag) ?? null
    if (!current) return null
  }
  return current ?? null
}

export function readLeaf(node: XmlElement | null | undefined, path: string[]): string {
  return readPath(node, path)?.text?.trim() ?? ''
}

/**
 * Update one known leaf. Existing attributes and unknown siblings survive;
 * only the target tag at the end of the path is rewritten. An empty value
 * removes the leaf and any wrapper nodes that become completely empty.
 */
export function setLeaf(entry: XmlElement, path: string[], value: string): void {
  if (path.length === 0) return
  const trail: XmlElement[] = [entry]
  let current = entry
  for (const tag of path.slice(0, -1)) {
    let next = current.children.find((child) => child.tag === tag)
    if (!next) {
      next = emptyElement(tag)
      current.children.push(next)
    }
    current = next
    trail.push(current)
  }
  const tag = path[path.length - 1]
  const existing = current.children.find((child) => child.tag === tag) ?? null
  current.children = current.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (trimmed !== '') {
    const leaf = existing ?? emptyElement(tag)
    leaf.text = trimmed
    current.children.push(leaf)
    return
  }
  for (let index = trail.length - 1; index >= 1; index -= 1) {
    const node = trail[index]
    const parent = trail[index - 1]
    if (
      node.children.length === 0 &&
      node.text.trim() === '' &&
      Object.keys(node.attributes).length === 0
    ) {
      parent.children = parent.children.filter((child) => child !== node)
    } else {
      break
    }
  }
}

export function readValues(entry: XmlElement, fields: ProfileField[]): ProfileValues {
  const values: ProfileValues = {}
  for (const field of fields) {
    const key = fieldKey(field)
    const raw = readLeaf(entry, field.path)
    if (field.kind === 'bool') {
      values[key] = raw === 'yes' ? 'yes' : raw === 'no' ? 'no' : field.def === 'yes' ? 'yes' : 'no'
    } else if (field.secret) {
      values[key] = ''
    } else {
      values[key] = raw || field.def
    }
  }
  return values
}

export function defaultValues(fields: ProfileField[]): ProfileValues {
  const values: ProfileValues = {}
  for (const field of fields) values[fieldKey(field)] = field.secret ? '' : field.def
  return values
}

export function applyValues(entry: XmlElement, fields: ProfileField[], values: ProfileValues): void {
  for (const field of fields) {
    const key = fieldKey(field)
    const raw = (values[key] ?? '').trim()
    if (field.kind === 'bool') {
      setLeaf(entry, field.path, raw === 'yes' ? 'yes' : 'no')
    } else if (field.secret && raw === '') {
      continue
    } else if (field.kind === 'int') {
      if (raw === '') setLeaf(entry, field.path, field.optional ? '' : field.def)
      else setLeaf(entry, field.path, raw)
    } else {
      setLeaf(entry, field.path, raw)
    }
  }
}

interface FieldValidationError {
  field: ProfileField
  message: string
}

function validateValues(
  fields: ProfileField[],
  values: ProfileValues,
  isEnglish: boolean
): FieldValidationError | null {
  for (const field of fields) {
    const value = (values[fieldKey(field)] ?? '').trim()
    if (field.secret && value === '') continue
    if (field.kind === 'bool' || field.kind === 'text' || field.kind === 'password') continue
    if (field.kind === 'enum') {
      if (value !== '' && field.options && !field.options.some((option) => option.value === value)) {
        return {
          field,
          message: isEnglish ? `${field.en} has an invalid value.` : `${field.zh}取值无效。`
        }
      }
      continue
    }
    if (value === '' && field.optional) continue
    const min = field.min ?? 0
    const max = field.max ?? 2147483647
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
      return {
        field,
        message: isEnglish
          ? `${field.en} must be within the allowed range (${min}–${max}).`
          : `${field.zh}数值超出允许范围（${min}–${max}）。`
      }
    }
  }
  return null
}

function scopeFields(scope: ProfileScopeConfig): ProfileField[] {
  return scope.sections.flatMap((section) => section.fields)
}

/* -------------------------------------------------------------------------- */
/* List panel + editor                                                        */
/* -------------------------------------------------------------------------- */

interface ProfileEditor {
  isNew: boolean
  originalName: string
  name: string
  values: ProfileValues
  entry: XmlElement | null
}

interface ProfileListPanelProps {
  scopeLabel: string
  steps: PathStep[]
  scope: ProfileScopeConfig
  icon: ReactNode
  csvFilename: string
}

function ProfileListPanel({
  scopeLabel,
  steps,
  scope,
  icon,
  csvFilename
}: ProfileListPanelProps): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const fields = useMemo(() => scopeFields(scope), [scope])
  const fieldByKey = useMemo(
    () => new Map(fields.map((field) => [fieldKey(field), field])),
    [fields]
  )
  const baseXPath = useMemo(
    () =>
      `/config${steps
        .map((step) => `/${step.key}${step.name !== undefined ? `[@name='${step.name}']` : ''}`)
        .join('')}`,
    [steps]
  )
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ProfileEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [activeSection, setActiveSection] = useState(0)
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
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, {
        numeric: true
      })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const values = readValues(entry, fields)
      const haystack = [
        entry.attributes.name ?? '',
        ...fields.map((field) => {
          if (field.secret) return readLeaf(entry, field.path) ? 'configured' : ''
          return values[fieldKey(field)] ?? ''
        })
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(needle)
    })
  }, [entries, fields, query])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      values: defaultValues(fields),
      entry: null
    })
    setActiveSection(0)
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      values: readValues(entry, fields),
      entry: cloneElement(entry)
    })
    setActiveSection(0)
    setDirty(false)
    setFormError('')
  }

  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      63
    )
    setEditor({
      isNew: true,
      originalName: '',
      name,
      values: readValues(entry, fields),
      // Keep the cloned entry so unknown children and the shared secret survive.
      entry: cloneElement(entry)
    })
    setActiveSection(0)
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<ProfileEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateValue = (key: string, value: string): void => {
    setEditor((current) =>
      current ? { ...current, values: { ...current.values, [key]: value } } : current
    )
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? `Changes to this ${scopeLabel} profile will be lost on close.`
          : `当前${scopeLabel}的修改尚未保存，关闭后会丢失。`,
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
      setFormError(
        isEnglish
          ? 'The name may contain up to 63 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 63 个字符，仅支持字母、数字、点、下划线和连字符。'
      )
      return
    }
    const exists = entries.some((entry) => {
      const existingName = entry.attributes.name ?? ''
      if (!editor.isNew && existingName === editor.originalName) return false
      return existingName.toLowerCase() === name.toLowerCase()
    })
    if (exists) {
      setFormError(
        isEnglish
          ? `A profile named “${name}” already exists.`
          : `已存在同名配置文件“${name}”。`
      )
      return
    }
    const invalid = validateValues(fields, editor.values, isEnglish)
    if (invalid) {
      const sectionIndex = scope.sections.findIndex((section) =>
        section.fields.some((field) => fieldKey(field) === fieldKey(invalid.field))
      )
      if (sectionIndex >= 0) setActiveSection(sectionIndex)
      setFormError(invalid.message)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = editor.isNew
        ? editor.entry
          ? cloneElement(editor.entry)
          : emptyElement('entry', { name })
        : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
      entry.attributes.name = name
      applyValues(entry, fields, editor.values)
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
          ? isEnglish
            ? `Profile “${name}” created in ${scopeLabel} (not yet committed).`
            : `已在${scopeLabel}中创建配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `Profile “${name}” saved in ${scopeLabel} (not yet committed).`
            : `已保存${scopeLabel}中的配置文件“${name}”（尚未提交）。`,
        'success'
      )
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
      title: isEnglish ? `Delete ${scopeLabel}` : `删除${scopeLabel}`,
      message: isEnglish
        ? `Delete profile “${name}” from ${scopeLabel}?`
        : `确定从${scopeLabel}中删除配置文件“${name}”吗？`,
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
      details: isEnglish
        ? [
            'Deletion is written to the candidate configuration and takes effect after commit.',
            'Routing protocol instances referencing this profile may be affected.'
          ]
        : ['删除会写入候选配置，提交后生效。', '引用此配置文件的路由协议实例可能受到影响。'],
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
      notify(
        isEnglish
          ? `Profile “${name}” deleted (not yet committed).`
          : `已删除配置文件“${name}”（尚未提交）。`,
        'success'
      )
      setSelectedKeys((current) => current.filter((key) => key !== name))
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const selectedEntries = useMemo(
    () => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')),
    [entries, selectedKeys]
  )

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    const names = selectedEntries.map((entry) => entry.attributes.name ?? '')
    const ok = await confirm({
      title: isEnglish ? `Delete ${scopeLabel}` : `删除${scopeLabel}`,
      message:
        names.length === 1
          ? isEnglish
            ? `Delete profile “${names[0]}” from ${scopeLabel}?`
            : `确定从${scopeLabel}中删除配置文件“${names[0]}”吗？`
          : isEnglish
            ? `Delete ${names.length} selected profiles from ${scopeLabel}?`
            : `确定从${scopeLabel}中删除选中的 ${names.length} 个配置文件吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const name of names) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(
        isEnglish
          ? `${names.length} profile(s) deleted from ${scopeLabel} (not yet committed).`
          : `已从${scopeLabel}删除 ${names.length} 个配置文件（尚未提交）。`,
        'success'
      )
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    } finally {
      setSelectedKeys([])
      reload()
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', ...fields.map((field) => (isEnglish ? field.en : field.zh))]
    const lines = filteredEntries.map((entry) => {
      const values = readValues(entry, fields)
      return [entry.attributes.name ?? '', ...fields.map((field) => values[fieldKey(field)] ?? '')].map(
        (value) => `"${String(value).replace(/"/g, '""')}"`
      )
    })
    const blob = new Blob([[header.join(','), ...lines.join('\r\n')].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = csvFilename
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const toggleSelection = (name: string, checked: boolean): void => {
    setSelectedKeys((current) =>
      checked ? (current.includes(name) ? current : [...current, name]) : current.filter((key) => key !== name)
    )
  }

  const allFilteredSelected =
    filteredEntries.length > 0 &&
    filteredEntries.every((entry) => selectedKeys.includes(entry.attributes.name ?? ''))

  const toggleAllFiltered = (checked: boolean): void => {
    setSelectedKeys((current) => {
      const filteredNames = filteredEntries.map((entry) => entry.attributes.name ?? '')
      if (checked) return Array.from(new Set([...current, ...filteredNames]))
      return current.filter((key) => !filteredNames.includes(key))
    })
  }

  const labelOf = (field: ProfileField): string => (isEnglish ? field.en : field.zh)

  const optionLabel = (field: ProfileField, value: string): string => {
    const option = field.options?.find((item) => item.value === value)
    if (!option) return value
    return isEnglish ? option.en : option.zh
  }

  const summaryText = (field: ProfileField, entry: XmlElement): string => {
    const values = readValues(entry, fields)
    if (field.secret) return readLeaf(entry, field.path) ? (isEnglish ? 'Configured' : '已配置') : isEnglish ? 'Not set' : '未设置'
    if (field.kind === 'bool') {
      return values[fieldKey(field)] === 'yes' ? (isEnglish ? 'Yes' : '是') : isEnglish ? 'No' : '否'
    }
    if (field.kind === 'enum') return optionLabel(field, values[fieldKey(field)] ?? '')
    const value = values[fieldKey(field)] ?? ''
    return value || '—'
  }

  const renderSummary = (entry: XmlElement): JSX.Element => {
    const summaryKeys =
      scope.summaryFields && scope.summaryFields.length > 0
        ? scope.summaryFields
        : fields.slice(0, 6).map((field) => fieldKey(field))
    const items = summaryKeys
      .map((key) => fieldByKey.get(key))
      .filter((field): field is ProfileField => Boolean(field))
    return (
      <div className="rprofile-summary">
        {items.map((field) => (
          <span className="rprofile-summary-item" key={fieldKey(field)}>
            <em>{labelOf(field)}</em>
            {summaryText(field, entry)}
          </span>
        ))}
      </div>
    )
  }

  const hintFor = (field: ProfileField): string | undefined => {
    if (field.kind === 'int') {
      const min = field.min ?? 0
      const max = field.max ?? 2147483647
      const base = `${min}–${max}${
        field.def ? (isEnglish ? `; default ${field.def}.` : `，默认 ${field.def}。`) : ''
      }`
      if (field.hintEn || field.hintZh) {
        const extra = isEnglish ? field.hintEn ?? '' : field.hintZh ?? ''
        return extra ? `${extra} ${base}` : base
      }
      return base
    }
    if (field.secret) {
      const existing = Boolean(editor?.entry && readLeaf(editor.entry, field.path))
      if (existing) {
        return isEnglish ? 'A value is set; leave blank to keep it.' : '已设置；留空保持当前值。'
      }
    }
    return isEnglish ? field.hintEn : field.hintZh
  }

  const renderControl = (field: ProfileField, inTable: boolean): JSX.Element => {
    const key = fieldKey(field)
    const value = editor?.values[key] ?? ''
    const label = labelOf(field)
    const cellClass = inTable ? 'rprofile-cell-input' : undefined
    if (field.kind === 'bool') {
      return (
        <Checkbox
          checked={value === 'yes'}
          label={inTable ? undefined : label}
          aria-label={inTable ? label : undefined}
          onChange={(event) => updateValue(key, event.target.checked ? 'yes' : 'no')}
        />
      )
    }
    if (field.kind === 'enum') {
      return (
        <SelectInput
          value={value}
          aria-label={label}
          className={cellClass}
          onChange={(event) => updateValue(key, event.target.value)}
        >
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {isEnglish ? option.en : option.zh}
            </option>
          ))}
        </SelectInput>
      )
    }
    if (field.kind === 'password' || field.secret) {
      const existing = Boolean(editor?.entry && readLeaf(editor.entry, field.path))
      return (
        <TextInput
          type="password"
          value={value}
          className={cellClass}
          maxLength={field.maxLength ?? 1023}
          spellCheck={false}
          autoComplete="new-password"
          aria-label={label}
          placeholder={
            existing
              ? isEnglish
                ? 'Set; leave blank to keep current value'
                : '已设置；留空保持当前值'
              : isEnglish
                ? field.placeholderEn
                : field.placeholderZh
          }
          onChange={(event) => updateValue(key, event.target.value)}
        />
      )
    }
    if (field.kind === 'int') {
      return (
        <TextInput
          value={value}
          className={cellClass}
          inputMode="numeric"
          aria-label={label}
          placeholder={field.optional ? (isEnglish ? 'Optional' : '可选') : undefined}
          onChange={(event) => updateValue(key, event.target.value.replace(/[^\d]/g, ''))}
        />
      )
    }
    if (field.multiline) {
      return (
        <Textarea
          value={value}
          className={cellClass}
          rows={2}
          maxLength={field.maxLength ?? 1023}
          aria-label={label}
          spellCheck={false}
          placeholder={isEnglish ? field.placeholderEn : field.placeholderZh}
          onChange={(event) => updateValue(key, event.target.value)}
        />
      )
    }
    return (
      <TextInput
        value={value}
        className={cellClass}
        maxLength={field.maxLength ?? 1023}
        spellCheck={false}
        autoComplete="off"
        aria-label={label}
        placeholder={isEnglish ? field.placeholderEn : field.placeholderZh}
        onChange={(event) => updateValue(key, event.target.value)}
      />
    )
  }

  const renderField = (field: ProfileField): JSX.Element => {
    if (field.kind === 'bool') {
      return (
        <div className={`rprofile-bool ${field.span === 2 ? 'rprofile-field-span' : ''}`} key={fieldKey(field)}>
          {renderControl(field, false)}
        </div>
      )
    }
    return (
      <Field
        key={fieldKey(field)}
        label={labelOf(field)}
        hint={hintFor(field)}
        className={field.span === 2 ? 'rprofile-field-span' : ''}
      >
        {renderControl(field, false)}
      </Field>
    )
  }

  const activeSectionDef = scope.sections[Math.min(activeSection, Math.max(scope.sections.length - 1, 0))]
  const activeTable = activeSectionDef?.table

  return (
    <section className="panel rprofile-panel">
      <div className="panel-toolbar rprofile-toolbar">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={isEnglish ? `Search ${scopeLabel}...` : `搜索${scopeLabel}...`}
        />
        <div className="toolbar-meta rprofile-toolbar-meta">
          <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
          <IconButton
            label={isEnglish ? 'Refresh' : '刷新'}
            onClick={reload}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
          </IconButton>
          {selectedEntries.length > 0 ? (
            <Button
              variant="danger"
              size="sm"
              icon={<Trash2 size={14} />}
              disabled={offline || loading}
              onClick={() => void deleteSelected()}
            >
              {isEnglish ? `Delete Selected (${selectedEntries.length})` : `删除所选（${selectedEntries.length}）`}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            icon={<FileDown size={14} />}
            disabled={filteredEntries.length === 0}
            onClick={exportCsv}
          >
            {isEnglish ? 'Export CSV' : '导出 CSV'}
          </Button>
          <Button
            variant="primary"
            icon={<Plus size={15} />}
            onClick={openCreate}
            disabled={offline || loading}
          >
            {isEnglish ? `Add ${scopeLabel}` : `新建${scopeLabel}`}
          </Button>
        </div>
      </div>

      {error ? (
        <Notice tone="danger">
          {isEnglish ? `Failed to load ${scopeLabel}: ` : `${scopeLabel}读取失败：`}
          {error}
          <button type="button" className="text-link rprofile-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      {loading ? (
        <SkeletonRows rows={5} />
      ) : filteredEntries.length === 0 ? (
        <EmptyState
          icon={icon}
          title={
            query
              ? isEnglish
                ? 'No matching profiles'
                : '没有匹配的配置文件'
              : isEnglish
                ? `No ${scopeLabel} yet`
                : `还没有${scopeLabel}`
          }
          description={
            query
              ? isEnglish
                ? 'Try another search keyword.'
                : '请尝试调整搜索关键词。'
              : isEnglish
                ? 'Create a profile by filling in the protocol settings; defaults and ranges follow the local PAN-OS schema.'
                : '新建配置文件时填写协议参数，默认值与允许范围来自本地 PAN-OS schema。'
          }
          action={
            query ? (
              <Button variant="secondary" onClick={() => setQuery('')}>
                {isEnglish ? 'Clear Search' : '清除搜索'}
              </Button>
            ) : (
              <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                {isEnglish ? `Add ${scopeLabel}` : `新建${scopeLabel}`}
              </Button>
            )
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table rprofile-table">
            <thead>
              <tr>
                <th className="rprofile-col-select">
                  <Checkbox
                    checked={allFilteredSelected}
                    aria-label={isEnglish ? 'Select all profiles' : '全选配置文件'}
                    onChange={(event) => toggleAllFiltered(event.target.checked)}
                  />
                </th>
                <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                <th>{isEnglish ? 'Values' : '参数摘要'}</th>
                <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntries.map((entry) => {
                const name = entry.attributes.name ?? ''
                const selected = selectedKeys.includes(name)
                return (
                  <tr key={name}>
                    <td className="rprofile-col-select">
                      <Checkbox
                        checked={selected}
                        aria-label={isEnglish ? `Select ${name}` : `选择 ${name}`}
                        onChange={(event) => toggleSelection(name, event.target.checked)}
                      />
                    </td>
                    <td>
                      <div className="rprofile-name">
                        <span className="rprofile-name-icon">{icon}</span>
                        <button
                          type="button"
                          className="rprofile-name-link"
                          title={name}
                          onClick={() => openEdit(entry)}
                        >
                          {name}
                        </button>
                      </div>
                    </td>
                    <td>{renderSummary(entry)}</td>
                    <td className="col-actions">
                      <div className="row-actions">
                        <IconButton
                          label={isEnglish ? `Copy ${name}` : `复制 ${name}`}
                          onClick={() => copyEntry(entry)}
                          disabled={offline || loading}
                        >
                          <Copy size={15} />
                        </IconButton>
                        <IconButton
                          label={isEnglish ? `Edit ${name}` : `编辑 ${name}`}
                          onClick={() => openEdit(entry)}
                          disabled={loading}
                        >
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton
                          label={isEnglish ? `Delete ${name}` : `删除 ${name}`}
                          tone="danger"
                          onClick={() => void removeEntry(entry)}
                          disabled={offline || loading}
                        >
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

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? `Add ${scopeLabel}`
                : `新建${scopeLabel}`
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={820}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="rprofile-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save Profile' : '保存配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="rprofile-editor">
            <section className="rprofile-section">
              <div className="rprofile-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <div className="rprofile-grid">
                <Field
                  label={isEnglish ? 'Profile Name' : '配置文件名称'}
                  required
                  className="rprofile-field-span"
                  hint={
                    isEnglish
                      ? 'Up to 63 letters, numbers, ".", "_" and "-".'
                      : '最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
                  }
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={63}
                    placeholder={isEnglish ? 'for example OSPF-TIMER' : '例如 OSPF-TIMER'}
                    aria-label="profile-name"
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
              </div>
            </section>

            {scope.sections.length > 1 ? (
              <div
                className="rprofile-subtabs"
                role="tablist"
                aria-label={isEnglish ? 'Profile sections' : '配置文件分区'}
              >
                {scope.sections.map((section, index) => (
                  <button
                    key={section.id}
                    type="button"
                    role="tab"
                    aria-selected={index === activeSection}
                    className={`rprofile-subtab ${index === activeSection ? 'is-active' : ''}`}
                    onClick={() => setActiveSection(index)}
                  >
                    <span>{isEnglish ? section.en : section.zh}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {activeSectionDef ? (
              <section className="rprofile-section" key={activeSectionDef.id}>
                <div className="rprofile-section-head">
                  <h3>{isEnglish ? activeSectionDef.en : activeSectionDef.zh}</h3>
                  {activeSectionDef.descriptionEn || activeSectionDef.descriptionZh ? (
                    <p>{isEnglish ? activeSectionDef.descriptionEn : activeSectionDef.descriptionZh}</p>
                  ) : null}
                </div>
                {activeTable ? (
                  <div className="table-wrap">
                    <table className="data-table rprofile-nested-table">
                      <thead>
                        <tr>
                          <th>{isEnglish ? 'Protocol' : '协议'}</th>
                          {activeTable.columns.map((column) => (
                            <th key={column.key}>{isEnglish ? column.en : column.zh}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activeTable.rows.map((row) => (
                          <tr key={row.key}>
                            <td className="rprofile-cell-row">{isEnglish ? row.en : row.zh}</td>
                            {activeTable.columns.map((column) => {
                              const cellKey = `${row.key}.${column.key}`
                              const cellField = fieldByKey.get(cellKey)
                              return (
                                <td key={cellKey}>
                                  {cellField ? (
                                    renderControl(cellField, true)
                                  ) : (
                                    <span className="rprofile-muted">—</span>
                                  )}
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="rprofile-grid">{activeSectionDef.fields.map((field) => renderField(field))}</div>
                )}
              </section>
            ) : null}

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="rprofile-editor-note">
              {isEnglish
                ? 'Unknown fields on existing profiles are preserved when editing; only the candidate configuration is changed and nothing is committed automatically.'
                : '编辑已有配置文件时会保留未展示的字段；仅修改候选配置，不会自动提交。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Page shell: header + protocol tabs + active profile list                   */
/* -------------------------------------------------------------------------- */

export function RoutingProfilesPageBase({
  pageId,
  config
}: {
  pageId: string
  config: RoutingProfilePageConfig
}): JSX.Element {
  const { language, offline, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const page = useMemo(() => findWebUiPage(pageId), [pageId])
  const scopes = useMemo(() => {
    if (!page?.scopes) return []
    return page.scopes.map((scope) => ({
      label: isEnglish ? scope.label : scope.labelZh || scope.label,
      schema: scope.schema,
      steps: schemaPathToSteps(scope.schema, vsysName)
    }))
  }, [isEnglish, page, vsysName])
  const [selected, setSelected] = useState(0)
  useEffect(() => {
    setSelected(0)
  }, [pageId])
  const active = scopes[Math.min(selected, Math.max(scopes.length - 1, 0))]

  if (!page || !active) {
    return (
      <div className="page rprofile-page">
        <Notice tone="warning">
          {isEnglish ? `Unsupported routing profile page: ${pageId}` : `不支持的路由配置文件页面：${pageId}`}
        </Notice>
      </div>
    )
  }

  const activeConfig = config.scopes[active.schema]
  return (
    <div className="page rprofile-page">
      <PageHeader
        eyebrow={isEnglish ? page.path : page.pathZh}
        title={isEnglish ? page.title : page.titleZh}
        description={isEnglish ? config.descriptionEn : config.descriptionZh}
        actions={<Badge tone="blue">Web UI</Badge>}
      />
      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {scopes.length > 1 ? (
        <div
          className="rprofile-tabs"
          role="tablist"
          aria-label={isEnglish ? 'Routing profile sections' : '路由配置文件页签'}
        >
          {scopes.map((scope, index) => {
            const isActive = index === selected
            return (
              <button
                key={`${pageId}-${scope.schema}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`rprofile-tab ${isActive ? 'is-active' : ''}`}
                onClick={() => setSelected(index)}
              >
                <span>{scope.label}</span>
                {isActive ? <span className="rprofile-tab-mark">•</span> : null}
              </button>
            )
          })}
        </div>
      ) : null}
      <div role="tabpanel" aria-label={active.label}>
        {activeConfig && active.steps ? (
          <ProfileListPanel
            key={`${pageId}:${active.schema}`}
            scopeLabel={active.label}
            steps={active.steps}
            scope={activeConfig}
            icon={config.icon}
            csvFilename={config.csvFilename}
          />
        ) : (
          <Notice tone="warning">
            {isEnglish
              ? 'This section has no dedicated field definition yet.'
              : '该页签尚未配置专用字段定义。'}
          </Notice>
        )}
      </div>
    </div>
  )
}
