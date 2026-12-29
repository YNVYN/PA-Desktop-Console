import type { JSX, ReactNode } from 'react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Copy,
  FileDown,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import '../components/BulkSelection.css'
import './HipObjectsPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const PREDEFINED_XPATH = '/config/predefined/profiles/hip-objects'
const PREDEFINED_STEPS: PathStep[] = [
  { key: 'predefined' },
  { key: 'profiles' },
  { key: 'hip-objects' }
]

const SECTION_LABELS: Array<[string, string, string]> = [
  ['host-info', 'Host Info', '主机信息'],
  ['mobile-device', 'Mobile Device', '移动设备'],
  ['patch-management', 'Patch Management', '补丁管理'],
  ['firewall', 'Firewall', '防火墙'],
  ['anti-malware', 'Anti-Malware', '反恶意软件'],
  ['disk-backup', 'Disk Backup', '磁盘备份'],
  ['disk-encryption', 'Disk Encryption', '磁盘加密'],
  ['data-loss-prevention', 'Data Loss Prevention', '数据丢失防护'],
  ['certificate', 'Certificate', '证书'],
  ['custom-checks', 'Custom Checks', '自定义检查']
]

const CRITERIA_TAGS = [
  'host-info',
  'network-info',
  'mobile-device',
  'patch-management',
  'firewall',
  'anti-malware',
  'disk-backup',
  'disk-encryption',
  'data-loss-prevention',
  'certificate',
  'custom-checks'
]

type HipSource = 'vsys' | 'predefined'

interface HipRow {
  key: string
  name: string
  location: string
  source: HipSource
  entry: XmlElement
}

type HipTabKey =
  | 'general'
  | 'mobile-device'
  | 'patch-management'
  | 'firewall'
  | 'anti-malware'
  | 'disk-backup'
  | 'disk-encryption'
  | 'data-loss-prevention'
  | 'certificate'
  | 'custom-checks'

const HIP_TABS: Array<{ key: HipTabKey; en: string; zh: string }> = [
  { key: 'general', en: 'General', zh: '常规' },
  { key: 'mobile-device', en: 'Mobile Device', zh: '移动设备' },
  { key: 'patch-management', en: 'Patch Management', zh: '补丁管理' },
  { key: 'firewall', en: 'Firewall', zh: '防火墙' },
  { key: 'anti-malware', en: 'Anti-Malware', zh: '反恶意软件' },
  { key: 'disk-backup', en: 'Disk Backup', zh: '磁盘备份' },
  { key: 'disk-encryption', en: 'Disk Encryption', zh: '磁盘加密' },
  { key: 'data-loss-prevention', en: 'Data Loss Prevention', zh: '数据丢失防护' },
  { key: 'certificate', en: 'Certificate', zh: '证书' },
  { key: 'custom-checks', en: 'Custom Checks', zh: '自定义检查' }
]

type ChoiceMode = '' | 'contains' | 'is' | 'is-not'
interface ChoiceValue {
  mode: ChoiceMode
  value: string
}

interface FlowChoiceValue {
  mode: '' | 'within' | 'not-within' | 'not-available'
  unit: 'days' | 'hours' | 'versions'
  value: string
}

interface StringChoiceValue {
  mode: string
  value: string
}

interface NetworkChoiceValue {
  mode: '' | 'is' | 'is-not'
  type: '' | 'wifi' | 'mobile' | 'ethernet' | 'unknown'
  value: string
}

type DraftUpdater = (mutate: (entry: XmlElement) => void) => void

interface HipFormProps {
  draft: XmlElement
  update: DraftUpdater
  isEnglish: boolean
}

/* -------------------------------------------------------------------------- */
/* XML helpers                                                                */
/* -------------------------------------------------------------------------- */

function nodeAt(parent: XmlElement | null | undefined, ...path: string[]): XmlElement | null {
  let current: XmlElement | null = parent ?? null
  for (const tag of path) {
    current = current?.children.find((child) => child.tag === tag) ?? null
    if (!current) return null
  }
  return current
}

function nodeTextAt(parent: XmlElement | null | undefined, ...path: string[]): string {
  return nodeAt(parent, ...path)?.text?.trim() ?? ''
}

function ensureAt(parent: XmlElement, ...path: string[]): XmlElement {
  let current = parent
  for (const tag of path) {
    let next = current.children.find((child) => child.tag === tag)
    if (!next) {
      next = emptyElement(tag)
      current.children.push(next)
    }
    current = next
  }
  return current
}

