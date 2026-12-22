import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Router,
  Trash2,
  Upload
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
  Modal,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './VirtualRoutersPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const VR_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'virtual-router' }
]
const IFACE_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'interface' }
]
const VR_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/virtual-router`
const IFACE_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`

type InterfaceKind = 'ethernet' | 'aggregate-ethernet' | 'vlan' | 'loopback' | 'tunnel' | 'sdwan'
type NextHopKind = 'ip' | 'discard' | 'receive'
type RouteTableKind = 'unicast' | 'multicast' | 'both' | 'no-install'

interface InterfaceOption {
  name: string
  kind: InterfaceKind
  kindTitle: string
  kindTitleEn: string
  mode: string
  modeLabel: string
  modeLabelEn: string
}

interface StaticRouteDraft {
  key: string
  name: string
  destination: string
  nextHop: NextHopKind
  nextHopIp: string
  iface: string
  metric: string
  adminDist: string
  routeTable: RouteTableKind
  original?: XmlElement
}

interface VrEditorState {
  isNew: boolean
  originalName: string
  name: string
  members: string[]
  routes: StaticRouteDraft[]
  entry: XmlElement | null
}

const IFACE_KINDS: Array<{ id: InterfaceKind; title: string; titleEn: string; units: boolean }> = [
  { id: 'ethernet', title: '以太网接口', titleEn: 'Ethernet', units: false },
  { id: 'aggregate-ethernet', title: '聚合以太网', titleEn: 'Aggregate Ethernet', units: false },
  { id: 'vlan', title: 'VLAN 接口', titleEn: 'VLAN', units: true },
  { id: 'loopback', title: '回环接口', titleEn: 'Loopback', units: true },
  { id: 'tunnel', title: '隧道接口', titleEn: 'Tunnel', units: true },
  { id: 'sdwan', title: 'SD-WAN 接口', titleEn: 'SD-WAN', units: true }
]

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

const NEXT_HOP_OPTIONS: Array<{ id: NextHopKind; label: string; labelEn: string }> = [
  { id: 'ip', label: 'IP 地址', labelEn: 'IP Address' },
  { id: 'discard', label: '丢弃（Discard）', labelEn: 'Discard' },
  { id: 'receive', label: '接收（Receive）', labelEn: 'Receive' }
]

