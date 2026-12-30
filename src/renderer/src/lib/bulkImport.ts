import { XMLParser, XMLValidator } from 'fast-xml-parser'
import type { Route } from './app-context'
import { messageOf } from './api'
import {
  asSchemaNode,
  attrOf,
  buildXPath,
  emptyElement,
  getArrayEntrySchema,
  getArrayMemberSchema,
  isChoiceSchema,
  isHiddenNode,
  isLeafSchema,
  isRequiredNode,
  isSensitiveName,
  isUnionSchema,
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
 * Classic Objects/Policies bulk import. CSV is the primary format; the
 * original XML parser stays available for backward compatibility.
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
  | 'csv-syntax'
  | 'missing-name'
  | 'duplicate-column'
  | 'unknown-column'
  | 'invalid-column'
  | 'row-width'
  | 'schema-unavailable'
  | 'branch-conflict'
  | 'array-index'
  | 'invalid-value'
  | 'nested-name'

export interface BulkImportErrorContext {
  /** 1-based CSV record number, counting the header as row 1. */
  row?: number
  /** CSV header (or nested path) that caused the error. */
  column?: string
}

export class BulkImportError extends Error {
  readonly code: BulkImportErrorCode
  readonly detail?: string
  readonly row?: number
  readonly column?: string

  constructor(code: BulkImportErrorCode, detail?: string, context?: BulkImportErrorContext) {
    super(detail ?? code)
    this.name = 'BulkImportError'
    this.code = code
    this.detail = detail
    this.row = context?.row
    this.column = context?.column
  }
}

/**
 * CSV is the primary bulk import format. XML used to be the only format, so
 * pasted XML that starts with `<` is still accepted as an undocumented legacy
 * fallback. Callers that want to mirror that behavior (for example the native
 * provider) can use this predicate; new UI should present CSV only.
 */
export function isLegacyXmlBulkImportInput(input: string): boolean {
  return input.replace(/^\uFEFF/, '').trimStart().startsWith('<')
}

/** Localized, user-facing message for every bulk import error. */
export function bulkImportErrorMessage(error: unknown, isEnglish: boolean): string {
  if (error instanceof BulkImportError) {
    switch (error.code) {
      case 'empty':
        return isEnglish
          ? 'Paste CSV rows first; the first row must be a header with a "name" column.'
          : '请先粘贴 CSV 内容；第一行必须是包含 name 列的表头。'
      case 'doctype':
        return isEnglish ? 'DOCTYPE and ENTITY declarations are not allowed.' : '不允许使用 DOCTYPE 或 ENTITY 声明。'
      case 'malformed':
        return isEnglish
          ? `Malformed XML${error.detail ? `: ${error.detail}` : '.'}`
          : `XML 格式错误${error.detail ? `：${error.detail}` : '。'}`
      case 'root':
        return isEnglish
          ? `Expected <entries> or a single <entry> root${error.detail ? ` (${error.detail})` : '.'}`
          : `根元素必须为 <entries> 或单个 <entry>${error.detail ? `（${error.detail}）` : '。'}`
      case 'no-entries':
        return isEnglish ? 'The input does not contain any entries.' : '输入中没有任何条目。'
      case 'entry-name':
        return isEnglish ? 'Every entry needs a non-empty name.' : '每个条目都必须有非空名称。'
      case 'duplicate-name':
        return isEnglish
          ? `Duplicate entry name${error.detail ? ` “${error.detail}”` : ''}. Each name may appear only once.`
          : `条目名称重复${error.detail ? `“${error.detail}”` : ''}，每个名称只能出现一次。`
      case 'csv-syntax':
        return isEnglish
          ? `Malformed CSV${error.detail ? `: ${error.detail}` : '.'}`
          : `CSV 格式错误${error.detail ? `：${error.detail}` : '。'}`
      case 'missing-name':
        return isEnglish
          ? (error.detail ?? 'The first CSV row must be a header that includes a "name" column.')
          : `CSV 表头必须包含 name 列。${error.detail ?? ''}`
      case 'duplicate-column':
        return isEnglish ? (error.detail ?? 'Duplicate CSV column.') : `CSV 列重复。${error.detail ?? ''}`
      case 'unknown-column':
        return isEnglish ? (error.detail ?? 'Unknown CSV column.') : `CSV 列无法识别。${error.detail ?? ''}`
      case 'invalid-column':
        return isEnglish ? (error.detail ?? 'Invalid CSV column.') : `CSV 列无效。${error.detail ?? ''}`
      case 'row-width':
        return isEnglish
          ? (error.detail ?? 'A CSV row has too many cells.')
          : `CSV 行列数多于表头。${error.detail ?? ''}`
      case 'schema-unavailable':
        return isEnglish
          ? 'CSV import requires the local PAN-OS schema, which is unavailable for the selected page and scope.'
          : 'CSV 导入需要当前页面与作用域的本地 PAN-OS 架构，但该架构不可用。'
      case 'branch-conflict':
        return isEnglish ? (error.detail ?? 'Conflicting choice branches.') : `CSV 分支冲突。${error.detail ?? ''}`
      case 'array-index':
        return isEnglish ? (error.detail ?? 'Invalid array index.') : `CSV 数组索引无效。${error.detail ?? ''}`
      case 'invalid-value':
        return isEnglish ? (error.detail ?? 'Invalid CSV value.') : `CSV 单元格值无效。${error.detail ?? ''}`
      case 'nested-name':
        return isEnglish
          ? (error.detail ?? 'A nested entry is missing its name.')
          : `嵌套条目缺少名称。${error.detail ?? ''}`
      default:
        return isEnglish ? 'Invalid import input.' : '导入输入无效。'
    }
  }
  return messageOf(error)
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
/* CSV parsing                                                                */
/* -------------------------------------------------------------------------- */

/**
 * CSV is the primary bulk import format. One data row maps to one top-level
 * `<entry>`; the header names the fields using XML paths (choice wrappers are
 * transparent because the branch tag is the real XML element). The same
 * module is reused by the native provider, so everything here is pure and
 * schema-driven.
 */

const CSV_NAME_COLUMN = 'name'
const CSV_NAME_ATTRIBUTE = '@name'

export interface BulkCsvRow {
  /** 1-based record number in the input, counting the header as row 1. */
  row: number
  cells: string[]
}

export interface BulkCsvTable {
  header: string[]
  /** 1-based record number of the header row. */
  headerRow: number
  rows: BulkCsvRow[]
}

function isCsvNewline(char: string): boolean {
  return char === '\n' || char === '\r'
}

function currentCsvRow(recordNumber: number): number {
  return recordNumber + 1
}

/**
 * Parse RFC 4180 CSV into a header and data rows.
 *
 * Handles a UTF-8 BOM, CRLF/CR/LF, quoted fields with doubled quotes and
 * embedded newlines, trailing newlines and blank rows. Empty header cells and
 * duplicate headers are rejected, as are rows with more cells than the header.
 */
export function parseCsvTable(input: string): BulkCsvTable {
  const source = input.replace(/^\uFEFF/, '')
  if (!source.trim()) throw new BulkImportError('empty')

  const records: BulkCsvRow[] = []
  let fields: string[] = []
  let field = ''
  let inQuotes = false
  let afterQuote = false
  let recordTouched = false
  let recordNumber = 0
  let index = 0

  const finishRecord = (): void => {
    recordNumber += 1
    fields.push(field)
    const blank = fields.every((cell) => cell.trim() === '')
    if (!blank) records.push({ row: recordNumber, cells: fields })
    fields = []
    field = ''
    afterQuote = false
    recordTouched = false
  }

  while (index < source.length) {
    const char = source[index]
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"'
          index += 2
          continue
        }
        inQuotes = false
        afterQuote = true
        index += 1
        continue
      }
      if (char === '\r') {
        // Normalize CRLF and bare CR inside quoted fields to LF.
        field += '\n'
        index += source[index + 1] === '\n' ? 2 : 1
        continue
      }
      field += char
      index += 1
      continue
    }
    if (afterQuote) {
      if (char === ',') {
        fields.push(field)
        field = ''
        afterQuote = false
        recordTouched = true
        index += 1
        continue
      }
      if (isCsvNewline(char)) {
        finishRecord()
        index += char === '\r' && source[index + 1] === '\n' ? 2 : 1
        continue
      }
      throw new BulkImportError(
        'csv-syntax',
        `Row ${currentCsvRow(recordNumber)}: unexpected character after a closing quote.`,
        { row: currentCsvRow(recordNumber) }
      )
    }
    if (char === '"') {
      if (field !== '') {
        throw new BulkImportError(
          'csv-syntax',
          `Row ${currentCsvRow(recordNumber)}: quote in an unquoted field. Wrap the whole field in quotes and double any inner quotes.`,
          { row: currentCsvRow(recordNumber) }
        )
      }
      inQuotes = true
      recordTouched = true
      index += 1
      continue
    }
    if (char === ',') {
      fields.push(field)
      field = ''
      recordTouched = true
      index += 1
      continue
    }
    if (isCsvNewline(char)) {
      finishRecord()
      index += char === '\r' && source[index + 1] === '\n' ? 2 : 1
      continue
    }
    field += char
    recordTouched = true
    index += 1
  }

  if (inQuotes) {
    throw new BulkImportError(
      'csv-syntax',
      `Row ${currentCsvRow(recordNumber)}: quoted field is not closed.`,
      { row: currentCsvRow(recordNumber) }
    )
  }
  if (recordTouched || fields.length > 0 || field !== '' || afterQuote) finishRecord()
  if (records.length === 0) throw new BulkImportError('empty')

  const headerRecord = records[0]
  const header = headerRecord.cells.map((cell) => cell.trim())
  if (header.some((cell) => cell === '')) {
    throw new BulkImportError('invalid-column', `Row ${headerRecord.row}: the header contains an empty column name.`, {
      row: headerRecord.row
    })
  }
  const seenHeader = new Set<string>()
  for (const column of header) {
    if (seenHeader.has(column)) {
      throw new BulkImportError(
        'duplicate-column',
        `Row ${headerRecord.row}: duplicate CSV column "${column}".`,
        { row: headerRecord.row, column }
      )
    }
    seenHeader.add(column)
  }
  for (const row of records.slice(1)) {
    if (row.cells.length > header.length) {
      throw new BulkImportError(
        'row-width',
        `Row ${row.row}: the row has ${row.cells.length} cells but the header has ${header.length} columns.`,
        { row: row.row }
      )
    }
  }
  return { header, headerRow: headerRecord.row, rows: records.slice(1) }
}

