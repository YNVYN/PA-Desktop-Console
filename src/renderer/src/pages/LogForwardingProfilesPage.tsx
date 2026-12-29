import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, FileDown, Pencil, Plus, RefreshCw, Search, Send, Trash2, X } from 'lucide-react'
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
import { downloadTextFile } from '../lib/format'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './LogForwardingProfilesPage.css'

const PROFILES_BASE = '/config/shared/log-settings/profiles'
const PROFILE_STEPS: PathStep[] = [
  { key: 'shared' },
  { key: 'log-settings' },
  { key: 'profiles' }
]

const LOG_TYPES = [
  'traffic',
  'threat',
  'wildfire',
  'url',
  'data',
  'gtp',
  'sctp',
  'tunnel',
  'auth',
  'decryption'
] as const
type LogType = (typeof LOG_TYPES)[number]

interface Match {
  entry: XmlElement | null
  name: string
  logType: LogType
  filter: string
  panorama: boolean
  snmp: string[]
  email: string[]
  syslog: string[]
  http: string[]
  quarantine: boolean
  builtIn: string
}

interface LfRow extends Match {
  profileName: string
  description: string
  location: string
  key: string
  index: number
}

interface LfEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  matches: Match[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(
  parent: XmlElement | null | undefined,
  tag: string,
  fallback = ''
): string {
  return childOf(parent, tag)?.text?.trim() || fallback
}

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function builtInSummary(entry: XmlElement): string {
  const names = (childOf(entry, 'actions')?.children ?? [])
    .filter((child) => child.tag === 'entry' && child.attributes.name)
    .map((child) => child.attributes.name ?? '')
  return names.length > 0 ? names.join(', ') : readText(entry, 'action-desc')
}

function readMatch(entry: XmlElement): Match {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    logType: (readText(entry, 'log-type', 'traffic') as LogType) ?? 'traffic',
    filter: readText(entry, 'filter', 'All Logs'),
    panorama: readText(entry, 'send-to-panorama') === 'yes',
    snmp: readMembers(entry, 'send-snmptrap'),
    email: readMembers(entry, 'send-email'),
    syslog: readMembers(entry, 'send-syslog'),
    http: readMembers(entry, 'send-http'),
    quarantine: readText(entry, 'quarantine') === 'yes',
    builtIn: builtInSummary(entry)
  }
}

function emptyMatch(): Match {
  return {
    entry: null,
    name: '',
    logType: 'traffic',
    filter: 'All Logs',
    panorama: false,
    snmp: [],
    email: [],
    syslog: [],
    http: [],
    quarantine: false,
    builtIn: ''
  }
}

function toEditor(entry: XmlElement): LfEditor {
  const matches = (childOf(entry, 'match-list')?.children ?? [])
    .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
    .map(readMatch)
  return {
    isNew: false,
    originalName: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    description: readText(entry, 'description'),
    matches,
    entry: cloneElement(entry)
  }
}

function forwardSummary(
  match: Pick<Match, 'panorama' | 'snmp' | 'email' | 'syslog' | 'http' | 'quarantine'>
): string {
  const parts: string[] = []
  if (match.panorama) parts.push('Panorama')
  if (match.snmp.length) parts.push(`SNMP: ${match.snmp.join(', ')}`)
  if (match.email.length) parts.push(`Email: ${match.email.join(', ')}`)
  if (match.syslog.length) parts.push(`Syslog: ${match.syslog.join(', ')}`)
  if (match.http.length) parts.push(`HTTP: ${match.http.join(', ')}`)
  if (match.quarantine) parts.push('Quarantine')
  return parts.join('; ')
}

function setLeaf(entry: XmlElement, tag: string, value: string): void {
  const previous = childOf(entry, tag)
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = previous ? cloneElement(previous) : emptyElement(tag)
  node.text = value
  entry.children.push(node)
}

function setBool(entry: XmlElement, tag: string, value: boolean): void {
  setLeaf(entry, tag, value ? 'yes' : '')
}

