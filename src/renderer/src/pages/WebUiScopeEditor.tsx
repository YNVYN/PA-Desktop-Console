import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Copy,
  Layers,
  Minus,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Search,
  Trash2
} from 'lucide-react'
import type { PathStep, SchemaNode, XmlElement } from '../lib/configSchema'
import {
  arrayKind,
  asSchemaNode,
  attrOf,
  attrString,
  buildXPath,
  cloneElement,
  emptyElement,
  entryNameAttr,
  entrySupportsName,
  findSchemaChild,
  getArrayEntrySchema,
  isArraySchema,
  isLeafSchema,
  isMissingNodeError,
  isSensitiveLeaf,
  localizedFieldLabel,
  parseConfigResponse,
  schemaChildList,
  serializeElement,
  stripSensitiveValues,
  summarizeEntry
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { uniqueCopyName } from '../lib/copyName'
import { messageOf, unwrap } from '../lib/api'
import { usePagedList } from '../lib/use-paged-list'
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
  Pagination,
  SearchInput,
  SkeletonRows,
  Spinner,
  TextInput
} from '../components/ui'
import { ConfigSchemaPage } from './ConfigSchemaPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import '../components/BulkSelection.css'
import './WebUiScopeEditor.css'

interface WebUiScopeEditorProps {
  pageId: string
  scopeLabel: string
  steps: PathStep[]
  classic?: boolean
  /** Direct child keys to omit from the fixed scope root. */
  excludeRootChildren?: string[]
  /** Only show these direct child keys at the fixed scope root. */
  includeRootChildren?: string[]
  /** Show optional direct leaf fields at the root even when unset. */
  showRootLeaves?: boolean
  /** Render boolean leaves as checkboxes instead of tri-state selects. */
  checkboxBooleans?: boolean
  /** Hide the root scope title when a parent section already displays it. */
  hideRootTitle?: boolean
  /** Put leaf labels beside their controls. */
  inlineRootLabels?: boolean
}

type ArrayView =
  | { kind: 'loading' }
  | { kind: 'fallback' }
  | { kind: 'array'; schema: SchemaNode; entrySchema: SchemaNode }
  | { kind: 'error'; message: string }

interface BulkCheckboxProps {
  checked: boolean
  indeterminate: boolean
  disabled?: boolean
  label?: string
  ariaLabel?: string
  title?: string
  onChange: (checked: boolean) => void
}

function BulkCheckbox({
  checked,
  indeterminate,
  disabled = false,
  label,
  ariaLabel,
  title,
  onChange
}: BulkCheckboxProps): JSX.Element {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <label className="checkbox bulk-checkbox" title={title}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="checkbox-box">
        {indeterminate ? <Minus size={12} strokeWidth={3} /> : <Check size={12} strokeWidth={3} />}
      </span>
      {label ? <span>{label}</span> : null}
    </label>
  )
}

function scopeEntrySupportsDisable(entrySchema: SchemaNode | null): boolean {
  if (!entrySchema) return false
  const node = findSchemaChild(entrySchema, 'disabled')
  return Boolean(node && isLeafSchema(node) && attrString(attrOf(node), 'type') === 'bool')
}

function scopeEntryDisabled(entry: XmlElement): boolean {
  return entry.children.find((child) => child.tag === 'disabled')?.text?.trim() === 'yes'
}

function collectText(element: XmlElement): string {
  const parts: string[] = [element.tag, ...Object.values(element.attributes), element.text]
  for (const child of element.children) parts.push(collectText(child))
  return parts.join(' ')
}

