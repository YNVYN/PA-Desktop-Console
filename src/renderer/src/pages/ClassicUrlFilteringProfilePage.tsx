import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicSecurityProfiles2.css'

const DEVICE_NAME = 'localhost.localdomain'
type CategoryAction = 'allow' | 'alert' | 'block' | 'continue' | 'override'
type FlagKey =
  | 'containerPage' | 'logContainerPageOnly' | 'safeSearchEnforcement' | 'logXff'
  | 'logUserAgent' | 'logReferer' | 'localInlineCat' | 'cloudInlineCat'
const CATEGORY_ACTIONS: Array<{ value: CategoryAction; label: string; labelEn: string }> = [
  { value: 'allow', label: '允许', labelEn: 'Allow' },
  { value: 'alert', label: '告警', labelEn: 'Alert' },
  { value: 'block', label: '阻止', labelEn: 'Block' },
  { value: 'continue', label: '继续', labelEn: 'Continue' },
  { value: 'override', label: '覆盖', labelEn: 'Override' }
]
const CATEGORY_ACTION_TAGS: CategoryAction[] = ['override', 'block', 'continue', 'alert', 'allow']

const URL_CATEGORIES: Array<{ id: string; label: string; labelEn: string }> = [
  { id: 'malware', label: '恶意软件', labelEn: 'Malware' },
  { id: 'phishing', label: '网络钓鱼', labelEn: 'Phishing' },
  { id: 'command-and-control', label: '命令与控制（C2）', labelEn: 'Command and Control' },
  { id: 'hacking', label: '黑客攻击', labelEn: 'Hacking' },
  { id: 'high-risk', label: '高风险', labelEn: 'High Risk' },
  { id: 'extremism', label: '极端主义', labelEn: 'Extremism' },
  { id: 'proxy-avoidance-and-anonymizers', label: '代理规避与匿名工具', labelEn: 'Proxy Avoidance and Anonymizers' },
  { id: 'cryptocurrency', label: '加密货币', labelEn: 'Cryptocurrency' },
  { id: 'adult', label: '成人内容', labelEn: 'Adult' },
  { id: 'abused-drugs', label: '滥用药物', labelEn: 'Abused Drugs' },
  { id: 'alcohol-and-tobacco', label: '烟酒', labelEn: 'Alcohol and Tobacco' },
  { id: 'auctions', label: '拍卖', labelEn: 'Auctions' },
  { id: 'business-and-economy', label: '商业与经济', labelEn: 'Business and Economy' },
  { id: 'computer-and-internet-info', label: '计算机与互联网信息', labelEn: 'Computer and Internet Info' },
  { id: 'content-delivery-networks', label: '内容分发网络', labelEn: 'Content Delivery Networks' },
  { id: 'dating', label: '约会交友', labelEn: 'Dating' },
  { id: 'dynamic-dns', label: '动态 DNS', labelEn: 'Dynamic DNS' },
  { id: 'educational-institutions', label: '教育机构', labelEn: 'Educational Institutions' },
  { id: 'encrypted-dns', label: '加密 DNS', labelEn: 'Encrypted DNS' },
  { id: 'financial-services', label: '金融服务', labelEn: 'Financial Services' },
  { id: 'gambling', label: '赌博', labelEn: 'Gambling' },
  { id: 'games', label: '游戏', labelEn: 'Games' },
  { id: 'government', label: '政府', labelEn: 'Government' },
  { id: 'health-and-medicine', label: '健康与医疗', labelEn: 'Health and Medicine' },
  { id: 'home-and-garden', label: '家居与园艺', labelEn: 'Home and Garden' },
  { id: 'hunting-and-fishing', label: '狩猎与钓鱼', labelEn: 'Hunting and Fishing' },
  { id: 'insufficient-content', label: '内容不足', labelEn: 'Insufficient Content' },
  { id: 'internet-communications-and-telephony', label: '互联网通信与电话', labelEn: 'Internet Communications and Telephony' },
  { id: 'internet-portals', label: '互联网门户', labelEn: 'Internet Portals' },
  { id: 'job-search', label: '求职招聘', labelEn: 'Job Search' },
  { id: 'legal', label: '法律', labelEn: 'Legal' },
  { id: 'military', label: '军事', labelEn: 'Military' },
  { id: 'motor-vehicles', label: '机动车', labelEn: 'Motor Vehicles' },
  { id: 'music', label: '音乐', labelEn: 'Music' },
  { id: 'news', label: '新闻', labelEn: 'News' },
  { id: 'nudity', label: '裸露内容', labelEn: 'Nudity' },
  { id: 'online-storage-and-backup', label: '在线存储与备份', labelEn: 'Online Storage and Backup' },
  { id: 'peer-to-peer', label: 'P2P 对等网络', labelEn: 'Peer-to-Peer' },
  { id: 'personal-sites-and-blogs', label: '个人站点与博客', labelEn: 'Personal Sites and Blogs' },
  { id: 'private-ip-addresses', label: '私有 IP 地址', labelEn: 'Private IP Addresses' },
  { id: 'real-estate', label: '房地产', labelEn: 'Real Estate' },
  { id: 'recreation-and-hobbies', label: '休闲与爱好', labelEn: 'Recreation and Hobbies' },
  { id: 'reference-and-research', label: '参考与研究', labelEn: 'Reference and Research' },
  { id: 'religion', label: '宗教', labelEn: 'Religion' },
  { id: 'search-engines', label: '搜索引擎', labelEn: 'Search Engines' },
  { id: 'sex-education', label: '性教育', labelEn: 'Sex Education' },
  { id: 'shareware-and-freeware', label: '共享软件与免费软件', labelEn: 'Shareware and Freeware' },
  { id: 'shopping', label: '购物', labelEn: 'Shopping' },
  { id: 'social-networking', label: '社交网络', labelEn: 'Social Networking' },
  { id: 'society', label: '社会', labelEn: 'Society' },
  { id: 'sports', label: '体育', labelEn: 'Sports' },
  { id: 'streaming-media', label: '流媒体', labelEn: 'Streaming Media' },
  { id: 'stock-advice-and-tools', label: '股票建议与工具', labelEn: 'Stock Advice and Tools' },
  { id: 'swimsuits-and-intimate-apparel', label: '泳装与内衣', labelEn: 'Swimsuits and Intimate Apparel' },
  { id: 'training-and-tools', label: '培训与工具', labelEn: 'Training and Tools' },
  { id: 'translation', label: '翻译', labelEn: 'Translation' },
  { id: 'travel', label: '旅游', labelEn: 'Travel' },
  { id: 'unknown', label: '未知', labelEn: 'Unknown' },
  { id: 'web-advertisements', label: '网络广告', labelEn: 'Web Advertisements' },
  { id: 'web-based-email', label: '网页邮箱', labelEn: 'Web-Based Email' },
  { id: 'web-hosting', label: '网站托管', labelEn: 'Web Hosting' },
  { id: 'weapons', label: '武器', labelEn: 'Weapons' }
]