interface CsvPathSegment {
  key: string
  index: number | null
  attribute: boolean
}

interface CsvSchemaChild {
  node: SchemaNode
  viaChoice: boolean
  viaUnion: boolean
}

/** Resolve one CSV path step to a schema node while recording choice/union branches. */
function findCsvSchemaChild(parent: SchemaNode, key: string): CsvSchemaChild | null {
  if (key === 'choice') return null
  const direct = asSchemaNode(parent[key])
  if (direct && !isHiddenNode(direct)) {
    return { node: direct, viaChoice: false, viaUnion: isUnionSchema(parent) }
  }
  const choice = asSchemaNode(parent.choice)
  if (choice && isChoiceSchema(choice)) {
    const branch = asSchemaNode(choice[key])
    if (branch && !isHiddenNode(branch)) return { node: branch, viaChoice: true, viaUnion: false }
  }
  return null
}

/** True when a schema node contains at least one visible element child (choice branches included). */
function schemaHasCsvElementChildren(node: SchemaNode): boolean {
  for (const [key, value] of Object.entries(node)) {
    if (key === '@attr' || key.startsWith('@')) continue
    if (key === 'choice') {
      const choice = asSchemaNode(value)
      if (choice && isChoiceSchema(choice)) {
        const branches = schemaChildList(choice).filter(
          ({ key: branchKey }) => !branchKey.startsWith('@') && branchKey !== 'choice'
        )
        if (branches.length > 0) return true
      }
      continue
    }
    const child = asSchemaNode(value)
    if (child && !isHiddenNode(child)) return true
  }
  return false
}

