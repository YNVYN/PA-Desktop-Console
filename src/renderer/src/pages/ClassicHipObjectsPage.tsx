import type { JSX, ReactNode } from 'react'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { CirclePlus, Trash2 } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { CwDialog, CwFormRow } from './classic/CwKit'
import {
  OBJECT_MISC_DEVICE_NAME,
  entryChild,
  entryText,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup
} from './ClassicDevicesPage'
import {
  ObjectMiscDetailPage,
  ensureChildNode,
  removeChildNode,
  setChildText,
  type ObjectMiscDetailEditorContext
} from './ClassicSpywarePage'
import './ClassicObjectsMisc.css'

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

function configuredCategories(entry: XmlElement, isEnglish: boolean): string {
  const labels = SECTION_LABELS.filter(([tag]) => Boolean(entryChild(entry, tag))).map(([, en, zh]) => isEnglish ? en : zh)
  return labels.length > 0 ? labels.join(', ') : '—'
}

function collectVendors(entry: XmlElement): string[] {
  const found = new Set<string>()
  const walk = (node: XmlElement): void => {
    if (node.tag === 'vendor') {
      for (const member of node.children.filter((child) => child.tag === 'member')) {
        const value = member.text?.trim()
        if (value) found.add(value)
      }
    }
    for (const child of node.children) walk(child)
  }
  walk(entry)
  return [...found]
}

const COLUMNS: ObjectMiscColumn[] = [
  { key: 'name', label: 'NAME', labelZh: '名称', width: 170, value: (row) => row.name },
  { key: 'location', label: 'LOCATION', labelZh: '位置', width: 110, value: (row) => row.location },
  { key: 'category', label: 'CATEGORY', labelZh: '类别', width: 280, value: (row, en) => configuredCategories(row.entry, en) },
  { key: 'criteria', label: 'CRITERIA', labelZh: '条件', width: 120, value: (row) => String(['host-info', 'network-info', 'mobile-device', 'patch-management', 'firewall', 'anti-malware', 'disk-backup', 'disk-encryption', 'data-loss-prevention', 'certificate', 'custom-checks'].filter((tag) => Boolean(entryChild(row.entry, tag))).length) },
  { key: 'vendor', label: 'VENDOR', labelZh: '供应商', width: 160, value: (row) => collectVendors(row.entry).join(', ') || '—' },
  { key: 'description', label: 'DESCRIPTION', labelZh: '描述', width: 260, value: (row) => entryText(row.entry, 'description') || '—' }
]

type ChoiceMode = '' | 'contains' | 'is' | 'is-not'
type ChoiceValue = { mode: ChoiceMode; value: string }

function readChoice(entry: XmlElement, criterion: string): ChoiceValue {
  const choice = entryChild(entry, 'host-info', 'criteria', criterion, 'choice')
  if (!choice) return { mode: '', value: '' }
  const modeNode = choice.children.find((child) => child.tag === 'contains' || child.tag === 'is' || child.tag === 'is-not')
  if (!modeNode) return { mode: '', value: '' }
  return { mode: modeNode.tag as ChoiceMode, value: modeNode.text?.trim() ?? '' }
}

