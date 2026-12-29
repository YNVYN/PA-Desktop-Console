import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  FileText,
  Pencil,
  Plus,
  RefreshCw,
  Search,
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
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './DataPatternsPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const FILE_PROPERTIES: Record<string, Array<{ name: string; label: string }>> = {
  docx: [
    { name: 'panav-rsp-office-dlp-author', label: 'Author' },
    { name: 'panav-rsp-office-dlp-category', label: 'Category' },
    { name: 'panav-rsp-office-dlp-description', label: 'Description/Comments' },
    { name: 'panav-rsp-office-dlp-keywords', label: 'Keywords/Tags' },
    { name: 'panav-rsp-office-dlp-subject', label: 'Subject' },
    { name: 'panav-rsp-office-dlp-title', label: 'Title' },
    { name: 'panav-rsp-office-dlp-titus-sensitivity', label: 'Sensitivity' },
    { name: 'panav-rsp-office-dlp-titus-classification', label: 'Classification' },
    { name: 'panav-rsp-office-dlp-titus-guid', label: 'TITUS GUID' },
    { name: 'panav-rsp-office-dlp-msip-label', label: 'Microsoft MIP Label' }
  ],
  pptx: [
    { name: 'panav-rsp-office-dlp-author', label: 'Author' },
    { name: 'panav-rsp-office-dlp-category', label: 'Category' },
    { name: 'panav-rsp-office-dlp-description', label: 'Description/Comments' },
    { name: 'panav-rsp-office-dlp-keywords', label: 'Keywords/Tags' },
    { name: 'panav-rsp-office-dlp-subject', label: 'Subject' },
    { name: 'panav-rsp-office-dlp-title', label: 'Title' },
    { name: 'panav-rsp-office-dlp-titus-sensitivity', label: 'Sensitivity' },
    { name: 'panav-rsp-office-dlp-titus-classification', label: 'Classification' },
    { name: 'panav-rsp-office-dlp-titus-guid', label: 'TITUS GUID' },
    { name: 'panav-rsp-office-dlp-msip-label', label: 'Microsoft MIP Label' }
  ],
  xlsx: [
    { name: 'panav-rsp-office-dlp-author', label: 'Author' },
    { name: 'panav-rsp-office-dlp-category', label: 'Category' },
    { name: 'panav-rsp-office-dlp-description', label: 'Description/Comments' },
    { name: 'panav-rsp-office-dlp-keywords', label: 'Keywords/Tags' },
    { name: 'panav-rsp-office-dlp-subject', label: 'Subject' },
    { name: 'panav-rsp-office-dlp-title', label: 'Title' },
    { name: 'panav-rsp-office-dlp-titus-sensitivity', label: 'Sensitivity' },
    { name: 'panav-rsp-office-dlp-titus-classification', label: 'Classification' },
    { name: 'panav-rsp-office-dlp-titus-guid', label: 'TITUS GUID' },
    { name: 'panav-rsp-office-dlp-msip-label', label: 'Microsoft MIP Label' }
  ],
  rtf: [
    { name: 'panav-rsp-rtf-dlp-author', label: 'Author' },
    { name: 'panav-rsp-rtf-dlp-category', label: 'Category' },
    { name: 'panav-rsp-rtf-dlp-description', label: 'Description/Comments' },
    { name: 'panav-rsp-rtf-dlp-keywords', label: 'Keywords/Tags' },
    { name: 'panav-rsp-rtf-dlp-subject', label: 'Subject' },
    { name: 'panav-rsp-rtf-dlp-title', label: 'Title' },
    { name: 'panav-rsp-rtf-dlp-company', label: 'Company/Organization' },
    { name: 'panav-rsp-rtf-dlp-copyright', label: 'Copyright' },
    { name: 'panav-rsp-rtf-dlp-manager', label: 'Manager' }
  ],
  pdf: [
    { name: 'panav-rsp-pdf-dlp-title', label: 'Title' },
    { name: 'panav-rsp-pdf-dlp-author', label: 'Author' },
    { name: 'panav-rsp-pdf-dlp-subject', label: 'Subject' },
    { name: 'panav-rsp-pdf-dlp-comments', label: 'Comments' },
    { name: 'panav-rsp-pdf-dlp-keywords', label: 'Keywords' },
    { name: 'panav-rsp-pdf-dlp-titus-corp-sensitivity', label: 'Sensitivity' },
    { name: 'panav-rsp-pdf-dlp-titus-corp-classification', label: 'Classification' },
    { name: 'panav-rsp-pdf-dlp-titus-GUID', label: 'TITUS GUID' }
  ],
  'aip-encrypted-pptx': [{ name: 'panav-rsp-office-dlp-msip-label', label: 'Microsoft MIP Label' }],
  'aip-encrypted-xlsx': [{ name: 'panav-rsp-office-dlp-msip-label', label: 'Microsoft MIP Label' }],
  'aip-encrypted-docx': [{ name: 'panav-rsp-office-dlp-msip-label', label: 'Microsoft MIP Label' }]
}
const FILE_TYPES = Object.keys(FILE_PROPERTIES)