function parseCsvColumnHeader(header: string): CsvPathSegment[] {
  const parts = header.split('.')
  if (parts.length === 0 || parts.some((part) => part === '')) {
    throw new BulkImportError('invalid-column', `Column "${header}": field paths cannot contain empty segments.`, {
      column: header
    })
  }
  return parts.map((part, partIndex) => {
    if (part === CSV_NAME_ATTRIBUTE) {
      if (partIndex !== parts.length - 1) {
        throw new BulkImportError(
          'invalid-column',
          `Column "${header}": "@name" may only be the last path segment.`,
          { column: header }
        )
      }
      return { key: part, index: null, attribute: true }
    }
    if (part.startsWith('@')) {
      throw new BulkImportError(
        'invalid-column',
        `Column "${header}": only "@name" is supported as an attribute; use the "name" column for the top-level entry name.`,
        { column: header }
      )
    }
    const match = /^([^[\]]+?)(?:\[(\d+)\])?$/.exec(part)
    if (!match) {
      throw new BulkImportError(
        'array-index',
        `Column "${header}": "${part}" is not a valid field path; array indexes must look like [0].`,
        { column: header }
      )
    }
    const key = match[1] ?? ''
    if (!key) {
      throw new BulkImportError('invalid-column', `Column "${header}": "${part}" has no field name.`, {
        column: header
      })
    }
    let arrayIndex: number | null = null
    if (match[2] !== undefined) {
      if (match[2].length > 1 && match[2].startsWith('0')) {
        throw new BulkImportError('array-index', `Column "${header}": array indexes must not have leading zeros.`, {
          column: header
        })
      }
      arrayIndex = Number(match[2])
      if (!Number.isSafeInteger(arrayIndex) || arrayIndex < 0) {
        throw new BulkImportError('array-index', `Column "${header}": invalid array index [${match[2]}].`, {
          column: header
        })
      }
    }
    return { key, index: arrayIndex, attribute: false }
  })
}

