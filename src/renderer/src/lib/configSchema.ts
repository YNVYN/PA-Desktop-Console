/**
 * Pure helpers for the PAN-OS configuration schema browser.
 *
 * The schema snapshot lives in `src/renderer/src/assets/panos-schema.json` and is
 * fetched lazily by the page. Nothing in this module imports that JSON at build
 * time, so the main renderer bundle stays small.
 */

import schemaZh from '../assets/panos-schema-zh.json'
import { getActiveLanguage } from './i18n'

const SCHEMA_ZH = schemaZh as Record<string, string>

/** Official WebUI Chinese label/help dictionary for schema-generated forms. */
export function localizeSchemaText(text: string): string {
  if (getActiveLanguage() !== 'zh-CN' || !text) return text
  return SCHEMA_ZH[text] ?? text
}

export interface SchemaEnumOption {
  value: string
  'help-string'?: string
}

export interface SchemaAttr {
  'node-type'?: string
  type?: string
  optional?: string
  hidden?: string
  internal?: string
  readonly?: string
  default?: string
  min?: string
  max?: string
  maxlen?: string
  minlen?: string
  'max-count'?: string
  'help-string'?: string
  'uiHint-fieldLabel'?: string
  encrypt?: string
  'skip-display'?: string
  disabled?: string
  regex?: string
  enum?: SchemaEnumOption[]
  name?: string
  [key: string]: unknown
}

export interface SchemaNode {
  '@attr'?: SchemaAttr
  [key: string]: unknown
}

export interface PathStep {
  /** XML element name, without any `__N` schema disambiguator. */
  key: string
  /** Value of the `@name` predicate for array entries. */
  name?: string
}

export interface XmlElement {
  tag: string
  attributes: Record<string, string>
  children: XmlElement[]
  text: string
}

export interface SchemaContext {
  id: string
  label: string
  steps: PathStep[]
}

export interface NavChild {
  key: string
  node: SchemaNode
  viaChoice: boolean
}

export interface SchemaIndexEntry {
  /** Schema/XML steps relative to the current node. Choice nodes are transparent. */
  steps: string[]
  node: SchemaNode
  label: string
  key: string
  /**
   * Number of leading relative steps that can be resolved without choosing an
   * array entry name. `-1` means the whole path is resolvable. When a result
   * lies below an unidentified `entry`, the page navigates to the nearest array.
   */
  blockedAt: number
  searchText: string
}

export const DEVICE_ENTRY_NAME = 'localhost.localdomain'
export const DATA_ROOT = '/config'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function asSchemaNode(value: unknown): SchemaNode | null {
  return isRecord(value) ? (value as SchemaNode) : null
}

export function attrOf(node: SchemaNode | null | undefined): SchemaAttr {
  return node && isRecord(node['@attr']) ? (node['@attr'] as SchemaAttr) : {}
}

export function attrString(attr: SchemaAttr | undefined, key: keyof SchemaAttr): string | undefined {
  const value = attr?.[key]
  return typeof value === 'string' ? value : undefined
}

export function isHiddenNode(node: SchemaNode | null | undefined): boolean {
  const attr = attrOf(node)
  return attr.hidden === 'yes' || attr.internal === 'yes' || attr.readonly === 'yes'
}

export function nodeTypeOf(node: SchemaNode | null | undefined): string {
  const type = attrString(attrOf(node), 'node-type')
  if (type) return type
  return node && schemaChildList(node).length > 0 ? 'sequence' : 'element'
}

export function isLeafSchema(node: SchemaNode | null | undefined): boolean {
  const type = nodeTypeOf(node)
  return type === 'element' || type === 'attr-req'
}

export function isArraySchema(node: SchemaNode | null | undefined): boolean {
  return nodeTypeOf(node) === 'array'
}

export function isUnionSchema(node: SchemaNode | null | undefined): boolean {
  return nodeTypeOf(node) === 'union'
}

