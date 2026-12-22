import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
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
import { uniqueCopyName } from '../lib/copyName'
import { messageOf, unwrap } from '../lib/api'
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
import './UrlFilteringProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'

type CategoryAction = 'allow' | 'alert' | 'block' | 'continue' | 'override'
type FlagKey =
  | 'containerPage'
  | 'logContainerPageOnly'
  | 'safeSearchEnforcement'
  | 'logXff'
  | 'logUserAgent'
  | 'logReferer'
  | 'localInlineCat'
  | 'cloudInlineCat'

const CATEGORY_ACTIONS: Array<{ value: CategoryAction; label: string; labelEn: string; tone: 'neutral' | 'blue' | 'red' | 'amber' | 'violet' }> = [
  { value: 'allow', label: '允许', labelEn: 'Allow', tone: 'neutral' },
  { value: 'alert', label: '告警', labelEn: 'Alert', tone: 'blue' },
  { value: 'block', label: '阻止', labelEn: 'Block', tone: 'red' },
  { value: 'continue', label: '继续', labelEn: 'Continue', tone: 'amber' },
  { value: 'override', label: '覆盖（需密码）', labelEn: 'Override', tone: 'violet' }
]

const CATEGORY_ACTION_TAGS: CategoryAction[] = ['override', 'block', 'continue', 'alert', 'allow']

interface UrlCategoryDef {
  id: string
  label: string
  labelEn: string
}

