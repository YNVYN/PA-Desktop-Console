import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Cable,
  CircleDot,
  Copy,
  EthernetPort,
  FileDown,
  Layers,
  Network,
  Trash2,
  Waypoints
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
import {
  KIND_BY_ID,
  KIND_DEFS,
  MODE_LABELS,
  MODE_LABELS_EN,
  MODE_OPTIONS,
  applyEditor,
  childOf,
  clearInterfaceReferences,
  defaultAdvancedEditor,
  entriesForKind,
  entryXPath,
  ipv4ModesFor,
  isLayer3Like,
  layer3Parent,
  nextAvailableNumber,
  readAdvancedEditor,
  readElementText,
  readIpEntries,
  readMode,
  readMtu,
  readVrMembers,
  readZoneMembers,
  saveInterfaceAssignments,
  supportsArpNdp,
  usesLayer3Config,
  validateEditor,
  zoneKindForMode,
  zoneRowOf,
  type EditorState,
  type Ipv4Mode,
  type Ipv6Mode,
  type KindDef,
  type KindId,
  type VrRow,
  type ZoneRow
} from './InterfacesPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwPageTabs,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
const INTERFACE_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'interface' }
]
type InterfaceTab = 'ethernet' | 'vlan' | 'loopback' | 'tunnel' | 'sdwan'
const TABS: Array<{ key: InterfaceTab; en: string; zh: string }> = [
  { key: 'ethernet', en: 'Ethernet', zh: '以太网' },
  { key: 'vlan', en: 'VLAN', zh: 'VLAN' },
  { key: 'loopback', en: 'Loopback', zh: '回环' },
  { key: 'tunnel', en: 'Tunnel', zh: '隧道' },
  { key: 'sdwan', en: 'SD-WAN', zh: 'SD-WAN' }
]
type InterfaceRow = {
  entry: XmlElement
  name: string
  kind: KindId
  mode: string
  ips: string[]
  mtu: string
  comment: string
  managementProfile: string
  linkState: string
  virtualRouter: string
  zone: string
  tag: string
  vlan: string
  sdwanProfile: string
  upstreamNat: string
  features: string
  unused: boolean
}
type CreateState = { kind: KindId; number: string; mode: string }
type IfaceTab = 'config' | 'ipv4' | 'ipv6' | 'sdwan' | 'advanced'

function interfaceBranch(entry: XmlElement, def: KindDef, mode: string): XmlElement | null {
  if (!def.supportsMode) return entry
  return childOf(entry, mode)
}

function interfaceListSettings(entry: XmlElement, def: KindDef, mode: string): {
  managementProfile: string
  tag: string
  sdwanProfile: string
  upstreamNat: string
} {
  const branch = interfaceBranch(entry, def, mode)
  const managementProfile = readElementText(branch, 'interface-management-profile') || readElementText(entry, 'interface-management-profile')
  const tag = readElementText(entry, 'tag') || readElementText(branch, 'tag') || 'Untagged'
  const sdwan = (branch ? childOf(branch, 'sdwan-link-settings') : null) ?? childOf(entry, 'sdwan-link-settings')
  const sdwanProfile = sdwan ? readElementText(sdwan, 'sdwan-interface-profile') : ''
  const upstream = sdwan ? childOf(sdwan, 'upstream-nat') : null
  let upstreamNat = 'Disabled'
  if (upstream && readElementText(upstream, 'enable') === 'yes') {
    const staticIp = childOf(upstream, 'static-ip')
    const address = staticIp ? (readElementText(staticIp, 'ip-address') || readElementText(staticIp, 'fqdn')) : ''
    if (address) upstreamNat = `Static IP: ${address}`
    else if (upstream && childOf(upstream, 'ddns')) upstreamNat = 'DDNS'
    else upstreamNat = ''
  }
  return { managementProfile, tag, sdwanProfile, upstreamNat }
}

function interfaceIpDisplay(entry: XmlElement, def: KindDef, mode: string): string[] {
  const ips = readIpEntries(entry, def, mode).map((item) => item.attributes.name ?? '').filter(Boolean)
  const parent = layer3Parent(entry, def, mode) ?? (def.supportsMode ? childOf(entry, mode) : entry)
  if (!parent) return ips
  if (childOf(parent, 'dhcp-client')) ips.push('Dynamic-DHCP Client')
  if (childOf(parent, 'pppoe')) ips.push('Dynamic-PPPoE')
  const ipv6 = childOf(parent, 'ipv6')
  if (ipv6) {
    if (childOf(ipv6, 'dhcp-client')) ips.push('Dynamic-DHCPv6 Client')
    if (childOf(ipv6, 'pppoe')) ips.push('Dynamic-PPPoEv6')
    if (childOf(ipv6, 'inherited')) ips.push('IPv6-Inherited')
  }
  return [...new Set(ips)]
}

