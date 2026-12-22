import { useId, useState } from 'react'
import type { JSX, ReactNode } from 'react'
import { ChevronRight, HelpCircle, Search, X } from 'lucide-react'
import './cwui.css'

export interface CwColumn<T> {
  key: string
  label: string
  width?: number
  render?: (row: T) => ReactNode
}

export interface CwHeaderGroup<T> {
  label?: string
  columns: CwColumn<T>[]
}

export interface CwAction {
  key: string
  label: string
  icon?: ReactNode
  onClick: () => void
  disabled?: boolean
  hidden?: boolean
}

export function CwPageTabs({ items, active, onChange }: { items: Array<{ key: string; label: string }>; active: string; onChange: (key: string) => void }): JSX.Element {
  return (
    <div className="cwui-page-tabs" role="tablist">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={item.key === active}
          className={`cwui-page-tab ${item.key === active ? 'is-active' : ''}`}
          onClick={() => onChange(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

export function CwSearchBar({ value, onChange, count, isEnglish }: { value: string; onChange: (value: string) => void; count: number; isEnglish: boolean }): JSX.Element {
  return (
    <div className="cwui-searchbar">
      <Search size={14} className="cwui-search-icon" aria-hidden="true" />
      <input
        className="cwui-search-input"
        value={value}
        spellCheck={false}
        aria-label={isEnglish ? 'Filter items' : '筛选条目'}
        onChange={(event) => onChange(event.target.value)}
      />
      <span className="cwui-search-count">{isEnglish ? `${count} items` : `${count} 项`}</span>
      <ChevronRight size={15} className="cwui-search-chevron" aria-hidden="true" />
      <button type="button" className="cwui-search-clear" aria-label={isEnglish ? 'Clear filter' : '清除筛选'} onClick={() => onChange('')}>
        <X size={15} />
      </button>
    </div>
  )
}

export function CwTagInput({ value, onChange, suggestions = [], placeholder, isEnglish, inputId }: {
  value: string[]
  onChange: (value: string[]) => void
  suggestions?: string[]
  placeholder?: string
  isEnglish: boolean
  inputId?: string
}): JSX.Element {
  const listId = useId()
  const [draft, setDraft] = useState('')
  const commit = (raw: string = draft): void => {
    const parts = raw.split(',').map((item) => item.trim()).filter(Boolean)
    if (parts.length === 0) {
      setDraft('')
      return
    }
    onChange([...new Set([...value, ...parts])])
    setDraft('')
  }
  return (
    <div className="cwui-taginput" onClick={(event) => { if (event.target === event.currentTarget) (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus() }}>
      {value.map((tag) => (
        <span key={tag} className="cwui-tagchip">
          <span>{tag}</span>
          <button type="button" aria-label={isEnglish ? `Remove ${tag}` : `移除 ${tag}`} onClick={() => onChange(value.filter((item) => item !== tag))}>×</button>
        </span>
      ))}
      <input
        id={inputId}
        className="cwui-taginput-input"
        value={draft}
        list={listId}
        spellCheck={false}
        placeholder={placeholder ?? (isEnglish ? 'Type and press Enter' : '输入后按回车')}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); commit() }
          else if (event.key === 'Backspace' && draft === '' && value.length > 0) onChange(value.slice(0, -1))
        }}
        onBlur={() => commit()}
      />
      <datalist id={listId}>
        {suggestions.filter((item) => !value.includes(item)).map((item) => <option key={item} value={item} />)}
      </datalist>
    </div>
  )
}

export function CwGrid<T>({ groups, rows, rowKey, selectedKeys, onSelectKeys, loading, isEnglish, wrapHeaders = false }: {
  groups: Array<CwHeaderGroup<T>>
  rows: T[]
  rowKey: (row: T) => string
  selectedKeys: string[]
  onSelectKeys: (keys: string[]) => void
  loading?: boolean
  isEnglish: boolean
  wrapHeaders?: boolean
}): JSX.Element {
  const flat = groups.flatMap((group) => group.columns)
  const hasGroupedHeader = groups.some((group) => Boolean(group.label))
  const keys = rows.map(rowKey)
  const allSelected = keys.length > 0 && keys.every((key) => selectedKeys.includes(key))
  const toggleAll = (): void => onSelectKeys(allSelected ? [] : keys)
  const toggleRow = (key: string, checked: boolean): void => {
    onSelectKeys(checked ? [...new Set([...selectedKeys, key])] : selectedKeys.filter((item) => item !== key))
  }
  const selectRow = (key: string): void => {
    onSelectKeys(selectedKeys.length === 1 && selectedKeys[0] === key ? [] : [key])
  }
  const headerCell = (column: CwColumn<T>, rowSpan?: number): JSX.Element => (
    <th key={column.key} style={column.width ? { width: column.width } : undefined} rowSpan={rowSpan}>{column.label}</th>
  )
  const renderRow = (row: T): JSX.Element => {
    const key = rowKey(row)
    const selected = selectedKeys.includes(key)
    return (
      <tr key={key} className={`cwui-row ${selected ? 'is-selected' : ''}`} onClick={() => selectRow(key)}>
        <td className="cwui-check-cell" onClick={(event) => event.stopPropagation()}>
          <input
            type="checkbox"
            className="cwui-row-check"
            checked={selected}
            aria-label={key}
            onChange={(event) => toggleRow(key, event.target.checked)}
          />
        </td>
        {flat.map((column) => (
          <td key={column.key} className={column.key === 'name' ? 'cwui-name-cell' : undefined} style={column.width ? { width: column.width } : undefined}>
            {column.render ? column.render(row) : String((row as Record<string, unknown>)[column.key] ?? '')}
          </td>
        ))}
      </tr>
    )
  }
  return (
    <div className="cwui-grid-wrap">
      <div className="cwui-grid-scroll">
        <table className={`cwui-grid ${wrapHeaders ? 'cwui-grid-wrapheaders' : ''}`}>
          <colgroup>
            <col style={{ width: 30 }} />
            {flat.map((column) => <col key={column.key} style={column.width ? { width: column.width } : undefined} />)}
          </colgroup>
          <thead>
            {hasGroupedHeader ? (
              <>
                <tr className="cwui-header-group-row">
                  <th rowSpan={2} className="cwui-check-head">
                    <input type="checkbox" className="cwui-row-check" checked={allSelected} aria-label={isEnglish ? 'Select all' : '全选'} onChange={toggleAll} />
                  </th>
                  {groups.map((group, groupIndex) => group.label
                    ? <th key={`${group.label}-${groupIndex}`} colSpan={group.columns.length} className="cwui-group-head">{group.label}</th>
                    : group.columns.map((column) => headerCell(column, 2)))}
                </tr>
                <tr className="cwui-header-sub-row">
                  {groups.filter((group) => Boolean(group.label)).flatMap((group) => group.columns.map((column) => headerCell(column)))}
                </tr>
              </>
            ) : (
              <tr className="cwui-header-single-row">
                <th className="cwui-check-head">
                  <input type="checkbox" className="cwui-row-check" checked={allSelected} aria-label={isEnglish ? 'Select all' : '全选'} onChange={toggleAll} />
                </th>
                {flat.map((column) => headerCell(column))}
              </tr>
            )}
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={flat.length + 1} className="cwui-grid-empty">{isEnglish ? 'Loading...' : '正在加载...'}</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={flat.length + 1} className="cwui-grid-empty" /></tr>
            ) : rows.map(renderRow)}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function CwActionBar({ actions }: { actions: CwAction[] }): JSX.Element {
  return (
    <div className="cwui-actionbar">
      {actions.filter((action) => !action.hidden).map((action) => (
        <button
          key={action.key}
          type="button"
          className="cwui-action"
          disabled={action.disabled}
          onClick={action.onClick}
        >
          {action.icon ? <span className="cwui-action-icon" aria-hidden="true">{action.icon}</span> : null}
          <span>{action.label}</span>
        </button>
      ))}
    </div>
  )
}

export function CwFormRow({ label, children, className }: { label?: ReactNode; children: ReactNode; className?: string }): JSX.Element {
  return (
    <div className={`cwui-form-row ${className ?? ''}`}>
      <div className="cwui-form-label">{label}</div>
      <div className="cwui-form-control">{children}</div>
    </div>
  )
}

export function CwDialog({ title, children, onCancel, onConfirm, confirmDisabled, confirmLabel, cancelLabel, width = 800, isEnglish, help = true, footer }: {
  title: string
  children: ReactNode
  onCancel: () => void
  onConfirm: () => void
  confirmDisabled?: boolean
  confirmLabel?: string
  cancelLabel?: string
  width?: number
  isEnglish: boolean
  help?: boolean
  footer?: ReactNode
}): JSX.Element {
  return (
    <div className="cwui-modal-overlay" role="presentation">
      <div className="cwui-dialog" role="dialog" aria-modal="true" aria-label={title} style={{ width }}>
        <div className="cwui-dialog-title">
          <span className="cwui-dialog-title-text">{title}</span>
          {help ? <HelpCircle size={16} className="cwui-dialog-help" aria-hidden="true" /> : null}
        </div>
        <div className="cwui-dialog-body">{children}</div>
        <div className="cwui-dialog-footer">
          {footer ?? (
            <>
              <button type="button" className="cwui-btn cwui-btn-primary" disabled={confirmDisabled} onClick={onConfirm}>{confirmLabel ?? (isEnglish ? 'OK' : '确定')}</button>
              <button type="button" className="cwui-btn" onClick={onCancel}>{cancelLabel ?? (isEnglish ? 'Cancel' : '取消')}</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