function setMembers(entry: XmlElement, tag: string, values: string[]): void {
  const previous = childOf(entry, tag)
  entry.children = entry.children.filter((child) => child.tag !== tag)
  const previousChildren = previous?.children ?? []
  const unknownChildren = previousChildren
    .filter((child) => child.tag !== 'member')
    .map(cloneElement)
  if (values.length === 0) {
    // Keep unknown children that lived inside this named container, but drop the
    // container itself when it only held the leaf-list we are clearing.
    if (previous && unknownChildren.length > 0) {
      const node = cloneElement(previous)
      node.children = unknownChildren
      entry.children.push(node)
    }
    return
  }
  const previousMembers = previousChildren.filter((child) => child.tag === 'member')
  const node = previous ? cloneElement(previous) : emptyElement(tag)
  node.children = [
    ...unknownChildren,
    ...values.map((value) => {
      const matched = previousMembers.find((child) => (child.text ?? '') === value)
      const member = matched ? cloneElement(matched) : emptyElement('member')
      member.text = value
      return member
    })
  ]
  entry.children.push(node)
}

function applyMatch(match: Match): XmlElement {
  const entry = match.entry
    ? cloneElement(match.entry)
    : emptyElement('entry', { name: match.name.trim() })
  entry.attributes.name = match.name.trim()
  setLeaf(entry, 'log-type', match.logType)
  setLeaf(entry, 'filter', match.filter.trim())
  setBool(entry, 'send-to-panorama', match.panorama)
  setMembers(entry, 'send-snmptrap', match.snmp)
  setMembers(entry, 'send-email', match.email)
  setMembers(entry, 'send-syslog', match.syslog)
  setMembers(entry, 'send-http', match.http)
  setBool(entry, 'quarantine', match.quarantine)
  return entry
}

function applyProfile(editor: LfEditor): XmlElement {
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.name.trim() || editor.originalName })
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'description', editor.description.trim())
  // Match-list children that are not named entries are unknown to the editor;
  // keep them while rebuilding the entries the user actually manages.
  const leftovers = (childOf(entry, 'match-list')?.children ?? [])
    .filter((child) => !(child.tag === 'entry' && Boolean(child.attributes.name)))
    .map(cloneElement)
  entry.children = entry.children.filter((child) => child.tag !== 'match-list')
  if (editor.matches.length > 0 || leftovers.length > 0) {
    const list = emptyElement('match-list')
    for (const match of editor.matches) list.children.push(applyMatch(match))
    for (const child of leftovers) list.children.push(child)
    entry.children.push(list)
  }
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}

function csvCell(value: string): string {
  return `"${String(value).replace(/"/g, '""')}"`
}

