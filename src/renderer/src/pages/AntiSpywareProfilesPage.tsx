import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Pencil,
  Plus,
  Radar,
  RefreshCw,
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
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './AntiSpywareProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type SpyAction = 'default' | 'allow' | 'alert' | 'drop' | 'reset-client' | 'reset-server' | 'reset-both' | 'block-ip'
type SpyCapture = 'disable' | 'single-packet' | 'extended-capture'
type RtypeAction = 'allow' | 'block'
const SEVERITIES = ['low', 'medium', 'high', 'critical']

interface SpyRule {
  key: string
  name: string
  threatName: string
  categories: string
  severities: string[]
  action: SpyAction
  trackBy: 'source' | 'source-and-destination'
  duration: string
  packetCapture: SpyCapture
  original?: XmlElement
}

interface WhitelistEntry {
  key: string
  domain: string
  description: string
}

interface SpyEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  cloudInlineAnalysis: boolean
  rules: SpyRule[]
  whitelist: WhitelistEntry[]
  sinkholeV4: string
  sinkholeV6: string
  rtypeSvcb: RtypeAction
  rtypeHttps: RtypeAction
  rtypeAny: RtypeAction
  entry: XmlElement | null
}

const ACTION_OPTIONS: Array<{ value: SpyAction; label: string; labelEn: string }> = [
  { value: 'default', label: '默认', labelEn: 'Default' },
  { value: 'allow', label: '允许', labelEn: 'Allow' },
  { value: 'alert', label: '仅告警', labelEn: 'Alert' },
  { value: 'drop', label: '丢弃', labelEn: 'Drop' },
  { value: 'reset-client', label: '重置客户端', labelEn: 'Reset Client' },
  { value: 'reset-server', label: '重置服务端', labelEn: 'Reset Server' },
  { value: 'reset-both', label: '双向重置', labelEn: 'Reset Both' },
  { value: 'block-ip', label: '封禁 IP', labelEn: 'Block IP' }
]

const CAPTURE_OPTIONS: Array<{ value: SpyCapture; label: string; labelEn: string }> = [
  { value: 'disable', label: '关闭', labelEn: 'Disable' },
  { value: 'single-packet', label: '单包', labelEn: 'Single Packet' },
  { value: 'extended-capture', label: '扩展抓包', labelEn: 'Extended Capture' }
]

const SEVERITY_LABELS: Record<string, { label: string; labelEn: string }> = {
  low: { label: '低', labelEn: 'Low' },
  medium: { label: '中', labelEn: 'Medium' },
  high: { label: '高', labelEn: 'High' },
  critical: { label: '严重', labelEn: 'Critical' }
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

function memberTexts(node: XmlElement | null): string[] {
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readRule(entry: XmlElement, index: number): SpyRule {
  const actionNode = childOf(entry, 'action')
  let action: SpyAction = 'default'
  let trackBy: 'source' | 'source-and-destination' = 'source'
  let duration = '300'
  if (actionNode) {
    const block = childOf(actionNode, 'block-ip')
    if (block) {
      action = 'block-ip'
      if (readText(block, 'track-by') === 'source-and-destination') trackBy = 'source-and-destination'
      duration = readText(block, 'duration') || '300'
    } else {
      for (const option of ACTION_OPTIONS) {
        if (option.value !== 'default' && option.value !== 'block-ip' && childOf(actionNode, option.value)) {
          action = option.value
          break
        }
      }
    }
  }
  const captureValue = readText(entry, 'packet-capture')
  return {
    key: `${entry.attributes.name ?? 'rule'}-${index}`,
    name: entry.attributes.name ?? '',
    threatName: readText(entry, 'threat-name') || 'any',
    categories: readText(entry, 'category') || 'any',
    severities: memberTexts(childOf(entry, 'severity')).filter((value) => SEVERITIES.includes(value)),
    action,
    trackBy,
    duration,
    packetCapture: captureValue === 'single-packet' || captureValue === 'extended-capture' ? captureValue : 'disable',
    original: cloneElement(entry)
  }
}

function readEditor(entry: XmlElement, createKey?: () => string): Omit<SpyEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const rulesNode = childOf(entry, 'rules')
  const botnet = childOf(entry, 'botnet-domains')
  const whitelistNode = botnet ? childOf(botnet, 'whitelist') : null
  const sinkhole = botnet ? childOf(botnet, 'sinkhole') : null
  const rtype = botnet ? childOf(botnet, 'rtype-action') : null
  return {
    description: readText(entry, 'description'),
    cloudInlineAnalysis: readText(entry, 'cloud-inline-analysis') === 'yes',
    rules: (rulesNode?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child, index) => {
        const rule = readRule(child, index)
        return createKey ? { ...rule, key: `rule-${createKey()}` } : rule
      }),
    whitelist: (whitelistNode?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child, index) => ({
        key: `wl-${child.attributes.name ?? index}-${index}`,
        domain: child.attributes.name ?? '',
        description: readText(child, 'description')
      })),
    sinkholeV4: readText(sinkhole, 'ipv4-address'),
    sinkholeV6: readText(sinkhole, 'ipv6-address'),
    rtypeSvcb: readText(rtype, 'svcb') === 'block' ? 'block' : 'allow',
    rtypeHttps: readText(rtype, 'https') === 'block' ? 'block' : 'allow',
    rtypeAny: readText(rtype, 'any') === 'block' ? 'block' : 'allow'
  }
}

