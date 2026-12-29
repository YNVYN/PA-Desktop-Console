import { XMLParser, XMLValidator } from 'fast-xml-parser'
import type { Route } from './app-context'
import {
  asSchemaNode,
  attrOf,
  buildXPath,
  emptyElement,
  getArrayEntrySchema,
  getArrayMemberSchema,
  isChoiceSchema,
  isHiddenNode,
  isRequiredNode,
  isSensitiveName,
  nodeTypeOf,
  resolveSchemaPath,
  schemaChildList,
  serializeElement,
  type PathStep,
  type SchemaNode,
  type XmlElement
} from './configSchema'
import {
  findWebUiPage,
  isWebUiRoute,
  pageIdFromWebUiRoute,
  schemaPathToSteps,
  type WebUiConfigPage,
  type WebUiConfigScope
} from './webuiConfig'

/**
 * Classic Objects/Policies bulk XML import.
 *
 * The feature intentionally stays in the renderer: entries are written one by
 * one through the existing `api:raw` `set` action, so imported objects land in
 * the candidate configuration exactly like a normal Add dialog save.
 */

const LEGACY_ROUTE_PAGES: Record<string, string> = {
  addresses: 'objects/addresses',
  addressGroups: 'objects/address-groups',
  serviceGroups: 'objects/service-groups'
}

export interface BulkImportPageInfo {
  pageId: string
  page: WebUiConfigPage
  scopes: WebUiConfigScope[]
}

export interface BulkImportScopeInfo {
  scope: WebUiConfigScope
  steps: PathStep[] | null
  xpath: string | null
}

export type BulkImportErrorCode =
  | 'empty'
  | 'doctype'
  | 'malformed'
  | 'root'
  | 'no-entries'
  | 'entry-name'
  | 'duplicate-name'

export class BulkImportError extends Error {
  readonly code: BulkImportErrorCode
  readonly detail?: string

  constructor(code: BulkImportErrorCode, detail?: string) {
    super(detail ?? code)
    this.name = 'BulkImportError'
    this.code = code
    this.detail = detail
  }
}

/** Map a classic route to the Objects/Policies page it represents. */
export function resolveBulkImportPage(route: Route | string): BulkImportPageInfo | null {
  let pageId: string | null = null
  if (isWebUiRoute(route)) {
    pageId = pageIdFromWebUiRoute(route)
  } else if (Object.prototype.hasOwnProperty.call(LEGACY_ROUTE_PAGES, route)) {
    pageId = LEGACY_ROUTE_PAGES[route] ?? null
  }
  if (!pageId) return null
  if (!pageId.startsWith('objects/') && !pageId.startsWith('policies/')) return null
  const page = findWebUiPage(pageId)
  if (!page || !page.scopes || page.scopes.length === 0) return null
  return { pageId, page, scopes: page.scopes }
}

/** Resolve one scope's collection XPath (e.g. `.../vsys/entry[@name='vsys1']/address`). */
export function describeBulkScope(scope: WebUiConfigScope, vsys: string): BulkImportScopeInfo {
  const steps = schemaPathToSteps(scope.schema, vsys)
  return { scope, steps, xpath: steps ? buildXPath(steps) : null }
}

export function scopeLabel(scope: WebUiConfigScope, isEnglish: boolean): string {
  return isEnglish ? scope.label : scope.labelZh || scope.label
}

/* -------------------------------------------------------------------------- */
/* XML parsing                                                                */
/* -------------------------------------------------------------------------- */

const XML_PARSER_OPTIONS = {
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  cdataPropName: '#cdata'
} as const

type OrderedNode = Record<string, unknown>

function elementTag(node: OrderedNode): string | null {
  for (const key of Object.keys(node)) {
    if (key === ':@' || key.startsWith('#')) continue
    return key
  }
  return null
}

function nodeText(node: OrderedNode): string {
  const text: string[] = []
  for (const [key, value] of Object.entries(node)) {
    if (key === '#text') {
      text.push(typeof value === 'string' ? value : '')
    } else if (key === '#cdata' && Array.isArray(value)) {
      for (const part of value) {
        if (part && typeof part === 'object' && '#text' in (part as Record<string, unknown>)) {
          const raw = (part as Record<string, unknown>)['#text']
          if (typeof raw === 'string') text.push(raw)
        }
      }
    }
  }
  return text.join('')
}