export function isChoiceSchema(node: SchemaNode | null | undefined): boolean {
  return nodeTypeOf(node) === 'choice'
}

export function isSequenceSchema(node: SchemaNode | null | undefined): boolean {
  return nodeTypeOf(node) === 'sequence'
}

export function isRequiredNode(node: SchemaNode | null | undefined): boolean {
  return attrString(attrOf(node), 'optional') !== 'yes'
}

/** All schema children in document order. `@attr` and `@name` pseudo-fields are included. */
export function schemaChildList(node: SchemaNode): Array<{ key: string; node: SchemaNode }> {
  const entries: Array<{ key: string; node: SchemaNode }> = []
  for (const [key, value] of Object.entries(node)) {
    if (key === '@attr') continue
    const child = asSchemaNode(value)
    if (!child || isHiddenNode(child)) continue
    entries.push({ key, node: child })
  }
  return entries
}

/**
 * Find a child by XML element name. PAN-OS "choice" nodes are transparent: the
 * branch key is the actual XML child element.
 */
export function findSchemaChild(node: SchemaNode, key: string): SchemaNode | null {
  const direct = asSchemaNode(node[key])
  if (direct && !isHiddenNode(direct) && key !== 'choice') return direct
  const choice = asSchemaNode(node.choice)
  if (choice && isChoiceSchema(choice)) {
    const branch = asSchemaNode(choice[key])
    if (branch && !isHiddenNode(branch)) return branch
  }
  return null
}

export function resolveSchemaPath(root: SchemaNode, steps: PathStep[]): SchemaNode | null {
  let current: SchemaNode | null = root
  for (const step of steps) {
    if (!current) return null
    current = findSchemaChild(current, step.key)
  }
  return current
}

/** Visible choice branches. Choice nodes are transparent in XML, so branch keys are XML element names. */
export function getChoiceBranches(choiceNode: SchemaNode): Array<{ key: string; node: SchemaNode }> {
  return schemaChildList(choiceNode).filter(({ key }) => !key.startsWith('@') && key !== 'choice')
}

export function getArrayEntrySchema(arrayNode: SchemaNode): SchemaNode | null {
  const entry = asSchemaNode(arrayNode.entry)
  return entry && !isHiddenNode(entry) ? entry : null
}

export function getArrayMemberSchema(arrayNode: SchemaNode): SchemaNode | null {
  const member = asSchemaNode(arrayNode.member)
  return member && !isHiddenNode(member) ? member : null
}

export function arrayKind(arrayNode: SchemaNode): 'entry' | 'member' | 'none' {
  if (getArrayEntrySchema(arrayNode)) return 'entry'
  if (getArrayMemberSchema(arrayNode)) return 'member'
  return 'none'
}

export function entrySupportsName(entryNode: SchemaNode): boolean {
  const nameNode = asSchemaNode(entryNode['@name'])
  return Boolean(nameNode)
}

export function entryNameAttr(entryNode: SchemaNode): SchemaAttr {
  return attrOf(asSchemaNode(entryNode['@name']))
}

export function contextLabelForStep(step: PathStep): string {
  return step.name !== undefined ? `${step.key}[${step.name}]` : step.key
}

export function defaultContextLabel(vsys: string): string {
  return vsys.trim() || 'vsys1'
}

/**
 * The five realistic starting points requested for the native schema page.
 * The device entry name is fixed to the local firewall, while vsys follows the
 * active session.
 */
export function initialContexts(vsys: string): SchemaContext[] {
  const vsysName = defaultContextLabel(vsys)
  const device: PathStep[] = [
    { key: 'devices' },
    { key: 'entry', name: DEVICE_ENTRY_NAME }
  ]
  return [
    {
      id: 'deviceconfig',
      label: '设备设置',
      steps: [...device, { key: 'deviceconfig' }]
    },
    {
      id: 'network',
      label: '网络',
      steps: [...device, { key: 'network' }]
    },
    {
      id: 'vsys',
      label: `虚拟系统 · ${vsysName}`,
      steps: [...device, { key: 'vsys' }, { key: 'entry', name: vsysName }]
    },
    {
      id: 'shared',
      label: '共享配置',
      steps: [{ key: 'shared' }]
    },
    {
      id: 'mgt-config',
      label: '管理配置',
      steps: [{ key: 'mgt-config' }]
    }
  ]
}