function buildRule(rule: SpyRule): XmlElement {
  const entry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name })
  entry.attributes.name = rule.name
  setText(entry, 'threat-name', rule.threatName.trim() || 'any')
  const categories = rule.categories.trim()
  if (!categories || categories === 'any') removeChildren(entry, 'category')
  else setText(entry, 'category', categories)
  removeChildren(entry, 'severity')
  if (rule.severities.length > 0) {
    const severityNode = emptyElement('severity')
    for (const severity of rule.severities) {
      const member = emptyElement('member')
      member.text = severity
      severityNode.children.push(member)
    }
    entry.children.push(severityNode)
  }
  removeChildren(entry, 'action')
  if (rule.action !== 'default') {
    const actionNode = emptyElement('action')
    const branch = emptyElement(rule.action)
    if (rule.action === 'block-ip') {
      const track = emptyElement('track-by')
      track.text = rule.trackBy
      branch.children.push(track)
      const duration = emptyElement('duration')
      duration.text = rule.duration.trim()
      branch.children.push(duration)
    }
    actionNode.children.push(branch)
    entry.children.push(actionNode)
  }
  if (rule.packetCapture === 'disable') removeChildren(entry, 'packet-capture')
  else setText(entry, 'packet-capture', rule.packetCapture)
  return entry
}