function orderedToElement(node: OrderedNode): XmlElement | null {
  const tag = elementTag(node)
  if (!tag) return null
  const rawAttributes = node[':@']
  const attributes: Record<string, string> = {}
  if (rawAttributes && typeof rawAttributes === 'object' && !Array.isArray(rawAttributes)) {
    for (const [key, value] of Object.entries(rawAttributes as Record<string, unknown>)) {
      if (typeof value === 'string') attributes[key] = value
    }
  }
  const children: XmlElement[] = []
  let text = ''
  const rawChildren = node[tag]
  if (Array.isArray(rawChildren)) {
    for (const child of rawChildren) {
      if (!child || typeof child !== 'object' || Array.isArray(child)) continue
      const record = child as OrderedNode
      const childTag = elementTag(record)
      if (childTag) {
        const element = orderedToElement(record)
        if (element) children.push(element)
      } else {
        const part = nodeText(record)
        if (part) text += part
      }
    }
  }
  return { tag, attributes, children, text }
}

function elementsFromOrdered(children: unknown): Array<{ tag: string; element: XmlElement }> {
  if (!Array.isArray(children)) return []
  const result: Array<{ tag: string; element: XmlElement }> = []
  for (const child of children) {
    if (!child || typeof child !== 'object' || Array.isArray(child)) {
      throw new BulkImportError('root', 'unexpected text content')
    }
    const record = child as OrderedNode
    const tag = elementTag(record)
    if (!tag) {
      const text = nodeText(record)
      if (text.trim()) throw new BulkImportError('root', 'unexpected text content')
      continue
    }
    const element = orderedToElement(record)
    if (element) result.push({ tag, element })
  }
  return result
}

/**
 * Parse pasted XML into `<entry>` elements.
 *
 * Accepted forms:
 *   <entries><entry name="...">...</entry>...</entries>
 *   <entry name="...">...</entry>
 */
export function parseBulkEntries(input: string): XmlElement[] {
  const source = input.replace(/^\uFEFF/, '').trim()
  if (!source) throw new BulkImportError('empty')
  if (/<\s*!\s*(?:DOCTYPE|ENTITY)\b/i.test(source)) throw new BulkImportError('doctype')
  // XML declarations are allowed, but a fragment is expected; strip a leading one.
  const withoutDeclaration = source.replace(/^\s*<\?xml[^>]*\?>\s*/i, '')
  if (!withoutDeclaration) throw new BulkImportError('empty')

  const validation = XMLValidator.validate(withoutDeclaration)
  if (validation !== true) {
    const detail = validation?.err ? `${validation.err.msg} (line ${validation.err.line}, col ${validation.err.col})` : undefined
    throw new BulkImportError('malformed', detail)
  }

  let parsed: unknown
  try {
    parsed = new XMLParser(XML_PARSER_OPTIONS).parse(withoutDeclaration)
  } catch (error) {
    throw new BulkImportError('malformed', error instanceof Error ? error.message : undefined)
  }
  if (!Array.isArray(parsed)) throw new BulkImportError('malformed')

  const roots = elementsFromOrdered(parsed)
  if (roots.length !== 1) throw new BulkImportError('root')

  const root = roots[0]
  let entryElements: XmlElement[]
  if (root.tag === 'entries') {
    if (root.element.text.trim()) throw new BulkImportError('root', 'unexpected text inside <entries>')
    entryElements = root.element.children
    if (entryElements.length === 0) throw new BulkImportError('no-entries')
    for (const element of entryElements) {
      if (element.tag !== 'entry') throw new BulkImportError('root', `unexpected <${element.tag}> inside <entries>`)
    }
  } else if (root.tag === 'entry') {
    entryElements = [root.element]
  } else {
    throw new BulkImportError('root', `unexpected <${root.tag}> root element`)
  }

  const seen = new Set<string>()
  const entries: XmlElement[] = []
  for (const element of entryElements) {
    const rawName = element.attributes.name ?? ''
    const name = rawName.trim()
    if (!name) throw new BulkImportError('entry-name')
    const key = name.toLowerCase()
    if (seen.has(key)) throw new BulkImportError('duplicate-name', name)
    seen.add(key)
    element.attributes.name = name
    entries.push(element)
  }
  return entries
}

