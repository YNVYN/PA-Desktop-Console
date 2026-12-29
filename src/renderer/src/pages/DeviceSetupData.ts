import type { PathStep, SchemaNode, XmlElement } from '../lib/configSchema'
import {
  arrayKind,
  asSchemaNode,
  buildXPath,
  emptyRootForSteps,
  entrySupportsName,
  getArrayEntrySchema,
  getChoiceBranches,
  isArraySchema,
  isAttributeField,
  isChoiceSchema,
  isLeafSchema,
  isMissingNodeError,
  isSensitiveLeaf,
  isSequenceSchema,
  isUnionSchema,
  localizedFieldLabel,
  parseConfigResponse,
  resolveSchemaPath,
  schemaChildList,
  serializeElement,
  attrOf,
  attrString
} from '../lib/configSchema'
import { messageOf, unwrap } from '../lib/api'
import { applyTreeDiff, enumLabel, xmlEqual } from './DeviceSetupXml'

export interface SetupScope {
  label: string
  displayLabel: string
  portletKey: string
  portletLabel: string
  schema: string
  steps: PathStep[]
  excludeRootChildren: string[]
  includeRootChildren?: string[]
  showRootLeaves: boolean
  checkboxBooleans: boolean
  inlineRootLabels: boolean
  custom?: 'device-certificate'
  groupKey: string
}

export interface SetupCardData {
  key: string
  label: string
  scopes: SetupScope[]
  note?: string
}

export interface SetupSummaryRow {
  id: string
  label: string
  value: string
  boolean?: boolean
  checked?: boolean
}

export interface SetupSaveResult {
  status: 'saved' | 'clean' | 'error'
  message?: string
}

let schemaRootPromise: Promise<SchemaNode> | null = null
const xmlCache = new Map<string, Promise<XmlElement | null>>()

/** Drop cached reads after an edit so cards show the saved values. */
export function invalidateSetupCardCache(): void {
  xmlCache.clear()
}

export function loadSetupSchemaRoot(): Promise<SchemaNode> {
  if (!schemaRootPromise) {
    schemaRootPromise = import('../assets/panos-schema.json')
      .then((module) => {
        const data: unknown = (module as { default?: unknown }).default ?? module
        const record = data && typeof data === 'object' && !Array.isArray(data)
          ? (data as Record<string, unknown>)
          : null
        const root = asSchemaNode(record?.config) ?? asSchemaNode(data)
        if (!root) throw new Error('panos-schema.json 不是有效的 schema 对象')
        return root
      })
      .catch((error) => {
        schemaRootPromise = null
        throw error
      })
  }
  return schemaRootPromise
}

function setupXPath(scope: SetupScope): string {
  return buildXPath(scope.steps)
}

function loadScopeXml(scope: SetupScope): Promise<XmlElement | null> {
  const xpath = setupXPath(scope)
  const cacheKey = `${xpath}|${JSON.stringify(scope.steps)}`
  const cached = xmlCache.get(cacheKey)
  if (cached) return cached
  const promise = (async (): Promise<XmlElement | null> => {
    try {
      const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath }))
      return parseConfigResponse(result.raw, scope.steps)
    } catch (error) {
      if (isMissingNodeError(error)) return null
      throw error
    }
  })()
  xmlCache.set(cacheKey, promise)
  void promise.catch(() => {
    if (xmlCache.get(cacheKey) === promise) xmlCache.delete(cacheKey)
  })
  return promise
}

function xmlChild(element: XmlElement | null, key: string): XmlElement | null {
  return element?.children.find((child) => child.tag === key) ?? null
}

function appendLeafRow(
  out: SetupSummaryRow[],
  key: string,
  node: SchemaNode,
  xmlNode: XmlElement | null,
  prefix: string
): void {
  const attr = attrOf(node)
  const rawXmlValue = xmlNode?.text?.trim() ?? ''
  const raw = rawXmlValue || attrString(attr, 'default') || ''
  const sensitive = isSensitiveLeaf(key, attr)
  const boolean = attrString(attr, 'type') === 'bool'
  const value = sensitive ? (rawXmlValue ? '••••••' : '') : enumLabel(attr, raw)
  const label = localizedFieldLabel(node, key)
  out.push({
    id: `${out.length}:${key}`,
    label: prefix ? `${prefix} · ${label}` : label,
    value,
    boolean,
    checked: boolean ? ['yes', 'true', '1'].includes(value.toLowerCase()) : undefined
  })
}

function collectChoiceRows(
  node: SchemaNode,
  xmlNode: XmlElement | null,
  out: SetupSummaryRow[],
  prefix: string
): void {
  for (const branch of getChoiceBranches(node)) {
    const branchXml = xmlChild(xmlNode, branch.key)
    if (!branchXml) continue
    collectNodeRows(branch.node, branchXml, branch.key, out, prefix)
  }
}

