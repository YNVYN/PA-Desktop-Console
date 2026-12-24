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
import './PbfPoliciesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const PBF_ACTIONS = ['forward', 'discard', 'no-pbf'] as const
type PbfAction = (typeof PBF_ACTIONS)[number]
type SourceType = 'zone' | 'interface'
type NextHopType = 'ip' | 'fqdn'
type TabKey = 'general' | 'source' | 'dest' | 'forwarding' | 'ha'

interface PbfRow {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  sourceType: SourceType
  from: string[]
  source: string[]
  sourceUser: string[]
  destination: string[]
  application: string[]
  service: string[]
  action: PbfAction
  egressInterface: string
  nextHopType: NextHopType
  nextHop: string
  monitorProfile: string
  disableIfUnreachable: boolean
  monitorIp: string
  enforceSymmetric: boolean
  symmetricNextHops: string[]
  schedule: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  activeActive: string
}

interface PbfEditor extends Omit<PbfRow, 'entry'> {
  isNew: boolean
  originalName: string
  entry: XmlElement | null
}

interface PbfOptions {
  zone: string[]
  interface: string[]
  address: string[]
  ipAddress: string[]
  fqdn: string[]
  service: string[]
  application: string[]
  tag: string[]
  schedule: string[]
  monitor: string[]
  sourceUser: string[]
}

const EMPTY_OPTIONS: PbfOptions = {
  zone: ['any'],
  interface: ['any'],
  address: ['any'],
  ipAddress: [],
  fqdn: [],
  service: ['any'],
  application: ['any'],
  tag: [],
  schedule: [],
  monitor: [],
  sourceUser: ['any', 'pre-logon', 'known-user', 'unknown']
}

