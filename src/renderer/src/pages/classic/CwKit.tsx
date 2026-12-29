import { createContext, useContext, useEffect, useId, useRef, useState } from 'react'
import type { JSX, ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, CircleMinus, CirclePlus, HelpCircle, Search, X } from 'lucide-react'
import './cwui.css'

export interface CwColumn<T> {
  key: string
  label: string
  width?: number
  render?: (row: T) => ReactNode
  multiline?: boolean
}

export interface CwHeaderGroup<T> {
  label?: string
  columns: CwColumn<T>[]
}

export interface CwActionMenuItem {
  key: string
  label: string
  onClick: () => void
  disabled?: boolean
}

export interface CwAction {
  key: string
  label: string
  icon?: ReactNode
  onClick?: () => void
  disabled?: boolean
  hidden?: boolean
  active?: boolean
  menu?: CwActionMenuItem[]
}

/**
 * Extra actions injected into every CwActionBar rendered below this provider.
 * Used by the classic Objects/Policies bulk import provider so existing pages
 * gain the two action buttons without touching each page's action list.
 */
export const CwActionBarExtrasContext = createContext<CwAction[] | null>(null)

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

export function CwTagInput({ value, onChange, suggestions = [], placeholder, isEnglish, inputId, disabled = false, exclusiveAny = false }: {
  value: string[]
  onChange: (value: string[]) => void
  suggestions?: string[]
  placeholder?: string
  isEnglish: boolean
  inputId?: string
  disabled?: boolean
  exclusiveAny?: boolean
}): JSX.Element {
  const listId = useId()
  const [draft, setDraft] = useState('')
  const commit = (raw: string = draft): void => {
    if (disabled) return
    const parts = raw.split(',').map((item) => item.trim()).filter(Boolean)
    if (parts.length === 0) {
      setDraft('')
      return
    }
    if (exclusiveAny) {
      let next = [...value]
      for (const part of parts) {
        if (part.toLowerCase() === 'any') {
          next = [part]
        } else {
          next = next.filter((item) => item.toLowerCase() !== 'any')
          if (!next.includes(part)) next.push(part)
        }
      }
      onChange(next)
    } else {
      onChange([...new Set([...value, ...parts])])
    }
    setDraft('')
  }
  return (
    <div className={`cwui-taginput ${disabled ? 'is-disabled' : ''}`} onClick={(event) => { if (event.target === event.currentTarget) (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus() }}>
      {value.map((tag) => (
        <span key={tag} className="cwui-tagchip">
          <span>{tag}</span>
          <button type="button" disabled={disabled} aria-label={isEnglish ? `Remove ${tag}` : `移除 ${tag}`} onClick={() => onChange(value.filter((item) => item !== tag))}>×</button>
        </span>
      ))}
      <input
        id={inputId}
        className="cwui-taginput-input"
        disabled={disabled}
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

export function CwTagSelect({ value, onChange, options, isEnglish, inputId, exclusiveAny = false, placeholder }: {
  value: string[]
  onChange: (value: string[]) => void
  options: string[]
  isEnglish: boolean
  inputId?: string
  exclusiveAny?: boolean
  placeholder?: string
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])
  const selected = new Set(value)
  const available = options.filter((option) => !selected.has(option))
  const filtered = available.filter((option) => option.toLowerCase().includes(query.trim().toLowerCase()))
  const custom = query.trim()
  const canAdd = Boolean(custom) && !options.includes(custom) && !selected.has(custom)
  const toggle = (tag: string, checked: boolean): void => {
    if (!checked) {
      onChange(value.filter((item) => item !== tag))
      return
    }
    if (exclusiveAny && tag.toLowerCase() === 'any') {
      onChange([tag])
      return
    }
    const base = exclusiveAny ? value.filter((item) => item.toLowerCase() !== 'any') : value
    onChange([...new Set([...base, tag])])
  }
  const addCustom = (): void => {
    if (!canAdd) return
    toggle(custom, true)
    setQuery('')
  }
  return (
    <div className="cwui-tagselect" ref={rootRef}>
      <div
        id={inputId}
        className="cwui-tagselect-control"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpen((current) => !current) }
        }}
      >
        {value.length > 0 ? value.map((tag) => (
          <span key={tag} className="cwui-tagchip">
            <span>{tag}</span>
            <button type="button" aria-label={isEnglish ? `Remove ${tag}` : `移除 ${tag}`} onClick={(event) => { event.stopPropagation(); toggle(tag, false) }}>×</button>
          </span>
        )) : <span className="cwui-tagselect-placeholder">{placeholder ?? (isEnglish ? 'Select tags...' : '选择标记...')}</span>}
        <ChevronDown size={12} className="cwui-tagselect-arrow" aria-hidden="true" />
      </div>
      {open ? (
        <div className="cwui-tagselect-menu" role="listbox" aria-multiselectable="true">
          <input
            className="cwui-tagselect-search"
            value={query}
            spellCheck={false}
            placeholder={isEnglish ? 'Search or add a tag...' : '搜索或添加标记...'}
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); addCustom() }
              if (event.key === 'Escape') { event.preventDefault(); setOpen(false) }
            }}
          />
          {canAdd ? (
            <button type="button" className="cwui-tagselect-add" onClick={addCustom}>+ {isEnglish ? `Add “${custom}”` : `添加“${custom}”`}</button>
          ) : null}
          {filtered.map((option) => (
            <label key={option} className="cwui-tagselect-option">
              <input type="checkbox" checked={selected.has(option)} onChange={(event) => toggle(option, event.target.checked)} />
              <span>{option}</span>
            </label>
          ))}
          {filtered.length === 0 && !canAdd ? (
            <div className="cwui-tagselect-empty">{isEnglish ? 'No matching tags.' : '没有匹配的标记。'}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function CwGrid<T>({ groups, rows, rowKey, selectedKeys, onSelectKeys, loading, isEnglish, wrapHeaders = false, canSelect, rowClassName, showCheckboxes = true, groupBy }: {
  groups: Array<CwHeaderGroup<T>>
  rows: T[]
  rowKey: (row: T) => string
  selectedKeys: string[]
  onSelectKeys: (keys: string[]) => void
  loading?: boolean
  isEnglish: boolean
  wrapHeaders?: boolean
  canSelect?: (row: T) => boolean
  rowClassName?: (row: T) => string
  showCheckboxes?: boolean
  groupBy?: (row: T) => string | null
}): JSX.Element {
  const flat = groups.flatMap((group) => group.columns)
  const hasGroupedHeader = groups.some((group) => Boolean(group.label))
  const canSelectRow = canSelect ?? (() => true)
  const selectableKeys = rows.filter(canSelectRow).map(rowKey)
  const allSelected = selectableKeys.length > 0 && selectableKeys.every((key) => selectedKeys.includes(key))
  const toggleAll = (): void => onSelectKeys(allSelected ? [] : selectableKeys)
  const toggleRow = (key: string, checked: boolean): void => {
    onSelectKeys(checked ? [...new Set([...selectedKeys, key])] : selectedKeys.filter((item) => item !== key))
  }
  const selectRow = (key: string): void => {
    onSelectKeys(selectedKeys.length === 1 && selectedKeys[0] === key ? [] : [key])
  }
  const groupedRows = (() => {
    if (!groupBy) return null
    const map = new Map<string, T[]>()
    for (const row of rows) {
      const label = groupBy(row) || 'none'
      const bucket = map.get(label) ?? []
      bucket.push(row)
      map.set(label, bucket)
    }
    return [...map.entries()]
  })()
  const headerCell = (column: CwColumn<T>, rowSpan?: number): JSX.Element => (
    <th key={column.key} style={column.width ? { width: column.width } : undefined} rowSpan={rowSpan}>{column.label}</th>
  )
  const renderRow = (row: T): JSX.Element => {
    const key = rowKey(row)
    const selected = selectedKeys.includes(key)
    const selectable = canSelectRow(row)
    const extraClass = rowClassName ? rowClassName(row) : ''
    return (
      <tr key={key} className={`cwui-row ${selected ? 'is-selected' : ''} ${extraClass}`.trim()} onClick={() => { if (selectable) selectRow(key) }}>
        {showCheckboxes ? (
          <td className="cwui-check-cell" onClick={(event) => event.stopPropagation()}>
            {selectable ? (
              <input
                type="checkbox"
                className="cwui-row-check"
                checked={selected}
                aria-label={key}
                onChange={(event) => toggleRow(key, event.target.checked)}
              />
            ) : null}
          </td>
        ) : null}
        {flat.map((column) => (
          <td key={column.key} className={[column.key === 'name' ? 'cwui-name-cell' : '', column.multiline ? 'cwui-multiline-cell' : ''].filter(Boolean).join(' ') || undefined} style={column.width ? { width: column.width } : undefined}>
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
            {showCheckboxes ? <col style={{ width: 30 }} /> : null}
            {flat.map((column) => <col key={column.key} style={column.width ? { width: column.width } : undefined} />)}
          </colgroup>
          <thead>
            {hasGroupedHeader ? (
              <>
                <tr className="cwui-header-group-row">
                  {showCheckboxes ? (
                    <th rowSpan={2} className="cwui-check-head">
                      {selectableKeys.length > 0 || rows.length === 0 ? <input type="checkbox" className="cwui-row-check" checked={allSelected} aria-label={isEnglish ? 'Select all' : '全选'} onChange={toggleAll} /> : null}
                    </th>
                  ) : null}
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
                {showCheckboxes ? (
                  <th className="cwui-check-head">
                    {selectableKeys.length > 0 || rows.length === 0 ? <input type="checkbox" className="cwui-row-check" checked={allSelected} aria-label={isEnglish ? 'Select all' : '全选'} onChange={toggleAll} /> : null}
                  </th>
                ) : null}
                {flat.map((column) => headerCell(column))}
              </tr>
            )}
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={flat.length + (showCheckboxes ? 1 : 0)} className="cwui-grid-empty">{isEnglish ? 'Loading...' : '正在加载...'}</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={flat.length + (showCheckboxes ? 1 : 0)} className="cwui-grid-empty" /></tr>
            ) : groupedRows ? groupedRows.flatMap(([label, groupRows]) => [
              <tr key={`group-${label}`} className="cwui-group-row"><td colSpan={flat.length + (showCheckboxes ? 1 : 0)}>{label}</td></tr>,
              ...groupRows.map(renderRow)
            ]) : rows.map(renderRow)}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export interface CwOrderedListOption {
  value: string
  label?: string
}

export function CwOrderedSelectList({ title, values, options, onChange, isEnglish, height = 140, defaultValue, disabled = false, inputName }: {
  title: string
  values: string[]
  options: CwOrderedListOption[]
  onChange: (values: string[]) => void
  isEnglish: boolean
  height?: number
  defaultValue?: string
  disabled?: boolean
  inputName?: string
}): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const uniqueOptions = options.filter((option, index) => options.findIndex((candidate) => candidate.value === option.value) === index)
  const available = uniqueOptions.filter((option) => !values.includes(option.value))
  const allSelected = values.length > 0 && selected.length === values.length
  const singleSelected = selected.length === 1 ? selected[0] : -1
  const addValue = (): void => {
    const preferred = defaultValue ? available.find((option) => option.value === defaultValue) : undefined
    const option = preferred ?? available[0]
    if (!option || disabled) return
    onChange([...values, option.value])
    setSelected([values.length])
  }
  const removeSelected = (): void => {
    if (disabled || selected.length === 0) return
    onChange(values.filter((_, index) => !selected.includes(index)))
    setSelected([])
  }
  const move = (delta: -1 | 1): void => {
    if (disabled || singleSelected < 0) return
    const target = singleSelected + delta
    if (target < 0 || target >= values.length) return
    const next = [...values]
    const current = next[singleSelected]
    next[singleSelected] = next[target]
    next[target] = current
    onChange(next)
    setSelected([target])
  }
  const toggleAll = (): void => setSelected(allSelected ? [] : values.map((_, index) => index))
  return (
    <div className="cwui-orderedlist">
      <div className="cwui-orderedlist-head">
        <input type="checkbox" checked={allSelected} disabled={disabled || values.length === 0} aria-label={isEnglish ? `Select all ${title}` : `全选${title}`} onChange={toggleAll} />
        <span>{title}</span>
      </div>
      <div className="cwui-orderedlist-body" style={{ height }}>
        {values.map((value, index) => (
          <div className="cwui-orderedlist-row" key={`${index}-${value}`}>
            <input
              type="checkbox"
              checked={selected.includes(index)}
              disabled={disabled}
              aria-label={isEnglish ? `Select ${title} ${value}` : `选择${title} ${value}`}
              onChange={(event) => setSelected(event.target.checked ? [...new Set([...selected, index])].sort((left, right) => left - right) : selected.filter((item) => item !== index))}
            />
            <select
              className="cwui-select"
              aria-label={isEnglish ? `${title} ${index + 1}` : `${title} ${index + 1}`}
              value={value}
              disabled={disabled}
              data-field={inputName}
              data-index={index}
              onChange={(event) => {
                const next = values.map((item, itemIndex) => itemIndex === index ? event.target.value : item)
                onChange(next)
              }}
            >
              {uniqueOptions.map((option) => (
                <option key={option.value} value={option.value} disabled={option.value !== value && values.includes(option.value)}>{option.label ?? option.value}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <div className="cwui-orderedlist-actions">
        <button type="button" className="cwui-orderedlist-btn" disabled={disabled || available.length === 0} onClick={addValue}>
          <CirclePlus size={14} className="cwui-olist-icon-add" aria-hidden="true" /><span>{isEnglish ? 'Add' : '添加'}</span>
        </button>
        <button type="button" className="cwui-orderedlist-btn" disabled={disabled || selected.length === 0} onClick={removeSelected}>
          <CircleMinus size={14} className="cwui-olist-icon-remove" aria-hidden="true" /><span>{isEnglish ? 'Delete' : '删除'}</span>
        </button>
        <button type="button" className="cwui-orderedlist-btn" disabled={disabled || singleSelected <= 0} onClick={() => move(-1)}>
          <ArrowUp size={13} aria-hidden="true" /><span>{isEnglish ? 'Move Up' : '上移'}</span>
        </button>
        <button type="button" className="cwui-orderedlist-btn" disabled={disabled || singleSelected < 0 || singleSelected >= values.length - 1} onClick={() => move(1)}>
          <ArrowDown size={13} aria-hidden="true" /><span>{isEnglish ? 'Move Down' : '下移'}</span>
        </button>
      </div>
    </div>
  )
}

export function CwActionBar({ actions }: { actions: CwAction[] }): JSX.Element {
  const injectedActions = useContext(CwActionBarExtrasContext)
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  const barRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!openMenu) return
    const onPointerDown = (event: MouseEvent): void => {
      if (!barRef.current?.contains(event.target as Node)) setOpenMenu(null)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [openMenu])
  const existingKeys = new Set(actions.map((action) => action.key))
  const visibleActions = [
    ...actions,
    ...(injectedActions ?? []).filter((action) => !existingKeys.has(action.key))
  ].filter((action) => !action.hidden)
  return (
    <div className="cwui-actionbar" ref={barRef}>
      {visibleActions.map((action) => action.menu && action.menu.length > 0 ? (
        <div className="cwui-action-menu-wrap" key={action.key}>
          <button
            type="button"
            className={`cwui-action ${action.active ? 'is-active' : ''}`}
            disabled={action.disabled}
            aria-expanded={openMenu === action.key}
            onClick={() => setOpenMenu((current) => current === action.key ? null : action.key)}
          >
            {action.icon ? <span className="cwui-action-icon" aria-hidden="true">{action.icon}</span> : null}
            <span>{action.label}</span>
            <ChevronDown size={10} className="cwui-action-menu-arrow" aria-hidden="true" />
          </button>
          {openMenu === action.key ? (
            <div className="cwui-action-menu" role="menu">
              {action.menu.map((item) => (
                <button key={item.key} type="button" role="menuitem" disabled={item.disabled} onClick={() => { setOpenMenu(null); item.onClick() }}>{item.label}</button>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <button
          key={action.key}
          type="button"
          className={`cwui-action ${action.active ? 'is-active' : ''}`}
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

export function CwDialog({ title, children, onCancel, onConfirm, confirmDisabled, confirmLabel, cancelLabel, width = 800, isEnglish, help = true, footer, className }: {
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
  className?: string
}): JSX.Element {
  return (
    <div className="cwui-modal-overlay" role="presentation">
      <div className={`cwui-dialog ${className ?? ''}`} role="dialog" aria-modal="true" aria-label={title} style={{ width }}>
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
