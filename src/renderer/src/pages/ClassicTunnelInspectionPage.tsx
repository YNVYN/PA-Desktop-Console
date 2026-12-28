import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleMinus,
  CirclePlus,
  CircleSlash,
  Copy,
  FileDown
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
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar,
  CwTagInput,
  CwTagSelect
} from './classic/CwKit'
import './classic/cwui.css'
import './ClassicPolicyDetail2.css'

const DEVICE_NAME = 'localhost.localdomain'
const TUNNEL_PROTOCOLS = ['gre', 'gtp', 'ipsec', 'vxlan'] as const
const PROTOCOL_LABELS: Record<string, string> = { gre: 'GRE', gtp: 'GTP-U', ipsec: 'Non-encrypted IPSec', vxlan: 'VXLAN' }
type TabKey = 'general' | 'source' | 'destination' | 'inspection' | 'tunnelid'
type Vni = { name: string; id: string }
type TunnelRow = {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  from: string[]
  source: string[]
  sourceUser: string[]
  to: string[]
  destination: string[]
  protocols: string[]
  tunnelIds: Vni[]
  maxLevel: string
  dropOverMax: boolean
  dropUnknown: boolean
  dropStrict: boolean
  returnVxlan: boolean
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}
type TunnelEditor = {
  isNew: boolean
  originalName: string
  name: string
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  from: string[]
  source: string[]
  sourceUser: string[]
  to: string[]
  destination: string[]
  protocols: string[]
  tunnelIds: Vni[]
  maxLevel: string
  dropOverMax: boolean
  dropUnknown: boolean
  dropStrict: boolean
  returnVxlan: boolean
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  entry: XmlElement | null
}
type OptionKey = 'zone' | 'address' | 'application' | 'tag'
type Options = Record<OptionKey, string[]>
const EMPTY_OPTIONS: Options = { zone: ['any'], address: ['any'], application: [], tag: [] }
const EMPTY_EDITOR: TunnelEditor = {
  isNew: true, originalName: '', name: '', tags: [], description: '', groupTag: '', auditComment: '', from: ['any'], source: ['any'], sourceUser: ['any'], to: ['any'], destination: ['any'], protocols: [], tunnelIds: [], maxLevel: '1', dropOverMax: false, dropUnknown: false, dropStrict: false, returnVxlan: false, disabled: false, negateSource: false, negateDestination: false, entry: null
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readMembers(entry: XmlElement, tag: string, fallback: string[]): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}
function readTunnel(entry: XmlElement, index: number): TunnelRow {
  const inspect = childOf(entry, 'inspect-options')
  return {
    entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    auditComment: entry.attributes['audit-comment'] ?? '',
    from: readMembers(entry, 'from', ['any']),
    source: readMembers(entry, 'source', ['any']),
    sourceUser: readMembers(entry, 'source-user', ['any']),
    to: readMembers(entry, 'to', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    protocols: readMembers(entry, 'application', []),
    tunnelIds: (childOf(childOf(entry, 'tunnel-id'), 'vni')?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name).map((child) => ({ name: child.attributes.name ?? '', id: readText(child, 'id') })),
    maxLevel: readText(inspect, 'max-level-inspection', '1'),
    dropOverMax: readText(inspect, 'drop-over-max') === 'yes',
    dropUnknown: readText(inspect, 'drop-unknown-protocol') === 'yes',
    dropStrict: readText(inspect, 'drop-strict-checking') === 'yes',
    returnVxlan: readText(inspect, 'return-vxlan-to-source') === 'yes',
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}
function toEditor(row: TunnelRow): TunnelEditor {
  return { ...row, isNew: false, originalName: row.name, tags: [...row.tags], from: [...row.from], source: [...row.source], sourceUser: [...row.sourceUser], to: [...row.to], destination: [...row.destination], protocols: [...row.protocols], tunnelIds: row.tunnelIds.map((item) => ({ ...item })), entry: cloneElement(row.entry) }
}
function setMembers(entry: XmlElement, tag: string, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (values.length === 0) return
  const node = emptyElement(tag)
  for (const value of values) { const member = emptyElement('member'); member.text = value; node.children.push(member) }
  entry.children.push(node)
}
function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  entry.children.push(node)
}
function setBool(entry: XmlElement, tag: string, value: boolean): void { setLeaf(entry, tag, value ? 'yes' : '') }
function applyTunnel(editor: TunnelEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setMembers(entry, 'from', editor.from.length > 0 ? editor.from : ['any'])
  setMembers(entry, 'to', editor.to.length > 0 ? editor.to : ['any'])
  setMembers(entry, 'source', editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'destination', editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'source-user', editor.sourceUser.length > 0 ? editor.sourceUser : ['any'])
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  if (editor.auditComment.trim()) entry.attributes['audit-comment'] = editor.auditComment.trim()
  else delete entry.attributes['audit-comment']
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  setMembers(entry, 'application', editor.protocols)
  entry.children = entry.children.filter((child) => !['tunnel-id', 'inspect-options'].includes(child.tag))
  if (editor.tunnelIds.length > 0) {
    const tunnelId = emptyElement('tunnel-id')
    const vni = emptyElement('vni')
    for (const item of editor.tunnelIds) { const vniEntry = emptyElement('entry', { name: item.name }); setLeaf(vniEntry, 'id', item.id); vni.children.push(vniEntry) }
    tunnelId.children.push(vni)
    entry.children.push(tunnelId)
  }
  const inspect = emptyElement('inspect-options')
  setLeaf(inspect, 'max-level-inspection', editor.maxLevel)
  setBool(inspect, 'drop-over-max', editor.dropOverMax)
  setBool(inspect, 'drop-unknown-protocol', editor.dropUnknown)
  setBool(inspect, 'drop-strict-checking', editor.dropStrict)
  setBool(inspect, 'return-vxlan-to-source', editor.returnVxlan)
  entry.children.push(inspect)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,63}$/.test(value) }