type PatternType = 'file-properties' | 'regex'
type DpPattern = {
  entry: XmlElement | null
  name: string
  fileType: string
  fileTypes: string
  fileProperty: string
  propertyValue: string
  regex: string
}
type DpProfile = {
  entry: XmlElement
  key: string
  name: string
  description: string
  patternType: PatternType
  patterns: DpPattern[]
}
type DpRow = {
  entry: XmlElement
  key: string
  profileName: string
  location: string
  typeLabel: string
  patternName: string
  defaultFileType: string
  pattern: string
}
type DpEditor = {
  isNew: boolean
  originalName: string
  name: string
  description: string
  patternType: PatternType
  patterns: DpPattern[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function propsFor(fileType: string): Array<{ name: string; label: string }> {
  return FILE_PROPERTIES[fileType] ?? []
}

function propertyLabel(fileType: string, name: string): string {
  return propsFor(fileType).find((item) => item.name === name)?.label ?? name
}

function typeLabel(type: PatternType): string {
  return type === 'regex' ? 'Regular Expression' : 'File Properties'
}

function readFileTypes(parent: XmlElement): string {
  return (childOf(parent, 'file-type')?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() || '')
    .filter(Boolean)
    .join(', ')
}

function emptyPattern(fileType = ''): DpPattern {
  return {
    entry: null,
    name: '',
    fileType,
    fileTypes: '',
    fileProperty: fileType ? propsFor(fileType)[0]?.name ?? '' : '',
    propertyValue: '',
    regex: ''
  }
}

function readPattern(entry: XmlElement, type: PatternType): DpPattern {
  if (type === 'regex') {
    return {
      entry: cloneElement(entry),
      name: entry.attributes.name ?? '',
      fileType: '',
      fileTypes: readFileTypes(entry),
      fileProperty: '',
      propertyValue: '',
      regex: readText(entry, 'regex')
    }
  }
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    fileType: readText(entry, 'file-type'),
    fileTypes: '',
    fileProperty: readText(entry, 'file-property'),
    propertyValue: readText(entry, 'property-value'),
    regex: ''
  }
}

function readProfile(entry: XmlElement): DpProfile | null {
  const patternType = childOf(entry, 'pattern-type')
  if (childOf(patternType, 'predefined')) return null
  const isRegex = Boolean(childOf(patternType, 'regex'))
  const type: PatternType = isRegex ? 'regex' : 'file-properties'
  const branch = childOf(patternType, type)
  const patterns = (childOf(branch, 'pattern')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((child) => readPattern(child, type))
  return {
    entry,
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    description: readText(entry, 'description'),
    patternType: type,
    patterns
  }
}

function toEditor(profile: DpProfile): DpEditor {
  return {
    isNew: false,
    originalName: profile.name,
    name: profile.name,
    description: profile.description,
    patternType: profile.patternType,
    patterns: profile.patterns,
    entry: cloneElement(profile.entry)
  }
}

/** Set a known leaf, updating the existing node in place so attributes survive. */
function setLeaf(parent: XmlElement, tag: string, value: string): void {
  const matches = parent.children.filter((child) => child.tag === tag)
  if (!value) {
    parent.children = parent.children.filter((child) => child.tag !== tag)
    return
  }
  const existing = matches[0]
  if (existing) {
    existing.text = value
    parent.children = parent.children.filter((child) => child === existing || child.tag !== tag)
    return
  }
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

/** Replace member children of a known container while preserving unknown children and attributes. */
function writeMembers(parent: XmlElement, tag: string, values: string[]): void {
  const unique = values.map((value) => value.trim()).filter(Boolean)
  const matches = parent.children.filter((child) => child.tag === tag)
  const existing = matches[0] ?? null
  const node = existing ?? (unique.length > 0 ? emptyElement(tag) : null)
  if (!node) return
  node.children = node.children.filter((child) => child.tag !== 'member')
  for (const value of unique) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  if (existing) {
    parent.children = parent.children.filter((child) => child === existing || child.tag !== tag)
  } else {
    parent.children.push(node)
  }
  const hasContent =
    node.children.length > 0 || node.text.trim().length > 0 || Object.keys(node.attributes).length > 0
  if (!hasContent) {
    parent.children = parent.children.filter((child) => child !== node)
  }
}

/**
 * Write the selected pattern-type branch. Known choice branches are replaced,
 * while unknown children/attributes of `pattern-type`, the branch and the
 * `pattern` container are preserved. Each pattern entry is cloned so unknown
 * entry fields survive edits.
 */
function applyPatternType(entry: XmlElement, type: PatternType, patterns: DpPattern[]): void {
  const existingType = childOf(entry, 'pattern-type')
  let patternType = existingType
  if (!patternType) {
    patternType = emptyElement('pattern-type')
    entry.children.push(patternType)
  }
  const branchTags = ['predefined', 'file-properties', 'regex']
  const existingBranch = patternType.children.find((child) => child.tag === type) ?? null
  const branch = existingBranch ?? emptyElement(type)
  patternType.children = patternType.children.filter(
    (child) => !branchTags.includes(child.tag) || child === branch
  )
  if (!existingBranch) patternType.children.push(branch)

  const existingPatternNode = childOf(branch, 'pattern')
  if (patterns.length === 0) {
    if (existingPatternNode) {
      existingPatternNode.children = existingPatternNode.children.filter(
        (child) => child.tag !== 'entry'
      )
      const hasContent =
        existingPatternNode.children.length > 0 ||
        existingPatternNode.text.trim().length > 0 ||
        Object.keys(existingPatternNode.attributes).length > 0
      if (!hasContent) {
        branch.children = branch.children.filter((child) => child !== existingPatternNode)
      }
    }
    return
  }

  let patternNode = existingPatternNode
  if (!patternNode) {
    patternNode = emptyElement('pattern')
    branch.children.push(patternNode)
  }
  patternNode.children = patternNode.children.filter((child) => child.tag !== 'entry')
  for (const item of patterns) {
    const patternEntry = item.entry
      ? cloneElement(item.entry)
      : emptyElement('entry', { name: item.name.trim() })
    patternEntry.attributes.name = item.name.trim()
    if (type === 'regex') {
      writeMembers(
        patternEntry,
        'file-type',
        item.fileTypes
          .split(/[,\s]+/)
          .map((part) => part.trim())
          .filter(Boolean)
      )
      setLeaf(patternEntry, 'regex', item.regex.trim())
    } else {
      setLeaf(patternEntry, 'file-type', item.fileType.trim())
      setLeaf(patternEntry, 'file-property', item.fileProperty.trim())
      setLeaf(patternEntry, 'property-value', item.propertyValue.trim())
    }
    patternNode.children.push(patternEntry)
  }
}

function applyProfile(editor: DpEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'description', editor.description.trim())
  applyPatternType(entry, editor.patternType, editor.patterns)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,31}$/.test(value)
}

function withCurrentOption(
  options: Array<{ name: string; label: string }>,
  current: string
): Array<{ name: string; label: string }> {
  if (!current || options.some((item) => item.name === current)) return options
  return [...options, { name: current, label: current }]
}

export function DataPatternsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/data-objects`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'profiles' },
      { key: 'data-objects' }
    ],
    [vsysName]
  )

  const [profiles, setProfiles] = useState<DpProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<DpEditor | null>(null)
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
        setProfiles(
          (node?.children ?? [])
            .filter(
              (child): child is XmlElement =>
                child.tag === 'entry' && Boolean(child.attributes.name)
            )
            .map(readProfile)
            .filter((profile): profile is DpProfile => Boolean(profile))
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setProfiles([])
        else {
          setError(messageOf(loadError))
          setProfiles([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps])

  const rows = useMemo<DpRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: DpRow[] = []
    for (const profile of [...profiles].sort((left, right) =>
      left.name.localeCompare(right.name, undefined, { numeric: true })
    )) {
      const label = typeLabel(profile.patternType)
      if (profile.patterns.length === 0) {
        out.push({
          entry: profile.entry,
          key: `${profile.name}:--`,
          profileName: profile.name,
          location: vsysName,
          typeLabel: label,
          patternName: '',
          defaultFileType: '',
          pattern: ''
        })
      } else {
        for (const [index, pattern] of profile.patterns.entries()) {
          const defaultFileType =
            profile.patternType === 'regex' ? pattern.fileTypes : pattern.fileType
          const summary =
            profile.patternType === 'regex'
              ? pattern.regex
              : `${propertyLabel(pattern.fileType, pattern.fileProperty)}=${pattern.propertyValue}`
          out.push({
            entry: profile.entry,
            key: `${profile.name}:${pattern.name || 'x'}:${index}`,
            profileName: profile.name,
            location: vsysName,
            typeLabel: label,
            patternName: pattern.name,
            defaultFileType,
            pattern: summary
          })
        }
      }
    }
    return needle
      ? out.filter((row) =>
          [
            row.profileName,
            row.typeLabel,
            row.patternName,
            row.defaultFileType,
            row.pattern
          ]
            .join(' ')
            .toLowerCase()
            .includes(needle)
        )
      : out
  }, [profiles, query, vsysName])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)
  const pageRows = useMemo(() => {
    const seen = new Set<string>()
    return pageItems.map((row) => {
      const showActions = !seen.has(row.profileName)
      seen.add(row.profileName)
      return { row, showActions }
    })
  }, [pageItems])

  const profileFor = (name: string): DpProfile | null =>
    profiles.find((item) => item.name === name) ?? null

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      patternType: 'file-properties',
      patterns: [],
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const openEdit = (profile: DpProfile): void => {
    setEditor(toEditor(profile))
    setFormError('')
    setDirty(false)
  }

  const openClone = (profile: DpProfile): void => {
    if (offline) return
    setEditor({
      ...toEditor(profile),
      isNew: true,
      originalName: '',
      name: uniqueCopyName(
        profile.name,
        profiles.map((item) => item.name),
        31
      ),
      patterns: profile.patterns.map((pattern) => ({ ...pattern, entry: null })),
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<DpEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const changeType = (type: PatternType): void => {
    if (!editor) return
    updateEditor({ patternType: type, patterns: [] })
  }

  const updatePattern = (index: number, patch: Partial<DpPattern>): void => {
    if (!editor) return
    updateEditor({
      patterns: editor.patterns.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    })
  }

  const addPattern = (): void => {
    if (!editor) return
    updateEditor({
      patterns: [
        ...editor.patterns,
        emptyPattern(editor.patternType === 'file-properties' ? FILE_TYPES[0] : '')
      ]
    })
  }

  const removePattern = (index: number): void => {
    if (!editor) return
    updateEditor({ patterns: editor.patterns.filter((_, idx) => idx !== index) })
  }

  const clonePattern = (index: number): void => {
    if (!editor) return
    const original = editor.patterns[index]
    const name = uniqueCopyName(
      original.name,
      editor.patterns.map((item) => item.name),
      31
    )
    updateEditor({ patterns: [...editor.patterns, { ...original, name, entry: null }] })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this data pattern profile will be lost on close.'
          : '当前数据模式配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a data pattern profile name.' : '请输入数据模式配置文件名称。')
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (
      editor.isNew &&
      profiles.some((profile) => profile.name.toLowerCase() === name.toLowerCase())
    ) {
      setFormError(
        isEnglish
          ? 'A data pattern profile with this name already exists.'
          : '已存在同名数据模式配置文件。'
      )
      return
    }
    if (editor.description.length > 255) {
      setFormError(
        isEnglish
          ? 'Description must be 255 characters or fewer.'
          : 'Description 长度不能超过 255 个字符。'
      )
      return
    }
    if (editor.patterns.length === 0) {
      setFormError(isEnglish ? 'Add at least one pattern.' : '请至少添加一个模式。')
      return
    }
    for (const [index, pattern] of editor.patterns.entries()) {
      if (!pattern.name.trim() || !validName(pattern.name.trim())) {
        setFormError(
          isEnglish
            ? `Pattern row ${index + 1}: name is required (up to 31 safe characters).`
            : `第 ${index + 1} 个模式：名称必填（最多 31 个安全字符）。`
        )
        return
      }
      if (editor.patternType === 'regex') {
        if (!pattern.fileTypes.trim()) {
          setFormError(
            isEnglish
              ? `Pattern row ${index + 1}: file type is required.`
              : `第 ${index + 1} 个模式：文件类型必填。`
          )
          return
        }
        if (!pattern.regex.trim() || pattern.regex.length > 1024) {
          setFormError(
            isEnglish
              ? `Pattern row ${index + 1}: regex is required and must be at most 1024 characters.`
              : `第 ${index + 1} 个模式：正则必填，且不超过 1024 个字符。`
          )
          return
        }
      } else {
        if (!pattern.fileType.trim()) {
          setFormError(
            isEnglish
              ? `Pattern row ${index + 1}: file type is required.`
              : `第 ${index + 1} 个模式：文件类型必填。`
          )
          return
        }
        if (!pattern.fileProperty.trim() || pattern.fileProperty.length > 127) {
          setFormError(
            isEnglish
              ? `Pattern row ${index + 1}: file property is required and must be at most 127 characters.`
              : `第 ${index + 1} 个模式：文件属性必填，且不超过 127 个字符。`
          )
          return
        }
        if (!pattern.propertyValue.trim() || pattern.propertyValue.length > 256) {
          setFormError(
            isEnglish
              ? `Pattern row ${index + 1}: property value is required and must be at most 256 characters.`
              : `第 ${index + 1} 个模式：属性值必填，且不超过 256 个字符。`
          )
          return
        }
      }
    }
    if (
      new Set(editor.patterns.map((pattern) => pattern.name.trim().toLowerCase())).size !==
      editor.patterns.length
    ) {
      setFormError(isEnglish ? 'Pattern names must be unique.' : '模式名称必须唯一。')
      return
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
          ? isEnglish
            ? `Data pattern profile “${name}” created (not yet committed).`
            : `已创建数据模式配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `Data pattern profile “${name}” saved (not yet committed).`
            : `已保存数据模式配置文件“${name}”（尚未提交）。`,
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

  const removeProfile = async (profile: DpProfile): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Data Patterns' : '删除数据模式',
      message: isEnglish
        ? `Delete data pattern profile “${profile.name}”?`
        : `确定删除数据模式配置文件“${profile.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? [
            'Deletion is written to the candidate configuration and takes effect after commit.',
            'Data filtering profiles may reference these data patterns.'
          ]
        : ['删除会写入候选配置，提交后生效。', '数据过滤配置文件可能引用这些数据模式。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${profile.name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(
        isEnglish
          ? `Data pattern profile “${profile.name}” deleted (not yet committed).`
          : `已删除数据模式配置文件“${profile.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Profile', 'Location', 'Type', 'Pattern Name', 'Default File Type', 'Pattern']
    const lines = rows.map((row) =>
      [row.profileName, row.location, row.typeLabel, row.patternName, row.defaultFileType, row.pattern]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'data-patterns.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const loadingState = loading && profiles.length === 0 && !error
  const patternColumnCount = editor?.patternType === 'file-properties' ? 5 : 4

  return (
    <div className="page data-patterns-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Custom Objects > Data Patterns' : '对象 > 自定义对象 > 数据模式'}
        title={isEnglish ? 'Data Patterns' : '数据模式'}
        description={
          isEnglish
            ? 'Define file-property and regular-expression patterns used by data filtering profiles.'
            : '定义文件属性与正则表达式模式，供数据过滤配置文件引用。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：数据模式编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load data patterns: ' : '数据模式读取失败：'}
          {error}
          <button type="button" className="text-link data-patterns-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar data-patterns-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search profile, type, pattern, file type...'
                : '搜索配置文件、类型、模式或文件类型...'
            }
          />
          <div className="toolbar-meta data-patterns-toolbar-meta">
            {query ? (
              <span>{isEnglish ? `${total} matched` : `筛选出 ${total} 条`}</span>
            ) : (
              <span>{isEnglish ? `${total} total` : `共 ${total} 条`}</span>
            )}
            <Button variant="ghost" icon={<FileDown size={15} />} onClick={exportCsv} disabled={rows.length === 0}>
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add Data Pattern' : '新建数据模式'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <FileText size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching data patterns'
                  : '没有匹配的数据模式'
                : isEnglish
                  ? 'No data patterns yet'
                  : '还没有数据模式'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile with file-property or regular-expression patterns for data filtering.'
                  : '创建包含文件属性或正则表达式模式的数据模式配置文件，供数据过滤引用。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear Search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add Data Pattern' : '新建数据模式'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table data-patterns-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Profile' : '配置文件'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Type' : '类型'}</th>
                    <th>{isEnglish ? 'Pattern Name' : '模式名称'}</th>
                    <th>{isEnglish ? 'Default File Type' : '默认文件类型'}</th>
                    <th>{isEnglish ? 'Pattern' : '模式'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map(({ row, showActions }) => {
                    const profile = profileFor(row.profileName)
                    return (
                      <tr key={row.key}>
                        <td>
                          <div className="data-pattern-name-cell">
                            <span className="data-pattern-name-icon" aria-hidden="true">
                              <FileText size={15} />
                            </span>
                            {profile ? (
                              <button
                                type="button"
                                className="link-cell"
                                title={row.profileName}
                                onClick={() => openEdit(profile)}
                                disabled={loading}
                              >
                                {row.profileName}
                              </button>
                            ) : (
                              <span>{row.profileName}</span>
                            )}
                          </div>
                        </td>
                        <td>{row.location}</td>
                        <td>
                          <Badge tone={row.typeLabel === 'Regular Expression' ? 'violet' : 'blue'}>
                            {row.typeLabel}
                          </Badge>
                        </td>
                        <td>
                          <span className="mono" title={row.patternName}>
                            {row.patternName || '—'}
                          </span>
                        </td>
                        <td>{row.defaultFileType || <span className="muted">—</span>}</td>
                        <td>
                          <span className="data-pattern-summary" title={row.pattern}>
                            {row.pattern || '—'}
                          </span>
                        </td>
                        <td className="col-actions">
                          {profile && showActions ? (
                            <div className="row-actions">
                              <IconButton
                                label={isEnglish ? `Clone ${row.profileName}` : `克隆 ${row.profileName}`}
                                onClick={() => openClone(profile)}
                                disabled={offline || loading}
                              >
                                <Copy size={15} />
                              </IconButton>
                              <IconButton
                                label={isEnglish ? `Edit ${row.profileName}` : `编辑 ${row.profileName}`}
                                onClick={() => openEdit(profile)}
                                disabled={loading}
                              >
                                <Pencil size={15} />
                              </IconButton>
                              <IconButton
                                label={isEnglish ? `Delete ${row.profileName}` : `删除 ${row.profileName}`}
                                tone="danger"
                                onClick={() => void removeProfile(profile)}
                                disabled={offline || loading}
                              >
                                <Trash2 size={15} />
                              </IconButton>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add Data Patterns'
                : '新建数据模式'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑数据模式“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={900}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="data-patterns-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline || !editor.name.trim()}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save Data Patterns' : '保存数据模式'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="data-patterns-editor">
            <section className="data-patterns-section">
              <div className="data-patterns-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Name' : '名称'}
                required
                hint={
                  isEnglish
                    ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters.'
                    : '支持字母、数字、点、下划线和短横线，最多 31 个字符。'
                }
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example Office-Docs' : '例如 Office-Docs'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Description' : '描述'} hint={isEnglish ? 'Optional, up to 255 characters.' : '可选，最多 255 个字符。'}>
                <TextInput
                  value={editor.description}
                  spellCheck={false}
                  maxLength={255}
                  placeholder={isEnglish ? 'Optional description' : '可选描述'}
                  onChange={(event) => updateEditor({ description: event.target.value })}
                />
              </Field>
              <Field
                label={isEnglish ? 'Pattern Type' : '模式类型'}
                hint={
                  isEnglish
                    ? 'Changing the pattern type clears the pattern rows below.'
                    : '切换模式类型会清空下方的模式行。'
                }
              >
                <SelectInput
                  value={editor.patternType}
                  onChange={(event) => changeType(event.target.value as PatternType)}
                >
                  <option value="file-properties">File Properties</option>
                  <option value="regex">Regular Expression</option>
                </SelectInput>
              </Field>
            </section>

            <section className="data-patterns-section">
              <div className="data-patterns-section-head">
                <div>
                  <h3>{isEnglish ? 'Patterns' : '模式'}</h3>
                  <p>
                    {editor.patternType === 'file-properties'
                      ? isEnglish
                        ? 'Each row matches a file property of the selected file type.'
                        : '每行匹配所选文件类型的一个文件属性。'
                      : isEnglish
                        ? 'Each row matches file types by a regular expression.'
                        : '每行按正则表达式匹配文件类型。'}
                  </p>
                </div>
                <div className="data-patterns-section-actions">
                  {editor.patterns.length > 0 ? (
                    <span className="data-patterns-count">{editor.patterns.length}</span>
                  ) : null}
                  <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addPattern}>
                    {isEnglish ? 'Add Pattern' : '添加模式'}
                  </Button>
                </div>
              </div>

              <div className="table-wrap data-patterns-pattern-wrap">
                <table className="data-patterns-pattern-table">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Name' : '名称'}</th>
                      {editor.patternType === 'file-properties' ? (
                        <>
                          <th>{isEnglish ? 'File Type' : '文件类型'}</th>
                          <th>{isEnglish ? 'File Property' : '文件属性'}</th>
                          <th>{isEnglish ? 'Property Value' : '属性值'}</th>
                        </>
                      ) : (
                        <>
                          <th>{isEnglish ? 'File Type' : '文件类型'}</th>
                          <th>{isEnglish ? 'Regex' : '正则'}</th>
                        </>
                      )}
                      <th className="data-patterns-pattern-actions-col" />
                    </tr>
                  </thead>
                  <tbody>
                    {editor.patterns.length === 0 ? (
                      <tr>
                        <td colSpan={patternColumnCount} className="data-patterns-pattern-empty">
                          {isEnglish
                            ? 'No patterns yet. Add one to continue.'
                            : '尚未添加模式，请先添加一个。'}
                        </td>
                      </tr>
                    ) : (
                      editor.patterns.map((pattern, index) => (
                        <tr key={index}>
                          <td>
                            <TextInput
                              value={pattern.name}
                              maxLength={31}
                              spellCheck={false}
                              aria-label={isEnglish ? `Pattern ${index + 1} name` : `模式 ${index + 1} 名称`}
                              placeholder={isEnglish ? 'name' : '名称'}
                              onChange={(event) => updatePattern(index, { name: event.target.value })}
                            />
                          </td>
                          {editor.patternType === 'file-properties' ? (
                            <>
                              <td>
                                <SelectInput
                                  value={pattern.fileType}
                                  aria-label={isEnglish ? `Pattern ${index + 1} file type` : `模式 ${index + 1} 文件类型`}
                                  onChange={(event) => {
                                    const fileType = event.target.value
                                    updatePattern(index, {
                                      fileType,
                                      fileProperty: propsFor(fileType)[0]?.name ?? ''
                                    })
                                  }}
                                >
                                  {(FILE_TYPES.includes(pattern.fileType)
                                    ? FILE_TYPES
                                    : [pattern.fileType, ...FILE_TYPES]
                                  )
                                    .filter(Boolean)
                                    .map((item) => (
                                      <option key={item} value={item}>
                                        {item}
                                      </option>
                                    ))}
                                </SelectInput>
                              </td>
                              <td>
                                <SelectInput
                                  value={pattern.fileProperty}
                                  aria-label={isEnglish ? `Pattern ${index + 1} file property` : `模式 ${index + 1} 文件属性`}
                                  onChange={(event) =>
                                    updatePattern(index, { fileProperty: event.target.value })
                                  }
                                >
                                  {withCurrentOption(
                                    propsFor(pattern.fileType),
                                    pattern.fileProperty
                                  ).map((item) => (
                                    <option key={item.name} value={item.name}>
                                      {item.label}
                                    </option>
                                  ))}
                                </SelectInput>
                              </td>
                              <td>
                                <TextInput
                                  value={pattern.propertyValue}
                                  maxLength={256}
                                  spellCheck={false}
                                  aria-label={isEnglish ? `Pattern ${index + 1} property value` : `模式 ${index + 1} 属性值`}
                                  placeholder={isEnglish ? 'value' : '值'}
                                  onChange={(event) =>
                                    updatePattern(index, { propertyValue: event.target.value })
                                  }
                                />
                              </td>
                            </>
                          ) : (
                            <>
                              <td>
                                <TextInput
                                  value={pattern.fileTypes}
                                  maxLength={255}
                                  spellCheck={false}
                                  aria-label={isEnglish ? `Pattern ${index + 1} file types` : `模式 ${index + 1} 文件类型`}
                                  placeholder="pdf, doc"
                                  onChange={(event) =>
                                    updatePattern(index, { fileTypes: event.target.value })
                                  }
                                />
                              </td>
                              <td>
                                <TextInput
                                  value={pattern.regex}
                                  maxLength={1024}
                                  spellCheck={false}
                                  aria-label={isEnglish ? `Pattern ${index + 1} regex` : `模式 ${index + 1} 正则`}
                                  placeholder="^..."
                                  onChange={(event) =>
                                    updatePattern(index, { regex: event.target.value })
                                  }
                                />
                              </td>
                            </>
                          )}
                          <td className="data-patterns-pattern-actions-col">
                            <div className="row-actions">
                              <IconButton
                                label={isEnglish ? 'Clone pattern' : '克隆模式'}
                                onClick={() => clonePattern(index)}
                              >
                                <Copy size={14} />
                              </IconButton>
                              <IconButton
                                label={isEnglish ? 'Remove pattern' : '移除模式'}
                                tone="danger"
                                onClick={() => removePattern(index)}
                              >
                                <Trash2 size={14} />
                              </IconButton>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="data-patterns-note">
              {isEnglish
                ? 'Unknown configuration nodes and attributes inside the profile and each pattern entry are preserved when saving.'
                : '保存时会保留配置文件及各模式条目中的未知配置节点与属性。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
