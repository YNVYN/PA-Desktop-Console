import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleSlash,
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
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
import { COMMON_SERVICES } from '../lib/constants'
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
import './DosProtectionPolicyPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type TabKey = 'general' | 'source' | 'destination' | 'options'
type DirectionType = 'zone' | 'interface'
type DosAction = 'deny' | 'allow' | 'protect'

interface DosRuleRow {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  fromType: DirectionType
  from: string[]
  source: string[]
  sourceUser: string[]
  toType: DirectionType
  to: string[]
  destination: string[]
  service: string[]
  action: DosAction
  schedule: string
  logSetting: string
  aggregateProfile: string
  classifiedProfile: string
  classificationAddress: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}

interface DosRuleEditor extends Omit<DosRuleRow, 'entry'> {
  isNew: boolean
  originalName: string
  entry: XmlElement | null
}

interface Options {
  zone: string[]
  destinationZone: string[]
  interfaces: string[]
  address: string[]
  service: string[]
  tag: string[]
  schedule: string[]
  aggregateProfiles: string[]
  classifiedProfiles: string[]
  logSetting: string[]
}

const EMPTY_OPTIONS: Options = {
  zone: [],
  destinationZone: ['multicast'],
  interfaces: [],
  address: ['any'],
  service: ['any'],
  tag: [],
  schedule: [],
  aggregateProfiles: [],
  classifiedProfiles: [],
  logSetting: []
}

