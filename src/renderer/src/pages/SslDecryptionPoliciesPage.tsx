import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleSlash,
  Copy,
  FileDown,
  LockOpen,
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
import './SslDecryptionPoliciesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const DEC_TYPES = ['ssl-forward-proxy', 'ssh-proxy', 'ssl-inbound-inspection'] as const

type DecType = (typeof DEC_TYPES)[number]
type DecAction = 'no-decrypt' | 'decrypt'
type TabKey = 'general' | 'source' | 'destination' | 'service' | 'options'
type MoveDirection = 'up' | 'down'
type OptionKey = 'zone' | 'address' | 'service' | 'tag' | 'logSetting' | 'decryptionProfile'
type Options = Record<OptionKey, string[]>

interface DecRow {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  auditComment: string
  from: string[]
  source: string[]
  sourceUser: string[]
  sourceHip: string[]
  to: string[]
  destination: string[]
  destinationHip: string[]
  service: string[]
  category: string[]
  action: DecAction
  type: DecType
  profile: string
  logSetting: string
  logSuccess: boolean
  logFail: boolean
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}

interface DecEditor extends Omit<DecRow, 'entry'> {
  isNew: boolean
  originalName: string
  entry: XmlElement | null
}

const EMPTY_OPTIONS: Options = {
  zone: ['any'],
  address: ['any'],
  service: ['any'],
  tag: [],
  logSetting: [],
  decryptionProfile: []
}