function applyEditor(editor: SpyEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())
  if (editor.cloudInlineAnalysis) setText(entry, 'cloud-inline-analysis', 'yes')
  else removeChildren(entry, 'cloud-inline-analysis')
  removeChildren(entry, 'rules')
  if (editor.rules.length > 0) {
    const rulesNode = emptyElement('rules')
    rulesNode.children = editor.rules.map(buildRule)
    entry.children.push(rulesNode)
  }
  const existingBotnet = childOf(entry, 'botnet-domains')
  const hasBotnetContent =
    editor.whitelist.length > 0 ||
    Boolean(editor.sinkholeV4.trim() || editor.sinkholeV6.trim()) ||
    editor.rtypeSvcb === 'block' || editor.rtypeHttps === 'block' || editor.rtypeAny === 'block' ||
    Boolean(existingBotnet && existingBotnet.children.some((child) => !['whitelist', 'sinkhole', 'rtype-action'].includes(child.tag)))
  if (!existingBotnet && !hasBotnetContent) {
    // nothing to write for botnet domains
  } else {
    const botnet = existingBotnet ?? emptyElement('botnet-domains')
    if (!existingBotnet) entry.children.push(botnet)
    removeChildren(botnet, 'whitelist')
    if (editor.whitelist.length > 0) {
      const whitelist = emptyElement('whitelist')
      for (const item of editor.whitelist) {
        const node = emptyElement('entry', { name: item.domain.trim() })
        setText(node, 'description', item.description.trim())
        whitelist.children.push(node)
      }
      botnet.children.push(whitelist)
    }
    removeChildren(botnet, 'sinkhole')
    if (editor.sinkholeV4.trim() || editor.sinkholeV6.trim()) {
      const sinkhole = emptyElement('sinkhole')
      setText(sinkhole, 'ipv4-address', editor.sinkholeV4.trim())
      setText(sinkhole, 'ipv6-address', editor.sinkholeV6.trim())
      botnet.children.push(sinkhole)
    }
    removeChildren(botnet, 'rtype-action')
    if (editor.rtypeSvcb === 'block' || editor.rtypeHttps === 'block' || editor.rtypeAny === 'block') {
      const rtype = emptyElement('rtype-action')
      setText(rtype, 'svcb', editor.rtypeSvcb)
      setText(rtype, 'https', editor.rtypeHttps)
      setText(rtype, 'any', editor.rtypeAny)
      botnet.children.push(rtype)
    }
    if (botnet.children.length === 0) entry.children = entry.children.filter((child) => child !== botnet)
  }
  return entry
}

