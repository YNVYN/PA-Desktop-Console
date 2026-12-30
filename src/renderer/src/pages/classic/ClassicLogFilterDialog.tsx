import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ClassicMonitorLogType } from '@shared/classicLogs'
import {
  appendLogQuery,
  buildLogFilterExpression,
  getLogFilterFields,
  logQueryOperatorLabel,
  type LogQueryConnector
} from '@shared/logQuery'
import type { LogQueryOperator } from '@shared/logQueryMetadata'
import { CwDialog } from './CwKit'

interface ClassicLogFilterDialogProps {
  logType: ClassicMonitorLogType
  isEnglish: boolean
  initialQuery: string
  onApply: (query: string) => void
  onClose: () => void
}

function defaultOperator(operators: LogQueryOperator[]): LogQueryOperator {
  return operators.includes('eq') ? 'eq' : operators[0] ?? 'eq'
}

export function ClassicLogFilterDialog({
  logType,
  isEnglish,
  initialQuery,
  onApply,
  onClose
}: ClassicLogFilterDialogProps): JSX.Element {
  const language = isEnglish ? 'en' : 'zh-CN'
  const fields = useMemo(() => getLogFilterFields(logType, language), [language, logType])
  const [queryText, setQueryText] = useState(initialQuery)
  const [fieldKey, setFieldKey] = useState(fields[0]?.key ?? '')
  const [operator, setOperator] = useState<LogQueryOperator>(
    defaultOperator(fields[0]?.operators ?? [])
  )
  const [value, setValue] = useState('')
  const [connector, setConnector] = useState<LogQueryConnector>('and')
  const [negate, setNegate] = useState(false)
  const queryRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    queryRef.current?.focus()
    queryRef.current?.setSelectionRange(queryRef.current.value.length, queryRef.current.value.length)
  }, [])

  const selectedField = fields.find((field) => field.key === fieldKey)
  const canAdd = Boolean(selectedField && (operator === 'exists' || value.trim() !== ''))
  const preview = canAdd ? buildLogFilterExpression(fieldKey, operator, value, { negate }) : ''

  const chooseField = (nextKey: string): void => {
    const next = fields.find((field) => field.key === nextKey)
    setFieldKey(nextKey)
    setOperator(defaultOperator(next?.operators ?? []))
    setValue('')
  }

  const addTerm = (): void => {
    if (!canAdd) return
    const next = appendLogQuery(queryText, preview, connector)
    setQueryText(next)
    requestAnimationFrame(() => {
      const textarea = queryRef.current
      if (!textarea) return
      textarea.focus()
      textarea.setSelectionRange(next.length - preview.length, next.length)
    })
  }

  const apply = (): void => {
    onApply(queryText.trim())
  }

  return (
    <CwDialog
      title={isEnglish ? 'Add Log Filter' : '添加日志过滤器'}
      width={780}
      isEnglish={isEnglish}
      help={false}
      className="cl-log-filter-dialog"
      onCancel={onClose}
      onConfirm={onClose}
      footer={
        <>
          <button type="button" className="cwui-btn" onClick={addTerm} disabled={!canAdd}>
            {isEnglish ? 'Add' : '添加'}
          </button>
          <button type="button" className="cwui-btn cwui-btn-primary" onClick={apply}>
            {isEnglish ? 'Apply & Query' : '应用并查询'}
          </button>
          <button type="button" className="cwui-btn" onClick={onClose}>
            {isEnglish ? 'Close' : '关闭'}
          </button>
        </>
      }
    >
      <div className="cl-log-filter">
        <label className="cl-log-filter-field">
          <span>{isEnglish ? 'Query' : '查询'}</span>
          <textarea
            ref={queryRef}
            className="cwui-textarea cl-log-filter-query"
            value={queryText}
            onChange={(event) => setQueryText(event.target.value)}
            placeholder={
              isEnglish
                ? 'Type a PAN-OS query or add a filter using the controls below'
                : '输入 PAN-OS 原生查询，或使用下方控件生成过滤条件'
            }
            spellCheck={false}
            autoComplete="off"
            aria-label={isEnglish ? 'Log query' : '日志查询条件'}
          />
        </label>
        <p className="cl-log-filter-hint">
          {isEnglish
            ? 'PAN-OS native syntax, for example (addr.src in 10.0.0.1) or (action eq deny).'
            : '支持 PAN-OS 原生语法，例如 (addr.src in 10.0.0.1) 或 (action eq deny)。'}
        </p>

        <div className="cl-log-filter-builder">
          <label className="cl-log-filter-field">
            <span>{isEnglish ? 'Attribute' : '属性'}</span>
            <select
              className="cwui-select"
              value={fieldKey}
              onChange={(event) => chooseField(event.target.value)}
              aria-label={isEnglish ? 'Filter attribute' : '过滤属性'}
            >
              {fields.map((field) => (
                <option key={field.key} value={field.key}>
                  {field.label}
                </option>
              ))}
            </select>
          </label>
          <label className="cl-log-filter-field">
            <span>{isEnglish ? 'Operator' : '运算符'}</span>
            <select
              className="cwui-select"
              value={operator}
              onChange={(event) => setOperator(event.target.value as LogQueryOperator)}
              aria-label={isEnglish ? 'Filter operator' : '过滤运算符'}
            >
              {(selectedField?.operators ?? []).map((item) => (
                <option key={item} value={item}>
                  {logQueryOperatorLabel(item, language)} ({item})
                </option>
              ))}
            </select>
          </label>
          <label className="cl-log-filter-field">
            <span>{isEnglish ? 'Value' : '值'}</span>
            <input
              className="cwui-input"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              disabled={operator === 'exists'}
              placeholder={operator === 'exists' ? '—' : isEnglish ? 'Value' : '值'}
              spellCheck={false}
              autoComplete="off"
              aria-label={isEnglish ? 'Filter value' : '过滤值'}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  addTerm()
                }
              }}
            />
          </label>
        </div>

        <div className="cl-log-filter-options">
          <label className="cl-log-filter-field cl-log-filter-connector">
            <span>{isEnglish ? 'Connector' : '连接符'}</span>
            <select
              className="cwui-select"
              value={connector}
              onChange={(event) => setConnector(event.target.value as LogQueryConnector)}
              aria-label={isEnglish ? 'Filter connector' : '过滤连接符'}
            >
              <option value="and">{isEnglish ? 'and' : 'and（并且）'}</option>
              <option value="or">{isEnglish ? 'or' : 'or（或者）'}</option>
            </select>
          </label>
          <label className="cwui-check cl-log-filter-negate">
            <input
              type="checkbox"
              checked={negate}
              onChange={(event) => setNegate(event.target.checked)}
            />
            <span>{isEnglish ? 'Negate (not)' : '取反（not）'}</span>
          </label>
        </div>

        <div className="cl-log-filter-preview">
          <span>{isEnglish ? 'Generated condition' : '生成的条件'}</span>
          <code>{preview || (isEnglish ? 'Choose a field and value first.' : '请先选择字段并输入值。')}</code>
        </div>
        <p className="cl-log-filter-hint">
          {isEnglish
            ? 'Clicking a cell or a field in Detailed Log View also appends the matching native expression to the query bar.'
            : '点击表格中的单元格或“详细日志视图”中的字段，也会把对应的原生查询条件追加到查询栏。'}
        </p>
      </div>
    </CwDialog>
  )
}
