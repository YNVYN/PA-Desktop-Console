import type {
  JSX,
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes
} from 'react'
import { useContext, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Loader2, Search, X } from 'lucide-react'
import { NativeBulkImportHeaderContext } from '../lib/nativeBulkImportContext'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'yellow' | 'dark'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'sm' | 'md'
  loading?: boolean
  icon?: ReactNode
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  ...props
}: ButtonProps): JSX.Element {
  return (
    <button
      type="button"
      className={`btn btn-${variant} btn-${size} ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? <Loader2 size={size === 'sm' ? 14 : 16} className="spin" /> : icon}
      {children ? <span>{children}</span> : null}
    </button>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  tone?: 'default' | 'danger' | 'accent'
}

export function IconButton({
  label,
  tone = 'default',
  children,
  className = '',
  ...props
}: IconButtonProps): JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`icon-btn icon-btn-${tone} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}

interface FieldProps {
  label: string
  hint?: string
  error?: string
  required?: boolean
  children: ReactNode
  className?: string
  htmlFor?: string
}

export function Field({
  label,
  hint,
  error,
  required,
  children,
  className = '',
  htmlFor
}: FieldProps): JSX.Element {
  return (
    <div className={`field ${className}`}>
      <label className="field-label" htmlFor={htmlFor}>
        {label}
        {required ? <span className="required-mark">*</span> : null}
      </label>
      {children}
      {error ? <div className="field-error">{error}</div> : hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  )
}

export function TextInput({
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement>): JSX.Element {
  return <input className={`input ${className}`} {...props} />
}

export function Textarea({
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>): JSX.Element {
  return <textarea className={`textarea ${className}`} {...props} />
}

export function SelectInput({
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>): JSX.Element {
  return (
    <select className={`select ${className}`} {...props}>
      {children}
    </select>
  )
}

interface CheckboxProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
}

export function Checkbox({ label, className = '', ...props }: CheckboxProps): JSX.Element {
  return (
    <label className={`checkbox ${className}`}>
      <input type="checkbox" {...props} />
      <span className="checkbox-box">
        <Check size={12} strokeWidth={3} />
      </span>
      {label ? <span>{label}</span> : null}
    </label>
  )
}

export type BadgeTone =
  | 'neutral'
  | 'blue'
  | 'green'
  | 'red'
  | 'amber'
  | 'violet'
  | 'dark'
  | 'cyan'

export function Badge({
  children,
  tone = 'neutral',
  className = ''
}: {
  children: ReactNode
  tone?: BadgeTone
  className?: string
}): JSX.Element {
  return <span className={`badge badge-${tone} ${className}`}>{children}</span>
}

export function Spinner({ size = 18 }: { size?: number }): JSX.Element {
  return <Loader2 size={size} className="spin" />
}

interface SearchInputProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
}

export function SearchInput({
  value,
  onChange,
  placeholder = '搜索...',
  className = ''
}: SearchInputProps): JSX.Element {
  return (
    <div className={`search-input ${className}`}>
      <Search size={16} />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        spellCheck={false}
      />
      {value ? (
        <button
          type="button"
          className="search-clear"
          aria-label="清除搜索"
          onClick={() => onChange('')}
        >
          <X size={14} />
        </button>
      ) : null}
    </div>
  )
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions
}: {
  eyebrow?: string
  title: string
  description?: string
  actions?: ReactNode
}): JSX.Element {
  const bulkImportActions = useContext(NativeBulkImportHeaderContext)
  const headerActions = actions || bulkImportActions?.actions
  return (
    <div className="page-header">
      <div>
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {headerActions ? (
        <div className="page-header-actions">
          {actions}
          {bulkImportActions?.actions}
        </div>
      ) : null}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action
}: {
  icon: ReactNode
  title: string
  description?: string
  action?: ReactNode
}): JSX.Element {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  )
}

interface ModalProps {
  open: boolean
  title: string
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
  width?: number
  tone?: 'default' | 'danger'
  overlayClassName?: string
}

export function Modal({
  open,
  title,
  children,
  footer,
  onClose,
  width = 520,
  tone = 'default',
  overlayClassName = ''
}: ModalProps): JSX.Element | null {
  useEffect(() => {
    if (!open) return
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div className={`overlay modal-overlay${overlayClassName ? ` ${overlayClassName}` : ''}`} role="presentation">
      <div
        className={`modal modal-${tone}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width }}
      >
        <div className="modal-header">
          <div className="modal-title-wrap">
            {tone === 'danger' ? (
              <div className="modal-alert-icon">
                <AlertTriangle size={18} />
              </div>
            ) : null}
            <h2>{title}</h2>
          </div>
          <button type="button" className="modal-close" aria-label="关闭" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>,
    document.body
  )
}

interface DrawerProps {
  open: boolean
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
  width?: number
  eyebrow?: string
}

export function Drawer({
  open,
  title,
  description,
  children,
  footer,
  onClose,
  width = 620,
  eyebrow
}: DrawerProps): JSX.Element | null {
  useEffect(() => {
    if (!open) return
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div className="overlay drawer-overlay" role="presentation">
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width }}
      >
        <div className="drawer-header">
          <div>
            {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
            <h2>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          <button type="button" className="modal-close" aria-label="关闭" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer ? <div className="drawer-footer">{footer}</div> : null}
      </aside>
    </div>,
    document.body
  )
}

export function Notice({
  tone = 'info',
  children
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success'
  children: ReactNode
}): JSX.Element {
  return <div className={`notice notice-${tone}`}>{children}</div>
}

export function Pagination({
  page,
  pageCount,
  total,
  onChange
}: {
  page: number
  pageCount: number
  total: number
  onChange: (page: number) => void
}): JSX.Element | null {
  if (pageCount <= 1) return null
  return (
    <div className="pagination">
      <span>
        共 {total} 条 · 第 {page} / {pageCount} 页
      </span>
      <div className="pagination-buttons">
        <IconButton label="上一页" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          <ChevronLeft size={16} />
        </IconButton>
        <IconButton label="下一页" disabled={page >= pageCount} onClick={() => onChange(page + 1)}>
          <ChevronRight size={16} />
        </IconButton>
      </div>
    </div>
  )
}

export function SkeletonRows({ rows = 6 }: { rows?: number }): JSX.Element {
  return (
    <div className="skeleton-rows">
      {Array.from({ length: rows }).map((_, index) => (
        <div className="skeleton-row" key={index}>
          <span style={{ width: `${22 + ((index * 13) % 18)}%` }} />
          <span style={{ width: `${10 + ((index * 7) % 12)}%` }} />
          <span style={{ width: `${10 + ((index * 5) % 9)}%` }} />
        </div>
      ))}
    </div>
  )
}

interface DatalistInputProps extends InputHTMLAttributes<HTMLInputElement> {
  options: string[]
  listId?: string
}

export function DatalistInput({
  options,
  listId,
  className = '',
  ...props
}: DatalistInputProps): JSX.Element {
  const fallbackId = `datalist-${Math.random().toString(36).slice(2)}`
  const id = listId ?? fallbackId
  return (
    <>
      <input className={`input ${className}`} list={id} {...props} />
      <datalist id={id}>
        {options.map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
    </>
  )
}
export { MultiSelect } from './MultiSelect'
