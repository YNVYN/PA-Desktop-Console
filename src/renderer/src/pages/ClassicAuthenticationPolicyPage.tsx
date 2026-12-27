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
  CwTagInput
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
type TabKey = 'general' | 'source' | 'destination' | 'service' | 'actions'
type AuthRuleRow = {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  from: string[]
  source: string[]
  sourceUser: string[]
  sourceHip: string[]
  to: string[]
  destination: string[]
  destinationHip: string[]
  service: string[]
  category: string[]
  enforcement: string
  bypass: boolean
  logSetting: string
  timeout: string
  logTimeout: boolean
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}
type AuthRuleEditor = {
  isNew: boolean
  originalName: string
  name: string
  tags: string[]
  description: string
  from: string[]
  source: string[]
  sourceUser: string[]
  sourceHip: string[]
  to: string[]
  destination: string[]
  destinationHip: string[]
  service: string[]
  category: string[]
  enforcement: string
  bypass: boolean
  logSetting: string
  timeout: string
  logTimeout: boolean
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  entry: XmlElement | null
}
type OptionKey = 'zone' | 'address' | 'service' | 'tag' | 'enforcement' | 'logSetting'
type Options = Record<OptionKey, string[]>
const EMPTY_OPTIONS: Options = { zone: ['any'], address: ['any'], service: ['any', 'service-http'], tag: [], enforcement: [], logSetting: [] }
const EMPTY_EDITOR: AuthRuleEditor = {
  isNew: true, originalName: '', name: '', tags: [], description: '', from: ['any'], source: ['any'], sourceUser: ['any'], sourceHip: ['any'], to: ['any'], destination: ['any'], destinationHip: ['any'], service: ['service-http'], category: ['any'], enforcement: '', bypass: false, logSetting: '', timeout: '60', logTimeout: false, disabled: false, negateSource: false, negateDestination: false, entry: null
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readMembers(entry: XmlElement, tag: string, fallback: string[]): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}
function readAuthRule(entry: XmlElement, index: number): AuthRuleRow {
  return {
    entry, key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    from: readMembers(entry, 'from', ['any']),
    source: readMembers(entry, 'source', ['any']),
    sourceUser: readMembers(entry, 'source-user', ['any']),
    sourceHip: readMembers(entry, 'source-hip', ['any']),
    to: readMembers(entry, 'to', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    destinationHip: readMembers(entry, 'destination-hip', ['any']),
    service: readMembers(entry, 'service', ['service-http']),
    category: readMembers(entry, 'category', ['any']),
    enforcement: readText(entry, 'authentication-enforcement'),
    bypass: readText(entry, 'bypass-web-proxy-authentication') === 'yes',
    logSetting: readText(entry, 'log-setting'),
    timeout: readText(entry, 'timeout', '60'),
    logTimeout: readText(entry, 'log-authentication-timeout') === 'yes',
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}
function toEditor(row: AuthRuleRow): AuthRuleEditor {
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
function applyAuthRule(editor: AuthRuleEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  const bypass = editor.bypass
  setMembers(entry, 'from', bypass ? ['any'] : editor.from.length > 0 ? editor.from : ['any'])
  setMembers(entry, 'to', bypass ? ['any'] : editor.to.length > 0 ? editor.to : ['any'])
  setMembers(entry, 'source', bypass ? ['any'] : editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'destination', bypass ? ['any'] : editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'source-user', bypass ? ['any'] : editor.sourceUser.length > 0 ? editor.sourceUser : ['any'])
  setMembers(entry, 'source-hip', bypass ? ['any'] : editor.sourceHip.length > 0 ? editor.sourceHip : ['any'])
  setMembers(entry, 'destination-hip', bypass ? ['any'] : editor.destinationHip.length > 0 ? editor.destinationHip : ['any'])
  setMembers(entry, 'service', bypass ? ['any'] : editor.service.length > 0 ? editor.service : ['service-http'])
  setMembers(entry, 'category', bypass ? editor.category : editor.category.length > 0 ? editor.category : ['any'])
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'authentication-enforcement', bypass ? '' : editor.enforcement)
  setLeaf(entry, 'timeout', editor.timeout.trim())
  setLeaf(entry, 'log-setting', editor.logSetting.trim())
  setBool(entry, 'bypass-web-proxy-authentication', bypass)
  setBool(entry, 'log-authentication-timeout', editor.logTimeout)
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', bypass ? false : editor.negateDestination)
  return entry
}
function validName(value: string): boolean { return /^[A-Za-z0-9._-]{1,63}$/.test(value) }

export function ClassicAuthenticationPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<AuthRuleRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<AuthRuleEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/authentication/rules`
  const steps: PathStep[] = useMemo(
    () => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'rulebase' }, { key: 'authentication' }, { key: 'rules' }],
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
          { key: 'enforcement', path: `${base}/authentication-object`, steps: [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'authentication-object' }] },
          { key: 'logSetting', path: '/config/shared/log-settings/profiles', steps: [{ key: 'shared' }, { key: 'log-settings' }, { key: 'profiles' }] }
        ]
        const [result, ...optionResults] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
          ...optionSpecs.map((spec) => unwrap(window.pa.executeRawApi({ action: 'get', xpath: spec.path })).catch(emptyIfMissing))
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((entry, index) => readAuthRule(entry, index + 1)))
        const nextOptions: Options = { zone: ['any'], address: ['any'], service: ['any', 'service-http'], tag: [], enforcement: [], logSetting: [] }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
          if (spec.key === 'enforcement') nextOptions.enforcement = names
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
    return entries.filter((row) => [row.name, row.description, row.tags.join(' '), row.from.join(' '), row.source.join(' '), row.sourceUser.join(' '), row.sourceHip.join(' '), row.to.join(' '), row.destination.join(' '), row.destinationHip.join(' '), row.service.join(' '), row.category.join(' '), row.enforcement, row.logSetting, row.timeout].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => { setEditor({ ...EMPTY_EDITOR }); setDialogTab('general'); setFormError(''); setDirty(false) }
  const openEdit = (row: AuthRuleRow): void => { setEditor(toEditor(row)); setDialogTab('general'); setFormError(''); setDirty(false) }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 63), entry: null })
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<AuthRuleEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({ title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？', message: isEnglish ? 'Changes to this authentication policy will be lost on close.' : '当前认证策略的修改尚未保存，关闭后会丢失。', confirmLabel: isEnglish ? 'Discard' : '放弃修改', danger: true })
      if (!ok) return
    }
    setEditor(null); setDirty(false); setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an authentication policy name.' : '请输入认证策略名称。'); return }
    if (!validName(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An authentication policy with this name already exists.' : '已存在同名认证策略。'); return }
    if (editor.from.length === 0 || editor.to.length === 0 || editor.source.length === 0 || editor.destination.length === 0 || editor.service.length === 0) { setFormError(isEnglish ? 'Source/Destination Zone, Address and Service need at least one value.' : '源/目的区域、地址和服务至少需要一个值。'); return }
    if (!/^\d+$/.test(editor.timeout) || Number(editor.timeout) < 1 || Number(editor.timeout) > 1440) { setFormError(isEnglish ? 'Timeout must be between 1 and 1440 minutes.' : '超时时间必须在 1–1440 分钟之间。'); return }
    if (!editor.bypass && !editor.enforcement.trim()) { setFormError(isEnglish ? 'Select an authentication enforcement object, or enable bypass.' : '请选择认证强制对象，或启用绕过 Web 代理认证。'); return }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyAuthRule(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Authentication policy “${name}” created (not yet committed).` : `已创建认证策略“${name}”（尚未提交）。`) : (isEnglish ? `Authentication policy “${name}” saved (not yet committed).` : `已保存认证策略“${name}”（尚未提交）。`), 'success')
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
      notify(isEnglish ? `${selectedRows.length} authentication polic${selectedRows.length === 1 ? 'y' : 'ies'} ${disabled ? 'disabled' : 'enabled'} (not yet committed).` : `已${disabled ? '停用' : '启用'} ${selectedRows.length} 条认证策略（尚未提交）。`, 'success')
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
      notify(isEnglish ? `Moved authentication policy “${row.name}” ${direction}.` : `已将认证策略“${row.name}”${direction === 'up' ? '上移' : '下移'}。`, 'success')
      setSelectedKeys([]); reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Authentication Policy' : '删除认证策略',
      message: selectedRows.length === 1 ? (isEnglish ? `Delete authentication policy “${selectedRows[0].name}”?` : `确定删除认证策略“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected authentication policies?` : `确定删除选中的 ${selectedRows.length} 条认证策略吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.'] : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${selectedRows.length} authentication polic${selectedRows.length === 1 ? 'y' : 'ies'} deleted (not yet committed).` : `已删除 ${selectedRows.length} 条认证策略（尚未提交）。`, 'success')
      setSelectedKeys([]); reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Tags', 'Source Zone', 'Source Address', 'Source User', 'Source Device', 'Destination Zone', 'Destination Address', 'Destination Device', 'Service', 'URL Category', 'Authentication Enforcement', 'Bypass Web Proxy Authentication', 'Log Settings', 'Timeout', 'Log Authentication Timeouts']
    const lines = rows.map((row) => [row.name, row.tags.join('; '), row.from.join('; '), row.source.join('; '), row.sourceUser.join('; '), row.sourceHip.join('; '), row.to.join('; '), row.destination.join('; '), row.destinationHip.join('; '), row.service.join('; '), row.category.join('; '), row.enforcement, row.bypass ? 'yes' : 'no', row.logSetting, row.timeout, row.logTimeout ? 'yes' : 'no'].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'authentication-policies.csv'; anchor.click(); URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'index', label: '#', width: 40, render: (row: AuthRuleRow) => String(row.index) },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 140, render: (row: AuthRuleRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 100, render: (row: AuthRuleRow) => row.tags.join(', ') || '—' },
    { key: 'sourceZone', label: isEnglish ? 'ZONE' : '区域', width: 100, render: (row: AuthRuleRow) => row.from.join(', ') },
    { key: 'sourceAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: AuthRuleRow) => row.source.join(', ') },
    { key: 'sourceUser', label: isEnglish ? 'USER' : '用户', width: 100, render: (row: AuthRuleRow) => row.sourceUser.join(', ') },
    { key: 'sourceDevice', label: isEnglish ? 'DEVICE' : '设备', width: 100, render: (row: AuthRuleRow) => row.sourceHip.join(', ') },
    { key: 'destinationZone', label: isEnglish ? 'ZONE' : '区域', width: 100, render: (row: AuthRuleRow) => row.to.join(', ') },
    { key: 'destinationAddress', label: isEnglish ? 'ADDRESS' : '地址', width: 120, render: (row: AuthRuleRow) => row.destination.join(', ') },
    { key: 'destinationDevice', label: isEnglish ? 'DEVICE' : '设备', width: 100, render: (row: AuthRuleRow) => row.destinationHip.join(', ') },
    { key: 'service', label: isEnglish ? 'SERVICE' : '服务', width: 120, render: (row: AuthRuleRow) => row.service.join(', ') },
    { key: 'enforcement', label: isEnglish ? 'AUTHENTICATION ENFORCEMENT' : '认证强制', width: 170, render: (row: AuthRuleRow) => row.enforcement || '—' },
    { key: 'bypass', label: isEnglish ? 'BYPASS WEB PROXY AUTHENTICATION' : '绕过 Web 代理认证', width: 170, render: (row: AuthRuleRow) => row.bypass ? 'yes' : 'no' },
    { key: 'logSetting', label: isEnglish ? 'LOG SETTINGS' : '日志设置', width: 140, render: (row: AuthRuleRow) => row.logSetting || '—' }
  ]
  const groups = [
    { columns: columns.slice(0, 3) },
    { label: isEnglish ? 'Source' : '源', columns: columns.slice(3, 7) },
    { label: isEnglish ? 'Destination' : '目的', columns: columns.slice(7, 10) },
    { columns: columns.slice(10) }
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
    { key: 'actions', label: isEnglish ? 'Actions' : '操作' }
  ]

  return (
    <div className="cwui-page cwui-authpolicy-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：认证策略编辑已禁用。'}</div> : null}
      {error ? (<div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load authentication policies: ' : '认证策略读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div>) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Authentication Policy Rule' : '认证策略规则'} isEnglish={isEnglish} onCancel={() => void requestClose()} onConfirm={() => void save()} confirmDisabled={okDisabled} width={800}>
          <div className="cwui-dialog-tabs" role="tablist">
            {tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-authpol-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-authpol-description" className="cwui-input" value={editor.description} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}><CwTagInput value={editor.tags} onChange={(tags) => updateEditor({ tags })} suggestions={options.tag} isEnglish={isEnglish} inputId="cw-authpol-tags-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-authpol-bypass" type="checkbox" checked={editor.bypass} onChange={(event) => updateEditor({ bypass: event.target.checked })} /><span>{isEnglish ? 'Bypass Web Proxy Authentication' : '绕过 Web 代理认证'}</span></label></CwFormRow>
              <div className="cwui-form-note">{isEnglish ? 'This setting enables configuration of Authentication Bypass policy for Explicit Proxy.' : '此设置用于配置显式代理的认证绕过策略。'}</div>
            </div>
          ) : null}
          {dialogTab === 'source' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Source Zone' : '源区域'}><CwTagInput value={editor.from} onChange={(from) => updateEditor({ from })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-authpol-source-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}><CwTagInput value={editor.source} onChange={(source) => updateEditor({ source })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-authpol-source-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-authpol-negate-source" type="checkbox" checked={editor.negateSource} onChange={(event) => updateEditor({ negateSource: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source User' : '源用户'}><CwTagInput value={editor.sourceUser} onChange={(sourceUser) => updateEditor({ sourceUser })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-authpol-source-user-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Device' : '源设备'}><CwTagInput value={editor.sourceHip} onChange={(sourceHip) => updateEditor({ sourceHip })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-authpol-source-device-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'destination' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Destination Zone' : '目的区域'}><CwTagInput value={editor.to} onChange={(to) => updateEditor({ to })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-authpol-destination-zone-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Address' : '目的地址'}><CwTagInput value={editor.destination} onChange={(destination) => updateEditor({ destination })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-authpol-destination-address-input" /></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-authpol-negate-destination" type="checkbox" checked={editor.negateDestination} onChange={(event) => updateEditor({ negateDestination: event.target.checked })} /><span>{isEnglish ? 'Negate' : '取反'}</span></label></CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Device' : '目的设备'}><CwTagInput value={editor.destinationHip} onChange={(destinationHip) => updateEditor({ destinationHip })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-authpol-destination-device-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'service' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Service' : '服务'}><CwTagInput value={editor.service} onChange={(service) => updateEditor({ service })} suggestions={options.service} isEnglish={isEnglish} inputId="cw-authpol-service-input" /></CwFormRow>
              <CwFormRow label={isEnglish ? 'URL Category' : 'URL 类别'}><CwTagInput value={editor.category} onChange={(category) => updateEditor({ category })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-authpol-category-input" /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'actions' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Authentication Enforcement' : '认证强制'}>
                <select id="cw-authpol-enforcement" className="cwui-select" value={editor.enforcement} onChange={(event) => updateEditor({ enforcement: event.target.value })}>
                  <option value="" />
                  {[...new Set([...(editor.enforcement ? [editor.enforcement] : []), ...options.enforcement])].map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Timeout (min)' : '超时（分钟）'}><input id="cw-authpol-timeout" className={`cwui-input ${!/^\d+$/.test(editor.timeout) || Number(editor.timeout) < 1 || Number(editor.timeout) > 1440 ? 'is-invalid' : ''}`} value={editor.timeout} spellCheck={false} onChange={(event) => updateEditor({ timeout: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Log Forwarding' : '日志转发'}>
                <select id="cw-authpol-logsetting" className="cwui-select" value={editor.logSetting} onChange={(event) => updateEditor({ logSetting: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.logSetting ? [editor.logSetting] : []), ...options.logSetting])]
                    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
                    .map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-authpol-logtimeout" type="checkbox" checked={editor.logTimeout} onChange={(event) => updateEditor({ logTimeout: event.target.checked })} /><span>{isEnglish ? 'Log Authentication Timeouts' : '记录认证超时'}</span></label></CwFormRow>
              <CwFormRow label=""><label className="cwui-check"><input id="cw-authpol-disabled" type="checkbox" checked={editor.disabled} onChange={(event) => updateEditor({ disabled: event.target.checked })} /><span>{isEnglish ? 'Disable this rule' : '停用此策略'}</span></label></CwFormRow>
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