const EMPTY_EDITOR: DecEditor = {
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
  source: ['any'],
  sourceUser: ['any'],
  sourceHip: ['any'],
  to: ['any'],
  destination: ['any'],
  destinationHip: ['any'],
  service: ['any'],
  category: ['any'],
  action: 'no-decrypt',
  type: 'ssl-forward-proxy',
  profile: '',
  logSetting: '',
  logSuccess: false,
  logFail: true,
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

function readType(entry: XmlElement): DecType {
  const type = childOf(entry, 'type')
  if (type?.children.some((child) => child.tag === 'ssh-proxy')) return 'ssh-proxy'
  if (type?.children.some((child) => child.tag === 'ssl-inbound-inspection')) {
    return 'ssl-inbound-inspection'
  }
  return 'ssl-forward-proxy'
}

function typeLabel(type: DecType): string {
  if (type === 'ssh-proxy') return 'SSH Proxy'
  if (type === 'ssl-inbound-inspection') return 'SSL Inbound Inspection'
  return 'SSL Forward Proxy'
}

function readRule(entry: XmlElement, index: number): DecRow {
  const action = readText(entry, 'action', 'no-decrypt') === 'decrypt' ? 'decrypt' : 'no-decrypt'
  return {
    entry,
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    auditComment: entry.attributes['audit-comment'] ?? '',
    from: readMembers(entry, 'from', ['any']),
    source: readMembers(entry, 'source', ['any']),
    sourceUser: readMembers(entry, 'source-user', ['any']),
    sourceHip: readMembers(entry, 'source-hip', ['any']),
    to: readMembers(entry, 'to', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    destinationHip: readMembers(entry, 'destination-hip', ['any']),
    service: readMembers(entry, 'service', ['any']),
    category: readMembers(entry, 'category', ['any']),
    action,
    type: readType(entry),
    profile: readText(entry, 'profile'),
    logSetting: readText(entry, 'log-setting'),
    logSuccess: readText(entry, 'log-success') === 'yes',
    logFail: readText(entry, 'log-fail', 'yes') === 'yes',
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}

function toEditor(row: DecRow): DecEditor {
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

function applyRule(editor: DecEditor): XmlElement {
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
  setMembers(entry, 'service', editor.service.length > 0 ? editor.service : ['any'])
  setMembers(entry, 'category', editor.category.length > 0 ? editor.category : ['any'])
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  if (editor.auditComment.trim()) entry.attributes['audit-comment'] = editor.auditComment.trim()
  else delete entry.attributes['audit-comment']
  setLeaf(entry, 'action', editor.action)
  setBool(entry, 'log-success', editor.logSuccess)
  setBool(entry, 'log-fail', editor.logFail)
  setLeaf(entry, 'log-setting', editor.logSetting.trim())
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  entry.children = entry.children.filter(
    (child) => !['type', 'profile'].includes(child.tag)
  )
  if (editor.action === 'decrypt') {
    setLeaf(entry, 'profile', editor.profile.trim())
    const type = emptyElement('type')
    if (editor.type === 'ssh-proxy') type.children.push(emptyElement('ssh-proxy'))
    else if (editor.type === 'ssl-inbound-inspection') {
      type.children.push(emptyElement('ssl-inbound-inspection'))
    } else type.children.push(emptyElement('ssl-forward-proxy'))
    entry.children.push(type)
  }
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

function quoteXpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

export function SslDecryptionPoliciesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/decryption/rules`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'rulebase' },
      { key: 'decryption' },
      { key: 'rules' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<DecRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<DecEditor | null>(null)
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
            key: 'decryptionProfile',
            path: `${base}/profiles/decryption`,
            steps: [
              { key: 'devices' },
              { key: 'entry', name: DEVICE_NAME },
              { key: 'vsys' },
              { key: 'entry', name: vsysName },
              { key: 'profiles' },
              { key: 'decryption' }
            ]
          },
          {
            key: 'logSetting',
            path: '/config/shared/log-settings/profiles',
            steps: [
              { key: 'shared' },
              { key: 'log-settings' },
              { key: 'profiles' }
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
            .map((entry, index) => readRule(entry, index + 1))
        )
        const nextOptions: Options = {
          zone: ['any'],
          address: ['any'],
          service: ['any'],
          tag: [],
          logSetting: [],
          decryptionProfile: []
        }
        optionSpecs.forEach((spec, optionIndex) => {
          const tree = parseConfigResponse(optionResults[optionIndex].raw, spec.steps)
          const names = entryNames(tree)
          if (spec.key === 'decryptionProfile') nextOptions.decryptionProfile = names
          else if (spec.key === 'logSetting') nextOptions.logSetting = names
          else if (spec.key === 'tag') nextOptions.tag = names
          else if (spec.key === 'address') {
            nextOptions.address = [...new Set([...nextOptions.address, ...names])]
          } else if (spec.key === 'service') {
            nextOptions.service = [...new Set([...nextOptions.service, ...names])]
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
        row.tags.join(' '),
        row.from.join(' '),
        row.source.join(' '),
        row.sourceUser.join(' '),
        row.sourceHip.join(' '),
        row.to.join(' '),
        row.destination.join(' '),
        row.destinationHip.join(' '),
        row.category.join(' '),
        row.service.join(' '),
        row.action,
        typeLabel(row.type),
        row.profile,
        row.logSetting
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    if (offline) return
    setEditor({ ...EMPTY_EDITOR, tags: [] })
    setTab('general')
    setFormError('')
    setDirty(false)
    setArchiveOpen(false)
  }

  const openEdit = (row: DecRow): void => {
    if (offline) return
    setEditor(toEditor(row))
    setTab('general')
    setFormError('')
    setDirty(false)
    setArchiveOpen(false)
  }

  const openClone = (row: DecRow): void => {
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

  const updateEditor = (patch: Partial<DecEditor>): void => {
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
          ? 'Changes to this decryption policy will be lost on close.'
          : '当前解密策略的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a decryption policy name.' : '请输入解密策略名称。')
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
        isEnglish
          ? 'A decryption policy with this name already exists.'
          : '已存在同名解密策略。'
      )
      return
    }
    if (editor.groupTag.trim().length > 127) {
      setFormError(
        isEnglish
          ? 'Group tag must be 127 characters or fewer.'
          : '组标签最多 127 个字符。'
      )
      return
    }
    if (editor.auditComment.length > 256) {
      setFormError(
        isEnglish
          ? 'Audit comment must be 256 characters or fewer.'
          : '审核备注最多 256 个字符。'
      )
      return
    }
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
    if (editor.action === 'decrypt' && editor.type === 'ssl-inbound-inspection') {
      setFormError(
        isEnglish
          ? 'SSL Inbound Inspection requires certificate selection, which is not implemented on this page.'
          : 'SSL Inbound Inspection 需要选择证书，本页尚未实现。'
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
                xpath: `${rulesBase}/entry[@name='${quoteXpathName(editor.originalName)}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Decryption policy “${name}” created (not yet committed).`
            : `已创建解密策略“${name}”（尚未提交）。`
          : isEnglish
            ? `Decryption policy “${name}” saved (not yet committed).`
            : `已保存解密策略“${name}”（尚未提交）。`,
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

  const toggleRule = async (row: DecRow): Promise<void> => {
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
            ? `Decryption policy “${row.name}” disabled (not yet committed).`
            : `已停用解密策略“${row.name}”（尚未提交）。`
          : isEnglish
            ? `Decryption policy “${row.name}” enabled (not yet committed).`
            : `已启用解密策略“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const moveRule = async (row: DecRow, direction: MoveDirection): Promise<void> => {
    if (offline) return
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    const target = entries[direction === 'up' ? currentIndex - 1 : currentIndex + 1]
    if (currentIndex < 0 || !target) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'move',
          xpath: `${rulesBase}/entry[@name='${quoteXpathName(row.name)}']`,
          where: direction === 'up' ? 'before' : 'after',
          dst: target.name
        })
      )
      notify(
        isEnglish
          ? `Moved decryption policy “${row.name}” ${direction}.`
          : `已将解密策略“${row.name}”${direction === 'up' ? '上移' : '下移'}。`,
        'success'
      )
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }

  const deleteRule = async (row: DecRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Decryption Policy' : '删除解密策略',
      message: isEnglish
        ? `Delete decryption policy “${row.name}”?`
        : `确定删除解密策略“${row.name}”吗？`,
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
          ? `Decryption policy “${row.name}” deleted (not yet committed).`
          : `已删除解密策略“${row.name}”（尚未提交）。`,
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
      'URL Category',
      'Service',
      'Action',
      'Type',
      'Decryption Profile',
      'Log Settings',
      'Log Successful SSL Handshake',
      'Log Unsuccessful SSL Handshake'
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
        row.category.join('; '),
        row.service.join('; '),
        row.action,
        typeLabel(row.type),
        row.profile,
        row.logSetting,
        row.logSuccess ? 'yes' : 'no',
        row.logFail ? 'yes' : 'no'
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
    anchor.download = 'decryption-policies.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'source', label: isEnglish ? 'Source' : '源' },
    { key: 'destination', label: isEnglish ? 'Destination' : '目的' },
    { key: 'service', label: isEnglish ? 'Service/URL Category' : '服务/URL 类别' },
    { key: 'options', label: isEnglish ? 'Options' : '选项' }
  ]

  const groupTagOptions = editor
    ? [...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])]
    : options.tag
  const profileOptions = editor
    ? [...new Set([...(editor.profile ? [editor.profile] : []), ...options.decryptionProfile])]
    : options.decryptionProfile
  const logSettingOptions = editor
    ? [...new Set([...(editor.logSetting ? [editor.logSetting] : []), ...options.logSetting])].sort(
        (left, right) => left.localeCompare(right, undefined, { numeric: true })
      )
    : options.logSetting

  return (
    <div className="page ssl-dec-page">
      <PageHeader
        eyebrow={isEnglish ? 'Policies' : '策略'}
        title={isEnglish ? 'SSL Decryption' : 'SSL 解密'}
        description={
          isEnglish
            ? 'Configure ordered SSL decryption policy rules with zones, addresses, services, decryption actions, profiles and log settings. Changes are written to the candidate configuration.'
            : '按顺序配置 SSL 解密策略的区域、地址、服务、解密操作、配置文件与日志设置；修改写入候选配置，提交后生效。'
        }
        actions={
          <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate} disabled={offline}>
            {isEnglish ? 'Add Rule' : '添加规则'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：解密策略编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load decryption policies: ' : '解密策略读取失败：'}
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
            placeholder={isEnglish ? 'Search decryption policies...' : '搜索解密策略...'}
          />
          <div className="toolbar-meta ssl-dec-toolbar-meta">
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
            icon={<LockOpen size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching decryption policies'
                  : '没有匹配的解密策略'
                : isEnglish
                  ? 'No decryption policies yet'
                  : '还没有解密策略'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a rule to decrypt, inspect or bypass matching SSL/SSH traffic.'
                  : '创建规则，对匹配的 SSL/SSH 流量执行解密、检测或绕过操作。'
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
            <table className="data-table ssl-dec-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Tags' : '标记'}</th>
                  <th>{isEnglish ? 'Source' : '源'}</th>
                  <th>{isEnglish ? 'Destination' : '目的'}</th>
                  <th>{isEnglish ? 'URL Category' : 'URL 类别'}</th>
                  <th>{isEnglish ? 'Service' : '服务'}</th>
                  <th>{isEnglish ? 'Action' : '操作'}</th>
                  <th>{isEnglish ? 'Type' : '类型'}</th>
                  <th>{isEnglish ? 'Decryption Profile' : '解密配置文件'}</th>
                  <th>{isEnglish ? 'Log Settings' : '日志设置'}</th>
                  <th>{isEnglish ? 'Log Success' : '记录成功'}</th>
                  <th>{isEnglish ? 'Log Fail' : '记录失败'}</th>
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
                          className="ssl-dec-name-link"
                          title={row.name}
                          disabled={offline}
                          onClick={() => openEdit(row)}
                        >
                          {row.name}
                        </button>
                        {row.description ? (
                          <div className="ssl-dec-cell-note" title={row.description}>
                            {row.description}
                          </div>
                        ) : null}
                      </td>
                      <td>{row.tags.join(', ') || '—'}</td>
                      <td>
                        <div>
                          {isEnglish ? 'Zone' : '区域'}: {row.from.join(', ')}
                        </div>
                        <div className="ssl-dec-cell-note">
                          {isEnglish ? 'Address' : '地址'}: {row.source.join(', ')}
                        </div>
                        <div className="ssl-dec-cell-note">
                          {isEnglish ? 'User' : '用户'}: {row.sourceUser.join(', ')}
                        </div>
                        <div className="ssl-dec-cell-note">
                          {isEnglish ? 'Device' : '设备'}: {row.sourceHip.join(', ')}
                        </div>
                      </td>
                      <td>
                        <div>
                          {isEnglish ? 'Zone' : '区域'}: {row.to.join(', ')}
                        </div>
                        <div className="ssl-dec-cell-note">
                          {isEnglish ? 'Address' : '地址'}: {row.destination.join(', ')}
                        </div>
                        <div className="ssl-dec-cell-note">
                          {isEnglish ? 'Device' : '设备'}: {row.destinationHip.join(', ')}
                        </div>
                      </td>
                      <td>{row.category.join(', ')}</td>
                      <td>{row.service.join(', ')}</td>
                      <td>
                        <Badge tone={row.action === 'decrypt' ? 'green' : 'neutral'}>
                          {row.action}
                        </Badge>
                      </td>
                      <td>{row.action === 'decrypt' ? typeLabel(row.type) : '—'}</td>
                      <td>{row.action === 'decrypt' ? row.profile || '—' : '—'}</td>
                      <td>{row.logSetting || '—'}</td>
                      <td>{row.logSuccess ? 'yes' : 'no'}</td>
                      <td>{row.logFail ? 'yes' : 'no'}</td>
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
                ? 'New Decryption Policy Rule'
                : '新建解密策略规则'
              : isEnglish
                ? 'Edit Decryption Policy Rule'
                : '编辑解密策略规则'
            : ''
        }
        eyebrow={isEnglish ? 'Policies > SSL Decryption' : '策略 > SSL 解密'}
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
            <div className="ssl-dec-editor-footer">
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
          <div className="ssl-dec-editor">
            <div
              className="ssl-dec-tabs"
              role="tablist"
              aria-label={isEnglish ? 'Decryption policy rule tabs' : '解密策略规则页签'}
            >
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`ssl-dec-tab ${tab === item.key ? 'is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="form-stack ssl-dec-form">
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
                  <Field label={isEnglish ? 'Description' : '说明'}>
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
                      {groupTagOptions.map((tag) => (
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

              {tab === 'options' ? (
                <>
                  <Field label={isEnglish ? 'Action' : '操作'}>
                    <SelectInput
                      value={editor.action}
                      disabled={saving}
                      onChange={(event) =>
                        updateEditor({
                          action: event.target.value === 'decrypt' ? 'decrypt' : 'no-decrypt'
                        })
                      }
                    >
                      <option value="no-decrypt">{isEnglish ? 'No Decrypt' : '不解密'}</option>
                      <option value="decrypt">{isEnglish ? 'Decrypt' : '解密'}</option>
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'Type' : '类型'}>
                    <SelectInput
                      value={editor.type}
                      disabled={saving || editor.action !== 'decrypt'}
                      onChange={(event) => updateEditor({ type: event.target.value as DecType })}
                    >
                      {DEC_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {typeLabel(type)}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  {editor.action === 'decrypt' && editor.type === 'ssl-inbound-inspection' ? (
                    <Notice tone="warning">
                      {isEnglish
                        ? 'SSL Inbound Inspection certificate selection is required by PAN-OS but is not implemented on this page; saving this type is blocked.'
                        : 'PAN-OS 要求为 SSL Inbound Inspection 选择证书，本页未实现证书选择，保存该类型会被阻止。'}
                    </Notice>
                  ) : null}
                  <Field label={isEnglish ? 'Decryption Profile' : '解密配置文件'}>
                    <SelectInput
                      value={editor.profile}
                      disabled={saving || editor.action !== 'decrypt'}
                      onChange={(event) => updateEditor({ profile: event.target.value })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {profileOptions.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <div className="form-section-title">
                    {isEnglish ? 'Log Settings' : '日志设置'}
                  </div>
                  <Checkbox
                    label={
                      isEnglish
                        ? 'Log Successful SSL Handshake'
                        : '记录成功的 SSL 握手'
                    }
                    checked={editor.logSuccess}
                    disabled={saving}
                    onChange={(event) => updateEditor({ logSuccess: event.target.checked })}
                  />
                  <Checkbox
                    label={
                      isEnglish
                        ? 'Log Unsuccessful SSL Handshake'
                        : '记录失败的 SSL 握手'
                    }
                    checked={editor.logFail}
                    disabled={saving}
                    onChange={(event) => updateEditor({ logFail: event.target.checked })}
                  />
                  <Field label={isEnglish ? 'Log Forwarding' : '日志转发'}>
                    <SelectInput
                      value={editor.logSetting}
                      disabled={saving}
                      onChange={(event) => updateEditor({ logSetting: event.target.value })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {logSettingOptions.map((name) => (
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
            <div className="ssl-dec-note">
              {isEnglish
                ? 'Fields and defaults follow PAN-OS 11.x behavior. Decryption rules are evaluated in rule order.'
                : '字段与默认值按 PAN-OS 11.x 行为配置；解密规则按顺序匹配。'}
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
