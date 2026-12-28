import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDownUp,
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
import './ClassicPolicyDetail.css'

const DEVICE_NAME = 'localhost.localdomain'
const PBF_ACTIONS = ['forward', 'discard', 'no-pbf'] as const
type PbfAction = (typeof PBF_ACTIONS)[number]
type SourceType = 'zone' | 'interface'
type TabKey = 'general' | 'source' | 'dest' | 'forwarding'
type PbfRow = {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  sourceType: SourceType
  from: string[]
  source: string[]
  sourceUser: string[]
  destination: string[]
  application: string[]
  service: string[]
  action: PbfAction
  egressInterface: string
  nextHop: string
  monitorProfile: string
  disableIfUnreachable: boolean
  monitorIp: string
  enforceSymmetric: boolean
  symmetricNextHops: string[]
  schedule: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}
type PbfEditor = {
  isNew: boolean
  originalName: string
  name: string
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  sourceType: SourceType
  from: string[]
  source: string[]
  sourceUser: string[]
  destination: string[]
  application: string[]
  service: string[]
  action: PbfAction
  egressInterface: string
  nextHop: string
  monitorProfile: string
  disableIfUnreachable: boolean
  monitorIp: string
  enforceSymmetric: boolean
  symmetricNextHops: string[]
  schedule: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  entry: XmlElement | null
}
type OptionKey = 'zone' | 'interface' | 'address' | 'service' | 'application' | 'tag' | 'schedule'
type Options = Record<OptionKey, string[]>
const EMPTY_OPTIONS: Options = { zone: ['any'], interface: [], address: ['any'], service: ['any'], application: ['any'], tag: [], schedule: [] }
const EMPTY_EDITOR: PbfEditor = {
  isNew: true, originalName: '', name: '', tags: [], description: '', groupTag: '', auditComment: '', sourceType: 'zone', from: ['any'], source: ['any'], sourceUser: ['any'], destination: ['any'], application: ['any'], service: ['any'], action: 'forward', egressInterface: '', nextHop: '', monitorProfile: '', disableIfUnreachable: false, monitorIp: '', enforceSymmetric: false, symmetricNextHops: [], schedule: '', disabled: false, negateSource: false, negateDestination: false, entry: null
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}
function readMembers(entry: XmlElement, tag: string, fallback: string[]): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}
function readPbf(entry: XmlElement, index: number): PbfRow {
  const name = entry.attributes.name ?? ''
  const fromNode = childOf(entry, 'from')
  const zoneNode = childOf(fromNode, 'zone')
  const interfaceNode = childOf(fromNode, 'interface')
  const sourceType: SourceType = interfaceNode && !zoneNode ? 'interface' : 'zone'
  const branchNode = sourceType === 'interface' ? interfaceNode : zoneNode
  const from = (branchNode?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  const actionNode = childOf(entry, 'action')
  const forward = childOf(actionNode, 'forward')
  const discard = childOf(actionNode, 'discard')
  const noPbf = childOf(actionNode, 'no-pbf')
  const action: PbfAction = forward ? 'forward' : discard ? 'discard' : noPbf ? 'no-pbf' : 'forward'
  const nextHopNode = childOf(forward, 'nexthop')
  const ipMembers = childOf(nextHopNode, 'ip-address')?.children ?? []
  const nextHop = ipMembers.find((child) => child.tag === 'member')?.text?.trim() || readText(nextHopNode, 'ip-address') || readText(nextHopNode, 'fqdn')
  const monitor = childOf(forward, 'monitor')
  const symmetric = childOf(entry, 'enforce-symmetric-return')
  return {
    entry, key: name, name, index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    auditComment: entry.attributes['audit-comment'] ?? '',
    sourceType,
    from: from.length > 0 ? from : ['any'],
    source: readMembers(entry, 'source', ['any']),
    sourceUser: readMembers(entry, 'source-user', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    application: readMembers(entry, 'application', ['any']),
    service: readMembers(entry, 'service', ['any']),
    action,
    egressInterface: readText(forward, 'egress-interface'),
    nextHop,
    monitorProfile: readText(monitor, 'profile'),
    disableIfUnreachable: readText(monitor, 'disable-if-unreachable') === 'yes',
    monitorIp: readText(monitor, 'ip-address'),
    enforceSymmetric: readText(symmetric, 'enabled') === 'yes',
    symmetricNextHops: (childOf(symmetric, 'nexthop-address-list')?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name).map((child) => child.attributes.name ?? ''),
    schedule: readText(entry, 'schedule'),
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}
function toEditor(row: PbfRow): PbfEditor {
  return { ...row, isNew: false, originalName: row.name, tags: [...row.tags], from: [...row.from], source: [...row.source], sourceUser: [...row.sourceUser], destination: [...row.destination], application: [...row.application], service: [...row.service], symmetricNextHops: [...row.symmetricNextHops], entry: cloneElement(row.entry) }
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
function setBool(entry: XmlElement, tag: string, value: boolean): void {
  setLeaf(entry, tag, value ? 'yes' : '')
}
function isIpLike(value: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(value) || value.includes(':')
}
function applyPbf(editor: PbfEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => child.tag !== 'from')
  const from = emptyElement('from')
  const branch = emptyElement(editor.sourceType)
  const explicit = editor.from.some((value) => value !== 'any')
  if (explicit) for (const value of editor.from) { const member = emptyElement('member'); member.text = value; branch.children.push(member) }
  from.children.push(branch)
  entry.children.push(from)
  setMembers(entry, 'source', editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'source-user', editor.sourceUser.length > 0 ? editor.sourceUser : ['any'])
  setMembers(entry, 'destination', editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'application', editor.application.length > 0 ? editor.application : ['any'])
  setMembers(entry, 'service', editor.service.length > 0 ? editor.service : ['any'])
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  const auditComment = editor.auditComment.trim()
  if (auditComment) entry.attributes['audit-comment'] = auditComment
  else delete entry.attributes['audit-comment']
  setLeaf(entry, 'schedule', editor.schedule)
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  entry.children = entry.children.filter((child) => child.tag !== 'action' && child.tag !== 'enforce-symmetric-return')
  const action = emptyElement('action')
  if (editor.action === 'forward') {
    const forward = emptyElement('forward')
    setLeaf(forward, 'egress-interface', editor.egressInterface)
    if (editor.nextHop.trim()) {
      const nexthop = emptyElement('nexthop')
      if (isIpLike(editor.nextHop.trim())) {
        const ip = emptyElement('ip-address')
        ip.text = editor.nextHop.trim()
        nexthop.children.push(ip)
      } else {
        setLeaf(nexthop, 'fqdn', editor.nextHop.trim())
      }
      forward.children.push(nexthop)
    }
    if (editor.monitorProfile.trim() || editor.disableIfUnreachable || editor.monitorIp.trim()) {
      const monitor = emptyElement('monitor')
      setLeaf(monitor, 'profile', editor.monitorProfile.trim())
      setBool(monitor, 'disable-if-unreachable', editor.disableIfUnreachable)
      setLeaf(monitor, 'ip-address', editor.monitorIp.trim())
      forward.children.push(monitor)
    }
    action.children.push(forward)
  } else {
    action.children.push(emptyElement(editor.action))
  }
  entry.children.push(action)
  if (editor.enforceSymmetric) {
    const symmetric = emptyElement('enforce-symmetric-return')
    const enabled = emptyElement('enabled')
    enabled.text = 'yes'
    symmetric.children.push(enabled)
    if (editor.symmetricNextHops.length > 0) {
      const list = emptyElement('nexthop-address-list')
      for (const name of editor.symmetricNextHops) { const item = emptyElement('entry', { name }); list.children.push(item) }
      symmetric.children.push(list)
    }
    entry.children.push(symmetric)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,63}$/.test(value) }

function PbfAuditArchiveLink({ isEnglish, ruleName, auditComment }: { isEnglish: boolean; ruleName: string; auditComment: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const title = isEnglish ? `Audit Comment Archive for ${ruleName.trim() || 'New Rule'}` : `${ruleName.trim() || '新规则'}的审核备注存档`
  return (
    <>
      <button type="button" className="cwui-link" id="cw-pbf-audit-comment-archive" onClick={() => setOpen(true)}>
        {isEnglish ? 'Audit Comment Archive' : '审核备注存档'}
      </button>
      {open ? (
        <CwDialog
          title={title}
          width={620}
          isEnglish={isEnglish}
          onCancel={() => setOpen(false)}
          onConfirm={() => setOpen(false)}
          footer={<button type="button" className="cwui-btn" onClick={() => setOpen(false)}>{isEnglish ? 'Close' : '关闭'}</button>}
        >
          <div className="cwui-form">
            <div className="cwui-form-note">
              {isEnglish
                ? 'The audit comment archive is built from the device audit log. Historical archive entries are not loaded by this client; use the original Web UI to view the complete archive.'
                : '审核备注存档来自设备审核日志；当前客户端暂未加载历史归档，请在原版 Web UI 中查看完整存档。'}
            </div>
            <CwFormRow label={isEnglish ? 'Current Audit Comment' : '当前审核备注'}>
              <div>{auditComment.trim() || '—'}</div>
            </CwFormRow>
          </div>
        </CwDialog>
      ) : null}
    </>
  )
}

export function ClassicPbfPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<PbfRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<PbfEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/pbf/rules`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'rulebase' }, { key: 'pbf' }, { key: 'rules' }],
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
          { key: 'interface', path: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface/ethernet`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'ethernet' }] },
          { key: 'address', path: `${base}/address`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'address' }] },
          { key: 'service', path: `${base}/service`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'service' }] },
          { key: 'application', path: `${base}/application`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'application' }] },
          { key: 'tag', path: `${base}/tag`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'tag' }] },
          { key: 'schedule', path: `${base}/schedule`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'schedule' }] }
        ]
        const [result, ...optionResults] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
          ...optionSpecs.map((spec) => unwrap(window.pa.executeRawApi({ action: 'get', xpath: spec.path })).catch(emptyIfMissing))
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry, index) => readPbf(entry, index + 1)))
        const nextOptions: Options = { zone: ['any'], interface: [], address: ['any'], service: ['any'], application: ['any'], tag: [], schedule: [] }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
          if (spec.key === 'address') nextOptions.address = [...new Set([...nextOptions.address, ...names])]
          else if (spec.key === 'service') nextOptions.service = [...new Set([...nextOptions.service, ...names])]
          else if (spec.key === 'application') nextOptions.application = [...new Set([...nextOptions.application, ...names])]
          else if (spec.key === 'tag') nextOptions.tag = names
          else if (spec.key === 'schedule') nextOptions.schedule = names
          else if (spec.key === 'zone') nextOptions.zone = [...new Set([...nextOptions.zone, ...names])]
          else nextOptions.interface = names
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
    return entries.filter((row) => [row.name, row.description, row.groupTag, row.auditComment, row.tags.join(' '), row.from.join(' '), row.source.join(' '), row.sourceUser.join(' '), row.destination.join(' '), row.application.join(' '), row.service.join(' '), row.action, row.egressInterface, row.nextHop, row.monitorProfile, row.schedule].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ ...EMPTY_EDITOR }); setDialogTab('general'); setFormError(''); setDirty(false) }
  const openEdit = (row: PbfRow): void => { setEditor(toEditor(row)); setDialogTab('general'); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 63), entry: null })
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<PbfEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this policy-based forwarding rule will be lost on close.' : '当前策略路由的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a PBF rule name.' : '请输入策略路由名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A PBF policy with this name already exists.' : '已存在同名策略路由。'); return }
    if (editor.groupTag.trim().length > 127) { setFormError(isEnglish ? 'Group tag may contain up to 127 characters.' : '组分组的标记最多 127 个字符。'); return }
    if (editor.auditComment.length > 256) { setFormError(isEnglish ? 'Audit comment may contain up to 256 characters.' : '审核备注最多 256 个字符。'); return }
    if (editor.from.length === 0 || editor.source.length === 0 || editor.destination.length === 0 || editor.application.length === 0 || editor.service.length === 0) {
      setFormError(isEnglish ? 'Source, Destination, Application and Service need at least one value.' : '源、目的、应用程序和服务至少需要一个值。')
      return
    }
    if (editor.action === 'forward' && !editor.egressInterface) {
      setFormError(isEnglish ? 'Forward action requires an egress interface.' : '转发动作必须选择出接口。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyPbf(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `PBF policy “${name}” created (not yet committed).` : `已创建策略路由“${name}”（尚未提交）。`) : (isEnglish ? `PBF policy “${name}” saved (not yet committed).` : `已保存策略路由“${name}”（尚未提交）。`), 'success')
      setEditor(null)
      setDirty(false)
      setSelectedKeys([])
      reload()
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
      notify(isEnglish ? `${selectedRows.length} PBF polic${selectedRows.length === 1 ? 'y' : 'ies'} ${disabled ? 'disabled' : 'enabled'} (not yet committed).` : `已${disabled ? '停用' : '启用'} ${selectedRows.length} 条策略路由（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const moveSelected = async (direction: 'top' | 'up' | 'down' | 'bottom'): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const row = selectedRows[0]
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    const target = direction === 'up' ? entries[currentIndex - 1] : direction === 'down' ? entries[currentIndex + 1] : undefined
    if (currentIndex < 0 || ((direction === 'up' || direction === 'down') && !target)) return
    try {
      const xpath = `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
      const request = direction === 'top' || direction === 'bottom'
        ? { action: 'move' as const, xpath, where: direction }
        : { action: 'move' as const, xpath, where: direction === 'up' ? 'before' as const : 'after' as const, dst: target!.name }
      await unwrap(window.pa.executeRawApi(request))
      notify(isEnglish ? `Moved PBF rule “${row.name}” ${direction === 'top' || direction === 'bottom' ? `to the ${direction}` : direction}.` : `已将策略路由“${row.name}”${direction === 'top' ? '移到顶部' : direction === 'bottom' ? '移到底部' : direction === 'up' ? '上移' : '下移'}。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete PBF Policy' : '删除策略路由',
      message: selectedRows.length === 1 ? (isEnglish ? `Delete PBF policy “${selectedRows[0].name}”?` : `确定删除策略路由“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected PBF policies?` : `确定删除选中的 ${selectedRows.length} 条策略路由吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.'] : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} PBF polic${selectedRows.length === 1 ? 'y' : 'ies'} deleted (not yet committed).` : `已删除 ${selectedRows.length} 条策略路由（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Tags', 'Source Type', 'Source Zone/Interface', 'Source Address', 'Source User', 'Destination Address', 'Application', 'Service', 'Action', 'Egress Interface', 'Next Hop', 'Enforce Symmetric Return', 'Monitor Profile', 'Disable if Unreachable', 'Schedule']
    const lines = rows.map((row) => [row.name, row.tags.join('; '), row.sourceType, row.from.join('; '), row.source.join('; '), row.sourceUser.join('; '), row.destination.join('; '), row.application.join('; '), row.service.join('; '), row.action, row.egressInterface, row.nextHop, row.enforceSymmetric ? 'yes' : 'no', row.monitorProfile, row.disableIfUnreachable ? 'yes' : 'no', row.schedule].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'pbf-policies.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'index', label: '#', width: 40, render: (row: PbfRow) => String(row.index) },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 140, render: (row: PbfRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 100, render: (row: PbfRow) => row.tags.join(', ') || '—' },
    { key: 'sourceZoneInterface', label: isEnglish ? 'ZONE/INTERFACE' : '区域/接口', width: 130, render: (row: PbfRow) => row.from.join(', ') },
    { key: 'sourceAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: PbfRow) => row.source.join(', ') },
    { key: 'sourceUser', label: isEnglish ? 'USER' : '用户', width: 100, render: (row: PbfRow) => row.sourceUser.join(', ') },
    { key: 'destinationAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: PbfRow) => row.destination.join(', ') },
    { key: 'application', label: isEnglish ? 'APPLICATION' : '应用程序', width: 120, render: (row: PbfRow) => row.application.join(', ') },
    { key: 'service', label: isEnglish ? 'SERVICE' : '服务', width: 120, render: (row: PbfRow) => row.service.join(', ') },
    { key: 'action', label: isEnglish ? 'ACTION' : '操作', width: 90, render: (row: PbfRow) => row.action },
    { key: 'egress', label: isEnglish ? 'EGRESS I/F' : '出接口', width: 120, render: (row: PbfRow) => row.egressInterface || '—' },
    { key: 'nextHop', label: isEnglish ? 'NEXT HOP' : '下一跳', width: 120, render: (row: PbfRow) => row.nextHop || '—' },
    { key: 'enforceSymmetric', label: isEnglish ? 'ENFORCE SYMMETRIC RETURN' : '强制对称返回', width: 160, render: (row: PbfRow) => row.enforceSymmetric ? 'yes' : 'no' },
    { key: 'profile', label: isEnglish ? 'PROFILE' : '配置文件', width: 120, render: (row: PbfRow) => row.monitorProfile || '—' },
    { key: 'target', label: isEnglish ? 'TARGET' : '目标', width: 100, render: () => '—' },
    { key: 'disableIfUnreachable', label: isEnglish ? 'DISABLE IF UNREACHABLE' : '不可达时停用', width: 150, render: (row: PbfRow) => row.disableIfUnreachable ? 'yes' : 'no' },
    { key: 'schedule', label: isEnglish ? 'SCHEDULE' : '时间计划', width: 130, render: (row: PbfRow) => row.schedule || '—' }
  ]
  const groups = [
    { columns: columns.slice(0, 3) },
    { label: isEnglish ? 'Source' : '源', columns: columns.slice(3, 6) },
    { label: isEnglish ? 'Destination' : '目的', columns: columns.slice(6, 7) },
    { columns: columns.slice(7, 10) },
    { label: isEnglish ? 'Forwarding' : '转发', columns: columns.slice(10, 13) },
    { label: isEnglish ? 'Monitoring' : '监控', columns: columns.slice(13, 16) },
    { columns: columns.slice(16) }
  ]
  const moveIndex = selectedRows.length === 1 ? entries.findIndex((item) => item.key === selectedRows[0].key) : -1
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'enable', label: isEnglish ? 'Enable' : '启用', icon: <CircleCheck size={14} />, onClick: () => void toggleSelected(false), disabled: offline || !hasSelection },
    { key: 'disable', label: isEnglish ? 'Disable' : '停用', icon: <CircleSlash size={14} />, onClick: () => void toggleSelected(true), disabled: offline || !hasSelection },
    { key: 'move', label: isEnglish ? 'Move' : '移动', icon: <ArrowDownUp size={14} />, disabled: offline || selectedRows.length !== 1, menu: [
      { key: 'top', label: isEnglish ? 'Top' : '顶部', onClick: () => void moveSelected('top'), disabled: moveIndex <= 0 },
      { key: 'up', label: isEnglish ? 'Up' : '上移', onClick: () => void moveSelected('up'), disabled: moveIndex <= 0 },
      { key: 'down', label: isEnglish ? 'Down' : '下移', onClick: () => void moveSelected('down'), disabled: moveIndex < 0 || moveIndex >= entries.length - 1 },
      { key: 'bottom', label: isEnglish ? 'Bottom' : '底部', onClick: () => void moveSelected('bottom'), disabled: moveIndex < 0 || moveIndex >= entries.length - 1 }
    ] },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'source', label: isEnglish ? 'Source' : '源' },
    { key: 'dest', label: isEnglish ? 'Destination/Application/Service' : '目的/应用程序/服务' },
    { key: 'forwarding', label: isEnglish ? 'Forwarding' : '转发' }
  ]

  return (
    <div className="cwui-page cwui-pbf-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：策略路由编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load PBF policies: ' : '策略路由读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Policy Based Forwarding Rule' : '策略路由规则'} isEnglish={isEnglish} className="cwui-policy-detail" onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={700}>
          <div className="cwui-dialog-tabs" role="tablist">
            {tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-pbf-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '描述'}><textarea id="cw-pbf-description" className="cwui-input cwui-textarea cwui-policy-description" value={editor.description} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}><CwTagSelect value={editor.tags} onChange={(tags) => updateEditor({ tags })} options={options.tag} isEnglish={isEnglish} inputId="cw-pbf-tags-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Group Rules By Tag' : '按标记对规则分组'}>
                <select id="cw-pbf-group-tag" className="cwui-select" value={editor.groupTag} onChange={(event) => updateEditor({ groupTag: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])].map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Audit Comment' : '审核备注'}>
                <textarea id="cw-pbf-audit-comment" className="cwui-input cwui-textarea cwui-policy-audit-comment" value={editor.auditComment} maxLength={256} spellCheck={false} onChange={(event) => updateEditor({ auditComment: event.target.value })} />
              </CwFormRow>
              <CwFormRow label="">
                <PbfAuditArchiveLink isEnglish={isEnglish} ruleName={editor.name} auditComment={editor.auditComment} />
              </CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-pbf-disabled" type="checkbox" checked={editor.disabled} onChange={(event) => updateEditor({ disabled: event.target.checked })} /><span>{isEnglish ? 'Disable this rule' : '停用此策略'}</span></label></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'source' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Type' : '类型'}>
                <select id="cw-pbf-source-type" className="cwui-select" value={editor.sourceType} onChange={(event) => updateEditor({ sourceType: event.target.value === 'interface' ? 'interface' : 'zone', from: event.target.value === 'interface' ? [...(editor.from.filter((value) => value !== 'any'))] : ['any'] })}>
                  <option value="zone">Zone</option>
                  <option value="interface">Interface</option>
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Zone/Interface' : '区域/接口'}><CwTagInput value={editor.from} onChange={(from) => updateEditor({ from })} suggestions={editor.sourceType === 'interface' ? options.interface : options.zone} isEnglish={isEnglish} inputId="cw-pbf-source-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}><CwTagInput value={editor.source} onChange={(source) => updateEditor({ source })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-pbf-source-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-pbf-negate-source" type="checkbox" checked={editor.negateSource} onChange={(event) => updateEditor({ negateSource: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source User' : '源用户'}><CwTagInput value={editor.sourceUser} onChange={(sourceUser) => updateEditor({ sourceUser })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-pbf-source-user-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'dest' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Destination Address' : '目的地址'}><CwTagInput value={editor.destination} onChange={(destination) => updateEditor({ destination })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-pbf-destination-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-pbf-negate-destination" type="checkbox" checked={editor.negateDestination} onChange={(event) => updateEditor({ negateDestination: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Applications' : '应用程序'}><CwTagInput value={editor.application} onChange={(application) => updateEditor({ application })} suggestions={options.application} isEnglish={isEnglish} inputId="cw-pbf-application-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Service' : '服务'}><CwTagInput value={editor.service} onChange={(service) => updateEditor({ service })} suggestions={options.service} isEnglish={isEnglish} inputId="cw-pbf-service-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'forwarding' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Action' : '操作'}>
                <select id="cw-pbf-action" className="cwui-select" value={editor.action} onChange={(event) => updateEditor({ action: event.target.value as PbfAction })}>
                  <option value="forward">forward</option>
                  <option value="discard">discard</option>
                  <option value="no-pbf">no-pbf</option>
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Egress Interface' : '出接口'}>
                <select id="cw-pbf-egress" className="cwui-select" value={editor.egressInterface} disabled={editor.action !== 'forward'} onChange={(event) => updateEditor({ egressInterface: event.target.value })}>
                  <option value="" />
                  {options.interface.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Next Hop' : '下一跳'}><input id="cw-pbf-nexthop" className="cwui-input" value={editor.nextHop} disabled={editor.action !== 'forward'} placeholder="192.168.1.1 / fqdn.example.com" spellCheck={false} onChange={(event) => updateEditor({ nextHop: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Profile' : '配置文件'}><input id="cw-pbf-profile" className="cwui-input" value={editor.monitorProfile} disabled={editor.action !== 'forward'} spellCheck={false} placeholder={isEnglish ? 'Optional monitor profile' : '可选监控配置文件'} onChange={(event) => updateEditor({ monitorProfile: event.target.value })} /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-pbf-disable-unreachable" type="checkbox" checked={editor.disableIfUnreachable} disabled={editor.action !== 'forward'} onChange={(event) => updateEditor({ disableIfUnreachable: event.target.checked })} /><span>{isEnglish ? 'Disable this rule if nexthop/monitor ip is unreachable' : '下一跳/监控 IP 不可达时停用此规则'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'IP Address' : 'IP 地址'}><input id="cw-pbf-monitor-ip" className="cwui-input" value={editor.monitorIp} disabled={editor.action !== 'forward'} placeholder="192.168.1.1" spellCheck={false} onChange={(event) => updateEditor({ monitorIp: event.target.value })} /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-pbf-enforce-symmetric" type="checkbox" checked={editor.enforceSymmetric} onChange={(event) => updateEditor({ enforceSymmetric: event.target.checked })} /><span>{isEnglish ? 'Enforce Symmetric Return' : '强制对称返回'}</span></label></CwFormRow>
              {editor.enforceSymmetric ? (
                <CwFormRow label={isEnglish ? 'Next Hop Address List' : '下一跳地址列表'}><CwTagInput value={editor.symmetricNextHops} onChange={(symmetricNextHops) => updateEditor({ symmetricNextHops })} isEnglish={isEnglish} inputId="cw-pbf-symmetric-nexthops-input" /></CwFormRow>
              ) : null}
              <CwFormRow label={isEnglish ? 'Schedule' : '时间计划'}>
                <select id="cw-pbf-schedule" className="cwui-select" value={editor.schedule} onChange={(event) => updateEditor({ schedule: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.schedule ? [editor.schedule] : []), ...options.schedule])].map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
