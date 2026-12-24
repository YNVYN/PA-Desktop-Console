import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleSlash,
  Copy,
  Network,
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
import { COMMON_APPLICATIONS, COMMON_SERVICES } from '../lib/constants'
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
import './SdwanPolicyPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type TabKey = 'general' | 'source' | 'destination' | 'application' | 'path'

export interface SdwanRuleRow {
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
  to: string[]
  destination: string[]
  application: string[]
  service: string[]
  pathQualityProfile: string
  saasQualityProfile: string
  errorCorrectionProfile: string
  trafficDistributionProfile: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}

export interface SdwanRuleEditor extends Omit<SdwanRuleRow, 'entry'> {
  isNew: boolean
  originalName: string
  entry: XmlElement | null
}

interface Options {
  zone: string[]
  address: string[]
  application: string[]
  service: string[]
  tag: string[]
  pathQuality: string[]
  trafficDistribution: string[]
  saasQuality: string[]
  errorCorrection: string[]
}

const EMPTY_OPTIONS: Options = {
  zone: ['any'],
  address: ['any'],
  application: ['any'],
  service: ['any'],
  tag: [],
  pathQuality: [],
  trafficDistribution: [],
  saasQuality: [],
  errorCorrection: []
}

const EMPTY_EDITOR: SdwanRuleEditor = {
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
  to: ['any'],
  destination: ['any'],
  application: ['any'],
  service: ['any'],
  pathQualityProfile: '',
  saasQualityProfile: '',
  errorCorrectionProfile: '',
  trafficDistributionProfile: '',
  disabled: false,
  negateSource: false,
  negateDestination: false
}

const DEFAULT_MATCH = ['any']

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function readMembers(entry: XmlElement, tag: string, fallback = DEFAULT_MATCH): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}

