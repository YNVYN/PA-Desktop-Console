import type { JSX } from 'react'
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { SchemaAttr, SchemaNode, XmlElement } from '../lib/configSchema'
import {
  arrayKind,
  attrOf,
  attrString,
  buildXPath,
  cloneElement,
  constraintHintText,
  emptyElement,
  emptyRootForSteps,
  entryNameAttr,
  entrySupportsName,
  getArrayEntrySchema,
  getArrayMemberSchema,
  getChoiceBranches,
  isArraySchema,
  isAttributeField,
  isChoiceSchema,
  isLeafSchema,
  isMissingNodeError,
  isRequiredNode,
  isSensitiveLeaf,
  isSequenceSchema,
  isUnionSchema,
  localizeSchemaText,
  localizedFieldHelpText,
  localizedFieldLabel,
  parseConfigResponse,
  resolveSchemaPath,
  schemaChildList,
  serializeElement,
  stripSensitiveValues
} from '../lib/configSchema'
import { messageOf, unwrap } from '../lib/api'
import { useApp } from '../lib/app-context'
import { CwDialog } from './classic/CwKit'
import type { ClassicSetupCardData, ClassicSetupCardScope } from './ClassicDeviceSetupCards'
import { loadSetupSchemaRoot } from './ClassicDeviceSetupCards'
import { ClassicDeviceCertificatePanel } from './ClassicDeviceCertificatePanel'

/** XML-relative path. A leading array entry uses `name` or `index` to identify it. */
interface SetupFieldSegment {
  tag: string
  name?: string
  index?: number
}

type SetupFieldPath = SetupFieldSegment[]

export interface ClassicSetupSaveResult {
  status: 'saved' | 'clean' | 'error'
  message?: string
}

export interface ClassicSetupScopeEditorHandle {
  save: () => Promise<ClassicSetupSaveResult>
  getDirty: () => boolean
}

interface ClassicSetupScopeEditorProps {
  scope: ClassicSetupCardScope
  isEnglish: boolean
  disabled?: boolean
  onDirtyChange?: (dirty: boolean) => void
}

interface SetupRootFilter {
  include: Set<string> | null
  exclude: Set<string>
}

/* -------------------------------------------------------------------------- */
/* Path and XML helpers                                                       */
/* -------------------------------------------------------------------------- */

function pathKey(path: SetupFieldPath): string {
  if (path.length === 0) return 'root'
  return path
    .map((segment) => {
      if (segment.name !== undefined) return `${segment.tag}[${encodeURIComponent(segment.name)}]`
      if (segment.index !== undefined) return `${segment.tag}[${segment.index}]`
      return segment.tag
    })
    .join('/')
}

function shortHash(input: string): string {
  let value = 0
  for (let index = 0; index < input.length; index += 1) {
    value = (value * 31 + input.charCodeAt(index)) | 0
  }
  return Math.abs(value).toString(36)
}

function setupFieldId(prefix: string, path: SetupFieldPath, suffix: string): string {
  const key = pathKey(path)
  const safe = key.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 80)
  return `${prefix}-${suffix}-${safe}-${shortHash(key)}`
}

function findChildBySegment(parent: XmlElement, segment: SetupFieldSegment): XmlElement | null {
  if (segment.name !== undefined) {
    return parent.children.find((child) => child.tag === segment.tag && child.attributes.name === segment.name) ?? null
  }
  if (segment.index !== undefined) {
    const matches = parent.children.filter((child) => child.tag === segment.tag)
    return matches[segment.index] ?? null
  }
  return parent.children.find((child) => child.tag === segment.tag) ?? null
}

function findAtPath(root: XmlElement, path: SetupFieldPath): XmlElement | null {
  let current: XmlElement | null = root
  for (const segment of path) {
    if (!current) return null
    current = findChildBySegment(current, segment)
  }
  return current
}

function ensureAtPath(root: XmlElement, path: SetupFieldPath): XmlElement {
  let current = root
  for (const segment of path) {
    let next = findChildBySegment(current, segment)
    if (!next) {
      next = emptyElement(segment.tag, segment.name !== undefined ? { name: segment.name } : {})
      current.children.push(next)
    }
    current = next
  }
  return current
}

function removeAtPath(root: XmlElement, path: SetupFieldPath): boolean {
  if (path.length === 0) return false
  const parent = findAtPath(root, path.slice(0, -1))
  if (!parent) return false
  const last = path[path.length - 1]
  let index = -1
  if (last.name !== undefined) {
    index = parent.children.findIndex((child) => child.tag === last.tag && child.attributes.name === last.name)
  } else if (last.index !== undefined) {
    let seen = -1
    for (let childIndex = 0; childIndex < parent.children.length; childIndex += 1) {
      if (parent.children[childIndex].tag !== last.tag) continue
      seen += 1
      if (seen === last.index) {
        index = childIndex
        break
      }
    }
  } else {
    index = parent.children.findIndex((child) => child.tag === last.tag)
  }
  if (index < 0) return false
  parent.children.splice(index, 1)
  return true
}

function applyChoiceSelectionAt(
  root: XmlElement,
  parentPath: SetupFieldPath,
  branches: string[],
  selected: string | null
): void {
  const parent = ensureAtPath(root, parentPath)
  const wanted = new Set(branches)
  const next: XmlElement[] = []
  let keptSelected = false
  for (const child of parent.children) {
    if (!wanted.has(child.tag)) {
      next.push(child)
      continue
    }
    if (selected !== null && child.tag === selected && !keptSelected) {
      next.push(child)
      keptSelected = true
    }
  }
  if (selected !== null && !keptSelected) next.push(emptyElement(selected))
  parent.children = next
}