interface CsvBranchSelection {
  /** XML path of the element that owns the choice/union branch. */
  container: string
  kind: 'choice' | 'union'
  branch: string
}

interface CsvPlanStep {
  kind: 'field' | 'attribute'
  key: string
  index: number | null
  node: SchemaNode
  path: string
  arrayContainer?: string
  branch?: CsvBranchSelection
}

type CsvColumnTarget = 'leaf' | 'members' | 'presence' | 'name'

interface CsvColumnPlan {
  header: string
  columnIndex: number
  steps: CsvPlanStep[]
  target: CsvColumnTarget
  memberNode?: SchemaNode
}

/**
 * Resolve a CSV column header against the scope's entry schema. This validates
 * the path (including array-index usage) before any row values are applied.
 */
function buildCsvColumnPlan(header: string, columnIndex: number, entryNode: SchemaNode): CsvColumnPlan {
  const segments = parseCsvColumnHeader(header)
  const steps: CsvPlanStep[] = []
  let node = entryNode
  let xmlPath = ''
  let insideEntry = false

  for (let partIndex = 0; partIndex < segments.length; partIndex += 1) {
    const segment = segments[partIndex]
    const isLast = partIndex === segments.length - 1

    if (segment.attribute) {
      if (!isLast) {
        throw new BulkImportError('invalid-column', `Column "${header}": "@name" may only be the last path segment.`, {
          column: header
        })
      }
      if (!insideEntry) {
        throw new BulkImportError(
          'invalid-column',
          `Column "${header}": "@name" is only valid after an indexed array entry (for example "rules[0].@name"); use the "name" column for the top-level entry name.`,
          { column: header }
        )
      }
      const nameNode = asSchemaNode(node[CSV_NAME_ATTRIBUTE])
      if (!nameNode) {
        throw new BulkImportError('unknown-column', `Column "${header}": this entry does not support a name attribute.`, {
          column: header
        })
      }
      steps.push({
        kind: 'attribute',
        key: CSV_NAME_ATTRIBUTE,
        index: null,
        node: nameNode,
        path: xmlPath ? `${xmlPath}.@name` : '@name'
      })
      continue
    }

    const found = findCsvSchemaChild(node, segment.key)
    if (!found) {
      throw new BulkImportError(
        'unknown-column',
        `Column "${header}": field "${segment.key}" is not defined under ${xmlPath ? `"${xmlPath}"` : 'the entry'}.`,
        { column: header }
      )
    }
    const branch: CsvBranchSelection | undefined =
      found.viaChoice || found.viaUnion
        ? { container: xmlPath, kind: found.viaChoice ? 'choice' : 'union', branch: segment.key }
        : undefined

    if (segment.index !== null) {
      if (nodeTypeOf(found.node) !== 'array') {
        throw new BulkImportError(
          'array-index',
          `Column "${header}": "${segment.key}" is not an array of entries, so it cannot use [${segment.index}].`,
          { column: header }
        )
      }
      const arrayEntry = getArrayEntrySchema(found.node)
      if (!arrayEntry) {
        if (getArrayMemberSchema(found.node)) {
          throw new BulkImportError(
            'array-index',
            `Column "${header}": "${segment.key}" is an array of values. Leave out [${segment.index}] and separate values with ";".`,
            { column: header }
          )
        }
        throw new BulkImportError('array-index', `Column "${header}": "${segment.key}" has no entry schema.`, {
          column: header
        })
      }
      const arrayContainer = xmlPath ? `${xmlPath}.${segment.key}` : segment.key
      const stepPath = `${arrayContainer}[${segment.index}]`
      steps.push({
        kind: 'field',
        key: segment.key,
        index: segment.index,
        node: arrayEntry,
        path: stepPath,
        arrayContainer,
        branch
      })
      node = arrayEntry
      xmlPath = stepPath
      insideEntry = true
      continue
    }

    if (nodeTypeOf(found.node) === 'array' && getArrayEntrySchema(found.node)) {
      throw new BulkImportError(
        'array-index',
        `Column "${header}": "${segment.key}" is an array of entries; use an index such as "${segment.key}[0]".`,
        { column: header }
      )
    }
    const stepPath = xmlPath ? `${xmlPath}.${segment.key}` : segment.key
    steps.push({
      kind: 'field',
      key: segment.key,
      index: null,
      node: found.node,
      path: stepPath,
      branch
    })
    node = found.node
    xmlPath = stepPath
    insideEntry = false
  }

  const lastStep = steps[steps.length - 1]
  if (!lastStep) {
    throw new BulkImportError('invalid-column', `Column "${header}" does not resolve to a field.`, {
      column: header
    })
  }
  if (lastStep.kind === 'attribute') {
    return { header, columnIndex, steps, target: 'name' }
  }
  if (lastStep.index !== null) {
    throw new BulkImportError(
      'invalid-column',
      `Column "${header}" ends at an indexed entry; add a field or ".@name" after the index.`,
      { column: header }
    )
  }
  if (isLeafSchema(node)) {
    return { header, columnIndex, steps, target: 'leaf' }
  }
  if (nodeTypeOf(node) === 'array') {
    const memberNode = getArrayMemberSchema(node)
    if (memberNode) {
      if (!isLeafSchema(memberNode)) {
        throw new BulkImportError(
          'invalid-column',
          `Column "${header}": array members must be scalar values in CSV.`,
          { column: header }
        )
      }
      return { header, columnIndex, steps, target: 'members', memberNode }
    }
    throw new BulkImportError('invalid-column', `Column "${header}": array path cannot be assigned a value.`, {
      column: header
    })
  }
  if (!schemaHasCsvElementChildren(node)) {
    return { header, columnIndex, steps, target: 'presence' }
  }
  throw new BulkImportError(
    'invalid-column',
    `Column "${header}": the path points to a container; use a child field (for example "${header}.<field>").`,
    { column: header }
  )
}