function collectNodeRows(
  node: SchemaNode,
  xmlNode: XmlElement | null,
  key: string,
  out: SetupSummaryRow[],
  prefix: string
): void {
  if (isLeafSchema(node)) {
    appendLeafRow(out, key, node, xmlNode, prefix)
    return
  }
  if (isChoiceSchema(node)) {
    collectChoiceRows(node, xmlNode, out, prefix)
    return
  }
  if (isArraySchema(node)) {
    if (!xmlNode) return
    const entries = xmlNode.children.filter((child) => child.tag === 'entry')
    const entrySchema = getArrayEntrySchema(node)
    if (!entrySchema) return
    for (const entry of entries) {
      const entryName = entry.attributes.name?.trim() ?? ''
      const nextPrefix = entryName ? (prefix ? `${prefix} / ${entryName}` : entryName) : prefix
      collectNodeRows(entrySchema, entry, 'entry', out, nextPrefix)
    }
    return
  }
  if (isSequenceSchema(node) || isUnionSchema(node)) {
    if (!xmlNode) return
    for (const child of schemaChildList(node)) {
      if (isAttributeField(child.key)) continue
      if (child.key === 'disabled') continue
      if (child.key === 'choice' || isChoiceSchema(child.node)) {
        collectChoiceRows(child.node, xmlNode, out, prefix)
        continue
      }
      const childXml = xmlChild(xmlNode, child.key)
      if (isLeafSchema(child.node)) {
        appendLeafRow(out, child.key, child.node, childXml, prefix)
      } else if (childXml) {
        collectNodeRows(child.node, childXml, child.key, out, prefix)
      }
    }
  }
}

function collectScopeRows(
  scope: SetupScope,
  rootSchema: SchemaNode,
  rootXml: XmlElement | null,
  out: SetupSummaryRow[]
): void {
  const include = scope.includeRootChildren ? new Set(scope.includeRootChildren) : null
  const exclude = new Set(scope.excludeRootChildren ?? [])
  const roots: Array<{ key: string; node: SchemaNode }> = []
  for (const child of schemaChildList(rootSchema)) {
    if (isAttributeField(child.key)) continue
    if (child.key === 'choice' || isChoiceSchema(child.node)) {
      for (const branch of getChoiceBranches(child.node)) {
        if (include && !include.has(branch.key)) continue
        if (!include && exclude.has(branch.key)) continue
        roots.push(branch)
      }
      continue
    }
    if (include && !include.has(child.key)) continue
    if (!include && exclude.has(child.key)) continue
    roots.push(child)
  }
  for (const { key, node } of roots) {
    collectNodeRows(node, xmlChild(rootXml, key), key, out, '')
  }
}

export async function loadCardRows(scopes: SetupScope[]): Promise<{ rows: SetupSummaryRow[]; errors: string[] }> {
  const rows: SetupSummaryRow[] = []
  const errors: string[] = []
  if (scopes.length === 0) return { rows, errors }
  let schema: SchemaNode
  try {
    schema = await loadSetupSchemaRoot()
  } catch (error) {
    return { rows, errors: [messageOf(error)] }
  }
  for (const scope of scopes) {
    if (scope.custom || scope.steps.length === 0) continue
    const rootSchema = resolveSchemaPath(schema, scope.steps)
    if (!rootSchema) continue
    try {
      const xml = await loadScopeXml(scope)
      collectScopeRows(scope, rootSchema, xml, rows)
    } catch (error) {
      errors.push(messageOf(error))
    }
  }
  return { rows, errors }
}

export function scopeSignature(scopes: SetupScope[]): string {
  return scopes
    .map((scope) => [
      scope.schema,
      scope.includeRootChildren?.join(',') ?? '',
      (scope.excludeRootChildren ?? []).join(','),
      scope.steps.map((step) => step.name ? `${step.key}[${step.name}]` : step.key).join('.')
    ].join(':'))
    .join('|')
}

async function fetchScopeRoot(scope: SetupScope): Promise<XmlElement | null> {
  const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: setupXPath(scope) }))
  return parseConfigResponse(result.raw, scope.steps)
}

async function fetchScopeRootForSave(scope: SetupScope): Promise<XmlElement> {
  try {
    return (await fetchScopeRoot(scope)) ?? emptyRootForSteps(scope.steps)
  } catch (error) {
    if (isMissingNodeError(error)) return emptyRootForSteps(scope.steps)
    throw error
  }
}

async function saveWholeScope(
  scope: SetupScope,
  baseline: XmlElement,
  draft: XmlElement
): Promise<SetupSaveResult> {
  const fresh = await fetchScopeRootForSave(scope)
  if (!applyTreeDiff(fresh, baseline, draft)) return { status: 'clean' }
  await unwrap(
    window.pa.executeRawApi({
      action: 'edit',
      xpath: setupXPath(scope),
      element: serializeElement(fresh)
    })
  )
  return { status: 'saved' }
}

function entryXPath(scope: SetupScope, name: string): string {
  return buildXPath([...scope.steps, { key: 'entry', name }])
}

/**
 * Root-array scopes are addressed entry by entry, matching the existing
 * PAN-OS write semantics (set/edit/delete on each entry).
 */
async function saveRootArrayScope(
  scope: SetupScope,
  rootSchema: SchemaNode,
  baseline: XmlElement,
  draft: XmlElement
): Promise<SetupSaveResult> {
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

  const baseXPath = setupXPath(scope)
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

export async function saveScope(
  scope: SetupScope,
  rootSchema: SchemaNode,
  baseline: XmlElement,
  draft: XmlElement
): Promise<SetupSaveResult> {
  return isArraySchema(rootSchema)
    ? saveRootArrayScope(scope, rootSchema, baseline, draft)
    : saveWholeScope(scope, baseline, draft)
}

export { fetchScopeRootForSave }
