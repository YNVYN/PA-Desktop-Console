import type * as React from 'react'
import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'

interface MultiSelectProps {
  value: string[]
  onChange: (value: string[]) => void
  options: string[]
  placeholder?: string
  allowCustom?: boolean
  exclusiveAny?: boolean
  disabled?: boolean
  invalid?: boolean
  emptyText?: string
  maxVisible?: number
  ariaLabel?: string
}

export function MultiSelect({
  value,
  onChange,
  options,
  placeholder = '搜索或选择...',
  allowCustom = false,
  exclusiveAny = true,
  disabled = false,
  invalid = false,
  emptyText = '没有可选项',
  maxVisible = 80,
  ariaLabel
}: MultiSelectProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const handlePointer = (event: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('pointerdown', handlePointer)
    return () => document.removeEventListener('pointerdown', handlePointer)
  }, [])

  const selected = useMemo(() => new Set(value), [value])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return options
      .filter((option) => !selected.has(option))
      .filter((option) => !needle || option.toLowerCase().includes(needle))
      .slice(0, maxVisible)
  }, [options, query, selected, maxVisible])

  const add = (raw: string): void => {
    const item = raw.trim()
    if (!item) return
    const anyValue = (one: string) => one.toLowerCase() === 'any'
    if (exclusiveAny && anyValue(item)) {
      onChange([item])
    } else if (value.includes(item)) {
      onChange(value)
    } else {
      const next = exclusiveAny ? value.filter((one) => !anyValue(one)) : [...value]
      next.push(item)
      onChange(next)
    }
    setQuery('')
    setHighlight(0)
    inputRef.current?.focus()
  }

  const remove = (item: string): void => {
    onChange(value.filter((one) => one !== item))
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) setOpen(true)
      setHighlight((index) => Math.min(index + 1, Math.max(filtered.length - 1, 0)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlight((index) => Math.max(index - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (open && filtered[highlight]) {
        add(filtered[highlight])
      } else if (allowCustom && query.trim()) {
        add(query)
      }
    } else if (event.key === 'Backspace' && !query && value.length > 0) {
      onChange(value.slice(0, -1))
    } else if (event.key === 'Escape') {
      setOpen(false)
      setQuery('')
    }
  }

  const showCustomHint = allowCustom && query.trim() && !options.some((option) => option === query.trim())

  return (
    <div
      ref={rootRef}
      className={`multi-select ${open ? 'is-open' : ''} ${invalid ? 'is-invalid' : ''} ${disabled ? 'is-disabled' : ''}`}
      onClick={() => {
        if (disabled) return
        inputRef.current?.focus()
        setOpen(true)
      }}
    >
      <div className="multi-select-control">
        {value.map((item) => (
          <span className="multi-chip" key={item}>
            {item}
            <button
              type="button"
              aria-label={`移除 ${item}`}
              disabled={disabled}
              onClick={(event) => {
                event.stopPropagation()
                remove(item)
              }}
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          aria-label={ariaLabel}
          value={query}
          disabled={disabled}
          placeholder={value.length === 0 ? placeholder : allowCustom ? '继续输入...' : '继续选择...'}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value)
            setHighlight(0)
            setOpen(true)
          }}
          onKeyDown={handleKeyDown}
          aria-autocomplete="list"
          aria-expanded={open}
          spellCheck={false}
        />
        {value.length > 0 ? (
          <button
            type="button"
            className="multi-clear"
            aria-label="清空选择"
            disabled={disabled}
            onClick={(event) => {
              event.stopPropagation()
              onChange([])
              setQuery('')
            }}
          >
            <X size={14} />
          </button>
        ) : (
          <ChevronDown size={15} className="multi-chevron" />
        )}
      </div>

      {open ? (
        <div className="multi-menu" role="listbox">
          {filtered.length > 0 ? (
            filtered.map((option, index) => (
              <button
                type="button"
                key={option}
                role="option"
                aria-selected={false}
                className={`multi-option ${index === highlight ? 'is-highlighted' : ''}`}
                onMouseEnter={() => setHighlight(index)}
                onClick={(event) => {
                  event.stopPropagation()
                  add(option)
                }}
              >
                <span>{option}</span>
                <Plus size={14} />
              </button>
            ))
          ) : !showCustomHint ? (
            <div className="multi-empty">{emptyText}</div>
          ) : null}
          {showCustomHint ? (
            <button
              type="button"
              className="multi-option multi-option-custom"
              onClick={(event) => {
                event.stopPropagation()
                add(query)
              }}
            >
              <span>添加“{query.trim()}”</span>
              <Plus size={14} />
            </button>
          ) : null}
          {allowCustom ? <div className="multi-hint">可直接输入自定义名称后按 Enter</div> : null}
        </div>
      ) : null}
    </div>
  )
}
