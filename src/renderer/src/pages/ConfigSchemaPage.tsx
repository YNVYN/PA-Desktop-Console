import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  Copy,
  ChevronRight,
  FileText,
  Folder,
  Layers,
  Lock,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2
} from 'lucide-react'
import type {
  NavChild,
  PathStep,
  SchemaAttr,
  SchemaContext,
  SchemaIndexEntry,
  SchemaNode,
  XmlElement
} from '../lib/configSchema'
import {
  applyChoiceSelection,
  arrayKind,
  asSchemaNode,
  attrOf,
  attrString,
  buildXPath,
  cloneElement,
  constraintHintText,
  directNavChildren,
  entryNameAttr,
  emptyElement,
  emptyRootForSteps,
  entrySupportsName,
  fieldHelpText,
  fieldLabel,
  localizedFieldHelpText,
  localizedFieldLabel,
  findActiveContext,
  findElementAtPath,
  findSchemaChild,
  flattenSchemaDescendants,
  getArrayEntrySchema,
  getArrayMemberSchema,
  getChoiceBranches,
  initialContexts,
  isArraySchema,
  isAttributeField,
  isChoiceSchema,
  isLeafSchema,
  isMissingNodeError,
  isRequiredNode,
  isSensitiveLeaf,
  isUnionSchema,
  nodeTypeOf,
  parseConfigResponse,
  removeElementsAtPath,
  searchSchemaIndex,
  searchTargetSteps,
  serializeElement,
  setElementTextAtPath,
  stripSensitiveValues,
  summarizeEntry
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { uniqueCopyName } from '../lib/copyName'
import { messageOf, unwrap } from '../lib/api'
import {
  Badge,
  Button,
  Checkbox,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  Spinner,
  TextInput
} from '../components/ui'
import './ConfigSchemaPage.css'

interface ChoiceEdit {
  path: string[]
  branches: string[]
  selected: string | null
}

interface LeafEditData {
  path: string[]
  value: string | null
}

type EditMap<T> = Record<string, T>

interface HiddenLeaf {
  key: string
  path: string[]
  node: SchemaNode
}

const NODE_TYPE_LABEL: Record<string, string> = {
  sequence: '对象',
  array: '数组',
  element: '字段',
  union: '联合',
  choice: '选择',
  'attr-req': '名称属性'
}

function pathId(path: string[]): string {
  return path.length === 0 ? 'root' : path.join('/')
}

function safeDomId(path: string[]): string {
  return `schema-field-${pathId(path).replace(/[^A-Za-z0-9_-]/g, '_')}`
}

function stepsAreEqual(left: PathStep[], right: PathStep[]): boolean {
  return (
    left.length === right.length &&
    left.every((step, index) => step.key === right[index].key && step.name === right[index].name)
  )
}

async function fetchSchemaTree(steps: PathStep[]): Promise<XmlElement | null> {
  const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: buildXPath(steps) }))
  return parseConfigResponse(result.raw, steps)
}

async function fetchSchemaTreeForSave(steps: PathStep[]): Promise<XmlElement> {
  try {
    return (await fetchSchemaTree(steps)) ?? emptyRootForSteps(steps)
  } catch (error) {
    if (isMissingNodeError(error)) return emptyRootForSteps(steps)
    throw error
  }
}

function nodeTypeText(node: SchemaNode | null): string {
  return NODE_TYPE_LABEL[nodeTypeOf(node)] ?? nodeTypeOf(node)
}

function enumOptions(attr: SchemaAttr): Array<{ value: string; help?: string }> {
  if (!Array.isArray(attr.enum)) return []
  const out: Array<{ value: string; help?: string }> = []
  for (const item of attr.enum) {
    if (!item || typeof item !== 'object') continue
    const value = (item as { value?: unknown }).value
    if (typeof value !== 'string') continue
    const help = (item as { 'help-string'?: unknown })['help-string']
    out.push({ value, help: typeof help === 'string' ? help : undefined })
  }
  return out
}

function optionLabel(option: { value: string; help?: string }): string {
  return option.value
}

function isBranchUnder(path: string[], parentPath: string[], branches: Set<string>): string | null {
  if (path.length <= parentPath.length) return null
  for (let index = 0; index < parentPath.length; index += 1) {
    if (path[index] !== parentPath[index]) return null
  }
  const branch = path[parentPath.length]
  return branches.has(branch) ? branch : null
}

function pruneEditMap<T extends { path: string[] }>(
  map: EditMap<T>,
  parentPath: string[],
  branches: Set<string>,
  selected: string | null
): EditMap<T> {
  const next: EditMap<T> = {}
  for (const [key, edit] of Object.entries(map)) {
    const branch = isBranchUnder(edit.path, parentPath, branches)
    if (branch !== null && branch !== selected) continue
    next[key] = edit
  }
  return next
}

function pruneExpanded(
  map: Record<string, true>,
  parentPath: string[],
  branches: Set<string>,
  selected: string | null
): Record<string, true> {
  const next: Record<string, true> = {}
  for (const [key, value] of Object.entries(map)) {
    const path = key === 'root' ? [] : key.split('/')
    const branch = isBranchUnder(path, parentPath, branches)
    if (branch !== null && branch !== selected) continue
    next[key] = value
  }
  return next
}