const ROUTE_TABLE_OPTIONS: Array<{ id: RouteTableKind; label: string; labelEn: string }> = [
  { id: 'unicast', label: '单播路由表', labelEn: 'Unicast' },
  { id: 'multicast', label: '组播路由表', labelEn: 'Multicast' },
  { id: 'both', label: '单播和组播', labelEn: 'Both' },
  { id: 'no-install', label: '不安装到转发表', labelEn: 'No Install' }
]

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function ensureChild(parent: XmlElement, tag: string): XmlElement {
  const existing = childOf(parent, tag)
  if (existing) return existing
  const created = emptyElement(tag)
  parent.children.push(created)
  return created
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

function readInterfaceMode(entry: XmlElement, kind: InterfaceKind): string {
  if (kind === 'vlan' || kind === 'loopback' || kind === 'tunnel' || kind === 'sdwan') return 'units'
  for (const mode of ['layer3', 'layer2', 'virtual-wire', 'tap', 'ha', 'decrypt-mirror']) {
    if (childOf(entry, mode)) return mode
  }
  if (childOf(entry, 'aggregate-group')) return 'aggregate'
  return ''
}

function interfaceEntries(tree: XmlElement): InterfaceOption[] {
  const out: InterfaceOption[] = []
  for (const kind of IFACE_KINDS) {
    const kindNode = childOf(tree, kind.id)
    if (!kindNode) continue
    const parent = kind.units ? childOf(kindNode, 'units') : kindNode
    for (const entry of parent?.children ?? []) {
      if (entry.tag !== 'entry') continue
      const name = entry.attributes.name?.trim()
      if (!name) continue
      const mode = readInterfaceMode(entry, kind.id)
      out.push({
        name,
        kind: kind.id,
        kindTitle: kind.title,
        kindTitleEn: kind.titleEn,
        mode,
        modeLabel: MODE_LABELS[mode] ?? mode,
        modeLabelEn: MODE_LABELS_EN[mode] ?? mode
      })
    }
  }
  return out.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
}

function isRoutingInterface(item: InterfaceOption): boolean {
  if (item.kind === 'vlan' || item.kind === 'loopback' || item.kind === 'tunnel' || item.kind === 'sdwan') {
    return true
  }
  return item.mode === 'layer3'
}

function readMembers(entry: XmlElement | null): string[] {
  const iface = entry ? childOf(entry, 'interface') : null
  return (iface?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readRoutes(entry: XmlElement | null, createKey: () => string): StaticRouteDraft[] {
  const routingTable = entry ? childOf(entry, 'routing-table') : null
  const ip = routingTable ? childOf(routingTable, 'ip') : null
  const staticRoute = ip ? childOf(ip, 'static-route') : null
  return (staticRoute?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((route) => {
      const nextHop = childOf(route, 'nexthop')
      const ipAddress = nextHop ? readText(nextHop, 'ip-address') : ''
      const nextHopKind: NextHopKind = nextHop
        ? childOf(nextHop, 'discard')
          ? 'discard'
          : childOf(nextHop, 'receive')
            ? 'receive'
            : 'ip'
        : 'ip'
      const routeTableNode = childOf(route, 'route-table')
      const routeTableKind: RouteTableKind =
        routeTableNode && childOf(routeTableNode, 'multicast') && childOf(routeTableNode, 'unicast')
          ? 'both'
          : routeTableNode && childOf(routeTableNode, 'multicast')
            ? 'multicast'
            : routeTableNode && childOf(routeTableNode, 'no-install')
              ? 'no-install'
              : 'unicast'
      return {
        key: `route-${createKey()}`,
        name: route.attributes.name ?? '',
        destination: readText(route, 'destination'),
        nextHop: nextHopKind,
        nextHopIp: ipAddress,
        iface: readText(route, 'interface'),
        metric: readText(route, 'metric'),
        adminDist: readText(route, 'admin-dist'),
        routeTable: routeTableKind,
        original: cloneElement(route)
      }
    })
}

function readProtocols(entry: XmlElement | null): string[] {
  const protocol = entry ? childOf(entry, 'protocol') : null
  if (!protocol) return []
  const out: string[] = []
  for (const name of ['rip', 'ospf', 'ospfv3', 'bgp', 'multicast']) {
    const node = childOf(protocol, name)
    if (node && readText(node, 'enable') === 'yes') out.push(name.toUpperCase())
  }
  return out
}

function routeXPath(entryName: string, routeName: string): string {
  return `${VR_BASE_XPATH}/entry[@name='${entryName.replace(/'/g, '&apos;')}']/routing-table/ip/static-route/entry[@name='${routeName.replace(/'/g, '&apos;')}']`
}

function buildRouteElement(route: StaticRouteDraft, name: string): XmlElement {
  const entry = route.original
    ? cloneElement(route.original)
    : emptyElement('entry', { name })
  entry.attributes.name = name
  setText(entry, 'destination', route.destination.trim())
  setText(entry, 'interface', route.iface)
  setText(entry, 'metric', route.metric.trim())
  setText(entry, 'admin-dist', route.adminDist.trim())
  removeChildren(entry, 'nexthop')
  const nexthop = emptyElement('nexthop')
  if (route.nextHop === 'ip') {
    const ip = emptyElement('ip-address')
    ip.text = route.nextHopIp.trim()
    nexthop.children.push(ip)
  } else {
    nexthop.children.push(emptyElement(route.nextHop))
  }
  entry.children.push(nexthop)
  removeChildren(entry, 'route-table')
  if (route.routeTable !== 'unicast') {
    const table = emptyElement('route-table')
    if (route.routeTable === 'both') {
      table.children.push(emptyElement('unicast'), emptyElement('multicast'))
    } else {
      table.children.push(emptyElement(route.routeTable))
    }
    entry.children.push(table)
  }
  return entry
}

function applyVrEditor(editor: VrEditorState): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  removeChildren(entry, 'interface')
  if (editor.members.length > 0) {
    const iface = emptyElement('interface')
    for (const member of editor.members) {
      const node = emptyElement('member')
      node.text = member
      iface.children.push(node)
    }
    entry.children.push(iface)
  }
  let routingTable = childOf(entry, 'routing-table')
  if (editor.routes.length > 0) {
    routingTable = routingTable ?? ensureChild(entry, 'routing-table')
    const ip = ensureChild(routingTable, 'ip')
    removeChildren(ip, 'static-route')
    const staticRoute = emptyElement('static-route')
    for (const route of editor.routes) {
      staticRoute.children.push(buildRouteElement(route, route.name.trim()))
    }
    ip.children.push(staticRoute)
  } else if (routingTable) {
    const ip = childOf(routingTable, 'ip')
    if (ip) removeChildren(ip, 'static-route')
  }
  return entry
}

function validIpv4Cidr(value: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(value.trim())
  if (!match) return false
  const octets = match.slice(1, 5).map(Number)
  const prefix = match[5] === undefined ? 32 : Number(match[5])
  return octets.every((octet) => octet >= 0 && octet <= 255) && prefix >= 0 && prefix <= 32
}

function validIpv4(value: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value.trim())
  return Boolean(match) && match!.slice(1, 5).every((octet) => Number(octet) <= 255)
}

export function VirtualRoutersPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [vrEntries, setVrEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<InterfaceOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<VrEditorState | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [quickDestination, setQuickDestination] = useState('')
  const [quickNextHop, setQuickNextHop] = useState('')
  const [quickIface, setQuickIface] = useState('')
  const [quickError, setQuickError] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importError, setImportError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  const nextKey = useCallback((): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, [])
  const modeLabel = (mode: string): string => (isEnglish ? MODE_LABELS_EN[mode] ?? mode : MODE_LABELS[mode] ?? mode)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [vrResult, ifaceResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: VR_BASE_XPATH })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: IFACE_BASE_XPATH })).catch((ifaceError) => {
            if (isMissingNodeError(ifaceError)) return { raw: '' } as { raw: string }
            throw ifaceError
          })
        ])
        if (cancelled) return
        const vrNode = parseConfigResponse(vrResult.raw, VR_STEPS)
        const ifaceNode = parseConfigResponse(ifaceResult.raw, IFACE_STEPS)
        setVrEntries(
          (vrNode?.children ?? []).filter(
            (child): child is XmlElement =>
              child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        setInterfaces(interfaceEntries(ifaceNode ?? emptyElement('interface')))
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setVrEntries([])
        setInterfaces([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const eligibleInterfaces = useMemo(() => {
    if (!editor) return []
    const eligible = interfaces.filter((item) => isRoutingInterface(item))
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
          modeLabelEn: found?.modeLabelEn ?? 'Current member'
        }
      })
    return [...eligible, ...extras]
  }, [editor, interfaces, isEnglish])

  const routingInterfaceNames = useMemo(
    () => interfaces.filter((item) => isRoutingInterface(item)).map((item) => item.name),
    [interfaces]
  )

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...vrEntries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const routes = readRoutes(entry, () => '0')
      return [
        entry.attributes.name ?? '',
        ...readMembers(entry),
        ...routes.map((route) => `${route.name} ${route.destination} ${route.nextHopIp}`)
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    })
  }, [query, vrEntries])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', members: [], routes: [], entry: null })
    setDirty(false)
    setFormError('')
    setQuickDestination('')
    setQuickNextHop('')
    setQuickIface('')
    setQuickError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      members: readMembers(entry),
      routes: readRoutes(entry, nextKey),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
    setQuickDestination('')
    setQuickNextHop('')
    setQuickIface('')
    setQuickError('')
  }

  const copyVr = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      vrEntries.map((item) => item.attributes.name ?? '').filter(Boolean),
      63
    )
    setEditor({
      isNew: true,
      originalName: '',
      name,
      members: readMembers(entry),
      routes: readRoutes(entry, nextKey),
      entry: null
    })
    setDirty(false)
    setFormError('')
    setQuickDestination('')
    setQuickNextHop('')
    setQuickIface('')
    setQuickError('')
  }

  const updateEditor = (patch: Partial<VrEditorState>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const toggleMember = (name: string, checked: boolean): void => {
    if (!editor) return
    const next = new Set(editor.members)
    if (checked) next.add(name)
    else next.delete(name)
    updateEditor({ members: [...next] })
  }

  const usedRouteNames = (routes: StaticRouteDraft[]): Set<string> =>
    new Set(routes.map((route) => route.name.trim().toLowerCase()).filter(Boolean))

  const generateRouteName = (used: Set<string>): string => {
    let index = 1
    while (used.has(`route-${index}`)) index += 1
    const name = `route-${index}`
    used.add(name)
    return name
  }

  const createRouteDraft = (
    used: Set<string>,
    values: Partial<StaticRouteDraft> & { destination: string; nextHop: NextHopKind; nextHopIp: string }
  ): StaticRouteDraft => ({
    key: `route-${nextKey()}`,
    name: values.name?.trim() || generateRouteName(used),
    destination: values.destination.trim(),
    nextHop: values.nextHop,
    nextHopIp: values.nextHopIp.trim(),
    iface: values.iface ?? '',
    metric: values.metric ?? '10',
    adminDist: values.adminDist ?? '',
    routeTable: values.routeTable ?? 'unicast',
    original: values.original
  })

  const addRoute = (): void => {
    if (!editor) return
    const used = usedRouteNames(editor.routes)
    updateEditor({
      routes: [
        ...editor.routes,
        createRouteDraft(used, { destination: '', nextHop: 'ip', nextHopIp: '', name: '' })
      ]
    })
  }

  const quickAddRoute = (): void => {
    if (!editor) return
    const destination = quickDestination.trim()
    const nextHopIp = quickNextHop.trim()
    if (!validIpv4Cidr(destination)) {
      setQuickError(isEnglish ? 'Enter a valid destination network, for example 10.0.0.0/24.' : '请输入有效的目标网段，例如 10.0.0.0/24。')
      return
    }
    if (!validIpv4(nextHopIp)) {
      setQuickError(isEnglish ? 'Enter a valid next-hop IPv4 address, for example 192.168.1.1.' : '请输入有效的下一跳 IPv4 地址，例如 192.168.1.1。')
      return
    }
    const used = usedRouteNames(editor.routes)
    const route = createRouteDraft(used, {
      destination,
      nextHop: 'ip',
      nextHopIp,
      iface: quickIface
    })
    updateEditor({ routes: [...editor.routes, route] })
    setQuickDestination('')
    setQuickNextHop('')
    setQuickError('')
  }

  const updateRoute = (key: string, patch: Partial<StaticRouteDraft>): void => {
    if (!editor) return
    updateEditor({
      routes: editor.routes.map((route) => (route.key === key ? { ...route, ...patch } : route))
    })
  }

  const removeRoute = (key: string): void => {
    if (!editor) return
    updateEditor({ routes: editor.routes.filter((route) => route.key !== key) })
  }

  const openImport = (): void => {
    setImportText('')
    setImportError('')
    setImportOpen(true)
  }

  const closeImport = (): void => {
    if (saving) return
    setImportOpen(false)
    setImportError('')
  }

  const applyImport = (): void => {
    if (!editor) return
    const lines = importText.split(/\r?\n/)
    const used = usedRouteNames(editor.routes)
    const added: StaticRouteDraft[] = []
    for (let index = 0; index < lines.length; index += 1) {
      const raw = lines[index].trim()
      if (!raw || raw.startsWith('#')) continue
      const fields = (raw.includes('\t')
        ? raw.split('\t')
        : raw.includes(',')
          ? raw.split(',')
          : raw.split(/\s+/)
      ).map((part) => part.trim())
      const lineNo = index + 1
      if (fields.length < 2 || fields.length > 4) {
        setImportError(isEnglish ? `Line ${lineNo}: expected destination and next hop, optionally interface and route name.` : `第 ${lineNo} 行：格式应为“目标网段, 下一跳[, 出接口][, 路由名称]”。`)
        return
      }
      const [destination, hopRaw, iface = '', explicitName = ''] = fields
      if (!validIpv4Cidr(destination)) {
        setImportError(isEnglish ? `Line ${lineNo}: invalid destination “${destination}”.` : `第 ${lineNo} 行：目标网段“${destination}”无效。`)
        return
      }
      let nextHop: NextHopKind = 'ip'
      let nextHopIp = ''
      const hopLower = hopRaw.toLowerCase()
      if (hopLower === 'discard' || hopLower === 'receive') {
        nextHop = hopLower
      } else if (validIpv4(hopRaw)) {
        nextHopIp = hopRaw
      } else {
        setImportError(isEnglish ? `Line ${lineNo}: next hop must be an IPv4 address, discard or receive.` : `第 ${lineNo} 行：下一跳必须是 IPv4 地址、discard 或 receive。`)
        return
      }
      if (iface && !routingInterfaceNames.includes(iface)) {
        setImportError(isEnglish ? `Line ${lineNo}: interface “${iface}” is not available on this virtual router.` : `第 ${lineNo} 行：出接口“${iface}”不可用。`)
        return
      }
      if (explicitName) {
        if (!/^[A-Za-z0-9._-]+$/.test(explicitName)) {
          setImportError(isEnglish ? `Line ${lineNo}: route name “${explicitName}” contains unsupported characters.` : `第 ${lineNo} 行：路由名称“${explicitName}”包含不支持的字符。`)
          return
        }
        if (used.has(explicitName.toLowerCase())) {
          setImportError(isEnglish ? `Line ${lineNo}: route name “${explicitName}” already exists or is duplicated.` : `第 ${lineNo} 行：路由名称“${explicitName}”已存在或重复。`)
          return
        }
        used.add(explicitName.toLowerCase())
      }
      added.push(
        createRouteDraft(used, {
          destination,
          nextHop,
          nextHopIp,
          iface,
          name: explicitName
        })
      )
    }
    if (added.length === 0) {
      setImportError(isEnglish ? 'Paste at least one route line first.' : '请先粘贴至少一条路由记录。')
      return
    }
    updateEditor({ routes: [...editor.routes, ...added] })
    setImportOpen(false)
    setImportError('')
    setImportText('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this virtual router will be lost on close.' : '当前虚拟路由器的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a virtual router name.' : '请输入虚拟路由器名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'Virtual router name must be 1-63 letters, numbers, dots, underscores or hyphens.' : '虚拟路由器名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && vrEntries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A virtual router with this name already exists.' : '已存在同名虚拟路由器。')
      return
    }
    const routeNames = new Set<string>()
    for (const route of editor.routes) {
      const routeName = route.name.trim()
      if (!routeName) {
        setFormError(isEnglish ? 'Every static route needs a name.' : '每条静态路由都需要填写名称。')
        return
      }
      if (!/^[A-Za-z0-9._-]+$/.test(routeName)) {
        setFormError(isEnglish ? `Static route name “${routeName}” may only contain letters, numbers, dots, underscores and hyphens.` : `静态路由名称“${routeName}”只能包含字母、数字、点、下划线和短横线。`)
        return
      }
      if (routeNames.has(routeName)) {
        setFormError(isEnglish ? `Duplicate static route name “${routeName}”.` : `静态路由名称“${routeName}”重复。`)
        return
      }
      routeNames.add(routeName)
      if (!validIpv4Cidr(route.destination)) {
        setFormError(isEnglish ? `Static route “${routeName}” needs a valid destination IPv4/prefix.` : `静态路由“${routeName}”的目标网段必须是有效的 IPv4/掩码。`)
        return
      }
      if (route.nextHop === 'ip' && !validIpv4(route.nextHopIp)) {
        setFormError(isEnglish ? `Static route “${routeName}” needs a valid next-hop IPv4 address.` : `静态路由“${routeName}”的下一跳必须是有效的 IPv4 地址。`)
        return
      }
      if (route.metric.trim()) {
        const metric = Number(route.metric)
        if (!Number.isInteger(metric) || metric < 1 || metric > 65535) {
          setFormError(isEnglish ? `Static route “${routeName}” metric must be between 1 and 65535.` : `静态路由“${routeName}”的度量值必须是 1–65535 的整数。`)
          return
        }
      }
      if (route.adminDist.trim()) {
        const distance = Number(route.adminDist)
        if (!Number.isInteger(distance) || distance < 10 || distance > 240) {
          setFormError(isEnglish ? `Static route “${routeName}” administrative distance must be between 10 and 240.` : `静态路由“${routeName}”的管理距离必须是 10–240 的整数。`)
          return
        }
      }
      if (route.iface && !routingInterfaceNames.includes(route.iface)) {
        setFormError(isEnglish ? `Static route “${routeName}” references an unavailable interface.` : `静态路由“${routeName}”引用了不可用的接口。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyVrEditor(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: VR_BASE_XPATH, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${VR_BASE_XPATH}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Virtual router “${name}” created (not yet committed).` : `已创建虚拟路由器“${name}”（尚未提交）。`
          : isEnglish ? `Virtual router “${name}” saved (not yet committed).` : `已保存虚拟路由器“${name}”（尚未提交）。`,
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

  const removeVr = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete virtual router' : '删除虚拟路由器',
      message: isEnglish ? `Delete virtual router “${name}”?` : `确定删除虚拟路由器“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Interfaces, static routes and routing protocols assigned to it will be affected.']
        : ['删除会写入防火墙候选配置，提交后生效。', '该虚拟路由器关联的接口、静态路由与路由协议都会随之移除。'],
      confirmLabel: isEnglish ? 'Delete Virtual Router' : '删除虚拟路由器',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${VR_BASE_XPATH}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `Virtual router “${name}” deleted (not yet committed).` : `已删除虚拟路由器“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page vr-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > Virtual Routers' : '网络 > 虚拟路由器'}
        title={isEnglish ? 'Virtual Routers' : '虚拟路由器'}
        description={isEnglish ? 'Assign routing interfaces and manage IPv4 static routes graphically.' : '按 WebUI 方式为虚拟路由器选择路由接口，并管理 IPv4 静态路由；修改写入候选配置，提交后生效。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：虚拟路由器编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load virtual routers: ' : '虚拟路由器读取失败：'}
          {error}
          <button type="button" className="text-link vr-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel vr-panel">
        <div className="panel-toolbar vr-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search virtual routers, interfaces or static routes...' : '搜索虚拟路由器、接口或静态路由...'}
          />
          <div className="toolbar-meta vr-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} virtual routers` : `共 ${filteredEntries.length} 个虚拟路由器`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Virtual Router' : '添加虚拟路由器'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Router size={26} />}
            title={query ? (isEnglish ? 'No matching virtual routers' : '没有匹配的虚拟路由器') : (isEnglish ? 'No virtual routers yet' : '还没有虚拟路由器')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish ? 'Select routing interfaces and add static routes without entering raw XML.' : '选择路由接口并添加静态路由即可，无需输入原始 XML 或路径。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Virtual Router' : '添加虚拟路由器'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table vr-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Virtual Router' : '名称'}</th>
                  <th>{isEnglish ? 'Interfaces' : '接口成员'}</th>
                  <th>{isEnglish ? 'Static Routes' : '静态路由'}</th>
                  <th>{isEnglish ? 'Protocols' : '路由协议'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const members = readMembers(entry)
                  const routes = readRoutes(entry, () => '0')
                  const protocols = readProtocols(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="vr-name-cell">
                          <span className="vr-name-icon"><Router size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        {members.length > 0 ? (
                          <div className="vr-member-chips">
                            {members.slice(0, 4).map((member) => <code key={member}>{member}</code>)}
                            {members.length > 4 ? <span>+{members.length - 4}</span> : null}
                          </div>
                        ) : (
                          <span className="muted">{isEnglish ? 'No interfaces' : '未绑定接口'}</span>
                        )}
                      </td>
                      <td>
                        {routes.length > 0 ? (
                          <div className="vr-route-summary">
                            {routes.slice(0, 2).map((route) => (
                              <span key={route.name || route.key}>
                                <strong>{route.destination || '—'}</strong>
                                {route.nextHop === 'ip' ? ` → ${route.nextHopIp || '—'}` : ` → ${route.nextHop}`}
                              </span>
                            ))}
                            {routes.length > 2 ? <small>+{routes.length - 2}</small> : null}
                          </div>
                        ) : (
                          <span className="muted">{isEnglish ? 'No static routes' : '未配置'}</span>
                        )}
                      </td>
                      <td>
                        {protocols.length > 0 ? (
                          <div className="vr-protocol-badges">
                            {protocols.map((protocol) => <Badge key={protocol} tone="violet">{protocol}</Badge>)}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyVr(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeVr(entry)} disabled={offline || loading}>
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
              ? isEnglish ? 'Add Virtual Router' : '添加虚拟路由器'
              : isEnglish ? `Edit “${editor.name}”` : `编辑虚拟路由器“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={1120}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="vr-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Virtual Router' : '保存虚拟路由器'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="vr-editor">
            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本设置'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Virtual Router Name' : '虚拟路由器名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 63 characters. The default router is usually named default.' : '支持字母、数字、点、下划线和短横线，最多 63 个字符；默认路由器通常命名为 default。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={63}
                  placeholder={isEnglish ? 'for example default' : '例如 default'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'Routing Interfaces' : '路由接口成员'}</h3>
                  <p>
                    {isEnglish
                      ? `Select Layer3-capable interfaces assigned to this virtual router. Selected ${editor.members.length}.`
                      : `勾选加入此虚拟路由器的三层接口（Layer3、VLAN、回环、隧道等）；已选 ${editor.members.length} 个。`}
                  </p>
                </div>
              </div>
              {eligibleInterfaces.length === 0 ? (
                <div className="vr-empty-note">
                  {interfaces.length === 0
                    ? isEnglish ? 'No interfaces are configured on this device. Create a Layer3 interface first.' : '当前设备尚未配置接口。请先在「网络 > 接口」创建 Layer3 接口。'
                    : isEnglish ? 'No routing-capable interfaces are available. Only Layer3 interfaces can join a virtual router.' : '当前没有可用于路由的接口；只有 Layer3 类型接口可以加入虚拟路由器。'}
                </div>
              ) : (
                <div className="vr-member-grid">
                  {eligibleInterfaces.map((item) => (
                    <Checkbox
                      key={item.name}
                      checked={editor.members.includes(item.name)}
                      onChange={(event) => toggleMember(item.name, event.target.checked)}
                      label={`${item.name} · ${modeLabel(item.mode)}`}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="vr-editor-section">
              <div className="vr-editor-section-head">
                <div>
                  <h3>{isEnglish ? 'IPv4 Static Routes' : 'IPv4 静态路由'}</h3>
                  <p>
                    {isEnglish
                      ? `${editor.routes.length} route(s). Use quick add for single routes, or bulk paste from a spreadsheet/text file.`
                      : `共 ${editor.routes.length} 条。少量路由可用快速添加；大量路由可直接从表格或文本批量粘贴导入。`}
                  </p>
                </div>
                <div className="vr-route-section-actions">
                  <Button variant="secondary" size="sm" icon={<Upload size={14} />} onClick={openImport}>
                    {isEnglish ? 'Bulk Import' : '批量导入'}
                  </Button>
                  <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addRoute}>
                    {isEnglish ? 'Add Blank Row' : '添加空行'}
                  </Button>
                </div>
              </div>

              <div className="vr-quick-add">
                <div className="vr-quick-add-label"><RouteIcon size={13} /> {isEnglish ? 'Quick Add' : '快速添加'}</div>
                <div className="vr-quick-add-fields">
                  <TextInput
                    value={quickDestination}
                    placeholder={isEnglish ? 'Destination, e.g. 10.0.0.0/24' : '目标网段，例如 10.0.0.0/24'}
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Destination network' : '目标网段'}
                    onChange={(event) => {
                      setQuickDestination(event.target.value)
                      if (quickError) setQuickError('')
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        quickAddRoute()
                      }
                    }}
                  />
                  <TextInput
                    value={quickNextHop}
                    placeholder={isEnglish ? 'Next Hop, e.g. 192.168.1.1' : '下一跳，例如 192.168.1.1'}
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Next hop IP' : '下一跳 IP'}
                    onChange={(event) => {
                      setQuickNextHop(event.target.value)
                      if (quickError) setQuickError('')
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        quickAddRoute()
                      }
                    }}
                  />
                  <SelectInput
                    value={quickIface}
                    aria-label={isEnglish ? 'Egress interface' : '出接口'}
                    onChange={(event) => setQuickIface(event.target.value)}
                  >
                    <option value="">{isEnglish ? 'Automatic / None' : '自动 / 不指定出接口'}</option>
                    {routingInterfaceNames.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                  <Button variant="primary" icon={<Plus size={14} />} onClick={quickAddRoute}>
                    {isEnglish ? 'Quick Add' : '快速添加'}
                  </Button>
                </div>
                <div className="vr-quick-add-hint">
                  {isEnglish ? 'Route names are generated automatically (route-1, route-2, …) and can be edited inline below.' : '路由名称会自动生成（route-1、route-2…），添加后可在下方表格中直接修改。'}
                </div>
                {quickError ? <Notice tone="danger">{quickError}</Notice> : null}
              </div>

              {editor.routes.length === 0 ? (
                <div className="vr-empty-note">{isEnglish ? 'No static routes. Add one above when a destination needs a fixed next hop or interface.' : '尚未配置静态路由。需要为特定网段指定固定下一跳或出接口时，可在上方快速添加或批量导入。'}</div>
              ) : (
                <div className="vr-route-table-wrap">
                  <table className="vr-route-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Name *' : '路由名称 *'}</th>
                        <th>{isEnglish ? 'Destination *' : '目标网段 *'}</th>
                        <th>{isEnglish ? 'Next Hop Type' : '下一跳类型'}</th>
                        <th>{isEnglish ? 'Next Hop' : '下一跳'}</th>
                        <th>{isEnglish ? 'Egress Interface' : '出接口'}</th>
                        <th>{isEnglish ? 'Metric' : '度量'}</th>
                        <th>{isEnglish ? 'Admin Dist' : '管理距离'}</th>
                        <th>{isEnglish ? 'Route Table' : '路由表'}</th>
                        <th aria-label={isEnglish ? 'Remove' : '移除'} />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.routes.map((route) => (
                        <tr key={route.key}>
                          <td>
                            <TextInput
                              value={route.name}
                              placeholder="route-1"
                              spellCheck={false}
                              autoComplete="off"
                              aria-label={isEnglish ? 'Route Name' : '路由名称'}
                              onChange={(event) => updateRoute(route.key, { name: event.target.value })}
                            />
                          </td>
                          <td>
                            <TextInput
                              value={route.destination}
                              placeholder="10.0.0.0/24"
                              spellCheck={false}
                              autoComplete="off"
                              aria-label={isEnglish ? 'Destination' : '目标网段'}
                              onChange={(event) => updateRoute(route.key, { destination: event.target.value })}
                            />
                          </td>
                          <td>
                            <SelectInput
                              value={route.nextHop}
                              aria-label={isEnglish ? 'Next Hop Type' : '下一跳类型'}
                              onChange={(event) => updateRoute(route.key, { nextHop: event.target.value as NextHopKind })}
                            >
                              {NEXT_HOP_OPTIONS.map((option) => (
                                <option key={option.id} value={option.id}>{isEnglish ? option.labelEn : option.label}</option>
                              ))}
                            </SelectInput>
                          </td>
                          <td>
                            {route.nextHop === 'ip' ? (
                              <TextInput
                                value={route.nextHopIp}
                                placeholder="192.168.1.1"
                                spellCheck={false}
                                autoComplete="off"
                                aria-label={isEnglish ? 'Next Hop IP' : '下一跳 IP'}
                                onChange={(event) => updateRoute(route.key, { nextHopIp: event.target.value })}
                              />
                            ) : (
                              <span className="vr-route-no-hop">{isEnglish ? 'Not required' : '无需下一跳'}</span>
                            )}
                          </td>
                          <td>
                            <SelectInput
                              value={route.iface}
                              aria-label={isEnglish ? 'Egress Interface' : '出接口'}
                              onChange={(event) => updateRoute(route.key, { iface: event.target.value })}
                            >
                              <option value="">{isEnglish ? 'Automatic' : '自动'}</option>
                              {Array.from(new Set([...routingInterfaceNames, ...(route.iface ? [route.iface] : [])])).map((name) => (
                                <option key={name} value={name}>{name}</option>
                              ))}
                            </SelectInput>
                          </td>
                          <td>
                            <TextInput
                              value={route.metric}
                              inputMode="numeric"
                              placeholder="10"
                              aria-label={isEnglish ? 'Metric' : '度量值'}
                              onChange={(event) => updateRoute(route.key, { metric: event.target.value.replace(/[^\d]/g, '') })}
                            />
                          </td>
                          <td>
                            <TextInput
                              value={route.adminDist}
                              inputMode="numeric"
                              placeholder={isEnglish ? 'default' : '默认'}
                              aria-label={isEnglish ? 'Admin Distance' : '管理距离'}
                              onChange={(event) => updateRoute(route.key, { adminDist: event.target.value.replace(/[^\d]/g, '') })}
                            />
                          </td>
                          <td>
                            <SelectInput
                              value={route.routeTable}
                              aria-label={isEnglish ? 'Route Table' : '路由表'}
                              onChange={(event) => updateRoute(route.key, { routeTable: event.target.value as RouteTableKind })}
                            >
                              {ROUTE_TABLE_OPTIONS.map((option) => (
                                <option key={option.id} value={option.id}>{isEnglish ? option.labelEn : option.label}</option>
                              ))}
                            </SelectInput>
                          </td>
                          <td>
                            <IconButton label={isEnglish ? 'Remove static route' : '移除静态路由'} tone="danger" onClick={() => removeRoute(route.key)}>
                              <Trash2 size={14} />
                            </IconButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {editor.routes.length > 0 ? (
                <div className="vr-route-table-hint">
                  {isEnglish ? 'Tip: paste multiple rows directly into the table with Ctrl+V after copying destination/next-hop columns from Excel.' : '提示：可一次复制多行后点击「批量导入」粘贴；表格内名称、度量等字段可直接修改。'}
                </div>
              ) : null}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="vr-editor-note">
              {isEnglish ? 'Routing protocols such as OSPF and BGP are preserved; this page focuses on interfaces and IPv4 static routes.' : 'OSPF、BGP 等高级协议配置会原样保留；本页当前聚焦接口成员与 IPv4 静态路由。'}
            </div>
          </div>
        ) : null}
      </Drawer>

      <Modal
        open={importOpen}
        title={isEnglish ? 'Bulk Import Static Routes' : '批量导入静态路由'}
        width={680}
        onClose={closeImport}
        footer={
          <>
            <Button variant="secondary" onClick={closeImport}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button variant="primary" icon={<Upload size={14} />} onClick={applyImport} disabled={!importText.trim()}>
              {isEnglish ? 'Import Routes' : '导入路由'}
            </Button>
          </>
        }
      >
        <div className="vr-import-dialog">
          <p>
            {isEnglish
              ? 'One route per line. Columns can be separated by comma, tab or spaces: destination, next hop[, egress interface][, route name]. Lines starting with # are ignored.'
              : '每行一条路由，可用逗号、制表符或空格分隔：目标网段, 下一跳[, 出接口][, 路由名称]；以 # 开头的行会被忽略。'}
          </p>
          <ul>
            <li>{isEnglish ? 'Next hop: IPv4 address, discard, or receive.' : '下一跳：IPv4 地址、discard（丢弃）或 receive（接收）。'}</li>
            <li>{isEnglish ? 'Interface and route name are optional; names are generated (route-N) if omitted.' : '出接口与路由名称可省略；省略名称时会自动生成 route-N。'}</li>
            <li>{isEnglish ? 'All imported routes are appended; review them in the table before saving.' : '导入的记录会追加到当前列表，保存前可在表格中继续检查和修改。'}</li>
          </ul>
          <Textarea
            className="vr-import-textarea"
            rows={9}
            value={importText}
            spellCheck={false}
            placeholder={'10.0.0.0/24,192.168.1.1,,route-10\n10.1.0.0/16,192.168.1.2,ethernet1/1,route-11\n192.168.99.0/24,discard,,blackhole'}
            onChange={(event) => {
              setImportText(event.target.value)
              if (importError) setImportError('')
            }}
          />
          {importError ? <Notice tone="danger">{importError}</Notice> : null}
        </div>
      </Modal>
    </div>
  )
}