function updateLeafAtPath(
  root: XmlElement,
  baseline: XmlElement | null,
  path: SetupFieldPath,
  value: string,
  sensitive: boolean
): void {
  if (path.length === 0) {
    root.text = value
    return
  }
  const existing = findAtPath(root, path)
  if (value === '') {
    if (sensitive) {
      if (baseline && findAtPath(baseline, path)) {
        ensureAtPath(root, path).text = ''
      } else if (existing) {
        removeAtPath(root, path)
      }
    } else {
      const baselineElement = baseline ? findAtPath(baseline, path) : null
      if (baselineElement && baselineElement.text === '') {
        ensureAtPath(root, path).text = ''
      } else if (existing) {
        removeAtPath(root, path)
      }
    }
    return
  }
  ensureAtPath(root, path).text = value
}

function xmlChild(element: XmlElement | null, key: string): XmlElement | null {
  return element?.children.find((child) => child.tag === key) ?? null
}

function attributesEqual(left: Record<string, string>, right: Record<string, string>): boolean {
  const leftKeys = Object.keys(left)
  if (leftKeys.length !== Object.keys(right).length) return false
  for (const key of leftKeys) {
    if (left[key] !== right[key]) return false
  }
  return true
}

function xmlEqual(left: XmlElement | null | undefined, right: XmlElement | null | undefined): boolean {
  if (left === right) return true
  if (!left || !right) return false
  if (left.tag !== right.tag || left.text !== right.text) return false
  if (!attributesEqual(left.attributes, right.attributes)) return false
  if (left.children.length !== right.children.length) return false
  for (let index = 0; index < left.children.length; index += 1) {
    if (!xmlEqual(left.children[index], right.children[index])) return false
  }
  return true
}

interface IndexedChild {
  key: string
  child: XmlElement
}

/**
 * Match children by name when present (named array entries), otherwise by
 * occurrence among siblings with the same tag (member lists / unnamed entries).
 */
function indexedChildren(children: XmlElement[]): IndexedChild[] {
  const counters = new Map<string, number>()
  const out: IndexedChild[] = []
  for (const child of children) {
    const occurrence = counters.get(child.tag) ?? 0
    counters.set(child.tag, occurrence + 1)
    const name = child.attributes.name
    out.push({
      key: name !== undefined ? `${child.tag}\u0000${name}` : `${child.tag}\u0000#${occurrence}`,
      child
    })
  }
  return out
}

/**
 * Merge the user's changes (draft vs baseline) into a freshly fetched tree so
 * unknown fields, non-edited sensitive values and concurrent changes survive.
 */
function applyTreeDiff(target: XmlElement, baseline: XmlElement, draft: XmlElement): boolean {
  let changed = false
  if (baseline.text !== draft.text) {
    target.text = draft.text
    changed = true
  }

  const baselineEntries = indexedChildren(baseline.children)
  const draftEntries = indexedChildren(draft.children)
  const baselineKeys = new Set(baselineEntries.map((entry) => entry.key))
  const draftKeys = new Set(draftEntries.map((entry) => entry.key))

  let targetEntries = indexedChildren(target.children)
  for (let index = targetEntries.length - 1; index >= 0; index -= 1) {
    const { key } = targetEntries[index]
    if (baselineKeys.has(key) && !draftKeys.has(key)) {
      target.children.splice(index, 1)
      changed = true
    }
  }

  targetEntries = indexedChildren(target.children)
  const targetByKey = new Map(targetEntries.map((entry) => [entry.key, entry.child]))
  const baselineByKey = new Map(baselineEntries.map((entry) => [entry.key, entry.child]))

  for (const entry of draftEntries) {
    const baselineChild = baselineByKey.get(entry.key)
    const targetChild = targetByKey.get(entry.key)
    if (baselineChild) {
      if (targetChild) {
        if (applyTreeDiff(targetChild, baselineChild, entry.child)) changed = true
      } else if (!xmlEqual(baselineChild, entry.child)) {
        // Only recreate a child the fresh tree no longer has when this form
        // actually changed it; an untouched concurrent deletion stays deleted.
        target.children.push(cloneElement(entry.child))
        changed = true
      }
      continue
    }
    if (targetChild) {
      const emptyBaseline: XmlElement = {
        tag: entry.child.tag,
        attributes: { ...entry.child.attributes },
        text: '',
        children: []
      }
      if (applyTreeDiff(targetChild, emptyBaseline, entry.child)) changed = true
      continue
    }
    target.children.push(cloneElement(entry.child))
    changed = true
  }
  return changed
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

function enumLabel(attr: SchemaAttr, value: string): string {
  if (!value) return value
  const option = enumOptions(attr).find((item) => item.value === value)
  return option?.help ? localizeSchemaText(option.help) : value
}

function maxLengthOf(attr: SchemaAttr): number | undefined {
  if (attr.maxlen === undefined) return undefined
  const value = Number(attr.maxlen)
  return Number.isFinite(value) && value > 0 ? value : undefined
}

/* -------------------------------------------------------------------------- */
/* Data helpers                                                               */
/* -------------------------------------------------------------------------- */

async function fetchScopeRoot(scope: ClassicSetupCardScope): Promise<XmlElement | null> {
  const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: buildXPath(scope.steps) }))
  return parseConfigResponse(result.raw, scope.steps)
}

async function fetchScopeRootForSave(scope: ClassicSetupCardScope): Promise<XmlElement> {
  try {
    return (await fetchScopeRoot(scope)) ?? emptyRootForSteps(scope.steps)
  } catch (error) {
    if (isMissingNodeError(error)) return emptyRootForSteps(scope.steps)
    throw error
  }
}

async function saveWholeScope(
  scope: ClassicSetupCardScope,
  baseline: XmlElement,
  draft: XmlElement
): Promise<ClassicSetupSaveResult> {
  const fresh = await fetchScopeRootForSave(scope)
  if (!applyTreeDiff(fresh, baseline, draft)) return { status: 'clean' }
  await unwrap(
    window.pa.executeRawApi({
      action: 'edit',
      xpath: buildXPath(scope.steps),
      element: serializeElement(fresh)
    })
  )
  return { status: 'saved' }
}

