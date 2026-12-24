import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleSlash,
  Copy,
  KeyRound,
  Pencil,
  Plus,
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
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './AuthenticationPolicyPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type TabKey = 'general' | 'source' | 'destination' | 'service' | 'actions'

interface AuthRuleRow {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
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

interface AuthRuleEditor extends Omit<AuthRuleRow, 'entry'> {
  isNew: boolean
  originalName: string
  entry: XmlElement | null
}

interface Options {
  zone: string[]
  address: string[]
  service: string[]
  tag: string[]
  enforcement: string[]
  logSetting: string[]
  urlCategory: string[]
}

const EMPTY_OPTIONS: Options = {
  zone: ['any'],
  address: ['any'],
  service: ['any', 'service-http'],
  tag: [],
  enforcement: [],
  logSetting: [],
  urlCategory: []
}

const EMPTY_EDITOR: AuthRuleEditor = {
  isNew: true,
  originalName: '',
  entry: null,
  key: '',
  name: '',
  index: 1,
  tags: [],
  description: '',
  groupTag: '',
  from: ['any'],
  source: ['any'],
  sourceUser: ['any'],
  sourceHip: ['any'],
  to: ['any'],
  destination: ['any'],
  destinationHip: ['any'],
  service: ['service-http'],
  category: ['any'],
  enforcement: '',
  bypass: false,
  logSetting: '',
  timeout: '60',
  logTimeout: false,
  disabled: false,
  negateSource: false,
  negateDestination: false
}

const DEFAULT_MATCH = ['any']
const DEFAULT_SERVICE = ['service-http']

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function readMembers(entry: XmlElement, tag: string, fallback: string[]): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}

function readAuthRule(entry: XmlElement, index: number): AuthRuleRow {
  const name = entry.attributes.name ?? ''
  return {
    entry,
    key: name,
    name,
    index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    from: readMembers(entry, 'from', DEFAULT_MATCH),
    source: readMembers(entry, 'source', DEFAULT_MATCH),
    sourceUser: readMembers(entry, 'source-user', DEFAULT_MATCH),
    sourceHip: readMembers(entry, 'source-hip', DEFAULT_MATCH),
    to: readMembers(entry, 'to', DEFAULT_MATCH),
    destination: readMembers(entry, 'destination', DEFAULT_MATCH),
    destinationHip: readMembers(entry, 'destination-hip', DEFAULT_MATCH),
    service: readMembers(entry, 'service', DEFAULT_SERVICE),
    category: readMembers(entry, 'category', DEFAULT_MATCH),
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
  return {
    ...row,
    isNew: false,
    originalName: row.name,
    tags: [...row.tags],
    from: [...row.from],
    source: [...row.source],
    sourceUser: [...row.sourceUser],
    sourceHip: [...row.sourceHip],
    to: [...row.to],
    destination: [...row.destination],
    destinationHip: [...row.destinationHip],
    service: [...row.service],
    category: [...row.category],
    entry: cloneElement(row.entry)
  }
}

function setMembers(entry: XmlElement, tag: string, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  const list = values.map((value) => value.trim()).filter(Boolean)
  if (list.length === 0) return
  const node = emptyElement(tag)
  for (const value of list) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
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

function normalizeValues(values: string[], fallback: string[]): string[] {
  if (values.length === 0) return [...fallback]
  return values
}

function applyAuthRule(editor: AuthRuleEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  const bypass = editor.bypass
  setMembers(entry, 'from', bypass ? ['any'] : normalizeValues(editor.from, DEFAULT_MATCH))
  setMembers(entry, 'to', bypass ? ['any'] : normalizeValues(editor.to, DEFAULT_MATCH))
  setMembers(entry, 'source', bypass ? ['any'] : normalizeValues(editor.source, DEFAULT_MATCH))
  setMembers(entry, 'destination', bypass ? ['any'] : normalizeValues(editor.destination, DEFAULT_MATCH))
  setMembers(entry, 'source-user', bypass ? ['any'] : normalizeValues(editor.sourceUser, DEFAULT_MATCH))
  setMembers(entry, 'source-hip', bypass ? ['any'] : normalizeValues(editor.sourceHip, DEFAULT_MATCH))
  setMembers(entry, 'destination-hip', bypass ? ['any'] : normalizeValues(editor.destinationHip, DEFAULT_MATCH))
  setMembers(entry, 'service', bypass ? ['any'] : normalizeValues(editor.service, DEFAULT_SERVICE))
  // In bypass mode only custom URL categories are valid; an empty selection removes the category node.
  setMembers(entry, 'category', bypass ? editor.category : normalizeValues(editor.category, DEFAULT_MATCH))
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  setLeaf(entry, 'authentication-enforcement', bypass ? '' : editor.enforcement.trim())
  setLeaf(entry, 'timeout', editor.timeout.trim() || '60')
  setLeaf(entry, 'log-setting', editor.logSetting.trim())
  setBool(entry, 'bypass-web-proxy-authentication', bypass)
  setBool(entry, 'log-authentication-timeout', editor.logTimeout)
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', bypass ? false : editor.negateDestination)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}

function validTimeout(value: string): boolean {
  return /^\d+$/.test(value.trim()) && Number(value) >= 1 && Number(value) <= 1440
}

function uniqSorted(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true })
  )
}