const URL_CATEGORIES: UrlCategoryDef[] = [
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

const URL_CATEGORY_BY_ID: Record<string, UrlCategoryDef> = Object.fromEntries(
  URL_CATEGORIES.map((category) => [category.id, category])
)

const BASELINE_BLOCK_CATEGORIES = ['malware', 'phishing', 'command-and-control', 'hacking', 'high-risk', 'extremism']

interface FlagDef {
  key: FlagKey
  tag: string
  label: string
  labelEn: string
  hint: string
  hintEn: string
}

const FLAG_DEFS: FlagDef[] = [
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

const FLAG_BY_KEY: Record<FlagKey, FlagDef> = Object.fromEntries(
  FLAG_DEFS.map((flag) => [flag.key, flag])
) as Record<FlagKey, FlagDef>

type FlagState = Record<FlagKey, boolean>

interface ProfileEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  actions: Record<string, CategoryAction>
  flags: FlagState
  entry: XmlElement | null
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

function defaultFlags(): FlagState {
  return Object.fromEntries(FLAG_DEFS.map((flag) => [flag.key, false])) as unknown as FlagState
}

function defaultActions(): Record<string, CategoryAction> {
  const actions: Record<string, CategoryAction> = {}
  for (const category of URL_CATEGORIES) actions[category.id] = 'allow'
  return actions
}

function readActions(entry: XmlElement | null): Record<string, CategoryAction> {
  const actions = defaultActions()
  if (!entry) return actions
  for (const action of CATEGORY_ACTION_TAGS) {
    if (action === 'allow') continue
    const node = childOf(entry, action)
    for (const member of node?.children ?? []) {
      if (member.tag !== 'member') continue
      const id = member.text?.trim()
      if (id) actions[id] = action
    }
  }
  const allowNode = childOf(entry, 'allow')
  for (const member of allowNode?.children ?? []) {
    if (member.tag !== 'member') continue
    const id = member.text?.trim()
    if (id && !actions[id]) actions[id] = 'allow'
  }
  return actions
}

function readFlags(entry: XmlElement | null): FlagState {
  const flags = defaultFlags()
  if (!entry) return flags
  for (const flag of FLAG_DEFS) flags[flag.key] = readText(entry, flag.tag) === 'yes'
  return flags
}

function applyEditor(editor: ProfileEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())
  for (const action of ['allow', 'alert', 'block', 'continue', 'override'] as CategoryAction[]) {
    removeChildren(entry, action)
    const members = Object.entries(editor.actions)
      .filter(([, value]) => value === action)
      .map(([id]) => id)
    if (members.length === 0) continue
    const node = emptyElement(action)
    for (const member of members) {
      const element = emptyElement('member')
      element.text = member
      node.children.push(element)
    }
    entry.children.push(node)
  }
  for (const flag of FLAG_DEFS) {
    if (editor.flags[flag.key]) setText(entry, flag.tag, 'yes')
    else removeChildren(entry, flag.tag)
  }
  return entry
}

function summarizeActions(actions: Record<string, CategoryAction>): Record<CategoryAction, number> {
  const counts: Record<CategoryAction, number> = { allow: 0, alert: 0, block: 0, continue: 0, override: 0 }
  for (const value of Object.values(actions)) counts[value] += 1
  return counts
}

export function UrlFilteringProfilesPage(): JSX.Element {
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
      { key: 'url-filtering' }
    ],
    [vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/url-filtering`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<ProfileEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [categoryQuery, setCategoryQuery] = useState('')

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
      const actions = readActions(entry)
      return [entry.attributes.name ?? '', readText(entry, 'description'), ...Object.keys(actions)].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const availableCategories = useMemo(() => {
    const known = new Set(URL_CATEGORIES.map((category) => category.id))
    const extras = editor
      ? Object.keys(editor.actions)
          .filter((id) => !known.has(id))
          .map((id) => ({ id, label: id, labelEn: id }))
      : []
    return [...URL_CATEGORIES, ...extras]
  }, [editor])

  const filteredCategories = useMemo(() => {
    const needle = categoryQuery.trim().toLowerCase()
    if (!needle) return availableCategories
    return availableCategories.filter((category) =>
      [category.id, category.label, category.labelEn].join(' ').toLowerCase().includes(needle)
    )
  }, [availableCategories, categoryQuery])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      actions: defaultActions(),
      flags: defaultFlags(),
      entry: null
    })
    setDirty(false)
    setFormError('')
    setCategoryQuery('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      description: readText(entry, 'description'),
      actions: readActions(entry),
      flags: readFlags(entry),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
    setCategoryQuery('')
  }

  const openCopy = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      31
    )
    setEditor({
      isNew: true,
      originalName: '',
      name,
      description: readText(entry, 'description'),
      actions: readActions(entry),
      flags: readFlags(entry),
      entry: null
    })
    setDirty(false)
    setFormError('')
    setCategoryQuery('')
  }

  const updateEditor = (patch: Partial<ProfileEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const setCategoryAction = (id: string, action: CategoryAction): void => {
    if (!editor) return
    updateEditor({ actions: { ...editor.actions, [id]: action } })
  }

  const applyBaseline = (): void => {
    if (!editor) return
    const next = { ...editor.actions }
    for (const id of BASELINE_BLOCK_CATEGORIES) next[id] = 'block'
    updateEditor({ actions: next })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this URL filtering profile will be lost on close.' : '当前 URL 过滤配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Profile name must be 1–31 characters using letters, numbers, ".", "_" or "-".' : '配置文件名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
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
          ? isEnglish ? `URL filtering profile “${name}” created (not yet committed).` : `已创建 URL 过滤配置文件“${name}”（尚未提交）。`
          : isEnglish ? `URL filtering profile “${name}” saved (not yet committed).` : `已保存 URL 过滤配置文件“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete URL Filtering Profile' : '删除 URL 过滤配置文件',
      message: isEnglish ? `Delete profile “${name}”?` : `确定删除 URL 过滤配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security policies referencing this profile may need to be updated.']
        : ['删除会写入候选配置，提交后生效。', '引用此配置文件的安全策略可能需要同步调整。'],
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
      notify(isEnglish ? `URL filtering profile “${name}” deleted (not yet committed).` : `已删除 URL 过滤配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const actionLabel = (action: CategoryAction): string => {
    const option = CATEGORY_ACTIONS.find((item) => item.value === action)
    return isEnglish ? option?.labelEn ?? action : option?.label ?? action
  }

  const categoryLabel = (category: UrlCategoryDef): string => (isEnglish ? category.labelEn : category.label)
  const editorCounts = editor ? summarizeActions(editor.actions) : null
  const activeActionSummary = (actions: Record<string, CategoryAction>): string => {
    const counts = summarizeActions(actions)
    return CATEGORY_ACTIONS.filter((option) => counts[option.value] > 0)
      .map((option) => `${isEnglish ? option.labelEn : option.label} ${counts[option.value]}`)
      .join(' · ')
  }

  return (
    <div className="page url-filtering-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Security Profiles > URL Filtering' : '对象 > 安全配置文件 > URL 过滤'}
        title={isEnglish ? 'URL Filtering' : 'URL 过滤'}
        description={isEnglish ? 'Assign an action to each URL category and manage Safe Search, container pages and logging.' : '为每个 URL 分类设置允许、告警、阻止、继续或密码覆盖动作，并配置安全搜索、容器页面与日志选项。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：URL 过滤编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load URL filtering profiles: ' : 'URL 过滤配置文件读取失败：'}
          {error}
          <button type="button" className="text-link url-filtering-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel url-filtering-panel">
        <div className="panel-toolbar url-filtering-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search URL filtering profiles...' : '搜索 URL 过滤配置文件...'}
          />
          <div className="toolbar-meta url-filtering-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add URL Filtering Profile' : '新建 URL 过滤配置文件'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck size={26} />}
            title={query ? (isEnglish ? 'No matching profiles' : '没有匹配的配置文件') : (isEnglish ? 'No URL filtering profiles yet' : '还没有 URL 过滤配置文件')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile and set category actions from the readable category list; Safe Search and logging are simple switches.'
                  : '创建配置文件后按中文分类名称选择动作，无需输入分类关键字；安全搜索、容器页面与日志选项均可开关配置。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add URL Filtering Profile' : '新建 URL 过滤配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table url-filtering-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Description' : '描述'}</th>
                  <th>{isEnglish ? 'Category Actions' : '分类动作'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const actions = readActions(entry)
                  const counts = summarizeActions(actions)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="url-filtering-name">
                          <span className="url-filtering-icon"><ShieldCheck size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td className="url-filtering-desc">{readText(entry, 'description') || <span className="muted">—</span>}</td>
                      <td>
                        <div className="url-filtering-summary">
                          {counts.block + counts.alert + counts.continue + counts.override === 0 ? (
                            <span className="muted">{isEnglish ? 'All categories allowed' : '全部允许'}</span>
                          ) : (
                            <>
                              {counts.block > 0 ? <Badge tone="red">{isEnglish ? `Block ${counts.block}` : `阻止 ${counts.block}`}</Badge> : null}
                              {counts.override > 0 ? <Badge tone="violet">{isEnglish ? `Override ${counts.override}` : `覆盖 ${counts.override}`}</Badge> : null}
                              {counts.continue > 0 ? <Badge tone="amber">{isEnglish ? `Continue ${counts.continue}` : `继续 ${counts.continue}`}</Badge> : null}
                              {counts.alert > 0 ? <Badge tone="blue">{isEnglish ? `Alert ${counts.alert}` : `告警 ${counts.alert}`}</Badge> : null}
                            </>
                          )}
                        </div>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => openCopy(entry)} disabled={offline || loading}>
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
              ? isEnglish ? 'Add URL Filtering Profile' : '新建 URL 过滤配置文件'
              : isEnglish ? `Edit “${editor.name}”` : `编辑 URL 过滤配置文件“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={1080}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="url-filtering-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save URL Filtering Profile' : '保存 URL 过滤配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="url-filtering-editor">
            <section className="url-filtering-section">
              <div className="url-filtering-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <div className="url-filtering-basic-grid">
                <Field
                  label={isEnglish ? 'Profile Name' : '配置文件名称'}
                  required
                  hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters, for example URL-OUTBOUND.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符，例如 URL-OUTBOUND。'}
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={31}
                    placeholder={isEnglish ? 'for example URL-OUTBOUND' : '例如 URL-OUTBOUND'}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Description (optional)' : '描述（可选）'} hint={isEnglish ? 'Maximum 255 characters.' : '最多 255 个字符，用于说明该 URL 过滤配置文件的用途。'}>
                  <TextInput
                    value={editor.description}
                    maxLength={255}
                    placeholder={isEnglish ? 'Optional description' : '可选说明'}
                    onChange={(event) => updateEditor({ description: event.target.value })}
                  />
                </Field>
              </div>
            </section>

            <section className="url-filtering-section">
              <div className="url-filtering-section-head">
                <div>
                  <h3>{isEnglish ? 'URL Category Actions' : 'URL 分类动作'}</h3>
                  <p>
                    {isEnglish
                      ? 'Choose an action for each URL category. Unlisted categories default to Allow.'
                      : '为每个 URL 分类选择处理动作；未单独设置时默认允许。'}
                  </p>
                </div>
                <Button variant="secondary" size="sm" icon={<ShieldCheck size={14} />} onClick={applyBaseline}>
                  {isEnglish ? 'Block Malware / Phishing / C2 / Hacking' : '一键阻止恶意/钓鱼/C2/入侵'}
                </Button>
              </div>
              <div className="url-filtering-category-toolbar">
                <SearchInput
                  value={categoryQuery}
                  onChange={setCategoryQuery}
                  placeholder={isEnglish ? 'Filter URL categories by name or keyword...' : '按分类名称或关键字筛选...'}
                />
                {editorCounts ? (
                  <div className="url-filtering-category-counts">
                    {CATEGORY_ACTIONS.filter((option) => editorCounts[option.value] > 0).map((option) => (
                      <Badge key={option.value} tone={option.tone}>{actionLabel(option.value)} {editorCounts[option.value]}</Badge>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="url-filtering-category-wrap">
                <table className="url-filtering-category-table">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'URL Category' : 'URL 分类'}</th>
                      <th>{isEnglish ? 'Action' : '处理动作'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCategories.map((category) => (
                      <tr key={category.id}>
                        <td>
                          <div className="url-filtering-category-name">
                            <strong>{categoryLabel(category)}</strong>
                            <code>{category.id}</code>
                          </div>
                        </td>
                        <td>
                          <SelectInput
                            value={editor.actions[category.id] ?? 'allow'}
                            aria-label={isEnglish ? `${category.labelEn} action` : `${category.label}动作`}
                            onChange={(event) => setCategoryAction(category.id, event.target.value as CategoryAction)}
                          >
                            {CATEGORY_ACTIONS.map((option) => (
                              <option key={option.value} value={option.value}>{actionLabel(option.value)}</option>
                            ))}
                          </SelectInput>
                        </td>
                      </tr>
                    ))}
                    {filteredCategories.length === 0 ? (
                      <tr><td colSpan={2}><div className="url-filtering-no-category">{isEnglish ? 'No categories match this filter.' : '没有匹配的分类。'}</div></td></tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              <div className="url-filtering-category-hint">
                {isEnglish ? `Showing ${filteredCategories.length} of ${availableCategories.length} categories.` : `显示 ${filteredCategories.length} / ${availableCategories.length} 个分类。`}
              </div>
            </section>

            <section className="url-filtering-section">
              <div className="url-filtering-section-head">
                <div>
                  <h3>{isEnglish ? 'Security & Logging Options' : '安全与日志选项'}</h3>
                  <p>{isEnglish ? 'Common WebUI options; other advanced fields are preserved when editing.' : '常用 WebUI 选项；编辑已有配置文件时，其他高级字段会原样保留。'}</p>
                </div>
              </div>
              <div className="url-filtering-flag-grid">
                {FLAG_DEFS.map((flag) => (
                  <div className="url-filtering-flag-item" key={flag.key}>
                    <Checkbox
                      checked={editor.flags[flag.key]}
                      onChange={(event) => updateEditor({ flags: { ...editor.flags, [flag.key]: event.target.checked } })}
                      label={isEnglish ? flag.labelEn : flag.label}
                    />
                    <small>{isEnglish ? flag.hintEn : flag.hint}</small>
                  </div>
                ))}
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="url-filtering-editor-note">
              {isEnglish ? 'Actions are written for every listed category; the profile is saved to the candidate configuration only and takes effect after commit.' : '保存时会为列表中每个分类写入明确动作；仅写入候选配置，提交后生效。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
