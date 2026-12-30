import type { ClassicMonitorLogType } from './classicLogs'
import { classicLogFieldLabel } from './classicLogs'
import {
  CLASSIC_LOG_FILTER_FIELDS,
  LOG_COLUMN_FILTER_MAP,
  type LogQueryOperator
} from './logQueryMetadata'

export type LogQueryConnector = 'and' | 'or'

export interface LogFilterField {
  key: string
  label: string
  operators: LogQueryOperator[]
}

export interface ResolvedLogFilter {
  field: string
  operator: LogQueryOperator
  value: string
}

const LOG_QUERY_OPERATOR_ORDER: LogQueryOperator[] = [
  'exists',
  'eq',
  'neq',
  'in',
  'notin',
  'geq',
  'leq',
  'has',
  'contains'
]

const LOG_QUERY_OPERATOR_LABELS: Record<LogQueryOperator, { en: string; zh: string }> = {
  exists: { en: 'exists', zh: '存在' },
  eq: { en: 'equal to', zh: '等于' },
  neq: { en: 'not equal to', zh: '不等于' },
  in: { en: 'in', zh: '包含于' },
  notin: { en: 'not in', zh: '不包含于' },
  geq: { en: 'greater than or equal to', zh: '大于或等于' },
  leq: { en: 'less than or equal to', zh: '小于或等于' },
  has: { en: 'has', zh: '具有' },
  contains: { en: 'contains', zh: '包含' }
}

const SEVERITY_MAPPING: Record<string, string> = {
  '5': 'critical',
  '4': 'high',
  '3': 'medium',
  '2': 'low',
  '1': 'informational'
}

/** WebUI click-to-filter does not offer the composite flag fields. */
const SKIP_COLUMN_FILTERS = new Set([
  'details',
  'pktlog',
  'pcap-file',
  'pcap_id',
  'external_link',
  'http_headers',
  'before-change-preview',
  'after-change-preview',
  'flags',
  'ugflags'
])

const SKIP_FLAG_COLUMNS = new Set([
  'decrypt-mirror',
  'sym-return',
  'transaction',
  'captive-portal',
  'credential-detected'
])

const TIME_FILTER_FIELDS = new Set([
  'receive_time',
  'time_generated',
  'match_time',
  'last_update_time',
  'time_acknowledged',
  'factorcompletiontime',
  'notbefore',
  'notafter'
])

const filterFieldLookup = new Map<string, Map<string, LogQueryOperator[]>>()
for (const [logType, fields] of Object.entries(CLASSIC_LOG_FILTER_FIELDS)) {
  const map = new Map<string, LogQueryOperator[]>()
  for (const field of fields) map.set(field.key, field.operators)
  filterFieldLookup.set(logType, map)
}

function prettifyFieldKey(key: string): string {
  return key
    .replace(/[._-]+/g, ' ')
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
}

export function logQueryFieldLabel(
  key: string,
  logType: ClassicMonitorLogType,
  language: 'en' | 'zh-CN' = 'en'
): string {
  const label = classicLogFieldLabel(key, logType, language)
  return label && label !== key ? label : prettifyFieldKey(key)
}

export function logQueryOperatorLabel(
  operator: LogQueryOperator,
  language: 'en' | 'zh-CN' = 'en'
): string {
  return language === 'en'
    ? LOG_QUERY_OPERATOR_LABELS[operator]?.en ?? operator
    : LOG_QUERY_OPERATOR_LABELS[operator]?.zh ?? operator
}

export function logQueryOperators(): LogQueryOperator[] {
  return [...LOG_QUERY_OPERATOR_ORDER]
}

export function getLogFilterOperators(
  logType: ClassicMonitorLogType,
  field: string
): LogQueryOperator[] {
  return [...(filterFieldLookup.get(logType)?.get(field) ?? [])]
}

export function isLogFilterField(logType: ClassicMonitorLogType, field: string): boolean {
  return Boolean(filterFieldLookup.get(logType)?.has(field))
}

/** Filter-builder fields, mirroring the WebUI attribute list and operator choices. */
export function getLogFilterFields(
  logType: ClassicMonitorLogType,
  language: 'en' | 'zh-CN' = 'en'
): LogFilterField[] {
  const fields = (CLASSIC_LOG_FILTER_FIELDS[logType] ?? []).map((field) => ({
    key: field.key,
    label: logQueryFieldLabel(field.key, logType, language),
    operators: [...field.operators]
  }))
  return fields.sort(
    (left, right) =>
      left.label.localeCompare(right.label, language === 'zh-CN' ? 'zh-CN' : 'en') ||
      left.key.localeCompare(right.key)
  )
}

function quoteQueryValue(value: string): string {
  return `'${value.replace(/'/g, "\\'")}'`
}

/**
 * Match Panos.utils.quoteIfNecessary. Country codes and device names are always
 * quoted because the PAN-OS parser otherwise interprets some values as keywords.
 */
export function quoteLogQueryValue(field: string, value: string): string {
  if (value === '') return "''"
  if (field === 'srcloc' || field === 'dstloc') return quoteQueryValue(value)
  if (field === 'device_name' && !value.startsWith("'")) return quoteQueryValue(value)
  if (!/^[0-9a-zA-Z_.-]+$/.test(value)) return quoteQueryValue(value)
  return value
}

