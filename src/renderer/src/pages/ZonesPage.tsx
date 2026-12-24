import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  ChevronRight,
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
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './ZonesPage.css'

const DEVICE_NAME = 'localhost.localdomain'

export type ZoneType = 'layer3' | 'layer2' | 'virtual-wire' | 'tap' | 'tunnel' | 'external'
type InterfaceKind = 'ethernet' | 'aggregate-ethernet' | 'vlan' | 'loopback' | 'tunnel' | 'sdwan'

export interface ZoneTypeDef {
  id: ZoneType
  label: string
  labelEn: string
  hint: string
  hintEn: string
  tone: 'green' | 'blue' | 'violet' | 'amber'
}

export const ZONE_TYPES: ZoneTypeDef[] = [
  {
    id: 'layer3',
    label: 'Layer3 安全域',
    labelEn: 'Layer3 Zone',
    hint: '包含 Layer3 路由接口、VLAN、回环或隧道接口',
    hintEn: 'Contains Layer3 routed, VLAN, loopback or tunnel interfaces',
    tone: 'green'
  },
  {
    id: 'layer2',
    label: 'Layer2 安全域',
    labelEn: 'Layer2 Zone',
    hint: '包含工作在二层模式下的接口',
    hintEn: 'Contains interfaces in Layer2 mode',
    tone: 'blue'
  },
  {
    id: 'virtual-wire',
    label: 'Virtual Wire 安全域',
    labelEn: 'Virtual Wire Zone',
    hint: '包含透明串接的虚拟线接口',
    hintEn: 'Contains transparent Virtual Wire interfaces',
    tone: 'violet'
  },
  {
    id: 'tap',
    label: 'Tap 安全域',
    labelEn: 'Tap Zone',
    hint: '包含镜像监控接口',
    hintEn: 'Contains mirror/monitoring interfaces',
    tone: 'amber'
  },
  {
    id: 'tunnel',
    label: '隧道安全域',
    labelEn: 'Tunnel Zone',
    hint: '用于隧道检测内容的安全域，不包含接口成员',
    hintEn: 'Security zone for tunnel inspection content; no interface members',
    tone: 'violet'
  },
  {
    id: 'external',
    label: '外部安全域',
    labelEn: 'External Zone',
    hint: '用于共享网关场景的外部安全域，当前页面保留已有虚拟系统成员',
    hintEn: 'External zone for shared-gateway deployments; existing virtual system members are preserved',
    tone: 'amber'
  }
]

export const ZONE_TYPE_BY_ID: Record<ZoneType, ZoneTypeDef> = Object.fromEntries(
  ZONE_TYPES.map((type) => [type.id, type])
) as Record<ZoneType, ZoneTypeDef>