/** XPath 1.0 string literal, handling both quote characters. */
export function xpathLiteral(value: string): string {
  if (!value.includes("'")) return `'${value}'`
  if (!value.includes('"')) return `"${value}"`
  const parts = value.split("'").map((part) => `'${part}'`)
  return `concat(${parts.join(', "\'", ')})`
}

export function buildXPath(steps: PathStep[], base = DATA_ROOT): string {
  let path = base
  for (const step of steps) {
    path += `/${step.key}`
    if (step.name !== undefined) path += `[@name=${xpathLiteral(step.name)}]`
  }
  return path
}

export function parentSteps(steps: PathStep[]): PathStep[] {
  return steps.slice(0, -1)
}

export function isPrefixSteps(prefix: PathStep[], steps: PathStep[]): boolean {
  if (prefix.length > steps.length) return false
  return prefix.every(
    (step, index) => step.key === steps[index].key && step.name === steps[index].name
  )
}

export function findActiveContext(contexts: SchemaContext[], steps: PathStep[]): SchemaContext | null {
  let best: SchemaContext | null = null
  for (const context of contexts) {
    if (isPrefixSteps(context.steps, steps) && (!best || context.steps.length > best.steps.length)) {
      best = context
    }
  }
  return best
}

/** Label precedence requested by the UI: field label, help string, then node key. */
export function fieldLabel(node: SchemaNode | null | undefined, key: string): string {
  const attr = attrOf(node)
  const label = attrString(attr, 'uiHint-fieldLabel') ?? attrString(attr, 'help-string') ?? key
  return label.replace(/\s+/g, ' ').trim() || key
}

export function fieldLabelFromAttr(attr: SchemaAttr, key: string): string {
  const label = attrString(attr, 'uiHint-fieldLabel') ?? attrString(attr, 'help-string') ?? key
  return label.replace(/\s+/g, ' ').trim() || key
}

export function fieldHelp(node: SchemaNode | null | undefined): string | undefined {
  const attr = attrOf(node)
  const help = attrString(attr, 'help-string')?.trim()
  return help || undefined
}

export function fieldHelpText(node: SchemaNode | null | undefined): string | undefined {
  const attr = attrOf(node)
  const label = attrString(attr, 'uiHint-fieldLabel')
  const help = attrString(attr, 'help-string')?.trim()
  if (help && label && help !== label) return help
  return undefined
}

export function localizedFieldLabel(node: SchemaNode | null | undefined, key: string): string {
  return localizeSchemaText(fieldLabel(node, key))
}

export function localizedFieldHelpText(node: SchemaNode | null | undefined): string | undefined {
  const help = fieldHelpText(node)
  return help ? localizeSchemaText(help) : undefined
}

export function localizedFieldHelp(node: SchemaNode | null | undefined): string | undefined {
  const help = fieldHelp(node)
  return help ? localizeSchemaText(help) : undefined
}

export interface FieldConstraintHint {
  range?: string
  length?: string
  defaultValue?: string
  pattern?: string
}

export function fieldConstraints(attr: SchemaAttr): FieldConstraintHint {
  const min = attr.min
  const max = attr.max
  const range = min !== undefined || max !== undefined ? `${min ?? '?'} – ${max ?? '?'}` : undefined
  const length =
    attr.minlen !== undefined || attr.maxlen !== undefined
      ? getActiveLanguage() === 'en'
        ? `${attr.minlen ?? '0'} – ${attr.maxlen ?? '?'} chars`
        : `${attr.minlen ?? '0'} – ${attr.maxlen ?? '?'} 字符`
      : undefined
  const defaultValue = attr.default !== undefined ? String(attr.default) : undefined
  const pattern = attr.regex
  return { range, length, defaultValue, pattern }
}