export function AuthenticationPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/authentication/rules`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'rulebase' },
      { key: 'authentication' },
      { key: 'rules' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<AuthRuleRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<AuthRuleEditor | null>(null)
  const [tab, setTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const vsysLeaf = (leaf: string): PathStep[] => [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: leaf }
        ]
        const sharedLeaf = (leaf: string): PathStep[] => [{ key: 'shared' }, { key: leaf }]
        const safeTree = async (xpath: string, pathSteps: PathStep[]): Promise<XmlElement | null> => {
          try {
            const response = await window.pa.executeRawApi({ action: 'get', xpath })
            if (!response.ok) return null
            return parseConfigResponse(response.data.raw, pathSteps)
          } catch {
            return null
          }
        }
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const [
          result,
          zoneTree,
          addressTree,
          addressGroupTree,
          serviceTree,
          serviceGroupTree,
          tagTree,
          sharedTagTree,
          enforcementTree,
          sharedEnforcementTree,
          logSettingTree,
          vsysCategoryTree,
          sharedCategoryTree
        ] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
          safeTree(`${base}/zone`, vsysLeaf('zone')),
          safeTree(`${base}/address`, vsysLeaf('address')),
          safeTree(`${base}/address-group`, vsysLeaf('address-group')),
          safeTree(`${base}/service`, vsysLeaf('service')),
          safeTree(`${base}/service-group`, vsysLeaf('service-group')),
          safeTree(`${base}/tag`, vsysLeaf('tag')),
          safeTree('/config/shared/tag', sharedLeaf('tag')),
          safeTree(`${base}/authentication-object`, vsysLeaf('authentication-object')),
          safeTree('/config/shared/authentication-object', sharedLeaf('authentication-object')),
          safeTree('/config/shared/log-settings/profiles', [{ key: 'shared' }, { key: 'log-settings' }, { key: 'profiles' }]),
          safeTree(`${base}/profiles/custom-url-category`, [
            { key: 'devices' },
            { key: 'entry', name: DEVICE_NAME },
            { key: 'vsys' },
            { key: 'entry', name: vsysName },
            { key: 'profiles' },
            { key: 'custom-url-category' }
          ]),
          safeTree('/config/shared/profiles/custom-url-category', [
            { key: 'shared' },
            { key: 'profiles' },
            { key: 'custom-url-category' }
          ])
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((entry, index) => readAuthRule(entry, index + 1))
        )
        const entryNames = (tree: XmlElement | null): string[] =>
          (tree?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name ?? '')
        setOptions({
          zone: uniqSorted(['any', ...entryNames(zoneTree)]),
          address: uniqSorted(['any', ...entryNames(addressTree), ...entryNames(addressGroupTree)]),
          service: uniqSorted([...['any', 'service-http'], ...entryNames(serviceTree), ...entryNames(serviceGroupTree)]),
          tag: uniqSorted([...entryNames(tagTree), ...entryNames(sharedTagTree)]),
          enforcement: uniqSorted([...entryNames(enforcementTree), ...entryNames(sharedEnforcementTree)]),
          logSetting: uniqSorted(entryNames(logSettingTree)),
          urlCategory: uniqSorted([...entryNames(vsysCategoryTree), ...entryNames(sharedCategoryTree)])
        })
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
  }, [reloadKey, rulesBase, steps, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter((row) =>
      [
        row.name,
        row.description,
        row.groupTag,
        row.tags.join(' '),
        row.from.join(' '),
        row.source.join(' '),
        row.to.join(' '),
        row.destination.join(' '),
        row.service.join(' '),
        row.category.join(' '),
        row.enforcement,
        row.logSetting
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      ...EMPTY_EDITOR,
      tags: [],
      from: ['any'],
      source: ['any'],
      sourceUser: ['any'],
      sourceHip: ['any'],
      to: ['any'],
      destination: ['any'],
      destinationHip: ['any'],
      service: ['service-http'],
      category: ['any']
    })
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: AuthRuleRow): void => {
    if (offline) return
    setEditor(toEditor(row))
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const openClone = (row: AuthRuleRow): void => {
    if (offline) return
    setEditor({
      ...toEditor(row),
      isNew: true,
      originalName: '',
      name: uniqueCopyName(row.name, entries.map((item) => item.name), 63),
      entry: null
    })
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<AuthRuleEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateBypass = (checked: boolean): void => {
    if (!editor) return
    if (!checked) {
      updateEditor({ bypass: false })
      return
    }
    const allowedCategories = (editor.category ?? []).filter((value) => options.urlCategory.includes(value))
    updateEditor({
      bypass: true,
      from: ['any'],
      source: ['any'],
      sourceUser: ['any'],
      sourceHip: ['any'],
      to: ['any'],
      destination: ['any'],
      destinationHip: ['any'],
      service: ['any'],
      category: allowedCategories,
      enforcement: '',
      negateDestination: false
    })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this authentication policy will be lost on close.'
          : '当前认证策略的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter an authentication policy name.' : '请输入认证策略名称。')
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An authentication policy with this name already exists.' : '已存在同名认证策略。')
      return
    }
    if (!editor.bypass) {
      if (
        editor.from.length === 0 ||
        editor.to.length === 0 ||
        editor.source.length === 0 ||
        editor.destination.length === 0 ||
        editor.service.length === 0
      ) {
        setFormError(
          isEnglish
            ? 'Source/Destination Zone, Address and Service need at least one value.'
            : '源/目的区域、地址和服务至少需要一个值。'
        )
        return
      }
      if (!editor.enforcement.trim()) {
        setFormError(
          isEnglish
            ? 'Select an authentication enforcement object, or enable bypass.'
            : '请选择认证强制对象，或启用绕过 Web 代理认证。'
        )
        return
      }
    } else {
      const invalidCategory = editor.category.find((value) => !options.urlCategory.includes(value))
      if (invalidCategory) {
        setFormError(
          isEnglish
            ? `Bypass mode only accepts custom URL categories; “${invalidCategory}” is not custom.`
            : `绕过 Web 代理认证时只能选择自定义 URL 类别；“${invalidCategory}”不是自定义类别。`
        )
        return
      }
    }
    if (!validTimeout(editor.timeout)) {
      setFormError(isEnglish ? 'Timeout must be between 1 and 1440 minutes.' : '超时时间必须在 1–1440 分钟之间。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyAuthRule(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Authentication policy “${name}” created (not yet committed).`
            : `已创建认证策略“${name}”（尚未提交）。`
          : isEnglish
            ? `Authentication policy “${name}” saved (not yet committed).`
            : `已保存认证策略“${name}”（尚未提交）。`,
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

  const toggleRule = async (row: AuthRuleRow): Promise<void> => {
    if (offline) return
    const nextDisabled = !row.disabled
    try {
      const entry = cloneElement(row.entry)
      setBool(entry, 'disabled', nextDisabled)
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
          element: serializeElement(entry)
        })
      )
      notify(
        nextDisabled
          ? isEnglish
            ? `Authentication policy “${row.name}” disabled (not yet committed).`
            : `已停用认证策略“${row.name}”（尚未提交）。`
          : isEnglish
            ? `Authentication policy “${row.name}” enabled (not yet committed).`
            : `已启用认证策略“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const moveRule = async (row: AuthRuleRow, direction: 'up' | 'down'): Promise<void> => {
    if (offline) return
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    const target = entries[direction === 'up' ? currentIndex - 1 : currentIndex + 1]
    if (currentIndex < 0 || !target) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'move',
          xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
          where: direction === 'up' ? 'before' : 'after',
          dst: target.name
        })
      )
      notify(
        isEnglish
          ? `Moved authentication policy “${row.name}” ${direction}.`
          : `已将认证策略“${row.name}”${direction === 'up' ? '上移' : '下移'}。`,
        'success'
      )
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }

  const removeRule = async (row: AuthRuleRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Authentication Policy' : '删除认证策略',
      message: isEnglish
        ? `Delete authentication policy “${row.name}”?`
        : `确定删除认证策略“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.']
        : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(
        isEnglish
          ? `Authentication policy “${row.name}” deleted (not yet committed).`
          : `已删除认证策略“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'source', label: isEnglish ? 'Source' : '源' },
    { key: 'destination', label: isEnglish ? 'Destination' : '目的' },
    { key: 'service', label: isEnglish ? 'Service/URL Category' : '服务/URL 类别' },
    { key: 'actions', label: isEnglish ? 'Actions' : '动作' }
  ]

  const categoryOptions = editor?.bypass
    ? options.urlCategory
    : uniqSorted(['any', ...options.urlCategory])

  return (
    <div className="page auth-policy-page">
      <PageHeader
        eyebrow={isEnglish ? 'Policies' : '策略'}
        title={isEnglish ? 'Authentication Policy' : '认证策略'}
        description={
          isEnglish
            ? 'Configure authentication and web proxy bypass rules. Changes are written to the candidate configuration.'
            : '配置认证与 Web 代理绕过规则；修改写入候选配置，提交后生效。'
        }
        actions={
          <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate} disabled={offline}>
            {isEnglish ? 'Add Rule' : '添加规则'}
          </Button>
        }
      />
      {offline ? (
        <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：认证策略编辑已禁用。'}</Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load authentication policies: ' : '认证策略读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}
      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search authentication policies...' : '搜索认证策略...'}
          />
          <div className="toolbar-meta">
            <Badge tone="blue">{isEnglish ? `${rows.length} rules` : `${rows.length} 条规则`}</Badge>
            <Button variant="ghost" icon={<RefreshCw size={15} />} onClick={reload} disabled={loading}>
              {isEnglish ? 'Reload' : '刷新'}
            </Button>
          </div>
        </div>
        {loading && entries.length === 0 ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<KeyRound size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching authentication policies'
                  : '没有匹配的认证策略'
                : isEnglish
                  ? 'No authentication policies yet'
                  : '还没有认证策略规则'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a rule to require authentication or bypass web proxy authentication.'
                  : '创建规则，对匹配流量要求认证或绕过 Web 代理认证。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Rule' : '添加规则'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table auth-policy-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Source' : '源'}</th>
                  <th>{isEnglish ? 'Destination' : '目的'}</th>
                  <th>{isEnglish ? 'Service' : '服务'}</th>
                  <th>{isEnglish ? 'Enforcement / Bypass' : '认证强制 / 绕过'}</th>
                  <th>{isEnglish ? 'Timeout' : '超时'}</th>
                  <th>{isEnglish ? 'Status' : '状态'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const position = entries.findIndex((item) => item.key === row.key)
                  const first = position === 0
                  const last = position === entries.length - 1
                  return (
                    <tr key={row.key}>
                      <td>{index + 1}</td>
                      <td>
                        <button type="button" className="text-link auth-policy-name-link" onClick={() => openEdit(row)}>
                          {row.name}
                        </button>
                        {row.description ? <div className="auth-policy-cell-note">{row.description}</div> : null}
                      </td>
                      <td>
                        <div>Zone: {row.from.includes('any') ? 'any' : row.from.join(', ')}</div>
                        <div className="auth-policy-cell-note">
                          {row.source.join(', ')} · {row.sourceUser.join(', ')} · {row.sourceHip.join(', ')}
                        </div>
                      </td>
                      <td>
                        <div>Zone: {row.to.includes('any') ? 'any' : row.to.join(', ')}</div>
                        <div className="auth-policy-cell-note">
                          {row.destination.join(', ')} · {row.destinationHip.join(', ')}
                        </div>
                      </td>
                      <td>{row.service.join(', ')}</td>
                      <td>
                        {row.bypass ? (
                          <Badge tone="amber">{isEnglish ? 'Bypass' : '绕过'}</Badge>
                        ) : row.enforcement ? (
                          <Badge tone="blue">{row.enforcement}</Badge>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{row.timeout}{isEnglish ? ' min' : ' 分钟'}</td>
                      <td>
                        <Badge tone={row.disabled ? 'neutral' : 'green'}>
                          {row.disabled ? (isEnglish ? 'Disabled' : '已停用') : isEnglish ? 'Enabled' : '已启用'}
                        </Badge>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`} onClick={() => openEdit(row)} disabled={offline}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`} onClick={() => openClone(row)} disabled={offline}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={row.disabled ? (isEnglish ? `Enable ${row.name}` : `启用 ${row.name}`) : isEnglish ? `Disable ${row.name}` : `停用 ${row.name}`}
                            onClick={() => void toggleRule(row)}
                            disabled={offline}
                          >
                            {row.disabled ? <CircleCheck size={15} /> : <CircleSlash size={15} />}
                          </IconButton>
                          <IconButton label={isEnglish ? `Move ${row.name} up` : `上移 ${row.name}`} onClick={() => void moveRule(row, 'up')} disabled={offline || first}>
                            <ArrowUp size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Move ${row.name} down` : `下移 ${row.name}`} onClick={() => void moveRule(row, 'down')} disabled={offline || last}>
                            <ArrowDown size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`} tone="danger" onClick={() => void removeRule(row)} disabled={offline}>
                            <Trash2 size={16} />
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
              ? isEnglish
                ? 'New Authentication Policy Rule'
                : '新建认证策略规则'
              : isEnglish
                ? 'Edit Authentication Policy Rule'
                : '编辑认证策略规则'
            : ''
        }
        eyebrow={isEnglish ? 'Policies > Authentication' : '策略 > 认证'}
        description={
          editor
            ? isEnglish
              ? 'The candidate configuration is updated; commit separately.'
              : '保存后写入候选配置，需另行提交。'
            : undefined
        }
        width={780}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="interface-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Rule' : '保存规则'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="auth-policy-editor">
            <div className="auth-policy-tabs" role="tablist" aria-label={isEnglish ? 'Authentication policy rule tabs' : '认证策略规则页签'}>
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`auth-policy-tab ${tab === item.key ? 'is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="form-stack auth-policy-form">
              {tab === 'general' ? (
                <>
                  <Field label={isEnglish ? 'Name' : '名称'} hint={isEnglish ? 'Unique name; cannot be renamed after creation.' : '名称唯一，创建后不可修改。'} required>
                    <TextInput
                      value={editor.name}
                      disabled={!editor.isNew || saving}
                      maxLength={63}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={isEnglish ? 'e.g. auth-web' : '例如 auth-web'}
                      onChange={(event) => updateEditor({ name: event.target.value })}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Description' : '描述'}>
                    <Textarea
                      value={editor.description}
                      rows={2}
                      maxLength={1024}
                      disabled={saving}
                      onChange={(event) => updateEditor({ description: event.target.value })}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Tags' : '标记'}>
                    <MultiSelect
                      value={editor.tags}
                      onChange={(tags) => updateEditor({ tags })}
                      options={options.tag}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type tags...' : '选择或输入标记...'}
                      disabled={saving}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Group Rules By Tag' : '按标记分组规则'}
                    hint={isEnglish ? 'Optional group tag shown in the rule list.' : '可选的规则分组标记，会显示在规则列表中。'}
                  >
                    <TextInput
                      value={editor.groupTag}
                      maxLength={63}
                      spellCheck={false}
                      disabled={saving}
                      onChange={(event) => updateEditor({ groupTag: event.target.value })}
                    />
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Bypass Web Proxy Authentication' : '绕过 Web 代理认证'}
                    checked={editor.bypass}
                    disabled={saving}
                    onChange={(event) => updateBypass(event.target.checked)}
                  />
                  <div className="auth-policy-note">
                    {isEnglish
                      ? 'When bypass is enabled, source/destination matching fields and service are forced to any, the enforcement object is removed, and destination negation is cleared on save. URL category may only use custom categories.'
                      : '启用绕过 Web 代理认证后，保存时会把源/目的匹配字段与服务设为 any、移除认证强制对象并取消目的地址取反；URL 类别只能选择自定义类别。'}
                  </div>
                  <Checkbox
                    label={isEnglish ? 'Disable this rule' : '停用此策略'}
                    checked={editor.disabled}
                    disabled={saving}
                    onChange={(event) => updateEditor({ disabled: event.target.checked })}
                  />
                </>
              ) : null}

              {tab === 'source' ? (
                <>
                  {editor.bypass ? (
                    <Notice tone="info">
                      {isEnglish
                        ? 'Bypass is enabled: source zone, address, user and device are forced to any and cannot be edited.'
                        : '已启用绕过 Web 代理认证：源区域、地址、用户与设备固定为 any，不可编辑。'}
                    </Notice>
                  ) : null}
                  <Field label={isEnglish ? 'Source Zone' : '源区域'}>
                    <MultiSelect
                      value={editor.from}
                      onChange={(from) => updateEditor({ from })}
                      options={options.zone}
                      placeholder={isEnglish ? 'Select zones or any' : '选择区域或 any'}
                      disabled={saving || editor.bypass}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Source Address' : '源地址'}>
                    <MultiSelect
                      value={editor.source}
                      onChange={(source) => updateEditor({ source })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type addresses...' : '选择或输入地址...'}
                      disabled={saving || editor.bypass}
                    />
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Negate Source Address' : '源地址取反'}
                    checked={editor.negateSource}
                    disabled={saving || editor.bypass}
                    onChange={(event) => updateEditor({ negateSource: event.target.checked })}
                  />
                  <Field label={isEnglish ? 'Source User' : '源用户'}>
                    <MultiSelect
                      value={editor.sourceUser}
                      onChange={(sourceUser) => updateEditor({ sourceUser })}
                      options={['any']}
                      allowCustom
                      placeholder={isEnglish ? 'Users or any' : '用户或 any'}
                      disabled={saving || editor.bypass}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Source Device' : '源设备'}>
                    <MultiSelect
                      value={editor.sourceHip}
                      onChange={(sourceHip) => updateEditor({ sourceHip })}
                      options={['any']}
                      allowCustom
                      placeholder={isEnglish ? 'Devices or any' : '设备或 any'}
                      disabled={saving || editor.bypass}
                    />
                  </Field>
                </>
              ) : null}

              {tab === 'destination' ? (
                <>
                  {editor.bypass ? (
                    <Notice tone="info">
                      {isEnglish
                        ? 'Bypass is enabled: destination zone, address and device are forced to any, and destination negation is cleared.'
                        : '已启用绕过 Web 代理认证：目的区域、地址与设备固定为 any，目的地址取反会被清除。'}
                    </Notice>
                  ) : null}
                  <Field label={isEnglish ? 'Destination Zone' : '目的区域'}>
                    <MultiSelect
                      value={editor.to}
                      onChange={(to) => updateEditor({ to })}
                      options={options.zone}
                      placeholder={isEnglish ? 'Select zones or any' : '选择区域或 any'}
                      disabled={saving || editor.bypass}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Destination Address' : '目的地址'}>
                    <MultiSelect
                      value={editor.destination}
                      onChange={(destination) => updateEditor({ destination })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type addresses...' : '选择或输入地址...'}
                      disabled={saving || editor.bypass}
                    />
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Negate Destination Address' : '目的地址取反'}
                    checked={editor.negateDestination}
                    disabled={saving || editor.bypass}
                    onChange={(event) => updateEditor({ negateDestination: event.target.checked })}
                  />
                  <Field label={isEnglish ? 'Destination Device' : '目的设备'}>
                    <MultiSelect
                      value={editor.destinationHip}
                      onChange={(destinationHip) => updateEditor({ destinationHip })}
                      options={['any']}
                      allowCustom
                      placeholder={isEnglish ? 'Devices or any' : '设备或 any'}
                      disabled={saving || editor.bypass}
                    />
                  </Field>
                </>
              ) : null}

              {tab === 'service' ? (
                <>
                  {editor.bypass ? (
                    <Notice tone="info">
                      {isEnglish
                        ? 'Bypass is enabled: service is forced to any on save. Only custom URL categories are available for the URL category.'
                        : '已启用绕过 Web 代理认证：服务会在保存时设为 any；URL 类别只能选择自定义类别。'}
                    </Notice>
                  ) : null}
                  <Field label={isEnglish ? 'Service' : '服务'}>
                    <MultiSelect
                      value={editor.service}
                      onChange={(service) => updateEditor({ service })}
                      options={options.service}
                      allowCustom
                      placeholder={isEnglish ? 'Services or any' : '服务或 any'}
                      disabled={saving || editor.bypass}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'URL Category' : 'URL 类别'}
                    hint={
                      editor.bypass
                        ? isEnglish
                          ? 'Bypass mode only allows custom URL categories. Leave empty to omit URL category.'
                          : '绕过模式下只能选择自定义 URL 类别；留空则不写入 URL 类别。'
                        : isEnglish
                          ? 'URL categories or any.'
                          : 'URL 类别或 any。'
                    }
                  >
                    <MultiSelect
                      value={editor.category}
                      onChange={(category) => updateEditor({ category })}
                      options={options.urlCategory.length > 0 || !editor.bypass ? categoryOptions : []}
                      allowCustom={!editor.bypass}
                      placeholder={
                        editor.bypass
                          ? isEnglish
                            ? 'Select custom URL categories...'
                            : '选择自定义 URL 类别...'
                          : isEnglish
                            ? 'Select URL categories or any'
                            : '选择 URL 类别或 any'
                      }
                      emptyText={
                        editor.bypass
                          ? isEnglish
                            ? 'No custom URL categories exist yet.'
                            : '尚无自定义 URL 类别。'
                          : isEnglish
                            ? 'No URL categories.'
                            : '没有可用的 URL 类别。'
                      }
                      disabled={saving}
                    />
                  </Field>
                </>
              ) : null}

              {tab === 'actions' ? (
                <>
                  {editor.bypass ? (
                    <Notice tone="info">
                      {isEnglish
                        ? 'Bypass is enabled: authentication enforcement is not written.'
                        : '已启用绕过 Web 代理认证：不会写入认证强制对象。'}
                    </Notice>
                  ) : null}
                  <Field
                    label={isEnglish ? 'Authentication Enforcement' : '认证强制'}
                    hint={
                      options.enforcement.length === 0
                        ? isEnglish
                          ? 'No authentication enforcement objects exist yet.'
                          : '尚无认证强制对象。'
                        : undefined
                    }
                    required={!editor.bypass}
                  >
                    <SelectInput
                      value={editor.enforcement}
                      disabled={saving || editor.bypass}
                      onChange={(event) => updateEditor({ enforcement: event.target.value })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {editor.enforcement && !options.enforcement.includes(editor.enforcement) ? (
                        <option value={editor.enforcement}>{editor.enforcement}</option>
                      ) : null}
                      {options.enforcement.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <Field
                    label={isEnglish ? 'Timeout (min)' : '超时（分钟）'}
                    hint={isEnglish ? '1–1440 minutes; default 60.' : '1–1440 分钟，默认 60。'}
                    required
                  >
                    <TextInput
                      inputMode="numeric"
                      value={editor.timeout}
                      disabled={saving}
                      onChange={(event) => updateEditor({ timeout: event.target.value.replace(/[^\d]/g, '') })}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Log Settings' : '日志设置'}
                    hint={isEnglish ? 'Optional log forwarding profile name.' : '可选，日志转发配置名称。'}
                  >
                    <TextInput
                      value={editor.logSetting}
                      list="auth-policy-log-settings"
                      spellCheck={false}
                      disabled={saving}
                      onChange={(event) => updateEditor({ logSetting: event.target.value })}
                    />
                    <datalist id="auth-policy-log-settings">
                      {options.logSetting.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Log Authentication Timeouts' : '记录认证超时'}
                    checked={editor.logTimeout}
                    disabled={saving}
                    onChange={(event) => updateEditor({ logTimeout: event.target.checked })}
                  />
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
