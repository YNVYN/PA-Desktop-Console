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
type DoSProtection = 'deny' | 'allow' | 'protect'
type DirectionType = 'zone' | 'interface'
type TabKey = 'general' | 'source' | 'destination' | 'options'
type DosRow = {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  fromType: DirectionType
  from: string[]
  source: string[]
  sourceUser: string[]
  toType: DirectionType
  to: string[]
  destination: string[]
  service: string[]
  action: DoSProtection
  schedule: string
  logSetting: string
  aggregateProfile: string
  classifiedProfile: string
  classificationAddress: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}
type DosEditor = {
  isNew: boolean
  originalName: string
  name: string
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  fromType: DirectionType
  from: string[]
  source: string[]
  sourceUser: string[]
  toType: DirectionType
  to: string[]
  destination: string[]
  service: string[]
  action: DoSProtection
  schedule: string
  logSetting: string
  aggregateProfile: string
  classifiedProfile: string
  classificationAddress: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  entry: XmlElement | null
}
type OptionKey = 'zone' | 'address' | 'service' | 'tag' | 'schedule' | 'dosProfile' | 'logSetting'
type Options = Record<Exclude<OptionKey, 'dosProfile'> | 'aggregateProfiles' | 'classifiedProfiles', string[]>
const EMPTY_OPTIONS: Options = { zone: [], address: ['any'], service: ['any'], tag: [], schedule: [], aggregateProfiles: [], classifiedProfiles: [], logSetting: [] }
const EMPTY_EDITOR: DosEditor = {
  isNew: true, originalName: '', name: '', tags: [], description: '', groupTag: '', auditComment: '', fromType: 'zone', from: [], source: ['any'], sourceUser: ['any'], toType: 'zone', to: [], destination: ['any'], service: ['any'], action: 'allow', schedule: '', logSetting: '', aggregateProfile: '', classifiedProfile: '', classificationAddress: 'source-ip-only', disabled: false, negateSource: false, negateDestination: false, entry: null
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
}
function readDirection(entry: XmlElement, tag: 'from' | 'to'): { type: DirectionType; values: string[] } {
  const node = childOf(entry, tag)
  if (node?.children.some((child) => child.tag === 'interface')) {
    const values = readMembers(node, 'interface')
    return { type: 'interface', values: values.length > 0 ? values : ['any'] }
  }
  const values = readMembers(node, 'zone')
  return { type: 'zone', values: values.length > 0 ? values : ['any'] }
}
function readRow(entry: XmlElement, index: number): DosRow {
  const from = readDirection(entry, 'from')
  const to = readDirection(entry, 'to')
  const actionNode = childOf(entry, 'action')
  const action: DoSProtection = actionNode?.children.some((child) => child.tag === 'deny') ? 'deny' : actionNode?.children.some((child) => child.tag === 'protect') ? 'protect' : 'allow'
  const protection = childOf(entry, 'protection')
  const classificationAddress = readText(childOf(childOf(protection, 'classified'), 'classification-criteria'), 'address', 'source-ip-only')
  return {
    entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', index,
    tags: readMembers(entry, 'tag'),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    auditComment: entry.attributes['audit-comment'] ?? '',
    fromType: from.type, from: from.values, source: (() => { const v = readMembers(entry, 'source'); return v.length > 0 ? v : ['any'] })(), sourceUser: (() => { const v = readMembers(entry, 'source-user'); return v.length > 0 ? v : ['any'] })(),
    toType: to.type, to: to.values, destination: (() => { const v = readMembers(entry, 'destination'); return v.length > 0 ? v : ['any'] })(),
    service: (() => { const v = readMembers(entry, 'service'); return v.length > 0 ? v : ['any'] })(),
    action,
    schedule: readText(entry, 'schedule'),
    logSetting: readText(entry, 'log-setting'),
    aggregateProfile: readText(childOf(protection, 'aggregate'), 'profile'),
    classifiedProfile: readText(childOf(protection, 'classified'), 'profile'),
    classificationAddress,
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}
function toEditor(row: DosRow): DosEditor {
  return { ...row, isNew: false, originalName: row.name, tags: [...row.tags], from: [...row.from], source: [...row.source], sourceUser: [...row.sourceUser], to: [...row.to], destination: [...row.destination], service: [...row.service], entry: cloneElement(row.entry) }
}
function setMembers(entry: XmlElement, tag: string, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (values.length === 0) return
  const node = emptyElement(tag)
  for (const value of values) { const member = emptyElement('member'); member.text = value; node.children.push(member) }
  entry.children.push(node)
}
function setDirection(entry: XmlElement, tag: 'from' | 'to', type: DirectionType, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  const node = emptyElement(tag)
  const choice = emptyElement(type)
  for (const value of values) { const member = emptyElement('member'); member.text = value; choice.children.push(member) }
  node.children.push(choice)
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
function applyRule(editor: DosEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setDirection(entry, 'from', editor.fromType, editor.from.length > 0 ? editor.from : ['any'])
  setDirection(entry, 'to', editor.toType, editor.to.length > 0 ? editor.to : ['any'])
  setMembers(entry, 'source', editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'destination', editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'source-user', editor.sourceUser.length > 0 ? editor.sourceUser : ['any'])
  setMembers(entry, 'service', editor.service.length > 0 ? editor.service : ['any'])
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  if (editor.auditComment.trim()) entry.attributes['audit-comment'] = editor.auditComment.trim()
  else delete entry.attributes['audit-comment']
  setLeaf(entry, 'schedule', editor.schedule.trim())
  setLeaf(entry, 'log-setting', editor.logSetting.trim())
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  entry.children = entry.children.filter((child) => !['action', 'protection'].includes(child.tag))
  const action = emptyElement('action')
  action.children.push(emptyElement(editor.action))
  entry.children.push(action)
  if (editor.aggregateProfile.trim() || editor.classifiedProfile.trim()) {
    const protection = emptyElement('protection')
    if (editor.aggregateProfile.trim()) { const aggregate = emptyElement('aggregate'); setLeaf(aggregate, 'profile', editor.aggregateProfile.trim()); protection.children.push(aggregate) }
    if (editor.classifiedProfile.trim()) {
      const classified = emptyElement('classified')
      setLeaf(classified, 'profile', editor.classifiedProfile.trim())
      const criteria = emptyElement('classification-criteria')
      setLeaf(criteria, 'address', editor.classificationAddress)
      classified.children.push(criteria)
      protection.children.push(classified)
    }
    entry.children.push(protection)
  }
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,63}$/.test(value) }

function DosAuditArchiveLink({ isEnglish, ruleName, auditComment }: { isEnglish: boolean; ruleName: string; auditComment: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const title = isEnglish ? `Audit Comment Archive for ${ruleName.trim() || 'New Rule'}` : `${ruleName.trim() || '新规则'}的审核备注存档`
  return (
    <>
      <button type="button" className="cwui-link" id="cw-dos-audit-comment-archive" onClick={() => setOpen(true)}>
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

export function ClassicDosProtectionPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<DosRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<DosEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/dos/rules`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'rulebase' }, { key: 'dos' }, { key: 'rules' }],
    [vsysName]
  )
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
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
          { key: 'schedule', path: `${base}/schedule`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'schedule' }] },
          { key: 'dosProfile', path: `${base}/profiles/dos-protection`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'dos-protection' }] },
          { key: 'logSetting', path: '/config/shared/log-settings/profiles', steps: [{ key: 'shared' }, { key: 'log-settings' }, { key: 'profiles' }] }
        ]
        const [result, ...optionResults] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
          ...optionSpecs.map((spec) => unwrap(window.pa.executeRawApi({ action: 'get', xpath: spec.path })).catch(emptyIfMissing))
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry, index) => readRow(entry, index + 1)))
        const nextOptions: Options = { zone: [], address: ['any'], service: ['any'], tag: [], schedule: [], aggregateProfiles: [], classifiedProfiles: [], logSetting: [] }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
          if (spec.key === 'zone') nextOptions.zone = names
          else if (spec.key === 'address') nextOptions.address = [...new Set([...nextOptions.address, ...names])]
          else if (spec.key === 'service') nextOptions.service = [...new Set([...nextOptions.service, ...names])]
          else if (spec.key === 'tag') nextOptions.tag = names
          else if (spec.key === 'schedule') nextOptions.schedule = names
          else if (spec.key === 'dosProfile') {
            const sorted = (typed: string[]): string[] => [...new Set(typed)].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
            const profiles = (tree?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            nextOptions.aggregateProfiles = sorted(profiles.filter((profile) => readText(profile, 'type') === 'aggregate').map((profile) => profile.attributes.name ?? ''))
            nextOptions.classifiedProfiles = sorted(profiles.filter((profile) => readText(profile, 'type') === 'classified').map((profile) => profile.attributes.name ?? ''))
          }
          else nextOptions.logSetting = names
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
    return entries.filter((row) => [row.name, row.description, row.groupTag, row.auditComment, row.tags.join(' '), row.from.join(' '), row.source.join(' '), row.sourceUser.join(' '), row.to.join(' '), row.destination.join(' '), row.service.join(' '), row.action, row.aggregateProfile, row.classifiedProfile, row.schedule, row.logSetting].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ ...EMPTY_EDITOR }); setDialogTab('general'); setFormError(''); setDirty(false) }
  const openEdit = (row: DosRow): void => { setEditor(toEditor(row)); setDialogTab('general'); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 63), entry: null })
    setDialogTab('general'); setFormError(''); setDirty(false)
  }
  const updateEditor = (patch: Partial<DosEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this DoS policy will be lost on close.' : '当前 DoS 保护策略的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter a DoS policy name.' : '请输入 DoS 保护策略名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A DoS policy with this name already exists.' : '已存在同名 DoS 保护策略。'); return }
    if (editor.groupTag.trim().length > 127) { setFormError(isEnglish ? 'Group tag must be 127 characters or fewer.' : '组标签最多 127 个字符。'); return }
    if (editor.auditComment.length > 256) { setFormError(isEnglish ? 'Audit comment must be 256 characters or fewer.' : '审核备注最多 256 个字符。'); return }
    if (editor.from.length === 0 || editor.to.length === 0) { setFormError(isEnglish ? 'Source/Destination Zone/Interface need at least one value.' : '源/目的区域/接口至少需要一个值。'); return }
    if (editor.from.includes('any') || editor.to.includes('any')) { setFormError(isEnglish ? 'DoS source/destination zone or interface cannot be any.' : 'DoS 源/目的区域或接口不能使用 any。'); return }
    if (editor.source.length === 0 || editor.destination.length === 0 || editor.service.length === 0) { setFormError(isEnglish ? 'Source/Destination and Service need at least one value.' : '源/目的和服务至少需要一个值。'); return }
    if (editor.action === 'protect' && !editor.aggregateProfile.trim() && !editor.classifiedProfile.trim()) { setFormError(isEnglish ? 'Protect action needs an aggregate or classified DoS profile.' : 'Protect 动作需要至少选择一个聚合或分类 DoS 配置文件。'); return }
    setSaving(true); setFormError('')
    try {
      const entry = applyRule(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `DoS policy “${name}” created (not yet committed).` : `已创建 DoS 保护策略“${name}”（尚未提交）。`) : (isEnglish ? `DoS policy “${name}” saved (not yet committed).` : `已保存 DoS 保护策略“${name}”（尚未提交）。`), 'success')
      setEditor(null); setDirty(false); setSelectedKeys([]); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const toggleSelected = async (disabled: boolean): Promise<void> => { if (offline || selectedRows.length === 0) return; try { for (const row of selectedRows) { const entry = cloneElement(row.entry); setBool(entry, 'disabled', disabled); await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) })) } notify(isEnglish ? `${selectedRows.length} DoS polic${selectedRows.length === 1 ? 'y' : 'ies'} ${disabled ? 'disabled' : 'enabled'} (not yet committed).` : `已${disabled ? '停用' : '启用'} ${selectedRows.length} 条 DoS 保护策略（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (toggleError) { notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error') } }
  const moveSelected = async (direction: 'up' | 'down'): Promise<void> => { if (offline || selectedRows.length !== 1) return; const row = selectedRows[0]; const currentIndex = entries.findIndex((item) => item.key === row.key); const target = entries[direction === 'up' ? currentIndex - 1 : currentIndex + 1]; if (currentIndex < 0 || !target) return; try { await unwrap(window.pa.executeRawApi({ action: 'move', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`, where: direction === 'up' ? 'before' : 'after', dst: target.name })); notify(isEnglish ? `Moved DoS policy “${row.name}” ${direction}.` : `已将 DoS 保护策略“${row.name}”${direction === 'up' ? '上移' : '下移'}。`, 'success'); setSelectedKeys([]); reload() } catch (moveError) { notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error') } }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete DoS Protection Policy' : '删除 DoS 保护策略', message: selectedRows.length === 1 ? (isEnglish ? `Delete DoS policy “${selectedRows[0].name}”?` : `确定删除 DoS 保护策略“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected DoS policies?` : `确定删除选中的 ${selectedRows.length} 条 DoS 保护策略吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], danger: true })
    if (!ok) return
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} DoS polic${selectedRows.length === 1 ? 'y' : 'ies'} deleted (not yet committed).` : `已删除 ${selectedRows.length} 条 DoS 保护策略（尚未提交）。`, 'success'); setSelectedKeys([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => { const header = ['Name', 'Tags', 'Source Zone/Interface', 'Source Address', 'Source User', 'Destination Zone/Interface', 'Destination Address', 'Service', 'Action', 'Aggregate', 'Classified', 'Schedule', 'Log Forwarding']; const lines = rows.map((row) => [row.name, row.tags.join('; '), row.from.join('; '), row.source.join('; '), row.sourceUser.join('; '), row.to.join('; '), row.destination.join('; '), row.service.join('; '), row.action, row.aggregateProfile, row.classifiedProfile, row.schedule, row.logSetting].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')); const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'dos-policies.csv'; anchor.click(); URL.revokeObjectURL(url) }

  const columns = [
    { key: 'index', label: '#', width: 40, render: (row: DosRow) => String(row.index) },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 140, render: (row: DosRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 100, render: (row: DosRow) => row.tags.join(', ') || '—' },
    { key: 'sourceZone', label: isEnglish ? 'ZONE/INTERFACE' : '区域/接口', width: 120, render: (row: DosRow) => row.from.join(', ') },
    { key: 'sourceAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: DosRow) => row.source.join(', ') },
    { key: 'sourceUser', label: isEnglish ? 'USER' : '用户', width: 100, render: (row: DosRow) => row.sourceUser.join(', ') },
    { key: 'destinationZone', label: isEnglish ? 'ZONE/INTERFACE' : '区域/接口', width: 120, render: (row: DosRow) => row.to.join(', ') },
    { key: 'destinationAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: DosRow) => row.destination.join(', ') },
    { key: 'service', label: isEnglish ? 'SERVICE' : '服务', width: 110, render: (row: DosRow) => row.service.join(', ') },
    { key: 'action', label: isEnglish ? 'ACTION' : '操作', width: 100, render: (row: DosRow) => row.action },
    { key: 'aggregate', label: 'AGGREGATE', width: 140, render: (row: DosRow) => row.aggregateProfile || '—' },
    { key: 'classified', label: 'CLASSIFIED', width: 140, render: (row: DosRow) => row.classifiedProfile || '—' },
    { key: 'schedule', label: isEnglish ? 'SCHEDULE' : '计划', width: 110, render: (row: DosRow) => row.schedule || '—' },
    { key: 'logSetting', label: isEnglish ? 'LOG FORWARDING' : '日志转发', width: 140, render: (row: DosRow) => row.logSetting || '—' }
  ]
  const groups = [
    { columns: columns.slice(0, 3) },
    { label: isEnglish ? 'Source' : '源', columns: columns.slice(3, 6) },
    { label: isEnglish ? 'Destination' : '目的', columns: columns.slice(6, 8) },
    { columns: columns.slice(8, 9) },
    { label: isEnglish ? 'Protection' : '保护', columns: columns.slice(9) }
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
    { key: 'options', label: isEnglish ? 'Option/Protection' : '选项/保护' }
  ]

  return (
    <div className="cwui-page cwui-dos-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：DoS 保护编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load DoS policies: ' : 'DoS 保护策略读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'DoS Rule' : 'DoS 规则'} isEnglish={isEnglish} className="cwui-policy-detail" onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={600}>
          <div className="cwui-dialog-tabs" role="tablist">
            {tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-dos-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '说明'}><textarea id="cw-dos-description" className="cwui-input cwui-textarea cwui-policy-description" value={editor.description} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}><CwTagSelect value={editor.tags} onChange={(tags) => updateEditor({ tags })} options={options.tag} isEnglish={isEnglish} inputId="cw-dos-tags-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Group Rules By Tag' : '按标记对规则分组'}>
                <select id="cw-dos-group-tag" className="cwui-select" value={editor.groupTag} onChange={(event) => updateEditor({ groupTag: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])].map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Audit Comment' : '审核备注'}><textarea id="cw-dos-audit-comment" className="cwui-input cwui-textarea cwui-policy-audit-comment" value={editor.auditComment} maxLength={256} spellCheck={false} onChange={(event) => updateEditor({ auditComment: event.target.value })} /></CwFormRow>
              <CwFormRow label=""><DosAuditArchiveLink isEnglish={isEnglish} ruleName={editor.name} auditComment={editor.auditComment} /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'source' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Type' : '类型'}>
                <select id="cw-dos-source-type" className="cwui-select" value={editor.fromType} onChange={(event) => updateEditor({ fromType: event.target.value as DirectionType })}>
                  <option value="zone">ZONE</option><option value="interface">INTERFACE</option>
                </select>
              </CwFormRow>
              <CwFormRow label={editor.fromType === 'zone' ? (isEnglish ? 'Source Zone' : '源区域') : (isEnglish ? 'Source Interface' : '源接口')}><CwTagInput value={editor.from} onChange={(from) => updateEditor({ from })} suggestions={editor.fromType === 'zone' ? options.zone : []} isEnglish={isEnglish} inputId="cw-dos-source-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}><CwTagInput value={editor.source} onChange={(source) => updateEditor({ source })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-dos-source-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-dos-negate-source" type="checkbox" checked={editor.negateSource} onChange={(event) => updateEditor({ negateSource: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source User' : '源用户'}><CwTagInput value={editor.sourceUser} onChange={(sourceUser) => updateEditor({ sourceUser })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-dos-source-user-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'destination' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Type' : '类型'}>
                <select id="cw-dos-destination-type" className="cwui-select" value={editor.toType} onChange={(event) => updateEditor({ toType: event.target.value as DirectionType })}>
                  <option value="zone">ZONE</option><option value="interface">INTERFACE</option>
                </select>
              </CwFormRow>
              <CwFormRow label={editor.toType === 'zone' ? (isEnglish ? 'Destination Zone' : '目的区域') : (isEnglish ? 'Destination Interface' : '目的接口')}><CwTagInput value={editor.to} onChange={(to) => updateEditor({ to })} suggestions={editor.toType === 'zone' ? options.zone : []} isEnglish={isEnglish} inputId="cw-dos-destination-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Address' : '目的地址'}><CwTagInput value={editor.destination} onChange={(destination) => updateEditor({ destination })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-dos-destination-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-dos-negate-destination" type="checkbox" checked={editor.negateDestination} onChange={(event) => updateEditor({ negateDestination: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'options' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Service' : '服务'}><CwTagInput value={editor.service} onChange={(service) => updateEditor({ service })} suggestions={options.service} isEnglish={isEnglish} inputId="cw-dos-service-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Action' : '操作'}>
                <select id="cw-dos-action" className="cwui-select" value={editor.action} onChange={(event) => updateEditor({ action: event.target.value as DoSProtection })}>
                  <option value="deny">Deny</option><option value="allow">Allow</option><option value="protect">Protect</option>
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Schedule' : '计划'}><input id="cw-dos-schedule" className="cwui-input" value={editor.schedule} list="cw-dos-schedule-list" spellCheck={false} onChange={(event) => updateEditor({ schedule: event.target.value })} /><datalist id="cw-dos-schedule-list">{options.schedule.map((name) => <option key={name} value={name} />)}</datalist></CwFormRow>
              <CwFormRow label={isEnglish ? 'Log Forwarding' : '日志转发'}>
                <select id="cw-dos-logsetting" className="cwui-select" value={editor.logSetting} onChange={(event) => updateEditor({ logSetting: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.logSetting ? [editor.logSetting] : []), ...options.logSetting])]
                    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
                    .map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Aggregate' : '聚合'}><select id="cw-dos-aggregate" className="cwui-select" value={editor.aggregateProfile} onChange={(event) => updateEditor({ aggregateProfile: event.target.value })}><option value="" />{[...new Set([...(editor.aggregateProfile ? [editor.aggregateProfile] : []), ...options.aggregateProfiles])].map((name) => <option key={name} value={name}>{name}</option>)}</select></CwFormRow>
              <CwFormRow label={isEnglish ? 'Classified Profile' : '分类配置文件'}><select id="cw-dos-classified" className="cwui-select" value={editor.classifiedProfile} onChange={(event) => updateEditor({ classifiedProfile: event.target.value })}><option value="" />{[...new Set([...(editor.classifiedProfile ? [editor.classifiedProfile] : []), ...options.classifiedProfiles])].map((name) => <option key={name} value={name}>{name}</option>)}</select></CwFormRow>
              <CwFormRow label={isEnglish ? 'Address' : '地址'}><select id="cw-dos-class-address" className="cwui-select" value={editor.classificationAddress} onChange={(event) => updateEditor({ classificationAddress: event.target.value })}><option value="source-ip-only">source-ip-only</option><option value="destination-ip-only">destination-ip-only</option><option value="src-dest-ip-both">src-dest-ip-both</option></select></CwFormRow>
              {editor.action === 'protect' && options.aggregateProfiles.length === 0 && options.classifiedProfiles.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No DoS profiles are configured under Objects > Security Profiles > DoS Protection. Protect action requires a profile.' : '尚未配置 DoS 配置文件（对象 > 安全配置文件 > DoS 保护）；Protect 动作需要配置文件。'}</div> : null}
              <CwFormRow label=""><label className="cwui-check"><input id="cw-dos-disabled" type="checkbox" checked={editor.disabled} onChange={(event) => updateEditor({ disabled: event.target.checked })} /><span>{isEnglish ? 'Disable this rule' : '停用此策略'}</span></label></CwFormRow>
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