function entryXPath(scope: ClassicSetupCardScope, name: string): string {
  return buildXPath([...scope.steps, { key: 'entry', name }])
}

/**
 * Root-array scopes are addressed entry by entry, matching the existing
 * PAN-OS write semantics (set/edit/delete on each entry).
 */
async function saveRootArrayScope(
  scope: ClassicSetupCardScope,
  rootSchema: SchemaNode,
  baseline: XmlElement,
  draft: XmlElement
): Promise<ClassicSetupSaveResult> {
  const kind = arrayKind(rootSchema)
  const entrySchema = kind === 'entry' ? getArrayEntrySchema(rootSchema) : null
  if (!entrySchema || !entrySupportsName(entrySchema)) {
    // Member lists and unnamed arrays are edited as the full array element.
    return saveWholeScope(scope, baseline, draft)
  }

  const fresh = await fetchScopeRootForSave(scope)
  const entriesOf = (root: XmlElement): XmlElement[] => root.children.filter((child) => child.tag === 'entry')
  const baselineEntries = new Map<string, XmlElement>()
  for (const entry of entriesOf(baseline)) {
    const name = entry.attributes.name
    if (name !== undefined) baselineEntries.set(name, entry)
  }
  const draftEntries = new Map<string, XmlElement>()
  for (const entry of entriesOf(draft)) {
    const name = entry.attributes.name
    if (name !== undefined) draftEntries.set(name, entry)
  }
  const freshEntries = new Map<string, XmlElement>()
  for (const entry of entriesOf(fresh)) {
    const name = entry.attributes.name
    if (name !== undefined) freshEntries.set(name, entry)
  }

  const baseXPath = buildXPath(scope.steps)
  const operations: Array<() => Promise<void>> = []

  for (const [name, draftEntry] of draftEntries) {
    const baselineEntry = baselineEntries.get(name)
    if (!baselineEntry) {
      operations.push(async () => {
        await unwrap(
          window.pa.executeRawApi({
            action: 'set',
            xpath: baseXPath,
            element: serializeElement(draftEntry)
          })
        )
      })
      continue
    }
    if (xmlEqual(baselineEntry, draftEntry)) continue
    const freshEntry = freshEntries.get(name)
    if (!freshEntry) {
      operations.push(async () => {
        await unwrap(
          window.pa.executeRawApi({
            action: 'set',
            xpath: baseXPath,
            element: serializeElement(draftEntry)
          })
        )
      })
      continue
    }
    const changed = applyTreeDiff(freshEntry, baselineEntry, draftEntry)
    if (!changed) continue
    operations.push(async () => {
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: entryXPath(scope, name),
          element: serializeElement(freshEntry)
        })
      )
    })
  }

  for (const name of baselineEntries.keys()) {
    if (draftEntries.has(name)) continue
    operations.push(async () => {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(scope, name) }))
    })
  }

  if (operations.length === 0) return { status: 'clean' }
  for (const operation of operations) await operation()
  return { status: 'saved' }
}

/* -------------------------------------------------------------------------- */
/* Scope editor                                                               */
/* -------------------------------------------------------------------------- */

