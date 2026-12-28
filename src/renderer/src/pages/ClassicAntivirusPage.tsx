import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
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
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicSecurityProfileDetail.css'

const DEVICE_NAME = 'localhost.localdomain'
const KNOWN_DECODERS = ['smtp', 'smb', 'pop3', 'imap', 'http2', 'http', 'ftp']
const ACTION_OPTIONS = [
  { value: 'default', label: '默认（按签名/平台）', en: 'Default (per signature/platform)' },
  { value: 'allow', label: '允许', en: 'Allow' },
  { value: 'alert', label: '仅告警', en: 'Alert' },
  { value: 'drop', label: '丢弃', en: 'Drop' },
  { value: 'reset-client', label: '重置客户端', en: 'Reset Client' },
  { value: 'reset-server', label: '重置服务端', en: 'Reset Server' },
  { value: 'reset-both', label: '双向重置', en: 'Reset Both' }
]
const MLAV_ACTIONS = [
  { value: 'enable', label: '启用', en: 'Enable' },
  { value: 'enable(alert-only)', label: '启用（仅告警）', en: 'Enable (Alert Only)' },
  { value: 'disable', label: '禁用', en: 'Disable' }
]

interface DecoderRule {
  key: string
  name: string
  action: string
  wildfireAction: string
  mlavAction: string
  original?: XmlElement
}
interface ApplicationRule {
  key: string
  name: string
  action: string
  original?: XmlElement
}
interface MlavModel {
  key: string
  name: string
  action: string
  original?: XmlElement
}
interface MlavException {
  key: string
  name: string
  filename: string
  description: string
  original?: XmlElement
}
interface AvEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  packetCapture: boolean
  wfrtHoldMode: boolean
  decoders: DecoderRule[]
  applications: ApplicationRule[]
  threatExceptions: string[]
  mlavModels: MlavModel[]
  mlavExceptions: MlavException[]
  entry: XmlElement | null
}
type AvTab = 'action' | 'signatures' | 'inline'
interface AvListRow {
  key: string
  kind: 'profile' | 'decoder' | 'application' | 'model'
  name: string
  location: string
  packetCapture: boolean
  holdMode: boolean
  protocol: string
  signatureAction: string
  wildfireSignatureAction: string
  wildfireInlineMlAction: string
  application: string
  action: string
  model: string
  actionSetting: string
  signatureExceptions: string
  wildfireInlineMlExceptions: string
  profileName: string
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}
function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}
function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}
function nextKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}
function actionLabel(value: string, isEnglish: boolean): string {
  const option = ACTION_OPTIONS.find((item) => item.value === value)
  return option ? (isEnglish ? option.en : option.label) : value
}
function mlavActionLabel(value: string, isEnglish: boolean): string {
  const option = MLAV_ACTIONS.find((item) => item.value === value)
  return option ? (isEnglish ? option.en : option.label) : value
}
function newDecoder(name = ''): DecoderRule {
  return { key: nextKey(), name, action: 'default', wildfireAction: 'default', mlavAction: 'default' }
}
function defaultDecoders(): DecoderRule[] {
  return KNOWN_DECODERS.map((name) => newDecoder(name))
}
function defaultEditor(): AvEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    description: '',
    packetCapture: false,
    wfrtHoldMode: false,
    decoders: defaultDecoders(),
    applications: [],
    threatExceptions: [],
    mlavModels: [],
    mlavExceptions: [],
    entry: null
  }
}
function readRules(entry: XmlElement): Pick<AvEditor, 'decoders' | 'applications' | 'threatExceptions' | 'mlavModels' | 'mlavExceptions'> {
  const decoderNode = childOf(entry, 'decoder')
  const applicationNode = childOf(entry, 'application')
  const threatNode = childOf(entry, 'threat-exception')
  const modelNode = childOf(entry, 'mlav-engine-filebased-enabled')
  const exceptionNode = childOf(entry, 'mlav-exception')
  return {
    decoders: (decoderNode?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child) => ({
        key: nextKey(),
        name: child.attributes.name ?? '',
        action: readText(child, 'action') || 'default',
        wildfireAction: readText(child, 'wildfire-action') || 'default',
        mlavAction: readText(child, 'mlav-action') || 'default',
        original: cloneElement(child)
      })),
    applications: (applicationNode?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child) => ({
        key: nextKey(),
        name: child.attributes.name ?? '',
        action: readText(child, 'action') || 'default',
        original: cloneElement(child)
      })),
    threatExceptions: (threatNode?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child) => child.attributes.name ?? ''),
    mlavModels: (modelNode?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child) => ({
        key: nextKey(),
        name: child.attributes.name ?? '',
        action: readText(child, 'mlav-policy-action') || 'enable',
        original: cloneElement(child)
      })),
    mlavExceptions: (exceptionNode?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child) => ({
        key: nextKey(),
        name: child.attributes.name ?? '',
        filename: readText(child, 'filename'),
        description: readText(child, 'description'),
        original: cloneElement(child)
      }))
  }
}
function buildDecoder(rule: DecoderRule): XmlElement {
  const entry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name })
  entry.attributes.name = rule.name
  setText(entry, 'action', rule.action)
  setText(entry, 'wildfire-action', rule.wildfireAction)
  setText(entry, 'mlav-action', rule.mlavAction)
  return entry
}
function buildApplication(rule: ApplicationRule): XmlElement {
  const entry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name })
  entry.attributes.name = rule.name
  setText(entry, 'action', rule.action)
  return entry
}
function buildMlavModel(model: MlavModel): XmlElement {
  const entry = model.original ? cloneElement(model.original) : emptyElement('entry', { name: model.name })
  entry.attributes.name = model.name
  setText(entry, 'mlav-policy-action', model.action)
  return entry
}
function buildMlavException(exception: MlavException): XmlElement {
  const entry = exception.original ? cloneElement(exception.original) : emptyElement('entry', { name: exception.name })
  entry.attributes.name = exception.name
  setText(entry, 'filename', exception.filename)
  setText(entry, 'description', exception.description)
  return entry
}
function applyEditor(editor: AvEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())
  if (editor.packetCapture) setText(entry, 'packet-capture', 'yes')
  else removeChildren(entry, 'packet-capture')
  if (editor.wfrtHoldMode) setText(entry, 'wfrt-hold-mode', 'yes')
  else removeChildren(entry, 'wfrt-hold-mode')
  removeChildren(entry, 'decoder')
  if (editor.decoders.length > 0) {
    const node = emptyElement('decoder')
    node.children = editor.decoders.map(buildDecoder)
    entry.children.push(node)
  }
  removeChildren(entry, 'application')
  if (editor.applications.length > 0) {
    const node = emptyElement('application')
    node.children = editor.applications.map(buildApplication)
    entry.children.push(node)
  }
  removeChildren(entry, 'threat-exception')
  if (editor.threatExceptions.length > 0) {
    const node = emptyElement('threat-exception')
    node.children = editor.threatExceptions.map((id) => emptyElement('entry', { name: id }))
    entry.children.push(node)
  }
  removeChildren(entry, 'mlav-engine-filebased-enabled')
  if (editor.mlavModels.length > 0) {
    const node = emptyElement('mlav-engine-filebased-enabled')
    node.children = editor.mlavModels.map(buildMlavModel)
    entry.children.push(node)
  }
  removeChildren(entry, 'mlav-exception')
  if (editor.mlavExceptions.length > 0) {
    const node = emptyElement('mlav-exception')
    node.children = editor.mlavExceptions.map(buildMlavException)
    entry.children.push(node)
  }
  return entry
}