function validVniId(value: string): boolean { return /^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(value.trim()) && value.split(',').every((part) => { const [start, end] = part.trim().split('-').map(Number); return start >= 0 && start <= 16777215 && (end === undefined || (end >= 0 && end <= 16777215 && start <= end)) }) }
function inspectionSummary(row: Pick<TunnelRow, 'maxLevel' | 'dropOverMax' | 'dropUnknown' | 'dropStrict' | 'returnVxlan'>): string {
  const parts = [`level ${row.maxLevel}`]
  if (row.dropOverMax) parts.push('drop-over-max')
  if (row.dropUnknown) parts.push('drop-unknown')
  if (row.dropStrict) parts.push('drop-strict')
  if (row.returnVxlan) parts.push('return-vxlan')
  return parts.join(', ')
}

function TunnelAuditArchiveLink({ isEnglish, ruleName, auditComment }: { isEnglish: boolean; ruleName: string; auditComment: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const title = isEnglish ? `Audit Comment Archive for ${ruleName.trim() || 'New Rule'}` : `${ruleName.trim() || '新规则'}的审核备注存档`
  return (
    <>
      <button type="button" className="cwui-link" id="cw-ti-audit-comment-archive" onClick={() => setOpen(true)}>
        {isEnglish ? 'Audit Comment Archive' : '审核备注存档'}
      </button>
      {open ? (
        <CwDialog title={title} width={620} isEnglish={isEnglish} onCancel={() => setOpen(false)} onConfirm={() => setOpen(false)} footer={<button type="button" className="cwui-btn" onClick={() => setOpen(false)}>{isEnglish ? 'Close' : '关闭'}</button>}>
          <div className="cwui-form">
            <div className="cwui-form-note">
              {isEnglish ? 'The audit comment archive is built from the device audit log. Historical archive entries are not loaded by this client; use the original Web UI to view the complete archive.' : '审核备注存档来自设备审核日志；当前客户端暂未加载历史归档，请在原版 Web UI 中查看完整存档。'}
            </div>
            <CwFormRow label={isEnglish ? 'Current Audit Comment' : '当前审核备注'}><div>{auditComment.trim() || '—'}</div></CwFormRow>
          </div>
        </CwDialog>
      ) : null}
    </>
  )
}

export function ClassicTunnelInspectionPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<TunnelRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<TunnelEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/tunnel-inspect/rules`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'rulebase' }, { key: 'tunnel-inspect' }, { key: 'rules' }],
    [vsysName]
  )
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const optionSpecs: Array<{ key: OptionKey; path: string; steps: PathStep[] }> = [
          { key: 'zone', path: `${base}/zone`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'zone' }] },
          { key: 'address', path: `${base}/address`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'address' }] },
          { key: 'application', path: `${base}/application`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'application' }] },
          { key: 'tag', path: `${base}/tag`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'tag' }] }
        ]
        const [result, ...optionResults] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
          ...optionSpecs.map((spec) => unwrap(window.pa.executeRawApi({ action: 'get', xpath: spec.path })).catch(emptyIfMissing))
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry, index) => readTunnel(entry, index + 1)))
        const nextOptions: Options = { zone: ['any'], address: ['any'], application: [], tag: [] }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
          if (spec.key === 'application') nextOptions.application = names
          else if (spec.key === 'tag') nextOptions.tag = names
          else if (spec.key === 'address') nextOptions.address = [...new Set([...nextOptions.address, ...names])]
          else nextOptions.zone = [...new Set([...nextOptions.zone, ...names])]
        })
        setOptions(nextOptions)
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [reloadKey, rulesBase, steps, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter((row) => [row.name, row.description, row.groupTag, row.auditComment, row.tags.join(' '), row.from.join(' '), row.source.join(' '), row.sourceUser.join(' '), row.to.join(' '), row.destination.join(' '), row.protocols.join(' '), row.tunnelIds.map((item) => `${item.name} ${item.id}`).join(' '), inspectionSummary(row)].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ ...EMPTY_EDITOR }); setDialogTab('general'); setFormError(''); setDirty(false) }
  const openEdit = (row: TunnelRow): void => { setEditor(toEditor(row)); setDialogTab('general'); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 63), entry: null })
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<TunnelEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const updateVni = (index: number, patch: Partial<Vni>): void => {
    if (!editor) return
    updateEditor({ tunnelIds: editor.tunnelIds.map((item, idx) => idx === index ? { ...item, ...patch } : item) })
  }
  const addVni = (): void => { if (!editor) return; updateEditor({ tunnelIds: [...editor.tunnelIds, { name: '', id: '' }] }) }
  const removeVni = (index: number): void => { if (!editor) return; updateEditor({ tunnelIds: editor.tunnelIds.filter((_, idx) => idx !== index) }) }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this tunnel inspection rule will be lost on close.' : '当前隧道检测策略的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a tunnel inspection rule name.' : '请输入隧道检测策略名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A tunnel inspection policy with this name already exists.' : '已存在同名隧道检测策略。'); return }
    if (editor.groupTag.trim().length > 127) { setFormError(isEnglish ? 'Group tag must be 127 characters or fewer.' : '组标签最多 127 个字符。'); return }
    if (editor.auditComment.length > 256) { setFormError(isEnglish ? 'Audit comment must be 256 characters or fewer.' : '审核备注最多 256 个字符。'); return }
    if (editor.from.length === 0 || editor.to.length === 0 || editor.source.length === 0 || editor.destination.length === 0) { setFormError(isEnglish ? 'Source/Destination Zone and Address need at least one value.' : '源/目的区域和地址至少需要一个值。'); return }
    if (editor.protocols.length === 0) { setFormError(isEnglish ? 'Add at least one tunnel protocol.' : '请至少添加一个隧道协议。'); return }
    const invalidProtocol = editor.protocols.find((value) => !TUNNEL_PROTOCOLS.includes(value as (typeof TUNNEL_PROTOCOLS)[number]))
    if (invalidProtocol) { setFormError(isEnglish ? `Unsupported tunnel protocol “${invalidProtocol}”. Use gre, gtp, ipsec or vxlan.` : `不支持的隧道协议“${invalidProtocol}”。请使用 gre、gtp、ipsec 或 vxlan。`); return }
    for (const [index, vni] of editor.tunnelIds.entries()) {
      if (!vni.name.trim()) { setFormError(isEnglish ? `VNI row ${index + 1}: name is required.` : `VNI 第 ${index + 1} 行：名称必填。`); return }
      if (!validVniId(vni.id)) { setFormError(isEnglish ? `VNI row ${index + 1}: id must be 0–16777215, a range or comma-separated list.` : `VNI 第 ${index + 1} 行：ID 必须为 0–16777215、范围或逗号分隔列表。`); return }
    }
    if (new Set(editor.tunnelIds.map((item) => item.name.trim())).size !== editor.tunnelIds.length) { setFormError(isEnglish ? 'VNI names must be unique.' : 'VNI 名称必须唯一。'); return }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyTunnel(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Tunnel inspection policy “${name}” created (not yet committed).` : `已创建隧道检测策略“${name}”（尚未提交）。`) : (isEnglish ? `Tunnel inspection policy “${name}” saved (not yet committed).` : `已保存隧道检测策略“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }
  const toggleSelected = async (disabled: boolean): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    try {
      for (const row of selectedRows) {
        const entry = cloneElement(row.entry)
        setBool(entry, 'disabled', disabled)
        await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      }
      notify(isEnglish ? `${selectedRows.length} tunnel inspection polic${selectedRows.length === 1 ? 'y' : 'ies'} ${disabled ? 'disabled' : 'enabled'} (not yet committed).` : `已${disabled ? '停用' : '启用'} ${selectedRows.length} 条隧道检测策略（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const moveSelected = async (direction: 'up' | 'down'): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const row = selectedRows[0]
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    const target = entries[direction === 'up' ? currentIndex - 1 : currentIndex + 1]
    if (currentIndex < 0 || !target) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'move', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`, where: direction === 'up' ? 'before' : 'after', dst: target.name }))
      notify(isEnglish ? `Moved tunnel inspection policy “${row.name}” ${direction}.` : `已将隧道检测策略“${row.name}”${direction === 'up' ? '上移' : '下移'}。`, 'success')
      setSelectedKeys([]); reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Tunnel Inspection Policy' : '删除隧道检测策略',
      message: selectedRows.length === 1 ? (isEnglish ? `Delete tunnel inspection policy “${selectedRows[0].name}”?` : `确定删除隧道检测策略“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected tunnel inspection policies?` : `确定删除选中的 ${selectedRows.length} 条隧道检测策略吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.'] : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${selectedRows.length} tunnel inspection polic${selectedRows.length === 1 ? 'y' : 'ies'} deleted (not yet committed).` : `已删除 ${selectedRows.length} 条隧道检测策略（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Tags', 'Source Zone', 'Source Address', 'Source User', 'Destination Zone', 'Destination Address', 'Protocols', 'Tunnel IDs', 'Inspection Options', 'Security Options', 'Monitor Options']
    const lines = rows.map((row) => [row.name, row.tags.join('; '), row.from.join('; '), row.source.join('; '), row.sourceUser.join('; '), row.to.join('; '), row.destination.join('; '), row.protocols.join('; '), row.tunnelIds.map((item) => `${item.name}:${item.id}`).join('; '), inspectionSummary(row), '', ''].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'tunnel-inspection-policies.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'index', label: '#', width: 40, render: (row: TunnelRow) => String(row.index) },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 140, render: (row: TunnelRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 100, render: (row: TunnelRow) => row.tags.join(', ') || '—' },
    { key: 'sourceZone', label: isEnglish ? 'ZONE' : '区域', width: 100, render: (row: TunnelRow) => row.from.join(', ') },
    { key: 'sourceAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: TunnelRow) => row.source.join(', ') },
    { key: 'sourceUser', label: isEnglish ? 'USER' : '用户', width: 100, render: (row: TunnelRow) => row.sourceUser.join(', ') },
    { key: 'destinationZone', label: isEnglish ? 'ZONE' : '区域', width: 100, render: (row: TunnelRow) => row.to.join(', ') },
    { key: 'destinationAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: TunnelRow) => row.destination.join(', ') },
    { key: 'protocols', label: isEnglish ? 'PROTOCOLS' : '协议', width: 140, render: (row: TunnelRow) => row.protocols.map((value) => PROTOCOL_LABELS[value] ?? value).join(', ') || '—' },
    { key: 'tunnelId', label: isEnglish ? 'TUNNEL ID' : '隧道 ID', width: 180, render: (row: TunnelRow) => row.tunnelIds.map((item) => `${item.name}:${item.id}`).join(', ') || '—' },
    { key: 'inspectOptions', label: isEnglish ? 'INSPECTION OPTIONS' : '检查选项', width: 220, render: (row: TunnelRow) => inspectionSummary(row) },
    { key: 'securityOptions', label: isEnglish ? 'SECURITY OPTIONS' : '安全选项', width: 150, render: () => '—' },
    { key: 'monitorOptions', label: isEnglish ? 'MONITOR OPTIONS' : '监控选项', width: 150, render: () => '—' }
  ]
  const groups = [
    { columns: columns.slice(0, 3) },
    { label: isEnglish ? 'Source' : '源', columns: columns.slice(3, 6) },
    { label: isEnglish ? 'Destination' : '目的', columns: columns.slice(6, 8) },
    { columns: columns.slice(8) }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'enable', label: isEnglish ? 'Enable' : '启用', icon: <CircleCheck size={14} />, onClick: () => void toggleSelected(false), disabled: offline || !hasSelection },
    { key: 'disable', label: isEnglish ? 'Disable' : '停用', icon: <CircleSlash size={14} />, onClick: () => void toggleSelected(true), disabled: offline || !hasSelection },
    { key: 'up', label: isEnglish ? 'Move Up' : '上移', icon: <ArrowUp size={14} />, onClick: () => void moveSelected('up'), disabled: offline || selectedRows.length !== 1 },
    { key: 'down', label: isEnglish ? 'Move Down' : '下移', icon: <ArrowDown size={14} />, onClick: () => void moveSelected('down'), disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'source', label: isEnglish ? 'Source' : '源' },
    { key: 'destination', label: isEnglish ? 'Destination' : '目的' },
    { key: 'inspection', label: isEnglish ? 'Inspection' : '检查' },
    { key: 'tunnelid', label: 'Tunnel ID' }
  ]

  return (
    <div className="cwui-page cwui-tunnelinspect-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：隧道检测编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load tunnel inspection policies: ' : '隧道检测策略读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Tunnel Inspection Policy Rule' : '隧道检测策略规则'} isEnglish={isEnglish} className="cwui-policy-detail" onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={700}>
          <div className="cwui-dialog-tabs" role="tablist">
            {tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-ti-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '说明'}><textarea id="cw-ti-description" className="cwui-input cwui-textarea cwui-policy-description" value={editor.description} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}><CwTagSelect value={editor.tags} onChange={(tags) => updateEditor({ tags })} options={options.tag} isEnglish={isEnglish} inputId="cw-ti-tags-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Group Rules By Tag' : '按标记对规则分组'}>
                <select id="cw-ti-group-tag" className="cwui-select" value={editor.groupTag} onChange={(event) => updateEditor({ groupTag: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])].map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Audit Comment' : '审核备注'}><textarea id="cw-ti-audit-comment" className="cwui-input cwui-textarea cwui-policy-audit-comment" value={editor.auditComment} maxLength={256} spellCheck={false} onChange={(event) => updateEditor({ auditComment: event.target.value })} /></CwFormRow>
              <CwFormRow label=""><TunnelAuditArchiveLink isEnglish={isEnglish} ruleName={editor.name} auditComment={editor.auditComment} /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'source' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Source Zone' : '源区域'}><CwTagInput value={editor.from} onChange={(from) => updateEditor({ from })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-ti-source-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}><CwTagInput value={editor.source} onChange={(source) => updateEditor({ source })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-ti-source-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-ti-negate-source" type="checkbox" checked={editor.negateSource} onChange={(event) => updateEditor({ negateSource: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source User' : '源用户'}><CwTagInput value={editor.sourceUser} onChange={(sourceUser) => updateEditor({ sourceUser })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-ti-source-user-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'destination' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Destination Zone' : '目的区域'}><CwTagInput value={editor.to} onChange={(to) => updateEditor({ to })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-ti-destination-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Address' : '目的地址'}><CwTagInput value={editor.destination} onChange={(destination) => updateEditor({ destination })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-ti-destination-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-ti-negate-destination" type="checkbox" checked={editor.negateDestination} onChange={(event) => updateEditor({ negateDestination: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'inspection' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Protocols' : '协议'}><CwTagInput value={editor.protocols} onChange={(protocols) => updateEditor({ protocols })} suggestions={[...TUNNEL_PROTOCOLS]} isEnglish={isEnglish} inputId="cw-ti-protocols-input" /></CwFormRow>
              <div className="cwui-form-note">{isEnglish ? 'Allowed protocols: gre (GRE), gtp (GTP-U), ipsec (Non-encrypted IPSec), vxlan (VXLAN).' : '允许的协议：gre（GRE）、gtp（GTP-U）、ipsec（Non-encrypted IPSec）、vxlan（VXLAN）。'}</div>
              <CwFormRow label={isEnglish ? 'Maximum Tunnel Inspection Levels' : '最大隧道检查层级'}>
                <select id="cw-ti-max-level" className="cwui-select" value={editor.maxLevel} onChange={(event) => updateEditor({ maxLevel: event.target.value })}>
                  <option value="1">{isEnglish ? 'One Level' : '一级'}</option>
                  <option value="2">{isEnglish ? 'Two Levels (Tunnel In Tunnel)' : '两级（隧道中的隧道）'}</option>
                </select>
              </CwFormRow>
              <CwFormRow label=""><div className="cwui-check-column">
                <label className="cwui-check"><input id="cw-ti-drop-over-max" type="checkbox" checked={editor.dropOverMax} onChange={(event) => updateEditor({ dropOverMax: event.target.checked })} /><span>{isEnglish ? 'Drop packet if over maximum tunnel inspection level' : '超过最大隧道检查层级时丢包'}</span></label>
                <label className="cwui-check"><input id="cw-ti-drop-unknown" type="checkbox" checked={editor.dropUnknown} onChange={(event) => updateEditor({ dropUnknown: event.target.checked })} /><span>{isEnglish ? 'Drop packet if unknown protocol inside tunnel' : '隧道内未知协议时丢包'}</span></label>
                <label className="cwui-check"><input id="cw-ti-drop-strict" type="checkbox" checked={editor.dropStrict} onChange={(event) => updateEditor({ dropStrict: event.target.checked })} /><span>{isEnglish ? 'Drop packet if tunnel protocol fails strict header check' : '隧道协议严格头部检查失败时丢包'}</span></label>
                <label className="cwui-check"><input id="cw-ti-return-vxlan" type="checkbox" checked={editor.returnVxlan} onChange={(event) => updateEditor({ returnVxlan: event.target.checked })} /><span>{isEnglish ? 'Return scanned VXLAN tunnel to source' : '把扫描的 VXLAN 隧道返回源端'}</span></label>
              </div></CwFormRow>
              <div className="cwui-form-note">{isEnglish ? 'Security Options and Monitor Options are not editable here.' : '此处不提供安全选项和监控选项编辑。'}</div>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-ti-disabled" type="checkbox" checked={editor.disabled} onChange={(event) => updateEditor({ disabled: event.target.checked })} /><span>{isEnglish ? 'Disable this rule' : '停用此策略'}</span></label></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'tunnelid' ? (
            <div className="cwui-form">
              <div className="cwui-form-note">{isEnglish ? 'Assign optional VXLAN ID(s). If no VNI is configured, all VNIs are used.' : '分配可选的 VXLAN ID；未配置 VNI 时使用所有 VNI。'}</div>
              <CwFormRow label="">
                <div className="cwui-addrg-members">
                  <div className="cwui-addrg-member-grid">
                    <div className="cwui-addrg-member-head"><span />{isEnglish ? 'VXLAN ID (VNI)' : 'VXLAN ID（VNI）'}</div>
                    {editor.tunnelIds.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No VNIs' : '暂无 VNI'}</div> : editor.tunnelIds.map((vni, index) => (
                      <div key={index} className="cwui-addrg-member-row">
                        <input id={`cw-ti-vni-name-${index}`} className="cwui-input" value={vni.name} placeholder={isEnglish ? 'Name' : '名称'} spellCheck={false} onChange={(event) => updateVni(index, { name: event.target.value })} />
                        <input id={`cw-ti-vni-id-${index}`} className="cwui-input" value={vni.id} placeholder="0-16777215" spellCheck={false} onChange={(event) => updateVni(index, { id: event.target.value })} />
                        <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => removeVni(index)}><CircleMinus size={12} /></button>
                      </div>
                    ))}
                  </div>
                  <div><button id="cw-ti-add-vni" type="button" className="cwui-btn" onClick={addVni}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div>
                </div>
              </CwFormRow>
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