const DEFAULT_EDITOR: DosRuleEditor = {
  isNew: true,
  originalName: '',
  entry: null,
  key: '',
  name: '',
  index: 1,
  tags: [],
  description: '',
  groupTag: '',
  fromType: 'zone',
  from: [],
  source: ['any'],
  sourceUser: ['any'],
  toType: 'zone',
  to: [],
  destination: ['any'],
  service: ['any'],
  action: 'allow',
  schedule: '',
  logSetting: '',
  aggregateProfile: '',
  classifiedProfile: '',
  classificationAddress: 'source-ip-only',
  disabled: false,
  negateSource: false,
  negateDestination: false
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readDirection(entry: XmlElement, tag: 'from' | 'to'): { type: DirectionType; values: string[] } {
  const node = childOf(entry, tag)
  if (node?.children.some((child) => child.tag === 'interface')) {
    return { type: 'interface', values: readMembers(node, 'interface') }
  }
  return { type: 'zone', values: readMembers(node, 'zone') }
}

function readRule(entry: XmlElement, index: number): DosRuleRow {
  const name = entry.attributes.name ?? ''
  const from = readDirection(entry, 'from')
  const to = readDirection(entry, 'to')
  const actionNode = childOf(entry, 'action')
  const action: DosAction = actionNode?.children.some((child) => child.tag === 'deny')
    ? 'deny'
    : actionNode?.children.some((child) => child.tag === 'protect')
      ? 'protect'
      : 'allow'
  const protection = childOf(entry, 'protection')
  const classified = childOf(protection, 'classified')
  return {
    entry,
    key: name,
    name,
    index,
    tags: readMembers(entry, 'tag'),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    fromType: from.type,
    from: from.values,
    source: (() => {
      const values = readMembers(entry, 'source')
      return values.length > 0 ? values : ['any']
    })(),
    sourceUser: (() => {
      const values = readMembers(entry, 'source-user')
      return values.length > 0 ? values : ['any']
    })(),
    toType: to.type,
    to: to.values,
    destination: (() => {
      const values = readMembers(entry, 'destination')
      return values.length > 0 ? values : ['any']
    })(),
    service: (() => {
      const values = readMembers(entry, 'service')
      return values.length > 0 ? values : ['any']
    })(),
    action,
    schedule: readText(entry, 'schedule'),
    logSetting: readText(entry, 'log-setting'),
    aggregateProfile: readText(childOf(protection, 'aggregate'), 'profile'),
    classifiedProfile: readText(classified, 'profile'),
    classificationAddress: readText(childOf(classified, 'classification-criteria'), 'address', 'source-ip-only'),
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}

function toEditor(row: DosRuleRow): DosRuleEditor {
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

function setDirection(entry: XmlElement, tag: 'from' | 'to', type: DirectionType, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  const node = emptyElement(tag)
  const choice = emptyElement(type)
  for (const value of values) {
    const member = emptyElement('member')
    member.text = value
    choice.children.push(member)
  }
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

function setBool(entry: XmlElement, tag: string, value: boolean): void {
  setLeaf(entry, tag, value ? 'yes' : '')
}

function normalize(values: string[], fallback: string[]): string[] {
  return values.length > 0 ? values : [...fallback]
}

function applyRule(editor: DosRuleEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setDirection(entry, 'from', editor.fromType, editor.from)
  setDirection(entry, 'to', editor.toType, editor.to)
  setMembers(entry, 'source', normalize(editor.source, ['any']))
  setMembers(entry, 'destination', normalize(editor.destination, ['any']))
  setMembers(entry, 'source-user', normalize(editor.sourceUser, ['any']))
  setMembers(entry, 'service', normalize(editor.service, ['any']))
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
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
    if (editor.aggregateProfile.trim()) {
      const aggregate = emptyElement('aggregate')
      setLeaf(aggregate, 'profile', editor.aggregateProfile.trim())
      protection.children.push(aggregate)
    }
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

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}

function uniqSorted(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true })
  )
}

function collectEntryNames(node: XmlElement | null): string[] {
  if (!node) return []
  const names: string[] = []
  for (const child of node.children) {
    if (child.tag === 'entry' && child.attributes.name) names.push(child.attributes.name)
    names.push(...collectEntryNames(child))
  }
  return names
}

export function DosProtectionPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/dos/rules`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'rulebase' },
      { key: 'dos' },
      { key: 'rules' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<DosRuleRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<DosRuleEditor | null>(null)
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
        const [result, zoneTree, addressTree, addressGroupTree, serviceTree, serviceGroupTree, tagTree, scheduleTree, profileTree, logTree, interfaceTree] =
          await Promise.all([
            unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
            safeTree(`${base}/zone`, vsysLeaf('zone')),
            safeTree(`${base}/address`, vsysLeaf('address')),
            safeTree(`${base}/address-group`, vsysLeaf('address-group')),
            safeTree(`${base}/service`, vsysLeaf('service')),
            safeTree(`${base}/service-group`, vsysLeaf('service-group')),
            safeTree(`${base}/tag`, vsysLeaf('tag')),
            safeTree(`${base}/schedule`, vsysLeaf('schedule')),
            safeTree(`${base}/profiles/dos-protection`, [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'vsys' },
              { key: 'entry', name: vsysName },
              { key: 'profiles' },
              { key: 'dos-protection' }
            ]),
            safeTree('/config/shared/log-settings/profiles', [{ key: 'shared' }, { key: 'log-settings' }, { key: 'profiles' }]),
            safeTree(`/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`, [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'network' },
              { key: 'interface' }
            ])
          ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((entry, index) => readRule(entry, index + 1))
        )
        const entryNames = (tree: XmlElement | null): string[] =>
          (tree?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name ?? '')
        const profiles = (profileTree?.children ?? []).filter(
          (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
        )
        setOptions({
          zone: uniqSorted(entryNames(zoneTree)),
          destinationZone: uniqSorted(['multicast', ...entryNames(zoneTree)]),
          interfaces: uniqSorted(collectEntryNames(interfaceTree)),
          address: uniqSorted(['any', ...entryNames(addressTree), ...entryNames(addressGroupTree)]),
          service: uniqSorted([...['any'], ...COMMON_SERVICES, ...entryNames(serviceTree), ...entryNames(serviceGroupTree)]),
          tag: uniqSorted(entryNames(tagTree)),
          schedule: uniqSorted(entryNames(scheduleTree)),
          aggregateProfiles: uniqSorted(profiles.filter((p) => readText(p, 'type') === 'aggregate').map((p) => p.attributes.name ?? '')),
          classifiedProfiles: uniqSorted(profiles.filter((p) => readText(p, 'type') === 'classified').map((p) => p.attributes.name ?? '')),
          logSetting: uniqSorted(entryNames(logTree))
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
        row.sourceUser.join(' '),
        row.to.join(' '),
        row.destination.join(' '),
        row.service.join(' '),
        row.action,
        row.schedule,
        row.logSetting,
        row.aggregateProfile,
        row.classifiedProfile,
        row.classificationAddress
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    if (offline) return
    setEditor({ ...DEFAULT_EDITOR, tags: [], from: [], to: [], source: ['any'], destination: ['any'], service: ['any'] })
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: DosRuleRow): void => {
    if (offline) return
    setEditor(toEditor(row))
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const openClone = (row: DosRuleRow): void => {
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

  const updateEditor = (patch: Partial<DosRuleEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const changeDirectionType = (side: 'from' | 'to', type: DirectionType): void => {
    if (!editor) return
    if (side === 'from') updateEditor({ fromType: type, from: [] })
    else updateEditor({ toType: type, to: [] })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this DoS protection policy will be lost on close.'
          : '当前 DoS 保护策略的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a DoS protection policy name.' : '请输入 DoS 保护策略名称。')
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
      setFormError(isEnglish ? 'A DoS protection policy with this name already exists.' : '已存在同名 DoS 保护策略。')
      return
    }
    if (editor.from.length === 0 || editor.to.length === 0) {
      setFormError(
        isEnglish
          ? 'Source and destination zone/interface need at least one value; any is not accepted.'
          : '源/目的区域或接口至少需要选择一个值；不能使用 any。'
      )
      return
    }
    if (editor.source.length === 0 || editor.destination.length === 0 || editor.service.length === 0) {
      setFormError(
        isEnglish
          ? 'Source/Destination Address and Service need at least one value.'
          : '源/目的地址和服务至少需要一个值。'
      )
      return
    }
    if (editor.action === 'protect' && !editor.aggregateProfile.trim() && !editor.classifiedProfile.trim()) {
      setFormError(
        isEnglish
          ? 'Protect action needs an aggregate or classified DoS profile.'
          : 'Protect 动作需要至少选择一个聚合或分类 DoS 配置文件。'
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
            ? `DoS protection policy “${name}” created (not yet committed).`
            : `已创建 DoS 保护策略“${name}”（尚未提交）。`
          : isEnglish
            ? `DoS protection policy “${name}” saved (not yet committed).`
            : `已保存 DoS 保护策略“${name}”（尚未提交）。`,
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

  const toggleRule = async (row: DosRuleRow): Promise<void> => {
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
            ? `DoS protection policy “${row.name}” disabled (not yet committed).`
            : `已停用 DoS 保护策略“${row.name}”（尚未提交）。`
          : isEnglish
            ? `DoS protection policy “${row.name}” enabled (not yet committed).`
            : `已启用 DoS 保护策略“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const moveRule = async (row: DosRuleRow, direction: 'up' | 'down'): Promise<void> => {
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
          ? `Moved DoS protection policy “${row.name}” ${direction}.`
          : `已将 DoS 保护策略“${row.name}”${direction === 'up' ? '上移' : '下移'}。`,
        'success'
      )
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }

  const removeRule = async (row: DosRuleRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete DoS Protection Policy' : '删除 DoS 保护策略',
      message: isEnglish
        ? `Delete DoS protection policy “${row.name}”?`
        : `确定删除 DoS 保护策略“${row.name}”吗？`,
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
          ? `DoS protection policy “${row.name}” deleted (not yet committed).`
          : `已删除 DoS 保护策略“${row.name}”（尚未提交）。`,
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
    { key: 'options', label: isEnglish ? 'Option/Protection' : '选项/保护' }
  ]

  const actionLabel = (action: DosAction): string => {
    if (action === 'deny') return isEnglish ? 'Deny' : '拒绝'
    if (action === 'protect') return isEnglish ? 'Protect' : '保护'
    return isEnglish ? 'Allow' : '允许'
  }

  const sourceZoneOptions = options.zone
  const destinationZoneOptions = options.destinationZone

  return (
    <div className="page dos-policy-page">
      <PageHeader
        eyebrow={isEnglish ? 'Policies' : '策略'}
        title={isEnglish ? 'DoS Protection' : 'DoS 保护'}
        description={
          isEnglish
            ? 'Configure zone or interface based DoS protection rules. Changes are written to the candidate configuration.'
            : '配置基于区域或接口的 DoS 保护规则；修改写入候选配置，提交后生效。'
        }
        actions={
          <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate} disabled={offline}>
            {isEnglish ? 'Add Rule' : '添加规则'}
          </Button>
        }
      />
      {offline ? (
        <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：DoS 保护策略编辑已禁用。'}</Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load DoS protection policies: ' : 'DoS 保护策略读取失败：'}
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
            placeholder={isEnglish ? 'Search DoS protection policies...' : '搜索 DoS 保护策略...'}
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
            icon={<ShieldAlert size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching DoS protection policies'
                  : '没有匹配的 DoS 保护策略'
                : isEnglish
                  ? 'No DoS protection policies yet'
                  : '还没有 DoS 保护策略'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a rule to deny, allow or protect matching zone/interface traffic.'
                  : '创建规则，对匹配的区域或接口流量执行拒绝、允许或保护动作。'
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
            <table className="data-table dos-policy-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Source' : '源'}</th>
                  <th>{isEnglish ? 'Destination' : '目的'}</th>
                  <th>{isEnglish ? 'Action' : '动作'}</th>
                  <th>{isEnglish ? 'Protection' : '保护'}</th>
                  <th>{isEnglish ? 'Service' : '服务'}</th>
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
                        <button type="button" className="text-link dos-policy-name-link" onClick={() => openEdit(row)}>
                          {row.name}
                        </button>
                        {row.description ? <div className="dos-policy-cell-note">{row.description}</div> : null}
                      </td>
                      <td>
                        <div>{row.fromType === 'zone' ? (isEnglish ? 'Zone' : '区域') : isEnglish ? 'Interface' : '接口'}: {row.from.join(', ')}</div>
                        <div className="dos-policy-cell-note">
                          {row.source.join(', ')} · {row.sourceUser.join(', ')}
                        </div>
                      </td>
                      <td>
                        <div>{row.toType === 'zone' ? (isEnglish ? 'Zone' : '区域') : isEnglish ? 'Interface' : '接口'}: {row.to.join(', ')}</div>
                        <div className="dos-policy-cell-note">{row.destination.join(', ')}</div>
                      </td>
                      <td>{actionLabel(row.action)}</td>
                      <td>
                        {row.aggregateProfile || row.classifiedProfile ? (
                          <>
                            {row.aggregateProfile ? <div>{isEnglish ? 'Aggregate' : '聚合'}: {row.aggregateProfile}</div> : null}
                            {row.classifiedProfile ? (
                              <div className="dos-policy-cell-note">
                                {isEnglish ? 'Classified' : '分类'}: {row.classifiedProfile} ({row.classificationAddress})
                              </div>
                            ) : null}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{row.service.join(', ')}</td>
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
                ? 'New DoS Protection Policy'
                : '新建 DoS 保护策略'
              : isEnglish
                ? 'Edit DoS Protection Policy'
                : '编辑 DoS 保护策略'
            : ''
        }
        eyebrow={isEnglish ? 'Policies > DoS Protection' : '策略 > DoS 保护'}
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
          <div className="dos-policy-editor">
            <div className="dos-policy-tabs" role="tablist" aria-label={isEnglish ? 'DoS protection policy rule tabs' : 'DoS 保护策略规则页签'}>
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`dos-policy-tab ${tab === item.key ? 'is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="form-stack dos-policy-form">
              {tab === 'general' ? (
                <>
                  <Field label={isEnglish ? 'Name' : '名称'} hint={isEnglish ? 'Unique name; cannot be renamed after creation.' : '名称唯一，创建后不可修改。'} required>
                    <TextInput
                      value={editor.name}
                      disabled={!editor.isNew || saving}
                      maxLength={63}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={isEnglish ? 'e.g. dos-web' : '例如 dos-web'}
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
                  <Field label={isEnglish ? 'Type' : '类型'}>
                    <SelectInput
                      value={editor.fromType}
                      disabled={saving}
                      onChange={(event) => changeDirectionType('from', event.target.value as DirectionType)}
                    >
                      <option value="zone">{isEnglish ? 'Zone' : '区域'}</option>
                      <option value="interface">{isEnglish ? 'Interface' : '接口'}</option>
                    </SelectInput>
                  </Field>
                  <Field
                    label={editor.fromType === 'zone' ? (isEnglish ? 'Source Zone' : '源区域') : isEnglish ? 'Source Interface' : '源接口'}
                    hint={
                      isEnglish
                        ? 'Select at least one value. any is not accepted for DoS source zone/interface.'
                        : '至少选择一个值；DoS 源区域/接口不接受 any。'
                    }
                    required
                  >
                    <MultiSelect
                      value={editor.from}
                      onChange={(from) => updateEditor({ from })}
                      options={editor.fromType === 'zone' ? sourceZoneOptions : options.interfaces}
                      allowCustom={editor.fromType === 'interface'}
                      placeholder={
                        editor.fromType === 'zone'
                          ? isEnglish
                            ? 'Select source zones'
                            : '选择源区域'
                          : isEnglish
                            ? 'Select or type source interfaces'
                            : '选择或输入源接口'
                      }
                      disabled={saving}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Source Address' : '源地址'}>
                    <MultiSelect
                      value={editor.source}
                      onChange={(source) => updateEditor({ source })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type addresses...' : '选择或输入地址...'}
                      disabled={saving}
                    />
                  </Field>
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
                  <Checkbox
                    label={isEnglish ? 'Negate Source Address' : '源地址取反'}
                    checked={editor.negateSource}
                    disabled={saving}
                    onChange={(event) => updateEditor({ negateSource: event.target.checked })}
                  />
                </>
              ) : null}

              {tab === 'destination' ? (
                <>
                  <Field label={isEnglish ? 'Type' : '类型'}>
                    <SelectInput
                      value={editor.toType}
                      disabled={saving}
                      onChange={(event) => changeDirectionType('to', event.target.value as DirectionType)}
                    >
                      <option value="zone">{isEnglish ? 'Zone' : '区域'}</option>
                      <option value="interface">{isEnglish ? 'Interface' : '接口'}</option>
                    </SelectInput>
                  </Field>
                  <Field
                    label={editor.toType === 'zone' ? (isEnglish ? 'Destination Zone' : '目的区域') : isEnglish ? 'Destination Interface' : '目的接口'}
                    hint={
                      isEnglish
                        ? 'Select at least one value. any is not accepted; multicast is available for destination zone.'
                        : '至少选择一个值；不接受 any；目的区域可选 multicast。'
                    }
                    required
                  >
                    <MultiSelect
                      value={editor.to}
                      onChange={(to) => updateEditor({ to })}
                      options={editor.toType === 'zone' ? destinationZoneOptions : options.interfaces}
                      allowCustom={editor.toType === 'interface'}
                      placeholder={
                        editor.toType === 'zone'
                          ? isEnglish
                            ? 'Select destination zones'
                            : '选择目的区域'
                          : isEnglish
                            ? 'Select or type destination interfaces'
                            : '选择或输入目的接口'
                      }
                      disabled={saving}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Destination Address' : '目的地址'}>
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

              {tab === 'options' ? (
                <>
                  <Field label={isEnglish ? 'Service' : '服务'}>
                    <MultiSelect
                      value={editor.service}
                      onChange={(service) => updateEditor({ service })}
                      options={options.service}
                      allowCustom
                      placeholder={isEnglish ? 'Services or any' : '服务或 any'}
                      disabled={saving}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Action' : '动作'} required>
                    <SelectInput
                      value={editor.action}
                      disabled={saving}
                      onChange={(event) => updateEditor({ action: event.target.value as DosAction })}
                    >
                      <option value="deny">{isEnglish ? 'Deny' : '拒绝'}</option>
                      <option value="allow">{isEnglish ? 'Allow' : '允许'}</option>
                      <option value="protect">{isEnglish ? 'Protect' : '保护'}</option>
                    </SelectInput>
                  </Field>
                  <Field
                    label={isEnglish ? 'Schedule' : '计划'}
                    hint={isEnglish ? 'Optional schedule name.' : '可选，计划名称。'}
                  >
                    <TextInput
                      value={editor.schedule}
                      list="dos-policy-schedule-list"
                      spellCheck={false}
                      disabled={saving}
                      onChange={(event) => updateEditor({ schedule: event.target.value })}
                    />
                    <datalist id="dos-policy-schedule-list">
                      {options.schedule.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  </Field>
                  <Field
                    label={isEnglish ? 'Log Forwarding' : '日志转发'}
                    hint={isEnglish ? 'Optional log forwarding profile name.' : '可选，日志转发配置名称。'}
                  >
                    <TextInput
                      value={editor.logSetting}
                      list="dos-policy-log-list"
                      spellCheck={false}
                      disabled={saving}
                      onChange={(event) => updateEditor({ logSetting: event.target.value })}
                    />
                    <datalist id="dos-policy-log-list">
                      {options.logSetting.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  </Field>
                  <Field
                    label={isEnglish ? 'Aggregate Profile' : '聚合配置文件'}
                    hint={isEnglish ? 'Only DoS profiles of type aggregate are available.' : '仅可选择类型为 aggregate 的 DoS 配置文件。'}
                  >
                    <SelectInput
                      value={editor.aggregateProfile}
                      disabled={saving}
                      onChange={(event) => updateEditor({ aggregateProfile: event.target.value })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {editor.aggregateProfile && !options.aggregateProfiles.includes(editor.aggregateProfile) ? (
                        <option value={editor.aggregateProfile}>{editor.aggregateProfile}</option>
                      ) : null}
                      {options.aggregateProfiles.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  {options.aggregateProfiles.length === 0 ? (
                    <div className="dos-policy-note">
                      {isEnglish
                        ? 'No aggregate DoS profiles exist yet.'
                        : '尚无聚合 DoS 配置文件。'}
                    </div>
                  ) : null}
                  <Field
                    label={isEnglish ? 'Classified Profile' : '分类配置文件'}
                    hint={isEnglish ? 'Only DoS profiles of type classified are available.' : '仅可选择类型为 classified 的 DoS 配置文件。'}
                  >
                    <SelectInput
                      value={editor.classifiedProfile}
                      disabled={saving}
                      onChange={(event) => updateEditor({ classifiedProfile: event.target.value })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {editor.classifiedProfile && !options.classifiedProfiles.includes(editor.classifiedProfile) ? (
                        <option value={editor.classifiedProfile}>{editor.classifiedProfile}</option>
                      ) : null}
                      {options.classifiedProfiles.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  {options.classifiedProfiles.length === 0 ? (
                    <div className="dos-policy-note">
                      {isEnglish
                        ? 'No classified DoS profiles exist yet.'
                        : '尚无分类 DoS 配置文件。'}
                    </div>
                  ) : null}
                  <Field
                    label={isEnglish ? 'Classification Address' : '分类地址'}
                    hint={
                      isEnglish
                        ? 'Address criterion used by the classified profile.'
                        : '分类配置文件使用的地址判定条件。'
                    }
                  >
                    <SelectInput
                      value={editor.classificationAddress}
                      disabled={saving || !editor.classifiedProfile}
                      onChange={(event) => updateEditor({ classificationAddress: event.target.value })}
                    >
                      <option value="source-ip-only">source-ip-only</option>
                      <option value="destination-ip-only">destination-ip-only</option>
                      <option value="src-dest-ip-both">src-dest-ip-both</option>
                    </SelectInput>
                  </Field>
                  {editor.action === 'protect' && options.aggregateProfiles.length === 0 && options.classifiedProfiles.length === 0 ? (
                    <Notice tone="warning">
                      {isEnglish
                        ? 'Protect action needs an aggregate or classified DoS profile, but none exist yet.'
                        : 'Protect 动作需要至少一个聚合或分类 DoS 配置文件，但当前都不存在。'}
                    </Notice>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