export function constraintHintText(attr: SchemaAttr): string | undefined {
  const constraints = fieldConstraints(attr)
  const english = getActiveLanguage() === 'en'
  const pieces: string[] = []
  if (constraints.range) pieces.push(`${english ? 'Range' : '范围'} ${constraints.range}`)
  if (constraints.length) pieces.push(`${english ? 'Length' : '长度'} ${constraints.length}`)
  if (constraints.defaultValue !== undefined) {
    pieces.push(`${english ? 'Default' : '默认'} ${constraints.defaultValue}`)
  }
  if (constraints.pattern) pieces.push(`${english ? 'Format' : '格式'} ${constraints.pattern}`)
  return pieces.length > 0 ? pieces.join(' · ') : undefined
}

const SENSITIVE_TOKEN =
  /(^|[-_])(password|passwd|passphrase|pwd|secret|secrets|phash|token|api[-_]?key|private[-_]?key|pre[-_]?shared[-_]?key|auth[-_]?key|secret[-_]?access[-_]?key|credential|credentials)([-_]|$)/i
const NON_SECRET_SUFFIX =
  /-(label|page|text|profile|policy|name|days|complexity|change|expiry|lifetime|count|length|required|mode|type|enabled|enable|disable|history|period|block|characters)$/i
const SENSITIVE_STRING_TYPES = new Set([
  'string',
  'multiple',
  'ipspec',
  'iprangespec',
  'rangelistspec',
  'ipdiscontmask'
])

/**
 * A leaf is sensitive when the schema marks it `encrypt`, or when its name is
 * clearly a password/secret and its type can actually carry a secret value.
 * The name heuristic is deliberately conservative so ordinary labels such as
 * `password-label` remain editable.
 */
export function isSensitiveLeaf(key: string, attr: SchemaAttr | undefined): boolean {
  if (attr?.encrypt === 'yes') return true
  const type = attrString(attr, 'type')
  if (!type || !SENSITIVE_STRING_TYPES.has(type)) return false
  if (SENSITIVE_TOKEN.test(key) && !NON_SECRET_SUFFIX.test(key)) return true
  return false
}

export function isSensitiveName(key: string): boolean {
  return SENSITIVE_TOKEN.test(key) && !NON_SECRET_SUFFIX.test(key)
}

/** True when an API error means the requested config node does not exist yet. */
export function isMissingNodeError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (code === 'NOT_FOUND') return true
  }
  const message = error instanceof Error ? error.message : ''
  return /not found|does not exist|no such object|no object to delete|unknown object|不存在/i.test(message)
}

export function isAttributeField(key: string): boolean {
  return key.startsWith('@')
}

export function directNavChildren(node: SchemaNode | null | undefined): NavChild[] {
  if (!node) return []
  const out: NavChild[] = []
  const parentIsArray = isArraySchema(node)
  for (const { key, node: child } of schemaChildList(node)) {
    if (isAttributeField(key)) continue
    if (parentIsArray && (key === 'entry' || key === 'member')) continue
    if (key === 'choice') {
      if (!isChoiceSchema(child)) continue
      for (const branch of getChoiceBranches(child)) {
        out.push({ key: branch.key, node: branch.node, viaChoice: true })
      }
      continue
    }
    out.push({ key, node: child, viaChoice: false })
  }
  return out
}

/**
 * Flatten the non-hidden schema under a node for the left navigation search.
 * Array entries are included but marked with `blockedAt`, because an entry name
 * is only known after the array's real XML has been loaded.
 */