function splitCsvMemberItems(value: string): string[] {
  const items: string[] = []
  let current = ''
  let escaped = false
  const flush = (): void => {
    const item = current.trim()
    if (item !== '') items.push(item)
    current = ''
  }
  for (const char of value) {
    if (escaped) {
      current += char
      escaped = false
      continue
    }
    if (char === '\\') {
      escaped = true
      continue
    }
    if (char === ';') {
      flush()
      continue
    }
    current += char
  }
  if (escaped) current += '\\'
  flush()
  return items
}

function escapeCsvMemberItem(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;')
}

function isCsvTruthy(value: string): boolean {
  const normalized = value.toLowerCase()
  return normalized === 'yes' || normalized === 'true' || normalized === '1'
}

interface CsvBranchUse {
  branch: string
  kind: 'choice' | 'union'
  column: string
}

interface CsvArrayState {
  entryNode: SchemaNode
  wrapper: XmlElement
  entries: Map<number, XmlElement>
}

interface CsvRowState {
  row: number
  branches: Map<string, CsvBranchUse>
  arrays: Map<string, CsvArrayState>
}

function ensureCsvChildElement(parent: XmlElement, tag: string): XmlElement {
  let child = parent.children.find((candidate) => candidate.tag === tag)
  if (!child) {
    child = emptyElement(tag)
    parent.children.push(child)
  }
  return child
}