export function normalizeLogFilterValue(field: string, value: string): string {
  if (field === 'severity') {
    const normalized = value.trim()
    return SEVERITY_MAPPING[normalized] ?? normalized
  }
  return value
}

/** Build a single PAN-OS log query term, e.g. `( addr.src in 10.0.0.1 )`. */
export function buildLogFilterExpression(
  field: string,
  operator: LogQueryOperator,
  value = '',
  options: { negate?: boolean } = {}
): string {
  const cleanField = field.trim()
  if (!cleanField) return ''
  let term: string
  if (operator === 'exists') {
    term = `( ${cleanField} neq '' )`
  } else {
    const normalized = normalizeLogFilterValue(cleanField, value)
    term = `( ${cleanField} ${operator} ${quoteLogQueryValue(cleanField, normalized)} )`
  }
  return options.negate ? `not ${term}` : term
}

/** Append a filter term to the filter bar, matching the WebUI `addFilterOnClick` style. */
export function appendLogQuery(
  existing: string,
  term: string,
  connector: LogQueryConnector = 'and'
): string {
  const base = existing.trim()
  const addition = term.trim()
  if (!addition) return existing
  if (!base) return addition
  return `${base} ${connector} ${addition}`
}

function preferredOperatorFor(field: string, operators: LogQueryOperator[]): LogQueryOperator | null {
  if (operators.length === 0) return null
  const order: LogQueryOperator[] = TIME_FILTER_FIELDS.has(field)
    ? ['leq', 'in', 'geq', 'eq', 'neq', 'contains', 'has', 'notin', 'exists']
    : ['eq', 'contains', 'in', 'leq', 'geq', 'neq', 'notin', 'has', 'exists']
  for (const candidate of order) {
    if (operators.includes(candidate)) return candidate
  }
  return operators[0]
}

function specialColumnField(
  logType: ClassicMonitorLogType,
  columnKey: string,
  value: string
): string | null | undefined {
  if (columnKey === 'misc') {
    if (logType === 'url') return 'url'
    if (logType === 'data') return 'filename'
    return undefined
  }
  if (columnKey === 'opaque') {
    return logType === 'globalprotect' ? 'opaque' : 'description'
  }
  if (columnKey === 'dg_id' && (logType === 'config' || logType === 'system')) return 'dgname'
  if (columnKey === 'tpl_id' && (logType === 'config' || logType === 'system')) return 'tplname'
  if (columnKey === 'threatid') {
    return /^\d+$/.test(value.trim()) ? 'threatid' : 'name-of-threatid'
  }
  if (columnKey === 'threat_name') return 'name-of-threatid'
  if (columnKey === 'tid') return 'threatid'
  if (columnKey === 'thr_category') return 'category-of-threatid'
  if (columnKey === 'category-of-threatid' && logType === 'url') {
    return 'dynamic-classification-verdict'
  }
  return null
}

/**
 * Resolve a clickable table/detail value to its PAN-OS query field and operator.
 * Unknown or deliberately excluded fields return null so the UI never emits an
 * invalid native query term just because a value was clicked.
 */
export function resolveLogColumnFilter(
  logType: ClassicMonitorLogType,
  columnKey: string,
  value: string | null | undefined
): ResolvedLogFilter | null {
  if (value == null || value.trim() === '') return null
  if (SKIP_COLUMN_FILTERS.has(columnKey)) return null
  if (columnKey.startsWith('flag-') || SKIP_FLAG_COLUMNS.has(columnKey)) return null
  const mapping = LOG_COLUMN_FILTER_MAP[columnKey]
  if (mapping) {
    // The WebUI turns exactly these columns into clickable links. Trust its
    // field/operator translation even when the field is not part of the
    // per-log-type filter-builder list.
    const field = specialColumnField(logType, columnKey, value) ?? mapping.field
    if (mapping.operator === 'has') return null
    return {
      field,
      operator: mapping.operator,
      value: normalizeLogFilterValue(field, value)
    }
  }

  // Detail views also list raw query fields that are not display columns.
  const specialField = specialColumnField(logType, columnKey, value)
  if (specialField && isLogFilterField(logType, specialField)) {
    const operator = preferredOperatorFor(specialField, getLogFilterOperators(logType, specialField))
    if (operator && operator !== 'has') {
      return {
        field: specialField,
        operator,
        value: normalizeLogFilterValue(specialField, value)
      }
    }
  }
  if (!isLogFilterField(logType, columnKey)) return null
  const operators = getLogFilterOperators(logType, columnKey)
  const operator = preferredOperatorFor(columnKey, operators)
  if (!operator || operator === 'has') return null
  return {
    field: columnKey,
    operator,
    value: normalizeLogFilterValue(columnKey, value)
  }
}

/** Build the filter term for a clicked table cell or detail field. */
export function buildLogFilterFromColumn(
  logType: ClassicMonitorLogType,
  columnKey: string,
  value: string | null | undefined
): string | null {
  const resolved = resolveLogColumnFilter(logType, columnKey, value)
  if (!resolved) return null
  return buildLogFilterExpression(resolved.field, resolved.operator, resolved.value)
}