const FLAG_DEFS: Array<{ key: FlagKey; tag: string; label: string; labelEn: string; hint: string; hintEn: string }> = [
  {
    key: 'safeSearchEnforcement',
    tag: 'safe-search-enforcement',
    label: '强制安全搜索',
    labelEn: 'Enforce Safe Search',
    hint: '对支持的搜索引擎强制开启安全搜索，减少成人内容结果。',
    hintEn: 'Force Safe Search on supported search engines to reduce adult results.'
  },
  {
    key: 'containerPage',
    tag: 'enable-container-page',
    label: '启用容器页面',
    labelEn: 'Enable Container Page',
    hint: '识别并阻止容器页面，避免通过容器绕过 URL 分类。',
    hintEn: 'Detect and block container pages used to bypass URL categorization.'
  },
  {
    key: 'logContainerPageOnly',
    tag: 'log-container-page-only',
    label: '仅记录容器页面',
    labelEn: 'Log Container Page Only',
    hint: '仅记录容器页面本身，不记录其中加载的子页面。',
    hintEn: 'Log only the container page, not the child pages loaded inside it.'
  },
  {
    key: 'logXff',
    tag: 'log-http-hdr-xff',
    label: '记录 X-Forwarded-For',
    labelEn: 'Log X-Forwarded-For',
    hint: '在 URL 日志中记录 HTTP X-Forwarded-For 字段。',
    hintEn: 'Include the HTTP X-Forwarded-For header in URL logs.'
  },
  {
    key: 'logUserAgent',
    tag: 'log-http-hdr-user-agent',
    label: '记录 User-Agent',
    labelEn: 'Log User-Agent',
    hint: '在 URL 日志中记录客户端 User-Agent。',
    hintEn: 'Include the client User-Agent header in URL logs.'
  },
  {
    key: 'logReferer',
    tag: 'log-http-hdr-referer',
    label: '记录 Referer',
    labelEn: 'Log Referer',
    hint: '在 URL 日志中记录 HTTP Referer 字段。',
    hintEn: 'Include the HTTP Referer header in URL logs.'
  },
  {
    key: 'localInlineCat',
    tag: 'local-inline-cat',
    label: '本地在线分类',
    labelEn: 'Local Inline Categorization',
    hint: '对未知 URL 使用防火墙本地在线分类引擎。',
    hintEn: 'Use the firewall local inline categorization engine for unknown URLs.'
  },
  {
    key: 'cloudInlineCat',
    tag: 'cloud-inline-cat',
    label: '云端在线分类',
    labelEn: 'Cloud Inline Categorization',
    hint: '对未知 URL 使用云端在线分类服务。',
    hintEn: 'Use the cloud inline categorization service for unknown URLs.'
  }
]