function readOs(entry: XmlElement): { vendor: string; value: string } {
  const choice = entryChild(entry, 'host-info', 'criteria', 'os', 'choice', 'contains', 'choice')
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

type DraftUpdater = (mutate: (entry: XmlElement) => void) => void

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

function readBoolNode(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const node = nodeAt(parent, tag)
  if (!node) return fallback
  const text = node.text?.trim() ?? ''
  if (text === 'no' || text === 'false') return false
  if (text === 'yes' || text === 'true') return true
  return fallback
}

function writeBoolNode(parent: XmlElement, tag: string, value: boolean): void {
  removeChildNode(parent, tag)
  const node = emptyElement(tag)
  node.text = value ? 'yes' : 'no'
  parent.children.push(node)
}

function writeEnumNode(parent: XmlElement, tag: string, value: string): void {
  removeChildNode(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function readChoiceNode(parent: XmlElement | null | undefined, tag: string): ChoiceValue {
  const node = nodeAt(parent, tag)
  const choice = nodeAt(node, 'choice')
  if (!node || !choice) return { mode: '', value: '' }
  const modeNode = choice.children.find((child) => child.tag === 'contains' || child.tag === 'is' || child.tag === 'is-not')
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

interface FlowChoiceValue {
  mode: '' | 'within' | 'not-within' | 'not-available'
  unit: 'days' | 'hours' | 'versions'
  value: string
}

function readFlowChoice(parent: XmlElement | null | undefined, tag: string, units: Array<'days' | 'hours' | 'versions'>, allowNotAvailable: boolean): FlowChoiceValue {
  const node = nodeAt(parent, tag)
  const choice = nodeAt(node, 'choice')
  if (!node || !choice) return { mode: '', unit: units[0], value: '' }
  if (allowNotAvailable && nodeAt(choice, 'not-available')) return { mode: 'not-available', unit: units[0], value: '' }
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

interface StringChoiceValue {
  mode: string
  value: string
}

function readStringChoice(parent: XmlElement | null | undefined, tag: string): StringChoiceValue {
  const node = nodeAt(parent, tag)
  const choice = nodeAt(node, 'choice')
  if (!node || !choice) return { mode: '', value: '' }
  const branch = choice.children[0]
  if (!branch) return { mode: '', value: '' }
  const value = nodeAt(branch, 'versions')?.text?.trim() ?? nodeAt(branch, 'days')?.text?.trim() ?? branch.text?.trim() ?? ''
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

interface NetworkChoiceValue {
  mode: '' | 'is' | 'is-not'
  type: '' | 'wifi' | 'mobile' | 'ethernet' | 'unknown'
  value: string
}

function readNetworkChoice(entry: XmlElement | null | undefined): NetworkChoiceValue {
  const network = nodeAt(entry, 'network-info', 'criteria', 'network')
  const choice = nodeAt(network, 'choice')
  const mode = choice?.children.find((child) => child.tag === 'is' || child.tag === 'is-not')
  if (!mode) return { mode: '', type: '', value: '' }
  const typeNode = mode.children[0]
  if (!typeNode) return { mode: mode.tag as 'is' | 'is-not', type: '', value: '' }
  const value = typeNode.tag === 'wifi' ? nodeTextAt(typeNode, 'ssid') : typeNode.tag === 'mobile' ? nodeTextAt(typeNode, 'carrier') : ''
  return { mode: mode.tag as 'is' | 'is-not', type: typeNode.tag as NetworkChoiceValue['type'], value }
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
  return (nodeAt(parent, tag)?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
}

function writeMemberStrings(parent: XmlElement, tag: string, values: string[]): void {
  removeChildNode(parent, tag)
  const clean = values.map((value) => value.trim()).filter(Boolean)
  if (clean.length === 0) return
  const node = emptyElement(tag)
  for (const value of clean) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}

function uniqueChildName(parent: XmlElement, prefix: string): string {
  const names = new Set((parent.children ?? []).filter((child) => child.tag === 'entry').map((child) => child.attributes.name ?? ''))
  let index = 1
  let candidate = `${prefix}-${index}`
  while (names.has(candidate)) {
    index += 1
    candidate = `${prefix}-${index}`
  }
  return candidate
}

function HipCategoryShell({ title, enabled, onToggle, children }: { title: string; enabled: boolean; onToggle: (checked: boolean) => void; children: ReactNode }): JSX.Element {
  return (
    <fieldset className="cwui-fieldset cwui-hip-category">
      <legend>
        <label className="cwui-check cwui-hip-category-toggle">
          <input type="checkbox" checked={enabled} onChange={(event) => onToggle(event.target.checked)} />
          <span>{title}</span>
        </label>
      </legend>
      <fieldset className="cwui-hip-category-fields" disabled={!enabled}>{children}</fieldset>
    </fieldset>
  )
}

function HipChoiceRow({ label, value, onChange, isEnglish, idPrefix }: { label: string; value: ChoiceValue; onChange: (value: ChoiceValue) => void; isEnglish: boolean; idPrefix: string }): JSX.Element {
  return (
    <div className="cwui-hip-criterion-row">
      <span className="cwui-hip-criterion-label">{label}</span>
      <select
        className="cwui-select cwui-hip-criterion-mode"
        value={value.mode}
        onChange={(event) => onChange({ mode: event.target.value as ChoiceMode, value: value.value })}
      >
        <option value="">{isEnglish ? 'None' : '无'}</option>
        <option value="contains">{isEnglish ? 'Contains' : '包含'}</option>
        <option value="is">{isEnglish ? 'Is' : '等于'}</option>
        <option value="is-not">{isEnglish ? 'Is Not' : '不等于'}</option>
      </select>
      <input
        id={`cw-hip-${idPrefix}-value`}
        className="cwui-input cwui-hip-criterion-value"
        value={value.value}
        maxLength={255}
        spellCheck={false}
        disabled={!value.mode}
        onChange={(event) => onChange({ mode: value.mode, value: event.target.value })}
      />
    </div>
  )
}

function HipFlowRow({ label, value, onChange, isEnglish, units, allowNotAvailable, idPrefix }: { label: string; value: FlowChoiceValue; onChange: (value: FlowChoiceValue) => void; isEnglish: boolean; units: Array<{ key: 'days' | 'hours' | 'versions'; en: string; zh: string }>; allowNotAvailable: boolean; idPrefix: string }): JSX.Element {
  return (
    <div className="cwui-hip-criterion-row cwui-hip-flow-row">
      <span className="cwui-hip-criterion-label">{label}</span>
      <select
        className="cwui-select cwui-hip-criterion-mode"
        value={value.mode}
        onChange={(event) => onChange({ ...value, mode: event.target.value as FlowChoiceValue['mode'], value: event.target.value === 'not-available' ? '' : value.value })}
      >
        <option value="">{isEnglish ? 'None' : '无'}</option>
        {allowNotAvailable ? <option value="not-available">{isEnglish ? 'Not Available' : '不可用'}</option> : null}
        <option value="within">{isEnglish ? 'Within' : '在...内'}</option>
        <option value="not-within">{isEnglish ? 'Not Within' : '不在...内'}</option>
      </select>
      {value.mode === 'within' || value.mode === 'not-within' ? (
        <div className="cwui-hip-flow-value">
          <input
            id={`cw-hip-${idPrefix}-value`}
            className="cwui-input"
            value={value.value}
            inputMode="numeric"
            maxLength={6}
            spellCheck={false}
            onChange={(event) => onChange({ ...value, value: event.target.value.replace(/[^\d]/g, '') })}
          />
          <select
            className="cwui-select"
            value={value.unit}
            onChange={(event) => onChange({ ...value, unit: event.target.value as FlowChoiceValue['unit'] })}
          >
            {units.map((unit) => <option key={unit.key} value={unit.key}>{isEnglish ? unit.en : unit.zh}</option>)}
          </select>
        </div>
      ) : <span />}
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

function HipStringChoiceRow({ label, value, onChange, isEnglish, idPrefix, optionKeys }: { label: string; value: StringChoiceValue; onChange: (value: StringChoiceValue) => void; isEnglish: boolean; idPrefix: string; optionKeys?: string[] }): JSX.Element {
  const options = optionKeys ? STRING_CHOICE_OPTIONS.filter((option) => optionKeys.includes(option.key)) : STRING_CHOICE_OPTIONS
  return (
    <div className="cwui-hip-criterion-row">
      <span className="cwui-hip-criterion-label">{label}</span>
      <select
        className="cwui-select cwui-hip-criterion-mode"
        value={value.mode}
        onChange={(event) => onChange({ mode: event.target.value, value: event.target.value ? value.value : '' })}
      >
        {options.map((option) => <option key={option.key} value={option.key}>{isEnglish ? option.en : option.zh}</option>)}
      </select>
      {value.mode ? (
        <input
          id={`cw-hip-${idPrefix}-value`}
          className="cwui-input cwui-hip-criterion-value"
          value={value.value}
          spellCheck={false}
          onChange={(event) => onChange({ ...value, value: event.target.value })}
        />
      ) : null}
    </div>
  )
}

function HipCriteriaFlags({ draft, update, sectionTag, isEnglish, showIsEnabled, showIsInstalled = true, right }: { draft: XmlElement; update: DraftUpdater; sectionTag: string; isEnglish: boolean; showIsEnabled?: boolean; showIsInstalled?: boolean; right?: ReactNode }): JSX.Element {
  const criteria = nodeAt(draft, sectionTag, 'criteria')
  return (
    <div className="cwui-hip-inline-criteria">
      {showIsInstalled ? (
        <label className="cwui-check cwui-hip-installed-check">
          <input type="checkbox" checked={readBoolNode(criteria, 'is-installed', true)} onChange={(event) => update((entry) => writeBoolNode(ensureAt(entry, sectionTag, 'criteria'), 'is-installed', event.target.checked))} />
          <span>{isEnglish ? 'Is Installed' : '已安装'}</span>
        </label>
      ) : null}
      <div className="cwui-hip-inline-criteria-right">
        {right ?? (showIsEnabled ? (
          <label className="cwui-hip-inline-select">
            <span>{isEnglish ? 'Is Enabled' : '已启用'}</span>
            <select className="cwui-select" value={nodeTextAt(criteria, 'is-enabled')} onChange={(event) => update((entry) => writeEnumNode(ensureAt(entry, sectionTag, 'criteria'), 'is-enabled', event.target.value))}>
              <option value="">{isEnglish ? 'None' : '无'}</option>
              <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
              <option value="no">{isEnglish ? 'No' : '否'}</option>
              <option value="not-available">{isEnglish ? 'Not Available' : '不可用'}</option>
            </select>
          </label>
        ) : null)}
      </div>
    </div>
  )
}

function HipVendorTable({ draft, update, sectionTag, isEnglish }: { draft: XmlElement; update: DraftUpdater; sectionTag: string; isEnglish: boolean }): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const vendors = (nodeAt(draft, sectionTag, 'vendor')?.children ?? []).filter((child) => child.tag === 'entry')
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
    <div className="cwui-hip-table-section">
      <div className="cwui-hip-table-wrap">
        <table className="cwui-hip-table">
          <thead><tr><th><input type="checkbox" aria-label={isEnglish ? 'Select all vendors' : '选择所有厂商'} checked={vendors.length > 0 && selected.length === vendors.length} onChange={(event) => setSelected(event.target.checked ? vendors.map((_, index) => index) : [])} /></th><th>{isEnglish ? 'VENDOR' : '厂商'}</th><th>{isEnglish ? 'PRODUCT' : '产品'}</th></tr></thead>
          <tbody>
            {vendors.length === 0 ? <tr><td colSpan={3} className="cwui-hip-table-empty" /></tr> : vendors.map((row, index) => (
              <tr key={index}>
                <td><input type="checkbox" checked={selected.includes(index)} aria-label={isEnglish ? `Select vendor ${index + 1}` : `选择厂商 ${index + 1}`} onChange={(event) => setSelected((current) => event.target.checked ? [...current, index] : current.filter((item) => item !== index))} /></td>
                <td><input className="cwui-input" value={row.attributes.name ?? ''} spellCheck={false} aria-label={isEnglish ? `Vendor ${index + 1}` : `厂商 ${index + 1}`} onChange={(event) => updateVendor(index, (target) => { target.attributes.name = event.target.value })} /></td>
                <td><input className="cwui-input" value={readMemberStrings(row, 'product').join(', ')} spellCheck={false} aria-label={isEnglish ? `Product ${index + 1}` : `产品 ${index + 1}`} onChange={(event) => updateVendor(index, (target) => writeMemberStrings(target, 'product', event.target.value.split(',')))} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="cwui-hip-table-actions">
          <button type="button" className="cwui-btn cwui-hip-add" onClick={() => { update((entry) => { const array = ensureAt(entry, sectionTag, 'vendor'); const row = emptyElement('entry', { name: uniqueChildName(array, 'vendor') }); array.children.push(row) }); setSelected([]) }}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add' : '添加'}</button>
          <button type="button" className="cwui-btn" disabled={selected.length === 0} onClick={removeSelected}><Trash2 size={13} aria-hidden="true" />{isEnglish ? 'Delete' : '删除'}</button>
        </div>
      </div>
    </div>
  )
}

function HipExcludeVendor({ draft, update, sectionTag, isEnglish }: { draft: XmlElement; update: DraftUpdater; sectionTag: string; isEnglish: boolean }): JSX.Element {
  return (
    <CwFormRow label="">
      <label className="cwui-check">
        <input type="checkbox" checked={readBoolNode(nodeAt(draft, sectionTag), 'exclude-vendor', false)} onChange={(event) => update((entry) => writeBoolNode(ensureAt(entry, sectionTag), 'exclude-vendor', event.target.checked))} />
        <span>{isEnglish ? 'Exclude Vendor' : '排除厂商'}</span>
      </label>
    </CwFormRow>
  )
}

interface HipFormProps {
  draft: XmlElement
  update: DraftUpdater
  isEnglish: boolean
}

const DAY_UNITS: Array<{ key: 'days'; en: string; zh: string }> = [{ key: 'days', en: 'Days', zh: '天' }]
const DAY_HOUR_UNITS: Array<{ key: 'days' | 'hours'; en: string; zh: string }> = [
  { key: 'days', en: 'Days', zh: '天' },
  { key: 'hours', en: 'Hours', zh: '小时' }
]
const DAY_VERSION_UNITS: Array<{ key: 'days' | 'versions'; en: string; zh: string }> = [
  { key: 'days', en: 'Days', zh: '天' },
  { key: 'versions', en: 'Versions', zh: '版本' }
]
const SEVERITY_OPTION_KEYS = ['', 'greater-equal', 'greater-than', 'is', 'is-not', 'less-equal', 'less-than']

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

function HipNetworkInfoSection({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const enabled = Boolean(nodeAt(draft, 'network-info'))
  const network = readNetworkChoice(draft)
  const change = (next: NetworkChoiceValue): void => update((entry) => writeNetworkChoice(entry, next))
  return (
    <>
      <fieldset className="cwui-fieldset cwui-hip-category">
      <legend>
        <label className="cwui-check cwui-hip-category-toggle">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => update((entry) => {
              if (event.target.checked) ensureAt(entry, 'network-info', 'criteria')
              else removeChildNode(entry, 'network-info')
            })}
          />
          <span>{isEnglish ? 'Mobile Device Network Info' : '移动设备网络信息'}</span>
        </label>
      </legend>
      <fieldset className="cwui-hip-category-fields" disabled={!enabled}>
        <div className="cwui-hip-criterion-row cwui-hip-network-row">
          <span className="cwui-hip-criterion-label">{isEnglish ? 'Network' : '网络'}</span>
          <select
            className="cwui-select cwui-hip-criterion-mode"
            value={network.mode}
            onChange={(event) => {
              const mode = event.target.value as NetworkChoiceValue['mode']
              change({ mode, type: mode ? (network.type || 'wifi') : '', value: mode ? network.value : '' })
            }}
          >
            <option value="">{isEnglish ? 'None' : '无'}</option>
            <option value="is">{isEnglish ? 'Is' : '等于'}</option>
            <option value="is-not">{isEnglish ? 'Is Not' : '不等于'}</option>
          </select>
          {network.mode ? (
            <select
              className="cwui-select cwui-hip-network-type"
              value={network.type}
              onChange={(event) => change({ ...network, type: event.target.value as NetworkChoiceValue['type'], value: '' })}
            >
              <option value="wifi">{isEnglish ? 'Wi-Fi' : 'Wi-Fi'}</option>
              <option value="mobile">{isEnglish ? 'Mobile' : '移动网络'}</option>
              <option value="ethernet">{isEnglish ? 'Ethernet' : '以太网'}</option>
              <option value="unknown">{isEnglish ? 'Unknown' : '未知'}</option>
            </select>
          ) : null}
          {network.mode && (network.type === 'wifi' || network.type === 'mobile') ? (
            <input
              className="cwui-input cwui-hip-criterion-value"
              value={network.value}
              spellCheck={false}
              aria-label={network.type === 'wifi' ? 'SSID' : isEnglish ? 'Carrier' : '运营商'}
              placeholder={network.type === 'wifi' ? 'SSID' : isEnglish ? 'Carrier' : '运营商'}
              onChange={(event) => change({ ...network, value: event.target.value })}
            />
          ) : null}
        </div>
        </fieldset>
      </fieldset>
      <div className="cwui-object-misc-note">
        {isEnglish ? 'This match criteria applies to mobile devices only.' : '此匹配条件仅适用于移动设备。'}
      </div>
    </>
  )
}

function HipSubTabs({ tabs, active, onChange }: { tabs: Array<{ key: string; label: string }>; active: string; onChange: (key: string) => void }): JSX.Element {
  return (
    <div className="cwui-hip-subtabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={active === tab.key}
          className={`cwui-hip-subtab ${active === tab.key ? 'is-active' : ''}`}
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

function HipAppTable({ draft, update, isEnglish, path, label }: HipFormProps & { path: string[]; label?: string }): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const rows = (nodeAt(draft, ...path)?.children ?? []).filter((child) => child.tag === 'entry')
  const updateArray = (mutate: (array: XmlElement) => void): void => update((entry) => mutate(ensureAt(entry, ...path)))
  const updateRow = (index: number, mutate: (row: XmlElement) => void): void => updateArray((array) => {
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
    <div className="cwui-hip-table-section">
      {label ? <div className="cwui-hip-table-label">{label}</div> : null}
      <div className="cwui-hip-table-wrap">
        <table className="cwui-hip-table">
          <thead><tr><th><input type="checkbox" aria-label={isEnglish ? 'Select all applications' : '选择所有应用'} checked={rows.length > 0 && selected.length === rows.length} onChange={(event) => setSelected(event.target.checked ? rows.map((_, index) => index) : [])} /></th><th>{isEnglish ? 'PACKAGE' : '软件包'}</th><th>{isEnglish ? 'HASH' : '哈希'}</th></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={3} className="cwui-hip-table-empty" /></tr> : rows.map((row, index) => (
              <tr key={index}>
                <td><input type="checkbox" checked={selected.includes(index)} aria-label={isEnglish ? `Select application ${index + 1}` : `选择应用 ${index + 1}`} onChange={(event) => setSelected((current) => event.target.checked ? [...current, index] : current.filter((item) => item !== index))} /></td>
                <td><input className="cwui-input" value={nodeTextAt(row, 'package')} spellCheck={false} onChange={(event) => updateRow(index, (target) => setChildText(target, 'package', event.target.value))} /></td>
                <td><input className="cwui-input" value={nodeTextAt(row, 'hash')} spellCheck={false} onChange={(event) => updateRow(index, (target) => setChildText(target, 'hash', event.target.value))} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="cwui-hip-table-actions">
          <button type="button" className="cwui-btn cwui-hip-add" onClick={() => { updateArray((array) => { array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'app') })) }); setSelected([]) }}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add' : '添加'}</button>
          <button type="button" className="cwui-btn" disabled={selected.length === 0} onClick={removeSelected}><Trash2 size={13} aria-hidden="true" />{isEnglish ? 'Delete' : '删除'}</button>
        </div>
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
  const updateCriteria = (mutate: (target: XmlElement) => void): void => update((entry) => mutate(ensureAt(entry, 'mobile-device', 'criteria')))
  const updateApplications = (mutate: (target: XmlElement) => void): void => update((entry) => mutate(ensureAt(entry, 'mobile-device', 'criteria', 'applications')))
  const hasMalware = readPresenceValue(applications, 'has-malware')
  return (
    <>
      <HipCategoryShell
        title={isEnglish ? 'Mobile Device' : '移动设备'}
        enabled={enabled}
        onToggle={(checked) => update((entry) => {
          if (checked) ensureAt(entry, 'mobile-device', 'criteria')
          else removeChildNode(entry, 'mobile-device')
        })}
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
          <>
            <HipChoiceRow label="Model" value={readChoiceNode(criteria, 'model')} onChange={(value) => updateCriteria((target) => writeChoiceNode(target, 'model', value))} isEnglish={isEnglish} idPrefix="mobile-model" />
            <HipChoiceRow label="Tag" value={readChoiceNode(criteria, 'tag')} onChange={(value) => updateCriteria((target) => writeChoiceNode(target, 'tag', value))} isEnglish={isEnglish} idPrefix="mobile-tag" />
            <HipChoiceRow label={isEnglish ? 'Phone Number' : '电话号码'} value={readChoiceNode(criteria, 'phone-number')} onChange={(value) => updateCriteria((target) => writeChoiceNode(target, 'phone-number', value))} isEnglish={isEnglish} idPrefix="mobile-phone" />
            <HipChoiceRow label="IMEI" value={readChoiceNode(criteria, 'imei')} onChange={(value) => updateCriteria((target) => writeChoiceNode(target, 'imei', value))} isEnglish={isEnglish} idPrefix="mobile-imei" />
          </>
        ) : null}
        {sub === 'settings' ? (
          <>
            <CwFormRow label={isEnglish ? 'Passcode' : '密码'}>
              <select className="cwui-select" value={nodeTextAt(criteria, 'passcode-set')} onChange={(event) => updateCriteria((target) => writeEnumNode(target, 'passcode-set', event.target.value))}>
                <option value="">{isEnglish ? 'None' : '无'}</option>
                <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
                <option value="no">{isEnglish ? 'No' : '否'}</option>
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Rooted/Jailbroken' : '已 Root/越狱'}>
              <select className="cwui-select" value={nodeTextAt(criteria, 'jailbroken')} onChange={(event) => updateCriteria((target) => writeEnumNode(target, 'jailbroken', event.target.value))}>
                <option value="">{isEnglish ? 'None' : '无'}</option>
                <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
                <option value="no">{isEnglish ? 'No' : '否'}</option>
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Disk Encryption' : '磁盘加密'}>
              <select className="cwui-select" value={nodeTextAt(criteria, 'disk-encrypted')} onChange={(event) => updateCriteria((target) => writeEnumNode(target, 'disk-encrypted', event.target.value))}>
                <option value="">{isEnglish ? 'None' : '无'}</option>
                <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
                <option value="no">{isEnglish ? 'No' : '否'}</option>
              </select>
            </CwFormRow>
            <HipFlowRow
              label={isEnglish ? 'Time Since Last Check-in' : '距上次签到时间'}
              value={readFlowChoice(criteria, 'last-checkin-time', ['days'], false)}
              onChange={(value) => updateCriteria((target) => writeFlowChoice(target, 'last-checkin-time', value))}
              isEnglish={isEnglish}
              units={DAY_UNITS}
              allowNotAvailable={false}
              idPrefix="mobile-checkin"
            />
          </>
        ) : null}
        {sub === 'apps' ? (
          <fieldset className="cwui-fieldset cwui-hip-apps-panel">
            <legend>{isEnglish ? 'Apps' : '应用'}</legend>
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
                <CwFormRow label={isEnglish ? 'Has Malware' : '存在恶意软件'}>
                  <select className="cwui-select" value={hasMalware} onChange={(event) => updateApplications((target) => writePresenceValue(target, 'has-malware', event.target.value))}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
                    <option value="no">{isEnglish ? 'No' : '否'}</option>
                  </select>
                </CwFormRow>
                {hasMalware === 'yes' ? (
                  <HipAppTable label={isEnglish ? 'Exclude' : '排除'} path={['mobile-device', 'criteria', 'applications', 'has-malware', 'yes', 'excludes']} draft={draft} update={update} isEnglish={isEnglish} />
                ) : null}
              </>
            ) : (
              <>
                <CwFormRow label={isEnglish ? 'Has apps that are not managed' : '存在未受管应用'}>
                  <select className="cwui-select" value={nodeTextAt(applications, 'has-unmanaged-app')} onChange={(event) => updateApplications((target) => writeEnumNode(target, 'has-unmanaged-app', event.target.value))}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
                    <option value="no">{isEnglish ? 'No' : '否'}</option>
                  </select>
                </CwFormRow>
                <HipAppTable path={['mobile-device', 'criteria', 'applications', 'includes']} draft={draft} update={update} isEnglish={isEnglish} />
              </>
            )}
          </fieldset>
        ) : null}
      </HipCategoryShell>
      <div className="cwui-object-misc-note">
        {isEnglish
          ? 'To collect mobile device attributes and utilize them in HIP enforcement policies, GlobalProtect requires an MDM system. For supported systems, please see the admin guide for your PAN-OS version.'
          : '要在 HIP 强制策略中使用移动设备属性，GlobalProtect 需要 MDM 系统。支持的系统请参阅当前 PAN-OS 版本的管理员指南。'}
      </div>
    </>
  )
}

function HipFirewallForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  return (
    <HipCategoryShell title="Firewall" enabled={Boolean(nodeAt(draft, 'firewall'))} onToggle={(checked) => update((entry) => { if (checked) ensureAt(entry, 'firewall', 'criteria'); else removeChildNode(entry, 'firewall') })}>
      <HipCriteriaFlags draft={draft} update={update} sectionTag="firewall" isEnglish={isEnglish} showIsEnabled />
      <HipVendorTable draft={draft} update={update} sectionTag="firewall" isEnglish={isEnglish} />
      <HipExcludeVendor draft={draft} update={update} sectionTag="firewall" isEnglish={isEnglish} />
    </HipCategoryShell>
  )
}

function HipDlpForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  return (
    <HipCategoryShell title={isEnglish ? 'Data Loss Prevention' : '数据丢失防护'} enabled={Boolean(nodeAt(draft, 'data-loss-prevention'))} onToggle={(checked) => update((entry) => { if (checked) ensureAt(entry, 'data-loss-prevention', 'criteria'); else removeChildNode(entry, 'data-loss-prevention') })}>
      <HipCriteriaFlags draft={draft} update={update} sectionTag="data-loss-prevention" isEnglish={isEnglish} showIsEnabled />
      <HipVendorTable draft={draft} update={update} sectionTag="data-loss-prevention" isEnglish={isEnglish} />
      <HipExcludeVendor draft={draft} update={update} sectionTag="data-loss-prevention" isEnglish={isEnglish} />
    </HipCategoryShell>
  )
}

function HipDiskBackupForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const criteria = nodeAt(draft, 'disk-backup', 'criteria')
  return (
    <HipCategoryShell title={isEnglish ? 'Disk Backup' : '磁盘备份'} enabled={Boolean(nodeAt(draft, 'disk-backup'))} onToggle={(checked) => update((entry) => { if (checked) ensureAt(entry, 'disk-backup', 'criteria'); else removeChildNode(entry, 'disk-backup') })}>
      <HipCriteriaFlags draft={draft} update={update} sectionTag="disk-backup" isEnglish={isEnglish} />
      <HipFlowRow
        label={isEnglish ? 'Last Backup Time' : '最后备份时间'}
        value={readFlowChoice(criteria, 'last-backup-time', ['days', 'hours'], true)}
        onChange={(value) => update((entry) => writeFlowChoice(ensureAt(entry, 'disk-backup', 'criteria'), 'last-backup-time', value))}
        isEnglish={isEnglish}
        units={DAY_HOUR_UNITS}
        allowNotAvailable
        idPrefix="backup-time"
      />
      <HipVendorTable draft={draft} update={update} sectionTag="disk-backup" isEnglish={isEnglish} />
      <HipExcludeVendor draft={draft} update={update} sectionTag="disk-backup" isEnglish={isEnglish} />
    </HipCategoryShell>
  )
}

function HipAntiMalwareForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const criteria = nodeAt(draft, 'anti-malware', 'criteria')
  const realTimeProtection = (
    <label className="cwui-hip-inline-select">
      <span>{isEnglish ? 'Real Time Protection' : '实时保护'}</span>
      <select className="cwui-select" value={nodeTextAt(criteria, 'real-time-protection')} onChange={(event) => update((entry) => writeEnumNode(ensureAt(entry, 'anti-malware', 'criteria'), 'real-time-protection', event.target.value))}>
        <option value="">{isEnglish ? 'None' : '无'}</option>
        <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
        <option value="no">{isEnglish ? 'No' : '否'}</option>
        <option value="not-available">{isEnglish ? 'Not Available' : '不可用'}</option>
      </select>
    </label>
  )
  return (
    <HipCategoryShell title={isEnglish ? 'Anti-Malware' : '反恶意软件'} enabled={Boolean(nodeAt(draft, 'anti-malware'))} onToggle={(checked) => update((entry) => { if (checked) ensureAt(entry, 'anti-malware', 'criteria'); else removeChildNode(entry, 'anti-malware') })}>
      <HipCriteriaFlags draft={draft} update={update} sectionTag="anti-malware" isEnglish={isEnglish} right={realTimeProtection} />
      <HipFlowRow
        label={isEnglish ? 'Virus Definition Version' : '病毒定义版本'}
        value={readFlowChoice(criteria, 'virdef-version', ['days', 'versions'], false)}
        onChange={(value) => update((entry) => writeFlowChoice(ensureAt(entry, 'anti-malware', 'criteria'), 'virdef-version', value))}
        isEnglish={isEnglish}
        units={DAY_VERSION_UNITS}
        allowNotAvailable={false}
        idPrefix="av-virdef"
      />
      <HipStringChoiceRow
        label={isEnglish ? 'Product Version' : '产品版本'}
        value={readStringChoice(criteria, 'product-version')}
        onChange={(value) => update((entry) => writeStringChoice(ensureAt(entry, 'anti-malware', 'criteria'), 'product-version', value))}
        isEnglish={isEnglish}
        idPrefix="av-product"
      />
      <HipFlowRow
        label={isEnglish ? 'Last Scan Time' : '最后扫描时间'}
        value={readFlowChoice(criteria, 'last-scan-time', ['days', 'hours'], true)}
        onChange={(value) => update((entry) => writeFlowChoice(ensureAt(entry, 'anti-malware', 'criteria'), 'last-scan-time', value))}
        isEnglish={isEnglish}
        units={DAY_HOUR_UNITS}
        allowNotAvailable
        idPrefix="av-scan"
      />
      <HipVendorTable draft={draft} update={update} sectionTag="anti-malware" isEnglish={isEnglish} />
      <HipExcludeVendor draft={draft} update={update} sectionTag="anti-malware" isEnglish={isEnglish} />
    </HipCategoryShell>
  )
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

function HipPatchForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [sub, setSub] = useState<'criteria' | 'vendor'>('criteria')
  const [selected, setSelected] = useState<number[]>([])
  const missing = nodeAt(draft, 'patch-management', 'criteria', 'missing-patches')
  const patches = readMemberStrings(missing, 'patches')
  const updateMissing = (mutate: (node: XmlElement) => void): void => update((entry) => mutate(ensureAt(entry, 'patch-management', 'criteria', 'missing-patches')))
  const removeSelected = (): void => {
    updateMissing((target) => writeMemberStrings(target, 'patches', patches.filter((_, index) => !selected.includes(index))))
    setSelected([])
  }
  return (
    <HipCategoryShell title={isEnglish ? 'Patch Management' : '补丁管理'} enabled={Boolean(nodeAt(draft, 'patch-management'))} onToggle={(checked) => update((entry) => { if (checked) ensureAt(entry, 'patch-management', 'criteria'); else removeChildNode(entry, 'patch-management') })}>
      <HipSubTabs
        active={sub}
        onChange={(key) => setSub(key as 'criteria' | 'vendor')}
        tabs={[
          { key: 'criteria', label: isEnglish ? 'Criteria' : '条件' },
          { key: 'vendor', label: isEnglish ? 'Vendor' : '厂商' }
        ]}
      />
      {sub === 'criteria' ? (
        <>
          <HipCriteriaFlags draft={draft} update={update} sectionTag="patch-management" isEnglish={isEnglish} showIsEnabled />
          <fieldset className="cwui-fieldset cwui-hip-missing-patches">
            <legend>{isEnglish ? 'Missing Patches' : '缺少补丁'}</legend>
            <HipStringChoiceRow
              label={isEnglish ? 'Severity' : '严重性'}
              value={readStringChoice(missing, 'severity')}
              onChange={(value) => updateMissing((target) => writeStringChoice(target, 'severity', value))}
              isEnglish={isEnglish}
              idPrefix="patch-severity"
              optionKeys={SEVERITY_OPTION_KEYS}
            />
            <CwFormRow label={isEnglish ? 'Check' : '检查'}>
              <select className="cwui-select" value={nodeTextAt(missing, 'check') || 'has-any'} onChange={(event) => updateMissing((target) => writeEnumNode(target, 'check', event.target.value))}>
                <option value="has-any">{isEnglish ? 'has-any' : '有任何补丁'}</option>
                <option value="has-none">{isEnglish ? 'has-none' : '没有补丁'}</option>
                <option value="has-all">{isEnglish ? 'has-all' : '有全部补丁'}</option>
              </select>
            </CwFormRow>
            <div className="cwui-hip-table-section">
              <div className="cwui-hip-table-wrap">
                <table className="cwui-hip-table">
                  <thead><tr><th><input type="checkbox" aria-label={isEnglish ? 'Select all patches' : '选择所有补丁'} checked={patches.length > 0 && selected.length === patches.length} onChange={(event) => setSelected(event.target.checked ? patches.map((_, index) => index) : [])} /></th><th>{isEnglish ? 'PATCHES' : '补丁'}</th></tr></thead>
                  <tbody>
                    {patches.length === 0 ? <tr><td colSpan={2} className="cwui-hip-table-empty" /></tr> : patches.map((patch, index) => (
                      <tr key={index}>
                        <td><input type="checkbox" checked={selected.includes(index)} aria-label={isEnglish ? `Select patch ${index + 1}` : `选择补丁 ${index + 1}`} onChange={(event) => setSelected((current) => event.target.checked ? [...current, index] : current.filter((item) => item !== index))} /></td>
                        <td><input className="cwui-input" value={patch} spellCheck={false} aria-label={isEnglish ? `Patch ${index + 1}` : `补丁 ${index + 1}`} onChange={(event) => { const next = [...patches]; next[index] = event.target.value; updateMissing((target) => writeMemberStrings(target, 'patches', next)) }} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="cwui-hip-table-actions">
                  <button type="button" className="cwui-btn cwui-hip-add" onClick={() => { updateMissing((target) => writeMemberStrings(target, 'patches', [...patches, uniqueListName(patches, 'patch')])); setSelected([]) }}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add' : '添加'}</button>
                  <button type="button" className="cwui-btn" disabled={selected.length === 0} onClick={removeSelected}><Trash2 size={13} aria-hidden="true" />{isEnglish ? 'Delete' : '删除'}</button>
                </div>
              </div>
            </div>
          </fieldset>
        </>
      ) : (
        <>
          <HipVendorTable draft={draft} update={update} sectionTag="patch-management" isEnglish={isEnglish} />
          <HipExcludeVendor draft={draft} update={update} sectionTag="patch-management" isEnglish={isEnglish} />
        </>
      )}
    </HipCategoryShell>
  )
}

function HipEncryptedLocationsTable({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const path = ['disk-encryption', 'criteria', 'encrypted-locations']
  const entries = (nodeAt(draft, ...path)?.children ?? []).filter((child) => child.tag === 'entry')
  const updateArray = (mutate: (array: XmlElement) => void): void => update((entry) => mutate(ensureAt(entry, ...path)))
  const updateLocation = (index: number, mutate: (row: XmlElement) => void): void => updateArray((array) => {
    const row = array.children.filter((child) => child.tag === 'entry')[index]
    if (row) mutate(row)
  })
  const readState = (row: XmlElement): { mode: string; state: string } => {
    const union = nodeAt(row, 'encryption-state')
    const branch = union?.children.find((child) => child.tag === 'is' || child.tag === 'is-not')
    return { mode: branch?.tag ?? '', state: branch?.children[0]?.text?.trim() ?? (branch ? 'encrypted' : '') }
  }
  const writeState = (row: XmlElement, mode: string, state: string): void => {
    removeChildNode(row, 'encryption-state')
    if (!mode) return
    const union = emptyElement('encryption-state')
    const branch = emptyElement(mode)
    const stateNode = emptyElement(state || 'encrypted')
    stateNode.text = state || 'encrypted'
    branch.children.push(stateNode)
    union.children.push(branch)
    row.children.push(union)
  }
  const removeSelected = (): void => {
    updateArray((array) => {
      const entriesInArray = array.children.filter((child) => child.tag === 'entry')
      const remove = new Set(selected.map((index) => entriesInArray[index]).filter(Boolean))
      array.children = array.children.filter((child) => !remove.has(child))
    })
    setSelected([])
  }
  const stateLabels: Array<[string, string, string]> = [
    ['encrypted', 'Encrypted', '已加密'],
    ['unencrypted', 'Unencrypted', '未加密'],
    ['partial', 'Partial', '部分加密'],
    ['unknown', 'Unknown', '未知']
  ]
  return (
    <div className="cwui-hip-table-section">
      <div className="cwui-hip-table-wrap">
        <table className="cwui-hip-table">
          <thead><tr><th><input type="checkbox" aria-label={isEnglish ? 'Select all encrypted locations' : '选择所有加密位置'} checked={entries.length > 0 && selected.length === entries.length} onChange={(event) => setSelected(event.target.checked ? entries.map((_, index) => index) : [])} /></th><th>{isEnglish ? 'ENCRYPTED LOCATIONS' : '加密位置'}</th><th>{isEnglish ? 'STATE' : '状态'}</th></tr></thead>
          <tbody>
            {entries.length === 0 ? <tr><td colSpan={3} className="cwui-hip-table-empty" /></tr> : entries.map((row, index) => {
              const stateValue = readState(row)
              const selectedState = stateValue.mode ? `${stateValue.mode}:${stateValue.state || 'encrypted'}` : ''
              return (
                <tr key={index}>
                  <td><input type="checkbox" checked={selected.includes(index)} aria-label={isEnglish ? `Select encrypted location ${index + 1}` : `选择加密位置 ${index + 1}`} onChange={(event) => setSelected((current) => event.target.checked ? [...current, index] : current.filter((item) => item !== index))} /></td>
                  <td><input className="cwui-input" value={row.attributes.name ?? ''} spellCheck={false} aria-label={isEnglish ? `Encrypted location ${index + 1}` : `加密位置 ${index + 1}`} onChange={(event) => updateLocation(index, (target) => { target.attributes.name = event.target.value })} /></td>
                  <td>
                    <select className="cwui-select" value={selectedState} onChange={(event) => updateLocation(index, (target) => {
                      const [mode, state] = event.target.value.split(':')
                      writeState(target, mode ?? '', state ?? '')
                    })}>
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {stateLabels.map(([stateKey, enLabel, zhLabel]) => (
                        <option key={`is:${stateKey}`} value={`is:${stateKey}`}>{isEnglish ? `Is ${enLabel}` : `是${zhLabel}`}</option>
                      ))}
                      {stateLabels.map(([stateKey, enLabel, zhLabel]) => (
                        <option key={`is-not:${stateKey}`} value={`is-not:${stateKey}`}>{isEnglish ? `Is Not ${enLabel}` : `不是${zhLabel}`}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="cwui-hip-table-actions">
          <button type="button" className="cwui-btn cwui-hip-add" onClick={() => { updateArray((array) => { array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'location') })) }); setSelected([]) }}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add' : '添加'}</button>
          <button type="button" className="cwui-btn" disabled={selected.length === 0} onClick={removeSelected}><Trash2 size={13} aria-hidden="true" />{isEnglish ? 'Delete' : '删除'}</button>
        </div>
      </div>
    </div>
  )
}

function HipDiskEncryptionForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [sub, setSub] = useState<'criteria' | 'vendor'>('criteria')
  return (
    <HipCategoryShell title={isEnglish ? 'Disk Encryption' : '磁盘加密'} enabled={Boolean(nodeAt(draft, 'disk-encryption'))} onToggle={(checked) => update((entry) => { if (checked) ensureAt(entry, 'disk-encryption', 'criteria'); else removeChildNode(entry, 'disk-encryption') })}>
      <HipSubTabs
        active={sub}
        onChange={(key) => setSub(key as 'criteria' | 'vendor')}
        tabs={[
          { key: 'criteria', label: isEnglish ? 'Criteria' : '条件' },
          { key: 'vendor', label: isEnglish ? 'Vendor' : '厂商' }
        ]}
      />
      {sub === 'criteria' ? (
        <>
          <HipCriteriaFlags draft={draft} update={update} sectionTag="disk-encryption" isEnglish={isEnglish} />
          <HipEncryptedLocationsTable draft={draft} update={update} isEnglish={isEnglish} />
        </>
      ) : (
        <>
          <HipVendorTable draft={draft} update={update} sectionTag="disk-encryption" isEnglish={isEnglish} />
          <HipExcludeVendor draft={draft} update={update} sectionTag="disk-encryption" isEnglish={isEnglish} />
        </>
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
  ['subject-alternative-name-email', 'Subject Alternative Name Email', '主题备用名称邮箱'],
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
        const response = await window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/certificate-profile' })
        if (cancelled || !response.ok) return
        const node = parseConfigResponse(response.data.raw, [{ key: 'shared' }, { key: 'certificate-profile' }])
        setCertificateProfiles((node?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((child) => child.attributes.name ?? '')
          .sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      } catch {
        // Certificate profiles are optional; unreadable list should not block HIP editing.
      }
    })()
    return () => { cancelled = true }
  }, [])
  const criteria = nodeAt(draft, 'certificate', 'criteria')
  const certificateProfile = nodeTextAt(criteria, 'certificate-profile')
  const profileOptions = certificateProfile && !certificateProfiles.includes(certificateProfile)
    ? [certificateProfile, ...certificateProfiles]
    : certificateProfiles
  const path = ['certificate', 'criteria', 'certificate-attributes']
  const attributes = (nodeAt(draft, ...path)?.children ?? []).filter((child) => child.tag === 'entry')
  const updateArray = (mutate: (array: XmlElement) => void): void => update((entry) => mutate(ensureAt(entry, ...path)))
  const updateAttribute = (index: number, mutate: (row: XmlElement) => void): void => updateArray((array) => {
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
    <HipCategoryShell title={isEnglish ? 'Validate Certificate' : '验证证书'} enabled={Boolean(nodeAt(draft, 'certificate'))} onToggle={(checked) => update((entry) => { if (checked) ensureAt(entry, 'certificate', 'criteria'); else removeChildNode(entry, 'certificate') })}>
      <CwFormRow label={isEnglish ? 'Certificate Profile' : '证书配置文件'}>
        <select className="cwui-select" value={certificateProfile} onChange={(event) => update((entry) => writeEnumNode(ensureAt(entry, 'certificate', 'criteria'), 'certificate-profile', event.target.value))}>
          <option value="">{isEnglish ? 'None' : '无'}</option>
          {profileOptions.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </CwFormRow>
      <fieldset className="cwui-fieldset cwui-hip-certificate-attributes">
        <legend>{isEnglish ? 'Certificate Attributes' : '证书属性'}</legend>
        <div className="cwui-hip-table-wrap">
          <table className="cwui-hip-table">
            <thead><tr><th><input type="checkbox" aria-label={isEnglish ? 'Select all certificate attributes' : '选择所有证书属性'} checked={attributes.length > 0 && selected.length === attributes.length} onChange={(event) => setSelected(event.target.checked ? attributes.map((_, index) => index) : [])} /></th><th>{isEnglish ? 'CERTIFICATE FIELD' : '证书字段'}</th><th>{isEnglish ? 'VALUE' : '值'}</th></tr></thead>
            <tbody>
              {attributes.length === 0 ? <tr><td colSpan={3} className="cwui-hip-table-empty" /></tr> : attributes.map((row, index) => (
                <tr key={index}>
                  <td><input type="checkbox" checked={selected.includes(index)} aria-label={isEnglish ? `Select certificate attribute ${index + 1}` : `选择证书属性 ${index + 1}`} onChange={(event) => setSelected((current) => event.target.checked ? [...current, index] : current.filter((item) => item !== index))} /></td>
                  <td>
                    <select className="cwui-select" value={row.attributes.name ?? ''} onChange={(event) => updateAttribute(index, (target) => { target.attributes.name = event.target.value })}>
                      {CERTIFICATE_ATTRIBUTE_LABELS.map(([key, en, zh]) => <option key={key} value={key}>{isEnglish ? en : zh}</option>)}
                    </select>
                  </td>
                  <td><input className="cwui-input" value={nodeTextAt(row, 'value')} spellCheck={false} onChange={(event) => updateAttribute(index, (target) => setChildText(target, 'value', event.target.value))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="cwui-hip-table-actions">
            <button type="button" className="cwui-btn cwui-hip-add" onClick={() => { updateArray((array) => { array.children.push(emptyElement('entry', { name: 'serial-no' })) }); setSelected([]) }}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add' : '添加'}</button>
            <button type="button" className="cwui-btn" disabled={selected.length === 0} onClick={removeSelected}><Trash2 size={13} aria-hidden="true" />{isEnglish ? 'Delete' : '删除'}</button>
          </div>
        </div>
      </fieldset>
    </HipCategoryShell>
  )
}

function HipProcessListTable({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const path = ['custom-checks', 'criteria', 'process-list']
  const rows = (nodeAt(draft, ...path)?.children ?? []).filter((child) => child.tag === 'entry')
  const updateArray = (mutate: (array: XmlElement) => void): void => update((entry) => mutate(ensureAt(entry, ...path)))
  const updateRow = (index: number, mutate: (row: XmlElement) => void): void => updateArray((array) => {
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
    <div className="cwui-hip-table-wrap">
      <table className="cwui-hip-table">
        <thead><tr><th><input type="checkbox" aria-label={isEnglish ? 'Select all processes' : '选择所有进程'} checked={rows.length > 0 && selected.length === rows.length} onChange={(event) => setSelected(event.target.checked ? rows.map((_, index) => index) : [])} /></th><th>{isEnglish ? 'PROCESS LIST' : '进程列表'}</th><th>{isEnglish ? 'RUNNING' : '正在运行'}</th></tr></thead>
        <tbody>
          {rows.length === 0 ? <tr><td colSpan={3} className="cwui-hip-table-empty" /></tr> : rows.map((row, index) => (
            <tr key={index}>
              <td><input type="checkbox" checked={selected.includes(index)} aria-label={isEnglish ? `Select process ${index + 1}` : `选择进程 ${index + 1}`} onChange={(event) => setSelected((current) => event.target.checked ? [...current, index] : current.filter((item) => item !== index))} /></td>
              <td><input className="cwui-input" value={row.attributes.name ?? ''} spellCheck={false} onChange={(event) => updateRow(index, (target) => { target.attributes.name = event.target.value })} /></td>
              <td><input type="checkbox" checked={readBoolNode(row, 'running', true)} aria-label={isEnglish ? `Running ${index + 1}` : `正在运行 ${index + 1}`} onChange={(event) => updateRow(index, (target) => writeBoolNode(target, 'running', event.target.checked))} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="cwui-hip-table-actions">
        <button type="button" className="cwui-btn cwui-hip-add" onClick={() => { updateArray((array) => { array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'process') })) }); setSelected([]) }}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add' : '添加'}</button>
        <button type="button" className="cwui-btn" disabled={selected.length === 0} onClick={removeSelected}><Trash2 size={13} aria-hidden="true" />{isEnglish ? 'Delete' : '删除'}</button>
      </div>
    </div>
  )
}

function HipRegistryKeyTable({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const path = ['custom-checks', 'criteria', 'registry-key']
  const keys = (nodeAt(draft, ...path)?.children ?? []).filter((child) => child.tag === 'entry')
  const updateArray = (mutate: (array: XmlElement) => void): void => update((entry) => mutate(ensureAt(entry, ...path)))
  const updateKey = (index: number, mutate: (row: XmlElement) => void): void => updateArray((array) => {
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
    <div className="cwui-hip-table-wrap">
      <table className="cwui-hip-table">
        <thead><tr><th><input type="checkbox" aria-label={isEnglish ? 'Select all registry keys' : '选择所有注册表键'} checked={keys.length > 0 && selected.length === keys.length} onChange={(event) => setSelected(event.target.checked ? keys.map((_, index) => index) : [])} /></th><th>{isEnglish ? 'REGISTRY KEY' : '注册表键'}</th><th>{isEnglish ? '(DEFAULT) VALUE DATA' : '（默认）值数据'}</th><th>{isEnglish ? 'NEGATE' : '取反'}</th></tr></thead>
        <tbody>
          {keys.length === 0 ? <tr><td colSpan={4} className="cwui-hip-table-empty" /></tr> : keys.map((row, index) => {
            const values = (nodeAt(row, 'registry-value')?.children ?? []).filter((child) => child.tag === 'entry')
            const updateValues = (mutate: (array: XmlElement) => void): void => updateKey(index, (target) => mutate(ensureAt(target, 'registry-value')))
            const updateValue = (valueIndex: number, mutate: (target: XmlElement) => void): void => updateValues((array) => {
              const value = array.children.filter((child) => child.tag === 'entry')[valueIndex]
              if (value) mutate(value)
            })
            return (
              <Fragment key={index}>
                <tr>
                  <td><input type="checkbox" checked={selected.includes(index)} aria-label={isEnglish ? `Select registry key ${index + 1}` : `选择注册表键 ${index + 1}`} onChange={(event) => setSelected((current) => event.target.checked ? [...current, index] : current.filter((item) => item !== index))} /></td>
                  <td><input className="cwui-input" value={row.attributes.name ?? ''} spellCheck={false} onChange={(event) => updateKey(index, (target) => { target.attributes.name = event.target.value })} /></td>
                  <td><input className="cwui-input" value={nodeTextAt(row, 'default-value-data')} spellCheck={false} onChange={(event) => updateKey(index, (target) => setChildText(target, 'default-value-data', event.target.value))} /></td>
                  <td><input type="checkbox" checked={readBoolNode(row, 'negate', false)} aria-label={isEnglish ? `Negate ${index + 1}` : `取反 ${index + 1}`} onChange={(event) => updateKey(index, (target) => writeBoolNode(target, 'negate', event.target.checked))} /></td>
                </tr>
                <tr className="cwui-hip-nested-row">
                  <td colSpan={4}>
                    <table className="cwui-hip-table cwui-hip-table-nested">
                      <thead><tr><th /> <th>{isEnglish ? 'REGISTRY VALUE' : '注册表值'}</th><th>{isEnglish ? 'VALUE DATA' : '值数据'}</th><th>{isEnglish ? 'NEGATE' : '取反'}</th><th /></tr></thead>
                      <tbody>
                        {values.length === 0 ? <tr><td colSpan={5} className="cwui-hip-table-empty" /></tr> : values.map((value, valueIndex) => (
                          <tr key={valueIndex}>
                            <td />
                            <td><input className="cwui-input" value={value.attributes.name ?? ''} spellCheck={false} onChange={(event) => updateValue(valueIndex, (target) => { target.attributes.name = event.target.value })} /></td>
                            <td><input className="cwui-input" value={nodeTextAt(value, 'value-data')} spellCheck={false} onChange={(event) => updateValue(valueIndex, (target) => setChildText(target, 'value-data', event.target.value))} /></td>
                            <td><input type="checkbox" checked={readBoolNode(value, 'negate', false)} aria-label={isEnglish ? `Negate value ${valueIndex + 1}` : `取反值 ${valueIndex + 1}`} onChange={(event) => updateValue(valueIndex, (target) => writeBoolNode(target, 'negate', event.target.checked))} /></td>
                            <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateValues((array) => { const target = array.children.filter((child) => child.tag === 'entry')[valueIndex]; if (target) array.children = array.children.filter((child) => child !== target) })}><Trash2 size={12} /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <button type="button" className="cwui-btn cwui-hip-add" onClick={() => updateValues((array) => { array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'value') })) })}><CirclePlus size={12} aria-hidden="true" />{isEnglish ? 'Add Value' : '添加值'}</button>
                  </td>
                </tr>
              </Fragment>
            )
          })}
        </tbody>
      </table>
      <div className="cwui-hip-table-actions">
        <button type="button" className="cwui-btn cwui-hip-add" onClick={() => { updateArray((array) => { array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'key') })) }); setSelected([]) }}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add' : '添加'}</button>
        <button type="button" className="cwui-btn" disabled={selected.length === 0} onClick={removeSelected}><Trash2 size={13} aria-hidden="true" />{isEnglish ? 'Delete' : '删除'}</button>
      </div>
    </div>
  )
}

function HipPlistTable({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const path = ['custom-checks', 'criteria', 'plist']
  const plists = (nodeAt(draft, ...path)?.children ?? []).filter((child) => child.tag === 'entry')
  const updateArray = (mutate: (array: XmlElement) => void): void => update((entry) => mutate(ensureAt(entry, ...path)))
  const removeSelected = (): void => {
    updateArray((array) => {
      const entries = array.children.filter((child) => child.tag === 'entry')
      const remove = new Set(selected.map((index) => entries[index]).filter(Boolean))
      array.children = array.children.filter((child) => !remove.has(child))
    })
    setSelected([])
  }
  return (
    <div className="cwui-hip-table-wrap">
      <table className="cwui-hip-table">
        <thead><tr><th><input type="checkbox" aria-label={isEnglish ? 'Select all plists' : '选择所有 Plist'} checked={plists.length > 0 && selected.length === plists.length} onChange={(event) => setSelected(event.target.checked ? plists.map((_, index) => index) : [])} /></th><th>{isEnglish ? 'PLIST' : 'Plist'}</th><th>{isEnglish ? 'NEGATE' : '取反'}</th><th>{isEnglish ? 'KEY' : '键'}</th></tr></thead>
        <tbody>
          {plists.length === 0 ? <tr><td colSpan={4} className="cwui-hip-table-empty" /></tr> : plists.map((row, index) => {
            const keys = (nodeAt(row, 'key')?.children ?? []).filter((child) => child.tag === 'entry')
            const updateKeys = (mutate: (array: XmlElement) => void): void => updateArray((array) => {
              const target = array.children.filter((child) => child.tag === 'entry')[index]
              if (target) mutate(ensureAt(target, 'key'))
            })
            const updateKey = (keyIndex: number, mutate: (keyRow: XmlElement) => void): void => updateKeys((array) => {
              const keyRow = array.children.filter((child) => child.tag === 'entry')[keyIndex]
              if (keyRow) mutate(keyRow)
            })
            return (
              <Fragment key={index}>
                <tr>
                  <td><input type="checkbox" checked={selected.includes(index)} aria-label={isEnglish ? `Select plist ${index + 1}` : `选择 Plist ${index + 1}`} onChange={(event) => setSelected((current) => event.target.checked ? [...current, index] : current.filter((item) => item !== index))} /></td>
                  <td><input className="cwui-input" value={row.attributes.name ?? ''} spellCheck={false} onChange={(event) => updateArray((array) => { const target = array.children.filter((child) => child.tag === 'entry')[index]; if (target) target.attributes.name = event.target.value })} /></td>
                  <td><input type="checkbox" checked={readBoolNode(row, 'negate', false)} aria-label={isEnglish ? `Plist negate ${index + 1}` : `Plist 取反 ${index + 1}`} onChange={(event) => updateArray((array) => { const target = array.children.filter((child) => child.tag === 'entry')[index]; if (target) writeBoolNode(target, 'negate', event.target.checked) })} /></td>
                  <td>{keys.length}</td>
                </tr>
                <tr className="cwui-hip-nested-row">
                  <td colSpan={4}>
                    <table className="cwui-hip-table cwui-hip-table-nested">
                      <thead><tr><th /> <th>{isEnglish ? 'KEY' : '键'}</th><th>{isEnglish ? 'VALUE' : '值'}</th><th>{isEnglish ? 'NEGATE' : '取反'}</th><th /></tr></thead>
                      <tbody>
                        {keys.length === 0 ? <tr><td colSpan={5} className="cwui-hip-table-empty" /></tr> : keys.map((keyRow, keyIndex) => (
                          <tr key={keyIndex}>
                            <td />
                            <td><input className="cwui-input" value={keyRow.attributes.name ?? ''} spellCheck={false} onChange={(event) => updateKey(keyIndex, (target) => { target.attributes.name = event.target.value })} /></td>
                            <td><input className="cwui-input" value={nodeTextAt(keyRow, 'value')} spellCheck={false} onChange={(event) => updateKey(keyIndex, (target) => setChildText(target, 'value', event.target.value))} /></td>
                            <td><input type="checkbox" checked={readBoolNode(keyRow, 'negate', false)} aria-label={isEnglish ? `Key negate ${keyIndex + 1}` : `键取反 ${keyIndex + 1}`} onChange={(event) => updateKey(keyIndex, (target) => writeBoolNode(target, 'negate', event.target.checked))} /></td>
                            <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateKeys((array) => { const target = array.children.filter((child) => child.tag === 'entry')[keyIndex]; if (target) array.children = array.children.filter((child) => child !== target) })}><Trash2 size={12} /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <button type="button" className="cwui-btn cwui-hip-add" onClick={() => updateKeys((array) => { array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'key') })) })}><CirclePlus size={12} aria-hidden="true" />{isEnglish ? 'Add Key' : '添加键'}</button>
                  </td>
                </tr>
              </Fragment>
            )
          })}
        </tbody>
      </table>
      <div className="cwui-hip-table-actions">
        <button type="button" className="cwui-btn cwui-hip-add" onClick={() => { updateArray((array) => { array.children.push(emptyElement('entry', { name: uniqueChildName(array, 'plist') })) }); setSelected([]) }}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add' : '添加'}</button>
        <button type="button" className="cwui-btn" disabled={selected.length === 0} onClick={removeSelected}><Trash2 size={13} aria-hidden="true" />{isEnglish ? 'Delete' : '删除'}</button>
      </div>
    </div>
  )
}

function HipCustomChecksForm({ draft, update, isEnglish }: HipFormProps): JSX.Element {
  const [sub, setSub] = useState<'process-list' | 'registry-key' | 'plist'>('process-list')
  return (
    <HipCategoryShell title={isEnglish ? 'Custom Checks' : '自定义检查'} enabled={Boolean(nodeAt(draft, 'custom-checks'))} onToggle={(checked) => update((entry) => { if (checked) ensureAt(entry, 'custom-checks', 'criteria'); else removeChildNode(entry, 'custom-checks') })}>
      <HipSubTabs
        active={sub}
        onChange={(key) => setSub(key as 'process-list' | 'registry-key' | 'plist')}
        tabs={[
          { key: 'process-list', label: isEnglish ? 'Process List' : '进程列表' },
          { key: 'registry-key', label: isEnglish ? 'Registry Key' : '注册表键' },
          { key: 'plist', label: isEnglish ? 'Plist' : 'Plist' }
        ]}
      />
      {sub === 'process-list' ? <HipProcessListTable draft={draft} update={update} isEnglish={isEnglish} /> : null}
      {sub === 'registry-key' ? <HipRegistryKeyTable draft={draft} update={update} isEnglish={isEnglish} /> : null}
      {sub === 'plist' ? <HipPlistTable draft={draft} update={update} isEnglish={isEnglish} /> : null}
    </HipCategoryShell>
  )
}

function HipObjectDialog({ mode, row, rows, isEnglish, baseXPath, onClose, onSaved }: ObjectMiscDetailEditorContext): JSX.Element {
  const { notify } = useApp()
  const original = useMemo(() => row?.entry ?? emptyElement('entry', { name: '' }), [row])
  const initialHostInfo = Boolean(entryChild(original, 'host-info'))
  const [draft, setDraft] = useState<XmlElement>(() => cloneElement(original))
  const [tab, setTab] = useState<HipTabKey>('general')
  const [name, setName] = useState(row?.name ?? '')
  const [description, setDescription] = useState(entryText(original, 'description'))
  const [hostInfo, setHostInfo] = useState(initialHostInfo)
  const [managed, setManaged] = useState(entryText(original, 'host-info', 'criteria', 'managed'))
  const [domain, setDomain] = useState<ChoiceValue>(() => readChoice(original, 'domain'))
  const [clientVersion, setClientVersion] = useState<ChoiceValue>(() => readChoice(original, 'client-version'))
  const [hostName, setHostName] = useState<ChoiceValue>(() => readChoice(original, 'host-name'))
  const [hostId, setHostId] = useState<ChoiceValue>(() => readChoice(original, 'host-id'))
  const [serialNumber, setSerialNumber] = useState<ChoiceValue>(() => readChoice(original, 'serial-number'))
  const [os, setOs] = useState(() => readOs(original))
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')

  const updateDraft = (mutate: (entry: XmlElement) => void): void => {
    setDraft((current) => {
      const next = cloneElement(current)
      mutate(next)
      return next
    })
    setDirty(true)
  }

  const save = async (): Promise<void> => {
    if (saving) return
    const cleanName = name.trim()
    setError('')
    if (!cleanName) {
      setError(isEnglish ? 'Name is required.' : '请输入名称。')
      return
    }
    if (mode === 'add' && rows.some((item) => item.name === cleanName)) {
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
        const hostInfoNode = ensureChildNode(updated, 'host-info')
        const criteria = ensureChildNode(hostInfoNode, 'criteria')
        setChildText(criteria, 'managed', managed)
        writeChoice(criteria, 'domain', domain)
        writeChoice(criteria, 'client-version', clientVersion)
        writeChoice(criteria, 'host-name', hostName)
        writeChoice(criteria, 'host-id', hostId)
        writeChoice(criteria, 'serial-number', serialNumber)
        writeOs(criteria, os)
      }
      if (mode === 'add') {
        await unwrap(window.pa.executeRawApi({ action: 'set', xpath: baseXPath, element: serializeElement(updated) }))
      } else {
        await unwrap(window.pa.executeRawApi({
          action: 'edit',
          xpath: `${baseXPath}/entry[@name='${cleanName.replace(/'/g, '&apos;')}']`,
          element: serializeElement(updated)
        }))
      }
      notify(isEnglish ? 'HIP object saved.' : 'HIP 对象已保存。', 'success')
      setDirty(false)
      onSaved()
    } catch (saveError) {
      setError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const choiceRow = (label: string, value: ChoiceValue, setValue: (value: ChoiceValue) => void, idPrefix: string): JSX.Element => (
    <div className="cwui-hip-criterion-row">
      <span className="cwui-hip-criterion-label">{label}</span>
      <select
        className="cwui-select cwui-hip-criterion-mode"
        value={value.mode}
        disabled={!hostInfo}
        onChange={(event) => { setValue({ mode: event.target.value as ChoiceMode, value: value.value }); setDirty(true) }}
      >
        <option value="">{isEnglish ? 'None' : '无'}</option>
        <option value="contains">{isEnglish ? 'Contains' : '包含'}</option>
        <option value="is">{isEnglish ? 'Is' : '等于'}</option>
        <option value="is-not">{isEnglish ? 'Is Not' : '不等于'}</option>
      </select>
      {value.mode ? (
        <input
          id={`cw-hip-${idPrefix}-value`}
          className="cwui-input cwui-hip-criterion-value"
          value={value.value}
          maxLength={255}
          spellCheck={false}
          disabled={!hostInfo}
          onChange={(event) => { setValue({ mode: value.mode, value: event.target.value }); setDirty(true) }}
        />
      ) : null}
    </div>
  )

  const formProps = { draft, update: updateDraft, isEnglish }

  return (
    <CwDialog
      title={isEnglish ? 'HIP Object' : 'HIP 对象'}
      isEnglish={isEnglish}
      width={860}
      onCancel={onClose}
      onConfirm={() => undefined}
      className="cwui-hip-dialog"
      footer={(
        <>
          <button type="button" className="cwui-btn cwui-btn-primary" disabled={saving || !dirty} onClick={() => void save()}>{isEnglish ? 'OK' : '确定'}</button>
          <button type="button" className="cwui-btn" onClick={onClose}>{isEnglish ? 'Cancel' : '取消'}</button>
        </>
      )}
    >
      <div className="cwui-vtabs cwui-hip-tabs">
        <div className="cwui-vtab-list" role="tablist" aria-label={isEnglish ? 'HIP object sections' : 'HIP 对象分区'}>
          {HIP_TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className={`cwui-vtab ${tab === item.key ? 'is-active' : ''}`}
              onClick={() => setTab(item.key)}
            >
              {isEnglish ? item.en : item.zh}
            </button>
          ))}
        </div>
        <div className="cwui-vtab-content">
          {tab === 'general' ? (
            <div className="cwui-hip-general">
              <fieldset className="cwui-fieldset">
                <legend>{isEnglish ? 'Configuration' : '配置'}</legend>
                <CwFormRow label={isEnglish ? 'Name' : '名称'}>
                  <input id="cw-hip-name" className={`cwui-input ${!name.trim() ? 'is-invalid' : ''}`} value={name} disabled={mode === 'edit'} maxLength={31} spellCheck={false} onChange={(event) => { setName(event.target.value); setDirty(true) }} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Description' : '描述'}>
                  <input id="cw-hip-description" className="cwui-input" value={description} maxLength={255} spellCheck={false} onChange={(event) => { setDescription(event.target.value); setDirty(true) }} />
                </CwFormRow>
              </fieldset>
              <fieldset className="cwui-fieldset">
                <legend>
                  <label className="cwui-check cwui-hip-host-toggle">
                    <input type="checkbox" checked={hostInfo} onChange={(event) => { setHostInfo(event.target.checked); setDirty(true) }} />
                    <span>{isEnglish ? 'Host Info' : '主机信息'}</span>
                  </label>
                </legend>
                <fieldset className="cwui-hip-category-fields" disabled={!hostInfo}>
                  <div className="cwui-hip-criteria">
                    <div className="cwui-hip-criterion-row">
                      <span className="cwui-hip-criterion-label">{isEnglish ? 'Managed' : '受管设备'}</span>
                      <select className="cwui-select cwui-hip-criterion-mode" value={managed} onChange={(event) => { setManaged(event.target.value); setDirty(true) }}>
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        <option value="yes">{isEnglish ? 'Yes' : '是'}</option>
                        <option value="no">{isEnglish ? 'No' : '否'}</option>
                      </select>
                    </div>
                    {choiceRow(isEnglish ? 'Domain' : '域', domain, setDomain, 'domain')}
                    <div className="cwui-hip-criterion-row">
                      <span className="cwui-hip-criterion-label">OS</span>
                      <select
                        className="cwui-select cwui-hip-criterion-mode"
                        value={os.vendor}
                        onChange={(event) => { setOs({ vendor: event.target.value, value: event.target.value ? (os.value || 'All') : '' }); setDirty(true) }}
                      >
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {['Microsoft', 'Apple', 'Google', 'Linux', 'Other'].map((vendor) => <option key={vendor} value={vendor}>{vendor}</option>)}
                      </select>
                      {os.vendor ? (
                        <input
                          id="cw-hip-os-value"
                          className="cwui-input cwui-hip-criterion-value"
                          value={os.value}
                          maxLength={255}
                          spellCheck={false}
                          placeholder="All"
                          onChange={(event) => { setOs({ ...os, value: event.target.value }); setDirty(true) }}
                        />
                      ) : null}
                    </div>
                    {choiceRow(isEnglish ? 'Client Version' : '客户端版本', clientVersion, setClientVersion, 'client-version')}
                    {choiceRow(isEnglish ? 'Host Name' : '主机名', hostName, setHostName, 'host-name')}
                    {choiceRow('Host ID', hostId, setHostId, 'host-id')}
                    {choiceRow(isEnglish ? 'Serial Number' : '序列号', serialNumber, setSerialNumber, 'serial-number')}
                  </div>
                </fieldset>
              </fieldset>
              <HipNetworkInfoSection {...formProps} />
              {error ? <div className="cwui-form-error">{error}</div> : null}
            </div>
          ) : tab === 'mobile-device' ? (
            <HipMobileDeviceForm {...formProps} />
          ) : tab === 'patch-management' ? (
            <HipPatchForm {...formProps} />
          ) : tab === 'firewall' ? (
            <HipFirewallForm {...formProps} />
          ) : tab === 'anti-malware' ? (
            <HipAntiMalwareForm {...formProps} />
          ) : tab === 'disk-backup' ? (
            <HipDiskBackupForm {...formProps} />
          ) : tab === 'disk-encryption' ? (
            <HipDiskEncryptionForm {...formProps} />
          ) : tab === 'data-loss-prevention' ? (
            <HipDlpForm {...formProps} />
          ) : tab === 'certificate' ? (
            <HipCertificateForm {...formProps} />
          ) : (
            <HipCustomChecksForm {...formProps} />
          )}
          {tab !== 'general' && error ? <div className="cwui-form-error">{error}</div> : null}
        </div>
      </div>
    </CwDialog>
  )
}

export function ClassicHipObjectsPage(): JSX.Element {
  const { session } = useApp()
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: OBJECT_MISC_DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'profiles' },
    { key: 'hip-objects' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${OBJECT_MISC_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/hip-objects`
  const groups = useMemo<ObjectMiscColumnGroup[]>(() => [{ columns: COLUMNS }], [])
  const predefined = useMemo(() => [{ xpath: '/config/predefined/profiles/hip-objects', steps: [{ key: 'hip-objects' }] }], [])
  return (
    <ObjectMiscDetailPage
      pageId="objects/global-protect/hip-objects"
      title="HIP Object"
      titleZh="HIP 对象"
      baseXPath={baseXPath}
      steps={steps}
      predefined={predefined}
      groups={groups}
      actions={['add', 'delete', 'clone', 'export']}
      exportName="hip-objects"
      renderEditor={(context) => <HipObjectDialog {...context} />}
    />
  )
}