function TagListInput({
  values,
  onChange,
  isEnglish,
  ariaLabel,
  placeholder,
  inputId,
  disabled = false
}: {
  values: string[]
  onChange: (values: string[]) => void
  isEnglish: boolean
  ariaLabel: string
  placeholder: string
  inputId?: string
  disabled?: boolean
}): JSX.Element {
  const [draft, setDraft] = useState('')
  const commit = (raw: string = draft): void => {
    if (disabled) return
    const parts = raw
      .split(/[,\n;]+/)
      .map((value) => value.trim())
      .filter(Boolean)
    if (parts.length === 0) {
      setDraft('')
      return
    }
    onChange([...new Set([...values, ...parts])])
    setDraft('')
  }
  return (
    <div className={`lf-tag-input${disabled ? ' is-disabled' : ''}`}>
      {values.length > 0 ? (
        <div className="lf-tag-chips">
          {values.map((value, index) => (
            <span className="lf-tag-chip" key={`${value}-${index}`}>
              {value}
              <button
                type="button"
                className="lf-tag-remove"
                disabled={disabled}
                aria-label={isEnglish ? `Remove ${value}` : `移除 ${value}`}
                onClick={() => onChange(values.filter((_, itemIndex) => itemIndex !== index))}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="lf-tag-entry">
        <TextInput
          id={inputId}
          value={draft}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={ariaLabel}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault()
              commit()
            } else if (event.key === 'Backspace' && draft === '' && values.length > 0) {
              onChange(values.slice(0, -1))
            }
          }}
          onBlur={() => commit()}
        />
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={13} />}
          onClick={() => commit()}
          disabled={disabled || !draft.trim()}
        >
          {isEnglish ? 'Add' : '添加'}
        </Button>
      </div>
    </div>
  )
}

export function LogForwardingProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<LfEditor | null>(null)
  const [matchDraft, setMatchDraft] = useState<Match | null>(null)
  const [matchIndex, setMatchIndex] = useState<number | null>(null)
  const [matchQuery, setMatchQuery] = useState('')
  const [matchSelection, setMatchSelection] = useState<number[]>([])
  const [matchError, setMatchError] = useState('')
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
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: PROFILES_BASE })
        )
        if (cancelled) return
        const node = parseConfigResponse(result.raw, PROFILE_STEPS)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement =>
              child.tag === 'entry' && Boolean(child.attributes.name)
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
  }, [reloadKey])

  const rows = useMemo<LfRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const out: LfRow[] = []
    let index = 0
    for (const entry of [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(
        right.attributes.name ?? '',
        undefined,
        { numeric: true }
      )
    )) {
      const profileName = entry.attributes.name ?? ''
      const description = readText(entry, 'description')
      const matches = (childOf(entry, 'match-list')?.children ?? [])
        .filter((child) => child.tag === 'entry')
        .map(readMatch)
      if (matches.length === 0) {
        index += 1
        out.push({
          ...emptyMatch(),
          profileName,
          description,
          location: 'shared',
          key: `${profileName}:--:${index}`,
          index
        })
      } else {
        for (const match of matches) {
          index += 1
          out.push({
            ...match,
            profileName,
            description,
            location: 'shared',
            key: `${profileName}:${match.name}:${index}`,
            index
          })
        }
      }
    }
    if (!needle) return out
    return out.filter((row) =>
      [
        row.profileName,
        row.description,
        row.name,
        row.logType,
        row.filter,
        forwardSummary(row),
        row.builtIn
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const selectedRows = useMemo(
    () => rows.filter((row) => selectedKeys.includes(row.key)),
    [rows, selectedKeys]
  )
  const canEdit = !offline && !error
  const allSelected = rows.length > 0 && rows.every((row) => selectedKeys.includes(row.key))

  const setAllSelected = (checked: boolean): void => {
    const visible = rows.map((row) => row.key)
    setSelectedKeys((current) =>
      checked
        ? [...new Set([...current, ...visible])]
        : current.filter((key) => !visible.includes(key))
    )
  }

  const setRowSelected = (key: string, checked: boolean): void => {
    setSelectedKeys((current) =>
      checked ? [...new Set([...current, key])] : current.filter((item) => item !== key)
    )
  }

  const resetEditor = (): void => {
    setEditor(null)
    setMatchDraft(null)
    setMatchIndex(null)
    setMatchQuery('')
    setMatchSelection([])
    setMatchError('')
    setDirty(false)
    setFormError('')
  }

  const beginEditor = (next: LfEditor): void => {
    setEditor(next)
    setMatchDraft(null)
    setMatchIndex(null)
    setMatchQuery('')
    setMatchSelection([])
    setMatchError('')
    setFormError('')
    setDirty(false)
  }

  const openCreate = (): void => {
    if (!canEdit) return
    beginEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      matches: [],
      entry: null
    })
  }

  const openEdit = (row: LfRow): void => {
    if (!canEdit) return
    const entry = entries.find((item) => (item.attributes.name ?? '') === row.profileName)
    if (!entry) {
      beginEditor({
        isNew: false,
        originalName: row.profileName,
        name: row.profileName,
        description: row.description,
        matches: [],
        entry: null
      })
      return
    }
    beginEditor(toEditor(entry))
  }

  const cloneSelected = (): void => {
    if (!canEdit || selectedRows.length !== 1) return
    const row = selectedRows[0]
    const entry = entries.find((item) => (item.attributes.name ?? '') === row.profileName)
    if (!entry) return
    const base = toEditor(entry)
    beginEditor({
      ...base,
      isNew: true,
      originalName: '',
      name: uniqueCopyName(
        row.profileName,
        entries.map((item) => item.attributes.name ?? '').filter(Boolean),
        63
      ),
      entry: base.entry
    })
  }

  const updateEditor = (patch: Partial<LfEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this log forwarding profile will be lost on close.'
          : '当前日志转发配置文件的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    resetEditor()
  }

  const openMatch = (index: number | null): void => {
    if (!editor) return
    if (index === null) {
      setMatchDraft(emptyMatch())
      setMatchIndex(null)
    } else {
      const match = editor.matches[index]
      if (!match) return
      setMatchDraft({
        ...match,
        entry: match.entry ? cloneElement(match.entry) : null
      })
      setMatchIndex(index)
    }
    setMatchError('')
  }

  const closeMatch = (): void => {
    setMatchDraft(null)
    setMatchIndex(null)
    setMatchError('')
  }

  const updateMatch = (patch: Partial<Match>): void => {
    setMatchDraft((current) => (current ? { ...current, ...patch } : current))
    setMatchError('')
  }

  const saveMatch = (): void => {
    if (!editor || !matchDraft) return
    const name = matchDraft.name.trim()
    if (!name) {
      setMatchError(isEnglish ? 'Enter a match name.' : '请输入匹配名称。')
      return
    }
    if (!validName(name)) {
      setMatchError(
        isEnglish
          ? 'Match name may contain up to 63 letters, numbers, dots, underscores or hyphens.'
          : '匹配名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (
      editor.matches.some(
        (item, idx) => idx !== matchIndex && item.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      setMatchError(isEnglish ? 'A match with this name already exists.' : '已存在同名匹配。')
      return
    }
    if (!matchDraft.filter.trim()) {
      setMatchError(
        isEnglish
          ? 'Filter is required (use All Logs for no filter).'
          : '过滤器必填（不过滤请输入 All Logs）。'
      )
      return
    }
    const next: Match = { ...matchDraft, name, filter: matchDraft.filter.trim() }
    updateEditor({
      matches:
        matchIndex === null
          ? [...editor.matches, next]
          : editor.matches.map((item, idx) => (idx === matchIndex ? next : item))
    })
    closeMatch()
  }

  const cloneMatch = (index: number): void => {
    if (!editor) return
    const original = editor.matches[index]
    if (!original) return
    const name = uniqueCopyName(
      original.name,
      editor.matches.map((item) => item.name),
      63
    )
    setMatchDraft({
      ...original,
      name,
      entry: original.entry ? cloneElement(original.entry) : null
    })
    setMatchIndex(null)
    setMatchError('')
  }

  const visibleMatches = useMemo(() => {
    if (!editor) return []
    const needle = matchQuery.trim().toLowerCase()
    return editor.matches
      .map((match, index) => ({ match, index }))
      .filter(
        ({ match }) =>
          !needle ||
          [match.name, match.logType, match.filter, forwardSummary(match), match.builtIn]
            .join(' ')
            .toLowerCase()
            .includes(needle)
      )
  }, [editor, matchQuery])

  const deleteSelectedMatches = (): void => {
    if (!editor || matchSelection.length === 0) return
    const drop = new Set(matchSelection)
    updateEditor({ matches: editor.matches.filter((_, index) => !drop.has(index)) })
    setMatchSelection([])
  }

  const cloneSelectedMatch = (): void => {
    if (matchSelection.length !== 1) return
    cloneMatch(matchSelection[0])
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(
        isEnglish ? 'Enter a log forwarding profile name.' : '请输入日志转发配置文件名称。'
      )
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (
      editor.isNew &&
      entries.some(
        (entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase()
      )
    ) {
      setFormError(
        isEnglish
          ? 'A log forwarding profile with this name already exists.'
          : '已存在同名日志转发配置文件。'
      )
      return
    }
    if (editor.matches.length === 0) {
      setFormError(
        isEnglish ? 'Add at least one match entry.' : '请至少添加一个匹配条目。'
      )
      return
    }
    if (editor.matches.some((match) => !match.name.trim() || !validName(match.name.trim()))) {
      setFormError(isEnglish ? 'Every match needs a valid name.' : '每个匹配都需要有效名称。')
      return
    }
    if (
      new Set(editor.matches.map((match) => match.name.trim().toLowerCase())).size !==
      editor.matches.length
    ) {
      setFormError(isEnglish ? 'Match names must be unique.' : '匹配名称必须唯一。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: PROFILES_BASE, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${PROFILES_BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Log forwarding profile “${name}” created (not yet committed).`
            : `已创建日志转发配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `Log forwarding profile “${name}” saved (not yet committed).`
            : `已保存日志转发配置文件“${name}”（尚未提交）。`,
        'success'
      )
      resetEditor()
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const names = [...new Set(selectedRows.map((row) => row.profileName))]
    const ok = await confirm({
      title: isEnglish ? 'Delete Log Forwarding Profile' : '删除日志转发配置文件',
      message:
        names.length === 1
          ? isEnglish
            ? `Delete log forwarding profile “${names[0]}”?`
            : `确定删除日志转发配置文件“${names[0]}”吗？`
          : isEnglish
            ? `Delete ${names.length} selected log forwarding profiles?`
            : `确定删除选中的 ${names.length} 个日志转发配置文件吗？`,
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
            xpath: `${PROFILES_BASE}/entry[@name='${name.replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(
        isEnglish
          ? `${names.length} log forwarding profile(s) deleted (not yet committed).`
          : `已删除 ${names.length} 个日志转发配置文件（尚未提交）。`,
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(
        `${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`,
        'error'
      )
    }
  }

  const exportCsv = (): void => {
    const header = [
      'Name',
      'Location',
      'Description',
      'Log Type',
      'Filter',
      'Panorama',
      'SNMP',
      'Email',
      'Syslog',
      'HTTP',
      'Quarantine',
      'Built-in Actions'
    ]
    const lines = rows.map((row) =>
      [
        row.profileName,
        row.location,
        row.description,
        row.logType,
        row.filter,
        row.panorama ? 'yes' : '',
        row.snmp.join('; '),
        row.email.join('; '),
        row.syslog.join('; '),
        row.http.join('; '),
        row.quarantine ? 'yes' : '',
        row.builtIn
      ]
        .map(csvCell)
        .join(',')
    )
    downloadTextFile(
      'log-forwarding-profiles.csv',
      [header.join(','), ...lines].join('\r\n'),
      'text/csv;charset=utf-8'
    )
  }

  const submitProfile = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const submitMatch = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    saveMatch()
  }

  const loadingState = loading && entries.length === 0 && !error
  const allVisibleMatchesSelected =
    visibleMatches.length > 0 &&
    visibleMatches.every(({ index }) => matchSelection.includes(index))

  return (
    <div className="page log-forwarding-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects' : '对象'}
        title={isEnglish ? 'Log Forwarding' : '日志转发'}
        description={
          isEnglish
            ? 'Configure log forwarding profiles with match lists, filters and forwarding methods.'
            : '配置日志转发配置文件及其匹配列表、过滤器和转发方式。'
        }
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Refresh' : '刷新'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={!canEdit || loading}
            >
              {isEnglish ? 'Add' : '添加'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：日志转发编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish
              ? 'Failed to load log forwarding profiles: '
              : '日志转发配置文件读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish ? 'Search log forwarding profiles...' : '搜索日志转发配置文件...'
            }
          />
          <div className="toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${rows.length} matched` : `筛选出 ${rows.length} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${rows.length} total` : `共 ${rows.length} 条`}</span>
            )}
            <Button size="sm" variant="ghost" icon={<FileDown size={14} />} onClick={exportCsv}>
              PDF/CSV
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Send size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching log forwarding entries'
                  : '没有匹配的日志转发条目'
                : isEnglish
                  ? 'No log forwarding profiles'
                  : '尚无日志转发配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add a log forwarding profile with at least one match entry.'
                  : '添加至少包含一个匹配条目的日志转发配置文件。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={!canEdit || loading}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="lf-selection-bar">
              <span>
                {isEnglish ? `${selectedRows.length} selected` : `已选择 ${selectedRows.length} 项`}
              </span>
              <div className="lf-selection-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Copy size={14} />}
                  onClick={cloneSelected}
                  disabled={!canEdit || selectedRows.length !== 1}
                >
                  {isEnglish ? 'Clone' : '克隆'}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={14} />}
                  onClick={() => void deleteSelected()}
                  disabled={!canEdit || selectedRows.length === 0}
                >
                  {isEnglish ? 'Delete' : '删除'}
                </Button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table lf-table">
                <thead>
                  <tr>
                    <th style={{ width: 42 }}>
                      <Checkbox
                        checked={allSelected}
                        onChange={(event) => setAllSelected(event.target.checked)}
                        disabled={!canEdit || loading}
                        aria-label={
                          isEnglish
                            ? 'Select all log forwarding entries'
                            : '全选日志转发条目'
                        }
                      />
                    </th>
                    <th style={{ width: 150 }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: 90 }}>{isEnglish ? 'Location' : '位置'}</th>
                    <th style={{ width: 160 }}>{isEnglish ? 'Description' : '描述'}</th>
                    <th style={{ width: 100 }}>{isEnglish ? 'Log Type' : '日志类型'}</th>
                    <th style={{ width: 160 }}>{isEnglish ? 'Filter' : '过滤器'}</th>
                    <th style={{ width: 90 }}>Panorama</th>
                    <th style={{ width: 120 }}>SNMP</th>
                    <th style={{ width: 130 }}>Email</th>
                    <th style={{ width: 120 }}>Syslog</th>
                    <th style={{ width: 120 }}>HTTP</th>
                    <th style={{ width: 100 }}>{isEnglish ? 'Quarantine' : '隔离'}</th>
                    <th style={{ width: 160 }}>{isEnglish ? 'Built-in Actions' : '内置动作'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <Checkbox
                          checked={selectedKeys.includes(row.key)}
                          onChange={(event) => setRowSelected(row.key, event.target.checked)}
                          disabled={!canEdit || loading}
                          aria-label={
                            isEnglish
                              ? `Select ${row.profileName}${row.name ? ` / ${row.name}` : ''}`
                              : `选择 ${row.profileName}${row.name ? ` / ${row.name}` : ''}`
                          }
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          title={row.profileName}
                          onClick={() => openEdit(row)}
                          disabled={!canEdit || loading}
                        >
                          {row.profileName}
                        </button>
                      </td>
                      <td>{row.location}</td>
                      <td title={row.description}>
                        <span className="lf-cell-clip">{row.description || '—'}</span>
                      </td>
                      <td>{row.name ? row.logType : '—'}</td>
                      <td title={row.name ? row.filter : ''}>
                        <span className="lf-cell-clip">{row.name ? row.filter : '—'}</span>
                      </td>
                      <td>{row.panorama ? 'yes' : '—'}</td>
                      <td title={row.snmp.join(', ')}>
                        <span className="lf-cell-clip">{row.snmp.join(', ') || '—'}</span>
                      </td>
                      <td title={row.email.join(', ')}>
                        <span className="lf-cell-clip">{row.email.join(', ') || '—'}</span>
                      </td>
                      <td title={row.syslog.join(', ')}>
                        <span className="lf-cell-clip">{row.syslog.join(', ') || '—'}</span>
                      </td>
                      <td title={row.http.join(', ')}>
                        <span className="lf-cell-clip">{row.http.join(', ') || '—'}</span>
                      </td>
                      <td>{row.quarantine ? 'yes' : '—'}</td>
                      <td title={row.builtIn}>
                        <span className="lf-cell-clip">{row.builtIn || '—'}</span>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={
                              isEnglish
                                ? `Edit ${row.profileName}`
                                : `编辑 ${row.profileName}`
                            }
                            onClick={() => openEdit(row)}
                            disabled={!canEdit || loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add Log Forwarding Profile'
                : '添加日志转发配置文件'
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
        width={920}
        onClose={() => {
          if (!matchDraft) void requestClose()
        }}
        footer={
          editor ? (
            <div className="lf-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="lf-profile-form"
                loading={saving}
                disabled={saving || offline}
              >
                {isEnglish ? 'Save Log Forwarding Profile' : '保存日志转发配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <form id="lf-profile-form" className="form-stack" onSubmit={submitProfile}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              htmlFor="lf-profile-name"
              hint={
                isEnglish
                  ? 'Up to 63 letters, numbers, dots, underscores or hyphens.'
                  : '最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
              }
            >
              <TextInput
                id="lf-profile-name"
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={63}
                spellCheck={false}
                autoComplete="off"
                autoFocus
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Field
              label={isEnglish ? 'Description' : '描述'}
              htmlFor="lf-profile-description"
            >
              <TextInput
                id="lf-profile-description"
                value={editor.description}
                disabled={saving}
                maxLength={1023}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateEditor({ description: event.target.value })}
              />
            </Field>

            <section className="lf-match-section">
              <div className="lf-section-heading">
                <div>
                  <h3>{isEnglish ? 'Match List' : '匹配列表'}</h3>
                  <p>
                    {isEnglish
                      ? 'Each match selects a log type, a filter and the forwarding methods to apply.'
                      : '每个匹配选择日志类型、过滤器及要应用的转发方式。'}
                  </p>
                </div>
              </div>
              <div className="lf-match-toolbar">
                <SearchInput
                  value={matchQuery}
                  onChange={setMatchQuery}
                  placeholder={isEnglish ? 'Search matches...' : '搜索匹配...'}
                />
                <div className="toolbar-meta">
                  <Badge tone={matchQuery ? 'blue' : 'neutral'}>
                    {matchQuery
                      ? `${visibleMatches.length} / ${editor.matches.length}`
                      : isEnglish
                        ? `${editor.matches.length} match(es)`
                        : `${editor.matches.length} 个匹配`}
                  </Badge>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Plus size={13} />}
                    onClick={() => openMatch(null)}
                    disabled={saving || offline}
                  >
                    {isEnglish ? 'Add' : '添加'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Trash2 size={13} />}
                    onClick={deleteSelectedMatches}
                    disabled={saving || offline || matchSelection.length === 0}
                  >
                    {isEnglish ? 'Delete' : '删除'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Copy size={13} />}
                    onClick={cloneSelectedMatch}
                    disabled={saving || offline || matchSelection.length !== 1}
                  >
                    {isEnglish ? 'Clone' : '克隆'}
                  </Button>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table lf-match-table" style={{ minWidth: 780 }}>
                  <thead>
                    <tr>
                      <th style={{ width: 42 }}>
                        <Checkbox
                          checked={allVisibleMatchesSelected}
                          disabled={saving || offline}
                          aria-label={isEnglish ? 'Select all matches' : '全选匹配'}
                          onChange={(event) => {
                            const visibleIndexes = visibleMatches.map(({ index }) => index)
                            setMatchSelection((current) =>
                              event.target.checked
                                ? [...new Set([...current, ...visibleIndexes])]
                                : current.filter((item) => !visibleIndexes.includes(item))
                            )
                          }}
                        />
                      </th>
                      <th style={{ width: 140 }}>{isEnglish ? 'Name' : '名称'}</th>
                      <th style={{ width: 100 }}>{isEnglish ? 'Log Type' : '日志类型'}</th>
                      <th style={{ width: 140 }}>{isEnglish ? 'Filter' : '过滤器'}</th>
                      <th style={{ width: 190 }}>
                        {isEnglish ? 'Forward Method' : '转发方式'}
                      </th>
                      <th style={{ width: 150 }}>
                        {isEnglish ? 'Built-in Actions' : '内置动作'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleMatches.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="lf-match-empty">
                          {editor.matches.length === 0
                            ? isEnglish
                              ? 'No matches yet. Add at least one match entry.'
                              : '尚无匹配，请至少添加一个匹配条目。'
                            : isEnglish
                              ? 'No matches match this search.'
                              : '没有匹配此搜索条件的条目。'}
                        </td>
                      </tr>
                    ) : (
                      visibleMatches.map(({ match, index }) => (
                        <tr key={index}>
                          <td>
                            <Checkbox
                              checked={matchSelection.includes(index)}
                              disabled={saving || offline}
                              aria-label={
                                isEnglish
                                  ? `Select ${match.name || 'match'}`
                                  : `选择 ${match.name || '匹配'}`
                              }
                              onChange={(event) =>
                                setMatchSelection((current) =>
                                  event.target.checked
                                    ? [...new Set([...current, index])]
                                    : current.filter((item) => item !== index)
                                )
                              }
                            />
                          </td>
                          <td>
                            <button
                              type="button"
                              className="link-cell"
                              onClick={() => openMatch(index)}
                              disabled={saving || offline}
                            >
                              {match.name || (isEnglish ? '(unset)' : '(未设置)')}
                            </button>
                          </td>
                          <td>{match.logType}</td>
                          <td>
                            <span className="lf-cell-clip">{match.filter}</span>
                          </td>
                          <td title={forwardSummary(match)}>
                            <span className="lf-cell-clip">
                              {forwardSummary(match) || '—'}
                            </span>
                          </td>
                          <td title={match.builtIn}>
                            <span className="lf-cell-clip">{match.builtIn || '—'}</span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </form>
        ) : null}
      </Drawer>

      <Modal
        open={matchDraft !== null}
        title={isEnglish ? 'Log Forwarding Match' : '日志转发匹配'}
        onClose={closeMatch}
        width={680}
        footer={
          <>
            <Button variant="secondary" onClick={closeMatch} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="lf-match-form"
              disabled={saving || offline}
            >
              {isEnglish ? 'Save Match' : '保存匹配'}
            </Button>
          </>
        }
      >
        {matchDraft ? (
          <form id="lf-match-form" className="form-stack" onSubmit={submitMatch}>
            {matchError ? <Notice tone="danger">{matchError}</Notice> : null}
            <div className="form-grid-2">
              <Field label={isEnglish ? 'Name' : '名称'} required htmlFor="lf-match-name">
                <TextInput
                  id="lf-match-name"
                  value={matchDraft.name}
                  disabled={saving || offline}
                  maxLength={63}
                  spellCheck={false}
                  autoComplete="off"
                  autoFocus
                  onChange={(event) => updateMatch({ name: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Log Type' : '日志类型'} htmlFor="lf-match-logtype">
                <SelectInput
                  id="lf-match-logtype"
                  value={matchDraft.logType}
                  disabled={saving || offline}
                  onChange={(event) => updateMatch({ logType: event.target.value as LogType })}
                >
                  {LOG_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                  {!LOG_TYPES.includes(matchDraft.logType) ? (
                    <option value={matchDraft.logType}>{matchDraft.logType}</option>
                  ) : null}
                </SelectInput>
              </Field>
            </div>
            <Field
              label={isEnglish ? 'Filter' : '过滤器'}
              required
              htmlFor="lf-match-filter"
              hint={
                isEnglish
                  ? 'Log filter expression; use All Logs for no filter.'
                  : '日志过滤表达式；不过滤请输入 All Logs。'
              }
            >
              <TextInput
                id="lf-match-filter"
                value={matchDraft.filter}
                disabled={saving || offline}
                placeholder="All Logs"
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateMatch({ filter: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Forward Method' : '转发方式'}>
              <div className="lf-forward-methods">
                <Checkbox
                  checked={matchDraft.panorama}
                  disabled={saving || offline}
                  label="Panorama"
                  onChange={(event) => updateMatch({ panorama: event.target.checked })}
                />
                <Checkbox
                  checked={matchDraft.quarantine}
                  disabled={saving || offline}
                  label={isEnglish ? 'Quarantine' : '隔离'}
                  onChange={(event) => updateMatch({ quarantine: event.target.checked })}
                />
              </div>
            </Field>
            <div className="form-grid-2">
              <Field label="SNMP" htmlFor="lf-match-snmp">
                <TagListInput
                  inputId="lf-match-snmp"
                  values={matchDraft.snmp}
                  onChange={(snmp) => updateMatch({ snmp })}
                  isEnglish={isEnglish}
                  ariaLabel="SNMP"
                  placeholder={
                    isEnglish ? 'SNMP trap profile names' : 'SNMP 陷阱配置文件名称'
                  }
                  disabled={saving || offline}
                />
              </Field>
              <Field label="Email" htmlFor="lf-match-email">
                <TagListInput
                  inputId="lf-match-email"
                  values={matchDraft.email}
                  onChange={(email) => updateMatch({ email })}
                  isEnglish={isEnglish}
                  ariaLabel="Email"
                  placeholder={isEnglish ? 'Email profile names' : '邮件配置文件名称'}
                  disabled={saving || offline}
                />
              </Field>
              <Field label="Syslog" htmlFor="lf-match-syslog">
                <TagListInput
                  inputId="lf-match-syslog"
                  values={matchDraft.syslog}
                  onChange={(syslog) => updateMatch({ syslog })}
                  isEnglish={isEnglish}
                  ariaLabel="Syslog"
                  placeholder={isEnglish ? 'Syslog profile names' : 'Syslog 配置文件名称'}
                  disabled={saving || offline}
                />
              </Field>
              <Field label="HTTP" htmlFor="lf-match-http">
                <TagListInput
                  inputId="lf-match-http"
                  values={matchDraft.http}
                  onChange={(http) => updateMatch({ http })}
                  isEnglish={isEnglish}
                  ariaLabel="HTTP"
                  placeholder={isEnglish ? 'HTTP profile names' : 'HTTP 配置文件名称'}
                  disabled={saving || offline}
                />
              </Field>
            </div>
            {matchDraft.builtIn ? (
              <Notice tone="info">
                {isEnglish
                  ? `Built-in actions: ${matchDraft.builtIn}`
                  : `内置动作：${matchDraft.builtIn}`}
              </Notice>
            ) : null}
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