function applyCsvColumn(
  plan: CsvColumnPlan,
  value: string,
  root: XmlElement,
  state: CsvRowState,
  memberItems?: string[]
): void {
  for (const step of plan.steps) {
    if (!step.branch) continue
    const key = `${step.branch.kind}:${step.branch.container}`
    const existing = state.branches.get(key)
    if (existing && existing.branch !== step.branch.branch) {
      const where = step.branch.container ? `"${step.branch.container}"` : 'the entry'
      throw new BulkImportError(
        'branch-conflict',
        `Row ${state.row}: conflicting ${step.branch.kind} branches under ${where}: column "${plan.header}" selects "${step.branch.branch}" but column "${existing.column}" already selects "${existing.branch}". Only one branch may be used.`,
        { row: state.row, column: plan.header }
      )
    }
    if (!existing) {
      state.branches.set(key, { branch: step.branch.branch, kind: step.branch.kind, column: plan.header })
    }
  }

  let xml = root
  for (const step of plan.steps) {
    if (step.kind === 'attribute') {
      xml.attributes.name = value.trim()
      continue
    }
    if (step.index !== null) {
      const containerPath = step.arrayContainer ?? step.key
      const wrapper = ensureCsvChildElement(xml, step.key)
      let arrayState = state.arrays.get(containerPath)
      if (!arrayState) {
        arrayState = { entryNode: step.node, wrapper, entries: new Map() }
        state.arrays.set(containerPath, arrayState)
      }
      let entryElement = arrayState.entries.get(step.index)
      if (!entryElement) {
        entryElement = emptyElement('entry')
        arrayState.entries.set(step.index, entryElement)
        arrayState.wrapper.children = [...arrayState.entries.entries()]
          .sort(([left], [right]) => left - right)
          .map(([, child]) => child)
      }
      xml = entryElement
      continue
    }
    xml = ensureCsvChildElement(xml, step.key)
  }

  if (plan.target === 'leaf') {
    xml.text = value
    return
  }
  if (plan.target === 'presence') {
    xml.text = ''
    return
  }
  if (plan.target === 'members') {
    for (const item of memberItems ?? splitCsvMemberItems(value)) {
      const member = emptyElement('member')
      member.text = item
      xml.children.push(member)
    }
    return
  }
  // `name`: the current element is a nested array entry.
  const nestedName = value.trim()
  if (nestedName) xml.attributes.name = nestedName
}

function finalizeCsvRow(state: CsvRowState): void {
  for (const [containerPath, arrayState] of state.arrays) {
    const indexes = [...arrayState.entries.keys()].sort((left, right) => left - right)
    const maxIndex = indexes[indexes.length - 1] ?? -1
    for (let index = 0; index <= maxIndex; index += 1) {
      if (!arrayState.entries.has(index)) {
        throw new BulkImportError(
          'array-index',
          `Row ${state.row}: array "${containerPath}" is missing an entry for index ${index}; indexes must be contiguous starting at 0.`,
          { row: state.row, column: containerPath }
        )
      }
    }
    const nameNode = asSchemaNode(arrayState.entryNode[CSV_NAME_ATTRIBUTE])
    const names = new Map<string, number>()
    for (const index of indexes) {
      const entryElement = arrayState.entries.get(index)
      if (!entryElement) continue
      const name = (entryElement.attributes.name ?? '').trim()
      if (!name) {
        if (nameNode && isRequiredNode(nameNode)) {
          throw new BulkImportError(
            'nested-name',
            `Row ${state.row}: nested entry "${containerPath}[${index}]" needs a name; add a "${containerPath}[${index}].@name" column with a value.`,
            { row: state.row, column: `${containerPath}[${index}].@name` }
          )
        }
        continue
      }
      entryElement.attributes.name = name
      const key = name.toLowerCase()
      const previous = names.get(key)
      if (previous !== undefined) {
        throw new BulkImportError(
          'duplicate-name',
          `Row ${state.row}: duplicate name "${name}" in array "${containerPath}" (entries ${previous} and ${index}).`,
          { row: state.row, column: `${containerPath}[${index}].@name` }
        )
      }
      names.set(key, index)
    }
  }
}

/**
 * Parse CSV rows into top-level `<entry>` elements using the supplied entry
 * schema. Every row needs a non-empty, unique `name`; all other columns are
 * XML field paths. See the CSV example note in the UI for the path syntax.
 */