const IFACE_KINDS: Array<{ id: InterfaceKind; title: string; titleEn: string; units: boolean }> = [
  { id: 'ethernet', title: '以太网接口', titleEn: 'Ethernet', units: false },
  { id: 'aggregate-ethernet', title: '聚合以太网', titleEn: 'Aggregate Ethernet', units: false },
  { id: 'vlan', title: 'VLAN 接口', titleEn: 'VLAN', units: true },
  { id: 'loopback', title: '回环接口', titleEn: 'Loopback', units: true },
  { id: 'tunnel', title: '隧道接口', titleEn: 'Tunnel', units: true },
  { id: 'sdwan', title: 'SD-WAN 接口', titleEn: 'SD-WAN', units: true }
]
const IFACE_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'interface' }
]
const IFACE_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`

export interface InterfaceOption {
  name: string
  kind: InterfaceKind
  kindTitle: string
  kindTitleEn: string
  mode: string
  modeLabel: string
  modeLabelEn: string
  eligibleFor: ZoneType[]
}

export interface ZoneEditor {
  isNew: boolean
  originalName: string
  name: string
  type: ZoneType
  members: string[]
  userId: boolean
  deviceId: boolean
  zoneProtectionProfile: string
  packetBufferProtection: boolean
  headerInspection: boolean
  logSetting: string
  preNatUserId: boolean
  preNatDeviceId: boolean
  preNatSourceLookup: boolean
  preNatOriginalIdDownstream: boolean
  userAclInclude: string[]
  userAclExclude: string[]
  deviceAclInclude: string[]
  deviceAclExclude: string[]
  entry: XmlElement | null
  allMembers: string[]
}

const MODE_LABELS: Record<string, string> = {
  layer3: 'Layer3',
  layer2: 'Layer2',
  'virtual-wire': 'Virtual Wire',
  tap: 'Tap',
  ha: 'HA',
  'decrypt-mirror': 'Decrypt Mirror',
  aggregate: '聚合成员',
  units: '逻辑接口',
  '': '未识别'
}
const MODE_LABELS_EN: Record<string, string> = {
  layer3: 'Layer3',
  layer2: 'Layer2',
  'virtual-wire': 'Virtual Wire',
  tap: 'Tap',
  ha: 'HA',
  'decrypt-mirror': 'Decrypt Mirror',
  aggregate: 'Aggregate Member',
  units: 'Logical Interface',
  '': 'Unknown'
}

export function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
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

export function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readBool(parent: XmlElement | null | undefined, tag: string, fallback = false): boolean {
  const node = childOf(parent, tag)
  if (!node) return fallback
  return node.text?.trim() === 'yes'
}

function readMemberList(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

export interface ZoneExtras {
  zoneProtectionProfile: string
  packetBufferProtection: boolean
  headerInspection: boolean
  logSetting: string
  preNatUserId: boolean
  preNatDeviceId: boolean
  preNatSourceLookup: boolean
  preNatOriginalIdDownstream: boolean
  userAclInclude: string[]
  userAclExclude: string[]
  deviceAclInclude: string[]
  deviceAclExclude: string[]
}

function readZoneExtras(entry: XmlElement | null): ZoneExtras {
  const network = entry ? childOf(entry, 'network') : null
  const prenat = childOf(network, 'prenat-identification')
  return {
    zoneProtectionProfile: readText(network, 'zone-protection-profile'),
    packetBufferProtection: readBool(network, 'enable-packet-buffer-protection', true),
    headerInspection: readBool(network, 'net-inspection'),
    logSetting: readText(network, 'log-setting'),
    preNatUserId: readBool(prenat, 'enable-prenat-user-identification'),
    preNatDeviceId: readBool(prenat, 'enable-prenat-device-identification'),
    preNatSourceLookup: readBool(prenat, 'enable-prenat-source-policy-lookup'),
    preNatOriginalIdDownstream: readBool(prenat, 'enable-prenat-source-ip-downstream'),
    userAclInclude: readMemberList(childOf(entry, 'user-acl'), 'include-list'),
    userAclExclude: readMemberList(childOf(entry, 'user-acl'), 'exclude-list'),
    deviceAclInclude: readMemberList(childOf(entry, 'device-acl'), 'include-list'),
    deviceAclExclude: readMemberList(childOf(entry, 'device-acl'), 'exclude-list')
  }
}

function setMemberList(parent: XmlElement, tag: string, values: string[]): void {
  removeChildren(parent, tag)
  const list = values.map((value) => value.trim()).filter(Boolean)
  if (list.length === 0) return
  const node = emptyElement(tag)
  for (const value of list) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}

function applyAcl(entry: XmlElement, tag: 'user-acl' | 'device-acl', include: string[], exclude: string[]): void {
  removeChildren(entry, tag)
  if (include.length === 0 && exclude.length === 0) return
  const node = emptyElement(tag)
  setMemberList(node, 'include-list', include)
  setMemberList(node, 'exclude-list', exclude)
  entry.children.push(node)
}

function setExplicitBool(parent: XmlElement, tag: string, value: boolean): void {
  removeChildren(parent, tag)
  const node = emptyElement(tag)
  node.text = value ? 'yes' : 'no'
  parent.children.push(node)
}

function readMode(entry: XmlElement, kind: InterfaceKind): string {
  if (kind === 'vlan' || kind === 'loopback' || kind === 'tunnel' || kind === 'sdwan') return 'units'
  for (const mode of ['layer3', 'layer2', 'virtual-wire', 'tap', 'ha', 'decrypt-mirror']) {
    if (childOf(entry, mode)) return mode
  }
  if (childOf(entry, 'aggregate-group')) return 'aggregate'
  return ''
}

export function interfaceEntries(tree: XmlElement): InterfaceOption[] {
  const out: InterfaceOption[] = []
  for (const kind of IFACE_KINDS) {
    const kindNode = childOf(tree, kind.id)
    if (!kindNode) continue
    const parent = kind.units ? childOf(kindNode, 'units') : kindNode
    for (const entry of parent?.children ?? []) {
      if (entry.tag !== 'entry') continue
      const name = entry.attributes.name?.trim()
      if (!name) continue
      const mode = readMode(entry, kind.id)
      let eligibleFor: ZoneType[] = []
      if (kind.id === 'vlan' || kind.id === 'loopback' || kind.id === 'tunnel' || kind.id === 'sdwan') {
        eligibleFor = ['layer3']
      } else if (mode === 'layer3') eligibleFor = ['layer3']
      else if (mode === 'layer2') eligibleFor = ['layer2']
      else if (mode === 'virtual-wire') eligibleFor = ['virtual-wire']
      else if (mode === 'tap') eligibleFor = ['tap']
      out.push({
        name,
        kind: kind.id,
        kindTitle: kind.title,
        kindTitleEn: kind.titleEn,
        mode,
        modeLabel: MODE_LABELS[mode] ?? mode,
        modeLabelEn: MODE_LABELS_EN[mode] ?? mode,
        eligibleFor
      })
    }
  }
  return out.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
}

export function readZoneType(entry: XmlElement | null): ZoneType {
  const branch = entry?.children.find(
    (child) =>
      child.tag === 'network' &&
      child.children.some((node) => ['layer3', 'layer2', 'virtual-wire', 'tap'].includes(node.tag))
  )
  const network = branch ?? (entry ? childOf(entry, 'network') : null)
  for (const type of ZONE_TYPES) {
    if (network && childOf(network, type.id)) return type.id
  }
  return 'layer3'
}

export function readMembers(entry: XmlElement | null, type: ZoneType): string[] {
  const network = entry ? childOf(entry, 'network') : null
  const branch = network ? childOf(network, type) : null
  if (!branch) return []
  return branch.children
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

export function applyZoneEditor(editor: ZoneEditor): XmlElement {
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.name.trim() })
  entry.attributes.name = editor.name.trim()
  let network = childOf(entry, 'network')
  if (!network) {
    network = emptyElement('network')
    entry.children.push(network)
  }
  for (const type of ZONE_TYPES) removeChildren(network, type.id)
  const branch = emptyElement(editor.type)
  if (editor.type !== 'tunnel') {
    for (const member of editor.members) {
      const node = emptyElement('member')
      node.text = member
      branch.children.push(node)
    }
  }
  network.children.push(branch)
  if (editor.userId) setText(entry, 'enable-user-identification', 'yes')
  else removeChildren(entry, 'enable-user-identification')
  if (editor.deviceId) setText(entry, 'enable-device-identification', 'yes')
  else removeChildren(entry, 'enable-device-identification')
  setText(network, 'zone-protection-profile', editor.zoneProtectionProfile.trim())
  setExplicitBool(network, 'enable-packet-buffer-protection', editor.packetBufferProtection)
  setExplicitBool(network, 'net-inspection', editor.headerInspection)
  setText(network, 'log-setting', editor.logSetting.trim())
  removeChildren(network, 'prenat-identification')
  if (editor.preNatUserId || editor.preNatDeviceId || editor.preNatSourceLookup || editor.preNatOriginalIdDownstream) {
    const prenat = emptyElement('prenat-identification')
    setExplicitBool(prenat, 'enable-prenat-user-identification', editor.preNatUserId)
    setExplicitBool(prenat, 'enable-prenat-device-identification', editor.preNatDeviceId)
    setExplicitBool(prenat, 'enable-prenat-source-policy-lookup', editor.preNatSourceLookup)
    setExplicitBool(prenat, 'enable-prenat-source-ip-downstream', editor.preNatOriginalIdDownstream)
    network.children.push(prenat)
  }
  applyAcl(entry, 'user-acl', editor.userAclInclude, editor.userAclExclude)
  applyAcl(entry, 'device-acl', editor.deviceAclInclude, editor.deviceAclExclude)
  return entry
}

export function ZonesPage(): JSX.Element {
  const { session, offline, language, navigate, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const zoneSteps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'zone' }
    ],
    [vsys]
  )
  const zoneBaseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/zone`
  const [zones, setZones] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<InterfaceOption[]>([])
  const [zoneProtectionProfiles, setZoneProtectionProfiles] = useState<string[]>([])
  const [logSettings, setLogSettings] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<ZoneEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [dirty, setDirty] = useState(false)

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [zoneResult, interfaceResult, profileResult, logResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: zoneBaseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: IFACE_BASE_XPATH })).catch(emptyIfMissing),
          unwrap(
            window.pa.executeRawApi({
              action: 'get',
              xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/zone-protection-profile`
            })
          ).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/log-settings/profiles' })).catch(
            emptyIfMissing
          )
        ])
        if (cancelled) return
        const parsedZones = parseConfigResponse(zoneResult.raw, zoneSteps)
        const parsedInterfaces = parseConfigResponse(interfaceResult.raw, IFACE_STEPS)
        const namesFrom = (raw: string, steps: PathStep[]): string[] =>
          (parseConfigResponse(raw, steps)?.children ?? [])
            .filter(
              (child): child is XmlElement =>
                child.tag === 'entry' && typeof child.attributes.name === 'string' && child.attributes.name !== ''
            )
            .map((child) => child.attributes.name ?? '')
        setZones(
          (parsedZones?.children ?? []).filter(
            (child): child is XmlElement =>
              child.tag === 'entry' && typeof child.attributes.name === 'string' && child.attributes.name !== ''
          )
        )
        setInterfaces(interfaceEntries(parsedInterfaces ?? emptyElement('interface')))
        setZoneProtectionProfiles(
          namesFrom(profileResult.raw, [
            { key: 'devices' },
            { key: 'entry', name: DEVICE_NAME },
            { key: 'network' },
            { key: 'profiles' },
            { key: 'zone-protection-profile' }
          ]).sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        )
        setLogSettings(
          namesFrom(logResult.raw, [
            { key: 'shared' },
            { key: 'log-settings' },
            { key: 'profiles' }
          ]).sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        )
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setZones([])
        setInterfaces([])
        setZoneProtectionProfiles([])
        setLogSettings([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey, zoneBaseXPath, zoneSteps])

  const filteredZones = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...zones].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const name = entry.attributes.name ?? ''
      const type = readZoneType(entry)
      return [name, ZONE_TYPE_BY_ID[type].label, ...readMembers(entry, type)]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    })
  }, [query, zones])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      type: 'layer3',
      members: [],
      userId: false,
      deviceId: false,
      zoneProtectionProfile: '',
      packetBufferProtection: true,
      headerInspection: false,
      logSetting: '',
      preNatUserId: false,
      preNatDeviceId: false,
      preNatSourceLookup: false,
      preNatOriginalIdDownstream: false,
      userAclInclude: [],
      userAclExclude: [],
      deviceAclInclude: [],
      deviceAclExclude: [],
      entry: null,
      allMembers: []
    })
    setFormError('')
    setDirty(false)
  }

  const openEdit = (entry: XmlElement): void => {
    const type = readZoneType(entry)
    const members = readMembers(entry, type)
    setEditor({
      isNew: false,
      originalName: entry.attributes.name ?? '',
      name: entry.attributes.name ?? '',
      type,
      members,
      userId: readText(entry, 'enable-user-identification') === 'yes',
      deviceId: readText(entry, 'enable-device-identification') === 'yes',
      ...readZoneExtras(entry),
      entry: cloneElement(entry),
      allMembers: []
    })
    setFormError('')
    setDirty(false)
  }

  const copyZone = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      zones.map((item) => item.attributes.name ?? '').filter(Boolean),
      31
    )
    const type = readZoneType(entry)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      type,
      members: readMembers(entry, type),
      userId: readText(entry, 'enable-user-identification') === 'yes',
      deviceId: readText(entry, 'enable-device-identification') === 'yes',
      ...readZoneExtras(entry),
      entry: cloneElement(entry),
      allMembers: []
    })
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<ZoneEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const eligibleInterfaces = useMemo(() => {
    if (!editor) return []
    const eligible = interfaces.filter((item) => item.eligibleFor.includes(editor.type))
    const known = new Set(eligible.map((item) => item.name))
    const extras = editor.members
      .filter((name) => !known.has(name))
      .map((name) => {
        const found = interfaces.find((item) => item.name === name)
        return {
          name,
          kind: 'ethernet' as InterfaceKind,
          kindTitle: found?.kindTitle ?? (isEnglish ? 'Current Interface' : '当前接口'),
          kindTitleEn: found?.kindTitleEn ?? 'Current Interface',
          mode: found?.mode ?? 'units',
          modeLabel: found?.modeLabel ?? (isEnglish ? 'Current member' : '当前成员'),
          modeLabelEn: found?.modeLabelEn ?? 'Current member',
          eligibleFor: [editor.type]
        }
      })
    return [...eligible, ...extras]
  }, [editor, interfaces, isEnglish])

  const toggleMember = (name: string, checked: boolean): void => {
    if (!editor) return
    const next = new Set(editor.members)
    if (checked) next.add(name)
    else next.delete(name)
    updateEditor({ members: [...next] })
  }

  const changeType = (type: ZoneType): void => {
    if (!editor) return
    const eligible = new Set(interfaces.filter((item) => item.eligibleFor.includes(type)).map((item) => item.name))
    const nextMembers = editor.members.filter((name) => eligible.has(name))
    updateEditor({ type, members: nextMembers })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this security zone will be lost on close.' : '当前安全域的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a zone name.' : '请输入安全域名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Zone name must be 1-31 characters using letters, numbers, ".", "_" or "-".' : '安全域名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && zones.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A zone with this name already exists.' : '已存在同名安全域。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyZoneEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: zoneBaseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${zoneBaseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Zone “${name}” created (not yet committed).` : `已创建安全域“${name}”（尚未提交）。`
          : isEnglish ? `Zone “${name}” saved (not yet committed).` : `已保存安全域“${name}”（尚未提交）。`,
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

  const removeZone = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete security zone' : '删除安全域',
      message: isEnglish ? `Delete zone “${name}”?` : `确定删除安全域“${name}”吗？`,
      details: isEnglish
        ? ['The deletion is written to the candidate configuration and takes effect after commit.', 'Policies or other objects that reference this zone may become invalid.']
        : ['删除会立即写入防火墙候选配置，提交后生效。', '引用该安全域的策略或其他对象可能因此失效。'],
      confirmLabel: isEnglish ? 'Delete Zone' : '删除安全域',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${zoneBaseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `Zone “${name}” deleted (not yet committed).` : `已删除安全域“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const typeLabel = (type: ZoneType): string => (isEnglish ? ZONE_TYPE_BY_ID[type].labelEn : ZONE_TYPE_BY_ID[type].label)
  const typeHint = (type: ZoneType): string => (isEnglish ? ZONE_TYPE_BY_ID[type].hintEn : ZONE_TYPE_BY_ID[type].hint)

  return (
    <div className="page zones-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > Zones' : '网络 > 安全域'}
        title={isEnglish ? 'Security Zones' : '安全域'}
        description={isEnglish ? 'Group interfaces into security zones for policy and routing.' : '将接口按网络类型加入安全域，供安全策略、NAT 与路由规则引用。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：安全域编辑已禁用。'}</Notice> : null}

      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load security zones: ' : '安全域读取失败：'}
          {error}
          <button type="button" className="text-link zone-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel zone-panel">
        <div className="panel-toolbar zone-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search zones, types or interface members...' : '搜索安全域名称、类型或接口成员...'}
          />
          <div className="toolbar-meta zone-toolbar-meta">
            <span>{isEnglish ? `${filteredZones.length} zones` : `共 ${filteredZones.length} 个安全域`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Zone' : '添加安全域'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredZones.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck size={26} />}
            title={query ? (isEnglish ? 'No matching security zones' : '没有匹配的安全域') : (isEnglish ? 'No security zones yet' : '还没有安全域')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish ? 'Create a security zone and select its member interfaces by zone type.' : '创建安全域时选择类型，再勾选对应的接口成员即可，无需输入接口名称或 XML。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Zone' : '添加安全域'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table zone-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Zone' : '安全域名称'}</th>
                  <th>{isEnglish ? 'Type' : '类型'}</th>
                  <th>{isEnglish ? 'Interface Members' : '接口成员'}</th>
                  <th>{isEnglish ? 'Identification' : '用户识别'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredZones.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const type = readZoneType(entry)
                  const members = readMembers(entry, type)
                  const userId = readText(entry, 'enable-user-identification') === 'yes'
                  const deviceId = readText(entry, 'enable-device-identification') === 'yes'
                  return (
                    <tr key={name}>
                      <td>
                        <div className="zone-name-cell">
                          <span className="zone-name-icon"><ShieldCheck size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        <Badge tone={ZONE_TYPE_BY_ID[type].tone}>{typeLabel(type)}</Badge>
                      </td>
                      <td>
                        {members.length > 0 ? (
                          <div className="zone-member-chips">
                            {members.slice(0, 5).map((member) => <code key={member}>{member}</code>)}
                            {members.length > 5 ? <span>+{members.length - 5}</span> : null}
                          </div>
                        ) : (
                          <span className="muted">{isEnglish ? 'No interfaces' : '未添加接口'}</span>
                        )}
                      </td>
                      <td>
                        <div className="zone-ident-badges">
                          {userId ? <Badge tone="blue">{isEnglish ? 'User ID' : '用户识别'}</Badge> : null}
                          {deviceId ? <Badge tone="green">{isEnglish ? 'Device ID' : '设备识别'}</Badge> : null}
                          {!userId && !deviceId ? <span className="muted">—</span> : null}
                        </div>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyZone(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeZone(entry)} disabled={offline || loading}>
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
              ? isEnglish ? 'Add Security Zone' : '添加安全域'
              : isEnglish ? `Edit “${editor.name}”` : `编辑安全域“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={680}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="zone-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Zone' : '保存安全域'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="zone-editor">
            <section className="zone-editor-section">
              <div className="zone-editor-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Zone Name' : '安全域名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters. Typical names: trust, untrust, dmz.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符；常见命名如 trust、untrust、dmz。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example trust' : '例如 trust'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Zone Type' : '安全域类型'} hint={isEnglish ? 'Only interfaces compatible with the selected type can be added as members.' : '仅可选择与所选类型匹配的接口作为成员。'}>
                <div className="zone-type-grid" role="radiogroup" aria-label={isEnglish ? 'Zone type' : '安全域类型'}>
                  {ZONE_TYPES.filter((type) => type.id !== 'external' || editor.type === 'external').map((type) => (
                    <button
                      key={type.id}
                      type="button"
                      role="radio"
                      aria-checked={editor.type === type.id}
                      className={`zone-type-option ${editor.type === type.id ? 'is-selected' : ''}`}
                      onClick={() => changeType(type.id)}
                    >
                      <span className="zone-type-radio" aria-hidden="true" />
                      <span>
                        <strong>{typeLabel(type.id)}</strong>
                        <small>{typeHint(type.id)}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </Field>
            </section>

            <section className="zone-editor-section">
              <div className="zone-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Interface Members' : '接口成员'}</h3>
                  <p>
                    {isEnglish
                      ? `Select interfaces for this ${typeLabel(editor.type)}. Selected ${editor.members.length}.`
                      : `勾选要加入此「${typeLabel(editor.type)}」的接口；已选 ${editor.members.length} 个。`}
                  </p>
                </div>
                {interfaces.length === 0 ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setEditor(null)
                      setDirty(false)
                      navigate('webui:network/interfaces')
                    }}
                  >
                    {isEnglish ? 'Go to Interfaces' : '前往接口页'}
                  </Button>
                ) : null}
              </div>
              {editor.type === 'tunnel' || editor.type === 'external' ? (
                <div className="zone-empty-members">
                  {editor.type === 'tunnel'
                    ? isEnglish
                      ? 'Tunnel security zones do not contain interface members.'
                      : '隧道安全域不包含接口成员。'
                    : editor.members.length > 0
                      ? isEnglish
                        ? `External zone members are virtual systems; preserved members: ${editor.members.join(', ')}.`
                        : `外部安全域的成员为虚拟系统；保留已有成员：${editor.members.join(', ')}。`
                      : isEnglish
                        ? 'External zone members are virtual systems; this page preserves existing members and does not offer interface selection.'
                        : '外部安全域的成员为虚拟系统；本页保留已有成员，不提供接口选择。'}
                </div>
              ) : eligibleInterfaces.length === 0 ? (
                <div className="zone-empty-members">
                  {interfaces.length === 0
                    ? isEnglish
                      ? 'No interfaces are configured on this device. Create a Layer3 interface first, then return here to add it to a zone.'
                      : '当前设备尚未配置任何接口。请先在「网络 > 接口」创建匹配类型（如 Layer3）的接口，再回到这里加入安全域。'
                    : isEnglish
                      ? `No configured interface matches the ${typeLabel(editor.type)} type. Create a matching interface first or choose another zone type.`
                      : `当前没有匹配「${typeLabel(editor.type)}」类型的接口。请先创建对应模式的接口，或更换安全域类型。`}
                </div>
              ) : (
                <div className="zone-member-grid">
                  {eligibleInterfaces.map((item) => (
                    <Checkbox
                      key={item.name}
                      checked={editor.members.includes(item.name)}
                      onChange={(event) => toggleMember(item.name, event.target.checked)}
                      label={`${item.name} · ${isEnglish ? item.modeLabelEn : item.modeLabel}`}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="zone-editor-section">
              <div className="zone-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Identification' : '用户与设备识别'}</h3>
                  <p>{isEnglish ? 'Enable user or device identification for this zone when required by policy.' : '安全策略需要按用户或设备识别时启用；不确定时保持关闭。'}</p>
                </div>
              </div>
              <div className="zone-toggle-row">
                <Checkbox
                  checked={editor.userId}
                  onChange={(event) => updateEditor({ userId: event.target.checked })}
                  label={isEnglish ? 'Enable User Identification' : '启用用户识别'}
                />
                <Checkbox
                  checked={editor.deviceId}
                  onChange={(event) => updateEditor({ deviceId: event.target.checked })}
                  label={isEnglish ? 'Enable Device Identification' : '启用设备识别'}
                />
              </div>
            </section>

            <section className="zone-editor-section">
              <div className="zone-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Zone Protection' : '区域保护'}</h3>
                  <p>{isEnglish ? 'Assign a Zone Protection profile, packet buffer protection, L3/L4 header inspection and log forwarding.' : '配置区域保护配置文件、数据包缓冲保护、L3/L4 头部检查与日志转发。'}</p>
                </div>
              </div>
              <div className="form-grid-2">
                <Field label={isEnglish ? 'Zone Protection Profile' : '区域保护配置'} hint={isEnglish ? 'Optional zone protection profile name.' : '可选，区域保护配置文件名称。'}>
                  <TextInput
                    value={editor.zoneProtectionProfile}
                    list="zone-protection-profile-options"
                    onChange={(event) => updateEditor({ zoneProtectionProfile: event.target.value })}
                    spellCheck={false}
                    disabled={saving}
                  />
                  <datalist id="zone-protection-profile-options">
                    {zoneProtectionProfiles.map((name) => <option key={name} value={name} />)}
                  </datalist>
                </Field>
                <Field label={isEnglish ? 'Log Setting' : '日志设置'} hint={isEnglish ? 'Optional log forwarding profile for scan logs.' : '可选，用于转发扫描日志的日志设置名称。'}>
                  <TextInput
                    value={editor.logSetting}
                    list="zone-log-setting-options"
                    onChange={(event) => updateEditor({ logSetting: event.target.value })}
                    spellCheck={false}
                    disabled={saving}
                  />
                  <datalist id="zone-log-setting-options">
                    {logSettings.map((name) => <option key={name} value={name} />)}
                  </datalist>
                </Field>
              </div>
              <div className="zone-toggle-row">
                <Checkbox
                  checked={editor.packetBufferProtection}
                  onChange={(event) => updateEditor({ packetBufferProtection: event.target.checked })}
                  label={isEnglish ? 'Enable Packet Buffer Protection' : '启用数据包缓冲保护'}
                />
                <Checkbox
                  checked={editor.headerInspection}
                  onChange={(event) => updateEditor({ headerInspection: event.target.checked })}
                  label={isEnglish ? 'Enable L3 & L4 Header Inspection' : '启用 L3 与 L4 头部检查'}
                />
              </div>
            </section>

            <section className="zone-editor-section">
              <div className="zone-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Pre-NAT Identification' : 'Pre-NAT 识别'}</h3>
                  <p>{isEnglish ? 'Apply policies based on identification and source established on upstream Security Processing Nodes.' : '基于上游安全处理节点建立的识别与源信息应用策略。'}</p>
                </div>
              </div>
              <div className="zone-toggle-row">
                <Checkbox checked={editor.preNatUserId} onChange={(event) => updateEditor({ preNatUserId: event.target.checked })} label="User-ID" />
                <Checkbox checked={editor.preNatDeviceId} onChange={(event) => updateEditor({ preNatDeviceId: event.target.checked })} label="Device-ID" />
                <Checkbox checked={editor.preNatSourceLookup} onChange={(event) => updateEditor({ preNatSourceLookup: event.target.checked })} label={isEnglish ? 'Source Lookup' : '源查找'} />
                <Checkbox checked={editor.preNatOriginalIdDownstream} onChange={(event) => updateEditor({ preNatOriginalIdDownstream: event.target.checked })} label={isEnglish ? 'Enable Original ID Downstream' : '启用原始 ID 下游'} />
              </div>
            </section>

            <section className="zone-editor-section">
              <div className="zone-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Identification ACLs' : '识别 ACL'}</h3>
                  <p>{isEnglish ? 'Addresses, address groups or subnets used to identify users and devices; press Enter to add an entry.' : '用于识别用户和设备的地址、地址组或子网；输入后按 Enter 添加。'}</p>
                </div>
              </div>
              <div className="form-grid-2">
                <Field label={isEnglish ? 'User Include List' : '用户包含列表'}>
                  <MultiSelect
                    value={editor.userAclInclude}
                    onChange={(userAclInclude) => updateEditor({ userAclInclude })}
                    options={[]}
                    allowCustom
                    exclusiveAny={false}
                    placeholder={isEnglish ? 'Type address or subnet then Enter...' : '输入地址或子网后回车...'}
                    disabled={saving}
                  />
                </Field>
                <Field label={isEnglish ? 'User Exclude List' : '用户排除列表'}>
                  <MultiSelect
                    value={editor.userAclExclude}
                    onChange={(userAclExclude) => updateEditor({ userAclExclude })}
                    options={[]}
                    allowCustom
                    exclusiveAny={false}
                    placeholder={isEnglish ? 'Type address or subnet then Enter...' : '输入地址或子网后回车...'}
                    disabled={saving}
                  />
                </Field>
                <Field label={isEnglish ? 'Device Include List' : '设备包含列表'}>
                  <MultiSelect
                    value={editor.deviceAclInclude}
                    onChange={(deviceAclInclude) => updateEditor({ deviceAclInclude })}
                    options={[]}
                    allowCustom
                    exclusiveAny={false}
                    placeholder={isEnglish ? 'Type address or subnet then Enter...' : '输入地址或子网后回车...'}
                    disabled={saving}
                  />
                </Field>
                <Field label={isEnglish ? 'Device Exclude List' : '设备排除列表'}>
                  <MultiSelect
                    value={editor.deviceAclExclude}
                    onChange={(deviceAclExclude) => updateEditor({ deviceAclExclude })}
                    options={[]}
                    allowCustom
                    exclusiveAny={false}
                    placeholder={isEnglish ? 'Type address or subnet then Enter...' : '输入地址或子网后回车...'}
                    disabled={saving}
                  />
                </Field>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="zone-editor-note">
              {isEnglish ? 'Other advanced zone settings that are not shown remain unchanged when editing an existing zone.' : '编辑已有安全域时，本页未展示的其他高级字段会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