export interface ConfigSchemaPageProps {
  /** Fixed schema path for a dedicated native page. */
  initialSteps?: PathStep[]
  /** Label shown for the fixed scope root. */
  rootLabel?: string
  /** Hide the generic page header and sidebar. */
  embedded?: boolean
  /** Called after a successful write to candidate configuration. */
  onSaved?: () => void
  /** Reports whether the embedded form currently has unsaved edits. */
  onDirtyChange?: (dirty: boolean) => void
  /** Direct child keys to omit from the fixed scope root only. */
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

function sameSteps(left: PathStep[], right: PathStep[] | undefined): boolean {
  if (!right || left.length !== right.length) return false
  return left.every(
    (step, index) => step.key === right[index].key && step.name === right[index].name
  )
}

function disabledLeafForEntry(entrySchema: SchemaNode | null): SchemaNode | null {
  if (!entrySchema) return null
  for (const { key, node } of schemaChildNodes(entrySchema)) {
    if (key !== 'disabled' || !isLeafSchema(node)) continue
    const attr = attrOf(node)
    if (attrString(attr, 'type') === 'bool') return node
  }
  return null
}

function isEntryDisabled(entryXml: XmlElement): boolean {
  const node = entryXml.children.find((child) => child.tag === 'disabled')
  return node?.text?.trim() === 'yes'
}

export function ConfigSchemaPage({
  initialSteps,
  rootLabel,
  embedded = false,
  onSaved,
  onDirtyChange,
  excludeRootChildren,
  includeRootChildren,
  showRootLeaves = false,
  checkboxBooleans = false,
  hideRootTitle = false,
  inlineRootLabels = false
}: ConfigSchemaPageProps = {}): JSX.Element {
  const { session, notify, confirm, offline } = useApp()
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const contexts = useMemo(
    () =>
      initialSteps && initialSteps.length > 0
        ? [{ id: 'fixed-scope', label: rootLabel ?? '配置', steps: initialSteps }]
        : initialContexts(vsys),
    [initialSteps, rootLabel, vsys]
  )
  const [schema, setSchema] = useState<SchemaNode | null>(null)
  const [schemaLoading, setSchemaLoading] = useState(true)
  const [schemaError, setSchemaError] = useState<string | null>(null)
  const [steps, setSteps] = useState<PathStep[]>(() =>
    initialSteps && initialSteps.length > 0 ? initialSteps : initialContexts(vsys)[0].steps
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [loadVersion, setLoadVersion] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [leafEdits, setLeafEdits] = useState<EditMap<LeafEditData>>({})
  const [choiceEdits, setChoiceEdits] = useState<EditMap<ChoiceEdit>>({})
  const [expanded, setExpanded] = useState<Record<string, true>>({})
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const draftRef = useRef<XmlElement | null>(null)
  const [leafInput, setLeafInput] = useState('')
  const [leafOriginal, setLeafOriginal] = useState('')
  const [memberDraft, setMemberDraft] = useState<string[]>([])
  const [memberOriginal, setMemberOriginal] = useState<string[]>([])
  const [newEntryName, setNewEntryName] = useState('')
  const [entryLimit, setEntryLimit] = useState(100)

  const currentSchema = useMemo(
    () => (schema ? resolveCurrent(schema, steps) : null),
    [schema, steps]
  )
  const currentXPath = useMemo(() => buildXPath(steps), [steps])
  const currentType = currentSchema ? nodeTypeOf(currentSchema) : ''
  const currentIsLeaf = isLeafSchema(currentSchema)
  const currentIsArray = isArraySchema(currentSchema)
  const currentArrayKind = currentSchema ? arrayKind(currentSchema) : 'none'
  const leafFormDirty =
    currentIsLeaf &&
    (isSensitiveLeaf(steps[steps.length - 1]?.key ?? '', attrOf(currentSchema))
      ? leafInput !== ''
      : leafInput !== leafOriginal)
  const memberFormDirty =
    currentArrayKind === 'member' && JSON.stringify(memberDraft) !== JSON.stringify(memberOriginal)
  const objectFormDirty = Object.keys(leafEdits).length > 0 || Object.keys(choiceEdits).length > 0
  const hasPendingChanges =
    currentArrayKind === 'member'
      ? memberFormDirty
      : currentIsLeaf
        ? leafFormDirty
        : objectFormDirty
  useEffect(() => {
    onDirtyChange?.(hasPendingChanges)
  }, [hasPendingChanges, onDirtyChange])
  const activeContext = useMemo(() => findActiveContext(contexts, steps), [contexts, steps])
  const navChildren = useMemo(() => directNavChildren(currentSchema), [currentSchema])
  const searchIndex = useMemo(() => flattenSchemaDescendants(currentSchema, true), [currentSchema])
  const searchResults = useMemo(
    () => searchSchemaIndex(searchIndex, searchQuery, 80),
    [searchIndex, searchQuery]
  )

  const loadSchema = useCallback(async (): Promise<void> => {
    setSchemaLoading(true)
    setSchemaError(null)
    try {
      const module = await import('../assets/panos-schema.json')
      const data: unknown = (module as { default?: unknown }).default ?? module
      const wrapped = data && typeof data === 'object' && !Array.isArray(data)
        ? asSchemaNode((data as Record<string, unknown>).config)
        : null
      const root = wrapped ?? asSchemaNode(data)
      if (!root) throw new Error('panos-schema.json 不是有效的 schema 对象')
      setSchema(root)
    } catch (loadError) {
      setSchemaError(messageOf(loadError))
    } finally {
      setSchemaLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSchema()
  }, [loadSchema])

  const resetEditingState = useCallback((): void => {
    setLeafEdits({})
    setChoiceEdits({})
    setExpanded({})
    setSaveError(null)
    setLeafInput('')
    setLeafOriginal('')
    setMemberDraft([])
    setMemberOriginal([])
    setNewEntryName('')
    setEntryLimit(100)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    resetEditingState()
    draftRef.current = null

    if (!currentSchema) {
      setLoading(false)
      return
    }
    if (offline) {
      setLoading(false)
      return
    }

    const load = async (): Promise<void> => {
      try {
        const tree = await fetchSchemaTreeForSave(steps)
        if (cancelled) return
        stripSensitiveValues(tree, currentSchema)
        draftRef.current = tree
        if (isLeafSchema(currentSchema)) {
          setLeafInput(tree.text)
          setLeafOriginal(tree.text)
        }
        if (isArraySchema(currentSchema) && arrayKind(currentSchema) === 'member') {
          const values = tree.children.filter((child) => child.tag === 'member').map((child) => child.text)
          setMemberDraft(values)
          setMemberOriginal(values)
        }
        setRevision((value) => value + 1)
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [currentSchema, steps, loadVersion, offline, resetEditingState])

  const reload = useCallback((): void => {
    setLoadVersion((value) => value + 1)
  }, [])

  const confirmLeave = useCallback(async (): Promise<boolean> => {
    if (!hasPendingChanges) return true
    return confirm({
      title: '放弃未保存的修改？',
      message: '当前节点有尚未保存的修改，离开后这些修改会丢失。',
      confirmLabel: '放弃并离开',
      danger: true
    })
  }, [confirm, hasPendingChanges])

  const confirmReload = useCallback(async (): Promise<void> => {
    if (hasPendingChanges) {
      const ok = await confirm({
        title: '重新加载当前节点？',
        message: '重新加载会丢弃当前节点尚未保存的修改。',
        confirmLabel: '放弃并重新加载',
        danger: true
      })
      if (!ok) return
    }
    reload()
  }, [confirm, hasPendingChanges, reload])

  const applyRelativeNavigation = useCallback((relativeKeys: string[]): void => {
    setSteps((previous) => [...previous, ...relativeKeys.map((key) => ({ key }))])
    setSearchQuery('')
  }, [])

  const goToSteps = useCallback(
    async (nextSteps: PathStep[]): Promise<void> => {
      if (stepsAreEqual(nextSteps, steps)) return
      if (!(await confirmLeave())) return
      setSearchQuery('')
      setSteps(nextSteps)
    },
    [confirmLeave, steps]
  )

  const navigateRelative = useCallback(
    async (relativeKeys: string[]): Promise<void> => {
      if (relativeKeys.length === 0) return
      if (!(await confirmLeave())) return
      applyRelativeNavigation(relativeKeys)
    },
    [applyRelativeNavigation, confirmLeave]
  )

  const goUp = useCallback(async (): Promise<void> => {
    if (steps.length <= 1) return
    if (!(await confirmLeave())) return
    setSearchQuery('')
    setSteps((previous) => (previous.length <= 1 ? previous : previous.slice(0, -1)))
  }, [confirmLeave, steps.length])

  const openEntry = useCallback(
    async (name: string | undefined): Promise<void> => {
      if (!(await confirmLeave())) return
      const entryStep: PathStep = name !== undefined ? { key: 'entry', name } : { key: 'entry' }
      setSteps((previous) => [...previous, entryStep])
      setSearchQuery('')
    },
    [confirmLeave]
  )

  const handleContext = useCallback(
    async (context: SchemaContext): Promise<void> => {
      if (stepsAreEqual(context.steps, steps)) return
      if (!(await confirmLeave())) return
      setSteps(context.steps)
      setSearchQuery('')
    },
    [confirmLeave, steps]
  )

  const handleSearchResult = useCallback(
    async (entry: SchemaIndexEntry): Promise<void> => {
      const target = searchTargetSteps(entry)
      if (target.length === 0) {
        notify('该字段位于数组条目内部，请先在右侧选择或新增条目。', 'info')
        return
      }
      if (!(await confirmLeave())) return
      applyRelativeNavigation(target)
      if (entry.blockedAt >= 0 && target.length < entry.steps.length) {
        notify('该字段位于数组条目内部，已跳到所在数组，请选择或新增条目后继续。', 'info')
      }
    },
    [applyRelativeNavigation, confirmLeave, notify]
  )

  const handleSearchChild = useCallback(
    (child: NavChild): void => {
      void navigateRelative([child.key])
    },
    [navigateRelative]
  )

  const draft = draftRef.current

  const leafValue = useCallback(
    (path: string[]): string => {
      const key = pathId(path)
      const edit = leafEdits[key]
      if (edit) return edit.value ?? ''
      const element = draft ? findElementAtPath(draft, path) : null
      return element?.text ?? ''
    },
    [draft, leafEdits]
  )

  const leafVisible = useCallback(
    (path: string[], required: boolean): boolean => {
      if (required) return true
      if (expanded[pathId(path)]) return true
      if (draft && findElementAtPath(draft, path)) return true
      const edit = leafEdits[pathId(path)]
      return Boolean(edit && edit.value !== null)
    },
    [draft, expanded, leafEdits]
  )

  const setLeafValue = useCallback(
    (path: string[], key: string, value: string, sensitive: boolean): void => {
      const tree = draftRef.current
      const id = pathId(path)
      if (sensitive) {
        setLeafEdits((previous) => {
          const next = { ...previous }
          if (value === '') delete next[id]
          else next[id] = { path, value }
          return next
        })
      } else {
        if (tree) {
          if (value === '') {
            const element = findElementAtPath(tree, path)
            if (element) element.text = ''
          } else {
            setElementTextAtPath(tree, path, value)
          }
        }
        setLeafEdits((previous) => {
          const next = { ...previous }
          if (value === '') next[id] = { path, value: null }
          else next[id] = { path, value }
          return next
        })
      }
      setRevision((valueNow) => valueNow + 1)
    },
    []
  )

  const addOptionalField = useCallback((path: string[]): void => {
    const id = pathId(path)
    setExpanded((previous) => ({ ...previous, [id]: true }))
    setRevision((value) => value + 1)
  }, [])

  const removeOptionalField = useCallback((path: string[]): void => {
    const tree = draftRef.current
    if (tree) removeElementsAtPath(tree, path)
    const id = pathId(path)
    setExpanded((previous) => {
      const next = { ...previous }
      delete next[id]
      return next
    })
    setLeafEdits((previous) => ({ ...previous, [id]: { path, value: null } }))
    setRevision((value) => value + 1)
  }, [])

  const changeChoice = useCallback(
    (parentPath: string[], branches: string[], selected: string | null): void => {
      const tree = draftRef.current
      if (!tree) return
      applyChoiceSelection(tree, parentPath, branches, selected)
      const id = pathId(parentPath)
      setChoiceEdits((previous) => ({
        ...previous,
        [id]: { path: parentPath, branches, selected }
      }))
      const branchSet = new Set(branches)
      setLeafEdits((previous) => pruneEditMap(previous, parentPath, branchSet, selected))
      setChoiceEdits((previous) =>
        pruneEditMap(previous, parentPath, branchSet, selected)
      )
      setExpanded((previous) => pruneExpanded(previous, parentPath, branchSet, selected))
      setRevision((value) => value + 1)
    },
    []
  )

  const handleSaveObject = useCallback(async (): Promise<void> => {
    if (!currentSchema || busy || offline) return
    const leafCount = Object.keys(leafEdits).length
    const choiceCount = Object.keys(choiceEdits).length
    if (leafCount + choiceCount === 0) {
      notify('没有需要保存的修改。', 'info')
      return
    }
    const ok = await confirm({
      title: '保存到候选配置',
      message: '确定保存当前配置对象的修改吗？',
      details: [
        '保存前会重新读取当前节点，再合并本次表单修改。',
        '未显示字段、未知字段以及未编辑的敏感字段会保留。',
        '仅写入候选配置，不会自动提交。'
      ],
      confirmLabel: '保存',
      danger: false
    })
    if (!ok) return
    setBusy(true)
    setSaveError(null)
    try {
      const fresh = await fetchSchemaTreeForSave(steps)
      const orderedChoices = Object.values(choiceEdits).sort((a, b) => a.path.length - b.path.length)
      for (const choice of orderedChoices) {
        applyChoiceSelection(fresh, choice.path, choice.branches, choice.selected)
      }
      for (const edit of Object.values(leafEdits)) {
        if (edit.value === null) removeElementsAtPath(fresh, edit.path)
        else setElementTextAtPath(fresh, edit.path, edit.value)
      }
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: currentXPath,
          element: serializeElement(fresh)
        })
      )
      notify('已写入候选配置（尚未提交）。', 'success')
      onSaved?.()
      reload()
    } catch (saveFailure) {
      const message = messageOf(saveFailure)
      setSaveError(message)
      notify(`保存失败：${message}`, 'error')
    } finally {
      setBusy(false)
    }
  }, [busy, choiceEdits, confirm, currentSchema, currentXPath, leafEdits, notify, offline, onSaved, reload, steps])

  const handleSaveLeaf = useCallback(async (): Promise<void> => {
    if (!currentSchema || busy || offline) return
    const sensitive = isSensitiveLeaf(steps[steps.length - 1]?.key ?? '', attrOf(currentSchema))
    const changed = sensitive ? leafInput !== '' : leafInput !== leafOriginal
    if (!changed) {
      notify('没有需要保存的修改。', 'info')
      return
    }
    const ok = await confirm({
      title: '保存字段',
      message: '确定保存当前字段的修改吗？',
      details: [
        '先重新读取该叶节点，再用完整元素替换它。',
        '仅写入候选配置，不会自动提交。',
        sensitive ? '敏感值不会回显；本次仅写入新输入的值。' : ''
      ].filter(Boolean),
      confirmLabel: '保存',
      danger: false
    })
    if (!ok) return
    setBusy(true)
    setSaveError(null)
    try {
      const fresh = await fetchSchemaTreeForSave(steps)
      fresh.text = leafInput
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: currentXPath,
          element: serializeElement(fresh)
        })
      )
      notify('已写入候选配置（尚未提交）。', 'success')
      onSaved?.()
      reload()
    } catch (saveFailure) {
      const message = messageOf(saveFailure)
      setSaveError(message)
      notify(`保存失败：${message}`, 'error')
    } finally {
      setBusy(false)
    }
  }, [busy, confirm, currentSchema, currentXPath, leafInput, leafOriginal, notify, offline, onSaved, reload, steps])