export function flattenSchemaDescendants(
  node: SchemaNode | null | undefined,
  localizeLabels = false
): SchemaIndexEntry[] {
  if (!node) return []
  const localize = (text: string): string => (localizeLabels ? localizeSchemaText(text) : text)
  const out: SchemaIndexEntry[] = []
  const MAX_ENTRIES = 14000

  const add = (steps: string[], child: SchemaNode, key: string, blockedAt: number): void => {
    const entry: SchemaIndexEntry = {
      steps,
      node: child,
      key,
      label: fieldLabel(child, key),
      blockedAt,
      searchText: `${key} ${fieldLabel(child, key)} ${fieldHelp(child) ?? ''} ${steps.join('/')}`.toLowerCase()
    }
    out.push(entry)
  }

  const walkChildren = (parent: SchemaNode, relPath: string[], blockedAt: number): void => {
    if (out.length >= MAX_ENTRIES) return
    const parentType = nodeTypeOf(parent)
    for (const { key, node: child } of schemaChildList(parent)) {
      if (out.length >= MAX_ENTRIES) return
      if (isAttributeField(key)) continue
      if (key === 'choice') {
        if (!isChoiceSchema(child)) continue
        for (const branch of getChoiceBranches(child)) {
          const branchPath = [...relPath, branch.key]
          add(branchPath, branch.node, branch.key, blockedAt)
          walkChildren(branch.node, branchPath, blockedAt)
          if (out.length >= MAX_ENTRIES) return
        }
        continue
      }
      if (parentType === 'array' && key === 'member') continue
      if (parentType === 'array' && key === 'entry') {
        // Array entries are selected in the array form, not from the schema
        // search. Descendant fields still appear in the index and jump to the
        // array when their entry name is not known yet.
        const nextBlocked = blockedAt >= 0 ? blockedAt : relPath.length
        const entryPath = [...relPath, key]
        walkChildren(child, entryPath, nextBlocked)
        continue
      }
      const childPath = [...relPath, key]
      add(childPath, child, key, blockedAt)
      walkChildren(child, childPath, blockedAt)
    }
  }

  walkChildren(node, [], -1)
  return out
}

export function searchSchemaIndex(
  entries: SchemaIndexEntry[],
  query: string,
  limit = 80
): SchemaIndexEntry[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const scored: Array<{ entry: SchemaIndexEntry; score: number }> = []
  for (const entry of entries) {
    if (!entry.searchText.includes(needle)) continue
    let score = 0
    const key = entry.key.toLowerCase()
    const label = entry.label.toLowerCase()
    if (key === needle || label === needle) score -= 30
    else if (key.startsWith(needle) || label.startsWith(needle)) score -= 15
    else if (key.includes(needle)) score -= 6
    else if (label.includes(needle)) score -= 3
    score += entry.steps.length
    scored.push({ entry, score })
  }
  scored.sort((a, b) => a.score - b.score || a.entry.steps.length - b.entry.steps.length)
  return scored.slice(0, limit).map((item) => item.entry)
}

export function searchTargetSteps(entry: SchemaIndexEntry): string[] {
  return entry.blockedAt >= 0 ? entry.steps.slice(0, entry.blockedAt) : entry.steps
}

/* -------------------------------------------------------------------------- */
/* XML helpers                                                                */
/* -------------------------------------------------------------------------- */

export function emptyElement(tag: string, attributes: Record<string, string> = {}): XmlElement {
  return { tag, attributes: { ...attributes }, children: [], text: '' }
}

