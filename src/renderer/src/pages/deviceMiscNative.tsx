/**
 * Shared helpers for the native Device batch pages (DHCP syslog ingestion,
 * data redistribution, VM information sources, master key and SD-WAN interface
 * profiles). XML helpers clone entries first and only touch known leaves so
 * unknown PAN-OS children and attributes survive a save.
 */
import type { JSX } from 'react'
import { useEffect, useRef } from 'react'
import { Check, Minus } from 'lucide-react'
import type { XmlElement } from '../lib/configSchema'
import { emptyElement } from '../lib/configSchema'
import '../components/BulkSelection.css'

export function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

export function readText(
  parent: XmlElement | null | undefined,
  tag: string,
  fallback = ''
): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

/**
 * Update a known leaf while keeping the existing node (and therefore its
 * unknown attributes/children). Clearing the field removes the leaf, matching
 * the classic implementations.
 */
export function setLeaf(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  const matches = parent.children.filter((child) => child.tag === tag)
  if (!trimmed) {
    parent.children = parent.children.filter((child) => child.tag !== tag)
    return
  }
  const existing = matches[0]
  if (existing) {
    existing.text = trimmed
    parent.children = parent.children.filter((child) => child === existing || child.tag !== tag)
    return
  }
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

/** Write a yes/no leaf, preserving the existing node's attributes and children. */
export function setYesNo(parent: XmlElement, tag: string, value: boolean): void {
  const existing = parent.children.find((child) => child.tag === tag)
  const text = value ? 'yes' : 'no'
  if (existing) {
    existing.text = text
    parent.children = parent.children.filter((child) => child === existing || child.tag !== tag)
    return
  }
  const node = emptyElement(tag)
  node.text = text
  parent.children.push(node)
}

export function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

export function entryXPath(base: string, name: string): string {
  return `${base}/entry[@name='${xpathName(name)}']`
}

export function downloadCsv(filename: string, header: string[], lines: string[][]): void {
  const escape = (value: string): string => `"${String(value).replace(/"/g, '""')}"`
  const csv = [header.map(escape).join(','), ...lines.map((line) => line.map(escape).join(','))].join(
    '\r\n'
  )
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

export interface BulkCheckboxProps {
  checked: boolean
  indeterminate: boolean
  disabled?: boolean
  label?: string
  ariaLabel?: string
  title?: string
  onChange: (checked: boolean) => void
}

export function BulkCheckbox({
  checked,
  indeterminate,
  disabled = false,
  label,
  ariaLabel,
  title,
  onChange
}: BulkCheckboxProps): JSX.Element {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <label className="checkbox bulk-checkbox" title={title}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="checkbox-box">
        {indeterminate ? <Minus size={12} strokeWidth={3} /> : <Check size={12} strokeWidth={3} />}
      </span>
      {label ? <span>{label}</span> : null}
    </label>
  )
}