export function parseCsvEntries(input: string, entryNode: SchemaNode | null): XmlElement[] {
  const table = parseCsvTable(input)
  if (!entryNode) {
    throw new BulkImportError(
      'schema-unavailable',
      'CSV import requires the local PAN-OS schema for the selected page and scope.'
    )
  }
  const nameIndex = table.header.indexOf(CSV_NAME_COLUMN)
  if (nameIndex < 0) {
    throw new BulkImportError(
      'missing-name',
      `The CSV header row (row ${table.headerRow}) must include a "name" column.`,
      { row: table.headerRow }
    )
  }
  const plans: CsvColumnPlan[] = []
  for (let columnIndex = 0; columnIndex < table.header.length; columnIndex += 1) {
    if (columnIndex === nameIndex) continue
    plans.push(buildCsvColumnPlan(table.header[columnIndex] ?? '', columnIndex, entryNode))
  }
  if (table.rows.length === 0) {
    throw new BulkImportError('no-entries', 'The CSV contains a header but no data rows.')
  }

  const entries: XmlElement[] = []
  const names = new Map<string, number>()
  for (const row of table.rows) {
    const name = (row.cells[nameIndex] ?? '').trim()
    if (!name) {
      throw new BulkImportError('entry-name', `Row ${row.row}: the entry name is empty.`, {
        row: row.row,
        column: CSV_NAME_COLUMN
      })
    }
    const nameKey = name.toLowerCase()
    const previous = names.get(nameKey)
    if (previous !== undefined) {
      throw new BulkImportError(
        'duplicate-name',
        `Row ${row.row}: duplicate entry name "${name}" (first used in row ${previous}).`,
        { row: row.row, column: CSV_NAME_COLUMN }
      )
    }
    names.set(nameKey, row.row)

    const entry = emptyElement('entry', { name })
    const state: CsvRowState = { row: row.row, branches: new Map(), arrays: new Map() }
    for (const plan of plans) {
      const value = (row.cells[plan.columnIndex] ?? '').trim()
      if (value === '') continue
      if (plan.target === 'members') {
        const items = splitCsvMemberItems(value)
        if (items.length === 0) continue
        applyCsvColumn(plan, value, entry, state, items)
        continue
      }
      if (plan.target === 'presence' && !isCsvTruthy(value)) {
        throw new BulkImportError(
          'invalid-value',
          `Row ${row.row}, column "${plan.header}": value "${value}" cannot select an empty branch; use yes, true or 1.`,
          { row: row.row, column: plan.header }
        )
      }
      applyCsvColumn(plan, value, entry, state)
    }
    finalizeCsvRow(state)
    entries.push(entry)
  }
  return entries
}

/* -------------------------------------------------------------------------- */
/* XML -> CSV examples                                                        */
/* -------------------------------------------------------------------------- */

function flattenCsvLeaf(
  element: XmlElement,
  path: string,
  values: Map<string, string>
): void {
  if (element.children.length > 0) {
    throw new BulkImportError(
      'invalid-column',
      `Cannot flatten "${path}" into CSV: the schema says it is a leaf but the XML has child elements.`
    )
  }
  values.set(path, element.text === '' ? 'yes' : element.text)
}

