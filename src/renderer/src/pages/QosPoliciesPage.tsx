import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronsDown,
  ChevronsUp,
  CircleCheck,
  CircleSlash,
  Copy,
  FileDown,
  Gauge,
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
  Modal,
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './QosPoliciesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const QOS_CLASSES = ['1', '2', '3', '4', '5', '6', '7', '8']
const SIMPLE_CODEPOINTS = [
  'ef',
  'af11',
  'af12',
  'af13',
  'af21',
  'af22',
  'af23',
  'af31',
  'af32',
  'af33',
  'af41',
  'af42',
  'af43',
  'cs0',
  'cs1',
  'cs2',
  'cs3',
  'cs4',
  'cs5',
  'cs6',
  'cs7'
]

type TabKey = 'general' | 'source' | 'destination' | 'application' | 'service' | 'dscp' | 'other'
type DscpMode = 'any' | 'codepoints'
type MoveDirection = 'top' | 'up' | 'down' | 'bottom'
type OptionKey = 'zone' | 'address' | 'service' | 'application' | 'tag' | 'schedule'
type Options = Record<OptionKey, string[]>

interface QosRow {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  from: string[]
  to: string[]
  source: string[]
  destination: string[]
  sourceUser: string[]
  sourceHip: string[]
  destinationHip: string[]
  application: string[]
  service: string[]
  category: string[]
  schedule: string
  dscpMode: DscpMode
  codepoints: string[]
  qosClass: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}

interface QosEditor extends Omit<QosRow, 'entry'> {
  isNew: boolean
  originalName: string
  entry: XmlElement | null
}

const EMPTY_OPTIONS: Options = {
  zone: ['any'],
  address: ['any'],
  service: ['any'],
  application: ['any'],
  tag: [],
  schedule: []
}

const EMPTY_EDITOR: QosEditor = {
  isNew: true,
  originalName: '',
  entry: null,
  key: '',
  index: 1,
  name: '',
  tags: [],
  description: '',
  groupTag: '',
  auditComment: '',
  from: ['any'],
  to: ['any'],
  source: ['any'],
  destination: ['any'],
  sourceUser: ['any'],
  sourceHip: ['any'],
  destinationHip: ['any'],
  application: ['any'],
  service: ['any'],
  category: ['any'],
  schedule: '',
  dscpMode: 'any',
  codepoints: [],
  qosClass: '1',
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

function readMembers(entry: XmlElement, tag: string, fallback: string[]): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}

function readDscp(entry: XmlElement): { dscpMode: DscpMode; codepoints: string[] } {
  const node = childOf(entry, 'dscp-tos')
  const codepoints = childOf(node, 'codepoints')
  if (!codepoints) return { dscpMode: 'any', codepoints: [] }
  const values: string[] = []
  for (const item of codepoints.children.filter((child) => child.tag === 'entry')) {
    const choice = childOf(item, 'choice')
    const branch =
      choice?.children.find((child) => child.tag !== 'member') ??
      item.children.find((child) => child.tag !== 'choice')
    const codepoint = readText(branch, 'codepoint')
    values.push(codepoint || item.attributes.name || '')
  }
  return {
    dscpMode: values.length > 0 ? 'codepoints' : 'any',
    codepoints: values.filter(Boolean)
  }
}

