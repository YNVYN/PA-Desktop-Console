import type { JSX, ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Check, Settings } from 'lucide-react'
import type { PathStep, SchemaAttr, SchemaNode, XmlElement } from '../lib/configSchema'
import {
  asSchemaNode,
  attrOf,
  attrString,
  buildXPath,
  findSchemaChild,
  getChoiceBranches,
  isArraySchema,
  isAttributeField,
  isChoiceSchema,
  isLeafSchema,
  isMissingNodeError,
  isSensitiveLeaf,
  isSequenceSchema,
  isUnionSchema,
  localizeSchemaText,
  localizedFieldLabel,
  parseConfigResponse,
  resolveSchemaPath,
  schemaChildList
} from '../lib/configSchema'
import { messageOf, unwrap } from '../lib/api'

export interface ClassicSetupCardScope {
  schema: string
  steps: PathStep[]
  excludeRootChildren?: string[]
  includeRootChildren?: string[]
  showRootLeaves?: boolean
  checkboxBooleans?: boolean
  inlineRootLabels?: boolean
  custom?: 'device-certificate'
  label?: string
  displayLabel?: string
}

export interface ClassicSetupCardData {
  key: string
  label: string
  scopes: ClassicSetupCardScope[]
  note?: string
}

interface SetupSummaryRow {
  id: string
  label: string
  value: string
  boolean?: boolean
  checked?: boolean
}

let schemaRootPromise: Promise<SchemaNode> | null = null
const xmlCache = new Map<string, Promise<XmlElement | null>>()

/** Drop cached reads after a gear dialog closes so cards show the saved values. */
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

function loadScopeXml(scope: ClassicSetupCardScope): Promise<XmlElement | null> {
  const xpath = buildXPath(scope.steps)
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

function enumLabel(attr: SchemaAttr, value: string): string {
  if (!Array.isArray(attr.enum)) return value
  const item = attr.enum.find((entry) => entry && entry.value === value)
  return item?.['help-string'] ? localizeSchemaText(item['help-string']) : value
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
    const entrySchema = findSchemaChild(node, 'entry')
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
      if (isAttributeField(child.key) || child.key.startsWith('@')) continue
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
  scope: ClassicSetupCardScope,
  rootSchema: SchemaNode,
  rootXml: XmlElement | null,
  out: SetupSummaryRow[]
): void {
  const include = scope.includeRootChildren ? new Set(scope.includeRootChildren) : null
  const exclude = new Set(scope.excludeRootChildren ?? [])
  const roots: Array<{ key: string; node: SchemaNode }> = []
  for (const child of schemaChildList(rootSchema)) {
    if (isAttributeField(child.key) || child.key.startsWith('@')) continue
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

async function loadCardRows(scopes: ClassicSetupCardScope[]): Promise<{ rows: SetupSummaryRow[]; errors: string[] }> {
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

function scopeSignature(scopes: ClassicSetupCardScope[]): string {
  return scopes
    .map((scope) => [
      scope.schema,
      scope.includeRootChildren?.join(',') ?? '',
      scope.excludeRootChildren?.join(',') ?? '',
      scope.steps.map((step) => step.name ? `${step.key}[${step.name}]` : step.key).join('.')
    ].join(':'))
    .join('|')
}

export function ClassicSetupCard({
  card,
  isEnglish,
  refreshToken,
  onEdit,
  customBody,
  hideGear = false
}: {
  card: ClassicSetupCardData
  isEnglish: boolean
  refreshToken: number
  onEdit: (card: ClassicSetupCardData) => void
  customBody?: ReactNode
  hideGear?: boolean
}): JSX.Element {
  const [rows, setRows] = useState<SetupSummaryRow[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const scopes = card.scopes
  const hasCustomBody = Boolean(customBody)
  const signature = useMemo(() => scopeSignature(scopes), [scopes])

  useEffect(() => {
    if (hasCustomBody || scopes.length === 0) {
      setRows([])
      setErrors([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setErrors([])
    void loadCardRows(scopes)
      .then((result) => {
        if (cancelled) return
        setRows(result.rows)
        setErrors(result.errors)
      })
      .catch((error) => {
        if (cancelled) return
        setRows([])
        setErrors([messageOf(error)])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // scopes are represented by signature so persisting arrays do not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, refreshToken, isEnglish, hasCustomBody])

  const editLabel = isEnglish ? `Edit ${card.label}` : `编辑${card.label}`
  const body = customBody ?? (
    loading ? (
      <div className="cwui-setup-card-note">{isEnglish ? 'Loading…' : '正在加载…'}</div>
    ) : errors.length > 0 && rows.length === 0 ? (
      <div className="cwui-setup-card-error">{errors.join('；')}</div>
    ) : rows.length === 0 ? (
      <div className="cwui-setup-card-note">
        {card.note ?? (isEnglish ? 'No mapped fields.' : '暂无可显示的字段。')}
      </div>
    ) : (
      <>
        {errors.length > 0 ? <div className="cwui-setup-card-error">{errors.join('；')}</div> : null}
        {rows.map((row) => (
          <div className="cwui-setup-field-row" key={row.id}>
            <div className="cwui-setup-field-label">{row.label}</div>
            <div className="cwui-setup-field-value">
              {row.boolean ? (
                <span className={`cwui-setup-bool ${row.checked ? 'is-checked' : ''}`} aria-label={row.checked ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否')}>
                  {row.checked ? <Check size={10} aria-hidden="true" /> : null}
                </span>
              ) : (row.value || '')}
            </div>
          </div>
        ))}
      </>
    )
  )

  return (
    <section className="cwui-setup-panel" data-setup-card={card.key}>
      <header className="cwui-setup-panel-head">
        <h3 className="cwui-setup-panel-title">{card.label}</h3>
        {!hideGear ? (
          <button type="button" className="cwui-setup-panel-gear" aria-label={editLabel} title={editLabel} onClick={() => onEdit(card)}>
            <Settings size={14} aria-hidden="true" />
          </button>
        ) : null}
      </header>
      <div className="cwui-setup-panel-body">{body}</div>
    </section>
  )
}