/** Serialize one imported entry for `executeRawApi({ action: 'set' })`. */
export function serializeBulkEntry(entry: XmlElement): string {
  // Re-use the config schema serializer so escaping matches the rest of the app.
  // Imported entries preserve unknown attributes and child elements verbatim.
  return serializeElement(entry)
}

/* -------------------------------------------------------------------------- */
/* Schema-driven examples                                                     */
/* -------------------------------------------------------------------------- */

let schemaPromise: Promise<SchemaNode | null> | null = null

/** Load the local PAN-OS schema snapshot lazily (only when an example opens). */
export function loadPanosSchema(): Promise<SchemaNode | null> {
  if (!schemaPromise) {
    schemaPromise = import('../assets/panos-schema.json')
      .then((module) => {
        const data: unknown = (module as { default?: unknown }).default ?? module
        const record = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null
        return asSchemaNode(record) ?? null
      })
      .catch(() => {
        schemaPromise = null
        return null
      })
  }
  return schemaPromise
}

export function resolveScopeEntrySchema(schemaRoot: SchemaNode | null, scope: WebUiConfigScope, vsys: string): SchemaNode | null {
  if (!schemaRoot) return null
  const steps = schemaPathToSteps(scope.schema, vsys)
  if (!steps) return null
  const collection = resolveSchemaPath(schemaRoot, steps)
  if (!collection) return null
  return getArrayEntrySchema(collection)
}

interface SchemaUnit {
  key: string
  node: SchemaNode
  required: boolean
  branches?: Array<{ key: string; node: SchemaNode }>
}

function schemaUnits(node: SchemaNode): SchemaUnit[] {
  const units: SchemaUnit[] = []
  for (const [key, value] of Object.entries(node)) {
    if (key === '@attr' || key === '@name') continue
    const child = asSchemaNode(value)
    if (!child || isHiddenNode(child)) continue
    if (key === 'choice' && isChoiceSchema(child)) {
      const branches = schemaChildList(child).filter(({ key: branchKey }) => !branchKey.startsWith('@'))
      if (branches.length > 0) units.push({ key, node: child, required: isRequiredNode(child), branches })
      continue
    }
    units.push({ key, node: child, required: isRequiredNode(child) })
  }
  return units
}

interface ExampleContext {
  isEnglish: boolean
  vsys: string
  depth: number
}