export function ClassicAntivirusPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const setupVsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: setupVsys }, { key: 'profiles' }, { key: 'virus' }], [setupVsys])
  const baseXPath = useMemo(() => `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${setupVsys}']/profiles/virus`, [setupVsys])
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<AvEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<AvTab>('action')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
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
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps])

  const profiles = useMemo(() => [...entries]
    .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    .map((entry) => {
      const rules = readRules(entry)
      return { entry, name: entry.attributes.name ?? '', rules }
    }), [entries])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return profiles
    return profiles.filter((profile) => {
      const text = [
        profile.name,
        readText(profile.entry, 'description'),
        ...profile.rules.decoders.map((item) => item.name),
        ...profile.rules.applications.map((item) => item.name),
        ...profile.rules.mlavModels.map((item) => item.name),
        ...profile.rules.threatExceptions,
        ...profile.rules.mlavExceptions.map((item) => item.name)
      ].join(' ').toLowerCase()
      return text.includes(needle)
    })
  }, [profiles, query])

  const rows = useMemo<AvListRow[]>(() => {
    const out: AvListRow[] = []
    const blank = {
      location: '',
      packetCapture: false,
      holdMode: false,
      protocol: '',
      signatureAction: '',
      wildfireSignatureAction: '',
      wildfireInlineMlAction: '',
      application: '',
      action: '',
      model: '',
      actionSetting: '',
      signatureExceptions: '',
      wildfireInlineMlExceptions: ''
    }
    for (const profile of filtered) {
      const name = profile.name
      const base = { ...blank, profileName: name, location: setupVsys }
      out.push({
        ...base,
        key: name,
        kind: 'profile',
        name,
        packetCapture: readText(profile.entry, 'packet-capture') === 'yes',
        holdMode: readText(profile.entry, 'wfrt-hold-mode') === 'yes',
        signatureExceptions: String(profile.rules.threatExceptions.length),
        wildfireInlineMlExceptions: String(profile.rules.mlavExceptions.length)
      })
      profile.rules.decoders.forEach((item, index) => out.push({
        ...base,
        key: `${name}:decoder:${index}:${item.name}`,
        kind: 'decoder',
        name: '',
        protocol: item.name,
        signatureAction: actionLabel(item.action, isEnglish),
        wildfireSignatureAction: actionLabel(item.wildfireAction, isEnglish),
        wildfireInlineMlAction: actionLabel(item.mlavAction, isEnglish)
      }))
      profile.rules.applications.forEach((item, index) => out.push({
        ...base,
        key: `${name}:application:${index}:${item.name}`,
        kind: 'application',
        name: '',
        application: item.name,
        action: actionLabel(item.action, isEnglish)
      }))
      profile.rules.mlavModels.forEach((item, index) => out.push({
        ...base,
        key: `${name}:model:${index}:${item.name}`,
        kind: 'model',
        name: '',
        model: item.name,
        actionSetting: mlavActionLabel(item.action, isEnglish)
      }))
    }
    return out
  }, [filtered, isEnglish, setupVsys])

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 150, render: (row: AvListRow) => row.kind === 'profile'
      ? <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.name) }}>{row.name}</button>
      : null },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 100, render: (row: AvListRow) => row.kind === 'profile' ? row.location : '' },
    { key: 'packetCapture', label: isEnglish ? 'PACKET CAPTURE' : '数据包捕获', width: 105, render: (row: AvListRow) => row.kind === 'profile' ? (row.packetCapture ? 'yes' : '') : '' },
    { key: 'holdMode', label: isEnglish ? 'HOLD MODE' : 'Hold 模式', width: 95, render: (row: AvListRow) => row.kind === 'profile' ? (row.holdMode ? 'yes' : '') : '' },
    { key: 'protocol', label: 'PROTOCOL', width: 95, render: (row: AvListRow) => row.protocol },
    { key: 'signatureAction', label: isEnglish ? 'SIGNATURE ACTION' : '签名动作', width: 150, render: (row: AvListRow) => row.signatureAction },
    { key: 'wildfireSignatureAction', label: isEnglish ? 'WILDFIRE SIGNATURE ACTION' : 'WildFire 签名动作', width: 165, render: (row: AvListRow) => row.wildfireSignatureAction },
    { key: 'wildfireInlineMlAction', label: isEnglish ? 'WILDFIRE INLINE ML ACTION' : 'WildFire 内联 ML 动作', width: 165, render: (row: AvListRow) => row.wildfireInlineMlAction },
    { key: 'application', label: isEnglish ? 'APPLICATION' : '应用程序', width: 135, render: (row: AvListRow) => row.application },
    { key: 'action', label: isEnglish ? 'ACTION' : '动作', width: 140, render: (row: AvListRow) => row.action },
    { key: 'model', label: isEnglish ? 'MODEL' : '模型', width: 145, render: (row: AvListRow) => row.model },
    { key: 'actionSetting', label: isEnglish ? 'ACTION SETTING' : '动作设置', width: 155, render: (row: AvListRow) => row.actionSetting },
    { key: 'signatureExceptions', label: isEnglish ? 'SIGNATURE EXCEPTIONS' : '签名例外', width: 120, render: (row: AvListRow) => row.signatureExceptions },
    { key: 'wildfireInlineMlExceptions', label: isEnglish ? 'WILDFIRE INLINE ML EXCEPTIONS' : 'WildFire 内联 ML 例外', width: 150, render: (row: AvListRow) => row.wildfireInlineMlExceptions }
  ]
  const groups = [
    { columns: columns.slice(0, 4) },
    { label: isEnglish ? 'Decoders' : '解码器', columns: columns.slice(4, 8) },
    { label: isEnglish ? 'Application Exceptions' : '应用例外', columns: columns.slice(8, 10) },
    { label: isEnglish ? 'WildFire Inline ML' : 'WildFire 内联 ML', columns: columns.slice(10, 12) },
    { columns: columns.slice(12, 14) }
  ]

  const openCreate = (): void => {
    setEditor(defaultEditor())
    setDialogTab('action')
    setFormError('')
  }
  const openEdit = (name: string): void => {
    const entry = entries.find((item) => (item.attributes.name ?? '') === name)
    if (!entry) return
    const rules = readRules(entry)
    setEditor({
      isNew: false,
      originalName: name,
      name,
      description: readText(entry, 'description'),
      packetCapture: readText(entry, 'packet-capture') === 'yes',
      wfrtHoldMode: readText(entry, 'wfrt-hold-mode') === 'yes',
      ...rules,
      entry: cloneElement(entry)
    })
    setDialogTab('action')
    setFormError('')
  }
  const cloneSelected = (): void => {
    if (selectedKeys.length !== 1) return
    const entry = entries.find((item) => (item.attributes.name ?? '') === selectedKeys[0])
    if (!entry) return
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? ''), 31)
    const rules = readRules(entry)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      description: readText(entry, 'description'),
      packetCapture: readText(entry, 'packet-capture') === 'yes',
      wfrtHoldMode: readText(entry, 'wfrt-hold-mode') === 'yes',
      ...rules,
      entry: null
    })
    setDialogTab('action')
    setFormError('')
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedKeys.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Antivirus Profile' : '删除防病毒配置文件',
      message: selectedKeys.length === 1 ? (isEnglish ? `Delete antivirus profile “${selectedKeys[0]}”?` : `确定删除防病毒配置文件“${selectedKeys[0]}”吗？`) : (isEnglish ? `Delete ${selectedKeys.length} antivirus profiles?` : `确定删除选中的 ${selectedKeys.length} 个防病毒配置文件吗？`),
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security policies or profile groups referencing this profile may be affected.'] : ['删除会写入候选配置，提交后生效。', '引用此配置文件的策略或配置文件组可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const name of selectedKeys) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? 'Antivirus profile deleted (not yet committed).' : '防病毒配置文件已删除（尚未提交）。', 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(messageOf(deleteError), 'error')
    }
  }
  const updateEditor = (patch: Partial<AvEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (!editor || saving) return
    const ok = await confirm({
      title: isEnglish ? 'Discard changes?' : '放弃修改？',
      message: isEnglish ? 'Close this Antivirus Profile without saving?' : '放弃保存并关闭防病毒配置文件？',
      confirmLabel: isEnglish ? 'Discard' : '放弃',
      danger: true
    })
    if (ok) setEditor(null)
  }
  const save = async (): Promise<void> => {
    if (!editor || offline || saving) return
    const name = editor.name.trim()
    if (!/^[a-zA-Z0-9._-]{1,31}$/.test(name)) return setFormError(isEnglish ? 'Profile name must be 1–31 letters, digits, dots, underscores or hyphens.' : '配置文件名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
    if (editor.isNew && entries.some((item) => (item.attributes.name ?? '').toLowerCase() === name.toLowerCase())) return setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。')
    if (editor.description.trim().length > 255) return setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。')
    const decoderNames = new Set<string>()
    for (const item of editor.decoders) {
      if (!item.name || decoderNames.has(item.name)) return setFormError(isEnglish ? 'Decoder entries must have unique names.' : '解码器名称必须非空且不重复。')
      decoderNames.add(item.name)
      if (!ACTION_OPTIONS.some((option) => option.value === item.action) || !ACTION_OPTIONS.some((option) => option.value === item.wildfireAction) || !MLAV_ACTIONS.some((option) => option.value === item.mlavAction)) return setFormError(isEnglish ? 'An action in the decoder entries is invalid.' : '解码器条目中存在无效动作。')
    }
    const appNames = new Set<string>()
    for (const item of editor.applications) {
      if (!item.name || appNames.has(item.name)) return setFormError(isEnglish ? 'Application entries must have unique names.' : '应用名称必须非空且不重复。')
      appNames.add(item.name)
      if (!ACTION_OPTIONS.some((option) => option.value === item.action)) return setFormError(isEnglish ? 'An action in the application exceptions is invalid.' : '应用例外中存在无效动作。')
    }
    const sigIds = new Set<string>()
    for (const id of editor.threatExceptions) {
      if (!/^\d+$/.test(id) || sigIds.has(id)) return setFormError(isEnglish ? 'Signature exceptions must be unique numeric threat IDs.' : '签名例外必须是唯一数字威胁 ID。')
      sigIds.add(id)
    }
    const modelNames = new Set<string>()
    for (const item of editor.mlavModels) {
      if (!item.name || modelNames.has(item.name)) return setFormError(isEnglish ? 'Inline ML model names must be non-empty and unique.' : '内联 ML 模型名称必须非空且不重复。')
      modelNames.add(item.name)
      if (!MLAV_ACTIONS.some((option) => option.value === item.action)) return setFormError(isEnglish ? 'An Inline ML model action is invalid.' : '内联 ML 模型动作无效。')
    }
    const exceptionNames = new Set<string>()
    for (const item of editor.mlavExceptions) {
      if (!item.name || exceptionNames.has(item.name)) return setFormError(isEnglish ? 'Inline ML exception IDs must be non-empty and unique.' : '内联 ML 例外 ID 必须非空且不重复。')
      exceptionNames.add(item.name)
    }
    setSaving(true)
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `Antivirus profile “${name}” created (not yet committed).` : `已创建防病毒配置文件“${name}”（尚未提交）。`) : (isEnglish ? `Antivirus profile “${name}” saved (not yet committed).` : `已保存防病毒配置文件“${name}”（尚未提交）。`), 'success')
      setEditor(null)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }
  const exportCsv = (): void => {
    const header = [isEnglish ? 'Name' : '名称', 'Location', 'Packet Capture', 'Hold Mode', 'Protocol', 'Signature Action', 'WildFire Signature Action', 'WildFire Inline ML Action', 'Application', 'Action', 'Model', 'Action Setting', 'Signature Exceptions', 'WildFire Inline ML Exceptions']
    const lines = rows.map((row) => [row.name, row.location, row.packetCapture ? 'yes' : '', row.holdMode ? 'yes' : '', row.protocol, row.signatureAction, row.wildfireSignatureAction, row.wildfireInlineMlAction, row.application, row.action, row.model, row.actionSetting, row.signatureExceptions, row.wildfireInlineMlExceptions].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'antivirus-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }
  const editorRules = editor
  const dialog = editor && editorRules ? (
    <CwDialog
      title={isEnglish ? 'Antivirus Profile' : '防病毒配置文件'}
      isEnglish={isEnglish}
      onCancel={() => void requestClose()}
      onConfirm={() => void save()}
      confirmDisabled={saving || offline}
      confirmLabel={isEnglish ? 'OK' : '确定'}
      width={900}
      className="cwui-sp-dialog"
    >
      <CwFormRow label={isEnglish ? 'Name' : '名称'}>
        <input id="cw-sp-av-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Description' : '描述'}>
        <input id="cw-sp-av-description" className="cwui-input" value={editor.description} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
      </CwFormRow>
      <div className="cwui-dialog-tabs" role="tablist">
        {([
          { key: 'action', en: 'Action', zh: '动作' },
          { key: 'signatures', en: 'Signature Exceptions', zh: '签名例外' },
          { key: 'inline', en: 'WildFire Inline ML', zh: 'WildFire 内联 ML' }
        ] as Array<{ key: AvTab; en: string; zh: string }>).map((tab) => (
          <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{isEnglish ? tab.en : tab.zh}</button>
        ))}
      </div>
      <div className="cwui-sp-dialog-body">
        {dialogTab === 'action' ? (
          <>
            <div className="cwui-sp-check-row">
              <label className="cwui-check"><input id="cw-sp-av-packet-capture" type="checkbox" checked={editor.packetCapture} onChange={(event) => updateEditor({ packetCapture: event.target.checked })} /><span>{isEnglish ? 'Enable Packet Capture' : '启用数据包捕获'}</span></label>
              <label className="cwui-check"><input id="cw-sp-av-hold-mode" type="checkbox" checked={editor.wfrtHoldMode} onChange={(event) => updateEditor({ wfrtHoldMode: event.target.checked })} /><span>{isEnglish ? 'Hold for WildFire Real Time Signature Look Up' : '为 WildFire 实时签名查找保留'}</span></label>
            </div>
            <fieldset className="cwui-fieldset cwui-sp-fieldset">
              <legend>{isEnglish ? 'Decoders' : '解码器'}</legend>
              <div className="cwui-sp-table-wrap">
                <table className="cwui-auth-grid cwui-sp-table">
                  <thead><tr><th>{isEnglish ? 'PROTOCOL' : '协议'}</th><th>{isEnglish ? 'SIGNATURE ACTION' : '签名动作'}</th><th>{isEnglish ? 'WILDFIRE SIGNATURE ACTION' : 'WildFire 签名动作'}</th><th>{isEnglish ? 'WILDFIRE INLINE ML ACTION' : 'WildFire 内联 ML 动作'}</th><th /></tr></thead>
                  <tbody>
                    {editor.decoders.map((item, index) => (
                      <tr key={item.key}>
                        <td><input className="cwui-input" list="cw-sp-av-decoders" value={item.name} spellCheck={false} aria-label={isEnglish ? `Decoder ${index + 1}` : `解码器 ${index + 1}`} onChange={(event) => updateEditor({ decoders: editor.decoders.map((row) => row.key === item.key ? { ...row, name: event.target.value } : row) })} /></td>
                        <td><select className="cwui-select" value={item.action} aria-label={isEnglish ? `Decoder ${index + 1} signature action` : `解码器 ${index + 1} 签名动作`} onChange={(event) => updateEditor({ decoders: editor.decoders.map((row) => row.key === item.key ? { ...row, action: event.target.value } : row) })}>{ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.label}</option>)}</select></td>
                        <td><select className="cwui-select" value={item.wildfireAction} aria-label={isEnglish ? `Decoder ${index + 1} WildFire action` : `解码器 ${index + 1} WildFire 动作`} onChange={(event) => updateEditor({ decoders: editor.decoders.map((row) => row.key === item.key ? { ...row, wildfireAction: event.target.value } : row) })}>{ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.label}</option>)}</select></td>
                        <td><select className="cwui-select" value={item.mlavAction} aria-label={isEnglish ? `Decoder ${index + 1} Inline ML action` : `解码器 ${index + 1} 内联 ML 动作`} onChange={(event) => updateEditor({ decoders: editor.decoders.map((row) => row.key === item.key ? { ...row, mlavAction: event.target.value } : row) })}>{MLAV_ACTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.label}</option>)}</select></td>
                        <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ decoders: editor.decoders.filter((row) => row.key !== item.key) })}><CircleMinus size={13} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <datalist id="cw-sp-av-decoders">{KNOWN_DECODERS.map((name) => <option key={name} value={name} />)}</datalist>
              <button type="button" className="cwui-btn cwui-sp-add" onClick={() => updateEditor({ decoders: [...editor.decoders, newDecoder()] })}><CirclePlus size={13} />{isEnglish ? 'Add' : '添加'}</button>
            </fieldset>
            <fieldset className="cwui-fieldset cwui-sp-fieldset">
              <legend>{isEnglish ? 'Application Exceptions' : '应用例外'}</legend>
              <div className="cwui-sp-table-wrap">
                <table className="cwui-auth-grid cwui-sp-table">
                  <thead><tr><th>{isEnglish ? 'APPLICATION' : '应用程序'}</th><th>{isEnglish ? 'ACTION' : '动作'}</th><th /></tr></thead>
                  <tbody>
                    {editor.applications.length === 0 ? <tr><td colSpan={3} className="cwui-auth-empty" /></tr> : editor.applications.map((item, index) => (
                      <tr key={item.key}>
                        <td><input className="cwui-input" value={item.name} spellCheck={false} aria-label={isEnglish ? `Application ${index + 1}` : `应用 ${index + 1}`} onChange={(event) => updateEditor({ applications: editor.applications.map((row) => row.key === item.key ? { ...row, name: event.target.value } : row) })} /></td>
                        <td><select className="cwui-select" value={item.action} aria-label={isEnglish ? `Application ${index + 1} action` : `应用 ${index + 1} 动作`} onChange={(event) => updateEditor({ applications: editor.applications.map((row) => row.key === item.key ? { ...row, action: event.target.value } : row) })}>{ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.label}</option>)}</select></td>
                        <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ applications: editor.applications.filter((row) => row.key !== item.key) })}><CircleMinus size={13} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" className="cwui-btn cwui-sp-add" onClick={() => updateEditor({ applications: [...editor.applications, { key: nextKey(), name: '', action: 'default' }] })}><CirclePlus size={13} />{isEnglish ? 'Add' : '添加'}</button>
            </fieldset>
          </>
        ) : null}
        {dialogTab === 'signatures' ? (
          <fieldset className="cwui-fieldset cwui-sp-fieldset">
            <legend>{isEnglish ? 'Signature Exceptions' : '签名例外'}</legend>
            <div className="cwui-sp-table-wrap">
              <table className="cwui-auth-grid cwui-sp-table">
                <thead><tr><th>{isEnglish ? 'THREAT ID' : '威胁 ID'}</th><th /></tr></thead>
                <tbody>
                  {editor.threatExceptions.length === 0 ? <tr><td colSpan={2} className="cwui-auth-empty" /></tr> : editor.threatExceptions.map((id, index) => (
                    <tr key={`sig-${index}`}><td><input className="cwui-input" value={id} spellCheck={false} aria-label={isEnglish ? `Threat ID ${index + 1}` : `威胁 ID ${index + 1}`} onChange={(event) => updateEditor({ threatExceptions: editor.threatExceptions.map((item, itemIndex) => itemIndex === index ? event.target.value : item) })} /></td><td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ threatExceptions: editor.threatExceptions.filter((_, itemIndex) => itemIndex !== index) })}><CircleMinus size={13} /></button></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" className="cwui-btn cwui-sp-add" onClick={() => updateEditor({ threatExceptions: [...editor.threatExceptions, ''] })}><CirclePlus size={13} />{isEnglish ? 'Add' : '添加'}</button>
          </fieldset>
        ) : null}
        {dialogTab === 'inline' ? (
          <>
            <fieldset className="cwui-fieldset cwui-sp-fieldset">
              <legend>{isEnglish ? 'WildFire Inline ML Models' : 'WildFire 内联 ML 模型'}</legend>
              <div className="cwui-sp-table-wrap">
                <table className="cwui-auth-grid cwui-sp-table">
                  <thead><tr><th>{isEnglish ? 'MODEL' : '模型'}</th><th>{isEnglish ? 'ACTION SETTING' : '动作设置'}</th><th /></tr></thead>
                  <tbody>
                    {editor.mlavModels.length === 0 ? <tr><td colSpan={3} className="cwui-auth-empty" /></tr> : editor.mlavModels.map((item, index) => (
                      <tr key={item.key}>
                        <td><input className="cwui-input" value={item.name} spellCheck={false} aria-label={isEnglish ? `Inline ML model ${index + 1}` : `内联 ML 模型 ${index + 1}`} onChange={(event) => updateEditor({ mlavModels: editor.mlavModels.map((row) => row.key === item.key ? { ...row, name: event.target.value } : row) })} /></td>
                        <td><select className="cwui-select" value={item.action} aria-label={isEnglish ? `Inline ML model ${index + 1} action` : `内联 ML 模型 ${index + 1} 动作`} onChange={(event) => updateEditor({ mlavModels: editor.mlavModels.map((row) => row.key === item.key ? { ...row, action: event.target.value } : row) })}>{MLAV_ACTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.label}</option>)}</select></td>
                        <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ mlavModels: editor.mlavModels.filter((row) => row.key !== item.key) })}><CircleMinus size={13} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" className="cwui-btn cwui-sp-add" onClick={() => updateEditor({ mlavModels: [...editor.mlavModels, { key: nextKey(), name: '', action: 'enable' }] })}><CirclePlus size={13} />{isEnglish ? 'Add' : '添加'}</button>
            </fieldset>
            <fieldset className="cwui-fieldset cwui-sp-fieldset">
              <legend>{isEnglish ? 'WildFire Inline ML Exceptions' : 'WildFire 内联 ML 例外'}</legend>
              <div className="cwui-sp-table-wrap">
                <table className="cwui-auth-grid cwui-sp-table">
                  <thead><tr><th>{isEnglish ? 'FV ID' : 'FV ID'}</th><th>{isEnglish ? 'FILE NAME' : '文件名'}</th><th>{isEnglish ? 'DESCRIPTION' : '描述'}</th><th /></tr></thead>
                  <tbody>
                    {editor.mlavExceptions.length === 0 ? <tr><td colSpan={4} className="cwui-auth-empty" /></tr> : editor.mlavExceptions.map((item, index) => (
                      <tr key={item.key}>
                        <td><input className="cwui-input" value={item.name} spellCheck={false} aria-label={isEnglish ? `Inline ML exception ${index + 1}` : `内联 ML 例外 ${index + 1}`} onChange={(event) => updateEditor({ mlavExceptions: editor.mlavExceptions.map((row) => row.key === item.key ? { ...row, name: event.target.value } : row) })} /></td>
                        <td><input className="cwui-input" value={item.filename} spellCheck={false} aria-label={isEnglish ? `Inline ML exception filename ${index + 1}` : `内联 ML 例外文件名 ${index + 1}`} onChange={(event) => updateEditor({ mlavExceptions: editor.mlavExceptions.map((row) => row.key === item.key ? { ...row, filename: event.target.value } : row) })} /></td>
                        <td><input className="cwui-input" value={item.description} spellCheck={false} aria-label={isEnglish ? `Inline ML exception description ${index + 1}` : `内联 ML 例外描述 ${index + 1}`} onChange={(event) => updateEditor({ mlavExceptions: editor.mlavExceptions.map((row) => row.key === item.key ? { ...row, description: event.target.value } : row) })} /></td>
                        <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ mlavExceptions: editor.mlavExceptions.filter((row) => row.key !== item.key) })}><CircleMinus size={13} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" className="cwui-btn cwui-sp-add" onClick={() => updateEditor({ mlavExceptions: [...editor.mlavExceptions, { key: nextKey(), name: '', filename: '', description: '' }] })}><CirclePlus size={13} />{isEnglish ? 'Add' : '添加'}</button>
            </fieldset>
          </>
        ) : null}
        {formError ? <div className="cwui-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  ) : null

  return (
    <div className="cwui-page cwui-sp-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load antivirus profiles: ' : '防病毒配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={filtered.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={groups}
        rows={rows}
        rowKey={(row) => row.key}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
        canSelect={(row) => row.kind === 'profile'}
        rowClassName={(row) => row.kind === 'profile' ? 'cwui-sp-profile-row' : 'cwui-sp-child-row'}
      />
      <div className="cwui-sp-footer">
        <CwActionBar actions={[
          { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
          { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedKeys.length === 0 },
          { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedKeys.length !== 1 },
          { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
        ]} />
        <span className="cwui-sp-license">{isEnglish ? 'Threat Prevention or Advanced Threat Prevention License required for antivirus, anti-spyware, and vulnerability protection to function.' : '防病毒、防间谍软件和漏洞保护功能需要威胁防护或高级威胁防护许可证。'}</span>
      </div>
      {dialog}
    </div>
  )
}