export function WebUiScopeEditor({
  pageId,
  scopeLabel,
  steps,
  classic = false,
  excludeRootChildren,
  includeRootChildren,
  showRootLeaves = false,
  checkboxBooleans = false,
  hideRootTitle = false,
  inlineRootLabels = false
}: WebUiScopeEditorProps): JSX.Element {
  const { offline, notify, confirm, language } = useApp()
  const isEnglish = language === 'en'
  const [view, setView] = useState<ArrayView>({ kind: 'loading' })
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [loadVersion, setLoadVersion] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedState, setSelectedState] = useState<Set<string>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [nameError, setNameError] = useState('')
  const [creating, setCreating] = useState(false)
  const [editor, setEditor] = useState<{ name: string; isNew: boolean } | null>(null)
  const [editorDirty, setEditorDirty] = useState(false)
  const editorDirtyRef = useRef(false)
  const editorSavedRef = useRef(false)

  const baseXPath = useMemo(() => buildXPath(steps), [steps])
  const stepsKey = useMemo(() => JSON.stringify(steps), [steps])

  useEffect(() => {
    let cancelled = false
    setView({ kind: 'loading' })
    const load = async (): Promise<void> => {
      try {
        const module = await import('../assets/panos-schema.json')
        const data: unknown = (module as { default?: unknown }).default ?? module
        const record = data && typeof data === 'object' && !Array.isArray(data)
          ? (data as Record<string, unknown>)
          : null
        const root = asSchemaNode(record?.config) ?? asSchemaNode(data)
        if (!root) {
          if (!cancelled) setView({ kind: 'fallback' })
          return
        }
        let node: SchemaNode | null = root
        for (const step of steps) {
          if (!node) break
          node = findSchemaChild(node, step.key)
        }
        if (cancelled) return
        if (!node || !isArraySchema(node) || arrayKind(node) !== 'entry') {
          setView({ kind: 'fallback' })
          return
        }
        const entrySchema = getArrayEntrySchema(node)
        if (!entrySchema || !entrySupportsName(entrySchema)) {
          setView({ kind: 'fallback' })
          return
        }
        setView({ kind: 'array', schema: node, entrySchema })
      } catch (schemaError) {
        if (!cancelled) setView({ kind: 'error', message: messageOf(schemaError) })
      }
    }
    void load()
    return () => {
      cancelled = true
    }
    // stepsKey captures the step identity for the page's fixed scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepsKey])

  const arraySchema = view.kind === 'array' ? view.schema : null
  const entrySchema = view.kind === 'array' ? view.entrySchema : null
  const supportsDisable = scopeEntrySupportsDisable(entrySchema)

  useEffect(() => {
    if (view.kind !== 'array') return
    if (offline) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    const load = async (): Promise<void> => {
      try {
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: baseXPath })
        )
        if (cancelled) return
        const tree = parseConfigResponse(result.raw, steps)
        if (tree && arraySchema) stripSensitiveValues(tree, arraySchema)
        const list = (tree?.children ?? []).filter(
          (child) =>
            child.tag === 'entry' &&
            typeof child.attributes.name === 'string' &&
            child.attributes.name !== ''
        )
        setEntries(list)
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setEntries([])
        } else {
          setError(messageOf(loadError))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [arraySchema, baseXPath, loadVersion, offline, steps, view.kind])

  useEffect(() => {
    setSelectedState((current) => {
      if (current.size === 0) return current
      const names = new Set(entries.map((entry) => entry.attributes.name))
      let changed = false
      const next = new Set<string>()
      for (const name of current) {
        if (names.has(name)) next.add(name)
        else changed = true
      }
      return changed ? next : current
    })
  }, [entries])

  const entryLabelOf = useCallback(
    (entry: XmlElement): string => entry.attributes.name ?? '',
    []
  )

  const searchBlob = useCallback((entry: XmlElement): string => {
    const name = entryLabelOf(entry)
    const summary = entrySchema ? summarizeEntry(entrySchema, entry, 3, true) : []
    return [name, ...summary.map((item) => `${item.label} ${item.value}`), collectText(entry)]
      .join(' ')
      .toLowerCase()
  }, [entryLabelOf, entrySchema])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter((entry) => searchBlob(entry).includes(needle))
  }, [entries, query, searchBlob])

  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query, 20)

  const filteredNames = useMemo(
    () => new Set(filtered.map((entry) => entry.attributes.name ?? '')),
    [filtered]
  )
  const selectedNames = useMemo(
    () => new Set([...selectedState].filter((name) => filteredNames.has(name))),
    [selectedState, filteredNames]
  )

  useEffect(() => {
    setSelectedState((current) => {
      if (current.size === 0) return current
      let changed = false
      const next = new Set<string>()
      for (const name of current) {
        if (filteredNames.has(name)) next.add(name)
        else changed = true
      }
      return changed ? next : current
    })
  }, [filteredNames])

  const allPageSelected =
    pageItems.length > 0 &&
    pageItems.every((entry) => selectedNames.has(entry.attributes.name ?? ''))
  const somePageSelected =
    !allPageSelected && pageItems.some((entry) => selectedNames.has(entry.attributes.name ?? ''))
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((entry) => selectedNames.has(entry.attributes.name ?? ''))
  const someFilteredSelected = !allFilteredSelected && selectedNames.size > 0

  const selectionDisabled = offline || bulkDeleting || busy
  const writingDisabled = offline || bulkDeleting || busy

  const entryXPath = useCallback(
    (name: string): string => buildXPath([...steps, { key: 'entry', name }]),
    [steps]
  )

  const setRowSelected = (name: string, checked: boolean): void => {
    setSelectedState((current) => {
      if (checked ? current.has(name) : !current.has(name)) return current
      const next = new Set(current)
      if (checked) next.add(name)
      else next.delete(name)
      return next
    })
  }

  const setPageSelected = (checked: boolean): void => {
    setSelectedState((current) => {
      const next = new Set(current)
      for (const entry of pageItems) {
        const name = entry.attributes.name
        if (!name) continue
        if (checked) next.add(name)
        else next.delete(name)
      }
      return next
    })
  }

  const setFilteredSelected = (checked: boolean): void => {
    setSelectedState((current) => {
      const next = new Set(current)
      for (const entry of filtered) {
        const name = entry.attributes.name
        if (!name) continue
        if (checked) next.add(name)
        else next.delete(name)
      }
      return next
    })
  }

  const clearSelection = (): void => {
    setSelectedState((current) => (current.size === 0 ? current : new Set()))
  }

  const maxNameLength = useMemo(() => {
    if (!entrySchema) return 63
    const max = Number(attrString(entryNameAttr(entrySchema), 'maxlen'))
    return Number.isFinite(max) && max > 0 ? max : 63
  }, [entrySchema])

  const reload = (): void => {
    setLoadVersion((value) => value + 1)
  }

  const removeOne = async (name: string): Promise<void> => {
    if (writingDisabled) return
    const ok = await confirm({
      title: '删除条目',
      message: `确定删除“${name}”吗？`,
      details: ['删除会立即写入防火墙候选配置，提交后生效。'],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    setBusy(true)
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(name) }))
      setEntries((current) => current.filter((entry) => entry.attributes.name !== name))
      setSelectedState((current) => {
        if (!current.has(name)) return current
        const next = new Set(current)
        next.delete(name)
        return next
      })
      notify(`已删除“${name}”（尚未提交）。`, 'success')
    } catch (deleteError) {
      notify(`删除失败：${messageOf(deleteError)}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const removeSelected = async (): Promise<void> => {
    if (writingDisabled) return
    const targets = filtered.filter((entry) => selectedNames.has(entry.attributes.name ?? ''))
    if (targets.length === 0) return
    const names = targets.map((entry) => entry.attributes.name ?? '').filter(Boolean)
    const preview = names.slice(0, 3).map((name) => `“${name}”`).join('、')
    const more = names.length > 3 ? ` 等共 ${names.length} 项` : ''
    const ok = await confirm({
      title: '删除所选条目',
      message: `确定删除所选的 ${targets.length} 个条目吗？`,
      details: [
        `待删除：${preview + more}`,
        '删除会立即写入防火墙候选配置，提交后生效。'
      ],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    setBulkDeleting(true)
    setBulkProgress({ done: 0, total: targets.length })
    const succeeded = new Set<string>()
    const failed: Array<{ name: string; message: string }> = []
    try {
      for (const [index, entry] of targets.entries()) {
        const name = entry.attributes.name ?? ''
        try {
          await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(name) }))
          succeeded.add(name)
        } catch (deleteError) {
          failed.push({ name, message: messageOf(deleteError) })
        }
        setBulkProgress({ done: index + 1, total: targets.length })
      }
    } finally {
      if (succeeded.size > 0) {
        setEntries((current) =>
          current.filter((entry) => !succeeded.has(entry.attributes.name ?? ''))
        )
        setSelectedState((current) => {
          const next = new Set(current)
          for (const name of succeeded) next.delete(name)
          return next
        })
      }
      setBulkDeleting(false)
      setBulkProgress(null)
    }
    const failurePreview = failed
      .slice(0, 2)
      .map((item) => `${item.name}（${item.message}）`)
      .join('；')
    const failureSummary =
      failed.length > 2 ? `${failurePreview} 等 ${failed.length} 项` : failurePreview
    if (failed.length === 0) {
      notify(`已删除 ${succeeded.size} 个条目`, 'success')
    } else if (succeeded.size === 0) {
      notify(`删除所选失败：${failureSummary}`, 'error')
    } else {
      notify(`已删除 ${succeeded.size} 项，${failed.length} 项失败：${failureSummary}`, 'error')
    }
  }

  const openEditor = (name: string, isNew: boolean): void => {
    editorDirtyRef.current = false
    editorSavedRef.current = false
    setEditorDirty(false)
    setEditor({ name, isNew })
  }

  const handleEditorDirty = useCallback((dirty: boolean): void => {
    editorDirtyRef.current = dirty
    setEditorDirty(dirty)
  }, [])

  const handleEditorSaved = useCallback((): void => {
    editorSavedRef.current = true
    setEditor(null)
    setEditorDirty(false)
    editorDirtyRef.current = false
    setLoadVersion((value) => value + 1)
  }, [])

  const closeEditor = async (): Promise<void> => {
    if (!editor) return
    if (editorDirtyRef.current) {
      const ok = await confirm({
        title: editor.isNew ? '放弃新增条目？' : '放弃未保存的修改？',
        message: editor.isNew
          ? '已填写但尚未保存的内容将丢失，新建的空条目也会被删除。'
          : '当前条目有尚未保存的修改，关闭后会丢失。',
        confirmLabel: '放弃并关闭',
        danger: true
      })
      if (!ok) return
    }
    const target = editor
    const shouldCleanup = target.isNew && !editorSavedRef.current
    setEditor(null)
    setEditorDirty(false)
    editorDirtyRef.current = false
    if (shouldCleanup) {
      try {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(target.name) }))
        setLoadVersion((value) => value + 1)
      } catch (cleanupError) {
        notify(`清理新建空条目失败：${messageOf(cleanupError)}`, 'error')
        setLoadVersion((value) => value + 1)
      }
    }
  }

  const validateEntryName = (value: string): string => {
    const trimmed = value.trim()
    if (!trimmed) return '请输入名称。'
    if (/[\r\n]/.test(trimmed)) return '名称不能包含换行。'
    if (trimmed.length > maxNameLength) return `名称不能超过 ${maxNameLength} 个字符。`
    const nameAttr = entrySchema ? entryNameAttr(entrySchema) : null
    if (!nameAttr) return ''
    const subtype = attrString(nameAttr, 'subtype')
    const regex = attrString(nameAttr, 'regex')
    if (regex) {
      try {
        if (!new RegExp(regex).test(trimmed)) return '名称格式不正确，请检查是否包含不允许的字符。'
      } catch {
        // Fall through to the generic subtype check when a schema regex is not usable in JS.
      }
    } else if (subtype === 'object-name' && !/^[A-Za-z0-9._-]+$/.test(trimmed)) {
      return '名称只能包含字母、数字、点、下划线和短横线。'
    }
    return ''
  }

  const toggleDisabled = async (entry: XmlElement): Promise<void> => {
    if (writingDisabled || busy || !supportsDisable) return
    const name = entry.attributes.name ?? ''
    if (!name) return
    const nextDisabled = !scopeEntryDisabled(entry)
    const updated = cloneElement(entry)
    updated.children = updated.children.filter((child) => child.tag !== 'disabled')
    if (nextDisabled) {
      const disabledNode = emptyElement('disabled')
      disabledNode.text = 'yes'
      updated.children.push(disabledNode)
    }
    setBusy(true)
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: entryXPath(name),
          element: serializeElement(updated)
        })
      )
      notify(nextDisabled ? `已禁用“${name}”（尚未提交）。` : `已启用“${name}”（尚未提交）。`, 'success')
      setLoadVersion((value) => value + 1)
    } catch (toggleError) {
      notify(`切换条目状态失败：${messageOf(toggleError)}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const copyEntry = async (source: XmlElement): Promise<void> => {
    if (writingDisabled || busy) return
    const sourceName = source.attributes.name ?? ''
    if (!sourceName) return
    const copyName = uniqueCopyName(
      sourceName,
      entries.map((entry) => entry.attributes.name ?? '').filter(Boolean),
      maxNameLength
    )
    const nameProblem = validateEntryName(copyName)
    if (nameProblem) {
      notify(nameProblem, 'error')
      return
    }
    setBusy(true)
    try {
      const copy = cloneElement(source)
      copy.attributes.name = copyName
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: baseXPath,
          element: serializeElement(copy)
        })
      )
      notify(`已复制“${sourceName}”为“${copyName}”（尚未提交）。`, 'success')
      setLoadVersion((value) => value + 1)
    } catch (copyError) {
      notify(`复制失败：${messageOf(copyError)}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const createEntry = async (): Promise<void> => {
    if (writingDisabled || creating) return
    const name = newName.trim()
    if (!name) {
      notify('请输入条目名称。', 'error')
      return
    }
    if (name.length > maxNameLength) {
      notify(`条目名称不能超过 ${maxNameLength} 个字符。`, 'error')
      return
    }
    const problem = validateEntryName(name)
    if (problem) {
      setNameError(problem)
      return
    }
    if (entries.some((entry) => entry.attributes.name === name)) {
      setNameError(`名称“${name}”已存在。`)
      return
    }
    setCreating(true)
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: baseXPath,
          element: serializeElement(emptyElement('entry', { name }))
        })
      )
      setNewOpen(false)
      setNewName('')
      openEditor(name, true)
    } catch (createError) {
      notify(`新增失败：${messageOf(createError)}`, 'error')
    } finally {
      setCreating(false)
    }
  }

  if (classic) {
    const label = (zh: string, en: string): string => (isEnglish ? en : zh)
    if (view.kind === 'loading') {
      return <div className="cwui-banner">{label('正在加载配置表单…', 'Loading configuration form…')}</div>
    }
    if (view.kind === 'error') {
      return <div className="cwui-banner cwui-banner-error">{label('加载配置 schema 失败：', 'Failed to load configuration schema: ')}{view.message}</div>
    }
    if (view.kind === 'fallback') {
      return <ConfigSchemaPage key={`${pageId}:${stepsKey}`} initialSteps={steps} rootLabel={scopeLabel} embedded excludeRootChildren={excludeRootChildren} includeRootChildren={includeRootChildren} showRootLeaves={showRootLeaves} checkboxBooleans={checkboxBooleans} hideRootTitle={hideRootTitle} inlineRootLabels={inlineRootLabels} />
    }
    const singleSelected = selectedNames.size === 1 ? entries.find((entry) => selectedNames.has(entry.attributes.name ?? '')) : undefined
    const leafFields = entrySchema
      ? schemaChildList(entrySchema)
          .filter(({ key, node }) => key !== 'disabled' && !key.startsWith('@') && key !== 'choice' && isLeafSchema(node) && !isSensitiveLeaf(key, attrOf(node)))
          .slice(0, 3)
      : []
    const columns = [
      { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 220, render: (entry: XmlElement) => {
        const name = entry.attributes.name ?? ''
        return <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEditor(name, false) }}>{name}</button>
      } },
      ...leafFields.map(({ key, node }) => ({
        key: `field-${key}`,
        label: localizedFieldLabel(node, key).toUpperCase(),
        width: 180,
        render: (entry: XmlElement) => entry.children.find((child) => child.tag === key)?.text?.trim() || '—'
      })),
      { key: 'summary', label: isEnglish ? 'CONFIGURATION SUMMARY' : '配置摘要', width: leafFields.length > 0 ? 480 : 760, render: (entry: XmlElement) => {
        const summary = entrySchema ? summarizeEntry(entrySchema, entry, 4, true) : []
        return summary.length > 0 ? summary.map((item) => `${item.label}: ${item.value === '' ? '—' : item.value}`).join(' · ') : '—'
      } }
    ]
    const actions = [
      { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <Plus size={14} />, onClick: () => { setNameError(''); setNewOpen(true) }, disabled: writingDisabled || loading },
      { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <Trash2 size={14} />, onClick: () => void removeSelected(), disabled: writingDisabled || selectedNames.size === 0 },
      { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => { if (singleSelected) void copyEntry(singleSelected) }, disabled: writingDisabled || !singleSelected },
      { key: 'toggle', label: singleSelected && scopeEntryDisabled(singleSelected) ? (isEnglish ? 'Enable' : '启用') : (isEnglish ? 'Disable' : '禁用'), icon: <Power size={14} />, onClick: () => { if (singleSelected) void toggleDisabled(singleSelected) }, disabled: writingDisabled || !supportsDisable || !singleSelected, hidden: !supportsDisable },
      { key: 'export', label: 'PDF/CSV', icon: <Layers size={14} />, onClick: () => {
        const header = ['Name', 'Configuration Summary']
        const lines = filtered.map((entry) => {
          const summary = entrySchema ? summarizeEntry(entrySchema, entry, 3, true).map((item) => `${item.label}: ${item.value}`).join('; ') : ''
          return [entry.attributes.name ?? '', summary].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')
        })
        const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = `${pageId.replace(/[^a-z0-9]+/gi, '-')}.csv`
        anchor.click()
        URL.revokeObjectURL(url)
      } }
    ]
    return (
      <div className="cwui-classic-scope">
        {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：配置编辑已禁用。'}</div> : null}
        {error ? (
          <div className="cwui-banner cwui-banner-error">
            {isEnglish ? 'Failed to load entries: ' : '条目读取失败：'}{error}
            <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
          </div>
        ) : null}
        <div className="cwui-topline">
          <CwSearchBar value={query} onChange={setQuery} count={filtered.length} isEnglish={isEnglish} />
        </div>
        <CwGrid groups={[{ columns }]} rows={filtered} rowKey={(entry) => entry.attributes.name ?? ''} selectedKeys={[...selectedNames]} onSelectKeys={(keys) => setSelectedState(new Set(keys))} loading={loading} isEnglish={isEnglish} />
        <CwActionBar actions={actions} />
        {newOpen ? (
          <CwDialog
            title={`${isEnglish ? 'Add' : '新增'} ${scopeLabel}`}
            isEnglish={isEnglish}
            onCancel={() => { setNewOpen(false); setNameError('') }}
            onConfirm={() => void createEntry()}
            confirmDisabled={creating || offline || !newName.trim()}
            width={400}
          >
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}>
                <input id="cw-scope-new-name" className={`cwui-input ${nameError ? 'is-invalid' : ''}`} value={newName} autoFocus spellCheck={false} autoComplete="off" maxLength={maxNameLength} placeholder={isEnglish ? 'Enter a name' : '输入名称'} onChange={(event) => { setNewName(event.target.value); if (nameError) setNameError('') }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void createEntry() } }} />
              </CwFormRow>
              {nameError ? <div className="cwui-form-error">{nameError}</div> : null}
              <div className="cwui-form-note">{isEnglish ? 'Create and continue filling in details; only the candidate configuration is changed.' : '创建后可继续填写详细字段；仅写入候选配置，提交后生效。'}</div>
            </div>
          </CwDialog>
        ) : null}
        {editor ? (
          <CwDialog
            title={`${editor.isNew ? (isEnglish ? 'Add' : '新建') : (isEnglish ? 'Edit' : '编辑')} “${editor.name}”`}
            isEnglish={isEnglish}
            onCancel={() => void closeEditor()}
            onConfirm={() => void closeEditor()}
            width={760}
            footer={<button type="button" className="cwui-btn" onClick={() => void closeEditor()}>{isEnglish ? 'Close' : '关闭'}</button>}
          >
            <div className="webui-entry-editor">
              <ConfigSchemaPage
                key={`${editor.name}:${editor.isNew ? 'new' : 'edit'}`}
                initialSteps={[...steps, { key: 'entry', name: editor.name }]}
                rootLabel={editor.name}
                embedded
                onSaved={handleEditorSaved}
                onDirtyChange={handleEditorDirty}
              />
            </div>
          </CwDialog>
        ) : null}
      </div>
    )
  }

  if (view.kind === 'loading') {
    return (
      <div className="schema-state webui-scope-schema-state">
        <Spinner size={18} /> 正在加载配置表单…
      </div>
    )
  }

  if (view.kind === 'error') {
    return (
      <Notice tone="danger">加载配置 schema 失败：{view.message}</Notice>
    )
  }

  if (view.kind === 'fallback') {
    return (
      <ConfigSchemaPage
        key={`${pageId}:${stepsKey}`}
        initialSteps={steps}
        rootLabel={scopeLabel}
        embedded
      />
    )
  }

  return (
    <div className="webui-array-panel panel">
      <div className="panel-toolbar webui-array-toolbar">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="搜索名称或字段值..."
        />
        <div className="toolbar-meta webui-array-toolbar-meta">
          {query ? (
            <Badge tone="blue">筛选出 {total} 条</Badge>
          ) : (
            <span>共 {entries.length} 条</span>
          )}
          <IconButton
            label="刷新列表"
            onClick={reload}
            disabled={loading || offline || bulkDeleting}
          >
            <RefreshCw size={16} className={loading ? 'spin' : ''} />
          </IconButton>
          <Button
            variant="primary"
            icon={<Plus size={16} />}
            onClick={() => {
              setNewName('')
              setNewOpen(true)
            }}
            disabled={writingDisabled || loading}
            title={offline ? '离线状态下无法修改配置' : undefined}
          >
            添加
          </Button>
        </div>
      </div>

      {offline ? (
        <div className="webui-array-notice">
          <Notice tone="warning">设备不可达，离线状态下无法读取或修改此列表。</Notice>
        </div>
      ) : null}
      {error ? (
        <div className="webui-array-notice">
          <Notice tone="danger">
            读取条目失败：{error}
            <div className="schema-inline-actions">
              <Button variant="secondary" icon={<RefreshCw size={14} />} onClick={reload}>
                重试
              </Button>
            </div>
          </Notice>
        </div>
      ) : null}

      {loading && entries.length === 0 ? (
        <SkeletonRows rows={7} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={query ? <Search size={24} /> : <Layers size={24} />}
          title={query ? '没有匹配的条目' : '还没有条目'}
          description={
            query ? '请尝试调整搜索关键词。' : '新建的条目将写入候选配置，提交后生效。'
          }
          action={
            query ? (
              <Button onClick={() => setQuery('')}>清除搜索</Button>
            ) : (
              <Button
                variant="primary"
                icon={<Plus size={16} />}
                onClick={() => {
                  setNewName('')
                  setNewOpen(true)
                }}
                disabled={writingDisabled}
              >
                添加
              </Button>
            )
          }
        />
      ) : (
        <>
          <div className="bulk-bar">
            <BulkCheckbox
              checked={allFilteredSelected}
              indeterminate={someFilteredSelected}
              disabled={selectionDisabled}
              label={`全选筛选结果（${total}）`}
              ariaLabel="全选筛选结果"
              onChange={setFilteredSelected}
            />
            <span className="bulk-count">{`已选 ${selectedNames.size} 项`}</span>
            {bulkDeleting && bulkProgress ? (
              <span className="bulk-progress" aria-live="polite">
                {`正在删除 ${bulkProgress.done}/${bulkProgress.total}`}
              </span>
            ) : null}
            <div className="bulk-actions">
              {selectedNames.size > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={clearSelection}
                  disabled={bulkDeleting}
                >
                  清除选择
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="danger"
                icon={<Trash2 size={15} />}
                onClick={() => void removeSelected()}
                disabled={offline || selectedNames.size === 0 || bulkDeleting || busy}
                loading={bulkDeleting}
                title={offline ? '离线状态下无法修改配置' : undefined}
              >
                删除所选
              </Button>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table bulk-table webui-array-table">
              <thead>
                <tr>
                  <th className="bulk-select-col" scope="col">
                    <BulkCheckbox
                      checked={allPageSelected}
                      indeterminate={somePageSelected}
                      disabled={selectionDisabled}
                      ariaLabel="全选当前页"
                      title="全选当前页"
                      onChange={setPageSelected}
                    />
                  </th>
                  <th className="webui-array-name-col" scope="col">名称</th>
                  <th scope="col">配置摘要</th>
                  <th className="col-actions" scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const summary = summarizeEntry(entrySchema, entry, 3, true)
                  const selected = selectedNames.has(name)
                  const disabled = supportsDisable && scopeEntryDisabled(entry)
                  return (
                    <tr key={name} className={[selected ? 'bulk-row-selected' : '', disabled ? 'row-disabled' : ''].filter(Boolean).join(' ') || undefined}>
                      <td
                        className="bulk-select-col"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <Checkbox
                          checked={selected}
                          onChange={(event) => setRowSelected(name, event.target.checked)}
                          disabled={selectionDisabled}
                          aria-label={`选择 ${name}`}
                        />
                      </td>
                      <td className="webui-array-name-cell">
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => openEditor(name, false)}
                          disabled={writingDisabled}
                        >
                          {name}
                        </button>
                        {disabled ? <Badge tone="amber">已禁用</Badge> : null}
                      </td>
                      <td>
                        {summary.length > 0 ? (
                          <div className="webui-array-summary">
                            {summary.map((item, index) => (
                              <span className="webui-array-kv" key={`${item.label}-${index}`}>
                                <span>{item.label}</span>
                                <code>{item.value === '' ? '—' : item.value}</code>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="webui-array-empty-summary">—</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          {supportsDisable ? (
                            <IconButton
                              label={disabled ? `启用条目 ${name}` : `禁用条目 ${name}`}
                              onClick={() => void toggleDisabled(entry)}
                              disabled={writingDisabled || busy}
                            >
                              {disabled ? <Power size={15} /> : <PowerOff size={15} />}
                            </IconButton>
                          ) : null}
                          <IconButton
                            label={`复制 ${name}`}
                            onClick={() => void copyEntry(entry)}
                            disabled={writingDisabled || busy}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label="编辑"
                            onClick={() => openEditor(name, false)}
                            disabled={writingDisabled}
                          >
                            <Pencil size={16} />
                          </IconButton>
                          <IconButton
                            label="删除"
                            tone="danger"
                            onClick={() => void removeOne(name)}
                            disabled={writingDisabled}
                          >
                            <Trash2 size={16} />
                          </IconButton>
                        </div>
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

      <Modal
        open={newOpen}
        title="添加"
        onClose={() => {
          if (creating) return
          setNewOpen(false)
          setNewName('')
          setNameError('')
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setNewOpen(false)
                setNewName('')
                setNameError('')
              }}
              disabled={creating}
            >
              取消
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={15} />}
              onClick={() => void createEntry()}
              loading={creating}
              disabled={creating || !newName.trim()}
            >
              创建
            </Button>
          </>
        }
      >
        <Field
          label="名称"
          hint={`名称用于唯一标识当前对象；最多 ${maxNameLength} 个字符。`}
          error={nameError || undefined}
        >
          <TextInput
            value={newName}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            maxLength={maxNameLength}
            placeholder="输入名称"
            onChange={(event) => {
              setNewName(event.target.value)
              if (nameError) setNameError('')
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void createEntry()
              }
            }}
          />
        </Field>
        <div className="webui-array-modal-hint">
          创建后可继续填写详细字段；仅写入候选配置，提交后生效。
        </div>
      </Modal>

      <Drawer
        open={editor !== null}
        title={editor ? `${editor.isNew ? '新建' : '编辑'}“${editor.name}”` : ''}
        description={
          editorDirty
            ? '有未保存的修改；保存后写入候选配置，提交后生效。'
            : '修改保存到候选配置；提交后生效。'
        }
        width={760}
        onClose={() => void closeEditor()}
      >
        {editor ? (
          <div className="webui-entry-editor">
            <ConfigSchemaPage
              key={`${editor.name}:${editor.isNew ? 'new' : 'edit'}`}
              initialSteps={[...steps, { key: 'entry', name: editor.name }]}
              rootLabel={editor.name}
              embedded
              onSaved={handleEditorSaved}
              onDirtyChange={handleEditorDirty}
            />
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
