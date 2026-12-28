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
const SEVERITIES = ['low', 'medium', 'high', 'critical']
const ACTIONS = [
  { value: 'default', label: '默认', en: 'Default' },
  { value: 'allow', label: '允许', en: 'Allow' },
  { value: 'alert', label: '仅告警', en: 'Alert' },
  { value: 'drop', label: '丢弃', en: 'Drop' },
  { value: 'reset-client', label: '重置客户端', en: 'Reset Client' },
  { value: 'reset-server', label: '重置服务端', en: 'Reset Server' },
  { value: 'reset-both', label: '双向重置', en: 'Reset Both' },
  { value: 'block-ip', label: '封禁 IP', en: 'Block IP' }
]
const CAPTURES = [
  { value: 'disable', label: '关闭', en: 'Disable' },
  { value: 'single-packet', label: '单包', en: 'Single Packet' },
  { value: 'extended-capture', label: '扩展抓包', en: 'Extended Capture' }
]
const severityLabel: Record<string, { zh: string; en: string }> = {
  low: { zh: '低', en: 'Low' }, medium: { zh: '中', en: 'Medium' }, high: { zh: '高', en: 'High' }, critical: { zh: '严重', en: 'Critical' }
}
type SpyAction = 'default' | 'allow' | 'alert' | 'drop' | 'reset-client' | 'reset-server' | 'reset-both' | 'block-ip'
type SpyCapture = 'disable' | 'single-packet' | 'extended-capture'
interface SpyRule {
  key: string
  name: string
  threatName: string
  category: string
  severities: string[]
  action: SpyAction
  trackBy: 'source' | 'source-and-destination'
  duration: string
  packetCapture: SpyCapture
  original?: XmlElement
}
interface SpyException {
  key: string
  id: string
  action: SpyAction
  trackBy: 'source' | 'source-and-destination'
  duration: string
  packetCapture: SpyCapture
  original?: XmlElement
}
interface WhitelistEntry { key: string; domain: string; description: string }
interface SpyEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  cloudInlineAnalysis: boolean
  rules: SpyRule[]
  exceptions: SpyException[]
  whitelist: WhitelistEntry[]
  sinkholeV4: string
  sinkholeV6: string
  rtypeSvcb: 'allow' | 'block'
  rtypeHttps: 'allow' | 'block'
  rtypeAny: 'allow' | 'block'
  entry: XmlElement | null
}
type SpyTab = 'rules' | 'exceptions' | 'dns' | 'dns-exceptions' | 'inline'
interface SpyListRow {
  key: string
  kind: 'profile' | 'rule'
  name: string
  location: string
  count: string
  policyName: string
  threatName: string
  severity: string
  action: string
  packetCapture: string
  profileName: string
}
function key(): string { return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function removeChildren(parent: XmlElement, tag: string): void { parent.children = parent.children.filter((child) => child.tag !== tag) }
function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag); node.text = value; parent.children.push(node)
}
function readText(parent: XmlElement | null | undefined, tag: string): string { return childOf(parent, tag)?.text?.trim() ?? '' }
function memberTexts(node: XmlElement | null): string[] { return (node?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean) }
function actionValue(raw: string): SpyAction { return ACTIONS.some((item) => item.value === raw) ? raw as SpyAction : 'default' }
function captureValue(raw: string): SpyCapture { return raw === 'single-packet' || raw === 'extended-capture' ? raw : 'disable' }
function readAction(entry: XmlElement): Pick<SpyRule, 'action' | 'trackBy' | 'duration'> {
  const node = childOf(entry, 'action')
  if (!node) return { action: 'default', trackBy: 'source', duration: '300' }
  const block = childOf(node, 'block-ip')
  if (block) return { action: 'block-ip', trackBy: readText(block, 'track-by') === 'source-and-destination' ? 'source-and-destination' : 'source', duration: readText(block, 'duration') || '300' }
  for (const item of ACTIONS) if (item.value !== 'default' && item.value !== 'block-ip' && childOf(node, item.value)) return { action: item.value as SpyAction, trackBy: 'source', duration: '300' }
  return { action: 'default', trackBy: 'source', duration: '300' }
}
function readRule(entry: XmlElement): SpyRule {
  const name = entry.attributes.name ?? ''
  return { key: key(), name, threatName: readText(entry, 'threat-name') || 'any', category: readText(entry, 'category') || 'any', severities: memberTexts(childOf(entry, 'severity')).filter((item) => SEVERITIES.includes(item)), ...readAction(entry), packetCapture: captureValue(readText(entry, 'packet-capture')), original: cloneElement(entry) }
}
function readException(entry: XmlElement): SpyException {
  return { key: key(), id: entry.attributes.name ?? '', ...readAction(entry), packetCapture: captureValue(readText(entry, 'packet-capture')), original: cloneElement(entry) }
}
function readEditor(entry: XmlElement): Pick<SpyEditor, 'description' | 'cloudInlineAnalysis' | 'rules' | 'exceptions' | 'whitelist' | 'sinkholeV4' | 'sinkholeV6' | 'rtypeSvcb' | 'rtypeHttps' | 'rtypeAny'> {
  const botnet = childOf(entry, 'botnet-domains')
  const whitelistNode = botnet ? childOf(botnet, 'whitelist') : null
  const sinkhole = botnet ? childOf(botnet, 'sinkhole') : null
  const rtype = botnet ? childOf(botnet, 'rtype-action') : null
  return {
    description: readText(entry, 'description'),
    cloudInlineAnalysis: readText(entry, 'cloud-inline-analysis') === 'yes',
    rules: (childOf(entry, 'rules')?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name).map(readRule),
    exceptions: (childOf(entry, 'threat-exception')?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name).map(readException),
    whitelist: (whitelistNode?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name).map((child) => ({ key: key(), domain: child.attributes.name ?? '', description: readText(child, 'description') })),
    sinkholeV4: readText(sinkhole, 'ipv4-address'),
    sinkholeV6: readText(sinkhole, 'ipv6-address'),
    rtypeSvcb: readText(rtype, 'svcb') === 'block' ? 'block' : 'allow',
    rtypeHttps: readText(rtype, 'https') === 'block' ? 'block' : 'allow',
    rtypeAny: readText(rtype, 'any') === 'block' ? 'block' : 'allow'
  }
}
function actionXml(rule: Pick<SpyRule, 'action' | 'trackBy' | 'duration'>): XmlElement | null {
  if (rule.action === 'default') return null
  const node = emptyElement('action')
  const branch = emptyElement(rule.action)
  if (rule.action === 'block-ip') {
    const track = emptyElement('track-by'); track.text = rule.trackBy; branch.children.push(track)
    const duration = emptyElement('duration'); duration.text = rule.duration.trim() || '300'; branch.children.push(duration)
  }
  node.children.push(branch)
  return node
}
function buildRule(rule: SpyRule): XmlElement {
  const entry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name })
  entry.attributes.name = rule.name
  setText(entry, 'threat-name', rule.threatName.trim() || 'any')
  rule.category.trim() && rule.category.trim() !== 'any' ? setText(entry, 'category', rule.category.trim()) : removeChildren(entry, 'category')
  removeChildren(entry, 'severity')
  if (rule.severities.length > 0) {
    const node = emptyElement('severity'); node.children = rule.severities.map((item) => { const member = emptyElement('member'); member.text = item; return member }); entry.children.push(node)
  }
  removeChildren(entry, 'action')
  const action = actionXml(rule); if (action) entry.children.push(action)
  rule.packetCapture === 'disable' ? removeChildren(entry, 'packet-capture') : setText(entry, 'packet-capture', rule.packetCapture)
  return entry
}
function buildException(exception: SpyException): XmlElement {
  const entry = exception.original ? cloneElement(exception.original) : emptyElement('entry', { name: exception.id })
  entry.attributes.name = exception.id
  removeChildren(entry, 'action'); const action = actionXml(exception); if (action) entry.children.push(action)
  exception.packetCapture === 'disable' ? removeChildren(entry, 'packet-capture') : setText(entry, 'packet-capture', exception.packetCapture)
  return entry
}
function applyEditor(editor: SpyEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())
  editor.cloudInlineAnalysis ? setText(entry, 'cloud-inline-analysis', 'yes') : removeChildren(entry, 'cloud-inline-analysis')
  removeChildren(entry, 'rules')
  if (editor.rules.length > 0) { const node = emptyElement('rules'); node.children = editor.rules.map(buildRule); entry.children.push(node) }
  removeChildren(entry, 'threat-exception')
  if (editor.exceptions.length > 0) { const node = emptyElement('threat-exception'); node.children = editor.exceptions.map(buildException); entry.children.push(node) }
  const existing = childOf(entry, 'botnet-domains')
  if (existing || editor.whitelist.length > 0 || editor.sinkholeV4.trim() || editor.sinkholeV6.trim() || editor.rtypeSvcb === 'block' || editor.rtypeHttps === 'block' || editor.rtypeAny === 'block') {
    const botnet = existing ?? emptyElement('botnet-domains')
    if (!existing) entry.children.push(botnet)
    removeChildren(botnet, 'whitelist')
    if (editor.whitelist.length > 0) { const node = emptyElement('whitelist'); node.children = editor.whitelist.map((item) => { const row = emptyElement('entry', { name: item.domain.trim() }); setText(row, 'description', item.description.trim()); return row }); botnet.children.push(node) }
    removeChildren(botnet, 'sinkhole')
    if (editor.sinkholeV4.trim() || editor.sinkholeV6.trim()) { const node = emptyElement('sinkhole'); setText(node, 'ipv4-address', editor.sinkholeV4.trim()); setText(node, 'ipv6-address', editor.sinkholeV6.trim()); botnet.children.push(node) }
    removeChildren(botnet, 'rtype-action')
    if (editor.rtypeSvcb === 'block' || editor.rtypeHttps === 'block' || editor.rtypeAny === 'block') { const node = emptyElement('rtype-action'); setText(node, 'svcb', editor.rtypeSvcb); setText(node, 'https', editor.rtypeHttps); setText(node, 'any', editor.rtypeAny); botnet.children.push(node) }
    if (botnet.children.length === 0) entry.children = entry.children.filter((child) => child !== botnet)
  }
  return entry
}
function defaultRule(): SpyRule { return { key: key(), name: '', threatName: 'any', category: 'any', severities: [], action: 'default', trackBy: 'source', duration: '300', packetCapture: 'disable' } }
function defaultException(): SpyException { return { key: key(), id: '', action: 'default', trackBy: 'source', duration: '300', packetCapture: 'disable' } }
function validDomain(value: string): boolean { return value.trim().length > 0 && value.trim().length <= 256 && /^(\*\.)?([A-Za-z0-9_-]+\.)*([A-Za-z0-9_-]+)$/.test(value.trim()) }
function validIpv4(value: string): boolean { const parts = value.split('.'); return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255) }
function validIpv6(value: string): boolean { return value === '::1' || (/^[0-9a-fA-F:]+$/.test(value) && value.includes(':')) }