export const ClassicSetupScopeEditor = forwardRef<ClassicSetupScopeEditorHandle, ClassicSetupScopeEditorProps>(
  function ClassicSetupScopeEditor(
    { scope, isEnglish, disabled = false, onDirtyChange },
    ref
  ): JSX.Element {
    const { offline } = useApp()
    const locked = offline || disabled
    const idBase = useId().replace(/[^A-Za-z0-9_-]/g, '') || 'setup-editor'
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState('')
    const [loadVersion, setLoadVersion] = useState(0)
    const [revision, setRevision] = useState(0)
    const [rootSchema, setRootSchema] = useState<SchemaNode | null>(null)
    const [entryNames, setEntryNames] = useState<Record<string, string>>({})

    const draftRef = useRef<XmlElement | null>(null)
    const baselineRef = useRef<XmlElement | null>(null)
    const stepsKey = useMemo(() => JSON.stringify(scope.steps), [scope.steps])

    useEffect(() => {
      let cancelled = false
      setLoading(true)
      setLoadError('')
      if (offline) {
        draftRef.current = null
        baselineRef.current = null
        setRootSchema(null)
        setEntryNames({})
        setLoading(false)
        return () => {
          cancelled = true
        }
      }
      void (async () => {
        try {
          const library = await loadSetupSchemaRoot()
          const node = resolveSchemaPath(library, scope.steps)
          if (!node) {
            throw new Error(
              isEnglish
                ? 'This Setup scope is not available in the local schema.'
                : '本地 schema 中没有此 Setup 作用域。'
            )
          }
          const tree = await fetchScopeRootForSave(scope)
          if (cancelled) return
          stripSensitiveValues(tree, node)
          draftRef.current = tree
          baselineRef.current = cloneElement(tree)
          setRootSchema(node)
          setEntryNames({})
          setRevision((value) => value + 1)
        } catch (error) {
          if (cancelled) return
          draftRef.current = null
          baselineRef.current = null
          setRootSchema(null)
          setLoadError(messageOf(error))
        } finally {
          if (!cancelled) setLoading(false)
        }
      })()
      return () => {
        cancelled = true
      }
      // scope identity is captured by schema and stepsKey; reload on retry/offline change.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scope.schema, stepsKey, loadVersion, offline])

    const draft = draftRef.current
    const baseline = baselineRef.current
    const dirty = Boolean(draft && baseline && !xmlEqual(baseline, draft))

    useEffect(() => {
      onDirtyChange?.(dirty)
    }, [dirty, onDirtyChange])

    const mutate = useCallback(
      (mutator: (root: XmlElement) => void): void => {
        if (locked) return
        const root = draftRef.current
        if (!root) return
        mutator(root)
        setRevision((value) => value + 1)
      },
      [locked]
    )

    const updateLeaf = useCallback(
      (path: SetupFieldPath, value: string, sensitive: boolean): void => {
        mutate((root) => {
          updateLeafAtPath(root, baselineRef.current, path, value, sensitive)
        })
      },
      [mutate]
    )

    const updateEntryName = useCallback((key: string, value: string): void => {
      setEntryNames((previous) => ({ ...previous, [key]: value }))
    }, [])

    const save = useCallback(async (): Promise<ClassicSetupSaveResult> => {
      const schema = rootSchema
      const baselineTree = baselineRef.current
      const draftTree = draftRef.current
      if (!schema || !baselineTree || !draftTree) {
        return {
          status: 'error',
          message: isEnglish ? 'The Setup form is not loaded yet.' : 'Setup 表单尚未加载完成。'
        }
      }
      if (offline) {
        return {
          status: 'error',
          message: isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。'
        }
      }
      if (xmlEqual(baselineTree, draftTree)) return { status: 'clean' }
      try {
        const result = isArraySchema(schema)
          ? await saveRootArrayScope(scope, schema, baselineTree, draftTree)
          : await saveWholeScope(scope, baselineTree, draftTree)
        if (result.status === 'saved') {
          // The saved draft is the new baseline for subsequent edits in this dialog.
          baselineRef.current = cloneElement(draftTree)
          setRevision((value) => value + 1)
        }
        return result
      } catch (error) {
        return { status: 'error', message: messageOf(error) }
      }
    }, [isEnglish, offline, rootSchema, scope])

    const getDirty = useCallback((): boolean => {
      const baselineTree = baselineRef.current
      const draftTree = draftRef.current
      return Boolean(baselineTree && draftTree && !xmlEqual(baselineTree, draftTree))
    }, [])

    useImperativeHandle(ref, () => ({ save, getDirty }), [save, getDirty])

    function renderLeafField(
      key: string,
      node: SchemaNode,
      xml: XmlElement | null,
      path: SetupFieldPath,
      _depth: number
    ): JSX.Element {
      const attr = attrOf(node)
      const label = localizedFieldLabel(node, key)
      const help = [localizedFieldHelpText(node), constraintHintText(attr)]
        .filter(Boolean)
        .join(' · ') || undefined
      const required = isRequiredNode(node)
      const sensitive = isSensitiveLeaf(key, attr)
      const type = attrString(attr, 'type') ?? ''
      const value = xml?.text ?? ''
      const defaultText = attrString(attr, 'default')
      const id = setupFieldId(idBase, path, 'field')
      const maxLength = maxLengthOf(attr)
      const placeholder =
        defaultText !== undefined
          ? (isEnglish ? `Default: ${defaultText}` : `默认：${defaultText}`)
          : undefined
      const update = (next: string): void => updateLeaf(path, next, sensitive)

      let control: JSX.Element
      const options = type === 'enum' ? enumOptions(attr) : []
      if (sensitive) {
        control = (
          <input
            id={id}
            type="password"
            className="cwui-input cwui-setup-edit-input"
            value={value}
            maxLength={maxLength}
            autoComplete="new-password"
            spellCheck={false}
            disabled={locked}
            placeholder={
              isEnglish ? 'Hidden; leave blank to keep' : '敏感值已隐藏，留空保持不变'
            }
            aria-label={label}
            onChange={(event) => update(event.target.value)}
          />
        )
      } else if (type === 'bool') {
        const checked =
          value !== ''
            ? ['yes', 'true', '1'].includes(value.toLowerCase())
            : defaultText === 'yes'
        control = (
          <input
            id={id}
            type="checkbox"
            className="cwui-setup-edit-checkbox"
            checked={checked}
            disabled={locked}
            aria-label={label}
            onChange={(event) => update(event.target.checked ? 'yes' : 'no')}
          />
        )
      } else if (type === 'enum' && options.length > 0) {
        const hasCurrent = value === '' || options.some((option) => option.value === value)
        const unsetLabel =
          defaultText !== undefined
            ? (isEnglish
                ? `Unset (default ${enumLabel(attr, defaultText)})`
                : `未设置（默认 ${enumLabel(attr, defaultText)}）`)
            : (isEnglish ? 'Unset' : '未设置')
        control = (
          <select
            id={id}
            className="cwui-select cwui-setup-edit-select"
            value={value}
            disabled={locked}
            aria-label={label}
            onChange={(event) => update(event.target.value)}
          >
            <option value="">{unsetLabel}</option>
            {options.map((option) => (
              <option key={option.value} value={option.value} title={option.help ?? option.value}>
                {option.help ? localizeSchemaText(option.help) : option.value}
              </option>
            ))}
            {!hasCurrent ? <option value={value}>{value}</option> : null}
          </select>
        )
      } else if (type === 'rangedint' || type === 'float') {
        control = (
          <input
            id={id}
            type="number"
            className="cwui-input cwui-setup-edit-input cwui-setup-edit-number"
            value={value}
            min={attrString(attr, 'min')}
            max={attrString(attr, 'max')}
            step={type === 'float' ? 'any' : 1}
            inputMode={type === 'rangedint' ? 'numeric' : 'decimal'}
            placeholder={placeholder}
            disabled={locked}
            aria-label={label}
            onChange={(event) => update(event.target.value)}
          />
        )
      } else {
        control = (
          <input
            id={id}
            type="text"
            className="cwui-input cwui-setup-edit-input"
            value={value}
            maxLength={maxLength}
            placeholder={placeholder}
            spellCheck={false}
            autoComplete="off"
            disabled={locked}
            aria-label={label}
            onChange={(event) => update(event.target.value)}
          />
        )
      }

      return (
        <div
          className={`cwui-setup-edit-field${sensitive ? ' is-sensitive' : ''}`}
          data-setup-field={key}
          data-setup-type={type || 'string'}
          key={`leaf-${pathKey(path)}`}
        >
          <label className="cwui-setup-edit-label" htmlFor={id} title={help ?? label}>
            {label}
            {required ? (
              <span className="cwui-setup-edit-required" aria-hidden="true">
                {' '}
                *
              </span>
            ) : null}
          </label>
          <div className="cwui-setup-edit-control">
            {control}
            {help ? <div className="cwui-setup-edit-help">{help}</div> : null}
            {sensitive ? (
              <div className="cwui-setup-edit-help">
                {isEnglish
                  ? 'Sensitive values are never echoed. Leave blank to keep the existing value.'
                  : '敏感值不回显，留空保持不变。'}
              </div>
            ) : null}
          </div>
        </div>
      )
    }

    function renderBranchContent(
      branch: { key: string; node: SchemaNode },
      parentXml: XmlElement | null,
      parentPath: SetupFieldPath,
      depth: number
    ): JSX.Element | null {
      const branchXml = xmlChild(parentXml, branch.key)
      const branchPath: SetupFieldPath = [...parentPath, { tag: branch.key }]
      if (isLeafSchema(branch.node)) {
        return renderLeafField(branch.key, branch.node, branchXml, branchPath, depth + 1)
      }
      if (isArraySchema(branch.node)) {
        return renderArrayField(branch.key, branch.node, branchXml, branchPath, depth + 1)
      }
      if (isUnionSchema(branch.node)) {
        return renderUnionField(branch.key, branch.node, branchXml, branchPath, depth + 1)
      }
      if (isChoiceSchema(branch.node)) {
        return renderChoice(branch.node, parentXml, parentPath, depth + 1, getChoiceBranches(branch.node))
      }
      const children = renderChildren(branch.node, branchXml, branchPath, depth + 1)
      if (children.length === 0) return null
      return <div className="cwui-setup-edit-branch">{children}</div>
    }

    function renderChoice(
      choiceNode: SchemaNode,
      parentXml: XmlElement | null,
      parentPath: SetupFieldPath,
      depth: number,
      branches: Array<{ key: string; node: SchemaNode }>
    ): JSX.Element | null {
      if (branches.length === 0) return null
      const attr = attrOf(choiceNode)
      const rawLabel = localizedFieldLabel(choiceNode, 'choice')
      const label =
        rawLabel === 'choice'
          ? attrString(attr, 'name') ?? (isEnglish ? 'Selection' : '选择分支')
          : rawLabel
      const help = localizedFieldHelpText(choiceNode)
      const existing = branches.find((branch) => xmlChild(parentXml, branch.key))
      const defaultKey = attrString(attr, 'default')
      const defaultBranch = defaultKey
        ? branches.find((branch) => branch.key === defaultKey)
        : undefined
      const selectedKey = existing?.key ?? defaultBranch?.key ?? ''
      const effective = existing ?? defaultBranch
      const id = setupFieldId(idBase, parentPath, 'choice')
      const change = (nextKey: string): void => {
        mutate((root) => {
          applyChoiceSelectionAt(root, parentPath, branches.map((branch) => branch.key), nextKey === '' ? null : nextKey)
        })
      }
      return (
        <div className="cwui-setup-edit-choice" key={`choice-${pathKey(parentPath)}`}>
          <div className="cwui-setup-edit-field">
            <label className="cwui-setup-edit-label" htmlFor={id} title={help ?? label}>
              {label}
            </label>
            <div className="cwui-setup-edit-control">
              <select
                id={id}
                className="cwui-select cwui-setup-edit-select"
                value={selectedKey}
                disabled={locked}
                aria-label={label}
                onChange={(event) => change(event.target.value)}
              >
                {!defaultBranch ? <option value="">{isEnglish ? 'Unset' : '未设置'}</option> : null}
                {branches.map((branch) => (
                  <option key={branch.key} value={branch.key}>
                    {localizedFieldLabel(branch.node, branch.key)}
                  </option>
                ))}
              </select>
              {help ? <div className="cwui-setup-edit-help">{help}</div> : null}
            </div>
          </div>
          {effective ? renderBranchContent(effective, parentXml, parentPath, depth) : null}
        </div>
      )
    }

    function renderUnionField(
      key: string,
      node: SchemaNode,
      xml: XmlElement | null,
      path: SetupFieldPath,
      depth: number
    ): JSX.Element | null {
      const branches = getChoiceBranches(node)
      if (branches.length === 0) return null
      const attr = attrOf(node)
      const label = localizedFieldLabel(node, key)
      const help = localizedFieldHelpText(node)
      const required = isRequiredNode(node)
      const existing = branches.find((branch) => xmlChild(xml, branch.key))
      const defaultKey = attrString(attr, 'default')
      const defaultBranch = defaultKey
        ? branches.find((branch) => branch.key === defaultKey)
        : undefined
      const selectedKey = existing?.key ?? defaultBranch?.key ?? ''
      const effective = existing ?? defaultBranch
      const id = setupFieldId(idBase, path, 'union')
      const change = (nextKey: string): void => {
        mutate((root) => {
          applyChoiceSelectionAt(root, path, branches.map((branch) => branch.key), nextKey === '' ? null : nextKey)
        })
      }
      return (
        <fieldset
          className="cwui-setup-edit-group cwui-setup-edit-union"
          key={`union-${pathKey(path)}`}
          data-setup-group={key}
        >
          <legend>
            {label}
            {required ? (
              <span className="cwui-setup-edit-required" aria-hidden="true">
                {' '}
                *
              </span>
            ) : null}
          </legend>
          {help ? <p className="cwui-setup-edit-group-help">{help}</p> : null}
          <div className="cwui-setup-edit-field">
            <label className="cwui-setup-edit-label" htmlFor={id}>
              {isEnglish ? 'Type' : '类型'}
            </label>
            <div className="cwui-setup-edit-control">
              <select
                id={id}
                className="cwui-select cwui-setup-edit-select"
                value={selectedKey}
                disabled={locked}
                aria-label={label}
                onChange={(event) => change(event.target.value)}
              >
                {!defaultBranch ? <option value="">{isEnglish ? 'Unset' : '未设置'}</option> : null}
                {branches.map((branch) => (
                  <option key={branch.key} value={branch.key}>
                    {localizedFieldLabel(branch.node, branch.key)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {effective ? renderBranchContent(effective, xml, path, depth) : null}
        </fieldset>
      )
    }

    function renderSequenceField(
      key: string,
      node: SchemaNode,
      xml: XmlElement | null,
      path: SetupFieldPath,
      depth: number
    ): JSX.Element | null {
      const children = renderChildren(node, xml, path, depth + 1)
      if (children.length === 0) return null
      const label = localizedFieldLabel(node, key)
      const help = localizedFieldHelpText(node)
      const required = isRequiredNode(node)
      return (
        <fieldset
          className="cwui-setup-edit-group"
          key={`sequence-${pathKey(path)}`}
          data-setup-group={key}
        >
          <legend>
            {label}
            {required ? (
              <span className="cwui-setup-edit-required" aria-hidden="true">
                {' '}
                *
              </span>
            ) : null}
          </legend>
          {help ? <p className="cwui-setup-edit-group-help">{help}</p> : null}
          {children}
        </fieldset>
      )
    }

    function renderArrayField(
      key: string,
      node: SchemaNode,
      xml: XmlElement | null,
      path: SetupFieldPath,
      depth: number
    ): JSX.Element | null {
      const kind = arrayKind(node)
      const entrySchema = kind === 'entry' ? getArrayEntrySchema(node) : null
      const memberSchema = kind === 'member' ? getArrayMemberSchema(node) : null
      const label = localizedFieldLabel(node, key)
      const help = localizedFieldHelpText(node)
      const required = isRequiredNode(node)
      const namedEntries = entrySchema ? entrySupportsName(entrySchema) : false
      const entryTag = kind === 'member' ? 'member' : 'entry'
      const entries = (xml?.children ?? []).filter((child) => child.tag === entryTag)
      const arrayKey = pathKey(path)
      const newValue = entryNames[arrayKey] ?? ''
      const trimmed = newValue.trim()
      const nameAttr = entrySchema ? entryNameAttr(entrySchema) : undefined
      const nameHelp = nameAttr ? attrString(nameAttr, 'help-string') : undefined
      const nameMaxLength = nameAttr ? maxLengthOf(nameAttr) : undefined
      const namePlaceholder = nameHelp
        ? localizeSchemaText(nameHelp)
        : (isEnglish ? 'Name' : '名称')
      const duplicate =
        namedEntries && entries.some((entry) => (entry.attributes.name ?? '') === trimmed)
      const requiresTypedValue = namedEntries || kind === 'member'
      const addDisabled =
        locked || (requiresTypedValue && (trimmed === '' || duplicate))
      const addLabel = isEnglish ? 'Add' : '添加'
      const deleteLabel = isEnglish ? 'Remove' : '移除'
      const noEntriesLabel = isEnglish ? 'No entries.' : '暂无条目。'

      if (kind === 'none') {
        return (
          <fieldset className="cwui-setup-edit-group" key={`array-${arrayKey}`}>
            <legend>{label}</legend>
            {help ? <p className="cwui-setup-edit-group-help">{help}</p> : null}
            <div className="cwui-setup-edit-help">
              {isEnglish ? 'This list has no editable entry structure in the schema.' : '该列表在 schema 中没有可编辑的条目结构。'}
            </div>
          </fieldset>
        )
      }

      const addValue = (): void => {
        if (addDisabled) return
        mutate((root) => {
          const arrayElement = ensureAtPath(root, path)
          if (kind === 'entry') {
            if (namedEntries) {
              arrayElement.children.push(emptyElement('entry', { name: trimmed }))
            } else {
              arrayElement.children.push(emptyElement('entry'))
            }
          } else {
            arrayElement.children.push({ ...emptyElement('member'), text: trimmed })
          }
        })
        if (requiresTypedValue) updateEntryName(arrayKey, '')
      }

      return (
        <fieldset
          className="cwui-setup-edit-array"
          key={`array-${arrayKey}`}
          data-setup-array={key}
        >
          <legend>
            {label}
            {required ? (
              <span className="cwui-setup-edit-required" aria-hidden="true">
                {' '}
                *
              </span>
            ) : null}
          </legend>
          {help ? <p className="cwui-setup-edit-group-help">{help}</p> : null}
          {entries.length === 0 ? (
            <div className="cwui-setup-edit-array-empty">{noEntriesLabel}</div>
          ) : (
            <div className="cwui-setup-edit-array-list">
              {entries.map((entry, index) => {
                const hasName = entry.attributes.name !== undefined
                const segment: SetupFieldSegment =
                  kind === 'entry'
                    ? hasName
                      ? { tag: 'entry', name: entry.attributes.name }
                      : { tag: 'entry', index }
                    : { tag: 'member', index }
                const entryPath: SetupFieldPath = [...path, segment]
                const entryKey = pathKey(entryPath)
                const entryLabel = hasName
                  ? entry.attributes.name ?? ''
                  : kind === 'member'
                    ? (isEnglish ? `Member ${index + 1}` : `成员 ${index + 1}`)
                    : (isEnglish ? `Entry ${index + 1}` : `条目 ${index + 1}`)
                return (
                  <div className="cwui-setup-edit-array-entry" key={entryKey}>
                    <div className="cwui-setup-edit-array-head">
                      <span className="cwui-setup-edit-array-name" title={entryLabel}>
                        {entryLabel}
                      </span>
                      <button
                        type="button"
                        className="cwui-setup-edit-remove"
                        aria-label={`${deleteLabel} ${entryLabel}`}
                        title={`${deleteLabel} ${entryLabel}`}
                        disabled={locked}
                        onClick={() =>
                          mutate((root) => {
                            removeAtPath(root, entryPath)
                          })
                        }
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                    {kind === 'entry' && entrySchema ? (
                      <div className="cwui-setup-edit-array-body">
                        {renderChildren(entrySchema, entry, entryPath, depth + 1)}
                      </div>
                    ) : null}
                    {kind === 'member' ? (
                      <div className="cwui-setup-edit-array-body">
                        <input
                          className="cwui-input cwui-setup-edit-input"
                          type="text"
                          value={entry.text}
                          spellCheck={false}
                          autoComplete="off"
                          disabled={locked}
                          aria-label={
                            memberSchema
                              ? localizedFieldLabel(memberSchema, 'member')
                              : entryLabel
                          }
                          onChange={(event) => {
                            mutate((root) => {
                              ensureAtPath(root, entryPath).text = event.target.value
                            })
                          }}
                          onBlur={() => {
                            if (locked) return
                            mutate((root) => {
                              const member = findAtPath(root, entryPath)
                              if (member && member.text === '') removeAtPath(root, entryPath)
                            })
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
          <div className="cwui-setup-edit-add">
            {requiresTypedValue ? (
              <input
                className="cwui-input cwui-setup-edit-input cwui-setup-edit-add-input"
                type="text"
                value={newValue}
                placeholder={kind === 'member' ? (isEnglish ? 'New value' : '新值') : namePlaceholder}
                maxLength={nameMaxLength}
                spellCheck={false}
                autoComplete="off"
                disabled={locked}
                aria-label={
                  kind === 'member'
                    ? (isEnglish ? 'New member' : '新成员')
                    : namePlaceholder
                }
                onChange={(event) => updateEntryName(arrayKey, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  addValue()
                }}
              />
            ) : null}
            <button
              type="button"
              className="cwui-btn cwui-setup-edit-add-button"
              disabled={addDisabled}
              onClick={addValue}
            >
              <Plus size={13} aria-hidden="true" />
              {addLabel}
            </button>
          </div>
          {duplicate ? (
            <div className="cwui-setup-edit-add-error">
              {isEnglish ? 'That name is already used.' : '该名称已存在。'}
            </div>
          ) : null}
        </fieldset>
      )
    }

    function renderChildren(
      container: SchemaNode,
      containerXml: XmlElement | null,
      containerPath: SetupFieldPath,
      depth: number,
      rootFilter?: SetupRootFilter
    ): JSX.Element[] {
      const out: JSX.Element[] = []
      for (const { key, node } of schemaChildList(container)) {
        if (key.startsWith('@') || isAttributeField(key)) continue
        // Match the read-only card summaries: settings-level "disabled" flags
        // stay editable; entry-level flags are managed by the entry list.
        if (!rootFilter && key === 'disabled' && isLeafSchema(node) && attrString(attrOf(node), 'type') === 'bool') {
          continue
        }
        if (isChoiceSchema(node)) {
          let branches = getChoiceBranches(node)
          if (rootFilter) {
            branches = branches.filter((branch) =>
              rootFilter.include
                ? rootFilter.include.has(branch.key)
                : !rootFilter.exclude.has(branch.key)
            )
          }
          const rendered = renderChoice(node, containerXml, containerPath, depth, branches)
          if (rendered) out.push(rendered)
          continue
        }
        if (rootFilter) {
          if (rootFilter.include && !rootFilter.include.has(key)) continue
          if (!rootFilter.include && rootFilter.exclude.has(key)) continue
        }
        const childXml = xmlChild(containerXml, key)
        const childPath: SetupFieldPath = [...containerPath, { tag: key }]
        const rendered = renderNode(key, node, childXml, childPath, depth)
        if (rendered) out.push(rendered)
      }
      return out
    }

    function renderNode(
      key: string,
      node: SchemaNode,
      xml: XmlElement | null,
      path: SetupFieldPath,
      depth: number
    ): JSX.Element | null {
      if (isLeafSchema(node)) return renderLeafField(key, node, xml, path, depth)
      if (isArraySchema(node)) return renderArrayField(key, node, xml, path, depth)
      if (isUnionSchema(node)) return renderUnionField(key, node, xml, path, depth)
      if (isSequenceSchema(node)) return renderSequenceField(key, node, xml, path, depth)
      if (isChoiceSchema(node)) {
        return renderChoice(node, xml, path, depth, getChoiceBranches(node))
      }
      return null
    }

    function renderScopeFields(): JSX.Element | null {
      const schema = rootSchema
      const tree = draftRef.current
      if (!schema || !tree) return null
      const rootKey = scope.steps[scope.steps.length - 1]?.key ?? 'entry'
      if (isArraySchema(schema)) {
        return renderArrayField(rootKey, schema, tree, [], 0)
      }
      if (isLeafSchema(schema)) {
        return renderLeafField(rootKey, schema, tree, [], 0)
      }
      if (isUnionSchema(schema)) {
        return renderUnionField(rootKey, schema, tree, [], 0)
      }
      if (isChoiceSchema(schema)) {
        return renderChoice(schema, tree, [], 0, getChoiceBranches(schema))
      }
      const include = scope.includeRootChildren
        ? new Set(scope.includeRootChildren)
        : null
      const exclude = new Set(scope.excludeRootChildren ?? [])
      const children = renderChildren(schema, tree, [], 0, { include, exclude })
      if (children.length === 0) {
        return (
          <div className="cwui-setup-edit-empty">
            {isEnglish ? 'No editable fields are mapped for this scope.' : '此作用域没有映射的可编辑字段。'}
          </div>
        )
      }
      return <div className="cwui-setup-edit-fields">{children}</div>
    }

    if (loading) {
      return (
        <div className="cwui-setup-edit-state" role="status">
          {isEnglish ? 'Loading Setup fields…' : '正在加载 Setup 字段…'}
        </div>
      )
    }
    if (loadError) {
      return (
        <div className="cwui-setup-edit-state is-error">
          <div>{isEnglish ? 'Failed to load: ' : '加载失败：'}{loadError}</div>
          <button
            type="button"
            className="cwui-btn cwui-setup-edit-retry"
            onClick={() => setLoadVersion((value) => value + 1)}
          >
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </div>
      )
    }

    return (
      <div
        className="cwui-setup-editor"
        data-setup-scope={scope.schema}
        data-revision={revision}
      >
        {renderScopeFields()}
      </div>
    )
  }
)

/* -------------------------------------------------------------------------- */
/* Card edit dialog                                                           */
/* -------------------------------------------------------------------------- */

export function ClassicSetupEditDialog({
  card,
  isEnglish,
  onClose
}: {
  card: ClassicSetupCardData
  isEnglish: boolean
  onClose: () => void
}): JSX.Element {
  const { offline, confirm, notify } = useApp()
  const [dirtyByScope, setDirtyByScope] = useState<Record<number, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const editors = useRef<Array<ClassicSetupScopeEditorHandle | null>>([])

  const dirtyCallbacks = useMemo(
    () =>
      card.scopes.map((_, index) => (value: boolean) => {
        setDirtyByScope((previous) =>
          previous[index] === value ? previous : { ...previous, [index]: value }
        )
      }),
    [card.scopes]
  )

  const dirtyIndexes = card.scopes
    .map((_, index) => index)
    .filter((index) => Boolean(editors.current[index]) && dirtyByScope[index])
  const anyDirty = dirtyIndexes.length > 0

  const handleSave = async (): Promise<void> => {
    if (saving) return
    if (offline) {
      notify(isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。', 'error')
      return
    }
    if (!anyDirty) {
      notify(isEnglish ? 'No changes to save.' : '没有需要保存的修改。', 'info')
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Save to candidate configuration' : '保存到候选配置',
      message: isEnglish
        ? `Save changes to “${card.label}”?`
        : `确定保存“${card.label}”的修改吗？`,
      details: isEnglish
        ? [
            'Only the candidate configuration is written; it is not committed automatically.',
            'Unshown fields, unknown fields and untouched sensitive values are preserved.'
          ]
        : [
            '仅写入候选配置，不会自动提交。',
            '未显示字段、未知字段以及未编辑的敏感字段会保留。'
          ],
      confirmLabel: isEnglish ? 'Save' : '保存',
      danger: false
    })
    if (!ok) return
    setSaving(true)
    setSaveError('')
    const errors: string[] = []
    let saved = 0
    for (const index of dirtyIndexes) {
      const editor = editors.current[index]
      if (!editor) continue
      const result = await editor.save()
      if (result.status === 'saved') saved += 1
      else if (result.status === 'error') {
        errors.push(result.message ?? (isEnglish ? 'Save failed.' : '保存失败。'))
      }
    }
    setSaving(false)
    if (errors.length > 0) {
      const message = errors.join('；')
      setSaveError(message)
      notify((isEnglish ? 'Save failed: ' : '保存失败：') + message, 'error')
      return
    }
    if (saved > 0) {
      notify(
        isEnglish
          ? 'Changes written to the candidate configuration (not committed).'
          : '已写入候选配置（尚未提交）。',
        'success'
      )
      onClose()
      return
    }
    notify(isEnglish ? 'No changes to save.' : '没有需要保存的修改。', 'info')
  }

  const handleClose = async (): Promise<void> => {
    if (saving) return
    if (anyDirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'The changes in this dialog have not been saved and will be lost.'
          : '当前对话框中的修改尚未保存，关闭后将丢失。',
        confirmLabel: isEnglish ? 'Discard and close' : '放弃并关闭',
        danger: true
      })
      if (!ok) return
    }
    onClose()
  }

  const statusText = saving
    ? (isEnglish ? 'Saving…' : '正在保存…')
    : anyDirty
      ? (isEnglish ? 'Unsaved changes' : '有未保存的修改')
      : ''

  return (
    <CwDialog
      title={card.label}
      isEnglish={isEnglish}
      onCancel={() => void handleClose()}
      onConfirm={() => void handleSave()}
      width={960}
      className="cwui-setup-edit-dialog"
      footer={(
        <>
          <span className="cwui-setup-edit-footer-status">{statusText}</span>
          <button
            type="button"
            className="cwui-btn cwui-btn-primary"
            disabled={!anyDirty || saving || offline}
            onClick={() => void handleSave()}
          >
            {isEnglish ? 'Save' : '保存'}
          </button>
          <button
            type="button"
            className="cwui-btn"
            disabled={saving}
            onClick={() => void handleClose()}
          >
            {isEnglish ? 'Close' : '关闭'}
          </button>
        </>
      )}
    >
      <div className="cwui-setup-edit-body">
        {offline ? (
          <div className="cwui-banner cwui-banner-warn">
            {isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。'}
          </div>
        ) : null}
        {saveError ? (
          <div className="cwui-banner cwui-banner-error" role="alert">
            {saveError}
          </div>
        ) : null}
        <div className="cwui-setup-edit-note">
          {isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '修改将写入候选配置，提交后生效。'}
        </div>
        {card.scopes.length === 0 ? (
          <div className="cwui-setup-edit-empty">
            {card.note ??
              (isEnglish
                ? 'No editable fields are mapped for this card.'
                : '此卡片没有映射的可编辑字段。')}
          </div>
        ) : (
          card.scopes.map((scope, index) => {
            const scopeLabel = scope.displayLabel || scope.label || card.label
            // Sections that share the card title stay as one continuous form.
            const showTitle = scopeLabel !== card.label
            return (
              <section className="cwui-setup-edit-scope" key={`${scope.schema}:${index}`}>
                {showTitle ? <h4 className="cwui-setup-edit-scope-title">{scopeLabel}</h4> : null}
                {scope.custom === 'device-certificate' ? (
                  <ClassicDeviceCertificatePanel />
                ) : (
                  <ClassicSetupScopeEditor
                    ref={(instance) => {
                      editors.current[index] = instance
                    }}
                    scope={scope}
                    isEnglish={isEnglish}
                    disabled={saving}
                    onDirtyChange={dirtyCallbacks[index]}
                  />
                )}
              </section>
            )
          })
        )}
      </div>
    </CwDialog>
  )
}