function readQos(entry: XmlElement, index: number): QosRow {
  const name = entry.attributes.name ?? ''
  return {
    entry,
    key: name,
    name,
    index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    auditComment: entry.attributes['audit-comment'] ?? '',
    from: readMembers(entry, 'from', ['any']),
    to: readMembers(entry, 'to', ['any']),
    source: readMembers(entry, 'source', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    sourceUser: readMembers(entry, 'source-user', ['any']),
    sourceHip: readMembers(entry, 'source-hip', ['any']),
    destinationHip: readMembers(entry, 'destination-hip', ['any']),
    application: readMembers(entry, 'application', ['any']),
    service: readMembers(entry, 'service', ['any']),
    category: readMembers(entry, 'category', ['any']),
    schedule: readText(entry, 'schedule'),
    ...readDscp(entry),
    qosClass: readText(childOf(entry, 'action'), 'class', '1'),
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}

function toEditor(row: QosRow): QosEditor {
  return {
    ...row,
    isNew: false,
    originalName: row.name,
    tags: [...row.tags],
    from: [...row.from],
    to: [...row.to],
    source: [...row.source],
    destination: [...row.destination],
    sourceUser: [...row.sourceUser],
    sourceHip: [...row.sourceHip],
    destinationHip: [...row.destinationHip],
    application: [...row.application],
    service: [...row.service],
    category: [...row.category],
    codepoints: [...row.codepoints],
    entry: cloneElement(row.entry)
  }
}

function setMembers(entry: XmlElement, tag: string, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (values.length === 0) return
  const node = emptyElement(tag)
  for (const value of values) {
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

function codepointBranch(value: string): string | null {
  if (value === 'ef') return 'ef'
  if (/^af(11|12|13|21|22|23|31|32|33|41|42|43)$/.test(value)) return 'af'
  if (/^cs[0-7]$/.test(value)) return 'cs'
  return null
}

function applyQos(editor: QosEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setMembers(entry, 'from', editor.from.length > 0 ? editor.from : ['any'])
  setMembers(entry, 'to', editor.to.length > 0 ? editor.to : ['any'])
  setMembers(entry, 'source', editor.source.length > 0 ? editor.source : ['any'])
  setMembers(entry, 'destination', editor.destination.length > 0 ? editor.destination : ['any'])
  setMembers(entry, 'source-user', editor.sourceUser.length > 0 ? editor.sourceUser : ['any'])
  setMembers(entry, 'source-hip', editor.sourceHip.length > 0 ? editor.sourceHip : ['any'])
  setMembers(entry, 'destination-hip', editor.destinationHip.length > 0 ? editor.destinationHip : ['any'])
  setMembers(entry, 'application', editor.application.length > 0 ? editor.application : ['any'])
  setMembers(entry, 'service', editor.service.length > 0 ? editor.service : ['any'])
  setMembers(entry, 'category', editor.category.length > 0 ? editor.category : ['any'])
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  const auditComment = editor.auditComment.trim()
  if (auditComment) entry.attributes['audit-comment'] = auditComment
  else delete entry.attributes['audit-comment']
  setLeaf(entry, 'schedule', editor.schedule)
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  entry.children = entry.children.filter(
    (child) => child.tag !== 'dscp-tos' && child.tag !== 'action'
  )
  if (editor.dscpMode === 'codepoints' && editor.codepoints.length > 0) {
    const dscp = emptyElement('dscp-tos')
    const list = emptyElement('codepoints')
    for (const value of editor.codepoints) {
      const branch = codepointBranch(value)
      if (!branch) continue
      const item = emptyElement('entry', { name: value })
      const typed = emptyElement(branch)
      const codepoint = emptyElement('codepoint')
      codepoint.text = value
      typed.children.push(codepoint)
      item.children.push(typed)
      list.children.push(item)
    }
    dscp.children.push(list)
    entry.children.push(dscp)
  }
  const action = emptyElement('action')
  setLeaf(action, 'class', editor.qosClass)
  entry.children.push(action)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}

function entryNames(tree: XmlElement | null): string[] {
  return (tree?.children ?? [])
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((child) => child.attributes.name ?? '')
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

function uniqSorted(values: string[]): string[] {
  return [...new Set(values)].sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true })
  )
}

function quoteXpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

export function QosPoliciesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/qos/rules`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'rulebase' },
      { key: 'qos' },
      { key: 'rules' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<QosRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<QosEditor | null>(null)
  const [tab, setTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [archiveOpen, setArchiveOpen] = useState(false)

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
        const emptyIfMissing = (failure: unknown): { raw: string } => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const optionSpecs: Array<{ key: OptionKey; path: string; steps: PathStep[] }> = [
          {
            key: 'zone',
            path: `${base}/zone`,
            steps: [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'vsys' },
              { key: 'entry', name: vsysName },
              { key: 'zone' }
            ]
          },
          {
            key: 'address',
            path: `${base}/address`,
            steps: [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'vsys' },
              { key: 'entry', name: vsysName },
              { key: 'address' }
            ]
          },
          {
            key: 'service',
            path: `${base}/service`,
            steps: [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'vsys' },
              { key: 'entry', name: vsysName },
              { key: 'service' }
            ]
          },
          {
            key: 'application',
            path: `${base}/application`,
            steps: [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'vsys' },
              { key: 'entry', name: vsysName },
              { key: 'application' }
            ]
          },
          {
            key: 'tag',
            path: `${base}/tag`,
            steps: [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'vsys' },
              { key: 'entry', name: vsysName },
              { key: 'tag' }
            ]
          },
          {
            key: 'schedule',
            path: `${base}/schedule`,
            steps: [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'vsys' },
              { key: 'entry', name: vsysName },
              { key: 'schedule' }
            ]
          }
        ]
        const [result, ...optionResults] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
          ...optionSpecs.map((spec) =>
            unwrap(window.pa.executeRawApi({ action: 'get', xpath: spec.path })).catch(emptyIfMissing)
          )
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? [])
            .filter(
              (child): child is XmlElement =>
                child.tag === 'entry' && Boolean(child.attributes.name)
            )
            .map((entry, index) => readQos(entry, index + 1))
        )
        const nextOptions: Options = {
          zone: ['any'],
          address: ['any'],
          service: ['any'],
          application: ['any'],
          tag: [],
          schedule: []
        }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = entryNames(tree)
          if (spec.key === 'tag') nextOptions.tag = names
          else if (spec.key === 'schedule') nextOptions.schedule = names
          else if (spec.key === 'address') {
            nextOptions.address = [...new Set([...nextOptions.address, ...names])]
          } else if (spec.key === 'service') {
            nextOptions.service = [...new Set([...nextOptions.service, ...names])]
          } else if (spec.key === 'application') {
            nextOptions.application = [...new Set([...nextOptions.application, ...names])]
          } else {
            nextOptions.zone = [...new Set([...nextOptions.zone, ...names])]
          }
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
        row.auditComment,
        row.tags.join(' '),
        row.from.join(' '),
        row.to.join(' '),
        row.source.join(' '),
        row.destination.join(' '),
        row.sourceUser.join(' '),
        row.application.join(' '),
        row.service.join(' '),
        row.dscpMode === 'codepoints' ? row.codepoints.join(' ') : 'any',
        row.qosClass,
        row.schedule
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    if (offline) return
    setEditor({ ...EMPTY_EDITOR, tags: [], codepoints: [] })
    setTab('general')
    setFormError('')
    setDirty(false)
    setArchiveOpen(false)
  }

  const openEdit = (row: QosRow): void => {
    if (offline) return
    setEditor(toEditor(row))
    setTab('general')
    setFormError('')
    setDirty(false)
    setArchiveOpen(false)
  }

  const openClone = (row: QosRow): void => {
    if (offline) return
    const name = uniqueCopyName(
      row.name,
      entries.map((item) => item.name),
      63
    )
    setEditor({
      ...toEditor(row),
      isNew: true,
      originalName: '',
      name,
      entry: null
    })
    setTab('general')
    setFormError('')
    setDirty(false)
    setArchiveOpen(false)
  }

  const updateEditor = (patch: Partial<QosEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (archiveOpen) {
      setArchiveOpen(false)
      return
    }
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this QoS policy will be lost on close.'
          : '当前 QoS 策略的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
    setArchiveOpen(false)
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a QoS rule name.' : '请输入 QoS 策略名称。')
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
      setFormError(
        isEnglish ? 'A QoS policy with this name already exists.' : '已存在同名 QoS 策略。'
      )
      return
    }
    if (editor.groupTag.trim().length > 127) {
      setFormError(
        isEnglish ? 'Group tag may contain up to 127 characters.' : '组分组的标记最多 127 个字符。'
      )
      return
    }
    if (editor.auditComment.length > 256) {
      setFormError(
        isEnglish ? 'Audit comment may contain up to 256 characters.' : '审核备注最多 256 个字符。'
      )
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
          ? 'Source/Destination Zone, Address, Application and Service need at least one value.'
          : '源/目的区域、地址、应用程序和服务至少需要一个值。'
      )
      return
    }
    if (editor.dscpMode === 'codepoints' && editor.codepoints.length === 0) {
      setFormError(
        isEnglish ? 'Add at least one codepoint or choose Any.' : '请至少添加一个代码点，或选择 Any。'
      )
      return
    }
    const bad = editor.codepoints.find((value) => !codepointBranch(value))
    if (editor.dscpMode === 'codepoints' && bad) {
      setFormError(
        isEnglish
          ? `Unsupported codepoint “${bad}”. Use ef, af11-af43 or cs0-cs7.`
          : `不支持的代码点“${bad}”。请使用 ef、af11–af43 或 cs0–cs7。`
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyQos(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${rulesBase}/entry[@name='${quoteXpathName(editor.originalName)}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `QoS policy “${name}” created (not yet committed).`
            : `已创建 QoS 策略“${name}”（尚未提交）。`
          : isEnglish
            ? `QoS policy “${name}” saved (not yet committed).`
            : `已保存 QoS 策略“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      setArchiveOpen(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const toggleRule = async (row: QosRow): Promise<void> => {
    if (offline) return
    const nextDisabled = !row.disabled
    try {
      const entry = cloneElement(row.entry)
      setBool(entry, 'disabled', nextDisabled)
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: `${rulesBase}/entry[@name='${quoteXpathName(row.name)}']`,
          element: serializeElement(entry)
        })
      )
      notify(
        nextDisabled
          ? isEnglish
            ? `QoS policy “${row.name}” disabled (not yet committed).`
            : `已停用 QoS 策略“${row.name}”（尚未提交）。`
          : isEnglish
            ? `QoS policy “${row.name}” enabled (not yet committed).`
            : `已启用 QoS 策略“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const moveRule = async (row: QosRow, direction: MoveDirection): Promise<void> => {
    if (offline) return
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    if (currentIndex < 0) return
    const target =
      direction === 'up'
        ? entries[currentIndex - 1]
        : direction === 'down'
          ? entries[currentIndex + 1]
          : undefined
    if ((direction === 'up' || direction === 'down') && !target) return
    try {
      const xpath = `${rulesBase}/entry[@name='${quoteXpathName(row.name)}']`
      const request =
        direction === 'top' || direction === 'bottom'
          ? { action: 'move' as const, xpath, where: direction }
          : {
              action: 'move' as const,
              xpath,
              where: direction === 'up' ? ('before' as const) : ('after' as const),
              dst: target!.name
            }
      await unwrap(window.pa.executeRawApi(request))
      notify(
        isEnglish
          ? `Moved QoS policy “${row.name}” ${
              direction === 'top' || direction === 'bottom'
                ? `to the ${direction}`
                : direction
            }.`
          : `已将 QoS 策略“${row.name}”${
              direction === 'top'
                ? '移到顶部'
                : direction === 'bottom'
                  ? '移到底部'
                  : direction === 'up'
                    ? '上移'
                    : '下移'
            }。`,
        'success'
      )
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }

  const deleteRule = async (row: QosRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete QoS Policy' : '删除 QoS 策略',
      message: isEnglish
        ? `Delete QoS policy “${row.name}”?`
        : `确定删除 QoS 策略“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? [
            'Deletion is written to the candidate configuration and takes effect after commit.',
            'Rule order matters; check references before deleting.'
          ]
        : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${rulesBase}/entry[@name='${quoteXpathName(row.name)}']`
        })
      )
      notify(
        isEnglish
          ? `QoS policy “${row.name}” deleted (not yet committed).`
          : `已删除 QoS 策略“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = [
      'Name',
      'Tags',
      'Source Zone',
      'Source Address',
      'Source User',
      'Source Device',
      'Destination Zone',
      'Destination Address',
      'Destination Device',
      'Application',
      'Service',
      'DSCP/ToS',
      'Class',
      'Schedule',
      'Description'
    ]
    const lines = rows.map((row) =>
      [
        row.name,
        row.tags.join('; '),
        row.from.join('; '),
        row.source.join('; '),
        row.sourceUser.join('; '),
        row.sourceHip.join('; '),
        row.to.join('; '),
        row.destination.join('; '),
        row.destinationHip.join('; '),
        row.application.join('; '),
        row.service.join('; '),
        row.dscpMode === 'codepoints' ? row.codepoints.join('; ') : 'any',
        row.qosClass,
        row.schedule,
        row.description
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'qos-policies.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'source', label: isEnglish ? 'Source' : '源' },
    { key: 'destination', label: isEnglish ? 'Destination' : '目的' },
    { key: 'application', label: isEnglish ? 'Application' : '应用程序' },
    { key: 'service', label: isEnglish ? 'Service/URL Category' : '服务/URL 类别' },
    { key: 'dscp', label: 'DSCP/ToS' },
    { key: 'other', label: isEnglish ? 'Other Settings' : '其他设置' }
  ]

  const tagOptions = editor
    ? [...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])]
    : options.tag
  const scheduleOptions = editor
    ? [...new Set([...(editor.schedule ? [editor.schedule] : []), ...options.schedule])]
    : options.schedule

  return (
    <div className="page qos-page">
      <PageHeader
        eyebrow={isEnglish ? 'Policies' : '策略'}
        title={isEnglish ? 'QoS' : 'QoS'}
        description={
          isEnglish
            ? 'Configure ordered QoS policy rules with zone, address, application, service, DSCP/ToS and class options. Changes are written to the candidate configuration.'
            : '按顺序配置 QoS 策略规则的区域、地址、应用、服务、DSCP/ToS 与类别选项；修改写入候选配置，提交后生效。'
        }
        actions={
          <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate} disabled={offline}>
            {isEnglish ? 'Add Rule' : '添加规则'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：QoS 策略编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load QoS policies: ' : 'QoS 策略读取失败：'}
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
            placeholder={isEnglish ? 'Search QoS policies...' : '搜索 QoS 策略...'}
          />
          <div className="toolbar-meta qos-toolbar-meta">
            <Badge tone="blue">
              {isEnglish ? `${rows.length} rules` : `${rows.length} 条规则`}
            </Badge>
            <Button
              variant="ghost"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button variant="ghost" icon={<RefreshCw size={15} />} onClick={reload} disabled={loading}>
              {isEnglish ? 'Reload' : '刷新'}
            </Button>
          </div>
        </div>

        {loading && entries.length === 0 ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Gauge size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching QoS policies'
                  : '没有匹配的 QoS 策略'
                : isEnglish
                  ? 'No QoS policies yet'
                  : '还没有 QoS 策略'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a rule to classify matching traffic into a QoS class.'
                  : '创建规则，将匹配的流量划分到指定 QoS 类别。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Rule' : '添加规则'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table qos-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Tags' : '标记'}</th>
                  <th>{isEnglish ? 'Source' : '源'}</th>
                  <th>{isEnglish ? 'Destination' : '目的'}</th>
                  <th>{isEnglish ? 'Application' : '应用程序'}</th>
                  <th>{isEnglish ? 'Service' : '服务'}</th>
                  <th>DSCP/ToS</th>
                  <th>{isEnglish ? 'Class' : '类别'}</th>
                  <th>{isEnglish ? 'Schedule' : '时间计划'}</th>
                  <th>{isEnglish ? 'Status' : '状态'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const position = entries.findIndex((item) => item.key === row.key)
                  const first = position <= 0
                  const last = position < 0 || position >= entries.length - 1
                  return (
                    <tr key={row.key} className={row.disabled ? 'row-disabled' : ''}>
                      <td>{row.index}</td>
                      <td>
                        <button
                          type="button"
                          className="qos-name-link"
                          title={row.name}
                          disabled={offline}
                          onClick={() => openEdit(row)}
                        >
                          {row.name}
                        </button>
                        {row.description ? (
                          <div className="qos-cell-note" title={row.description}>
                            {row.description}
                          </div>
                        ) : null}
                      </td>
                      <td>{row.tags.join(', ') || '—'}</td>
                      <td>
                        <div>
                          {isEnglish ? 'Zone' : '区域'}: {row.from.join(', ')}
                        </div>
                        <div className="qos-cell-note">
                          {isEnglish ? 'Address' : '地址'}: {row.source.join(', ')}
                        </div>
                        <div className="qos-cell-note">
                          {isEnglish ? 'User' : '用户'}: {row.sourceUser.join(', ')}
                        </div>
                        <div className="qos-cell-note">
                          {isEnglish ? 'Device' : '设备'}: {row.sourceHip.join(', ')}
                        </div>
                      </td>
                      <td>
                        <div>
                          {isEnglish ? 'Zone' : '区域'}: {row.to.join(', ')}
                        </div>
                        <div className="qos-cell-note">
                          {isEnglish ? 'Address' : '地址'}: {row.destination.join(', ')}
                        </div>
                        <div className="qos-cell-note">
                          {isEnglish ? 'Device' : '设备'}: {row.destinationHip.join(', ')}
                        </div>
                      </td>
                      <td>{row.application.join(', ')}</td>
                      <td>{row.service.join(', ')}</td>
                      <td>
                        {row.dscpMode === 'codepoints' ? row.codepoints.join(', ') : 'any'}
                      </td>
                      <td>{row.qosClass}</td>
                      <td>{row.schedule || '—'}</td>
                      <td>
                        <Badge tone={row.disabled ? 'neutral' : 'green'}>
                          {row.disabled
                            ? isEnglish
                              ? 'Disabled'
                              : '已停用'
                            : isEnglish
                              ? 'Enabled'
                              : '已启用'}
                        </Badge>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row)}
                            disabled={offline}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                            onClick={() => openClone(row)}
                            disabled={offline}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={
                              row.disabled
                                ? isEnglish
                                  ? `Enable ${row.name}`
                                  : `启用 ${row.name}`
                                : isEnglish
                                  ? `Disable ${row.name}`
                                  : `停用 ${row.name}`
                            }
                            onClick={() => void toggleRule(row)}
                            disabled={offline}
                          >
                            {row.disabled ? <CircleCheck size={15} /> : <CircleSlash size={15} />}
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Move ${row.name} to top` : `将 ${row.name} 移到顶部`}
                            onClick={() => void moveRule(row, 'top')}
                            disabled={offline || first}
                          >
                            <ChevronsUp size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Move ${row.name} up` : `上移 ${row.name}`}
                            onClick={() => void moveRule(row, 'up')}
                            disabled={offline || first}
                          >
                            <ArrowUp size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Move ${row.name} down` : `下移 ${row.name}`}
                            onClick={() => void moveRule(row, 'down')}
                            disabled={offline || last}
                          >
                            <ArrowDown size={15} />
                          </IconButton>
                          <IconButton
                            label={
                              isEnglish ? `Move ${row.name} to bottom` : `将 ${row.name} 移到底部`
                            }
                            onClick={() => void moveRule(row, 'bottom')}
                            disabled={offline || last}
                          >
                            <ChevronsDown size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void deleteRule(row)}
                            disabled={offline}
                          >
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
                ? 'New QoS Policy Rule'
                : '新建 QoS 策略规则'
              : isEnglish
                ? 'Edit QoS Policy Rule'
                : '编辑 QoS 策略规则'
            : ''
        }
        eyebrow={isEnglish ? 'Policies > QoS' : '策略 > QoS'}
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
            <div className="qos-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                loading={saving}
                disabled={saving || offline || !editor.name.trim()}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save Rule' : '保存规则'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="qos-editor">
            <div
              className="qos-tabs"
              role="tablist"
              aria-label={isEnglish ? 'QoS policy rule tabs' : 'QoS 策略规则页签'}
            >
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`qos-tab ${tab === item.key ? 'is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="form-stack qos-form">
              {tab === 'general' ? (
                <>
                  <Field
                    label={isEnglish ? 'Name' : '名称'}
                    hint={
                      isEnglish
                        ? 'Unique name; cannot be renamed after creation.'
                        : '名称唯一，创建后不可修改。'
                    }
                    required
                  >
                    <TextInput
                      value={editor.name}
                      disabled={!editor.isNew || saving}
                      maxLength={63}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(event) => updateEditor({ name: event.target.value })}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Description' : '描述'}>
                    <Textarea
                      value={editor.description}
                      rows={2}
                      maxLength={1024}
                      spellCheck={false}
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
                      exclusiveAny={false}
                      placeholder={isEnglish ? 'Select or type tags...' : '选择或输入标记...'}
                      disabled={saving}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Group Rules By Tag' : '按标记对规则分组'}>
                    <SelectInput
                      value={editor.groupTag}
                      disabled={saving}
                      onChange={(event) => updateEditor({ groupTag: event.target.value })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {tagOptions.map((tag) => (
                        <option key={tag} value={tag}>
                          {tag}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'Audit Comment' : '审核备注'}>
                    <Textarea
                      value={editor.auditComment}
                      rows={2}
                      maxLength={256}
                      spellCheck={false}
                      disabled={saving}
                      onChange={(event) => updateEditor({ auditComment: event.target.value })}
                    />
                  </Field>
                  <div>
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => setArchiveOpen(true)}
                    >
                      {isEnglish ? 'Audit Comment Archive' : '审核备注存档'}
                    </button>
                  </div>
                </>
              ) : null}

              {tab === 'source' ? (
                <>
                  <Field label={isEnglish ? 'Source Zone' : '源区域'}>
                    <MultiSelect
                      value={editor.from}
                      onChange={(from) => updateEditor({ from })}
                      options={options.zone}
                      allowCustom
                      placeholder={isEnglish ? 'Zones or any' : '区域或 any'}
                      disabled={saving}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Source Address' : '源地址'}>
                    <MultiSelect
                      value={editor.source}
                      onChange={(source) => updateEditor({ source })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Addresses, groups or any' : '地址、地址组或 any'}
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
                      placeholder={isEnglish ? 'Users, groups or any' : '用户、用户组或 any'}
                      disabled={saving}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Source Device' : '源设备'}>
                    <MultiSelect
                      value={editor.sourceHip}
                      onChange={(sourceHip) => updateEditor({ sourceHip })}
                      options={['any']}
                      allowCustom
                      placeholder={isEnglish ? 'Devices or any' : '设备或 any'}
                      disabled={saving}
                    />
                  </Field>
                </>
              ) : null}

              {tab === 'destination' ? (
                <>
                  <Field label={isEnglish ? 'Destination Zone' : '目的区域'}>
                    <MultiSelect
                      value={editor.to}
                      onChange={(to) => updateEditor({ to })}
                      options={options.zone}
                      allowCustom
                      placeholder={isEnglish ? 'Zones or any' : '区域或 any'}
                      disabled={saving}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Destination Address' : '目的地址'}>
                    <MultiSelect
                      value={editor.destination}
                      onChange={(destination) => updateEditor({ destination })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Addresses, groups or any' : '地址、地址组或 any'}
                      disabled={saving}
                    />
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Negate Destination Address' : '目的地址取反'}
                    checked={editor.negateDestination}
                    disabled={saving}
                    onChange={(event) =>
                      updateEditor({ negateDestination: event.target.checked })
                    }
                  />
                  <Field label={isEnglish ? 'Destination Device' : '目的设备'}>
                    <MultiSelect
                      value={editor.destinationHip}
                      onChange={(destinationHip) => updateEditor({ destinationHip })}
                      options={['any']}
                      allowCustom
                      placeholder={isEnglish ? 'Devices or any' : '设备或 any'}
                      disabled={saving}
                    />
                  </Field>
                </>
              ) : null}

              {tab === 'application' ? (
                <>
                  <Field
                    label={isEnglish ? 'Applications' : '应用程序'}
                    hint={
                      isEnglish
                        ? 'Only custom applications from this device are suggested; predefined applications can still be typed.'
                        : '下拉仅建议设备上的自定义应用程序；预定义应用可直接输入。'
                    }
                  >
                    <MultiSelect
                      value={editor.application}
                      onChange={(application) => updateEditor({ application })}
                      options={options.application}
                      allowCustom
                      placeholder={isEnglish ? 'Applications or any' : '应用程序或 any'}
                      disabled={saving}
                    />
                  </Field>
                </>
              ) : null}

              {tab === 'service' ? (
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
                  <Field label={isEnglish ? 'URL Category' : 'URL 类别'}>
                    <MultiSelect
                      value={editor.category}
                      onChange={(category) => updateEditor({ category })}
                      options={['any']}
                      allowCustom
                      placeholder={isEnglish ? 'URL categories or any' : 'URL 类别或 any'}
                      disabled={saving}
                    />
                  </Field>
                </>
              ) : null}

              {tab === 'dscp' ? (
                <>
                  <Field label="DSCP/ToS">
                    <SelectInput
                      value={editor.dscpMode}
                      disabled={saving}
                      onChange={(event) => {
                        const dscpMode: DscpMode =
                          event.target.value === 'codepoints' ? 'codepoints' : 'any'
                        updateEditor({
                          dscpMode,
                          codepoints: dscpMode === 'codepoints' ? editor.codepoints : []
                        })
                      }}
                    >
                      <option value="any">Any</option>
                      <option value="codepoints">{isEnglish ? 'Codepoints' : '代码点'}</option>
                    </SelectInput>
                  </Field>
                  {editor.dscpMode === 'codepoints' ? (
                    <Field
                      label={isEnglish ? 'Codepoints' : '代码点'}
                      hint={
                        isEnglish
                          ? 'Supported codepoints: ef, af11–af43, cs0–cs7.'
                          : '支持的代码点：ef、af11–af43、cs0–cs7。'
                      }
                    >
                      <MultiSelect
                        value={editor.codepoints}
                        onChange={(codepoints) => updateEditor({ codepoints })}
                        options={SIMPLE_CODEPOINTS}
                        allowCustom
                        exclusiveAny={false}
                        placeholder={isEnglish ? 'Select or type codepoints...' : '选择或输入代码点...'}
                        disabled={saving}
                      />
                    </Field>
                  ) : null}
                </>
              ) : null}

              {tab === 'other' ? (
                <>
                  <Field label={isEnglish ? 'Class' : '类别'}>
                    <SelectInput
                      value={editor.qosClass}
                      disabled={saving}
                      onChange={(event) => updateEditor({ qosClass: event.target.value })}
                    >
                      {QOS_CLASSES.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'Schedule' : '时间计划'}>
                    <SelectInput
                      value={editor.schedule}
                      disabled={saving}
                      onChange={(event) => updateEditor({ schedule: event.target.value })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {scheduleOptions.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Disable this rule' : '停用此策略'}
                    checked={editor.disabled}
                    disabled={saving}
                    onChange={(event) => updateEditor({ disabled: event.target.checked })}
                  />
                </>
              ) : null}
            </div>
            <div className="qos-note">
              {isEnglish
                ? 'Fields and defaults follow PAN-OS 11.x behavior. QoS rules are evaluated in rule order.'
                : '字段与默认值按 PAN-OS 11.x 行为配置；QoS 规则按顺序匹配。'}
            </div>
          </div>
        ) : null}
      </Drawer>

      <Modal
        open={archiveOpen && editor !== null}
        title={
          isEnglish
            ? `Audit Comment Archive for ${editor?.name.trim() || 'New Rule'}`
            : `${editor?.name.trim() || '新规则'}的审核备注存档`
        }
        width={620}
        onClose={() => setArchiveOpen(false)}
        footer={
          <Button onClick={() => setArchiveOpen(false)}>{isEnglish ? 'Close' : '关闭'}</Button>
        }
      >
        <div className="form-stack">
          <Notice tone="info">
            {isEnglish
              ? 'The audit comment archive is built from the device audit log. Historical archive entries are not loaded by this client; use the original Web UI to view the complete archive.'
              : '审核备注存档来自设备审核日志；当前客户端暂未加载历史归档，请在原版 Web UI 中查看完整存档。'}
          </Notice>
          <Field label={isEnglish ? 'Current Audit Comment' : '当前审核备注'}>
            <div>{editor?.auditComment.trim() || '—'}</div>
          </Field>
        </div>
      </Modal>
    </div>
  )
}