const EMPTY_EDITOR: PbfEditor = {
  isNew: true,
  originalName: '',
  entry: null,
  key: '',
  name: '',
  index: 1,
  tags: [],
  description: '',
  groupTag: '',
  sourceType: 'zone',
  from: ['any'],
  source: ['any'],
  sourceUser: ['any'],
  destination: ['any'],
  application: ['any'],
  service: ['any'],
  action: 'forward',
  egressInterface: '',
  nextHopType: 'ip',
  nextHop: '',
  monitorProfile: '',
  disableIfUnreachable: false,
  monitorIp: '',
  enforceSymmetric: false,
  symmetricNextHops: [],
  schedule: '',
  disabled: false,
  negateSource: false,
  negateDestination: false,
  activeActive: 'both'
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

function isIpLike(value: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(value) || value.includes(':')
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

function routingInterfaceNames(tree: XmlElement | null): string[] {
  if (!tree) return []
  const names: string[] = []
  const categories = ['ethernet', 'aggregate-ethernet', 'vlan', 'loopback', 'tunnel', 'sdwan']
  for (const category of categories) {
    const node = childOf(tree, category)
    if (!node) continue
    const entries = [
      ...((childOf(node, 'units')?.children ?? []) as XmlElement[]),
      ...node.children
    ].filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
    for (const entry of entries) {
      const name = entry.attributes.name ?? ''
      if (!name) continue
      const logical = ['vlan', 'loopback', 'tunnel', 'sdwan'].includes(category)
      if (logical || Boolean(childOf(entry, 'layer3'))) names.push(name)
    }
  }
  return uniqSorted(names)
}

function readPbf(entry: XmlElement, index: number): PbfRow {
  const name = entry.attributes.name ?? ''
  const fromNode = childOf(entry, 'from')
  const zoneNode = childOf(fromNode, 'zone')
  const interfaceNode = childOf(fromNode, 'interface')
  const sourceType: SourceType = interfaceNode && !zoneNode ? 'interface' : 'zone'
  const branchNode = sourceType === 'interface' ? interfaceNode : zoneNode
  const from = (branchNode?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
  const actionNode = childOf(entry, 'action')
  const forward = childOf(actionNode, 'forward')
  const discard = childOf(actionNode, 'discard')
  const noPbf = childOf(actionNode, 'no-pbf')
  const action: PbfAction = forward ? 'forward' : discard ? 'discard' : noPbf ? 'no-pbf' : 'forward'
  const nextHopNode = childOf(forward, 'nexthop')
  const fqdn = readText(nextHopNode, 'fqdn')
  const ipNode = childOf(nextHopNode, 'ip-address')
  const ipMember = (ipNode?.children ?? []).find((child) => child.tag === 'member')?.text?.trim() ?? ''
  const ip = ipMember || ipNode?.text?.trim() || ''
  const monitor = childOf(forward, 'monitor')
  const symmetric = childOf(entry, 'enforce-symmetric-return')
  return {
    entry,
    key: name,
    name,
    index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    sourceType,
    from: from.length > 0 ? from : ['any'],
    source: readMembers(entry, 'source', ['any']),
    sourceUser: readMembers(entry, 'source-user', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    application: readMembers(entry, 'application', ['any']),
    service: readMembers(entry, 'service', ['any']),
    action,
    egressInterface: readText(forward, 'egress-interface'),
    nextHopType: fqdn ? 'fqdn' : 'ip',
    nextHop: fqdn || ip,
    monitorProfile: readText(monitor, 'profile'),
    disableIfUnreachable: readText(monitor, 'disable-if-unreachable') === 'yes',
    monitorIp: readText(monitor, 'ip-address'),
    enforceSymmetric: readText(symmetric, 'enabled') === 'yes',
    symmetricNextHops: (childOf(symmetric, 'nexthop-address-list')?.children ?? [])
      .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
      .map((child) => child.attributes.name ?? ''),
    schedule: readText(entry, 'schedule'),
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes',
    activeActive: readText(entry, 'active-active-device-binding', 'both') || 'both'
  }
}

function toEditor(row: PbfRow): PbfEditor {
  return {
    ...row,
    isNew: false,
    originalName: row.name,
    tags: [...row.tags],
    from: [...row.from],
    source: [...row.source],
    sourceUser: [...row.sourceUser],
    destination: [...row.destination],
    application: [...row.application],
    service: [...row.service],
    symmetricNextHops: [...row.symmetricNextHops],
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

function normalizeMembers(values: string[], fallback: string[] = ['any']): string[] {
  if (values.length === 0) return [...fallback]
  return values.includes('any') ? ['any'] : [...values]
}

function applyPbf(editor: PbfEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => child.tag !== 'from')
  const from = emptyElement('from')
  const branch = emptyElement(editor.sourceType)
  const explicitFrom = editor.from.some((value) => value !== 'any')
  if (explicitFrom) {
    for (const value of editor.from) {
      const member = emptyElement('member')
      member.text = value
      branch.children.push(member)
    }
  }
  from.children.push(branch)
  entry.children.push(from)
  setMembers(entry, 'source', normalizeMembers(editor.source))
  setMembers(entry, 'source-user', normalizeMembers(editor.sourceUser))
  setMembers(entry, 'destination', normalizeMembers(editor.destination))
  setMembers(entry, 'application', normalizeMembers(editor.application))
  setMembers(entry, 'service', normalizeMembers(editor.service))
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  setLeaf(entry, 'schedule', editor.schedule)
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  setLeaf(
    entry,
    'active-active-device-binding',
    editor.activeActive && editor.activeActive !== 'both' ? editor.activeActive : ''
  )
  entry.children = entry.children.filter(
    (child) => child.tag !== 'action' && child.tag !== 'enforce-symmetric-return'
  )
  const action = emptyElement('action')
  if (editor.action === 'forward') {
    const forward = emptyElement('forward')
    setLeaf(forward, 'egress-interface', editor.egressInterface)
    if (editor.nextHop.trim()) {
      const nexthop = emptyElement('nexthop')
      if (editor.nextHopType === 'fqdn') {
        const fqdn = emptyElement('fqdn')
        fqdn.text = editor.nextHop.trim()
        nexthop.children.push(fqdn)
      } else {
        const ip = emptyElement('ip-address')
        ip.text = editor.nextHop.trim()
        nexthop.children.push(ip)
      }
      forward.children.push(nexthop)
    }
    if (editor.monitorProfile.trim() || editor.disableIfUnreachable || editor.monitorIp.trim()) {
      const monitor = emptyElement('monitor')
      setLeaf(monitor, 'profile', editor.monitorProfile.trim())
      setBool(monitor, 'disable-if-unreachable', editor.disableIfUnreachable)
      setLeaf(monitor, 'ip-address', editor.monitorIp.trim())
      forward.children.push(monitor)
    }
    action.children.push(forward)
  } else {
    action.children.push(emptyElement(editor.action))
  }
  entry.children.push(action)
  if (editor.enforceSymmetric) {
    const symmetric = emptyElement('enforce-symmetric-return')
    const enabled = emptyElement('enabled')
    enabled.text = 'yes'
    symmetric.children.push(enabled)
    if (editor.symmetricNextHops.length > 0) {
      const list = emptyElement('nexthop-address-list')
      for (const name of editor.symmetricNextHops) {
        list.children.push(emptyElement('entry', { name }))
      }
      symmetric.children.push(list)
    }
    entry.children.push(symmetric)
  }
  return entry
}

function sourceSummary(row: PbfRow): string {
  const values = row.from.join(', ') || 'any'
  return row.sourceType === 'interface' ? `I/F: ${values}` : `Zone: ${values}`
}

function actionTone(action: PbfAction): 'green' | 'amber' | 'neutral' {
  if (action === 'forward') return 'green'
  if (action === 'discard') return 'amber'
  return 'neutral'
}

export function PbfPoliciesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/pbf/rules`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'rulebase' },
      { key: 'pbf' },
      { key: 'rules' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<PbfRow[]>([])
  const [options, setOptions] = useState<PbfOptions>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<PbfEditor | null>(null)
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
        const networkBase = `/config/devices/entry[@name='${DEVICE_NAME}']/network`
        const vsysSteps = (leaf: string): PathStep[] => [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: leaf }
        ]
        const networkSteps = (leaf: string): PathStep[] => [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: leaf }
        ]
        const safeTree = async (xpath: string, pathSteps: PathStep[]): Promise<XmlElement | null> => {
          try {
            const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath }))
            return parseConfigResponse(result.raw, pathSteps)
          } catch {
            return null
          }
        }
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const [
          rulesResult,
          zoneTree,
          interfaceTree,
          addressTree,
          addressGroupTree,
          serviceTree,
          serviceGroupTree,
          applicationTree,
          applicationGroupTree,
          tagTree,
          scheduleTree,
          monitorTree
        ] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
          safeTree(`${base}/zone`, vsysSteps('zone')),
          safeTree(`${networkBase}/interface`, networkSteps('interface')),
          safeTree(`${base}/address`, vsysSteps('address')),
          safeTree(`${base}/address-group`, vsysSteps('address-group')),
          safeTree(`${base}/service`, vsysSteps('service')),
          safeTree(`${base}/service-group`, vsysSteps('service-group')),
          safeTree(`${base}/application`, vsysSteps('application')),
          safeTree(`${base}/application-group`, vsysSteps('application-group')),
          safeTree(`${base}/tag`, vsysSteps('tag')),
          safeTree(`${base}/schedule`, vsysSteps('schedule')),
          safeTree(`${networkBase}/profiles/monitor-profile`, [
            { key: 'devices' },
            { key: 'entry', name: DEVICE_NAME },
            { key: 'network' },
            { key: 'profiles' },
            { key: 'monitor-profile' }
          ])
        ])
        if (cancelled) return
        const node = parseConfigResponse(rulesResult.raw, steps)
        setEntries(
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((entry, index) => readPbf(entry, index + 1))
        )
        const addressEntries = (addressTree?.children ?? []).filter(
          (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
        )
        const zoneEntries = (zoneTree?.children ?? []).filter(
          (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
        )
        const pbfZones = zoneEntries
          .filter((entry) => {
            const network = childOf(entry, 'network')
            if (!network) return true
            return Boolean(childOf(network, 'layer3') || childOf(network, 'external'))
          })
          .map((entry) => entry.attributes.name ?? '')
        setOptions({
          zone: uniqSorted(['any', ...pbfZones]),
          interface: uniqSorted(['any', ...routingInterfaceNames(interfaceTree)]),
          address: uniqSorted([
            'any',
            ...entryNames(addressTree),
            ...entryNames(addressGroupTree)
          ]),
          ipAddress: uniqSorted(
            addressEntries.filter((entry) => !childOf(entry, 'fqdn')).map((entry) => entry.attributes.name ?? '')
          ),
          fqdn: uniqSorted(
            addressEntries.filter((entry) => Boolean(childOf(entry, 'fqdn'))).map((entry) => entry.attributes.name ?? '')
          ),
          service: uniqSorted([
            ...COMMON_SERVICES,
            ...entryNames(serviceTree),
            ...entryNames(serviceGroupTree)
          ]),
          application: uniqSorted([
            ...COMMON_APPLICATIONS,
            ...entryNames(applicationTree),
            ...entryNames(applicationGroupTree)
          ]),
          tag: uniqSorted(entryNames(tagTree)),
          schedule: uniqSorted(entryNames(scheduleTree)),
          monitor: uniqSorted(entryNames(monitorTree)),
          sourceUser: ['any', 'pre-logon', 'known-user', 'unknown']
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
        row.tags.join(' '),
        row.groupTag,
        row.from.join(' '),
        row.source.join(' '),
        row.sourceUser.join(' '),
        row.destination.join(' '),
        row.application.join(' '),
        row.service.join(' '),
        row.action,
        row.egressInterface,
        row.nextHop,
        row.monitorProfile,
        row.schedule
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    if (offline) return
    setEditor({ ...EMPTY_EDITOR, tags: [], from: ['any'], source: ['any'], destination: ['any'], application: ['any'], service: ['any'], symmetricNextHops: [] })
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: PbfRow): void => {
    if (offline) return
    setEditor(toEditor(row))
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const openClone = (row: PbfRow): void => {
    if (offline) return
    const name = uniqueCopyName(row.name, entries.map((item) => item.name), 63)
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
  }

  const updateEditor = (patch: Partial<PbfEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this PBF rule will be lost on close.'
          : '当前策略路由的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a PBF rule name.' : '请输入策略路由名称。')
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
      setFormError(isEnglish ? 'A PBF rule with this name already exists.' : '已存在同名策略路由。')
      return
    }
    if (editor.action === 'forward') {
      if (!editor.egressInterface) {
        setFormError(isEnglish ? 'Forward action requires an egress interface.' : '转发动作必须选择出接口。')
        return
      }
      if (editor.nextHop.trim()) {
        const nextHop = editor.nextHop.trim()
        if (editor.nextHopType === 'fqdn' && !options.fqdn.includes(nextHop)) {
          setFormError(
            isEnglish
              ? `FQDN next hop must reference an FQDN address object: “${nextHop}”.`
              : `下一跳 FQDN 必须引用 FQDN 地址对象：“${nextHop}”。`
          )
          return
        }
        if (editor.nextHopType === 'ip' && !isIpLike(nextHop) && !options.ipAddress.includes(nextHop)) {
          setFormError(
            isEnglish
              ? `IP next hop must be an IP address or an IPv4/IPv6 address object: “${nextHop}”.`
              : `下一跳 IP 必须是 IP 地址或 IPv4/IPv6 地址对象：“${nextHop}”。`
          )
          return
        }
      }
      if (editor.monitorIp.trim() && !isIpLike(editor.monitorIp.trim())) {
        setFormError(isEnglish ? 'Monitor IP must be a valid IP address.' : '监控 IP 必须是有效的 IP 地址。')
        return
      }
      if ((editor.disableIfUnreachable || editor.monitorIp.trim()) && !editor.monitorProfile.trim()) {
        setFormError(
          isEnglish
            ? 'A monitor profile is required when unreachable handling or a monitor IP is configured.'
            : '配置不可达处理或监控 IP 时，必须选择监控配置文件。'
        )
        return
      }
    }
    if (editor.enforceSymmetric) {
      const invalid = editor.symmetricNextHops.find((value) => !isIpLike(value))
      if (invalid) {
        setFormError(
          isEnglish
            ? `Symmetric return next hop must be an IP address: “${invalid}”.`
            : `对称返回下一跳必须是 IP 地址：“${invalid}”。`
        )
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyPbf(editor)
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
            ? `PBF rule “${name}” created (not yet committed).`
            : `已创建策略路由“${name}”（尚未提交）。`
          : isEnglish
            ? `PBF rule “${name}” saved (not yet committed).`
            : `已保存策略路由“${name}”（尚未提交）。`,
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

  const toggleRule = async (row: PbfRow): Promise<void> => {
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
            ? `PBF rule “${row.name}” disabled (not yet committed).`
            : `已停用策略路由“${row.name}”（尚未提交）。`
          : isEnglish
            ? `PBF rule “${row.name}” enabled (not yet committed).`
            : `已启用策略路由“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const moveRule = async (row: PbfRow, direction: 'up' | 'down'): Promise<void> => {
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
            ? `Moved PBF rule “${row.name}” up.`
            : `已将策略路由“${row.name}”上移。`
          : isEnglish
            ? `Moved PBF rule “${row.name}” down.`
            : `已将策略路由“${row.name}”下移。`,
        'success'
      )
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }

  const removeRule = async (row: PbfRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete PBF Rule' : '删除策略路由',
      message: isEnglish ? `Delete PBF rule “${row.name}”?` : `确定删除策略路由“${row.name}”吗？`,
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
        isEnglish ? `PBF rule “${row.name}” deleted (not yet committed).` : `已删除策略路由“${row.name}”（尚未提交）。`,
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
    { key: 'dest', label: isEnglish ? 'Destination/Application/Service' : '目的/应用/服务' },
    { key: 'forwarding', label: isEnglish ? 'Forwarding' : '转发' },
    { key: 'ha', label: 'HA' }
  ]

  const sourceOptions = editor?.sourceType === 'interface' ? options.interface : options.zone
  return (
    <div className="page pbf-page">
      <PageHeader
        eyebrow={isEnglish ? 'Policies' : '策略'}
        title={isEnglish ? 'Policy Based Forwarding' : '基于策略的转发'}
        description={
          isEnglish
            ? 'Configure PBF rules with real zone/interface, address, service, forwarding and HA options. Changes are written to the candidate configuration.'
            : '以专用界面配置策略路由的源/目的、应用服务、转发、监控与 HA 选项；修改写入候选配置，提交后生效。'
        }
        actions={
          <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate} disabled={offline}>
            {isEnglish ? 'Add Rule' : '添加规则'}
          </Button>
        }
      />
      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：策略路由编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load PBF rules: ' : '策略路由读取失败：'}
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
            placeholder={isEnglish ? 'Search PBF rules...' : '搜索策略路由...'}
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
            icon={<ShieldIcon />}
            title={
              query
                ? isEnglish
                  ? 'No matching PBF rules'
                  : '没有匹配的策略路由'
                : isEnglish
                  ? 'No PBF rules yet'
                  : '还没有策略路由规则'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a rule to forward matching traffic through a next hop.'
                  : '创建规则，将匹配的流量转发到指定下一跳。'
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
            <table className="data-table pbf-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Source' : '源'}</th>
                  <th>{isEnglish ? 'Destination' : '目的'}</th>
                  <th>{isEnglish ? 'App / Service' : '应用 / 服务'}</th>
                  <th>{isEnglish ? 'Action' : '动作'}</th>
                  <th>{isEnglish ? 'Forwarding' : '转发'}</th>
                  <th>{isEnglish ? 'Schedule' : '时间计划'}</th>
                  <th>{isEnglish ? 'Status' : '状态'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const prevDisabled = entries.findIndex((item) => item.key === row.key) === 0
                  const nextDisabled = entries.findIndex((item) => item.key === row.key) === entries.length - 1
                  return (
                    <tr key={row.key}>
                      <td>{index + 1}</td>
                      <td>
                        <button type="button" className="text-link pbf-name-link" onClick={() => openEdit(row)}>
                          {row.name}
                        </button>
                        {row.description ? <div className="pbf-cell-note">{row.description}</div> : null}
                      </td>
                      <td>
                        <div>{sourceSummary(row)}</div>
                        {row.source.join(', ') !== 'any' ? <div className="pbf-cell-note">{row.source.join(', ')}</div> : null}
                      </td>
                      <td>{row.destination.join(', ')}</td>
                      <td>
                        <div>{row.application.join(', ')}</div>
                        <div className="pbf-cell-note">{row.service.join(', ')}</div>
                      </td>
                      <td>
                        <Badge tone={actionTone(row.action)}>{row.action}</Badge>
                      </td>
                      <td>
                        {row.action === 'forward' ? (
                          <>
                            <div>{row.egressInterface || '—'}</div>
                            <div className="pbf-cell-note">{row.nextHop || '—'}</div>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{row.schedule || '—'}</td>
                      <td>
                        <Badge tone={row.disabled ? 'neutral' : 'green'}>
                          {row.disabled ? (isEnglish ? 'Disabled' : '已停用') : isEnglish ? 'Enabled' : '已启用'}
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
                            label={row.disabled ? (isEnglish ? `Enable ${row.name}` : `启用 ${row.name}`) : isEnglish ? `Disable ${row.name}` : `停用 ${row.name}`}
                            onClick={() => void toggleRule(row)}
                            disabled={offline}
                          >
                            {row.disabled ? <CircleCheck size={15} /> : <CircleSlash size={15} />}
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Move ${row.name} up` : `上移 ${row.name}`}
                            onClick={() => void moveRule(row, 'up')}
                            disabled={offline || prevDisabled}
                          >
                            <ArrowUp size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Move ${row.name} down` : `下移 ${row.name}`}
                            onClick={() => void moveRule(row, 'down')}
                            disabled={offline || nextDisabled}
                          >
                            <ArrowDown size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void removeRule(row)}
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
                ? 'New PBF Rule'
                : '新建策略路由规则'
              : isEnglish
                ? 'Edit PBF Rule'
                : '编辑策略路由规则'
            : ''
        }
        eyebrow={isEnglish ? 'Policies > Policy Based Forwarding' : '策略 > 基于策略的转发'}
        description={
          editor
            ? isEnglish
              ? 'The candidate configuration is updated; commit separately.'
              : '保存后写入候选配置，需另行提交。'
            : undefined
        }
        width={760}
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
          <div className="pbf-editor">
            <div className="pbf-tabs" role="tablist" aria-label={isEnglish ? 'PBF rule tabs' : '策略路由规则页签'}>
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`pbf-tab ${tab === item.key ? 'is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="form-stack pbf-form">
              {tab === 'general' ? (
                <>
                  <Field label={isEnglish ? 'Name' : '名称'} hint={isEnglish ? 'Unique name; cannot be renamed after creation.' : '名称唯一，创建后不可修改。'} required>
                    <TextInput
                      value={editor.name}
                      disabled={!editor.isNew || saving}
                      maxLength={63}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={isEnglish ? 'e.g. pbf-outbound' : '例如 pbf-outbound'}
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
                  <Field label={isEnglish ? 'Source Type' : '源类型'}>
                    <SelectInput
                      value={editor.sourceType}
                      disabled={saving}
                      onChange={(event) => {
                        const sourceType = event.target.value === 'interface' ? 'interface' : 'zone'
                        updateEditor({ sourceType, from: ['any'] })
                      }}
                    >
                      <option value="zone">{isEnglish ? 'Zone' : '安全域'}</option>
                      <option value="interface">{isEnglish ? 'Interface' : '接口'}</option>
                    </SelectInput>
                  </Field>
                  <Field
                    label={editor.sourceType === 'interface' ? (isEnglish ? 'Source Interface' : '源接口') : isEnglish ? 'Source Zone' : '源安全域'}
                    hint={isEnglish ? 'Choose “any” to leave the source zone/interface empty, which means any source.' : '选择 “any” 时保持源安全域/接口为空，表示任意源。'}
                  >
                    <MultiSelect
                      value={editor.from}
                      onChange={(from) => updateEditor({ from })}
                      options={sourceOptions}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type...' : '选择或输入...'}
                      disabled={saving}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Source Address' : '源地址'}>
                    <MultiSelect
                      value={editor.source}
                      onChange={(source) => updateEditor({ source })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Addresses, groups, EDLs or any' : '地址、地址组、外部动态列表或 any'}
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
                      options={options.sourceUser}
                      allowCustom
                      placeholder={isEnglish ? 'Users, groups or any' : '用户、用户组或 any'}
                      disabled={saving}
                    />
                  </Field>
                </>
              ) : null}

              {tab === 'dest' ? (
                <>
                  <Field label={isEnglish ? 'Destination Address' : '目的地址'}>
                    <MultiSelect
                      value={editor.destination}
                      onChange={(destination) => updateEditor({ destination })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Addresses, groups, EDLs or any' : '地址、地址组、外部动态列表或 any'}
                      disabled={saving}
                    />
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Negate Destination Address' : '目的地址取反'}
                    checked={editor.negateDestination}
                    disabled={saving}
                    onChange={(event) => updateEditor({ negateDestination: event.target.checked })}
                  />
                  <Field
                    label={isEnglish ? 'Application' : '应用程序'}
                    hint={isEnglish ? 'Pick common applications or type a custom application name.' : '可选择常用应用，也可输入自定义应用名称。'}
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
                </>
              ) : null}

              {tab === 'forwarding' ? (
                <>
                  <Field label={isEnglish ? 'Action' : '操作'}>
                    <SelectInput
                      value={editor.action}
                      disabled={saving}
                      onChange={(event) => updateEditor({ action: event.target.value as PbfAction })}
                    >
                      <option value="forward">forward</option>
                      <option value="discard">discard</option>
                      <option value="no-pbf">no-pbf</option>
                    </SelectInput>
                  </Field>
                  {editor.action === 'forward' ? (
                    <>
                      <Field label={isEnglish ? 'Egress Interface' : '出接口'} required>
                        <SelectInput
                          value={editor.egressInterface}
                          disabled={saving}
                          onChange={(event) => updateEditor({ egressInterface: event.target.value })}
                        >
                          <option value="">{isEnglish ? 'Select an egress interface' : '选择出接口'}</option>
                          {options.interface
                            .filter((name) => name !== 'any')
                            .map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                        </SelectInput>
                      </Field>
                      <Field label={isEnglish ? 'Next Hop Type' : '下一跳类型'}>
                        <SelectInput
                          value={editor.nextHopType}
                          disabled={saving}
                          onChange={(event) => {
                            const nextHopType = event.target.value === 'fqdn' ? 'fqdn' : 'ip'
                            updateEditor({ nextHopType, nextHop: '' })
                          }}
                        >
                          <option value="ip">{isEnglish ? 'IP address' : 'IP 地址'}</option>
                          <option value="fqdn">{isEnglish ? 'FQDN address object' : 'FQDN 地址对象'}</option>
                        </SelectInput>
                      </Field>
                      {editor.nextHopType === 'fqdn' ? (
                        <Field
                          label={isEnglish ? 'Next Hop FQDN Object' : '下一跳 FQDN 对象'}
                          hint={isEnglish ? 'Only existing FQDN address objects are valid.' : '只能选择已存在的 FQDN 地址对象。'}
                        >
                          <SelectInput
                            value={editor.nextHop}
                            disabled={saving}
                            onChange={(event) => updateEditor({ nextHop: event.target.value })}
                          >
                            <option value="">{isEnglish ? 'None' : '无'}</option>
                            {uniqSorted([...(editor.nextHop ? [editor.nextHop] : []), ...options.fqdn]).map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </SelectInput>
                        </Field>
                      ) : (
                        <Field
                          label={isEnglish ? 'Next Hop IP / Address' : '下一跳 IP / 地址对象'}
                          hint={
                            isEnglish
                              ? 'Enter a unicast IP address or an existing IPv4/IPv6 address object.'
                              : '填写单播 IP 地址或已存在的 IPv4/IPv6 地址对象。'
                          }
                        >
                          <TextInput
                            value={editor.nextHop}
                            list="pbf-next-hop-ip-options"
                            disabled={saving}
                            placeholder="192.168.1.1"
                            spellCheck={false}
                            onChange={(event) => updateEditor({ nextHop: event.target.value })}
                          />
                          <datalist id="pbf-next-hop-ip-options">
                            {options.ipAddress.map((name) => (
                              <option key={name} value={name} />
                            ))}
                          </datalist>
                        </Field>
                      )}
                      <Field
                        label={isEnglish ? 'Monitor Profile' : '监控配置文件'}
                        hint={isEnglish ? 'Required when unreachable handling or a monitor IP is used.' : '配置不可达处理或监控 IP 时必须选择。'}
                      >
                        <SelectInput
                          value={editor.monitorProfile}
                          disabled={saving}
                          onChange={(event) => updateEditor({ monitorProfile: event.target.value })}
                        >
                          <option value="">{isEnglish ? 'None' : '无'}</option>
                          {uniqSorted([...(editor.monitorProfile ? [editor.monitorProfile] : []), ...options.monitor]).map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </SelectInput>
                      </Field>
                      <Checkbox
                        label={isEnglish ? 'Disable this rule if nexthop/monitor IP is unreachable' : '下一跳或监控 IP 不可达时停用此规则'}
                        checked={editor.disableIfUnreachable}
                        disabled={saving}
                        onChange={(event) => updateEditor({ disableIfUnreachable: event.target.checked })}
                      />
                      <Field label={isEnglish ? 'Monitor IP Address' : '监控 IP 地址'}>
                        <TextInput
                          value={editor.monitorIp}
                          disabled={saving}
                          placeholder="192.168.1.1"
                          spellCheck={false}
                          onChange={(event) => updateEditor({ monitorIp: event.target.value })}
                        />
                      </Field>
                    </>
                  ) : (
                    <Notice tone="info">
                      {isEnglish
                        ? 'Only actions “forward” use egress interface, next hop, monitor and unreachable options.'
                        : '仅 forward 操作使用出接口、下一跳、监控与不可达选项。'}
                    </Notice>
                  )}
                  <Field label={isEnglish ? 'Schedule' : '时间计划'}>
                    <SelectInput
                      value={editor.schedule}
                      disabled={saving}
                      onChange={(event) => updateEditor({ schedule: event.target.value })}
                    >
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {uniqSorted([...(editor.schedule ? [editor.schedule] : []), ...options.schedule]).map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Enforce Symmetric Return' : '强制对称返回'}
                    checked={editor.enforceSymmetric}
                    disabled={saving}
                    onChange={(event) => updateEditor({ enforceSymmetric: event.target.checked })}
                  />
                  {editor.enforceSymmetric ? (
                    <Field
                      label={isEnglish ? 'Symmetric Return Next Hop Addresses' : '对称返回下一跳地址列表'}
                      hint={isEnglish ? 'Each entry must be an IP address. Press Enter to add.' : '每一项必须是 IP 地址，按回车添加。'}
                    >
                      <MultiSelect
                        value={editor.symmetricNextHops}
                        onChange={(symmetricNextHops) => updateEditor({ symmetricNextHops })}
                        options={[]}
                        allowCustom
                        exclusiveAny={false}
                        placeholder={isEnglish ? 'e.g. 198.51.100.1' : '例如 198.51.100.1'}
                        disabled={saving}
                      />
                    </Field>
                  ) : null}
                </>
              ) : null}

              {tab === 'ha' ? (
                <Field
                  label={isEnglish ? 'Active/Active HA Binding' : 'Active/Active HA 绑定'}
                  hint={
                    isEnglish
                      ? 'Only applies when the device is in Active/Active HA. The default is both.'
                      : '仅在设备处于 Active/Active HA 时生效；默认值为 both。'
                  }
                >
                  <SelectInput
                    value={editor.activeActive}
                    disabled={saving}
                    onChange={(event) => updateEditor({ activeActive: event.target.value })}
                  >
                    <option value="both">{isEnglish ? 'both' : 'both（两者）'}</option>
                    <option value="0">0</option>
                    <option value="1">1</option>
                  </SelectInput>
                </Field>
              ) : null}
            </div>
            <div className="interface-editor-note">
              {isEnglish
                ? 'Fields and defaults follow PAN-OS 11.x behavior. Target only applies to Panorama-managed configurations and is not shown here.'
                : '字段与默认值按 PAN-OS 11.x 行为配置；Target 页签仅用于 Panorama 管理的配置，这里不显示。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}

function ShieldIcon(): JSX.Element {
  return <ShieldCheck size={24} />
}