function flattenCsvNode(
  element: XmlElement,
  node: SchemaNode,
  path: string,
  values: Map<string, string>
): void {
  const type = nodeTypeOf(node)
  if (type === 'array') {
    const arrayEntry = getArrayEntrySchema(node)
    if (arrayEntry) {
      let entryIndex = 0
      for (const child of element.children) {
        if (child.tag !== 'entry') {
          throw new BulkImportError(
            'invalid-column',
            `Cannot flatten "${path}" into CSV: expected array entries but found <${child.tag}>.`
          )
        }
        const entryPath = `${path}[${entryIndex}]`
        const name = child.attributes.name
        if (name !== undefined && name !== '') values.set(`${entryPath}.${CSV_NAME_ATTRIBUTE}`, name.trim())
        for (const nested of child.children) {
          const found = findCsvSchemaChild(arrayEntry, nested.tag)
          if (!found) {
            throw new BulkImportError(
              'unknown-column',
              `Cannot flatten "${entryPath}.${nested.tag}" into CSV: the field is not in the schema.`
            )
          }
          flattenCsvNode(nested, found.node, `${entryPath}.${nested.tag}`, values)
        }
        entryIndex += 1
      }
      return
    }
    const memberNode = getArrayMemberSchema(node)
    if (memberNode) {
      if (!isLeafSchema(memberNode)) {
        throw new BulkImportError(
          'invalid-column',
          `Cannot flatten "${path}" into CSV: array members are not scalar.`
        )
      }
      const items = element.children
        .filter((child) => child.tag === 'member')
        .map((child) => child.text.trim())
        .filter((item) => item !== '')
      if (items.length > 0) values.set(path, items.map(escapeCsvMemberItem).join(';'))
      return
    }
    throw new BulkImportError('invalid-column', `Cannot flatten "${path}" into CSV: unsupported array schema.`)
  }
  if (isLeafSchema(node)) {
    flattenCsvLeaf(element, path, values)
    return
  }
  if (element.children.length === 0) {
    if (!schemaHasCsvElementChildren(node)) values.set(path, 'yes')
    // Empty containers that have schema children cannot be represented; skip
    // them, they contribute no values.
    return
  }
  for (const child of element.children) {
    const found = findCsvSchemaChild(node, child.tag)
    if (!found) {
      throw new BulkImportError(
        'unknown-column',
        `Cannot flatten "${path}.${child.tag}" into CSV: the field is not in the schema.`
      )
    }
    flattenCsvNode(child, found.node, `${path}.${child.tag}`, values)
  }
}

function flattenCsvEntry(entry: XmlElement, entryNode: SchemaNode): Map<string, string> {
  const values = new Map<string, string>()
  values.set(CSV_NAME_COLUMN, entry.attributes.name ?? '')
  for (const child of entry.children) {
    const found = findCsvSchemaChild(entryNode, child.tag)
    if (!found) {
      throw new BulkImportError(
        'unknown-column',
        `Cannot flatten "${child.tag}" into CSV: the field is not in the schema.`
      )
    }
    flattenCsvNode(child, found.node, child.tag, values)
  }
  return values
}

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value) || /^\s/.test(value) || /\s$/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function formatCsvLine(cells: string[]): string {
  return cells.map(escapeCsvField).join(',')
}

/**
 * Flatten XML entries into a CSV example/table. Column order is deterministic:
 * `name` first, then columns in first-appearance order across the entries.
 */
export function flattenBulkEntriesToCsv(entries: XmlElement[], entryNode: SchemaNode | null): string {
  if (!entryNode) {
    throw new BulkImportError(
      'schema-unavailable',
      'CSV export requires the local PAN-OS schema for the selected page and scope.'
    )
  }
  const rows: Array<Map<string, string>> = []
  const columns: string[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    const values = flattenCsvEntry(entry, entryNode)
    rows.push(values)
    for (const key of values.keys()) {
      if (key === CSV_NAME_COLUMN || seen.has(key)) continue
      seen.add(key)
      columns.push(key)
    }
  }
  const header = [CSV_NAME_COLUMN, ...columns]
  const lines = [formatCsvLine(header)]
  for (const values of rows) {
    const cells = header.map((column) => values.get(column) ?? '')
    while (cells.length > 1 && cells[cells.length - 1] === '') cells.pop()
    lines.push(formatCsvLine(cells))
  }
  return lines.join('\n')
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
  /** CSV rendering of `xml` for the primary import UI. Empty when no schema is available. */
  csv: string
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
    <from><zone><member>trust</member></zone></from>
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
  let xml: string
  let source: 'curated' | 'schema'
  if (curated) {
    xml = curated
    source = 'curated'
  } else if (entryNode) {
    xml = generateSchemaExample(entryNode, options.isEnglish, options.vsys)
    source = 'schema'
  } else {
    xml = options.isEnglish
      ? '<!-- Schema is unavailable. Use <entries><entry name="example">...</entry></entries>. -->'
      : '<!-- 架构不可用。请使用 <entries><entry name="example">...</entry></entries>。 -->',
    source = 'schema'
  }
  let csv = ''
  if (entryNode) {
    // Generated/curated XML is the source of truth; the CSV example is a
    // deterministic flattening of it so both formats stay in sync.
    csv = flattenBulkEntriesToCsv(parseBulkEntries(xml), entryNode)
  }
  return { xml, csv, source, fields }
}

/** Field order/label helper used by the import dialog's scope selector. */
export function scopeCollectionPath(scope: WebUiConfigScope, vsys: string): string | null {
  return describeBulkScope(scope, vsys).xpath
}