function defaultRule(name: string): SpyRule {
  return {
    key: `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    threatName: 'any',
    categories: 'any',
    severities: [],
    action: 'default',
    trackBy: 'source',
    duration: '300',
    packetCapture: 'disable'
  }
}

function validDomain(value: string): boolean {
  return value.length <= 256 && /^(\*\.)?([A-Za-z0-9_-]+\.)*([A-Za-z0-9_-]+)$/.test(value)
}

function validIPv4(value: string): boolean {
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255)
}

function validIPv6(value: string): boolean {
  return value === '::1' || (/^[0-9a-fA-F:]+$/.test(value) && value.includes(':'))
}

export function AntiSpywareProfilesPage(): JSX.Element {
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'profiles' },
      { key: 'spyware' }
    ],
    [vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/spyware`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<SpyEditor | null>(null)
  const [dirty, setDirty] = useState(false)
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
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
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

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [
        entry.attributes.name ?? '',
        data.description,
        ...data.rules.map((rule) => `${rule.name} ${rule.threatName} ${rule.categories}`),
        ...data.whitelist.map((item) => item.domain)
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      cloudInlineAnalysis: false,
      rules: [],
      whitelist: [],
      sinkholeV4: '',
      sinkholeV6: '',
      rtypeSvcb: 'allow',
      rtypeHttps: 'allow',
      rtypeAny: 'allow',
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      ...readEditor(entry),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
  }

  const copyProfile = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      ...readEditor(entry, () => Math.random().toString(36).slice(2, 8)),
      whitelist: readEditor(entry).whitelist.map((item, index) => ({ ...item, key: `wl-${Date.now()}-${index}` })),
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<SpyEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const nextRuleName = (current: SpyEditor): string => {
    const names = new Set(current.rules.map((rule) => rule.name))
    for (let n = 1; n <= 999; n += 1) {
      const candidate = `rule-${n}`
      if (!names.has(candidate)) return candidate
    }
    return `rule-${Date.now().toString(36).slice(-5)}`
  }

  const addRule = (): void => {
    if (!editor) return
    if (editor.rules.length >= 50) {
      setFormError(isEnglish ? 'At most 50 exception rules are supported.' : '最多支持 50 条例外规则。')
      return
    }
    updateEditor({ rules: [...editor.rules, defaultRule(nextRuleName(editor))] })
  }

  const updateRule = (key: string, patch: Partial<SpyRule>): void => {
    if (!editor) return
    updateEditor({ rules: editor.rules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const toggleSeverity = (rule: SpyRule, severity: string, checked: boolean): void => {
    updateRule(rule.key, {
      severities: checked
        ? SEVERITIES.filter((item) => item === severity || rule.severities.includes(item))
        : rule.severities.filter((item) => item !== severity)
    })
  }

  const removeRule = (key: string): void => {
    if (!editor) return
    updateEditor({ rules: editor.rules.filter((rule) => rule.key !== key) })
  }

  const addWhitelist = (): void => {
    if (!editor) return
    updateEditor({ whitelist: [...editor.whitelist, { key: `wl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, domain: '', description: '' }] })
  }

  const updateWhitelist = (key: string, patch: Partial<WhitelistEntry>): void => {
    if (!editor) return
    updateEditor({ whitelist: editor.whitelist.map((item) => (item.key === key ? { ...item, ...patch } : item)) })
  }

  const removeWhitelist = (key: string): void => {
    if (!editor) return
    updateEditor({ whitelist: editor.whitelist.filter((item) => item.key !== key) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this anti-spyware profile will be lost on close.' : '当前防间谍软件配置文件的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Profile name must be 1–31 letters, numbers, dots, underscores or hyphens.' : '配置文件名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。')
      return
    }
    if (editor.description.trim().length > 255) {
      setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。')
      return
    }
    const seenRules = new Set<string>()
    for (const rule of editor.rules) {
      if (seenRules.has(rule.name)) {
        setFormError(isEnglish ? 'Duplicate rule names detected.' : '存在重复的规则名称。')
        return
      }
      seenRules.add(rule.name)
      if (!rule.threatName.trim()) {
        setFormError(isEnglish ? `Rule “${rule.name}”: threat name cannot be empty.` : `规则“${rule.name}”：威胁名称不能为空。`)
        return
      }
      if (rule.action === 'block-ip') {
        if (!/^\d+$/.test(rule.duration.trim()) || Number(rule.duration) < 1 || Number(rule.duration) > 3600) {
          setFormError(isEnglish ? `Rule “${rule.name}”: Block IP duration must be an integer between 1 and 3600 seconds.` : `规则“${rule.name}”：封禁 IP 时长必须是 1–3600 秒的整数。`)
          return
        }
      }
    }
    const seenDomains = new Set<string>()
    for (const item of editor.whitelist) {
      const domain = item.domain.trim()
      if (!validDomain(domain)) {
        setFormError(isEnglish ? `Whitelist domain “${domain || '(empty)'}” is invalid; use a domain or *.domain pattern.` : `白名单域名“${domain || '（空）'}”无效，请填写域名或 *.domain 形式。`)
        return
      }
      const key = domain.toLowerCase()
      if (seenDomains.has(key)) {
        setFormError(isEnglish ? `Duplicate whitelist domain “${domain}”.` : `白名单域名“${domain}”重复。`)
        return
      }
      seenDomains.add(key)
      if (item.description.trim().length > 255) {
        setFormError(isEnglish ? 'Whitelist description cannot exceed 255 characters.' : '白名单描述不能超过 255 个字符。')
        return
      }
    }
    const v4 = editor.sinkholeV4.trim()
    const v6 = editor.sinkholeV6.trim()
    if (v4 && v4 !== 'pan-sinkhole-default-ip' && !validIPv4(v4)) {
      setFormError(isEnglish ? 'Sinkhole IPv4 address must be an IPv4 address or pan-sinkhole-default-ip.' : 'Sinkhole IPv4 地址必须是 IPv4 地址或 pan-sinkhole-default-ip。')
      return
    }
    if (v6 && !validIPv6(v6)) {
      setFormError(isEnglish ? 'Sinkhole IPv6 address is invalid; for example use ::1.' : 'Sinkhole IPv6 地址无效，例如 ::1。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Anti-spyware profile “${name}” created (not yet committed).` : `已创建防间谍软件配置文件“${name}”（尚未提交）。`
          : isEnglish ? `Anti-spyware profile “${name}” saved (not yet committed).` : `已保存防间谍软件配置文件“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeProfile = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete Anti-Spyware Profile' : '删除防间谍软件配置文件',
      message: isEnglish ? `Delete anti-spyware profile “${name}”?` : `确定删除防间谍软件配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security policies or profile groups referencing this profile may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此配置文件的安全策略或配置文件组可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `Anti-spyware profile “${name}” deleted (not yet committed).` : `已删除防间谍软件配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const actionLabel = (value: SpyAction): string => {
    const option = ACTION_OPTIONS.find((item) => item.value === value)
    return isEnglish ? option?.labelEn ?? value : option?.label ?? value
  }

  const summary = (entry: XmlElement): { ruleCount: number; whitelistCount: number; ruleText: string } => {
    const data = readEditor(entry)
    return {
      ruleCount: data.rules.length,
      whitelistCount: data.whitelist.length,
      ruleText: data.rules.slice(0, 3).map((rule) => `${rule.threatName}:${actionLabel(rule.action)}`).join(' · ')
    }
  }

  return (
    <div className="page spyware-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Security Profiles > Anti-Spyware' : '对象 > 安全配置文件 > 防间谍软件'}
        title={isEnglish ? 'Anti-Spyware' : '防间谍软件'}
        description={isEnglish ? 'Configure anti-spyware exception rules, botnet domain whitelist, sinkhole addresses and DNS record-type actions; cloud inline analysis can be toggled.' : '配置防间谍软件例外规则、僵尸网络域名白名单、Sinkhole 地址与 DNS 记录类型动作，并可开启云内联分析。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：防间谍软件编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load anti-spyware profiles: ' : '防间谍软件配置文件读取失败：'}
          {error}
          <button type="button" className="text-link spy-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel spy-panel">
        <div className="panel-toolbar spy-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search profiles, threats or whitelist domains...' : '搜索配置文件、威胁名称或白名单域名...'}
          />
          <div className="toolbar-meta spy-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Anti-Spyware Profile' : '新建防间谍软件配置文件'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Radar size={26} />}
            title={query ? (isEnglish ? 'No matching profiles' : '没有匹配的配置文件') : (isEnglish ? 'No anti-spyware profiles yet' : '还没有防间谍软件配置文件')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile to add exception rules, whitelist domains, sinkhole addresses and request record-type actions.'
                  : '新建配置文件后即可添加例外规则、白名单域名、Sinkhole 地址与 DNS 记录类型动作。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Anti-Spyware Profile' : '新建防间谍软件配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table spy-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Description' : '描述'}</th>
                  <th>{isEnglish ? 'Exceptions' : '例外与白名单'}</th>
                  <th>{isEnglish ? 'Inline Analysis' : '云内联分析'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  const sum = summary(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="spy-name">
                          <span className="spy-icon"><Radar size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td className="spy-desc">{data.description || <span className="muted">—</span>}</td>
                      <td>
                        <div className="spy-summary">
                          <Badge tone={sum.ruleCount > 0 ? 'blue' : 'neutral'}>{isEnglish ? `${sum.ruleCount} rule(s)` : `${sum.ruleCount} 条规则`}</Badge>
                          <Badge tone={sum.whitelistCount > 0 ? 'green' : 'neutral'}>{isEnglish ? `${sum.whitelistCount} whitelist(s)` : `白名单 ${sum.whitelistCount}`}</Badge>
                          <span>{sum.ruleText || (isEnglish ? 'No exception rules' : '无例外规则')}</span>
                        </div>
                      </td>
                      <td>{data.cloudInlineAnalysis ? <Badge tone="violet">{isEnglish ? 'Enabled' : '已启用'}</Badge> : <span className="muted">{isEnglish ? 'Off' : '未启用'}</span>}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyProfile(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeProfile(entry)} disabled={offline || loading}>
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish ? 'Add Anti-Spyware Profile' : '新建防间谍软件配置文件'
              : isEnglish ? `Edit “${editor.name}”` : `编辑防间谍软件配置文件“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={1040}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="spy-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Anti-Spyware Profile' : '保存防间谍软件配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="spy-editor">
            <section className="spy-section">
              <div className="spy-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="spy-basic-grid">
                <Field
                  label={isEnglish ? 'Profile Name' : '配置文件名称'}
                  required
                  hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters, for example AS-DEFAULT.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符，例如 AS-DEFAULT。'}
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={31}
                    placeholder={isEnglish ? 'for example AS-DEFAULT' : '例如 AS-DEFAULT'}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Description (optional)' : '描述（可选）'} hint={isEnglish ? 'Maximum 255 characters.' : '最多 255 个字符，用于说明该配置文件的用途。'}>
                  <TextInput
                    value={editor.description}
                    maxLength={255}
                    placeholder={isEnglish ? 'Optional description' : '可选说明'}
                    onChange={(event) => updateEditor({ description: event.target.value })}
                  />
                </Field>
              </div>
              <div className="spy-inline-toggle">
                <Checkbox
                  checked={editor.cloudInlineAnalysis}
                  onChange={(event) => updateEditor({ cloudInlineAnalysis: event.target.checked })}
                  label={isEnglish ? 'Enable Cloud Inline Analysis' : '启用云内联分析'}
                />
                <small>{isEnglish ? 'Allow inline cloud analysis for traffic matching this profile where supported.' : '在平台支持时允许对匹配此配置文件的流量进行云端内联分析。'}</small>
              </div>
            </section>

            <section className="spy-section">
              <div className="spy-section-head">
                <div>
                  <h3>{isEnglish ? 'Exception Rules' : '例外规则'}</h3>
                  <p>{isEnglish ? 'Each rule can filter by threat name, category and severity, then choose an action and packet capture mode; up to 50 rules.' : '每条规则可按威胁名称、分类与严重级别筛选并选择动作和抓包模式；最多 50 条，名称自动生成。'}</p>
                </div>
                <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addRule}>
                  {isEnglish ? 'Add Rule' : '添加例外规则'}
                </Button>
              </div>
              {editor.rules.length === 0 ? (
                <div className="spy-empty-note">{isEnglish ? 'No exception rules; default anti-spyware signature actions apply.' : '尚未设置例外规则，将按默认防间谍签名动作处理。'}</div>
              ) : (
                <div className="spy-rule-list">
                  {editor.rules.map((rule, index) => (
                    <div className="spy-rule-card" key={rule.key} data-rule-name={rule.name}>
                      <div className="spy-rule-head">
                        <div className="spy-rule-title">
                          <span>{isEnglish ? `Rule ${index + 1}` : `规则 ${index + 1}`}</span>
                          <code>{rule.name}</code>
                        </div>
                        <IconButton label={isEnglish ? 'Remove rule' : '移除规则'} tone="danger" onClick={() => removeRule(rule.key)}>
                          <Trash2 size={14} />
                        </IconButton>
                      </div>
                      <div className="spy-rule-grid">
                        <Field label={isEnglish ? 'Threat Name' : '威胁名称'} hint={isEnglish ? 'Use "any" to match every threat.' : '填写 any 表示匹配所有威胁。'}>
                          <TextInput
                            value={rule.threatName}
                            spellCheck={false}
                            autoComplete="off"
                            aria-label={isEnglish ? `${rule.name} threat name` : `${rule.name} 威胁名称`}
                            onChange={(event) => updateRule(rule.key, { threatName: event.target.value })}
                          />
                        </Field>
                        <Field label={isEnglish ? 'Category' : '分类'} hint={isEnglish ? 'Use "any" for all categories, or enter a signature category.' : '填写 any 匹配全部分类，或输入签名分类。'}>
                          <TextInput
                            value={rule.categories}
                            spellCheck={false}
                            autoComplete="off"
                            aria-label={isEnglish ? `${rule.name} category` : `${rule.name} 分类`}
                            onChange={(event) => updateRule(rule.key, { categories: event.target.value })}
                          />
                        </Field>
                        <Field label={isEnglish ? 'Action' : '动作'}>
                          <SelectInput
                            value={rule.action}
                            aria-label={isEnglish ? `${rule.name} action` : `${rule.name} 动作`}
                            onChange={(event) => updateRule(rule.key, { action: event.target.value as SpyAction })}
                          >
                            {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                          </SelectInput>
                        </Field>
                        <Field label={isEnglish ? 'Packet Capture' : '数据包捕获'}>
                          <SelectInput
                            value={rule.packetCapture}
                            aria-label={isEnglish ? `${rule.name} packet capture` : `${rule.name} 抓包`}
                            onChange={(event) => updateRule(rule.key, { packetCapture: event.target.value as SpyCapture })}
                          >
                            {CAPTURE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                          </SelectInput>
                        </Field>
                      </div>
                      <div className="spy-rule-severity">
                        <span className="spy-field-label">{isEnglish ? 'Severity (none = any)' : '严重级别（不勾选为任意）'}</span>
                        <div className="spy-severity-checks">
                          {SEVERITIES.map((severity) => (
                            <Checkbox
                              key={severity}
                              checked={rule.severities.includes(severity)}
                              label={isEnglish ? SEVERITY_LABELS[severity].labelEn : SEVERITY_LABELS[severity].label}
                              onChange={(event) => toggleSeverity(rule, severity, event.target.checked)}
                            />
                          ))}
                        </div>
                      </div>
                      {rule.action === 'block-ip' ? (
                        <div className="spy-block-ip-row">
                          <Field label={isEnglish ? 'Track By' : '封禁追踪依据'}>
                            <SelectInput
                              value={rule.trackBy}
                              aria-label={isEnglish ? `${rule.name} block IP track by` : `${rule.name} 封禁追踪依据`}
                              onChange={(event) => updateRule(rule.key, { trackBy: event.target.value as 'source' | 'source-and-destination' })}
                            >
                              <option value="source">{isEnglish ? 'Source' : '源地址'}</option>
                              <option value="source-and-destination">{isEnglish ? 'Source and Destination' : '源地址和目的地址'}</option>
                            </SelectInput>
                          </Field>
                          <Field label={isEnglish ? 'Duration (seconds)' : '封禁时长（秒）'} hint={isEnglish ? '1–3600 seconds.' : '1–3600 秒。'}>
                            <TextInput
                              value={rule.duration}
                              inputMode="numeric"
                              maxLength={4}
                              aria-label={isEnglish ? `${rule.name} block IP duration` : `${rule.name} 封禁时长`}
                              onChange={(event) => updateRule(rule.key, { duration: event.target.value.replace(/[^\d]/g, '') })}
                            />
                          </Field>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="spy-section">
              <div className="spy-section-head">
                <div>
                  <h3>{isEnglish ? 'Botnet Domain Protection' : '僵尸网络域名防护'}</h3>
                  <p>{isEnglish ? 'Configure whitelisted domains, sinkhole addresses and SVCB/HTTPS/ANY record-type actions; botnet domain lists and DNS security categories are preserved.' : '配置白名单域名、Sinkhole 地址与 SVCB/HTTPS/ANY 记录类型动作；已有僵尸网络域名列表与 DNS 安全分类会原样保留。'}</p>
                </div>
                <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addWhitelist}>
                  {isEnglish ? 'Add Whitelist' : '添加白名单'}
                </Button>
              </div>
              {editor.whitelist.length === 0 ? (
                <div className="spy-empty-note">{isEnglish ? 'No whitelisted domains.' : '尚未添加白名单域名。'}</div>
              ) : (
                <div className="spy-whitelist-list">
                  {editor.whitelist.map((item, index) => (
                    <div className="spy-whitelist-row" key={item.key}>
                      <TextInput
                        value={item.domain}
                        placeholder={isEnglish ? 'example.com or *.example.com' : 'example.com 或 *.example.com'}
                        spellCheck={false}
                        autoComplete="off"
                        aria-label={isEnglish ? `Whitelist domain ${index + 1}` : `白名单域名 ${index + 1}`}
                        onChange={(event) => updateWhitelist(item.key, { domain: event.target.value })}
                      />
                      <TextInput
                        value={item.description}
                        placeholder={isEnglish ? 'Optional description' : '可选描述'}
                        maxLength={255}
                        aria-label={isEnglish ? `Whitelist description ${index + 1}` : `白名单描述 ${index + 1}`}
                        onChange={(event) => updateWhitelist(item.key, { description: event.target.value })}
                      />
                      <IconButton label={isEnglish ? 'Remove whitelist entry' : '移除白名单'} tone="danger" onClick={() => removeWhitelist(item.key)}>
                        <Trash2 size={14} />
                      </IconButton>
                    </div>
                  ))}
                </div>
              )}
              <div className="spy-sinkhole-grid">
                <Field label={isEnglish ? 'Sinkhole IPv4 Address' : 'Sinkhole IPv4 地址'} hint={isEnglish ? 'Optional; IPv4 address or pan-sinkhole-default-ip.' : '可选；IPv4 地址或 pan-sinkhole-default-ip。'}>
                  <TextInput
                    value={editor.sinkholeV4}
                    placeholder="pan-sinkhole-default-ip"
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Sinkhole IPv4 address' : 'Sinkhole IPv4 地址'}
                    onChange={(event) => updateEditor({ sinkholeV4: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Sinkhole IPv6 Address' : 'Sinkhole IPv6 地址'} hint={isEnglish ? 'Optional; IPv6 address, for example ::1.' : '可选；IPv6 地址，例如 ::1。'}>
                  <TextInput
                    value={editor.sinkholeV6}
                    placeholder="::1"
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Sinkhole IPv6 address' : 'Sinkhole IPv6 地址'}
                    onChange={(event) => updateEditor({ sinkholeV6: event.target.value })}
                  />
                </Field>
              </div>
              <div className="spy-rtype-grid">
                <Field label={isEnglish ? 'SVCB (64) Action' : 'SVCB（64）动作'}>
                  <SelectInput value={editor.rtypeSvcb} aria-label={isEnglish ? 'SVCB record action' : 'SVCB 记录动作'} onChange={(event) => updateEditor({ rtypeSvcb: event.target.value as RtypeAction })}>
                    <option value="allow">{isEnglish ? 'Allow' : '允许'}</option>
                    <option value="block">{isEnglish ? 'Block' : '阻止'}</option>
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'HTTPS (65) Action' : 'HTTPS（65）动作'}>
                  <SelectInput value={editor.rtypeHttps} aria-label={isEnglish ? 'HTTPS record action' : 'HTTPS 记录动作'} onChange={(event) => updateEditor({ rtypeHttps: event.target.value as RtypeAction })}>
                    <option value="allow">{isEnglish ? 'Allow' : '允许'}</option>
                    <option value="block">{isEnglish ? 'Block' : '阻止'}</option>
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'ANY (255) Action' : 'ANY（255）动作'}>
                  <SelectInput value={editor.rtypeAny} aria-label={isEnglish ? 'ANY record action' : 'ANY 记录动作'} onChange={(event) => updateEditor({ rtypeAny: event.target.value as RtypeAction })}>
                    <option value="allow">{isEnglish ? 'Allow' : '允许'}</option>
                    <option value="block">{isEnglish ? 'Block' : '阻止'}</option>
                  </SelectInput>
                </Field>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="spy-editor-note">
              {isEnglish ? 'Botnet domain lists, DNS security categories, threat exceptions, inline exceptions and other advanced fields on existing profiles are preserved when editing.' : '编辑已有配置文件时，僵尸网络域名列表、DNS 安全分类、威胁例外、内联例外等高级字段会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