function removeChildNode(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function setChildText(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  const existing = parent.children.find((child) => child.tag === tag)
  if (!trimmed) {
    parent.children = parent.children.filter((child) => child.tag !== tag)
    return
  }
  if (existing) {
    existing.text = trimmed
    return
  }
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

function readBoolNode(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const node = nodeAt(parent, tag)
  if (!node) return fallback
  const text = node.text?.trim() ?? ''
  if (text === 'no' || text === 'false') return false
  if (text === 'yes' || text === 'true') return true
  return fallback
}

function writeBoolNode(parent: XmlElement, tag: string, value: boolean): void {
  const text = value ? 'yes' : 'no'
  const existing = parent.children.find((child) => child.tag === tag)
  if (existing) {
    existing.text = text
    return
  }
  const node = emptyElement(tag)
  node.text = text
  parent.children.push(node)
}

function writeEnumNode(parent: XmlElement, tag: string, value: string): void {
  const existing = parent.children.find((child) => child.tag === tag)
  if (!value) {
    parent.children = parent.children.filter((child) => child.tag !== tag)
    return
  }
  if (existing) {
    existing.text = value
    return
  }
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function readChoice(entry: XmlElement, criterion: string): ChoiceValue {
  const choice = nodeAt(entry, 'host-info', 'criteria', criterion, 'choice')
  if (!choice) return { mode: '', value: '' }
  const modeNode = choice.children.find(
    (child) => child.tag === 'contains' || child.tag === 'is' || child.tag === 'is-not'
  )
  if (!modeNode) return { mode: '', value: '' }
  return { mode: modeNode.tag as ChoiceMode, value: modeNode.text?.trim() ?? '' }
}

function readOs(entry: XmlElement): { vendor: string; value: string } {
  const choice = nodeAt(entry, 'host-info', 'criteria', 'os', 'choice', 'contains', 'choice')
  const vendor = choice?.children[0]
  return { vendor: vendor?.tag ?? '', value: vendor?.text?.trim() ?? '' }
}

function writeChoice(criteria: XmlElement, criterion: string, choice: ChoiceValue): void {
  removeChildNode(criteria, criterion)
  if (!choice.mode || !choice.value.trim()) return
  const node = emptyElement(criterion)
  const choiceNode = emptyElement('choice')
  const valueNode = emptyElement(choice.mode)
  valueNode.text = choice.value.trim()
  choiceNode.children.push(valueNode)
  node.children.push(choiceNode)
  criteria.children.push(node)
}

function writeOs(criteria: XmlElement, os: { vendor: string; value: string }): void {
  removeChildNode(criteria, 'os')
  if (!os.vendor) return
  const node = emptyElement('os')
  const choice = emptyElement('choice')
  const contains = emptyElement('contains')
  const vendorChoice = emptyElement('choice')
  const vendor = emptyElement(os.vendor)
  vendor.text = os.value.trim()
  vendorChoice.children.push(vendor)
  contains.children.push(vendorChoice)
  choice.children.push(contains)
  node.children.push(choice)
  criteria.children.push(node)
}

function readChoiceNode(parent: XmlElement | null | undefined, tag: string): ChoiceValue {
  const node = nodeAt(parent, tag)
  const choice = nodeAt(node, 'choice')
  if (!node || !choice) return { mode: '', value: '' }
  const modeNode = choice.children.find(
    (child) => child.tag === 'contains' || child.tag === 'is' || child.tag === 'is-not'
  )
  if (!modeNode) return { mode: '', value: '' }
  return { mode: modeNode.tag as ChoiceMode, value: modeNode.text?.trim() ?? '' }
}

function writeChoiceNode(parent: XmlElement, tag: string, value: ChoiceValue): void {
  removeChildNode(parent, tag)
  if (!value.mode) return
  const node = emptyElement(tag)
  const choice = emptyElement('choice')
  const modeNode = emptyElement(value.mode)
  if (value.value.trim()) modeNode.text = value.value.trim()
  choice.children.push(modeNode)
  node.children.push(choice)
  parent.children.push(node)
}

function readFlowChoice(
  parent: XmlElement | null | undefined,
  tag: string,
  units: Array<'days' | 'hours' | 'versions'>,
  allowNotAvailable: boolean
): FlowChoiceValue {
  const node = nodeAt(parent, tag)
  const choice = nodeAt(node, 'choice')
  if (!node || !choice) return { mode: '', unit: units[0], value: '' }
  if (allowNotAvailable && nodeAt(choice, 'not-available')) {
    return { mode: 'not-available', unit: units[0], value: '' }
  }
  for (const mode of ['within', 'not-within'] as const) {
    const branch = nodeAt(choice, mode)
    if (!branch) continue
    for (const unit of units) {
      const unitNode = nodeAt(branch, unit)
      if (unitNode) return { mode, unit, value: unitNode.text?.trim() ?? '' }
    }
    return { mode, unit: units[0], value: '' }
  }
  return { mode: '', unit: units[0], value: '' }
}

function writeFlowChoice(parent: XmlElement, tag: string, value: FlowChoiceValue): void {
  removeChildNode(parent, tag)
  if (!value.mode) return
  const node = emptyElement(tag)
  const choice = emptyElement('choice')
  if (value.mode === 'not-available') {
    choice.children.push(emptyElement('not-available'))
  } else {
    const branch = emptyElement(value.mode)
    if (value.value.trim()) {
      const unitNode = emptyElement(value.unit)
      unitNode.text = value.value.trim()
      branch.children.push(unitNode)
    }
    choice.children.push(branch)
  }
  node.children.push(choice)
  parent.children.push(node)
}

function readStringChoice(parent: XmlElement | null | undefined, tag: string): StringChoiceValue {
  const node = nodeAt(parent, tag)
  const choice = nodeAt(node, 'choice')
  if (!node || !choice) return { mode: '', value: '' }
  const branch = choice.children[0]
  if (!branch) return { mode: '', value: '' }
  const value =
    nodeAt(branch, 'versions')?.text?.trim() ??
    nodeAt(branch, 'days')?.text?.trim() ??
    branch.text?.trim() ??
    ''
  return { mode: branch.tag, value }
}

function writeStringChoice(parent: XmlElement, tag: string, value: StringChoiceValue): void {
  removeChildNode(parent, tag)
  if (!value.mode) return
  const node = emptyElement(tag)
  const choice = emptyElement('choice')
  const branch = emptyElement(value.mode)
  if (value.mode === 'within' || value.mode === 'not-within') {
    const versions = emptyElement('versions')
    versions.text = value.value.trim()
    branch.children.push(versions)
  } else {
    branch.text = value.value.trim()
  }
  choice.children.push(branch)
  node.children.push(choice)
  parent.children.push(node)
}

function readNetworkChoice(entry: XmlElement | null | undefined): NetworkChoiceValue {
  const network = nodeAt(entry, 'network-info', 'criteria', 'network')
  const choice = nodeAt(network, 'choice')
  const mode = choice?.children.find((child) => child.tag === 'is' || child.tag === 'is-not')
  if (!mode) return { mode: '', type: '', value: '' }
  const typeNode = mode.children[0]
  if (!typeNode) return { mode: mode.tag as 'is' | 'is-not', type: '', value: '' }
  const value =
    typeNode.tag === 'wifi'
      ? nodeTextAt(typeNode, 'ssid')
      : typeNode.tag === 'mobile'
        ? nodeTextAt(typeNode, 'carrier')
        : ''
  return {
    mode: mode.tag as 'is' | 'is-not',
    type: typeNode.tag as NetworkChoiceValue['type'],
    value
  }
}

function writeNetworkChoice(entry: XmlElement, value: NetworkChoiceValue): void {
  const criteria = ensureAt(entry, 'network-info', 'criteria')
  removeChildNode(criteria, 'network')
  if (!value.mode || !value.type) return
  const network = emptyElement('network')
  const choice = emptyElement('choice')
  const mode = emptyElement(value.mode)
  const typeNode = emptyElement(value.type)
  if (value.type === 'wifi' && value.value.trim()) {
    const ssid = emptyElement('ssid')
    ssid.text = value.value.trim()
    typeNode.children.push(ssid)
  }
  if (value.type === 'mobile' && value.value.trim()) {
    const carrier = emptyElement('carrier')
    carrier.text = value.value.trim()
    typeNode.children.push(carrier)
  }
  mode.children.push(typeNode)
  choice.children.push(mode)
  network.children.push(choice)
  criteria.children.push(network)
}

function readMemberStrings(parent: XmlElement | null | undefined, tag: string): string[] {
  return (nodeAt(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function writeMemberStrings(parent: XmlElement, tag: string, values: string[]): void {
  const clean = values.map((value) => value.trim()).filter(Boolean)
  const existing = parent.children.find((child) => child.tag === tag)
  if (clean.length === 0) {
    parent.children = parent.children.filter((child) => child.tag !== tag)
    return
  }
  let node = existing
  if (!node) {
    node = emptyElement(tag)
    parent.children.push(node)
  }
  // Keep any unknown children or attributes on the container; only the member
  // list is managed by the HIP form.
  node.children = node.children.filter((child) => child.tag !== 'member')
  for (const value of clean) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
}

function uniqueChildName(parent: XmlElement, prefix: string): string {
  const names = new Set(
    (parent.children ?? [])
      .filter((child) => child.tag === 'entry')
      .map((child) => child.attributes.name ?? '')
  )
  let index = 1
  let candidate = `${prefix}-${index}`
  while (names.has(candidate)) {
    index += 1
    candidate = `${prefix}-${index}`
  }
  return candidate
}

function uniqueListName(values: string[], prefix: string): string {
  const existing = new Set(values)
  let index = 1
  let candidate = `${prefix}-${index}`
  while (existing.has(candidate)) {
    index += 1
    candidate = `${prefix}-${index}`
  }
  return candidate
}

function readPresenceValue(parent: XmlElement | null | undefined, tag: string): string {
  const node = nodeAt(parent, tag)
  if (!node) return ''
  return node.children.find((child) => child.tag === 'yes' || child.tag === 'no')?.tag ?? ''
}

function writePresenceValue(parent: XmlElement, tag: string, value: string): void {
  if (!value) {
    removeChildNode(parent, tag)
    return
  }
  const existing = nodeAt(parent, tag)
  const existingBranch = existing?.children.find((child) => child.tag === 'yes' || child.tag === 'no')
  if (existingBranch?.tag === value) return
  removeChildNode(parent, tag)
  const node = emptyElement(tag)
  const branch = emptyElement(value)
  if (value === 'yes' && existing) {
    const yesBranch = nodeAt(existing, 'yes')
    if (yesBranch) branch.children.push(...yesBranch.children)
  }
  node.children.push(branch)
  parent.children.push(node)
}

function configuredCategories(entry: XmlElement, isEnglish: boolean): string {
  const labels = SECTION_LABELS.filter(([tag]) => Boolean(nodeAt(entry, tag))).map(([, en, zh]) =>
    isEnglish ? en : zh
  )
  return labels.length > 0 ? labels.join(', ') : '—'
}

function collectVendors(entry: XmlElement): string[] {
  const found = new Set<string>()
  const addVendorEntry = (vendorEntry: XmlElement): void => {
    const name = vendorEntry.attributes.name?.trim()
    if (name) {
      found.add(name)
      return
    }
    for (const product of vendorEntry.children.filter((child) => child.tag === 'product')) {
      for (const member of product.children.filter((child) => child.tag === 'member')) {
        const value = member.text?.trim()
        if (value) found.add(value)
      }
    }
  }
  const walk = (node: XmlElement): void => {
    if (node.tag === 'vendor') {
      const entries = node.children.filter((child) => child.tag === 'entry')
      if (entries.length > 0) {
        for (const vendorEntry of entries) addVendorEntry(vendorEntry)
      } else {
        for (const member of node.children.filter((child) => child.tag === 'member')) {
          const value = member.text?.trim()
          if (value) found.add(value)
        }
      }
      return
    }
    for (const child of node.children) walk(child)
  }
  walk(entry)
  return [...found]
}

function criteriaCount(entry: XmlElement): number {
  return CRITERIA_TAGS.filter((tag) => Boolean(nodeAt(entry, tag))).length
}

function hipRowSearchText(row: HipRow, isEnglish: boolean): string {
  return [
    row.name,
    rowLocation(row, isEnglish),
    configuredCategories(row.entry, isEnglish),
    String(criteriaCount(row.entry)),
    collectVendors(row.entry).join(' '),
    nodeTextAt(row.entry, 'description')
  ]
    .join(' ')
    .toLowerCase()
}

async function loadHipRows(
  xpath: string,
  pathSteps: PathStep[],
  source: HipSource,
  location: string
): Promise<HipRow[]> {
  try {
    const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath }))
    let node = parseConfigResponse(result.raw, pathSteps)
    if (!node && source === 'predefined') {
      // Some PAN-OS versions return the requested subtree at the result root.
      node = parseConfigResponse(result.raw, [{ key: 'hip-objects' }])
    }
    return (node?.children ?? [])
      .filter(
        (child): child is XmlElement =>
          child.tag === 'entry' && Boolean(child.attributes.name)
      )
      .map((entry) => ({
        key: `${source}:${entry.attributes.name ?? ''}`,
        name: entry.attributes.name ?? '',
        location,
        source,
        entry
      }))
  } catch (loadError) {
    if (isMissingNodeError(loadError)) return []
    throw loadError
  }
}

/* -------------------------------------------------------------------------- */
/* Shared native controls                                                     */
/* -------------------------------------------------------------------------- */

interface SelectCheckboxProps {
  checked: boolean
  indeterminate?: boolean
  disabled?: boolean
  label?: string
  ariaLabel?: string
  title?: string
  onChange: (checked: boolean) => void
}

function SelectCheckbox({
  checked,
  indeterminate = false,
  disabled = false,
  label,
  ariaLabel,
  title,
  onChange
}: SelectCheckboxProps): JSX.Element {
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

interface SelectOption {
  value: string
  label: string
}

function HipSelectRow({
  label,
  value,
  options,
  onChange,
  disabled = false
}: {
  label: string
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  disabled?: boolean
}): JSX.Element {
  return (
    <div className="hip-criterion-row is-single">
      <span className="hip-criterion-label">{label}</span>
      <SelectInput
        value={value}
        aria-label={label}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </SelectInput>
    </div>
  )
}

function HipChoiceRow({
  label,
  value,
  onChange,
  isEnglish,
  maxLength = 255,
  placeholder
}: {
  label: string
  value: ChoiceValue
  onChange: (value: ChoiceValue) => void
  isEnglish: boolean
  maxLength?: number
  placeholder?: string
}): JSX.Element {
  return (
    <div className="hip-criterion-row">
      <span className="hip-criterion-label">{label}</span>
      <SelectInput
        value={value.mode}
        aria-label={`${label} ${isEnglish ? 'condition' : '条件'}`}
        onChange={(event) =>
          onChange({ mode: event.target.value as ChoiceMode, value: value.value })
        }
      >
        <option value="">{isEnglish ? 'None' : '无'}</option>
        <option value="contains">{isEnglish ? 'Contains' : '包含'}</option>
        <option value="is">{isEnglish ? 'Is' : '等于'}</option>
        <option value="is-not">{isEnglish ? 'Is Not' : '不等于'}</option>
      </SelectInput>
      {value.mode ? (
        <TextInput
          value={value.value}
          maxLength={maxLength}
          spellCheck={false}
          aria-label={`${label} ${isEnglish ? 'value' : '值'}`}
          placeholder={placeholder}
          onChange={(event) => onChange({ mode: value.mode, value: event.target.value })}
        />
      ) : (
        <span />
      )}
    </div>
  )
}

function HipFlowRow({
  label,
  value,
  onChange,
  isEnglish,
  units,
  allowNotAvailable,
  idPrefix
}: {
  label: string
  value: FlowChoiceValue
  onChange: (value: FlowChoiceValue) => void
  isEnglish: boolean
  units: Array<{ key: 'days' | 'hours' | 'versions'; en: string; zh: string }>
  allowNotAvailable: boolean
  idPrefix: string
}): JSX.Element {
  return (
    <div className="hip-criterion-row">
      <span className="hip-criterion-label">{label}</span>
      <SelectInput
        value={value.mode}
        aria-label={`${label} ${isEnglish ? 'condition' : '条件'}`}
        onChange={(event) =>
          onChange({
            ...value,
            mode: event.target.value as FlowChoiceValue['mode'],
            value: event.target.value === 'not-available' ? '' : value.value
          })
        }
      >
        <option value="">{isEnglish ? 'None' : '无'}</option>
        {allowNotAvailable ? (
          <option value="not-available">{isEnglish ? 'Not Available' : '不可用'}</option>
        ) : null}
        <option value="within">{isEnglish ? 'Within' : '在...内'}</option>
        <option value="not-within">{isEnglish ? 'Not Within' : '不在...内'}</option>
      </SelectInput>
      {value.mode === 'within' || value.mode === 'not-within' ? (
        <div className="hip-flow-value">
          <TextInput
            id={`hip-${idPrefix}-value`}
            value={value.value}
            inputMode="numeric"
            maxLength={6}
            spellCheck={false}
            aria-label={`${label} ${isEnglish ? 'value' : '值'}`}
            onChange={(event) =>
              onChange({ ...value, value: event.target.value.replace(/[^\d]/g, '') })
            }
          />
          <SelectInput
            value={value.unit}
            aria-label={isEnglish ? 'Unit' : '单位'}
            onChange={(event) =>
              onChange({ ...value, unit: event.target.value as FlowChoiceValue['unit'] })
            }
          >
            {units.map((unit) => (
              <option key={unit.key} value={unit.key}>
                {isEnglish ? unit.en : unit.zh}
              </option>
            ))}
          </SelectInput>
        </div>
      ) : (
        <span />
      )}
    </div>
  )
}

const STRING_CHOICE_OPTIONS: Array<{ key: string; en: string; zh: string }> = [
  { key: '', en: 'None', zh: '无' },
  { key: 'is', en: 'Is', zh: '等于' },
  { key: 'is-not', en: 'Is Not', zh: '不等于' },
  { key: 'contains', en: 'Contains', zh: '包含' },
  { key: 'greater-equal', en: 'Greater Than or Equal', zh: '大于等于' },
  { key: 'greater-than', en: 'Greater Than', zh: '大于' },
  { key: 'less-equal', en: 'Less Than or Equal', zh: '小于等于' },
  { key: 'less-than', en: 'Less Than', zh: '小于' },
  { key: 'within', en: 'Within', zh: '在...内' },
  { key: 'not-within', en: 'Not Within', zh: '不在...内' }
]

function HipStringChoiceRow({
  label,
  value,
  onChange,
  isEnglish,
  optionKeys
}: {
  label: string
  value: StringChoiceValue
  onChange: (value: StringChoiceValue) => void
  isEnglish: boolean
  optionKeys?: string[]
}): JSX.Element {
  const options = optionKeys
    ? STRING_CHOICE_OPTIONS.filter((option) => optionKeys.includes(option.key))
    : STRING_CHOICE_OPTIONS
  return (
    <div className="hip-criterion-row">
      <span className="hip-criterion-label">{label}</span>
      <SelectInput
        value={value.mode}
        aria-label={`${label} ${isEnglish ? 'condition' : '条件'}`}
        onChange={(event) =>
          onChange({ mode: event.target.value, value: event.target.value ? value.value : '' })
        }
      >
        {options.map((option) => (
          <option key={option.key} value={option.key}>
            {isEnglish ? option.en : option.zh}
          </option>
        ))}
      </SelectInput>
      {value.mode ? (
        <TextInput
          value={value.value}
          spellCheck={false}
          aria-label={`${label} ${isEnglish ? 'value' : '值'}`}
          onChange={(event) => onChange({ ...value, value: event.target.value })}
        />
      ) : (
        <span />
      )}
    </div>
  )
}

function HipSubTabs({
  tabs,
  active,
  onChange
}: {
  tabs: Array<{ key: string; label: string }>
  active: string
  onChange: (key: string) => void
}): JSX.Element {
  return (
    <div className="segmented hip-subtabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={active === tab.key}
          className={active === tab.key ? 'is-active' : ''}
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

function HipCategoryShell({
  title,
  enabled,
  onToggle,
  isEnglish,
  children,
  note
}: {
  title: string
  enabled: boolean
  onToggle: (checked: boolean) => void
  isEnglish: boolean
  children: ReactNode
  note?: string
}): JSX.Element {
  return (
    <section className="hip-section">
      <div className="hip-section-head">
        <div>
          <Checkbox
            label={title}
            checked={enabled}
            onChange={(event) => onToggle(event.target.checked)}
          />
        </div>
        <Badge tone={enabled ? 'blue' : 'neutral'}>
          {enabled
            ? isEnglish
              ? 'Enabled'
              : '已启用'
            : isEnglish
              ? 'Disabled'
              : '未启用'}
        </Badge>
      </div>
      <fieldset className="hip-fieldset" disabled={!enabled}>
        {children}
      </fieldset>
      {note ? <p className="hip-section-note">{note}</p> : null}
    </section>
  )
}

const DAY_UNITS: Array<{ key: 'days'; en: string; zh: string }> = [
  { key: 'days', en: 'Days', zh: '天' }
]
const DAY_HOUR_UNITS: Array<{ key: 'days' | 'hours'; en: string; zh: string }> = [
  { key: 'days', en: 'Days', zh: '天' },
  { key: 'hours', en: 'Hours', zh: '小时' }
]
const DAY_VERSION_UNITS: Array<{ key: 'days' | 'versions'; en: string; zh: string }> = [
  { key: 'days', en: 'Days', zh: '天' },
  { key: 'versions', en: 'Versions', zh: '版本' }
]
const SEVERITY_OPTION_KEYS = ['', 'greater-equal', 'greater-than', 'is', 'is-not', 'less-equal', 'less-than']

function HipCriteriaFlags({
  draft,
  update,
  sectionTag,
  isEnglish,
  showIsEnabled,
  right
}: {
  draft: XmlElement
  update: DraftUpdater
  sectionTag: string
  isEnglish: boolean
  showIsEnabled?: boolean
  right?: ReactNode
}): JSX.Element {
  const criteria = nodeAt(draft, sectionTag, 'criteria')
  return (
    <div className="hip-flags-row">
      <Checkbox
        label={isEnglish ? 'Is Installed' : '已安装'}
        checked={readBoolNode(criteria, 'is-installed', true)}
        onChange={(event) =>
          update((entry) =>
            writeBoolNode(
              ensureAt(entry, sectionTag, 'criteria'),
              'is-installed',
              event.target.checked
            )
          )
        }
      />
      <div className="hip-flags-right">
        {right ??
          (showIsEnabled ? (
            <label className="hip-inline-field">
              <span>{isEnglish ? 'Is Enabled' : '已启用'}</span>
              <SelectInput
                value={nodeTextAt(criteria, 'is-enabled')}
                onChange={(event) =>
                  update((entry) =>
                    writeEnumNode(
                      ensureAt(entry, sectionTag, 'criteria'),
                      'is-enabled',
                      event.target.value
                    )
                  )
                }
              >
                <option value="">{isEnglish ? 'None' : '无'}</option>
                <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
                <option value="no">{isEnglish ? 'No' : '否'}</option>
                <option value="not-available">{isEnglish ? 'Not Available' : '不可用'}</option>
              </SelectInput>
            </label>
          ) : null)}
      </div>
    </div>
  )
}

function HipVendorTable({
  draft,
  update,
  sectionTag,
  isEnglish
}: {
  draft: XmlElement
  update: DraftUpdater
  sectionTag: string
  isEnglish: boolean
}): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const vendors = (nodeAt(draft, sectionTag, 'vendor')?.children ?? []).filter(
    (child) => child.tag === 'entry'
  )
  const toggleAll = (checked: boolean): void =>
    setSelected(checked ? vendors.map((_, index) => index) : [])
  const toggleRow = (index: number, checked: boolean): void =>
    setSelected((current) =>
      checked ? [...current.filter((item) => item !== index), index] : current.filter((item) => item !== index)
    )
  const updateVendor = (index: number, mutate: (entry: XmlElement) => void): void => {
    update((entry) => {
      const array = ensureAt(entry, sectionTag, 'vendor')
      const rows = array.children.filter((child) => child.tag === 'entry')
      const row = rows[index]
      if (row) mutate(row)
    })
  }
  const removeSelected = (): void => {
    update((entry) => {
      const array = ensureAt(entry, sectionTag, 'vendor')
      const rows = array.children.filter((child) => child.tag === 'entry')
      const remove = new Set(selected.map((index) => rows[index]).filter(Boolean))
      array.children = array.children.filter((child) => !remove.has(child))
    })
    setSelected([])
  }
  return (
    <div className="hip-table-section">
      <div className="hip-table-wrap">
        <table className="data-table hip-subtable">
          <thead>
            <tr>
              <th className="bulk-select-col" scope="col">
                <SelectCheckbox
                  checked={vendors.length > 0 && selected.length === vendors.length}
                  indeterminate={selected.length > 0 && selected.length < vendors.length}
                  ariaLabel={isEnglish ? 'Select all vendors' : '选择所有厂商'}
                  onChange={toggleAll}
                />
              </th>
              <th>{isEnglish ? 'Vendor' : '厂商'}</th>
              <th>{isEnglish ? 'Product' : '产品'}</th>
            </tr>
          </thead>
          <tbody>
            {vendors.length === 0 ? (
              <tr>
                <td colSpan={3} className="hip-table-empty">
                  <span className="muted">{isEnglish ? 'No vendors configured.' : '尚未配置厂商。'}</span>
                </td>
              </tr>
            ) : (
              vendors.map((row, index) => (
                <tr key={index}>
                  <td className="bulk-select-col">
                    <SelectCheckbox
                      checked={selected.includes(index)}
                      ariaLabel={
                        isEnglish ? `Select vendor ${index + 1}` : `选择厂商 ${index + 1}`
                      }
                      onChange={(checked) => toggleRow(index, checked)}
                    />
                  </td>
                  <td>
                    <TextInput
                      value={row.attributes.name ?? ''}
                      spellCheck={false}
                      aria-label={isEnglish ? `Vendor ${index + 1}` : `厂商 ${index + 1}`}
                      onChange={(event) =>
                        updateVendor(index, (target) => {
                          target.attributes.name = event.target.value
                        })
                      }
                    />
                  </td>
                  <td>
                    <TextInput
                      value={readMemberStrings(row, 'product').join(', ')}
                      spellCheck={false}
                      aria-label={isEnglish ? `Product ${index + 1}` : `产品 ${index + 1}`}
                      onChange={(event) =>
                        updateVendor(index, (target) =>
                          writeMemberStrings(target, 'product', event.target.value.split(','))
                        )
                      }
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="hip-table-actions">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={() => {
            update((entry) => {
              const array = ensureAt(entry, sectionTag, 'vendor')
              array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'vendor') }))
            })
            setSelected([])
          }}
        >
          {isEnglish ? 'Add' : '添加'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<Trash2 size={14} />}
          disabled={selected.length === 0}
          onClick={removeSelected}
        >
          {isEnglish ? 'Delete' : '删除'}
        </Button>
      </div>
    </div>
  )
}

function HipExcludeVendor({
  draft,
  update,
  sectionTag,
  isEnglish
}: {
  draft: XmlElement
  update: DraftUpdater
  sectionTag: string
  isEnglish: boolean
}): JSX.Element {
  return (
    <div className="hip-inline-check">
      <Checkbox
        label={isEnglish ? 'Exclude Vendor' : '排除厂商'}
        checked={readBoolNode(nodeAt(draft, sectionTag), 'exclude-vendor', false)}
        onChange={(event) =>
          update((entry) =>
            writeBoolNode(ensureAt(entry, sectionTag), 'exclude-vendor', event.target.checked)
          )
        }
      />
    </div>
  )
}

function HipNetworkInfoSection({
  draft,
  update,
  isEnglish
}: HipFormProps): JSX.Element {
  const enabled = Boolean(nodeAt(draft, 'network-info'))
  const network = readNetworkChoice(draft)
  const change = (next: NetworkChoiceValue): void => update((entry) => writeNetworkChoice(entry, next))
  return (
    <section className="hip-section">
      <div className="hip-section-head">
        <div>
          <Checkbox
            label={isEnglish ? 'Mobile Device Network Info' : '移动设备网络信息'}
            checked={enabled}
            onChange={(event) =>
              update((entry) => {
                if (event.target.checked) ensureAt(entry, 'network-info', 'criteria')
                else removeChildNode(entry, 'network-info')
              })
            }
          />
        </div>
        <Badge tone={enabled ? 'blue' : 'neutral'}>
          {enabled
            ? isEnglish
              ? 'Enabled'
              : '已启用'
            : isEnglish
              ? 'Disabled'
              : '未启用'}
        </Badge>
      </div>
      <div className="hip-criteria">
        <div className="hip-criterion-row is-network">
          <span className="hip-criterion-label">{isEnglish ? 'Network' : '网络'}</span>
          <SelectInput
            value={network.mode}
            aria-label={isEnglish ? 'Network condition' : '网络条件'}
            onChange={(event) => {
              const mode = event.target.value as NetworkChoiceValue['mode']
              change({
                mode,
                type: mode ? network.type || 'wifi' : '',
                value: mode ? network.value : ''
              })
            }}
          >
            <option value="">{isEnglish ? 'None' : '无'}</option>
            <option value="is">{isEnglish ? 'Is' : '等于'}</option>
            <option value="is-not">{isEnglish ? 'Is Not' : '不等于'}</option>
          </SelectInput>
          {network.mode ? (
            <SelectInput
              value={network.type}
              aria-label={isEnglish ? 'Network type' : '网络类型'}
              onChange={(event) =>
                change({
                  ...network,
                  type: event.target.value as NetworkChoiceValue['type'],
                  value: ''
                })
              }
            >
              <option value="wifi">Wi-Fi</option>
              <option value="mobile">{isEnglish ? 'Mobile' : '移动网络'}</option>
              <option value="ethernet">{isEnglish ? 'Ethernet' : '以太网'}</option>
              <option value="unknown">{isEnglish ? 'Unknown' : '未知'}</option>
            </SelectInput>
          ) : null}
          {network.mode && (network.type === 'wifi' || network.type === 'mobile') ? (
            <TextInput
              value={network.value}
              spellCheck={false}
              aria-label={network.type === 'wifi' ? 'SSID' : isEnglish ? 'Carrier' : '运营商'}
              placeholder={network.type === 'wifi' ? 'SSID' : isEnglish ? 'Carrier' : '运营商'}
              onChange={(event) => change({ ...network, value: event.target.value })}
            />
          ) : null}
        </div>
      </div>
      <p className="hip-section-note">
        {isEnglish
          ? 'This match criteria applies to mobile devices only.'
          : '此匹配条件仅适用于移动设备。'}
      </p>
    </section>
  )
}

function HipAppTable({
  draft,
  update,
  isEnglish,
  path,
  label
}: HipFormProps & { path: string[]; label?: string }): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const rows = (nodeAt(draft, ...path)?.children ?? []).filter((child) => child.tag === 'entry')
  const updateArray = (mutate: (array: XmlElement) => void): void =>
    update((entry) => mutate(ensureAt(entry, ...path)))
  const updateRow = (index: number, mutate: (row: XmlElement) => void): void =>
    updateArray((array) => {
      const row = array.children.filter((child) => child.tag === 'entry')[index]
      if (row) mutate(row)
    })
  const removeSelected = (): void => {
    updateArray((array) => {
      const entries = array.children.filter((child) => child.tag === 'entry')
      const remove = new Set(selected.map((index) => entries[index]).filter(Boolean))
      array.children = array.children.filter((child) => !remove.has(child))
    })
    setSelected([])
  }
  return (
    <div className="hip-table-section">
      {label ? <div className="hip-table-label">{label}</div> : null}
      <div className="hip-table-wrap">
        <table className="data-table hip-subtable">
          <thead>
            <tr>
              <th className="bulk-select-col" scope="col">
                <SelectCheckbox
                  checked={rows.length > 0 && selected.length === rows.length}
                  indeterminate={selected.length > 0 && selected.length < rows.length}
                  ariaLabel={isEnglish ? 'Select all applications' : '选择所有应用'}
                  onChange={(checked) =>
                    setSelected(checked ? rows.map((_, index) => index) : [])
                  }
                />
              </th>
              <th>{isEnglish ? 'Package' : '软件包'}</th>
              <th>{isEnglish ? 'Hash' : '哈希'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3} className="hip-table-empty">
                  <span className="muted">{isEnglish ? 'No applications.' : '暂无应用。'}</span>
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr key={index}>
                  <td className="bulk-select-col">
                    <SelectCheckbox
                      checked={selected.includes(index)}
                      ariaLabel={
                        isEnglish
                          ? `Select application ${index + 1}`
                          : `选择应用 ${index + 1}`
                      }
                      onChange={(checked) =>
                        setSelected((current) =>
                          checked
                            ? [...current.filter((item) => item !== index), index]
                            : current.filter((item) => item !== index)
                        )
                      }
                    />
                  </td>
                  <td>
                    <TextInput
                      value={nodeTextAt(row, 'package')}
                      spellCheck={false}
                      aria-label={isEnglish ? `Package ${index + 1}` : `软件包 ${index + 1}`}
                      onChange={(event) =>
                        updateRow(index, (target) =>
                          setChildText(target, 'package', event.target.value)
                        )
                      }
                    />
                  </td>
                  <td>
                    <TextInput
                      value={nodeTextAt(row, 'hash')}
                      spellCheck={false}
                      aria-label={isEnglish ? `Hash ${index + 1}` : `哈希 ${index + 1}`}
                      onChange={(event) =>
                        updateRow(index, (target) =>
                          setChildText(target, 'hash', event.target.value)
                        )
                      }
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="hip-table-actions">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={() => {
            updateArray((array) => {
              array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'app') }))
            })
            setSelected([])
          }}
        >
          {isEnglish ? 'Add' : '添加'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<Trash2 size={14} />}
          disabled={selected.length === 0}
          onClick={removeSelected}
        >
          {isEnglish ? 'Delete' : '删除'}
        </Button>
      </div>
    </div>
  )
}

function HipMobileDeviceForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [sub, setSub] = useState<'device' | 'settings' | 'apps'>('device')
  const [appsTab, setAppsTab] = useState<'criteria' | 'include'>('criteria')
  const enabled = Boolean(nodeAt(draft, 'mobile-device'))
  const criteria = nodeAt(draft, 'mobile-device', 'criteria')
  const applications = nodeAt(draft, 'mobile-device', 'criteria', 'applications')
  const updateCriteria = (mutate: (target: XmlElement) => void): void =>
    update((entry) => mutate(ensureAt(entry, 'mobile-device', 'criteria')))
  const updateApplications = (mutate: (target: XmlElement) => void): void =>
    update((entry) => mutate(ensureAt(entry, 'mobile-device', 'criteria', 'applications')))
  const hasMalware = readPresenceValue(applications, 'has-malware')
  return (
    <HipCategoryShell
      title={isEnglish ? 'Mobile Device' : '移动设备'}
      enabled={enabled}
      isEnglish={isEnglish}
      onToggle={(checked) =>
        update((entry) => {
          if (checked) ensureAt(entry, 'mobile-device', 'criteria')
          else removeChildNode(entry, 'mobile-device')
        })
      }
      note={
        isEnglish
          ? 'To collect mobile device attributes and utilize them in HIP enforcement policies, GlobalProtect requires an MDM system. For supported systems, please see the admin guide for your PAN-OS version.'
          : '要在 HIP 强制策略中使用移动设备属性，GlobalProtect 需要 MDM 系统。支持的系统请参阅当前 PAN-OS 版本的管理员指南。'
      }
    >
      <HipSubTabs
        active={sub}
        onChange={(key) => setSub(key as 'device' | 'settings' | 'apps')}
        tabs={[
          { key: 'device', label: isEnglish ? 'Device' : '设备' },
          { key: 'settings', label: isEnglish ? 'Settings' : '设置' },
          { key: 'apps', label: isEnglish ? 'Apps' : '应用' }
        ]}
      />
      {sub === 'device' ? (
        <div className="hip-criteria hip-subtab-body">
          <HipChoiceRow
            label={isEnglish ? 'Model' : '型号'}
            value={readChoiceNode(criteria, 'model')}
            onChange={(value) =>
              updateCriteria((target) => writeChoiceNode(target, 'model', value))
            }
            isEnglish={isEnglish}
          />
          <HipChoiceRow
            label={isEnglish ? 'Tag' : '标签'}
            value={readChoiceNode(criteria, 'tag')}
            onChange={(value) =>
              updateCriteria((target) => writeChoiceNode(target, 'tag', value))
            }
            isEnglish={isEnglish}
          />
          <HipChoiceRow
            label={isEnglish ? 'Phone Number' : '电话号码'}
            value={readChoiceNode(criteria, 'phone-number')}
            onChange={(value) =>
              updateCriteria((target) => writeChoiceNode(target, 'phone-number', value))
            }
            isEnglish={isEnglish}
          />
          <HipChoiceRow
            label="IMEI"
            value={readChoiceNode(criteria, 'imei')}
            onChange={(value) =>
              updateCriteria((target) => writeChoiceNode(target, 'imei', value))
            }
            isEnglish={isEnglish}
          />
        </div>
      ) : null}
      {sub === 'settings' ? (
        <div className="hip-criteria hip-subtab-body">
          <HipSelectRow
            label={isEnglish ? 'Passcode' : '密码'}
            value={nodeTextAt(criteria, 'passcode-set')}
            onChange={(value) =>
              updateCriteria((target) => writeEnumNode(target, 'passcode-set', value))
            }
            options={[
              { value: '', label: isEnglish ? 'None' : '无' },
              { value: 'yes', label: isEnglish ? 'Yes' : '是' },
              { value: 'no', label: isEnglish ? 'No' : '否' }
            ]}
          />
          <HipSelectRow
            label={isEnglish ? 'Rooted/Jailbroken' : '已 Root/越狱'}
            value={nodeTextAt(criteria, 'jailbroken')}
            onChange={(value) =>
              updateCriteria((target) => writeEnumNode(target, 'jailbroken', value))
            }
            options={[
              { value: '', label: isEnglish ? 'None' : '无' },
              { value: 'yes', label: isEnglish ? 'Yes' : '是' },
              { value: 'no', label: isEnglish ? 'No' : '否' }
            ]}
          />
          <HipSelectRow
            label={isEnglish ? 'Disk Encryption' : '磁盘加密'}
            value={nodeTextAt(criteria, 'disk-encrypted')}
            onChange={(value) =>
              updateCriteria((target) => writeEnumNode(target, 'disk-encrypted', value))
            }
            options={[
              { value: '', label: isEnglish ? 'None' : '无' },
              { value: 'yes', label: isEnglish ? 'Yes' : '是' },
              { value: 'no', label: isEnglish ? 'No' : '否' }
            ]}
          />
          <HipFlowRow
            label={isEnglish ? 'Time Since Last Check-in' : '距上次签到时间'}
            value={readFlowChoice(criteria, 'last-checkin-time', ['days'], false)}
            onChange={(value) =>
              updateCriteria((target) => writeFlowChoice(target, 'last-checkin-time', value))
            }
            isEnglish={isEnglish}
            units={DAY_UNITS}
            allowNotAvailable={false}
            idPrefix="mobile-checkin"
          />
        </div>
      ) : null}
      {sub === 'apps' ? (
        <div className="hip-subsection hip-subtab-body">
          <div className="hip-subsection-head">
            <h4>{isEnglish ? 'Apps' : '应用'}</h4>
          </div>
          <HipSubTabs
            active={appsTab}
            onChange={(key) => setAppsTab(key as 'criteria' | 'include')}
            tabs={[
              { key: 'criteria', label: isEnglish ? 'Criteria' : '条件' },
              { key: 'include', label: isEnglish ? 'Include' : '包含' }
            ]}
          />
          {appsTab === 'criteria' ? (
            <>
              <HipSelectRow
                label={isEnglish ? 'Has Malware' : '存在恶意软件'}
                value={hasMalware}
                onChange={(value) =>
                  updateApplications((target) =>
                    writePresenceValue(target, 'has-malware', value)
                  )
                }
                options={[
                  { value: '', label: isEnglish ? 'None' : '无' },
                  { value: 'yes', label: isEnglish ? 'Yes' : '是' },
                  { value: 'no', label: isEnglish ? 'No' : '否' }
                ]}
              />
              {hasMalware === 'yes' ? (
                <HipAppTable
                  label={isEnglish ? 'Exclude' : '排除'}
                  path={[
                    'mobile-device',
                    'criteria',
                    'applications',
                    'has-malware',
                    'yes',
                    'excludes'
                  ]}
                  draft={draft}
                  update={update}
                  isEnglish={isEnglish}
                />
              ) : null}
            </>
          ) : (
            <>
              <HipSelectRow
                label={isEnglish ? 'Has apps that are not managed' : '存在未受管应用'}
                value={nodeTextAt(applications, 'has-unmanaged-app')}
                onChange={(value) =>
                  updateApplications((target) =>
                    writeEnumNode(target, 'has-unmanaged-app', value)
                  )
                }
                options={[
                  { value: '', label: isEnglish ? 'None' : '无' },
                  { value: 'yes', label: isEnglish ? 'Yes' : '是' },
                  { value: 'no', label: isEnglish ? 'No' : '否' }
                ]}
              />
              <HipAppTable
                path={['mobile-device', 'criteria', 'applications', 'includes']}
                draft={draft}
                update={update}
                isEnglish={isEnglish}
              />
            </>
          )}
        </div>
      ) : null}
    </HipCategoryShell>
  )
}

function HipFirewallForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  return (
    <HipCategoryShell
      title={isEnglish ? 'Firewall' : '防火墙'}
      enabled={Boolean(nodeAt(draft, 'firewall'))}
      isEnglish={isEnglish}
      onToggle={(checked) =>
        update((entry) => {
          if (checked) ensureAt(entry, 'firewall', 'criteria')
          else removeChildNode(entry, 'firewall')
        })
      }
    >
      <HipCriteriaFlags
        draft={draft}
        update={update}
        sectionTag="firewall"
        isEnglish={isEnglish}
        showIsEnabled
      />
      <HipVendorTable
        draft={draft}
        update={update}
        sectionTag="firewall"
        isEnglish={isEnglish}
      />
      <HipExcludeVendor
        draft={draft}
        update={update}
        sectionTag="firewall"
        isEnglish={isEnglish}
      />
    </HipCategoryShell>
  )
}

function HipDlpForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  return (
    <HipCategoryShell
      title={isEnglish ? 'Data Loss Prevention' : '数据丢失防护'}
      enabled={Boolean(nodeAt(draft, 'data-loss-prevention'))}
      isEnglish={isEnglish}
      onToggle={(checked) =>
        update((entry) => {
          if (checked) ensureAt(entry, 'data-loss-prevention', 'criteria')
          else removeChildNode(entry, 'data-loss-prevention')
        })
      }
    >
      <HipCriteriaFlags
        draft={draft}
        update={update}
        sectionTag="data-loss-prevention"
        isEnglish={isEnglish}
        showIsEnabled
      />
      <HipVendorTable
        draft={draft}
        update={update}
        sectionTag="data-loss-prevention"
        isEnglish={isEnglish}
      />
      <HipExcludeVendor
        draft={draft}
        update={update}
        sectionTag="data-loss-prevention"
        isEnglish={isEnglish}
      />
    </HipCategoryShell>
  )
}

function HipDiskBackupForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const criteria = nodeAt(draft, 'disk-backup', 'criteria')
  return (
    <HipCategoryShell
      title={isEnglish ? 'Disk Backup' : '磁盘备份'}
      enabled={Boolean(nodeAt(draft, 'disk-backup'))}
      isEnglish={isEnglish}
      onToggle={(checked) =>
        update((entry) => {
          if (checked) ensureAt(entry, 'disk-backup', 'criteria')
          else removeChildNode(entry, 'disk-backup')
        })
      }
    >
      <HipCriteriaFlags
        draft={draft}
        update={update}
        sectionTag="disk-backup"
        isEnglish={isEnglish}
      />
      <HipFlowRow
        label={isEnglish ? 'Last Backup Time' : '最后备份时间'}
        value={readFlowChoice(criteria, 'last-backup-time', ['days', 'hours'], true)}
        onChange={(value) =>
          update((entry) =>
            writeFlowChoice(
              ensureAt(entry, 'disk-backup', 'criteria'),
              'last-backup-time',
              value
            )
          )
        }
        isEnglish={isEnglish}
        units={DAY_HOUR_UNITS}
        allowNotAvailable
        idPrefix="backup-time"
      />
      <HipVendorTable
        draft={draft}
        update={update}
        sectionTag="disk-backup"
        isEnglish={isEnglish}
      />
      <HipExcludeVendor
        draft={draft}
        update={update}
        sectionTag="disk-backup"
        isEnglish={isEnglish}
      />
    </HipCategoryShell>
  )
}

function HipAntiMalwareForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const criteria = nodeAt(draft, 'anti-malware', 'criteria')
  const realTimeProtection = (
    <label className="hip-inline-field">
      <span>{isEnglish ? 'Real Time Protection' : '实时保护'}</span>
      <SelectInput
        value={nodeTextAt(criteria, 'real-time-protection')}
        onChange={(event) =>
          update((entry) =>
            writeEnumNode(
              ensureAt(entry, 'anti-malware', 'criteria'),
              'real-time-protection',
              event.target.value
            )
          )
        }
      >
        <option value="">{isEnglish ? 'None' : '无'}</option>
        <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
        <option value="no">{isEnglish ? 'No' : '否'}</option>
        <option value="not-available">{isEnglish ? 'Not Available' : '不可用'}</option>
      </SelectInput>
    </label>
  )
  return (
    <HipCategoryShell
      title={isEnglish ? 'Anti-Malware' : '反恶意软件'}
      enabled={Boolean(nodeAt(draft, 'anti-malware'))}
      isEnglish={isEnglish}
      onToggle={(checked) =>
        update((entry) => {
          if (checked) ensureAt(entry, 'anti-malware', 'criteria')
          else removeChildNode(entry, 'anti-malware')
        })
      }
    >
      <HipCriteriaFlags
        draft={draft}
        update={update}
        sectionTag="anti-malware"
        isEnglish={isEnglish}
        right={realTimeProtection}
      />
      <div className="hip-criteria">
        <HipFlowRow
          label={isEnglish ? 'Virus Definition Version' : '病毒定义版本'}
          value={readFlowChoice(criteria, 'virdef-version', ['days', 'versions'], false)}
          onChange={(value) =>
            update((entry) =>
              writeFlowChoice(
                ensureAt(entry, 'anti-malware', 'criteria'),
                'virdef-version',
                value
              )
            )
          }
          isEnglish={isEnglish}
          units={DAY_VERSION_UNITS}
          allowNotAvailable={false}
          idPrefix="av-virdef"
        />
        <HipStringChoiceRow
          label={isEnglish ? 'Product Version' : '产品版本'}
          value={readStringChoice(criteria, 'product-version')}
          onChange={(value) =>
            update((entry) =>
              writeStringChoice(
                ensureAt(entry, 'anti-malware', 'criteria'),
                'product-version',
                value
              )
            )
          }
          isEnglish={isEnglish}
        />
        <HipFlowRow
          label={isEnglish ? 'Last Scan Time' : '最后扫描时间'}
          value={readFlowChoice(criteria, 'last-scan-time', ['days', 'hours'], true)}
          onChange={(value) =>
            update((entry) =>
              writeFlowChoice(
                ensureAt(entry, 'anti-malware', 'criteria'),
                'last-scan-time',
                value
              )
            )
          }
          isEnglish={isEnglish}
          units={DAY_HOUR_UNITS}
          allowNotAvailable
          idPrefix="av-scan"
        />
      </div>
      <HipVendorTable
        draft={draft}
        update={update}
        sectionTag="anti-malware"
        isEnglish={isEnglish}
      />
      <HipExcludeVendor
        draft={draft}
        update={update}
        sectionTag="anti-malware"
        isEnglish={isEnglish}
      />
    </HipCategoryShell>
  )
}

function HipPatchForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [sub, setSub] = useState<'criteria' | 'vendor'>('criteria')
  const [selected, setSelected] = useState<number[]>([])
  const missing = nodeAt(draft, 'patch-management', 'criteria', 'missing-patches')
  const patches = readMemberStrings(missing, 'patches')
  const updateMissing = (mutate: (node: XmlElement) => void): void =>
    update((entry) =>
      mutate(ensureAt(entry, 'patch-management', 'criteria', 'missing-patches'))
    )
  const removeSelected = (): void => {
    updateMissing((target) =>
      writeMemberStrings(
        target,
        'patches',
        patches.filter((_, index) => !selected.includes(index))
      )
    )
    setSelected([])
  }
  return (
    <HipCategoryShell
      title={isEnglish ? 'Patch Management' : '补丁管理'}
      enabled={Boolean(nodeAt(draft, 'patch-management'))}
      isEnglish={isEnglish}
      onToggle={(checked) =>
        update((entry) => {
          if (checked) ensureAt(entry, 'patch-management', 'criteria')
          else removeChildNode(entry, 'patch-management')
        })
      }
    >
      <HipSubTabs
        active={sub}
        onChange={(key) => setSub(key as 'criteria' | 'vendor')}
        tabs={[
          { key: 'criteria', label: isEnglish ? 'Criteria' : '条件' },
          { key: 'vendor', label: isEnglish ? 'Vendor' : '厂商' }
        ]}
      />
      {sub === 'criteria' ? (
        <div className="hip-subtab-body">
          <HipCriteriaFlags
            draft={draft}
            update={update}
            sectionTag="patch-management"
            isEnglish={isEnglish}
            showIsEnabled
          />
          <div className="hip-subsection">
            <div className="hip-subsection-head">
              <h4>{isEnglish ? 'Missing Patches' : '缺少补丁'}</h4>
            </div>
            <div className="hip-criteria">
              <HipStringChoiceRow
                label={isEnglish ? 'Severity' : '严重性'}
                value={readStringChoice(missing, 'severity')}
                onChange={(value) =>
                  updateMissing((target) => writeStringChoice(target, 'severity', value))
                }
                isEnglish={isEnglish}
                optionKeys={SEVERITY_OPTION_KEYS}
              />
              <HipSelectRow
                label={isEnglish ? 'Check' : '检查'}
                value={nodeTextAt(missing, 'check') || 'has-any'}
                onChange={(value) =>
                  updateMissing((target) => writeEnumNode(target, 'check', value))
                }
                options={[
                  { value: 'has-any', label: isEnglish ? 'has-any' : '有任何补丁' },
                  { value: 'has-none', label: isEnglish ? 'has-none' : '没有补丁' },
                  { value: 'has-all', label: isEnglish ? 'has-all' : '有全部补丁' }
                ]}
              />
            </div>
            <div className="hip-table-section">
              <div className="hip-table-wrap">
                <table className="data-table hip-subtable">
                  <thead>
                    <tr>
                      <th className="bulk-select-col" scope="col">
                        <SelectCheckbox
                          checked={patches.length > 0 && selected.length === patches.length}
                          indeterminate={
                            selected.length > 0 && selected.length < patches.length
                          }
                          ariaLabel={isEnglish ? 'Select all patches' : '选择所有补丁'}
                          onChange={(checked) =>
                            setSelected(
                              checked ? patches.map((_, index) => index) : []
                            )
                          }
                        />
                      </th>
                      <th>{isEnglish ? 'Patches' : '补丁'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {patches.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="hip-table-empty">
                          <span className="muted">
                            {isEnglish ? 'No patches.' : '暂无补丁。'}
                          </span>
                        </td>
                      </tr>
                    ) : (
                      patches.map((patch, index) => (
                        <tr key={index}>
                          <td className="bulk-select-col">
                            <SelectCheckbox
                              checked={selected.includes(index)}
                              ariaLabel={
                                isEnglish ? `Select patch ${index + 1}` : `选择补丁 ${index + 1}`
                              }
                              onChange={(checked) =>
                                setSelected((current) =>
                                  checked
                                    ? [...current.filter((item) => item !== index), index]
                                    : current.filter((item) => item !== index)
                                )
                              }
                            />
                          </td>
                          <td>
                            <TextInput
                              value={patch}
                              spellCheck={false}
                              aria-label={
                                isEnglish ? `Patch ${index + 1}` : `补丁 ${index + 1}`
                              }
                              onChange={(event) => {
                                const next = [...patches]
                                next[index] = event.target.value
                                updateMissing((target) =>
                                  writeMemberStrings(target, 'patches', next)
                                )
                              }}
                            />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="hip-table-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Plus size={14} />}
                  onClick={() => {
                    updateMissing((target) =>
                      writeMemberStrings(target, 'patches', [
                        ...patches,
                        uniqueListName(patches, 'patch')
                      ])
                    )
                    setSelected([])
                  }}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Trash2 size={14} />}
                  disabled={selected.length === 0}
                  onClick={removeSelected}
                >
                  {isEnglish ? 'Delete' : '删除'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="hip-subtab-body">
          <HipVendorTable
            draft={draft}
            update={update}
            sectionTag="patch-management"
            isEnglish={isEnglish}
          />
          <HipExcludeVendor
            draft={draft}
            update={update}
            sectionTag="patch-management"
            isEnglish={isEnglish}
          />
        </div>
      )}
    </HipCategoryShell>
  )
}

function readEncryptionState(row: XmlElement): { mode: string; state: string } {
  const union = nodeAt(row, 'encryption-state')
  const branch = union?.children.find((child) => child.tag === 'is' || child.tag === 'is-not')
  if (!branch) return { mode: '', state: '' }
  const direct = branch.text?.trim()
  if (direct) return { mode: branch.tag, state: direct }
  const nested = branch.children.find((child) =>
    ['encrypted', 'unencrypted', 'partial', 'unknown'].includes(child.tag)
  )
  return { mode: branch.tag, state: nested?.tag ?? 'encrypted' }
}

function writeEncryptionState(row: XmlElement, mode: string, state: string): void {
  removeChildNode(row, 'encryption-state')
  if (!mode) return
  const union = emptyElement('encryption-state')
  const branch = emptyElement(mode)
  branch.text = ['encrypted', 'unencrypted', 'partial', 'unknown'].includes(state)
    ? state
    : 'encrypted'
  union.children.push(branch)
  row.children.push(union)
}

const ENCRYPTION_STATE_LABELS: Array<[string, string, string]> = [
  ['encrypted', 'Encrypted', '已加密'],
  ['unencrypted', 'Unencrypted', '未加密'],
  ['partial', 'Partial', '部分加密'],
  ['unknown', 'Unknown', '未知']
]

function HipEncryptedLocationsTable({
  draft,
  update,
  isEnglish
}: HipFormProps): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const path = ['disk-encryption', 'criteria', 'encrypted-locations']
  const entries = (nodeAt(draft, ...path)?.children ?? []).filter(
    (child) => child.tag === 'entry'
  )
  const updateArray = (mutate: (array: XmlElement) => void): void =>
    update((entry) => mutate(ensureAt(entry, ...path)))
  const updateLocation = (index: number, mutate: (row: XmlElement) => void): void =>
    updateArray((array) => {
      const row = array.children.filter((child) => child.tag === 'entry')[index]
      if (row) mutate(row)
    })
  const removeSelected = (): void => {
    updateArray((array) => {
      const entriesInArray = array.children.filter((child) => child.tag === 'entry')
      const remove = new Set(selected.map((index) => entriesInArray[index]).filter(Boolean))
      array.children = array.children.filter((child) => !remove.has(child))
    })
    setSelected([])
  }
  return (
    <div className="hip-table-section">
      <div className="hip-table-wrap">
        <table className="data-table hip-subtable">
          <thead>
            <tr>
              <th className="bulk-select-col" scope="col">
                <SelectCheckbox
                  checked={entries.length > 0 && selected.length === entries.length}
                  indeterminate={selected.length > 0 && selected.length < entries.length}
                  ariaLabel={
                    isEnglish ? 'Select all encrypted locations' : '选择所有加密位置'
                  }
                  onChange={(checked) =>
                    setSelected(checked ? entries.map((_, index) => index) : [])
                  }
                />
              </th>
              <th>{isEnglish ? 'Encrypted Locations' : '加密位置'}</th>
              <th>{isEnglish ? 'State' : '状态'}</th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 ? (
              <tr>
                <td colSpan={3} className="hip-table-empty">
                  <span className="muted">
                    {isEnglish ? 'No encrypted locations.' : '暂无加密位置。'}
                  </span>
                </td>
              </tr>
            ) : (
              entries.map((row, index) => {
                const stateValue = readEncryptionState(row)
                const selectedState = stateValue.mode
                  ? `${stateValue.mode}:${stateValue.state || 'encrypted'}`
                  : ''
                return (
                  <tr key={index}>
                    <td className="bulk-select-col">
                      <SelectCheckbox
                        checked={selected.includes(index)}
                        ariaLabel={
                          isEnglish
                            ? `Select encrypted location ${index + 1}`
                            : `选择加密位置 ${index + 1}`
                        }
                        onChange={(checked) =>
                          setSelected((current) =>
                            checked
                              ? [...current.filter((item) => item !== index), index]
                              : current.filter((item) => item !== index)
                          )
                        }
                      />
                    </td>
                    <td>
                      <TextInput
                        value={row.attributes.name ?? ''}
                        spellCheck={false}
                        aria-label={
                          isEnglish
                            ? `Encrypted location ${index + 1}`
                            : `加密位置 ${index + 1}`
                        }
                        onChange={(event) =>
                          updateLocation(index, (target) => {
                            target.attributes.name = event.target.value
                          })
                        }
                      />
                    </td>
                    <td>
                      <SelectInput
                        value={selectedState}
                        aria-label={
                          isEnglish
                            ? `Encryption state ${index + 1}`
                            : `加密状态 ${index + 1}`
                        }
                        onChange={(event) =>
                          updateLocation(index, (target) => {
                            const [mode, state] = event.target.value.split(':')
                            writeEncryptionState(target, mode ?? '', state ?? '')
                          })
                        }
                      >
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {ENCRYPTION_STATE_LABELS.map(([stateKey, enLabel, zhLabel]) => (
                          <option key={`is:${stateKey}`} value={`is:${stateKey}`}>
                            {isEnglish ? `Is ${enLabel}` : `是${zhLabel}`}
                          </option>
                        ))}
                        {ENCRYPTION_STATE_LABELS.map(([stateKey, enLabel, zhLabel]) => (
                          <option key={`is-not:${stateKey}`} value={`is-not:${stateKey}`}>
                            {isEnglish ? `Is Not ${enLabel}` : `不是${zhLabel}`}
                          </option>
                        ))}
                      </SelectInput>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="hip-table-actions">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={() => {
            updateArray((array) => {
              array.children.push(
                emptyElement('entry', { name: uniqueChildName(array, 'location') })
              )
            })
            setSelected([])
          }}
        >
          {isEnglish ? 'Add' : '添加'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<Trash2 size={14} />}
          disabled={selected.length === 0}
          onClick={removeSelected}
        >
          {isEnglish ? 'Delete' : '删除'}
        </Button>
      </div>
    </div>
  )
}

function HipDiskEncryptionForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [sub, setSub] = useState<'criteria' | 'vendor'>('criteria')
  return (
    <HipCategoryShell
      title={isEnglish ? 'Disk Encryption' : '磁盘加密'}
      enabled={Boolean(nodeAt(draft, 'disk-encryption'))}
      isEnglish={isEnglish}
      onToggle={(checked) =>
        update((entry) => {
          if (checked) ensureAt(entry, 'disk-encryption', 'criteria')
          else removeChildNode(entry, 'disk-encryption')
        })
      }
    >
      <HipSubTabs
        active={sub}
        onChange={(key) => setSub(key as 'criteria' | 'vendor')}
        tabs={[
          { key: 'criteria', label: isEnglish ? 'Criteria' : '条件' },
          { key: 'vendor', label: isEnglish ? 'Vendor' : '厂商' }
        ]}
      />
      {sub === 'criteria' ? (
        <div className="hip-subtab-body">
          <HipCriteriaFlags
            draft={draft}
            update={update}
            sectionTag="disk-encryption"
            isEnglish={isEnglish}
          />
          <HipEncryptedLocationsTable
            draft={draft}
            update={update}
            isEnglish={isEnglish}
          />
        </div>
      ) : (
        <div className="hip-subtab-body">
          <HipVendorTable
            draft={draft}
            update={update}
            sectionTag="disk-encryption"
            isEnglish={isEnglish}
          />
          <HipExcludeVendor
            draft={draft}
            update={update}
            sectionTag="disk-encryption"
            isEnglish={isEnglish}
          />
        </div>
      )}
    </HipCategoryShell>
  )
}

const CERTIFICATE_ATTRIBUTE_LABELS: Array<[string, string, string]> = [
  ['serial-no', 'Serial Number', '序列号'],
  ['signature-algorithm', 'Signature Algorithm', '签名算法'],
  ['issuer', 'Issuer', '颁发者'],
  ['valid-from', 'Valid From', '有效期开始'],
  ['valid-to', 'Valid To', '有效期结束'],
  ['subject', 'Subject', '主题'],
  ['certificate-template-name', 'Certificate Template Name', '证书模板名称'],
  ['certificate-template-oid', 'Certificate Template OID', '证书模板 OID'],
  ['extended-key-usage', 'Extended Key Usage', '扩展密钥用法'],
  ['subject-key-identifier', 'Subject Key Identifier', '主题密钥标识符'],
  ['authority-key-identifier', 'Authority Key Identifier', '授权密钥标识符'],
  ['subject-alternative-name-url', 'Subject Alternative Name URL', '主题备用名称 URL'],
  [
    'subject-alternative-name-email',
    'Subject Alternative Name Email',
    '主题备用名称邮箱'
  ],
  ['subject-alternative-name-ip', 'Subject Alternative Name IP', '主题备用名称 IP'],
  ['key-usage', 'Key Usage', '密钥用法']
]

function HipCertificateForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [certificateProfiles, setCertificateProfiles] = useState<string[]>([])
  const [selected, setSelected] = useState<number[]>([])
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const result = await unwrap(
          window.pa.executeRawApi({
            action: 'get',
            xpath: '/config/shared/certificate-profile'
          })
        )
        if (cancelled) return
        const node = parseConfigResponse(result.raw, [
          { key: 'shared' },
          { key: 'certificate-profile' }
        ])
        setCertificateProfiles(
          (node?.children ?? [])
            .filter(
              (child): child is XmlElement =>
                child.tag === 'entry' && Boolean(child.attributes.name)
            )
            .map((child) => child.attributes.name ?? '')
            .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        )
      } catch {
        // Certificate profiles are optional; an unreadable list must not block HIP editing.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])
  const criteria = nodeAt(draft, 'certificate', 'criteria')
  const certificateProfile = nodeTextAt(criteria, 'certificate-profile')
  const profileOptions =
    certificateProfile && !certificateProfiles.includes(certificateProfile)
      ? [certificateProfile, ...certificateProfiles]
      : certificateProfiles
  const path = ['certificate', 'criteria', 'certificate-attributes']
  const attributes = (nodeAt(draft, ...path)?.children ?? []).filter(
    (child) => child.tag === 'entry'
  )
  const updateArray = (mutate: (array: XmlElement) => void): void =>
    update((entry) => mutate(ensureAt(entry, ...path)))
  const updateAttribute = (index: number, mutate: (row: XmlElement) => void): void =>
    updateArray((array) => {
      const row = array.children.filter((child) => child.tag === 'entry')[index]
      if (row) mutate(row)
    })
  const removeSelected = (): void => {
    updateArray((array) => {
      const entries = array.children.filter((child) => child.tag === 'entry')
      const remove = new Set(selected.map((index) => entries[index]).filter(Boolean))
      array.children = array.children.filter((child) => !remove.has(child))
    })
    setSelected([])
  }
  return (
    <HipCategoryShell
      title={isEnglish ? 'Validate Certificate' : '验证证书'}
      enabled={Boolean(nodeAt(draft, 'certificate'))}
      isEnglish={isEnglish}
      onToggle={(checked) =>
        update((entry) => {
          if (checked) ensureAt(entry, 'certificate', 'criteria')
          else removeChildNode(entry, 'certificate')
        })
      }
    >
      <div className="hip-criteria">
        <HipSelectRow
          label={isEnglish ? 'Certificate Profile' : '证书配置文件'}
          value={certificateProfile}
          onChange={(value) =>
            update((entry) =>
              writeEnumNode(
                ensureAt(entry, 'certificate', 'criteria'),
                'certificate-profile',
                value
              )
            )
          }
          options={[
            { value: '', label: isEnglish ? 'None' : '无' },
            ...profileOptions.map((name) => ({ value: name, label: name }))
          ]}
        />
      </div>
      <div className="hip-subsection">
        <div className="hip-subsection-head">
          <h4>{isEnglish ? 'Certificate Attributes' : '证书属性'}</h4>
        </div>
        <div className="hip-table-section">
          <div className="hip-table-wrap">
            <table className="data-table hip-subtable">
              <thead>
                <tr>
                  <th className="bulk-select-col" scope="col">
                    <SelectCheckbox
                      checked={attributes.length > 0 && selected.length === attributes.length}
                      indeterminate={
                        selected.length > 0 && selected.length < attributes.length
                      }
                      ariaLabel={
                        isEnglish ? 'Select all certificate attributes' : '选择所有证书属性'
                      }
                      onChange={(checked) =>
                        setSelected(checked ? attributes.map((_, index) => index) : [])
                      }
                    />
                  </th>
                  <th>{isEnglish ? 'Certificate Field' : '证书字段'}</th>
                  <th>{isEnglish ? 'Value' : '值'}</th>
                </tr>
              </thead>
              <tbody>
                {attributes.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="hip-table-empty">
                      <span className="muted">
                        {isEnglish ? 'No certificate attributes.' : '暂无证书属性。'}
                      </span>
                    </td>
                  </tr>
                ) : (
                  attributes.map((row, index) => {
                    const attributeName = row.attributes.name ?? ''
                    const known = CERTIFICATE_ATTRIBUTE_LABELS.some(
                      ([key]) => key === attributeName
                    )
                    return (
                      <tr key={index}>
                        <td className="bulk-select-col">
                          <SelectCheckbox
                            checked={selected.includes(index)}
                            ariaLabel={
                              isEnglish
                                ? `Select certificate attribute ${index + 1}`
                                : `选择证书属性 ${index + 1}`
                            }
                            onChange={(checked) =>
                              setSelected((current) =>
                                checked
                                  ? [...current.filter((item) => item !== index), index]
                                  : current.filter((item) => item !== index)
                              )
                            }
                          />
                        </td>
                        <td>
                          <SelectInput
                            value={attributeName}
                            aria-label={
                              isEnglish
                                ? `Certificate field ${index + 1}`
                                : `证书字段 ${index + 1}`
                            }
                            onChange={(event) =>
                              updateAttribute(index, (target) => {
                                target.attributes.name = event.target.value
                              })
                            }
                          >
                            {!known && attributeName ? (
                              <option value={attributeName}>{attributeName}</option>
                            ) : null}
                            {CERTIFICATE_ATTRIBUTE_LABELS.map(([key, en, zh]) => (
                              <option key={key} value={key}>
                                {isEnglish ? en : zh}
                              </option>
                            ))}
                          </SelectInput>
                        </td>
                        <td>
                          <TextInput
                            value={nodeTextAt(row, 'value')}
                            spellCheck={false}
                            aria-label={
                              isEnglish
                                ? `Certificate value ${index + 1}`
                                : `证书值 ${index + 1}`
                            }
                            onChange={(event) =>
                              updateAttribute(index, (target) =>
                                setChildText(target, 'value', event.target.value)
                              )
                            }
                          />
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="hip-table-actions">
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus size={14} />}
              onClick={() => {
                updateArray((array) => {
                  array.children.push(emptyElement('entry', { name: 'serial-no' }))
                })
                setSelected([])
              }}
            >
              {isEnglish ? 'Add' : '添加'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<Trash2 size={14} />}
              disabled={selected.length === 0}
              onClick={removeSelected}
            >
              {isEnglish ? 'Delete' : '删除'}
            </Button>
          </div>
        </div>
      </div>
    </HipCategoryShell>
  )
}

function HipProcessListTable({
  draft,
  update,
  isEnglish
}: HipFormProps): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const path = ['custom-checks', 'criteria', 'process-list']
  const rows = (nodeAt(draft, ...path)?.children ?? []).filter((child) => child.tag === 'entry')
  const updateArray = (mutate: (array: XmlElement) => void): void =>
    update((entry) => mutate(ensureAt(entry, ...path)))
  const updateRow = (index: number, mutate: (row: XmlElement) => void): void =>
    updateArray((array) => {
      const row = array.children.filter((child) => child.tag === 'entry')[index]
      if (row) mutate(row)
    })
  const removeSelected = (): void => {
    updateArray((array) => {
      const entries = array.children.filter((child) => child.tag === 'entry')
      const remove = new Set(selected.map((index) => entries[index]).filter(Boolean))
      array.children = array.children.filter((child) => !remove.has(child))
    })
    setSelected([])
  }
  return (
    <div className="hip-table-section">
      <div className="hip-table-wrap">
        <table className="data-table hip-subtable">
          <thead>
            <tr>
              <th className="bulk-select-col" scope="col">
                <SelectCheckbox
                  checked={rows.length > 0 && selected.length === rows.length}
                  indeterminate={selected.length > 0 && selected.length < rows.length}
                  ariaLabel={isEnglish ? 'Select all processes' : '选择所有进程'}
                  onChange={(checked) =>
                    setSelected(checked ? rows.map((_, index) => index) : [])
                  }
                />
              </th>
              <th>{isEnglish ? 'Process List' : '进程列表'}</th>
              <th>{isEnglish ? 'Running' : '正在运行'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3} className="hip-table-empty">
                  <span className="muted">
                    {isEnglish ? 'No processes.' : '暂无进程。'}
                  </span>
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr key={index}>
                  <td className="bulk-select-col">
                    <SelectCheckbox
                      checked={selected.includes(index)}
                      ariaLabel={
                        isEnglish ? `Select process ${index + 1}` : `选择进程 ${index + 1}`
                      }
                      onChange={(checked) =>
                        setSelected((current) =>
                          checked
                            ? [...current.filter((item) => item !== index), index]
                            : current.filter((item) => item !== index)
                        )
                      }
                    />
                  </td>
                  <td>
                    <TextInput
                      value={row.attributes.name ?? ''}
                      spellCheck={false}
                      aria-label={isEnglish ? `Process ${index + 1}` : `进程 ${index + 1}`}
                      onChange={(event) =>
                        updateRow(index, (target) => {
                          target.attributes.name = event.target.value
                        })
                      }
                    />
                  </td>
                  <td>
                    <Checkbox
                      checked={readBoolNode(row, 'running', true)}
                      aria-label={
                        isEnglish ? `Running ${index + 1}` : `正在运行 ${index + 1}`
                      }
                      onChange={(event) =>
                        updateRow(index, (target) =>
                          writeBoolNode(target, 'running', event.target.checked)
                        )
                      }
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="hip-table-actions">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={() => {
            updateArray((array) => {
              array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'process') }))
            })
            setSelected([])
          }}
        >
          {isEnglish ? 'Add' : '添加'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<Trash2 size={14} />}
          disabled={selected.length === 0}
          onClick={removeSelected}
        >
          {isEnglish ? 'Delete' : '删除'}
        </Button>
      </div>
    </div>
  )
}

function HipRegistryKeyTable({
  draft,
  update,
  isEnglish
}: HipFormProps): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const path = ['custom-checks', 'criteria', 'registry-key']
  const keys = (nodeAt(draft, ...path)?.children ?? []).filter((child) => child.tag === 'entry')
  const updateArray = (mutate: (array: XmlElement) => void): void =>
    update((entry) => mutate(ensureAt(entry, ...path)))
  const updateKey = (index: number, mutate: (row: XmlElement) => void): void =>
    updateArray((array) => {
      const row = array.children.filter((child) => child.tag === 'entry')[index]
      if (row) mutate(row)
    })
  const removeSelected = (): void => {
    updateArray((array) => {
      const entries = array.children.filter((child) => child.tag === 'entry')
      const remove = new Set(selected.map((index) => entries[index]).filter(Boolean))
      array.children = array.children.filter((child) => !remove.has(child))
    })
    setSelected([])
  }
  return (
    <div className="hip-table-section">
      <div className="hip-table-wrap">
        <table className="data-table hip-subtable">
          <thead>
            <tr>
              <th className="bulk-select-col" scope="col">
                <SelectCheckbox
                  checked={keys.length > 0 && selected.length === keys.length}
                  indeterminate={selected.length > 0 && selected.length < keys.length}
                  ariaLabel={isEnglish ? 'Select all registry keys' : '选择所有注册表键'}
                  onChange={(checked) =>
                    setSelected(checked ? keys.map((_, index) => index) : [])
                  }
                />
              </th>
              <th>{isEnglish ? 'Registry Key' : '注册表键'}</th>
              <th>{isEnglish ? '(Default) Value Data' : '（默认）值数据'}</th>
              <th>{isEnglish ? 'Negate' : '取反'}</th>
            </tr>
          </thead>
          <tbody>
            {keys.length === 0 ? (
              <tr>
                <td colSpan={4} className="hip-table-empty">
                  <span className="muted">
                    {isEnglish ? 'No registry keys.' : '暂无注册表键。'}
                  </span>
                </td>
              </tr>
            ) : (
              keys.map((row, index) => {
                const values = (nodeAt(row, 'registry-value')?.children ?? []).filter(
                  (child) => child.tag === 'entry'
                )
                const updateValues = (mutate: (array: XmlElement) => void): void =>
                  updateKey(index, (target) => mutate(ensureAt(target, 'registry-value')))
                const updateValue = (
                  valueIndex: number,
                  mutate: (target: XmlElement) => void
                ): void =>
                  updateValues((array) => {
                    const value = array.children.filter(
                      (child) => child.tag === 'entry'
                    )[valueIndex]
                    if (value) mutate(value)
                  })
                return (
                  <Fragment key={index}>
                    <tr>
                      <td className="bulk-select-col">
                        <SelectCheckbox
                          checked={selected.includes(index)}
                          ariaLabel={
                            isEnglish
                              ? `Select registry key ${index + 1}`
                              : `选择注册表键 ${index + 1}`
                          }
                          onChange={(checked) =>
                            setSelected((current) =>
                              checked
                                ? [...current.filter((item) => item !== index), index]
                                : current.filter((item) => item !== index)
                            )
                          }
                        />
                      </td>
                      <td>
                        <TextInput
                          value={row.attributes.name ?? ''}
                          spellCheck={false}
                          aria-label={
                            isEnglish ? `Registry key ${index + 1}` : `注册表键 ${index + 1}`
                          }
                          onChange={(event) =>
                            updateKey(index, (target) => {
                              target.attributes.name = event.target.value
                            })
                          }
                        />
                      </td>
                      <td>
                        <TextInput
                          value={nodeTextAt(row, 'default-value-data')}
                          spellCheck={false}
                          aria-label={
                            isEnglish
                              ? `Default value data ${index + 1}`
                              : `默认值数据 ${index + 1}`
                          }
                          onChange={(event) =>
                            updateKey(index, (target) =>
                              setChildText(target, 'default-value-data', event.target.value)
                            )
                          }
                        />
                      </td>
                      <td>
                        <Checkbox
                          checked={readBoolNode(row, 'negate', false)}
                          aria-label={
                            isEnglish ? `Negate ${index + 1}` : `取反 ${index + 1}`
                          }
                          onChange={(event) =>
                            updateKey(index, (target) =>
                              writeBoolNode(target, 'negate', event.target.checked)
                            )
                          }
                        />
                      </td>
                    </tr>
                    <tr className="hip-nested-row">
                      <td colSpan={4}>
                        <table className="data-table hip-subtable hip-nested-table">
                          <thead>
                            <tr>
                              <th />
                              <th>{isEnglish ? 'Registry Value' : '注册表值'}</th>
                              <th>{isEnglish ? 'Value Data' : '值数据'}</th>
                              <th>{isEnglish ? 'Negate' : '取反'}</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {values.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="hip-table-empty">
                                  <span className="muted">
                                    {isEnglish ? 'No registry values.' : '暂无注册表值。'}
                                  </span>
                                </td>
                              </tr>
                            ) : (
                              values.map((value, valueIndex) => (
                                <tr key={valueIndex}>
                                  <td />
                                  <td>
                                    <TextInput
                                      value={value.attributes.name ?? ''}
                                      spellCheck={false}
                                      aria-label={
                                        isEnglish
                                          ? `Registry value ${valueIndex + 1}`
                                          : `注册表值 ${valueIndex + 1}`
                                      }
                                      onChange={(event) =>
                                        updateValue(valueIndex, (target) => {
                                          target.attributes.name = event.target.value
                                        })
                                      }
                                    />
                                  </td>
                                  <td>
                                    <TextInput
                                      value={nodeTextAt(value, 'value-data')}
                                      spellCheck={false}
                                      aria-label={
                                        isEnglish
                                          ? `Registry value data ${valueIndex + 1}`
                                          : `注册表值数据 ${valueIndex + 1}`
                                      }
                                      onChange={(event) =>
                                        updateValue(valueIndex, (target) =>
                                          setChildText(target, 'value-data', event.target.value)
                                        )
                                      }
                                    />
                                  </td>
                                  <td>
                                    <Checkbox
                                      checked={readBoolNode(value, 'negate', false)}
                                      aria-label={
                                        isEnglish
                                          ? `Negate value ${valueIndex + 1}`
                                          : `取反值 ${valueIndex + 1}`
                                      }
                                      onChange={(event) =>
                                        updateValue(valueIndex, (target) =>
                                          writeBoolNode(target, 'negate', event.target.checked)
                                        )
                                      }
                                    />
                                  </td>
                                  <td>
                                    <IconButton
                                      label={isEnglish ? 'Remove' : '移除'}
                                      tone="danger"
                                      onClick={() =>
                                        updateValues((array) => {
                                          const target = array.children.filter(
                                            (child) => child.tag === 'entry'
                                          )[valueIndex]
                                          if (target) {
                                            array.children = array.children.filter(
                                              (child) => child !== target
                                            )
                                          }
                                        })
                                      }
                                    >
                                      <Trash2 size={13} />
                                    </IconButton>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                        <div className="hip-table-actions">
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<Plus size={14} />}
                            onClick={() =>
                              updateValues((array) => {
                                array.children.push(
                                  emptyElement('entry', {
                                    name: uniqueChildName(array, 'value')
                                  })
                                )
                              })
                            }
                          >
                            {isEnglish ? 'Add Value' : '添加值'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  </Fragment>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="hip-table-actions">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={() => {
            updateArray((array) => {
              array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'key') }))
            })
            setSelected([])
          }}
        >
          {isEnglish ? 'Add' : '添加'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<Trash2 size={14} />}
          disabled={selected.length === 0}
          onClick={removeSelected}
        >
          {isEnglish ? 'Delete' : '删除'}
        </Button>
      </div>
    </div>
  )
}

function HipPlistTable({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const path = ['custom-checks', 'criteria', 'plist']
  const plists = (nodeAt(draft, ...path)?.children ?? []).filter(
    (child) => child.tag === 'entry'
  )
  const updateArray = (mutate: (array: XmlElement) => void): void =>
    update((entry) => mutate(ensureAt(entry, ...path)))
  const removeSelected = (): void => {
    updateArray((array) => {
      const entries = array.children.filter((child) => child.tag === 'entry')
      const remove = new Set(selected.map((index) => entries[index]).filter(Boolean))
      array.children = array.children.filter((child) => !remove.has(child))
    })
    setSelected([])
  }
  return (
    <div className="hip-table-section">
      <div className="hip-table-wrap">
        <table className="data-table hip-subtable">
          <thead>
            <tr>
              <th className="bulk-select-col" scope="col">
                <SelectCheckbox
                  checked={plists.length > 0 && selected.length === plists.length}
                  indeterminate={selected.length > 0 && selected.length < plists.length}
                  ariaLabel={isEnglish ? 'Select all plists' : '选择所有 Plist'}
                  onChange={(checked) =>
                    setSelected(checked ? plists.map((_, index) => index) : [])
                  }
                />
              </th>
              <th>{isEnglish ? 'Plist' : 'Plist'}</th>
              <th>{isEnglish ? 'Negate' : '取反'}</th>
              <th>{isEnglish ? 'Key' : '键'}</th>
            </tr>
          </thead>
          <tbody>
            {plists.length === 0 ? (
              <tr>
                <td colSpan={4} className="hip-table-empty">
                  <span className="muted">{isEnglish ? 'No plists.' : '暂无 Plist。'}</span>
                </td>
              </tr>
            ) : (
              plists.map((row, index) => {
                const keys = (nodeAt(row, 'key')?.children ?? []).filter(
                  (child) => child.tag === 'entry'
                )
                const updateKeys = (mutate: (array: XmlElement) => void): void =>
                  updateArray((array) => {
                    const target = array.children.filter(
                      (child) => child.tag === 'entry'
                    )[index]
                    if (target) mutate(ensureAt(target, 'key'))
                  })
                const updateKey = (
                  keyIndex: number,
                  mutate: (keyRow: XmlElement) => void
                ): void =>
                  updateKeys((array) => {
                    const keyRow = array.children.filter(
                      (child) => child.tag === 'entry'
                    )[keyIndex]
                    if (keyRow) mutate(keyRow)
                  })
                return (
                  <Fragment key={index}>
                    <tr>
                      <td className="bulk-select-col">
                        <SelectCheckbox
                          checked={selected.includes(index)}
                          ariaLabel={
                            isEnglish ? `Select plist ${index + 1}` : `选择 Plist ${index + 1}`
                          }
                          onChange={(checked) =>
                            setSelected((current) =>
                              checked
                                ? [...current.filter((item) => item !== index), index]
                                : current.filter((item) => item !== index)
                            )
                          }
                        />
                      </td>
                      <td>
                        <TextInput
                          value={row.attributes.name ?? ''}
                          spellCheck={false}
                          aria-label={isEnglish ? `Plist ${index + 1}` : `Plist ${index + 1}`}
                          onChange={(event) =>
                            updateArray((array) => {
                              const target = array.children.filter(
                                (child) => child.tag === 'entry'
                              )[index]
                              if (target) target.attributes.name = event.target.value
                            })
                          }
                        />
                      </td>
                      <td>
                        <Checkbox
                          checked={readBoolNode(row, 'negate', false)}
                          aria-label={
                            isEnglish ? `Plist negate ${index + 1}` : `Plist 取反 ${index + 1}`
                          }
                          onChange={(event) =>
                            updateArray((array) => {
                              const target = array.children.filter(
                                (child) => child.tag === 'entry'
                              )[index]
                              if (target) {
                                writeBoolNode(target, 'negate', event.target.checked)
                              }
                            })
                          }
                        />
                      </td>
                      <td>{keys.length}</td>
                    </tr>
                    <tr className="hip-nested-row">
                      <td colSpan={4}>
                        <table className="data-table hip-subtable hip-nested-table">
                          <thead>
                            <tr>
                              <th />
                              <th>{isEnglish ? 'Key' : '键'}</th>
                              <th>{isEnglish ? 'Value' : '值'}</th>
                              <th>{isEnglish ? 'Negate' : '取反'}</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {keys.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="hip-table-empty">
                                  <span className="muted">
                                    {isEnglish ? 'No keys.' : '暂无键。'}
                                  </span>
                                </td>
                              </tr>
                            ) : (
                              keys.map((keyRow, keyIndex) => (
                                <tr key={keyIndex}>
                                  <td />
                                  <td>
                                    <TextInput
                                      value={keyRow.attributes.name ?? ''}
                                      spellCheck={false}
                                      aria-label={
                                        isEnglish
                                          ? `Key ${keyIndex + 1}`
                                          : `键 ${keyIndex + 1}`
                                      }
                                      onChange={(event) =>
                                        updateKey(keyIndex, (target) => {
                                          target.attributes.name = event.target.value
                                        })
                                      }
                                    />
                                  </td>
                                  <td>
                                    <TextInput
                                      value={nodeTextAt(keyRow, 'value')}
                                      spellCheck={false}
                                      aria-label={
                                        isEnglish
                                          ? `Key value ${keyIndex + 1}`
                                          : `键值 ${keyIndex + 1}`
                                      }
                                      onChange={(event) =>
                                        updateKey(keyIndex, (target) =>
                                          setChildText(target, 'value', event.target.value)
                                        )
                                      }
                                    />
                                  </td>
                                  <td>
                                    <Checkbox
                                      checked={readBoolNode(keyRow, 'negate', false)}
                                      aria-label={
                                        isEnglish
                                          ? `Key negate ${keyIndex + 1}`
                                          : `键取反 ${keyIndex + 1}`
                                      }
                                      onChange={(event) =>
                                        updateKey(keyIndex, (target) =>
                                          writeBoolNode(
                                            target,
                                            'negate',
                                            event.target.checked
                                          )
                                        )
                                      }
                                    />
                                  </td>
                                  <td>
                                    <IconButton
                                      label={isEnglish ? 'Remove' : '移除'}
                                      tone="danger"
                                      onClick={() =>
                                        updateKeys((array) => {
                                          const target = array.children.filter(
                                            (child) => child.tag === 'entry'
                                          )[keyIndex]
                                          if (target) {
                                            array.children = array.children.filter(
                                              (child) => child !== target
                                            )
                                          }
                                        })
                                      }
                                    >
                                      <Trash2 size={13} />
                                    </IconButton>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                        <div className="hip-table-actions">
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<Plus size={14} />}
                            onClick={() =>
                              updateKeys((array) => {
                                array.children.push(
                                  emptyElement('entry', { name: uniqueChildName(array, 'key') })
                                )
                              })
                            }
                          >
                            {isEnglish ? 'Add Key' : '添加键'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  </Fragment>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="hip-table-actions">
        <Button
          size="sm"
          variant="secondary"
          icon={<Plus size={14} />}
          onClick={() => {
            updateArray((array) => {
              array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'plist') }))
            })
            setSelected([])
          }}
        >
          {isEnglish ? 'Add' : '添加'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<Trash2 size={14} />}
          disabled={selected.length === 0}
          onClick={removeSelected}
        >
          {isEnglish ? 'Delete' : '删除'}
        </Button>
      </div>
    </div>
  )
}

function HipCustomChecksForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [sub, setSub] = useState<'process-list' | 'registry-key' | 'plist'>('process-list')
  return (
    <HipCategoryShell
      title={isEnglish ? 'Custom Checks' : '自定义检查'}
      enabled={Boolean(nodeAt(draft, 'custom-checks'))}
      isEnglish={isEnglish}
      onToggle={(checked) =>
        update((entry) => {
          if (checked) ensureAt(entry, 'custom-checks', 'criteria')
          else removeChildNode(entry, 'custom-checks')
        })
      }
    >
      <HipSubTabs
        active={sub}
        onChange={(key) => setSub(key as 'process-list' | 'registry-key' | 'plist')}
        tabs={[
          { key: 'process-list', label: isEnglish ? 'Process List' : '进程列表' },
          { key: 'registry-key', label: isEnglish ? 'Registry Key' : '注册表键' },
          { key: 'plist', label: 'Plist' }
        ]}
      />
      <div className="hip-subtab-body">
        {sub === 'process-list' ? (
          <HipProcessListTable draft={draft} update={update} isEnglish={isEnglish} />
        ) : null}
        {sub === 'registry-key' ? (
          <HipRegistryKeyTable draft={draft} update={update} isEnglish={isEnglish} />
        ) : null}
        {sub === 'plist' ? (
          <HipPlistTable draft={draft} update={update} isEnglish={isEnglish} />
        ) : null}
      </div>
    </HipCategoryShell>
  )
}

function rowLocation(row: HipRow, isEnglish: boolean): string {
  return row.source === 'predefined' ? (isEnglish ? 'Predefined' : '预定义') : row.location
}

/* -------------------------------------------------------------------------- */
/* HIP Object editor                                                          */
/* -------------------------------------------------------------------------- */

interface HipObjectEditorProps {
  mode: 'add' | 'edit'
  row: HipRow | null
  rows: HipRow[]
  isEnglish: boolean
  baseXPath: string
  onClose: () => void
  onSaved: () => void
}

function HipObjectEditor({
  mode,
  row,
  rows,
  isEnglish,
  baseXPath,
  onClose,
  onSaved
}: HipObjectEditorProps): JSX.Element {
  const { notify, confirm, offline } = useApp()
  const original = useMemo(
    () => row?.entry ?? emptyElement('entry', { name: '' }),
    [row]
  )
  const [draft, setDraft] = useState<XmlElement>(() => cloneElement(original))
  const [tab, setTab] = useState<HipTabKey>('general')
  const [name, setName] = useState(row?.name ?? '')
  const [description, setDescription] = useState(nodeTextAt(original, 'description'))
  const [hostInfo, setHostInfo] = useState(Boolean(nodeAt(original, 'host-info')))
  const [managed, setManaged] = useState(nodeTextAt(original, 'host-info', 'criteria', 'managed'))
  const [domain, setDomain] = useState<ChoiceValue>(() => readChoice(original, 'domain'))
  const [clientVersion, setClientVersion] = useState<ChoiceValue>(() =>
    readChoice(original, 'client-version')
  )
  const [hostName, setHostName] = useState<ChoiceValue>(() => readChoice(original, 'host-name'))
  const [hostId, setHostId] = useState<ChoiceValue>(() => readChoice(original, 'host-id'))
  const [serialNumber, setSerialNumber] = useState<ChoiceValue>(() =>
    readChoice(original, 'serial-number')
  )
  const [os, setOs] = useState(() => readOs(original))
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')

  const markChanged = (): void => {
    setDirty(true)
    setError('')
  }

  const updateDraft = (mutate: (entry: XmlElement) => void): void => {
    setDraft((current) => {
      const next = cloneElement(current)
      mutate(next)
      return next
    })
    markChanged()
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this HIP object will be lost on close.'
          : '当前 HIP 对象的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    onClose()
  }

  const save = async (): Promise<void> => {
    if (saving || offline) return
    const cleanName = name.trim()
    setError('')
    if (!cleanName) {
      setError(isEnglish ? 'Name is required.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(cleanName) || cleanName.length > 31) {
      setError(
        isEnglish
          ? 'HIP object name must be 1–31 letters, numbers, dots, underscores or hyphens.'
          : 'HIP 对象名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (
      mode === 'add' &&
      rows.some((item) => item.name.toLowerCase() === cleanName.toLowerCase())
    ) {
      setError(isEnglish ? 'A HIP object with this name already exists.' : '已存在同名 HIP 对象。')
      return
    }
    setSaving(true)
    try {
      const updated = cloneElement(draft)
      updated.attributes.name = cleanName
      setChildText(updated, 'description', description)
      if (!hostInfo) {
        removeChildNode(updated, 'host-info')
      } else {
        const hostInfoNode = ensureAt(updated, 'host-info')
        const criteria = ensureAt(hostInfoNode, 'criteria')
        setChildText(criteria, 'managed', managed)
        writeChoice(criteria, 'domain', domain)
        writeChoice(criteria, 'client-version', clientVersion)
        writeChoice(criteria, 'host-name', hostName)
        writeChoice(criteria, 'host-id', hostId)
        writeChoice(criteria, 'serial-number', serialNumber)
        writeOs(criteria, os)
      }
      const editName = row?.name ?? cleanName
      await unwrap(
        window.pa.executeRawApi(
          mode === 'add'
            ? {
                action: 'set',
                xpath: baseXPath,
                element: serializeElement(updated)
              }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(updated)
              }
        )
      )
      notify(
        mode === 'add'
          ? isEnglish
            ? `HIP object “${cleanName}” created (not yet committed).`
            : `已创建 HIP 对象“${cleanName}”（尚未提交）。`
          : isEnglish
            ? `HIP object “${cleanName}” saved (not yet committed).`
            : `已保存 HIP 对象“${cleanName}”（尚未提交）。`,
        'success'
      )
      setDirty(false)
      onSaved()
    } catch (saveError) {
      setError(
        `${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`
      )
    } finally {
      setSaving(false)
    }
  }

  const renderGeneral = (): JSX.Element => (
    <div className="form-stack">
      <section className="hip-section">
        <div className="hip-section-head">
          <div>
            <h3>{isEnglish ? 'Configuration' : '配置'}</h3>
            <p>
              {isEnglish
                ? 'The object name is fixed after creation; the description remains editable.'
                : '创建后对象名称不可修改，描述可以继续编辑。'}
            </p>
          </div>
        </div>
        <div className="form-grid-2">
          <Field
            label={isEnglish ? 'Name' : '名称'}
            required
            hint={
              isEnglish
                ? 'Up to 31 letters, numbers, dots, underscores or hyphens.'
                : '最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
            }
            htmlFor="hip-object-name"
          >
            <TextInput
              id="hip-object-name"
              value={name}
              disabled={saving || mode === 'edit'}
              maxLength={31}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value)
                markChanged()
              }}
            />
          </Field>
          <Field
            label={isEnglish ? 'Description' : '描述'}
            hint={isEnglish ? 'Maximum 255 characters.' : '最多 255 个字符。'}
            htmlFor="hip-object-description"
          >
            <TextInput
              id="hip-object-description"
              value={description}
              maxLength={255}
              spellCheck={false}
              onChange={(event) => {
                setDescription(event.target.value)
                markChanged()
              }}
            />
          </Field>
        </div>
      </section>

      <section className="hip-section">
        <div className="hip-section-head">
          <div>
            <h3>{isEnglish ? 'Host Info' : '主机信息'}</h3>
            <p>
              {isEnglish
                ? 'Match host attributes reported by the GlobalProtect agent.'
                : '匹配 GlobalProtect 客户端上报的主机属性。'}
            </p>
          </div>
          <Checkbox
            label={isEnglish ? 'Enable Host Info' : '启用主机信息'}
            checked={hostInfo}
            onChange={(event) => {
              setHostInfo(event.target.checked)
              markChanged()
            }}
          />
        </div>
        <fieldset className="hip-fieldset" disabled={!hostInfo}>
          <div className="hip-criteria">
            <HipSelectRow
              label={isEnglish ? 'Managed' : '受管设备'}
              value={managed}
              onChange={(value) => {
                setManaged(value)
                markChanged()
              }}
              options={[
                { value: '', label: isEnglish ? 'None' : '无' },
                { value: 'yes', label: isEnglish ? 'Yes' : '是' },
                { value: 'no', label: isEnglish ? 'No' : '否' }
              ]}
            />
            <HipChoiceRow
              label={isEnglish ? 'Domain' : '域'}
              value={domain}
              onChange={(value) => {
                setDomain(value)
                markChanged()
              }}
              isEnglish={isEnglish}
            />
            <div className="hip-criterion-row">
              <span className="hip-criterion-label">OS</span>
              <SelectInput
                value={os.vendor}
                aria-label="OS"
                onChange={(event) => {
                  setOs({
                    vendor: event.target.value,
                    value: event.target.value ? os.value || 'All' : ''
                  })
                  markChanged()
                }}
              >
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {['Microsoft', 'Apple', 'Google', 'Linux', 'Other'].map((vendor) => (
                  <option key={vendor} value={vendor}>
                    {vendor}
                  </option>
                ))}
              </SelectInput>
              {os.vendor ? (
                <TextInput
                  value={os.value}
                  maxLength={255}
                  spellCheck={false}
                  placeholder="All"
                  aria-label={isEnglish ? 'OS value' : '操作系统值'}
                  onChange={(event) => {
                    setOs({ ...os, value: event.target.value })
                    markChanged()
                  }}
                />
              ) : (
                <span />
              )}
            </div>
            <HipChoiceRow
              label={isEnglish ? 'Client Version' : '客户端版本'}
              value={clientVersion}
              onChange={(value) => {
                setClientVersion(value)
                markChanged()
              }}
              isEnglish={isEnglish}
            />
            <HipChoiceRow
              label={isEnglish ? 'Host Name' : '主机名'}
              value={hostName}
              onChange={(value) => {
                setHostName(value)
                markChanged()
              }}
              isEnglish={isEnglish}
            />
            <HipChoiceRow
              label={isEnglish ? 'Host ID' : '主机 ID'}
              value={hostId}
              onChange={(value) => {
                setHostId(value)
                markChanged()
              }}
              isEnglish={isEnglish}
            />
            <HipChoiceRow
              label={isEnglish ? 'Serial Number' : '序列号'}
              value={serialNumber}
              onChange={(value) => {
                setSerialNumber(value)
                markChanged()
              }}
              isEnglish={isEnglish}
            />
          </div>
        </fieldset>
      </section>

      <HipNetworkInfoSection draft={draft} update={updateDraft} isEnglish={isEnglish} />
    </div>
  )

  const renderContent = (): JSX.Element => {
    const formProps: HipFormProps = { draft, update: updateDraft, isEnglish }
    switch (tab) {
      case 'general':
        return renderGeneral()
      case 'mobile-device':
        return <HipMobileDeviceForm {...formProps} />
      case 'patch-management':
        return <HipPatchForm {...formProps} />
      case 'firewall':
        return <HipFirewallForm {...formProps} />
      case 'anti-malware':
        return <HipAntiMalwareForm {...formProps} />
      case 'disk-backup':
        return <HipDiskBackupForm {...formProps} />
      case 'disk-encryption':
        return <HipDiskEncryptionForm {...formProps} />
      case 'data-loss-prevention':
        return <HipDlpForm {...formProps} />
      case 'certificate':
        return <HipCertificateForm {...formProps} />
      case 'custom-checks':
        return <HipCustomChecksForm {...formProps} />
      default:
        return renderGeneral()
    }
  }

  return (
    <Drawer
      open
      eyebrow={isEnglish ? 'Objects > GlobalProtect' : '对象 > GlobalProtect'}
      title={
        mode === 'add'
          ? isEnglish
            ? 'New HIP Object'
            : '新建 HIP 对象'
          : isEnglish
            ? `Edit “${row?.name ?? ''}”`
            : `编辑 HIP 对象“${row?.name ?? ''}”`
      }
      description={
        isEnglish
          ? 'Changes are written to the candidate configuration and take effect after commit.'
          : '修改会写入候选配置，提交后生效。'
      }
      width={1120}
      onClose={() => void requestClose()}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => void requestClose()}
            disabled={saving}
          >
            {isEnglish ? 'Cancel' : '取消'}
          </Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={saving || offline || !dirty}
            onClick={() => void save()}
          >
            {isEnglish ? 'Save HIP Object' : '保存 HIP 对象'}
          </Button>
        </>
      }
    >
      <div className="hip-editor">
        <div
          className="hip-editor-tabs"
          role="tablist"
          aria-label={isEnglish ? 'HIP object sections' : 'HIP 对象分区'}
        >
          {HIP_TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className={`hip-editor-tab${tab === item.key ? ' is-active' : ''}`}
              onClick={() => setTab(item.key)}
            >
              {isEnglish ? item.en : item.zh}
            </button>
          ))}
        </div>
        <div className="hip-editor-content">
          {renderContent()}
          {error ? (
            <div className="hip-editor-error">
              <Notice tone="danger">{error}</Notice>
            </div>
          ) : null}
        </div>
      </div>
    </Drawer>
  )
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export function HipObjectsPage(): JSX.Element {
  const { language, offline, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'profiles' },
      { key: 'hip-objects' }
    ],
    [vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/hip-objects`

  const [entries, setEntries] = useState<HipRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set())
  const [editor, setEditor] = useState<{ mode: 'add' | 'edit'; row: HipRow | null } | null>(
    null
  )
  const [cloneSource, setCloneSource] = useState<HipRow | null>(null)
  const [cloneName, setCloneName] = useState('')
  const [cloneError, setCloneError] = useState('')
  const [cloning, setCloning] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [custom, predefined] = await Promise.all([
          loadHipRows(baseXPath, steps, 'vsys', vsysName),
          loadHipRows(PREDEFINED_XPATH, PREDEFINED_STEPS, 'predefined', 'Predefined')
        ])
        if (cancelled) return
        setEntries([...custom, ...predefined])
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setEntries([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps, vsysName])

  useEffect(() => {
    setSelectedKeys(new Set())
  }, [query, reloadKey])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries
      .slice()
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => hipRowSearchText(row, isEnglish).includes(needle))
  }, [entries, isEnglish, query])

  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)
  const canEdit = !offline && !error && !loading

  const selectedRows = useMemo(
    () => rows.filter((row) => selectedKeys.has(row.key)),
    [rows, selectedKeys]
  )
  const selectedCustom = useMemo(
    () => selectedRows.filter((row) => row.source === 'vsys'),
    [selectedRows]
  )
  const canDeleteSelected =
    !offline &&
    !loading &&
    !deleting &&
    selectedRows.length > 0 &&
    selectedCustom.length === selectedRows.length
  const singleCustom =
    selectedRows.length === 1 && selectedCustom.length === 1 ? selectedCustom[0] : null
  const rowsSelected = rows.length > 0 && selectedRows.length === rows.length
  const rowsSome = selectedRows.length > 0 && !rowsSelected
  const pageSelected =
    pageItems.length > 0 && pageItems.every((row) => selectedKeys.has(row.key))
  const pageSome =
    pageItems.some((row) => selectedKeys.has(row.key)) && !pageSelected

  const toggleRow = (key: string, checked: boolean): void => {
    setSelectedKeys((current) => {
      const next = new Set(current)
      if (checked) next.add(key)
      else next.delete(key)
      return next
    })
  }
  const setPageSelection = (checked: boolean): void => {
    setSelectedKeys((current) => {
      const next = new Set(current)
      for (const row of pageItems) {
        if (checked) next.add(row.key)
        else next.delete(row.key)
      }
      return next
    })
  }
  const setRowsSelection = (checked: boolean): void => {
    setSelectedKeys((current) => {
      const next = new Set(current)
      for (const row of rows) {
        if (checked) next.add(row.key)
        else next.delete(row.key)
      }
      return next
    })
  }
  const clearSelection = (): void => setSelectedKeys(new Set())

  const openCreate = (): void => {
    if (!canEdit) return
    setEditor({ mode: 'add', row: null })
  }

  const openEdit = (row: HipRow): void => {
    if (!canEdit || row.source !== 'vsys') return
    setEditor({ mode: 'edit', row })
  }

  const openClone = (row: HipRow): void => {
    if (!canEdit || row.source !== 'vsys') return
    setCloneSource(row)
    setCloneName(
      uniqueCopyName(
        row.name,
        entries.filter((item) => item.source === 'vsys').map((item) => item.name),
        31
      )
    )
    setCloneError('')
  }

  const cloneSelected = (): void => {
    if (singleCustom) openClone(singleCustom)
  }

  const requestCloseClone = (): void => {
    if (cloning) return
    setCloneSource(null)
    setCloneName('')
    setCloneError('')
  }

  const saveClone = async (): Promise<void> => {
    if (!cloneSource || cloning || offline) return
    const name = cloneName.trim()
    setCloneError('')
    if (!name) {
      setCloneError(isEnglish ? 'New name is required.' : '请输入新名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setCloneError(
        isEnglish
          ? 'HIP object name must be 1–31 letters, numbers, dots, underscores or hyphens.'
          : 'HIP 对象名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (
      entries.some(
        (row) =>
          row.source === cloneSource.source && row.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      setCloneError(isEnglish ? 'A HIP object with this name already exists.' : '已存在同名 HIP 对象。')
      return
    }
    setCloning(true)
    try {
      const copy = cloneElement(cloneSource.entry)
      copy.attributes.name = name
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: baseXPath,
          element: serializeElement(copy)
        })
      )
      notify(
        isEnglish
          ? `Cloned as “${name}” (not yet committed).`
          : `已克隆为“${name}”（尚未提交）。`,
        'success'
      )
      setCloneSource(null)
      setCloneName('')
      clearSelection()
      reload()
    } catch (cloneFailure) {
      setCloneError(
        `${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneFailure)}`
      )
    } finally {
      setCloning(false)
    }
  }

  const removeRows = async (targets: HipRow[]): Promise<void> => {
    if (offline || deleting || targets.length === 0) return
    const customTargets = targets.filter((row) => row.source === 'vsys')
    if (customTargets.length !== targets.length) return
    const ok = await confirm({
      title: isEnglish ? 'Delete HIP Object' : '删除 HIP 对象',
      message:
        customTargets.length === 1
          ? isEnglish
            ? `Delete HIP object “${customTargets[0].name}”?`
            : `确定删除 HIP 对象“${customTargets[0].name}”吗？`
          : isEnglish
            ? `Delete ${customTargets.length} selected HIP objects?`
            : `确定删除选中的 ${customTargets.length} 个 HIP 对象吗？`,
      details: [
        isEnglish
          ? 'Deletion is written to the candidate configuration and takes effect after commit.'
          : '删除会写入候选配置，提交后生效。'
      ],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      for (const row of customTargets) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(
        isEnglish
          ? `${customTargets.length} HIP object(s) deleted (not yet committed).`
          : `已删除 ${customTargets.length} 个 HIP 对象（尚未提交）。`,
        'success'
      )
      clearSelection()
      reload()
    } catch (deleteFailure) {
      notify(
        `${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteFailure)}`,
        'error'
      )
    } finally {
      setDeleting(false)
    }
  }

  const exportCsv = (): void => {
    const header = isEnglish
      ? ['NAME', 'LOCATION', 'CATEGORY', 'CRITERIA', 'VENDOR', 'DESCRIPTION']
      : ['名称', '位置', '类别', '条件', '供应商', '描述']
    const lines = rows.map((row) =>
      [
        row.name,
        rowLocation(row, isEnglish),
        configuredCategories(row.entry, isEnglish),
        String(criteriaCount(row.entry)),
        collectVendors(row.entry).join(', ') || '—',
        nodeTextAt(row.entry, 'description') || '—'
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'hip-objects.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const loadingState = loading
  const emptyTitle = query
    ? isEnglish
      ? 'No matching HIP objects'
      : '没有匹配的 HIP 对象'
    : isEnglish
      ? 'No HIP objects yet'
      : '还没有 HIP 对象'

  return (
    <div className="page hip-objects-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > GlobalProtect' : '对象 > GlobalProtect'}
        title={isEnglish ? 'HIP Objects' : 'HIP 对象'}
        description={
          isEnglish
            ? 'Define host information criteria used by HIP profiles. Criteria are stored under vsys > profiles > hip-objects.'
            : '定义供 HIP 配置文件使用的主机信息条件，保存在 vsys > profiles > hip-objects。'
        }
        actions={
          <Button
            variant="primary"
            icon={<Plus size={17} />}
            onClick={openCreate}
            disabled={!canEdit || deleting}
            title={offline ? (isEnglish ? 'Editing is disabled offline' : '离线状态下无法编辑') : undefined}
          >
            {isEnglish ? 'New HIP object' : '新建 HIP 对象'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load HIP objects: ' : 'HIP 对象读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar hip-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search HIP objects, criteria, vendors...'
                : '搜索 HIP 对象、条件、厂商...'
            }
          />
          <div className="toolbar-meta hip-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${rows.length} total` : `共 ${rows.length} 条`}</span>
            )}
            <Button
              variant="ghost"
              size="sm"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              PDF/CSV
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Reload' : '重新读取'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <Shield size={26} />}
            title={emptyTitle}
            description={
              query
                ? isEnglish
                  ? 'Try a different search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a HIP object and enable the host information criteria GlobalProtect agents must match.'
                  : '创建 HIP 对象，并启用 GlobalProtect 客户端需要匹配的主机信息条件。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear Search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={!canEdit}
                >
                  {isEnglish ? 'New HIP object' : '新建 HIP 对象'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="bulk-bar">
              <SelectCheckbox
                checked={rowsSelected}
                indeterminate={rowsSome}
                disabled={loading || deleting}
                label={
                  isEnglish
                    ? `Select all filtered (${total})`
                    : `全选筛选结果（${total}）`
                }
                ariaLabel={isEnglish ? 'Select all filtered HIP objects' : '全选筛选结果'}
                onChange={setRowsSelection}
              />
              <span className="bulk-count">
                {isEnglish
                  ? `${selectedRows.length} selected`
                  : `已选 ${selectedRows.length} 项`}
              </span>
              {selectedRows.length > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={clearSelection}
                  disabled={deleting}
                >
                  {isEnglish ? 'Clear selection' : '清除选择'}
                </Button>
              ) : null}
              <div className="bulk-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Copy size={14} />}
                  onClick={cloneSelected}
                  disabled={!singleCustom || !canEdit || cloning}
                >
                  {isEnglish ? 'Clone' : '克隆'}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={14} />}
                  onClick={() => void removeRows(selectedRows)}
                  disabled={!canDeleteSelected}
                  loading={deleting}
                >
                  {isEnglish ? 'Delete Selected' : '删除所选'}
                </Button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table bulk-table hip-main-table">
                <thead>
                  <tr>
                    <th className="bulk-select-col" scope="col">
                      <SelectCheckbox
                        checked={pageSelected}
                        indeterminate={pageSome}
                        disabled={loading || deleting}
                        ariaLabel={isEnglish ? 'Select all on this page' : '全选当前页'}
                        onChange={setPageSelection}
                      />
                    </th>
                    <th style={{ width: '17%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '10%' }}>{isEnglish ? 'Location' : '位置'}</th>
                    <th style={{ width: '21%' }}>{isEnglish ? 'Category' : '类别'}</th>
                    <th style={{ width: '8%' }}>{isEnglish ? 'Criteria' : '条件'}</th>
                    <th style={{ width: '14%' }}>{isEnglish ? 'Vendor' : '供应商'}</th>
                    <th>{isEnglish ? 'Description' : '描述'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => {
                    const categories = configuredCategories(row.entry, isEnglish)
                    const vendors = collectVendors(row.entry).join(', ')
                    const description = nodeTextAt(row.entry, 'description')
                    const count = criteriaCount(row.entry)
                    return (
                      <tr
                        key={row.key}
                        className={selectedKeys.has(row.key) ? 'bulk-row-selected' : undefined}
                      >
                        <td className="bulk-select-col">
                          <SelectCheckbox
                            checked={selectedKeys.has(row.key)}
                            disabled={loading || deleting}
                            ariaLabel={
                              isEnglish
                                ? `Select HIP object ${row.name}`
                                : `选择 HIP 对象 ${row.name}`
                            }
                            onChange={(checked) => toggleRow(row.key, checked)}
                          />
                        </td>
                        <td>
                          {row.source === 'vsys' ? (
                            <button
                              type="button"
                              className="link-cell"
                              title={row.name}
                              onClick={() => openEdit(row)}
                              disabled={!canEdit || deleting}
                            >
                              {row.name}
                            </button>
                          ) : (
                            <span className="hip-predefined-name" title={row.name}>
                              {row.name}
                            </span>
                          )}
                        </td>
                        <td>{rowLocation(row, isEnglish)}</td>
                        <td>
                          {categories === '—' ? (
                            <span className="muted">—</span>
                          ) : (
                            <span className="hip-cell-wrap" title={categories}>
                              {categories}
                            </span>
                          )}
                        </td>
                        <td>
                          <Badge tone={count > 0 ? 'blue' : 'neutral'}>{count}</Badge>
                        </td>
                        <td>
                          {vendors ? (
                            <span className="hip-vendor-cell" title={vendors}>
                              {vendors}
                            </span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td>
                          {description ? (
                            <span className="cell-description" title={description}>
                              {description}
                            </span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td className="col-actions">
                          {row.source === 'vsys' ? (
                            <div className="row-actions">
                              <IconButton
                                label={isEnglish ? 'Edit' : '编辑'}
                                onClick={() => openEdit(row)}
                                disabled={!canEdit || deleting}
                              >
                                <Pencil size={15} />
                              </IconButton>
                              <IconButton
                                label={isEnglish ? 'Clone' : '克隆'}
                                onClick={() => openClone(row)}
                                disabled={!canEdit || deleting}
                              >
                                <Copy size={15} />
                              </IconButton>
                              <IconButton
                                label={isEnglish ? 'Delete' : '删除'}
                                tone="danger"
                                onClick={() => void removeRows([row])}
                                disabled={!canEdit || deleting}
                              >
                                <Trash2 size={16} />
                              </IconButton>
                            </div>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              pageCount={pageCount}
              total={total}
              onChange={setPage}
            />
          </>
        )}
      </section>

      {editor ? (
        <HipObjectEditor
          key={`${editor.mode}:${editor.row?.key ?? 'new'}`}
          mode={editor.mode}
          row={editor.row}
          rows={entries}
          isEnglish={isEnglish}
          baseXPath={baseXPath}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null)
            reload()
          }}
        />
      ) : null}

      <Modal
        open={cloneSource !== null}
        title={isEnglish ? 'Clone HIP Object' : '克隆 HIP 对象'}
        width={520}
        onClose={requestCloseClone}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={requestCloseClone}
              disabled={cloning}
            >
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="hip-object-clone-form"
              loading={cloning}
              disabled={cloning || !cloneName.trim()}
            >
              {isEnglish ? 'Clone' : '克隆'}
            </Button>
          </>
        }
      >
        {cloneSource ? (
          <form
            id="hip-object-clone-form"
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault()
              void saveClone()
            }}
          >
            {cloneError ? <Notice tone="danger">{cloneError}</Notice> : null}
            <p className="modal-description">
              {isEnglish
                ? 'All criteria, including unknown XML fields, are copied. Adjust the new name and then edit the copy.'
                : '将复制全部条件（包括未识别的 XML 字段）。设置新名称后可继续编辑副本。'}
            </p>
            <Field label={isEnglish ? 'Source' : '源对象'}>
              <TextInput value={cloneSource.name} disabled spellCheck={false} />
            </Field>
            <Field
              label={isEnglish ? 'New Name' : '新名称'}
              required
              hint={
                isEnglish
                  ? 'Up to 31 letters, numbers, dots, underscores or hyphens.'
                  : '最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
              }
              htmlFor="hip-object-clone-name"
            >
              <TextInput
                id="hip-object-clone-name"
                value={cloneName}
                maxLength={31}
                spellCheck={false}
                autoFocus
                autoComplete="off"
                onChange={(event) => {
                  setCloneName(event.target.value)
                  setCloneError('')
                }}
              />
            </Field>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
