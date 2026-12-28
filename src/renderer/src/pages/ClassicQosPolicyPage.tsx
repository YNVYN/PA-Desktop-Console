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
const QOS_CLASSES = ['1', '2', '3', '4', '5', '6', '7', '8']
const SIMPLE_CODEPOINTS = ['ef', 'af11', 'af12', 'af13', 'af21', 'af22', 'af23', 'af31', 'af32', 'af33', 'af41', 'af42', 'af43', 'cs0', 'cs1', 'cs2', 'cs3', 'cs4', 'cs5', 'cs6', 'cs7']
type TabKey = 'general' | 'source' | 'destination' | 'application' | 'service' | 'dscp' | 'other'
type QosRow = {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  from: string[]
  to: string[]
  source: string[]
  destination: string[]
  sourceUser: string[]
  sourceHip: string[]
  destinationHip: string[]
  application: string[]
  service: string[]
  category: string[]
  schedule: string
  dscpMode: 'any' | 'codepoints'
  codepoints: string[]
  qosClass: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}
type QosEditor = {
  isNew: boolean
  originalName: string
  name: string
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  from: string[]
  to: string[]
  source: string[]
  destination: string[]
  sourceUser: string[]
  sourceHip: string[]
  destinationHip: string[]
  application: string[]
  service: string[]
  category: string[]
  schedule: string
  dscpMode: 'any' | 'codepoints'
  codepoints: string[]
  qosClass: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  entry: XmlElement | null
}
type OptionKey = 'zone' | 'address' | 'service' | 'application' | 'tag' | 'schedule'
type Options = Record<OptionKey, string[]>
const EMPTY_OPTIONS: Options = { zone: ['any'], address: ['any'], service: ['any'], application: ['any'], tag: [], schedule: [] }
const EMPTY_EDITOR: QosEditor = {
  isNew: true, originalName: '', name: '', tags: [], description: '', groupTag: '', auditComment: '', from: ['any'], to: ['any'], source: ['any'], destination: ['any'], sourceUser: ['any'], sourceHip: ['any'], destinationHip: ['any'], application: ['any'], service: ['any'], category: ['any'], schedule: '', dscpMode: 'any', codepoints: [], qosClass: '1', disabled: false, negateSource: false, negateDestination: false, entry: null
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
function readDscp(entry: XmlElement): { dscpMode: 'any' | 'codepoints'; codepoints: string[] } {
  const node = childOf(entry, 'dscp-tos')
  const codepoints = childOf(node, 'codepoints')
  if (!codepoints) return { dscpMode: 'any', codepoints: [] }
  const values: string[] = []
  for (const item of codepoints.children.filter((child) => child.tag === 'entry')) {
    const choice = childOf(item, 'choice')
    const branch = choice?.children.find((child) => child.tag !== 'member') ?? item.children.find((child) => child.tag !== 'choice')
    const codepoint = readText(branch, 'codepoint')
    values.push(codepoint || item.attributes.name || '')
  }
  return { dscpMode: values.length > 0 ? 'codepoints' : 'any', codepoints: values.filter(Boolean) }
}
function readQos(entry: XmlElement, index: number): QosRow {
  const name = entry.attributes.name ?? ''
  return {
    entry, key: name, name, index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    auditComment: entry.attributes['audit-comment'] ?? '',
    from: readMembers(entry, 'from', ['any']),
    to: readMembers(entry, 'to', ['any']),
    source: readMembers(entry, 'source', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    sourceUser: readMembers(entry, 'source-user', ['any']),
    sourceHip: readMembers(entry, 'source-hip', ['any']),
    destinationHip: readMembers(entry, 'destination-hip', ['any']),
    application: readMembers(entry, 'application', ['any']),
    service: readMembers(entry, 'service', ['any']),
    category: readMembers(entry, 'category', ['any']),
    schedule: readText(entry, 'schedule'),
    ...readDscp(entry),
    qosClass: readText(childOf(entry, 'action'), 'class', '1'),
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}
function toEditor(row: QosRow): QosEditor {
  return { ...row, isNew: false, originalName: row.name, tags: [...row.tags], from: [...row.from], to: [...row.to], source: [...row.source], destination: [...row.destination], sourceUser: [...row.sourceUser], sourceHip: [...row.sourceHip], destinationHip: [...row.destinationHip], application: [...row.application], service: [...row.service], category: [...row.category], codepoints: [...row.codepoints], entry: cloneElement(row.entry) }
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
function codepointBranch(value: string): string | null {
  if (value === 'ef') return 'ef'
  if (/^af(11|12|13|21|22|23|31|32|33|41|42|43)$/.test(value)) return 'af'
  if (/^cs[0-7]$/.test(value)) return 'cs'
  return null
}
function applyQos(editor: QosEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setMembers(entry, 'from', editor.from.length > 0 ? editor.from : ['any'])
  setMembers(entry, 'to', editor.to.length > 0 ? editor.to : ['any'])
  setMembers(entry, 'source', editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'destination', editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'source-user', editor.sourceUser.length > 0 ? editor.sourceUser : ['any'])
  setMembers(entry, 'source-hip', editor.sourceHip.length > 0 ? editor.sourceHip : ['any'])
  setMembers(entry, 'destination-hip', editor.destinationHip.length > 0 ? editor.destinationHip : ['any'])
  setMembers(entry, 'application', editor.application.length > 0 ? editor.application : ['any'])
  setMembers(entry, 'service', editor.service.length > 0 ? editor.service : ['any'])
  setMembers(entry, 'category', editor.category.length > 0 ? editor.category : ['any'])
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
  entry.children = entry.children.filter((child) => child.tag !== 'dscp-tos' && child.tag !== 'action')
  if (editor.dscpMode === 'codepoints' && editor.codepoints.length > 0) {
    const dscp = emptyElement('dscp-tos')
    const list = emptyElement('codepoints')
    for (const value of editor.codepoints) {
      const branch = codepointBranch(value)
      if (!branch) continue
      const item = emptyElement('entry', { name: value })
      const typed = emptyElement(branch)
      const codepoint = emptyElement('codepoint')
      codepoint.text = value
      typed.children.push(codepoint)
      item.children.push(typed)
      list.children.push(item)
    }
    dscp.children.push(list)
    entry.children.push(dscp)
  }
  const action = emptyElement('action')
  setLeaf(action, 'class', editor.qosClass)
  entry.children.push(action)
  return entry
}
function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}

function QosAuditArchiveLink({ isEnglish, ruleName, auditComment }: { isEnglish: boolean; ruleName: string; auditComment: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const title = isEnglish ? `Audit Comment Archive for ${ruleName.trim() || 'New Rule'}` : `${ruleName.trim() || '新规则'}的审核备注存档`
  return (
    <>
      <button type="button" className="cwui-link" id="cw-qos-audit-comment-archive" onClick={() => setOpen(true)}>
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

export function ClassicQosPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<QosRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<QosEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/qos/rules`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'rulebase' }, { key: 'qos' }, { key: 'rules' }],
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
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry, index) => readQos(entry, index + 1)))
        const nextOptions: Options = { zone: ['any'], address: ['any'], service: ['any'], application: ['any'], tag: [], schedule: [] }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
          if (spec.key === 'tag') nextOptions.tag = names
          else if (spec.key === 'schedule') nextOptions.schedule = names
          else if (spec.key === 'address') nextOptions.address = [...new Set([...nextOptions.address, ...names])]
          else if (spec.key === 'service') nextOptions.service = [...new Set([...nextOptions.service, ...names])]
          else if (spec.key === 'application') nextOptions.application = [...new Set([...nextOptions.application, ...names])]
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
    return entries.filter((row) => [row.name, row.description, row.groupTag, row.auditComment, row.tags.join(' '), row.from.join(' '), row.to.join(' '), row.source.join(' '), row.destination.join(' '), row.sourceUser.join(' '), row.application.join(' '), row.service.join(' '), row.dscpMode === 'codepoints' ? row.codepoints.join(' ') : 'any', row.qosClass, row.schedule].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => {
    setEditor({ ...EMPTY_EDITOR })
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: QosRow): void => {
    setEditor(toEditor(row))
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 63), entry: null })
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<QosEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this QoS policy will be lost on close.' : '当前 QoS 策略的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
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
    if (!name) {
      setFormError(isEnglish ? 'Enter a QoS rule name.' : '请输入 QoS 策略名称。')
      return
    }
    if (!validName(name)) {
      setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A QoS policy with this name already exists.' : '已存在同名 QoS 策略。')
      return
    }
    if (editor.groupTag.trim().length > 127) {
      setFormError(isEnglish ? 'Group tag may contain up to 127 characters.' : '组分组的标记最多 127 个字符。')
      return
    }
    if (editor.auditComment.length > 256) {
      setFormError(isEnglish ? 'Audit comment may contain up to 256 characters.' : '审核备注最多 256 个字符。')
      return
    }
    if (editor.from.length === 0 || editor.to.length === 0 || editor.source.length === 0 || editor.destination.length === 0 || editor.application.length === 0 || editor.service.length === 0) {
      setFormError(isEnglish ? 'Source/Destination Zone, Address, Application and Service need at least one value.' : '源/目的区域、地址、应用程序和服务至少需要一个值。')
      return
    }
    if (editor.dscpMode === 'codepoints' && editor.codepoints.length === 0) {
      setFormError(isEnglish ? 'Add at least one codepoint or choose Any.' : '请至少添加一个代码点，或选择 Any。')
      return
    }
    const bad = editor.codepoints.find((value) => !codepointBranch(value))
    if (editor.dscpMode === 'codepoints' && bad) {
      setFormError(isEnglish ? `Unsupported codepoint “${bad}”. Use ef, af11-af43 or cs0-cs7.` : `不支持的代码点“${bad}”。请使用 ef、af11–af43 或 cs0–cs7。`)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyQos(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `QoS policy “${name}” created (not yet committed).` : `已创建 QoS 策略“${name}”（尚未提交）。`
        : isEnglish ? `QoS policy “${name}” saved (not yet committed).` : `已保存 QoS 策略“${name}”（尚未提交）。`, 'success')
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
      notify(isEnglish ? `${selectedRows.length} QoS polic${selectedRows.length === 1 ? 'y' : 'ies'} ${disabled ? 'disabled' : 'enabled'} (not yet committed).` : `已${disabled ? '停用' : '启用'} ${selectedRows.length} 条 QoS 策略（尚未提交）。`, 'success')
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
      notify(isEnglish ? `Moved QoS policy “${row.name}” ${direction === 'top' || direction === 'bottom' ? `to the ${direction}` : direction}.` : `已将 QoS 策略“${row.name}”${direction === 'top' ? '移到顶部' : direction === 'bottom' ? '移到底部' : direction === 'up' ? '上移' : '下移'}。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete QoS Policy' : '删除 QoS 策略',
      message: selectedRows.length === 1 ? isEnglish ? `Delete QoS policy “${selectedRows[0].name}”?` : `确定删除 QoS 策略“${selectedRows[0].name}”吗？` : isEnglish ? `Delete ${selectedRows.length} selected QoS policies?` : `确定删除选中的 ${selectedRows.length} 条 QoS 策略吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.'] : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} QoS polic${selectedRows.length === 1 ? 'y' : 'ies'} deleted (not yet committed).` : `已删除 ${selectedRows.length} 条 QoS 策略（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Tags', 'Source Zone', 'Source Address', 'Source User', 'Source Device', 'Destination Zone', 'Destination Address', 'Destination Device', 'Application', 'Service', 'DSCP/ToS', 'Class', 'Schedule', 'Description']
    const lines = rows.map((row) => [row.name, row.tags.join('; '), row.from.join('; '), row.source.join('; '), row.sourceUser.join('; '), row.sourceHip.join('; '), row.to.join('; '), row.destination.join('; '), row.destinationHip.join('; '), row.application.join('; '), row.service.join('; '), row.dscpMode === 'codepoints' ? row.codepoints.join('; ') : 'any', row.qosClass, row.schedule, row.description].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'qos-policies.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'index', label: '#', width: 40, render: (row: QosRow) => String(row.index) },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 140, render: (row: QosRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 100, render: (row: QosRow) => row.tags.join(', ') || '—' },
    { key: 'sourceZone', label: isEnglish ? 'ZONE' : '区域', width: 100, render: (row: QosRow) => row.from.join(', ') },
    { key: 'sourceAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: QosRow) => row.source.join(', ') },
    { key: 'sourceUser', label: isEnglish ? 'USER' : '用户', width: 100, render: (row: QosRow) => row.sourceUser.join(', ') },
    { key: 'sourceDevice', label: isEnglish ? 'DEVICE' : '设备', width: 100, render: (row: QosRow) => row.sourceHip.join(', ') },
    { key: 'destinationZone', label: isEnglish ? 'ZONE' : '区域', width: 100, render: (row: QosRow) => row.to.join(', ') },
    { key: 'destinationAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: QosRow) => row.destination.join(', ') },
    { key: 'destinationDevice', label: isEnglish ? 'DEVICE' : '设备', width: 100, render: (row: QosRow) => row.destinationHip.join(', ') },
    { key: 'application', label: isEnglish ? 'APPLICATION' : '应用程序', width: 120, render: (row: QosRow) => row.application.join(', ') },
    { key: 'service', label: isEnglish ? 'SERVICE' : '服务', width: 120, render: (row: QosRow) => row.service.join(', ') },
    { key: 'dscp', label: 'DSCP/TOS', width: 140, render: (row: QosRow) => row.dscpMode === 'codepoints' ? row.codepoints.join(', ') : 'any' },
    { key: 'class', label: isEnglish ? 'CLASS' : '类别', width: 100, render: (row: QosRow) => row.qosClass },
    { key: 'schedule', label: isEnglish ? 'SCHEDULE' : '时间计划', width: 130, render: (row: QosRow) => row.schedule || '—' }
  ]
  const groups = [
    { columns: columns.slice(0, 3) },
    { label: isEnglish ? 'Source' : '源', columns: columns.slice(3, 7) },
    { label: isEnglish ? 'Destination' : '目的', columns: columns.slice(7, 10) },
    { columns: columns.slice(10) }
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
    { key: 'destination', label: isEnglish ? 'Destination' : '目的' },
    { key: 'application', label: isEnglish ? 'Application' : '应用程序' },
    { key: 'service', label: isEnglish ? 'Service/URL Category' : '服务/URL 类别' },
    { key: 'dscp', label: 'DSCP/ToS' },
    { key: 'other', label: isEnglish ? 'Other Settings' : '其他设置' }
  ]

  return (
    <div className="cwui-page cwui-qos-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：QoS 策略编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load QoS policies: ' : 'QoS 策略读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'QoS Policy Rule' : 'QoS 策略规则'} isEnglish={isEnglish} className="cwui-policy-detail" onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={800}>
          <div className="cwui-dialog-tabs" role="tablist">
            {tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-qos-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '描述'}><textarea id="cw-qos-description" className="cwui-input cwui-textarea cwui-policy-description" value={editor.description} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}><CwTagSelect value={editor.tags} onChange={(tags) => updateEditor({ tags })} options={options.tag} isEnglish={isEnglish} inputId="cw-qos-tags-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Group Rules By Tag' : '按标记对规则分组'}>
                <select id="cw-qos-group-tag" className="cwui-select" value={editor.groupTag} onChange={(event) => updateEditor({ groupTag: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])].map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Audit Comment' : '审核备注'}>
                <textarea id="cw-qos-audit-comment" className="cwui-input cwui-textarea cwui-policy-audit-comment" value={editor.auditComment} maxLength={256} spellCheck={false} onChange={(event) => updateEditor({ auditComment: event.target.value })} />
              </CwFormRow>
              <CwFormRow label="">
                <QosAuditArchiveLink isEnglish={isEnglish} ruleName={editor.name} auditComment={editor.auditComment} />
              </CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'source' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Source Zone' : '源区域'}><CwTagInput value={editor.from} onChange={(from) => updateEditor({ from })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-qos-source-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}><CwTagInput value={editor.source} onChange={(source) => updateEditor({ source })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-qos-source-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-qos-negate-source" type="checkbox" checked={editor.negateSource} onChange={(event) => updateEditor({ negateSource: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source User' : '源用户'}><CwTagInput value={editor.sourceUser} onChange={(sourceUser) => updateEditor({ sourceUser })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-qos-source-user-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Device' : '源设备'}><CwTagInput value={editor.sourceHip} onChange={(sourceHip) => updateEditor({ sourceHip })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-qos-source-device-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'destination' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Destination Zone' : '目的区域'}><CwTagInput value={editor.to} onChange={(to) => updateEditor({ to })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-qos-destination-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Address' : '目的地址'}><CwTagInput value={editor.destination} onChange={(destination) => updateEditor({ destination })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-qos-destination-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-qos-negate-destination" type="checkbox" checked={editor.negateDestination} onChange={(event) => updateEditor({ negateDestination: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Device' : '目的设备'}><CwTagInput value={editor.destinationHip} onChange={(destinationHip) => updateEditor({ destinationHip })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-qos-destination-device-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'application' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Applications' : '应用程序'}><CwTagInput value={editor.application} onChange={(application) => updateEditor({ application })} suggestions={options.application} isEnglish={isEnglish} inputId="cw-qos-application-input" /></CwFormRow>
              <div className="cwui-form-note">{isEnglish ? 'Only custom applications from this device are suggested; predefined applications can still be typed.' : '下拉仅建议设备上的自定义应用程序；预定义应用可直接输入。'}</div>
            </div>
          ) : null}
          {dialogTab === 'service' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Service' : '服务'}><CwTagInput value={editor.service} onChange={(service) => updateEditor({ service })} suggestions={options.service} isEnglish={isEnglish} inputId="cw-qos-service-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'URL Category' : 'URL 类别'}><CwTagInput value={editor.category} onChange={(category) => updateEditor({ category })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-qos-category-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'dscp' ? (
            <div className="cwui-form">
              <CwFormRow label="DSCP/ToS">
                <select id="cw-qos-dscp-mode" className="cwui-select" value={editor.dscpMode} onChange={(event) => updateEditor({ dscpMode: event.target.value === 'codepoints' ? 'codepoints' : 'any', codepoints: event.target.value === 'codepoints' ? editor.codepoints : [] })}>
                  <option value="any">Any</option>
                  <option value="codepoints">{isEnglish ? 'Codepoints' : '代码点'}</option>
                </select>
              </CwFormRow>
              {editor.dscpMode === 'codepoints' ? (
                <CwFormRow label={isEnglish ? 'Codepoints' : '代码点'}><CwTagInput value={editor.codepoints} onChange={(codepoints) => updateEditor({ codepoints })} suggestions={SIMPLE_CODEPOINTS} isEnglish={isEnglish} inputId="cw-qos-codepoints-input" /></CwFormRow>
              ) : null}
              {editor.dscpMode === 'codepoints' ? <div className="cwui-form-note">{isEnglish ? 'Supported codepoints: ef, af11–af43, cs0–cs7.' : '支持的代码点：ef、af11–af43、cs0–cs7。'}</div> : null}
            </div>
          ) : null}
          {dialogTab === 'other' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Class' : '类别'}>
                <select id="cw-qos-class" className="cwui-select" value={editor.qosClass} onChange={(event) => updateEditor({ qosClass: event.target.value })}>
                  {QOS_CLASSES.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Schedule' : '时间计划'}>
                <select id="cw-qos-schedule" className="cwui-select" value={editor.schedule} onChange={(event) => updateEditor({ schedule: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.schedule ? [editor.schedule] : []), ...options.schedule])].map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-qos-disabled" type="checkbox" checked={editor.disabled} onChange={(event) => updateEditor({ disabled: event.target.checked })} /><span>{isEnglish ? 'Disable this rule' : '停用此策略'}</span></label></CwFormRow>
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