const URL_CATEGORY_BY_ID = Object.fromEntries(URL_CATEGORIES.map((category) => [category.id, category]))
const FLAG_BY_KEY = Object.fromEntries(FLAG_DEFS.map((flag) => [flag.key, flag])) as Record<FlagKey, typeof FLAG_DEFS[number]>
type FlagState = Record<FlagKey, boolean>
interface UrlEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  actions: Record<string, CategoryAction>
  flags: FlagState
  entry: XmlElement | null
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function removeChildren(parent: XmlElement, tag: string): void { parent.children = parent.children.filter((child) => child.tag !== tag) }
function setText(parent: XmlElement, tag: string, value: string): void { removeChildren(parent, tag); if (!value) return; const node = emptyElement(tag); node.text = value; parent.children.push(node) }
function readText(parent: XmlElement | null | undefined, tag: string): string { return childOf(parent, tag)?.text?.trim() ?? '' }
function defaultFlags(): FlagState { return Object.fromEntries(FLAG_DEFS.map((flag) => [flag.key, false])) as unknown as FlagState }
function defaultActions(): Record<string, CategoryAction> { const actions: Record<string, CategoryAction> = {}; for (const category of URL_CATEGORIES) actions[category.id] = 'allow'; return actions }
function readActions(entry: XmlElement | null): Record<string, CategoryAction> {
  const actions = defaultActions()
  if (!entry) return actions
  for (const action of CATEGORY_ACTION_TAGS) {
    if (action === 'allow') continue
    for (const member of childOf(entry, action)?.children ?? []) {
      if (member.tag !== 'member') continue
      const id = member.text?.trim()
      if (id) actions[id] = action
    }
  }
  for (const member of childOf(entry, 'allow')?.children ?? []) {
    if (member.tag !== 'member') continue
    const id = member.text?.trim()
    if (id && !actions[id]) actions[id] = 'allow'
  }
  return actions
}
function readFlags(entry: XmlElement | null): FlagState { const flags = defaultFlags(); if (!entry) return flags; for (const flag of FLAG_DEFS) flags[flag.key] = readText(entry, flag.tag) === 'yes'; return flags }
function applyEditor(editor: UrlEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())
  for (const action of ['allow', 'alert', 'block', 'continue', 'override'] as CategoryAction[]) {
    removeChildren(entry, action)
    const members = Object.entries(editor.actions).filter(([, value]) => value === action).map(([id]) => id)
    if (members.length === 0) continue
    const node = emptyElement(action)
    for (const member of members) { const element = emptyElement('member'); element.text = member; node.children.push(element) }
    entry.children.push(node)
  }
  for (const flag of FLAG_DEFS) { if (editor.flags[flag.key]) setText(entry, flag.tag, 'yes'); else removeChildren(entry, flag.tag) }
  return entry
}
function summarizeActions(actions: Record<string, CategoryAction>): Record<CategoryAction, number> {
  const counts: Record<CategoryAction, number> = { allow: 0, alert: 0, block: 0, continue: 0, override: 0 }
  for (const value of Object.values(actions)) counts[value] += 1
  return counts
}
const TRACKED_FLAGS: FlagKey[] = ['containerPage', 'logContainerPageOnly', 'safeSearchEnforcement', 'logXff', 'logUserAgent', 'logReferer']
const INLINE_FLAGS: FlagKey[] = ['localInlineCat', 'cloudInlineCat']