export function ClassicInterfacesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const [tree, setTree] = useState<XmlElement | null>(null)
  const [zones, setZones] = useState<ZoneRow[]>([])
  const [virtualRouters, setVirtualRouters] = useState<VrRow[]>([])
  const [mgmtProfiles, setMgmtProfiles] = useState<string[]>([])
  const [lldpProfiles, setLldpProfiles] = useState<string[]>([])
  const [netflowProfiles, setNetflowProfiles] = useState<string[]>([])
  const [sdwanProfiles, setSdwanProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [activeTab, setActiveTab] = useState<InterfaceTab>('ethernet')
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [linkStates, setLinkStates] = useState<Record<string, string>>({})
  const [ethernetCompletions, setEthernetCompletions] = useState<string[]>([])
  const [vlanVwireByInterface, setVlanVwireByInterface] = useState<Record<string, string>>({})
  const [creating, setCreating] = useState<CreateState | null>(null)
  const [createError, setCreateError] = useState('')
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [dialogTab, setDialogTab] = useState<IfaceTab>('config')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const zoneBaseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/zone`
  const vrBaseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/virtual-router`
  const zoneByInterface = useMemo(() => {
    const map: Record<string, string> = {}
    for (const zone of zones) {
      for (const member of readZoneMembers(zone.entry, zone.type)) {
        if (!(member in map)) map[member] = zone.name
      }
    }
    return map
  }, [zones])
  const vrByInterface = useMemo(() => {
    const map: Record<string, string> = {}
    for (const router of virtualRouters) {
      for (const member of readVrMembers(router.entry)) {
        if (!(member in map)) map[member] = router.name
      }
    }
    return map
  }, [virtualRouters])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const zoneSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: 'zone' }
        ]
        const vrSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: 'virtual-router' }
        ]
        const fetchProfileNames = async (xpath: string, steps: PathStep[]): Promise<string[]> => {
          try {
            const response = await window.pa.executeRawApi({ action: 'get', xpath })
            if (!response.ok) return []
            const node = parseConfigResponse(response.data.raw, steps)
            return (node?.children ?? [])
              .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
              .map((child) => child.attributes.name ?? '')
          } catch {
            return []
          }
        }
        const [result, zoneResult, vrResult, hwResult, completionResult, vlanResult, vwireResult, mgmtProfilesResult, lldpProfilesResult, netflowProfilesResult, sdwanProfilesResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface` })),
          window.pa
            .executeRawApi({ action: 'get', xpath: zoneBaseXPath })
            .then((response) => (response.ok ? response.data : null))
            .catch(() => null),
          window.pa
            .executeRawApi({ action: 'get', xpath: vrBaseXPath })
            .then((response) => (response.ok ? response.data : null))
            .catch(() => null),
          window.pa
            .executeRawApi({ action: 'op', command: '<show><interface>hardware</interface></show>' })
            .then((response) => (response.ok ? response.data : null))
            .catch(() => null),
          window.pa
            .executeRawApi({ action: 'complete', xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface/ethernet` })
            .then((response) => (response.ok ? response.data : null))
            .catch(() => null),
          window.pa
            .executeRawApi({ action: 'get', xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/vlan` })
            .then((response) => (response.ok ? response.data : null))
            .catch(() => null),
          window.pa
            .executeRawApi({ action: 'get', xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/virtual-wire` })
            .then((response) => (response.ok ? response.data : null))
            .catch(() => null),
          fetchProfileNames(`/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/interface-management-profile`, [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'interface-management-profile' }]),
          fetchProfileNames(`/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/lldp-profile`, [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'lldp-profile' }]),
          fetchProfileNames('/config/shared/server-profile/netflow', [{ key: 'shared' }, { key: 'server-profile' }, { key: 'netflow' }]),
          fetchProfileNames(`/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/sdwan-interface-profile`, [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'sdwan-interface-profile' }])
        ])
        if (cancelled) return
        setTree(parseConfigResponse(result.raw, INTERFACE_STEPS))
        if (zoneResult) {
          const zoneTree = parseConfigResponse(zoneResult.raw, zoneSteps)
          setZones(
            (zoneTree?.children ?? [])
              .filter((child) => child.tag === 'entry')
              .map(zoneRowOf)
              .filter((row): row is ZoneRow => row !== null)
          )
        } else {
          setZones([])
        }
        if (vrResult) {
          const vrTree = parseConfigResponse(vrResult.raw, vrSteps)
          setVirtualRouters(
            (vrTree?.children ?? [])
              .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
              .map((entry) => ({ name: entry.attributes.name ?? '', entry }))
          )
        } else {
          setVirtualRouters([])
        }
        setMgmtProfiles(mgmtProfilesResult)
        setLldpProfiles(lldpProfilesResult)
        setNetflowProfiles(netflowProfilesResult)
        setSdwanProfiles(sdwanProfilesResult)
        if (hwResult?.raw) {
          const hwTree = parseConfigResponse(hwResult.raw, [{ key: 'hw' }])
          const states: Record<string, string> = {}
          for (const entry of hwTree?.children ?? []) {
            if (entry.tag !== 'entry') continue
            const name = readElementText(entry, 'name')
            const state = readElementText(entry, 'state')
            if (name && state) states[name] = state
          }
          setLinkStates(states)
        } else {
          setLinkStates({})
        }
        if (completionResult?.raw) {
          const completionTree = parseConfigResponse(completionResult.raw, [{ key: 'completions' }])
          const values = (completionTree?.children ?? [])
            .filter((child) => child.tag === 'completion')
            .map((child) => child.attributes.value ?? '')
            .filter(Boolean)
          setEthernetCompletions([...new Set(values)])
        } else {
          setEthernetCompletions([])
        }
        const bindings: Record<string, string> = {}
        if (vlanResult?.raw) {
          const vlanTree = parseConfigResponse(vlanResult.raw, [{ key: 'vlan' }])
          for (const entry of vlanTree?.children ?? []) {
            if (entry.tag !== 'entry') continue
            const vlanName = entry.attributes.name ?? ''
            if (!vlanName) continue
            const members = childOf(entry, 'interface')
            for (const member of members?.children ?? []) {
              if (member.tag === 'member') {
                const name = member.text?.trim()
                if (name) bindings[name] = vlanName
              }
            }
            const virtualInterface = childOf(entry, 'virtual-interface')
            for (const iface of virtualInterface?.children ?? []) {
              const name = iface.text?.trim()
              if (name) bindings[name] = vlanName
            }
          }
        }
        if (vwireResult?.raw) {
          const vwireTree = parseConfigResponse(vwireResult.raw, [{ key: 'virtual-wire' }])
          for (const entry of vwireTree?.children ?? []) {
            if (entry.tag !== 'entry') continue
            const name = entry.attributes.name ?? ''
            if (!name) continue
            for (const field of ['interface1', 'interface2']) {
              const iface = readElementText(entry, field)
              if (iface) bindings[iface] = name
            }
          }
        }
        setVlanVwireByInterface(bindings)
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setTree(null)
        else {
          setError(messageOf(loadError))
          setTree(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey, zoneBaseXPath, vrBaseXPath, vsysName])

  const itemsByKind = useMemo(() => {
    const result = {} as Record<KindId, XmlElement[]>
    for (const def of KIND_DEFS) result[def.id] = tree ? entriesForKind(tree, def) : []
    return result
  }, [tree])

  const rows = useMemo<InterfaceRow[]>(() => {
    const kinds: KindId[] = activeTab === 'ethernet' ? ['ethernet', 'aggregate-ethernet'] : [activeTab]
    const all: InterfaceRow[] = []
    for (const kind of kinds) {
      const def = KIND_BY_ID[kind]
      for (const entry of itemsByKind[kind]) {
        const name = entry.attributes.name ?? ''
        const mode = def.supportsMode ? readMode(entry) : 'units'
        const settings = interfaceListSettings(entry, def, mode)
        all.push({
          entry,
          name,
          kind,
          mode,
          ips: interfaceIpDisplay(entry, def, mode),
          mtu: readMtu(entry, def, mode),
          comment: readElementText(entry, 'comment'),
          managementProfile: settings.managementProfile,
          linkState: linkStates[name] ?? '',
          virtualRouter: vrByInterface[name] ?? 'none',
          zone: zoneByInterface[name] ?? 'none',
          tag: settings.tag,
          vlan: vlanVwireByInterface[name] ?? 'none',
          sdwanProfile: settings.sdwanProfile,
          upstreamNat: settings.upstreamNat,
          features: '',
          unused: false
        })
      }
    }
    if (activeTab === 'ethernet' && ethernetCompletions.length > 0) {
      const configuredNames = new Set(all.filter((row) => row.kind === 'ethernet').map((row) => row.name))
      for (const name of ethernetCompletions) {
        if (configuredNames.has(name)) continue
        const entry = emptyElement('entry', { name })
        entry.children.push(emptyElement('layer3'))
        all.push({
          entry,
          name,
          kind: 'ethernet',
          mode: 'layer3',
          ips: [],
          mtu: '',
          comment: '',
          managementProfile: '',
          linkState: linkStates[name] ?? 'unknown',
          virtualRouter: 'none',
          zone: 'none',
          tag: 'Untagged',
          vlan: 'none',
          sdwanProfile: '',
          upstreamNat: 'Disabled',
          features: '',
          unused: true
        })
      }
    }
    const needle = query.trim().toLowerCase()
    const sorted = all.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, kindLabel(row.kind), MODE_LABELS[row.mode] ?? row.mode, MODE_LABELS_EN[row.mode] ?? row.mode, row.ips.join(' '), row.mtu, row.comment, row.managementProfile, row.virtualRouter, row.zone, row.tag, row.vlan, row.sdwanProfile, row.upstreamNat, row.features].join(' ').toLowerCase().includes(needle))
  }, [activeTab, ethernetCompletions, itemsByKind, linkStates, query, vlanVwireByInterface, vrByInterface, zoneByInterface])
  const selectedRows = useMemo(() => rows.filter((row) => !row.unused && selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const kindLabel = (kind: KindId): string => (isEnglish ? KIND_BY_ID[kind].titleEn : KIND_BY_ID[kind].title)
  const modeLabel = (mode: string): string => (isEnglish ? MODE_LABELS_EN[mode] ?? mode : MODE_LABELS[mode] ?? mode)
  const kindIcon = (kind: KindId): JSX.Element => {
    if (kind === 'ethernet' || kind === 'aggregate-ethernet') return <EthernetPort size={14} aria-hidden="true" />
    if (kind === 'vlan') return <Network size={14} aria-hidden="true" />
    if (kind === 'loopback') return <CircleDot size={14} aria-hidden="true" />
    if (kind === 'tunnel') return <Cable size={14} aria-hidden="true" />
    if (kind === 'sdwan') return <Waypoints size={14} aria-hidden="true" />
    return <Layers size={14} aria-hidden="true" />
  }

  const openCreate = (kind: KindId): void => {
    const def = KIND_BY_ID[kind]
    setCreating({ kind, number: String(nextAvailableNumber(def, itemsByKind[kind])), mode: 'layer3' })
    setCreateError('')
  }
  const generatedName = (): string => {
    if (!creating) return ''
    const def = KIND_BY_ID[creating.kind]
    const value = Number(creating.number)
    return Number.isInteger(value) && value >= def.valueMin && value <= def.valueMax ? def.valueName(value) : ''
  }
  const openEditorForCreation = (): void => {
    if (!creating) return
    const def = KIND_BY_ID[creating.kind]
    const value = Number(creating.number)
    if (!Number.isInteger(value) || value < def.valueMin || value > def.valueMax) {
      setCreateError(isEnglish ? `${def.valueLabel} must be an integer between ${def.valueMin} and ${def.valueMax}.` : `${def.valueLabel}必须是 ${def.valueMin}–${def.valueMax} 之间的整数。`)
      return
    }
    const name = def.valueName(value)
    if (itemsByKind[creating.kind].some((entry) => entry.attributes.name === name)) {
      setCreateError(isEnglish ? `${name} already exists; choose another ${def.valueLabel}.` : `${name} 已存在，请更换${def.valueLabel}。`)
      return
    }
    const entry = emptyElement('entry', { name })
    const mode = def.supportsMode ? creating.mode : 'units'
    if (def.supportsMode) entry.children.push(emptyElement(mode))
    setEditor({ ...defaultAdvancedEditor(def), kind: creating.kind, isNew: true, name, mode, entry, ipEntries: [], mtu: '', comment: '', zone: '', virtualRouter: '' })
    setCreating(null)
    setDialogTab('config')
    setDirty(false)
    setFormError('')
  }
  const openEdit = (row: InterfaceRow): void => {
    const def = KIND_BY_ID[row.kind]
    const mode = row.unused ? 'layer3' : def.supportsMode ? readMode(row.entry) : 'units'
    setEditor({
      ...readAdvancedEditor(row.entry, def, mode),
      kind: row.kind, isNew: row.unused, name: row.name, mode,
      entry: cloneElement(row.entry), ipEntries: readIpEntries(row.entry, def, mode), mtu: row.mtu, comment: row.comment,
      zone: zoneByInterface[row.name] ?? '', virtualRouter: vrByInterface[row.name] ?? ''
    })
    setDialogTab('config')
    setDirty(false)
    setFormError('')
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    const def = KIND_BY_ID[row.kind]
    const nextNumber = nextAvailableNumber(def, itemsByKind[row.kind])
    const name = def.valueName(nextNumber)
    if (itemsByKind[row.kind].some((item) => item.attributes.name === name)) return
    const entry = cloneElement(row.entry)
    entry.attributes.name = name
    const mode = def.supportsMode ? readMode(row.entry) : 'units'
    setEditor({ ...readAdvancedEditor(entry, def, mode), kind: row.kind, isNew: true, name, mode, entry, ipEntries: readIpEntries(entry, def, mode), mtu: row.mtu, comment: row.comment, zone: '', virtualRouter: '' })
    setDialogTab('config')
    setDirty(false)
    setFormError('')
  }
  const updateEditor = (patch: Partial<EditorState>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this interface will be lost on close.' : '当前接口的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const updateArpEntry = (index: number, field: 'ip' | 'mac', value: string): void => {
    const next = (editor?.arpEntries ?? []).map((item, itemIndex) => {
      if (itemIndex !== index) return item
      if (field === 'ip') return { ...item, attributes: { ...item.attributes, name: value } }
      const children = item.children.filter((child) => child.tag !== 'hw-address')
      if (value) {
        const mac = emptyElement('hw-address')
        mac.text = value
        children.push(mac)
      }
      return { ...item, children }
    })
    updateEditor({ arpEntries: next })
  }
  const addArpEntry = (): void => {
    updateEditor({ arpEntries: [...(editor?.arpEntries ?? []), emptyElement('entry', { name: '' })] })
  }
  const updateNdpAddress = (index: number, value: string): void => {
    const next = (editor?.ndpProxyAddresses ?? []).map((item, itemIndex) => itemIndex === index ? { ...item, attributes: { ...item.attributes, name: value } } : item)
    updateEditor({ ndpProxyAddresses: next })
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validation = validateEditor(editor)
    if (validation) {
      setFormError(validation)
      return
    }
    const def = KIND_BY_ID[editor.kind]
    const zoneKindForEditor = zoneKindForMode(def, editor.mode)
    const desiredZone = (editor.zone ?? '').trim()
    if (zoneKindForEditor && desiredZone && !zones.some((zone) => zone.type === zoneKindForEditor && zone.name === desiredZone)) {
      setFormError(isEnglish ? `Security zone “${desiredZone}” is not available for this interface type; choose another.` : `当前接口类型没有可用的安全域“${desiredZone}”，请重新选择。`)
      return
    }
    const desiredVr = (editor.virtualRouter ?? '').trim()
    if (isLayer3Like(editor.mode, def) && desiredVr && !virtualRouters.some((router) => router.name === desiredVr)) {
      setFormError(isEnglish ? `Virtual router “${desiredVr}” does not exist; choose another.` : `虚拟路由器“${desiredVr}”不存在，请重新选择。`)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: def.units ? `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface/${def.id}/units` : `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface/${def.id}`, element: serializeElement(entry) }
        : { action: 'edit', xpath: entryXPath(def, editor.name), element: serializeElement(entry) }))
      await saveInterfaceAssignments(editor.name, def, editor.mode, editor.zone ?? '', editor.virtualRouter ?? '', {
        zoneBaseXPath,
        virtualRouterBaseXPath: vrBaseXPath,
        zones,
        virtualRouters
      })
      notify(editor.isNew
        ? isEnglish ? `Interface “${editor.name}” created (not yet committed).` : `已创建接口“${editor.name}”（尚未提交）。`
        : isEnglish ? `Interface “${editor.name}” saved (not yet committed).` : `已保存接口“${editor.name}”（尚未提交）。`, 'success')
      setEditor(null)
      setDirty(false)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Interface' : '删除接口',
      message: selectedRows.length === 1
        ? isEnglish ? `Delete interface “${selectedRows[0].name}”?` : `确定删除接口“${selectedRows[0].name}”吗？`
        : isEnglish ? `Delete ${selectedRows.length} selected interfaces?` : `确定删除选中的 ${selectedRows.length} 个接口吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await clearInterfaceReferences(selectedRows.map((row) => row.name), {
        zoneBaseXPath,
        virtualRouterBaseXPath: vrBaseXPath,
        zones,
        virtualRouters
      })
      for (const row of selectedRows) {
        const def = KIND_BY_ID[row.kind]
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(def, row.name) }))
      }
      notify(isEnglish ? `${selectedRows.length} interface(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个接口（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Interface', 'Interface Type', 'Management Profile', 'Link State', 'IP Address', 'Virtual Router', 'Tag', 'VLAN / Virtual Wire', 'Security Zone', 'SD-WAN Interface Profile', 'Upstream NAT', 'Features', 'Comment']
    const lines = rows.map((row) => [row.name, kindLabel(row.kind), row.managementProfile || '—', row.linkState, row.ips.join('; '), row.virtualRouter, row.tag, row.vlan, row.zone, row.sdwanProfile, row.upstreamNat, row.features, row.comment].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'interfaces.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'INTERFACE' : '接口', width: 120, render: (row: InterfaceRow) => <span className="cwui-iface-name"><span className="cwui-iface-name-icon">{kindIcon(row.kind)}</span><button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button></span> },
    { key: 'type', label: isEnglish ? 'INTERFACE TYPE' : '接口类型', width: 80, render: (row: InterfaceRow) => row.unused ? '' : (KIND_BY_ID[row.kind].supportsMode ? modeLabel(row.mode) : 'Layer3') },
    { key: 'mgmt', label: isEnglish ? 'MANAGEMENT PROFILE' : '管理配置', width: 105, render: (row: InterfaceRow) => row.managementProfile },
    {
      key: 'link',
      label: isEnglish ? 'LINK STATE' : '链路状态',
      width: 55,
      render: (row: InterfaceRow) => row.linkState
        ? <span className={`cwui-linkstate ${row.linkState === 'up' ? 'is-up' : row.linkState === 'down' ? 'is-down' : 'is-unknown'}`} title={row.linkState}><EthernetPort size={15} aria-hidden="true" /></span>
        : ''
    },
    { key: 'ip', label: isEnglish ? 'IP ADDRESS' : 'IP 地址', width: 150, render: (row: InterfaceRow) => row.ips.join(', ') || 'none' },
    { key: 'vr', label: isEnglish ? 'VIRTUAL ROUTER' : '虚拟路由器', width: 85, render: (row: InterfaceRow) => row.virtualRouter },
    { key: 'tag', label: 'TAG', width: 55, render: (row: InterfaceRow) => row.tag },
    { key: 'vlan', label: isEnglish ? 'VLAN / VIRTUAL-WIRE' : 'VLAN / 虚拟线', width: 80, render: (row: InterfaceRow) => row.vlan },
    { key: 'zone', label: isEnglish ? 'SECURITY ZONE' : '安全域', width: 85, render: (row: InterfaceRow) => row.zone },
    { key: 'sdwan', label: isEnglish ? 'SD-WAN INTERFACE PROFILE' : 'SD-WAN 接口配置', width: 100, render: (row: InterfaceRow) => row.sdwanProfile },
    { key: 'upnat', label: isEnglish ? 'UPSTREAM NAT' : '上游 NAT', width: 70, render: (row: InterfaceRow) => row.upstreamNat },
    { key: 'features', label: isEnglish ? 'FEATURES' : '功能', width: 70, render: (row: InterfaceRow) => row.features },
    { key: 'comment', label: isEnglish ? 'COMMENT' : '备注', width: 140, render: (row: InterfaceRow) => row.comment }
  ]
  const actions = [
    { key: 'add', label: activeTab === 'ethernet' ? (isEnglish ? 'Add Subinterface' : '添加子接口') : (isEnglish ? 'Add Interface' : '添加接口'), icon: <CirclePlus size={14} />, onClick: () => openCreate(activeTab === 'ethernet' ? 'ethernet' : activeTab), disabled: offline },
    ...(activeTab === 'ethernet' ? [{ key: 'aggregate', label: isEnglish ? 'Add Aggregate Group' : '添加聚合组', icon: <CirclePlus size={14} />, onClick: () => openCreate('aggregate-ethernet'), disabled: offline }] : []),
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1, hidden: selectedRows.length !== 1 },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const editorDef = editor ? KIND_BY_ID[editor.kind] : null
  const allowsIps = editor && editorDef ? usesLayer3Config(editor.mode, editorDef) : false
  const editorIpModes = editorDef && allowsIps ? ipv4ModesFor(editorDef) : []
  const editorZoneKind = editor && editorDef ? zoneKindForMode(editorDef, editor.mode) : null
  const editorAllowsVr = editor && editorDef ? isLayer3Like(editor.mode, editorDef) : false
  const editorZoneOptions = editorZoneKind
    ? zones.filter((zone) => zone.type === editorZoneKind).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    : []
  const editorVrOptions = virtualRouters.slice().sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
  const createDef = creating ? KIND_BY_ID[creating.kind] : null
  const dialogTitle = editor ? (isEnglish ? `${kindLabel(editor.kind)} Interface` : `${kindLabel(editor.kind)}接口`) : ''

  return (
    <div className="cwui-page cwui-iface-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：接口编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load interfaces: ' : '接口读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <CwPageTabs items={TABS.map((tab) => ({ key: tab.key, label: isEnglish ? tab.en : tab.zh }))} active={activeTab} onChange={(key) => { setActiveTab(key as InterfaceTab); setQuery(''); setSelectedKeys([]) }} />
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} wrapHeaders showCheckboxes={false} canSelect={(row) => !row.unused} />
      <CwActionBar actions={actions} />
      {creating && createDef ? (
        <CwDialog
          title={isEnglish ? (creating.kind === 'aggregate-ethernet' ? 'Add Aggregate Group' : creating.kind === 'ethernet' ? 'Add Subinterface' : 'Add Interface') : (creating.kind === 'aggregate-ethernet' ? '添加聚合组' : creating.kind === 'ethernet' ? '添加子接口' : '添加接口')}
          isEnglish={isEnglish}
          onCancel={() => setCreating(null)}
          onConfirm={openEditorForCreation}
          confirmDisabled={!generatedName()}
          width={500}
        >
          <div className="cwui-form">
            <CwFormRow label={createDef.valueLabel}>
              <input id="cw-iface-number" className="cwui-input" value={creating.number} inputMode="numeric" maxLength={4} spellCheck={false} onChange={(event) => { setCreating({ ...creating, number: event.target.value.replace(/[^\d]/g, '') }); setCreateError('') }} />
            </CwFormRow>
            {createDef.supportsMode ? (
              <CwFormRow label={isEnglish ? 'Interface Type' : '接口类型'}>
                <select id="cw-iface-mode" className="cwui-select" value={creating.mode} onChange={(event) => setCreating({ ...creating, mode: event.target.value })}>
                  {MODE_OPTIONS.map((option) => <option key={option.id} value={option.id}>{isEnglish ? option.labelEn : option.label}</option>)}
                </select>
              </CwFormRow>
            ) : null}
            <CwFormRow label={isEnglish ? 'Generated Name' : '生成的接口名'}>
              <input id="cw-iface-preview" className="cwui-input" value={generatedName()} disabled />
            </CwFormRow>
            <div className="cwui-form-note">{isEnglish ? createDef.valueHint : createDef.valueHint}</div>
            {createError ? <div className="cwui-form-error">{createError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {editor && editorDef ? (
        <CwDialog
          title={dialogTitle}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={740}
        >
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dialogTab === 'config'} className={`cwui-dialog-tab ${dialogTab === 'config' ? 'is-active' : ''}`} onClick={() => setDialogTab('config')}>{isEnglish ? 'Config' : '配置'}</button>
            {allowsIps ? (
              <>
                <button type="button" role="tab" aria-selected={dialogTab === 'ipv4'} className={`cwui-dialog-tab ${dialogTab === 'ipv4' ? 'is-active' : ''}`} onClick={() => setDialogTab('ipv4')}>IPv4</button>
                <button type="button" role="tab" aria-selected={dialogTab === 'ipv6'} className={`cwui-dialog-tab ${dialogTab === 'ipv6' ? 'is-active' : ''}`} onClick={() => setDialogTab('ipv6')}>IPv6</button>
              </>
            ) : null}
            {allowsIps || editor.kind === 'sdwan' ? (
              <button type="button" role="tab" aria-selected={dialogTab === 'sdwan'} className={`cwui-dialog-tab ${dialogTab === 'sdwan' ? 'is-active' : ''}`} onClick={() => setDialogTab('sdwan')}>SD-WAN</button>
            ) : null}
            <button type="button" role="tab" aria-selected={dialogTab === 'advanced'} className={`cwui-dialog-tab ${dialogTab === 'advanced' ? 'is-active' : ''}`} onClick={() => setDialogTab('advanced')}>{isEnglish ? 'Advanced' : '高级'}</button>
          </div>
          {dialogTab === 'config' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Interface Name' : '接口名称'}>
                <input id="cw-iface-name" className="cwui-input" value={editor.name} disabled />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Comment' : '备注'}>
                <input id="cw-iface-comment" className="cwui-input" value={editor.comment} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ comment: event.target.value })} />
              </CwFormRow>
              {editorDef.supportsMode ? (
                <CwFormRow label={isEnglish ? 'Interface Type' : '接口类型'}>
                  <select id="cw-iface-edit-mode" className="cwui-select" value={editor.mode} disabled>
                    {MODE_OPTIONS.map((option) => <option key={option.id} value={option.id}>{isEnglish ? option.labelEn : option.label}</option>)}
                  </select>
                </CwFormRow>
              ) : null}
              {editor.kind !== 'sdwan' ? (
                <CwFormRow label={isEnglish ? 'Netflow Profile' : 'Netflow 配置文件'}>
                  <select id="cw-iface-netflow" className="cwui-select" value={editor.netflowProfile ?? ''} onChange={(event) => updateEditor({ netflowProfile: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {editor.netflowProfile && !netflowProfiles.includes(editor.netflowProfile) ? <option value={editor.netflowProfile}>{editor.netflowProfile}</option> : null}
                    {netflowProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
              ) : null}
              {editorDef.supportsMode ? <div className="cwui-form-note">{isEnglish ? 'Interface mode cannot be changed here after creation.' : '接口模式创建后不可在此修改。'}</div> : null}
              <div className="cwui-section-title">{isEnglish ? 'Assign Interface To' : '分配接口到'}</div>
              {editorAllowsVr ? (
                <CwFormRow label={isEnglish ? 'Virtual Router' : '虚拟路由器'}>
                  <select id="cw-iface-vr" className="cwui-select" value={editor.virtualRouter ?? ''} onChange={(event) => updateEditor({ virtualRouter: event.target.value })}>
                    <option value="">{isEnglish ? 'Unassigned' : '未分配'}</option>
                    {editor.virtualRouter && !editorVrOptions.some((router) => router.name === editor.virtualRouter) ? <option value={editor.virtualRouter}>{editor.virtualRouter}</option> : null}
                    {editorVrOptions.map((router) => <option key={router.name} value={router.name}>{router.name}</option>)}
                  </select>
                </CwFormRow>
              ) : null}
              {editorAllowsVr && editorVrOptions.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No virtual routers exist yet. Create one in Network > Virtual Routers first.' : '尚无虚拟路由器；请先在「网络 > 虚拟路由器」中创建。'}</div> : null}
              {editorZoneKind ? (
                <CwFormRow label={isEnglish ? 'Security Zone' : '安全域'}>
                  <select id="cw-iface-zone" className="cwui-select" value={editor.zone ?? ''} onChange={(event) => updateEditor({ zone: event.target.value })}>
                    <option value="">{isEnglish ? 'Unassigned' : '未分配'}</option>
                    {editor.zone && !editorZoneOptions.some((zone) => zone.name === editor.zone) ? <option value={editor.zone}>{editor.zone}</option> : null}
                    {editorZoneOptions.map((zone) => <option key={zone.name} value={zone.name}>{zone.name} ({zone.type === 'virtual-wire' ? (isEnglish ? 'Virtual Wire' : '虚拟线') : zone.type})</option>)}
                  </select>
                </CwFormRow>
              ) : null}
              {editorZoneKind && editorZoneOptions.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No matching security zones exist yet. Create one in Network > Zones first.' : '尚无匹配类型的安全域；请先在「网络 > 安全域」中创建。'}</div> : null}
            </div>
          ) : null}
          {dialogTab === 'ipv4' ? (
            <div className="cwui-form">
              {!allowsIps ? (
                <div className="cwui-form-note">{isEnglish ? 'IPv4 addresses are only available in Layer3 mode or on logical interfaces.' : '仅 Layer3 模式或逻辑接口支持配置 IPv4 地址。'}</div>
              ) : (
                <>
                  <div className="cwui-section-title">{isEnglish ? 'IPv4 Configuration' : 'IPv4 配置'}</div>
                  {editorIpModes.length > 1 ? (
                    <CwFormRow label={isEnglish ? 'IPv4 Type' : 'IPv4 类型'}>
                      <select id="cw-iface-ip-mode" className="cwui-select" value={editor.ipMode ?? 'static'} onChange={(event) => updateEditor({ ipMode: event.target.value as Ipv4Mode })}>
                        {editorIpModes.map((mode) => (
                          <option key={mode} value={mode}>{mode === 'static' ? (isEnglish ? 'Static IP' : '静态 IP') : mode === 'dhcp' ? (isEnglish ? 'DHCP Client' : 'DHCP 客户端') : 'PPPoE'}</option>
                        ))}
                      </select>
                    </CwFormRow>
                  ) : null}
                  {editor.ipMode === 'dhcp' ? (
                    <>
                      <CwFormRow label={isEnglish ? 'DHCP Client' : 'DHCP 客户端'}>
                        <label className="cwui-check"><input type="checkbox" checked={editor.dhcpEnable ?? true} onChange={(event) => updateEditor({ dhcpEnable: event.target.checked })} /><span>{isEnglish ? 'Enable DHCP Client' : '启用 DHCP 客户端'}</span></label>
                        <label className="cwui-check"><input type="checkbox" checked={editor.dhcpCreateDefaultRoute ?? true} onChange={(event) => updateEditor({ dhcpCreateDefaultRoute: event.target.checked })} /><span>{isEnglish ? 'Create Default Route' : '自动创建默认路由'}</span></label>
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Default Route Metric' : '默认路由度量'}>
                        <input id="cw-iface-dhcp-metric" className="cwui-input" value={editor.dhcpDefaultRouteMetric ?? '10'} inputMode="numeric" placeholder="10" onChange={(event) => updateEditor({ dhcpDefaultRouteMetric: event.target.value.replace(/[^\d]/g, '') })} />
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Send Hostname' : '发送主机名'}>
                        <label className="cwui-check"><input type="checkbox" checked={editor.dhcpSendHostname ?? false} onChange={(event) => updateEditor({ dhcpSendHostname: event.target.checked })} /><span>{isEnglish ? 'Send Hostname' : '发送主机名'}</span></label>
                        {editor.dhcpSendHostname ? <input id="cw-iface-dhcp-hostname" className="cwui-input" value={editor.dhcpHostname ?? ''} maxLength={64} spellCheck={false} placeholder="system-hostname" onChange={(event) => updateEditor({ dhcpHostname: event.target.value })} /> : null}
                      </CwFormRow>
                    </>
                  ) : editor.ipMode === 'pppoe' ? (
                    <>
                      <CwFormRow label="PPPoE">
                        <label className="cwui-check"><input type="checkbox" checked={editor.pppoeEnable ?? true} onChange={(event) => updateEditor({ pppoeEnable: event.target.checked })} /><span>{isEnglish ? 'Enable PPPoE' : '启用 PPPoE'}</span></label>
                        <label className="cwui-check"><input type="checkbox" checked={editor.pppoeCreateDefaultRoute ?? true} onChange={(event) => updateEditor({ pppoeCreateDefaultRoute: event.target.checked })} /><span>{isEnglish ? 'Create Default Route' : '自动创建默认路由'}</span></label>
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Authentication' : '认证方式'}>
                        <select id="cw-iface-pppoe-auth" className="cwui-select" value={editor.pppoeAuthentication ?? 'PAP'} onChange={(event) => updateEditor({ pppoeAuthentication: event.target.value as EditorState['pppoeAuthentication'] })}>
                          <option value="PAP">PAP</option>
                          <option value="CHAP">CHAP</option>
                          <option value="auto">{isEnglish ? 'auto' : 'auto（自动选择）'}</option>
                        </select>
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Username' : '用户名'}>
                        <input id="cw-iface-pppoe-username" className="cwui-input" value={editor.pppoeUsername ?? ''} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ pppoeUsername: event.target.value })} />
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Password' : '密码'}>
                        <input id="cw-iface-pppoe-password" type="password" className="cwui-input" value={editor.pppoePassword ?? ''} maxLength={255} autoComplete="new-password" placeholder={editor.pppoePasswordPresent ? (isEnglish ? 'Leave blank to keep current password' : '留空保持当前密码') : undefined} onChange={(event) => updateEditor({ pppoePassword: event.target.value })} />
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Default Route Metric' : '默认路由度量'}>
                        <input id="cw-iface-pppoe-metric" className="cwui-input" value={editor.pppoeDefaultRouteMetric ?? '10'} inputMode="numeric" placeholder="10" onChange={(event) => updateEditor({ pppoeDefaultRouteMetric: event.target.value.replace(/[^\d]/g, '') })} />
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Access Concentrator' : '访问集中器'}>
                        <input id="cw-iface-pppoe-ac" className="cwui-input" value={editor.pppoeAccessConcentrator ?? ''} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ pppoeAccessConcentrator: event.target.value })} />
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Service' : '服务名'}>
                        <input id="cw-iface-pppoe-service" className="cwui-input" value={editor.pppoeService ?? ''} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ pppoeService: event.target.value })} />
                      </CwFormRow>
                    </>
                  ) : (
                    <>
                      <div className="cwui-auth-grid-wrap">
                        <table className="cwui-auth-grid cwui-iface-ip-grid">
                          <thead><tr><th>{isEnglish ? 'IPV4 ADDRESS / ADDRESS OBJECT' : 'IPv4 地址 / 地址对象'}</th><th /></tr></thead>
                          <tbody>
                            {editor.ipEntries.length === 0 ? <tr><td colSpan={2} className="cwui-auth-empty" /></tr> : editor.ipEntries.map((item, index) => (
                              <tr key={index}>
                                <td><input className="cwui-input" value={item.attributes.name ?? ''} aria-label={isEnglish ? `IPv4 address ${index + 1}` : `IPv4 地址 ${index + 1}`} placeholder="192.168.240.1/24" spellCheck={false} onChange={(event) => { const next = editor.ipEntries.map((ip, ipIndex) => ipIndex === index ? { ...ip, attributes: { ...ip.attributes, name: event.target.value } } : ip); updateEditor({ ipEntries: next }) }} /></td>
                                <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ ipEntries: editor.ipEntries.filter((_, ipIndex) => ipIndex !== index) })}><Trash2 size={13} /></button></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <button type="button" className="cwui-btn" id="cw-iface-add-ip" onClick={() => updateEditor({ ipEntries: [...editor.ipEntries, emptyElement('entry', { name: '' })] })}><CirclePlus size={12} />{isEnglish ? 'Add IPv4 Address' : '添加 IPv4 地址'}</button>
                    </>
                  )}
                </>
              )}
            </div>
          ) : null}
          {dialogTab === 'ipv6' ? (
            <div className="cwui-form">
              {!allowsIps ? (
                <div className="cwui-form-note">{isEnglish ? 'IPv6 addresses are only available in Layer3 mode or on logical interfaces.' : '仅 Layer3 模式或逻辑接口支持配置 IPv6 地址。'}</div>
              ) : editor.ipv6Mode === 'pppoe' || editor.ipv6Mode === 'inherited' ? (
                <div className="cwui-form-note">{editor.ipv6Mode === 'pppoe' ? (isEnglish ? 'IPv6 uses PPPoEv6. The existing configuration is preserved and is not edited here.' : '当前 IPv6 使用 PPPoEv6 模式；保留现有配置，暂不在此编辑。') : (isEnglish ? 'IPv6 is inherited. The existing configuration is preserved and is not edited here.' : '当前 IPv6 使用继承模式；保留现有配置，暂不在此编辑。')}</div>
              ) : (
                <>
                  <div className="cwui-section-title">{isEnglish ? 'IPv6 Configuration' : 'IPv6 配置'}</div>
                  <CwFormRow label={isEnglish ? 'IPv6 Mode' : 'IPv6 模式'}>
                    <select id="cw-iface-ipv6-mode" className="cwui-select" value={editor.ipv6Mode ?? 'disabled'} onChange={(event) => updateEditor({ ipv6Mode: event.target.value as Ipv6Mode })}>
                      <option value="disabled">{isEnglish ? 'Disabled' : '停用'}</option>
                      <option value="static">{isEnglish ? 'Static IPv6' : '静态 IPv6'}</option>
                      <option value="dhcp">{isEnglish ? 'DHCPv6 Client' : 'DHCPv6 客户端'}</option>
                    </select>
                  </CwFormRow>
                  {editor.ipv6Mode === 'static' ? (
                    <>
                      <div className="cwui-auth-grid-wrap">
                        <table className="cwui-auth-grid cwui-iface-ip-grid">
                          <thead><tr><th>{isEnglish ? 'IPV6 ADDRESS / ADDRESS OBJECT' : 'IPv6 地址 / 地址对象'}</th><th /></tr></thead>
                          <tbody>
                            {(editor.ipv6Entries ?? []).length === 0 ? <tr><td colSpan={2} className="cwui-auth-empty" /></tr> : (editor.ipv6Entries ?? []).map((item, index) => (
                              <tr key={`v6-${index}`}>
                                <td><input className="cwui-input" value={item.attributes.name ?? ''} aria-label={isEnglish ? `IPv6 address ${index + 1}` : `IPv6 地址 ${index + 1}`} placeholder="2001:db8::1/64" spellCheck={false} onChange={(event) => { const next = (editor.ipv6Entries ?? []).map((ip, ipIndex) => ipIndex === index ? { ...ip, attributes: { ...ip.attributes, name: event.target.value } } : ip); updateEditor({ ipv6Entries: next }) }} /></td>
                                <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ ipv6Entries: (editor.ipv6Entries ?? []).filter((_, ipIndex) => ipIndex !== index) })}><Trash2 size={13} /></button></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <button type="button" className="cwui-btn" id="cw-iface-add-ipv6" onClick={() => updateEditor({ ipv6Entries: [...(editor.ipv6Entries ?? []), emptyElement('entry', { name: '' })] })}><CirclePlus size={12} />{isEnglish ? 'Add IPv6 Address' : '添加 IPv6 地址'}</button>
                    </>
                  ) : null}
                  {editor.ipv6Mode === 'dhcp' ? (
                    <>
                      <CwFormRow label={isEnglish ? 'Accept Router Advertised Route' : '接受路由器通告路由'}>
                        <label className="cwui-check"><input type="checkbox" checked={editor.ipv6DhcpAcceptRaRoute ?? true} onChange={(event) => updateEditor({ ipv6DhcpAcceptRaRoute: event.target.checked })} /><span>{isEnglish ? 'Accept RA Route' : '接受 RA 路由'}</span></label>
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Default Route Metric' : '默认路由度量'}>
                        <input id="cw-iface-ipv6-metric" className="cwui-input" value={editor.ipv6DhcpDefaultRouteMetric ?? '10'} inputMode="numeric" placeholder="10" onChange={(event) => updateEditor({ ipv6DhcpDefaultRouteMetric: event.target.value.replace(/[^\d]/g, '') })} />
                      </CwFormRow>
                    </>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
          {dialogTab === 'sdwan' ? (
            <div className="cwui-form">
              {editor.kind === 'sdwan' ? (
                <>
                  <CwFormRow label={isEnglish ? 'Protocol' : '协议'}>
                    <select id="cw-iface-sdwan-protocol" className="cwui-select" value={editor.sdwanProtocol ?? 'none'} onChange={(event) => updateEditor({ sdwanProtocol: event.target.value as EditorState['sdwanProtocol'] })}>
                      <option value="none">{isEnglish ? 'None' : '无'}</option>
                      <option value="ipv4">IPv4</option>
                      <option value="ipv6">IPv6</option>
                    </select>
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Interfaces' : '接口'}>
                    <input id="cw-iface-sdwan-members" className="cwui-input" value={(editor.sdwanInterfaces ?? []).join(', ')} spellCheck={false} placeholder="ethernet1/1, ethernet1/2" onChange={(event) => updateEditor({ sdwanInterfaces: event.target.value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean) })} />
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Link Tag' : '链路标记'}>
                    <input id="cw-iface-sdwan-link-tag" className="cwui-input" value={editor.sdwanLinkTag ?? ''} maxLength={127} spellCheck={false} onChange={(event) => updateEditor({ sdwanLinkTag: event.target.value })} />
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Cluster Name' : '集群名称'}>
                    <input id="cw-iface-sdwan-cluster" className="cwui-input" value={editor.sdwanClusterName ?? ''} maxLength={64} spellCheck={false} onChange={(event) => updateEditor({ sdwanClusterName: event.target.value })} />
                  </CwFormRow>
                </>
              ) : allowsIps && (editor.kind === 'ethernet' || editor.kind === 'aggregate-ethernet') ? (
                <>
                  <CwFormRow label={isEnglish ? 'SD-WAN Link Settings' : 'SD-WAN 链路设置'}>
                    <label className="cwui-check"><input id="cw-iface-sdwan-link-enable" type="checkbox" checked={editor.sdwanLinkEnabled ?? false} onChange={(event) => updateEditor({ sdwanLinkEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable SD-WAN' : '启用 SD-WAN'}</span></label>
                    <label className="cwui-check"><input id="cw-iface-sdwan-link-ipv6" type="checkbox" checked={editor.sdwanLinkIpv6 ?? false} onChange={(event) => updateEditor({ sdwanLinkIpv6: event.target.checked })} /><span>IPv6</span></label>
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'SD-WAN Interface Profile' : 'SD-WAN 接口配置文件'}>
                    <select id="cw-iface-sdwan-link-profile" className="cwui-select" value={editor.sdwanLinkProfile ?? ''} onChange={(event) => updateEditor({ sdwanLinkProfile: event.target.value })}>
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {editor.sdwanLinkProfile && !sdwanProfiles.includes(editor.sdwanLinkProfile) ? <option value={editor.sdwanLinkProfile}>{editor.sdwanLinkProfile}</option> : null}
                      {sdwanProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </CwFormRow>
                  <div className="cwui-form-note">{isEnglish ? 'SD-WAN link settings apply to Layer3 Ethernet and aggregate interfaces.' : 'SD-WAN 链路设置适用于 Layer3 以太网和聚合接口。'}</div>
                </>
              ) : (
                <div className="cwui-form-note">{isEnglish ? 'SD-WAN settings are not available for this interface type.' : '当前接口类型不提供 SD-WAN 设置。'}</div>
              )}
            </div>
          ) : null}
          {dialogTab === 'advanced' ? (
            <div className="cwui-form">
              {allowsIps ? (
                <>
                  <CwFormRow label="MTU">
                    <input id="cw-iface-mtu" className="cwui-input" value={editor.mtu} inputMode="numeric" placeholder="1500" onChange={(event) => updateEditor({ mtu: event.target.value.replace(/[^\d]/g, '') })} />
                  </CwFormRow>
                  <div className="cwui-form-note">{isEnglish ? 'Optional, 576–9216.' : '可选，576–9216。'}</div>
                  <CwFormRow label={isEnglish ? 'Interface Mgmt Profile' : '接口管理配置文件'}>
                    <select id="cw-iface-mgmt-profile" className="cwui-select" value={editor.interfaceMgmtProfile ?? ''} onChange={(event) => updateEditor({ interfaceMgmtProfile: event.target.value })}>
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {editor.interfaceMgmtProfile && !mgmtProfiles.includes(editor.interfaceMgmtProfile) ? <option value={editor.interfaceMgmtProfile}>{editor.interfaceMgmtProfile}</option> : null}
                      {mgmtProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </CwFormRow>
                  {editor.kind === 'ethernet' || editor.kind === 'aggregate-ethernet' ? (
                    <>
                      <CwFormRow label="LLDP">
                        <label className="cwui-check"><input id="cw-iface-lldp-enable" type="checkbox" checked={editor.lldpEnabled ?? false} onChange={(event) => updateEditor({ lldpEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable LLDP' : '启用 LLDP'}</span></label>
                      </CwFormRow>
                      {editor.lldpEnabled ? (
                        <CwFormRow label={isEnglish ? 'LLDP Profile' : 'LLDP 配置文件'}>
                          <select id="cw-iface-lldp-profile" className="cwui-select" value={editor.lldpProfile ?? ''} onChange={(event) => updateEditor({ lldpProfile: event.target.value })}>
                            <option value="">{isEnglish ? 'None' : '无'}</option>
                            {editor.lldpProfile && !lldpProfiles.includes(editor.lldpProfile) ? <option value={editor.lldpProfile}>{editor.lldpProfile}</option> : null}
                            {lldpProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
                          </select>
                        </CwFormRow>
                      ) : null}
                    </>
                  ) : null}
                  {['ethernet', 'aggregate-ethernet', 'vlan', 'loopback'].includes(editor.kind) && editor.ipMode !== 'pppoe' ? (
                    <>
                      <CwFormRow label={isEnglish ? 'Adjust TCP MSS' : '调整 TCP MSS'}>
                        <label className="cwui-check"><input id="cw-iface-mss-enable" type="checkbox" checked={editor.mssAdjustEnabled ?? false} onChange={(event) => updateEditor({ mssAdjustEnabled: event.target.checked })} /><span>{isEnglish ? 'Adjust TCP MSS' : '调整 TCP MSS'}</span></label>
                      </CwFormRow>
                      {editor.mssAdjustEnabled ? (
                        <CwFormRow label={isEnglish ? 'IPv4 / IPv6 MSS' : 'IPv4 / IPv6 MSS'}>
                          <input id="cw-iface-mss-ipv4" className="cwui-input" value={editor.mssIpv4 ?? '40'} inputMode="numeric" placeholder="40" onChange={(event) => updateEditor({ mssIpv4: event.target.value.replace(/[^\d]/g, '') })} />
                          <input id="cw-iface-mss-ipv6" className="cwui-input" value={editor.mssIpv6 ?? '60'} inputMode="numeric" placeholder="60" onChange={(event) => updateEditor({ mssIpv6: event.target.value.replace(/[^\d]/g, '') })} />
                        </CwFormRow>
                      ) : null}
                    </>
                  ) : null}
                  {editor.kind === 'ethernet' ? (
                    <CwFormRow label={isEnglish ? 'Link State' : '链路状态'}>
                      <select id="cw-iface-link-state" className="cwui-select" value={editor.linkState ?? 'auto'} onChange={(event) => updateEditor({ linkState: event.target.value as EditorState['linkState'] })}>
                        <option value="auto">{isEnglish ? 'Auto' : '自动'}</option>
                        <option value="up">Up</option>
                        <option value="down">Down</option>
                      </select>
                    </CwFormRow>
                  ) : null}
                  {editorDef && supportsArpNdp(editorDef) ? (
                    <>
                      <div className="cwui-section-title">{isEnglish ? 'ARP Entries' : 'ARP 条目'}</div>
                      <div className="cwui-auth-grid-wrap">
                        <table className="cwui-auth-grid cwui-iface-ip-grid">
                          <thead><tr><th>{isEnglish ? 'IP ADDRESS' : 'IP 地址'}</th><th>{isEnglish ? 'MAC ADDRESS' : 'MAC 地址'}</th><th /></tr></thead>
                          <tbody>
                            {(editor.arpEntries ?? []).length === 0 ? <tr><td colSpan={3} className="cwui-auth-empty" /></tr> : (editor.arpEntries ?? []).map((item, index) => {
                              const mac = readElementText(item, 'hw-address')
                              return (
                                <tr key={`arp-${index}`}>
                                  <td><input className="cwui-input" value={item.attributes.name ?? ''} aria-label={isEnglish ? `ARP IP address ${index + 1}` : `ARP IP 地址 ${index + 1}`} placeholder="192.168.1.1" spellCheck={false} onChange={(event) => updateArpEntry(index, 'ip', event.target.value)} /></td>
                                  <td><input className="cwui-input" value={mac} aria-label={isEnglish ? `ARP MAC address ${index + 1}` : `ARP MAC 地址 ${index + 1}`} placeholder="aa:bb:cc:dd:ee:ff" spellCheck={false} onChange={(event) => updateArpEntry(index, 'mac', event.target.value)} /></td>
                                  <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ arpEntries: (editor.arpEntries ?? []).filter((_, itemIndex) => itemIndex !== index) })}><Trash2 size={13} /></button></td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                      <button type="button" className="cwui-btn" id="cw-iface-add-arp" onClick={addArpEntry}><CirclePlus size={12} />{isEnglish ? 'Add ARP Entry' : '添加 ARP 条目'}</button>
                      <div className="cwui-section-title">{isEnglish ? 'NDP Proxy' : 'NDP 代理'}</div>
                      <CwFormRow label={isEnglish ? 'Enable NDP Proxy' : '启用 NDP 代理'}>
                        <label className="cwui-check"><input id="cw-iface-ndp-enable" type="checkbox" checked={editor.ndpProxyEnabled ?? false} onChange={(event) => updateEditor({ ndpProxyEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable NDP Proxy' : '启用 NDP 代理'}</span></label>
                      </CwFormRow>
                      {(editor.ndpProxyAddresses ?? []).length > 0 ? (
                        <div className="cwui-auth-grid-wrap">
                          <table className="cwui-auth-grid cwui-iface-ip-grid">
                            <thead><tr><th>{isEnglish ? 'NDP PROXY ADDRESS' : 'NDP 代理地址'}</th><th /></tr></thead>
                            <tbody>
                              {(editor.ndpProxyAddresses ?? []).map((item, index) => (
                                <tr key={`ndp-${index}`}>
                                  <td><input className="cwui-input" value={item.attributes.name ?? ''} aria-label={isEnglish ? `NDP proxy address ${index + 1}` : `NDP 代理地址 ${index + 1}`} placeholder="2001:db8::/64" spellCheck={false} onChange={(event) => updateNdpAddress(index, event.target.value)} /></td>
                                  <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ ndpProxyAddresses: (editor.ndpProxyAddresses ?? []).filter((_, itemIndex) => itemIndex !== index) })}><Trash2 size={13} /></button></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                      <button type="button" className="cwui-btn" id="cw-iface-add-ndp" onClick={() => updateEditor({ ndpProxyAddresses: [...(editor.ndpProxyAddresses ?? []), emptyElement('entry', { name: '' })] })}><CirclePlus size={12} />{isEnglish ? 'Add NDP Proxy Address' : '添加 NDP 代理地址'}</button>
                    </>
                  ) : null}
                </>
              ) : (
                <div className="cwui-form-note">{isEnglish ? 'This interface mode has no Layer3 address or MTU options.' : '当前接口模式没有 Layer3 地址或 MTU 选项。'}</div>
              )}
              {!allowsIps && editor.kind !== 'sdwan' ? (
                <CwFormRow label={isEnglish ? 'LLDP' : 'LLDP'}>
                  <label className="cwui-check"><input id="cw-iface-lldp-enable" type="checkbox" checked={editor.lldpEnabled ?? false} onChange={(event) => updateEditor({ lldpEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable LLDP' : '启用 LLDP'}</span></label>
                </CwFormRow>
              ) : null}
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
