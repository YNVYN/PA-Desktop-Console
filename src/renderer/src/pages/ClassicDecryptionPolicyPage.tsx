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
const DEC_TYPES = ['ssl-forward-proxy', 'ssh-proxy', 'ssl-inbound-inspection'] as const
type DecType = (typeof DEC_TYPES)[number]
type DecAction = 'no-decrypt' | 'decrypt'
type TabKey = 'general' | 'source' | 'destination' | 'service' | 'options'
type DecRow = {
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
  sourceHip: string[]
  to: string[]
  destination: string[]
  destinationHip: string[]
  service: string[]
  category: string[]
  action: DecAction
  type: DecType
  profile: string
  logSetting: string
  logSuccess: boolean
  logFail: boolean
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}
type DecEditor = {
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
  sourceHip: string[]
  to: string[]
  destination: string[]
  destinationHip: string[]
  service: string[]
  category: string[]
  action: DecAction
  type: DecType
  profile: string
  logSetting: string
  logSuccess: boolean
  logFail: boolean
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  entry: XmlElement | null
}
type OptionKey = 'zone' | 'address' | 'service' | 'tag' | 'logSetting' | 'decryptionProfile'
type Options = Record<OptionKey, string[]>
const EMPTY_OPTIONS: Options = { zone: ['any'], address: ['any'], service: ['any'], tag: [], logSetting: [], decryptionProfile: [] }
const EMPTY_EDITOR: DecEditor = {
  isNew: true, originalName: '', name: '', tags: [], description: '', groupTag: '', auditComment: '', from: ['any'], source: ['any'], sourceUser: ['any'], sourceHip: ['any'], to: ['any'], destination: ['any'], destinationHip: ['any'], service: ['any'], category: ['any'], action: 'no-decrypt', type: 'ssl-forward-proxy', profile: '', logSetting: '', logSuccess: false, logFail: true, disabled: false, negateSource: false, negateDestination: false, entry: null
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readMembers(entry: XmlElement, tag: string, fallback: string[]): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}
function readType(entry: XmlElement): DecType {
  const type = childOf(entry, 'type')
  if (type?.children.some((child) => child.tag === 'ssh-proxy')) return 'ssh-proxy'
  if (type?.children.some((child) => child.tag === 'ssl-inbound-inspection')) return 'ssl-inbound-inspection'
  return 'ssl-forward-proxy'
}
function typeLabel(type: DecType): string {
  if (type === 'ssh-proxy') return 'SSH Proxy'
  if (type === 'ssl-inbound-inspection') return 'SSL Inbound Inspection'
  return 'SSL Forward Proxy'
}
function readRule(entry: XmlElement, index: number): DecRow {
  const action = readText(entry, 'action', 'no-decrypt') === 'decrypt' ? 'decrypt' : 'no-decrypt'
  return {
    entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    auditComment: entry.attributes['audit-comment'] ?? '',
    from: readMembers(entry, 'from', ['any']),
    source: readMembers(entry, 'source', ['any']),
    sourceUser: readMembers(entry, 'source-user', ['any']),
    sourceHip: readMembers(entry, 'source-hip', ['any']),
    to: readMembers(entry, 'to', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    destinationHip: readMembers(entry, 'destination-hip', ['any']),
    service: readMembers(entry, 'service', ['any']),
    category: readMembers(entry, 'category', ['any']),
    action,
    type: readType(entry),
    profile: readText(entry, 'profile'),
    logSetting: readText(entry, 'log-setting'),
    logSuccess: readText(entry, 'log-success') === 'yes',
    logFail: readText(entry, 'log-fail', 'yes') === 'yes',
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}
function toEditor(row: DecRow): DecEditor {
  return { ...row, isNew: false, originalName: row.name, tags: [...row.tags], from: [...row.from], source: [...row.source], sourceUser: [...row.sourceUser], sourceHip: [...row.sourceHip], to: [...row.to], destination: [...row.destination], destinationHip: [...row.destinationHip], service: [...row.service], category: [...row.category], entry: cloneElement(row.entry) }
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
function applyRule(editor: DecEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setMembers(entry, 'from', editor.from.length > 0 ? editor.from : ['any'])
  setMembers(entry, 'to', editor.to.length > 0 ? editor.to : ['any'])
  setMembers(entry, 'source', editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'destination', editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'source-user', editor.sourceUser.length > 0 ? editor.sourceUser : ['any'])
  setMembers(entry, 'source-hip', editor.sourceHip.length > 0 ? editor.sourceHip : ['any'])
  setMembers(entry, 'destination-hip', editor.destinationHip.length > 0 ? editor.destinationHip : ['any'])
  setMembers(entry, 'service', editor.service.length > 0 ? editor.service : ['any'])
  setMembers(entry, 'category', editor.category.length > 0 ? editor.category : ['any'])
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  if (editor.auditComment.trim()) entry.attributes['audit-comment'] = editor.auditComment.trim()
  else delete entry.attributes['audit-comment']
  setLeaf(entry, 'action', editor.action)
  setBool(entry, 'log-success', editor.logSuccess)
  setBool(entry, 'log-fail', editor.logFail)
  setLeaf(entry, 'log-setting', editor.logSetting.trim())
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  entry.children = entry.children.filter((child) => !['type', 'profile'].includes(child.tag))
  if (editor.action === 'decrypt') {
    setLeaf(entry, 'profile', editor.profile.trim())
    const type = emptyElement('type')
    if (editor.type === 'ssh-proxy') type.children.push(emptyElement('ssh-proxy'))
    else if (editor.type === 'ssl-inbound-inspection') type.children.push(emptyElement('ssl-inbound-inspection'))
    else type.children.push(emptyElement('ssl-forward-proxy'))
    entry.children.push(type)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,63}$/.test(value) }

function DecAuditArchiveLink({ isEnglish, ruleName, auditComment }: { isEnglish: boolean; ruleName: string; auditComment: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const title = isEnglish ? `Audit Comment Archive for ${ruleName.trim() || 'New Rule'}` : `${ruleName.trim() || '新规则'}的审核备注存档`
  return (
    <>
      <button type="button" className="cwui-link" id="cw-dec-audit-comment-archive" onClick={() => setOpen(true)}>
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

export function ClassicDecryptionPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<DecRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<DecEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/decryption/rules`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'rulebase' }, { key: 'decryption' }, { key: 'rules' }],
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
          { key: 'tag', path: `${base}/tag`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'tag' }] },
          { key: 'decryptionProfile', path: `${base}/profiles/decryption`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'decryption' }] },
          { key: 'logSetting', path: '/config/shared/log-settings/profiles', steps: [{ key: 'shared' }, { key: 'log-settings' }, { key: 'profiles' }] }
        ]
        const [result, ...optionResults] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
          ...optionSpecs.map((spec) => unwrap(window.pa.executeRawApi({ action: 'get', xpath: spec.path })).catch(emptyIfMissing))
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry, index) => readRule(entry, index + 1)))
        const nextOptions: Options = { zone: ['any'], address: ['any'], service: ['any'], tag: [], logSetting: [], decryptionProfile: [] }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
          if (spec.key === 'decryptionProfile') nextOptions.decryptionProfile = names
          else if (spec.key === 'logSetting') nextOptions.logSetting = names
          else if (spec.key === 'tag') nextOptions.tag = names
          else if (spec.key === 'address') nextOptions.address = [...new Set([...nextOptions.address, ...names])]
          else if (spec.key === 'service') nextOptions.service = [...new Set([...nextOptions.service, ...names])]
          else nextOptions.zone = [...new Set([...nextOptions.zone, ...names])]
        })
        setOptions(nextOptions)
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [reloadKey, rulesBase, steps, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter((row) => [row.name, row.description, row.tags.join(' '), row.from.join(' '), row.source.join(' '), row.sourceUser.join(' '), row.sourceHip.join(' '), row.to.join(' '), row.destination.join(' '), row.destinationHip.join(' '), row.category.join(' '), row.service.join(' '), row.action, typeLabel(row.type), row.profile, row.logSetting].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ ...EMPTY_EDITOR }); setDialogTab('general'); setFormError(''); setDirty(false) }
  const openEdit = (row: DecRow): void => { setEditor(toEditor(row)); setDialogTab('general'); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 63), entry: null })
    setDialogTab('general'); setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<DecEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true); setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this decryption policy will be lost on close.' : '当前解密策略的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a decryption policy name.' : '请输入解密策略名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A decryption policy with this name already exists.' : '已存在同名解密策略。'); return }
    if (editor.groupTag.trim().length > 127) { setFormError(isEnglish ? 'Group tag must be 127 characters or fewer.' : '组标签最多 127 个字符。'); return }
    if (editor.auditComment.length > 256) { setFormError(isEnglish ? 'Audit comment must be 256 characters or fewer.' : '审核备注最多 256 个字符。'); return }
    if (editor.from.length === 0 || editor.to.length === 0 || editor.source.length === 0 || editor.destination.length === 0 || editor.service.length === 0) { setFormError(isEnglish ? 'Source/Destination Zone, Address and Service need at least one value.' : '源/目的区域、地址和服务至少需要一个值。'); return }
    if (editor.action === 'decrypt' && editor.type === 'ssl-inbound-inspection') { setFormError(isEnglish ? 'SSL Inbound Inspection requires certificate selection, which is not implemented on this page.' : 'SSL Inbound Inspection 需要选择证书，本页尚未实现。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyRule(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Decryption policy “${name}” created (not yet committed).` : `已创建解密策略“${name}”（尚未提交）。`) : (isEnglish ? `Decryption policy “${name}” saved (not yet committed).` : `已保存解密策略“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const toggleSelected = async (disabled: boolean): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    try {
      for (const row of selectedRows) {
        const entry = cloneElement(row.entry)
        setBool(entry, 'disabled', disabled)
        await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      }
      notify(isEnglish ? `${selectedRows.length} decryption polic${selectedRows.length === 1 ? 'y' : 'ies'} ${disabled ? 'disabled' : 'enabled'} (not yet committed).` : `已${disabled ? '停用' : '启用'} ${selectedRows.length} 条解密策略（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (toggleError) { notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error') }
  }
  const moveSelected = async (direction: 'up' | 'down'): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const row = selectedRows[0]
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    const target = entries[direction === 'up' ? currentIndex - 1 : currentIndex + 1]
    if (currentIndex < 0 || !target) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'move', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`, where: direction === 'up' ? 'before' : 'after', dst: target.name }))
      notify(isEnglish ? `Moved decryption policy “${row.name}” ${direction}.` : `已将解密策略“${row.name}”${direction === 'up' ? '上移' : '下移'}。`, 'success')
      setSelectedKeys([]); reload()
    } catch (moveError) { notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error') }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Decryption Policy' : '删除解密策略',
      message: selectedRows.length === 1 ? (isEnglish ? `Delete decryption policy “${selectedRows[0].name}”?` : `确定删除解密策略“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected decryption policies?` : `确定删除选中的 ${selectedRows.length} 条解密策略吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.'] : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${selectedRows.length} decryption polic${selectedRows.length === 1 ? 'y' : 'ies'} deleted (not yet committed).` : `已删除 ${selectedRows.length} 条解密策略（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Tags', 'Source Zone', 'Source Address', 'Source User', 'Source Device', 'Destination Zone', 'Destination Address', 'Destination Device', 'URL Category', 'Service', 'Action', 'Type', 'Decryption Profile', 'Log Settings', 'Log Successful SSL Handshake', 'Log Unsuccessful SSL Handshake']
    const lines = rows.map((row) => [row.name, row.tags.join('; '), row.from.join('; '), row.source.join('; '), row.sourceUser.join('; '), row.sourceHip.join('; '), row.to.join('; '), row.destination.join('; '), row.destinationHip.join('; '), row.category.join('; '), row.service.join('; '), row.action, typeLabel(row.type), row.profile, row.logSetting, row.logSuccess ? 'yes' : 'no', row.logFail ? 'yes' : 'no'].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'decryption-policies.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'index', label: '#', width: 40, render: (row: DecRow) => String(row.index) },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 140, render: (row: DecRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 100, render: (row: DecRow) => row.tags.join(', ') || '—' },
    { key: 'sourceZone', label: isEnglish ? 'ZONE' : '区域', width: 100, render: (row: DecRow) => row.from.join(', ') },
    { key: 'sourceAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: DecRow) => row.source.join(', ') },
    { key: 'sourceUser', label: isEnglish ? 'USER' : '用户', width: 100, render: (row: DecRow) => row.sourceUser.join(', ') },
    { key: 'sourceDevice', label: isEnglish ? 'DEVICE' : '设备', width: 100, render: (row: DecRow) => row.sourceHip.join(', ') },
    { key: 'destinationZone', label: isEnglish ? 'ZONE' : '区域', width: 100, render: (row: DecRow) => row.to.join(', ') },
    { key: 'destinationAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: DecRow) => row.destination.join(', ') },
    { key: 'destinationDevice', label: isEnglish ? 'DEVICE' : '设备', width: 100, render: (row: DecRow) => row.destinationHip.join(', ') },
    { key: 'category', label: isEnglish ? 'URL CATEGORY' : 'URL 类别', width: 120, render: (row: DecRow) => row.category.join(', ') },
    { key: 'service', label: isEnglish ? 'SERVICE' : '服务', width: 110, render: (row: DecRow) => row.service.join(', ') },
    { key: 'action', label: isEnglish ? 'ACTION' : '操作', width: 100, render: (row: DecRow) => row.action },
    { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 150, render: (row: DecRow) => row.action === 'decrypt' ? typeLabel(row.type) : '—' },
    { key: 'profile', label: isEnglish ? 'DECRYPTION PROFILE' : '解密配置文件', width: 160, render: (row: DecRow) => row.action === 'decrypt' ? (row.profile || '—') : '—' },
    { key: 'logSetting', label: isEnglish ? 'LOG SETTINGS' : '日志设置', width: 140, render: (row: DecRow) => row.logSetting || '—' },
    { key: 'logSuccess', label: isEnglish ? 'LOG SUCCESSFUL SSL HANDSHAKE' : '记录成功的 SSL 握手', width: 180, render: (row: DecRow) => row.logSuccess ? 'yes' : 'no' },
    { key: 'logFail', label: isEnglish ? 'LOG UNSUCCESSFUL SSL HANDSHAKE' : '记录失败的 SSL 握手', width: 180, render: (row: DecRow) => row.logFail ? 'yes' : 'no' }
  ]
  const groups = [
    { columns: columns.slice(0, 3) },
    { label: isEnglish ? 'Source' : '源', columns: columns.slice(3, 7) },
    { label: isEnglish ? 'Destination' : '目的', columns: columns.slice(7, 10) },
    { columns: columns.slice(10, 12) },
    { label: isEnglish ? 'Decrypt Options' : '解密选项', columns: columns.slice(12) }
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
    { key: 'service', label: isEnglish ? 'Service/URL Category' : '服务/URL 类别' },
    { key: 'options', label: isEnglish ? 'Options' : '选项' }
  ]

  return (
    <div className="cwui-page cwui-decryption-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：解密策略编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load decryption policies: ' : '解密策略读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Decryption Policy Rule' : '解密策略规则'} isEnglish={isEnglish} className="cwui-policy-detail" onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={800}>
          <div className="cwui-dialog-tabs" role="tablist">
            {tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-dec-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '说明'}><textarea id="cw-dec-description" className="cwui-input cwui-textarea cwui-policy-description" value={editor.description} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}><CwTagSelect value={editor.tags} onChange={(tags) => updateEditor({ tags })} options={options.tag} isEnglish={isEnglish} inputId="cw-dec-tags-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Group Rules By Tag' : '按标记对规则分组'}>
                <select id="cw-dec-group-tag" className="cwui-select" value={editor.groupTag} onChange={(event) => updateEditor({ groupTag: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])].map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Audit Comment' : '审核备注'}><textarea id="cw-dec-audit-comment" className="cwui-input cwui-textarea cwui-policy-audit-comment" value={editor.auditComment} maxLength={256} spellCheck={false} onChange={(event) => updateEditor({ auditComment: event.target.value })} /></CwFormRow>
              <CwFormRow label=""><DecAuditArchiveLink isEnglish={isEnglish} ruleName={editor.name} auditComment={editor.auditComment} /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'source' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Source Zone' : '源区域'}><CwTagInput value={editor.from} onChange={(from) => updateEditor({ from })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-dec-source-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}><CwTagInput value={editor.source} onChange={(source) => updateEditor({ source })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-dec-source-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-dec-negate-source" type="checkbox" checked={editor.negateSource} onChange={(event) => updateEditor({ negateSource: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source User' : '源用户'}><CwTagInput value={editor.sourceUser} onChange={(sourceUser) => updateEditor({ sourceUser })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-dec-source-user-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Device' : '源设备'}><CwTagInput value={editor.sourceHip} onChange={(sourceHip) => updateEditor({ sourceHip })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-dec-source-device-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'destination' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Destination Zone' : '目的区域'}><CwTagInput value={editor.to} onChange={(to) => updateEditor({ to })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-dec-destination-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Address' : '目的地址'}><CwTagInput value={editor.destination} onChange={(destination) => updateEditor({ destination })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-dec-destination-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-dec-negate-destination" type="checkbox" checked={editor.negateDestination} onChange={(event) => updateEditor({ negateDestination: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Device' : '目的设备'}><CwTagInput value={editor.destinationHip} onChange={(destinationHip) => updateEditor({ destinationHip })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-dec-destination-device-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'service' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Service' : '服务'}><CwTagInput value={editor.service} onChange={(service) => updateEditor({ service })} suggestions={options.service} isEnglish={isEnglish} inputId="cw-dec-service-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'URL Category' : 'URL 类别'}><CwTagInput value={editor.category} onChange={(category) => updateEditor({ category })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-dec-category-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'options' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Action' : '操作'}>
                <div className="cwui-radio-row">
                  <label className="cwui-check"><input id="cw-dec-action-no" type="radio" name="cw-dec-action" checked={editor.action === 'no-decrypt'} onChange={() => updateEditor({ action: 'no-decrypt' })} /><span>{isEnglish ? 'No Decrypt' : '不解密'}</span></label>
                  <label className="cwui-check"><input id="cw-dec-action-yes" type="radio" name="cw-dec-action" checked={editor.action === 'decrypt'} onChange={() => updateEditor({ action: 'decrypt' })} /><span>{isEnglish ? 'Decrypt' : '解密'}</span></label>
                </div>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Type' : '类型'}>
                <select id="cw-dec-type" className="cwui-select" value={editor.type} disabled={editor.action !== 'decrypt'} onChange={(event) => updateEditor({ type: event.target.value as DecType })}>
                  {DEC_TYPES.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
                </select>
              </CwFormRow>
              {editor.action === 'decrypt' && editor.type === 'ssl-inbound-inspection' ? <div className="cwui-form-note">{isEnglish ? 'SSL Inbound Inspection certificate selection is required by PAN-OS but is not implemented on this page; saving this type is blocked.' : 'PAN-OS 要求为 SSL Inbound Inspection 选择证书，本页未实现证书选择，保存该类型会被阻止。'}</div> : null}
              <CwFormRow label={isEnglish ? 'Decryption Profile' : '解密配置文件'}>
                <select id="cw-dec-profile" className="cwui-select" value={editor.profile} disabled={editor.action !== 'decrypt'} onChange={(event) => updateEditor({ profile: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.profile ? [editor.profile] : []), ...options.decryptionProfile])].map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <fieldset className="cwui-fieldset">
                <legend>{isEnglish ? 'Log Settings' : '日志设置'}</legend>
                <CwFormRow label="">
                  <div className="cwui-check-column">
                    <label className="cwui-check"><input id="cw-dec-log-success" type="checkbox" checked={editor.logSuccess} onChange={(event) => updateEditor({ logSuccess: event.target.checked })} /><span>{isEnglish ? 'Log Successful SSL Handshake' : '记录成功的 SSL 握手'}</span></label>
                    <label className="cwui-check"><input id="cw-dec-log-fail" type="checkbox" checked={editor.logFail} onChange={(event) => updateEditor({ logFail: event.target.checked })} /><span>{isEnglish ? 'Log Unsuccessful SSL Handshake' : '记录失败的 SSL 握手'}</span></label>
                  </div>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Log Forwarding' : '日志转发'}>
                  <select id="cw-dec-logsetting" className="cwui-select" value={editor.logSetting} onChange={(event) => updateEditor({ logSetting: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {[...new Set([...(editor.logSetting ? [editor.logSetting] : []), ...options.logSetting])]
                      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
                      .map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
              </fieldset>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-dec-disabled" type="checkbox" checked={editor.disabled} onChange={(event) => updateEditor({ disabled: event.target.checked })} /><span>{isEnglish ? 'Disable this rule' : '停用此策略'}</span></label></CwFormRow>
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