export function ClassicUrlFilteringProfilePage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsys }, { key: 'profiles' }, { key: 'url-filtering' }], [vsys])
  const baseXPath = useMemo(() => `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/url-filtering`, [vsys])
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<UrlEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<'categories' | 'settings' | 'credentials' | 'headers' | 'inline'>('categories')
  const [categoryQuery, setCategoryQuery] = useState('')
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
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [baseXPath, reloadKey, steps])

  const profiles = useMemo(() => [...entries]
    .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    .map((entry) => ({ entry, name: entry.attributes.name ?? '', actions: readActions(entry) })), [entries])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return profiles
    return profiles.filter((profile) => [profile.name, readText(profile.entry, 'description'), ...Object.keys(profile.actions)].join(' ').toLowerCase().includes(needle))
  }, [profiles, query])
  const location = vsys
  const locationFor = (name: string): string => name === 'default' ? (isEnglish ? 'Predefined' : '预定义') : vsys
  const profileLabel = (category: string): string => { const item = URL_CATEGORY_BY_ID[category]; return item ? (isEnglish ? item.labelEn : item.label) : category }
  const availableCategories = useMemo(() => {
    if (!editor) return URL_CATEGORIES
    const known = new Set(URL_CATEGORIES.map((item) => item.id))
    return [...URL_CATEGORIES, ...Object.keys(editor.actions).filter((id) => !known.has(id)).map((id) => ({ id, label: id, labelEn: id }))]
  }, [editor])
  const visibleCategories = availableCategories.filter((category) => !categoryQuery.trim() || [category.id, category.label, category.labelEn].join(' ').toLowerCase().includes(categoryQuery.trim().toLowerCase()))
  const openCreate = (): void => { setEditor({ isNew: true, originalName: '', name: '', description: '', actions: defaultActions(), flags: defaultFlags(), entry: null }); setDialogTab('categories'); setCategoryQuery(''); setFormError('') }
  const openEdit = (entry: XmlElement): void => { const name = entry.attributes.name ?? ''; setEditor({ isNew: false, originalName: name, name, description: readText(entry, 'description'), actions: readActions(entry), flags: readFlags(entry), entry: cloneElement(entry) }); setDialogTab('categories'); setCategoryQuery(''); setFormError('') }
  const cloneSelected = (): void => {
    if (selectedKeys.length !== 1) return
    const entry = entries.find((item) => (item.attributes.name ?? '') === selectedKeys[0]); if (!entry) return
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? ''), 31)
    setEditor({ isNew: true, originalName: '', name, description: readText(entry, 'description'), actions: readActions(entry), flags: readFlags(entry), entry: null }); setDialogTab('categories'); setCategoryQuery(''); setFormError('')
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedKeys.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete URL Filtering Profile' : '删除 URL 过滤配置文件', message: isEnglish ? `Delete ${selectedKeys.length} selected URL filtering profile(s)?` : `确定删除选中的 ${selectedKeys.length} 个 URL 过滤配置文件吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    try {
      for (const name of selectedKeys) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      setSelectedKeys([]); notify(isEnglish ? 'URL filtering profile deleted (not yet committed).' : 'URL 过滤配置文件已删除（尚未提交）。', 'success'); reload()
    } catch (deleteError) { notify(messageOf(deleteError), 'error') }
  }
  const updateEditor = (patch: Partial<UrlEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setFormError('') }
  const save = async (): Promise<void> => {
    if (!editor || offline || saving) return
    const name = editor.name.trim()
    if (!/^[a-zA-Z0-9._-]{1,31}$/.test(name)) { setFormError(isEnglish ? 'Profile name must be 1–31 letters, digits, dots, underscores or hyphens.' : '配置文件名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (editor.isNew && entries.some((item) => (item.attributes.name ?? '').toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。'); return }
    if (editor.description.trim().length > 255) { setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。'); return }
    setSaving(true)
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) } : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(isEnglish ? `URL filtering profile “${name}” saved (not yet committed).` : `URL 过滤配置文件“${name}”已保存（尚未提交）。`, 'success')
      setEditor(null); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Site Access', 'User Credential Submission', 'HTTP Header Insertion']
    const lines = filtered.map((profile) => {
      const c = summarizeActions(profile.actions)
      const site = [`${isEnglish ? 'Allow' : '允许'} (${c.allow})`, `${isEnglish ? 'Alert' : '告警'} (${c.alert})`, `${isEnglish ? 'Continue' : '继续'} (${c.continue})`, `${isEnglish ? 'Block' : '阻止'} (${c.block})`, `${isEnglish ? 'Override' : '覆盖'} (${c.override})`].join('; ')
      return [profile.name, locationFor(profile.name), site, childOf(profile.entry, 'credential-enforcement') ? 'Configured' : '', childOf(profile.entry, 'http-header-insertion') ? 'Configured' : ''].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')
    })
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'url-filtering-profiles.csv'; anchor.click(); URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 190, render: (row: typeof filtered[number]) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 110, render: (row: typeof filtered[number]) => locationFor(row.name) },
    { key: 'site', label: isEnglish ? 'SITE ACCESS' : '站点访问', width: 330, render: (row: typeof filtered[number]) => { const c = summarizeActions(row.actions); return (['allow', 'alert', 'continue', 'block', 'override'] as CategoryAction[]).filter((key) => c[key] > 0).map((key) => `${isEnglish ? (key === 'allow' ? 'Allow' : key === 'alert' ? 'Alert' : key === 'continue' ? 'Continue' : key === 'block' ? 'Block' : 'Override') : (key === 'allow' ? '允许' : key === 'alert' ? '告警' : key === 'continue' ? '继续' : key === 'block' ? '阻止' : '覆盖')} (${c[key]})`).join(', ') } },
    { key: 'cred', label: isEnglish ? 'USER CREDENTIAL SUBMISSION' : '用户凭据提交', width: 180, render: (row: typeof filtered[number]) => childOf(row.entry, 'credential-enforcement') ? (isEnglish ? 'Configured' : '已配置') : '—' },
    { key: 'headers', label: isEnglish ? 'HTTP HEADER INSERTION' : 'HTTP 标头插入', width: 180, render: (row: typeof filtered[number]) => childOf(row.entry, 'http-header-insertion') ? (isEnglish ? 'Configured' : '已配置') : '—' }
  ]
  const tabs: Array<{ key: typeof dialogTab; label: string }> = [
    { key: 'categories', label: isEnglish ? 'Categories' : '类别' },
    { key: 'settings', label: isEnglish ? 'URL Filtering Settings' : 'URL 过滤设置' },
    { key: 'credentials', label: isEnglish ? 'User Credential Detection' : '用户凭据检测' },
    { key: 'headers', label: isEnglish ? 'HTTP Header Insertion' : 'HTTP 标头插入' },
    { key: 'inline', label: isEnglish ? 'Inline Categorization' : '内联分类' }
  ]
  const dialog = editor ? (
    <CwDialog title={isEnglish ? 'URL Filtering Profile' : 'URL 过滤配置文件'} isEnglish={isEnglish} onCancel={() => setEditor(null)} onConfirm={() => void save()} confirmDisabled={saving || offline} width={900} className="cwui-urlf-dialog">
      <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-sp-urlf-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
      <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-sp-urlf-description" className="cwui-input" value={editor.description} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
      <div className="cwui-dialog-tabs" role="tablist">{tabs.map((tab) => <button key={tab.key} type="button" role="tab" aria-selected={dialogTab === tab.key} className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`} onClick={() => setDialogTab(tab.key)}>{tab.label}</button>)}</div>
      {dialogTab === 'categories' ? (
        <div className="cwui-form">
          <div className="cwui-topline"><input id="cw-sp-urlf-category-search" className="cwui-input" value={categoryQuery} onChange={(event) => setCategoryQuery(event.target.value)} placeholder={isEnglish ? 'Search categories' : '搜索类别'} /></div>
          <div className="cwui-auth-grid-wrap cwui-urlf-category-grid">
            <table className="cwui-auth-grid">
              <thead><tr><th>{isEnglish ? 'CATEGORY' : '类别'}</th><th>{isEnglish ? 'SITE ACCESS' : '站点访问'}</th><th>{isEnglish ? 'USER CREDENTIAL SUBMISSION' : '用户凭据提交'}</th></tr></thead>
              <tbody>{visibleCategories.map((category) => (
                <tr key={category.id}><td>{isEnglish ? category.labelEn : category.label}</td><td><select className="cwui-select" aria-label={category.id} value={editor.actions[category.id] ?? 'allow'} onChange={(event) => updateEditor({ actions: { ...editor.actions, [category.id]: event.target.value as CategoryAction } })}>{CATEGORY_ACTIONS.map((action) => <option key={action.value} value={action.value}>{isEnglish ? action.labelEn : action.label}</option>)}</select></td><td>{isEnglish ? 'Default' : '默认'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      ) : null}
      {dialogTab === 'settings' ? (
        <div className="cwui-form">
          {TRACKED_FLAGS.map((key) => { const flag = FLAG_BY_KEY[key]; return <CwFormRow key={key} label={isEnglish ? flag.labelEn : flag.label}><label className="cwui-check"><input type="checkbox" checked={editor.flags[key]} onChange={(event) => updateEditor({ flags: { ...editor.flags, [key]: event.target.checked } })} /><span>{isEnglish ? flag.hintEn : flag.hint}</span></label></CwFormRow> })}
        </div>
      ) : null}
      {dialogTab === 'inline' ? (
        <div className="cwui-form">
          {INLINE_FLAGS.map((key) => { const flag = FLAG_BY_KEY[key]; return <CwFormRow key={key} label={isEnglish ? flag.labelEn : flag.label}><label className="cwui-check"><input type="checkbox" checked={editor.flags[key]} onChange={(event) => updateEditor({ flags: { ...editor.flags, [key]: event.target.checked } })} /><span>{isEnglish ? flag.hintEn : flag.hint}</span></label></CwFormRow> })}
        </div>
      ) : null}
      {dialogTab === 'credentials' || dialogTab === 'headers' ? <div className="cwui-form"><div className="cwui-form-note">{isEnglish ? 'The existing configuration is preserved. Use the original Web UI for detailed rule editing.' : '已有配置将原样保留；详细规则编辑请使用原版 Web UI。'}</div></div> : null}
      {formError ? <div className="cwui-form-error">{formError}</div> : null}
    </CwDialog>
  ) : null
  return (
    <div className="cwui-page cwui-urlf-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load URL filtering profiles: ' : 'URL 过滤配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={filtered.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={filtered} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedKeys.length === 0 },
        { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedKeys.length !== 1 },
        { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
      ]} />
      {dialog}
      <div className="cwui-form-note">{isEnglish ? 'License required for URL Filtering to function. * indicates custom URL category, + indicates external dynamic list.' : 'URL 过滤功能需要许可证。* 表示自定义 URL 类别，+ 表示外部动态列表。'}</div>
    </div>
  )
}