  const handleSaveMembers = useCallback(async (): Promise<void> => {
    if (!currentSchema || busy || offline) return
    if (JSON.stringify(memberDraft) === JSON.stringify(memberOriginal)) {
      notify('没有需要保存的修改。', 'info')
      return
    }
    const ok = await confirm({
      title: '保存成员列表',
      message: `将替换数组节点中的成员列表：\n${currentXPath}`,
      details: [
        '会保留数组中成员以外的未知子节点。',
        '仅写入候选配置，不会自动提交。'
      ],
      confirmLabel: '保存',
      danger: false
    })
    if (!ok) return
    setBusy(true)
    setSaveError(null)
    try {
      const fresh = await fetchSchemaTreeForSave(steps)
      const others = fresh.children.filter((child) => child.tag !== 'member')
      const members = memberDraft
        .filter((value) => value !== '')
        .map((value) => ({ ...emptyElement('member'), text: value }))
      fresh.children = [...others, ...members]
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: currentXPath,
          element: serializeElement(fresh)
        })
      )
      notify('已写入候选配置（尚未提交）。', 'success')
      onSaved?.()
      reload()
    } catch (saveFailure) {
      const message = messageOf(saveFailure)
      setSaveError(message)
      notify(`保存失败：${message}`, 'error')
    } finally {
      setBusy(false)
    }
  }, [busy, confirm, currentSchema, currentXPath, memberDraft, memberOriginal, notify, offline, onSaved, reload, steps])

  const handleAddEntry = useCallback(async (): Promise<void> => {
    if (!currentSchema || busy || offline) return
    const entrySchema = getArrayEntrySchema(currentSchema)
    if (!entrySchema) return
    const named = entrySupportsName(entrySchema)
    const name = newEntryName.trim()
    if (named && name === '') {
      notify('请输入新条目的名称。', 'error')
      return
    }
    const existing = (draftRef.current?.children ?? []).filter((child) => child.tag === 'entry')
    if (named && existing.some((child) => child.attributes.name === name)) {
      notify(`条目“${name}”已存在。`, 'error')
      return
    }
    if (!named && existing.length > 0) {
      notify('该数组只支持一个未命名条目，请直接编辑现有条目。', 'info')
      return
    }
    const ok = await confirm({
      title: '新增条目',
      message: named ? `确定新增“${name}”吗？` : '确定新增一个条目吗？',
      details: ['新条目将写入候选配置，提交后生效。'],
      confirmLabel: '新增',
      danger: false
    })
    if (!ok) return
    setBusy(true)
    setSaveError(null)
    try {
      const element = emptyElement('entry', named ? { name } : {})
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: currentXPath,
          element: serializeElement(element)
        })
      )
      notify(named ? `已新增条目“${name}”（尚未提交）。` : '已新增条目（尚未提交）。', 'success')
      reload()
    } catch (addFailure) {
      const message = messageOf(addFailure)
      setSaveError(message)
      notify(`新增失败：${message}`, 'error')
    } finally {
      setBusy(false)
    }
  }, [busy, confirm, currentSchema, currentXPath, newEntryName, notify, offline, reload])

  const handleCopyEntry = useCallback(
    async (entryXml: XmlElement, named: boolean): Promise<void> => {
      if (busy || offline || !named || !currentSchema) return
      const entrySchema = getArrayEntrySchema(currentSchema)
      if (!entrySchema) return
      const sourceName = entryXml.attributes.name ?? ''
      if (!sourceName) return
      const entries = (draftRef.current?.children ?? []).filter((child) => child.tag === 'entry')
      const maxLen = Number(attrString(entryNameAttr(entrySchema), 'maxlen')) || 63
      const copyName = uniqueCopyName(
        sourceName,
        entries.map((entry) => entry.attributes.name ?? '').filter(Boolean),
        maxLen
      )
      setBusy(true)
      setSaveError(null)
      try {
        const copy = cloneElement(entryXml)
        copy.attributes.name = copyName
        await unwrap(
          window.pa.executeRawApi({
            action: 'set',
            xpath: currentXPath,
            element: serializeElement(copy)
          })
        )
        notify(`已复制“${sourceName}”为“${copyName}”（尚未提交）。`, 'success')
        reload()
      } catch (copyError) {
        const message = messageOf(copyError)
        setSaveError(message)
        notify(`复制失败：${message}`, 'error')
      } finally {
        setBusy(false)
      }
    },
    [busy, currentSchema, currentXPath, notify, offline, reload]
  )

  const handleToggleEntryDisabled = useCallback(
    async (entryXml: XmlElement): Promise<void> => {
      if (busy || offline || !currentSchema) return
      const entrySchema = getArrayEntrySchema(currentSchema)
      if (!entrySchema || !disabledLeafForEntry(entrySchema)) return
      const name = entryXml.attributes.name
      const label = name ? name : '未命名条目'
      const nextDisabled = !isEntryDisabled(entryXml)
      const updated = cloneElement(entryXml)
      updated.children = updated.children.filter((child) => child.tag !== 'disabled')
      if (nextDisabled) {
        const disabledNode = emptyElement('disabled')
        disabledNode.text = 'yes'
        updated.children.push(disabledNode)
      }
      const entryXPath = buildXPath([...steps, name ? { key: 'entry', name } : { key: 'entry' }])
      setBusy(true)
      setSaveError(null)
      try {
        await unwrap(
          window.pa.executeRawApi({
            action: 'edit',
            xpath: entryXPath,
            element: serializeElement(updated)
          })
        )
        notify(nextDisabled ? `已禁用“${label}”（尚未提交）。` : `已启用“${label}”（尚未提交）。`, 'success')
        reload()
      } catch (toggleFailure) {
        const message = messageOf(toggleFailure)
        setSaveError(message)
        notify(`切换条目状态失败：${message}`, 'error')
      } finally {
        setBusy(false)
      }
    },
    [busy, currentSchema, notify, offline, reload, steps]
  )

  const handleDeleteEntry = useCallback(
    async (entryXml: XmlElement, index: number, named: boolean): Promise<void> => {
      if (busy || offline) return
      const name = entryXml.attributes.name
      const label = named && name ? name : `条目 ${index + 1}`
      const entryXPath = buildXPath([
        ...steps,
        named && name ? { key: 'entry', name } : { key: 'entry' }
      ])
      const ok = await confirm({
        title: '删除条目',
        message: `确定删除“${label}”吗？`,
        details: ['删除会立即写入防火墙候选配置，提交后生效。'],
        confirmLabel: '删除',
        danger: true
      })
      if (!ok) return
      setBusy(true)
      setSaveError(null)
      try {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath }))
        notify(`已删除“${label}”（尚未提交）。`, 'success')
        reload()
      } catch (deleteFailure) {
        const message = messageOf(deleteFailure)
        setSaveError(message)
        notify(`删除失败：${message}`, 'error')
      } finally {
        setBusy(false)
      }
    },
    [busy, confirm, notify, offline, reload, steps]
  )

  const renderLeafEditor = (
    node: SchemaNode,
    key: string,
    path: string[],
    value: string,
    handleChange: (value: string) => void
  ): JSX.Element => {
    const attr = attrOf(node)
    const type = attrString(attr, 'type') ?? ''
    const sensitive = isSensitiveLeaf(key, attr)
    const id = safeDomId(path)
    const defaultHint = attr.default !== undefined ? `默认：${attr.default}` : undefined
    const maxLength = attr.maxlen !== undefined ? Number(attr.maxlen) : undefined

    if (sensitive) {
      return (
        <TextInput
          id={id}
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          value={value}
          placeholder="敏感值已隐藏，留空保持不变"
          onChange={(event) => handleChange(event.target.value)}
        />
      )
    }

    if (type === 'bool') {
      if (checkboxBooleans) {
        const checked = value === 'yes' || (value === '' && attr.default === 'yes')
        return (
          <Checkbox
            className="schema-bool-checkbox"
            checked={checked}
            aria-label={localizedFieldLabel(node, key)}
            onChange={(event) => handleChange(event.target.checked ? 'yes' : 'no')}
          />
        )
      }
      const known = value === 'yes' || value === 'no' || value === ''
      return (
        <SelectInput id={id} value={value} onChange={(event) => handleChange(event.target.value)}>
          <option value="">未设置</option>
          <option value="yes">是</option>
          <option value="no">否</option>
          {!known ? <option value={value}>{value}</option> : null}
        </SelectInput>
      )
    }

    if (type === 'enum') {
      const options = enumOptions(attr)
      const hasCurrent = value === '' || options.some((option) => option.value === value)
      return (
        <SelectInput id={id} value={value} onChange={(event) => handleChange(event.target.value)}>
          <option value="">未设置</option>
          {options.map((option) => (
            <option key={option.value} value={option.value} title={option.help}>
              {optionLabel(option)}
            </option>
          ))}
          {!hasCurrent ? <option value={value}>{value}</option> : null}
        </SelectInput>
      )
    }

    if (type === 'rangedint' || type === 'float') {
      return (
        <TextInput
          id={id}
          type="number"
          inputMode={type === 'rangedint' ? 'numeric' : 'decimal'}
          step={type === 'float' ? 'any' : 1}
          min={attr.min}
          max={attr.max}
          value={value}
          placeholder={defaultHint}
          onChange={(event) => handleChange(event.target.value)}
        />
      )
    }

    return (
      <TextInput
        id={id}
        type="text"
        spellCheck={false}
        autoComplete="off"
        value={value}
        placeholder={defaultHint}
        maxLength={maxLength !== undefined && Number.isFinite(maxLength) && maxLength > 0 ? maxLength : undefined}
        onChange={(event) => handleChange(event.target.value)}
      />
    )
  }

  const renderLeafRow = (
    node: SchemaNode,
    key: string,
    path: string[],
    depth: number
  ): JSX.Element => {
    const attr = attrOf(node)
    const label = localizedFieldLabel(node, key)
    const help = localizedFieldHelpText(node)
    const required = isRequiredNode(node)
    const sensitive = isSensitiveLeaf(key, attr)
    const hint = [help, constraintHintText(attr)].filter(Boolean).join(' · ') || undefined
    const id = safeDomId(path)
    const checkboxLeaf = checkboxBooleans && attrString(attr, 'type') === 'bool'
    const inlineLeaf = inlineRootLabels && !checkboxLeaf
    const value = leafValue(path)
    return (
      <Field
        key={pathId(path)}
        className={`schema-field ${checkboxLeaf ? 'schema-bool-field ' : ''}${inlineLeaf ? 'schema-inline-field ' : ''}schema-depth-${Math.min(depth, 3)}`}
        label={label}
        hint={hint}
        required={required}
        htmlFor={id}
      >
        <div className="schema-control-row">
          <div className="schema-control-input">
            {renderLeafEditor(node, key, path, value, (next) =>
              setLeafValue(path, key, next, sensitive)
            )}
          </div>
          {!required && !sensitive ? (
            <IconButton
              label={`移除字段 ${key}`}
              tone="danger"
              className="schema-remove-field"
              onClick={() => removeOptionalField(path)}
            >
              <Trash2 size={14} />
            </IconButton>
          ) : null}
        </div>
        {sensitive ? (
          <div className="schema-field-meta">
            <span className="schema-lock">
              <Lock size={11} /> 敏感值不回显
            </span>
          </div>
        ) : null}
      </Field>
    )
  }

  const renderGroup = (
    node: SchemaNode,
    key: string,
    path: string[],
    depth: number
  ): JSX.Element => {
    const attr = attrOf(node)
    const label = localizedFieldLabel(node, key)
    const help = localizedFieldHelpText(node)
    const required = isRequiredNode(node)
    const present = Boolean(draft && findElementAtPath(draft, path))
    return (
      <section
        key={pathId(path)}
        className={`schema-group schema-depth-${Math.min(depth, 3)} ${present ? '' : 'is-absent'}`}
        aria-label={label}
      >
        <header className="schema-group-head">
          <div className="schema-group-title-wrap">
            <span className="schema-group-title">{label}</span>
            {required ? <Badge tone="red">必填</Badge> : null}
          </div>
          {help ? <p className="schema-group-help">{help}</p> : null}
        </header>
        <div className="schema-group-body">{renderContainerContents(node, path, depth + 1)}</div>
      </section>
    )
  }

  const renderChoice = (choiceNode: SchemaNode, parentPath: string[], depth: number): JSX.Element => {
    const attr = attrOf(choiceNode)
    const branches = getChoiceBranches(choiceNode)
    const rawLabel = localizedFieldLabel(choiceNode, 'choice')
    const label = rawLabel === 'choice' ? attrString(attr, 'name') ?? '选择分支' : rawLabel
    const help = localizedFieldHelpText(choiceNode)
    const required = isRequiredNode(choiceNode)
    const parentXml = draft ? findElementAtPath(draft, parentPath) : null
    const selected = branches.find((branch) =>
      parentXml?.children.some((child) => child.tag === branch.key)
    )
    const selectedKey = selected?.key ?? ''
    const defaultLabel = attr.default !== undefined ? `未设置（默认 ${attr.default}）` : '未设置'
    return (
      <section
        key={`choice-${pathId(parentPath)}`}
        className={`schema-choice schema-depth-${Math.min(depth, 3)}`}
        aria-label={label}
      >
        <Field
          label={label}
          hint={[help, '切换分支会在保存时移除其它分支。'].filter(Boolean).join(' · ')}
          required={required}
        >
          <SelectInput
            aria-label={label}
            value={selectedKey}
            onChange={(event) =>
              changeChoice(
                parentPath,
                branches.map((branch) => branch.key),
                event.target.value === '' ? null : event.target.value
              )
            }
          >
            <option value="">{defaultLabel}</option>
            {branches.map((branch) => (
              <option key={branch.key} value={branch.key}>
                {localizedFieldLabel(branch.node, branch.key)}
              </option>
            ))}
          </SelectInput>
        </Field>
        {selected ? (
          <div className="schema-branch-body">
            {isLeafSchema(selected.node) ? (
              renderLeafRow(selected.node, selected.key, [...parentPath, selected.key], depth + 1)
            ) : isArraySchema(selected.node) ? (
              renderCard(selected.node, selected.key, [...parentPath, selected.key], 'array', depth + 1)
            ) : (
              renderGroup(selected.node, selected.key, [...parentPath, selected.key], depth + 1)
            )}
          </div>
        ) : (
          <p className="schema-choice-empty">
            尚未设置分支。选择一个分支并保存后，会在当前节点下创建对应的 XML 元素。
          </p>
        )}
      </section>
    )
  }

  const renderUnionContents = (
    unionNode: SchemaNode,
    parentPath: string[],
    depth: number
  ): JSX.Element => {
    const branches = getChoiceBranches(unionNode)
    const parentXml = draft ? findElementAtPath(draft, parentPath) : null
    const selected = branches.find((branch) =>
      parentXml?.children.some((child) => child.tag === branch.key)
    )
    const selectedKey = selected?.key ?? ''
    const attr = attrOf(unionNode)
    const defaultLabel = attr.default !== undefined ? `未设置（默认 ${attr.default}）` : '未设置'
    if (branches.length === 0) {
      return <p className="schema-empty">此联合节点没有可用的分支。</p>
    }
    return (
      <section className="schema-choice schema-union" aria-label="选择分支">
        <Field
          label="选择分支"
          hint="同一时间只保留一个分支；切换会在保存时移除其它分支。"
          required={isRequiredNode(unionNode)}
        >
          <SelectInput
            aria-label="选择分支"
            value={selectedKey}
            onChange={(event) =>
              changeChoice(
                parentPath,
                branches.map((branch) => branch.key),
                event.target.value === '' ? null : event.target.value
              )
            }
          >
            <option value="">{defaultLabel}</option>
            {branches.map((branch) => (
              <option key={branch.key} value={branch.key}>
                {localizedFieldLabel(branch.node, branch.key)}
              </option>
            ))}
          </SelectInput>
        </Field>
        {selected ? (
          <div className="schema-branch-body">
            {isLeafSchema(selected.node) ? (
              renderLeafRow(selected.node, selected.key, [...parentPath, selected.key], depth + 1)
            ) : isArraySchema(selected.node) ? (
              renderCard(selected.node, selected.key, [...parentPath, selected.key], 'array', depth + 1)
            ) : (
              renderGroup(selected.node, selected.key, [...parentPath, selected.key], depth + 1)
            )}
          </div>
        ) : (
          <p className="schema-choice-empty">
            尚未设置分支。选择一个分支并保存后，会在当前节点下创建对应的 XML 元素。
          </p>
        )}
      </section>
    )
  }

  const renderCard = (
    node: SchemaNode,
    key: string,
    path: string[],
    kind: 'sequence' | 'array',
    depth = 0
  ): JSX.Element => {
    const attr = attrOf(node)
    const label = localizedFieldLabel(node, key)
    const help = localizedFieldHelpText(node)
    const required = isRequiredNode(node)
    const element = draft ? findElementAtPath(draft, path) : null
    const present = Boolean(element)
    let detail = ''
    if (kind === 'array') {
      const arrayType = arrayKind(node)
      const count = element
        ? element.children.filter((child) => child.tag === (arrayType === 'entry' ? 'entry' : 'member')).length
        : 0
      detail = arrayType === 'entry' ? `${count} 个条目` : arrayType === 'member' ? `${count} 个成员` : '无可编辑子结构'
    } else if (element) {
      detail = `${element.children.length} 个子节点`
    }
    return (
      <button
        key={pathId(path)}
        type="button"
        className={`schema-card schema-depth-${Math.min(depth, 3)} ${present ? '' : 'is-absent'}`}
        onClick={() => void navigateRelative(path)}
        aria-label={`进入 ${label}`}
      >
        <span className="schema-card-icon">
          {kind === 'array' ? <Layers size={18} /> : <Folder size={18} />}
        </span>
        <span className="schema-card-copy">
          <span className="schema-card-title-row">
            <span className="schema-card-title">{label}</span>
            {required ? <Badge tone="red">必填</Badge> : null}
            {detail && present ? <span className="schema-card-detail">{detail}</span> : null}
          </span>
          {help ? <span className="schema-card-help">{help}</span> : null}
        </span>
        <ChevronRight size={16} className="schema-card-chevron" />
      </button>
    )
  }

  const renderAddFields = (containerPath: string[], hiddenLeaves: HiddenLeaf[]): JSX.Element | null => {
    if (hiddenLeaves.length === 0) return null
    return (
      <details className="schema-add" key={`add-${pathId(containerPath)}`}>
        <summary>
          <Plus size={13} /> 显示更多设置 <span>{hiddenLeaves.length}</span>
        </summary>
        <div className="schema-add-menu">
          {hiddenLeaves.map((item) => (
            <button
              key={pathId(item.path)}
              type="button"
              className="schema-add-item"
              onClick={() => addOptionalField(item.path)}
            >
              <span>{localizedFieldLabel(item.node, item.key)}</span>
            </button>
          ))}
        </div>
      </details>
    )
  }

  const renderContainerContents = (
    containerNode: SchemaNode,
    relPath: string[],
    depth: number
  ): JSX.Element => {
    if (isUnionSchema(containerNode)) {
      return renderUnionContents(containerNode, relPath, depth)
    }
    const nodes: JSX.Element[] = []
    const hiddenLeaves: HiddenLeaf[] = []
    for (const { key, node } of schemaChildNodes(containerNode)) {
      if (containerNode === currentSchema && excludeRootChildren?.includes(key)) continue
      if (containerNode === currentSchema && includeRootChildren && !includeRootChildren.includes(key)) continue
      if (isAttributeField(key)) continue
      if (containerNode === currentSchema && key === 'disabled' && isLeafSchema(node) && attrString(attrOf(node), 'type') === 'bool') {
        continue
      }
      const childPath = [...relPath, key]
      const type = nodeTypeOf(node)
      if (key === 'choice' || isChoiceSchema(node)) {
        if (isChoiceSchema(node)) nodes.push(renderChoice(node, relPath, depth))
        continue
      }
      if (type === 'attr-req') continue
      if (isLeafSchema(node)) {
        const required = isRequiredNode(node)
        if (required || (containerNode === currentSchema && showRootLeaves) || leafVisible(childPath, required)) {
          nodes.push(renderLeafRow(node, key, childPath, depth))
        } else {
          hiddenLeaves.push({ key, path: childPath, node })
        }
        continue
      }
      if (type === 'union') {
        nodes.push(renderGroup(node, key, childPath, depth))
        continue
      }
      if (type === 'sequence') {
        nodes.push(renderCard(node, key, childPath, 'sequence', depth))
        continue
      }
      if (type === 'array') {
        nodes.push(renderCard(node, key, childPath, 'array', depth))
      }
    }
    const addControl = renderAddFields(relPath, hiddenLeaves)
    if (addControl) nodes.push(addControl)
    if (nodes.length === 0) {
      return <p className="schema-empty">此对象没有可显示的字段。</p>
    }
    return <div className="schema-fields">{nodes}</div>
  }

  const renderArrayForm = (arrayNode: SchemaNode): JSX.Element => {
    const kind = arrayKind(arrayNode)
    if (kind === 'none') {
      return <Notice tone="warning">该数组节点没有可用的 entry 或 member 子结构。</Notice>
    }
    if (kind === 'member') {
      const memberSchema = getArrayMemberSchema(arrayNode)
      const dirty = JSON.stringify(memberDraft) !== JSON.stringify(memberOriginal)
      return (
        <div className="schema-array-form">
          <div className="schema-inline-note">
            <Layers size={14} /> 列表成员：可添加、修改或删除成员后保存。
          </div>
          <div className="schema-member-list">
            {memberDraft.map((value, index) => (
              <div className="schema-member-row" key={`member-${index}`}>
                <Field label={`成员 ${index + 1}`} className="schema-member-field">
                  <TextInput
                    value={value}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={localizedFieldLabel(memberSchema, 'member')}
                    onChange={(event) =>
                      setMemberDraft((previous) =>
                        previous.map((item, itemIndex) =>
                          itemIndex === index ? event.target.value : item
                        )
                      )
                    }
                  />
                </Field>
                <IconButton
                  label={`移除成员 ${index + 1}`}
                  tone="danger"
                  onClick={() =>
                    setMemberDraft((previous) => previous.filter((_, itemIndex) => itemIndex !== index))
                  }
                  disabled={busy}
                >
                  <Trash2 size={14} />
                </IconButton>
              </div>
            ))}
            {memberDraft.length === 0 ? <p className="schema-empty">还没有成员。</p> : null}
          </div>
          <div className="schema-inline-actions">
            <Button
              variant="secondary"
              size="sm"
              icon={<Plus size={14} />}
              onClick={() => setMemberDraft((previous) => [...previous, ''])}
              disabled={busy}
            >
              添加成员
            </Button>
          </div>
          <div className="schema-form-footer">
            <div className="schema-form-status">
              {dirty ? <Badge tone="amber">成员列表有修改</Badge> : <span className="schema-muted">没有未保存的修改。</span>}
              {saveError ? <Notice tone="danger">{saveError}</Notice> : null}
            </div>
            <div className="schema-form-actions">
              <Button
                variant="secondary"
                icon={<RotateCcw size={14} />}
                onClick={() => void confirmReload()}
                disabled={loading || busy}
              >
                重新加载
              </Button>
              <Button
                variant="primary"
                icon={<Save size={14} />}
                onClick={() => void handleSaveMembers()}
                loading={busy}
                disabled={!dirty || offline}
              >
                保存列表
              </Button>
            </div>
          </div>
        </div>
      )
    }

    const entrySchema = getArrayEntrySchema(arrayNode)
    const named = entrySchema ? entrySupportsName(entrySchema) : false
    const supportsDisable = Boolean(disabledLeafForEntry(entrySchema))
    const entries = draft ? draft.children.filter((child) => child.tag === 'entry') : []
    const visibleEntries = entries.slice(0, entryLimit)
    return (
      <div className="schema-array-form">
        <div className="schema-inline-note">
          <Layers size={14} /> 数组条目：新增/删除会直接写入候选配置；请在提交前确认。
        </div>
        {entrySchema ? (
          <div className="schema-add-entry">
            <Field
              label={named ? '名称' : '新增条目'}
              hint={named ? '输入名称后创建；新条目将写入候选配置。' : '当前列表只支持一个条目。'}
              className="schema-add-entry-field"
            >
              <div className="schema-add-entry-row">
                {named ? (
                  <TextInput
                    value={newEntryName}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="输入条目名称"
                    onChange={(event) => setNewEntryName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        void handleAddEntry()
                      }
                    }}
                  />
                ) : (
                  <span className="schema-muted">未命名条目</span>
                )}
                <Button
                  variant="secondary"
                  icon={<Plus size={14} />}
                  onClick={() => void handleAddEntry()}
                  loading={busy}
                  disabled={offline || (named ? newEntryName.trim() === '' : entries.length > 0)}
                >
                  新增条目
                </Button>
              </div>
            </Field>
          </div>
        ) : null}
        <div className="schema-entry-section-head">
          <span>条目列表</span>
          <Badge tone="neutral">{entries.length} 个</Badge>
          {entries.length > visibleEntries.length ? (
            <span className="schema-muted">
              显示前 {visibleEntries.length} 个，共 {entries.length} 个
            </span>
          ) : null}
        </div>
        {entries.length === 0 ? (
          <p className="schema-empty">数组中还没有条目。可以在上方输入名称并新增。</p>
        ) : (
          <div className="schema-entry-list">
            {visibleEntries.map((entryXml, index) => {
              const name = entryXml.attributes.name
              const label = named && name ? name : named ? '未命名条目' : `条目 ${index + 1}`
              const summary = summarizeEntry(entrySchema, entryXml, 3, true)
              const disabled = supportsDisable && isEntryDisabled(entryXml)
              return (
                <div className="schema-entry-row" key={`entry-${name ?? index}-${index}`}>
                  <button
                    type="button"
                    className="schema-entry-main"
                    onClick={() => void openEntry(named && name ? name : undefined)}
                    aria-label={`编辑条目 ${label}`}
                  >
                    <span className="schema-entry-name">{label}{disabled ? <Badge tone="amber">已禁用</Badge> : null}</span>
                    <span className="schema-entry-summary">
                      {summary.length > 0 ? (
                        summary.map((item) => (
                          <span className="schema-entry-kv" key={`${item.label}-${item.value}`}>
                            <span>{item.label}</span>
                            <code>{item.value}</code>
                          </span>
                        ))
                      ) : (
                        <span className="schema-muted">没有可摘要的字段</span>
                      )}
                    </span>
                    <ChevronRight size={16} className="schema-card-chevron" />
                  </button>
                  {supportsDisable ? (
                    <IconButton
                      label={disabled ? `启用条目 ${label}` : `禁用条目 ${label}`}
                      onClick={() => void handleToggleEntryDisabled(entryXml)}
                      disabled={busy || offline}
                    >
                      {disabled ? <Power size={14} /> : <PowerOff size={14} />}
                    </IconButton>
                  ) : null}
                  {named && name ? (
                    <IconButton
                      label={`复制条目 ${label}`}
                      onClick={() => void handleCopyEntry(entryXml, named)}
                      disabled={busy || offline}
                    >
                      <Copy size={14} />
                    </IconButton>
                  ) : null}
                  <IconButton
                    label={`删除条目 ${label}`}
                    tone="danger"
                    onClick={() => void handleDeleteEntry(entryXml, index, named)}
                    disabled={busy || offline}
                  >
                    <Trash2 size={14} />
                  </IconButton>
                </div>
              )
            })}
          </div>
        )}
        {entries.length > visibleEntries.length ? (
          <div className="schema-inline-actions">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEntryLimit((value) => value + 100)}
            >
              再显示 100 个
            </Button>
          </div>
        ) : null}
        {saveError ? <Notice tone="danger">{saveError}</Notice> : null}
      </div>
    )
  }

  const renderLeafForm = (leafNode: SchemaNode): JSX.Element => {
    const key = steps[steps.length - 1]?.key ?? 'leaf'
    const attr = attrOf(leafNode)
    const sensitive = isSensitiveLeaf(key, attr)
    const label = localizedFieldLabel(leafNode, key)
    const help = localizedFieldHelpText(leafNode)
    const hint = [help, constraintHintText(attr)].filter(Boolean).join(' · ') || undefined
    const required = isRequiredNode(leafNode)
    const changed = sensitive ? leafInput !== '' : leafInput !== leafOriginal
    return (
      <div className="schema-leaf-form">
        <div className="schema-sensitive-note">
          <Lock size={12} /> 敏感字段不回显原值；输入新值后保存，留空保持不变。
        </div>
        <Field label={label} hint={hint} required={required} htmlFor={safeDomId([key])}>
          <div className="schema-control-row">
            <div className="schema-control-input">
              {renderLeafEditor(leafNode, key, [key], leafInput, setLeafInput)}
            </div>
          </div>
          {sensitive ? (
            <div className="schema-field-meta">
              <span className="schema-lock">
                <Lock size={11} /> 敏感值不回显
              </span>
            </div>
          ) : null}
        </Field>
        <div className="schema-form-footer">
          <div className="schema-form-status">
            {changed ? <Badge tone="amber">字段有修改</Badge> : <span className="schema-muted">没有未保存的修改。</span>}
            {saveError ? <Notice tone="danger">{saveError}</Notice> : null}
          </div>
          <div className="schema-form-actions">
            <Button
              variant="secondary"
              icon={<RotateCcw size={14} />}
              onClick={() => void confirmReload()}
              disabled={loading || busy}
            >
              重新加载
            </Button>
            <Button
              variant="primary"
              icon={<Save size={14} />}
              onClick={() => void handleSaveLeaf()}
              loading={busy}
              disabled={!changed || offline}
            >
              保存字段
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const renderMain = (): JSX.Element => {
    if (schemaLoading) {
      return (
        <div className="schema-panel schema-state">
          <Spinner size={18} /> 正在加载本地配置 schema…
        </div>
      )
    }
    if (schemaError) {
      return (
        <div className="schema-panel">
          <Notice tone="danger">
            无法加载本地 schema 文件 <code>panos-schema.json</code>：{schemaError}
          </Notice>
          <p className="schema-muted">
            请确认 panos-schema.json 已随应用打包。
          </p>
          <div className="schema-inline-actions">
            <Button variant="secondary" icon={<RefreshCw size={14} />} onClick={() => void loadSchema()}>
              重试加载
            </Button>
          </div>
        </div>
      )
    }
    if (!schema || !currentSchema) {
      return (
        <div className="schema-panel">
          <Notice tone="warning">当前路径未在配置 schema 中找到。</Notice>
        </div>
      )
    }
    return (
      <div className="schema-main">
        <div className="schema-main-head">
          <div className="schema-main-titles">
            <div className="schema-main-title-row">
              {hideRootTitle ? null : <h2>{sameSteps(steps, initialSteps) && rootLabel ? rootLabel : currentTitle(currentSchema, steps)}</h2>}
            </div>
          </div>
          <div className="schema-main-actions">
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} />}
              onClick={() => void confirmReload()}
              loading={loading}
              disabled={busy || offline}
            >
              重新加载
            </Button>
          </div>
        </div>
        {offline ? (
          <Notice tone="warning">当前处于离线状态，无法读取或写入防火墙配置。恢复连接后可重新加载。</Notice>
        ) : null}
        {error ? (
          <div className="schema-error-box">
            <Notice tone="danger">读取当前节点失败：{error}</Notice>
            <Button variant="secondary" icon={<RefreshCw size={14} />} onClick={() => void confirmReload()}>
              重试
            </Button>
          </div>
        ) : null}
        <div className="schema-sensitive-note">
          <Lock size={12} /> 敏感字段不会显示原值；写入前会重新读取当前节点并合并修改，不会自动提交。
        </div>
        {loading ? (
          <div className="schema-state">
            <Spinner size={18} /> 正在读取当前节点…
          </div>
        ) : !draft ? (
          <div className="schema-state schema-state-empty">
            {offline ? '当前离线，未读取配置。' : error ? '节点读取失败。' : '当前节点没有数据。'}
          </div>
        ) : currentType === 'array' ? (
          renderArrayForm(currentSchema)
        ) : currentIsLeaf ? (
          renderLeafForm(currentSchema)
        ) : (
          <div className="schema-object-form">
            {currentSchema && isChoiceSchema(currentSchema) ? (
              renderChoice(currentSchema, [], 0)
            ) : (
              renderContainerContents(currentSchema, [], 0)
            )}
            {!currentIsLeaf && !currentIsArray ? (
              <div className="schema-form-footer">
                <div className="schema-form-status">
                  {Object.keys(leafEdits).length + Object.keys(choiceEdits).length > 0 ? (
                    <Badge tone="amber">
                      {Object.keys(leafEdits).length + Object.keys(choiceEdits).length} 项修改未保存
                    </Badge>
                  ) : (
                    <span className="schema-muted">没有未保存的修改。</span>
                  )}
                  {saveError ? <Notice tone="danger">{saveError}</Notice> : null}
                </div>
                <div className="schema-form-actions">
                  <Button
                    variant="secondary"
                    icon={<RotateCcw size={14} />}
                    onClick={() => void confirmReload()}
                    disabled={loading || busy}
                  >
                    放弃并重新加载
                  </Button>
                  <Button
                    variant="primary"
                    icon={<Save size={14} />}
                    onClick={() => void handleSaveObject()}
                    loading={busy}
                    disabled={
                      offline ||
                      (Object.keys(leafEdits).length === 0 && Object.keys(choiceEdits).length === 0)
                    }
                  >
                    保存到候选配置
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    )
  }

  const currentTitle = (node: SchemaNode, pathSteps: PathStep[]): string => {
    const last = pathSteps[pathSteps.length - 1]
    if (!last) return '配置根'
    if (last.key === 'entry' && last.name !== undefined) return last.name
    return localizedFieldLabel(node, last.key)
  }

  const renderSidebar = (): JSX.Element => (
    <aside className="schema-sidebar">
      <div className="schema-sidebar-section">
        <div className="schema-sidebar-title">配置上下文</div>
        <div className="schema-context-list">
          {contexts.map((context) => (
            <button
              key={context.id}
              type="button"
              className={`schema-context ${activeContext?.id === context.id ? 'is-active' : ''}`}
              onClick={() => void handleContext(context)}
              title={buildXPath(context.steps)}
            >
              <span>{context.label}</span>
              <ChevronRight size={14} />
            </button>
          ))}
        </div>
      </div>

      <div className="schema-sidebar-section">
        <div className="schema-sidebar-title">当前位置</div>
        <div className="schema-crumb-line">
          <IconButton
            label="返回上级"
            onClick={() => void goUp()}
            disabled={steps.length <= 1}
          >
            <ChevronLeft size={15} />
          </IconButton>
          <code className="schema-xpath">{currentXPath}</code>
        </div>
        <div className="schema-crumb-trail">
          {contextTitleFor(activeContext, steps).map((crumb) => (
            <button
              key={crumb.key}
              type="button"
              className="schema-crumb"
              onClick={() => void goToSteps(crumb.steps)}
              disabled={crumb.current}
            >
              {crumb.label}
            </button>
          ))}
        </div>
      </div>

      <div className="schema-sidebar-section">
        <div className="schema-sidebar-title">Schema 导航</div>
        <SearchInput
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="搜索当前节点下的字段或路径..."
        />
        {searchQuery.trim() ? (
          <div className="schema-search-results">
            <div className="schema-search-meta">
              找到 {searchResults.length}{searchResults.length >= 80 ? '+' : ''} 个结果
            </div>
            {searchResults.length === 0 ? (
              <p className="schema-muted">没有匹配的字段。</p>
            ) : (
              <div className="schema-nav-list">
                {searchResults.map((entry) => (
                  <button
                    key={`${pathId(entry.steps)}-${entry.key}`}
                    type="button"
                    className="schema-nav-item"
                    onClick={() => void handleSearchResult(entry)}
                    title={entry.steps.join(' / ')}
                  >
                    <span className="schema-nav-item-head">
                      <span className="schema-nav-label">{entry.label}</span>
                      <Badge tone={nodeTypeOf(entry.node) === 'sequence' || nodeTypeOf(entry.node) === 'union' ? 'blue' : 'neutral'}>
                        {nodeTypeText(entry.node)}
                      </Badge>
                    </span>
                    <code className="schema-nav-path">{entry.steps.join(' / ')}</code>
                    {entry.blockedAt >= 0 ? (
                      <span className="schema-nav-hint">位于数组条目内，跳转到所在数组</span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="schema-search-meta">
              {currentType === 'array'
                ? '数组条目请从右侧列表进入'
                : currentIsLeaf
                  ? '当前是叶字段，没有子节点'
                  : `子节点 ${navChildren.length} 个`}
            </div>
            {navChildren.length > 0 ? (
              <div className="schema-nav-list">
                {navChildren.map((child) => (
                  <button
                    key={`${child.key}-${child.viaChoice ? 'choice' : 'direct'}`}
                    type="button"
                    className="schema-nav-item"
                    onClick={() => handleSearchChild(child)}
                    title={localizedFieldLabel(child.node, child.key)}
                  >
                    <span className="schema-nav-item-head">
                      <span className="schema-nav-label">{localizedFieldLabel(child.node, child.key)}</span>
                      <Badge tone={child.viaChoice ? 'violet' : 'neutral'}>
                        {child.viaChoice ? '分支' : nodeTypeText(child.node)}
                      </Badge>
                    </span>
                    <code className="schema-nav-path">{child.key}</code>
                  </button>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>

      <div className="schema-sidebar-footer">
        <FileText size={13} /> Schema 来自本地 <code>panos-schema.json</code>
      </div>
    </aside>
  )

  if (embedded) {
    return (
      <div className="schema-embed" data-revision={revision}>
        {renderMain()}
      </div>
    )
  }

  return (
    <div className="schema-page" data-revision={revision}>
      <PageHeader
        eyebrow="全部配置"
        title="Schema 配置"
        description="根据 PAN-OS WebUI 配置 schema 自动生成原生表单。直接读取并写入防火墙候选配置；保存操作不会自动提交。"
        actions={<Badge tone="blue">本地 Schema · 原生表单</Badge>}
      />
      {schemaLoading || schemaError || !schema ? (
        renderMain()
      ) : (
        <div className="schema-layout">
          {renderSidebar()}
          {renderMain()}
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* local pure view helpers (kept outside hooks)                               */
/* -------------------------------------------------------------------------- */

function resolveCurrent(schema: SchemaNode, steps: PathStep[]): SchemaNode | null {
  let current: SchemaNode | null = schema
  for (const step of steps) {
    if (!current) return null
    current = findSchemaChild(current, step.key)
  }
  return current
}

function schemaChildNodes(node: SchemaNode): Array<{ key: string; node: SchemaNode }> {
  const out: Array<{ key: string; node: SchemaNode }> = []
  for (const [key, value] of Object.entries(node)) {
    if (key === '@attr') continue
    const child = asSchemaNode(value)
    if (!child) continue
    const attr = attrOf(child)
    if (attr.hidden === 'yes' || attr.internal === 'yes' || attr.readonly === 'yes') continue
    out.push({ key, node: child })
  }
  return out
}



function contextTitleFor(
  context: SchemaContext | null,
  steps: PathStep[]
): Array<{ key: string; label: string; steps: PathStep[]; current: boolean }> {
  const crumbs: Array<{ key: string; label: string; steps: PathStep[]; current: boolean }> = []
  const contextPrefixLength = context ? context.steps.length : 0
  if (context) {
    crumbs.push({
      key: `context-${context.id}`,
      label: context.label,
      steps: context.steps,
      current: steps.length === contextPrefixLength
    })
  }
  for (let index = contextPrefixLength; index < steps.length; index += 1) {
    const step = steps[index]
    crumbs.push({
      key: `${index}-${step.key}-${step.name ?? ''}`,
      label: step.name !== undefined ? `${step.key}[${step.name}]` : step.key,
      steps: steps.slice(0, index + 1),
      current: index === steps.length - 1
    })
  }
  return crumbs
}