export function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function escapeXmlAttribute(value: string): string {
  return escapeXmlText(value).replace(/"/g, '&quot;')
}

export function serializeElement(element: XmlElement): string {
  const attrs = Object.entries(element.attributes)
    .map(([key, value]) => ` ${key}="${escapeXmlAttribute(value)}"`)
    .join('')
  if (element.children.length === 0 && element.text === '') return `<${element.tag}${attrs}/>`
  const text = element.text ? escapeXmlText(element.text) : ''
  if (element.children.length === 0) return `<${element.tag}${attrs}>${text}</${element.tag}>`
  return `<${element.tag}${attrs}>${text}${element.children.map(serializeElement).join('')}</${element.tag}>`
}

export function cloneElement(element: XmlElement): XmlElement {
  return {
    tag: element.tag,
    attributes: { ...element.attributes },
    text: element.text,
    children: element.children.map(cloneElement)
  }
}

export function findElementAtPath(root: XmlElement, path: string[]): XmlElement | null {
  let current = root
  for (const tag of path) {
    const next = current.children.find((child) => child.tag === tag)
    if (!next) return null
    current = next
  }
  return current
}

export function ensureElementAtPath(root: XmlElement, path: string[]): XmlElement {
  let current = root
  for (const tag of path) {
    let next = current.children.find((child) => child.tag === tag)
    if (!next) {
      next = emptyElement(tag)
      current.children.push(next)
    }
    current = next
  }
  return current
}

export function removeElementsAtPath(root: XmlElement, path: string[]): boolean {
  if (path.length === 0) return false
  const parent = findElementAtPath(root, path.slice(0, -1))
  if (!parent) return false
  const target = path[path.length - 1]
  const before = parent.children.length
  parent.children = parent.children.filter((child) => child.tag !== target)
  return parent.children.length !== before
}

export function setElementTextAtPath(root: XmlElement, path: string[], value: string): XmlElement {
  const element = ensureElementAtPath(root, path)
  element.text = value
  return element
}

/**
 * Apply a choice change in-place: drop every other branch and preserve/create
 * the chosen one. All branches are direct children of `parentPath`.
 */
export function applyChoiceSelection(
  root: XmlElement,
  parentPath: string[],
  branches: string[],
  selected: string | null
): void {
  const parent = ensureElementAtPath(root, parentPath)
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

function domElementToXml(element: Element): XmlElement {
  const attributes: Record<string, string> = {}
  for (const attr of Array.from(element.attributes)) attributes[attr.name] = attr.value
  const children: XmlElement[] = []
  let text = ''
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      children.push(domElementToXml(node as Element))
    } else if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
      text += node.nodeValue ?? ''
    }
  }
  return { tag: element.tagName, attributes, children, text: text.trim() }
}

function findStepChild(parent: Element, step: PathStep): Element | null {
  for (const child of Array.from(parent.children)) {
    if (child.tagName !== step.key) continue
    if (step.name !== undefined && child.getAttribute('name') !== step.name) continue
    return child
  }
  return null
}

function findDeepTarget(start: Element, steps: PathStep[]): Element | null {
  const last = steps[steps.length - 1]
  if (!last) return null
  const all = Array.from(start.getElementsByTagName('*'))
  for (const element of all) {
    if (element.tagName !== last.key) continue
    if (last.name !== undefined && element.getAttribute('name') !== last.name) continue
    return element
  }
  return null
}

/**
 * Parse a PAN-OS `type=config&action=get` (or `show`) response and extract the
 * element addressed by `steps`. Returns null when the response has no such
 * element, which the page treats as "not configured" for optional nodes.
 */
export function parseConfigResponse(raw: string, steps: PathStep[]): XmlElement | null {
  if (typeof DOMParser === 'undefined') return null
  const doc = new DOMParser().parseFromString(raw, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) return null
  const config = doc.getElementsByTagName('config')[0] ?? null
  const result = doc.getElementsByTagName('result')[0] ?? null
  const start: Element | null = config ?? result ?? doc.documentElement
  if (!start) return null

  if (config) {
    // A real PAN-OS config response wraps the target in its full config path.
    // If a step is missing, the node simply is not configured: do not search
    // elsewhere in the response, which could return a same-named sibling node.
    let current: Element | null = config
    for (const step of steps) {
      if (!current) break
      current = findStepChild(current, step)
    }
    return current ? domElementToXml(current) : null
  }

  // Some responses return only the requested subtree under <result>. Walk it.
  if (steps.length === 0) return domElementToXml(start)
  let current: Element | null = result
  for (const step of steps) {
    if (!current) break
    current = findStepChild(current, step)
  }
  if (current) return domElementToXml(current)

  const deep = findDeepTarget(result ?? start, steps)
  return deep ? domElementToXml(deep) : null
}