const OPTIONAL_EXAMPLE_KEYS = new Set(['description', 'comments', 'comment', 'tag', 'color'])
const WEEKDAYS = new Set(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'])

function isWeekday(key: string): boolean {
  return WEEKDAYS.has(key)
}

function sampleLeafText(key: string, parentKey: string | undefined, node: SchemaNode, context: ExampleContext): string {
  const attr = attrOf(node)
  if (isSensitiveName(key)) return 'CHANGE-ME'
  if (attr.default !== undefined && attr.default !== '') return attr.default
  if (Array.isArray(attr.enum) && attr.enum.length > 0) return attr.enum[0].value
  const type = attr.type
  if (type === 'bool') return 'no'
  if (type === 'ipspec') return '10.0.0.0/24'
  if (type === 'iprangespec') return '10.0.0.1-10.0.0.10'
  if (type === 'ipdiscontmask') return '10.0.0.0/255.255.255.0'
  if (type === 'rangelistspec') return '8080'
  if (type === 'rangedint' || type === 'int' || type === 'integer' || type === 'uint') return attr.min && /^\d+$/.test(attr.min) ? attr.min : '1'
  if (type === 'float' || type === 'percentage') return '0'
  if (parentKey && isWeekday(parentKey)) return '09:00-17:00'
  switch (key) {
    case 'description':
    case 'comment':
    case 'comments':
      return context.isEnglish ? 'Example description' : '示例描述'
    case 'color':
      return 'color1'
    case 'category':
    case 'subcategory':
      return 'general-business'
    case 'technology':
      return 'browser-based'
    case 'filter':
      return 'tag example'
    case 'threatname':
      return 'Example Threat'
    case 'url':
      return 'https://example.com/example-list.txt'
    case 'match':
      return 'example'
    case 'severity':
      return 'medium'
    case 'direction':
      return 'client-to-server'
    case 'path-quality-profile':
      return 'example-path-quality'
    case 'application':
      return 'web-browsing'
    case 'latitude':
      return '37.7749'
    case 'longitude':
      return '-122.4194'
    case 'interface':
      return 'ethernet1/1'
    case 'timeout':
      return '3600'
    case 'members':
      return 'example-member'
    default:
      return 'example'
  }
}

function memberSampleText(parentKey: string, memberNode: SchemaNode | null, context: ExampleContext): string {
  if (memberNode) {
    const attr = attrOf(memberNode)
    if (attr.default !== undefined && attr.default !== '') return attr.default
    if (Array.isArray(attr.enum) && attr.enum.length > 0) return attr.enum[0].value
    if (attr.type === 'ipspec') return '10.0.0.0/24'
  }
  if (isWeekday(parentKey)) return '09:00-17:00'
  switch (parentKey) {
    case 'from':
    case 'to':
    case 'source':
    case 'source-user':
    case 'destination':
    case 'source-hip':
    case 'destination-hip':
    case 'category':
    case 'application':
      return 'any'
    case 'service':
      return 'application-default'
    case 'members':
      return 'example-member'
    case 'tag':
      return 'example-tag'
    default:
      return 'example'
  }
}

function buildField(key: string, node: SchemaNode, context: ExampleContext, force: boolean): XmlElement | null {
  if (!force || context.depth > 10) return null
  const type = nodeTypeOf(node)
  if (type === 'choice') {
    const branches = schemaChildList(node).filter(({ key: branchKey }) => !branchKey.startsWith('@'))
    const branch = branches[0]
    if (!branch) return null
    return buildField(branch.key, branch.node, { ...context, depth: context.depth + 1 }, true)
  }
  if (type === 'union') {
    const branches = schemaChildList(node).filter(({ key: branchKey }) => !branchKey.startsWith('@'))
    const defaultBranch = attrOf(node).default
    const branch = branches.find((item) => item.key === defaultBranch) ?? branches[0]
    if (!branch) return emptyElement(key)
    const wrapper = emptyElement(key)
    const branchElement = buildField(branch.key, branch.node, { ...context, depth: context.depth + 1 }, true)
    if (branchElement) wrapper.children.push(branchElement)
    return wrapper
  }
  if (type === 'array') {
    const wrapper = emptyElement(key)
    const entryNode = getArrayEntrySchema(node)
    const memberNode = getArrayMemberSchema(node)
    if (entryNode) {
      wrapper.children.push(buildEntry(entryNode, 'example-1', context))
    } else if (memberNode) {
      const member = emptyElement('member')
      member.text = memberSampleText(key, memberNode, context)
      wrapper.children.push(member)
    }
    return wrapper
  }
  if (type === 'sequence') {
    const element = emptyElement(key)
    const units = schemaUnits(node)
    let added = 0
    for (const unit of units) {
      if (!unit.required && !(OPTIONAL_EXAMPLE_KEYS.has(unit.key) && unit.key !== 'choice')) continue
      const child = buildUnit(unit, context)
      if (child) {
        element.children.push(child)
        added += 1
      }
    }
    if (added === 0) {
      const fallback = units[0]
      if (fallback) {
        const child = buildUnit(fallback, context)
        if (child) element.children.push(child)
      }
    }
    return element
  }
  // Leaf / attr-req (without a name attribute) becomes an element with sample text.
  const element = emptyElement(key)
  element.text = sampleLeafText(key, undefined, node, context)
  return element
}

function buildUnit(unit: SchemaUnit, context: ExampleContext): XmlElement | null {
  if (unit.branches && unit.branches.length > 0) {
    const defaultBranch = attrOf(unit.node).default
    const branch = unit.branches.find((item) => item.key === defaultBranch) ?? unit.branches[0]
    return buildField(branch.key, branch.node, { ...context, depth: context.depth + 1 }, true)
  }
  return buildField(unit.key, unit.node, context, true)
}

function buildEntry(entryNode: SchemaNode, name: string, context: ExampleContext): XmlElement {
  const entry = emptyElement('entry', { name })
  const units = schemaUnits(entryNode)
  let added = 0
  for (const unit of units) {
    if (!unit.required && !(OPTIONAL_EXAMPLE_KEYS.has(unit.key) && unit.key !== 'choice')) continue
    const child = buildUnit(unit, context)
    if (child) {
      entry.children.push(child)
      added += 1
    }
  }
  if (added === 0) {
    const fallback = units[0]
    if (fallback) {
      const child = buildUnit(fallback, context)
      if (child) entry.children.push(child)
    }
  }
  return entry
}

function generateSchemaExample(entryNode: SchemaNode, isEnglish: boolean, vsys: string): string {
  const context: ExampleContext = { isEnglish, vsys, depth: 0 }
  const first = buildEntry(entryNode, 'example-1', context)
  const second = buildEntry(entryNode, 'example-2', context)
  return `<entries>\n  ${serializeBulkEntry(first)}\n  ${serializeBulkEntry(second)}\n</entries>`
}

export interface BulkImportFieldSummary {
  required: string[]
  optional: string[]
}

/** Required/optional top-level field names for the example dialog. */
export function summarizeScopeFields(entryNode: SchemaNode | null): BulkImportFieldSummary {
  const required: string[] = []
  const optional: string[] = []
  if (!entryNode) return { required, optional }
  for (const unit of schemaUnits(entryNode)) {
    const label = unit.branches && unit.branches.length > 0
      ? unit.branches.map((branch) => branch.key).join(' | ')
      : unit.key
    if (unit.required) required.push(label)
    else optional.push(label)
  }
  return { required, optional }
}

export interface BulkImportExample {
  xml: string
  source: 'curated' | 'schema'
  fields: BulkImportFieldSummary
}

/* Per-page curated examples for common Objects/Policies pages. They use
 * placeholder names/values only and never real saved configuration. */
const CURATED_EXAMPLES: Record<string, string> = {
  'objects/addresses|devices.entry.vsys.entry.address': `<entries>
  <entry name="example-web-server">
    <ip-netmask>10.0.0.10/32</ip-netmask>
    <description>Example web server</description>
    <tag><member>web</member></tag>
  </entry>
  <entry name="example-db-server">
    <ip-netmask>10.0.0.20/32</ip-netmask>
    <description>Example database server</description>
  </entry>
</entries>`,
  'objects/address-groups|devices.entry.vsys.entry.address-group': `<entries>
  <entry name="example-web-servers">
    <static>
      <member>example-web-server</member>
      <member>example-web-server-2</member>
    </static>
    <description>Example static address group</description>
  </entry>
  <entry name="example-tagged-servers">
    <dynamic>
      <filter>tag example</filter>
    </dynamic>
  </entry>
</entries>`,
  'objects/services|devices.entry.vsys.entry.service': `<entries>
  <entry name="example-web-8080">
    <protocol>
      <tcp>
        <port>8080</port>
      </tcp>
    </protocol>
    <description>Example TCP service</description>
  </entry>
  <entry name="example-dns-udp">
    <protocol>
      <udp>
        <port>53</port>
      </udp>
    </protocol>
  </entry>
</entries>`,
  'objects/service-groups|devices.entry.vsys.entry.service-group': `<entries>
  <entry name="example-web-services">
    <members>
      <member>example-web-8080</member>
      <member>example-dns-udp</member>
    </members>
  </entry>
</entries>`,
  'objects/tags|devices.entry.vsys.entry.tag': `<entries>
  <entry name="example-tag">
    <color>color1</color>
    <comments>Example tag</comments>
  </entry>
</entries>`,
  'objects/regions|devices.entry.vsys.entry.region': `<entries>
  <entry name="example-region">
    <geo-location>
      <latitude>37.7749</latitude>
      <longitude>-122.4194</longitude>
    </geo-location>
  </entry>
</entries>`,
  'objects/schedules|devices.entry.vsys.entry.schedule': `<entries>
  <entry name="example-business-hours">
    <schedule-type>
      <recurring>
        <weekly>
          <monday><member>09:00-17:00</member></monday>
          <tuesday><member>09:00-17:00</member></tuesday>
          <wednesday><member>09:00-17:00</member></wednesday>
          <thursday><member>09:00-17:00</member></thursday>
          <friday><member>09:00-17:00</member></friday>
        </weekly>
      </recurring>
    </schedule-type>
  </entry>
</entries>`,
  'objects/application-groups|devices.entry.vsys.entry.application-group': `<entries>
  <entry name="example-app-group">
    <members>
      <member>web-browsing</member>
      <member>ssl</member>
    </members>
  </entry>
</entries>`,
  'objects/dynamic-user-groups|devices.entry.vsys.entry.dynamic-user-group': `<entries>
  <entry name="example-dynamic-group">
    <filter>'example-user' and 'example-tag'</filter>
    <description>Example dynamic user group</description>
  </entry>
</entries>`,
  'objects/dynamic-block-lists|devices.entry.vsys.entry.external-list': `<entries>
  <entry name="example-block-list">
    <type>
      <ip>
        <url>https://example.com/example-blocklist.txt</url>
        <recurring>
          <daily><at>01:00</at></daily>
        </recurring>
      </ip>
    </type>
  </entry>
</entries>`,
  'policies/security-rulebase|devices.entry.vsys.entry.rulebase.security.rules': `<entries>
  <entry name="example-allow-web">
    <from><member>trust</member></from>
    <to><member>untrust</member></to>
    <source><member>any</member></source>
    <destination><member>any</member></destination>
    <service><member>application-default</member></service>
    <application><member>web-browsing</member></application>
    <action>allow</action>
    <description>Example security rule</description>
  </entry>
  <entry name="example-deny-app">
    <from><member>trust</member></from>
    <to><member>untrust</member></to>
    <source><member>any</member></source>
    <destination><member>any</member></destination>
    <service><member>application-default</member></service>
    <application><member>any</member></application>
    <action>deny</action>
  </entry>
</entries>`,
  'policies/security-rulebase|devices.entry.vsys.entry.rulebase.default-security-rules.rules': `<entries>
  <entry name="example-default-rule">
    <action>allow</action>
  </entry>
</entries>`,
  'policies/nat-rulebase|devices.entry.vsys.entry.rulebase.nat.rules': `<entries>
  <entry name="example-outbound-nat">
    <from><member>trust</member></from>
    <to><member>untrust</member></to>
    <source><member>10.0.0.0/24</member></source>
    <destination><member>any</member></destination>
    <service>any</service>
    <source-translation>
      <dynamic-ip-and-port>
        <interface-address>
          <interface>ethernet1/1</interface>
          <ip>192.0.2.10</ip>
        </interface-address>
      </dynamic-ip-and-port>
    </source-translation>
  </entry>
</entries>`,
  'policies/pbf-rulebase|devices.entry.vsys.entry.rulebase.pbf.rules': `<entries>
  <entry name="example-pbf-rule">
    <from><member>trust</member></from>
    <source><member>10.0.0.0/24</member></source>
    <destination><member>any</member></destination>
    <service><member>any</member></service>
    <action>
      <forward>
        <egress-interface>ethernet1/2</egress-interface>
        <nexthop>
          <ip-address>192.0.2.1</ip-address>
        </nexthop>
      </forward>
    </action>
  </entry>
</entries>`,
  'objects/decryption/decryption-profile|devices.entry.vsys.entry.profiles.decryption': `<entries>
  <entry name="example-decryption-profile">
    <ssl-forward-proxy>
      <block-expired-certificate>yes</block-expired-certificate>
      <block-untrusted-issuer>yes</block-untrusted-issuer>
    </ssl-forward-proxy>
  </entry>
</entries>`,
  'policies/ssl-decryption-rulebase|devices.entry.vsys.entry.rulebase.decryption.rules': `<entries>
  <entry name="example-no-decrypt">
    <from><member>trust</member></from>
    <to><member>untrust</member></to>
    <source><member>any</member></source>
    <destination><member>any</member></destination>
    <action>no-decrypt</action>
  </entry>
  <entry name="example-decrypt-web">
    <from><member>trust</member></from>
    <to><member>untrust</member></to>
    <source><member>any</member></source>
    <destination><member>any</member></destination>
    <action>decrypt</action>
    <type>
      <ssl-forward-proxy/>
    </type>
  </entry>
</entries>`,
  'objects/global-protect/hip-profiles|devices.entry.vsys.entry.profiles.hip-profiles': `<entries>
  <entry name="example-hip-profile">
    <match>example-hip-object</match>
  </entry>
</entries>`,
  'objects/authentication|devices.entry.vsys.entry.authentication-object': `<entries>
  <entry name="example-auth-enforcement">
    <authentication-method>web-form</authentication-method>
  </entry>
</entries>`,
  'objects/authentication|shared.authentication-object': `<entries>
  <entry name="example-auth-enforcement">
    <authentication-method>web-form</authentication-method>
  </entry>
</entries>`,
  'objects/application-filters|devices.entry.vsys.entry.application-filter': `<entries>
  <entry name="example-app-filter">
    <category><member>general-business</member></category>
    <technology><member>browser-based</member></technology>
    <risk><member>1</member><member>2</member></risk>
  </entry>
</entries>`,
  'objects/devices|devices.entry.vsys.entry.device-object': `<entries>
  <entry name="example-device">
    <description>Example device object</description>
    <category><member>computer</member></category>
    <osfamily><member>Linux</member></osfamily>
    <vendor><member>Example Vendor</member></vendor>
  </entry>
</entries>`,
  'objects/global-protect/hip-objects|devices.entry.vsys.entry.profiles.hip-objects': `<entries>
  <entry name="example-hip-object">
    <description>Example HIP object</description>
    <host-info>
      <criteria>
        <domain><is>example.local</is></domain>
        <managed>yes</managed>
      </criteria>
    </host-info>
  </entry>
</entries>`,
  'objects/security-profile-groups|devices.entry.vsys.entry.profile-group': `<entries>
  <entry name="example-profile-group">
    <virus><member>example-antivirus</member></virus>
    <spyware><member>example-anti-spyware</member></spyware>
    <vulnerability><member>example-vulnerability</member></vulnerability>
    <url-filtering><member>example-url-filtering</member></url-filtering>
    <file-blocking><member>example-file-blocking</member></file-blocking>
  </entry>
</entries>`,
  'objects/log-forwarding|shared.log-settings.profiles': `<entries>
  <entry name="example-log-forwarding">
    <description>Example log forwarding profile</description>
    <match-list>
      <entry name="traffic">
        <log-type>traffic</log-type>
        <filter>(action eq allow)</filter>
        <send-syslog><member>example-syslog</member></send-syslog>
      </entry>
    </match-list>
  </entry>
</entries>`,
  'policies/authentication-rulebase|devices.entry.vsys.entry.rulebase.authentication.rules': `<entries>
  <entry name="example-auth-rule">
    <from><member>trust</member></from>
    <to><member>untrust</member></to>
    <source><member>any</member></source>
    <destination><member>any</member></destination>
    <service><member>service-http</member></service>
    <authentication-enforcement>example-auth-enforcement</authentication-enforcement>
  </entry>
</entries>`,
  'objects/security-profiles/antivirus|devices.entry.vsys.entry.profiles.virus': `<entries>
  <entry name="example-antivirus">
    <description>Example antivirus profile</description>
    <decoder>
      <entry name="http"><action>default</action></entry>
      <entry name="smtp"><action>default</action></entry>
    </decoder>
  </entry>
</entries>`,
  'objects/security-profiles/anti-spyware|devices.entry.vsys.entry.profiles.spyware': `<entries>
  <entry name="example-anti-spyware">
    <description>Example anti-spyware profile</description>
    <rules>
      <entry name="example-rule">
        <threat-name>any</threat-name>
        <category>any</category>
        <severity><member>critical</member><member>high</member></severity>
        <action><default/></action>
        <packet-capture>single-packet</packet-capture>
      </entry>
    </rules>
  </entry>
</entries>`,
  'objects/security-profiles/vulnerability-protection|devices.entry.vsys.entry.profiles.vulnerability': `<entries>
  <entry name="example-vulnerability">
    <description>Example vulnerability protection profile</description>
    <rules>
      <entry name="example-rule">
        <threat-name>any</threat-name>
        <severity><member>critical</member><member>high</member></severity>
        <category>any</category>
        <host>any</host>
        <action><default/></action>
      </entry>
    </rules>
  </entry>
</entries>`,
  'objects/security-profiles/url-filtering|devices.entry.vsys.entry.profiles.url-filtering': `<entries>
  <entry name="example-url-filtering">
    <description>Example URL filtering profile</description>
    <block><member>malware</member><member>phishing</member></block>
    <alert><member>social-networking</member></alert>
    <override><member>online-storage-and-backup</member></override>
  </entry>
</entries>`,
  'objects/security-profiles/file-blocking|devices.entry.vsys.entry.profiles.file-blocking': `<entries>
  <entry name="example-file-blocking">
    <description>Example file blocking profile</description>
    <rules>
      <entry name="block-executables">
        <application><member>any</member></application>
        <file-type><member>exe</member></file-type>
        <direction>both</direction>
        <action>block</action>
      </entry>
    </rules>
  </entry>
</entries>`,
  'objects/security-profiles/wildfire-analysis|devices.entry.vsys.entry.profiles.wildfire-analysis': `<entries>
  <entry name="example-wildfire">
    <description>Example WildFire analysis profile</description>
    <rules>
      <entry name="submit-all">
        <application><member>any</member></application>
        <file-type><member>any</member></file-type>
        <direction>both</direction>
        <analysis>public-cloud</analysis>
      </entry>
    </rules>
  </entry>
</entries>`,
  'objects/security-profiles/data-filtering|devices.entry.vsys.entry.profiles.data-filtering': `<entries>
  <entry name="example-data-filtering">
    <description>Example data filtering profile</description>
    <rules>
      <entry name="example-rule">
        <data-object>any</data-object>
        <application><member>any</member></application>
        <file-type><member>any</member></file-type>
        <direction>both</direction>
        <alert-threshold>1</alert-threshold>
        <block-threshold>1</block-threshold>
      </entry>
    </rules>
  </entry>
</entries>`,
  'objects/security-profiles/dos-protection|devices.entry.vsys.entry.profiles.dos-protection': `<entries>
  <entry name="example-dos-profile">
    <type>aggregate</type>
    <description>Example DoS protection profile</description>
    <flood>
      <tcp-syn>
        <red>
          <alarm-rate>10000</alarm-rate>
          <activate-rate>10000</activate-rate>
          <maximal-rate>40000</maximal-rate>
        </red>
      </tcp-syn>
    </flood>
  </entry>
</entries>`,
  'objects/security-profiles/gtp-protection|devices.entry.vsys.entry.profiles.gtp': `<entries>
  <entry name="example-gtp-profile">
    <description>Example mobile network protection profile</description>
    <gtp-inspection>
      <gtp-u>
        <validity-checks>
          <action>block</action>
          <unknown-message>yes</unknown-message>
        </validity-checks>
      </gtp-u>
    </gtp-inspection>
  </entry>
</entries>`,
  'objects/security-profiles/sctp-protection|devices.entry.vsys.entry.profiles.sctp': `<entries>
  <entry name="example-sctp-profile">
    <description>Example SCTP protection profile</description>
    <sctp-inspection>
      <validity-checks>
        <unknown-chunk>block</unknown-chunk>
      </validity-checks>
    </sctp-inspection>
  </entry>
</entries>`
}

/**
 * Build a page/scope example. Curated examples cover common pages; every other
 * scope (and any scope whose schema cannot be resolved) falls back to a
 * generated entry built from the PAN-OS schema.
 */
export function buildBulkImportExample(options: {
  pageId: string
  scope: WebUiConfigScope
  vsys: string
  isEnglish: boolean
  schemaRoot: SchemaNode | null
}): BulkImportExample {
  const entryNode = resolveScopeEntrySchema(options.schemaRoot, options.scope, options.vsys)
  const fields = summarizeScopeFields(entryNode)
  const curated = CURATED_EXAMPLES[`${options.pageId}|${options.scope.schema}`]
  if (curated) return { xml: curated, source: 'curated', fields }
  if (entryNode) return { xml: generateSchemaExample(entryNode, options.isEnglish, options.vsys), source: 'schema', fields }
  return {
    xml: options.isEnglish
      ? '<!-- Schema is unavailable. Use <entries><entry name="example">...</entry></entries>. -->'
      : '<!-- 架构不可用。请使用 <entries><entry name="example">...</entry></entries>。 -->',
    source: 'schema',
    fields
  }
}

/** Field order/label helper used by the import dialog's scope selector. */
export function scopeCollectionPath(scope: WebUiConfigScope, vsys: string): string | null {
  return describeBulkScope(scope, vsys).xpath
}