export function readRule(entry: XmlElement, index: number): SdwanRuleRow {
  const name = entry.attributes.name ?? ''
  const action = childOf(entry, 'action')
  return {
    entry,
    key: name,
    name,
    index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    from: readMembers(entry, 'from'),
    source: readMembers(entry, 'source'),
    sourceUser: readMembers(entry, 'source-user'),
    to: readMembers(entry, 'to'),
    destination: readMembers(entry, 'destination'),
    application: readMembers(entry, 'application'),
    service: readMembers(entry, 'service'),
    pathQualityProfile: readText(entry, 'path-quality-profile'),
    saasQualityProfile: readText(entry, 'saas-quality-profile'),
    errorCorrectionProfile: readText(entry, 'error-correction-profile'),
    trafficDistributionProfile: readText(action, 'traffic-distribution-profile'),
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}

export function toEditor(row: SdwanRuleRow): SdwanRuleEditor {
  return {
    ...row,
    isNew: false,
    originalName: row.name,
    tags: [...row.tags],
    from: [...row.from],
    source: [...row.source],
    sourceUser: [...row.sourceUser],
    to: [...row.to],
    destination: [...row.destination],
    application: [...row.application],
    service: [...row.service],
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

function normalize(values: string[], fallback: string[]): string[] {
  return values.length > 0 ? values : [...fallback]
}

export function applyRule(editor: SdwanRuleEditor): XmlElement {
  const sourceEntry = editor.entry ? cloneElement(editor.entry) : null
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(sourceEntry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  const previousAction = childOf(sourceEntry, 'action')
  setMembers(entry, 'from', normalize(editor.from, DEFAULT_MATCH))
  setMembers(entry, 'source', normalize(editor.source, DEFAULT_MATCH))
  setMembers(entry, 'source-user', normalize(editor.sourceUser, DEFAULT_MATCH))
  setMembers(entry, 'to', normalize(editor.to, DEFAULT_MATCH))
  setMembers(entry, 'destination', normalize(editor.destination, DEFAULT_MATCH))
  setMembers(entry, 'application', normalize(editor.application, DEFAULT_MATCH))
  setMembers(entry, 'service', normalize(editor.service, DEFAULT_MATCH))
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  setLeaf(entry, 'path-quality-profile', editor.pathQualityProfile.trim())
  setLeaf(entry, 'saas-quality-profile', editor.saasQualityProfile.trim())
  setLeaf(entry, 'error-correction-profile', editor.errorCorrectionProfile.trim())
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  entry.children = entry.children.filter((child) => child.tag !== 'action')
  const action = emptyElement('action')
  setLeaf(action, 'traffic-distribution-profile', editor.trafficDistributionProfile.trim())
  // Preserve existing non-visible action fields such as NAT session failover.
  for (const child of previousAction?.children ?? []) {
    if (child.tag !== 'traffic-distribution-profile') action.children.push(cloneElement(child))
  }
  if (action.children.length > 0) entry.children.push(action)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}

function uniqSorted(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true })
  )
}

function entryNames(tree: XmlElement | null): string[] {
  return (tree?.children ?? [])
    .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((child) => child.attributes.name ?? '')
}

export function SdwanPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/sdwan/rules`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'rulebase' },
      { key: 'sdwan' },
      { key: 'rules' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<SdwanRuleRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<SdwanRuleEditor | null>(null)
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
        const profileSteps = (leaf: string): PathStep[] => [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: 'profiles' },
          { key: leaf }
        ]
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
        const sharedLeaf = (leaf: string): PathStep[] => [{ key: 'shared' }, { key: leaf }]
        const [result, zoneTree, addressTree, addressGroupTree, appTree, appGroupTree, serviceTree, serviceGroupTree, tagTree, sharedTagTree, pathTree, distTree, saasTree, errorTree] =
          await Promise.all([
            unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
            safeTree(`${base}/zone`, vsysLeaf('zone')),
            safeTree(`${base}/address`, vsysLeaf('address')),
            safeTree(`${base}/address-group`, vsysLeaf('address-group')),
            safeTree(`${base}/application`, vsysLeaf('application')),
            safeTree(`${base}/application-group`, vsysLeaf('application-group')),
            safeTree(`${base}/service`, vsysLeaf('service')),
            safeTree(`${base}/service-group`, vsysLeaf('service-group')),
            safeTree(`${base}/tag`, vsysLeaf('tag')),
            safeTree('/config/shared/tag', sharedLeaf('tag')),
            safeTree(`${base}/profiles/sdwan-path-quality`, profileSteps('sdwan-path-quality')),
            safeTree(`${base}/profiles/sdwan-traffic-distribution`, profileSteps('sdwan-traffic-distribution')),
            safeTree(`${base}/profiles/sdwan-saas-quality`, profileSteps('sdwan-saas-quality')),
            safeTree(`${base}/profiles/sdwan-error-correction`, profileSteps('sdwan-error-correction'))
          ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((entry, index) => readRule(entry, index + 1))
        )
        const layer3Zones = (zoneTree?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .filter((zone) => {
            const network = childOf(zone, 'network')
            return Boolean(network && childOf(network, 'layer3'))
          })
          .map((zone) => zone.attributes.name ?? '')
        setOptions({
          zone: uniqSorted(['any', ...layer3Zones]),
          address: uniqSorted(['any', ...entryNames(addressTree), ...entryNames(addressGroupTree)]),
          application: uniqSorted(['any', ...COMMON_APPLICATIONS, ...entryNames(appTree), ...entryNames(appGroupTree)]),
          service: uniqSorted(['any', ...COMMON_SERVICES, ...entryNames(serviceTree), ...entryNames(serviceGroupTree)]),
          tag: uniqSorted([...entryNames(tagTree), ...entryNames(sharedTagTree)]),
          pathQuality: uniqSorted(entryNames(pathTree)),
          trafficDistribution: uniqSorted(entryNames(distTree)),
          saasQuality: uniqSorted(entryNames(saasTree)),
          errorCorrection: uniqSorted(entryNames(errorTree))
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
        row.application.join(' '),
        row.service.join(' '),
        row.pathQualityProfile,
        row.saasQualityProfile,
        row.errorCorrectionProfile,
        row.trafficDistributionProfile
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    if (offline) return
    setEditor({ ...EMPTY_EDITOR, tags: [], from: ['any'], source: ['any'], sourceUser: ['any'], to: ['any'], destination: ['any'], application: ['any'], service: ['any'] })
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: SdwanRuleRow): void => {
    if (offline) return
    setEditor(toEditor(row))
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const openClone = (row: SdwanRuleRow): void => {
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

  const updateEditor = (patch: Partial<SdwanRuleEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const chooseSaas = (value: string): void => {
    updateEditor({ saasQualityProfile: value, ...(value ? { errorCorrectionProfile: '' } : {}) })
  }

  const chooseErrorCorrection = (value: string): void => {
    updateEditor({ errorCorrectionProfile: value, ...(value ? { saasQualityProfile: '' } : {}) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this SD-WAN policy will be lost on close.'
          : '当前 SD-WAN 策略的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter an SD-WAN policy name.' : '请输入 SD-WAN 策略名称。')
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
      setFormError(isEnglish ? 'An SD-WAN policy with this name already exists.' : '已存在同名 SD-WAN 策略。')
      return
    }
    if (
      editor.from.length === 0 ||
      editor.to.length === 0 ||
      editor.source.length === 0 ||
      editor.destination.length === 0 ||
      editor.application.length === 0 ||
      editor.service.length === 0
    ) {
      setFormError(
        isEnglish
          ? 'Source/Destination, Application and Service need at least one value.'
          : '源/目的、应用和服务至少需要一个值。'
      )
      return
    }
    if (!editor.pathQualityProfile.trim()) {
      setFormError(isEnglish ? 'Select a path quality profile.' : '请选择路径质量配置文件。')
      return
    }
    if (!editor.trafficDistributionProfile.trim()) {
      setFormError(isEnglish ? 'Select a traffic distribution profile.' : '请选择流量分发配置文件。')
      return
    }
    if (editor.saasQualityProfile.trim() && editor.errorCorrectionProfile.trim()) {
      setFormError(
        isEnglish
          ? 'SaaS quality profile and error correction profile cannot both be selected.'
          : 'SaaS 质量配置文件与纠错配置文件不能同时选择。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyRule(editor)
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
            ? `SD-WAN policy “${name}” created (not yet committed).`
            : `已创建 SD-WAN 策略“${name}”（尚未提交）。`
          : isEnglish
            ? `SD-WAN policy “${name}” saved (not yet committed).`
            : `已保存 SD-WAN 策略“${name}”（尚未提交）。`,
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

  const toggleRule = async (row: SdwanRuleRow): Promise<void> => {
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
            ? `SD-WAN policy “${row.name}” disabled (not yet committed).`
            : `已停用 SD-WAN 策略“${row.name}”（尚未提交）。`
          : isEnglish
            ? `SD-WAN policy “${row.name}” enabled (not yet committed).`
            : `已启用 SD-WAN 策略“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const moveRule = async (row: SdwanRuleRow, direction: 'up' | 'down'): Promise<void> => {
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
        direction === 'up'
          ? isEnglish
            ? `Moved SD-WAN policy “${row.name}” up.`
            : `已将 SD-WAN 策略“${row.name}”上移。`
          : isEnglish
            ? `Moved SD-WAN policy “${row.name}” down.`
            : `已将 SD-WAN 策略“${row.name}”下移。`,
        'success'
      )
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }

  const removeRule = async (row: SdwanRuleRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete SD-WAN Policy' : '删除 SD-WAN 策略',
      message: isEnglish
        ? `Delete SD-WAN policy “${row.name}”?`
        : `确定删除 SD-WAN 策略“${row.name}”吗？`,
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
          ? `SD-WAN policy “${row.name}” deleted (not yet committed).`
          : `已删除 SD-WAN 策略“${row.name}”（尚未提交）。`,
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
    { key: 'application', label: isEnglish ? 'Application & Service' : '应用与服务' },
    { key: 'path', label: isEnglish ? 'Path Selection' : '路径选择' }
  ]

  return (
    <div className="page sdwan-policy-page">
      <PageHeader
        eyebrow={isEnglish ? 'Policies' : '策略'}
        title={isEnglish ? 'SD-WAN' : 'SD-WAN'}
        description={
          isEnglish
            ? 'Configure SD-WAN path selection policies. Changes are written to the candidate configuration.'
            : '配置 SD-WAN 路径选择策略；修改写入候选配置，提交后生效。'
        }
        actions={
          <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate} disabled={offline}>
            {isEnglish ? 'Add Rule' : '添加规则'}
          </Button>
        }
      />
      {offline ? (
        <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：SD-WAN 策略编辑已禁用。'}</Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load SD-WAN policies: ' : 'SD-WAN 策略读取失败：'}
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
            placeholder={isEnglish ? 'Search SD-WAN policies...' : '搜索 SD-WAN 策略...'}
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
            icon={<Network size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching SD-WAN policies'
                  : '没有匹配的 SD-WAN 策略'
                : isEnglish
                  ? 'No SD-WAN policies yet'
                  : '还没有 SD-WAN 策略'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a rule to steer traffic using path quality and traffic distribution profiles.'
                  : '创建规则，根据路径质量与流量分发配置文件引导流量。'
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
            <table className="data-table sdwan-policy-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Source' : '源'}</th>
                  <th>{isEnglish ? 'Destination' : '目的'}</th>
                  <th>{isEnglish ? 'Application / Service' : '应用 / 服务'}</th>
                  <th>{isEnglish ? 'Path Quality' : '路径质量'}</th>
                  <th>{isEnglish ? 'Traffic Distribution' : '流量分发'}</th>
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
                        <button type="button" className="text-link sdwan-policy-name-link" onClick={() => openEdit(row)}>
                          {row.name}
                        </button>
                        {row.description ? <div className="sdwan-policy-cell-note">{row.description}</div> : null}
                      </td>
                      <td>
                        <div>Zone: {row.from.includes('any') ? 'any' : row.from.join(', ')}</div>
                        <div className="sdwan-policy-cell-note">{row.source.join(', ')} · {row.sourceUser.join(', ')}</div>
                      </td>
                      <td>
                        <div>Zone: {row.to.includes('any') ? 'any' : row.to.join(', ')}</div>
                        <div className="sdwan-policy-cell-note">{row.destination.join(', ')}</div>
                      </td>
                      <td>
                        <div>{row.application.join(', ')}</div>
                        <div className="sdwan-policy-cell-note">{row.service.join(', ')}</div>
                      </td>
                      <td>
                        <div>{row.pathQualityProfile || '—'}</div>
                        {row.saasQualityProfile ? <div className="sdwan-policy-cell-note">{isEnglish ? 'SaaS' : 'SaaS'}: {row.saasQualityProfile}</div> : null}
                        {row.errorCorrectionProfile ? <div className="sdwan-policy-cell-note">{isEnglish ? 'Error correction' : '纠错'}: {row.errorCorrectionProfile}</div> : null}
                      </td>
                      <td>{row.trafficDistributionProfile || '—'}</td>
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
                ? 'New SD-WAN Policy'
                : '新建 SD-WAN 策略'
              : isEnglish
                ? 'Edit SD-WAN Policy'
                : '编辑 SD-WAN 策略'
            : ''
        }
        eyebrow={isEnglish ? 'Policies > SD-WAN' : '策略 > SD-WAN'}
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
          <div className="sdwan-policy-editor">
            <div className="sdwan-policy-tabs" role="tablist" aria-label={isEnglish ? 'SD-WAN policy rule tabs' : 'SD-WAN 策略规则页签'}>
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`sdwan-policy-tab ${tab === item.key ? 'is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="form-stack sdwan-policy-form">
              {tab === 'general' ? (
                <>
                  <Field label={isEnglish ? 'Name' : '名称'} hint={isEnglish ? 'Unique name; cannot be renamed after creation.' : '名称唯一，创建后不可修改。'} required>
                    <TextInput
                      value={editor.name}
                      disabled={!editor.isNew || saving}
                      maxLength={63}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={isEnglish ? 'e.g. sdwan-web' : '例如 sdwan-web'}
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
                    label={isEnglish ? 'Disable this rule' : '停用此策略'}
                    checked={editor.disabled}
                    disabled={saving}
                    onChange={(event) => updateEditor({ disabled: event.target.checked })}
                  />
                </>
              ) : null}

              {tab === 'source' ? (
                <>
                  <Field
                    label={isEnglish ? 'Source Zone' : '源区域'}
                    hint={isEnglish ? 'Only layer3 zones are available.' : '仅列出三层区域。'}
                  >
                    <MultiSelect
                      value={editor.from}
                      onChange={(from) => updateEditor({ from })}
                      options={options.zone}
                      placeholder={isEnglish ? 'Select zones or any' : '选择区域或 any'}
                      disabled={saving}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Source Address' : '源地址'}
                    hint={isEnglish ? 'Addresses, address groups, EDLs or any.' : '地址、地址组、外部动态列表或 any。'}
                  >
                    <MultiSelect
                      value={editor.source}
                      onChange={(source) => updateEditor({ source })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type addresses...' : '选择或输入地址...'}
                      disabled={saving}
                    />
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Negate Source Address' : '源地址取反'}
                    checked={editor.negateSource}
                    disabled={saving}
                    onChange={(event) => updateEditor({ negateSource: event.target.checked })}
                  />
                  <Field label={isEnglish ? 'Source User' : '源用户'}>
                    <MultiSelect
                      value={editor.sourceUser}
                      onChange={(sourceUser) => updateEditor({ sourceUser })}
                      options={['any']}
                      allowCustom
                      placeholder={isEnglish ? 'Users or any' : '用户或 any'}
                      disabled={saving}
                    />
                  </Field>
                </>
              ) : null}

              {tab === 'destination' ? (
                <>
                  <Field
                    label={isEnglish ? 'Destination Zone' : '目的区域'}
                    hint={isEnglish ? 'Only layer3 zones are available.' : '仅列出三层区域。'}
                  >
                    <MultiSelect
                      value={editor.to}
                      onChange={(to) => updateEditor({ to })}
                      options={options.zone}
                      placeholder={isEnglish ? 'Select zones or any' : '选择区域或 any'}
                      disabled={saving}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Destination Address' : '目的地址'}
                    hint={isEnglish ? 'Addresses, address groups, EDLs or any.' : '地址、地址组、外部动态列表或 any。'}
                  >
                    <MultiSelect
                      value={editor.destination}
                      onChange={(destination) => updateEditor({ destination })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type addresses...' : '选择或输入地址...'}
                      disabled={saving}
                    />
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Negate Destination Address' : '目的地址取反'}
                    checked={editor.negateDestination}
                    disabled={saving}
                    onChange={(event) => updateEditor({ negateDestination: event.target.checked })}
                  />
                </>
              ) : null}

              {tab === 'application' ? (
                <>
                  <Field
                    label={isEnglish ? 'Application' : '应用'}
                    hint={isEnglish ? 'Applications, application groups, filters or any.' : '应用、应用组、应用过滤器或 any。'}
                  >
                    <MultiSelect
                      value={editor.application}
                      onChange={(application) => updateEditor({ application })}
                      options={options.application}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type applications...' : '选择或输入应用...'}
                      disabled={saving}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Service' : '服务'}
                    hint={isEnglish ? 'Services, service groups or any.' : '服务、服务组或 any。'}
                  >
                    <MultiSelect
                      value={editor.service}
                      onChange={(service) => updateEditor({ service })}
                      options={options.service}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type services...' : '选择或输入服务...'}
                      disabled={saving}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Path Quality Profile' : '路径质量配置文件'}
                    hint={isEnglish ? 'Required. Only path quality profiles are available.' : '必填；仅列出路径质量配置文件。'}
                    required
                  >
                    <SelectInput
                      value={editor.pathQualityProfile}
                      disabled={saving}
                      onChange={(event) => updateEditor({ pathQualityProfile: event.target.value })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {editor.pathQualityProfile && !options.pathQuality.includes(editor.pathQualityProfile) ? (
                        <option value={editor.pathQualityProfile}>{editor.pathQualityProfile}</option>
                      ) : null}
                      {options.pathQuality.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  {options.pathQuality.length === 0 ? (
                    <div className="sdwan-policy-note">
                      {isEnglish ? 'No path quality profiles exist yet.' : '尚无路径质量配置文件。'}
                    </div>
                  ) : null}
                  <Field
                    label={isEnglish ? 'SaaS Quality Profile' : 'SaaS 质量配置文件'}
                    hint={
                      isEnglish
                        ? 'Optional. Cannot be combined with error correction.'
                        : '可选；不能与纠错配置文件同时选择。'
                    }
                  >
                    <SelectInput
                      value={editor.saasQualityProfile}
                      disabled={saving}
                      onChange={(event) => chooseSaas(event.target.value)}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {editor.saasQualityProfile && !options.saasQuality.includes(editor.saasQualityProfile) ? (
                        <option value={editor.saasQualityProfile}>{editor.saasQualityProfile}</option>
                      ) : null}
                      {options.saasQuality.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  {options.saasQuality.length === 0 ? (
                    <div className="sdwan-policy-note">
                      {isEnglish ? 'No SaaS quality profiles exist yet.' : '尚无 SaaS 质量配置文件。'}
                    </div>
                  ) : null}
                  <Field
                    label={isEnglish ? 'Error Correction Profile' : '纠错配置文件'}
                    hint={
                      isEnglish
                        ? 'Optional. Cannot be combined with SaaS quality.'
                        : '可选；不能与 SaaS 质量配置文件同时选择。'
                    }
                  >
                    <SelectInput
                      value={editor.errorCorrectionProfile}
                      disabled={saving}
                      onChange={(event) => chooseErrorCorrection(event.target.value)}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {editor.errorCorrectionProfile && !options.errorCorrection.includes(editor.errorCorrectionProfile) ? (
                        <option value={editor.errorCorrectionProfile}>{editor.errorCorrectionProfile}</option>
                      ) : null}
                      {options.errorCorrection.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  {options.errorCorrection.length === 0 ? (
                    <div className="sdwan-policy-note">
                      {isEnglish ? 'No error correction profiles exist yet.' : '尚无纠错配置文件。'}
                    </div>
                  ) : null}
                </>
              ) : null}

              {tab === 'path' ? (
                <>
                  <Field
                    label={isEnglish ? 'Traffic Distribution Profile' : '流量分发配置文件'}
                    hint={isEnglish ? 'Required. Select how traffic is distributed across links.' : '必填；选择流量在链路间的分发方式。'}
                    required
                  >
                    <SelectInput
                      value={editor.trafficDistributionProfile}
                      disabled={saving}
                      onChange={(event) => updateEditor({ trafficDistributionProfile: event.target.value })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {editor.trafficDistributionProfile && !options.trafficDistribution.includes(editor.trafficDistributionProfile) ? (
                        <option value={editor.trafficDistributionProfile}>{editor.trafficDistributionProfile}</option>
                      ) : null}
                      {options.trafficDistribution.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  {options.trafficDistribution.length === 0 ? (
                    <div className="sdwan-policy-note">
                      {isEnglish ? 'No traffic distribution profiles exist yet.' : '尚无流量分发配置文件。'}
                    </div>
                  ) : null}
                  <div className="sdwan-policy-note">
                    {isEnglish
                      ? 'Existing NAT session failover settings are preserved automatically when the rule is saved.'
                      : '编辑并保存时会自动保留已有的 NAT 会话故障切换设置。'}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