/**
 * Blank sensitive leaf values in place before the tree is used for rendering.
 * The schema-aware pass catches `encrypt="yes"` nodes whose names are neutral;
 * the name fallback protects unknown/hidden wrapper fields.
 */
export function stripSensitiveValues(element: XmlElement, schema: SchemaNode | null): void {
  const attr = attrOf(schema)
  if (!schema) {
    if (isSensitiveName(element.tag)) element.text = ''
    for (const child of element.children) stripSensitiveValues(child, null)
    return
  }
  if (isLeafSchema(schema)) {
    if (isSensitiveLeaf(element.tag, attr)) {
      element.text = ''
      return
    }
    for (const child of element.children) stripSensitiveValues(child, null)
    return
  }
  if (isArraySchema(schema)) {
    const entry = getArrayEntrySchema(schema)
    const member = getArrayMemberSchema(schema)
    for (const child of element.children) {
      if (child.tag === 'entry' && entry) stripSensitiveValues(child, entry)
      else if (child.tag === 'member' && member) stripSensitiveValues(child, member)
      else if (isSensitiveName(child.tag)) {
        child.text = ''
        for (const grandchild of child.children) stripSensitiveValues(grandchild, null)
      } else {
        stripSensitiveValues(child, null)
      }
    }
    return
  }
  for (const child of element.children) {
    const childSchema = findSchemaChild(schema, child.tag)
    stripSensitiveValues(child, childSchema)
  }
}

export function emptyRootForSteps(steps: PathStep[]): XmlElement {
  const last = steps[steps.length - 1]
  if (!last) return emptyElement('config')
  return emptyElement(last.key, last.name !== undefined ? { name: last.name } : {})
}

/** Return a compact set of key=value pairs for an array entry list row. */
export function summarizeEntry(
  entrySchema: SchemaNode | null,
  entryXml: XmlElement,
  limit = 3,
  localizeLabels = false
): Array<{ label: string; value: string }> {
  const labelOf = (text: string): string => (localizeLabels ? localizeSchemaText(text) : text)
  if (!entrySchema) return []
  const out: Array<{ label: string; value: string }> = []
  const visit = (schema: SchemaNode, xml: XmlElement): void => {
    if (out.length >= limit) return
    for (const { key, node: child } of schemaChildList(schema)) {
      if (out.length >= limit) return
      if (isAttributeField(key)) continue
      if (key === 'choice') {
        if (isChoiceSchema(child)) {
          for (const branch of getChoiceBranches(child)) {
            const branchXml = xml.children.find((item) => item.tag === branch.key)
            if (!branchXml) continue
            if (isLeafSchema(branch.node)) {
              const attr = attrOf(branch.node)
              if (!isSensitiveLeaf(branch.key, attr) && branchXml.text) {
                out.push({ label: labelOf(fieldLabel(branch.node, branch.key)), value: branchXml.text })
              }
            } else if (isSequenceSchema(branch.node) || isUnionSchema(branch.node)) {
              visit(branch.node, branchXml)
            }
          }
        }
        continue
      }
      const childXml = xml.children.find((item) => item.tag === key)
      if (!childXml) continue
      if (isLeafSchema(child)) {
        const attr = attrOf(child)
        if (key === 'disabled' && attrString(attr, 'type') === 'bool') continue
        if (!isSensitiveLeaf(key, attr) && childXml.text) {
          out.push({ label: labelOf(fieldLabel(child, key)), value: childXml.text })
        }
      } else if (isSequenceSchema(child) || isUnionSchema(child)) {
        visit(child, childXml)
      }
    }
  }
  visit(entrySchema, entryXml)
  return out
}