export function ClassicAntiSpywarePage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const setupVsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: setupVsys }, { key: 'profiles' }, { key: 'spyware' }], [setupVsys])
  const baseXPath = useMemo(() => `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${setupVsys}']/profiles/spyware`, [setupVsys])
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<SpyEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<SpyTab>('rules')
  const [ruleDraft, setRuleDraft] = useState<SpyRule | null>(null)
  const [ruleIndex, setRuleIndex] = useState<number | null>(null)
  const [ruleError, setRuleError] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [baseXPath, reloadKey, steps])

  const profiles = useMemo(() => [...entries].sort((a, b) => (a.attributes.name ?? '').localeCompare(b.attributes.name ?? '', undefined, { numeric: true })).map((entry) => ({ entry, name: entry.attributes.name ?? '', data: readEditor(entry) })), [entries])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return profiles
    return profiles.filter((profile) => [profile.name, profile.data.description, ...profile.data.rules.map((item) => `${item.name} ${item.threatName}`), ...profile.data.exceptions.map((item) => item.id), ...profile.data.whitelist.map((item) => item.domain)].join(' ').toLowerCase().includes(needle))
  }, [profiles, query])
  const rows = useMemo<SpyListRow[]>(() => {
    const out: SpyListRow[] = []
    for (const profile of filtered) {
      out.push({ key: profile.name, kind: 'profile', name: profile.name, location: setupVsys, count: String(profile.data.rules.length), policyName: '', threatName: '', severity: '', action: '', packetCapture: '', profileName: profile.name })
      profile.data.rules.forEach((rule, index) => out.push({ key: `${profile.name}:rule:${index}:${rule.name}`, kind: 'rule', name: '', location: '', count: '', policyName: rule.name, threatName: rule.threatName, severity: rule.severities.length > 0 ? rule.severities.map((item) => isEnglish ? severityLabel[item].en : severityLabel[item].zh).join(', ') : (isEnglish ? 'any' : '任意'), action: isEnglish ? ACTIONS.find((item) => item.value === rule.action)?.en ?? rule.action : ACTIONS.find((item) => item.value === rule.action)?.label ?? rule.action, packetCapture: rule.packetCapture, profileName: profile.name }))
    }
    return out
  }, [filtered, isEnglish, setupVsys])
  const columns = [
    { key: 'name', label: 'NAME', width: 150, render: (row: SpyListRow) => row.kind === 'profile' ? <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.name) }}>{row.name}</button> : null },
    { key: 'location', label: 'LOCATION', width: 110, render: (row: SpyListRow) => row.location },
    { key: 'count', label: 'COUNT', width: 70, render: (row: SpyListRow) => row.count },
    { key: 'policyName', label: 'POLICY NAME', width: 180, render: (row: SpyListRow) => row.policyName },
    { key: 'threatName', label: 'THREAT NAME', width: 180, render: (row: SpyListRow) => row.threatName },
    { key: 'severity', label: 'SEVERITY', width: 120, render: (row: SpyListRow) => row.severity },
    { key: 'action', label: 'ACTION', width: 170, render: (row: SpyListRow) => row.action },
    { key: 'packetCapture', label: 'PACKET CAPTURE', width: 130, render: (row: SpyListRow) => row.packetCapture }
  ]
  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', description: '', cloudInlineAnalysis: false, rules: [], exceptions: [], whitelist: [], sinkholeV4: '', sinkholeV6: '', rtypeSvcb: 'allow', rtypeHttps: 'allow', rtypeAny: 'allow', entry: null })
    setDialogTab('rules'); setFormError('')
  }
  const openEdit = (name: string): void => {
    const entry = entries.find((item) => (item.attributes.name ?? '') === name); if (!entry) return
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setDialogTab('rules'); setFormError('')
  }
  const cloneSelected = (): void => {
    if (selectedKeys.length !== 1) return
    const entry = entries.find((item) => (item.attributes.name ?? '') === selectedKeys[0]); if (!entry) return
    setEditor({ isNew: true, originalName: '', name: uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? ''), 31), ...readEditor(entry), entry: null })
    setDialogTab('rules'); setFormError('')
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedKeys.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete Anti-Spyware Profile' : '删除防间谍软件配置文件', message: selectedKeys.length === 1 ? (isEnglish ? `Delete anti-spyware profile “${selectedKeys[0]}”?` : `确定删除防间谍软件配置文件“${selectedKeys[0]}”吗？`) : (isEnglish ? `Delete ${selectedKeys.length} anti-spyware profiles?` : `确定删除选中的 ${selectedKeys.length} 个防间谍软件配置文件吗？`), details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'], confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    try {
      for (const name of selectedKeys) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? 'Anti-spyware profile deleted (not yet committed).' : '防间谍软件配置文件已删除（尚未提交）。', 'success'); setSelectedKeys([]); reload()
    } catch (deleteError) { notify(messageOf(deleteError), 'error') }
  }
  const updateEditor = (patch: Partial<SpyEditor>): void => { setEditor((current) => current ? { ...current, ...patch } : current); setFormError('') }
  const saveRuleDraft = (): void => {
    if (!editor || !ruleDraft) return
    const draft = ruleDraft
    setRuleError('')
    if (!draft.name.trim()) { setRuleError(isEnglish ? 'Enter a signature rule name.' : '请输入签名规则名称。'); return }
    if (editor.rules.some((item, index) => index !== ruleIndex && item.name === draft.name.trim())) { setRuleError(isEnglish ? 'A rule with this name already exists.' : '已存在同名规则。'); return }
    if (!draft.threatName.trim()) { setRuleError(isEnglish ? 'Enter a threat name.' : '请输入威胁名称。'); return }
    if (draft.action === 'block-ip' && (!/^\d+$/.test(draft.duration) || Number(draft.duration) < 1 || Number(draft.duration) > 3600)) { setRuleError(isEnglish ? 'Block IP duration must be 1–3600 seconds.' : '封禁 IP 时长必须为 1–3600 秒。'); return }
    const next = { ...draft, name: draft.name.trim() }
    updateEditor({ rules: ruleIndex === null ? [...editor.rules, next] : editor.rules.map((item, index) => index === ruleIndex ? next : item) })
    setRuleDraft(null); setRuleIndex(null); setRuleError('')
  }
  const save = async (): Promise<void> => {
    if (!editor || offline || saving) return
    const name = editor.name.trim()
    if (!/^[a-zA-Z0-9._-]{1,31}$/.test(name)) return setFormError(isEnglish ? 'Profile name must be 1–31 letters, digits, dots, underscores or hyphens.' : '配置文件名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
    if (editor.isNew && entries.some((item) => (item.attributes.name ?? '').toLowerCase() === name.toLowerCase())) return setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。')
    if (editor.description.trim().length > 255) return setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。')
    const ruleNames = new Set<string>()
    for (const rule of editor.rules) {
      if (!rule.name.trim()) return setFormError(isEnglish ? 'Rule names cannot be empty.' : '规则名称不能为空。')
      if (ruleNames.has(rule.name)) return setFormError(isEnglish ? 'Duplicate rule names detected.' : '存在重复的规则名称。')
      ruleNames.add(rule.name)
      if (!rule.threatName.trim()) return setFormError(isEnglish ? 'Threat name cannot be empty.' : '威胁名称不能为空。')
      if (rule.action === 'block-ip' && (!/^\d+$/.test(rule.duration) || Number(rule.duration) < 1 || Number(rule.duration) > 3600)) return setFormError(isEnglish ? 'Block IP duration must be 1–3600 seconds.' : '封禁 IP 时长必须为 1–3600 秒。')
    }
    const ids = new Set<string>()
    for (const item of editor.exceptions) {
      if (!/^\d+$/.test(item.id) || ids.has(item.id)) return setFormError(isEnglish ? 'Signature exception IDs must be unique numbers.' : '签名例外 ID 必须为唯一数字。')
      ids.add(item.id)
      if (item.action === 'block-ip' && (!/^\d+$/.test(item.duration) || Number(item.duration) < 1 || Number(item.duration) > 3600)) return setFormError(isEnglish ? 'Block IP duration must be 1–3600 seconds.' : '封禁 IP 时长必须为 1–3600 秒。')
    }
    for (const item of editor.whitelist) {
      if (!validDomain(item.domain)) return setFormError(isEnglish ? 'Whitelist domain is invalid.' : '白名单域名无效。')
    }
    if (editor.sinkholeV4.trim() && editor.sinkholeV4.trim() !== 'pan-sinkhole-default-ip' && !validIpv4(editor.sinkholeV4.trim())) return setFormError(isEnglish ? 'Sinkhole IPv4 address is invalid.' : 'Sinkhole IPv4 地址无效。')
    if (editor.sinkholeV6.trim() && !validIpv6(editor.sinkholeV6.trim())) return setFormError(isEnglish ? 'Sinkhole IPv6 address is invalid.' : 'Sinkhole IPv6 地址无效。')
    setSaving(true)
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) } : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(isEnglish ? 'Anti-spyware profile saved (not yet committed).' : '防间谍软件配置文件已保存（尚未提交）。', 'success'); setEditor(null); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Count', 'Policy Name', 'Threat Name', 'Severity', 'Action', 'Packet Capture']
    const lines = rows.map((row) => [row.name, row.location, row.count, row.policyName, row.threatName, row.severity, row.action, row.packetCapture].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'anti-spyware-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }
  const profileDialog = editor ? (
    <CwDialog title={isEnglish ? 'Anti-Spyware Profile' : '防间谍软件配置文件'} isEnglish={isEnglish} onCancel={() => setEditor(null)} onConfirm={() => void save()} confirmDisabled={saving || offline} confirmLabel={isEnglish ? 'OK' : '确定'} width={1040} className="cwui-sp-dialog">
      <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-sp-spy-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
      <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-sp-spy-description" className="cwui-input" value={editor.description} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
      <div className="cwui-dialog-tabs" role="tablist">
        {([['rules', 'Signature Policies', '签名策略'], ['exceptions', 'Signature Exceptions', '签名例外'], ['dns', 'DNS Policies', 'DNS 策略'], ['dns-exceptions', 'DNS Exceptions', 'DNS 例外'], ['inline', 'Inline Cloud Analysis', '内联云分析']] as Array<[SpyTab, string, string]>).map(([tabKey, en, zh]) => <button key={tabKey} type="button" role="tab" aria-selected={dialogTab === tabKey} className={`cwui-dialog-tab ${dialogTab === tabKey ? 'is-active' : ''}`} onClick={() => setDialogTab(tabKey)}>{isEnglish ? en : zh}</button>)}
      </div>
      <div className="cwui-sp-dialog-body">
        {dialogTab === 'rules' ? (
          <>
            <div className="cwui-sp-toolbar"><button type="button" className="cwui-btn" onClick={() => { setRuleDraft(defaultRule()); setRuleIndex(null); setRuleError('') }}><CirclePlus size={13} />{isEnglish ? 'Add' : '添加'}</button><span>{isEnglish ? 'Find Matching Signatures is available in the original Web UI.' : '匹配签名查询请在原版 Web UI 中使用。'}</span></div>
            <div className="cwui-sp-table-wrap">
              <table className="cwui-auth-grid cwui-sp-table">
                <thead><tr><th>{isEnglish ? 'POLICY NAME' : '策略名称'}</th><th>{isEnglish ? 'THREAT NAME' : '威胁名称'}</th><th>{isEnglish ? 'CATEGORY' : '分类'}</th><th>{isEnglish ? 'SEVERITY' : '严重性'}</th><th>{isEnglish ? 'ACTION' : '动作'}</th><th>{isEnglish ? 'PACKET CAPTURE' : '数据包捕获'}</th><th /></tr></thead>
                <tbody>
                  {editor.rules.length === 0 ? <tr><td colSpan={7} className="cwui-auth-empty" /></tr> : editor.rules.map((rule, index) => (
                    <tr key={rule.key}>
                      <td><button type="button" className="cwui-link" onClick={() => { setRuleDraft({ ...rule }); setRuleIndex(index); setRuleError('') }}>{rule.name}</button></td>
                      <td>{rule.threatName}</td><td>{rule.category}</td>
                      <td>{rule.severities.length > 0 ? rule.severities.map((item) => isEnglish ? severityLabel[item].en : severityLabel[item].zh).join(', ') : (isEnglish ? 'any' : '任意')}</td>
                      <td>{isEnglish ? ACTIONS.find((item) => item.value === rule.action)?.en : ACTIONS.find((item) => item.value === rule.action)?.label}</td>
                      <td>{isEnglish ? CAPTURES.find((item) => item.value === rule.packetCapture)?.en : CAPTURES.find((item) => item.value === rule.packetCapture)?.label}</td>
                      <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Move Up' : '上移'} disabled={index === 0} onClick={() => updateEditor({ rules: editor.rules.map((item, itemIndex) => itemIndex === index - 1 ? editor.rules[index] : itemIndex === index ? editor.rules[index - 1] : item) })}>↑</button><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Move Down' : '下移'} disabled={index === editor.rules.length - 1} onClick={() => updateEditor({ rules: editor.rules.map((item, itemIndex) => itemIndex === index + 1 ? editor.rules[index] : itemIndex === index ? editor.rules[index + 1] : item) })}>↓</button><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Clone' : '克隆'} onClick={() => { const copy = { ...rule, key: key(), name: `${rule.name}-copy` }; updateEditor({ rules: [...editor.rules, copy] }) }}><Copy size={13} /></button><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ rules: editor.rules.filter((item) => item.key !== rule.key) })}><CircleMinus size={13} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
        {dialogTab === 'exceptions' ? (
          <>
            <div className="cwui-sp-table-wrap">
              <table className="cwui-auth-grid cwui-sp-table">
                <thead><tr><th>{isEnglish ? 'THREAT ID' : '威胁 ID'}</th><th>{isEnglish ? 'ACTION' : '动作'}</th><th>{isEnglish ? 'PACKET CAPTURE' : '数据包捕获'}</th><th /></tr></thead>
                <tbody>
                  {editor.exceptions.length === 0 ? <tr><td colSpan={4} className="cwui-auth-empty" /></tr> : editor.exceptions.map((item, index) => (
                    <tr key={item.key}>
                      <td><input className="cwui-input" value={item.id} spellCheck={false} aria-label={isEnglish ? `Exception ID ${index + 1}` : `例外 ID ${index + 1}`} onChange={(event) => updateEditor({ exceptions: editor.exceptions.map((row) => row.key === item.key ? { ...row, id: event.target.value } : row) })} /></td>
                      <td><select className="cwui-select" value={item.action} onChange={(event) => updateEditor({ exceptions: editor.exceptions.map((row) => row.key === item.key ? { ...row, action: event.target.value as SpyAction } : row) })}>{ACTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.label}</option>)}</select></td>
                      <td><select className="cwui-select" value={item.packetCapture} onChange={(event) => updateEditor({ exceptions: editor.exceptions.map((row) => row.key === item.key ? { ...row, packetCapture: event.target.value as SpyCapture } : row) })}>{CAPTURES.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.label}</option>)}</select></td>
                      <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ exceptions: editor.exceptions.filter((row) => row.key !== item.key) })}><CircleMinus size={13} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" className="cwui-btn cwui-sp-add" onClick={() => updateEditor({ exceptions: [...editor.exceptions, defaultException()] })}><CirclePlus size={13} />{isEnglish ? 'Add' : '添加'}</button>
          </>
        ) : null}
        {dialogTab === 'dns' ? (
          <>
            <CwFormRow label={isEnglish ? 'Sinkhole IPv4 Address' : 'Sinkhole IPv4 地址'}><input id="cw-sp-spy-sink4" className="cwui-input" value={editor.sinkholeV4} spellCheck={false} placeholder="pan-sinkhole-default-ip" onChange={(event) => updateEditor({ sinkholeV4: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Sinkhole IPv6 Address' : 'Sinkhole IPv6 地址'}><input id="cw-sp-spy-sink6" className="cwui-input" value={editor.sinkholeV6} spellCheck={false} placeholder="::1" onChange={(event) => updateEditor({ sinkholeV6: event.target.value })} /></CwFormRow>
            <div className="cwui-section-title">{isEnglish ? 'DNS Record Type Actions' : 'DNS 记录类型动作'}</div>
            <CwFormRow label="SVCB (64)"><select id="cw-sp-spy-rtype-svcb" className="cwui-select" value={editor.rtypeSvcb} onChange={(event) => updateEditor({ rtypeSvcb: event.target.value as 'allow' | 'block' })}><option value="allow">{isEnglish ? 'Allow' : '允许'}</option><option value="block">{isEnglish ? 'Block' : '阻止'}</option></select></CwFormRow>
            <CwFormRow label="HTTPS (65)"><select id="cw-sp-spy-rtype-https" className="cwui-select" value={editor.rtypeHttps} onChange={(event) => updateEditor({ rtypeHttps: event.target.value as 'allow' | 'block' })}><option value="allow">{isEnglish ? 'Allow' : '允许'}</option><option value="block">{isEnglish ? 'Block' : '阻止'}</option></select></CwFormRow>
            <CwFormRow label="ANY (255)"><select id="cw-sp-spy-rtype-any" className="cwui-select" value={editor.rtypeAny} onChange={(event) => updateEditor({ rtypeAny: event.target.value as 'allow' | 'block' })}><option value="allow">{isEnglish ? 'Allow' : '允许'}</option><option value="block">{isEnglish ? 'Block' : '阻止'}</option></select></CwFormRow>
            <div className="cwui-sp-note">{isEnglish ? 'Domain lists and DNS Security categories are preserved from the existing configuration.' : '域名列表与 DNS 安全分类会保留现有配置。'}</div>
          </>
        ) : null}
        {dialogTab === 'dns-exceptions' ? (
          <>
            <div className="cwui-sp-table-wrap">
              <table className="cwui-auth-grid cwui-sp-table">
                <thead><tr><th>{isEnglish ? 'DOMAIN' : '域名'}</th><th>{isEnglish ? 'DESCRIPTION' : '描述'}</th><th /></tr></thead>
                <tbody>
                  {editor.whitelist.length === 0 ? <tr><td colSpan={3} className="cwui-auth-empty" /></tr> : editor.whitelist.map((item, index) => (
                    <tr key={item.key}>
                      <td><input className="cwui-input" value={item.domain} spellCheck={false} aria-label={isEnglish ? `Whitelist domain ${index + 1}` : `白名单域名 ${index + 1}`} onChange={(event) => updateEditor({ whitelist: editor.whitelist.map((row) => row.key === item.key ? { ...row, domain: event.target.value } : row) })} /></td>
                      <td><input className="cwui-input" value={item.description} spellCheck={false} aria-label={isEnglish ? `Whitelist description ${index + 1}` : `白名单描述 ${index + 1}`} onChange={(event) => updateEditor({ whitelist: editor.whitelist.map((row) => row.key === item.key ? { ...row, description: event.target.value } : row) })} /></td>
                      <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ whitelist: editor.whitelist.filter((row) => row.key !== item.key) })}><CircleMinus size={13} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" className="cwui-btn cwui-sp-add" onClick={() => updateEditor({ whitelist: [...editor.whitelist, { key: key(), domain: '', description: '' }] })}><CirclePlus size={13} />{isEnglish ? 'Add' : '添加'}</button>
          </>
        ) : null}
        {dialogTab === 'inline' ? (
          <>
            <label className="cwui-check"><input id="cw-sp-spy-cloud-inline" type="checkbox" checked={editor.cloudInlineAnalysis} onChange={(event) => updateEditor({ cloudInlineAnalysis: event.target.checked })} /><span>{isEnglish ? 'Enable Cloud Inline Analysis' : '启用云内联分析'}</span></label>
            <div className="cwui-sp-note">{isEnglish ? 'Inline cloud engines, exception URLs and IP lists are preserved from the existing configuration.' : '内联云分析引擎、例外 URL 与 IP 列表会保留现有配置。'}</div>
          </>
        ) : null}
        {formError ? <div className="cwui-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  ) : null
  const ruleDialog = editor && ruleDraft ? (
    <CwDialog title={isEnglish ? 'Signature Rule' : '签名规则'} isEnglish={isEnglish} onCancel={() => { setRuleDraft(null); setRuleIndex(null); setRuleError('') }} onConfirm={saveRuleDraft} confirmLabel={isEnglish ? 'OK' : '确定'} width={720} className="cwui-sp-dialog">
      <CwFormRow label={isEnglish ? 'Policy Name' : '策略名称'}><input id="cw-sp-spy-rule-name" className="cwui-input" value={ruleDraft.name} maxLength={31} spellCheck={false} onChange={(event) => setRuleDraft({ ...ruleDraft, name: event.target.value })} /></CwFormRow>
      <CwFormRow label={isEnglish ? 'Threat Name' : '威胁名称'}><input id="cw-sp-spy-rule-threat" className="cwui-input" value={ruleDraft.threatName} spellCheck={false} onChange={(event) => setRuleDraft({ ...ruleDraft, threatName: event.target.value })} /></CwFormRow>
      <CwFormRow label={isEnglish ? 'Category' : '分类'}><input id="cw-sp-spy-rule-category" className="cwui-input" value={ruleDraft.category} spellCheck={false} onChange={(event) => setRuleDraft({ ...ruleDraft, category: event.target.value })} /></CwFormRow>
      <CwFormRow label={isEnglish ? 'Severity' : '严重性'}><div className="cwui-sp-checks">{SEVERITIES.map((severity) => <label key={severity} className="cwui-check"><input type="checkbox" checked={ruleDraft.severities.includes(severity)} onChange={(event) => setRuleDraft({ ...ruleDraft, severities: event.target.checked ? [...new Set([...ruleDraft.severities, severity])] : ruleDraft.severities.filter((item) => item !== severity) })} /><span>{isEnglish ? severityLabel[severity].en : severityLabel[severity].zh}</span></label>)}</div></CwFormRow>
      <CwFormRow label={isEnglish ? 'Action' : '动作'}><select id="cw-sp-spy-rule-action" className="cwui-select" value={ruleDraft.action} onChange={(event) => setRuleDraft({ ...ruleDraft, action: event.target.value as SpyAction })}>{ACTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.label}</option>)}</select></CwFormRow>
      <CwFormRow label={isEnglish ? 'Packet Capture' : '数据包捕获'}><select id="cw-sp-spy-rule-capture" className="cwui-select" value={ruleDraft.packetCapture} onChange={(event) => setRuleDraft({ ...ruleDraft, packetCapture: event.target.value as SpyCapture })}>{CAPTURES.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.label}</option>)}</select></CwFormRow>
      {ruleDraft.action === 'block-ip' ? (
        <>
          <CwFormRow label={isEnglish ? 'Track By' : '追踪依据'}><select className="cwui-select" value={ruleDraft.trackBy} onChange={(event) => setRuleDraft({ ...ruleDraft, trackBy: event.target.value as 'source' | 'source-and-destination' })}><option value="source">{isEnglish ? 'Source' : '源'}</option><option value="source-and-destination">{isEnglish ? 'Source and Destination' : '源和目标'}</option></select></CwFormRow>
          <CwFormRow label={isEnglish ? 'Duration (seconds)' : '持续时间（秒）'}><input className="cwui-input" value={ruleDraft.duration} inputMode="numeric" onChange={(event) => setRuleDraft({ ...ruleDraft, duration: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
        </>
      ) : null}
      {ruleError ? <div className="cwui-form-error">{ruleError}</div> : null}
    </CwDialog>
  ) : null
  return (
    <div className="cwui-page cwui-sp-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load anti-spyware profiles: ' : '防间谍软件配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={filtered.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} canSelect={(row) => row.kind === 'profile'} rowClassName={(row) => row.kind === 'profile' ? 'cwui-sp-profile-row' : 'cwui-sp-child-row'} />
      <div className="cwui-sp-footer">
        <CwActionBar actions={[
          { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
          { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedKeys.length === 0 },
          { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedKeys.length !== 1 },
          { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
        ]} />
        <span className="cwui-sp-license">{isEnglish ? 'Threat Prevention or Advanced Threat Prevention License required for antivirus, anti-spyware, and vulnerability protection to function.' : '防病毒、防间谍软件和漏洞保护功能需要威胁防护或高级威胁防护许可证。'}</span>
      </div>
      {profileDialog}{ruleDialog}
    </div>
  )
}
